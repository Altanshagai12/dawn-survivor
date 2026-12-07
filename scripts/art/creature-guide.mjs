// Draws creature pose guides from simple 3D rigs (creature-rigs.mjs), seen from
// the same game camera and on the same 4x2 grid as the hero mannequin guides.
// A rig describes one frame as parts in body coordinates [forward, up, left]
// (pixels, ground at up = 0): balls, limbs (polylines) and membranes (polygons).
//
// node scripts/art/creature-guide.mjs --rig quadruped --anim move --dir E --out <file.png>
import sharp from 'sharp';
import { GRID, YAW, project } from './pose-guides.mjs';
import { RIGS as ENEMY_RIGS } from './creature-rigs.mjs';
import { BOSS_RIGS } from './creature-rigs-bosses.mjs';

export const RIGS = { ...ENEMY_RIGS, ...BOSS_RIGS };

const TONES = { body: '#5b5f6b', head: '#9aa0ad', right: '#1f6fd1', left: '#e8731c', dark: '#30333a', wing: '#b9bdc7', fx: '#c9a2ff' };
const rad = (d) => d * Math.PI / 180;

// Body coordinates -> world (x right, y up, z toward the viewer) for a facing.
function toWorld(yawDeg) {
  const yaw = rad(yawDeg);
  const F = [Math.cos(yaw), 0, Math.sin(yaw)], L = [Math.sin(yaw), 0, -Math.cos(yaw)];
  return ([f, u, s]) => [F[0] * f + L[0] * s, u, F[2] * f + L[2] * s];
}

// How far above the cell's usual ground line the rig's ground point sits, so legs
// and tentacles reaching toward the camera stay inside the cell (computed over every
// frame of every animation and direction of the rig).
const lifts = new Map();
export function rigLift(rig) {
  if (!lifts.has(rig)) {
    let low = -Infinity;
    for (const [anim, spec] of Object.entries(RIGS[rig].anims)) for (const dir of spec.dirs) {
      for (let i = 0; i < spec.frames; i++) low = Math.max(low, creatureFacts(rig, anim, dir, i).bottom);
    }
    lifts.set(rig, Math.max(0, Math.ceil(low - (GRID.cell[1] - GRID.baseline - 12))));
  }
  return lifts.get(rig);
}

// The ground anchor of a frame in sheet pixels.
export function cellAnchor(rig, frame) {
  return { x: (frame % GRID.cols) * GRID.cell[0] + GRID.cell[0] / 2, y: Math.floor(frame / GRID.cols) * GRID.cell[1] + GRID.baseline - rigLift(rig) };
}

export function rigAnim(rig, anim) {
  const spec = RIGS[rig]?.anims[anim];
  if (!spec) throw new Error(`rig ${rig} has no animation ${anim}`);
  return spec;
}

// The frame's parts, projected into cell pixels around the ground anchor.
export function projectedFrame(rig, anim, dir, frame) {
  const parts = RIGS[rig].pose(anim, frame);
  const world = toWorld(YAW[dir]);
  const p = (v) => project(world(v));
  return parts.map((part) => {
    if (part.kind === 'ball') { const c = p(part.c); return { ...part, x: c.x, y: c.y, d: c.depth }; }
    const pts = part.pts.map(p);
    return { ...part, pts, d: pts.reduce((sum, q) => sum + q.depth, 0) / pts.length + (part.lift || 0) };
  });
}

// Where the guide puts the creature in one frame (cell pixels relative to the
// ground anchor): extents, the centre of its solid body, and the ground point under it.
export function creatureFacts(rig, anim, dir, frame) {
  const parts = projectedFrame(rig, anim, dir, frame).filter((q) => q.tone !== 'fx');
  let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity, cx = 0, cy = 0, mass = 0;
  for (const q of parts) {
    if (q.kind === 'ball') {
      top = Math.min(top, q.y - q.r); bottom = Math.max(bottom, q.y + q.r);
      left = Math.min(left, q.x - q.r); right = Math.max(right, q.x + q.r);
      if (q.tone === 'body' || q.tone === 'head') { const m = q.r * q.r; cx += q.x * m; cy += q.y * m; mass += m; }
    } else for (const pt of q.pts) {
      const half = (q.w || 0) / 2;
      top = Math.min(top, pt.y - half); bottom = Math.max(bottom, pt.y + half);
      left = Math.min(left, pt.x - half); right = Math.max(right, pt.x + half);
    }
  }
  const ground = project(toWorld(YAW[dir])(RIGS[rig].groundPoint?.(anim, frame) ?? [0, 0, 0]));
  return { top, bottom, left, right, coreX: cx / (mass || 1), coreY: cy / (mass || 1), groundX: ground.x, groundY: ground.y };
}

function svgPart(q, ox, oy) {
  const color = TONES[q.tone] || q.tone;
  if (q.kind === 'ball') {
    return `<circle cx="${(ox + q.x).toFixed(1)}" cy="${(oy + q.y).toFixed(1)}" r="${q.r.toFixed(1)}" fill="${color}"${q.tone === 'dark' ? '' : ' stroke="#3a3d45" stroke-width="2"'}/>`;
  }
  const pts = q.pts.map((pt) => `${(ox + pt.x).toFixed(1)},${(oy + pt.y).toFixed(1)}`).join(' ');
  if (q.kind === 'poly') return `<polygon points="${pts}" fill="${color}" fill-opacity="${q.alpha ?? 0.7}" stroke="#555a66" stroke-width="2"/>`;
  return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${q.w}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

export async function renderCreatureGuide({ rig, anim, dir, out }) {
  const [cw, ch] = GRID.cell;
  const { frames } = rigAnim(rig, anim);
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cw * GRID.cols}" height="${ch * GRID.rows}"><rect width="100%" height="100%" fill="#ffffff"/>`;
  for (let i = 0; i < frames; i++) {
    const { x: ox, y: oy } = cellAnchor(rig, i);
    const facts = creatureFacts(rig, anim, dir, i);
    const spread = Math.max(60, (facts.right - facts.left) * 0.42);
    svg += `<ellipse cx="${ox + facts.groundX}" cy="${oy + facts.groundY}" rx="${spread}" ry="${spread * 0.2}" fill="#e3e5ea"/>`;
    svg += projectedFrame(rig, anim, dir, i).sort((a, b) => a.d - b.d).map((q) => svgPart(q, ox, oy)).join('');
    svg += `<text x="${ox - cw / 2 + 14}" y="${Math.floor(i / GRID.cols) * ch + 34}" font-family="Arial" font-size="26" fill="#b8bcc6">${i + 1}</text>`;
  }
  await sharp(Buffer.from(svg + '</svg>')).png().toFile(out);
  return out;
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  console.log(await renderCreatureGuide({ rig: arg('rig', 'crawler'), anim: arg('anim', 'move'), dir: arg('dir', 'E'), out: arg('out', 'creature-guide.png') }));
}
