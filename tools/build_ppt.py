# -*- coding: utf-8 -*-
"""知途项目 PPT — 学校模板 + 高级版式 v2"""
import copy, os
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR, MSO_AUTO_SIZE
from pptx.enum.shapes import MSO_SHAPE

HERE = os.path.dirname(os.path.abspath(__file__))
TPL  = r"D:/APP/xwechat_files/wxid_h87qgaw28tuz22_a26c/msg/file/2026-10/c98e79f716a36d895f5099e1ed145031_425900274510026703_m_2c11cc26b9aee664c60daf26c5cf7ef6.pptx"
OUT  = os.path.join(HERE, "..", "docs", "知途_项目汇报.pptx")
LOGO = os.path.join(HERE, "assets", "school_logo.png")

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
    """复制模板第 2 页的白框，跳过 × 和「内容编辑区」和 logo（logo 单独加）"""
    src = prs.slides[1]
    dst = prs.slides.add_slide(prs.slide_layouts[0])
    for shp in src.shapes:
        if shp.shape_type == 9:                        # LINE（那个 ×）
            continue
        if shp.shape_type == 13:                       # PICTURE（logo 单独加，复制会丢关系）
            continue
        if shp.has_text_frame and "内容编辑区" in shp.text_frame.text:
            continue
        dst.shapes._spTree.insert_element_before(copy.deepcopy(shp.element), 'p:extLst')
    # 重新插入 logo（这样关系才正确）
    dst.shapes.add_picture(LOGO, Inches(0.42), Inches(0.17), Inches(4.7), Inches(0.55))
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
        s.line.color.rgb = line; s.line.width = Pt(1)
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
    s.line.fill.background(); s.shadow.inherit = False
    return s


def arrow(slide, x1, y1, x2, y2, color=TEAL_LITE, width=1.5):
    ln = slide.shapes.add_connector(1, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    ln.line.color.rgb = color
    ln.line.width = Pt(width)
    return ln


def page_head(slide, no, title, subtitle=None):
    block(slide, 0.95, 1.02, 0.58, 0.58, TEAL)
    tb(slide, 0.95, 1.02, 0.58, 0.58, no, 14, WHITE, True, font="Arial",
       align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
    tb(slide, 1.72, 0.96, 9.6, 0.5, title, 23, TEAL, True, font=FONT_T)
    if subtitle:
        tb(slide, 1.75, 1.5, 10.8, 0.32, subtitle, 12, INK_3)


def page_no(slide, n):
    tb(slide, 12.4, 7.12, 0.55, 0.3, f"{n:02d}", 11, TEAL_LITE, True,
       font="Arial", align=PP_ALIGN.RIGHT)


# ============================================================
# 1. 封面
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
        p1.space_before = Pt(14)
        r1 = p1.add_run()
        r1.text = "一根会用手掌说话的智能盲杖"
        r1.font.name = FONT_B
        r1.font.size = Pt(20)
        r1.font.color.rgb = RGBColor(0xD6, 0xEE, 0xEE)
        break

# 项目信息单独一个文本框，放右下角（不挤在标题下面）
tb(s1, 8.4, 6.55, 4.4, 0.4, "AI 交互课程 · 产品原型 v1.0",
   12, RGBColor(0xA8, 0xD4, 0xD4), font=FONT_B, align=PP_ALIGN.RIGHT)

# ============================================================
# 2. 目录（横向铺满）
# ============================================================
s = dup_content()
tb(s, 0.98, 1.15, 4, 0.55, "目 录", 30, TEAL, True, font=FONT_T)
tb(s, 1.0, 1.75, 4, 0.28, "CONTENTS", 10.5, TEAL_LITE, font="Arial")

items = [
    ("01", "项目简介", "一根会用手掌说话的盲杖，解决「不知道下一秒会不会撞」"),
    ("02", "行业痛点", "1700 万视障者的出行困境：被动碰撞，而非主动预判"),
    ("03", "核心优势", "断网可用 · TTC 时间预测 · 双通道信息分离"),
    ("04", "应用价值", "使用者 / 家属 / 管理者，三套信息架构"),
    ("05", "参展可行性", "340 元成本，真机 + 服务器大屏同步演示"),
]
y = 2.5
for no, t, d in items:
    # 分隔线
    ln = s.shapes.add_connector(1, Inches(1.0), Inches(y + 0.62), Inches(12.5), Inches(y + 0.62))
    ln.line.color.rgb = RGBColor(0xEE, 0xEE, 0xEE)
    ln.line.width = Pt(0.75)

    tb(s, 1.0, y, 0.7, 0.45, no, 22, TEAL_LITE, True, font="Arial")
    tb(s, 1.85, y - 0.02, 2.6, 0.45, t, 17, INK, True)
    tb(s, 4.75, y + 0.06, 7.7, 0.4, d, 12, INK_3)
    y += 0.82
page_no(s, 2)

# ============================================================
# 3. 项目简介（讲「是什么」，不讲技术实现）
# ============================================================
s = dup_content()
page_head(s, "01", "项目简介", "知途是一根能「说话」的智能盲杖 —— 但它说的不是声音，是振动")

# 左侧：三段叙事
tb(s, 0.98, 2.2, 6.6, 0.5, "它解决的不是「看不见」，是「不知道」", 18, TEAL, True, font=FONT_T)
tb(s, 0.98, 2.78, 6.5, 2.4,
   "视障者出门时最大的恐惧，不是撞上那一下，\n"
   "而是不知道下一秒会不会撞。\n\n"
   "拐杖用三路超声波持续探路，把障碍的方向和紧迫程度，\n"
   "翻译成手掌能直接读懂的振动节奏。\n\n"
   "使用者不用学新操作 —— 握住就行。",
   13.5, INK_2, spacing=1.75)

# 右侧：三个数据块（竖排）
facts = [
    ("1700 万", "中国视障人群"),
    ("340 元", "整机物料成本"),
    ("0 秒", "避障响应延迟（本地闭环）"),
]
y = 2.2
for num, note in facts:
    block(s, 7.85, y, 4.85, 1.0, TEAL_BG, TEAL_PALE)
    tb(s, 8.1, y + 0.12, 2.1, 0.45, num, 20, TEAL, True, font="Arial")
    tb(s, 10.2, y + 0.2, 2.4, 0.6, note, 11, INK_2, anchor=MSO_ANCHOR.MIDDLE)
    y += 1.18

tb(s, 0.98, 5.55, 11.75, 0.9,
   "目标用户：60 岁以上低视力老人 —— 他们能看见一点但看不清细节，\n"
   "普通盲杖帮不上，专业智能设备又太贵。这是「还没被服务好」的那群人。",
   13, ORANGE, spacing=1.6)
page_no(s, 3)

# ============================================================
# 4. 行业痛点
# ============================================================
s = dup_content()
page_head(s, "02", "行业痛点", "真正让人不敢出门的，不是撞那一下，是「不知道下一秒会不会撞」")

block(s, 0.98, 2.32, 5.7, 3.3, GREY_BG, GREY_LINE)
tb(s, 1.3, 2.55, 5.1, 0.4, "现有方案的两个极端", 15, INK_3, True)
tb(s, 1.3, 3.05, 5.1, 2.3,
   "普通盲杖：只能被动碰撞\n价格 30–80 元，撞上才知道有障碍\n\n"
   "商用智能盲杖：功能全但贵\n动辄 2000 元以上，且把判断放在云端",
   12, INK_3, spacing=1.65)

block(s, 7.05, 2.32, 5.7, 3.3, TEAL_BG, TEAL_LITE)
tb(s, 7.37, 2.55, 5.1, 0.4, "知途的位置", 15, TEAL, True)
tb(s, 7.37, 3.05, 5.1, 2.3,
   "主动预判：提前告知障碍方向和紧迫度\n成本 340 元，学生团队能承受\n\n"
   "安全判断 100% 本地，断网也能用",
   12, INK, spacing=1.65)

arrow(s, 6.78, 3.95, 6.98, 3.95, TEAL_MID, 2.5)

tb(s, 0.98, 5.9, 11.75, 0.75,
   "市场空白：低价产品不智能，智能产品买不起。\n"
   "中间地带（500 元以内、有主动预判能力）几乎没有玩家。",
   13, ORANGE, spacing=1.55)
page_no(s, 4)

# ============================================================
# 5. 核心优势一（断网可用）— 带论证
# ============================================================
s = dup_content()
page_head(s, "03", "核心优势一 · 安全不能依赖网络", "把避障放在云端，等于把命交给 WiFi")

# 左：失效场景
tb(s, 0.98, 2.2, 5.6, 0.4, "云端方案的三个失效场景", 14, RED, True)
scenes = [
    ("地铁 / 电梯", "没有信号，云端判断直接失效"),
    ("山区 / 地下通道", "信号断续，延迟从 0.1 秒跳到 3 秒"),
    ("服务器故障", "一次重启，所有拐杖同时变普通棍子"),
]
y = 2.72
for title, desc in scenes:
    block(s, 0.98, y, 5.55, 0.88, RGBColor(0xFD, 0xF2, 0xF1), RGBColor(0xF0, 0xD5, 0xD2))
    circle(s, 1.2, y + 0.34, 0.14, RED)
    tb(s, 1.5, y + 0.12, 4.8, 0.3, title, 12.5, INK, True)
    tb(s, 1.5, y + 0.48, 4.8, 0.3, desc, 11, INK_3)
    y += 1.0

# 右：我们的做法
tb(s, 7.0, 2.2, 5.7, 0.4, "知途的做法", 14, TEAL, True)
block(s, 7.0, 2.72, 5.72, 2.65, TEAL_BG, TEAL_LITE)
tb(s, 7.28, 2.9, 5.2, 2.35,
   "避障、摔倒检测、握持感知、夜间警示\n全部在 Arduino Uno 上跑\n\n"
   "断网、没手机、服务器挂了\n它还是一根能用的盲杖\n\n"
   "联网只做两件锦上添花的事：\n认出前面是人还是车，让家人知道你在哪",
   12, INK_2, spacing=1.7)

tb(s, 0.98, 6.05, 11.75, 0.5,
   "这不是技术选择，是产品底线 —— 涉及人身安全的功能，不能有单点依赖。",
   12.5, ORANGE, True)
page_no(s, 5)

# ============================================================
# 6. 核心优势二（TTC）— 带对比
# ============================================================
s = dup_content()
page_head(s, "03", "核心优势二 · 距离不是危险，时间才是", "同样 80 厘米，静止的墙和冲过来的人，危险程度完全不同")

# 公式
block(s, 0.98, 2.18, 11.75, 0.65, TEAL_BG, TEAL_PALE)
tb(s, 0.98, 2.18, 11.75, 0.65,
   "TTC（Time To Collision）= 当前距离 ÷ 接近速度",
   14, TEAL, True, font="Arial", align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)

# 三档
tiers = [
    ("慢", "TTC > 1.5 s", "1.2 秒一组", "还有余量，可以慢慢绕开", TEAL_MID),
    ("中", "0.8 – 1.5 s", "0.6 秒一组", "该注意了，准备减速", ORANGE),
    ("急", "TTC < 0.8 s", "0.25 秒一组 + 蜂鸣", "必须立刻停", RED),
]
x = 0.98
for name, cond, rhythm, note, color in tiers:
    block(s, x, 3.02, 3.75, 2.0, WHITE, color)
    block(s, x, 3.02, 0.12, 2.0, color, radius=False)
    tb(s, x + 0.35, 3.18, 1.0, 0.5, name, 22, color, True, font=FONT_T)
    tb(s, x + 1.18, 3.24, 2.4, 0.32, cond, 12.5, INK, True, font="Arial")
    tb(s, x + 0.35, 3.75, 3.2, 0.32, rhythm, 11.5, INK_2, True)
    tb(s, x + 0.35, 4.2, 3.2, 0.65, note, 10.5, INK_3, spacing=1.4)
    x += 4.0

tb(s, 0.98, 5.25, 11.75, 0.95,
   "为什么不用纯距离阈值：140cm 处快速冲来的人，比 60cm 处静止的墙更危险。\n"
   "按时间算，才能区分「远处在靠近」和「近处不动」。同时保留距离兜底，两套取更急的。",
   12, INK_3, spacing=1.65)
page_no(s, 6)

# ============================================================
# 7. 核心优势三（双通道）
# ============================================================
s = dup_content()
page_head(s, "03", "核心优势三 · 信息过载等于没有信息", "手上在响、耳朵也在响，用户根本分不清哪个更要紧")

# 双通道
block(s, 0.98, 2.25, 5.7, 2.15, TEAL_BG, TEAL_LITE)
tb(s, 1.3, 2.45, 5.1, 0.35, "振动通道（触觉）", 14, TEAL, True)
tb(s, 1.3, 2.88, 5.1, 0.28, "只传超声波避障", 10.5, INK_3)
tb(s, 1.3, 3.25, 5.1, 1.0,
   "左「哒哒」/ 右「哒——」/ 前「哒哒哒」\n节奏形状说方向，快慢说紧急",
   11.5, INK_2, spacing=1.55)

block(s, 7.05, 2.25, 5.7, 2.15, ORANGE_PALE, RGBColor(0xE8, 0xC4, 0x9A))
tb(s, 7.37, 2.45, 5.1, 0.35, "蜂鸣通道（听觉）", 14, ORANGE, True)
tb(s, 7.37, 2.88, 5.1, 0.28, "只传 AI 识别结果", 10.5, INK_3)
tb(s, 7.37, 3.25, 5.1, 1.0,
   "「前面是人」/「有车」/「红绿灯」\n简短提示，不占用振动通道",
   11.5, INK_2, spacing=1.55)

# 依据
block(s, 0.98, 4.65, 11.75, 1.05, GREY_BG, GREY_LINE)
tb(s, 1.28, 4.78, 11.1, 0.28, "设计依据", 11.5, INK_3, True)
tb(s, 1.28, 5.1, 11.1, 0.5,
   "触觉和听觉是两条独立的信息通路，互不占用。同一条通路塞两种信息，等于两种都没有。",
   12, INK_2, spacing=1.4)

tb(s, 0.98, 5.95, 11.75, 0.5,
   "冲突规则：避障报警时，识别结果缓存 3 秒，等避障解除再补。",
   12.5, TEAL, True)
page_no(s, 7)

# ============================================================
# 8. 应用价值
# ============================================================
s = dup_content()
page_head(s, "04", "应用价值", "不是一套界面加几个开关，是三套完全不同的信息架构")

roles = [
    ("使用者", "视障者 · 免费", "「我安全吗」",
     "大字号、高对比、语音优先\n全部用系统读屏的滑动和双击\n不设自定义手势\n\n三个大按钮：出行 / 求助 / 设置", TEAL),
    ("家属", "子女 · 付费方", "「他没事吧」",
     "今日轨迹、健康数据、事件记录\n分级授权，只有紧急情况推送\n\n可远程查看，不打扰日常", ORANGE),
    ("管理者", "运营 / 研发", "「数据真实吗」",
     "实时帧率、历史记录、CSV 导出\n阈值调参、故障注入\n\n问题在实验室暴露，不在用户手上", TEAL_MID),
]
x = 0.98
for role, who, quote, desc, color in roles:
    block(s, x, 2.28, 3.75, 3.95, WHITE, color)
    block(s, x, 2.28, 3.75, 0.1, color, radius=False)
    tb(s, x + 0.3, 2.5, 3.2, 0.38, role, 17, color, True, font=FONT_T)
    tb(s, x + 0.3, 2.92, 3.2, 0.26, who, 10.5, INK_3)
    tb(s, x + 0.3, 3.3, 3.2, 0.38, quote, 14, INK, True)
    tb(s, x + 0.3, 3.82, 3.2, 2.2, desc, 10.5, INK_2, spacing=1.65)
    x += 4.0

tb(s, 0.98, 6.45, 11.75, 0.45,
   "商业逻辑：使用者不付费，家属付费 —— 他们买的是「他一个人出门我放心」。",
   12.5, ORANGE, True)
page_no(s, 8)

# ============================================================
# 9. 参展可行性
# ============================================================
s = dup_content()
page_head(s, "05", "参展可行性", "能搬进展台，能当场演示，数据可验证")

rows = [
    ("成本", "340 元", "Arduino Uno + ESP32-CAM + 三路 HC-SR04 + MPU6050 + MAX30102\n马达 / 蜂鸣 / LED / 光敏 / 电池盒，全部市面现成", TEAL),
    ("演示", "真机 + 大屏", "拐杖在手上振，服务器大屏同步显示距离和雷达\n内网穿透后任何 WiFi 都能演示，不依赖固定场地", TEAL_MID),
    ("验证", "五项已标定", "三路超声波手遮响应 3–11cm · 光敏阈值 400 · 握持阈值 20000\n摔倒抖动峰值 1.81g（阈值 2.5g，38% 余量）· 服务器上传链路跑通", ORANGE),
]
y = 2.28
for title, key, desc, color in rows:
    block(s, 0.98, y, 11.75, 1.35, WHITE, GREY_LINE)
    block(s, 0.98, y, 0.12, 1.35, color, radius=False)
    tb(s, 1.32, y + 0.18, 1.5, 0.32, title, 12, INK_3, True)
    tb(s, 1.32, y + 0.55, 1.8, 0.45, key, 15, color, True)
    tb(s, 3.3, y + 0.22, 9.2, 1.0, desc, 11, INK_2, spacing=1.5)
    y += 1.52
page_no(s, 9)

# ============================================================
# 10. 技术架构
# ============================================================
s = dup_content()
page_head(s, "06", "技术架构", "本地闭环 + 云端增强，边界清晰")

steps = [
    ("拐杖端", "Arduino Uno\n三路超声 40ms 轮询\nTTC 分档 · 振动输出", TEAL),
    ("通信层", "ESP32-CAM\n9600 串口 → WiFi\nHTTP POST 500ms/帧", TEAL_MID),
    ("服务端", "FastAPI + SQLite\nYOLOv8n 推理\n历史每 10s 存一条", TEAL_MID),
    ("三端网页", "使用者 / 家属 / 管理\n同一套设计系统\nPWA 可装桌面", ORANGE),
]
x = 0.98
for i, (name, desc, color) in enumerate(steps):
    block(s, x, 2.3, 2.65, 2.15, WHITE, color)
    block(s, x, 2.3, 2.65, 0.1, color, radius=False)
    tb(s, x + 0.22, 2.52, 2.2, 0.32, name, 13.5, color, True)
    tb(s, x + 0.22, 2.96, 2.2, 1.35, desc, 10, INK_2, spacing=1.6)
    if i < 3:
        arrow(s, x + 2.68, 3.35, x + 2.94, 3.35, TEAL_LITE, 2)
    x += 3.05

block(s, 0.98, 4.9, 11.75, 1.35, TEAL_BG, TEAL_PALE)
tb(s, 1.28, 5.05, 11.1, 0.3, "边界原则", 11.5, TEAL, True)
tb(s, 1.28, 5.38, 11.1, 0.8,
   "安全相关（避障、摔倒）100% 在拐杖本地，任何网络故障都不影响。\n"
   "AI 识别只做补充提示，不参与避障决策 —— 识别延迟 0.5–1 秒，不能用来刹车。",
   11.5, INK_2, spacing=1.55)
page_no(s, 10)

# ============================================================
# 重排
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
