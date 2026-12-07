// Draws a character's design sheet (three views on green) with the Codex image
// model, from its current in-game look and an approved design of the same style.
// The chosen picture becomes art/refs/<char>-design.webp and anchors every
// animation sheet of that character.
//
// node scripts/art/codex-design.mjs --char diamond [--char eye ...] [--takes 1] [--jobs 4]
// Pictures land in <workDir>/<char>/design/take-<n>.png (existing takes are kept).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { SPEC, WORK, checkSheet, codexBin, runCodex } from './codex-sheet.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HERO_STYLE_REF = 'art/refs/shana-design.webp';
const CREATURE_STYLE_REF = 'art/refs/creature-style.webp';
const STRIP_ROWS = [4, 3, 2, 1, 0];          // S, SE, E, NE, N rows of the old 8-direction atlases

// The old atlas seen from five angles, enlarged, so the model sees the current look.
async function legacyStrip(char, out) {
  const { file, frame: [w, h] } = SPEC.characters[char].legacy;
  const k = 3;
  const tiles = await Promise.all(STRIP_ROWS.map((row) => sharp(path.join(ROOT, file))
    .extract({ left: 0, top: row * h, width: w, height: h }).resize(w * k, h * k, { kernel: 'lanczos3' }).png().toBuffer()));
  await sharp({ create: { width: w * k * tiles.length, height: h * k, channels: 4, background: '#808890' } })
    .composite(tiles.map((input, i) => ({ input, left: i * w * k, top: 0 }))).png().toFile(out);
  return out;
}

const VIEWS = {
  hero: 'Show the SAME hero three times side by side, full body, all at the same scale, empty hands (no weapon at all), seen from a game camera about 35 degrees above the ground: (1) facing the camera three-quarter, idle ready stance; (2) running to the right in mid-stride with a natural run pose; (3) back view.',
  creature: 'Show the SAME creature three times side by side, all at the same scale, seen from a game camera about 35 degrees above the ground: (1) facing the camera three-quarter (front view); (2) moving to the right, side view; (3) seen from behind, three-quarter back view.',
};

export function designPrompt(char, outName, images) {
  const c = SPEC.characters[char];
  const who = c.kind === 'hero' ? 'hero' : 'creature';
  const lines = [
    `Use your built-in image generation tool to create ONE image, then copy the generated PNG into the current working directory as ${outName} (do not write any other files).`,
    '',
    `${images.length} images are attached.`,
  ];
  images.forEach((img, i) => lines.push(`Image ${i + 1}: ${img.about}`));
  lines.push('',
    `Image brief: ${c.kind === 'hero' ? 'character' : c.boss ? 'boss' : 'creature'} design sheet for a dark-fantasy top-down survivor game. Redraw this ${who} as a premium high-end anime game sprite in exactly the style of the approved design: ${c.style}, readable silhouette at small size.`,
    `The ${who}: ${c.look}.`,
    `Keep its identity from the current version (same concept, outfit or body shapes, and colours), but make every detail clean, deliberate and beautiful.`,
    ...(c.boss ? ['It is a boss: huge, imposing and menacing, but drawn whole and fully inside the picture with clear space around it.'] : []),
    VIEWS[c.kind],
    'Flat pure #00FF00 green background, no ground, no shadow, no text, no labels, no frames. Landscape 1536x1024.');
  return lines.join('\n');
}

async function prepareImages(char, inputs) {
  const c = SPEC.characters[char];
  const images = [];
  const add = async (src, name, about) => {
    const out = path.join(inputs, name);
    await sharp(path.join(ROOT, src)).png().toFile(out);
    images.push({ file: out, about });
  };
  if (c.designFrom) await add(c.designFrom, 'approved.png', 'the APPROVED redesign of this exact creature. Keep it exactly: same body, spikes, legs, eyes, colours and style; only add the views asked for below.');
  else {
    if (c.portrait) await add(c.portrait, 'portrait.png', `the CURRENT portrait of this ${c.kind}.`);
    images.push({ file: await legacyStrip(char, path.join(inputs, 'current.png')), about: `the CURRENT in-game look of this ${c.kind === 'hero' ? 'hero' : 'creature'} from five angles (old low-resolution art; take only its identity from it).` });
    const style = c.kind === 'hero' ? HERO_STYLE_REF : CREATURE_STYLE_REF;
    await add(style, 'style.png', `an APPROVED design sheet of ${c.kind === 'hero' ? 'another hero' : 'another creature'} of the same game. Match its art style, rendering, line weight, shading, level of detail${c.kind === 'hero' ? ', body proportions, figure size in the picture' : ''} and three-view layout exactly. Take nothing else from it.`);
  }
  return images;
}

async function drawTake(bin, char, take) {
  const base = path.join(WORK, char, 'design');
  const inputs = path.join(WORK, '_jobs', `${char}-design-${take}`, 'inputs');
  const cwd = path.join(WORK, '_jobs', `${char}-design-${take}`, 'out');
  fs.mkdirSync(inputs, { recursive: true });
  fs.mkdirSync(base, { recursive: true });
  const images = await prepareImages(char, inputs);
  const outName = `${char}-design.png`;
  const prompt = designPrompt(char, outName, images);
  fs.writeFileSync(path.join(inputs, 'prompt.txt'), prompt);
  for (let attempt = 1; attempt <= 2; attempt++) {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.mkdirSync(cwd, { recursive: true });
    const started = Date.now();
    const code = await runCodex(bin, cwd, images.map((i) => i.file), prompt,
      path.join(inputs, `log-${attempt}.txt`), path.join(inputs, `last-${attempt}.txt`));
    const png = fs.readdirSync(cwd).map((f) => path.join(cwd, f)).find((f) => f.endsWith('.png'));
    const problem = png ? await checkSheet(png) : `no picture (codex exit ${code})`;
    const secs = Math.round((Date.now() - started) / 1000);
    if (!problem) {
      const out = path.join(base, `take-${take}.png`);
      fs.copyFileSync(png, out);
      console.log(`ok   ${char} take ${take} (${secs}s)`);
      return out;
    }
    console.log(`fail ${char} take ${take} attempt ${attempt}: ${problem} (${secs}s)`);
  }
  return null;
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const chars = process.argv.flatMap((a, i) => (process.argv[i - 1] === '--char' ? [a] : []));
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const takes = Number(arg('takes', 1));
  const queue = [];
  for (const char of chars) {
    if (!SPEC.characters[char]) throw new Error(`unknown character ${char}`);
    const dir = path.join(WORK, char, 'design');
    const have = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^take-\d+\.png$/.test(f)).length : 0;
    for (let t = have + 1; t <= have + takes; t++) queue.push([char, t]);
  }
  if (process.argv.includes('--dry')) {
    const [char] = queue[0];
    const inputs = path.join(WORK, '_jobs', `${char}-design-dry`, 'inputs');
    fs.mkdirSync(inputs, { recursive: true });
    console.log(designPrompt(char, 'X.png', await prepareImages(char, inputs)));
  } else {
    const bin = codexBin();
    let failed = 0;
    const worker = async () => { for (let j = queue.shift(); j; j = queue.shift()) if (!(await drawTake(bin, ...j))) failed++; };
    await Promise.all(Array.from({ length: Number(arg('jobs', 4)) }, worker));
    console.log(failed ? `${failed} design(s) failed` : 'all designs drawn');
    process.exitCode = failed ? 1 : 0;
  }
}
