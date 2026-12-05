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
    /* розвідувальний БпЛА: пряме крило із заокругленими кінцями, гвинт попереду, оперення */
    uav: 'M0,-9.6 Q1.4,-9.2 1.5,-6.6 L1.5,-2.7 L10.4,-1.9 Q11.4,-0.7 10.4,0.4 L1.5,1.2 L1.1,6.2 L4.3,7 Q4.9,7.8 4.3,8.6 L1,8.4 L0.6,9.5 L0,9.5 L-0.6,9.5 L-1,8.4 L-4.3,8.6 Q-4.9,7.8 -4.3,7 L-1.1,6.2 L-1.5,1.2 L-10.4,0.4 Q-11.4,-0.7 -10.4,-1.9 L-1.5,-2.7 L-1.5,-6.6 Q-1.4,-9.2 0,-9.6 Z M-2.6,-10.6 L2.6,-10.6 L2.6,-10 L-2.6,-10 Z',
    /* Шахед: трикутне крило з кілями на кінцях, гвинт позаду */
    shahed: 'M0,-10.6 Q1.5,-9.8 1.8,-6.2 L2.1,-3.2 L8.9,6 L9.5,5.4 L9.5,9.2 L8.5,9.2 L8.5,8 L2,6.5 L1.6,8.3 L0,8.3 L-1.6,8.3 L-2,6.5 L-8.5,8 L-8.5,9.2 L-9.5,9.2 L-9.5,5.4 L-8.9,6 L-2.1,-3.2 L-1.8,-6.2 Q-1.5,-9.8 0,-10.6 Z M-3.6,9.1 L3.6,9.1 L3.6,10 L-3.6,10 Z',
    /* реактивний Шахед: вужче стрілоподібне крило, двигун на спині і факел */
    jetshahed: 'M0,-11.6 Q1.3,-10.6 1.6,-7.2 L1.9,-3.6 L7.7,4 L8.3,3.4 L8.3,7 L7.4,7 L7.4,5.9 L2.2,4.9 L1.9,7.2 L0,7.2 L-1.9,7.2 L-2.2,4.9 L-7.4,5.9 L-7.4,7 L-8.3,7 L-8.3,3.4 L-7.7,4 L-1.9,-3.6 L-1.6,-7.2 Q-1.3,-10.6 0,-11.6 Z M-1.5,7.9 L1.5,7.9 L0.7,10 L0,12 L-0.7,10 Z',
    /* балістична ракета: оживальний ніс, корпус, чотири стабілізатори */
    missile: 'M0,-11.6 Q1.7,-9.2 1.8,-5.6 L1.8,4.8 L5.2,8.8 L5.2,10 L1.8,8.8 L1.3,10.6 L0,10.6 L-1.3,10.6 L-1.8,8.8 L-5.2,10 L-5.2,8.8 L-1.8,4.8 L-1.8,-5.6 Q-1.7,-9.2 0,-11.6 Z',
    /* крилата ракета: корпус, пряме крило посередині, хвіст, двигун під корпусом */
    cruise: 'M0,-11.6 Q1.4,-11 1.4,-8.6 L1.4,-1.9 L9.2,0.7 L9.2,2.2 L1.4,1.6 L1.4,6.4 L4.3,8.4 L4.3,9.7 L1.2,9.1 L0.9,10.7 L0,10.7 L-0.9,10.7 L-1.2,9.1 L-4.3,9.7 L-4.3,8.4 L-1.4,6.4 L-1.4,1.6 L-9.2,2.2 L-9.2,0.7 L-1.4,-1.9 L-1.4,-8.6 Q-1.4,-11 0,-11.6 Z',
    /* літак: ніс із ліхтарем, напливи, стрілоподібне крило, стабілізатор, сопла */
    plane: 'M0,-11.7 Q1.1,-9.8 1.3,-6.8 L1.6,-4.6 L2.7,-3.2 L3.1,-0.6 L9.8,4.3 L9.8,5.7 L3.5,5.2 L3.3,6.7 L6.2,9.2 L6.2,10.4 L2.4,9.9 L2.2,11.2 L0.5,11.2 L0.5,9.9 L0,9.9 L-0.5,9.9 L-0.5,11.2 L-2.2,11.2 L-2.4,9.9 L-6.2,10.4 L-6.2,9.2 L-3.3,6.7 L-3.5,5.2 L-9.8,5.7 L-9.8,4.3 L-3.1,-0.6 L-2.7,-3.2 L-1.6,-4.6 L-1.3,-6.8 Q-1.1,-9.8 0,-11.7 Z',
    /* КАБ: бомба з розкладним крилом і хрестоподібним хвостом */
    kab: 'M0,-9.2 Q2.3,-7.2 2.4,-4.2 L2.4,-1.7 L8.2,-0.5 L8.2,1 L2.4,1.4 L2.4,4.4 L4.8,7 L4.8,8.4 L1.7,7.6 L1.7,8.8 L0,8.8 L-1.7,8.8 L-1.7,7.6 L-4.8,8.4 L-4.8,7 L-2.4,4.4 L-2.4,1.4 L-8.2,1 L-8.2,-0.5 L-2.4,-1.7 L-2.4,-4.2 Q-2.3,-7.2 0,-9.2 Z',
    /* FPV: квадрокоптер — рама хрестом, чотири гвинти, корпус із камерою */
    fpv: 'M-6.2,-5 L-5,-6.2 L6.2,5 L5,6.2 Z M5,-6.2 L6.2,-5 L-5,6.2 L-6.2,5 Z M0,-6.4 L1.9,-4.4 L2.3,-1 L2.3,3.6 L-2.3,3.6 L-2.3,-1 L-1.9,-4.4 Z M-8.8,-5.8 a3,3 0 1,0 6,0 a3,3 0 1,0 -6,0 Z M2.8,-5.8 a3,3 0 1,0 6,0 a3,3 0 1,0 -6,0 Z M-8.8,5.8 a3,3 0 1,0 6,0 a3,3 0 1,0 -6,0 Z M2.8,5.8 a3,3 0 1,0 6,0 a3,3 0 1,0 -6,0 Z'
  };
  /* Тонкі лінії поверх силуету: ліхтар, стики корпусу, елерони, втулки гвинтів. */
  var GLYPH_DETAIL = {
    uav: 'M-0.9,-5 a0.9,0.9 0 1,0 1.8,0 a0.9,0.9 0 1,0 -1.8,0 Z M4,-0.3 L9.6,-0.3 M1.5,-2.7 L1.5,1.2 M1.6,7.7 L4,7.9 M-4,-0.3 L-9.6,-0.3 M-1.5,-2.7 L-1.5,1.2 M-1.6,7.7 L-4,7.9',
    shahed: 'M1.8,-6.2 L1.7,6.4 M3.4,5.4 L8,6.5 M8.9,6 L8.9,8.1 M-1.8,-6.2 L-1.7,6.4 M-3.4,5.4 L-8,6.5 M-8.9,6 L-8.9,8.1 M-1.1,-7.6 L1.1,-7.6',
    jetshahed: 'M1.1,0.6 L1.1,7 M3,4 L7,4.9 M7.7,4 L7.7,5.9 M-1.1,0.6 L-1.1,7 M-3,4 L-7,4.9 M-7.7,4 L-7.7,5.9 M-1.1,0.6 Q0,-0.6 1.1,0.6 M-1,-8.4 L1,-8.4',
    missile: 'M-1.8,-5.6 L1.8,-5.6 M-1.8,-4.6 L1.8,-4.6 M-1.8,2.6 L1.8,2.6 M0,4.8 L0,10.4 M-1.3,8.9 L1.3,8.9 M-0.9,-8.6 L0.9,-8.6',
    cruise: 'M-1.4,-8.6 L1.4,-8.6 M-1.4,-1.9 L1.4,-1.9 M-1.4,1.6 L1.4,1.6 M-0.7,3.4 L-0.7,6.6 Q0,7.4 0.7,6.6 L0.7,3.4 Z M-1.2,9.1 L1.2,9.1 M3.4,0.9 L8.6,1.6 M-3.4,0.9 L-8.6,1.6',
    plane: 'M-0.8,-7.4 Q0,-9.4 0.8,-7.4 L0.8,-4.9 Q0,-4.2 -0.8,-4.9 Z M2.3,5.3 L2.7,9.2 M4.4,3.4 L9.2,5 M1.3,-0.4 L1.3,9.8 M1.9,-3.4 L2.4,-0.8 M-2.3,5.3 L-2.7,9.2 M-4.4,3.4 L-9.2,5 M-1.3,-0.4 L-1.3,9.8 M-1.9,-3.4 L-2.4,-0.8 M0,-11.7 L0,-9.6',
    kab: 'M-1.9,-6.4 L1.9,-6.4 M-2.4,-2.6 L2.4,-2.6 M-2.4,2.2 L2.4,2.2 M0,4.4 L0,8.6 M-0.8,-8.2 L0.8,-8.2 M3.4,0.3 L7.6,0.3 M-3.4,0.3 L-7.6,0.3',
    fpv: 'M-6.6,-5.8 a0.8,0.8 0 1,0 1.6,0 a0.8,0.8 0 1,0 -1.6,0 Z M-7.9,-3.6999999999999997 L-3.6999999999999997,-7.9 M5,-5.8 a0.8,0.8 0 1,0 1.6,0 a0.8,0.8 0 1,0 -1.6,0 Z M3.6999999999999997,-3.6999999999999997 L7.9,-7.9 M-6.6,5.8 a0.8,0.8 0 1,0 1.6,0 a0.8,0.8 0 1,0 -1.6,0 Z M-7.9,7.9 L-3.6999999999999997,3.6999999999999997 M5,5.8 a0.8,0.8 0 1,0 1.6,0 a0.8,0.8 0 1,0 -1.6,0 Z M3.6999999999999997,7.9 L7.9,3.6999999999999997 M-0.8,-4 a0.8,0.8 0 1,0 1.6,0 a0.8,0.8 0 1,0 -1.6,0 Z'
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
  var ATTR = '';   // власник 2026-12-05: без підпису джерела під картою (він сам вирішить, де це написати)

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
        fill: style.fill, glyph: style.glyph, d: GLYPH[style.glyph], detail: GLYPH_DETAIL[style.glyph],
        name: name, title: tooltip(name, speed, formatKyiv(seenMs)),
        speed: speed, seenMs: seenMs, hasBearing: asNumber(item.bearing) != null,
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
      seen[key] = { glyph: t.glyph, d: t.d, detail: t.detail, fill: t.fill, label: t.typeLabel || 'Ціль', count: 1 };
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
      out.push({ id: t.id, x: p.x, y: p.y, rot: rotation(t.bearing), d: t.d, detail: t.detail, fill: t.fill, title: t.title, name: t.name, typeLabel: t.typeLabel });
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
