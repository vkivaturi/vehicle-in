import { Buffer } from 'buffer';
import { Platform } from 'react-native';
import type { BleManager, Characteristic, Device, Subscription } from 'react-native-ble-plx';
import { debugLogger } from '../debug/debugLogger';
import { DiscoveredDevice, ObdAdapterInfo, ObdPidReading, ObdReadingDump } from '../types/obd';
import {
  decodeMode01Pid,
  parseDtcs,
  parseSupportedPidsBitmask,
  parseVin,
  PID_SUPPORT_GROUPS,
} from './pids';

// Known GATT profiles for Vgate iCar Pro BLE 4.0 (B07K53G7YM) and common ELM327 BLE adapters
const KNOWN_OBD_GATT_PROFILES = [
  {
    name: 'Vgate iCar Pro (18F0)',
    serviceMatch: '18f0',
    notifyMatch: '2af0',
    writeMatch: '2af1',
  },
  {
    name: 'Generic ELM327 BLE (FFF0)',
    serviceMatch: 'fff0',
    notifyMatch: 'fff1',
    writeMatch: 'fff2',
  },
  {
    name: 'Microchip Transparent UART',
    serviceMatch: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
    notifyMatch: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
    writeMatch: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
  },
  {
    name: 'Nordic UART Service',
    serviceMatch: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
    notifyMatch: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
    writeMatch: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
  },
];

const OBD_NAME_PATTERNS = ['vlink', 'v-link', 'vgate', 'icar', 'obd', 'elm327', 'ios-vlink'];

const DEFAULT_FALLBACK_PIDS = [
  '04', '05', '06', '07', '0B', '0C', '0D', '0E', '0F', '10', '11', '1F', '2F', '33', '42', '46',
];

function uuidMatches(uuid: string, target: string): boolean {
  const norm = uuid.toLowerCase();
  const t = target.toLowerCase();
  return norm === t || norm.startsWith(`0000${t}-`) || norm.includes(t);
}

function isLikelyObdDevice(device: Device): boolean {
  const combined = `${device.name ?? ''} ${device.localName ?? ''}`.toLowerCase();
  if (OBD_NAME_PATTERNS.some((p) => combined.includes(p))) {
    return true;
  }
  const uuids = device.serviceUUIDs ?? [];
  return uuids.some(
    (u) => uuidMatches(u, '18f0') || uuidMatches(u, 'fff0') || uuidMatches(u, 'e7810a71')
  );
}

interface GattChannel {
  serviceUuid: string;
  writeCharacteristic: Characteristic;
  notifyCharacteristic: Characteristic;
  profileName: string;
}

class BleObdClient {
  private manager: BleManager | null = null;
  private bleAvailable = false;
  private bleInitError: string | null = null;

  private connectedDevice: Device | null = null;
  private channel: GattChannel | null = null;
  private notifySub: Subscription | null = null;
  private disconnectSub: Subscription | null = null;

  private responseBuffer = '';
  private pendingResolver: ((value: string) => void) | null = null;
  private pendingTimeout: ReturnType<typeof setTimeout> | null = null;
  private commandQueue: Promise<unknown> = Promise.resolve();

  private cachedAdapterInfo: ObdAdapterInfo = {};
  private cachedSupportedPids: string[] = [];
  private pidsDiscoveredFromVehicle = false;

  constructor() {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const blePlx = require('react-native-ble-plx') as typeof import('react-native-ble-plx');
      if (blePlx && blePlx.BleManager) {
        this.manager = new blePlx.BleManager();
        this.bleAvailable = true;
      }
    } catch (err) {
      this.bleAvailable = false;
      this.bleInitError =
        err instanceof Error
          ? err.message
          : 'Native BLE module is unavailable (requires an Expo Development Build).';
    }
  }

  public isBleAvailable(): boolean {
    return this.bleAvailable && this.manager !== null;
  }

  public getBleInitError(): string | null {
    return this.bleInitError;
  }

  public getPidsDiscoveredFromVehicle(): boolean {
    return this.pidsDiscoveredFromVehicle;
  }

  public getConnectedDevice(): { id: string; name: string } | null {
    if (!this.connectedDevice) return null;
    return {
      id: this.connectedDevice.id,
      name: this.connectedDevice.name || this.connectedDevice.localName || 'Vgate iCar Pro',
    };
  }

  public async getBluetoothState(): Promise<string> {
    if (!this.manager) return 'Unavailable';
    try {
      return await this.manager.state();
    } catch {
      return 'Unknown';
    }
  }

  public startScan(
    onDeviceFound: (device: DiscoveredDevice) => void,
    onError: (message: string) => void
  ): void {
    if (!this.manager) {
      onError(
        this.bleInitError ??
          'Bluetooth Low Energy requires an Expo Development Build on a physical device.'
      );
      return;
    }

    const seen = new Map<string, DiscoveredDevice>();

    this.manager.startDeviceScan(null, { allowDuplicates: false }, (error, device) => {
      if (error) {
        onError(error.message || 'BLE scan failed');
        return;
      }
      if (!device) return;

      const likely = isLikelyObdDevice(device);
      // Skip completely unnamed non-OBD beacons to keep the list clean
      if (!device.name && !device.localName && !likely) return;

      const entry: DiscoveredDevice = {
        id: device.id,
        name: device.name ?? null,
        localName: device.localName ?? null,
        rssi: device.rssi ?? null,
        isLikelyObd: likely,
      };

      const prev = seen.get(device.id);
      if (!prev || prev.rssi !== entry.rssi || prev.name !== entry.name) {
        seen.set(device.id, entry);
        onDeviceFound(entry);
      }
    });
  }

  public stopScan(): void {
    if (!this.manager) return;
    try {
      this.manager.stopDeviceScan();
    } catch {
      // ignore
    }
  }

  public async connect(
    deviceId: string,
    onDisconnect?: () => void
  ): Promise<{ adapterInfo: ObdAdapterInfo; supportedPids: string[]; profileName: string }> {
    if (!this.manager) {
      throw new Error('BLE manager is not available.');
    }

    this.stopScan();
    await this.disconnect();

    let device = await this.manager.connectToDevice(deviceId, { timeout: 15000 });
    if (Platform.OS === 'android') {
      try {
        device = await device.requestMTU(247);
      } catch {
        // Optional MTU negotiation on Android
      }
    }
    device = await device.discoverAllServicesAndCharacteristics();

    const channel = await this.resolveGattChannel(device);
    if (!channel) {
      await device.cancelConnection().catch(() => {});
      throw new Error(
        'Could not find compatible OBD-II BLE serial characteristics on this device.'
      );
    }

    this.connectedDevice = device;
    this.channel = channel;
    this.responseBuffer = '';

    this.disconnectSub = this.manager.onDeviceDisconnected(device.id, () => {
      this.cleanupSession();
      onDisconnect?.();
    });

    this.notifySub = device.monitorCharacteristicForService(
      channel.serviceUuid,
      channel.notifyCharacteristic.uuid,
      (error, characteristic) => {
        if (error || !characteristic?.value) return;
        const chunk = Buffer.from(characteristic.value, 'base64').toString('ascii');
        this.handleIncomingData(chunk);
      }
    );

    const { adapterInfo, supportedPids, discoveredFromVehicle } = await this.initializeElm327();
    this.cachedAdapterInfo = adapterInfo;
    this.cachedSupportedPids = supportedPids;
    this.pidsDiscoveredFromVehicle = discoveredFromVehicle;

    return {
      adapterInfo,
      supportedPids,
      profileName: channel.profileName,
    };
  }

  private async resolveGattChannel(device: Device): Promise<GattChannel | null> {
    const services = await device.services();

    // Pass 1: Match known Vgate iCar Pro / ELM327 BLE profiles
    for (const profile of KNOWN_OBD_GATT_PROFILES) {
      const matchedService = services.find((s) => uuidMatches(s.uuid, profile.serviceMatch));
      if (!matchedService) continue;

      const chars = await matchedService.characteristics();
      const notifyChar = chars.find(
        (c) =>
          uuidMatches(c.uuid, profile.notifyMatch) && (c.isNotifiable || c.isIndicatable)
      );
      const writeChar = chars.find(
        (c) =>
          uuidMatches(c.uuid, profile.writeMatch) &&
          (c.isWritableWithResponse || c.isWritableWithoutResponse)
      );

      if (notifyChar && writeChar) {
        return {
          serviceUuid: matchedService.uuid,
          notifyCharacteristic: notifyChar,
          writeCharacteristic: writeChar,
          profileName: profile.name,
        };
      }
    }

    // Pass 2: Dynamic fallback — find any custom service with both notify & write
    for (const service of services) {
      const lower = service.uuid.toLowerCase();
      // Skip Generic Access (1800), Generic Attribute (1801), Device Info (180A)
      if (uuidMatches(lower, '1800') || uuidMatches(lower, '1801') || uuidMatches(lower, '180a')) {
        continue;
      }
      const chars = await service.characteristics();
      const notifyChar = chars.find((c) => c.isNotifiable || c.isIndicatable);
      const writeChar = chars.find((c) => c.isWritableWithResponse || c.isWritableWithoutResponse);
      if (notifyChar && writeChar) {
        return {
          serviceUuid: service.uuid,
          notifyCharacteristic: notifyChar,
          writeCharacteristic: writeChar,
          profileName: `Auto-detected (${service.uuid.slice(0, 8)})`,
        };
      }
    }

    return null;
  }

  private handleIncomingData(chunk: string): void {
    this.responseBuffer += chunk;
    if (this.responseBuffer.includes('>') && this.pendingResolver) {
      const fullResponse = this.responseBuffer.split('>')[0].trim();
      this.responseBuffer = '';
      const resolve = this.pendingResolver;
      this.pendingResolver = null;
      if (this.pendingTimeout) {
        clearTimeout(this.pendingTimeout);
        this.pendingTimeout = null;
      }
      resolve(fullResponse);
    }
  }

  public sendCommand(command: string, timeoutMs = 4000): Promise<string> {
    const task = this.commandQueue.then(() => this.executeCommand(command, timeoutMs));
    this.commandQueue = task.catch(() => {});
    return task;
  }

  private async executeCommand(command: string, timeoutMs: number): Promise<string> {
    if (!this.connectedDevice || !this.channel) {
      throw new Error('OBD device is not connected.');
    }

    this.responseBuffer = '';
    const payload = Buffer.from(`${command.trim()}\r`, 'ascii').toString('base64');

    const responsePromise = new Promise<string>((resolve) => {
      this.pendingResolver = resolve;
      this.pendingTimeout = setTimeout(() => {
        const partial = this.responseBuffer.trim();
        this.responseBuffer = '';
        this.pendingResolver = null;
        this.pendingTimeout = null;
        resolve(partial || 'TIMEOUT');
      }, timeoutMs);
    });

    const { serviceUuid, writeCharacteristic } = this.channel;
    if (writeCharacteristic.isWritableWithoutResponse) {
      await this.connectedDevice.writeCharacteristicWithoutResponseForService(
        serviceUuid,
        writeCharacteristic.uuid,
        payload
      );
    } else {
      await this.connectedDevice.writeCharacteristicWithResponseForService(
        serviceUuid,
        writeCharacteristic.uuid,
        payload
      );
    }

    return responsePromise;
  }

  private async discoverAdditionalPidGroups(initialGroup00Response: string): Promise<string[]> {
    const discoveredPids: string[] = [];
    const first = parseSupportedPidsBitmask(initialGroup00Response, '00');
    for (const pid of first.pids) {
      if (!discoveredPids.includes(pid)) {
        discoveredPids.push(pid);
      }
    }
    if (!first.hasNextGroup) {
      return discoveredPids;
    }

    for (const group of PID_SUPPORT_GROUPS.slice(1)) {
      const resp = await this.sendCommand(`01${group}`, 4000);
      const { pids, hasNextGroup } = parseSupportedPidsBitmask(resp, group);
      for (const pid of pids) {
        if (!discoveredPids.includes(pid)) {
          discoveredPids.push(pid);
        }
      }
      if (!hasNextGroup) break;
    }
    return discoveredPids;
  }

  /**
   * Locks onto the vehicle's OBD-II ECU protocol without triggering ELM327 SEARCHING/STOPPED loops:
   * 1. Fast CAN 11-bit 500k (ATSP6) — locks in <1s on most BS4/BS6 Indian & modern cars
   * 2. Fast CAN 29-bit 500k (ATSP7) — Honda / some Hyundai / Kia / Mahindra ECUs
   * 3. Full Auto-detect (ATSP0) with a generous 15s timeout so ELM327 completes its scan cleanly
   */
  private async lockProtocolAndDiscoverPids(): Promise<{
    discoveredPids: string[];
    protocol: string;
    lastRaw0100: string;
  }> {
    const attempts: { cmd: string; label: string; timeoutMs: number }[] = [
      { cmd: 'ATSP6', label: 'CAN 11-bit 500k (ATSP6)', timeoutMs: 4500 },
      { cmd: 'ATSP7', label: 'CAN 29-bit 500k (ATSP7)', timeoutMs: 4500 },
      { cmd: 'ATSP0', label: 'Auto protocol (ATSP0)', timeoutMs: 15000 },
    ];

    let lastRaw0100 = '';

    for (const attempt of attempts) {
      await this.sendCommand(attempt.cmd, 2500);
      const resp0100 = await this.sendCommand('0100', attempt.timeoutMs);
      lastRaw0100 = resp0100.replace(/\s+/g, ' ').trim();

      const parsed = parseSupportedPidsBitmask(resp0100, '00');
      if (parsed.pids.length > 0) {
        const protocol = (await this.sendCommand('ATDP', 2500)).replace(/\s+/g, ' ').trim();
        const discoveredPids = await this.discoverAdditionalPidGroups(resp0100);
        debugLogger.log(
          'info',
          'obd',
          `ECU locked via ${attempt.label} (${discoveredPids.length} PIDs)`,
          `Protocol: ${protocol}`
        );
        return { discoveredPids, protocol, lastRaw0100 };
      }

      debugLogger.log(
        'warn',
        'obd',
        `${attempt.label} did not lock ECU`,
        `0100 raw: "${lastRaw0100 || 'EMPTY'}"`
      );
    }

    const fallbackProto = (await this.sendCommand('ATDP', 2500)).replace(/\s+/g, ' ').trim();
    return {
      discoveredPids: [],
      protocol: fallbackProto,
      lastRaw0100,
    };
  }

  private async initializeElm327(): Promise<{
    adapterInfo: ObdAdapterInfo;
    supportedPids: string[];
    discoveredFromVehicle: boolean;
  }> {
    const atz = await this.sendCommand('ATZ', 5000);
    // Give ELM327 300ms to finish hardware reset before sending AT config
    await new Promise((r) => setTimeout(r, 300));
    await this.sendCommand('ATE0', 2500); // Echo off
    await this.sendCommand('ATL0', 2500); // Linefeeds off
    await this.sendCommand('ATS0', 2500); // Spaces off (faster, cleaner hex)
    await this.sendCommand('ATH0', 2500); // Headers off

    const elmVersion = (await this.sendCommand('ATI', 2500)) || atz;
    const batteryVoltage = await this.sendCommand('ATRV', 2500);

    // Lock onto ECU protocol & discover supported PIDs BEFORE requesting VIN (0902)
    const { discoveredPids, protocol } = await this.lockProtocolAndDiscoverPids();
    const discoveredFromVehicle = discoveredPids.length > 0;

    let vin: string | undefined;
    if (discoveredFromVehicle) {
      const vinRaw = await this.sendCommand('0902', 4000);
      vin = parseVin(vinRaw);
    }

    return {
      adapterInfo: {
        elmVersion: elmVersion.replace(/\s+/g, ' ').trim(),
        protocol,
        batteryVoltage: batteryVoltage.replace(/\s+/g, ' ').trim(),
        vin,
      },
      supportedPids: discoveredFromVehicle ? discoveredPids : [...DEFAULT_FALLBACK_PIDS],
      discoveredFromVehicle,
    };
  }

  /**
   * Queries ALL available data from the connected OBD-II adapter:
   * - If initial discovery ran while engine was OFF, attempts clean protocol lock before polling
   * - Adapter voltage & protocol
   * - Active (Mode 03) & Pending (Mode 07) DTCs
   * - Every supported Mode 01 PID discovered on this vehicle
   */
  public async dumpAllAvailableData(): Promise<ObdReadingDump> {
    if (!this.connectedDevice) {
      throw new Error('Not connected to an OBD device.');
    }

    const startMs = Date.now();
    const rawDump: Record<string, string> = {};
    const pids: Record<string, ObdPidReading> = {};

    // Auto-lock & discover full vehicle PID list once ECU wakes up (e.g. ignition turned ON)
    if (!this.pidsDiscoveredFromVehicle) {
      const { discoveredPids, protocol, lastRaw0100 } = await this.lockProtocolAndDiscoverPids();
      this.cachedAdapterInfo.protocol = protocol;
      rawDump['0100'] = lastRaw0100;

      if (discoveredPids.length > 0) {
        this.cachedSupportedPids = discoveredPids;
        this.pidsDiscoveredFromVehicle = true;
        if (!this.cachedAdapterInfo.vin) {
          const vinRaw = await this.sendCommand('0902', 3500);
          const vin = parseVin(vinRaw);
          if (vin) {
            this.cachedAdapterInfo.vin = vin;
          }
        }
      } else {
        // ECU not responding (likely ignition OFF or incompatible bus) — skip 16-PID loop to avoid STOPPED cascade
        const voltageRaw = await this.sendCommand('ATRV', 2000);
        rawDump['ATRV'] = voltageRaw;
        rawDump['ATDP'] = protocol;
        const now = Date.now();
        return {
          id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
          timestamp: new Date(now).toISOString(),
          epochMs: now,
          deviceName: this.connectedDevice.name || this.connectedDevice.localName || 'Vgate iCar Pro',
          deviceId: this.connectedDevice.id,
          pidsDiscoveredFromVehicle: false,
          adapterInfo: {
            ...this.cachedAdapterInfo,
            batteryVoltage: voltageRaw.trim() || this.cachedAdapterInfo.batteryVoltage,
            protocol,
          },
          supportedPids: [],
          activeDtcs: [],
          pendingDtcs: [],
          pids,
          rawDump,
          durationMs: now - startMs,
        };
      }
    }

    const voltageRaw = await this.sendCommand('ATRV', 2000);
    rawDump['ATRV'] = voltageRaw;

    const protocolRaw = await this.sendCommand('ATDP', 2000);
    rawDump['ATDP'] = protocolRaw;

    const dtc03Raw = await this.sendCommand('03', 3000);
    rawDump['03'] = dtc03Raw;
    const activeDtcs = parseDtcs(dtc03Raw, '43');

    const dtc07Raw = await this.sendCommand('07', 3000);
    rawDump['07'] = dtc07Raw;
    const pendingDtcs = parseDtcs(dtc07Raw, '47');

    const pidsToQuery =
      this.cachedSupportedPids.length > 0 ? this.cachedSupportedPids : DEFAULT_FALLBACK_PIDS;

    for (const pid of pidsToQuery) {
      const cmd = `01${pid}`;
      const raw = await this.sendCommand(cmd, 3000);
      rawDump[cmd] = raw;
      pids[pid] = decodeMode01Pid(pid, raw);
    }

    const now = Date.now();
    return {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date(now).toISOString(),
      epochMs: now,
      deviceName: this.connectedDevice.name || this.connectedDevice.localName || 'Vgate iCar Pro',
      deviceId: this.connectedDevice.id,
      pidsDiscoveredFromVehicle: this.pidsDiscoveredFromVehicle,
      adapterInfo: {
        ...this.cachedAdapterInfo,
        batteryVoltage: voltageRaw.trim() || this.cachedAdapterInfo.batteryVoltage,
        protocol: protocolRaw.trim() || this.cachedAdapterInfo.protocol,
      },
      supportedPids: pidsToQuery,
      activeDtcs,
      pendingDtcs,
      pids,
      rawDump,
      durationMs: now - startMs,
    };
  }

  private cleanupSession(): void {
    if (this.pendingTimeout) {
      clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }
    this.pendingResolver = null;
    this.responseBuffer = '';
    this.notifySub?.remove();
    this.notifySub = null;
    this.disconnectSub?.remove();
    this.disconnectSub = null;
    this.channel = null;
    this.connectedDevice = null;
    this.pidsDiscoveredFromVehicle = false;
  }

  public async disconnect(): Promise<void> {
    const dev = this.connectedDevice;
    this.cleanupSession();
    if (dev) {
      try {
        await dev.cancelConnection();
      } catch {
        // ignore disconnect errors
      }
    }
  }
}

export const bleObdClient = new BleObdClient();

/**
 * Generates a realistic simulated OBD-II full dump for testing the 30s logger,
 * beep, 10 MB FIFO storage, and iPhone Share Sheet export without a car.
 */
export function generateSimulatedDump(): ObdReadingDump {
  const now = Date.now();
  const rpm = Math.round(750 + Math.random() * 2400);
  const speed = Math.round(Math.random() * 85);
  const coolant = Math.round(82 + Math.random() * 14);
  const load = Math.round((18 + Math.random() * 45) * 10) / 10;
  const throttle = Math.round((12 + Math.random() * 38) * 10) / 10;
  const fuelLevel = Math.round((55 + Math.random() * 10) * 10) / 10;
  const maf = Math.round((3.2 + Math.random() * 18) * 100) / 100;
  const voltage = Math.round((13.6 + Math.random() * 0.7) * 100) / 100;

  const pids: Record<string, ObdPidReading> = {
    '04': { pid: '04', name: 'Calculated Engine Load', raw: '41044A', value: load, unit: '%' },
    '05': { pid: '05', name: 'Engine Coolant Temperature', raw: '410582', value: coolant, unit: '°C' },
    '0C': { pid: '0C', name: 'Engine RPM', raw: '410C1A2B', value: rpm, unit: 'rpm' },
    '0D': { pid: '0D', name: 'Vehicle Speed', raw: '410D32', value: speed, unit: 'km/h' },
    '0F': { pid: '0F', name: 'Intake Air Temperature', raw: '410F48', value: 32, unit: '°C' },
    '10': { pid: '10', name: 'MAF Air Flow Rate', raw: '411003E8', value: maf, unit: 'g/s' },
    '11': { pid: '11', name: 'Throttle Position', raw: '411138', value: throttle, unit: '%' },
    '2F': { pid: '2F', name: 'Fuel Tank Level Input', raw: '412F99', value: fuelLevel, unit: '%' },
    '42': { pid: '42', name: 'Control Module Voltage', raw: '414235E8', value: voltage, unit: 'V' },
  };

  return {
    id: `${now}-sim`,
    timestamp: new Date(now).toISOString(),
    epochMs: now,
    deviceName: 'Vgate iCar Pro (Simulated)',
    deviceId: 'SIM-VGATE-ICAR-PRO',
    simulated: true,
    adapterInfo: {
      elmVersion: 'ELM327 v2.3 (Simulated)',
      protocol: 'AUTO, ISO 15765-4 (CAN 11/500)',
      batteryVoltage: `${voltage}V`,
      vin: 'SIMULATEDVIN00001',
    },
    supportedPids: Object.keys(pids),
    activeDtcs: [],
    pendingDtcs: [],
    pids,
    rawDump: Object.fromEntries(Object.entries(pids).map(([k, v]) => [`01${k}`, v.raw])),
    durationMs: 120,
  };
}
