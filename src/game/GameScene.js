import { CHARACTER_ART, FX_ART, HERO_ATLASES, QUIP_BUBBLE, WEAPON_ART, WEAPONLESS_HERO_ATLASES, skinFxArt } from '../config/assets.js?build=20261207s';
import { createHeroAnimations, HeroAnimator, removeHeroAnimations } from './HeroAnimator.js?build=20261207s';
import { FRAME_WARMUP_S, FrameMonitor, frameBudget, visualBudget } from './PlayPreferences.js?build=20261208c';
import { CombatReadability } from './CombatReadability.js?build=20261208b';
import { ResultSync } from '../platform/ResultSync.js?build=20261203b';
import { accountRunResult, rebaseRunDeadlines } from './RunContinuation.js?build=20261203b';
import { ReplayRecorder } from '../platform/ReplayRecorder.js?build=20261207s';
import { ENEMIES, RUN_SECONDS } from '../data/enemies.js?build=20260828i';
import { HEROES } from '../data/heroes.js?build=20261207p';
import { PREMIUM_SKINS } from '../data/skins.js?build=20261207s';
import { TOMES, sampleUpgradeCards } from '../data/upgrades.js?build=20260826b';
import { WEAPONS } from '../data/weapons.js?build=20261207s';
import { createCameraFittedBackground } from './BackgroundSystem.js?build=20261207n';
import { CombatSystem } from './CombatSystem.js?build=20261207s';
import { preloadEnemyArt } from './CreatureArtLibrary.js?build=20261208b';
import { CreatureDirector } from './CreatureDirector.js?build=20261208b';
import { BossBarrierSystem, clampPlayerBodyToBounds } from './BossBarrierSystem.js?build=20261207s';
import { CharacterAbilitySystem } from './CharacterAbilitySystem.js?build=20261207p';
import { EnemySystem } from './EnemySystem.js?build=20261207s';
import { InputController } from './InputController.js?build=20261001a';
import { LootSystem } from './LootSystem.js?build=20261207s';
import { RunState } from './RunState.js?build=20260828f';
import { Spawner } from './Spawner.js?build=20261207s';
import { SummonSystem } from './SummonSystem.js?build=20260910a';
import { UpgradeEffectSystem } from './UpgradeEffectSystem.js?build=20260828e';
import { WorldObstacleSystem } from './WorldObstacleSystem.js?build=20261207s';
import { PremiumWeaponAudio } from './PremiumWeaponAudio.js?build=20261207s';
import { presentWeaponShot } from './WeaponPresentation.js?build=20261207s';
import { PremiumVfxDirector } from './PremiumVfxDirector.js?build=20261207s';
import { createWeaponFx } from './WeaponFx.js?build=20261207s';
import { HeroQuips } from './HeroQuips.js?build=20261207s';
import { GameSounds } from './GameSounds.js?build=20261207s';
import { bindBossDefeatedMoment } from './BossDefeatMoment.js?build=20261207t';
import { randomId } from '../platform/randomId.js?build=20261208a';
import { advancePhysics, followLerp, SMOOTH_ARCADE } from './smoothPhysics.js?build=20261208b';
import { gameDeviceProfile } from './deviceProfile.js?build=20261203b';
import { movementMultiplier } from './movement.js?build=20260825r';
import { updateMovementFeedback, updateShotFeedback, updateWeaponCharge } from './PlayerFeedback.js?build=20261207s';
import {
  applyOriginalPlayerHitbox, characterSizeScale, PLAYER_DISPLAY_HEIGHT,
} from './PlayerHitbox.js?build=20260902b';
import { createDirectionalAnimations, facingVector, playDirectional, removeDirectionalAnimations } from './animations.js?build=20260902a';
import { scoreForRun, survivalRecordMs } from './simulation.js?build=20260826j';
import {
  applyWeaponSkin, destroyWeaponSkin, dropHeldWeapon, setWeaponSkinVisibility, syncWeaponSkin,
} from './SkinPresentation.js?build=20261207s';
import {
  attachGroundShadow, createGameTextures, createPlayerLights, createReloadIndicator,
  syncGroundShadow, syncPlayerLights, syncReloadIndicator,
} from './VisualEffects.js?build=20260901d';

// World zoom on screen: the device profile's zoom in CSS pixels times the
// canvas density (renderResolution.js), so the view covers the same world everywhere.
function sceneCameraZoom(scene) {
  return scene.performance.cameraZoom * (scene.renderResolution || 1);
}

export class GameScene extends Phaser.Scene {
  constructor() { super({ key: 'game', physics: { arcade: SMOOTH_ARCADE } }); }

  init(selection) {
    this.selection = selection;
    this.ended = false;
    this.runId = randomId();
    this.revivesUsed = 0;
    this.runLedger = {};
    this.resumeFromDefeatAt = null;
    this.choiceQueue = [];
    this.choiceOpen = false;
    this.runScore = 0;
    this.hudAccumulator = 0;
    this.dustAccumulator = 0;
    this.facing = { x: 0, y: 1 };
    this.aimHoldUntil = 0;
    this.activeVfx = 0;
    this.activePremiumVfx = 0;
    this.flashPool = [];
    this.baseWeaponKey = null;
    this.heroArt = null;
    this.heroArtManifest = null;
    this.heroAnimator = null;
    this.endingToken = null;
    this.skinWeaponKey = null;
    this.weaponlessHeroAtlas = null;
    this.frameMonitor = new FrameMonitor();
    this.deferredVolleys = 0;
    this.autoReduced = false;
    this.autoReducedAt = 0;
    this.diagnosticsAt = 0;
    this.quips = null;
    this.sounds = null;
    this.hitStopUntil = 0;
    this.hitStopStartedAt = 0;
  }

  preload() {
    preloadEnemyArt(this);
    if (!this.textures.exists(FX_ART.base.key)) this.load.atlas(FX_ART.base.key, FX_ART.base.atlas, FX_ART.base.json);
    if (!this.cache.json.exists(FX_ART.base.manifestKey)) this.load.json(FX_ART.base.manifestKey, FX_ART.base.manifest);
    if (!this.textures.exists(QUIP_BUBBLE.key)) this.load.atlas(QUIP_BUBBLE.key, QUIP_BUBBLE.atlas, QUIP_BUBBLE.json);
    // Heroes redrawn with the pose-guided art: only the selected one is loaded, and
    // it always holds a separately drawn gun (the plain one unless a skin is worn).
    const art = Object.hasOwn(CHARACTER_ART, this.selection?.heroId) ? CHARACTER_ART[this.selection.heroId] : null;
    if (art) {
      if (!this.textures.exists(art.key)) this.load.atlas(art.key, art.atlas, art.json);
      if (!this.cache.json.exists(art.manifestKey)) this.load.json(art.manifestKey, art.manifest);
    }
    const skin = PREMIUM_SKINS[this.selection?.skinId];
    if (!skin?.id) {
      if (!art || !WEAPON_ART[this.selection?.weaponId]) return;
      this.baseWeaponKey = `base-weapon-${this.selection.weaponId}`;
      if (!this.textures.exists(this.baseWeaponKey)) this.load.image(this.baseWeaponKey, WEAPON_ART[this.selection.weaponId]);
      return;
    }
    this.skinWeaponKey = `skin-weapon-${skin.id}-${this.selection.weaponId}`;
    if (!this.textures.exists(skin.vfxKey)) {
      this.load.spritesheet(skin.vfxKey, skin.vfxAtlas, { frameWidth: 256, frameHeight: 256 });
    }
    const skinFx = skinFxArt(skin.id);
    if (!this.textures.exists(skinFx.key)) this.load.atlas(skinFx.key, skinFx.atlas, skinFx.json);
    if (!this.cache.json.exists(skinFx.manifestKey)) this.load.json(skinFx.manifestKey, skinFx.manifest);
    const atlas = WEAPONLESS_HERO_ATLASES[this.selection.heroId];
    if (!art && !this.textures.exists(atlas.key)) {
      this.load.spritesheet(atlas.key, atlas.file, { frameWidth: atlas.frameWidth, frameHeight: atlas.frameHeight });
    }
    if (!this.textures.exists(this.skinWeaponKey)) {
      this.load.image(this.skinWeaponKey, skin.weaponArt[this.selection.weaponId]);
    }
  }

  create() {
    this.ui = this.game.registry.get('ui');
    this.platform = this.game.registry.get('platform');
    this.profile = this.game.registry.get('profile');
    this.enemyDefinitions = ENEMIES;
    const selectedSkin = PREMIUM_SKINS[this.selection.skinId];
    const skin = selectedSkin?.id ? selectedSkin : null;
    this.state = new RunState(HEROES[this.selection.heroId], WEAPONS[this.selection.weaponId], skin);
    // The canvas is renderResolution times its CSS box; cameras zoom by the same factor.
    this.renderResolution = Number(this.game.registry.get('renderResolution')) || 1;
    this.performance = gameDeviceProfile({
      coarse: matchMedia('(pointer: coarse)').matches,
      width: this.scale.width / this.renderResolution,
      cores: navigator.hardwareConcurrency || 8,
      memory: navigator.deviceMemory || 8,
    });
    this.createWorld();
    this.basePerformance = { ...this.performance };
    this.readability = new CombatReadability(this);
    createGameTextures(this);
    this.createGroups();
    this.createPlayer();
    this.premiumVfx = new PremiumVfxDirector(this, this.state.skin);
    this.weaponFx = createWeaponFx(this, FX_ART.base);
    this.skinFx = this.state.skin ? createWeaponFx(this, skinFxArt(this.state.skin.id), this.state.skin.id, {
      budget: { counter: 'activePremiumVfx', cap: 'premiumVfxCap' }, othersLive: () => this.premiumVfx.liveCount(),
    }) : null;
    this.premiumVfx.useAnimated(this.skinFx);
    // The page's one sound engine (main.js); weapon sounds ride its weapon bus.
    this.audio = this.game.registry.get('audio') || null;
    this.weaponAudio = new PremiumWeaponAudio({ voiceCap: this.performance.audioVoiceCap, director: this.audio });
    this.sounds = new GameSounds(this, this.audio);
    this.sounds.startRun({ weaponId: this.state.weapon.id, skinId: this.state.skin?.id });
    this.weaponAudio.preloadSkin?.(this.state.skin);
    this.replayRecorder = new ReplayRecorder(this);
    this.inputController = new InputController(this);
    this.barrier = new BossBarrierSystem(this);
    this.creatures = new CreatureDirector(this);
    this.spawner = new Spawner(this);
    this.combat = new CombatSystem(this);
    this.loot = new LootSystem(this);
    this.enemySystem = new EnemySystem(this);
    this.obstacles = new WorldObstacleSystem(this);
    this.characterAbility = new CharacterAbilitySystem(this);
    this.summons = new SummonSystem(this);
    this.upgradeEffects = new UpgradeEffectSystem(this);
    this.quips = new HeroQuips(this, { heroId: this.state.hero.id, lang: this.ui.i18n?.lang });
    bindBossDefeatedMoment(this);
    this.bindUi();
    this.ui.onPreferencesChange = () => this.applyPreferences();
    this.applyPreferences();
    this.ui.showGame();
    this.abilityButton = document.getElementById('ability-button');
    this.abilityButton?.classList.toggle('hidden', this.state.hero.id !== 'hina');
    this.syncAbilityCooldown();
    this.onRenderResolution = (_parent, value) => this.setRenderResolution(value);
    this.game.registry.events?.on('changedata-renderResolution', this.onRenderResolution);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.cleanup());
  }

  setRenderResolution(value) {
    const resolution = Number(value) || 1;
    if (resolution === this.renderResolution) return;
    this.renderResolution = resolution;
    this.cameras.main.setZoom(sceneCameraZoom(this));
    this.backgroundFit?.setZoom(sceneCameraZoom(this));
  }

  createWorld() {
    this.physics.world.setBounds(-100000, -100000, 200000, 200000);
    const background = createCameraFittedBackground(this, 'ashen-map', sceneCameraZoom(this));
    this.backgroundFit = background;
    this.background = background.sprite;
    this.onResize = (size) => {
      background.resize(size);
      this.keepCameraCentre();
    };
    this.scale.on('resize', this.onResize);
    // The ground follows the camera after the camera has moved this frame, not before.
    this.cameras.main.on(Phaser.Cameras.Scene2D.Events.FOLLOW_UPDATE, this.syncGround, this);
  }

  // Phaser resizes the camera (the canvas dropping to 2x, a browser bar) without
  // moving its scroll, so the view jumped off the hero and slid back: keep the centre.
  keepCameraCentre() {
    const camera = this.cameras.main;
    camera.setScroll(camera.midPoint.x - camera.width / 2, camera.midPoint.y - camera.height / 2);
  }

  syncGround(camera) {
    this.background.tilePositionX = camera.scrollX;
    this.background.tilePositionY = camera.scrollY;
  }

  createGroups() {
    this.enemies = this.physics.add.group({ maxSize: this.performance.enemyGroup });
    this.bullets = this.physics.add.group({ maxSize: this.performance.bulletCap });
    this.enemyBullets = this.physics.add.group({ maxSize: this.performance.enemyBulletCap });
    this.gems = this.physics.add.group({ maxSize: this.performance.gemCap });
    this.chests = this.physics.add.group({ maxSize: 4 });
  }

  createPlayer() {
    const art = Object.hasOwn(CHARACTER_ART, this.state.hero.id) ? CHARACTER_ART[this.state.hero.id] : null;
    const manifest = art && this.cache.json.get(art.manifestKey);
    this.heroArt = manifest ? art : null;
    this.heroArtManifest = manifest || null;
    this.weaponlessHeroAtlas = !manifest && this.state.skin ? WEAPONLESS_HERO_ATLASES[this.state.hero.id] : null;
    this.playerAtlas = manifest ? { key: art.key, frameWidth: manifest.frameWidth, frameHeight: manifest.frameHeight }
      : this.weaponlessHeroAtlas || HERO_ATLASES[this.state.hero.id];
    const atlas = this.playerAtlas;
    if (this.weaponlessHeroAtlas) createDirectionalAnimations(this, atlas, 11);
    if (manifest) createHeroAnimations(this, art, manifest);
    this.player = this.physics.add.sprite(0, 0, atlas.key, manifest ? 'idle-S-0' : 24).setDepth(25);
    if (manifest) this.heroAnimator = new HeroAnimator(this.player, art, manifest, this.state.hero.speed);
    const scale = PLAYER_DISPLAY_HEIGHT / atlas.frameHeight;
    this.playerBaseScale = scale;
    applyOriginalPlayerHitbox(this.player, atlas, scale, characterSizeScale(this.state.mods));
    this.player.body.setMaxVelocity(500, 500);
    attachGroundShadow(this, this.player, {
      // Redrawn heroes have wide frames (room for the fallen body): size by height.
      width: (manifest ? this.player.displayHeight : this.player.displayWidth) * .48,
      height: 11,
      offsetY: this.player.displayHeight * .34,
      depth: 24,
      alpha: .44,
    });
    this.weaponSkin = applyWeaponSkin(this);
    this.cameras.main.startFollow(this.player, true, .11, .11);
    this.cameras.main.setZoom(sceneCameraZoom(this));
    this.playerLights = createPlayerLights(this, this.player, this.performance.lightScale);
    this.reloadIndicator = createReloadIndicator(this, this.player);
  }

  bindUi() {
    this.ui.onPause = () => this.pauseRun();
    this.ui.onResume = () => this.resumeRun();
    this.ui.onQuit = () => { this.resumeRun(); this.endRun(false); };
  }

  update(time, deltaMs) {
    advancePhysics(this.physics.world, time, deltaMs);
    if (this.resumeFromDefeatAt != null) {
      rebaseRunDeadlines(this, Math.max(0, this.time.now - this.resumeFromDefeatAt));
      this.resumeFromDefeatAt = null;
      this.enemySystem.playerInvulnerableStartedAt = this.time.now;
      this.enemySystem.playerInvulnerableUntil = this.time.now + 3000;
    }
    if (this.ended || this.choiceOpen) return;
    // A hit-stop holds the whole world; the run clock and every deadline wait with it.
    if (this.hitStopUntil) {
      if (this.time.now < this.hitStopUntil) return;
      this.endHitStop();
    }
    if (this.state.elapsed >= FRAME_WARMUP_S) {
      this.frameMonitor.add(deltaMs, this.bullets.countActive(true), this.enemies.countActive(true));
    }
    this.readability.update(this.time.now);
    if (this.time.now >= this.diagnosticsAt) {
      this.diagnosticsAt = this.time.now + 1000;
      const stats = this.frameMonitor.snapshot();
      if (this.frameMonitor.samples.length >= 120) {
        const budget = frameBudget({ reduced: this.autoReduced, reducedAt: this.autoReducedAt }, stats.p95, this.time.now);
        this.autoReduced = budget.reduced;
        this.autoReducedAt = budget.reducedAt;
        if (budget.dropResolution && this.renderResolution > 2) this.game.registry.get('renderControl')?.cap(2);
      }
      this.applyPreferences();
      const display = document.getElementById('performance-display');
      if (display) {
        display.classList.toggle('hidden', !this.ui.preferences?.diagnostics);
        display.textContent = `${stats.fps} FPS · p95 ${stats.p95} ms\n${this.bullets.countActive(true)} / 420 bullets · ${this.enemies.countActive(true)} enemies\n${this.deferredVolleys} deferred · FX ${this.reducedEffects ? 'LOW' : 'FULL'}`;
      }
    }
    const deltaSeconds = Math.min(deltaMs, 50) / 1000;
    this.state.tick(deltaSeconds);
    if (this.state.elapsed >= RUN_SECONDS) { this.endRun(true); return; }
    const input = this.inputController.snapshot(this.player);
    this.lastInput = input;
    if (input.firing) this.aimHoldUntil = this.time.now + 850;
    const dashing = this.characterAbility.update(input);
    this.syncAbilityCooldown();
    const firingPenalty = movementMultiplier(input.firing, (this.state.mods.walkSpeedMul || 0) >= 1);
    if (!dashing) this.player.setVelocity(
      input.moveX * this.state.moveSpeed * firingPenalty,
      input.moveY * this.state.moveSpeed * firingPenalty,
    );
    const facing = facingVector(input, this.facing, this.time.now < this.aimHoldUntil || this.state.reloading);
    this.facing = facing;
    if (this.heroAnimator) {
      const velocity = this.player.body.velocity;
      this.heroAnimator.update(facing, { x: input.moveX, y: input.moveY }, Math.hypot(velocity.x, velocity.y), input.firing);
    } else {
      playDirectional(this.player, this.playerAtlas.key, facing.x, facing.y,
        Math.hypot(input.moveX, input.moveY) > .08, { mirrorLeft: true });
    }
    updateShotFeedback(this, deltaSeconds);
    syncGroundShadow(this.player);
    syncWeaponSkin(this.weaponSkin, this.player, deltaSeconds, this.heroAnimator?.glanceAngle);
    syncPlayerLights(this.playerLights, this.player);
    syncReloadIndicator(this.reloadIndicator, this.player, this.state, deltaSeconds);
    updateWeaponCharge(this.state, deltaSeconds, input);
    this.sounds?.update(this.state);
    updateMovementFeedback(this, deltaSeconds, input);
    this.premiumVfx?.update(deltaSeconds);
    this.combat.update(deltaMs, input);
    this.spawner.update(deltaSeconds);
    this.creatures.update(this.state.elapsed, this.time.now);
    this.enemySystem.update(deltaSeconds);
    if (this.ended) return;
    this.loot.update();
    this.obstacles.update();
    this.barrier.update();
    if (this.ended) return;
    this.summons.update(deltaSeconds);
    this.upgradeEffects.update(deltaSeconds, input);
    const lerp = followLerp(deltaMs);
    this.cameras.main.setLerp(lerp, lerp);
    this.hudAccumulator += deltaSeconds;
    if (this.hudAccumulator >= .08) {
      this.hudAccumulator = 0;
      this.ui.updateHud(this.state, RUN_SECONDS - this.state.elapsed);
      this.ui.showBoss(this.activeBoss?.active ? this.activeBoss : null);
    }
  }

  // Freezes the world for a beat (a boss falls). Animations and tweens keep
  // playing; the run clock does not count it and every cooldown is pushed back.
  hitStop(ms) {
    if (this.ended || this.choiceOpen || this.hitStopUntil) return false;
    this.hitStopStartedAt = this.time.now;
    this.hitStopUntil = this.time.now + ms;
    this.physics.pause();
    return true;
  }

  endHitStop() {
    if (!this.hitStopUntil) return;
    rebaseRunDeadlines(this, Math.max(0, this.time.now - this.hitStopStartedAt));
    this.hitStopUntil = 0;
    if (!this.choiceOpen && !this.ended) this.physics.resume();
  }

  nearestEnemy(x, y, range, excluded = null) {
    let best = null;
    let bestDistance = range;
    this.enemies.getChildren().forEach((enemy) => {
      if (!enemy?.active || enemy === excluded) return;
      const distance = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
      if (distance < bestDistance) { best = enemy; bestDistance = distance; }
    });
    return best;
  }

  applyPreferences() {
    const preferences = this.ui.preferences || {};
    this.reducedEffects = preferences.effects === 'reduced' || (preferences.effects !== 'full' && this.autoReduced);
    this.performance = visualBudget(this.basePerformance, this.reducedEffects);
    if (this.premiumVfx) this.premiumVfx.cap = this.performance.premiumVfxCap;
    this.weaponAudio?.setEnabled(preferences.sound !== false);
  }

  syncAbilityCooldown() {
    if (!this.abilityButton || this.state.hero.id !== 'hina') return;
    const cooldown = this.characterAbility.getDashCooldownState();
    this.abilityButton.disabled = !cooldown.ready;
    this.abilityButton.classList.toggle('cooling-down', !cooldown.ready);
    this.abilityButton.style.setProperty('--ability-charge', `${cooldown.progress * 100}%`);
    this.abilityButton.textContent = cooldown.ready
      ? (this.ui.i18n?.lang === 'mn' ? 'ХАРАЙХ' : 'DASH')
      : `${(cooldown.remainingMs / 1000).toFixed(1)}s`;
  }

  onShot(angle, { shotAngles } = {}) {
    this.facing = { x: Math.cos(angle), y: Math.sin(angle) };
    this.aimHoldUntil = this.time.now + 850;
    presentWeaponShot(this, angle, shotAngles);
  }

  // Pooled: a finished flash is hidden and reused, never made and destroyed per hit.
  flashEffect(x, y, row, scale = .7) {
    if (this.activeVfx >= this.performance.vfxCap) return null;
    let effect = this.flashPool.find((item) => !item.active);
    if (!effect) {
      effect = this.add.sprite(x, y, 'combat-vfx', row * 6).setBlendMode(Phaser.BlendModes.ADD);
      effect.on(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
        effect.setActive(false).setVisible(false);
        this.activeVfx = Math.max(0, this.activeVfx - 1);
      });
      this.flashPool.push(effect);
    }
    this.activeVfx += 1;
    effect.setActive(true).setVisible(true).setPosition(x, y).setDepth(40).setScale(scale);
    effect.play(`combat-vfx-${row}`);
    return effect;
  }

  queueLevelUps(count) {
    for (let index = 0; index < count; index += 1) this.choiceQueue.push({ type: 'level' });
    this.processChoiceQueue();
  }

  openBossReward(type) {
    this.choiceQueue.unshift({ type });
    this.processChoiceQueue();
  }

  async processChoiceQueue() {
    if (this.choiceOpen || this.ended || !this.choiceQueue.length) return;
    this.choiceOpen = true;
    this.inputController.reset();
    this.physics.pause();
    this.time.paused = true;
    const item = this.choiceQueue.shift();
    this.sounds?.choiceOpened(item.type);
    let cards = item.type === 'tome'
      ? TOMES.filter((tome) => !this.state.owned.has(tome.id))
      : sampleUpgradeCards(this.state, item.type === 'chest' ? 1 : undefined);
    let rerolls = item.type === 'level' && this.state.hero.passive === 'reroll' ? 1 : 0;
    while (cards.length) {
      const choice = await this.ui.choose(cards, {
        rewardType: item.type, canReroll: rerolls > 0, owned: this.state.owned,
      });
      if (choice.reroll) {
        rerolls -= 1;
        cards = sampleUpgradeCards(this.state);
        continue;
      }
      this.state.applyUpgrade(choice.card);
      this.sounds?.cue('upgrade.pick');
      this.applyPlayerSize();
      this.upgradeEffects.showAcquired(choice.card);
      this.ui.toast(this.ui.i18n?.lang === 'mn' && choice.card.nameMn ? choice.card.nameMn : choice.card.name);
      break;
    }
    this.repelEnemies();
    this.choiceOpen = false;
    this.time.paused = false;
    this.physics.resume();
    if (this.choiceQueue.length) queueMicrotask(() => this.processChoiceQueue());
  }

  repelEnemies() {
    this.enemies.getChildren().forEach((enemy) => {
      if (!enemy?.active) return;
      const angle = Phaser.Math.Angle.Between(this.player.x, this.player.y, enemy.x, enemy.y);
      enemy.x += Math.cos(angle) * 34;
      enemy.y += Math.sin(angle) * 34;
    });
  }

  applyPlayerSize() {
    applyOriginalPlayerHitbox(
      this.player, this.playerAtlas, this.playerBaseScale, characterSizeScale(this.state.mods),
    );
  }

  pauseRun() {
    if (this.ended || this.choiceOpen) return;
    this.scene.pause();
    this.ui.showPause();
  }

  resumeRun() {
    this.ui.hidePause();
    if (this.scene.isPaused()) this.scene.resume();
  }

  // The hero falls (or strikes the victory pose) before the result appears. The
  // world is already frozen; only animations run. False if the scene went away.
  async playEnding(won) {
    if (!this.heroAnimator) return true;
    const token = this.endingToken = {};
    // The killing blow starts the hit blink; the fall is shown solid.
    this.player.setAlpha(1);
    setWeaponSkinVisibility(this.weaponSkin, 1);
    // The gun follows the hand until the fall lets go of it (a frame with no hand),
    // then drops to the ground once.
    let dropped = false;
    const followHand = () => {
      if (dropped) return;
      if (!won && this.heroArtManifest?.hands?.[this.player.frame?.name] === null) {
        dropped = dropHeldWeapon(this.weaponSkin, this.player, this.heroArtManifest);
        if (dropped) return;
      }
      syncWeaponSkin(this.weaponSkin, this.player);
    };
    this.events.on('update', followHand);
    await new Promise((resolve) => {
      this.heroAnimator.finish(won, resolve);
      this.time.delayedCall(this.heroAnimator.endingMs(won) + 250, resolve);
    });
    this.events.off('update', followHand);
    if (this.endingToken !== token) return false;
    this.endingToken = null;
    return true;
  }

  async endRun(won) {
    if (this.ended) return;
    this.ended = true;
    this.hitStopUntil = 0;
    if (won) this.quips?.say('dawn');
    this.sounds?.endRun(won);
    const replay = this.replayRecorder?.freeze(this.state.elapsed * 1000);
    this.inputController.reset();
    this.physics.pause();
    if (this.heroAnimator && !(await this.playEnding(won))) return;
    this.scene?.pause();
    this.enemyBullets.clear(true, true);
    const score = scoreForRun({ kills: this.state.kills, bosses: this.state.bosses, level: this.state.level, elapsed: this.state.elapsed, won }) + this.runScore;
    const survivalMs = survivalRecordMs(this.state.elapsed);
    const result = {
      won,
      score,
      survivalMs,
      kills: this.state.kills,
      bosses: this.state.bosses,
      level: this.state.level,
      elapsed: this.state.elapsed,
      damageSource: won ? null : this.enemySystem.lastDamageSource,
    };
    accountRunResult(this.profile, result, this.runLedger ||= {});
    this.profile.best = Math.max(this.profile.best || 0, score);
    this.profile.bestSurvivalMs = Math.max(this.profile.bestSurvivalMs || 0, survivalMs);
    if (survivalMs === 600_000) {
      this.profile.bestCompletionLevel = Math.max(this.profile.bestCompletionLevel || 0, result.level);
    }
    // Show the finished run before waiting for the network. Scope callbacks to
    // this result so an old response cannot reopen it during the next run.
    this.ui.showResult(result, []);
    this.ui.resultActions?.show({
      result, replay, platform: this.platform, commerce: this.game.registry.get('reviveCommerce'),
      runId: this.runId, canRevive: !won && this.state.hp <= 0 && this.revivesUsed === 0,
      onRevive: () => this.reviveRun(),
    });
    const token = {};
    const ui = this.ui;
    const platform = this.platform;
    const profile = this.profile;
    ui.resultToken = token;
    const sync = new ResultSync({
      profile: () => platform.saveProfile(structuredClone(profile)),
      score: () => platform.submitScore(survivalMs, {
        metric: 'survival_ms', duration_ms: survivalMs, survivalMs,
        won, kills: result.kills, level: result.level, continuations: this.revivesUsed,
      }),
    }, (status) => {
      if (ui.resultToken !== token) return;
      ui.setResultSync?.(status, () => { void sync.start(); });
      if (status === 'saved') Promise.resolve().then(() => platform.friends()).then((friends) => {
        if (ui.resultToken === token) ui.renderFriends?.(friends);
      }).catch(() => {});
    });
    void sync.start();
    const performance = document.getElementById('result-performance');
    if (performance) {
      const stats = this.frameMonitor.snapshot();
      performance.classList.toggle('hidden', !ui.preferences?.diagnostics);
      performance.textContent = `p95 ${stats.p95} ms · ${stats.slowPercent}% > 34 ms · peak ${stats.peakEnemies} enemies / ${stats.peakBullets} bullets`;
    }
  }

  reviveRun() {
    if (!this.ended || this.state.hp > 0 || this.revivesUsed !== 0) return false;
    this.revivesUsed = 1;
    this.replayRecorder?.reset();
    this.state.hp = 1;
    this.state.isInvincible = true;
    this.enemySystem.playerInvulnerableUntil = Infinity;
    this.resumeFromDefeatAt = this.time.now;
    this.inputController.reset();
    this.player.setVelocity(0, 0).setAlpha(1).clearTint();
    this.heroAnimator?.reset();
    if (this.weaponSkin?.weapon) this.tweens.killTweensOf(this.weaponSkin.weapon);
    if (this.barrier.active) {
      const position = clampPlayerBodyToBounds(this.player, this.barrier.bounds());
      this.player.body.reset(position.x, position.y);
      this.barrier.contactLatched = false;
      this.barrier.bounceUntil = 0;
      this.barrier.bounceVector = null;
    }
    this.repelEnemies();
    this.enemyBullets.clear(true, true);
    this.ended = false;
    this.ui.showGame();
    this.ui.updateHud(this.state, RUN_SECONDS - this.state.elapsed);
    this.time.paused = false;
    this.physics.resume();
    this.scene.resume();
    this.ui.toast(this.ui.i18n.lang === 'mn' ? '3 секунд хамгаалалт' : 'Protected for 3 seconds');
    this.quips?.say('revive');
    this.sounds?.revived();
    return true;
  }

  cleanup() {
    this.replayRecorder?.destroy();
    this.ui.onPreferencesChange = null;
    this.scale.off('resize', this.onResize);
    this.cameras?.main?.off(Phaser.Cameras.Scene2D.Events.FOLLOW_UPDATE, this.syncGround, this);
    this.game?.registry?.events?.off('changedata-renderResolution', this.onRenderResolution);
    this.inputController?.destroy();
    this.characterAbility?.destroy();
    this.summons?.destroy();
    this.weaponAudio?.destroy();
    this.premiumVfx?.destroy();
    this.weaponFx?.destroy();
    this.weaponFx = null;
    if (this.skinFx) {
      this.skinFx.destroy({ removeAnimations: true });
      this.textures.remove(this.skinFx.key);
      this.skinFx = null;
    }
    this.creatures?.destroy();
    this.creatures = null;
    destroyWeaponSkin(this.weaponSkin);
    if (this.state?.skin) {
      this.textures.remove(this.state.skin.vfxKey);
      if (this.skinWeaponKey) this.textures.remove(this.skinWeaponKey);
    }
    if (this.weaponlessHeroAtlas) {
      removeDirectionalAnimations(this, this.weaponlessHeroAtlas);
      this.textures.remove(this.weaponlessHeroAtlas.key);
      this.weaponlessHeroAtlas = null;
    }
    this.endingToken = null;
    this.quips?.destroy();
    this.quips = null;
    this.sounds = null;
    this.hitStopUntil = 0;
    this.heroAnimator?.destroy();
    this.heroAnimator = null;
    if (this.heroArt) {
      // Release animations before the atlas, so the next run builds fresh frames.
      removeHeroAnimations(this, this.heroArt, this.heroArtManifest);
      this.textures.remove(this.heroArt.key);
      this.heroArt = null;
    }
    if (this.baseWeaponKey) this.textures.remove(this.baseWeaponKey);
    this.time.paused = false;
    this.ui.hidePause();
  }
}
