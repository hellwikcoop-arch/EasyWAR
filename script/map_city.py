#!/usr/bin/env python3
"""Новий міський пакет 3D-карти: забудова й знімок для міста, якого ще немає в cities3d.json.

Для прямокутника міста (bbox у градусах) робить два файли в src/public/map-assets і запис у cities3d.json:
  <slug>_buildings.png — пакет забудови DNB2 з контурів будівель OpenStreetMap (Overpass API);
  <slug>_sat.jpg       — знімок Esri World Imagery (рівень 14, ≈6 м/піксель), перерахований у лінійну сітку
                         довготи й широти bbox (так карта накладає знімок: u — довгота, v — широта згори вниз).
Дороги, воду з лісами й ріллю для міста потім дають наявні скрипти:
  python3 script/map_roads.py <slug>
  python3 script/map_landcover.py --fetch --only cities <slug>
  python3 script/map_landcover.py --fetch --only cities --fields <slug>

Пакет DNB2 (його читає buildCity у src/map-app.js):
  'DNB2' | u32 кількість | для кожної будівлі: u8 n (3…160), u16 висота × 10 (м), u8 категорія,
  n × (u16 x, u16 y) у півметрах від північно-західного кута bbox (x на схід, y на південь),
  (n − 2) × 3 × u8 — трикутники даху (індекси вершин).
Обхід контуру — як в інших пакетах (знакова площа в осях x, y ≤ 0). Сторона bbox — не більше 32 км (u16 півметри).
Категорії (фасади з facades.json): 0 — приватний будинок, 1 — багатоповерхівка, 2 — промислова,
3 — громадська, 4 — сарай, гараж, господарська. Висота — з тегів height / building:levels, інакше типова для категорії.
Байти лежать у PNG у відтінках сірого шириною 4096, як і в пакетах доріг (map_roads.py).

Запуск: python3 script/map_city.py SLUG "Назва" LON0 LON1 LAT0 LAT1 [--no-sat] [--no-bld]
Потрібна мережа до overpass-api.de і server.arcgisonline.com.
Дані: будівлі © OpenStreetMap contributors (ODbL); знімок © Esri, Maxar, Earthstar Geographics (CREDITS.md у map-assets).
"""
import io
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
OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
]
ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
UA = {"User-Agent": "EasyWAR map city pack (one-off export)"}
MAX_N = 160
SAT_ZOOM = 14
SAT_WIDTH = 3072

HOUSE = {"house", "detached", "semidetached_house", "terrace", "bungalow", "farm", "cabin", "dacha", "villa", "static_caravan"}
FLATS = {"apartments", "dormitory", "hotel"}
INDUSTRY = {"industrial", "warehouse", "factory", "manufacture", "hangar", "storage_tank", "silo", "transportation", "train_station", "depot"}
PUBLIC = {"school", "university", "college", "kindergarten", "hospital", "clinic", "commercial", "retail", "office", "civic",
          "government", "public", "church", "cathedral", "chapel", "mosque", "synagogue", "temple", "religious", "stadium",
          "sports_hall", "museum", "theatre", "supermarket", "mall", "parking", "fire_station", "police"}
SHED = {"garage", "garages", "shed", "hut", "barn", "roof", "service", "greenhouse", "farm_auxiliary", "kiosk", "carport",
        "toilets", "cowshed", "stable", "sty", "boathouse", "container", "construction", "ruins", "bunker"}
DEFAULT_H = {0: 6.0, 1: 18.0, 2: 9.0, 3: 11.0, 4: 3.5}


def overpass(query):
    data = urllib.parse.urlencode({"data": query}).encode()
    for attempt in range(10):
        url = OVERPASS[attempt % len(OVERPASS)]
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=UA), timeout=600) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001 — Overpass часто відповідає 429/504: чекаємо й беремо наступне дзеркало
            wait = 20 * (attempt + 1)
            print(f"  {url.split('/')[2]}: {e}; повтор через {wait} с", flush=True)
            time.sleep(wait)
    raise SystemExit("Overpass недоступний")


def num(v):
    if v is None:
        return None
    try:
        return float(str(v).replace(",", ".").split(";")[0].strip().rstrip("m").strip())
    except ValueError:
        return None


def category(tags, area):
    b = tags.get("building", "yes")
    levels = num(tags.get("building:levels"))
    if b in SHED:
        return 4
    if b in INDUSTRY:
        return 2
    if b in PUBLIC or tags.get("amenity") or tags.get("shop") or tags.get("office"):
        return 3
    if b in FLATS:
        return 1
    if b in HOUSE:
        return 0
    # building=yes / residential: за поверховістю й площею
    if levels is not None:
        if levels >= 3:
            return 1
        return 0 if area < 400 else 3
    if area < 40:
        return 4
    if area < 260:
        return 0
    if b == "residential":
        return 1
    return 2 if area > 2500 else 3


def height(tags, cat):
    h = num(tags.get("height"))
    if h and 2 <= h <= 400:
        return h
    lv = num(tags.get("building:levels"))
    if lv and 0 < lv <= 120:
        return lv * 3.0 + (1.5 if cat in (1, 3) else 0.6)
    return DEFAULT_H[cat]


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    ax, ay = pts[0]
    bx, by = pts[-1]
    dx, dy = bx - ax, by - ay
    ln = math.hypot(dx, dy) or 1e-9
    best, idx = -1.0, 0
    for i in range(1, len(pts) - 1):
        d = abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / ln
        if d > best:
            best, idx = d, i
    if best > tol:
        return simplify(pts[: idx + 1], tol)[:-1] + simplify(pts[idx:], tol)
    return [pts[0], pts[-1]]


def signed_area(p):
    return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2


def triangulate(p):
    """Ear clipping; полігон з від'ємною знаковою площею (як у пакетах). Повертає список трійок індексів або None."""
    idx = list(range(len(p)))
    tris = []

    def cross(a, b, c):
        return (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0])

    def inside(pt, a, b, c):
        d1, d2, d3 = cross(a, b, pt), cross(b, c, pt), cross(c, a, pt)
        return d1 < 0 and d2 < 0 and d3 < 0

    guard = 0
    while len(idx) > 3 and guard < 4 * len(p) * len(p):
        guard += 1
        found = False
        for k in range(len(idx)):
            a, b, c = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            if cross(a, b, c) >= 0:   # не опукла вершина для від'ємного обходу
                continue
            if any(inside(o, a, b, c) for o in idx if o not in (a, b, c)):
                continue
            tris.append((a, b, c))
            idx.pop(k)
            found = True
            break
        if not found:
            break
    if len(idx) == 3:
        tris.append(tuple(idx))
    return tris if len(tris) == len(p) - 2 else None


def fetch_buildings(bbox, parts=3):
    lon0, lon1, lat0, lat1 = bbox
    seen, out = set(), []
    for j in range(parts):
        for i in range(parts):
            a0, a1 = lon0 + (lon1 - lon0) * i / parts, lon0 + (lon1 - lon0) * (i + 1) / parts
            b0, b1 = lat0 + (lat1 - lat0) * j / parts, lat0 + (lat1 - lat0) * (j + 1) / parts
            q = f'[out:json][timeout:300];way["building"]({b0},{a0},{b1},{a1});out tags geom;'
            data = overpass(q)
            n = 0
            for el in data.get("elements", []):
                if el.get("type") == "way" and el["id"] not in seen and "geometry" in el:
                    seen.add(el["id"])
                    out.append(el)
                    n += 1
            print(f"  частина {j * parts + i + 1}/{parts * parts}: {n} будівель", flush=True)
            time.sleep(3)
    return out


def build_pack(ways, bbox):
    lon0, lon1, lat0, lat1 = bbox
    lon_m = 111320 * math.cos(math.radians((lat0 + lat1) / 2))
    blob = bytearray(b"DNB2") + b"\0\0\0\0"
    count = 0
    for el in ways:
        pts = []
        for g in el["geometry"]:
            x, y = (g["lon"] - lon0) * lon_m, (lat1 - g["lat"]) * 111320
            if pts and math.hypot(x - pts[-1][0], y - pts[-1][1]) < 0.6:
                continue
            pts.append((x, y))
        if len(pts) > 1 and math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 0.6:
            pts.pop()
        if len(pts) < 3:
            continue
        if not all(0 <= x < 32767 and 0 <= y < 32767 for x, y in pts):
            continue
        if len(pts) > MAX_N:
            ring = simplify(pts + [pts[0]], 0.8)[:-1]
            pts = ring if 3 <= len(ring) <= MAX_N else None
            if not pts:
                continue
        area = signed_area(pts)
        if abs(area) < 6:
            continue
        if area > 0:
            pts.reverse()
        q = [(int(round(x * 2)), int(round(y * 2))) for x, y in pts]
        tris = triangulate(q)
        if tris is None:
            continue
        tags = el.get("tags", {})
        cat = category(tags, abs(area))
        h = height(tags, cat)
        blob += struct.pack("<BHB", len(q), min(65535, int(round(h * 10))), cat)
        for x, y in q:
            blob += struct.pack("<HH", x, y)
        for t in tris:
            blob += bytes(t)
        count += 1
    struct.pack_into("<I", blob, 4, count)
    return bytes(blob), count


def to_png(blob, path):
    w = 4096
    h = (len(blob) + w - 1) // w
    arr = np.zeros(w * h, dtype=np.uint8)
    arr[: len(blob)] = np.frombuffer(blob, dtype=np.uint8)
    Image.fromarray(arr.reshape(h, w)).save(path, optimize=True)


def tile_xy(lon, lat, z):
    n = 2 ** z
    la = math.radians(lat)
    return (lon + 180) / 360 * n, (1 - math.log(math.tan(la) + 1 / math.cos(la)) / math.pi) / 2 * n


def build_sat(bbox, path):
    lon0, lon1, lat0, lat1 = bbox
    z = SAT_ZOOM
    x0, y0 = tile_xy(lon0, lat1, z)
    x1, y1 = tile_xy(lon1, lat0, z)
    tx0, ty0, tx1, ty1 = int(x0), int(y0), int(x1), int(y1)
    mosaic = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
    todo = [(tx, ty) for ty in range(ty0, ty1 + 1) for tx in range(tx0, tx1 + 1)]
    total = len(todo)
    # сервер знімків іноді рве з'єднання: кілька проходів по тайлах, що не прийшли, з паузою між проходами
    for rnd in range(8):
        failed = []
        for k, (tx, ty) in enumerate(todo):
            url = ESRI.format(z=z, x=tx, y=ty)
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                    mosaic.paste(Image.open(io.BytesIO(r.read())).convert("RGB"), ((tx - tx0) * 256, (ty - ty0) * 256))
            except Exception:  # noqa: BLE001
                failed.append((tx, ty))
            time.sleep(0.05)
            if k and k % 100 == 0:
                print(f"  знімок, прохід {rnd + 1}: {k}/{len(todo)}", flush=True)
        print(f"  прохід {rnd + 1}: не прийшло {len(failed)} з {total}", flush=True)
        if not failed:
            break
        todo = failed
        time.sleep(10 * (rnd + 1))
    else:
        raise SystemExit(f"знімок неповний: бракує {len(todo)} тайлів")
    mp = np.asarray(mosaic)
    lon_m = math.cos(math.radians((lat0 + lat1) / 2))
    w = SAT_WIDTH
    h = int(round(w * (lat1 - lat0) / ((lon1 - lon0) * lon_m)))
    # кожен піксель результату: лінійна довгота й широта → дробові координати мозаїки веб-Меркатора (білінійно)
    lons = lon0 + (np.arange(w) + 0.5) / w * (lon1 - lon0)
    lats = lat1 - (np.arange(h) + 0.5) / h * (lat1 - lat0)
    n = 2 ** z
    px = ((lons + 180) / 360 * n - tx0) * 256 - 0.5
    la = np.radians(lats)
    py = ((1 - np.log(np.tan(la) + 1 / np.cos(la)) / math.pi) / 2 * n - ty0) * 256 - 0.5
    gx, gy = np.meshgrid(px, py)
    ix, iy = np.clip(np.floor(gx).astype(int), 0, mp.shape[1] - 2), np.clip(np.floor(gy).astype(int), 0, mp.shape[0] - 2)
    fx, fy = (gx - ix)[..., None], (gy - iy)[..., None]
    a, b = mp[iy, ix].astype(np.float32), mp[iy, ix + 1].astype(np.float32)
    c, d = mp[iy + 1, ix].astype(np.float32), mp[iy + 1, ix + 1].astype(np.float32)
    img = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(path, quality=86, optimize=True)
    return w, h


def main(argv):
    flags = {a for a in argv if a.startswith("--")}
    args = [a for a in argv if not a.startswith("--")]
    if len(args) != 6:
        raise SystemExit(__doc__)
    slug, name = args[0], args[1]
    bbox = [float(v) for v in args[2:]]
    lon0, lon1, lat0, lat1 = bbox
    lon_m = 111320 * math.cos(math.radians((lat0 + lat1) / 2))
    if (lon1 - lon0) * lon_m >= 32767 or (lat1 - lat0) * 111320 >= 32767:
        raise SystemExit("bbox більший за 32 км: пакет DNB2 тримає координати в u16 півметрах")
    cities_path = ASSETS / "cities3d.json"
    cities = json.loads(cities_path.read_text("utf8"))
    city = next((c for c in cities if c["slug"] == slug), None)
    if city is None:
        city = {"slug": slug}
        cities.append(city)
    city.update({"name": name, "bbox": bbox, "centre": [round((lon0 + lon1) / 2, 2), round((lat0 + lat1) / 2, 2)]})
    if "--no-bld" not in flags:
        print(f"{slug}: будівлі з Overpass…", flush=True)
        blob, count = build_pack(fetch_buildings(bbox), bbox)
        to_png(blob, ASSETS / f"{slug}_buildings.png")
        city["count"] = count
        city["bld"] = f"{slug}_buildings.png"
        print(f"{slug}: {count} будівель, {len(blob) // 1024} КБ", flush=True)
    if "--no-sat" not in flags:
        print(f"{slug}: знімок Esri…", flush=True)
        w, h = build_sat(bbox, ASSETS / f"{slug}_sat.jpg")
        city["sat"] = f"{slug}_sat.jpg"
        print(f"{slug}: знімок {w}×{h}", flush=True)
    cities_path.write_text(json.dumps(cities, ensure_ascii=False, indent=1) + "\n", "utf8")


if __name__ == "__main__":
    main(sys.argv[1:])
