#include <WiFi.h>
#include <WiFiClient.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <math.h>
#include <string.h>
#include <Sentinel_esp32_mpu_inferencing.h>

// ----------- CONFIGURATION -----------
#include "secrets.h"  // Copy secrets.h.example to secrets.h and fill it in locally.

const char* THINGSPEAK_UPDATE_URL = "http://api.thingspeak.com/update";
constexpr unsigned long THINGSPEAK_INTERVAL_MS = 20000; // 20 seconds

constexpr int SDA_PIN = 21;
constexpr int SCL_PIN = 22;
constexpr int TEMP_PIN = 4;

// Demo threshold only. Calibrate with measurements from the target machine.
constexpr float TEMP_WARNING_C = 45.0f;
constexpr float AI_WARNING_CONFIDENCE = 0.65f;

// Must match the Edge Impulse training configuration.
constexpr uint32_t SAMPLE_INTERVAL_US = 20000; // 50 Hz

// ----------- HARDWARE -----------
Adafruit_MPU6050 mpu;
OneWire oneWire(TEMP_PIN);
DallasTemperature tempSensor(&oneWire);
WebServer server(80);

bool mpuReady = false;
bool tempReady = false;

float temperatureC = NAN;
float aiConfidence = NAN;
String aiPrediction = "NOT_READY";
String aiStatus = "WAITING";

unsigned long tempRequestStarted = 0;
unsigned long lastTempRequest = 0;
bool tempConversionPending = false;
unsigned long lastInferenceMs = 0;
bool inferenceReady = false;
unsigned long lastThingSpeakUpdateMs = 0;
unsigned long lastWifiReconnectAttemptMs = 0;

float lastAccelX = NAN;
float lastAccelY = NAN;
float lastAccelZ = NAN;

// 100 samples x 3 axes = 300 values (size comes from model metadata).
static float features[EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE];

// ----------- EDGE IMPULSE DATA CALLBACK -----------
int raw_feature_get_data(size_t offset, size_t length, float *out_ptr) {
  if (offset + length > EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE) {
    return -1;
  }
  memcpy(out_ptr, features + offset, length * sizeof(float));
  return 0;
}

// ----------- TEMPERATURE UPDATE -----------
void updateTemperature() {
  if (!tempReady) return;

  unsigned long now = millis();

  if (tempConversionPending && now - tempRequestStarted >= 800) {
    float t = tempSensor.getTempCByIndex(0);

    if (t != DEVICE_DISCONNECTED_C && t >= -55.0f && t <= 125.0f) {
      temperatureC = t;
    } else {
      temperatureC = NAN;
    }

    tempConversionPending = false;
    lastTempRequest = now;
  }

  if (!tempConversionPending && now - lastTempRequest >= 2000) {
    tempSensor.requestTemperatures();
    tempRequestStarted = millis();
    tempConversionPending = true;
  }
}

// ----------- MPU6050 WINDOW COLLECTION -----------
bool collectSensorWindow() {
  if (!mpuReady) return false;

  sensors_event_t accel, gyro, sensorTemp;
  int32_t nextSample = (int32_t)micros();

  for (size_t i = 0; i < EI_CLASSIFIER_RAW_SAMPLE_COUNT; i++) {
    // Keep the 50 Hz sample interval used during model training.
    while ((int32_t)((int32_t)micros() - nextSample) < 0) {
      // Deliberately keep this sampling loop free of network/Serial work
      // to minimize timing jitter in the model input.
    }

    nextSample += SAMPLE_INTERVAL_US;
    mpu.getEvent(&accel, &gyro, &sensorTemp);

    size_t index = i * EI_CLASSIFIER_RAW_SAMPLES_PER_FRAME;
    features[index] = accel.acceleration.x;
    features[index + 1] = accel.acceleration.y;
    features[index + 2] = accel.acceleration.z;

    // Retain the most recent sample for cloud telemetry.
    lastAccelX = accel.acceleration.x;
    lastAccelY = accel.acceleration.y;
    lastAccelZ = accel.acceleration.z;
  }

  return true;
}

// ----------- EDGE IMPULSE INFERENCE -----------
void runInference() {
  if (!collectSensorWindow()) {
    aiPrediction = "SENSOR_ERROR";
    aiConfidence = NAN;
    aiStatus = "SENSOR_CHECK";
    return;
  }

  signal_t signal;
  signal.total_length = EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE;
  signal.get_data = &raw_feature_get_data;

  ei_impulse_result_t result = { 0 };
  EI_IMPULSE_ERROR error = run_classifier(&signal, &result, false);

  if (error != EI_IMPULSE_OK) {
    aiPrediction = "INFERENCE_ERROR";
    aiConfidence = NAN;
    aiStatus = "ERROR";
    Serial.print("Edge Impulse error: ");
    Serial.println(error);
    return;
  }

  float highestScore = -1.0f;
  const char* bestLabel = "uncertain";

  Serial.println("\n========== SENTINEL AI ==========");
  for (size_t i = 0; i < EI_CLASSIFIER_LABEL_COUNT; i++) {
    float score = result.classification[i].value;

    Serial.print(ei_classifier_inferencing_categories[i]);
    Serial.print(": ");
    Serial.println(score, 4);

    if (score > highestScore) {
      highestScore = score;
      bestLabel = ei_classifier_inferencing_categories[i];
    }
  }

  aiPrediction = String(bestLabel);
  aiConfidence = highestScore;
  aiStatus = (highestScore >= AI_WARNING_CONFIDENCE) ? "READY" : "LOW_CONFIDENCE";

  Serial.print("Prediction: ");
  Serial.println(aiPrediction);
  Serial.print("Confidence: ");
  Serial.print(highestScore * 100.0f, 2);
  Serial.println("%");
  Serial.print("DSP time: ");
  Serial.print(result.timing.dsp);
  Serial.println(" ms");
  Serial.print("Inference time: ");
  Serial.print(result.timing.classification);
  Serial.println(" ms");
  Serial.println("=================================\n");
}

// ----------- THINGSPEAK CLOUD LOGGING -----------
String getState();

int classificationCode() {
  if (aiPrediction == "still") return 0;
  if (aiPrediction == "handling") return 1;
  if (aiPrediction == "vibration") return 2;
  return 3; // unknown / inference error
}

int systemStateCode() {
  String state = getState();
  if (state == "NORMAL") return 0;
  if (state == "HANDLING") return 1;
  if (state == "WARNING") return 2;
  if (state == "SENSOR_CHECK") return 3;
  return 4; // CHECK_AI or another state
}

void uploadThingSpeak() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("ThingSpeak: skipped (Wi-Fi disconnected)");
    return;
  }

  if (String(THINGSPEAK_WRITE_API_KEY) == "YOUR_THINGSPEAK_WRITE_API_KEY") {
    Serial.println("ThingSpeak: skipped (add your Write API key)");
    return;
  }

  WiFiClient client;
  HTTPClient http;
  http.setTimeout(5000);

  if (!http.begin(client, THINGSPEAK_UPDATE_URL)) {
    Serial.println("ThingSpeak: could not start HTTP connection");
    return;
  }

  http.addHeader("Content-Type", "application/x-www-form-urlencoded");

  String body = "api_key=" + String(THINGSPEAK_WRITE_API_KEY);
  if (!isnan(temperatureC)) body += "&field1=" + String(temperatureC, 2);
  body += "&field2=" + String(classificationCode());
  if (!isnan(aiConfidence)) body += "&field3=" + String(aiConfidence, 4);
  if (!isnan(lastAccelX)) body += "&field4=" + String(lastAccelX, 4);
  if (!isnan(lastAccelY)) body += "&field5=" + String(lastAccelY, 4);
  if (!isnan(lastAccelZ)) body += "&field6=" + String(lastAccelZ, 4);
  body += "&field7=" + String(systemStateCode());
  body += "&field8=" + String(millis() / 1000UL);

  int responseCode = http.POST(body);
  String responseBody = http.getString();

  if (responseCode == HTTP_CODE_OK && responseBody.toInt() > 0) {
    Serial.print("ThingSpeak: upload successful, entry ");
    Serial.println(responseBody);
  } else {
    Serial.print("ThingSpeak: upload failed, HTTP code ");
    Serial.print(responseCode);
    Serial.print(", response: ");
    Serial.println(responseBody);
  }

  http.end();
}

// ----------- SYSTEM STATE -----------
String getState() {
  if (!mpuReady || !tempReady || isnan(temperatureC) || !inferenceReady) {
    return "SENSOR_CHECK";
  }

  if (temperatureC > TEMP_WARNING_C) {
    return "WARNING";
  }

  if (aiStatus == "LOW_CONFIDENCE" || aiStatus == "ERROR") {
    return "CHECK_AI";
  }

  if (aiPrediction == "vibration" &&
      !isnan(aiConfidence) &&
      aiConfidence >= AI_WARNING_CONFIDENCE) {
    return "WARNING";
  }

  if (aiPrediction == "handling") {
    return "HANDLING";
  }

  if (aiPrediction == "still") {
    return "NORMAL";
  }

  return "CHECK_AI";
}

// ----------- JSON API -----------
String makeJson() {
  String json = "{";

  json += "\"temperature_c\":";
  json += isnan(temperatureC) ? "null" : String(temperatureC, 2);

  json += ",\"ai_prediction\":\"" + aiPrediction + "\"";
  json += ",\"ai_confidence\":";
  json += isnan(aiConfidence) ? "null" : String(aiConfidence, 4);

  json += ",\"ai_status\":\"" + aiStatus + "\"";
  json += ",\"mpu6050_ok\":";
  json += mpuReady ? "true" : "false";

  json += ",\"ds18b20_ok\":";
  json += (!isnan(temperatureC)) ? "true" : "false";

  json += ",\"state\":\"" + getState() + "\"";
  json += "}";

  return json;
}

// ----------- WEB DASHBOARD -----------
const char DASHBOARD[] PROGMEM = R"HTML(
<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sentinel MVP</title>
<style>
body { font-family: Arial,sans-serif; max-width:760px; margin:30px auto; padding:0 16px; background:#f3f5f7; color:#18212b; }
.card { background:white; border-radius:12px; padding:20px; margin:14px 0; }
.value { font-size:2rem; font-weight:bold; margin-top:8px; overflow-wrap:anywhere; }
.muted { color:#596579; }
.small { font-size:.9rem; line-height:1.5; }
</style>
</head>
<body>
<h1>Sentinel</h1>
<p class="muted">ESP32 condition-monitoring MVP with local Edge Impulse inference and cloud logging</p>

<div class="card">
  <div>System state</div>
  <div class="value" id="state">Connecting...</div>
  <p class="muted" id="connection">Waiting for data...</p>
</div>

<div class="card">
  <div>Temperature</div>
  <div class="value" id="temp">--</div>
  <p class="muted" id="tempStatus">Checking sensor...</p>
</div>

<div class="card">
  <div>AI vibration classification</div>
  <div class="value" id="prediction">--</div>
  <p class="muted" id="confidence">Waiting for inference...</p>
  <p class="muted" id="aiStatus"></p>
</div>

<p class="small muted">
AI labels describe the classes used to train this prototype (still, handling, vibration).
Temperature and AI warning thresholds require validation on the target machine.
This prototype does not certify machine safety or predict failures.
</p>

<script>
async function refresh() {
  try {
    const response = await fetch('/api/data', {cache:'no-store'});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const d = await response.json();

    document.getElementById('state').textContent = d.state;
    document.getElementById('connection').textContent =
      'ESP32 connected; readings update after each inference window';

    document.getElementById('temp').textContent =
      d.temperature_c === null ? '--' : d.temperature_c + ' °C';
    document.getElementById('tempStatus').textContent =
      d.ds18b20_ok ? 'DS18B20 connected' : 'Temperature unavailable';

    document.getElementById('prediction').textContent = d.ai_prediction;
    document.getElementById('confidence').textContent =
      d.ai_confidence === null ? 'Confidence unavailable' :
      'Confidence: ' + (d.ai_confidence * 100).toFixed(2) + '%';
    document.getElementById('aiStatus').textContent = 'AI status: ' + d.ai_status;
  } catch (error) {
    document.getElementById('state').textContent = 'DISCONNECTED';
    document.getElementById('connection').textContent = 'Could not reach the ESP32';
  }
}
refresh();
setInterval(refresh, 1500);
</script>
</body>
</html>
)HTML";

void handleRoot() {
  server.send_P(200, "text/html", DASHBOARD);
}

void handleData() {
  server.send(200, "application/json", makeJson());
}

// ----------- SETUP -----------
void setup() {
  Serial.begin(115200);
  delay(1000);

  Serial.println("\nSENTINEL V3 - EDGE IMPULSE + THINGSPEAK");

  Wire.begin(SDA_PIN, SCL_PIN);

  if (mpu.begin()) {
    mpuReady = true;
    mpu.setAccelerometerRange(MPU6050_RANGE_4_G);
    mpu.setGyroRange(MPU6050_RANGE_500_DEG);
    mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);
    Serial.println("MPU6050: PASS");
  } else {
    Serial.println("MPU6050: FAIL - check I2C wiring");
  }

  tempSensor.begin();
  tempReady = tempSensor.getDeviceCount() > 0;

  Serial.print("DS18B20 devices found: ");
  Serial.println(tempSensor.getDeviceCount());

  if (tempReady) {
    tempSensor.setWaitForConversion(false);
    tempSensor.requestTemperatures();
    tempRequestStarted = millis();
    tempConversionPending = true;
  } else {
    Serial.println("DS18B20: FAIL - check DATA/pull-up");
  }

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  Serial.print("Connecting to Wi-Fi");
  unsigned long start = millis();

  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(500);
    Serial.print(".");
  }

  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Dashboard: http://");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("Wi-Fi failed; check SSID/password.");
  }

  server.on("/", HTTP_GET, handleRoot);
  server.on("/api/data", HTTP_GET, handleData);
  server.begin();

  Serial.print("Model frequency: ");
  Serial.print(EI_CLASSIFIER_FREQUENCY);
  Serial.println(" Hz");
  Serial.print("Samples per window: ");
  Serial.println(EI_CLASSIFIER_RAW_SAMPLE_COUNT);
  Serial.print("Input values per window: ");
  Serial.println(EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE);

  Serial.println("Sentinel V3 started.");
}

// ----------- MAIN LOOP -----------
void loop() {
  server.handleClient();
  updateTemperature();

  // One inference uses a complete 2-second sample window.
  // This first integration keeps the model's sampling timing clean;
  // dashboard requests may wait while the ESP32 collects that window.
  if (mpuReady && millis() - lastInferenceMs >= 2000) {
    lastInferenceMs = millis();
    runInference();
    inferenceReady = (aiStatus == "READY" || aiStatus == "LOW_CONFIDENCE");
    updateTemperature();
  }

  // ThingSpeak accepts updates at a limited rate; upload at most once per 20 s.
  if (inferenceReady && millis() - lastThingSpeakUpdateMs >= THINGSPEAK_INTERVAL_MS) {
    lastThingSpeakUpdateMs = millis();
    uploadThingSpeak();
  }

  // Attempt Wi-Fi reconnection periodically without blocking the main loop.
  if (WiFi.status() != WL_CONNECTED && millis() - lastWifiReconnectAttemptMs >= 10000) {
    lastWifiReconnectAttemptMs = millis();
    WiFi.reconnect();
  }

  server.handleClient();

  static unsigned long lastLog = 0;
  if (millis() - lastLog >= 2000) {
    lastLog = millis();
    Serial.println(makeJson());
  }
}
