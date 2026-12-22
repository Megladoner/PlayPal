export type FlappyPhase = 'ready' | 'playing' | 'paused' | 'gameover';

export type BirdColor = 'yellow' | 'blue' | 'red';
export type BirdColorChoice = BirdColor | 'random';
export type SkyTheme = 'day' | 'night';
export type MedalTier = 'none' | 'bronze' | 'silver' | 'gold' | 'platinum';

export type FlappyEvent =
  | { type: 'flap' }
  | { type: 'point'; score: number }
  | { type: 'hit' }
  | { type: 'god_hit' }
  | { type: 'die' }
  | { type: 'swoosh' };

export interface Pipe {
  id: number;
  x: number;
  /** Current Y coordinate of the bottom edge of the upper pipe (top of the gap). */
  gapTop: number;
  /** Base gapTop around which moving pipes oscillate. */
  baseGapTop: number;
  /** Vertical gap height for this pipe pair. */
  gapSize: number;
  movePhase: number;
  moveAmp: number;
  moveSpeed: number;
  passed: boolean;
}

export interface FlappyState {
  phase: FlappyPhase;
  score: number;
  bestScore: number;
  bestCustomScore: number;
  isFairRun: boolean;
  isNewBest: boolean;
  medal: MedalTier;
  birdColor: BirdColor;
  skyTheme: SkyTheme;
  birdScale: number;
  birdX: number;
  birdY: number;
  birdVy: number;
  birdRotation: number;
  wingTime: number;
  groundX: number;
  pipes: Pipe[];
  nextPipeId: number;
  elapsed: number;
  flashAlpha: number;
  shakeTime: number;
  godCooldown: number;
  hitGround: boolean;
  deathTime: number;
  cardProgress: number;
}

export interface FlappyStorageData {
  bestScore: number;
  birdColor: BirdColorChoice;
  skyTheme: SkyTheme;
  muted: boolean;
}

export const WORLD_WIDTH = 288;
export const WORLD_HEIGHT = 512;
export const LAND_HEIGHT = 112;
export const GROUND_Y = WORLD_HEIGHT - LAND_HEIGHT; // 400

export const BIRD_X = 76;
export const BIRD_READY_Y = 232;
export const BIRD_WIDTH = 34;
export const BIRD_HEIGHT = 24;
/** Tight, forgiving hitbox inset inside the 34x24 bird sprite. */
export const BIRD_HITBOX_INSET_X = 5;
export const BIRD_HITBOX_INSET_Y = 4;

export const PIPE_WIDTH = 52;
export const PIPE_HEIGHT = 320;
export const PIPE_GAP = 100;
export const PIPE_SPACING = 166;
export const PIPE_START_OFFSET = 190;
export const PIPE_MIN_GAP_TOP = 48;
export const PIPE_MAX_GAP_TOP = GROUND_Y - PIPE_GAP - 56; // 244

export const SCROLL_SPEED = 120; // px/s (exact 2 px per 60 Hz frame)
export const GRAVITY = 900; // px/s^2
export const FLAP_VELOCITY = -260; // px/s
export const MAX_FALL_SPEED = 420; // px/s

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.1;
export const RESTART_LOCKOUT_SECONDS = 0.55;

export const STORAGE_KEY = 'playpal_flappy_v1';

export const DEFAULT_STORAGE: FlappyStorageData = {
  bestScore: 0,
  birdColor: 'yellow',
  skyTheme: 'day',
  muted: false,
};
