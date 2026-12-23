export interface DiscoveredDevice {
  id: string;
  name: string | null;
  localName: string | null;
  rssi: number | null;
  isLikelyObd: boolean;
}

export interface ObdPidReading {
  pid: string;
  name: string;
  raw: string;
  value: number | string | null;
  unit?: string;
}

export interface ObdAdapterInfo {
  elmVersion?: string;
  protocol?: string;
  batteryVoltage?: string;
  vin?: string;
}

export interface ObdReadingDump {
  id: string;
  timestamp: string;
  epochMs: number;
  deviceName: string;
  deviceId: string;
  simulated?: boolean;
  adapterInfo: ObdAdapterInfo;
  supportedPids: string[];
  activeDtcs: string[];
  pendingDtcs: string[];
  pids: Record<string, ObdPidReading>;
  rawDump: Record<string, string>;
  durationMs: number;
}

export interface StorageStats {
  readingCount: number;
  sizeBytes: number;
  maxBytes: number;
  prunedCount: number;
}
