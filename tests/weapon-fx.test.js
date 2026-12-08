import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { FX_ART } from '../src/config/assets.js';
import { HEROES } from '../src/data/heroes.js';
import { WEAPONS } from '../src/data/weapons.js';
import { CombatSystem } from '../src/game/CombatSystem.js?build=20261207s';
import { EnemySystem } from '../src/game/EnemySystem.js?build=20261208d';
import {
  BOSS_HIT_STOP_GAP_MS, BOSS_HIT_STOP_MS, HIT_FLASH_GAP_MS, HIT_FLASH_MS, flashHit, holdHitStop, resetHitFeedback, settleHitFlash,
} from '../src/game/HitFeedback.js?build=20261207q';
import { projectileCollisionRadius } from '../src/game/ProjectileGeometry.js';
import { RunState } from '../src/game/RunState.js';
import { ejectCasings } from '../src/game/ShellCasings.js?build=20261207r';
import { PROJECTILE_EFFECTS, WeaponFx, fxAnimationKey } from '../src/game/WeaponFx.js?build=20261207s';
import { presentWeaponShot } from '../src/game/WeaponPresentation.js?build=20261207s';

globalThis.Phaser = {
  BlendModes: { ADD: 1, NORMAL: 0 },
  TintModes: { MULTIPLY: 0, FILL: 1 },
  Animations: { Events: { ANIMATION_COMPLETE: 'animationcomplete' } },
  Math: { DegToRad: (value) => value * Math.PI / 180, FloatBetween: () => .25 },
};

const asset = (path) => new URL(`../${path.split('?')[0].replace(/^\.\//, '')}`, import.meta.url);
const manifest = JSON.parse(await readFile(asset(FX_ART.base.manifest), 'utf8'));
const atlas = JSON.parse(await readFile(asset(FX_ART.base.json), 'utf8'));

function sprite(x = 0, y = 0, key = '', width = 64, height = 16) {
  const handlers = {};
  return {
    x, y, key, width, height, active: true, visible: true, scaleX: 1, scaleY: 1, originX: .5, originY: .5,
    rotation: 0, texture: { key }, frame: { name: 0, realWidth: width, realHeight: height },
    on(event, fn) { handlers[event] = fn; return this; },
    emit(event) { handlers[event]?.(); },
    setTexture(textureKey, frame) {
      this.texture = { key: textureKey };
      const source = atlas.frames[frame]?.sourceSize;
      this.frame = { name: frame, realWidth: source?.w ?? width, realHeight: source?.h ?? height };
      return this;
    },
    play(config) { this.playing = config; return this; },
    setFrame(frame) { this.frame = { ...this.frame, name: frame }; return this; },
    anims: { stop() {} },
    setOrigin(ox, oy) { this.originX = ox; this.originY = oy; return this; },
    setPosition(px, py) { this.x = px; this.y = py; return this; },
    setRotation(value) { this.rotation = value; return this; },
    setFlipY(value) { this.flipY = value; return this; },
    setScale(sx, sy = sx) { this.scaleX = sx; this.scaleY = sy; return this; },
    setAlpha(value) { this.alpha = value; return this; },
    setDepth(value) { this.depth = value; return this; },
    setBlendMode(value) { this.blendMode = value; return this; },
    setTint(value) { this.tint = value; return this; },
    setActive(value) { this.active = value; return this; },
    setVisible(value) { this.visible = value; return this; },
    destroy() { this.active = false; this.destroyed = true; },
    body: { velocity: {}, setCircle(radius, ox, oy) { Object.assign(this, { radius, ox, oy }); } },
  };
}

function fxScene(vfxCap = 3) {
  const created = new Map();
  const made = [];
  const scene = {
    performance: { vfxCap }, activeVfx: 0, made,
    anims: { exists: (key) => created.has(key), create: (config) => created.set(config.key, config) },
    add: { sprite: (x, y, key) => { const s = sprite(x, y, key); made.push(s); return s; } },
  };
  scene.fx = new WeaponFx(scene, { set: 'base', key: FX_ART.base.key, manifest });
  scene.animations = created;
  return scene;
}

test('the effect atlas holds every frame its manifest names, each the full drawn square', async () => {
  const meta = await sharp(fileURLToPath(asset(FX_ART.base.atlas))).metadata();
  assert.ok(meta.width <= 4096 && meta.height <= 4096);
  assert.deepEqual([atlas.meta.size.w, atlas.meta.size.h], [meta.width, meta.height]);
  for (const [name, fx] of Object.entries(manifest.effects)) {
    assert.ok(fx.frames >= 4 && fx.fps > 0 && fx.world > 0 && fx.px >= fx.world * 2.4, `${name} is sharp on a phone`);
    for (let index = 0; index < fx.frames; index++) {
      const frame = atlas.frames[`${name}-${index}`];
      assert.ok(frame, `${name}-${index}`);
      assert.deepEqual(frame.sourceSize, { w: fx.px, h: fx.px }, 'trimmed frames keep the anchor where it was drawn');
    }
  }
  for (const weaponId of Object.keys(WEAPONS)) {
    for (const kind of ['muzzle', 'shot', 'impact']) assert.ok(manifest.effects[`${weaponId}-${kind}`], `${weaponId}-${kind}`);
  }
  for (const effect of Object.values(PROJECTILE_EFFECTS)) assert.equal(manifest.effects[effect].loop, true);
  assert.ok(manifest.effects['ash-burst'] && manifest.effects['flame-trail']);
});

test('every effect gets one animation, and pooled sprites go back when it ends', () => {
  const scene = fxScene(3);
  assert.equal(scene.animations.size, Object.keys(manifest.effects).length);
  assert.equal(scene.animations.get(fxAnimationKey('base', 'revolver-shot')).repeat, -1);
  const first = scene.fx.play('revolver-impact', 10, 20, { rotation: 1 });
  assert.equal(scene.activeVfx, 1);
  assert.equal(first.scaleX, manifest.effects['revolver-impact'].world / manifest.effects['revolver-impact'].px);
  first.emit('animationcomplete');
  assert.equal(scene.activeVfx, 0);
  assert.equal(first.visible, false);
  assert.equal(scene.fx.play('revolver-muzzle', 0, 0), first, 'an idle sprite is reused, not made again');
  assert.equal(scene.made.length, 1);
});

test('effects stay inside the shared budget; only a more important one pushes another out', () => {
  const scene = fxScene(3);
  scene.activeVfx = 1; // An older flash already uses part of the budget.
  const a = scene.fx.play('flame-trail', 0, 0, { priority: 0 });
  const b = scene.fx.play('shotgun-impact', 0, 0, { priority: 2 });
  assert.ok(a && b);
  assert.equal(scene.fx.play('flame-trail', 0, 0, { priority: 0 }), null, 'a full budget drops an equal effect');
  assert.equal(scene.activeVfx, 3);
  const muzzle = scene.fx.play('shotgun-muzzle', 0, 0, { priority: 3 });
  assert.equal(muzzle, a, 'the least important effect made room');
  assert.equal(scene.activeVfx, 3);
  scene.fx.destroy();
  assert.equal(scene.activeVfx, 1, 'destroying the pool returns only its own share');
});

test('a plain gun bullet keeps its exact hitbox under the drawn projectile', () => {
  for (const weapon of Object.values(WEAPONS)) for (const sizeMul of [.4, 1, 1.8]) {
    const scene = {
      state: new RunState(HEROES.shana, weapon, null), player: sprite(100, 200),
      time: { now: 1000 }, bullets: { create: (x, y, key) => sprite(x, y, key) }, enemies: { getChildren: () => [] },
      physics: { add: { overlap() {} }, velocityFromRotation(angle, speed, v) { v.x = Math.cos(angle) * speed; v.y = Math.sin(angle) * speed; } },
    };
    scene.weaponFx = fxScene(32).fx;
    const combat = new CombatSystem(scene);
    const size = weapon.bulletSize * sizeMul;
    const bullet = combat.spawnBullet(100, 200, .4, { size, texture: weapon.projectileTexture, weaponId: weapon.id, skin: null });
    const effect = PROJECTILE_EFFECTS[weapon.projectileTexture];
    assert.equal(bullet.texture.key, FX_ART.base.key);
    assert.equal(bullet.playing.key, fxAnimationKey('base', effect));
    assert.ok(Math.abs(bullet.body.radius * bullet.scaleX - projectileCollisionRadius(size)) < 1e-9, `${weapon.id} radius`);
    assert.equal(bullet.collisionRadius, projectileCollisionRadius(size));
    assert.ok(Math.abs(bullet.body.ox + bullet.body.radius - bullet.frame.realWidth * bullet.originX) < 1e-9, 'centred on the bullet');
    assert.ok(Math.abs(bullet.body.oy + bullet.body.radius - bullet.frame.realHeight * bullet.originY) < 1e-9);
  }
});

test('a skinned bullet keeps its premium look', () => {
  const scene = fxScene(8);
  const bullet = sprite(0, 0, 'bullet-revolver');
  bullet.skin = { id: 'any' };
  assert.equal(scene.fx.styleProjectile(bullet, 8), false);
  assert.equal(bullet.texture.key, 'bullet-revolver');
});

test('a hit flashes the body as a silhouette of its own tint, and the flash ends on time', () => {
  const enemy = sprite();
  enemy.enemyDef = { id: 'tentacle' };
  enemy.setTintMode = (mode) => { enemy.tintMode = mode; return enemy; };
  enemy.clearTint = () => { enemy.tintMode = 0; enemy.tint = 0xffffff; return enemy; };
  enemy.status = { burnUntil: 0, freezeUntil: 0 };
  assert.equal(flashHit(enemy, 1000), true);
  assert.equal(enemy.tintMode, Phaser.TintModes.FILL);
  const system = { scene: { combat: {}, flashEffect() {} } };
  EnemySystem.prototype.updateStatuses.call(system, enemy, 1000 + HIT_FLASH_MS - 1);
  assert.equal(enemy.tintMode, Phaser.TintModes.FILL, 'the status pass does not cut the flash short');
  flashHit(enemy, 1000 + HIT_FLASH_MS - 1);
  assert.equal(enemy.hitFlashUntil, 1000 + HIT_FLASH_MS, 'steady fire does not keep the body white');
  settleHitFlash(enemy, 1000 + HIT_FLASH_MS);
  assert.equal(enemy.tintMode, Phaser.TintModes.MULTIPLY);
  flashHit(enemy, 1000 + HIT_FLASH_GAP_MS - 1);
  assert.equal(enemy.tintMode, Phaser.TintModes.MULTIPLY, 'the next flash waits for the gap');
  flashHit(enemy, 2000);
  resetHitFeedback(enemy);
  assert.equal(enemy.tintMode, Phaser.TintModes.MULTIPLY, 'a reused enemy starts clean');
});

test('a boss pose freezes briefly per hit, never during an action', () => {
  const boss = sprite();
  boss.enemyDef = { id: 'elder', boss: true };
  boss.setTintMode = () => boss;
  boss.anims = { timeScale: 1 };
  flashHit(boss, 1000);
  holdHitStop(boss, 1000 + BOSS_HIT_STOP_MS - 1);
  assert.equal(boss.anims.timeScale, 0);
  boss.anims.timeScale = .8; // The move animation sets its stride every frame.
  holdHitStop(boss, 1000 + BOSS_HIT_STOP_MS);
  assert.equal(boss.anims.timeScale, .8);
  flashHit(boss, 1000 + BOSS_HIT_STOP_GAP_MS - 1);
  assert.equal(boss.hitStopUntil, 0, 'a fast gun cannot keep a boss frozen');
  boss.creatureAction = 'windup';
  flashHit(boss, 5000);
  holdHitStop(boss, 5001);
  assert.equal(boss.anims.timeScale, .8, 'a wind-up always lasts as long as its warning');
});

test('shot recoil shake follows the screen-shake setting', () => {
  for (const shake of [true, false]) {
    let shakes = 0;
    const scene = {
      state: new RunState(HEROES.shana, WEAPONS.revolver, null), player: sprite(100, 200),
      ui: { preferences: { shake } }, cameras: { main: { shake: () => { shakes++; } } },
      add: { rectangle: () => sprite(), circle: () => sprite() }, tweens: { add() {} },
    };
    scene.weaponFx = fxScene(8).fx;
    presentWeaponShot(scene, 0);
    assert.equal(shakes, shake ? 1 : 0);
  }
});

function casingScene(vfxCap = 32) {
  const scene = fxScene(vfxCap);
  scene.weaponFx = scene.fx;
  scene.player = Object.assign(sprite(100, 200, 'hero', 60, 78), { depth: 25, displayHeight: 78 });
  scene.facing = { x: 1, y: 0 };
  scene.time = { paused: false };
  return scene;
}
const step = (scene, ms) => { for (let t = 0; t < ms; t += 16) scene.fx.syncFollowers(0, 16); };

test('a reload drops one spent case per shot fired at the hero\'s feet, and they fade away', () => {
  const scene = casingScene();
  let n = 0;
  const random = () => [0, .5, .99][n++ % 3];
  assert.equal(ejectCasings(scene, 'crossbow', 1, random), 0, 'a bolt leaves no case');
  assert.equal(ejectCasings(scene, 'flame', 12, random), 0);
  assert.equal(ejectCasings(scene, 'revolver', 0, random), 0, 'nothing fired, nothing drops');
  assert.equal(ejectCasings(scene, 'revolver', 9, random), 6, 'at most a full cylinder');
  const cases = scene.fx.live.slice();
  for (const entry of cases) {
    assert.equal(entry.sprite.blendMode, Phaser.BlendModes.NORMAL, 'a solid case, not a glow');
    assert.ok(Math.abs(entry.motion.dx) <= 6, 'a revolver drops its cases under the gun');
    assert.equal(entry.sprite.depth, 24);
  }
  step(scene, 480);
  for (const entry of cases) {
    assert.ok(Math.abs(entry.sprite.y - (200 + 78 * .4)) <= 6, 'landed at the feet');
    assert.match(entry.sprite.frame.name, /^revolver-casing-[03]$/, 'lying flat');
    assert.equal(entry.sprite.alpha, 1);
  }
  scene.time.paused = true;
  const resting = cases.map((entry) => entry.sprite.alpha);
  step(scene, 2000);
  assert.deepEqual(cases.map((entry) => entry.sprite.alpha), resting, 'a pause holds them');
  scene.time.paused = false;
  step(scene, 1300);
  assert.equal(scene.fx.live.length, 0);
  assert.equal(scene.activeVfx, 0);
  scene.facing = { x: -1, y: 0 };
  assert.equal(ejectCasings(scene, 'shotgun', 2, random), 2);
  assert.ok(scene.fx.live.every((entry) => entry.motion.dx >= 16 && entry.sprite.frame.name.startsWith('shotgun-shell')),
    'a shotgun throws its shells back, behind a hero facing left');
});

test('a case pushed out of a full budget stops moving with it', () => {
  const scene = casingScene(2);
  ejectCasings(scene, 'revolver', 2, () => .5);
  const [first] = scene.fx.live;
  const impact = scene.fx.play('revolver-impact', 7, 9, { priority: 2 });
  assert.equal(impact, first.sprite);
  assert.equal(first.motion, null);
  step(scene, 100);
  assert.deepEqual([impact.x, impact.y, impact.blendMode], [7, 9, Phaser.BlendModes.ADD]);
});

test('reloading drops the cases of the shots fired and keeps the reload itself as it was', () => {
  const scene = casingScene();
  scene.state = new RunState(HEROES.shana, WEAPONS.revolver, null);
  scene.state.ammo = 2;
  Object.assign(scene, { enemies: { getChildren: () => [] }, physics: { add: { overlap() {} } } });
  const combat = new CombatSystem(scene);
  combat.startReload();
  assert.equal(scene.fx.live.length, 4);
  assert.deepEqual([scene.state.reloading, scene.state.reloadProgress, scene.state.ammo], [true, 0, 2]);
});
