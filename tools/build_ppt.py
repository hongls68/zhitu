# -*- coding: utf-8 -*-
"""知途项目 PPT — 用学校模板重做（高级版式）"""
import copy
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR, MSO_AUTO_SIZE
from pptx.enum.shapes import MSO_SHAPE

TPL = r"D:/APP/xwechat_files/wxid_h87qgaw28tuz22_a26c/msg/file/2026-10/c98e79f716a36d895f5099e1ed145031_425900274510026703_m_2c11cc26b9aee664c60daf26c5cf7ef6.pptx"
OUT = r"C:/Users/user/Desktop/知途/docs/知途_项目汇报.pptx"

TEAL      = RGBColor(0x0B, 0x6E, 0x6E)
TEAL_MID  = RGBColor(0x14, 0x8F, 0x8F)
TEAL_LITE = RGBColor(0x5A, 0xC4, 0xC4)
TEAL_PALE = RGBColor(0xD8, 0xEC, 0xEC)
TEAL_BG   = RGBColor(0xF2, 0xF9, 0xF9)
ORANGE    = RGBColor(0xD9, 0x7A, 0x2B)
ORANGE_PALE = RGBColor(0xFC, 0xF0, 0xE4)
INK       = RGBColor(0x24, 0x24, 0x24)
INK_2     = RGBColor(0x55, 0x55, 0x55)
INK_3     = RGBColor(0x88, 0x88, 0x88)
WHITE     = RGBColor(0xFF, 0xFF, 0xFF)
GREY_BG   = RGBColor(0xF5, 0xF5, 0xF5)
GREY_LINE = RGBColor(0xDD, 0xDD, 0xDD)
RED       = RGBColor(0xC0, 0x39, 0x2B)

FONT_T = "方正大黑简体"
FONT_B = "黑体"

prs = Presentation(TPL)


def dup_content():
    """复制模板第 2 页（白框 + logo），去掉 × 和「内容编辑区」"""
    src = prs.slides[1]
    dst = prs.slides.add_slide(prs.slide_layouts[0])
    for shp in src.shapes:
        if shp.shape_type == 9:                 # LINE = 两条对角线（那个 ×）
            continue
        if shp.has_text_frame and "内容编辑区" in shp.text_frame.text:
            continue
        dst.shapes._spTree.insert_element_before(copy.deepcopy(shp.element), 'p:extLst')
    return dst


def tb(slide, l, t, w, h, text, size, color=INK, bold=False,
       font=FONT_B, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, spacing=None):
    box = slide.shapes.add_textbox(Inches(l), Inches(t), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = True
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.margin_left = 0; tf.margin_right = 0
    tf.margin_top = 0; tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    p = tf.paragraphs[0]
    p.alignment = align
    if spacing:
        p.line_spacing = spacing
    r = p.add_run()
    r.text = text
    r.font.name = font
    r.font.size = Pt(size)
    r.font.color.rgb = color
    r.font.bold = bold
    return box


def block(slide, l, t, w, h, fill, line=None, radius=True):
    shape = MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE
    s = slide.shapes.add_shape(shape, Inches(l), Inches(t), Inches(w), Inches(h))
    s.fill.solid()
    s.fill.fore_color.rgb = fill
    if line:
        s.line.color.rgb = line
        s.line.width = Pt(1)
    else:
        s.line.fill.background()
    s.shadow.inherit = False
    if radius:
        try: s.adjustments[0] = 0.06
        except Exception: pass
    return s


def circle(slide, l, t, d, fill):
    s = slide.shapes.add_shape(MSO_SHAPE.OVAL, Inches(l), Inches(t), Inches(d), Inches(d))
    s.fill.solid(); s.fill.fore_color.rgb = fill
    s.line.fill.background()
    s.shadow.inherit = False
    return s


def arrow(slide, x1, y1, x2, y2, color=TEAL_LITE, width=1.5):
    ln = slide.shapes.add_connector(1, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    ln.line.color.rgb = color
    ln.line.width = Pt(width)
    return ln


def page_head(slide, no, title, subtitle=None):
    block(slide, 0.95, 0.98, 0.62, 0.62, TEAL)
    tb(slide, 0.95, 0.98, 0.62, 0.62, no, 15, WHITE, True, font="Arial",
       align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
    tb(slide, 1.75, 0.92, 9.6, 0.55, title, 24, TEAL, True, font=FONT_T)
    if subtitle:
        tb(slide, 1.78, 1.5, 10.6, 0.35, subtitle, 12.5, INK_3)


def page_no(slide, n):
    tb(slide, 12.4, 7.12, 0.55, 0.3, f"{n:02d}", 11, TEAL_LITE, True,
       font="Arial", align=PP_ALIGN.RIGHT)


# ============================================================
# 1. 封面（保留「职技融通」）
# ============================================================
s1 = prs.slides[0]
for shp in s1.shapes:
    if shp.has_text_frame and "AI" in shp.text_frame.text:
        tf = shp.text_frame
        for para in list(tf.paragraphs):
            for r in list(para.runs):
                r._r.getparent().remove(r._r)

        p0 = tf.paragraphs[0]
        r0 = p0.add_run()
        r0.text = "职技融通 · 知途 AI 引路杖"
        r0.font.name = FONT_T
        r0.font.size = Pt(42)
        r0.font.bold = True
        r0.font.color.rgb = WHITE

        p1 = tf.add_paragraph()
        p1.space_before = Pt(16)
        r1 = p1.add_run()
        r1.text = "一根会用手掌说话的智能盲杖"
        r1.font.name = FONT_B
        r1.font.size = Pt(22)
        r1.font.color.rgb = RGBColor(0xD6, 0xEE, 0xEE)

        p2 = tf.add_paragraph()
        p2.space_before = Pt(38)
        r2 = p2.add_run()
        r2.text = "AI 交互课程 · 产品原型 v1.0"
        r2.font.name = FONT_B
        r2.font.size = Pt(14)
        r2.font.color.rgb = RGBColor(0xA8, 0xD4, 0xD4)
        break

# ============================================================
# 2. 目录
# ============================================================
s = dup_content()
tb(s, 0.98, 1.12, 4, 0.55, "目 录", 30, TEAL, True, font=FONT_T)
tb(s, 1.0, 1.72, 4, 0.3, "CONTENTS", 11, TEAL_LITE, font="Arial")

items = [
    ("01", "项目简介", "一根会用手掌说话的盲杖"),
    ("02", "行业痛点", "撞上了才知道前面有东西"),
    ("03", "核心优势", "断网可用 · TTC 预测 · 双通道分离"),
    ("04", "应用价值", "三类用户，三个视角"),
    ("05", "参展可行性", "成本、演示、验证"),
]
y = 2.42
for no, t, d in items:
    tb(s, 1.0, y, 0.65, 0.4, no, 20, TEAL_LITE, True, font="Arial")
    tb(s, 1.78, y - 0.04, 3.2, 0.4, t, 17, INK, True)
    tb(s, 5.0, y + 0.02, 6.0, 0.4, d, 12, INK_3)
    y += 0.82
page_no(s, 2)

# ============================================================
# 3. 项目简介（数字卡）
# ============================================================
s = dup_content()
page_head(s, "01", "项目简介",
          "三路超声波探障，用手掌的振动节奏告诉使用者：障碍在哪、还有几秒撞上")

cards = [
    ("3", "路超声波", "前 / 左 / 右", TEAL),
    ("120", "ms 一轮", "三路轮询", TEAL_MID),
    ("0", "网络依赖", "断网可用", ORANGE),
    ("340", "元物料成本", "两块现成板", TEAL_MID),
]
x = 0.98
for num, unit, note, color in cards:
    block(s, x, 2.32, 2.85, 1.85, TEAL_BG, TEAL_PALE)
    tb(s, x, 2.48, 2.85, 0.8, num, 40, color, True, font="Arial", align=PP_ALIGN.CENTER)
    tb(s, x, 3.3, 2.85, 0.32, unit, 13, INK, True, align=PP_ALIGN.CENTER)
    tb(s, x, 3.68, 2.85, 0.3, note, 11, INK_3, align=PP_ALIGN.CENTER)
    x += 3.05

tb(s, 0.98, 4.55, 11.75, 1.0,
   "避障、摔倒检测、握持感知、夜间警示全部在拐杖本地完成；\n"
   "AI 视觉识别作为补充，通过蜂鸣通道提示「前面是人 / 车 / 红绿灯」。",
   14, INK_2, spacing=1.7)
page_no(s, 3)

# ============================================================
# 4. 行业痛点（左右对比）
# ============================================================
s = dup_content()
page_head(s, "02", "行业痛点",
          "真正让人不敢出门的，不是撞那一下，是「不知道下一秒会不会撞」")

block(s, 0.98, 2.32, 5.7, 3.4, GREY_BG, GREY_LINE)
tb(s, 1.3, 2.58, 5.1, 0.4, "传统盲杖", 17, INK_3, True)
tb(s, 1.3, 3.1, 5.1, 2.3,
   "只能被动碰撞\n\n撞上了，才知道前面有障碍\n\n每一次出门都是未知", 13, INK_3, spacing=1.6)

block(s, 7.05, 2.32, 5.7, 3.4, TEAL_BG, TEAL_LITE)
tb(s, 7.37, 2.58, 5.1, 0.4, "知途 AI 引路杖", 17, TEAL, True)
tb(s, 7.37, 3.1, 5.1, 2.3,
   "提前告知\n\n障碍在哪、还有几秒撞上\n\n出门前就知道路是安全的", 13, INK, spacing=1.6)

arrow(s, 6.78, 4.02, 6.98, 4.02, TEAL_MID, 2.5)

tb(s, 0.98, 6.0, 11.75, 0.55,
   "中国视障人群约 1700 万，其中老年低视力占多数 —— 他们能看见一点但看不清细节，普通盲杖帮不上，智能设备又太贵。",
   12.5, ORANGE, spacing=1.5)
page_no(s, 4)

# ============================================================
# 5. 核心优势一（断网可用）
# ============================================================
s = dup_content()
page_head(s, "03", "核心优势一 · 断网可用", "安全相关的判断 100% 本地闭环")

block(s, 0.98, 2.3, 11.75, 1.0, TEAL)
tb(s, 1.3, 2.3, 11.1, 1.0, "断网了，它还是一根能用的盲杖", 26, WHITE, True,
   font=FONT_T, anchor=MSO_ANCHOR.MIDDLE)

points = [
    ("本地完成", "避障、摔倒、握持、夜灯\n全部在 Uno 上跑"),
    ("不依赖", "不需要网络\n不需要手机\n不需要服务器"),
    ("对比", "多数智能拐杖把判断放云端\n网络一断就变普通棍子"),
]
x = 0.98
for title, desc in points:
    block(s, x, 3.6, 3.75, 2.35, TEAL_BG, TEAL_PALE)
    circle(s, x + 0.26, 3.86, 0.15, TEAL_MID)
    tb(s, x + 0.56, 3.78, 2.9, 0.35, title, 14, TEAL, True)
    tb(s, x + 0.28, 4.32, 3.2, 1.45, desc, 12, INK_2, spacing=1.7)
    x += 4.0
page_no(s, 5)

# ============================================================
# 6. 核心优势二（TTC）
# ============================================================
s = dup_content()
page_head(s, "03", "核心优势二 · TTC 预测",
          "算「还有几秒撞上」，不是「还剩几米」")

block(s, 0.98, 2.28, 11.75, 0.7, TEAL_BG, TEAL_PALE)
tb(s, 0.98, 2.28, 11.75, 0.7,
   "TTC  =  当前距离  ÷  接近速度        （剩余碰撞时间，秒）",
   15, TEAL, True, font="Arial", align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)

tiers = [
    ("慢", "TTC > 1.5 s", "1.2 秒一组", TEAL_MID),
    ("中", "0.8 – 1.5 s", "0.6 秒一组", ORANGE),
    ("急", "TTC < 0.8 s", "0.25 秒一组 + 蜂鸣", RED),
]
x = 0.98
for name, cond, rhythm, color in tiers:
    block(s, x, 3.2, 3.75, 1.72, WHITE, color)
    block(s, x, 3.2, 0.12, 1.72, color, radius=False)
    tb(s, x + 0.35, 3.36, 1.0, 0.55, name, 24, color, True, font=FONT_T)
    tb(s, x + 1.22, 3.45, 2.4, 0.35, cond, 13, INK, True, font="Arial")
    tb(s, x + 0.35, 4.05, 3.2, 0.35, rhythm, 12, INK_2)
    x += 4.0

tb(s, 0.98, 5.2, 11.75, 0.75,
   "同时保留距离兜底（150 / 80 / 40 cm），两套取更急的那个 —— 因为站着不动时接近速度是 0，TTC 是无穷大。",
   12.5, INK_3, spacing=1.5)
page_no(s, 6)

# ============================================================
# 7. 核心优势三（双通道）
# ============================================================
s = dup_content()
page_head(s, "03", "核心优势三 · 双通道分离",
          "振动管障碍，声音管认人 —— 两种信息走两种感官，永远不打架")

block(s, 0.98, 2.35, 5.7, 2.0, TEAL_BG, TEAL_LITE)
tb(s, 1.3, 2.55, 5.1, 0.4, "振动通道", 16, TEAL, True)
tb(s, 1.3, 3.05, 5.1, 1.15,
   "只传超声波避障结果\n用节奏的形状和快慢编码方向与紧急度", 13, INK_2, spacing=1.6)

block(s, 7.05, 2.35, 5.7, 2.0, ORANGE_PALE, RGBColor(0xE8, 0xC4, 0x9A))
tb(s, 7.37, 2.55, 5.1, 0.4, "蜂鸣通道", 16, ORANGE, True)
tb(s, 7.37, 3.05, 5.1, 1.15,
   "只传 AI 识别结果\n「前面是人 / 车 / 红绿灯」", 13, INK_2, spacing=1.6)

block(s, 0.98, 4.65, 11.75, 1.25, GREY_BG, GREY_LINE)
tb(s, 1.3, 4.8, 11.1, 0.35, "冲突处理", 13, INK_3, True)
tb(s, 1.3, 5.2, 11.1, 0.6,
   "避障正在报警时，识别结果缓存 3 秒，等避障解除再补 —— 否则手上在响、耳朵也在响，用户根本分不清哪个更要紧。",
   12.5, INK_2, spacing=1.5)
page_no(s, 7)

# ============================================================
# 8. 应用价值（三栏）
# ============================================================
s = dup_content()
page_head(s, "04", "应用价值",
          "不是一套界面加几个开关，是三套完全不同的信息架构")

roles = [
    ("使用者", "视障者", "「我安全吗」",
     "大字号、高对比、语音优先\n全部用系统读屏的滑动和双击\n不设自定义手势", TEAL),
    ("家属", "付费方", "「他没事吧」",
     "今日轨迹、健康数据、事件记录\n分级授权\n只有紧急情况才推送", ORANGE),
    ("管理者", "运营方", "「数据真实吗」",
     "实时帧率、历史记录\n阈值调参、CSV 导出\n故障可主动注入", TEAL_MID),
]
x = 0.98
for role, who, quote, desc, color in roles:
    block(s, x, 2.3, 3.75, 3.75, WHITE, color)
    block(s, x, 2.3, 3.75, 0.1, color, radius=False)
    tb(s, x + 0.3, 2.55, 3.2, 0.4, role, 18, color, True, font=FONT_T)
    tb(s, x + 0.3, 3.0, 3.2, 0.28, who, 11, INK_3)
    tb(s, x + 0.3, 3.38, 3.2, 0.4, quote, 15, INK, True)
    tb(s, x + 0.3, 3.92, 3.2, 1.9, desc, 11.5, INK_2, spacing=1.65)
    x += 4.0

tb(s, 0.98, 6.3, 11.75, 0.45,
   "商业逻辑：家属才是付费方 —— 他们买的是「他一个人出门我放心」。",
   13, ORANGE, True)
page_no(s, 8)

# ============================================================
# 9. 参展可行性
# ============================================================
s = dup_content()
page_head(s, "05", "参展可行性", "能搬进展台，能当场演示，数据可验证")

rows = [
    ("成本可控", "整机物料 340 元",
     "Arduino Uno + ESP32-CAM + 三路超声波 + MPU6050 + MAX30102 + 马达蜂鸣 LED", TEAL),
    ("演示可落地", "真机 + 大屏同步",
     "手上在振、屏幕上数字跟着变；内网穿透后任何 WiFi 都能演示", TEAL_MID),
    ("已完成验证", "五项硬件标定",
     "三路超声波全通 · 光敏 400 · 握持 20000 · 摔倒 1.81g · 上传链路跑通", ORANGE),
]
y = 2.3
for title, key, desc, color in rows:
    block(s, 0.98, y, 11.75, 1.12, WHITE, GREY_LINE)
    block(s, 0.98, y, 0.12, 1.12, color, radius=False)
    tb(s, 1.35, y + 0.15, 2.2, 0.35, title, 15, color, True)
    tb(s, 1.35, y + 0.58, 2.2, 0.3, key, 11, INK_3)
    tb(s, 4.05, y + 0.22, 8.4, 0.8, desc, 12.5, INK_2, spacing=1.5)
    y += 1.32

tb(s, 0.98, 6.35, 11.75, 0.4,
   "演示方案：拐杖（Uno + ESP32）→ WiFi → VPS 服务器 → 大屏实时显示。",
   12.5, TEAL, True)
page_no(s, 9)

# ============================================================
# 10. 技术架构（流程图）
# ============================================================
s = dup_content()
page_head(s, "06", "技术架构", "本地闭环 + 云端增强")

steps = [
    ("拐杖端", "Arduino Uno\n三路超声 40ms 轮询\nTTC 分档 · 振动输出", TEAL),
    ("通信层", "ESP32-CAM\n9600 串口 → WiFi\nHTTP POST 500ms/帧", TEAL_MID),
    ("服务端", "FastAPI + SQLite\nYOLOv8n 推理\n历史每 10s 存一条", TEAL_MID),
    ("三端网页", "使用者 / 家属 / 管理\n同一套设计系统\nPWA 可装桌面", ORANGE),
]
x = 0.98
for i, (name, desc, color) in enumerate(steps):
    block(s, x, 2.42, 2.65, 2.2, WHITE, color)
    block(s, x, 2.42, 2.65, 0.1, color, radius=False)
    tb(s, x + 0.22, 2.65, 2.2, 0.35, name, 14, color, True)
    tb(s, x + 0.22, 3.12, 2.2, 1.4, desc, 10.5, INK_2, spacing=1.6)
    if i < 3:
        arrow(s, x + 2.68, 3.5, x + 2.94, 3.5, TEAL_LITE, 2)
    x += 3.05

block(s, 0.98, 5.05, 11.75, 1.2, TEAL_BG, TEAL_PALE)
tb(s, 1.3, 5.22, 11.1, 0.9,
   "分工原则：安全相关（避障、摔倒）100% 在拐杖本地；AI 识别和远程看护走云端。\n"
   "AI 只做补充提示，不参与避障决策 —— 识别延迟 0.5–1 秒，不能用来刹车。",
   12.5, INK_2, spacing=1.65)
page_no(s, 10)

# ============================================================
# 重排：封面 → 9 个内容页 → 谢谢
# ============================================================
xml = prs.slides._sldIdLst
sldIds = list(xml)
new_order = [sldIds[0]] + sldIds[4:] + [sldIds[3]]
for sid in sldIds:
    xml.remove(sid)
for sid in new_order:
    xml.append(sid)

prs.save(OUT)
print("已生成:", OUT)
print("总页数:", len(prs.slides))
