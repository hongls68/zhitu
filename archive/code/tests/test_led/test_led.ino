/*
 * RGB LED模块测试（4引脚：R、G、B、GND）
 * 
 * 接线:
 *   R   → D6  (PWM)
 *   G   → D10 (PWM)
 *   B   → D11 (PWM)
 *   GND → GND
 * 
 * 逻辑: 共阴极，HIGH=亮, LOW=灭
 * 通过PWM控制亮度，可以混合出各种颜色
 */

#define PIN_R 6
#define PIN_G 10
#define PIN_B 11

void setup() {
  Serial.begin(9600);
  pinMode(PIN_R, OUTPUT);
  pinMode(PIN_G, OUTPUT);
  pinMode(PIN_B, OUTPUT);
  
  // 初始全灭
  digitalWrite(PIN_R, LOW);
  digitalWrite(PIN_G, LOW);
  digitalWrite(PIN_B, LOW);
  
  Serial.println("=== RGB LED 测试 ===");
  Serial.println("会依次显示：红、绿、蓝、黄、紫、青、白");
  Serial.println("====================");
}

void loop() {
  // 红色
  Serial.println("-> 红色");
  setColor(255, 0, 0);
  delay(1500);
  
  // 绿色
  Serial.println("-> 绿色");
  setColor(0, 255, 0);
  delay(1500);
  
  // 蓝色
  Serial.println("-> 蓝色");
  setColor(0, 0, 255);
  delay(1500);
  
  // 黄色 (红+绿)
  Serial.println("-> 黄色");
  setColor(255, 255, 0);
  delay(1500);
  
  // 紫色 (红+蓝)
  Serial.println("-> 紫色");
  setColor(255, 0, 255);
  delay(1500);
  
  // 青色 (绿+蓝)
  Serial.println("-> 青色");
  setColor(0, 255, 255);
  delay(1500);
  
  // 白色 (红+绿+蓝)
  Serial.println("-> 白色");
  setColor(255, 255, 255);
  delay(1500);
  
  // 关闭
  Serial.println("-> 关闭");
  setColor(0, 0, 0);
  delay(1000);
}

// 设置RGB颜色 (0-255)
void setColor(int r, int g, int b) {
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
}
