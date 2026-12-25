import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  coachOrchestrator,
  CoachStateSnapshot,
  SarvamLanguageCode,
  SUPPORTED_LANGUAGES,
} from '../coach';

export function VoiceCoachCard() {
  const initialCfg = coachOrchestrator.getConfig();
  const [snapshot, setSnapshot] = useState<CoachStateSnapshot>(() =>
    coachOrchestrator.getSnapshot()
  );
  const [sarvamKeyInput, setSarvamKeyInput] = useState<string>(initialCfg.sarvamApiKey);
  const [languageCode, setLanguageCode] = useState<SarvamLanguageCode>(initialCfg.languageCode);
  const [showKeyInput, setShowKeyInput] = useState<boolean>(!initialCfg.sarvamApiKey);

  useEffect(() => {
    return coachOrchestrator.subscribe(setSnapshot);
  }, []);

  const handleToggleEnabled = (nextEnabled: boolean) => {
    coachOrchestrator.updateConfig({
      enabled: nextEnabled,
      sarvamApiKey: sarvamKeyInput.trim(),
      languageCode,
    });
  };

  const handleKeyChange = (val: string) => {
    setSarvamKeyInput(val);
    coachOrchestrator.updateConfig({ sarvamApiKey: val.trim() });
  };

  const handleSelectLanguage = (code: SarvamLanguageCode) => {
    setLanguageCode(code);
    coachOrchestrator.updateConfig({ languageCode: code });
  };

  const { tripSummary, isSpeaking, isProcessing, queueLength, recentAnnouncements, lastError } =
    snapshot;
  const hasApiKey = sarvamKeyInput.trim().length > 0;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.flex1}>
          <Text style={styles.cardTitle}>3. Sarvam Eco Voice Coach</Text>
          <Text style={styles.subtitle}>
            Real-time fuel-saving suggestions via Monitors → Scheduler → Sarvam TTS
          </Text>
        </View>
        <Switch
          value={snapshot.enabled}
          onValueChange={handleToggleEnabled}
          trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
          thumbColor={snapshot.enabled ? '#16A34A' : '#F8FAFC'}
        />
      </View>

      {/* Live Eco Telemetry Summary */}
      <View style={styles.metricsRow}>
        <View style={styles.metricBox}>
          <Text style={styles.metricLabel}>Eco Score</Text>
          <Text style={styles.metricValue}>{tripSummary.ecoScore}/100</Text>
        </View>
        <View style={styles.metricBox}>
          <Text style={styles.metricLabel}>Avg Mileage</Text>
          <Text style={styles.metricValue}>
            {tripSummary.avgKmpl !== null ? `${tripSummary.avgKmpl} km/L` : '--'}
          </Text>
        </View>
        <View style={styles.metricBox}>
          <Text style={styles.metricLabel}>Est. Waste</Text>
          <Text style={styles.metricValue}>₹{tripSummary.estimatedFuelWastedInr.toFixed(0)}</Text>
        </View>
        <View style={styles.metricBox}>
          <Text style={styles.metricLabel}>Idle</Text>
          <Text style={styles.metricValue}>{tripSummary.totalIdleSeconds}s</Text>
        </View>
      </View>

      {/* Sarvam API Key Setup */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionLabel}>
            Sarvam API Key {hasApiKey ? '• Configured' : '• Required for TTS'}
          </Text>
          <TouchableOpacity onPress={() => setShowKeyInput((prev) => !prev)}>
            <Text style={styles.linkText}>{showKeyInput ? 'Hide' : 'Edit'}</Text>
          </TouchableOpacity>
        </View>
        {showKeyInput ? (
          <TextInput
            style={styles.keyInput}
            value={sarvamKeyInput}
            onChangeText={handleKeyChange}
            placeholder="Paste Sarvam API key (or set EXPO_PUBLIC_SARVAM_API_KEY)"
            placeholderTextColor="#94A3B8"
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />
        ) : null}
      </View>

      {/* Indian Language Selector */}
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>Announcement Language (Sarvam Bulbul TTS)</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.langRow}
        >
          {SUPPORTED_LANGUAGES.map((lang) => {
            const active = lang.code === languageCode;
            return (
              <TouchableOpacity
                key={lang.code}
                style={[styles.langChip, active ? styles.langChipActive : null]}
                onPress={() => handleSelectLanguage(lang.code)}
              >
                <Text style={[styles.langChipText, active ? styles.langChipTextActive : null]}>
                  {lang.nativeLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Action Buttons */}
      <View style={styles.buttonRow}>
        <TouchableOpacity
          style={[
            styles.button,
            styles.buttonPrimary,
            styles.flex1,
            (!hasApiKey || isProcessing) && styles.buttonDisabled,
          ]}
          disabled={!hasApiKey || isProcessing}
          onPress={() => {
            coachOrchestrator.speakTestAnnouncement().catch(() => {});
          }}
        >
          {isProcessing ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonPrimaryText}>Test Sarvam Voice</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.button,
            styles.buttonOutline,
            (!hasApiKey || tripSummary.sampleCount === 0 || isProcessing) && styles.buttonDisabled,
          ]}
          disabled={!hasApiKey || tripSummary.sampleCount === 0 || isProcessing}
          onPress={() => {
            coachOrchestrator.announcePeriodicSummary(true).catch(() => {});
          }}
        >
          <Text style={styles.buttonOutlineText}>Speak Summary</Text>
        </TouchableOpacity>

        {isSpeaking || queueLength > 0 ? (
          <TouchableOpacity
            style={[styles.button, styles.buttonDanger]}
            onPress={() => coachOrchestrator.stopSpeaking()}
          >
            <Text style={styles.buttonDangerText}>Stop</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Live Status */}
      <View style={styles.statusRow}>
        <Text style={styles.statusText}>
          Status:{' '}
          {isSpeaking
            ? 'Speaking via Sarvam TTS...'
            : isProcessing
              ? 'Generating voice announcement...'
              : snapshot.enabled
                ? `Monitoring OBD (${queueLength} queued)`
                : 'Paused (toggle switch above to enable auto-coaching)'}
        </Text>
      </View>

      {lastError ? <Text style={styles.errorText}>{lastError}</Text> : null}

      {/* Recent Announcements Feed */}
      {recentAnnouncements.length > 0 ? (
        <View style={styles.feedBox}>
          <Text style={styles.sectionLabel}>Recent Announcements</Text>
          {recentAnnouncements.slice(0, 4).map((item) => (
            <View key={item.suggestion.id} style={styles.feedItem}>
              <View style={styles.feedHeaderRow}>
                <Text style={styles.feedTitle} numberOfLines={1}>
                  {item.suggestion.title}
                </Text>
                <Text
                  style={[
                    styles.feedBadge,
                    item.status === 'failed'
                      ? styles.feedBadgeError
                      : item.status === 'speaking'
                        ? styles.feedBadgeActive
                        : null,
                  ]}
                >
                  {item.status.toUpperCase()}
                </Text>
              </View>
              <Text style={styles.feedBody}>{item.suggestion.spokenText}</Text>
              {item.suggestion.spokenText !== item.suggestion.textEn ? (
                <Text style={styles.feedEnglishHint}>EN: {item.suggestion.textEn}</Text>
              ) : null}
              {item.error ? <Text style={styles.errorText}>{item.error}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  flex1: {
    flex: 1,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  metricBox: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  metricLabel: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  metricValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 2,
  },
  section: {
    marginBottom: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 6,
  },
  linkText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2563EB',
  },
  keyInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
  langRow: {
    gap: 8,
    paddingVertical: 2,
  },
  langChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  langChipActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  langChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  langChipTextActive: {
    color: '#FFFFFF',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  button: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPrimary: {
    backgroundColor: '#16A34A',
  },
  buttonPrimaryText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  buttonOutline: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  buttonOutlineText: {
    color: '#0F172A',
    fontWeight: '600',
    fontSize: 13,
  },
  buttonDanger: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  buttonDangerText: {
    color: '#B91C1C',
    fontWeight: '700',
    fontSize: 13,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  statusRow: {
    marginTop: 10,
  },
  statusText: {
    fontSize: 12,
    color: '#475569',
  },
  errorText: {
    fontSize: 12,
    color: '#DC2626',
    marginTop: 6,
  },
  feedBox: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: 8,
  },
  feedItem: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  feedHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  feedTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
  },
  feedBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  feedBadgeActive: {
    color: '#1D4ED8',
    backgroundColor: '#DBEAFE',
  },
  feedBadgeError: {
    color: '#B91C1C',
    backgroundColor: '#FEE2E2',
  },
  feedBody: {
    fontSize: 13,
    color: '#1E293B',
    lineHeight: 18,
  },
  feedEnglishHint: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 4,
  },
});
