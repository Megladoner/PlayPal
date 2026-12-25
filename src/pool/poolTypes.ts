// Plain JSON-safe types, so the same engine can run inside a Durable Object later.

/** Playfield in table units (2:1). Origin is the top-left cushion nose. */
export const TABLE_W = 1000;
export const TABLE_H = 500;
export const BALL_R = 13;
export const HEAD_STRING_X = 250;
export const FOOT_SPOT = { x: 750, y: 250 };
export const FIXED_DT = 1 / 120;
export const MAX_SHOT_SPEED = 3200;
export const MAX_SHOT_TICKS = 120 * 25;

export interface Ball {
  id: number; // 0 = cue, 1-7 solids, 8, 9-15 stripes
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

export interface ShotInput {
  angle: number; // radians, table coordinates
  power: number; // 0..1
  /** Reserved for a later phase; Phase 1 physics ignores it. */
  spin?: { x: number; y: number };
}

export interface ShotRecord {
  firstContactBallId: number | null;
  railContacts: Array<{ ballId: number; afterContact: boolean }>;
  pocketedBallIds: number[];
}

export interface PhysicsEvent {
  type: 'ball' | 'rail' | 'pocket';
  ballId: number;
  speed: number;
}

export type BallGroup = 'solids' | 'stripes';
export type PlayerIndex = 0 | 1;
export type BallInHand = 'none' | 'kitchen' | 'anywhere';

export interface PoolMatch {
  balls: Ball[];
  current: PlayerIndex;
  groups: [BallGroup | null, BallGroup | null];
  isBreak: boolean;
  ballInHand: BallInHand;
  foul: string | null;
  winner: PlayerIndex | null;
  winReason: string | null;
  shotCount: number;
  message: string;
}

export type PoolThemeId = 'green' | 'blue' | 'burgundy';

export const groupOf = (id: number): BallGroup | null =>
  id >= 1 && id <= 7 ? 'solids' : id >= 9 && id <= 15 ? 'stripes' : null;
