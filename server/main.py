"""
知途 · 识别服务器

接收 ESP32-CAM 上传的图片，用 YOLOv8n 检测，返回识别结果。
网页端轮询 /latest 显示最新结果。

启动：
    python3 main.py
默认端口 8000。

没装 ultralytics 时自动降级为「假数据模式」，用于先跑通链路。
"""

import io
import os
import time
from datetime import datetime

import cv2
import numpy as np
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

app = FastAPI(title="知途识别服务")

# 允许网页跨域访问（网页可能部署在别的端口或域名）
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------- 模型（可选） ----------
MODEL = None
MODEL_NAME = "未加载"

# 只在本机已有模型文件时才加载，避免启动时联网下载卡住
if os.path.exists("yolov8n.pt"):
    try:
        from ultralytics import YOLO
        MODEL = YOLO("yolov8n.pt")
        MODEL_NAME = "YOLOv8n (COCO)"
        print(f"[模型] {MODEL_NAME} 已加载")
    except Exception as e:
        print(f"[模型] 加载失败，进入假数据模式：{e}")
else:
    print("[模型] 未找到 yolov8n.pt，进入假数据模式（链路可测，不真识别）")
    print("[模型] 补模型：把 yolov8n.pt 放到本目录，重启即可")

# ---------- 最新结果 ----------
latest = {
    "code": "N",        # N=无  P=人  V=车  L=灯
    "label": "未识别",
    "conf": 0.0,
    "count": 0,         # 收到的图片数
    "ms": 0,            # 推理耗时
    "time": "-",
}

# COCO 类别 → 我们的代码
# 只关心几类：人、车、交通灯
CLASS_MAP = {
    "person":       ("P", "人"),
    "bicycle":      ("V", "自行车"),
    "car":          ("V", "汽车"),
    "motorcycle":   ("V", "摩托车"),
    "bus":          ("V", "公交车"),
    "truck":        ("V", "卡车"),
    "traffic light": ("L", "红绿灯"),
}


@app.post("/see")
async def see(request: Request):
    """ESP32-CAM 上传图片的接口（直接 POST 二进制，不用 multipart）"""
    data = await request.body()
    t0 = time.time()

    if MODEL is None:
        # 假数据模式：只验证链路，不真识别
        result = {"code": "P", "label": "假数据：人", "conf": 0.99}
    else:
        img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            return JSONResponse({"ok": False, "error": "图片解码失败"}, status_code=400)

        r = MODEL(img, verbose=False)[0]
        best = None
        for box in r.boxes:
            name = MODEL.names[int(box.cls)]
            conf = float(box.conf)
            if name in CLASS_MAP and (best is None or conf > best[2]):
                code, label = CLASS_MAP[name]
                best = (code, label, conf)

        if best:
            result = {"code": best[0], "label": best[1], "conf": round(best[2], 3)}
        else:
            result = {"code": "N", "label": "无障碍物", "conf": 0.0}

    ms = int((time.time() - t0) * 1000)
    latest.update({
        "code": result["code"],
        "label": result["label"],
        "conf": result["conf"],
        "count": latest["count"] + 1,
        "ms": ms,
        "time": datetime.now().strftime("%H:%M:%S"),
    })
    print(f"[{latest['time']}] {result['label']} ({result['conf']}) {len(data)//1024}KB {ms}ms")

    return {"ok": True, **result}


@app.get("/latest")
async def get_latest():
    """网页轮询这个接口"""
    return {**latest, "model": MODEL_NAME}


# ---------- 拐杖实时数据 ----------
telemetry = {
    "F": -1, "L": -1, "RT": -1, "RN": 1,
    "AX": 0.0, "AY": 0.0, "AZ": 0.0,
    "P": 0.0, "R": 0.0, "LUX": 0,
    "ts": 0.0, "count": 0,
}
INT_FIELDS = {"F", "L", "RT", "RN", "LUX"}


@app.post("/telemetry")
async def telemetry_post(request: Request):
    """ESP32 每 500ms 上传一帧：F=120,L=88,RT=400,RN=1,AX=0.02,..."""
    raw = (await request.body()).decode("utf-8", "replace").strip()
    n = 0
    for kv in raw.split(","):
        if "=" not in kv:
            continue
        k, v = kv.split("=", 1)
        k = k.strip()
        if k not in telemetry or k in ("ts", "count"):
            continue
        try:
            val = float(v)
        except ValueError:
            continue
        telemetry[k] = int(val) if k in INT_FIELDS else val
        n += 1
    if n == 0:
        return JSONResponse({"ok": False, "error": "没有可解析的字段"}, status_code=400)
    telemetry["ts"] = time.time()
    telemetry["count"] += 1
    return {"ok": True, "n": n}


@app.get("/data")
async def telemetry_get():
    """网页拉最新一帧，带新鲜度和在线判断"""
    age = round(time.time() - telemetry["ts"], 2) if telemetry["ts"] else -1
    return {**telemetry, "age": age, "online": 0 <= age < 3}


@app.get("/", response_class=HTMLResponse)
async def index():
    return HTML


HTML = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>知途 · 识别结果</title>
<style>
  body { margin:0; font-family:-apple-system,"Microsoft YaHei",sans-serif;
         background:#1a1a18; color:#f0efe8; display:flex; align-items:center;
         justify-content:center; min-height:100vh; }
  .box { text-align:center; padding:40px; }
  .label { font-size:14px; color:#888780; letter-spacing:2px; margin-bottom:12px; }
  .big { font-size:96px; font-weight:700; line-height:1; margin:0; }
  .name { font-size:28px; margin-top:16px; color:#d3d1c7; }
  .meta { margin-top:32px; font-size:13px; color:#6f6d66; line-height:2; }
  .dot { display:inline-block; width:8px; height:8px; border-radius:50%;
         background:#3B6D11; margin-right:6px; }
  .P { color:#EF9F27; }   /* 人 */
  .V { color:#85B7EB; }   /* 车 */
  .L { color:#E24B4A; }   /* 灯 */
  .N { color:#5F5E5A; }   /* 无 */
</style>
</head>
<body>
<div class="box">
  <div class="label">当前识别</div>
  <p class="big N" id="code">—</p>
  <div class="name" id="name">等待数据</div>
  <div class="meta">
    <div><span class="dot"></span><span id="status">未连接</span></div>
    <div id="info">—</div>
  </div>
</div>
<script>
const ICON = { P:"人", V:"车", L:"灯", N:"—" };
async function poll() {
  try {
    const r = await fetch("/latest");
    const d = await r.json();
    const el = document.getElementById("code");
    el.textContent = ICON[d.code] || "—";
    el.className = "big " + d.code;
    document.getElementById("name").textContent = d.label;
    document.getElementById("status").textContent = "已连接 · " + d.model;
    document.getElementById("info").textContent =
      `置信度 ${(d.conf*100).toFixed(0)}% · 推理 ${d.ms}ms · 第 ${d.count} 张 · ${d.time}`;
  } catch(e) {
    document.getElementById("status").textContent = "连接失败";
  }
}
poll();
setInterval(poll, 800);
</script>
</body>
</html>
"""


# 挂载网页目录（存在才挂，不存在不影响服务）
if os.path.isdir("web"):
    app.mount("/web", StaticFiles(directory="web", html=True), name="web")
    print("[网页] 已挂载 http://0.0.0.0:8001/web/")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
