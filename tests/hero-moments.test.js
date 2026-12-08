// Hero lines over the head, the boss-defeated moment (hit-stop, banner, cheer), the
// standing hero looking around, and the Mongolian names of the creatures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { CHARACTER_ART } from '../src/config/assets.js';
import { HEROES } from '../src/data/heroes.js';
import { QUIPS, QUIP_EVENTS } from '../src/data/quips.js';
import { BOSS_DEFEAT_HITSTOP_MS, BOSS_DEFEAT_POSE_MS, bindBossDefeatedMoment, bossDefeatedMoment } from '../src/game/BossDefeatMoment.js';
import { HeroAnimator, glanceSteps, heroAnimationKey } from '../src/game/HeroAnimator.js';
import { HeroQuips, KillStreak, QuipPolicy } from '../src/game/HeroQuips.js';
import { enemyName } from '../src/ui/i18n.js';

globalThis.Phaser = { Scene: class {}, BlendModes: { ADD: 1 }, Math: { Linear: (a, b, t) => a + (b - a) * t } };
globalThis.matchMedia = () => ({ matches: false });
if (!globalThis.navigator) globalThis.navigator = { hardwareConcurrency: 8 };
const { GameScene } = await import('../src/game/GameScene.js');

test('every hero has lines for every moment, in Mongolian and English', () => {
  for (const hero of Object.values(HEROES)) {
    for (const event of QUIP_EVENTS) {
      const lines = QUIPS[hero.id]?.[event];
      assert.ok(lines?.length, `${hero.id} ${event}`);
      for (const line of lines) assert.ok(line.mn.trim() && line.en.trim(), `${hero.id} ${event}`);
    }
  }
  const all = Object.values(QUIPS).flatMap((events) => Object.values(events).flat().map((line) => line.mn));
  assert.ok(all.includes('Амархан байлаа.') && all.includes('Би заавал амьд үлдэнэ.'));
});

test('a hero speaks sparingly: 20 s between lines, 8 s for big moments, no line twice', () => {
  const policy = new QuipPolicy('shana', { random: () => 0 });
  assert.ok(policy.pick('streak', 0));
  assert.equal(policy.pick('lastLife', 19999), null, 'ordinary lines wait 20 s');
  assert.equal(policy.pick('bossArrives', 7999), null);
  assert.ok(policy.pick('bossArrives', 8000), 'a boss arriving needs only 8 s');
  const seen = new Set();
  let at = 8000;
  for (;;) {
    at += 20000;
    const line = policy.pick('bossDefeated', at);
    if (!line) break;
    assert.equal(seen.has(line), false, 'a line is never repeated in one run');
    seen.add(line);
  }
  assert.equal(seen.size, QUIPS.shana.bossDefeated.length);
});

test('forty kills inside eight seconds is a streak, then the count starts over', () => {
  const streak = new KillStreak();
  const fired = Array.from({ length: 80 }, (_, index) => streak.note(index * 100));
  assert.deepEqual(fired.map((value, index) => (value ? index : -1)).filter((index) => index >= 0), [39, 79]);
  const slow = new KillStreak();
  assert.equal(Array.from({ length: 60 }, (_, index) => slow.note(index * 300)).some(Boolean), false);
});

test('nothing is said over an upgrade choice, and after the run only dawn speaks', () => {
  const scene = { time: { now: 0 }, choiceOpen: true, ended: false, events: { on() {} } };
  const quips = new HeroQuips(scene, { heroId: 'diamond', lang: 'mn', random: () => 0 });
  const shown = [];
  quips.show = (text) => shown.push(text);
  assert.equal(quips.say('bossArrives'), null);
  scene.choiceOpen = false;
  assert.ok(quips.say('bossArrives', { now: 1000 }));
  scene.ended = true;
  assert.equal(quips.say('revive', { now: 20000 }), null);
  assert.ok(quips.say('dawn', { now: 40000 }));
  assert.equal(shown.length, 2);
  assert.ok(shown.every((text) => /[А-Яа-яӨөҮүЁё]/.test(text)), 'Mongolian lines in Mongolian');
});

test('the boss falls: hit-stop, flash, banner, sound, a line and the victory pose', () => {
  const log = [];
  const scene = {
    reducedEffects: false,
    hitStop: (ms) => log.push(['hitStop', ms]),
    cameras: { main: { flash: () => log.push(['flash']) } },
    ui: { i18n: { lang: 'mn' }, showBanner: (text) => log.push(['banner', text]) },
    sounds: { bossDefeated: () => log.push(['sound']) },
    quips: { say: (event) => log.push(['say', event]) },
    heroAnimator: { cheer: (ms) => log.push(['cheer', ms]) },
  };
  bossDefeatedMoment(scene);
  assert.deepEqual(log, [['hitStop', BOSS_DEFEAT_HITSTOP_MS], ['flash'], ['banner', 'БОСС ЯЛАГДЛАА'], ['sound'],
    ['say', 'bossDefeated'], ['cheer', BOSS_DEFEAT_POSE_MS]]);
  assert.equal(BOSS_DEFEAT_HITSTOP_MS, 120);
  log.length = 0;
  bossDefeatedMoment({ ...scene, reducedEffects: true, ui: { ...scene.ui, i18n: { lang: 'en' } } });
  assert.deepEqual(log.slice(0, 2), [['hitStop', 120], ['banner', 'BOSS DEFEATED']], 'no flash with effects reduced');
  assert.doesNotThrow(() => bossDefeatedMoment({}), 'a bare scene (tests) is fine');
});

test('playing again does not stack the boss-defeated moment: one death, one sting', async () => {
  const { EventEmitter } = await import('node:events');
  let stings = 0;
  const scene = { events: new EventEmitter(), sounds: { bossDefeated: () => { stings += 1; } } };
  for (let run = 0; run < 3; run += 1) {
    bindBossDefeatedMoment(scene);
    scene.events.emit('shutdown');
  }
  bindBossDefeatedMoment(scene);
  scene.events.emit('boss-defeated');
  assert.equal(scene.events.listenerCount('boss-defeated'), 1);
  assert.equal(stings, 1);
});

test('a hit-stop holds the run clock: no time counted, every deadline moved by the pause', () => {
  const enemy = { nextAttack: 5000, status: {}, data: { values: {} } };
  let paused = 0, resumed = 0, ran = 0, stepped = 0;
  const world = { isPaused: false, update: () => { stepped++; }, step: () => { stepped++; }, postUpdate() {} };
  const scene = {
    endHitStop: GameScene.prototype.endHitStop,
    time: { now: 1000 }, ended: false, choiceOpen: false, hitStopUntil: 0, resumeFromDefeatAt: null,
    physics: { world, pause: () => { paused++; world.isPaused = true; }, resume: () => { resumed++; world.isPaused = false; } },
    combat: { nextShotAt: 1200 }, enemies: { getChildren: () => [enemy], countActive: () => 1 },
    state: { elapsed: 42 }, bullets: { countActive: () => 0, getChildren: () => [] },
    frameMonitor: { add: () => { ran++; throw new Error('frame ran'); } },
  };
  assert.equal(GameScene.prototype.hitStop.call(scene, 120), true);
  assert.equal(GameScene.prototype.hitStop.call(scene, 120), false, 'one stop at a time');
  assert.equal(paused, 1);
  scene.time.now = 1100;
  GameScene.prototype.update.call(scene, 1100, 16);
  assert.equal(ran, 0, 'the world waits during the stop');
  assert.equal(stepped, 0, 'no physics step during the stop');
  assert.equal(scene.state.elapsed, 42);
  scene.time.now = 1130;
  assert.throws(() => GameScene.prototype.update.call(scene, 1130, 16), /frame ran/);
  assert.equal(resumed, 1);
  assert.equal(scene.hitStopUntil, 0);
  assert.equal(scene.combat.nextShotAt, 1200 + 130, 'the shot timer moved by the whole pause');
  assert.equal(enemy.nextAttack, 5000 + 130);
  scene.ended = true;
  assert.equal(GameScene.prototype.hitStop.call(scene, 120), false, 'no stop once the run is over');
});

function fakeSprite(scene) {
  const listeners = new Map();
  return {
    scene, flipX: false, log: [],
    anims: { currentAnim: null, isPlaying: false, inReverse: false, timeScale: 1, currentFrame: { index: 1 }, reverse() {} },
    on(event, fn) { listeners.set(event, fn); return this; },
    off(event) { listeners.delete(event); return this; },
    setFlipX(value) { this.flipX = value; return this; },
    play({ key }) { Object.assign(this.anims, { currentAnim: { key }, isPlaying: true }); this.log.push(key); },
    playReverse({ key }) { this.play({ key }); },
  };
}

test('a hero left standing looks around now and then, and any move or shot stops it', () => {
  const art = CHARACTER_ART.shana;
  const manifest = JSON.parse(fs.readFileSync(new URL('../assets/characters/shana/manifest.json', import.meta.url)));
  const scene = { time: { now: 0, delayedCall() {} } };
  const sprite = fakeSprite(scene);
  const hero = new HeroAnimator(sprite, art, manifest, 200);
  const random = Math.random;
  Math.random = () => .2;
  try {
    const stand = (now) => { scene.time.now = now; hero.update({ x: 0, y: 1 }, { x: 0, y: 0 }, 0); return sprite.log.at(-1); };
    assert.equal(stand(0), heroAnimationKey(art, 'idle', 'S'));
    assert.equal(stand(4900), heroAnimationKey(art, 'idle', 'S'), 'still for under five seconds: no glance');
    assert.equal(stand(5000), heroAnimationKey(art, 'idle', 'SE'), 'first look to one side');
    assert.equal(sprite.flipX, true, 'looking to the right is the mirrored body');
    assert.ok(Number.isFinite(hero.glanceAngle), 'the gun turns with the glance');
    const [[side, ms], [, back]] = glanceSteps(1);
    assert.equal(stand(5000 + ms), heroAnimationKey(art, 'idle', 'S'));
    assert.equal(stand(5000 + ms + back), heroAnimationKey(art, 'idle', 'SE'), 'then the other side');
    assert.equal(sprite.flipX, false, 'the other side is the drawn body');
    assert.equal(side, 1);
    scene.time.now += 10;
    hero.update({ x: 0, y: 1 }, { x: 0, y: 0 }, 0, true);
    assert.equal(sprite.log.at(-1), heroAnimationKey(art, 'idle', 'S'), 'a shot ends the glance');
    assert.equal(hero.glanceAngle, undefined);
  } finally { Math.random = random; }
});

test('the victory cheer plays only when standing, and moving takes the hero out of it', () => {
  const art = CHARACTER_ART.hina;
  const manifest = JSON.parse(fs.readFileSync(new URL('../assets/characters/hina/manifest.json', import.meta.url)));
  const timers = [];
  const scene = { time: { now: 0, delayedCall: (ms, fn) => timers.push([ms, fn]) } };
  const sprite = fakeSprite(scene);
  const hero = new HeroAnimator(sprite, art, manifest, 200);
  hero.update({ x: 1, y: 0 }, { x: 1, y: 0 }, 200);
  assert.equal(hero.cheer(600), false, 'running: no cheer');
  hero.update({ x: 1, y: 0 }, { x: 0, y: 0 }, 0);
  assert.equal(hero.cheer(600), true);
  assert.equal(sprite.log.at(-1), heroAnimationKey(art, 'victory', manifest.anims.victory.dirs[0]));
  const spec = manifest.anims.victory;
  assert.ok(Math.abs(sprite.anims.timeScale - spec.frames / spec.fps * 1000 / 600) < 1e-9, 'the gesture fits 0.6 s');
  hero.update({ x: 1, y: 0 }, { x: 0, y: 0 }, 0);
  assert.equal(hero.mode, 'cheer', 'standing keeps the pose');
  timers[0][1]();
  assert.equal(hero.mode, 'move', 'back to normal after the pose');
  hero.update({ x: 1, y: 0 }, { x: 0, y: 0 }, 0);
  hero.cheer(600);
  hero.update({ x: 1, y: 0 }, { x: 0, y: -1 }, 200);
  assert.equal(hero.mode, 'move', 'moving ends the cheer at once');
  timers[1][1]();
  assert.equal(hero.mode, 'move');
});

test('creature and boss names read in Mongolian on a Mongolian device', () => {
  assert.equal(enemyName({ id: 'shub', name: 'Shub-Niggurath' }, 'mn'), 'Шуб-Ниггурат');
  assert.equal(enemyName({ id: 'shub', name: 'Shub-Niggurath' }, 'en'), 'Shub-Niggurath');
  assert.equal(enemyName({ id: 'unknown', name: 'Thing' }, 'mn'), 'Thing');
});
