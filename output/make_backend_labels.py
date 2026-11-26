# -*- coding: utf-8 -*-
"""把后台5个指标裁图放大，每个指标下方标注"是什么/有什么用"，供P10使用。"""
from PIL import Image, ImageDraw, ImageFont

src = Image.open(r'C:\Users\user\Desktop\知途\assets\product\web数据后台截图.png').convert('RGB')
crop = src.crop((850, 180, 3282, 520))   # 2432x340
W, H = crop.width, 340 + 220
out = Image.new('RGB', (W, H), (248, 250, 252))
out.paste(crop, (0, 0))
d = ImageDraw.Draw(out)

FB = ImageFont.truetype(r'C:\Windows\Fonts\msyhbd.ttc', 38)
FS = ImageFont.truetype(r'C:\Windows\Fonts\msyh.ttc', 30)
NAVY = (15, 23, 42)
TEAL = (13, 148, 136)
GRAY = (100, 116, 139)
ORANGE = (194, 65, 12)

labels = [
    ('端到端延迟', ['感知→决策全链路耗时', '衡量避障来不来得及'], ORANGE),
    ('视觉响应帧率', ['云端识别回传速度', '目标 ≥25fps'], TEAL),
    ('今日危险告警', ['触发避障/摔倒事件计数', '用于事后安全复盘'], NAVY),
    ('MCU 负载', ['主控算力占用率', '确认本地闭环有余量'], NAVY),
    ('电池 / 续航', ['剩余电量与可用时长', '提醒充电，防断电'], NAVY),
]

col_w = W / 5
for i, (name, lines, col) in enumerate(labels):
    x0 = int(i * col_w)
    xc = x0 + col_w / 2
    # 顶部标题
    w = d.textbbox((0, 0), name, font=FB)[2]
    d.text((xc - w / 2, 360), name, font=FB, fill=col)
    # 两行说明
    for j, ln in enumerate(lines):
        w = d.textbbox((0, 0), ln, font=FS)[2]
        d.text((xc - w / 2, 420 + j * 44), ln, font=FS, fill=GRAY)
    # 竖分隔线
    if i:
        d.line([(x0, 350), (x0, H - 16)], fill=(226, 232, 240), width=2)

out.save(r'C:\Users\user\Desktop\知途\assets\evidence\后台指标标注版.png')
print('saved', out.size)

# 事件流+传感器局部放大
lower = src.crop((850, 1150, 3282, 1750))
lower.save(r'C:\Users\user\Desktop\知途\assets\evidence\后台事件流放大.png')
print('saved lower', lower.size)