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
