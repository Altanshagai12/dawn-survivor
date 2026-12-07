// Enemies and bosses drawn with the pose-guided art (assets/characters/<id>):
// a move loop in five drawn directions (the left three mirrored), one-shot
// actions (attack, ignite, wind-up, entrance) and a death that plays on a pooled
// corpse sprite, so the enemy itself is released at once and the fight is unchanged.
// State lives on the pooled sprite: creatureRow (facing), creatureAction (one-shot).
import { drawnDirection, heroAnimationKey, stickyDirectionRow } from './HeroAnimator.js?build=20261207n';

const COMPLETE = 'animationcomplete';
const FACE_SPEED = 4;               // px/s below which a creature keeps its facing

export const creatureAnimationKey = heroAnimationKey;

// Sprite scale that keeps the creature as tall on screen as its old art.
export function creatureScale(art, manifest) {
  return art.figure / manifest.figureHeight;
}

// Where the ground shadow sits under the body, in world pixels below the sprite.
export function creatureShadowOffset(manifest, scale) {
  return (manifest.baseline - manifest.frameHeight / 2) * scale;
}

// A pooled sprite starts every life facing the viewer with no action or cue pending.
export function resetCreature(sprite) {
  sprite.creatureRow = 4;
  sprite.creatureAction = null;
  sprite.creatureResting = false;
  sprite.creatureCue = null;
  sprite.creatureCueAt = 0;
  sprite.creatureRoared = false;
  if (sprite.anims) sprite.anims.timeScale = 1;
}

function face(sprite, vx, vy) {
  if (Math.hypot(vx, vy) >= FACE_SPEED) sprite.creatureRow = stickyDirectionRow(vx, vy, sprite.creatureRow ?? 4);
  return drawnDirection(sprite.creatureRow ?? 4);
}

// One drawn direction of an animation: the facing one, or the only one it has.
function pick(spec, drawn) {
  if (spec.dirs.includes(drawn.dir)) return drawn;
  return { dir: spec.dirs[0], flipX: drawn.flipX && spec.dirs[0] !== 'S' && spec.dirs[0] !== 'N' };
}

// The move loop toward the velocity; a running one-shot action is left to finish.
export function playCreatureMove(sprite, art, vx, vy, timeScale = 1) {
  const drawn = face(sprite, vx, vy);
  sprite.creatureResting = false;
  if (sprite.creatureAction) return;
  sprite.setFlipX?.(drawn.flipX);
  sprite.play?.(creatureAnimationKey(art, 'move', drawn.dir), true);
  if (sprite.anims) sprite.anims.timeScale = timeScale;
}

// A still frame for creatures too far away to animate.
export function restCreature(sprite) {
  if (sprite.creatureResting) return;
  sprite.creatureResting = true;
  sprite.anims?.stop();
  sprite.creatureAction = null;
  sprite.setFrame?.(`move-${drawnDirection(sprite.creatureRow ?? 4).dir}-0`);
}

// Plays a one-shot action facing (fx, fy); returns false when the art lacks it.
export function playCreatureAction(sprite, art, manifest, anim, fx, fy) {
  const spec = manifest.anims[anim];
  if (!spec) return false;
  const drawn = pick(spec, face(sprite, fx, fy));
  sprite.creatureResting = false;
  sprite.creatureAction = anim;
  sprite.setFlipX?.(drawn.flipX);
  if (sprite.anims) sprite.anims.timeScale = 1;
  const key = creatureAnimationKey(art, anim, drawn.dir);
  sprite.off?.(COMPLETE, sprite.creatureActionDone);
  sprite.creatureActionDone = (animation) => {
    if (animation?.key !== key) return;
    sprite.off?.(COMPLETE, sprite.creatureActionDone);
    if (sprite.creatureAction === anim) sprite.creatureAction = null;
  };
  sprite.on?.(COMPLETE, sprite.creatureActionDone);
  sprite.play?.(key);
  return true;
}

export function actionMs(manifest, anim) {
  const spec = manifest.anims[anim];
  return spec ? Math.ceil(spec.frames / spec.fps * 1000) : 0;
}

// Death animations on plain pooled sprites (no physics), capped for low-end phones.
export class CreatureCorpses {
  constructor(scene, cap = 24) {
    Object.assign(this, { scene, cap, pool: [], live: 0 });
  }

  // onDone runs once the body has faded (or at once when no body is shown).
  play(enemy, art, manifest, onDone = null) {
    const spec = manifest?.anims?.death;
    if (!spec || this.live >= this.cap) { onDone?.(); return null; }
    let corpse = this.pool.find((item) => !item.active);
    if (!corpse) {
      corpse = this.scene.add.sprite(enemy.x, enemy.y, art.key);
      corpse.on(COMPLETE, () => this.fade(corpse));
      this.pool.push(corpse);
    }
    const drawn = pick(spec, drawnDirection(enemy.creatureRow ?? 4));
    corpse.setActive(true).setVisible(true).setAlpha(1).setTexture(art.key)
      .setPosition(enemy.x, enemy.y).setScale(enemy.scaleX, enemy.scaleY).setDepth(enemy.depth - 0.5)
      .setFlipX(drawn.flipX).clearTint?.();
    corpse.onDone = onDone;
    corpse.play(creatureAnimationKey(art, 'death', drawn.dir));
    this.live += 1;
    return corpse;
  }

  fade(corpse) {
    this.scene.tweens.add({ targets: corpse, alpha: 0, duration: 260, onComplete: () => this.release(corpse) });
  }

  release(corpse) {
    if (!corpse.active) return;
    corpse.anims?.stop();
    corpse.setActive(false).setVisible(false);
    this.live = Math.max(0, this.live - 1);
    const done = corpse.onDone;
    corpse.onDone = null;
    done?.();
  }

  destroy() {
    this.pool.forEach((corpse) => { corpse.onDone = null; corpse.destroy(); });
    this.pool = [];
    this.live = 0;
  }
}
