#!/usr/bin/env node
// Builds the game's sound bank from free-library recordings (CC0 / royalty-free,
// listed in assets/audio/CREDITS.md). library-picks.mjs says which part of which
// file becomes which cue; this script cuts it out, resamples, layers, trims, fades,
// sets every sound of a kind to the same loudness and writes the bank through
// bank-writer.mjs. Cues without a pick keep what the bank already had.
//
//   node scripts/audio/build-library.mjs [--src <folder>] [--only <cue,...>] [--dry]
//
// The library folder (default ../dawn-survivor-audio-src/library) holds the
// unpacked downloads; it is not part of the repository.
import path from 'node:path';
import { BankWriter, ROOT, encodeMp3, loadEncoder } from './bank-writer.mjs';
import { concat, loadAudio, mix, resample, soundSpan, trimSilence } from './library-dsp.mjs';
import { CUES, MUSIC, STINGS } from './library-picks.mjs';
import { envelopeDb, fade, fromDb, normalize, peak, toDb } from './suno-dsp.mjs';
import { LEVELS, SFX } from './suno-manifest.mjs';

const argv = process.argv.slice(2);
const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const SRC = path.resolve(option('--src', path.join(ROOT, '../dawn-survivor-audio-src/library')));
const ONLY = option('--only', '').split(',').filter(Boolean);
const DRY = argv.includes('--dry');
const SFX_RATE = 32000;     // effects: everything a phone speaker can play, half the bytes of 44.1k
const SHOT_RATE = 44100;    // gunshots keep their crack
const MUSIC_RATE = 44100;

// cue -> loudness kind, from the Suno manifest (the same targets for both sources).
const CUE_LEVEL = new Map(SFX.flatMap((spec) => (spec.order || [spec.cue]).map((cue) => [cue, spec.level])));

const cache = new Map();
async function source(file, rate, speed = 1) {
  const key = `${file}|${rate}|${speed}`;
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      const audio = await loadAudio(path.join(SRC, file));
      return resample(audio.samples, audio.rate, rate, { speed });
    })());
  }
  return cache.get(key);
}

// [from, to] sample bounds of the separate sounds in a file (as sliceSounds cuts them).
function soundBounds(samples, rate, { gapMs = 200, rangeDb = 40 } = {}) {
  const { db, size } = envelopeDb(samples, rate);
  const threshold = Math.max(toDb(peak(samples)) - rangeDb, -60);
  const runs = [];
  let start = -1, lastLoud = -1;
  for (let index = 0; index < db.length; index++) {
    if (db[index] < threshold) continue;
    if (start < 0) start = index;
    else if (index - lastLoud > gapMs / 5) { runs.push([start, lastLoud]); start = index; }
    lastLoud = index;
  }
  if (start >= 0) runs.push([start, lastLoud]);
  return runs.map(([first, last]) => [first * size, Math.min(samples.length, (last + 1) * size)]);
}

// One pick -> samples at `rate`:
//   file, and either part (n-th separate sound, keeping tailMs after it, never into
//   the next one) or at: [fromS, toS]; then speed (pitch), gainDb, maxMs, and
//   layers: more picks mixed in, each with offsetMs.
async function render(pick, rate) {
  const all = await source(pick.file, rate, pick.speed || 1);
  let samples;
  if (pick.at) {
    samples = all.slice(Math.round(pick.at[0] * rate), Math.round(pick.at[1] * rate));
  } else {
    const bounds = soundBounds(all, rate, pick);
    const index = pick.part || 0;
    if (!bounds[index]) throw new Error(`${pick.file}: no sound #${index} (found ${bounds.length})`);
    const [from] = bounds[index];
    const next = bounds[index + 1]?.[0] ?? all.length;
    const to = Math.min(next, bounds[index][1] + Math.round(rate * (pick.tailMs ?? 60) / 1000));
    samples = all.slice(Math.max(0, from - Math.round(rate * .003)), to);
  }
  if (pick.trim !== false) samples = trimSilence(samples, rate, { rangeDb: pick.trimDb ?? 48 });
  if (pick.maxMs) samples = samples.slice(0, Math.round(rate * pick.maxMs / 1000));
  if (pick.gainDb) samples = samples.map((value) => value * fromDb(pick.gainDb));
  if (pick.layers?.length) {
    const layers = [{ samples }];
    for (const layer of pick.layers) {
      layers.push({ samples: await render(layer, rate), offset: Math.round(rate * (layer.offsetMs || 0) / 1000) });
    }
    samples = mix(layers);
    if (pick.maxMs) samples = samples.slice(0, Math.round(rate * pick.maxMs / 1000));
  }
  const length = samples.length / rate * 1000;
  return fade(samples, rate, pick.fadeInMs ?? 2, pick.fadeOutMs ?? Math.min(120, length * .3));
}

// Gain that brings samples to the target loudness (normalize's measure), peaks
// under -1 dBFS.
function loudnessGain(mono, rate, targetDb) {
  const scaled = normalize(mono, rate, targetDb);
  const top = peak(mono);
  return top ? peak(scaled) / top : 1;
}

async function buildCue(name, picks, writer, report) {
  const rate = name.endsWith('.shot') ? SHOT_RATE : SFX_RATE;
  const level = LEVELS[CUE_LEVEL.get(name)];
  if (level === undefined) throw new Error(`no loudness kind for ${name}`);
  const sounds = [];
  for (const pick of picks) {
    const samples = await render(pick, rate);
    sounds.push(normalize(samples, rate, level + (pick.levelDb || 0)));
  }
  writer.cue(name, sounds, rate);
  report.push(`ok   ${name.padEnd(36)} ${sounds.length} × ${sounds.map((s) => Math.round(s.length / rate * 1000)).join('/')} ms`);
}

// A looping track (mono unless stereo: true). loop: 'whole' (the file is one seamless loop) or
// { introS, loopS } (an intro, then a loop of loopS seconds). The first second of
// the loop is appended after its end so the loop points sit inside real audio
// whatever delay the MP3 decoder adds at the start.
async function buildTrack(track, spec, lame, writer, report) {
  const audio = await loadAudio(path.join(SRC, spec.file), { stereo: true });
  let channels = spec.stereo && audio.channels.length > 1 ? audio.channels.slice(0, 2) : [audio.samples];
  channels = channels.map((channel) => resample(channel, audio.rate, MUSIC_RATE));
  if (spec.intro) {
    const intro = await loadAudio(path.join(SRC, spec.intro), { stereo: true });
    const introChannels = (spec.stereo && intro.channels.length > 1 ? intro.channels.slice(0, 2) : [intro.samples])
      .map((channel) => resample(channel, intro.rate, MUSIC_RATE));
    while (introChannels.length < channels.length) introChannels.push(introChannels[0]);
    channels = channels.map((channel, index) => concat([introChannels[index], channel]));
    spec = { ...spec, introS: introChannels[0].length / MUSIC_RATE };
  }
  const introS = spec.introS || 0;
  const total = channels[0].length / MUSIC_RATE;
  const loopS = spec.loopS || total - introS;
  const head = spec.introS ? introS : 1;   // a whole-file loop starts 1 s in
  const loopStart = head, loopEnd = head + loopS;
  const loopFrom = Math.round(introS * MUSIC_RATE);
  const loopTo = Math.round((introS + loopS) * MUSIC_RATE);
  channels = channels.map((channel) => {
    const loop = channel.slice(loopFrom, loopTo);
    const tail = loop.slice(0, Math.round((head - introS + 1.5) * MUSIC_RATE));
    const body = spec.introS ? channel.slice(0, loopTo) : loop;
    return concat([body, tail]);
  });
  const mono = channels.length > 1 ? channels[0].map((value, index) => (value + channels[1][index]) / 2) : channels[0];
  const gain = loudnessGain(mono, MUSIC_RATE, LEVELS.music + (spec.levelDb || 0));
  channels = channels.map((channel) => channel.map((value) => value * gain));
  const mp3 = encodeMp3(lame, channels, MUSIC_RATE, spec.kbps || (channels.length > 1 ? 160 : 96));
  writer.music(track, mp3, loopStart, loopEnd);
  report.push(`ok   music ${track.padEnd(30)} ${total.toFixed(1)} s, loop ${loopStart.toFixed(2)}–${loopEnd.toFixed(2)} s, ${(mp3.length / 1024).toFixed(0)} KB`);
}

async function buildSting(name, spec, lame, writer, report) {
  const audio = await loadAudio(path.join(SRC, spec.file), { stereo: true });
  let channels = [audio.samples].map((channel) => resample(channel, audio.rate, MUSIC_RATE, { speed: spec.speed || 1 }));
  if (spec.at) channels = channels.map((channel) => channel.slice(Math.round(spec.at[0] * MUSIC_RATE), Math.round(spec.at[1] * MUSIC_RATE)));
  const mono = channels.length > 1 ? channels[0].map((value, index) => (value + channels[1][index]) / 2) : channels[0];
  const [from, to] = soundSpan(mono, MUSIC_RATE, { rangeDb: 54, postMs: 80 });
  const trimmed = mono.slice(from, to);
  channels = channels.map((channel) => channel.slice(from, to));
  const gain = loudnessGain(trimmed, MUSIC_RATE, LEVELS.sting + (spec.levelDb || 0));
  const outMs = spec.fadeOutMs ?? Math.min(400, trimmed.length / MUSIC_RATE * 250);
  channels = channels.map((channel) => fade(channel.map((value) => value * gain), MUSIC_RATE, 3, outMs));
  const mp3 = encodeMp3(lame, channels, MUSIC_RATE, 112);
  writer.sting(name, mp3);
  report.push(`ok   sting ${name.padEnd(30)} ${(trimmed.length / MUSIC_RATE).toFixed(2)} s, ${(mp3.length / 1024).toFixed(0)} KB`);
}

async function main() {
  const writer = new BankWriter({ dry: DRY });
  const report = [];
  const wanted = (name) => !ONLY.length || ONLY.includes(name);
  for (const [name, picks] of Object.entries(CUES)) if (wanted(name)) await buildCue(name, picks, writer, report);
  const lame = await loadEncoder();
  if (!lame) throw new Error('MP3 encoder missing: npm i -D @breezystack/lamejs');
  for (const [track, spec] of Object.entries(MUSIC)) if (wanted(`music.${track}`)) await buildTrack(track, spec, lame, writer, report);
  for (const [name, spec] of Object.entries(STINGS)) if (wanted(`sting.${name}`)) await buildSting(name, spec, lame, writer, report);
  writer.save();
  console.log(report.join('\n'));
  console.log(`\n${DRY ? 'would write' : 'wrote'} ${(writer.bytes / 1024).toFixed(0)} KB`);
}

main().catch((error) => { console.error(error.stack || error.message); process.exit(1); });
