/*
 * 知途AI引路杖 - AI升级版 v2.0
 * 在完整版基础上增加 ESP32-CAM 摄像头指令接收
 * 
 * 新增引脚:
 *   D10 = SoftSerial RX ← ESP32 TX (GPIO13)
 *   D11 = SoftSerial TX → ESP32 RX (GPIO14)
 */

#include <SoftwareSerial.h>

// ============ 引脚定义(同之前) ============
#define TRIG_FRONT  2
#define ECHO_FRONT  3
#define TRIG_LEFT   4
#define ECHO_LEFT   7
#define TRIG_DOWN   8
#define ECHO_DOWN   9
#define MOTOR_RIGHT 5
#define MOTOR_LEFT  6
#define LED_PIN     10
#define LIGHT_SENSOR A0

// ESP32-CAM 通信
#define ESP_RX 10  // Arduino RX ← ESP32 TX (GPIO13)
#define ESP_TX 11  // Arduino TX → ESP32 RX (GPIO14)
SoftwareSerial espSerial(ESP_RX, ESP_TX);

// ============ 参数 ============
#define DIST_EMERGENCY 30
#define DIST_WARNING   80
#define DIST_STAIRS    40
#define VIB_STRONG  255
#define VIB_MEDIUM  160
#define VIB_LIGHT   100
#define LIGHT_THRESHOLD 300
#define SAMPLE_INTERVAL 50
#define ESP_TIMEOUT 1000

unsigned long lastSampleTime = 0;
int frontDistance = 999, leftDistance = 999, downDistance = 999;
int lightLevel = 0;
bool isNight = false;
char espCommand = 'C';
unsigned long lastEspCommandTime = 0;

void setup() {
  pinMode(TRIG_FRONT, OUTPUT); pinMode(ECHO_FRONT, INPUT);
  pinMode(TRIG_LEFT, OUTPUT);  pinMode(ECHO_LEFT, INPUT);
  pinMode(TRIG_DOWN, OUTPUT);  pinMode(ECHO_DOWN, INPUT);
  pinMode(MOTOR_RIGHT, OUTPUT); pinMode(MOTOR_LEFT, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(MOTOR_RIGHT, LOW); digitalWrite(MOTOR_LEFT, LOW);
  digitalWrite(LED_PIN, LOW);
  
  Serial.begin(9600);
  espSerial.begin(9600);
  Serial.println(F("=== 知途引路杖 AI版 启动 ==="));
  startupTest();
}

void loop() {
  unsigned long now = millis();
  
  // 读取 ESP32-CAM 指令
  while (espSerial.available()) {
    char cmd = espSerial.read();
    if (cmd=='S'||cmd=='W'||cmd=='L'||cmd=='R'||cmd=='C') {
      espCommand = cmd;
      lastEspCommandTime = now;
    }
  }
  
  if (now - lastSampleTime >= SAMPLE_INTERVAL) {
    lastSampleTime = now;
    
    frontDistance = readUltrasonic(TRIG_FRONT, ECHO_FRONT);
    delay(20);
    leftDistance = readUltrasonic(TRIG_LEFT, ECHO_LEFT);
    delay(20);
    downDistance = readUltrasonic(TRIG_DOWN, ECHO_DOWN);
    
    lightLevel = analogRead(LIGHT_SENSOR);
    isNight = (lightLevel < LIGHT_THRESHOLD);
    if (isNight) digitalWrite(LED_PIN, HIGH);
    else digitalWrite(LED_PIN, LOW);
    
    processCombined(now);
    printDebug(now);
  }
}

// ============ 综合判断 ============
void processCombined(unsigned long now) {
  analogWrite(MOTOR_LEFT, 0);
  analogWrite(MOTOR_RIGHT, 0);
  
  // 台阶（最高优先级）
  if (downDistance > DIST_STAIRS && downDistance < 999) {
    for (int i = 0; i < 3; i++) {
      analogWrite(MOTOR_LEFT, VIB_STRONG);
      analogWrite(MOTOR_RIGHT, VIB_STRONG);
      delay(100);
      analogWrite(MOTOR_LEFT, 0);
      analogWrite(MOTOR_RIGHT, 0);
      delay(50);
    }
    return;
  }
  
  // 超声波急停
  if (frontDistance < DIST_EMERGENCY) {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    analogWrite(MOTOR_RIGHT, VIB_STRONG);
    return;
  }
  if (leftDistance < DIST_EMERGENCY) {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    return;
  }
  
  // ESP32-CAM 急停
  bool espActive = (now - lastEspCommandTime < ESP_TIMEOUT);
  if (espActive && espCommand == 'S') {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    analogWrite(MOTOR_RIGHT, VIB_STRONG);
    return;
  }
  
  // 超声波中距离
  if (frontDistance < DIST_WARNING) {
    int i = map(frontDistance, DIST_EMERGENCY, DIST_WARNING, VIB_MEDIUM, VIB_LIGHT);
    analogWrite(MOTOR_LEFT, i);
    analogWrite(MOTOR_RIGHT, i);
    return;
  }
  if (leftDistance < DIST_WARNING) {
    int i = map(leftDistance, DIST_EMERGENCY, DIST_WARNING, VIB_MEDIUM, VIB_LIGHT);
    analogWrite(MOTOR_LEFT, i);
    return;
  }
  
  // ESP32-CAM 警告
  if (espActive) {
    switch (espCommand) {
      case 'W': analogWrite(MOTOR_LEFT, VIB_MEDIUM); analogWrite(MOTOR_RIGHT, VIB_MEDIUM); break;
      case 'L': analogWrite(MOTOR_LEFT, VIB_MEDIUM); break;
      case 'R': analogWrite(MOTOR_RIGHT, VIB_MEDIUM); break;
    }
  }
}

int readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 30000);
  if (duration == 0) return 999;
  return duration * 0.034 / 2;
}

void printDebug(unsigned long time) {
  Serial.print(time/1000); Serial.print(F("s 前:"));
  Serial.print(frontDistance>=999?"---":String(frontDistance).c_str());
  Serial.print(F(" 左:"));
  Serial.print(leftDistance>=999?"---":String(leftDistance).c_str());
  Serial.print(F(" 下:"));
  Serial.print(downDistance>=999?"---":String(downDistance).c_str());
  Serial.print(F(" 光:")); Serial.print(lightLevel);
  Serial.print(F(" ESP:")); Serial.print(espCommand); Serial.println();
}

void startupTest() {
  analogWrite(MOTOR_LEFT, VIB_MEDIUM); delay(200);
  analogWrite(MOTOR_LEFT, 0); delay(100);
  analogWrite(MOTOR_RIGHT, VIB_MEDIUM); delay(200);
  analogWrite(MOTOR_RIGHT, 0); delay(100);
  digitalWrite(LED_PIN, HIGH); delay(300); digitalWrite(LED_PIN, LOW);
  pinMode(13, OUTPUT);
  for(int i=0;i<3;i++){digitalWrite(13,HIGH);delay(150);digitalWrite(13,LOW);delay(150);}
  Serial.println(F("自检完成。"));
  delay(500);
}
