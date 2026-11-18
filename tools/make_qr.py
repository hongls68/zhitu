"""生成演示用二维码：扫码直接打开公网识别大屏（评委不用连校园网）。

用法：
    python tools/make_qr.py https://xxx.trycloudflare.com   # 手动指定地址（推荐）
    set ZT_SSH_PASS=你的服务器密码 && python tools/make_qr.py   # 从服务器日志抓地址

输出：deploy/演示_扫码看大屏.png
注意：免费隧道域名每次重启会变，演示前一天重跑一次本脚本。
凭据不写在本文件里：需要自动抓地址时，用环境变量 ZT_SSH_PASS 传入。
"""
import os
import re
import sys

import qrcode
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "deploy", "演示_扫码看大屏.png")


def get_url():
    if len(sys.argv) > 1:
        return sys.argv[1].rstrip("/")
    # 没传地址则从服务器日志抓；密码只从环境变量读，不落盘
    pwd = os.environ.get("ZT_SSH_PASS", "")
    if not pwd:
        raise SystemExit("未指定地址。请手动传入 URL，或设置环境变量 ZT_SSH_PASS 后重跑。")
    try:
        import paramiko
        c = paramiko.SSHClient()
        c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        c.connect("10.1.88.112", username="ubuntu", password=pwd, timeout=15)
        i, o, e = c.exec_command("grep -oE 'https://[a-zA-Z0-9-]+\\.trycloudflare\\.com' ~/cf.log | tail -1", timeout=20)
        url = o.read().decode("utf-8", "replace").strip()
        c.close()
        if url.startswith("https://"):
            return url
    except Exception as ex:
        print("[警告] SSH 抓取失败：%s" % ex)
    raise SystemExit("拿不到隧道地址，请手动传入：python tools/make_qr.py https://xxx.trycloudflare.com")


def main():
    url = get_url()
    print("二维码指向：", url)

    qr = qrcode.QRCode(version=None, error_correction=qrcode.constants.ERROR_CORRECT_H, box_size=10, border=3)
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#14130F", back_color="#F7F6F3").convert("RGB")

    # 加标题条，做成能直接贴 PPT / 打印的卡片
    w, h = img.size
    card = Image.new("RGB", (w, h + 110), "#F7F6F3")
    card.paste(img, (0, 110))
    d = ImageDraw.Draw(card)
    try:
        f1 = ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc", 34)
        f2 = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 20)
    except Exception:
        f1 = f2 = ImageFont.load_default()
    d.text((w // 2, 18), "知途 · 扫码看识别大屏", fill="#14130F", font=f1, anchor="mt")
    d.text((w // 2, 72), "手机扫码，无需连接校园网", fill="#6B6A63", font=f2, anchor="mt")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    card.save(OUT)
    print("已生成：", OUT)


if __name__ == "__main__":
    main()
