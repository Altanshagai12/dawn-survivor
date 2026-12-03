import { REVIVE_PRODUCT, ReviveCommerce } from '../../src/commerce/ReviveCommerce.js?build=20261203c';

export function reviveFixture(wallet = async () => ({ success: true })) {
  const state = { balance: 0, charged: 0, orders: [], consumed: new Set(), failComplete: false, loseConsumeReply: false };
  const error = (code) => { throw Object.assign(new Error(code), { code }); };
  const platform = {
    config: { language: 'mn' },
    async requestPayment(amount, reason, opts) {
      const answer = await wallet(amount, reason, opts);
      const order = state.orders.find((o) => o.idempotencyKey === opts.idempotencyKey);
      if (answer.success && !order.paid) { order.paid = true; state.charged += amount; }
      if (answer.loseReply) throw new Error('REQUEST_TIMEOUT');
      return answer;
    },
  };
  const request = async (path, body) => {
    if (path === '/consume') {
      if (!state.consumed.has(body.context_id)) {
        if (!state.balance) error('NO_CREDIT');
        state.balance--; state.consumed.add(body.context_id);
      }
      if (state.loseConsumeReply) { state.loseConsumeReply = false; error('store-unavailable'); }
      return { consumed: true, grant: body.grant, contextId: body.context_id };
    }
    if (path === '/state') return {
      ready: true, catalog: { products: [REVIVE_PRODUCT] }, balances: { 'continue:life': state.balance },
      pendingOrder: state.orders.find((o) => ['awaiting_payment', 'charged'].includes(o.status)),
    };
    if (path === '/orders') {
      const id = `order-${state.orders.length}`;
      const order = { ...REVIVE_PRODUCT, id, productId: REVIVE_PRODUCT.id, status: 'awaiting_payment', idempotencyKey: `commerce:v1:${id}` };
      state.orders.push(order); return order;
    }
    const order = state.orders.find((o) => path.includes(`/${o.id}/`));
    if (path.endsWith('/cancel')) {
      if (order.paid) error('ORDER_ALREADY_PAID');
      order.status = 'cancelled'; return order;
    }
    if (!order?.paid) error('PAYMENT_NOT_FOUND');
    if (state.failComplete) error('store-unavailable');
    if (order.status !== 'completed') {
      order.status = 'completed';
      if (order.productId === REVIVE_PRODUCT.id) state.balance++;
    }
    return { order, balances: { 'continue:life': state.balance } };
  };
  return { state, platform, request, commerce: new ReviveCommerce({ platform, request }) };
}
