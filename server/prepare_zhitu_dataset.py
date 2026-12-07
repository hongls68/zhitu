"""把 COCO128 的 80 类标注合并成知途的 3 类，划分 train/val。

映射：
  person(0)                         -> 0 person
  bicycle/car/motorcycle/bus/truck -> 1 vehicle
  traffic light(9)                  -> 2 traffic light
其他类丢弃；没有任何目标类的图片不纳入。
"""
import os
import random
import shutil
from pathlib import Path

SRC = Path(r"C:\Users\user\Desktop\知途\server\coco128")
DST = Path(r"C:\Users\user\zhitu_train\dataset")

CLASS_MAP = {
    0: 0,
    1: 1, 2: 1, 3: 1, 5: 1, 7: 1,
    9: 2,
}
KEEP = set(CLASS_MAP)


def main():
    src_img = SRC / "images" / "train2017"
    src_lbl = SRC / "labels" / "train2017"
    for sub in ("images", "labels"):
        for split in ("train", "val"):
            (DST / sub / split).mkdir(parents=True, exist_ok=True)

    items = []
    stats = {"total": 0, "kept": 0, "cls": [0, 0, 0]}
    for lbl in sorted(src_lbl.glob("*.txt")):
        stats["total"] += 1
        out_lines = []
        for line in lbl.read_text(encoding="utf-8").strip().splitlines():
            parts = line.split()
            if len(parts) < 5:
                continue
            old = int(parts[0])
            if old not in KEEP:
                continue
            new = CLASS_MAP[old]
            out_lines.append(f"{new} " + " ".join(parts[1:5]))
            stats["cls"][new] += 1
        if out_lines:
            items.append((lbl.stem, out_lines))
            stats["kept"] += 1

    random.Random(20261207).shuffle(items)
    n_val = max(1, round(len(items) * 0.25))
    splits = {"val": items[:n_val], "train": items[n_val:]}

    for split, pairs in splits.items():
        for stem, lines in pairs:
            src = src_img / (stem + ".jpg")
            if not src.exists():
                continue
            shutil.copy2(src, DST / "images" / split / (stem + ".jpg"))
            (DST / "labels" / split / (stem + ".txt")).write_text(
                "\n".join(lines) + "\n", encoding="utf-8"
            )

    data_yaml = (
        f"path: {DST.as_posix()}\n"
        "train: images/train\n"
        "val: images/val\n"
        "names: ['person', 'vehicle', 'traffic light']\n"
    )
    (DST / "data.yaml").write_text(data_yaml, encoding="utf-8")
    print(f"总图片 {stats['total']} -> 保留 {stats['kept']}")
    print(f"目标框: person={stats['cls'][0]}, vehicle={stats['cls'][1]}, traffic light={stats['cls'][2]}")
    print(f"train={len(splits['train'])}, val={len(splits['val'])}")
    print(data_yaml)


if __name__ == "__main__":
    main()
