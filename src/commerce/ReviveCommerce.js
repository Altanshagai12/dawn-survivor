export const REVIVE_PRODUCT = Object.freeze({
  id: 'continue:one-life', name: 'Dawn Survivor · 1 life', amount: 500,
  kind: 'consumable', grants: ['continue:life'],
});
const fail = (code) => Object.assign(new Error(code), { code });

// Uses the same authenticated transport and authoritative wallet orders as skins.
// A settled payment banks a credit; only a context-bound consume grants a revive.
export class ReviveCommerce {
  constructor({ platform, request }) {
    this.platform = platform;
    this.request = request;
    this.operations = new Map();
  }

  continueRun(runId, { replacePendingId } = {}) {
    if (this.operations.has(runId)) return this.operations.get(runId);
    const task = this.purchaseAndConsume(runId, replacePendingId).finally(() => this.operations.delete(runId));
    this.operations.set(runId, task);
    return task;
  }

  async available() {
    try {
      const state = await this.request('/state');
      if (state.balances?.[REVIVE_PRODUCT.grants[0]] > 0) return true;
      if (!state.ready) return false;
      this.validate(state.catalog?.products?.find((p) => p.id === REVIVE_PRODUCT.id));
      return true;
    } catch { return false; }
  }

  async consume(runId) {
    const grant = REVIVE_PRODUCT.grants[0];
    const result = await this.request('/consume', { grant, context_id: runId });
    if (result?.consumed !== true || result.grant !== grant || result.contextId !== runId) throw fail('payment-incomplete');
    return result;
  }

  validate(product, order = false) {
    if (!product || (order ? product.productId : product.id) !== REVIVE_PRODUCT.id
      || product.amount !== 500 || product.kind !== 'consumable'
      || product.grants?.length !== 1 || product.grants[0] !== REVIVE_PRODUCT.grants[0]
      || (order && (typeof product.id !== 'string' || !product.idempotencyKey?.startsWith('commerce:v1:')))) {
      throw fail('purchase-unavailable');
    }
  }

  async complete(order) {
    const result = await this.request(`/orders/${encodeURIComponent(order.id)}/complete`, {});
    if (result.order?.id !== order.id || result.order.status !== 'completed') throw fail('payment-incomplete');
    return result;
  }

  async purchaseAndConsume(runId, replacePendingId) {
    // A retry after a lost response returns the same consume receipt. It must
    // happen BEFORE opening any new order, even when the balance is now zero.
    try { return await this.consume(runId); } catch (error) {
      if (error.code !== 'NO_CREDIT') throw error;
    }
    let state = await this.request('/state');
    if (state.balances?.[REVIVE_PRODUCT.grants[0]] > 0) return this.consume(runId);
    const product = state.catalog?.products?.find((p) => p.id === REVIVE_PRODUCT.id);
    if (!state.ready) throw fail('purchase-unavailable');
    this.validate(product);
    let order = state.pendingOrder;
    if (order && order.productId !== product.id && typeof replacePendingId === 'string' && order.id === replacePendingId) {
      // Only replace the exact order the player explicitly agreed to cancel.
      // Recover a completed payment first; never revoke a purchased skin.
      try { await this.complete(order); } catch (error) {
        if (error.code !== 'PAYMENT_NOT_FOUND') throw error;
        try { await this.request(`/orders/${encodeURIComponent(order.id)}/cancel`, {}); }
        catch (cancelError) {
          if (cancelError.code !== 'ORDER_ALREADY_PAID') throw cancelError;
          await this.complete(order);
        }
      }
      state = await this.request('/state');
      if (state.balances?.[REVIVE_PRODUCT.grants[0]] > 0) return this.consume(runId);
      order = state.pendingOrder;
    }
    if (order && order.productId !== product.id) {
      throw Object.assign(fail('ORDER_PENDING'), { orderId: order.id });
    }
    // New platform orders bank the paid life atomically with the wallet debit,
    // even if the app closes before the completion callback arrives.
    if (!order) order = await this.request('/orders', { product_id: product.id, managed: true });
    this.validate(order, true);
    try {
      await this.complete(order);
      return await this.consume(runId);
    } catch (error) { if (error.code !== 'PAYMENT_NOT_FOUND') throw error; }

    let walletError;
    try {
      const answer = await this.platform.requestPayment(500,
        this.platform.config?.language === 'mn' ? 'Dawn Survivor · Үргэлжлүүлэх 1 амь' : product.name,
        { idempotencyKey: order.idempotencyKey });
      if (answer?.success !== true && answer?.type !== 'PAYMENT_SUCCESS') throw fail('payment-incomplete');
    } catch (error) { walletError = error; }
    // The SDK response is not proof of payment; recover against the server even
    // after cancellation/timeout in case the debit succeeded before the reply.
    try { await this.complete(order); } catch (error) {
      if (error.code === 'PAYMENT_NOT_FOUND' && walletError) {
        if (/cancel(?:l)?ed|цуцал/i.test(String(walletError.code || walletError.message))) {
          await this.request(`/orders/${encodeURIComponent(order.id)}/cancel`, {});
          throw fail('payment-cancelled');
        }
        throw fail('payment-incomplete');
      }
      throw error;
    }
    return this.consume(runId);
  }
}
