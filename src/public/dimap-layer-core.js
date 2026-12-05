/* EasyWAR — шар DIMAP на карті дашборда: чиста логіка без DOM і без мережі.
   Підключається класичним скриптом в air.html і rocket.html та в node-тестах;
   результат — globalThis.EWDimapCore. Запит до служби робить лише Rust. */
(function (root) {
  'use strict';

  var POLL_MS = 10000;
  var MAX_DRAW = 120;
  /* Центри областей з src/public/map-assets/oblasts.json. Це точки, не контури. */
  var OBLASTS = [
    ['Херсонська', 33.4653, 46.5496], ['Волинська', 24.8705, 51.1909], ['Рівненська', 26.3918, 51.0403],
    ['Житомирська', 28.4761, 50.6402], ['Київська', 30.4582, 50.3028], ['Чернігівська', 32.0038, 51.355],
    ['Сумська', 34.1239, 51.1061], ['Харківська', 36.5048, 49.615], ['Луганська', 39.018, 48.9856],
    ['Донецька', 37.6756, 47.9554], ['Запорізька', 35.7726, 47.1683], ['Львівська', 23.9169, 49.7173],
    ['Івано-Франківська', 24.6194, 48.7011], ['Закарпатська', 23.276, 48.4038], ['Тернопільська', 25.6481, 49.4019],
    ['Чернівецька', 25.9773, 48.2684], ['Одеська', 29.9371, 46.5829], ['Миколаївська', 31.766, 47.3943],
    ['АР Крим', 34.4272, 45.2658], ['Вінницька', 28.6855, 48.9206], ['Хмельницька', 26.9296, 49.5075],
    ['Черкаська', 31.3526, 49.2602], ['Полтавська', 33.7785, 49.7325], ['Дніпропетровська', 34.8437, 48.3009],
    ['Кіровоградська', 32.0819, 48.4723]
  ];
  var TRAJ_TAIL = 8;
  var TYPE_STYLE = {
    fpv: { fill: '#3DDC97', glyph: 'fpv' },
    shahed: { fill: '#FF5A5A', glyph: 'shahed' },
    reactive_shahed: { fill: '#FF8A3D', glyph: 'jetshahed' },
    avia: { fill: '#7AD7FF', glyph: 'plane' },
    kab: { fill: '#C792EA', glyph: 'kab' },
    missile: { fill: '#F06CC0', glyph: 'missile' },
    cruise_missile: { fill: '#9B7BFF', glyph: 'cruise' },
    uav: { fill: '#5AA9FF', glyph: 'uav' },
    drone: { fill: '#5AA9FF', glyph: 'uav' }
  };
  /* Силуети цілей, вигляд згори, ніс угору (0,-y): маркер повертається за курсом. */
  var GLYPH = {
    /* розвідувальний БпЛА: довге пряме крило, хвостове оперення */
    uav: 'M0,-9 L1.3,-6 L1.3,-2.2 L9.5,-1.2 L9.5,0.8 L1.3,1.4 L1,6 L3.8,7.4 L3.8,8.8 L-3.8,8.8 L-3.8,7.4 L-1,6 L-1.3,1.4 L-9.5,0.8 L-9.5,-1.2 L-1.3,-2.2 L-1.3,-6 Z',
    /* Шахед: трикутне крило з кілями на кінцях, гвинт позаду */
    shahed: 'M0,-10 L1.5,-4 L8.6,6 L8.6,8.2 L1.7,6.6 L1.2,8 L3,9 L3,10 L-3,10 L-3,9 L-1.2,8 L-1.7,6.6 L-8.6,8.2 L-8.6,6 L-1.5,-4 Z',
    /* реактивний Шахед: вужче стрілоподібне крило і факел двигуна */
    jetshahed: 'M0,-11 L1.5,-5 L7.4,4 L7.4,6.2 L2,5 L1.6,6.6 L-1.6,6.6 L-2,5 L-7.4,6.2 L-7.4,4 L-1.5,-5 Z M-1.5,7.6 L1.5,7.6 L0,11.5 Z',
    /* балістична ракета: корпус з оживалом і чотирма стабілізаторами */
    missile: 'M0,-11 L1.6,-7 L1.6,4 L4.6,8.6 L1.6,7.6 L1.6,9.2 L-1.6,9.2 L-1.6,7.6 L-4.6,8.6 L-1.6,4 L-1.6,-7 Z',
    /* крилата ракета: корпус, пряме крило посередині, хвіст */
    cruise: 'M0,-11 L1.3,-8 L1.3,-1.6 L8,0.4 L8,2.2 L1.3,1.6 L1.3,6 L3.6,8 L3.6,9.4 L-3.6,9.4 L-3.6,8 L-1.3,6 L-1.3,1.6 L-8,2.2 L-8,0.4 L-1.3,-1.6 L-1.3,-8 Z',
    /* літак: фюзеляж, стрілоподібне крило, стабілізатор */
    plane: 'M0,-11 L1.5,-6 L1.9,-1 L8.8,4.6 L8.8,6.2 L2,4.6 L1.6,7 L4.6,9 L4.6,10.2 L-4.6,10.2 L-4.6,9 L-1.6,7 L-2,4.6 L-8.8,6.2 L-8.8,4.6 L-1.9,-1 L-1.5,-6 Z',
    /* КАБ: коротка бомба з розкладним крилом */
    kab: 'M0,-8.5 L2.2,-5.5 L2.2,-1.4 L7,-0.6 L7,1.2 L2.2,1.2 L2.2,4.6 L4.2,7.8 L-4.2,7.8 L-2.2,4.6 L-2.2,1.2 L-7,1.2 L-7,-0.6 L-2.2,-1.4 L-2.2,-5.5 Z',
    /* FPV: квадрокоптер — рама хрестом, чотири гвинти, ніс */
    fpv: 'M-6,-5 L-5,-6 L6,5 L5,6 Z M5,-6 L6,-5 L-5,6 L-6,5 Z M0,-5 L2,-1.6 L2,2 L-2,2 L-2,-1.6 Z'
      + ' M-8.3,-5.5 a2.8,2.8 0 1,0 5.6,0 a2.8,2.8 0 1,0 -5.6,0 Z M2.7,-5.5 a2.8,2.8 0 1,0 5.6,0 a2.8,2.8 0 1,0 -5.6,0 Z'
      + ' M-8.3,5.5 a2.8,2.8 0 1,0 5.6,0 a2.8,2.8 0 1,0 -5.6,0 Z M2.7,5.5 a2.8,2.8 0 1,0 5.6,0 a2.8,2.8 0 1,0 -5.6,0 Z'
  };
  var ALERT_FILL = {
    red: 'rgba(240,64,64,.40)',
    orange: 'rgba(255,140,40,.40)',
    yellow: 'rgba(240,196,48,.42)',
    green: 'rgba(60,180,90,.34)',
    purple: 'rgba(160,90,220,.36)'
  };
  var ALERT_RANK = { red: 0, orange: 1, yellow: 2, purple: 3, green: 4 };
  var TYPE_LABEL = {
    fpv: 'FPV', shahed: 'Шахед', reactive_shahed: 'Реактивний Шахед',
    avia: 'Авіація', kab: 'КАБ',
    missile: 'Ракета', cruise_missile: 'Крилата ракета', uav: 'БпЛА', drone: 'БпЛА'
  };
  var LOCAL_KIND = { district: 1, community: 1, city: 1 };
  var EMPTY = 'Немає даних МУЛЯЖ-ПЛАНШЕТ';
  var ATTR = 'Дані: МУЛЯЖ-ПЛАНШЕТ (неофіційно)';

  function backoffMs(failures) {
    var n = failures >>> 0;
    if (!n) return POLL_MS;
    var shift = Math.min(5, n - 1);
    return Math.min(300000, POLL_MS * Math.pow(2, shift));
  }

  function savedEnabled(raw) {
    try {
      var value = JSON.parse(raw || '');
      return !!(value && value.enabled === true);
    } catch (e) { return false; }
  }

  function cleanText(value, max) {
    var text = String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
    return text.slice(0, max || 80);
  }

  function asNumber(value) {
    if (typeof value === 'number' && isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
      var n = Number(value);
      if (isFinite(n)) return n;
    }
    return null;
  }

  function asMillis(value) {
    var n = asNumber(value);
    if (n == null) {
      if (typeof value !== 'string' || !value.trim()) return null;
      var parsed = Date.parse(value);
      return isFinite(parsed) ? parsed : null;
    }
    if (Math.abs(n) < 10000000000) return Math.round(n * 1000);
    return Math.round(n);
  }

  function rotation(bearing) {
    var n = asNumber(bearing);
    if (n == null) return 0;
    n = n % 360;
    return n < 0 ? n + 360 : n;
  }

  function styleFor(kind) {
    return TYPE_STYLE[kind] || { fill: '#5AA9FF', glyph: 'uav' };
  }

  function alertFill(color) {
    return ALERT_FILL[String(color || '').toLowerCase()] || 'rgba(240,64,64,.40)';
  }

  function normRegion(value) {
    var drop = { область: 1, обл: 1, район: 1, місто: 1, громада: 1, р: 1, н: 1 };
    return cleanText(value, 120).toLowerCase()
      .replace(/ё/g, 'е').replace(/['’`]/g, '')
      .replace(/[^a-zа-яіїєґ0-9]+/gi, ' ')
      .replace(/\s+/g, ' ').trim()
      .split(' ').filter(function (word) { return word && !drop[word]; }).join(' ');
  }

  /* Область для контуру тривоги: назва з OBLASTS або місто Київ. Районна тривога теж позначає свою область. */
  function zoneRegion(region) {
    var place = oblastByName(region);
    if (place) return place.name;
    var key = normRegion(region);
    if (key === 'київ' || key === 'м київ') return 'м. Київ';
    if (key === 'севастополь' || key === 'м севастополь') return 'м. Севастополь';
    return '';
  }

  function oblastByName(region) {
    var key = normRegion(region);
    if (!key) return null;
    for (var i = 0; i < OBLASTS.length; i++) {
      if (normRegion(OBLASTS[i][0]) === key) return { name: OBLASTS[i][0], lng: OBLASTS[i][1], lat: OBLASTS[i][2] };
    }
    return null;
  }

  function targetList(input) {
    if (!input || typeof input !== 'object') return [];
    var block = input.data && typeof input.data === 'object' ? input.data : input;
    if (Array.isArray(block.targets)) return block.targets;
    if (block.targets && Array.isArray(block.targets.targets)) return block.targets.targets;
    return [];
  }

  function alertList(input) {
    if (!input || typeof input !== 'object') return [];
    var block = input.data && typeof input.data === 'object' ? input.data : input;
    if (Array.isArray(block.alerts)) return block.alerts;
    if (block.alerts && Array.isArray(block.alerts.alerts)) return block.alerts.alerts;
    return [];
  }

  function updatedMs(input) {
    if (!input || typeof input !== 'object') return null;
    var block = input.data && typeof input.data === 'object' ? input.data : input;
    var alerts = block.alerts && !Array.isArray(block.alerts) ? block.alerts : null;
    var targets = block.targets && !Array.isArray(block.targets) ? block.targets : null;
    return asMillis(block.updatedAtMs) || asMillis(alerts && alerts.updatedAt) || asMillis(targets && targets.timestamp) || asMillis(block.updatedAt);
  }

  function formatKyiv(ms) {
    if (!isFinite(ms)) return '';
    try {
      return new Intl.DateTimeFormat('uk-UA', {
        timeZone: 'Europe/Kyiv',
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      }).format(new Date(ms));
    } catch (e) { return ''; }
  }

  function pointOf(raw) {
    if (Array.isArray(raw) && raw.length >= 2) return { lat: asNumber(raw[0]), lng: asNumber(raw[1]) };
    if (raw && typeof raw === 'object') return { lat: asNumber(raw.lat), lng: asNumber(raw.lng) };
    return null;
  }

  /* Короткий хвіст траєкторії. path — [широта, довгота, …]; observed — {lat,lng}. Історію не беремо. */
  function shortTraj(item) {
    var pts = [];
    var traj = item && item.traj;
    if (Array.isArray(traj)) pts = traj;
    else if (traj && typeof traj === 'object') {
      var path = Array.isArray(traj.path) ? traj.path : [];
      for (var i = 0; i < path.length; i++) pts.push(path[i]);
      if (!pts.length && Array.isArray(traj.observed)) {
        for (var j = 0; j < traj.observed.length; j++) pts.push(traj.observed[j]);
      }
    }
    var out = [];
    for (var k = Math.max(0, pts.length - TRAJ_TAIL); k < pts.length; k++) {
      var p = pointOf(pts[k]);
      if (!p || p.lat == null || p.lng == null || p.lat < -90 || p.lat > 90 || p.lng < -180 || p.lng > 180) continue;
      out.push(p);
    }
    return out;
  }

  function tooltip(name, speed, seen) {
    var parts = [name];
    if (isFinite(speed)) parts.push(Math.round(speed) + ' км/год');
    if (seen) parts.push(seen);
    return parts.join(' · ');
  }

  function present(input) {
    var rawTargets = targetList(input).slice(0, MAX_DRAW);
    var rawAlerts = alertList(input).slice(0, MAX_DRAW);
    var targets = [];
    for (var i = 0; i < rawTargets.length; i++) {
      var item = rawTargets[i];
      if (!item || typeof item !== 'object') continue;
      var lat = asNumber(item.lat);
      var lng = asNumber(item.lng);
      if (lat == null || lng == null || lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
      var kind = cleanText(item.kind || item.type, 40);
      var style = styleFor(kind);
      var name = cleanText(item.name, 80) || TYPE_LABEL[kind] || 'Ціль';
      var speed = asNumber(item.speed);
      if (!(speed >= 0 && speed <= 2000)) speed = null;
      var seenMs = asMillis(item.lastSeenMs != null ? item.lastSeenMs : item.lastSeen);
      targets.push({
        id: cleanText(item.id, 64) || ('t' + i),
        kind: kind, typeLabel: TYPE_LABEL[kind] || 'Ціль',
        lat: lat, lng: lng, bearing: rotation(item.bearing),
        fill: style.fill, glyph: style.glyph, d: GLYPH[style.glyph],
        name: name, title: tooltip(name, speed, formatKyiv(seenMs)),
        traj: shortTraj(item)
      });
    }
    var alerts = [];
    var halos = [];
    var haloAt = {};
    var zoneAt = {};
    var zones = [];
    for (var a = 0; a < rawAlerts.length; a++) {
      var alert = rawAlerts[a];
      if (!alert || typeof alert !== 'object') continue;
      var region = cleanText(alert.region, 80);
      if (!region) continue;
      var color = cleanText(alert.color, 20).toLowerCase() || 'red';
      var kindAlert = cleanText(alert.kind, 20).toLowerCase();
      var typeName = cleanText(alert.typeName, 40);
      var placeName = cleanText(alert.city || alert.district || region, 80) || region;
      var id = cleanText(alert.id, 64) || ('a' + a);
      var zoneName = zoneRegion(region);
      var local = !!LOCAL_KIND[kindAlert];
      /* Районна тривога без назви області теж іде в контури: район шукається за назвою місця. */
      if (zoneName || local) {
        var zoneKey = local ? zoneName + '|' + normRegion(placeName) : zoneName;
        if (!zoneAt[zoneKey]) zoneAt[zoneKey] = local ? { name: zoneName, level: 'local', place: placeName } : { name: zoneName, level: 'oblast' };
      }
      alerts.push({ id: id, region: region, color: color, fill: alertFill(color), kind: kindAlert, place: placeName, typeName: typeName, label: typeName ? placeName + ' · ' + typeName : placeName });
      if (LOCAL_KIND[kindAlert]) continue;
      var place = oblastByName(region);
      if (!place) continue;
      var rank = ALERT_RANK[color] == null ? 9 : ALERT_RANK[color];
      var prev = haloAt[place.name];
      if (prev && prev.rank <= rank) continue;
      haloAt[place.name] = { rank: rank, id: id, lat: place.lat, lng: place.lng, fill: alertFill(color), title: typeName ? place.name + ' · ' + typeName : place.name, region: place.name };
    }
    for (var key in haloAt) if (Object.prototype.hasOwnProperty.call(haloAt, key)) halos.push(haloAt[key]);
    for (var zk in zoneAt) if (Object.prototype.hasOwnProperty.call(zoneAt, zk)) zones.push(zoneAt[zk]);
    var when = updatedMs(input);
    var has = targets.length || alerts.length;
    return {
      updatedAtMs: when,
      targets: targets,
      halos: halos,
      zones: zones,
      alerts: alerts,
      statusText: has ? '' : EMPTY,
      updatedLabel: when ? formatKyiv(when) : '',
      attribution: ATTR
    };
  }

  /* Легенда маркерів: лише ті типи, що є в знімку, у порядку появи; однакові значки (БпЛА/дрон) зливаються. */
  function legendFor(targets) {
    var out = [];
    var seen = {};
    for (var i = 0; i < (targets || []).length; i++) {
      var t = targets[i];
      var key = t.glyph + '|' + t.fill;
      if (seen[key]) { seen[key].count++; continue; }
      seen[key] = { glyph: t.glyph, d: t.d, fill: t.fill, label: t.typeLabel || 'Ціль', count: 1 };
      out.push(seen[key]);
    }
    return out;
  }

  /* Тривоги згортаються в групи за видом (повітряна, артилерійська…) і кольором; місця — списком через кому. */
  function alertGroups(alerts) {
    var out = [];
    var at = {};
    for (var i = 0; i < (alerts || []).length; i++) {
      var a = alerts[i];
      var name = a.typeName || 'Тривога';
      var key = name + '|' + a.color;
      if (!at[key]) { at[key] = { label: name, color: a.color, fill: a.fill, places: [], districts: 0 }; out.push(at[key]); }
      // «Бахмутський район» → «Бахмутський»: слово «район» у списку з десятків назв лише займає місце
      var place = a.place, m = /^(.+?)\s+район$/i.exec(place);
      if (m) { place = m[1]; }
      if (at[key].places.indexOf(place) < 0) { at[key].places.push(place); if (m) at[key].districts++; }
    }
    for (var g = 0; g < out.length; g++) {
      var grp = out[g], n = grp.places.length;
      grp.unit = grp.districts === n && n ? (n % 10 === 1 && n % 100 !== 11 ? 'район' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'райони' : 'районів') : '';
    }
    out.sort(function (x, y) { return (ALERT_RANK[x.color] == null ? 9 : ALERT_RANK[x.color]) - (ALERT_RANK[y.color] == null ? 9 : ALERT_RANK[y.color]) || y.places.length - x.places.length; });
    return out;
  }

  function layoutMarkers(targets, project) {
    var out = [];
    for (var i = 0; i < (targets || []).length; i++) {
      var t = targets[i];
      var p = project(t.lng, t.lat);
      if (!p || !isFinite(p.x) || !isFinite(p.y)) continue;
      out.push({ id: t.id, x: p.x, y: p.y, rot: rotation(t.bearing), d: t.d, fill: t.fill, title: t.title, name: t.name, typeLabel: t.typeLabel });
    }
    return out;
  }

  function layoutTracks(targets, project) {
    var out = [];
    for (var i = 0; i < (targets || []).length; i++) {
      var t = targets[i];
      if (!t.traj || t.traj.length < 2) continue;
      var d = '';
      var n = 0;
      for (var k = 0; k < t.traj.length; k++) {
        var p = project(t.traj[k].lng, t.traj[k].lat);
        if (!p || !isFinite(p.x) || !isFinite(p.y)) continue;
        d += (n ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1);
        n++;
      }
      if (n >= 2) out.push({ id: t.id, d: d, stroke: t.fill });
    }
    return out;
  }

  function layoutHalos(halos, project) {
    var out = [];
    for (var i = 0; i < (halos || []).length; i++) {
      var h = halos[i];
      var p = project(h.lng, h.lat);
      if (!p || !isFinite(p.x) || !isFinite(p.y)) continue;
      out.push({ id: h.id, x: p.x, y: p.y, fill: h.fill, title: h.title });
    }
    return out;
  }

  /* Розмір карти береться з viewBox, а не з сталої рамки: після sizeMap() поле буває ширшим за 900. */
  function viewSize(viewBox, fallbackW, fallbackH) {
    var parts = String(viewBox || '').trim().split(/[\s,]+/);
    var w = Number(parts[2]);
    var h = Number(parts[3]);
    if (!(w > 0)) w = Number(fallbackW) > 0 ? Number(fallbackW) : 900;
    if (!(h > 0)) h = Number(fallbackH) > 0 ? Number(fallbackH) : 470;
    return { w: w, h: h };
  }

  function insideMap(x, y, size) {
    var w = size && size.w > 0 ? size.w : 900;
    var h = size && size.h > 0 ? size.h : 470;
    return x >= -30 && x <= w + 30 && y >= -30 && y <= h + 30;
  }

  function noticeFor(err) {
    var text = String(err && (err.message || err) || '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    if (/профіль не відкрито|заблоковано/i.test(text)) return 'Відкрийте профіль, щоб увімкнути шар МУЛЯЖ-ПЛАНШЕТ.';
    if (/інтеграцію вимкнено/.test(text)) return 'Дозвіл шару МУЛЯЖ-ПЛАНШЕТ ще не збережено в профілі.';
    if (/головному вікну/.test(text)) return 'Шар МУЛЯЖ-ПЛАНШЕТ запитує службу лише з вікна дашборда.';
    if (text.length > 140) return 'Не вдалося отримати дані МУЛЯЖ-ПЛАНШЕТ.';
    return text;
  }

  root.EWDimapCore = {
    POLL_MS: POLL_MS,
    EMPTY: EMPTY,
    ATTR: ATTR,
    OBLASTS: OBLASTS,
    backoffMs: backoffMs,
    savedEnabled: savedEnabled,
    rotation: rotation,
    formatKyiv: formatKyiv,
    present: present,
    legendFor: legendFor,
    alertGroups: alertGroups,
    layoutMarkers: layoutMarkers,
    layoutTracks: layoutTracks,
    layoutHalos: layoutHalos,
    viewSize: viewSize,
    insideMap: insideMap,
    noticeFor: noticeFor,
    oblastByName: oblastByName,
    normRegion: normRegion
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
