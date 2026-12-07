"""从 COCO val2017 官方标注筛选含目标类的图片，下载并转成知途 3 类 YOLO 格式。

比 coco128 大得多：val2017 有 5000 张图，含目标类约 3000+ 张。
我们取 MAX_IMAGES 张（可配置），按 COCO 官方 category_id 映射：
  1 person          -> 0 person
  2/3/4/6/8 车类     -> 1 vehicle
  10 traffic light  -> 2 traffic light
"""
import json
import os
import random
import shutil
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from io import BytesIO
from pathlib import Path

from PIL import Image

RAW = Path(r"C:/Users/user/zhitu_train/raw/annotations/instances_val2017.json")
DST = Path(r"C:/Users/user/zhitu_train/dataset_large")
IMG_URL = "http://images.cocodataset.org/val2017/{:012d}.jpg"
MAX_IMAGES = int(os.getenv("ZT_MAX_IMG", "1200"))
SEED = 20261207

# COCO 官方 category_id (1-based)
MAP = {1: 0, 2: 1, 3: 1, 4: 1, 6: 1, 8: 1, 10: 2}


def build_index():
    data = json.loads(RAW.read_text(encoding="utf-8"))
    by_img = defaultdict(list)
    for a in data["annotations"]:
        cid = a["category_id"]
        if cid not in MAP:
            continue
        x, y, w, h = a["bbox"]
        by_img[a["image_id"]].append(
            (MAP[cid], x, y, w, h, a.get("iscrowd", 0))
        )
    # 只保留图片尺寸已知、且至少有一类目标、且不含 crowd 的图
    sizes = {im["id"]: (im["width"], im["height"]) for im in data["images"]}
    ids = []
    for iid, anns in by_img.items():
        if iid not in sizes:
            continue
        anns = [a for a in anns if not a[5]]
        if anns:
            ids.append(iid)
    ids.sort()
    random.Random(SEED).shuffle(ids)
    return ids, by_img, sizes


def download(iid):
    url = IMG_URL.format(iid)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=25) as r:
            raw = r.read()
        img = Image.open(BytesIO(raw))
        img.load()
        return iid, raw, None
    except Exception as e:
        return iid, None, str(e)[:100]


def main():
    for sub in ("images", "labels"):
        for split in ("train", "val"):
            (DST / sub / split).mkdir(parents=True, exist_ok=True)

    ids, by_img, sizes = build_index()
    print(f"含目标类图片 {len(ids)} 张，取前 {MAX_IMAGES} 张", flush=True)
    chosen = ids[:MAX_IMAGES]

    # 并发下载
    ok, fail = 0, 0
    with ThreadPoolExecutor(max_workers=16) as ex:
        futs = {ex.submit(download, i): i for i in chosen}
        for fu in as_completed(futs):
            iid, raw, err = fu.result()
            if raw is None:
                fail += 1
                continue
            (DST / "_tmp_{:012d}.jpg".format(iid)).write_bytes(raw)
            ok += 1
            if ok % 200 == 0:
                print(f"  下载 {ok}/{len(chosen)}", flush=True)
    print(f"下载完成：成功 {ok}，失败 {fail}", flush=True)

    # 转标注 + 划分
    n_val = round(ok * 0.2)
    written = 0
    cls = [0, 0, 0]
    for idx, iid in enumerate(chosen):
        tmp = DST / "_tmp_{:012d}.jpg".format(iid)
        if not tmp.exists():
            continue
        split = "val" if idx < n_val else "train"
        shutil.move(str(tmp), str(DST / "images" / split / "{:012d}.jpg".format(iid)))
        w, h = sizes[iid]
        lines = []
        for c, x, y, bw, bh, crowd in by_img[iid]:
            # 转成归一化中心点格式，裁掉越界框
            cx = min(max((x + bw / 2) / w, 0), 1)
            cy = min(max((y + bh / 2) / h, 0), 1)
            nw = min(max(bw / w, 0), 1)
            nh = min(max(bh / h, 0), 1)
            if nw <= 0.001 or nh <= 0.001:
                continue
            lines.append(f"{c} {cx:.6f} {cy:.6f} {nw:.6f} {nh:.6f}")
            cls[c] += 1
        if lines:
            (DST / "labels" / split / "{:012d}.txt".format(iid)).write_text(
                "\n".join(lines) + "\n", encoding="utf-8"
            )
            written += 1

    yaml = (
        f"path: {DST.as_posix()}\n"
        "train: images/train\n"
        "val: images/val\n"
        "names: ['person', 'vehicle', 'traffic light']\n"
    )
    (DST / "data.yaml").write_text(yaml, encoding="utf-8")
    print(f"写入 {written} 张：train={written - n_val}, val={n_val}")
    print(f"目标框：person={cls[0]}, vehicle={cls[1]}, traffic light={cls[2]}")
    print(yaml)


if __name__ == "__main__":
    main()
