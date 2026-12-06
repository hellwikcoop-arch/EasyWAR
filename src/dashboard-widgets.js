// Показ віджетів «Мого дашборда» й екрана каталогу «Віджети». Логіка — у dashboard-widgets-core.js.
// Плитка кожного віджета живе, доки він стоїть у розкладці: перемальовування дашборда її не скидає,
// тож музика й таймер не обриваються. Плеєр грає лише файли, які користувач сам вибрав на своєму
// комп'ютері (посилання blob: у пам'яті сторінки); у мережу нічого не йде й на диск нічого не пишеться.

import {
  NOTE_LIMIT, TIMER_MAX_MINUTES, TIMER_PRESETS, WEEKDAY_SHORT, WIDGETS,
  calendarMonth, clockView, formatSeconds, isAudioFile, isoDay, matchesWidget, newTimer, noteText, pauseTimer,
  resetTimer, shiftMonth, startTimer, stepTrack, tickTimer, timerLeft, timerMinutes, timerRunning, trackTitle,
  widgetCards, widgetCount,
} from './dashboard-widgets-core.js';

function clockWidget(el) {
  const time = el('b', { class: 'ewmw-clock-time' });
  const seconds = el('small', { class: 'ewmw-clock-seconds' });
  const date = el('p', { class: 'ewmw-clock-date' });
  const utc = el('p', { class: 'ewmw-clock-utc' });
  const tick = now => {
    const view = clockView(now);
    time.textContent = view.time;
    seconds.textContent = view.seconds;
    date.textContent = view.date;
    utc.textContent = view.utc;
  };
  return { body: [el('p', { class: 'ewmw-clock-row', role: 'timer', 'aria-label': 'Місцевий час' }, time, seconds), date, utc], tick };
}

function calendarWidget(el) {
  let shown = null;
  let today = '';
  const title = el('b', { class: 'ewmw-cal-title' });
  const grid = el('div', { class: 'ewmw-cal-grid' });
  const paint = () => {
    const model = calendarMonth(shown.year, shown.month, today);
    title.textContent = model.title;
    grid.replaceChildren(
      ...WEEKDAY_SHORT.map(day => el('span', { class: 'ewmw-cal-day', text: day })),
      ...model.weeks.flat().map(cell => (cell
        ? el('span', { class: `ewmw-cal-cell${cell.today ? ' is-today' : ''}${cell.weekend ? ' is-weekend' : ''}`, text: cell.day, 'aria-current': cell.today ? 'date' : null })
        : el('span', { class: 'ewmw-cal-cell is-blank' }))),
    );
  };
  const move = delta => { shown = shiftMonth(shown, delta); paint(); };
  const toToday = () => { const now = new Date(); shown = { year: now.getFullYear(), month: now.getMonth() }; paint(); };
  const head = el('div', { class: 'ewmw-cal-head' },
    el('button', { type: 'button', class: 'btn quiet ewmw-icon', text: '‹', 'aria-label': 'Попередній місяць', onclick: () => move(-1) }),
    title,
    el('button', { type: 'button', class: 'btn quiet ewmw-icon', text: '›', 'aria-label': 'Наступний місяць', onclick: () => move(1) }),
    el('button', { type: 'button', class: 'btn quiet ewmw-small', text: 'Сьогодні', onclick: toToday }));
  // Опівночі «сьогодні» переходить саме; якщо користувач не гортав місяць, календар іде за датою.
  const tick = now => {
    const day = isoDay(now);
    if (day === today) return;
    const followed = !shown || (today && shown.year === Number(today.slice(0, 4)) && shown.month === Number(today.slice(5, 7)) - 1);
    today = day;
    if (followed) shown = { year: now.getFullYear(), month: now.getMonth() };
    paint();
  };
  return { body: [head, grid], tick };
}

function beep() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    const context = new Context();
    const gain = context.createGain();
    gain.gain.value = 0.15;
    gain.connect(context.destination);
    [0, 0.35, 0.7].forEach(at => {
      const tone = context.createOscillator();
      tone.frequency.value = 880;
      tone.connect(gain);
      tone.start(context.currentTime + at);
      tone.stop(context.currentTime + at + 0.2);
    });
    setTimeout(() => context.close().catch(() => {}), 1500);
  } catch (error) { /* без звуку: сповіщення на екрані лишається */ }
}

function timerWidget(el, { toast }) {
  let timer = newTimer(TIMER_PRESETS[0]);
  const left = el('b', { class: 'ewmw-timer-left', role: 'timer', 'aria-label': 'Залишилось' });
  const minutes = el('input', { type: 'number', class: 'ewmw-input', min: 1, max: TIMER_MAX_MINUTES, step: 1, value: TIMER_PRESETS[0], 'aria-label': 'Хвилин' });
  const toggle = el('button', { type: 'button', class: 'btn primary ewmw-small' });
  const box = el('div', { class: 'ewmw-timer' });
  const paint = now => {
    left.textContent = formatSeconds(timerLeft(timer, now));
    toggle.textContent = timerRunning(timer) ? 'Пауза' : 'Старт';
    box.classList.toggle('is-running', timerRunning(timer));
  };
  const setMinutes = value => {
    const parsed = timerMinutes(value);
    if (parsed == null) { toast(`Вкажіть хвилини цілим числом від 1 до ${TIMER_MAX_MINUTES}.`, true); return; }
    minutes.value = parsed;
    timer = newTimer(parsed);
    box.classList.remove('is-done');
    paint(Date.now());
  };
  minutes.addEventListener('change', () => setMinutes(minutes.value));
  toggle.addEventListener('click', () => {
    const now = Date.now();
    if (timerRunning(timer)) timer = pauseTimer(timer, now);
    else {
      if (timerLeft(timer, now) <= 0) timer = resetTimer(timer);
      timer = startTimer(timer, now);
      box.classList.remove('is-done');
    }
    paint(now);
  });
  box.append(left,
    el('div', { class: 'ewmw-row' }, TIMER_PRESETS.map(value => el('button', { type: 'button', class: 'btn quiet ewmw-small', text: `${value} хв`, onclick: () => setMinutes(value) }))),
    el('div', { class: 'ewmw-row' }, el('label', { class: 'ewmw-field' }, el('span', { text: 'Хвилин' }), minutes), toggle,
      el('button', { type: 'button', class: 'btn quiet ewmw-small', text: 'Скинути', onclick: () => { timer = resetTimer(timer); box.classList.remove('is-done'); paint(Date.now()); } })));
  const tick = date => {
    const now = date.getTime();
    const step = tickTimer(timer, now);
    timer = step.timer;
    if (step.done) {
      box.classList.add('is-done');
      toast('Таймер: час вийшов.');
      beep();
    }
    paint(now);
  };
  return { body: [box], tick };
}

function noteWidget(el, { instance, onNote }) {
  const area = el('textarea', { class: 'ewmw-note', maxlength: NOTE_LIMIT, rows: 3, placeholder: 'Короткий запис…', 'aria-label': 'Нотатка' });
  const counter = el('small', { class: 'ewmw-note-count' });
  let saved = noteText(instance);
  const count = () => { counter.textContent = `${area.value.length} / ${NOTE_LIMIT}`; };
  area.value = saved;
  area.addEventListener('input', count);
  area.addEventListener('change', () => {
    if (area.value === saved) return;
    saved = area.value;
    onNote(instance.id, area.value);
  });
  count();
  // Нотатку могли змінити в іншому вікні: підхоплюємо, якщо тут її саме не редагують.
  const sync = next => {
    const text = noteText(next);
    if (text === saved || document.activeElement === area) return;
    saved = text;
    area.value = text;
    count();
  };
  return { body: [area, counter], sync };
}

function playerWidget(el, { toast }) {
  const audio = new Audio();
  audio.preload = 'metadata';
  let tracks = [];
  let current = -1;
  const picker = el('input', { type: 'file', accept: 'audio/*', multiple: true, hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  const now = el('b', { class: 'ewmw-player-now', text: 'Файли не вибрано' });
  const play = el('button', { type: 'button', class: 'btn primary ewmw-icon', text: '▶', 'aria-label': 'Грати', disabled: true });
  const prev = el('button', { type: 'button', class: 'btn quiet ewmw-icon', text: '⏮', 'aria-label': 'Попередня доріжка', disabled: true });
  const next = el('button', { type: 'button', class: 'btn quiet ewmw-icon', text: '⏭', 'aria-label': 'Наступна доріжка', disabled: true });
  const seek = el('input', { type: 'range', class: 'ewmw-seek', min: 0, max: 0, step: 1, value: 0, 'aria-label': 'Позиція', disabled: true });
  const time = el('small', { class: 'ewmw-player-time', text: '0:00 / 0:00' });
  const volume = el('input', { type: 'range', class: 'ewmw-volume', min: 0, max: 100, step: 1, value: 80, 'aria-label': 'Гучність' });
  const list = el('ol', { class: 'ewmw-tracks' });
  const clear = el('button', { type: 'button', class: 'btn quiet ewmw-small', text: 'Очистити', disabled: true });
  audio.volume = 0.8;

  const paintList = () => {
    list.replaceChildren(...tracks.map((track, index) => el('li', {},
      el('button', { type: 'button', class: `ewmw-track${index === current ? ' is-current' : ''}`, title: track.title, text: track.title, 'aria-current': index === current ? 'true' : null, onclick: () => start(index) }))));
    list.hidden = !tracks.length;
  };
  const paint = () => {
    const has = tracks.length > 0;
    for (const button of [play, prev, next, clear]) button.disabled = !has;
    seek.disabled = !has;
    now.textContent = current >= 0 ? tracks[current].title : has ? 'Виберіть доріжку' : 'Файли не вибрано';
    play.textContent = audio.paused ? '▶' : '⏸';
    play.setAttribute('aria-label', audio.paused ? 'Грати' : 'Пауза');
  };
  const paintTime = () => {
    const length = Number.isFinite(audio.duration) ? audio.duration : 0;
    seek.max = Math.floor(length);
    if (document.activeElement !== seek) seek.value = Math.floor(audio.currentTime || 0);
    time.textContent = `${formatSeconds(audio.currentTime)} / ${formatSeconds(length)}`;
  };
  function start(index) {
    if (index < 0 || index >= tracks.length) return;
    current = index;
    audio.src = tracks[index].url;
    audio.play().catch(() => toast(`Не вдалося відтворити «${tracks[index].title}».`, true));
    paintList();
    paint();
  }
  const dispose = () => {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    for (const track of tracks) URL.revokeObjectURL(track.url);
    tracks = [];
    current = -1;
  };

  picker.addEventListener('change', () => {
    const files = [...picker.files];
    const added = files.filter(isAudioFile).map(file => ({ title: trackTitle(file.name), url: URL.createObjectURL(file) }));
    picker.value = '';
    if (added.length < files.length) toast(added.length ? 'Частину файлів пропущено: це не аудіо.' : 'Серед вибраних файлів немає аудіо.', true);
    if (!added.length) return;
    const first = tracks.length;
    tracks = [...tracks, ...added];
    if (current < 0) start(first); else { paintList(); paint(); }
  });
  play.addEventListener('click', () => {
    if (current < 0) start(0);
    else if (audio.paused) audio.play().catch(() => toast('Не вдалося відтворити доріжку.', true));
    else audio.pause();
  });
  prev.addEventListener('click', () => start(stepTrack(current, tracks.length, -1)));
  next.addEventListener('click', () => start(stepTrack(current, tracks.length, 1)));
  clear.addEventListener('click', () => { dispose(); paintList(); paint(); paintTime(); });
  seek.addEventListener('change', () => { audio.currentTime = Number(seek.value) || 0; });
  volume.addEventListener('input', () => { audio.volume = Number(volume.value) / 100; });
  for (const name of ['play', 'pause']) audio.addEventListener(name, paint);
  for (const name of ['timeupdate', 'loadedmetadata', 'emptied']) audio.addEventListener(name, paintTime);
  // Після останньої доріжки плеєр зупиняється, а не ходить по колу без кінця.
  audio.addEventListener('ended', () => { if (current + 1 < tracks.length) start(current + 1); else paint(); });
  audio.addEventListener('error', () => { if (audio.src && current >= 0) toast(`Файл «${tracks[current]?.title || ''}» не відтворюється.`, true); });
  paintList();

  return {
    body: [picker,
      el('div', { class: 'ewmw-player-main' }, now,
        el('div', { class: 'ewmw-row' }, prev, play, next, seek, time),
        el('div', { class: 'ewmw-row' },
          el('button', { type: 'button', class: 'btn quiet ewmw-small', text: 'Вибрати файли', 'data-action': 'pick-audio', onclick: () => picker.click() }), clear,
          el('label', { class: 'ewmw-field' }, el('span', { text: 'Гучність' }), volume)),
        el('p', { class: 'ewmw-hint', text: 'Грає лише файли з цього комп’ютера. Список не зберігається після закриття вікна.' })),
      list],
    dispose,
  };
}

const BUILDERS = { clock: clockWidget, calendar: calendarWidget, player: playerWidget, timer: timerWidget, note: noteWidget };

/**
 * Дошка віджетів над картками модулів. `render(layout)` повертає вузол (або `null`, якщо віджетів немає);
 * `render(null)` прибирає все (вихід із профілю): музика зупиняється, посилання на файли звільняються.
 */
export function createWidgetBoard({ el, toast, onRemove, onNote }) {
  const live = new Map();
  const board = el('section', { class: 'ewmw-board', 'aria-label': 'Віджети' });
  let timerId = null;
  const tickAll = () => { const now = new Date(); for (const item of live.values()) item.tick?.(now); };

  function build(instance, widget) {
    const parts = BUILDERS[widget.kind](el, { instance, toast, onNote });
    const node = el('article', { class: `ewmw-tile${widget.wide ? ' is-wide' : ''}`, 'data-widget': widget.kind, 'data-instance-id': instance.id },
      el('header', { class: 'ewmw-head' }, el('h3', { text: widget.title }),
        el('button', { type: 'button', class: 'ewmw-remove', text: '×', title: 'Прибрати віджет', 'aria-label': `Прибрати віджет «${widget.title}»`, onclick: () => onRemove(instance.id, widget) })),
      el('div', { class: 'ewmw-body' }, parts.body));
    return { node, ...parts };
  }

  function render(layout) {
    const cards = widgetCards(layout);
    const keys = new Set(cards.map(card => `${layout.profileId}\u0000${card.instance.id}`));
    for (const [key, item] of live) {
      if (keys.has(key)) continue;
      item.dispose?.();
      live.delete(key);
    }
    for (const { instance, widget } of cards) {
      const key = `${layout.profileId}\u0000${instance.id}`;
      if (!live.has(key)) live.set(key, build(instance, widget));
      live.get(key).sync?.(instance);
    }
    if (live.size && timerId == null) timerId = setInterval(tickAll, 1000);
    if (!live.size && timerId != null) { clearInterval(timerId); timerId = null; }
    if (!cards.length) { board.replaceChildren(); return null; }
    const nodes = cards.map(card => live.get(`${layout.profileId}\u0000${card.instance.id}`).node);
    // Ті самі вузли в тому самому порядку не чіпаємо: інакше поле нотатки втратило б фокус.
    if (nodes.length !== board.children.length || nodes.some((node, index) => board.children[index] !== node)) board.replaceChildren(...nodes);
    tickAll();
    return board;
  }

  return { render };
}

/** Вміст екрана «Віджети» в діалозі каталогу: пошук і картки з кнопкою «Додати». */
export function widgetCatalogPanel({ el, layout, onAdd }) {
  const search = el('input', { type: 'search', class: 'ewmc-search', placeholder: 'Пошук віджета…', 'aria-label': 'Пошук у каталозі віджетів' });
  const list = el('div', { class: 'ewmc-catalog-grid' });
  const paint = () => {
    const filtered = WIDGETS.filter(widget => matchesWidget(widget, search.value));
    list.replaceChildren(...filtered.map(widget => {
      const placed = widgetCount(layout(), widget.kind);
      return el('article', { class: 'ewmc-catalog-card ewmw-card', 'data-widget': widget.kind },
        el('h3', { text: widget.title }),
        el('p', { text: widget.summary }),
        el('small', { class: 'ewmw-placed', text: placed ? `На дашборді: ${placed}` : 'Ще не додано' }),
        el('button', { type: 'button', class: 'btn primary', text: 'Додати на дашборд', 'data-action': 'add-widget', onclick: async () => { await onAdd(widget); paint(); } }));
    }));
    if (!filtered.length) list.append(el('p', { class: 'ewmc-empty', text: 'За цим запитом віджетів не знайдено.' }));
  };
  search.addEventListener('input', paint);
  paint();
  return { nodes: [el('div', { class: 'ewmc-catalog-tools' }, search), list], focus: () => search.focus() };
}
