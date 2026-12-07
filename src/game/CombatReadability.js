// Aggregates damage at the target, keeping shotgun hits readable without
// spawning a text object for every pellet. No physics or damage changes.
export class CombatReadability {
  constructor(scene) { this.scene = scene; this.pending = new Map(); this.nextFlush = 0; this.active = 0; }
  hit(enemy, damage) {
    if (!this.scene.ui.preferences?.damageNumbers) return;
    const key = enemy.spawnId ?? enemy;
    if (!this.pending.has(key) && this.pending.size >= 20) return;
    const item = this.pending.get(key) || { amount: 0, x: enemy.x, y: enemy.y - enemy.displayHeight * .4, boss: enemy.enemyDef?.boss };
    item.amount += Math.max(0, damage);
    this.pending.set(key, item);
  }
  update(now) {
    if (now < this.nextFlush) return;
    this.nextFlush = now + 120;
    if (this.scene.ui.preferences?.damageNumbers) for (const item of this.pending.values()) {
      if (this.active >= 14) break;
      const label = this.scene.add.text(item.x, item.y, `${Math.round(item.amount)}`, {
        fontFamily: 'system-ui, sans-serif', fontSize: item.boss ? '19px' : '15px', fontStyle: 'bold',
        color: item.boss ? '#ffd78b' : '#dffcff', stroke: '#10131d', strokeThickness: 3,
        // Rasterize at the canvas density so the camera zoom does not blur it.
        resolution: this.scene.renderResolution || 1,
      }).setOrigin(.5).setDepth(42);
      this.active++;
      this.scene.tweens.add({ targets: label, y: item.y - 26, alpha: 0, duration: 600,
        onComplete: () => { label.destroy(); this.active--; } });
    }
    this.pending.clear();
  }
}
