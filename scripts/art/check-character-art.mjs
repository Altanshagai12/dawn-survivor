// Checks a built character atlas (assets/characters/<id>) frame by frame:
// every animation frame is present and inside its frame, feet stand on the ground
// line, nothing is left of the green screen, every weapon hand sits on the art,
// the hero keeps the original on-screen size, and the texture fits the budget.
//
// node scripts/art/check-character-art.mjs [id ...]   (exit code 1 on problems)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { RIGS } from './creature-guide.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REQUIRED = { idle: 5, run: 5, hurt: 5, death: 1, victory: 1 };
const MAX_TEXTURE = [2048, 2560];
const FIGURE_RATIO = [.83, .93];          // standing hero height / frame height (original: 159 / 181)
const PLANTED_SPREAD = 4;                 // px the feet may move within a planted animation

export async function checkCharacterArt(id) {
  const dir = path.join(ROOT, 'assets', 'characters', id);
  const problems = [];
  const fail = (message) => problems.push(`${id}: ${message}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const atlas = JSON.parse(fs.readFileSync(path.join(dir, 'atlas.json'), 'utf8'));
  const { data, info } = await sharp(path.join(dir, 'atlas.webp')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { frameWidth: FW, frameHeight: FH, baseline } = manifest;
  if (info.width !== atlas.meta.size.w || info.height !== atlas.meta.size.h) fail('atlas size differs from its frame data');
  if (info.width > MAX_TEXTURE[0] || info.height > MAX_TEXTURE[1]) fail(`atlas ${info.width}x${info.height} is over budget`);
  const alpha = (x, y) => (x < 0 || y < 0 || x >= info.width || y >= info.height ? 0 : data[(y * info.width + x) * 4 + 3]);

  for (const [anim, count] of Object.entries(REQUIRED)) {
    const spec = manifest.anims[anim];
    if (!spec) { fail(`missing animation ${anim}`); continue; }
    if (spec.dirs.length !== count) fail(`${anim} has ${spec.dirs.length} directions, expected ${count}`);
    for (const d of spec.dirs) {
      const bottoms = [];
      for (let i = 0; i < spec.frames; i++) {
        const name = `${anim}-${d}-${i}`;
        const frame = atlas.frames[name];
        if (!frame) { fail(`missing frame ${name}`); continue; }
        const { frame: r, spriteSourceSize: s, sourceSize } = frame;
        if (sourceSize.w !== FW || sourceSize.h !== FH) fail(`${name}: frame size ${sourceSize.w}x${sourceSize.h}`);
        if (s.x < 0 || s.y < 0 || s.x + s.w > FW || s.y + s.h > FH) fail(`${name}: art outside its frame`);
        if (r.x < 0 || r.y < 0 || r.x + r.w > info.width || r.y + r.h > info.height) fail(`${name}: outside the atlas`);
        let green = 0, bottom = -1;
        for (let y = 0; y < r.h; y++) {
          let solid = 0;
          for (let x = 0; x < r.w; x++) {
            const p = ((r.y + y) * info.width + r.x + x) * 4;
            const [cr, cg, cb, ca] = data.subarray(p, p + 4);
            if (ca >= 128) solid++;
            if (ca >= 64 && cg > 150 && cg - Math.max(cr, cb) > 60) green++;
          }
          if (solid >= 3) bottom = s.y + y;
        }
        if (green > 0) fail(`${name}: ${green} green-screen pixels left`);
        bottoms.push(bottom);
        const low = anim === 'run' ? baseline - 26 : baseline - 7;
        if (bottom < low || bottom > baseline + 3) fail(`${name}: feet at ${bottom}, ground line ${baseline}`);
        if (anim === 'idle' && i === 0) {
          const ratio = (bottom - s.y) / FH;
          if (ratio < FIGURE_RATIO[0] || ratio > FIGURE_RATIO[1]) fail(`${name}: hero is ${ratio.toFixed(3)} of the frame height`);
        }
        if (!Object.hasOwn(manifest.hands, name)) { fail(`${name}: no weapon hand entry`); continue; }
        const hand = manifest.hands[name];
        if (hand === null) continue;
        const [hx, hy, mode] = hand;
        if (!['grip', 'right'].includes(mode)) fail(`${name}: unknown weapon mode ${mode}`);
        let onArt = false;
        for (let oy = -2; oy <= 2 && !onArt; oy++) for (let ox = -2; ox <= 2; ox++) {
          if (alpha(r.x + hx - s.x + ox, r.y + hy - s.y + oy) >= 128) { onArt = true; break; }
        }
        if (!onArt) fail(`${name}: weapon hand (${hx}, ${hy}) is off the art`);
      }
      if (['idle', 'hurt', 'victory'].includes(anim) && bottoms.length) {
        const spread = Math.max(...bottoms) - Math.min(...bottoms);
        if (spread > PLANTED_SPREAD) fail(`${anim}-${d}: planted feet move ${spread}px`);
      }
    }
  }
  return problems;
}

// Creatures: every animation their rig defines, each frame inside its frame with no
// green screen left, the drawn body as tall as the manifest says (that sets its game
// size), a walker's feet on the ground line, and the texture inside its budget.
const CREATURE_TEXTURE = { enemy: 2048 * 2048, boss: 4096 * 3072 };
const FIGURE_TOLERANCE = .12;

export async function checkCreatureArt(id) {
  const dir = path.join(ROOT, 'assets', 'characters', id);
  const problems = [];
  const fail = (message) => problems.push(`${id}: ${message}`);
  const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'art', 'specs', 'characters.json'), 'utf8')).characters[id];
  const rig = RIGS[spec.rig];
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const atlas = JSON.parse(fs.readFileSync(path.join(dir, 'atlas.json'), 'utf8'));
  const { data, info } = await sharp(path.join(dir, 'atlas.webp')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { frameWidth: FW, frameHeight: FH, baseline, figureHeight } = manifest;
  if (info.width !== atlas.meta.size.w || info.height !== atlas.meta.size.h) fail('atlas size differs from its frame data');
  const budget = spec.boss ? CREATURE_TEXTURE.boss : CREATURE_TEXTURE.enemy;
  if (info.width * info.height > budget) fail(`atlas ${info.width}x${info.height} is over the ${spec.boss ? 'boss' : 'enemy'} budget`);
  const heights = [];
  for (const [anim, want] of Object.entries(rig.anims)) {
    const have = manifest.anims[anim];
    if (!have) { fail(`missing animation ${anim}`); continue; }
    if (have.frames !== want.frames || have.fps !== want.fps || have.loop !== want.loop) fail(`${anim}: timing differs from the rig`);
    if (have.dirs.join() !== want.dirs.join()) fail(`${anim}: directions ${have.dirs} instead of ${want.dirs}`);
    for (const d of want.dirs) for (let i = 0; i < want.frames; i++) {
      const name = `${anim}-${d}-${i}`;
      const frame = atlas.frames[name];
      if (!frame) { fail(`missing frame ${name}`); continue; }
      const { frame: r, spriteSourceSize: s, sourceSize } = frame;
      if (sourceSize.w !== FW || sourceSize.h !== FH) fail(`${name}: frame size ${sourceSize.w}x${sourceSize.h}`);
      if (s.x < 0 || s.y < 0 || s.x + s.w > FW || s.y + s.h > FH) fail(`${name}: art outside its frame`);
      if (r.x < 0 || r.y < 0 || r.x + r.w > info.width || r.y + r.h > info.height) { fail(`${name}: outside the atlas`); continue; }
      let green = 0, top = -1, bottom = -1;
      for (let y = 0; y < r.h; y++) {
        let solid = 0;
        for (let x = 0; x < r.w; x++) {
          const p = ((r.y + y) * info.width + r.x + x) * 4;
          const [cr, cg, cb, ca] = data.subarray(p, p + 4);
          if (ca >= 128) solid++;
          if (ca >= 64 && cg > 150 && cg - Math.max(cr, cb) > 60) green++;
        }
        if (solid >= 3) { if (top < 0) top = s.y + y; bottom = s.y + y; }
      }
      if (green > 0) fail(`${name}: ${green} green-screen pixels left`);
      if (anim !== 'move') continue;
      heights.push(bottom - top);
      // Seen from the front or back, a leg reaching toward or away from the camera
      // lands lower on screen than the ground line under the body, so N and S allow more.
      const reach = d === 'N' || d === 'S' ? .2 : .16;
      const low = baseline - .25 * figureHeight, high = baseline + reach * figureHeight;
      if (!rig.hover && (bottom < low || bottom > high)) fail(`${name}: feet at ${bottom}, ground line ${baseline}`);
    }
  }
  heights.sort((a, b) => a - b);
  const typical = heights[heights.length >> 1];
  if (Math.abs(typical - figureHeight) > figureHeight * FIGURE_TOLERANCE) fail(`move art is ${typical}px tall, manifest says ${figureHeight}`);
  return problems;
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const ids = process.argv.slice(2);
  const all = ids.length ? ids : fs.readdirSync(path.join(ROOT, 'assets', 'characters'));
  let problems = [];
  for (const id of all) {
    const kind = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'characters', id, 'manifest.json'), 'utf8')).kind;
    problems = problems.concat(await (kind === 'creature' ? checkCreatureArt(id) : checkCharacterArt(id)));
  }
  console.log(problems.length ? problems.join('\n') : `ok: ${all.join(', ')}`);
  process.exitCode = problems.length ? 1 : 0;
}
