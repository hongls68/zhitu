/*
 * 知途AI引路杖 - 主程序 v8
 *
 * 本文件 = 原始 v8 + 网页兼容层（2026-10-21 加入）
 *   兼容层只做三件事，v8 的检测/触觉/摔倒逻辑一行未动：
 *     1. 每 100ms 追加输出一行 F=/L=/RT= 键值帧，网页 link.js 只认这个格式
 *     2. 无回波(-1) 映射成 400 再发，否则网页会钳到 0 判成"贴脸"，警报不停
 *     3. 用 RN=0 告诉网页右侧没装探头，不让它拿模拟值冒充
 *   中文调试行默认关闭（DEBUG_CN），因为它会被网页算成坏帧。
 *
 * v7 的问题，这一版改掉：
 *   弯钩握把的横段内腔只有 24mm 宽，两个马达塞进去中心距只有 11.5mm，
 *   而手掌对振动的空间分辨约 20-30mm——"哪侧振 = 障碍在哪"在物理上不成立。
 *   所以方位改用"节奏形状"，两个马达同步驱动，只负责振感强度。
 *
 * v7 保留的：
 *   1. 盲人看不见灯。RGB LED 只在夜间常亮，让别人看见使用者，不参与避障反馈。
 *   2. 全非阻塞：任何一路报警都不让其他传感器停摆。
 *   3. 摔倒有触觉倒计时，不只靠声音——街上根本听不见。
 *
 * 触觉语言（方位 → 节奏形状，距离 → 组间间隔）：
 *   障碍位置   节奏                触感
 *   左侧       90 通 / 90 断 / 90 通      哒-哒
 *   右侧       260 通                     哒——
 *   正前方     70 通断交替 ×3             哒-哒-哒
 *
 *   距离       组间静默            一秒几组
 *   80-150cm   1200ms             约 1 组
 *   40-80cm    600ms              约 1.5 组
 *   <40cm      250ms              约 3 组 + 蜂鸣
 *
 *   摔倒       1Hz 长振倒计时 → 持续强振报警（与避障节奏完全不同）
 *
 * 引脚（2026-10-29 重新接线后的当前值，与下方 #define 一致）：
 *   D3 / D2    前方超声波 (Trig / Echo)   ← 注意 Trig 是 3，Echo 是 2，别接反
 *   D7 / D5    左侧超声波 (Trig / Echo)
 *   D10 / D6   右侧超声波 (Trig / Echo)，HAS_RIGHT=1，三路全装
 *   D13     右马达
 *   D4      左马达（两马达同步驱动，只表达强度，不表达左右方位）
 *   D11 / D12 / D8   RGB LED (R / G / B)，共阳模块，R 低电平亮
 *   D9      蜂鸣器
 *   A0      光敏电阻
 *   A1/A2   MAX30102（软件 I2C）
 *   A4/A5   MPU6050（硬件 I2C）
 *
 * 摄像头：ESP32-CAM 独立供电、不接 Uno；USE_CAM_LINK=0。
 *         接线唯一准绳见 docs/08_接线表.md「十、当前接线」。
 *         docs/22、docs/23 与 08 前九节是 v8 旧引脚（前 D2/D3、左 D4/D7、
 *         右 D8/D9、蜂鸣器 D13），照那个接会全反，已作废。
 *
 * 依赖：SoftwareWire
 *       MPU6050 不用 Adafruit 库，直接读寄存器（国产 0x70 会被库拒绝）
 */

#include <Wire.h>
#include <SoftwareWire.h>
#include <avr/wdt.h>

struct Track {
  int lastD;              // 上次距离（cm）
  unsigned long lastT;    // 上次采样时刻
  float speed;            // 接近速度（cm/s，正数=在靠近）
};

// ========== 摄像头回传（软串口，单向）==========
// A3 收，D11 占位（RGB 蓝色停用）
// 1 = 启用；0 = 关闭，全部引脚还给传感器
#define USE_CAM_LINK 0

#if USE_CAM_LINK
  #include <SoftwareSerial.h>
  #define CAM_RX A3
  #define CAM_TX 11
  SoftwareSerial cam(CAM_RX, CAM_TX);
  // 同时发到 USB 和 ESP32（软串口）
  #define OUT(...)   do { Serial.print(__VA_ARGS__);   cam.print(__VA_ARGS__);   } while(0)
  #define OUTLN(...) do { Serial.println(__VA_ARGS__); cam.println(__VA_ARGS__); } while(0)
#else
  #define OUT(...)   Serial.print(__VA_ARGS__)
  #define OUTLN(...) Serial.println(__VA_ARGS__)
#endif

// ========== 引脚 ==========
#define TRIG_FRONT 3
#define ECHO_FRONT 2
#define TRIG_LEFT  7
#define ECHO_LEFT  5
#define TRIG_RIGHT 10
#define ECHO_RIGHT 6

/* 右侧探头是否装了（Trig=D10 / Echo=D6）。
   1 = 三路全装：三路轮流触发，发 RT= 和 RN=1。
   0 = 只装前 + 左：在前/左之间轮转，省掉右路那次 10ms 空等，
       并向网页发 RN=0，避免拿模拟值冒充右侧探头。
   装完超声波务必确认这里是 1，且右路接线是 D10/D6。 */
#define HAS_RIGHT 1

/* 网页兼容层：帧率与中文调试行 */
#define OUT_MS    200     // 10 Hz，和网页仪表刷新一致
/* 串口输出：
   - 机器帧 F=... 是网页/cam_uploader 的协议，键名不能改（改了网页全断）。
   - 中文行给人看，不带 '='，cam_uploader 的 pollUno 只收带 '=' 的行，互不干扰。
   想只留机器帧（接网页时）就把 HUMAN_LOG 改 0。 */
#define HUMAN_LOG  1       // 1 = 每 500ms 打印一行人话（默认开，串口监视器直接能读）
#define DEBUG_CN  HUMAN_LOG  // 兼容旧宏名
#define MOTOR_R    13     // 右侧马达
#define MOTOR_L    4      // 左侧马达
#define PIN_R      11   // D11 接 R
#define PIN_G      12   // D12 接 G
#define PIN_B      8    // 蓝色不接；不能用 D6（右超声 Echo）
#define BUZZER_PIN 9
#define BUZZER_ENABLE 1   // 1 = 启用蜂鸣：急障短促提示 + 开机两声；FALL_ENABLE 保持 0 才不会长鸣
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
// 光敏极性：遮住光敏电阻，看串口 LUX= 值往哪边走
//   遮住（变暗）后变大 → 填 1  ← 现用板
//   遮住（变暗）后变小 → 填 0  ← 旧板
// 填错不会坏，只会"白天亮灯、晚上不亮"，现场一眼能看出来。
// 2026-11-13 现场烧录反馈"白天亮、晚上灭"，确认极性填反：
// 现用模块越暗数值越大（见 docs/02_项目功能介绍.md 2.3），故由 0 改为 1。
// RGB 模块极性：1=共阳（拉低亮，公共脚接 VCC），0=共阴（拉高亮，公共脚接 GND）
// 本机实测：室内亮时灯亮、遮住时灯灭，说明是共阳
#define LED_TEST 0          // 1 = 极简测试（digitalWrite，每段3秒）

#define LED_COMMON_ANODE 1

#define PHOTO_DARK_IS_HIGH 1
#if PHOTO_DARK_IS_HIGH
  // 越暗越大：A0 > 700 判为天黑（与 docs/02 一致）
  #define DARK_LEVEL 700
#else
  /* 旧板实测（2026-10-23 红豆沙的板子）：
     室内正常 620–705，手遮住 91–121。取 400 作阈值。
     注意：换板后分压电阻可能差几倍，务必看串口 LUX= 重新定阈值。 */
  #define DARK_LEVEL 400
#endif

#define IMPACT_G        2.5
#define GYRO_DPS        250.0
#define MOTOR_BLANK_MS  150     // 马达停振后的静默窗口，期间不做摔倒撞击判定
#define FALL_CONFIRM_MS 1500
#define FALL_COUNTDOWN  8000    // 手已离开握把（更像真摔）
#define FALL_COUNTDOWN_SAFE 12000  // 手还握着（可能是敲击），多给 4 秒取消
#define FALL_ALARM_MS   15000
/* 拍打判据。
   马达和加速度计装在同一根杖上，倒计时节奏是"振 200 / 停 800"，
   振动瞬间 accG 很容易越过 2.0g —— 用 2.0 会把真摔拍三下就取消掉。
   抬到 2.8，只有真正的拍击才够。 */
#define SHAKE_G         2.8     // 倒计时阶段的拍打判据
#define SHAKE_G_ALARM   3.0     // 报警阶段的拍打判据（要高于马达振动）
#define SHAKE_GAP_MS    150
#define SHAKE_GAP_ALARM 300
#define SHAKE_TIMES     3

// ========== 对象 ==========
SoftwareWire maxWire(MAX_SDA, MAX_SCL);

// ========== 状态 ==========
bool mpuReady = false;
bool maxReady = false;

int sonarFront = -1, sonarLeft = -1, sonarRight = -1;   // -1 = 还没读到，emitFrame 会发 400
int lightLevel = 0;

// 触觉输出
// 弯钩握把的横段内腔只有 24mm 宽，两个马达塞进去中心距 11.5mm，
// 小于手掌对振动的空间分辨（20-30mm）——左右位置编码在物理上不成立。
// 所以方位改用"节奏形状"，两个马达同步驱动，只负责振感强度。
static const uint16_t PAT_LEFT[]  = { 90, 90, 90 };           // 哒-哒
static const uint16_t PAT_RIGHT[] = { 260 };                  // 哒——
static const uint16_t PAT_FRONT[] = { 70, 70, 70, 70, 70 };   // 哒-哒-哒
static const uint16_t PAT_FALL_COUNT[] = { 200, 800 };        // 摔倒倒计时，1Hz
static const uint16_t PAT_FALL_ALARM[] = { 4000 };            // 摔倒报警，持续

uint8_t hapDir   = 0;        // 0=无 1=左 2=右 3=前
uint8_t hapLevel = 0;        // 0=无 1=远 2=中 3=近
bool    hapBeep  = false;

static const uint16_t *curPat = NULL;
static uint8_t  curPatLen = 0;
static uint16_t curGroupMs = 0;
static uint16_t curGapMs = 0;

// 摔倒
bool fallDetected = false;
uint8_t fallPhase = 0;       // 0=无 1=倒计时 2=报警
unsigned long fallTimer = 0;
unsigned long fallCountdown = FALL_COUNTDOWN;   // 本次倒计时长度，进入摔倒时定
bool impactFlag = false;
unsigned long impactTime = 0;
uint8_t shakeCount = 0;
unsigned long lastShake = 0;

// 调度
unsigned long lastImu = 0, lastSonar = 0, lastDecide = 0;
unsigned long lastHR = 0, lastPrint = 0, lastLed = 0;

// 马达振动状态：摔倒检测要避开马达自身振动（贴在握把上的 MPU 能读到 2.5g+）
bool motorOn = false;
unsigned long lastMotorOn = 0;
unsigned long lastOut = 0;
uint8_t sonarStep = 0;

// ========== 摄像头识别结果 ==========
// 协议：P=人 V=车 L=灯  N=无障碍
#define CAM_NONE   0
#define CAM_PERSON 1
#define CAM_VEHICLE 2
#define CAM_LIGHT  3

uint8_t camCode = CAM_NONE;
unsigned long camTime = 0;
bool camPending = false;
#define CAM_HOLD_MS 3000

uint8_t  camBeepStep = 0;
unsigned long camBeepTime = 0;
uint16_t camBeepDur = 0;

void startCamBeep(uint16_t dur) {
  camBeepStep = 1;
  camBeepTime = millis();
  camBeepDur = dur;
}

// 最近一次六轴读数（m/s²），给兼容层发帧用
float lastAx = 0, lastAy = 0, lastAz = 0;

// ========== 接近速度跟踪 ==========
// 不再按"当前距离"分档，而是按"还有几秒撞上"（TTC）分档。
// 走得快的人更早收到警报，走得慢的人不被打扰——固定距离阈值做不到这件事。


Track trackF = { -1, 0, 0 };
Track trackL = { -1, 0, 0 };
Track trackR = { -1, 0, 0 };

// TTC 分档（秒）
#define TTC_SLOW  1.5
#define TTC_MID   0.8

void updateTrack(Track &t, int d, unsigned long now) {
  if (d <= 0) return;                    // 无效读数不更新
  if (t.lastD > 0 && now > t.lastT) {
    float dt = (now - t.lastT) / 1000.0;
    if (dt > 0.05) {
      float v = (t.lastD - d) / dt;      // 正数 = 距离在缩小 = 在靠近
      if (v < 0) v = 0;                  // 远离不计
      t.speed = 0.7 * t.speed + 0.3 * v; // 平滑，抑制测距噪声
    }
  }
  t.lastD = d;
  t.lastT = now;
}

// 剩余碰撞时间（秒）。速度太小视为静止，返回一个大值
float timeToCollision(Track &t, int d) {
  if (t.speed < 8.0) return 99.0;
  return d / t.speed;
}

// 握持检测（用 MAX30102，不测心率）
// IR 直流分量反映传感器前方有没有组织：手掌覆盖是数万，手离开回落到环境光水平。
// 不做峰值检测、不做滤波、不做窗口——代码比心率算法少 80%，可靠得多。
#define MAX30102_ADDR 0x57
#define HOLD_THRESHOLD 20000   // 需实测校准：手掌覆盖时应远高于此值

bool handOnCane = false;
uint32_t irDc = 0;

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

#if USE_CAM_LINK
  cam.begin(9600);   // A3 收摄像头数据，D11 被占
#endif

  Serial.println("\n=== 知途AI引路杖 v8 启动 ===");

  mpuReady = mpuInit();
  Serial.println(mpuReady ? "MPU6050: OK" : "MPU6050: 失败");

  maxReady = initMAX30102();
  Serial.println(maxReady ? "MAX30102: OK" : "MAX30102: 失败");

  startupBeep();

  wdt_enable(WDTO_2S);   // 2 秒看门狗：程序跑飞就复位，不会静默死机
}

void loop() {
  wdt_reset();
  unsigned long now = millis();

  if (now - lastImu >= 20) {
    lastImu = now;
    checkFall();
  }

  // 三路超声波轮流触发。间隔 40ms 而不是 30ms：
  // readUltrasonic 最坏阻塞 20ms（10ms 触发 + 10ms pulseIn 超时），
  // 30ms 间隔时占空比 73%，会把触觉节奏拖变形。40ms 降到 50%。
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
    // 没装右侧就在前/左之间轮转，不再白等那 10ms
    sonarStep = (sonarStep + 1) % (HAS_RIGHT ? 3 : 2);
  }

  if (maxReady && now - lastHR >= 500) {
    lastHR = now;
    readHold();
  }

  if (now - lastDecide >= 50) {
    lastDecide = now;
    decideHaptic();
  }

#if USE_CAM_LINK
  // 调试：串口输入 P/V/L 可模拟摄像头（不接 ESP32-CAM 也能测）
  if (Serial.available()) {
    char d = Serial.read();
    if (d == 'P')      { camCode = CAM_PERSON;  camTime = now; camPending = true; }
    else if (d == 'V') { camCode = CAM_VEHICLE; camTime = now; camPending = true; }
    else if (d == 'L') { camCode = CAM_LIGHT;   camTime = now; camPending = true; }
  }
  while (cam.available()) {
    char c = cam.read();
    if (c == 'P')      { camCode = CAM_PERSON;  camTime = now; camPending = true; }
    else if (c == 'V') { camCode = CAM_VEHICLE; camTime = now; camPending = true; }
    else if (c == 'L') { camCode = CAM_LIGHT;   camTime = now; camPending = true; }
  }
  if (camPending && now - camTime > CAM_HOLD_MS) camPending = false;

  // 只在没有避障报警时播，避免两种信息撞车
  if (camPending && !fallDetected && hapLevel == 0) {
    startCamBeep(camCode == CAM_PERSON ? 80 : 240);
    camPending = false;
  }
#endif

  updateHaptic();   // 每轮都跑，节奏才准

  if (now - lastLed >= 300) {
    lastLed = now;
    lightLevel = analogRead(PHOTO_PIN);
    updateLed();
  }

  /* 网页兼容层：10Hz 输出机器可读帧 */
  if (now - lastOut >= OUT_MS) {
    lastOut = now;
    emitFrame();
  }

#if HUMAN_LOG
  if (now - lastPrint >= 500) {
    lastPrint = now;
    printHumanLine();
  }
#else
  lastPrint = now;
#endif
}

/* 人话行：把机器数值翻译成普通人一眼能懂的状态。
   400cm = 超声波没回波（开阔/超出量程），显示成「开阔」而不是吓人的 400。 */
static void printHumanLine() {
  const char* dirName[] = {"无", "左侧", "右侧", "正前"};
  const char* lvlName[] = {"无", "远", "中", "近"};

  Serial.print("["); Serial.print(millis() / 1000); Serial.print("s] ");

  Serial.print("前方");
  if (sonarFront < 0) Serial.print("开阔");
  else { Serial.print(sonarFront); Serial.print("cm"); }
  Serial.print(" · 左");
  if (sonarLeft < 0) Serial.print("开阔");
  else { Serial.print(sonarLeft); Serial.print("cm"); }
  Serial.print(" · 右");
  if (!HAS_RIGHT || sonarRight < 0) Serial.print("未装");
  else { Serial.print(sonarRight); Serial.print("cm"); }

  Serial.print(" | ");
  Serial.print(lightLevel > DARK_LEVEL ? "夜间" : "白天");
  Serial.print("(光"); Serial.print(lightLevel); Serial.print(")");
  Serial.print(" · ");
  Serial.print(handOnCane ? "握持中" : "无人握持");

  Serial.print(" | 提示:");
  if (hapLevel == 0) Serial.print("安全");
  else { Serial.print(dirName[hapDir]); Serial.print(lvlName[hapLevel]); Serial.print("障碍"); }

  if (fallPhase == 1) Serial.print(" | !!疑似摔倒 倒计时");
  else if (fallPhase == 2) Serial.print(" | !!摔倒报警 拍3下取消");

  Serial.println();
}

// ========== 超声波 ==========
// 超时 10ms ≈ 170cm。必须大于 DIST_FAR(150cm)，但不能更长：
// pulseIn 是阻塞的，空等会拖慢触觉节奏和 MAX30102 读取。
int readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 10000);
  if (duration == 0) return -1;
  int cm = duration * 0.034 / 2;
  // 小于 2cm 的读数是杂波，不可信：网页会当成「前方 0 厘米」一直报警
  if (cm < 2) return -1;
  return cm;
}

// ========== 网页兼容帧 ==========
/* 格式与 assets/js/link.js 的 parseLine 对齐：
     F=,L=,RT=  距离 cm（无回波发 400）
     RN=        右侧探头在不在（0 时网页显示「未装探头」）
     AX=,AY=,AZ= 加速度 g
     P=,R=      俯仰 / 横滚 度
     LUX=       光敏 ADC 0–1023
   -1 绝不能原样发出去：core.js 的 take('front', 0, 400) 会把它钳成 0，
   网页判定「前方 0 厘米」，警报会一直叫。 */
void emitFrame() {
  int f = (sonarFront < 0) ? 400 : sonarFront;
  int l = (sonarLeft  < 0) ? 400 : sonarLeft;

  OUT(F("F="));  OUT(f);
  OUT(F(",L=")); OUT(l);
#if HAS_RIGHT
  OUT(F(",RT=")); OUT((sonarRight < 0) ? 400 : sonarRight);
#endif
  OUT(F(",RN=")); OUT(HAS_RIGHT ? 1 : 0);

  float ax = lastAx / 9.80665;
  float ay = lastAy / 9.80665;
  float az = lastAz / 9.80665;
  OUT(F(",AX=")); OUT(ax, 2);
  OUT(F(",AY=")); OUT(ay, 2);
  OUT(F(",AZ=")); OUT(az, 2);

  /* 这颗 MPU6050 是倒装的（静止时 az 为负）。
     用 fabs(az) 而不是直接 atan2(ay, az)，否则平放会读成 160 多度，
     网页照着念「倾斜一百六十度」，等于天天误报摔倒。 */
  float pitch = atan2(ay, fabs(az)) * 57.2958;
  float roll  = atan2(-ax, sqrt(ay * ay + az * az)) * 57.2958;
  OUT(F(",P=")); OUT(pitch, 1);
  OUT(F(",R=")); OUT(roll, 1);

  OUT(F(",LUX=")); OUT(lightLevel);
  OUTLN();
}

// ========== 触觉节奏设置 ==========
void setRawPattern(const uint16_t *p, uint8_t n, uint16_t gap) {
  curPat = p;
  curPatLen = n;
  curGroupMs = 0;
  for (uint8_t i = 0; i < n; i++) curGroupMs += p[i];
  curGapMs = gap;
}

// 单路紧急度：取「按距离」和「按剩余时间」两者中更急的那个
uint8_t computeLevel(int d, Track &t) {
  if (d <= 0) return 0;

  float ttc = timeToCollision(t, d);
  uint8_t byTTC = (ttc > TTC_SLOW) ? 0 : (ttc > TTC_MID ? 2 : 3);

  if (d >= DIST_FAR) return byTTC;   // 距离还远，但正在快速接近

  uint8_t byDist = (d < DIST_NEAR) ? 3 : (d < DIST_MID ? 2 : 1);
  return (byTTC > byDist) ? byTTC : byDist;
}

// ========== 决策：按紧急度选方向，按剩余时间定档位 ==========
void decideHaptic() {
  if (fallDetected) return;   // 摔倒期间由 checkFall 接管

  uint8_t levelF = computeLevel(sonarFront, trackF);
  uint8_t levelL = computeLevel(sonarLeft,  trackL);
  uint8_t levelR = computeLevel(sonarRight, trackR);

  // 谁最急就报谁；同档时前方优先
  uint8_t dir = 0, level = 0;
  if (levelF > level) { level = levelF; dir = 3; }
  if (levelL > level) { level = levelL; dir = 1; }
  if (levelR > level) { level = levelR; dir = 2; }

  if (dir == hapDir && level == hapLevel) return;   // 没变化就不重设，避免相位跳变

  hapDir   = dir;
  hapLevel = level;
  hapBeep  = (level == 3);

  if (level == 0) { setRawPattern(NULL, 0, 0); return; }

  uint16_t gap = (level == 1) ? 1200 : (level == 2 ? 600 : 250);
  if (dir == 1)      setRawPattern(PAT_LEFT,  3, gap);
  else if (dir == 2) setRawPattern(PAT_RIGHT, 1, gap);
  else               setRawPattern(PAT_FRONT, 5, gap);
}

// ========== 触觉输出（非阻塞）==========
void updateHaptic() {
  bool camBuzz = false;
  if (camBeepStep == 1) {
    if (millis() - camBeepTime < camBeepDur) camBuzz = true;
    else camBeepStep = 0;
  }

  if (curPat == NULL) {
    motorOn = false;
    digitalWrite(MOTOR_L, LOW);
    digitalWrite(MOTOR_R, LOW);
    digitalWrite(BUZZER_PIN, (BUZZER_ENABLE && camBuzz) ? HIGH : LOW);
    return;
  }

  uint16_t t = (uint16_t)(millis() % (uint32_t)(curGroupMs + curGapMs));

  bool on = false;
  uint16_t acc = 0;
  for (uint8_t i = 0; i < curPatLen; i++) {
    acc += curPat[i];
    if (t < acc) { on = (i % 2 == 0); break; }
  }

  // 两个马达同步：不做左右位置编码，同步振感最强且无歧义
  motorOn = on;
  if (on) lastMotorOn = millis();
  digitalWrite(MOTOR_L, on ? HIGH : LOW);
  digitalWrite(MOTOR_R, on ? HIGH : LOW);
  digitalWrite(BUZZER_PIN, (BUZZER_ENABLE && ((on && hapBeep) || camBuzz)) ? HIGH : LOW);
}

// ========== LED：只做夜间警示 ==========
void updateLed() {
#if LED_TEST
  // 极简测试：只用 digitalWrite，每段 3 秒，排除 PWM 干扰
  static unsigned long t = 0;
  static uint8_t step = 0;
  if (millis() - t > 3000) { t = millis(); step = (step + 1) % 4; }
  if (step == 0) { digitalWrite(6, LOW);  digitalWrite(10, HIGH); }  // 只拉低 D6
  else if (step == 1) { digitalWrite(6, HIGH); digitalWrite(10, LOW); }  // 只拉低 D10
  else if (step == 2) { digitalWrite(6, LOW);  digitalWrite(10, LOW); }  // 都拉低
  else { digitalWrite(6, HIGH); digitalWrite(10, HIGH); }  // 都拉高
  return;
#endif
  if (fallDetected) return;

  bool isDark = PHOTO_DARK_IS_HIGH ? (lightLevel > DARK_LEVEL)
                                   : (lightLevel < DARK_LEVEL);
  if (isDark) setColor(255, 0, 0);
  else setColor(0, 0, 0);
}

// ========== 摔倒 ==========
/* 2026-11-16 重新启用（模块已装进握把，振动传导稳定）。
   当初关掉的原因：马达一振，MPU 读到 2.5g 以上冲击就判定摔倒，
   报警时马达强振更误判，形成死循环、蜂鸣器长鸣。
   现在两条防线：
     1) checkFall 里的「马达振动屏蔽」——马达在振、或刚停 150ms 内，
        不做撞击判定，从源头掐掉避障振动引起的误报；
     2) 报警阶段的拍打判据 SHAKE_G_ALARM = 3.0g，高于马达振动（约 1–2g）。
   注意：屏蔽只在未进入摔倒流程时生效，倒计时/报警阶段照常判定拍打取消。 */
#define FALL_ENABLE 1

void checkFall() {
  if (!mpuReady) return;

  float ax, ay, az, gx, gy, gz;
  if (!mpuRead(ax, ay, az, gx, gy, gz)) return;
  lastAx = ax; lastAy = ay; lastAz = az;   // 兼容层发帧要用（姿态不能停）

  if (!FALL_ENABLE) return;   // 只跳过摔倒判定，姿态照读

  unsigned long now = millis();

  /* 马达振动屏蔽：马达是全速数字驱动，贴在握把上的 MPU 能读到 2.5g 以上，
     这是"避障一振就误报摔倒、蜂鸣长鸣"的根因。
     只在还没进入摔倒流程时屏蔽；一旦 fallDetected，就放行，
     否则倒计时/报警阶段的拍打取消会被一起屏蔽掉。 */
  if (!fallDetected && (motorOn || now - lastMotorOn < MOTOR_BLANK_MS)) {
    impactFlag = false;
    return;
  }

  float accMag = sqrt(ax * ax + ay * ay + az * az);
  float gyroMag = sqrt(gx * gx + gy * gy + gz * gz);
  float accG = accMag / 9.80665;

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
      // 握持状态决定给多少取消时间：
      //   手已离开 → 更像真摔，8 秒
      //   手还握着 → 可能只是敲到硬物，给 12 秒
      fallCountdown = handOnCane ? FALL_COUNTDOWN_SAFE : FALL_COUNTDOWN;
      Serial.print("!!! 疑似摔倒！");
      Serial.print(fallCountdown / 1000);
      Serial.println(" 秒内拍打拐杖 3 下可取消 !!!");
    }
  }

  if (!fallDetected) return;

  unsigned long elapsed = now - fallTimer;

  // 倒计时：1Hz 长振 + 蜂鸣，盲人能数出还剩几秒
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

  // 报警：持续强振 + 蜂鸣，与避障的任何节奏都不同，不会混淆
  if (fallPhase != 2) {
    fallPhase = 2;
    hapBeep = true;
    setRawPattern(PAT_FALL_ALARM, 1, 0);
    shakeCount = 0;          // 报警阶段重新计数
    lastShake = now;
  }
  setColor(255, 0, 0);

  // 报警阶段也必须能取消——误报时用户拍打要停得下来。
  // 判据抬高到 3.0g，避开马达自身振动（约 1-2g）。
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
  for (uint8_t i = 0; i < 7; i++) {
    /* 原来写成 raw[i] = (Wire.read() << 8) | Wire.read();
       一行里两次调用 Wire.read() 是未定义行为（C++ 不规定求值顺序）。
       现在 GCC 恰好从右往左算所以是对的，换编译器就可能高低字节颠倒，
       六轴数据整体错位 → 摔倒误判。拆成两步，彻底消除。 */
    uint8_t hi = Wire.read();
    uint8_t lo = Wire.read();
    raw[i] = (int16_t)((hi << 8) | lo);
  }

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

void readHold() {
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
    return;
  }
  emptyCount = 0;

  // 只取最后一个样本，不需要历史窗口
  uint32_t irLast = 0;
  for (int s = 0; s < n; s++) {
    maxWire.beginTransmission(MAX30102_ADDR);
    maxWire.write(0x07);
    maxWire.endTransmission(false);
    maxWire.requestFrom((uint8_t)MAX30102_ADDR, (uint8_t)6);
    if (maxWire.available() < 6) break;

    uint8_t buf[6];
    for (int i = 0; i < 6; i++) buf[i] = maxWire.read();

    irLast = ((uint32_t)(buf[3] & 0x03) << 16) |
             ((uint32_t)buf[4] << 8) | buf[5];
  }

  irDc = irLast;
  handOnCane = (irLast > HOLD_THRESHOLD);
}

// ========== 杂项 ==========
void setColor(int r, int g, int b) {
#if LED_COMMON_ANODE
  // 实测：R 是低电平亮（取反），G 是高电平亮（不取反）
  // 这块模块的 R/G 极性相反，非标准，但实测如此
  analogWrite(PIN_R, 255 - r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, 255 - b);
#else
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
#endif
}

void startupBeep() {
  if (!BUZZER_ENABLE) return;   // 排查想静音时，连开机音也一起关掉
  digitalWrite(BUZZER_PIN, HIGH); delay(80);
  digitalWrite(BUZZER_PIN, LOW);  delay(80);
  digitalWrite(BUZZER_PIN, HIGH); delay(80);
  digitalWrite(BUZZER_PIN, LOW);
}
