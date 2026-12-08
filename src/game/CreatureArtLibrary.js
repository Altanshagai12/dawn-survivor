// Which creature atlases are in memory. The three enemies load with the run and
// stay. A boss atlas is the biggest texture in the game, so it downloads in the
// background a minute before the boss is due and is freed once its body has faded:
// the two bosses rarely hold memory at the same time. Its picture is decoded off the
// main thread where the browser allows it (BitmapAtlas.js), so it never stalls a frame.
import { sharedBitmapAtlasDecoder } from './BitmapAtlas.js?build=20261208b';
import { CREATURE_ART } from '../config/assets.js?build=20261207s';
import { BOSSES } from '../data/enemies.js?build=20260828i';
import { createHeroAnimations, removeHeroAnimations } from './HeroAnimator.js?build=20261207s';

export const BOSS_ART_LEAD_S = 60;
const RETRY_MS = 5000;

export const ENEMY_ART_IDS = Object.freeze(Object.keys(CREATURE_ART).filter((id) => !CREATURE_ART[id].boss));

function queue(scene, art, { atlas = true, manifest = true } = {}) {
  if (atlas && !scene.textures.exists(art.key)) scene.load.atlas(art.key, art.atlas, art.json);
  if (manifest && !scene.cache.json.exists(art.manifestKey)) scene.load.json(art.manifestKey, art.manifest);
}

function startLoader(scene) {
  if (!scene.load.isLoading()) scene.load.start();
}

// Queued from GameScene.preload, so the run starts with every enemy drawn.
export function preloadEnemyArt(scene) {
  ENEMY_ART_IDS.forEach((id) => queue(scene, CREATURE_ART[id]));
}

export class CreatureArtLibrary {
  constructor(scene, { decoder = sharedBitmapAtlasDecoder() } = {}) {
    this.scene = scene;
    this.decoder = decoder;
    this.ready = new Map();
    this.requested = new Map();
    this.freed = new Set();
    this.decoding = new Set();
    this.bitmaps = new Map();
    this.closed = false;
  }

  // The art and its manifest once both are loaded (animations are made on first use).
  get(id) {
    const cached = this.ready.get(id);
    if (cached) return cached;
    const art = CREATURE_ART[id];
    const { textures, cache } = this.scene;
    if (!art || !textures.exists(art.key) || !cache.json.exists(art.manifestKey)) return null;
    const manifest = cache.json.get(art.manifestKey);
    createHeroAnimations(this.scene, art, manifest);
    const entry = { art, manifest };
    this.ready.set(id, entry);
    return entry;
  }

  // Starts a background download; asking again re-queues it only after RETRY_MS, so a
  // failed file is tried again while one still on its way is left alone.
  request(id, now) {
    const art = CREATURE_ART[id];
    if (!art || this.get(id)) return;
    const last = this.requested.get(id);
    if (this.decoding.has(id) || (last != null && now - last < RETRY_MS)) return;
    this.requested.set(id, now);
    if (art.boss && this.decoder?.supported && this.scene.renderer?.gl) this.decode(art);
    else queue(this.scene, art);
    startLoader(this.scene);
  }

  // The boss picture goes through the decoder; its small manifest through the loader.
  // Anything that goes wrong falls back to the loader, which is how it always worked.
  decode(art) {
    const { scene } = this;
    this.decoding.add(art.id);
    queue(scene, art, { atlas: false });
    this.decoder.decode(art.atlas, art.json).then(({ bitmap, frames }) => {
      this.decoding.delete(art.id);
      if (this.closed || this.freed.has(art.id) || scene.textures.exists(art.key)) { bitmap.close?.(); return; }
      scene.textures.addAtlas(art.key, bitmap, frames);
      this.bitmaps.set(art.id, bitmap);
    }).catch(() => {
      this.decoding.delete(art.id);
      if (this.closed || this.freed.has(art.id)) return;
      queue(scene, art, { manifest: false });
      startLoader(scene);
    });
  }

  // Enemies are asked for again if their preload failed; bosses a minute ahead.
  update(elapsed, now) {
    ENEMY_ART_IDS.forEach((id) => this.request(id, now));
    for (const [id, boss] of Object.entries(BOSSES)) {
      if (this.freed.has(id) || elapsed < boss.spawnAt - BOSS_ART_LEAD_S) continue;
      this.request(id, now);
    }
  }

  // Frees a boss atlas for the rest of the run (it comes once per run).
  release(id) {
    const art = CREATURE_ART[id];
    if (!art?.boss) return;
    this.freed.add(id);
    const entry = this.ready.get(id);
    if (entry) removeHeroAnimations(this.scene, art, entry.manifest);
    this.ready.delete(id);
    // The pooled boss body and its corpse still point at the atlas, and Phaser reads a
    // reused sprite's frame size before anything redraws it: give them a blank first.
    for (const object of this.scene.children?.list ?? []) {
      if (object.texture?.key === art.key) object.setTexture('__MISSING');
    }
    if (this.scene.textures.exists(art.key)) this.scene.textures.remove(art.key);
    this.bitmaps.get(id)?.close?.();
    this.bitmaps.delete(id);
    this.scene.cache.json.remove(art.manifestKey);
  }

  // Bosses never outlive the run; the enemies stay loaded for the next one.
  destroy() {
    this.closed = true;
    Object.values(CREATURE_ART).filter((art) => art.boss).forEach((art) => this.release(art.id));
  }
}
