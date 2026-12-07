// The page's one sound engine (src/audio), the run's sound hooks (GameSounds) and
// the Suno processing tools (scripts/audio). A fake Web Audio context stands in.
import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioDirector, screenPan } from '../src/audio/AudioDirector.js';
import { SOUND_CUES, normalizeBank } from '../src/audio/soundBank.js';
import { GameSounds, runCueNames, xpChainRate } from '../src/game/GameSounds.js';
import { fade, findLoop, normalize, peak, readWav, sliceSounds, toDb, writeWav } from '../scripts/audio/suno-dsp.mjs';
import { MUSIC, SFX, STINGS } from '../scripts/audio/suno-manifest.mjs';

class Param {
  constructor(value = 0) { this.value = value; this.ramps = []; }
  setTargetAtTime(value) { this.value = value; }
  setValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value, at) { this.value = value; this.ramps.push([value, at]); }
  cancelScheduledValues() {}
}
class Node {
  connect(node) { return node; }
  disconnect() {}
}
class FakeContext {
  constructor() {
    this.state = 'running';
    this.currentTime = 0;
    this.destination = new Node();
    this.started = [];
    FakeContext.last = this;
  }
  createDynamicsCompressor() {
    return Object.assign(new Node(), Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map((k) => [k, new Param()])));
  }
  createGain() { return Object.assign(new Node(), { gain: new Param(1) }); }
  createStereoPanner() { return Object.assign(new Node(), { pan: new Param() }); }
  createBufferSource() {
    const source = Object.assign(new Node(), { playbackRate: new Param(1) });
    source.start = () => this.started.push(source);
    source.stop = (at) => { source.stoppedAt = at ?? this.currentTime; };
    return source;
  }
  decodeAudioData(bytes) { return Promise.resolve({ duration: 2, size: bytes.byteLength }); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  resume() { this.state = 'running'; return Promise.resolve(); }
  close() { return Promise.resolve(); }
}

function setup(bank) {
  const listeners = {};
  const doc = {
    visibilityState: 'visible',
    addEventListener(type, fn) { listeners[type] = fn; },
    removeEventListener() {},
  };
  const fetched = [];
  const fetcher = async (url) => {
    fetched.push(url);
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(url.length), json: async () => bank };
  };
  const environment = { AudioContext: FakeContext, addEventListener() {}, removeEventListener() {} };
  const director = new AudioDirector({ environment, doc, fetcher, bank });
  return { director, doc, listeners, fetched };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('a cue plays its variants in turn, waits out its gap, and stays silent without a file', async () => {
  const { director } = setup({ cues: { 'enemy.hit': ['a.wav', 'bb.wav'], 'boss.die': ['c.wav'] } });
  assert.equal(director.cue('enemy.hit'), false, 'no context before the first touch');
  director.unlock();
  const context = FakeContext.last;
  assert.equal(director.cue('enemy.hit'), false, 'not decoded yet: asks for it and stays quiet');
  await settle();
  assert.equal(director.cue('enemy.hit'), true);
  assert.equal(director.cue('enemy.hit'), false, 'enemy.hit waits 60 ms before repeating');
  context.currentTime = .1;
  assert.equal(director.cue('enemy.hit'), true);
  assert.notEqual(context.started[0].buffer, context.started[1].buffer, 'the second hit is the other variant');
  assert.equal(director.cue('revive'), false, 'a cue with no file in the bank is silent');
  assert.equal(director.cue('no.such.cue'), false);
  director.setPreferences({ sound: false, music: true });
  context.currentTime = .5;
  assert.equal(director.cue('enemy.hit'), false, 'sound switched off');
});

test('the busiest moment keeps the important sounds: low-priority voices give way', () => {
  const { director } = setup({});
  director.unlock();
  for (let index = 0; index < 18; index++) director.voices.set({ stop() {} }, 1);
  assert.equal(director.reserveVoice(1), false, 'an equal sound does not cut another');
  assert.equal(director.reserveVoice(3), true, 'a gunshot takes a crowd voice');
  assert.equal(director.voices.size, 17);
  for (const key of [...director.voices.keys()]) director.voices.set(key, 4);
  director.voices.set({ stop() {} }, 4);
  assert.equal(director.reserveVoice(3), false, 'a boss roar is never cut for a gunshot');
});

test('everything goes quiet while the page is hidden', () => {
  const { director, doc, listeners } = setup({});
  director.unlock();
  const context = FakeContext.last;
  doc.visibilityState = 'hidden';
  listeners.visibilitychange();
  assert.equal(context.state, 'suspended');
  assert.equal(director.running(), false);
  doc.visibilityState = 'visible';
  listeners.visibilitychange();
  assert.equal(context.state, 'running');
  assert.equal(director.running(), true);
});

test('music loops between its loop points, crossfades, follows the music switch and ducks for stings', async () => {
  const bank = {
    music: { battle: { file: 'battle.mp3', loopStart: .5, loopEnd: 1.5 }, boss: { file: 'boss.mp3' } },
    stings: { bossDefeated: { file: 'sting.mp3' } },
  };
  const { director } = setup(bank);
  director.unlock();
  const context = FakeContext.last;
  director.music.play('battle');
  await settle();
  const battle = context.started.at(-1);
  assert.equal(battle.loop, true);
  assert.deepEqual([battle.loopStart, battle.loopEnd], [.5, 1.5]);
  director.music.play('boss');
  await settle();
  assert.ok(Number.isFinite(battle.stoppedAt), 'the old track fades out and stops');
  const boss = context.started.at(-1);
  assert.notEqual(boss, battle);
  assert.equal(await director.music.sting('bossDefeated'), true);
  assert.ok(director.buses.music.gain.ramps.some(([level]) => level < .5), 'the loop ducks under the sting');
  director.setPreferences({ sound: true, music: false });
  await settle();
  assert.ok(Number.isFinite(boss.stoppedAt), 'switching music off fades the track out');
  assert.equal(await director.music.sting('bossDefeated'), false);
});

test('the bank keeps only known cues and real file names', () => {
  const bank = normalizeBank({
    cues: { 'enemy.hit': ['a.wav', '', 3], 'made.up': ['x.wav'] },
    music: { battle: { file: 'b.mp3' }, disco: { file: 'd.mp3' } },
    stings: { victory: {} },
  });
  assert.deepEqual(bank, { cues: { 'enemy.hit': ['a.wav'] }, music: { battle: { file: 'b.mp3' } }, stings: {} });
  assert.deepEqual(normalizeBank(null), { cues: {}, music: {}, stings: {} });
});

test('sounds sit left or right by where they happen on screen', () => {
  const scene = { cameras: { main: { worldView: { x: 100, width: 800 } } } };
  assert.equal(screenPan(scene, 500), 0);
  assert.ok(screenPan(scene, 100) < -.6 && screenPan(scene, 900) > .6);
  assert.equal(screenPan({}, 10), 0);
});

function fakeDirector() {
  const calls = [];
  return {
    calls,
    context: { currentTime: 0 },
    cue(name, options) { calls.push(['cue', name, options]); return true; },
    preload(names) { calls.push(['preload', names]); },
    duckMusic(ms) { calls.push(['duck', ms]); },
    music: {
      play(track) { calls.push(['music', track]); },
      stop() { calls.push(['stop']); },
      sting(name) { calls.push(['sting', name]); return Promise.resolve(true); },
    },
  };
}

test('the run voices its moments: music states, heartbeat, crossbow draw, rising XP chime', () => {
  const director = fakeDirector();
  const scene = { cameras: { main: { worldView: { x: 0, width: 1000 } } } };
  const sounds = new GameSounds(scene, director);
  const names = () => director.calls.map((call) => call.slice(0, 2).join(' '));

  sounds.startRun({ weaponId: 'crossbow', skinId: 'hina-void-lotus' });
  assert.ok(director.calls[0][1].includes('crossbow.draw') && director.calls[0][1].includes('skin.hina-void-lotus'));
  assert.deepEqual(director.calls[1], ['music', 'battle']);

  director.calls.length = 0;
  for (const at of [0, .1, .2, 1.5]) { director.context.currentTime = at; sounds.xp(); }
  const rates = director.calls.map((call) => call[2].rate);
  assert.deepEqual(rates.map((rate) => +rate.toFixed(4)), [1, +xpChainRate(1).toFixed(4), +xpChainRate(2).toFixed(4), 1]);
  assert.equal(xpChainRate(40), 2, 'the climb stops at one octave');

  director.calls.length = 0;
  const state = { hp: 3, maxHp: 3, weapon: { id: 'crossbow' }, weaponCharge: 0 };
  sounds.update(state);
  state.weaponCharge = .1; sounds.update(state);
  state.weaponCharge = .5; sounds.update(state);
  state.weaponCharge = 0; sounds.update(state);
  state.weaponCharge = .2; sounds.update(state);
  assert.deepEqual(names(), ['cue crossbow.draw', 'cue crossbow.draw'], 'one draw each time the charge starts');
  director.calls.length = 0;
  state.hp = 1; sounds.update(state);
  assert.deepEqual(names(), ['cue heartbeat']);
  director.calls.length = 0;
  Object.assign(state, { hp: 1, maxHp: 1 }); sounds.update(state);
  assert.deepEqual(names(), [], 'a one-life hero has no warning to give');

  director.calls.length = 0;
  sounds.bossArrives({ id: 'shub' });
  sounds.bossDefeated();
  sounds.enemyDied({ x: 900, enemyDef: { id: 'eye' } });
  sounds.enemyDied({ x: 900, enemyDef: { id: 'shub', boss: true } });
  sounds.endRun(true);
  sounds.revived();
  assert.deepEqual(names(), ['music boss', 'cue boss.roar.shub', 'duck 1600', 'cue boss.die', 'sting bossDefeated',
    'music battle', 'cue enemy.die.eye', 'stop', 'sting victory', 'cue revive', 'music battle']);
  assert.ok(director.calls[6][2].pan > .5, 'a death on the right is heard on the right');

  const silent = new GameSounds(scene, null);
  silent.startRun({ weaponId: 'revolver' }); silent.xp(); silent.update(state); silent.bossArrives({ id: 'elder' });
  assert.equal(silent.enemyHit({ x: 1 }), undefined, 'no engine: every hook is a no-op');
});

test('every sound the run asks for, and every Suno take, names a real cue', () => {
  for (const weapon of ['revolver', 'shotgun', 'crossbow', 'flame']) {
    for (const name of runCueNames(weapon, 'shana-astral-warden')) assert.ok(SOUND_CUES[name], name);
  }
  const covered = new Set(SFX.flatMap((spec) => spec.order || [spec.cue]));
  for (const name of covered) assert.ok(SOUND_CUES[name], name);
  assert.deepEqual([...covered].sort(), Object.keys(SOUND_CUES).sort(), 'the brief covers every cue exactly');
  assert.deepEqual(MUSIC.map((spec) => spec.track).sort(), ['battle', 'boss', 'menu']);
  assert.deepEqual(STINGS.map((spec) => spec.sting).sort(), ['bossDefeated', 'defeat', 'victory']);
});

const RATE = 8000;
const tone = (seconds, frequency, level) => Float32Array.from({ length: Math.round(seconds * RATE) },
  (_, index) => level * Math.sin(2 * Math.PI * frequency * index / RATE));
const silence = (seconds) => new Float32Array(Math.round(seconds * RATE));
const join = (...parts) => Float32Array.from(parts.flatMap((part) => [...part]));

test('a take is cut into its sounds at the silences; a lub-dub stays one sound', () => {
  const take = join(silence(.2), tone(.1, 300, .5), silence(.4), tone(.15, 500, .3), silence(.4), tone(.08, 700, .8), silence(.2));
  const sounds = sliceSounds(take, RATE);
  assert.equal(sounds.length, 3);
  assert.ok(Math.abs(sounds[0].length / RATE - .1) < .06);
  const heartbeat = join(silence(.1), tone(.08, 60, .6), silence(.3), tone(.08, 50, .5), silence(.6));
  assert.equal(sliceSounds(heartbeat, RATE, { gapMs: 450 }).length, 1);
  assert.equal(sliceSounds(heartbeat, RATE).length, 2, 'the default gap would split it');
});

test('loudness is set by the loud part and peaks stay under the ceiling; fades never click', () => {
  const quiet = tone(.3, 440, .05);
  const level = normalize(quiet, RATE, -18);
  assert.ok(Math.abs(toDb(peak(level)) - (-18 + 3.01)) < .3, 'a sine at -18 dB RMS peaks 3 dB higher');
  const loud = normalize(join(tone(.2, 440, .1), tone(.01, 440, .9)), RATE, -6, -1);
  assert.ok(toDb(peak(loud)) <= -1 + 1e-6);
  const faded = fade(tone(.2, 440, 1), RATE);
  assert.equal(faded[0], 0);
  assert.ok(Math.abs(faded.at(-1)) < .05);
});

test('WAV files survive a round trip; the loop end matches the loop start sample-exactly', () => {
  const samples = tone(.05, 440, .5);
  const back = readWav(writeWav(samples, RATE));
  assert.equal(back.rate, RATE);
  assert.ok(back.samples.every((value, index) => Math.abs(value - samples[index]) < 1e-4));

  // A 7-second phrase (a pattern of loud and soft notes) played six times.
  const phrase = join(...Array.from({ length: 14 }, (_, index) => tone(.5, 200 + (index * 37) % 300, index % 3 ? .2 : .7)));
  const track = join(phrase, phrase, phrase, phrase, phrase, phrase);
  const loop = findLoop(track, RATE, { loopStart: 3, minLoop: 20 });
  const length = (loop.loopEnd - loop.loopStart) * RATE;
  assert.equal(Math.round(length) % (7 * RATE), 0, `loop length ${length} samples is whole phrases`);
  assert.ok(loop.score > .95);
});
