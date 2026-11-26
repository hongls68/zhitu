# -*- coding: utf-8 -*-
"""把6分钟逐字稿转成干净可打印的演讲稿HTML（无markdown符号/无控时批注）。"""
import re, html, os

src = r'C:\Users\user\Desktop\知途\docs\46_6分钟路演逐字稿_2026-11-23.md'
out_dir = r'C:\Users\user\Desktop\知途\output\brief-compose'
os.makedirs(out_dir, exist_ok=True)
out = os.path.join(out_dir, '知途6分钟路演演讲稿.html')

t = open(src, encoding='utf-8').read()
blocks = []
for m in re.finditer(r'## 【第(\d+)页 ([^\】]+)】(\d+:\d+)–(\d+:\d+)（\d+ 秒）\n(.*?)(?=\n## |\Z)', t, re.S):
    pg, title, st, en, body = m.groups()
    if pg == '2':
        continue
    body = '\n'.join(l for l in body.strip().split('\n') if not l.strip().startswith('>'))
    body = body.strip().strip('"')
    body = re.sub(r'\*\*([^*]+)\*\*', r'\1', body)
    body = re.sub(r'\[[^\]]*\]', '', body)
    body = body.replace('\n\n', '\n')
    blocks.append((pg, title, st, en, body))

parts = ['''<!DOCTYPE html><html><head><meta charset="UTF-8">
<title>知途AI引路杖 6分钟路演演讲稿</title>
<style>
@page { @bottom-center { content: counter(page) " / " counter(pages); font-size: 9pt; color: #888; } }
h1 { font-family: "黑体", SimHei; font-size: 20pt; color: #0F172A; text-align: center; margin: 0 0 6pt 0; }
.meta { font-family: "宋体", SimSun; font-size: 10pt; color: #64748B; text-align: center; margin: 0 0 14pt 0; }
h2 { font-family: "黑体", SimHei; font-size: 12pt; color: #1E40AF; margin: 12pt 0 3pt 0; border-left: 3px solid #1E40AF; padding-left: 6pt; }
p { font-family: "宋体", SimSun; font-size: 12pt; line-height: 1.65; color: #1F2937; margin: 0 0 6pt 0; }
.tip { font-family: "楷体", KaiTi; font-size: 10.5pt; color: #B45309; margin: 0 0 6pt 0; }
</style></head><body>
<h1>知途 AI 引路杖 · 6分钟路演演讲稿</h1>
<p class="meta">按PPT 24页顺序 · 总时长5分54秒 · 页码与时间点标注在每段前 · 目录页与致谢页不用念</p>
''']
for pg, title, st, en, body in blocks:
    parts.append(f'<h2>P{pg} {html.escape(title)}　{st}–{en}</h2>')
    for line in body.split('\n'):
        line = line.strip()
        if line:
            parts.append(f'<p>{html.escape(line)}</p>')
parts.append('''
<h2>附：评委追问速答</h2>
<p>和市面智能盲杖比优势？——把距离翻译成身体能懂的节奏语言，触觉听觉共用、可个性化自定义；¥899是WeWALK的七分之一。</p>
<p>能不能制造出来？——深莞产业带通货，无卡脖子物料；量产用裸件，结构件外包，不自建模具。</p>
<p>目标用户是谁？——全盲通勤者、低视力老人、独居视障者三类；支付能力有限，靠补贴目录铺量。</p>
<p>怎么赚钱？——硬件毛利保生存，订阅边际成本近零，B2G补贴目录决定销量天花板。</p>
<p>为什么不做台阶/心率？——引脚不够是取舍；心率场景不存在，改握持检测。</p>
</body></html>''')

open(out, 'w', encoding='utf-8').write('\n'.join(parts))
print('html written:', out, '| blocks:', len(blocks))
