import { QUIP_BUBBLE } from '../config/assets.js?build=20261207s';
import { QUIPS } from '../data/quips.js?build=20261207s';

// When the hero speaks: every line once per run, at least 20 s between two lines;
// the rare one-off moments (a boss arriving or falling, the continue, dawn) need
// only 8 s, so a kill-streak line can never swallow "That was easy." Nothing is said
// while an upgrade choice is open.
const GAP_MS = 20000;
const MOMENT_GAP_MS = 8000;
const MOMENTS = new Set(['bossArrives', 'bossDefeated', 'revive', 'dawn']);
const STREAK_KILLS = 40;
const STREAK_WINDOW_MS = 8000;
const SHOW_MS = 2600;
// The bubble art is packed at 128 px tall; drawn about 26 world px tall over the head.
const BUBBLE_SCALE = .2;
const TEXT_PX = 44;
const PAD_X = 56;
const PAD_Y = 30;

export class QuipPolicy {
  constructor(heroId, { random = Math.random } = {}) {
    this.lines = Object.hasOwn(QUIPS, heroId) ? QUIPS[heroId] : QUIPS.shana;
    this.random = random;
    this.used = new Set();
    this.lastAt = -Infinity;
  }

  pick(event, now) {
    if (now - this.lastAt < (MOMENTS.has(event) ? MOMENT_GAP_MS : GAP_MS)) return null;
    const options = (this.lines[event] || []).map((line, index) => ({ line, id: `${event}:${index}` }))
      .filter(({ id }) => !this.used.has(id));
    if (!options.length) return null;
    const { line, id } = options[Math.min(options.length - 1, Math.floor(this.random() * options.length))];
    this.used.add(id);
    this.lastAt = now;
    return line;
  }
}

// Many kills in a few seconds; the window empties once it has fired.
export class KillStreak {
  constructor() { this.times = []; }

  note(now) {
    this.times.push(now);
    while (this.times.length && now - this.times[0] > STREAK_WINDOW_MS) this.times.shift();
    if (this.times.length < STREAK_KILLS) return false;
    this.times.length = 0;
    return true;
  }
}

export class HeroQuips {
  constructor(scene, { heroId, lang = 'en', random } = {}) {
    this.scene = scene;
    this.lang = lang === 'mn' ? 'mn' : 'en';
    this.policy = new QuipPolicy(heroId, { random });
    this.streak = new KillStreak();
    this.bubble = null;
    this.follow = () => this.place();
    scene.events?.on?.('postupdate', this.follow);
  }

  say(event, { now = this.scene.time?.now ?? 0 } = {}) {
    if (this.scene.choiceOpen || (this.scene.ended && event !== 'dawn')) return null;
    const line = this.policy.pick(event, now);
    if (line) this.show(line[this.lang]);
    return line;
  }

  noteKill(now = this.scene.time?.now ?? 0) {
    if (this.streak.note(now)) this.say('streak', { now });
  }

  show(text) {
    const scene = this.scene;
    if (!scene.add?.nineslice || !scene.textures?.exists?.(QUIP_BUBBLE.key)) return;
    this.clear();
    const label = scene.add.text(0, 0, text, {
      fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif', fontStyle: 'bold', fontSize: `${TEXT_PX}px`,
      color: '#f6eedc', align: 'center', wordWrap: { width: 620, useAdvancedWrap: true },
      stroke: '#070a14', strokeThickness: 6,
    }).setOrigin(.5, .5);
    const slice = scene.textures.get(QUIP_BUBBLE.key).customData?.meta?.slice || {};
    const corner = slice.left || 46;
    const width = Math.max(corner * 2 + 24, label.width + PAD_X * 2);
    const height = Math.max(128, label.height + PAD_Y * 2);
    const panel = scene.add.nineslice(0, 0, QUIP_BUBBLE.key, 'panel', width, height,
      corner, slice.right || corner, slice.top || corner, slice.bottom || corner);
    // The tail tucks a few pixels under the panel's bottom edge.
    const tail = scene.add.image(0, height / 2 - 8, QUIP_BUBBLE.key, 'tail').setOrigin(.5, 0);
    const container = scene.add.container(0, 0, [tail, panel, label]).setDepth(80)
      .setScale(BUBBLE_SCALE * .6).setAlpha(0);
    this.bubble = { container, lift: (height / 2 + tail.height - 8) * BUBBLE_SCALE };
    this.place();
    scene.tweens.add({ targets: container, scale: BUBBLE_SCALE, alpha: 1, duration: 170, ease: 'Back.Out' });
    scene.tweens.add({ targets: container, alpha: 0, delay: SHOW_MS, duration: 240,
      onComplete: () => { if (this.bubble?.container === container) this.clear(); } });
  }

  // Above the head: the tail's tip sits a little over the top of the hero.
  place() {
    const player = this.scene.player;
    const container = this.bubble?.container;
    if (!container?.active || !player?.active) return;
    const height = player.displayHeight || 78;
    const head = player.y - height * (this.scene.heroArtManifest ? .5 : .55);
    container.setPosition(player.x, head - this.bubble.lift);
  }

  clear() {
    if (!this.bubble) return;
    this.scene.tweens?.killTweensOf?.(this.bubble.container);
    this.bubble.container.destroy();
    this.bubble = null;
  }

  destroy() {
    this.scene.events?.off?.('postupdate', this.follow);
    this.clear();
  }
}
