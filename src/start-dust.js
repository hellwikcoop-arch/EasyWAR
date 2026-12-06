/* Шар «Пил у світлі» стартового екрана: теплі промені згори й порошинки, що спливають і
   спалахують у променях. Лежить за HUD і картками, не перехоплює кліки; вузли мають aria-hidden.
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
  const BEAM_LAYERS = [0.35, 0.6, 0.85, 1.1, 1.4];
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
      grad.addColorStop(0, `rgba(255,214,150,${(0.21 * k).toFixed(4)})`);
      grad.addColorStop(0.4, `rgba(255,200,130,${(0.085 * k).toFixed(4)})`);
      grad.addColorStop(1, 'rgba(255,190,120,0)');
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

  const drawMotes = (time) => {
    for (const mote of motes) {
      const glow = beamGlow(mote.x, mote.y, width, height);
      const alpha = moteAlpha(mote, glow, time);
      if (alpha <= 0.01) continue;
      if (glow > 0.3) {
        ctx.fillStyle = `rgba(255,214,150,${(alpha * 0.22).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(mote.x, mote.y, mote.r * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = `rgba(255,232,190,${alpha})`;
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
