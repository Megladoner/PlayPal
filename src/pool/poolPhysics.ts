import {
  BALL_DIAMETER,
  BALL_RADIUS,
  BALL_RESTITUTION,
  CORNER_POCKET_OPENING,
  CUE_BALL_ID,
  EIGHT_BALL_ID,
  FIXED_DT,
  FOOT_SPOT_X,
  FOOT_SPOT_Y,
  FRICTION_DECEL,
  HEAD_STRING_X,
  LINEAR_DAMPING,
  MAX_SHOT_SPEED,
  MAX_SHOT_TICKS,
  MIN_SHOT_POWER,
  PHYSICS_SUBSTEPS,
  PLAY_CENTER_X,
  PLAY_MAX_X,
  PLAY_MAX_Y,
  PLAY_MIN_X,
  PLAY_MIN_Y,
  POOL_POCKETS,
  RAIL_RESTITUTION,
  SIDE_POCKET_OPENING,
  STOP_SPEED_THRESHOLD,
  type PoolBall,
  type PoolBallInHandMode,
  type PoolPhysicsEvent,
  type PoolShotInput,
  type PoolShotTelemetry,
} from './poolTypes';

export interface CushionSegment {
  rail: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isJaw: boolean;
}

const SQRT3_HALF = Math.sqrt(3) / 2;
const CORNER_GAP = CORNER_POCKET_OPENING * 0.56; // cushion cut along each axis (~25.8)
const SIDE_GAP = SIDE_POCKET_OPENING * 0.5; // half mouth width along top/bottom rail (24)
const JAW_DEPTH = 16;
const CORNER_JAW_SPREAD = 6;
const SIDE_JAW_SPREAD = 5;

/**
 * Six straight cushion rails plus 12 angled pocket jaws so shots funnel naturally
 * into corner and side pockets instead of snagging on flat box corners.
 */
export const CUSHION_SEGMENTS: ReadonlyArray<CushionSegment> = [
  // Top-left cushion + jaws
  { rail: 'top-left', x1: PLAY_MIN_X + CORNER_GAP, y1: PLAY_MIN_Y, x2: PLAY_CENTER_X - SIDE_GAP, y2: PLAY_MIN_Y, isJaw: false },
  { rail: 'top-left-jaw-l', x1: PLAY_MIN_X + CORNER_GAP, y1: PLAY_MIN_Y, x2: PLAY_MIN_X + CORNER_GAP - JAW_DEPTH, y2: PLAY_MIN_Y - JAW_DEPTH + CORNER_JAW_SPREAD, isJaw: true },
  { rail: 'top-left-jaw-r', x1: PLAY_CENTER_X - SIDE_GAP, y1: PLAY_MIN_Y, x2: PLAY_CENTER_X - SIDE_GAP + SIDE_JAW_SPREAD, y2: PLAY_MIN_Y - JAW_DEPTH, isJaw: true },

  // Top-right cushion + jaws
  { rail: 'top-right', x1: PLAY_CENTER_X + SIDE_GAP, y1: PLAY_MIN_Y, x2: PLAY_MAX_X - CORNER_GAP, y2: PLAY_MIN_Y, isJaw: false },
  { rail: 'top-right-jaw-l', x1: PLAY_CENTER_X + SIDE_GAP, y1: PLAY_MIN_Y, x2: PLAY_CENTER_X + SIDE_GAP - SIDE_JAW_SPREAD, y2: PLAY_MIN_Y - JAW_DEPTH, isJaw: true },
  { rail: 'top-right-jaw-r', x1: PLAY_MAX_X - CORNER_GAP, y1: PLAY_MIN_Y, x2: PLAY_MAX_X - CORNER_GAP + JAW_DEPTH, y2: PLAY_MIN_Y - JAW_DEPTH + CORNER_JAW_SPREAD, isJaw: true },

  // Bottom-left cushion + jaws
  { rail: 'bottom-left', x1: PLAY_MIN_X + CORNER_GAP, y1: PLAY_MAX_Y, x2: PLAY_CENTER_X - SIDE_GAP, y2: PLAY_MAX_Y, isJaw: false },
  { rail: 'bottom-left-jaw-l', x1: PLAY_MIN_X + CORNER_GAP, y1: PLAY_MAX_Y, x2: PLAY_MIN_X + CORNER_GAP - JAW_DEPTH, y2: PLAY_MAX_Y + JAW_DEPTH - CORNER_JAW_SPREAD, isJaw: true },
  { rail: 'bottom-left-jaw-r', x1: PLAY_CENTER_X - SIDE_GAP, y1: PLAY_MAX_Y, x2: PLAY_CENTER_X - SIDE_GAP + SIDE_JAW_SPREAD, y2: PLAY_MAX_Y + JAW_DEPTH, isJaw: true },

  // Bottom-right cushion + jaws
  { rail: 'bottom-right', x1: PLAY_CENTER_X + SIDE_GAP, y1: PLAY_MAX_Y, x2: PLAY_MAX_X - CORNER_GAP, y2: PLAY_MAX_Y, isJaw: false },
  { rail: 'bottom-right-jaw-l', x1: PLAY_CENTER_X + SIDE_GAP, y1: PLAY_MAX_Y, x2: PLAY_CENTER_X + SIDE_GAP - SIDE_JAW_SPREAD, y2: PLAY_MAX_Y + JAW_DEPTH, isJaw: true },
  { rail: 'bottom-right-jaw-r', x1: PLAY_MAX_X - CORNER_GAP, y1: PLAY_MAX_Y, x2: PLAY_MAX_X - CORNER_GAP + JAW_DEPTH, y2: PLAY_MAX_Y + JAW_DEPTH - CORNER_JAW_SPREAD, isJaw: true },

  // Left cushion + jaws
  { rail: 'left', x1: PLAY_MIN_X, y1: PLAY_MIN_Y + CORNER_GAP, x2: PLAY_MIN_X, y2: PLAY_MAX_Y - CORNER_GAP, isJaw: false },
  { rail: 'left-jaw-t', x1: PLAY_MIN_X, y1: PLAY_MIN_Y + CORNER_GAP, x2: PLAY_MIN_X - JAW_DEPTH + CORNER_JAW_SPREAD, y2: PLAY_MIN_Y + CORNER_GAP - JAW_DEPTH, isJaw: true },
  { rail: 'left-jaw-b', x1: PLAY_MIN_X, y1: PLAY_MAX_Y - CORNER_GAP, x2: PLAY_MIN_X - JAW_DEPTH + CORNER_JAW_SPREAD, y2: PLAY_MAX_Y - CORNER_GAP + JAW_DEPTH, isJaw: true },

  // Right cushion + jaws
  { rail: 'right', x1: PLAY_MAX_X, y1: PLAY_MIN_Y + CORNER_GAP, x2: PLAY_MAX_X, y2: PLAY_MAX_Y - CORNER_GAP, isJaw: false },
  { rail: 'right-jaw-t', x1: PLAY_MAX_X, y1: PLAY_MIN_Y + CORNER_GAP, x2: PLAY_MAX_X + JAW_DEPTH - CORNER_JAW_SPREAD, y2: PLAY_MIN_Y + CORNER_GAP - JAW_DEPTH, isJaw: true },
  { rail: 'right-jaw-b', x1: PLAY_MAX_X, y1: PLAY_MAX_Y - CORNER_GAP, x2: PLAY_MAX_X + JAW_DEPTH - CORNER_JAW_SPREAD, y2: PLAY_MAX_Y - CORNER_GAP + JAW_DEPTH, isJaw: true },
];

export const RACK_CORNER_GAP = CORNER_GAP;
export const RACK_SIDE_GAP = SIDE_GAP;

export function clonePoolBalls(balls: ReadonlyArray<PoolBall>): PoolBall[] {
  return balls.map((b) => ({ ...b }));
}

export function getBallById(balls: ReadonlyArray<PoolBall>, id: number): PoolBall | undefined {
  return balls.find((b) => b.id === id);
}

export function getDefaultCueBallPosition(): { x: number; y: number } {
  return { x: HEAD_STRING_X - 64, y: FOOT_SPOT_Y };
}

/**
 * Standard 15-ball 8-ball rack:
 * - Solid/stripe alternating around the triangle
 * - 8-ball centered in row 2 (middle of the triangle)
 * - One solid (5) and one stripe (12) on the two back corners
 * - Cue ball placed behind the head string
 */
export function createInitialPoolBalls(): PoolBall[] {
  const rowOrder: ReadonlyArray<ReadonlyArray<number>> = [
    [1],
    [9, 2],
    [3, EIGHT_BALL_ID, 10],
    [11, 4, 13, 6],
    [5, 14, 7, 15, 12],
  ];

  const spacing = BALL_DIAMETER + 0.35;
  const colDx = spacing * SQRT3_HALF;
  const cuePos = getDefaultCueBallPosition();

  const balls: PoolBall[] = [
    {
      id: CUE_BALL_ID,
      x: cuePos.x,
      y: cuePos.y,
      vx: 0,
      vy: 0,
      pocketed: false,
    },
  ];

  for (let row = 0; row < rowOrder.length; row += 1) {
    const ids = rowOrder[row];
    const x = FOOT_SPOT_X + row * colDx;
    const startY = FOOT_SPOT_Y - ((ids.length - 1) * spacing) / 2;
    for (let col = 0; col < ids.length; col += 1) {
      balls.push({
        id: ids[col],
        x,
        y: startY + col * spacing,
        vx: 0,
        vy: 0,
        pocketed: false,
      });
    }
  }

  return balls;
}

export function areBallsMoving(balls: ReadonlyArray<PoolBall>): boolean {
  for (const b of balls) {
    if (b.pocketed) continue;
    if (b.vx !== 0 || b.vy !== 0) return true;
  }
  return false;
}

export function canPlaceCueBall(
  balls: ReadonlyArray<PoolBall>,
  x: number,
  y: number,
  mode: Exclude<PoolBallInHandMode, 'none'> = 'anywhere',
  clearance = 0.8,
): boolean {
  const minX = PLAY_MIN_X + BALL_RADIUS + 0.5;
  const maxX = mode === 'behind-head-string' ? HEAD_STRING_X - BALL_RADIUS * 0.1 : PLAY_MAX_X - BALL_RADIUS - 0.5;
  const minY = PLAY_MIN_Y + BALL_RADIUS + 0.5;
  const maxY = PLAY_MAX_Y - BALL_RADIUS - 0.5;

  if (x < minX || x > maxX || y < minY || y > maxY) {
    return false;
  }

  const minDist = BALL_DIAMETER + clearance;
  const minDistSq = minDist * minDist;
  for (const b of balls) {
    if (b.pocketed || b.id === CUE_BALL_ID) continue;
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy < minDistSq) {
      return false;
    }
  }
  return true;
}

export function clampCueBallPosition(
  x: number,
  y: number,
  mode: Exclude<PoolBallInHandMode, 'none'> = 'anywhere',
): { x: number; y: number } {
  const minX = PLAY_MIN_X + BALL_RADIUS + 1;
  const maxX = mode === 'behind-head-string' ? HEAD_STRING_X - BALL_RADIUS * 0.15 : PLAY_MAX_X - BALL_RADIUS - 1;
  const minY = PLAY_MIN_Y + BALL_RADIUS + 1;
  const maxY = PLAY_MAX_Y - BALL_RADIUS - 1;
  return {
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y)),
  };
}

/**
 * Finds a clear spot for placing a ball (e.g., cue ball after scratch or re-spotting the 8-ball).
 */
export function findOpenSpot(
  balls: ReadonlyArray<PoolBall>,
  preferredX: number,
  preferredY: number,
  excludeId: number,
  mode: PoolBallInHandMode = 'anywhere',
): { x: number; y: number } {
  const maxX = mode === 'behind-head-string' ? HEAD_STRING_X - BALL_RADIUS * 0.2 : PLAY_MAX_X - BALL_RADIUS - 2;
  const minX = PLAY_MIN_X + BALL_RADIUS + 2;
  const minY = PLAY_MIN_Y + BALL_RADIUS + 2;
  const maxY = PLAY_MAX_Y - BALL_RADIUS - 2;

  const isClear = (cx: number, cy: number): boolean => {
    if (cx < minX || cx > maxX || cy < minY || cy > maxY) return false;
    const minDist = BALL_DIAMETER + 1.2;
    const minDistSq = minDist * minDist;
    for (const b of balls) {
      if (b.pocketed || b.id === excludeId) continue;
      const dx = b.x - cx;
      const dy = b.y - cy;
      if (dx * dx + dy * dy < minDistSq) return false;
    }
    return true;
  };

  const startX = Math.max(minX, Math.min(maxX, preferredX));
  const startY = Math.max(minY, Math.min(maxY, preferredY));
  if (isClear(startX, startY)) {
    return { x: startX, y: startY };
  }

  for (let ring = 1; ring <= 24; ring += 1) {
    const r = ring * (BALL_RADIUS * 1.15);
    const samples = Math.max(12, ring * 10);
    for (let i = 0; i < samples; i += 1) {
      const a = (Math.PI * 2 * i) / samples;
      const tx = startX + Math.cos(a) * r;
      const ty = startY + Math.sin(a) * r;
      if (isClear(tx, ty)) {
        return { x: tx, y: ty };
      }
    }
  }
  return { x: startX, y: startY };
}

export function spotBall(
  balls: PoolBall[],
  ballId: number,
  preferredX: number,
  preferredY: number,
  mode: PoolBallInHandMode = 'anywhere',
): void {
  const ball = getBallById(balls, ballId);
  if (!ball) return;
  const pos = findOpenSpot(balls, preferredX, preferredY, ballId, mode);
  ball.x = pos.x;
  ball.y = pos.y;
  ball.vx = 0;
  ball.vy = 0;
  ball.pocketed = false;
}

export function createShotTelemetry(): PoolShotTelemetry {
  return {
    firstContactBallId: null,
    railContacts: [],
    objectBallsHitRail: [],
    postContactRailHit: false,
    pocketedBallIds: [],
    cueScratch: false,
    maxBallSpeed: 0,
    ticks: 0,
    settled: false,
    events: [],
  };
}

/**
 * Applies a shot impulse to the cue ball using a slight easing curve for fine soft-shot control.
 */
export function launchCueBall(balls: PoolBall[], shot: PoolShotInput): boolean {
  const cue = getBallById(balls, CUE_BALL_ID);
  if (!cue || cue.pocketed) return false;

  const power = Math.max(0, Math.min(1, shot.power));
  if (!Number.isFinite(shot.angle) || power < MIN_SHOT_POWER) {
    return false;
  }

  const speed = (0.14 + 0.86 * Math.pow(power, 1.18)) * MAX_SHOT_SPEED;
  cue.vx = Math.cos(shot.angle) * speed;
  cue.vy = Math.sin(shot.angle) * speed;
  return true;
}

function recordRailHit(
  telemetry: PoolShotTelemetry | undefined,
  ballId: number,
  rail: string,
  intensity: number,
  x: number,
  y: number,
  outEvents: PoolPhysicsEvent[],
): void {
  const ev: PoolPhysicsEvent = { type: 'rail_hit', ballId, rail, intensity, x, y };
  outEvents.push(ev);
  if (!telemetry) return;

  telemetry.railContacts.push({ ballId, rail });
  if (telemetry.firstContactBallId !== null) {
    telemetry.postContactRailHit = true;
  }
  if (ballId !== CUE_BALL_ID && !telemetry.objectBallsHitRail.includes(ballId)) {
    telemetry.objectBallsHitRail.push(ballId);
  }
  telemetry.events.push(ev);
}

function resolveSegmentCollision(
  ball: PoolBall,
  seg: CushionSegment,
  telemetry: PoolShotTelemetry | undefined,
  outEvents: PoolPhysicsEvent[],
): void {
  const abx = seg.x2 - seg.x1;
  const aby = seg.y2 - seg.y1;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-8) return;

  const apx = ball.x - seg.x1;
  const apy = ball.y - seg.y1;
  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby) / abLenSq));
  const closestX = seg.x1 + abx * t;
  const closestY = seg.y1 + aby * t;

  const dx = ball.x - closestX;
  const dy = ball.y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= BALL_RADIUS * BALL_RADIUS) return;

  let nx: number;
  let ny: number;
  let dist: number;
  if (distSq > 1e-8) {
    dist = Math.sqrt(distSq);
    nx = dx / dist;
    ny = dy / dist;
  } else {
    const len = Math.sqrt(abLenSq);
    nx = -aby / len;
    ny = abx / len;
    dist = 0;
  }

  // Push ball out of cushion
  const overlap = BALL_RADIUS - dist;
  ball.x += nx * overlap;
  ball.y += ny * overlap;

  const vn = ball.vx * nx + ball.vy * ny;
  if (vn >= 0) return;

  const restitution = seg.isJaw ? RAIL_RESTITUTION * 0.88 : RAIL_RESTITUTION;
  const j = -(1 + restitution) * vn;
  ball.vx += j * nx;
  ball.vy += j * ny;

  // Tiny tangential cushion drag
  const tx = -ny;
  const ty = nx;
  const vt = ball.vx * tx + ball.vy * ty;
  ball.vx -= vt * 0.025 * tx;
  ball.vy -= vt * 0.025 * ty;

  const intensity = Math.min(1, Math.abs(vn) / (MAX_SHOT_SPEED * 0.72));
  if (intensity > 0.04) {
    recordRailHit(telemetry, ball.id, seg.rail, intensity, closestX, closestY, outEvents);
  }
}

function resolveSafetyBounds(
  ball: PoolBall,
  telemetry: PoolShotTelemetry | undefined,
  outEvents: PoolPhysicsEvent[],
): void {
  // Backstop far outside the pocket jaws so nothing can ever leave the outer frame.
  const hardMinX = PLAY_MIN_X - 24;
  const hardMaxX = PLAY_MAX_X + 24;
  const hardMinY = PLAY_MIN_Y - 24;
  const hardMaxY = PLAY_MAX_Y + 24;
  if (ball.x - BALL_RADIUS < hardMinX) {
    ball.x = hardMinX + BALL_RADIUS;
    if (ball.vx < 0) {
      ball.vx = -ball.vx * RAIL_RESTITUTION;
      recordRailHit(telemetry, ball.id, 'left-backstop', Math.min(1, Math.abs(ball.vx) / 700), ball.x, ball.y, outEvents);
    }
  } else if (ball.x + BALL_RADIUS > hardMaxX) {
    ball.x = hardMaxX - BALL_RADIUS;
    if (ball.vx > 0) {
      ball.vx = -ball.vx * RAIL_RESTITUTION;
      recordRailHit(telemetry, ball.id, 'right-backstop', Math.min(1, Math.abs(ball.vx) / 700), ball.x, ball.y, outEvents);
    }
  }
  if (ball.y - BALL_RADIUS < hardMinY) {
    ball.y = hardMinY + BALL_RADIUS;
    if (ball.vy < 0) {
      ball.vy = -ball.vy * RAIL_RESTITUTION;
      recordRailHit(telemetry, ball.id, 'top-backstop', Math.min(1, Math.abs(ball.vy) / 700), ball.x, ball.y, outEvents);
    }
  } else if (ball.y + BALL_RADIUS > hardMaxY) {
    ball.y = hardMaxY - BALL_RADIUS;
    if (ball.vy > 0) {
      ball.vy = -ball.vy * RAIL_RESTITUTION;
      recordRailHit(telemetry, ball.id, 'bottom-backstop', Math.min(1, Math.abs(ball.vy) / 700), ball.x, ball.y, outEvents);
    }
  }
}

/**
 * Advances the pool physics by one fixed tick (`dt`) using `substeps` sub-steps.
 * Mutates `balls` in place for performance and returns emitted events + settled flag.
 */
export function stepPoolPhysics(
  balls: PoolBall[],
  dt: number = FIXED_DT,
  substeps: number = PHYSICS_SUBSTEPS,
  telemetry?: PoolShotTelemetry,
  spin?: { x: number; y: number },
): { settled: boolean; events: PoolPhysicsEvent[] } {
  const events: PoolPhysicsEvent[] = [];
  const subDt = dt / substeps;
  const dampingFactor = Math.max(0, 1 - LINEAR_DAMPING * subDt);
  let spinApplied = false;

  for (let s = 0; s < substeps; s += 1) {
    // 1. Integrate positions & rolling friction
    for (const b of balls) {
      if (b.pocketed) continue;
      b.x += b.vx * subDt;
      b.y += b.vy * subDt;

      const speed = Math.hypot(b.vx, b.vy);
      if (telemetry && speed > telemetry.maxBallSpeed) {
        telemetry.maxBallSpeed = speed;
      }
      if (speed > 0) {
        const nextSpeed = Math.max(0, speed * dampingFactor - FRICTION_DECEL * subDt);
        if (nextSpeed < STOP_SPEED_THRESHOLD) {
          b.vx = 0;
          b.vy = 0;
        } else {
          const scale = nextSpeed / speed;
          b.vx *= scale;
          b.vy *= scale;
        }
      }
    }

    // 2. Pocket capture checks
    for (const b of balls) {
      if (b.pocketed) continue;
      for (const p of POOL_POCKETS) {
        const dx = b.x - p.x;
        const dy = b.y - p.y;
        const r = p.captureRadius;
        if (dx * dx + dy * dy <= r * r) {
          b.pocketed = true;
          b.vx = 0;
          b.vy = 0;
          const ev: PoolPhysicsEvent = {
            type: 'pocket',
            ballId: b.id,
            pocketId: p.id,
            x: b.x,
            y: b.y,
          };
          events.push(ev);
          if (telemetry) {
            telemetry.pocketedBallIds.push(b.id);
            if (b.id === CUE_BALL_ID) {
              telemetry.cueScratch = true;
            }
            telemetry.events.push(ev);
          }
          break;
        }
      }
    }

    // 3. Cushion & pocket jaw collisions
    for (const b of balls) {
      if (b.pocketed) continue;
      for (const seg of CUSHION_SEGMENTS) {
        resolveSegmentCollision(b, seg, telemetry, events);
      }
      resolveSafetyBounds(b, telemetry, events);
    }

    // 4. Elastic ball-to-ball collisions
    const count = balls.length;
    for (let i = 0; i < count; i += 1) {
      const a = balls[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < count; j += 1) {
        const b = balls[j];
        if (b.pocketed) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        const minDist = BALL_DIAMETER;
        if (distSq >= minDist * minDist || distSq < 1e-10) continue;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;

        // Positional correction (equal mass)
        const overlap = (minDist - dist) * 0.5;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal > 0) continue;

        const isFirstCueContact =
          Boolean(telemetry && telemetry.firstContactBallId === null) &&
          (a.id === CUE_BALL_ID || b.id === CUE_BALL_ID);

        // Save pre-impact cue velocity for optional gentle follow/draw spin
        const cueBall = a.id === CUE_BALL_ID ? a : b.id === CUE_BALL_ID ? b : null;
        const preCueVx = cueBall ? cueBall.vx : 0;
        const preCueVy = cueBall ? cueBall.vy : 0;

        // Equal-mass elastic impulse
        const impulse = (-(1 + BALL_RESTITUTION) * velAlongNormal) * 0.5;
        a.vx -= impulse * nx;
        a.vy -= impulse * ny;
        b.vx += impulse * nx;
        b.vy += impulse * ny;

        if (isFirstCueContact && telemetry) {
          telemetry.firstContactBallId = a.id === CUE_BALL_ID ? b.id : a.id;

          if (spin && cueBall && !spinApplied && (Math.abs(spin.x) > 0.01 || Math.abs(spin.y) > 0.01)) {
            spinApplied = true;
            const speed = Math.hypot(preCueVx, preCueVy);
            if (speed > 10) {
              const dirX = preCueVx / speed;
              const dirY = preCueVy / speed;
              const sideX = -dirY;
              const sideY = dirX;
              const clampedFollow = Math.max(-1, Math.min(1, spin.y));
              const clampedSide = Math.max(-1, Math.min(1, spin.x));
              const spinStrength = Math.min(speed * 0.42, 420);
              cueBall.vx += dirX * clampedFollow * spinStrength + sideX * clampedSide * spinStrength * 0.28;
              cueBall.vy += dirY * clampedFollow * spinStrength + sideY * clampedSide * spinStrength * 0.28;
            }
          }
        }

        const intensity = Math.min(1, Math.abs(velAlongNormal) / (MAX_SHOT_SPEED * 0.78));
        if (intensity > 0.025) {
          const ev: PoolPhysicsEvent = {
            type: 'ball_hit',
            ballA: a.id,
            ballB: b.id,
            intensity,
            x: (a.x + b.x) * 0.5,
            y: (a.y + b.y) * 0.5,
          };
          events.push(ev);
          if (telemetry) telemetry.events.push(ev);
        }
      }
    }
  }

  let settled = !areBallsMoving(balls);
  if (telemetry) {
    telemetry.ticks += 1;
    if (telemetry.ticks >= MAX_SHOT_TICKS) {
      for (const b of balls) {
        b.vx = 0;
        b.vy = 0;
      }
      settled = true;
    }
    telemetry.settled = settled;
  }

  return { settled, events };
}

/**
 * Pure deterministic full-shot simulation (ideal for tests, AI lookahead, and server validation).
 */
export function simulateShot(
  initialBalls: ReadonlyArray<PoolBall>,
  shot: PoolShotInput,
): { balls: PoolBall[]; telemetry: PoolShotTelemetry } {
  const balls = clonePoolBalls(initialBalls);
  const telemetry = createShotTelemetry();

  if (!launchCueBall(balls, shot)) {
    telemetry.settled = true;
    return { balls, telemetry };
  }

  while (telemetry.ticks < MAX_SHOT_TICKS) {
    const res = stepPoolPhysics(balls, FIXED_DT, PHYSICS_SUBSTEPS, telemetry, shot.spin);
    if (res.settled) break;
  }

  return { balls, telemetry };
}

export interface PoolAimGuide {
  cueStartX: number;
  cueStartY: number;
  impactX: number;
  impactY: number;
  hitBallId: number | null;
  targetDirX: number;
  targetDirY: number;
  cueDeflectX: number;
  cueDeflectY: number;
}

/**
 * Analytic ray-cast predicting the first object ball or cushion contact along `angle`.
 */
export function computeAimGuide(
  balls: ReadonlyArray<PoolBall>,
  angle: number,
): PoolAimGuide | null {
  const cue = getBallById(balls, CUE_BALL_ID);
  if (!cue || cue.pocketed) return null;

  const dx = Math.cos(angle);
  const dy = Math.sin(angle);

  let bestT = Infinity;
  let hitBall: PoolBall | null = null;

  // Check collisions against every active object ball (center-to-center distance = BALL_DIAMETER)
  const hitRadiusSq = BALL_DIAMETER * BALL_DIAMETER;
  for (const b of balls) {
    if (b.pocketed || b.id === CUE_BALL_ID) continue;
    const fx = b.x - cue.x;
    const fy = b.y - cue.y;
    const proj = fx * dx + fy * dy;
    if (proj <= 0) continue;
    const perpSq = fx * fx + fy * fy - proj * proj;
    if (perpSq >= hitRadiusSq) continue;
    const thc = Math.sqrt(hitRadiusSq - perpSq);
    const t = proj - thc;
    if (t >= 0 && t < bestT) {
      bestT = t;
      hitBall = b;
    }
  }

  // Fallback ray-box hit against cushions if no ball is in the way
  let wallT = Infinity;
  if (dx > 1e-6) wallT = Math.min(wallT, (PLAY_MAX_X - BALL_RADIUS - cue.x) / dx);
  if (dx < -1e-6) wallT = Math.min(wallT, (PLAY_MIN_X + BALL_RADIUS - cue.x) / dx);
  if (dy > 1e-6) wallT = Math.min(wallT, (PLAY_MAX_Y - BALL_RADIUS - cue.y) / dy);
  if (dy < -1e-6) wallT = Math.min(wallT, (PLAY_MIN_Y + BALL_RADIUS - cue.y) / dy);
  wallT = Math.max(0, wallT);

  if (!hitBall || wallT < bestT) {
    const t = Number.isFinite(wallT) ? wallT : 300;
    return {
      cueStartX: cue.x,
      cueStartY: cue.y,
      impactX: cue.x + dx * t,
      impactY: cue.y + dy * t,
      hitBallId: null,
      targetDirX: 0,
      targetDirY: 0,
      cueDeflectX: 0,
      cueDeflectY: 0,
    };
  }

  const impactX = cue.x + dx * bestT;
  const impactY = cue.y + dy * bestT;
  const nx = hitBall.x - impactX;
  const ny = hitBall.y - impactY;
  const nLen = Math.hypot(nx, ny) || 1;
  const targetDirX = nx / nLen;
  const targetDirY = ny / nLen;

  // Tangent deflection vector for cue ball (projected perpendicular to contact normal)
  const dot = dx * targetDirX + dy * targetDirY;
  const defX = dx - dot * targetDirX;
  const defY = dy - dot * targetDirY;
  const defLen = Math.hypot(defX, defY);

  return {
    cueStartX: cue.x,
    cueStartY: cue.y,
    impactX,
    impactY,
    hitBallId: hitBall.id,
    targetDirX,
    targetDirY,
    cueDeflectX: defLen > 0.08 ? defX / defLen : 0,
    cueDeflectY: defLen > 0.08 ? defY / defLen : 0,
  };
}
