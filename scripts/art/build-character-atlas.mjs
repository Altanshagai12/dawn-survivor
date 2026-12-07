// Turns a character's generated sheets into the game atlas:
//   assets/characters/<char>/{atlas.webp, atlas.json, manifest.json}
// Every frame is aligned to its pose guide (feet on the ground line, no sideways
// drift), all sheets are brought to one character size, empty space is trimmed,
// and the weapon hand of every frame is found from the guide and snapped onto the art.
//
// node scripts/art/build-character-atlas.mjs --char shana
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ANIMS } from './pose-library.mjs';
import { GRID, YAW, guideFacts, handPoint } from './pose-guides.mjs';
import { SPEC, WORK } from './codex-sheet.mjs';
import { frameBuffer, loadKeyedSheet, splitFrames } from './sheet-frames.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const TARGET = 0.5;                      // generated cell -> atlas pixels
// Same on-screen size and ground line as the original 181px hero frames
// (hero 159px tall, feet 7px above the bottom), so hitbox and HUD stay put.
const FIGURE_RATIO = 159 / 181;
const BASELINE_RATIO = 174 / 181;
const WIDTH_RATIO = 1.36;                       // room for the fallen body
const MAX_SHIFT = 60, WARN_SHIFT = 40, WOBBLE = 8, SNAP = 14, HAND_ROWS = 18, FIST = 5, ATLAS_WIDTH = 2048, PAD = 2;

export const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const clamp = (v) => Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, v));

async function readSheet(char, anim, dir) {
  const file = path.join(WORK, char, 'sheets', `${anim}-${dir}.png`);
  if (!fs.existsSync(file)) throw new Error(`missing sheet ${char}/${anim}-${dir}`);
  const sheet = await loadKeyedSheet(file);
  const frames = splitFrames(sheet);
  const facts = frames.map((_, i) => guideFacts(anim, dir, i));
  // How much larger the model drew the hero than the mannequin (upright frames only).
  const tallest = Math.max(...facts.map((f) => f.bottom - f.top));
  const s = median(frames.map((fr, i) => [fr, facts[i]]).filter(([, f]) => f.bottom - f.top > 0.6 * tallest)
    .map(([fr, f]) => (fr.bottom - fr.top) / (f.bottom - f.top)));
  // Up/down: keep the model's own ground line and bob; only a frame that floats
  // clearly off that line is put back on it.
  const ground = median(frames.map((fr) => fr.bottom - fr.anchor.y));
  const tolerance = anim === 'run' ? 18 : 12;
  // Sideways: the whole sheet is centred on the guide by its feet (a run by the
  // average foot over the cycle). Small frame-to-frame wobble is then removed,
  // using the feet for planted poses and the head for a run; real steps stay.
  const feetOff = frames.map((fr, i) => fr.feetX - (fr.anchor.x + s * facts[i].feetX));
  const sheetOff = anim === 'run' ? feetOff.reduce((a, b) => a + b, 0) / feetOff.length
    : median(anim === 'death' ? feetOff.slice(0, 3) : feetOff);
  const steady = frames.map((fr) => (anim === 'run' ? fr.headX : fr.feetX) - fr.anchor.x);
  const steadyMid = median(steady);
  frames.forEach((fr, i) => {
    const wobble = steady[i] - steadyMid;
    fr.dx = clamp(-sheetOff - (anim !== 'death' && Math.abs(wobble) <= WOBBLE ? wobble : 0));
    fr.ground = fr.anchor.y + ground;
    // Planted poses stand exactly on the line. A run keeps its bob upwards, but a
    // foot is never let below the ground (it would sink into the floor).
    const off = fr.ground - fr.bottom;
    fr.dy = anim !== 'run' || off < 0 || off > tolerance ? off : 0;
    fr.facts = facts[i];
  });
  return { anim, dir, g: ANIMS[anim].scale ?? 1, s, sheet, frames };
}

// The weapon hand. Facing sideways, it is the front-most point of the art near the
// guide's hand height (the fists lead); facing the viewer or away, the art point
// closest to the guide's hand.
// skipHue: [from, to] degrees of strongly coloured cloth (a scarf) that can fly in
// front of the fists and must not be taken for a hand.
function hueOf(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!max || d / max < 0.35 || d < 40) return -1;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function findHand(img, w, h, guess, sideways, front, skipHue) {
  const cloth = (p) => { const hue = hueOf(img[p], img[p + 1], img[p + 2]); return hue >= skipHue[0] && hue <= skipHue[1]; };
  // A point belongs to the cloth when most of the art just behind it is that cloth
  // colour (its dark outline included).
  const skip = (x, y) => {
    if (!skipHue) return false;
    let solid = 0, hit = 0;
    for (let oy = -5; oy <= 5; oy++) for (let ox = -12; ox <= 0; ox++) {
      const px = x + ox, py = y + oy;
      if (px < 0 || py < 0 || px >= w || py >= h || img[(py * w + px) * 4 + 3] < 200) continue;
      solid++; if (cloth((py * w + px) * 4)) hit++;
    }
    return solid > 0 && hit / solid > 0.3;
  };
  if (sideways) {
    let tip = null;
    for (let y = Math.round(guess.y - HAND_ROWS); y <= guess.y + HAND_ROWS; y++) {
      if (y < 0 || y >= h) continue;
      for (let x = w - 1; x >= Math.max(0, Math.round(front)); x--) {
        if (img[(y * w + x) * 4 + 3] < 200 || skip(x, y)) continue;
        if (!tip || x > tip.x) tip = { x, y, rows: [y] };
        else if (x >= tip.x - 3) tip.rows.push(y);
        break;
      }
    }
    if (tip) {
      // Step from the fist's front edge into the fist, but only over solid art, so a
      // thin tip never puts the hand point in the air.
      const y = Math.round(median(tip.rows));
      const solid = (x) => x >= 0 && x < w && img[(y * w + x) * 4 + 3] >= 200;
      let x = tip.x;
      while (x > tip.x - 4 && !solid(x)) x--;
      if (!solid(x)) return { x: tip.x, y: tip.y };
      for (let i = 0; i < FIST && solid(x - 1); i++) x--;
      return { x, y };
    }
  }
  return snapToArt(img, w, h, guess.x, guess.y);
}

function snapToArt(img, w, h, x, y) {
  let best = null;
  for (let oy = -SNAP; oy <= SNAP; oy++) for (let ox = -SNAP; ox <= SNAP; ox++) {
    const px = Math.round(x + ox), py = Math.round(y + oy), d = ox * ox + oy * oy;
    if (px < 0 || py < 0 || px >= w || py >= h || d > SNAP * SNAP || img[(py * w + px) * 4 + 3] < 200) continue;
    if (!best || d < best.d) best = { x: px, y: py, d };
  }
  return best;
}

async function placeFrame(sh, fr, i, size) {
  const { FW, FH, BY, sRef } = size;
  const k = TARGET * (sRef / sh.s) / sh.g;
  const buf = frameBuffer(sh.sheet, fr);
  let w = Math.max(1, Math.round(buf.width * k)), h = Math.max(1, Math.round(buf.height * k));
  let img = await sharp(buf.data, { raw: { width: buf.width, height: buf.height, channels: 4 } })
    .resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer();
  let sx = Math.round(FW / 2 + (fr.bbox.x + fr.dx - fr.anchor.x) * k);
  let sy = Math.round(BY + (fr.bbox.y + fr.dy - fr.ground) * k);
  const notes = [];
  const left = Math.max(0, -sx), top = Math.max(0, -sy);
  const right = Math.max(0, sx + w - FW), bottom = Math.max(0, sy + h - FH);
  if (left || top || right || bottom) {
    notes.push(`clipped l${left} t${top} r${right} b${bottom}`);
    const cw = w - left - right, ch = h - top - bottom;
    img = await sharp(img, { raw: { width: w, height: h, channels: 4 } }).extract({ left, top, width: cw, height: ch }).raw().toBuffer();
    sx += left; sy += top; w = cw; h = ch;
  }
  if (Math.abs(fr.dx) > WARN_SHIFT || Math.abs(fr.dy) > WARN_SHIFT) notes.push(`shifted ${Math.round(fr.dx)},${Math.round(fr.dy)}`);
  let hand = null;
  if (fr.facts.weapon !== 'hidden') {
    const hp = handPoint(sh.anim, sh.dir, i, sh.g);
    const hx = FW / 2 + (hp.x - GRID.cell[0] / 2) * TARGET * sRef / sh.g;
    const hy = BY + (fr.bottom + fr.dy - fr.ground) * k + (hp.y - GRID.baseline - fr.facts.bottom) * TARGET * sRef / sh.g;
    const sideways = Math.abs(Math.cos(YAW[sh.dir] * Math.PI / 180)) > 0.5;
    const snap = findHand(img, w, h, { x: hx - sx, y: hy - sy }, sideways, FW / 2 - 10 - sx, size.skipHue);
    if (!snap) notes.push('hand off the art');
    hand = snap ? { x: snap.x + sx, y: snap.y + sy, mode: fr.facts.weapon }
      : { x: Math.round(hx), y: Math.round(hy), mode: fr.facts.weapon };
  }
  return { name: `${sh.anim}-${sh.dir}-${i}`, img, w, h, sx, sy, hand, notes };
}

export function pack(frames, width = ATLAS_WIDTH) {
  const order = [...frames].sort((a, b) => b.h - a.h);
  let x = PAD, y = PAD, row = 0;
  for (const f of order) {
    if (x + f.w + PAD > width) { x = PAD; y += row + PAD; row = 0; }
    f.ax = x; f.ay = y; x += f.w + PAD; row = Math.max(row, f.h);
  }
  const height = Math.ceil((y + row + PAD) / 4) * 4;
  if (height > 4096) throw new Error(`atlas too tall (${height}px)`);
  return height;
}

async function writeQa(char, sheets, frames, size) {
  const { FW, FH, BY } = size, cols = 8;
  const composites = [];
  let svg = '';
  sheets.forEach((sh, row) => sh.frames.forEach((_, i) => {
    const f = frames.find((q) => q.name === `${sh.anim}-${sh.dir}-${i}`);
    const ox = i * FW, oy = row * FH;
    composites.push({ input: f.img, raw: { width: f.w, height: f.h, channels: 4 }, left: ox + f.sx, top: oy + f.sy });
    svg += `<rect x="${ox}" y="${oy}" width="${FW}" height="${FH}" fill="none" stroke="#666"/>`
      + `<line x1="${ox}" y1="${oy + BY}" x2="${ox + FW}" y2="${oy + BY}" stroke="#2c7" stroke-width="2"/>`
      + `<line x1="${ox + FW / 2}" y1="${oy}" x2="${ox + FW / 2}" y2="${oy + FH}" stroke="#555" stroke-dasharray="4 6"/>`;
    if (f.hand) svg += `<circle cx="${ox + f.hand.x}" cy="${oy + f.hand.y}" r="5" fill="${f.hand.mode === 'grip' ? '#f33' : '#39f'}" stroke="#fff" stroke-width="1.5"/>`;
    if (i === 0) svg += `<text x="${ox + 6}" y="${oy + 20}" font-family="Arial" font-size="18" fill="#ddd">${sh.anim}-${sh.dir}</text>`;
  }));
  const W = cols * FW, H = sheets.length * FH;
  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${svg}</svg>`);
  const full = await sharp({ create: { width: W, height: H, channels: 4, background: '#30333a' } })
    .composite([...composites, { input: overlay, left: 0, top: 0 }]).png().toBuffer();
  const out = path.join(WORK, char, 'atlas-qa.png');
  await sharp(full).resize({ width: Math.round(W / 2) }).png().toFile(out);
  return out;
}

// partial: skip sheets that are not drawn yet (for checking work in progress only).
export async function buildCharacterAtlas(char, { partial = false } = {}) {
  const hero = SPEC.characters[char];
  if (!hero) throw new Error(`unknown character ${char}`);
  const sheets = [];
  for (const anim of hero.anims) for (const dir of ANIMS[anim].dirs) {
    if (partial && !fs.existsSync(path.join(WORK, char, 'sheets', `${anim}-${dir}.png`))) continue;
    sheets.push(await readSheet(char, anim, dir));
  }
  const sRef = median(sheets.filter((sh) => sh.anim !== 'death').map((sh) => sh.s));
  const stand = guideFacts('idle', 'E', 0);
  const FH = Math.round(sRef * TARGET * (stand.bottom - stand.top) / FIGURE_RATIO);
  const BY = Math.round(FH * BASELINE_RATIO);       // where the feet stand
  const FW = 2 * Math.round(FH * WIDTH_RATIO / 2);
  const size = { FW, FH, BY, sRef, skipHue: hero.handSkipHue };
  const frames = [];
  for (const sh of sheets) for (const [i, fr] of sh.frames.entries()) frames.push(await placeFrame(sh, fr, i, size));
  const height = pack(frames);
  const outDir = path.join(ROOT, 'assets', 'characters', char);
  fs.mkdirSync(outDir, { recursive: true });
  await sharp({ create: { width: ATLAS_WIDTH, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(frames.map((f) => ({ input: f.img, raw: { width: f.w, height: f.h, channels: 4 }, left: f.ax, top: f.ay })))
    .webp({ quality: 90, alphaQuality: 100, smartSubsample: false, effort: 6 })
    .toFile(path.join(outDir, 'atlas.webp'));
  const atlas = { frames: {}, meta: { image: 'atlas.webp', size: { w: ATLAS_WIDTH, h: height }, scale: '1' } };
  const hands = {};
  for (const f of [...frames].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))) {
    atlas.frames[f.name] = { frame: { x: f.ax, y: f.ay, w: f.w, h: f.h }, rotated: false, trimmed: true,
      spriteSourceSize: { x: f.sx, y: f.sy, w: f.w, h: f.h }, sourceSize: { w: FW, h: FH } };
    hands[f.name] = f.hand && [f.hand.x, f.hand.y, f.hand.mode];
  }
  const anims = Object.fromEntries(hero.anims.map((a) => [a, { frames: ANIMS[a].frames, fps: ANIMS[a].fps, loop: ANIMS[a].loop, dirs: ANIMS[a].dirs }]));
  const manifest = { version: 1, id: char, frameWidth: FW, frameHeight: FH, baseline: BY, anims, hands };
  fs.writeFileSync(path.join(outDir, 'atlas.json'), `${JSON.stringify(atlas)}\n`);
  fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  const qa = await writeQa(char, sheets, frames, size);
  const report = { size: { FW, FH, BY }, atlas: [ATLAS_WIDTH, height], sheetScale: Object.fromEntries(sheets.map((sh) => [`${sh.anim}-${sh.dir}`, +sh.s.toFixed(3)])),
    notes: frames.filter((f) => f.notes.length).map((f) => `${f.name}: ${f.notes.join(', ')}`) };
  fs.writeFileSync(path.join(WORK, char, 'atlas-report.json'), `${JSON.stringify(report, null, 1)}\n`);
  return { ...report, qa, outDir };
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const i = process.argv.indexOf('--char');
  const result = await buildCharacterAtlas(i > 0 ? process.argv[i + 1] : 'shana', { partial: process.argv.includes('--partial') });
  console.log(JSON.stringify(result, null, 1));
}
