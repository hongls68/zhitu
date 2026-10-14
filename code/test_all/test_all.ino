/*
 * 全部模块一起测试
 * 前方超声波: D2/D3
 * 左侧超声波: D4/D7
 * 蜂鸣器: D9
 * LED模块: D10
 * 光敏模块: A0
 */

#define TRIG_FRONT 2
#define ECHO_FRONT 3
#define TRIG_LEFT 4
#define ECHO_LEFT 7
#define BUZZER_PIN 9
#define LED_PIN 10
#define PHOTO_PIN A0

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_FRONT, OUTPUT);
  pinMode(ECHO_FRONT, INPUT);
  pinMode(TRIG_LEFT, OUTPUT);
  pinMode(ECHO_LEFT, INPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_PIN, OUTPUT);

  Serial.println("=== 全部模块测试 ===");
  Serial.println("每3秒切换测试项目");
}

void loop() {
  // 测试前方超声波
  Serial.println("\n--- 前方超声波 ---");
  for (int i = 0; i < 3; i++) {
    int d = readUltrasonic(TRIG_FRONT, ECHO_FRONT);
    Serial.print("前方距离: ");
    Serial.print(d);
    Serial.println(" cm");
    delay(300);
  }

  // 测试左侧超声波
  Serial.println("\n--- 左侧超声波 ---");
  for (int i = 0; i < 3; i++) {
    int d = readUltrasonic(TRIG_LEFT, ECHO_LEFT);
    Serial.print("左侧距离: ");
    Serial.print(d);
    Serial.println(" cm");
    delay(300);
  }

  // 测试蜂鸣器
  Serial.println("\n--- 蜂鸣器 (响0.5秒) ---");
  digitalWrite(BUZZER_PIN, HIGH);
  delay(500);
  digitalWrite(BUZZER_PIN, LOW);
  Serial.println("蜂鸣器停");
  delay(500);

  // 测试LED
  Serial.println("\n--- LED (亮1秒) ---");
  digitalWrite(LED_PIN, HIGH);
  delay(1000);
  digitalWrite(LED_PIN, LOW);
  Serial.println("LED灭");
  delay(500);

  // 测试光敏电阻
  Serial.println("\n--- 光敏电阻 ---");
  for (int i = 0; i < 3; i++) {
    int light = analogRead(PHOTO_PIN);
    Serial.print("光线: ");
    Serial.println(light);
    delay(300);
  }

  Serial.println("\n=== 一轮测试完成，3秒后重复 ===");
  delay(3000);
}

int readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 30000);
  if (duration == 0) return -1;
  return duration * 0.034 / 2;
}
