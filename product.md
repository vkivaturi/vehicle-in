# Vehicle OBD (`vehicle-in`) — Product Overview & Current Capabilities

## 1. Product Vision
**Vehicle OBD** is an offline-first mobile app (iOS-first, built with Expo / React Native) that connects to a vehicle's OBD-II port over Bluetooth Low Energy (BLE), continuously captures comprehensive live vehicle telemetry and GPS location while driving, stores readings reliably on-device, and exports structured diagnostic logs for analysis and insights.

---

## 2. Target Platform & Hardware
- **Mobile Platform**: iOS standalone offline app (built with Expo / React Native; Android-compatible architecture).
- **Offline-First Operation**: Designed to run in a vehicle with **no internet connection**, no Wi-Fi, and no dependency on cloud servers during drives.
- **OBD-II Hardware**: Tested with **Vgate iCar Pro Bluetooth 4.0 BLE** (`ELM327 v2.3`), supporting standard ELM327 BLE GATT profiles (`18F0`/`2AF0`/`2AF1`, `FFF0`/`FFF1`/`FFF2`, Microchip/Nordic UART, plus automatic GATT serial discovery).

---

## 3. Current High-Level Features

### 3.1 Bluetooth LE Scanning & Auto-Connection
- Scans nearby BLE devices and highlights likely OBD-II adapters (`IOS-Vlink`, `Vgate`, `iCar`, `OBD`, `ELM327`, or known OBD GATT UUIDs).
- Connects directly in-app via iOS CoreBluetooth (no manual iOS Bluetooth Settings pairing required).
- Automatically initializes the ELM327 adapter (`ATZ`, `ATE0`, `ATL0`, `ATS0`, `ATH0`, `ATSP0`) and detects the vehicle's OBD-II protocol (e.g., `ISO 15765-4 CAN 11/500`).

### 3.2 Automatic Full Vehicle Diagnostics Discovery & Capture
- Dynamically queries SAE J1979 Mode 01 supported-PID bitmasks (`0100`–`01C0`) to discover **all Mode 01 PIDs supported by the connected vehicle** rather than limiting capture to a static subset.
- Automatically re-discovers all vehicle PIDs and VIN once the ECU wakes up (e.g., if the app connects before the ignition/engine is turned on).
- Captures and decodes 40+ standard Mode 01 sensor metrics (RPM, vehicle speed, engine load, coolant temp, intake air temp, MAF air flow, manifold pressure, throttle position, fuel trims, fuel tank level, barometric pressure, ambient temp, control module voltage, run time, catalyst/oil temps, fuel rate, etc.) while **preserving raw hex responses for every supported PID** (including vehicle-specific or undecoded PIDs).
- Captures **Mode 03 (Active DTCs)** and **Mode 07 (Pending DTCs)** with multi-ECU CAN response parsing, plus **Mode 09 VIN (`0902`)**, **Adapter Battery Voltage (`ATRV`)**, and **Active Protocol (`ATDP`)**.

### 3.3 Configurable Periodic Logging (1–60 Seconds)
- Automatically takes a full OBD-II data dump on a user-configurable interval from **1 second to 60 seconds** (default: 30 seconds), with quick presets (`1s`, `5s`, `10s`, `30s`, `60s`), `−`/`+` steppers, and direct numeric input.
- Uses a non-overlapping polling loop so slow ECU queries never collide on the ELM327 serial bus.
- Supports pausing/resuming auto-logging and triggering an on-demand **Dump Now** reading at any time.

### 3.4 GPS Geo-Tagging
- Continuously tracks device GPS coordinates and attaches a `location` snapshot (`latitude`, `longitude`, `altitude`, `accuracy`, `speedMps`, `heading`, `timestamp`) to every OBD-II reading dump.
- Displays live GPS coordinates in the main screen and recorded coordinates in each reading's detail view.

### 3.5 Background Logging Mode
- Provides an opt-in **Run in Background** toggle so users can lock their iPhone screen or switch to navigation apps (Apple Maps, Google Maps) while driving without interrupting OBD-II + GPS logging.
- Uses iOS background modes (`bluetooth-central`, `location` with `AutomotiveNavigation` activity type, and `audio`).

### 3.6 Audio Confirmation Feedback
- Plays a crisp audible beep (`assets/beep.wav`) whenever a reading dump is captured and saved.
- Works even when the iPhone silent switch is enabled (`playsInSilentMode: true`) and supports background playback when Background Mode is enabled, mixing cleanly with music/navigation audio.

### 3.7 Bounded Local Offline Storage (10 MB FIFO Ring Buffer)
- Persists every reading locally on-device in newline-delimited JSON (`obd-readings.jsonl`).
- Automatically enforces a **10 MB storage cap**, deleting the oldest readings first whenever total stored size exceeds 10 MB.
- Displays live storage consumption (bytes used / 10 MB progress bar), total reading count, count of auto-pruned readings, and a **Clear** action with confirmation.

### 3.8 Recent Readings Inspector (Past 10 Dumps)
- Displays a selectable history list of the **past 10 reading dumps** (newest first) showing timestamp, PID count, RPM, speed, and battery voltage.
- Tapping any reading opens its full detail breakdown: capture duration, protocol, battery voltage, GPS coordinates, active/pending DTCs, and all decoded PID values.

### 3.9 Single-File Native Export & Sharing
- Packages all locally stored readings into a single timestamped `.json` file (`vehicle-obd-readings-YYYY-MM-DDTHH-MM-SS.json`).
- Opens the native iOS Share Sheet (`expo-sharing`) to send or save the file via **WhatsApp, Mail, AirDrop, Files, Messages**, etc.

### 3.10 Built-In Demo / Simulator Mode
- Includes an offline **Demo Mode** that simulates an ELM327 BLE adapter and realistic sensor readings, enabling full end-to-end testing of logging intervals, GPS tagging, audio beep, 10 MB pruning, history inspection, and file export without being inside a vehicle.

---

## 4. Captured Reading Data Schema (Summary)
Each stored/exported reading record includes:
- **Metadata**: `id`, `timestamp` (ISO-8601), `epochMs`, `durationMs`, `deviceName`, `deviceId`, `simulated`, `pidsDiscoveredFromVehicle`
- **Vehicle & Adapter Info**: `elmVersion`, `protocol`, `batteryVoltage`, `vin`
- **Location**: `latitude`, `longitude`, `altitude`, `accuracy`, `speedMps`, `heading`, `timestamp`
- **Diagnostics**: `activeDtcs[]`, `pendingDtcs[]`, `supportedPids[]`
- **Telemetry**: `pids` (map of decoded `{ pid, name, raw, value, unit }`) and `rawDump` (raw ELM327 command-to-response map)

---

## 5. Current Scope Boundaries (Context for Ideation)
Currently, the app focuses purely on **reliable offline data acquisition, local storage, and raw JSON export**. Areas not yet built (potential directions for future ideation) include:
- Trip segmentation (auto-detecting drive start/end, trip summaries, distance, duration, route maps)
- On-device analytics, anomaly detection, and driver/vehicle health insights (fuel efficiency, harsh braking/acceleration, thermal warnings, battery health trends)
- DTC human-readable descriptions, severity ratings, and clearing codes (Mode 04)
- Manufacturer-specific extended PIDs (e.g., Hyundai/Kia UDS Mode 22 PIDs for transmission oil temp, DPF soot/regen, battery SoC, TPMS)
- Real-time gauges/dashboards, alerts/thresholds, multi-vehicle profiles, and optional cloud sync / AI diagnostic chat
