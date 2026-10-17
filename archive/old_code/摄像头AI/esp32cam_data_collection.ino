/*
 * ESP32-CAM 数据采集程序 (用于 Edge Impulse 训练)
 * 
 * 功能: ESP32-CAM 变成 WiFi 摄像头，Edge Impulse 网站自动拍照采集
 * 
 * 使用方法:
 *   1. 修改 WiFi 名称和密码
 *   2. 上传到 ESP32-CAM
 *   3. 打开串口监视器(115200)看 IP 地址
 *   4. 在 Edge Impulse 网站填入 IP 地址开始采集
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include "esp_camera.h"

// ============ 修改这里 ============
const char* ssid = "你的WiFi名称";     // ← 改成你的WiFi
const char* password = "你的WiFi密码"; // ← 改成你的密码
// =================================

// ESP32-CAM 引脚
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

#include <WebServer.h>
#include <WiFiClient.h>

WebServer server(80);

// 处理 Edge Impulse 数据请求
void handleData() {
  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    server.send(500, "text/plain", "Camera capture failed");
    return;
  }
  
  WiFiClient client = server.client();
  client.write(fb->buf, fb->len);
  esp_camera_fb_return(fb);
}

void setup() {
  Serial.begin(115200);
  Serial.println("连接 WiFi...");
  
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  
  Serial.println();
  Serial.print("WiFi 连接成功! IP 地址: ");
  Serial.println(WiFi.localIP());
  Serial.println("把这个 IP 填到 Edge Impulse 网站里");
  
  // 初始化摄像头
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_QVGA;
  config.jpeg_quality = 12;
  config.fb_count = 1;
  
  if (esp_camera_init(&config) != ESP_OK) {
    Serial.println("摄像头初始化失败!");
    while (true) delay(1000);
  }
  
  server.on("/", HTTP_GET, []() {
    server.send(200, "text/plain", "ESP32-CAM Data Collection");
  });
  server.on("/data", HTTP_GET, handleData);
  server.begin();
  Serial.println("HTTP 服务器已启动");
}

void loop() {
  server.handleClient();
}
