const base = './assets';

export const WEAPON_ART = {
  revolver: `${base}/ui/weapons/rune-revolver.webp?build=20261207s`,
  shotgun: `${base}/ui/weapons/grave-shotgun.webp?build=20261207s`,
  crossbow: `${base}/ui/weapons/night-crossbow.webp?build=20261207s`,
  flame: `${base}/ui/weapons/ember-cannon.webp?build=20261207s`,
};

// The hero's speech bubble (scripts/art/quip-bubble.mjs): a NineSlice panel + tail.
export const QUIP_BUBBLE = {
  key: 'quip-bubble',
  atlas: `${base}/ui/quip-bubble.webp?build=20261207s`,
  json: `${base}/ui/quip-bubble.json?build=20261207s`,
};

export const HERO_ATLASES = {
  shana: { key: 'hero-shana', file: `${base}/sprites/heroes/hero-nyra-move-8dir-6f-atlas-isolated.webp`, frameWidth: 181, frameHeight: 181 },
  diamond: { key: 'hero-diamond', file: `${base}/sprites/heroes/hero-varka-move-8dir-6f-atlas-isolated.webp`, frameWidth: 222, frameHeight: 148 },
  scarlett: { key: 'hero-scarlett', file: `${base}/sprites/heroes/hero-sola-move-8dir-6f-atlas-isolated.webp`, frameWidth: 181, frameHeight: 181 },
  hina: { key: 'hero-hina', file: `${base}/sprites/heroes/hero-kage-move-8dir-6f-atlas-isolated.webp`, frameWidth: 181, frameHeight: 181 },
};

// Same frame geometry and animation order as the original bodies, without a baked gun.
export const WEAPONLESS_HERO_ATLASES = Object.fromEntries(
  Object.entries(HERO_ATLASES).map(([id, atlas]) => [id, {
    ...atlas,
    key: `${atlas.key}-unarmed`,
    file: `${base}/sprites/heroes/weaponless/${id}-atlas.webp?build=20260902e`,
    weaponless: true,
  }]),
);

// Characters redrawn with the pose-guided art pipeline (scripts/art). Each has a
// trimmed atlas, its Phaser frame data and a manifest with the animations and the
// weapon hand of every frame. These heroes always carry a separately drawn gun.
const CHARACTER_BUILD = '20261207n';
const characterFiles = (prefix, id) => ({
  key: `${prefix}-${id}-art`,
  manifestKey: `${prefix}-${id}-art-manifest`,
  atlas: `${base}/characters/${id}/atlas.webp?build=${CHARACTER_BUILD}`,
  json: `${base}/characters/${id}/atlas.json?build=${CHARACTER_BUILD}`,
  manifest: `${base}/characters/${id}/manifest.json?build=${CHARACTER_BUILD}`,
});
export const CHARACTER_ART = Object.freeze(Object.fromEntries(['shana', 'diamond', 'scarlett', 'hina']
  .map((id) => [id, Object.freeze(characterFiles('hero', id))])));

// Enemies and bosses drawn with the same pipeline. `figure` is the drawn body's
// height in world pixels: the same as the old art, so every fight reads as before.
// Enemies load with the run; a boss loads in the background shortly before it comes.
export const CREATURE_ART = Object.freeze(Object.fromEntries([
  ['tentacle', 42.4], ['boomer', 48], ['eye', 50.2], ['elder', 108.7, true], ['shub', 117.6, true],
].map(([id, figure, boss = false]) => [id, Object.freeze({ ...characterFiles('creature', id), id, figure, boss })])));

// Hand-drawn animated weapon effects (scripts/art/build-fx-atlas.mjs): the plain
// guns' muzzle flashes, projectiles, impacts and trails and the death burst ('base'),
// and one set per premium skin, loaded only when that skin is worn.
const FX_BUILD = '20261207r';
const fxFiles = (id) => Object.freeze({
  key: `fx-${id}`,
  manifestKey: `fx-${id}-manifest`,
  atlas: `${base}/fx/${id}/atlas.webp?build=${FX_BUILD}`,
  json: `${base}/fx/${id}/atlas.json?build=${FX_BUILD}`,
  manifest: `${base}/fx/${id}/manifest.json?build=${FX_BUILD}`,
});
export const FX_ART = Object.freeze({ base: fxFiles('base') });
export const skinFxArt = (skinId) => fxFiles(skinId);

export const STATIC_ASSETS = {
  map: `${base}/map/night-soil-calm-v5-4k.webp`,
  vfx: `${base}/fx/combat-vfx-atlas.webp`,
  ambient: `${base}/fx/map-ambient-atlas.webp`,
  spirit: `${base}/sprites/spirit-raven.webp`,
  upgradeIcons: `${base}/ui/upgrade-icons.webp?build=20260825r`,
  mysteriousTree: `${base}/sprites/mysterious-tree-4f.webp`,
};

export const DIRECTION_ROWS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
