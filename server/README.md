# 识别服务器部署

> 目标机器：`10.1.88.112`（ubuntu，CUDA 12.8）
> 作用：接收 ESP32-CAM 上传的图片，用 YOLOv8n 检测人 / 车 / 红绿灯，返回结果。

---

## 一、装依赖

```bash
# 1. 基础
sudo apt update
sudo apt install -y python3-pip python3-venv

# 2. 建虚拟环境（别装到系统 Python 里）
cd ~
python3 -m venv zhitu-env
source zhitu-env/bin/activate

# 3. 先装 CUDA 版 PyTorch（对应 CUDA 12.8）
pip3 install torch torchvision --index-url https://download.pytorch.org/whl/cu128

# 4. 再装其余依赖
pip3 install ultralytics fastapi uvicorn opencv-python-headless
```

**顺序不能反**：先装 CUDA 版 torch，再装 ultralytics，否则 ultralytics 可能给你装成 CPU 版。

**验证 CUDA 可用**：

```bash
python3 -c "import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name(0))"
```

输出 `True` 加显卡型号就对了。

---

## 二、放代码

把 `main.py` 传到服务器：

```bash
# 在你自己的电脑上执行
scp server/main.py ubuntu@10.1.88.112:~/
```

或者直接在服务器上新建文件，把内容粘进去。

---

## 三、启动

```bash
cd ~ && ~/zhitu-env/bin/python3 main.py
```

**必须用绝对路径 `~/zhitu-env/bin/python3`，不要用 `source activate && python3`。**

后台启动时（setsid）环境变量会丢，`python3` 会指向系统 Python，
报 `ModuleNotFoundError: No module named 'cv2'`。

后台跑：

```bash
cd ~ && (setsid ~/zhitu-env/bin/python3 main.py > ~/server.log 2>&1 < /dev/null &)
```

停止：

```bash
PID=$(ps -eo pid,cmd | grep "[p]ython3 main.py" | awk '{print $1}' | head -1); kill -9 $PID
```

**注意**：不要用 `pkill -f main.py`，会把你自己那条 SSH 命令也杀掉。

第一次启动会自动下载 `yolov8n.pt`（约 6 MB）。

看到这样就是成功了：

```
[模型] YOLOv8n (COCO) 已加载
INFO:     Uvicorn running on http://0.0.0.0:8001
```

---

## 四、端口说明

**服务器上 8000 已被 nginx 占用**，所以本服务用 **8001**。

想换端口：改  最后一行，同时改防火墙和 ESP32-CAM 里的地址。

## 五、开防火墙

```bash
sudo ufw allow 8001/tcp
```

**不开的话 ESP32-CAM 连不上。**

---

## 五、验证

### 在服务器上测

```bash
# 看网页能不能打开
curl -s http://localhost:8001/latest
```

应该返回一段 JSON。

### 在浏览器里看

```
http://10.1.88.112:8001
```

会显示一个大字：当前识别到人 / 车 / 灯。

### 用图片测接口

```bash
# 随便找张有人的照片
curl -X POST --data-binary @test.jpg \
     -H "Content-Type: application/octet-stream" \
     http://10.1.88.112:8001/see
```

返回：

```json
{"ok":true,"code":"P","label":"人","conf":0.87}
```

---

## 六、ESP32-CAM 那边要改的

打开 `code/cam_uploader/cam_uploader.ino`，改三行：

```c
const char* WIFI_SSID = "你的WiFi名称";
const char* WIFI_PASS = "你的WiFi密码";
const char* SERVER_URL = "http://10.1.88.112:8001/see";
```

**WiFi 要和服务器在同一个网络**，否则 `10.1.88.112` 访问不到。

---

## 七、没装成怎么办

### 模型下载卡住

`yolov8n.pt` 从 GitHub 拉，可能很慢。手动下载：

```bash
wget https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8n.pt
```

放在 `main.py` 同一个目录。

### 不想装模型，先跑通链路

把 `main.py` 里这段的 `except` 保留，装不上会自动进假数据模式——**每次上传都返回「人」**。

链路能通，再补模型。

### 端口被占

```bash
sudo lsof -i:8001     # 看谁占着
```

改 `main.py` 最后一行的 `port=8001` 为别的端口。

### 浏览器打不开，但 curl 能通

防火墙没开，或者只监听了 `127.0.0.1`。确认 `main.py` 里是 `host="0.0.0.0"`。

---

## 八、识别能力说明

用的是 **YOLOv8n 预训练模型（COCO 80 类）**，能直接识别：

| 能识别 | 对应代码 | 给拐杖的信号 |
|---|---|---|
| 人 | `P` | 短哔一声 |
| 自行车 / 汽车 / 摩托 / 公交 / 卡车 | `V` | 长哔一声 |
| 红绿灯 | `L` | 长哔一声 |

**识别不了的**：墙、门、台阶、斑马线。

COCO 数据集里没有这些类别。要识别它们，得自己拍几百张照片标注，再微调模型。

**现阶段「能认出人」已经很有价值**——盲人最怕的就是撞到人。

---

## 九、一次识别的耗时

| 环节 | 耗时 |
|---|---|
| 拍照 | 约 100 ms |
| 上传（QVGA 320×240） | 约 200–500 ms |
| 服务器推理（GPU） | 约 20–50 ms |
| 返回 + 串口发给 Uno | 约 50 ms |
| **合计** | **约 0.5–1 秒** |

比之前估的 1–3 秒快，因为图片压到了 QVGA。

**但仍然不能用来避障**——避障还是靠超声波。

---

## 多模态融合层（2026-11-25 加入）

| 文件 | 作用 |
|---|---|
| `fusion.py` | 融合决策引擎：超声+视觉+IMU → 5类事件（STOP/AVOID_LEFT/AVOID_RIGHT/CAUTION/SAFE），串扰降级、盲区补位、每帧落样本 |
| `fusion_demo.py` | 离线演示4场景，不需要服务器：`python fusion_demo.py` |
| `fusion_train.py` | 基线训练（随机森林+MLP）：`python fusion_train.py` |
| `fusion_push_sim.py` | 无硬件推流：按剧本喂 /telemetry+/see_json，答辩现场让大屏动起来 |

### 新接口

| 接口 | 方法 | 说明 |
|---|---|---|
| `/fusion` | GET | 最新融合决策事件（大屏徽章轮询） |
| `/fusion/stats` | GET | 帧数/疑似串扰率/数据集条数（路演数据页引用） |
| `/see_json` | POST | 演示用视觉结果注入（不参与本地安全决策） |

### 注意

- 数据集在 `server/dataset/mm.jsonl`，**推流演示的数据也会写进去**。正式采集真数据前，先把它改名备份（如 `mm-sim.jsonl`），保持真实样本纯净
- 安全兜底仍在设备端固件（guide_cane_v9），融合层只做云端展示与数据积累——断网不影响避障，口径不变

