// Turns an enemy's or boss's generated sheets into the game atlas:
//   assets/characters/<char>/{atlas.webp, atlas.json, manifest.json}
// Every frame is aligned to its pose guide (the rig's ground point, so a lunge
// moves the body and not the sprite), all sheets are brought to one size, and the
// whole set is scaled so the creature is `figurePx` tall in the atlas: sharp on a
// 3x phone at the game's camera zoom. The frame centre is the creature's body
// centre (where its physics body sits); `baseline` is the ground line under it.
//
// node scripts/art/build-creature-atlas.mjs --char shub [--partial]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { cellAnchor, creatureFacts, RIGS } from './creature-guide.mjs';
import { SPEC, WORK, animSpec } from './codex-sheet.mjs';
import { frameBuffer, loadKeyedSheet, splitFrames } from './sheet-frames.mjs';
import { median, pack } from './build-character-atlas.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOL = 14;            // px of drift from the guide that is left alone (the model's own motion)
const MAX_SHIFT = 80;

async function readSheet(char, anim, dir) {
  const c = SPEC.characters[char];
  const file = path.join(WORK, char, 'sheets', `${anim}-${dir}.png`);
  if (!fs.existsSync(file)) throw new Error(`missing sheet ${char}/${anim}-${dir}`);
  const sheet = await loadKeyedSheet(file);
  const frames = splitFrames(sheet, { bodyOnly: Boolean(c.bodyOnly?.includes(anim)) });
  frames.forEach((fr, i) => { fr.anchor = cellAnchor(c.rig, i); fr.facts = creatureFacts(c.rig, anim, dir, i); });
  const tall = Math.max(...frames.map((fr) => fr.facts.bottom - fr.facts.top));
  const whole = frames.filter((fr) => fr.facts.bottom - fr.facts.top > 0.75 * tall);
  // A death is sized by its first frame (still standing): the model flattens the
  // falling body sooner than the guide, which would otherwise blow the corpse up.
  const sized = anim === 'death' ? frames.slice(0, 1) : whole;
  const s = median(sized.map((fr) => (fr.bottom - fr.top) / (fr.facts.bottom - fr.facts.top)));
  // Where the rig's ground point lands in the art, relative to the cell anchor.
  frames.forEach((fr) => {
    const f = fr.facts;
    fr.gy = fr.bottom - s * (f.bottom - f.groundY) - fr.anchor.y;
    fr.gx = fr.bbox.x + fr.bbox.w / 2 - s * ((f.left + f.right) / 2 - f.groundX) - fr.anchor.x;
  });
  const gy = median(whole.map((fr) => fr.gy)), gx = median(whole.map((fr) => fr.gx));
  const clamp = (v) => Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, v));
  frames.forEach((fr) => {
    const ry = fr.gy - gy, rx = fr.gx - gx;
    fr.ground = fr.anchor.y + gy;
    fr.dy = Math.abs(ry) > TOL ? clamp(-ry) : 0;
    fr.dx = clamp(-gx - (Math.abs(rx) > TOL ? rx : 0));
    fr.corrected = Math.abs(rx) > TOL || Math.abs(ry) > TOL ? `moved ${Math.round(rx)},${Math.round(ry)} back onto the guide` : null;
  });
  return { anim, dir, s, sheet, frames };
}

// Ground line (where the shadow goes). A floating creature's comes from its guide;
// a walker's from its drawn feet, a little above the lowest claw or hoof, because
// the legs nearest the camera reach lower on screen than the ground under the body.
const WALKER_SHADOW_LIFT = 0.08;

async function placeFrames(sheets, figurePx, hover) {
  const moves = sheets.filter((sh) => sh.anim === 'move');
  const sRef = median(moves.map((sh) => sh.s));
  const K = figurePx / median(moves.flatMap((sh) => sh.frames.map((fr) => (fr.bottom - fr.top) * sRef / sh.s)));
  const placed = [];
  for (const sh of sheets) for (const [i, fr] of sh.frames.entries()) {
    const k = K * sRef / sh.s;
    const buf = frameBuffer(sh.sheet, fr);
    const w = Math.max(1, Math.round(buf.width * k)), h = Math.max(1, Math.round(buf.height * k));
    const img = await sharp(buf.data, { raw: { width: buf.width, height: buf.height, channels: 4 } })
      .resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer();
    const notes = fr.corrected ? [fr.corrected] : [];
    placed.push({ name: `${sh.anim}-${sh.dir}-${i}`, anim: sh.anim, img, w, h, notes,
      rx: (fr.bbox.x + fr.dx - fr.anchor.x) * k, ry: (fr.bbox.y + fr.dy - fr.ground) * k });
  }
  // The frame centre is the median centre of the moving body, straight above the ground point.
  const cy = median(placed.filter((f) => f.anim === 'move').map((f) => f.ry + f.h / 2));
  let ex = 0, ey = 0;
  for (const f of placed) {
    f.px = f.rx; f.py = f.ry - cy;
    ex = Math.max(ex, Math.abs(f.px), Math.abs(f.px + f.w)); ey = Math.max(ey, Math.abs(f.py), Math.abs(f.py + f.h));
  }
  const FW = 2 * Math.ceil(ex + 2), FH = 2 * Math.ceil(ey + 2);
  for (const f of placed) { f.sx = Math.round(FW / 2 + f.px); f.sy = Math.round(FH / 2 + f.py); }
  const moveHeights = placed.filter((f) => f.anim === 'move').map((f) => f.h);
  const figureHeight = Math.round(median(moveHeights));
  const feet = median(placed.filter((f) => f.anim === 'move').map((f) => f.sy + f.h));
  const baseline = Math.round(hover ? FH / 2 - cy : feet - WALKER_SHADOW_LIFT * figureHeight);
  return { placed, FW, FH, baseline, figureHeight };
}

function packSmallest(frames) {
  for (const width of [1024, 2048, 4096]) {
    try { const height = pack(frames, width); if (height <= Math.max(width * 2, 2048) || width === 4096) return { width, height }; } catch { /* next width */ }
  }
  throw new Error('frames do not fit a 4096 atlas');
}

async function writeQa(char, sheets, placed, { FW, FH, baseline }) {
  const comps = [];
  let svg = '';
  sheets.forEach((sh, row) => sh.frames.forEach((_, i) => {
    const f = placed.find((q) => q.name === `${sh.anim}-${sh.dir}-${i}`), ox = i * FW, oy = row * FH;
    comps.push({ input: f.img, raw: { width: f.w, height: f.h, channels: 4 }, left: ox + f.sx, top: oy + f.sy });
    svg += `<rect x="${ox}" y="${oy}" width="${FW}" height="${FH}" fill="none" stroke="#666"/><line x1="${ox}" y1="${oy + baseline}" x2="${ox + FW}" y2="${oy + baseline}" stroke="#2c7" stroke-width="2"/>`
      + `<circle cx="${ox + FW / 2}" cy="${oy + FH / 2}" r="4" fill="#f33"/>`;
    if (i === 0) svg += `<text x="${ox + 6}" y="${oy + 20}" font-family="Arial" font-size="18" fill="#ddd">${sh.anim}-${sh.dir}</text>`;
  }));
  const W = 8 * FW, H = sheets.length * FH;
  const full = await sharp({ create: { width: W, height: H, channels: 4, background: '#30333a' } })
    .composite([...comps, { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${svg}</svg>`), left: 0, top: 0 }]).png().toBuffer();
  const out = path.join(WORK, char, 'atlas-qa.png');
  await sharp(full).resize({ width: Math.min(W, 2400) }).png().toFile(out);
  return out;
}

export async function buildCreatureAtlas(char, { partial = false } = {}) {
  const c = SPEC.characters[char];
  if (c?.kind !== 'creature') throw new Error(`${char} is not a creature`);
  const sheets = [];
  for (const anim of c.anims) for (const dir of animSpec(char, anim).dirs) {
    if (partial && !fs.existsSync(path.join(WORK, char, 'sheets', `${anim}-${dir}.png`))) continue;
    sheets.push(await readSheet(char, anim, dir));
  }
  const size = await placeFrames(sheets, c.figurePx, Boolean(RIGS[c.rig].hover));
  const { width, height } = packSmallest(size.placed);
  const outDir = path.join(ROOT, 'assets', 'characters', char);
  fs.mkdirSync(outDir, { recursive: true });
  await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(size.placed.map((f) => ({ input: f.img, raw: { width: f.w, height: f.h, channels: 4 }, left: f.ax, top: f.ay })))
    .webp({ quality: 90, alphaQuality: 100, smartSubsample: false, effort: 6 }).toFile(path.join(outDir, 'atlas.webp'));
  const atlas = { frames: {}, meta: { image: 'atlas.webp', size: { w: width, h: height }, scale: '1' } };
  for (const f of [...size.placed].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))) {
    atlas.frames[f.name] = { frame: { x: f.ax, y: f.ay, w: f.w, h: f.h }, rotated: false, trimmed: true,
      spriteSourceSize: { x: f.sx, y: f.sy, w: f.w, h: f.h }, sourceSize: { w: size.FW, h: size.FH } };
  }
  const anims = Object.fromEntries(sheets.map((sh) => sh.anim).filter((a, i, all) => all.indexOf(a) === i)
    .map((a) => { const spec = animSpec(char, a); return [a, { frames: spec.frames, fps: spec.fps, loop: spec.loop, dirs: spec.dirs }]; }));
  const manifest = { version: 1, id: char, kind: 'creature', frameWidth: size.FW, frameHeight: size.FH, baseline: size.baseline,
    figureHeight: size.figureHeight, anims };
  fs.writeFileSync(path.join(outDir, 'atlas.json'), `${JSON.stringify(atlas)}\n`);
  fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  const qa = await writeQa(char, sheets, size.placed, size);
  const report = { frame: [size.FW, size.FH], baseline: size.baseline, figureHeight: size.figureHeight, atlas: [width, height],
    sheetScale: Object.fromEntries(sheets.map((sh) => [`${sh.anim}-${sh.dir}`, +sh.s.toFixed(3)])),
    notes: size.placed.filter((f) => f.notes.length).map((f) => `${f.name}: ${f.notes.join(', ')}`) };
  fs.writeFileSync(path.join(WORK, char, 'atlas-report.json'), `${JSON.stringify(report, null, 1)}\n`);
  return { ...report, qa, outDir };
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const i = process.argv.indexOf('--char');
  console.log(JSON.stringify(await buildCreatureAtlas(process.argv[i + 1], { partial: process.argv.includes('--partial') }), null, 1));
}
