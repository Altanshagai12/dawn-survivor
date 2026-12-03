import { resultShareData } from '../platform/ResultShare.js';

export class ResultActions {
  constructor(ui) {
    this.ui = ui;
    this.revive = document.getElementById('revive-button');
    this.share = document.getElementById('share-result-button');
    this.status = document.getElementById('result-action-status');
    this.note = document.getElementById('revive-note');
  }

  clear() {
    this.session = null;
    this.lock(false);
    this.revive.onclick = this.share.onclick = null;
    this.revive.classList.add('hidden');
    this.note.classList.add('hidden');
    this.share.classList.add('hidden');
    this.status.textContent = '';
  }

  lock(busy) {
    [this.revive, this.share, this.ui.el['again-button'], this.ui.el['menu-button']].forEach((el) => { el.disabled = busy; });
    this.revive.setAttribute('aria-busy', String(busy));
  }

  show({ result, platform, commerce, runId, canRevive, onRevive }) {
    const session = {}; this.session = session;
    const mn = this.ui.i18n.lang === 'mn';
    const data = resultShareData(result, this.ui.i18n.lang);
    const reviveLabel = mn ? '1 амь аваад үргэлжлүүлэх · 500₮' : 'Continue with 1 life · 500₮';
    this.revive.textContent = reviveLabel;
    this.note.textContent = mn ? 'Нэг тоглолтод 1 удаа · Авсан амь байвал шууд ашиглана' : 'Once per run · Uses a saved life first';
    this.revive.classList.toggle('hidden', !canRevive);
    this.note.classList.toggle('hidden', !canRevive);
    this.share.classList.remove('hidden');
    this.share.textContent = mn ? 'Feed-д хуваалцах' : 'Share to feed';
    this.share.onclick = async () => {
      if (this.share.disabled) return;
      this.lock(true); this.status.textContent = mn ? 'Хуваалцах цонх нээж байна…' : 'Opening share…';
      try {
        const answer = await platform.shareToFeed(data);
        if (answer?.success !== true) throw Object.assign(new Error('share-failed'), { code: answer?.code });
        if (this.session === session) this.status.textContent = mn ? 'Feed-д нийтэллээ' : 'Shared to feed';
        session.shared = true;
      } catch (error) {
        if (this.session !== session) return;
        this.status.textContent = /cancel/i.test(error.code || error.message) ? ''
          : mn ? 'Хуваалцаж чадсангүй. Дахин оролдоно уу.' : 'Could not share. Please retry.';
      } finally {
        if (this.session === session) { this.lock(false); this.share.disabled = !!session.shared; }
      }
    };
    this.revive.onclick = async () => {
      if (this.revive.disabled || !canRevive) return;
      this.lock(true);
      this.status.textContent = mn ? 'Төлбөр шалгаж байна…' : 'Checking payment…';
      try {
        await commerce.continueRun(runId);
        if (this.session === session) onRevive();
      } catch (error) {
        if (this.session !== session) return;
        const cancelled = error.code === 'payment-cancelled';
        this.status.textContent = cancelled ? '' : error.code === 'ORDER_PENDING'
          ? (mn ? 'Өмнөх худалдан авалтаа эхлээд дуусгана уу.' : 'Finish your previous purchase first.')
          : (mn ? 'Үргэлжлүүлж чадсангүй. Дахин шалгахдаа давхар төлбөр авахгүй.' : 'Could not continue. Retry safely without a duplicate charge.');
      } finally {
        if (this.session === session) { this.lock(false); this.share.disabled = !!session.shared; }
      }
    };
  }
}
