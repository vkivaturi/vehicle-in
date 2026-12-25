import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  coachOrchestrator,
  CoachStateSnapshot,
  SarvamLanguageCode,
  SUPPORTED_LANGUAGES,
  TIP_FREQUENCY_OPTIONS,
} from '../coach';
import { PillSwitch, ScoreRing } from '../components/ColourBlockPrimitives';
import { COLORS, RADII } from '../theme/colourBlock';

const BULBUL_SPEAKERS = ['shubh', 'ritu', 'priya', 'rahul', 'kavya', 'amit'] as const;

export interface CoachScreenProps {
  snapshot: CoachStateSnapshot;
  languageCode: SarvamLanguageCode;
  speaker: string;
  tipFrequencySec: number;
  hasSarvamKey: boolean;
  onToggleVoiceEnabled: (enabled: boolean) => void;
  onSelectLanguage: (code: SarvamLanguageCode) => void;
  onSelectTipFrequency: (sec: number) => void;
  onCycleSpeaker: () => void;
  onOpenMonitorRules: () => void;
  onOpenSettingsForKey: () => void;
}

function getTipCardColor(priority: string, ruleId?: string): string {
  if (ruleId === 'high_rpm_late_shift' || ruleId === 'harsh_acceleration' || priority === 'high') {
    return COLORS.metricRpm;
  }
  if (ruleId === 'eco_driving_positive' || ruleId === 'periodic_summary') {
    return COLORS.metricCoolant;
  }
  return COLORS.white;
}

export function CoachScreen({
  snapshot,
  languageCode,
  speaker,
  tipFrequencySec,
  hasSarvamKey,
  onToggleVoiceEnabled,
  onSelectLanguage,
  onSelectTipFrequency,
  onCycleSpeaker,
  onOpenMonitorRules,
  onOpenSettingsForKey,
}: CoachScreenProps) {
  const { tripSummary, isSpeaking, isProcessing, recentAnnouncements, lastError, monitorRules } =
    snapshot;

  const activeRulesCount = monitorRules.filter((r) => r.enabled).length;
  const idleMinutes = Math.round((tripSummary.totalIdleSeconds / 60) * 10) / 10;
  const speakerDisplay = speaker.charAt(0).toUpperCase() + speaker.slice(1);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleCol}>
          <Text style={styles.pageTitle}>Coach</Text>
          <View style={styles.poweredByPill}>
            <View style={styles.poweredByDot} />
            <Text style={styles.poweredByText}>Powered by Sarvam AI</Text>
          </View>
        </View>
        <View style={styles.voicePill}>
          <Text style={styles.voicePillLabel}>
            {snapshot.enabled ? 'Voice on' : 'Voice off'}
          </Text>
          <PillSwitch value={snapshot.enabled} onValueChange={onToggleVoiceEnabled} />
        </View>
      </View>

      {/* Big Plum Eco Score Hero Card */}
      <View style={styles.plumHeroCard}>
        <ScoreRing score={tripSummary.ecoScore} size={164} strokeWidth={14} showLabelInside />
        <Text style={styles.tripCaption}>
          {tripSummary.sampleCount > 0
            ? `Past 5 min window · ${tripSummary.sampleCount} readings`
            : 'Start Drive or Demo mode to score your past 5 min'}
        </Text>

        <View style={styles.plumStatsRow}>
          <View style={styles.plumStatTile}>
            <Text style={styles.plumStatVal}>
              {tripSummary.avgKmpl !== null ? `${tripSummary.avgKmpl}` : '--'}
            </Text>
            <Text style={styles.plumStatLabel}>km/l</Text>
          </View>
          <View style={styles.plumStatTile}>
            <Text style={styles.plumStatVal}>
              ₹{Math.round(tripSummary.estimatedFuelWastedInr)}
            </Text>
            <Text style={styles.plumStatLabel}>wasted (est.)</Text>
          </View>
          <View style={styles.plumStatTile}>
            <Text style={styles.plumStatVal}>
              {idleMinutes >= 1 ? `${idleMinutes} min` : `${tripSummary.totalIdleSeconds} s`}
            </Text>
            <Text style={styles.plumStatLabel}>idle</Text>
          </View>
        </View>
      </View>

      {/* Hold to Ask Card (Feature 2 Skeleton) */}
      <View style={styles.askCard}>
        <View style={styles.micCircle}>
          <Text style={styles.micGlyph}>🎙</Text>
        </View>
        <View style={styles.flex1}>
          <Text style={styles.askTitle}>Hold to ask</Text>
          <Text style={styles.askPrompt}>“How is my mileage today?”</Text>
          <Text style={styles.askSoon}>Coming soon · Sarvam Saaras STT + OpenAI</Text>
        </View>
      </View>

      {lastError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{lastError}</Text>
        </View>
      ) : null}

      {/* Recent Tips Section */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>Recent tips</Text>
        <Text style={styles.sectionMeta}>This trip</Text>
      </View>

      {recentAnnouncements.length === 0 ? (
        <View style={styles.emptyTipCard}>
          <Text style={styles.emptyTipText}>
            No coaching announcements yet. Enable Voice above or tap “Test voice” below to hear
            Sarvam Bulbul TTS in action.
          </Text>
        </View>
      ) : (
        recentAnnouncements.slice(0, 6).map((item) => {
          const bg = getTipCardColor(item.suggestion.priority, item.suggestion.ruleId);
          const timeStr = new Date(item.enqueuedAtMs).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <View key={item.suggestion.id} style={[styles.tipCard, { backgroundColor: bg }]}>
              <View style={styles.flex1}>
                <Text style={styles.tipMeta}>
                  {timeStr} · {item.suggestion.title} · {item.status.toUpperCase()}
                </Text>
                <Text style={styles.tipBody}>{item.suggestion.spokenText}</Text>
                {item.suggestion.spokenText !== item.suggestion.textEn ? (
                  <Text style={styles.tipEnHint}>EN: {item.suggestion.textEn}</Text>
                ) : null}
              </View>

              <TouchableOpacity
                activeOpacity={0.8}
                disabled={!hasSarvamKey || isProcessing}
                onPress={() => {
                  coachOrchestrator.speakTestAnnouncement(item.suggestion.textEn).catch(() => {});
                }}
                style={styles.tipPlayBtn}
              >
                <Text style={styles.tipPlayIcon}>▶</Text>
              </TouchableOpacity>
            </View>
          );
        })
      )}

      {/* Voice Settings Card */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>Voice</Text>
        {!hasSarvamKey ? (
          <TouchableOpacity onPress={onOpenSettingsForKey}>
            <Text style={styles.setupKeyLink}>Add Sarvam API key ›</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.voiceCard}>
        <View style={styles.langWrap}>
          {SUPPORTED_LANGUAGES.map((lang) => {
            const active = lang.code === languageCode;
            return (
              <TouchableOpacity
                key={lang.code}
                activeOpacity={0.8}
                onPress={() => onSelectLanguage(lang.code)}
                style={[styles.langChip, active ? styles.langChipActive : null]}
              >
                <Text style={[styles.langChipText, active ? styles.langChipTextActive : null]}>
                  {lang.nativeLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.divider} />

        {/* Local Tip Evaluation Frequency (Audio plays only on button tap) */}
        <View style={styles.freqBlock}>
          <Text style={styles.speakerLabel}>
            Insight check frequency (local only · audio plays on tap)
          </Text>
          <View style={styles.langWrap}>
            {TIP_FREQUENCY_OPTIONS.map((opt) => {
              const active = opt.sec === tipFrequencySec;
              return (
                <TouchableOpacity
                  key={opt.sec}
                  activeOpacity={0.8}
                  onPress={() => onSelectTipFrequency(opt.sec)}
                  style={[styles.langChip, active ? styles.langChipActive : null]}
                >
                  <Text style={[styles.langChipText, active ? styles.langChipTextActive : null]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.divider} />

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={onOpenMonitorRules}
          style={styles.speakerRow}
        >
          <Text style={styles.speakerLabel}>Monitor rules</Text>
          <Text style={styles.speakerValue}>
            {activeRulesCount} of {monitorRules.length} active
          </Text>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity activeOpacity={0.75} onPress={onCycleSpeaker} style={styles.speakerRow}>
          <Text style={styles.speakerLabel}>Speaker</Text>
          <Text style={styles.speakerValue}>{speakerDisplay}</Text>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          disabled={isProcessing}
          onPress={() => {
            if (!hasSarvamKey) {
              onOpenSettingsForKey();
              return;
            }
            coachOrchestrator.speakTestAnnouncement().catch(() => {});
          }}
          style={styles.testVoiceBtn}
        >
          {isProcessing || isSpeaking ? (
            <ActivityIndicator size="small" color={COLORS.ink} />
          ) : (
            <Text style={styles.testVoiceBtnText}>
              {hasSarvamKey ? '🔊  Test voice' : 'Add Sarvam API key in Settings'}
            </Text>
          )}
        </TouchableOpacity>

        {isSpeaking ? (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => coachOrchestrator.stopSpeaking()}
            style={styles.stopBtn}
          >
            <Text style={styles.stopBtnText}>Stop speaking</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </ScrollView>
  );
}

export { BULBUL_SPEAKERS };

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
    letterSpacing: 0.2,
  },
  voicePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.white,
    height: 44,
    borderRadius: RADII.pill,
    paddingLeft: 16,
    paddingRight: 6,
  },
  voicePillLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  plumHeroCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.coachPlum,
    paddingHorizontal: 20,
    paddingTop: 28,
    paddingBottom: 20,
    alignItems: 'center',
    gap: 16,
  },
  tripCaption: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.coachPlumText,
  },
  plumStatsRow: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
  },
  plumStatTile: {
    flex: 1,
    borderRadius: 20,
    backgroundColor: COLORS.coachPlumCard,
    padding: 12,
    gap: 2,
  },
  plumStatVal: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.white,
  },
  plumStatLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.coachPlumText,
  },
  askCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.metricSpeed,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  micCircle: {
    width: 68,
    height: 68,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micGlyph: {
    fontSize: 26,
  },
  flex1: {
    flex: 1,
  },
  askTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.ink,
  },
  askPrompt: {
    fontSize: 15,
    fontWeight: '500',
    color: COLORS.ink,
    marginTop: 2,
  },
  askSoon: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.subtext,
    marginTop: 4,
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
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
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
  sectionMeta: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.subtext,
  },
  setupKeyLink: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.brandDark,
  },
  emptyTipCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 18,
  },
  emptyTipText: {
    fontSize: 14,
    color: COLORS.subtext,
    lineHeight: 20,
  },
  tipCard: {
    borderRadius: RADII.card,
    paddingHorizontal: 18,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  tipMeta: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.subtext,
    marginBottom: 4,
  },
  tipBody: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    lineHeight: 21,
  },
  tipEnHint: {
    fontSize: 12,
    color: COLORS.subtext,
    marginTop: 4,
  },
  tipPlayBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipPlayIcon: {
    color: COLORS.white,
    fontSize: 14,
    marginLeft: 2,
  },
  voiceCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 20,
    gap: 14,
  },
  langWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  langChip: {
    height: 42,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.canvasBg,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langChipActive: {
    backgroundColor: COLORS.ink,
  },
  langChipText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  langChipTextActive: {
    color: COLORS.white,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.borderSoft,
  },
  freqBlock: {
    gap: 10,
  },
  speakerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  speakerLabel: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    color: COLORS.subtext,
  },
  speakerValue: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.ink,
  },
  chevron: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.ink,
  },
  testVoiceBtn: {
    height: 54,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  testVoiceBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.ink,
  },
  stopBtn: {
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.dangerText,
  },
});
