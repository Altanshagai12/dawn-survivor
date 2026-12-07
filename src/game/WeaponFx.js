import { WEAPONS } from '../data/weapons.js?build=20261207s';

// Animated weapon effects drawn by hand (scripts/art/codex-fx.mjs) and packed into
// one atlas per set (scripts/art/build-fx-atlas.mjs): muzzle flashes, flying
// projectiles, impacts, trails, death bursts and spent casings. Effect sprites are pooled and stay
// inside a shared effect budget (the plain set shares performance.vfxCap with the
// older flashes, a premium skin's set shares premiumVfxCap with its director); when
// it is full, a new effect only pushes out a less important one. Everything here is
// looks only: a projectile's hitbox is computed after its art is put on, from the
// same size as before (CombatSystem.spawnBullet).

// The plain guns' projectile textures and the animated projectile that replaces each.
export const PROJECTILE_EFFECTS = Object.freeze({
  'bullet-revolver': 'revolver-shot',
  'bullet-pellet': 'shotgun-shot',
  'bullet-bolt': 'crossbow-shot',
  'bullet-flame': 'flame-shot',
});

export const fxAnimationKey = (set, effect) => `fx-${set}-${effect}`;

// The effect drawn for a gun's own projectile size; bigger shots are drawn bigger.
function referenceSize(effect) {
  return WEAPONS[effect.split('-')[0]]?.bulletSize || 8;
}

export function fxSizeScale(effect, size) {
  const ratio = (size || referenceSize(effect)) / referenceSize(effect);
  return Math.min(1.5, Math.max(.85, Math.sqrt(ratio)));
}

// A projectile's drawn scale: its world size at the gun's own bullet size, grown or
// shrunk with the shot the same way the old projectile art was.
export function fxProjectileScale(fx, effect, size) {
  return fx.world / fx.px * (size || referenceSize(effect)) / referenceSize(effect);
}

export class WeaponFx {
  // `budget` names the scene counter and the performance cap this set counts against;
  // `othersLive` adds effects drawn elsewhere that share the same cap.
  constructor(scene, { set, key, manifest, budget = { counter: 'activeVfx', cap: 'vfxCap' }, othersLive = () => 0 }) {
    this.scene = scene;
    this.set = set;
    this.key = key;
    this.budget = budget;
    this.othersLive = othersLive;
    this.effects = manifest?.effects || {};
    this.pool = [];
    this.live = [];
    this.serial = 0;
    this.animationKeys = [];
    for (const [name, fx] of Object.entries(this.effects)) {
      const animKey = fxAnimationKey(set, name);
      this.animationKeys.push(animKey);
      if (scene.anims.exists(animKey)) continue;
      scene.anims.create({
        key: animKey,
        frames: Array.from({ length: fx.frames }, (_, index) => ({ key, frame: `${name}-${index}` })),
        frameRate: fx.fps,
        repeat: fx.loop ? -1 : 0,
      });
    }
    // Arcade writes a body's final position after Scene.update: followers read it then.
    scene.events?.on('postupdate', this.syncFollowers, this);
  }

  has(effect) { return Object.hasOwn(this.effects, effect); }

  cap() { return this.scene.performance?.[this.budget.cap] || 72; }

  used() { return (this.scene[this.budget.counter] || 0) + this.othersLive(); }

  count(delta) {
    this.scene[this.budget.counter] = Math.max(0, (this.scene[this.budget.counter] || 0) + delta);
  }

  obtain(priority) {
    if (this.used() < this.cap()) {
      const idle = this.pool.find((entry) => !entry.live);
      if (idle) return idle;
      if (this.pool.length < this.cap()) {
        const sprite = this.scene.add.sprite(0, 0, this.key).setVisible(false).setActive(false);
        const entry = { sprite, live: false, priority: 0, follow: null, motion: null };
        sprite.on(Phaser.Animations.Events.ANIMATION_COMPLETE, () => this.release(entry));
        this.pool.push(entry);
        return entry;
      }
    }
    // Full: the oldest less important effect makes room (the list is oldest first).
    const victim = this.live.find((entry) => entry.priority < priority);
    if (!victim) return null;
    this.release(victim);
    return victim;
  }

  start(effect, x, y, {
    rotation = 0, scale = 1, depth = 36, priority = 1, alpha = 1, flipY = false, startFrame = 0,
    blend = Phaser.BlendModes.ADD,
  }) {
    const fx = this.effects[effect];
    if (!fx) return null;
    const entry = this.obtain(priority);
    if (!entry) return null;
    entry.live = true;
    entry.priority = priority;
    this.live.push(entry);
    this.count(1);
    entry.sprite.setTexture(this.key, `${effect}-${startFrame}`).setOrigin(fx.anchor[0], fx.anchor[1])
      .setPosition(x, y).setRotation(rotation).setFlipY(flipY).setScale(fx.world / fx.px * scale)
      .setAlpha(alpha).setDepth(depth).setBlendMode(blend)
      .setActive(true).setVisible(true);
    entry.sprite.play({ key: fxAnimationKey(this.set, effect), startFrame });
    return entry;
  }

  // A one-shot effect at (x, y). `scale` multiplies the drawn world size.
  play(effect, x, y, options = {}) {
    return this.start(effect, x, y, options)?.sprite ?? null;
  }

  // A looping projectile drawn over `bullet` along its flight until the bullet is gone.
  // `scale` is the full drawn scale here (see fxProjectileScale).
  attach(bullet, effect, { scale = 1, alpha = 1, depth = 29, priority = 1 } = {}) {
    const fx = this.effects[effect];
    if (!fx || !bullet?.active) return null;
    const startFrame = this.serial++ % fx.frames;
    const entry = this.start(effect, bullet.x, bullet.y, {
      rotation: bullet.trajectoryAngle ?? bullet.rotation ?? 0, alpha, depth, priority, startFrame,
      scale: scale * fx.px / fx.world,
    });
    if (!entry) return null;
    entry.follow = bullet;
    bullet.once?.('destroy', () => { if (entry.follow === bullet) this.release(entry); });
    return entry.sprite;
  }

  // A solid object (a spent casing) thrown from (x, y): it tumbles along an arc to
  // (x + dx, y + dy), hops once, lies there on `restFrame` and fades away.
  toss(effect, x, y, {
    dx = 0, dy = 0, lift = 10, flight = 360, rest = 600, fade = 300, restFrame = 0,
    scale = 1, depth = 24, priority = 0,
  } = {}) {
    const fx = this.effects[effect];
    if (!fx) return null;
    const entry = this.start(effect, x, y, {
      scale, depth, priority, startFrame: this.serial++ % fx.frames, blend: Phaser.BlendModes.NORMAL,
    });
    if (!entry) return null;
    entry.motion = { effect, x, y, dx, dy, lift, flight, rest, fade, restFrame, t: 0, landed: false };
    return entry.sprite;
  }

  move(entry, delta) {
    const m = entry.motion;
    const sprite = entry.sprite;
    m.t += delta;
    if (m.t < m.flight) {
      // Most of the way on the throw, the rest on one small hop.
      const k = m.t / m.flight;
      const [from, to, h, u] = k < .75 ? [0, .85, m.lift, k / .75] : [.85, 1, m.lift * .2, (k - .75) / .25];
      const along = from + (to - from) * u;
      sprite.setPosition(m.x + m.dx * along, m.y + m.dy * along - h * 4 * u * (1 - u));
      return;
    }
    if (!m.landed) {
      m.landed = true;
      sprite.anims?.stop();
      sprite.setFrame(`${m.effect}-${m.restFrame}`).setPosition(m.x + m.dx, m.y + m.dy);
    }
    const fading = m.t - m.flight - m.rest;
    if (fading >= m.fade) this.release(entry);
    else if (fading > 0) sprite.setAlpha(1 - fading / m.fade);
  }

  syncFollowers(_time, delta) {
    for (const entry of this.live.slice()) {
      if (entry.motion) {
        if (!this.scene.time?.paused) this.move(entry, Number.isFinite(delta) ? delta : 1000 / 60);
        continue;
      }
      const bullet = entry.follow;
      if (!bullet) continue;
      if (!bullet.active) { this.release(entry); continue; }
      entry.sprite.setPosition(bullet.x, bullet.y).setRotation(bullet.trajectoryAngle ?? bullet.rotation ?? 0);
    }
  }

  release(entry) {
    if (!entry.live) return;
    entry.live = false;
    entry.follow = null;
    entry.motion = null;
    entry.sprite.anims?.stop();
    entry.sprite.setVisible(false).setActive(false);
    const index = this.live.indexOf(entry);
    if (index >= 0) this.live.splice(index, 1);
    this.count(-1);
  }

  // Puts the animated projectile on a plain gun's bullet. Called before the bullet's
  // body is fitted, so the hitbox keeps its world size whatever the art.
  styleProjectile(bullet, size) {
    if (!bullet || bullet.skin) return false;
    const effect = PROJECTILE_EFFECTS[bullet.texture?.key];
    const fx = effect && this.effects[effect];
    if (!fx) return false;
    // Bullets start on different frames, so a volley does not flicker in step.
    const startFrame = this.serial++ % fx.frames;
    bullet.setTexture(this.key, `${effect}-${startFrame}`).setOrigin(fx.anchor[0], fx.anchor[1])
      .setScale(fxProjectileScale(fx, effect, size));
    bullet.play?.({ key: fxAnimationKey(this.set, effect), startFrame });
    return true;
  }

  // `removeAnimations` when the atlas itself is about to be freed (a premium skin's set).
  destroy({ removeAnimations = false } = {}) {
    this.scene.events?.off('postupdate', this.syncFollowers, this);
    this.live.slice().forEach((entry) => this.release(entry));
    this.pool.forEach((entry) => entry.sprite.destroy());
    this.pool = [];
    this.live = [];
    if (removeAnimations) this.animationKeys.forEach((key) => this.scene.anims.remove?.(key));
  }
}

// An effect set, once its atlas and manifest have loaded (null otherwise, and every
// caller then keeps the older drawn effects).
export function createWeaponFx(scene, art, set = 'base', options = {}) {
  if (!art || !scene.textures.exists(art.key) || !scene.cache.json.exists(art.manifestKey)) return null;
  return new WeaponFx(scene, { set, key: art.key, manifest: scene.cache.json.get(art.manifestKey), ...options });
}
