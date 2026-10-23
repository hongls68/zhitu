# 调试脚本

用 Python 直接读串口，比人眼看滚动数据准。

## 用法

```bash
python tools/_read.py    # 读 8 秒，统计每个字段的最小/最大/平均，判断三路好坏
python tools/_watch.py   # 实时观察 20 秒，每 0.6 秒一行，标出哪一路被遮挡
```

**前提**：
- 串口线插好（COM5，Arduino Uno）
- **Arduino IDE 的串口监视器必须关掉**，否则端口被占用

## 什么时候用

| 场景 | 用哪个 |
|---|---|
| 接完线，确认三路都对 | `_read.py` |
| 手盖探头，看哪一路响应 | `_watch.py` |
| 标定阈值时看原始值 | `_read.py` |

## 改端口

脚本里写死了 `COM5`。换电脑或换 USB 口后，先跑这段看新端口：

```bash
python -c "import serial.tools.list_ports as p; [print(x.device, x.description) for x in p.comports()]"
```
