import { NORMAL_UPGRADES } from '../src/data/upgrades.js';
import { BOSSES } from '../src/data/enemies.js';
import { PREMIUM_SKINS } from '../src/data/skins.js';
import { WEAPONS } from '../src/data/weapons.js';
import { reviveFixture } from './helpers/revive-fixture.js';

export function installLocalLab(game, ui, profile) {
  if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('Local only');
  // Laboratory runs never touch platform records or the user's run totals.
  const platform = { saveProfile: async () => true, submitScore: async () => ({ success: true }), friends: async () => [] };
  const confirmDemo = (title, detail, videoBlob) => new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.style.cssText = 'width:min(480px,90%);max-height:calc(100% - 16px);overflow:auto;background:#171323;color:#fff;border:1px solid #65e6ff;border-radius:18px;padding:16px';
    const h = document.createElement('h2'); h.textContent = title;
    h.style.cssText = 'font-size:22px;line-height:1.15;margin:0 0 8px';
    const p = document.createElement('p'); p.textContent = detail;
    p.style.cssText = 'font-size:12px;line-height:1.4;margin:6px 0';
    const note = document.createElement('p'); note.textContent = 'LOCAL DEMO · Бодит төлбөр, нийтлэл үүсэхгүй.';
    note.style.cssText = 'color:#65e6ff;font-size:12px';
    const yes = document.createElement('button'); yes.textContent = 'DEMO батлах'; yes.className = 'primary';
    const no = document.createElement('button'); no.textContent = 'Цуцлах'; no.className = 'secondary';
    for (const action of [yes, no]) action.style.cssText = 'min-height:34px;padding:7px;font-size:12px;margin-top:6px';
    let videoUrl;
    const done = (ok) => { dialog.close(); dialog.remove(); if (videoUrl) URL.revokeObjectURL(videoUrl); resolve(ok); };
    yes.onclick = () => done(true); no.onclick = () => done(false);
    dialog.oncancel = (event) => { event.preventDefault(); done(false); };
    dialog.append(h, p);
    if (videoBlob) {
      const video = document.createElement('video');
      videoUrl = URL.createObjectURL(videoBlob); video.src = videoUrl;
      video.controls = true; video.playsInline = true; video.autoplay = true;
      video.style.cssText = 'width:100%;max-height:35vh;background:#000;border-radius:8px';
      video.setAttribute('aria-label', 'Last five seconds of gameplay');
      video.addEventListener('loadedmetadata', () => {
        note.textContent = `LOCAL DEMO · ${Number.isFinite(video.duration) ? video.duration.toFixed(2) + 's' : 'video'} · ${Math.round(videoBlob.size / 1024)} KB · ${videoBlob.type} · Бодит нийтлэл үүсэхгүй.`;
      });
      dialog.append(video);
    }
    dialog.append(note, yes, no); document.getElementById('app').append(dialog); dialog.showModal();
  });
  const demo = reviveFixture(async (amount) => {
    const approved = await confirmDemo('Хэтэвч · 500₮', `${amount}₮ → 1 амь. Одоогийн level, upgrade, хугацаагаа хадгалж үргэлжлүүлнэ.`);
    if (!approved) throw Object.assign(new Error('CANCELLED'), { code: 'CANCELLED' });
    return { success: true };
  });
  game.registry.set('reviveCommerce', demo.commerce);
  const videos = new Map();
  platform.videoShareMode = () => 'upload';
  platform.uploadFeedVideo = async (blob, options) => {
    videos.set(options.requestId, blob);
    while (videos.size > 3) videos.delete(videos.keys().next().value);
    options.onProgress?.({ loaded: blob.size, total: blob.size });
    return { receipt: options.requestId };
  };
  platform.shareToFeed = async (data) => {
    if (!await confirmDemo('Feed-д хуваалцах · DEMO', data.text, videos.get(data.videoReceipt))) throw Object.assign(new Error('CANCELLED'), { code: 'CANCELLED' });
    return { success: true };
  };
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
  button('Lose · demo 500₮', async (scene) => {
    scene.state.hp = 0;
    await scene.endRun(false);
    bar.style.display = 'none';
  });
  button('Replay demo · 7s', (scene) => {
    const runId = scene.runId;
    scene.weaponAudio.unlock();
    scene.enemySystem.playerInvulnerableUntil = Infinity;
    scene.state.gainXp = () => {};
    scene.inputController.snapshot = () => ({ moveX: .3, moveY: 0, aimX: 1, aimY: 0, firing: true });
    message.textContent = 'LOCAL DEMO · 7 секунд буудаад үр дүнгээ нээнэ.';
    setTimeout(() => {
      if (current().runId !== runId || current().ended) return;
      scene.state.hp = 0; void scene.endRun(false); bar.style.display = 'none';
    }, 7000);
  });
  // Try any gun and any premium skin without buying it: the run restarts as that
  // skin's hero. Laboratory only; nothing is bought, granted or saved.
  const refreshers = [];
  const picker = (label, options, selected, choose) => {
    const node = document.createElement('select');
    node.setAttribute('aria-label', label);
    node.style.cssText = 'border:1px solid #657184;border-radius:5px;padding:5px 6px;background:#242936;color:#fff;font:inherit';
    node.append(...options.map(([value, text]) => new Option(text, value)));
    // Always show what the run in play actually uses.
    const refresh = (selection = current()?.selection || {}) => { node.value = selected(selection) ?? ''; };
    refreshers.push(refresh);
    node.addEventListener('pointerdown', () => refresh());
    node.addEventListener('focus', () => refresh());
    node.onchange = () => {
      const scene = current();
      if (!ready()) { message.textContent = 'Эхлээд тоглолтоо эхлүүлнэ үү.'; refreshers.forEach((sync) => sync()); return; }
      const next = choose(node.value, scene.selection);
      game.scene.start('game', next);
      refreshers.forEach((sync) => sync(next));
      const skin = PREMIUM_SKINS[next.skinId];
      message.textContent = `TEST: ${WEAPONS[next.weaponId].nameMn}${skin ? ` · ${skin.nameMn} (худалдан авалтгүй)` : ''}`;
    };
    bar.append(node);
    return node;
  };
  picker('Буу', Object.values(WEAPONS).map((weapon) => [weapon.id, weapon.nameMn]),
    (selection) => selection.weaponId, (weaponId, selection) => ({ ...selection, weaponId }));
  picker('Skin', [['', 'Skin-гүй'], ...Object.values(PREMIUM_SKINS).map((skin) => [skin.id, skin.nameMn])],
    (selection) => selection.skinId, (skinId, selection) => ({ ...selection, skinId: skinId || null, heroId: PREMIUM_SKINS[skinId]?.heroId ?? selection.heroId }));
  // Shown only during a run: on the loadout menu it would cover the start button.
  const hidden = (id) => document.getElementById(id).classList.contains('hidden');
  const syncBar = () => {
    const show = hidden('menu') && hidden('result-modal');
    bar.style.display = show ? 'flex' : 'none';
    // A new run has its scene a moment after the menu closes.
    if (show) setTimeout(() => refreshers.forEach((sync) => sync()), 300);
  };
  const watch = new MutationObserver(syncBar);
  for (const id of ['menu', 'result-modal']) watch.observe(document.getElementById(id), { attributes: true, attributeFilter: ['class'] });
  const online = document.createElement('button'); online.textContent = 'Restore network';
  online.onclick = () => { platform.submitScore = async () => ({ success: true }); message.textContent = 'TEST: сүлжээ сэргэлээ. Рекордын Retry товчийг дар.'; };
  bar.append(online, message);
  document.getElementById('app').append(bar);
  syncBar();
}
