#!/usr/bin/env python3
"""Cuts one die-cut sticker (white outline) off a flat pale background, such as image-gen's
momo-stickers singles on butter yellow, into a transparent PNG of at most 256 px.

    uv run --with pillow --with numpy --with scipy tools/cut-single.py IN.png OUT.png

The background is every pixel joined to the image's edge whose colour is near the corners'
colour or a darker shade of it (the sticker's soft drop shadow); the white cut-line stops it.
"""
import sys

import numpy as np
from PIL import Image
from scipy import ndimage


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    im = np.asarray(Image.open(sys.argv[1]).convert("RGB")).astype(np.float32)
    h, w, _ = im.shape
    corners = np.array([im[2, 2], im[2, w - 3], im[h - 3, 2], im[h - 3, w - 3]]).mean(axis=0)
    # Near the background's hue: the same colour, lighter or darker (shadow), not the white line.
    unit = corners / np.linalg.norm(corners)
    norm = np.linalg.norm(im, axis=2) + 1e-6
    cos = (im @ unit) / norm
    tint = corners.max() - corners.min()  # how far the background is from grey
    spread = im.max(axis=2) - im.min(axis=2)
    bgish = (cos > 0.995) & (spread > tint * 0.45)
    labels, _ = ndimage.label(bgish)
    edge = set(np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))) - {0}
    bg = np.isin(labels, list(edge))
    solid = ndimage.binary_fill_holes(~bg)
    solid = ndimage.binary_opening(solid, iterations=2)
    # Keep the largest piece: the sticker.
    labels, n = ndimage.label(solid)
    if n > 1:
        sizes = ndimage.sum(solid, labels, range(1, n + 1))
        solid = labels == (1 + int(np.argmax(sizes)))
    alpha = ndimage.gaussian_filter(solid.astype(np.float32), 0.8)
    ys, xs = np.nonzero(solid)
    box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    rgba = np.dstack([im, alpha * 255]).astype(np.uint8)
    out = Image.fromarray(rgba, "RGBA").crop(box)
    out.thumbnail((256, 256), Image.LANCZOS)
    out.save(sys.argv[2], optimize=True)
    print(f"{sys.argv[2]}: {out.size[0]}x{out.size[1]}, sticker {solid.mean():.0%} of the picture")


if __name__ == "__main__":
    main()
