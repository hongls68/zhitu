"""
知途 · 融合模型基线训练（fusion_train.py）

用融合层积累的多模态样本训练小模型，替换规则层（答辩"技术要答细节"的证据）。
    python fusion_train.py                 # 默认读 dataset/mm.jsonl
    python fusion_train.py dataset_demo/mm.jsonl
依赖：pip install scikit-learn joblib
"""
import json
import os
import sys

import numpy as np

DATA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "dataset", "mm.jsonl")
CLASSES = ["STOP", "AVOID_LEFT", "AVOID_RIGHT", "CAUTION", "SAFE"]
FEATS = ["F", "vF", "L", "RT", "P", "R", "LUX", "AX", "AY", "AZ",
         "v_isP", "v_isV", "v_isN", "v_conf"]


def load(path):
    X, y = [], []
    with open(path, encoding="utf-8") as f:
        for line in f:
            r = json.loads(line)
            code = r.get("v_code")
            X.append([r["F"], r["vF"], r["L"], r["RT"], r["P"], r["R"], r["LUX"],
                      r["AX"], r["AY"], r["AZ"],
                      1 if code == "P" else 0, 1 if code == "V" else 0,
                      1 if code == "N" else 0, r.get("v_conf") or 0.0])
            if r["label"] in CLASSES:
                y.append(CLASSES.index(r["label"]))
            else:
                y.append(CLASSES.index("SAFE"))
            if len(X) != len(y):
                X.pop()
    return np.array(X, dtype=float), np.array(y, dtype=int)


def main():
    if not os.path.exists(DATA):
        print("[数据] 找不到 %s" % DATA)
        print("  先跑 python fusion_demo.py 生成演示样本，或带杖出行让服务器自动积累")
        return
    X, y = load(DATA)
    cnt = np.bincount(y, minlength=len(CLASSES))
    print("[数据] %d 条样本  类别分布: %s" % (len(X), "  ".join("%s=%d" % (CLASSES[i], cnt[i]) for i in range(len(CLASSES)))))
    if len(X) < 200:
        print("[提示] 样本 <200，结果仅供参考——数据集本身就是护城河，持续采集")
    try:
        from sklearn.ensemble import RandomForestClassifier
        from sklearn.neural_network import MLPClassifier
        from sklearn.model_selection import train_test_split
        from sklearn.metrics import classification_report
    except ImportError:
        print("[依赖] 请先安装: pip install scikit-learn joblib")
        return
    if len(set(y)) < 2 or len(X) < 20:
        print("[数据] 类别太少或样本太少，先多采一些再训练")
        return
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, random_state=42)
    models = {
        "随机森林": RandomForestClassifier(n_estimators=200, max_depth=10, random_state=42, n_jobs=-1),
        "MLP融合网": MLPClassifier(hidden_layer_sizes=(64, 32), max_iter=800, random_state=42),
    }
    best, best_acc = None, -1.0
    for name, m in models.items():
        m.fit(Xtr, ytr)
        acc = float((m.predict(Xte) == yte).mean())
        print("\n[%s] 测试集准确率 %.1f%%" % (name, acc * 100))
        print(classification_report(yte, m.predict(Xte), target_names=[c for c in CLASSES if c in set(yte) | set(ytr)], zero_division=0))
        if acc > best_acc:
            best, best_acc = (name, m), acc
    try:
        import joblib
        out = os.path.join(os.path.dirname(os.path.abspath(DATA)), "fusion_model.joblib")
        joblib.dump(best[1], out)
        print("[保存] 最优模型 %s → %s" % (best[0], out))
    except Exception as e:
        print("[保存] 跳过（joblib 未装？）:", e)
    print("\n[下一步] 服务器 /fusion/stats 看数据量；样本>2000 后可用模型输出替换 fusion.py 的规则层")


if __name__ == "__main__":
    main()
