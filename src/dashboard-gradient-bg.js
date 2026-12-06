// Живий фон «Мого дашборда» на WebGL. Шейдер і налаштування — у dashboard-gradient-bg-core.js.
// Полотно одне на весь час роботи: перемальовування дашборда лише переставляє його. Кадри йдуть,
// лише коли полотно на екрані, вкладка видима, тема темна й користувач не просив зменшити рух.

import {
  GRADIENT_FRAGMENT_SHADER,
  GRADIENT_VERTEX_SHADER,
  PLASMA_BACKGROUND,
  advanceGradientTime,
  gradientColors,
  gradientFallback,
  gradientUniforms,
} from './dashboard-gradient-bg-core.js';

const FRAME_MS = 1000 / 30;
const START_TIME = 7.3;

function compile(gl, config) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, GRADIENT_VERTEX_SHADER], [gl.FRAGMENT_SHADER, GRADIENT_FRAGMENT_SHADER]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const at = name => gl.getUniformLocation(program, name);
  gl.uniform3fv(at('u_c'), gradientColors(config));
  for (const [name, type, ...values] of gradientUniforms(config)) {
    if (type === 'i') gl.uniform1i(at(name), values[0]);
    else if (type === '2f') gl.uniform2f(at(name), values[0], values[1]);
    else gl.uniform1f(at(name), values[0]);
  }
  return { resolution: at('u_res'), time: at('u_time') };
}

/** Створює полотно фону. `canvas` ставиться першим у контейнер; `maxRatio` — найбільша щільність пікселів полотна; без WebGL лишається нерухомий градієнт. */
export function createGradientBackground({ config = PLASMA_BACKGROUND, maxRatio = 2 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'ewmc-bg';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.background = gradientFallback(config);
  let gl = null;
  let uniforms = null;
  try {
    gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'low-power' });
    uniforms = gl ? compile(gl, config) : null;
  } catch {
    uniforms = null;
  }
  if (!uniforms) return { canvas, live: false };

  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let time = START_TIME;
  let last = 0;
  let frame = 0;
  let onScreen = false;

  function draw() {
    // Фон на весь екран малюється в зниженій роздільності (maxRatio < 1): плазма розмита, а відеокарта вільніша.
    const ratio = Math.min(window.devicePixelRatio || 1, maxRatio);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (!width || !height) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    gl.uniform2f(uniforms.resolution, width, height);
    gl.uniform1f(uniforms.time, time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const moving = () => onScreen && !document.hidden && !still.matches && getComputedStyle(canvas).display !== 'none';
  function loop(now) {
    frame = 0;
    if (!moving()) return;
    if (now - last >= FRAME_MS) {
      time = advanceGradientTime(config, time, last ? now - last : 0);
      last = now;
      draw();
    }
    frame = requestAnimationFrame(loop);
  }
  function wake() {
    last = 0;
    if (onScreen) draw();
    if (!frame && moving()) frame = requestAnimationFrame(loop);
  }
  new IntersectionObserver(entries => {
    onScreen = entries.some(entry => entry.isIntersecting);
    wake();
  }).observe(canvas);
  new ResizeObserver(() => { if (onScreen) draw(); }).observe(canvas);
  document.addEventListener('visibilitychange', wake);
  still.addEventListener('change', wake);
  new MutationObserver(wake).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); cancelAnimationFrame(frame); frame = 0; });
  canvas.addEventListener('webglcontextrestored', () => { uniforms = compile(gl, config); if (uniforms) wake(); });
  return { canvas, live: true };
}
