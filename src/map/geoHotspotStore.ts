import * as SQLite from 'expo-sqlite';
import { debugLogger } from '../debug/debugLogger';

const DB_NAME = 'vehicle_obd.db';
const CLUSTER_RADIUS_METERS = 150;
const DEFAULT_GEOFENCE_RADIUS_METERS = 200;
const DEFAULT_GEOFENCE_COOLDOWN_MS = 10 * 60 * 1000; // 10 min per hotspot

export type GeoHotspotKind = 'alert' | 'idling_zone';

export interface GeoHotspot {
  id: string;
  ruleId: string;
  kind: GeoHotspotKind;
  title: string;
  message: string;
  latitude: number;
  longitude: number;
  estimatedWasteInr: number;
  totalIdleSec: number;
  hitCount: number;
  createdAtMs: number;
  lastTriggeredMs: number;
}

export interface RoutePoint {
  epochMs: number;
  latitude: number;
  longitude: number;
  speedKmh: number | null;
  rpm: number | null;
  mafGs: number | null;
  throttlePct: number | null;
  kmpl: number | null;
}

export interface ProximityAlertEvent {
  hotspot: GeoHotspot;
  distanceMeters: number;
  spokenMessage: string;
  triggeredAtMs: number;
}

type HotspotListener = (hotspots: GeoHotspot[]) => void;

/**
 * Haversine distance in meters between two WGS-84 coordinates.
 */
export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

interface GeoAlertRow {
  id: string;
  rule_id: string;
  kind: string;
  title: string;
  message: string;
  latitude: number;
  longitude: number;
  estimated_waste_inr: number;
  total_idle_sec: number;
  hit_count: number;
  created_at_ms: number;
  last_triggered_ms: number;
}

function rowToHotspot(r: GeoAlertRow): GeoHotspot {
  return {
    id: r.id,
    ruleId: r.rule_id,
    kind: r.kind === 'idling_zone' ? 'idling_zone' : 'alert',
    title: r.title,
    message: r.message,
    latitude: r.latitude,
    longitude: r.longitude,
    estimatedWasteInr: Math.round(r.estimated_waste_inr * 10) / 10,
    totalIdleSec: r.total_idle_sec,
    hitCount: r.hit_count,
    createdAtMs: r.created_at_ms,
    lastTriggeredMs: r.last_triggered_ms,
  };
}

/**
 * Persists geotagged driving alert hotspots & Indian traffic-signal Idling Zones in SQLite
 * (`geo_alerts`), clusters nearby repeat alerts within 150 m, and runs local Haversine
 * geofence proximity checks for proactive Sarvam voice nudges.
 */
export class GeoHotspotStore {
  private dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
  private initialized = false;
  private hotspots: GeoHotspot[] = [];
  private demoRoutePoints: RoutePoint[] = [];
  private lastGeofenceAlertAt = new Map<string, number>();
  private listeners = new Set<HotspotListener>();

  private async getDb(): Promise<SQLite.SQLiteDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        const db = await SQLite.openDatabaseAsync(DB_NAME);
        await db.execAsync('PRAGMA journal_mode = WAL;');
        await db.execAsync(`
          CREATE TABLE IF NOT EXISTS geo_alerts (
            id TEXT PRIMARY KEY NOT NULL,
            rule_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            estimated_waste_inr REAL NOT NULL DEFAULT 0,
            total_idle_sec INTEGER NOT NULL DEFAULT 0,
            hit_count INTEGER NOT NULL DEFAULT 1,
            created_at_ms INTEGER NOT NULL,
            last_triggered_ms INTEGER NOT NULL
          );
        `);
        return db;
      })();
    }
    return this.dbPromise;
  }

  public async init(): Promise<GeoHotspot[]> {
    if (this.initialized) {
      return this.getHotspots();
    }
    const db = await this.getDb();
    const rows = await db.getAllAsync<GeoAlertRow>(
      'SELECT * FROM geo_alerts ORDER BY last_triggered_ms DESC LIMIT 200'
    );
    this.hotspots = rows.map(rowToHotspot);
    this.initialized = true;
    this.emit();
    return this.getHotspots();
  }

  public subscribe(listener: HotspotListener): () => void {
    this.listeners.add(listener);
    listener(this.getHotspots());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getHotspots(): GeoHotspot[] {
    return [...this.hotspots];
  }

  public getDemoRoutePoints(): RoutePoint[] {
    return [...this.demoRoutePoints];
  }

  /**
   * Records a geotagged alert or Idling Zone. If an existing hotspot of the same
   * rule/kind lies within 150 m, merges into that cluster and increments hit_count.
   */
  public async recordHotspot(params: {
    ruleId: string;
    kind: GeoHotspotKind;
    title: string;
    message: string;
    latitude: number;
    longitude: number;
    estimatedWasteInr?: number;
    idleSeconds?: number;
  }): Promise<GeoHotspot> {
    await this.init();
    const now = Date.now();
    const waste = Math.max(0, params.estimatedWasteInr ?? 0);
    const idleSec = Math.max(0, Math.round(params.idleSeconds ?? 0));

    // Cluster with existing nearby hotspot of the same rule
    const nearby = this.hotspots.find(
      (h) =>
        h.ruleId === params.ruleId &&
        h.kind === params.kind &&
        haversineMeters(h.latitude, h.longitude, params.latitude, params.longitude) <=
          CLUSTER_RADIUS_METERS
    );

    const db = await this.getDb();

    if (nearby) {
      const updated: GeoHotspot = {
        ...nearby,
        title: params.title,
        message: params.message,
        estimatedWasteInr: Math.round((nearby.estimatedWasteInr + waste) * 10) / 10,
        totalIdleSec: nearby.totalIdleSec + idleSec,
        hitCount: nearby.hitCount + 1,
        lastTriggeredMs: now,
      };

      await db.runAsync(
        `UPDATE geo_alerts
         SET title = ?, message = ?, estimated_waste_inr = ?, total_idle_sec = ?, hit_count = ?, last_triggered_ms = ?
         WHERE id = ?`,
        updated.title,
        updated.message,
        updated.estimatedWasteInr,
        updated.totalIdleSec,
        updated.hitCount,
        updated.lastTriggeredMs,
        updated.id
      );

      this.hotspots = this.hotspots.map((h) => (h.id === updated.id ? updated : h));
      this.emit();
      return updated;
    }

    const created: GeoHotspot = {
      id: `geo-${now}-${Math.random().toString(36).slice(2, 6)}`,
      ruleId: params.ruleId,
      kind: params.kind,
      title: params.title,
      message: params.message,
      latitude: params.latitude,
      longitude: params.longitude,
      estimatedWasteInr: Math.round(waste * 10) / 10,
      totalIdleSec: idleSec,
      hitCount: 1,
      createdAtMs: now,
      lastTriggeredMs: now,
    };

    await db.runAsync(
      `INSERT INTO geo_alerts
       (id, rule_id, kind, title, message, latitude, longitude, estimated_waste_inr, total_idle_sec, hit_count, created_at_ms, last_triggered_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      created.id,
      created.ruleId,
      created.kind,
      created.title,
      created.message,
      created.latitude,
      created.longitude,
      created.estimatedWasteInr,
      created.totalIdleSec,
      created.hitCount,
      created.createdAtMs,
      created.lastTriggeredMs
    );

    this.hotspots = [created, ...this.hotspots];
    this.emit();
    debugLogger.log(
      'info',
      'obd',
      `Saved geo ${created.kind}: ${created.title}`,
      `${created.latitude.toFixed(5)}, ${created.longitude.toFixed(5)}`
    );
    return created;
  }

  /**
   * Checks if the vehicle is approaching any previously recorded hotspot within `radiusMeters`.
   * Enforces per-hotspot cooldown so familiar spots don't spam the driver.
   */
  public checkProximity(
    latitude: number,
    longitude: number,
    options?: {
      radiusMeters?: number;
      cooldownMs?: number;
      ignoreJustCreatedMs?: number;
    }
  ): ProximityAlertEvent | null {
    const radius = options?.radiusMeters ?? DEFAULT_GEOFENCE_RADIUS_METERS;
    const cooldownMs = options?.cooldownMs ?? DEFAULT_GEOFENCE_COOLDOWN_MS;
    const ignoreJustCreatedMs = options?.ignoreJustCreatedMs ?? 45 * 1000;
    const now = Date.now();

    let closest: { hotspot: GeoHotspot; distance: number } | null = null;

    for (const h of this.hotspots) {
      // Avoid immediately firing a proximity alert right after creating/updating this hotspot
      if (now - h.lastTriggeredMs < ignoreJustCreatedMs) {
        continue;
      }
      const lastAlerted = this.lastGeofenceAlertAt.get(h.id);
      if (lastAlerted !== undefined && now - lastAlerted < cooldownMs) {
        continue;
      }

      const dist = haversineMeters(latitude, longitude, h.latitude, h.longitude);
      if (dist <= radius && (!closest || dist < closest.distance)) {
        closest = { hotspot: h, distance: dist };
      }
    }

    if (!closest) {
      return null;
    }

    const { hotspot, distance } = closest;
    this.lastGeofenceAlertAt.set(hotspot.id, now);

    const spokenMessage = this.buildProactiveMessage(hotspot, distance);
    return {
      hotspot,
      distanceMeters: distance,
      spokenMessage,
      triggeredAtMs: now,
    };
  }

  public buildProactiveMessage(hotspot: GeoHotspot, distanceMeters?: number): string {
    const distPart =
      distanceMeters !== undefined ? `In about ${Math.max(20, Math.round(distanceMeters / 10) * 10)} meters, ` : '';

    if (hotspot.kind === 'idling_zone') {
      const mins = Math.max(1, Math.round(hotspot.totalIdleSec / 60));
      const wastePart =
        hotspot.estimatedWasteInr >= 1
          ? ` costing around ${Math.round(hotspot.estimatedWasteInr)} rupees`
          : '';
      return `${distPart}you are approaching a known idling signal zone. You idled ${mins} minute${mins > 1 ? 's' : ''} here${wastePart}. Switch off the engine if the signal is red.`;
    }

    const repeatPart =
      hotspot.hitCount > 1 ? ` This happened ${hotspot.hitCount} times here previously.` : '';
    const wastePart =
      hotspot.estimatedWasteInr >= 1
        ? ` Smooth driving here can save about ${Math.round(hotspot.estimatedWasteInr)} rupees.`
        : '';
    return `${distPart}approaching a ${hotspot.title.toLowerCase()} zone.${repeatPart}${wastePart}`;
  }

  /**
   * Seeds a realistic 1.2 km color-coded route + 3 hotspots (Idling Zone, High RPM, Harsh Accel)
   * around the given center coordinates so the Map & Geofence voice alerts can be demoed anytime.
   */
  public async seedDemoRouteAndHotspots(
    centerLat = 17.46436,
    centerLng = 78.31512
  ): Promise<{ routePoints: RoutePoint[]; hotspots: GeoHotspot[] }> {
    await this.init();
    const baseTime = Date.now() - 12 * 60 * 1000;

    // 14-point loop (~1.2 km) with varied fuel efficiency (green -> yellow -> pink/red -> idling -> green)
    const offsets: [number, number, number, number, number, number][] = [
      // [dLat, dLng, speedKmh, rpm, throttlePct, kmpl]
      [0.0, 0.0, 42, 1750, 18, 18.4],
      [0.0012, 0.0005, 48, 1850, 20, 17.9],
      [0.0024, 0.0012, 54, 1980, 22, 16.8],
      [0.0036, 0.0018, 38, 2250, 34, 12.6],
      [0.0046, 0.0028, 44, 2950, 56, 8.2], // High RPM / Harsh Accel hotspot
      [0.0052, 0.0042, 52, 3120, 62, 7.6],
      [0.0048, 0.0056, 30, 2100, 28, 13.4],
      [0.0036, 0.0062, 0, 780, 12, 0], // Traffic signal Idling Zone
      [0.0035, 0.0062, 0, 790, 12, 0],
      [0.0022, 0.0056, 36, 2680, 49, 9.4], // Post-signal harsh acceleration
      [0.0011, 0.0045, 46, 1900, 21, 16.5],
      [0.0004, 0.0031, 50, 1820, 19, 18.1],
      [0.0001, 0.0015, 44, 1760, 17, 19.0],
      [0.0, 0.0, 32, 1520, 15, 17.4],
    ];

    this.demoRoutePoints = offsets.map(([dLat, dLng, speed, rpm, throttle, kmpl], idx) => ({
      epochMs: baseTime + idx * 30 * 1000,
      latitude: Math.round((centerLat + dLat) * 1e6) / 1e6,
      longitude: Math.round((centerLng + dLng) * 1e6) / 1e6,
      speedKmh: speed,
      rpm,
      mafGs: kmpl > 0 ? Math.round(((speed / kmpl) * 14.7 * 745) / 3600 * 100) / 100 : 2.8,
      throttlePct: throttle,
      kmpl: kmpl > 0 ? kmpl : null,
    }));

    // Seed 3 distinct hotspots (with backdated lastTriggeredMs so proximity demo can trigger right away)
    const db = await this.getDb();
    const oldTime = Date.now() - 20 * 60 * 1000;
    const demoHotspots: GeoHotspot[] = [
      {
        id: 'demo-idling-signal',
        ruleId: 'excessive_idling',
        kind: 'idling_zone',
        title: 'Signal Idling Zone',
        message: 'You idled 3 minutes at this junction across recent drives. Switch off engine at red lights.',
        latitude: Math.round((centerLat + 0.0036) * 1e6) / 1e6,
        longitude: Math.round((centerLng + 0.0062) * 1e6) / 1e6,
        estimatedWasteInr: 24,
        totalIdleSec: 195,
        hitCount: 3,
        createdAtMs: oldTime,
        lastTriggeredMs: oldTime,
      },
      {
        id: 'demo-high-rpm-flyover',
        ruleId: 'high_rpm_late_shift',
        kind: 'alert',
        title: 'High RPM Stretch',
        message: 'Engine hit 3,120 RPM at 52 km/h here. Shifting up earlier saves fuel on this incline.',
        latitude: Math.round((centerLat + 0.0046) * 1e6) / 1e6,
        longitude: Math.round((centerLng + 0.0028) * 1e6) / 1e6,
        estimatedWasteInr: 14,
        totalIdleSec: 0,
        hitCount: 2,
        createdAtMs: oldTime,
        lastTriggeredMs: oldTime,
      },
      {
        id: 'demo-harsh-accel-exit',
        ruleId: 'harsh_acceleration',
        kind: 'alert',
        title: 'Harsh Acceleration Spot',
        message: 'Hard throttle (49%) right after the signal. Gradual acceleration saves up to 15% fuel.',
        latitude: Math.round((centerLat + 0.0022) * 1e6) / 1e6,
        longitude: Math.round((centerLng + 0.0056) * 1e6) / 1e6,
        estimatedWasteInr: 9,
        totalIdleSec: 0,
        hitCount: 2,
        createdAtMs: oldTime,
        lastTriggeredMs: oldTime,
      },
    ];

    await db.withTransactionAsync(async () => {
      for (const h of demoHotspots) {
        await db.runAsync(
          `INSERT OR REPLACE INTO geo_alerts
           (id, rule_id, kind, title, message, latitude, longitude, estimated_waste_inr, total_idle_sec, hit_count, created_at_ms, last_triggered_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          h.id,
          h.ruleId,
          h.kind,
          h.title,
          h.message,
          h.latitude,
          h.longitude,
          h.estimatedWasteInr,
          h.totalIdleSec,
          h.hitCount,
          h.createdAtMs,
          h.lastTriggeredMs
        );
      }
    });

    const rows = await db.getAllAsync<GeoAlertRow>(
      'SELECT * FROM geo_alerts ORDER BY last_triggered_ms DESC LIMIT 200'
    );
    this.hotspots = rows.map(rowToHotspot);
    this.lastGeofenceAlertAt.clear();
    this.emit();

    return {
      routePoints: this.getDemoRoutePoints(),
      hotspots: this.getHotspots(),
    };
  }

  public async clearAll(): Promise<void> {
    const db = await this.getDb();
    await db.execAsync('DELETE FROM geo_alerts;');
    this.hotspots = [];
    this.demoRoutePoints = [];
    this.lastGeofenceAlertAt.clear();
    this.emit();
  }

  private emit(): void {
    const list = this.getHotspots();
    for (const l of this.listeners) {
      l(list);
    }
  }
}

export const geoHotspotStore = new GeoHotspotStore();
