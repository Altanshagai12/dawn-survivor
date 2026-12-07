// Which creature atlases are in memory. The three enemies load with the run and
// stay. A boss atlas is the biggest texture in the game, so it downloads in the
// background a minute before the boss is due and is freed once its body has faded:
// the two bosses rarely hold memory at the same time.
import { CREATURE_ART } from '../config/assets.js?build=20261207p';
import { BOSSES } from '../data/enemies.js?build=20260828i';
import { createHeroAnimations, removeHeroAnimations } from './HeroAnimator.js?build=20261207n';

export const BOSS_ART_LEAD_S = 60;
const RETRY_MS = 5000;

export const ENEMY_ART_IDS = Object.freeze(Object.keys(CREATURE_ART).filter((id) => !CREATURE_ART[id].boss));

function queue(scene, art) {
  if (!scene.textures.exists(art.key)) scene.load.atlas(art.key, art.atlas, art.json);
  if (!scene.cache.json.exists(art.manifestKey)) scene.load.json(art.manifestKey, art.manifest);
}

// Queued from GameScene.preload, so the run starts with every enemy drawn.
export function preloadEnemyArt(scene) {
  ENEMY_ART_IDS.forEach((id) => queue(scene, CREATURE_ART[id]));
}

export class CreatureArtLibrary {
  constructor(scene) {
    this.scene = scene;
    this.ready = new Map();
    this.requested = new Map();
    this.freed = new Set();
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
    if (last != null && now - last < RETRY_MS) return;
    this.requested.set(id, now);
    queue(this.scene, art);
    if (!this.scene.load.isLoading()) this.scene.load.start();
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
    this.scene.cache.json.remove(art.manifestKey);
  }

  // Bosses never outlive the run; the enemies stay loaded for the next one.
  destroy() {
    Object.values(CREATURE_ART).filter((art) => art.boss).forEach((art) => this.release(art.id));
  }
}
