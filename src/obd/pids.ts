import { ObdPidReading } from '../types/obd';

interface PidDefinition {
  name: string;
  unit?: string;
  decode: (bytes: number[]) => number | string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const MODE01_PIDS: Record<string, PidDefinition> = {
  '01': {
    name: 'Monitor Status Since DTCs Cleared',
    decode: (b) => {
      if (b.length < 1) return null;
      const milOn = (b[0] & 0x80) !== 0;
      const dtcCount = b[0] & 0x7f;
      return `MIL ${milOn ? 'ON' : 'OFF'}, DTCs: ${dtcCount}`;
    },
  },
  '04': {
    name: 'Calculated Engine Load',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2((b[0] * 100) / 255) : null),
  },
  '05': {
    name: 'Engine Coolant Temperature',
    unit: '°C',
    decode: (b) => (b.length >= 1 ? b[0] - 40 : null),
  },
  '06': {
    name: 'Short Term Fuel Trim (Bank 1)',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2(((b[0] - 128) * 100) / 128) : null),
  },
  '07': {
    name: 'Long Term Fuel Trim (Bank 1)',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2(((b[0] - 128) * 100) / 128) : null),
  },
  '08': {
    name: 'Short Term Fuel Trim (Bank 2)',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2(((b[0] - 128) * 100) / 128) : null),
  },
  '09': {
    name: 'Long Term Fuel Trim (Bank 2)',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2(((b[0] - 128) * 100) / 128) : null),
  },
  '0A': {
    name: 'Fuel Pressure',
    unit: 'kPa',
    decode: (b) => (b.length >= 1 ? b[0] * 3 : null),
  },
  '0B': {
    name: 'Intake Manifold Absolute Pressure',
    unit: 'kPa',
    decode: (b) => (b.length >= 1 ? b[0] : null),
  },
  '0C': {
    name: 'Engine RPM',
    unit: 'rpm',
    decode: (b) => (b.length >= 2 ? round2((256 * b[0] + b[1]) / 4) : null),
  },
  '0D': {
    name: 'Vehicle Speed',
    unit: 'km/h',
    decode: (b) => (b.length >= 1 ? b[0] : null),
  },
  '0E': {
    name: 'Timing Advance',
    unit: '°',
    decode: (b) => (b.length >= 1 ? round2(b[0] / 2 - 64) : null),
  },
  '0F': {
    name: 'Intake Air Temperature',
    unit: '°C',
    decode: (b) => (b.length >= 1 ? b[0] - 40 : null),
  },
  '10': {
    name: 'MAF Air Flow Rate',
    unit: 'g/s',
    decode: (b) => (b.length >= 2 ? round2((256 * b[0] + b[1]) / 100) : null),
  },
  '11': {
    name: 'Throttle Position',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2((b[0] * 100) / 255) : null),
  },
  '1C': {
    name: 'OBD Standards',
    decode: (b) => (b.length >= 1 ? `0x${b[0].toString(16).toUpperCase().padStart(2, '0')}` : null),
  },
  '1F': {
    name: 'Run Time Since Engine Start',
    unit: 's',
    decode: (b) => (b.length >= 2 ? 256 * b[0] + b[1] : null),
  },
  '21': {
    name: 'Distance Traveled With MIL On',
    unit: 'km',
    decode: (b) => (b.length >= 2 ? 256 * b[0] + b[1] : null),
  },
  '22': {
    name: 'Fuel Rail Pressure (Vacuum)',
    unit: 'kPa',
    decode: (b) => (b.length >= 2 ? round2((256 * b[0] + b[1]) * 0.079) : null),
  },
  '23': {
    name: 'Fuel Rail Gauge Pressure',
    unit: 'kPa',
    decode: (b) => (b.length >= 2 ? (256 * b[0] + b[1]) * 10 : null),
  },
  '2C': {
    name: 'Commanded EGR',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2((b[0] * 100) / 255) : null),
  },
  '2E': {
    name: 'Commanded Evaporative Purge',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2((b[0] * 100) / 255) : null),
  },
  '2F': {
    name: 'Fuel Tank Level Input',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2((b[0] * 100) / 255) : null),
  },
  '30': {
    name: 'Warm-ups Since Codes Cleared',
    unit: 'count',
    decode: (b) => (b.length >= 1 ? b[0] : null),
  },
  '31': {
    name: 'Distance Since Codes Cleared',
    unit: 'km',
    decode: (b) => (b.length >= 2 ? 256 * b[0] + b[1] : null),
  },
  '33': {
    name: 'Absolute Barometric Pressure',
    unit: 'kPa',
    decode: (b) => (b.length >= 1 ? b[0] : null),
  },
  '3C': {
    name: 'Catalyst Temperature (Bank 1, Sensor 1)',
    unit: '°C',
    decode: (b) => (b.length >= 2 ? round2((256 * b[0] + b[1]) / 10 - 40) : null),
  },
  '3D': {
    name: 'Catalyst Temperature (Bank 2, Sensor 1)',
    unit: '°C',
    decode: (b) => (b.length >= 2 ? round2((256 * b[0] + b[1]) / 10 - 40) : null),
  },
  '42': {
    name: 'Control Module Voltage',
    unit: 'V',
    decode: (b) => (b.length >= 2 ? round2((256 * b[0] + b[1]) / 1000) : null),
  },
  '43': {
    name: 'Absolute Load Value',
    unit: '%',
    decode: (b) => (b.length >= 2 ? round2(((256 * b[0] + b[1]) * 100) / 255) : null),
  },
  '44': {
    name: 'Commanded Air-Fuel Equivalence Ratio',
    unit: 'λ',
    decode: (b) => (b.length >= 2 ? round2(((256 * b[0] + b[1]) * 2) / 65536) : null),
  },
  '45': {
    name: 'Relative Throttle Position',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2((b[0] * 100) / 255) : null),
  },
  '46': {
    name: 'Ambient Air Temperature',
    unit: '°C',
    decode: (b) => (b.length >= 1 ? b[0] - 40 : null),
  },
  '49': {
    name: 'Accelerator Pedal Position D',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2((b[0] * 100) / 255) : null),
  },
  '4A': {
    name: 'Accelerator Pedal Position E',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2((b[0] * 100) / 255) : null),
  },
  '4C': {
    name: 'Commanded Throttle Actuator',
    unit: '%',
    decode: (b) => (b.length >= 1 ? round2((b[0] * 100) / 255) : null),
  },
  '4D': {
    name: 'Time Run With MIL On',
    unit: 'min',
    decode: (b) => (b.length >= 2 ? 256 * b[0] + b[1] : null),
  },
  '4E': {
    name: 'Time Since Trouble Codes Cleared',
    unit: 'min',
    decode: (b) => (b.length >= 2 ? 256 * b[0] + b[1] : null),
  },
  '51': {
    name: 'Fuel Type',
    decode: (b) => (b.length >= 1 ? `Code ${b[0]}` : null),
  },
  '5C': {
    name: 'Engine Oil Temperature',
    unit: '°C',
    decode: (b) => (b.length >= 1 ? b[0] - 40 : null),
  },
  '5E': {
    name: 'Engine Fuel Rate',
    unit: 'L/h',
    decode: (b) => (b.length >= 2 ? round2((256 * b[0] + b[1]) / 20) : null),
  },
  A6: {
    name: 'Odometer',
    unit: 'km',
    decode: (b) =>
      b.length >= 4
        ? Math.round(((b[0] * 16777216 + b[1] * 65536 + b[2] * 256 + b[3]) / 10) * 10) / 10
        : null,
  },
};

export const PID_SUPPORT_GROUPS = ['00', '20', '40', '60', '80', 'A0', 'C0'] as const;

export function cleanHexResponse(raw: string): string {
  return raw
    .replace(/SEARCHING\.\.\./gi, '')
    .replace(/NO DATA/gi, '')
    .replace(/STOPPED/gi, '')
    .replace(/UNABLE TO CONNECT/gi, '')
    .replace(/BUS INIT[^A-F0-9]*/gi, '')
    .replace(/[^0-9A-Fa-f]/g, '')
    .toUpperCase();
}

export function extractMode01DataBytes(raw: string, pidHex: string): number[] | null {
  const cleaned = cleanHexResponse(raw);
  const header = `41${pidHex.toUpperCase()}`;
  const idx = cleaned.indexOf(header);
  if (idx === -1) return null;

  const dataHex = cleaned.slice(idx + header.length);
  if (dataHex.length < 2) return null;

  const bytes: number[] = [];
  for (let i = 0; i + 1 < dataHex.length; i += 2) {
    const byte = parseInt(dataHex.slice(i, i + 2), 16);
    if (!Number.isNaN(byte)) {
      bytes.push(byte);
    }
  }
  return bytes;
}

/**
 * Parses a Mode 01 supported-PID bitmask response (e.g., 0100, 0120, 0140...)
 * Returns the list of supported PID hex strings and whether the next block is supported.
 */
export function parseSupportedPidsBitmask(
  raw: string,
  basePidHex: string
): { pids: string[]; hasNextGroup: boolean } {
  const bytes = extractMode01DataBytes(raw, basePidHex);
  if (!bytes || bytes.length < 4) {
    return { pids: [], hasNextGroup: false };
  }

  const baseNum = parseInt(basePidHex, 16);
  const pids: string[] = [];
  let hasNextGroup = false;

  for (let byteIdx = 0; byteIdx < 4; byteIdx++) {
    const byteVal = bytes[byteIdx];
    for (let bit = 0; bit < 8; bit++) {
      const isSet = (byteVal & (1 << (7 - bit))) !== 0;
      if (!isSet) continue;

      const offset = byteIdx * 8 + bit + 1;
      const pidNum = baseNum + offset;
      const pidHex = pidNum.toString(16).toUpperCase().padStart(2, '0');

      if (offset === 32) {
        hasNextGroup = true;
      } else {
        pids.push(pidHex);
      }
    }
  }

  return { pids, hasNextGroup };
}

export function decodeMode01Pid(pidHex: string, raw: string): ObdPidReading {
  const normalizedPid = pidHex.toUpperCase().padStart(2, '0');
  const def = MODE01_PIDS[normalizedPid];
  const bytes = extractMode01DataBytes(raw, normalizedPid);

  let value: number | string | null = null;
  if (bytes && def) {
    value = def.decode(bytes);
  } else if (bytes && bytes.length > 0) {
    value = bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  }

  return {
    pid: normalizedPid,
    name: def ? def.name : `PID 0x${normalizedPid}`,
    raw: raw.trim(),
    value,
    unit: def?.unit,
  };
}

const DTC_PREFIXES = ['P', 'C', 'B', 'U'] as const;

/**
 * Decodes Mode 03 (header 43) or Mode 07 (header 47) DTC responses.
 * Splits multi-ECU responses line-by-line and handles CAN ISO 15765-4 format
 * (where `4300` means 0 DTCs, and `43 <count> <dtc1> <dtc2>...` has a 1-byte count prefix).
 */
export function parseDtcs(raw: string, responseHeader: '43' | '47'): string[] {
  const lines = raw.split(/[\r\n]+/);
  const dtcs: string[] = [];

  for (const line of lines) {
    const cleaned = cleanHexResponse(line);
    if (!cleaned || cleaned.length < 4) continue;

    const headerIdx = cleaned.indexOf(responseHeader);
    if (headerIdx === -1) continue;

    let payload = cleaned.slice(headerIdx + 2);
    // CAN "no DTCs" response: e.g. 4300 or 430000
    if (payload.length < 4 || /^0+$/.test(payload)) continue;

    // CAN ISO 15765-4 includes a 1-byte DTC count before 2-byte DTC pairs (length = 2 + 4*N)
    if (payload.length >= 6 && payload.length % 4 === 2) {
      const count = parseInt(payload.slice(0, 2), 16);
      if (count === 0) continue;
      payload = payload.slice(2);
    }

    for (let i = 0; i + 3 < payload.length; i += 4) {
      const chunk = payload.slice(i, i + 4);
      if (chunk === '0000') continue;

      const firstNibble = parseInt(chunk[0], 16);
      if (Number.isNaN(firstNibble)) continue;

      const prefix = DTC_PREFIXES[(firstNibble >> 2) & 0x03];
      const secondChar = (firstNibble & 0x03).toString(16).toUpperCase();
      const code = `${prefix}${secondChar}${chunk.slice(1)}`;

      if (!dtcs.includes(code)) {
        dtcs.push(code);
      }
    }
  }

  return dtcs;
}

/**
 * Attempts to decode Mode 09 PID 02 (VIN) ASCII bytes from an ELM327 response.
 */
export function parseVin(raw: string): string | undefined {
  const cleaned = cleanHexResponse(raw);
  const markerIdx = cleaned.indexOf('490201');
  const hexPayload = markerIdx !== -1 ? cleaned.slice(markerIdx + 6) : cleaned;
  if (hexPayload.length < 34) return undefined;

  let ascii = '';
  for (let i = 0; i + 1 < hexPayload.length; i += 2) {
    const code = parseInt(hexPayload.slice(i, i + 2), 16);
    if (code >= 48 && code <= 90) {
      ascii += String.fromCharCode(code);
    }
  }
  const trimmed = ascii.replace(/[^A-HJ-NPR-Z0-9]/g, '');
  return trimmed.length >= 11 ? trimmed.slice(0, 17) : undefined;
}
