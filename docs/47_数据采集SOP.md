# 47 · 多模态数据采集 SOP（真数据闭环）

> 目标：让 `server/dataset/mm.jsonl` 从 0 涨到几千条真实样本。
> 原理：杖端自主上报——ESP32-CAM 每 500ms 转发 Uno 遥测到 `/telemetry`，每 1.5s 拍照到 `/see`；
> 服务器融合层自动对齐、自动打标签（STOP/避左/避右/CAUTION/SAFE + suspect/blind 标记），每帧落一条 JSONL。
> **人不需要按任何按钮，走路就是采集。**

---

## 一、出发前准备（一次性，约 20 分钟）

### 1. 配置 WiFi 与服务器地址
编辑 `code/config.h`：
```c
#define ZT_WIFI_SSID  "你的手机热点名"
#define ZT_WIFI_PASS  "热点密码"
#define ZT_VISION_URL     "http://192.168.x.x:8001/see"
#define ZT_TELEMETRY_URL  "http://192.168.x.x:8001/telemetry"
```
- `192.168.x.x` = 笔记本连上同一热点后的局域网 IP（`ipconfig` 看）
- 用公网隧道地址也行（见 `docs/09_公网访问.md`），但局域网更快更稳
- 改完跑 `python tools/sync_config.py`，**重新烧录两块板**

### 2. 接线（只加一根信号线）
```
Uno D1(TX) ──分压(1k+2k 或 330+330)──→ ESP32-CAM GPIO13
GND 共地：两板同接电池盒，天然共地 ✓
```
不接这根线也能采视觉，但 `/telemetry` 没数据 = 融合层饿死。**必须接。**

### 3. 起服务器
笔记本连同一热点，项目根目录：
```powershell
python server/main.py
```
手机浏览器打开 `http://192.168.x.x:8001/fusion/stats` 当监视器。

### 4. 上电自检（30 秒）
开电池开关，看手机上的 stats：
- `frames` 每 0.5 秒 +1 → 遥测链路通
- 服务器终端每 1.5s 打印识别行 → 视觉链路通
- `dataset_lines` 在涨 → 落盘正常
三项全绿才出门。

---

## 二、采集行走（每次 20–30 分钟）

### 路线设计原则：故意制造"困难样本"
普通走路只能采到 SAFE，价值低。**按清单演场景**：

| # | 场景 | 产出样本 | 怎么做 |
|---|------|---------|--------|
| 1 | 正前方逼近 | STOP + agree | 朝墙/柱子直走直到 30cm 内，停 2 秒，退开 |
| 2 | 左侧来人/障碍 | AVOID_RIGHT | 贴左墙走 / 同伴从左侧靠近 |
| 3 | 右侧障碍 | AVOID_LEFT | 同上换边 |
| 4 | **玻璃门/玻璃窗** | blind（超声盲区） | 朝玻璃直走，视觉应看到人或反射 |
| 5 | **斜角墙面/吸音棉** | suspect（串扰/假回波） | 超声近距但视觉空旷的角落多停留 |
| 6 | 远处行人 | CAUTION + 视觉预警 | 走廊尽头有人时缓步靠近 |
| 7 | 空旷直行 | SAFE | 每两个场景之间自然走路即是 |

> 场景 4、5 是老师问的"误判怎么避免"的训练原料，**每次出行至少各演 3 遍**。

### 行走中监控
- 手机看 `/fusion/stats`：`dataset_lines` 应 ≈ 行走秒数 × 2
- 掉线（frames 不涨）：热点断或 ESP32 睡死 → 按 ESP32 RST 键重连，不用回基地

### 收工
1. 关电池开关
2. 服务器 Ctrl+C 停掉
3. **备份本次数据**（重要，防下次覆盖混淆）：
```powershell
Copy-Item server\dataset\mm.jsonl server\dataset\mm-20261125-walk1.jsonl
```
4. 在 `docs/48_采集日志.md`（自建）记一行：日期/路线/时长/场景清单/条数

---

## 三、没有 ESP32 桥的备用方案（室内）

Uno 用 USB 连笔记本，跑：
```powershell
pip install pyserial
python tools/collect_usb.py COM6 http://127.0.0.1:8001
```
脚本读串口帧转发 `/telemetry`。视觉缺位时融合层退化为超声单模态（样本 v_code=null，仍有价值）。

---

## 四、数据够了之后

| 样本量 | 动作 |
|-------|------|
| >200 | 跑 `python server/fusion_train.py` 看基线准确率（答辩素材） |
| >2000 | 用训练出的模型替换 `fusion.py` 规则层（改 `_decide` 一个函数） |
| 持续 | 每次出行都采，路演页展示 `dataset_lines` 增长曲线 |

---

## 五、红线（别犯）

- ❌ 采真数据前不把旧的模拟数据改名备份（`mm-sim.jsonl`）→ 污染训练集
- ❌ 用公网隧道地址采高频遥测 → 延迟抖动大，时间窗对齐会脏；局域网优先
- ❌ 只走空旷走廊 → 全是 SAFE 样本，类别不平衡，训练必废
