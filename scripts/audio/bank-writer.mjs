// Writes finished sounds into the game's sound bank (assets/audio): small mono WAVs
// for cues, MP3 for music and stings, and assets/audio/bank.json listing them.
// Every URL carries a content hash, so a changed sound is never served stale.
// Shared by process-suno.mjs (Suno takes) and build-library.mjs (free libraries).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOUND_CUES } from '../../src/audio/soundBank.js';
import { writeWav } from './suno-dsp.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT = path.join(ROOT, 'assets/audio');
const BANK = path.join(OUT, 'bank.json');

const hash = (bytes) => crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 8);
const url = (file, bytes) => `./${path.relative(ROOT, file).replaceAll('\\', '/')}?v=${hash(bytes)}`;

export class BankWriter {
  constructor({ dry = false } = {}) {
    this.dry = dry;
    this.bytes = 0;
    const bank = fs.existsSync(BANK) ? JSON.parse(fs.readFileSync(BANK, 'utf8')) : {};
    this.bank = { cues: bank.cues || {}, music: bank.music || {}, stings: bank.stings || {} };
  }

  write(file, bytes) {
    this.bytes += bytes.length;
    if (this.dry) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }

  removeOld(dir, prefix) {
    if (this.dry || !fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) if (name.startsWith(prefix)) fs.rmSync(path.join(dir, name));
  }

  // One cue's variants, each a mono Float32Array at `rate`.
  cue(name, sounds, rate) {
    if (!SOUND_CUES[name]) throw new Error(`unknown cue ${name}`);
    const dir = path.join(OUT, 'sfx');
    this.removeOld(dir, `${name}-`);
    this.bank.cues[name] = sounds.map((sound, index) => {
      const file = path.join(dir, `${name}-${index + 1}.wav`);
      const bytes = writeWav(sound, rate);
      this.write(file, bytes);
      return url(file, bytes);
    });
  }

  music(track, mp3, loopStart, loopEnd) {
    const file = path.join(OUT, 'music', `${track}.mp3`);
    this.write(file, mp3);
    this.bank.music[track] = { file: url(file, mp3), loopStart: +loopStart.toFixed(5), loopEnd: +loopEnd.toFixed(5) };
  }

  sting(name, mp3) {
    const file = path.join(OUT, 'music', `sting-${name}.mp3`);
    this.write(file, mp3);
    this.bank.stings[name] = { file: url(file, mp3) };
  }

  save() {
    if (!this.dry) fs.writeFileSync(BANK, `${JSON.stringify(this.bank, null, 2)}\n`);
  }
}

export async function loadEncoder() {
  for (const name of ['@breezystack/lamejs', 'lamejs']) {
    try {
      const module = await import(name);
      const lame = module.default?.Mp3Encoder ? module.default : module;
      if (lame.Mp3Encoder) return lame;
    } catch { /* not installed */ }
  }
  return null;
}

// channels: one (mono) or two (stereo) Float32Arrays of equal length.
export function encodeMp3(lame, channels, rate, kbps = 96) {
  const encoder = new lame.Mp3Encoder(channels.length, rate, kbps);
  const pcm = channels.map((samples) => Int16Array.from(samples, (value) => Math.max(-32768, Math.min(32767, Math.round(value * 32767)))));
  const chunks = [];
  for (let at = 0; at < pcm[0].length; at += 1152) {
    const frame = encoder.encodeBuffer(...pcm.map((channel) => channel.subarray(at, at + 1152)));
    if (frame.length) chunks.push(Buffer.from(frame));
  }
  const tail = encoder.flush();
  if (tail.length) chunks.push(Buffer.from(tail));
  return Buffer.concat(chunks);
}
