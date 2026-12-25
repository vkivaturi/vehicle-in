import { ObdReadingDump } from '../../types/obd';
import { InstantTelemetry, TripTelemetrySummary } from '../types';

// Stoichiometric petrol constants for MAF -> fuel burn estimation
const PETROL_AIR_FUEL_RATIO = 14.7;
const PETROL_DENSITY_G_PER_L = 745;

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
    // Fuel (L/hr) = (MAF g/s * 3600) / (AFR * density g/L)
    fuelRateLph =
      Math.round(((mafGramsPerSec * 3600) / (PETROL_AIR_FUEL_RATIO * PETROL_DENSITY_G_PER_L)) * 100) /
      100;
  }

  let instantKmpl: number | null = null;
  let costPerKmInr: number | null = null;
  if (fuelRateLph !== null && fuelRateLph > 0.05 && speedKmh !== null && speedKmh >= 3) {
    const rawKmpl = speedKmh / fuelRateLph;
    // Clamp unrealistic spikes during coasting/fuel-cut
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
 * Stateful rolling accumulator that maintains live trip fuel-efficiency metrics
 * and eco-driving score on-device.
 */
export class TripTelemetryTracker {
  private sampleCount = 0;
  private startedAtMs: number | null = null;
  private lastUpdatedAtMs: number | null = null;
  private speedSum = 0;
  private speedCount = 0;
  private maxSpeedKmh: number | null = null;
  private maxRpm: number | null = null;
  private kmplSum = 0;
  private kmplCount = 0;
  private totalIdleSeconds = 0;
  private continuousIdleSeconds = 0;
  private harshAccelCount = 0;
  private highRpmEventCount = 0;
  private estimatedFuelWastedInr = 0;
  private latest: InstantTelemetry | null = null;

  public reset(): void {
    this.sampleCount = 0;
    this.startedAtMs = null;
    this.lastUpdatedAtMs = null;
    this.speedSum = 0;
    this.speedCount = 0;
    this.maxSpeedKmh = null;
    this.maxRpm = null;
    this.kmplSum = 0;
    this.kmplCount = 0;
    this.totalIdleSeconds = 0;
    this.continuousIdleSeconds = 0;
    this.harshAccelCount = 0;
    this.highRpmEventCount = 0;
    this.estimatedFuelWastedInr = 0;
    this.latest = null;
  }

  public record(
    dump: ObdReadingDump,
    fuelPriceInrPerLiter = 102
  ): {
    instant: InstantTelemetry;
    previous: InstantTelemetry | null;
    summary: TripTelemetrySummary;
  } {
    const previous = this.latest;
    const instant = extractInstantTelemetry(dump, fuelPriceInrPerLiter);

    const deltaSec =
      this.lastUpdatedAtMs !== null
        ? Math.min(120, Math.max(1, Math.round((instant.epochMs - this.lastUpdatedAtMs) / 1000)))
        : 0;

    if (this.startedAtMs === null) {
      this.startedAtMs = instant.epochMs;
    }
    this.lastUpdatedAtMs = instant.epochMs;
    this.sampleCount += 1;

    if (instant.speedKmh !== null) {
      this.speedSum += instant.speedKmh;
      this.speedCount += 1;
      this.maxSpeedKmh =
        this.maxSpeedKmh === null ? instant.speedKmh : Math.max(this.maxSpeedKmh, instant.speedKmh);
    }

    if (instant.rpm !== null) {
      this.maxRpm = this.maxRpm === null ? instant.rpm : Math.max(this.maxRpm, instant.rpm);
    }

    if (instant.instantKmpl !== null) {
      this.kmplSum += instant.instantKmpl;
      this.kmplCount += 1;
    }

    // Track stationary idling (engine running, speed <= 2 km/h)
    const isIdling =
      instant.rpm !== null &&
      instant.rpm >= 400 &&
      instant.speedKmh !== null &&
      instant.speedKmh <= 2;

    if (isIdling) {
      const inc = deltaSec > 0 ? deltaSec : 5;
      this.totalIdleSeconds += inc;
      this.continuousIdleSeconds += inc;
      // Estimate fuel wasted while idling (~0.8 L/hr baseline if MAF unavailable)
      const idleLph = instant.fuelRateLph ?? 0.8;
      this.estimatedFuelWastedInr += (idleLph / 3600) * inc * fuelPriceInrPerLiter;
    } else {
      this.continuousIdleSeconds = 0;
    }

    // Track harsh acceleration & high-RPM events
    const isHarshAccel =
      (instant.throttlePct !== null &&
        instant.throttlePct >= 55 &&
        instant.engineLoadPct !== null &&
        instant.engineLoadPct >= 75) ||
      (previous?.rpm !== null &&
        previous?.rpm !== undefined &&
        instant.rpm !== null &&
        instant.rpm - previous.rpm >= 950 &&
        (instant.speedKmh ?? 0) > 5);

    if (isHarshAccel) {
      this.harshAccelCount += 1;
      this.estimatedFuelWastedInr += 2.5;
    }

    const isHighRpmCity =
      instant.rpm !== null &&
      instant.rpm >= 2800 &&
      instant.speedKmh !== null &&
      instant.speedKmh >= 15 &&
      instant.speedKmh <= 70;

    if (isHighRpmCity) {
      this.highRpmEventCount += 1;
      this.estimatedFuelWastedInr += 1.5;
    }

    this.latest = instant;
    return {
      instant,
      previous,
      summary: this.getSummary(),
    };
  }

  public getSummary(): TripTelemetrySummary {
    const avgSpeedKmh =
      this.speedCount > 0 ? Math.round((this.speedSum / this.speedCount) * 10) / 10 : null;
    const avgKmpl =
      this.kmplCount > 0 ? Math.round((this.kmplSum / this.kmplCount) * 10) / 10 : null;

    // Eco score starts at 100 and deducts penalties for harsh accel, high RPM, and idling
    const idlePenalty = Math.min(30, Math.floor(this.totalIdleSeconds / 30) * 3);
    const harshPenalty = Math.min(35, this.harshAccelCount * 6);
    const rpmPenalty = Math.min(25, this.highRpmEventCount * 4);
    const ecoScore = Math.max(10, Math.min(100, 100 - idlePenalty - harshPenalty - rpmPenalty));

    return {
      sampleCount: this.sampleCount,
      startedAtMs: this.startedAtMs,
      lastUpdatedAtMs: this.lastUpdatedAtMs,
      avgSpeedKmh,
      maxSpeedKmh: this.maxSpeedKmh,
      maxRpm: this.maxRpm,
      avgKmpl,
      totalIdleSeconds: this.totalIdleSeconds,
      continuousIdleSeconds: this.continuousIdleSeconds,
      harshAccelCount: this.harshAccelCount,
      highRpmEventCount: this.highRpmEventCount,
      estimatedFuelWastedInr: Math.round(this.estimatedFuelWastedInr * 10) / 10,
      ecoScore,
      latest: this.latest,
    };
  }
}
