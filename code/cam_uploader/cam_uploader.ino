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

// 配置集中在 code/config.h，改完运行 python tools/sync_config.py
#include "config.h"

const char* WIFI_SSID  = ZT_WIFI_SSID;
const char* WIFI_PASS  = ZT_WIFI_PASS;
const char* SERVER_URL = ZT_VISION_URL;

#define DBG 0          // 1 = 打印日志（会干扰 Uno，调试时才开）
#define SEND_INTERVAL 1500   // 每隔多久拍一次（毫秒）
#define LED_PIN 33     // 板载红灯，低电平亮
// =================================================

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
  if (!camOK) { delay(2000); return; }

  // 拍照
  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    LOG("capture fail\n");
    delay(1000);
    return;
  }

  // 上传
  String code = upload(fb->buf, fb->len);
  size_t len = fb->len;
  esp_camera_fb_return(fb);

  // 发给 Uno：只发一个字符
  if (code.length() > 0) {
    Serial.write(code[0]);
    LOG("sent %c (%u KB)\n", code[0], len / 1024);
  } else {
    LOG("upload fail (%u KB)\n", len / 1024);
  }

  delay(SEND_INTERVAL);
}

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
