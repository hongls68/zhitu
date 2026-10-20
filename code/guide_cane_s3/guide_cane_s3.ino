/*
 * 知途AI引路杖 - ESP32-S3 主程序 v1
 *
 * 从 Uno 版（guide_cane_v4 v8.1）移植。逻辑不变，只换硬件层：
 *   - 引脚按 ESP32-S3 重新分配，避开 USB(19/20)、Flash(26-32)、
 *     Octal PSRAM(33-37)、UART0(43/44)、JTAG(39-42)
 *   - 两条硬件 I2C：Wire 接 MPU6050，Wire1 接 MAX30102
 *   - ADC 改 12 位（0-4095），光敏阈值相应放大
 *   - RGB 改用 LEDC PWM
 *
 * 触觉语言（与 Uno 版一致）：
 *   障碍位置   节奏                      触感
 *   左侧       90 通 / 90 断 / 90 通      哒-哒
 *   右侧       260 通                     哒——
 *   正前方     70 通断交替 ×3             哒-哒-哒
 *
 *   距离       组间静默    一秒几组
 *   80-150cm   1200ms      约 1 组
 *   40-80cm    600ms       约 1.5 组
 *   <40cm      250ms       约 3 组 + 蜂鸣
 *
 * 引脚：
 *   GPIO4/5    前方超声波 Trig/Echo
 *   GPIO6/7    左侧超声波
 *   GPIO15/16  右侧超声波
 *   GPIO17/18  振动马达 A/B（同步驱动）
 *   GPIO47/48/21  RGB LED R/G/B
 *   GPIO2      蜂鸣器
 *   GPIO1      光敏电阻（ADC1_CH0，12 位）
 *   GPIO8/9    I2C0 → MPU6050
 *   GPIO10/11  I2C1 → MAX30102
 *
 * 开发板：ESP32-S3-WROOM-1 N16R8（16MB Flash / 8MB PSRAM）
 * 分区建议：默认 16MB 分区表，PSRAM 设为 OPI PSRAM
 */

#include <Wire.h>

// ========== 引脚 ==========
#define TRIG_FRONT 4
#define ECHO_FRONT 5
#define TRIG_LEFT  6
#define ECHO_LEFT  7
#define TRIG_RIGHT 15
#define ECHO_RIGHT 16
#define MOTOR_A    17
#define MOTOR_B    18
#define PIN_R      47
#define PIN_G      48
#define PIN_B      21
#define BUZZER_PIN 2
#define PHOTO_PIN  1
#define MPU_SDA    8
#define MPU_SCL    9
#define MAX_SDA    10
#define MAX_SCL    11

// ========== 距离阈值（cm）==========
#define DIST_NEAR  40
#define DIST_MID   80
#define DIST_FAR   150

// ========== 光敏（12 位 ADC，0-4095）==========
// 遮住光敏看串口"光"值：变大填 1，变小填 0
#define PHOTO_DARK_IS_HIGH 0
#if PHOTO_DARK_IS_HIGH
  #define DARK_LEVEL 2800
#else
  #define DARK_LEVEL 1200
#endif

// ========== 摔倒参数 ==========
#define IMPACT_G        2.5
#define GYRO_DPS        250.0
#define FALL_CONFIRM_MS 1500
#define FALL_COUNTDOWN  8000
#define FALL_COUNTDOWN_SAFE 12000
#define FALL_ALARM_MS   15000
#define SHAKE_G         2.0
#define SHAKE_G_ALARM   3.0
#define SHAKE_GAP_MS    150
#define SHAKE_GAP_ALARM 300
#define SHAKE_TIMES     3

// ========== 状态 ==========
bool mpuReady = false;
bool maxReady = false;

int sonarFront = 999, sonarLeft = 999, sonarRight = 999;
int lightLevel = 0;

// 触觉节奏表
static const uint16_t PAT_LEFT[]  = { 90, 90, 90 };
static const uint16_t PAT_RIGHT[] = { 260 };
static const uint16_t PAT_FRONT[] = { 70, 70, 70, 70, 70 };
static const uint16_t PAT_FALL_COUNT[] = { 200, 800 };
static const uint16_t PAT_FALL_ALARM[] = { 4000 };

uint8_t hapDir   = 0;
uint8_t hapLevel = 0;
bool    hapBeep  = false;

static const uint16_t *curPat = NULL;
static uint8_t  curPatLen = 0;
static uint16_t curGroupMs = 0;
static uint16_t curGapMs = 0;

// 摔倒
bool fallDetected = false;
uint8_t fallPhase = 0;
unsigned long fallTimer = 0;
unsigned long fallCountdown = FALL_COUNTDOWN;
bool impactFlag = false;
unsigned long impactTime = 0;
uint8_t shakeCount = 0;
unsigned long lastShake = 0;

// 调度
unsigned long lastImu = 0, lastSonar = 0, lastDecide = 0;
unsigned long lastHold = 0, lastPrint = 0, lastLed = 0;
uint8_t sonarStep = 0;

// ========== 接近速度跟踪 ==========
// 不按"当前距离"分档，按"还有几秒撞上"（TTC）分档
struct Track {
  int lastD;
  unsigned long lastT;
  float speed;            // 接近速度 cm/s，正数=在靠近
};

Track trackF = { -1, 0, 0 };
Track trackL = { -1, 0, 0 };
Track trackR = { -1, 0, 0 };

#define TTC_SLOW  1.5
#define TTC_MID   0.8

void updateTrack(Track &t, int d, unsigned long now) {
  if (d <= 0) return;
  if (t.lastD > 0 && now > t.lastT) {
    float dt = (now - t.lastT) / 1000.0;
    if (dt > 0.05) {
      float v = (t.lastD - d) / dt;
      if (v < 0) v = 0;
      t.speed = 0.7 * t.speed + 0.3 * v;
    }
  }
  t.lastD = d;
  t.lastT = now;
}

float timeToCollision(Track &t, int d) {
  if (t.speed < 8.0) return 99.0;
  return d / t.speed;
}

// 握持检测
#define MAX30102_ADDR 0x57
#define HOLD_THRESHOLD 20000

bool handOnCane = false;
uint32_t irDc = 0;

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 3000) delay(10);
  delay(200);

  pinMode(TRIG_FRONT, OUTPUT); pinMode(ECHO_FRONT, INPUT);
  pinMode(TRIG_LEFT, OUTPUT);  pinMode(ECHO_LEFT, INPUT);
  pinMode(TRIG_RIGHT, OUTPUT); pinMode(ECHO_RIGHT, INPUT);
  pinMode(MOTOR_A, OUTPUT);
  pinMode(MOTOR_B, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);

  digitalWrite(MOTOR_A, LOW);
  digitalWrite(MOTOR_B, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  setColor(0, 0, 0);

  analogReadResolution(12);          // 0-4095

  Serial.println("\n=== 知途AI引路杖 ESP32-S3 v1 启动 ===");
  Serial.print("Flash: "); Serial.print(ESP.getFlashChipSize() / 1048576); Serial.println(" MB");
  Serial.print("PSRAM: "); Serial.print(ESP.getPsramSize() / 1048576); Serial.println(" MB");

  Wire.begin(MPU_SDA, MPU_SCL, 400000);
  mpuReady = mpuInit();
  Serial.println(mpuReady ? "MPU6050: OK" : "MPU6050: 失败");

  Wire1.begin(MAX_SDA, MAX_SCL, 100000);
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

  if (now - lastSonar >= 40) {
    lastSonar = now;
    if (sonarStep == 0) {
      sonarFront = readUltrasonic(TRIG_FRONT, ECHO_FRONT);
      updateTrack(trackF, sonarFront, now);
    } else if (sonarStep == 1) {
      sonarLeft = readUltrasonic(TRIG_LEFT, ECHO_LEFT);
      updateTrack(trackL, sonarLeft, now);
    } else {
      sonarRight = readUltrasonic(TRIG_RIGHT, ECHO_RIGHT);
      updateTrack(trackR, sonarRight, now);
    }
    sonarStep = (sonarStep + 1) % 3;
  }

  if (maxReady && now - lastHold >= 500) {
    lastHold = now;
    readHold();
  }

  if (now - lastDecide >= 50) {
    lastDecide = now;
    decideHaptic();
  }

  updateHaptic();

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
    Serial.print(" 握持:"); Serial.print(handOnCane ? 1 : 0);
    Serial.print(" IR:"); Serial.print(irDc);
    Serial.print(" 方位:"); Serial.print(hapDir);
    Serial.print(" 档位:"); Serial.print(hapLevel);
    Serial.print(" 前速:"); Serial.print(trackF.speed, 1);
    Serial.print(" TTC:"); Serial.println(timeToCollision(trackF, sonarFront), 1);
  }
}

// ========== 超声波 ==========
int readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 10000);
  if (duration == 0) return -1;
  return duration * 0.034 / 2;
}

// ========== 触觉节奏 ==========
void setRawPattern(const uint16_t *p, uint8_t n, uint16_t gap) {
  curPat = p;
  curPatLen = n;
  curGroupMs = 0;
  for (uint8_t i = 0; i < n; i++) curGroupMs += p[i];
  curGapMs = gap;
}

uint8_t computeLevel(int d, Track &t) {
  if (d <= 0) return 0;

  float ttc = timeToCollision(t, d);
  uint8_t byTTC = (ttc > TTC_SLOW) ? 0 : (ttc > TTC_MID ? 2 : 3);

  if (d >= DIST_FAR) return byTTC;

  uint8_t byDist = (d < DIST_NEAR) ? 3 : (d < DIST_MID ? 2 : 1);
  return (byTTC > byDist) ? byTTC : byDist;
}

void decideHaptic() {
  if (fallDetected) return;

  uint8_t levelF = computeLevel(sonarFront, trackF);
  uint8_t levelL = computeLevel(sonarLeft,  trackL);
  uint8_t levelR = computeLevel(sonarRight, trackR);

  uint8_t dir = 0, level = 0;
  if (levelF > level) { level = levelF; dir = 3; }
  if (levelL > level) { level = levelL; dir = 1; }
  if (levelR > level) { level = levelR; dir = 2; }

  if (dir == hapDir && level == hapLevel) return;

  hapDir   = dir;
  hapLevel = level;
  hapBeep  = (level == 3);

  if (level == 0) { setRawPattern(NULL, 0, 0); return; }

  uint16_t gap = (level == 1) ? 1200 : (level == 2 ? 600 : 250);
  if (dir == 1)      setRawPattern(PAT_LEFT,  3, gap);
  else if (dir == 2) setRawPattern(PAT_RIGHT, 1, gap);
  else               setRawPattern(PAT_FRONT, 5, gap);
}

void updateHaptic() {
  if (curPat == NULL) {
    digitalWrite(MOTOR_A, LOW);
    digitalWrite(MOTOR_B, LOW);
    digitalWrite(BUZZER_PIN, LOW);
    return;
  }

  uint16_t t = (uint16_t)(millis() % (uint32_t)(curGroupMs + curGapMs));

  bool on = false;
  uint16_t acc = 0;
  for (uint8_t i = 0; i < curPatLen; i++) {
    acc += curPat[i];
    if (t < acc) { on = (i % 2 == 0); break; }
  }

  digitalWrite(MOTOR_A, on ? HIGH : LOW);
  digitalWrite(MOTOR_B, on ? HIGH : LOW);
  digitalWrite(BUZZER_PIN, (on && hapBeep) ? HIGH : LOW);
}

// ========== LED ==========
void updateLed() {
  if (fallDetected) return;

  bool isDark = PHOTO_DARK_IS_HIGH ? (lightLevel > DARK_LEVEL)
                                   : (lightLevel < DARK_LEVEL);
  if (isDark) setColor(255, 0, 0);
  else setColor(0, 0, 0);
}

void setColor(int r, int g, int b) {
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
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
      fallCountdown = handOnCane ? FALL_COUNTDOWN_SAFE : FALL_COUNTDOWN;
      Serial.print("!!! 疑似摔倒！");
      Serial.print(fallCountdown / 1000);
      Serial.println(" 秒内拍打拐杖 3 下可取消 !!!");
    }
  }

  if (!fallDetected) return;

  unsigned long elapsed = now - fallTimer;

  if (elapsed < fallCountdown) {
    if (fallPhase != 1) {
      fallPhase = 1;
      hapBeep = true;
      setRawPattern(PAT_FALL_COUNT, 2, 0);
    }

    if (elapsed > 400 && accG > SHAKE_G) {
      if (now - lastShake > SHAKE_GAP_MS) {
        lastShake = now;
        if (++shakeCount >= SHAKE_TIMES) {
          fallDetected = false;
          fallPhase = 0;
          hapDir = 0; hapLevel = 0; hapBeep = false;
          setRawPattern(NULL, 0, 0);
          setColor(0, 0, 0);
          Serial.println("已取消");
          return;
        }
      }
    }
    return;
  }

  if (fallPhase != 2) {
    fallPhase = 2;
    hapBeep = true;
    setRawPattern(PAT_FALL_ALARM, 1, 0);
    shakeCount = 0;
    lastShake = now;
  }
  setColor(255, 0, 0);

  if (accG > SHAKE_G_ALARM && now - lastShake > SHAKE_GAP_ALARM) {
    lastShake = now;
    if (++shakeCount >= SHAKE_TIMES) {
      fallDetected = false;
      fallPhase = 0;
      hapDir = 0; hapLevel = 0; hapBeep = false;
      setRawPattern(NULL, 0, 0);
      setColor(0, 0, 0);
      Serial.println("已取消（报警阶段）");
      return;
    }
  }

  if (elapsed > FALL_ALARM_MS) {
    fallDetected = false;
    fallPhase = 0;
    hapDir = 0; hapLevel = 0; hapBeep = false;
    setRawPattern(NULL, 0, 0);
    setColor(0, 0, 0);
    Serial.println("报警结束");
  }
}

// ========== MPU6050 ==========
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
  delay(50);
  uint8_t who = mpuReadReg(0x75);
  if (who != 0x68 && who != 0x70) return false;

  mpuWriteReg(0x6B, 0x80);   // 复位
  delay(100);
  mpuWriteReg(0x6B, 0x00);   // 唤醒
  mpuWriteReg(0x1C, 0x00);   // ±2g
  mpuWriteReg(0x1B, 0x18);   // ±2000 °/s
  delay(10);
  return true;
}

bool mpuRead(float &ax, float &ay, float &az, float &gx, float &gy, float &gz) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((uint8_t)MPU_ADDR, (uint8_t)14) != 14) return false;

  int16_t raw[7];
  for (int i = 0; i < 7; i++) {
    uint8_t hi = Wire.read();
    uint8_t lo = Wire.read();
    raw[i] = (int16_t)((hi << 8) | lo);
  }

  ax = raw[0] / 16384.0 * 9.80665;
  ay = raw[1] / 16384.0 * 9.80665;
  az = raw[2] / 16384.0 * 9.80665;
  gx = raw[4] / 16.4;
  gy = raw[5] / 16.4;
  gz = raw[6] / 16.4;
  return true;
}

// ========== MAX30102 ==========
uint8_t maxRead(uint8_t reg) {
  Wire1.beginTransmission(MAX30102_ADDR);
  Wire1.write(reg);
  if (Wire1.endTransmission(false) != 0) return 0xFF;
  Wire1.requestFrom((uint8_t)MAX30102_ADDR, (uint8_t)1);
  if (Wire1.available()) return Wire1.read();
  return 0xFF;
}

bool initMAX30102() {
  if (maxRead(0xFF) != 0x15) return false;

  Wire1.beginTransmission(MAX30102_ADDR);
  Wire1.write(0x09); Wire1.write(0x03);   // 复位
  Wire1.endTransmission();
  delay(50);

  Wire1.beginTransmission(MAX30102_ADDR);
  Wire1.write(0x09); Wire1.write(0x02);   // 上电
  Wire1.endTransmission();

  Wire1.beginTransmission(MAX30102_ADDR);
  Wire1.write(0x0A); Wire1.write(0x27);   // 4 次平均，FIFO 满不覆盖
  Wire1.endTransmission();

  Wire1.beginTransmission(MAX30102_ADDR);
  Wire1.write(0x0C); Wire1.write(0x0F);   // 红光 6.2mA
  Wire1.endTransmission();

  Wire1.beginTransmission(MAX30102_ADDR);
  Wire1.write(0x04); Wire1.write(0x00);
  Wire1.write(0x05); Wire1.write(0x00);
  Wire1.write(0x06); Wire1.write(0x00);
  Wire1.endTransmission();
  return true;
}

void readHold() {
  uint8_t wr = maxRead(0x04);
  uint8_t rd = maxRead(0x06);
  int n = (wr - rd + 32) % 32;

  static uint8_t emptyCount = 0;
  if (n == 0) {
    if (++emptyCount >= 3) {
      emptyCount = 0;
      maxReady = initMAX30102();
      if (maxReady) Serial.println("MAX30102 已重新初始化");
    }
    return;
  }
  emptyCount = 0;

  uint32_t irLast = 0;
  for (int s = 0; s < n; s++) {
    Wire1.beginTransmission(MAX30102_ADDR);
    Wire1.write(0x07);
    Wire1.endTransmission(false);
    Wire1.requestFrom((uint8_t)MAX30102_ADDR, (uint8_t)6);
    if (Wire1.available() < 6) break;

    uint8_t buf[6];
    for (int i = 0; i < 6; i++) buf[i] = Wire1.read();

    irLast = ((uint32_t)(buf[3] & 0x03) << 16) |
             ((uint32_t)buf[4] << 8) | buf[5];
  }

  irDc = irLast;
  handOnCane = (irLast > HOLD_THRESHOLD);
}

// ========== 杂项 ==========
void startupBeep() {
  digitalWrite(BUZZER_PIN, HIGH); delay(80);
  digitalWrite(BUZZER_PIN, LOW);  delay(80);
  digitalWrite(BUZZER_PIN, HIGH); delay(80);
  digitalWrite(BUZZER_PIN, LOW);
}
