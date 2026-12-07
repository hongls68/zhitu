"""知途视觉模型：用扩大后的 COCO 数据集（1200 张）做迁移学习微调。

与 train_zhitu.py 区别：数据集换成 dataset_large，epochs 提到 50，
输出权重 zhitu_yolo26n_ft_large.pt。对比官方基线在同一验证集上的 mAP。
"""
import json
import shutil
import time
from pathlib import Path

from ultralytics import YOLO

DATA = r"C:/Users/user/zhitu_train/dataset_large/data.yaml"
BASE = Path(r"C:/Users/user/Desktop/知途/server/yolo26n.pt")
OUT = Path(r"C:/Users/user/zhitu_train")
RUNS = OUT / "runs_large"
RESULT = OUT / "results_large.json"


def metrics(model):
    m = model.val(data=DATA, imgsz=320, verbose=False, plots=False)
    return {
        "map50": round(float(m.box.map50), 4),
        "map50_95": round(float(m.box.map), 4),
    }


def main():
    result = {"data": DATA, "imgsz": 320, "epochs": 50}

    print("[1/3] 官方 YOLO26n 基线（大数据集验证集）...", flush=True)
    t0 = time.time()
    base = YOLO(str(BASE))
    result["official"] = metrics(base)
    result["official_seconds"] = round(time.time() - t0, 1)
    print("  基线:", result["official"], flush=True)

    print("[2/3] 迁移学习微调（50 epoch, imgsz=320）...", flush=True)
    t0 = time.time()
    model = YOLO(str(BASE))
    model.train(
        data=DATA,
        epochs=50,
        imgsz=320,
        batch=16,
        device=0,
        project=str(RUNS),
        name="zhitu_ft_large",
        exist_ok=True,
        verbose=False,
        plots=False,
        workers=0,
    )
    result["train_seconds"] = round(time.time() - t0, 1)

    best = RUNS / "zhitu_ft_large" / "weights" / "best.pt"
    final = OUT / "zhitu_yolo26n_ft_large.pt"
    shutil.copy2(best, final)
    result["best_weights"] = str(final)
    result["best_size_mb"] = round(final.stat().st_size / 1024 / 1024, 2)
    print("  权重已保存:", final, flush=True)

    print("[3/3] 微调权重评估...", flush=True)
    ft = YOLO(str(final))
    result["finetuned"] = metrics(ft)
    print("  微调:", result["finetuned"], flush=True)

    RESULT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print("完成，结果:", RESULT, flush=True)


if __name__ == "__main__":
    main()
