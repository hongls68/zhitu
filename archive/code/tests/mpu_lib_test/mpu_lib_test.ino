/*
 * MPU6050 库诊断
 *
 * 背景：mpu_test 能读到加速度，但 Adafruit_MPU6050 的 begin() 返回失败。
 * 这个程序把 WHO_AM_I 和 begin() 的结果直接打出来，定位是芯片 ID 不被库认，
 * 还是地址不对。
 *
 * 串口波特率 115200
 */

#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

Adafruit_MPU6050 mpu;

uint8_t readWho(uint8_t addr) {
  Wire.beginTransmission(addr);
  Wire.write(0x75);
  if (Wire.endTransmission(false) != 0) return 0xFF;
  Wire.requestFrom(addr, (uint8_t)1);
  return Wire.available() ? Wire.read() : 0xFF;
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Wire.begin();
  delay(100);

  Serial.println("\n\n=== MPU6050 库诊断 ===");

  uint8_t who68 = readWho(0x68);
  uint8_t who69 = readWho(0x69);
  Serial.print("0x68 WHO_AM_I = 0x");
  Serial.println(who68, HEX);
  Serial.print("0x69 WHO_AM_I = 0x");
  Serial.println(who69, HEX);

  Serial.println("");
  Serial.print("mpu.begin()       -> ");
  Serial.println(mpu.begin() ? "成功" : "失败");

  Serial.print("mpu.begin(0x69)   -> ");
  Serial.println(mpu.begin(0x69) ? "成功" : "失败");

  Serial.println("\n--- 判读 ---");
  Serial.println("WHO_AM_I: 0x68=MPU6050  0x70=MPU6500  0x71=MPU9250  0x98=克隆片");
  Serial.println("Adafruit 库只认 0x68/0x70/0x71；读到 0x98 就会 begin 失败");
  Serial.println("0x68 有响应但两个 begin 都失败 -> 库版本问题或 I2C 速率问题");
}

void loop() {
}
