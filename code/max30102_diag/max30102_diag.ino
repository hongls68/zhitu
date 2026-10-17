/*
 * MAX30102 诊断（全是 0 时用）
 *
 * 依次检查：
 *   1. PART_ID / REV_ID
 *   2. 配置寄存器回读（判断写有没有生效）
 *   3. FIFO 指针 1 秒内是否变化（判断芯片有没有在采样）
 *   4. FIFO 样本值
 *
 * 串口波特率 115200
 */

#include <SoftwareWire.h>

SoftwareWire sw(A1, A2);
#define ADDR 0x57

uint8_t rd(uint8_t reg) {
  sw.beginTransmission(ADDR);
  sw.write(reg);
  if (sw.endTransmission(false) != 0) return 0xEE;
  sw.requestFrom((uint8_t)ADDR, (uint8_t)1);
  if (sw.available()) return sw.read();
  return 0xEE;
}

void wr(uint8_t reg, uint8_t val) {
  sw.beginTransmission(ADDR);
  sw.write(reg);
  sw.write(val);
  sw.endTransmission();
}

void dump(const char *name, uint8_t reg) {
  uint8_t v = rd(reg);
  Serial.print("  ");
  Serial.print(name);
  Serial.print(" = 0x");
  if (v < 16) Serial.print("0");
  Serial.println(v, HEX);
}

void setup() {
  Serial.begin(115200);
  delay(500);
  sw.begin();
  delay(50);

  Serial.println("\n\n=== MAX30102 诊断 ===");

  Serial.println("\n[1] 芯片标识");
  dump("PART_ID (0xFF)", 0xFF);
  dump("REV_ID  (0xFE)", 0xFE);

  Serial.println("\n[2] 复位前配置");
  dump("MODE_CONFIG (0x09)", 0x09);
  dump("SPO2_CONFIG (0x0A)", 0x0A);
  dump("LED1_PA     (0x0C)", 0x0C);

  Serial.println("\n[3] 软复位并写入配置");
  wr(0x09, 0x40);
  delay(100);
  for (int i = 0; i < 20; i++) {
    if ((rd(0x09) & 0x40) == 0) break;
    delay(50);
  }
  wr(0x04, 0x00);
  wr(0x05, 0x00);
  wr(0x06, 0x00);
  wr(0x08, 0x5F);
  wr(0x09, 0x03);
  wr(0x0A, 0x27);
  wr(0x0C, 0x3F);
  wr(0x0D, 0x3F);
  delay(200);

  Serial.println("\n[4] 写完回读（应该和写入值一致）");
  dump("FIFO_CONFIG (0x08) 期望 0x5F", 0x08);
  dump("MODE_CONFIG (0x09) 期望 0x03", 0x09);
  dump("SPO2_CONFIG (0x0A) 期望 0x27", 0x0A);
  dump("LED1_PA     (0x0C) 期望 0x3F", 0x0C);
  dump("LED2_PA     (0x0D) 期望 0x3F", 0x0D);

  Serial.println("\n[5] FIFO 指针 1 秒内是否变化");
  uint8_t w1 = rd(0x04), r1 = rd(0x06);
  Serial.print("  t=0    WR="); Serial.print(w1); Serial.print("  RD="); Serial.println(r1);
  delay(1000);
  uint8_t w2 = rd(0x04), r2 = rd(0x06);
  Serial.print("  t=1s   WR="); Serial.print(w2); Serial.print("  RD="); Serial.println(r2);

  if (w1 == w2 && r1 == r2) {
    Serial.println("  >>> 指针没动：芯片没在采样");
  } else {
    Serial.println("  >>> 指针在动：芯片正在采样");
  }

  Serial.println("\n[6] 开始连续读样本，请把手指压在玻璃上\n");
}

void loop() {
  uint8_t wrp = rd(0x04), rdp = rd(0x06);
  int n = (wrp - rdp + 32) % 32;

  for (int i = 0; i < n; i++) {
    sw.beginTransmission(ADDR);
    sw.write(0x07);
    sw.endTransmission(false);
    sw.requestFrom((uint8_t)ADDR, (uint8_t)6);
    if (sw.available() < 6) break;

    uint8_t b[6];
    for (int k = 0; k < 6; k++) b[k] = sw.read();

    uint32_t red = ((uint32_t)(b[0] & 0x03) << 16) | ((uint32_t)b[1] << 8) | b[2];
    uint32_t ir  = ((uint32_t)(b[3] & 0x03) << 16) | ((uint32_t)b[4] << 8) | b[5];

    Serial.print("红=");
    Serial.print(red);
    Serial.print("  红外=");
    Serial.println(ir);
  }

  delay(200);
}
