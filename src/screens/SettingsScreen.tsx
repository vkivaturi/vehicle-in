import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SarvamLanguageCode, SUPPORTED_LANGUAGES } from '../coach';
import { PillSwitch } from '../components/ColourBlockPrimitives';
import { APP_VERSION } from './AboutScreen';
import { formatBytes } from '../storage/readingsStorage';
import { COLORS, RADII } from '../theme/colourBlock';
import {
  DiscoveredDevice,
  GeoCoordinates,
  ObdAdapterInfo,
  StorageStats,
} from '../types/obd';

const INTERVAL_CYCLE = [1, 5, 10, 15, 30, 45, 60] as const;

export interface SettingsScreenProps {
  connectionState: 'disconnected' | 'scanning' | 'connecting' | 'connected' | 'simulated';
  connectedDeviceName: string | null;
  adapterInfo: ObdAdapterInfo | null;
  devices: DiscoveredDevice[];
  pollIntervalSec: number;
  backgroundEnabled: boolean;
  beepEnabled: boolean;
  currentLocation: GeoCoordinates | null;
  locationReady: boolean;
  sarvamApiKey: string;
  languageCode: SarvamLanguageCode;
  tipFrequencyLabel: string;
  activeRuleCount: number;
  totalRuleCount: number;
  storageStats: StorageStats;
  totalPrunedSession: number;
  onStartScan: () => void;
  onStopScan: () => void;
  onConnectDevice: (device: DiscoveredDevice) => void;
  onDisconnect: () => void;
  onChangeInterval: (sec: number) => void;
  onToggleBackground: (enabled: boolean) => void;
  onToggleBeep: (enabled: boolean) => void;
  onCycleTipFrequency: () => void;
  onOpenMonitorRules: () => void;
  onChangeSarvamKey: (key: string) => void;
  onCycleLanguage: () => void;
  onClearStorage: () => void;
  onToggleDemoMode: (enable: boolean) => void;
  onOpenDebugger: () => void;
  onOpenAbout: () => void;
}

export function SettingsScreen({
  connectionState,
  connectedDeviceName,
  adapterInfo,
  devices,
  pollIntervalSec,
  backgroundEnabled,
  beepEnabled,
  currentLocation,
  locationReady,
  sarvamApiKey,
  languageCode,
  tipFrequencyLabel,
  activeRuleCount,
  totalRuleCount,
  storageStats,
  totalPrunedSession,
  onStartScan,
  onStopScan,
  onConnectDevice,
  onDisconnect,
  onChangeInterval,
  onToggleBackground,
  onToggleBeep,
  onCycleTipFrequency,
  onOpenMonitorRules,
  onChangeSarvamKey,
  onCycleLanguage,
  onClearStorage,
  onToggleDemoMode,
  onOpenDebugger,
  onOpenAbout,
}: SettingsScreenProps) {
  const [editingKey, setEditingKey] = useState<boolean>(!sarvamApiKey);

  const isConnectedOrSim = connectionState === 'connected' || connectionState === 'simulated';
  const isScanning = connectionState === 'scanning';
  const isConnecting = connectionState === 'connecting';
  const isDemo = connectionState === 'simulated';

  const activeLang =
    SUPPORTED_LANGUAGES.find((l) => l.code === languageCode) ?? SUPPORTED_LANGUAGES[0];

  const maskedKey = sarvamApiKey.trim()
    ? `Saved ••••${sarvamApiKey.trim().slice(-4)}`
    : 'Not set';

  const handleCycleInterval = () => {
    const idx = INTERVAL_CYCLE.findIndex((v) => v >= pollIntervalSec);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % INTERVAL_CYCLE.length;
    onChangeInterval(INTERVAL_CYCLE[nextIdx]);
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.headerRow}>
        <Text style={styles.pageTitle}>Settings</Text>
      </View>

      {/* Hero Orange Adapter Card */}
      <View style={styles.heroCard}>
        <View style={styles.heroStatusRow}>
          <Text style={styles.btGlyph}>ᛒ</Text>
          <Text style={styles.heroStatusLabel}>
            {connectionState === 'connected'
              ? 'Connected'
              : connectionState === 'simulated'
                ? 'Demo Mode Active'
                : isScanning
                  ? 'Scanning nearby BLE...'
                  : isConnecting
                    ? 'Connecting...'
                    : 'Not connected'}
          </Text>
        </View>

        <View style={styles.heroInfoBlock}>
          <Text style={styles.heroAdapterName} numberOfLines={1}>
            {connectedDeviceName ?? 'Vgate iCar Pro'}
          </Text>
          <Text style={styles.heroAdapterSub}>
            {adapterInfo?.elmVersion ?? 'ELM327 BLE'} ·{' '}
            {adapterInfo?.protocol ?? 'Tap Scan to connect'}
          </Text>
          {adapterInfo?.vin ? (
            <Text style={styles.heroAdapterSub}>VIN {adapterInfo.vin}</Text>
          ) : null}
        </View>

        <View style={styles.heroBtnRow}>
          {isConnectedOrSim ? (
            <TouchableOpacity activeOpacity={0.85} onPress={onDisconnect} style={styles.heroPillBtn}>
              <Text style={styles.heroPillBtnText}>Disconnect</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            activeOpacity={0.85}
            disabled={isConnecting}
            onPress={isScanning ? onStopScan : onStartScan}
            style={styles.heroPillBtn}
          >
            {isScanning || isConnecting ? (
              <ActivityIndicator size="small" color={COLORS.ink} />
            ) : (
              <Text style={styles.heroPillBtnText}>
                {isConnectedOrSim ? 'Scan again' : 'Scan OBD-II'}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Discovered BLE Devices List */}
        {devices.length > 0 && !isConnectedOrSim ? (
          <View style={styles.deviceList}>
            {devices.slice(0, 6).map((dev) => (
              <TouchableOpacity
                key={dev.id}
                activeOpacity={0.8}
                onPress={() => onConnectDevice(dev)}
                style={styles.deviceRow}
              >
                <View style={styles.flex1}>
                  <Text style={styles.deviceName} numberOfLines={1}>
                    {dev.name || dev.localName || 'Unnamed BLE Device'}
                    {dev.isLikelyObd ? ' · OBD' : ''}
                  </Text>
                  <Text style={styles.deviceMeta}>RSSI {dev.rssi ?? '--'} dBm</Text>
                </View>
                <Text style={styles.connectTag}>Connect ›</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>

      {/* Logging Group */}
      <Text style={styles.groupTitle}>Logging</Text>
      <View style={styles.groupCard}>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={handleCycleInterval}
          style={[styles.row, styles.rowBorder]}
        >
          <Text style={styles.rowLabel}>Interval</Text>
          <Text style={styles.rowValue}>{pollIntervalSec} s</Text>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>

        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.flex1}>
            <Text style={styles.rowLabel}>Run in background</Text>
            <Text style={styles.rowSub}>
              Keeps logging when the screen is locked. Needs Always location.
            </Text>
          </View>
          <PillSwitch value={backgroundEnabled} onValueChange={onToggleBackground} />
        </View>

        <View style={styles.row}>
          <Text style={styles.rowLabel}>Beep on each reading</Text>
          <PillSwitch value={beepEnabled} onValueChange={onToggleBeep} />
        </View>
      </View>

      {/* Location Group */}
      <Text style={styles.groupTitle}>Location</Text>
      <View style={styles.groupCard}>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>GPS</Text>
          <Text style={styles.rowValueRight} numberOfLines={1}>
            {currentLocation
              ? `${currentLocation.latitude.toFixed(5)}, ${currentLocation.longitude.toFixed(5)}` +
                (currentLocation.accuracy !== null ? ` · ±${currentLocation.accuracy} m` : '')
              : locationReady
                ? 'Acquiring fix...'
                : 'Permission needed'}
          </Text>
        </View>
      </View>

      {/* Voice Coach Group */}
      <View style={styles.groupHeaderRow}>
        <Text style={styles.groupTitleInline}>Voice coach</Text>
        <View style={styles.poweredByPill}>
          <View style={styles.poweredByDot} />
          <Text style={styles.poweredByText}>Powered by Sarvam AI</Text>
        </View>
      </View>
      <View style={styles.groupCard}>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={onCycleTipFrequency}
          style={[styles.row, styles.rowBorder]}
        >
          <Text style={styles.rowLabel}>Insight check frequency</Text>
          <Text style={styles.rowValue}>Every {tipFrequencyLabel}</Text>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={onOpenMonitorRules}
          style={[styles.row, styles.rowBorder]}
        >
          <Text style={styles.rowLabel}>Monitor rules</Text>
          <Text style={styles.rowValue}>
            {activeRuleCount}/{totalRuleCount} active
          </Text>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setEditingKey((prev) => !prev)}
          style={[styles.row, styles.rowBorder]}
        >
          <Text style={styles.rowLabel}>Sarvam API key</Text>
          <Text style={styles.rowValue}>{maskedKey}</Text>
          <Text style={styles.chevron}>{editingKey ? '▾' : '›'}</Text>
        </TouchableOpacity>

        {editingKey ? (
          <View style={[styles.keyEditorRow, styles.rowBorder]}>
            <TextInput
              style={styles.keyInput}
              value={sarvamApiKey}
              onChangeText={onChangeSarvamKey}
              placeholder="Paste Sarvam API key"
              placeholderTextColor="#9A7C90"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />
          </View>
        ) : null}

        <TouchableOpacity activeOpacity={0.75} onPress={onCycleLanguage} style={styles.row}>
          <Text style={styles.rowLabel}>Language</Text>
          <Text style={styles.rowValue}>{activeLang.nativeLabel}</Text>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>
      </View>

      {/* Storage Group */}
      <Text style={styles.groupTitle}>Storage</Text>
      <View style={styles.groupCard}>
        <View style={[styles.row, styles.rowBorder]}>
          <Text style={styles.rowLabel}>Used</Text>
          <Text style={styles.rowValue}>
            {formatBytes(storageStats.sizeBytes)} of {formatBytes(storageStats.maxBytes)}
          </Text>
        </View>

        <View style={[styles.row, styles.rowBorder]}>
          <Text style={styles.rowLabel}>Auto-removed</Text>
          <Text style={styles.rowValue}>{totalPrunedSession} readings</Text>
        </View>

        <TouchableOpacity
          activeOpacity={0.75}
          disabled={storageStats.readingCount === 0}
          onPress={onClearStorage}
          style={[styles.row, storageStats.readingCount === 0 && styles.disabled]}
        >
          <Text style={styles.dangerLabel}>Clear all readings</Text>
        </TouchableOpacity>
      </View>

      {/* Developer Group */}
      <Text style={styles.groupTitle}>Developer</Text>
      <View style={styles.groupCard}>
        <View style={[styles.row, styles.rowBorder]}>
          <View style={styles.flex1}>
            <Text style={styles.rowLabel}>Demo mode</Text>
            <Text style={styles.rowSub}>Simulated adapter and readings</Text>
          </View>
          <PillSwitch value={isDemo} onValueChange={onToggleDemoMode} />
        </View>

        <TouchableOpacity activeOpacity={0.75} onPress={onOpenDebugger} style={styles.row}>
          <View style={styles.flex1}>
            <Text style={styles.rowLabel}>Debugger & health</Text>
            <Text style={styles.rowSub}>BLE, OBD-II, SQLite & Sarvam connection logs</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.infoBanner}>
        <Text style={styles.infoBannerText}>
          Real Bluetooth needs a development build. Expo Go can only run Demo mode.
        </Text>
      </View>

      {/* About Group */}
      <Text style={styles.groupTitle}>About</Text>
      <View style={styles.groupCard}>
        <TouchableOpacity activeOpacity={0.75} onPress={onOpenAbout} style={styles.row}>
          <View style={styles.flex1}>
            <Text style={styles.rowLabel}>About Vehicle OBD</Text>
            <Text style={styles.rowSub}>App info, version & build date</Text>
          </View>
          <Text style={styles.rowValue}>v{APP_VERSION}</Text>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>
      </View>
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
    paddingVertical: 4,
  },
  pageTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.5,
  },
  heroCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.brand,
    padding: 20,
    gap: 14,
  },
  heroStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  btGlyph: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.ink,
  },
  heroStatusLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  heroInfoBlock: {
    gap: 2,
  },
  heroAdapterName: {
    fontSize: 32,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.6,
  },
  heroAdapterSub: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.ink,
  },
  heroBtnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  heroPillBtn: {
    flex: 1,
    height: 48,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  heroPillBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.ink,
  },
  deviceList: {
    gap: 8,
    marginTop: 4,
  },
  deviceRow: {
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  deviceName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  deviceMeta: {
    fontSize: 12,
    color: COLORS.subtext,
  },
  connectTag: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.brandDark,
  },
  groupTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
    paddingHorizontal: 4,
    paddingTop: 10,
  },
  groupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingTop: 10,
    gap: 8,
  },
  groupTitleInline: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
  },
  poweredByPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.coachPlum,
    paddingHorizontal: 10,
    paddingVertical: 4,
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
    letterSpacing: 0.2,
  },
  groupCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    paddingHorizontal: 20,
  },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  flex1: {
    flex: 1,
  },
  rowLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
    flex: 1,
  },
  rowSub: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.subtext,
    marginTop: 2,
    lineHeight: 18,
  },
  rowValue: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  rowValueRight: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.subtext,
    textAlign: 'right',
    flex: 1,
  },
  chevron: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.subtext,
  },
  keyEditorRow: {
    paddingVertical: 10,
  },
  keyInput: {
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.ink,
  },
  dangerLabel: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.dangerText,
  },
  disabled: {
    opacity: 0.45,
  },
  infoBanner: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.infoBanner,
    padding: 18,
  },
  infoBannerText: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.ink,
    lineHeight: 20,
  },
});
