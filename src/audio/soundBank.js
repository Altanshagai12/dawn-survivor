// Every sound the game can make, by name. A cue says which mixer bus it plays on,
// how loud, how much its pitch may wander between plays and how often it may
// repeat; the files themselves (Suno takes cut into variants by
// scripts/audio/process-suno.mjs) are listed in assets/audio/bank.json. A cue with
// no file yet is silent and its caller keeps its old synthesized sound.
const cue = (bus, gain, { jitter = .04, gap = 0, priority = 1 } = {}) => Object.freeze({ bus, gain, jitter, gap, priority });

const gun = (id, extra = {}) => ({
  [`${id}.shot`]: cue('weapon', .82, { jitter: .045, priority: 3 }),
  [`${id}.reloadStart`]: cue('weapon', .5, { priority: 2 }),
  [`${id}.reloadEnd`]: cue('weapon', .58, { priority: 2 }),
  [`${id}.dry`]: cue('weapon', .5, { priority: 2 }),
  [`${id}.impact`]: cue('impact', .42, { jitter: .06, gap: .045 }),
  ...extra,
});

export const SOUND_CUES = Object.freeze({
  ...gun('revolver'),
  ...gun('shotgun'),
  ...gun('crossbow', { 'crossbow.draw': cue('weapon', .5, { jitter: 0, priority: 2 }) }),
  ...gun('flame'),
  // A skin's magical layer on top of the real shot (one per skin).
  ...Object.fromEntries(['shana-astral-warden', 'diamond-bloodmoon-regent', 'scarlett-sunforge-phoenix',
    'hina-void-lotus', 'shana-celestial-dragon-sovereign', 'diamond-obsidian-eclipse-valkyrie',
    'scarlett-prismatic-tempest-seraph', 'hina-nine-tail-chrono-kitsune']
    .map((skin) => [`skin.${skin}`, cue('weapon', .4, { jitter: .03, priority: 2 })])),
  'enemy.hit': cue('enemy', .34, { jitter: .08, gap: .06 }),
  'enemy.die.tentacle': cue('enemy', .5, { jitter: .07, gap: .07 }),
  'enemy.die.boomer': cue('enemy', .5, { jitter: .07, gap: .07 }),
  'enemy.die.eye': cue('enemy', .6, { jitter: .05, gap: .1 }),
  'boomer.fuse': cue('enemy', .5, { jitter: .05, gap: .15, priority: 2 }),
  'boomer.explode': cue('enemy', .8, { jitter: .05, gap: .08, priority: 3 }),
  'eye.spit': cue('enemy', .5, { jitter: .06, gap: .12 }),
  'boss.roar.elder': cue('enemy', .95, { jitter: 0, priority: 4 }),
  'boss.roar.shub': cue('enemy', .95, { jitter: 0, priority: 4 }),
  'boss.charge': cue('enemy', .8, { jitter: .03, gap: .5, priority: 3 }),
  'boss.stomp': cue('enemy', .7, { jitter: .05, gap: .25, priority: 3 }),
  'boss.die': cue('enemy', 1, { jitter: 0, priority: 4 }),
  'xp.pickup': cue('ui', .32, { jitter: 0, gap: .03 }),
  'chest.open': cue('ui', .75, { jitter: 0, priority: 3 }),
  'level.up': cue('ui', .7, { jitter: 0, priority: 3 }),
  'upgrade.pick': cue('ui', .7, { jitter: 0, priority: 3 }),
  'ui.tap': cue('ui', .45, { jitter: .02, gap: .05 }),
  'purchase.done': cue('ui', .8, { jitter: 0, priority: 4 }),
  revive: cue('ui', .85, { jitter: 0, priority: 4 }),
  heartbeat: cue('ui', .55, { jitter: 0, gap: .9, priority: 2 }),
});

// Music: looping tracks (crossfaded) and one-shot stings. loopStart / loopEnd come
// from the bank (seconds, found by process-suno at a matching phrase).
export const MUSIC_TRACKS = Object.freeze({
  menu: Object.freeze({ gain: .5 }),
  battle: Object.freeze({ gain: .55 }),
  boss: Object.freeze({ gain: .6 }),
});
export const MUSIC_STINGS = Object.freeze({
  victory: Object.freeze({ gain: .75 }),
  defeat: Object.freeze({ gain: .7 }),
  bossDefeated: Object.freeze({ gain: .8 }),
});

export const SOUND_BANK_URL = './assets/audio/bank.json';

// The bank as written by process-suno: { cues: { name: [file, ...] },
// music: { track: { file, loopStart, loopEnd } }, stings: { name: { file } } }.
export function normalizeBank(value) {
  const bank = { cues: {}, music: {}, stings: {} };
  for (const [name, files] of Object.entries(value?.cues || {})) {
    if (Object.hasOwn(SOUND_CUES, name) && Array.isArray(files)) {
      const list = files.filter((file) => typeof file === 'string' && file);
      if (list.length) bank.cues[name] = list;
    }
  }
  for (const [kind, known] of [['music', MUSIC_TRACKS], ['stings', MUSIC_STINGS]]) {
    for (const [name, entry] of Object.entries(value?.[kind] || {})) {
      if (Object.hasOwn(known, name) && typeof entry?.file === 'string' && entry.file) bank[kind][name] = { ...entry };
    }
  }
  return bank;
}

export async function loadSoundBank(fetcher = globalThis.fetch?.bind(globalThis), url = SOUND_BANK_URL) {
  try {
    const response = await fetcher(url, { cache: 'no-cache' });
    return normalizeBank(response.ok ? await response.json() : null);
  } catch {
    return normalizeBank(null);
  }
}
