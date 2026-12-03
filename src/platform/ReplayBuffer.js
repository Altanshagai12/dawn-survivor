export const REPLAY_MS = 5000;
export const REPLAY_FPS = 20;
export const REPLAY_MAX_BYTES = 12 * 1024 * 1024;

export class ReplayBuffer {
  constructor() { this.reset(); }
  reset() { this.frames = []; this.audio = []; this.bytes = 0; }
  addFrame(time, blob) {
    if (!blob?.size || blob.size > REPLAY_MAX_BYTES) return;
    this.frames.push({ time, blob }); this.bytes += blob.size;
    // Retain one frame preceding the cutoff so playback starts immediately.
    while (this.frames.length > 1 && (this.frames[1].time <= time - REPLAY_MS
      || this.frames.length > REPLAY_FPS * 5 + 2 || this.bytes > REPLAY_MAX_BYTES)) {
      this.bytes -= this.frames.shift().blob.size;
    }
  }
  addAudio(time, samples, sampleRate) {
    this.audio.push({ time, samples, sampleRate });
    while (this.audio.length && (this.audio[0].time < time - REPLAY_MS - 100 || this.audio.length > 300)) this.audio.shift();
  }
  snapshot(end) {
    const frames = this.frames.filter((frame) => frame.time <= end);
    const start = Math.max(end - REPLAY_MS, frames[0]?.time ?? end);
    let index = 0;
    while (index + 1 < frames.length && frames[index + 1].time <= start) index++;
    return { frames: frames.slice(index), audio: this.audio.filter((chunk) => chunk.time >= start && chunk.time <= end + 50), start, end, duration: end - start };
  }
}

export function replayFrameAt(frames, time) {
  let index = 0;
  while (index + 1 < frames.length && frames[index + 1].time <= time) index++;
  return index;
}

export function replayAudioSamples(clip, sampleRate) {
  const output = new Float32Array(Math.ceil(clip.duration / 1000 * sampleRate));
  for (const chunk of clip.audio) {
    if (chunk.sampleRate !== sampleRate) continue;
    const offset = Math.round((chunk.time - clip.start) / 1000 * sampleRate) - chunk.samples.length;
    const from = Math.max(0, -offset);
    const count = Math.min(chunk.samples.length - from, output.length - Math.max(0, offset));
    if (count > 0) output.set(chunk.samples.subarray(from, from + count), Math.max(0, offset));
  }
  return output;
}
