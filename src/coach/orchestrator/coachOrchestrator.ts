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
  DEFAULT_COACH_CONFIG,
  MonitorAlert,
} from '../types';

export type CoachStateListener = (snapshot: CoachStateSnapshot) => void;

/**
 * Orchestrator Layer:
 * Connects all 6 layers of the Voice Eco-Driving Coach & Diagnostic Assistant:
 *
 *   [Feature 1 — Proactive Fuel-Saving Coach (Active)]
 *   ObdReadingDump
 *     -> TripTelemetryTracker + StaticRulesMonitor (Monitoring)
 *     -> HybridReasoningEngine (Static Rules + Sarvam Translate / OpenAI LLM)
 *     -> AnnouncementScheduler (Priority Queue + Cooldowns + Periodic Timer)
 *     -> SarvamTtsService (Bulbul TTS + expo-audio playback)
 *
 *   [Feature 2 — Driver Voice Q&A (Skeleton)]
 *   Driver Audio / Text Query
 *     -> SarvamSttService (Saaras STT)
 *     -> HybridReasoningEngine.answerDriverQuery (OpenAI LLM + OBD Summary)
 *     -> AnnouncementScheduler (High Priority)
 *     -> SarvamTtsService (Bulbul TTS)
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
  private isProcessing = false;
  private lastError: string | null = null;
  private listeners = new Set<CoachStateListener>();

  constructor(initialConfig: Partial<CoachConfig> = {}) {
    this.config = { ...DEFAULT_COACH_CONFIG, ...initialConfig };
    this.tracker = new TripTelemetryTracker();
    this.monitor = new StaticRulesMonitor();
    this.reasoning = new HybridReasoningEngine({
      openAiApiKey: this.config.openAiApiKey,
      sarvamApiKey: this.config.sarvamApiKey,
      translateWithSarvam: this.config.translateAlertsWithSarvam,
    });
    this.tts = new SarvamTtsService(this.config.sarvamApiKey);
    this.stt = new SarvamSttService(this.config.sarvamApiKey);
    this.scheduler = new AnnouncementScheduler({
      minAnnouncementGapSec: this.config.minAnnouncementGapSec,
      perRuleCooldownSec: this.config.perRuleCooldownSec,
      periodicSummarySec: this.config.periodicSummarySec,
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
      onPeriodicTick: async () => {
        if (!this.config.enabled) return;
        await this.announcePeriodicSummary();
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

    this.tts.updateConfig({ apiKey: this.config.sarvamApiKey });
    this.stt.updateApiKey(this.config.sarvamApiKey);
    if (this.reasoning instanceof HybridReasoningEngine) {
      this.reasoning.updateOptions({
        openAiApiKey: this.config.openAiApiKey,
        sarvamApiKey: this.config.sarvamApiKey,
        translateWithSarvam: this.config.translateAlertsWithSarvam,
      });
    }
    this.scheduler.updateConfig({
      minAnnouncementGapSec: this.config.minAnnouncementGapSec,
      perRuleCooldownSec: this.config.perRuleCooldownSec,
      periodicSummarySec: this.config.periodicSummarySec,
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

  public setBackgroundAudioEnabled(enabled: boolean): void {
    this.tts.updateConfig({ backgroundAudioEnabled: enabled });
  }

  /**
   * Feature 1 Entrypoint: Called whenever a new OBD-II reading dump is captured.
   * Always updates local trip fuel metrics; only announces via Sarvam TTS when enabled.
   */
  public async processObdReading(dump: ObdReadingDump): Promise<void> {
    this.recentReadings = [dump, ...this.recentReadings].slice(0, 30);
    const { instant, previous, summary } = this.tracker.record(
      dump,
      this.config.fuelPriceInrPerLiter
    );

    this.emitState();

    if (!this.config.enabled) {
      return;
    }

    const alerts = this.monitor.evaluate(instant, previous, summary);
    if (alerts.length === 0) {
      return;
    }

    // Pick the highest-priority eligible alert for this reading cycle
    const eligible = alerts.find((a) =>
      this.scheduler.canFireRule(a.ruleId, a.priority === 'critical')
    );
    if (!eligible) {
      return;
    }

    await this.enqueueMonitorAlert(eligible, false);
  }

  /**
   * Manually trigger a spoken eco-driving summary right now (useful for testing or on-demand check-in).
   */
  public async announcePeriodicSummary(bypassCooldown = false): Promise<void> {
    const summary = this.tracker.getSummary();
    const alert = this.monitor.buildPeriodicSummaryAlert(summary);
    if (!alert) {
      return;
    }
    await this.enqueueMonitorAlert(alert, bypassCooldown);
  }

  /**
   * Direct TTS test helper so the user can verify their Sarvam API key, language,
   * and speaker immediately without waiting for a driving rule to trigger.
   */
  public async speakTestAnnouncement(customText?: string): Promise<void> {
    const testText =
      customText?.trim() ||
      'Sarvam Voice Coach is active. Smooth acceleration and less idling will help you save fuel on this drive.';

    const fakeAlert: MonitorAlert = {
      id: `test-${Date.now()}`,
      ruleId: 'eco_driving_positive',
      priority: 'high',
      title: 'Voice Coach Test',
      message: testText,
      timestampMs: Date.now(),
      metricsSnapshot: {},
    };

    await this.enqueueMonitorAlert(fakeAlert, true);
  }

  /**
   * Feature 2 Skeleton Entrypoint (Voice Query):
   * Transcribes driver audio via Sarvam STT -> answers via Reasoning -> speaks via Sarvam TTS.
   */
  public async handleDriverVoiceQuery(audioFileUri: string): Promise<void> {
    this.isProcessing = true;
    this.lastError = null;
    this.emitState();

    try {
      const sttResult = await this.stt.transcribe({
        audioFileUri,
        languageCode: this.config.languageCode,
        mode: 'codemix',
      });
      if (!sttResult.transcript) {
        throw new Error('Could not understand voice query. Please try again.');
      }
      await this.handleDriverTextQuery(sttResult.transcript);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Voice query failed';
      this.emitState();
    } finally {
      this.isProcessing = false;
      this.emitState();
    }
  }

  /**
   * Feature 2 Skeleton Entrypoint (Text Query):
   * Routes a driver question through the Reasoning Layer and speaks the answer via Sarvam TTS.
   */
  public async handleDriverTextQuery(queryText: string): Promise<void> {
    this.isProcessing = true;
    this.lastError = null;
    this.emitState();

    try {
      const reasoningResult = await this.reasoning.answerDriverQuery({
        queryText,
        summary: this.tracker.getSummary(),
        recentReadings: this.recentReadings,
        languageCode: this.config.languageCode,
      });

      const suggestion: CoachSuggestion = {
        id: `query-${Date.now()}`,
        source: 'driver_query',
        priority: 'high',
        title: `Answer: ${queryText.slice(0, 36)}`,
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

  public stopSpeaking(): void {
    this.scheduler.clearQueue();
    this.tts.stop();
    this.emitState();
  }

  public resetSession(): void {
    this.recentReadings = [];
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
    return {
      enabled: this.config.enabled,
      isSpeaking: sched.isSpeaking,
      isProcessing: this.isProcessing,
      queueLength: sched.queueLength,
      tripSummary: this.tracker.getSummary(),
      recentAnnouncements: sched.recentAnnouncements,
      lastError: this.lastError,
      lastSpokenAtMs: sched.lastSpokenAtMs,
    };
  }

  private async enqueueMonitorAlert(alert: MonitorAlert, bypassCooldown: boolean): Promise<void> {
    this.isProcessing = true;
    this.lastError = null;
    this.emitState();

    try {
      const result = await this.reasoning.generateDrivingSuggestion({
        alert,
        summary: this.tracker.getSummary(),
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
