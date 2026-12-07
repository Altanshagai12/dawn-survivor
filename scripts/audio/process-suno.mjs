#!/usr/bin/env node
// Turns the Suno takes into the game's sound bank (assets/audio):
//   1. reads every WAV in the source folder (see suno-manifest.mjs for the names),
//   2. cuts each take into its separate sounds at the silences,
//   3. trims, fades and sets every sound of a kind to the same loudness,
//   4. finds sample-exact loop points in the music,
//   5. writes sounds as small mono WAVs and music/stings as mono MP3,
//   6. lists them all in assets/audio/bank.json (each URL carries a content hash,
//      so a changed sound is never served stale).
// Takes not in the folder keep what the bank already had.
//
//   node scripts/audio/process-suno.mjs [--src <folder>] [--dry]
//
// MP3 needs an encoder: `npm i -D @breezystack/lamejs` (asked before installing).
// Without it the sounds are still written and music/stings are skipped.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOUND_CUES } from '../../src/audio/soundBank.js';
import { fade, findLoop, normalize, readWav, sliceSounds, writeWav } from './suno-dsp.mjs';
import { LEVELS, MUSIC, SFX, STINGS } from './suno-manifest.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'assets/audio');
const BANK = path.join(OUT, 'bank.json');
const argv = process.argv.slice(2);
const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const SRC = path.resolve(option('--src', path.join(ROOT, '../dawn-survivor-audio-src')));
const DRY = argv.includes('--dry');

// take name -> its WAV files (take.wav, take-2.wav, ...), found anywhere under SRC.
function findTakes(folder) {
  const takes = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.wav$/i.test(entry.name)) {
        const name = entry.name.replace(/\.wav$/i, '').toLowerCase();
        const take = name.replace(/-\d+$/, '');
        if (!takes.has(take)) takes.set(take, []);
        takes.get(take).push(full);
      }
    }
  };
  if (fs.existsSync(folder)) walk(folder);
  for (const files of takes.values()) files.sort();
  return takes;
}

const hash = (bytes) => crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 8);
const url = (file, bytes) => `./${path.relative(ROOT, file).replaceAll('\\', '/')}?v=${hash(bytes)}`;

async function loadEncoder() {
  for (const name of ['@breezystack/lamejs', 'lamejs']) {
    try {
      const module = await import(name);
      const lame = module.default?.Mp3Encoder ? module.default : module;
      if (lame.Mp3Encoder) return lame;
    } catch { /* not installed */ }
  }
  return null;
}

function encodeMp3(lame, samples, rate, kbps = 96) {
  const encoder = new lame.Mp3Encoder(1, rate, kbps);
  const pcm = Int16Array.from(samples, (value) => Math.max(-32768, Math.min(32767, Math.round(value * 32767))));
  const chunks = [];
  for (let at = 0; at < pcm.length; at += 1152) {
    const frame = encoder.encodeBuffer(pcm.subarray(at, at + 1152));
    if (frame.length) chunks.push(Buffer.from(frame));
  }
  const tail = encoder.flush();
  if (tail.length) chunks.push(Buffer.from(tail));
  return Buffer.concat(chunks);
}

function write(file, bytes) {
  if (DRY) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

function removeOld(dir, prefix) {
  if (DRY || !fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) if (name.startsWith(prefix)) fs.rmSync(path.join(dir, name));
}

function sfxSounds(files, spec) {
  const sounds = [];
  let rate = 0;
  for (const file of files) {
    const wav = readWav(fs.readFileSync(file));
    if (rate && wav.rate !== rate) throw new Error(`${spec.take}: takes have different sample rates`);
    rate = wav.rate;
    sounds.push(...sliceSounds(wav.samples, wav.rate, { gapMs: spec.gapMs ?? 220 }));
  }
  const level = LEVELS[spec.level];
  return { rate, sounds: sounds.map((sound) => normalize(fade(sound, rate, 3, Math.min(40, sound.length / rate * 250)), rate, level)) };
}

async function main() {
  const takes = findTakes(SRC);
  if (!takes.size) {
    console.log(`No WAV takes in ${SRC}. Save the Suno downloads there (names: audio/suno-brief.md).`);
    process.exit(1);
  }
  const bank = fs.existsSync(BANK) ? JSON.parse(fs.readFileSync(BANK, 'utf8')) : {};
  bank.cues ||= {}; bank.music ||= {}; bank.stings ||= {};
  const report = [], missing = [];
  let bytesTotal = 0;

  for (const spec of SFX) {
    const files = takes.get(spec.take);
    if (!files) { missing.push(spec.take); continue; }
    const { rate, sounds } = sfxSounds(files, spec);
    const targets = spec.order || [spec.cue];
    if (spec.order && sounds.length !== spec.order.length) {
      report.push(`SKIP ${spec.take}: heard ${sounds.length} sounds, expected ${spec.order.length} (${spec.order.join(', ')})`);
      continue;
    }
    for (const cue of targets) if (!SOUND_CUES[cue]) throw new Error(`unknown cue ${cue}`);
    const groups = spec.order ? spec.order.map((cue, index) => [cue, [sounds[index]]])
      : [[spec.cue, sounds.slice(0, spec.max || sounds.length)]];
    for (const [cue, list] of groups) {
      if (!list.length) { report.push(`SKIP ${spec.take}: no sound found`); continue; }
      const dir = path.join(OUT, 'sfx');
      removeOld(dir, `${cue}-`);
      bank.cues[cue] = list.map((sound, index) => {
        const file = path.join(dir, `${cue}-${index + 1}.wav`);
        const bytes = writeWav(sound, rate);
        bytesTotal += bytes.length;
        write(file, bytes);
        return url(file, bytes);
      });
      const lengths = list.map((sound) => `${Math.round(sound.length / rate * 1000)}ms`).join(' ');
      report.push(`ok   ${cue.padEnd(34)} ${list.length} variant(s)  ${lengths}`);
    }
  }

  const lame = await loadEncoder();
  const longPieces = [...MUSIC, ...STINGS];
  for (const spec of longPieces) {
    const files = takes.get(spec.take);
    if (!files) { missing.push(spec.take); continue; }
    if (!lame) { report.push(`SKIP ${spec.take}: no MP3 encoder installed (see the top of this file)`); continue; }
    const wav = readWav(fs.readFileSync(files[0]));
    let samples = normalize(wav.samples, wav.rate, LEVELS[spec.track ? 'music' : 'sting']);
    const name = spec.track || `sting-${spec.sting}`;
    const file = path.join(OUT, 'music', `${name}.mp3`);
    if (spec.track) {
      const loop = findLoop(samples, wav.rate, { loopStart: spec.loopStart });
      if (!loop) { report.push(`SKIP ${spec.take}: too short to loop`); continue; }
      // Nothing after the loop end is ever heard.
      samples = fade(samples.slice(0, Math.ceil((loop.loopEnd + .3) * wav.rate)), wav.rate, 5, 0);
      const bytes = encodeMp3(lame, samples, wav.rate);
      bytesTotal += bytes.length;
      write(file, bytes);
      bank.music[spec.track] = { file: url(file, bytes), loopStart: +loop.loopStart.toFixed(5), loopEnd: +loop.loopEnd.toFixed(5) };
      const warn = loop.score < .6 ? '  (weak match: set loopStart by hand)' : '';
      report.push(`ok   music ${spec.track.padEnd(28)} loop ${loop.loopStart.toFixed(2)}-${loop.loopEnd.toFixed(2)}s score ${loop.score.toFixed(2)}${warn}`);
    } else {
      const [sting] = sliceSounds(samples, wav.rate, { gapMs: 1e9, postMs: 120 });
      const bytes = encodeMp3(lame, fade(sting, wav.rate, 3, 60), wav.rate, 112);
      bytesTotal += bytes.length;
      write(file, bytes);
      bank.stings[spec.sting] = { file: url(file, bytes) };
      report.push(`ok   sting ${spec.sting.padEnd(28)} ${(sting.length / wav.rate).toFixed(2)}s`);
    }
  }

  if (!DRY) write(BANK, `${JSON.stringify(bank, null, 2)}\n`);
  console.log(report.join('\n'));
  if (missing.length) console.log(`\nnot in ${SRC} yet (kept as before): ${missing.join(', ')}`);
  console.log(`\n${DRY ? 'would write' : 'wrote'} ${(bytesTotal / 1024).toFixed(0)} KB${DRY ? '' : `; bank: ${path.relative(ROOT, BANK)}`}`);
}

main().catch((error) => { console.error(error.message); process.exit(1); });
