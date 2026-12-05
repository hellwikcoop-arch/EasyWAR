/* EasyWAR — державний кордон і межі областей на 2D-карті дашборда (air.html, rocket.html).
   Дані — локальний файл map-assets/oblast-borders.json (генерує script/map_borders.py); мережі не потребує.
   Контури зберігаються в градусах і лягають на карту одним перетворенням: проєкція карти лінійна.
   Результат — globalThis.EWBorders. */
(function (root) {
  'use strict';
  var SVG = 'http://www.w3.org/2000/svg';
  var URL_DATA = './map-assets/oblast-borders.json';
  var state = { data: null, loading: false, failed: false, waiters: [], paths: null };

  function norm(value) {
    var drop = { область: 1, обл: 1, м: 1, місто: 1 };
    return String(value == null ? '' : value).toLowerCase().replace(/['’`]/g, '')
      .replace(/[^a-zа-яіїєґ0-9]+/gi, ' ').trim().split(' ')
      .filter(function (word) { return word && !drop[word]; }).join(' ');
  }

  function ringPath(flat) {
    var d = '';
    for (var i = 0; i + 1 < flat.length; i += 2) d += (i ? 'L' : 'M') + flat[i] + ' ' + flat[i + 1];
    return d + 'Z';
  }

  /* Готує рядки контурів один раз; вхід — уже розібраний JSON. Кордон — незамкнені ламані, області — кільця. */
  function build(data) {
    var out = { country: '', all: '', byName: {} };
    if (!data || !Array.isArray(data.oblasts)) return out;
    (data.country || []).forEach(function (line) { out.country += ringPath(line).slice(0, -1); });
    data.oblasts.forEach(function (item) {
      var d = '';
      (item.rings || []).forEach(function (ring) { d += ringPath(ring); });
      out.all += d;
      out.byName[norm(item.name)] = { name: item.name, d: d };
    });
    return out;
  }

  /* Матриця «градуси → пікселі» з трьох точок проєкції. Повертає null, якщо проєкція не лінійна чи вироджена. */
  function matrix(project) {
    if (typeof project !== 'function') return null;
    var o = project(0, 0), x = project(1, 0), y = project(0, 1);
    if (!o || !x || !y) return null;
    var a = x.x - o.x, b = x.y - o.y, c = y.x - o.x, d = y.y - o.y;
    if (![a, b, c, d, o.x, o.y].every(isFinite) || Math.abs(a * d - b * c) < 1e-9) return null;
    return [a, b, c, d, o.x, o.y];
  }

  function setData(data) {
    state.data = data;
    state.paths = build(data);
  }

  function load(done) {
    if (state.paths) { if (done) done(); return; }
    if (done) state.waiters.push(done);
    if (state.loading || state.failed || typeof fetch !== 'function') return;
    state.loading = true;
    fetch(URL_DATA).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function (data) {
        setData(data);
        state.loading = false;
        var list = state.waiters; state.waiters = [];
        list.forEach(function (fn) { try { fn(); } catch (e) { /* перемальовування карти не має зупиняти решту */ } });
      })
      .catch(function () { state.loading = false; state.failed = true; state.waiters = []; });
  }

  function el(name, attrs) {
    var node = document.createElementNS(SVG, name);
    Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    return node;
  }

  function group(svg, project, cls) {
    var m = matrix(project);
    if (!svg || !m || !state.paths) return null;
    var g = el('g', { class: cls, 'pointer-events': 'none', transform: 'matrix(' + m.map(function (v) { return +v.toFixed(5); }).join(' ') + ')' });
    svg.appendChild(g);
    return g;
  }

  function line(g, d, stroke, width, extra) {
    var attrs = { d: d, fill: 'none', stroke: stroke, 'stroke-width': width, 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' };
    Object.keys(extra || {}).forEach(function (key) { attrs[key] = extra[key]; });
    g.appendChild(el('path', attrs));
  }

  /* Межі областей (тонка лінія) і державний кордон (товща). onImagery — карта з супутниковою підкладкою. */
  function paint(svg, project, opts) {
    if (!state.paths) { load(opts && opts.redraw); return false; }
    var g = group(svg, project, 'ew-borders');
    if (!g) return false;
    var sat = !!(opts && opts.onImagery);
    line(g, state.paths.all, sat ? 'rgba(0,0,0,.45)' : 'rgba(0,0,0,.25)', sat ? 2.6 : 2);
    line(g, state.paths.all, sat ? 'rgba(255,255,255,.8)' : 'rgba(170,195,225,.8)', sat ? 1.1 : 1);
    line(g, state.paths.country, 'rgba(0,0,0,.6)', 4.4);
    line(g, state.paths.country, sat ? '#ffffff' : '#dbe8f8', 2.2);
    return true;
  }

  /* Області з тривогою: zones — [{ name, level: 'oblast' | 'local' }]. Уся область — контур із заливкою,
     тривога лише в частині області — пунктирний контур без заливки. */
  function paintZones(svg, project, zones, cls) {
    if (!state.paths || !zones || !zones.length) return 0;
    var g = group(svg, project, cls || 'ew-border-zones');
    if (!g) return 0;
    var n = 0;
    zones.forEach(function (zone) {
      var hit = state.paths.byName[norm(zone.name)];
      if (!hit) return;
      n++;
      var whole = zone.level !== 'local';
      line(g, hit.d, 'rgba(0,0,0,.55)', whole ? 5 : 4);
      line(g, hit.d, '#ff3b3b', whole ? 2.6 : 2, whole
        ? { fill: 'rgba(255,59,59,.16)', 'fill-rule': 'evenodd' }
        : { 'stroke-dasharray': '7 5' });
    });
    if (!n) g.remove();
    return n;
  }

  function has(name) { return !!(state.paths && state.paths.byName[norm(name)]); }

  root.EWBorders = { load: load, paint: paint, paintZones: paintZones, has: has, ready: function () { return !!state.paths; },
    _build: build, _matrix: matrix, _norm: norm, _setData: setData };
})(typeof globalThis !== 'undefined' ? globalThis : this);
