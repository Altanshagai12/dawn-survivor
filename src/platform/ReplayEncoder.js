import { REPLAY_FPS, replayAudioSamples, replayFrameAt } from './ReplayBuffer.js?build=20261203b';

export function replayMime(Recorder = globalThis.MediaRecorder) {
  return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm']
    .find((type) => Recorder?.isTypeSupported?.(type)) || null;
}

const failure = (code) => Object.assign(new Error(code), { code });

export async function encodeReplay(clip, { audioContext, signal, onProgress = () => {} } = {}) {
  const mimeType = replayMime();
  if (!mimeType || !HTMLCanvasElement.prototype.captureStream) throw failure('replay-unsupported');
  if (clip.duration < 200 || !clip.frames.length) throw failure('replay-empty');
  if (signal?.aborted) throw failure('CANCELLED');
  // A user gesture starts/resumes audio before asynchronous frame decoding.
  if (audioContext?.state === 'suspended') void audioContext.resume().catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = clip.width; canvas.height = clip.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const stream = canvas.captureStream(REPLAY_FPS);
  let source, destination, bitmap, recorder, raf, timeout;
  const chunks = [];
  try {
    bitmap = await createImageBitmap(clip.frames[0].blob);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close(); bitmap = null;
    if (audioContext?.state === 'running' && clip.audio.length) {
      const rate = audioContext.sampleRate;
      const buffer = audioContext.createBuffer(1, Math.ceil(clip.duration / 1000 * rate), rate);
      buffer.copyToChannel(replayAudioSamples(clip, rate), 0);
      destination = audioContext.createMediaStreamDestination();
      source = audioContext.createBufferSource(); source.buffer = buffer; source.connect(destination);
      destination.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
    }
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_000_000, audioBitsPerSecond: 96_000 });
    await new Promise((resolve, reject) => {
      let settled = false, started, previous, index = -1, drawing = false;
      const finish = (error) => {
        if (settled) return; settled = true;
        cancelAnimationFrame(raf); clearTimeout(timeout);
        signal?.removeEventListener('abort', aborted);
        document.removeEventListener('visibilitychange', hidden);
        if (error) reject(error); else resolve();
      };
      const aborted = () => finish(failure('CANCELLED'));
      const hidden = () => { if (document.hidden) finish(failure('replay-interrupted')); };
      recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
      recorder.onerror = () => finish(failure('replay-encode-failed'));
      recorder.onstop = () => finish();
      const draw = async (now) => {
        if (settled) return;
        if (now - previous > 500 || document.hidden) { finish(failure('replay-interrupted')); return; }
        previous = now;
        const elapsed = now - started;
        onProgress(Math.min(1, elapsed / clip.duration));
        if (elapsed >= clip.duration) { recorder.stop(); return; }
        const next = replayFrameAt(clip.frames, clip.start + elapsed);
        if (next !== index && !drawing) {
          drawing = true;
          try {
            const image = await createImageBitmap(clip.frames[next].blob);
            if (!settled) ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            image.close(); index = next;
          } catch { finish(failure('replay-encode-failed')); }
          drawing = false;
        }
        if (!settled) raf = requestAnimationFrame(draw);
      };
      signal?.addEventListener('abort', aborted, { once: true });
      document.addEventListener('visibilitychange', hidden);
      timeout = setTimeout(() => finish(failure('replay-encode-failed')), clip.duration + 4000);
      if (signal?.aborted || document.hidden) { finish(failure('CANCELLED')); return; }
      // onstart may arrive hundreds of milliseconds after recording actually
      // begins. Anchor playback and audio at start(), avoiding a padded intro.
      started = previous = performance.now();
      recorder.start(); source?.start();
      raf = requestAnimationFrame(draw);
    });
    const blob = new Blob(chunks, { type: recorder.mimeType.split(';')[0] });
    if (!blob.size) throw failure('replay-encode-failed');
    return blob;
  } finally {
    cancelAnimationFrame(raf); clearTimeout(timeout); bitmap?.close();
    if (recorder?.state !== 'inactive') { try { recorder?.stop(); } catch {} }
    try { source?.stop(); } catch {}
    source?.disconnect(); destination?.disconnect(); stream.getTracks().forEach((track) => track.stop());
    canvas.width = canvas.height = 1;
  }
}
