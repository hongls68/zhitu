# -*- coding: utf-8 -*-
"""把迭代/任务表的状态改成 2026-10-17 的真实进度。"""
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


def set_status(table, row, text):
    set_cell(table.rows[row].cells[-1], text)


t8, t9, t10, t11 = d.tables[8], d.tables[9], d.tables[10], d.tables[11]

set_status(t8, 4, '进行中（真人测试未做）')

set_status(t9, 1, '部分完成（能拍照，未联调）')
set_status(t9, 2, '未启动')
set_status(t9, 3, '未启动（引脚已占满）')
set_status(t9, 4, '已完成')
set_status(t9, 5, '未启动（硬件已购）')
set_status(t9, 6, '进行中')
set_status(t9, 7, '进行中')

for r in range(1, len(t10.rows)):
    set_status(t10, r, '未启动')

set_status(t11, 5, '已完成')
set_status(t11, 6, '已完成（v6）')
set_status(t11, 7, '不需要（电池盒自带升压）')
set_status(t11, 8, '未完成')
set_status(t11, 9, '未完成（仅独立拍照）')
set_status(t11, 10, '已完成')
set_status(t11, 11, '未启动')
set_status(t11, 12, '未启动')
set_status(t11, 13, '未启动')
set_status(t11, 14, '进行中')
set_status(t11, 15, '进行中')

d.save(PATH)
print('status updated')
