/*
 * 知途 · MAX30102 心率传感器测试固件（临时测试用，不进产品）
 *
 * 用途：单独验证 MAX30102 能不能读到数、手指压上去 IR/RED 有没有变化、
 *       以及粗略估出来的 BPM 靠不靠谱。主固件 guide_cane_v9 只借用它的
 *       IR 值做"握持检测"，不测心率，所以这个测试程序单独放一个目录。
 *
 * 接线（与主固件一致，软件 I2C，不占 A4/A5 硬件 I2C）：
 *     MAX30102  VIN -> 5V    GND -> GND
 *               SDA -> A1    SCL -> A2
 *     没应答时：查 VIN/GND，并在 VIN-GND 之间并一个 100uF 电容。
 *
 * 串口 115200。默认输出（给人看）：
 *     [  12340 ms] IR=  98765  RED=  87654  BPM= 72  手指:有
 * 把 PLOT_MODE 改成 1，输出变成 "IR,RED,BPM" 三列纯数字，
 *     可直接用 Arduino IDE 的「串口绘图器」看脉搏波形。
 *
 * 没接模块 / 只想测上位机时，把 SIMULATE 改成 1：
 *     会合成一段约 71 BPM 的脉搏波（含基线和噪声），
 *     用来验证网页、上位机或绘图器能不能正常收数 —— 不是真实心率。
 *
 * 烧录：bash tools/flash.sh hr <COM口>
 * 验完务必烧回主固件：bash tools/flash.sh uno <COM口>
 */

#include <SoftwareWire.h>

// ========== 两个开关 ==========
#define SIMULATE  0     // 1 = 不接硬件，输出合成数据
#define PLOT_MODE 0     // 1 = 输出 "IR,RED,BPM" 给串口绘图器

// ========== 引脚与参数 ==========
#define MAX_SDA      A1
#define MAX_SCL      A2
#define MAX_ADDR     0x57
#define BAUD         115200
#define SAMPLE_MS    20       // 50Hz，与 0x0A 寄存器配置的采样率一致
#define PRINT_MS     200      // 串口打印间隔
#define FINGER_MIN   30000UL  // IR 低于此值视为没放手指（按模块实测调）
#define MIN_BEAT_MS  300      // 两次心跳最小间隔 → 上限 200 BPM
#define BPM_MIN      40
#define BPM_MAX      180

SoftwareWire maxWire(MAX_SDA, MAX_SCL);
bool maxOK = false;

// ========== MAX30102 底层（照抄主固件，已验证可用）==========
void maxWrite(uint8_t reg, uint8_t value) {
  maxWire.beginTransmission(MAX_ADDR);
  maxWire.write(reg);
  maxWire.write(value);
  maxWire.endTransmission();
}

uint8_t maxRead(uint8_t reg) {
  maxWire.beginTransmission(MAX_ADDR);
  maxWire.write(reg);
  maxWire.endTransmission(false);
  maxWire.requestFrom((uint8_t)MAX_ADDR, (uint8_t)1);
  if (maxWire.available()) return maxWire.read();
  return 0;
}

bool initMAX30102() {
  maxWire.begin();
  delay(50);
  if (maxRead(0xFF) != 0x15) return false;   // Part ID 应为 0x15

  maxWrite(0x09, 0x40); delay(100);           // 复位
  maxWrite(0x04, 0x00);                       // FIFO 写指针
  maxWrite(0x05, 0x00);                       // FIFO 溢出计数
  maxWrite(0x06, 0x00);                       // FIFO 读指针
  maxWrite(0x08, 0x5F);                       // 4 点平均 / 允许回卷
  maxWrite(0x09, 0x03);                       // SpO2 模式 = RED + IR 双通道
  maxWrite(0x0A, 0x27);                       // 50Hz / 18 位 / 4096nA
  maxWrite(0x0C, 0x3F);                       // RED 电流
  maxWrite(0x0D, 0x3F);                       // IR 电流
  delay(50);
  return true;
}

// ========== 简易心率估算（测试够用，不是医疗算法）==========
/* 思路：IR 减去慢速跟随的直流基线得到脉搏交流量，
   交流量向上穿过「峰值包络的一半」算一次心跳，
   取最近 5 个间隔的中位数换算 BPM。 */
uint32_t sampleT = 0;               // 虚拟采样时钟，每样本 +20ms
uint32_t curIR = 0, curRED = 0;
float    dc = 0, peak = 0;
bool     dcInit = false, wasAbove = false;
uint32_t lastBeat = 0, lastBeatAny = 0;
uint32_t intervals[5];
uint8_t  ivCount = 0, ivIdx = 0;
int      bpm = 0;

void feedSample(uint32_t ir, uint32_t red) {
  sampleT += SAMPLE_MS;
  curIR = ir;
  curRED = red;

  // 没放手指：不检测，顺便把状态清干净，避免放上去瞬间误报
  if (ir < FINGER_MIN) {
    dcInit = false; peak = 0; wasAbove = false; lastBeat = 0;
    bpm = 0; ivCount = 0; ivIdx = 0;
    return;
  }

  if (!dcInit) { dc = (float)ir; dcInit = true; }
  dc = dc * 0.95f + (float)ir * 0.05f;
  float ac = (float)ir - dc;

  if (ac > peak) peak = ac;
  else peak *= 0.98f;
  if (peak < 100.0f) peak = 100.0f;

  float thresh = peak * 0.5f;
  if (thresh < 200.0f) thresh = 200.0f;
  bool above = (ac > thresh);

  if (above && !wasAbove) {                 // 上升沿穿越 = 一次心跳
    if (lastBeat && sampleT - lastBeat >= MIN_BEAT_MS) {
      uint32_t iv = sampleT - lastBeat;
      if (iv <= 1500) {                     // 低于 40 BPM 的间隔不要
        intervals[ivIdx] = iv;
        ivIdx = (ivIdx + 1) % 5;
        if (ivCount < 5) ivCount++;

        uint32_t tmp[5];
        for (uint8_t i = 0; i < ivCount; i++) tmp[i] = intervals[i];
        for (uint8_t i = 0; i < ivCount; i++)
          for (uint8_t j = i + 1; j < ivCount; j++)
            if (tmp[j] < tmp[i]) { uint32_t x = tmp[i]; tmp[i] = tmp[j]; tmp[j] = x; }
        uint32_t b = 60000UL / tmp[ivCount / 2];
        if (b >= BPM_MIN && b <= BPM_MAX) bpm = (int)b;
      }
    }
    lastBeat = sampleT;
    lastBeatAny = sampleT;
  }
  wasAbove = above;
}

// 从 FIFO 把攒下的样本全读出来（6 字节 = RED 3 + IR 3，各 18 位）
void pollMAX() {
  uint8_t wr = maxRead(0x04);
  uint8_t rd = maxRead(0x06);
  int n = (wr - rd + 32) % 32;
  if (n <= 0) return;
  if (n > 8) n = 8;                         // 一次别读太多，避免阻塞

  for (int s = 0; s < n; s++) {
    maxWire.beginTransmission(MAX_ADDR);
    maxWire.write(0x07);                    // FIFO 数据寄存器
    maxWire.endTransmission(false);
    maxWire.requestFrom((uint8_t)MAX_ADDR, (uint8_t)6);
    if (maxWire.available() < 6) break;
    uint8_t b[6];
    for (int i = 0; i < 6; i++) b[i] = maxWire.read();
    uint32_t red = ((uint32_t)(b[0] & 0x03) << 16) | ((uint32_t)b[1] << 8) | b[2];
    uint32_t ir  = ((uint32_t)(b[3] & 0x03) << 16) | ((uint32_t)b[4] << 8) | b[5];
    feedSample(ir, red);
  }
}

// SIMULATE 模式：合成约 71 BPM（50Hz 下每 42 个样本一拍）的脉搏波
void simSample() {
  static uint32_t k = 0;
  k++;
  float p = (float)(k % 42) / 42.0f;
  float w;
  if (p < 0.10f)      w = p / 0.10f;                                   // 快速上升
  else if (p < 0.30f) w = 1.0f - (p - 0.10f) * 3.75f;                  // 主峰下降
  else if (p < 0.42f) w = 0.25f + (p - 0.30f) * 1.25f;                 // 反射小峰
  else                w = 0.40f * (1.0f - (p - 0.42f) / 0.58f);        // 缓慢回落
  long noise = (long)((k * 7919UL) % 61) - 30;
  long vi = 90000L + (long)(w * 9000.0f) + noise;
  long vr = 78000L + (long)(w * 6000.0f) + noise;
  feedSample((uint32_t)(vi < 0 ? 0 : vi), (uint32_t)(vr < 0 ? 0 : vr));
}

void printLine(uint32_t now) {
  bool finger = (curIR >= FINGER_MIN);
  bool fresh  = (lastBeatAny > 0 && sampleT - lastBeatAny < 4000);
  int  show   = (finger && fresh) ? bpm : 0;

#if PLOT_MODE
  Serial.print(curIR);  Serial.print(',');
  Serial.print(curRED); Serial.print(',');
  Serial.println(show);
#else
  Serial.print(F("["));      Serial.print(now);
  Serial.print(F(" ms] IR="));  Serial.print(curIR);
  Serial.print(F("  RED="));    Serial.print(curRED);
  Serial.print(F("  BPM="));
  if (show) Serial.print(show); else Serial.print(F("--"));
  Serial.print(F("  手指:"));
  if (finger) Serial.println(F("有")); else Serial.println(F("无"));
#endif
}

// ========== 主流程 ==========
void setup() {
  Serial.begin(BAUD);
  delay(200);
  Serial.println();
  Serial.println(F("==== 知途 · MAX30102 心率测试 ===="));
  Serial.println(F("接线: VIN->5V  GND->GND  SDA->A1  SCL->A2"));
#if PLOT_MODE
  Serial.println(F("输出: IR,RED,BPM（串口绘图器模式）"));
#else
  Serial.println(F("输出: IR / RED 原始值 + 粗略 BPM"));
#endif
#if SIMULATE
  Serial.println(F("*** SIMULATE=1：合成数据约 71 BPM，不是真实心率 ***"));
  maxOK = true;
#else
  maxOK = initMAX30102();
  if (maxOK) Serial.println(F("MAX30102: OK"));
  else Serial.println(F("MAX30102: 没应答 —— 查 VIN/GND 与 A1/A2，VIN-GND 并 100uF"));
#endif
  Serial.println(F("手指轻压传感器，等 3~5 秒出 BPM；数值只作测试参考。"));
  Serial.println();
}

void loop() {
  uint32_t now = millis();
  static uint32_t lastSample = 0, lastPrint = 0, lastInit = 0;

  // 没应答时每 2 秒重试一次，不用手动复位
  if (!SIMULATE && !maxOK && now - lastInit >= 2000) {
    lastInit = now;
    maxOK = initMAX30102();
    if (maxOK) Serial.println(F("MAX30102 已重新初始化"));
  }

  if (now - lastSample >= SAMPLE_MS) {
    lastSample = now;
#if SIMULATE
    simSample();
#else
    if (maxOK) pollMAX();
#endif
  }

  if (now - lastPrint >= PRINT_MS) {
    lastPrint = now;
    printLine(now);
  }
}
