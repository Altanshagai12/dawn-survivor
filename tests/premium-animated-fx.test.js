import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { FX_ART } from '../src/config/assets.js';
import { HEROES } from '../src/data/heroes.js';
import { PREMIUM_SKINS } from '../src/data/skins.js';
import { WEAPONS } from '../src/data/weapons.js';
import { PremiumVfxDirector } from '../src/game/PremiumVfxDirector.js?build=20261207r';
import { RunState } from '../src/game/RunState.js';
import { WeaponFx, fxAnimationKey } from '../src/game/WeaponFx.js?build=20261207r';

globalThis.Phaser = {
  BlendModes: { ADD: 1, NORMAL: 0 },
  Animations: { Events: { ANIMATION_COMPLETE: 'animationcomplete' } },
  Math: { Linear: (a, b, t) => a + (b - a) * t },
};

// A skin set has the same kinds as the plain one; borrow its frames under the skin names.
const base = JSON.parse(await readFile(new URL(`../${FX_ART.base.manifest.split('?')[0].slice(2)}`, import.meta.url), 'utf8'));
const manifest = { effects: {
  muzzle: base.effects['revolver-muzzle'], impact: base.effects['revolver-impact'], trail: base.effects['flame-trail'],
  ...Object.fromEntries(Object.keys(WEAPONS).map((id) => [`${id}-shot`, base.effects[`${id}-shot`]])),
} };

function node(x = 0, y = 0, key = '') {
  const handlers = {};
  return {
    x, y, active: true, visible: true, scaleX: 1, scaleY: 1, rotation: 0, texture: { key }, frame: { name: 0 },
    on(event, fn) { (handlers[event] ||= []).push(fn); return this; },
    once(event, fn) { return this.on(event, fn); },
    emit(event) { (handlers[event] || []).forEach((fn) => fn()); },
    setTexture(textureKey, frame) { this.texture = { key: textureKey }; this.frame = { name: frame }; return this; },
    play(config) { this.playing = config; return this; }, anims: { stop() {} },
    setOrigin(ox, oy) { this.originX = ox; this.originY = oy; return this; },
    setPosition(px, py) { this.x = px; this.y = py; return this; },
    setRotation(value) { this.rotation = value; return this; },
    setFlipY(value) { this.flipY = value; return this; },
    setScale(sx, sy = sx) { this.scaleX = sx; this.scaleY = sy; return this; },
    setAlpha(value) { this.alpha = value; return this; },
    setDepth(value) { this.depth = value; return this; },
    setBlendMode() { return this; },
    setActive(value) { this.active = value; return this; },
    setVisible(value) { this.visible = value; return this; },
    destroy() { this.active = false; this.emit('destroy'); },
  };
}

function sceneFor(skin, weaponId = 'revolver', cap = 48) {
  const listeners = {};
  const scene = {
    state: new RunState(HEROES[skin.heroId], WEAPONS[weaponId], skin), player: node(100, 200),
    performance: { premiumVfxCap: cap, vfxCap: 32, mobile: true }, time: { now: 1000 }, activePremiumVfx: 0,
    images: [], sprites: [],
    add: {
      image(x, y) { const made = node(x, y); scene.images.push(made); return made; },
      sprite(x, y, key) { const made = node(x, y, key); scene.sprites.push(made); return made; },
    },
    anims: { exists: () => false, create() {}, remove() {} },
    events: { on(event, fn, ctx) { listeners[event] = fn.bind(ctx); }, off() {}, fire: (event) => listeners[event]?.() },
  };
  scene.premiumVfx = new PremiumVfxDirector(scene, skin);
  scene.skinFx = new WeaponFx(scene, {
    set: skin.id, key: `fx-${skin.id}`, manifest,
    budget: { counter: 'activePremiumVfx', cap: 'premiumVfxCap' }, othersLive: () => scene.premiumVfx.liveCount(),
  });
  scene.premiumVfx.useAnimated(scene.skinFx);
  return scene;
}

function bulletFor(scene, weaponId, angle = .5) {
  const bullet = node(140, 210, 'bullet-x');
  Object.assign(bullet, { skin: scene.state.skin, weaponId, trajectoryAngle: angle, collisionRadius: 5 });
  return bullet;
}

test('a skinned bullet keeps its hit-sized core and carries the drawn projectile with it', () => {
  for (const skin of Object.values(PREMIUM_SKINS)) for (const weaponId of Object.keys(WEAPONS)) {
    const scene = sceneFor(skin, weaponId);
    const bullet = bulletFor(scene, weaponId);
    scene.premiumVfx.styleProjectile(bullet, WEAPONS[weaponId].bulletSize, weaponId);
    assert.equal(bullet.texture.key, skin.vfxKey, 'the core stays on the skin art the parity tests pin');
    assert.equal(scene.images.length, 0, 'no still aura when the animated projectile is drawn');
    const [follower] = scene.skinFx.live.map((entry) => entry.sprite);
    assert.equal(follower.playing.key, fxAnimationKey(skin.id, `${weaponId}-shot`));
    bullet.setPosition(300, 260);
    bullet.trajectoryAngle = 1.1;
    scene.events.fire('postupdate');
    assert.deepEqual([follower.x, follower.y, follower.rotation], [300, 260, 1.1], 'it follows the real flight');
    bullet.destroy();
    assert.equal(scene.skinFx.live.length, 0);
    assert.equal(scene.activePremiumVfx, 0);
  }
});

test('muzzle, trail and impact are drawn animated; status marks keep their still frames', () => {
  const skin = Object.values(PREMIUM_SKINS)[3];
  const scene = sceneFor(skin, 'shotgun');
  scene.premiumVfx.shot(0, [-.3, -.1, .1, .3]);
  assert.deepEqual(scene.skinFx.live.map((entry) => entry.sprite.playing.key), [fxAnimationKey(skin.id, 'muzzle')]);
  assert.equal(scene.images.length, 0, 'no still muzzle or launch afterimages');
  const bullet = bulletFor(scene, 'shotgun');
  scene.premiumVfx.styleProjectile(bullet, 6, 'shotgun');
  scene.time.now = 5000;
  scene.premiumVfx.trail(bullet);
  bullet.burnChance = 1;
  scene.premiumVfx.impact(bullet, 150, 150);
  const keys = scene.skinFx.live.map((entry) => entry.sprite.playing.key);
  assert.ok(keys.includes(fxAnimationKey(skin.id, 'trail')) && keys.includes(fxAnimationKey(skin.id, 'impact')));
  assert.equal(scene.images.length, 1, 'only the burn status mark is a still frame');
});

test('the animated set and the still frames share one premium budget', () => {
  const skin = Object.values(PREMIUM_SKINS)[0];
  const scene = sceneFor(skin, 'revolver', 4);
  for (let index = 0; index < 3; index++) scene.premiumVfx.status('burn', 0, 0);
  assert.equal(scene.premiumVfx.liveCount(), 3);
  assert.ok(scene.skinFx.play('impact', 0, 0, { priority: 2 }));
  assert.equal(scene.skinFx.play('trail', 0, 0, { priority: 0 }), null, 'the cap counts both kinds');
  assert.equal(scene.premiumVfx.emit(12, 0, 0, { priority: 1 }), null);
  scene.skinFx.destroy({ removeAnimations: true });
  assert.equal(scene.activePremiumVfx, 0);
});
