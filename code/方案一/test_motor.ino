/*
 * 振动马达单独测试
 * 接线: 5V→马达+, 马达-→三极管C, 三极管B→1kΩ→D5, 三极管E→GND
 */
#define MOTOR_PIN 5  // 改成6可以测试左侧马达

void setup() {
  Serial.begin(9600);
  pinMode(MOTOR_PIN, OUTPUT);
  Serial.println("马达测试开始...");
  Serial.println("注意感受不同强度的振动差异");
}

void loop() {
  // 测试1: 开关控制
  Serial.println("--- 全速开 ---");
  analogWrite(MOTOR_PIN, 255);
  delay(1000);
  
  Serial.println("--- 关 ---");
  analogWrite(MOTOR_PIN, 0);
  delay(1000);

  // 测试2: 不同强度梯度
  int speeds[] = {60, 80, 100, 120, 160, 200, 255};
  for (int i = 0; i < 7; i++) {
    Serial.print("速度: ");
    Serial.println(speeds[i]);
    analogWrite(MOTOR_PIN, speeds[i]);
    delay(800);
  }
  
  analogWrite(MOTOR_PIN, 0);
  Serial.println("--- 休息2秒 ---");
  delay(2000);
}
