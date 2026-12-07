"""
知途 · 识别服务器

接收 ESP32-CAM 上传的图片，用 YOLO 检测人 / 车 / 红绿灯，返回识别结果。
网页端轮询 /latest 显示最新结果。

启动：
    python3 main.py                         # 默认 yolo26n.pt（2026-12-07 已实测）
    ZT_MODEL=yolov8n.pt python3 main.py     # 回退到旧模型基线
    ZT_MODEL=yolo11n.pt python3 main.py     # 切换到 YOLO11n
    ZT_NMS=0 python3 main.py                # 无 NMS 端到端（默认用 NMS，本机实测更快）
默认端口 8001。

没装 ultralytics 或没放权重时自动降级为「假数据模式」，用于先跑通链路。
切换模型只改启动参数，不改识别结果映射（P / V / L / N）。
"""

import io
import os
import csv
import time
import hashlib
import sqlite3
import secrets
from datetime import datetime

import cv2
import numpy as np
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fusion import FusionEngine

app = FastAPI(title="知途识别服务")

# 允许网页跨域访问（网页可能部署在别的端口或域名）
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------- 模型（可选，可替换） ----------
MODEL = None
MODEL_NAME = "未加载"

# 默认已切到 YOLO26n（2026-12-07 实测）；ZT_MODEL 可回退到 yolov8n.pt 对比
MODEL_PATH = os.getenv("ZT_MODEL", "yolo26n.pt").strip() or "yolo26n.pt"
MODEL_LABEL = os.getenv("ZT_MODEL_NAME", "").strip()
USE_NMS = os.getenv("ZT_NMS", "1").strip().lower() not in ("0", "false", "no")


def guess_model_name(path: str) -> str:
    """从权重文件名生成展示名，避免换来换去网页还写 YOLOv8n。"""
    base = os.path.splitext(os.path.basename(path))[0].lower()
    if base.startswith("zhitu_"):
        pretty = "知途自训 YOLO26n（3类微调）" if "yolo26" in base else "知途自训模型"
        return pretty
    for prefix, pretty in (("yolo26", "YOLO26"), ("yolo11", "YOLO11"), ("yolov8", "YOLOv8")):
        if base.startswith(prefix):
            size = base[len(prefix):] or "n"
            return f"{pretty}{size} (COCO)"
    return f"{os.path.basename(path)} (COCO)"


# 只在本机已有模型文件时才加载，避免启动时联网下载卡住
if os.path.exists(MODEL_PATH):
    try:
        from ultralytics import YOLO
        MODEL = YOLO(MODEL_PATH)
        MODEL_NAME = MODEL_LABEL or guess_model_name(MODEL_PATH)
        if not USE_NMS:
            MODEL_NAME += " · 无NMS"
        print(f"[模型] {MODEL_NAME} 已加载（{MODEL_PATH}）")
    except Exception as e:
        print(f"[模型] 加载失败，进入假数据模式：{e}")
else:
    print(f"[模型] 未找到 {MODEL_PATH}，进入假数据模式（链路可测，不真识别）")
    print("[模型] 回退/切换：把 yolo26n.pt / yolov8n.pt / zhitu_yolo26n_ft.pt 放到本目录，启动时设 ZT_MODEL=文件名")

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
    "vehicle":      ("V", "车辆"),   # 知途自训模型（3类微调）把车合并成一类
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

        # YOLO26 支持 nms=False 端到端；老版本 ultralytics 不认这个参数，自动回退
        predict_kwargs = {"verbose": False}
        if not USE_NMS:
            predict_kwargs["nms"] = False
        try:
            r = MODEL(img, **predict_kwargs)[0]
        except TypeError:
            if not USE_NMS:
                print("[模型] 当前 ultralytics 不支持 nms=False，已回退到默认 NMS")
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

    engine.on_vision(result["code"], result["label"], result["conf"])
    return {"ok": True, **result}


# ---------- 多模态融合决策层 ----------
engine = FusionEngine(dataset_path=os.path.join(os.path.dirname(os.path.abspath(__file__)), "dataset", "mm.jsonl"))

@app.get("/fusion")
async def fusion_latest():
    """融合层最新决策事件（大屏/网页轮询）"""
    return engine.snapshot()

@app.get("/fusion/stats")
async def fusion_stats():
    """融合层统计 + 数据集规模（开发者端/路演数据页）"""
    return engine.stats()

@app.post("/see_json")
async def see_json(request: Request):
    """演示/联调接口：直接注入视觉结果（无摄像头时点亮融合层），不参与本地安全决策"""
    d = await request.json()
    code = str(d.get("code", "N"))[:1].upper()
    if code not in ("P", "V", "L", "N"):
        code = "N"
    result = {"code": code, "label": str(d.get("label", ""))[:16] or "未识别",
              "conf": float(d.get("conf", 0) or 0)}
    latest.update({**result, "count": latest["count"] + 1,
                   "time": datetime.now().strftime("%H:%M:%S"), "ms": 0})
    engine.on_vision(result["code"], result["label"], result["conf"])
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

    # 每 10 秒存一条进数据库（10Hz 全存太多）
    global _last_save
    if telemetry["ts"] - _last_save >= SAVE_INTERVAL:
        _last_save = telemetry["ts"]
        try:
            with db() as c:
                c.execute(
                    "INSERT INTO frames(ts,F,L,RT,RN,AX,AY,AZ,P,R,LUX) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                    (telemetry["ts"], telemetry["F"], telemetry["L"], telemetry["RT"], telemetry["RN"],
                     telemetry["AX"], telemetry["AY"], telemetry["AZ"], telemetry["P"], telemetry["R"], telemetry["LUX"])
                )
        except Exception as e:
            print("[存库] 失败", e)

    engine.on_telemetry(telemetry)
    return {"ok": True, "n": n}


@app.get("/data")
async def telemetry_get():
    """网页拉最新一帧，带新鲜度和在线判断"""
    age = round(time.time() - telemetry["ts"], 2) if telemetry["ts"] else -1
    return {**telemetry, "age": age, "online": 0 <= age < 3}


# HTML 不缓存：改了立刻生效，否则浏览器会用旧页面
@app.middleware("http")
async def no_cache_html(request: Request, call_next):
    response = await call_next(request)
    pth = request.url.path
    if pth.endswith(".html") or pth.endswith("/"):
        response.headers["Cache-Control"] = "no-cache, must-revalidate"
    return response


@app.get("/", response_class=HTMLResponse)
async def index():
    return HTML


HTML = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0D1117">
<title>知途 ZHI TU · 实时识别</title>
<style>
  :root{
    --bg:#0D1117; --card:#151B24; --fill:#1B2330;
    --line:#232C3A; --line-hard:#2E3949;
    --tx:#F0F3F8; --tx2:#A8B3C4; --tx3:#7B8799; --tx4:#566171;
    --amber:#FF8A3D; --amber-2:#FFB073; --amber-dim:#2A1B12;
    --green:#3DDC97; --warn:#FFC53D; --blue:#5B9DFF; --red:#FF5C5C;
    --r:16px;
    --font:"PingFang SC","Microsoft YaHei UI","Microsoft YaHei","Noto Sans SC",system-ui,sans-serif;
    --mono:ui-monospace,"SFMono-Regular",Consolas,Menlo,monospace;
  }
  *{box-sizing:border-box;}
  body{margin:0;background:var(--bg);color:var(--tx);font-family:var(--font);
       -webkit-font-smoothing:antialiased;line-height:1.6;min-height:100vh;
       background-image:radial-gradient(ellipse 70% 50% at 50% -10%,rgba(255,138,61,.10),transparent 70%),
                        linear-gradient(rgba(255,255,255,.018) 1px,transparent 1px),
                        linear-gradient(90deg,rgba(255,255,255,.018) 1px,transparent 1px);
       background-size:auto,44px 44px,44px 44px;}
  .wrap{max-width:1040px;margin:0 auto;padding:0 24px 44px;}
  @media(min-width:721px) and (min-height:720px){
    .wrap{min-height:100vh;display:flex;flex-direction:column;justify-content:center;}
  }
  header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;
         padding:22px 0 18px;border-bottom:1px solid var(--line);margin-bottom:22px;}
  .mark{width:34px;height:34px;border-radius:10px;
        background:linear-gradient(135deg,var(--amber),#FF6A2B);
        color:#fff;display:flex;align-items:center;justify-content:center;
        font-size:17px;font-weight:700;flex:none;
        box-shadow:0 0 22px rgba(255,138,61,.35);}
  .brand{font-size:18px;font-weight:600;letter-spacing:.02em;}
  .brand em{font-style:normal;font-size:10px;color:var(--tx4);
            letter-spacing:.18em;margin-left:9px;}
  .sp{flex:1;}
  .state{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--tx2);
         background:var(--card);border:1px solid var(--line);border-radius:99px;
         padding:7px 14px;}
  .dot{width:8px;height:8px;border-radius:50%;background:var(--tx4);flex:none;}
  .state[data-on="1"] .dot{background:var(--green);box-shadow:0 0 10px var(--green);
                           animation:pulse 2s ease-in-out infinite;}
  .state[data-on="0"] .dot{background:var(--warn);box-shadow:0 0 10px rgba(255,197,61,.6);}
  @keyframes pulse{0%,100%{opacity:1;}50%{opacity:.45;}}
  .model{font-size:11px;color:var(--tx3);font-family:var(--mono);}
  .sub{font-size:12px;color:var(--tx3);margin:-8px 0 22px;}
  .sub code{color:var(--amber-2);font-family:var(--mono);}
  .grid{display:grid;grid-template-columns:1.2fr 1fr;gap:18px;}
  .main{position:relative;overflow:hidden;
        background:linear-gradient(145deg,var(--amber-dim),var(--card) 70%);
        border:1px solid rgba(255,138,61,.28);
        border-radius:var(--r);padding:30px 32px 26px;min-height:264px;
        display:flex;flex-direction:column;
        box-shadow:0 8px 40px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.04);}
  .main::before{content:"";position:absolute;top:-60px;right:-60px;width:220px;height:220px;
        background:radial-gradient(circle,rgba(255,138,61,.16),transparent 70%);pointer-events:none;}
  .k{font-size:11px;letter-spacing:.16em;color:var(--tx3);text-transform:uppercase;}
  .result{font-size:clamp(42px,8vw,72px);font-weight:700;line-height:1.1;
          margin:16px 0 6px;color:var(--amber);letter-spacing:-.02em;
          text-shadow:0 0 32px rgba(255,138,61,.35);}
  .result.N{color:var(--tx2);text-shadow:none;}
  .code{font-family:var(--mono);font-size:12px;color:var(--amber-2);letter-spacing:.08em;}
  .code.N{color:var(--tx3);}
  .conf{margin-top:auto;padding-top:24px;}
  .conf-top{display:flex;justify-content:space-between;font-size:12px;
            color:var(--tx2);margin-bottom:9px;}
  .bar{height:8px;background:rgba(255,138,61,.14);border-radius:99px;overflow:hidden;}
  .bar > i{display:block;height:100%;width:0;
           background:linear-gradient(90deg,var(--amber),var(--amber-2));
           border-radius:99px;transition:width .35s ease;box-shadow:0 0 12px rgba(255,138,61,.5);}
  .side{display:flex;flex-direction:column;gap:18px;}
  .cell{flex:1;background:linear-gradient(145deg,var(--card),var(--fill));
        border:1px solid var(--line);border-radius:var(--r);padding:18px 22px;
        display:flex;flex-direction:column;justify-content:center;
        box-shadow:0 4px 20px rgba(0,0,0,.18);}
  .cell .k{font-size:11px;letter-spacing:.1em;}
  .num{font-family:var(--mono);font-size:30px;font-weight:600;
       font-variant-numeric:tabular-nums;margin-top:4px;letter-spacing:-.01em;
       color:var(--tx);}
  .num small{font-size:13px;font-weight:400;color:var(--tx3);margin-left:4px;}
  .trend{background:var(--card);border:1px solid var(--line);border-radius:var(--r);
         padding:20px 24px 18px;margin-top:18px;
         box-shadow:0 4px 20px rgba(0,0,0,.18);}
  .trend-head{display:flex;justify-content:space-between;align-items:baseline;
              gap:12px;flex-wrap:wrap;margin-bottom:16px;}
  .trend-head .k{font-size:12px;letter-spacing:.06em;}
  .note{font-size:11px;color:var(--tx4);}
  .bars{display:flex;align-items:flex-end;gap:5px;height:52px;}
  .bars i{flex:1;min-width:4px;height:8px;border-radius:3px;background:var(--line-hard);
          transition:height .3s ease,background .3s ease;}
  .bars i.P{background:var(--amber);box-shadow:0 0 10px rgba(255,138,61,.4);}
  .bars i.V{background:var(--blue);box-shadow:0 0 10px rgba(91,157,255,.4);}
  .bars i.L{background:var(--red);box-shadow:0 0 10px rgba(255,92,92,.4);}
  .bars i.N{background:#39424F;}
  .foot{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;
        font-size:11px;color:var(--tx4);margin-top:16px;
        border-top:1px solid var(--line);padding-top:14px;}
  .foot code{color:var(--tx3);font-family:var(--mono);}
  .banner{display:none;margin-top:18px;background:#2A2415;border:1px solid #5A4A1E;
          border-radius:10px;padding:12px 16px;font-size:12px;color:var(--warn);}
  .banner.show{display:block;}
  @media(max-width:720px){.grid{grid-template-columns:1fr;}.main{min-height:220px;}}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <span class="mark">途</span>
    <span class="brand">知途<em>ZHI TU · 实时识别</em></span>
    <span class="sp"></span>
    <span class="state" id="state" data-on="0"><span class="dot"></span><span id="stateText">连接中</span></span>
    <span class="model" id="model">—</span>
  </header>

  <p class="sub">ESP32-CAM 拍照 → 服务端 YOLO 识别（型号见右上角）→ 网页展示。数据来自 <code>/latest</code>，每 800ms 刷新。</p>

  <div class="grid">
    <section class="main">
      <div class="k">当前识别</div>
      <div class="result N" id="result">等待数据</div>
      <div class="code N" id="code">—</div>
      <div class="conf">
        <div class="conf-top"><span>置信度</span><span id="confText">—</span></div>
        <div class="bar"><i id="confBar"></i></div>
      </div>
    </section>

    <div class="side">
      <div class="cell"><div class="k">推理耗时</div><div class="num" id="ms">—<small>ms</small></div></div>
      <div class="cell"><div class="k">累计帧数</div><div class="num" id="count">—</div></div>
      <div class="cell"><div class="k">最后更新（UTC）</div><div class="num" id="time">—</div></div>
    </div>
  </div>

  <section class="trend">
    <div class="trend-head">
      <span class="k">最近 20 帧识别分布</span>
      <span class="note">仅本页浏览器本地记录 · 刷新页面即清空 · 非服务器历史</span>
    </div>
    <div class="bars" id="bars"></div>
  </section>

  <div class="banner" id="banner">等待设备 · 当前显示最后已知结果</div>

  <div class="foot">
    <span>知途 · AI 引路杖课程作品</span>
    <span>状态以服务器 <code>/latest</code> 的 count 是否递增为准</span>
  </div>
</div>
<script>
(function(){
  var NAME = {P:"PERSON · 人", V:"VEHICLE · 车", L:"TRAFFIC LIGHT · 红绿灯", N:"NONE · 无障碍物"};
  var H    = {P:34, V:26, L:30, N:12};
  var $ = function(id){ return document.getElementById(id); };
  var lastCount = null, lastSeen = 0, sawNew = false, hist = [];
  var ONLINE_MS = 10000;

  var bars = $("bars");
  for (var i=0;i<20;i++) bars.appendChild(document.createElement("i"));
  var slots = bars.children;

  function setOnline(on, text){
    $("state").dataset.on = on ? "1" : "0";
    $("stateText").textContent = text;
    $("banner").className = on ? "banner" : "banner show";
  }

  function drawHist(){
    for (var j=0;j<20;j++){
      var c = hist[j];
      slots[j].className = c || "";
      slots[j].style.height = c ? (H[c] + "px") : "8px";
      slots[j].title = c ? (NAME[c] || c) : "";
    }
  }

  function paint(d, online){
    var code = (d.code in NAME) ? d.code : "N";
    $("result").textContent = d.label || "—";
    $("result").className = "result " + code;
    $("code").textContent = NAME[code];
    $("code").className = "code " + code;
    var pct = Math.round((Number(d.conf)||0)*100);
    $("confText").textContent = pct + "%";
    $("confBar").style.width = pct + "%";
    $("ms").innerHTML = (d.ms==null?"—":d.ms) + "<small>ms</small>";
    $("count").textContent = d.count==null?"—":d.count;
    $("time").textContent = d.time || "—";
    $("model").textContent = d.model || "—";
    setOnline(online, online ? "实时 · 已连接" : "等待设备");
    drawHist();
  }

  async function poll(){
    try {
      var r = await fetch("/latest", {cache:"no-store"});
      var d = await r.json();
      var c = Number(d.count)||0;
      if (lastCount === null){
        lastCount = c;
        hist.push(d.code || "N");
      }
      else if (c !== lastCount){
        lastCount = c; lastSeen = Date.now(); sawNew = true;
        hist.push(d.code || "N");
        if (hist.length > 20) hist.shift();
      }
      var online = sawNew && (Date.now() - lastSeen < ONLINE_MS);
      paint(d, online);
    } catch(e){
      setOnline(false, "无法连接服务器");
      $("banner").textContent = "无法连接服务器 · 当前显示最后已知结果";
    }
  }
  poll();
  setInterval(poll, 800);
})();
</script>
</body>
</html>
"""


# ---------- 数据库 ----------
DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "zhitu.db")
SAVE_INTERVAL = 10.0
_last_save = 0.0


def db():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with db() as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS frames (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts REAL NOT NULL,
            F INTEGER, L INTEGER, RT INTEGER, RN INTEGER,
            AX REAL, AY REAL, AZ REAL, P REAL, R REAL, LUX INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_frames_ts ON frames(ts);
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            phone TEXT UNIQUE NOT NULL,
            name TEXT,
            role TEXT DEFAULT 'user',
            created REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS accounts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            account TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            username TEXT,
            role TEXT DEFAULT 'user',
            created REAL NOT NULL
        );
        """)
    print(f"[数据库] {DB_PATH}")


init_db()

DEMO_CODE = "0000"


def pw_hash(pw: str) -> str:
    return hashlib.sha256(pw.encode("utf-8")).hexdigest()


@app.post("/register")
async def register(request: Request):
    """注册：账号 + 密码 + 用户名 + 角色

    历史接口：2026-11 网页换成纯前端账号（web/assets/js/auth.js 存 localStorage）
    后，网页已不再调用本接口，accounts 表也不再由网页写入。
    保留是为了兼容旧客户端和已有的 SQLite 数据；删掉不影响网页运行。
    """
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"ok": False, "error": "请求格式不对"}, status_code=400)

    account  = str(body.get("account", "")).strip()
    password = str(body.get("password", ""))
    username = str(body.get("username", "")).strip()
    role     = str(body.get("role", "user")).strip()

    if len(account) < 3:
        return JSONResponse({"ok": False, "error": "账号至少 3 位"}, status_code=400)
    if len(password) < 6:
        return JSONResponse({"ok": False, "error": "密码至少 6 位"}, status_code=400)
    if not username:
        return JSONResponse({"ok": False, "error": "用户名不能为空"}, status_code=400)
    if role not in ("user", "guardian"):
        return JSONResponse({"ok": False, "error": "角色只能是使用者或家属"}, status_code=400)

    try:
        with db() as c:
            c.execute(
                "INSERT INTO accounts(account, password, username, role, created) VALUES(?,?,?,?,?)",
                (account, pw_hash(password), username, role, time.time())
            )
            row = c.execute("SELECT * FROM accounts WHERE account=?", (account,)).fetchone()
    except sqlite3.IntegrityError:
        return JSONResponse({"ok": False, "error": "这个账号已经被注册了"}, status_code=409)

    user = {k: row[k] for k in ("id", "account", "username", "role", "created")}
    return {"ok": True, "token": secrets.token_hex(16), "user": user}


@app.post("/login")
async def login(request: Request):
    """登录：账号 + 密码（历史接口，网页已改用纯前端 auth.js，见 /register 注释）"""
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"ok": False, "error": "请求格式不对"}, status_code=400)

    account  = str(body.get("account", "")).strip()
    password = str(body.get("password", ""))

    if not account or not password:
        return JSONResponse({"ok": False, "error": "账号和密码都要填"}, status_code=400)

    with db() as c:
        row = c.execute(
            "SELECT * FROM accounts WHERE account=? AND password=?",
            (account, pw_hash(password))
        ).fetchone()

    if not row:
        return JSONResponse({"ok": False, "error": "账号或密码不对"}, status_code=401)

    user = {k: row[k] for k in ("id", "account", "username", "role", "created")}
    return {"ok": True, "token": secrets.token_hex(16), "user": user}


@app.get("/history")
async def history(hours: int = 24, limit: int = 500):
    since = time.time() - hours * 3600
    with db() as c:
        rows = c.execute(
            "SELECT * FROM frames WHERE ts >= ? ORDER BY ts DESC LIMIT ?",
            (since, min(limit, 5000))
        ).fetchall()
    return {"count": len(rows), "frames": [dict(r) for r in rows]}


@app.get("/stats")
async def stats():
    now = time.time()
    with db() as c:
        total = c.execute("SELECT COUNT(*) FROM frames").fetchone()[0]
        today = c.execute("SELECT COUNT(*) FROM frames WHERE ts >= ?", (now - 86400,)).fetchone()[0]
        users = c.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        near = c.execute(
            "SELECT COUNT(*) FROM frames WHERE ts >= ? AND (F BETWEEN 1 AND 40 OR L BETWEEN 1 AND 40 OR RT BETWEEN 1 AND 40)",
            (now - 86400,)
        ).fetchone()[0]
    return {"total_frames": total, "today_frames": today, "users": users, "near_today": near}


@app.get("/export.csv")
async def export_csv(hours: int = 24):
    since = time.time() - hours * 3600
    with db() as c:
        rows = c.execute("SELECT * FROM frames WHERE ts >= ? ORDER BY ts", (since,)).fetchall()
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["时间", "前方cm", "左侧cm", "右侧cm", "俯仰", "右侧倾", "光照"])
    for r in rows:
        w.writerow([
            datetime.fromtimestamp(r["ts"]).strftime("%Y-%m-%d %H:%M:%S"),
            r["F"], r["L"], r["RT"],
            round(r["P"], 1), round(r["R"], 1), r["LUX"]
        ])
    return HTMLResponse(
        content=out.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="zhitu_{int(time.time())}.csv"'}
    )


# 挂载网页目录（存在才挂，不存在不影响服务）
if os.path.isdir("web"):
    app.mount("/web", StaticFiles(directory="web", html=True), name="web")
    print("[网页] 已挂载 http://0.0.0.0:8001/web/")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
