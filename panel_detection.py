"""Local manga panel detection and right-to-left reading order."""
import hashlib
import io
import json
import threading
from functools import lru_cache
from pathlib import Path

from PIL import Image

_lock = threading.Lock()


@lru_cache(maxsize=1)
def detector():
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    path = Path(__file__).parent / "models/panel-bubble-1024.onnx"
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


def area(box):
    return max(0, box[2] - box[0]) * max(0, box[3] - box[1])


def overlap(a, b):
    return area((max(a[0], b[0]), max(a[1], b[1]),
                 min(a[2], b[2]), min(a[3], b[3])))


def reading_order(boxes):
    if len(boxes) < 2:
        return boxes
    # Horizontal separators form reading bands. Within a band, read right first.
    for axis in (1, 0):
        ordered = sorted(boxes, key=lambda box: box[axis])
        end = ordered[0][axis + 2]
        for i, box in enumerate(ordered[1:], 1):
            if box[axis] >= end - 0.012:
                first, second = ordered[:i], ordered[i:]
                if axis == 0:
                    first, second = second, first
                return reading_order(first) + reading_order(second)
            end = max(end, box[axis + 2])
    top = min(box[1] for box in boxes)
    first = max((box for box in boxes if box[1] < top + 0.09), key=lambda box: box[2])
    return [first] + reading_order([box for box in boxes if box is not first])


def detect_frames(data):
    import numpy as np

    with Image.open(io.BytesIO(data)) as source:
        ratio = 1024 / max(source.size)
        small = source.convert("RGB").resize(
            tuple(max(1, round(size * ratio)) for size in source.size), Image.Resampling.BILINEAR)
    x, y = (1024 - small.width) // 2, (1024 - small.height) // 2
    canvas = Image.new("RGB", (1024, 1024), (114,) * 3)
    canvas.paste(small, (x, y))
    tensor = np.asarray(canvas, dtype=np.float32).transpose(2, 0, 1)[None] / 255
    model = detector()
    rows = model.run(None, {model.get_inputs()[0].name: tensor})[0][0].T
    panels, bubbles = [], []
    for row in sorted(rows[rows[:, 4:].max(axis=1) > 0.35], key=lambda r: -max(r[4:])):
        cx, cy, width, height = row[:4]
        group = (panels, bubbles)[int(row[4:].argmax())]
        box = np.clip([(cx - width/2 - x) / small.width, (cy - height/2 - y) / small.height,
                       (cx + width/2 - x) / small.width, (cy + height/2 - y) / small.height], 0, 1).tolist()
        if area(box) >= 0.001 and all(overlap(box, b) / (area(box) + area(b) - overlap(box, b)) <= 0.45 for b in group):
            group.append(box)
    panels = reading_order(panels)
    frames = [box.copy() for box in panels]
    for bubble in bubbles if panels else []:
        owner = max(range(len(panels)), key=lambda i: overlap(bubble, panels[i]))
        if overlap(bubble, panels[owner]) > 0.2 * area(bubble):
            a = frames[owner]
            frames[owner] = [min(a[0], bubble[0]), min(a[1], bubble[1]),
                             max(a[2], bubble[2]), max(a[3], bubble[3])]
    return frames


def page_frames(data, cache):
    path = cache / ("v1-" + hashlib.sha256(data).hexdigest() + ".json")
    with _lock:
        try:
            return json.loads(path.read_text())
        except (OSError, ValueError):
            frames = detect_frames(data)
        try:
            cache.mkdir(parents=True, exist_ok=True)
            temporary = path.with_suffix(".tmp")
            temporary.write_text(json.dumps(frames))
            temporary.replace(path)
        except OSError:
            pass
        return frames
