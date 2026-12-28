import { debugLogger } from '../../debug/debugLogger';
import { geoHotspotStore, ProximityAlertEvent } from '../../map/geoHotspotStore';
import { obdSqlStore, SqlStoreStatus } from '../../storage/obdSqlStore';
import { ObdReadingDump } from '../../types/obd';
import { StaticRulesMonitor } from '../monitors/staticRulesMonitor';
import { TripTelemetryTracker } from '../monitors/telemetryMetrics';
import { HybridReasoningEngine, ReasoningEngine } from '../reasoning/reasoningEngine';
import { AnnouncementScheduler } from '../scheduler/announcementScheduler';
import { SarvamSttService, SttService } from '../stt/sarvamSttService';
import { SARVAM_UI_LOCK_TIMEOUT_MS } from '../timeout';
import { SarvamTtsService, TtsService } from '../tts/sarvamTtsService';
import {
  CoachConfig,
  CoachStateSnapshot,
  CoachSuggestion,
  ConfigurableRuleId,
  DEFAULT_COACH_CONFIG,
  MonitorAlert,
  MonitorRuleConfig,
  ScheduledAnnouncement,
  VoiceQueryTurn,
} from '../types';

export type CoachStateListener = (snapshot: CoachStateSnapshot) => void;

/**
 * Orchestrator Layer (100% Sarvam AI Stack, Zero Request Queuing):
 *
 * - Enforces a single global in-flight lock (`sarvamBusy`) across all Sarvam actions
 *   (Play tip, Hold to ask, Test voice, Map insights) with a 10-second hard watchdog
 *   and 5-second per-API timeouts. Any tap while busy is dropped instead of queued.
 * - Local 5-minute window evaluation runs on schedule with zero cloud API cost.
 */
export class CoachOrchestrator {
  private config: CoachConfig;
  private tracker: TripTelemetryTracker;
  private monitor: StaticRulesMonitor;
  private reasoning: ReasoningEngine;
  private scheduler: AnnouncementScheduler;
  private tts: TtsService;
  private stt: SttService;

  private recentReadings: ObdReadingDump[] = [];
  private localInsights: ScheduledAnnouncement[] = [];
  private spokenHistory: ScheduledAnnouncement[] = [];
  private lastVoiceQuery: VoiceQueryTurn | null = null;
  private activeProximityAlert: ProximityAlertEvent | null = null;
  private proximityAlertHistory: ProximityAlertEvent[] = [];
  private sqlStatus: SqlStoreStatus = obdSqlStore.getStatus();

  private sarvamBusy = false;
  private sarvamLockTimer: ReturnType<typeof setTimeout> | null = null;
  private isSpeaking = false;
  private isProcessing = false;
  private isListening = false;
  private lastSpokenAtMs: number | null = null;
  private lastError: string | null = null;
  private listeners = new Set<CoachStateListener>();

  constructor(initialConfig: Partial<CoachConfig> = {}) {
    this.config = { ...DEFAULT_COACH_CONFIG, ...initialConfig };
    this.tracker = new TripTelemetryTracker(this.config.analysisWindowSec);
    this.monitor = new StaticRulesMonitor();
    this.reasoning = new HybridReasoningEngine({
      sarvamApiKey: this.config.sarvamApiKey,
      sarvamChatModel: this.config.sarvamChatModel,
      translateWithSarvam: this.config.translateAlertsWithSarvam,
    });
    this.tts = new SarvamTtsService(this.config.sarvamApiKey);
    this.stt = new SarvamSttService(this.config.sarvamApiKey);
    this.scheduler = new AnnouncementScheduler({
      minAnnouncementGapSec: this.config.minAnnouncementGapSec,
      perRuleCooldownSec: this.config.perRuleCooldownSec,
      periodicSummarySec: this.config.tipFrequencySec,
    });

    this.scheduler.setHandlers({
      onSpeak: async () => {},
      // Runs 100% locally on schedule — generates text insights with ZERO Sarvam cloud calls
      onPeriodicTick: async () => {
        if (!this.config.enabled) return;
        this.evaluatePastWindowLocally();
      },
      onChange: () => {
        this.emitState();
      },
    });

    if (this.config.enabled) {
      this.scheduler.startPeriodicTimer();
    }
  }

  public subscribe(listener: CoachStateListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getConfig(): CoachConfig {
    return { ...this.config };
  }

  public updateConfig(partial: Partial<CoachConfig>): void {
    const wasEnabled = this.config.enabled;
    this.config = { ...this.config, ...partial };

    this.tracker.setWindowSeconds(this.config.analysisWindowSec);
    this.tts.updateConfig({ apiKey: this.config.sarvamApiKey });
    this.stt.updateApiKey(this.config.sarvamApiKey);
    if (this.reasoning instanceof HybridReasoningEngine) {
      this.reasoning.updateOptions({
        sarvamApiKey: this.config.sarvamApiKey,
        sarvamChatModel: this.config.sarvamChatModel,
        translateWithSarvam: this.config.translateAlertsWithSarvam,
      });
    }
    this.scheduler.updateConfig({
      minAnnouncementGapSec: this.config.minAnnouncementGapSec,
      perRuleCooldownSec: this.config.perRuleCooldownSec,
      periodicSummarySec: this.config.tipFrequencySec,
    });

    if (this.config.enabled && !wasEnabled) {
      this.scheduler.startPeriodicTimer();
    } else if (!this.config.enabled && wasEnabled) {
      this.scheduler.stopPeriodicTimer();
      this.tts.stop();
    }

    this.emitState();
  }

  /**
   * Acquires the single global Sarvam lock (max 10s).
   * Returns false if a Sarvam request is already active — callers MUST drop the click (no queuing).
   */
  private acquireSarvamLock(label: string): boolean {
    if (this.sarvamBusy) {
      debugLogger.log('warn', 'sarvam', `Ignored "${label}" — another Sarvam request is in progress`);
      return false;
    }

    this.sarvamBusy = true;
    this.isProcessing = true;
    this.lastError = null;

    if (this.sarvamLockTimer) {
      clearTimeout(this.sarvamLockTimer);
    }
    this.sarvamLockTimer = setTimeout(() => {
      if (this.sarvamBusy) {
        debugLogger.log('warn', 'sarvam', `Sarvam button lock timed out after ${SARVAM_UI_LOCK_TIMEOUT_MS / 1000}s`);
        this.tts.stop();
        this.lastError = 'Request timed out. Please try again.';
        this.releaseSarvamLock();
      }
    }, SARVAM_UI_LOCK_TIMEOUT_MS);

    this.emitState();
    return true;
  }

  private releaseSarvamLock(): void {
    if (this.sarvamLockTimer) {
      clearTimeout(this.sarvamLockTimer);
      this.sarvamLockTimer = null;
    }
    this.sarvamBusy = false;
    this.isProcessing = false;
    this.isSpeaking = false;
    this.isListening = false;
    this.emitState();
  }

  public setListeningState(listening: boolean): void {
    if (listening && this.sarvamBusy) {
      return;
    }
    if (listening) {
      this.tts.stop();
      this.lastError = null;
    }
    this.isListening = listening;
    this.emitState();
  }

  public getMonitorRules(): MonitorRuleConfig[] {
    return this.monitor.getRules();
  }

  public updateMonitorRule(
    id: ConfigurableRuleId,
    patch: Partial<Pick<MonitorRuleConfig, 'enabled' | 'threshold'>>
  ): void {
    this.monitor.updateRule(id, patch);
    this.emitState();
  }

  public resetMonitorRules(): void {
    this.monitor.resetRules();
    this.emitState();
  }

  public setBackgroundAudioEnabled(enabled: boolean): void {
    this.tts.updateConfig({ backgroundAudioEnabled: enabled });
  }

  public async initSqlStore(): Promise<void> {
    try {
      this.sqlStatus = await obdSqlStore.init();
      await geoHotspotStore.init();
      this.emitState();
    } catch (err) {
      console.warn('Failed to initialize SQLite OBD store:', err);
    }
  }

  public async clearSqlStore(): Promise<void> {
    try {
      this.sqlStatus = await obdSqlStore.clearAll();
      this.emitState();
    } catch (err) {
      console.warn('Failed to clear SQLite OBD store:', err);
    }
  }

  /**
   * Continuously records every OBD-II reading into the 5-minute window, dynamic SQLite store,
   * and geo-hotspot tracker.
   */
  public async processObdReading(dump: ObdReadingDump): Promise<void> {
    const cutoffMs = dump.epochMs - this.config.analysisWindowSec * 1000;
    this.recentReadings = [dump, ...this.recentReadings].filter((r) => r.epochMs >= cutoffMs);

    const rules = this.monitor.getRules();
    this.tracker.record(dump, this.config.fuelPriceInrPerLiter, rules);

    try {
      this.sqlStatus = await obdSqlStore.ingestReading(dump);
    } catch (err) {
      console.warn('SQLite OBD ingest failed:', err);
    }

    if (dump.location) {
      const { latitude, longitude } = dump.location;
      const now = dump.epochMs;
      const samples = this.tracker.getWindowSamples(now);
      const summary = this.tracker.getSummary(rules, now);

      const idleRule = rules.find((r) => r.id === 'excessive_idling');
      if (idleRule?.enabled && summary.continuousIdleSeconds >= idleRule.threshold) {
        geoHotspotStore
          .recordHotspot({
            ruleId: 'excessive_idling',
            kind: 'idling_zone',
            title: 'Signal Idling Zone',
            message: `Idled ${summary.continuousIdleSeconds}s at this junction. Switch off engine at long signals.`,
            latitude,
            longitude,
            estimatedWasteInr: Math.max(2, summary.estimatedFuelWastedInr),
            idleSeconds: summary.continuousIdleSeconds,
          })
          .catch(() => {});
      }

      const alerts = this.monitor.evaluateWindow(summary, samples);
      const topAlert = alerts.find(
        (a) =>
          a.ruleId === 'high_rpm_late_shift' ||
          a.ruleId === 'harsh_acceleration' ||
          a.ruleId === 'engine_overheating'
      );
      if (topAlert) {
        geoHotspotStore
          .recordHotspot({
            ruleId: topAlert.ruleId,
            kind: 'alert',
            title: topAlert.title,
            message: topAlert.message,
            latitude,
            longitude,
            estimatedWasteInr: topAlert.estimatedImpactInr ?? 2,
          })
          .catch(() => {});
      }

      const proximity = geoHotspotStore.checkProximity(latitude, longitude);
      if (proximity) {
        this.handleProximityAlert(proximity).catch(() => {});
      }
    }

    this.emitState();
  }

  /**
   * Local-only scheduled evaluation over the past 5 minutes of OBD readings.
   */
  public evaluatePastWindowLocally(): MonitorAlert | null {
    const now = Date.now();
    const rules = this.monitor.getRules();
    const samples = this.tracker.getWindowSamples(now);
    if (samples.length === 0) {
      return null;
    }

    const summary = this.tracker.getSummary(rules, now);
    const alerts = this.monitor.evaluateWindow(summary, samples);
    const chosenAlert = alerts[0] ?? this.monitor.buildPeriodicSummaryAlert(summary);
    if (!chosenAlert) {
      return null;
    }

    const item: ScheduledAnnouncement = {
      suggestion: {
        id: chosenAlert.id,
        source: 'static_rule',
        ruleId: chosenAlert.ruleId,
        priority: chosenAlert.priority,
        title: chosenAlert.title,
        textEn: chosenAlert.message,
        spokenText: chosenAlert.message,
        languageCode: this.config.languageCode,
        createdAtMs: now,
      },
      enqueuedAtMs: now,
      status: 'ready',
    };

    this.localInsights = [item, ...this.localInsights].slice(0, 12);
    this.emitState();
    return chosenAlert;
  }

  /**
   * Manual button action: Play tip (non-queuing, protected by 10s global lock + 5s API timeout).
   */
  public async playLatestTip(): Promise<void> {
    if (!this.acquireSarvamLock('Play tip')) {
      return;
    }

    try {
      const now = Date.now();
      const rules = this.monitor.getRules();
      const samples = this.tracker.getWindowSamples(now);

      let chosenAlert: MonitorAlert | null = null;
      if (samples.length === 0) {
        chosenAlert = {
          id: `nodata-${now}`,
          ruleId: 'eco_driving_positive',
          priority: 'high',
          title: 'Voice Coach',
          message:
            'No driving readings captured in the past five minutes yet. Start Drive or Demo mode to get fuel saving tips.',
          timestampMs: now,
          metricsSnapshot: {},
        };
      } else {
        const summary = this.tracker.getSummary(rules, now);
        const alerts = this.monitor.evaluateWindow(summary, samples);
        chosenAlert = alerts[0] ?? this.monitor.buildPeriodicSummaryAlert(summary);
      }

      if (!chosenAlert) {
        return;
      }

      await this.localizeAndSpeakAlert(chosenAlert);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to play tip';
    } finally {
      this.releaseSarvamLock();
    }
  }

  /**
   * Direct TTS test / replay helper (non-queuing, protected by 10s global lock).
   */
  public async speakTestAnnouncement(customText?: string): Promise<void> {
    if (!this.acquireSarvamLock('Test voice')) {
      return;
    }

    try {
      const testText =
        customText?.trim() ||
        'Sarvam Voice Coach is ready. Tap Play tip for fuel saving updates, or hold to ask about your drive.';

      const testAlert: MonitorAlert = {
        id: `test-${Date.now()}`,
        ruleId: 'eco_driving_positive',
        priority: 'high',
        title: 'Voice Coach',
        message: testText,
        timestampMs: Date.now(),
        metricsSnapshot: {},
      };

      await this.localizeAndSpeakAlert(testAlert);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to speak announcement';
    } finally {
      this.releaseSarvamLock();
    }
  }

  /**
   * Feature 2 Entrypoint (Hold-to-Ask Voice Query, non-queuing, 10s lock + 5s per API call).
   */
  public async handleDriverVoiceQuery(audioFileUri: string): Promise<void> {
    if (!this.acquireSarvamLock('Hold to ask')) {
      return;
    }

    try {
      this.isListening = false;
      this.stt.updateApiKey(this.config.sarvamApiKey);

      const sttResult = await this.stt.transcribe({
        audioFileUri,
        languageCode: 'unknown',
        mode: 'codemix',
      });

      if (!sttResult.transcript) {
        throw new Error('Could not hear a question. Hold the button and speak clearly.');
      }

      await this.runTextQueryLocked(sttResult.transcript);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Voice query failed';
    } finally {
      this.releaseSarvamLock();
    }
  }

  public async handleDriverTextQuery(queryText: string): Promise<void> {
    if (!this.acquireSarvamLock('Driver query')) {
      return;
    }
    try {
      await this.runTextQueryLocked(queryText);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to answer driver query';
    } finally {
      this.releaseSarvamLock();
    }
  }

  private async runTextQueryLocked(queryText: string): Promise<void> {
    const now = Date.now();
    const rules = this.monitor.getRules();
    const windowSamples = this.tracker.getWindowSamples(now);
    const summary = this.tracker.getSummary(rules, now);

    const reasoningResult = await this.reasoning.answerDriverQuery({
      queryText,
      summary,
      windowSamples,
      recentReadings: this.recentReadings,
      languageCode: this.config.languageCode,
    });

    const turnId = `query-${Date.now()}`;
    this.lastVoiceQuery = {
      id: turnId,
      transcript: queryText,
      answerEn: reasoningResult.textEn,
      spokenAnswer: reasoningResult.spokenText,
      languageCode: this.config.languageCode,
      toolsUsed: reasoningResult.toolsUsed ?? [],
      executedSql: reasoningResult.executedSql,
      timestampMs: Date.now(),
    };
    this.emitState();

    const suggestion: CoachSuggestion = {
      id: turnId,
      source: 'driver_query',
      priority: 'high',
      title: `Q&A: ${queryText.slice(0, 32)}${queryText.length > 32 ? '…' : ''}`,
      textEn: reasoningResult.textEn,
      spokenText: reasoningResult.spokenText,
      languageCode: this.config.languageCode,
      createdAtMs: Date.now(),
    };

    await this.speakSuggestionDirect(suggestion);
  }

  public async handleProximityAlert(
    event: ProximityAlertEvent,
    forceSpeak = false
  ): Promise<void> {
    this.activeProximityAlert = event;
    this.proximityAlertHistory = [event, ...this.proximityAlertHistory].slice(0, 25);
    this.emitState();

    const shouldSpeak =
      (forceSpeak || this.config.proactiveGeoVoiceEnabled) &&
      this.config.sarvamApiKey.trim().length > 0;

    if (!shouldSpeak) {
      return;
    }

    await this.speakGeoInsight(
      event.spokenMessage,
      `${event.hotspot.id}_${this.config.languageCode}_${this.config.speaker}`
    );
  }

  public clearProximityHistory(): void {
    this.activeProximityAlert = null;
    this.proximityAlertHistory = [];
    this.emitState();
  }

  public dismissProximityAlert(): void {
    this.activeProximityAlert = null;
    this.emitState();
  }

  public async speakGeoInsight(textEn: string, cacheKey?: string): Promise<void> {
    if (!this.acquireSarvamLock('Map voice insight')) {
      return;
    }

    try {
      const rules = this.monitor.getRules();
      const result = await this.reasoning.generateDrivingSuggestion({
        alert: {
          id: `geo-speak-${Date.now()}`,
          ruleId: 'eco_driving_positive',
          priority: 'high',
          title: 'Map Voice Insight',
          message: textEn,
          timestampMs: Date.now(),
          metricsSnapshot: {},
        },
        summary: this.tracker.getSummary(rules),
        languageCode: this.config.languageCode,
      });

      const ttsReq = {
        text: result.spokenText,
        languageCode: this.config.languageCode,
        speaker: this.config.speaker,
        model: this.config.ttsModel,
      };

      this.isSpeaking = true;
      this.emitState();

      if (cacheKey) {
        await this.tts.speakCached(cacheKey, ttsReq);
      } else {
        await this.tts.speak(ttsReq);
      }
      this.lastSpokenAtMs = Date.now();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to speak map insight';
    } finally {
      this.releaseSarvamLock();
    }
  }

  public stopSpeaking(): void {
    this.tts.stop();
    this.releaseSarvamLock();
  }

  public resetSession(): void {
    this.recentReadings = [];
    this.localInsights = [];
    this.spokenHistory = [];
    this.lastVoiceQuery = null;
    this.tracker.reset();
    this.scheduler.reset();
    this.tts.stop();
    this.lastError = null;
    this.releaseSarvamLock();
    if (this.config.enabled) {
      this.scheduler.startPeriodicTimer();
    }
    this.emitState();
  }

  public getSnapshot(): CoachStateSnapshot {
    const rules = this.monitor.getRules();
    const combined = [...this.spokenHistory, ...this.localInsights]
      .sort((a, b) => b.enqueuedAtMs - a.enqueuedAtMs)
      .slice(0, 15);

    return {
      enabled: this.config.enabled,
      proactiveGeoVoiceEnabled: this.config.proactiveGeoVoiceEnabled,
      sarvamBusy: this.sarvamBusy,
      isSpeaking: this.isSpeaking,
      isProcessing: this.isProcessing,
      isListening: this.isListening,
      queueLength: 0,
      tripSummary: this.tracker.getSummary(rules),
      sqlStatus: this.sqlStatus,
      monitorRules: rules,
      recentAnnouncements: combined,
      lastVoiceQuery: this.lastVoiceQuery,
      activeProximityAlert: this.activeProximityAlert,
      proximityAlertHistory: [...this.proximityAlertHistory],
      lastError: this.lastError,
      lastSpokenAtMs: this.lastSpokenAtMs,
    };
  }

  private async localizeAndSpeakAlert(alert: MonitorAlert): Promise<void> {
    const rules = this.monitor.getRules();
    const result = await this.reasoning.generateDrivingSuggestion({
      alert,
      summary: this.tracker.getSummary(rules),
      languageCode: this.config.languageCode,
    });

    const suggestion: CoachSuggestion = {
      id: alert.id,
      source: result.source,
      ruleId: alert.ruleId,
      priority: alert.priority,
      title: alert.title,
      textEn: result.textEn,
      spokenText: result.spokenText,
      languageCode: this.config.languageCode,
      createdAtMs: Date.now(),
    };

    await this.speakSuggestionDirect(suggestion);
  }

  private async speakSuggestionDirect(suggestion: CoachSuggestion): Promise<void> {
    const item: ScheduledAnnouncement = {
      suggestion,
      enqueuedAtMs: Date.now(),
      status: 'speaking',
    };

    this.spokenHistory = [item, ...this.spokenHistory].slice(0, 15);
    this.isSpeaking = true;
    this.emitState();

    try {
      await this.tts.speak({
        text: suggestion.spokenText,
        languageCode: suggestion.languageCode,
        speaker: this.config.speaker,
        model: this.config.ttsModel,
      });
      item.status = 'spoken';
      item.spokenAtMs = Date.now();
      this.lastSpokenAtMs = item.spokenAtMs;
    } catch (err) {
      item.status = 'failed';
      item.error = err instanceof Error ? err.message : 'Playback failed';
      throw err;
    } finally {
      this.isSpeaking = false;
      this.emitState();
    }
  }

  private emitState(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

export const coachOrchestrator = new CoachOrchestrator();
