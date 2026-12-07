// The hero's speech bubble: a stretchable panel and its tail, drawn together by the
// Codex image model on green, then split, keyed and packed into one small atlas
// (assets/ui/quip-bubble.{webp,json}) for a Phaser NineSlice plus a tail image.
//
// node scripts/art/quip-bubble.mjs --draw    (one Codex call -> <workDir>/ui/quip-bubble.png)
// node scripts/art/quip-bubble.mjs --build   (picture -> atlas; QA in <workDir>/ui/quip-bubble-qa.png)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { removeGreenMatte } from '../weapon-art-alpha.mjs';
import { WORK, checkSheet, codexBin, runCodex } from './codex-sheet.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const UI_WORK = path.join(WORK, 'ui');
const DRAWN = path.join(UI_WORK, 'quip-bubble.png');
const OUT = path.join(ROOT, 'assets/ui/quip-bubble');
const PANEL_HEIGHT = 128;   // packed size of the panel; the game scales it down

const PROMPT = [
  'Use your built-in image generation tool to create ONE image, then copy the generated PNG into the current working directory as quip-bubble.png (do not write any other files).',
  '',
  'One image is attached: an approved character sheet of a dark-fantasy anime survivor game. Take ONLY its rendering style from it (crisp dark linework, clean cel shading, soft rim light). Do not draw any character.',
  '',
  'Draw two separate pieces of this game\'s speech bubble, side by side, with wide green space between them:',
  '- LEFT, most of the picture: ONE empty speech-bubble panel without a tail: a wide horizontal rounded rectangle about 900 x 340 pixels. Fill: deep night-navy ink (#151b30) with a very subtle darker gradient toward the bottom; a thin warm-gold inner rim line; a crisp dark outline; a tiny gold crescent-moon ornament in each of the four corners. The middle parts of all four edges are straight and plain, so the panel can be stretched.',
  '- RIGHT: ONE small separate bubble tail about 120 x 110 pixels: a downward-pointing, slightly curved triangle with exactly the same fill, gold rim and dark outline on its two slanted sides; its top edge is flat and has no outline (it tucks under the panel).',
  'Both pieces are completely empty: no text, no letters, no icons. Flat pure #00FF00 green background everywhere, no shadow, nothing else in the picture. Landscape 1536x1024.',
].join('\n');

async function draw() {
  const job = path.join(WORK, '_jobs', 'ui-quip-bubble');
  const inputs = path.join(job, 'inputs'), cwd = path.join(job, 'out');
  fs.mkdirSync(inputs, { recursive: true });
  const style = path.join(inputs, 'style.png');
  await sharp(path.join(ROOT, 'art/refs/shana-design.webp')).png().toFile(style);
  fs.writeFileSync(path.join(inputs, 'prompt.txt'), PROMPT);
  for (let attempt = 1; attempt <= 2; attempt++) {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.mkdirSync(cwd, { recursive: true });
    await runCodex(codexBin(), cwd, [style], PROMPT, path.join(inputs, `log-${attempt}.txt`), path.join(inputs, `last-${attempt}.txt`));
    const png = fs.readdirSync(cwd).map((f) => path.join(cwd, f)).find((f) => f.endsWith('.png'));
    const problem = png ? await checkSheet(png) : 'no picture';
    if (!problem) {
      fs.mkdirSync(UI_WORK, { recursive: true });
      fs.copyFileSync(png, DRAWN);
      console.log(`drawn: ${DRAWN}`);
      return;
    }
    console.log(`attempt ${attempt}: ${problem}`);
  }
  process.exitCode = 1;
}

// Connected pieces of the keyed picture, biggest first (4-connected, alpha > 64).
function pieces(data, width, height) {
  const label = new Int32Array(width * height).fill(-1);
  const found = [];
  for (let start = 0; start < width * height; start++) {
    if (label[start] >= 0 || data[start * 4 + 3] <= 64) continue;
    const box = { left: width, top: height, right: 0, bottom: 0, size: 0 };
    const stack = [start];
    label[start] = found.length;
    while (stack.length) {
      const i = stack.pop(), x = i % width, y = (i - x) / width;
      box.size++; box.left = Math.min(box.left, x); box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
      for (const n of [i - 1, i + 1, i - width, i + width]) {
        if (n < 0 || n >= width * height || label[n] >= 0 || data[n * 4 + 3] <= 64) continue;
        if ((n === i - 1 && x === 0) || (n === i + 1 && x === width - 1)) continue;
        label[n] = found.length; stack.push(n);
      }
    }
    found.push(box);
  }
  return found.sort((a, b) => b.size - a.size);
}

async function build() {
  const { data, info } = await sharp(DRAWN).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const keyed = removeGreenMatte(data);
  const [panel, tail] = pieces(keyed, info.width, info.height);
  if (!panel || !tail || tail.size < 2000) throw new Error('expected a panel and a tail');
  const cut = async (box, height) => sharp(keyed, { raw: info })
    .extract({ left: box.left, top: box.top, width: box.right - box.left + 1, height: box.bottom - box.top + 1 })
    .resize({ height, kernel: 'lanczos3' }).png().toBuffer({ resolveWithObject: true });
  const scale = PANEL_HEIGHT / (panel.bottom - panel.top + 1);
  const a = await cut(panel, PANEL_HEIGHT);
  const b = await cut(tail, Math.max(8, Math.round((tail.bottom - tail.top + 1) * scale)));
  const gap = 4, width = a.info.width + gap + b.info.width, height = Math.max(a.info.height, b.info.height);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  await sharp({ create: { width, height, channels: 4, background: '#00000000' } })
    .composite([{ input: a.data, left: 0, top: 0 }, { input: b.data, left: a.info.width + gap, top: 0 }])
    .webp({ quality: 92, alphaQuality: 100, effort: 6 }).toFile(`${OUT}.webp`);
  // Corners (with their crescent ornaments) stay unstretched in the NineSlice.
  const corner = Math.round(PANEL_HEIGHT * .36);
  const json = {
    frames: {
      panel: { frame: { x: 0, y: 0, w: a.info.width, h: a.info.height }, rotated: false, trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: a.info.width, h: a.info.height }, sourceSize: { w: a.info.width, h: a.info.height } },
      tail: { frame: { x: a.info.width + gap, y: 0, w: b.info.width, h: b.info.height }, rotated: false, trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: b.info.width, h: b.info.height }, sourceSize: { w: b.info.width, h: b.info.height } },
    },
    meta: { image: 'quip-bubble.webp', size: { w: width, h: height }, scale: '1', slice: { left: corner, right: corner, top: corner, bottom: corner } },
  };
  fs.writeFileSync(`${OUT}.json`, `${JSON.stringify(json, null, 1)}\n`);
  await sharp({ create: { width: width + 40, height: height + 40, channels: 4, background: '#3a4048' } })
    .composite([{ input: fs.readFileSync(`${OUT}.webp`), left: 20, top: 20 }]).png().toFile(path.join(UI_WORK, 'quip-bubble-qa.png'));
  console.log(`packed ${width}x${height}: panel ${a.info.width}x${a.info.height}, tail ${b.info.width}x${b.info.height}, corner ${corner}`);
}

if (process.argv.includes('--draw')) await draw();
if (process.argv.includes('--build')) await build();
