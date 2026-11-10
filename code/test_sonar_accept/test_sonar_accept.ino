/*
 * 三路超声波 · 安装前验收（诊断专用）
 *
 * 场景：三颗 HC-SR04 还朝天放在桌上，没装到杖上。
 * 做法：把书/硬纸板/手掌依次放到每颗探头正前方约 20cm，各停 2~3 秒。
 *       只有读到 3~60cm 的近距回波才算这颗通过（朝天打天花板的
 *       300cm+ 远回波、以及无回波都不算），累计 3 次有效即判 PASS。
 *
 * 累计状态存在内存里并循环打印，所以随时打开串口都能看到当前结论。
 * 读取串口时不要拉 DTR（会复位清零）：用 DtrEnable=false。
 *
 * 验完烧回主固件：bash tools/flash.sh uno COM5
 */

#define TRIG_FRONT 3
#define ECHO_FRONT 2
#define TRIG_LEFT  7
#define ECHO_LEFT  5
#define TRIG_RIGHT 10
#define ECHO_RIGHT 6

#define NEAR_MIN   3
#define NEAR_MAX   60
#define NEED_HITS  3
#define PULSE_TIMEOUT 20000UL

struct Ch {
  const char* name;
  int trig, echo;
  int hits;
  int best;
  int last;
};

Ch ch[3] = {
  {"前方", TRIG_FRONT, ECHO_FRONT, 0, 999, -1},
  {"左侧", TRIG_LEFT,  ECHO_LEFT,  0, 999, -1},
  {"右侧", TRIG_RIGHT, ECHO_RIGHT, 0, 999, -1},
};

long measure(int trig, int echo) {
  pinMode(trig, OUTPUT);
  pinMode(echo, INPUT);
  digitalWrite(trig, LOW);
  delayMicroseconds(4);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);
  long dur = pulseIn(echo, HIGH, PULSE_TIMEOUT);
  if (dur == 0) return -1;
  int cm = (int)(dur * 0.034 / 2);
  if (cm < 2) return -1;
  return cm;
}

void setup() {
  Serial.begin(115200);
  delay(600);
  Serial.println(F("=== 三路超声波安装前验收 ==="));
  Serial.println(F("依次把书/挡板放到每颗探头正前方约 20cm，各停 2~3 秒"));
  Serial.println(F("有效判据：3~60cm 的近距回波，每颗累计 3 次即 PASS"));
  Serial.println();
}

void loop() {
  for (int i = 0; i < 3; i++) {
    long cm = measure(ch[i].trig, ch[i].echo);
    ch[i].last = (int)cm;
    if (cm >= NEAR_MIN && cm <= NEAR_MAX) {
      ch[i].hits++;
      if (cm < ch[i].best) ch[i].best = (int)cm;
    }
    delay(60);   // 逐路触发，等回波衰减，避免三路互相串扰
  }

  Serial.print(F("["));
  Serial.print(millis() / 1000);
  Serial.print(F("s] "));

  int passed = 0;
  for (int i = 0; i < 3; i++) {
    Serial.print(ch[i].name);
    Serial.print(F("="));
    if (ch[i].last < 0) Serial.print(F("无回波"));
    else { Serial.print(ch[i].last); Serial.print(F("cm")); }
    Serial.print(F(" "));
    if (ch[i].hits >= NEED_HITS) {
      Serial.print(F("PASS(")); Serial.print(ch[i].hits); Serial.print(F(")"));
      passed++;
    } else {
      Serial.print(F("待遮挡(")); Serial.print(ch[i].hits); Serial.print(F("/"));
      Serial.print(NEED_HITS); Serial.print(F(")"));
    }
    if (i < 2) Serial.print(F("  |  "));
  }
  Serial.println();

  if (passed == 3) {
    Serial.println(F(">>> 结论：三路全部通过，可以安装到杖上"));
  } else if (passed > 0) {
    Serial.print(F(">>> 结论："));
    Serial.print(passed);
    Serial.println(F("/3 通过，继续遮挡其余探头"));
  } else {
    Serial.println(F(">>> 结论：0/3 通过，等待遮挡"));
  }
  Serial.println();
  delay(700);
}
