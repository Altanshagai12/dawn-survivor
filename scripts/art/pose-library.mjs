// Motion keyframes for humanoid heroes. Angles in degrees; hand targets are
// [forward, up, side] from the chest in body heights (side + = the hero's left).
// hip + = thigh forward, knee + = bent, lean + = torso forward, pitch + = whole body
// tipping forward (falling). `weapon`: grip (aiming, both hands), right (resting in
// the right hand) or hidden (dropped).

const MOVE_DIRS = ['N', 'NE', 'E', 'SE', 'S'];

export const ANIMS = {
  idle: { frames: 8, fps: 7, loop: true, dirs: MOVE_DIRS },
  run: { frames: 8, fps: 12, loop: true, dirs: MOVE_DIRS },
  hurt: { frames: 8, fps: 22, loop: false, dirs: MOVE_DIRS },
  death: { frames: 8, fps: 10, loop: false, dirs: ['E'], scale: 0.6 },
  victory: { frames: 8, fps: 10, loop: false, dirs: ['S'] },
};

// Cyclic Catmull-Rom interpolation through [phase, value] keys.
function curve(keys) {
  return (phase) => {
    const p = ((phase % 1) + 1) % 1;
    let i = keys.length - 1;
    for (let k = 0; k < keys.length; k++) if (p >= keys[k][0] && (k + 1 === keys.length || p < keys[k + 1][0])) i = k;
    const at = (k) => keys[(k + keys.length) % keys.length];
    const t0 = at(i)[0], t1 = i + 1 < keys.length ? at(i + 1)[0] : at(0)[0] + 1;
    const u = (p - t0) / (t1 - t0);
    const [a, b, c, d] = [at(i - 1)[1], at(i)[1], at(i + 1)[1], at(i + 2)[1]];
    return 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
  };
}

// Running gait for one leg (phase 0 = foot strike), from published sagittal-plane
// running kinematics: stance flexion, toe-off extension, high swing knee.
const RUN_HIP = curve([[0, 28], [0.15, 8], [0.35, -18], [0.5, 5], [0.7, 48], [0.88, 36]]);
const RUN_KNEE = curve([[0, 22], [0.15, 44], [0.35, 18], [0.55, 105], [0.72, 88], [0.9, 30]]);
const RUN_FLIGHT = curve([[0, 0], [0.15, 0], [0.32, 0], [0.42, 0.03], [0.5, 0], [0.65, 0], [0.82, 0], [0.92, 0.03]]);

const HURT = {
  lean: [-11, -15, -11, -6, -2, 1, 3, 3],
  head: [-14, -18, -10, -5, -2, 0, 0, 0],
  rHip: [4, -4, -6, -3, 2, 5, 7, 7], rKnee: [24, 30, 26, 20, 16, 13, 12, 12],
  lHip: [-8, -10, -9, -7, -6, -6, -6, -6], lKnee: [18, 24, 20, 14, 11, 9, 9, 9],
  gripF: [0.19, 0.17, 0.19, 0.21, 0.23, 0.24, 0.24, 0.24], gripU: [-0.02, -0.01, -0.04, -0.06, -0.08, -0.09, -0.09, -0.09],
};

const limp = (f, u) => ({ rHand: [f, u, -0.14], lHand: [f, u, 0.14], weapon: 'hidden' });
const DEATH = [
  { legs: [[4, 22], [-8, 18]], lean: -18, headTilt: -20, grip: [0.17, 0.03] },
  { legs: [[8, 45], [0, 42]], lean: -6, headTilt: -8, ...limp(0.1, -0.12) },
  { legs: [[10, 80], [4, 78]], lean: 8, headTilt: 10, ...limp(0.04, -0.24) },
  { legs: [[0, 100], [-4, 98]], lean: 18, headTilt: 18, ...limp(0, -0.3) },
  { legs: [[0, 100], [-4, 98]], lean: 40, headTilt: 22, ...limp(0.1, -0.3) },
  { legs: [[-10, 70], [-14, 66]], lean: 30, pitch: 35, headTilt: 10, ...limp(0.25, -0.2) },
  { legs: [[-20, 20], [-24, 16]], lean: 10, pitch: 80, headTilt: 4, rHand: [-0.02, 0.3, -0.16], lHand: [-0.02, 0.24, 0.18], weapon: 'hidden' },
  { legs: [[-22, 12], [-26, 10]], lean: 8, pitch: 86, headTilt: 2, rHand: [-0.03, 0.32, -0.16], lHand: [-0.03, 0.25, 0.19], weapon: 'hidden' },
];

const rest = (lHand, extra = {}) => ({ legs: [[4, 8], [-4, 8]], spread: 0.035, rHand: [0.06, -0.3, -0.15], lHand, weapon: 'right', ...extra });
const VICTORY = [
  { legs: [[7, 12], [-6, 9]], spread: 0.03, lean: 3, grip: [0.24, -0.09] },
  rest([0.14, -0.14, 0.06], { rHand: [0.14, -0.18, -0.1], lean: 1 }),
  rest([0.08, 0.1, 0.1], { headTilt: 6 }),
  rest([0.02, 0.22, 0.08], { headTilt: 10 }),
  rest([-0.02, 0.24, 0.06], { headTilt: 8 }),
  rest([0.04, 0.04, 0.14], { headTilt: 2 }),
  rest([-0.02, -0.27, 0.16], { lean: -1 }),
  rest([-0.02, -0.27, 0.16], { lean: -2, headTilt: -4, chestRise: 0.006 }),
];

export function poseAt(anim, frame) {
  const n = ANIMS[anim].frames, phase = frame / n;
  if (anim === 'run') {
    const leg = (p) => [RUN_HIP(p), RUN_KNEE(p)];
    return { legs: [leg(phase), leg(phase + 0.5)], lean: 9, lift: RUN_FLIGHT(phase), grip: [0.27, -0.06] };
  }
  if (anim === 'idle') {
    const breath = 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
    return { legs: [[7, 12 + 2 * breath], [-6, 9 + 2 * breath]], spread: 0.03, lean: 3, chestRise: 0.006 * breath,
      headTilt: -2 * breath, grip: [0.24, -0.09 + 0.006 * breath] };
  }
  if (anim === 'hurt') {
    const h = HURT, i = frame;
    return { legs: [[h.rHip[i], h.rKnee[i]], [h.lHip[i], h.lKnee[i]]], spread: 0.03, lean: h.lean[i], headTilt: h.head[i], grip: [h.gripF[i], h.gripU[i]] };
  }
  if (anim === 'death') return { spread: 0.02, ...DEATH[frame] };
  if (anim === 'victory') return { lean: 0, ...VICTORY[frame] };
  throw new Error(`unknown anim ${anim}`);
}
