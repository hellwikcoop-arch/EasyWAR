#!/usr/bin/env python3
"""Вивантажує дороги OpenStreetMap для міст 3D-карти й пакує їх у src/public/map-assets/<slug>_roads.png.

Для кожного міста з cities3d.json (bbox) запитує Overpass API про дороги класів motorway…residential,
спрощує ламані (вузли ближче 3 м зливаються, Дуглас–Пекер 1,5 м) і записує пакет DNR1:

    'DNR1' | u32 кількість доріг | для кожної: u8 клас, u16 n, n × (u16 x, u16 y)

x, y — метри від північно-західного кута bbox (x на схід, y на південь), як у пакетах забудови DNB2/DNB3.
Байти лежать у PNG у відтінках сірого шириною 4096 (один байт на піксель), бо оболонка віддає
зображення, а не сирі файли; `map-app.js` читає їх у воркері так само, як забудову.

Класи (ширина проїжджої частини в метрах задана в map-app.js, ROAD_WIDTHS):
  0 motorway, trunk (+link)   1 primary (+link)   2 secondary (+link)   3 tertiary (+link)
  4 residential, unclassified, living_street
  5 service (проїзди у дворах, під'їзди)   6 track (ґрунтовки)   7 footway, path, pedestrian, cycleway, steps (доріжки)
Класи 5–7 карта малює світлими вузькими стрічками без розмітки, окремою сіткою під вулицями.

Запуск: python3 script/map_roads.py [--skip-paths] [slug ...]   (без аргументів — усі міста; потрібна мережа до overpass-api.de)
--skip-paths не пакує клас 7 (доріжки): для найбільших міст (Київ), щоб пакет укладався в 1,5 МБ.
Дані © OpenStreetMap contributors, ODbL (CREDITS.md у map-assets).
"""
import json
import math
import struct
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "src" / "public" / "map-assets"
OVERPASS = [   # дзеркала Overpass по черзі: основне часто відповідає 502/504 під навантаженням
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
]
CLASSES = {
    "motorway": 0, "trunk": 0, "motorway_link": 0, "trunk_link": 0,
    "primary": 1, "primary_link": 1,
    "secondary": 2, "secondary_link": 2,
    "tertiary": 3, "tertiary_link": 3,
    "residential": 4, "unclassified": 4, "living_street": 4,
    "service": 5, "track": 6,
    "footway": 7, "path": 7, "pedestrian": 7, "cycleway": 7, "steps": 7,
}
QUERY = ('[out:json][timeout:240];way["highway"~"^(%s)$"](%f,%f,%f,%f);out geom;')


def fetch(bbox):
    lon0, lon1, lat0, lat1 = bbox
    q = QUERY % ("|".join(CLASSES), lat0, lon0, lat1, lon1)
    data = urllib.parse.urlencode({"data": q}).encode()
    for attempt in range(8):
        url = OVERPASS[attempt % len(OVERPASS)]
        req = urllib.request.Request(url, data=data, headers={"User-Agent": "EasyWAR map roads (one-off export)"})
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001 — Overpass часто відповідає 429/504, чекаємо й беремо наступне дзеркало
            wait = 15 * (attempt + 1)
            print(f"  {url.split('/')[2]}: {e}; повтор через {wait} с", flush=True)
            time.sleep(wait)
    raise SystemExit("Overpass недоступний")


def simplify(pts, tol):
    """Дуглас–Пекер у метрах."""
    if len(pts) < 3:
        return pts
    ax, ay = pts[0]
    bx, by = pts[-1]
    dx, dy = bx - ax, by - ay
    ln = math.hypot(dx, dy) or 1e-9
    best, idx = -1.0, 0
    for i in range(1, len(pts) - 1):
        px, py = pts[i]
        d = abs((px - ax) * dy - (py - ay) * dx) / ln
        if d > best:
            best, idx = d, i
    if best > tol:
        return simplify(pts[: idx + 1], tol)[:-1] + simplify(pts[idx:], tol)
    return [pts[0], pts[-1]]


def pack(ways):
    out = bytearray(b"DNR1")
    out += struct.pack("<I", len(ways))
    for cls, pts in ways:
        out += struct.pack("<BH", cls, len(pts))
        for x, y in pts:
            out += struct.pack("<HH", x, y)
    return bytes(out)


def to_png(blob, path):
    w = 4096
    h = (len(blob) + w - 1) // w
    arr = np.zeros(w * h, dtype=np.uint8)
    arr[: len(blob)] = np.frombuffer(blob, dtype=np.uint8)
    Image.fromarray(arr.reshape(h, w), "L").save(path, optimize=True)


def build(city, skip_paths=False):
    lon0, lon1, lat0, lat1 = city["bbox"]
    lon_m = 111320 * math.cos(math.radians((lat0 + lat1) / 2))
    data = fetch(city["bbox"])
    ways = []
    nodes = 0
    for el in data.get("elements", []):
        if el.get("type") != "way":
            continue
        cls = CLASSES.get(el.get("tags", {}).get("highway", ""))
        if cls is None or "geometry" not in el or (skip_paths and cls == 7):
            continue
        pts = []
        for g in el["geometry"]:
            x = (g["lon"] - lon0) * lon_m
            y = (lat1 - g["lat"]) * 111320
            if not (0 <= x < 65535 and 0 <= y < 65535):
                continue
            if pts and math.hypot(x - pts[-1][0], y - pts[-1][1]) < 3:
                continue
            pts.append((x, y))
        pts = simplify(pts, 1.5 if cls < 5 else 2.0)
        if len(pts) < 2:
            continue
        pts = [(int(round(x)), int(round(y))) for x, y in pts][:65535]
        ways.append((cls, pts))
        nodes += len(pts)
    blob = pack(ways)
    path = ASSETS / f"{city['slug']}_roads.png"
    to_png(blob, path)
    print(f"{city['slug']}: {len(ways)} доріг, {nodes} вузлів, {len(blob) // 1024} КБ → {path.name}", flush=True)
    return path.name


def main(argv):
    cities_path = ASSETS / "cities3d.json"
    cities = json.loads(cities_path.read_text("utf8"))
    skip_paths = "--skip-paths" in argv
    argv = [a for a in argv if not a.startswith("--")]
    wanted = set(argv) or {c["slug"] for c in cities}
    for city in cities:
        if city["slug"] not in wanted:
            continue
        city["roads"] = build(city, skip_paths)
        cities_path.write_text(json.dumps(cities, ensure_ascii=False, indent=1) + "\n", "utf8")
        time.sleep(5)   # ввічлива пауза для Overpass


if __name__ == "__main__":
    main(sys.argv[1:])
