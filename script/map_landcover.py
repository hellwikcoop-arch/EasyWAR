#!/usr/bin/env python3
"""Маски земного покриву (вода й ліси) для 3D-карти з OpenStreetMap (shapefile Geofabrik «ukraine-latest-free»).

Для кожної плитки знімків карти (sat.jpg усієї країни, регіональні r*/q* з regions.json та regions12_east.json,
міські з cities3d.json) растеризує у PNG тієї ж сітки пікселів, що й знімок плитки:
  канал R — вода: полігони gis_osm_water_a (water, reservoir, river, riverbank, dock) і лінії водотоків
            gis_osm_waterways (river, canal, stream) із шириною за класом;
  канал G — ліси: полігони gis_osm_landuse_a з fclass = forest (вода з лісу вирізається);
  канал B — нуль.
255 — є, 0 — немає, м'який край після зменшення вдвічі (п'ять рівнів). `map-app.js` читає маску тією ж UV-координатою, що й знімок
(vUvImg), і малює по ній воду (брижі, відблиск сонця, відбиття неба) та ліс (текстура крон), а в кресленнях — заливку.

Вхід: тека з gis_osm_water_a_free_1.{shp,dbf}, gis_osm_waterways_free_1.{shp,dbf}, gis_osm_landuse_a_free_1.{shp,dbf}
з архіву https://download.geofabrik.de/europe/ukraine/ukraine-latest-free.shp.zip (© OpenStreetMap contributors, ODbL).
`--fetch` сам дістає з архіву лише ці шість файлів запитами HTTP Range (≈ третина від 1 ГБ архіву), без повного
завантаження. Тека за замовчуванням — $EASYWAR_OSM_SHP або <тимчасова тека>/easywar-osm-shp; `--shp ТЕКА` задає іншу.
Shapefile читається без сторонніх бібліотек (лише polygon/polyline), растеризує Pillow.

Запуск: python3 script/map_landcover.py [--fetch] [--shp ТЕКА] [--fields] [--only base|regions|fine|cities] [slug ...]
Результат: src/public/map-assets/cover.png, <slug>_cover.png і поле "cover" у відповідних JSON.

--fields замість маски покриву пише маску ріллі fields.png / <slug>_fields.png (поле "fields"), одноканальну:
  0 — не рілля; 128…255 — рілля (landuse = farmland), а саме значення кодує напрямок рядів цього поля
  (128 + кут × 127 / 180°, кут — уздовж найдовшої сторони зовнішнього контуру в метрах). Пікселі не
  усереднюються (найближчий сусід), щоб коди сусідніх полів не змішувалися; м'який край дає шейдер.
"""
import io
import json
import math
import os
import struct
import sys
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "src" / "public" / "map-assets"
SHP = Path(os.environ.get("EASYWAR_OSM_SHP") or Path(tempfile.gettempdir()) / "easywar-osm-shp")
ARCHIVE = "https://download.geofabrik.de/europe/ukraine/ukraine-latest-free.shp.zip"
LAYERS = ("gis_osm_water_a_free_1", "gis_osm_waterways_free_1", "gis_osm_landuse_a_free_1")
META = {"lon0": 21.9, "lon1": 40.5, "lat0": 44.05, "lat1": 52.5}
POLY_CLASSES = {"water", "reservoir", "river", "riverbank", "dock"}
FOREST_CLASSES = {"forest"}
FIELD_CLASSES = {"farmland"}
LINE_WIDTH_M = {"river": 60.0, "canal": 28.0, "stream": 9.0}   # ширина лінійних водотоків у метрах


# ---------- вибіркове завантаження з архіву ----------
class HttpRangeFile(io.RawIOBase):
    """Файл лише для читання поверх HTTP Range: zipfile бере каталог із кінця архіву й потрібні члени, решту не качаємо."""

    def __init__(self, url, chunk=8 << 20):
        self.url, self.chunk, self.pos = url, chunk, 0
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "EasyWAR map landcover (one-off export)"})
        with urllib.request.urlopen(req, timeout=60) as r:
            self.size = int(r.headers["Content-Length"])
            self.url = r.geturl()   # «latest» переспрямовує на датований архів: далі ходимо одразу туди
            if r.headers.get("Accept-Ranges", "").lower() != "bytes":
                raise SystemExit("сервер не підтримує Range: завантажте архів повністю й розпакуйте шість файлів у теку --shp")
        self.buf, self.buf_at = b"", 0

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos

    def read(self, n=-1):
        if n < 0:
            n = self.size - self.pos
        n = min(n, self.size - self.pos)
        if n <= 0:
            return b""
        if not (self.buf_at <= self.pos and self.pos + n <= self.buf_at + len(self.buf)):
            want = max(n, self.chunk)
            end = min(self.size, self.pos + want) - 1
            req = urllib.request.Request(self.url, headers={"Range": f"bytes={self.pos}-{end}", "User-Agent": "EasyWAR map landcover (one-off export)"})
            for attempt in range(12):
                try:
                    with urllib.request.urlopen(req, timeout=300) as r:
                        self.buf = r.read()
                    break
                except Exception as e:  # noqa: BLE001 — мережеві збої: повторюємо той самий діапазон із паузою
                    if attempt == 11:
                        raise
                    print(f"  повтор діапазону {self.pos}: {e}", flush=True)
                    time.sleep(3 * (attempt + 1))
            self.buf_at = self.pos
        o = self.pos - self.buf_at
        self.pos += n
        return self.buf[o : o + n]


def fetch_layers():
    SHP.mkdir(parents=True, exist_ok=True)
    f = HttpRangeFile(ARCHIVE)
    print(f"архів {f.size / 1e6:.0f} МБ, беремо лише потрібні шари", flush=True)
    with zipfile.ZipFile(f) as z:
        for layer in LAYERS:
            for ext in (".shp", ".dbf"):
                name = layer + ext
                info = z.getinfo(name)
                out = SHP / name
                if out.exists() and out.stat().st_size == info.file_size:
                    print(f"  {name}: уже є", flush=True)
                    continue
                print(f"  {name}: {info.compress_size / 1e6:.0f} МБ стиснуто → {info.file_size / 1e6:.0f} МБ", flush=True)
                tmp = out.with_suffix(out.suffix + ".part")
                with z.open(info) as src, open(tmp, "wb") as dst:
                    while True:
                        block = src.read(4 << 20)
                        if not block:
                            break
                        dst.write(block)
                tmp.replace(out)


# ---------- shapefile без бібліотек ----------
def read_dbf_field(path, field):
    """Повертає список значень одного поля .dbf (рядки, обрізані), у порядку записів."""
    with open(path, "rb") as f:
        head = f.read(32)
        n_rec, head_len, rec_len = struct.unpack("<IHH", head[4:12])
        fields = []
        pos = 32
        while True:
            desc = f.read(32)
            if desc[0] == 0x0D or len(desc) < 32:
                break
            name = desc[:11].split(b"\0")[0].decode("latin1")
            flen = desc[16]
            fields.append((name, flen))
            pos += 32
        f.seek(head_len)
        off = 1
        want = None
        for name, flen in fields:
            if name == field:
                want = (off, flen)
                break
            off += flen
        if want is None:
            raise SystemExit(f"{path.name}: немає поля {field}")
        data = f.read(n_rec * rec_len)
    o, l = want
    return [data[i * rec_len + o : i * rec_len + o + l].decode("utf8", "replace").strip() for i in range(n_rec)]


def read_shp(path):
    """Ітерує (bbox, [частини як масиви Nx2 lon/lat]) для polygon (5) і polyline (3)."""
    with open(path, "rb") as f:
        buf = f.read()
    pos = 100
    n = len(buf)
    while pos + 8 <= n:
        length = struct.unpack(">i", buf[pos + 4 : pos + 8])[0] * 2
        rec = buf[pos + 8 : pos + 8 + length]
        pos += 8 + length
        shape = struct.unpack("<i", rec[:4])[0]
        if shape not in (3, 5, 13, 15):
            yield None
            continue
        bbox = struct.unpack("<4d", rec[4:36])
        n_parts, n_pts = struct.unpack("<2i", rec[36:44])
        parts = struct.unpack("<%di" % n_parts, rec[44 : 44 + 4 * n_parts])
        p0 = 44 + 4 * n_parts
        pts = np.frombuffer(rec, dtype="<f8", count=n_pts * 2, offset=p0).reshape(n_pts, 2)
        bounds = list(parts) + [n_pts]
        yield bbox, [pts[bounds[i] : bounds[i + 1]] for i in range(n_parts)]


def load_layers():
    polys, lines, forests = [], [], []
    cls = read_dbf_field(SHP / "gis_osm_water_a_free_1.dbf", "fclass")
    for i, rec in enumerate(read_shp(SHP / "gis_osm_water_a_free_1.shp")):
        if rec and cls[i] in POLY_CLASSES:
            polys.append(rec)
    cls = read_dbf_field(SHP / "gis_osm_waterways_free_1.dbf", "fclass")
    for i, rec in enumerate(read_shp(SHP / "gis_osm_waterways_free_1.shp")):
        if rec and cls[i] in LINE_WIDTH_M:
            lines.append((LINE_WIDTH_M[cls[i]], rec))
    cls = read_dbf_field(SHP / "gis_osm_landuse_a_free_1.dbf", "fclass")
    for i, rec in enumerate(read_shp(SHP / "gis_osm_landuse_a_free_1.shp")):
        if rec and cls[i] in FOREST_CLASSES:
            forests.append(rec)
    print(f"полігонів води: {len(polys)}, водотоків: {len(lines)}, лісів: {len(forests)}", flush=True)
    return polys, lines, forests


def ring_is_hole(pts):
    """У shapefile зовнішні кільця йдуть за годинниковою стрілкою, дірки — проти (додатна площа в lon/lat)."""
    x, y = pts[:, 0], pts[:, 1]
    return float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) > 0


# ---------- растеризація ----------
def rasterize(bbox, size, polys, lines, forests, out_path):
    lon0, lon1, lat0, lat1 = bbox
    W, H = size
    S = 2   # малюємо вдвічі більше й зменшуємо: м'який край берега
    img = Image.new("L", (W * S, H * S), 0)
    draw = ImageDraw.Draw(img)
    sx = W * S / (lon1 - lon0)
    sy = H * S / (lat1 - lat0)
    m_per_px = (lon1 - lon0) * 111320 * math.cos(math.radians((lat0 + lat1) / 2)) / (W * S)

    def inside(b):
        return not (b[2] < lon0 or b[0] > lon1 or b[3] < lat0 or b[1] > lat1)

    def to_px(pts):
        return list(zip(((pts[:, 0] - lon0) * sx).tolist(), ((lat1 - pts[:, 1]) * sy).tolist()))

    def fill_polys(dr, recs):
        # кожен запис окремо: спершу його зовнішні кільця, потім його ж дірки, щоб галявина одного масиву не вирізала інший полігон усередині неї
        count = 0
        for b, parts in recs:
            if not inside(b):
                continue
            count += 1
            rings = [r for r in parts if len(r) >= 3]
            for ring in rings:
                if not ring_is_hole(ring):
                    dr.polygon(to_px(ring), fill=255)
            for ring in rings:
                if ring_is_hole(ring):
                    dr.polygon(to_px(ring), fill=0)
        return count

    n_poly = fill_polys(draw, polys)
    n_line = 0
    for width_m, (b, parts) in lines:
        if not inside(b):
            continue
        w = width_m / m_per_px
        if w < 0.3:   # тонші за третину пікселя маски не малюємо; решта отримує щонайменше піксель, тож великі річки видно і на огляді країни
            continue
        n_line += 1
        for part in parts:
            if len(part) >= 2:
                draw.line(to_px(part), fill=255, width=max(1, int(round(w))), joint="curve")
    forest = Image.new("L", (W * S, H * S), 0)
    n_forest = fill_polys(ImageDraw.Draw(forest), forests)
    forest = Image.fromarray(np.where(np.asarray(img) > 0, 0, np.asarray(forest)).astype(np.uint8))   # вода вирізає ліс
    # усереднення 2 × 2 дає рівно п'ять рівнів (0, 64, 128, 191, 255): край м'який, а PNG утричі менший, ніж після Ланцоша
    water_s = img.resize((W, H), Image.BOX)
    forest_s = forest.resize((W, H), Image.BOX)
    Image.merge("RGB", (water_s, forest_s, Image.new("L", (W, H), 0))).save(out_path, optimize=True)
    return n_poly, n_line, n_forest


def load_fields():
    fields = []
    cls = read_dbf_field(SHP / "gis_osm_landuse_a_free_1.dbf", "fclass")
    for i, rec in enumerate(read_shp(SHP / "gis_osm_landuse_a_free_1.shp")):
        if rec and cls[i] in FIELD_CLASSES:
            fields.append(rec)
    print(f"полів: {len(fields)}", flush=True)
    return fields


def row_angle(ring):
    """Напрямок рядів поля: уздовж найдовшої сторони контуру, у метрах (довгота стиснута на cos широти); 0…180°."""
    lat = float(ring[:, 1].mean())
    kx = math.cos(math.radians(lat))
    best, ang = -1.0, 0.0
    for a, b in zip(ring[:-1], ring[1:]):
        dx, dy = (b[0] - a[0]) * kx, b[1] - a[1]
        d = dx * dx + dy * dy
        if d > best:
            best, ang = d, math.degrees(math.atan2(dy, dx)) % 180.0
    return ang


def rasterize_fields(bbox, size, fields, out_path):
    lon0, lon1, lat0, lat1 = bbox
    W, H = size
    img = Image.new("L", (W, H), 0)
    draw = ImageDraw.Draw(img)
    sx, sy = W / (lon1 - lon0), H / (lat1 - lat0)
    n = 0
    for b, parts in fields:
        if b[2] < lon0 or b[0] > lon1 or b[3] < lat0 or b[1] > lat1:
            continue
        rings = [r for r in parts if len(r) >= 3]
        outer = [r for r in rings if not ring_is_hole(r)]
        if not outer:
            continue
        code = 128 + int(round(row_angle(max(outer, key=len)) / 180.0 * 127)) % 128
        to_px = lambda pts: list(zip(((pts[:, 0] - lon0) * sx).tolist(), ((lat1 - pts[:, 1]) * sy).tolist()))
        for r in outer:
            draw.polygon(to_px(r), fill=code)
        for r in rings:
            if ring_is_hole(r):
                draw.polygon(to_px(r), fill=0)
        n += 1
    img.save(out_path, optimize=True)
    return n


def targets(only, slugs, suffix="cover"):
    out = []
    if only in (None, "base"):
        out.append(("base", None, f"{suffix}.png", (META["lon0"], META["lon1"], META["lat0"], META["lat1"]), ASSETS / "sat.jpg"))
    for kind, fname in (("regions", "regions.json"), ("fine", "regions12_east.json"), ("cities", "cities3d.json")):
        if only not in (None, kind):
            continue
        for e in json.loads((ASSETS / fname).read_text("utf8")):
            if slugs and e["slug"] not in slugs:
                continue
            if not e.get("sat"):
                continue
            out.append((kind, fname, f"{e['slug']}_{suffix}.png", tuple(e["bbox"]), ASSETS / e["sat"]))
    return out


def main(argv):
    only = None
    if "--only" in argv:
        i = argv.index("--only")
        only = argv[i + 1]
        argv = argv[:i] + argv[i + 2 :]
    if "--shp" in argv:
        i = argv.index("--shp")
        global SHP
        SHP = Path(argv[i + 1])
        argv = argv[:i] + argv[i + 2 :]
    if "--fetch" in argv:
        argv = [a for a in argv if a != "--fetch"]
        fetch_layers()
    fields_mode = "--fields" in argv
    argv = [a for a in argv if a != "--fields"]
    slugs = set(argv)
    if fields_mode:
        fields = load_fields()
        registered = {}
        for kind, fname, out_name, bbox, sat in targets(only, slugs, "fields"):
            with Image.open(sat) as im:
                cap = 4096 if kind == "base" else 2048   # один канал: 4 МБ на плитку 2048² разом із mip-рівнями
                k = min(1.0, cap / max(im.size))
                size = (round(im.width * k), round(im.height * k))
            n = rasterize_fields(bbox, size, fields, ASSETS / out_name)
            print(f"{out_name}: {size[0]}×{size[1]}, полів {n}", flush=True)
            if fname:
                registered.setdefault(fname, {})[out_name.replace("_fields.png", "")] = out_name
        register(registered, "fields")
        return
    polys, lines, forests = load_layers()
    registered = {}
    for kind, fname, out_name, bbox, sat in targets(only, slugs):
        with Image.open(sat) as im:
            cap = 4096 if kind == "base" else 2048   # маска плитки не більша за 2048 px: два канали (RG), ≈ 11 МБ у відеопам'яті разом із mip-рівнями
            k = min(1.0, cap / max(im.size))
            size = (round(im.width * k), round(im.height * k))
        n_poly, n_line, n_forest = rasterize(bbox, size, polys, lines, forests, ASSETS / out_name)
        print(f"{out_name}: {size[0]}×{size[1]}, води {n_poly}, водотоків {n_line}, лісів {n_forest}", flush=True)
        if fname:
            registered.setdefault(fname, {})[out_name.replace("_cover.png", "")] = out_name
    register(registered, "cover")


def register(registered, key):
    for fname, by_slug in registered.items():
        path = ASSETS / fname
        entries = json.loads(path.read_text("utf8"))
        for e in entries:
            if e["slug"] in by_slug:
                e[key] = by_slug[e["slug"]]
        path.write_text(json.dumps(entries, ensure_ascii=False, indent=1) + "\n", "utf8")


if __name__ == "__main__":
    main(sys.argv[1:])
