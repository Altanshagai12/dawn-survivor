import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasSize, deviceDpr, installRenderResolution, renderResolution } from '../src/game/renderResolution.js';

const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 };
const ipad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 };
const mac = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 };
const android = { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', platform: 'Linux armv8l', maxTouchPoints: 5 };

test('an iOS WebView that reports 1x is drawn at 3x; real reports are kept', () => {
  assert.equal(deviceDpr(1, iphone), 3);
  assert.equal(deviceDpr(1, ipad), 3);
  assert.equal(deviceDpr(2, iphone), 2);
  assert.equal(deviceDpr(3, iphone), 3);
  assert.equal(deviceDpr(1, mac), 1);
  assert.equal(deviceDpr(1, android), 1);
  assert.equal(deviceDpr(2.625, android), 2.625);
});

test('phones draw at their density, slow phones less, huge screens within a pixel budget', () => {
  const phone = { width: 852, height: 393 };
  assert.equal(renderResolution(phone, { coarse: true, cores: 6, memory: 8 }, 3), 3);
  assert.equal(renderResolution(phone, { coarse: true, cores: 4, memory: 4 }, 3), 2.5);
  assert.equal(renderResolution(phone, { coarse: true }, 3, 2), 2, 'a slow session is capped');
  assert.equal(renderResolution({ width: 1280, height: 720 }, {}, 1), 1);
  const monitor = { width: 2560, height: 1440 };
  const r = renderResolution(monitor, {}, 2);
  assert.ok(r < 2 && monitor.width * monitor.height * r * r <= 3840 * 2160 + 1, `budget ${r}`);
  assert.equal(renderResolution(phone, {}, 0), 1);
  assert.deepEqual(canvasSize(phone, 3), { width: 2556, height: 1179 });
  assert.deepEqual(canvasSize({ width: 375, height: 667 }, 2.5), { width: 938, height: 1668 });
});

function fakeGame() {
  const events = new Map();
  const data = new Map();
  const game = {
    isBooted: true, resized: [],
    canvas: { style: { display: '' }, offsetHeight: 0, addEventListener() {} },
    scale: { width: 852, height: 393, resize(w, h) { this.width = w; this.height = h; game.resized.push([w, h]); } },
    registry: { get: (key) => data.get(key), set: (key, value) => data.set(key, value) },
    events: { on: (name, fn) => events.set(name, fn), once: (name, fn) => events.set(name, fn) },
    step: () => events.get('prestep')?.(),
  };
  return game;
}

test('the canvas follows the screen density and a slow session can step down', () => {
  const listeners = new Map();
  const saved = { add: globalThis.addEventListener, doc: globalThis.document, dpr: globalThis.devicePixelRatio };
  globalThis.addEventListener = (name, fn) => listeners.set(name, fn);
  globalThis.document = { hidden: false, addEventListener() {} };
  try {
    let dpr = 1;
    globalThis.devicePixelRatio = 1;
    const viewport = { width: 852, height: 393 };
    const game = fakeGame();
    const control = installRenderResolution(game, { viewport: () => viewport, profile: { coarse: true }, dpr: () => dpr });
    assert.equal(game.registry.get('renderResolution'), 1);
    assert.deepEqual(game.resized, [], 'already the right size');

    // A WebView moved on screen reports its real density with no resize event.
    dpr = 3; globalThis.devicePixelRatio = 3;
    game.step();
    assert.equal(game.registry.get('renderResolution'), 3);
    assert.deepEqual(game.resized.at(-1), [2556, 1179]);
    game.step();
    assert.equal(game.resized.length, 1, 'checked every frame, applied once');

    viewport.width = 900; viewport.height = 400;
    listeners.get('resize')();
    assert.deepEqual(game.resized.at(-1), [2700, 1200]);

    control.cap(2);
    assert.equal(game.registry.get('renderResolution'), 2);
    assert.deepEqual(game.resized.at(-1), [1800, 800]);
    control.cap(2.5);
    assert.equal(game.registry.get('renderResolution'), 2, 'a cap never rises again');
  } finally {
    globalThis.addEventListener = saved.add;
    globalThis.document = saved.doc;
    globalThis.devicePixelRatio = saved.dpr;
  }
});

test('before Phaser boots nothing is resized; boot applies the density', () => {
  const saved = { add: globalThis.addEventListener, doc: globalThis.document };
  globalThis.addEventListener = () => {};
  globalThis.document = { hidden: false, addEventListener() {} };
  try {
    const game = fakeGame();
    game.isBooted = false;
    let ready = null;
    game.events.once = (name, fn) => { if (name === 'ready') ready = fn; };
    installRenderResolution(game, { viewport: () => ({ width: 400, height: 300 }), profile: {}, dpr: () => 2 });
    assert.deepEqual(game.resized, []);
    game.isBooted = true;
    ready();
    assert.deepEqual(game.resized, [[800, 600]]);
    assert.equal(game.registry.get('renderResolution'), 2);
  } finally {
    globalThis.addEventListener = saved.add;
    globalThis.document = saved.doc;
  }
});
