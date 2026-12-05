#!/usr/bin/env python3
"""Детальний рельєф 3D-карти: плитки нахилів 1° × 1° (~100 м/піксель) для ярів, балок і схилів.

Джерело — Mapzen Terrain Tiles (AWS Open Data, формат terrarium; це ті самі дані, з яких зібрано heights.png,
див. CREDITS.md), рівень 11 (~51 м/піксель на широті України). Для кожної градусної клітинки, що зачіпає сушу
України (за маскою heights.png), скрипт збирає висоти на рівномірній сітці lon/lat, рахує нахил на схід і на північ
та кривизну (дно яру — увігнуте) і пише JPEG:
  R = 0,5 + 0,5·tanh(2,5·dh/dсхід), G = те саме для dh/dпівніч, B = 0,5 + 0,5·tanh(K·лапласіан).
Карта бере 4 найближчі до огляду плитки й малює ними світлотінь (src/map-relief-core.js декодує).

Запуск (мережа потрібна лише тут, у застосунку — ні):
  python3 script/map_relief.py --cache /tmp/terrarium --out src/public/map-assets/relief
"""
import argparse
import json
import math
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ZOOM = 11
TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
META = {'w': 2048, 'h': 1398, 'lon0': 21.9, 'lon1': 40.5, 'lat0': 44.05, 'lat1': 52.5}
OUT_W, OUT_H = 768, 1152          # 1° lon ≈ 74 км, 1° lat ≈ 111 км → ≈ 97 м на піксель
SLOPE_K = 2.5                     # стиснення нахилу tanh; має збігатися з SLOPE_K у src/map-relief-core.js
CURV_K = 400.0                    # стиснення кривизни, 1/м
EARTH_M_PER_DEG = 111320.0


def tile_xy(lon, lat, z):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
    return x, y


def fetch(cache, x, y):
    p = cache / f'{ZOOM}_{x}_{y}.png'
    if p.exists() and p.stat().st_size > 0:
        return p
    req = urllib.request.Request(TILE_URL.format(z=ZOOM, x=x, y=y), headers={'User-Agent': 'map-relief-builder'})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                data = r.read()
            p.write_bytes(data)
            return p
        except Exception as e:  # noqa: BLE001 — retry any network error
            if attempt == 3:
                print('не вдалося', x, y, e, file=sys.stderr)
                return None
    return None


def decode(path):
    a = np.asarray(Image.open(path).convert('RGB'), dtype=np.float32)
    return a[..., 0] * 256.0 + a[..., 1] + a[..., 2] / 256.0 - 32768.0


def land_cells(heights_png):
    """Градусні клітинки (lon, lat — південно-західний кут), у яких є суша України за маскою heights.png (канал B)."""
    m = np.asarray(Image.open(heights_png).convert('RGB'))[..., 2] > 127
    cells = set()
    ys, xs = np.nonzero(m)
    lons = META['lon0'] + (xs + 0.5) / META['w'] * (META['lon1'] - META['lon0'])
    lats = META['lat1'] - (ys + 0.5) / META['h'] * (META['lat1'] - META['lat0'])
    for lo, la in zip(np.floor(lons).astype(int), np.floor(lats).astype(int)):
        cells.add((int(lo), int(la)))
    return sorted(cells)


def build_cell(lon0, lat0, cache, pool):
    # supersampled 2× grid of sample points (pixel centres), heights bilinear from the mosaic of z11 tiles
    ss = 2
    W, H = OUT_W * ss, OUT_H * ss
    lons = lon0 + (np.arange(W) + 0.5) / W
    lats = lat0 + 1.0 - (np.arange(H) + 0.5) / H
    n = 2 ** ZOOM
    fx = (lons + 180.0) / 360.0 * n
    fy = (1.0 - np.arcsinh(np.tan(np.radians(lats))) / math.pi) / 2.0 * n
    x0, x1 = int(math.floor(fx.min())), int(math.floor(fx.max()))
    y0, y1 = int(math.floor(fy.min())), int(math.floor(fy.max()))
    need = [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]
    paths = list(pool.map(lambda t: fetch(cache, *t), need))
    mosaic = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), dtype=np.float32)
    for (x, y), p in zip(need, paths):
        if p is not None:
            mosaic[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = decode(p)
    px = (fx - x0) * 256.0 - 0.5
    py = (fy - y0) * 256.0 - 0.5
    gx, gy = np.meshgrid(px, py)
    ix = np.clip(np.floor(gx).astype(int), 0, mosaic.shape[1] - 2)
    iy = np.clip(np.floor(gy).astype(int), 0, mosaic.shape[0] - 2)
    tx = np.clip(gx - ix, 0, 1)
    ty = np.clip(gy - iy, 0, 1)
    h = (mosaic[iy, ix] * (1 - tx) * (1 - ty) + mosaic[iy, ix + 1] * tx * (1 - ty)
         + mosaic[iy + 1, ix] * (1 - tx) * ty + mosaic[iy + 1, ix + 1] * tx * ty)
    h = np.maximum(h, 0.0)                     # sea and depressions below 0 are flat, as in heights.png
    h = h.reshape(OUT_H, ss, OUT_W, ss).mean(axis=(1, 3))   # area average: no aliasing of small features
    dx = EARTH_M_PER_DEG * math.cos(math.radians(lat0 + 0.5)) / OUT_W
    dy = EARTH_M_PER_DEG / OUT_H
    hp = np.pad(h, 1, mode='edge')
    s_east = (hp[1:-1, 2:] - hp[1:-1, :-2]) / (2 * dx)
    s_north = (hp[:-2, 1:-1] - hp[2:, 1:-1]) / (2 * dy)   # row 0 is north
    lap = (hp[1:-1, 2:] + hp[1:-1, :-2] - 2 * h) / (dx * dx) + (hp[:-2, 1:-1] + hp[2:, 1:-1] - 2 * h) / (dy * dy)
    enc = lambda v, k: np.clip(np.round((0.5 + 0.5 * np.tanh(v * k)) * 255.0), 1, 254).astype(np.uint8)
    rgb = np.dstack([enc(s_east, SLOPE_K), enc(s_north, SLOPE_K), enc(lap, CURV_K)])
    return rgb, float(h.max())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True)
    ap.add_argument('--out', default='src/public/map-assets/relief')
    ap.add_argument('--heights', default='src/public/map-assets/heights.png')
    ap.add_argument('--only', help='лише одна клітинка, напр. 35,48')
    args = ap.parse_args()
    cache, out = Path(args.cache), Path(args.out)
    cache.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    cells = land_cells(args.heights)
    if args.only:
        lo, la = (int(v) for v in args.only.split(','))
        cells = [(lo, la)]
    index = []
    with ThreadPoolExecutor(max_workers=16) as pool:
        for k, (lo, la) in enumerate(cells):
            rgb, top = build_cell(lo, la, cache, pool)
            name = f'r{lo}_{la}.jpg'
            Image.fromarray(rgb).save(out / name, quality=90, optimize=True)
            index.append({'lon': lo, 'lat': la, 'file': name})
            print(f'{k + 1}/{len(cells)} {name} max {top:.0f} m', flush=True)
    meta = {'source': 'Mapzen Terrain Tiles (terrarium, AWS Open Data), z11', 'size': [OUT_W, OUT_H],
            'slopeK': SLOPE_K, 'curvK': CURV_K, 'tiles': index}
    (out / 'index.json').write_text(json.dumps(meta, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
