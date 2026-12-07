// Renders mannequin pose guides from real gait keyframes, seen from the game camera.
// The guides are reference images for the image model: they fix timing, limb
// placement and scale so every frame of a cycle is drawn in a believable pose.
//
// node scripts/art/pose-guides.mjs --anim run --dir E --out <file.png>
import sharp from 'sharp';

const ELEVATION = 35 * Math.PI / 180;            // game camera above the ground
const GRID = { cols: 4, rows: 2, cell: [384, 512] };
const H = 470;                                    // standing height in px before projection
const BASELINE = 480;                             // ground line inside a cell
const YAW = { S: 90, SE: 45, E: 0, NE: -45, N: -90 }; // degrees; 0 = facing screen right, 90 = facing the viewer

const rad = (d) => d * Math.PI / 180;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (v, s) => [v[0] * s, v[1] * s, v[2] * s];

// Cyclic cubic (Catmull-Rom) interpolation through [phase, value] keys.
function curve(keys) {
  return (phase) => {
    const p = ((phase % 1) + 1) % 1;
    let i = keys.findIndex(([t], k) => p >= t && p < (keys[k + 1]?.[0] ?? 1 + keys[0][0]));
    if (i < 0) i = keys.length - 1;
    const at = (k) => keys[(k + keys.length) % keys.length];
    const t0 = at(i)[0], t1 = i + 1 < keys.length ? at(i + 1)[0] : at(0)[0] + 1;
    const u = (p - t0) / (t1 - t0);
    const [a, b, c, d] = [at(i - 1)[1], at(i)[1], at(i + 1)[1], at(i + 2)[1]];
    return 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
  };
}

// Running gait for one leg (phase 0 = foot strike), degrees. Hip: + = thigh forward.
// Knee: + = bent. Values follow published sagittal-plane running kinematics.
const RUN = {
  hip: curve([[0, 28], [0.15, 8], [0.35, -18], [0.5, 5], [0.7, 48], [0.88, 36]]),
  knee: curve([[0, 22], [0.15, 44], [0.35, 18], [0.55, 105], [0.72, 88], [0.9, 30]]),
  flight: curve([[0, 0], [0.15, 0], [0.32, 0], [0.42, 0.03], [0.5, 0], [0.65, 0], [0.82, 0], [0.92, 0.03]]),
  lean: 9,
};
const IDLE = { breathe: curve([[0, 0], [0.5, 1]]) };

const BODY = { hipY: 0.53, spine: 0.3, neck: 0.06, head: 0.065, shoulder: 0.11, hip: 0.075,
  upperArm: 0.17, foreArm: 0.15, thigh: 0.245, shin: 0.245, foot: 0.08 };

function skeleton(anim, phase, yawDeg) {
  const yaw = rad(yawDeg);
  const fwd = [Math.cos(yaw), 0, Math.sin(yaw)];
  const up = [0, 1, 0];
  const left = [Math.sin(yaw), 0, -Math.cos(yaw)];     // the character's own left
  const dir = (fwdAmt, upAmt, sideAmt = 0) => add(add(mul(fwd, fwdAmt), mul(up, upAmt)), mul(left, sideAmt));
  const leg = (side, ph) => {
    const a = rad(anim === 'run' ? RUN.hip(ph) : 2), k = rad(anim === 'run' ? RUN.knee(ph) : 8), s = a - k;
    const hip = mul(dir(0, 0, side * BODY.hip), H);
    const knee = add(hip, mul(dir(Math.sin(a), -Math.cos(a)), BODY.thigh * H));
    const ankle = add(knee, mul(dir(Math.sin(s), -Math.cos(s)), BODY.shin * H));
    const toe = add(ankle, mul(dir(Math.cos(s), Math.sin(s) * 0.4), BODY.foot * H));
    return { hip, knee, ankle, toe };
  };
  const right = leg(-1, phase), leftLeg = leg(1, phase + 0.5);
  const drop = Math.max(-Math.min(right.ankle[1], right.toe[1]), -Math.min(leftLeg.ankle[1], leftLeg.toe[1]));
  const lift = anim === 'run' ? RUN.flight(phase) * H : 0;
  const breath = anim === 'idle' ? IDLE.breathe(phase) * 0.008 * H : 0;
  const pelvis = [0, drop + lift - breath * 0.5, 0];
  const lean = rad(anim === 'run' ? RUN.lean : 2);
  const chest = add(pelvis, mul(dir(Math.sin(lean), Math.cos(lean)), BODY.spine * H + breath));
  const neck = add(chest, mul(dir(Math.sin(lean) * 0.5, 1), BODY.neck * H));
  const head = add(neck, mul(up, BODY.head * H * 1.1));
  // Both hands hold the (separately drawn) weapon in front of the chest.
  const arm = (side) => {
    const shoulder = add(chest, mul(dir(0, -0.02, side * BODY.shoulder), H));
    const grip = add(chest, mul(dir(0.27, -0.06, side * 0.015), H));
    const mid = add(mul(add(shoulder, grip), 0.5), mul(dir(-0.02, -0.05, side * 0.05), H));
    return { shoulder, elbow: mid, hand: grip };
  };
  const shift = (j) => add(j, pelvis);
  const place = (l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, shift(v)]));
  return { pelvis, chest, neck, head, nose: add(head, mul(fwd, BODY.head * H * 1.1)),
    legs: [place(right), place(leftLeg)], arms: [arm(-1), arm(1)] };
}

function project([x, y, z]) {
  return { x, y: -(y * Math.cos(ELEVATION) - z * Math.sin(ELEVATION)), depth: y * Math.sin(ELEVATION) + z * Math.cos(ELEVATION) };
}

function svgFrame(sk, ox, oy) {
  const p = (v) => { const q = project(v); return { x: ox + q.x, y: oy + q.y, d: q.depth }; };
  const bone = (a, b, w, color) => { const A = p(a), B = p(b); return { d: (A.d + B.d) / 2,
    s: `<line x1="${A.x.toFixed(1)}" y1="${A.y.toFixed(1)}" x2="${B.x.toFixed(1)}" y2="${B.y.toFixed(1)}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>` }; };
  const parts = [];
  const sides = [['#1f6fd1', '#0d3b73'], ['#e8731c', '#8a3f08']];
  sk.legs.forEach((l, i) => { const [c] = sides[i];
    parts.push(bone(l.hip, l.knee, 26, c), bone(l.knee, l.ankle, 22, c), bone(l.ankle, l.toe, 16, sides[i][1])); });
  sk.arms.forEach((a, i) => { const [c] = sides[i];
    parts.push(bone(a.shoulder, a.elbow, 18, c), bone(a.elbow, a.hand, 15, c)); });
  parts.push(bone(sk.pelvis, sk.chest, 46, '#5b5f6b'), bone(sk.chest, sk.neck, 18, '#5b5f6b'));
  const hd = p(sk.head), ns = p(sk.nose);
  parts.push({ d: hd.d, s: `<circle cx="${hd.x}" cy="${hd.y}" r="${BODY.head * H}" fill="#9aa0ad"/><line x1="${hd.x}" y1="${hd.y}" x2="${ns.x}" y2="${ns.y}" stroke="#222" stroke-width="7" stroke-linecap="round"/>` });
  sk.arms.forEach((a) => { const h = p(a.hand); parts.push({ d: h.d + 1, s: `<circle cx="${h.x}" cy="${h.y}" r="10" fill="#222"/>` }); });
  return parts.sort((a, b) => a.d - b.d).map((q) => q.s).join('');
}

export async function renderGuide({ anim = 'run', dir = 'E', frames = 8, out }) {
  const [cw, ch] = GRID.cell;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cw * GRID.cols}" height="${ch * GRID.rows}"><rect width="100%" height="100%" fill="#ffffff"/>`;
  for (let i = 0; i < frames; i++) {
    const sk = skeleton(anim, i / frames, YAW[dir]);
    const ox = (i % GRID.cols) * cw + cw / 2, oy = Math.floor(i / GRID.cols) * ch + BASELINE;
    svg += `<ellipse cx="${ox}" cy="${oy}" rx="80" ry="14" fill="#e3e5ea"/>` + svgFrame(sk, ox, oy);
    svg += `<text x="${ox - cw / 2 + 14}" y="${oy - BASELINE + 34}" font-family="Arial" font-size="26" fill="#b8bcc6">${i + 1}</text>`;
  }
  await sharp(Buffer.from(svg + '</svg>')).png().toFile(out);
  return out;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const out = await renderGuide({ anim: arg('anim', 'run'), dir: arg('dir', 'E'), frames: Number(arg('frames', 8)), out: arg('out', 'pose-guide.png') });
  console.log(out);
}
