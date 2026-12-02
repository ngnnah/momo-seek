#!/usr/bin/env python3
"""Cuts a Codex sticker sheet (die-cut stickers on flat magenta) into one transparent PNG each.

    uv run --with pillow --with numpy --with scipy tools/cut-stickers.py [--grid COLSxROWS] SHEET.png OUT_DIR name1 name2 ...

Stickers are found as the shapes left after the magenta is keyed out, sorted in reading order
(rows top to bottom, then left to right) and saved as OUT_DIR/<name>.png, at most 256 px.
Names are given in that same order; with fewer names than stickers the rest are skipped,
and the script says how many it found so a count that's off is caught.
--grid 3x4 is for a sheet laid out in an even grid whose stickers nearly touch or have loose bits
(sparkles, speed lines) outside their white outline: every piece goes to the grid cell its centre
falls in, and each cell is one sticker.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage


def magenta_alpha(rgb: np.ndarray) -> np.ndarray:
    """0 on pure magenta, 1 well away from it, soft in between (for anti-aliased edges)."""
    r, g, b = (rgb[..., i].astype(np.float32) for i in range(3))
    # How magenta a pixel is: red and blue high and alike, green low.
    m = np.minimum(r, b) - g - np.abs(r - b) * 0.5
    return np.clip(1.0 - (m - 60.0) / 120.0, 0.0, 1.0)


def main() -> None:
    args = sys.argv[1:]
    grid = None
    if args[:1] == ["--grid"]:
        grid, args = tuple(int(v) for v in args[1].lower().split("x")), args[2:]
    if len(args) < 3:
        sys.exit(__doc__)
    sheet, out, names = Path(args[0]), Path(args[1]), args[2:]
    im = np.asarray(Image.open(sheet).convert("RGB"))
    alpha = magenta_alpha(im)
    solid = alpha > 0.5
    solid = ndimage.binary_fill_holes(ndimage.binary_opening(solid, iterations=2))
    labels, n = ndimage.label(solid)
    if grid:
        # Relabel every piece by the grid cell its centre falls in.
        cols, rows_n = grid
        cell = np.zeros(n + 1, dtype=np.int32)
        for i, (cy, cx) in enumerate(ndimage.center_of_mass(solid, labels, range(1, n + 1)), start=1):
            cell[i] = 1 + min(int(cy * rows_n / im.shape[0]), rows_n - 1) * cols + min(int(cx * cols / im.shape[1]), cols - 1)
        labels = cell[labels]
        n = cols * rows_n
    min_area = im.shape[0] * im.shape[1] * 0.002
    boxes = []
    for i, sl in enumerate(ndimage.find_objects(labels), start=1):
        area = (labels[sl] == i).sum()
        if area >= min_area:
            boxes.append((i, sl))
    # Reading order: group into rows by vertical centre, then left to right.
    boxes.sort(key=lambda b: (b[1][0].start + b[1][0].stop) / 2)
    rows, row = [], []
    for b in boxes:
        cy = (b[1][0].start + b[1][0].stop) / 2
        if row and cy - (row[-1][1][0].start + row[-1][1][0].stop) / 2 > im.shape[0] * 0.08:
            rows.append(row)
            row = []
        row.append(b)
    if row:
        rows.append(row)
    ordered = [b for r in rows for b in sorted(r, key=lambda b: b[1][1].start)]
    print(f"{sheet.name}: {len(ordered)} stickers in {len(rows)} rows ({', '.join(str(len(r)) for r in rows)})")

    out.mkdir(parents=True, exist_ok=True)
    for name, (i, sl) in zip(names, ordered):
        pad = 4
        y0, y1 = max(sl[0].start - pad, 0), min(sl[0].stop + pad, im.shape[0])
        x0, x1 = max(sl[1].start - pad, 0), min(sl[1].stop + pad, im.shape[1])
        crop = im[y0:y1, x0:x1].astype(np.float32)
        a = alpha[y0:y1, x0:x1] * (ndimage.binary_dilation(labels[y0:y1, x0:x1] == i, iterations=3))
        # Take the magenta spill out of the soft edge: pull red and blue down toward green.
        spill = (1 - a)[..., None]
        crop[..., 0] -= spill[..., 0] * np.maximum(crop[..., 0] - crop[..., 1], 0)
        crop[..., 2] -= spill[..., 0] * np.maximum(crop[..., 2] - crop[..., 1], 0)
        rgba = np.dstack([np.clip(crop, 0, 255), a * 255]).astype(np.uint8)
        img = Image.fromarray(rgba, "RGBA")
        img.thumbnail((256, 256), Image.LANCZOS)
        img.save(out / f"{name}.png")
        print(f"  {name}.png {img.size[0]}x{img.size[1]}")
    if len(names) != len(ordered):
        print(f"note: {len(names)} names for {len(ordered)} stickers")


if __name__ == "__main__":
    main()
