/*
 * I2C 扫描 —— 诊断 MPU6050 / MAX30102 为什么连不上
 *
 * 用法：
 *   1. 烧这个程序
 *   2. 打开串口监视器，115200
 *   3. 看扫到哪些地址
 *
 * 正常应该看到：
 *   0x68 或 0x70  → MPU6050
 *   0x57          → MAX30102
 *
 * 一个都没有 → SDA/SCL 接反，或 VCC/GND 没接
 */

#include <Wire.h>

void setup() {
  Serial.begin(115200);
  delay(800);

  Serial.println();
  Serial.println("========================================");
  Serial.println("  I2C 扫描（硬件 I2C：A4=SDA, A5=SCL）");
  Serial.println("========================================");

  Wire.begin();

  int found = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    uint8_t err = Wire.endTransmission();

    if (err == 0) {
      Serial.print("  [找到] 0x");
      if (addr < 16) Serial.print("0");
      Serial.print(addr, HEX);

      if (addr == 0x68 || addr == 0x70) Serial.println("   ← MPU6050");
      else if (addr == 0x57)            Serial.println("   ← MAX30102");
      else                              Serial.println("   ← 未知设备");

      found++;
    }
  }

  Serial.println("----------------------------------------");
  if (found == 0) {
    Serial.println("  一个设备都没扫到");
    Serial.println();
    Serial.println("  检查这四项：");
    Serial.println("    1. SDA 是否接 A4（不是 A5）");
    Serial.println("    2. SCL 是否接 A5（不是 A4）");
    Serial.println("    3. VCC 是否接 5V");
    Serial.println("    4. GND 是否接 GND");
    Serial.println();
    Serial.println("  SDA/SCL 接反是最常见的原因。");
  } else {
    Serial.print("  共扫到 ");
    Serial.print(found);
    Serial.println(" 个设备");
    Serial.println();
    Serial.println("  MPU6050 扫到了 → 接线没问题，问题在别处");
    Serial.println("  MAX30102 没扫到 → 它走软件 I2C（A1/A2），");
    Serial.println("                     硬件扫描看不到它，正常");
  }
  Serial.println("========================================");
}

void loop() {
  delay(2000);
}
