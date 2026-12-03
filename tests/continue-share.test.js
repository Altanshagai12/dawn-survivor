import test from 'node:test';
import assert from 'node:assert/strict';
import { reviveFixture } from './helpers/revive-fixture.js';
import { accountRunResult, rebaseRunDeadlines } from '../src/game/RunContinuation.js?build=20261203b';
import { resultShareData } from '../src/platform/ResultShare.js?build=20261203b';
import { ReviveCommerce, REVIVE_PRODUCT } from '../src/commerce/ReviveCommerce.js?build=20261203c';
import { matchesSkinCatalog, SKIN_STORE_CATALOG, CONTINUE_STORE_VERSION } from '../src/data/skinProducts.js?build=20261203b';
const run = '74163381-736b-4aaf-9c28-f2e0e6dc634b';

test('simultaneous continuation taps and repeat responses debit exactly 500 and consume one life', async () => {
  const f = reviveFixture();
  await Promise.all(Array.from({ length: 10 }, () => f.commerce.continueRun(run)));
  await f.commerce.continueRun(run);
  assert.equal(f.state.charged, 500); assert.equal(f.state.orders.length, 1);
  assert.equal(f.state.balance, 0); assert.equal(f.state.consumed.size, 1);
});
test('cancel, forged SDK success and server outage do not grant life', async () => {
  const cancelled = reviveFixture(async () => { throw Object.assign(new Error('cancel'), { code: 'CANCELLED' }); });
  await assert.rejects(cancelled.commerce.continueRun(run), { code: 'payment-cancelled' });
  assert.equal(cancelled.state.charged, 0); assert.equal(cancelled.state.consumed.size, 0);
  const offline = reviveFixture(); offline.state.failComplete = true;
  await assert.rejects(offline.commerce.continueRun(run));
  assert.equal(offline.state.consumed.size, 0);
  offline.state.failComplete = false;
  await offline.commerce.continueRun(run); assert.equal(offline.state.charged, 500);
  const forged = reviveFixture(); forged.platform.requestPayment = async () => ({ success: true });
  await assert.rejects(forged.commerce.continueRun(run), { code: 'PAYMENT_NOT_FOUND' });
  assert.equal(forged.state.consumed.size, 0);
});
test('lost wallet callback or consume response recovers without charging again', async () => {
  const f = reviveFixture(async () => ({ success: true, loseReply: true }));
  f.state.loseConsumeReply = true;
  await assert.rejects(f.commerce.continueRun(run));
  await f.commerce.continueRun(run);
  assert.equal(f.state.charged, 500); assert.equal(f.state.consumed.size, 1);
});
test('a banked paid life survives a client restart and never opens the wallet', async () => {
  const f = reviveFixture(async () => { throw new Error('must not pay'); });
  f.state.balance = 1;
  const client = new ReviveCommerce({ platform: f.platform, request: f.request });
  await client.continueRun(run);
  assert.equal(f.state.charged, 0); assert.equal(f.state.balance, 0);
});

test('paid continuation is offered only with a banked life or a configured matching catalog', async () => {
  const f = reviveFixture();
  assert.equal(await f.commerce.available(), true);
  assert.equal(f.state.orders.length, 0); assert.equal(f.state.charged, 0);
  for (const state of [{ready:false}, {ready:true,catalog:{products:[]}}, {ready:true,catalog:{products:[{...REVIVE_PRODUCT,amount:1}]}}]) {
    const client = new ReviveCommerce({platform:f.platform,request:async()=>state});
    assert.equal(await client.available(), false);
  }
  assert.equal(await new ReviveCommerce({platform:f.platform,request:async()=>({ready:false,balances:{'continue:life':1}})}).available(),true);
  assert.equal(await new ReviveCommerce({platform:f.platform,request:async()=>{throw new Error('offline')}}).available(),false);
});
test('a changed price, durable product, or wrong grant cannot request payment', () => {
  const f = reviveFixture();
  for (const change of [{ amount: 501 }, { kind: 'durable' }, { grants: ['other'] }]) {
    assert.throws(() => f.commerce.validate({ ...REVIVE_PRODUCT, ...change }));
  }
});

test('an unpaid skin order needs explicit exact-order cancellation before buying a life', async () => {
  const f = reviveFixture();
  const skin = { id: 'old-skin', productId: 'weapon:crossbow:hina-void-lotus', status: 'awaiting_payment' };
  f.state.orders.push(skin);
  for (const replacePendingId of [undefined, 'different-order']) {
    await assert.rejects(f.commerce.continueRun(run, { replacePendingId }), { code: 'ORDER_PENDING', orderId: skin.id });
    assert.equal(skin.status, 'awaiting_payment'); assert.equal(f.state.charged, 0);
  }
  await f.commerce.continueRun(run, { replacePendingId: skin.id });
  assert.equal(skin.status, 'cancelled'); assert.equal(f.state.charged, 500);
  assert.equal(f.state.consumed.size, 1);
});

test('replacing a paid skin recovers ownership instead of cancelling or consuming it as a life', async () => {
  const f = reviveFixture();
  const skin = { id: 'paid-skin', productId: 'weapon:crossbow:hina-void-lotus', status: 'awaiting_payment', paid: true };
  f.state.orders.push(skin);
  await f.commerce.continueRun(run, { replacePendingId: skin.id });
  assert.equal(skin.status, 'completed'); assert.equal(f.state.charged, 500);
  assert.equal(f.state.balance, 0); assert.equal(f.state.consumed.size, 1);
});

test('payment winning a cancellation race is recovered without losing the purchased skin', async () => {
  const f = reviveFixture();
  const skin = { id: 'racing-skin', productId: 'weapon:crossbow:hina-void-lotus', status: 'awaiting_payment' };
  f.state.orders.push(skin);
  f.commerce.request = async (path, body) => {
    if (path === '/orders/racing-skin/cancel') skin.paid = true;
    return f.request(path, body);
  };
  await f.commerce.continueRun(run, { replacePendingId: skin.id });
  assert.equal(skin.status, 'completed'); assert.equal(f.state.charged, 500);
});

test('result UI requires a separate clearly labelled press to replace the pending order', async () => {
  const { ResultActions } = await import('../src/ui/ResultActions.js?build=20261203c');
  const previous = globalThis.document;
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, { textContent: '', disabled: false,
      setAttribute() {}, classList: { add() {}, remove() {} } });
    return elements.get(id);
  };
  globalThis.document = { getElementById: element };
  try {
    const calls = []; let revived = 0;
    const ui = { i18n: { lang: 'mn' }, el: { 'again-button': element('again'), 'menu-button': element('menu') } };
    const actions = new ResultActions(ui);
    actions.show({ result: {}, platform: {}, runId: run, canRevive: true,
      onRevive: () => revived++, commerce: { available: async () => true,
        async continueRun(id, options) {
          calls.push(options);
          if (!options.replacePendingId) throw Object.assign(new Error('pending'), { code: 'ORDER_PENDING', orderId: 'old-skin' });
        } } });
    await element('revive-button').onclick();
    assert.equal(calls.length, 1); assert.equal(calls[0].replacePendingId, undefined);
    assert.match(element('revive-button').textContent, /Өмнөх захиалгыг цуцлаад/);
    assert.equal(revived, 0);
    await element('revive-button').onclick();
    assert.equal(calls[1].replacePendingId, 'old-skin'); assert.equal(revived, 1);
    actions.clear();
  } finally { globalThis.document = previous; }
});
test('continuation records one run and only new kills; the later win counts once', () => {
  const profile = { runs: 10, wins: 3, totalKills: 1000 }, ledger = {};
  accountRunResult(profile, { won: false, kills: 25 }, ledger);
  accountRunResult(profile, { won: true, kills: 40 }, ledger);
  accountRunResult(profile, { won: true, kills: 40 }, ledger);
  assert.deepEqual(profile, { runs: 11, wins: 4, totalKills: 1040 });
});
test('wallet waiting preserves enemy windups, burns and weapon cooldowns without changing elapsed time', () => {
  const enemy = { nextAttack: 1300, chargeUntil: 0, telegraphUntil: 1400, status: { burnUntil: 2000 } };
  const scene = { state: { elapsed: 95 }, combat: { nextShotAt: 1500 }, enemies: { getChildren: () => [enemy] } };
  rebaseRunDeadlines(scene, 90000);
  assert.equal(enemy.nextAttack, 91300); assert.equal(enemy.telegraphUntil, 91400);
  assert.equal(enemy.chargeUntil, 0); assert.equal(enemy.status.burnUntil, 92000);
  assert.equal(scene.combat.nextShotAt, 91500); assert.equal(scene.state.elapsed, 95);
});
test('feed payload contains actual survival and level with a stable retry id and safe launch path', () => {
  const payload = resultShareData({ survivalMs: 600000, level: 32, kills: 1080 }, 'mn', run);
  assert.match(payload.text, /10:00/); assert.match(payload.text, /32/); assert.match(payload.text, /1080/);
  assert.equal(payload.requestId, run); assert.equal(payload.path, '/');
  assert.ok(payload.text.length < 1000); assert.ok(payload.card.subtitle.length < 60);
});

test('adding the life preserves all existing single and bundle skin products', () => {
  assert.equal(matchesSkinCatalog(SKIN_STORE_CATALOG), true);
  assert.equal(matchesSkinCatalog({ version: CONTINUE_STORE_VERSION, products: [...SKIN_STORE_CATALOG.products, REVIVE_PRODUCT] }), true);
  assert.equal(matchesSkinCatalog({ version: CONTINUE_STORE_VERSION, products: [REVIVE_PRODUCT] }), false);
});

test('revive restores exactly one HP once without resetting progression, and resumes the scene', async () => {
  globalThis.Phaser = { Scene: class {} };
  const { GameScene } = await import('../src/game/GameScene.js?build=20261203b');
  let resumed = 0, hud = 0;
  const player = { setVelocity() { return this; }, setAlpha() { return this; }, clearTint() { return this; } };
  const scene = {
    ended: true, revivesUsed: 0, state: { hp: -1, elapsed: 349, level: 23, owned: new Set(['bigShot']) },
    enemySystem: {}, time: { now: 1000, paused: true }, inputController: { reset() {} },
    player, barrier: { active: false }, repelEnemies() {}, enemyBullets: { clear() {} },
    ui: { showGame() {}, updateHud() { hud++; }, toast() {}, i18n: { lang: 'mn' } },
    physics: { resume() {} }, scene: { resume() { resumed++; } },
  };
  try {
    assert.equal(GameScene.prototype.reviveRun.call(scene), true);
    assert.equal(scene.state.hp, 1); assert.equal(scene.state.elapsed, 349);
    assert.equal(scene.state.level, 23); assert.ok(scene.state.owned.has('bigShot'));
    assert.equal(scene.ended, false); assert.equal(scene.time.paused, false);
    assert.equal(resumed, 1); assert.equal(hud, 1);
    scene.ended = true; scene.state.hp = 0;
    assert.equal(GameScene.prototype.reviveRun.call(scene), false);
    assert.equal(resumed, 1);
  } finally { delete globalThis.Phaser; }
});
