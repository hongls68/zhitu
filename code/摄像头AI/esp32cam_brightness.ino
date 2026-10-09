/*
 * ESP32-CAM 亮度分析障碍物检测 (方案A: 简单快速)
 * 
 * 功能: 拍灰度照片 → 分析左中右亮度 → 发指令给 Arduino
 * 
 * 接线:
 *   ESP32 TX (GPIO13) → Arduino D10
 *   ESP32 RX (GPIO14) ← Arduino D11 (建议加分压电阻)
 *   ESP32 GND → Arduino GND
 * 
 * 指令协议:
 *   'S' = 急停 (三区域全暗)
 *   'W' = 前方警告 (中间暗)
 *   'L' = 左侧障碍
 *   'R' = 右侧障碍
 *   'C' = 安全 (Clear)
 */

#include "esp_camera.h"

// ============ ESP32-CAM 引脚定义 ============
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

// ============ 串口通信 ============
#define ARDUINO_TX_PIN  13
#define ARDUINO_RX_PIN  14

HardwareSerial ArduinoSerial(1);

// ============ 检测参数 ============
#define DARK_THRESHOLD    60
#define CHANGE_THRESHOLD  30
#define DETECT_INTERVAL   200

// ============ 指令 ============
#define CMD_CLEAR     'C'
#define CMD_WARN_F    'W'
#define CMD_WARN_L    'L'
#define CMD_WARN_R    'R'
#define CMD_EMERGENCY 'S'

unsigned long lastDetectTime = 0;
uint8_t prevAvgBrightness = 128;

struct ObstacleResult {
  uint8_t leftBrightness;
  uint8_t centerBrightness;
  uint8_t rightBrightness;
  bool leftObstacle;
  bool centerObstacle;
  bool rightObstacle;
};

void setup() {
  Serial.begin(115200);
  ArduinoSerial.begin(9600, SERIAL_8N1, ARDUINO_RX_PIN, ARDUINO_TX_PIN);
  
  Serial.println("ESP32-CAM 初始化中...");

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
  config.pixel_format = PIXFORMAT_GRAYSCALE;
  config.frame_size = FRAMESIZE_QQVGA;
  config.jpeg_quality = 12;
  config.fb_count = 1;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  config.grab_mode = CAMERA_GRAB_LATEST;

  if (esp_camera_init(&config) != ESP_OK) {
    Serial.println("摄像头初始化失败!");
    while (true) delay(1000);
  }
  
  Serial.println("摄像头就绪!");
}

void loop() {
  unsigned long now = millis();
  
  if (now - lastDetectTime >= DETECT_INTERVAL) {
    lastDetectTime = now;

    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) return;

    ObstacleResult r = analyzeFrame(fb->buf, fb->len);
    char cmd = resultToCommand(r);
    ArduinoSerial.write(cmd);

    Serial.printf("左:%d 中:%d 右:%d → %c\n",
      r.leftBrightness, r.centerBrightness, r.rightBrightness, cmd);

    esp_camera_fb_return(fb);
  }
}

ObstacleResult analyzeFrame(uint8_t *buf, size_t len) {
  ObstacleResult r = {0};
  int w = 160, h = 120, tw = w / 3;
  long lS=0, cS=0, rS=0;
  int lC=0, cC=0, rC=0;

  for (int y = h/3; y < h; y++) {
    for (int x = 0; x < w; x++) {
      int idx = y * w + x;
      if (idx >= (int)len) continue;
      uint8_t p = buf[idx];
      if (x < tw) { lS += p; lC++; }
      else if (x < tw*2) { cS += p; cC++; }
      else { rS += p; rC++; }
    }
  }

  r.leftBrightness = lC > 0 ? lS/lC : 128;
  r.centerBrightness = cC > 0 ? cS/cC : 128;
  r.rightBrightness = rC > 0 ? rS/rC : 128;

  r.leftObstacle = r.leftBrightness < DARK_THRESHOLD;
  r.centerObstacle = r.centerBrightness < DARK_THRESHOLD;
  r.rightObstacle = r.rightBrightness < DARK_THRESHOLD;

  uint8_t avg = (r.leftBrightness + r.centerBrightness + r.rightBrightness) / 3;
  if (prevAvgBrightness > avg && (prevAvgBrightness - avg) > CHANGE_THRESHOLD) {
    r.centerObstacle = true;
  }
  prevAvgBrightness = avg;

  return r;
}

char resultToCommand(ObstacleResult r) {
  if (r.centerObstacle && r.leftObstacle && r.rightObstacle) return CMD_EMERGENCY;
  if (r.centerObstacle) return CMD_WARN_F;
  if (r.leftObstacle && r.rightObstacle) return CMD_WARN_F;
  if (r.leftObstacle) return CMD_WARN_L;
  if (r.rightObstacle) return CMD_WARN_R;
  return CMD_CLEAR;
}
