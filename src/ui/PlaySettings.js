import { loadPreferences, savePreferences } from '../game/PlayPreferences.js?build=20261207s';

export class PlaySettings {
  constructor(ui) {
    this.ui = ui;
    ui.preferences = loadPreferences();
    const mn = ui.i18n.lang === 'mn';
    const copy = (en, local) => mn ? local : en;
    this.panel = document.createElement('section');
    this.panel.className = 'modal play-settings hidden';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');
    this.panel.setAttribute('aria-labelledby', 'play-settings-title');
    this.panel.innerHTML = `<div class="modal__panel settings-panel">
      <p class="eyebrow">DAWN SURVIVOR</p>
      <h2 id="play-settings-title">${copy('Play your way', 'Тоглох тохиргоо')}</h2>
      <label class="setting-row">${copy('Effects', 'Эффект')}<select name="effects">
        <option value="auto">${copy('Automatic', 'Автомат')}</option>
        <option value="full">${copy('Full', 'Бүрэн')}</option>
        <option value="reduced">${copy('Reduced', 'Багасгасан')}</option></select></label>
      ${[['shake', 'Screen shake', 'Дэлгэц доргилт'], ['damageNumbers', 'Damage numbers', 'Онолтын тоо'],
        ['sound', 'Sound', 'Дуу'], ['music', 'Music', 'Хөгжим'], ['diagnostics', 'Performance display', 'Гүйцэтгэл харуулах']]
        .map(([name, en, local]) => `<label class="setting-row">${copy(en, local)}<input type="checkbox" name="${name}"></label>`).join('')}
      <p class="settings-note">${copy('Visual settings keep damage and hitboxes unchanged.', 'Дүрслэлийн тохиргоо гэмтэл, онолтын хүрээг өөрчлөхгүй.')}</p>
      <button type="button" class="primary settings-close">${copy('DONE', 'БОЛСОН')}</button></div>`;
    document.getElementById('app').append(this.panel);
    this.panel.querySelectorAll('input, select').forEach((input) => {
      if (input.type === 'checkbox') input.checked = ui.preferences[input.name];
      else input.value = ui.preferences[input.name];
      input.addEventListener('change', () => {
        ui.preferences[input.name] = input.type === 'checkbox' ? input.checked : input.value;
        savePreferences(ui.preferences);
        ui.audio?.setPreferences?.(ui.preferences);
        ui.onPreferencesChange?.();
      });
    });
    this.panel.querySelector('.settings-close').addEventListener('click', () => this.close());
    this.panel.addEventListener('click', (event) => { if (event.target === this.panel) this.close(); });
    this.panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.close(); }
      if (event.key === 'Tab') {
        const controls = [...this.panel.querySelectorAll('input, select, button')];
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    ['menu-settings', 'pause-settings'].forEach((id) => {
      const button = document.getElementById(id);
      if (!button) return;
      button.textContent = copy('Settings', 'Тохиргоо');
      button.addEventListener('click', () => this.open(button));
    });
  }
  open(trigger) {
    this.trigger = trigger;
    this.background = [...this.panel.parentElement.children].filter((node) => node !== this.panel).map((node) => [node, node.inert]);
    this.background.forEach(([node]) => { node.inert = true; });
    this.panel.classList.remove('hidden');
    this.panel.querySelector('select').focus();
  }
  close() {
    this.panel.classList.add('hidden');
    this.background?.forEach(([node, inert]) => { node.inert = inert; });
    this.trigger?.focus();
  }
}
