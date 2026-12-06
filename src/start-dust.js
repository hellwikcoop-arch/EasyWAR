/* Шар «Пил у світлі» стартового екрана: широкий помаранчевий промінь із верхнього лівого кута,
   серпанок у ньому й іскри, що спливають і спалахують у промені.
   Лежить за HUD і картками, не перехоплює кліки; вузли мають aria-hidden.
   Рух вимикають і перемикач «Анімація» лаунчера (data-motion="off"), і системне «зменшити рух»:
   тоді лишається один нерухомий кадр. Логіка — у start-dust-core.js (є тести), стилі — у start-dust.css. */
import {
  BEAMS,
  FRAME_MS,
  beamAxis,
  beamBreath,
  beamGlow,
  createMotes,
  moteAlpha,
  moteCount,
  motionAllowed,
  shouldAnimateDust,
  stepMotes,
} from './start-dust-core.js';

const view = document.getElementById('view-start');
const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

function motionOn() {
  return motionAllowed({ dataMotion: document.documentElement.dataset.motion || '', prefersReduced: !!reducedQuery?.matches });
}

function decor(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function mountDust() {
  const canvas = decor('canvas', 'ew-dust');
  const scrim = decor('div', 'ew-dust-scrim');
  view.prepend(canvas, scrim);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  let width = 0;
  let height = 0;
  let motes = [];
  let frame = 0;
  let last = 0;
  let drawn = 0;

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    motes = createMotes(moteCount(width, height), width, height);
  };

  // Промінь — кілька вкладених трапецій зростаючої ширини з малою прозорістю: краї м'які без blur-фільтра.
  const BEAM_LAYERS = Array.from({ length: 12 }, (_, i) => 0.22 + i * 0.11);
  const drawBeams = (time, moving) => {
    ctx.globalCompositeOperation = 'lighter';
    BEAMS.forEach((beam, index) => {
      const a = beamAxis(beam, width, height);
      const breath = beamBreath(time, index, moving);
      const ex = a.x + a.dx * a.length;
      const ey = a.y + a.dy * a.length;
      const nx = a.dy;
      const ny = -a.dx;
      const k = (beam.power * breath) / BEAM_LAYERS.length;
      const grad = ctx.createLinearGradient(a.x, a.y, a.x + a.dx * a.length * 0.85, a.y + a.dy * a.length * 0.85);
      grad.addColorStop(0, `rgba(255,200,120,${(0.55 * k).toFixed(4)})`);
      grad.addColorStop(0.12, `rgba(255,160,80,${(0.36 * k).toFixed(4)})`);
      grad.addColorStop(0.35, `rgba(240,104,52,${(0.17 * k).toFixed(4)})`);
      grad.addColorStop(0.65, `rgba(190,60,40,${(0.05 * k).toFixed(4)})`);
      grad.addColorStop(1, 'rgba(160,40,30,0)');
      ctx.fillStyle = grad;
      for (const scale of BEAM_LAYERS) {
        const top = (beam.spread * a.length * 0.25 * scale) / 2;
        const bottom = (beam.spread * a.length * scale) / 2;
        ctx.beginPath();
        ctx.moveTo(a.x - nx * top, a.y - ny * top);
        ctx.lineTo(a.x + nx * top, a.y + ny * top);
        ctx.lineTo(ex + nx * bottom, ey + ny * bottom);
        ctx.lineTo(ex - nx * bottom, ey - ny * bottom);
        ctx.closePath();
        ctx.fill();
      }
    });
  };

  // Серпанок у промені: кілька великих м'яких плям, що повільно пливуть уздовж головного променя.
  const HAZE = [[0.18, 0.0, 0.22], [0.36, 1.7, 0.28], [0.55, 3.4, 0.24], [0.74, 5.1, 0.2]];
  const drawHaze = (time, moving) => {
    const a = beamAxis(BEAMS[0], width, height);
    ctx.globalCompositeOperation = 'lighter';
    for (const [at, phase, size] of HAZE) {
      const t = moving ? at + 0.04 * Math.sin(time / 7000 + phase) : at;
      const cx = a.x + a.dx * a.length * t + a.dy * 40 * Math.sin(time / 9000 + phase) * (moving ? 1 : 0);
      const cy = a.y + a.dy * a.length * t - a.dx * 40 * Math.sin(time / 9000 + phase) * (moving ? 1 : 0);
      const r = Math.max(width, height) * size;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(200,72,44,${(0.07 * (1 - t * 0.8)).toFixed(4)})`);
      g.addColorStop(1, 'rgba(120,30,30,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  };

  const drawMotes = (time) => {
    for (const mote of motes) {
      const glow = beamGlow(mote.x, mote.y, width, height);
      const alpha = moteAlpha(mote, glow, time);
      if (alpha <= 0.01) continue;
      if (glow > 0.3) {
        ctx.fillStyle = `rgba(255,150,80,${(alpha * 0.22).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(mote.x, mote.y, mote.r * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = `rgba(255,196,130,${alpha})`;
      ctx.beginPath();
      ctx.arc(mote.x, mote.y, mote.r, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const draw = (time) => {
    const moving = motionOn();
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, width, height);
    drawBeams(time, moving);
    drawHaze(time, moving);
    drawMotes(moving ? time : 0);
    ctx.globalCompositeOperation = 'source-over';
  };

  const tick = (time) => {
    frame = 0;
    if (!drawn || time - drawn >= FRAME_MS) {
      stepMotes(motes, width, height, last ? time - last : 16, time);
      last = time;
      drawn = time;
      draw(time);
    }
    schedule();
  };

  function schedule() {
    const animate = shouldAnimateDust({
      motion: motionOn(),
      documentHidden: document.hidden,
      activeBranch: document.body.dataset.activeBranch || '',
    });
    if (animate && !frame) frame = requestAnimationFrame(tick);
    if (!animate) {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    }
  }

  const redraw = () => { draw(performance.now()); schedule(); };
  resize();
  draw(0);
  schedule();
  window.addEventListener('resize', () => { resize(); redraw(); });
  document.addEventListener('visibilitychange', schedule);
  reducedQuery?.addEventListener?.('change', redraw);
  // Модуль відкривається через data-active-branch на <body>, перемикач «Анімація» — через data-motion на <html>.
  new MutationObserver(schedule).observe(document.body, { attributes: true, attributeFilter: ['data-active-branch'] });
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
}

if (view) {
  mountDust();
  document.documentElement.classList.add('ew-start-dust');
}
