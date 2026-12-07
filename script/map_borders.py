#!/usr/bin/env python3
"""Створює src/public/map-assets/oblast-borders.json — межі областей і державний кордон для 2D-карти дашборда.

Джерела: geoBoundaries UKR ADM1 (OpenStreetMap, ODbL) — файл geoBoundaries-UKR-ADM1_simplified.geojson,
який передають аргументом (у репозиторій він не входить), і src/public/map-assets/coast.json (контур країни).
Державний кордон — ламані: coast.json плюс зовнішні межі АР Крим і Севастополя без спільних відрізків.
Кільця спрощено алгоритмом Дугласа–Пекера з допуском 0,006° і округлено до 0,001°.
Назви областей беруться з oblasts.json: найближчий центр до центроїда полігона.
Запуск: python3 script/map_borders.py <шлях до geojson> (із кореня репозиторію).

Межі районів (raion-borders.json): python3 script/map_borders.py --raions <шлях до ukr_admin2.geojson>;
джерело — OCHA COD-AB Ukraine (ДНВП «Картографія», CC BY-IGO), https://data.humdata.org/dataset/cod-ab-ukr.
"""
import json
import math
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSETS = ROOT / "src" / "public" / "map-assets"
TARGET = ASSETS / "oblast-borders.json"
TOLERANCE = 0.006
SHARED = 0.04
CITY = {"UA-30": "м. Київ", "UA-40": "м. Севастополь"}


def rdp(points, eps):
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = points[a], points[b]
        dx, dy = x2 - x1, y2 - y1
        dmax, idx = 0.0, -1
        for i in range(a + 1, b):
            x, y = points[i]
            if dx == 0 and dy == 0:
                d = math.hypot(x - x1, y - y1)
            else:
                t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
                d = math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))
            if d > dmax:
                dmax, idx = d, i
        if dmax > eps and idx > 0:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return [p for p, k in zip(points, keep) if k]


def ring(points):
    pts = rdp([(float(p[0]), float(p[1])) for p in points], TOLERANCE)
    if len(pts) < 4:
        return None
    flat = []
    for lon, lat in pts:
        flat += [round(lon, 3), round(lat, 3)]
    return flat


def seg_dist(p, a, b):
    (x, y), (x1, y1), (x2, y2) = p, a, b
    dx, dy = x2 - x1, y2 - y1
    if dx == 0 and dy == 0:
        return math.hypot(x - x1, y - y1)
    t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
    return math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))


def outer_runs(points, others, eps=SHARED):
    """Частини кільця, що не йдуть уздовж чужих кілець: спрощені ламані у плоскому вигляді [lon, lat, ...]."""
    boxes = [(min(p[0] for p in o) - eps, max(p[0] for p in o) + eps, min(p[1] for p in o) - eps, max(p[1] for p in o) + eps, o) for o in others]

    def shared(p):
        for x0, x1, y0, y1, o in boxes:
            if x0 <= p[0] <= x1 and y0 <= p[1] <= y1 and any(seg_dist(p, o[i], o[i + 1]) < eps for i in range(len(o) - 1)):
                return True
        return False

    flags = [shared(p) for p in points]
    if not any(flags):
        flat = ring(points)
        return [flat] if flat else []
    start = flags.index(True)
    order = points[start:] + points[1:start + 1] if points[0] == points[-1] else points[start:] + points[:start]
    marks = flags[start:] + flags[1:start + 1] if points[0] == points[-1] else flags[start:] + flags[:start]
    runs, run = [], []
    for p, f in zip(order, marks):
        if f:
            if len(run) > 1:
                runs.append(run)
            run = []
        else:
            run.append(p)
    if len(run) > 1:
        runs.append(run)
    out = []
    for run in runs:
        pts = rdp(run, TOLERANCE)
        if len(pts) >= 2:
            out.append([v for lon, lat in pts for v in (round(lon, 3), round(lat, 3))])
    return out


RAIONS = ASSETS / "raion-borders.json"
RAION_OBLAST = {"Автономна Республіка Крим": "АР Крим", "Київ": "м. Київ", "Севастополь": "м. Севастополь"}


def raions(path):
    """Межі районів (2020 року, 139 одиниць разом із Києвом і Севастополем) з файла ukr_admin2.geojson набору OCHA COD-AB."""
    source = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    out = []
    for feature in source["features"]:
        props, geom = feature["properties"], feature["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        polys = sorted(polys, key=lambda poly: -len(poly[0]))
        rings = [r for r in (ring(poly[0]) for poly in polys if poly is polys[0] or len(poly[0]) > 400) if r]
        oblast = props["adm1_name1"]
        out.append({"name": props["adm2_name1"], "oblast": RAION_OBLAST.get(oblast, oblast), "rings": rings})
    assert len(out) == 139 and all(item["rings"] for item in out), len(out)
    data = {
        "source": "OCHA COD-AB Ukraine (ДНВП «Картографія»), CC BY-IGO, https://data.humdata.org/dataset/cod-ab-ukr",
        "raions": out,
    }
    RAIONS.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(RAIONS.name, RAIONS.stat().st_size, "байт,", sum(len(r) // 2 for o in out for r in o["rings"]), "точок")


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--raions":
        raions(sys.argv[2])
        return
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
    centers = json.loads((ASSETS / "oblasts.json").read_text(encoding="utf-8"))
    oblasts = []
    for feature in source["features"]:
        geom = feature["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        rings = [r for r in (ring(poly[0]) for poly in polys) if r]
        iso = feature["properties"].get("shapeISO", "")
        if iso in CITY:
            name = CITY[iso]
        else:
            outer = max(polys, key=lambda poly: len(poly[0]))[0]
            cx = sum(p[0] for p in outer) / len(outer)
            cy = sum(p[1] for p in outer) / len(outer)
            name = min(centers, key=lambda c: math.hypot(c[1] - cx, c[2] - cy))[0]
        oblasts.append({"name": name, "rings": rings})
    names = [o["name"] for o in oblasts]
    assert len(set(names)) == len(names) == 27, names
    # Державний кордон: контур із coast.json (без Криму) плюс зовнішні межі АР Крим і Севастополя.
    # Відрізки, що йдуть уздовж внутрішньої межі (перешийок, Севастополь — Крим), відкидаються, тож кордон — ламані, не кільця.
    raw = {}
    for feature in source["features"]:
        geom = feature["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        raw[feature["properties"].get("shapeISO", "")] = [[(float(p[0]), float(p[1])) for p in poly[0]] for poly in polys]
    crimea, sevastopol, kherson = raw["UA-43"], raw["UA-40"], raw["UA-65"]
    coast = [[(float(p[0]), float(p[1])) for p in points] for points in json.loads((ASSETS / "coast.json").read_text(encoding="utf-8"))]
    country = []
    for points, others in [(r, crimea) for r in coast] + [(r, kherson + sevastopol) for r in crimea] + [(r, crimea) for r in sevastopol]:
        country += outer_runs(points, others)
    data = {
        "source": "geoBoundaries UKR ADM1 і coast.json, © OpenStreetMap contributors, ODbL",
        "country": country,
        "oblasts": oblasts,
    }
    TARGET.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(TARGET.name, TARGET.stat().st_size, "байт,", sum(len(r) // 2 for o in oblasts for r in o["rings"]), "точок областей,", sum(len(r) // 2 for r in country), "точок кордону")


if __name__ == "__main__":
    main()
