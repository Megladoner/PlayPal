import { soundEngine } from '../audio/soundEngine';

/** Procedural Web Audio cues. Shares PlayPal's global mute setting. */
class PoolAudio {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private last: Record<string, number> = {};

  isMuted() {
    return soundEngine.isMuted();
  }

  toggleMute() {
    return soundEngine.toggleMute();
  }

  unlock() {
    this.context();
  }

  private context(): AudioContext | null {
    if (this.isMuted() || typeof window === 'undefined' || !window.AudioContext) return null;
    try {
      this.ctx ??= new window.AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(freq: number, gain: number, duration: number, type: OscillatorType = 'sine', delay = 0) {
    const ctx = this.context();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.7, t + duration);
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration);
  }

  private hiss(freq: number, gain: number, duration: number) {
    const ctx = this.context();
    if (!ctx) return;
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.2), ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();
    source.buffer = this.noise;
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    source.connect(filter).connect(amp).connect(ctx.destination);
    source.start(t);
    source.stop(t + duration);
  }

  private throttled(key: string, ms: number) {
    const now = performance.now();
    if (now - (this.last[key] ?? 0) < ms) return true;
    this.last[key] = now;
    return false;
  }

  strike(power: number) {
    this.hiss(1800, 0.08 + power * 0.3, 0.06);
    this.tone(320 + power * 200, 0.05 + power * 0.2, 0.08, 'triangle');
  }

  clack(speed: number) {
    const v = Math.min(1, speed / 1600);
    if (v < 0.01 || this.throttled('clack', 22)) return;
    this.tone(1700 + v * 700, 0.02 + v * 0.22, 0.035, 'triangle');
    this.hiss(3800, 0.02 + v * 0.12, 0.025);
  }

  cushion(speed: number) {
    const v = Math.min(1, speed / 1600);
    if (v < 0.03 || this.throttled('rail', 40)) return;
    this.tone(150, 0.03 + v * 0.2, 0.09);
  }

  pocket() {
    this.tone(180, 0.22, 0.16);
    [0.09, 0.15, 0.2].forEach((delay, i) => this.tone(420 - i * 60, 0.07, 0.04, 'triangle', delay));
  }

  foul() {
    this.tone(466, 0.12, 0.18, 'square');
    this.tone(311, 0.12, 0.3, 'square', 0.16);
  }

  win() {
    [523, 659, 784, 1047].forEach((freq, i) => this.tone(freq, 0.14, 0.32, 'triangle', i * 0.13));
  }
}

export const poolAudio = new PoolAudio();
