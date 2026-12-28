import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { CoachStateSnapshot, SarvamLanguageCode, SUPPORTED_LANGUAGES } from '../coach';
import { IntervalRuler, PillSwitch, ScoreRing } from '../components/ColourBlockPrimitives';
import { COLORS, RADII } from '../theme/colourBlock';
import { GeoCoordinates, ObdReadingDump } from '../types/obd';

export interface DriveScreenProps {
  connectionState: 'disconnected' | 'scanning' | 'connecting' | 'connected' | 'simulated';
  connectedDeviceName: string | null;
  isLogging: boolean;
  isTakingReading: boolean;
  secondsToNext: number;
  pollIntervalSec: number;
  latestReading: ObdReadingDump | null;
  currentLocation: GeoCoordinates | null;
  errorMessage: string | null;
  coachSnapshot: CoachStateSnapshot;
  coachLanguageCode: SarvamLanguageCode;
  hasSarvamKey: boolean;
  onToggleDemoMode: (enable: boolean) => void;
  onToggleLogging: () => void;
  onDumpNow: () => void;
  onOpenConnectSettings: () => void;
  onChangeInterval: (sec: number) => void;
  onOpenReadingDetail: (reading: ObdReadingDump) => void;
  onPlayTip: () => void;
  onCycleLanguage: () => void;
  onOpenCoachTab: () => void;
}

function formatPidValue(reading: ObdReadingDump | null, pid: string, fallback = '--'): string {
  const val = reading?.pids[pid]?.value;
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number') {
    return pid === '0C' ? Math.round(val).toLocaleString() : String(val);
  }
  return String(val);
}

export function DriveScreen({
  connectionState,
  connectedDeviceName,
  isLogging,
  isTakingReading,
  secondsToNext,
  pollIntervalSec,
  latestReading,
  currentLocation,
  errorMessage,
  coachSnapshot,
  coachLanguageCode,
  hasSarvamKey,
  onToggleDemoMode,
  onToggleLogging,
  onDumpNow,
  onOpenConnectSettings,
  onChangeInterval,
  onOpenReadingDetail,
  onPlayTip,
  onCycleLanguage,
  onOpenCoachTab,
}: DriveScreenProps) {
  const isConnectedOrSim = connectionState === 'connected' || connectionState === 'simulated';
  const isDemo = connectionState === 'simulated';

  const adapterStatusLine =
    connectionState === 'connected'
      ? `${connectedDeviceName ?? 'Vgate iCar Pro'} · Connected`
      : connectionState === 'simulated'
        ? 'Vgate iCar Pro · Demo Mode'
        : connectionState === 'connecting'
          ? 'Connecting to OBD-II...'
          : connectionState === 'scanning'
            ? 'Scanning Bluetooth...'
            : 'No adapter connected · Tap to pair';

  const heroTitle = !isConnectedOrSim
    ? 'Ready'
    : isLogging
      ? 'Logging'
      : 'Paused';

  const heroSubtitle = !isConnectedOrSim
    ? 'Connect OBD-II or toggle Demo'
    : isTakingReading
      ? 'Reading ECU sensors...'
      : isLogging
        ? `Next reading in ${secondsToNext} s`
        : 'Tap play to resume logging';

  const speedVal = formatPidValue(latestReading, '0D', '--');
  const rpmVal = formatPidValue(latestReading, '0C', '--');
  const batteryVal =
    latestReading?.pids['42']?.value !== null && latestReading?.pids['42']?.value !== undefined
      ? `${latestReading.pids['42'].value} V`
      : latestReading?.adapterInfo.batteryVoltage ?? '--';
  const coolantVal =
    latestReading?.pids['05']?.value !== null && latestReading?.pids['05']?.value !== undefined
      ? `${latestReading.pids['05'].value} °C`
      : '--';
  const throttleVal =
    latestReading?.pids['11']?.value !== null && latestReading?.pids['11']?.value !== undefined
      ? `${latestReading.pids['11'].value}%`
      : '--';

  const mafVal = formatPidValue(latestReading, '10', '--');
  const dtcCount = latestReading?.activeDtcs.length ?? 0;
  const dtcLabel = dtcCount === 0 ? 'No fault codes' : `${dtcCount} fault code(s)`;
  const gpsLabel = currentLocation || latestReading?.location ? 'GPS fixed' : 'GPS waiting';
  const latestTime = latestReading
    ? new Date(latestReading.epochMs).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'No dumps yet';

  const { tripSummary, isSpeaking, isProcessing } = coachSnapshot;
  const activeLang =
    SUPPORTED_LANGUAGES.find((l) => l.code === coachLanguageCode) ?? SUPPORTED_LANGUAGES[0];
  const idleMinutes = Math.round((tripSummary.totalIdleSeconds / 60) * 10) / 10;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Top Header: Drive + Demo pill */}
      <View style={styles.headerRow}>
        <Text style={styles.pageTitle}>Drive</Text>
        <View style={styles.demoPill}>
          <Text style={styles.demoPillLabel}>Demo</Text>
          <PillSwitch value={isDemo} onValueChange={onToggleDemoMode} />
        </View>
      </View>

      {errorMessage ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}

      {/* Split Top Hero: Left = OBD Logging (#FF7A2F), Right = Sarvam AI Audio Insights (#4A1D4F) */}
      <View style={styles.heroSplitRow}>
        {/* Left Half: OBD Logging & Countdown */}
        <View style={styles.heroObdCard}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onOpenConnectSettings}
            style={styles.heroStatusRow}
          >
            <Text style={styles.heroBtGlyph}>ᛒ</Text>
            <Text style={styles.heroStatusText} numberOfLines={1}>
              {connectionState === 'connected'
                ? connectedDeviceName ?? 'Connected'
                : connectionState === 'simulated'
                  ? 'Demo Mode'
                  : 'Pair OBD-II'}
            </Text>
          </TouchableOpacity>

          <View style={styles.heroTextCol}>
            <Text style={styles.heroTitle} numberOfLines={1} adjustsFontSizeToFit>
              {heroTitle}
            </Text>
            <Text style={styles.heroSubtitle} numberOfLines={2}>
              {!isConnectedOrSim
                ? 'Tap below or Demo'
                : isTakingReading
                  ? 'Reading ECU...'
                  : isLogging
                    ? `Next in ${secondsToNext} s`
                    : 'Logging paused'}
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={isConnectedOrSim ? onToggleLogging : onOpenConnectSettings}
            style={styles.heroControlPill}
          >
            <View style={styles.heroActionCircle}>
              {isTakingReading ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : isLogging ? (
                <View style={styles.stopSquare} />
              ) : (
                <Text style={styles.playTriangle}>▶</Text>
              )}
            </View>
            <Text style={styles.heroControlLabel}>
              {!isConnectedOrSim ? 'Connect' : isLogging ? 'Pause' : 'Start'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Right Half: Sarvam AI Audio Insights + Language Selector */}
        <View style={styles.heroSarvamCard}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onOpenCoachTab}
            style={styles.sarvamBrandRow}
          >
            <View style={styles.sarvamDot} />
            <Text style={styles.sarvamBrandText} numberOfLines={1}>
              Sarvam AI
            </Text>
          </TouchableOpacity>

          <TouchableOpacity activeOpacity={0.85} onPress={onOpenCoachTab} style={styles.sarvamCopy}>
            <Text style={styles.sarvamTitle} numberOfLines={1} adjustsFontSizeToFit>
              Audio tips
            </Text>
            <Text style={styles.sarvamSub} numberOfLines={1}>
              Eco {tripSummary.ecoScore} · Past 5 min
            </Text>
          </TouchableOpacity>

          <View style={styles.sarvamButtonsCol}>
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={coachSnapshot.sarvamBusy}
              onPress={hasSarvamKey ? onPlayTip : onOpenCoachTab}
              style={[styles.playTipBtn, coachSnapshot.sarvamBusy && styles.dimmed]}
            >
              {coachSnapshot.sarvamBusy ? (
                <ActivityIndicator size="small" color={COLORS.ink} />
              ) : (
                <Text style={styles.playTipText} numberOfLines={1}>
                  {hasSarvamKey ? '🔊  Play tip' : 'Add API key'}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={onCycleLanguage}
              style={styles.langPillBtn}
            >
              <Text style={styles.langPillText} numberOfLines={1}>
                {activeLang.nativeLabel} ▾
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Log Interval Ruler Card */}
      <View style={styles.intervalCard}>
        <View style={styles.intervalLeft}>
          <Text style={styles.intervalCaption}>Log every</Text>
          <Text style={styles.intervalBigValue}>{pollIntervalSec} s</Text>
        </View>
        <IntervalRuler valueSec={pollIntervalSec} onSelectSec={onChangeInterval} />
      </View>

      {/* Latest Reading Header */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>Latest reading</Text>
        <View style={styles.sectionRightRow}>
          <Text style={styles.sectionMeta}>{latestTime}</Text>
          {isConnectedOrSim ? (
            <TouchableOpacity
              activeOpacity={0.75}
              disabled={isTakingReading}
              onPress={onDumpNow}
              style={styles.dumpNowChip}
            >
              <Text style={styles.dumpNowChipText}>Dump now</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* 2 Large Metric Blocks: Speed + Engine RPM */}
      <View style={styles.rowGap}>
        <View style={[styles.bigTile, { backgroundColor: COLORS.metricSpeed }]}>
          <Text style={styles.tileLabel}>Speed</Text>
          <View style={styles.bigValueRow}>
            <Text style={styles.bigNumber} numberOfLines={1} adjustsFontSizeToFit>
              {speedVal}
            </Text>
            <Text style={styles.bigUnit}>km/h</Text>
          </View>
        </View>

        <View style={[styles.bigTile, { backgroundColor: COLORS.metricRpm }]}>
          <Text style={styles.tileLabel}>Engine rpm</Text>
          <View style={styles.bigValueRow}>
            <Text style={styles.bigNumber} numberOfLines={1} adjustsFontSizeToFit>
              {rpmVal}
            </Text>
          </View>
        </View>
      </View>

      {/* 3 Compact Metric Blocks: Battery + Coolant + Throttle */}
      <View style={styles.rowGap}>
        <View style={[styles.smallTile, { backgroundColor: COLORS.metricBattery }]}>
          <Text style={styles.tileLabel}>Battery</Text>
          <Text style={styles.smallNumber} numberOfLines={1} adjustsFontSizeToFit>
            {batteryVal}
          </Text>
        </View>

        <View style={[styles.smallTile, { backgroundColor: COLORS.metricCoolant }]}>
          <Text style={styles.tileLabel}>Coolant</Text>
          <Text style={styles.smallNumber} numberOfLines={1} adjustsFontSizeToFit>
            {coolantVal}
          </Text>
        </View>

        <View style={[styles.smallTile, { backgroundColor: COLORS.white }]}>
          <Text style={styles.tileLabel}>Throttle</Text>
          <Text style={styles.smallNumber} numberOfLines={1} adjustsFontSizeToFit>
            {throttleVal}
          </Text>
        </View>
      </View>

      {/* Summary Bar -> Reading Detail */}
      <TouchableOpacity
        activeOpacity={0.8}
        disabled={!latestReading}
        onPress={() => latestReading && onOpenReadingDetail(latestReading)}
        style={[styles.summaryBar, !latestReading ? styles.dimmed : null]}
      >
        <Text style={styles.summaryBarText} numberOfLines={1}>
          MAF {mafVal} g/s · {dtcLabel} · {gpsLabel}
        </Text>
        <Text style={styles.chevron}>›</Text>
      </TouchableOpacity>

      {/* Eco Summary Card (taps to Coach tab) */}
      <TouchableOpacity activeOpacity={0.9} onPress={onOpenCoachTab} style={styles.coachCard}>
        <View style={styles.coachTopRow}>
          <View style={styles.coachRingCol}>
            <ScoreRing score={tripSummary.ecoScore} size={104} strokeWidth={10} />
            <Text style={styles.coachRingCaption}>Eco score</Text>
          </View>

          <View style={styles.coachStatsCol}>
            <View>
              <Text style={styles.coachStatVal}>
                {tripSummary.avgKmpl !== null ? `${tripSummary.avgKmpl} km/l` : '-- km/l'}
              </Text>
              <Text style={styles.coachStatLabel}>Mileage (past 5 min)</Text>
            </View>
            <View>
              <Text style={styles.coachStatVal}>
                ₹{Math.round(tripSummary.estimatedFuelWastedInr)}
              </Text>
              <Text style={styles.coachStatLabel}>Wasted (est.)</Text>
            </View>
            <View>
              <Text style={styles.coachStatVal}>
                {idleMinutes >= 1 ? `${idleMinutes} min` : `${tripSummary.totalIdleSeconds} s`}
              </Text>
              <Text style={styles.coachStatLabel}>Idle</Text>
            </View>
          </View>
        </View>
      </TouchableOpacity>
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
    paddingBottom: 24,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  pageTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.5,
  },
  demoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.white,
    height: 44,
    borderRadius: RADII.pill,
    paddingLeft: 16,
    paddingRight: 6,
  },
  demoPillLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  errorBanner: {
    backgroundColor: COLORS.dangerBg,
    borderRadius: RADII.md,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  errorText: {
    color: COLORS.dangerText,
    fontSize: 13,
    fontWeight: '600',
  },
  heroSplitRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'stretch',
  },
  heroObdCard: {
    flex: 1,
    minHeight: 206,
    borderRadius: RADII.card,
    backgroundColor: COLORS.brand,
    padding: 16,
    justifyContent: 'space-between',
    gap: 10,
  },
  heroStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroBtGlyph: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.ink,
  },
  heroStatusText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
    flex: 1,
  },
  heroTextCol: {
    gap: 2,
  },
  heroTitle: {
    fontSize: 32,
    fontWeight: '800',
    color: COLORS.ink,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  heroSubtitle: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
    opacity: 0.9,
  },
  heroControlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.32)',
    borderRadius: RADII.pill,
    padding: 4,
    paddingRight: 14,
  },
  heroActionCircle: {
    width: 42,
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroControlLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.ink,
  },
  stopSquare: {
    width: 14,
    height: 14,
    borderRadius: 3,
    backgroundColor: COLORS.white,
  },
  playTriangle: {
    fontSize: 16,
    color: COLORS.white,
    marginLeft: 2,
  },
  heroSarvamCard: {
    flex: 1,
    minHeight: 206,
    borderRadius: RADII.card,
    backgroundColor: COLORS.coachPlum,
    padding: 16,
    justifyContent: 'space-between',
    gap: 10,
  },
  sarvamBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sarvamDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.metricCoolant,
  },
  sarvamBrandText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.metricCoolant,
    letterSpacing: 0.2,
  },
  sarvamCopy: {
    gap: 2,
  },
  sarvamTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.white,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
  sarvamSub: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.coachPlumText,
  },
  sarvamButtonsCol: {
    gap: 8,
  },
  intervalCard: {
    minHeight: 94,
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    paddingHorizontal: 20,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  intervalLeft: {
    minWidth: 82,
  },
  intervalCaption: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  intervalBigValue: {
    fontSize: 32,
    fontWeight: '800',
    color: COLORS.ink,
    lineHeight: 36,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingTop: 10,
    paddingBottom: 2,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.ink,
  },
  sectionRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionMeta: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  dumpNowChip: {
    backgroundColor: COLORS.white,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dumpNowChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 10,
  },
  bigTile: {
    flex: 1,
    height: 132,
    borderRadius: RADII.card,
    padding: 16,
    justifyContent: 'space-between',
  },
  tileLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
  },
  bigValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  bigNumber: {
    fontSize: 48,
    fontWeight: '800',
    color: COLORS.ink,
    lineHeight: 52,
    letterSpacing: -1,
    flexShrink: 1,
  },
  bigUnit: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  smallTile: {
    flex: 1,
    height: 92,
    borderRadius: RADII.card,
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: 'space-between',
  },
  smallNumber: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.ink,
  },
  summaryBar: {
    height: 56,
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryBarText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
  },
  chevron: {
    fontSize: 24,
    fontWeight: '700',
    color: COLORS.ink,
    lineHeight: 26,
  },
  dimmed: {
    opacity: 0.65,
  },
  coachCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.coachPlum,
    padding: 20,
    gap: 18,
    marginTop: 4,
  },
  coachTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
  },
  coachRingCol: {
    alignItems: 'center',
    gap: 8,
  },
  coachRingCaption: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.white,
  },
  coachStatsCol: {
    flex: 1,
    gap: 10,
  },
  coachStatVal: {
    fontSize: 21,
    fontWeight: '800',
    color: COLORS.white,
    lineHeight: 24,
  },
  coachStatLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.coachPlumText,
  },
  coachActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  playTipBtn: {
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.metricSpeed,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playTipText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.ink,
  },
  langPillBtn: {
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.white,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langPillText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
});
