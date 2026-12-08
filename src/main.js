import { AudioDirector } from './audio/AudioDirector.js?build=20261207s';
import { HEROES } from './data/heroes.js?build=20261207p';
import { ReviveCommerce } from './commerce/ReviveCommerce.js?build=20261207a';
import { SkinCommerce } from './commerce/SkinCommerce.js?build=20261207s';
import { normalizeWeaponSkinProfile } from './data/weaponSkins.js?build=20261207s';
import { WEAPONS } from './data/weapons.js?build=20261207s';
import { BootScene } from './game/BootScene.js?build=20261207s';
import { GameScene } from './game/GameScene.js?build=20261208a';
import { canvasSize, deviceDpr, installRenderResolution, renderResolution } from './game/renderResolution.js?build=20261207n';
import { installVisibleResume } from './game/runtimeLifecycle.js?build=20260825r';
import { singleFlight, startFreshRun } from './game/runLifecycle.js?build=20260901i';
import { defaultProfile, initPlatform } from './platform/usion.js?build=20261207a';
import { createI18n } from './ui/i18n.js?build=20261207s';
import { installInteractionGuards } from './ui/interactionGuards.js?build=20260826h';
import { UIController } from './ui/UIController.js?build=20261208a';
import { gameViewportSize, installAutoLandscape, requestLandscape } from './ui/orientation.js?build=20260826b';

async function boot() {
  installInteractionGuards();
  const syncOrientation = installAutoLandscape();
  const platform = await initPlatform();
  const stored = await platform.loadProfile();
  const profile = normalizeWeaponSkinProfile({ ...defaultProfile(), ...(stored || {}) });
  const commerce = new SkinCommerce({ platform, profile });
  const reviveCommerce = new ReviveCommerce({ platform });
  const i18n = createI18n(platform.config.language);
  const ui = new UIController({ heroes: HEROES, weapons: WEAPONS, i18n, profile, platform, commerce });
  // One audio engine for the whole page (music + every sound); see src/audio.
  const audio = new AudioDirector();
  ui.audio = audio;
  audio.setPreferences(ui.preferences);
  void audio.loadBank().then(() => { if (!ui.el.menu.classList.contains('hidden')) audio.music.play('menu'); });
  document.addEventListener('click', (event) => {
    if (event.target?.closest?.('button')) audio.cue('ui.tap');
  }, true);
  addEventListener('dawn:purchase-done', () => audio.cue('purchase.done'));
  // A store outage must not delay or freeze the free game.
  void commerce.refresh().then(() => ui.renderLoadout()).catch(() => {});

  const viewport = gameViewportSize();
  const renderProfile = {
    coarse: matchMedia('(pointer: coarse)').matches,
    width: viewport.width,
    cores: navigator.hardwareConcurrency || 8,
    memory: navigator.deviceMemory || 8,
  };
  // The canvas is drawn at the screen's real density (renderResolution.js).
  // On localhost, ?dpr=3 runs the phone path on a desktop screen.
  const localhost = ['localhost', '127.0.0.1'].includes(location.hostname);
  const forcedDpr = localhost ? Number(new URLSearchParams(location.search).get('dpr')) || 0 : 0;
  const dpr = () => forcedDpr || deviceDpr();
  const resolution = renderResolution(viewport, renderProfile, dpr());
  const canvas = canvasSize(viewport, resolution);
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#09080d',
    render: { antialias: true, pixelArt: false, roundPixels: true },
    scale: { mode: Phaser.Scale.NONE, width: canvas.width, height: canvas.height },
    physics: { default: 'arcade', arcade: { gravity: { x: 0, y: 0 }, debug: false } },
    scene: [BootScene, GameScene],
    // Phaser's own sound system stays off: src/audio owns the single AudioContext.
    audio: { noAudio: true },
    fps: { target: 60, min: 30, smoothStep: true, forceSetTimeOut: false },
  });
  installVisibleResume(game);
  game.registry.set('renderResolution', resolution);
  const renderControl = installRenderResolution(game, { viewport: gameViewportSize, profile: renderProfile, dpr });
  game.registry.set('renderControl', renderControl);
  const resizeGame = renderControl.apply;

  game.registry.set('platform', platform);
  game.registry.set('reviveCommerce', reviveCommerce);
  game.registry.set('profile', profile);
  game.registry.set('ui', ui);
  game.registry.set('i18n', i18n);
  game.registry.set('audio', audio);

  ui.onStart = singleFlight(async (selection) => {
    ui.setRunStartPending(true);
    try {
      await requestLandscape();
      syncOrientation();
      resizeGame();
      profile.selectedHero = selection.heroId;
      profile.selectedWeapon = selection.weaponId;
      ui.showGame();
      startFreshRun(game.scene, selection);
      void platform.saveProfile(profile).catch((error) => console.warn('Profile save pending', error));
    } finally {
      ui.setRunStartPending(false);
    }
  });
  platform.releaseBack();
  if (localhost && new URLSearchParams(location.search).has('lab')) {
    const { installLocalLab } = await import('../tests/local-polish-lab.js');
    installLocalLab(game, ui, profile);
  }
}

boot().catch((error) => {
  console.error(error);
  document.getElementById('boot').innerHTML = '<p>Unable to start Dawn Survivor.</p>';
});
