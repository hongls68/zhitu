# -*- coding: utf-8 -*-
"""用学校模板生成知途项目 PPT"""
import copy
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR

TPL = r"D:/APP/xwechat_files/wxid_h87qgaw28tuz22_a26c/msg/file/2026-10/c98e79f716a36d895f5099e1ed145031_425900274510026703_m_2c11cc26b9aee664c60daf26c5cf7ef6.pptx"
OUT = r"C:/Users/user/Desktop/知途/docs/知途_项目汇报.pptx"

TEAL      = RGBColor(0x0F, 0x7E, 0x7E)   # 主色 青绿
TEAL_DARK = RGBColor(0x0A, 0x5C, 0x5C)
TEAL_LITE = RGBColor(0x3A, 0xB0, 0xB0)
INK       = RGBColor(0x2B, 0x2B, 0x2B)
INK_2     = RGBColor(0x5A, 0x5A, 0x5A)
WHITE     = RGBColor(0xFF, 0xFF, 0xFF)
ORANGE    = RGBColor(0xD9, 0x7A, 0x2B)

FONT_T = "方正大黑简体"
FONT_B = "黑体"

prs = Presentation(TPL)


def dup(idx):
    """复制某一页（保留背景图、logo、边框）"""
    src = prs.slides[idx]
    dst = prs.slides.add_slide(prs.slide_layouts[0])
    for shp in src.shapes:
        dst.shapes._spTree.insert_element_before(copy.deepcopy(shp.element), 'p:extLst')
    return dst


def clear_text(slide):
    """删掉模板里的「内容编辑区」文本框"""
    for shp in list(slide.shapes):
        if shp.has_text_frame and "内容编辑区" in shp.text_frame.text:
            shp.element.getparent().remove(shp.element)


def add_text(slide, left, top, width, height, lines, align=PP_ALIGN.LEFT):
    """lines = [(文字, 字号, 颜色, 是否加粗, 段前距)]"""
    tb = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(height))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0

    for i, (txt, size, color, bold, space_before) in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        if space_before:
            p.space_before = Pt(space_before)
        r = p.add_run()
        r.text = txt
        r.font.name = FONT_B
        r.font.size = Pt(size)
        r.font.color.rgb = color
        r.font.bold = bold
    return tb


def page(title, bullets, tag=None):
    """生成一个标准内容页"""
    s = dup(1)                      # 复制模板第 2 页
    clear_text(s)

    # 标题
    add_text(s, 0.95, 1.05, 12.1, 0.7,
             [(title, 26, TEAL, True, 0)])

    # 标题下的细线
    ln = s.shapes.add_connector(1, Inches(0.95), Inches(1.78), Inches(12.9), Inches(1.78))
    ln.line.color.rgb = TEAL_LITE
    ln.line.width = Pt(1.2)

    # 正文
    lines = []
    for i, (t, sz, c) in enumerate(bullets):
        lines.append((t, sz, c, False, 16 if i else 4))
    add_text(s, 0.95, 2.05, 11.9, 4.9, lines)

    # 右上角小标签
    if tag:
        add_text(s, 11.2, 1.1, 2.0, 0.4,
                 [(tag, 11, TEAL_LITE, False, 0)], align=PP_ALIGN.RIGHT)
    return s


# ========== 第 1 页：封面（改模板标题） ==========
s1 = prs.slides[0]
for shp in s1.shapes:
    if shp.has_text_frame and "AI" in shp.text_frame.text:
        tf = shp.text_frame
        # 清空所有段落和 run
        for para in list(tf.paragraphs):
            for r in list(para.runs):
                r._r.getparent().remove(r._r)
        # 主标题
        p0 = tf.paragraphs[0]
        r0 = p0.add_run()
        r0.text = "知途 AI 引路杖"
        r0.font.name = FONT_T
        r0.font.size = Pt(45)
        r0.font.bold = True
        r0.font.color.rgb = WHITE
        # 副标题
        p1 = tf.add_paragraph()
        p1.space_before = Pt(14)
        r1 = p1.add_run()
        r1.text = "一根会用手掌说话的智能盲杖"
        r1.font.name = FONT_B
        r1.font.size = Pt(22)
        r1.font.color.rgb = RGBColor(0xE8, 0xF4, 0xF4)
        break

# ========== 第 2 页：项目简介 ==========
s = page("项目简介", [
    ("三路超声波探障，用手掌的振动节奏告诉使用者：障碍在哪、还有几秒撞上。", 19, INK),
    ("", 10, INK),
    ("●  避障、摔倒检测、握持感知、夜间警示 —— 全部在拐杖本地完成", 17, INK_2),
    ("●  AI 视觉识别作为补充，通过蜂鸣通道提示「前面是人 / 车 / 红绿灯」", 17, INK_2),
    ("●  整机物料成本 340 元，两块现成开发板，无需定制 PCB", 17, INK_2),
], tag="01")

# ========== 第 3 页：痛点 ==========
s = page("现状：撞上了，才知道前面有东西", [
    ("传统盲杖只能被动碰撞 —— 撞上了，才知道前面有障碍。", 20, INK),
    ("", 10, INK),
    ("可真正让人不敢出门的，不是撞那一下，", 18, INK_2),
    ("是「不知道下一秒会不会撞」这种持续的不确定。", 18, INK_2),
    ("", 10, INK),
    ("中国视障人群约 1700 万，其中老年低视力占多数 ——", 17, TEAL),
    ("他们能看见一点，但看不清细节，普通盲杖帮不上，智能设备又太贵。", 17, TEAL),
], tag="02")

# ========== 第 4 页：核心优势 1 ==========
s = page("核心优势一：断网了，它还是一根能用的盲杖", [
    ("避障、摔倒检测、握持感知、夜间警示，全部在拐杖本地完成。", 19, INK),
    ("不需要网络，不需要手机，不需要服务器。", 19, INK),
    ("", 10, INK),
    ("●  市面上多数智能拐杖把判断放在云端，网络一断就变成普通棍子", 17, INK_2),
    ("●  我们的架构：安全相关的判断 100% 本地闭环，联网只做「认人」和「让家人知道你在哪」", 17, INK_2),
    ("●  实测：三路超声波手遮响应 3–11cm，摔倒阈值 2.5g 有 38% 余量", 17, INK_2),
], tag="03")

# ========== 第 5 页：核心优势 2 ==========
s = page("核心优势二：算「还有几秒撞上」，不是「还剩几米」", [
    ("同样是 80 厘米，站着不动的墙和冲过来的人，危险程度完全不同。", 19, INK),
    ("", 8, INK),
    ("TTC（剩余碰撞时间）= 当前距离 ÷ 接近速度", 18, TEAL),
    ("", 8, INK),
    ("●  TTC > 1.5 秒：慢档，1.2 秒一组振动", 17, INK_2),
    ("●  TTC 0.8–1.5 秒：中档，0.6 秒一组", 17, INK_2),
    ("●  TTC < 0.8 秒：急档，0.25 秒一组 + 蜂鸣器同时响", 17, INK_2),
    ("", 8, INK),
    ("同时保留距离兜底（150 / 80 / 40cm），两套取更急的 —— 因为站着不动时 TTC 是无穷大。", 16, INK_2),
], tag="04")

# ========== 第 6 页：核心优势 3 ==========
s = page("核心优势三：振动管障碍，声音管认人", [
    ("两种信息走两种感官，永远不打架。", 20, INK),
    ("", 10, INK),
    ("●  振动通道：只传超声波避障结果，用节奏的形状和快慢编码", 17, INK_2),
    ("●  蜂鸣通道：只传 AI 识别结果（人 / 车 / 红绿灯）", 17, INK_2),
    ("●  避障正在报警时，识别结果缓存 3 秒，等避障解除再补", 17, INK_2),
    ("", 10, INK),
    ("为什么这么做：手上在响、耳朵也在响，用户根本分不清哪个更要紧。", 17, TEAL),
], tag="05")

# ========== 第 7 页：应用价值 ==========
s = page("应用价值：三类用户，三个视角", [
    ("不是一套界面加几个开关，是三套完全不同的信息架构。", 19, INK),
    ("", 10, INK),
    ("●  使用者（视障者）：只关心「我安全吗」—— 大字号、高对比、语音优先，", 17, INK_2),
    ("    全部用系统读屏的滑动和双击，不设自定义手势", 17, INK_2),
    ("●  家属：只关心「他现在在哪、还好吗」—— 今日轨迹、健康数据、事件记录", 17, INK_2),
    ("●  管理者：只关心「设备是否正常、数据是否真实」—— 实时帧率、历史导出", 17, INK_2),
    ("", 10, INK),
    ("商业价值：家属才是付费方 —— 他们买的是「他一个人出门我放心」。", 17, TEAL),
], tag="06")

# ========== 第 8 页：参展可行性 ==========
s = page("参展可行性：能搬进展台，能当场演示", [
    ("成本可控", 18, TEAL),
    ("整机物料 340 元：Arduino Uno + ESP32-CAM + 三路超声波 + MPU6050 + MAX30102 + 马达蜂鸣 LED", 16, INK_2),
    ("", 8, INK),
    ("演示可落地", 18, TEAL),
    ("真机在手上振 + 服务器大屏同步显示，评委看到「手上在振、屏幕在变」", 16, INK_2),
    ("无需公网 IP —— 用内网穿透把服务器映射到公网，任何 WiFi 都能演示", 16, INK_2),
    ("", 8, INK),
    ("已完成验证", 18, TEAL),
    ("三路超声波全通 · 光敏阈值 400 实测 · 握持阈值 20000 · 摔倒抖动峰值 1.81g · 服务器上传链路跑通", 16, INK_2),
], tag="07")

# ========== 第 9 页：技术架构 ==========
s = page("技术架构：本地闭环 + 云端增强", [
    ("拐杖端（本地）", 17, TEAL),
    ("Arduino Uno：三路超声波轮询 40ms · TTC 分档 · 振动节奏输出 · 摔倒检测 · 握持检测", 15.5, INK_2),
    ("", 6, INK),
    ("通信层", 17, TEAL),
    ("Uno → 分压 → ESP32-CAM（9600 串口）→ WiFi → 服务器（HTTP POST，500ms 一帧）", 15.5, INK_2),
    ("", 6, INK),
    ("服务端", 17, TEAL),
    ("FastAPI + SQLite（每 10 秒存一条历史）+ YOLOv8n（COCO 预训练，RTX 3090 单张 30ms）", 15.5, INK_2),
    ("", 6, INK),
    ("三端网页", 17, TEAL),
    ("使用者端 / 家属端 / 管理后台，同一份设计系统，PWA 可装到手机桌面", 15.5, INK_2),
], tag="08")

# ========== 第 10 页：谢谢（模板尾页，不动） ==========

# ========== 重排：封面 → 8 个内容页 → 谢谢 ==========
# 原顺序: [0]封面 [1]内容1 [2]内容2 [3]谢谢 [4..11]新页
xml = prs.slides._sldIdLst
sldIds = list(xml)
new_order = [sldIds[0]] + sldIds[4:] + [sldIds[3]]
for s in sldIds:
    xml.remove(s)
for s in new_order:
    xml.append(s)

prs.save(OUT)
print("已生成:", OUT)
print("总页数:", len(prs.slides))
