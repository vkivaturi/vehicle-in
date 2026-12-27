# Vehicle OBD (`vehicle-in`) — Eco-Driving Coach Powered by Sarvam AI

An Expo / React Native mobile app (Colour Block 5-tab UI) that connects to an ELM327 Bluetooth Low Energy (BLE) OBD-II adapter, logs real-time vehicle diagnostics + GPS telemetry into local SQLite & JSONL storage, visualizes fuel-efficiency routes and geotagged hotspots on OpenStreetMap, and delivers multilingual Indian-language voice coaching & voice Q&A powered by **Sarvam AI**.

## Key Features

- **Bluetooth Low Energy (BLE) OBD-II Scanning**: Built for the **Vgate iCar Pro Bluetooth 4.0 BLE** adapter (supports `18F0`/`2AF0`/`2AF1`, `FFF0`/`FFF1`/`FFF2`, and automatic GATT serial discovery), with configurable **1–60 second** polling intervals and iOS background logging (`bluetooth-central`, `location`, `audio`).
- **Real-Time Fuel-Saving Eco Coach (5-Minute Sliding Window)**: Continuously computes Eco Score (0–100), live mileage (km/L), idle time, and estimated ₹ wasted over the past 5 minutes using **user-configurable Monitor Rules** (`Settings → Voice coach → Monitor rules`). Speaks concise tips on demand in **11 Indian languages** (`en-IN`, `hi-IN`, `ta-IN`, `te-IN`, `kn-IN`, `mr-IN`, `bn-IN`, `od-IN`, `gu-IN`, `ml-IN`, `pa-IN`) via **Sarvam Translate (`mayura:v1`)** + **Sarvam Bulbul TTS (`bulbul:v3`)**.
- **Hold-to-Ask Voice Q&A (Dynamic SQLite + Text-to-SQL on 100% Sarvam AI)**:
  - Waits for the first **5 OBD readings** to discover all vehicle-supported PIDs and dynamically builds `obd_readings` + `obd_schema_metadata` in `expo-sqlite`.
  - **Sarvam Saaras STT (`saaras:v4`)** transcribes driver voice → **Sarvam Chat LLM (`sarvam-105b-conversations`)** sees **only `obd_schema_metadata`** (zero raw rows) and generates a deterministic read-only SQLite `SELECT` query → executes locally via `run_obd_sql_query` → speaks the answer via **Sarvam Translate + Bulbul TTS** using a **single Sarvam API key**.
- **OpenStreetMap Fuel Heatmap, Idling Zones & Proactive Geofence Alerts (`Map` tab)**:
  - Interactive Leaflet + OpenStreetMap view showing **color-coded km/L route polylines** (green / amber / red / blue idling), **geotagged alert hotspots** (150 m clustering), and **traffic-signal Idling Zones**.
  - Displays immediate English proximity recommendations (plus a collapsible **Proximity recommendations** history) whenever the vehicle approaches a past hotspot, with an opt-in **Auto voice** toggle backed by local WAV caching (₹0 repeat Sarvam TTS cost).
- **In-App Debugger & Connection Health (`Settings → Developer → Debugger & health`)**:
  - Tracks live status (`OK` / `SLOW` / `ERR` / `IDLE`), latency, and error counts across **Bluetooth/OBD Scanner**, **OBD-II ECU Telemetry**, **SQLite**, and all 4 **Sarvam AI** models (`STT`, `Reasoning`, `Translate`, `TTS`).
  - Persists structured debug logs on-device with automatic **10 MB cap / 1 MB rollover**, category filters, Share Sheet export, and Clear action.
- **10 MB Bounded Readings Storage & Native Export**: Stores raw readings locally in `obd-readings.jsonl` (FIFO 10 MB cap) with single-file JSON Share Sheet export (`WhatsApp`, `Mail`, `AirDrop`, `Files`) and **Demo Mode** for testing without a vehicle.

---

## Prerequisites

- **Node.js** (v20+ recommended) and **npm**
- **iPhone** running iOS
- **Sarvam AI API Key**: Set `EXPO_PUBLIC_SARVAM_API_KEY` in a local `.env` file (see `.env.example`) or enter it in-app under **Settings → Voice coach → Sarvam API key** (persisted locally on-device, never committed)
- **OBD-II BLE Adapter**: [Vgate iCar Pro Bluetooth 4.0 BLE](https://www.amazon.in/dp/B07K53G7YM) (or compatible ELM327 BLE adapter)
- **For real Bluetooth / SQLite / WebView on iPhone**:
  - **Local USB builds (free Apple ID works)**: macOS with **Xcode** installed from the App Store
  - **Cloud builds (no Xcode needed)**: An [Expo (EAS)](https://expo.dev) account and Apple Developer account

---

## Setup

1. Clone the repository and enter the project directory:
   ```bash
   git clone <repo-url>
   cd vehicle-in
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

---

## Running the App

### Option 1: Quick Test in Expo Go (Demo Mode)

Expo Go lets you preview the UI, 30-second logger, beep sound, 10 MB storage, and Share Sheet export immediately using **Demo Mode** *(note: Expo Go does not include native Bluetooth `react-native-ble-plx`)*.

1. Install **Expo Go** from the iOS App Store on your iPhone.
2. Connect your Mac and iPhone to the same Wi-Fi network.
3. Start the Expo dev server:
   ```bash
   npx expo start
   ```
   *(If your Wi-Fi blocks local connections, use `npx expo start --tunnel`.)*
4. Scan the QR code with your iPhone Camera app to open in Expo Go, then tap **Demo Mode**.

---

### Option 2: Standalone Offline iPhone App (Recommended for In-Car Use — No Expo / No Internet Needed)

To run the app in your car with **no internet connection, no Wi-Fi, and no Expo Go / Metro server**, build and install a **Release** build directly onto your iPhone over USB. In Release mode, all JavaScript and assets (`beep.wav`) are bundled inside the iOS `.app` binary, and Bluetooth works completely offline.

#### Step-by-step (macOS + Xcode + Free Apple ID)

1. **Install Xcode** from the Mac App Store (free), then point macOS command-line tools to it:
   ```bash
   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
   ```
2. **Prepare your iPhone**:
   - Connect your iPhone to your Mac via USB and tap **Trust** on the iPhone.
   - On your iPhone, enable **Developer Mode**: *Settings → Privacy & Security → Developer Mode → ON* (iPhone will restart).
3. **Generate the native iOS project** (one-time, or after changing native plugins in `app.json`):
   ```bash
   npx expo prebuild --platform ios
   ```
4. **Configure Signing in Xcode** (one-time):
   - Open `ios/vehiclein.xcworkspace` in Xcode (`open ios/*.xcworkspace`).
   - Select the **vehiclein** target → **Signing & Capabilities**.
   - Check **Automatically manage signing**, sign in with your Apple ID under **Team** (a free personal Apple ID works; note free provisioning profiles expire every 7 days and can be re-deployed anytime), and ensure **Bundle Identifier** is unique (e.g. `com.yourname.vehicleobd`).
5. **Build and install the standalone Release app to your iPhone**:
   ```bash
   npx expo run:ios --device --configuration Release
   ```
   *(Or in Xcode: select your connected iPhone in the top device bar, choose **Product → Scheme → Edit Scheme → Run → Build Configuration: Release**, and press **Run ▶**.)*
6. **Trust the developer certificate on iPhone** (first time only):
   - On your iPhone, go to *Settings → General → VPN & Device Management* → tap your Apple ID → **Trust**.
7. **Unplug and use offline in your car**:
   - You can now disconnect the USB cable and turn off Wi-Fi/Cellular. The app launches standalone from your iPhone Home Screen, connects to your Vgate iCar Pro over Bluetooth, logs every 30s with a beep, stores up to 10 MB locally, and lets you export later when you're back online.

#### Alternative: Cloud Build via EAS (No Local Xcode Needed, Requires Paid Apple Developer Account)

```bash
npx eas-cli@latest login
npx eas-cli@latest build --profile preview --platform ios
```

---

## Using with Your Vgate iCar Pro OBD-II Adapter

1. Plug the **Vgate iCar Pro BLE 4.0** into your vehicle's OBD-II port and turn the ignition **ON** (or start the engine).
2. Ensure Bluetooth is enabled on your iPhone *(do **not** manually pair in iOS Bluetooth Settings — BLE connects directly inside the app)*.
3. Open **Vehicle OBD Logger** and tap **Scan BLE Devices**.
4. Tap your adapter (typically named `IOS-Vlink` or `Vgate`) to connect.
5. The app automatically initializes ELM327, discovers all supported PIDs, and begins dumping data every **30 seconds** with a beep on each reading.
6. Tap **Export & Share File** at any time to share all stored readings as a single JSON file via WhatsApp, Mail, AirDrop, or Files.

---

## Project Structure

```text
├── App.tsx                                   # 5-tab Colour Block app shell & live OBD/GPS/Coach state
├── app.json                                  # Expo & iOS BLE/Mic/Location/SQLite/Audio config plugins
├── metro.config.js                           # Metro resolver config for `sarvamai` native bundles
├── product.md                                # Product vision, capabilities & roadmap
├── tech_design.md                            # Technical design, architecture diagrams & module details
├── .env.example                              # Template for EXPO_PUBLIC_SARVAM_API_KEY
├── assets/beep.wav                           # Confirmation beep played on each reading
└── src/
    ├── audio/beep.ts                         # expo-audio beep player
    ├── coach/                                # 100% Sarvam AI Voice Coach & Text-to-SQL engine
    │   ├── monitors/                         # 5-min sliding window metrics & configurable static rules
    │   ├── tools/                            # Modular ObdToolRegistry + read-only `run_obd_sql_query`
    │   ├── reasoning/                        # Sarvam Chat LLM (`sarvam-105b-conversations`) + Mayura Translate
    │   ├── scheduler/                        # Priority queue, cooldowns & periodic local check timer
    │   ├── tts/                              # Sarvam Bulbul TTS (`bulbul:v3`) + local WAV cache playback
    │   ├── stt/                              # Sarvam Saaras STT (`saaras:v4`) native multipart upload
    │   └── orchestrator/                     # Central CoachOrchestrator coordinating all layers
    ├── components/ColourBlockPrimitives.tsx  # Shared switches, Eco Score ring, interval ruler & 5-tab bar
    ├── debug/debugLogger.ts                  # Component health tracker & 10 MB / 1 MB rollover debug logs
    ├── location/locationTracker.ts           # Foreground & background GPS tracker
    ├── map/geoHotspotStore.ts                # SQLite `geo_alerts` clustering, Idling Zones & geofence checks
    ├── obd/                                  # BLE scanner, ELM327 client, Mode 01/03/07/09 PID & DTC decoders
    ├── screens/                              # Drive, Map, Readings, ReadingDetail, Coach, Settings, MonitorRules, Debugger
    ├── storage/                              # Dynamic SQLite store (`obdSqlStore`), JSONL storage & coach settings
    ├── theme/colourBlock.ts                  # Subframe Colour Block design tokens
    └── types/obd.ts                          # Shared OBD & storage TypeScript interfaces
```

## Useful Commands

```bash
# TypeScript type check
npx tsc --noEmit

# Start Expo dev server
npx expo start

# Generate native ios/android projects from app.json
npx expo prebuild
```
