// Moves the world once per drawn frame. Phaser's arcade physics steps on a fixed
// 60 Hz clock by default: when frame times wobble a little, some frames move
// nothing and the next moves twice, and on a 90/120 Hz screen every other frame
// stands still. The run then hitches while the frame rate looks fine. Here a frame
// gets as many equal steps as it needs so no step is longer than a 60 Hz one:
// collisions are checked at least as often as before, and the world covers
// exactly the time that passed.
export const SMOOTH_ARCADE = Object.freeze({ customUpdate: true, fixedStep: false });
export const MAX_STEP_MS = 1000 / 60;
const MAX_STEPS = 8;

export function physicsSteps(deltaMs, maxStepMs = MAX_STEP_MS) {
  if (!(deltaMs > 0)) return { count: 0, ms: 0 };
  const count = Math.min(MAX_STEPS, Math.max(1, Math.ceil(deltaMs / maxStepMs - 1e-9)));
  return { count, ms: deltaMs / count };
}

// Steps the arcade world, then puts every sprite on its body straight away, so what
// the scene lines up with them this frame (shadow, gun, lights) is not a frame behind.
export function advancePhysics(world, time, deltaMs) {
  const { count, ms } = physicsSteps(deltaMs);
  if (!world || !count || world.isPaused) return 0;
  world.update(time, ms);
  let steps = world.stepsLastFrame ? 1 : 0;
  // A boss can fall in a step (hit-stop pauses the world): nothing moves after that.
  while (steps && steps < count && !world.isPaused) {
    world.step(ms / 1000);
    steps += 1;
  }
  world.postUpdate();
  return steps;
}

// Camera follow smoothing that feels the same at any frame rate: Phaser applies the
// lerp once per frame, so a long frame let the hero run ahead of the camera.
export function followLerp(deltaMs, perFrame = .11) {
  const frames = Math.min(6, Math.max(0, deltaMs) / MAX_STEP_MS);
  return 1 - (1 - perFrame) ** frames;
}
