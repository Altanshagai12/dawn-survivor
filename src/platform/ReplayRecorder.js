import { ReplayBuffer, REPLAY_FPS } from './ReplayBuffer.js?build=20261203b';
import { encodeReplay, replayMime } from './ReplayEncoder.js?build=20261203b';

export class ReplayRecorder {
  constructor(scene) {
    this.scene = scene; this.buffer = new ReplayBuffer(); this.generation = 0;
    this.canvas = document.createElement('canvas');
    const source = scene.game.canvas;
    const scale = Math.min(1, 960 / source.width, 540 / source.height);
    this.canvas.width = Math.max(2, Math.round(source.width * scale / 2) * 2);
    this.canvas.height = Math.max(2, Math.round(source.height * scale / 2) * 2);
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.available = !!(this.ctx && replayMime() && this.canvas.captureStream && globalThis.createImageBitmap);
    this.reset();
    this.onRender = () => this.capture();
    if (this.available) scene.game.events.on('postrender', this.onRender);
  }
  active() { return !this.destroyed && !this.frozen && !this.scene.ended && !this.scene.choiceOpen && this.scene.scene.isActive() && !document.hidden; }
  reset() { this.generation++; this.buffer.reset(); this.frozen = false; this.lastFrameAt = -Infinity; }
  capture() {
    if (!this.available || !this.active()) return;
    this.attachAudio();
    const time = this.scene.state.elapsed * 1000;
    if (this.pending || time - this.lastFrameAt < 1000 / REPLAY_FPS) return;
    this.lastFrameAt = time;
    const generation = this.generation;
    const { width, height } = this.canvas;
    try {
      const source = this.scene.game.canvas;
      const scale = Math.min(width / source.width, height / source.height);
      const drawWidth = source.width * scale, drawHeight = source.height * scale;
      this.ctx.fillStyle = '#08070d'; this.ctx.fillRect(0, 0, width, height);
      this.ctx.drawImage(source, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
      // HUD is DOM-based in the game; include its essentials in the video itself.
      this.ctx.fillStyle = '#0009'; this.ctx.fillRect(0, 0, width, 34);
      this.ctx.font = 'bold 15px system-ui'; this.ctx.textBaseline = 'middle';
      this.ctx.fillStyle = '#ff946f'; this.ctx.textAlign = 'left';
      this.ctx.fillText('♥'.repeat(Math.max(0, Math.ceil(this.scene.state.hp))), 14, 17);
      this.ctx.fillStyle = '#fff'; this.ctx.textAlign = 'center';
      this.ctx.fillText(document.getElementById('timer')?.textContent || '', width / 2, 17);
      this.ctx.textAlign = 'right'; this.ctx.fillText(`${this.scene.ui?.i18n?.lang === 'mn' ? 'ТҮВ' : 'LV'} ${this.scene.state.level}`, width - 14, 17);
      this.pending = new Promise((resolve) => this.canvas.toBlob((blob) => {
        if (!this.destroyed && this.generation === generation && blob) this.buffer.addFrame(time, blob);
        resolve();
      }, 'image/jpeg', .86)).catch(() => { this.available = false; }).finally(() => { this.pending = null; });
    } catch { this.available = false; }
  }
  attachAudio() {
    const audio = this.scene.weaponAudio;
    if (this.audioAttempted || !audio?.context?.audioWorklet || !audio.compressor) return;
    this.audioAttempted = true;
    const context = audio.context;
    void context.audioWorklet.addModule(new URL('./replay-audio-worklet.js?build=20261203b', import.meta.url)).then(() => {
      if (this.destroyed) return;
      this.audioNode = new AudioWorkletNode(context, 'dawn-replay-audio');
      this.audioMute = context.createGain(); this.audioMute.gain.value = 0;
      audio.compressor.connect(this.audioNode); this.audioNode.connect(this.audioMute).connect(context.destination);
      this.audioSource = audio.compressor;
      this.audioNode.port.onmessage = ({ data }) => {
        if (!this.active()) return;
        const time = this.scene.state.elapsed * 1000 - Math.max(0, context.currentTime - data.endTime) * 1000;
        this.buffer.addAudio(time, data.samples, context.sampleRate);
      };
    }).catch(() => { /* Video remains available if this WebView cannot tap game audio. */ });
  }
  freeze(end) {
    this.frozen = true;
    const pending = this.pending;
    const buffer = this.buffer;
    const width = this.canvas.width, height = this.canvas.height;
    const audioContext = this.scene.weaponAudio?.context;
    const ready = Promise.resolve(pending).then(() => ({ ...buffer.snapshot(end), width, height }));
    let encoded;
    return {
      encode: (options = {}) => {
        if (!encoded) encoded = ready.then((clip) => encodeReplay(clip, { ...options, audioContext })).catch((error) => { encoded = null; throw error; });
        return encoded;
      },
    };
  }
  destroy() {
    this.destroyed = true; this.generation++;
    this.scene.game.events.off('postrender', this.onRender);
    if (this.audioNode) {
      this.audioNode.port.onmessage = null;
      try { this.audioSource.disconnect(this.audioNode); } catch {}
      this.audioNode.disconnect(); this.audioMute.disconnect(); this.audioNode.port.close();
    }
    this.buffer.reset(); this.canvas.width = this.canvas.height = 1;
  }
}
