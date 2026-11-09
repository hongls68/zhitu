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
