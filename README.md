# Vehicle OBD (`vehicle-in`)

An Expo / React Native mobile app to scan and log live vehicle diagnostics over Bluetooth Low Energy (BLE) from an OBD-II adapter and export readings for analysis and insights.

## Features

- **Bluetooth Low Energy (BLE) OBD-II Scanning**: Built for the **Vgate iCar Pro Bluetooth 4.0 BLE** adapter (supports `18F0`/`2AF0`/`2AF1`, `FFF0`/`FFF1`/`FFF2`, and automatic GATT serial discovery).
- **Full OBD-II Data Dump Every 30 Seconds**: Automatically discovers all Mode 01 PIDs supported by the connected vehicle (`0100`–`01C0`) and captures decoded + raw PID values, battery voltage (`ATRV`), protocol (`ATDP`), VIN (`0902`), active DTCs (`03`), and pending DTCs (`07`) every 30 seconds.
- **Audio Beep Confirmation**: Plays a beep (`assets/beep.wav`) each time a reading dump is captured.
- **10 MB Automatic Ring-Buffer Storage**: Stores readings locally on-device and automatically deletes the oldest readings whenever total stored size exceeds **10 MB**.
- **Single-File Native Share Export**: Exports all stored readings as a single `.json` file via the standard iPhone Share Sheet (WhatsApp, Mail, AirDrop, Files, etc.).
- **Demo Mode**: Simulates an OBD-II adapter so you can test 30-second logging, audio beep, storage pruning, and sharing without being connected to a vehicle.

---

## Prerequisites

- **Node.js** (v20+ recommended) and **npm**
- **iPhone** running iOS
- **OBD-II BLE Adapter**: [Vgate iCar Pro Bluetooth 4.0 BLE](https://www.amazon.in/dp/B07K53G7YM) (or compatible ELM327 BLE adapter)
- **For real Bluetooth on iPhone**:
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

### Option 2: Real Bluetooth OBD-II on iPhone (Expo Development Build)

Native Bluetooth (`react-native-ble-plx`) requires an **Expo Development Build** installed on your iPhone.

#### A. Local USB Build (macOS + Xcode)

1. Install **Xcode** from the Mac App Store and select it:
   ```bash
   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
   ```
2. On your iPhone, enable **Developer Mode** (*Settings → Privacy & Security → Developer Mode*) and connect it via USB.
3. Build and install directly onto your connected iPhone:
   ```bash
   npx expo run:ios --device
   ```
   *(On first build, open the generated Xcode workspace if prompted to select your Apple ID signing team.)*

#### B. Cloud Build via EAS (No Local Xcode Needed)

```bash
npx eas-cli@latest login
npx eas-cli@latest build --profile development --platform ios
```

Install the resulting development build on your iPhone, then start Metro:
```bash
npx expo start --dev-client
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
├── App.tsx                         # Main scanner, 30s logger, storage & export UI
├── app.json                        # Expo & iOS BLE/Audio/Sharing config plugins
├── assets/beep.wav                 # 880 Hz WAV beep played on each reading
└── src/
    ├── audio/beep.ts               # expo-audio beep player
    ├── obd/bleObdClient.ts         # BLE scanner, Vgate GATT client, ELM327 poller
    ├── obd/pids.ts                 # SAE J1979 Mode 01/03/07/09 PID & DTC decoders
    ├── storage/readingsStorage.ts  # 10 MB FIFO JSONL storage & single-file export
    └── types/obd.ts                # Shared TypeScript interfaces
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
