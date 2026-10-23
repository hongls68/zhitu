/*
 * 前方超声波测试
 * 接线: VCC->5V, GND->GND, TRIG->D2, ECHO->D3
 */

#define TRIG_PIN 2
#define ECHO_PIN 3

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  Serial.println("前方超声波测试开始");
  Serial.println("把手放在传感器前面，看距离变化");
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
