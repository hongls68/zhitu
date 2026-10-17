/*
 * 知途AI引路杖 - 主程序 v6（修复版）
 *
 * 相比 v5 的改动：
 *   1. 心率改成真实的峰值检测（v5 是 ir%1000 映射，输出的是假数据）
 *   2. MAX30102 一次读完 FIFO 里所有样本，不再每秒只读 1 个导致溢出
 *   3. 摔倒判据改成"冲击 + 角速度"双重确认，并支持拍打拐杖取消
 *   4. 摔倒倒计时结束后恢复前方避障，不再有 8 秒盲区
 *   5. 主循环改成 millis 调度，去掉 delay(100)，MPU 采样率从 ~5Hz 提到 ~20Hz
 *   6. 三路超声波轮流触发，减少 40kHz 互相串扰
 *   7. 马达1（D5，PWM）支持强度分级；马达2（D12，非 PWM）只有开关
 *
 * 功能:
 *   1. 前方/左侧/台阶 超声波检测障碍 -> 振动+蜂鸣+LED报警
 *   2. 光敏电阻检测光线 -> 天黑自动开LED
 *   3. MPU6050 陀螺仪 -> 摔倒检测报警
 *   4. MAX30102 心率 -> 健康监测（血氧未实现）
 *   5. 两个振动马达 -> 左右分别反馈
 *
 * 引脚分配:
 *   D2/D3  - 前方超声波 (Trig/Echo)
 *   D4/D7  - 左侧超声波 (Trig/Echo)
 *   D5     - 振动马达1 (PWM，可调强度)
 *   D6/D10/D11 - RGB LED (R/G/B)
 *   D8/D9  - 台阶超声波 (Trig/Echo)
 *   D12    - 振动马达2 (非 PWM，仅开关)
 *   D13    - 蜂鸣器
 *   A0     - 光敏电阻
 *   A1     - MAX30102 SDA (软件I2C)
 *   A2     - MAX30102 SCL (软件I2C)
 *   A4     - MPU6050 SDA (硬件I2C)
 *   A5     - MPU6050 SCL (硬件I2C)
 *
 * 需要安装的库:
 *   - SoftwareWire
 *   - Adafruit MPU6050 + Adafruit Unified Sensor
 *
 * 注意：本版本未经实物回归测试，改动集中在算法层，引脚和阈值未动。
 */

#include <Wire.h>
#include <SoftwareWire.h>
// 注意：不用 Adafruit_MPU6050。它的 2.2.9 版只认 WHO_AM_I=0x68，
// 国产模块常见 0x70（MPU6500 兼容片）会被直接拒绝。
// 下面用原始寄存器读写代替，顺便省 2KB flash。

// ========== 硬件配置（按实际接线改这里）==========
// 台阶超声波：当前只装了前方 + 左侧两路，台阶还没装。
// 装了台阶后把 HAS_STAIRS 改成 1，并接 D8(Trig) / D9(Echo)。
#define HAS_STAIRS 0

// 蜂鸣器：原设计接 D13。
// 如果蜂鸣器实际插在 D9，把下面改成 9 —— 但 D9 就归蜂鸣器了，
// 以后装台阶超声波时得挪回 D13。
#define BUZZER_PIN 13

// ========== 引脚定义 ==========
#define TRIG_FRONT 2
#define ECHO_FRONT 3
#define TRIG_LEFT 4
#define ECHO_LEFT 7
#define TRIG_STAIRS 8
#define ECHO_STAIRS 9
#define MOTOR1_PIN 5      // PWM 可用
#define MOTOR2_PIN 12     // 非 PWM，只能 HIGH/LOW
#define PIN_R 6
#define PIN_G 10
#define PIN_B 11
#define PHOTO_PIN A0
#define MAX_SDA A1
#define MAX_SCL A2

// ========== 参数设置 ==========
#define FRONT_DANGER 30
#define FRONT_WARNING 60
#define LEFT_DANGER 40
#define STAIRS_THRESHOLD 40
#define DARK_THRESHOLD 700

// 摔倒判据
#define IMPACT_G        2.5     // 冲击阈值（g），超过即记录冲击
#define GYRO_DPS        250.0   // 角速度阈值（度/秒），甩倒时远大于此值
#define FALL_CONFIRM_MS 1500    // 冲击后多久内出现大角速度才算摔倒
#define FALL_COUNTDOWN  3000    // 倒计时，期间可取消
#define FALL_ALARM_MS   10000   // 报警持续时长，之后自动复位
#define SHAKE_G         2.0     // 拍打拐杖的加速度阈值（g）
#define SHAKE_GAP_MS    150     // 两次拍打的最小间隔
#define SHAKE_TIMES     3       // 拍打几下算取消

// ========== 对象 ==========
SoftwareWire maxWire(MAX_SDA, MAX_SCL);

// ========== 全局状态 ==========
bool mpuReady = false;
bool maxReady = false;

bool fallDetected = false;
unsigned long fallTimer = 0;
bool impactFlag = false;
unsigned long impactTime = 0;
uint8_t shakeCount = 0;
unsigned long lastShake = 0;

int heartRate = 0;
int sonarFront = 999;
int sonarLeft = 999;
int sonarStairs = 999;
int lightLevel = 0;

unsigned long lastImu = 0;
unsigned long lastSonar = 0;
unsigned long lastDecide = 0;
unsigned long lastHR = 0;
unsigned long lastPrint = 0;
uint8_t sonarStep = 0;

// ========== MAX30102 心率缓冲 ==========
#define MAX30102_ADDR 0x57
#define HR_WIN 150              // 50Hz 采样下的 3 秒窗口
uint16_t irWin[HR_WIN];         // 18bit 样本右移 2 位存成 16bit，省 RAM 且不削顶
uint8_t hrPos = 0;
uint16_t hrCount = 0;

void setup() {
  Serial.begin(115200);
  delay(300);

  pinMode(TRIG_FRONT, OUTPUT);
  pinMode(ECHO_FRONT, INPUT);
  pinMode(TRIG_LEFT, OUTPUT);
  pinMode(ECHO_LEFT, INPUT);
#if HAS_STAIRS
  pinMode(TRIG_STAIRS, OUTPUT);
  pinMode(ECHO_STAIRS, INPUT);
#endif
  pinMode(MOTOR1_PIN, OUTPUT);
  pinMode(MOTOR2_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(PIN_R, OUTPUT);
  pinMode(PIN_G, OUTPUT);
  pinMode(PIN_B, OUTPUT);

  analogWrite(MOTOR1_PIN, 0);
  digitalWrite(MOTOR2_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  setColor(0, 0, 0);

  Serial.println("初始化 MPU6050...");
  mpuReady = mpuInit();
  if (!mpuReady) {
    Serial.println("MPU6050 初始化失败！检查 A4/A5 接线");
  } else {
    Serial.println("MPU6050 初始化成功！");
  }

  Serial.println("初始化 MAX30102...");
  maxReady = initMAX30102();
  Serial.println(maxReady ? "MAX30102 初始化成功！" : "MAX30102 初始化失败！检查 A1/A2 接线");

  Serial.println("\n=== 知途AI引路杖 v6 启动 ===");
  Serial.println("===========================\n");

  startupBeep();
  rgbFlash(3);
}

void loop() {
  unsigned long now = millis();

  // 1. MPU：20ms 一次，保证摔倒冲击不漏采
  if (now - lastImu >= 20) {
    lastImu = now;
    checkFall();
  }

  // 2. 超声波：每 30ms 触发一路，轮流（每路 ~90ms 更新一次）
  if (now - lastSonar >= 30) {
    lastSonar = now;
#if HAS_STAIRS
    if (sonarStep == 0)      sonarFront  = readUltrasonic(TRIG_FRONT, ECHO_FRONT);
    else if (sonarStep == 1) sonarLeft   = readUltrasonic(TRIG_LEFT, ECHO_LEFT);
    else                     sonarStairs = readUltrasonic(TRIG_STAIRS, ECHO_STAIRS);
    sonarStep = (sonarStep + 1) % 3;
#else
    if (sonarStep == 0) sonarFront = readUltrasonic(TRIG_FRONT, ECHO_FRONT);
    else                sonarLeft  = readUltrasonic(TRIG_LEFT, ECHO_LEFT);
    sonarStep = (sonarStep + 1) % 2;
#endif
  }

  // 3. 心率：500ms 读一次 FIFO（50Hz 下 1 秒会积 50 个样本，超过 32 深度必溢出）
  if (maxReady && now - lastHR >= 500) {
    lastHR = now;
    readHeartRate();
  }

  // 4. 决策与反馈：150ms 一次
  if (now - lastDecide >= 150) {
    lastDecide = now;
    lightLevel = analogRead(PHOTO_PIN);
    handleFeedback();
  }

  // 5. 状态输出：500ms 一次
  if (now - lastPrint >= 500) {
    lastPrint = now;
    Serial.print("前:");
    Serial.print(sonarFront);
    Serial.print(" 左:");
    Serial.print(sonarLeft);
#if HAS_STAIRS
    Serial.print(" 下:");
    Serial.print(sonarStairs);
#endif
    Serial.print(" 光:");
    Serial.print(lightLevel);
    Serial.print(" 心率:");
    Serial.print(heartRate);
    Serial.println();
  }
}

// ========== 超声波测距 ==========
int readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  // 25ms 超时 ≈ 4.2m，比 30ms 少阻塞 5ms
  long duration = pulseIn(echoPin, HIGH, 25000);
  if (duration == 0) return -1;
  return duration * 0.034 / 2;
}

// ========== MPU6050 原始驱动 ==========
// Adafruit_MPU6050 2.2.9 只认 WHO_AM_I=0x68，国产 0x70 会被拒。
// 这里直接读 0x3B 起的 14 个字节，不依赖任何库。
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
  mpuWriteReg(0x1C, 0x08);   // 加速度 ±4g
  mpuWriteReg(0x1B, 0x08);   // 陀螺仪 ±500°/s
  mpuWriteReg(0x1A, 0x03);   // DLPF 44Hz
  return true;
}

// 读一次加速度(m/s2)和角速度(°/s)
bool mpuRead(float &ax, float &ay, float &az, float &gx, float &gy, float &gz) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((uint8_t)MPU_ADDR, (uint8_t)14) != 14) return false;

  int16_t raw[7];
  for (uint8_t i = 0; i < 7; i++) {
    raw[i] = (Wire.read() << 8) | Wire.read();
  }

  // ±4g -> 8192 LSB/g；±500°/s -> 65.536 LSB/(°/s)
  ax = raw[0] / 8192.0 * 9.80665;
  ay = raw[1] / 8192.0 * 9.80665;
  az = raw[2] / 8192.0 * 9.80665;
  gx = raw[4] / 65.536;
  gy = raw[5] / 65.536;
  gz = raw[6] / 65.536;
  return true;
}

// ========== 摔倒检测 ==========
void checkFall() {
  if (!mpuReady) return;

  float ax, ay, az, gx, gy, gz;
  if (!mpuRead(ax, ay, az, gx, gy, gz)) return;

  float accMag = sqrt(ax * ax + ay * ay + az * az);
  float gyroMag = sqrt(gx * gx + gy * gy + gz * gz);   // 已经是 °/s

  float accG = accMag / 9.80665;
  unsigned long now = millis();

  // 记录冲击（撞地）。只用冲击、不用失重，避免挥杖时误触发
  if (!impactFlag && accG > IMPACT_G) {
    impactFlag = true;
    impactTime = now;
  }

  // 冲击后 1.5 秒内出现大角速度 -> 判定摔倒
  if (impactFlag && !fallDetected) {
    if (now - impactTime > FALL_CONFIRM_MS) {
      impactFlag = false;             // 只是磕了一下，没倒
    } else if (gyroMag > GYRO_DPS) {
      fallDetected = true;
      impactFlag = false;
      fallTimer = now;
      shakeCount = 0;
      lastShake = 0;
      Serial.println("!!! 检测到摔倒！3秒内拍打拐杖3下可取消 !!!");
    }
  }

  if (!fallDetected) return;

  unsigned long elapsed = now - fallTimer;

  // 倒计时阶段：拍打拐杖 3 下可取消
  if (elapsed < FALL_COUNTDOWN) {
    // 冲击后前 400ms 是余波，不计数，否则真摔倒会被自己取消掉
    if (elapsed > 400 && accG > SHAKE_G) {
      if (now - lastShake > SHAKE_GAP_MS) {
        lastShake = now;
        shakeCount++;
        if (shakeCount >= SHAKE_TIMES) {
          fallDetected = false;
          shakeCount = 0;
          digitalWrite(BUZZER_PIN, LOW);
          setColor(0, 0, 0);
          Serial.println("已取消摔倒报警");
          return;
        }
      }
    }

    if ((elapsed / 200) % 2 == 0) {
      setColor(255, 0, 0);
      digitalWrite(BUZZER_PIN, HIGH);
    } else {
      setColor(0, 0, 0);
      digitalWrite(BUZZER_PIN, LOW);
    }
    return;
  }

  // 报警阶段
  digitalWrite(BUZZER_PIN, HIGH);
  setColor(255, 0, 0);

  if (elapsed > FALL_ALARM_MS) {
    fallDetected = false;
    digitalWrite(BUZZER_PIN, LOW);
    setColor(0, 0, 0);
    Serial.println("摔倒报警结束，恢复工作");
  }
}

// ========== 障碍决策与反馈 ==========
void handleFeedback() {
  // 摔倒倒计时期间暂停避障（用户正在取消）
  if (fallDetected && (millis() - fallTimer < FALL_COUNTDOWN)) return;

  // 摔倒报警阶段：只在前方极近时振动，不碰蜂鸣器和 LED（避免打断报警）
  if (fallDetected) {
    if (sonarFront >= 0 && sonarFront < FRONT_DANGER) {
      analogWrite(MOTOR1_PIN, 255);
      digitalWrite(MOTOR2_PIN, HIGH);
    } else {
      analogWrite(MOTOR1_PIN, 0);
      digitalWrite(MOTOR2_PIN, LOW);
    }
    return;
  }

  // 台阶优先
#if HAS_STAIRS
  if (sonarStairs > STAIRS_THRESHOLD && sonarStairs < 999) {
    Serial.print("!!! 台阶警告: ");
    Serial.print(sonarStairs);
    Serial.println(" cm !!!");
    stairsAlert();
    return;
  }
#endif
  // 前方危险
  if (sonarFront >= 0 && sonarFront < FRONT_DANGER) {
    Serial.print("!!! 前方危险: ");
    Serial.print(sonarFront);
    Serial.println(" cm !!!");
    dangerAlert();
    return;
  }
  // 前方警告
  if (sonarFront >= 0 && sonarFront < FRONT_WARNING) {
    warningAlert();
    return;
  }
  // 左侧
  if (sonarLeft >= 0 && sonarLeft < LEFT_DANGER) {
    leftWarning();
    return;
  }

  // 安全状态：关振动/蜂鸣，按光线控制 LED
  analogWrite(MOTOR1_PIN, 0);
  digitalWrite(MOTOR2_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  if (lightLevel > DARK_THRESHOLD) setColor(255, 0, 0);
  else setColor(0, 0, 0);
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

  if (maxRead(0xFF) != 0x15) return false;   // PART_ID 不对，说明没接上

  maxWrite(0x09, 0x40);      // 软复位
  delay(100);
  maxWrite(0x04, 0x00);      // FIFO_WR_PTR
  maxWrite(0x05, 0x00);      // OVF_COUNTER
  maxWrite(0x06, 0x00);      // FIFO_RD_PTR
  maxWrite(0x08, 0x5F);      // 平均 4、rollover 使能、almost full 15
  maxWrite(0x09, 0x03);      // SpO2 模式（红光 + 红外，每样本 6 字节）
  maxWrite(0x0A, 0x27);      // 4096nA、50Hz、411us（50Hz 比 200Hz 更不容易溢出）
  maxWrite(0x0C, 0x3F);      // LED1 电流 12.6mA（v5 的 0x24 只有 7.2mA，信号太弱）
  maxWrite(0x0D, 0x3F);      // LED2 电流 12.6mA
  delay(50);
  return true;
}

// 一次读完 FIFO 里所有样本，避免积压
void readHeartRate() {
  uint8_t wr = maxRead(0x04);
  uint8_t rd = maxRead(0x06);
  int n = (wr - rd + 32) % 32;

  // 马达/蜂鸣器启动时 5V 会短暂掉压，MAX30102 可能被复位、配置丢失。
  // 连续 3 次读不到样本就重新初始化一次。
  static uint8_t emptyCount = 0;
  if (n == 0) {
    if (++emptyCount >= 3) {
      emptyCount = 0;
      maxReady = initMAX30102();
      if (maxReady) Serial.println("MAX30102 配置丢失，已重新初始化");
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

    irWin[hrPos] = (uint16_t)(ir >> 2);   // 18bit -> 16bit
    hrPos = (hrPos + 1) % HR_WIN;
    if (hrCount < HR_WIN) hrCount++;
  }

  detectHeartRate();
}

// 峰值检测：找上升沿穿越自适应阈值的位置，用峰间隔算心率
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

  // 交流分量太小 -> 手指没放好，不输出假数据
  if (mx - mn < 250) {
    heartRate = 0;
    return;
  }

  uint16_t th = mn + (uint16_t)((uint32_t)(mx - mn) * 3 / 5);
  int lastPeak = -1, intervals = 0, sumInterval = 0;
  bool above = false;

  for (int k = 0; k < HR_WIN; k++) {
    int i = (hrPos + k) % HR_WIN;   // 从最老的样本开始
    if (irWin[i] > th && !above) {
      above = true;
      if (lastPeak >= 0) {
        int gap = k - lastPeak;
        // 50Hz 采样：0.4s~1.5s 对应 40~150 bpm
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
    int avgGap = sumInterval / intervals;
    int bpm = 3000 / avgGap;        // 50Hz * 60s / 间隔样本数
    if (bpm >= 40 && bpm <= 180) {
      heartRate = bpm;
      return;
    }
  }
  heartRate = 0;
}

// ========== 警报函数 ==========
// 马达1 是 PWM（D5），马达2 不是（D12），所以强度只能加在马达1 上
void dangerAlert() {
  analogWrite(MOTOR1_PIN, 255);
  digitalWrite(MOTOR2_PIN, HIGH);
  digitalWrite(BUZZER_PIN, HIGH);
  for (int i = 0; i < 3; i++) {
    setColor(255, 0, 0);
    delay(50);
    setColor(0, 0, 0);
    delay(50);
  }
}

void warningAlert() {
  analogWrite(MOTOR1_PIN, 160);   // 比危险级弱
  digitalWrite(MOTOR2_PIN, HIGH);
  digitalWrite(BUZZER_PIN, HIGH);
  setColor(255, 165, 0);
  delay(100);
  analogWrite(MOTOR1_PIN, 0);
  digitalWrite(MOTOR2_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  setColor(0, 0, 0);
  delay(100);
}

void leftWarning() {
  digitalWrite(MOTOR2_PIN, HIGH);   // 只振马达2，引导向右
  setColor(255, 165, 0);
  delay(150);
  digitalWrite(MOTOR2_PIN, LOW);
  setColor(0, 0, 0);
  delay(300);
}

void stairsAlert() {
  for (int i = 0; i < 3; i++) {
    analogWrite(MOTOR1_PIN, 255);
    digitalWrite(MOTOR2_PIN, HIGH);
    digitalWrite(BUZZER_PIN, HIGH);
    setColor(255, 255, 0);
    delay(100);
    analogWrite(MOTOR1_PIN, 0);
    digitalWrite(MOTOR2_PIN, LOW);
    digitalWrite(BUZZER_PIN, LOW);
    setColor(0, 0, 0);
    delay(50);
  }
}

void startupBeep() {
  digitalWrite(BUZZER_PIN, HIGH);
  delay(100);
  digitalWrite(BUZZER_PIN, LOW);
  delay(100);
  digitalWrite(BUZZER_PIN, HIGH);
  delay(100);
  digitalWrite(BUZZER_PIN, LOW);
  delay(300);
}

void setColor(int r, int g, int b) {
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
}

void rgbFlash(int times) {
  for (int i = 0; i < times; i++) {
    setColor(255, 0, 0); delay(200);
    setColor(0, 255, 0); delay(200);
    setColor(0, 0, 255); delay(200);
  }
  setColor(0, 0, 0);
}
