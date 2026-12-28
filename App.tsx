import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, SafeAreaView, StyleSheet, View } from 'react-native';
import { playReadingBeep, releaseBeepPlayer, setBeepBackgroundEnabled } from './src/audio/beep';
import {
  coachOrchestrator,
  CoachStateSnapshot,
  ConfigurableRuleId,
  MonitorRuleConfig,
  SarvamLanguageCode,
  SUPPORTED_LANGUAGES,
  TIP_FREQUENCY_OPTIONS,
} from './src/coach';
import { BottomTabBar } from './src/components/ColourBlockPrimitives';
import { debugLogger } from './src/debug/debugLogger';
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
import { AboutScreen } from './src/screens/AboutScreen';
import { BULBUL_SPEAKERS, CoachScreen } from './src/screens/CoachScreen';
import { DebuggerScreen } from './src/screens/DebuggerScreen';
import { DriveScreen } from './src/screens/DriveScreen';
import { MapScreen } from './src/screens/MapScreen';
import { MonitorRulesScreen } from './src/screens/MonitorRulesScreen';
import { ReadingDetailScreen } from './src/screens/ReadingDetailScreen';
import { ReadingsScreen } from './src/screens/ReadingsScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { loadCoachSettings, saveCoachSettings } from './src/storage/coachSettingsStorage';
import {
  appendReading,
  clearAllReadings,
  exportReadingsFile,
  getStorageOverview,
  MAX_STORAGE_BYTES,
} from './src/storage/readingsStorage';
import { COLORS, MainTab } from './src/theme/colourBlock';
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
const RECENT_READINGS_LIMIT = 10;

type ConnectionState = 'disconnected' | 'scanning' | 'connecting' | 'connected' | 'simulated';

export default function App() {
  const bleAvailable = bleObdClient.isBleAvailable();

  // Navigation state (4 tabs + Reading Detail / Monitor Rules / Debugger sub-pages)
  const [activeTab, setActiveTab] = useState<MainTab>('drive');
  const [detailReading, setDetailReading] = useState<ObdReadingDump | null>(null);
  const [showMonitorRules, setShowMonitorRules] = useState<boolean>(false);
  const [showDebugger, setShowDebugger] = useState<boolean>(false);
  const [showAbout, setShowAbout] = useState<boolean>(false);

  // OBD & BLE state
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [connectedDeviceName, setConnectedDeviceName] = useState<string | null>(null);
  const [adapterInfo, setAdapterInfo] = useState<ObdAdapterInfo | null>(null);
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Logging, GPS & audio state
  const [pollIntervalSec, setPollIntervalSec] = useState<number>(DEFAULT_POLL_SEC);
  const [backgroundEnabled, setBackgroundEnabled] = useState<boolean>(false);
  const [beepEnabled, setBeepEnabled] = useState<boolean>(true);
  const [currentLocation, setCurrentLocation] = useState<GeoCoordinates | null>(null);
  const [locationReady, setLocationReady] = useState<boolean>(false);
  const [isLogging, setIsLogging] = useState<boolean>(false);
  const [isTakingReading, setIsTakingReading] = useState<boolean>(false);
  const [secondsToNext, setSecondsToNext] = useState<number>(DEFAULT_POLL_SEC);

  // Storage state
  const [storageStats, setStorageStats] = useState<StorageStats>({
    readingCount: 0,
    sizeBytes: 0,
    maxBytes: MAX_STORAGE_BYTES,
    prunedCount: 0,
  });
  const [totalPrunedSession, setTotalPrunedSession] = useState<number>(0);
  const [recentReadings, setRecentReadings] = useState<ObdReadingDump[]>([]);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  // Sarvam Voice Coach state
  const initialCoachCfg = coachOrchestrator.getConfig();
  const [coachSnapshot, setCoachSnapshot] = useState<CoachStateSnapshot>(() =>
    coachOrchestrator.getSnapshot()
  );
  const [sarvamApiKey, setSarvamApiKey] = useState<string>(initialCoachCfg.sarvamApiKey);
  const [coachLanguage, setCoachLanguage] = useState<SarvamLanguageCode>(
    initialCoachCfg.languageCode
  );
  const [coachSpeaker, setCoachSpeaker] = useState<string>(initialCoachCfg.speaker);
  const [tipFrequencySec, setTipFrequencySec] = useState<number>(initialCoachCfg.tipFrequencySec);

  // Refs for stable polling callbacks
  const loggingActiveRef = useRef<boolean>(false);
  const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextPollAtRef = useRef<number | null>(null);
  const pollIntervalMsRef = useRef<number>(DEFAULT_POLL_SEC * 1000);
  const connectionStateRef = useRef<ConnectionState>(connectionState);
  const beepEnabledRef = useRef<boolean>(beepEnabled);

  useEffect(() => {
    connectionStateRef.current = connectionState;
  }, [connectionState]);

  useEffect(() => {
    pollIntervalMsRef.current = pollIntervalSec * 1000;
  }, [pollIntervalSec]);

  useEffect(() => {
    beepEnabledRef.current = beepEnabled;
  }, [beepEnabled]);

  // Keep coachOrchestrator always in sync with React state (prevents Fast Refresh desync)
  useEffect(() => {
    coachOrchestrator.updateConfig({
      sarvamApiKey: sarvamApiKey.trim(),
      languageCode: coachLanguage,
      speaker: coachSpeaker,
      tipFrequencySec,
    });
  }, [sarvamApiKey, coachLanguage, coachSpeaker, tipFrequencySec]);

  // Startup: subscribe to coach, init SQLite & debug logger, load persisted settings & readings, start foreground GPS
  useEffect(() => {
    const unsubscribeCoach = coachOrchestrator.subscribe(setCoachSnapshot);
    debugLogger.init().catch(() => {});
    coachOrchestrator.initSqlStore().catch(() => {});

    loadCoachSettings()
      .then((saved) => {
        if (saved.sarvamApiKey) {
          setSarvamApiKey(saved.sarvamApiKey);
        }
        if (saved.languageCode) {
          setCoachLanguage(saved.languageCode);
        }
        if (saved.speaker) {
          setCoachSpeaker(saved.speaker);
        }
        if (saved.tipFrequencySec) {
          setTipFrequencySec(saved.tipFrequencySec);
        }
        coachOrchestrator.updateConfig({
          sarvamApiKey: (saved.sarvamApiKey ?? initialCoachCfg.sarvamApiKey).trim(),
          languageCode: saved.languageCode ?? initialCoachCfg.languageCode,
          speaker: saved.speaker ?? initialCoachCfg.speaker,
          tipFrequencySec: saved.tipFrequencySec ?? initialCoachCfg.tipFrequencySec,
        });
      })
      .catch(() => {});

    getStorageOverview(RECENT_READINGS_LIMIT)
      .then(({ stats, recentReadings: recent }) => {
        setStorageStats(stats);
        setRecentReadings(recent);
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
      unsubscribeCoach();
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

  // Countdown ticker while auto-logging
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

    try {
      const baseDump =
        mode === 'simulated'
          ? generateSimulatedDump()
          : await bleObdClient.dumpAllAvailableData();

      const location = getLatestCoordinates() ?? (await refreshCoordinatesOnce());
      const dump: ObdReadingDump = {
        ...baseDump,
        location: location ?? null,
      };

      if (mode === 'connected') {
        setAdapterInfo(dump.adapterInfo);
      }

      const stats = await appendReading(dump);
      setStorageStats(stats);
      setRecentReadings((prev) => [dump, ...prev].slice(0, RECENT_READINGS_LIMIT));
      if (stats.prunedCount > 0) {
        setTotalPrunedSession((prev) => prev + stats.prunedCount);
      }

      if (beepEnabledRef.current) {
        await playReadingBeep();
      }

      // Feed reading into Voice Eco-Driving Coach orchestrator (non-blocking)
      coachOrchestrator.processObdReading(dump).catch((coachErr) => {
        console.warn('Voice coach processing failed:', coachErr);
      });

      const pidEntries = Object.values(dump.pids);
      const validPids = pidEntries.filter(
        (p) => p.value !== null && p.value !== undefined && p.value !== ''
      ).length;
      if (validPids === 0 && pidEntries.length > 0) {
        debugLogger.updateHealth('obd_data', {
          status: 'degraded',
          summary: `0/${pidEntries.length} valid PIDs (ECU sleeping or SEARCHING)`,
          latencyMs: dump.durationMs,
        });
        debugLogger.log(
          'warn',
          'obd',
          `OBD dump returned 0/${pidEntries.length} valid PIDs`,
          `Protocol: ${dump.adapterInfo.protocol ?? '--'} · ${dump.durationMs} ms`
        );
      } else {
        debugLogger.updateHealth('obd_data', {
          status: dump.durationMs > 6000 ? 'degraded' : 'healthy',
          summary: `${validPids}/${pidEntries.length} PIDs · ${dump.durationMs} ms${mode === 'simulated' ? ' (Demo)' : ''}`,
          latencyMs: dump.durationMs,
          isSuccess: true,
        });
        debugLogger.log(
          'info',
          'obd',
          `OBD dump OK (${validPids}/${pidEntries.length} PIDs, ${dump.durationMs} ms)`,
          `Speed: ${dump.pids['0D']?.value ?? '--'} km/h · RPM: ${dump.pids['0C']?.value ?? '--'}`
        );
      }

      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to read OBD data';
      setErrorMessage(msg);
      debugLogger.updateHealth('obd_data', {
        status: 'error',
        summary: msg,
        error: msg,
        isError: true,
      });
      debugLogger.log('error', 'obd', 'OBD dump failed', msg);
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
      pollIntervalMsRef.current = clamped * 1000;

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
    } else {
      await disableBackgroundTracking();
      await setBeepBackgroundEnabled(false);
      coachOrchestrator.setBackgroundAudioEnabled(false);
      setBackgroundEnabled(false);
    }
  }, []);

  const handleStartScan = useCallback(async () => {
    setErrorMessage(null);
    if (!bleAvailable) {
      setErrorMessage(
        'Native Bluetooth is unavailable in Expo Go. Build an Expo Development Build, or switch on Demo Mode.'
      );
      return;
    }

    const btState = await bleObdClient.getBluetoothState();
    if (btState === 'PoweredOff') {
      setErrorMessage('Bluetooth is turned off. Please enable Bluetooth in Settings.');
      return;
    }

    setDevices([]);
    setConnectionState('scanning');
    debugLogger.updateHealth('ble_scanner', {
      status: 'degraded',
      summary: 'Scanning for BLE OBD-II adapters...',
    });
    debugLogger.log('info', 'ble', 'BLE scan started');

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
        debugLogger.updateHealth('ble_scanner', {
          status: 'error',
          summary: errMsg,
          error: errMsg,
          isError: true,
        });
        debugLogger.log('error', 'ble', 'BLE scan error', errMsg);
      }
    );
  }, [bleAvailable]);

  const handleStopScan = useCallback(() => {
    bleObdClient.stopScan();
    setConnectionState('disconnected');
  }, []);

  const handleConnectDevice = useCallback(
    async (device: DiscoveredDevice) => {
      setErrorMessage(null);
      setConnectionState('connecting');
      const label = device.name || device.localName || device.id;

      try {
        const connectStartMs = Date.now();
        debugLogger.log('info', 'ble', `Connecting to ${label}`, device.id);
        const result = await bleObdClient.connect(device.id, () => {
          stopLoggingLoop();
          setConnectionState('disconnected');
          setConnectedDeviceName(null);
          debugLogger.updateHealth('ble_scanner', {
            status: 'error',
            summary: `${label} disconnected unexpectedly`,
            error: 'BLE peripheral disconnected',
            isError: true,
          });
          debugLogger.log('warn', 'ble', `BLE adapter disconnected (${label})`);
        });

        const connectLatencyMs = Date.now() - connectStartMs;
        debugLogger.updateHealth('ble_scanner', {
          status: 'healthy',
          summary: `${label} · ${result.profileName} (${result.supportedPids.length} PIDs)`,
          latencyMs: connectLatencyMs,
          isSuccess: true,
        });
        debugLogger.log(
          'info',
          'ble',
          `Connected to ${label} (${connectLatencyMs} ms)`,
          `Profile: ${result.profileName} · Protocol: ${result.adapterInfo.protocol ?? '--'}`
        );

        setConnectedDeviceName(label);
        setAdapterInfo(result.adapterInfo);
        setConnectionState('connected');
        connectionStateRef.current = 'connected';
        startLoggingLoop();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Connection failed';
        setErrorMessage(msg);
        setConnectionState('disconnected');
        debugLogger.updateHealth('ble_scanner', {
          status: 'error',
          summary: msg,
          error: msg,
          isError: true,
        });
        debugLogger.log('error', 'ble', `Failed to connect to ${label}`, msg);
      }
    },
    [startLoggingLoop, stopLoggingLoop]
  );

  const handleDisconnect = useCallback(async () => {
    stopLoggingLoop();
    await bleObdClient.disconnect();
    setConnectionState('disconnected');
    connectionStateRef.current = 'disconnected';
    setConnectedDeviceName(null);
    setAdapterInfo(null);
  }, [stopLoggingLoop]);

  const handleToggleDemoMode = useCallback(
    async (enable: boolean) => {
      setErrorMessage(null);
      if (enable) {
        bleObdClient.stopScan();
        await bleObdClient.disconnect();
        setConnectedDeviceName('Vgate iCar Pro (Demo)');
        setAdapterInfo({
          elmVersion: 'ELM327 v2.3 (Simulated)',
          protocol: 'ISO 15765-4 (CAN 11/500)',
          batteryVoltage: '14.1V',
          vin: 'SIMULATEDVIN00001',
        });
        setConnectionState('simulated');
        connectionStateRef.current = 'simulated';
        startLoggingLoop();
      } else {
        await handleDisconnect();
      }
    },
    [handleDisconnect, startLoggingLoop]
  );

  const handleExport = useCallback(async () => {
    setErrorMessage(null);
    setIsExporting(true);
    try {
      await exportReadingsFile();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export readings';
      setErrorMessage(msg);
      Alert.alert('Export failed', msg);
    } finally {
      setIsExporting(false);
    }
  }, []);

  const handleClearStorage = useCallback(() => {
    Alert.alert(
      'Clear all readings?',
      'This deletes all locally stored OBD-II readings from the device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: async () => {
            const stats = await clearAllReadings();
            await coachOrchestrator.clearSqlStore();
            setStorageStats(stats);
            setRecentReadings([]);
            setDetailReading(null);
            setTotalPrunedSession(0);
          },
        },
      ]
    );
  }, []);

  // Sarvam Coach handlers
  const handleChangeSarvamKey = useCallback((key: string) => {
    setSarvamApiKey(key);
    const trimmed = key.trim();
    coachOrchestrator.updateConfig({ sarvamApiKey: trimmed });
    saveCoachSettings({ sarvamApiKey: trimmed }).catch(() => {});
  }, []);

  const handleSelectLanguage = useCallback((code: SarvamLanguageCode) => {
    setCoachLanguage(code);
    coachOrchestrator.updateConfig({ languageCode: code });
    saveCoachSettings({ languageCode: code }).catch(() => {});
  }, []);

  const handleCycleLanguage = useCallback(() => {
    const idx = SUPPORTED_LANGUAGES.findIndex((l) => l.code === coachLanguage);
    const next = SUPPORTED_LANGUAGES[(idx + 1) % SUPPORTED_LANGUAGES.length];
    handleSelectLanguage(next.code);
  }, [coachLanguage, handleSelectLanguage]);

  const handleCycleSpeaker = useCallback(() => {
    const idx = BULBUL_SPEAKERS.indexOf(coachSpeaker as (typeof BULBUL_SPEAKERS)[number]);
    const next = BULBUL_SPEAKERS[(idx + 1) % BULBUL_SPEAKERS.length];
    setCoachSpeaker(next);
    coachOrchestrator.updateConfig({ speaker: next });
    saveCoachSettings({ speaker: next }).catch(() => {});
  }, [coachSpeaker]);

  const handleSelectTipFrequency = useCallback((sec: number) => {
    setTipFrequencySec(sec);
    coachOrchestrator.updateConfig({ tipFrequencySec: sec });
    saveCoachSettings({ tipFrequencySec: sec }).catch(() => {});
  }, []);

  const handleCycleTipFrequency = useCallback(() => {
    const idx = TIP_FREQUENCY_OPTIONS.findIndex((o) => o.sec === tipFrequencySec);
    const next = TIP_FREQUENCY_OPTIONS[(idx + 1) % TIP_FREQUENCY_OPTIONS.length];
    handleSelectTipFrequency(next.sec);
  }, [tipFrequencySec, handleSelectTipFrequency]);

  const handleUpdateMonitorRule = useCallback(
    (id: ConfigurableRuleId, patch: Partial<Pick<MonitorRuleConfig, 'enabled' | 'threshold'>>) => {
      coachOrchestrator.updateMonitorRule(id, patch);
    },
    []
  );

  const handleResetMonitorRules = useCallback(() => {
    coachOrchestrator.resetMonitorRules();
  }, []);

  const handlePlayTip = useCallback(() => {
    coachOrchestrator.playLatestTip().catch(() => {});
  }, []);

  const handleToggleProactiveVoice = useCallback((enabled: boolean) => {
    coachOrchestrator.updateConfig({ proactiveGeoVoiceEnabled: enabled });
  }, []);

  const hasSarvamKey = sarvamApiKey.trim().length > 0;
  const latestReading = recentReadings[0] ?? null;
  const tipFrequencyLabel =
    TIP_FREQUENCY_OPTIONS.find((o) => o.sec === tipFrequencySec)?.label ?? `${tipFrequencySec} s`;
  const activeRuleCount = coachSnapshot.monitorRules.filter((r) => r.enabled).length;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.container}>
        {detailReading ? (
          <ReadingDetailScreen
            reading={detailReading}
            onBack={() => setDetailReading(null)}
            onExport={handleExport}
          />
        ) : showMonitorRules ? (
          <MonitorRulesScreen
            rules={coachSnapshot.monitorRules}
            tipFrequencyLabel={tipFrequencyLabel}
            onBack={() => setShowMonitorRules(false)}
            onUpdateRule={handleUpdateMonitorRule}
            onResetDefaults={handleResetMonitorRules}
          />
        ) : showDebugger ? (
          <DebuggerScreen onBack={() => setShowDebugger(false)} />
        ) : showAbout ? (
          <AboutScreen onBack={() => setShowAbout(false)} />
        ) : (
          <>
            <View style={styles.screenBody}>
              {activeTab === 'drive' ? (
                <DriveScreen
                  connectionState={connectionState}
                  connectedDeviceName={connectedDeviceName}
                  isLogging={isLogging}
                  isTakingReading={isTakingReading}
                  secondsToNext={secondsToNext}
                  pollIntervalSec={pollIntervalSec}
                  latestReading={latestReading}
                  currentLocation={currentLocation}
                  errorMessage={errorMessage}
                  coachSnapshot={coachSnapshot}
                  coachLanguageCode={coachLanguage}
                  hasSarvamKey={hasSarvamKey}
                  onToggleDemoMode={handleToggleDemoMode}
                  onToggleLogging={isLogging ? stopLoggingLoop : startLoggingLoop}
                  onDumpNow={() => {
                    takeSingleDump();
                  }}
                  onOpenConnectSettings={() => setActiveTab('settings')}
                  onChangeInterval={applyPollInterval}
                  onOpenReadingDetail={(r) => setDetailReading(r)}
                  onPlayTip={handlePlayTip}
                  onCycleLanguage={handleCycleLanguage}
                  onOpenCoachTab={() => setActiveTab('coach')}
                />
              ) : null}

              {activeTab === 'map' ? (
                <MapScreen
                  currentLocation={currentLocation}
                  coachSnapshot={coachSnapshot}
                  isDemoMode={connectionState === 'simulated'}
                  hasSarvamKey={hasSarvamKey}
                  onToggleProactiveVoice={handleToggleProactiveVoice}
                  onOpenSettingsForKey={() => setActiveTab('settings')}
                />
              ) : null}

              {activeTab === 'readings' ? (
                <ReadingsScreen
                  storageStats={storageStats}
                  recentReadings={recentReadings}
                  pollIntervalSec={pollIntervalSec}
                  isExporting={isExporting}
                  onExport={handleExport}
                  onClear={handleClearStorage}
                  onSelectReading={(r) => setDetailReading(r)}
                />
              ) : null}

              {activeTab === 'coach' ? (
                <CoachScreen
                  snapshot={coachSnapshot}
                  languageCode={coachLanguage}
                  speaker={coachSpeaker}
                  hasSarvamKey={hasSarvamKey}
                  onSelectLanguage={handleSelectLanguage}
                  onCycleSpeaker={handleCycleSpeaker}
                  onOpenSettingsForKey={() => setActiveTab('settings')}
                />
              ) : null}

              {activeTab === 'settings' ? (
                <SettingsScreen
                  connectionState={connectionState}
                  connectedDeviceName={connectedDeviceName}
                  adapterInfo={adapterInfo}
                  devices={devices}
                  pollIntervalSec={pollIntervalSec}
                  backgroundEnabled={backgroundEnabled}
                  beepEnabled={beepEnabled}
                  currentLocation={currentLocation}
                  locationReady={locationReady}
                  sarvamApiKey={sarvamApiKey}
                  languageCode={coachLanguage}
                  tipFrequencyLabel={tipFrequencyLabel}
                  activeRuleCount={activeRuleCount}
                  totalRuleCount={coachSnapshot.monitorRules.length}
                  storageStats={storageStats}
                  totalPrunedSession={totalPrunedSession}
                  onStartScan={handleStartScan}
                  onStopScan={handleStopScan}
                  onConnectDevice={handleConnectDevice}
                  onDisconnect={handleDisconnect}
                  onChangeInterval={applyPollInterval}
                  onToggleBackground={handleToggleBackground}
                  onToggleBeep={setBeepEnabled}
                  onCycleTipFrequency={handleCycleTipFrequency}
                  onOpenMonitorRules={() => setShowMonitorRules(true)}
                  onChangeSarvamKey={handleChangeSarvamKey}
                  onCycleLanguage={handleCycleLanguage}
                  onClearStorage={handleClearStorage}
                  onToggleDemoMode={handleToggleDemoMode}
                  onOpenDebugger={() => setShowDebugger(true)}
                  onOpenAbout={() => setShowAbout(true)}
                />
              ) : null}
            </View>

            <BottomTabBar
              activeTab={activeTab}
              onSelectTab={(tab) => {
                setDetailReading(null);
                setShowMonitorRules(false);
                setShowDebugger(false);
                setShowAbout(false);
                setActiveTab(tab);
              }}
              readingsBadge={recentReadings.length}
            />
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.canvasBg,
    paddingTop: Platform.OS === 'android' ? 28 : 0,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.canvasBg,
  },
  screenBody: {
    flex: 1,
  },
});
