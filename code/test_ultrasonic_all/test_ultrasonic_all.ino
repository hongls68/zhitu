/*
 * 三路超声波单测 —— 判断是接线问题还是探头坏了
 *
 * 每路都试两种接法（Trig/Echo 正着、反着），
 * 哪一组能读到距离，就说明那一组接对了。
 *
 * 用法：
 *   1. 烧这个程序
 *   2. 串口 115200
 *   3. 手放在探头前 20cm，看哪一行有读数
 */

// 三路的引脚（按新接线）
const int FRONT[2] = {3, 2};    // Trig, Echo
const int LEFT[2]  = {7, 5};
const int RIGHT[2] = {10, 6};

int measure(int trig, int echo) {
  pinMode(trig, OUTPUT);
  pinMode(echo, INPUT);
  digitalWrite(trig, LOW);
  delayMicroseconds(4);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);

  long dur = pulseIn(echo, HIGH, 30000);   // 30ms 超时 ≈ 5 米
  if (dur == 0) return -1;
  int cm = (int)(dur * 0.034 / 2);
  if (cm < 2) return -1;
  return cm;
}

void testOne(const char* name, const int pin[2]) {
  int trig = pin[0], echo = pin[1];

  Serial.print("【");
  Serial.print(name);
  Serial.println("】");

  // 正常接法
  Serial.print("  Trig=D");
  Serial.print(trig);
  Serial.print(" Echo=D");
  Serial.print(echo);
  Serial.print("  → ");
  int cm = measure(trig, echo);
  if (cm < 0) Serial.println("无回波");
  else { Serial.print(cm); Serial.println(" cm  ✓"); }

  delay(120);

  // 反着试
  Serial.print("  Trig=D");
  Serial.print(echo);
  Serial.print(" Echo=D");
  Serial.print(trig);
  Serial.print("  → ");
  cm = measure(echo, trig);
  if (cm < 0) Serial.println("无回波");
  else { Serial.print(cm); Serial.println(" cm  ← 反接才对！"); }

  Serial.println();
}

void setup() {
  Serial.begin(115200);
  delay(800);

  Serial.println();
  Serial.println("========================================");
  Serial.println("  三路超声波单测");
  Serial.println("  手放在探头前 20cm 左右，看哪行有读数");
  Serial.println("========================================");
  Serial.println();
}

void loop() {
  testOne("前方", FRONT);
  testOne("左侧", LEFT);
  testOne("右侧", RIGHT);

  Serial.println("--- 3 秒后再测一轮 ---");
  Serial.println();
  delay(3000);
}
