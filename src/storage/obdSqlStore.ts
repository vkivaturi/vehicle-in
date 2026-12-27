import * as SQLite from 'expo-sqlite';
import { debugLogger } from '../debug/debugLogger';
import { RoutePoint } from '../map/geoHotspotStore';
import { ObdPidReading, ObdReadingDump } from '../types/obd';

export const SCHEMA_CALIBRATION_READINGS = 5;
const DB_NAME = 'vehicle_obd.db';
const MAX_RETURNED_ROWS = 25;
const MAX_STORED_ROWS = 5000;

export interface ObdColumnMetadata {
  column_name: string;
  pid: string | null;
  display_name: string;
  data_type: 'REAL' | 'INTEGER' | 'TEXT';
  unit: string | null;
  description: string;
}

export interface SqlStoreStatus {
  ready: boolean;
  bufferedCount: number;
  requiredCount: number;
  rowCount: number;
  columnCount: number;
}

export interface SqlQueryExecutionResult {
  ok: boolean;
  executedSql: string;
  rowCount: number;
  truncated?: boolean;
  rows: Record<string, unknown>[];
  error?: string;
}

const KNOWN_PID_COLUMNS: Record<
  string,
  { column: string; description: string; defaultType: 'REAL' | 'TEXT' }
> = {
  '04': {
    column: 'engine_load_pct',
    description: 'Calculated engine load percentage (0-100%). Higher values indicate heavier engine strain.',
    defaultType: 'REAL',
  },
  '05': {
    column: 'coolant_temp_c',
    description: 'Engine coolant temperature in degrees Celsius. Normal operating range is ~80-95 C; >=105 C is overheating.',
    defaultType: 'REAL',
  },
  '06': {
    column: 'stft_bank1_pct',
    description: 'Short-term fuel trim Bank 1 (%). Positive values mean engine is adding extra fuel (rich/emissions indicator).',
    defaultType: 'REAL',
  },
  '07': {
    column: 'ltft_bank1_pct',
    description: 'Long-term fuel trim Bank 1 (%). Sustained values above +10% indicate excess fuel burn or sensor/air-filter issues.',
    defaultType: 'REAL',
  },
  '0B': {
    column: 'intake_manifold_pressure_kpa',
    description: 'Intake manifold absolute pressure in kPa.',
    defaultType: 'REAL',
  },
  '0C': {
    column: 'engine_rpm',
    description: 'Engine speed in revolutions per minute (RPM).',
    defaultType: 'REAL',
  },
  '0D': {
    column: 'vehicle_speed_kmh',
    description: 'Vehicle road speed in km/h (0-2 km/h with RPM > 400 indicates stationary idling).',
    defaultType: 'REAL',
  },
  '0E': {
    column: 'timing_advance_deg',
    description: 'Ignition timing advance in degrees before TDC.',
    defaultType: 'REAL',
  },
  '0F': {
    column: 'intake_air_temp_c',
    description: 'Intake air temperature in degrees Celsius.',
    defaultType: 'REAL',
  },
  '10': {
    column: 'maf_air_flow_gs',
    description: 'Mass Air Flow (MAF) rate in grams per second (g/s). Fuel L/hr ~= (maf_air_flow_gs * 3600) / (14.7 * 745).',
    defaultType: 'REAL',
  },
  '11': {
    column: 'throttle_position_pct',
    description: 'Throttle pedal/plate position percentage (0-100%). High values indicate hard acceleration.',
    defaultType: 'REAL',
  },
  '1F': {
    column: 'engine_runtime_sec',
    description: 'Run time since engine start in seconds.',
    defaultType: 'REAL',
  },
  '2F': {
    column: 'fuel_tank_level_pct',
    description: 'Fuel tank level input percentage (0-100%).',
    defaultType: 'REAL',
  },
  '33': {
    column: 'barometric_pressure_kpa',
    description: 'Absolute barometric pressure in kPa.',
    defaultType: 'REAL',
  },
  '42': {
    column: 'control_module_voltage_v',
    description: 'Control module / battery voltage in Volts (normal running ~13.5-14.5 V).',
    defaultType: 'REAL',
  },
  '46': {
    column: 'ambient_air_temp_c',
    description: 'Outside ambient air temperature in degrees Celsius.',
    defaultType: 'REAL',
  },
  '31': {
    column: 'distance_since_dtc_clear_km',
    description: 'Distance traveled since diagnostic trouble codes were cleared, in kilometers (km).',
    defaultType: 'REAL',
  },
  A6: {
    column: 'odometer_km',
    description: 'Vehicle total odometer reading in kilometers (km) from SAE J1979 PID 01A6.',
    defaultType: 'REAL',
  },
};

const CORE_COLUMNS: ObdColumnMetadata[] = [
  {
    column_name: 'id',
    pid: null,
    display_name: 'Reading ID',
    data_type: 'TEXT',
    unit: null,
    description: 'Unique identifier for each OBD reading row.',
  },
  {
    column_name: 'timestamp',
    pid: null,
    display_name: 'Timestamp (ISO)',
    data_type: 'TEXT',
    unit: null,
    description: 'ISO-8601 UTC timestamp when the reading was captured.',
  },
  {
    column_name: 'epoch_ms',
    pid: null,
    display_name: 'Epoch Milliseconds',
    data_type: 'INTEGER',
    unit: 'ms',
    description: 'Unix timestamp in milliseconds. Use for time-window filtering (e.g., last 5 min: epoch_ms >= now_epoch_ms - 300000).',
  },
  {
    column_name: 'battery_voltage_v',
    pid: null,
    display_name: 'Adapter Battery Voltage',
    data_type: 'REAL',
    unit: 'V',
    description: 'Battery voltage reported by ELM327 adapter (ATRV) in Volts.',
  },
  {
    column_name: 'latitude',
    pid: null,
    display_name: 'GPS Latitude',
    data_type: 'REAL',
    unit: 'deg',
    description: 'Vehicle GPS latitude at reading time.',
  },
  {
    column_name: 'longitude',
    pid: null,
    display_name: 'GPS Longitude',
    data_type: 'REAL',
    unit: 'deg',
    description: 'Vehicle GPS longitude at reading time.',
  },
  {
    column_name: 'altitude_m',
    pid: null,
    display_name: 'GPS Altitude',
    data_type: 'REAL',
    unit: 'm',
    description: 'Vehicle GPS altitude in meters.',
  },
  {
    column_name: 'active_dtc_count',
    pid: null,
    display_name: 'Active Fault Code Count',
    data_type: 'INTEGER',
    unit: null,
    description: 'Number of active OBD-II Diagnostic Trouble Codes (Mode 03).',
  },
  {
    column_name: 'active_dtcs',
    pid: null,
    display_name: 'Active Fault Codes',
    data_type: 'TEXT',
    unit: null,
    description: 'Comma-separated active DTC codes (empty string if none).',
  },
  {
    column_name: 'pending_dtcs',
    pid: null,
    display_name: 'Pending Fault Codes',
    data_type: 'TEXT',
    unit: null,
    description: 'Comma-separated pending DTC codes (Mode 07, empty string if none).',
  },
];

function sanitizeSqlIdentifier(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  if (!cleaned || /^[0-9]/.test(cleaned)) {
    return `pid_${cleaned || 'unknown'}`;
  }
  return cleaned;
}

function buildPidColumnMeta(pid: string, sample: ObdPidReading, allSamples: ObdPidReading[]): ObdColumnMetadata {
  const upperPid = pid.toUpperCase();
  const known = KNOWN_PID_COLUMNS[upperPid];

  const hasTextOnly =
    allSamples.some((s) => typeof s.value === 'string' && Number.isNaN(Number(s.value))) &&
    !allSamples.some((s) => typeof s.value === 'number');

  if (known) {
    return {
      column_name: known.column,
      pid: upperPid,
      display_name: sample.name || `PID ${upperPid}`,
      data_type: hasTextOnly ? 'TEXT' : known.defaultType,
      unit: sample.unit ?? null,
      description: known.description,
    };
  }

  const colName = sanitizeSqlIdentifier(`pid_${upperPid}_${sample.name || 'val'}`);
  return {
    column_name: colName,
    pid: upperPid,
    display_name: sample.name || `PID ${upperPid}`,
    data_type: hasTextOnly ? 'TEXT' : 'REAL',
    unit: sample.unit ?? null,
    description: `${sample.name || `OBD PID ${upperPid}`}${sample.unit ? ` (${sample.unit})` : ''}.`,
  };
}

function parseVoltage(raw?: string): number | null {
  if (!raw) return null;
  const match = raw.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

function coerceValueForColumn(
  pidReading: ObdPidReading | undefined,
  dataType: 'REAL' | 'INTEGER' | 'TEXT'
): number | string | null {
  if (!pidReading || pidReading.value === null || pidReading.value === undefined) {
    return null;
  }
  if (dataType === 'TEXT') {
    return String(pidReading.value);
  }
  const num = typeof pidReading.value === 'number' ? pidReading.value : Number(pidReading.value);
  return Number.isFinite(num) ? num : null;
}

/**
 * Strict read-only SQL guard so LLM-generated queries can ONLY run safe SELECTs
 * against `obd_readings` or `obd_schema_metadata`.
 */
function validateReadOnlySql(rawSql: string): { valid: boolean; sql: string; reason?: string } {
  const trimmed = rawSql.trim().replace(/;+\s*$/, '');
  if (!trimmed) {
    return { valid: false, sql: '', reason: 'SQL query is empty.' };
  }

  // Disallow multiple statements or SQL comments
  if (trimmed.includes(';') || trimmed.includes('--') || trimmed.includes('/*')) {
    return {
      valid: false,
      sql: trimmed,
      reason: 'Only a single SELECT statement without comments or semicolons is allowed.',
    };
  }

  const upper = trimmed.toUpperCase();
  if (!upper.startsWith('SELECT ') && !upper.startsWith('WITH ')) {
    return { valid: false, sql: trimmed, reason: 'Only read-only SELECT queries are permitted.' };
  }

  const forbidden = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|BEGIN|COMMIT|ROLLBACK)\b/i;
  if (forbidden.test(trimmed)) {
    return {
      valid: false,
      sql: trimmed,
      reason: 'Mutating or DDL SQL keywords are not permitted.',
    };
  }

  return { valid: true, sql: trimmed };
}

/**
 * Dynamic SQLite store for OBD-II telemetry:
 * 1. Waits for the first 5 readings to discover all PIDs supported by the connected vehicle.
 * 2. Dynamically creates `obd_readings` (with discovered columns) and `obd_schema_metadata`.
 * 3. Automatically evolves schema via `ALTER TABLE` if new PIDs appear later.
 * 4. Exposes read-only SQL execution for deterministic LLM tool-calling.
 */
export class ObdSqlStore {
  private dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
  private initialized = false;
  private schemaReady = false;
  private pendingReadings: ObdReadingDump[] = [];
  private columns: ObdColumnMetadata[] = [];
  private pidToColumn = new Map<string, ObdColumnMetadata>();
  private rowCount = 0;

  private async getDb(): Promise<SQLite.SQLiteDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        const db = await SQLite.openDatabaseAsync(DB_NAME);
        await db.execAsync('PRAGMA journal_mode = WAL;');
        return db;
      })();
    }
    return this.dbPromise;
  }

  public async init(): Promise<SqlStoreStatus> {
    if (this.initialized) {
      return this.getStatus();
    }

    const db = await this.getDb();
    // Check if metadata & readings tables already exist from a prior session
    const existingMeta = await db.getFirstAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='obd_schema_metadata'"
    );
    const existingData = await db.getFirstAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='obd_readings'"
    );

    if (existingMeta && existingData) {
      const metaRows = await db.getAllAsync<ObdColumnMetadata>(
        'SELECT column_name, pid, display_name, data_type, unit, description FROM obd_schema_metadata ORDER BY rowid ASC'
      );
      if (metaRows.length > 0) {
        this.columns = metaRows;
        this.pidToColumn.clear();
        for (const col of metaRows) {
          if (col.pid) {
            this.pidToColumn.set(col.pid.toUpperCase(), col);
          }
        }
        const countRow = await db.getFirstAsync<{ cnt: number }>(
          'SELECT COUNT(*) as cnt FROM obd_readings'
        );
        this.rowCount = countRow?.cnt ?? 0;
        this.schemaReady = true;
        debugLogger.updateHealth('sqlite_store', {
          status: 'healthy',
          summary: `${this.columns.length} cols · ${this.rowCount} rows`,
          isSuccess: true,
        });
      }
    }

    this.initialized = true;
    return this.getStatus();
  }

  public getStatus(): SqlStoreStatus {
    return {
      ready: this.schemaReady,
      bufferedCount: this.pendingReadings.length,
      requiredCount: SCHEMA_CALIBRATION_READINGS,
      rowCount: this.rowCount,
      columnCount: this.columns.length,
    };
  }

  public async getMetadata(): Promise<ObdColumnMetadata[]> {
    await this.init();
    return [...this.columns];
  }

  /**
   * Ingests a new OBD reading dump:
   * - If schema is not built yet, buffers until 5 readings arrive, then discovers all PIDs,
   *   creates `obd_readings` + `obd_schema_metadata`, and bulk-inserts the 5 readings.
   * - If schema is already built, evolves schema for any newly seen PID and inserts the row.
   */
  public async ingestReading(dump: ObdReadingDump): Promise<SqlStoreStatus> {
    await this.init();

    if (!this.schemaReady) {
      this.pendingReadings.push(dump);
      if (this.pendingReadings.length >= SCHEMA_CALIBRATION_READINGS) {
        const batch = [...this.pendingReadings];
        this.pendingReadings = [];
        await this.buildSchemaAndInsertBatch(batch);
      }
      return this.getStatus();
    }

    await this.ensureNewPidColumns(dump);
    await this.insertReadings([dump]);
    return this.getStatus();
  }

  /**
   * Executes a read-only SQLite SELECT query generated by the Reasoning LLM.
   */
  public async executeReadOnlySql(rawSql: string): Promise<SqlQueryExecutionResult> {
    await this.init();

    if (!this.schemaReady) {
      return {
        ok: false,
        executedSql: rawSql,
        rowCount: 0,
        rows: [],
        error: `Sensor schema is still calibrating (${this.pendingReadings.length}/${SCHEMA_CALIBRATION_READINGS} readings collected).`,
      };
    }

    const check = validateReadOnlySql(rawSql);
    if (!check.valid) {
      return {
        ok: false,
        executedSql: rawSql,
        rowCount: 0,
        rows: [],
        error: check.reason,
      };
    }

    try {
      const startMs = Date.now();
      const db = await this.getDb();
      const allRows = await db.getAllAsync<Record<string, unknown>>(check.sql);
      const latencyMs = Date.now() - startMs;
      const truncated = allRows.length > MAX_RETURNED_ROWS;
      const rows = truncated ? allRows.slice(0, MAX_RETURNED_ROWS) : allRows;

      debugLogger.updateHealth('sqlite_store', {
        status: 'healthy',
        summary: `SQL OK (${rows.length} rows in ${latencyMs} ms)`,
        latencyMs,
        isSuccess: true,
      });
      debugLogger.log('info', 'sqlite', `SQL query OK (${rows.length} rows, ${latencyMs} ms)`, check.sql);

      return {
        ok: true,
        executedSql: check.sql,
        rowCount: rows.length,
        truncated,
        rows,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'SQL execution failed.';
      debugLogger.updateHealth('sqlite_store', {
        status: 'error',
        summary: errMsg,
        error: errMsg,
        isError: true,
      });
      debugLogger.log('error', 'sqlite', 'SQL query failed', `${errMsg} | ${check.sql}`);
      return {
        ok: false,
        executedSql: check.sql,
        rowCount: 0,
        rows: [],
        error: errMsg,
      };
    }
  }

  public async clearAll(): Promise<SqlStoreStatus> {
    const db = await this.getDb();
    await db.withTransactionAsync(async () => {
      await db.execAsync('DROP TABLE IF EXISTS obd_readings; DROP TABLE IF EXISTS obd_schema_metadata;');
    });
    this.schemaReady = false;
    this.pendingReadings = [];
    this.columns = [];
    this.pidToColumn.clear();
    this.rowCount = 0;
    this.initialized = true;
    return this.getStatus();
  }

  /**
   * Returns recent GPS-tagged readings from `obd_readings` with computed instantaneous km/L
   * for rendering the color-coded fuel efficiency route polyline on OpenStreetMap.
   */
  public async getRoutePoints(limit = 200): Promise<RoutePoint[]> {
    await this.init();
    if (!this.schemaReady) {
      return [];
    }

    const colSet = new Set(this.columns.map((c) => c.column_name));
    if (!colSet.has('latitude') || !colSet.has('longitude')) {
      return [];
    }

    const speedExpr = colSet.has('vehicle_speed_kmh') ? 'vehicle_speed_kmh' : 'NULL';
    const rpmExpr = colSet.has('engine_rpm') ? 'engine_rpm' : 'NULL';
    const mafExpr = colSet.has('maf_air_flow_gs') ? 'maf_air_flow_gs' : 'NULL';
    const throttleExpr = colSet.has('throttle_position_pct') ? 'throttle_position_pct' : 'NULL';

    try {
      const db = await this.getDb();
      const rows = await db.getAllAsync<{
        epoch_ms: number;
        latitude: number;
        longitude: number;
        speed: number | null;
        rpm: number | null;
        maf: number | null;
        throttle: number | null;
      }>(
        `SELECT epoch_ms, latitude, longitude,
                ${speedExpr} as speed,
                ${rpmExpr} as rpm,
                ${mafExpr} as maf,
                ${throttleExpr} as throttle
         FROM obd_readings
         WHERE latitude IS NOT NULL AND longitude IS NOT NULL
         ORDER BY epoch_ms DESC
         LIMIT ?`,
        limit
      );

      return rows
        .reverse()
        .map((r) => {
          let kmpl: number | null = null;
          if (r.maf !== null && r.maf > 0 && r.speed !== null && r.speed >= 3) {
            const fuelLph = (r.maf * 3600) / (14.7 * 745);
            if (fuelLph > 0.05) {
              kmpl = Math.round(Math.min(45, Math.max(1, r.speed / fuelLph)) * 10) / 10;
            }
          }
          return {
            epochMs: r.epoch_ms,
            latitude: r.latitude,
            longitude: r.longitude,
            speedKmh: r.speed,
            rpm: r.rpm,
            mafGs: r.maf,
            throttlePct: r.throttle,
            kmpl,
          };
        });
    } catch {
      return [];
    }
  }

  private async buildSchemaAndInsertBatch(batch: ObdReadingDump[]): Promise<void> {
    // Collect all PIDs across the initial 5 readings
    const pidSamples = new Map<string, ObdPidReading[]>();
    for (const dump of batch) {
      for (const [pid, reading] of Object.entries(dump.pids)) {
        const key = pid.toUpperCase();
        const list = pidSamples.get(key) ?? [];
        list.push(reading);
        pidSamples.set(key, list);
      }
    }

    const discoveredCols: ObdColumnMetadata[] = [...CORE_COLUMNS];
    const usedNames = new Set(discoveredCols.map((c) => c.column_name));

    for (const [pid, samples] of pidSamples.entries()) {
      const meta = buildPidColumnMeta(pid, samples[0], samples);
      if (!usedNames.has(meta.column_name)) {
        usedNames.add(meta.column_name);
        discoveredCols.push(meta);
      }
    }

    const colDefs = discoveredCols
      .map((c) => {
        if (c.column_name === 'id') return 'id TEXT PRIMARY KEY NOT NULL';
        if (c.column_name === 'timestamp') return 'timestamp TEXT NOT NULL';
        if (c.column_name === 'epoch_ms') return 'epoch_ms INTEGER NOT NULL';
        return `${c.column_name} ${c.data_type}`;
      })
      .join(', ');

    const db = await this.getDb();
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS obd_schema_metadata (
          column_name TEXT PRIMARY KEY NOT NULL,
          pid TEXT,
          display_name TEXT NOT NULL,
          data_type TEXT NOT NULL,
          unit TEXT,
          description TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS obd_readings (${colDefs});
        CREATE INDEX IF NOT EXISTS idx_obd_readings_epoch ON obd_readings (epoch_ms);
      `);

      for (const col of discoveredCols) {
        await db.runAsync(
          `INSERT OR REPLACE INTO obd_schema_metadata
           (column_name, pid, display_name, data_type, unit, description)
           VALUES (?, ?, ?, ?, ?, ?)`,
          col.column_name,
          col.pid,
          col.display_name,
          col.data_type,
          col.unit,
          col.description
        );
      }
    });

    this.columns = discoveredCols;
    this.pidToColumn.clear();
    for (const col of discoveredCols) {
      if (col.pid) {
        this.pidToColumn.set(col.pid.toUpperCase(), col);
      }
    }
    this.schemaReady = true;
    debugLogger.updateHealth('sqlite_store', {
      status: 'healthy',
      summary: `Schema built (${discoveredCols.length} cols)`,
      isSuccess: true,
    });
    debugLogger.log(
      'info',
      'sqlite',
      `Dynamic schema built after ${batch.length} readings`,
      `${discoveredCols.length} columns discovered`
    );

    await this.insertReadings(batch);
  }

  private async ensureNewPidColumns(dump: ObdReadingDump): Promise<void> {
    const newCols: ObdColumnMetadata[] = [];
    const usedNames = new Set(this.columns.map((c) => c.column_name));

    for (const [pid, reading] of Object.entries(dump.pids)) {
      const key = pid.toUpperCase();
      if (!this.pidToColumn.has(key)) {
        const meta = buildPidColumnMeta(key, reading, [reading]);
        if (!usedNames.has(meta.column_name)) {
          usedNames.add(meta.column_name);
          newCols.push(meta);
        }
      }
    }

    if (newCols.length === 0) return;

    const db = await this.getDb();
    await db.withTransactionAsync(async () => {
      for (const col of newCols) {
        await db.execAsync(`ALTER TABLE obd_readings ADD COLUMN ${col.column_name} ${col.data_type};`);
        await db.runAsync(
          `INSERT OR REPLACE INTO obd_schema_metadata
           (column_name, pid, display_name, data_type, unit, description)
           VALUES (?, ?, ?, ?, ?, ?)`,
          col.column_name,
          col.pid,
          col.display_name,
          col.data_type,
          col.unit,
          col.description
        );
      }
    });

    for (const col of newCols) {
      this.columns.push(col);
      if (col.pid) {
        this.pidToColumn.set(col.pid.toUpperCase(), col);
      }
    }
  }

  private async insertReadings(dumps: ObdReadingDump[]): Promise<void> {
    if (dumps.length === 0 || this.columns.length === 0) return;

    const colNames = this.columns.map((c) => c.column_name);
    const placeholders = colNames.map(() => '?').join(', ');
    const insertSql = `INSERT OR REPLACE INTO obd_readings (${colNames.join(', ')}) VALUES (${placeholders})`;

    const db = await this.getDb();
    await db.withTransactionAsync(async () => {
      for (const dump of dumps) {
        const values = this.columns.map((col) => {
          if (col.column_name === 'id') return dump.id;
          if (col.column_name === 'timestamp') return dump.timestamp;
          if (col.column_name === 'epoch_ms') return dump.epochMs;
          if (col.column_name === 'battery_voltage_v') {
            return parseVoltage(dump.adapterInfo.batteryVoltage);
          }
          if (col.column_name === 'latitude') return dump.location?.latitude ?? null;
          if (col.column_name === 'longitude') return dump.location?.longitude ?? null;
          if (col.column_name === 'altitude_m') return dump.location?.altitude ?? null;
          if (col.column_name === 'active_dtc_count') return dump.activeDtcs?.length ?? 0;
          if (col.column_name === 'active_dtcs') return (dump.activeDtcs ?? []).join(',');
          if (col.column_name === 'pending_dtcs') return (dump.pendingDtcs ?? []).join(',');

          if (col.pid) {
            const pidEntry = dump.pids[col.pid] ?? dump.pids[col.pid.toLowerCase()];
            return coerceValueForColumn(pidEntry, col.data_type);
          }
          return null;
        });

        await db.runAsync(insertSql, values);
      }

      // Keep DB bounded
      await db.runAsync(
        `DELETE FROM obd_readings WHERE id IN (
          SELECT id FROM obd_readings ORDER BY epoch_ms DESC LIMIT -1 OFFSET ?
        )`,
        MAX_STORED_ROWS
      );
    });

    const countRow = await db.getFirstAsync<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM obd_readings'
    );
    this.rowCount = countRow?.cnt ?? this.rowCount + dumps.length;
  }
}

export const obdSqlStore = new ObdSqlStore();
