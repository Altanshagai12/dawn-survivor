// Heroes redrawn with the pose-guided art (assets/characters/<id>): the art itself,
// the animation state machine, and how the game loads and ends a run with them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { checkCharacterArt } from '../scripts/art/check-character-art.mjs';
import { CHARACTER_ART, CREATURE_ART, FX_ART, QUIP_BUBBLE, WEAPON_ART, skinFxArt } from '../src/config/assets.js';
import { ENEMY_ART_IDS } from '../src/game/CreatureArtLibrary.js';
import { HEROES } from '../src/data/heroes.js';
import { PREMIUM_SKINS } from '../src/data/skins.js';
import { WEAPONS } from '../src/data/weapons.js';
import {
  HeroAnimator, drawnDirection, heroAnimationKey, isBackpedal, runTimeScale, stickyDirectionRow,
} from '../src/game/HeroAnimator.js';
import { RunState } from '../src/game/RunState.js';
import { PLAYER_DISPLAY_HEIGHT, playerHitboxGeometry } from '../src/game/PlayerHitbox.js';

globalThis.Phaser = { Scene: class {}, BlendModes: { ADD: 1 }, Math: { Linear: (a, b, t) => a + (b - a) * t } };
globalThis.matchMedia = () => ({ matches: false });
if (!globalThis.navigator) globalThis.navigator = { hardwareConcurrency: 8 };
const { GameScene } = await import('../src/game/GameScene.js?build=20261208b');

const manifestOf = (id) => JSON.parse(fs.readFileSync(new URL(`../assets/characters/${id}/manifest.json`, import.meta.url)));
const close = (a, b) => Math.abs(a - b) < 1e-9;

test('every redrawn hero passes the art check (feet, hands, frames, budget, no green)', async () => {
  for (const id of Object.keys(CHARACTER_ART)) assert.deepEqual(await checkCharacterArt(id), [], id);
});

test('the body turns only once the aim is clearly in the next direction', () => {
  const at = (deg) => [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)];
  assert.equal(stickyDirectionRow(...at(0), null), 2);
  // East / south-east boundary is 22.5°; the turn waits 0.14 rad (8°) past it.
  assert.equal(stickyDirectionRow(...at(26), 2), 2);
  assert.equal(stickyDirectionRow(...at(32), 2), 3);
  assert.equal(stickyDirectionRow(...at(19), 3), 3);
  assert.equal(stickyDirectionRow(...at(12), 3), 2);
  assert.equal(stickyDirectionRow(0, 0, 6), 4, 'no aim falls back to facing the viewer');
  assert.deepEqual([5, 6, 7].map(drawnDirection), [
    { dir: 'SE', flipX: true }, { dir: 'E', flipX: true }, { dir: 'NE', flipX: true }]);
  assert.deepEqual([0, 2, 4].map((row) => drawnDirection(row).flipX), [false, false, false]);
});

test('stride speed follows ground speed and moving against the aim backpedals', () => {
  assert.equal(runTimeScale(100, 200), .5);
  assert.equal(runTimeScale(10, 200), .45);
  assert.equal(runTimeScale(1000, 200), 1.7);
  assert.equal(runTimeScale(100, 0), 1);
  assert.equal(isBackpedal(-1, 0, 1, 0), true);
  assert.equal(isBackpedal(-1, -1, 1, 0), true);
  assert.equal(isBackpedal(0, 1, 1, 0), false);
  assert.equal(isBackpedal(0, 0, 1, 0), false);
});

function fakeSprite() {
  const listeners = new Map();
  const sprite = {
    flipX: false, log: [],
    anims: {
      currentAnim: null, isPlaying: false, inReverse: false, timeScale: 1, currentFrame: { index: 1 },
      reverse() { this.inReverse = !this.inReverse; sprite.log.push(['reverse']); },
    },
    on(event, fn) { listeners.set(event, fn); return this; },
    off(event) { listeners.delete(event); return this; },
    complete(key) { listeners.get('animationcomplete')?.({ key }); },
    setFlipX(value) { this.flipX = value; return this; },
    start(key, startFrame, reverse) {
      Object.assign(this.anims, { currentAnim: { key }, isPlaying: true, inReverse: reverse });
      this.log.push([reverse ? 'playReverse' : 'play', key, startFrame]);
    },
    play({ key, startFrame }) { this.start(key, startFrame, false); },
    playReverse({ key, startFrame }) { this.start(key, startFrame, true); },
  };
  return sprite;
}

test('the animator runs, idles, backpedals, flinches and ends a run with the right pose', () => {
  const art = CHARACTER_ART.shana;
  const manifest = manifestOf('shana');
  const sprite = fakeSprite();
  const hero = new HeroAnimator(sprite, art, manifest, 200);
  const key = (anim, dir) => heroAnimationKey(art, anim, dir);

  hero.update({ x: 1, y: 0 }, { x: 1, y: 0 }, 100);
  assert.deepEqual(sprite.log.at(-1), ['play', key('run', 'E'), 0]);
  assert.equal(sprite.anims.timeScale, .5, 'firing slow-down slows the stride');
  hero.update({ x: 1, y: 0 }, { x: -1, y: 0 }, 200);
  assert.deepEqual(sprite.log.at(-1), ['reverse'], 'same run plays backwards, keeping its phase');
  assert.equal(sprite.anims.inReverse, true);
  sprite.anims.currentFrame = { index: 4 };
  hero.update({ x: 1, y: 1 }, { x: 1, y: 1 }, 200);
  assert.deepEqual(sprite.log.at(-1), ['play', key('run', 'SE'), 3], 'turning keeps the stride phase');
  hero.update({ x: -1, y: 0 }, { x: -1, y: 0 }, 200);
  assert.deepEqual(sprite.log.at(-1), ['play', key('run', 'E'), 3]);
  assert.equal(sprite.flipX, true, 'west is the east art mirrored');
  hero.update({ x: -1, y: 0 }, { x: 0, y: 0 }, 0);
  assert.deepEqual(sprite.log.at(-1), ['play', key('idle', 'E'), 0]);
  assert.equal(sprite.anims.timeScale, 1);

  hero.hurt();
  assert.deepEqual(sprite.log.at(-1), ['play', key('hurt', 'E'), 0]);
  const plays = sprite.log.length;
  hero.update({ x: 0, y: 1 }, { x: 0, y: 1 }, 200);
  assert.equal(sprite.log.length, plays, 'movement waits for the flinch');
  sprite.complete(key('hurt', 'E'));
  hero.update({ x: 0, y: 1 }, { x: 0, y: 1 }, 200);
  assert.deepEqual(sprite.log.at(-1), ['play', key('run', 'S'), 0]);

  hero.update({ x: -1, y: 0 }, { x: 0, y: 0 }, 0);
  let ended = 0;
  hero.finish(false, () => ended++);
  assert.deepEqual(sprite.log.at(-1), ['play', key('death', 'E'), 0]);
  assert.equal(sprite.flipX, true, 'the fall goes toward the side the hero faced');
  hero.hurt();
  assert.deepEqual(sprite.log.at(-1), ['play', key('death', 'E'), 0], 'no flinch during the fall');
  sprite.complete(key('death', 'E'));
  sprite.complete(key('death', 'E'));
  assert.equal(ended, 1);
  assert.equal(hero.endingMs(false), 800);

  hero.reset();
  hero.finish(true, () => ended++);
  assert.deepEqual(sprite.log.at(-1), ['play', key('victory', 'S'), 0]);
  assert.equal(sprite.flipX, false);
  sprite.complete(key('victory', 'S'));
  assert.equal(ended, 2);
  hero.destroy();
  sprite.complete(key('victory', 'S'));
  assert.equal(ended, 2);
});

test('a run loads only its hero atlas, manifest, the gun it holds, the three enemies (no boss yet), the weapon effects and the speech bubble', () => {
  const enemies = ENEMY_ART_IDS.flatMap((enemyId) => {
    const creature = CREATURE_ART[enemyId];
    return [['atlas', creature.key, creature.atlas, creature.json], ['json', creature.manifestKey, creature.manifest]];
  });
  for (const id of Object.keys(CHARACTER_ART)) for (const weapon of Object.values(WEAPONS)) {
    for (const skin of [null, ...Object.values(PREMIUM_SKINS)]) {
      const loaded = [];
      const scene = {
        textures: { exists: () => false }, cache: { json: { exists: () => false } },
        load: {
          atlas: (...args) => loaded.push(['atlas', ...args]), json: (...args) => loaded.push(['json', ...args]),
          image: (...args) => loaded.push(['image', ...args]), spritesheet: (...args) => loaded.push(['spritesheet', ...args]),
        },
      };
      GameScene.prototype.init.call(scene, { heroId: id, weaponId: weapon.id, skinId: skin?.id || null });
      GameScene.prototype.preload.call(scene);
      const art = CHARACTER_ART[id];
      const fx = [['atlas', FX_ART.base.key, FX_ART.base.atlas, FX_ART.base.json], ['json', FX_ART.base.manifestKey, FX_ART.base.manifest],
        ['atlas', QUIP_BUBBLE.key, QUIP_BUBBLE.atlas, QUIP_BUBBLE.json]];
      const own = [...enemies, ...fx, ['atlas', art.key, art.atlas, art.json], ['json', art.manifestKey, art.manifest]];
      assert.deepEqual(loaded, skin ? [
        ...own,
        ['spritesheet', skin.vfxKey, skin.vfxAtlas, { frameWidth: 256, frameHeight: 256 }],
        ['atlas', skinFxArt(skin.id).key, skinFxArt(skin.id).atlas, skinFxArt(skin.id).json],
        ['json', skinFxArt(skin.id).manifestKey, skinFxArt(skin.id).manifest],
        ['image', `skin-weapon-${skin.id}-${weapon.id}`, skin.weaponArt[weapon.id]],
      ] : [...own, ['image', `base-weapon-${weapon.id}`, WEAPON_ART[weapon.id]]], `${id}/${weapon.id}/${skin?.id}`);
    }
  }
});

function node(x = 0, y = 0, key = '', frame = 0, width = 256, height = 256) {
  return {
    active: true, alpha: 1, x, y, texture: { key }, frame: { name: frame }, scaleX: 1, scaleY: 1, width, height,
    get displayWidth() { return this.width * this.scaleX; },
    get displayHeight() { return this.height * this.scaleY; },
    setPosition(nx, ny) { this.x = nx; this.y = ny; return this; },
    setScale(sx, sy = sx) { this.scaleX = sx; this.scaleY = sy; return this; },
    setAlpha(alpha) { this.alpha = alpha; return this; },
    setDepth(depth) { this.depth = depth; return this; },
    setRotation(rotation) { this.rotation = rotation; return this; },
    setOrigin(ox, oy = ox) { this.originX = ox; this.originY = oy; return this; },
    setVisible(value) { this.visible = value; return this; },
    setFlipY(value) { this.flipY = value; return this; },
    setBlendMode() { return this; }, setDisplaySize() { return this; }, setStrokeStyle() { return this; },
    once() { return this; }, clearTint() { return this; }, destroy() { this.active = false; },
    body: {
      setSize(w, h) { this.width = w; this.height = h; return this; },
      setOffset(ox, oy) { this.offsetX = ox; this.offsetY = oy; return this; },
      setMaxVelocity() { return this; },
    },
  };
}

test('a redrawn hero keeps the original size and hitbox and always holds a separate gun', () => {
  for (const id of Object.keys(CHARACTER_ART)) {
    const manifest = manifestOf(id);
    const art = CHARACTER_ART[id];
    for (const skin of [null, Object.values(PREMIUM_SKINS)[0]]) {
      const animations = new Map();
      const images = [];
      const state = new RunState(HEROES[id], WEAPONS.revolver, skin);
      const scene = {
        state, facing: { x: 1, y: 0 }, performance: { cameraZoom: 1, lightScale: .9 },
        skinWeaponKey: skin ? `skin-weapon-${skin.id}-revolver` : null,
        baseWeaponKey: skin ? null : 'base-weapon-revolver',
        cache: { json: { get: (key) => (key === art.manifestKey ? manifest : null) } },
        anims: {
          exists: (key) => animations.has(key), create: (a) => animations.set(a.key, a),
          generateFrameNames: (key, { prefix, start, end }) => Array.from(
            { length: end - start + 1 }, (_, i) => ({ key, frame: `${prefix}${start + i}` })),
        },
        physics: { add: { sprite: (x, y, key, frame) => node(x, y, key, frame, manifest.frameWidth, manifest.frameHeight) } },
        add: {
          image(x, y, key, frame) { const image = node(x, y, key, frame, 768, 384); images.push(image); return image; },
          rectangle: (...args) => node(...args), container: (...args) => node(...args),
        },
        cameras: { main: { startFollow() {}, setZoom() {} } },
      };
      GameScene.prototype.createPlayer.call(scene);
      assert.equal(scene.player.texture.key, art.key);
      assert.equal(scene.player.frame.name, 'idle-S-0');
      assert.equal(scene.weaponlessHeroAtlas, null, 'the old weaponless atlas is not used');
      assert.equal(animations.size, Object.values(manifest.anims).reduce((n, a) => n + a.dirs.length, 0));
      assert.deepEqual(animations.get(heroAnimationKey(art, 'run', 'E')).frames.map((f) => f.frame),
        Array.from({ length: 8 }, (_, i) => `run-E-${i}`));
      assert.ok(scene.heroAnimator instanceof Object && scene.heroAnimator.manifest === manifest);
      assert.ok(close(scene.player.displayHeight, PLAYER_DISPLAY_HEIGHT));
      const hitbox = playerHitboxGeometry(PLAYER_DISPLAY_HEIGHT, 1);
      assert.ok(close(scene.player.body.width * scene.player.scaleX, hitbox.width));
      assert.ok(close(scene.player.body.height * scene.player.scaleY, hitbox.height));
      // The hitbox stays centred on the sprite exactly as on the original 181px art.
      const centreX = (scene.player.body.offsetX + scene.player.body.width / 2 - manifest.frameWidth / 2) * scene.player.scaleX;
      assert.ok(close(centreX, hitbox.offsetX));
      const gun = images.find((image) => image.texture.key === (skin ? scene.skinWeaponKey : 'base-weapon-revolver'));
      assert.ok(gun, 'the selected gun is drawn on its own');
      assert.equal(scene.weaponSkin.hands, manifest.hands);
      assert.equal(gun.visible, true);
      const [hx, hy] = manifest.hands['idle-S-0'];
      const k = scene.player.scaleX;
      assert.ok(close(gun.x, (hx - manifest.frameWidth / 2) * k));
      assert.ok(close(gun.y, (hy - manifest.frameHeight / 2) * k));
    }
  }
});

test('a run ends with the fall (dropping the gun) before the results, and a stale ending shows nothing', async () => {
  const originalDocument = globalThis.document;
  globalThis.document = { getElementById: () => null };
  const manifest = manifestOf('shana');
  try {
    let shown = 0, finishRun = null;
    const listeners = new Set();
    const tweens = [];
    const weapon = node(0, 0, 'base-weapon-revolver', 0, 768, 384);
    const player = node(0, 0, CHARACTER_ART.shana.key, 'death-E-0', manifest.frameWidth, manifest.frameHeight);
    player.setScale(PLAYER_DISPLAY_HEIGHT / manifest.frameHeight);
    const scene = {
      state: { kills: 0, bosses: 0, level: 1, elapsed: 10, hero: HEROES.shana, weapon: WEAPONS.revolver },
      runScore: 0, profile: { runs: 0, wins: 0, totalKills: 0 }, inputController: { reset() {} },
      physics: { pause() {} }, enemyBullets: { clear() {} }, enemySystem: {},
      platform: { saveProfile: () => new Promise(() => {}), submitScore: () => new Promise(() => {}), friends: async () => [] },
      ui: { showResult() { shown++; }, renderFriends() {}, setResultSync() {} },
      player, heroArtManifest: manifest, facing: { x: 1, y: 0 },
      weaponSkin: { scene: null, weapon, grip: { x: .215, y: .64 }, gripId: 'base', hands: manifest.hands, visibility: 1 },
      events: { on: (_, fn) => listeners.add(fn), off: (_, fn) => listeners.delete(fn) },
      time: { delayedCall() {} },
      tweens: { add: (tween) => tweens.push(tween) },
      heroAnimator: { finish: (_won, done) => { finishRun = done; }, endingMs: () => 800 },
      playEnding: GameScene.prototype.playEnding,
    };
    scene.weaponSkin.scene = scene;
    const ending = GameScene.prototype.endRun.call(scene, false);
    await Promise.resolve();
    assert.equal(shown, 0, 'results wait for the fall');
    const tick = () => listeners.forEach((fn) => fn());
    tick();
    assert.equal(tweens.length, 0);
    assert.equal(weapon.visible, true, 'the gun is still in the hand');
    player.frame = { name: 'death-E-4' };
    assert.equal(manifest.hands['death-E-4'], null);
    tick();
    assert.equal(tweens.length, 2, 'the gun drops once');
    assert.equal(weapon.visible, true, 'the dropped gun stays on the ground');
    const ground = (manifest.baseline / manifest.frameHeight - .5) * PLAYER_DISPLAY_HEIGHT - 2;
    assert.ok(close(tweens.find((t) => 'y' in t).y, ground));
    tick();
    assert.equal(tweens.length, 2);
    finishRun();
    await ending;
    assert.equal(shown, 1);

    // A newer ending (or a restart) makes the old one show nothing.
    const stale = { ...scene, ended: false, weaponSkin: null, endingToken: null };
    const second = GameScene.prototype.endRun.call(stale, false);
    await Promise.resolve();
    stale.endingToken = {};
    finishRun();
    await second;
    assert.equal(shown, 1);
  } finally { globalThis.document = originalDocument; }
});
