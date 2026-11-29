import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { AVATAR_BUDGET_BYTES, AVATAR_CLIPS } from '../src/assistant/kombat-avatar-core.js';

const root = new URL('../src/assistant/assets/avatar/', import.meta.url);

test('ролики аватара локальні, в межах бюджету й без звуку там, де він не потрібен', () => {
  let videoBytes = 0;
  const seen = new Set();
  for (const [id, clip] of Object.entries(AVATAR_CLIPS)) {
    assert.equal(seen.has(clip.file), false, `${id} ділить файл із іншим кліпом`);
    seen.add(clip.file);
    const video = readFileSync(new URL(clip.file, root));
    const poster = readFileSync(new URL(clip.poster, root));
    assert.equal(video.subarray(4, 8).toString('ascii'), 'ftyp', `${clip.file} є mp4`);
    assert.equal(poster[0], 0xff, `${clip.poster} є jpeg`);
    assert.equal(poster[1], 0xd8);
    assert.ok(video.length > 1024 && poster.length > 1024, `${id} не порожній`);
    const audio = video.includes(Buffer.from('mp4a'));
    assert.equal(audio, clip.audio, `${id}: звук ${clip.audio ? 'має' : 'не має'} бути в файлі`);
    videoBytes += video.length;
    assert.equal(statSync(new URL(clip.file, root)).size, video.length);
  }
  assert.ok(videoBytes <= AVATAR_BUDGET_BYTES, `mp4 ${videoBytes} байт понад бюджет ${AVATAR_BUDGET_BYTES}`);
  assert.equal(Object.keys(AVATAR_CLIPS).length, 9);
});
