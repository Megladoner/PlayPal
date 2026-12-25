import { useEffect } from 'react';

export const THEME_MUSIC_SRC = '/audio/theme.m4a';
export const THEME_MUSIC_STORAGE_KEY = 'playpal.themeMusic.v1';
export const DEFAULT_THEME_MUSIC_VOLUME = 0.35;
const FADE_DURATION_MS = 1350;
const RESUME_DEBOUNCE_MS = 60;

export interface ThemeMusicSettings {
  enabled: boolean;
  volume: number;
}

type SettingsListener = (settings: ThemeMusicSettings) => void;

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_THEME_MUSIC_VOLUME;
  return Math.max(0, Math.min(1, value));
}

function loadSettings(): ThemeMusicSettings {
  if (typeof window === 'undefined') {
    return { enabled: true, volume: DEFAULT_THEME_MUSIC_VOLUME };
  }
  try {
    const raw = window.localStorage.getItem(THEME_MUSIC_STORAGE_KEY);
    if (!raw) {
      return { enabled: true, volume: DEFAULT_THEME_MUSIC_VOLUME };
    }
    const parsed = JSON.parse(raw) as Partial<ThemeMusicSettings>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      volume:
        typeof parsed.volume === 'number'
          ? clampVolume(parsed.volume)
          : DEFAULT_THEME_MUSIC_VOLUME,
    };
  } catch {
    return { enabled: true, volume: DEFAULT_THEME_MUSIC_VOLUME };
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
  private settings: ThemeMusicSettings = loadSettings();
  private listeners = new Set<SettingsListener>();
  private suppressionCount = 0;
  private fadeRafId: number | null = null;
  private resumeTimerId: number | null = null;
  private unlockBound = false;
  private visibilityBound = false;
  private initialized = false;
  private isFadingOut = false;

  public getSettings(): ThemeMusicSettings {
    return { ...this.settings };
  }

  public isEnabled(): boolean {
    return this.settings.enabled;
  }

  public getVolume(): number {
    return this.settings.volume;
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
      const el = new Audio(THEME_MUSIC_SRC);
      el.loop = true;
      el.preload = 'metadata';
      el.volume = 0;
      el.setAttribute('playsinline', '');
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

  private fadeIn(): void {
    const audio = this.ensureAudio();
    if (!audio || !this.canPlayNow()) return;

    const targetVolume = this.settings.volume;
    if (audio.paused) {
      audio.volume = 0;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            this.unbindUnlockListeners();
            if (this.canPlayNow()) {
              this.animateVolume(this.settings.volume, FADE_DURATION_MS);
            } else {
              this.cancelFade();
              audio.pause();
            }
          })
          .catch(() => {
            // Autoplay blocked until the user interacts with the page
            this.bindUnlockListeners();
          });
      } else {
        this.unbindUnlockListeners();
        this.animateVolume(targetVolume, FADE_DURATION_MS);
      }
    } else if (this.isFadingOut || audio.volume < targetVolume - 0.005) {
      this.animateVolume(targetVolume, FADE_DURATION_MS);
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
