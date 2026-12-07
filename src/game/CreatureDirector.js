// How enemies and bosses look on screen. It dresses each pooled sprite in its art,
// keeps the legs in step with the real speed, plays the crawler's lunge, the
// boomer's fuse, the eye's spit, the Elder's roar and slash and Shub's charge tell
// from the fight's own state, and leaves the dying body behind as a corpse.
// It only reads the fight: no velocity, timer, hitbox or damage is changed here.
import { CREATURE_ART } from '../config/assets.js?build=20261207s';
import { isBossCharging } from './EnemyKnockback.js';
import { holdHitStop } from './HitFeedback.js?build=20261207q';
import { CreatureArtLibrary } from './CreatureArtLibrary.js?build=20261207s';
import {
  CreatureCorpses, creatureShadowOffset, playCreatureAction, playCreatureMove, resetCreature, restCreature,
} from './CreatureArt.js?build=20261207s';
import { attachGroundShadow, syncGroundShadow } from './VisualEffects.js?build=20260825r';

// Drawn while a boss's own atlas is still downloading; the fight goes on regardless.
const STAND_IN = Object.freeze({ elder: 'eye', shub: 'tentacle' });
const FLOATERS = new Set(['eye', 'elder']);
// Melee swings start this close (world px between centres), at most once per cooldown.
const MELEE = Object.freeze({
  tentacle: { reach: 74, cooldownMs: 1100 },
  elder: { reach: 132, cooldownMs: 1400 },
});
export const SPIT_LEAD_MS = 286;   // the glob leaves the eye on frame 5 of 8 at 14 fps
const EYE_RANGE = 540;             // EnemySystem only fires within this distance
const FACE = 100;                  // turns a unit direction into a facing "velocity"

// Animation speed for a creature moving at `speed`: walkers' legs match the ground
// they cover (faster in Shub's charge), floaters keep breathing even when still.
export function enemyStride(definition, speed, charging = false) {
  const ratio = speed / (definition?.speed || 1);
  if (FLOATERS.has(definition?.id)) return Math.min(1.4, .85 + ratio * .25);
  return Math.max(.5, Math.min(charging ? 2.4 : 1.7, ratio));
}

export class CreatureDirector {
  constructor(scene) {
    this.scene = scene;
    this.library = new CreatureArtLibrary(scene);
    this.corpses = new CreatureCorpses(scene, scene.performance?.mobile ? 16 : 24);
  }

  update(elapsed, now) {
    this.library.update(elapsed, now);
  }

  look(id) {
    return this.library.get(id) || (STAND_IN[id] ? this.library.get(STAND_IN[id]) : null);
  }

  // Puts a pooled sprite in this creature's art and returns its scale. With no art
  // at all (every download failed) it is drawn as a plain box of its size.
  dress(sprite, definition) {
    const look = this.look(definition.id);
    if (!look) {
      resetCreature(sprite);
      sprite.creatureLook = null;
      sprite.setTexture('__MISSING');
      return definition.size / 32;
    }
    const { art, manifest } = look;
    const scale = (CREATURE_ART[definition.id]?.figure ?? art.figure) / manifest.figureHeight;
    resetCreature(sprite);
    sprite.creatureLook = look;
    sprite.creatureStandIn = art.id !== definition.id;
    if (sprite.texture?.key !== art.key) sprite.setTexture(art.key, 'move-S-0');
    else sprite.setFrame('move-S-0');
    sprite.setScale(scale).setFlipX(false);
    this.fitShadow(sprite, definition, manifest, scale);
    return scale;
  }

  // Pooled sprites move between creatures, so the shadow is refitted every time.
  fitShadow(sprite, definition, manifest, scale) {
    const boss = Boolean(definition.boss);
    const options = {
      width: definition.size * .66,
      height: boss ? Math.max(12, definition.size * .18) : 10,
      offsetY: creatureShadowOffset(manifest, scale),
      depth: boss ? 23 : 19,
      alpha: .4,
    };
    if (!sprite.groundShadow) { attachGroundShadow(this.scene, sprite, options); return; }
    sprite.groundShadow.setDisplaySize(options.width, options.height).setDepth(options.depth);
    sprite.groundShadowOffsetY = options.offsetY;
    sprite.groundShadowAlpha = options.alpha;
  }

  // Every frame for every live enemy; `near` = inside the animation range.
  show(enemy, near, now, distance, nx, ny) {
    if ((!enemy.creatureLook || enemy.creatureStandIn) && this.library.get(enemy.enemyDef.id)) this.restyle(enemy);
    const look = enemy.creatureLook;
    if (!look) return;
    if (!near) {
      restCreature(enemy);
      enemy.groundShadow?.setVisible(false);
      return;
    }
    this.act(enemy, look, now, distance, nx, ny);
    const charging = isBossCharging(enemy, now);
    const { x: vx, y: vy } = enemy.body.velocity;
    const [fx, fy] = this.facing(enemy, now, nx, ny, vx, vy, charging);
    playCreatureMove(enemy, look.art, fx, fy, enemyStride(enemy.enemyDef, Math.hypot(vx, vy), charging));
    holdHitStop(enemy, now);
    enemy.groundShadow?.setVisible(true);
    syncGroundShadow(enemy);
  }

  // A boss drawn as a stand-in takes its own art the moment it arrives. The body is
  // refitted to the same world-size circle, so its hitbox does not change.
  restyle(enemy) {
    const scale = this.dress(enemy, enemy.enemyDef);
    const size = enemy.enemyDef.radius * 2 / scale;
    enemy.body?.setSize(size, size, true);
  }

  facing(enemy, now, nx, ny, vx, vy, charging) {
    if ((charging || enemy.chargePending) && enemy.chargeVector) {
      return [enemy.chargeVector.x * FACE, enemy.chargeVector.y * FACE];
    }
    if (enemy.knockbackUntil > now) return [0, 0];
    if (FLOATERS.has(enemy.enemyDef.id)) return [nx * FACE, ny * FACE];
    return [vx, vy];
  }

  act(enemy, look, now, distance, nx, ny) {
    if (enemy.creatureStandIn) return;
    const id = enemy.enemyDef.id;
    const play = (anim, x, y) => playCreatureAction(enemy, look.art, look.manifest, anim, x * FACE, y * FACE);
    if (id === 'boomer') {
      if (enemy.boomerExplodesAt && enemy.creatureCue !== enemy.boomerExplodesAt) {
        enemy.creatureCue = enemy.boomerExplodesAt;
        play('ignite', nx, ny);
      }
      return;
    }
    if (id === 'eye') {
      const due = enemy.nextAttack;
      if (distance < EYE_RANGE && now >= due - SPIT_LEAD_MS && enemy.creatureCue !== due) {
        enemy.creatureCue = due;
        play('attack', nx, ny);
      }
      return;
    }
    if (id === 'shub') {
      // The first charge opens with the rear-up and roar, the rest with the wind-up.
      if (enemy.chargePending && enemy.chargeVector && enemy.creatureCue !== enemy.telegraphUntil) {
        enemy.creatureCue = enemy.telegraphUntil;
        play(enemy.creatureRoared ? 'windup' : 'intro', enemy.chargeVector.x, enemy.chargeVector.y);
        enemy.creatureRoared = true;
      }
      return;
    }
    if (id === 'elder' && !enemy.creatureRoared) {
      if (this.scene.cameras?.main?.worldView?.contains?.(enemy.x, enemy.y)) {
        enemy.creatureRoared = true;
        play('intro', nx, ny);
      }
      return;
    }
    const melee = MELEE[id];
    if (melee && !enemy.creatureAction && distance < melee.reach && now >= enemy.creatureCueAt) {
      enemy.creatureCueAt = now + melee.cooldownMs;
      play('attack', nx, ny);
    }
  }

  // Leaves the dying body as a corpse; a boss's atlas is freed once it has faded.
  die(enemy) {
    const look = enemy.creatureLook;
    const id = enemy.enemyDef?.id;
    if (!look || !id) return;
    const done = CREATURE_ART[id]?.boss ? () => this.library.release(id) : null;
    this.corpses.play(enemy, look.art, look.manifest, done);
  }

  destroy() {
    this.corpses.destroy();
    this.library.destroy();
  }
}
