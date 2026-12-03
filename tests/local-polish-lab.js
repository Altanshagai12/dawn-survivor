import { NORMAL_UPGRADES } from '../src/data/upgrades.js';
import { BOSSES } from '../src/data/enemies.js';

export function installLocalLab(game, ui, profile) {
  if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('Local only');
  // Laboratory runs never touch platform records or the user's run totals.
  const platform = { saveProfile: async () => true, submitScore: async () => ({ success: true }), friends: async () => [] };
  game.registry.set('platform', platform);
  game.registry.set('profile', structuredClone(profile));
  const bar = document.createElement('nav');
  bar.setAttribute('aria-label', 'Local test controls');
  bar.style.cssText = 'position:absolute;bottom:55px;right:10px;z-index:90;display:flex;gap:5px;padding:6px;border:1px solid #65e6ff50;border-radius:8px;background:#111522ee;font:11px system-ui;flex-wrap:wrap;max-width:90%';
  const label = document.createElement('span'); label.textContent = 'LOCAL TEST'; bar.append(label);
  const message = document.createElement('output');
  message.style.cssText = 'flex-basis:100%;color:#a9f3dc';
  const current = () => game.scene.getScene('game');
  const ready = () => current()?.player?.active && !current().ended;
  const button = (name, action) => {
    const node = document.createElement('button'); node.textContent = name;
    node.style.cssText = 'border:1px solid #657184;border-radius:5px;padding:5px 8px;background:#242936;color:#fff;font:inherit';
    node.onclick = async () => {
      if (!ready()) { message.textContent = 'Эхлээд тоглолтоо эхлүүлнэ үү.'; return; }
      try { await action(current()); } catch (error) { message.textContent = error.message; }
    }; bar.append(node);
  };
  button('8:00 + upgrades', (scene) => {
    scene.state.elapsed = 480;
    NORMAL_UPGRADES.forEach((upgrade) => scene.state.applyUpgrade(upgrade));
    scene.state.hp = scene.state.maxHp;
    scene.enemySystem.playerInvulnerableUntil = Infinity;
    scene.state.gainXp = () => {};
    scene.inputController.snapshot = () => ({ moveX: 0, moveY: 0, aimX: 1, aimY: 0, firing: true });
    scene.spawner.spawnedBosses.add('elder'); scene.spawner.spawnedBosses.add('shub');
    ui.preferences.diagnostics = true;
    message.textContent = 'TEST: бүх upgrade, auto fire, үхэхгүй. Бодит balance биш.';
  });
  button('Boss 2', (scene) => {
    scene.enemySystem.playerInvulnerableUntil = Infinity;
    if (!scene.activeBoss?.active) scene.spawner.spawnBoss(BOSSES.shub);
    message.textContent = 'TEST: босс 2500 HP, баатар үхэхгүй.';
  });
  button('Offline result', async (scene) => {
    platform.submitScore = async () => null;
    await scene.endRun(false);
    message.textContent = 'TEST: хадгалалт амжилтгүй. Дахин тоглох эсвэл сүлжээ сэргээх.';
  });
  const online = document.createElement('button'); online.textContent = 'Restore network';
  online.onclick = () => { platform.submitScore = async () => ({ success: true }); message.textContent = 'TEST: сүлжээ сэргэлээ. Рекордын Retry товчийг дар.'; };
  bar.append(online, message);
  document.getElementById('app').append(bar);
}
