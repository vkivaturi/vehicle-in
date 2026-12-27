import { Buffer } from 'buffer';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export const MAX_DEBUG_LOG_BYTES = 10 * 1024 * 1024; // 10 MB cap
export const DEBUG_LOG_PRUNE_BYTES = 1 * 1024 * 1024; // Free 1 MB when > 10 MB
const DEBUG_LOG_FILENAME = 'debug-logs.jsonl';
const IN_MEMORY_LOG_LIMIT = 150;

export type DebugCategory = 'ble' | 'obd' | 'sqlite' | 'sarvam' | 'app';
export type DebugLevel = 'info' | 'warn' | 'error';

export type HealthComponentId =
  | 'ble_scanner'
  | 'obd_data'
  | 'sqlite_store'
  | 'sarvam_stt'
  | 'sarvam_reasoning'
  | 'sarvam_translate'
  | 'sarvam_tts';

export type HealthStatus = 'idle' | 'healthy' | 'degraded' | 'error';

export interface ComponentHealth {
  id: HealthComponentId;
  label: string;
  status: HealthStatus;
  summary: string;
  lastLatencyMs: number | null;
  lastSuccessAtMs: number | null;
  lastErrorAtMs: number | null;
  lastError: string | null;
  successCount: number;
  errorCount: number;
}

export interface DebugLogEntry {
  id: string;
  epochMs: number;
  level: DebugLevel;
  category: DebugCategory;
  message: string;
  detail?: string;
}

export interface DebugStorageStats {
  sizeBytes: number;
  maxBytes: number;
  entryCount: number;
  rolloverCount: number;
}

export interface DebugSnapshot {
  health: ComponentHealth[];
  recentLogs: DebugLogEntry[];
  storage: DebugStorageStats;
}

type DebugListener = (snapshot: DebugSnapshot) => void;

const INITIAL_HEALTH_DEFS: { id: HealthComponentId; label: string }[] = [
  { id: 'ble_scanner', label: 'Bluetooth / OBD Scanner' },
  { id: 'obd_data', label: 'OBD-II ECU Telemetry' },
  { id: 'sqlite_store', label: 'SQLite Local Store' },
  { id: 'sarvam_stt', label: 'Sarvam STT (Saaras)' },
  { id: 'sarvam_reasoning', label: 'Sarvam Reasoning (LLM)' },
  { id: 'sarvam_translate', label: 'Sarvam Translate (Mayura)' },
  { id: 'sarvam_tts', label: 'Sarvam TTS (Bulbul)' },
];

function getLogFile(): File {
  return new File(Paths.document, DEBUG_LOG_FILENAME);
}

class DebugLogger {
  private healthMap = new Map<HealthComponentId, ComponentHealth>();
  private recentLogs: DebugLogEntry[] = [];
  private storageStats: DebugStorageStats = {
    sizeBytes: 0,
    maxBytes: MAX_DEBUG_LOG_BYTES,
    entryCount: 0,
    rolloverCount: 0,
  };

  private listeners = new Set<DebugListener>();
  private pendingDiskLines: string[] = [];
  private flushInFlight = false;
  private initialized = false;

  constructor() {
    for (const def of INITIAL_HEALTH_DEFS) {
      this.healthMap.set(def.id, {
        id: def.id,
        label: def.label,
        status: 'idle',
        summary: 'Not used yet',
        lastLatencyMs: null,
        lastSuccessAtMs: null,
        lastErrorAtMs: null,
        lastError: null,
        successCount: 0,
        errorCount: 0,
      });
    }
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    try {
      const file = getLogFile();
      if (!file.exists) {
        this.emit();
        return;
      }

      const content = await file.text();
      const lines = content.split('\n').filter((l) => l.trim().length > 0);
      const parsed: DebugLogEntry[] = [];
      const start = Math.max(0, lines.length - IN_MEMORY_LOG_LIMIT);
      for (let i = lines.length - 1; i >= start; i--) {
        try {
          parsed.push(JSON.parse(lines[i]) as DebugLogEntry);
        } catch {
          // skip malformed line
        }
      }

      this.recentLogs = parsed;
      this.storageStats = {
        ...this.storageStats,
        sizeBytes: file.size,
        entryCount: lines.length,
      };
      this.emit();
    } catch (err) {
      console.warn('Failed to initialize debug logs:', err);
    }
  }

  public subscribe(listener: DebugListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): DebugSnapshot {
    return {
      health: INITIAL_HEALTH_DEFS.map((d) => ({ ...this.healthMap.get(d.id)! })),
      recentLogs: [...this.recentLogs],
      storage: { ...this.storageStats },
    };
  }

  public updateHealth(
    id: HealthComponentId,
    update: {
      status: HealthStatus;
      summary: string;
      latencyMs?: number | null;
      error?: string | null;
      isSuccess?: boolean;
      isError?: boolean;
    }
  ): void {
    const existing = this.healthMap.get(id);
    if (!existing) return;

    const now = Date.now();
    const next: ComponentHealth = {
      ...existing,
      status: update.status,
      summary: update.summary,
      lastLatencyMs: update.latencyMs !== undefined ? update.latencyMs : existing.lastLatencyMs,
      lastSuccessAtMs: update.isSuccess ? now : existing.lastSuccessAtMs,
      lastErrorAtMs: update.isError ? now : existing.lastErrorAtMs,
      lastError: update.isError ? (update.error ?? update.summary) : update.isSuccess ? null : existing.lastError,
      successCount: update.isSuccess ? existing.successCount + 1 : existing.successCount,
      errorCount: update.isError ? existing.errorCount + 1 : existing.errorCount,
    };

    this.healthMap.set(id, next);
    this.emit();
  }

  public log(
    level: DebugLevel,
    category: DebugCategory,
    message: string,
    detail?: string
  ): void {
    const now = Date.now();
    const entry: DebugLogEntry = {
      id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
      epochMs: now,
      level,
      category,
      message,
      ...(detail ? { detail: detail.slice(0, 400) } : {}),
    };

    this.recentLogs = [entry, ...this.recentLogs].slice(0, IN_MEMORY_LOG_LIMIT);
    this.pendingDiskLines.push(JSON.stringify(entry));
    this.storageStats.entryCount += 1;
    this.emit();

    this.scheduleFlush();
  }

  public async clearLogs(): Promise<void> {
    this.pendingDiskLines = [];
    this.recentLogs = [];
    try {
      const file = getLogFile();
      if (file.exists) {
        file.delete();
      }
    } catch (err) {
      console.warn('Failed to delete debug log file:', err);
    }

    this.storageStats = {
      sizeBytes: 0,
      maxBytes: MAX_DEBUG_LOG_BYTES,
      entryCount: 0,
      rolloverCount: 0,
    };
    this.emit();
  }

  public async exportLogsFile(): Promise<{ fileName: string; sizeBytes: number }> {
    await this.flushPendingToDisk();

    const file = getLogFile();
    if (!file.exists || file.size === 0) {
      throw new Error('No debug logs recorded yet.');
    }

    const available = await Sharing.isAvailableAsync();
    if (!available) {
      throw new Error('Native sharing is not available on this device.');
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `vehicle-obd-debug-${stamp}.jsonl`;
    const exportFile = new File(Paths.cache, fileName);
    const content = await file.text();
    await exportFile.write(content);

    await Sharing.shareAsync(exportFile.uri, {
      mimeType: 'application/x-ndjson',
      dialogTitle: 'Export Debug Logs',
    });

    return {
      fileName,
      sizeBytes: Buffer.byteLength(content, 'utf8'),
    };
  }

  private scheduleFlush(): void {
    if (this.flushInFlight) return;
    this.flushPendingToDisk().catch(() => {});
  }

  private async flushPendingToDisk(): Promise<void> {
    if (this.flushInFlight || this.pendingDiskLines.length === 0) {
      return;
    }

    this.flushInFlight = true;
    try {
      while (this.pendingDiskLines.length > 0) {
        const batch = this.pendingDiskLines.splice(0, this.pendingDiskLines.length);
        const file = getLogFile();
        let existingContent = '';
        if (file.exists) {
          existingContent = await file.text();
        }

        let combined = existingContent + batch.join('\n') + '\n';
        let totalBytes = Buffer.byteLength(combined, 'utf8');

        // Rollover: when > 10 MB, remove oldest lines until at least 1 MB is freed (<= 9 MB)
        if (totalBytes > MAX_DEBUG_LOG_BYTES) {
          const targetBytes = MAX_DEBUG_LOG_BYTES - DEBUG_LOG_PRUNE_BYTES;
          const lines = combined.split('\n').filter((l) => l.trim().length > 0);
          const lineSizes = lines.map((l) => Buffer.byteLength(l, 'utf8') + 1);
          let currentBytes = lineSizes.reduce((a, b) => a + b, 0);
          let startIdx = 0;

          while (currentBytes > targetBytes && startIdx < lines.length - 1) {
            currentBytes -= lineSizes[startIdx];
            startIdx += 1;
          }

          const kept = lines.slice(startIdx);
          combined = kept.join('\n') + '\n';
          totalBytes = Buffer.byteLength(combined, 'utf8');
          this.storageStats.entryCount = kept.length;
          this.storageStats.rolloverCount += 1;
        }

        await file.write(combined);
        this.storageStats.sizeBytes = totalBytes;
        this.emit();
      }
    } catch (err) {
      console.warn('Failed to flush debug logs:', err);
    } finally {
      this.flushInFlight = false;
    }
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

export const debugLogger = new DebugLogger();
