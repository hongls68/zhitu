/*
 * I2C 设备扫描（排查 MPU6050 / MAX30102 找不到）
 *
 * 同时扫两条总线：
 *   硬件 I2C  A4/A5  -> 应该看到 0x68 (MPU6050)
 *   软件 I2C  A1/A2  -> 应该看到 0x57 (MAX30102)
 *
 * 串口波特率 115200
 */

#include <Wire.h>
#include <SoftwareWire.h>

SoftwareWire sw(A1, A2);

void scanHardware() {
  Serial.println("\n=== 硬件 I2C 扫描（A4/A5）===");
  int found = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.print("  找到设备 0x");
      if (addr < 16) Serial.print("0");
      Serial.println(addr, HEX);
      found++;
    }
  }
  if (found == 0) Serial.println("  一个都没找到");
  else Serial.println("  预期：MPU6050 = 0x68");
}

void scanSoftware() {
  Serial.println("\n=== 软件 I2C 扫描（A1/A2）===");
  int found = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    sw.beginTransmission(addr);
    if (sw.endTransmission() == 0) {
      Serial.print("  找到设备 0x");
      if (addr < 16) Serial.print("0");
      Serial.println(addr, HEX);
      found++;
    }
  }
  if (found == 0) Serial.println("  一个都没找到");
  else Serial.println("  预期：MAX30102 = 0x57");
}

void setup() {
  Serial.begin(115200);
  delay(500);

  Wire.begin();
  sw.begin();

  Serial.println("\n\n=== I2C 扫描开始 ===");
  scanHardware();
  scanSoftware();
  Serial.println("\n=== 扫描结束（按复位键重扫）===");
}

void loop() {
  // 空
}
