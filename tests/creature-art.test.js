import assert from 'node:assert/strict';
import test from 'node:test';
import { CREATURE_ART } from '../src/config/assets.js?build=20261207r';
import { BOSSES, ENEMIES } from '../src/data/enemies.js?build=20260828i';
import { BOSS_ART_LEAD_S } from '../src/game/CreatureArtLibrary.js?build=20261207r';
import { CreatureDirector, SPIT_LEAD_MS, enemyStride } from '../src/game/CreatureDirector.js?build=20261207r';
import { Spawner } from '../src/game/Spawner.js?build=20261207q';
import { checkCreatureArt } from '../scripts/art/check-character-art.mjs';
import { RIGS as ENEMY_RIGS } from '../scripts/art/creature-rigs.mjs';
import { BOSS_RIGS } from '../scripts/art/creature-rigs-bosses.mjs';

const RIG_OF = { tentacle: 'crawler', boomer: 'bomb', eye: 'floater', elder: 'wraith', shub: 'quadruped' };
const RIGS = { ...ENEMY_RIGS, ...BOSS_RIGS };

// A manifest shaped like build-creature-atlas writes it, with the rig's real animations.
function manifest(id) {
  const anims = Object.fromEntries(Object.entries(RIGS[RIG_OF[id]].anims)
    .map(([anim, { frames, fps, loop, dirs }]) => [anim, { frames, fps, loop, dirs }]));
  return { version: 1, id, kind: 'creature', frameWidth: 220, frameHeight: 200, baseline: 170, figureHeight: 150, anims };
}

function shadow() {
  return {
    active: true, visible: true,
    setDisplaySize(width, height) { Object.assign(this, { width, height }); return this; },
    setDepth(depth) { this.depth = depth; return this; },
    setVisible(visible) { this.visible = visible; return this; },
    setActive() { return this; }, setPosition(x, y) { Object.assign(this, { x, y }); return this; },
    setAlpha(alpha) { this.alpha = alpha; return this; },
  };
}

function sprite(extra = {}) {
  return {
    x: 0, y: 0, alpha: 1, depth: 20, scaleX: 1, scaleY: 1, flipX: false, active: true,
    texture: { key: null }, plays: [], listeners: new Map(), groundShadow: shadow(),
    anims: { timeScale: 1, stop() {} },
    body: { velocity: { x: 0, y: 0 }, sizes: [], setSize(w, h) { this.sizes.push([w, h]); } },
    setTexture(key, frame) { this.texture = { key }; this.frameName = frame; return this; },
    setFrame(frame) { this.frameName = frame; return this; },
    setScale(value) { this.scaleX = this.scaleY = value; return this; },
    setFlipX(flip) { this.flipX = flip; return this; },
    play(key) { this.plays.push(key); this.playing = key; return this; },
    on(event, fn) { this.listeners.set(event, fn); return this; },
    off(event) { this.listeners.delete(event); return this; },
    setVelocity() { throw new Error('the art must never move a creature'); },
    setActive(active) { this.active = active; return this; },
    setVisible(visible) { this.visible = visible; return this; },
    setAlpha(alpha) { this.alpha = alpha; return this; },
    setPosition(x, y) { Object.assign(this, { x, y }); return this; },
    setDepth(depth) { this.depth = depth; return this; },
    setDataEnabled() { return this; }, data: { reset() {} }, clearTint() { return this; },
    destroy() {},
    ...extra,
  };
}

function world({ ids = ['tentacle', 'boomer', 'eye'], onScreen = true } = {}) {
  const textures = new Set(), json = new Map(), anims = new Map(), loads = [], tweens = [];
  const children = { list: [] };
  const scene = {
    children,
    textures: { exists: (key) => textures.has(key), remove: (key) => textures.delete(key) },
    cache: { json: { exists: (key) => json.has(key), get: (key) => json.get(key), remove: (key) => json.delete(key) } },
    anims: {
      exists: (key) => anims.has(key), create: (config) => anims.set(config.key, config),
      remove: (key) => anims.delete(key), generateFrameNames: () => [],
    },
    load: {
      atlas: (key) => loads.push(key), json: (key) => loads.push(key),
      isLoading: () => false, start() {},
    },
    add: { sprite: () => { const made = sprite(); children.list.push(made); return made; } },
    tweens: { add: (tween) => tweens.push(tween) },
    cameras: { main: { worldView: { contains: () => onScreen } } },
    performance: { mobile: true },
    time: { now: 0 },
  };
  const arrive = (id) => {
    textures.add(CREATURE_ART[id].key);
    json.set(CREATURE_ART[id].manifestKey, manifest(id));
  };
  ids.forEach(arrive);
  const director = new CreatureDirector(scene);
  scene.creatures = director;
  return { scene, director, arrive, textures, anims, loads, tweens };
}

const enemy = (definition, extra = {}) => sprite({ enemyDef: definition, nextAttack: Infinity, ...extra });
const playing = (it) => it.playing?.split('-art-')[1];

test('every creature keeps its old on-screen height and the same world hitbox', () => {
  const { scene } = world({ ids: Object.keys(CREATURE_ART) });
  const spawner = new Spawner(scene);
  for (const definition of [...Object.values(ENEMIES), ...Object.values(BOSSES).map((boss) => ({ ...boss, boss: true }))]) {
    const it = enemy(definition);
    spawner.setupSprite(it, definition, { hp: 1, maxHp: 1, spawnSessionId: null, spawnTime: 0 });
    assert.equal(it.texture.key, CREATURE_ART[definition.id].key);
    assert.ok(Math.abs(it.scaleX * 150 - CREATURE_ART[definition.id].figure) < 1e-9, `${definition.id} figure height`);
    const [w, h] = it.body.sizes.at(-1);
    assert.ok(Math.abs(w * it.scaleX - definition.radius * 2) < 1e-9 && w === h, `${definition.id} hitbox`);
    assert.equal(it.groundShadow.width, definition.size * .66);
    assert.ok(Math.abs(it.groundShadowOffsetY - (170 - 100) * it.scaleX) < 1e-9, 'shadow on the drawn ground line');
  }
});

test('a pooled sprite gets its new owner\'s shadow and a fresh facing', () => {
  const { director } = world({ ids: Object.keys(CREATURE_ART) });
  const it = enemy(ENEMIES.tentacle);
  director.dress(it, ENEMIES.tentacle);
  it.creatureRow = 2;
  it.creatureCue = 123;
  director.dress(it, { ...BOSSES.shub, boss: true });
  assert.equal(it.groundShadow.width, BOSSES.shub.size * .66);
  assert.equal(it.groundShadow.depth, 23);
  assert.equal(it.creatureRow, 4);
  assert.equal(it.creatureCue, null);
});

test('the boomer lights its fuse once, when the fight arms it', () => {
  const { director } = world();
  const it = enemy(ENEMIES.boomer);
  director.dress(it, ENEMIES.boomer);
  it.body.velocity = { x: ENEMIES.boomer.speed, y: 0 };
  director.show(it, true, 1000, 300, 1, 0);
  assert.equal(playing(it), 'move-E');
  it.boomerExplodesAt = 1700;
  director.show(it, true, 1000, 100, 1, 0);
  assert.equal(playing(it), 'ignite-E');
  const plays = it.plays.length;
  director.show(it, true, 1016, 100, 1, 0);
  assert.equal(it.plays.length, plays, 'the fuse animation is not restarted every frame');
});

test('the eye starts its spit so the glob leaves its mouth as the shot fires', () => {
  const { director } = world();
  const it = enemy(ENEMIES.eye, { nextAttack: 5000 });
  director.dress(it, ENEMIES.eye);
  director.show(it, true, 5000 - SPIT_LEAD_MS - 1, 400, 0, 1);
  assert.equal(playing(it), 'move-S');
  director.show(it, true, 5000 - SPIT_LEAD_MS, 400, 0, 1);
  assert.equal(playing(it), 'attack-S');
  const far = enemy(ENEMIES.eye, { nextAttack: 5000 });
  director.dress(far, ENEMIES.eye);
  director.show(far, true, 5000, 600, 0, 1);
  assert.equal(playing(far), 'move-S', 'no spit where the fight does not shoot');
});

test('Shub opens its first charge with the rear-up and then winds up, facing the charge', () => {
  const { director } = world({ ids: ['tentacle', 'boomer', 'eye', 'shub'] });
  const shub = { ...BOSSES.shub, boss: true };
  const it = enemy(shub);
  director.dress(it, shub);
  Object.assign(it, { chargePending: true, telegraphUntil: 1900, chargeVector: { x: -1, y: 0 } });
  director.show(it, true, 1000, 300, 1, 0);
  assert.equal(playing(it), 'intro-E');
  assert.equal(it.flipX, true, 'faces the charge (west), not the player');
  it.listeners.get('animationcomplete')({ key: it.playing });
  Object.assign(it, { chargePending: false, chargeUntil: 2600 });
  it.body.velocity = { x: -180 * 2.6, y: 0 };
  director.show(it, true, 2000, 300, 1, 0);
  assert.equal(playing(it), 'move-E');
  assert.equal(it.anims.timeScale, 2.4, 'the gallop speeds up for the charge');
  Object.assign(it, { chargePending: true, telegraphUntil: 5300, chargeVector: { x: 0, y: 1 } });
  director.show(it, true, 4400, 300, 1, 0);
  assert.equal(playing(it), 'windup-S');
});

test('the Elder roars once on screen before it ever slashes, then slashes on a cooldown', () => {
  const offScreen = world({ ids: ['tentacle', 'boomer', 'eye', 'elder'], onScreen: false });
  const elder = { ...BOSSES.elder, boss: true };
  const hidden = enemy(elder);
  offScreen.director.dress(hidden, elder);
  offScreen.director.show(hidden, true, 1000, 100, 0, 1);
  assert.equal(playing(hidden), 'move-S', 'no roar off screen, and no slash before the roar');

  const { director } = world({ ids: ['tentacle', 'boomer', 'eye', 'elder'] });
  const it = enemy(elder);
  director.dress(it, elder);
  director.show(it, true, 1000, 100, 0, 1);
  assert.equal(playing(it), 'intro-S');
  it.listeners.get('animationcomplete')({ key: it.playing });
  director.show(it, true, 2000, 100, 1, 0);
  assert.equal(playing(it), 'attack-E');
  it.listeners.get('animationcomplete')({ key: it.playing });
  director.show(it, true, 2500, 100, 1, 0);
  assert.equal(playing(it), 'move-E', 'still cooling down');
  director.show(it, true, 3400, 100, 1, 0);
  assert.equal(playing(it), 'attack-E');
});

test('a boss whose art is still downloading fights as a stand-in and keeps its hitbox when the art lands', () => {
  const { scene, director, arrive } = world();
  const spawner = new Spawner(scene);
  const elder = { ...BOSSES.elder, boss: true };
  const it = enemy(elder);
  spawner.setupSprite(it, elder, { hp: 1000, maxHp: 1000, spawnSessionId: null, spawnTime: 180 });
  assert.equal(it.texture.key, CREATURE_ART.eye.key);
  assert.ok(Math.abs(it.scaleX * 150 - CREATURE_ART.elder.figure) < 1e-9);
  arrive('elder');
  director.show(it, true, 1000, 400, 0, 1);
  assert.equal(it.texture.key, CREATURE_ART.elder.key);
  const [w] = it.body.sizes.at(-1);
  assert.ok(Math.abs(w * it.scaleX - elder.radius * 2) < 1e-9);
});

test('boss art downloads a minute ahead and is freed once its body fades', () => {
  const { scene, director, arrive, textures, anims, loads, tweens } = world();
  director.update(BOSSES.elder.spawnAt - BOSS_ART_LEAD_S - 1, 0);
  assert.equal(loads.length, 0);
  director.update(BOSSES.elder.spawnAt - BOSS_ART_LEAD_S, 0);
  assert.deepEqual(loads, [CREATURE_ART.elder.key, CREATURE_ART.elder.manifestKey]);
  director.update(BOSSES.elder.spawnAt - 30, 1000);
  assert.equal(loads.length, 2, 'a download on its way is not queued again');
  arrive('elder');
  const elder = { ...BOSSES.elder, boss: true };
  const it = enemy(elder);
  scene.children.list.push(it);
  director.dress(it, elder);
  assert.ok([...anims.keys()].some((key) => key.startsWith(CREATURE_ART.elder.key)));
  director.die(it);
  assert.ok(textures.has(CREATURE_ART.elder.key), 'kept while the body is on screen');
  director.corpses.pool[0].listeners.get('animationcomplete')();
  assert.ok(textures.has(CREATURE_ART.elder.key), 'kept while the body fades');
  tweens[0].onComplete();
  assert.equal(textures.has(CREATURE_ART.elder.key), false);
  assert.deepEqual(scene.children.list.map((object) => object.texture.key), ['__MISSING', '__MISSING'],
    'the pooled body and its corpse let go of the freed atlas before anything reuses them');
  assert.equal(scene.cache.json.exists(CREATURE_ART.elder.manifestKey), false);
  assert.ok(![...anims.keys()].some((key) => key.startsWith(CREATURE_ART.elder.key)));
  director.update(BOSSES.elder.spawnAt + 10, 99_000);
  assert.equal(loads.length, 2, 'a beaten boss is not downloaded again this run');
});

test('enemy deaths leave a corpse; the run end frees every boss atlas but keeps the enemies', () => {
  const { director, arrive, textures } = world();
  const it = enemy(ENEMIES.tentacle, { x: 40, y: 60, scaleX: .3, scaleY: .3, creatureRow: 6 });
  director.dress(it, ENEMIES.tentacle);
  it.creatureRow = 6;
  const corpse = director.corpses.play(it, it.creatureLook.art, it.creatureLook.manifest);
  assert.equal(corpse.playing, `${CREATURE_ART.tentacle.key}-death-E`);
  assert.equal(corpse.flipX, true, 'falls facing west like it walked');
  arrive('shub');
  director.destroy();
  assert.equal(textures.has(CREATURE_ART.shub.key), false);
  assert.ok(textures.has(CREATURE_ART.tentacle.key));
});

test('walkers\' legs follow the ground they cover; floaters keep breathing when still', () => {
  assert.equal(enemyStride(ENEMIES.tentacle, ENEMIES.tentacle.speed), 1);
  assert.equal(enemyStride(ENEMIES.tentacle, ENEMIES.tentacle.speed * .22), .5);
  assert.equal(enemyStride(ENEMIES.tentacle, ENEMIES.tentacle.speed * 3), 1.7);
  assert.equal(enemyStride(BOSSES.shub, BOSSES.shub.speed * 5.5, true), 2.4);
  assert.equal(enemyStride(ENEMIES.eye, 0), .85);
});

test('every creature has the animations the game plays', () => {
  const played = { tentacle: ['move', 'attack', 'death'], boomer: ['move', 'ignite', 'death'], eye: ['move', 'attack', 'death'],
    elder: ['move', 'attack', 'intro', 'death'], shub: ['move', 'windup', 'intro', 'death'] };
  for (const [id, anims] of Object.entries(played)) {
    for (const anim of anims) assert.ok(RIGS[RIG_OF[id]].anims[anim], `${id} ${anim}`);
    assert.deepEqual(RIGS[RIG_OF[id]].anims.move.dirs, ['N', 'NE', 'E', 'SE', 'S']);
  }
  assert.deepEqual(RIGS.quadruped.anims.intro.dirs, ['N', 'NE', 'E', 'SE', 'S'], 'the first charge can face any way');
});

test('every creature atlas passes the art check (frames, size, ground line, budget, no green)', async () => {
  for (const id of Object.keys(CREATURE_ART)) assert.deepEqual(await checkCreatureArt(id), [], id);
});
