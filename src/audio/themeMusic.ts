import { useEffect } from 'react';

export const THEME_MUSIC_TRACKS = [
  { id: 0, label: 'Track 1', src: '/audio/theme.m4a' },
  { id: 1, label: 'Track 2', src: '/audio/theme-2.m4a' },
  { id: 2, label: 'Track 3', src: '/audio/theme-3.m4a' },
] as const;

export type ThemeMusicTrackIndex = 0 | 1 | 2;
export type ThemeMusicTrackMode = 'auto' | ThemeMusicTrackIndex;

export const THEME_MUSIC_SRC = THEME_MUSIC_TRACKS[0].src;
export const THEME_MUSIC_STORAGE_KEY = 'playpal.themeMusic.v1';
export const DEFAULT_THEME_MUSIC_VOLUME = 0.35;
const FADE_DURATION_MS = 1350;
const SKIP_FADE_DURATION_MS = 350;
const RESUME_DEBOUNCE_MS = 60;

export interface ThemeMusicSettings {
  enabled: boolean;
  volume: number;
  trackMode: ThemeMusicTrackMode;
  currentTrackIndex: ThemeMusicTrackIndex;
}

type SettingsListener = (settings: ThemeMusicSettings) => void;

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_THEME_MUSIC_VOLUME;
  return Math.max(0, Math.min(1, value));
}

function sanitizeTrackIndex(value: unknown): ThemeMusicTrackIndex {
  if (value === 0 || value === 1 || value === 2) return value;
  return 0;
}

function sanitizeTrackMode(value: unknown): ThemeMusicTrackMode {
  if (value === 'auto' || value === 0 || value === 1 || value === 2) return value;
  return 'auto';
}

function getDefaultSettings(): ThemeMusicSettings {
  return {
    enabled: true,
    volume: DEFAULT_THEME_MUSIC_VOLUME,
    trackMode: 'auto',
    currentTrackIndex: 0,
  };
}

function loadSettings(): ThemeMusicSettings {
  if (typeof window === 'undefined') {
    return getDefaultSettings();
  }
  try {
    const raw = window.localStorage.getItem(THEME_MUSIC_STORAGE_KEY);
    if (!raw) {
      return getDefaultSettings();
    }
    const parsed = JSON.parse(raw) as Partial<ThemeMusicSettings>;
    const trackMode = sanitizeTrackMode(parsed.trackMode);
    const currentTrackIndex =
      trackMode === 'auto' ? sanitizeTrackIndex(parsed.currentTrackIndex) : trackMode;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      volume:
        typeof parsed.volume === 'number'
          ? clampVolume(parsed.volume)
          : DEFAULT_THEME_MUSIC_VOLUME,
      trackMode,
      currentTrackIndex,
    };
  } catch {
    return getDefaultSettings();
  }
}

function saveSettings(settings: ThemeMusicSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_MUSIC_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

class ThemeMusicManager {
  private audio: HTMLAudioElement | null = null;
  private loadedTrackIndex: ThemeMusicTrackIndex | null = null;
  private settings: ThemeMusicSettings = loadSettings();
  private listeners = new Set<SettingsListener>();
  private suppressionCount = 0;
  private fadeRafId: number | null = null;
  private resumeTimerId: number | null = null;
  private unlockBound = false;
  private visibilityBound = false;
  private initialized = false;
  private isFadingOut = false;
  private consecutiveErrors = 0;
  private transitionSeq = 0;
  private handledErrorSeq = -1;

  public getSettings(): ThemeMusicSettings {
    return { ...this.settings };
  }

  public isEnabled(): boolean {
    return this.settings.enabled;
  }

  public getVolume(): number {
    return this.settings.volume;
  }

  public getTrackMode(): ThemeMusicTrackMode {
    return this.settings.trackMode;
  }

  public getCurrentTrackIndex(): ThemeMusicTrackIndex {
    return this.settings.currentTrackIndex;
  }

  public subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getSettings();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  private ensureAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') {
      return null;
    }
    if (!this.audio) {
      const initialIndex = this.settings.currentTrackIndex;
      const el = new Audio(THEME_MUSIC_TRACKS[initialIndex].src);
      el.loop = this.settings.trackMode !== 'auto';
      el.preload = 'metadata';
      el.volume = 0;
      el.setAttribute('playsinline', '');
      el.addEventListener('ended', this.handleTrackEnded);
      el.addEventListener('error', this.handleTrackError);
      el.addEventListener('playing', this.handleTrackPlaying);
      this.loadedTrackIndex = initialIndex;
      this.audio = el;
    }
    if (!this.visibilityBound && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityBound = true;
    }
    return this.audio;
  }

  private cancelFade(): void {
    if (this.fadeRafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = null;
    }
    this.isFadingOut = false;
  }

  private clearResumeTimer(): void {
    if (this.resumeTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.resumeTimerId);
      this.resumeTimerId = null;
    }
  }

  private canPlayNow(): boolean {
    if (typeof document !== 'undefined' && document.hidden) return false;
    return this.settings.enabled && this.suppressionCount === 0 && this.settings.volume > 0;
  }

  private nextTrackIndex(from: ThemeMusicTrackIndex): ThemeMusicTrackIndex {
    return ((from + 1) % THEME_MUSIC_TRACKS.length) as ThemeMusicTrackIndex;
  }

  private loadTrackIntoAudio(index: ThemeMusicTrackIndex, forceReload = false): HTMLAudioElement | null {
    const audio = this.ensureAudio();
    if (!audio) return null;

    audio.loop = this.settings.trackMode !== 'auto';
    if (forceReload || this.loadedTrackIndex !== index) {
      this.loadedTrackIndex = index;
      audio.src = THEME_MUSIC_TRACKS[index].src;
      audio.currentTime = 0;
      audio.load();
    }
    return audio;
  }

  private bindUnlockListeners(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    window.addEventListener('pointerdown', this.handleUserUnlock, { capture: true, passive: true });
    window.addEventListener('keydown', this.handleUserUnlock, { capture: true, passive: true });
  }

  private unbindUnlockListeners(): void {
    if (!this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = false;
    window.removeEventListener('pointerdown', this.handleUserUnlock, { capture: true });
    window.removeEventListener('keydown', this.handleUserUnlock, { capture: true });
  }

  private handleUserUnlock = (): void => {
    if (!this.canPlayNow()) {
      return;
    }
    this.unbindUnlockListeners();
    this.fadeIn();
  };

  private handleVisibilityChange = (): void => {
    const audio = this.audio;
    if (typeof document === 'undefined') return;

    if (document.hidden) {
      this.clearResumeTimer();
      this.cancelFade();
      if (audio && !audio.paused) {
        audio.pause();
      }
      return;
    }

    if (this.canPlayNow()) {
      this.fadeIn();
    }
  };

  private handleTrackPlaying = (): void => {
    this.consecutiveErrors = 0;
  };

  private handleTrackEnded = (): void => {
    // Only auto-advance in playlist mode; single-track mode uses native looping.
    if (this.settings.trackMode !== 'auto') return;
    const nextIndex = this.nextTrackIndex(this.settings.currentTrackIndex);
    this.switchToTrack(nextIndex, {
      shouldAutoPlay: this.canPlayNow(),
      fadeDurationMs: SKIP_FADE_DURATION_MS,
      updateTrackMode: false,
      resetErrorCount: true,
    });
  };

  private handleTrackError = (): void => {
    // Ignore errors when music isn't trying to play or audio hasn't loaded a real track.
    if (!this.audio || this.loadedTrackIndex === null) return;
    this.handleLoadFailure(this.loadedTrackIndex, this.transitionSeq);
  };

  private handleLoadFailure(failedIndex: ThemeMusicTrackIndex, seq: number): void {
    if (this.handledErrorSeq === seq) return;
    this.handledErrorSeq = seq;
    this.consecutiveErrors += 1;
    if (this.consecutiveErrors >= THEME_MUSIC_TRACKS.length) {
      // Every configured track failed to load; stop gracefully without looping errors.
      this.cancelFade();
      if (this.audio && !this.audio.paused) {
        this.audio.pause();
      }
      return;
    }

    const fallbackIndex = this.nextTrackIndex(failedIndex);
    this.switchToTrack(fallbackIndex, {
      shouldAutoPlay: this.canPlayNow(),
      fadeDurationMs: SKIP_FADE_DURATION_MS,
      updateTrackMode: false,
      resetErrorCount: false,
      forceReload: true,
    });
  }

  private switchToTrack(
    index: ThemeMusicTrackIndex,
    options: {
      shouldAutoPlay: boolean;
      fadeDurationMs: number;
      updateTrackMode: boolean;
      resetErrorCount: boolean;
      forceReload?: boolean;
    },
  ): void {
    const seq = ++this.transitionSeq;
    if (options.resetErrorCount) {
      this.consecutiveErrors = 0;
    }

    const nextTrackMode: ThemeMusicTrackMode = options.updateTrackMode
      ? index
      : this.settings.trackMode;
    this.settings = {
      ...this.settings,
      trackMode: nextTrackMode,
      currentTrackIndex: index,
    };
    saveSettings(this.settings);
    this.emit();

    const audio = this.loadTrackIntoAudio(index, Boolean(options.forceReload));
    if (!audio) return;

    this.cancelFade();
    audio.volume = 0;

    if (!options.shouldAutoPlay || !this.canPlayNow()) {
      if (!audio.paused) {
        audio.pause();
      }
      return;
    }

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (seq !== this.transitionSeq) return;
          this.consecutiveErrors = 0;
          this.unbindUnlockListeners();
          if (this.canPlayNow()) {
            this.animateVolume(this.settings.volume, options.fadeDurationMs);
          } else {
            this.cancelFade();
            audio.pause();
          }
        })
        .catch((err: unknown) => {
          if (seq !== this.transitionSeq) return;
          const errName =
            err && typeof err === 'object' && 'name' in err
              ? String((err as { name?: unknown }).name)
              : '';
          if (errName === 'NotAllowedError') {
            this.bindUnlockListeners();
          } else if (errName === 'AbortError') {
            // Interrupted by another track switch/pause — ignore.
          } else {
            this.handleLoadFailure(index, seq);
          }
        });
    } else {
      this.unbindUnlockListeners();
      this.animateVolume(this.settings.volume, options.fadeDurationMs);
    }
  }

  private animateVolume(target: number, durationMs: number, onComplete?: () => void): void {
    const audio = this.ensureAudio();
    if (!audio || typeof window === 'undefined') return;

    this.cancelFade();
    const clampedTarget = clampVolume(target);
    const startVolume = clampVolume(audio.volume);
    const delta = clampedTarget - startVolume;

    if (Math.abs(delta) < 0.002 || durationMs <= 0) {
      audio.volume = clampedTarget;
      onComplete?.();
      return;
    }

    const startTime = performance.now();
    this.isFadingOut = clampedTarget === 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      // Smooth ease-in-out curve for natural ambient transitions
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      audio.volume = clampVolume(startVolume + delta * eased);

      if (t < 1) {
        this.fadeRafId = window.requestAnimationFrame(step);
      } else {
        this.fadeRafId = null;
        this.isFadingOut = false;
        audio.volume = clampedTarget;
        onComplete?.();
      }
    };

    this.fadeRafId = window.requestAnimationFrame(step);
  }

  private fadeIn(durationMs = FADE_DURATION_MS): void {
    const audio = this.loadTrackIntoAudio(this.settings.currentTrackIndex);
    if (!audio || !this.canPlayNow()) return;

    const targetVolume = this.settings.volume;
    const seq = this.transitionSeq;
    const activeIndex = this.settings.currentTrackIndex;

    if (audio.paused) {
      audio.volume = 0;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (seq !== this.transitionSeq) return;
            this.consecutiveErrors = 0;
            this.unbindUnlockListeners();
            if (this.canPlayNow()) {
              this.animateVolume(this.settings.volume, durationMs);
            } else {
              this.cancelFade();
              audio.pause();
            }
          })
          .catch((err: unknown) => {
            if (seq !== this.transitionSeq) return;
            const errName =
              err && typeof err === 'object' && 'name' in err
                ? String((err as { name?: unknown }).name)
                : '';
            if (errName === 'NotAllowedError') {
              this.bindUnlockListeners();
            } else if (errName !== 'AbortError') {
              this.handleLoadFailure(activeIndex, seq);
            }
          });
      } else {
        this.unbindUnlockListeners();
        this.animateVolume(targetVolume, durationMs);
      }
    } else if (this.isFadingOut || audio.volume < targetVolume - 0.005) {
      this.animateVolume(targetVolume, durationMs);
    }
  }

  private fadeOutAndPause(): void {
    const audio = this.audio;
    this.clearResumeTimer();
    if (!audio || audio.paused) {
      this.cancelFade();
      return;
    }
    this.animateVolume(0, FADE_DURATION_MS, () => {
      if (!this.canPlayNow() && this.audio) {
        this.audio.pause();
      }
    });
  }

  public init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    this.ensureAudio();
    this.bindUnlockListeners();
    if (this.canPlayNow()) {
      this.fadeIn();
    }
  }

  public setEnabled(enabled: boolean): void {
    const nextEnabled = Boolean(enabled);
    if (this.settings.enabled === nextEnabled) return;
    this.consecutiveErrors = 0;
    this.settings = { ...this.settings, enabled: nextEnabled };
    saveSettings(this.settings);
    this.emit();

    if (!nextEnabled) {
      this.unbindUnlockListeners();
      this.fadeOutAndPause();
    } else if (this.canPlayNow()) {
      this.fadeIn();
    } else {
      this.bindUnlockListeners();
    }
  }

  public setVolume(volume: number): void {
    const nextVolume = clampVolume(volume);
    if (Math.abs(this.settings.volume - nextVolume) < 0.0005) return;
    this.settings = { ...this.settings, volume: nextVolume };
    saveSettings(this.settings);
    this.emit();

    const audio = this.audio;
    if (nextVolume <= 0) {
      this.cancelFade();
      if (audio && !audio.paused) {
        audio.volume = 0;
        audio.pause();
      }
      return;
    }

    if (!this.canPlayNow()) return;

    if (!audio || audio.paused) {
      this.fadeIn();
    } else {
      this.cancelFade();
      audio.volume = nextVolume;
    }
  }

  public setTrackMode(mode: ThemeMusicTrackMode): void {
    const nextMode = sanitizeTrackMode(mode);
    if (this.settings.trackMode === nextMode) return;

    this.consecutiveErrors = 0;
    if (nextMode === 'auto') {
      this.settings = { ...this.settings, trackMode: 'auto' };
      saveSettings(this.settings);
      if (this.audio) {
        this.audio.loop = false;
      }
      this.emit();
      return;
    }

    const shouldSwitchSource = this.loadedTrackIndex !== nextMode || this.settings.currentTrackIndex !== nextMode;
    this.settings = {
      ...this.settings,
      trackMode: nextMode,
      currentTrackIndex: nextMode,
    };
    saveSettings(this.settings);
    if (this.audio) {
      this.audio.loop = true;
    }
    this.emit();

    if (shouldSwitchSource) {
      this.switchToTrack(nextMode, {
        shouldAutoPlay: this.canPlayNow(),
        fadeDurationMs: SKIP_FADE_DURATION_MS,
        updateTrackMode: false,
        resetErrorCount: true,
        forceReload: true,
      });
    } else if (this.canPlayNow()) {
      this.fadeIn(SKIP_FADE_DURATION_MS);
    }
  }

  public skipTrack(): void {
    const nextIndex = this.nextTrackIndex(this.settings.currentTrackIndex);
    this.switchToTrack(nextIndex, {
      shouldAutoPlay: this.canPlayNow(),
      fadeDurationMs: SKIP_FADE_DURATION_MS,
      updateTrackMode: this.settings.trackMode !== 'auto',
      resetErrorCount: true,
      forceReload: true,
    });
  }

  public addSuppression(): void {
    this.clearResumeTimer();
    const prevCount = this.suppressionCount;
    this.suppressionCount += 1;
    if (prevCount === 0) {
      this.fadeOutAndPause();
    }
  }

  public removeSuppression(): void {
    if (this.suppressionCount <= 0) return;
    this.suppressionCount -= 1;
    if (this.suppressionCount === 0) {
      this.clearResumeTimer();
      if (typeof window === 'undefined') return;
      // Short debounce avoids a fade-in flicker across immediate route/StrictMode remounts
      this.resumeTimerId = window.setTimeout(() => {
        this.resumeTimerId = null;
        if (this.canPlayNow()) {
          this.fadeIn();
        }
      }, RESUME_DEBOUNCE_MS);
    }
  }
}

export const themeMusic = new ThemeMusicManager();

/**
 * Reference-counted React hook that smoothly fades theme music out while
 * `active` is true (active gameplay), and fades it back in when `active`
 * becomes false or the component unmounts.
 */
export function useSuppressThemeMusic(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    themeMusic.addSuppression();
    return () => {
      themeMusic.removeSuppression();
    };
  }, [active]);
}
