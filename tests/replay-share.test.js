import test from 'node:test';
import assert from 'node:assert/strict';
import { ReplayBuffer, REPLAY_MAX_BYTES, replayAudioSamples, replayFrameAt } from '../src/platform/ReplayBuffer.js?build=20261203b';
import { replayMime } from '../src/platform/ReplayEncoder.js?build=20261203b';
import { shareReplay } from '../src/platform/FeedReplayShare.js?build=20261203b';
import { ReplayRecorder } from '../src/platform/ReplayRecorder.js?build=20261207s';

test('a long run retains only the latest five seconds with a strict frame and byte budget', () => {
  const buffer = new ReplayBuffer();
  for (let time = 0; time <= 600000; time += 50) buffer.addFrame(time, { size: 40000 });
  const clip = buffer.snapshot(600000);
  assert.equal(clip.start, 595000); assert.equal(clip.end, 600000); assert.equal(clip.duration, 5000);
  assert.equal(clip.frames[0].time, 595000); assert.equal(clip.frames.at(-1).time, 600000);
  assert.ok(buffer.frames.length <= 102); assert.ok(buffer.bytes <= REPLAY_MAX_BYTES);
  buffer.addFrame(600050, { size: REPLAY_MAX_BYTES + 1 });
  assert.ok(buffer.bytes <= REPLAY_MAX_BYTES);
});
test('short runs use the available duration; reset clears the prior death and its audio', () => {
  const buffer = new ReplayBuffer();
  buffer.addFrame(20, { size: 1 }); buffer.addFrame(1020, { size: 1 });
  buffer.addAudio(1000, new Float32Array(20), 1000);
  assert.equal(buffer.snapshot(1050).duration, 1030);
  buffer.reset();
  assert.equal(buffer.snapshot(2000).frames.length, 0); assert.equal(buffer.audio.length, 0);
  buffer.addFrame(90000, { size: 1 });
  assert.equal(buffer.snapshot(90100).duration, 100);
});
test('sparse frame selection holds the preceding frame without replaying older history', () => {
  const frames = [{ time: 100 }, { time: 200 }, { time: 400 }];
  assert.equal(replayFrameAt(frames, 350), 1); assert.equal(replayFrameAt(frames, 999), 2);
});
test('game audio is trimmed to the same five-second timeline and cannot overrun the output', () => {
  const clip = { start: 5000, duration: 5000, audio: [
    { time: 5002, samples: new Float32Array([1, 2, 3, 4]), sampleRate: 1000 },
    { time: 10002, samples: new Float32Array([5, 6, 7, 8]), sampleRate: 1000 },
  ] };
  const samples = replayAudioSamples(clip, 1000);
  assert.equal(samples.length, 5000); assert.deepEqual([...samples.slice(0, 2)], [3, 4]);
  assert.deepEqual([...samples.slice(-2)], [5, 6]);
});
test('prefers MP4 and probes actual recorder support instead of relabelling WebM', () => {
  assert.equal(replayMime({ isTypeSupported: (type) => type === 'video/mp4' }), 'video/mp4');
  assert.equal(replayMime({ isTypeSupported: (type) => type === 'video/webm' }), 'video/webm');
  assert.equal(replayMime({}), null);
});
test('upload then host confirmation carries the video receipt and stable request id on every retry', async () => {
  let encodes = 0, uploads = 0, shares = 0;
  const payloads = [], cache = {}, data = { requestId: 'same-result', text: '10:00 · LV 32' };
  const replay = { encode: async () => { encodes++; return new Blob(['movie'], { type: 'video/mp4' }); } };
  const platform = {
    videoShareMode: () => 'upload',
    uploadFeedVideo: async (_blob, opts) => { uploads++; assert.equal(opts.requestId, data.requestId); return { receipt: 'signed-video' }; },
    shareToFeed: async (payload) => { payloads.push(payload); if (++shares === 1) throw Object.assign(new Error('cancel'), { code: 'CANCELLED' }); return { success: true }; },
  };
  await assert.rejects(shareReplay({ platform, replay, data, cache }));
  assert.equal((await shareReplay({ platform, replay, data, cache })).success, true);
  assert.equal(encodes, 1); assert.equal(uploads, 1);
  assert.deepEqual(payloads, [{ ...data, videoReceipt: 'signed-video' }, { ...data, videoReceipt: 'signed-video' }]);
});
test('upload failure never opens a text-only post and retries reuse the encoded bytes', async () => {
  let encodes = 0, uploads = 0, shares = 0;
  const cache = {}, blobs = [];
  const replay = { encode: async () => { encodes++; return new Blob(['movie']); } };
  const platform = { videoShareMode: () => 'upload', shareToFeed: async () => { shares++; return { success: true }; },
    uploadFeedVideo: async (blob) => { blobs.push(blob); if (++uploads === 1) throw new Error('offline'); return { receipt: 'ok' }; } };
  await assert.rejects(shareReplay({ platform, replay, data: {}, cache })); assert.equal(shares, 0);
  await shareReplay({ platform, replay, data: {}, cache });
  assert.equal(encodes, 1); assert.equal(blobs[0], blobs[1]); assert.equal(shares, 1);
});
test('unsupported hosts, missing clips and cancelled sessions never upload or publish', async () => {
  let calls = 0;
  const platform = { videoShareMode: () => null, shareToFeed: () => { calls++; }, uploadFeedVideo: () => { calls++; } };
  await assert.rejects(shareReplay({ platform, data: {}, cache: {} }), { code: 'replay-unsupported' });
  platform.videoShareMode = () => 'upload';
  await assert.rejects(shareReplay({ platform, data: {}, cache: {} }), { code: 'replay-empty' });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(shareReplay({ platform, replay: {}, data: {}, cache: {}, signal: controller.signal }), { code: 'CANCELLED' });
  assert.equal(calls, 0);
});
test('legacy hosts refuse WebM or oversized MP4 instead of emitting a broken video', async () => {
  const platform = { videoShareMode: () => 'inline' };
  for (const blob of [new Blob(['webm'], { type: 'video/webm' }), new Blob([new Uint8Array(6 * 1024 * 1024)], { type: 'video/mp4' })]) {
    await assert.rejects(shareReplay({ platform, replay: {}, data: {}, cache: { blob } }), { code: 'replay-unsupported' });
  }
});

function recorderFixture(toBlob) {
  const saved = { document: globalThis.document, MediaRecorder: globalThis.MediaRecorder, createImageBitmap: globalThis.createImageBitmap };
  const draws = [];
  const ctx = { drawImage(...args) { draws.push(args); }, fillRect() {}, fillText() {} };
  const canvas = { width: 960, height: 540, getContext: () => ctx, captureStream() {}, toBlob };
  globalThis.document = { hidden: false, createElement: () => canvas, getElementById: () => ({ textContent: '09:50' }) };
  globalThis.MediaRecorder = { isTypeSupported: () => true }; globalThis.createImageBitmap = () => {};
  let detached = 0;
  const scene = { state: { elapsed: 10, hp: 3, level: 2 }, scene: { isActive: () => true },
    game: { canvas: { width: 1280, height: 720 }, events: { on() {}, off() { detached++; } } } };
  const recorder = new ReplayRecorder(scene);
  return { recorder, scene, draws, detached: () => detached, restore: () => {
    recorder.destroy(); for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  } };
}
test('capture pauses during choices, defeat and hidden documents; cleanup removes the render listener', async () => {
  let captures = 0;
  const f = recorderFixture((cb) => { captures++; cb(new Blob(['frame'])); });
  try {
    f.scene.choiceOpen = true; f.recorder.capture();
    f.scene.choiceOpen = false; f.scene.ended = true; f.recorder.capture();
    f.scene.ended = false; document.hidden = true; f.recorder.capture();
    assert.equal(captures, 0);
    document.hidden = false; f.recorder.capture(); await f.recorder.pending;
    assert.equal(captures, 1);
  } finally { f.restore(); }
  assert.equal(f.detached(), 1);
});
test('a failed canvas export disables recording without rejecting an unobserved promise', async () => {
  const f = recorderFixture(() => { throw new Error('SecurityError'); });
  try { f.recorder.capture(); await f.recorder.pending; assert.equal(f.recorder.available, false); }
  finally { f.restore(); }
});
test('an in-flight old frame cannot leak into a continued run after reset', async () => {
  let done;
  const f = recorderFixture((cb) => { done = cb; });
  try {
    f.recorder.capture(); const pending = f.recorder.pending;
    f.recorder.reset(); done(new Blob(['old-life'])); await pending;
    assert.equal(f.recorder.buffer.frames.length, 0);
  } finally { f.restore(); }
});

test('viewport rotation fits the new canvas without stretching the recorded world', async () => {
  const f = recorderFixture((cb) => cb(new Blob(['portrait-frame'])));
  try {
    f.scene.game.canvas.width = 720; f.scene.game.canvas.height = 1280;
    f.recorder.capture(); await f.recorder.pending;
    assert.deepEqual(f.draws[0].slice(1), [328.125, 0, 303.75, 540]);
  } finally { f.restore(); }
});
