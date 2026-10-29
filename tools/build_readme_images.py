# -*- coding: utf-8 -*-
"""生成 README 配图（SVG → PNG）"""
import os, subprocess, textwrap

HERE = os.path.dirname(os.path.abspath(__file__))
OUT  = os.path.join(HERE, "..", "docs", "images")
os.makedirs(OUT, exist_ok=True)

TEAL      = "#0B6E6E"
TEAL_MID  = "#148F8F"
TEAL_LITE = "#5AC4C4"
TEAL_PALE = "#D8ECEC"
TEAL_BG   = "#F2F9F9"
ORANGE    = "#D97A2B"
ORANGE_PALE = "#FCF0E4"
INK       = "#242424"
INK_2     = "#555555"
INK_3     = "#888888"
GREY_BG   = "#F7F7F7"
GREY_LINE = "#E5E5E5"
RED       = "#C0392B"
WHITE     = "#FFFFFF"

FONT = "Microsoft YaHei, PingFang SC, sans-serif"

SVGS = {}

# ============================================================
# 1. HERO — 顶部主图 1200 x 380
# ============================================================
SVGS["hero"] = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="380" viewBox="0 0 1200 380">
<defs>
  <linearGradient id="g1" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="{TEAL}"/>
    <stop offset="100%" stop-color="{TEAL_LITE}"/>
  </linearGradient>
  <linearGradient id="bar" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0%" stop-color="{TEAL}"/>
    <stop offset="55%" stop-color="{TEAL_LITE}"/>
    <stop offset="100%" stop-color="{ORANGE}"/>
  </linearGradient>
</defs>

<rect width="1200" height="380" fill="{WHITE}"/>

<!-- 右上装饰 -->
<circle cx="1090" cy="70" r="210" fill="url(#g1)" opacity="0.07"/>
<circle cx="1090" cy="70" r="140" fill="url(#g1)" opacity="0.06"/>
<circle cx="1090" cy="70" r="72" fill="url(#g1)" opacity="0.05"/>

<!-- 顶部彩条 -->
<rect x="70" y="52" width="1060" height="4" rx="2" fill="url(#bar)"/>

<!-- 主标题 -->
<text x="70" y="165" font-family="{FONT}" font-size="86" font-weight="bold" fill="{INK}" letter-spacing="-2">知途</text>
<circle cx="253" cy="137" r="9" fill="{TEAL_LITE}"/>
<text x="278" y="165" font-family="{FONT}" font-size="40" font-weight="bold" fill="{TEAL}" letter-spacing="1">AI 引路杖</text>

<!-- 副标题 -->
<text x="72" y="215" font-family="{FONT}" font-size="25" font-weight="bold" fill="{INK}">路，在手上。</text>
<text x="72" y="256" font-family="{FONT}" font-size="16" fill="{INK_3}" letter-spacing="0.5">给视障者的智能盲杖 · 用振动节奏告诉使用者：障碍在哪，还有几秒撞上</text>

<!-- 三个数据 -->
<g transform="translate(70, 300)">
  <text x="0" y="0" font-family="{FONT}" font-size="30" font-weight="bold" fill="{TEAL}">3</text>
  <text x="24" y="0" font-family="{FONT}" font-size="14" fill="{INK_3}">路超声波</text>

  <text x="180" y="0" font-family="{FONT}" font-size="30" font-weight="bold" fill="{TEAL_MID}">120</text>
  <text x="238" y="0" font-family="{FONT}" font-size="14" fill="{INK_3}">ms 一轮</text>

  <text x="380" y="0" font-family="{FONT}" font-size="30" font-weight="bold" fill="{ORANGE}">0</text>
  <text x="402" y="0" font-family="{FONT}" font-size="14" fill="{INK_3}">网络依赖</text>

  <text x="560" y="0" font-family="{FONT}" font-size="30" font-weight="bold" fill="{TEAL_MID}">340</text>
  <text x="618" y="0" font-family="{FONT}" font-size="14" fill="{INK_3}">元成本</text>
</g>

<!-- 右下：人形测量示意 -->
<g transform="translate(880, 90)" opacity="0.85">
  <line x1="0" y1="0" x2="230" y2="0" stroke="{TEAL_PALE}" stroke-width="2"/>
  <circle cx="0" cy="0" r="5" fill="{ORANGE}"/>
  <text x="14" y="5" font-family="Arial" font-size="11" fill="{INK_3}" letter-spacing="1.5">HEAD</text>

  <line x1="0" y1="62" x2="200" y2="62" stroke="{TEAL_PALE}" stroke-width="2"/>
  <circle cx="0" cy="62" r="5" fill="{TEAL_LITE}"/>
  <text x="14" y="67" font-family="Arial" font-size="11" fill="{INK_3}" letter-spacing="1.5">SHOULDER</text>

  <line x1="0" y1="124" x2="170" y2="124" stroke="{TEAL_PALE}" stroke-width="2"/>
  <circle cx="0" cy="124" r="5" fill="{TEAL_LITE}"/>
  <text x="14" y="129" font-family="Arial" font-size="11" fill="{INK_3}" letter-spacing="1.5">WAIST</text>

  <line x1="0" y1="186" x2="230" y2="186" stroke="{TEAL_PALE}" stroke-width="2"/>
  <circle cx="0" cy="186" r="5" fill="{TEAL_LITE}"/>
  <text x="14" y="191" font-family="Arial" font-size="11" fill="{INK_3}" letter-spacing="1.5">HIP</text>

  <line x1="0" y1="0" x2="0" y2="186" stroke="{TEAL_PALE}" stroke-width="1" stroke-dasharray="3 4"/>
</g>
</svg>'''

# ============================================================
# 2. CARDS — 四张功能卡 1200 x 260
# ============================================================
def card(x, color, emoji, title, l1, l2):
    return f'''
<g transform="translate({x}, 20)">
  <rect x="0" y="0" width="272" height="215" rx="16" fill="{WHITE}" stroke="{GREY_LINE}" stroke-width="1.5"/>
  <rect x="0" y="0" width="272" height="6" rx="3" fill="{color}"/>
  <text x="24" y="66" font-family="Arial" font-size="34">{emoji}</text>
  <text x="24" y="112" font-family="{FONT}" font-size="19" font-weight="bold" fill="{INK}">{title}</text>
  <text x="24" y="150" font-family="{FONT}" font-size="13" fill="{INK_2}">{l1}</text>
  <text x="24" y="176" font-family="{FONT}" font-size="13" fill="{INK_3}">{l2}</text>
</g>'''

SVGS["cards"] = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="255" viewBox="0 0 1200 255">
<defs>
  <filter id="sh" x="-20%" y="-20%" width="140%" height="150%">
    <feDropShadow dx="0" dy="3" stdDeviation="7" flood-color="#000" flood-opacity="0.06"/>
  </filter>
</defs>
<rect width="1200" height="255" fill="{WHITE}"/>
<g filter="url(#sh)">{card(24,  TEAL,      "🎯", "3 路超声波", "前 / 左 / 右", "40ms 轮询一路")}</g>
<g filter="url(#sh)">{card(316, TEAL_MID,  "⏱", "TTC 预测",   "算还有几秒撞上", "不是还剩几米")}</g>
<g filter="url(#sh)">{card(608, ORANGE,    "📳", "触觉编码",   "左哒哒 · 右哒——", "节奏说方向")}</g>
<g filter="url(#sh)">{card(900, RED,       "🔌", "断网可用",   "安全判断 100% 本地", "不依赖 WiFi")}</g>
</svg>'''

# ============================================================
# 3. RHYTHM — 三种节奏波形 1200 x 320
# ============================================================
def wave(y, label, segs, note, color):
    """segs = [(x, w, on)]"""
    parts = []
    for x, w, on in segs:
        parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="26" rx="4" fill="{color if on else TEAL_PALE}"/>')
    return f'''
<text x="24" y="{y + 19}" font-family="{FONT}" font-size="15" font-weight="bold" fill="{color}">{label}</text>
<g transform="translate(150, 0)">{"".join(parts)}</g>
<text x="830" y="{y + 19}" font-family="{FONT}" font-size="13" fill="{INK_3}">{note}</text>'''

SVGS["rhythm"] = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="330" viewBox="0 0 1200 330">
<rect width="1200" height="330" fill="{WHITE}"/>

<!-- 时间轴 -->
<g opacity="0.5">
  <line x1="150" y1="290" x2="670" y2="290" stroke="{GREY_LINE}" stroke-width="1"/>
  <text x="150" y="308" font-family="Arial" font-size="10" fill="{INK_3}">0</text>
  <text x="280" y="308" font-family="Arial" font-size="10" fill="{INK_3}">100</text>
  <text x="410" y="308" font-family="Arial" font-size="10" fill="{INK_3}">200</text>
  <text x="540" y="308" font-family="Arial" font-size="10" fill="{INK_3}">300</text>
  <text x="670" y="308" font-family="Arial" font-size="10" fill="{INK_3}">ms</text>
</g>

<text x="24" y="42" font-family="{FONT}" font-size="20" font-weight="bold" fill="{INK}">方位 → 节奏形状</text>

{wave(70,  "左侧",  [(0, 90, 1), (90, 90, 0), (180, 90, 1), (270, 140, 0)], "哒 - 哒      90 / 90 / 90 ms", TEAL_MID)}
{wave(140, "右侧",  [(0, 260, 1), (260, 120, 0)], "哒 ——      260 ms 一声长的", ORANGE)}
{wave(210, "正前方", [(0, 70, 1), (70, 70, 0), (140, 70, 1), (210, 70, 0), (280, 70, 1), (350, 70, 0), (420, 70, 1), (490, 70, 0), (560, 70, 1)], "哒哒哒     70ms × 5 急促连击", RED)}
</svg>'''

# ============================================================
# 4. ARCH — 技术架构 1200 x 300
# ============================================================
def box(x, color, name, lines):
    body = "".join(
        f'<text x="20" y="{58 + i * 20}" font-family="{FONT}" font-size="11.5" fill="{INK_2}">{t}</text>'
        for i, t in enumerate(lines)
    )
    return f'''
<g transform="translate({x}, 60)">
  <rect x="0" y="0" width="230" height="150" rx="12" fill="{WHITE}" stroke="{color}" stroke-width="1.5"/>
  <rect x="0" y="0" width="230" height="5" rx="2.5" fill="{color}"/>
  <text x="20" y="38" font-family="{FONT}" font-size="14" font-weight="bold" fill="{color}">{name}</text>
  {body}
</g>'''

def arr(x):
    return f'''<g transform="translate({x}, 135)">
  <line x1="0" y1="0" x2="26" y2="0" stroke="{TEAL_LITE}" stroke-width="2"/>
  <polygon points="26,-4 34,0 26,4" fill="{TEAL_LITE}"/>
</g>'''

SVGS["arch"] = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300" viewBox="0 0 1200 300">
<rect width="1200" height="300" fill="{WHITE}"/>
<text x="24" y="34" font-family="{FONT}" font-size="20" font-weight="bold" fill="{INK}">本地闭环 + 云端增强</text>
{box(24,  TEAL,      "拐杖端",  ["Arduino Uno", "三路超声 40ms 轮询", "TTC 分档 · 振动输出", "摔倒 · 握持 · 夜灯"])}
{arr(258)}
{box(296, TEAL_MID,  "通信层",  ["ESP32-CAM", "9600 串口 → WiFi", "HTTP POST 500ms/帧", "断网自动重连"])}
{arr(530)}
{box(568, TEAL_MID,  "服务端",  ["FastAPI + SQLite", "YOLOv8n 推理", "历史每 10s 存一条", "内网穿透"])}
{arr(802)}
{box(840, ORANGE,    "三端网页", ["使用者 / 家属 / 管理", "同一套设计系统", "PWA 可装桌面", "APK 可选"])}

<!-- 底部原则 -->
<g transform="translate(24, 232)">
  <rect x="0" y="0" width="1152" height="44" rx="10" fill="{TEAL_BG}" stroke="{TEAL_PALE}" stroke-width="1"/>
  <text x="20" y="27" font-family="{FONT}" font-size="12.5" fill="{INK_2}">
    <tspan font-weight="bold" fill="{TEAL}">边界原则：</tspan>安全相关（避障、摔倒）100% 在拐杖本地 · AI 只做补充提示，不参与避障决策
  </text>
</g>
</svg>'''

# ============================================================
# 5. METRICS — 实测数据 1200 x 300
# ============================================================
def metric(y, label, value, pct, color, note):
    return f'''
<g transform="translate(24, {y})">
  <text x="0" y="16" font-family="{FONT}" font-size="13" fill="{INK}">{label}</text>
  <rect x="150" y="6" width="600" height="12" rx="6" fill="{GREY_BG}"/>
  <rect x="150" y="6" width="{pct * 6}" height="12" rx="6" fill="{color}"/>
  <text x="768" y="16" font-family="Arial" font-size="13" font-weight="bold" fill="{color}">{value}</text>
  <text x="900" y="16" font-family="{FONT}" font-size="11.5" fill="{INK_3}">{note}</text>
</g>'''

SVGS["metrics"] = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300" viewBox="0 0 1200 300">
<rect width="1200" height="300" fill="{WHITE}"/>
<text x="24" y="34" font-family="{FONT}" font-size="20" font-weight="bold" fill="{INK}">实测数据</text>
<text x="24" y="58" font-family="{FONT}" font-size="12" fill="{INK_3}">2026-10-23 ~ 10-28 · 红豆沙的板子</text>

{metric(82,  "三路超声波", "3–11 cm", 92, TEAL,      "手遮响应 · 全通")}
{metric(128, "光敏阈值",   "400",     52, TEAL_MID,  "亮 690 / 暗 100")}
{metric(174, "握持阈值",   "20000",   68, ORANGE,    "空载 720 / 有手 87k+")}
{metric(220, "摔倒冲击",   "1.81 g",  62, RED,       "阈值 2.5g · 余量 38%")}

<text x="24" y="276" font-family="{FONT}" font-size="11" fill="{INK_3}">注意：光敏阈值因板而异，组员的板子测出 92–151，这块 620–705，差 6 倍。换板必须重测。</text>
</svg>'''


# ============================================================
# 输出
# ============================================================
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
SIZES = {"hero": (1200, 380), "cards": (1200, 255), "rhythm": (1200, 330),
         "arch": (1200, 300), "metrics": (1200, 300)}

for name, svg in SVGS.items():
    svg_path = os.path.join(OUT, name + ".svg")
    png_path = os.path.join(OUT, name + ".png")
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write(svg)

    w, h = SIZES[name]
    subprocess.run([
        EDGE, "--headless=new", "--disable-gpu", "--hide-scrollbars",
        f"--window-size={w},{h}",
        f"--screenshot={png_path}",
        "--default-background-color=FFFFFFFF",
        "file:///" + svg_path.replace("\\", "/"),
    ], capture_output=True, timeout=60)

    ok = os.path.exists(png_path) and os.path.getsize(png_path) > 1000
    print(f"{name:10s} {'OK' if ok else 'FAIL':4s} {os.path.getsize(png_path)//1024 if ok else 0} KB")
