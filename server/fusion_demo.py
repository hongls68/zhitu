"""
知途 · 融合层离线演示（不需要启动服务器）
    python fusion_demo.py

四个场景对应老师答辩会问的四件事：
  1. 模态一致（超声+视觉都说是人）→ 高置信 STOP
  2. 侧向障碍 → 方向决策
  3. 串扰误报（超声近距但视觉空旷）→ 降级 + 标记困难样本
  4. 超声盲区（玻璃/吸收，视觉看见但超声无回波）→ 视觉补位
"""
import time
from fusion import FusionEngine

eng = FusionEngine(dataset_path="dataset_demo/mm.jsonl", vision_ttl=2.0)
base = time.time()
clk = [0.0]


def frame(F, L=400, RT=400, **kw):
    clk[0] += 0.5
    t = {"ts": base + clk[0], "F": F, "L": L, "RT": RT, "RN": 1,
         "AX": 0.0, "AY": 0.0, "AZ": 9.8, "P": 0.0, "R": 0.0, "LUX": 300}
    t.update(kw)
    return t


print("=" * 62)
print("场景1 逼近行人：超声 150→35cm，视觉同步报'人'(0.87)")
for F in (150, 120, 90, 60, 35):
    eng.on_vision("P", "人", 0.87, ts=base + clk[0] + 0.5)
    d = eng.on_telemetry(frame(F))
    print("   F=%3dcm → %-11s agree=%-5s | %s" % (F, d["event"], d["agree"], "; ".join(d["reasons"])))

print("-" * 62)
print("场景2 左侧障碍 30cm（正前方安全）")
d = eng.on_telemetry(frame(200, L=30))
print("   L=30cm → %-11s | %s" % (d["event"], "; ".join(d["reasons"])))

print("-" * 62)
print("场景3 疑似串扰：超声 25cm，但视觉明确'空旷'")
eng.on_vision("N", "无障碍物", 0.0, ts=base + clk[0] + 0.5)
d = eng.on_telemetry(frame(25))
print("   F=25 + 视觉N → %-11s suspect=%s | %s" % (d["event"], d["suspect"], "; ".join(d["reasons"])))

print("-" * 62)
print("场景4 超声盲区（玻璃门）：超声无回波，视觉报'人'(0.91)")
eng.on_vision("P", "人", 0.91, ts=base + clk[0] + 0.5)
d = eng.on_telemetry(frame(400))
print("   F=400 + 视觉P → %-11s blind=%s | %s" % (d["event"], d["blind"], "; ".join(d["reasons"])))

print("=" * 62)
print("统计:", eng.stats())
print("数据集: dataset_demo/mm.jsonl（每帧一条多模态样本，可直接喂 fusion_train.py）")
