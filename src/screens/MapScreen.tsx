import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView, WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { coachOrchestrator, CoachStateSnapshot } from '../coach';
import { PillSwitch } from '../components/ColourBlockPrimitives';
import {
  GeoHotspot,
  geoHotspotStore,
  RoutePoint,
} from '../map/geoHotspotStore';
import { obdSqlStore } from '../storage/obdSqlStore';
import { COLORS, RADII } from '../theme/colourBlock';
import { GeoCoordinates } from '../types/obd';

export interface MapScreenProps {
  currentLocation: GeoCoordinates | null;
  coachSnapshot: CoachStateSnapshot;
  isDemoMode: boolean;
  hasSarvamKey: boolean;
  onToggleProactiveVoice: (enabled: boolean) => void;
  onOpenSettingsForKey: () => void;
}

interface SelectedSegmentInfo {
  kmpl: number | null;
  speedKmh: number | null;
  rpm: number | null;
  throttlePct: number | null;
  tier: 'efficient' | 'moderate' | 'heavy' | 'idling';
}

const DEFAULT_CENTER = { lat: 17.46436, lng: 78.31512 };
const LeafletWebView = WebView as unknown as React.ComponentType<
  WebViewProps & { ref?: React.Ref<WebView> }
>;

function buildLeafletHtml(initialLat: number, initialLng: number): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #FFE3D1; }
    .leaflet-control-attribution { font-size: 9px !important; opacity: 0.75; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    const map = L.map('map', { zoomControl: true }).setView([${initialLat}, ${initialLng}], 15);
    const primaryTiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    let switchedFallback = false;
    primaryTiles.on('tileerror', function() {
      if (switchedFallback) return;
      switchedFallback = true;
      L.tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap France &copy; OSM contributors'
      }).addTo(map);
    });

    const routeLayer = L.layerGroup().addTo(map);
    const hotspotLayer = L.layerGroup().addTo(map);
    let vehicleMarker = null;
    let hasAutoFitted = false;

    function segmentColor(pt) {
      if (pt.speedKmh !== null && pt.speedKmh <= 2 && pt.rpm !== null && pt.rpm >= 400) return '#3B82F6';
      if (pt.kmpl === null) return '#8A6A80';
      if (pt.kmpl >= 15) return '#10B981';
      if (pt.kmpl >= 10) return '#F59E0B';
      return '#EF4444';
    }

    function segmentTier(pt) {
      if (pt.speedKmh !== null && pt.speedKmh <= 2 && pt.rpm !== null && pt.rpm >= 400) return 'idling';
      if (pt.kmpl === null) return 'moderate';
      if (pt.kmpl >= 15) return 'efficient';
      if (pt.kmpl >= 10) return 'moderate';
      return 'heavy';
    }

    function hotspotColor(h) {
      if (h.kind === 'idling_zone') return '#3B82F6';
      if (h.ruleId === 'engine_overheating') return '#DC2626';
      if (h.ruleId === 'high_rpm_late_shift') return '#EC4899';
      if (h.ruleId === 'harsh_acceleration') return '#F59E0B';
      return '#4A1D4F';
    }

    window.renderMapData = function(payload) {
      routeLayer.clearLayers();
      hotspotLayer.clearLayers();

      const bounds = [];
      const pts = payload.routePoints || [];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const color = segmentColor(b);
        const line = L.polyline([[a.latitude, a.longitude], [b.latitude, b.longitude]], {
          color,
          weight: 7,
          opacity: 0.9,
          lineCap: 'round'
        }).addTo(routeLayer);

        line.on('click', function() {
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'segment',
              kmpl: b.kmpl,
              speedKmh: b.speedKmh,
              rpm: b.rpm,
              throttlePct: b.throttlePct,
              tier: segmentTier(b)
            }));
          }
        });
        bounds.push([b.latitude, b.longitude]);
      }

      const hotspots = payload.hotspots || [];
      for (const h of hotspots) {
        const color = hotspotColor(h);
        // 200m geofence ring
        L.circle([h.latitude, h.longitude], {
          radius: 160,
          color: color,
          weight: 1.5,
          fillColor: color,
          fillOpacity: 0.14
        }).addTo(hotspotLayer);

        const marker = L.circleMarker([h.latitude, h.longitude], {
          radius: 11,
          color: '#2B1430',
          weight: 3,
          fillColor: color,
          fillOpacity: 1
        }).addTo(hotspotLayer);

        marker.on('click', function() {
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'hotspot',
              id: h.id
            }));
          }
        });
        bounds.push([h.latitude, h.longitude]);
      }

      if (payload.vehicle) {
        const vLatLng = [payload.vehicle.latitude, payload.vehicle.longitude];
        if (!vehicleMarker) {
          vehicleMarker = L.circleMarker(vLatLng, {
            radius: 9,
            color: '#FFFFFF',
            weight: 3,
            fillColor: '#FF7A2F',
            fillOpacity: 1
          }).addTo(map);
        } else {
          vehicleMarker.setLatLng(vLatLng);
        }
        bounds.push(vLatLng);
      }

      if (bounds.length > 1 && (!hasAutoFitted || payload.forceFit)) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
        hasAutoFitted = true;
      } else if (bounds.length === 1 && (!hasAutoFitted || payload.forceFit)) {
        map.setView(bounds[0], 15);
        hasAutoFitted = true;
      }
    };
  </script>
</body>
</html>`;
}

export function MapScreen({
  currentLocation,
  coachSnapshot,
  isDemoMode,
  hasSarvamKey,
  onToggleProactiveVoice,
  onOpenSettingsForKey,
}: MapScreenProps) {
  const webViewRef = useRef<WebView | null>(null);
  const [webReady, setWebReady] = useState(false);
  const [hotspots, setHotspots] = useState<GeoHotspot[]>(() => geoHotspotStore.getHotspots());
  const [routePoints, setRoutePoints] = useState<RoutePoint[]>([]);
  const [selectedHotspot, setSelectedHotspot] = useState<GeoHotspot | null>(null);
  const [selectedSegment, setSelectedSegment] = useState<SelectedSegmentInfo | null>(null);
  const [historyExpanded, setHistoryExpanded] = useState<boolean>(false);

  const initialLat = currentLocation?.latitude ?? DEFAULT_CENTER.lat;
  const initialLng = currentLocation?.longitude ?? DEFAULT_CENTER.lng;
  const htmlSource = useMemo(
    () => ({
      html: buildLeafletHtml(initialLat, initialLng),
      baseUrl: 'https://vehicle-in.app',
    }),
    // Keep WebView HTML stable once mounted; data updates go through injectJavaScript
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Subscribe to hotspots & load route points from SQLite
  useEffect(() => {
    geoHotspotStore.init().catch(() => {});
    const unsub = geoHotspotStore.subscribe(setHotspots);

    obdSqlStore
      .getRoutePoints(200)
      .then((pts) => {
        if (pts.length > 0) {
          setRoutePoints(pts);
        } else {
          const demo = geoHotspotStore.getDemoRoutePoints();
          if (demo.length > 0) setRoutePoints(demo);
        }
      })
      .catch(() => {});

    return unsub;
  }, [coachSnapshot.sqlStatus.rowCount]);

  // Push updated route, hotspots, and live vehicle location into Leaflet map
  const syncMapToWebView = (forceFit = false) => {
    if (!webReady || !webViewRef.current) return;
    const payload = {
      routePoints,
      hotspots,
      vehicle: currentLocation
        ? { latitude: currentLocation.latitude, longitude: currentLocation.longitude }
        : null,
      forceFit,
    };
    const js = `window.renderMapData && window.renderMapData(${JSON.stringify(payload)}); true;`;
    webViewRef.current.injectJavaScript(js);
  };

  useEffect(() => {
    syncMapToWebView(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webReady, hotspots, routePoints, currentLocation?.latitude, currentLocation?.longitude]);

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as
        | { type: 'hotspot'; id: string }
        | ({ type: 'segment' } & SelectedSegmentInfo);

      if (msg.type === 'hotspot') {
        const found = hotspots.find((h) => h.id === msg.id) ?? null;
        setSelectedHotspot(found);
        setSelectedSegment(null);
      } else if (msg.type === 'segment') {
        setSelectedSegment({
          kmpl: msg.kmpl,
          speedKmh: msg.speedKmh,
          rpm: msg.rpm,
          throttlePct: msg.throttlePct,
          tier: msg.tier,
        });
        setSelectedHotspot(null);
      }
    } catch {
      // ignore malformed messages
    }
  };

  const handleLoadDemoRoute = async () => {
    const centerLat = currentLocation?.latitude ?? DEFAULT_CENTER.lat;
    const centerLng = currentLocation?.longitude ?? DEFAULT_CENTER.lng;
    const { routePoints: demoPts, hotspots: demoHotspots } =
      await geoHotspotStore.seedDemoRouteAndHotspots(centerLat, centerLng);
    setRoutePoints(demoPts);
    setHotspots(demoHotspots);
    setSelectedHotspot(demoHotspots[0] ?? null);
    setSelectedSegment(null);
    setTimeout(() => syncMapToWebView(true), 250);
  };

  const handleSimulateApproach = async () => {
    const target = hotspots[0];
    if (!target) {
      await handleLoadDemoRoute();
      return;
    }
    const event = {
      hotspot: target,
      distanceMeters: 110,
      spokenMessage: geoHotspotStore.buildProactiveMessage(target, 110),
      triggeredAtMs: Date.now(),
    };
    // Always shows English recommendation + logs in history; speaks only if Auto voice is ON
    await coachOrchestrator.handleProximityAlert(event, false);
  };

  const handleClearMapHistory = () => {
    Alert.alert(
      'Clear map alerts & history?',
      'Deletes all saved geotagged alert hotspots, idling zones, proximity recommendations, and plotted route observations from the map.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: async () => {
            await geoHotspotStore.clearAll();
            setRoutePoints([]);
            setSelectedHotspot(null);
            setSelectedSegment(null);
            coachOrchestrator.clearProximityHistory();
          },
        },
      ]
    );
  };

  const speakSelectedSegment = () => {
    if (!selectedSegment) return;
    if (!hasSarvamKey) {
      onOpenSettingsForKey();
      return;
    }
    const { kmpl, speedKmh, rpm, throttlePct, tier } = selectedSegment;
    let text = '';
    if (tier === 'idling') {
      text = 'You were stationary and idling on this stretch. Switching off the engine at long signals saves fuel.';
    } else if (tier === 'heavy') {
      text = `Heavy fuel burn on this stretch at ${kmpl ?? '--'} kilometers per liter, with ${rpm ? Math.round(rpm) : '--'} RPM and ${throttlePct ?? '--'} percent throttle. Smooth acceleration and shifting up earlier will save money here.`;
    } else if (tier === 'moderate') {
      text = `Moderate efficiency of ${kmpl ?? '--'} kilometers per liter at ${speedKmh ?? '--'} kilometers per hour on this stretch.`;
    } else {
      text = `Great efficient driving on this stretch, achieving ${kmpl ?? '--'} kilometers per liter at ${speedKmh ?? '--'} kilometers per hour.`;
    }
    coachOrchestrator.speakGeoInsight(text).catch(() => {});
  };

  const idlingZoneCount = hotspots.filter((h) => h.kind === 'idling_zone').length;
  const alertHotspotCount = hotspots.filter((h) => h.kind === 'alert').length;
  const activeAlert = coachSnapshot.activeProximityAlert;
  const proximityHistory = coachSnapshot.proximityAlertHistory;
  const hasMapHistory =
    hotspots.length > 0 || proximityHistory.length > 0 || routePoints.length > 0;
  const isBusy = coachSnapshot.sarvamBusy;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleCol}>
          <Text style={styles.pageTitle}>Map</Text>
          <View style={styles.poweredByPill}>
            <View style={styles.poweredByDot} />
            <Text style={styles.poweredByText}>OpenStreetMap · Sarvam AI</Text>
          </View>
        </View>

        <View style={styles.voicePill}>
          <Text style={styles.voicePillLabel}>Auto voice</Text>
          <PillSwitch
            value={coachSnapshot.proactiveGeoVoiceEnabled}
            onValueChange={onToggleProactiveVoice}
          />
        </View>
      </View>

      {/* Proactive Geofence Proximity Alert Banner */}
      {activeAlert ? (
        <View style={styles.proximityBanner}>
          <View style={styles.proximityTopRow}>
            <Text style={styles.proximityTag}>
              PROACTIVE ALERT · ~{activeAlert.distanceMeters} m AHEAD
            </Text>
            <TouchableOpacity onPress={() => coachOrchestrator.dismissProximityAlert()}>
              <Text style={styles.dismissText}>Dismiss</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.proximityTitle}>{activeAlert.hotspot.title}</Text>
          <Text style={styles.proximityBody}>{activeAlert.spokenMessage}</Text>
          <TouchableOpacity
            activeOpacity={0.85}
            disabled={isBusy}
            onPress={() => {
              if (!hasSarvamKey) {
                onOpenSettingsForKey();
                return;
              }
              coachOrchestrator
                .speakGeoInsight(
                  activeAlert.spokenMessage,
                  `${activeAlert.hotspot.id}_${coachOrchestrator.getConfig().languageCode}`
                )
                .catch(() => {});
            }}
            style={styles.proximitySpeakBtn}
          >
            {isBusy ? (
              <ActivityIndicator size="small" color={COLORS.ink} />
            ) : (
              <Text style={styles.proximitySpeakText}>🔊  Speak proactive alert</Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}

      {/* OpenStreetMap Leaflet Container */}
      <View style={styles.mapCard}>
        <LeafletWebView
          ref={webViewRef}
          source={htmlSource}
          style={styles.webView}
          originWhitelist={['*']}
          javaScriptEnabled
          domStorageEnabled
          onLoadEnd={() => setWebReady(true)}
          onMessage={handleWebViewMessage}
        />
      </View>

      {/* Route Efficiency & Hotspot Legend */}
      <View style={styles.legendCard}>
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#10B981' }]} />
            <Text style={styles.legendText}>≥15 km/L</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#F59E0B' }]} />
            <Text style={styles.legendText}>10–15</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#EF4444' }]} />
            <Text style={styles.legendText}>&lt;10 km/L</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#3B82F6' }]} />
            <Text style={styles.legendText}>Idling ({idlingZoneCount})</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#EC4899' }]} />
            <Text style={styles.legendText}>Alerts ({alertHotspotCount})</Text>
          </View>
        </View>

        {isDemoMode ? (
          <View style={styles.mapActionsRow}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={handleLoadDemoRoute}
              style={styles.demoRouteBtn}
            >
              <Text style={styles.demoRouteBtnText}>Demo route &amp; zones</Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={handleSimulateApproach}
              style={styles.simulateAlertBtn}
            >
              <Text style={styles.simulateAlertBtnText}>Simulate approach</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <TouchableOpacity
          activeOpacity={0.8}
          disabled={!hasMapHistory}
          onPress={handleClearMapHistory}
          style={[styles.clearHistoryBtn, !hasMapHistory && styles.disabled]}
        >
          <Text style={styles.clearHistoryBtnText}>Clear alerts &amp; map history</Text>
        </TouchableOpacity>
      </View>

      {/* Selected Hotspot Detail Card */}
      {selectedHotspot ? (
        <View style={styles.detailCard}>
          <View style={styles.detailHeaderRow}>
            <Text style={styles.detailTitle}>{selectedHotspot.title}</Text>
            <View
              style={[
                styles.kindPill,
                {
                  backgroundColor:
                    selectedHotspot.kind === 'idling_zone'
                      ? COLORS.metricBattery
                      : COLORS.metricRpm,
                },
              ]}
            >
              <Text style={styles.kindPillText}>
                {selectedHotspot.kind === 'idling_zone' ? 'IDLING ZONE' : 'HOTSPOT'} ·{' '}
                {selectedHotspot.hitCount}×
              </Text>
            </View>
          </View>

          <Text style={styles.detailBody}>{selectedHotspot.message}</Text>
          <Text style={styles.detailMeta}>
            Est. waste: ₹{Math.round(selectedHotspot.estimatedWasteInr)}
            {selectedHotspot.totalIdleSec > 0 ? ` · Idle: ${selectedHotspot.totalIdleSec}s` : ''} ·{' '}
            {selectedHotspot.latitude.toFixed(5)}, {selectedHotspot.longitude.toFixed(5)}
          </Text>

          <TouchableOpacity
            activeOpacity={0.85}
            disabled={isBusy}
            onPress={() => {
              if (!hasSarvamKey) {
                onOpenSettingsForKey();
                return;
              }
              const msg = geoHotspotStore.buildProactiveMessage(selectedHotspot);
              coachOrchestrator
                .speakGeoInsight(
                  msg,
                  `${selectedHotspot.id}_${coachOrchestrator.getConfig().languageCode}`
                )
                .catch(() => {});
            }}
            style={styles.speakBtn}
          >
            {isBusy ? (
              <ActivityIndicator size="small" color={COLORS.ink} />
            ) : (
              <Text style={styles.speakBtnText}>
                {hasSarvamKey ? '🔊  Speak insight via Sarvam' : 'Add Sarvam API key in Settings'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Selected Route Segment Detail Card */}
      {selectedSegment ? (
        <View style={styles.detailCard}>
          <View style={styles.detailHeaderRow}>
            <Text style={styles.detailTitle}>Route segment</Text>
            <View
              style={[
                styles.kindPill,
                {
                  backgroundColor:
                    selectedSegment.tier === 'efficient'
                      ? COLORS.metricCoolant
                      : selectedSegment.tier === 'heavy'
                        ? COLORS.metricRpm
                        : selectedSegment.tier === 'idling'
                          ? COLORS.metricBattery
                          : COLORS.metricSpeed,
                },
              ]}
            >
              <Text style={styles.kindPillText}>{selectedSegment.tier.toUpperCase()}</Text>
            </View>
          </View>

          <Text style={styles.detailMeta}>
            Mileage: {selectedSegment.kmpl !== null ? `${selectedSegment.kmpl} km/L` : '--'} ·
            Speed: {selectedSegment.speedKmh ?? '--'} km/h · RPM:{' '}
            {selectedSegment.rpm ? Math.round(selectedSegment.rpm) : '--'} · Throttle:{' '}
            {selectedSegment.throttlePct ?? '--'}%
          </Text>

          <TouchableOpacity
            activeOpacity={0.85}
            disabled={isBusy}
            onPress={speakSelectedSegment}
            style={styles.speakBtn}
          >
            {isBusy ? (
              <ActivityIndicator size="small" color={COLORS.ink} />
            ) : (
              <Text style={styles.speakBtnText}>🔊  Explain this stretch via Sarvam</Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Collapsible Proximity Recommendation History (default collapsed) */}
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={() => setHistoryExpanded((prev) => !prev)}
        style={styles.sectionHeaderRow}
      >
        <Text style={styles.sectionTitle}>Proximity recommendations</Text>
        <Text style={styles.sectionMeta}>
          {proximityHistory.length} {proximityHistory.length === 1 ? 'alert' : 'alerts'}{' '}
          {historyExpanded ? '▾' : '▸'}
        </Text>
      </TouchableOpacity>

      {historyExpanded ? (
        proximityHistory.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              No proximity alerts triggered yet. When you approach a saved hotspot or idling zone,
              the English recommendation appears here automatically (voice plays only when Auto
              voice is ON).
            </Text>
          </View>
        ) : (
          proximityHistory.map((item, idx) => {
            const timeStr = new Date(item.triggeredAtMs).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });
            return (
              <View key={`${item.hotspot.id}-${item.triggeredAtMs}-${idx}`} style={styles.historyCard}>
                <View style={styles.flex1}>
                  <Text style={styles.historyMeta}>
                    {timeStr} · ~{item.distanceMeters} m · {item.hotspot.title}
                  </Text>
                  <Text style={styles.historyBody}>{item.spokenMessage}</Text>
                </View>
                <TouchableOpacity
                  activeOpacity={0.8}
                  disabled={!hasSarvamKey || isBusy}
                  onPress={() => {
                    coachOrchestrator
                      .speakGeoInsight(
                        item.spokenMessage,
                        `${item.hotspot.id}_${coachOrchestrator.getConfig().languageCode}`
                      )
                      .catch(() => {});
                  }}
                  style={styles.historyPlayBtn}
                >
                  <Text style={styles.historyPlayIcon}>▶</Text>
                </TouchableOpacity>
              </View>
            );
          })
        )
      ) : null}

      {/* Saved Hotspots & Idling Zones List */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>Saved hotspots &amp; idling zones</Text>
        <Text style={styles.sectionMeta}>{hotspots.length}</Text>
      </View>

      {hotspots.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>
            No geotagged alerts or idling zones yet. Drive with GPS enabled—or tap “Demo route &amp;
            zones” above to preview the fuel heatmap, signal idling zones, and proactive Sarvam
            voice alerts.
          </Text>
        </View>
      ) : (
        hotspots.slice(0, 8).map((h) => (
          <TouchableOpacity
            key={h.id}
            activeOpacity={0.8}
            onPress={() => {
              setSelectedHotspot(h);
              setSelectedSegment(null);
            }}
            style={styles.hotspotListRow}
          >
            <View
              style={[
                styles.hotspotDot,
                {
                  backgroundColor:
                    h.kind === 'idling_zone'
                      ? '#3B82F6'
                      : h.ruleId === 'high_rpm_late_shift'
                        ? '#EC4899'
                        : '#F59E0B',
                },
              ]}
            />
            <View style={styles.flex1}>
              <Text style={styles.hotspotRowTitle}>{h.title}</Text>
              <Text style={styles.hotspotRowSub} numberOfLines={1}>
                {h.hitCount}× · Est. ₹{Math.round(h.estimatedWasteInr)} wasted
                {h.totalIdleSec > 0 ? ` · ${h.totalIdleSec}s idle` : ''}
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: COLORS.canvasBg,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 28,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  headerTitleCol: {
    gap: 4,
  },
  pageTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.5,
  },
  poweredByPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: COLORS.coachPlum,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  poweredByDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.metricCoolant,
  },
  poweredByText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.white,
  },
  voicePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.white,
    height: 44,
    borderRadius: RADII.pill,
    paddingLeft: 14,
    paddingRight: 6,
  },
  voicePillLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  proximityBanner: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.coachPlum,
    padding: 16,
    gap: 6,
  },
  proximityTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  proximityTag: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.metricSpeed,
    letterSpacing: 0.4,
  },
  dismissText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.coachPlumText,
  },
  proximityTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.white,
  },
  proximityBody: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.coachPlumText,
    lineHeight: 19,
  },
  proximitySpeakBtn: {
    marginTop: 6,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.metricSpeed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  proximitySpeakText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.ink,
  },
  mapCard: {
    height: 310,
    borderRadius: RADII.card,
    overflow: 'hidden',
    backgroundColor: COLORS.white,
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  webView: {
    flex: 1,
    backgroundColor: COLORS.canvasBg,
  },
  legendCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 14,
    gap: 12,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    alignItems: 'center',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
  },
  mapActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  demoRouteBtn: {
    flex: 1,
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  demoRouteBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.ink,
  },
  simulateAlertBtn: {
    flex: 1,
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.metricSpeed,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  simulateAlertBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.ink,
  },
  clearHistoryBtn: {
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.canvasBg,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearHistoryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.dangerText,
  },
  disabled: {
    opacity: 0.45,
  },
  detailCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 18,
    gap: 8,
  },
  detailHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  detailTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.ink,
    flex: 1,
  },
  kindPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  kindPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.ink,
  },
  detailBody: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.ink,
    lineHeight: 20,
  },
  detailMeta: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  speakBtn: {
    marginTop: 4,
    height: 48,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speakBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.ink,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingTop: 6,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.ink,
  },
  sectionMeta: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.subtext,
  },
  emptyCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 18,
  },
  emptyText: {
    fontSize: 13,
    color: COLORS.subtext,
    lineHeight: 20,
  },
  hotspotListRow: {
    borderRadius: RADII.row,
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  hotspotDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: COLORS.ink,
  },
  flex1: {
    flex: 1,
  },
  hotspotRowTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.ink,
  },
  hotspotRowSub: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.subtext,
    marginTop: 2,
  },
  chevron: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.subtext,
  },
  historyCard: {
    borderRadius: RADII.row,
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  historyMeta: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.subtext,
    marginBottom: 4,
  },
  historyBody: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
    lineHeight: 20,
  },
  historyPlayBtn: {
    width: 40,
    height: 40,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyPlayIcon: {
    color: COLORS.white,
    fontSize: 13,
    marginLeft: 2,
  },
});
