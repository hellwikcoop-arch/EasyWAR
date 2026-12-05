/* EasyWAR — державний кордон і межі областей на 2D-карті дашборда (air.html, rocket.html).
   Дані — локальний файл map-assets/oblast-borders.json (генерує script/map_borders.py); мережі не потребує.
   Контури зберігаються в градусах і лягають на карту одним перетворенням: проєкція карти лінійна.
   Результат — globalThis.EWBorders. */
(function (root) {
  'use strict';
  var SVG = 'http://www.w3.org/2000/svg';
  var URL_DATA = './map-assets/oblast-borders.json';
  var URL_RAIONS = './map-assets/raion-borders.json';
  var state = { data: null, loading: false, failed: false, waiters: [], paths: null };
  var raion = { loading: false, failed: false, waiters: [], byName: null };

  function norm(value) {
    var drop = { область: 1, обл: 1, м: 1, місто: 1, район: 1, р: 1, н: 1 };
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

  /* Райони: окремий файл, який береться лише тоді, коли є районна тривога. */
  function setRaions(data) {
    var index = {};
    ((data && data.raions) || []).forEach(function (item) {
      var d = '';
      (item.rings || []).forEach(function (ring) { d += ringPath(ring); });
      index[norm(item.name)] = { name: item.name, oblast: item.oblast, d: d };
    });
    raion.byName = index;
  }

  function loadRaions(done) {
    if (raion.byName) { if (done) done(); return; }
    if (done && raion.waiters.indexOf(done) < 0) raion.waiters.push(done);
    if (raion.loading || raion.failed || typeof fetch !== 'function') return;
    raion.loading = true;
    fetch(URL_RAIONS).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function (data) {
        setRaions(data);
        raion.loading = false;
        var list = raion.waiters; raion.waiters = [];
        list.forEach(function (fn) { try { fn(); } catch (e) { /* перемальовування карти не має зупиняти решту */ } });
      })
      .catch(function () { raion.loading = false; raion.failed = true; raion.waiters = []; });
  }

  /* Район за назвою з тривоги; якщо тривога називає й область, вона має збігатися. */
  function findRaion(place, oblast) {
    if (!raion.byName || !place) return null;
    var hit = raion.byName[norm(place)];
    if (!hit) return null;
    if (oblast && norm(hit.oblast) !== norm(oblast)) return null;
    return hit;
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

  /* Тривоги: zones — [{ name: область, level: 'oblast' | 'local', place: район чи місто }].
     Уся область — контур із заливкою. Районна тривога — контур із заливкою саме цього району; якщо району
     з такою назвою немає (громада, місто) або файл районів ще не прийшов, — пунктирний контур області. */
  function paintZones(svg, project, zones, cls, opts) {
    if (!state.paths || !zones || !zones.length) return 0;
    var g = group(svg, project, cls || 'ew-border-zones');
    if (!g) return 0;
    var whole = {}, dashed = {}, solid = {}, n = 0;
    zones.forEach(function (zone) { if (zone.level !== 'local' && state.paths.byName[norm(zone.name)]) whole[norm(zone.name)] = 1; });
    if (!raion.byName && zones.some(function (zone) { return zone.level === 'local'; })) loadRaions(opts && opts.redraw);
    var full = function (d) {
      line(g, d, 'rgba(0,0,0,.55)', 5);
      line(g, d, '#ff3b3b', 2.6, { fill: 'rgba(255,59,59,.16)', 'fill-rule': 'evenodd' });
    };
    zones.forEach(function (zone) {
      var key = norm(zone.name), hit = state.paths.byName[key];
      if (zone.level !== 'local') {
        if (!hit || solid[key]) return;
        solid[key] = 1; n++; full(hit.d);
        return;
      }
      if (whole[key]) return;
      var part = findRaion(zone.place, zone.name);
      if (part) {
        var rk = 'r:' + norm(part.name);
        if (solid[rk]) return;
        solid[rk] = 1; n++; full(part.d);
        return;
      }
      if (!hit || dashed[key]) return;
      dashed[key] = 1; n++;
      line(g, hit.d, 'rgba(0,0,0,.55)', 4);
      line(g, hit.d, '#ff3b3b', 2, { 'stroke-dasharray': '7 5' });
    });
    if (!n) g.remove();
    return n;
  }

  function has(name) { return !!(state.paths && state.paths.byName[norm(name)]); }

  root.EWBorders = { load: load, paint: paint, paintZones: paintZones, has: has, ready: function () { return !!state.paths; },
    _build: build, _matrix: matrix, _norm: norm, _setData: setData, _setRaions: setRaions, _findRaion: findRaion };
})(typeof globalThis !== 'undefined' ? globalThis : this);
