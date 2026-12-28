import { soundEngine } from '../audio/soundEngine';

/**
 * Lightweight Web Audio synthesizer for Carrom wood-hit, rail-bounce, pocket, foul,
 * Queen, and win sound effects. Shares PlayPal's global `playpal_muted` setting.
 */
class CarromAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastCoinHitMs = 0;
  private lastWallHitMs = 0;

  public isMuted(): boolean {
    return soundEngine.isMuted();
  }

  public setMuted(muted: boolean): void {
    soundEngine.setMuted(muted);
  }

  public toggleMute(): boolean {
    return soundEngine.toggleMute();
  }

  public unlock(): void {
    this.ensureContext();
  }

  private ensureContext(): AudioContext | null {
    if (this.isMuted() || typeof window === 'undefined') {
      return null;
    }
    try {
      if (this.ctx && this.ctx.state === 'closed') {
        this.ctx = null;
        this.noiseBuffer = null;
      }
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        const len = Math.floor(this.ctx.sampleRate * 0.12);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i += 1) {
          data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buf;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public playCoinHit(intensity: number): void {
    const nowMs = performance.now();
    if (nowMs - this.lastCoinHitMs < 24) return;
    this.lastCoinHitMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const clamped = Math.max(0.08, Math.min(1, intensity));
    const gainLevel = 0.04 + clamped * 0.24;

    // Crisp acrylic/wood clack
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const baseFreq = 980 + clamped * 520 + (Math.random() - 0.5) * 110;
    osc.frequency.setValueAtTime(baseFreq, t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.42, t + 0.036);

    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.0001, t);
    oGain.gain.linearRampToValueAtTime(gainLevel, t + 0.0015);
    oGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);

    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.048);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2100 + clamped * 900, t);
      filter.Q.setValueAtTime(2.6, t);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, t);
      nGain.gain.linearRampToValueAtTime(gainLevel * 0.55, t + 0.001);
      nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.028);
    }
  }

  public playWallHit(intensity: number): void {
    const nowMs = performance.now();
    if (nowMs - this.lastWallHitMs < 32) return;
    this.lastWallHitMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const clamped = Math.max(0.08, Math.min(1, intensity));
    const gainLevel = 0.05 + clamped * 0.22;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(260 + clamped * 90, t);
    osc.frequency.exponentialRampToValueAtTime(98, t + 0.055);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainLevel, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.064);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.072);
  }

  public playPocketDrop(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    // Soft hollow cup drop + gentle positive pluck
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(160, t + 0.11);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.16);

    const chime = ctx.createOscillator();
    chime.type = 'triangle';
    chime.frequency.setValueAtTime(660, t + 0.04);
    chime.frequency.exponentialRampToValueAtTime(880, t + 0.16);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0001, t + 0.04);
    cg.gain.linearRampToValueAtTime(0.09, t + 0.06);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    chime.connect(cg);
    cg.connect(ctx.destination);
    chime.start(t + 0.04);
    chime.stop(t + 0.23);
  }

  public playQueen(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.055;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.11, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  public playFoul(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210, t);
    osc.frequency.linearRampToValueAtTime(118, t + 0.24);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);

    osc.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.3);
  }

  public playWin(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      const start = t + idx * 0.09;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.14, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.58);
    });
  }

  public playCoinFlip(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    // Classic bright metallic thumb-flick "ping!" with subtle shimmer harmonics
    const freqs = [2280, 3420, 4680];
    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.94, t + 0.42);

      const g = ctx.createGain();
      const peak = i === 0 ? 0.13 : i === 1 ? 0.055 : 0.025;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.46 - i * 0.07);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  public playCoinLand(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    // Warm double metallic settle clink + subtle confirm tone
    const hits = [
      { delay: 0, freq: 1560, peak: 0.11, dur: 0.14 },
      { delay: 0.065, freq: 1840, peak: 0.08, dur: 0.18 },
      { delay: 0.11, freq: 1046.5, peak: 0.065, dur: 0.24 },
    ];
    for (const hit of hits) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hit.freq, t + hit.delay);
      osc.frequency.exponentialRampToValueAtTime(hit.freq * 0.92, t + hit.delay + hit.dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + hit.delay);
      g.gain.linearRampToValueAtTime(hit.peak, t + hit.delay + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + hit.delay + hit.dur);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t + hit.delay);
      osc.stop(t + hit.delay + hit.dur + 0.02);
    }
  }
}

export const carromAudio = new CarromAudioEngine();
