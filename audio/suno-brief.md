# Dawn Survivor — Suno дээр үүсгэх дуунууд

> **2026-12-07:** Одоо тоглоомд байгаа бүх дуу үнэгүй CC0 сангаас ирсэн (`scripts/audio/build-library.mjs`, сонголт `library-picks.mjs`, эх сурвалж `assets/audio/CREDITS.md`). Доорх Suno prompt-ууд нь дараа нь Pro эрхээр сайжруулах хувилбар. `process-suno.mjs` тухайн дууг дарж бичнэ.

Тоглоомын дууны хөдөлгүүр бэлэн байгаа. Файл ирмэгц тухайн дуу шууд дуугарна, ирээгүй дуу нь чимээгүй хэвээр үлдэнэ. Буунууд одоогийн синтез дуугаараа үргэлжилнэ.

## Анхаарах

- **Эрх.** Худалдаанд ашиглах эрх зөвхөн **Pro эсвэл Premier** эрхтэй үед үүсгэсэн дуунд олгогдоно.
- **Татах тоо.**
  - Нийт 47 файл (41 дуу эффект, 6 хөгжим).
  - Нэг үүсгэлтэд Suno 2 хувилбар гаргадаг. Хоёуланг нь хадгалж болно (`name.wav`, `name-2.wav`). Хоёр дахь нь нэмэлт хувилбар болно.
- **Формат.** Бүгдийг **WAV**-аар татна. MP3-аар татвал чанар давхар алдагдана.
- **Хаана хадгалах.** `C:\Users\altan\dawn-survivor-audio-src\` хавтаст доорх нэрээр хадгална. Дэд хавтас ашиглаж болно.
- **Боловсруулах.** Дараа нь энийг ажиллуулна: `node scripts/audio/process-suno.mjs`.
  - Тасдах, чимээгүйг арилгах, дууны түвшинг тэнцүүлэх, хөгжмийн давталтын цэгийг олох ажлыг өөрөө хийнэ.
  - Хөгжмийг MP3 болгоход кодлогч (`@breezystack/lamejs`) хэрэгтэй. Суулгахаас өмнө тантай асууна.

**Нэг файлд олон дуу.** "x 4" гэсэн файлд дуунуудыг хооронд нь ~0.5 секундын чимээгүйтэйгээр цувуулж үүсгэнэ. Prompt-д нь энэ бичигдсэн. Скрипт чимээгүй хэсгээр нь хувааж, тус бүрийг тусдаа хувилбар болгоно.

**Нийтлэг стиль.** Бүх prompt-ийн төгсгөлд нэмнэ:
`dark fantasy horror survival game, punchy, close-miked, dry, no music, no voice, isolated sound effect`.

## Буу (Sounds горим)

| Файл | Prompt | Тоо |
|---|---|---|
| `revolver-shot.wav` | `heavy rune-engraved revolver gunshot, sharp crack with short magical shimmer tail, four separate shots with half-second silence between` | 4 |
| `revolver-reload.wav` | `revolver reload in three separate parts with silence between: cylinder swing open click, cartridges inserted and cylinder snapped shut, dry trigger click on empty chamber` | 3 дараалсан |
| `revolver-impact.wav` | `bullet hitting a monster's flesh, wet thud with tiny spark, three separate hits with silence between` | 3 |
| `shotgun-shot.wav` | `massive double-barrel shotgun blast, deep boom with gravel spread, four separate blasts with half-second silence between` | 4 |
| `shotgun-reload.wav` | `shotgun reload in three separate parts with silence between: break-action open, two shells in and snap closed, dry click` | 3 дараалсан |
| `shotgun-impact.wav` | `pellets spraying into a creature, meaty scatter thump, three separate hits with silence between` | 3 |
| `crossbow-shot.wav` | `heavy night crossbow firing, taut string release thwack and bolt whoosh, four separate shots with half-second silence between` | 4 |
| `crossbow-reload.wav` | `crossbow reload in three separate parts with silence between: lever cranks back, bolt clicks into the groove, empty trigger click` | 3 дараалсан |
| `crossbow-impact.wav` | `crossbow bolt piercing a monster, hard thunk, three separate hits with silence between` | 3 |
| `crossbow-draw.wav` | `crossbow string slowly drawn tight, creaking wood and rising tension, 2.5 seconds, one sound` | 1 |
| `flame-shot.wav` | `ember cannon firing a fireball, deep whoomp with roaring flame burst, four separate shots with half-second silence between` | 4 |
| `flame-reload.wav` | `ember cannon reload in three separate parts with silence between: hot metal chamber opening with hiss, fuel canister locked in, dry spark click` | 3 дараалсан |
| `flame-impact.wav` | `fireball exploding on a creature, crackling burst, three separate hits with silence between` | 3 |

**"3 дараалсан"** гэдэг нь дуу бүр өөр үйлдэл гэсэн үг. Тиймээс яг prompt-ийн дарааллаар, яг 3 дуу байх ёстой.

## Skin-ийн ид шидийн давхарга

Бодит буудлага дээр давхарлаж тоглогдоно. Буун дуу оруулахгүй, зөвхөн ид шидийн өнгө аяс байна. Бүгд "three separate short sounds with silence between" буюу 3 хувилбартай.

| Файл | Prompt |
|---|---|
| `skin-shana-astral-warden.wav` | `short astral starlight chime burst, crystalline sparkle` |
| `skin-diamond-bloodmoon-regent.wav` | `short blood-moon magic pulse, dark crimson whoosh with low choir breath` |
| `skin-scarlett-sunforge-phoenix.wav` | `short phoenix fire flare, bright solar flame with bird-like cry texture` |
| `skin-hina-void-lotus.wav` | `short void magic pop, deep purple warp with soft lotus shimmer` |
| `skin-shana-celestial-dragon-sovereign.wav` | `short celestial dragon roar-breath accent, wind and golden bell` |
| `skin-diamond-obsidian-eclipse-valkyrie.wav` | `short eclipse blade magic, obsidian ring and shadow swoosh` |
| `skin-scarlett-prismatic-tempest-seraph.wav` | `short prismatic lightning crackle with angelic glass shimmer` |
| `skin-hina-nine-tail-chrono-kitsune.wav` | `short time magic tick-whoosh, clockwork chime with fox spirit flutter` |

## Дайсан ба босс

| Файл | Prompt | Тоо |
|---|---|---|
| `enemy-hit.wav` | `small monster flinching from a hit, wet squelch, four separate short hits with silence between` | 4 |
| `tentacle-die.wav` | `tentacle creature dying, gurgling collapse into ash, three separate deaths with silence between` | 3 |
| `boomer-die.wav` | `bloated creature popping and fizzling out, three separate with silence between` | 3 |
| `eye-die.wav` | `floating eyeball monster bursting with a glassy squeal, three separate with silence between` | 3 |
| `boomer-fuse.wav` | `living bomb creature hissing and swelling before exploding, 1.5 seconds rising, two separate with silence between` | 2 |
| `boomer-explode.wav` | `organic explosion, heavy gore blast with debris, three separate with silence between` | 3 |
| `eye-spit.wav` | `eyeball monster spitting an acid glob, wet launch, three separate with silence between` | 3 |
| `boss-roar-elder.wav` | `ancient eldritch floating horror roaring, huge, reverberant, 3 seconds, one sound` | 1 |
| `boss-roar-shub.wav` | `colossal goat-like dark mother monster bellowing, earth-shaking, 3 seconds, one sound` | 1 |
| `boss-charge.wav` | `giant beast winding up to charge, rising growl and hooves scraping, 1 second, two separate with silence between` | 2 |
| `boss-stomp.wav` | `colossal monster stomping into a charge, deep ground impact, three separate with silence between` | 3 |
| `boss-die.wav` | `huge monster death, long collapsing roar dissolving into ash and wind, 3 seconds, one sound` | 1 |

## Тоглолт ба UI

| Файл | Prompt | Тоо |
|---|---|---|
| `xp-pickup.wav` | `tiny magical gem pickup ping, bright and soft, one very short sound` (өндөр нь тоглоом дотроо өсдөг) | 1 |
| `chest-open.wav` | `ornate treasure chest opening with golden magical reveal, 1.5 seconds, one sound` | 1 |
| `level-up.wav` | `level up fanfare sparkle, rising magical chord, 1.5 seconds, one sound` | 1 |
| `upgrade-pick.wav` | `confirming a power-up choice, satisfying magical stamp, one short sound` | 1 |
| `ui-tap.wav` | `soft UI button tap, wooden click with faint chime, two separate with silence between` | 2 |
| `purchase-done.wav` | `purchase success, coins and bright magical sparkle, 1.5 seconds, one sound` | 1 |
| `revive.wav` | `hero revived, rising holy light whoosh with heartbeat restart, 2 seconds, one sound` | 1 |
| `heartbeat.wav` | `single heavy heartbeat lub-dub, low and tense, one beat only` | 1 |

## Хөгжим (Song горим, Instrumental)

Давталтын эхлэл гэдэг нь хөгжим давтагдахдаа буцаж ирэх цэг. Энэ цэгээс өмнөх хэсэг интро болно.

| Файл | Style prompt | Урт | Давталтын эхлэл |
|---|---|---|---|
| `music-battle.wav` | `epic dark orchestral hybrid battle music, driving taiko and hybrid percussion, low brass ostinato, staccato strings, choir swells, relentless, 140 bpm, D minor, steady energy throughout, no fade out, instrumental` | 2:30–3:00 | 8 с |
| `music-boss.wav` | `intense boss battle orchestral horror, pounding drums, dissonant brass stabs, aggressive choir, faster 150 bpm, D minor, no fade out, instrumental` | 2:00–2:30 | 6 с |
| `music-menu.wav` | `calm mysterious dark fantasy menu theme, distant choir, soft strings, low drone, dawn approaching, 80 bpm, no fade out, instrumental` | 1:30–2:00 | 4 с |
| `sting-victory.wav` | `short triumphant orchestral victory fanfare as dawn breaks, 6 seconds, ends cleanly, instrumental` | 6 с | — |
| `sting-defeat.wav` | `short somber orchestral defeat sting, descending strings, 5 seconds, ends cleanly, instrumental` | 5 с | — |
| `sting-boss-defeated.wav` | `short heroic brass hit with choir, boss defeated, 4 seconds, ends cleanly, instrumental` | 4 с | — |

**"no fade out"** чухал. Хөгжмийн төгсгөл бүдгэрвэл давталт тасарч сонсогдоно.

**Давталтын оноо.** Скрипт хөгжим бүрийн давталтын онооны үнэлгээг хэвлэнэ. Оноо 0.6-аас доош бол Suno дээр дахин үүсгэх, эсвэл `scripts/audio/suno-manifest.mjs` дахь `loopStart`-ыг гараар тохируулах хэрэгтэй.
