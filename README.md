# SENTINEL

An ESP32 prototype for monitoring temperature and motion. An MPU6050 supplies three-axis acceleration to an Edge Impulse classifier running on the board. A DS18B20 measures temperature. The model distinguishes stillness, handling and vibration. These labels have not been validated for predicting equipment failure.

## Choose a sketch

| Sketch | Output |
| --- | --- |
| [Integrated](firmware/Sentinel_v3_Integrated) | Local web dashboard and JSON at `/api/data` |
| [ThingSpeak](firmware/Sentinel_v3_ThingSpeak) | Local monitoring plus ThingSpeak uploads every 20 seconds |

The [React dashboard](dashboard) reads ThingSpeak feeds. Use the ThingSpeak sketch for this workflow. The existing upload code uses plain HTTP, which exposes the write key in transit. Use the local sketch until authenticated HTTPS is configured for cloud use.

## Hardware

![ESP32 sensor wiring](hardware/Sentinel_Hardware_Wiring_Diagram.png)

Connect SDA to GPIO 21, SCL to GPIO 22 and DS18B20 data to GPIO 4. Use a common ground and a 4.7 kΩ pull-up from the temperature data line to 3.3 V.

## Firmware setup

1. In Arduino IDE, install ESP32 board support, Adafruit MPU6050, Adafruit Unified Sensor, Adafruit BusIO, OneWire and DallasTemperature.
2. Install the separate Edge Impulse Arduino library `Sentinel_esp32_mpu_inferencing` v1.0.1 from the project owner or export it from the Sentinel_esp32_mpu project. The model is required and is not bundled here. The firmware expects 100 three-axis samples at 50 Hz.
3. In the chosen sketch folder, copy `secrets.h.example` to `secrets.h`. Fill in Wi-Fi details and, for cloud logging, the channel write key. Keep this file private.
4. Open the matching .ino file, select your ESP32 board and port, then upload. Open Serial Monitor at 115200 baud and visit the device IP on your local network.

## Dashboard

With Node.js and npm installed, run the following from the repository root.

```sh
cd dashboard
npm ci
npm run dev
```

Open the URL printed by Vite. In Settings enter the channel ID and a read key for private channels. See the [dashboard guide](dashboard/README.md) for field mappings.

## Example data

[100 telemetry records](data/sentinel-history.csv) from a prototype run include UTC timestamps, temperature, predicted class, confidence, acceleration, state and uptime. Predictions are model outputs and do not provide ground-truth labels.
