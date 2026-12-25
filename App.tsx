import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { playReadingBeep, releaseBeepPlayer, setBeepBackgroundEnabled } from './src/audio/beep';
import { coachOrchestrator } from './src/coach';
import { VoiceCoachCard } from './src/components/VoiceCoachCard';
import {
  disableBackgroundTracking,
  enableBackgroundTracking,
  getLatestCoordinates,
  refreshCoordinatesOnce,
  setCoordinatesListener,
  startForegroundLocation,
  stopAllLocationTracking,
} from './src/location/locationTracker';
import { bleObdClient, generateSimulatedDump } from './src/obd/bleObdClient';
import {
  appendReading,
  clearAllReadings,
  exportReadingsFile,
  formatBytes,
  getStorageOverview,
  MAX_STORAGE_BYTES,
} from './src/storage/readingsStorage';
import {
  DiscoveredDevice,
  GeoCoordinates,
  ObdAdapterInfo,
  ObdReadingDump,
  StorageStats,
} from './src/types/obd';

const MIN_POLL_SEC = 1;
const MAX_POLL_SEC = 60;
const DEFAULT_POLL_SEC = 30;
const INTERVAL_PRESETS = [1, 5, 10, 30, 60] as const;
const RECENT_READINGS_LIMIT = 10;

type ConnectionState = 'disconnected' | 'scanning' | 'connecting' | 'connected' | 'simulated';

export default function App() {
  const bleAvailable = bleObdClient.isBleAvailable();

  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [connectedDeviceName, setConnectedDeviceName] = useState<string | null>(null);
  const [gattProfileName, setGattProfileName] = useState<string | null>(null);
  const [adapterInfo, setAdapterInfo] = useState<ObdAdapterInfo | null>(null);
  const [supportedPidCount, setSupportedPidCount] = useState<number>(0);
  const [pidsFromVehicle, setPidsFromVehicle] = useState<boolean>(false);

  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>('Ready to scan for Vgate iCar Pro');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [pollIntervalSec, setPollIntervalSec] = useState<number>(DEFAULT_POLL_SEC);
  const [intervalInput, setIntervalInput] = useState<string>(String(DEFAULT_POLL_SEC));
  const [backgroundEnabled, setBackgroundEnabled] = useState<boolean>(false);
  const [currentLocation, setCurrentLocation] = useState<GeoCoordinates | null>(null);
  const [locationReady, setLocationReady] = useState<boolean>(false);

  const [isLogging, setIsLogging] = useState<boolean>(false);
  const [isTakingReading, setIsTakingReading] = useState<boolean>(false);
  const [secondsToNext, setSecondsToNext] = useState<number>(DEFAULT_POLL_SEC);

  const [storageStats, setStorageStats] = useState<StorageStats>({
    readingCount: 0,
    sizeBytes: 0,
    maxBytes: MAX_STORAGE_BYTES,
    prunedCount: 0,
  });
  const [totalPrunedSession, setTotalPrunedSession] = useState<number>(0);
  const [recentReadings, setRecentReadings] = useState<ObdReadingDump[]>([]);
  const [selectedReadingId, setSelectedReadingId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const loggingActiveRef = useRef<boolean>(false);
  const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextPollAtRef = useRef<number | null>(null);
  const pollIntervalMsRef = useRef<number>(DEFAULT_POLL_SEC * 1000);
  const connectionStateRef = useRef<ConnectionState>(connectionState);

  useEffect(() => {
    connectionStateRef.current = connectionState;
  }, [connectionState]);

  useEffect(() => {
    pollIntervalMsRef.current = pollIntervalSec * 1000;
  }, [pollIntervalSec]);

  // Load persisted readings overview and start GPS tracking on startup
  useEffect(() => {
    getStorageOverview(RECENT_READINGS_LIMIT)
      .then(({ stats, recentReadings: recent }) => {
        setStorageStats(stats);
        setRecentReadings(recent);
        if (recent.length > 0) {
          setSelectedReadingId(recent[0].id);
        }
      })
      .catch((err) => {
        console.warn('Failed to load storage overview:', err);
      });

    setCoordinatesListener((coords) => {
      setCurrentLocation(coords);
    });

    startForegroundLocation()
      .then(({ granted }) => {
        setLocationReady(granted);
      })
      .catch(() => {
        setLocationReady(false);
      });

    return () => {
      loggingActiveRef.current = false;
      if (pollTimeoutRef.current) clearTimeout(pollTimeoutRef.current);
      setCoordinatesListener(null);
      stopAllLocationTracking().catch(() => {});
      bleObdClient.stopScan();
      bleObdClient.disconnect().catch(() => {});
      coachOrchestrator.stopSpeaking();
      releaseBeepPlayer();
    };
  }, []);

  // UI countdown ticker while auto-logging
  useEffect(() => {
    if (!isLogging) {
      setSecondsToNext(pollIntervalSec);
      return;
    }

    const ticker = setInterval(() => {
      if (nextPollAtRef.current) {
        const remaining = Math.max(0, Math.ceil((nextPollAtRef.current - Date.now()) / 1000));
        setSecondsToNext(remaining);
      }
    }, 250);

    return () => clearInterval(ticker);
  }, [isLogging, pollIntervalSec]);

  const stopLoggingLoop = useCallback(() => {
    loggingActiveRef.current = false;
    nextPollAtRef.current = null;
    if (pollTimeoutRef.current) {
      clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }
    setIsLogging(false);
  }, []);

  const takeSingleDump = useCallback(async (): Promise<boolean> => {
    const mode = connectionStateRef.current;
    if (mode !== 'connected' && mode !== 'simulated') {
      return false;
    }

    setIsTakingReading(true);
    setErrorMessage(null);
    setStatusMessage('Dumping all available OBD-II data...');

    try {
      const baseDump =
        mode === 'simulated'
          ? generateSimulatedDump()
          : await bleObdClient.dumpAllAvailableData();

      // Attach latest GPS geo coordinates (non-blocking if watcher already has a fix)
      const location = getLatestCoordinates() ?? (await refreshCoordinatesOnce());
      const dump: ObdReadingDump = {
        ...baseDump,
        location: location ?? null,
      };

      if (mode === 'connected') {
        setSupportedPidCount(dump.supportedPids.length);
        setPidsFromVehicle(Boolean(dump.pidsDiscoveredFromVehicle));
        setAdapterInfo(dump.adapterInfo);
      }

      const stats = await appendReading(dump);
      setStorageStats(stats);
      setRecentReadings((prev) => [dump, ...prev].slice(0, RECENT_READINGS_LIMIT));
      setSelectedReadingId(dump.id);
      if (stats.prunedCount > 0) {
        setTotalPrunedSession((prev) => prev + stats.prunedCount);
      }

      // Beep immediately after the reading is captured and stored
      await playReadingBeep();

      // Feed reading into Voice Eco-Driving Coach orchestrator (non-blocking)
      coachOrchestrator.processObdReading(dump).catch((coachErr) => {
        console.warn('Voice coach processing failed:', coachErr);
      });

      const pidCount = Object.keys(dump.pids).length;
      setStatusMessage(
        `Captured ${pidCount} PIDs in ${dump.durationMs} ms` +
          (dump.location ? ' + GPS' : '') +
          (stats.prunedCount > 0 ? ` (pruned ${stats.prunedCount} oldest)` : '')
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to read OBD data';
      setErrorMessage(msg);
      setStatusMessage('Reading failed — will retry on next cycle');
      return false;
    } finally {
      setIsTakingReading(false);
    }
  }, []);

  const startLoggingLoop = useCallback(() => {
    if (loggingActiveRef.current) return;
    loggingActiveRef.current = true;
    setIsLogging(true);

    const runCycle = async () => {
      if (!loggingActiveRef.current) return;
      nextPollAtRef.current = null;
      await takeSingleDump();
      if (!loggingActiveRef.current) return;

      const delayMs = pollIntervalMsRef.current;
      nextPollAtRef.current = Date.now() + delayMs;
      setSecondsToNext(Math.round(delayMs / 1000));
      pollTimeoutRef.current = setTimeout(runCycle, delayMs);
    };

    runCycle();
  }, [takeSingleDump]);

  const applyPollInterval = useCallback(
    (nextSec: number) => {
      const clamped = Math.max(MIN_POLL_SEC, Math.min(MAX_POLL_SEC, Math.round(nextSec)));
      setPollIntervalSec(clamped);
      setIntervalInput(String(clamped));
      pollIntervalMsRef.current = clamped * 1000;

      // If currently waiting for the next tick, reschedule immediately with the new interval
      if (loggingActiveRef.current && pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current);
        pollTimeoutRef.current = null;
        nextPollAtRef.current = Date.now() + clamped * 1000;
        setSecondsToNext(clamped);
        pollTimeoutRef.current = setTimeout(() => {
          loggingActiveRef.current = false;
          startLoggingLoop();
        }, clamped * 1000);
      } else if (!loggingActiveRef.current) {
        setSecondsToNext(clamped);
      }
    },
    [startLoggingLoop]
  );

  const handleToggleBackground = useCallback(async (nextValue: boolean) => {
    setErrorMessage(null);
    if (nextValue) {
      const res = await enableBackgroundTracking();
      if (!res.enabled) {
        setBackgroundEnabled(false);
        setErrorMessage(res.error ?? 'Could not enable background mode.');
        return;
      }
      await setBeepBackgroundEnabled(true);
      coachOrchestrator.setBackgroundAudioEnabled(true);
      setBackgroundEnabled(true);
      setLocationReady(true);
      setStatusMessage('Background logging enabled (BLE + GPS stay active with screen locked)');
    } else {
      await disableBackgroundTracking();
      await setBeepBackgroundEnabled(false);
      coachOrchestrator.setBackgroundAudioEnabled(false);
      setBackgroundEnabled(false);
      setStatusMessage('Background logging disabled');
    }
  }, []);

  const handleStartScan = useCallback(async () => {
    setErrorMessage(null);
    if (!bleAvailable) {
      setErrorMessage(
        'Native Bluetooth is unavailable in Expo Go. Build an Expo Development Build for your iPhone, or use Demo Mode below to test.'
      );
      return;
    }

    const btState = await bleObdClient.getBluetoothState();
    if (btState === 'PoweredOff') {
      setErrorMessage('Bluetooth is turned off on your iPhone. Please enable Bluetooth in Settings.');
      return;
    }

    setDevices([]);
    setConnectionState('scanning');
    setStatusMessage('Scanning for Vgate iCar Pro BLE adapter...');

    bleObdClient.startScan(
      (device) => {
        setDevices((prev) => {
          const next = prev.filter((d) => d.id !== device.id);
          next.push(device);
          next.sort((a, b) => {
            if (a.isLikelyObd !== b.isLikelyObd) return a.isLikelyObd ? -1 : 1;
            return (b.rssi ?? -100) - (a.rssi ?? -100);
          });
          return next;
        });
      },
      (errMsg) => {
        setErrorMessage(errMsg);
        setConnectionState('disconnected');
        setStatusMessage('Scan stopped');
      }
    );
  }, [bleAvailable]);

  const handleStopScan = useCallback(() => {
    bleObdClient.stopScan();
    setConnectionState('disconnected');
    setStatusMessage('Scan stopped');
  }, []);

  const handleConnectDevice = useCallback(
    async (device: DiscoveredDevice) => {
      setErrorMessage(null);
      setConnectionState('connecting');
      const label = device.name || device.localName || device.id;
      setStatusMessage(`Connecting & initializing ELM327 on ${label}...`);

      try {
        const result = await bleObdClient.connect(device.id, () => {
          stopLoggingLoop();
          setConnectionState('disconnected');
          setConnectedDeviceName(null);
          setGattProfileName(null);
          setStatusMessage('OBD adapter disconnected');
        });

        setConnectedDeviceName(label);
        setGattProfileName(result.profileName);
        setAdapterInfo(result.adapterInfo);
        setSupportedPidCount(result.supportedPids.length);
        setPidsFromVehicle(bleObdClient.getPidsDiscoveredFromVehicle());
        setConnectionState('connected');
        connectionStateRef.current = 'connected';
        setStatusMessage(
          `Connected (${result.supportedPids.length} PIDs). Starting ${pollIntervalSec}s logger...`
        );

        // Automatically begin dumping once connected
        startLoggingLoop();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Connection failed';
        setErrorMessage(msg);
        setConnectionState('disconnected');
        setStatusMessage('Connection failed');
      }
    },
    [pollIntervalSec, startLoggingLoop, stopLoggingLoop]
  );

  const handleStartSimulated = useCallback(() => {
    bleObdClient.stopScan();
    setErrorMessage(null);
    setConnectedDeviceName('Vgate iCar Pro (Demo Mode)');
    setGattProfileName('Simulated ELM327');
    setAdapterInfo({
      elmVersion: 'ELM327 v2.3 (Simulated)',
      protocol: 'ISO 15765-4 (CAN 11/500)',
      batteryVoltage: '14.1V',
      vin: 'SIMULATEDVIN00001',
    });
    setSupportedPidCount(9);
    setPidsFromVehicle(true);
    setConnectionState('simulated');
    connectionStateRef.current = 'simulated';
    setStatusMessage(`Demo Mode active — taking a dump every ${pollIntervalSec}s`);
    startLoggingLoop();
  }, [pollIntervalSec, startLoggingLoop]);

  const handleDisconnect = useCallback(async () => {
    stopLoggingLoop();
    await bleObdClient.disconnect();
    setConnectionState('disconnected');
    setConnectedDeviceName(null);
    setGattProfileName(null);
    setAdapterInfo(null);
    setSupportedPidCount(0);
    setPidsFromVehicle(false);
    setStatusMessage('Disconnected');
  }, [stopLoggingLoop]);

  const handleExport = useCallback(async () => {
    setErrorMessage(null);
    setIsExporting(true);
    try {
      const result = await exportReadingsFile();
      setStatusMessage(
        `Shared ${result.fileName} (${result.readingCount} readings, ${formatBytes(result.sizeBytes)})`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed';
      setErrorMessage(msg);
    } finally {
      setIsExporting(false);
    }
  }, []);

  const handleClearStorage = useCallback(() => {
    Alert.alert(
      'Clear Stored Readings?',
      'This will permanently delete all locally stored OBD-II readings.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete All',
          style: 'destructive',
          onPress: async () => {
            const stats = await clearAllReadings();
            setStorageStats(stats);
            setRecentReadings([]);
            setSelectedReadingId(null);
            setTotalPrunedSession(0);
            setStatusMessage('Cleared all stored readings');
          },
        },
      ]
    );
  }, []);

  const isConnectedOrSim = connectionState === 'connected' || connectionState === 'simulated';
  const storagePct = Math.min(100, (storageStats.sizeBytes / storageStats.maxBytes) * 100);
  const selectedReading =
    recentReadings.find((r) => r.id === selectedReadingId) ?? recentReadings[0] ?? null;
  const selectedPidEntries = selectedReading ? Object.values(selectedReading.pids) : [];

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>Vehicle OBD Logger</Text>
            <View
              style={[
                styles.statusPill,
                isConnectedOrSim
                  ? styles.pillGreen
                  : connectionState === 'scanning' || connectionState === 'connecting'
                    ? styles.pillBlue
                    : styles.pillGray,
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  isConnectedOrSim
                    ? styles.pillTextGreen
                    : connectionState === 'scanning' || connectionState === 'connecting'
                      ? styles.pillTextBlue
                      : styles.pillTextGray,
                ]}
              >
                {connectionState.toUpperCase()}
              </Text>
            </View>
          </View>
          <Text style={styles.subtitle}>
            Vgate iCar Pro BLE 4.0 • {pollIntervalSec}s Dump • GPS • 10 MB Ring Buffer
          </Text>
          <Text style={styles.statusLine}>{statusMessage}</Text>
          {errorMessage ? <Text style={styles.errorBanner}>{errorMessage}</Text> : null}
          {!bleAvailable ? (
            <View style={styles.noticeBox}>
              <Text style={styles.noticeTitle}>Development Build Required for Real BLE</Text>
              <Text style={styles.noticeBody}>
                Expo Go does not include native Bluetooth (`react-native-ble-plx`). Use Demo Mode
                below to test 30s logging, beep, 10 MB pruning, and WhatsApp/Mail export right now,
                or build a Development Build for your iPhone.
              </Text>
            </View>
          ) : null}
        </View>

        {/* Connection & Bluetooth Scanner Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>1. OBD-II Bluetooth Connection</Text>

          {!isConnectedOrSim ? (
            <>
              <View style={styles.buttonRow}>
                {connectionState === 'scanning' ? (
                  <TouchableOpacity
                    style={[styles.button, styles.buttonSecondary, styles.flex1]}
                    onPress={handleStopScan}
                  >
                    <Text style={styles.buttonSecondaryText}>Stop Scan</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={[styles.button, styles.buttonPrimary, styles.flex1]}
                    onPress={handleStartScan}
                    disabled={connectionState === 'connecting'}
                  >
                    <Text style={styles.buttonPrimaryText}>
                      {connectionState === 'connecting' ? 'Connecting...' : 'Scan BLE Devices'}
                    </Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={[styles.button, styles.buttonOutline]}
                  onPress={handleStartSimulated}
                  disabled={connectionState === 'connecting'}
                >
                  <Text style={styles.buttonOutlineText}>Demo Mode</Text>
                </TouchableOpacity>
              </View>

              {connectionState === 'scanning' ? (
                <View style={styles.scanningRow}>
                  <ActivityIndicator size="small" color="#2563EB" />
                  <Text style={styles.mutedText}>
                    Looking for IOS-Vlink / Vgate iCar Pro...
                  </Text>
                </View>
              ) : null}

              {devices.length > 0 ? (
                <View style={styles.deviceList}>
                  {devices.map((dev) => (
                    <TouchableOpacity
                      key={dev.id}
                      style={[
                        styles.deviceItem,
                        dev.isLikelyObd ? styles.deviceItemHighlight : null,
                      ]}
                      onPress={() => handleConnectDevice(dev)}
                    >
                      <View style={styles.flex1}>
                        <View style={styles.deviceNameRow}>
                          <Text style={styles.deviceName}>
                            {dev.name || dev.localName || 'Unnamed BLE Device'}
                          </Text>
                          {dev.isLikelyObd ? (
                            <View style={styles.obdTag}>
                              <Text style={styles.obdTagText}>OBD</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.deviceMeta}>
                          {dev.id.slice(0, 18)} • RSSI: {dev.rssi ?? 'N/A'} dBm
                        </Text>
                      </View>
                      <Text style={styles.connectLink}>Connect</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </>
          ) : (
            <View>
              <Text style={styles.connectedTitle}>{connectedDeviceName}</Text>
              <Text style={styles.deviceMeta}>
                Profile: {gattProfileName ?? 'BLE'} • PIDs: {supportedPidCount} (
                {pidsFromVehicle ? 'discovered from ECU' : 'fallback — will auto-discover when engine starts'}
                )
              </Text>
              {adapterInfo ? (
                <Text style={styles.deviceMeta}>
                  {adapterInfo.elmVersion || 'ELM327'} • {adapterInfo.protocol || 'Auto'} •{' '}
                  {adapterInfo.batteryVoltage || '--'}
                </Text>
              ) : null}
              <TouchableOpacity
                style={[styles.button, styles.buttonDangerOutline, { marginTop: 12 }]}
                onPress={handleDisconnect}
              >
                <Text style={styles.buttonDangerText}>Disconnect</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Configurable Auto-Logger, Background Mode & GPS Card */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>2. Auto-Dump, Interval & Background</Text>
            {isLogging ? (
              <Text style={styles.timerBadge}>
                {isTakingReading ? 'Reading...' : `Next in ${secondsToNext}s`}
              </Text>
            ) : null}
          </View>

          {/* Interval Selector (1s - 60s) */}
          <Text style={styles.sectionLabel}>Ping Interval (1 – 60 seconds)</Text>
          <View style={styles.intervalRow}>
            <TouchableOpacity
              style={styles.stepButton}
              onPress={() => applyPollInterval(pollIntervalSec - 1)}
            >
              <Text style={styles.stepButtonText}>−</Text>
            </TouchableOpacity>
            <TextInput
              style={styles.intervalInput}
              keyboardType="number-pad"
              value={intervalInput}
              onChangeText={(txt) => {
                const digits = txt.replace(/[^0-9]/g, '');
                setIntervalInput(digits);
                const parsed = parseInt(digits, 10);
                if (!Number.isNaN(parsed) && parsed >= MIN_POLL_SEC && parsed <= MAX_POLL_SEC) {
                  applyPollInterval(parsed);
                }
              }}
              onBlur={() => {
                const parsed = parseInt(intervalInput, 10);
                applyPollInterval(Number.isNaN(parsed) ? pollIntervalSec : parsed);
              }}
              maxLength={2}
            />
            <Text style={styles.intervalUnit}>sec</Text>
            <TouchableOpacity
              style={styles.stepButton}
              onPress={() => applyPollInterval(pollIntervalSec + 1)}
            >
              <Text style={styles.stepButtonText}>+</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.presetRow}>
            {INTERVAL_PRESETS.map((sec) => {
              const active = pollIntervalSec === sec;
              return (
                <TouchableOpacity
                  key={sec}
                  style={[styles.presetChip, active ? styles.presetChipActive : null]}
                  onPress={() => applyPollInterval(sec)}
                >
                  <Text
                    style={[styles.presetChipText, active ? styles.presetChipTextActive : null]}
                  >
                    {sec}s
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Background Mode Toggle */}
          <View style={styles.toggleRow}>
            <View style={styles.flex1}>
              <Text style={styles.toggleTitle}>Run in Background</Text>
              <Text style={styles.mutedText}>
                {backgroundEnabled
                  ? 'Active — BLE & GPS logging continues when screen is locked or using Maps'
                  : 'Keep logging when screen locks or switching apps (requires "Always" Location)'}
              </Text>
            </View>
            <Switch
              value={backgroundEnabled}
              onValueChange={handleToggleBackground}
              trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
              thumbColor={backgroundEnabled ? '#2563EB' : '#F8FAFC'}
            />
          </View>

          {/* Live GPS Status */}
          <View style={styles.gpsBox}>
            <Text style={styles.gpsLabel}>GPS Coordinates:</Text>
            <Text style={styles.gpsValue}>
              {currentLocation
                ? `${currentLocation.latitude.toFixed(5)}, ${currentLocation.longitude.toFixed(5)}` +
                  (currentLocation.accuracy !== null ? ` (±${currentLocation.accuracy}m)` : '')
                : locationReady
                  ? 'Acquiring GPS fix...'
                  : 'Location permission not granted'}
            </Text>
          </View>

          <View style={[styles.buttonRow, { marginTop: 12 }]}>
            <TouchableOpacity
              style={[
                styles.button,
                isLogging ? styles.buttonSecondary : styles.buttonPrimary,
                styles.flex1,
                !isConnectedOrSim && styles.buttonDisabled,
              ]}
              disabled={!isConnectedOrSim}
              onPress={isLogging ? stopLoggingLoop : startLoggingLoop}
            >
              <Text style={isLogging ? styles.buttonSecondaryText : styles.buttonPrimaryText}>
                {isLogging ? `Pause ${pollIntervalSec}s Logging` : `Start ${pollIntervalSec}s Logging`}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.button,
                styles.buttonOutline,
                (!isConnectedOrSim || isTakingReading) && styles.buttonDisabled,
              ]}
              disabled={!isConnectedOrSim || isTakingReading}
              onPress={() => {
                takeSingleDump();
              }}
            >
              <Text style={styles.buttonOutlineText}>Dump Now</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Sarvam Eco Voice Coach Card */}
        <VoiceCoachCard />

        {/* Storage & Share Export Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>4. Storage (10 MB Max) & Share Export</Text>

          <View style={styles.storageStatsRow}>
            <Text style={styles.storageMainText}>
              {formatBytes(storageStats.sizeBytes)} / {formatBytes(storageStats.maxBytes)}
            </Text>
            <Text style={styles.mutedText}>{storageStats.readingCount} readings</Text>
          </View>

          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.max(storagePct, 1)}%` }]} />
          </View>

          {totalPrunedSession > 0 ? (
            <Text style={styles.prunedText}>
              Auto-deleted {totalPrunedSession} oldest reading(s) to stay under 10 MB.
            </Text>
          ) : null}

          <View style={[styles.buttonRow, { marginTop: 14 }]}>
            <TouchableOpacity
              style={[
                styles.button,
                styles.buttonPrimary,
                styles.flex1,
                (storageStats.readingCount === 0 || isExporting) && styles.buttonDisabled,
              ]}
              disabled={storageStats.readingCount === 0 || isExporting}
              onPress={handleExport}
            >
              <Text style={styles.buttonPrimaryText}>
                {isExporting ? 'Preparing File...' : 'Export & Share File'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.button,
                styles.buttonDangerOutline,
                storageStats.readingCount === 0 && styles.buttonDisabled,
              ]}
              disabled={storageStats.readingCount === 0}
              onPress={handleClearStorage}
            >
              <Text style={styles.buttonDangerText}>Clear</Text>
            </TouchableOpacity>
          </View>
          <Text style={[styles.mutedText, { marginTop: 8 }]}>
            Exports all readings as a single JSON file via iPhone Share Sheet (WhatsApp, Mail,
            AirDrop, Files).
          </Text>
        </View>

        {/* Past 10 Reading Dumps Card */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>
              Recent OBD Reading Dumps ({recentReadings.length}/{RECENT_READINGS_LIMIT})
            </Text>
          </View>
          {recentReadings.length === 0 ? (
            <Text style={styles.mutedText}>
              No readings captured yet. Connect your Vgate iCar Pro (or tap Demo Mode) to start.
            </Text>
          ) : (
            <View>
              {/* Selectable list of past 10 readings */}
              <View style={styles.historyList}>
                {recentReadings.map((reading, index) => {
                  const isSelected = selectedReading?.id === reading.id;
                  const rpmVal = reading.pids['0C']?.value;
                  const speedVal = reading.pids['0D']?.value;
                  const pidCount = Object.keys(reading.pids).length;

                  return (
                    <TouchableOpacity
                      key={reading.id}
                      style={[
                        styles.historyRow,
                        isSelected ? styles.historyRowSelected : null,
                      ]}
                      onPress={() => setSelectedReadingId(reading.id)}
                    >
                      <View style={styles.flex1}>
                        <Text
                          style={[
                            styles.historyTime,
                            isSelected ? styles.historyTimeSelected : null,
                          ]}
                        >
                          {index === 0 ? 'Latest • ' : `#${index + 1} • `}
                          {new Date(reading.epochMs).toLocaleTimeString()}
                        </Text>
                        <Text style={styles.historyMeta}>
                          {pidCount} PIDs
                          {rpmVal !== undefined && rpmVal !== null ? ` • ${rpmVal} rpm` : ''}
                          {speedVal !== undefined && speedVal !== null ? ` • ${speedVal} km/h` : ''}
                          {reading.adapterInfo.batteryVoltage
                            ? ` • ${reading.adapterInfo.batteryVoltage}`
                            : ''}
                        </Text>
                      </View>
                      <Text style={isSelected ? styles.historySelectedTag : styles.historyViewTag}>
                        {isSelected ? 'Viewing' : 'View'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Detailed dump view for the selected reading */}
              {selectedReading ? (
                <View style={styles.selectedDetailBox}>
                  <Text style={styles.selectedDetailTitle}>
                    Dump Details — {new Date(selectedReading.epochMs).toLocaleString()}
                  </Text>
                  <Text style={styles.deviceMeta}>
                    Duration: {selectedReading.durationMs} ms • Battery:{' '}
                    {selectedReading.adapterInfo.batteryVoltage ?? '--'} • Protocol:{' '}
                    {selectedReading.adapterInfo.protocol ?? '--'}
                  </Text>
                  <Text style={styles.deviceMeta}>
                    GPS:{' '}
                    {selectedReading.location
                      ? `${selectedReading.location.latitude.toFixed(5)}, ${selectedReading.location.longitude.toFixed(5)}` +
                        (selectedReading.location.altitude !== null
                          ? ` • Alt ${selectedReading.location.altitude}m`
                          : '')
                      : 'Unavailable'}
                  </Text>
                  <Text style={styles.deviceMeta}>
                    Active DTCs:{' '}
                    {selectedReading.activeDtcs.length > 0
                      ? selectedReading.activeDtcs.join(', ')
                      : 'None'}{' '}
                    • Pending:{' '}
                    {selectedReading.pendingDtcs.length > 0
                      ? selectedReading.pendingDtcs.join(', ')
                      : 'None'}
                  </Text>

                  <View style={styles.pidTable}>
                    {selectedPidEntries.map((item) => (
                      <View key={item.pid} style={styles.pidRow}>
                        <Text style={styles.pidName} numberOfLines={1}>
                          [{item.pid}] {item.name}
                        </Text>
                        <Text style={styles.pidValue}>
                          {item.value !== null && item.value !== undefined
                            ? `${item.value}${item.unit ? ` ${item.unit}` : ''}`
                            : item.raw || '--'}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingTop: Platform.OS === 'android' ? 28 : 0,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  header: {
    marginBottom: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 13,
    color: '#475569',
    marginTop: 4,
  },
  statusLine: {
    fontSize: 13,
    color: '#1E293B',
    marginTop: 8,
    fontWeight: '500',
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pillGreen: { backgroundColor: '#DCFCE7' },
  pillBlue: { backgroundColor: '#DBEAFE' },
  pillGray: { backgroundColor: '#E2E8F0' },
  statusPillText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  pillTextGreen: { color: '#166534' },
  pillTextBlue: { color: '#1D4ED8' },
  pillTextGray: { color: '#475569' },
  errorBanner: {
    marginTop: 8,
    padding: 10,
    borderRadius: 8,
    backgroundColor: '#FEE2E2',
    color: '#991B1B',
    fontSize: 13,
  },
  noticeBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  noticeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E40AF',
    marginBottom: 4,
  },
  noticeBody: {
    fontSize: 12,
    color: '#1E3A8A',
    lineHeight: 17,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 8,
  },
  timerBadge: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginBottom: 8,
    overflow: 'hidden',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
  },
  flex1: {
    flex: 1,
  },
  button: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPrimary: {
    backgroundColor: '#2563EB',
  },
  buttonPrimaryText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14,
  },
  buttonSecondary: {
    backgroundColor: '#0F172A',
  },
  buttonSecondaryText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14,
  },
  buttonOutline: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  buttonOutlineText: {
    color: '#1E293B',
    fontWeight: '600',
    fontSize: 14,
  },
  buttonDangerOutline: {
    borderWidth: 1,
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
  },
  buttonDangerText: {
    color: '#B91C1C',
    fontWeight: '600',
    fontSize: 14,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  scanningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  deviceList: {
    marginTop: 12,
    gap: 8,
  },
  deviceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  deviceItemHighlight: {
    borderColor: '#93C5FD',
    backgroundColor: '#EFF6FF',
  },
  deviceNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  deviceName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  obdTag: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  obdTagText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  deviceMeta: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  connectLink: {
    color: '#2563EB',
    fontWeight: '700',
    fontSize: 13,
    marginLeft: 8,
  },
  connectedTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#166534',
  },
  mutedText: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 17,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 6,
  },
  intervalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  stepButton: {
    width: 38,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonText: {
    fontSize: 20,
    fontWeight: '600',
    color: '#0F172A',
  },
  intervalInput: {
    width: 60,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  intervalUnit: {
    fontSize: 13,
    color: '#475569',
    fontWeight: '600',
  },
  presetRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 14,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  presetChipActive: {
    borderColor: '#2563EB',
    backgroundColor: '#DBEAFE',
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  presetChipTextActive: {
    color: '#1D4ED8',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  toggleTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  gpsBox: {
    marginTop: 6,
    padding: 10,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  gpsLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  gpsValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
    marginTop: 2,
  },
  storageStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 6,
  },
  storageMainText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  progressTrack: {
    height: 8,
    backgroundColor: '#E2E8F0',
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#2563EB',
    borderRadius: 999,
  },
  prunedText: {
    fontSize: 12,
    color: '#B45309',
    marginTop: 6,
  },
  historyList: {
    gap: 6,
    marginBottom: 12,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  historyRowSelected: {
    borderColor: '#2563EB',
    backgroundColor: '#EFF6FF',
  },
  historyTime: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  historyTimeSelected: {
    color: '#1D4ED8',
  },
  historyMeta: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  historySelectedTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
    marginLeft: 8,
  },
  historyViewTag: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    marginLeft: 8,
  },
  selectedDetailBox: {
    borderTopWidth: 1,
    borderTopColor: '#CBD5E1',
    paddingTop: 10,
  },
  selectedDetailTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 4,
  },
  pidTable: {
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 8,
    gap: 6,
  },
  pidRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  pidName: {
    flex: 1,
    fontSize: 13,
    color: '#334155',
  },
  pidValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
});
