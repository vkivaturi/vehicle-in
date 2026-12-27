# Vehicle OBD (`vehicle-in`) — Technical Design Document

## 1. Overview & Tech Stack

**Vehicle OBD (`vehicle-in`)** is an Expo / React Native mobile application (iOS-first, Android-compatible) that connects to an ELM327 Bluetooth Low Energy (BLE) OBD-II adapter, captures real-time vehicle diagnostics + GPS telemetry into bounded local storage, and powers a **6-layer Voice Eco-Driving Coach & Diagnostic Assistant** using **Sarvam AI** (multilingual Indian-language TTS/Translate/STT) and a **Hybrid Reasoning Layer** (static eco-driving rules + OpenAI LLM skeleton).

### Core Stack
| Area | Technology |
| :--- | :--- |
| **Framework** | Expo SDK 58 (`expo ~58.1.5`), React Native `0.88.2`, React `19.3.0`, TypeScript `6.0.3` (`strict: true`) |
| **BLE / OBD-II** | `react-native-ble-plx` (`^3.5.1`) — CoreBluetooth / Android BLE GATT serial transport |
| **Audio (Beep, TTS, STT)** | `expo-audio` (`~58.0.12`) — `createAudioPlayer`, `setAudioModeAsync` (silent mode + background audio) |
| **Storage & Sharing** | `expo-sqlite` (dynamic `obd_readings`, `obd_schema_metadata` & `geo_alerts` tables), `expo-file-system` (`obd-readings.jsonl`, `debug-logs.jsonl`, `coach-settings.json`, cached TTS WAVs), `expo-sharing`, `buffer` |
| **Maps & Geofencing** | `react-native-webview` + Leaflet.js (`1.9.4`) + OpenStreetMap tiles (`tile.openstreetmap.org` with `osmfr` fallback) + local Haversine geofencing |
| **Diagnostics & Logging** | Persistent `debugLogger` (`debug-logs.jsonl`, 10 MB cap / 1 MB rollover) + live 7-component health registry |
| **Location & Background** | `expo-location`, `expo-task-manager` (`BACKGROUND_LOCATION_TASK`), iOS `UIBackgroundModes: ["bluetooth-central", "location", "audio"]` |
| **AI Voice, Reasoning & Localization** | Official `sarvamai` TypeScript SDK (`sarvamai/chat` `sarvam-105b-conversations`, `sarvamai/speechToText` `saaras:v4`, `sarvamai/text` `mayura:v1`, `sarvamai/textToSpeech` `bulbul:v3`) — single Sarvam API key |
| **Reasoning & Tools** | Local deterministic static monitor rules + Sarvam LLM tool-calling over modular `ObdToolRegistry` (`src/coach/tools/`) |

---

## 2. Repository & Code Structure

```text
vehicle-in/
├── App.tsx                                   # Root screen: BLE scan/connect, polling loop, storage/export, recent dumps, VoiceCoachCard
├── app.json                                  # Expo config, iOS Info.plist permissions & background modes, config plugins
├── package.json                              # Dependencies & scripts
├── tsconfig.json                             # Strict TypeScript config
├── .env.example                              # Template for EXPO_PUBLIC_SARVAM_API_KEY & EXPO_PUBLIC_OPENAI_API_KEY
├── product.md                                # Product overview, capabilities, and implementation phasing
├── tech_design.md                            # This technical design document
├── assets/
│   └── beep.wav                              # Audible confirmation beep played on each OBD reading dump
└── src/
    ├── types/
    │   └── obd.ts                            # Core OBD & storage types (ObdReadingDump, ObdPidReading, GeoCoordinates, StorageStats)
    ├── obd/
    │   ├── bleObdClient.ts                   # BleObdClient singleton (GATT discovery, ELM327 init, Mode 01/03/07/09 polling) + generateSimulatedDump()
    │   └── pids.ts                           # SAE J1979 Mode 01 PID decoder table (40+ PIDs), supported-PID bitmask parser, DTC & VIN parsers
    ├── location/
    │   └── locationTracker.ts                # Foreground & background GPS watcher (`expo-location` + `expo-task-manager`)
    ├── storage/
    │   ├── obdSqlStore.ts                    # Dynamic SQLite store (waits 5 readings -> builds `obd_readings` & `obd_schema_metadata`, read-only SQL executor)
    │   ├── coachSettingsStorage.ts           # Persists Sarvam API key, language, speaker, tip frequency on-device
    │   └── readingsStorage.ts                # 10 MB FIFO JSONL storage (`obd-readings.jsonl`) & single-file JSON Share Sheet export
    ├── audio/
    │   └── beep.ts                           # Confirmation beep playback via `expo-audio`
    ├── components/
    │   └── ColourBlockPrimitives.tsx         # PillSwitch, ScoreRing, IntervalRuler & 5-tab geometric BottomTabBar
    ├── debug/
    │   └── debugLogger.ts                    # 7-component live health tracker + 10 MB / 1 MB rollover `debug-logs.jsonl`
    ├── map/
    │   └── geoHotspotStore.ts                # SQLite `geo_alerts` (150 m clustering), Idling Zones, Haversine geofence & demo route seeder
    ├── screens/
    │   ├── DriveScreen.tsx                   # Split hero (OBD Logging + Sarvam AI Audio Tips), live Colour Block tiles & Eco card
    │   ├── MapScreen.tsx                     # Leaflet OpenStreetMap fuel heatmap, hotspots, idling zones & collapsible proximity history
    │   ├── ReadingsScreen.tsx                # 10 MB storage card + last 10 dumps list
    │   ├── ReadingDetailScreen.tsx           # Full PID breakdown, DTC banner, GPS & adapter metadata
    │   ├── CoachScreen.tsx                   # Eco Score hero, Hold-to-Ask Q&A, collapsible Recent tips & 11-language Voice card
    │   ├── SettingsScreen.tsx                # BLE adapter controls, logging, GPS, Sarvam Voice Coach, storage & Developer group
    │   ├── MonitorRulesScreen.tsx            # Settings sub-page to toggle & tune the 5 simple eco-driving rules
    │   └── DebuggerScreen.tsx                # Settings sub-page for BLE/OBD/SQLite/Sarvam health & 10 MB rollover log viewer
    ├── theme/
    │   └── colourBlock.ts                    # Subframe Colour Block hex palette, radii & MainTab type
    └── coach/                                # 6-Layer Voice Eco-Driving Coach & Diagnostic Assistant
        ├── index.ts                          # Barrel exports
        ├── types.ts                          # Shared contracts across all 6 layers + SUPPORTED_LANGUAGES + DEFAULT_COACH_CONFIG
        ├── monitors/
        │   ├── telemetryMetrics.ts           # Rolling 5-min sliding window (MAF -> L/hr, km/L, ₹/km) & TripTelemetryTracker
        │   └── staticRulesMonitor.ts         # User-configurable static eco-driving rules + 5-min window evaluator
        ├── tools/
        │   ├── obdToolTypes.ts               # Modular async/sync ObdToolDefinition & ObdToolContext contracts
        │   ├── sqlQueryTool.ts               # Primary tool: `run_obd_sql_query` (strict read-only SQLite SELECT executor)
        │   └── obdToolRegistry.ts            # Central ObdToolRegistry exporting Sarvam tool schemas & async dispatcher
        ├── reasoning/
        │   └── reasoningEngine.ts            # HybridReasoningEngine (static rules + Sarvam Chat LLM tool-calling + Mayura Translate)
        ├── scheduler/
        │   └── announcementScheduler.ts      # Priority queue, per-rule cooldowns, global spacing, serialized playback, periodic local timer
        ├── tts/
        │   └── sarvamTtsService.ts           # Official `sarvamai/textToSpeech` (`bulbul:v3`) + cached WAV playback via `expo-audio`
        ├── stt/
        │   └── sarvamSttService.ts           # Official `sarvamai/speechToText` (`saaras:v4`) for Hold-to-Ask voice queries
        └── orchestrator/
            └── coachOrchestrator.ts          # Central CoachOrchestrator singleton wiring all 6 layers
```

---

## 3. High-Level Architecture & Data Flows

### 3.1 Feature 1 — Proactive Real-Time Fuel-Saving Coach (Implemented)

```mermaid
flowchart TD
    A["ELM327 BLE Adapter / Demo Mode\n(src/obd/bleObdClient.ts)"] --> B["App Polling Loop (1-60s)\nApp.tsx -> takeSingleDump()"]
    B --> C["Local JSONL Storage (10 MB FIFO)\nsrc/storage/readingsStorage.ts"]
    B --> D["CoachOrchestrator.processObdReading()\nsrc/coach/orchestrator/coachOrchestrator.ts"]
    D --> E["Monitoring Layer\nTripTelemetryTracker + StaticRulesMonitor"]
    E -->|MonitorAlert| F["Reasoning Layer\nHybridReasoningEngine (Static Rules + Sarvam Translate)"]
    F -->|CoachSuggestion| G["Scheduler Layer\nAnnouncementScheduler (Priority Queue + Cooldowns)"]
    G -->|Serialized Dispatch| H["Sarvam TTS Layer\nSarvamTtsService (Bulbul v3 -> WAV Cache -> expo-audio)"]
    H --> I["iOS / Android Speaker or Car Bluetooth Audio"]
```

### 3.2 Feature 2 — Hold-to-Ask Driver Voice Q&A (Dynamic SQLite + Text-to-SQL)

```mermaid
flowchart LR
    U["Hold-to-Ask Mic Recording\n(expo-audio useAudioRecorder)"] --> STT["SarvamSttService\n(expo-file-system native multipart · saaras:v4)"]
    STT -->|Transcript| ORC["CoachOrchestrator\nhandleDriverVoiceQuery()"]
    META["SQLite obd_schema_metadata\n(Metadata ONLY — zero raw rows)"] --> RSN["HybridReasoningEngine\n(sarvamai/chat · sarvam-105b-conversations)"]
    ORC --> RSN
    RSN -->|SQLite SELECT| TOOL["ObdToolRegistry\nrun_obd_sql_query()"]
    TOOL -->|Deterministic Query| DB[("SQLite obd_readings\n(Dynamic schema after 5 readings)")]
    DB -->|Compact Result <=25 rows| RSN
    RSN -->|Mayura Translate| TTS["SarvamTtsService\n(sarvamai/textToSpeech · bulbul:v3)"]
    TTS --> SPK["Spoken Answer over Speaker / Car Bluetooth"]
```

---

## 4. Core Telemetry & Platform Components

### 4.1 BLE OBD-II Client (`src/obd/bleObdClient.ts` & `src/obd/pids.ts`)
* **`BleObdClient` (`bleObdClient`)**:
  * Scans for nearby BLE peripherals and flags likely OBD-II adapters (`IOS-Vlink`, `Vgate`, `iCar`, `OBD`, `ELM327`, or known serial GATT UUIDs).
  * Connects and auto-discovers GATT serial read/write characteristics (Vgate `18F0`/`2AF0`/`2AF1`, `FFF0`/`FFF1`/`FFF2`, Microchip/Nordic UART, or fallback characteristic discovery).
  * Initializes ELM327 (`ATZ`, `ATE0`, `ATL0`, `ATS0`, `ATH0`, `ATSP0`), queries supported Mode 01 PID bitmasks (`0100`–`01C0`), reads VIN (`0902`), Active DTCs (`03`), Pending DTCs (`07`), Battery Voltage (`ATRV`), and Protocol (`ATDP`).
  * Automatically re-discovers vehicle PIDs if connected before ignition/ECU wake-up.
* **`generateSimulatedDump()`**: Produces realistic simulated `ObdReadingDump` payloads (RPM, speed, coolant, load, throttle, MAF, fuel level, voltage) for end-to-end testing without a vehicle.
* **`src/obd/pids.ts`**: Decodes 40+ SAE J1979 Mode 01 PIDs into `{ pid, name, raw, value, unit }` while preserving raw hex responses.

### 4.2 Location Tracker (`src/location/locationTracker.ts`)
* Manages foreground `Location.watchPositionAsync` and background `Location.startLocationUpdatesAsync` via `TaskManager.defineTask(BACKGROUND_LOCATION_TASK, ...)`.
* Caches the latest `GeoCoordinates` snapshot in memory so `takeSingleDump()` attaches GPS coordinates without blocking the OBD polling loop.

### 4.3 Bounded Local Storage (`src/storage/readingsStorage.ts`)
* Persists every `ObdReadingDump` as one line in `Paths.document/obd-readings.jsonl`.
* Enforces a hard **10 MB FIFO cap** (`MAX_STORAGE_BYTES`): measures UTF-8 byte sizes and prunes oldest lines first whenever exceeded.
* `exportReadingsFile()` wraps stored JSONL lines into a single timestamped `.json` file in `Paths.cache` and invokes the native Share Sheet (`expo-sharing`).

### 4.4 Audio Confirmation (`src/audio/beep.ts`)
* Plays `assets/beep.wav` via `expo-audio` (`createAudioPlayer`, `setAudioModeAsync`) with `playsInSilentMode: true`, `interruptionMode: 'mixWithOthers'`, and dynamic `shouldPlayInBackground`.

---

## 5. Voice Eco-Driving Coach — 6-Layer Technical Deep Dive

### Layer 1: Monitoring (`src/coach/monitors/`)
* **`telemetryMetrics.ts`**:
  * `extractInstantTelemetry(dump, fuelPriceInrPerLiter)`: Extracts numeric PIDs and calculates:
    * **Instantaneous Fuel Rate (L/hr):** `(MAF_g_s * 3600) / (14.7 * 745)`
    * **Instantaneous Mileage (km/L):** `speedKmh / fuelRateLph` (clamped to `[1, 45]` km/L when speed ≥ 3 km/h)
    * **Cost per km (₹/km):** `fuelPriceInrPerLiter / instantKmpl`
  * `TripTelemetryTracker`: Stateful rolling accumulator maintaining `avgSpeedKmh`, `maxSpeedKmh`, `maxRpm`, `avgKmpl`, `totalIdleSeconds`, `continuousIdleSeconds`, `harshAccelCount`, `highRpmEventCount`, `estimatedFuelWastedInr`, and a `0–100` `ecoScore`.
* **`staticRulesMonitor.ts` (`StaticRulesMonitor`)**:
  * Evaluates each reading against configurable `StaticMonitorThresholds` and emits prioritized `MonitorAlert[]`:
    * `engine_overheating` (`critical`): Coolant ≥ 105°C
    * `active_dtc_detected` (`high`): `activeDtcs.length > 0`
    * `harsh_acceleration` (`high`): Throttle ≥ 48% & Engine Load ≥ 60%, or RPM jump ≥ 900 rpm while moving
    * `high_rpm_late_shift` (`medium`): RPM ≥ 2600 at 15–70 km/h
    * `excessive_idling` (`medium`): Continuous stationary idling ≥ 45s
    * `cold_engine_revving` (`medium`): Coolant < 65°C & RPM ≥ 2500
    * `rich_fuel_trim` (`low`): LTFT ≥ 10% or STFT ≥ 12%
  * `buildPeriodicSummaryAlert(summary)`: Generates a concise periodic eco-score, average mileage, and ₹ savings summary.

### Layer 2: Modular Tool Registry (`src/coach/tools/`) & Reasoning (`src/coach/reasoning/reasoningEngine.ts`)
* **`ObdToolRegistry` (`src/coach/tools/obdToolRegistry.ts`):**
  * Holds modular `ObdToolDefinition` entries and converts them into `SarvamAI.ChatCompletionTool[]` via `toSarvamTools()`.
  * Ships with **`get_average_speed_last_5_min`** (`src/coach/tools/averageSpeedTool.ts`), which computes average, min, and max speed (`km/h`) from `windowSamples` (PID `0D`) over the past 5 minutes.
  * Adding new voice Q&A features (pollution/fuel trims, mileage, idling, DTCs) only requires adding a new `ObdToolDefinition` file and registering it in `ObdToolRegistry`.
* **`HybridReasoningEngine` (`src/coach/reasoning/reasoningEngine.ts`):**
  * **Feature 1:** Localizes deterministic static-rule insights via `sarvamai/text` (`TextClient.translate`, `mayura:v1`, `mode: "modern-colloquial"`).
  * **Feature 2:** Uses `sarvamai/chat` (`ChatClient.completions`, `sarvam-105b-conversations`) with `tools: toolRegistry.toSarvamTools()` and `tool_choice: "auto"`. Executes requested tool calls locally, feeds results back as `role: "tool"`, enforces a strict scope guard (informing the user that only average speed over the past 5 minutes is currently supported for other queries), and localizes the spoken reply into any of the 11 supported Indian languages.

### Layer 3: Scheduler (`src/coach/scheduler/announcementScheduler.ts`)
* **`AnnouncementScheduler`** prevents alert fatigue and overlapping audio:
  * **Priority Queue:** Sorts pending `ScheduledAnnouncement` items by `PRIORITY_WEIGHT` (`critical: 4 > high: 3 > medium: 2 > low: 1`), bounded by `maxQueueSize` (default `5`).
  * **Per-Rule Cooldowns:** Suppresses duplicate alerts from the same `MonitorRuleId` within `perRuleCooldownSec` (default `60s`), unless `critical`.
  * **Global Spacing:** Enforces `minAnnouncementGapSec` (default `20s`) between spoken announcements (`critical` alerts bypass wait time).
  * **Serialized Playback:** Awaits completion of each `onSpeak` call before dispatching the next queued item.
  * **Periodic Timer:** Runs `onPeriodicTick` every `periodicSummarySec` (default `120s`) while Voice Coach is enabled.

### Layer 4: Text-to-Speech (`src/coach/tts/sarvamTtsService.ts`)
* **`SarvamTtsService`** implements `TtsService`:
  * Uses the official `sarvamai` SDK (`SarvamAIClient.textToSpeech.convert(...)`) with `model: "bulbul:v3"`, `speaker: "shubh"`, `language_code`, `pace: 1.0`, `speech_sample_rate: 22050`, and `enable_preprocessing: true`, handling typed `SarvamAIError` exceptions.
  * Decodes the returned `audios[0]` base64 WAV string via `new Uint8Array(Buffer.from(audioBase64, 'base64'))` and writes it to a rotating cache file (`Paths.cache/sarvam-coach-tts-{0..3}.wav`) using `expo-file-system`.
  * Configures `expo-audio` (`playsInSilentMode: true`, `shouldPlayInBackground`, `interruptionMode: 'duckOthers'`) and plays via `createAudioPlayer({ uri })`, resolving cleanly on `playbackStatusUpdate` (`status.didJustFinish`) with a 25s safety timeout.
  * Supports 10 Indian languages: `en-IN`, `hi-IN`, `ta-IN`, `te-IN`, `kn-IN`, `mr-IN`, `bn-IN`, `gu-IN`, `ml-IN`, `pa-IN`.

### Layer 5: Speech-to-Text (`src/coach/stt/sarvamSttService.ts`)
* **`SarvamSttService`** (Feature 2 skeleton) implements `SttService`:
  * Reads recorded `.m4a` bytes via `expo-file-system` (`new File(uri).bytes()`) and calls `SarvamAIClient.speechToText.transcribe(...)` (`model: "saaras:v4"`, `mode: "codemix"`), returning `{ transcript, detectedLanguageCode, latencyMs }`.

### Layer 6: Orchestrator (`src/coach/orchestrator/coachOrchestrator.ts`)
* **`CoachOrchestrator` (`coachOrchestrator`)** is the single facade consumed by the React UI:
  * Exposes reactive `subscribe(listener)` state snapshots (`CoachStateSnapshot`) for UI rendering.
  * **`processObdReading(dump)`**: Feeds every live/simulated OBD dump into `TripTelemetryTracker` → `StaticRulesMonitor` → `HybridReasoningEngine` → `AnnouncementScheduler` → `SarvamTtsService`.
  * **`speakTestAnnouncement()` & `announcePeriodicSummary()`**: Direct controls for testing Sarvam TTS/localization and triggering on-demand summaries.
  * **`handleDriverVoiceQuery(audioFileUri)` & `handleDriverTextQuery(queryText)`**: Phase 2 entrypoints for conversational OBD Q&A.
  * Syncs background audio mode (`setBackgroundAudioEnabled`) and stops playback cleanly on disable/unmount.

---

## 6. UI, Map & Diagnostics Integration

* **`App.tsx`**:
  * Hosts the 5-tab Colour Block navigation (`drive`, `map`, `readings`, `coach`, `settings`) plus sub-page overlays (`ReadingDetailScreen`, `MonitorRulesScreen`, `DebuggerScreen`).
  * Persists and syncs Voice Coach settings (`coach-settings.json`), initializes `obdSqlStore`, `geoHotspotStore`, and `debugLogger`, and instruments BLE scan/connect/disconnect and OBD dump health.
* **OpenStreetMap & Proactive Geofencing (`src/screens/MapScreen.tsx` & `src/map/geoHotspotStore.ts`)**:
  * Renders Leaflet.js inside `react-native-webview` using free OpenStreetMap tiles (`tile.openstreetmap.org` + `tile.openstreetmap.fr` fallback, `baseUrl: "https://vehicle-in.app"`).
  * Draws color-coded km/L route polylines from `obdSqlStore.getRoutePoints()` and 150 m–clustered hotspots/Idling Zones from SQLite `geo_alerts`.
  * Always records and displays English proximity recommendations (plus collapsible **Proximity recommendations** history) when approaching within 200 m of a saved hotspot; plays locally cached Sarvam Bulbul WAV audio (`speakCached`) automatically only when **Auto voice** is toggled ON.
  * Shows Demo route & Simulate approach buttons only when **Demo Mode** is active.
* **In-App Debugger & Health (`src/debug/debugLogger.ts` & `src/screens/DebuggerScreen.tsx`)**:
  * Tracks `OK` / `SLOW` / `ERR` / `IDLE` health, latency (ms), and success/error counts across `ble_scanner`, `obd_data`, `sqlite_store`, `sarvam_stt`, `sarvam_reasoning`, `sarvam_translate`, and `sarvam_tts`.
  * Persists logs to `Paths.document/debug-logs.jsonl`; whenever file size exceeds **10 MB**, automatically prunes oldest lines until at least **1 MB** is freed (`≤ 9 MB`), with category filters, native Share export, and Clear action.

---

## 7. Configuration, Security & Permissions

* **Environment Variables (`.env`, gitignored):**
  * `EXPO_PUBLIC_SARVAM_API_KEY` — Single Sarvam AI subscription key (`api-subscription-key`) powering STT (`saaras:v4`), Reasoning (`sarvam-105b-conversations`), Translation (`mayura:v1`), and TTS (`bulbul:v3`).
  * Keys are **never** hardcoded or committed; `.env` is excluded in `.gitignore`, and `.env.example` documents the expected variable.
* **iOS Permissions (`app.json`):**
  * Bluetooth (`NSBluetoothAlwaysUsageDescription`, `NSBluetoothPeripheralUsageDescription`)
  * Microphone (`NSMicrophoneUsageDescription` — for Hold-to-Ask voice Q&A)
  * Location (`Always` & `WhenInUse` via `expo-location` plugin)
  * Background Modes (`bluetooth-central`, `location`, `audio`)

---

## 8. Phase 2 & Future Extension Points

1. **OpenAI LLM Reasoning (`src/coach/reasoning/reasoningEngine.ts`):**
   * Implement OpenAI Chat Completions inside `answerDriverQuery(...)` (and optionally enrich `generateDrivingSuggestion(...)`) using a compact JSON summary of `TripTelemetrySummary` + recent PIDs/DTCs so drivers can ask about emissions/pollution, average speed, fuel trends, and maintenance.
2. **Hands-Free Voice Input (`src/coach/stt/sarvamSttService.ts` + `VoiceCoachCard.tsx`):**
   * Add a push-to-talk `AudioRecorder` (`expo-audio`) button that records `.m4a`, resets audio mode for speaker playback, and calls `coachOrchestrator.handleDriverVoiceQuery(uri)`.
3. **Sarvam Edge On-Device Migration:**
   * Because TTS (`TtsService`) and STT (`SttService`) are abstracted behind interfaces in `CoachOrchestrator`, swapping cloud REST calls for **Sarvam Edge** on-device mobile runtimes requires implementing those two interfaces without changing Monitors, Scheduler, Orchestrator, or UI code.
