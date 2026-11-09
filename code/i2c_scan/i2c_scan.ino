// I2C 扫描器 —— 仅用于排查 MPU6050 为什么 init 失败
// 烧这个会临时覆盖主固件，诊断完记得烧回 guide_cane_v9（36fe882）
// 接线：MPU 的 SDA->A4、SCL->A5（硬件 I2C，Wire 总线）
//       注意：MAX30102 走的是软件 I2C(A1/A2)，不在这条总线上，扫描看不到它
#include <Wire.h>

void setup() {
  Wire.begin();                 // 主机模式，A4=SDA A5=SCL
  Serial.begin(115200);
  while (!Serial);
  Serial.println("\n=== I2C 总线扫描 ===");
  Serial.println("（MPU6050 正常应在 0x68；若 AD0 接了 VCC 会在 0x69）");
}

void loop() {
  byte error, address;
  int found = 0;
  Serial.println("扫描中...");
  for (address = 1; address < 127; address++) {
    Wire.beginTransmission(address);
    error = Wire.endTransmission();
    if (error == 0) {
      Serial.print("发现设备 @ 0x");
      if (address < 16) Serial.print("0");
      Serial.println(address, HEX);
      found++;
    }
  }
  if (found == 0)
    Serial.println(">>> 总线上没有任何设备 —— 物理层问题：供电没到 / 接线松脱 / A4A5 缺上拉电阻");
  else
    Serial.println(">>> 扫描结束（上面就是总线上活着的设备）");
  Serial.println();
  delay(3000);
}
