"""知途视觉模型迁移学习：YOLO26n 官方权重 -> 三类微调 -> 对比 mAP。

数据：COCO128 子里只保留 person/vehicle/traffic light 三类（公开数据，非自采）。
流程：
  1) 官方 yolo26n.pt 在 val 上评估 mAP50 / mAP50-95（基线）
  2) 以 yolo26n.pt 为起点微调 imgsz=320
  3) 微调权重在 val 上评估 mAP50 / mAP50-95
输出：结果写到 zhitu_train/results.json，权重在 zhitu_train/runs/.../weights/best.pt
"""
import json
import shutil
import time
from pathlib import Path

from ultralytics import YOLO

DATA = r"C:/Users/user/zhitu_train/dataset/data.yaml"
BASE = Path(r"C:/Users/user/Desktop/知途/server/yolo26n.pt")
OUT = Path(r"C:/Users/user/zhitu_train")
RUNS = OUT / "runs"
RESULT = OUT / "results.json"


def metrics(model):
    m = model.val(data=DATA, imgsz=320, verbose=False, plots=False)
    return {
        "map50": round(float(m.box.map50), 4),
        "map50_95": round(float(m.box.map), 4),
    }


def main():
    result = {"data": DATA, "imgsz": 320}

    print("[1/3] 官方 YOLO26n 基线评估...", flush=True)
    t0 = time.time()
    base = YOLO(str(BASE))
    result["official"] = metrics(base)
    result["official_seconds"] = round(time.time() - t0, 1)
    print("  基线:", result["official"], flush=True)

    print("[2/3] 迁移学习微调（30 epoch, imgsz=320）...", flush=True)
    t0 = time.time()
    model = YOLO(str(BASE))
    model.train(
        data=DATA,
        epochs=30,
        imgsz=320,
        batch=8,
        device=0,
        project=str(RUNS),
        name="zhitu_ft",
        exist_ok=True,
        verbose=False,
        plots=False,
        workers=0,
    )
    result["train_seconds"] = round(time.time() - t0, 1)

    best = RUNS / "zhitu_ft" / "weights" / "best.pt"
    final = OUT / "zhitu_yolo26n_ft.pt"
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
