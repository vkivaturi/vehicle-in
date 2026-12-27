import { geoHotspotStore, ProximityAlertEvent } from '../../map/geoHotspotStore';
import { obdSqlStore, SqlStoreStatus } from '../../storage/obdSqlStore';
import { ObdReadingDump } from '../../types/obd';
import { StaticRulesMonitor } from '../monitors/staticRulesMonitor';
import { TripTelemetryTracker } from '../monitors/telemetryMetrics';
import { HybridReasoningEngine, ReasoningEngine } from '../reasoning/reasoningEngine';
import { AnnouncementScheduler } from '../scheduler/announcementScheduler';
import { SarvamSttService, SttService } from '../stt/sarvamSttService';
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
 * Orchestrator Layer (100% Sarvam AI Stack):
 *
 *   [Feature 1 — 5-Minute Window Fuel-Saving Coach (Manual Audio Playback)]
 *   - Continuously records incoming ObdReadingDump into a 5-minute sliding window.
 *   - Every `tipFrequencySec` (default: 60s = 1 minute), evaluates all enabled
 *     Monitor Rules locally over the past 5 minutes (ZERO cloud API cost).
 *   - Sarvam Translate + Sarvam Bulbul TTS are ONLY called on explicit button tap.
 *
 *   [Feature 2 — Hold-to-Ask Driver Voice Q&A (Sarvam Saaras STT + Sarvam Chat LLM + Modular Tools + Bulbul TTS)]
 *   Driver Voice Audio (.m4a)
 *     -> SarvamSttService (`saaras:v4`)
 *     -> HybridReasoningEngine (`sarvam-105b-conversations` + ObdToolRegistry)
 *     -> Sarvam Translate (`mayura:v1`) -> SarvamTtsService (`bulbul:v3`)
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
  private lastVoiceQuery: VoiceQueryTurn | null = null;
  private activeProximityAlert: ProximityAlertEvent | null = null;
  private proximityAlertHistory: ProximityAlertEvent[] = [];
  private sqlStatus: SqlStoreStatus = obdSqlStore.getStatus();
  private isProcessing = false;
  private isListening = false;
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
      onSpeak: async (suggestion) => {
        await this.tts.speak({
          text: suggestion.spokenText,
          languageCode: suggestion.languageCode,
          speaker: this.config.speaker,
          model: this.config.ttsModel,
        });
      },
      // Runs 100% locally on schedule — generates text insights with ZERO Sarvam cloud calls
      onPeriodicTick: async () => {
        if (!this.config.enabled) return;
        this.evaluatePastWindowLocally();
      },
      onChange: () => {
        this.emitState();
      },
    });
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
      this.scheduler.clearQueue();
      this.tts.stop();
    }

    this.emitState();
  }

  public setListeningState(listening: boolean): void {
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
   * Continuously records every OBD-II reading into both:
   * 1. The 5-minute sliding window (for instant eco-driving stats & rules)
   * 2. The dynamic SQLite store (`obd_readings` + `obd_schema_metadata` after first 5 readings)
   * Never auto-plays audio or calls Sarvam cloud APIs.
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

    // Geotag alerts / Idling Zones and check geofence proximity when GPS is available
    if (dump.location) {
      const { latitude, longitude } = dump.location;
      const now = dump.epochMs;
      const samples = this.tracker.getWindowSamples(now);
      const summary = this.tracker.getSummary(rules, now);

      // 1. Record Idling Zone cluster if stationary idling crossed threshold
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

      // 2. Record other high-priority driving alerts as geotagged hotspots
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

      // 3. Proactive geofence proximity check (alerts when approaching a past hotspot)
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
   * Manual button action: Evaluates the past 5 minutes of readings and speaks via Sarvam Bulbul TTS.
   */
  public async playLatestTip(): Promise<void> {
    const now = Date.now();
    const rules = this.monitor.getRules();
    const samples = this.tracker.getWindowSamples(now);

    if (samples.length === 0) {
      await this.speakTestAnnouncement(
        'No driving readings captured in the past five minutes yet. Start Drive or Demo mode to get fuel saving tips.'
      );
      return;
    }

    const summary = this.tracker.getSummary(rules, now);
    const alerts = this.monitor.evaluateWindow(summary, samples);
    const chosenAlert = alerts[0] ?? this.monitor.buildPeriodicSummaryAlert(summary);
    if (!chosenAlert) {
      return;
    }

    await this.enqueueMonitorAlert(chosenAlert, true);
  }

  /**
   * Direct TTS test / replay helper (only called on explicit button tap).
   */
  public async speakTestAnnouncement(customText?: string): Promise<void> {
    const testText =
      customText?.trim() ||
      'Sarvam Voice Coach is ready. Tap Play tip for fuel saving updates, or hold to ask about your average speed.';

    const testAlert: MonitorAlert = {
      id: `test-${Date.now()}`,
      ruleId: 'eco_driving_positive',
      priority: 'high',
      title: 'Voice Coach',
      message: testText,
      timestampMs: Date.now(),
      metricsSnapshot: {},
    };

    await this.enqueueMonitorAlert(testAlert, true);
  }

  /**
   * Feature 2 Entrypoint (Hold-to-Ask Voice Query):
   * Transcribes recorded audio via Sarvam Saaras (`saaras:v4`), routes to Sarvam Reasoning LLM
   * with modular OBD tools, and speaks the answer via Sarvam Bulbul TTS.
   */
  public async handleDriverVoiceQuery(audioFileUri: string): Promise<void> {
    this.isListening = false;
    this.isProcessing = true;
    this.lastError = null;
    this.emitState();

    try {
      this.stt.updateApiKey(this.config.sarvamApiKey);
      const sttResult = await this.stt.transcribe({
        audioFileUri,
        languageCode: 'unknown', // Auto-detect any Indian language or English
        mode: 'codemix',
      });

      if (!sttResult.transcript) {
        throw new Error('Could not hear a question. Hold the button and speak clearly.');
      }

      await this.handleDriverTextQuery(sttResult.transcript);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Voice query failed';
      this.isProcessing = false;
      this.emitState();
    }
  }

  /**
   * Feature 2 Entrypoint (Text Query):
   * Routes a driver question through Sarvam Chat LLM + modular OBD tools and speaks the answer.
   */
  public async handleDriverTextQuery(queryText: string): Promise<void> {
    this.isProcessing = true;
    this.lastError = null;
    this.emitState();

    try {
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

      this.scheduler.enqueue(suggestion, true);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to answer driver query';
      this.emitState();
    } finally {
      this.isProcessing = false;
      this.emitState();
    }
  }

  /**
   * Handles a proactive geofence proximity event: displays the on-screen banner
   * and (if `proactiveGeoVoiceEnabled` + Sarvam API key are active) speaks a cached
   * Sarvam Bulbul voice nudge in the user's selected Indian language.
   */
  public async handleProximityAlert(
    event: ProximityAlertEvent,
    forceSpeak = false
  ): Promise<void> {
    // Always record & display the English recommendation immediately (zero API cost)
    this.activeProximityAlert = event;
    this.proximityAlertHistory = [event, ...this.proximityAlertHistory].slice(0, 25);
    this.emitState();

    // Only voice playback is gated by the Auto voice toggle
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

  /**
   * Speaks a map hotspot or route-segment insight via Sarvam Translate + Bulbul TTS
   * (uses local WAV cache when `cacheKey` is provided to avoid repeat cloud spend).
   */
  public async speakGeoInsight(textEn: string, cacheKey?: string): Promise<void> {
    this.isProcessing = true;
    this.lastError = null;
    this.emitState();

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

      if (cacheKey) {
        await this.tts.speakCached(cacheKey, ttsReq);
      } else {
        await this.tts.speak(ttsReq);
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to speak map insight';
    } finally {
      this.isProcessing = false;
      this.emitState();
    }
  }

  public stopSpeaking(): void {
    this.scheduler.clearQueue();
    this.tts.stop();
    this.emitState();
  }

  public resetSession(): void {
    this.recentReadings = [];
    this.localInsights = [];
    this.lastVoiceQuery = null;
    this.tracker.reset();
    this.scheduler.reset();
    this.tts.stop();
    this.lastError = null;
    if (this.config.enabled) {
      this.scheduler.startPeriodicTimer();
    }
    this.emitState();
  }

  public getSnapshot(): CoachStateSnapshot {
    const sched = this.scheduler.getState();
    const rules = this.monitor.getRules();
    const combined = [...sched.recentAnnouncements, ...this.localInsights]
      .sort((a, b) => b.enqueuedAtMs - a.enqueuedAtMs)
      .slice(0, 15);

    return {
      enabled: this.config.enabled,
      proactiveGeoVoiceEnabled: this.config.proactiveGeoVoiceEnabled,
      isSpeaking: sched.isSpeaking,
      isProcessing: this.isProcessing,
      isListening: this.isListening,
      queueLength: sched.queueLength,
      tripSummary: this.tracker.getSummary(rules),
      sqlStatus: this.sqlStatus,
      monitorRules: rules,
      recentAnnouncements: combined,
      lastVoiceQuery: this.lastVoiceQuery,
      activeProximityAlert: this.activeProximityAlert,
      proximityAlertHistory: [...this.proximityAlertHistory],
      lastError: this.lastError,
      lastSpokenAtMs: sched.lastSpokenAtMs,
    };
  }

  private async enqueueMonitorAlert(alert: MonitorAlert, bypassCooldown: boolean): Promise<void> {
    this.isProcessing = true;
    this.lastError = null;
    this.emitState();

    try {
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

      this.scheduler.enqueue(suggestion, bypassCooldown);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to generate coaching suggestion';
    } finally {
      this.isProcessing = false;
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
