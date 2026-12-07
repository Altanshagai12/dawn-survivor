// Motion rigs for the enemies and bosses. Each rig returns one frame as parts in
// body coordinates [forward, up, left] in pixels, ground at up = 0 (see
// creature-guide.mjs). Sizes fill the 384x512 guide cell like the hero mannequin.
// Motions follow real gaits: tripod crawl (insects/spiders), hop-waddle, hover with
// trailing tentacles, wing flap, and a rotary gallop for the stag.
const MOVE_DIRS = ['N', 'NE', 'E', 'SE', 'S'];
const rad = (d) => d * Math.PI / 180;
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, k) => a.map((v) => v * k);
const len = (a) => Math.hypot(...a);
const unit = (a) => mul(a, 1 / (len(a) || 1));
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const ball = (c, r, tone = 'body') => ({ kind: 'ball', c, r, tone });
const limb = (pts, w, tone) => ({ kind: 'line', pts, w, tone });
const poly = (pts, tone = 'body', alpha) => ({ kind: 'poly', pts, tone, alpha });
const sideTone = (s) => (s > 0 ? 'left' : 'right');

// Rotate about the left axis through a pivot (+ = front up), then scale about it.
function pitched(v, deg, pivot = [0, 0, 0]) {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg)), [f, u] = [v[0] - pivot[0], v[1] - pivot[1]];
  return [pivot[0] + f * c - u * s, pivot[1] + u * c + f * s, v[2]];
}

// Two-bone IK: the joint bends toward the pole direction.
function ik(root, target, a, b, pole) {
  const d = Math.min(len(sub(target, root)), a + b - 0.01);
  const u = unit(sub(target, root)), x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x));
  const p = unit(sub(pole, mul(u, dot(pole, u))));
  return add(add(root, mul(u, x)), mul(p, h));
}

// Two eyes on the front of a ball.
const eyes = (c, r, size = 0.17, up = 0.15) => [1, -1].map((s) => ball(add(c, [r * 0.82, r * up, s * r * 0.36]), r * size, 'dark'));
const key = (arr, i) => arr[Math.min(i, arr.length - 1)];
// Uniform scale of every part about a ground point (crumbling, swelling).
function scaled(parts, k, about = [0, 0, 0]) {
  if (k === 1) return parts;
  const p = (v) => add(about, mul(sub(v, about), k));
  return parts.map((q) => (q.kind === 'ball' ? { ...q, c: p(q.c), r: q.r * k } : { ...q, pts: q.pts.map(p), w: q.w && q.w * k }));
}

// Gait helper: foot offset along forward and lift for a leg at gait time t (0..1).
function step(t, stride, lift, duty = 0.5) {
  const u = ((t % 1) + 1) % 1;
  if (u < duty) return { f: stride - 2 * stride * (u / duty), lift: 0 };
  const w = (u - duty) / (1 - duty);
  return { f: -stride + 2 * stride * w, lift: lift * Math.sin(Math.PI * w) };
}

// --- tentacle: spiky crawler on six claw legs (tripod gait) -------------------
const CRAWL_LEGS = [40, 90, 138].flatMap((deg, i) => [1, -1].map((side) => ({ deg, side, group: (i + (side > 0 ? 0 : 1)) % 2 })));
const LUNGE = { dx: [0, -12, -18, -10, 40, 52, 28, 6], du: [0, -10, 8, 22, 4, -8, -2, 0], pitch: [0, -6, 22, 34, -8, -14, -4, 0],
  lift: [0, 0, 60, 90, 20, 0, 0, 0], reach: [0, 0, 20, 30, 75, 62, 30, 5] };
const CRAWL_DEATH = { du: [6, -12, -40, -52, -54, -54, -56, -58], pitch: [18, 6, -6, -4, -4, -2, 0, 0], splay: [0, 0.3, 0.8, 1, 1, 1, 1, 1],
  k: [1, 1, 1, 1, 0.96, 0.8, 0.6, 0.38] };

function crawler(anim, frame) {
  const R = 88, n = 8, p = frame / n;
  let dx = 0, du = 4 * Math.cos(4 * Math.PI * p), pitch = 0, k = 1, splay = 0;
  if (anim === 'attack') ({ dx, du, pitch } = { dx: LUNGE.dx[frame], du: LUNGE.du[frame], pitch: LUNGE.pitch[frame] });
  if (anim === 'death') ({ du, pitch, splay, k } = { du: CRAWL_DEATH.du[frame], pitch: CRAWL_DEATH.pitch[frame], splay: CRAWL_DEATH.splay[frame], k: CRAWL_DEATH.k[frame] });
  const pivot = [dx - 60, 92 + du - 30, 0];
  const at = (v) => pitched(add(v, [dx, du, 0]), pitch, pivot);
  const core = at([0, 92, 0]), head = at([62, 74, 0]);
  const parts = [ball(core, R), ball(at([-58, 96, 0]), R * 0.62), ball(head, 44, 'head'), ...eyes(head, 44, 0.2, 0.1)];
  for (const leg of CRAWL_LEGS) {
    const d = [Math.cos(rad(leg.deg)), 0, leg.side * Math.sin(rad(leg.deg))];
    const hip = at(add(mul(d, 50), [0, 62, 0]));
    let foot;
    if (anim === 'move') {
      const g = step(p + leg.group * 0.5, 26, 30);
      foot = add(mul(d, 122), [g.f, g.lift, 0]);
    } else if (anim === 'attack' && leg.deg === 40) {
      foot = add(mul(d, 122), [dx + LUNGE.reach[frame], LUNGE.lift[frame], 0]);
    } else foot = add(mul(d, 122 + 45 * splay), [anim === 'attack' ? dx * 0.6 : 0, 0, 0]);
    const knee = add(add(mul(add(hip, foot), 0.5), mul(d, 8)), [0, 58 * (1 - splay * 0.75), 0]);
    parts.push(limb([hip, knee, foot], 15, sideTone(leg.side)));
  }
  return scaled(parts, k, [dx, 0, 0]);
}

// --- boomer: armoured ball on four stubby legs (hop-waddle, swell, burst) -----
const IGNITE = { k: [1, 1.03, 1.06, 1.05, 1.1, 1.09, 1.15, 1.2], dx: [0, 4, -4, 5, -5, 6, -6, 0], du: [0, -6, -8, -8, -10, -10, -12, -8] };

function bomb(anim, frame) {
  const R = 118, n = 8, p = frame / n;
  if (anim === 'death') return bombDeath(frame);
  let du = 0, dx = 0, k = 1, lean = 0, hop = 0, t2 = (2 * p) % 1;
  if (anim === 'move') { hop = 22 * Math.sin(Math.PI * t2); du = hop - (t2 < 0.13 ? 8 : 0); lean = 6; }
  if (anim === 'ignite') ({ du, dx, k } = { du: IGNITE.du[frame], dx: IGNITE.dx[frame], k: IGNITE.k[frame] });
  const c = pitched([dx, 140 + du, 0], lean, [dx, 0, 0]);
  const parts = [ball(c, R * k), ...eyes(c, R * k, 0.12, 0.22)];
  [45, 135].forEach((deg, i) => [1, -1].forEach((side) => {
    const d = [Math.cos(rad(deg)), 0, side * Math.sin(rad(deg))];
    const active = anim === 'move' && ((i + (side > 0 ? 0 : 1)) % 2 === (p < 0.5 ? 0 : 1));
    const hip = add(c, add(mul(d, R * 0.5), [0, -R * 0.78, 0]));
    const foot = add(mul(d, 78), [dx + (anim === 'move' ? (active ? 14 : -14) * Math.cos(Math.PI * t2) : 0), active ? hop * 0.8 : 0, 0]);
    parts.push(limb([hip, foot], 28, sideTone(side)));
  }));
  return parts;
}

function bombDeath(frame) {
  const c = [0, 140, 0];
  if (frame < 3) {
    const k = [0.95, 1.08, 1.16][frame];
    const cc = add(c, [frame === 0 ? -8 : 0, 0, 0]);
    return [ball(cc, 118 * k), ...eyes(cc, 118 * k, frame === 0 ? 0.06 : 0.12, 0.22)];
  }
  const spread = [50, 88, 116, 136, 146][frame - 3], r = [52, 40, 30, 21, 13][frame - 3], fall = [0, 30, 80, 125, 135][frame - 3];
  return [0, 60, 120, 180, 240, 300].map((deg, i) => {
    const d = [Math.cos(rad(deg)), (i % 2 ? 0.35 : -0.15), Math.sin(rad(deg))];
    const at = add(c, mul(d, spread));
    return ball([at[0], Math.max(r, at[1] - fall), at[2]], r);
  });
}

// --- eye: floating spitter, head above the ground with six trailing tentacles ---
const SPIT = { dx: [0, -10, -18, -22, 18, 10, 2, 0], du: [0, 4, 8, 10, -4, -2, 0, 0], k: [1, 1.04, 1.08, 1.1, 0.96, 1, 1, 1],
  mouth: [0, 0, 0, 6, 20, 14, 6, 0], shot: [0, 0, 0, 0, 40, 120, 200, 0] };
const FLOAT_DEATH = { h: [250, 232, 196, 150, 104, 92, 92, 92], k: [1, 0.97, 0.94, 0.9, 0.86, 0.78, 0.64, 0.5], limp: [0, 0.3, 0.6, 0.9, 1, 1, 1, 1], pool: [0, 0, 0, 0, 0.3, 0.6, 0.85, 1] };

function floater(anim, frame) {
  const R = 92, n = 8, p = frame / n;
  let h = 250 + 12 * Math.sin(2 * Math.PI * p), dx = 0, k = 1, mouth = 0, trail = 1, limp = 0, pitch = 8;
  if (anim === 'attack') ({ dx, k, mouth } = { dx: SPIT.dx[frame], k: SPIT.k[frame], mouth: SPIT.mouth[frame] }), h = 250 + SPIT.du[frame], pitch = frame >= 4 ? -6 : 10;
  if (anim === 'death') ({ h, k, limp } = { h: FLOAT_DEATH.h[frame], k: FLOAT_DEATH.k[frame], limp: FLOAT_DEATH.limp[frame] }), trail = 0.3, pitch = 0;
  const c = [dx, h, 0], r = R * k;
  const parts = [ball(c, r), ...eyes(c, r, 0.19, 0.12)];
  [1, -1].forEach((s) => parts.push(ball(pitched(add(c, [-r * 0.1, r * 0.86, s * r * 0.45]), pitch, c), r * 0.17, 'head')));
  if (mouth) parts.push(ball(add(c, [r * 0.86, -r * 0.36, 0]), mouth, 'dark'));
  if (anim === 'attack' && SPIT.shot[frame]) parts.push(ball(add(c, [r + SPIT.shot[frame], -r * 0.3, 0]), 22 - frame * 1.5, 'fx'));
  for (let t = 0; t < 6; t++) {
    const ang = rad(t * 60 + 30), side = Math.sin(ang);
    const base = add(c, [Math.cos(ang) * r * 0.5, -r * 0.72, side * r * 0.5]);
    const pts = [base];
    for (let j = 1; j <= 8; j++) {
      const wave = 13 * (j / 8) * Math.sin(2 * Math.PI * p - j * 0.7 + t) * (1 - limp);
      const down = 22 * (1 - limp * 0.4);
      const flare = anim === 'attack' && frame >= 4 && frame <= 5 ? 9 : 4;
      const prev = pts[j - 1];
      pts.push([prev[0] - trail * 6 + wave + Math.cos(ang) * limp * 10, Math.max(4, prev[1] - down), prev[2] + side * (flare + limp * 10) + wave * 0.4]);
    }
    parts.push(limb(pts.slice(0, 5), 16, sideTone(side)), limb(pts.slice(4), 9, sideTone(side)));
  }
  if (anim === 'death' && FLOAT_DEATH.pool[frame]) {
    const w = 150 * FLOAT_DEATH.pool[frame];
    parts.push({ ...poly(Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 6) * w, 2, Math.sin(i * Math.PI / 6) * w]), 'body', 0.85), lift: -500 });
  }
  return parts;
}

export const RIGS = {
  crawler: { pose: crawler, anims: {
    move: { frames: 8, fps: 14, loop: true, dirs: MOVE_DIRS },
    attack: { frames: 8, fps: 16, loop: false, dirs: MOVE_DIRS },
    death: { frames: 8, fps: 12, loop: false, dirs: ['E'] },
  } },
  bomb: { pose: bomb, anims: {
    move: { frames: 8, fps: 12, loop: true, dirs: MOVE_DIRS },
    ignite: { frames: 8, fps: 11.5, loop: false, dirs: MOVE_DIRS },
    death: { frames: 8, fps: 16, loop: false, dirs: ['E'] },
  } },
  floater: { hover: true, pose: floater, anims: {
    move: { frames: 8, fps: 9, loop: true, dirs: MOVE_DIRS },
    attack: { frames: 8, fps: 14, loop: false, dirs: MOVE_DIRS },
    death: { frames: 8, fps: 10, loop: false, dirs: ['E'] },
  } },
};

export { add, ball, eyes, ik, key, limb, mul, pitched, poly, scaled, sideTone, step, sub, MOVE_DIRS };
