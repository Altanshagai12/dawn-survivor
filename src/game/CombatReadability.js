// Aggregates damage at the target, keeping shotgun hits readable without
// spawning a text object for every pellet. No physics or damage changes.
//
// A label is a Phaser Text: its own canvas and GPU texture. Making and destroying
// one for every number churned textures all run long, so the labels are kept and
// reused (one set per look, so reuse only changes the digits).
export const MAX_LABELS = 14;

const LOOKS = Object.freeze({
  normal: Object.freeze({ fontSize: '15px', color: '#dffcff' }),
  boss: Object.freeze({ fontSize: '19px', color: '#ffd78b' }),
});

export class CombatReadability {
  constructor(scene) {
    this.scene = scene;
    this.pending = new Map();
    this.nextFlush = 0;
    this.active = 0;
    this.idle = { normal: [], boss: [] };
  }

  hit(enemy, damage) {
    if (!this.scene.ui.preferences?.damageNumbers) return;
    const key = enemy.spawnId ?? enemy;
    if (!this.pending.has(key) && this.pending.size >= 20) return;
    const item = this.pending.get(key) || { amount: 0, x: enemy.x, y: enemy.y - enemy.displayHeight * .4, boss: enemy.enemyDef?.boss };
    item.amount += Math.max(0, damage);
    this.pending.set(key, item);
  }

  label(look) {
    const resolution = this.scene.renderResolution || 1;
    let kept = this.idle[look].pop();
    while (kept && !kept.scene) kept = this.idle[look].pop();
    if (kept) {
      if (kept.style.resolution !== resolution) kept.setResolution(resolution);
      return kept.setActive(true).setVisible(true);
    }
    return this.scene.add.text(0, 0, '', {
      fontFamily: 'system-ui, sans-serif', fontStyle: 'bold', stroke: '#10131d', strokeThickness: 3,
      ...LOOKS[look],
      // Rasterize at the canvas density so the camera zoom does not blur it.
      resolution,
    }).setOrigin(.5).setDepth(42);
  }

  update(now) {
    if (now < this.nextFlush) return;
    this.nextFlush = now + 120;
    if (this.scene.ui.preferences?.damageNumbers) for (const item of this.pending.values()) {
      if (this.active >= MAX_LABELS) break;
      const look = item.boss ? 'boss' : 'normal';
      const label = this.label(look).setText(`${Math.round(item.amount)}`).setPosition(item.x, item.y).setAlpha(1);
      this.active++;
      this.scene.tweens.add({ targets: label, y: item.y - 26, alpha: 0, duration: 600,
        onComplete: () => {
          this.active--;
          label.setActive(false).setVisible(false);
          this.idle[look].push(label);
        } });
    }
    this.pending.clear();
  }
}
