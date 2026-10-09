/*
 * 知途AI引路杖 - 完整版 v1.0
 * 
 * 功能:
 *   - 前方避障: 超声波#1 + 双侧马达
 *   - 左侧避障: 超声波#2 + 左侧马达
 *   - 台阶检测: 超声波#3(朝下) + 脉冲振动
 *   - 夜间警示: 光敏电阻 + LED自动亮灯
 * 
 * 引脚分配:
 *   D2, D3  = 前方超声波 (Trig, Echo)
 *   D4, D7  = 左侧超声波 (Trig, Echo)
 *   D8, D9  = 台阶超声波 (Trig, Echo)
 *   D5      = 右侧振动马达
 *   D6      = 左侧振动马达
 *   D10     = LED警示灯
 *   A0      = 光敏电阻
 */

// ============ 引脚定义 ============
#define TRIG_FRONT  2
#define ECHO_FRONT  3
#define TRIG_LEFT   4
#define ECHO_LEFT   7
#define TRIG_DOWN   8
#define ECHO_DOWN   9

#define MOTOR_RIGHT 5
#define MOTOR_LEFT  6

#define LED_PIN     10
#define LIGHT_SENSOR A0

// ============ 参数配置（可根据实际调整）============
#define DIST_EMERGENCY  30    // 急停距离 (厘米)
#define DIST_WARNING    80    // 警告距离 (厘米)
#define DIST_STAIRS     40    // 台阶检测距离 (厘米)

#define VIB_STRONG    255     // 强振 PWM值
#define VIB_MEDIUM    160     // 中等振动
#define VIB_LIGHT     100     // 轻微振动

#define LIGHT_THRESHOLD 300   // 光线阈值 (0-1023，越小越亮)

#define SAMPLE_INTERVAL  50   // 采样间隔 (毫秒)

// ============ 全局变量 ============
unsigned long lastSampleTime = 0;
int frontDistance = 999;
int leftDistance = 999;
int downDistance = 999;
int lightLevel = 0;
bool isNight = false;

// ============ 初始化函数 ============
void setup() {
  // 超声波引脚设置
  pinMode(TRIG_FRONT, OUTPUT);
  pinMode(ECHO_FRONT, INPUT);
  pinMode(TRIG_LEFT, OUTPUT);
  pinMode(ECHO_LEFT, INPUT);
  pinMode(TRIG_DOWN, OUTPUT);
  pinMode(ECHO_DOWN, INPUT);

  // 马达引脚设置
  pinMode(MOTOR_RIGHT, OUTPUT);
  pinMode(MOTOR_LEFT, OUTPUT);
  digitalWrite(MOTOR_RIGHT, LOW);
  digitalWrite(MOTOR_LEFT, LOW);

  // LED引脚设置
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);

  // 串口调试
  Serial.begin(9600);
  Serial.println(F("=== 知途引路杖 完整版 v1.0 启动 ==="));
  
  // 开机自检
  startupTest();
}

// ============ 主循环 ============
void loop() {
  unsigned long currentTime = millis();

  // 定时采样（每50ms一次）
  if (currentTime - lastSampleTime >= SAMPLE_INTERVAL) {
    lastSampleTime = currentTime;

    // 1. 读取所有传感器
    frontDistance = readUltrasonic(TRIG_FRONT, ECHO_FRONT);
    delay(20);  // 避免超声波互相干扰
    leftDistance = readUltrasonic(TRIG_LEFT, ECHO_LEFT);
    delay(20);
    downDistance = readUltrasonic(TRIG_DOWN, ECHO_DOWN);
    
    // 2. 读取光线强度
    lightLevel = analogRead(LIGHT_SENSOR);
    isNight = (lightLevel < LIGHT_THRESHOLD);

    // 3. 控制LED
    controlLED();

    // 4. 判断障碍并控制振动
    processObstacle(frontDistance, leftDistance, downDistance);

    // 5. 串口调试输出
    printDebug(currentTime);
  }
}

// ============ 超声波测距函数 ============
int readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  long duration = pulseIn(echoPin, HIGH, 30000);

  if (duration == 0) {
    return 999;
  }
  int distance = duration * 0.034 / 2;
  return distance;
}

// ============ LED控制函数 ============
void controlLED() {
  if (isNight) {
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(LED_PIN, LOW);
  }
}

// ============ 障碍物判断与振动控制 ============
void processObstacle(int front, int left, int down) {
  analogWrite(MOTOR_LEFT, 0);
  analogWrite(MOTOR_RIGHT, 0);

  // 台阶检测（最高优先级）
  if (down > DIST_STAIRS && down < 999) {
    for (int i = 0; i < 3; i++) {
      analogWrite(MOTOR_LEFT, VIB_STRONG);
      analogWrite(MOTOR_RIGHT, VIB_STRONG);
      delay(100);
      analogWrite(MOTOR_LEFT, 0);
      analogWrite(MOTOR_RIGHT, 0);
      delay(50);
    }
    return;
  }

  // 急停（前方太近）
  if (front < DIST_EMERGENCY) {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    analogWrite(MOTOR_RIGHT, VIB_STRONG);
    return;
  }

  // 急停（左侧太近）
  if (left < DIST_EMERGENCY) {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    return;
  }

  // 前方中距离警告
  if (front < DIST_WARNING) {
    int intensity = map(front, DIST_EMERGENCY, DIST_WARNING, VIB_MEDIUM, VIB_LIGHT);
    analogWrite(MOTOR_LEFT, intensity);
    analogWrite(MOTOR_RIGHT, intensity);
    return;
  }

  // 左侧中距离警告
  if (left < DIST_WARNING) {
    int intensity = map(left, DIST_EMERGENCY, DIST_WARNING, VIB_MEDIUM, VIB_LIGHT);
    analogWrite(MOTOR_LEFT, intensity);
    return;
  }
}

// ============ 串口调试输出 ============
void printDebug(unsigned long time) {
  Serial.print(F("["));
  Serial.print(time / 1000);
  Serial.print(F("s] "));
  
  Serial.print(F("前:"));
  if (frontDistance >= 999) Serial.print(F("---"));
  else Serial.print(frontDistance);
  Serial.print(F("cm "));
  
  Serial.print(F("左:"));
  if (leftDistance >= 999) Serial.print(F("---"));
  else Serial.print(leftDistance);
  Serial.print(F("cm "));
  
  Serial.print(F("下:"));
  if (downDistance >= 999) Serial.print(F("---"));
  else Serial.print(downDistance);
  Serial.print(F("cm "));
  
  Serial.print(F("光:"));
  Serial.print(lightLevel);
  Serial.print(F(" "));
  Serial.print(isNight ? F("夜") : F("昼"));
  Serial.print(F(" "));
  
  Serial.print(F("状态:"));
  if (downDistance > DIST_STAIRS && downDistance < 999) {
    Serial.print(F("!!台阶!!"));
  } else if (frontDistance < DIST_EMERGENCY) {
    Serial.print(F("!!急停!!"));
  } else if (frontDistance < DIST_WARNING) {
    Serial.print(F("前方警告"));
  } else if (leftDistance < DIST_EMERGENCY) {
    Serial.print(F("!!左急!!"));
  } else if (leftDistance < DIST_WARNING) {
    Serial.print(F("左侧警告"));
  } else {
    Serial.print(F("安全"));
  }
  Serial.println();
}

// ============ 开机自检 ============
void startupTest() {
  Serial.println(F("开机自检: 马达+LED测试..."));
  
  analogWrite(MOTOR_LEFT, VIB_MEDIUM);
  delay(200);
  analogWrite(MOTOR_LEFT, 0);
  delay(100);

  analogWrite(MOTOR_RIGHT, VIB_MEDIUM);
  delay(200);
  analogWrite(MOTOR_RIGHT, 0);
  delay(100);

  digitalWrite(LED_PIN, HIGH);
  delay(300);
  digitalWrite(LED_PIN, LOW);
  delay(100);

  pinMode(13, OUTPUT);
  for (int i = 0; i < 3; i++) {
    digitalWrite(13, HIGH);
    delay(150);
    digitalWrite(13, LOW);
    delay(150);
  }
  
  Serial.println(F("自检完成，系统就绪。"));
  delay(500);
}
