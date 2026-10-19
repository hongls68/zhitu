# 知途AI引路杖 — 项目计划书

> **项目名称**: 知途AI引路杖  
> **团队成员**: 3人（洪丽莎 / 郑浩霖 / 林思好）  
> **项目目标**: 制作一个可演示的智能导盲杖原型机  
> **制定日期**: 2026-09-28  
> **版本**: v1.0

> ⚠️ **版本说明（2026-10-17 追加）**
>
> 本文是 9 月 28 日的**初期计划**，里面的引脚表、硬件清单、代码片段是当时的方案，**部分没有采用**：
>
> | 本文里的方案 | 实际状态 |
> |---|---|
> | D11 接 ESP32 串口、D12 接 DFPlayer | ❌ 未采用，D6/D10/D11 已给 RGB LED，D12 给马达2 |
> | ESP32-S3-EYE 摄像头 | ❌ 改用 ESP32-CAM，且未与主控联调 |
> | 舵机牵引力功能 | ❌ 未做 |
> | DFPlayer 语音播报 | ❌ 硬件已买，代码未写 |
> | D13 蜂鸣器 | ✅ 采用 |
>
> **v7 又改了三处（2026-10-17 晚）**，本文正文尚未同步，请以 `项目功能介绍.md` v2.0 为准：
>
> | 本文里的方案 | v7 实际 |
> |---|---|
> | 超声波 #3 朝下做**台阶检测** | ❌ **取消**，D8/D9 改接**右侧超声波** |
> | 距离阈值 60cm / 30cm | ❌ 改为 **150cm / 80cm / 40cm**（按步速算反应时间） |
> | RGB 灯用**颜色**表示距离（橙/红） | ❌ **取消**。盲人看不见灯。距离改走**振动节奏**（1/3/8 次每秒） |
> | 本文第 4-6 章的完整代码清单 | ⚠️ 是 v1 原型，与 `code/guide_cane_v4` 的 v7 差异很大，**答辩不要引用本文代码** |
>
> **实际引脚以 `项目功能介绍.md` 第四节 / `完整接线图.html` 为准。**

> ⚠️ **v8 又改了三处（2026-10-19）**，本文正文仍未同步：
>
> | 本文里的方案 | v8 实际 |
> |---|---|
> | "哪侧振 = 障碍在哪"（左右位置编码） | ❌ **物理上不成立**。弯钩横段内腔只有 24mm，两马达中心距 11.5mm，小于手掌对振动的空间分辨（20-30mm）。改为**节奏编码**（左哒-哒 / 右哒—— / 前三连击），两马达同步驱动 |
> | 心率监测（MAX30102 峰值检测） | ❌ 改为**握持检测**。只读 IR 直流分量判断手在不在握把上，不输出心率数字。用于摔倒二次确认、防丢、没人握时降频 |
> | 摔倒 3 秒倒计时 | ❌ 改为 **8-12 秒**（手已离开握把 8 秒 / 手还握着 12 秒），且报警阶段也能拍打取消 |
>
> 完整推导见 `产品方案v2.md` 1.2 节；审查结论见 `项目审查报告.md`。
> **实际主程序是 `code/guide_cane_v4/guide_cane_v4.ino`。**
> 保留本文只为记录方案演进，**不要照着本文接线**。

---

## 目录

1. [项目概述](#1-项目概述)
2. [功能清单与优先级](#2-功能清单与优先级)
3. [硬件清单](#3-硬件清单)
4. [系统架构](#4-系统架构)
5. [引脚分配表](#5-引脚分配表)
6. [接线图（详细）](#6-接线图详细)
7. [完整代码](#7-完整代码)
8. [每日执行计划（3天）](#8-每日执行计划3天)
9. [功能测试清单](#9-功能测试清单)
10. [两人分工方案](#10-两人分工方案)
11. [常见问题排查](#11-常见问题排查)
12. [后续升级路线](#12-后续升级路线)
13. [展示与答辩准备](#13-展示与答辩准备)
14. [附录](#14-附录)

---

## 1. 项目概述

### 1.1 项目背景

中国约有1700万视障人士，传统盲杖只能探测地面和近处障碍，无法提前预警前方和侧方的障碍物。智能导盲杖可以通过传感器提前检测障碍，通过振动和灯光反馈帮助用户安全行走。

### 1.2 项目目标

制作一个**最小可行原型机**，实现以下核心功能：

| 功能 | 描述 |
|------|------|
| 前方避障 | 超声波检测前方障碍物，通过振动提醒用户 |
| 左侧避障 | 超声波检测左侧障碍物，左侧振动提醒 |
| 台阶检测 | 朝下的超声波检测台阶/坑洞，特殊振动模式警告 |
| 夜间警示 | 光敏电阻检测光线，天黑自动亮LED灯 |

### 1.3 工作原理

```
前方有障碍 → 超声波检测到 → 距离越近振动越强 → 太近了双侧强振（急停）
左侧有障碍 → 左侧超声波检测到 → 左侧马达振动
前方是台阶 → 朝下超声波检测距离突然变大 → 快速脉冲振动
天黑了 → 光敏电阻检测到 → LED自动亮起让车看到
```

### 1.4 核心设计原则

- **安全第一**: 宁可不振也不能乱振，振动异常时宁可不响
- **最小可行**: 先把核心功能做出来，再逐步增加功能
- **调试优先**: 每个模块单独测试通过后才合并
- **减少焊接**: 全部用杜邦线+面包板，零焊接

---

## 2. 功能清单与优先级

| 优先级 | 功能 | 硬件 | 效果 |
|:---:|------|------|------|
| P0 | 前方避障 | 超声波#1 + 双侧马达 | 前方有障碍→振动提醒 |
| P0 | 左侧避障 | 超声波#2 + 左侧马达 | 左侧有障碍→左侧振动 |
| P1 | 台阶/坑洞检测 | 超声波#3（朝下） | 台阶→快速脉冲振动 |
| P1 | 夜间警示灯 | 光敏电阻 + LED | 天黑自动亮灯 |
| P2 | 语音播报（未来） | DFPlayer + 喇叭 | "开机""前方有障碍" |
| P2 | 摔倒检测（未来） | MPU6050 陀螺仪 | 拐杖倒了自动报警 |
| P2 | 牵引力导向（未来） | SG90 舵机 | 像导盲犬一样拉手柄 |

**本期只做 P0 和 P1，P2 作为后续升级。**

---

## 3. 硬件清单

### 3.1 必备硬件

| 序号 | 名称 | 数量 | 用途 | 参考价格 |
|:---:|------|:---:|------|:---:|
| 1 | Arduino Uno R3（含USB线） | 1 | 主控芯片 | 25-40元 |
| 2 | HC-SR04 超声波模块 | 3 | 前方+左侧+台阶检测 | 5元/个 |
| 3 | 3V 扁平振动马达（硬币型） | 2 | 左右手振动反馈 | 3元/个 |
| 4 | S8050 NPN三极管 | 2 | 驱动马达（引脚电流不够） | 0.5元/个 |
| 5 | 1N4007 二极管 | 2 | 保护三极管（续流） | 0.2元/个 |
| 6 | 1k欧姆电阻 | 2 | 三极管基极限流 | 0.1元/个 |
| 7 | 光敏电阻 | 1 | 检测光线亮度 | 1元 |
| 8 | 10k欧姆电阻 | 1 | 光敏电阻分压电路 | 0.2元 |
| 9 | LED（白色或红色） | 1-2 | 夜间警示灯 | 1元 |
| 10 | 220欧姆电阻 | 1-2 | LED限流保护 | 0.2元 |
| 11 | 面包板（全尺寸） | 1-2 | 免焊接接线平台 | 10元 |
| 12 | 杜邦线（公对母+母对母） | 各1排 | 连接线 | 5元/排 |
| 13 | 电池盒（4节AA） | 1 | 便携供电 | 5-10元 |
| | **总计** | | | **约70-100元** |

### 3.2 可选硬件（后期升级）

| 名称 | 数量 | 价格 | 用途 |
|------|:---:|:---:|------|
| ESP32-S3-EYE | 1 | 自备 | 摄像头AI识别（需焊排针） |
| DFPlayer Mini + 喇叭 + TF卡 | 1套 | 15元 | 语音播报 |
| MPU6050 陀螺仪 | 1 | 8元 | 摔倒检测 |
| SG90 舵机 | 1 | 8元 | 牵引力导向 |
| NEO-6M GPS模块 | 1 | 20元 | 家人定位 |

### 3.3 采购建议

1. **先买必备清单**，一次性买齐，别分批
2. 三极管买 **S8050**（便宜、TO-92封装、面包板友好）
3. 振动马达买 **3V 扁平硬币型**（直径约10mm）
4. 杜邦线买 **20cm 长度**，太长会乱绕
5. 电阻可以多买几种常用值（100/220/1k/2k/10k欧姆）

---

## 4. 系统架构

### 4.1 整体框图

```
                    +---------------------------------+
                    |         Arduino Uno              |
                    |                                  |
  HC-SR04 #1 ------>| D2(Trig) D3(Echo)  | 前方测距  |
  (前方)            |                                  |
                    |                                  |
  HC-SR04 #2 ------>| D4(Trig) D7(Echo)  | 左侧测距  |
  (左侧)            |                                  |
                    |                                  |
  HC-SR04 #3 ------>| D8(Trig) D9(Echo)  | 台阶检测  |
  (朝下)            |                                  |
                    |                                  |
  光敏电阻 -------->| A0                   | 光线检测 |
                    |                                  |
                    | D5 ----> 右侧马达(经三极管)       |
                    | D6 ----> 左侧马达(经三极管)       |
                    | D10 ---> LED警示灯(经220欧)      |
                    |                                  |
                    | 5V/GND -> 所有模块供电            |
                    +---------------------------------+
                                 |
                          USB 或 电池盒供电
```

### 4.2 数据流

```
传感器层                处理层                    执行层
-----------          ----------               ----------
超声波#1(前方) -+
超声波#2(左侧) -+
超声波#3(台阶) -+--> Arduino 读取距离 --> 振动马达(触觉反馈)
光敏电阻(光线) -+    | 判断距离阈值
                     | 选择振动模式
                     | 控制LED
```

---

## 5. 引脚分配表

### 5.1 完整引脚分配

| Arduino引脚 | 方向 | 功能 | 连接目标 |
|:---:|:---:|------|------|
| D2 | 输出 | 前方超声波触发信号 | HC-SR04 #1 Trig |
| D3 | 输入 | 前方超声波回波信号 | HC-SR04 #1 Echo |
| D4 | 输出 | 左侧超声波触发信号 | HC-SR04 #2 Trig |
| D5 | 输出 | 右侧振动马达控制 | 三极管基极（经1k欧） |
| D6 | 输出 | 左侧振动马达控制 | 三极管基极（经1k欧） |
| D7 | 输入 | 左侧超声波回波信号 | HC-SR04 #2 Echo |
| D8 | 输出 | 台阶超声波触发信号 | HC-SR04 #3 Trig |
| D9 | 输入 | 台阶超声波回波信号 | HC-SR04 #3 Echo |
| D10 | 输出 | LED警示灯控制 | LED正极（经220欧） |
| A0 | 输入 | 光敏电阻模拟信号 | 光敏电阻分压点 |
| 5V | 电源 | 所有模块VCC | 超声波VCC + 马达电源 |
| GND | 接地 | 所有模块GND | 所有GND连在一起 |

### 5.2 剩余可用引脚（后续升级用）

| 引脚 | 用途预留 |
|------|---------|
| D0, D1 | USB串口（调试用，勿占用） |
| D11 | 舵机信号线（牵引力功能） |
| D12 | 语音模块RX（DFPlayer） |
| D13 | 板载LED（调试指示灯） |
| A1-A5 | 其他传感器扩展 |

---

## 6. 接线图（详细）

### 6.1 前方超声波模块（HC-SR04 #1）

```
HC-SR04 #1           Arduino Uno
----------          -----------
VCC  -------------> 5V
GND  -------------> GND
Trig -------------> D2
Echo -------------> D3

安装位置: 杖的前端，朝正前方
检测范围: 正前方 2cm - 400cm
```

### 6.2 左侧超声波模块（HC-SR04 #2）

```
HC-SR04 #2           Arduino Uno
----------          -----------
VCC  -------------> 5V
GND  -------------> GND
Trig -------------> D4
Echo -------------> D7

安装位置: 杖的侧面，朝左前方（约45度角）
检测范围: 左侧 2cm - 400cm
```

### 6.3 台阶超声波模块（HC-SR04 #3）

```
HC-SR04 #3           Arduino Uno
----------          -----------
VCC  -------------> 5V
GND  -------------> GND
Trig -------------> D8
Echo -------------> D9

安装位置: 杖的前端，朝下倾斜 30-45 度
检测原理: 正常地面距离较近（如20cm）
          如果前面是台阶，距离突然变大（如>40cm）
          -> 说明前方是空的，有危险！
```

### 6.4 右侧振动马达（经三极管驱动）

```
        Arduino 5V
            |
            |
      +-----+-----+
      |  振动马达   |
      |  (右侧)    |
      +-----+-----+
            |
    +-------+-------+
    |   1N4007      |  <- 二极管，银色环朝 5V 侧
    |   (续流保护)   |     防止马达断电时反向电压烧坏三极管
    +-------+-------+
            |
    S8050 三极管 C极 (集电极)
            |
    S8050 三极管 B极 (基极) <-- 1k欧电阻 <-- Arduino D5
            |
    S8050 三极管 E极 (发射极)
            |
        Arduino GND

注意: S8050 引脚识别（扁平面朝你，字朝你）:
   从左到右 = E(发射极), B(基极), C(集电极)
```

### 6.5 左侧振动马达（经三极管驱动）

```
接线方式与右侧完全相同，只是信号线不同：

Arduino 5V  ------> 马达红线(+)
马达黑线(-) ------> 三极管 C极
三极管 B极  -- 1k欧 --> Arduino D6   <- 注意这里是 D6
三极管 E极  ------> Arduino GND

1N4007 二极管并联在马达两端（银色环朝5V侧）
```

### 6.6 LED 警示灯

```
Arduino D10 -- 220欧电阻 --> LED 长脚(+)
LED 短脚(-) --------------> Arduino GND

安装位置: 杖的上部，朝外
作用: 天黑时自动亮起，让汽车/行人看到盲人
```

### 6.7 光敏电阻（光线检测）

```
Arduino 5V  ------> 光敏电阻一端
                      |
                  光敏电阻
                      |
                      +------> Arduino A0  <- 这个点就是分压点
                      |
                     10k欧电阻
                      |
Arduino GND  <--------+

原理: 这是一个分压电路
  光线亮 -> 光敏电阻阻值小 -> A0 读数大（接近1023）
  光线暗 -> 光敏电阻阻值大 -> A0 读数小（接近0）

安装位置: 杖的上部，朝向天空
```

### 6.8 接线检查清单

全部接完后，逐项打勾确认：

```
[ ] 前方超声波: VCC->5V, GND->GND, Trig->D2, Echo->D3
[ ] 左侧超声波: VCC->5V, GND->GND, Trig->D4, Echo->D7
[ ] 台阶超声波: VCC->5V, GND->GND, Trig->D8, Echo->D9
[ ] 右侧马达: 5V->马达+, 马达-->C, B->1k欧->D5, E->GND, 二极管已并联
[ ] 左侧马达: 5V->马达+, 马达-->C, B->1k欧->D6, E->GND, 二极管已并联
[ ] LED: D10->220欧->LED长脚(+), LED短脚(-)->GND
[ ] 光敏电阻: 5V->光敏->分压点->A0, 分压点->10k欧->GND
[ ] 所有 GND 已连在一起
[ ] 没有裸露的线头互相碰触
[ ] USB 线已连接电脑（用于调试）
```


---

## 7. 完整代码

### 7.1 主程序: guide_cane_full.ino

```cpp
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
/*
 * 发送超声波脉冲并计算回波时间，转换为厘米
 * 返回值: 距离(厘米)，失败返回999
 */
int readUltrasonic(int trigPin, int echoPin) {
  // 确保Trig为低电平
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);

  // 发送10微秒高电平脉冲
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  // 测量Echo高电平持续时间（微秒），超时30ms
  long duration = pulseIn(echoPin, HIGH, 30000);

  // 转换为厘米（声速340m/s，来回除以2）
  if (duration == 0) {
    return 999;  // 超时，未检测到回波
  }
  int distance = duration * 0.034 / 2;
  return distance;
}

// ============ LED控制函数 ============
void controlLED() {
  if (isNight) {
    digitalWrite(LED_PIN, HIGH);  // 天黑开灯
  } else {
    digitalWrite(LED_PIN, LOW);   // 天亮关灯
  }
}

// ============ 障碍物判断与振动控制 ============
/*
 * 优先级从高到低:
 *   1. 台阶检测（最危险）
 *   2. 急停（前方或左侧太近）
 *   3. 前方中距离警告
 *   4. 左侧中距离警告
 *   5. 安全距离（不振动）
 */
void processObstacle(int front, int left, int down) {
  // 先重置所有马达
  analogWrite(MOTOR_LEFT, 0);
  analogWrite(MOTOR_RIGHT, 0);

  // ---- 台阶检测（最高优先级）----
  // 朝下超声波检测到距离突然变大 = 前面是台阶或坑洞
  if (down > DIST_STAIRS && down < 999) {
    // 特殊振动模式：快速脉冲3次
    for (int i = 0; i < 3; i++) {
      analogWrite(MOTOR_LEFT, VIB_STRONG);
      analogWrite(MOTOR_RIGHT, VIB_STRONG);
      delay(100);
      analogWrite(MOTOR_LEFT, 0);
      analogWrite(MOTOR_RIGHT, 0);
      delay(50);
    }
    return;  // 台阶时不看其他方向
  }

  // ---- 急停（前方太近）----
  if (front < DIST_EMERGENCY) {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    analogWrite(MOTOR_RIGHT, VIB_STRONG);
    return;
  }

  // ---- 急停（左侧太近）----
  if (left < DIST_EMERGENCY) {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    return;
  }

  // ---- 前方中距离警告 ----
  if (front < DIST_WARNING) {
    // 距离越近振动越强
    int intensity = map(front, DIST_EMERGENCY, DIST_WARNING, VIB_MEDIUM, VIB_LIGHT);
    analogWrite(MOTOR_LEFT, intensity);
    analogWrite(MOTOR_RIGHT, intensity);
    return;
  }

  // ---- 左侧中距离警告 ----
  if (left < DIST_WARNING) {
    int intensity = map(left, DIST_EMERGENCY, DIST_WARNING, VIB_MEDIUM, VIB_LIGHT);
    analogWrite(MOTOR_LEFT, intensity);
    return;
  }

  // ---- 安全距离 ----
  // 马达已在上文关闭，不需要额外操作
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
  
  // 测试左马达
  analogWrite(MOTOR_LEFT, VIB_MEDIUM);
  delay(200);
  analogWrite(MOTOR_LEFT, 0);
  delay(100);

  // 测试右马达
  analogWrite(MOTOR_RIGHT, VIB_MEDIUM);
  delay(200);
  analogWrite(MOTOR_RIGHT, 0);
  delay(100);

  // 测试LED
  digitalWrite(LED_PIN, HIGH);
  delay(300);
  digitalWrite(LED_PIN, LOW);
  delay(100);

  // LED闪3次表示就绪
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
```

### 7.2 超声波单独测试代码: test_ultrasonic.ino

```cpp
/*
 * 超声波传感器单独测试
 * 接线: HC-SR04 VCC->5V, GND->GND, Trig->D2, Echo->D3
 * 
 * 用于 Day 1 验证超声波模块是否正常工作
 */
#define TRIG_PIN 2
#define ECHO_PIN 3

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  Serial.println("超声波测试开始...");
  Serial.println("把手放在传感器前面，观察距离变化");
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration = pulseIn(ECHO_PIN, HIGH, 30000);
  
  if (duration == 0) {
    Serial.println("距离: 超时(无回波) - 可能距离太远或没对准");
  } else {
    int distance = duration * 0.034 / 2;
    Serial.print("距离: ");
    Serial.print(distance);
    Serial.print(" cm  (原始值: ");
    Serial.print(duration);
    Serial.println(" us)");
  }
  
  delay(200);
}
```

### 7.3 马达单独测试代码: test_motor.ino

```cpp
/*
 * 振动马达单独测试
 * 接线: 5V->马达+, 马达-->三极管C, 三极管B->1k欧->D5, 三极管E->GND
 * 
 * 用于 Day 1 验证马达和三极管电路是否正常
 * 改 MOTOR_PIN 为 6 可以测试左侧马达
 */
#define MOTOR_PIN 5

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
```


---

## 8. 每日执行计划（3天）

### Day 1: 环境搭建 + 单模块测试

**目标**: Arduino IDE 能用，超声波能测距，马达能振动

#### 上午: 环境搭建（1小时）

1. **下载安装 Arduino IDE**
   - 官网: https://www.arduino.cc/en/software
   - 选择 Windows 版本，下载安装

2. **连接 Arduino Uno**
   - USB 线连接 Arduino 和电脑
   - 打开 Arduino IDE
   - 工具 -> 开发板 -> 选 "Arduino Uno"
   - 工具 -> 端口 -> 选对应的 COM 口（如 COM3）

3. **上传第一个程序**
   - 文件 -> 示例 -> 01.Basics -> Blink
   - 点击上传按钮（->）
   - 观察 Arduino 板上 D13 LED 是否闪烁
   - 验收: LED 闪烁正常

#### 下午: 超声波测试（1小时）

1. **接线**
   ```
   HC-SR04 -> Arduino
   VCC -> 5V
   GND -> GND
   Trig -> D2
   Echo -> D3
   ```

2. **上传测试代码**
   - 打开 test_ultrasonic.ino
   - 上传到 Arduino

3. **测试**
   - 打开串口监视器（Ctrl+Shift+M）
   - 波特率选 9600
   - 用手掌在传感器前晃动
   - 观察距离数字变化

4. **校准**
   - 用尺子量 10cm、30cm、50cm
   - 看串口读数是否接近
   - 验收: 距离读数准确（误差 <5cm）

#### 晚上: 马达测试（1小时）

1. **接线**
   ```
   Arduino 5V -> 马达红线(+)
   马达黑线(-) -> 三极管 C
   三极管 B -> 1k欧电阻 -> Arduino D5
   三极管 E -> Arduino GND
   二极管并联在马达两端（银色环朝5V）
   ```

2. **上传测试代码**
   - 打开 test_motor.ino
   - 上传到 Arduino

3. **测试**
   - 感受不同强度的振动
   - 确认 PWM 能控制振动强弱
   - 验收: 马达能振动，且能感受到强度变化

**Day 1 完成标准**:
- [ ] Arduino IDE 安装成功
- [ ] Blink 程序上传成功
- [ ] 超声波能测距
- [ ] 马达能振动

---

### Day 2: 完整接线 + 上传主程序

**目标**: 所有模块接好，主程序上传成功

#### 上午: 完整接线（2小时）

1. **按照第6节接线图，接好所有模块**
   - 3个超声波模块
   - 2个振动马达（带三极管电路）
   - 1个LED
   - 1个光敏电阻

2. **逐项检查接线**
   - 对照 6.8 节接线检查清单
   - 每项打勾确认

3. **检查短路**
   - 确认没有裸露线头互相碰触
   - 确认所有 GND 已连在一起

4. **上电测试**
   - USB 连接 Arduino
   - 观察有没有冒烟、异味
   - 验收: 上电正常，没有异常

#### 下午: 上传主程序（1小时）

1. **上传 guide_cane_full.ino**
   - 打开完整代码
   - 上传到 Arduino

2. **观察开机自检**
   - 左右马达各振动一下
   - LED 亮一下
   - 板载 LED 闪3次

3. **查看串口输出**
   - 打开串口监视器（9600）
   - 应该看到类似输出:
     ```
     === 知途引路杖 完整版 v1.0 启动 ===
     开机自检: 马达+LED测试...
     自检完成，系统就绪。
     [0s] 前:---cm 左:---cm 下:---cm 光:512 昼 状态:安全
     [1s] 前:150cm 左:120cm 下:20cm 光:520 昼 状态:安全
     ```

4. **测试每个传感器**
   - 用手遮挡前方超声波 -> 看"前"数值变化
   - 用手遮挡左侧超声波 -> 看"左"数值变化
   - 用手遮挡台阶超声波 -> 看"下"数值变化
   - 用手遮挡光敏电阻 -> 看"光"数值变化
   - 验收: 所有传感器数据正常显示

**Day 2 完成标准**:
- [ ] 所有模块接线完成
- [ ] 主程序上传成功
- [ ] 开机自检通过
- [ ] 所有传感器数据正常

---

### Day 3: 功能测试 + 调参 + 演示

**目标**: 所有功能正常工作，可以演示

#### 上午: 功能测试（2小时）

**按照第9节功能测试清单，逐项测试**

1. **安全距离测试**
   - 手离传感器 >80cm
   - 预期: 不振动，串口显示"安全"

2. **前方警告测试**
   - 手放在前方 40-70cm
   - 预期: 双侧轻微振动，串口显示"前方警告"

3. **前方急停测试**
   - 手放在前方 <30cm
   - 预期: 双侧强振，串口显示"!!急停!!"

4. **左侧警告测试**
   - 左侧传感器 40-70cm 有物体
   - 预期: 左侧轻微振动，串口显示"左侧警告"

5. **左侧急停测试**
   - 左侧传感器 <30cm
   - 预期: 左侧强振，串口显示"!!左急!!"

6. **台阶检测测试**
   - 超声波朝下，前方是台阶或悬空
   - 预期: 快速脉冲振动3次，串口显示"!!台阶!!"

7. **夜间模式测试**
   - 用手遮住光敏电阻
   - 预期: LED亮起，串口显示"夜"
   - 移开手: LED熄灭，串口显示"昼"

**记录测试结果**:
- [ ] 安全距离测试通过
- [ ] 前方警告测试通过
- [ ] 前方急停测试通过
- [ ] 左侧警告测试通过
- [ ] 左侧急停测试通过
- [ ] 台阶检测测试通过
- [ ] 夜间模式测试通过

#### 下午: 参数调优（1小时）

**根据实际情况调整代码中的参数**:

1. **急停距离 DIST_EMERGENCY**
   - 默认: 30cm
   - 如果太远就急停 -> 降低到 25cm
   - 如果太近才急停 -> 提高到 35cm

2. **警告距离 DIST_WARNING**
   - 默认: 80cm
   - 根据实际感受调整

3. **台阶检测距离 DIST_STAIRS**
   - 默认: 40cm
   - 测试朝下超声波在正常地面和台阶前的读数
   - 调整到合适的阈值

4. **光线阈值 LIGHT_THRESHOLD**
   - 默认: 300
   - 用手遮住光敏电阻看 A0 读数
   - 调整到合适的值

5. **振动强度**
   - VIB_STRONG: 255（最大）
   - VIB_MEDIUM: 160
   - VIB_LIGHT: 100
   - 根据实际感受调整

**修改参数后重新上传测试**

#### 晚上: 模拟行走测试 + 录制演示视频（1小时）

1. **走廊设置障碍物**
   - 用椅子、纸箱设置障碍
   - 在某个位置设置"台阶"（可以用箱子模拟）

2. **蒙眼行走测试**
   - 一人蒙眼，手持杖行走
   - 另一人观察并记录:
     - 是否能避开障碍物
     - 振动提示是否清晰
     - 台阶检测是否有效

3. **录制演示视频（30秒）**
   - 展示: 检测到障碍 -> 振动提醒 -> 用户避开
   - 展示: 台阶检测 -> 特殊振动
   - 展示: 夜间LED亮灯

4. **整理代码注释**
   - 在代码开头加上团队名和项目名
   - 确保关键参数有注释说明

**Day 3 完成标准**:
- [ ] 全部7项功能测试通过
- [ ] 参数调优完成
- [ ] 蒙眼行走测试通过（避开80%障碍）
- [ ] 演示视频录制完成

---

## 9. 功能测试清单

### 9.1 基础功能测试

| 序号 | 测试场景 | 操作 | 预期结果 | 通过 |
|:---:|------|------|---------|:---:|
| 1 | 安全距离 | 手离传感器 >80cm | 不振动，LED看光线 | [ ] |
| 2 | 前方警告 | 手在前方 40-70cm | 双侧轻微振动 | [ ] |
| 3 | 前方急停 | 手在前方 <30cm | 双侧强振 | [ ] |
| 4 | 左侧警告 | 左侧传感器 40-70cm | 左侧轻微振动 | [ ] |
| 5 | 左侧急停 | 左侧传感器 <30cm | 左侧强振 | [ ] |
| 6 | 台阶检测 | 超声波朝下，前方是台阶 | 快速脉冲振动3次 | [ ] |
| 7 | 夜间模式 | 用手遮住光敏电阻 | LED亮起 | [ ] |
| 8 | 白天模式 | 光敏电阻正常光照 | LED熄灭 | [ ] |

### 9.2 综合场景测试

| 序号 | 测试场景 | 操作 | 预期结果 | 通过 |
|:---:|------|------|---------|:---:|
| 9 | 同时检测 | 前方和左侧都有障碍 | 前方急停优先 | [ ] |
| 10 | 快速接近 | 手快速靠近前方传感器 | 及时响应振动 | [ ] |
| 11 | 快速移开 | 手快速移开 | 振动及时停止 | [ ] |
| 12 | 长时间运行 | 运行30分钟 | 系统稳定不崩溃 | [ ] |

### 9.3 实际场景测试

| 序号 | 测试场景 | 操作 | 预期结果 | 通过 |
|:---:|------|------|---------|:---:|
| 13 | 走廊行走 | 蒙眼在走廊行走 | 能避开墙壁和障碍 | [ ] |
| 14 | 门口通过 | 蒙眼通过门口 | 能检测到门框并避开 | [ ] |
| 15 | 楼梯检测 | 走到楼梯口 | 能检测到台阶并警告 | [ ] |
| 16 | 夜间行走 | 在暗处行走 | LED自动亮起 | [ ] |

---

## 10. 两人分工方案

### 10.1 角色分配

| 成员 | 角色 | 主要职责 |
|------|------|---------|
| 成员A | 硬件工程师 | 接线、组装、测试操作 |
| 成员B | 软件工程师 | 写代码、调试、参数调优 |

### 10.2 每日分工

#### Day 1

| 时间 | 成员A | 成员B |
|------|------|------|
| 上午 | 准备材料、整理工作区 | 安装 Arduino IDE、上传 Blink |
| 下午 | 接超声波模块 | 写测距代码、上传测试 |
| 晚上 | 接马达驱动电路 | 写马达测试代码、上传测试 |

#### Day 2

| 时间 | 成员A | 成员B |
|------|------|------|
| 上午 | 完成所有接线、检查短路 | 审查代码、准备主程序 |
| 下午 | 协助上电测试 | 上传主程序、查看串口输出 |

#### Day 3

| 时间 | 成员A | 成员B |
|------|------|------|
| 上午 | 功能测试操作（遮挡传感器） | 串口监控、记录数据、调试问题 |
| 下午 | 模拟行走测试（蒙眼者） | 参数调优、代码优化 |
| 晚上 | 录制演示视频 | 整理代码注释、写文档 |

### 10.3 沟通规则

1. **每天结束时**: 5分钟站会，同步进度和问题
2. **遇到问题**: 卡住超过30分钟就求助，别自己死磕
3. **代码管理**: 用 GitHub 或 Gitee 仓库，每次改动都提交
4. **文档记录**: 记录每天做了什么、遇到什么问题、怎么解决


---

## 11. 常见问题排查

### Q1: 超声波读数一直是 0 或 999

**可能原因**:
- Trig 和 Echo 接反了
- Echo 线没接好
- 传感器坏了

**解决方法**:
1. 确认 Trig 和 Echo 没接反
2. 换一根杜邦线试试
3. 换一个超声波模块试试
4. 检查 `pulseIn()` 超时参数是否太小

---

### Q2: 振动马达不转

**可能原因**:
- 三极管 E/B/C 引脚接错
- 电阻没连上
- 马达坏了

**解决方法**:
1. 确认三极管引脚: S8050 扁平面朝你，从左到右 = E, B, C
2. 用万用表量三极管 B 极是否有电压（D5/D6 为 HIGH 时应有 3-5V）
3. 直接用 5V 和 GND 碰马达，确认马达本身是好的
4. 换一个三极管试试

---

### Q3: 三个超声波互相干扰

**可能原因**:
- 多个超声波同时发射，回波互相干扰

**解决方法**:
1. 代码中已有 `delay(20)` 分隔每次读取
2. 如果还有问题，把 delay 增加到 50ms
3. 确保三个超声波朝向不同方向

---

### Q4: LED 一直亮或一直不亮

**可能原因**:
- 光敏电阻接线错误
- 光线阈值设置不对

**解决方法**:
1. 检查光敏电阻分压电路接线
2. 串口查看 A0 读数，用手遮住看数值变化
3. 调整 `LIGHT_THRESHOLD` 参数

---

### Q5: 台阶检测不灵敏

**可能原因**:
- 超声波朝下的角度不对
- 阈值设置不合理

**解决方法**:
1. 调整超声波朝下的角度（30-45度最佳）
2. 测试正常地面时"下"的读数（应该较小，如20cm）
3. 测试台阶前时"下"的读数（应该较大，如>40cm）
4. 调整 `DIST_STAIRS` 阈值

---

### Q6: 振动一直振，停不下来

**可能原因**:
- 传感器读数异常，导致一直触发

**解决方法**:
1. 看串口输出，确认距离读数是否正常
2. 如果距离一直是 0 或很小 -> 传感器可能坏了或接线有问题
3. 检查传感器接线，必要时更换传感器

---

### Q7: 上传程序失败

**可能原因**:
- COM 口选错
- 驱动没装好
- USB 线有问题

**解决方法**:
1. 检查工具 -> 端口，选择正确的 COM 口
2. 设备管理器中查看 Arduino 是否识别
3. 换一根 USB 线试试
4. 重新安装 Arduino 驱动

---

## 12. 后续升级路线

### 12.1 升级优先级

| 优先级 | 功能 | 需要硬件 | 难度 | 预计时间 |
|:---:|------|---------|:---:|:---:|
| 1 | 语音播报 | DFPlayer Mini + 喇叭 | 中 | 1天 |
| 2 | 摔倒检测 | MPU6050 陀螺仪 | 中 | 1天 |
| 3 | 牵引力导向 | SG90 舵机 | 中 | 1天 |
| 4 | GPS定位 | NEO-6M GPS模块 | 中 | 1天 |
| 5 | 摄像头AI识别 | ESP32-S3-EYE（需焊排针） | 高 | 3天 |

### 12.2 升级说明

#### 语音播报（DFPlayer Mini）

**效果**: "开机，知途引路杖已就绪"、"前方有障碍物"、"紧急停止"

**需要**:
- DFPlayer Mini 模块 x 1
- 小喇叭（8欧 0.5W）x 1
- TF卡（存储语音文件）x 1
- 杜邦线 4根

**接线**:
```
DFPlayer VCC -> 5V
DFPlayer GND -> GND
DFPlayer RX  -> Arduino D12
TF卡插进 DFPlayer
喇叭接 DFPlayer 的 SPK_1 和 SPK_2
```

---

#### 摔倒检测（MPU6050）

**效果**: 拐杖倒了 -> 自动报警（可配合语音或短信）

**需要**:
- MPU6050 陀螺仪模块 x 1
- 杜邦线 4根

**接线**:
```
MPU6050 VCC -> 5V
MPU6050 GND -> GND
MPU6050 SDA -> Arduino A4
MPU6050 SCL -> Arduino A5
```

---

#### 牵引力导向（SG90 舵机）

**效果**: 像导盲犬一样，手柄会"拉"你往正确方向走

**需要**:
- SG90 舵机 x 1
- 橡皮筋或弹簧 x 1
- 杜邦线 3根

**接线**:
```
舵机红线(VCC) -> 5V
舵机棕线(GND) -> GND
舵机橙线(信号) -> Arduino D11
```

**安装**:
- 舵机固定在杖上
- 舵机转臂连接橡皮筋
- 橡皮筋另一端连接握把内壁
- 舵机转动时拉动橡皮筋，产生牵引力

---

#### 摄像头AI识别（ESP32-S3-EYE）

**效果**: 识别前方是人、墙、车等具体物体

**需要**:
- ESP32-S3-EYE x 1（需焊排针）
- 或买预焊排针的 ESP32-CAM x 1（25-40元）

**接线**:
```
ESP32 TX -> Arduino D10（需要电平转换）
ESP32 RX -> Arduino D11（需要电平转换）
ESP32 GND -> Arduino GND
```

**注意**: ESP32 是 3.3V 逻辑，Arduino 是 5V，需要电平转换或分压电阻

---

## 13. 展示与答辩准备

### 13.1 演示视频（30秒）

**拍摄内容**:
1. 展示杖的整体外观（5秒）
2. 蒙眼行走避障演示（15秒）
3. 台阶检测演示（5秒）
4. 夜间LED亮灯（5秒）

**拍摄建议**:
- 用手机横屏拍摄
- 一人操作，一人拍摄
- 确保光线充足
- 视频清晰稳定

---

### 13.2 项目文档

**必须准备**:
1. 项目计划书（本文档）
2. 完整代码（带注释）
3. 接线图
4. 测试报告（功能测试清单）
5. 演示视频

**可选准备**:
1. PPT 演示文稿
2. 项目海报
3. 实物展示（把杖带来）

---

### 13.3 答辩要点

**项目亮点**:
1. 多功能集成: 避障 + 台阶检测 + 夜间警示
2. 零焊接设计: 全部杜邦线，易于复制和维护
3. 成本低廉: 总成本 <100元
4. 可扩展性强: 预留引脚，可升级语音、GPS、AI识别

**技术难点**:
1. 多个超声波互不干扰的时序控制
2. 台阶检测算法（朝下超声波的距离突变检测）
3. 振动强度与距离的动态映射

**未来规划**:
1. 加入语音播报功能
2. 加入摔倒检测和自动报警
3. 加入摄像头AI识别
4. 优化机械结构，提高便携性

---

## 14. 附录

### 14.1 参考项目

| 项目 | 链接 | 特点 |
|------|------|------|
| smartwalkingcane | https://github.com/manishmeganathan/smartwalkingcane | Arduino + 超声波 + 振动马达 |
| Smart-Cane | https://github.com/sadri-dridi/Smart-Cane-for-the-visually-impaired | 3个超声波 + 振动 |
| SCAN-Smart-Cane | https://github.com/Vionahk/SCAN-Smart-Cane-for-Assistance-Navigation | 超声波 + 触觉反馈 |
| Shepherd | https://github.com/tonywangs/shepherd | ESP32 + 电动导向（斯坦福） |

### 14.2 学习资源

| 资源 | 链接 | 内容 |
|------|------|------|
| Arduino 官方教程 | https://www.arduino.cc/en/Guide/HomePage | Arduino 基础入门 |
| HC-SR04 使用教程 | https://howtomechatronics.com/tutorials/arduino/ultrasonic-sensor-hc-sr04/ | 超声波传感器详细教程 |
| 三极管驱动马达 | https://www.circuitbasics.com/transistors/ | 三极管基础知识 |
| Arduino PWM 控制 | https://www.arduino.cc/en/Tutorial/PWM | PWM 脉宽调制教程 |

### 14.3 常用工具

| 工具 | 用途 | 推荐 |
|------|------|:---:|
| 万用表 | 测量电压、电阻、通断 | 强烈建议 |
| 剥线钳 | 剥线、剪线 | 可选 |
| 热熔胶枪 | 固定元件到杖上 | 可选 |
| 扎带 | 固定线束 | 推荐 |

### 14.4 版本历史

| 版本 | 日期 | 变更内容 |
|------|------|---------|
| v1.0 | 2026-09-28 | 初始版本，包含核心功能 |

---

## 项目完成检查清单

### 硬件完成度

- [ ] 所有模块接线完成
- [ ] 接线检查清单全部打勾
- [ ] 上电测试正常（无冒烟、异味）

### 软件完成度

- [ ] 主程序上传成功
- [ ] 开机自检通过
- [ ] 串口调试输出正常

### 功能完成度

- [ ] 前方避障功能正常
- [ ] 左侧避障功能正常
- [ ] 台阶检测功能正常
- [ ] 夜间LED功能正常

### 测试完成度

- [ ] 基础功能测试全部通过（8项）
- [ ] 综合场景测试全部通过（4项）
- [ ] 实际场景测试全部通过（4项）

### 文档完成度

- [ ] 项目计划书完成
- [ ] 代码注释完整
- [ ] 演示视频录制完成

### 演示准备度

- [ ] 蒙眼行走测试通过（避开80%障碍）
- [ ] 可以流畅演示所有功能
- [ ] 可以回答常见问题

---

**恭喜！当你完成以上所有检查项，你的知途AI引路杖原型机就大功告成了！**

> 记住：先做出来能用的，再逐步升级。完美是迭代出来的，不是一次做出来的。

---


---

## 15. 摄像头 AI 升级（Edge Impulse 教程）

> 本章节用于项目基础版完成后，升级到真正的 AI 识别版本。

### 15.1 为什么需要摄像头 AI

| 对比 | 只有超声波 | + 摄像头 AI |
|------|-----------|------------|
| 知道前面有东西 | ✅ | ✅ |
| 知道距离多远 | ✅ | ✅ |
| 知道是"人"还是"墙"还是"台阶" | ❌ | ✅ |
| 答辩技术含量 | 一般 | **高** |
| 比赛拿奖概率 | 低 | **高** |

### 15.2 硬件准备

**买一块预焊好排针的 ESP32-CAM**（淘宝 ¥25-40）

搜索关键词：`ESP32-CAM 焊好排针 OV2640`

```
ESP32-CAM 模块
┌──────────────────────┐
│    📷 OV2640 摄像头   │
│                      │
│  GPIO2  ●           │
│  GPIO4  ●           │
│  GPIO12 ●           │
│  GPIO13 ●           │  ← 这些引脚都焊好了
│  GPIO14 ●           │     杜邦线直接插
│  GPIO15 ●           │
│  TX     ●           │
│  RX     ●           │
│  5V     ●           │
│  GND    ●           │
└──────────────────────┘
```

### 15.3 两种 AI 方案对比

| | 方案 A：亮度分析 | 方案 B：Edge Impulse 训练 |
|---|---|---|
| 难度 | ⭐ | ⭐⭐⭐ |
| 时间 | 1天 | 2-3天 |
| 是不是真 AI | 不算 | **是真正的神经网络** |
| 能识别什么 | 只能判断"有东西" | 能识别"人""墙""空""台阶" |
| 答辩话术 | "图像亮度分析算法" | "**轻量级卷积神经网络 CNN**" |
| 推荐 | 时间紧用这个 | **强烈推荐** |

---

### 15.4 方案 A：亮度分析（简单快速）

#### 原理

```
摄像头拍一张灰度照片 (160x120 像素)
    ↓
把画面分成 左、中、右 三个区域
    ↓
计算每个区域的平均亮度 (0-255)
    ↓
如果某个区域亮度 < 60 (暗) → 那个方向有障碍物
    ↓
发一个字母给 Arduino → 控制马达振动
```

#### ESP32-CAM ↔ Arduino 接线

```
ESP32-CAM              Arduino Uno
──────────            ───────────
TX        ─────────→  D10 (SoftwareSerial RX)
RX        ←─────────  D11 (SoftwareSerial TX)
GND       ─────────→  GND   ← 必须共地！

ESP32-CAM 的 5V 由 USB 充电宝单独供电
只需要共 GND，不要共 5V！
```

⚠️ **电压注意**：Arduino 的 TX 是 5V，ESP32 的 RX 是 3.3V。建议加电阻分压：
```
Arduino D11 ── 2kΩ ──┬──→ ESP32 RX
                     │
                    3.3kΩ
                     │
                    GND
```
如果没有电阻，原型阶段直连也能凑合。

#### ESP32-CAM 端代码：esp32cam_brightness.ino

```cpp
/*
 * ESP32-CAM 亮度分析障碍物检测
 * 
 * 功能: 拍灰度照片 → 分析左中右亮度 → 发指令给 Arduino
 * 
 * 接线:
 *   ESP32 TX → Arduino D10
 *   ESP32 RX ← Arduino D11 (建议加分压电阻)
 *   ESP32 GND → Arduino GND
 * 
 * 指令协议:
 *   'S' = 急停 (三区域全暗)
 *   'W' = 前方警告 (中间暗)
 *   'L' = 左侧障碍
 *   'R' = 右侧障碍
 *   'C' = 安全 (Clear)
 */

#include "esp_camera.h"

// ============ ESP32-CAM 引脚定义 ============
// 这是最常见的 ESP32-CAM 引脚配置
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27

#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

// ============ 串口通信 ============
// 使用 UART1 (GPIO 13 TX, GPIO 14 RX)
// 注意：ESP32-CAM 的 GPIO 1/3 是 USB 调试口，我们用其他引脚连 Arduino
#define ARDUINO_TX_PIN  13   // ESP32 TX → Arduino RX (D10)
#define ARDUINO_RX_PIN  14   // ESP32 RX ← Arduino TX (D11)

HardwareSerial ArduinoSerial(1);  // 使用 UART1

// ============ 检测参数 ============
#define DARK_THRESHOLD    60   // 亮度阈值
#define CHANGE_THRESHOLD  30   // 亮度突变阈值
#define DETECT_INTERVAL   200  // 每200ms检测一次

// ============ 指令 ============
#define CMD_CLEAR     'C'
#define CMD_WARN_F    'W'
#define CMD_WARN_L    'L'
#define CMD_WARN_R    'R'
#define CMD_EMERGENCY 'S'

// ============ 全局变量 ============
unsigned long lastDetectTime = 0;
uint8_t prevAvgBrightness = 128;

struct ObstacleResult {
  uint8_t leftBrightness;
  uint8_t centerBrightness;
  uint8_t rightBrightness;
  bool leftObstacle;
  bool centerObstacle;
  bool rightObstacle;
};

void setup() {
  Serial.begin(115200);  // USB 调试
  ArduinoSerial.begin(9600, SERIAL_8N1, ARDUINO_RX_PIN, ARDUINO_TX_PIN);
  
  Serial.println("ESP32-CAM 初始化中...");

  // 摄像头配置
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_GRAYSCALE;  // 灰度图
  config.frame_size = FRAMESIZE_QQVGA;         // 160x120
  config.jpeg_quality = 12;
  config.fb_count = 1;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  config.grab_mode = CAMERA_GRAB_LATEST;

  if (esp_camera_init(&config) != ESP_OK) {
    Serial.println("摄像头初始化失败!");
    while (true) delay(1000);
  }
  
  Serial.println("摄像头就绪!");
}

void loop() {
  unsigned long now = millis();
  
  if (now - lastDetectTime >= DETECT_INTERVAL) {
    lastDetectTime = now;

    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) return;

    ObstacleResult r = analyzeFrame(fb->buf, fb->len);
    char cmd = resultToCommand(r);
    ArduinoSerial.write(cmd);

    Serial.printf("左:%d 中:%d 右:%d → %c\n",
      r.leftBrightness, r.centerBrightness, r.rightBrightness, cmd);

    esp_camera_fb_return(fb);
  }
}

ObstacleResult analyzeFrame(uint8_t *buf, size_t len) {
  ObstacleResult r = {0};
  int w = 160, h = 120, tw = w / 3;
  long lS=0, cS=0, rS=0;
  int lC=0, cC=0, rC=0;

  // 只分析下半部分（地面区域）
  for (int y = h/3; y < h; y++) {
    for (int x = 0; x < w; x++) {
      int idx = y * w + x;
      if (idx >= (int)len) continue;
      uint8_t p = buf[idx];
      if (x < tw) { lS += p; lC++; }
      else if (x < tw*2) { cS += p; cC++; }
      else { rS += p; rC++; }
    }
  }

  r.leftBrightness = lC > 0 ? lS/lC : 128;
  r.centerBrightness = cC > 0 ? cS/cC : 128;
  r.rightBrightness = rC > 0 ? rS/rC : 128;

  r.leftObstacle = r.leftBrightness < DARK_THRESHOLD;
  r.centerObstacle = r.centerBrightness < DARK_THRESHOLD;
  r.rightObstacle = r.rightBrightness < DARK_THRESHOLD;

  // 亮度突变检测
  uint8_t avg = (r.leftBrightness + r.centerBrightness + r.rightBrightness) / 3;
  if (prevAvgBrightness > avg && (prevAvgBrightness - avg) > CHANGE_THRESHOLD) {
    r.centerObstacle = true;
  }
  prevAvgBrightness = avg;

  return r;
}

char resultToCommand(ObstacleResult r) {
  if (r.centerObstacle && r.leftObstacle && r.rightObstacle) return CMD_EMERGENCY;
  if (r.centerObstacle) return CMD_WARN_F;
  if (r.leftObstacle && r.rightObstacle) return CMD_WARN_F;
  if (r.leftObstacle) return CMD_WARN_L;
  if (r.rightObstacle) return CMD_WARN_R;
  return CMD_CLEAR;
}
```

#### Arduino 端代码更新：guide_cane_with_cam.ino

在原有代码基础上增加串口接收 ESP32-CAM 指令：

```cpp
#include <SoftwareSerial.h>

// ============ 引脚定义(同之前) ============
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

// ESP32-CAM 通信
#define ESP_RX 10  // Arduino RX ← ESP32 TX (GPIO13)
#define ESP_TX 11  // Arduino TX → ESP32 RX (GPIO14)
SoftwareSerial espSerial(ESP_RX, ESP_TX);

// ============ 参数 ============
#define DIST_EMERGENCY 30
#define DIST_WARNING   80
#define DIST_STAIRS    40
#define VIB_STRONG  255
#define VIB_MEDIUM  160
#define VIB_LIGHT   100
#define LIGHT_THRESHOLD 300
#define SAMPLE_INTERVAL 50
#define ESP_TIMEOUT 1000

unsigned long lastSampleTime = 0;
int frontDistance = 999, leftDistance = 999, downDistance = 999;
int lightLevel = 0;
bool isNight = false;
char espCommand = 'C';
unsigned long lastEspCommandTime = 0;

void setup() {
  pinMode(TRIG_FRONT, OUTPUT); pinMode(ECHO_FRONT, INPUT);
  pinMode(TRIG_LEFT, OUTPUT);  pinMode(ECHO_LEFT, INPUT);
  pinMode(TRIG_DOWN, OUTPUT);  pinMode(ECHO_DOWN, INPUT);
  pinMode(MOTOR_RIGHT, OUTPUT); pinMode(MOTOR_LEFT, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(MOTOR_RIGHT, LOW); digitalWrite(MOTOR_LEFT, LOW);
  digitalWrite(LED_PIN, LOW);
  
  Serial.begin(9600);
  espSerial.begin(9600);
  Serial.println(F("=== 知途引路杖 AI版 启动 ==="));
  startupTest();
}

void loop() {
  unsigned long now = millis();
  
  // 读取 ESP32-CAM 指令
  while (espSerial.available()) {
    char cmd = espSerial.read();
    if (cmd=='S'||cmd=='W'||cmd=='L'||cmd=='R'||cmd=='C') {
      espCommand = cmd;
      lastEspCommandTime = now;
    }
  }
  
  if (now - lastSampleTime >= SAMPLE_INTERVAL) {
    lastSampleTime = now;
    
    frontDistance = readUltrasonic(TRIG_FRONT, ECHO_FRONT);
    delay(20);
    leftDistance = readUltrasonic(TRIG_LEFT, ECHO_LEFT);
    delay(20);
    downDistance = readUltrasonic(TRIG_DOWN, ECHO_DOWN);
    
    lightLevel = analogRead(LIGHT_SENSOR);
    isNight = (lightLevel < LIGHT_THRESHOLD);
    if (isNight) digitalWrite(LED_PIN, HIGH);
    else digitalWrite(LED_PIN, LOW);
    
    processCombined(now);
    printDebug(now);
  }
}

// ============ 综合判断 ============
void processCombined(unsigned long now) {
  analogWrite(MOTOR_LEFT, 0);
  analogWrite(MOTOR_RIGHT, 0);
  
  // 台阶（最高优先级）
  if (downDistance > DIST_STAIRS && downDistance < 999) {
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
  
  // 超声波急停
  if (frontDistance < DIST_EMERGENCY) {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    analogWrite(MOTOR_RIGHT, VIB_STRONG);
    return;
  }
  if (leftDistance < DIST_EMERGENCY) {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    return;
  }
  
  // ESP32-CAM 急停
  bool espActive = (now - lastEspCommandTime < ESP_TIMEOUT);
  if (espActive && espCommand == 'S') {
    analogWrite(MOTOR_LEFT, VIB_STRONG);
    analogWrite(MOTOR_RIGHT, VIB_STRONG);
    return;
  }
  
  // 超声波中距离
  if (frontDistance < DIST_WARNING) {
    int i = map(frontDistance, DIST_EMERGENCY, DIST_WARNING, VIB_MEDIUM, VIB_LIGHT);
    analogWrite(MOTOR_LEFT, i);
    analogWrite(MOTOR_RIGHT, i);
    return;
  }
  if (leftDistance < DIST_WARNING) {
    int i = map(leftDistance, DIST_EMERGENCY, DIST_WARNING, VIB_MEDIUM, VIB_LIGHT);
    analogWrite(MOTOR_LEFT, i);
    return;
  }
  
  // ESP32-CAM 警告
  if (espActive) {
    switch (espCommand) {
      case 'W': analogWrite(MOTOR_LEFT, VIB_MEDIUM); analogWrite(MOTOR_RIGHT, VIB_MEDIUM); break;
      case 'L': analogWrite(MOTOR_LEFT, VIB_MEDIUM); break;
      case 'R': analogWrite(MOTOR_RIGHT, VIB_MEDIUM); break;
    }
  }
}

int readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long duration = pulseIn(echoPin, HIGH, 30000);
  if (duration == 0) return 999;
  return duration * 0.034 / 2;
}

void printDebug(unsigned long time) {
  Serial.print(time/1000); Serial.print(F("s 前:"));
  Serial.print(frontDistance>=999?"---":String(frontDistance).c_str());
  Serial.print(F(" 左:"));
  Serial.print(leftDistance>=999?"---":String(leftDistance).c_str());
  Serial.print(F(" 下:"));
  Serial.print(downDistance>=999?"---":String(downDistance).c_str());
  Serial.print(F(" 光:")); Serial.print(lightLevel);
  Serial.print(F(" ESP:")); Serial.print(espCommand); Serial.println();
}

void startupTest() {
  analogWrite(MOTOR_LEFT, VIB_MEDIUM); delay(200);
  analogWrite(MOTOR_LEFT, 0); delay(100);
  analogWrite(MOTOR_RIGHT, VIB_MEDIUM); delay(200);
  analogWrite(MOTOR_RIGHT, 0); delay(100);
  digitalWrite(LED_PIN, HIGH); delay(300); digitalWrite(LED_PIN, LOW);
  pinMode(13, OUTPUT);
  for(int i=0;i<3;i++){digitalWrite(13,HIGH);delay(150);digitalWrite(13,LOW);delay(150);}
  Serial.println(F("自检完成。"));
  delay(500);
}
```

---

### 15.5 方案 B：Edge Impulse 训练 AI 模型（强烈推荐）

#### 什么是 Edge Impulse？

**Edge Impulse** 是一个免费的网站，专门帮你训练小型 AI 模型并部署到 ESP32 上。

- 网址：https://edgeimpulse.com
- 免费账户完全够用
- 不需要懂深度学习
- 训练好的模型可以导出为 Arduino 库

#### 能识别什么？

我们训练一个**4分类模型**：

| 类别 | 含义 | 例子 |
|------|------|------|
| `empty` | 安全，前方无障碍 | 空旷的走廊 |
| `wall` | 墙壁/大障碍物 | 墙、柜子、大箱子 |
| `person` | 人 | 站着或坐着的人 |
| `stairs` | 台阶 | 楼梯、台阶边缘 |

#### 完整流程（7步）

```
第1步: 注册 Edge Impulse 账号 (10分钟)
第2步: 创建项目 (5分钟)
第3步: 用 ESP32-CAM 采集照片 (1-2小时)
第4步: 标注照片 (1-2小时)
第5步: 训练模型 (10分钟，自动)
第6步: 测试模型 (30分钟)
第7步: 部署到 ESP32-CAM (30分钟)

总计: 半天时间
```

#### 第1步：注册账号

1. 打开 https://edgeimpulse.com
2. 点 "Sign Up" → 用邮箱注册
3. 选择 "Hobbyist" 免费计划

#### 第2步：创建项目

1. 登录后点 "Create new project"
2. 项目名: `zhitu-cane-vision` (知途手杖视觉)
3. 项目类型: Image classification (图像分类)
4. 点 "Create project"

#### 第3步：用 ESP32-CAM 采集照片

需要把 ESP32-CAM 变成一个"网络摄像头"，让 Edge Impulse 自动采集。

**代码：esp32cam_data_collection.ino**

```cpp
/*
 * ESP32-CAM 数据采集程序
 * 用于 Edge Impulse 训练数据采集
 * 
 * 功能: ESP32-CAM 变成 WiFi 摄像头，Edge Impulse 网站自动拍照采集
 * 
 * 使用方法:
 *   1. 修改 WiFi 名称和密码
 *   2. 上传到 ESP32-CAM
 *   3. 打开串口监视器(115200)看 IP 地址
 *   4. 在 Edge Impulse 网站填入 IP 地址开始采集
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include "esp_camera.h"

// ============ 修改这里 ============
const char* ssid = "你的WiFi名称";     // ← 改成你的WiFi
const char* password = "你的WiFi密码"; // ← 改成你的密码
// =================================

// ESP32-CAM 引脚
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

#include <WebServer.h>
#include <WiFiClient.h>

WebServer server(80);

// 处理 Edge Impulse 数据请求
void handleData() {
  camera_fb_t *fb = esp_camera_fb_get();
  if (!fb) {
    server.send(500, "text/plain", "Camera capture failed");
    return;
  }
  
  WiFiClient client = server.client();
  client.write(fb->buf, fb->len);
  esp_camera_fb_return(fb);
}

void setup() {
  Serial.begin(115200);
  Serial.println("连接 WiFi...");
  
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  
  Serial.println();
  Serial.print("WiFi 连接成功! IP 地址: ");
  Serial.println(WiFi.localIP());
  Serial.println("把这个 IP 填到 Edge Impulse 网站里");
  
  // 初始化摄像头
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_QVGA;
  config.jpeg_quality = 12;
  config.fb_count = 1;
  
  if (esp_camera_init(&config) != ESP_OK) {
    Serial.println("摄像头初始化失败!");
    while (true) delay(1000);
  }
  
  server.on("/", HTTP_GET, []() {
    server.send(200, "text/plain", "ESP32-CAM Data Collection");
  });
  server.on("/data", HTTP_GET, handleData);
  server.begin();
  Serial.println("HTTP 服务器已启动");
}

void loop() {
  server.handleClient();
}
```

**采集数据步骤**:

1. 修改代码里的 WiFi 名称和密码
2. 上传到 ESP32-CAM
3. 打开串口监视器(115200)，看到类似输出:
   ```
   WiFi 连接成功! IP 地址: 192.168.1.105
   ```
4. 在 Edge Impulse 网站:
   - 左侧菜单 → "Data Acquisition"
   - 点 "Connect new device"
   - 选 "ESP32" 或手动输入 `http://192.168.1.105/data`
5. 开始采集:
   - 类别选 `empty`，对着空旷走廊拍 50 张
   - 类别选 `wall`，对着墙壁拍 50 张
   - 类别选 `person`，对着人拍 50 张
   - 类别选 `stairs`，对着台阶拍 50 张
6. **总共需要约 200 张照片**（每类 50 张以上）

#### 第4步：Edge Impulse 自动处理

图像分类项目**不需要手动标注**，采集时选对类别就行。

#### 第5步：设计并训练模型

1. 左侧菜单 → "Impulse Design"
2. 添加处理块: "Image" → "Image (RGB)" 或 "Image (Grayscale)"
3. 添加学习块: "Classification (Keras)"
4. 点 "Save Impulse Design"
5. 左侧菜单 → "Image data" → 点 "Generate features"
6. 左侧菜单 → "Train classifier"
7. 训练参数（默认即可）:
   - Training cycles: 30
   - Learning rate: 0.0005
   - Network architecture: MobileNetV2 96x96
8. 点 "Start training"
9. 等 5-10 分钟

**训练完成会显示准确率**，目标是 > 85%。

#### 第6步：测试模型

1. 左侧菜单 → "Model testing"
2. 点 "Classify all"
3. 看准确率是否 > 80%
4. 如果太低，回到第3步多拍一些照片

#### 第7步：部署到 ESP32-CAM

1. 左侧菜单 → "Deployment"
2. 选 "Arduino library"
3. 勾选 "Quantized (Int8)" 让模型更小更快
4. 点 "Build" → 下载 `.zip` 文件
5. 打开 Arduino IDE:
   - 草图 → 加载库 → 从ZIP加载 → 选下载的 zip
6. 打开示例: 文件 → 示例 → [你的项目名] → esp32 → esp32_camera
7. 修改摄像头引脚定义（和上面的代码一样）
8. 上传到 ESP32-CAM
9. 打开串口监视器看识别结果

#### 部署后的效果

```
串口输出示例:
  [1s] empty: 95%, wall: 3%, person: 1%, stairs: 1%  → 指令: C (安全)
  [2s] empty: 5%, wall: 92%, person: 2%, stairs: 1%  → 指令: W (前方警告)
  [3s] empty: 8%, wall: 10%, person: 80%, stairs: 2% → 指令: W (前方有人)
  [4s] empty: 3%, wall: 5%, person: 2%, stairs: 90%  → 指令: S (台阶!急停)
```

---

### 15.6 更新后的执行计划

```
第1-3天：基础版 (Arduino + 超声波 + 马达 + LED)
第4天：  买 ESP32-CAM (预焊排针版 ¥25-40)
第5-6天：方案 A (亮度分析 + 摄像头接入 Arduino)
第7-8天：Edge Impulse 数据采集 + 训练模型
第9天：  部署模型到 ESP32-CAM + 全系统联调
第10天： 测试 + 调参 + 录制演示视频

总计: 10 天 (比纯基础版多 7 天，但项目质量翻几倍)
```

---

### 15.7 答辩话术

当评委问你"AI 在哪里"时：

> "我们使用 **Edge Impulse 平台**训练了一个**轻量级卷积神经网络 (CNN)**，采用 **MobileNetV2 架构**，经过量化优化部署在 ESP32-CAM 上。模型可以实时识别 4 类场景：空旷区域、墙壁、行人、台阶，推理延迟约 200ms。这是真正的 **TinyML (微型机器学习)** 应用，区别于传统的简单阈值判断。"

这段话里有 4 个高级词汇：卷积神经网络、MobileNetV2、量化优化、TinyML。评委听到会觉得你们很专业。

---

### 15.8 摄像头部分的测试清单

| 序号 | 测试场景 | 预期结果 | 通过 |
|:---:|------|---------|:---:|
| 1 | ESP32-CAM 串口连接 Arduino | Arduino 能收到字母指令 | [ ] |
| 2 | 空旷走廊 | ESP32 发送 'C'，马达不振 | [ ] |
| 3 | 前方有墙壁 | ESP32 发送 'W'，双侧振动 | [ ] |
| 4 | 左侧有人走过 | ESP32 发送 'L'，左侧振动 | [ ] |
| 5 | 右侧有障碍 | ESP32 发送 'R'，右侧振动 | [ ] |
| 6 | 三方向都有障碍 | ESP32 发送 'S'，双侧强振 | [ ] |
| 7 | 超声波 + 摄像头同时工作 | 两个传感器互不冲突 | [ ] |
| 8 | Edge Impulse 模型识别准确率 | > 80% | [ ] |

*文档结束*
