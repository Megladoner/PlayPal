import {
  clampPuckDragPosition,
  computeBandLaunchVelocity,
} from './slingPuckPhysics';
import {
  DIVIDER_Y,
  GATE_HALF_WIDTH,
  MAX_BAND_STRETCH,
  MIN_BAND_STRETCH,
  P2_BAND_Y,
  PLAY_CENTER_X,
  PUCK_RADIUS,
  type SlingPuck,
  type SlingPuckAiDifficulty,
  type SlingPuckSide,
} from './slingPuckTypes';

export const AI_POINTER_ID = -1001;
export const AI_SIDE: SlingPuckSide = 'p2';

export interface SlingPuckAiTuning {
  reactionMinMs: number;
  reactionMaxMs: number;
  pullMinMs: number;
  pullMaxMs: number;
  armPassMinMs: number;
  armPassMaxMs: number;
  /** Lateral scatter (px) around ideal center-gate release X */
  aimScatterX: number;
  /** Fractional pullback stretch behind band [0..1] */
  powerMin: number;
  powerMax: number;
  /** Probability of choosing the smart highest-priority puck vs a random valid one */
  smartSelectChance: number;
  /** Maximum slight intentional offset when nudging around a blocker inside the safe gate margin */
  dodgeAllowancePx: number;
  /** Short hold at peak stretch so the human can read the stretched band & arrow */
  aimHoldMs: number;
}

export const SLINGPUCK_AI_TUNING: Readonly<Record<SlingPuckAiDifficulty, SlingPuckAiTuning>> = {
  rookie: {
    reactionMinMs: 520,
    reactionMaxMs: 920,
    pullMinMs: 460,
    pullMaxMs: 680,
    armPassMinMs: 260,
    armPassMaxMs: 380,
    aimScatterX: 56,
    powerMin: 0.34,
    powerMax: 0.68,
    smartSelectChance: 0.2,
    dodgeAllowancePx: 0,
    aimHoldMs: 140,
  },
  casual: {
    reactionMinMs: 300,
    reactionMaxMs: 540,
    pullMinMs: 320,
    pullMaxMs: 480,
    armPassMinMs: 190,
    armPassMaxMs: 280,
    aimScatterX: 24,
    powerMin: 0.5,
    powerMax: 0.84,
    smartSelectChance: 0.6,
    dodgeAllowancePx: 6,
    aimHoldMs: 110,
  },
  club: {
    reactionMinMs: 175,
    reactionMaxMs: 310,
    pullMinMs: 235,
    pullMaxMs: 340,
    armPassMinMs: 150,
    armPassMaxMs: 215,
    aimScatterX: 9,
    powerMin: 0.68,
    powerMax: 0.96,
    smartSelectChance: 0.9,
    dodgeAllowancePx: 11,
    aimHoldMs: 75,
  },
  master: {
    reactionMinMs: 100,
    reactionMaxMs: 180,
    pullMinMs: 185,
    pullMaxMs: 250,
    armPassMinMs: 115,
    armPassMaxMs: 165,
    aimScatterX: 3.5,
    powerMin: 0.84,
    powerMax: 1.0,
    smartSelectChance: 1.0,
    dodgeAllowancePx: 13,
    aimHoldMs: 55,
  },
};

export interface SlingPuckAiShotPlan {
  puckId: number;
  targetX: number;
  targetY: number;
  armX: number;
  armY: number;
  needsArmPass: boolean;
  stretch: number;
  power: number;
  vx: number;
  vy: number;
  gateCrossX: number;
  reactionDelayMs: number;
  armPassDurationMs: number;
  pullDurationMs: number;
  aimHoldMs: number;
}

export interface SlingPuckAiDragCallbacks {
  startDrag: (pointerId: number, puckId: number) => boolean;
  moveDrag: (pointerId: number, x: number, y: number, velX?: number, velY?: number) => boolean;
  endDrag: (pointerId: number, cancelled?: boolean) => boolean;
}

type AiRng = () => number;

function randRange(min: number, max: number, rng: AiRng): number {
  const t = Math.max(0, Math.min(1, rng()));
  return min + (max - min) * t;
}

/** Triangular-ish centered noise in [-1, 1] so misses cluster realistically near the gate */
function randCentered(rng: AiRng): number {
  return (rng() + rng() - 1);
}

/**
 * Computes the X coordinate where a puck launched from `(x, y)` on `side`
 * crosses the center divider midline (`DIVIDER_Y`).
 */
export function computeGateCrossingX(side: SlingPuckSide, x: number, y: number): number {
  const launch = computeBandLaunchVelocity(side, x, y);
  if (!launch.canLaunch || Math.abs(launch.dirY) < 1e-6) {
    return x;
  }
  const dy = DIVIDER_Y - y;
  return x + launch.dirX * (dy / launch.dirY);
}

/**
 * Scores how clear the straight lane from `(fromX, fromY)` toward `(gateX, DIVIDER_Y)`
 * is relative to other pucks resting on the AI's half. Lower penalty = cleaner shot.
 */
function laneBlockPenalty(
  pucks: ReadonlyArray<SlingPuck>,
  ignorePuckId: number,
  fromX: number,
  fromY: number,
  gateX: number,
): number {
  const segX = gateX - fromX;
  const segY = DIVIDER_Y - fromY;
  const segLenSq = segX * segX + segY * segY;
  if (segLenSq < 1e-4) return 0;

  let penalty = 0;
  for (let i = 0; i < pucks.length; i += 1) {
    const other = pucks[i];
    if (other.id === ignorePuckId || other.side !== AI_SIDE) continue;
    if (other.y < fromY - 4 || other.y > DIVIDER_Y) continue;

    const t = Math.max(
      0,
      Math.min(1, ((other.x - fromX) * segX + (other.y - fromY) * segY) / segLenSq),
    );
    const closestX = fromX + segX * t;
    const closestY = fromY + segY * t;
    const dist = Math.hypot(other.x - closestX, other.y - closestY);
    const clearance = PUCK_RADIUS * 2.05;
    if (dist < clearance) {
      penalty += (clearance - dist) * 2.5;
    }
  }
  return penalty;
}

/**
 * Returns true when a `p2` puck is already flying cleanly downward into the center gate.
 * Prevents Club/Master AI from snatching its own shots out of mid-air right before they score.
 */
export function isHeadingCleanlyThroughGate(puck: SlingPuck): boolean {
  if (puck.side !== AI_SIDE || puck.vy < 180) return false;
  const distToGate = DIVIDER_Y - puck.y;
  if (distToGate <= 0) return true;
  const projectedX = puck.x + (puck.vx / puck.vy) * distToGate;
  const gatePassMargin = GATE_HALF_WIDTH - PUCK_RADIUS + 4;
  return Math.abs(projectedX - PLAY_CENTER_X) <= gatePassMargin;
}

/**
 * Penalizes aiming directly into a stationary puck parked along the center line on the
 * opponent's side so Club/Master thread past blockers instead of Newton-cradling back.
 */
function opponentCenterBlockPenalty(
  pucks: ReadonlyArray<SlingPuck>,
  gateX: number,
  fromX: number,
  fromY: number,
): number {
  const dirX = gateX - fromX;
  const dirY = DIVIDER_Y - fromY;
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-4) return 0;
  const nx = dirX / len;
  const ny = dirY / len;

  let penalty = 0;
  for (let i = 0; i < pucks.length; i += 1) {
    const other = pucks[i];
    if (other.side === AI_SIDE) continue;
    const dx = other.x - gateX;
    const dy = other.y - DIVIDER_Y;
    if (dy <= 0 || dy > 290) continue;
    const along = dx * nx + dy * ny;
    if (along <= 0 || along > 290) continue;
    const perp = Math.abs(dx * -ny + dy * nx);
    const hitRadius = PUCK_RADIUS * 1.9;
    if (perp < hitRadius) {
      penalty += (hitRadius - perp) * 0.9;
    }
  }
  return penalty;
}

/**
 * Selects a valid puck currently on the AI's half (`p2`) that is not currently grabbed
 * and is not already flying cleanly through the center gate.
 * Returns `null` when the AI side is empty or all AI pucks are unavailable.
 */
export function selectAiPuck(
  pucks: ReadonlyArray<SlingPuck>,
  difficulty: SlingPuckAiDifficulty,
  blockedPuckIds?: ReadonlySet<number>,
  rng: AiRng = Math.random,
): SlingPuck | null {
  const candidates: SlingPuck[] = [];
  for (let i = 0; i < pucks.length; i += 1) {
    const p = pucks[i];
    if (p.side !== AI_SIDE) continue;
    if (blockedPuckIds?.has(p.id)) continue;
    if (isHeadingCleanlyThroughGate(p)) continue;
    candidates.push(p);
  }
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  const tuning = SLINGPUCK_AI_TUNING[difficulty];
  if (rng() > tuning.smartSelectChance) {
    const idx = Math.min(candidates.length - 1, Math.floor(Math.max(0, rng()) * candidates.length));
    return candidates[idx];
  }

  let best = candidates[0];
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < candidates.length; i += 1) {
    const p = candidates[i];
    const distToCenter = Math.abs(p.x - PLAY_CENTER_X);
    // Prefer pucks already in front of the band line (ready to arm immediately)
    const behindBandPenalty = p.y < P2_BAND_Y - 1 ? 65 : 0;
    const distToBand = Math.abs(p.y - (P2_BAND_Y + PUCK_RADIUS));
    const speedPenalty = Math.hypot(p.vx, p.vy) * 0.14;
    const blockPen = laneBlockPenalty(pucks, p.id, PLAY_CENTER_X, P2_BAND_Y - 60, PLAY_CENTER_X);
    // On lower tiers add mild jitter so selections feel natural and varied
    const tieNoise = difficulty === 'master' ? rng() * 4 : rng() * 24;

    const score =
      distToCenter * 0.72 +
      distToBand * 0.48 +
      behindBandPenalty +
      speedPenalty +
      blockPen * 0.45 +
      tieNoise;

    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  }

  return best;
}

/**
 * Computes a fair, physically valid shot plan for `puck` on the top half (`p2`).
 * All coordinates are clamped inside `p2` bounds and stretched behind `P2_BAND_Y`
 * using the exact same `computeBandLaunchVelocity` rules a human obeys.
 */
export function planAiShot(
  puck: SlingPuck,
  pucks: ReadonlyArray<SlingPuck>,
  difficulty: SlingPuckAiDifficulty,
  rng: AiRng = Math.random,
): SlingPuckAiShotPlan {
  const tuning = SLINGPUCK_AI_TUNING[difficulty];
  const powerTarget = randRange(tuning.powerMin, tuning.powerMax, rng);
  const rawStretch = Math.max(MIN_BAND_STRETCH + 14, powerTarget * MAX_BAND_STRETCH);
  const stretch = Math.min(MAX_BAND_STRETCH, rawStretch);
  const baseTargetY = P2_BAND_Y - stretch;

  // Center lane (`PLAY_CENTER_X`) sends the puck straight through the gate.
  // Club/Master inspect blockers on both sides and nudge slightly within safe gate clearance
  // to avoid dead-center rebounds back into p2.
  let idealX = PLAY_CENTER_X;
  if (tuning.dodgeAllowancePx > 0) {
    const offsets = [
      0,
      -tuning.dodgeAllowancePx * 0.6,
      tuning.dodgeAllowancePx * 0.6,
      -tuning.dodgeAllowancePx,
      tuning.dodgeAllowancePx,
    ];
    let bestPen = Number.POSITIVE_INFINITY;
    for (const off of offsets) {
      const testX = PLAY_CENTER_X + off;
      const crossX = computeGateCrossingX(AI_SIDE, testX, baseTargetY);
      const safeMargin = GATE_HALF_WIDTH - PUCK_RADIUS;
      if (Math.abs(crossX - PLAY_CENTER_X) > safeMargin + 2) continue;
      const ownPen = laneBlockPenalty(pucks, puck.id, testX, baseTargetY, crossX);
      const oppPen = opponentCenterBlockPenalty(pucks, crossX, testX, baseTargetY);
      const pen = ownPen + oppPen + Math.abs(off) * 0.45;
      if (pen < bestPen) {
        bestPen = pen;
        idealX = testX;
      }
    }
  }

  const scatterX = randCentered(rng) * tuning.aimScatterX;
  const clampedTarget = clampPuckDragPosition(AI_SIDE, idealX + scatterX, baseTargetY);

  // If the puck starts behind the band, slide it forward past P2_BAND_Y first to arm the band!
  const needsArmPass = puck.y < P2_BAND_Y - 1;
  const armClamped = clampPuckDragPosition(
    AI_SIDE,
    Math.max(PLAY_CENTER_X - 88, Math.min(PLAY_CENTER_X + 88, puck.x * 0.5 + PLAY_CENTER_X * 0.5)),
    P2_BAND_Y + Math.max(12, PUCK_RADIUS * 0.6),
  );

  const launch = computeBandLaunchVelocity(AI_SIDE, clampedTarget.x, clampedTarget.y);
  const gateCrossX = computeGateCrossingX(AI_SIDE, clampedTarget.x, clampedTarget.y);

  return {
    puckId: puck.id,
    targetX: clampedTarget.x,
    targetY: clampedTarget.y,
    armX: armClamped.x,
    armY: armClamped.y,
    needsArmPass,
    stretch: launch.stretch,
    power: launch.power,
    vx: launch.vx,
    vy: launch.vy,
    gateCrossX,
    reactionDelayMs: Math.round(randRange(tuning.reactionMinMs, tuning.reactionMaxMs, rng)),
    armPassDurationMs: Math.round(randRange(tuning.armPassMinMs, tuning.armPassMaxMs, rng)),
    pullDurationMs: Math.round(randRange(tuning.pullMinMs, tuning.pullMaxMs, rng)),
    aimHoldMs: tuning.aimHoldMs,
  };
}

type ControllerPhase = 'waiting' | 'arming' | 'pulling' | 'holding';

function easeInOutQuad(t: number): number {
  const k = Math.max(0, Math.min(1, t));
  return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
}

/**
 * Self-contained real-time AI driver ticked directly by the parent 60fps physics loop.
 * Uses zero background timers or extra RAF loops so pausing, restarting, exiting,
 * gameover, or unmounting cleanly cancels everything in one call.
 */
export class SlingPuckAiController {
  private difficulty: SlingPuckAiDifficulty;
  private rng: AiRng;
  private phase: ControllerPhase = 'waiting';
  private timerMs = 0;
  private plan: SlingPuckAiShotPlan | null = null;
  private dragActive = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private lastX = 0;
  private lastY = 0;
  private lastShotPuckId: number | null = null;
  private lastShotCooldownMs = 0;
  private skipIdsBuffer = new Set<number>();

  constructor(difficulty: SlingPuckAiDifficulty = 'casual', rng: AiRng = Math.random) {
    this.difficulty = difficulty;
    this.rng = rng;
    this.resetWait(220);
  }

  public setDifficulty(difficulty: SlingPuckAiDifficulty): void {
    this.difficulty = difficulty;
  }

  public isDragging(): boolean {
    return this.dragActive;
  }

  public cancel(callbacks?: SlingPuckAiDragCallbacks | null): void {
    if (this.dragActive && callbacks) {
      callbacks.endDrag(AI_POINTER_ID, true);
    }
    this.dragActive = false;
    this.plan = null;
    this.lastShotPuckId = null;
    this.lastShotCooldownMs = 0;
    this.resetWait(120);
  }

  private resetWait(overrideMs?: number): void {
    const tuning = SLINGPUCK_AI_TUNING[this.difficulty];
    this.phase = 'waiting';
    this.timerMs =
      overrideMs !== undefined
        ? overrideMs
        : randRange(tuning.reactionMinMs, tuning.reactionMaxMs, this.rng);
    this.plan = null;
  }

  private abortCurrentShot(callbacks: SlingPuckAiDragCallbacks, retryWaitMs = 90): void {
    if (this.dragActive) {
      callbacks.endDrag(AI_POINTER_ID, true);
      this.dragActive = false;
    }
    this.resetWait(retryWaitMs);
  }

  public step(
    dtMs: number,
    pucks: ReadonlyArray<SlingPuck>,
    draggedPuckIds: ReadonlySet<number>,
    callbacks: SlingPuckAiDragCallbacks | null,
  ): void {
    if (!callbacks || dtMs <= 0) return;

    // Tick down brief per-puck post-release cooldown so AI never snatches its own shot mid-flight
    if (this.lastShotCooldownMs > 0) {
      this.lastShotCooldownMs = Math.max(0, this.lastShotCooldownMs - dtMs);
      if (this.lastShotCooldownMs === 0) {
        this.lastShotPuckId = null;
      } else if (this.lastShotPuckId !== null) {
        const shotPuck = pucks.find((p) => p.id === this.lastShotPuckId);
        // Clear cooldown early if the puck crossed sides, rebounded upward, or nearly stopped
        if (
          !shotPuck ||
          shotPuck.side !== AI_SIDE ||
          shotPuck.vy < -60 ||
          Math.hypot(shotPuck.vx, shotPuck.vy) < 120
        ) {
          this.lastShotPuckId = null;
          this.lastShotCooldownMs = 0;
        }
      }
    }

    if (this.phase === 'waiting') {
      this.timerMs -= dtMs;
      if (this.timerMs > 0) return;

      // Reuse Set to avoid per-frame allocations
      this.skipIdsBuffer.clear();
      draggedPuckIds.forEach((id) => this.skipIdsBuffer.add(id));
      if (this.lastShotPuckId !== null && this.lastShotCooldownMs > 0) {
        this.skipIdsBuffer.add(this.lastShotPuckId);
      }

      const puck = selectAiPuck(pucks, this.difficulty, this.skipIdsBuffer, this.rng);
      if (!puck) {
        this.timerMs = 60;
        return;
      }

      const plan = planAiShot(puck, pucks, this.difficulty, this.rng);
      const grabbed = callbacks.startDrag(AI_POINTER_ID, puck.id);
      if (!grabbed) {
        this.timerMs = 70;
        return;
      }

      this.dragActive = true;
      this.plan = plan;
      this.dragStartX = puck.x;
      this.dragStartY = puck.y;
      this.lastX = puck.x;
      this.lastY = puck.y;

      if (plan.needsArmPass) {
        this.phase = 'arming';
        this.timerMs = 0;
      } else {
        this.phase = 'pulling';
        this.timerMs = 0;
      }
      return;
    }

    const plan = this.plan;
    if (!plan || !this.dragActive) {
      this.abortCurrentShot(callbacks, 80);
      return;
    }

    const puck = pucks.find((p) => p.id === plan.puckId);
    // Cleanly abort if grabbed puck disappears, crosses sides, or is no longer held by the AI
    if (!puck || puck.side !== AI_SIDE || !draggedPuckIds.has(puck.id)) {
      this.abortCurrentShot(callbacks, 80);
      return;
    }

    // Abort cleanly if a violent pileup knocked the held puck far away from its intended drag path
    const drift = Math.hypot(puck.x - this.lastX, puck.y - this.lastY);
    if (drift > 68) {
      this.abortCurrentShot(callbacks, 100);
      return;
    }

    const dtSec = Math.max(0.008, dtMs / 1000);

    if (this.phase === 'arming') {
      this.timerMs += dtMs;
      const t = plan.armPassDurationMs > 0 ? this.timerMs / plan.armPassDurationMs : 1;
      const eased = easeInOutQuad(t);
      const nextX = this.dragStartX + (plan.armX - this.dragStartX) * eased;
      const nextY = this.dragStartY + (plan.armY - this.dragStartY) * eased;
      const vx = (nextX - this.lastX) / dtSec;
      const vy = (nextY - this.lastY) / dtSec;

      if (!callbacks.moveDrag(AI_POINTER_ID, nextX, nextY, vx, vy)) {
        this.abortCurrentShot(callbacks, 80);
        return;
      }
      this.lastX = puck.x;
      this.lastY = puck.y;

      if (t >= 1) {
        this.phase = 'pulling';
        this.timerMs = 0;
        this.dragStartX = puck.x;
        this.dragStartY = puck.y;
      }
      return;
    }

    if (this.phase === 'pulling') {
      this.timerMs += dtMs;
      const t = plan.pullDurationMs > 0 ? this.timerMs / plan.pullDurationMs : 1;
      const eased = easeInOutQuad(t);
      const nextX = this.dragStartX + (plan.targetX - this.dragStartX) * eased;
      const nextY = this.dragStartY + (plan.targetY - this.dragStartY) * eased;
      const vx = (nextX - this.lastX) / dtSec;
      const vy = (nextY - this.lastY) / dtSec;

      if (!callbacks.moveDrag(AI_POINTER_ID, nextX, nextY, vx, vy)) {
        this.abortCurrentShot(callbacks, 80);
        return;
      }
      this.lastX = puck.x;
      this.lastY = puck.y;

      if (t >= 1) {
        this.phase = 'holding';
        this.timerMs = 0;
      }
      return;
    }

    if (this.phase === 'holding') {
      this.timerMs += dtMs;
      if (this.timerMs >= plan.aimHoldMs) {
        // Release through the exact same band physics as a human player
        const launchedPuckId = plan.puckId;
        callbacks.endDrag(AI_POINTER_ID, false);
        this.dragActive = false;
        this.lastShotPuckId = launchedPuckId;
        this.lastShotCooldownMs =
          this.difficulty === 'master'
            ? 440
            : this.difficulty === 'club'
              ? 520
              : this.difficulty === 'casual'
                ? 580
                : 680;
        this.resetWait(plan.reactionDelayMs);
      }
    }
  }
}
