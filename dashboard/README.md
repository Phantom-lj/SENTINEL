# Sentinel Control Center

A React + Vite dashboard for the Sentinel ESP32 / MPU6050 / DS18B20 / Edge Impulse system. It reads channel feeds directly from the ThingSpeak REST API.

## Requirements
- Node.js 18 or newer
- A ThingSpeak Channel ID
- The channel Read API Key if the channel is private

## Run locally
```bash
npm install
npm run dev
```
Open the local URL printed by Vite (usually http://localhost:5173).

## Connect your Sentinel channel
1. Open **Settings** in the dashboard.
2. Enter your ThingSpeak Channel ID.
3. Enter the channel **Read API Key** (not the Write API Key).
4. Select **Connect & load data**.

The dashboard polls every 20 seconds when auto-refresh is enabled. The channel credentials are held only in the current browser tab's React state; refreshing the page clears them.

## Expected field mapping
1. Temperature_C
2. AI_Class_Code: 0=still, 1=handling, 2=vibration, 3=unknown
3. AI_Confidence: decimal from 0 to 1
4. Accel_X
5. Accel_Y
6. Accel_Z
7. System_State_Code: 0=normal, 1=handling, 2=warning, 3=sensor check, 4=AI check
8. Uptime_Seconds

**Verify this mapping against your actual firmware and ThingSpeak channel settings before relying on the dashboard.** If the firmware's state-code mapping differs, update `STATE_NAMES` in `src/App.jsx`.

## Important notes
- This frontend reads ThingSpeak directly from the browser. For a private channel, the Read API Key is visible to the browser session and to anyone with access to the running browser. Do not embed it in source code or commit it to Git.
- For public hosting or multi-user use, add a backend proxy that keeps the Read API Key server-side.
- Acceleration fields currently represent one sample per inference window according to the current Sentinel firmware design. They are not a high-rate vibration waveform.
- AI confidence is the model's class score, not a calibrated probability of equipment failure.
- The UI intentionally shows empty states rather than fabricated sensor values when no channel is connected.

## Production build
```bash
npm run build
npm run preview
```
