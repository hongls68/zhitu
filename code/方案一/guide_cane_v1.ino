/*
 * 知途AI引路杖 - 方案一 v1.0
 * 功能: 双超声波测距 + 左右振动马达反馈 + 急停
 * 硬件: Arduino Uno + 2x HC-SR04 + 2x 振动马达
 * 
 * 接线:
 *   前方超声波: Trig=D2, Echo=D3
 *   左侧超声波: Trig=D4, Echo=D7
 *   右侧马达:   D5 (经三极管)
 *   左侧马达:   D6 (经三极管)
 */

// ============ 引脚定义 ============
#define TRIG_FRONT  2
#define ECHO_FRONT  3
#define TRIG_LEFT   4
#define ECHO_LEFT   7
#define MOTOR_RIGHT 5
#define MOTOR_LEFT  6

// ============ 参数配置 ============
#define DIST_EMERGENCY  30    // 急停距离(cm) - 可调
#define DIST_WARNING    80    // 警告距离(cm) - 可调
#define DIST_FAR       150    // 安全距离上限(cm)

#define VIB_STRONG    255    // 强振 PWM
#define VIB_MEDIUM    160    // 中等振动
#define VIB_LIGHT     100    // 轻微振动

#define SAMPLE_INTERVAL  50   // 采样间隔(ms)

// ============ 全局变量 ============
unsigned long lastSampleTime = 0;
int frontDistance = 999;  // 前方距离(cm)
int leftDistance = 999;   // 左侧距离(cm)

void setup() {
  // 超声波引脚
  pinMode(TRIG_FRONT, OUTPUT);
  pinMode(ECHO_FRONT, INPUT);
  pinMode(TRIG_LEFT, OUTPUT);
  pinMode(ECHO_LEFT, INPUT);

  // 马达引脚
  pinMode(MOTOR_RIGHT, OUTPUT);
  pinMode(MOTOR_LEFT, OUTPUT);
  digitalWrite(MOTOR_RIGHT, LOW);
  digitalWrite(MOTOR_LEFT, LOW);

  // 串口调试
  Serial.begin(9600);
  Serial.println(F("=== 知途引路杖 v1.0 启动 ==="));
  
  // 开机自检
  startupTest();
}

void loop() {
  unsigned long currentTime = millis();

  if (currentTime - lastSampleTime >= SAMPLE_INTERVAL) {
    lastSampleTime = currentTime;

    // 1. 读取传感器
    frontDistance = readUltrasonic(TRIG_FRONT, ECHO_FRONT);
    delayMicroseconds(500);  // 避免两个传感器互相干扰
    leftDistance = readUltrasonic(TRIG_LEFT, ECHO_LEFT);

    // 2. 判断并执行振动反馈
    processObstacle(frontDistance, leftDistance);

    // 3. 串口输出调试信息
    printDebug(currentTime);
  }
}

// ============ 超声波测距 ============
int readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  long duration = pulseIn(echoPin, HIGH, 30000);  // 超时30ms
  if (duration == 0) return 999;  // 无回波
  return duration * 0.034 / 2;    // 转换为cm
}

// ============ 障碍物判断与振动控制 ============
void processObstacle(int front, int left) {
  // 先重置
  analogWrite(MOTOR_LEFT, 0);
  analogWrite(MOTOR_RIGHT, 0);

  // 急停（最高优先级）
  if (front < DIST_EMERGENCY) {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    analogWrite(MOTOR_RIGHT, VIB_STRONG);
    return;
  }
  if (left < DIST_EMERGENCY) {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    return;
  }

  // 前方中距离 → 双侧振动
  if (front < DIST_WARNING) {
    int intensity = map(front, DIST_EMERGENCY, DIST_WARNING, VIB_MEDIUM, VIB_LIGHT);
    analogWrite(MOTOR_LEFT, intensity);
    analogWrite(MOTOR_RIGHT, intensity);
    return;
  }

  // 左侧中距离 → 左侧振动
  if (left < DIST_WARNING) {
    int intensity = map(left, DIST_EMERGENCY, DIST_WARNING, VIB_MEDIUM, VIB_LIGHT);
    analogWrite(MOTOR_LEFT, intensity);
    return;
  }

  // 安全距离 → 马达已在上文关闭
}

// ============ 串口调试输出 ============
void printDebug(unsigned long time) {
  Serial.print(F("["));
  Serial.print(time / 1000);
  Serial.print(F("s] 前:"));
  if (frontDistance >= 999) Serial.print(F("---"));
  else Serial.print(frontDistance);
  Serial.print(F("cm 左:"));
  if (leftDistance >= 999) Serial.print(F("---"));
  else Serial.print(leftDistance);
  Serial.print(F("cm 状态:"));
  
  if (frontDistance < DIST_EMERGENCY) Serial.print(F("!!急停!!"));
  else if (frontDistance < DIST_WARNING) Serial.print(F("前方警告"));
  else if (leftDistance < DIST_EMERGENCY) Serial.print(F("!!左急!!"));
  else if (leftDistance < DIST_WARNING) Serial.print(F("左侧警告"));
  else Serial.print(F("安全"));
  Serial.println();
}

// ============ 开机自检 ============
void startupTest() {
  Serial.println(F("开机自检: 马达测试..."));
  
  // 左马达 200ms
  analogWrite(MOTOR_LEFT, VIB_MEDIUM);
  delay(200);
  analogWrite(MOTOR_LEFT, 0);
  delay(100);

  // 右马达 200ms
  analogWrite(MOTOR_RIGHT, VIB_MEDIUM);
  delay(200);
  analogWrite(MOTOR_RIGHT, 0);
  delay(100);

  // LED闪3次 = 就绪
  pinMode(13, OUTPUT);
  for (int i = 0; i < 3; i++) {
    digitalWrite(13, HIGH); delay(150);
    digitalWrite(13, LOW);  delay(150);
  }
  Serial.println(F("自检完成，系统就绪。"));
  delay(500);
}
