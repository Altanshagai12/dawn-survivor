// Plain-number audio tools for scripts/audio/process-suno.mjs: read and write WAV,
// cut a take into its separate sounds at the silences, set loudness, and find
// sample-exact loop points in a music track. No dependencies; mono Float32 inside.

export function readWav(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const text = (at, length) => String.fromCharCode(...buffer.subarray(at, at + length));
  if (text(0, 4) !== 'RIFF' || text(8, 4) !== 'WAVE') throw new Error('not a WAV file');
  let format = null, data = null;
  for (let at = 12; at + 8 <= buffer.length;) {
    const id = text(at, 4), size = view.getUint32(at + 4, true), body = at + 8;
    if (id === 'fmt ') {
      let code = view.getUint16(body, true);
      if (code === 0xfffe && size >= 26) code = view.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE
      format = { code, channels: view.getUint16(body + 2, true), rate: view.getUint32(body + 4, true), bits: view.getUint16(body + 14, true) };
    } else if (id === 'data') data = { at: body, size: Math.min(size, buffer.length - body) };
    at = body + size + (size & 1);
  }
  if (!format || !data) throw new Error('WAV without fmt or data');
  const { code, channels, bits } = format;
  const bytes = bits / 8, frames = Math.floor(data.size / (bytes * channels));
  const read = code === 3 && bits === 32 ? (o) => view.getFloat32(o, true)
    : code === 3 && bits === 64 ? (o) => view.getFloat64(o, true)
    : code === 1 && bits === 16 ? (o) => view.getInt16(o, true) / 32768
    : code === 1 && bits === 24 ? (o) => ((view.getUint8(o) | (view.getUint8(o + 1) << 8) | (view.getInt8(o + 2) << 16)) / 8388608)
    : code === 1 && bits === 32 ? (o) => view.getInt32(o, true) / 2147483648
    : code === 1 && bits === 8 ? (o) => (view.getUint8(o) - 128) / 128
    : null;
  if (!read) throw new Error(`unsupported WAV format ${code}/${bits}-bit`);
  const mono = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) sum += read(data.at + (frame * channels + channel) * bytes);
    mono[frame] = sum / channels;
  }
  return { rate: format.rate, samples: mono };
}

// 16-bit PCM mono WAV.
export function writeWav(samples, rate) {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + samples.length * 2, 4); out.write('WAVE', 8);
  out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(samples.length * 2, 40);
  for (let index = 0; index < samples.length; index++) {
    const value = Math.max(-1, Math.min(1, samples[index]));
    out.writeInt16LE(Math.round(value < 0 ? value * 32768 : value * 32767), 44 + index * 2);
  }
  return out;
}

export const toDb = (value) => (value > 0 ? 20 * Math.log10(value) : -Infinity);
export const fromDb = (db) => 10 ** (db / 20);

export function peak(samples) {
  let top = 0;
  for (const value of samples) top = Math.max(top, Math.abs(value));
  return top;
}

export function rms(samples) {
  let sum = 0;
  for (const value of samples) sum += value * value;
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

// RMS per window (default 5 ms), in dBFS.
export function envelopeDb(samples, rate, windowMs = 5) {
  const size = Math.max(1, Math.round(rate * windowMs / 1000));
  const out = new Float32Array(Math.ceil(samples.length / size));
  for (let index = 0; index < out.length; index++) {
    out[index] = toDb(rms(samples.subarray(index * size, (index + 1) * size)));
  }
  return { db: out, size };
}

// The separate sounds of one take: runs of sound split by at least `gapMs` of
// quiet (quiet = 40 dB under the take's peak, never above -60 dBFS... nor below).
// Each slice keeps a little air before and its decay after.
export function sliceSounds(samples, rate, { gapMs = 220, minMs = 30, rangeDb = 40, preMs = 4, postMs = 40 } = {}) {
  const { db, size } = envelopeDb(samples, rate);
  const threshold = Math.max(toDb(peak(samples)) - rangeDb, -60);
  const gapWindows = Math.ceil(gapMs / 5);
  const runs = [];
  let start = -1, lastLoud = -1;
  for (let index = 0; index < db.length; index++) {
    if (db[index] < threshold) continue;
    if (start < 0) start = index;
    else if (index - lastLoud > gapWindows) { runs.push([start, lastLoud]); start = index; }
    lastLoud = index;
  }
  if (start >= 0) runs.push([start, lastLoud]);
  return runs
    .map(([first, last]) => [
      Math.max(0, first * size - Math.round(rate * preMs / 1000)),
      Math.min(samples.length, (last + 1) * size + Math.round(rate * postMs / 1000)),
    ])
    .filter(([from, to]) => (to - from) / rate * 1000 >= minMs)
    .map(([from, to]) => samples.slice(from, to));
}

// Short fades so a cut never clicks.
export function fade(samples, rate, inMs = 3, outMs = 20) {
  const out = samples.slice();
  const fadeIn = Math.min(Math.round(rate * inMs / 1000), out.length >> 2);
  const fadeOut = Math.min(Math.round(rate * outMs / 1000), out.length >> 1);
  for (let index = 0; index < fadeIn; index++) out[index] *= index / fadeIn;
  for (let index = 0; index < fadeOut; index++) out[out.length - 1 - index] *= index / fadeOut;
  return out;
}

// Loudness by RMS of the loud part (windows within 20 dB of the loudest), then a
// peak ceiling: every cue of a kind sits at the same level.
export function normalize(samples, rate, targetDb, ceilingDb = -1) {
  const { db } = envelopeDb(samples, rate, 20);
  const loudest = Math.max(...db);
  const loud = [...db].filter((value) => value > loudest - 20);
  const level = loud.length ? toDb(Math.sqrt(loud.reduce((sum, value) => sum + fromDb(value) ** 2, 0) / loud.length)) : -Infinity;
  if (!Number.isFinite(level)) return samples.slice();
  let gain = fromDb(targetDb - level);
  const top = peak(samples) * gain;
  if (top > fromDb(ceilingDb)) gain *= fromDb(ceilingDb) / top;
  return samples.map((value) => value * gain);
}

function correlation(samples, a, b, length) {
  let sum = 0, ea = 0, eb = 0;
  for (let index = 0; index < length; index++) {
    const x = samples[a + index], y = samples[b + index];
    sum += x * y; ea += x * x; eb += y * y;
  }
  return ea && eb ? sum / Math.sqrt(ea * eb) : 0;
}

// Loop points of a music take: the end of the loop is the place in the later part
// of the track whose next few seconds sound most like the seconds after loopStart
// (matched on a 10 ms loudness envelope, then sample-exact on the waveform), so
// jumping from loopEnd back to loopStart is seamless. Returns seconds and a 0..1
// score; under ~.6 the take has no clean repeat and the loop should be set by hand.
export function findLoop(samples, rate, { loopStart = 8, minLoop = 30, windowS = 4 } = {}) {
  const hop = Math.round(rate / 100);
  const env = envelopeDb(samples, rate, 10).db.map((value) => Math.max(value, -80) + 80);
  const startHop = Math.round(loopStart * 100);
  const span = Math.round(windowS * 100);
  const latestHop = env.length - span - 1;
  let best = { hop: -1, score: -Infinity };
  for (let candidate = startHop + minLoop * 100; candidate <= latestHop; candidate++) {
    const score = correlation(env, startHop, candidate, span);
    if (score > best.score) best = { hop: candidate, score };
  }
  if (best.hop < 0) return null;
  const start = startHop * hop;
  const window = Math.min(4096, samples.length - best.hop * hop - hop * 2);
  let end = best.hop * hop, fine = -Infinity;
  for (let offset = -hop; offset <= hop; offset++) {
    const at = best.hop * hop + offset;
    if (at <= start || at + window > samples.length) continue;
    const score = correlation(samples, start, at, window);
    if (score > fine) { fine = score; end = at; }
  }
  return { loopStart: start / rate, loopEnd: end / rate, score: Math.min(best.score, Math.max(0, fine)) };
}
