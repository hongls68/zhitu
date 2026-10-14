/*
 * 左侧超声波测试
 * 接线: VCC->5V, GND->GND, TRIG->D4, ECHO->D7
 */

#define TRIG_PIN 4
#define ECHO_PIN 7

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  Serial.println("左侧超声波测试开始");
  Serial.println("把手放在传感器左侧，看距离变化");
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration = pulseIn(ECHO_PIN, HIGH, 30000);

  if (duration == 0) {
    Serial.println("超时 - 检查接线");
  } else {
    int distance = duration * 0.034 / 2;
    Serial.print("距离: ");
    Serial.print(distance);
    Serial.println(" cm");
  }

  delay(200);
}
