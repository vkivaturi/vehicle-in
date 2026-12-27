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

## 5. Intelligent Voice Eco-Driving Coach & Diagnostic Assistant (Hackathon & Roadmap Architecture)

To turn raw real-time OBD-II telemetry into immediate fuel savings and hands-free vehicle insights, the application introduces a **6-layer Voice & Coaching Architecture** delivering two primary end-to-end capabilities:

### 5.1 Core Capabilities
1. **Real-Time Fuel-Saving Driving Coach (5-Minute Sliding Window + On-Tap Sarvam Audio)**
   - Continuously analyzes live OBD-II telemetry (RPM, speed, throttle position, engine load, MAF air flow, coolant temp, fuel trims, and idling duration) over a **rolling 5-minute window**.
   - Evaluates **user-configurable Monitor Rules** locally on schedule (default every 1 minute, zero cloud cost) to detect harsh acceleration, high-RPM late upshifting, excessive stationary idling, engine overheating, and rich fuel trims, estimating fuel/cost impact (₹).
   - Speaks concise, actionable coaching suggestions on demand (when the driver taps **Play tip** in the split Drive hero or a tip's Play button) in **11 Indian languages** (`en-IN`, `hi-IN`, `ta-IN`, `te-IN`, `kn-IN`, `mr-IN`, `bn-IN`, `od-IN`, `gu-IN`, `ml-IN`, `pa-IN`) via **Sarvam Translate (`mayura:v1`)** + **Sarvam Bulbul TTS (`bulbul:v3`)**.
2. **Hold-to-Ask Conversational Vehicle Insights Q&A (Dynamic SQLite + Text-to-SQL on 100% Sarvam AI)**
   - Buffers the first **5 OBD readings** from the connected vehicle to automatically discover all vehicle-supported PIDs, then dynamically builds two local SQLite tables (`expo-sqlite`): **`obd_readings`** (data) and **`obd_schema_metadata`** (column catalog, units, and descriptions).
   - Drivers press and hold **Hold to ask** in the Coach tab to ask any question about their vehicle or trip in Indian languages or English (average speed, max RPM, coolant temp, fuel trims/emissions, battery voltage, idling, fault codes, etc.).
   - **Token-Optimized & Deterministic:** **Sarvam Saaras STT (`saaras:v4`)** transcribes speech; **Sarvam Chat LLM (`sarvam-105b-conversations`)** sees **only `obd_schema_metadata`** (never raw rows), forms a read-only SQLite `SELECT` query, executes it deterministically via **`run_obd_sql_query`**, and speaks the concise result back via **Sarvam Translate (`mayura:v1`)** + **Bulbul TTS (`bulbul:v3`)** — all powered by a **single Sarvam API key**.
3. **OpenStreetMap Fuel Heatmap, Traffic-Signal Idling Zones & Proactive Geofence Alerts (`Map` Tab)**
   - Renders an interactive **OpenStreetMap (Leaflet)** view showing **color-coded fuel-efficiency route polylines** (`≥15 km/L` green, `10–15` amber, `<10` red, idling blue), **geotagged alert hotspots** (150 m spatial clustering in SQLite `geo_alerts`), and **traffic-signal Idling Zones**.
   - Immediately displays an English proactive recommendation banner and records it in a collapsible **Proximity recommendations** history whenever the vehicle approaches within 200 m of a past hotspot — even when **Auto voice** is OFF.
   - When **Auto voice** is enabled, speaks a **locally cached Sarvam Bulbul WAV alert** (₹0 repeat API cost on daily commute hotspots); tapping any pin or route segment lets the driver hear an on-demand Sarvam voice explanation.
4. **In-App Debugger & Connection Health (`Settings → Developer → Debugger & health`)**
   - Monitors live health (`OK` / `SLOW` / `ERR` / `IDLE`), latency, and error counts across **Bluetooth/OBD Scanner**, **OBD-II ECU Telemetry**, **SQLite**, and all 4 **Sarvam AI** models (`STT`, `Reasoning`, `Translate`, `TTS`).
   - Persists structured debug logs in `debug-logs.jsonl` with automatic **10 MB cap / 1 MB rollover**, category filters, native export, and Clear action.

### 5.2 Layered Application Architecture

| Layer | Responsibility | Implementation Stack |
| :--- | :--- | :--- |
| **1. Monitoring Layer** | Maintains a rolling **5-minute sliding window** of OBD-II readings, computes Eco Score / km/L / ₹ wasted, and evaluates user-configurable static rules (`Settings → Monitor rules`). | Local TypeScript (`src/coach/monitors/`) — deterministic, zero-latency, 100% on-device. |
| **2. Modular Tool Registry** | Exposes structured, self-contained OBD calculation functions to the Reasoning LLM. Ships with `get_average_speed_last_5_min` and is designed to plug in new tools cleanly. | Local TypeScript (`src/coach/tools/`). |
| **3. Reasoning Layer** | Combines **static eco-driving rules** (Feature 1) with **Sarvam Chat LLM (`sarvam-105b-conversations`)** tool-calling (Feature 2) + **Sarvam Translate (`mayura:v1`)** localization. | Official `sarvamai` SDK (`sarvamai/chat`, `sarvamai/text`) (`src/coach/reasoning/`). |
| **4. Scheduler Layer** | Manages local periodic insight checks (`30 s` / `1 min` / `2 min` / `5 min`), priority queue, cooldowns, and serialized audio playback. | Local TypeScript (`src/coach/scheduler/`). |
| **5. Text-to-Speech (TTS) Layer** | Synthesizes natural multilingual Indian-language speech across 11 languages (including Bengali & Odia) and plays WAV audio cleanly through speakers / car Bluetooth. | Official `sarvamai/textToSpeech` (`bulbul:v3`) + `expo-audio` (`src/coach/tts/`). |
| **6. Speech-to-Text (STT) Layer** | Captures Hold-to-Ask voice queries via microphone (`expo-audio` `useAudioRecorder`) and transcribes multilingual/code-mixed speech. | Official `sarvamai/speechToText` (`saaras:v4`) + `expo-audio` (`src/coach/stt/`). |
| **7. Orchestrator Layer** | Central coordinator managing OBD ingestion, 5-minute window evaluation, Hold-to-Ask voice Q&A turns, and reactive UI snapshots. | `CoachOrchestrator` (`src/coach/orchestrator/`). |

### 5.3 Implementation Phasing
- **Phase 1 (Completed):** Colour Block UI (Drive split hero, Readings, Reading Detail, Coach, Settings + Monitor Rules sub-page), 5-minute sliding window monitors, configurable rules, and manual-tap Sarvam Bulbul TTS across 11 Indian languages.
- **Phase 2 (Completed):** **Hold-to-Ask** voice Q&A powered end-to-end by a single Sarvam API key (`Saaras v4` STT → `sarvam-105b-conversations` Text-to-SQL over dynamic `expo-sqlite` `obd_schema_metadata` → `Mayura` Translate → `Bulbul v3` TTS).
- **Phase 3 (Completed):** **OpenStreetMap `Map` tab** (color-coded km/L route heatmap, 150 m clustered geotagged hotspots & Idling Zones, proactive geofence English recommendations + collapsible history + cached Auto-Voice Sarvam alerts) and **In-App Debugger & Health** screen (10 MB / 1 MB rollover logs across BLE, OBD, SQLite, and Sarvam AI).
- **Future Directions:** Trip segmentation, manufacturer-specific extended PIDs (Mode 22), Apple CarPlay (`Driving Task` entitlement), and drop-in migration to **Sarvam Edge** on-device runtimes.
