/*
 * 光敏电阻+RGB LED联动测试
 * 
 * 接线:
 *   光敏模块: VCC->5V, GND->GND, AO->A0
 *   RGB LED: R->D6, G->D10, B->D11, GND->GND
 * 
 * 逻辑:
 *   遮住光敏模块（天黑）→ LED亮红色（警示）
 *   移开手（天亮）→ LED灭
 */

#define PIN_R 6
#define PIN_G 10
#define PIN_B 11
#define PHOTO_PIN A0
#define DARK_THRESHOLD 700

void setup() {
  Serial.begin(9600);
  pinMode(PIN_R, OUTPUT);
  pinMode(PIN_G, OUTPUT);
  pinMode(PIN_B, OUTPUT);
  
  // 初始全灭
  setColor(0, 0, 0);
  
  Serial.println("=== 光敏+RGB LED联动测试 ===");
  Serial.println("遮住光敏模块 → LED亮红色");
  Serial.println("移开手 → LED灭");
  Serial.println("=============================\n");
}

void loop() {
  int lightLevel = analogRead(PHOTO_PIN);
  
  Serial.print("光线强度: ");
  Serial.print(lightLevel);
  
  if (lightLevel > DARK_THRESHOLD) {
    // 天黑，亮红色（警示）
    setColor(255, 0, 0);
    Serial.println(" → 天黑，LED亮红色");
  } else {
    // 天亮，关闭
    setColor(0, 0, 0);
    Serial.println(" → 天亮，LED灭");
  }
  
  delay(300);
}

void setColor(int r, int g, int b) {
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
}
