# -*- coding: utf-8 -*-
import re

path = r'C:\Users\user\Desktop\知途\完整接线图.html'
with open(path, 'r', encoding='utf-8') as f:
    html = f.read()

# 1. 修改供电方案说明
old_power = '🔋 18650电池盒 → <strong>5V引脚</strong> → Arduino Vin + 面包板5V轨 → 所有5V模块<br>'
new_power = '🔋 18650电池盒 → <strong>5V引脚</strong> → Arduino Vin + 面包板5V轨 → 所有5V模块（超声波、马达、LED、蜂鸣器、光敏、MPU6050、MAX30102）<br>'
html = html.replace(old_power, new_power)

# 2. 强调 3.3V 给 ESP32-CAM
old_33v = '🔋 18650电池盒 → <strong>3.3V引脚</strong> → ESP32-CAM（3.3V更稳定）<br>'
new_33v = '🔋 18650电池盒 → <strong>3.3V引脚</strong> → <span style="color:#e74c3c;font-weight:bold;">ESP32-CAM（必须用3.3V！不能用5V！）</span><br>'
html = html.replace(old_33v, new_33v)

# 3. 修改 ESP32-CAM 模块说明
old_esp_note = '<p><strong>ESP32-CAM：</strong>直接从面包板5V电源轨取电（不需要独立供电），通过WiFi与手机APP通信。</p>'
new_esp_note = '<p><strong>ESP32-CAM（重要！）：</strong><span style="color:#e74c3c;font-weight:bold;">必须用电池盒的3.3V引脚供电！</span>不能用5V！ESP32芯片本身是3.3V的，接5V会发热严重甚至损坏。ESP32-CAM独立运行，通过WiFi与手机APP通信。</p>'
html = html.replace(old_esp_note, new_esp_note)

# 4. 修改 ESP32-CAM 模块的标签
html = html.replace(
    '<text x="900" y="605" text-anchor="middle" fill="#e8daef" font-size="7">从5V轨供电</text>',
    '<text x="900" y="605" text-anchor="middle" fill="#ff6b6b" font-size="8" font-weight="bold">⚠️用3.3V供电</text>'
)

# 5. 修改 ESP32-CAM 的连线颜色
html = html.replace(
    '<path class="wire" data-component="esp32" d="M 870 530 Q 870 400 870 205" stroke="#e74c3c" stroke-width="2.5" fill="none"/>',
    '<path class="wire" data-component="esp32" d="M 870 530 Q 870 400 870 205" stroke="#ff9800" stroke-width="3" fill="none" stroke-dasharray="8,4"/>'
)

# 6. 在图例中添加 3.3V 线
old_legend = '<div class="legend-item"><div class="legend-color" style="background:#e74c3c"></div><span>5V 电源线</span></div>'
new_legend = '<div class="legend-item"><div class="legend-color" style="background:#e74c3c"></div><span>5V 电源线</span></div>\n            <div class="legend-item"><div class="legend-color" style="background:#ff9800"></div><span>3.3V 电源线（ESP32-CAM专用）</span></div>'
html = html.replace(old_legend, new_legend)

# 7. 修改连线上方的标注
html = html.replace(
    '<text x="580" y="175" fill="#27ae60" font-size="10" font-weight="bold">3.3V → ESP32-CAM</text>',
    '<text x="580" y="175" fill="#ff9800" font-size="11" font-weight="bold">3.3V → ESP32-CAM（必须！）</text>'
)

with open(path, 'w', encoding='utf-8') as f:
    f.write(html)

print('OK')
