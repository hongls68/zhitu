/*
 * 知途 · 全模块体检（诊断专用，不是产品固件）
 *
 * 用途：主固件 guide_cane_v9 开机只打印启动横幅就卡死，
 *       怀疑硬件 I2C(A4/A5) 上的 MPU6050 把总线拉死。
 *       本程序每一步都打印「开始 / 结果」标记，卡在哪一步一目了然。
 *
 * 关键防护：调 Wire 之前先读 A4/A5 的电平。
 *       AVR 的 Wire.endTransmission() 在 SDA/SCL 被拉低时会无限等待，
 *       没有超时 —— 这正是主固件卡死的原因。总线为低就跳过 Wire。
 *
 * 每 4 秒重跑一轮（蜂鸣器只在第一轮响），所以打开串口晚了也不会漏看。
 *
 * 验完务必烧回主固件：bash tools/flash.sh uno COM5
 */

#include <Wire.h>
#include <SoftwareWire.h>

#define TRIG_FRONT 3
#define ECHO_FRONT 2
#define TRIG_LEFT  7
#define ECHO_LEFT  5
#define TRIG_RIGHT 10
#define ECHO_RIGHT 6
#define PHOTO_PIN  A0
#define MAX_SDA    A1
#define MAX_SCL    A2
#define BUZZER_PIN 9
#define MPU_ADDR   0x68
#define MAX_ADDR   0x57

SoftwareWire maxWire(MAX_SDA, MAX_SCL);

long measure(int trig, int echo) {
  pinMode(trig, OUTPUT);
  pinMode(echo, INPUT);
  digitalWrite(trig, LOW);
  delayMicroseconds(4);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);
  long dur = pulseIn(echo, HIGH, 30000UL);
  if (dur == 0) return -1;
  int cm = (int)(dur * 0.034 / 2);
  if (cm < 2) return -1;
  return cm;
}

void testOne(const char* name, int trig, int echo) {
  Serial.print(F("  "));
  Serial.print(name);
  Serial.print(F("  Trig=D"));
  Serial.print(trig);
  Serial.print(F(" Echo=D"));
  Serial.print(echo);
  Serial.print(F("  -> "));
  long cm = measure(trig, echo);
  if (cm < 0) Serial.println(F("无回波  <<< 检查这颗"));
  else { Serial.print(cm); Serial.println(F(" cm  OK")); }
  delay(80);
}

void runHealth(bool first) {
  Serial.println(F("========== 体检开始 =========="));

  /* [1] 硬件 I2C 引脚电平预检（必须在任何 Wire 调用之前） */
  Serial.println(F("[1] 硬件 I2C 电平预检  A4=SDA / A5=SCL"));
  pinMode(A4, INPUT);
  pinMode(A5, INPUT);
  delay(10);
  int sda = digitalRead(A4);
  int scl = digitalRead(A5);
  Serial.print(F("    A4(SDA)=")); Serial.print(sda);
  Serial.print(F("   A5(SCL)="));  Serial.println(scl);

  if (sda == 0 || scl == 0) {
    Serial.println(F("    >>> 总线被拉低！跳过 Wire 扫描（调了会永久卡死）"));
    Serial.println(F("    >>> 查 MPU6050 的 VCC/GND、A4/A5 是否插对、有无短路"));
  } else {
    Serial.println(F("    电平正常，扫描硬件 I2C ..."));
    Wire.begin();
    delay(50);
    int found = 0;
    for (uint8_t addr = 8; addr < 120; addr++) {
      Wire.beginTransmission(addr);
      if (Wire.endTransmission() == 0) {
        Serial.print(F("    发现 0x"));
        if (addr < 16) Serial.print('0');
        Serial.println(addr, HEX);
        found++;
      }
    }
    if (found == 0) Serial.println(F("    >>> 总线上无设备：MPU6050 没供电 / SDA-SCL 接反 / 线松"));
    else if (found == 1) Serial.println(F("    MPU6050 总线 OK"));
  }

  /* [2] MAX30102 软件 I2C（bit-bang，不会死等） */
  Serial.println(F("[2] MAX30102 软件 I2C  A1=SDA / A2=SCL"));
  maxWire.begin();
  delay(30);
  maxWire.beginTransmission(MAX_ADDR);
  maxWire.write(0xFF);
  uint8_t err = maxWire.endTransmission(false);
  Serial.print(F("    endTransmission err=")); Serial.print(err);
  maxWire.requestFrom((uint8_t)MAX_ADDR, (uint8_t)1);
  uint8_t part = maxWire.available() ? maxWire.read() : 0xFF;
  Serial.print(F("  PART_ID=0x"));
  if (part < 16) Serial.print('0');
  Serial.println(part, HEX);
  if (err != 0 || part != 0x15)
    Serial.println(F("    >>> MAX30102 没应答：查 VIN/GND 与 A1/A2，VIN-GND 并 100uF"));
  else
    Serial.println(F("    MAX30102 OK（握持检测用，不测心率）"));

  /* [3] 三路超声波 */
  Serial.println(F("[3] 三路超声波（手放探头前 20cm 看读数）"));
  testOne("前方", TRIG_FRONT, ECHO_FRONT);
  testOne("左侧", TRIG_LEFT,  ECHO_LEFT);
  testOne("右侧", TRIG_RIGHT, ECHO_RIGHT);

  /* [4] 光敏 */
  Serial.print(F("[4] 光敏 A0 = "));
  Serial.print(analogRead(PHOTO_PIN));
  Serial.println(F("  （遮住看数值变化方向）"));

  /* [5] 蜂鸣器，只响一次 */
  if (first) {
    Serial.println(F("[5] 蜂鸣器 D9 响两声"));
    pinMode(BUZZER_PIN, OUTPUT);
    digitalWrite(BUZZER_PIN, HIGH); delay(80);
    digitalWrite(BUZZER_PIN, LOW);  delay(120);
    digitalWrite(BUZZER_PIN, HIGH); delay(80);
    digitalWrite(BUZZER_PIN, LOW);
  }

  Serial.println(F("========== 体检结束，4 秒后重测 =========="));
  Serial.println();
}

void setup() {
  Serial.begin(115200);
  delay(600);
}

void loop() {
  static bool first = true;
  runHealth(first);
  first = false;
  delay(4000);
}
