# App Store Connect Listing — Vehicle OBD (`vehicle-in`)

> Ready-to-use App Store submission copy, screenshots, privacy details, and Apple Review notes for **Vehicle OBD — Eco Voice Coach** (`v1.0.0`).

---

## 1. App Information (App Store Connect Fields)

| Field | Value | Limit Check |
| :--- | :--- | :--- |
| **App Name** | `Vehicle OBD — Eco Voice Coach` | 29 / 30 chars |
| **Subtitle** | `OBD-II Diagnostics & Fuel Tips` | 30 / 30 chars |
| **Bundle ID** | `com.vehiclein.app` | — |
| **Version** | `1.0.0` | — |
| **Primary Category** | `Utilities` *(or `Navigation`)* | — |
| **Secondary Category** | `Lifestyle` | — |
| **Age Rating** | `4+` (No objectionable content) | — |
| **Price** | Free | — |
| **Support URL** | `https://github.com/vkivaturi/vehicle-in` | — |
| **Marketing URL** | `https://github.com/vkivaturi/vehicle-in/wiki` | — |

### Promotional Text *(max 170 characters)*
> Save fuel on every drive! Connect your BLE OBD-II scanner for live telemetry, fuel-efficiency route maps, and hands-free voice coaching in 11 Indian languages.

*(157 / 170 characters)*

### Keywords *(max 100 characters, comma-separated)*
```text
obd2,elm327,car,diagnostics,mileage,fuel,saver,eco,driving,scanner,ble,vgate,voice,coach,indian
```
*(95 / 100 characters)*

---

## 2. App Description *(App Store Product Page)*

Turn your car's real-time OBD-II diagnostics into immediate fuel savings and hands-free multilingual voice coaching.

**Vehicle OBD** connects directly to your Bluetooth Low Energy (BLE) OBD-II adapter (such as Vgate iCar Pro BLE 4.0) to capture live engine telemetry, score your driving efficiency, map fuel-wasting hotspots on OpenStreetMap, and answer spoken questions about your car in **11 Indian languages** — powered by **Sarvam AI**.

### KEY FEATURES

**1. Live OBD-II Dashboard & Offline Logging (Drive)**
- Connects directly over iOS Bluetooth LE — no manual OS pairing required.
- Automatically discovers all Mode 01 PIDs supported by your vehicle (speed, RPM, battery voltage, coolant temperature, throttle position, fuel trims, MAF air flow, odometer where supported, plus active/pending engine fault codes).
- Configurable 1–60 second logging interval with background logging support (`Bluetooth`, `Location`, `Audio`) and audible confirmation beeps.
- Built-in **Demo Mode** lets you try every feature without being connected to a car.

**2. Real-Time Fuel-Saving Voice Coach (Coach — Powered by Sarvam AI)**
- Continuously computes a **5-minute rolling Eco Score (0–100)**, real-time mileage (**km/L**), idling duration, and estimated fuel wasted (**₹**).
- Evaluates configurable eco-driving rules locally on-device (high-RPM late upshifting, harsh acceleration, excessive idling, engine overheating, rich fuel trims) and speaks concise, actionable tips on demand.
- **Tap to Ask Voice Q&A**: Tap once to speak, tap again when done — ask natural questions like *"What is my average speed?"*, *"What was my max RPM?"*, or *"Is my car polluting?"* in English or Indian languages. Your readings are indexed locally in SQLite and answered accurately using Sarvam AI.
- Speaks naturally across **11 Indian languages**: English (India), Hindi, Tamil, Telugu, Kannada, Marathi, Bengali, Odia, Gujarati, Malayalam, and Punjabi.

**3. OpenStreetMap Fuel Heatmap & Proactive Hotspot Alerts (Map)**
- Visualizes your drives with **color-coded fuel-efficiency route polylines** (`≥15 km/L` green, `10–15 km/L` amber, `<10 km/L` red, idling blue).
- Automatically clusters geotagged fuel-waste alerts and traffic-signal idling zones.
- Displays proactive recommendations — and optional cached **Auto voice** alerts — whenever you approach a previously recorded hotspot on your daily commute.

**4. Bounded Local Storage & One-Tap Export (Readings)**
- Stores telemetry offline on-device with an automatic **10 MB FIFO ring buffer** (oldest readings pruned automatically).
- Inspect recent diagnostic dumps in full detail and export all readings as a single JSON file via the native iOS Share Sheet (AirDrop, Mail, Files, WhatsApp).

### COMPATIBLE HARDWARE
- Works with standard **ELM327 Bluetooth 4.0 (BLE)** OBD-II adapters (tested with **Vgate iCar Pro BLE 4.0**).
- No adapter yet? Toggle **Demo Mode** on the Drive tab to explore the full experience right away.

---

## 3. App Store Screenshots & Captions

| 1. Drive — Live OBD-II & Audio Tips | 2. Coach — Eco Score & Tap-to-Ask Voice |
| :---: | :---: |
| <img src="images/drive.jpg" width="260" alt="Drive Screen" /> | <img src="images/coach.jpg" width="260" alt="Coach Screen" /> |
| **Live telemetry & one-tap tips:** Real-time Speed, RPM, Battery, Coolant & Throttle with configurable logging intervals and instant Sarvam AI audio tips in 11 Indian languages. | **Hands-free voice Q&A:** Rolling 5-minute Eco Score, km/L, and ₹ wasted estimate alongside Tap-to-Ask multilingual voice queries over your indexed OBD-II readings. |

| 3. Map — Fuel Heatmap & Proactive Alerts | 4. Readings — Local History & JSON Export |
| :---: | :---: |
| <img src="images/map.jpg" width="260" alt="Map Screen" /> | <img src="images/readings.jpg" width="260" alt="Readings Screen" /> |
| **Geotagged fuel insights:** OpenStreetMap route efficiency heatmap, clustered fuel/idling hotspots, and proactive proximity alerts as you approach past zones. | **Offline-first diagnostics:** Bounded 10 MB on-device history with per-dump PID breakdowns (up to 31+ vehicle PIDs) and one-tap JSON Share Sheet export. |

---

## 4. What's New in Version 1.0.0

- Initial release of **Vehicle OBD — Eco Voice Coach**!
- Bluetooth Low Energy (BLE) OBD-II scanning with CAN-first auto-protocol locking and full Mode 01/03/07/09 PID & DTC discovery.
- Real-time 5-minute sliding-window Eco Score, km/L, and ₹ savings monitor with customizable rules.
- **Powered by Sarvam AI**: Tap-to-Ask voice Q&A (Saaras STT + Sarvam Chat Text-to-SQL over local SQLite + Mayura Translate + Bulbul TTS) in 11 Indian languages.
- Interactive OpenStreetMap fuel-efficiency route heatmap, idling zones, and proactive geofence alerts.
- Built-in Demo Mode, 10 MB offline storage with JSON export, and In-App Debugger & Health monitor.

---

## 5. App Privacy & Permissions Summary

### Permissions Requested
- **Bluetooth (`NSBluetoothAlwaysUsageDescription`)**: Connects to your ELM327 BLE OBD-II adapter to read live vehicle telemetry.
- **Location (`When In Use` / optional `Always`)**: Geo-tags OBD-II readings for the OpenStreetMap fuel heatmap, proactive hotspot proximity alerts, and optional background logging while driving.
- **Microphone (`NSMicrophoneUsageDescription`)**: Captures voice queries only when you actively tap **Tap to ask** on the Coach screen.

### Data Handling (App Store Privacy Nutrition Label)
- **Telemetry & GPS Storage**: Stored **locally on-device** in SQLite (`obd_readings`, `geo_alerts`) and `obd-readings.jsonl` (10 MB FIFO cap). Never uploaded to any developer server.
- **Voice & AI Processing (Sarvam AI)**: When you explicitly tap **Play tip** or **Tap to ask**, only the voice recording or concise schema/tip text is sent to **Sarvam AI** APIs using your configured API key. Raw vehicle telemetry tables stay on-device.
- **No Ads, No Tracking, No Account Required**: Zero third-party ad SDKs or cross-app tracking.

---

## 6. App Review Information (Notes for Apple Reviewers)

Copy and paste this into **App Store Connect → App Review Information → Notes**:

> **Testing Without Physical OBD-II Hardware (Demo Mode):**
> This app connects to Bluetooth Low Energy (BLE) ELM327 OBD-II car adapters (e.g., Vgate iCar Pro BLE 4.0). To review all features without a vehicle or OBD-II adapter:
> 1. Open the **Drive** tab and toggle **Demo** ON at the top-right. Simulated OBD-II readings (Speed, RPM, Battery, Coolant, Throttle) will begin logging automatically.
> 2. Open the **Readings** tab to inspect captured dumps and test **Export JSON**.
> 3. Open the **Map** tab (with Demo Mode ON) and tap **Seed demo route & hotspots** followed by **Simulate approaching hotspot** to verify the OpenStreetMap fuel heatmap and proactive proximity alert banner.
> 4. Open the **Coach** tab to view the live 5-minute Eco Score ring. Voice features (**Play tip** and **Tap to ask**) use Sarvam AI; a valid Sarvam API key can be configured in **Settings → Voice coach → Sarvam API key**.
>
> **Background Modes Justification:**
> `bluetooth-central`, `location`, and `audio` background modes are used solely when the driver explicitly enables **Run in background** in Settings so OBD-II logging, GPS route mapping, and voice tips continue safely while the screen is locked or a navigation app is in the foreground.
