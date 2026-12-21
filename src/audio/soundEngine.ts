/**
 * Procedural Web Audio API sound synthesizer for realistic Ludo dice & board audio.
 * Zero external MP3 dependencies — instant playback and 100% Cloudflare static ready.
 */

class LudoSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private chessBus: GainNode | null = null;
  private muted = false;

  constructor() {
    try {
      const stored = typeof window !== 'undefined' ? window.localStorage.getItem('playpal_muted') : null;
      this.muted = stored === '1';
    } catch {
      this.muted = false;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('playpal_muted', muted ? '1' : '0');
      }
    } catch {
      // ignore storage errors
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') {
      return null;
    }
    try {
      if (this.ctx && this.ctx.state === 'closed') {
        this.ctx = null;
        this.noiseBuffer = null;
      }
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        const sampleRate = this.ctx.sampleRate;
        const length = Math.floor(sampleRate * 0.25);
        const buffer = this.ctx.createBuffer(1, length, sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buffer;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public unlock(): void {
    this.ensureContext();
  }

  /**
   * Plays a realistic single acrylic-on-wood die impact knock.
   */
  private scheduleDieKnock(ctx: AudioContext, startTime: number, gainLevel: number, baseFreq: number): void {
    try {
      // 1. Hollow wooden/plastic body click (bandpass noise burst)
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(baseFreq * 1.45, startTime);
        filter.Q.setValueAtTime(3.2, startTime);

        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.0001, startTime);
        nGain.gain.linearRampToValueAtTime(gainLevel * 0.72, startTime + 0.002);
        nGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.028);

        noise.connect(filter);
        filter.connect(nGain);
        nGain.connect(ctx.destination);
        noise.onended = () => {
          noise.disconnect();
          filter.disconnect();
          nGain.disconnect();
        };
        noise.start(startTime);
        noise.stop(startTime + 0.036);
      }

      // 2. Hard acrylic resonant ping (short pitched sine+triangle drop)
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, startTime);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.48, startTime + 0.032);

      const oGain = ctx.createGain();
      oGain.gain.setValueAtTime(0.0001, startTime);
      oGain.gain.linearRampToValueAtTime(gainLevel, startTime + 0.0018);
      oGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.038);

      osc.connect(oGain);
      oGain.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        oGain.disconnect();
      };
      osc.start(startTime);
      osc.stop(startTime + 0.045);

      // 3. Subtle board thud underneath
      const thud = ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(145 + Math.random() * 40, startTime);
      thud.frequency.exponentialRampToValueAtTime(58, startTime + 0.042);

      const tGain = ctx.createGain();
      tGain.gain.setValueAtTime(0.0001, startTime);
      tGain.gain.linearRampToValueAtTime(gainLevel * 0.42, startTime + 0.002);
      tGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.048);

      thud.connect(tGain);
      tGain.connect(ctx.destination);
      thud.onended = () => {
        thud.disconnect();
        tGain.disconnect();
      };
      thud.start(startTime);
      thud.stop(startTime + 0.055);
    } catch {
      // Ignore transient Web Audio scheduling errors on mobile browsers
    }
  }

  /**
   * Realistic multi-bounce dice tumble sound synced to the ~0.68s 3D roll animation.
   */
  public playDiceRoll(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Accelerating rattle + decelerating settle bounces mimicking a die rolling onto a wooden board
    const impacts: Array<{ t: number; g: number; f: number }> = [
      { t: 0.01, g: 0.16, f: 980 },
      { t: 0.075, g: 0.22, f: 1180 },
      { t: 0.135, g: 0.18, f: 860 },
      { t: 0.195, g: 0.24, f: 1290 },
      { t: 0.255, g: 0.19, f: 940 },
      { t: 0.33, g: 0.21, f: 1090 },
      { t: 0.42, g: 0.17, f: 840 },
      { t: 0.515, g: 0.14, f: 1010 },
      { t: 0.59, g: 0.09, f: 920 },
    ];

    for (const hit of impacts) {
      const jitter = (Math.random() - 0.5) * 0.012;
      const pitchJitter = 0.92 + Math.random() * 0.16;
      this.scheduleDieKnock(ctx, Math.max(now, now + hit.t + jitter), hit.g, hit.f * pitchJitter);
    }
  }

  public playDiceLand(value: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.scheduleDieKnock(ctx, now, 0.2, 1080);

    if (value === 6) {
      // Cheerful celebratory double chime for rolling a 6!
      this.playTone(ctx, 'triangle', 587.33, now + 0.03, 0.14, 0.12);
      this.playTone(ctx, 'sine', 880, now + 0.1, 0.26, 0.14);
    }
  }

  public playTokenHop(stepIndex = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const base = 360 + Math.min(stepIndex, 6) * 28;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.42, now + 0.055);
      osc.frequency.exponentialRampToValueAtTime(base * 0.9, now + 0.11);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(now);
      osc.stop(now + 0.13);
    } catch {
      // Ignore transient Web Audio errors
    }
  }

  public playUnlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(ctx, 'triangle', 523.25, now, 0.12, 0.14);
    this.playTone(ctx, 'triangle', 659.25, now + 0.07, 0.14, 0.14);
    this.playTone(ctx, 'sine', 783.99, now + 0.14, 0.24, 0.15);
  }

  public playCapture(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Dramatic woody impact + falling slide
    this.scheduleDieKnock(ctx, now, 0.3, 620);

    try {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, now + 0.02);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.26);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1200, now + 0.02);
      filter.frequency.exponentialRampToValueAtTime(280, now + 0.26);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + 0.02);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        filter.disconnect();
        gain.disconnect();
      };
      osc.start(now + 0.02);
      osc.stop(now + 0.3);
    } catch {
      // Ignore transient Web Audio errors
    }

    // Reward ping for capturing player
    this.playTone(ctx, 'triangle', 659.25, now + 0.16, 0.14, 0.13);
    this.playTone(ctx, 'triangle', 987.77, now + 0.23, 0.24, 0.14);
  }

  public playSafeStar(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(ctx, 'sine', 783.99, now, 0.16, 0.1);
    this.playTone(ctx, 'sine', 1046.5, now + 0.06, 0.22, 0.11);
  }

  public playHomeArrival(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(ctx, 'triangle', n, now + i * 0.075, 0.28, 0.14);
    });
  }

  public playForfeit(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(ctx, 'sawtooth', 260, now, 0.16, 0.08);
    this.playTone(ctx, 'sawtooth', 195, now + 0.12, 0.24, 0.09);
  }

  public playVictory(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    chord.forEach((freq, idx) => {
      this.playTone(ctx, 'triangle', freq, now + idx * 0.09, 0.55, 0.15);
    });
    this.playTone(ctx, 'sine', 1046.5, now + 0.52, 0.8, 0.14);
    this.playTone(ctx, 'sine', 1318.51, now + 0.52, 0.8, 0.11);
    this.playTone(ctx, 'sine', 1567.98, now + 0.52, 0.8, 0.09);
  }

  public playChatPop(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(840, now + 0.065);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(now);
      osc.stop(now + 0.1);
    } catch {
      // Ignore transient Web Audio errors
    }
  }

  public playButtonClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(ctx, 'sine', 640, now, 0.055, 0.06);
  }

  /**
   * Returns a clean GainNode bus exclusively for chess sounds.
   * Any previous in-flight chess sound is quickly faded and disconnected so sounds never overlap.
   */
  private freshChessBus(ctx: AudioContext): GainNode {
    const now = ctx.currentTime;
    if (this.chessBus) {
      const old = this.chessBus;
      try {
        old.gain.cancelScheduledValues(now);
        old.gain.setValueAtTime(old.gain.value, now);
        old.gain.linearRampToValueAtTime(0.0001, now + 0.008);
        window.setTimeout(() => {
          try {
            old.disconnect();
          } catch {
            // ignore already-disconnected node
          }
        }, 40);
      } catch {
        try {
          old.disconnect();
        } catch {
          // ignore
        }
      }
    }
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1, now);
    bus.connect(ctx.destination);
    this.chessBus = bus;
    return bus;
  }

  /**
   * Single clean, dry wooden chess piece tap (no muddy tail).
   */
  private scheduleDryWoodTap(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    gainLevel: number,
    bodyFreq: number,
    clickFreq: number,
    decaySec: number,
  ): void {
    try {
      // Short filtered noise impulse for the wood-on-wood contact click
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(clickFreq, startTime);
        bp.Q.setValueAtTime(2.1, startTime);

        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.0001, startTime);
        nGain.gain.linearRampToValueAtTime(gainLevel * 0.55, startTime + 0.0012);
        nGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.016);

        noise.connect(bp);
        bp.connect(nGain);
        nGain.connect(dest);
        noise.onended = () => {
          noise.disconnect();
          bp.disconnect();
          nGain.disconnect();
        };
        noise.start(startTime);
        noise.stop(startTime + 0.022);
      }

      // Single tight woody body tone (warm triangle pitched down cleanly)
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bodyFreq, startTime);
      osc.frequency.exponentialRampToValueAtTime(bodyFreq * 0.44, startTime + decaySec);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(gainLevel, startTime + 0.0014);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec + 0.004);

      osc.connect(g);
      g.connect(dest);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
      };
      osc.start(startTime);
      osc.stop(startTime + decaySec + 0.01);
    } catch {
      // Ignore transient Web Audio scheduling errors
    }
  }

  private playBusTone(
    ctx: AudioContext,
    dest: AudioNode,
    type: OscillatorType,
    freq: number,
    startTime: number,
    duration: number,
    gainLevel: number,
  ): void {
    try {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(gainLevel, startTime + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(g);
      g.connect(dest);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
      };
      osc.start(startTime);
      osc.stop(startTime + duration + 0.015);
    } catch {
      // Ignore transient Web Audio scheduling errors
    }
  }

  public playChessMove(pieceType?: string): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bus = this.freshChessBus(ctx);
    const jitter = 0.96 + Math.random() * 0.08;
    const weightMap: Record<string, number> = {
      p: 1.12,
      n: 1.0,
      b: 1.04,
      r: 0.92,
      q: 0.87,
      k: 0.84,
    };
    const scale = (pieceType ? (weightMap[pieceType] ?? 1.0) : 1.0) * jitter;
    this.scheduleDryWoodTap(ctx, bus, ctx.currentTime, 0.24, 270 * scale, 1180 * jitter, 0.036);
  }

  public playChessCapture(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bus = this.freshChessBus(ctx);
    const jitter = 0.96 + Math.random() * 0.08;
    // One crisp, heavier wood clack — no muddy double knock
    this.scheduleDryWoodTap(ctx, bus, ctx.currentTime, 0.32, 205 * jitter, 1520 * jitter, 0.056);
  }

  public playChessCastle(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bus = this.freshChessBus(ctx);
    const now = ctx.currentTime;
    // Cleanly separated taps matching king + rook landing
    this.scheduleDryWoodTap(ctx, bus, now, 0.23, 225, 1080, 0.036);
    this.scheduleDryWoodTap(ctx, bus, now + 0.13, 0.21, 265, 1220, 0.034);
  }

  public playChessPromote(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bus = this.freshChessBus(ctx);
    const now = ctx.currentTime;
    this.scheduleDryWoodTap(ctx, bus, now, 0.24, 240, 1160, 0.038);
    this.playBusTone(ctx, bus, 'triangle', 659.25, now + 0.045, 0.14, 0.09);
  }

  public playChessCheck(isCapture = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bus = this.freshChessBus(ctx);
    const now = ctx.currentTime;
    if (isCapture) {
      this.scheduleDryWoodTap(ctx, bus, now, 0.32, 205, 1520, 0.052);
    } else {
      this.scheduleDryWoodTap(ctx, bus, now, 0.24, 255, 1160, 0.036);
    }
    // Single restrained warm ping right after the wood click
    this.playBusTone(ctx, bus, 'sine', 698.46, now + 0.055, 0.13, 0.085);
  }

  public playChessLoss(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bus = this.freshChessBus(ctx);
    const now = ctx.currentTime;
    this.playBusTone(ctx, bus, 'triangle', 329.63, now, 0.2, 0.1);
    this.playBusTone(ctx, bus, 'sine', 246.94, now + 0.15, 0.36, 0.1);
  }

  private playTone(
    ctx: AudioContext,
    type: OscillatorType,
    freq: number,
    startTime: number,
    duration: number,
    gainLevel: number,
  ): void {
    try {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(gainLevel, startTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    } catch {
      // Ignore transient Web Audio errors
    }
  }
}

export const soundEngine = new LudoSoundEngine();
