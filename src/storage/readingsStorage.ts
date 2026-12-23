import { Buffer } from 'buffer';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { ObdReadingDump, StorageStats } from '../types/obd';

export const MAX_STORAGE_BYTES = 10 * 1024 * 1024; // 10 MB

const STORE_FILENAME = 'obd-readings.jsonl';

function getStoreFile(): File {
  return new File(Paths.document, STORE_FILENAME);
}

async function readAllLines(): Promise<string[]> {
  const file = getStoreFile();
  if (!file.exists) {
    return [];
  }
  const content = await file.text();
  if (!content.trim()) {
    return [];
  }
  return content.split('\n').filter((line) => line.trim().length > 0);
}

/**
 * Appends a reading dump to local storage.
 * If total stored size exceeds 10 MB, deletes the oldest readings first until <= 10 MB.
 */
export async function appendReading(
  reading: ObdReadingDump
): Promise<StorageStats> {
  const file = getStoreFile();
  const lines = await readAllLines();
  const newLine = JSON.stringify(reading);
  lines.push(newLine);

  // Measure byte size of each line (+1 byte for '\n')
  const lineSizes = lines.map((l) => Buffer.byteLength(l, 'utf8') + 1);
  let totalBytes = lineSizes.reduce((acc, s) => acc + s, 0);

  let prunedCount = 0;
  let startIndex = 0;

  while (totalBytes > MAX_STORAGE_BYTES && startIndex < lines.length - 1) {
    totalBytes -= lineSizes[startIndex];
    startIndex += 1;
    prunedCount += 1;
  }

  const keptLines = startIndex > 0 ? lines.slice(startIndex) : lines;
  const serialized = keptLines.join('\n') + '\n';
  await file.write(serialized);

  const finalSize = Buffer.byteLength(serialized, 'utf8');
  return {
    readingCount: keptLines.length,
    sizeBytes: finalSize,
    maxBytes: MAX_STORAGE_BYTES,
    prunedCount,
  };
}

export async function getStorageOverview(recentLimit = 10): Promise<{
  stats: StorageStats;
  recentReadings: ObdReadingDump[];
}> {
  const file = getStoreFile();
  if (!file.exists) {
    return {
      stats: {
        readingCount: 0,
        sizeBytes: 0,
        maxBytes: MAX_STORAGE_BYTES,
        prunedCount: 0,
      },
      recentReadings: [],
    };
  }

  const lines = await readAllLines();
  const sizeBytes = file.size;
  const recentReadings: ObdReadingDump[] = [];

  const sliceStart = Math.max(0, lines.length - recentLimit);
  for (let i = lines.length - 1; i >= sliceStart; i--) {
    try {
      recentReadings.push(JSON.parse(lines[i]) as ObdReadingDump);
    } catch {
      // skip malformed line
    }
  }

  return {
    stats: {
      readingCount: lines.length,
      sizeBytes,
      maxBytes: MAX_STORAGE_BYTES,
      prunedCount: 0,
    },
    recentReadings,
  };
}

export async function clearAllReadings(): Promise<StorageStats> {
  const file = getStoreFile();
  if (file.exists) {
    file.delete();
  }
  return {
    readingCount: 0,
    sizeBytes: 0,
    maxBytes: MAX_STORAGE_BYTES,
    prunedCount: 0,
  };
}

/**
 * Exports all stored readings as a single JSON file and opens the native iOS/Android
 * Share Sheet (WhatsApp, Mail, AirDrop, Files, etc.).
 */
export async function exportReadingsFile(): Promise<{
  fileName: string;
  readingCount: number;
  sizeBytes: number;
}> {
  const lines = await readAllLines();
  if (lines.length === 0) {
    throw new Error('No readings stored yet to export.');
  }

  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('Native sharing is not available on this device.');
  }

  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fileName = `vehicle-obd-readings-${stamp}.json`;
  const exportFile = new File(Paths.cache, fileName);

  // Build valid single-file JSON payload directly from stored JSONL lines
  const header = `{\n  "exportedAt": "${now.toISOString()}",\n  "readingCount": ${lines.length},\n  "readings": [\n`;
  const body = lines.join(',\n');
  const footer = '\n  ]\n}\n';
  const fullJson = header + body + footer;

  await exportFile.write(fullJson);

  await Sharing.shareAsync(exportFile.uri, {
    mimeType: 'application/json',
    UTI: 'public.json',
    dialogTitle: 'Export Vehicle OBD Readings',
  });

  return {
    fileName,
    readingCount: lines.length,
    sizeBytes: Buffer.byteLength(fullJson, 'utf8'),
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
