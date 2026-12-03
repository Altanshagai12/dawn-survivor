# Local polish preview

Branch: `codex/local-polish`, based on production/main `3c9058a`.

Start with PowerShell:

```powershell
$env:PORT = '4176'
npm start
```

- Normal play: http://127.0.0.1:4176/?lang=mn
- Local laboratory: http://127.0.0.1:4176/?lang=mn&lab=1

The laboratory uses a fake record adapter and a cloned in-memory run profile.
Start a run before using its controls. `8:00 + upgrades` enables every upgrade,
autofire, and invulnerability for load testing, not normal balance testing.
`Boss 2` keeps the existing 2500 HP boss and enables player invulnerability.
`Offline result` simulates a failed submission; restore the network and use
the result screen Retry button. Normal play has none of these overrides.

## Included

- Equal player/enemy projectile capacities on desktop and mobile. Full primary
  volleys reserve capacity before ammo/cadence changes; secondary projectiles
  cannot steal those slots during launch-hit reactions.
- Immediate results with bounded background saving, explicit retry, and stale
  response guards after replay or returning to the menu.
- Aggregated damage labels and boss charge windup corridor/progress indicator.
- Local persistent effects, shake, combat sound, damage labels, diagnostics
  preferences. Auto effects changes ornament budgets only, never hitboxes,
  damage, projectile capacity, camera zoom, or texture resolution.
- Rolling 180-frame FPS/p95 display and run peak entity counters.

## Validation

`npm run check`: 308 passing tests, including parity, saturation/reservation,
network timeout/retry, and immediate result/stale replay response regressions.
Browser checks: 1280x720 and 844x390, settings, boss, all-upgrade short run,
offline result, retry, and replay. These are desktop browser observations,
not physical iOS/Android performance measurements.

This is the first foundation/presentation release of the research roadmap.
Daily challenges, new upgrade synergies, and a skin firing range are not part
of this release. Production release validation is recorded below.

## Result sharing and paid continuation (local preview)

- Results have a **Share last 5 seconds** action using `Usion.uploadFeedVideo`
  followed by `Usion.shareToFeed('video', { videoReceipt, ...data })`. The host
  opens its confirmation sheet. The caption includes actual survival time, level
  and kills, a safe `/` launch path, and one stable request UUID for retries.
- One continuation per run: **500₮ → 1 HP**, preserving elapsed time, upgrades,
  enemies and boss state. Cooldowns are shifted past time spent in the defeat /
  wallet screen. Three seconds of invulnerability allows safe re-entry.
- Continued runs use the ordinary survival/level leaderboard. Profile run/kills
  counters count a continued game only once; quit and victory do not offer revive.
- The server freezes the catalog price in an order, verifies the actual wallet
  debit, settles via the existing wallet flow, and banks one consumable credit.
  A transaction consumes one credit per user/service/grant/run UUID. Lost replies
  reuse the same order / consume receipt. An unconsumed paid credit remains on the
  account if the game closes. The running world's state is not saved across reloads.
- `?lang=mn&lab=1` → start → **Lose · demo 500₮** → try share / revive. All lab
  dialogs are marked LOCAL DEMO; no real money, posts, or leaderboard writes.
  Normal standalone localhost play cannot invoke a real host wallet/feed.
- Observed in an 844×390 desktop browser: cancellation, successful continuation,
  progressing clock, second death without another revive, share preview and replay.
  This is not physical iOS or production host verification.

### Production release validation

1. Ship the platform's consumable commerce support from `backend/api/commerce.py`,
   `backend/schemas/commerce.py`, `backend/services/commerce_{store,orders,completion,consumption}.py`.
   Startup's existing `ensure_commerce_indexes` also creates the consumption store.
   Backend regression suite: **124 passed**, using the isolated in-memory store.
   Platform main commit `2fb39ce64f2e79d8d5e3b1885b83ab80065c180f` deployed
   successfully; all seven commerce source files match the committed bytes on
   all four production backend replicas.
2. Owner-register the complete output of `node scripts/print-store-catalog.mjs`
   via `PUT /commerce/{service_id}/catalog` (version `weapon-store-20261203-v2`).
   Do not register only the new life product or overwrite the skin catalog.
   Production readback confirms all 41 products exactly match this document;
   the original 40 skin products are unchanged.
3. Deploy the game, verify real Usions mobile/web confirmation sheets and a
   separately authorized payment. No real feed post or payment was made here.

Catalog registration requires this game's owner authentication. Games-only
agent tokens cannot access the commerce catalog. The continue action stays
hidden until an authenticated account has a banked life or the exact live
500-tugrik consumable catalog product is available. Managed orders bank the
life atomically with payment even when the completion callback is lost.
Phone-size browser QA confirmed a playable 4.98-second MP4, cancelled share,
simulated paid continuation, a running clock, and no second revive offer.
The real production Usions host uploaded a 4.991867-second, 960×524 MP4 and
displayed it in the localized Feed confirmation dialog. It was cancelled without
posting. An unfinished skin order is recoverable from the defeat screen through
a second, explicitly labelled cancel-and-continue press, bound to the exact
previous order. Paid skins and payment/cancellation races are preserved.

## Last-five-second gameplay video

- A bounded rolling buffer samples the rendered game canvas at up to 20 fps,
  maximum 960×540. JPEG frames retain the last five active gameplay seconds
  (maximum 102 frames / 12 MiB). The essential HP/time/level HUD is composited
  into the clip. No microphone, camera, OS screen recording or host UI is captured.
- An AudioWorklet taps the existing game output mix into a bounded mono PCM
  buffer. Muted game sound remains muted; unsupported audio worklets can still
  export video. Live gameplay resolution, combat, weapons and timing are unchanged.
- Defeat/victory freezes the window. Pause/upgrade/payment screens are excluded;
  continuation starts a fresh buffer. Short runs share only the available duration.
- Only an explicit Share press encodes and uploads. Export uses a supported
  MediaRecorder format (MP4 preferred, WebM fallback); newer hosts accept SDK
  multipart uploads, older video-capable hosts accept MP4 ≤5 MB. Unsupported hosts
  show an error and never silently publish text instead of the requested video.
- Encoding takes approximately the clip duration. Backgrounding interrupts it
  safely and allows retry. The encoded bytes and uploaded receipt are cached for
  retry/cancel/reopen; results being dismissed abort pending work.
- Local lab: start a run → **Replay demo · 7s** → **Share last 5 seconds**. The
  demo records real gameplay/audio and plays the generated file in a local dialog;
  its upload and publication are simulated. No real Feed post was created.
- Browser-observed sample at 844×390: **4.99 s, 591,370 bytes, MP4, H.264 video +
  AAC audio**, playable preview with no console errors. This validates the desktop
  browser at phone dimensions; physical iOS/Android host playback and posting remain
  production release checks. Capture sizing is fixed for the run and preserves aspect
  ratio if the host viewport changes.

References used: local `packages/sdk/src/modules/app-links.js` / SDK types;
[canvas captureStream](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/captureStream)
and [MediaRecorder format probing](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/isTypeSupported_static).
