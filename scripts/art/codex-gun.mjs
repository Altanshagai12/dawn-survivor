// Redraws the held guns (4 plain + 8 skins x 4) with the Codex image model, IN PLACE:
// the current 768x384 picture is enlarged 2x onto a green 1536x1024 canvas and the
// model repaints that same gun at the same position, size and angle. The rear-hand
// grip and the muzzle of every paid skin therefore stay where they are;
// build-gun-art.mjs keys the green, puts it back on 768x384 and re-finds the muzzle.
//
// node scripts/art/codex-gun.mjs [--set base|<skinId>] [--weapon revolver] [--jobs 4] [--force] [--dry]
// Pictures land in <workDir>/guns/<set>/<weapon>.png; existing ones are kept unless --force.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { WORK, checkSheet, codexBin, runCodex } from './codex-sheet.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const GUN_WORK = path.join(WORK, 'guns');
export const WEAPON_IDS = Object.freeze(['revolver', 'shotgun', 'crossbow', 'flame']);
const BASE_FILES = Object.freeze({
  revolver: 'assets/ui/weapons/rune-revolver.webp',
  shotgun: 'assets/ui/weapons/grave-shotgun.webp',
  crossbow: 'assets/ui/weapons/night-crossbow.webp',
  flame: 'assets/ui/weapons/ember-cannon.webp',
});
// The current gun of a set: its live 768x384 picture. The redraw replaces it.
export const SKIN_SETS = Object.freeze([
  'shana-astral-warden', 'diamond-bloodmoon-regent', 'scarlett-sunforge-phoenix', 'hina-void-lotus',
  'shana-celestial-dragon-sovereign', 'diamond-obsidian-eclipse-valkyrie',
  'scarlett-prismatic-tempest-seraph', 'hina-nine-tail-chrono-kitsune',
]);
export const GUN_SETS = Object.freeze(['base', ...SKIN_SETS]);
export function liveGunFile(set, weapon) {
  return path.join(ROOT, set === 'base' ? BASE_FILES[weapon] : `assets/skins/premium/weapons/${set}/${weapon}.webp`);
}
// Where the current art keeps its own copy once replaced, so a re-run never redraws a redraw.
export function sourceGunFile(set, weapon) {
  return path.join(GUN_WORK, set, `${weapon}-original.png`);
}

const KINDS = Object.freeze({
  revolver: 'a large ornate revolver (the muzzle is the right end of the barrel)',
  shotgun: 'a shotgun (the muzzle is the right end of the barrels)',
  crossbow: 'a scoped crossbow (the bolt tip at the right end is the muzzle)',
  flame: 'a flame cannon (the wide barrel mouth at the right end is the muzzle)',
});
const MOTIFS = Object.freeze({
  base: 'dark gunmetal, worn wood and leather, small glowing rune details',
  'shana-astral-warden': 'midnight blue and gold, crystal starlight, star charms',
  'diamond-bloodmoon-regent': 'black metal with blood-red glowing cracks, gold, crescent moons',
  'scarlett-sunforge-phoenix': 'white enamel and gold, phoenix feathers and wings, molten orange cores',
  'hina-void-lotus': 'black-violet metal, purple void crystals, lotus shapes, purple tassel',
  'shana-celestial-dragon-sovereign': 'white and jade, gold dragon scales and spines, cyan glow',
  'diamond-obsidian-eclipse-valkyrie': 'black obsidian metal, silver thorns, small pink-magenta eclipse cores',
  'scarlett-prismatic-tempest-seraph': 'white and gold, crystal wings, prismatic blue-violet storm cores',
  'hina-nine-tail-chrono-kitsune': 'navy and black metal, clockwork dials, violet glow, fox-tail tassel',
});

export function gunPrompt(set, weapon, outName) {
  return [
    `Use your built-in image generation tool to create ONE image, then copy the generated PNG into the current working directory as ${outName} (do not write any other files).`,
    '',
    'Two images are attached.',
    `Image 1 is the EDIT TARGET: the current artwork of ${KINDS[weapon]} from a dark-fantasy anime survivor game, on a flat green screen. Its look: ${MOTIFS[set]}.`,
    'Image 2 is an approved character sheet of the same game. Take ONLY its rendering from it: crisp clean dark linework, rich cel shading with soft rim light, clean colour shapes. Do not draw any character.',
    '',
    'Redraw the weapon of image 1 as a premium high-end anime game weapon sprite, IN PLACE:',
    '- exactly the same position, size and angle on the canvas as in image 1: the muzzle, the grip and the stock stay exactly where they are; it points to the right',
    '- the same weapon: same silhouette, parts, proportions, colours and motifs; keep its attached ornaments (tassels, chains, wings, blades, gems, scope)',
    '- every part solid and opaque with a crisp dark outline: no see-through, faded or ghosted parts; metal, wood, gold and gems are clearly told apart even when the weapon is shrunk to 60 pixels wide',
    '- remove loose effects floating around it (smoke, sparks, flames, lightning, glow clouds); the game draws those itself. Small glowing gems or runes on the weapon itself stay.',
    '- the whole weapon stays inside the picture with clear green space around it',
    'Flat pure #00FF00 green background everywhere, no shadow, no text, nothing else in the picture. Landscape 1536x1024.',
  ].join('\n');
}

// The current gun at 2x on the green canvas, in the band the build step crops back out.
export const BAND = Object.freeze({ top: 128, width: 1536, height: 768 });
async function currentOnGreen(set, weapon, out) {
  const original = sourceGunFile(set, weapon);
  if (!fs.existsSync(original)) {
    fs.mkdirSync(path.dirname(original), { recursive: true });
    await sharp(liveGunFile(set, weapon)).png().toFile(original);
  }
  const gun = await sharp(original).resize(BAND.width, BAND.height, { kernel: 'lanczos3' }).png().toBuffer();
  await sharp({ create: { width: 1536, height: 1024, channels: 4, background: '#00ff00' } })
    .composite([{ input: gun, left: 0, top: BAND.top }]).flatten({ background: '#00ff00' }).png().toFile(out);
  return out;
}

async function runJob(bin, { set, weapon, out }) {
  const tag = `${set}/${weapon}`;
  const job = path.join(WORK, '_jobs', `gun-${set}-${weapon}`);
  const inputs = path.join(job, 'inputs'), cwd = path.join(job, 'out');
  fs.mkdirSync(inputs, { recursive: true });
  const images = [await currentOnGreen(set, weapon, path.join(inputs, 'current.png'))];
  const style = path.join(inputs, 'style.png');
  await sharp(path.join(ROOT, 'art/refs/shana-design.webp')).png().toFile(style);
  images.push(style);
  const outName = `${weapon}.png`;
  const prompt = gunPrompt(set, weapon, outName);
  fs.writeFileSync(path.join(inputs, 'prompt.txt'), prompt);
  for (let attempt = 1; attempt <= 2; attempt++) {
    fs.rmSync(cwd, { recursive: true, force: true });
    fs.mkdirSync(cwd, { recursive: true });
    const started = Date.now();
    const code = await runCodex(bin, cwd, images, prompt, path.join(inputs, `log-${attempt}.txt`), path.join(inputs, `last-${attempt}.txt`));
    const made = path.join(cwd, outName);
    const png = fs.existsSync(made) ? made : fs.readdirSync(cwd).map((f) => path.join(cwd, f)).find((f) => f.endsWith('.png'));
    const problem = png ? await checkSheet(png) : `no picture (codex exit ${code})`;
    const secs = Math.round((Date.now() - started) / 1000);
    if (!problem) {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      if (fs.existsSync(out)) fs.renameSync(out, out.replace(/\.png$/, `-old-${Date.now()}.png`));
      fs.copyFileSync(png, out);
      console.log(`ok   ${tag} (${secs}s, attempt ${attempt})`);
      return true;
    }
    console.log(`fail ${tag} attempt ${attempt}: ${problem} (${secs}s)`);
  }
  return false;
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const has = (name) => process.argv.includes(`--${name}`);
  const sets = arg('set') ? [arg('set')] : GUN_SETS;
  const jobs = sets.flatMap((set) => WEAPON_IDS.filter((w) => !arg('weapon') || w === arg('weapon'))
    .map((weapon) => ({ set, weapon, out: path.join(GUN_WORK, set, `${weapon}.png`) })))
    .filter((j) => has('force') || !fs.existsSync(j.out));
  console.log(`${jobs.length} gun(s) to draw`);
  if (has('dry')) {
    for (const j of jobs) console.log(`- ${j.set}/${j.weapon}`);
    if (jobs[0]) console.log(`\n${gunPrompt(jobs[0].set, jobs[0].weapon, 'X.png')}`);
  } else {
    const bin = codexBin();
    const queue = [...jobs];
    let failed = 0;
    const worker = async () => { for (let j = queue.shift(); j; j = queue.shift()) if (!(await runJob(bin, j))) failed++; };
    await Promise.all(Array.from({ length: Number(arg('jobs') || 4) }, worker));
    console.log(failed ? `${failed} gun(s) failed` : 'all guns drawn');
    process.exitCode = failed ? 1 : 0;
  }
}
