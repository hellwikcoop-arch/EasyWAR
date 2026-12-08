#!/usr/bin/env python3
"""Фото для смуг вигляду «Колонки» стартового екрана: предмет віддалено до розміру парашутиста УДШВ.

Вхід — фото власника src/brand-art/columns/<id>.webp (1586×992). Їх скрипт не змінює: розгорнутий вигляд
(сцена) показує саме їх. Вихід — похідні src/brand-art/columns/<id>-column.webp того самого розміру лише
для смуг; launcher-columns.js бере їх через COLUMN_PHOTO_SRC. У похідному кадрі предмет зменшено навколо
точки, де він стоїть на землі (вона лишається на місці, тож лінія землі в смузі не зсувається), а небо
вгорі, земля внизу й боки добудовано: розмитий край того самого кадру, у якому розмиття росте з відстанню
(смуг від повтору краю не видно), плюс дрібна фактура — хмари й зерно — з неба й землі того самого фото.
Біля краю зменшеного кадру фото плавно переходить у добудову, тож шва немає. Небо вгорі трохи темнішає.
У ПВК фактуру неба беруть обабіч вежі (смугу з вежею заповнено дзеркально небом зліва й справа), щоб
над меншою вежею не проступали велика вежа, антени чи вогні.

Еталон розміру — парашутист у смузі УДШВ: від верху купола (y≈398) до ніг (y≈796), тобто ≈400 px висоти
кадру, купол ≈350 px завширшки. Масштаб у таблиці PHOTOS підібрано так, щоб видима висота предмета
відрізнялася від еталона не більш як на 10% (у коментарі — висота до й після), а основний корпус
(вежа, кіль до кіля, фюзеляж, колеса) був не ширший за купол.

Перезапуск з кореня репозиторію (потрібні лише Pillow і numpy):
    python3 -I script/column_photos.py                      # усі варіанти з таблиці PHOTOS
    python3 -I script/column_photos.py pvk air              # лише названі
    python3 -I script/column_photos.py --preview <тека>     # ще й JPEG для перегляду в <теці>
Після нових фото власника: переміряти предмет (верх, опора), поправити рядок таблиці й перезапустити.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
COLUMNS = ROOT / 'src' / 'brand-art' / 'columns'

# id: scale — у скільки разів зменшити предмет;
#     anchor — (x, y) точки на землі під предметом, яка лишається на місці;
#     sky — до якого рядка джерела небо чисте (звідти береться фактура неба, вище предмета);
#     clear — (x0, x1, y1): смуга з предметом над рядком y1, яку для фактури заповнено небом обабіч;
#     dark — на скільки темнішає добудоване небо до верхнього краю.
PHOTOS = {
    'pvk': dict(scale=0.52, anchor=(790, 826), sky=480, clear=(585, 1005, 490), dark=0.22),  # вежа з антенами 801 → 417
    'air': dict(scale=0.84, anchor=(795, 885), sky=420, dark=0.12),                          # кілі 437 → 367
    'army': dict(scale=0.84, anchor=(790, 810), sky=280, dark=0.12),                         # втулка гвинта 435 → 365
    'artillery': dict(scale=0.68, anchor=(793, 893), sky=320, dark=0.18),                    # дуло 557 → 379
    'rocket': dict(scale=0.75, anchor=(800, 888), sky=360, dark=0.15),                       # пакет 508 → 381
}

FEATHER = dict(top=70, bottom=36, side=60)  # ширина переходу фото → добудова всередині зменшеного кадру, px
TEXTURE_SIGMA = 18                           # фактура = джерело мінус його розмиття з цією сигмою


def _box(a, r, axis):
    """Ковзне середнє ширини 2r+1 уздовж осі; краї продовжено крайнім значенням."""
    if r < 1:
        return a
    a = np.moveaxis(a, axis, 0)
    n = a.shape[0]
    p = np.concatenate([np.repeat(a[:1], r + 1, 0), a, np.repeat(a[-1:], r, 0)], 0)
    c = np.cumsum(p, 0, dtype=np.float64)
    out = ((c[2 * r + 1:2 * r + 1 + n] - c[:n]) / (2 * r + 1)).astype(np.float32)
    return np.moveaxis(out, 0, axis)


def gauss(a, sigma):
    """Гаусове розмиття (три проходи ковзного середнього), без округлення до 8 біт: темне небо без сходинок."""
    if sigma < 0.5:
        return a
    r = max(1, round((np.sqrt(4 * sigma * sigma + 1) - 1) / 2))
    for axis in (0, 1):
        for _ in range(3):
            a = _box(a, r, axis)
    return a


def luma(img):
    """Яскравість (Rec. 601) як масив H×W×1."""
    return img[..., :1] * 0.299 + img[..., 1:2] * 0.587 + img[..., 2:3] * 0.114


def smoothstep(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def clear_span(img, x0, x1, y1):
    """Смуга x0..x1 над рядком y1 — дзеркальне небо зліва й справа, що плавно змінюють одне одне."""
    out = img.copy()
    xs = np.arange(x0, x1)
    w = smoothstep((xs - x0) / (x1 - x0))[None, :, None]
    left = img[:y1, np.clip(2 * x0 - xs, 0, img.shape[1] - 1)]
    right = img[:y1, np.clip(2 * x1 - xs, 0, img.shape[1] - 1)]
    out[:y1, x0:x1] = left * (1 - w) + right * w
    return out


def build(src, scale, anchor, sky, clear=None, dark=0.15):
    full = np.asarray(src.convert('RGB'), np.float32)
    H, W, _ = full.shape
    ax, ay = anchor
    sw, sh = round(W * scale), round(H * scale)
    left, top = round(ax * (1 - scale)), round(ay * (1 - scale))
    right, bottom = left + sw, top + sh
    assert 0 < left and right < W and 0 < top and bottom < H, 'зменшений кадр має лежати всередині полотна'
    small = np.asarray(src.convert('RGB').resize((sw, sh), Image.LANCZOS), np.float32)

    # Полотно: зменшений кадр, продовжений власними краями. Крайній ряд для повтору — середнє 16 рядів біля
    # краю, ще й розмите вздовж нього: інакше дрібні деталі краю тягнуться смугами.
    edge = small.copy()
    edge[0] = gauss(small[:16].mean(0)[None], 16)[0]
    edge[-1] = gauss(small[-16:].mean(0)[None], 16)[0]
    edge[:, 0] = gauss(small[:, :16].mean(1)[:, None], 16)[:, 0]
    edge[:, -1] = gauss(small[:, -16:].mean(1)[:, None], 16)[:, 0]
    canvas = np.pad(edge, ((top, H - bottom), (left, W - right), (0, 0)), mode='edge')
    canvas[top:bottom, left:right] = small

    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    # α = 1 у глибині зменшеного кадру, 0 за його краєм; між ними — плавний перехід шириною FEATHER
    inside = np.minimum.reduce([
        (yy - top) / FEATHER['top'], (bottom - 1 - yy) / FEATHER['bottom'],
        (xx - left) / FEATHER['side'], (right - 1 - xx) / FEATHER['side'],
    ])
    alpha = smoothstep(inside)[..., None]
    # розмиття росте від 0 (глибина кадру) до 6 на краю й далі з відстанню за краєм
    out_d = np.maximum(np.maximum(top - yy, yy - (bottom - 1)), np.maximum(left - xx, xx - (right - 1)))
    sigma = np.where(out_d > 0, 6 + out_d * 0.9, 6 * (1 - alpha[..., 0]))
    levels = [0, 6, 24, 60, 140, 280]
    sigma = np.clip(sigma, 0, levels[-1])
    stack = [canvas if s == 0 else gauss(canvas, s) for s in levels]
    base = stack[0].copy()
    for (s0, a0), (s1, a1) in zip(zip(levels, stack), zip(levels[1:], stack[1:])):
        t = ((sigma - s0) / (s1 - s0))[..., None]
        sel = (sigma >= s0) & (sigma < s1)
        base[sel] = (a0 * (1 - t) + a1 * t)[sel]
    base[sigma >= levels[-1]] = stack[-1][sigma >= levels[-1]]

    # Фактура з того самого фото: небо (над предметом; у ПВК — без вежі) і земля в повному масштабі.
    # Лише яскравість: колір дає розмитий край, тож відтінок добудови не стрибає (без зелених смуг на заході).
    source = clear_span(full, *clear) if clear else full
    texture = luma(source) - gauss(luma(source), TEXTURE_SIGMA)
    tex_rows = np.arange(H, dtype=np.float32)
    k = min(1.0, sky / (top + FEATHER['top']))
    sky_rows = tex_rows < top + FEATHER['top']
    tex_rows[sky_rows] *= k  # небо стиснуто по висоті, щоб не зачепити предмет
    tex = texture[np.round(tex_rows).astype(int)]

    # Сила фактури — як у самого зменшеного фото біля відповідного краю (у центральній смузі кадру).
    detail = luma(canvas) - gauss(luma(canvas), TEXTURE_SIGMA)
    cx0, cx1 = max(left, ax - 420), min(right, ax + 420)

    def amp(img_band, tex_band):
        return float(np.clip(img_band.std() / max(tex_band.std(), 1e-3), 0.25, 1.1))

    a_top = amp(detail[top:top + 50, cx0:cx1], texture[:int(sky), cx0:cx1])
    a_bot = amp(detail[bottom - 40:bottom, cx0:cx1], texture[bottom - 40:H, cx0:cx1])
    a_side = amp(np.concatenate([detail[top:bottom, left:left + 40], detail[top:bottom, right - 40:right]], 1),
                 np.concatenate([texture[top:bottom, :max(left, 40)], texture[top:bottom, min(right, W - 40):]], 1))
    amp_map = np.full((H, W), a_side, np.float32)
    amp_map[yy < top + FEATHER['top']] = a_top
    amp_map[yy >= bottom - FEATHER['bottom']] = a_bot
    amp_map = gauss(amp_map[..., None], 40)

    # фактура яскравості лягає пропорційно кольору основи: темно-синє небо лишається темно-синім
    tint = (base + 4) / (luma(base) + 4)
    fill = base + (tex * amp_map)[..., :1] * tint
    # добудоване небо темнішає догори
    fade = smoothstep((top - yy) / max(top, 1))[..., None]
    fill = fill * (1 - dark * fade)
    out = canvas * alpha + fill * (1 - alpha)
    return Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8)), (left, top, sw, sh), (a_top, a_bot, a_side)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('ids', nargs='*', help='які варіанти зробити (за замовчуванням усі з PHOTOS)')
    ap.add_argument('--preview', help='тека для JPEG-копій (перегляд)')
    args = ap.parse_args()
    for pid in args.ids or PHOTOS:
        params = PHOTOS[pid]
        src = Image.open(COLUMNS / f'{pid}.webp')
        img, box, amps = build(src, **params)
        dst = COLUMNS / f'{pid}-column.webp'
        img.save(dst, 'WEBP', quality=80, method=6)
        if args.preview:
            img.save(Path(args.preview) / f'{pid}-column.jpg', quality=88)
        print(f'{pid}: масштаб {params["scale"]}, кадр {box}, фактура {tuple(round(a, 2) for a in amps)}, '
              f'{dst.relative_to(ROOT)} {dst.stat().st_size // 1024} КБ')


if __name__ == '__main__':
    main()
