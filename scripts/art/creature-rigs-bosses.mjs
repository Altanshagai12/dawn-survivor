// Boss rigs: the Elder (a floating winged wraith) and Shub (a skeletal stag with
// a rotary gallop and a charge wind-up). Same conventions as creature-rigs.mjs.
import { add, ball, eyes, ik, limb, MOVE_DIRS, mul, pitched, poly, scaled, sideTone, step } from './creature-rigs.mjs';

const at = (arr, i) => arr[Math.min(i, arr.length - 1)];
const mid = (a, b, pull = 0, toward = [0, 0, 0]) => add(mul(add(a, b), 0.5 * (1 - pull)), mul(toward, pull));

// --- Elder ---------------------------------------------------------------------
const ELDER_ATTACK = { hand: [[22, -95, -72], [-30, 70, -88], [-20, 110, -70], [70, 40, -30], [100, -50, 30], [70, -75, 0], [40, -90, -50], [22, -95, -72]],
  pitch: [0, 8, 12, -10, -16, -8, -2, 0], flap: [0, 0.5, 0.8, -0.3, -0.6, -0.2, 0, 0] };
const ELDER_INTRO = { du: [-60, -40, -15, 5, 12, 10, 5, 0], open: [0.15, 0.3, 0.7, 1, 1, 1, 0.95, 0.9], flap: [-0.8, -0.5, 0.2, 0.9, 0.6, 0.4, 0.2, 0],
  tilt: [-25, -15, 0, 10, 28, 5, 0, 0], pitch: [-20, -12, -4, 4, 10, -6, -2, 0], wide: [0, 0.1, 0.5, 1, 1, 1, 0.5, 0] };
const ELDER_DEATH = { du: [0, -10, -30, -50, -62, -72, -82, -92], k: [1, 1, 0.98, 0.95, 0.85, 0.7, 0.5, 0.3], open: [1, 0.8, 0.55, 0.35, 0.2, 0.1, 0, 0],
  flap: [0.6, -0.2, -0.6, -0.8, -0.9, -0.9, -0.9, -0.9], tilt: [25, 10, -10, -25, -30, -30, -30, -30], pitch: [12, 6, -6, -14, -18, -18, -18, -18] };

function elder(anim, frame) {
  const p = frame / 8;
  let hover = 30 + 10 * Math.sin(2 * Math.PI * p), open = 0.9, flap = Math.sin(2 * Math.PI * p), tilt = 0, pitch = 0, k = 1, wide = 0;
  let rHand = null;
  if (anim === 'attack') ({ pitch, flap } = { pitch: ELDER_ATTACK.pitch[frame], flap: ELDER_ATTACK.flap[frame] }), open = 1, rHand = ELDER_ATTACK.hand[frame];
  if (anim === 'intro') ({ open, flap, tilt, pitch, wide } = { open: ELDER_INTRO.open[frame], flap: ELDER_INTRO.flap[frame], tilt: ELDER_INTRO.tilt[frame], pitch: ELDER_INTRO.pitch[frame], wide: ELDER_INTRO.wide[frame] }), hover = 30 + ELDER_INTRO.du[frame];
  if (anim === 'death') ({ open, flap, tilt, pitch, k } = { open: ELDER_DEATH.open[frame], flap: ELDER_DEATH.flap[frame], tilt: ELDER_DEATH.tilt[frame], pitch: ELDER_DEATH.pitch[frame], k: ELDER_DEATH.k[frame] }), hover = 30 + ELDER_DEATH.du[frame];
  const pelvis = hover + 140, chest = hover + 215, neckU = hover + 250;
  const pivot = [0, pelvis, 0];
  const T = (v) => pitched(v, pitch, pivot);
  const parts = [ball(T([0, chest, 0]), 50), ball(T([0, pelvis + 30, 0]), 44), ball(T([44, chest - 5, 0]), 22, 'dark')];
  const neck = T([0, neckU, 0]);
  const head = pitched(add(neck, [6, 32, 0]), tilt, neck);
  parts.push(limb([T([0, chest + 20, 0]), neck, head], 22, 'body'), ball(head, 32, 'head'), ...eyes(head, 32, 0.15, 0.1));
  [1, -1].forEach((s) => {
    const horn = [[-4, 24, 14], [-20, 60, 34], [-30, 92, 30]].map(([f, u, w]) => pitched(add(head, [f, u, s * w]), tilt, head));
    parts.push(limb(horn, 10, 'head'));
    // Wings fold toward the back as `open` closes; `flap` raises and lowers them.
    const root = T([-28, chest + 20, s * 34]);
    const tip = (f, u, out) => add(root, [f, u, s * out]);
    const t1 = tip(-40, 130 + 45 * flap, 100 * open + 15), t2 = tip(-55, 40 + 35 * flap, 125 * open + 15), t3 = tip(-45, -60 + 20 * flap, 85 * open + 15);
    parts.push({ ...poly([root, t1, mid(t1, t2, 0.25, root), t2, mid(t2, t3, 0.25, root), t3, add(root, [-10, -70, s * 20])], 'wing', 0.55), lift: -30 });
    parts.push(...[t1, t2, t3].map((t) => ({ ...limb([root, t], 7, sideTone(s)), lift: -29 })));
    // Arms: two bones from the shoulder to a clawed hand.
    const shoulder = T([0, chest + 18, s * 62]);
    const rest = [22 + 8 * Math.sin(2 * Math.PI * p + s), pelvis + 20 - chest, s * 72];
    const target = s < 0 && rHand ? rHand : [rest[0] * (1 - wide) + 10 * wide, rest[1] * (1 - wide) + 30 * wide, s * (72 * (1 - wide) + 150 * wide)];
    const hand = T(add([0, chest, 0], target));
    const elbow = ik(shoulder, hand, 80, 80, [-0.3, -1, s * 0.9]);
    parts.push(limb([shoulder, elbow, hand], 16, sideTone(s)), ball(hand, 12, 'dark'));
  });
  const sway = 14 * Math.sin(2 * Math.PI * p - 1);
  parts.push(poly([T([8, pelvis + 10, 56]), T([8, pelvis + 10, -56]), [sway - 20, hover + 40, -30], [sway - 30, hover, 0], [sway - 20, hover + 40, 30]], 'body', 0.9));
  return scaled(parts, k);
}

// --- Shub ----------------------------------------------------------------------
const LEGS = [{ s: 1, front: false, phase: 0 }, { s: -1, front: false, phase: 0.1 }, { s: 1, front: true, phase: 0.45 }, { s: -1, front: true, phase: 0.55 }];
const WINDUP = { hd: [0, 0.3, 0.6, 0.8, 0.9, 1, 1, 1], pitch: [0, -3, -5, -6, -6, -5, -8, -10], du: [0, 0, 0, 0, 0, -4, -10, -12],
  scrape: [0, 0, 26, -34, 26, -34, 0, 0], lift: [0, 0, 36, 0, 36, 0, 0, 0] };
const REAR = { pitch: [0, 10, 22, 32, 34, 18, -2, -6], tilt: [0, 5, 15, 25, 28, 10, -20, -30], kick: [0, 10, 30, 45, 40, 15, 0, 0] };
const STAG_SCALE = 0.84;          // the whole stag, antlers included, fits one guide cell
const STAG_DEATH = { pitch: [8, -12, -22, -8, -4, -4, -4, -4], du: [0, -24, -72, -122, -132, -132, -134, -136], tilt: [20, 0, -10, -10, -20, -50, -50, -50],
  frontIn: [0, 0.4, 1, 1, 1, 1, 1, 1], hindIn: [0, 0, 0, 1, 1, 1, 1, 1], k: [1, 1, 1, 1, 1, 1, 0.8, 0.55] };

function shub(anim, frame) {
  const p = frame / 8;
  let pitch = 5 * Math.sin(2 * Math.PI * p + 1), du = 8 * Math.sin(2 * Math.PI * (p + 0.1)), hd = 0, tilt = 0, k = 1;
  let pivot = [0, 190, 0];
  if (anim === 'windup') ({ hd, pitch, du } = { hd: WINDUP.hd[frame], pitch: WINDUP.pitch[frame], du: WINDUP.du[frame] });
  if (anim === 'intro') ({ pitch, tilt } = { pitch: REAR.pitch[frame], tilt: REAR.tilt[frame] }), du = frame === 6 ? -6 : 0, pivot = [-60, 180, 0];
  if (anim === 'death') ({ pitch, du, tilt, k } = { pitch: STAG_DEATH.pitch[frame], du: STAG_DEATH.du[frame], tilt: STAG_DEATH.tilt[frame], k: STAG_DEATH.k[frame] });
  const T = (v) => add(pitched(v, pitch, pivot), [0, du, 0]);
  const parts = [ball(T([60, 196, 0]), 44), ball(T([0, 190, 0]), 40), ball(T([-60, 196, 0]), 42), limb([T([-98, 206, 0]), T([-116, 186, 0])], 12, 'body')];
  const neckBase = T([84, 218, 0]);
  const head = pitched(add(neckBase, [52 + 30 * hd, 76 - 140 * hd, 0]), tilt, neckBase);
  const headPitch = -55 * hd + tilt;
  const H = (f, u, s = 0) => pitched(add(head, [f, u, s]), headPitch, head);
  parts.push(limb([neckBase, mid(neckBase, head), head], 30, 'body'), ball(head, 30, 'head'), ball(H(28, -20), 18, 'head'));
  [1, -1].forEach((s) => {
    parts.push(ball(H(17, 6, s * 17), 6, 'dark'));
    const base = [-8, 22, 14];
    const beam = [[0, 0, 0], [-16, 48, 26], [-32, 98, 48], [-42, 140, 56]].map(([f, u, w]) => H(base[0] + f, base[1] + u, s * (base[2] + w)));
    parts.push(limb(beam, 9, 'head'), limb([beam[1], H(base[0] + 8, base[1] + 86, s * 52)], 8, 'head'), limb([beam[2], H(base[0] - 12, base[1] + 134, s * 80)], 8, 'head'));
  });
  for (const leg of LEGS) {
    const joint = T([leg.front ? 60 : -60, leg.front ? 178 : 180, leg.s * 22]);
    const home = [leg.front ? 62 : -58, 0, leg.s * 26];
    let foot;
    if (anim === 'move') {
      const g = step(p + leg.phase, 52, leg.front ? 55 : 45, 0.4);
      foot = add(home, [g.f, g.lift, 0]);
    } else if (anim === 'windup') {
      foot = leg.front && leg.s < 0 ? add(home, [WINDUP.scrape[frame], WINDUP.lift[frame], 0]) : add(home, [leg.front ? 0 : -8, 0, 0]);
    } else if (anim === 'intro' && leg.front) {
      foot = frame >= 6 ? add(home, [10, 0, 0]) : add(joint, [20 + REAR.kick[frame], -130 + REAR.kick[frame] * 0.6, 0]);
    } else if (anim === 'death') {
      const tuck = leg.front ? STAG_DEATH.frontIn[frame] : STAG_DEATH.hindIn[frame];
      foot = add(home, [tuck * (leg.front ? -12 : 20), 0, leg.s * tuck * 14]);
    } else foot = home;
    foot = [foot[0], Math.max(0, foot[1]), foot[2]];
    const knee = ik(joint, foot, 96, 94, [leg.front ? 1 : -1, -0.2, 0]);
    parts.push(limb([joint, knee, foot], 15, sideTone(leg.s)), ball(add(foot, [4, 8, 0]), 10, 'dark'));
  }
  return scaled(parts, k * STAG_SCALE);
}

export const BOSS_RIGS = {
  wraith: { hover: true, pose: elder, anims: {
    move: { frames: 8, fps: 8, loop: true, dirs: MOVE_DIRS },
    attack: { frames: 8, fps: 14, loop: false, dirs: MOVE_DIRS },
    intro: { frames: 8, fps: 9, loop: false, dirs: ['S'] },
    death: { frames: 8, fps: 9, loop: false, dirs: ['S'] },
  } },
  quadruped: { pose: shub, anims: {
    move: { frames: 8, fps: 12, loop: true, dirs: MOVE_DIRS },
    windup: { frames: 8, fps: 9, loop: false, dirs: MOVE_DIRS },
    intro: { frames: 8, fps: 9, loop: false, dirs: MOVE_DIRS },
    death: { frames: 8, fps: 9, loop: false, dirs: ['E'] },
  } },
};
