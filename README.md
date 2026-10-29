<div align="center">

# 知途 <sub>·</sub> AI 引路杖

**路，在手上。**

给视障者的智能盲杖 —— 用**振动节奏**告诉使用者：障碍在哪，还有几秒撞上。

<img src="https://img.shields.io/badge/状态-原型可运行-2C7452?style=flat-square" />
<img src="https://img.shields.io/badge/Arduino-Uno-00979D?style=flat-square&logo=arduino&logoColor=white" />
<img src="https://img.shields.io/badge/ESP32--CAM-上传桥-E7352C?style=flat-square&logo=espressif&logoColor=white" />
<img src="https://img.shields.io/badge/FastAPI-服务器-009688?style=flat-square&logo=fastapi&logoColor=white" />
<img src="https://img.shields.io/badge/YOLOv8n-视觉识别-111F68?style=flat-square" />
<img src="https://img.shields.io/badge/成本-340元-D97A2B?style=flat-square" />
<img src="https://img.shields.io/badge/许可-课程作品-6E6E6E?style=flat-square" />

</div>

<br>

<table>
<tr>
<td align="center" width="25%">

<b>🎯 3 路超声波</b>

前 / 左 / 右

40ms 轮询一路

</td>
<td align="center" width="25%">

<b>⏱ TTC 预测</b>

算「还有几秒撞上」

不是「还剩几米」

</td>
<td align="center" width="25%">

<b>📳 触觉编码</b>

左「哒哒」右「哒——」

节奏说方向，快慢说紧急

</td>
<td align="center" width="25%">

<b>🔌 断网可用</b>

安全判断 100% 本地

不依赖 WiFi

</td>
</tr>
</table>

<br>

---

## 这是什么

一根 850–1150 mm 的盲杖。三路超声波探障，握把里两个振动马达。

障碍信息**全部走触觉** —— 因为使用者看不见灯，嘈杂街上也听不清语音。

摔倒自动报警，8–12 秒内拍打拐杖 3 下可取消。

**不是概念稿，是能跑的原型。** 硬件已逐项标定，固件可编译可烧录，服务器已部署，三端网页可用。

---

## 四个关键设计

### 1. 安全判断不依赖网络

避障、摔倒检测、握持感知、夜间警示，全部在 Arduino Uno 上跑。断网、没手机、服务器挂了，它还是一根能用的盲杖。

联网只做两件锦上添花的事：认出前面是人还是车，让家人知道你在哪。

**为什么**：地铁、电梯、山区、地下通道 —— 云端方案在这些场景会失效。涉及人身安全的功能不能有单点依赖。

### 2. 按 TTC 分档，不按距离

```
TTC（剩余碰撞时间）= 当前距离 ÷ 接近速度
```

| TTC | 距离 | 档位 | 组间间隔 |
|---|---|---|---:|
| > 1.5 s | 80–150 cm | 慢 | 1200 ms |
| 0.8–1.5 s | 40–80 cm | 中 | 600 ms |
| < 0.8 s | < 40 cm | 急 | 250 ms + 蜂鸣 |

**两套取更急的**：站着不动、前面立着杆子，接近速度是 0，TTC 无穷大 —— 必须靠距离兜底。

**为什么**：140 cm 处快速冲来的人，比 60 cm 处静止的墙更危险。

### 3. 振动管障碍，声音管认人

| 通道 | 传什么 |
|---|---|
| **振动**（触觉） | 超声波避障，节奏编码 |
| **蜂鸣**（听觉） | AI 识别结果，简短提示 |

避障正在报警时，识别结果缓存 3 秒，等避障解除再补。

**为什么**：触觉和听觉是两条独立通路。同一条通路塞两种信息，等于两种都没有。

### 4. 不用「左马达振左边」

握把内腔只有 24 mm，两个马达垂直排布时中心距 **11.5 mm**，而手掌对振动的空间分辨是 **20–30 mm**。

**11.5 < 20** —— 物理上分不出哪一侧。

所以改用**节奏编码**：左「哒-哒」、右「哒——」、前「哒哒哒」。用时间维度代替空间维度。

---

## 触觉语言

**方位 → 节奏形状**

| 障碍位置 | 节奏 | 手上感觉 |
|---|---|---|
| 左侧 | 通 90 / 断 90 / 通 90 ms | 哒-哒 |
| 右侧 | 通 260 ms | 哒—— |
| 正前方 | 通断交替 70 ms × 5 | 哒哒哒 |

**紧急度 → 组间间隔**

| 档位 | 静默 | 一秒几组 |
|---|---|---:|
| 慢 | 1200 ms | 约 1 组 |
| 中 | 600 ms | 约 1.5 组 |
| 急 | 250 ms | 约 3 组 + 蜂鸣 |

---

## 快速开始

### 1. 烧 Uno

```bash
arduino-cli compile --fqbn arduino:avr:uno code/guide_cane_v9
arduino-cli upload  -p COM5 --fqbn arduino:avr:uno code/guide_cane_v9
```

串口 **115200**，每 200 ms 输出一帧：

```
F=120,L=88,RT=400,RN=1,AX=0.03,AY=0.97,AZ=-1.02,P=4.1,R=-2.3,LUX=520
```

`400` = 无回波，`RN=1` = 右路已启用。

### 2. 烧 ESP32-CAM（上传到服务器）

`code/zhitu_uploader/zhitu_uploader.ino`，改三行：

```c
const char* WIFI_SSID  = "你的WiFi";
const char* WIFI_PASS  = "你的密码";
const char* SERVER_URL = "https://你的地址/telemetry";
```

板上的 `0` 接 `GND` 进烧录模式，USB-TTL 交叉接 TX/RX，烧完拔掉按 RST。

### 3. 接线（3 根 + 分压）

```
Uno D11 ──[330]──[330]──┬──[1k]── GND
                        └──────→ ESP32 的 13 号脚

ESP32 的 14 号脚 ──────────→ Uno A3

GND 全部连一起
```

**分压中间点先量：2.8–3.3V 才接。** 超过 3.5V 会烧 ESP32。

### 4. 起服务器

```bash
cd server && pip install -r requirements.txt
python main.py
```

### 5. 打开网页

```
http://你的地址:8001/web/          首页（三端入口）
http://你的地址:8001/web/live.html 现场演示大屏
http://你的地址:8001/web/login.html 登录（验证码固定 0000）
```

---

## 硬件

| 部件 | 型号 | 数量 | 单价 |
|---|---|---:|---:|
| 主控 | Arduino Uno R3 | 1 | 25 元 |
| 超声波 | HC-SR04 | 3 | 8 元 |
| 六轴 | MPU6050（国产 0x70 兼容片） | 1 | 12 元 |
| 光电 | MAX30102（改作握持检测） | 1 | 12 元 |
| 振动马达 | 硬币式 ERM | 2 | 31 元 |
| RGB LED | 4 脚共阳 | 1 | 3 元 |
| 蜂鸣器 | 有源 | 1 | 2 元 |
| 光敏 | GL5528 | 1 | 1 元 |
| 电池盒 | 18650 × 2 | 1 | 68 元 |
| 杖身 | PVC 管 + 弯头 | 1 | 15 元 |
| 摄像头 | ESP32-CAM | 1 | 69 元 |

**物料成本约 340 元。**

### 引脚表

| 引脚 | 接什么 | 备注 |
|---|---|---|
| D2 / D3 | 前方超声波 Trig / Echo | |
| D4 / D7 | 左侧超声波 Trig / Echo | |
| D8 / D9 | 右侧超声波 Trig / Echo | |
| D5 | 振动马达 A | |
| D12 | 振动马达 B | 与 A 同步 |
| D6 / D10 | RGB LED R / G | **R 低电平亮、G 高电平亮**（这块模块极性相反） |
| D11 | 软串口 TX | 蓝色通道让给软串口 |
| D13 | 蜂鸣器 | 也是板载 LED |
| A0 | 光敏电阻 | 分压中点 |
| A1 / A2 | MAX30102 SDA / SCL | 软件 I2C |
| A4 / A5 | MPU6050 SDA / SCL | 硬件 I2C |
| A3 | 软串口 RX | 接 ESP32 GPIO14 |

---

## 实测数据

| 项 | 实测 | 阈值 | 余量 |
|---|---|---|---|
| 三路超声波 | 手遮响应 3–11 cm | — | 全通 |
| 光敏 | 亮 690 / 暗 100 | **400** | 居中 |
| 握持（IR） | 空载 720 / 有手 87k+ | **20000** | 10 倍 |
| 摔倒冲击 | 抖动峰值 1.81 g | **2.5 g** | 38% |

**注意**：光敏阈值因板而异 —— 组员的板子测出 92–151，这块测出 620–705，差 6 倍（分压电阻不同）。**换板必须重测，不能照抄。**

---

## 当前状态

### 已完成

- **硬件标定**：三路超声波全通、光敏 400、握持 20000、摔倒 1.81g
- **固件 v9**：三路避障 + TTC 分档 + 节奏编码 + 摔倒检测 + 握持检测 + 夜间警示
- **服务器**：FastAPI + SQLite（每 10 秒存一条历史）+ YOLOv8n 推理
- **三端网页**：使用者 / 家属 / 管理后台 + 登录 + 实时大屏
- **内网穿透**：Cloudflare Tunnel，任何 WiFi 都能演示

### 未完成（答辩时照实说）

| 项 | 状态 |
|---|---|
| 摔倒触发实测 | 阈值定了，但没真摔过 |
| 节奏可辨识度 | 需 5 人 × 30 组，目标正确率 90% |
| 模块装配 | 还在面包板上，没装进管子 |
| 防水 / 续航 | 未验证 |
| 真人测试 | 仅蒙眼同学测试，样本不足 |

---

## 目录结构

```
知途/
├── code/
│   ├── guide_cane_v9/      ← 主固件，烧这个
│   ├── zhitu_uploader/     ← ESP32 上传到服务器（演示用）
│   ├── zhitu_bridge_ws/    ← ESP32 热点桥（局域网备用）
│   ├── cam_uploader/       ← 摄像头拍照识别
│   └── guide_cane_s3/      ← ESP32-S3 版
├── web/                    三端网页 + PWA + APK
├── server/                 FastAPI + SQLite + YOLOv8n
├── docs/                   文档（编号 00–09，按用途分组）
├── tools/                  调试脚本（读串口、测抖动、生成 PPT）
├── assets/                 产品图
└── archive/                归档：旧固件、测试程序
```

---

## 文档

| 我想…… | 看这个 |
|---|---|
| **接下来该干什么** | [`docs/00_执行计划.md`](docs/00_执行计划.md) |
| 知道这东西到底能干什么 | [`docs/02_项目功能介绍.md`](docs/02_项目功能介绍.md) |
| 看完整设计方案 | [`docs/01_产品方案.md`](docs/01_产品方案.md) |
| 看技术选型依据 | [`docs/03_技术调研.md`](docs/03_技术调研.md) |
| **照着接线** | [`docs/08_接线表.md`](docs/08_接线表.md) |
| **配公网访问** | [`docs/09_公网访问.md`](docs/09_公网访问.md) |
| 烧录后怎么验收 | [`docs/23_上板调试清单.md`](docs/23_上板调试清单.md) |
| 准备答辩 | [`docs/12_PPT演讲稿.md`](docs/12_PPT演讲稿.md) |
| 查成本与进度 | [`docs/32_项目管理文档.docx`](docs/32_项目管理文档.docx) |

---

## 调试工具

```bash
python tools/_read.py     # 读 8 秒，统计三路 min/max/avg
python tools/_watch.py    # 实时观察 20 秒，标出哪一路被遮挡
python tools/_ir.py       # 读握持 IR 值
python tools/_shake.py    # 测抖动峰值
python tools/build_ppt.py # 重新生成汇报 PPT
```

**前提**：串口线插好，Arduino IDE 的串口监视器必须关掉（否则端口被占用）。

---

## 团队

3 人 · 洪丽莎 / 郑浩霖 / 林思好

---

<div align="center">

**本项目为课程作品，非医疗器械，不用于诊断或治疗。**

避障与摔倒报警均为辅助功能，不能替代听觉、他人协助或专业导盲设备。

</div>
