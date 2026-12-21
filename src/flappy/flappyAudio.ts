export type FlappySfxName = 'wing' | 'point' | 'hit' | 'die' | 'swooshing';

const SFX_FILES: Record<FlappySfxName, string> = {
  wing: '/flappy/wing.ogg',
  point: '/flappy/point.ogg',
  hit: '/flappy/hit.ogg',
  die: '/flappy/die.ogg',
  swooshing: '/flappy/swooshing.ogg',
};

export class FlappyAudio {
  private ctx: AudioContext | null = null;
  private buffers = new Map<FlappySfxName, AudioBuffer>();
  private loadingPromise: Promise<void> | null = null;
  private muted: boolean;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (this.ctx && this.ctx.state === 'closed') {
        this.ctx = null;
        this.buffers.clear();
        this.loadingPromise = null;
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
      return this.ctx;
    } catch {
      return null;
    }
  }

  public unlockAndPreload(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.loadingPromise) return;

    this.loadingPromise = Promise.all(
      (Object.keys(SFX_FILES) as FlappySfxName[]).map(async (name) => {
        try {
          const res = await fetch(SFX_FILES[name]);
          if (!res.ok) return;
          const arrayBuf = await res.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrayBuf);
          this.buffers.set(name, decoded);
        } catch {
          // Browser may not support Ogg Vorbis (e.g. Safari) — fallback synth handles it cleanly
        }
      }),
    ).then(() => {});
  }

  public play(name: FlappySfxName): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.loadingPromise) {
      this.unlockAndPreload();
    }

    const buffer = this.buffers.get(name);
    if (buffer) {
      try {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const gain = ctx.createGain();
        gain.gain.value = name === 'wing' ? 0.55 : name === 'point' ? 0.5 : 0.65;
        source.connect(gain);
        gain.connect(ctx.destination);
        source.start(0);
        return;
      } catch {
        // Fall through to synthesized SFX
      }
    }

    this.playFallback(ctx, name);
  }

  private playFallback(ctx: AudioContext, name: FlappySfxName): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    switch (name) {
      case 'wing':
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.start(now);
        osc.stop(now + 0.12);
        break;
      case 'point':
        osc.type = 'square';
        osc.frequency.setValueAtTime(988, now);
        osc.frequency.setValueAtTime(1319, now + 0.07);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.25);
        break;
      case 'hit':
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(180, now);
        osc.frequency.exponentialRampToValueAtTime(55, now + 0.14);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.start(now);
        osc.stop(now + 0.17);
        break;
      case 'die':
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(340, now + 0.06);
        osc.frequency.exponentialRampToValueAtTime(90, now + 0.34);
        gain.gain.setValueAtTime(0.16, now + 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
        osc.start(now + 0.06);
        osc.stop(now + 0.38);
        break;
      case 'swooshing':
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(180, now + 0.16);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.start(now);
        osc.stop(now + 0.19);
        break;
    }
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.buffers.clear();
    this.loadingPromise = null;
  }
}
