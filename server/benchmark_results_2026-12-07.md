# YOLO 本地实测结果（2026-12-07）

> 这是**本机实测**，不是官方基准。命令：`python bench_yolo.py --weights <权重> --image test_bus.jpg --n 50`（默认 5 帧 warmup）。

## 环境

| 项 | 值 |
|---|---|
| 系统 | Windows |
| Python | 3.11.16（py_env） |
| PyTorch | 2.11.0+cu128 |
| CUDA | 12.8，可用 |
| GPU | NVIDIA GeForce RTX 5070 |
| ultralytics | 8.4.229 |
| 输入图 | `server/test_bus.jpg`，810×1080 → 320×240 |
| 帧数 | 50 帧（预热 5 帧） |

## 结果

| 模型 | 模式 | 均值 ms | p50 ms | p95 ms | min ms | max ms | 末帧检测 |
|---|---|---:|---:|---:|---:|---:|---|
| YOLOv8n | 默认 NMS | **5.29** | 5.23 | 6.53 | 4.48 | 6.83 | person 0.879 / 0.873 / 0.836，bus 0.812 |
| YOLO26n | 默认 NMS | **7.11** | 6.64 | 11.29 | 6.07 | 12.31 | person 0.870 / 0.845 / 0.837，bus 0.633 |
| YOLO26n | `nms=False` 端到端 | **7.78** | 7.25 | 11.15 | 6.25 | 15.57 | person 0.898 / 0.866 / 0.849，bus 0.648 |

## 结论

1. **在本机 RTX 5070 上，YOLOv8n 比 YOLO26n 快约 34%**（5.29ms vs 7.11ms）。官方说的"YOLO26n 比 YOLO11n CPU ONNX 最高快 43%"是不同模型对比、不同硬件，**不能套到我们这里，也不能说升级后更快**。
2. YOLO26n 默认 NMS 比无 NMS 略快（7.11 vs 7.78），所以服务端默认保持 NMS；`ZT_NMS=0` 仍保留，用于演示新特性。
3. 单张图的置信度**不是准确率评测**，没有标注测试集，不能据此说谁更准。
4. 本次升级的理由是**模型版本新、官方持续维护、支持无 NMS 端到端与边缘部署优化**，不是本地提速。

## 端到端接口验证

启动服务后请求 `/latest`、`/see`、`/fusion`：

```json
{"code":"N","label":"未识别","conf":0.0,"count":0,"ms":0,"time":"-","model":"YOLO26n (COCO)"}
{"ok":true,"code":"V","label":"公交车","conf":0.881}
{"last":null,"vision":{"code":"V","label":"公交车","conf":0.881,"ts":1796622996.503325},"frames":0,"events":{...}}
```

模型名显示正确，`/see` 返回 `V/公交车`，融合层收到视觉结果。
