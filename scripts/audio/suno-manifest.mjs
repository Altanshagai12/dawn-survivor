// Which Suno take feeds which game sound. Every take is a WAV in the source folder
// (default C:/Users/altan/dawn-survivor-audio-src); a take may hold several sounds
// separated by silence, and both takes of a Suno generation may be saved (name,
// name-2, ...): every sound found becomes one variant of the cue. `order` takes
// instead give their sounds to different cues, in the order they are heard.
// audio/suno-brief.md says what to ask Suno for, file by file.
const GUNS = ['revolver', 'shotgun', 'crossbow', 'flame'];
const SKINS = ['shana-astral-warden', 'diamond-bloodmoon-regent', 'scarlett-sunforge-phoenix', 'hina-void-lotus',
  'shana-celestial-dragon-sovereign', 'diamond-obsidian-eclipse-valkyrie', 'scarlett-prismatic-tempest-seraph',
  'hina-nine-tail-chrono-kitsune'];

// Loudness of each kind of sound (dBFS RMS of its loud part); peaks stay under -1.
export const LEVELS = Object.freeze({ shot: -13, gun: -18, impact: -19, enemy: -18, boss: -14, ui: -21, sting: -17, music: -20 });

export const SFX = Object.freeze([
  ...GUNS.flatMap((gun) => [
    { take: `${gun}-shot`, cue: `${gun}.shot`, level: 'shot', max: 4 },
    { take: `${gun}-reload`, order: [`${gun}.reloadStart`, `${gun}.reloadEnd`, `${gun}.dry`], level: 'gun' },
    { take: `${gun}-impact`, cue: `${gun}.impact`, level: 'impact', max: 3 },
  ]),
  { take: 'crossbow-draw', cue: 'crossbow.draw', level: 'gun', max: 1, gapMs: 600 },
  ...SKINS.map((skin) => ({ take: `skin-${skin}`, cue: `skin.${skin}`, level: 'gun', max: 3 })),
  { take: 'enemy-hit', cue: 'enemy.hit', level: 'enemy', max: 4 },
  { take: 'tentacle-die', cue: 'enemy.die.tentacle', level: 'enemy', max: 3 },
  { take: 'boomer-die', cue: 'enemy.die.boomer', level: 'enemy', max: 3 },
  { take: 'eye-die', cue: 'enemy.die.eye', level: 'enemy', max: 3 },
  { take: 'boomer-fuse', cue: 'boomer.fuse', level: 'enemy', max: 2, gapMs: 500 },
  { take: 'boomer-explode', cue: 'boomer.explode', level: 'boss', max: 3 },
  { take: 'eye-spit', cue: 'eye.spit', level: 'enemy', max: 3 },
  { take: 'boss-roar-elder', cue: 'boss.roar.elder', level: 'boss', max: 1, gapMs: 900 },
  { take: 'boss-roar-shub', cue: 'boss.roar.shub', level: 'boss', max: 1, gapMs: 900 },
  { take: 'boss-charge', cue: 'boss.charge', level: 'boss', max: 2, gapMs: 600 },
  { take: 'boss-stomp', cue: 'boss.stomp', level: 'boss', max: 3 },
  { take: 'boss-die', cue: 'boss.die', level: 'boss', max: 1, gapMs: 1200 },
  { take: 'xp-pickup', cue: 'xp.pickup', level: 'ui', max: 1 },
  { take: 'chest-open', cue: 'chest.open', level: 'ui', max: 1, gapMs: 600 },
  { take: 'level-up', cue: 'level.up', level: 'ui', max: 1, gapMs: 600 },
  { take: 'upgrade-pick', cue: 'upgrade.pick', level: 'ui', max: 1 },
  { take: 'ui-tap', cue: 'ui.tap', level: 'ui', max: 2 },
  { take: 'purchase-done', cue: 'purchase.done', level: 'ui', max: 1, gapMs: 800 },
  { take: 'revive', cue: 'revive', level: 'ui', max: 1, gapMs: 800 },
  // One "lub-dub" per take: its two beats are closer than the cut gap.
  { take: 'heartbeat', cue: 'heartbeat', level: 'ui', max: 1, gapMs: 450 },
]);

// Looping tracks: loopStart (seconds) is where the loop returns to, after the
// intro; process-suno finds the matching loopEnd. Stings play once, whole.
export const MUSIC = Object.freeze([
  { take: 'music-battle', track: 'battle', loopStart: 8 },
  { take: 'music-boss', track: 'boss', loopStart: 6 },
  { take: 'music-menu', track: 'menu', loopStart: 4 },
]);
export const STINGS = Object.freeze([
  { take: 'sting-victory', sting: 'victory' },
  { take: 'sting-defeat', sting: 'defeat' },
  { take: 'sting-boss-defeated', sting: 'bossDefeated' },
]);
