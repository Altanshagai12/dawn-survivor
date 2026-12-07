import { screenPan } from '../audio/AudioDirector.js?build=20261207s';

// The run's moments, voiced through the page's one AudioDirector. Every method is
// a no-op without a director (tests, a WebView with no Web Audio), and a cue whose
// file is not in the sound bank yet simply stays quiet: nothing here changes play.
const XP_CHAIN_S = .55;     // pickups closer than this climb in pitch
const XP_CHAIN_MAX = 12;    // ... up to one octave
const RUN_CUES = Object.freeze([
  'enemy.hit', 'enemy.die.tentacle', 'enemy.die.boomer', 'enemy.die.eye', 'boomer.fuse', 'boomer.explode',
  'eye.spit', 'boss.roar.elder', 'boss.roar.shub', 'boss.charge', 'boss.stomp', 'boss.die', 'xp.pickup',
  'chest.open', 'level.up', 'upgrade.pick', 'revive', 'heartbeat',
]);
const GUN_PARTS = Object.freeze(['shot', 'reloadStart', 'reloadEnd', 'dry', 'impact']);

export function runCueNames(weaponId, skinId) {
  const names = [...RUN_CUES, ...GUN_PARTS.map((part) => `${weaponId}.${part}`)];
  if (weaponId === 'crossbow') names.push('crossbow.draw');
  if (skinId) names.push(`skin.${skinId}`);
  return names;
}

// Pitch of the next XP pickup: each one inside the chain window a semitone higher.
export function xpChainRate(chain) {
  return 2 ** (Math.min(Math.max(0, chain), XP_CHAIN_MAX) / 12);
}

export class GameSounds {
  constructor(scene, director) {
    this.scene = scene;
    this.audio = director || null;
    this.xpChain = 0;
    this.xpAt = -Infinity;
    this.drawing = false;
  }

  cue(name, options) {
    return Boolean(this.audio?.cue(name, options));
  }

  // A cue placed left or right by where it happens on screen.
  at(name, x, options = {}) {
    return this.cue(name, { ...options, pan: screenPan(this.scene, x) });
  }

  startRun({ weaponId, skinId } = {}) {
    if (!this.audio) return;
    this.audio.preload(runCueNames(weaponId, skinId));
    this.audio.music.play('battle');
  }

  // Each frame: the heartbeat at one life left, the crossbow's string drawn the
  // moment its charge starts.
  update(state) {
    if (!this.audio || !state) return;
    if (state.hp === 1 && state.maxHp > 1) this.audio.cue('heartbeat');
    const drawing = state.weapon?.id === 'crossbow' && state.weaponCharge > 0;
    if (drawing && !this.drawing) this.audio.cue('crossbow.draw');
    this.drawing = drawing;
  }

  enemyHit(enemy) {
    if (enemy) this.at('enemy.hit', enemy.x);
  }

  enemyDied(enemy) {
    const definition = enemy?.enemyDef;
    if (definition && !definition.boss) this.at(`enemy.die.${definition.id}`, enemy.x);
  }

  bossArrives(definition) {
    if (!this.audio) return;
    this.audio.music.play('boss');
    if (this.audio.cue(`boss.roar.${definition?.id}`)) this.audio.duckMusic(1600, .3);
  }

  bossDefeated() {
    if (!this.audio) return;
    this.audio.cue('boss.die');
    void this.audio.music.sting('bossDefeated');
    this.audio.music.play('battle');
  }

  xp() {
    if (!this.audio) return;
    const now = this.audio.context?.currentTime ?? 0;
    this.xpChain = now - this.xpAt < XP_CHAIN_S ? this.xpChain + 1 : 0;
    this.xpAt = now;
    this.audio.cue('xp.pickup', { rate: xpChainRate(this.xpChain) });
  }

  choiceOpened(type) {
    if (type === 'level') this.cue('level.up');
  }

  endRun(won) {
    if (!this.audio) return;
    this.drawing = false;
    this.audio.music.stop();
    void this.audio.music.sting(won ? 'victory' : 'defeat');
  }

  revived() {
    if (!this.audio) return;
    this.audio.cue('revive');
    this.audio.music.play('battle');
  }
}
