import { ReviveCommerce } from '../../src/commerce/ReviveCommerce.js?build=20261207a';

// In-memory stand-in for the host wallet. Like the platform, a charge is
// deduped by its idempotency key: a repeat with the same key returns the
// existing charge and never debits again. `wallet` plays the player's answer:
// it throws to decline/cancel, or returns { loseReply: true } to drop the reply.
export function reviveFixture(wallet = async () => ({})) {
  const state = { charged: 0, charges: new Map(), calls: [], canPay: true };
  const platform = {
    config: { language: 'mn' },
    canPay: () => state.canPay,
    async requestPayment(amount, reason, opts) {
      state.calls.push({ amount, reason, opts });
      const existing = state.charges.get(opts?.idempotencyKey);
      if (existing) return existing;
      const answer = await wallet(amount, reason, opts);
      const receipt = { type: 'PAYMENT_SUCCESS', success: true, receiptToken: `receipt-${state.charges.size}`,
        settled: opts?.autoSettle === true };
      state.charges.set(opts?.idempotencyKey, receipt);
      state.charged += amount;
      if (answer?.loseReply) throw new Error('Payment confirmation timeout');
      return receipt;
    },
  };
  return { state, platform, commerce: new ReviveCommerce({ platform }) };
}
