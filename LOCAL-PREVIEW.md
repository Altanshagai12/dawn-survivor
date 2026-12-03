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

`npm run check`: 280 passing tests, including parity, saturation/reservation,
network timeout/retry, and immediate result/stale replay response regressions.
Browser checks: 1280x720 and 844x390, settings, boss, all-upgrade short run,
offline result, retry, and replay. These are desktop browser observations,
not physical iOS/Android performance measurements.

This is the first foundation/presentation release of the research roadmap.
Daily challenges, new upgrade synergies, and a skin firing range are not part
of this preview. No production deploy or remote push was performed.
