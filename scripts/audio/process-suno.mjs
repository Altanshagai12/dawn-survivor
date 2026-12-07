#!/usr/bin/env node
// Turns Suno takes into the game's sound bank (assets/audio):
//   1. reads every WAV in the source folder (see suno-manifest.mjs for the names),
//   2. cuts each take into its separate sounds at the silences,
//   3. trims, fades and sets every sound of a kind to the same loudness,
//   4. finds sample-exact loop points in the music,
//   5. writes sounds as small mono WAVs and music/stings as mono MP3 (bank-writer.mjs).
// Takes not in the folder keep what the bank already had. Sounds from free
// libraries go through build-library.mjs instead.
//
//   node scripts/audio/process-suno.mjs [--src <folder>] [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { BankWriter, ROOT, encodeMp3, loadEncoder } from './bank-writer.mjs';
import { fade, findLoop, normalize, readWav, sliceSounds } from './suno-dsp.mjs';
import { LEVELS, MUSIC, SFX, STINGS } from './suno-manifest.mjs';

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
  const writer = new BankWriter({ dry: DRY });
  const report = [], missing = [];

  for (const spec of SFX) {
    const files = takes.get(spec.take);
    if (!files) { missing.push(spec.take); continue; }
    const { rate, sounds } = sfxSounds(files, spec);
    if (spec.order && sounds.length !== spec.order.length) {
      report.push(`SKIP ${spec.take}: heard ${sounds.length} sounds, expected ${spec.order.length} (${spec.order.join(', ')})`);
      continue;
    }
    const groups = spec.order ? spec.order.map((cue, index) => [cue, [sounds[index]]])
      : [[spec.cue, sounds.slice(0, spec.max || sounds.length)]];
    for (const [cue, list] of groups) {
      if (!list.length) { report.push(`SKIP ${spec.take}: no sound found`); continue; }
      writer.cue(cue, list, rate);
      const lengths = list.map((sound) => `${Math.round(sound.length / rate * 1000)}ms`).join(' ');
      report.push(`ok   ${cue.padEnd(34)} ${list.length} variant(s)  ${lengths}`);
    }
  }

  const lame = await loadEncoder();
  for (const spec of [...MUSIC, ...STINGS]) {
    const files = takes.get(spec.take);
    if (!files) { missing.push(spec.take); continue; }
    if (!lame) { report.push(`SKIP ${spec.take}: no MP3 encoder installed (npm i -D @breezystack/lamejs)`); continue; }
    const wav = readWav(fs.readFileSync(files[0]));
    let samples = normalize(wav.samples, wav.rate, LEVELS[spec.track ? 'music' : 'sting']);
    if (spec.track) {
      const loop = findLoop(samples, wav.rate, { loopStart: spec.loopStart });
      if (!loop) { report.push(`SKIP ${spec.take}: too short to loop`); continue; }
      // Nothing after the loop end is ever heard.
      samples = fade(samples.slice(0, Math.ceil((loop.loopEnd + .3) * wav.rate)), wav.rate, 5, 0);
      writer.music(spec.track, encodeMp3(lame, [samples], wav.rate), loop.loopStart, loop.loopEnd);
      const warn = loop.score < .6 ? '  (weak match: set loopStart by hand)' : '';
      report.push(`ok   music ${spec.track.padEnd(28)} loop ${loop.loopStart.toFixed(2)}-${loop.loopEnd.toFixed(2)}s score ${loop.score.toFixed(2)}${warn}`);
    } else {
      const [sting] = sliceSounds(samples, wav.rate, { gapMs: 1e9, postMs: 120 });
      writer.sting(spec.sting, encodeMp3(lame, [fade(sting, wav.rate, 3, 60)], wav.rate, 112));
      report.push(`ok   sting ${spec.sting.padEnd(28)} ${(sting.length / wav.rate).toFixed(2)}s`);
    }
  }

  writer.save();
  console.log(report.join('\n'));
  if (missing.length) console.log(`\nnot in ${SRC} yet (kept as before): ${missing.join(', ')}`);
  console.log(`\n${DRY ? 'would write' : 'wrote'} ${(writer.bytes / 1024).toFixed(0)} KB`);
}

main().catch((error) => { console.error(error.message); process.exit(1); });
