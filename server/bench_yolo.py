"""本地 YOLO 延迟基准：同一张图连续推理，记录均值 / p50 / p95。

用法（在 server/ 目录下）：
    python bench_yolo.py --weights yolo26n.pt --image test_bus.jpg
    python bench_yolo.py --weights yolo26n.pt --image test_bus.jpg --nms   # 用默认 NMS

输出的是本机实测，不冒充官方基准。换模型后必须重跑，才能改 docs/28 和 docs/56 的耗时口径。
"""

import argparse
import statistics
import time
import cv2
from ultralytics import YOLO


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--weights", default="yolo26n.pt")
    p.add_argument("--image", default="test_bus.jpg")
    p.add_argument("--n", type=int, default=50)
    p.add_argument("--warmup", type=int, default=5)
    p.add_argument("--nms", action="store_true", help="使用默认 NMS；不加则走 nms=False 端到端")
    args = p.parse_args()

    img = cv2.imread(args.image)
    if img is None:
        raise SystemExit(f"图片打不开：{args.image}")
    src_size = (img.shape[1], img.shape[0])
    if src_size != (320, 240):
        img = cv2.resize(img, (320, 240))

    model = YOLO(args.weights)
    kwargs = {"verbose": False}
    if not args.nms:
        kwargs["nms"] = False

    for _ in range(args.warmup):
        model(img, **kwargs)

    ms, last = [], None
    for _ in range(args.n):
        t0 = time.perf_counter()
        last = model(img, **kwargs)[0]
        ms.append((time.perf_counter() - t0) * 1000)

    ordered = sorted(ms)

    def pct(q):
        return ordered[min(len(ordered) - 1, int(len(ordered) * q))]

    print(f"model      : {args.weights}")
    print(f"nms        : {args.nms}")
    print(f"image      : {src_size[0]}x{src_size[1]} -> 320x240")
    print(f"frames     : {args.n} (warmup {args.warmup})")
    print(f"mean_ms    : {statistics.mean(ms):.2f}")
    print(f"p50_ms     : {pct(0.5):.2f}")
    print(f"p95_ms     : {pct(0.95):.2f}")
    print(f"min_ms     : {min(ms):.2f}")
    print(f"max_ms     : {max(ms):.2f}")

    wanted = {"person", "bicycle", "car", "motorcycle", "bus", "truck", "traffic light"}
    hits = []
    if last is not None and getattr(last, "boxes", None) is not None:
        for box in last.boxes:
            name = model.names[int(box.cls)]
            if name in wanted:
                hits.append((name, round(float(box.conf), 3)))
    print("detections :", hits[:10])


if __name__ == "__main__":
    main()
