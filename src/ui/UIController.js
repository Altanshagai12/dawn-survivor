import { selectedWeaponSkin } from '../data/weaponSkins.js?build=20261207s';
import { PlaySettings } from './PlaySettings.js?build=20261208c';
import { enemyName } from './i18n.js?build=20261207s';
import { ResultActions } from './ResultActions.js?build=20261208a';
import { WeaponLoadoutController } from './WeaponLoadoutController.js?build=20261207s';
import {
  damageSourceLabel, formatSurvivalTime, formatSurvivalRecord, savedOrDefault,
  survivalLeaderboardEntries,
} from './uiFormatters.js?build=20260910a';

export {
  damageSourceLabel, formatSurvivalTime, heroPassiveCopy, leaderboardDurationMs, movementCopy,
  savedOrDefault, survivalLeaderboardEntries,
} from './uiFormatters.js?build=20260910a';

export function setFreshActivation(element, activate) {
  element.onpointerdown = (event) => {
    if (event?.pointerType !== 'touch' && event?.button != null && event.button !== 0) return;
    event?.preventDefault?.();
    activate();
  };
  element.onclick = (event) => {
    if (event?.detail === 0) activate();
  };
}

export function upgradeIconHtml(card) {
  if (!Number.isInteger(card.iconFrame)) {
    return `<b class="choice-card__icon" aria-hidden="true">${card.icon || '✦'}</b>`;
  }
  const x = card.iconFrame % 10 / 9 * 100;
  const y = Math.floor(card.iconFrame / 10) / 9 * 100;
  return `<b class="choice-card__icon choice-card__icon--atlas" aria-hidden="true" style="background-position:${x}% ${y}%"></b>`;
}

export function upgradePathHtml(card, owned = new Set()) {
  if (!Number.isInteger(card.iconFrame) || !card.tree) return '';
  const nodeIds = card.treeNodes || [];
  if (!nodeIds.length) return '';
  const firstFrame = card.iconFrame - nodeIds.indexOf(card.id);
  const icons = nodeIds.map((nodeId, index) => {
    const frame = firstFrame + index;
    const x = frame % 10 / 9 * 100;
    const y = Math.floor(frame / 10) / 9 * 100;
    const status = nodeId === card.id ? ' current' : owned.has(nodeId) ? ' owned' : '';
    return `<i class="choice-card__path-icon${status}" style="background-position:${x}% ${y}%"></i>`;
  }).join('');
  return `<span class="choice-card__path" aria-hidden="true">${icons}</span>`;
}

export class UIController {
  constructor({ heroes, weapons, i18n, profile, platform, commerce }) {
    this.heroes = heroes;
    this.weapons = weapons;
    this.i18n = i18n;
    this.profile = profile;
    this.selectedHero = savedOrDefault(heroes, profile.selectedHero, 'shana');
    this.selectedWeapon = savedOrDefault(weapons, profile.selectedWeapon, 'revolver');
    this.onStart = null;
    this.onPause = null;
    this.onResume = null;
    this.onQuit = null;
    this.cacheElements();
    this.resultActions = new ResultActions(this);
    this.settings = new PlaySettings(this);
    this.loadout = new WeaponLoadoutController({ ui: this, platform, commerce });
    this.bindButtons();
    this.renderLoadout();
  }

  cacheElements() {
    const ids = [
      'boot','menu','hud','choice-modal','pause-modal','result-modal','touch-controls',
      'hero-list','weapon-list','start-button','pause-button',
      'resume-button','quit-button','again-button','menu-button','choice-list','choice-kicker',
      'choice-title','choice-detail','choice-detail-icon','choice-detail-tree','choice-detail-name',
      'choice-detail-description','choice-detail-path','choice-confirm','reroll-button','hearts','timer','boss-bar','boss-name','boss-fill',
      'xp-fill','level','ammo','result-kicker','result-title','result-score',
      'result-kills','result-level','result-cause','friends-board','damage-source','toast','moment-banner',
    ];
    this.el = Object.fromEntries(ids.map((id) => [id, document.getElementById(id)]));
  }

  bindButtons() {
    this.el['start-button'].addEventListener('click', () => this.onStart?.(this.selection()));
    setFreshActivation(this.el['pause-button'], () => this.onPause?.());
    this.el['resume-button'].addEventListener('click', () => this.onResume?.());
    this.el['quit-button'].addEventListener('click', () => this.onQuit?.());
    this.el['again-button'].addEventListener('click', () => this.onStart?.(this.selection()));
    this.el['menu-button'].addEventListener('click', () => this.showMenu());
  }

  selection() {
    return {
      heroId: this.selectedHero,
      weaponId: this.selectedWeapon,
      skinId: selectedWeaponSkin(this.profile, this.selectedWeapon)?.id || null,
    };
  }

  setRunStartPending(pending) {
    ['start-button', 'again-button'].forEach((id) => {
      this.el[id].disabled = pending;
      this.el[id].setAttribute('aria-busy', pending ? 'true' : 'false');
    });
  }

  renderLoadout() {
    this.loadout.render();
  }

  hideAll() {
    this.resultActions?.clear();
    this.resultToken = null;
    document.getElementById('performance-display')?.classList.add('hidden');
    this.loadout.shop?.close();
    ['boot','menu','hud','choice-modal','pause-modal','result-modal','touch-controls']
      .forEach((id) => this.el[id].classList.add('hidden'));
  }

  showMenu() {
    this.audio?.music.play('menu');
    this.hideAll();
    this.el.menu.classList.remove('hidden');
    this.renderLoadout();
  }

  showGame() {
    this.loadout.stopAudio();
    this.hideAll();
    this.el.hud.classList.remove('hidden');
    this.el['damage-source'].classList.add('hidden');
    if (matchMedia('(pointer: coarse)').matches) this.el['touch-controls'].classList.remove('hidden');
  }

  updateHud(state, remaining) {
    const hearts = [];
    for (let index = 0; index < state.maxHp; index += 1) hearts.push(index < state.hp ? '♥' : '♡');
    for (let index = 0; index < (state.soulHearts || 0); index += 1) hearts.push('♦');
    if (state.shieldReady) hearts.push('◈');
    this.el.hearts.textContent = hearts.join('');
    const seconds = Math.max(0, Math.ceil(remaining));
    this.el.timer.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    this.el['xp-fill'].style.width = `${Math.min(100, state.xp / state.xpNext * 100)}%`;
    this.el.level.textContent = `${this.i18n.lang === 'mn' ? 'ТҮВ' : 'LV'} ${state.level}`;
    this.el.ammo.textContent = `${state.ammo} / ${state.magazine}`;
  }

  showBoss(boss) {
    if (!boss) { this.el['boss-bar'].classList.add('hidden'); return; }
    this.el['boss-bar'].classList.remove('hidden');
    this.el['boss-name'].textContent = enemyName(boss.enemyDef || boss, this.i18n.lang).toUpperCase();
    this.el['boss-fill'].style.width = `${Math.max(0, boss.hp / boss.maxHp * 100)}%`;
  }

  choose(cards, { rewardType = 'level', canReroll = false, owned = new Set() } = {}) {
    const chest = rewardType === 'chest';
    const tome = rewardType === 'tome';
    const mn = this.i18n.lang === 'mn';
    this.el['choice-kicker'].textContent = tome ? (mn ? 'БОССЫН НОМ' : 'BOSS TOME')
      : chest ? (mn ? 'БОССЫН АВДАР' : 'BOSS CHEST') : (mn ? 'ТҮВШИН АХИЛАА' : 'LEVEL UP');
    this.el['choice-title'].textContent = tome ? (mn ? 'Хориотой номоо сонго' : 'Choose a forbidden Tome')
      : chest ? (mn ? 'Нэг сайжруулалт ав' : 'Claim one eligible upgrade') : this.i18n.t('chooseUpgrade');
    let selectedIndex = -1;
    const copyFor = (card) => ({
      name: this.i18n.lang === 'mn' && card.nameMn ? card.nameMn : card.name,
      desc: this.i18n.lang === 'mn' && card.descMn ? card.descMn : card.desc,
      tree: this.i18n.lang === 'mn' && card.treeLabelMn ? card.treeLabelMn : card.treeLabel,
    });
    const tabs = cards.map((card, index) => {
      const button = document.createElement('button');
      const { name, desc } = copyFor(card);
      button.type = 'button';
      button.className = 'choice-tab';
      button.innerHTML = `${upgradeIconHtml(card)}<span>${name}</span>`;
      button.setAttribute('aria-label', `${name}. ${desc}`);
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', 'false');
      button.setAttribute('aria-posinset', String(index + 1));
      button.setAttribute('aria-setsize', String(cards.length));
      return button;
    });
    const renderSelection = (index) => {
      selectedIndex = index;
      tabs.forEach((tab, tabIndex) => {
        const selected = tabIndex === index;
        tab.classList.toggle('selected', selected);
        tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      });
      const card = cards[index];
      const { name, desc, tree } = copyFor(card);
      this.el['choice-detail-icon'].innerHTML = upgradeIconHtml(card);
      this.el['choice-detail-tree'].textContent = tree || (tome ? (mn ? 'НОМ' : 'TOME')
        : chest ? (mn ? 'БОССЫН ШАГНАЛ' : 'BOSS REWARD') : (mn ? 'САЙЖРУУЛАЛТ' : 'UPGRADE'));
      this.el['choice-detail-name'].textContent = name;
      this.el['choice-detail-description'].textContent = desc;
      this.el['choice-detail-path'].innerHTML = upgradePathHtml(card, owned);
      this.el['choice-confirm'].disabled = false;
    };
    tabs.forEach((tab, index) => setFreshActivation(tab, () => renderSelection(index)));
    this.el['choice-list'].style?.setProperty('--choice-count', String(Math.max(1, Math.min(5, cards.length))));
    this.el['choice-list'].replaceChildren(...tabs);
    this.el['choice-detail-icon'].innerHTML = '';
    this.el['choice-detail-tree'].textContent = this.i18n.lang === 'mn' ? 'СОНГОЛТ' : 'SELECTION';
    this.el['choice-detail-name'].textContent = this.i18n.lang === 'mn'
      ? 'Сайжруулалтаа сонгоно уу' : 'Select an upgrade';
    this.el['choice-detail-description'].textContent = this.i18n.lang === 'mn'
      ? 'Дээрх сонголтуудаас нэгийг эхлээд дарна уу.' : 'Choose one of the upgrades above first.';
    this.el['choice-detail-path'].innerHTML = '';
    this.el['choice-modal'].classList.remove('hidden');
    this.el['reroll-button'].classList.toggle('hidden', !canReroll);
    this.el['choice-confirm'].textContent = rewardType === 'level'
      ? (mn ? 'СОНГОХ' : 'CHOOSE') : (mn ? 'АВАХ' : 'CLAIM');
    this.el['choice-confirm'].disabled = true;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (choice) => {
        if (settled) return;
        settled = true;
        this.el['choice-modal'].classList.add('hidden');
        resolve(choice);
      };
      setFreshActivation(this.el['choice-confirm'], () => {
        if (selectedIndex < 0) return;
        finish({ card: cards[selectedIndex], reroll: false });
      });
      setFreshActivation(this.el['reroll-button'], () => finish({ card: null, reroll: true }));
    });
  }

  showPause() { this.el['pause-modal'].classList.remove('hidden'); }
  hidePause() { this.el['pause-modal'].classList.add('hidden'); }

  showDamageSource(source) {
    const prefix = this.i18n.lang === 'mn' ? 'ОНОГДЛОО' : 'HIT';
    this.el['damage-source'].textContent = `${prefix} · ${damageSourceLabel(source, this.i18n.lang)}`;
    this.el['damage-source'].classList.remove('hidden');
    clearTimeout(this.damageSourceTimer);
    this.damageSourceTimer = setTimeout(() => this.el['damage-source'].classList.add('hidden'), 1100);
  }

  showResult(result, friends = []) {
    this.hideAll();
    this.el['result-modal'].classList.remove('hidden');
    const mn = this.i18n.lang === 'mn';
    this.el['result-kicker'].textContent = result.won ? (mn ? 'ҮҮР ЦАЙЛАА' : 'DAWN REACHED') : (mn ? 'ШӨНИЙН ТӨГСГӨЛ' : 'THE NIGHT CLAIMED YOU');
    this.el['result-title'].textContent = result.won ? (mn ? 'Чи амьд үлдлээ.' : 'You survived.') : (mn ? 'Дахин хүчээ сорьё.' : 'Rise again.');
    this.el['result-score'].textContent = formatSurvivalRecord(result.survivalMs, result.level, this.i18n.lang);
    this.el['result-kills'].textContent = result.kills.toLocaleString();
    this.el['result-level'].textContent = result.level;
    const causePrefix = this.i18n.lang === 'mn' ? 'ЯЛАГДСАН ШАЛТГААН' : 'DEFEATED BY';
    this.el['result-cause'].textContent = !result.won && result.damageSource
      ? `${causePrefix} · ${damageSourceLabel(result.damageSource, this.i18n.lang)}` : '';
    this.el['result-cause'].classList.toggle('hidden', !this.el['result-cause'].textContent);
    this.renderFriends(friends);
  }

  setResultSync(status, retry) {
    const mn = this.i18n.lang === 'mn';
    const copy = mn ? { saving: 'Рекордыг хадгалж байна…', saved: 'Рекорд хадгалагдлаа', retry: 'Рекорд хадгалагдсангүй' }
      : { saving: 'Saving record…', saved: 'Record saved', retry: 'Record not saved' };
    const label = document.getElementById('result-sync-status');
    if (label) label.textContent = copy[status] || '';
    const button = document.getElementById('result-sync-retry');
    if (button) {
      button.textContent = mn ? 'Дахин оролдох' : 'Retry';
      button.classList.toggle('hidden', status !== 'retry');
      button.onclick = retry;
    }
  }

  renderFriends(friends = []) {
    this.el['friends-board'].replaceChildren(...survivalLeaderboardEntries(friends).map(({ entry, durationMs }) => {
      const row = document.createElement('div');
      row.className = 'friend-row';
      const identity = document.createElement('span');
      identity.textContent = `${entry.rank || '—'} · ${entry.name || 'Hunter'}`;
      const record = document.createElement('span');
      record.className = 'friend-row__record';
      const score = document.createElement('strong');
      // The level comes from the run's own submitted metadata, which the
      // leaderboard returns for every game; Dawn has no platform-side extras.
      score.textContent = formatSurvivalRecord(durationMs, entry.metadata?.level, this.i18n.lang);
      record.append(score);
      row.append(identity, record);
      return row;
    }));
  }

  // A big centred line for a moment of the run ("BOSS DEFEATED").
  showBanner(message, duration = 1800) {
    const banner = this.el['moment-banner'];
    if (!banner) return;
    banner.textContent = message;
    banner.classList.remove('hidden', 'playing');
    void banner.offsetWidth;
    banner.classList.add('playing');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => banner.classList.add('hidden'), duration);
  }

  toast(message, duration = 1700) {
    this.el.toast.textContent = message;
    this.el.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.add('hidden'), duration);
  }
}
