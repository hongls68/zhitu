/*
 * 知途 · 摄像头端（ESP32-CAM）
 *
 * 拍照 → POST 到服务器 → 收到识别结果 → 发一个字符给 Uno（GPIO1 → Uno A3）
 *
 * 协议（单字符）：
 *   P = 人    V = 车    L = 红绿灯    N = 无障碍物
 *
 * 开发板：AI Thinker ESP32-CAM
 * 烧录：GPIO0 接 GND，烧完拔掉，按一下 RST
 *
 * 注意：Serial（GPIO1）用于给 Uno 发数据，所以默认不打印任何日志，
 *       否则日志字符会被 Uno 误当成识别结果。调试时把 DBG 改成 1，
 *       但记得先拔掉接 Uno 的那根线。
 */

#include "esp_camera.h"
#include <WiFi.h>
#include <HTTPClient.h>
#include <string.h>

// 配置集中在 code/config.h，改完运行 python tools/sync_config.py
#include "config.h"

const char* WIFI_SSID     = ZT_WIFI_SSID;
const char* WIFI_PASS     = ZT_WIFI_PASS;
const char* SERVER_URL    = ZT_VISION_URL;      // 拍照识别：POST /see
const char* TELEMETRY_URL = ZT_TELEMETRY_URL;   // 拐杖遥测：POST /telemetry

#define DBG 0          // 1 = 打印日志（会干扰 Uno，调试时才开）
#define SEND_INTERVAL 1500   // 每隔多久拍一次（毫秒）
#define LED_PIN 33     // 板载红灯，低电平亮

/* ---------- 拐杖遥测上传：让设备"一接电就自己上报" ----------
   接线（只需一根信号线）：
       Uno D1(TX) ──分压 1k+2k（或 330+330）──→ ESP32 GPIO13
       ESP32 GPIO14 不接：它若接 Uno D0，会和 USB 串口芯片抢线
   不接这根线也能正常拍照识别，只是 /telemetry 收不到数据。
   接线后网页的实时避障数据、/stats 统计才真正有内容。 */
#define TELEMETRY_ENABLE 1
#define TELEMETRY_MS     500
#define UNO_BAUD         115200
#define PIN_UNO_RX       13
#define PIN_UNO_TX       -1
// =================================================

HardwareSerial UnoSerial(2);          // UART2 读 Uno 的键值帧
static char unoLine[96];
static uint8_t unoLen = 0;
static char lastFrame[96] = "";
static unsigned long lastFrameAt = 0;
static unsigned long lastShot = 0, lastTelemetry = 0;

#if DBG
  #define LOG(...) Serial.printf(__VA_ARGS__)
#else
  #define LOG(...)
#endif

// AI Thinker ESP32-CAM 摄像头引脚（不能改）
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

bool camOK = false;

void setup() {
  Serial.begin(9600);          // 给 Uno 发数据
  delay(500);

#if TELEMETRY_ENABLE
  UnoSerial.begin(UNO_BAUD, SERIAL_8N1, PIN_UNO_RX, PIN_UNO_TX);
#endif

  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, HIGH);  // 灭

  // ---- 摄像头 ----
  camera_config_t cfg;
  cfg.ledc_channel = LEDC_CHANNEL_0;
  cfg.ledc_timer   = LEDC_TIMER_0;
  cfg.pin_d0 = Y2_GPIO_NUM;
  cfg.pin_d1 = Y3_GPIO_NUM;
  cfg.pin_d2 = Y4_GPIO_NUM;
  cfg.pin_d3 = Y5_GPIO_NUM;
  cfg.pin_d4 = Y6_GPIO_NUM;
  cfg.pin_d5 = Y7_GPIO_NUM;
  cfg.pin_d6 = Y8_GPIO_NUM;
  cfg.pin_d7 = Y9_GPIO_NUM;
  cfg.pin_xclk = XCLK_GPIO_NUM;
  cfg.pin_pclk = PCLK_GPIO_NUM;
  cfg.pin_vsync = VSYNC_GPIO_NUM;
  cfg.pin_href = HREF_GPIO_NUM;
  cfg.pin_sccb_sda = SIOD_GPIO_NUM;
  cfg.pin_sccb_scl = SIOC_GPIO_NUM;
  cfg.pin_pwdn = PWDN_GPIO_NUM;
  cfg.pin_reset = RESET_GPIO_NUM;
  cfg.xclk_freq_hz = 20000000;
  cfg.pixel_format = PIXFORMAT_JPEG;
  cfg.frame_size   = FRAMESIZE_QVGA;   // 320x240，够用且传得快
  cfg.jpeg_quality = 12;
  cfg.fb_count     = 1;

  if (esp_camera_init(&cfg) == ESP_OK) {
    camOK = true;
    LOG("camera ok\n");
  } else {
    LOG("camera fail\n");
  }

  // ---- WiFi ----
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  LOG("wifi...");

  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 15000) {
    delay(300);
    LOG(".");
  }

  if (WiFi.status() == WL_CONNECTED) {
    digitalWrite(LED_PIN, LOW);   // 常亮 = 已连上
    LOG("\nwifi ok: %s\n", WiFi.localIP().toString().c_str());
  } else {
    LOG("\nwifi fail\n");
  }
}

void loop() {
  // 每轮都读 Uno：Uno 10Hz 发帧，串口缓冲只有 64 字节，不勤读就会丢帧
  pollUno();

#if TELEMETRY_ENABLE
  if (millis() - lastTelemetry >= TELEMETRY_MS) {
    lastTelemetry = millis();
    postTelemetry();
  }
#endif

  if (!camOK) { delay(100); return; }

  // 拍照：改成非阻塞，否则 delay 期间读不到 Uno，遥测会断
  if (millis() - lastShot >= SEND_INTERVAL) {
    lastShot = millis();
    shootAndUpload();
  }
}

void shootAndUpload() {
  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    LOG("capture fail\n");
    return;
  }

  String code = upload(fb->buf, fb->len);
  size_t len = fb->len;
  esp_camera_fb_return(fb);

  // 发给 Uno：只发一个字符（USE_CAM_LINK=1 才有意义，现在没接线）
  if (code.length() > 0) {
    Serial.write(code[0]);
    LOG("sent %c (%u KB)\n", code[0], len / 1024);
  } else {
    LOG("upload fail (%u KB)\n", len / 1024);
  }
}

#if TELEMETRY_ENABLE
// 逐字符读 Uno，按行切；只保留带 '=' 的键值帧（形如 F=120,L=88,RT=400,...）
void pollUno() {
  while (UnoSerial.available()) {
    char c = (char)UnoSerial.read();
    if (c == '\n' || c == '\r') {
      if (unoLen >= 8) {
        unoLine[unoLen] = 0;
        if (strchr(unoLine, '=')) {
          strncpy(lastFrame, unoLine, sizeof(lastFrame) - 1);
          lastFrame[sizeof(lastFrame) - 1] = 0;
          lastFrameAt = millis();
        }
      }
      unoLen = 0;
    } else if (unoLen < sizeof(unoLine) - 1) {
      unoLine[unoLen++] = c;
    } else {
      unoLen = 0;          // 超长行丢弃，别把缓冲写爆
    }
  }
}

// 每 500ms 把最新一帧原样 POST 到 /telemetry（服务端按 k=v 解析）
void postTelemetry() {
  if (WiFi.status() != WL_CONNECTED) return;
  if (lastFrame[0] == 0) return;
  if (millis() - lastFrameAt > 3000) return;   // 数据太旧 = Uno 没在发，别硬传

  WiFiClient client;
  HTTPClient http;
  http.setTimeout(3000);
  if (!http.begin(client, TELEMETRY_URL)) return;
  http.addHeader("Content-Type", "text/plain");
  http.POST((uint8_t*)lastFrame, strlen(lastFrame));
  http.end();
}
#endif

// 返回 "P" / "V" / "L" / "N"，失败返回空
String upload(uint8_t *buf, size_t len) {
  if (WiFi.status() != WL_CONNECTED) return "";

  WiFiClient client;
  HTTPClient http;
  http.setTimeout(8000);

  if (!http.begin(client, SERVER_URL)) return "";

  http.addHeader("Content-Type", "application/octet-stream");
  int status = http.POST(buf, len);

  String result = "";
  if (status == 200) {
    String body = http.getString();
    int i = body.indexOf("\"code\":\"");
    if (i >= 0 && i + 8 < (int)body.length()) {
      result = String(body.charAt(i + 8));
    }
  }
  http.end();
  return result;
}
