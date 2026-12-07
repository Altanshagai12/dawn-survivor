// Draws a character's animation sheets with the Codex image model: one call per
// animation x direction, given the character's design sheet, an approved finished sheet
// (rendering anchor) and the mannequin pose guide. Prompts live in art/specs/characters.json.
//
// node scripts/art/codex-sheet.mjs --char shana [--char hina ...] [--anim run] [--dir E] [--jobs 3] [--force] [--dry]
// Sheets land in <workDir>/<char>/sheets/<anim>-<dir>.png; existing sheets are kept unless --force.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { renderGuide } from './pose-guides.mjs';
import { ANIMS } from './pose-library.mjs';
import { renderCreatureGuide, RIGS } from './creature-guide.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SPEC = JSON.parse(fs.readFileSync(path.join(ROOT, 'art/specs/characters.json'), 'utf8'));
export const WORK = path.resolve(ROOT, SPEC.workDir);
const TIMEOUT_MS = 8 * 60 * 1000;
const ATTEMPTS = 2;

export function codexBin() {
  if (process.env.CODEX_BIN) return process.env.CODEX_BIN;
  const base = path.join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin');
  const found = fs.existsSync(base)
    ? fs.readdirSync(base).map((d) => path.join(base, d, 'codex.exe')).filter((f) => fs.existsSync(f)) : [];
  found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!found.length) throw new Error('codex.exe not found; set CODEX_BIN');
  return found[0];
}

// Frames, speed and directions of one animation of a character.
export function animSpec(char, anim) {
  const c = SPEC.characters[char];
  const spec = c.kind === 'creature' ? RIGS[c.rig]?.anims[anim] : ANIMS[anim];
  if (!spec) throw new Error(`${char} has no animation ${anim}`);
  return spec;
}

export function buildPrompt(hero, anim, dir, outName, withAnchor) {
  if (hero.kind === 'creature') return buildCreaturePrompt(hero, anim, dir, outName, withAnchor);
  const lines = SPEC.anims[anim]?.map((l) => l.replace('{cloth}', hero.cloth || 'the hair and clothes').replace('{victory}', hero.victory || ''));
  if (!lines) throw new Error(`no prompt lines for anim ${anim}`);
  return [
    `Use your built-in image generation tool to create ONE image, then copy the generated PNG into the current working directory as ${outName} (do not write any other files).`,
    '',
    `${withAnchor ? 'Three' : 'Two'} images are attached.`,
    `Image 1 is the approved character design of the hero (${hero.look}). Match this exact style: ${hero.style}.`,
    'Image 2 is a POSE GUIDE: a mannequin in 8 animation frames on a 4 columns x 2 rows grid, read left-to-right then top-to-bottom. Blue limbs are the hero\'s RIGHT arm and leg, orange limbs are the LEFT arm and leg. The black dots are the hands; the short dark line on the head shows where the face points.',
    ...(withAnchor ? ['Image 3 is an approved finished sprite sheet of the same hero. Match its rendering, line weight, colours, level of detail and character size exactly, but take NO poses from it.'] : []),
    '',
    'Draw an 8-frame sprite sheet of the hero from image 1, one frame per grid cell, in exactly the same 4x2 layout and cell positions as image 2:',
    '- copy each mannequin\'s pose exactly: legs, knee bend, torso lean, head angle, arm and hand positions, body height',
    '- the hero is the same size as the mannequin and stands on the same ground line as the grey shadow ellipse in each cell, at the same horizontal position in every cell',
    ...lines.map((l) => `- ${l}`),
    '- the hero is identical in every frame: same face, hair, outfit, colours, proportions and size',
    `- the hero faces ${SPEC.facing[dir]}; camera about 35 degrees above the ground, same as the guide`,
    'Flat pure #00FF00 green background everywhere, no grid lines, no numbers, no shadow, no ground, no text, nothing else in the picture. Landscape 1536x1024.',
  ].join('\n');
}

function buildCreaturePrompt(c, anim, dir, outName, withAnchor) {
  const lines = c.animLines?.[anim];
  if (!lines) throw new Error(`no prompt lines for ${anim}`);
  return [
    `Use your built-in image generation tool to create ONE image, then copy the generated PNG into the current working directory as ${outName} (do not write any other files).`,
    '',
    `${withAnchor ? 'Three' : 'Two'} images are attached.`,
    `Image 1 is the approved design of the creature (${c.look}). Match this exact style: ${c.style}.`,
    'Image 2 is a POSE GUIDE: a simple grey stand-in model of the creature in 8 animation frames on a 4 columns x 2 rows grid, read left-to-right then top-to-bottom. Grey balls are the body and head; the dark dots on the head are the eyes and show where the face points; other dark dots are claws or hooves. Blue limbs are on the creature\'s RIGHT side, orange limbs on its LEFT side; pale grey shapes are wings or a robe. The light grey ellipse is the ground right under the creature.',
    ...(withAnchor ? ['Image 3 is an approved finished sprite sheet of the same creature. Match its rendering, line weight, colours, level of detail and size exactly, but take NO poses from it.'] : []),
    '',
    'Draw an 8-frame sprite sheet of the creature from image 1, one frame per grid cell, in exactly the same 4x2 layout and cell positions as image 2:',
    '- copy each stand-in\'s pose exactly: where the body is and how high above the ground, the body tilt, where every leg, arm, tentacle and wing is, the head direction, the size',
    '- the creature is the same size as the stand-in and sits over the same ground ellipse in each cell, at the same place in every cell',
    ...lines.map((l) => `- ${l}`),
    '- the creature is the same in every frame: same shapes, colours, proportions and size, except where the animation itself changes it',
    `- the creature faces ${SPEC.facing[dir]}; camera about 35 degrees above the ground, same as the guide`,
    'Flat pure #00FF00 green background everywhere, no grid lines, no numbers, no shadow, no ground, no text, nothing else in the picture. Landscape 1536x1024.',
  ].join('\n');
}

// A finished sheet must be a 3:2 picture with a green-screen border.
export async function checkSheet(file) {
  const img = sharp(file);
  const { width, height } = await img.metadata();
  if (!width || Math.abs(width / height - 1.5) > 0.02) return `unexpected size ${width}x${height}`;
  const { data, info } = await img.removeAlpha().resize(96, 64, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let border = 0, green = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (x > 1 && y > 1 && x < info.width - 2 && y < info.height - 2) continue;
    const i = (y * info.width + x) * 3; border++;
    if (data[i + 1] > 180 && data[i] < 110 && data[i + 2] < 110) green++;
  }
  return green / border > 0.9 ? null : `background is not green (${Math.round(100 * green / border)}% of the border)`;
}

export async function runCodex(bin, cwd, images, prompt, logFile, lastFile) {
  const args = ['exec', '--skip-git-repo-check', '-C', cwd, '-s', 'workspace-write', '-o', lastFile, ...images.flatMap((f) => ['-i', f])];
  const log = fs.openSync(logFile, 'w');
  const child = spawn(bin, args, { stdio: ['pipe', log, log], windowsHide: true });
  child.stdin.end(prompt);
  const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
  const code = await new Promise((resolve) => child.on('close', resolve));
  clearTimeout(timer);
  fs.closeSync(log);
  return code;
}

async function runJob(bin, job) {
  const { char, anim, dir, out } = job;
  const hero = SPEC.characters[char];
  const tag = `${char}/${anim}-${dir}`;
  const inputs = path.join(WORK, '_jobs', `${char}-${anim}-${dir}`, 'inputs');
  const cwd = path.join(WORK, '_jobs', `${char}-${anim}-${dir}`, 'out');
  fs.mkdirSync(inputs, { recursive: true });
  const design = path.join(inputs, 'design.png');
  await sharp(path.join(ROOT, hero.design)).png().toFile(design);
  const guide = hero.kind === 'creature'
    ? await renderCreatureGuide({ rig: hero.rig, anim, dir, out: path.join(inputs, 'guide.png') })
    : await renderGuide({ anim, dir, out: path.join(inputs, 'guide.png') });
  const images = [design, guide];
  if (hero.anchor) {
    const anchor = path.join(inputs, 'anchor.png');
    await sharp(path.join(ROOT, hero.anchor)).png().toFile(anchor);
    images.push(anchor);
  }
  const outName = `${anim}-${dir}.png`;
  const prompt = buildPrompt(hero, anim, dir, outName, Boolean(hero.anchor));
  fs.writeFileSync(path.join(inputs, 'prompt.txt'), prompt);
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.mkdirSync(cwd, { recursive: true });
    const started = Date.now();
    const code = await runCodex(bin, cwd, images, prompt, path.join(inputs, `log-${attempt}.txt`), path.join(inputs, `last-${attempt}.txt`));
    const made = path.join(cwd, outName);
    const png = fs.existsSync(made) ? made : fs.readdirSync(cwd).map((f) => path.join(cwd, f)).find((f) => f.endsWith('.png'));
    const problem = png ? await checkSheet(png) : `no picture (codex exit ${code})`;
    const secs = Math.round((Date.now() - started) / 1000);
    if (!problem) {
      if (fs.existsSync(out)) {
        const old = path.join(path.dirname(out), '_old');
        fs.mkdirSync(old, { recursive: true });
        fs.renameSync(out, path.join(old, `${anim}-${dir}-${Date.now()}.png`));
      }
      fs.copyFileSync(png, out);
      console.log(`ok   ${tag} (${secs}s, attempt ${attempt})`);
      return true;
    }
    console.log(`fail ${tag} attempt ${attempt}: ${problem} (${secs}s)`);
  }
  return false;
}

export function plannedJobs(char, { anim, dir, force } = {}) {
  const hero = SPEC.characters[char];
  if (!hero) throw new Error(`unknown character ${char}`);
  const dirOut = path.join(WORK, char, 'sheets');
  return hero.anims.filter((a) => !anim || a === anim).flatMap((a) => animSpec(char, a).dirs
    .filter((d) => !dir || d === dir)
    .map((d) => ({ char, anim: a, dir: d, out: path.join(dirOut, `${a}-${d}.png`) }))
    .filter((j) => force || !fs.existsSync(j.out)));
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const has = (name) => process.argv.includes(`--${name}`);
  // --char may be repeated: every character's sheets share one pool of workers.
  const chars = process.argv.flatMap((v, i) => (process.argv[i - 1] === '--char' ? [v] : []));
  if (!chars.length) chars.push('shana');
  const char = chars[0];
  const jobs = chars.flatMap((c) => plannedJobs(c, { anim: arg('anim'), dir: arg('dir'), force: has('force') }));
  for (const c of chars) fs.mkdirSync(path.join(WORK, c, 'sheets'), { recursive: true });
  console.log(`${jobs.length} sheet(s) to draw for ${chars.join(', ')}`);
  if (has('dry')) {
    for (const j of jobs) console.log(`- ${j.anim}-${j.dir}`);
    if (jobs[0]) console.log(`\n${buildPrompt(SPEC.characters[char], jobs[0].anim, jobs[0].dir, 'X.png', true)}`);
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
