export type PoolBallGroup = 'solids' | 'stripes';
export type PoolPlayerId = 'p1' | 'p2';
export type PoolTurnPhase = 'aiming' | 'moving' | 'gameover';
export type PoolBallInHandMode = 'none' | 'behind-head-string' | 'anywhere';
export type PoolGameMode = 'local' | 'ai' | 'online';
export type PoolAiDifficulty = 'rookie' | 'casual' | 'club' | 'master';
export type PoolBreakChoice = 'player' | 'ai' | 'random';
export type PoolThemeId = 'classic-green' | 'tournament-blue' | 'burgundy-lounge';

export interface PoolAiLevelInfo {
  id: PoolAiDifficulty;
  label: string;
  description: string;
}

export const POOL_AI_LEVELS: ReadonlyArray<PoolAiLevelInfo> = [
  { id: 'rookie', label: 'Rookie', description: 'Relaxed aim with wider scatter' },
  { id: 'casual', label: 'Casual', description: 'Makes straight shots, misses tight cuts' },
  { id: 'club', label: 'Club', description: 'Solid cuts & smart foul avoidance' },
  { id: 'master', label: 'Master', description: 'Sharp precision & safety planning' },
];

// Logical 2:1 tournament playfield (independent of screen size / DPR)
export const PLAY_W = 800;
export const PLAY_H = 400;
export const RAIL_THICKNESS = 48;
export const TABLE_W = PLAY_W + RAIL_THICKNESS * 2; // 896
export const TABLE_H = PLAY_H + RAIL_THICKNESS * 2; // 496

export const PLAY_MIN_X = RAIL_THICKNESS; // 48
export const PLAY_MAX_X = RAIL_THICKNESS + PLAY_W; // 848
export const PLAY_MIN_Y = RAIL_THICKNESS; // 48
export const PLAY_MAX_Y = RAIL_THICKNESS + PLAY_H; // 448
export const PLAY_CENTER_X = PLAY_MIN_X + PLAY_W / 2; // 448
export const PLAY_CENTER_Y = PLAY_MIN_Y + PLAY_H / 2; // 248

export const HEAD_STRING_X = PLAY_MIN_X + PLAY_W * 0.25; // 248
export const FOOT_SPOT_X = PLAY_MIN_X + PLAY_W * 0.75; // 648
export const FOOT_SPOT_Y = PLAY_CENTER_Y; // 248

export const BALL_RADIUS = 11.5;
export const BALL_DIAMETER = BALL_RADIUS * 2;

export const CORNER_POCKET_OPENING = 46; // mouth width along each rail axis
export const SIDE_POCKET_OPENING = 48; // mouth width along top/bottom rail
export const CORNER_POCKET_RADIUS = 23;
export const SIDE_POCKET_RADIUS = 21;
export const CORNER_CAPTURE_RADIUS = 22.5;
export const SIDE_CAPTURE_RADIUS = 21.5;

export interface PoolPocket {
  id: number;
  kind: 'corner' | 'side';
  x: number;
  y: number;
  visualRadius: number;
  captureRadius: number;
}

export const POOL_POCKETS: ReadonlyArray<PoolPocket> = [
  {
    id: 0,
    kind: 'corner',
    x: PLAY_MIN_X - 4,
    y: PLAY_MIN_Y - 4,
    visualRadius: CORNER_POCKET_RADIUS,
    captureRadius: CORNER_CAPTURE_RADIUS,
  },
  {
    id: 1,
    kind: 'side',
    x: PLAY_CENTER_X,
    y: PLAY_MIN_Y - 9,
    visualRadius: SIDE_POCKET_RADIUS,
    captureRadius: SIDE_CAPTURE_RADIUS,
  },
  {
    id: 2,
    kind: 'corner',
    x: PLAY_MAX_X + 4,
    y: PLAY_MIN_Y - 4,
    visualRadius: CORNER_POCKET_RADIUS,
    captureRadius: CORNER_CAPTURE_RADIUS,
  },
  {
    id: 3,
    kind: 'corner',
    x: PLAY_MIN_X - 4,
    y: PLAY_MAX_Y + 4,
    visualRadius: CORNER_POCKET_RADIUS,
    captureRadius: CORNER_CAPTURE_RADIUS,
  },
  {
    id: 4,
    kind: 'side',
    x: PLAY_CENTER_X,
    y: PLAY_MAX_Y + 9,
    visualRadius: SIDE_POCKET_RADIUS,
    captureRadius: SIDE_CAPTURE_RADIUS,
  },
  {
    id: 5,
    kind: 'corner',
    x: PLAY_MAX_X + 4,
    y: PLAY_MAX_Y + 4,
    visualRadius: CORNER_POCKET_RADIUS,
    captureRadius: CORNER_CAPTURE_RADIUS,
  },
];

// Deterministic fixed-timestep physics constants (logical units per second)
export const FIXED_DT = 1 / 60;
export const PHYSICS_SUBSTEPS = 12;
export const MAX_SHOT_TICKS = 60 * 14; // Hard cap: 14s so every shot settles deterministically
export const MAX_SHOT_SPEED = 1480;
export const MIN_SHOT_POWER = 0.06;
export const BALL_RESTITUTION = 0.94;
export const RAIL_RESTITUTION = 0.8;
export const FRICTION_DECEL = 165;
export const LINEAR_DAMPING = 0.26;
export const STOP_SPEED_THRESHOLD = 4.5;

export const SOLID_BALL_IDS: ReadonlyArray<number> = [1, 2, 3, 4, 5, 6, 7];
export const STRIPE_BALL_IDS: ReadonlyArray<number> = [9, 10, 11, 12, 13, 14, 15];
export const EIGHT_BALL_ID = 8;
export const CUE_BALL_ID = 0;

export const POOL_BALL_COLORS: Readonly<Record<number, string>> = {
  0: '#f8fafc', // Cue ball
  1: '#f5c518', // Yellow
  2: '#1d4ed8', // Blue
  3: '#dc2626', // Red
  4: '#6d28d9', // Purple
  5: '#ea580c', // Orange
  6: '#15803d', // Green
  7: '#7f1d1d', // Maroon
  8: '#111827', // Black
  9: '#f5c518',
  10: '#1d4ed8',
  11: '#dc2626',
  12: '#6d28d9',
  13: '#ea580c',
  14: '#15803d',
  15: '#7f1d1d',
};

export interface PoolBall {
  id: number; // 0 = cue, 1..7 = solids, 8 = eight, 9..15 = stripes
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

export interface PoolShotInput {
  angle: number; // radians in logical table coordinates
  power: number; // 0..1
  spin?: { x: number; y: number }; // optional -1..1 english/follow/draw for future extensions
}

export interface PoolPocketingAnimation {
  ballId: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  progress: number; // 0..1
}

export type PoolPhysicsEvent =
  | { type: 'ball_hit'; ballA: number; ballB: number; intensity: number; x: number; y: number }
  | { type: 'rail_hit'; ballId: number; rail: string; intensity: number; x: number; y: number }
  | { type: 'pocket'; ballId: number; pocketId: number; x: number; y: number };

export interface PoolShotTelemetry {
  firstContactBallId: number | null;
  railContacts: Array<{ ballId: number; rail: string }>;
  objectBallsHitRail: number[];
  postContactRailHit: boolean;
  pocketedBallIds: number[];
  cueScratch: boolean;
  maxBallSpeed: number;
  ticks: number;
  settled: boolean;
  events: PoolPhysicsEvent[];
}

export interface PoolPlayerState {
  id: PoolPlayerId;
  name: string;
  group: PoolBallGroup | null;
}

export type PoolFoulCode =
  | 'scratch'
  | 'no_hit'
  | 'wrong_ball_first'
  | 'no_rail'
  | 'illegal_break';

export type PoolEndReason =
  | 'legal_8ball'
  | 'early_8ball'
  | 'scratch_on_8ball'
  | 'foul_on_8ball'
  | 'resign';

export interface PoolMatchResult {
  winner: PoolPlayerId;
  loser: PoolPlayerId;
  reason: PoolEndReason;
  headline: string;
  detail: string;
}

export interface PoolShotSummary {
  isBreak: boolean;
  foul: boolean;
  foulCode: PoolFoulCode | null;
  keepsTurn: boolean;
  assignedGroup: PoolBallGroup | null;
  pocketedObjectIds: number[];
  eightRespotted: boolean;
  cueScratch: boolean;
  ballInHand: PoolBallInHandMode;
  message: string;
  tone: 'neutral' | 'good' | 'foul' | 'win';
}

export interface PoolConfig {
  mode: PoolGameMode;
  p1Name: string;
  p2Name: string;
  aiSide?: PoolPlayerId | null;
  aiDifficulty?: PoolAiDifficulty;
  breakChoice?: PoolBreakChoice;
}

export interface PoolGameState {
  config: PoolConfig;
  balls: PoolBall[];
  players: Record<PoolPlayerId, PoolPlayerState>;
  currentTurn: PoolPlayerId;
  turnPhase: PoolTurnPhase;
  isBreakShot: boolean;
  ballInHand: PoolBallInHandMode;
  shotCount: number;
  statusMessage: string | null;
  statusTone: 'neutral' | 'good' | 'foul' | 'win';
  lastPocketedIds: number[];
  result: PoolMatchResult | null;
}

export function getBallGroup(ballId: number): PoolBallGroup | 'eight' | 'cue' {
  if (ballId === CUE_BALL_ID) return 'cue';
  if (ballId === EIGHT_BALL_ID) return 'eight';
  return ballId >= 1 && ballId <= 7 ? 'solids' : 'stripes';
}

export function getOppositePlayer(player: PoolPlayerId): PoolPlayerId {
  return player === 'p1' ? 'p2' : 'p1';
}

export function getOppositeGroup(group: PoolBallGroup): PoolBallGroup {
  return group === 'solids' ? 'stripes' : 'solids';
}
