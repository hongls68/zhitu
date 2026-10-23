/*
 * MPU6050 原始测试（不依赖 Adafruit 库）
 *
 * 用途：Adafruit_MPU6050 初始化失败时，判断到底是
 *       ① 硬件没通  ② 地址不对（AD0 被拉高）  ③ 库/芯片型号问题
 *
 * 串口波特率 115200
 */

#include <Wire.h>

uint8_t mpuAddr = 0;

uint8_t readReg(uint8_t addr, uint8_t reg) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return 0xFF;
  Wire.requestFrom(addr, (uint8_t)1);
  if (Wire.available()) return Wire.read();
  return 0xFF;
}

void writeReg(uint8_t addr, uint8_t reg, uint8_t val) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission();
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Wire.begin();
  delay(100);

  Serial.println("\n\n=== MPU6050 原始测试（A4=SDA / A5=SCL）===");

  // 1. 在 0x68 和 0x69 两个地址上找
  uint8_t candidates[2] = {0x68, 0x69};
  for (int i = 0; i < 2; i++) {
    uint8_t a = candidates[i];
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      mpuAddr = a;
      uint8_t who = readReg(a, 0x75);
      Serial.print("  地址 0x");
      Serial.print(a, HEX);
      Serial.print(" 有响应，WHO_AM_I = 0x");
      Serial.println(who, HEX);
    }
  }

  if (mpuAddr == 0) {
    Serial.println("\n[失败] 0x68 和 0x69 都没有响应");
    Serial.println("  1) SDA 必须接 A4，SCL 必须接 A5（别接反）");
    Serial.println("  2) VCC 接 5V，GND 接 GND");
    Serial.println("  3) 换两根杜邦线");
    Serial.println("  4) 都不行 -> 模块可能坏了");
    return;
  }

  Serial.print("\n[成功] 使用地址 0x");
  Serial.println(mpuAddr, HEX);

  // 2. 唤醒（PWR_MGMT_1 的 sleep 位置 0）
  writeReg(mpuAddr, 0x6B, 0x00);
  delay(100);

  uint8_t pwr = readReg(mpuAddr, 0x6B);
  Serial.print("  PWR_MGMT_1 = 0x");
  Serial.print(pwr, HEX);
  Serial.println(pwr == 0x00 ? "  (已唤醒)" : "  (唤醒失败)");

  // 3. 量程 ±2g
  writeReg(mpuAddr, 0x1C, 0x00);
  delay(10);

  Serial.println("\n开始读加速度，静止时 |a| 应接近 9.8 m/s2：\n");
}

void loop() {
  if (mpuAddr == 0) return;

  Wire.beginTransmission(mpuAddr);
  Wire.write(0x3B);
  Wire.endTransmission(false);
  Wire.requestFrom(mpuAddr, (uint8_t)6);

  if (Wire.available() < 6) {
    Serial.println("读数据失败");
    delay(500);
    return;
  }

  int16_t ax = (Wire.read() << 8) | Wire.read();
  int16_t ay = (Wire.read() << 8) | Wire.read();
  int16_t az = (Wire.read() << 8) | Wire.read();

  float fx = ax / 16384.0 * 9.80665;
  float fy = ay / 16384.0 * 9.80665;
  float fz = az / 16384.0 * 9.80665;
  float mag = sqrt(fx * fx + fy * fy + fz * fz);

  Serial.print("ax="); Serial.print(fx, 2);
  Serial.print("  ay="); Serial.print(fy, 2);
  Serial.print("  az="); Serial.print(fz, 2);
  Serial.print("  |a|="); Serial.print(mag, 2);
  Serial.print(" ("); Serial.print(mag / 9.80665, 2); Serial.println(" g)");

  delay(300);
}
