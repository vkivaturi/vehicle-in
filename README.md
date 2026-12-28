# Vehicle OBD (`vehicle-in`) — Eco-Driving Voice Coach Powered by Sarvam AI

> **Sarvam AI Year-End Hackathon — "Save More Money" Track**  
> Real-time OBD-II vehicle diagnostics, 5-minute sliding-window fuel-saving coaching, hands-free multilingual Voice Q&A (Dynamic SQLite + Text-to-SQL), and OpenStreetMap fuel heatmaps & proactive geofence alerts — powered end-to-end by **Sarvam AI** in **11 Indian languages**.

**Quick Links:** [Developer Guide (Build, Test & Run)](./developer.md) · [Technical Design Document](./tech_design.md)

---

## 1. Product Vision

**Vehicle OBD (`vehicle-in`)** is an offline-first mobile application (iOS-first, built with Expo / React Native) that connects to a vehicle's OBD-II port over Bluetooth Low Energy (BLE), continuously captures comprehensive live vehicle telemetry and GPS location while driving, stores readings reliably on-device, and turns raw engine data into **immediate fuel-saving coaching and hands-free vehicle insights in Indian languages** powered by **Sarvam AI**.

---

## 2. Target Platform & Hardware

- **Mobile Platform**: iOS standalone app (built with Expo / React Native; Android-compatible architecture) featuring a 5-tab **Colour Block** UI (`Drive`, `Map`, `Readings`, `Coach`, `Settings`).
- **Offline-First Telemetry**: Designed to run in a vehicle with **no internet connection**, no Wi-Fi, and no cloud dependency for OBD-II logging, GPS tracking, local SQLite storage, and rule evaluation; Sarvam AI cloud APIs are invoked on-demand for multilingual speech and Q&A.
- **OBD-II Hardware**: Tested in-car with **Vgate iCar Pro Bluetooth 4.0 BLE** (`ELM327 v2.3`), supporting standard ELM327 BLE GATT profiles (`18F0`/`2AF0`/`2AF1`, `FFF0`/`FFF1`/`FFF2`, Microchip/Nordic UART, plus automatic GATT serial discovery).

---

## 3. Core Capabilities

### 3.1 Intelligent Voice Eco-Driving Coach & Diagnostic Assistant (Powered by Sarvam AI)

Using a **single Sarvam AI API key**, the app integrates all four Sarvam AI capabilities — **Saaras v4 (STT)**, **Sarvam Chat (`sarvam-105b-conversations`)**, **Mayura v1 (Translate)**, and **Bulbul v3 (TTS)** — across **11 Indian languages** (`en-IN`, `hi-IN`, `ta-IN`, `te-IN`, `kn-IN`, `mr-IN`, `bn-IN`, `od-IN`, `gu-IN`, `ml-IN`, `pa-IN`).

1. **Real-Time Fuel-Saving Driving Coach (5-Minute Sliding Window + On-Tap Sarvam Audio)**
   - Continuously analyzes live OBD-II telemetry (RPM, speed, throttle position, engine load, MAF air flow, coolant temp, fuel trims, and idling duration) over a **rolling 5-minute window**.
   - Computes live **Eco Score (0–100)**, real-time mileage (**km/L**), idling duration, and estimated fuel cost wasted (**₹**).
   - Evaluates **user-configurable Monitor Rules** (`Settings → Voice coach → Monitor rules`) locally on schedule (default every 1 minute, zero cloud cost) to detect high-RPM late upshifting, harsh acceleration, excessive stationary idling, engine overheating, and rich fuel trims.
   - Speaks concise, actionable coaching suggestions on demand (when the driver taps **Play tip** in the split Drive hero or a tip's Play button) via **Sarvam Translate (`mayura:v1`)** + **Sarvam Bulbul TTS (`bulbul:v3`)**.
   - **Reliability Guardrails**: All Sarvam API calls enforce a strict **5-second timeout**, and a global non-queuing **10-second UI lock** prevents duplicate taps from piling up when cellular connectivity is slow.

2. **Hold-to-Ask Conversational Vehicle Insights Q&A (Dynamic SQLite + Text-to-SQL)**
   - Buffers the first **5 OBD readings** from the connected vehicle to automatically discover all vehicle-supported PIDs, then dynamically creates two local SQLite tables (`expo-sqlite`, WAL mode): **`obd_readings`** (telemetry rows) and **`obd_schema_metadata`** (column catalog, units, and descriptions).
   - Drivers press and hold **Hold to ask** in the `Coach` tab to ask any question about their vehicle or trip in Indian languages or English (e.g., *"What is my average speed?"*, *"Is my car polluting?"*, *"What was my max RPM?"*, *"How long did I idle?"*, *"Any engine fault codes?"*).
   - **Token-Optimized & Deterministic**: **Sarvam Saaras STT (`saaras:v4`)** transcribes speech → **Sarvam Chat LLM (`sarvam-105b-conversations`)** sees **only `obd_schema_metadata`** (never raw rows), generates a read-only SQLite `SELECT` query, executes it deterministically via **`run_obd_sql_query`**, and speaks the concise answer back via **Sarvam Translate (`mayura:v1`)** + **Bulbul TTS (`bulbul:v3`)**.

3. **OpenStreetMap Fuel Heatmap, Traffic-Signal Idling Zones & Proactive Geofence Alerts (`Map` Tab)**
   - Renders an interactive **OpenStreetMap (Leaflet)** view showing **color-coded fuel-efficiency route polylines** (`≥15 km/L` green, `10–15 km/L` amber, `<10 km/L` red, idling blue), **geotagged alert hotspots** (150 m spatial clustering in SQLite `geo_alerts`), and **traffic-signal Idling Zones**.
   - Immediately displays an English proactive recommendation banner and records it in a collapsible **Proximity recommendations** history whenever the vehicle approaches within 200 m of a past hotspot — even when **Auto voice** is OFF.
   - When **Auto voice** is enabled, speaks a **locally cached Sarvam Bulbul WAV alert** (₹0 repeat API cost on daily commute hotspots); tapping any pin or route segment lets the driver hear an on-demand Sarvam voice explanation.
   - Includes a **Clear alerts & map history** action to reset saved map hotspots, proximity recommendations, and route history.

4. **In-App Debugger & Connection Health (`Settings → Developer → Debugger & health`)**
   - Monitors live health (`OK` / `SLOW` / `ERR` / `IDLE`), latency, and error counts across **Bluetooth/OBD Scanner**, **OBD-II ECU Telemetry**, **SQLite**, and all 4 **Sarvam AI** models (`STT`, `Reasoning`, `Translate`, `TTS`).
   - Persists structured debug logs in `debug-logs.jsonl` with automatic **10 MB cap / 1 MB rollover**, category filters, native Share Sheet export, and a Clear action.

---

### 3.2 Vehicle Telemetry, Hardware & Offline Capabilities

- **Bluetooth LE Scanning & Auto-Connection**: Scans nearby BLE devices, highlights likely OBD-II adapters (`IOS-Vlink`, `Vgate`, `iCar`, `OBD`, `ELM327`), and connects directly via iOS CoreBluetooth without manual OS pairing. Initializes the ELM327 (`ATZ`, `ATE0`, `ATL0`, `ATS0`, `ATH0`) and uses **CAN-first protocol locking** (`ATSP6` → `ATSP7` → `ATSP0`) to reliably lock onto modern vehicles without `SEARCHING...`/`STOPPED` loops.
- **Full Vehicle Diagnostics Discovery & Capture**: Queries SAE J1979 Mode 01 supported-PID bitmasks (`0100`–`01C0`) to discover **all Mode 01 PIDs supported by the vehicle** (re-discovering automatically when the ECU wakes up). Decodes 40+ standard PIDs — including **Odometer (`A6`)** and **Distance Since DTC Clear (`31`)** — while preserving raw hex for every PID, plus **Mode 03 (Active DTCs)**, **Mode 07 (Pending DTCs)**, **Mode 09 VIN (`0902`)**, **Adapter Battery Voltage (`ATRV`)**, and **Active Protocol (`ATDP`)**.
- **Configurable Periodic Logging (1–60 Seconds)**: Non-overlapping polling loop with presets (`1s`, `5s`, `10s`, `30s`, `60s`), pause/resume, and on-demand **Dump Now**.
- **GPS Geo-Tagging & Background Logging Mode**: Attaches live GPS (`latitude`, `longitude`, `altitude`, `accuracy`, `speedMps`, `heading`) to every reading, with an opt-in **Run in Background** mode (`bluetooth-central`, `location`, `audio`) so logging continues while the phone is locked or running navigation apps.
- **Audio Confirmation Feedback**: Crisp beep (`assets/beep.wav`) on every captured reading, even when the iPhone silent switch is on, mixing cleanly with music and navigation audio.
- **Bounded Local Offline Storage (10 MB FIFO) & Native Export**: Persists readings in `obd-readings.jsonl` (auto-pruning oldest records past 10 MB), includes a **Recent Readings Inspector** with full PID/DTC breakdowns, and packages all readings into a single timestamped `.json` file for native iOS Share Sheet export (`WhatsApp`, `Mail`, `AirDrop`, `Files`).
- **Built-In Demo / Simulator Mode**: Simulates an ELM327 BLE adapter, realistic engine telemetry, and instant desk-demo map routes/hotspots so judges and developers can test the full voice coach, Text-to-SQL Q&A, and geofence alerts without being inside a car.

---

## 4. Layered Application Architecture

| Layer | Responsibility | Implementation Stack |
| :--- | :--- | :--- |
| **1. Monitoring Layer** | Maintains a rolling **5-minute sliding window** of OBD-II readings, computes Eco Score / km/L / ₹ wasted, and evaluates user-configurable static rules (`Settings → Monitor rules`). | Local TypeScript (`src/coach/monitors/`) — deterministic, zero-latency, 100% on-device. |
| **2. Dynamic SQLite & Tool Registry** | Auto-builds `obd_readings` + `obd_schema_metadata` after 5 vehicle readings and exposes strict read-only SQLite `SELECT` execution (`run_obd_sql_query`) to the Reasoning LLM. | `expo-sqlite` (`src/storage/obdSqlStore.ts`) + `ObdToolRegistry` (`src/coach/tools/`). |
| **3. Reasoning & Translation Layer** | Combines **static eco-driving rules** (Feature 1) with **Sarvam Chat LLM (`sarvam-105b-conversations`)** Text-to-SQL tool-calling (Feature 2) + **Sarvam Translate (`mayura:v1`)** localization. | Official `sarvamai` SDK (`sarvamai/chat`, `sarvamai/text`) (`src/coach/reasoning/`) with 5s timeouts. |
| **4. Scheduler & Orchestrator Layer** | Coordinates OBD ingestion, periodic local checks (`30 s` / `1 min` / `2 min` / `5 min`), Hold-to-Ask Q&A turns, geofence proximity alerts, and a global non-queuing **10s UI lock**. | `CoachOrchestrator` & `AnnouncementScheduler` (`src/coach/orchestrator/`, `src/coach/scheduler/`). |
| **5. Text-to-Speech (TTS) Layer** | Synthesizes natural Indian-language speech across 11 languages and plays WAV audio cleanly through speakers / car Bluetooth, with local WAV caching for repeat geofence hotspots. | Official `sarvamai/textToSpeech` (`bulbul:v3`) + `expo-audio` (`src/coach/tts/`). |
| **6. Speech-to-Text (STT) Layer** | Captures Hold-to-Ask voice queries via microphone (`expo-audio` `useAudioRecorder`) and transcribes multilingual/code-mixed speech. | `expo-file-system` native multipart upload → Sarvam `saaras:v4` (`src/coach/stt/`). |
| **7. Map & Diagnostics Layer** | Clusters geotagged fuel/idling hotspots (`geo_alerts`), draws OpenStreetMap km/L route heatmaps, fires proactive proximity alerts, and tracks 7-component health + 10 MB rollover logs. | Leaflet + OpenStreetMap (`src/map/`, `src/screens/MapScreen.tsx`) & `DebugLogger` (`src/debug/`). |

---

## 5. Captured Reading Data Schema (Summary)

Each stored/exported reading record includes:
- **Metadata**: `id`, `timestamp` (ISO-8601), `epochMs`, `durationMs`, `deviceName`, `deviceId`, `simulated`, `pidsDiscoveredFromVehicle`
- **Vehicle & Adapter Info**: `elmVersion`, `protocol`, `batteryVoltage`, `vin`
- **Location**: `latitude`, `longitude`, `altitude`, `accuracy`, `speedMps`, `heading`, `timestamp`
- **Diagnostics**: `activeDtcs[]`, `pendingDtcs[]`, `supportedPids[]`
- **Telemetry**: `pids` (map of decoded `{ pid, name, raw, value, unit }`) and `rawDump` (raw ELM327 command-to-response map)

---

## 6. Implementation Phasing

- **Phase 1 (Completed):** Colour Block UI (Drive split hero, Readings, Reading Detail, Coach, Settings + Monitor Rules sub-page), 5-minute sliding window monitors, configurable rules, and manual-tap Sarvam Bulbul TTS across 11 Indian languages.
- **Phase 2 (Completed):** **Hold-to-Ask** voice Q&A powered end-to-end by a single Sarvam API key (`Saaras v4` STT → `sarvam-105b-conversations` Text-to-SQL over dynamic `expo-sqlite` `obd_schema_metadata` → `Mayura` Translate → `Bulbul v3` TTS).
- **Phase 3 (Completed):** **OpenStreetMap `Map` tab** (color-coded km/L route heatmap, 150 m clustered geotagged hotspots & Idling Zones, proactive geofence English recommendations + collapsible history + cached Auto-Voice Sarvam alerts, clear history), **In-App Debugger & Health** screen (10 MB / 1 MB rollover logs), CAN-first ELM327 protocol lock, Odometer PID `A6`, and 5s API timeout / 10s non-queuing UI lock.
- **Future Directions:** Trip segmentation, manufacturer-specific extended PIDs (Mode 22), Apple CarPlay (`Driving Task` entitlement), and drop-in migration to **Sarvam Edge** on-device runtimes.

---

## 7. Further Documentation

- **[`developer.md`](./developer.md)** — Prerequisites, `.env` setup, running in Expo Go (Demo Mode), building the standalone offline iOS Release app, Vgate iCar Pro BLE guide, project structure, and dev commands.
- **[`tech_design.md`](./tech_design.md)** — Detailed architecture diagrams, module contracts, SQLite schema, BLE protocol locking, and Sarvam AI pipeline internals.
