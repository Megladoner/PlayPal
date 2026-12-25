import { soundEngine } from '../audio/soundEngine';

/**
 * Procedural Web Audio synthesizer for 8 Ball Pool sounds.
 * Respects PlayPal's shared `playpal_muted` toggle via `soundEngine`.
 */
class PoolAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastBallHitMs = 0;
  private lastRailHitMs = 0;
  private lastPocketMs = 0;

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
        const len = Math.floor(this.ctx.sampleRate * 0.14);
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

  public playCueStrike(power: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const p = Math.max(0.08, Math.min(1, power));
    const gainLevel = 0.08 + p * 0.24;

    // Leather-tip tap + shaft resonance
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(340 + p * 220, t);
    body.frequency.exponentialRampToValueAtTime(115, t + 0.045);

    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, t);
    bGain.gain.linearRampToValueAtTime(gainLevel, t + 0.0015);
    bGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    body.connect(bGain);
    bGain.connect(ctx.destination);
    body.start(t);
    body.stop(t + 0.06);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1750 + p * 1600, t);
      filter.Q.setValueAtTime(2.2, t);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, t);
      nGain.gain.linearRampToValueAtTime(gainLevel * 0.65, t + 0.001);
      nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.032);
    }
  }

  public playBallHit(intensity: number): void {
    const nowMs = performance.now();
    if (nowMs - this.lastBallHitMs < 20) return;
    this.lastBallHitMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const clamped = Math.max(0.06, Math.min(1, intensity));
    const gainLevel = 0.035 + clamped * 0.23;

    // Phenolic resin clack: dual bright resonant partials
    const f1 = 2350 + clamped * 680 + (Math.random() - 0.5) * 140;
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(f1, t);
    osc1.frequency.exponentialRampToValueAtTime(f1 * 0.72, t + 0.024);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t);
    g1.gain.linearRampToValueAtTime(gainLevel, t + 0.001);
    g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);

    osc1.connect(g1);
    g1.connect(ctx.destination);
    osc1.start(t);
    osc1.stop(t + 0.034);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(f1 * 1.92, t);
    osc2.frequency.exponentialRampToValueAtTime(f1 * 1.15, t + 0.015);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(gainLevel * 0.38, t + 0.0008);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);

    osc2.connect(g2);
    g2.connect(ctx.destination);
    osc2.start(t);
    osc2.stop(t + 0.022);

    if (this.noiseBuffer && clamped > 0.16) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(3200, t);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(gainLevel * 0.28, t + 0.0008);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.011);

      noise.connect(filter);
      filter.connect(ng);
      ng.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.016);
    }
  }

  public playRailHit(intensity: number): void {
    const nowMs = performance.now();
    if (nowMs - this.lastRailHitMs < 32) return;
    this.lastRailHitMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const clamped = Math.max(0.08, Math.min(1, intensity));
    const gainLevel = 0.045 + clamped * 0.18;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165 + clamped * 60, t);
    osc.frequency.exponentialRampToValueAtTime(68, t + 0.06);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainLevel, t + 0.0025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.085);
  }

  public playPocketDrop(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastPocketMs < 45) return;
    this.lastPocketMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    // Pocket jaw rattle + hollow drop
    const rattle = ctx.createOscillator();
    rattle.type = 'triangle';
    rattle.frequency.setValueAtTime(240, t);
    rattle.frequency.exponentialRampToValueAtTime(92, t + 0.09);

    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, t);
    rg.gain.linearRampToValueAtTime(0.2, t + 0.005);
    rg.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);

    rattle.connect(rg);
    rg.connect(ctx.destination);
    rattle.start(t);
    rattle.stop(t + 0.14);

    // Second soft cup knock
    const knock = ctx.createOscillator();
    knock.type = 'sine';
    knock.frequency.setValueAtTime(185, t + 0.055);
    knock.frequency.exponentialRampToValueAtTime(72, t + 0.17);

    const kg = ctx.createGain();
    kg.gain.setValueAtTime(0.0001, t + 0.055);
    kg.gain.linearRampToValueAtTime(0.14, t + 0.064);
    kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);

    knock.connect(kg);
    kg.connect(ctx.destination);
    knock.start(t + 0.055);
    knock.stop(t + 0.21);
  }

  public playFoul(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const notes = [235, 168];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.11;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.linearRampToValueAtTime(freq * 0.88, start + 0.12);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(620, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.14, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);

      osc.connect(filter);
      filter.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.2);
    });
  }

  public playWin(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      const start = t + idx * 0.085;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.14, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.56);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.6);
    });
  }
}

export const poolAudio = new PoolAudioEngine();
