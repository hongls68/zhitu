/*
 * 超声波传感器单独测试
 * 接线: HC-SR04 VCC→5V, GND→GND, Trig→D2, Echo→D3
 */
#define TRIG_PIN 2
#define ECHO_PIN 3

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  Serial.println("超声波测试开始...");
  Serial.println("把手放在传感器前面，观察距离变化");
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration = pulseIn(ECHO_PIN, HIGH, 30000);
  
  if (duration == 0) {
    Serial.println("距离: 超时(无回波) - 可能距离太远或没对准");
  } else {
    int distance = duration * 0.034 / 2;
    Serial.print("距离: ");
    Serial.print(distance);
    Serial.print(" cm  (原始值: ");
    Serial.print(duration);
    Serial.println(" us)");
  }
  
  delay(200);
}
