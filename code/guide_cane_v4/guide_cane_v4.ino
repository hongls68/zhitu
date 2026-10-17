/*
 * 知途AI引路杖 - 主程序 v7
 *
 * v6 的问题，这一版改掉：
 *   1. 盲人看不见灯。RGB LED 只在夜间常亮，让别人看见使用者，不参与避障反馈。
 *   2. 避障信息全部用触觉编码：位置=哪边，节奏=多远，蜂鸣=多急。
 *   3. 左右对称：前方 / 左侧 / 右侧三路，没有盲区。
 *   4. 全非阻塞：任何一路报警都不让其他传感器停摆（v6 用 delay 会卡住）。
 *   5. 摔倒有触觉倒计时，不只靠声音——街上根本听不见。
 *
 * 触觉语言：
 *   距离       节奏        哪边振       蜂鸣
 *   80-150cm   1 次/秒     障碍所在侧    不响
 *   40-80cm    3 次/秒     障碍所在侧    不响
 *   <40cm      8 次/秒     障碍所在侧    同步响
 *
 * 引脚：
 *   D2/D3   前方超声波 (Trig/Echo)
 *   D4/D7   左侧超声波
 *   D8/D9   右侧超声波
 *   D5      右马达
 *   D12     左马达
 *   D6/D10/D11  RGB LED (R/G/B)
 *   D13     蜂鸣器
 *   A0      光敏电阻
 *   A1/A2   MAX30102（软件 I2C）
 *   A4/A5   MPU6050（硬件 I2C）
 *
 * 依赖：SoftwareWire
 *       MPU6050 不用 Adafruit 库，直接读寄存器（国产 0x70 会被库拒绝）
 */

#include <Wire.h>
#include <SoftwareWire.h>

// ========== 引脚 ==========
#define TRIG_FRONT 2
#define ECHO_FRONT 3
#define TRIG_LEFT  4
#define ECHO_LEFT  7
#define TRIG_RIGHT 8
#define ECHO_RIGHT 9
#define MOTOR_R    5      // 右侧马达
#define MOTOR_L    12     // 左侧马达
#define PIN_R      6
#define PIN_G      10
#define PIN_B      11
#define BUZZER_PIN 13
#define PHOTO_PIN  A0
#define MAX_SDA    A1
#define MAX_SCL    A2

// ========== 距离阈值（cm）==========
// 盲人握杖行走约 0.8-1.0 m/s。阈值就是"还剩多少秒反应时间"：
//   150cm → 约 1.5 秒（提前告知，慢慢走不用慌）
//    80cm → 约 0.8 秒（一步之内，该绕了）
//    40cm → 约 0.4 秒（身体快贴上去了，必须停）
// 上一版写 80/40/25，最远处只留 0.8 秒，等于撞上才提醒。
#define DIST_NEAR  40
#define DIST_MID   80
#define DIST_FAR   150

// ========== 其他参数 ==========
#define DARK_THRESHOLD  700

#define IMPACT_G        2.5
#define GYRO_DPS        250.0
#define FALL_CONFIRM_MS 1500
#define FALL_COUNTDOWN  3000
#define FALL_ALARM_MS   10000
#define SHAKE_G         2.0
#define SHAKE_GAP_MS    150
#define SHAKE_TIMES     3

// ========== 对象 ==========
SoftwareWire maxWire(MAX_SDA, MAX_SCL);

// ========== 状态 ==========
bool mpuReady = false;
bool maxReady = false;

int sonarFront = 999, sonarLeft = 999, sonarRight = 999;
int lightLevel = 0;

// 触觉输出
uint8_t hapPattern = 0;      // 0=停 1=慢 2=中 3=急
bool hapLeft = false;
bool hapRight = false;
bool hapBeep = false;

// 摔倒
bool fallDetected = false;
unsigned long fallTimer = 0;
bool impactFlag = false;
unsigned long impactTime = 0;
uint8_t shakeCount = 0;
unsigned long lastShake = 0;

// 调度
unsigned long lastImu = 0, lastSonar = 0, lastDecide = 0;
unsigned long lastHR = 0, lastPrint = 0, lastLed = 0;
uint8_t sonarStep = 0;

int heartRate = 0;

// 心率缓冲
#define MAX30102_ADDR 0x57
#define HR_WIN 150
uint16_t irWin[HR_WIN];
uint8_t hrPos = 0;
uint16_t hrCount = 0;

void setup() {
  Serial.begin(115200);
  delay(300);

  pinMode(TRIG_FRONT, OUTPUT); pinMode(ECHO_FRONT, INPUT);
  pinMode(TRIG_LEFT, OUTPUT);  pinMode(ECHO_LEFT, INPUT);
  pinMode(TRIG_RIGHT, OUTPUT); pinMode(ECHO_RIGHT, INPUT);
  pinMode(MOTOR_L, OUTPUT);
  pinMode(MOTOR_R, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(PIN_R, OUTPUT);
  pinMode(PIN_G, OUTPUT);
  pinMode(PIN_B, OUTPUT);

  digitalWrite(MOTOR_L, LOW);
  digitalWrite(MOTOR_R, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  setColor(0, 0, 0);

  Serial.println("\n=== 知途AI引路杖 v7 启动 ===");

  mpuReady = mpuInit();
  Serial.println(mpuReady ? "MPU6050: OK" : "MPU6050: 失败");

  maxReady = initMAX30102();
  Serial.println(maxReady ? "MAX30102: OK" : "MAX30102: 失败");

  startupBeep();
}

void loop() {
  unsigned long now = millis();

  if (now - lastImu >= 20) {
    lastImu = now;
    checkFall();
  }

  // 三路超声波轮流触发，每路约 90ms 更新一次
  if (now - lastSonar >= 30) {
    lastSonar = now;
    if (sonarStep == 0)      sonarFront = readUltrasonic(TRIG_FRONT, ECHO_FRONT);
    else if (sonarStep == 1) sonarLeft  = readUltrasonic(TRIG_LEFT, ECHO_LEFT);
    else                     sonarRight = readUltrasonic(TRIG_RIGHT, ECHO_RIGHT);
    sonarStep = (sonarStep + 1) % 3;
  }

  if (maxReady && now - lastHR >= 500) {
    lastHR = now;
    readHeartRate();
  }

  if (now - lastDecide >= 50) {
    lastDecide = now;
    decideHaptic();
  }

  updateHaptic();   // 每轮都跑，节奏才准

  if (now - lastLed >= 300) {
    lastLed = now;
    lightLevel = analogRead(PHOTO_PIN);
    updateLed();
  }

  if (now - lastPrint >= 500) {
    lastPrint = now;
    Serial.print("前:"); Serial.print(sonarFront);
    Serial.print(" 左:"); Serial.print(sonarLeft);
    Serial.print(" 右:"); Serial.print(sonarRight);
    Serial.print(" 光:"); Serial.print(lightLevel);
    Serial.print(" 心率:"); Serial.print(heartRate);
    Serial.print(" 模式:"); Serial.println(hapPattern);
  }
}

// ========== 超声波 ==========
// 超时 12ms ≈ 2m。超时太长会卡住触觉节奏：pulseIn 是阻塞的，
// 25ms 的空等足够把一个"急"脉冲（周期 130ms）拖变形。
int readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 12000);
  if (duration == 0) return -1;
  return duration * 0.034 / 2;
}

// ========== 决策：哪边、多远 ==========
void decideHaptic() {
  if (fallDetected) return;   // 摔倒期间由 checkFall 控制

  // 找最近的一路
  int minD = 9999;
  uint8_t dir = 0;   // 1=左 2=右 3=前

  if (sonarFront > 0 && sonarFront < minD) { minD = sonarFront; dir = 3; }
  if (sonarLeft  > 0 && sonarLeft  < minD) { minD = sonarLeft;  dir = 1; }
  if (sonarRight > 0 && sonarRight < minD) { minD = sonarRight; dir = 2; }

  if (dir == 0 || minD >= DIST_FAR) {
    hapPattern = 0;
    hapLeft = hapRight = false;
    hapBeep = false;
    return;
  }

  hapLeft  = (dir == 1 || dir == 3);
  hapRight = (dir == 2 || dir == 3);

  if (minD < DIST_NEAR)      { hapPattern = 3; hapBeep = true;  }
  else if (minD < DIST_MID)  { hapPattern = 2; hapBeep = false; }
  else                       { hapPattern = 1; hapBeep = false; }
}

// ========== 触觉输出（非阻塞）==========
void updateHaptic() {
  if (hapPattern == 0) {
    digitalWrite(MOTOR_L, LOW);
    digitalWrite(MOTOR_R, LOW);
    digitalWrite(BUZZER_PIN, LOW);
    return;
  }

  unsigned long period, onTime;
  if (hapPattern == 1)      { period = 1000; onTime = 120; }   // 1 次/秒
  else if (hapPattern == 2) { period = 330;  onTime = 120; }   // 3 次/秒
  else                      { period = 130;  onTime = 70;  }   // 8 次/秒

  bool on = (millis() % period) < onTime;

  digitalWrite(MOTOR_L, (on && hapLeft) ? HIGH : LOW);
  digitalWrite(MOTOR_R, (on && hapRight) ? HIGH : LOW);
  digitalWrite(BUZZER_PIN, (on && hapBeep) ? HIGH : LOW);
}

// ========== LED：只做夜间警示 ==========
void updateLed() {
  if (fallDetected) return;   // 摔倒时由 checkFall 控制

  if (lightLevel > DARK_THRESHOLD) setColor(255, 0, 0);   // 天黑常亮红
  else setColor(0, 0, 0);
}

// ========== 摔倒 ==========
void checkFall() {
  if (!mpuReady) return;

  float ax, ay, az, gx, gy, gz;
  if (!mpuRead(ax, ay, az, gx, gy, gz)) return;

  float accMag = sqrt(ax * ax + ay * ay + az * az);
  float gyroMag = sqrt(gx * gx + gy * gy + gz * gz);
  float accG = accMag / 9.80665;
  unsigned long now = millis();

  if (!impactFlag && accG > IMPACT_G) {
    impactFlag = true;
    impactTime = now;
  }

  if (impactFlag && !fallDetected) {
    if (now - impactTime > FALL_CONFIRM_MS) {
      impactFlag = false;
    } else if (gyroMag > GYRO_DPS) {
      fallDetected = true;
      impactFlag = false;
      fallTimer = now;
      shakeCount = 0;
      lastShake = 0;
      Serial.println("!!! 摔倒！3秒内拍打拐杖3下可取消 !!!");
    }
  }

  if (!fallDetected) return;

  unsigned long elapsed = now - fallTimer;

  // 倒计时：双马达 1 次/秒 + 蜂鸣同步，盲人能数出还剩几秒
  if (elapsed < FALL_COUNTDOWN) {
    hapPattern = 1;
    hapLeft = hapRight = true;
    hapBeep = true;

    if (elapsed > 400 && accG > SHAKE_G) {
      if (now - lastShake > SHAKE_GAP_MS) {
        lastShake = now;
        if (++shakeCount >= SHAKE_TIMES) {
          fallDetected = false;
          hapPattern = 0;
          hapBeep = false;
          setColor(0, 0, 0);
          Serial.println("已取消");
          return;
        }
      }
    }
    return;
  }

  // 报警：双马达 8 次/秒 + 蜂鸣
  hapPattern = 3;
  hapLeft = hapRight = true;
  hapBeep = true;
  setColor(255, 0, 0);

  if (elapsed > FALL_ALARM_MS) {
    fallDetected = false;
    hapPattern = 0;
    hapBeep = false;
    setColor(0, 0, 0);
    Serial.println("报警结束");
  }
}

// ========== MPU6050 原始驱动 ==========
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
  mpuWriteReg(0x6B, 0x00);
  delay(50);
  mpuWriteReg(0x1C, 0x08);   // ±4g
  mpuWriteReg(0x1B, 0x08);   // ±500°/s
  mpuWriteReg(0x1A, 0x03);   // DLPF 44Hz
  return true;
}

bool mpuRead(float &ax, float &ay, float &az, float &gx, float &gy, float &gz) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((uint8_t)MPU_ADDR, (uint8_t)14) != 14) return false;

  int16_t raw[7];
  for (uint8_t i = 0; i < 7; i++) raw[i] = (Wire.read() << 8) | Wire.read();

  ax = raw[0] / 8192.0 * 9.80665;
  ay = raw[1] / 8192.0 * 9.80665;
  az = raw[2] / 8192.0 * 9.80665;
  gx = raw[4] / 65.536;
  gy = raw[5] / 65.536;
  gz = raw[6] / 65.536;
  return true;
}

// ========== MAX30102 ==========
void maxWrite(uint8_t reg, uint8_t value) {
  maxWire.beginTransmission(MAX30102_ADDR);
  maxWire.write(reg);
  maxWire.write(value);
  maxWire.endTransmission();
}

uint8_t maxRead(uint8_t reg) {
  maxWire.beginTransmission(MAX30102_ADDR);
  maxWire.write(reg);
  maxWire.endTransmission(false);
  maxWire.requestFrom((uint8_t)MAX30102_ADDR, (uint8_t)1);
  if (maxWire.available()) return maxWire.read();
  return 0;
}

bool initMAX30102() {
  maxWire.begin();
  delay(50);
  if (maxRead(0xFF) != 0x15) return false;

  maxWrite(0x09, 0x40);
  delay(100);
  maxWrite(0x04, 0x00);
  maxWrite(0x05, 0x00);
  maxWrite(0x06, 0x00);
  maxWrite(0x08, 0x5F);
  maxWrite(0x09, 0x03);
  maxWrite(0x0A, 0x27);
  maxWrite(0x0C, 0x3F);
  maxWrite(0x0D, 0x3F);
  delay(50);
  return true;
}

void readHeartRate() {
  uint8_t wr = maxRead(0x04);
  uint8_t rd = maxRead(0x06);
  int n = (wr - rd + 32) % 32;

  // 马达启动会拉低 5V，芯片可能被复位，连续空读就重新初始化
  static uint8_t emptyCount = 0;
  if (n == 0) {
    if (++emptyCount >= 3) {
      emptyCount = 0;
      maxReady = initMAX30102();
      if (maxReady) Serial.println("MAX30102 已重新初始化");
    }
    detectHeartRate();
    return;
  }
  emptyCount = 0;

  for (int s = 0; s < n; s++) {
    maxWire.beginTransmission(MAX30102_ADDR);
    maxWire.write(0x07);
    maxWire.endTransmission(false);
    maxWire.requestFrom((uint8_t)MAX30102_ADDR, (uint8_t)6);
    if (maxWire.available() < 6) break;

    uint8_t buf[6];
    for (int i = 0; i < 6; i++) buf[i] = maxWire.read();

    uint32_t ir = ((uint32_t)(buf[3] & 0x03) << 16) |
                  ((uint32_t)buf[4] << 8) | buf[5];

    irWin[hrPos] = (uint16_t)(ir >> 2);
    hrPos = (hrPos + 1) % HR_WIN;
    if (hrCount < HR_WIN) hrCount++;
  }

  detectHeartRate();
}

void detectHeartRate() {
  if (hrCount < HR_WIN) {
    heartRate = 0;
    return;
  }

  uint16_t mn = 0xFFFF, mx = 0;
  for (int i = 0; i < HR_WIN; i++) {
    if (irWin[i] < mn) mn = irWin[i];
    if (irWin[i] > mx) mx = irWin[i];
  }

  if (mx - mn < 250) {
    heartRate = 0;
    return;
  }

  uint16_t th = mn + (uint16_t)((uint32_t)(mx - mn) * 3 / 5);
  int lastPeak = -1, intervals = 0, sumInterval = 0;
  bool above = false;

  for (int k = 0; k < HR_WIN; k++) {
    int i = (hrPos + k) % HR_WIN;
    if (irWin[i] > th && !above) {
      above = true;
      if (lastPeak >= 0) {
        int gap = k - lastPeak;
        if (gap >= 20 && gap <= 75) {
          sumInterval += gap;
          intervals++;
        }
      }
      lastPeak = k;
    } else if (irWin[i] < th) {
      above = false;
    }
  }

  if (intervals >= 1) {
    int bpm = 3000 / (sumInterval / intervals);
    if (bpm >= 40 && bpm <= 180) {
      heartRate = bpm;
      return;
    }
  }
  heartRate = 0;
}

// ========== 杂项 ==========
void setColor(int r, int g, int b) {
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
}

void startupBeep() {
  digitalWrite(BUZZER_PIN, HIGH); delay(80);
  digitalWrite(BUZZER_PIN, LOW);  delay(80);
  digitalWrite(BUZZER_PIN, HIGH); delay(80);
  digitalWrite(BUZZER_PIN, LOW);
}
