const KEY = 'dawn-play-preferences-v1';
export function normalizePreferences(value = {}) {
  return {
    effects: ['auto', 'full', 'reduced'].includes(value.effects) ? value.effects : 'auto',
    shake: value.shake !== false,
    damageNumbers: value.damageNumbers !== false,
    sound: value.sound !== false,
    music: value.music !== false,
    diagnostics: value.diagnostics === true,
  };
}
export function loadPreferences(storage = globalThis.localStorage) {
  try { return normalizePreferences(JSON.parse(storage.getItem(KEY)) || {}); }
  catch { return normalizePreferences(); }
}
export function savePreferences(value, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, JSON.stringify(normalizePreferences(value))); } catch { /* private browsing */ }
}
// The first seconds of a run (shaders compiling, pictures reaching the GPU) say
// nothing about how well the phone keeps up, so they are never measured.
export const FRAME_WARMUP_S = 3;
const SLOW_P95_MS = 28;
const FAST_P95_MS = 19;
const STILL_SLOW_MS = 3000;

// Long frames halve the effects first. Only if frames are still long a few seconds
// after that does the canvas drop to 2x (for the rest of the session).
export function frameBudget({ reduced = false, reducedAt = 0 } = {}, p95, now) {
  if (p95 > SLOW_P95_MS) {
    const since = reduced ? reducedAt : now;
    return { reduced: true, reducedAt: since, dropResolution: now - since >= STILL_SLOW_MS };
  }
  if (p95 < FAST_P95_MS) return { reduced: false, reducedAt: 0, dropResolution: false };
  return { reduced, reducedAt, dropResolution: false };
}

export function visualBudget(base, reduced) {
  return {
    ...base,
    vfxCap: reduced ? Math.ceil(base.vfxCap * .5) : base.vfxCap,
    premiumVfxCap: reduced ? Math.ceil(base.premiumVfxCap * .5) : base.premiumVfxCap,
    dustInterval: reduced ? .32 : base.dustInterval,
  };
}

export class FrameMonitor {
  constructor() { this.samples = []; this.frames = 0; this.slow = 0; this.elapsed = 0; this.peakBullets = 0; this.peakEnemies = 0; }
  add(ms, bullets = 0, enemies = 0) {
    if (!Number.isFinite(ms) || ms <= 0 || ms > 1000) return;
    this.samples.push(ms);
    if (this.samples.length > 180) this.samples.shift();
    this.frames++; this.elapsed += ms;
    if (ms > 34) this.slow++;
    this.peakBullets = Math.max(this.peakBullets, bullets);
    this.peakEnemies = Math.max(this.peakEnemies, enemies);
  }
  snapshot() {
    const sorted = [...this.samples].sort((a, b) => a - b);
    const total = this.samples.reduce((a, b) => a + b, 0);
    return { fps: total ? Math.round(this.samples.length * 1000 / total) : 0,
      p95: Math.round(sorted[Math.max(0, Math.ceil(sorted.length * .95) - 1)] || 0),
      slowPercent: this.frames ? Math.round(this.slow / this.frames * 100) : 0,
      peakBullets: this.peakBullets, peakEnemies: this.peakEnemies };
  }
}
