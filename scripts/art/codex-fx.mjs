// Draws effect animation sheets (muzzle flashes, projectiles, impacts, trails, bursts)
// with the Codex image model: one call per effect, six frames on a 3x2 grid on pure
// black, guided by a layout picture that pins where each frame sits and how big it
// grows. Black is keyed by brightness in build-fx-atlas, so glows keep their soft edge.
// Effects are listed in art/specs/fx.json.
//
// node scripts/art/codex-fx.mjs --set base [--effect revolver-muzzle] [--jobs 3] [--force] [--dry]
// Sheets land in <workDir>/<set>/<effect>.png; existing sheets are kept unless --force.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { codexBin, runCodex } from './codex-sheet.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FX = JSON.parse(fs.readFileSync(path.join(ROOT, 'art/specs/fx.json'), 'utf8'));
export const FX_WORK = path.resolve(ROOT, FX.workDir);
export const FX_GRID = Object.freeze({ cols: 3, rows: 2, cell: 512 });
const ATTEMPTS = 2;

export function fxEffect(set, effect) {
  const spec = FX.sets[set]?.effects[effect];
  if (!spec) throw new Error(`no effect ${set}/${effect}`);
  return { ...spec, kindSpec: FX.kinds[spec.kind] };
}

// The layout picture: black, one cell per frame, a grey dot where the effect is
// anchored, an arrow for the direction of travel and a dashed outline of its size.
export async function renderFxGuide(spec, out) {
  const { cols, rows, cell } = FX_GRID;
  const k = spec.kindSpec;
  let svg = '';
  for (let i = 0; i < cols * rows; i++) {
    const ox = (i % cols) * cell, oy = Math.floor(i / cols) * cell;
    const ax = ox + k.anchor[0] * cell, ay = oy + k.anchor[1] * cell;
    svg += `<rect x="${ox + 4}" y="${oy + 4}" width="${cell - 8}" height="${cell - 8}" fill="none" stroke="#262626" stroke-width="2"/>`;
    const dash = 'fill="none" stroke="#5a5a5a" stroke-width="3" stroke-dasharray="14 10"';
    if (spec.kind === 'muzzle') {
      const len = k.guide[i], half = len * 0.24 * (spec.spread || 1);
      svg += `<path d="M${ax} ${ay} L${ax + len * 0.55} ${ay - half} Q${ax + len} ${ay} ${ax + len * 0.55} ${ay + half} Z" ${dash}/>`;
    } else if (spec.kind === 'projectile') {
      const [w, h] = spec.envelope;
      svg += `<ellipse cx="${ax}" cy="${ay}" rx="${w / 2}" ry="${h / 2}" ${dash}/>`;
    } else {
      svg += `<circle cx="${ax}" cy="${ay}" r="${k.guide[i]}" ${dash}/>`;
    }
    if (spec.kind !== 'burst' && spec.kind !== 'casing') {
      // Muzzles and projectiles get the arrow underneath; impacts and trails in the top corner.
      const y = spec.kind === 'muzzle' || spec.kind === 'projectile' ? oy + cell - 40 : oy + 34;
      svg += `<path d="M${ox + 150} ${y} L${ox + 340} ${y} M${ox + 320} ${y - 14} L${ox + 344} ${y} L${ox + 320} ${y + 14}" stroke="#4a4a4a" stroke-width="5" fill="none"/>`;
    }
    svg += `<circle cx="${ax}" cy="${ay}" r="9" fill="#8a8a8a"/>`;
  }
  const W = cols * cell, H = rows * cell;
  await sharp({ create: { width: W, height: H, channels: 3, background: '#000000' } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${svg}</svg>`), left: 0, top: 0 }])
    .png().toFile(out);
  return out;
}

export function fxPrompt(spec, outName) {
  const k = spec.kindSpec;
  return [
    `Use your built-in image generation tool to create ONE image, then copy the generated PNG into the current working directory as ${outName} (do not write any other files).`,
    '',
    'Two images are attached.',
    'Image 1 is a LAYOUT GUIDE on black: six cells on a 3 columns x 2 rows grid, read left-to-right then top-to-bottom. In each cell the grey dot is the anchor point, the dashed outline is the size and shape the effect should fill in that frame, and the arrow at the bottom shows the direction of travel. The guide marks are only guides: do not draw any of them.',
    'Image 2 shows what the effect belongs to; take its colours and motifs.',
    '',
    `Draw a 6-frame animation sheet of a 2D game visual effect: ${spec.look}.`,
    `Style: ${FX.style}.`,
    'One frame per cell, in exactly the same layout and cell positions as image 1:',
    ...k.lines.map((l) => `- ${l}`),
    '- each frame stays well inside its own cell; nothing touches or crosses a cell border',
    '- the effect is seen from slightly above, like a top-down action game',
    'Pure #000000 black background everywhere, no grid lines, no dots, no arrows, no outlines, no text, nothing else in the picture. Landscape 1536x1024.',
  ].join('\n');
}

export async function checkFxSheet(file) {
  const img = sharp(file);
  const { width, height } = await img.metadata();
  if (!width || Math.abs(width / height - 1.5) > 0.02) return `unexpected size ${width}x${height}`;
  const { data, info } = await img.removeAlpha().resize(96, 64, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let border = 0, dark = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (x > 1 && y > 1 && x < info.width - 2 && y < info.height - 2) continue;
    const i = (y * info.width + x) * 3; border++;
    if (Math.max(data[i], data[i + 1], data[i + 2]) < 30) dark++;
  }
  return dark / border > 0.9 ? null : `background is not black (${Math.round(100 * dark / border)}% of the border)`;
}

async function runJob(bin, job) {
  const { set, effect, out } = job;
  const spec = fxEffect(set, effect);
  const tag = `${set}/${effect}`;
  const inputs = path.join(FX_WORK, '_jobs', `${set}-${effect}`, 'inputs');
  const cwd = path.join(FX_WORK, '_jobs', `${set}-${effect}`, 'out');
  fs.mkdirSync(inputs, { recursive: true });
  const guide = await renderFxGuide(spec, path.join(inputs, 'guide.png'));
  const ref = path.join(inputs, 'ref.png');
  await sharp(path.join(ROOT, spec.ref)).flatten({ background: '#202020' }).png().toFile(ref);
  const outName = `${effect}.png`;
  const prompt = fxPrompt(spec, outName);
  fs.writeFileSync(path.join(inputs, 'prompt.txt'), prompt);
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.mkdirSync(cwd, { recursive: true });
    const started = Date.now();
    const code = await runCodex(bin, cwd, [guide, ref], prompt, path.join(inputs, `log-${attempt}.txt`), path.join(inputs, `last-${attempt}.txt`));
    const made = path.join(cwd, outName);
    const png = fs.existsSync(made) ? made : fs.readdirSync(cwd).map((f) => path.join(cwd, f)).find((f) => f.endsWith('.png'));
    const problem = png ? await checkFxSheet(png) : `no picture (codex exit ${code})`;
    const secs = Math.round((Date.now() - started) / 1000);
    if (!problem) {
      if (fs.existsSync(out)) {
        const old = path.join(path.dirname(out), '_old');
        fs.mkdirSync(old, { recursive: true });
        fs.renameSync(out, path.join(old, `${effect}-${Date.now()}.png`));
      }
      fs.copyFileSync(png, out);
      console.log(`ok   ${tag} (${secs}s, attempt ${attempt})`);
      return true;
    }
    console.log(`fail ${tag} attempt ${attempt}: ${problem} (${secs}s)`);
  }
  return false;
}

export function plannedFxJobs(set, { effect, force } = {}) {
  const effects = FX.sets[set]?.effects;
  if (!effects) throw new Error(`unknown effect set ${set}`);
  return Object.keys(effects).filter((e) => !effect || e === effect)
    .map((e) => ({ set, effect: e, out: path.join(FX_WORK, set, `${e}.png`) }))
    .filter((j) => force || !fs.existsSync(j.out));
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const has = (name) => process.argv.includes(`--${name}`);
  const sets = process.argv.flatMap((v, i) => (process.argv[i - 1] === '--set' ? [v] : []));
  if (!sets.length) sets.push('base');
  const effects = process.argv.flatMap((v, i) => (process.argv[i - 1] === '--effect' ? [v] : []));
  const jobs = sets.flatMap((s) => (effects.length ? effects : [undefined])
    .flatMap((effect) => plannedFxJobs(s, { effect, force: has('force') })));
  for (const s of sets) fs.mkdirSync(path.join(FX_WORK, s), { recursive: true });
  console.log(`${jobs.length} effect sheet(s) to draw for ${sets.join(', ')}`);
  if (has('dry')) {
    for (const j of jobs) console.log(`- ${j.set}/${j.effect}`);
    if (jobs[0]) {
      const spec = fxEffect(jobs[0].set, jobs[0].effect);
      console.log(`\n${fxPrompt(spec, 'X.png')}`);
      await renderFxGuide(spec, path.join(FX_WORK, `guide-${jobs[0].effect}.png`));
    }
  } else {
    const bin = codexBin();
    const queue = [...jobs];
    let failed = 0;
    const worker = async () => { for (let j = queue.shift(); j; j = queue.shift()) if (!(await runJob(bin, j))) failed++; };
    await Promise.all(Array.from({ length: Number(arg('jobs') || 3) }, worker));
    console.log(failed ? `${failed} sheet(s) failed` : 'all sheets drawn');
    process.exitCode = failed ? 1 : 0;
  }
}
