// Helpers for sounds taken from free libraries (see library-picks.mjs): read any
// format, change the sample rate, cut off silence, mix layers.
import fs from 'node:fs';
import decode from 'audio-decode';
import { envelopeDb, peak, readWav, toDb } from './suno-dsp.mjs';

// Any audio file -> { rate, samples } as mono floats (plus `channels`, each one
// as decoded, when `stereo` is asked for). WAVs are read directly when mono will
// do; OGG, MP3 and FLAC go through audio-decode (a dev-only tool).
export async function loadAudio(file, { stereo = false } = {}) {
  const bytes = fs.readFileSync(file);
  if (!stereo && /\.wav$/i.test(file)) {
    try { return readWav(bytes); } catch { /* an unusual WAV: let the decoder try */ }
  }
  const { channelData, sampleRate } = await decode(bytes);
  if (!channelData?.length || !channelData[0].length) throw new Error(`${file}: decoded to nothing`);
  const mono = new Float32Array(channelData[0].length);
  for (const data of channelData) {
    for (let index = 0; index < mono.length; index++) mono[index] += data[index] / channelData.length;
  }
  return { rate: sampleRate, samples: mono, channels: channelData };
}

// Windowed-sinc resampling (Blackman window), low-passed under the lower of the
// two Nyquist limits so nothing folds back. Played at `speed` (> 1 = faster and
// higher), the same call also shifts pitch.
export function resample(samples, from, to, { speed = 1, zeroCrossings = 16 } = {}) {
  const source = from * speed;
  if (Math.abs(source - to) < 1e-6) return samples.slice();
  const ratio = to / source;
  const cutoff = Math.min(1, ratio) * .96;
  const half = Math.ceil(zeroCrossings / cutoff);
  const out = new Float32Array(Math.max(1, Math.floor(samples.length * ratio)));
  for (let index = 0; index < out.length; index++) {
    const center = index / ratio;
    const first = Math.max(0, Math.ceil(center - half));
    const last = Math.min(samples.length - 1, Math.floor(center + half));
    let sum = 0;
    for (let at = first; at <= last; at++) {
      const x = at - center;
      const window = .42 + .5 * Math.cos(Math.PI * x / half) + .08 * Math.cos(2 * Math.PI * x / half);
      const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
      sum += samples[at] * sinc * window;
    }
    out[index] = sum;
  }
  return out;
}

// The sound without the silence around it: everything between the first and the
// last 2 ms window within `rangeDb` of the peak (never quieter than floorDb),
// keeping a little air before and the decay after.
export function soundSpan(samples, rate, { rangeDb = 48, floorDb = -66, preMs = 2, postMs = 30 } = {}) {
  const { db, size } = envelopeDb(samples, rate, 2);
  const threshold = Math.max(toDb(peak(samples)) - rangeDb, floorDb);
  let first = 0, last = db.length - 1;
  while (first < db.length && db[first] < threshold) first++;
  while (last > first && db[last] < threshold) last--;
  if (first >= db.length) return [0, 0];
  return [Math.max(0, first * size - Math.round(rate * preMs / 1000)),
    Math.min(samples.length, (last + 1) * size + Math.round(rate * postMs / 1000))];
}

export function trimSilence(samples, rate, options) {
  return samples.slice(...soundSpan(samples, rate, options));
}

// Sum of layers, each { samples, gain, offset (samples) }.
export function mix(layers) {
  const length = Math.max(...layers.map(({ samples, offset = 0 }) => offset + samples.length));
  const out = new Float32Array(length);
  for (const { samples, gain = 1, offset = 0 } of layers) {
    for (let index = 0; index < samples.length; index++) out[offset + index] += samples[index] * gain;
  }
  return out;
}

export function concat(parts) {
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
