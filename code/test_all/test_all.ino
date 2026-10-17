/*
 * 全部模块联调测试（引脚与 guide_cane_v4 完全一致）
 *
 * 用途：刚接完线、还没烧主程序时，用这一个程序把 9 个模块挨个过一遍。
 * 上电自动循环，每项约 2 秒，串口波特率 115200。
 *
 * 引脚：
 *   D2/D3   前方超声波
 *   D4/D7   左侧超声波
 *   D8/D9   台阶超声波
 *   D5      马达1（PWM）
 *   D12     马达2（非 PWM）
 *   D6/D10/D11  RGB LED (R/G/B)
 *   D13     蜂鸣器
 *   A0      光敏电阻
 *   A4/A5   MPU6050
 *
 * MAX30102 不在本程序里测（要手指按住，用 code/test_max30102 单独测）
 */

#include <Wire.h>
#include <SoftwareWire.h>
// 不用 Adafruit_MPU6050：它的 2.2.9 版只认 WHO_AM_I=0x68，
// 国产 0x70（MPU6500 兼容片）会被直接拒绝。下面用原始寄存器读写。

// ========== 硬件配置（按实际接线改）==========
// 台阶超声波：当前只有前方 + 左侧两路，台阶还没装 -> 0
#define HAS_STAIRS 0

// 蜂鸣器：原设计 D13。实际插在 D9 就改成 9。
#define BUZZER_PIN  13

#define TRIG_FRONT  2
#define ECHO_FRONT  3
#define TRIG_LEFT   4
#define ECHO_LEFT   7
#define TRIG_STAIRS 8
#define ECHO_STAIRS 9
#define MOTOR1_PIN  5
#define MOTOR2_PIN  12
#define PIN_R       6
#define PIN_G       10
#define PIN_B       11
#define PHOTO_PIN   A0

bool mpuOK = false;
bool maxOK = false;
SoftwareWire maxWire(A1, A2);

void setup() {
  Serial.begin(115200);
  delay(500);

  pinMode(TRIG_FRONT, OUTPUT);  pinMode(ECHO_FRONT, INPUT);
  pinMode(TRIG_LEFT, OUTPUT);   pinMode(ECHO_LEFT, INPUT);
#if HAS_STAIRS
  pinMode(TRIG_STAIRS, OUTPUT); pinMode(ECHO_STAIRS, INPUT);
#endif
  pinMode(MOTOR1_PIN, OUTPUT);
  pinMode(MOTOR2_PIN, OUTPUT);
  pinMode(PIN_R, OUTPUT);
  pinMode(PIN_G, OUTPUT);
  pinMode(PIN_B, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);

  analogWrite(MOTOR1_PIN, 0);
  digitalWrite(MOTOR2_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  setColor(0, 0, 0);

  Serial.println("\n\n=== 知途 全模块测试 ===");
  Serial.println("串口波特率 115200");

  mpuOK = mpuInit();
  if (mpuOK) {
    Serial.println("MPU6050: 初始化成功");
  } else {
    Serial.println("MPU6050: 初始化失败（检查 A4/A5）");
  }

  maxOK = maxInit();
  if (maxOK) {
    Serial.println("MAX30102: 初始化成功");
  } else {
    Serial.println("MAX30102: 初始化失败（检查 A1/A2）");
  }
  delay(1000);
}

void loop() {
  // MAX30102 放最前面：马达/蜂鸣器启动会拉低 5V，可能把它的配置冲掉
  testMAX30102();

  testSonar("前方超声波 D2/D3", TRIG_FRONT, ECHO_FRONT);
  testSonar("左侧超声波 D4/D7", TRIG_LEFT, ECHO_LEFT);
#if HAS_STAIRS
  testSonar("台阶超声波 D8/D9", TRIG_STAIRS, ECHO_STAIRS);
#else
  Serial.println("\n--- 台阶超声波 D8/D9 ---");
  Serial.println("  未安装，跳过（HAS_STAIRS = 0）");
#endif

  testMotor("马达1 D5 (PWM)", MOTOR1_PIN, true);
  testMotor("马达2 D12 (开关)", MOTOR2_PIN, false);

  testRGB();
  testBuzzer();
  testLight();
  testMPU();

  Serial.println("\n=== 一轮完成，2 秒后重复 ===\n");
  delay(2000);
}

// ---------- 超声波 ----------
int readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 25000);
  if (duration == 0) return -1;
  return duration * 0.034 / 2;
}

void testSonar(const char *name, int trig, int echo) {
  Serial.print("\n--- ");
  Serial.print(name);
  Serial.println(" ---");
  for (int i = 0; i < 3; i++) {
    int d = readUltrasonic(trig, echo);
    Serial.print("  距离: ");
    if (d < 0) Serial.println("无回波(-1)");
    else { Serial.print(d); Serial.println(" cm"); }
    delay(250);
  }
}

// ---------- 马达 ----------
void testMotor(const char *name, int pin, bool pwm) {
  Serial.print("\n--- ");
  Serial.print(name);
  Serial.println(" 振动 1 秒 ---");
  if (pwm) analogWrite(pin, 255);
  else digitalWrite(pin, HIGH);
  delay(1000);
  if (pwm) analogWrite(pin, 0);
  else digitalWrite(pin, LOW);
  Serial.println("  已停止（刚才应该明显感觉到振动）");
  delay(300);
}

// ---------- RGB ----------
void setColor(int r, int g, int b) {
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
}

void testRGB() {
  Serial.println("\n--- RGB LED D6/D10/D11 ---");
  Serial.println("  红");
  setColor(255, 0, 0); delay(500);
  Serial.println("  绿");
  setColor(0, 255, 0); delay(500);
  Serial.println("  蓝");
  setColor(0, 0, 255); delay(500);
  setColor(0, 0, 0);
}

// ---------- 蜂鸣器 ----------
void testBuzzer() {
  Serial.println("\n--- 蜂鸣器 D13 响 0.5 秒 ---");
  digitalWrite(BUZZER_PIN, HIGH);
  delay(500);
  digitalWrite(BUZZER_PIN, LOW);
  delay(300);
}

// ---------- 光敏 ----------
void testLight() {
  Serial.println("\n--- 光敏电阻 A0 ---");
  Serial.println("  用手遮住，数值应该变大");
  for (int i = 0; i < 3; i++) {
    Serial.print("  光线: ");
    Serial.println(analogRead(PHOTO_PIN));
    delay(300);
  }
}

// ---------- MPU6050 原始驱动 ----------
#define MPU_ADDR 0x68

uint8_t mpuReadReg(uint8_t reg) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return 0xFF;
  Wire.requestFrom((uint8_t)MPU_ADDR, (uint8_t)1);
  if (Wire.available()) return Wire.read();
  return 0xFF;
}

void mpuWriteReg(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission();
}

bool mpuInit() {
  Wire.begin();
  delay(50);
  uint8_t who = mpuReadReg(0x75);
  if (who != 0x68 && who != 0x70 && who != 0x71) {
    Serial.print("  WHO_AM_I = 0x");
    Serial.println(who, HEX);
    return false;
  }
  mpuWriteReg(0x6B, 0x00);   // 唤醒
  delay(50);
  mpuWriteReg(0x1C, 0x08);   // ±4g
  mpuWriteReg(0x1B, 0x08);   // ±500°/s
  mpuWriteReg(0x1A, 0x03);   // DLPF 44Hz
  return true;
}

bool mpuRead(float &ax, float &ay, float &az) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((uint8_t)MPU_ADDR, (uint8_t)6) != 6) return false;
  int16_t r[3];
  for (uint8_t i = 0; i < 3; i++) r[i] = (Wire.read() << 8) | Wire.read();
  ax = r[0] / 8192.0 * 9.80665;
  ay = r[1] / 8192.0 * 9.80665;
  az = r[2] / 8192.0 * 9.80665;
  return true;
}

void testMPU() {
  Serial.println("\n--- MPU6050 A4/A5 ---");
  if (!mpuOK) {
    Serial.println("  未初始化，跳过");
    return;
  }
  for (int i = 0; i < 3; i++) {
    float ax, ay, az;
    if (!mpuRead(ax, ay, az)) {
      Serial.println("  读取失败");
      return;
    }
    float mag = sqrt(ax * ax + ay * ay + az * az);
    Serial.print("  ax="); Serial.print(ax, 1);
    Serial.print(" ay="); Serial.print(ay, 1);
    Serial.print(" az="); Serial.print(az, 1);
    Serial.print("  |a|="); Serial.print(mag, 2);
    Serial.print(" m/s2 ("); Serial.print(mag / 9.80665, 2); Serial.println(" g)");
    delay(300);
  }
  Serial.println("  静止时 |a| 应接近 9.8；拿起晃动应明显变化");
}

// ---------- MAX30102 心率 ----------
#define MAX_ADDR 0x57

uint8_t maxReadReg(uint8_t reg) {
  maxWire.beginTransmission(MAX_ADDR);
  maxWire.write(reg);
  maxWire.endTransmission(false);
  maxWire.requestFrom((uint8_t)MAX_ADDR, (uint8_t)1);
  if (maxWire.available()) return maxWire.read();
  return 0;
}

void maxWriteReg(uint8_t reg, uint8_t val) {
  maxWire.beginTransmission(MAX_ADDR);
  maxWire.write(reg);
  maxWire.write(val);
  maxWire.endTransmission();
}

bool maxInit() {
  maxWire.begin();
  delay(50);
  if (maxReadReg(0xFF) != 0x15) return false;   // PART_ID

  maxWriteReg(0x09, 0x40);      // 软复位
  delay(100);
  maxWriteReg(0x04, 0x00);
  maxWriteReg(0x05, 0x00);
  maxWriteReg(0x06, 0x00);
  maxWriteReg(0x08, 0x5F);      // 平均4 + rollover + almost full 15
  maxWriteReg(0x09, 0x03);      // SpO2 模式
  maxWriteReg(0x0A, 0x27);      // 50Hz
  maxWriteReg(0x0C, 0x3F);      // LED1 12.6mA
  maxWriteReg(0x0D, 0x3F);      // LED2 12.6mA
  delay(50);
  return true;
}

// 读完 FIFO，返回最后一个样本的红外值
uint32_t maxReadIR() {
  uint8_t wr = maxReadReg(0x04);
  uint8_t rd = maxReadReg(0x06);
  int n = (wr - rd + 32) % 32;
  uint32_t ir = 0;

  for (int i = 0; i < n; i++) {
    maxWire.beginTransmission(MAX_ADDR);
    maxWire.write(0x07);
    maxWire.endTransmission(false);
    maxWire.requestFrom((uint8_t)MAX_ADDR, (uint8_t)6);
    if (maxWire.available() < 6) break;

    uint8_t b[6];
    for (int k = 0; k < 6; k++) b[k] = maxWire.read();
    ir = ((uint32_t)(b[3] & 0x03) << 16) | ((uint32_t)b[4] << 8) | b[5];
  }
  return ir;
}

void testMAX30102() {
  Serial.println("\n--- MAX30102 心率 A1/A2 ---");

  // 每次测试前重新初始化：前面马达/蜂鸣器的电流冲击可能让它复位
  if (!maxInit()) {
    Serial.println("  初始化失败，跳过");
    maxOK = false;
    return;
  }
  maxOK = true;

  Serial.println("  >>> 请把手指轻压在传感器玻璃上，看下面 5 秒的数值 <<<");
  for (int i = 0; i < 10; i++) {
    Serial.print("  红外: ");
    Serial.println(maxReadIR());
    delay(500);
  }
  Serial.println("  按住应 >50000 且有小幅波动；拿开应掉到几千");
}
