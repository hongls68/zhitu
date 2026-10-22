/* ============================================================
   知途 AI 引路杖 — Arduino Uno 主控固件
   ------------------------------------------------------------
   职责：
     1) 三路 HC-SR04 测距（前 / 左 / 右）
     2) MPU6050 姿态与摔倒判定
     3) 光敏电阻控制夜间警示 LED
     4) 振动马达 / 蜂鸣器执行避障反馈
     5) 每 100ms 向串口输出一帧遥测，供网页 / ESP32 读取

   接线见 firmware/README.md
   编译环境：Arduino IDE 1.8+，板卡选 Arduino Uno
   ============================================================ */

#include <Wire.h>
#include <SoftwareSerial.h>

/* ---------------- 引脚定义 ----------------
   按实机自检程序（COM5 上跑的那版「全模块测试」）报告的映射改写：
     前超声 D2/D3、左超声 D4/D7、台阶位 D8/D9 改作右侧、马达 D5/D12、
     RGB 灯 D6/D10/D11、蜂鸣器 D13、光敏 A0、MAX30102 A1/A2、MPU6050 A4/A5

   ⚠ 与旧版固件的三处差异，改线前务必对照：
     左超声 Echo 在 D7（旧版是 D5）；蜂鸣器在 D13（旧版 D8）；
     马达在 D5/D12（旧版 D9/D10）。                                           */
const uint8_t PIN_TRIG_F = 2,  PIN_ECHO_F = 3;
const uint8_t PIN_TRIG_L = 4,  PIN_ECHO_L = 7;

/* 右侧探头：这台机器只装了两颗（前 + 左）。
   实测 D8/D9 及 D6/D10/D11/D12/D13 各组合都收不到回波，
   故 HAS_RIGHT=0，固件不发 RT，只发 RN=0 告诉网页「没装」，
   界面显示「未接入」而不是一个假的「1.3 米」。
   将来补上第三颗（建议 D8/D9），把这里改成 1 即可。 */
#define HAS_RIGHT 0
const uint8_t PIN_TRIG_R = 8,  PIN_ECHO_R = 9;

/* 向下测距（台阶）仍为可选：数字口已排满，没有第 4 路的位置。
   若要补台阶检测，接 VL53L0X 走 I2C（但 A4/A5 被 MPU6050 占用，
   且 MAX30102 已占 A1/A2，需另想办法），默认关闭，不伪造 down 数据。 */
#define HAS_DOWN_LIDAR 0

/* ---------------- 能力开关（这台机器的真实配置） ----------------
   A3 是唯一空闲的模拟口，给了电池分压，因此 DFPlayer 让位；
   D11/D12 被 RGB 蓝灯与马达 2 占用，ESP32 回传通道也没有引脚可用。
   没有的模块就明说没有，不假装。                                      */
#define HAS_DFPLAYER  0    // 无 → 语音降级为蜂鸣器音码（频率+节奏区分）
#define HAS_ESP_LINK  0    // 无 → 视觉类别恒为 none
#define HAS_MAX30102  0    // 软 I2C 在 A1/A2，本固件不驱动，血氧交手机端

const uint8_t PIN_BUZZER  = 13;
const uint8_t PIN_MOTOR_L = 5;    // PWM
const uint8_t PIN_MOTOR_R = 12;   // 普通数字口，只能开关，没有 PWM
const uint8_t PIN_LDR     = A0;
const uint8_t PIN_VBAT    = A3;   // 电池经 10k/10k 分压到 A3（旧版在 A1，已被 MAX30102 占）

/* RGB 灯 D6/D10/D11：对盲人用户没有信息量，本固件不驱动，
   保持高阻以免和别的模块抢脚。D6/D10/D11 因此空着备用。 */


/* 注意：SoftwareSerial 一旦构造就把 TX 脚设为 OUTPUT 并开始驱动。
   旧版在 D11/D12 上开 espSerial，而这台机器 D11 是 RGB 蓝灯、D12 是马达 2，
   会直接把马达顶成常转、把蓝灯点亮。所以这里按能力开关整段去掉。 */
#if HAS_ESP_LINK
SoftwareSerial espSerial(11, 12);  // RX=D11（来自 ESP32）, TX=D12
#endif

#if HAS_DFPLAYER
/* DFPlayer Mini：只发指令，不收，所以 RX 引脚随便给个空闲口 */
SoftwareSerial dfSerial(A2, A3);   // TX=A3 → DFPlayer RX
#endif

/* 语音文件编号（TF 卡里的 0001.mp3 起） */
const uint8_t V_STOP   = 1;   // 前方障碍，请停下
const uint8_t V_LEFT   = 2;   // 左侧有障碍，请向右
const uint8_t V_STEP   = 3;   // 前方台阶，小心脚下（需装向下探头）
const uint8_t V_FALL   = 4;   // 检测到摔倒
const uint8_t V_RIGHT  = 5;   // 右侧有障碍，请向左（TF 卡需补 0005.mp3）
const uint8_t V_BOTH   = 6;   // 两侧都窄，慢一点（TF 卡需补 0006.mp3）
const uint8_t V_CONN   = 7;   // 设备已连接（TF 卡补 0007.mp3；原为 5，与 V_RIGHT 撞号已改）

/* ---------------- 阈值（与网页调参默认值一致） ---------------- */
const float STOP_DIST = 30.0;   // cm，急停
const float WARN_DIST = 75.0;   // cm，预警
const float SIDE_DIST = 40.0;   // cm，侧向避让
const float STEP_DROP = 40.0;   // cm，地面突变判定台阶
const int   NIGHT_LUX = 300;    // 光敏阈值
const float FALL_G    = 2.0;    // 摔倒加速度阈值（g）

/* ---------------- 状态 ---------------- */
uint32_t lastEmit  = 0;
uint32_t lastBeep  = 0;
uint32_t lastVoice = 0;
uint8_t  lastVoiceTrack = 0;
uint8_t  lastAiCls = 0;         // 0=无 1=wall 2=person 3=stair 4=door

void setup() {
  Serial.begin(115200);

  pinMode(PIN_TRIG_F, OUTPUT); pinMode(PIN_ECHO_F, INPUT);
  pinMode(PIN_TRIG_L, OUTPUT); pinMode(PIN_ECHO_L, INPUT);
  pinMode(PIN_TRIG_R, OUTPUT); pinMode(PIN_ECHO_R, INPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_MOTOR_L, OUTPUT);
  pinMode(PIN_MOTOR_R, OUTPUT);
  digitalWrite(PIN_MOTOR_R, LOW);

  Wire.begin();
  mpuInit();

#if HAS_ESP_LINK
  espSerial.begin(9600);
#endif
#if HAS_DFPLAYER
  dfSerial.begin(9600);
#endif

  delay(600);
  dfPlay(V_CONN, 70);

  Serial.println(F("ZT,BOOT,uno-fw-1.1"));
}

/* ---------------- 语音 / 音码 ----------------
   有 DFPlayer：发 7E FF 06 03 ... EF 播 MP3
   没有：降级成蜂鸣器音码。盲人靠「音高 + 长短」分辨，
         这比听一整句更快，不占 A3。                            */
void dfPlay(uint8_t track, uint8_t vol) {
#if HAS_DFPLAYER
  dfSerial.write(0x7E);
  dfSerial.write(0xFF);
  dfSerial.write(0x06);
  dfSerial.write(0x06);          // 设置音量
  dfSerial.write(0x00);
  dfSerial.write(vol);
  dfSerial.write(0x00);
  dfSerial.write(0x00);
  dfSerial.write((uint8_t)(-(0x06 + 0x06 + vol)));
  dfSerial.write(0xEF);

  delay(40);

  dfSerial.write(0x7E);
  dfSerial.write(0xFF);
  dfSerial.write(0x06);
  dfSerial.write(0x03);          // 播放指定曲目
  dfSerial.write(0x00);
  dfSerial.write(0x00);          // 曲目号高字节
  dfSerial.write(track);         // 曲目号低字节
  dfSerial.write((uint8_t)(-(0x06 + 0x03 + track)));
  dfSerial.write(0xEF);
#else
  (void)vol;
  switch (track) {
    case V_STOP:  tone(PIN_BUZZER, 1800, 250); break;  // 停：低沉长鸣
    case V_LEFT:  tone(PIN_BUZZER, 1000, 120); break;  // 左：低短
    case V_RIGHT: tone(PIN_BUZZER, 1400, 120); break;  // 右：中短
    case V_BOTH:  tone(PIN_BUZZER, 1800, 400); break;  // 两侧：长鸣
    case V_STEP:  tone(PIN_BUZZER, 2600, 180); break;  // 台阶：高
    case V_FALL:  tone(PIN_BUZZER, 2400, 600); break;  // 摔倒：高长
    case V_CONN:  tone(PIN_BUZZER, 3000, 60);  break;  // 开机：高短
    default: break;
  }
#endif
}

void loop() {
  uint32_t now = millis();

  /* -------- 采样 --------
     HC-SR04 之间要隔 60ms 以上，两颗背靠背测会互相收到对方的 40kHz 残余。
     所以：前方每帧都测（10 Hz，避障最要紧），左侧隔帧测（5 Hz）。 */
  static float l = 400.0, r = 400.0;
  static bool  turnL = true;

  float f = readUS(PIN_TRIG_F, PIN_ECHO_F);
  if (turnL) l = readUS(PIN_TRIG_L, PIN_ECHO_L);
  turnL = !turnL;
#if HAS_RIGHT
  r = readUS(PIN_TRIG_R, PIN_ECHO_R);
#endif

  float d = HAS_DOWN_LIDAR ? readDown() : NAN;   // 未装探头就是 NAN，不填假值

  int   lux = analogRead(PIN_LDR);
  float bat = readBattery();

  float ax, ay, az;
  mpuRead(&ax, &ay, &az);
  float g    = sqrt(ax * ax + ay * ay + az * az);
  /* 这颗 MPU6050 是倒装的（Z 轴朝下，静止时 az≈-0.9）。
     原式 atan2(ay, az) 在 az<0 时会把平放读成 ±169°，
     网页照着念「倾斜一百六十九度」，等于天天空报摔跤。
     这里按 Z 朝下的安装方向取反。 */
  float pitch = atan2(ay, -az) * 57.2958;
  float roll  = atan2(-ax, sqrt(ay * ay + az * az)) * 57.2958;

  /* -------- 执行：避障反馈 -------- */
  decide(f, l, r, d, lux, g);

  /* -------- 每秒 10 帧输出 -------- */
  if (now - lastEmit >= 100) {
    lastEmit = now;
    emitFrame(f, l, r, d, ax, ay, az, pitch, roll, lux, bat);
  }

  /* -------- 接收 ESP32 的 AI 结果 -------- */
  pollEsp();
}

/* ============================================================
   超声测距：返回 cm，超时返回 400（视为前方空）
   ============================================================ */
float readUS(uint8_t trig, uint8_t echo) {
  digitalWrite(trig, LOW);
  delayMicroseconds(2);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);

  // 30ms 超时 ≈ 5 米
  unsigned long dur = pulseIn(echo, HIGH, 30000UL);
  if (dur == 0) return 400.0;
  return dur * 0.0343 / 2.0;
}

/* ============================================================
   向下测距（可选）：VL53L0X 走 I2C，不占数字口
   未启用时返回 NAN，上层据此关闭台阶判定
   ============================================================ */
float readDown() {
#if HAS_DOWN_LIDAR
  // 需要 Pololu VL53L0X 库；量程 0–120cm 足够测脚下
  return NAN;   // 占位：接入库后替换为实际读数
#else
  return NAN;
#endif
}

/* ============================================================
   MPU6050：直接读寄存器，不依赖第三方库
   ============================================================ */
void mpuInit() {
  Wire.beginTransmission(0x68);
  Wire.write(0x6B);      // PWR_MGMT_1
  Wire.write(0x00);      // 解除休眠
  Wire.endTransmission();

  Wire.beginTransmission(0x68);
  Wire.write(0x1C);      // ACCEL_CONFIG
  Wire.write(0x00);      // ±2g
  Wire.endTransmission();
}

void mpuRead(float *ax, float *ay, float *az) {
  Wire.beginTransmission(0x68);
  Wire.write(0x3B);                      // ACCEL_XOUT_H
  Wire.endTransmission(false);
  Wire.requestFrom(0x68, 6, true);

  if (Wire.available() < 6) { *ax = 0; *ay = 0; *az = 1.0; return; }

  int16_t rx = (Wire.read() << 8) | Wire.read();
  int16_t ry = (Wire.read() << 8) | Wire.read();
  int16_t rz = (Wire.read() << 8) | Wire.read();

  // ±2g 量程：16384 LSB/g
  *ax = rx / 16384.0;
  *ay = ry / 16384.0;
  *az = rz / 16384.0;
}

/* ============================================================
   电池电压：10k/10k 分压接 A3，ADC 10bit，参考 5V
   返回百分比（2S 锂电：6.4V 空 ~ 8.4V 满）
   A3 空着（没有分压网络）时返回 NAN，外层就不发 BAT 字段，
   让网页显示「未接入」，而不是报一个假的 0% 去触发低电告警。
   ============================================================ */
float readBattery() {
  long sum = 0;
  for (uint8_t i = 0; i < 8; i++) { sum += analogRead(PIN_VBAT); delay(1); }
  float v = (sum / 8.0) * 5.0 / 1023.0 * 2.0;   // 还原分压
  if (v < 3.0) return NAN;
  float pct = (v - 6.4) / (8.4 - 6.4) * 100.0;
  return constrain(pct, 0.0, 100.0);
}

/* ============================================================
   决策与执行
   ============================================================ */
void decide(float f, float l, float r, float d, int lux, float g) {
  /* --- 夜间灯光：RGB 在 D6/D10/D11，本固件不驱动（对盲人无信息量） --- */
  (void)lux;

  /* --- 前方障碍 --- */
  if (f < STOP_DIST) {
    motorW(PIN_MOTOR_L, 255);
    motorW(PIN_MOTOR_R, 255);
    if (millis() - lastBeep > 400) { tone(PIN_BUZZER, 1800, 120); lastBeep = millis(); }
    sayOnce(V_STOP);
  } else if (f < WARN_DIST) {
    motorW(PIN_MOTOR_L, 90);
    motorW(PIN_MOTOR_R, 90);
  } else {
    motorW(PIN_MOTOR_L, 0);
    motorW(PIN_MOTOR_R, 0);
  }

  /* --- 侧向障碍：哪边近，就震另一侧，把身体推离障碍 ---
     两侧同时近时不偏袒任何一边，只减速直行，
     否则左右马达交替猛震会让人以为设备坏了。 */
  bool nL = (l < SIDE_DIST);
#if HAS_RIGHT
  bool nR = (r < SIDE_DIST);
#else
  bool nR = false;
#endif
  if (nL && nR) {
    motorW(PIN_MOTOR_L, 120);
    motorW(PIN_MOTOR_R, 120);
    sayOnce(V_BOTH);
  } else if (nL) {
    motorW(PIN_MOTOR_R, 170);
    sayOnce(V_LEFT);
  } else if (nR) {
    motorW(PIN_MOTOR_L, 170);
    sayOnce(V_RIGHT);
  }

  /* --- 地面突变：仅在装了向下探头时判断 --- */
  if (HAS_DOWN_LIDAR && !isnan(d) && d > STEP_DROP) {
    bool on = (millis() / 160) % 2;
    motorW(PIN_MOTOR_L, on ? 255 : 0);
    motorW(PIN_MOTOR_R, on ? 255 : 0);
    sayOnce(V_STEP);
  }

  /* --- 摔倒：加速度突变 --- */
  if (g > FALL_G) {
    tone(PIN_BUZZER, 2400, 200);
    sayOnce(V_FALL);
  }
}

/* ============================================================
   马达输出
   D5 是真 PWM，可以调强度；
   D12 是普通数字口，只能开关。这里必须自己判，
   不能直接 analogWrite(12, 90)——Arduino 对非 PWM 脚按
   val<128 当 LOW 处理，90 会被判成「不震」，警告档等于失效。
   ============================================================ */
void motorW(uint8_t pin, uint8_t level) {
  if (pin == PIN_MOTOR_R) {
    digitalWrite(pin, level > 0 ? HIGH : LOW);
    return;
  }
  analogWrite(pin, level);
}

/* 同类语音 5 秒内不重复，否则会一直念同一句 */
void sayOnce(uint8_t track) {
  if (track == lastVoiceTrack && millis() - lastVoice < 5000) return;
  lastVoiceTrack = track;
  lastVoice = millis();
  dfPlay(track, 85);
}

/* ============================================================
   遥测帧输出
   一行一帧，以 \n 结尾；字段名与网页 link.js 的别名表对应
   ============================================================ */
void emitFrame(float f, float l, float r, float d,
               float ax, float ay, float az,
               float pitch, float roll,
               int lux, float bat) {
  Serial.print(F("F="));   Serial.print(f, 1);
  Serial.print(F(",L="));  Serial.print(l, 1);
  /* 右侧：装了才发 RT（不能用 R，R 是横滚角）；没装就只发 RN=0 */
#if HAS_RIGHT
  Serial.print(F(",RT=")); Serial.print(r, 1);
#endif
  Serial.print(F(",RN=")); Serial.print(HAS_RIGHT ? 1 : 0);
  /* DN=1 表示装了向下探头；没装就不发 D，前端显示「未装探头」而不是假的「平坦」 */
  if (!isnan(d)) { Serial.print(F(",D=")); Serial.print(d, 1); }
  Serial.print(F(",DN=")); Serial.print(isnan(d) ? 0 : 1);
  Serial.print(F(",AX=")); Serial.print(ax, 2);
  Serial.print(F(",AY=")); Serial.print(ay, 2);
  Serial.print(F(",AZ=")); Serial.print(az, 2);
  Serial.print(F(",P="));  Serial.print(pitch, 1);
  Serial.print(F(",R="));  Serial.print(roll, 1);
  Serial.print(F(",LUX=")); Serial.print(lux);
  if (!isnan(bat)) { Serial.print(F(",BAT=")); Serial.print(bat, 1); }
  Serial.print(F(",AI="));
  Serial.print(aiName(lastAiCls));
  Serial.println();
}

const __FlashStringHelper* aiName(uint8_t c) {
  switch (c) {
    case 1: return F("wall");
    case 2: return F("person");
    case 3: return F("stair");
    case 4: return F("door");
    default: return F("none");
  }
}

/* ============================================================
   读取 ESP32 回传：形如 "AI=stair,CONF=0.87\n"
   ============================================================ */
char rxBuf[48];
uint8_t rxLen = 0;

void pollEsp() {
#if HAS_ESP_LINK
  while (espSerial.available()) {
    char c = espSerial.read();
    if (c == '\n' || rxLen >= sizeof(rxBuf) - 1) {
      rxBuf[rxLen] = '\0';
      parseAi(rxBuf);
      rxLen = 0;
    } else {
      rxBuf[rxLen++] = c;
    }
  }
#endif
}

void parseAi(char *s) {
  if (!strstr(s, "AI=")) return;
  if (strstr(s, "wall"))   lastAiCls = 1;
  else if (strstr(s, "person")) lastAiCls = 2;
  else if (strstr(s, "stair"))  { lastAiCls = 3; tone(PIN_BUZZER, 1200, 200); }
  else if (strstr(s, "door"))   lastAiCls = 4;
}
