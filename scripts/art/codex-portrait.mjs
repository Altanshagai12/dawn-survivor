// Draws the hero portraits of the loadout menu with the Codex image model, from each
// hero's approved design sheet: a full-body hero in a pose that shows their ability,
// empty-handed (the gun is chosen separately). The picture is keyed out of its green
// screen and placed on a 768x768 transparent square with the face centred near the
// top, where the menu crops it (object-position 50% 23%).
//
// node scripts/art/codex-portrait.mjs [--char shana ...] [--jobs 4] [--force]
//   takes:  <workDir>/<char>/portrait/take-<n>.png   (existing takes are kept)
//   result: assets/portraits/<char>.webp              (from the newest take)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { removeGreenMatte } from '../weapon-art-alpha.mjs';
import { SPEC, WORK, codexBin, runCodex } from './codex-sheet.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HEROES = ['shana', 'diamond', 'scarlett', 'hina'];
const SIZE = 768;
const TOP = 22;              // px above the head
const FIGURE = 724;          // tallest the figure may be
const HEAD_SHARE = .12;      // top share of the figure used to find the face

const POSES = {
  shana: 'a confident three-quarter stance; one hand is raised at shoulder height and a small glowing teal crescent-moon charm floats above her open palm (she bends luck to her side); the other hand rests at her belt; the long scarf streams in the wind',
  diamond: 'standing square and unshakeable, feet apart, arms crossed over her chest, chin up, the thick braid over one shoulder, a steady fearless look (nothing gets past her)',
  scarlett: 'a fierce playful stance, one hand on her hip and the other hand held out with a small wave of flames rising from her open palm, her wild hair blowing like fire',
  hina: 'a low ready ninja crouch, one hand forward, the cloak flaring; a faint translucent violet shadow copy of her is just behind her, mid-dash',
};

// Shana's design is the style reference itself, so she gets only her own sheet.
const withStyle = (char) => char !== 'shana';

function prompt(char, outName) {
  const c = SPEC.characters[char];
  return [
    `Use your built-in image generation tool to create ONE image, then copy the generated PNG into the current working directory as ${outName} (do not write any other files).`,
    '',
    withStyle(char) ? '2 images are attached.' : '1 image is attached.',
    'Image 1: the APPROVED design sheet of this hero (three views). Keep the hero exactly: same face, hair, outfit, colours and proportions.',
    ...(withStyle(char) ? ['Image 2: an APPROVED design sheet of another hero of the same game. Match its art style, rendering, line weight and shading. Take nothing else from it.'] : []),
    '',
    `Image brief: the hero select portrait for a dark-fantasy survivor game, in the same style: ${c.style}. The hero: ${c.look}.`,
    `One hero only, full body from head to boots, seen from slightly above, ${POSES[char]}.`,
    'Empty hands: no gun, bow or weapon at all. The face is clearly visible, centred left-to-right in the picture, and the head is near the top.',
    'Flat pure #00FF00 green background, no ground, no shadow, no text, no frame. Square 1024x1024.',
  ].join('\n');
}

async function isGreenSquare(file) {
  const { width, height } = await sharp(file).metadata();
  if (!width || Math.abs(width / height - 1) > .02) return `unexpected size ${width}x${height}`;
  const { data, info } = await sharp(file).removeAlpha().resize(64, 64, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let border = 0, green = 0;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    if (x > 1 && y > 1 && x < 62 && y < 62) continue;
    const i = (y * info.width + x) * 3; border++;
    if (data[i + 1] > 180 && data[i] < 110 && data[i + 2] < 110) green++;
  }
  return green / border > .9 ? null : `background is not green (${Math.round(100 * green / border)}% of the border)`;
}

// Keys out the green, trims to the hero and centres the face near the top.
export async function placePortrait(file, out) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (g > 150 && g - Math.max(r, b) > 60 && Math.max(r, b) < 150) data.fill(0, i, i + 4);
  }
  const keyed = removeGreenMatte(data);
  const { width: W, height: H } = info;
  let top = H, bottom = -1, left = W, right = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (keyed[(y * W + x) * 4 + 3] < 24) continue;
    top = Math.min(top, y); bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x);
  }
  if (bottom < 0) throw new Error(`${file}: nothing left after keying`);
  let sum = 0, count = 0;
  const headEnd = top + (bottom - top) * HEAD_SHARE;
  for (let y = top; y <= headEnd; y++) for (let x = left; x <= right; x++) {
    if (keyed[(y * W + x) * 4 + 3] >= 240) { sum += x; count++; }   // solid only: not a see-through shadow copy
  }
  const headX = count ? sum / count : (left + right) / 2;
  const k = Math.min(FIGURE / (bottom - top + 1), (SIZE - 8) / (right - left + 1));
  const w = Math.round((right - left + 1) * k), h = Math.round((bottom - top + 1) * k);
  const img = await sharp(keyed, { raw: { width: W, height: H, channels: 4 } })
    .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
    .resize(w, h, { kernel: 'lanczos3' }).png().toBuffer();
  const x = Math.round(Math.max(0, Math.min(SIZE - w, SIZE / 2 - (headX - left) * k)));
  await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: img, left: x, top: TOP }]).webp({ quality: 90, alphaQuality: 100, effort: 6 }).toFile(out);
  return out;
}

async function drawTake(bin, char) {
  const base = path.join(WORK, char, 'portrait');
  fs.mkdirSync(base, { recursive: true });
  const take = fs.readdirSync(base).filter((f) => /^take-\d+\.png$/.test(f)).length + 1;
  const inputs = path.join(WORK, '_jobs', `${char}-portrait-${take}`, 'inputs');
  const cwd = path.join(WORK, '_jobs', `${char}-portrait-${take}`, 'out');
  fs.mkdirSync(inputs, { recursive: true });
  const design = path.join(inputs, 'design.png'), style = path.join(inputs, 'style.png');
  await sharp(path.join(ROOT, SPEC.characters[char].design)).png().toFile(design);
  await sharp(path.join(ROOT, 'art/refs/shana-design.webp')).png().toFile(style);
  const outName = `${char}-portrait.png`;
  const text = prompt(char, outName);
  fs.writeFileSync(path.join(inputs, 'prompt.txt'), text);
  for (let attempt = 1; attempt <= 2; attempt++) {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.mkdirSync(cwd, { recursive: true });
    const started = Date.now();
    const code = await runCodex(bin, cwd, withStyle(char) ? [design, style] : [design], text,
      path.join(inputs, `log-${attempt}.txt`), path.join(inputs, `last-${attempt}.txt`));
    const png = fs.readdirSync(cwd).map((f) => path.join(cwd, f)).find((f) => f.endsWith('.png'));
    const problem = png ? await isGreenSquare(png) : `no picture (codex exit ${code})`;
    const secs = Math.round((Date.now() - started) / 1000);
    if (!problem) {
      const kept = path.join(base, `take-${take}.png`);
      fs.copyFileSync(png, kept);
      await placePortrait(kept, path.join(ROOT, 'assets', 'portraits', `${char}.webp`));
      console.log(`ok   ${char} portrait take ${take} (${secs}s)`);
      return true;
    }
    console.log(`fail ${char} portrait attempt ${attempt}: ${problem} (${secs}s)`);
  }
  return false;
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const asked = process.argv.flatMap((a, i) => (process.argv[i - 1] === '--char' ? [a] : []));
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const queue = (asked.length ? asked : HEROES).filter((char) => process.argv.includes('--force')
    || !fs.existsSync(path.join(ROOT, 'assets', 'portraits', `${char}.webp`)));
  if (process.argv.includes('--dry')) console.log(prompt(queue[0] || HEROES[0], 'X.png'));
  else {
    const bin = codexBin();
    let failed = 0;
    const worker = async () => { for (let c = queue.shift(); c; c = queue.shift()) if (!(await drawTake(bin, c))) failed++; };
    await Promise.all(Array.from({ length: Number(arg('jobs', 4)) }, worker));
    console.log(failed ? `${failed} portrait(s) failed` : 'all portraits drawn');
    process.exitCode = failed ? 1 : 0;
  }
}
