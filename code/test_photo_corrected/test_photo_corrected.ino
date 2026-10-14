/*
 * 光敏电阻测试（修正版）
 * 
 * 接线:
 *   光敏模块: VCC→5V, GND→GND, AO→A0
 * 
 * 注意：根据实际测试，这个模块的行为是：
 *   光线强 → 数值低
 *   光线暗（遮住）→ 数值高
 * 
 * 所以逻辑要反过来：数值 > 阈值 = 天黑
 */

#define PHOTO_PIN A0
#define DARK_THRESHOLD 700  // 高于这个值 = 天黑

void setup() {
  Serial.begin(9600);
  Serial.println("=== 光敏电阻测试（修正版） ===");
  Serial.println("用手遮住模块 → 数值应该升高");
  Serial.println("让光线照射   → 数值应该降低");
  Serial.println("阈值: " + String(DARK_THRESHOLD));
  Serial.println("==============================");
}

void loop() {
  int lightLevel = analogRead(PHOTO_PIN);
  
  Serial.print("光线数值: ");
  Serial.print(lightLevel);
  
  if (lightLevel > DARK_THRESHOLD) {
    Serial.println("  →  天黑（数值高）");
  } else if (lightLevel > 400) {
    Serial.println("  →  较暗");
  } else if (lightLevel > 200) {
    Serial.println("  →  正常");
  } else {
    Serial.println("  →  很亮（数值低）");
  }
  
  delay(500);
}
