// Copies only the game's output mix. No microphone or screen-capture access.
class ReplayAudioTap extends AudioWorkletProcessor {
  constructor() { super(); this.samples = new Float32Array(2048); this.offset = 0; }
  process(inputs) {
    const channels = inputs[0];
    if (!channels?.length) return true;
    for (let i = 0; i < channels[0].length; i++) {
      let value = 0;
      for (const channel of channels) value += channel[i] || 0;
      this.samples[this.offset++] = value / channels.length;
      if (this.offset === this.samples.length) {
        this.port.postMessage({ samples: this.samples, endTime: (currentFrame + i + 1) / sampleRate }, [this.samples.buffer]);
        this.samples = new Float32Array(2048); this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('dawn-replay-audio', ReplayAudioTap);
