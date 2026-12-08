import test from 'node:test';
import assert from 'node:assert/strict';
import { reviveFixture } from './helpers/revive-fixture.js';
import { accountRunResult, rebaseRunDeadlines } from '../src/game/RunContinuation.js?build=20261203b';
import { resultShareData } from '../src/platform/ResultShare.js?build=20261208a';
import { REVIVE_PRICE, reviveKey } from '../src/commerce/ReviveCommerce.js?build=20261207a';
import { matchesSkinCatalog, SKIN_STORE_CATALOG, SKIN_STORE_VERSION, CONTINUE_STORE_VERSION } from '../src/data/skinProducts.js?build=20261207s';
import { initPlatform } from '../src/platform/usion.js?build=20261207a';
const run = '74163381-736b-4aaf-9c28-f2e0e6dc634b';
// The one-life product the 2026-12-03 catalog stored, before lives moved to direct wallet payments.
const LEGACY_LIFE = { id: 'continue:one-life', name: 'Dawn Survivor · 1 life', amount: 500, kind: 'consumable', grants: ['continue:life'] };

test('simultaneous taps and repeated presses for one run charge 500 once and settle it', async () => {
  const f = reviveFixture();
  const answers = await Promise.all(Array.from({ length: 10 }, () => f.commerce.continueRun(run)));
  answers.push(await f.commerce.continueRun(run));
  assert.equal(f.state.charged, REVIVE_PRICE); assert.equal(f.state.charges.size, 1);
  assert.equal(f.state.calls.length, 2);
  assert.ok(answers.every((answer) => answer.receiptToken === 'receipt-0' && answer.settled === true));
  for (const { amount, reason, opts } of f.state.calls) {
    assert.equal(amount, 500); assert.match(reason, /Dawn Survivor/);
    assert.deepEqual(opts, { idempotencyKey: reviveKey(run), autoSettle: true });
  }
  // The platform reserves commerce:* keys for its own store orders.
  assert.ok(!reviveKey(run).startsWith('commerce:'));
});

test('a cancel or decline never revives, and a declined run can still pay after a top-up', async () => {
  const cases = [['User cancelled', 'payment-cancelled'], ['Insufficient credits', 'insufficient-credits'], ['Payment failed', 'payment-incomplete']];
  for (const [message, code] of cases) {
    const f = reviveFixture(async () => { throw new Error(message); });
    await assert.rejects(f.commerce.continueRun(run), { code });
    assert.equal(f.state.charged, 0); assert.equal(f.state.charges.size, 0);
  }
  let toppedUp = false;
  const later = reviveFixture(async () => { if (!toppedUp) throw new Error('Insufficient credits'); return {}; });
  await assert.rejects(later.commerce.continueRun(run), { code: 'insufficient-credits' });
  toppedUp = true;
  await later.commerce.continueRun(run);
  assert.equal(later.state.charged, 500);
});

test('a lost wallet reply is retried with the same key and never charges twice', async () => {
  let first = true;
  const f = reviveFixture(async () => { if (first) { first = false; return { loseReply: true }; } return {}; });
  await assert.rejects(f.commerce.continueRun(run), { code: 'payment-incomplete' });
  const answer = await f.commerce.continueRun(run);
  assert.equal(answer.receiptToken, 'receipt-0');
  assert.equal(f.state.charged, 500); assert.equal(f.state.charges.size, 1);
});

test('the paid life is offered only where the host can take and settle a payment', async () => {
  const f = reviveFixture(async () => { throw new Error('must not pay'); });
  f.state.canPay = false;
  assert.equal(f.commerce.available(), false);
  await assert.rejects(f.commerce.continueRun(run), { code: 'purchase-unavailable' });
  f.platform.canPay = () => { throw new Error('host gone'); };
  assert.equal(f.commerce.available(), false);
  f.platform.canPay = () => true;
  await assert.rejects(f.commerce.continueRun(''), { code: 'purchase-unavailable' });
  assert.equal(f.state.calls.length, 0);
});

test('the platform can pay only for a signed-in player whose SDK settles', async (t) => {
  const previous = globalThis.window;
  t.after(() => { globalThis.window = previous; });
  const sdk = {
    config: {}, init: async (callback) => callback({ serviceId: 'dawn-fixture', language: 'mn' }),
    user: { getAuthState: () => ({ status: 'authenticated', userId: 'u1' }) },
    wallet: { requestPayment: async () => ({}), settle: async () => 'settled' },
  };
  globalThis.window = { Usion: sdk, parent: {} };
  const platform = await initPlatform();
  assert.equal(platform.canPay(), true);
  sdk.user.getAuthState = () => ({ status: 'guest', userId: null });
  assert.equal(platform.canPay(), false);
  sdk.user.getAuthState = () => ({ status: 'authenticated', userId: 'u1' });
  delete sdk.wallet.settle; // An SDK before 2.44 would leave the charge as a hold.
  assert.equal(platform.canPay(), false);
});

test('result screen shows the life only when payable and revives once the payment resolves', async () => {
  const { ResultActions } = await import('../src/ui/ResultActions.js?build=20261208a');
  const previous = globalThis.document;
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) {
      const classes = new Set(['hidden']);
      elements.set(id, { textContent: '', disabled: false, classes, setAttribute() {}, classList: {
        add: (name) => classes.add(name), remove: (name) => classes.delete(name),
        toggle: (name, force) => { if (force) classes.add(name); else classes.delete(name); return force; },
      } });
    }
    return elements.get(id);
  };
  globalThis.document = { getElementById: element };
  try {
    const ui = { i18n: { lang: 'mn' }, el: { 'again-button': element('again'), 'menu-button': element('menu') } };
    const actions = new ResultActions(ui);
    let revived = 0;
    const show = (commerce, canRevive = true) => actions.show({ result: {}, platform: {}, runId: run, canRevive,
      onRevive: () => revived++, commerce });
    show({ available: () => false });
    assert.ok(element('revive-button').classes.has('hidden'));
    show({ available: () => true }, false);
    assert.ok(element('revive-button').classes.has('hidden'));

    const seen = [];
    show({ available: () => true, async continueRun(id) {
      seen.push(id);
      if (seen.length === 1) throw Object.assign(new Error('poor'), { code: 'insufficient-credits' });
      return { receiptToken: 'receipt-0' };
    } });
    assert.ok(!element('revive-button').classes.has('hidden'));
    assert.ok(!element('revive-note').classes.has('hidden'));
    await element('revive-button').onclick();
    assert.equal(revived, 0);
    assert.match(element('result-action-status').textContent, /үлдэгдэл хүрэлцэхгүй/);
    assert.equal(element('revive-button').disabled, false);
    await element('revive-button').onclick();
    assert.deepEqual(seen, [run, run]); assert.equal(revived, 1);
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

test('the skin shop opens whether the platform skips or still returns the old life product', () => {
  const skins = SKIN_STORE_CATALOG.products;
  assert.equal(matchesSkinCatalog(SKIN_STORE_CATALOG), true);
  assert.equal(matchesSkinCatalog({ version: CONTINUE_STORE_VERSION, products: skins }), true);
  assert.equal(matchesSkinCatalog({ version: CONTINUE_STORE_VERSION, products: [...skins, LEGACY_LIFE] }), true);
  assert.equal(matchesSkinCatalog({ version: CONTINUE_STORE_VERSION, products: [LEGACY_LIFE] }), false);
  assert.equal(matchesSkinCatalog({ version: SKIN_STORE_VERSION, products: skins.slice(1) }), false);
  assert.equal(matchesSkinCatalog({ version: CONTINUE_STORE_VERSION, products: [...skins, { id: 'other', amount: 1, grants: ['x'] }] }), false);
  assert.equal(matchesSkinCatalog({ version: 'unknown', products: skins }), false);
});

test('revive restores exactly one HP once without resetting progression, and resumes the scene', async () => {
  globalThis.Phaser = { Scene: class {} };
  const { GameScene } = await import('../src/game/GameScene.js?build=20261208c');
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
