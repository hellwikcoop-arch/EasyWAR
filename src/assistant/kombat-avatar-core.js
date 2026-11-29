// Відеоаватар КОМБАТА: чистий вибір образу й репліки. Без DOM, мережі й сховища.
// Ролики лежать у assets/avatar/ і зібрані з наданих дублів (один дубль на репліку):
// idle — v5 (жест «презентую»; v7 і v8 тихші дублі), greet — v4 (v6 кліпує пік),
// flight — v2 (v3 дубль), dress — v1, образи модулів — німі фрагменти v4 і v1.

export const SORTIE_EVENT = 'ew:sortie-added';

/** Мовчання перед пасхалкою парадної форми. Один раз за вхід у профіль. */
export const EASTER_IDLE_MS = 45000;

/** Сума mp4 має лишатися малою: орієнтир стиснення, його перевіряє тест. */
export const AVATAR_BUDGET_BYTES = 6 * 1024 * 1024;

export const AVATAR_CLIPS = Object.freeze({
  idle: { file: 'idle.mp4', poster: 'idle.jpg', loop: true, audio: false, caption: '' },
  greet: { file: 'greet.mp4', poster: 'greet.jpg', loop: false, audio: true, caption: 'Ну що, почнем?' },
  flight: {
    file: 'flight.mp4', poster: 'flight.jpg', loop: false, audio: true,
    caption: 'Ну що, політ завершили? Тепер журнал. Час посадки пам’ятаєш? Запишімо, поки свіжий. Є. Тепер можна і кави.',
  },
  dress: {
    file: 'dress.mp4', poster: 'dress.jpg', loop: false, audio: true,
    caption: 'Що, опять в трусіках? А я для тебе форму прасував.',
  },
  'dress-idle': { file: 'dress-idle.mp4', poster: 'dress-idle.jpg', loop: true, audio: false, caption: '' },
  pilot: { file: 'pilot.mp4', poster: 'pilot.jpg', loop: true, audio: false, caption: '' },
  dshv: { file: 'dshv.mp4', poster: 'dshv.jpg', loop: true, audio: false, caption: '' },
  rocket: { file: 'rocket.mp4', poster: 'rocket.jpg', loop: true, audio: false, caption: '' },
  strategy: { file: 'strategy.mp4', poster: 'strategy.jpg', loop: true, audio: false, caption: '' },
});

const IDLE_BY_PERSONA = Object.freeze({
  boss: 'idle',
  pilot: 'pilot',
  dshv: 'dshv',
  rocket: 'rocket',
  dress: 'dress-idle',
  strategy: 'strategy',
});

/** Образ за відкритим модулем. Невідомий модуль і стартовий екран — жест «презентую». Довідник — лектор. */
export function personaFor(branch, referenceOpen = false) {
  const known = branch === 'air' || branch === 'army' ? 'pilot'
    : branch === 'dshv' ? 'dshv'
      : branch === 'rocket' ? 'rocket'
        : branch === 'pvk' ? 'dress'
          : 'boss';
  return referenceOpen === true && known !== 'boss' ? 'strategy' : known;
}

export function idleClipFor(persona) {
  return Object.prototype.hasOwnProperty.call(IDLE_BY_PERSONA, persona) ? IDLE_BY_PERSONA[persona] : 'idle';
}

export function clipForTrigger(trigger, persona) {
  if (trigger === 'show') return 'greet';
  if (trigger === 'flight') return 'flight';
  if (trigger === 'easter') return 'dress';
  if (trigger === 'idle') return idleClipFor(persona);
  return null;
}

/**
 * Подія успішного внесення вильоту. Її шле air.html після addSelected
 * (іншого сигналу «виліт записано» в модулі немає). РВ і чужі detail ігноруються.
 */
export function sortieTrigger(detail) {
  if (!detail || typeof detail !== 'object') return null;
  const { branch, count } = detail;
  if ((branch === 'air' || branch === 'army') && Number.isFinite(count) && count > 0) return 'flight';
  return null;
}

/** Системне «зменшити рух» або перемикач «Анімації» (на лаунчері чи в модулі). */
export function motionDisabled({ reduced = false, rootMotion = '', moduleMotion = '' } = {}) {
  return reduced === true || rootMotion === 'off' || moduleMotion === 'off';
}

/**
 * Що показувати. Репліка не перебиває сама себе зміною модуля.
 * Панель помічника ховає ролик: у панелі вже є портрет. Вимкнений рух лишає кадр.
 */
export function createAvatarDirector({ idleMs = EASTER_IDLE_MS, now = () => 0 } = {}) {
  let assistant = false;
  let hidden = false;
  let panelOpen = false;
  let motionOff = false;
  let persona = 'boss';
  let greeted = false;
  let easterPlayed = false;
  let idleSince = null;
  let mode = 'off';
  let clip = null;

  function visible() {
    return assistant && !hidden && !panelOpen;
  }

  function snapshot() {
    const meta = clip ? AVATAR_CLIPS[clip] : null;
    return {
      visible: visible(),
      persona,
      mode,
      clip,
      caption: mode === 'line' && meta ? meta.caption : '',
      loop: mode === 'idle',
      still: mode === 'still',
      audio: mode === 'line' && Boolean(meta?.audio),
    };
  }

  function showStill() {
    mode = 'still';
    clip = idleClipFor(persona);
    idleSince = null;
    return snapshot();
  }

  function showIdle() {
    mode = 'idle';
    clip = idleClipFor(persona);
    idleSince = now();
    return snapshot();
  }

  function playLine(id) {
    mode = 'line';
    clip = id;
    idleSince = null;
    return snapshot();
  }

  function conceal() {
    mode = 'off';
    clip = null;
    idleSince = null;
    return snapshot();
  }

  function sync() {
    if (!visible()) return conceal();
    if (motionOff) {
      greeted = true;
      return showStill();
    }
    if (!greeted) {
      greeted = true;
      return playLine('greet');
    }
    if (mode === 'line') return snapshot();
    return showIdle();
  }

  return {
    snapshot,
    setAssistant(on) {
      const next = Boolean(on);
      if (!next) {
        assistant = false;
        greeted = false;
        easterPlayed = false;
        return conceal();
      }
      assistant = true;
      return sync();
    },
    setHidden(value) {
      hidden = Boolean(value);
      return sync();
    },
    setPanelOpen(open) {
      panelOpen = Boolean(open);
      return sync();
    },
    setMotionOff(value) {
      const next = Boolean(value);
      if (next === motionOff) return snapshot();
      motionOff = next;
      return sync();
    },
    setPersona(next) {
      const personaNext = Object.prototype.hasOwnProperty.call(IDLE_BY_PERSONA, next) ? next : 'boss';
      if (personaNext === persona) return snapshot();
      persona = personaNext;
      if (mode === 'line') return snapshot();
      return sync();
    },
    onSortie(detail) {
      if (sortieTrigger(detail) !== 'flight') return null;
      if (!visible() || motionOff) return null;
      greeted = true;
      return playLine('flight');
    },
    onLineEnded() {
      if (mode !== 'line') return snapshot();
      return showIdle();
    },
    tick(at = now()) {
      if (mode !== 'idle' || easterPlayed || idleSince == null || at - idleSince < idleMs) return null;
      easterPlayed = true;
      return playLine('dress');
    },
    reset() {
      assistant = false;
      hidden = false;
      panelOpen = false;
      motionOff = false;
      persona = 'boss';
      greeted = false;
      easterPlayed = false;
      return conceal();
    },
  };
}
