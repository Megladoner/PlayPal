import { soundEngine } from '../audio/soundEngine';

/**
 * Crisp procedural Web Audio synthesizer for Fast Sling Puck SFX.
 * Zero external files; respects PlayPal's shared `soundEngine` mute toggle.
 */
class SlingPuckAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastClackMs = 0;
  private lastThudMs = 0;
  private lastPullTickMs = 0;
  private lastGateCrossMs = 0;

  public isMuted(): boolean {
    return soundEngine.isMuted();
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

  public playPullTick(power: number): void {
    const nowMs = performance.now();
    if (nowMs - this.lastPullTickMs < 65) return;
    this.lastPullTickMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const p = Math.max(0.08, Math.min(1, power));

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400 + p * 1200, t);
      filter.Q.setValueAtTime(3.2, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.045 + p * 0.035, t + 0.001);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);

      noise.connect(filter);
      filter.connect(g);
      g.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.022);
    }
  }

  public playTwang(power: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const p = Math.max(0.14, Math.min(1, power));
    const gainLevel = 0.095 + p * 0.21;

    // Tight snappy elastic cord whip + fast harmonic pluck
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const baseFreq = 195 + p * 145;
    osc.frequency.setValueAtTime(baseFreq * 1.9, t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.9, t + 0.04);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.12, t + 0.11);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100 + p * 1500, t);
    filter.frequency.exponentialRampToValueAtTime(480, t + 0.12);
    filter.Q.setValueAtTime(2.6, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainLevel, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.135);

    osc.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);

    // Sharp snap transient
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2200 + p * 1200, t);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(gainLevel * 0.62, t + 0.0008);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);

      noise.connect(hp);
      hp.connect(ng);
      ng.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.026);
    }
  }

  public playPuckClack(intensity: number): void {
    const nowMs = performance.now();
    if (nowMs - this.lastClackMs < 34) return;
    this.lastClackMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const c = Math.max(0.08, Math.min(1, intensity));
    const gainLevel = 0.055 + c * 0.24;

    // Crisp bright wood/acrylic clack (dual high-Q resonant partials)
    const f1 = 1520 + c * 520 + (Math.random() - 0.5) * 160;
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(f1, t);
    osc1.frequency.exponentialRampToValueAtTime(f1 * 0.68, t + 0.018);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t);
    g1.gain.linearRampToValueAtTime(gainLevel, t + 0.0007);
    g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);

    osc1.connect(g1);
    g1.connect(ctx.destination);
    osc1.start(t);
    osc1.stop(t + 0.028);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(f1 * 1.72, t);
    osc2.frequency.exponentialRampToValueAtTime(f1 * 1.05, t + 0.012);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(gainLevel * 0.42, t + 0.0005);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);

    osc2.connect(g2);
    g2.connect(ctx.destination);
    osc2.start(t);
    osc2.stop(t + 0.019);

    // High-pass wooden snap burst
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2800 + c * 900, t);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(gainLevel * 0.65, t + 0.0005);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);

      noise.connect(hp);
      hp.connect(ng);
      ng.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.018);
    }
  }

  public playRailThud(intensity: number, isDivider = false): void {
    const nowMs = performance.now();
    if (nowMs - this.lastThudMs < 38) return;
    this.lastThudMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const c = Math.max(0.08, Math.min(1, intensity));
    const gainLevel = 0.065 + c * 0.22;

    // Firm solid wood knock (tighter & brighter on the center divider gate cheeks)
    const bodyFreq = isDivider ? 360 + c * 140 : 230 + c * 95;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(bodyFreq, t);
    osc.frequency.exponentialRampToValueAtTime(bodyFreq * 0.44, t + 0.042);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(isDivider ? 1850 : 1200, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainLevel, t + 0.0012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.052);

    osc.connect(lp);
    lp.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.058);

    // Crisp rim tap click
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isDivider ? 2400 : 1650, t);
      bp.Q.setValueAtTime(2.4, t);

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(gainLevel * 0.5, t + 0.0007);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);

      noise.connect(bp);
      bp.connect(ng);
      ng.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.019);
    }
  }

  public playGateCross(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastGateCrossMs < 70) return;
    this.lastGateCrossMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, t);
    osc.frequency.exponentialRampToValueAtTime(980, t + 0.055);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.068);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.075);
  }

  public playCountdownTick(isGo: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    if (!isGo) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, t);
      osc.frequency.exponentialRampToValueAtTime(480, t + 0.12);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.17);
      return;
    }

    const notes = [587.33, 880, 1174.66];
    notes.forEach((freq, i) => {
      const start = t + i * 0.022;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.13, start + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.34);
    });
  }

  public playWin(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      const start = t + idx * 0.08;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.15, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.56);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.6);
    });
  }
}

export const slingPuckAudio = new SlingPuckAudioEngine();
