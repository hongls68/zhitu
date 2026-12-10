<div align="center">

<img src="docs/images/hero.png" alt="知途 · AI 引路杖" width="100%" />

<br>

<img src="https://img.shields.io/badge/状态-原型可运行-2C7452?style=flat-square" />
<img src="https://img.shields.io/badge/物料成本-约555元-D97A2B?style=flat-square" />
<img src="https://img.shields.io/badge/许可-原创·禁止抄袭-6E6E6E?style=flat-square" />

<br>

<img src="https://img.shields.io/badge/Arduino-Uno-00979D?style=flat-square&logo=arduino&logoColor=white" />
<img src="https://img.shields.io/badge/ESP32--CAM-上传桥-E7352C?style=flat-square&logo=espressif&logoColor=white" />
<img src="https://img.shields.io/badge/FastAPI-服务器-009688?style=flat-square&logo=fastapi&logoColor=white" />
<img src="https://img.shields.io/badge/YOLO26n-视觉识别-111F68?style=flat-square" />
<img src="https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white" />
<img src="https://img.shields.io/badge/JavaScript-ES6-F7DF1E?style=flat-square&logo=javascript&logoColor=black" />

<br><br>

**把环境翻译成触觉。**

一根会振动说话的盲杖 —— 三路超声波探障，握把里两个马达，摔倒了会自己报警。

</div>

<br>

<table>
<tr>
<td align="center" width="25%">
<h3>200+</h3>
<sub>次提交 · 34 个活跃日</sub>
</td>
<td align="center" width="25%">
<h3>7.11 ms</h3>
<sub>视觉推理均值 · p95 11.29ms</sub>
</td>
<td align="center" width="25%">
<h3>3 路</h3>
<sub>超声波避障 · 节奏编码</sub>
</td>
<td align="center" width="25%">
<h3>555 元</h3>
<sub>整机物料成本</sub>
</td>
</tr>
</table>

<br>

<img src="docs/images/cards.png" alt="四个核心能力" width="100%" />

---

<details open>
<summary><b>目录</b></summary>

| 章节 | 内容 |
|---|---|
| [这是什么](#这是什么) | 一句话说清产品形态 |
| [快速开始](#快速开始) | 烧录、起服务、打开网页 |
| [实测数据](#实测数据) | 已标定的真实读数 |
| [硬件](#硬件) | 物料清单与引脚表 |
| [设计上最要紧的四件事](#设计上最要紧的四件事) | 为什么这样设计 |
| [触觉语言](#触觉语言) | 方位与紧急度的编码规则 |
| [当前状态](#当前状态) | 已完成 / 未完成，如实列 |
| [目录结构](#目录结构) | 仓库怎么组织 |
| [文档](#文档) | 45 份文档按用途索引 |
| [团队与分工](#团队与分工) | 谁做了什么，可追溯 |
| [原创性与引用声明](#原创性与引用声明) | 原创边界、第三方资源、学术诚信 |

</details>

---

## 这是什么

一根 850–1150 mm 的盲杖。三路超声波探障，握把里两个振动马达。

障碍信息**全部走触觉** —— 因为使用者看不见灯，嘈杂街上也听不清语音。

摔倒自动报警，8–12 秒内拍打拐杖 3 下可取消。

> **不是概念稿，是能跑的原型。**
> 硬件已逐项标定，固件可编译可烧录，服务器已部署，三端网页可用。

---

## 快速开始

### 1 · 烧 Uno

```bash
arduino-cli compile --fqbn arduino:avr:uno code/guide_cane_v9
arduino-cli upload  -p COM5 --fqbn arduino:avr:uno code/guide_cane_v9
```

串口 **115200**，每 200 ms 输出一帧：

```
F=120,L=88,RT=400,RN=1,AX=0.03,AY=0.97,AZ=-1.02,P=4.1,R=-2.3,LUX=520
```

`400` = 无回波，`RN=1` = 右路已启用。

### 2 · 烧 ESP32-CAM

`code/zhitu_uploader/zhitu_uploader.ino`，改三行：

```c
const char* WIFI_SSID  = "你的WiFi";
const char* WIFI_PASS  = "你的密码";
const char* SERVER_URL = "https://你的地址/telemetry";
```

板上的 `0` 接 `GND` 进烧录模式，USB-TTL 交叉接 TX/RX，烧完拔掉按 RST。

### 3 · 接摄像头

摄像头**独立供电，不接 Uno**。`guide_cane_v9` 里 `USE_CAM_LINK 0`，Uno 与摄像头之间不连串口，所以不用分压、不用接 A3/13。

### 4 · 起服务器

```bash
cd server && pip install -r requirements.txt
python main.py
```

### 5 · 打开网页

```
http://你的地址:8001/web/              首页（三端入口）
http://你的地址:8001/web/login.html    登录 / 注册（同一页切换）
http://你的地址:8001/web/connect.html  接入硬件（蓝牙 / WebSocket / 模拟）
```

**演示账号**：`demo` / `Zhitu2026`（`login.html` 底部有写，`login.html?acc=demo` 会自动填好）。

<details>
<summary><b>补充：账号机制、静态部署、安卓构建、网站交接</b></summary>

<br>

**账号机制**：2026-11 换版后改为纯前端实现（`assets/js/auth.js`，密码加盐 SHA-256 存浏览器 localStorage），登录与注册在同一个 `login.html` 里切换，带图形验证码。换浏览器或清缓存需重新注册。`server/main.py` 里旧的 `/login`、`/register` 接口保留但网页已不再调用。

**另两套启动方式**（纯静态，无需 Python）：

```bash
node deploy/server.js                              # 静态站，默认 8080，自动识别 web/
DEVICE_TOKEN=你的口令 node server/relay.js          # 静态站 + WebSocket 数据中转
```

**改 WiFi 或服务器地址**：只改 `code/config.h`，然后跑 `python tools/sync_config.py` 同步到各固件目录，重新烧录即可。Cloudflare Tunnel 重启会换域名，演示前务必确认这一项。

**安卓 APP 构建**：

```bash
python android/build_apk.py        # 需 Android SDK；debug.keystore 会自动生成
```

产出的 APK 在 `android/build/`。`local.properties` 与 `debug.keystore` 已加入 `.gitignore`，不要提交。

**网站交接**：见 [`docs/交接单.md`](docs/交接单.md)（服务器、账号、数据链路、公网地址、答辩自查清单）。

</details>

---

## 实测数据

<img src="docs/images/metrics.png" alt="实测数据" width="100%" />

| 项 | 实测 | 阈值 | 余量 |
|---|---|---|---|
| 三路超声波 | 手遮响应 3–11 cm | — | 全通 |
| 光敏（旧板 2026-10-23） | 亮 690 / 暗 100 | 400 | 居中 |
| 握持（IR） | 空载 720 / 有手 87k+ | **20000** | 10 倍 |
| 摔倒冲击 | 抖动峰值 1.81 g | **2.5 g** | 38% |

> **光敏阈值因板而异** —— 组员的板子测出 92–151，这块测出 620–705，差 6 倍（分压电阻不同）。**换板必须重测，不能照抄。**

上表为旧板数据。现用光敏模块极性相反（越暗数值越大）：2026-11-13 现场烧录出现"白天亮、晚上灭"，据此把固件 `PHOTO_DARK_IS_HIGH` 由 0 改为 1，判据变为 `A0 > 700 为天黑`（见 `docs/02` 2.3）。换板后请用 `code/test_health` 看串口 `LUX=` 值重新确认方向与阈值。

---

## 硬件

| 部件 | 型号 | 数量 | 单价 |
|---|---|---:|---:|
| 主控 | Arduino Uno R3 | 1 | 60 元 |
| 超声波 | HC-SR04 | 3 | 8 元 |
| 六轴 | MPU6050（国产 0x70 兼容片） | 1 | 17 元 |
| 光电 | MAX30102（改作握持检测） | 1 | 22 元 |
| 振动马达 | 硬币式 ERM | 2 | 31 元 |
| RGB LED | 4 脚共阳 | 1 | 3 元 |
| 蜂鸣器 | 有源 | 1 | 2 元 |
| 光敏 | GL5528 | 1 | 1 元 |
| 电池盒 | 18650 × 2 | 1 | 80 元 |
| 杖身 | PVC 管 + 弯头 | 1 | 15 元 |
| 摄像头 | ESP32-CAM | 1 | 69 元 |

**物料成本约 555 元**（电子件 355 + 外壳/导线/辅料/备件/损耗 200）。

<details>
<summary><b>引脚表（guide_cane_v9，以固件为准）</b></summary>

<br>

| 引脚 | 接什么 | 备注 |
|---|---|---|
| D3 / D2 | 前方超声波 Trig / Echo | |
| D7 / D5 | 左侧超声波 Trig / Echo | |
| D10 / D6 | 右侧超声波 Trig / Echo | |
| D13 | 右侧振动马达 | 与左路同步 |
| D4 | 左侧振动马达 | |
| D11 / D12 / D8 | RGB LED R / G / B | B 不接；**R 低电平亮、G 高电平亮**（模块极性相反）；B 不能占 D6（右超声 Echo，会干扰） |
| D9 | 蜂鸣器 | 有源蜂鸣器 |
| A0 | 光敏电阻 | 分压中点 |
| A1 / A2 | MAX30102 SDA / SCL | 软件 I2C（改作握持检测） |
| A4 / A5 | MPU6050 SDA / SCL | 硬件 I2C |

</details>

---

## 技术架构

<img src="docs/images/arch.png" alt="技术架构" width="100%" />

---

## 设计上最要紧的四件事

### 1 · 安全判断不依赖网络

避障、摔倒检测、握持感知、夜间警示，全部在 Arduino Uno 上跑。断网、没手机、服务器挂了，它还是一根能用的盲杖。

联网只做两件锦上添花的事：认出前面是人还是车，让家人知道你在哪。

> **为什么**：地铁、电梯、山区、地下通道 —— 云端方案在这些场景会失效。涉及人身安全的功能不能有单点依赖。

### 2 · 按 TTC 分档，不按距离

```
TTC（剩余碰撞时间）= 当前距离 ÷ 接近速度
```

| TTC | 距离 | 档位 | 组间间隔 |
|---|---|---|---:|
| > 1.5 s | 80–150 cm | 慢 | 1200 ms |
| 0.8–1.5 s | 40–80 cm | 中 | 600 ms |
| < 0.8 s | < 40 cm | 急 | 250 ms + 蜂鸣 |

**两套取更急的**：站着不动、前面立着杆子，接近速度是 0，TTC 无穷大 —— 必须靠距离兜底。

> **为什么**：140 cm 处快速冲来的人，比 60 cm 处静止的墙更危险。

### 3 · 振动管障碍，声音管认人

| 通道 | 传什么 |
|---|---|
| **振动**（触觉） | 超声波避障，节奏编码 |
| **蜂鸣**（听觉） | AI 识别结果，简短提示 |

避障正在报警时，识别结果缓存 3 秒，等避障解除再补。

> **为什么**：触觉和听觉是两条独立通路。同一条通路塞两种信息，等于两种都没有。

### 4 · 不用「左马达振左边」

握把内腔只有 24 mm，两个马达垂直排布时中心距 **11.5 mm**，而手掌对振动的空间分辨是 **20–30 mm**。

**11.5 < 20** —— 物理上分不出哪一侧。

所以改用**节奏编码**：左「哒-哒」、右「哒——」、前「哒哒哒」。用时间维度代替空间维度。

---

## 触觉语言

<img src="docs/images/rhythm.png" alt="三种节奏波形" width="100%" />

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

## 当前状态

### 已完成

| 模块 | 状态 |
|---|---|
| **硬件标定** | 三路超声波全通、光敏 >700 判暗（旧板为 <400）、握持 20000、摔倒 1.81g |
| **固件 v9** | 三路避障 + TTC 分档 + 节奏编码 + 摔倒检测 + 握持检测 + 夜间警示 |
| **服务器** | FastAPI + SQLite（每 10 秒存一条历史）+ YOLO26n 推理 |
| **三端网页** | 首页 / 使用者 / 家属 / 开发者 / 接入硬件 + 登录注册 |
| **安卓 APP** | `android/` 原生 Java 源码（蓝牙 / WebSocket / 语音播报 / 地图） |
| **部署** | `deploy/` nginx + HTTPS 一键部署；`server/relay.js` WebSocket 中转 |
| **内网穿透** | Cloudflare Tunnel，任何 WiFi 都能演示（地址见 `docs/27`，每次重启会变） |

### 未完成（答辩时照实说）

| 项 | 状态 |
|---|---|
| 摔倒触发实测 | 已启用（`FALL_ENABLE 1`）+ 马达振动屏蔽防误报；**待真摔复核**（误报就把 `IMPACT_G 2.5→3.0`） |
| 节奏可辨识度 | 目标 5 人 × 30 组、正确率 90%；现状：未系统测试 |
| 模块装配 | 已装在 PVC 管上，但电子件外露、未包覆外壳 |
| 防水 / 续航 | 未验证 |
| 真人测试 | 仅蒙眼同学测试，样本不足 |

---

## 目录结构

> 完整索引（含"演示时看哪个文件"）见 [`docs/44_项目结构地图.md`](docs/44_项目结构地图.md)。

```
知途/
├── code/              固件唯一源头
│   ├── config.h         ← WiFi / 服务器地址唯一真源，改这里再 sync_config.py
│   ├── guide_cane_v9/   ★ Uno 主固件（正常烧这个）
│   ├── cam_uploader/    ★ ESP32-CAM：拍照识别 + 读 Uno 串口上传遥测
│   ├── guide_cane_s3/   ESP32-S3 版（备用，引脚不同别烧错）
│   ├── test_hr/         MAX30102 心率测试（验完烧回 uno）
│   └── test_* / i2c_scan/  单模块测试
├── web/                网页 + PWA（SW v20）★ 入口 /web/
├── server/
│   ├── main.py         FastAPI + SQLite + 可切换 YOLO 权重
│   └── relay.js        静态站 + WebSocket 中转
├── android/            安卓 APP 原生 Java 源码
├── deploy/             部署脚本 / APK / 网页包 / 演示二维码
├── docs/               45 份文档，按用途分组
├── tools/              烧录 / 配置同步 / 二维码 / PPT 生成
├── assets/             产品图与证据图
├── 材料包/             给老师的成品（HTML + PDF）
├── archive/            归档：旧固件、旧服务端（勿改）
└── .workbuddy-ai/memory/  工作日志（不进 git）
```

---

## 文档

### 按用途找

| 我想…… | 看这个 |
|---|---|
| **接下来该干什么** | [`docs/00_执行计划.md`](docs/00_执行计划.md) |
| 知道这东西到底能干什么 | [`docs/02_项目功能介绍.md`](docs/02_项目功能介绍.md) |
| 看完整设计方案 | [`docs/01_产品方案.md`](docs/01_产品方案.md) |
| 看技术选型依据 | [`docs/03_技术调研.md`](docs/03_技术调研.md) |
| **照着接线** | [`docs/08_接线表.md`](docs/08_接线表.md) |
| **配公网访问** | [`docs/09_公网访问.md`](docs/09_公网访问.md) |
| 烧录后怎么验收 | [`docs/23_上板调试清单.md`](docs/23_上板调试清单.md) |
| **准备答辩（演讲词 + 口径）** | [`docs/30`](docs/30_网页演示演讲词.md) · [`docs/28_答辩口径统一表.md`](docs/28_答辩口径统一表.md) |
| 演示前采购与倒排 | [`docs/26`](docs/26_演示前采购清单与倒排计划.md) |
| 商业 / 供应链 / AI 规划 | [`docs/29`](docs/29_商业化_供应链与AI路线图.md) |
| **找文件 / 结构索引** | [`docs/44_项目结构地图.md`](docs/44_项目结构地图.md) |
| 准备答辩（PPT 稿） | [`docs/12_PPT演讲稿.md`](docs/12_PPT演讲稿.md) |
| 查成本与进度 | [`docs/32_项目管理文档.docx`](docs/32_项目管理文档.docx) |
| 被问模型问题怎么答 | [`docs/56_模型问题应答卡.md`](docs/56_模型问题应答卡.md) |
| 团队分工与确认 | [`docs/59`](docs/59_团队分工记录模板_需本人确认.md) |
| 期末进度与待办 | [`docs/53_期末项目计划.md`](docs/53_期末项目计划.md) |

### AI 模型速查

| 项 | 内容 |
|---|---|
| 模型 | YOLO26n（ultralytics 8.4.229 / torch 2.11.0+cu128） |
| 结构 | 2,572,280 参数 / 6.2 GFLOPs @640 / 24 层 / 3 尺度输出 |
| 部署位置 | 自建 FastAPI 服务器，**不在拐杖上**。拐杖避障纯本地规则，断网可用 |
| 默认权重 | `server/yolo26n.pt`（COCO 80 类官方预训练） |
| 自训权重 | `server/zhitu_yolo26n_ft.pt`（COCO val2017 1200 张微调，人/车/红绿灯 3 类） |
| 训练数据 | 960 训练 / 240 验证，公开数据，**非自采** |
| 性能（本地 RTX 5070，50 帧） | 均值 **7.11 ms/帧**，p95 **11.29 ms** |
| 微调效果 | mAP50 **0.2223 → 0.3496（+57%）**，mAP50-95 **0.1443 → 0.2052（+42%）** |
| 已知局限 | 只用公开数据、只验证 3 类子集，默认仍用官方权重；摔倒准确率**未统计**，不报数字 |

完整训练配置、对比表与权重切换命令见 [`docs/58`](docs/58_自训模型_迁移学习记录_2026-12-07.md)、[`docs/57`](docs/57_YOLO模型升级评估_2026-12-04.md)、[`server/benchmark_results_2026-12-07.md`](server/benchmark_results_2026-12-07.md)。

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

## 团队与分工

3 人团队，指导老师陈炜炜。下表是实际分工，不是计划角色。

| 成员 | 负责范围 | 仓库可见证据 |
|---|---|---|
| **洪丽莎** | 项目负责人。固件（`code/`）、服务端与视觉模型（`server/`）、网页实现（`web/`）、全部文档（`docs/`）、调试与部署工具（`tools/`） | 本仓库 **200+ 次提交全部在 `hongls68` 账号下**，覆盖 `code/` `server/` `web/` `docs/` `tools/` 全目录，时间跨度 2026-10-09 → 2026-12-10，34 个不同日期有提交 |
| 郑浩霖 | 硬件采买、整机组装、产品图生成 | 硬件装配与产品图在 `assets/product/`；无 git 提交记录 |
| 林思好 | 硬件采买、整机组装、网页视觉设计 | 网页视觉设计；无 git 提交记录 |

> **边界说明（不粉饰）**：郑浩霖、林思好承担的是硬件采买组装和视觉设计，这两类工作没有代码产出，因此**仓库里没有他们名下的提交**。分工由洪丽莎口述整理，两人尚未在仓库内逐条确认，见 [`docs/59`](docs/59_团队分工记录模板_需本人确认.md)。

**洪丽莎在本项目中的主导范围**（可单独陈述）：需求定义与产品取舍、三路超声波触觉编码方案、摔倒与握持检测逻辑、FastAPI 服务端与数据落盘、YOLO26n 接入与迁移学习微调、三端网页实现、全部技术文档与答辩材料。上述每一项在 `git log` 中都能按文件路径追溯到对应提交。

---

## 原创性与引用声明

**这是原创作品，不是拼装或抄来的。**

固件、服务端、网页、安卓端、技术文档与答辩材料，除下方列出的第三方资源外，均由本团队独立编写。
每一项功能在 `git log` 中都能按文件路径追溯到对应提交。

### 允许 / 不允许

| 用途 | 是否允许 | 条件 |
|---|---|---|
| 教师、评审、企业人士查看与克隆 | 允许 | 无需申请 |
| 学习参考其中的思路与写法 | 允许 | 需注明出处 |
| 引用本项目的数据、结论 | 允许 | 需注明出处与本仓库链接 |
| **课程作业中直接提交本项目代码** | **不允许** | 属于抄袭 |
| 商业用途 | **不允许** | 需书面许可 |

**明确禁止**：把本项目的代码、文档、图片、模型权重整体或部分作为自己的作品提交，包括改变量名、调注释、拆分重组后提交；去除作者署名后二次分发；把本项目实测数据改写成其他项目成果。

### 第三方资源（不是我们的原创）

| 资源 | 来源 | 许可 |
|---|---|---|
| `yolo26n.pt` 预训练权重 | [Ultralytics](https://github.com/ultralytics/ultralytics) | AGPL-3.0 |
| `zhitu_yolo26n_ft.pt` 微调权重 | 本项目在官方权重上微调产出 | 继承 AGPL-3.0 |
| COCO val2017 数据集 | [COCO](https://cocodataset.org/) | 标注 CC BY 4.0，图片版权归原作者 |
| PyTorch | [pytorch.org](https://pytorch.org/) | BSD-3-Clause |
| FastAPI / Uvicorn / Pydantic | [fastapi.tiangolo.com](https://fastapi.tiangolo.com/) | MIT |
| Arduino AVR 核心 / ESP32 Arduino 核心 | Arduino · Espressif | LGPL-2.1 / Apache-2.0 |
| `arduinoWebSockets` / `SoftwareWire` | Arduino 社区库 | LGPL-2.1 |

> **关于训练数据**：用的是 COCO 公开数据，**不是自采**，目的是证明微调方法有效，不声称"自建数据集"。
> 图片版权不属于本项目，所以**数据集不随仓库分发**，只提供准备脚本 `server/prepare_coco_large.py`。

### 学术诚信

- 实测数据均为本机真实测量，命令与参数已记录，可复现。
- **未做过的测试不报数字** —— 摔倒准确率、识别准确率至今没有对外报过任何百分比，因为没有标注测试集。
- 引用外部资料在文档中标注来源（如导盲犬数量引用中国盲协 2026-05、来源新华网 2025-12）。
- 文档标注「设计稿」「示意」「示例值」的内容，均明确说明不是实测结果。

完整条款见 [`LICENSE`](LICENSE)。

---

<div align="center">

<sub>

**本项目为课程作品，非医疗器械，不用于诊断或治疗。**

避障与摔倒报警均为辅助功能，不能替代听觉、他人协助或专业导盲设备。

</sub>

</div>
