# -*- coding: utf-8 -*-
"""对齐项目管理文档与当前实现：参数、BOM、成本口径。"""
import copy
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


def set_row(table, idx, values):
    cells = table.rows[idx].cells
    for i, v in enumerate(values):
        if i < len(cells):
            set_cell(cells[i], v)


def insert_row_after(table, idx, values):
    src = table.rows[idx]._tr
    new_tr = copy.deepcopy(src)
    src.addnext(new_tr)
    set_row(table, idx + 1, values)


def set_para(p, text):
    if p.runs:
        p.runs[0].text = text
        for r in p.runs[1:]:
            r.text = ''
    else:
        p.add_run(text)


# ---- 参数表对齐 ----
t1 = d.tables[1]
set_row(t1, 3, ['单路更新', '约 90ms（三路轮流触发，减少串扰）'])
set_row(t1, 4, ['端到端响应', '约 100-200ms（含 150ms 决策周期）'])

t2 = d.tables[2]
set_row(t2, 1, ['>60cm', '无反馈，安全通行'])
set_row(t2, 2, ['30-60cm', '双侧中强度振动："前方有东西，注意"'])

t5 = d.tables[5]
set_row(t5, 1, ['光线阈值', 'A0 读数 > 700 判为天黑（越暗数值越大）'])

t6 = d.tables[6]
set_row(t6, 2, ['采样周期', '20ms（约 50Hz）'])
set_row(t6, 3, ['摔倒判据', '冲击 >2.5g + 角速度 >250°/s'])
set_row(t6, 4, ['报警倒计时', '3 秒（拍打拐杖 3 下可取消）'])

t7 = d.tables[7]
insert_row_after(t7, len(t7.rows) - 1, ['实现状态', '未实现（规划中）'])

# ---- BOM 对齐 ----
t12 = d.tables[12]
set_row(t12, 9, ['RGB LED 模块', '4 脚共阴（R/G/B/GND）', '1', '已有', '已采购'])
insert_row_after(t12, 5, ['MAX30102 模块', '心率血氧传感器', '1', '12 元', '已采购'])

# 插入后索引整体下移 1
for idx, name in [(7, 'DFPlayer Mini'), (8, '小喇叭'), (15, 'LM2596降压模块'), (20, 'TF卡+读卡器')]:
    row = t12.rows[idx]
    if row.cells[0].text.strip() == name:
        set_cell(row.cells[4], '已采购（未启用）')

# ---- 段落口径 ----
for p in d.paragraphs:
    tx = p.text
    if '1/1000的成本' in tx:
        set_para(p, tx.replace('以1/1000的成本', '以约1/500的成本'))
    elif '总预算约200元' in tx:
        set_para(p, tx.replace('总预算约200元', '总预算约400元'))
    elif '总预算：约 200-250 元' in tx:
        set_para(p, '总预算：约 395 元（含已采购未启用件），实际在用约 340 元')

d.save(PATH)
print('saved')
