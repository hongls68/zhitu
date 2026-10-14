/*
 * 光敏电阻模块测试
 * 接线: VCC->5V, GND->GND, AO->A0
 */

#define PHOTO_PIN A0

void setup() {
  Serial.begin(9600);
  Serial.println("光敏电阻模块测试开始");
  Serial.println("用手遮住模块，看数值变化");
}

void loop() {
  int lightLevel = analogRead(PHOTO_PIN);

  Serial.print("光线强度: ");
  Serial.print(lightLevel);

  if (lightLevel > 700) {
    Serial.println(" (很亮)");
  } else if (lightLevel > 400) {
    Serial.println(" (正常)");
  } else if (lightLevel > 200) {
    Serial.println(" (较暗)");
  } else {
    Serial.println(" (很暗 - 夜间模式)");
  }

  delay(500);
}
