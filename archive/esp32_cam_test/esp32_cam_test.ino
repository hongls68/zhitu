/*
 * ESP32-CAM + Arduino 通信测试
 * 
 * 接线:
 *   ESP32-CAM 5V → Arduino 5V
 *   ESP32-CAM GND → Arduino GND
 *   ESP32-CAM U0T (TX) → 分压后 → Arduino D12
 *   ESP32-CAM U0R (RX) → Arduino D13
 * 
 * 功能: Arduino 接收 ESP32-CAM 发来的数据并显示在串口
 */

#include <SoftwareSerial.h>

// ESP32-CAM 通信引脚
#define ESP_RX 13    // Arduino 接收 ESP32 数据
#define ESP_TX 12    // Arduino 发送数据给 ESP32

SoftwareSerial espSerial(ESP_RX, ESP_TX);

void setup() {
  Serial.begin(115200);      // 电脑串口监视器
  espSerial.begin(115200);   // ESP32-CAM 通信
  
  Serial.println("=== ESP32-CAM 通信测试 ===");
  Serial.println("等待 ESP32-CAM 数据...");
}

void loop() {
  // 接收 ESP32-CAM 数据
  if (espSerial.available()) {
    String data = espSerial.readStringUntil('\n');
    Serial.print("ESP32: ");
    Serial.println(data);
  }
  
  // 可以从电脑串口发送命令给 ESP32
  if (Serial.available()) {
    String cmd = Serial.readStringUntil('\n');
    espSerial.println(cmd);
    Serial.print("发送: ");
    Serial.println(cmd);
  }
}
