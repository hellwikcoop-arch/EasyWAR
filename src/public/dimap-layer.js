/* Шар DIMAP на карті дашборда ПС і РВ.
   Мережу викликає лише команда Tauri dimap_poll. Тут — перемикач, опитування поки
   дашборд видно, стрілки на 2D-карті й список тривог. Без Tauri шар показує фікстуру,
   якщо її передали через EWDimap.useFixture. */
(function (root) {
  'use strict';

  var core = root.EWDimapCore;
  if (!core) return;
  var SVG = 'http://www.w3.org/2000/svg';
  var state = {
    enabled: false,
    fixture: null,
    snapshot: null,
    failed: false,
    notice: '',
    timer: 0,
    api: null,
    open: true,
    pick: null
  };
  var HUD_KEY = 'ew.dimap.hud';
  function hudOpenSaved() { try { return localStorage.getItem(HUD_KEY) !== '0'; } catch (e) { return true; } }
  function hudOpenSave(on) { try { localStorage.setItem(HUD_KEY, on ? '1' : '0'); } catch (e) { /* без сховища */ } }

  function invokeFn() {
    var w = root;
    for (var i = 0; w && i < 4; i++) {
      try {
        var internals = w.__TAURI_INTERNALS__;
        if (internals && typeof internals.invoke === 'function') return internals.invoke.bind(internals);
      } catch (e) { return null; }
      if (!w.parent || w.parent === w) break;
      w = w.parent;
    }
    return null;
  }

  function model() {
    if (!state.enabled && !state.fixture) return null;
    var source = state.fixture || state.snapshot;
    if (!source) {
      return { targets: [], halos: [], alerts: [], statusText: state.failed && state.notice ? state.notice : core.EMPTY, updatedLabel: '', attribution: core.ATTR, updatedAtMs: null };
    }
    var view = core.present(source);
    if (state.failed && !view.targets.length && !view.alerts.length) view.statusText = state.notice || core.EMPTY;
    return view;
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (key) {
      if (key === 'text') node.textContent = attrs[key];
      else node.setAttribute(key, attrs[key]);
    });
    return node;
  }

  function svgEl(name, attrs) {
    var node = document.createElementNS(SVG, name);
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    return node;
  }

  function paint(svg, project) {
    if (!svg) return;
    var old = svg.querySelectorAll('.dimap-layer');
    for (var i = 0; i < old.length; i++) old[i].remove();
    var view = model();
    if (!view || typeof project !== 'function') return;
    var box = core.viewSize(svg.getAttribute('viewBox'), svg.clientWidth, svg.clientHeight);
    /* Області з тривогою — червоним контуром за межами з map-borders.js; поки меж немає, лишається пляма в центрі. */
    var zoned = 0;
    if (root.EWBorders && root.EWBorders.ready()) zoned = root.EWBorders.paintZones(svg, project, view.zones, 'dimap-layer dimap-zones', { redraw: function () { if (state.api && state.api.redraw) state.api.redraw(); } });
    var halos = core.layoutHalos((view.halos || []).filter(function (h) { return !(zoned && root.EWBorders.has(h.region)); }), project);
    var tracks = core.layoutTracks(view.targets, project);
    var marks = core.layoutMarkers(view.targets, project);
    if (halos.length || tracks.length) {
      var wash = svgEl('g', { class: 'dimap-layer', 'pointer-events': 'none' });
      halos.forEach(function (h) {
        wash.appendChild(svgEl('circle', {
          cx: h.x.toFixed(1), cy: h.y.toFixed(1), r: '28', fill: h.fill, stroke: h.fill, 'stroke-width': '1.5'
        }));
      });
      tracks.forEach(function (t) {
        wash.appendChild(svgEl('path', {
          d: t.d, fill: 'none', stroke: 'rgba(0,0,0,.6)', 'stroke-width': '3.6', 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
        }));
        wash.appendChild(svgEl('path', {
          d: t.d, fill: 'none', stroke: t.stroke, 'stroke-opacity': '0.9', 'stroke-width': '1.8', 'stroke-dasharray': '5 3', 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
        }));
      });
      svg.insertBefore(wash, svg.firstChild);
    }
    if (!marks.length) return;
    var g = svgEl('g', { class: 'dimap-layer dimap-targets' });
    marks.forEach(function (m) {
      if (!core.insideMap(m.x, m.y, box)) return;
      var picked = state.pick === m.id;
      var item = svgEl('g', { class: 'dimap-target' + (picked ? ' is-picked' : ''), transform: 'translate(' + m.x.toFixed(1) + ' ' + m.y.toFixed(1) + ') rotate(' + m.rot.toFixed(1) + ') scale(' + (picked ? 1.75 : 1.3) + ')', tabindex: '0', role: 'button' });
      // світла обводка під темною: значок читається і на супутнику, і на темній підкладці
      item.appendChild(svgEl('path', { d: m.d, fill: 'none', stroke: 'rgba(255,255,255,.9)', 'stroke-width': '2.6', 'stroke-linejoin': 'round' }));
      item.appendChild(svgEl('path', { d: m.d, fill: m.fill, stroke: 'rgba(0,0,0,.8)', 'stroke-width': '0.9', 'stroke-linejoin': 'round' }));
      if (m.detail) item.appendChild(svgEl('path', { d: m.detail, fill: 'none', stroke: 'rgba(0,0,0,.6)', 'stroke-width': '0.55', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      var title = svgEl('title', {});
      title.textContent = m.title;
      item.appendChild(title);
      (function (mark) {
        var pick = function (ev) { ev.stopPropagation(); if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return; ev.preventDefault(); state.pick = state.pick === mark.id ? null : mark.id; state.pickText = state.pick ? (mark.typeLabel && mark.typeLabel !== mark.name ? mark.typeLabel + ' · ' : '') + mark.title : ''; publish(); };
        item.addEventListener('click', pick);
        item.addEventListener('keydown', pick);
      })(m);
      g.appendChild(item);
    });
    svg.appendChild(g);
  }

  function renderHud() {
    var api = state.api;
    if (!api || !api.hud) return;
    var view = model();
    var on = !!(state.enabled || state.fixture);
    api.hud.hidden = !on;
    api.attr.hidden = !on || !core.ATTR;
    api.box.checked = !!state.enabled;
    if (!on || !view) return;
    var groups = core.alertGroups(view.alerts);
    var legend = core.legendFor(view.targets);
    var nAlerts = view.alerts.length, nTargets = view.targets.length;
    api.head.textContent = 'МУЛЯЖ-ПЛАНШЕТ · ' + (nTargets ? nTargets + ' ' + plural(nTargets, 'ціль', 'цілі', 'цілей') : 'цілей немає') + ' · ' + (nAlerts ? nAlerts + ' ' + plural(nAlerts, 'тривога', 'тривоги', 'тривог') : 'тривог немає');
    api.toggle.setAttribute('aria-expanded', String(state.open));
    api.toggle.title = state.open ? 'Згорнути список МУЛЯЖ-ПЛАНШЕТ' : 'Розгорнути список МУЛЯЖ-ПЛАНШЕТ';
    api.body.hidden = !state.open;
    api.legend.textContent = '';
    legend.forEach(function (item) {
      var li = el('li', { title: item.count + ' на карті' });
      var ic = svgEl('svg', { viewBox: '-12 -12 24 24', width: '20', height: '20', 'aria-hidden': 'true' });
      ic.appendChild(svgEl('path', { d: item.d, fill: item.fill, stroke: 'rgba(0,0,0,.8)', 'stroke-width': '1' }));
      if (item.detail) ic.appendChild(svgEl('path', { d: item.detail, fill: 'none', stroke: 'rgba(0,0,0,.6)', 'stroke-width': '0.6', 'stroke-linecap': 'round' }));
      li.appendChild(ic);
      li.appendChild(el('span', { class: 'rg', text: item.label + (item.count > 1 ? ' · ' + item.count : '') }));
      api.legend.appendChild(li);
    });
    api.legend.hidden = !legend.length;
    api.list.textContent = '';
    groups.forEach(function (group) {
      var li = el('li');
      li.appendChild(el('i', { style: 'background:' + group.fill }));
      var txt = el('span', { class: 'rg' });
      txt.appendChild(el('b', { text: group.label + ' · ' + group.places.length + (group.unit ? ' ' + group.unit : '') }));
      txt.appendChild(document.createTextNode(': ' + group.places.join(', ')));
      li.appendChild(txt);
      api.list.appendChild(li);
    });
    api.list.hidden = !groups.length;
    api.detail.textContent = state.pick ? state.pickText || '' : '';
    api.detail.hidden = !state.pick;
    api.status.textContent = view.statusText || '';
    api.status.hidden = !view.statusText;
    api.when.textContent = view.updatedLabel ? 'Оновлено ' + view.updatedLabel : '';
    api.when.hidden = !view.updatedLabel;
    api.attr.textContent = core.ATTR;
  }

  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
    return many;
  }

  function publish() {
    var view = model();
    var api = state.api;
    renderHud();
    if (api && api.post) {
      api.post({
        type: 'dimap',
        targets: view ? view.targets : [],
        halos: view ? view.halos : []
      });
    }
    if (api && api.redraw) api.redraw();
  }

  function schedule(ms) {
    clearTimeout(state.timer);
    state.timer = setTimeout(step, ms);
  }

  function step() {
    if (state.fixture || !state.enabled) return;
    var api = state.api;
    if (!api || !api.visible || !api.visible()) { schedule(1000); return; }
    var invoke = invokeFn();
    if (!invoke) { publish(); schedule(core.POLL_MS); return; }
    Promise.resolve(invoke('dimap_poll')).then(function (res) {
      res = res || {};
      state.notice = '';
      if (res.status === 'ok' && res.snapshot) {
        state.snapshot = res.snapshot;
        state.failed = false;
      } else if (res.status === 'not_modified') state.failed = false;
      else if (res.status === 'error' || res.status === 'denied') {
        state.failed = true;
        state.notice = core.noticeFor(res.message || '');
      }
      publish();
      if (state.enabled) schedule(res.retryAfterMs || core.POLL_MS);
    }).catch(function (err) {
      state.failed = true;
      state.notice = core.noticeFor(err);
      publish();
      if (state.enabled) schedule(core.backoffMs(1));
    });
  }

  function setEnabled(on) {
    var invoke = invokeFn();
    var next = !!on;
    var write = invoke
      ? invoke('profile_data_set', { key: 'dimap.state', value: JSON.stringify({ enabled: next }) })
      : Promise.resolve();
    return Promise.resolve(write).then(function () {
      state.enabled = next;
      state.notice = '';
      showNote('');
      try { localStorage.setItem('aviahub.dimapLayer', next ? '1' : '0'); } catch (e) {}
      if (!next) { state.failed = false; clearTimeout(state.timer); }
      publish();
      if (next && !state.fixture) schedule(0);
    }).catch(function (err) {
      if (state.api && state.api.box) state.api.box.checked = state.enabled;
      showNote(core.noticeFor(err) || 'Не вдалося зберегти дозвіл шару МУЛЯЖ-ПЛАНШЕТ.');
    });
  }

  function syncFromProfile() {
    var invoke = invokeFn();
    if (!invoke) {
      try { state.enabled = localStorage.getItem('aviahub.dimapLayer') === '1'; } catch (e) { state.enabled = false; }
      publish();
      if (state.enabled) schedule(0);
      return;
    }
    Promise.resolve(invoke('profile_data_get', { key: 'dimap.state' })).then(function (rec) {
      state.enabled = core.savedEnabled(rec && rec.value);
      try { localStorage.setItem('aviahub.dimapLayer', state.enabled ? '1' : '0'); } catch (e) {}
      publish();
      if (state.enabled) schedule(0);
    }).catch(function () {
      state.enabled = false;
      publish();
    });
  }

  function mount(api) {
    if (!api || !api.wrap || api.wrap.dataset.dimapMounted) return;
    api.wrap.dataset.dimapMounted = '1';
    var box = el('input', { type: 'checkbox', 'aria-label': 'Шар МУЛЯЖ-ПЛАНШЕТ' });
    var sw = el('label', { class: 'dimap-sw', title: 'Показувати цілі й тривоги МУЛЯЖ-ПЛАНШЕТ на карті. Застосунок запитує публічну службу і не надсилає записи таблиці. Служба бачить IP-адресу пристрою.' });
    sw.appendChild(box);
    sw.appendChild(document.createTextNode('Шар МУЛЯЖ-ПЛАНШЕТ'));
    var note = el('span', { class: 'dimap-note', hidden: '' });
    if (api.head) {
      api.head.insertBefore(sw, api.head.firstChild);
      api.head.insertBefore(note, sw.nextSibling);
    }
    var hud = el('div', { class: 'dimap-hud', hidden: '' });
    state.open = hudOpenSaved();
    var toggle = el('button', { type: 'button', class: 'hd', 'aria-expanded': String(state.open) });
    var head = el('span', { class: 'hd-t' });
    toggle.appendChild(head);
    toggle.appendChild(el('span', { class: 'hd-c', 'aria-hidden': 'true' }));
    var body = el('div', { class: 'bd' });
    var legend = el('ul', { class: 'lg', 'aria-label': 'Умовні позначення МУЛЯЖ-ПЛАНШЕТ' });
    var list = el('ul', { class: 'al', 'aria-label': 'Тривоги МУЛЯЖ-ПЛАНШЕТ' });
    var detail = el('p', { class: 'st dt', hidden: '' });
    var status = el('p', { class: 'st' });
    var when = el('p', { class: 'st' });
    body.appendChild(legend);
    body.appendChild(list);
    body.appendChild(detail);
    body.appendChild(status);
    body.appendChild(when);
    hud.appendChild(toggle);
    hud.appendChild(body);
    var attr = el('div', { class: 'dimap-attr', hidden: '' });
    api.wrap.appendChild(hud);
    api.wrap.appendChild(attr);
    toggle.addEventListener('click', function () { state.open = !state.open; hudOpenSave(state.open); renderHud(); });
    state.api = { wrap: api.wrap, post: api.post, redraw: api.redraw, visible: api.visible, hud: hud, toggle: toggle, head: head, body: body, legend: legend, list: list, detail: detail, status: status, when: when, attr: attr, box: box, note: note };
    box.addEventListener('change', function () { setEnabled(box.checked); });
    document.addEventListener('visibilitychange', function () { if (state.enabled && !state.fixture) schedule(0); });
    if (state.fixture || root.__EW_DIMAP_FIXTURE__) useFixture(state.fixture || root.__EW_DIMAP_FIXTURE__);
    else syncFromProfile();
  }

  function showNote(text) {
    var note = state.api && state.api.note;
    if (!note) return;
    note.hidden = !text;
    note.textContent = text || '';
  }

  function onMode(is3d) {
    if (is3d) publish();
  }

  function useFixture(raw) {
    state.fixture = raw;
    state.enabled = true;
    state.failed = false;
    clearTimeout(state.timer);
    if (state.api && state.api.box) state.api.box.checked = true;
    publish();
  }

  root.EWDimap = { mount: mount, paint: paint, onMode: onMode, useFixture: useFixture, setEnabled: setEnabled };
})(typeof window !== 'undefined' ? window : globalThis);
