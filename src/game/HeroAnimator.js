// Animation state of a hero drawn with the pose-guided art (assets/characters/<id>):
// idle and run in five drawn directions (the left three are mirrored), a hit
// reaction, a death or victory pose when the run ends, and a short victory pose
// mid-run (a boss falls) while the player stands still. A hero left standing looks
// around now and then: the body turns to one side, back, to the other side, back.
import { directionRowFromVector } from './simulation.js?build=20260826j';

// Screen rows as directionRowFromVector numbers them: 0 n, 1 ne, 2 e, 3 se, 4 s, 5 sw, 6 w, 7 nw.
const ROW_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SE', 'E', 'NE'];
const SECTOR = Math.PI / 4;
const TURN_MARGIN = .14;          // radians past a sector edge before the body turns
const BACKPEDAL_DOT = -.35;       // moving this much against the facing plays the run backwards
const COMPLETE = 'animationcomplete';
const FIDGET_AFTER_MS = 5000;     // standing still this long before the first look around
const FIDGET_GAP_MS = [6000, 9500];
const GLANCE_MS = 900;            // each look to a side; then back to the front for half of it

// The steps of one look around, as row offsets and how long each is held.
export function glanceSteps(first) {
  return [[first, GLANCE_MS], [0, GLANCE_MS / 2], [-first, GLANCE_MS], [0, 1]];
}

const rowAngle = (row) => row * SECTOR - Math.PI / 2;

export function heroAnimationKey(art, anim, dir) {
  return `${art.key}-${anim}-${dir}`;
}

export function createHeroAnimations(scene, art, manifest) {
  for (const [anim, spec] of Object.entries(manifest.anims)) for (const dir of spec.dirs) {
    const key = heroAnimationKey(art, anim, dir);
    if (scene.anims.exists(key)) continue;
    scene.anims.create({
      key,
      frames: scene.anims.generateFrameNames(art.key, { prefix: `${anim}-${dir}-`, start: 0, end: spec.frames - 1 }),
      frameRate: spec.fps,
      repeat: spec.loop ? -1 : 0,
    });
  }
}

export function removeHeroAnimations(scene, art, manifest) {
  for (const [anim, spec] of Object.entries(manifest.anims)) {
    for (const dir of spec.dirs) scene.anims.remove(heroAnimationKey(art, anim, dir));
  }
}

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

// Keeps the current row until the aim is clearly inside a neighbouring sector, so
// an aim sitting on a boundary does not flicker between two bodies.
export function stickyDirectionRow(x, y, previous) {
  const row = directionRowFromVector(x, y);
  if (previous == null || row === previous || Math.hypot(x, y) < .001) return row;
  const away = Math.abs(wrap(Math.atan2(y, x) - (previous * SECTOR - Math.PI / 2)));
  return away > SECTOR / 2 + TURN_MARGIN ? row : previous;
}

export function drawnDirection(row) {
  return { dir: ROW_DIRS[row], flipX: row >= 5 };
}

// Legs follow the real ground speed: the firing slow-down slows the stride too.
export function runTimeScale(speed, baseSpeed) {
  if (!(baseSpeed > 0)) return 1;
  return Math.max(.45, Math.min(1.7, speed / baseSpeed));
}

export function isBackpedal(moveX, moveY, faceX, faceY) {
  const move = Math.hypot(moveX, moveY), face = Math.hypot(faceX, faceY);
  if (move < .001 || face < .001) return false;
  return (moveX * faceX + moveY * faceY) / (move * face) < BACKPEDAL_DOT;
}

export class HeroAnimator {
  constructor(sprite, art, manifest, baseSpeed) {
    Object.assign(this, { sprite, art, manifest, baseSpeed, mode: 'move', row: 4, onEnd: null });
    this.idleSince = 0;
    this.fidget = null;
    this.glanceAngle = undefined;
    this.onComplete = (animation) => {
      const key = animation?.key;
      if (this.mode === 'hurt' && key?.startsWith(`${art.key}-hurt-`)) this.mode = 'move';
      if (this.mode === 'ending' && this.onEnd) { const done = this.onEnd; this.onEnd = null; done(); }
    };
    sprite.on?.(COMPLETE, this.onComplete);
  }

  play(anim, dir, { reverse = false, keepPhase = false } = {}) {
    const key = heroAnimationKey(this.art, anim, dir);
    const anims = this.sprite.anims;
    if (anims?.currentAnim?.key === key && anims.isPlaying) {
      if (Boolean(anims.inReverse) !== reverse) anims.reverse();
      return;
    }
    const startFrame = keepPhase && anims?.currentAnim?.key?.startsWith(`${this.art.key}-${anim}-`)
      ? anims.currentFrame?.index - 1 || 0 : 0;
    const config = { key, startFrame: Math.max(0, startFrame) };
    if (reverse) this.sprite.playReverse(config);
    else this.sprite.play(config);
  }

  update(facing, move, speed, firing = false) {
    // Moving or shooting takes the hero straight out of a mid-run victory pose.
    if (this.mode === 'cheer' && (firing || Math.hypot(move.x, move.y) > .08)) this.mode = 'move';
    if (this.mode !== 'move') return;
    const previous = this.row;
    this.row = stickyDirectionRow(facing.x, facing.y, this.row);
    const now = this.sprite.scene?.time?.now ?? 0;
    const moving = Math.hypot(move.x, move.y) > .08;
    if (moving || firing || this.row !== previous) { this.idleSince = now; this.fidget = null; }
    const shown = moving ? this.row : (this.row + this.glance(now) + 8) % 8;
    // The gun turns with a glance; undefined = the aim decides.
    this.glanceAngle = shown === this.row ? undefined : rowAngle(shown);
    const { dir, flipX } = drawnDirection(shown);
    this.sprite.setFlipX?.(flipX);
    this.sprite.directionRow = this.row;
    const anims = this.sprite.anims;
    if (Math.hypot(move.x, move.y) > .08) {
      this.play('run', dir, { reverse: isBackpedal(move.x, move.y, facing.x, facing.y), keepPhase: true });
      if (anims) anims.timeScale = runTimeScale(speed, this.baseSpeed);
    } else {
      this.play('idle', dir, { keepPhase: true });
      if (anims) anims.timeScale = 1;
    }
  }

  // Row offset of the current look around (0 = facing where the aim is).
  glance(now) {
    if (now - this.idleSince < FIDGET_AFTER_MS) { this.nextFidgetAt = 0; return 0; }
    if (!this.fidget) {
      if (now < (this.nextFidgetAt || 0)) return 0;
      this.fidget = { at: now, steps: glanceSteps(Math.random() < .5 ? 1 : -1) };
    }
    let t = now - this.fidget.at;
    for (const [offset, ms] of this.fidget.steps) {
      if (t < ms) return offset;
      t -= ms;
    }
    this.fidget = null;
    this.nextFidgetAt = now + FIDGET_GAP_MS[0] + Math.random() * (FIDGET_GAP_MS[1] - FIDGET_GAP_MS[0]);
    return 0;
  }

  hurt() {
    if (this.mode !== 'move' && this.mode !== 'cheer') return;
    this.mode = 'hurt';
    if (this.sprite.anims) this.sprite.anims.timeScale = 1;
    this.play('hurt', drawnDirection(this.row).dir);
  }

  // Plays the death (won = false) or victory pose once; onDone runs when it ends.
  finish(won, onDone) {
    const anim = won ? 'victory' : 'death';
    const spec = this.manifest.anims[anim];
    if (!spec) { onDone?.(); return; }
    const drawn = drawnDirection(this.row);
    const dir = spec.dirs.includes(drawn.dir) ? drawn.dir : spec.dirs[0];
    // A sideways-only pose still falls toward the side the hero was facing.
    if (won) this.sprite.setFlipX?.(false);
    else if (this.row !== 0 && this.row !== 4) this.sprite.setFlipX?.(drawn.flipX);
    this.mode = 'ending';
    this.onEnd = onDone || null;
    if (this.sprite.anims) this.sprite.anims.timeScale = 1;
    this.play(anim, dir);
  }

  // The victory pose for a moment (a boss fell), only when standing still; any
  // move or shot ends it at once (update), so it never takes control away.
  cheer(ms) {
    const spec = this.manifest.anims.victory;
    const anims = this.sprite.anims;
    if (this.mode !== 'move' || !spec || (anims?.currentAnim && !anims.currentAnim.key.includes('-idle-'))) return false;
    this.mode = 'cheer';
    this.sprite.setFlipX?.(false);
    this.play('victory', spec.dirs[0]);
    // The whole gesture in ms, then its last frame holds for a beat.
    if (anims) anims.timeScale = spec.frames / spec.fps * 1000 / ms;
    const token = this.cheerToken = {};
    this.sprite.scene?.time?.delayedCall?.(ms + 250, () => {
      if (this.cheerToken === token && this.mode === 'cheer') this.mode = 'move';
    });
    return true;
  }

  endingMs(won) {
    const spec = this.manifest.anims[won ? 'victory' : 'death'];
    return spec ? Math.ceil(spec.frames / spec.fps * 1000) : 0;
  }

  reset() {
    this.mode = 'move';
    this.fidget = null;
    this.glanceAngle = undefined;
    this.onEnd = null;
  }

  destroy() {
    this.sprite.off?.(COMPLETE, this.onComplete);
    this.onEnd = null;
  }
}
