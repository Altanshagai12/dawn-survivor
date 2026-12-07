import { MUSIC_STINGS, MUSIC_TRACKS } from './soundBank.js?build=20261207s';

// Music on the director's music bus: one looping track at a time (menu, battle,
// boss), crossfaded when it changes, looping sample-exactly between the loop points
// the bank gives; and one-shot stings (victory, defeat, boss defeated) that duck the
// loop. Tracks are decoded AudioBuffers, not <audio> elements: an app WebView may
// refuse to start media without a tap, while an unlocked AudioContext plays
// anything. Only the track playing (and the one fading out) stays in memory.
const FADE_S = 1.4;

export class MusicPlayer {
  constructor(director) {
    this.director = director;
    this.want = null;
    this.voice = null;
    this.generation = 0;
  }

  get context() { return this.director.context; }

  play(track) {
    if (!Object.hasOwn(MUSIC_TRACKS, track)) return;
    this.want = track;
    this.sync();
  }

  stop() {
    this.want = null;
    this.sync();
  }

  contextReady() { this.sync(); }
  bankChanged() { this.sync(); }
  preferencesChanged() { this.sync(); }

  async sync() {
    const generation = ++this.generation;
    const entry = this.want && this.director.bank.music[this.want];
    if (!entry || !this.context || !this.director.preferences.music) {
      this.fadeOut();
      return;
    }
    if (this.voice?.track === this.want) return;
    const buffer = await this.director.load(entry.file);
    if (generation !== this.generation || !buffer || !this.context) return;
    this.fadeOut();
    this.voice = this.start(this.want, buffer, entry);
  }

  start(track, buffer, entry) {
    const context = this.context;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const loopStart = Number(entry.loopStart), loopEnd = Number(entry.loopEnd);
    if (loopEnd > loopStart && loopStart >= 0 && loopEnd <= buffer.duration) {
      source.loopStart = loopStart;
      source.loopEnd = loopEnd;
    }
    const gain = context.createGain();
    const now = context.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(MUSIC_TRACKS[track].gain, now + FADE_S);
    source.connect(gain).connect(this.director.bus('music'));
    source.start();
    return { track, file: entry.file, source, gain };
  }

  fadeOut() {
    const voice = this.voice;
    if (!voice) return;
    this.voice = null;
    const now = this.context?.currentTime ?? 0;
    try {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
      voice.gain.gain.linearRampToValueAtTime(0.0001, now + FADE_S);
      voice.source.stop(now + FADE_S + .05);
    } catch { /* context already closed */ }
    voice.source.onended = () => {
      voice.source.disconnect?.();
      voice.gain.disconnect?.();
      // Free the decoded track unless it is wanted again.
      if (this.voice?.file !== voice.file) this.director.release(voice.file);
    };
  }

  async sting(name) {
    const entry = Object.hasOwn(MUSIC_STINGS, name) && this.director.bank.stings[name];
    if (!entry || !this.context || !this.director.preferences.music) return false;
    const buffer = await this.director.load(entry.file);
    if (!buffer || !this.director.running()) return false;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    gain.gain.value = MUSIC_STINGS[name].gain;
    // The sting rides above the ducked loop on the music bus's own output.
    source.connect(gain).connect(this.director.musicGain);
    this.director.duckMusic(buffer.duration * 1000, .25);
    source.start();
    return true;
  }

  destroy() {
    this.want = null;
    this.generation++;
    this.fadeOut();
  }
}
