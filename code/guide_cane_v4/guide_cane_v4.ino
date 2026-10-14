/*
 * 知途AI引路杖 - 主程序 v4 (最终版)
 * 
 * 功能:
 * 1. 前方超声波检测障碍 -> 振动+蜂鸣+红色闪烁报警
 * 2. 左侧超声波检测障碍 -> 提醒用户注意左侧
 * 3. 光敏电阻检测光线 -> 天黑自动开红色LED
 * 
 * 接线:
 * - 前方超声波: VCC->5V, GND->GND, TRIG->D2, ECHO->D3
 * - 左侧超声波: VCC->5V, GND->GND, TRIG->D4, ECHO->D7
 * - 振动马达: VCC->5V, GND->GND, S->D5
 * - 蜂鸣器: +->D9, -->GND
 * - RGB LED: R->D6, G->D10, B->D11, GND->GND
 * - 光敏模块: VCC->5V, GND->GND, AO->A0
 * 
 * 重要说明:
 * - RGB LED是共阴极：HIGH=亮, LOW=灭
 * - 光敏模块：遮住时数值升高（天黑=高数值）
 */

// ========== 引脚定义 ==========
#define TRIG_FRONT 2
#define ECHO_FRONT 3
#define TRIG_LEFT 4
#define ECHO_LEFT 7
#define VIBRATION_PIN 5
#define PIN_R 6
#define BUZZER_PIN 9
#define PIN_G 10
#define PIN_B 11
#define PHOTO_PIN A0

// ========== 参数设置 ==========
#define FRONT_DANGER 30
#define FRONT_WARNING 60
#define LEFT_DANGER 40
#define DARK_THRESHOLD 700

void setup() {
  Serial.begin(9600);
  
  pinMode(TRIG_FRONT, OUTPUT);
  pinMode(ECHO_FRONT, INPUT);
  pinMode(TRIG_LEFT, OUTPUT);
  pinMode(ECHO_LEFT, INPUT);
  pinMode(VIBRATION_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(PIN_R, OUTPUT);
  pinMode(PIN_G, OUTPUT);
  pinMode(PIN_B, OUTPUT);
  
  digitalWrite(VIBRATION_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  setColor(0, 0, 0);
  
  Serial.println("=== 知途AI引路杖 v4 启动 ===");
  Serial.println("前方危险距离: " + String(FRONT_DANGER) + " cm");
  Serial.println("前方警告距离: " + String(FRONT_WARNING) + " cm");
  Serial.println("左侧危险距离: " + String(LEFT_DANGER) + " cm");
  Serial.println("光线阈值（天黑）: " + String(DARK_THRESHOLD));
  Serial.println("===========================\n");
  
  startupBeep();
  rgbFlash(3);
}

void loop() {
  int frontDistance = readUltrasonic(TRIG_FRONT, ECHO_FRONT);
  int leftDistance = readUltrasonic(TRIG_LEFT, ECHO_LEFT);
  int lightLevel = analogRead(PHOTO_PIN);
  
  // 光线控制：数值 > 700 = 天黑，开红色LED
  if (lightLevel > DARK_THRESHOLD) {
    setColor(255, 0, 0);  // 天黑亮红色
  } else {
    setColor(0, 0, 0);   // 天亮关灯
  }
  
  // 前方障碍处理
  if (frontDistance >= 0 && frontDistance < FRONT_DANGER) {
    Serial.print("!!! 前方危险: ");
    Serial.print(frontDistance);
    Serial.println(" cm !!!");
    dangerAlert();
  } 
  else if (frontDistance >= 0 && frontDistance < FRONT_WARNING) {
    Serial.print("前方注意: ");
    Serial.print(frontDistance);
    Serial.println(" cm");
    warningAlert();
  }
  // 左侧障碍处理
  else if (leftDistance >= 0 && leftDistance < LEFT_DANGER) {
    Serial.print("左侧注意: ");
    Serial.print(leftDistance);
    Serial.println(" cm");
    leftWarning();
  }
  else {
    digitalWrite(VIBRATION_PIN, LOW);
    digitalWrite(BUZZER_PIN, LOW);
  }
  
  // 状态输出
  Serial.print("前方: ");
  Serial.print(frontDistance);
  Serial.print(" cm | 左侧: ");
  Serial.print(leftDistance);
  Serial.print(" cm | 光线: ");
  Serial.print(lightLevel);
  Serial.print(lightLevel > DARK_THRESHOLD ? " (夜间-LED亮)" : " (白天-LED灭)");
  Serial.println();
  
  delay(100);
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

void dangerAlert() {
  digitalWrite(VIBRATION_PIN, HIGH);
  digitalWrite(BUZZER_PIN, HIGH);
  // 红色闪烁增强警示
  for (int i = 0; i < 3; i++) {
    setColor(255, 0, 0);
    delay(50);
    setColor(0, 0, 0);
    delay(50);
  }
}

void warningAlert() {
  digitalWrite(VIBRATION_PIN, HIGH);
  digitalWrite(BUZZER_PIN, HIGH);
  setColor(255, 0, 0);
  delay(100);
  digitalWrite(VIBRATION_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  setColor(0, 0, 0);
  delay(100);
}

void leftWarning() {
  digitalWrite(VIBRATION_PIN, HIGH);
  setColor(255, 165, 0);  // 橙色
  delay(150);
  digitalWrite(VIBRATION_PIN, LOW);
  setColor(0, 0, 0);
  delay(300);
}

void startupBeep() {
  digitalWrite(BUZZER_PIN, HIGH);
  delay(100);
  digitalWrite(BUZZER_PIN, LOW);
  delay(100);
  digitalWrite(BUZZER_PIN, HIGH);
  delay(100);
  digitalWrite(BUZZER_PIN, LOW);
  delay(500);
}

void setColor(int r, int g, int b) {
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
}

void rgbFlash(int times) {
  for (int i = 0; i < times; i++) {
    setColor(255, 0, 0);  // 红
    delay(200);
    setColor(0, 255, 0);  // 绿
    delay(200);
    setColor(0, 0, 255);  // 蓝
    delay(200);
  }
  setColor(0, 0, 0);
}
