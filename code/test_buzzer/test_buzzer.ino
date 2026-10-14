/*
 * 蜂鸣器测试
 * 接线: 正极->D9, 负极->GND
 */

#define BUZZER_PIN 9

void setup() {
  Serial.begin(9600);
  pinMode(BUZZER_PIN, OUTPUT);
  Serial.println("蜂鸣器测试开始");
  Serial.println("会响1秒，停1秒，循环");
}

void loop() {
  Serial.println("响...");
  digitalWrite(BUZZER_PIN, HIGH);
  delay(1000);

  Serial.println("停...");
  digitalWrite(BUZZER_PIN, LOW);
  delay(1000);
}
