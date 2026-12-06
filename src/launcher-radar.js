// «Фосфорний» радар стартового екрана: промінь проявляє рельєф з післясвіченням,
// а картка модуля спалахує, коли промінь проходить її напрямок.
// Усе малюється локально на <canvas>; без руху (кнопка «Анімація» або «зменшити рух»)
// показується статичний тьмяний рельєф і жодних спалахів.

import {
  azimuthDeg, beamAngle, contourSegments, heightField, pingLevel, sinceBeam,
} from './launcher-radar-core.js';

const LEVELS = [0.34, 0.42, 0.5, 0.58, 0.66];
const INNER = 0.3;   // під емблемою рельєф не малюємо
const OUTER = 0.94;
const WEDGE_DEG = 7; // ширина «пера» променя, що домальовує рельєф
const FADE_PER_MS = 0.0011;
// Гасимо кроками не менше 0.1: дрібніші кроки 8-бітний альфа-канал округлює до нуля, і слід ніколи не зникає.
const FADE_STEP = 0.1;

export function createRadarScope(radar, sweep) {
  const canvas = document.createElement('canvas');
  canvas.className = 'ring ring-phosphor';
  canvas.setAttribute('aria-hidden', 'true');
  radar.insertBefore(canvas, radar.querySelector('.ring-inner'));
  const ctx = canvas.getContext('2d');
  let size = 0;
  let ratio = 1;
  let terrain = null;
  let lastTime = 0;
  let wasMoving = null;
  let geometryAt = -Infinity;
  let targets = [];
  let fadeAcc = 0;

  function buildTerrain(px) {
    const layer = document.createElement('canvas');
    layer.width = px;
    layer.height = px;
    const g = layer.getContext('2d');
    if (!g) return null;
    const cols = 64;
    const step = px / (cols - 1);
    const field = heightField(cols, cols, 35);
    const r = px / 2;
    g.save();
    g.beginPath();
    g.arc(r, r, r * OUTER, 0, Math.PI * 2);
    g.arc(r, r, r * INNER, 0, Math.PI * 2, true);
    g.clip('evenodd');
    g.lineWidth = Math.max(1, ratio);
    LEVELS.forEach((level, i) => {
      g.strokeStyle = i === 2 ? 'rgba(251,191,36,.85)' : 'rgba(94,234,212,.7)';
      g.beginPath();
      for (const [x1, y1, x2, y2] of contourSegments(field, cols, cols, [level])) {
        g.moveTo(x1 * step, y1 * step);
        g.lineTo(x2 * step, y2 * step);
      }
      g.stroke();
    });
    g.strokeStyle = 'rgba(56,189,248,.35)';
    for (const f of [0.5, 0.72]) {
      g.beginPath();
      g.arc(r, r, r * f, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
    return layer;
  }

  function fit() {
    // offsetWidth не враховує CSS-трансформації (анімація появи радара), тож полотно не перебудовується щокадру.
    const width = radar.offsetWidth;
    const nextRatio = Math.min(2, window.devicePixelRatio || 1);
    const next = Math.round(width * nextRatio);
    if (!ctx || next < 40) return false;
    if (next !== size || nextRatio !== ratio) {
      size = next;
      ratio = nextRatio;
      canvas.width = size;
      canvas.height = size;
      terrain = buildTerrain(size);
      wasMoving = null;
    }
    return Boolean(terrain);
  }

  /** Напрямки карток від центру радара; оновлюємо не частіше ніж раз на 400 мс. */
  function measure(cards, force) {
    const now = performance.now();
    if (!force && now - geometryAt < 400 && targets.length === cards.length) return;
    geometryAt = now;
    const box = radar.getBoundingClientRect();
    const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    targets = cards.map(({ button, accent, strength = 1, hollow = false }) => {
      const rect = button.getBoundingClientRect();
      const visible = rect.width > 0 && rect.height > 0;
      return {
        button,
        accent,
        strength,
        hollow,
        visible,
        az: azimuthDeg(center, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }),
        level: -1,
      };
    });
  }

  function setPing(target, level) {
    const rounded = Math.round(level * 50) / 50;
    if (rounded === target.level) return;
    target.level = rounded;
    if (rounded > 0) target.button.style.setProperty('--ping', String(rounded));
    else target.button.style.removeProperty('--ping');
  }

  function drawBlips(beam, moving) {
    const r = size / 2;
    for (const t of targets) {
      if (!t.visible) continue;
      const level = moving ? pingLevel(sinceBeam(beam, t.az)) : 0;
      // У русі ціль видно лише коли її «освітив» промінь — далі вона гасне разом з післясвіченням.
      if (moving && level < 0.02) continue;
      const a = ((t.az - 90) * Math.PI) / 180;
      const x = r + Math.cos(a) * r * 0.86;
      const y = r + Math.sin(a) * r * 0.86;
      ctx.globalAlpha = (0.28 + 0.72 * level) * (0.35 + 0.65 * t.strength);
      ctx.beginPath();
      ctx.arc(x, y, (2 + 3 * level * t.strength) * ratio, 0, Math.PI * 2);
      if (t.hollow) {
        // Немає таблиці — немає й відбитого сигналу: лише контур цілі.
        ctx.strokeStyle = t.accent;
        ctx.lineWidth = 1.2 * ratio;
        ctx.stroke();
      } else {
        ctx.fillStyle = t.accent;
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Прибрати всі спалахи (модуль відкрито або рух вимкнено). */
  function quiet() {
    for (const t of targets) setPing(t, 0);
  }

  function frame(time, moving, cards) {
    if (!fit()) return;
    measure(cards, !moving);
    // Геометрію кешуємо, а стан картки (прив'язана таблиця чи ні) беремо щокадру.
    if (targets.length === cards.length) {
      targets.forEach((t, i) => { t.strength = cards[i].strength ?? 1; t.hollow = Boolean(cards[i].hollow); });
    }
    const r = size / 2;
    if (!moving) {
      radar.classList.remove('is-driven');
      if (sweep) sweep.style.removeProperty('transform');
      // Без руху кадр малюється рідко (зміна розміру чи перемикача), тож перемальовуємо й переміряємо щоразу.
      ctx.clearRect(0, 0, size, size);
      ctx.globalAlpha = 0.32;
      ctx.drawImage(terrain, 0, 0);
      ctx.globalAlpha = 1;
      drawBlips(0, false);
      quiet();
      wasMoving = false;
      return;
    }
    radar.classList.add('is-driven');
    const beam = beamAngle(time);
    if (sweep) sweep.style.transform = `rotate(${beam.toFixed(2)}deg)`;
    const dt = wasMoving ? Math.min(120, Math.max(0, time - lastTime)) : 0;
    if (!wasMoving) ctx.clearRect(0, 0, size, size);
    lastTime = time;
    wasMoving = true;
    // Післясвічення: попередній кадр поступово гасне.
    fadeAcc += dt * FADE_PER_MS;
    if (fadeAcc >= FADE_STEP) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = `rgba(0,0,0,${Math.min(1, fadeAcc).toFixed(4)})`;
      ctx.fillRect(0, 0, size, size);
      ctx.globalCompositeOperation = 'source-over';
      fadeAcc = 0;
    }
    // Перо променя домальовує рельєф на повну яскравість.
    const end = ((beam - 90) * Math.PI) / 180;
    const start = end - (WEDGE_DEG * Math.PI) / 180;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(r, r);
    ctx.arc(r, r, r, start, end);
    ctx.closePath();
    ctx.clip();
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(terrain, 0, 0);
    ctx.restore();
    drawBlips(beam, true);
    for (const t of targets) setPing(t, t.visible ? pingLevel(sinceBeam(beam, t.az)) * t.strength : 0);
  }

  return { frame, quiet, canvas };
}
