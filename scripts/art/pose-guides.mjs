// Renders mannequin pose guides from real motion keyframes, seen from the game camera.
// The guides are reference images for the image model: they fix timing, limb
// placement and scale so every frame of a cycle is drawn in a believable pose.
//
// node scripts/art/pose-guides.mjs --anim run --dir E --out <file.png> [--scale 1]
import sharp from 'sharp';
import { poseAt, ANIMS } from './pose-library.mjs';

const ELEVATION = 35 * Math.PI / 180;            // game camera above the ground
export const GRID = { cols: 4, rows: 2, cell: [384, 512], baseline: 480 };
export const H0 = 470;                                   // standing height in px before projection
export const YAW = { S: 90, SE: 45, E: 0, NE: -45, N: -90 }; // 0 = facing screen right, 90 = facing the viewer
export const BODY = { hipY: 0.53, spine: 0.3, neck: 0.06, head: 0.065, shoulder: 0.11, hip: 0.075,
  upperArm: 0.17, foreArm: 0.15, thigh: 0.245, shin: 0.245, foot: 0.08 };

const rad = (d) => d * Math.PI / 180;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (v, s) => [v[0] * s, v[1] * s, v[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (v) => Math.sqrt(dot(v, v));
const unit = (v) => mul(v, 1 / (len(v) || 1));

// Two-bone IK: elbow/knee position bending toward the pole direction.
function ik(root, target, a, b, pole) {
  const d = Math.min(len(sub(target, root)), a + b - 0.01);
  const u = unit(sub(target, root));
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const p = unit(sub(pole, mul(u, dot(pole, u))));
  return add(add(root, mul(u, x)), mul(p, h));
}

export function skeleton(pose, yawDeg, H = H0) {
  const yaw = rad(yawDeg);
  const F = [Math.cos(yaw), 0, Math.sin(yaw)], U = [0, 1, 0], L = [Math.sin(yaw), 0, -Math.cos(yaw)];
  const body = (f, u, s = 0) => add(add(mul(F, f), mul(U, u)), mul(L, s));
  const tilt = (f, u, deg) => { const c = Math.cos(rad(deg)), s = Math.sin(rad(deg)); return [f * c + u * s, u * c - f * s]; };
  const leg = (side, [hipDeg, kneeDeg], spread = 0) => {
    const a = rad(hipDeg), s = a - rad(kneeDeg);
    const hip = mul(body(0, 0, side * (BODY.hip + spread)), H);
    const knee = add(hip, mul(body(Math.sin(a), -Math.cos(a)), BODY.thigh * H));
    const ankle = add(knee, mul(body(Math.sin(s), -Math.cos(s)), BODY.shin * H));
    const toe = add(ankle, mul(body(Math.cos(s), Math.sin(s) * 0.4), BODY.foot * H));
    return { hip, knee, ankle, toe };
  };
  const legs = [leg(-1, pose.legs[0], pose.spread), leg(1, pose.legs[1], pose.spread)];
  // Torso, arms and head in the body frame, leaned by pose.lean (+ = forward).
  const [cf, cu] = tilt(0, BODY.spine + (pose.chestRise || 0), pose.lean);
  const chest = mul(body(cf, cu), H);
  const [nf, nu] = tilt(0, BODY.spine + BODY.neck, pose.lean + (pose.headTilt || 0) * 0.3);
  const neck = mul(body(nf, nu), H);
  const [hf, hu] = tilt(0, BODY.neck + BODY.head * 1.1, pose.lean + (pose.headTilt || 0));
  const head = add(neck, mul(body(hf, hu), H));
  const nose = add(head, mul(body(...tilt(1, 0, pose.lean + (pose.headTilt || 0))), BODY.head * H * 1.1));
  const hand = (target) => { const [f, u] = tilt(target[0], target[1], pose.lean); return add(chest, mul(body(f, u, target[2]), H)); };
  const arms = [-1, 1].map((side, i) => {
    const shoulder = add(chest, mul(body(0, -0.02, side * BODY.shoulder), H));
    const target = pose.grip ? [pose.grip[0], pose.grip[1], side * 0.015] : (i === 0 ? pose.rHand : pose.lHand);
    const h = hand(target);
    const elbow = ik(shoulder, h, BODY.upperArm * H, BODY.foreArm * H, body(-0.4, -1, side * 0.8));
    return { shoulder, elbow, hand: h };
  });
  let joints = { pelvis: [0, 0, 0], chest, neck, head, nose, legs, arms };
  // Whole-body pitch about the ground (falling), then put the lowest point on the ground.
  const pitch = rad(pose.pitch || 0);
  const map = (fn) => {
    const go = (v) => Array.isArray(v) && typeof v[0] === 'number' ? fn(v) : Array.isArray(v) ? v.map(go)
      : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, go(x)]));
    joints = go(joints);
  };
  if (pitch) map((v) => { const f = dot(v, F), u = dot(v, U), s = dot(v, L);
    return body(f * Math.cos(pitch) + u * Math.sin(pitch), u * Math.cos(pitch) - f * Math.sin(pitch), s); });
  let low = Infinity;
  map((v) => { low = Math.min(low, v[1]); return v; });
  const lift = (pose.lift || 0) * H;
  map((v) => add(v, [0, -low + lift, 0]));
  return { ...joints, weapon: pose.weapon ?? 'grip' };
}

export function project([x, y, z]) {
  return { x, y: -(y * Math.cos(ELEVATION) - z * Math.sin(ELEVATION)), depth: y * Math.sin(ELEVATION) + z * Math.cos(ELEVATION) };
}

function svgFrame(sk, ox, oy, H) {
  const w = (n) => n * H / H0;
  const p = (v) => { const q = project(v); return { x: ox + q.x, y: oy + q.y, d: q.depth }; };
  const bone = (a, b, width, color) => { const A = p(a), B = p(b); return { d: (A.d + B.d) / 2,
    s: `<line x1="${A.x.toFixed(1)}" y1="${A.y.toFixed(1)}" x2="${B.x.toFixed(1)}" y2="${B.y.toFixed(1)}" stroke="${color}" stroke-width="${w(width)}" stroke-linecap="round"/>` }; };
  const parts = [];
  const sides = [['#1f6fd1', '#0d3b73'], ['#e8731c', '#8a3f08']];
  sk.legs.forEach((l, i) => parts.push(bone(l.hip, l.knee, 26, sides[i][0]), bone(l.knee, l.ankle, 22, sides[i][0]), bone(l.ankle, l.toe, 16, sides[i][1])));
  sk.arms.forEach((a, i) => parts.push(bone(a.shoulder, a.elbow, 18, sides[i][0]), bone(a.elbow, a.hand, 15, sides[i][0])));
  // The neck runs up to the bottom of the head so a tilted or fallen head stays attached.
  const chin = add(sk.head, mul(unit(sub(sk.neck, sk.head)), BODY.head * H * 0.85));
  parts.push(bone(sk.pelvis, sk.chest, 46, '#5b5f6b'), bone(sk.chest, sk.neck, 18, '#5b5f6b'), bone(sk.neck, chin, 16, '#5b5f6b'));
  const hd = p(sk.head), ns = p(sk.nose);
  parts.push({ d: hd.d, s: `<circle cx="${hd.x}" cy="${hd.y}" r="${BODY.head * H}" fill="#9aa0ad"/><line x1="${hd.x}" y1="${hd.y}" x2="${ns.x}" y2="${ns.y}" stroke="#222" stroke-width="${w(7)}" stroke-linecap="round"/>` });
  sk.arms.forEach((a) => { const h = p(a.hand); parts.push({ d: h.d + 1, s: `<circle cx="${h.x}" cy="${h.y}" r="${w(10)}" fill="#222"/>` }); });
  return parts.sort((a, b) => a.d - b.d).map((q) => q.s).join('');
}

// Screen position of the weapon hand (right hand, or the shared grip) inside a cell.
export function handPoint(anim, dir, frame, scale = 1) {
  const H = H0 * scale;
  const sk = skeleton(poseAt(anim, frame), YAW[dir], H);
  const hand = sk.weapon === 'grip' ? mul(add(sk.arms[0].hand, sk.arms[1].hand), 0.5) : sk.arms[0].hand;
  const q = project(hand);
  return { x: GRID.cell[0] / 2 + q.x, y: GRID.baseline + q.y, weapon: sk.weapon };
}

// Where the guide puts things in one frame, in cell pixels relative to the ground anchor
// (cell centre, baseline): lowest point, top of the head, head centre, feet centre.
export function guideFacts(anim, dir, frame) {
  const scale = ANIMS[anim].scale ?? 1, H = H0 * scale;
  const sk = skeleton(poseAt(anim, frame), YAW[dir], H);
  const pts = [sk.pelvis, sk.chest, sk.neck, sk.nose, ...sk.legs.flatMap((l) => [l.hip, l.knee, l.ankle, l.toe]),
    ...sk.arms.flatMap((a) => [a.shoulder, a.elbow, a.hand])].map(project);
  const head = project(sk.head), r = BODY.head * H;
  const feet = sk.legs.flatMap((l) => [l.ankle, l.toe]).map(project);
  return {
    bottom: Math.max(...pts.map((p) => p.y), head.y + r),
    top: Math.min(...pts.map((p) => p.y), head.y - r),
    headX: head.x,
    feetX: feet.reduce((s, p) => s + p.x, 0) / feet.length,
    weapon: sk.weapon,
  };
}

export async function renderGuide({ anim = 'run', dir = 'E', out, scale = ANIMS[anim]?.scale ?? 1 }) {
  const [cw, ch] = GRID.cell, H = H0 * scale;
  const frames = ANIMS[anim].frames;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cw * GRID.cols}" height="${ch * GRID.rows}"><rect width="100%" height="100%" fill="#ffffff"/>`;
  for (let i = 0; i < frames; i++) {
    const sk = skeleton(poseAt(anim, i), YAW[dir], H);
    const ox = (i % GRID.cols) * cw + cw / 2, oy = Math.floor(i / GRID.cols) * ch + GRID.baseline;
    svg += `<ellipse cx="${ox}" cy="${oy}" rx="${80 * scale}" ry="14" fill="#e3e5ea"/>` + svgFrame(sk, ox, oy, H);
    svg += `<text x="${ox - cw / 2 + 14}" y="${oy - GRID.baseline + 34}" font-family="Arial" font-size="26" fill="#b8bcc6">${i + 1}</text>`;
  }
  await sharp(Buffer.from(svg + '</svg>')).png().toFile(out);
  return out;
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const anim = arg('anim', 'run');
  console.log(await renderGuide({ anim, dir: arg('dir', 'E'), out: arg('out', 'pose-guide.png'), scale: Number(arg('scale', ANIMS[anim].scale ?? 1)) }));
}
