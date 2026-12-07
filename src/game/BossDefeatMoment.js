// The moment a boss falls: the world freezes for a beat (the run clock does not
// count it), a white flash, a "BOSS DEFEATED" banner, the victory sting, the hero's
// line and, when the player is standing still, a short victory pose.
export const BOSS_DEFEAT_HITSTOP_MS = 120;
export const BOSS_DEFEAT_POSE_MS = 600;

export function bossDefeatedMoment(scene) {
  scene.hitStop?.(BOSS_DEFEAT_HITSTOP_MS);
  if (!scene.reducedEffects) scene.cameras?.main?.flash?.(240, 255, 246, 226);
  const mn = scene.ui?.i18n?.lang === 'mn';
  scene.ui?.showBanner?.(mn ? 'БОСС ЯЛАГДЛАА' : 'BOSS DEFEATED');
  scene.sounds?.bossDefeated?.();
  scene.quips?.say?.('bossDefeated');
  scene.heroAnimator?.cheer?.(BOSS_DEFEAT_POSE_MS);
}

// Phaser keeps a scene's event emitter across restarts, so the listener added in
// create() comes off at shutdown; otherwise every "play again" adds one more and a
// single boss death plays the moment once per run played.
export function bindBossDefeatedMoment(scene) {
  const onDefeat = () => bossDefeatedMoment(scene);
  scene.events.on('boss-defeated', onDefeat);
  scene.events.once('shutdown', () => scene.events.off('boss-defeated', onDefeat));
}
