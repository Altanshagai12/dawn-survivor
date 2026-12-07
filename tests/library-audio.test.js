import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MUSIC_STINGS, MUSIC_TRACKS, SOUND_CUES, normalizeBank } from '../src/audio/soundBank.js';
import { concat, mix, resample, soundSpan, trimSilence } from '../scripts/audio/library-dsp.mjs';
import { CUES, MUSIC, SOURCES, STINGS } from '../scripts/audio/library-picks.mjs';
import { readWav } from '../scripts/audio/suno-dsp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/audio/bank.json'), 'utf8'));
const local = (url) => path.join(ROOT, url.replace(/^\.\//, '').replace(/\?.*$/, ''));
const fileHash = (url) => crypto.createHash('sha1').update(fs.readFileSync(local(url))).digest('hex').slice(0, 8);

test('every sound the game knows has a file, and every file is the one its URL names', () => {
  assert.deepEqual(Object.keys(bank.cues).sort(), Object.keys(SOUND_CUES).sort(), 'every cue is in the bank');
  assert.deepEqual(Object.keys(bank.music).sort(), Object.keys(MUSIC_TRACKS).sort());
  assert.deepEqual(Object.keys(bank.stings).sort(), Object.keys(MUSIC_STINGS).sort());
  assert.deepEqual(normalizeBank(bank), bank, 'the game keeps the whole bank');
  const urls = [...Object.values(bank.cues).flat(), ...Object.values(bank.music).map((entry) => entry.file),
    ...Object.values(bank.stings).map((entry) => entry.file)];
  for (const url of urls) {
    assert.ok(fs.existsSync(local(url)), `${url} exists`);
    assert.equal(url.split('?v=')[1], fileHash(url), `${url}: the hash in the URL matches the file`);
  }
  const listed = new Set(urls.map((url) => path.basename(local(url))));
  for (const dir of ['sfx', 'music']) {
    for (const name of fs.readdirSync(path.join(ROOT, 'assets/audio', dir))) assert.ok(listed.has(name), `${dir}/${name} is in the bank`);
  }
});

test('effects are small mono WAVs a phone loads fast; music loops inside its own length', () => {
  let bytes = 0;
  for (const [name, urls] of Object.entries(bank.cues)) {
    for (const url of urls) {
      const data = fs.readFileSync(local(url));
      bytes += data.length;
      const wav = readWav(data);
      assert.ok([32000, 44100].includes(wav.rate), `${url}: ${wav.rate} Hz`);
      assert.equal(data.readUInt16LE(22), 1, `${url} is mono`);
      const seconds = wav.samples.length / wav.rate;
      assert.ok(seconds > .02 && seconds <= (name.startsWith('boss.') ? 3.3 : 2.6), `${url}: ${seconds.toFixed(2)} s`);
    }
  }
  assert.ok(bytes < 5.5 * 1024 * 1024, `all effects together ${(bytes / 1048576).toFixed(1)} MB`);
  for (const [track, entry] of Object.entries(bank.music)) {
    assert.ok(entry.loopStart >= .5 && entry.loopEnd - entry.loopStart > 60, `${track} loops a long phrase`);
    assert.ok(fs.statSync(local(entry.file)).size < 2 * 1024 * 1024, `${track} stays under 2 MB`);
  }
});

test('every pick names a real cue and a credited source', () => {
  const credits = fs.readFileSync(path.join(ROOT, 'assets/audio/CREDITS.md'), 'utf8');
  for (const [, title] of SOURCES) assert.ok(credits.includes(title), `CREDITS.md names ${title}`);
  const files = [];
  const walk = (pick) => { files.push(pick.file); (pick.layers || []).forEach(walk); };
  for (const [name, picks] of Object.entries(CUES)) {
    assert.ok(SOUND_CUES[name], `${name} is a cue`);
    assert.ok(picks.length >= 1, `${name} has a sound`);
    picks.forEach(walk);
  }
  for (const spec of [...Object.values(MUSIC), ...Object.values(STINGS)]) files.push(spec.file);
  for (const file of files) assert.ok(SOURCES.some(([prefix]) => file.startsWith(prefix)), `${file} has a credited source`);
  assert.deepEqual(Object.keys(MUSIC).sort(), Object.keys(MUSIC_TRACKS).sort());
  assert.deepEqual(Object.keys(STINGS).sort(), Object.keys(MUSIC_STINGS).sort());
});

test('resampling keeps a tone, removes what the new rate cannot hold, and shifts pitch by speed', () => {
  const tone = (hz, rate) => Float32Array.from({ length: rate / 4 }, (_, i) => Math.sin(2 * Math.PI * hz * i / rate));
  const middle = (x) => x.subarray(x.length >> 2, (x.length * 3) >> 2);
  const top = (x) => Math.max(...middle(x).map(Math.abs));
  const crossings = (x) => middle(x).reduce((n, v, i, a) => n + (i && (a[i - 1] < 0) !== (v < 0) ? 1 : 0), 0);
  const down = resample(tone(1000, 48000), 48000, 32000);
  assert.equal(down.length, 8000);
  assert.ok(Math.abs(top(down) - 1) < .01);
  assert.ok(top(resample(tone(20000, 96000), 96000, 32000)) < .01, 'above the new Nyquist is filtered out');
  const fast = resample(tone(1000, 32000), 32000, 32000, { speed: 2 });
  assert.equal(fast.length, 4000);
  const perSample = (x) => crossings(x) / middle(x).length;
  assert.ok(Math.abs(perSample(fast) / perSample(tone(1000, 32000)) - 2) < .05, 'an octave up');
});

test('silence is trimmed around a sound, layers mix at their offsets', () => {
  const rate = 1000;
  const samples = concat([new Float32Array(300), Float32Array.from({ length: 100 }, () => .5), new Float32Array(300)]);
  const [from, to] = soundSpan(samples, rate, { preMs: 0, postMs: 0 });
  assert.ok(from >= 298 && from <= 300 && to >= 400 && to <= 402);
  assert.equal(trimSilence(samples, rate, { preMs: 0, postMs: 0 }).length, to - from);
  const out = mix([{ samples: Float32Array.of(1, 1) }, { samples: Float32Array.of(1), offset: 2, gain: .5 }]);
  assert.deepEqual([...out], [1, 1, .5]);
});
