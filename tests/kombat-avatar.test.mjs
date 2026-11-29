import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  AVATAR_BUDGET_BYTES, AVATAR_CLIPS, EASTER_IDLE_MS, SORTIE_EVENT,
  clipForTrigger, createAvatarDirector, idleClipFor, motionDisabled, personaFor, sortieTrigger,
} from '../src/assistant/kombat-avatar-core.js';

test('образ за модулем: пілот для ПС і АА, ДШВ, РВ, парадна для ПВК, жест для решти', () => {
  assert.equal(personaFor('air'), 'pilot');
  assert.equal(personaFor('army'), 'pilot');
  assert.equal(personaFor('dshv'), 'dshv');
  assert.equal(personaFor('rocket'), 'rocket');
  assert.equal(personaFor('pvk'), 'dress');
  assert.equal(personaFor('artillery'), 'boss');
  assert.equal(personaFor(''), 'boss');
  assert.equal(personaFor(undefined), 'boss');
  assert.equal(personaFor('air', true), 'strategy');
  assert.equal(personaFor('pvk', true), 'strategy');
  assert.equal(personaFor('', true), 'boss');
  assert.equal(idleClipFor('boss'), 'idle');
  assert.equal(idleClipFor('dress'), 'dress-idle');
  assert.equal(idleClipFor('nope'), 'idle');
});

test('репліки: вітання на появі, політ, пасхалка, німий жест у спокої', () => {
  assert.equal(clipForTrigger('show', 'pilot'), 'greet');
  assert.equal(clipForTrigger('flight', 'rocket'), 'flight');
  assert.equal(clipForTrigger('easter', 'boss'), 'dress');
  assert.equal(clipForTrigger('idle', 'dshv'), 'dshv');
  assert.equal(clipForTrigger('idle', 'boss'), 'idle');
  assert.equal(clipForTrigger('other', 'pilot'), null);
  assert.equal(AVATAR_CLIPS.greet.caption, 'Ну що, почнем?');
  assert.match(AVATAR_CLIPS.flight.caption, /політ завершили/);
  assert.match(AVATAR_CLIPS.dress.caption, /форму прасував/);
  assert.equal(AVATAR_CLIPS.greet.audio, true);
  assert.equal(AVATAR_CLIPS.idle.audio, false);
  assert.equal(AVATAR_CLIPS.idle.loop, true);
  assert.equal(AVATAR_CLIPS.flight.loop, false);
});

test('подія вильоту приймає лише ПС і армійську авіацію з доданими рядками', () => {
  assert.equal(SORTIE_EVENT, 'ew:sortie-added');
  assert.equal(sortieTrigger({ branch: 'air', count: 2 }), 'flight');
  assert.equal(sortieTrigger({ branch: 'army', count: 1 }), 'flight');
  assert.equal(sortieTrigger({ branch: 'rocket', count: 3 }), null);
  assert.equal(sortieTrigger({ branch: 'air', count: 0 }), null);
  assert.equal(sortieTrigger({ branch: 'air' }), null);
  assert.equal(sortieTrigger(null), null);
});

test('рух вимкнено системним зменшенням або перемикачем лаунчера чи модуля', () => {
  assert.equal(motionDisabled({}), false);
  assert.equal(motionDisabled({ reduced: true }), true);
  assert.equal(motionDisabled({ rootMotion: 'off' }), true);
  assert.equal(motionDisabled({ moduleMotion: 'off' }), true);
  assert.equal(motionDisabled({ rootMotion: 'on', moduleMotion: 'on' }), false);
});

test('поява кнопки грає вітання один раз, далі — жест спокою', () => {
  let clock = 1000;
  const director = createAvatarDirector({ now: () => clock });
  assert.equal(director.setAssistant(true).clip, 'greet');
  assert.equal(director.setAssistant(true).mode, 'line');
  assert.equal(director.onLineEnded().clip, 'idle');
  assert.equal(director.onLineEnded().mode, 'idle');
  clock = 2000;
  assert.equal(director.setAssistant(false).visible, false);
  assert.equal(director.setAssistant(true).clip, 'greet');
});

test('вимкнений рух лишає кадр і не запускає репліки', () => {
  const director = createAvatarDirector({ now: () => 0 });
  director.setMotionOff(true);
  const still = director.setAssistant(true);
  assert.equal(still.still, true);
  assert.equal(still.mode, 'still');
  assert.equal(still.clip, 'idle');
  assert.equal(director.onSortie({ branch: 'air', count: 1 }), null);
  assert.equal(director.tick(EASTER_IDLE_MS + 1), null);
});

test('виліт перебиває спокій, чужа подія й закрита панель — ні', () => {
  const director = createAvatarDirector({ now: () => 0 });
  director.setAssistant(true);
  director.onLineEnded();
  assert.equal(director.onSortie({ branch: 'rocket', count: 1 }), null);
  assert.equal(director.snapshot().clip, 'idle');
  assert.equal(director.onSortie({ branch: 'air', count: 1 }).clip, 'flight');
  director.setPanelOpen(true);
  assert.equal(director.snapshot().visible, false);
  assert.equal(director.onSortie({ branch: 'army', count: 4 }), null);
  const back = director.setPanelOpen(false);
  assert.equal(back.clip, 'idle');
  assert.equal(back.mode, 'idle');
});

test('зміна модуля під час репліки не обриває її, у спокої міняє образ', () => {
  const director = createAvatarDirector({ now: () => 0 });
  director.setAssistant(true);
  director.setPersona('pilot');
  assert.equal(director.snapshot().clip, 'greet');
  assert.equal(director.onLineEnded().clip, 'pilot');
  director.setPersona('dshv');
  assert.equal(director.snapshot().clip, 'dshv');
  director.setPersona('nope');
  assert.equal(director.snapshot().clip, 'idle');
});

test('пасхалка парадної форми один раз після мовчання і не під час репліки', () => {
  let clock = 0;
  const director = createAvatarDirector({ now: () => clock, idleMs: 45000 });
  director.setAssistant(true);
  assert.equal(director.tick(1000), null);
  director.onLineEnded();
  assert.equal(director.tick(44999), null);
  const egg = director.tick(45000);
  assert.equal(egg.clip, 'dress');
  assert.match(egg.caption, /прасував/);
  director.onLineEnded();
  clock = 90000;
  assert.equal(director.tick(clock + 45000), null);
  assert.equal(director.snapshot().clip, 'idle');
});

test('сховати аватар прибирає ролик, нова сесія знову вітається', () => {
  const director = createAvatarDirector({ now: () => 0 });
  director.setAssistant(true);
  assert.equal(director.setHidden(true).visible, false);
  assert.equal(director.onSortie({ branch: 'air', count: 1 }), null);
  // Вітання вже почалося, тож після повернення аватара лишається спокій, а не повтор репліки.
  assert.equal(director.setHidden(false).clip, 'idle');
  director.reset();
  assert.equal(director.snapshot().visible, false);
  assert.equal(director.setAssistant(true).clip, 'greet');
});

test('подія вильоту вшита лише в додавання запису ПС', () => {
  const air = readFileSync(new URL('../src/air.html', import.meta.url), 'utf8');
  const rocket = readFileSync(new URL('../src/rocket.html', import.meta.url), 'utf8');
  assert.equal(air.split(SORTIE_EVENT).length - 1, 1);
  assert.equal(rocket.includes(SORTIE_EVENT), false);
  assert.match(air, /new CustomEvent\('ew:sortie-added', \{ detail: \{ branch, count: n \} \}\)/);
  assert.ok(AVATAR_BUDGET_BYTES >= 6 * 1024 * 1024);
});
