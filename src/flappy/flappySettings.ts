import {
  GROUND_Y,
  STORAGE_KEY,
  type BirdColorChoice,
  type SkyTheme,
} from './flappyTypes';

export type BirdTrail = 'none' | 'sparkle' | 'ghost' | 'rainbow';
export type SkyChoice = SkyTheme | 'auto';
export type WeatherType = 'clear' | 'rain' | 'snow' | 'storm';
export type PipeStyle = 'green' | 'red' | 'gold';
export type GameSpeed = 0.75 | 1 | 1.25 | 1.5;
export type PipeGapChoice = 'tight' | 'classic' | 'wide';
export type GravityFeel = 'floaty' | 'classic' | 'heavy';
export type BirdSizeChoice = 'tiny' | 'classic' | 'giant';
export type GraphicsQuality = 'classic' | 'high' | 'xhigh';
export type PresetId = 'classic' | 'chill' | 'fast' | 'chaos';

export interface FlappySettings {
  // Visuals & Audio
  birdColor: BirdColorChoice;
  birdTrail: BirdTrail;
  skyTheme: SkyChoice;
  weather: WeatherType;
  pipeStyle: PipeStyle;
  screenShake: boolean;
  showHitboxes: boolean;
  showFps: boolean;
  graphicsQuality: GraphicsQuality;
  muted: boolean;
  vibration: boolean;
  // Gameplay
  gameSpeed: GameSpeed;
  pipeGap: PipeGapChoice;
  gravityFeel: GravityFeel;
  movingPipes: boolean;
  // Fun
  birdSize: BirdSizeChoice;
  godMode: boolean;
  drunkMode: boolean;
  upsideDown: boolean;
}

export interface FlappyPersistedData {
  bestScore: number;
  bestCustomScore: number;
  settings: FlappySettings;
}

export interface FlappyPhysicsConfig {
  speedMultiplier: number;
  pipeGapPx: number;
  gravity: number;
  flapVelocity: number;
  maxFallSpeed: number;
  birdScale: number;
  maxGapTop: number;
}

export const GAME_SPEED_OPTIONS: GameSpeed[] = [0.75, 1, 1.25, 1.5];

export const DEFAULT_SETTINGS: FlappySettings = {
  birdColor: 'yellow',
  birdTrail: 'none',
  skyTheme: 'day',
  weather: 'clear',
  pipeStyle: 'green',
  screenShake: true,
  showHitboxes: false,
  showFps: false,
  graphicsQuality: 'classic',
  muted: false,
  vibration: true,
  gameSpeed: 1,
  pipeGap: 'classic',
  gravityFeel: 'classic',
  movingPipes: false,
  birdSize: 'classic',
  godMode: false,
  drunkMode: false,
  upsideDown: false,
};

export const FLAPPY_PRESETS: Record<
  PresetId,
  { label: string; description: string; patch: Partial<FlappySettings> }
> = {
  classic: {
    label: 'Classic 1.3',
    description: 'Fair arcade physics',
    patch: {
      gameSpeed: 1,
      pipeGap: 'classic',
      gravityFeel: 'classic',
      movingPipes: false,
      birdSize: 'classic',
      godMode: false,
      drunkMode: false,
      upsideDown: false,
    },
  },
  chill: {
    label: 'Chill',
    description: 'Slower, floaty, wide gaps',
    patch: {
      gameSpeed: 0.75,
      pipeGap: 'wide',
      gravityFeel: 'floaty',
      movingPipes: false,
      birdSize: 'classic',
      godMode: false,
      drunkMode: false,
      upsideDown: false,
    },
  },
  fast: {
    label: 'Fast',
    description: '1.5x speed, heavy drop',
    patch: {
      gameSpeed: 1.5,
      pipeGap: 'classic',
      gravityFeel: 'heavy',
      movingPipes: false,
      birdSize: 'classic',
      godMode: false,
      drunkMode: false,
      upsideDown: false,
    },
  },
  chaos: {
    label: 'Chaos',
    description: 'Moving tight pipes & sway',
    patch: {
      gameSpeed: 1.25,
      pipeGap: 'tight',
      gravityFeel: 'classic',
      movingPipes: true,
      birdSize: 'tiny',
      godMode: false,
      drunkMode: true,
      upsideDown: false,
    },
  },
};

export function isClassicFair(settings: FlappySettings): boolean {
  return (
    settings.gameSpeed === 1 &&
    settings.pipeGap === 'classic' &&
    settings.gravityFeel === 'classic' &&
    !settings.movingPipes &&
    settings.birdSize === 'classic' &&
    !settings.godMode &&
    !settings.drunkMode &&
    !settings.upsideDown
  );
}

export function getActivePresetId(settings: FlappySettings): PresetId | null {
  for (const id of Object.keys(FLAPPY_PRESETS) as PresetId[]) {
    const patch = FLAPPY_PRESETS[id].patch;
    const matches = (Object.keys(patch) as Array<keyof FlappySettings>).every(
      (k) => settings[k] === patch[k],
    );
    if (matches) return id;
  }
  return null;
}

export function applyPreset(current: FlappySettings, presetId: PresetId): FlappySettings {
  const preset = FLAPPY_PRESETS[presetId];
  return sanitizeSettings({ ...current, ...preset.patch });
}

/**
 * The faithful 2013 look, physics and sound. Settings only: stats, replays and
 * sync live elsewhere. Screen shake and vibration stay the player's choice.
 */
export const LIKE_2013_PATCH: Partial<FlappySettings> = {
  ...FLAPPY_PRESETS.classic.patch,
  birdColor: 'random',
  birdTrail: 'none',
  skyTheme: 'day',
  weather: 'clear',
  pipeStyle: 'green',
  graphicsQuality: 'classic',
  showHitboxes: false,
  showFps: false,
  muted: false,
};

export function applyLike2013(current: FlappySettings): FlappySettings {
  return sanitizeSettings({ ...current, ...LIKE_2013_PATCH });
}

/** Quality is fixed from the first flap until the next round. */
export function resolveRenderQuality(
  phase: 'ready' | 'playing' | 'paused' | 'gameover',
  selected: GraphicsQuality,
  lockedAtRoundStart: GraphicsQuality,
): GraphicsQuality {
  return phase === 'ready' ? selected : lockedAtRoundStart;
}

export function resetSettingsToClassic(): FlappySettings {
  return { ...DEFAULT_SETTINGS };
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function clampGameSpeed(value: unknown): GameSpeed {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SETTINGS.gameSpeed;
  }
  if ((GAME_SPEED_OPTIONS as number[]).includes(value)) {
    return value as GameSpeed;
  }
  // Snap out-of-range or arbitrary numbers to the nearest allowed speed step
  let best = GAME_SPEED_OPTIONS[0];
  let bestDiff = Math.abs(value - best);
  for (const candidate of GAME_SPEED_OPTIONS) {
    const diff = Math.abs(value - candidate);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best;
}

export function sanitizeSettings(raw: unknown): FlappySettings {
  const src =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  return {
    birdColor: pickEnum(src.birdColor, ['yellow', 'blue', 'red', 'random'] as const, DEFAULT_SETTINGS.birdColor),
    birdTrail: pickEnum(src.birdTrail, ['none', 'sparkle', 'ghost', 'rainbow'] as const, DEFAULT_SETTINGS.birdTrail),
    skyTheme: pickEnum(src.skyTheme, ['day', 'night', 'auto'] as const, DEFAULT_SETTINGS.skyTheme),
    weather: pickEnum(src.weather, ['clear', 'rain', 'snow', 'storm'] as const, DEFAULT_SETTINGS.weather),
    pipeStyle: pickEnum(src.pipeStyle, ['green', 'red', 'gold'] as const, DEFAULT_SETTINGS.pipeStyle),
    screenShake: pickBool(src.screenShake, DEFAULT_SETTINGS.screenShake),
    showHitboxes: pickBool(src.showHitboxes, DEFAULT_SETTINGS.showHitboxes),
    showFps: pickBool(src.showFps, DEFAULT_SETTINGS.showFps),
    muted: pickBool(src.muted, DEFAULT_SETTINGS.muted),
    vibration: pickBool(src.vibration, DEFAULT_SETTINGS.vibration),
    graphicsQuality: pickEnum(src.graphicsQuality, ['classic', 'high', 'xhigh'] as const, DEFAULT_SETTINGS.graphicsQuality),
    gameSpeed: clampGameSpeed(src.gameSpeed),
    pipeGap: pickEnum(src.pipeGap, ['tight', 'classic', 'wide'] as const, DEFAULT_SETTINGS.pipeGap),
    gravityFeel: pickEnum(src.gravityFeel, ['floaty', 'classic', 'heavy'] as const, DEFAULT_SETTINGS.gravityFeel),
    movingPipes: pickBool(src.movingPipes, DEFAULT_SETTINGS.movingPipes),
    birdSize: pickEnum(src.birdSize, ['tiny', 'classic', 'giant'] as const, DEFAULT_SETTINGS.birdSize),
    godMode: pickBool(src.godMode, DEFAULT_SETTINGS.godMode),
    drunkMode: pickBool(src.drunkMode, DEFAULT_SETTINGS.drunkMode),
    upsideDown: pickBool(src.upsideDown, DEFAULT_SETTINGS.upsideDown),
  };
}

export function getPhysicsConfig(settings: FlappySettings): FlappyPhysicsConfig {
  const pipeGapPx =
    settings.pipeGap === 'tight' ? 84 : settings.pipeGap === 'wide' ? 122 : 100;

  const gravityMap: Record<
    GravityFeel,
    { gravity: number; flapVelocity: number; maxFallSpeed: number }
  > = {
    floaty: { gravity: 690, flapVelocity: -230, maxFallSpeed: 360 },
    classic: { gravity: 900, flapVelocity: -260, maxFallSpeed: 420 },
    heavy: { gravity: 1180, flapVelocity: -292, maxFallSpeed: 490 },
  };

  const birdScale =
    settings.birdSize === 'tiny' ? 0.68 : settings.birdSize === 'giant' ? 1.42 : 1.0;

  const phys = gravityMap[settings.gravityFeel];
  return {
    speedMultiplier: settings.gameSpeed,
    pipeGapPx,
    gravity: phys.gravity,
    flapVelocity: phys.flapVelocity,
    maxFallSpeed: phys.maxFallSpeed,
    birdScale,
    maxGapTop: GROUND_Y - pipeGapPx - 56,
  };
}

export function resolveEffectiveSky(skyChoice: SkyChoice, score: number): SkyTheme {
  if (skyChoice === 'day' || skyChoice === 'night') return skyChoice;
  return Math.floor(Math.max(0, score) / 10) % 2 === 0 ? 'day' : 'night';
}

export function parsePersistedData(rawJson: string | null): FlappyPersistedData {
  if (!rawJson) {
    return { bestScore: 0, bestCustomScore: 0, settings: { ...DEFAULT_SETTINGS } };
  }
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { bestScore: 0, bestCustomScore: 0, settings: { ...DEFAULT_SETTINGS } };
    }

    const bestScore =
      typeof parsed.bestScore === 'number' && Number.isFinite(parsed.bestScore) && parsed.bestScore >= 0
        ? Math.floor(parsed.bestScore)
        : 0;
    const bestCustomScore =
      typeof parsed.bestCustomScore === 'number' &&
      Number.isFinite(parsed.bestCustomScore) &&
      parsed.bestCustomScore >= 0
        ? Math.floor(parsed.bestCustomScore)
        : 0;

    // Seamlessly migrate Step 1 flat storage format ({ bestScore, birdColor, skyTheme, muted })
    const rawSettings = parsed.settings ?? {
      birdColor: parsed.birdColor,
      skyTheme: parsed.skyTheme,
      muted: parsed.muted,
    };

    return {
      bestScore,
      bestCustomScore,
      settings: sanitizeSettings(rawSettings),
    };
  } catch {
    return { bestScore: 0, bestCustomScore: 0, settings: { ...DEFAULT_SETTINGS } };
  }
}

export function loadFlappyPersistedData(): FlappyPersistedData {
  if (typeof window === 'undefined') {
    return { bestScore: 0, bestCustomScore: 0, settings: { ...DEFAULT_SETTINGS } };
  }
  try {
    return parsePersistedData(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return { bestScore: 0, bestCustomScore: 0, settings: { ...DEFAULT_SETTINGS } };
  }
}

export function saveFlappyPersistedData(data: FlappyPersistedData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        bestScore: Math.max(0, Math.floor(data.bestScore)),
        bestCustomScore: Math.max(0, Math.floor(data.bestCustomScore)),
        settings: sanitizeSettings(data.settings),
      }),
    );
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}
