import { resultShareData } from '../platform/ResultShare.js?build=20261203b';
import { shareReplay } from '../platform/FeedReplayShare.js?build=20261203b';

export class ResultActions {
  constructor(ui) {
    this.ui = ui;
    this.revive = document.getElementById('revive-button');
    this.share = document.getElementById('share-result-button');
    this.status = document.getElementById('result-action-status');
    this.note = document.getElementById('revive-note');
  }

  clear() {
    this.session?.controller?.abort();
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

  show({ result, replay, platform, commerce, runId, canRevive, onRevive }) {
    const session = { controller: new AbortController() }; this.session = session;
    const mn = this.ui.i18n.lang === 'mn';
    const data = resultShareData(result, this.ui.i18n.lang);
    const reviveLabel = mn ? '1 амь аваад үргэлжлүүлэх · 500₮' : 'Continue with 1 life · 500₮';
    this.revive.textContent = reviveLabel;
    this.note.textContent = mn ? 'Нэг тоглолтод 1 удаа · Авсан амь байвал шууд ашиглана' : 'Once per run · Uses a saved life first';
    // Do not advertise an unusable paid action outside the host, for guests,
    // or while this service's owner has not enabled the life in its catalog.
    this.revive.classList.add('hidden');
    this.note.classList.add('hidden');
    if (canRevive) void commerce?.available?.().then((available) => {
      if (this.session !== session || !available) return;
      this.revive.classList.remove('hidden');
      this.note.classList.remove('hidden');
    });
    this.share.classList.remove('hidden');
    this.share.textContent = mn ? 'Сүүлийн 5 сек-ийг хуваалцах' : 'Share last 5 seconds';
    this.share.onclick = async () => {
      if (this.share.disabled) return;
      this.lock(true); this.status.textContent = mn ? 'Хуваалцах цонх нээж байна…' : 'Opening share…';
      try {
        const answer = await shareReplay({ platform, replay, data, cache: session,
          signal: session.controller.signal,
          onProgress: (stage, ratio) => {
            if (this.session !== session) return;
            this.status.textContent = stage === 'confirm' ? (mn ? 'Нийтлэх цонх нээж байна…' : 'Opening post preview…')
              : `${stage === 'encode' ? (mn ? 'Бичлэг бэлтгэж байна' : 'Preparing clip') : (mn ? 'Бичлэг илгээж байна' : 'Uploading clip')} · ${Math.round(ratio * 100)}%`;
          },
        });
        if (answer?.success !== true) throw Object.assign(new Error('share-failed'), { code: answer?.code });
        if (this.session === session) this.status.textContent = mn ? 'Feed-д нийтэллээ' : 'Shared to feed';
        session.shared = true;
      } catch (error) {
        if (this.session !== session) return;
        this.status.textContent = /cancel/i.test(error.code || error.message) ? ''
          : error.code === 'replay-unsupported' ? (mn ? 'Энэ хувилбар видео хуваалцахыг дэмжихгүй байна.' : 'Video sharing is unavailable in this version.')
          : error.code === 'replay-empty' ? (mn ? 'Хуваалцах тоглолтын бичлэг бүрдээгүй байна.' : 'No gameplay clip is available yet.')
          : (mn ? 'Бичлэг хуваалцаж чадсангүй. Дахин оролдоно уу.' : 'Could not share the clip. Please retry.');
      } finally {
        if (this.session === session) { this.lock(false); this.share.disabled = !!session.shared; }
      }
    };
    this.revive.onclick = async () => {
      if (this.revive.disabled || !canRevive) return;
      this.lock(true);
      this.status.textContent = mn ? 'Төлбөр шалгаж байна…' : 'Checking payment…';
      try {
        await commerce.continueRun(runId, { replacePendingId: session.replacePendingId });
        if (this.session === session) onRevive();
      } catch (error) {
        if (this.session !== session) return;
        session.replacePendingId = error.code === 'ORDER_PENDING' ? error.orderId : null;
        this.revive.textContent = session.replacePendingId
          ? (mn ? 'Өмнөх захиалгыг цуцлаад үргэлжлүүлэх · 500₮' : 'Cancel previous order and continue · 500₮')
          : reviveLabel;
        const cancelled = error.code === 'payment-cancelled';
        this.status.textContent = cancelled ? '' : error.code === 'ORDER_PENDING'
          ? (mn ? 'Дуусаагүй захиалга байна. Дээрх товчоор төлөгдөөгүй захиалгаа цуцалж болно. Авсан skin хэвээр үлдэнэ.' : 'An unfinished order is open. Use the button above to cancel it if unpaid. Purchased skins are preserved.')
          : (mn ? 'Үргэлжлүүлж чадсангүй. Дахин шалгахдаа давхар төлбөр авахгүй.' : 'Could not continue. Retry safely without a duplicate charge.');
      } finally {
        if (this.session === session) { this.lock(false); this.share.disabled = !!session.shared; }
      }
    };
  }
}
