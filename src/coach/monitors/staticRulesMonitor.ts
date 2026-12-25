import {
  ConfigurableRuleId,
  DEFAULT_MONITOR_RULES,
  InstantTelemetry,
  MonitorAlert,
  MonitorRuleConfig,
  TripTelemetrySummary,
} from '../types';
import { WindowSample } from './telemetryMetrics';

function makeAlertId(ruleId: string, nowMs: number): string {
  return `${ruleId}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Monitoring Layer (Configurable Static Rules over a 5-minute sliding window):
 * Evaluates user-configurable rules against the past 5 minutes of OBD-II readings
 * and emits prioritized, actionable fuel-saving and safety insights.
 */
export class StaticRulesMonitor {
  private rules: MonitorRuleConfig[];

  constructor(initialRules: MonitorRuleConfig[] = DEFAULT_MONITOR_RULES) {
    this.rules = initialRules.map((r) => ({ ...r }));
  }

  public getRules(): MonitorRuleConfig[] {
    return this.rules.map((r) => ({ ...r }));
  }

  public updateRule(
    id: ConfigurableRuleId,
    patch: Partial<Pick<MonitorRuleConfig, 'enabled' | 'threshold'>>
  ): MonitorRuleConfig[] {
    this.rules = this.rules.map((rule) => {
      if (rule.id !== id) return rule;
      const nextThreshold =
        patch.threshold !== undefined
          ? Math.max(rule.min, Math.min(rule.max, patch.threshold))
          : rule.threshold;
      return {
        ...rule,
        enabled: patch.enabled !== undefined ? patch.enabled : rule.enabled,
        threshold: nextThreshold,
      };
    });
    return this.getRules();
  }

  public resetRules(): MonitorRuleConfig[] {
    this.rules = DEFAULT_MONITOR_RULES.map((r) => ({ ...r }));
    return this.getRules();
  }

  private getRule(id: ConfigurableRuleId): MonitorRuleConfig | undefined {
    return this.rules.find((r) => r.id === id);
  }

  /**
   * Immediate safety check run on every reading (only for critical overheating).
   */
  public evaluateCriticalImmediate(instant: InstantTelemetry): MonitorAlert | null {
    const overheatRule = this.getRule('engine_overheating');
    if (
      overheatRule?.enabled &&
      instant.coolantTempC !== null &&
      instant.coolantTempC >= overheatRule.threshold
    ) {
      return {
        id: makeAlertId('engine_overheating', instant.epochMs),
        ruleId: 'engine_overheating',
        priority: 'critical',
        title: 'Engine Overheating Warning',
        message: `Engine coolant reached ${Math.round(instant.coolantTempC)} degrees Celsius. Please slow down safely and check coolant levels.`,
        timestampMs: instant.epochMs,
        metricsSnapshot: { coolantTempC: instant.coolantTempC, speedKmh: instant.speedKmh },
      };
    }
    return null;
  }

  /**
   * Scheduled 5-minute window evaluation:
   * Inspects all readings collected over the past 5 minutes against enabled rules
   * and returns prioritized insights (highest priority first).
   */
  public evaluateWindow(
    summary: TripTelemetrySummary,
    samples: WindowSample[]
  ): MonitorAlert[] {
    if (samples.length === 0 || !summary.latest) {
      return [];
    }

    const alerts: MonitorAlert[] = [];
    const now = Date.now();
    const latest = summary.latest;
    const windowMins = Math.max(1, Math.round(summary.windowSeconds / 60));

    // 1. Critical: Engine Overheating in past 5 min
    const overheatRule = this.getRule('engine_overheating');
    if (
      overheatRule?.enabled &&
      summary.maxCoolantTempC !== null &&
      summary.maxCoolantTempC >= overheatRule.threshold
    ) {
      alerts.push({
        id: makeAlertId('engine_overheating', now),
        ruleId: 'engine_overheating',
        priority: 'critical',
        title: 'Engine Overheating Warning',
        message: `Coolant temperature hit ${Math.round(summary.maxCoolantTempC)} degrees Celsius in the past ${windowMins} minutes. Please slow down safely and check your cooling system.`,
        timestampMs: now,
        metricsSnapshot: { coolantTempC: summary.maxCoolantTempC },
      });
    }

    // 2. High: Active OBD Fault Codes
    if (latest.activeDtcs.length > 0) {
      const codes = latest.activeDtcs.slice(0, 2).join(', ');
      alerts.push({
        id: makeAlertId('active_dtc_detected', now),
        ruleId: 'active_dtc_detected',
        priority: 'high',
        title: 'Check Engine Fault Code',
        message: `Active fault code ${codes} is present. Fixing engine faults early prevents extra fuel burn.`,
        timestampMs: now,
        metricsSnapshot: { activeDtcs: latest.activeDtcs },
      });
    }

    // 3. High: Harsh Acceleration events in past 5 min
    const harshRule = this.getRule('harsh_acceleration');
    if (harshRule?.enabled && summary.harshAccelCount > 0) {
      const times = summary.harshAccelCount === 1 ? 'once' : `${summary.harshAccelCount} times`;
      alerts.push({
        id: makeAlertId('harsh_acceleration', now),
        ruleId: 'harsh_acceleration',
        priority: 'high',
        title: 'Smooth Out Acceleration',
        message: `In the past ${windowMins} minutes, hard acceleration was detected ${times}. Easing gently on the pedal can save up to 15 percent fuel.`,
        estimatedImpactInr: Math.round(summary.harshAccelCount * 2.5),
        timestampMs: now,
        metricsSnapshot: { throttlePct: summary.maxThrottlePct, rpm: summary.maxRpm },
      });
    }

    // 4. Medium: High RPM / Late Upshift in past 5 min
    const rpmRule = this.getRule('high_rpm_late_shift');
    if (rpmRule?.enabled && summary.highRpmEventCount > 0 && summary.maxRpm !== null) {
      alerts.push({
        id: makeAlertId('high_rpm_late_shift', now),
        ruleId: 'high_rpm_late_shift',
        priority: 'medium',
        title: 'Shift Up to Save Fuel',
        message: `Engine speed peaked at ${Math.round(summary.maxRpm)} RPM in the past ${windowMins} minutes. Shifting up earlier keeps RPM below ${rpmRule.threshold} and improves mileage.`,
        estimatedImpactInr: Math.round(summary.highRpmEventCount * 1.5),
        timestampMs: now,
        metricsSnapshot: { rpm: summary.maxRpm, speedKmh: summary.avgSpeedKmh },
      });
    }

    // 5. Medium: Excessive Idling in past 5 min
    const idleRule = this.getRule('excessive_idling');
    if (idleRule?.enabled && summary.totalIdleSeconds >= idleRule.threshold) {
      alerts.push({
        id: makeAlertId('excessive_idling', now),
        ruleId: 'excessive_idling',
        priority: 'medium',
        title: 'Excessive Idling Detected',
        message: `You idled for ${summary.totalIdleSeconds} seconds in the past ${windowMins} minutes. Switching off the engine at long signals saves fuel and money.`,
        estimatedImpactInr: Math.round(summary.estimatedFuelWastedInr),
        timestampMs: now,
        metricsSnapshot: { speedKmh: latest.speedKmh, rpm: latest.rpm },
      });
    }

    // 6. Low: Rich Fuel Trim in past 5 min
    const trimRule = this.getRule('rich_fuel_trim');
    if (trimRule?.enabled) {
      const maxTrim = samples.reduce<number | null>((acc, s) => {
        const ltft = s.instant.ltftPct;
        const stft = s.instant.stftPct;
        const candidate = Math.max(ltft ?? -999, stft ?? -999);
        if (candidate <= -999) return acc;
        return acc === null ? candidate : Math.max(acc, candidate);
      }, null);

      if (maxTrim !== null && maxTrim >= trimRule.threshold) {
        alerts.push({
          id: makeAlertId('rich_fuel_trim', now),
          ruleId: 'rich_fuel_trim',
          priority: 'low',
          title: 'High Fuel Trim Detected',
          message: `Fuel trim reached ${Math.round(maxTrim)} percent in the past ${windowMins} minutes. Checking the air filter or oxygen sensor can recover lost mileage.`,
          timestampMs: now,
          metricsSnapshot: { ltftPct: latest.ltftPct, stftPct: latest.stftPct },
        });
      }
    }

    return alerts;
  }

  /**
   * Builds a concise 5-minute eco-driving summary when driving was smooth
   * or when requested explicitly.
   */
  public buildPeriodicSummaryAlert(summary: TripTelemetrySummary): MonitorAlert | null {
    if (summary.sampleCount === 0) {
      return null;
    }

    const windowMins = Math.max(1, Math.round(summary.windowSeconds / 60));
    const parts: string[] = [
      `Over the past ${windowMins} minutes, your eco driving score is ${summary.ecoScore} out of 100.`,
    ];

    if (summary.avgKmpl !== null) {
      parts.push(`Average mileage is ${summary.avgKmpl} kilometers per liter.`);
    }

    if (summary.estimatedFuelWastedInr >= 5) {
      parts.push(
        `Smoother acceleration and less idling could save around ${Math.round(summary.estimatedFuelWastedInr)} rupees.`
      );
    } else {
      parts.push('Great smooth driving. Keep a steady pace to maximize fuel savings.');
    }

    const now = Date.now();
    return {
      id: makeAlertId('periodic_summary', now),
      ruleId: 'periodic_summary',
      priority: 'low',
      title: `Last ${windowMins} min Eco Update`,
      message: parts.join(' '),
      estimatedImpactInr: summary.estimatedFuelWastedInr,
      timestampMs: now,
      metricsSnapshot: summary.latest ?? {},
    };
  }
}
