// Turns a set of generated effect sheets into one game atlas:
//   assets/fx/<set>/{atlas.webp, atlas.json, manifest.json}
// Black is keyed by brightness (alpha = the brightest channel), so a glow keeps its
// soft edge and looks the same drawn normally or added. A solid object (a spent
// casing) is keyed opaque instead, so its dark side stays dark. Each sheet is moved as a
// whole (never frame by frame, which would make it jitter) so its anchor lands on
// the cell's anchor point: the muzzle where the flash starts, the impact where it
// first touches, the projectile's hot core. Cells are then scaled to `px` atlas
// pixels (about three per world pixel: sharp on a 3x phone) and trimmed.
//
// node scripts/art/build-fx-atlas.mjs --set base
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { FX, FX_GRID, FX_WORK, fxEffect } from './codex-fx.mjs';
import { median, pack } from './build-character-atlas.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FLOOR = 14;          // brightness that still counts as black background
const MAX_SHIFT = 90;      // sheet pixels; more than this means the sheet is off its guide
const EDGE = 6;            // border band of a cell that should stay empty

// Straight-alpha RGBA where alpha is brightness and colour is brought to full value.
export function keyBlack(data) {
  const out = Buffer.alloc((data.length / 3) * 4);
  for (let i = 0, o = 0; i < data.length; i += 3, o += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2], m = Math.max(r, g, b);
    if (m <= FLOOR) continue;
    out[o] = Math.round(r * 255 / m); out[o + 1] = Math.round(g * 255 / m); out[o + 2] = Math.round(b * 255 / m);
    out[o + 3] = Math.round((m - FLOOR) * 255 / (255 - FLOOR));
  }
  return out;
}

function cellStats(rgba, width, col, row) {
  const { cell } = FX_GRID;
  let sum = 0, sx = 0, sy = 0, edge = 0, hot = 0, hx = 0, hy = 0;
  const xs = [];
  for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
    const a = rgba[((row * cell + y) * width + col * cell + x) * 4 + 3] / 255;
    if (!a) continue;
    sum += a; sx += a * x; sy += a * y;
    if (x < EDGE || y < EDGE || x >= cell - EDGE || y >= cell - EDGE) edge += a;
    if (a > .92) { hot++; hx += x; hy += y; }
    if (a > .3) xs.push(x);
  }
  xs.sort((p, q) => p - q);
  return { sum, cx: sx / (sum || 1), cy: sy / (sum || 1), edge: edge / (sum || 1),
    hot: hot ? { x: hx / hot, y: hy / hot } : null, left: xs.length ? xs[Math.floor(xs.length * .03)] : null };
}

// Where this sheet's anchor actually is, in cell pixels.
// Solid objects: anything clearly brighter than the black is fully opaque and keeps
// its own colour; only a thin ramp above the black softens the edge.
const SOLID_RAMP = 26;
export function keySolid(data) {
  const out = Buffer.alloc((data.length / 3) * 4);
  for (let i = 0, o = 0; i < data.length; i += 3, o += 4) {
    const m = Math.max(data[i], data[i + 1], data[i + 2]);
    if (m <= FLOOR) continue;
    out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2];
    out[o + 3] = Math.round(255 * Math.min(1, (m - FLOOR) / SOLID_RAMP));
  }
  return out;
}

function sheetAnchor(kind, stats) {
  const at = (list, key) => median(list.map((s) => s[key]).filter((v) => v != null));
  if (kind === 'muzzle') {
    const main = stats.slice(1, 4);
    return { x: at(main, 'left'), y: at(main, 'cy') };
  }
  if (kind === 'impact') return { x: stats[0].sum > 20 ? stats[0].cx : at(stats.slice(0, 2), 'cx'), y: stats[0].sum > 20 ? stats[0].cy : at(stats.slice(0, 2), 'cy') };
  if (kind === 'projectile') {
    const hot = stats.map((s) => s.hot).filter(Boolean);
    if (hot.length >= 3) return { x: median(hot.map((h) => h.x)), y: median(hot.map((h) => h.y)) };
  }
  return { x: at(stats, 'cx'), y: at(stats, 'cy') };
}

async function readSheet(set, effect) {
  const spec = fxEffect(set, effect);
  const { cols, rows, cell } = FX_GRID;
  const W = cols * cell, H = rows * cell;
  const file = path.join(FX_WORK, set, `${effect}.png`);
  const { data } = await sharp(file).resize(W, H, { fit: 'fill', kernel: 'lanczos3' }).removeAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  const rgba = spec.kind === 'casing' ? keySolid(data) : keyBlack(data);
  const stats = [];
  for (let i = 0; i < cols * rows; i++) stats.push(cellStats(rgba, W, i % cols, Math.floor(i / cols)));
  const found = sheetAnchor(spec.kind, stats);
  const pivot = spec.kindSpec.pivot ?? spec.kindSpec.anchor;
  const want = { x: pivot[0] * cell, y: pivot[1] * cell };
  const notes = [];
  let dx = Math.round(want.x - found.x), dy = Math.round(want.y - found.y);
  if (Math.hypot(dx, dy) > MAX_SHIFT) { notes.push(`anchor off by ${dx},${dy}; moved ${MAX_SHIFT} at most`); const k = MAX_SHIFT / Math.hypot(dx, dy); dx = Math.round(dx * k); dy = Math.round(dy * k); }
  stats.forEach((s, i) => { if (s.edge > .02) notes.push(`frame ${i}: ${Math.round(s.edge * 100)}% of it on the cell border`); });
  const frames = [];
  for (let i = 0; i < cols * rows; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    const buf = Buffer.alloc(cell * cell * 4);
    for (let y = 0; y < cell; y++) {
      const sy = y - dy;
      if (sy < 0 || sy >= cell) continue;
      for (let x = 0; x < cell; x++) {
        const sx = x - dx;
        if (sx < 0 || sx >= cell) continue;
        const from = ((row * cell + sy) * W + col * cell + sx) * 4;
        rgba.copy(buf, (y * cell + x) * 4, from, from + 4);
      }
    }
    frames.push(buf);
  }
  return { effect, spec, frames, notes, shift: [dx, dy] };
}

async function placeFrame(buf, px, name) {
  const { cell } = FX_GRID;
  const { data, info } = await sharp(buf, { raw: { width: cell, height: cell, channels: 4 } })
    .resize(px, px, { kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  let x0 = px, y0 = px, x1 = -1, y1 = -1;
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    if (data[(y * px + x) * 4 + 3] < 3) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0; }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const img = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extract({ left: x0, top: y0, width: w, height: h }).raw().toBuffer();
  return { name, img, w, h, sx: x0, sy: y0, size: px };
}

async function writeQa(set, sheets, placed) {
  const maxPx = Math.max(...sheets.map((s) => s.spec.px));
  const cellW = maxPx + 16, labelW = 170;
  const comps = [];
  let svg = '';
  sheets.forEach((sh, row) => {
    const oy = row * cellW;
    svg += `<text x="8" y="${oy + 24}" font-family="Arial" font-size="16" fill="#ddd">${sh.effect}</text>`;
    for (let i = 0; i < sh.frames.length; i++) {
      const f = placed.find((q) => q.name === `${sh.effect}-${i}`);
      const ox = labelW + i * cellW;
      comps.push({ input: f.img, raw: { width: f.w, height: f.h, channels: 4 }, left: ox + f.sx, top: oy + f.sy });
      const a = sh.spec.kindSpec.pivot ?? sh.spec.kindSpec.anchor;
      svg += `<rect x="${ox}" y="${oy}" width="${f.size}" height="${f.size}" fill="none" stroke="#555"/>`
        + `<circle cx="${ox + a[0] * f.size}" cy="${oy + a[1] * f.size}" r="3" fill="#f33"/>`;
    }
  });
  const W = labelW + 6 * cellW, H = sheets.length * cellW;
  const out = path.join(FX_WORK, set, 'atlas-qa.png');
  await sharp({ create: { width: W, height: H, channels: 4, background: '#14161c' } })
    .composite([...comps, { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${svg}</svg>`), left: 0, top: 0 }])
    .png().toFile(out);
  return out;
}

export async function buildFxAtlas(set, { partial = false } = {}) {
  const effects = Object.keys(FX.sets[set]?.effects || {});
  if (!effects.length) throw new Error(`unknown effect set ${set}`);
  const sheets = [];
  for (const effect of effects) {
    if (partial && !fs.existsSync(path.join(FX_WORK, set, `${effect}.png`))) continue;
    sheets.push(await readSheet(set, effect));
  }
  const placed = [];
  for (const sh of sheets) for (const [i, buf] of sh.frames.entries()) placed.push(await placeFrame(buf, sh.spec.px, `${sh.effect}-${i}`));
  let width = 1024, height;
  for (;;) {
    try { height = pack(placed, width); if (height <= width * 2 || width >= 4096) break; } catch { /* wider */ }
    width *= 2;
    if (width > 4096) throw new Error('effects do not fit a 4096 atlas');
  }
  const outDir = path.join(ROOT, 'assets', 'fx', set);
  fs.mkdirSync(outDir, { recursive: true });
  await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(placed.map((f) => ({ input: f.img, raw: { width: f.w, height: f.h, channels: 4 }, left: f.ax, top: f.ay })))
    .webp({ quality: 90, alphaQuality: 100, smartSubsample: false, effort: 6 }).toFile(path.join(outDir, 'atlas.webp'));
  const atlas = { frames: {}, meta: { image: 'atlas.webp', size: { w: width, h: height }, scale: '1' } };
  for (const f of [...placed].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))) {
    atlas.frames[f.name] = { frame: { x: f.ax, y: f.ay, w: f.w, h: f.h }, rotated: false, trimmed: true,
      spriteSourceSize: { x: f.sx, y: f.sy, w: f.w, h: f.h }, sourceSize: { w: f.size, h: f.size } };
  }
  const manifest = { version: 1, id: set, kind: 'fx', effects: Object.fromEntries(sheets.map(({ effect, spec }) => [effect, {
    kind: spec.kind, frames: spec.kindSpec.frames, fps: spec.kindSpec.fps, loop: spec.kindSpec.loop,
    px: spec.px, world: spec.world, anchor: spec.kindSpec.pivot ?? spec.kindSpec.anchor,
  }])) };
  fs.writeFileSync(path.join(outDir, 'atlas.json'), `${JSON.stringify(atlas)}\n`);
  fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  const qa = await writeQa(set, sheets, placed);
  const report = { set, atlas: [width, height], effects: sheets.map((s) => s.effect),
    shifts: Object.fromEntries(sheets.map((s) => [s.effect, s.shift])), notes: sheets.flatMap((s) => s.notes.map((n) => `${s.effect}: ${n}`)), qa, outDir };
  fs.writeFileSync(path.join(FX_WORK, set, 'atlas-report.json'), `${JSON.stringify(report, null, 1)}\n`);
  return report;
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const report = await buildFxAtlas(arg('set') || 'base', { partial: process.argv.includes('--partial') });
  console.log(JSON.stringify(report, null, 1));
}
