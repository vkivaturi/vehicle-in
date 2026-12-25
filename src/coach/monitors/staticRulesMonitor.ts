import { InstantTelemetry, MonitorAlert, TripTelemetrySummary } from '../types';

export interface StaticMonitorThresholds {
  overheatCoolantC: number;
  harshThrottlePct: number;
  harshEngineLoadPct: number;
  rpmJumpDelta: number;
  highRpmCityThreshold: number;
  excessiveIdleSeconds: number;
  coldCoolantC: number;
  coldHighRpm: number;
  richLtftPct: number;
  richStftPct: number;
}

export const DEFAULT_MONITOR_THRESHOLDS: StaticMonitorThresholds = {
  overheatCoolantC: 105,
  harshThrottlePct: 48,
  harshEngineLoadPct: 60,
  rpmJumpDelta: 900,
  highRpmCityThreshold: 2600,
  excessiveIdleSeconds: 45,
  coldCoolantC: 65,
  coldHighRpm: 2500,
  richLtftPct: 10,
  richStftPct: 12,
};

function makeAlertId(ruleId: string, nowMs: number): string {
  return `${ruleId}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Monitoring Layer (Static Rules):
 * Evaluates live OBD-II telemetry + rolling trip metrics and emits prioritized
 * fuel-saving and safety alerts.
 */
export class StaticRulesMonitor {
  private thresholds: StaticMonitorThresholds;

  constructor(thresholds: Partial<StaticMonitorThresholds> = {}) {
    this.thresholds = { ...DEFAULT_MONITOR_THRESHOLDS, ...thresholds };
  }

  public evaluate(
    instant: InstantTelemetry,
    previous: InstantTelemetry | null,
    summary: TripTelemetrySummary
  ): MonitorAlert[] {
    const alerts: MonitorAlert[] = [];
    const now = instant.epochMs;

    // 1. Critical safety: Engine overheating
    if (instant.coolantTempC !== null && instant.coolantTempC >= this.thresholds.overheatCoolantC) {
      alerts.push({
        id: makeAlertId('engine_overheating', now),
        ruleId: 'engine_overheating',
        priority: 'critical',
        title: 'Engine Overheating Warning',
        message: `Engine coolant is at ${instant.coolantTempC} degrees Celsius. Please slow down safely and check coolant levels.`,
        timestampMs: now,
        metricsSnapshot: { coolantTempC: instant.coolantTempC, speedKmh: instant.speedKmh },
      });
    }

    // 2. High priority: Active OBD Diagnostic Trouble Codes
    if (instant.activeDtcs.length > 0) {
      const codes = instant.activeDtcs.slice(0, 2).join(', ');
      alerts.push({
        id: makeAlertId('active_dtc_detected', now),
        ruleId: 'active_dtc_detected',
        priority: 'high',
        title: 'Check Engine Fault Code',
        message: `Active fault code ${codes} detected. Resolving engine faults early can prevent extra fuel burn.`,
        timestampMs: now,
        metricsSnapshot: { activeDtcs: instant.activeDtcs },
      });
    }

    // 3. High priority: Harsh acceleration (major fuel waster)
    const rpmJump =
      previous?.rpm !== null && previous?.rpm !== undefined && instant.rpm !== null
        ? instant.rpm - previous.rpm
        : 0;
    const isHarshThrottleLoad =
      instant.throttlePct !== null &&
      instant.throttlePct >= this.thresholds.harshThrottlePct &&
      instant.engineLoadPct !== null &&
      instant.engineLoadPct >= this.thresholds.harshEngineLoadPct;
    const isRpmSpike = rpmJump >= this.thresholds.rpmJumpDelta && (instant.speedKmh ?? 0) > 5;

    if (isHarshThrottleLoad || isRpmSpike) {
      alerts.push({
        id: makeAlertId('harsh_acceleration', now),
        ruleId: 'harsh_acceleration',
        priority: 'high',
        title: 'Smooth Out Acceleration',
        message:
          'Hard acceleration detected. Ease gently on the accelerator to save up to 15 percent fuel in city driving.',
        estimatedImpactInr: 3,
        timestampMs: now,
        metricsSnapshot: {
          rpm: instant.rpm,
          throttlePct: instant.throttlePct,
          engineLoadPct: instant.engineLoadPct,
          speedKmh: instant.speedKmh,
        },
      });
    }

    // 4. Medium priority: High RPM / Late upshift in city speeds
    if (
      instant.rpm !== null &&
      instant.rpm >= this.thresholds.highRpmCityThreshold &&
      instant.speedKmh !== null &&
      instant.speedKmh >= 15 &&
      instant.speedKmh <= 70
    ) {
      alerts.push({
        id: makeAlertId('high_rpm_late_shift', now),
        ruleId: 'high_rpm_late_shift',
        priority: 'medium',
        title: 'Shift Up to Save Fuel',
        message: `Engine speed is ${Math.round(instant.rpm)} RPM at ${Math.round(instant.speedKmh)} kilometers per hour. Shift to a higher gear to improve mileage.`,
        estimatedImpactInr: 2,
        timestampMs: now,
        metricsSnapshot: { rpm: instant.rpm, speedKmh: instant.speedKmh },
      });
    }

    // 5. Medium priority: Excessive stationary idling
    if (summary.continuousIdleSeconds >= this.thresholds.excessiveIdleSeconds) {
      alerts.push({
        id: makeAlertId('excessive_idling', now),
        ruleId: 'excessive_idling',
        priority: 'medium',
        title: 'Excessive Idling Detected',
        message: `You have been idling for ${summary.continuousIdleSeconds} seconds. Switching off the engine at long signals saves fuel and money.`,
        estimatedImpactInr: 4,
        timestampMs: now,
        metricsSnapshot: { rpm: instant.rpm, speedKmh: instant.speedKmh },
      });
    }

    // 6. Medium priority: Revving a cold engine
    if (
      instant.coolantTempC !== null &&
      instant.coolantTempC < this.thresholds.coldCoolantC &&
      instant.rpm !== null &&
      instant.rpm >= this.thresholds.coldHighRpm
    ) {
      alerts.push({
        id: makeAlertId('cold_engine_revving', now),
        ruleId: 'cold_engine_revving',
        priority: 'medium',
        title: 'Engine Still Warming Up',
        message:
          'Your engine is still cold. Keep RPM under 2000 for the next couple of minutes to avoid extra fuel burn.',
        timestampMs: now,
        metricsSnapshot: { coolantTempC: instant.coolantTempC, rpm: instant.rpm },
      });
    }

    // 7. Low priority: Rich fuel trim maintenance insight
    if (
      (instant.ltftPct !== null && instant.ltftPct >= this.thresholds.richLtftPct) ||
      (instant.stftPct !== null && instant.stftPct >= this.thresholds.richStftPct)
    ) {
      alerts.push({
        id: makeAlertId('rich_fuel_trim', now),
        ruleId: 'rich_fuel_trim',
        priority: 'low',
        title: 'High Fuel Trim Detected',
        message:
          'Your engine is running richer than normal. Checking the air filter or oxygen sensor can recover lost mileage.',
        timestampMs: now,
        metricsSnapshot: { stftPct: instant.stftPct, ltftPct: instant.ltftPct },
      });
    }

    return alerts;
  }

  /**
   * Builds a concise periodic eco-driving update for the Scheduler to announce.
   */
  public buildPeriodicSummaryAlert(summary: TripTelemetrySummary): MonitorAlert | null {
    if (summary.sampleCount === 0) {
      return null;
    }

    const parts: string[] = [`Your current eco driving score is ${summary.ecoScore} out of 100.`];

    if (summary.avgKmpl !== null) {
      parts.push(`Average mileage is around ${summary.avgKmpl} kilometers per liter.`);
    }

    if (summary.estimatedFuelWastedInr >= 5) {
      parts.push(
        `Smooth acceleration and less idling could save about ${Math.round(summary.estimatedFuelWastedInr)} rupees on this drive.`
      );
    } else {
      parts.push('Great smooth driving so far. Keep maintaining steady speed to maximize fuel savings.');
    }

    const now = Date.now();
    return {
      id: makeAlertId('periodic_summary', now),
      ruleId: 'periodic_summary',
      priority: 'low',
      title: 'Periodic Eco-Driving Update',
      message: parts.join(' '),
      estimatedImpactInr: summary.estimatedFuelWastedInr,
      timestampMs: now,
      metricsSnapshot: summary.latest ?? {},
    };
  }
}
