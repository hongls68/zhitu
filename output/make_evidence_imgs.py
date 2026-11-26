# -*- coding: utf-8 -*-
"""生成两张证据图：GitHub提交历史（裁切+说明）、小组讨论照片（宽幅裁切）。"""
from PIL import Image, ImageDraw, ImageFont

FB = ImageFont.truetype(r'C:\Windows\Fonts\msyhbd.ttc', 34)
FS = ImageFont.truetype(r'C:\Windows\Fonts\msyh.ttc', 26)
NAVY = (15, 23, 42)
TEAL = (13, 148, 136)

# ---- GitHub 提交历史证据图 ----
# 截图1是11/25 commits，裁掉浏览器顶栏和左侧头像，保留标题行
gh = Image.open(r'C:\Users\user\Desktop\知途\assets\evidence\github_commits_1.png').convert('RGB')
# 裁上部commit列表：从 y=100 到 y=1050，x 全宽去掉最左留白
crop = gh.crop((40, 100, gh.width - 20, 1080))
W = 1200
H = int(crop.height * W / crop.width) + 110
out = Image.new('RGB', (W, H), (255, 255, 255))
d = ImageDraw.Draw(out)
d.text((30, 18), 'GitHub 公开提交历史', font=FB, fill=NAVY)
d.text((30, 62), 'github.com/hongls68/zhitu  ·  11/13–11/25 持续提交', font=FS, fill=TEAL)
resized = crop.resize((W - 60, int(crop.height * (W - 60) / crop.width)), Image.LANCZOS)
out.paste(resized, (30, 105))
out.save(r'C:\Users\user\Desktop\知途\assets\evidence\GitHub提交证据.png')
print('github evidence:', out.size)

# ---- 小组讨论照片宽幅裁切 ----
photo = Image.open(r'C:\Users\user\Desktop\知途\assets\evidence\小组讨论.jpg').convert('RGB')
# 原2844x1600，裁成 16:6 宽幅保留人物与桌面电路板
target_ratio = 800 / 220
new_w = photo.width
new_h = int(new_w / target_ratio)
top = int((photo.height - new_h) * 0.42)
photo_crop = photo.crop((0, top, new_w, top + new_h))
photo_crop.save(r'C:\Users\user\Desktop\知途\assets\evidence\小组讨论_宽幅.jpg', quality=92)
print('photo crop:', photo_crop.size)