"""
知途 · 多模态融合决策层（fusion.py）

把两条独立数据流融合成 5 类决策事件：
  STOP / AVOID_LEFT / AVOID_RIGHT / CAUTION / SAFE

职责（对应老师三条要求）：
  1. 异构时序对齐 —— 视觉结果只在新鲜窗口(默认2s)内参与决策
  2. 误报抑制     —— 超声<40cm 但视觉明确"空旷" → 判疑似串扰，降级并标记
                      视觉见"人/车"但超声无回波 → 超声盲区(玻璃/吸收)，视觉补位
  3. 数据集闭环   —— 每个决策窗落一条 JSONL 样本（含 agree/suspect 标记），
                      供 fusion_train.py 训练融合模型，逐步替换规则层
"""
import json
import os
import time
from collections import deque

EVENTS = ["STOP", "AVOID_LEFT", "AVOID_RIGHT", "CAUTION", "SAFE"]
LEVEL = {"STOP": 4, "AVOID_LEFT": 3, "AVOID_RIGHT": 3, "CAUTION": 2, "SAFE": 1}


class FusionEngine:
    def __init__(self, dataset_path=None, vision_ttl=2.0):
        self.hist = deque(maxlen=24)      # (ts, F)
        self.vision = None                # {code,label,conf,ts}
        self.last = None
        self.n = 0
        self.n_suspect = 0
        self.n_blind = 0
        self.counts = {e: 0 for e in EVENTS}
        self.dataset_path = dataset_path
        self.vision_ttl = vision_ttl
        if dataset_path:
            d = os.path.dirname(dataset_path)
            if d:
                os.makedirs(d, exist_ok=True)

    # ---------- 视觉侧（/see 调用） ----------
    def on_vision(self, code, label, conf, ts=None):
        self.vision = {"code": code, "label": label,
                       "conf": float(conf), "ts": ts or time.time()}

    # ---------- 设备遥测侧（/telemetry 调用） ----------
    def on_telemetry(self, t):
        now = t.get("ts") or time.time()
        F = int(t.get("F", -1))
        L = int(t.get("L", -1))
        RT = int(t.get("RT", -1))
        RN = int(t.get("RN", 1))
        self.hist.append((now, F))
        speed = self._speed(now)
        v = self.vision if (self.vision and now - self.vision["ts"] <= self.vision_ttl) else None
        event, reasons, agree, suspect, blind = self._decide(F, L, RT, RN, speed, v)
        self.n += 1
        self.counts[event] += 1
        if suspect:
            self.n_suspect += 1
        if blind:
            self.n_blind += 1
        self.last = {"ts": round(now, 3), "event": event, "reasons": reasons,
                     "agree": agree, "suspect": suspect, "blind": blind,
                     "F": F, "vF": round(speed, 1), "L": L, "RT": RT if RN else -1,
                     "v_code": v["code"] if v else None,
                     "v_conf": v["conf"] if v else None,
                     "P": t.get("P", 0.0), "R": t.get("R", 0.0),
                     "LUX": t.get("LUX", 0)}
        self._log(t, self.last)
        return self.last

    # ---------- 接近速度（cm/s，正=逼近） ----------
    def _speed(self, now):
        past = None
        for ts, F in self.hist:
            if now - ts >= 1.0:
                past = (ts, F)
            else:
                break
        if not past:
            return 0.0
        t0, F0 = past
        dt = now - t0
        if dt <= 0:
            return 0.0
        F1 = self.hist[-1][1]
        if F0 in (-1, 400) or F1 in (-1, 400):
            return 0.0
        return max(-200.0, min(200.0, (F0 - F1) / dt))

    # ---------- 融合规则（当前版本；训练后的模型替换这里） ----------
    def _decide(self, F, L, RT, RN, speed, v):
        reasons = []
        event = "SAFE"
        agree = suspect = blind = False

        def valid(d):
            return d is not None and 0 < d < 400

        # 超声主通道（设备端本地安全逻辑的云端镜像，用于数据标注与展示）
        if valid(F):
            ttc = F / speed if speed > 20 else None
            if F < 40 or (ttc is not None and ttc < 0.8):
                event = "STOP"
                reasons.append("前方 %dcm%s" % (F, (" TTC %.1fs" % ttc) if ttc else ""))
            elif F < 80:
                event = "CAUTION"
                reasons.append("前方 %dcm" % F)

        # 侧向通道（不越过 STOP）
        side = None
        if valid(L) and L < 40:
            side = "AVOID_RIGHT"
            reasons.append("左侧 %dcm → 避右" % L)
        elif RN and valid(RT) and RT < 40:
            side = "AVOID_LEFT"
            reasons.append("右侧 %dcm → 避左" % RT)
        if side and LEVEL[side] > LEVEL[event]:
            event = side

        # 视觉修正层
        if v:
            blocking = v["code"] in ("P", "V") and v["conf"] >= 0.5
            if blocking:
                if event in ("STOP", "CAUTION"):
                    agree = True
                    reasons.append("视觉印证：%s" % v["label"])
                elif event == "SAFE":
                    if not valid(F):
                        blind = True
                        reasons.append("视觉发现 %s（超声无回波·盲区补位）" % v["label"])
                    else:
                        reasons.append("视觉预警 %s（距离尚远）" % v["label"])
                    event = "CAUTION"
            elif v["code"] == "N" and event == "STOP":
                suspect = True
                event = "CAUTION"
                reasons.append("模态冲突：超声近距/视觉空旷 → 疑似串扰，降级")
        return event, reasons, agree, suspect, blind

    # ---------- 数据集落盘 ----------
    def _log(self, t, d):
        if not self.dataset_path:
            return
        row = {"ts": d["ts"], "label": d["event"],
               "F": d["F"], "vF": d["vF"], "L": d["L"], "RT": d["RT"],
               "AX": t.get("AX", 0.0), "AY": t.get("AY", 0.0), "AZ": t.get("AZ", 0.0),
               "P": d["P"], "R": d["R"], "LUX": d["LUX"],
               "v_code": d["v_code"], "v_conf": d["v_conf"],
               "agree": d["agree"], "suspect": d["suspect"], "blind": d["blind"]}
        try:
            with open(self.dataset_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
        except Exception:
            pass

    def snapshot(self):
        return {"last": self.last, "vision": self.vision,
                "frames": self.n, "events": self.counts}

    def stats(self):
        lines = 0
        if self.dataset_path and os.path.exists(self.dataset_path):
            with open(self.dataset_path, encoding="utf-8") as f:
                lines = sum(1 for _ in f)
        return {"frames": self.n, "suspect": self.n_suspect, "blind": self.n_blind,
                "suspect_rate": round(self.n_suspect / max(1, self.n), 4),
                "events": self.counts, "dataset_lines": lines}
