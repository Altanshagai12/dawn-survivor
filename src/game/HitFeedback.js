// How a hit looks on the body it lands on: the struck creature flashes as a solid
// silhouette of its own tint (white, or icy while frozen, orange while burning) and a
// boss's pose freezes for a moment. Looks only: movement, damage and every timer run
// as before. The freeze never touches a boss's actions, so a wind-up always lasts
// exactly as long as the warning it gives.

export const HIT_FLASH_MS = 60;
// Under steady fire the body still shows most of the time: one flash per this many ms.
export const HIT_FLASH_GAP_MS = 150;
export const BOSS_HIT_STOP_MS = 50;
// A fast gun would otherwise keep a boss frozen; one freeze per this many ms.
export const BOSS_HIT_STOP_GAP_MS = 170;

export function flashHit(enemy, now) {
  const modes = globalThis.Phaser?.TintModes;
  if (!enemy?.active || !modes || typeof enemy.setTintMode !== 'function') return false;
  if (now >= (enemy.hitFlashReadyAt || 0)) {
    enemy.hitFlashUntil = now + HIT_FLASH_MS;
    enemy.hitFlashReadyAt = now + HIT_FLASH_GAP_MS;
    enemy.setTintMode(modes.FILL);
  }
  if (enemy.enemyDef?.boss && !enemy.creatureAction && now >= (enemy.hitStopReadyAt || 0)) {
    enemy.hitStopUntil = now + BOSS_HIT_STOP_MS;
    enemy.hitStopReadyAt = now + BOSS_HIT_STOP_GAP_MS;
  }
  return true;
}

export function hitFlashing(enemy, now) {
  return enemy?.hitFlashUntil > now;
}

// Every frame for every enemy, before its status tint is set: ends a finished flash.
export function settleHitFlash(enemy, now) {
  if (!enemy?.hitFlashUntil || now < enemy.hitFlashUntil) return;
  enemy.hitFlashUntil = 0;
  const modes = globalThis.Phaser?.TintModes;
  if (modes) enemy.setTintMode?.(modes.MULTIPLY);
}

// A pooled enemy reused for a new creature starts without a flash or freeze.
export function resetHitFeedback(enemy) {
  if (!enemy) return;
  enemy.hitFlashUntil = 0;
  enemy.hitFlashReadyAt = 0;
  enemy.hitStopUntil = 0;
  enemy.hitStopReadyAt = 0;
  const modes = globalThis.Phaser?.TintModes;
  if (modes) enemy.setTintMode?.(modes.MULTIPLY);
}

// After the move animation is chosen each frame: holds a struck boss's pose.
export function holdHitStop(enemy, now) {
  if (!enemy?.hitStopUntil) return;
  if (now < enemy.hitStopUntil && !enemy.creatureAction && enemy.anims) enemy.anims.timeScale = 0;
  else enemy.hitStopUntil = 0;
}
