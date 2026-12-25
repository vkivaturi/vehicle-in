import {
  CoachSuggestion,
  MonitorRuleId,
  PRIORITY_WEIGHT,
  ScheduledAnnouncement,
} from '../types';

export interface SchedulerConfig {
  minAnnouncementGapSec: number;
  perRuleCooldownSec: number;
  periodicSummarySec: number;
  maxQueueSize?: number;
}

export type SpeakHandler = (suggestion: CoachSuggestion) => Promise<void>;
export type PeriodicTickHandler = () => Promise<void>;

/**
 * Scheduler Layer:
 * Prevents driver alert fatigue by managing:
 * 1. Priority queue (critical > high > medium > low)
 * 2. Per-rule cooldowns (same rule won't spam every second)
 * 3. Global minimum spacing between spoken announcements (critical alerts bypass)
 * 4. Serialized playback so announcements never overlap
 * 5. Optional periodic eco-summary announcements on a timer
 */
export class AnnouncementScheduler {
  private config: SchedulerConfig;
  private queue: ScheduledAnnouncement[] = [];
  private history: ScheduledAnnouncement[] = [];
  private ruleLastFiredAt = new Map<MonitorRuleId, number>();
  private lastSpokenAtMs: number | null = null;
  private isSpeaking = false;

  private dispatchTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;

  private speakHandler: SpeakHandler | null = null;
  private periodicHandler: PeriodicTickHandler | null = null;
  private onChange: (() => void) | null = null;

  constructor(config: SchedulerConfig) {
    this.config = { maxQueueSize: 5, ...config };
  }

  public setHandlers(handlers: {
    onSpeak: SpeakHandler;
    onPeriodicTick?: PeriodicTickHandler;
    onChange?: () => void;
  }): void {
    this.speakHandler = handlers.onSpeak;
    this.periodicHandler = handlers.onPeriodicTick ?? null;
    this.onChange = handlers.onChange ?? null;
  }

  public updateConfig(next: Partial<SchedulerConfig>): void {
    const prevPeriodic = this.config.periodicSummarySec;
    this.config = { ...this.config, ...next };
    if (this.periodicTimer && prevPeriodic !== this.config.periodicSummarySec) {
      this.stopPeriodicTimer();
      this.startPeriodicTimer();
    }
  }

  public startPeriodicTimer(): void {
    this.stopPeriodicTimer();
    if (this.config.periodicSummarySec <= 0 || !this.periodicHandler) {
      return;
    }
    this.periodicTimer = setInterval(() => {
      if (this.periodicHandler) {
        this.periodicHandler().catch((err) => {
          console.warn('Periodic coach summary failed:', err);
        });
      }
    }, this.config.periodicSummarySec * 1000);
  }

  public stopPeriodicTimer(): void {
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }

  /**
   * Checks if a monitor rule is currently allowed to fire (cooldown respected).
   */
  public canFireRule(ruleId: MonitorRuleId, isCritical = false, nowMs = Date.now()): boolean {
    if (isCritical) {
      return true;
    }
    const lastFired = this.ruleLastFiredAt.get(ruleId);
    if (lastFired === undefined) {
      return true;
    }
    return nowMs - lastFired >= this.config.perRuleCooldownSec * 1000;
  }

  /**
   * Enqueues a suggestion respecting per-rule cooldowns and priority ordering.
   * Returns true if accepted into the queue, false if suppressed by cooldown.
   */
  public enqueue(suggestion: CoachSuggestion, bypassCooldown = false): boolean {
    const now = Date.now();
    const isCritical = suggestion.priority === 'critical';

    if (!bypassCooldown && suggestion.ruleId && !this.canFireRule(suggestion.ruleId, isCritical, now)) {
      return false;
    }

    if (suggestion.ruleId) {
      this.ruleLastFiredAt.set(suggestion.ruleId, now);
    }

    const item: ScheduledAnnouncement = {
      suggestion,
      enqueuedAtMs: now,
      status: 'queued',
    };

    this.queue.push(item);
    // Keep highest priority first, then earliest enqueued
    this.queue.sort((a, b) => {
      const diff = PRIORITY_WEIGHT[b.suggestion.priority] - PRIORITY_WEIGHT[a.suggestion.priority];
      return diff !== 0 ? diff : a.enqueuedAtMs - b.enqueuedAtMs;
    });

    const maxSize = this.config.maxQueueSize ?? 5;
    if (this.queue.length > maxSize) {
      this.queue = this.queue.slice(0, maxSize);
    }

    this.onChange?.();
    this.scheduleNextDispatch();
    return true;
  }

  private scheduleNextDispatch(): void {
    if (this.isSpeaking || this.queue.length === 0) {
      return;
    }

    if (this.dispatchTimer) {
      clearTimeout(this.dispatchTimer);
      this.dispatchTimer = null;
    }

    const nextItem = this.queue[0];
    const isCritical = nextItem.suggestion.priority === 'critical';
    const minGapMs = this.config.minAnnouncementGapSec * 1000;
    const elapsedMs = this.lastSpokenAtMs !== null ? Date.now() - this.lastSpokenAtMs : minGapMs;
    const waitMs = isCritical ? 0 : Math.max(0, minGapMs - elapsedMs);

    if (waitMs === 0) {
      this.dispatchNext().catch(() => {});
    } else {
      this.dispatchTimer = setTimeout(() => {
        this.dispatchTimer = null;
        this.dispatchNext().catch(() => {});
      }, waitMs);
    }
  }

  private async dispatchNext(): Promise<void> {
    if (this.isSpeaking || this.queue.length === 0 || !this.speakHandler) {
      return;
    }

    const item = this.queue.shift();
    if (!item) return;

    this.isSpeaking = true;
    item.status = 'speaking';
    this.history = [item, ...this.history].slice(0, 15);
    this.onChange?.();

    try {
      await this.speakHandler(item.suggestion);
      item.status = 'spoken';
      item.spokenAtMs = Date.now();
      this.lastSpokenAtMs = item.spokenAtMs;
    } catch (err) {
      item.status = 'failed';
      item.error = err instanceof Error ? err.message : 'Announcement playback failed';
    } finally {
      this.isSpeaking = false;
      this.onChange?.();
      this.scheduleNextDispatch();
    }
  }

  public getState(): {
    isSpeaking: boolean;
    queueLength: number;
    lastSpokenAtMs: number | null;
    recentAnnouncements: ScheduledAnnouncement[];
  } {
    return {
      isSpeaking: this.isSpeaking,
      queueLength: this.queue.length,
      lastSpokenAtMs: this.lastSpokenAtMs,
      recentAnnouncements: [...this.history],
    };
  }

  public clearQueue(): void {
    this.queue = [];
    if (this.dispatchTimer) {
      clearTimeout(this.dispatchTimer);
      this.dispatchTimer = null;
    }
    this.onChange?.();
  }

  public reset(): void {
    this.clearQueue();
    this.stopPeriodicTimer();
    this.ruleLastFiredAt.clear();
    this.history = [];
    this.lastSpokenAtMs = null;
    this.onChange?.();
  }
}
