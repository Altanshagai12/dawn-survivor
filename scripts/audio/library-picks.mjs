// Which recording becomes which game sound (build-library.mjs reads this). Paths
// are inside the unpacked library folder (../dawn-survivor-audio-src/library);
// where each pack came from and its license: assets/audio/CREDITS.md.
//
// A pick: { file, part | at, speed, gainDb, tailMs, maxMs, levelDb, layers }
//   part   the n-th separate sound in the file (0 = first)
//   at     [fromS, toS] instead of part
//   speed  playback speed (< 1 = deeper and longer)
//   layers more picks mixed in (offsetMs from the start)
// Every cue's variants are set to the loudness of its kind (suno-manifest LEVELS).
const GUNS = 'firearm/Prepared SFX Library';
const BOW = 'medieval1';
const MAGIC = 'combat150/04_magic_spells';
const BOOM = 'combat150/03_explosions_destruction';
const SPLAT = (n) => `wetsquish/impsplat/impactsplat0${n}.mp3.flac`;
const FIRE = (n) => `firestaff/LEGIT Audio_FIRE STAFF - FREE/Wavs/LEGIT_FIR_Fire_Staff ${n}-Audio.wav`;
const BEAST = (name) => `beasts/Monsters or Beasts/${name}.wav`;
const KENNEY = 'kenney';
const JINGLE = (n) => `${KENNEY}/jingles/OGG/jingles_HIT/jingles_HIT${n}.ogg`;

// Where every file came from: path prefix -> the pack's title in CREDITS.md
// (a test checks that every file used has one).
export const SOURCES = Object.freeze([
  ['firearm/', 'The Free Firearm Sound Library'],
  ['medieval1/', 'Medieval SFX: Weapon Textures'],
  ['shotgun/', 'Shotgun reload sound effects'],
  ['singles/gun_reload_lock_or_click_sound', 'gun reload lock or click sound'],
  ['firestaff/', 'Fire Staff Collection'],
  ['singles/105016__julien-matthey', 'Fireball 1'],
  ['singles/Chunky Explosion', 'Chunky Explosion'],
  ['creature1/', '80 CC0 creature SFX'],
  ['creature2/', '80 CC0 creature SFX #2'],
  ['rpg80/', '80 CC0 RPG SFX'],
  ['singles/monster_roar', 'CC0 Deep Monster Roar'],
  ['beasts/', 'Monster or beast sounds'],
  ['singles/monster-snarl', 'Monster snarls'],
  ['wetsquish/', '8 wet squish, slurp impacts'],
  ['singles/fuse', 'Simple Fuse Sound'],
  ['singles/heartbeat', 'Heartbeat sounds'],
  ['magic/ticks/', 'Ticking clock'],
  ['magic/magical', 'Magic Spell SFX'],
  ['magic/electricspell', 'Spell sounds'],
  ['combat150/', '150 Combat Sound Effects'],
  ['kenney/', 'Kenney'],
  ['music/determined', 'Determined Pursuit'],
  ['music/Juhani', 'Epic Boss Battle'],
  ['music/forest', 'Cathedral in the forest'],
]);

// A real gunshot: the close microphone for the crack, the far one (quieter) for
// the room behind it.
const shot = (near, far, part, maxMs) => ({
  file: `${GUNS}/${near}`, part, gapMs: 300, tailMs: 600, maxMs,
  layers: [{ file: `${GUNS}/${far}`, part, gapMs: 300, tailMs: 600, gainDb: -7 }],
});

export const CUES = {
  'revolver.shot': [
    shot('Smith & Wesson 642/V_27P.wav', 'Smith & Wesson 642/V_22P.wav', 0, 650),
    shot('Smith & Wesson 642/V_27P.wav', 'Smith & Wesson 642/V_22P.wav', 1, 650),
    shot('1911/A_42P.wav', '1911/A_34P.wav', 0, 650),
    shot('1911/A_42P.wav', '1911/A_34P.wav', 1, 650),
  ],
  'revolver.reloadStart': [{ file: 'singles/gun_reload_lock_or_click_sound.mp3', speed: 1.1 }],
  'revolver.reloadEnd': [{ file: 'shotgun/ShotgunSounds/Shell in Chamber.mp3', part: 1, gapMs: 150 }],
  'revolver.dry': [{ file: `${KENNEY}/rpg/OGG/metalClick.ogg` }],
  'revolver.impact': [
    { file: SPLAT(1), maxMs: 320 }, { file: SPLAT(3), maxMs: 320 }, { file: SPLAT(6), maxMs: 320 },
  ],

  'shotgun.shot': [
    shot('CD/H_21P.wav', 'CD/H_16P.wav', 0, 850),
    shot('CD/H_21P.wav', 'CD/H_16P.wav', 1, 850),
    shot('Nova/O_21P.wav', 'Nova/O_17P.wav', 0, 850),
    shot('Nova/O_21P.wav', 'Nova/O_17P.wav', 1, 850),
  ],
  'shotgun.reloadStart': [{ file: 'shotgun/ShotgunSounds/First Shell.mp3' }],
  'shotgun.reloadEnd': [{ file: 'shotgun/ShotgunSounds/Rack.mp3' }],
  'shotgun.dry': [{ file: `${KENNEY}/rpg/OGG/metalClick.ogg`, speed: .85 }],
  'shotgun.impact': [
    { file: SPLAT(2), maxMs: 380, speed: .9 }, { file: SPLAT(4), maxMs: 380, speed: .9 }, { file: SPLAT(5), maxMs: 380, speed: .9 },
  ],

  'crossbow.shot': [0, 1, 2, 3].map((part) => ({
    file: `${BOW}/Crossbow Shoot.wav`, part, tailMs: 160, maxMs: 520,
    layers: [{ file: `${BOW}/Crossbow Bolt Pass.wav`, part: part % 3, tailMs: 80, gainDb: -9, offsetMs: 25 }],
  })),
  'crossbow.draw': [{ file: `${BOW}/English Longbow Draw.wav`, at: [1.25, 3.75], trim: false, fadeInMs: 60, fadeOutMs: 220 }],
  'crossbow.reloadStart': [{ file: `${BOW}/Crossbow Place Bolt.wav`, part: 3, gapMs: 250 }],
  'crossbow.reloadEnd': [{ file: `${BOW}/Crossbow Lever Trigger.wav`, part: 0, gapMs: 250, tailMs: 120 }],
  'crossbow.dry': [{ file: 'rpg80/wood_02.ogg' }],
  'crossbow.impact': [
    { file: SPLAT(7), maxMs: 300, layers: [{ file: 'rpg80/wood_01.ogg', gainDb: -3 }] },
    { file: SPLAT(8), maxMs: 300, layers: [{ file: 'rpg80/wood_03.ogg', gainDb: -3 }] },
    { file: SPLAT(4), maxMs: 300, layers: [{ file: 'rpg80/wood_05.ogg', gainDb: -3 }] },
  ],

  'flame.shot': [11, 7, 6, 8].map((n) => ({ file: FIRE(n), maxMs: 650 })),
  'flame.reloadStart': [{ file: 'rpg80/metal_03.ogg', speed: .9 }],
  'flame.reloadEnd': [{ file: FIRE(9), part: 1, tailMs: 120 }],
  'flame.dry': [{ file: `${KENNEY}/rpg/OGG/metalClick.ogg`, speed: .75 }],
  'flame.impact': [
    { file: 'singles/105016__julien-matthey__jm-fx-fireball-01.wav', maxMs: 650 },
    { file: 'rpg80/spell_fire_07.ogg', maxMs: 600 },
    { file: `${MAGIC}/Fire Spell Impact 4_s06.wav`, maxMs: 700 },
  ],

  // A skin's magic on top of every shot: short and soft.
  'skin.shana-astral-warden': [
    { file: `${MAGIC}/Healing Spell Impact 2_s08.wav`, maxMs: 450 },
    { file: `${MAGIC}/Healing Spell Impact 5_s08.wav`, maxMs: 450 },
    { file: 'magic/magical_1_0.ogg', maxMs: 450 },
  ],
  'skin.diamond-bloodmoon-regent': [
    { file: `${MAGIC}/Water Spell Impact 4_s06.wav`, speed: .72, maxMs: 480 },
    { file: `${MAGIC}/Water Spell Impact 1_s06.wav`, speed: .72, maxMs: 480 },
    { file: `${MAGIC}/Earth Spell Impact 2_s07.wav`, speed: .8, maxMs: 480 },
  ],
  'skin.scarlett-sunforge-phoenix': [
    { file: `${MAGIC}/Fire Spell Impact 3_s06.wav`, maxMs: 450 },
    { file: `${MAGIC}/Fire Spell Impact 5_s06.wav`, maxMs: 450 },
    { file: 'rpg80/spell_fire_01.ogg', maxMs: 450 },
  ],
  'skin.hina-void-lotus': [
    { file: `${MAGIC}/Wind Spell Impact 5_s07.wav`, speed: .7, maxMs: 480 },
    { file: `${BOOM}/GravityBomb_01_s01.wav`, speed: .9, maxMs: 450 },
    { file: `${MAGIC}/Wind Spell Impact 2_s07.wav`, speed: .7, maxMs: 480 },
  ],
  'skin.shana-celestial-dragon-sovereign': [
    { file: `${MAGIC}/Lightning Spell Impact 1_s06.wav`, speed: .8, maxMs: 520 },
    { file: `${MAGIC}/Lightning Spell Impact 4_s06.wav`, speed: .8, maxMs: 520 },
    { file: `${MAGIC}/Lightning Spell Impact 5_s06.wav`, speed: .8, maxMs: 520 },
  ],
  'skin.diamond-obsidian-eclipse-valkyrie': [
    { file: `${BOOM}/GravityBomb_02_s01.wav`, speed: .8, maxMs: 500 },
    { file: `${BOOM}/GravityBomb_03_s01.wav`, speed: .8, maxMs: 500 },
    { file: `${MAGIC}/Earth Spell Impact 4_s07.wav`, speed: .75, maxMs: 500 },
  ],
  'skin.scarlett-prismatic-tempest-seraph': [
    { file: `${MAGIC}/Lightning Spell Impact 2_s06.wav`, speed: 1.15, maxMs: 420 },
    { file: `${MAGIC}/Lightning Spell Impact 3_s06.wav`, speed: 1.15, maxMs: 420 },
    { file: 'magic/electricspell.ogg', maxMs: 420 },
  ],
  'skin.hina-nine-tail-chrono-kitsune': [
    { file: 'magic/magical_2.ogg', maxMs: 450, layers: [{ file: 'magic/ticks/ticking clock - tick1.wav', gainDb: -4 }] },
    { file: 'magic/magical_4.ogg', maxMs: 450, layers: [{ file: 'magic/ticks/ticking clock - tick2.wav', gainDb: -4 }] },
    { file: `${MAGIC}/Healing Spell Impact 3_s08.wav`, maxMs: 450, layers: [{ file: 'magic/ticks/ticking clock - tick3.wav', gainDb: -4 }] },
  ],

  'enemy.hit': [
    { file: 'creature1/hurt_01.ogg', maxMs: 280 }, { file: 'creature1/hurt_03.ogg', maxMs: 280 },
    { file: 'creature1/hurt_04.ogg', maxMs: 280 }, { file: 'rpg80/creature_hurt_01.ogg', maxMs: 280 },
  ],
  'enemy.die.tentacle': [
    { file: 'creature2/slime_02.ogg', maxMs: 600 }, { file: 'creature2/slime_05.ogg', maxMs: 600 },
    { file: 'rpg80/creature_slime_01.ogg', maxMs: 600 },
  ],
  'enemy.die.boomer': [
    { file: SPLAT(5), maxMs: 700, layers: [{ file: 'creature2/die_02.ogg', gainDb: -4 }] },
    { file: SPLAT(6), maxMs: 700, layers: [{ file: 'creature2/die_03.ogg', gainDb: -4 }] },
    { file: 'creature1/burble_01.ogg', maxMs: 700, layers: [{ file: SPLAT(2), gainDb: -3 }] },
  ],
  'enemy.die.eye': [
    { file: 'creature2/alien_08.ogg', maxMs: 600, layers: [{ file: SPLAT(7), gainDb: -8 }] },
    { file: 'creature2/weird_06.ogg', maxMs: 600, layers: [{ file: SPLAT(8), gainDb: -8 }] },
    { file: 'creature1/alien_03.ogg', maxMs: 600, layers: [{ file: SPLAT(7), gainDb: -8 }] },
  ],
  'boomer.fuse': [{ file: 'singles/fuse_0.ogg' }, { file: 'singles/fuse_0.ogg', speed: .88 }],
  'boomer.explode': [
    { file: 'singles/Chunky Explosion.mp3', maxMs: 1400, layers: [{ file: SPLAT(5), gainDb: -4 }] },
    { file: `${BOOM}/explosion_crunch_001_48kHz_16bit_1.36s_5803a7f0_s04.wav`, maxMs: 1300, layers: [{ file: SPLAT(6), gainDb: -4 }] },
    { file: `${BOOM}/low_frequency_explosion_001_48kHz_16bit_1s_a63b8c61_s04.wav`, maxMs: 1100, layers: [{ file: SPLAT(1), gainDb: -4 }] },
  ],
  'eye.spit': [{ file: 'creature1/spit_01.ogg' }, { file: 'creature1/spit_02.ogg' }, { file: 'creature1/spit_03.ogg' }],
  'boss.roar.elder': [{ file: 'singles/monster_roar.wav', maxMs: 3200, fadeOutMs: 700 }],
  'boss.roar.shub': [{
    file: BEAST('Beast Growl 3'), speed: .9, fadeOutMs: 500,
    layers: [{ file: 'creature2/roar_05.ogg', speed: .62, gainDb: -6 }],
  }],
  'boss.charge': [
    { file: 'singles/monster-snarl-attack.ogg', part: 0, maxMs: 1200 },
    { file: 'singles/monster-snarl-attack.ogg', part: 2, maxMs: 1200 },
  ],
  'boss.stomp': [
    { file: 'creature2/stomp_01.ogg', layers: [{ file: `${BOOM}/low_frequency_explosion_001_48kHz_16bit_1s_a63b8c61_s04.wav`, gainDb: -5 }] },
    { file: 'creature2/stomp_01.ogg', speed: .85, layers: [{ file: 'rpg80/stones_04.ogg', gainDb: -6 }] },
    { file: 'creature2/stomp_01.ogg', speed: .75, layers: [{ file: `${BOOM}/low_frequency_explosion_000_48kHz_16bit_2s_84586419_s04.wav`, gainDb: -7, maxMs: 900 }] },
  ],
  'boss.die': [{
    file: BEAST('Dieing Beast'), speed: .75, fadeOutMs: 600,
    layers: [{ file: `${BOOM}/low_frequency_explosion_000_48kHz_16bit_2s_84586419_s04.wav`, gainDb: -6 }],
  }],

  'xp.pickup': [{ file: `${KENNEY}/interface/Audio/glass_002.ogg`, maxMs: 180 }],
  'chest.open': [{ file: `${KENNEY}/rpg/OGG/metalLatch.ogg`, layers: [{ file: 'rpg80/item_coins_04.ogg', offsetMs: 160, gainDb: -2 }] }],
  'level.up': [{ file: `${MAGIC}/Healing Spell Impact 1_s08.wav`, maxMs: 1400 }],
  'upgrade.pick': [{ file: `${KENNEY}/interface/Audio/confirmation_002.ogg` }],
  'ui.tap': [{ file: `${KENNEY}/interface/Audio/select_001.ogg` }, { file: `${KENNEY}/interface/Audio/select_002.ogg` }],
  'purchase.done': [{ file: `${KENNEY}/rpg/OGG/handleCoins2.ogg` }],
  revive: [{ file: `${MAGIC}/Healing Spell Impact 5_s08.wav`, maxMs: 1500 }],
  heartbeat: [{ file: 'singles/heartbeat_slow_0.wav', part: 0, gapMs: 300, tailMs: 120 }],
};

// Looping music, mono (a decoded stereo track would double its memory on a
// phone). Each file is one seamless loop (checked: no jump where it wraps).
export const MUSIC = {
  battle: { file: 'music/determined_pursuit_loop.wav' },
  boss: { file: 'music/Juhani Junkala - Epic Boss Battle.wav' },
  menu: { file: 'music/forest_2_0.ogg' },
};

// One-shot stings over the ducked loop.
export const STINGS = {
  victory: { file: JINGLE(15) },
  bossDefeated: { file: JINGLE(11) },
  defeat: { file: JINGLE('03'), speed: .8 },
};
