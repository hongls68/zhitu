/*
 * HW-489 RGB LED模块测试
 * 
 * 重要：HW-489是共阳极RGB模块
 * 共阳极 = 低电平点亮，高电平熄灭
 * 
 * 接线:
 *   VCC → 5V
 *   GND → GND
 *   R   → D9  (红色通道，PWM)
 *   G   → D10 (绿色通道，PWM)  
 *   B   → D11 (蓝色通道，PWM)
 * 
 * 如果只用单色，只接一个信号脚即可
 */

#define PIN_R 9
#define PIN_G 10
#define PIN_B 11

void setup() {
  Serial.begin(9600);
  pinMode(PIN_R, OUTPUT);
  pinMode(PIN_G, OUTPUT);
  pinMode(PIN_B, OUTPUT);
  
  // 共阳极：HIGH = 关闭
  digitalWrite(PIN_R, HIGH);
  digitalWrite(PIN_G, HIGH);
  digitalWrite(PIN_B, HIGH);
  
  Serial.println("=== HW-489 RGB LED 测试 ===");
  Serial.println("共阳极模块：LOW=亮, HIGH=灭");
  Serial.println("===========================");
}

void loop() {
  // 测试1：纯红色
  Serial.println("-> 红色 (R=0, G=255, B=255)");
  setColor(0, 255, 255);  // 红色亮
  delay(1500);
  
  // 测试2：纯绿色
  Serial.println("-> 绿色 (R=255, G=0, B=255)");
  setColor(255, 0, 255);  // 绿色亮
  delay(1500);
  
  // 测试3：纯蓝色
  Serial.println("-> 蓝色 (R=255, G=255, B=0)");
  setColor(255, 255, 0);  // 蓝色亮
  delay(1500);
  
  // 测试4：黄色 (红+绿)
  Serial.println("-> 黄色 (R=0, G=0, B=255)");
  setColor(0, 0, 255);
  delay(1500);
  
  // 测试5：关闭
  Serial.println("-> 关闭 (R=255, G=255, B=255)");
  setColor(255, 255, 255);
  delay(1000);
}

// 设置RGB颜色（共阳极，0=最亮，255=灭）
void setColor(int r, int g, int b) {
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
}
