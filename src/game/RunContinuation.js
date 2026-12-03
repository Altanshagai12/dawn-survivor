export function accountRunResult(profile, result, ledger) {
  if (!ledger.counted) { profile.runs += 1; ledger.counted = true; }
  if (result.won && !ledger.won) { profile.wins += 1; ledger.won = true; }
  profile.totalKills += Math.max(0, result.kills - (ledger.kills || 0));
  ledger.kills = result.kills;
}

// Phaser resumes its clock at current game time. Preserve remaining cooldowns,
// burns, charge windups and projectile lifetimes across a wallet/defeat pause.
export function rebaseRunDeadlines(scene, delta) {
  const shift = (object, keys) => keys.forEach((key) => {
    if (Number.isFinite(object?.[key]) && object[key] > 0) object[key] += delta;
  });
  shift(scene, ['aimHoldUntil', 'diagnosticsAt']);
  shift(scene.combat, ['nextShotAt']);
  shift(scene.characterAbility, ['dashUntil', 'nextDashAt']);
  shift(scene.enemySystem, ['steeringAt']);
  for (const clone of scene.characterAbility?.clones || []) shift(clone, ['expiresAt', 'nextAttackAt']);
  for (const group of [scene.bullets, scene.enemyBullets]) {
    for (const bullet of group?.getChildren() || []) shift(bullet, ['expiresAt']);
  }
  for (const enemy of scene.enemies.getChildren()) {
    shift(enemy, ['nextAttack', 'nextContactAt', 'chargeUntil', 'telegraphUntil', 'boomerExplodesAt', 'knockbackUntil']);
    shift(enemy.status, ['burnUntil', 'burnTick', 'freezeUntil']);
    for (const key of Object.keys(enemy.data?.values || {})) {
      if (key.endsWith('HitAt')) shift(enemy.data.values, [key]);
    }
  }
}
