// Imports the guns redrawn by codex-gun.mjs into the game. For each picture: key the
// green screen, cut the 2x band back to 768x384, line the gun up with the art it
// replaces (small shifts only), check the rear-hand grip still sits on the gun and
// re-find the muzzle at the right end of the barrel. Nothing is written unless every
// gun passes; --write replaces the live files. A QA sheet (old over new, grip blue,
// muzzle red) and the new anchor tables are written to <workDir>/guns/.
//
// node scripts/art/build-gun-art.mjs [--set <id>] [--write]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { assertWeaponArt, removeGreenMatte } from '../weapon-art-alpha.mjs';
import { weaponGrip, weaponMuzzleUV } from '../../src/game/WeaponHandAnchors.js';
import { BAND, GUN_SETS, GUN_WORK, WEAPON_IDS, liveGunFile, sourceGunFile } from './codex-gun.mjs';

const W = 768, H = 384;
const SOLID = 100;

async function rgba(input, width, height) {
  const img = sharp(input).ensureAlpha();
  const out = width ? img.resize(width, height, { fit: 'fill' }) : img;
  return out.raw().toBuffer({ resolveWithObject: true });
}

const alphaAt = (data, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : data[(y * W + x) * 4 + 3]);

function solidAround(data, cx, cy, r) {
  let n = 0;
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (alphaAt(data, x, y) > SOLID) n++;
  return n;
}

// Coarse masks (4px cells) of the old and new gun; the shift that overlaps them best.
function bestShift(oldData, newData) {
  const S = 4, cw = W / S, ch = H / S;
  const mask = (d) => {
    const m = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) m[y * cw + x] = alphaAt(d, x * S + 2, y * S + 2) > 128 ? 1 : 0;
    return m;
  };
  const a = mask(oldData), b = mask(newData);
  let best = { dx: 0, dy: 0, iou: -1 };
  for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
    let inter = 0, union = 0;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const sx = x - dx, sy = y - dy;
      const bv = sx >= 0 && sy >= 0 && sx < cw && sy < ch ? b[sy * cw + sx] : 0;
      const av = a[y * cw + x];
      inter += av & bv; union += av | bv;
    }
    const iou = union ? inter / union : 0;
    if (iou > best.iou + 1e-9 || (Math.abs(iou - best.iou) < 1e-9 && Math.abs(dx) + Math.abs(dy) < Math.abs(best.dx) + Math.abs(best.dy))) {
      best = { dx: dx * S, dy: dy * S, iou };
    }
  }
  return best;
}

// The barrel's right end near the old muzzle: the rightmost solid pixels of the rows
// around it. Kept as it was when the new art still ends there.
function refitMuzzle(data, mx, my) {
  const rows = [];
  for (let y = my - 14; y <= my + 14; y++) {
    let r = -1;
    for (let x = W - 1; x >= mx - 90; x--) if (alphaAt(data, x, y) > SOLID) { r = x; break; }
    if (r >= 0) rows.push({ y, r });
  }
  if (!rows.length) return { x: mx, y: my, moved: Infinity };
  const end = Math.max(...rows.map((row) => row.r));
  const near = rows.filter((row) => row.r >= end - 8).map((row) => row.y).sort((p, q) => p - q);
  const x = end - 6, y = near[Math.floor(near.length / 2)];
  if (Math.abs(x - mx) <= 10 && Math.abs(y - my) <= 6) return { x: mx, y: my, moved: 0 };
  return { x, y, moved: Math.hypot(x - mx, y - my) };
}

async function importGun(set, weapon) {
  const drawn = path.join(GUN_WORK, set, `${weapon}.png`);
  const meta = await sharp(drawn).metadata();
  const raw = await rgba(drawn, meta.width === 1536 && meta.height === 1024 ? null : 1536, 1024);
  const keyed = removeGreenMatte(raw.data);
  // How far past the band the drawing reaches: a tip a few pixels over is trimmed
  // invisibly at game size, a real cut-off reaches further.
  let outside = 0, depth = 0;
  for (let y = 0; y < 1024; y++) {
    if (y >= BAND.top && y < BAND.top + BAND.height) continue;
    for (let x = 0; x < 1536; x++) if (keyed[(y * 1536 + x) * 4 + 3] > SOLID) {
      outside++;
      depth = Math.max(depth, y < BAND.top ? BAND.top - y : y - (BAND.top + BAND.height) + 1);
    }
  }
  const band = await sharp(keyed, { raw: { width: 1536, height: 1024, channels: 4 } })
    .extract({ left: 0, top: BAND.top, width: BAND.width, height: BAND.height })
    .resize(W, H, { kernel: 'lanczos3' }).raw().toBuffer();
  const old = await rgba(sourceGunFile(set, weapon));
  const shift = bestShift(old.data, band);
  const pad = 48;
  // Two pipelines: sharp would otherwise extract before it extends.
  const padded = await sharp(band, { raw: { width: W, height: H, channels: 4 } })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: '#00000000' }).png().toBuffer();
  const shifted = await sharp(padded).extract({ left: pad - shift.dx, top: pad - shift.dy, width: W, height: H })
    .ensureAlpha().raw().toBuffer();
  const gripUv = weaponGrip(set, weapon), muzzleUv = weaponMuzzleUV(set, weapon);
  const grip = { x: Math.round(gripUv.x * W), y: Math.round(gripUv.y * H) };
  const muzzle = refitMuzzle(shifted, Math.round(muzzleUv.x * W), Math.round(muzzleUv.y * H));
  const problems = [];
  if (outside > 400 && depth > 24) problems.push(`${outside} px drawn outside the band, up to ${depth} px (cut off)`);
  if (shift.iou < .5) problems.push(`shape changed (overlap ${shift.iou.toFixed(2)})`);
  // Only a regression counts: some live skins already hold the gun beside its handle.
  if (solidAround(shifted, grip.x, grip.y, 7) < 40 && solidAround(old.data, grip.x, grip.y, 7) >= 40) problems.push('grip not on the gun');
  if (solidAround(shifted, muzzle.x, muzzle.y, 8) <= 20) problems.push('muzzle not on the gun');
  if (muzzle.moved > 45) problems.push(`muzzle moved ${Math.round(muzzle.moved)} px`);
  try { assertWeaponArt(shifted, W, H, `${set}/${weapon}`); } catch (error) { problems.push(error.message); }
  return { set, weapon, data: shifted, grip, muzzle, shift, problems };
}

function dots(results) {
  const dot = (p, color) => `<circle cx="${p.x}" cy="${p.y}" r="7" fill="none" stroke="${color}" stroke-width="3"/>`;
  return results.map((r) => dot(r.grip, '#2f7bff') + dot(r.muzzle, '#ff3030')).join('');
}

async function qaSheet(results, out) {
  const cellW = W / 2, cellH = H / 2, tiles = [];
  const sets = [...new Set(results.map((r) => r.set))];
  for (const r of results) {
    const row = sets.indexOf(r.set), col = WEAPON_IDS.indexOf(r.weapon);
    const mark = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${dots([r])}</svg>`);
    // sharp resizes before it composites: mark first, shrink in a second pipeline.
    const marked = async (img) => sharp(await img.composite([{ input: mark }]).png().toBuffer()).resize(cellW, cellH).png().toBuffer();
    const oldPic = await marked(sharp(sourceGunFile(r.set, r.weapon)));
    const newPic = await marked(sharp(r.data, { raw: { width: W, height: H, channels: 4 } }));
    const left = col * cellW, top = row * cellH * 2;
    tiles.push({ input: oldPic, left, top }, { input: newPic, left, top: top + cellH });
    if (r.problems.length) {
      tiles.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cellW}" height="${cellH * 2}"><rect x="2" y="2" width="${cellW - 4}" height="${cellH * 2 - 4}" fill="none" stroke="#ff2222" stroke-width="4"/></svg>`), left, top });
    }
  }
  await sharp({ create: { width: cellW * 4, height: cellH * 2 * sets.length, channels: 4, background: '#59606a' } })
    .composite(tiles).jpeg({ quality: 86 }).toFile(out);
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const sets = arg('set') ? [arg('set')] : GUN_SETS;
  const results = [];
  for (const set of sets) for (const weapon of WEAPON_IDS) {
    if (!fs.existsSync(path.join(GUN_WORK, set, `${weapon}.png`))) continue;
    const result = await importGun(set, weapon);
    results.push(result);
    console.log(`${result.problems.length ? 'FLAG' : 'ok  '} ${set}/${weapon} shift ${result.shift.dx},${result.shift.dy} overlap ${result.shift.iou.toFixed(2)} muzzle ${result.muzzle.x},${result.muzzle.y}${result.problems.length ? ` - ${result.problems.join('; ')}` : ''}`);
  }
  if (!results.length) throw new Error('no redrawn guns found');
  await qaSheet(results, path.join(GUN_WORK, 'qa.jpg'));
  const table = {};
  for (const r of results) {
    (table[r.set] ||= {})[r.weapon] = { grip: [+(r.grip.x / W).toFixed(3), +(r.grip.y / H).toFixed(3)], muzzle: [r.muzzle.x, r.muzzle.y] };
  }
  fs.writeFileSync(path.join(GUN_WORK, 'anchors.json'), `${JSON.stringify(table, null, 1)}\n`);
  const flagged = results.filter((r) => r.problems.length);
  if (process.argv.includes('--write')) {
    if (flagged.length) throw new Error(`${flagged.length} gun(s) flagged; nothing written`);
    for (const r of results) {
      const webp = await sharp(r.data, { raw: { width: W, height: H, channels: 4 } })
        .webp({ quality: 92, alphaQuality: 100, effort: 6 }).toBuffer();
      fs.writeFileSync(liveGunFile(r.set, r.weapon), webp);
    }
    console.log(`wrote ${results.length} gun(s)`);
  }
  console.log(`QA sheet: ${path.join(GUN_WORK, 'qa.jpg')}; ${flagged.length} flagged`);
}
