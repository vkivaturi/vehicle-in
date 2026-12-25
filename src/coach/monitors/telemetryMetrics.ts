import { ObdReadingDump } from '../../types/obd';
import { InstantTelemetry, MonitorRuleConfig, TripTelemetrySummary } from '../types';

// Stoichiometric petrol constants for MAF -> fuel burn estimation
const PETROL_AIR_FUEL_RATIO = 14.7;
const PETROL_DENSITY_G_PER_L = 745;
const DEFAULT_WINDOW_SEC = 300; // 5 minutes

export interface WindowSample {
  instant: InstantTelemetry;
  deltaSec: number;
  fuelPriceInrPerLiter: number;
}

function readNumericPid(dump: ObdReadingDump, pid: string): number | null {
  const entry = dump.pids[pid];
  if (!entry || entry.value === null || entry.value === undefined) {
    return null;
  }
  if (typeof entry.value === 'number' && Number.isFinite(entry.value)) {
    return entry.value;
  }
  const parsed = Number(entry.value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Extracts normalized numeric telemetry and computes instantaneous fuel efficiency
 * from a single OBD-II reading dump.
 */
export function extractInstantTelemetry(
  dump: ObdReadingDump,
  fuelPriceInrPerLiter = 102
): InstantTelemetry {
  const rpm = readNumericPid(dump, '0C');
  const speedKmh = readNumericPid(dump, '0D');
  const engineLoadPct = readNumericPid(dump, '04');
  const throttlePct = readNumericPid(dump, '11');
  const coolantTempC = readNumericPid(dump, '05');
  const mafGramsPerSec = readNumericPid(dump, '10');
  const stftPct = readNumericPid(dump, '06');
  const ltftPct = readNumericPid(dump, '07');
  const fuelLevelPct = readNumericPid(dump, '2F');
  const controlVoltageV = readNumericPid(dump, '42');

  let fuelRateLph: number | null = null;
  if (mafGramsPerSec !== null && mafGramsPerSec > 0) {
    fuelRateLph =
      Math.round(((mafGramsPerSec * 3600) / (PETROL_AIR_FUEL_RATIO * PETROL_DENSITY_G_PER_L)) * 100) /
      100;
  }

  let instantKmpl: number | null = null;
  let costPerKmInr: number | null = null;
  if (fuelRateLph !== null && fuelRateLph > 0.05 && speedKmh !== null && speedKmh >= 3) {
    const rawKmpl = speedKmh / fuelRateLph;
    instantKmpl = Math.round(Math.min(45, Math.max(1, rawKmpl)) * 10) / 10;
    costPerKmInr = Math.round((fuelPriceInrPerLiter / instantKmpl) * 100) / 100;
  }

  return {
    epochMs: dump.epochMs,
    rpm,
    speedKmh,
    engineLoadPct,
    throttlePct,
    coolantTempC,
    mafGramsPerSec,
    stftPct,
    ltftPct,
    fuelLevelPct,
    controlVoltageV,
    activeDtcs: dump.activeDtcs ?? [],
    pendingDtcs: dump.pendingDtcs ?? [],
    fuelRateLph,
    instantKmpl,
    costPerKmInr,
  };
}

/**
 * Sliding-window telemetry tracker (default: past 5 minutes).
 * Automatically expires samples older than `windowSeconds` so every summary,
 * Eco Score, and scheduled audio insight reflects recent driving only.
 */
export class TripTelemetryTracker {
  private windowSeconds: number;
  private samples: WindowSample[] = [];

  constructor(windowSeconds = DEFAULT_WINDOW_SEC) {
    this.windowSeconds = windowSeconds;
  }

  public setWindowSeconds(windowSeconds: number): void {
    this.windowSeconds = Math.max(30, windowSeconds);
    this.pruneOldSamples(Date.now());
  }

  public reset(): void {
    this.samples = [];
  }

  public record(
    dump: ObdReadingDump,
    fuelPriceInrPerLiter = 102,
    rules?: MonitorRuleConfig[]
  ): {
    instant: InstantTelemetry;
    previous: InstantTelemetry | null;
    summary: TripTelemetrySummary;
  } {
    const previous = this.samples.length > 0 ? this.samples[this.samples.length - 1].instant : null;
    const instant = extractInstantTelemetry(dump, fuelPriceInrPerLiter);

    const deltaSec =
      previous !== null
        ? Math.min(120, Math.max(1, Math.round((instant.epochMs - previous.epochMs) / 1000)))
        : 5;

    this.samples.push({ instant, deltaSec, fuelPriceInrPerLiter });
    this.pruneOldSamples(instant.epochMs);

    return {
      instant,
      previous,
      summary: this.getSummary(rules, instant.epochMs),
    };
  }

  public getWindowSamples(nowMs = Date.now()): WindowSample[] {
    this.pruneOldSamples(nowMs);
    return [...this.samples];
  }

  public getSummary(rules?: MonitorRuleConfig[], nowMs = Date.now()): TripTelemetrySummary {
    this.pruneOldSamples(nowMs);

    const highRpmThreshold =
      rules?.find((r) => r.id === 'high_rpm_late_shift')?.threshold ?? 2600;
    const harshThrottleThreshold =
      rules?.find((r) => r.id === 'harsh_acceleration')?.threshold ?? 48;

    let speedSum = 0;
    let speedCount = 0;
    let maxSpeedKmh: number | null = null;
    let maxRpm: number | null = null;
    let maxThrottlePct: number | null = null;
    let maxCoolantTempC: number | null = null;
    let kmplSum = 0;
    let kmplCount = 0;
    let totalIdleSeconds = 0;
    let continuousIdleSeconds = 0;
    let harshAccelCount = 0;
    let highRpmEventCount = 0;
    let estimatedFuelWastedInr = 0;

    for (let i = 0; i < this.samples.length; i++) {
      const { instant, deltaSec, fuelPriceInrPerLiter } = this.samples[i];
      const prev = i > 0 ? this.samples[i - 1].instant : null;

      if (instant.speedKmh !== null) {
        speedSum += instant.speedKmh;
        speedCount += 1;
        maxSpeedKmh =
          maxSpeedKmh === null ? instant.speedKmh : Math.max(maxSpeedKmh, instant.speedKmh);
      }

      if (instant.rpm !== null) {
        maxRpm = maxRpm === null ? instant.rpm : Math.max(maxRpm, instant.rpm);
      }

      if (instant.throttlePct !== null) {
        maxThrottlePct =
          maxThrottlePct === null
            ? instant.throttlePct
            : Math.max(maxThrottlePct, instant.throttlePct);
      }

      if (instant.coolantTempC !== null) {
        maxCoolantTempC =
          maxCoolantTempC === null
            ? instant.coolantTempC
            : Math.max(maxCoolantTempC, instant.coolantTempC);
      }

      if (instant.instantKmpl !== null) {
        kmplSum += instant.instantKmpl;
        kmplCount += 1;
      }

      // Stationary idling (engine running, speed <= 2 km/h)
      const isIdling =
        instant.rpm !== null &&
        instant.rpm >= 400 &&
        instant.speedKmh !== null &&
        instant.speedKmh <= 2;

      if (isIdling) {
        totalIdleSeconds += deltaSec;
        continuousIdleSeconds += deltaSec;
        const idleLph = instant.fuelRateLph ?? 0.8;
        estimatedFuelWastedInr += (idleLph / 3600) * deltaSec * fuelPriceInrPerLiter;
      } else {
        continuousIdleSeconds = 0;
      }

      // Harsh acceleration
      const isHarshAccel =
        (instant.throttlePct !== null &&
          instant.throttlePct >= harshThrottleThreshold &&
          (instant.engineLoadPct === null || instant.engineLoadPct >= 55)) ||
        (prev?.rpm !== null &&
          prev?.rpm !== undefined &&
          instant.rpm !== null &&
          instant.rpm - prev.rpm >= 900 &&
          (instant.speedKmh ?? 0) > 5);

      if (isHarshAccel) {
        harshAccelCount += 1;
        estimatedFuelWastedInr += 2.5;
      }

      // High RPM in city speeds
      const isHighRpmCity =
        instant.rpm !== null &&
        instant.rpm >= highRpmThreshold &&
        instant.speedKmh !== null &&
        instant.speedKmh >= 15 &&
        instant.speedKmh <= 70;

      if (isHighRpmCity) {
        highRpmEventCount += 1;
        estimatedFuelWastedInr += 1.5;
      }
    }

    const avgSpeedKmh =
      speedCount > 0 ? Math.round((speedSum / speedCount) * 10) / 10 : null;
    const avgKmpl =
      kmplCount > 0 ? Math.round((kmplSum / kmplCount) * 10) / 10 : null;

    const idlePenalty = Math.min(30, Math.floor(totalIdleSeconds / 30) * 3);
    const harshPenalty = Math.min(35, harshAccelCount * 6);
    const rpmPenalty = Math.min(25, highRpmEventCount * 4);
    const ecoScore = Math.max(10, Math.min(100, 100 - idlePenalty - harshPenalty - rpmPenalty));

    const first = this.samples[0]?.instant ?? null;
    const latest = this.samples[this.samples.length - 1]?.instant ?? null;

    return {
      windowSeconds: this.windowSeconds,
      sampleCount: this.samples.length,
      startedAtMs: first?.epochMs ?? null,
      lastUpdatedAtMs: latest?.epochMs ?? null,
      avgSpeedKmh,
      maxSpeedKmh,
      maxRpm,
      maxThrottlePct,
      maxCoolantTempC,
      avgKmpl,
      totalIdleSeconds,
      continuousIdleSeconds,
      harshAccelCount,
      highRpmEventCount,
      estimatedFuelWastedInr: Math.round(estimatedFuelWastedInr * 10) / 10,
      ecoScore,
      latest,
    };
  }

  private pruneOldSamples(nowMs: number): void {
    const cutoffMs = nowMs - this.windowSeconds * 1000;
    while (this.samples.length > 0 && this.samples[0].instant.epochMs < cutoffMs) {
      this.samples.shift();
    }
  }
}
