import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAMAGE_SOURCE, EnemySystem, PLAYER_INVULNERABILITY_BLINK_MS, PLAYER_INVULNERABILITY_MS,
} from '../src/game/EnemySystem.js?build=20261208d';
import { WEAPON_SKIN_ALPHA } from '../src/game/SkinPresentation.js';

function makeAlphaNode(alpha) {
  return { alpha, setAlpha(value) { this.alpha = value; return this; } };
}

function makeScene({ premium = false } = {}) {
  let damageCalls = 0;
  let voiceCalls = 0;
  const player = {
    active: true,
    alpha: 1,
    x: 0,
    y: 0,
    setAlpha(alpha) { this.alpha = alpha; return this; },
    setTint() { return this; },
    setTintMode() { return this; },
    clearTint() { return this; },
  };
  return {
    get damageCalls() { return damageCalls; },
    get voiceCalls() { return voiceCalls; },
    physics: { add: { overlap() {} } },
    player,
    enemies: {},
    enemyBullets: {},
    ended: false,
    weaponSkin: {
      weapon: makeAlphaNode(WEAPON_SKIN_ALPHA),
    },
    weaponAudio: { playVoice() { voiceCalls += 1; } },
    lastInput: { moveX: 0, moveY: 0 },
    state: {
      flags: {},
      skin: premium ? { id: 'test-premium' } : null,
      isInvincible: false,
      takeDamage() { damageCalls += 1; return { blocked: false, dead: false }; },
    },
    time: { now: 1000, delayedCall() {} },
    tweens: { add() { return { stop() {} }; } },
    cameras: { main: { shake() {} } },
    combat: { explode() {} },
    ui: { toast() {} },
    endRun() {},
  };
}

test('one hit grants synchronized i-frames that block every stacked damage source', () => {
  const previousPhaser = globalThis.Phaser;
  globalThis.Phaser = { TintModes: { FILL: 1 } };
  try {
    const scene = makeScene();
    const system = new EnemySystem(scene);

    assert.equal(system.damagePlayer(1, DAMAGE_SOURCE.PROJECTILE), true);
    assert.equal(system.playerInvulnerableUntil, 1000 + PLAYER_INVULNERABILITY_MS);
    assert.equal(system.lastDamageSource, DAMAGE_SOURCE.PROJECTILE);
    assert.equal(scene.damageCalls, 1);
    assert.equal(scene.state.isInvincible, true);
    assert.equal(scene.player.alpha, .28);
    assert.ok(Math.abs(scene.weaponSkin.weapon.alpha - WEAPON_SKIN_ALPHA * .28) < 1e-10);

    assert.equal(system.damagePlayer(1, DAMAGE_SOURCE.ENEMY), false);
    assert.equal(system.damagePlayer(1, DAMAGE_SOURCE.BARRIER), false);
    assert.equal(scene.damageCalls, 1);

    scene.time.now += PLAYER_INVULNERABILITY_BLINK_MS;
    system.updatePlayerInvulnerability();
    assert.equal(scene.state.isInvincible, true);
    assert.equal(scene.player.alpha, 1);
    assert.equal(scene.weaponSkin.weapon.alpha, WEAPON_SKIN_ALPHA);

    scene.time.now += PLAYER_INVULNERABILITY_MS - PLAYER_INVULNERABILITY_BLINK_MS - 1;
    assert.equal(system.damagePlayer(1), false);
    assert.equal(scene.damageCalls, 1);

    scene.time.now += 1;
    assert.equal(system.damagePlayer(1), true);
    assert.equal(scene.damageCalls, 2);

    scene.time.now += PLAYER_INVULNERABILITY_MS;
    system.updatePlayerInvulnerability();
    assert.equal(scene.state.isInvincible, false);
    assert.equal(scene.player.alpha, 1);
    assert.equal(scene.weaponSkin.weapon.alpha, WEAPON_SKIN_ALPHA);
  } finally {
    globalThis.Phaser = previousPhaser;
  }
});

test('a hit in the step that opened an upgrade choice never lands, so the run cannot end behind it', () => {
  const previousPhaser = globalThis.Phaser;
  globalThis.Phaser = { TintModes: { FILL: 1 } };
  try {
    const scene = makeScene();
    let ends = 0;
    scene.endRun = () => { ends += 1; };
    scene.state.takeDamage = () => { scene.damageTaken = (scene.damageTaken || 0) + 1; return { blocked: false, dead: true }; };
    const system = new EnemySystem(scene);

    scene.choiceOpen = true;
    for (const source of Object.values(DAMAGE_SOURCE)) assert.equal(system.damagePlayer(99, source), false);
    assert.equal(scene.damageTaken, undefined);
    assert.equal(ends, 0);
    assert.equal(system.playerInvulnerableUntil, 0, 'a refused hit starts no i-frames');

    scene.choiceOpen = false;
    assert.equal(system.damagePlayer(99, DAMAGE_SOURCE.ENEMY), true);
    assert.equal(scene.damageTaken, 1);
    assert.equal(ends, 1);
  } finally {
    globalThis.Phaser = previousPhaser;
  }
});

test('weapon skins preserve the original hero blink and add no hurt voice', () => {
  const previousPhaser = globalThis.Phaser;
  globalThis.Phaser = { TintModes: { FILL: 1 } };
  try {
    const scene = makeScene({ premium: true });
    const system = new EnemySystem(scene);
    assert.equal(system.damagePlayer(1, DAMAGE_SOURCE.ENEMY), true);
    assert.equal(system.playerInvulnerableUntil, 1000 + PLAYER_INVULNERABILITY_MS);
    assert.equal(scene.player.alpha, .28, 'weapon skins must not change the original hero blink');
    assert.ok(Math.abs(scene.weaponSkin.weapon.alpha - WEAPON_SKIN_ALPHA * .28) < 1e-10);
    assert.equal(scene.voiceCalls, 0);
    assert.equal(scene.damageCalls, 1);
    assert.equal(system.damagePlayer(1, DAMAGE_SOURCE.ENEMY), false);
    assert.equal(scene.damageCalls, 1, 'presentation must not change i-frame collision mechanics');
  } finally {
    globalThis.Phaser = previousPhaser;
  }
});

test('a Boomer arms on contact and only damages when its windup explodes', () => {
  let damageCalls = 0;
  let kills = 0;
  let armed = 0;
  const enemy = {
    active: true, x: 0, y: 0,
    enemyDef: { id: 'boomer', damage: 1 },
    nextContactAt: 0,
    setVelocity() {},
  };
  const system = {
    scene: {
      time: { now: 1000 },
      player: { x: 0, y: 0 },
      flashEffect() {},
      combat: { killEnemy() { kills += 1; } },
    },
    armBoomer() { armed += 1; enemy.boomerExplodesAt = 1700; },
    damagePlayer(amount, source) {
      damageCalls += amount;
      assert.equal(source, DAMAGE_SOURCE.BOOMER);
      return true;
    },
  };
  EnemySystem.prototype.touchPlayer.call(system, enemy);
  assert.equal(damageCalls, 0);
  assert.equal(kills, 0);
  assert.equal(armed, 1);
  const previousPhaser = globalThis.Phaser;
  globalThis.Phaser = { Math: { Distance: { Between: () => 0 } } };
  try {
    EnemySystem.prototype.explodeBoomer.call(system, enemy);
    assert.equal(damageCalls, 1);
    assert.equal(kills, 1);
  } finally {
    globalThis.Phaser = previousPhaser;
  }
});

test('a Boomer explosion kills nearby regular enemies but spares bosses and distant troops', () => {
  const source = { active: true, x: 0, y: 0, enemyDef: { id: 'boomer' } };
  const nearby = { active: true, x: 80, y: 0, enemyDef: { id: 'tentacle' } };
  const distant = { active: true, x: 140, y: 0, enemyDef: { id: 'tentacle' } };
  const boss = { active: true, x: 40, y: 0, enemyDef: { id: 'elder', boss: true } };
  const killed = [];
  const previousPhaser = globalThis.Phaser;
  globalThis.Phaser = { Math: { Distance: { Between: (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by) } } };
  try {
    const system = {
      scene: {
        player: { x: 500, y: 500 },
        enemies: { getChildren: () => [source, nearby, distant, boss] },
        combat: { killEnemy(enemy, detail) { killed.push({ enemy, detail }); } },
        flashEffect() {},
      },
      damagePlayer() { throw new Error('player is outside the blast'); },
    };
    EnemySystem.prototype.explodeBoomer.call(system, source);
    assert.deepEqual(killed.map(({ enemy }) => enemy), [nearby, source]);
    assert.equal(killed[0].detail.friendlyFire, true);
    assert.equal(killed[1].detail.boomerExplosion, true);
    assert.equal(killed.some(({ enemy }) => enemy === distant || enemy === boss), false);
  } finally {
    globalThis.Phaser = previousPhaser;
  }
});

test('burn damage keeps a visible flame pulse on the affected enemy', () => {
  let damage = 0;
  const flashes = [];
  const enemy = {
    active: true, x: 80, y: 120, displayHeight: 50,
    enemyDef: { boss: false },
    status: { burnUntil: 5000, burnTick: 0, burnDamage: 1.5, freezeUntil: 0 },
    setTint(value) { this.tint = value; },
    clearTint() {},
  };
  const system = {
    scene: {
      time: { now: 1000 },
      combat: { damageEnemy(_enemy, amount) { damage += amount; } },
      flashEffect(x, y, row, scale) { flashes.push({ x, y, row, scale }); },
    },
  };
  EnemySystem.prototype.updateStatuses.call(system, enemy, 1000);
  assert.equal(damage, 1.5);
  assert.equal(enemy.tint, 0xff7a38);
  assert.deepEqual(flashes, [{ x: 80, y: 116, row: 2, scale: .2 }]);
  assert.equal(enemy.status.burnTick, 1500);
});
