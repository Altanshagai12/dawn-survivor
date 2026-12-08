// The run must move on every drawn frame, at any refresh rate, without changing
// how far anything travels in a second; big pictures must not stall a frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advancePhysics, followLerp, MAX_STEP_MS, physicsSteps, SMOOTH_ARCADE,
} from '../src/game/smoothPhysics.js?build=20261208b';
import {
  BITMAP_OPTIONS, BitmapAtlasDecoder, probePixelsMatch,
} from '../src/game/BitmapAtlas.js?build=20261208b';
import { CreatureArtLibrary } from '../src/game/CreatureArtLibrary.js?build=20261208b';
import { CombatReadability, MAX_LABELS } from '../src/game/CombatReadability.js?build=20261208b';
import { CREATURE_ART } from '../src/config/assets.js?build=20261207s';

// Phaser's arcade world as far as stepping goes (phaser.min.js 4.2.1, World.update /
// step / postUpdate): fixedStep moves only when 1/60 s has piled up.
function arcadeWorld({ fixedStep }) {
  const body = { x: 0, vx: 120, moved: 0 };
  const world = {
    fixedStep, isPaused: false, stepsLastFrame: 0, elapsed: 0, bodies: new Set([body]), steps: [],
    move(seconds) { body.x += body.vx * seconds; world.steps.push(seconds * 1000); world.onStep?.(); },
    update(_time, delta) {
      if (world.isPaused || !world.bodies.size) return;
      if (!world.fixedStep) { world.move(delta / 1000); world.stepsLastFrame = 1; return; }
      world.elapsed += delta;
      if (world.elapsed < MAX_STEP_MS) return;
      world.elapsed -= MAX_STEP_MS;
      world.move(MAX_STEP_MS / 1000);
      world.stepsLastFrame = 1;
      while (world.elapsed >= MAX_STEP_MS) { world.elapsed -= MAX_STEP_MS; world.step(MAX_STEP_MS / 1000); }
    },
    step(seconds) { world.move(seconds); world.stepsLastFrame += 1; },
    postUpdate() { if (world.stepsLastFrame) { world.stepsLastFrame = 0; body.moved = body.x; } },
  };
  return { world, body };
}

// Frame times as a phone delivers them: the refresh interval with a little wobble.
function frames(hz, count = 600) {
  let seed = 7;
  const wobble = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - .5) * 1.2; };
  return Array.from({ length: count }, () => 1000 / hz + wobble());
}

test('the game scene steps the arcade world itself, one smooth step per frame', () => {
  assert.deepEqual({ ...SMOOTH_ARCADE }, { customUpdate: true, fixedStep: false });
  assert.deepEqual(physicsSteps(1000 / 60), { count: 1, ms: 1000 / 60 });
  assert.deepEqual(physicsSteps(1000 / 120), { count: 1, ms: 1000 / 120 });
  assert.deepEqual(physicsSteps(25), { count: 2, ms: 12.5 }, 'a long frame is split, never one long step');
  assert.equal(physicsSteps(1000).count, 8, 'a stall does not turn into a step storm');
  assert.deepEqual(physicsSteps(0), { count: 0, ms: 0 });
  assert.deepEqual(physicsSteps(Number.NaN), { count: 0, ms: 0 });
});

for (const hz of [60, 90, 120]) {
  test(`at ${hz} Hz every frame moves the hero, and a second still covers the same ground`, () => {
    const times = frames(hz);
    const before = arcadeWorld({ fixedStep: true });
    const after = arcadeWorld({ fixedStep: false });
    let still = 0, still60 = 0, last = 0, last60 = 0;
    for (const delta of times) {
      advancePhysics(after.world, 0, delta);
      if (after.body.moved === last) still += 1;
      last = after.body.moved;
      before.world.update(0, delta);
      before.world.postUpdate();
      if (before.body.moved === last60) still60 += 1;
      last60 = before.body.moved;
    }
    assert.equal(still, 0, 'no frame without movement');
    if (hz > 60) assert.ok(still60 > times.length / 4, `the old fixed step stood still on ${still60} frames`);
    const seconds = times.reduce((sum, delta) => sum + delta, 0) / 1000;
    assert.ok(Math.abs(after.body.x - 120 * seconds) < 1e-6, 'the world covers exactly the time that passed');
    assert.ok(Math.abs(after.body.x - before.body.x) <= 120 * MAX_STEP_MS / 1000 + 1e-6,
      'same distance as the fixed step, give or take the step still piling up');
    assert.ok(Math.max(...after.world.steps) <= MAX_STEP_MS + 1e-9, 'collisions are checked at least 60 times a second');
  });
}

test('sprites sit on their bodies before the scene lines things up with them', () => {
  const { world, body } = arcadeWorld({ fixedStep: false });
  assert.equal(advancePhysics(world, 0, 40), 3);
  assert.equal(body.moved, body.x, 'moved this frame, not at the end of it');
  assert.equal(world.stepsLastFrame, 0, "Phaser's own post-update then has nothing left to move");
});

test('a hit-stop in the middle of a frame stops the remaining steps; a paused world does not move', () => {
  const { world, body } = arcadeWorld({ fixedStep: false });
  world.onStep = () => { world.isPaused = true; };
  assert.equal(advancePhysics(world, 0, 50), 1);
  assert.equal(body.moved, body.x, 'what already moved is still shown');
  const x = body.x;
  assert.equal(advancePhysics(world, 0, 16), 0);
  assert.equal(body.x, x);
  assert.equal(advancePhysics(undefined, 0, 16), 0);
});

test('the camera follows at the same pace whatever the frame rate', () => {
  assert.ok(Math.abs(followLerp(1000 / 60) - .11) < 1e-12, 'the tuned 60 Hz value is unchanged');
  const half = followLerp(1000 / 120);
  assert.ok(Math.abs((1 - half) ** 2 - (1 - .11)) < 1e-12, 'two 120 Hz frames close the gap like one 60 Hz frame');
  assert.ok(Math.abs((1 - followLerp(25)) - (1 - .11) ** 1.5) < 1e-12);
  assert.equal(followLerp(0), 0);
  assert.ok(followLerp(10_000) < 1, 'a stall never snaps the camera');
});

test('the bitmap probe accepts only Phaser\'s own row order and premultiplied colour', () => {
  assert.deepEqual({ ...BITMAP_OPTIONS }, { imageOrientation: 'flipY', premultiplyAlpha: 'premultiply' });
  assert.equal(probePixelsMatch([0, 0, 128, 128, 255, 0, 0, 255]), true);
  assert.equal(probePixelsMatch([0, 0, 127, 127, 254, 0, 0, 255]), true, 'rounding is not a failure');
  assert.equal(probePixelsMatch([255, 0, 0, 255, 0, 0, 128, 128]), false, 'upside down');
  assert.equal(probePixelsMatch([0, 0, 64, 128, 255, 0, 0, 255]), false, 'premultiplied twice');
  assert.equal(probePixelsMatch([0, 0, 255, 128, 255, 0, 0, 255]), false, 'not premultiplied');
  assert.equal(probePixelsMatch(null), false);
});

test('without a browser the decoder stays off; with one it decodes with the probe\'s options', async () => {
  const off = new BitmapAtlasDecoder({});
  assert.equal(await off.ready, false);
  assert.equal(off.supported, false);
  const calls = [];
  const env = {
    fetch: async (url) => ({ ok: true, status: 200, blob: async () => `blob:${url}`, json: async () => ({ url }) }),
    createImageBitmap: async (source, options) => { calls.push([source, options]); return { source }; },
  };
  const decoder = new BitmapAtlasDecoder(env);
  assert.equal(await decoder.ready, false, 'no document, no probe');
  const { bitmap, frames } = await decoder.decode('a.webp', 'a.json');
  assert.deepEqual(frames, { url: 'a.json' });
  assert.equal(bitmap.source, 'blob:a.webp');
  assert.equal(calls.at(-1)[1], BITMAP_OPTIONS);
  env.fetch = async () => ({ ok: false, status: 404 });
  await assert.rejects(decoder.decode('a.webp', 'a.json'), /atlas download failed/);
});

function bossScene() {
  const textures = new Map(), json = new Set(), loads = [];
  const scene = {
    renderer: { gl: {} },
    children: { list: [] },
    textures: {
      exists: (key) => textures.has(key), remove: (key) => textures.delete(key),
      addAtlas: (key, bitmap, frames) => textures.set(key, { bitmap, frames }),
    },
    cache: { json: { exists: (key) => json.has(key), get: () => null, remove: (key) => json.delete(key) } },
    anims: { exists: () => false, remove() {} },
    load: { atlas: (key) => loads.push(key), json: (key) => loads.push(key), isLoading: () => false, start() {} },
  };
  return { scene, textures, loads };
}

function fakeDecoder() {
  const pending = [];
  return {
    supported: true, pending, closed: 0,
    decode(atlas, data) { return new Promise((resolve, reject) => pending.push({ atlas, data, resolve, reject })); },
    bitmap() { return { close: () => { this.closed += 1; } }; },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('a boss picture is decoded off the main thread and closed when the boss is freed', async () => {
  const { scene, textures, loads } = bossScene();
  const decoder = fakeDecoder();
  const library = new CreatureArtLibrary(scene, { decoder });
  const elder = CREATURE_ART.elder;
  library.request('elder', 0);
  assert.deepEqual(loads, [elder.manifestKey], 'only the small manifest goes through the loader');
  assert.deepEqual(decoder.pending.map((job) => [job.atlas, job.data]), [[elder.atlas, elder.json]]);
  library.request('elder', 60_000);
  assert.equal(decoder.pending.length, 1, 'a picture being decoded is not asked for again');
  decoder.pending[0].resolve({ bitmap: decoder.bitmap(), frames: { frames: [] } });
  await settle();
  assert.ok(textures.has(elder.key));
  library.release('elder');
  assert.equal(textures.has(elder.key), false);
  assert.equal(decoder.closed, 1, 'the decoded pixels are let go with the texture');
});

test('a failed decode falls back to the loader; one that lands after the run is dropped', async () => {
  const { scene, textures, loads } = bossScene();
  const decoder = fakeDecoder();
  const library = new CreatureArtLibrary(scene, { decoder });
  library.request('shub', 0);
  decoder.pending[0].reject(new Error('decode'));
  await settle();
  assert.deepEqual(loads, [CREATURE_ART.shub.manifestKey, CREATURE_ART.shub.key]);
  library.request('elder', 0);
  library.destroy();
  decoder.pending[1].resolve({ bitmap: decoder.bitmap(), frames: {} });
  await settle();
  assert.equal(textures.has(CREATURE_ART.elder.key), false);
  assert.equal(decoder.closed, 1);
});

test('enemies, a canvas renderer and a browser that failed the probe keep the loader', () => {
  for (const [id, setup] of [['tentacle', () => {}], ['elder', (scene) => { scene.renderer = null; }],
    ['elder', (_scene, decoder) => { decoder.supported = false; }]]) {
    const { scene, loads } = bossScene();
    const decoder = fakeDecoder();
    setup(scene, decoder);
    new CreatureArtLibrary(scene, { decoder }).request(id, 0);
    assert.equal(decoder.pending.length, 0);
    assert.deepEqual(loads, [CREATURE_ART[id].key, CREATURE_ART[id].manifestKey]);
  }
});

test('damage numbers reuse their text objects instead of making new ones', () => {
  const made = [], tweens = [];
  const text = () => {
    const label = {
      scene: {}, style: { resolution: 3 }, text: '', visible: true, active: true,
      setOrigin() { return this; }, setDepth() { return this; }, setAlpha(a) { this.alpha = a; return this; },
      setText(value) { this.text = value; return this; }, setPosition(x, y) { this.x = x; this.y = y; return this; },
      setActive(value) { this.active = value; return this; }, setVisible(value) { this.visible = value; return this; },
      setResolution(value) { this.style.resolution = value; return this; },
    };
    made.push(label);
    return label;
  };
  const scene = {
    renderResolution: 3, ui: { preferences: { damageNumbers: true } },
    add: { text: (_x, _y, _value, style) => Object.assign(text(), { look: style.color }) },
    tweens: { add: (tween) => tweens.push(tween) },
  };
  const numbers = new CombatReadability(scene);
  const enemy = (spawnId, boss = false) => ({ spawnId, x: 10, y: 20, displayHeight: 10, enemyDef: { boss } });
  numbers.hit(enemy(1), 12.4);
  numbers.hit(enemy(2, true), 300);
  numbers.update(0);
  assert.equal(made.length, 2);
  assert.deepEqual(made.map((label) => label.text), ['12', '300']);
  tweens.splice(0).forEach((tween) => tween.onComplete());
  assert.deepEqual(made.map((label) => label.visible), [false, false]);
  scene.renderResolution = 2;
  numbers.hit(enemy(3, true), 50);
  numbers.hit(enemy(4), 7);
  numbers.update(200);
  assert.equal(made.length, 2, 'both came back from the pool');
  assert.equal(made[1].text, '50', 'a boss number reuses a boss-styled label');
  assert.equal(made[1].visible, true);
  assert.equal(made[0].style.resolution, 2, 'a kept label follows the canvas density');
  for (let id = 10; id < 40; id += 1) numbers.hit(enemy(id), 1);
  numbers.update(400);
  assert.equal(numbers.active, MAX_LABELS, 'never more on screen than before');
});

globalThis.Phaser ??= { Scene: class {}, BlendModes: { ADD: 1 }, Math: { Linear: (a, b, t) => a + (b - a) * t } };
const { GameScene } = await import('../src/game/GameScene.js');
const { FRAME_WARMUP_S, frameBudget } = await import('../src/game/PlayPreferences.js');

test('a resize keeps the camera on the hero instead of jumping off and sliding back', () => {
  const scrolls = [];
  // Phaser has already resized the camera (2436 -> 1624 wide); its scroll is untouched.
  const camera = { width: 1624, height: 750, midPoint: { x: 300, y: -40 }, setScroll: (x, y) => scrolls.push([x, y]) };
  GameScene.prototype.keepCameraCentre.call({ cameras: { main: camera } });
  assert.deepEqual(scrolls, [[300 - 812, -40 - 375]], 'the middle of the view stays where it was');
});

test('loading hitches at the start of a run are never measured', () => {
  let measured = 0;
  const scene = {
    time: { now: 1000 }, ended: false, choiceOpen: false, hitStopUntil: 0, resumeFromDefeatAt: null,
    physics: { world: null }, state: { elapsed: FRAME_WARMUP_S - .1 },
    bullets: { countActive: () => 0 }, enemies: { countActive: () => 0 },
    frameMonitor: { add: () => { measured += 1; } },
    readability: { update: () => { throw new Error('went on'); } },
  };
  assert.throws(() => GameScene.prototype.update.call(scene, 1000, 40), /went on/);
  assert.equal(measured, 0);
  scene.state.elapsed = FRAME_WARMUP_S;
  assert.throws(() => GameScene.prototype.update.call(scene, 1016, 16), /went on/);
  assert.equal(measured, 1);
});

test('long frames halve the effects first; the canvas drops to 2x only if still slow later', () => {
  let budget = frameBudget({}, 30, 10_000);
  assert.deepEqual(budget, { reduced: true, reducedAt: 10_000, dropResolution: false }, 'one slow check is not enough');
  budget = frameBudget(budget, 31, 12_000);
  assert.equal(budget.dropResolution, false);
  assert.equal(budget.reducedAt, 10_000, 'the clock starts at the first slow check');
  assert.equal(frameBudget(budget, 24, 13_000).reduced, true, 'in between keeps what it had');
  assert.equal(frameBudget(budget, 29, 13_000).dropResolution, true, 'still slow three seconds on');
  assert.deepEqual(frameBudget(budget, 16, 13_000), { reduced: false, reducedAt: 0, dropResolution: false });
});
