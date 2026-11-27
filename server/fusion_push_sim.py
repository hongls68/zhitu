"""
知途 · 无硬件演示推流（fusion_push_sim.py）

按剧本向本机服务器持续推送遥测帧 + 视觉结果，
让大屏融合徽章、数据集计数在答辩现场动起来。

    python fusion_push_sim.py                # 默认 http://127.0.0.1:8000
    python fusion_push_sim.py http://10.1.88.112:8000
    Ctrl+C 停止
"""
import json
import sys
import time
import urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
INTERVAL = 0.8


def post(path, body, ctype="text/plain"):
    req = urllib.request.Request(BASE + path, data=body.encode("utf-8"),
                                 headers={"Content-Type": ctype})
    try:
        urllib.request.urlopen(req, timeout=3).read()
        return True
    except Exception as e:
        print("  发送失败:", e)
        return False


# 剧本：(前方cm, 左cm, 视觉code, 视觉label, conf)
SCRIPT = [
    (150, 400, "N", "无障碍物", 0.0),      # 正常行走
    (110, 400, "P", "人", 0.86),           # 视觉先发现远处行人
    (75, 400, "P", "人", 0.88),            # CAUTION 模态一致
    (35, 400, "P", "人", 0.91),            # STOP 模态一致
    (30, 400, "P", "人", 0.92),            # 持续急停
    (200, 30, "P", "人", 0.80),            # 左侧来人 → 避右
    (200, 400, "N", "无障碍物", 0.0),      # 恢复安全
    (25, 400, "N", "无障碍物", 0.0),       # 超声近距但视觉空旷 → 疑似串扰降级
    (25, 400, "N", "无障碍物", 0.0),       # 持续串扰标记
    (180, 400, "V", "汽车", 0.80),         # 视觉预警车辆
    (400, 400, "V", "汽车", 0.90),         # 超声无回波 + 视觉有车 → 盲区补位
    (160, 400, "N", "无障碍物", 0.0),      # 回到安全
]

print("向 %s 推送演示数据（%d 帧一轮，Ctrl+C 停止）" % (BASE, len(SCRIPT)))
i = 0
while True:
    F, L, code, label, conf = SCRIPT[i % len(SCRIPT)]
    i += 1
    # 视觉先到（模拟摄像头帧率快于超声上传）
    post("/see_json", json.dumps({"code": code, "label": label, "conf": conf}), "application/json")
    frame = "F=%d,L=%d,RT=400,RN=1,AX=0.0,AY=0.0,AZ=9.8,P=0.0,R=0.0,LUX=320" % (F, L)
    ok = post("/telemetry", frame)
    print("  帧%02d F=%3s L=%3s 视觉=%s(%s) %s" % (i % len(SCRIPT), F, L, code, conf, "OK" if ok else "FAIL"))
    time.sleep(INTERVAL)
