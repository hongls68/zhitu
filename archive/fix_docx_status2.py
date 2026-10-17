# -*- coding: utf-8 -*-
"""修复上一步的列错位：任务表是 6 列，状态在第 4 列（索引 3），截止时间在第 6 列。"""
import docx

PATH = r'C:\Users\user\Desktop\知途\项目管理文档.docx'
d = docx.Document(PATH)


def set_cell(cell, text):
    p = cell.paragraphs[0]
    if p.runs:
        p.runs[0].text = text
        for r in p.runs[1:]:
            r.text = ''
    else:
        p.add_run(text)


t = d.tables[11]

# 行号 -> (截止时间, 状态)
data = {
    1:  ('2026-10-01', '已完成'),
    2:  ('2026-10-02', '已完成'),
    3:  ('2026-10-03', '已完成'),
    4:  ('2026-10-04', '已完成'),
    5:  ('2026-10-05', '已完成'),
    6:  ('2026-10-06', '已完成（v6）'),
    7:  ('2026-10-07', '不需要（电池盒自带升压）'),
    8:  ('2026-10-08', '未完成'),
    9:  ('2026-10-10', '未完成（仅独立拍照）'),
    10: ('2026-10-12', '已完成'),
    11: ('2026-10-13', '未启动'),
    12: ('2026-10-15', '未启动'),
    13: ('2026-10-18', '未启动'),
    14: ('2026-10-20', '进行中'),
    15: ('2026-10-22', '进行中'),
}

for row, (deadline, status) in data.items():
    cells = t.rows[row].cells
    set_cell(cells[3], status)     # 状态列
    set_cell(cells[5], deadline)   # 截止时间列

d.save(PATH)
print('fixed')
