export const REVIVE_PRICE = 500;
const fail = (code, cause) => Object.assign(new Error(code), { code, cause });

// One charge per run: every retry of a run's life reuses this key, so a retry
// after a lost reply returns the existing charge instead of debiting again.
export const reviveKey = (runId) => `dawn-revive:${runId}`;

// A life is used up the moment it is delivered and the game has no server, so
// this follows the platform's recipe for that case: requestPayment with
// autoSettle (SDK >= 2.44). The SDK settles the charge, so the creator is paid,
// and a resolved promise means the player paid. Nothing here touches the
// commerce store, so an open skin order can never block a life.
export class ReviveCommerce {
  constructor({ platform }) {
    this.platform = platform;
    this.operations = new Map();
  }

  // Signed-in player inside a host whose SDK can settle. Guests, standalone
  // play and older SDKs never see the paid button.
  available() {
    try { return this.platform.canPay?.() === true; } catch { return false; }
  }

  continueRun(runId) {
    if (this.operations.has(runId)) return this.operations.get(runId);
    const task = this.pay(runId).finally(() => this.operations.delete(runId));
    this.operations.set(runId, task);
    return task;
  }

  async pay(runId) {
    if (typeof runId !== 'string' || !runId || !this.available()) throw fail('purchase-unavailable');
    const reason = this.platform.config?.language === 'mn'
      ? 'Dawn Survivor · Үргэлжлүүлэх 1 амь' : 'Dawn Survivor · Continue with 1 life';
    try {
      return await this.platform.requestPayment(REVIVE_PRICE, reason, { idempotencyKey: reviveKey(runId), autoSettle: true });
    } catch (error) {
      const text = String(error?.code || error?.message || '');
      if (/cancel(?:l)?ed|цуцал/i.test(text)) throw fail('payment-cancelled', error);
      if (/insufficient|хүрэлцэх/i.test(text)) throw fail('insufficient-credits', error);
      throw fail('payment-incomplete', error);
    }
  }
}
