import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
} from '../coach';
import { ScoreRing } from '../components/ColourBlockPrimitives';
import { COLORS, RADII } from '../theme/colourBlock';

const BULBUL_SPEAKERS = ['shubh', 'ritu', 'priya', 'rahul', 'kavya', 'amit'] as const;

export interface CoachScreenProps {
  snapshot: CoachStateSnapshot;
  languageCode: SarvamLanguageCode;
  speaker: string;
  hasSarvamKey: boolean;
  onSelectLanguage: (code: SarvamLanguageCode) => void;
  onCycleSpeaker: () => void;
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
  hasSarvamKey,
  onSelectLanguage,
  onCycleSpeaker,
  onOpenSettingsForKey,
}: CoachScreenProps) {
  const {
    tripSummary,
    sqlStatus,
    sarvamBusy,
    isSpeaking,
    isListening,
    recentAnnouncements,
    lastVoiceQuery,
    lastError,
  } = snapshot;

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [tipsExpanded, setTipsExpanded] = useState(false);
  const recordingStartedAtRef = useRef<number>(0);
  const isRecordingActiveRef = useRef<boolean>(false);
  const isTogglingRef = useRef<boolean>(false);

  // Stop recording cleanly if user switches tabs while mic is active
  useEffect(() => {
    return () => {
      if (isRecordingActiveRef.current) {
        isRecordingActiveRef.current = false;
        audioRecorder.stop().catch(() => {});
        coachOrchestrator.setListeningState(false);
      }
    };
  }, [audioRecorder]);

  const handleToggleRecording = async () => {
    if (!hasSarvamKey) {
      onOpenSettingsForKey();
      return;
    }
    if (isTogglingRef.current) {
      return;
    }

    // Tap 2: Stop recording and send to Sarvam AI
    if (isRecordingActiveRef.current) {
      isTogglingRef.current = true;
      isRecordingActiveRef.current = false;
      setIsRecordingMic(false);
      const durationMs = Date.now() - recordingStartedAtRef.current;

      try {
        await audioRecorder.stop();
        // Reset iOS audio session to speaker/Bluetooth playback before Bulbul TTS speaks
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          interruptionMode: 'duckOthers',
        });

        const recordedUri = audioRecorder.uri;
        if (durationMs < 350 || !recordedUri) {
          coachOrchestrator.setListeningState(false);
          return;
        }

        await coachOrchestrator.handleDriverVoiceQuery(recordedUri);
      } catch (err) {
        coachOrchestrator.setListeningState(false);
        Alert.alert(
          'Voice query failed',
          err instanceof Error ? err.message : 'Could not process voice recording.'
        );
      } finally {
        isTogglingRef.current = false;
      }
      return;
    }

    // Tap 1: Start recording
    if (sarvamBusy) {
      return;
    }

    isTogglingRef.current = true;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Microphone permission needed',
          'Allow microphone access to ask voice questions with Sarvam Saaras.'
        );
        return;
      }

      coachOrchestrator.setListeningState(true);
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      recordingStartedAtRef.current = Date.now();
      isRecordingActiveRef.current = true;
      setIsRecordingMic(true);
    } catch (err) {
      coachOrchestrator.setListeningState(false);
      isRecordingActiveRef.current = false;
      setIsRecordingMic(false);
      Alert.alert(
        'Recording error',
        err instanceof Error ? err.message : 'Could not start microphone recording.'
      );
    } finally {
      isTogglingRef.current = false;
    }
  };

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

      {/* Tap to Ask Card (Feature 2: Sarvam Saaras STT + Sarvam Reasoning LLM) */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={handleToggleRecording}
        disabled={sarvamBusy && !isRecordingMic}
        style={[
          styles.askCard,
          (isRecordingMic || isListening) && styles.askCardListening,
          sarvamBusy && !isRecordingMic && styles.askCardBusy,
        ]}
      >
        <View style={[styles.micCircle, (isRecordingMic || isListening) && styles.micCircleActive]}>
          {sarvamBusy && !isRecordingMic ? (
            <ActivityIndicator size="small" color={COLORS.white} />
          ) : (
            <Text style={styles.micGlyph}>{isRecordingMic || isListening ? '■' : '🎙'}</Text>
          )}
        </View>
        <View style={styles.flex1}>
          <Text style={styles.askTitle}>
            {isRecordingMic || isListening
              ? 'Listening… tap when done'
              : sarvamBusy
                ? 'Processing with Sarvam AI…'
                : 'Tap to ask'}
          </Text>
          <Text style={styles.askPrompt}>
            {isRecordingMic || isListening
              ? 'Speak your question, then tap again to send'
              : hasSarvamKey
                ? '“What is my average speed or max RPM?”'
                : 'Tap to add your Sarvam API key in Settings'}
          </Text>
          <Text style={styles.askSoon}>
            {sqlStatus.ready
              ? `Ready · ${sqlStatus.rowCount} readings indexed`
              : `Calibrating sensors (${sqlStatus.bufferedCount}/${sqlStatus.requiredCount} readings)`}
          </Text>
        </View>
      </TouchableOpacity>

      {/* Latest Voice Q&A Turn Result */}
      {lastVoiceQuery ? (
        <View style={styles.qaResultCard}>
          <View style={styles.qaHeaderRow}>
            <Text style={styles.qaHeaderLabel}>Last voice Q&A</Text>
            <View style={styles.qaToolBadge}>
              <Text style={styles.qaToolBadgeText}>Sarvam AI</Text>
            </View>
          </View>
          <Text style={styles.qaTranscript}>“{lastVoiceQuery.transcript}”</Text>
          <Text style={styles.qaAnswer}>{lastVoiceQuery.spokenAnswer}</Text>
          {lastVoiceQuery.spokenAnswer !== lastVoiceQuery.answerEn ? (
            <Text style={styles.tipEnHint}>EN: {lastVoiceQuery.answerEn}</Text>
          ) : null}
        </View>
      ) : null}

      {lastError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{lastError}</Text>
        </View>
      ) : null}

      {/* Recent Tips Section (Collapsible, default collapsed) */}
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={() => setTipsExpanded((prev) => !prev)}
        style={styles.sectionHeaderRow}
      >
        <Text style={styles.sectionTitle}>Recent tips</Text>
        <Text style={styles.sectionMeta}>
          {recentAnnouncements.length} {recentAnnouncements.length === 1 ? 'tip' : 'tips'}{' '}
          {tipsExpanded ? '▾' : '▸'}
        </Text>
      </TouchableOpacity>

      {tipsExpanded ? (
        recentAnnouncements.length === 0 ? (
          <View style={styles.emptyTipCard}>
            <Text style={styles.emptyTipText}>
              No coaching announcements yet. Tap “Play tip” on the Drive tab or “Test voice” below
              to hear Sarvam Bulbul TTS in action.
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
                  disabled={!hasSarvamKey || sarvamBusy}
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
        )
      ) : null}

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

        <TouchableOpacity activeOpacity={0.75} onPress={onCycleSpeaker} style={styles.speakerRow}>
          <Text style={styles.speakerLabel}>Speaker</Text>
          <Text style={styles.speakerValue}>{speakerDisplay}</Text>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          disabled={sarvamBusy}
          onPress={() => {
            if (!hasSarvamKey) {
              onOpenSettingsForKey();
              return;
            }
            coachOrchestrator.speakTestAnnouncement().catch(() => {});
          }}
          style={[styles.testVoiceBtn, sarvamBusy && styles.askCardBusy]}
        >
          {sarvamBusy ? (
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
  askCardListening: {
    backgroundColor: COLORS.brand,
  },
  askCardBusy: {
    opacity: 0.85,
  },
  micCircle: {
    width: 68,
    height: 68,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micCircleActive: {
    backgroundColor: COLORS.coachPlum,
    borderWidth: 3,
    borderColor: COLORS.white,
  },
  qaResultCard: {
    borderRadius: RADII.card,
    backgroundColor: COLORS.white,
    padding: 16,
    gap: 6,
  },
  qaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  qaHeaderLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.subtext,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  qaToolBadge: {
    backgroundColor: COLORS.metricBattery,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  qaToolBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.ink,
  },
  qaTranscript: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.subtext,
    fontStyle: 'italic',
  },
  qaAnswer: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
    lineHeight: 21,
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
