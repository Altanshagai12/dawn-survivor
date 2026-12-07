import { MusicPlayer } from './MusicPlayer.js?build=20261207s';
import { SOUND_CUES, loadSoundBank, normalizeBank } from './soundBank.js?build=20261207s';

// The one audio engine of the page: a single AudioContext (made on the first touch
// or key, as browsers require), mixer buses that all pass one compressor, the
// sound bank, and the music. Sound and music switch off separately; everything
// goes quiet while the page is hidden (app in the background).
//
//   music ─┐
//   weapon ┤
//   impact ┼─ sound ─┐
//   enemy  ┤         ├─ compressor ─ speakers (and the replay recorder's tap)
//   ui    ─┘   music ┘
export const SOUND_BUSES = Object.freeze(['weapon', 'impact', 'enemy', 'ui']);
const VOICE_CAP = 18;

export class AudioDirector {
  constructor({ environment = globalThis, fetcher, doc = environment.document, bank } = {}) {
    this.host = environment;
    this.doc = doc;
    this.AudioContext = environment.AudioContext || environment.webkitAudioContext;
    this.fetcher = fetcher || environment.fetch?.bind(environment);
    this.context = null;
    this.bank = normalizeBank(bank);
    this.preferences = { sound: true, music: true };
    this.hidden = doc?.visibilityState === 'hidden';
    this.buffers = new Map();
    this.loading = new Map();
    this.decoding = new Map();
    this.cursor = new Map();
    this.lastAt = new Map();
    this.voices = new Map();
    this.music = new MusicPlayer(this);
    this.unlockFromGesture = () => this.unlock();
    this.onVisibility = () => this.setHidden(this.doc?.visibilityState === 'hidden');
    this.onPageHide = () => this.setHidden(true);
    this.onPageShow = () => this.setHidden(this.doc?.visibilityState === 'hidden');
    for (const type of ['pointerdown', 'keydown', 'touchend']) {
      this.host.addEventListener?.(type, this.unlockFromGesture, { capture: true });
    }
    this.doc?.addEventListener?.('visibilitychange', this.onVisibility);
    this.host.addEventListener?.('pagehide', this.onPageHide);
    this.host.addEventListener?.('pageshow', this.onPageShow);
  }

  async loadBank() {
    if (!this.fetcher) return this.bank;
    this.bank = await loadSoundBank(this.fetcher);
    this.music.bankChanged();
    return this.bank;
  }

  unlock() {
    if (!this.AudioContext) return false;
    try {
      if (!this.context) this.createMix();
      if (!this.hidden && this.context.state === 'suspended') this.context.resume().catch(() => {});
      return true;
    } catch { return false; }
  }

  createMix() {
    const context = this.context = new this.AudioContext();
    this.compressor = context.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 8;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = .003;
    this.compressor.release.value = .14;
    this.compressor.connect(context.destination);
    this.soundGain = context.createGain();
    this.musicGain = context.createGain();
    this.soundGain.connect(this.compressor);
    this.musicGain.connect(this.compressor);
    this.buses = { music: context.createGain() };
    this.buses.music.connect(this.musicGain);
    for (const name of SOUND_BUSES) {
      this.buses[name] = context.createGain();
      this.buses[name].connect(this.soundGain);
    }
    this.applyLevels();
    this.music.contextReady();
    for (const file of this.loading.keys()) this.decode(file);
  }

  bus(name) {
    return this.buses?.[name] || null;
  }

  running() {
    return Boolean(this.context && this.context.state === 'running' && !this.hidden);
  }

  setPreferences({ sound = true, music = true } = {}) {
    this.preferences = { sound: sound !== false, music: music !== false };
    this.applyLevels();
    this.music.preferencesChanged();
  }

  applyLevels() {
    if (!this.context) return;
    const now = this.context.currentTime;
    this.soundGain.gain.setTargetAtTime(this.preferences.sound ? .9 : 0, now, .02);
    this.musicGain.gain.setTargetAtTime(this.preferences.music ? 1 : 0, now, .05);
  }

  setHidden(hidden) {
    this.hidden = Boolean(hidden);
    if (!this.context) return;
    if (this.hidden) this.context.suspend?.().catch?.(() => {});
    else this.context.resume?.().catch?.(() => {});
  }

  // Fetch (and decode once the context exists) the files of these cues.
  preload(names) {
    for (const name of names) for (const file of this.bank.cues[name] || []) this.request(file);
  }

  request(file) {
    if (this.buffers.has(file) || this.loading.has(file) || !this.fetcher) return;
    this.loading.set(file, this.fetcher(file).then((response) => (response.ok ? response.arrayBuffer() : null)).catch(() => null));
    if (this.context) this.decode(file);
  }

  decode(file) {
    if (!this.decoding.has(file)) {
      this.decoding.set(file, (async () => {
        const bytes = await this.loading.get(file);
        if (!bytes || !this.context) return null;
        try {
          const buffer = await this.context.decodeAudioData(bytes.slice(0));
          this.buffers.set(file, buffer);
          return buffer;
        } catch { return null; }
      })());
    }
    return this.decoding.get(file);
  }

  // The decoded file (fetched first if needed); null while there is no context.
  async load(file) {
    if (this.buffers.has(file)) return this.buffers.get(file);
    this.request(file);
    return this.context ? this.decode(file) : null;
  }

  // Forget a big decoded file (a music track no longer playing).
  release(file) {
    this.buffers.delete(file);
    this.loading.delete(file);
    this.decoding.delete(file);
  }

  has(name) {
    return Boolean(this.bank.cues[name]?.length);
  }

  // Plays a cue: the next variant, a little pitch wander, panned by screen side.
  // False when it has no file (yet), is muted, too soon after itself, or every
  // voice is busy with something more important.
  cue(name, { pan = 0, rate = 1, gain = 1 } = {}) {
    const spec = SOUND_CUES[name];
    const files = this.bank.cues[name];
    if (!spec || !files?.length || !this.running() || !this.preferences.sound) return false;
    const now = this.context.currentTime;
    if (spec.gap && now - (this.lastAt.get(name) ?? -Infinity) < spec.gap) return false;
    const index = ((this.cursor.get(name) ?? -1) + 1) % files.length;
    this.cursor.set(name, index);
    const buffer = this.buffers.get(files[index]) || files.map((file) => this.buffers.get(file)).find(Boolean);
    if (!buffer) { this.preload([name]); return false; }
    if (!this.reserveVoice(spec.priority)) return false;
    this.lastAt.set(name, now);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const wander = spec.jitter ? 1 + (Math.random() * 2 - 1) * spec.jitter : 1;
    source.playbackRate.value = Math.max(.5, Math.min(2, rate * wander));
    const level = this.context.createGain();
    level.gain.value = spec.gain * gain;
    source.connect(level);
    if (pan && this.context.createStereoPanner) {
      const panner = this.context.createStereoPanner();
      panner.pan.value = Math.max(-.85, Math.min(.85, pan));
      level.connect(panner).connect(this.buses[spec.bus]);
    } else level.connect(this.buses[spec.bus]);
    source.onended = () => this.voices.delete(source);
    this.voices.set(source, spec.priority);
    source.start();
    return true;
  }

  reserveVoice(priority) {
    if (this.voices.size < VOICE_CAP) return true;
    let victim = null, lowest = Infinity;
    for (const [source, voicePriority] of this.voices) if (voicePriority < lowest) { victim = source; lowest = voicePriority; }
    if (!victim || lowest >= priority) return false;
    try { victim.stop(); } catch { /* already ended */ }
    this.voices.delete(victim);
    return true;
  }

  // A boss roar or a sting: the music steps back for a moment.
  duckMusic(ms = 900, level = .35) {
    const gain = this.buses?.music?.gain;
    if (!gain) return;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(level, now + .08);
    gain.linearRampToValueAtTime(level, now + ms / 1000);
    gain.linearRampToValueAtTime(1, now + ms / 1000 + .6);
  }

  destroy() {
    for (const type of ['pointerdown', 'keydown', 'touchend']) {
      this.host.removeEventListener?.(type, this.unlockFromGesture, { capture: true });
    }
    this.doc?.removeEventListener?.('visibilitychange', this.onVisibility);
    this.host.removeEventListener?.('pagehide', this.onPageHide);
    this.host.removeEventListener?.('pageshow', this.onPageShow);
    this.music.destroy();
    for (const source of this.voices.keys()) { try { source.stop(); } catch { /* ended */ } }
    this.voices.clear();
    this.context?.close?.().catch?.(() => {});
    this.context = null;
  }
}

// Screen side of a world point as a stereo position (-1 left .. 1 right).
export function screenPan(scene, x) {
  const camera = scene?.cameras?.main;
  if (!camera || !Number.isFinite(x)) return 0;
  const view = camera.worldView;
  if (!view?.width) return 0;
  return Math.max(-1, Math.min(1, ((x - view.x) / view.width) * 2 - 1)) * .7;
}
