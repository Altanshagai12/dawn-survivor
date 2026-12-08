import test from 'node:test';
import assert from 'node:assert/strict';
import { gameDeviceProfile } from '../src/game/deviceProfile.js?build=20261203b';
import { FrameMonitor, normalizePreferences, visualBudget, loadPreferences } from '../src/game/PlayPreferences.js?build=20261207s';
import { ResultSync } from '../src/platform/ResultSync.js?build=20261203b';
import { CombatSystem } from '../src/game/CombatSystem.js?build=20261207s';

test('every device and visual preset preserves projectile and enemy simulation limits', () => {
  const desktop = gameDeviceProfile({ width: 1440 });
  for (const cores of [2, 4, 8]) {
    const base = gameDeviceProfile({ coarse: true, width: 390, cores });
    for (const reduced of [true, false]) {
      const profile = visualBudget(base, reduced);
      for (const key of ['bulletCap', 'enemyBulletCap', 'enemyCap', 'enemyGroup']) assert.equal(profile[key], desktop[key]);
      assert.ok(profile.vfxCap <= base.vfxCap);
    }
  }
});

test('full projectile pool defers the entire shotgun volley without spending ammo or advancing cadence', () => {
  const state = { weapon: { projectiles: 4 }, mods: {}, flags: { backShot: true, fanFire: true }, ammo: 1, shots: 9 };
  const combat = Object.create(CombatSystem.prototype);
  combat.scene = { state, time: { now: 150 }, bullets: { maxSize: 420, getLength: () => 410 } };
  combat.fire(1, 0);
  assert.equal(state.ammo, 1);
  assert.equal(state.shots, 9);
  assert.equal(combat.scene.deferredVolleys, 1);
  assert.equal(combat.nextShotAt, 200);
});

test('secondary bullets cannot consume slots reserved for an in-flight volley', () => {
  const combat = Object.create(CombatSystem.prototype);
  combat.reservedSlots = 4;
  combat.scene = { bullets: { maxSize: 420, getLength: () => 416, create() { throw new Error('reservation consumed'); } } };
  assert.equal(combat.spawnBullet(0, 0, 0, { sourceType: 'splinter' }), null);
  assert.equal(combat.reservedSlots, 4);
});

test('record sync retries only failed operations and coalesces repeated retry presses', async () => {
  let saves = 0, scores = 0;
  const statuses = [];
  const sync = new ResultSync({ profile: async () => { saves++; return true; }, score: async () => ++scores > 1 }, (s) => statuses.push(s));
  const first = sync.start();
  assert.equal(sync.start(), first);
  assert.equal(await first, false);
  assert.equal(await sync.start(), true);
  assert.equal(saves, 1);
  assert.equal(scores, 2);
  assert.deepEqual(statuses, ['saving', 'retry', 'saving', 'saved']);
});

test('a hung host request exposes retry after a bounded timeout', async () => {
  const sync = new ResultSync({ score: () => new Promise(() => {}) }, () => {}, 10);
  assert.equal(await sync.start(), false);
});

test('private storage and malformed settings recover to safe defaults', () => {
  assert.deepEqual(loadPreferences({ getItem() { throw new Error('blocked'); } }), normalizePreferences());
  assert.equal(normalizePreferences({ effects: 'invalid' }).effects, 'auto');
});

test('frame monitor measures rolling p95 and counts load without paused wall time', () => {
  const monitor = new FrameMonitor();
  for (let i = 0; i < 180; i++) monitor.add(20, i, i * 2);
  monitor.add(5000);
  assert.deepEqual(monitor.snapshot(), { fps: 50, p95: 20, slowPercent: 0, peakBullets: 179, peakEnemies: 358 });
});

test('endRun displays results immediately and late save responses cannot update a replay', async () => {
  globalThis.Phaser = { Scene: class {} };
  const { GameScene } = await import('../src/game/GameScene.js?build=20261208b');
  const originalDocument = globalThis.document;
  globalThis.document = { getElementById: () => null };
  let finish, shown = 0, board = 0;
  const pending = new Promise((resolve) => { finish = resolve; });
  const scene = {
    state: { kills: 0, bosses: 0, level: 1, elapsed: 10 }, runScore: 0,
    profile: { runs: 0, wins: 0, totalKills: 0 }, inputController: { reset() {} },
    physics: { pause() {} }, enemyBullets: { clear() {} }, enemySystem: {},
    platform: { saveProfile: () => pending, submitScore: () => pending, friends: async () => [] },
    ui: { showResult() { shown++; }, renderFriends() { board++; }, setResultSync() {} },
  };
  try {
    await GameScene.prototype.endRun.call(scene, false);
    assert.equal(shown, 1, 'network is still unresolved');
    scene.ui.resultToken = null;
    finish(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(board, 0);
    assert.equal(shown, 1);
  } finally { globalThis.document = originalDocument; delete globalThis.Phaser; }
});
