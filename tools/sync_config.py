# -*- coding: utf-8 -*-
"""把 code/config.h 分发到各固件目录。

Arduino IDE 只会把 sketch 同目录下的 .h 一起编译，
所以 #include "../config.h" 不可靠 —— 用这个脚本复制一份。

用法：
    python tools/sync_config.py
"""
import io
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'code', 'config.h')
TARGETS = [
    os.path.join(ROOT, 'code', 'zhitu_uploader', 'config.h'),
    os.path.join(ROOT, 'code', 'cam_uploader', 'config.h'),
]

BANNER = ("/* 自动生成，请勿直接编辑。\n"
          "   改 code/config.h 后运行 python tools/sync_config.py 重新生成。 */\n")


def main():
    if not os.path.isfile(SRC):
        raise SystemExit('找不到 ' + SRC)
    body = io.open(SRC, encoding='utf-8').read()
    for dst in TARGETS:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        io.open(dst, 'w', encoding='utf-8', newline='\n').write(BANNER + body)
        print('已同步 -> ' + os.path.relpath(dst, ROOT))
    print('完成。改完 config.h 记得重新烧录两块 ESP32。')


if __name__ == '__main__':
    main()
