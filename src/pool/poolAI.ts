import {
  canPlaceCueBall,
  clonePoolBalls,
  findOpenSpot,
  getBallById,
  getDefaultCueBallPosition,
  simulateShot,
} from './poolPhysics';
import {
  evaluatePoolShot,
  getGroupBallIds,
  isPlayerOnEightBall,
} from './poolRules';
import {
  BALL_DIAMETER,
  BALL_RADIUS,
  CUE_BALL_ID,
  EIGHT_BALL_ID,
  HEAD_STRING_X,
  MIN_SHOT_POWER,
  PLAY_CENTER_Y,
  PLAY_MAX_X,
  PLAY_MAX_Y,
  PLAY_MIN_X,
  PLAY_MIN_Y,
  POOL_POCKETS,
  type PoolAiDifficulty,
  type PoolBall,
  type PoolBallGroup,
  type PoolBallInHandMode,
  type PoolGameState,
} from './poolTypes';

export interface PoolAiOptions {
  difficulty: PoolAiDifficulty;
  rng?: () => number;
  seed?: number;
  timeBudgetMs?: number;
}

export interface PoolAiShotPlan {
  angle: number;
  power: number;
  cuePlacement: { x: number; y: number } | null;
  label: string;
  score: number;
  targetBallId: number | null;
  pocketId: number | null;
  expectedPots: number;
  expectedFoul: boolean;
}

interface AiProfile {
  maxCandidates: number;
  maxRollouts: number;
  timeBudgetMs: number;
  powerOffsets: ReadonlyArray<number>;
  angleJitterRad: number;
  powerJitter: number;
  pickFromTopK: number;
  sampleBallInHandCount: number;
  safetyBonusWeight: number;
}

const AI_PROFILES: Record<PoolAiDifficulty, AiProfile> = {
  rookie: {
    maxCandidates: 10,
    maxRollouts: 7,
    timeBudgetMs: 25,
    powerOffsets: [0],
    angleJitterRad: 0.082,
    powerJitter: 0.14,
    pickFromTopK: 3,
    sampleBallInHandCount: 4,
    safetyBonusWeight: 0.25,
  },
  casual: {
    maxCandidates: 16,
    maxRollouts: 12,
    timeBudgetMs: 45,
    powerOffsets: [-0.08, 0.06],
    angleJitterRad: 0.025,
    powerJitter: 0.07,
    pickFromTopK: 2,
    sampleBallInHandCount: 8,
    safetyBonusWeight: 0.6,
  },
  club: {
    maxCandidates: 24,
    maxRollouts: 22,
    timeBudgetMs: 85,
    powerOffsets: [-0.1, 0, 0.12],
    angleJitterRad: 0.008,
    powerJitter: 0.032,
    pickFromTopK: 1,
    sampleBallInHandCount: 14,
    safetyBonusWeight: 1.0,
  },
  master: {
    maxCandidates: 32,
    maxRollouts: 34,
    timeBudgetMs: 135,
    powerOffsets: [-0.12, 0, 0.14],
    angleJitterRad: 0.0014,
    powerJitter: 0.012,
    pickFromTopK: 1,
    sampleBallInHandCount: 20,
    safetyBonusWeight: 1.35,
  },
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resolveRng(options: { rng?: () => number; seed?: number }): () => number {
  if (options.rng) return options.rng;
  if (typeof options.seed === 'number' && Number.isFinite(options.seed)) {
    return mulberry32(options.seed);
  }
  return Math.random;
}

function clampPower(power: number): number {
  if (!Number.isFinite(power)) return 0.5;
  return Math.max(MIN_SHOT_POWER + 0.08, Math.min(1, power));
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function signedRand(rng: () => number): number {
  // Triangular-ish distribution centered near 0 for natural humanlike miss scatter
  return (rng() + rng()) - 1;
}

function getLegalTargetBalls(
  balls: ReadonlyArray<PoolBall>,
  group: PoolBallGroup | null,
  isBreakShot: boolean,
): PoolBall[] {
  if (isBreakShot) {
    const apex = getBallById(balls, 1);
    if (apex && !apex.pocketed) return [apex];
    return balls.filter((b) => !b.pocketed && b.id !== CUE_BALL_ID && b.id !== EIGHT_BALL_ID);
  }

  if (!group) {
    return balls.filter((b) => !b.pocketed && b.id !== CUE_BALL_ID && b.id !== EIGHT_BALL_ID);
  }

  if (isPlayerOnEightBall(balls, group)) {
    const eight = getBallById(balls, EIGHT_BALL_ID);
    return eight && !eight.pocketed ? [eight] : [];
  }

  const allowedIds = new Set(getGroupBallIds(group));
  return balls.filter((b) => !b.pocketed && allowedIds.has(b.id));
}

function distancePointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-8) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / lenSq));
  return Math.hypot(px - (x1 + vx * t), py - (y1 + vy * t));
}

function isSegmentClearOfBalls(
  balls: ReadonlyArray<PoolBall>,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ignoreIds: ReadonlyArray<number>,
  clearanceRadius: number,
): boolean {
  for (const b of balls) {
    if (b.pocketed || ignoreIds.includes(b.id)) continue;
    const dist = distancePointToSegment(b.x, b.y, x1, y1, x2, y2);
    if (dist < clearanceRadius) {
      return false;
    }
  }
  return true;
}

function isInsidePlayfield(x: number, y: number, pad = BALL_RADIUS + 1): boolean {
  return (
    x >= PLAY_MIN_X + pad &&
    x <= PLAY_MAX_X - pad &&
    y >= PLAY_MIN_Y + pad &&
    y <= PLAY_MAX_Y - pad
  );
}

interface Candidate {
  angle: number;
  power: number;
  cuePlacement: { x: number; y: number } | null;
  targetBallId: number | null;
  pocketId: number | null;
  heuristic: number;
  label: string;
}

function estimateCutPower(cueToGhostDist: number, ballToPocketDist: number, dotAlign: number): number {
  const totalDist = cueToGhostDist + ballToPocketDist;
  const base = 0.22 + totalDist / 1180;
  const cutBoost = (1 - Math.max(0.2, dotAlign)) * 0.18;
  return clampPower(Math.min(0.92, base + cutBoost));
}

/**
 * Generates and picks a legal, non-overlapping cue-ball spot for AI ball-in-hand turns.
 */
export function chooseBallInHandPlacement(
  state: PoolGameState,
  options: { rng?: () => number; difficulty?: PoolAiDifficulty; mode?: PoolBallInHandMode } = {},
): { x: number; y: number } {
  const mode = options.mode ?? state.ballInHand;
  const placementMode: Exclude<PoolBallInHandMode, 'none'> =
    mode === 'behind-head-string' ? 'behind-head-string' : 'anywhere';
  const balls = state.balls;
  const difficulty = options.difficulty ?? state.config.aiDifficulty ?? 'club';
  const profile = AI_PROFILES[difficulty];
  const shooter = state.currentTurn;
  const group = state.players[shooter].group;
  const legalTargets = getLegalTargetBalls(balls, group, state.isBreakShot);

  const fallbackPref = getDefaultCueBallPosition();
  const fallbackSpot = findOpenSpot(balls, fallbackPref.x, fallbackPref.y, CUE_BALL_ID, placementMode);

  // On break shot, favor clean center-kitchen or slight side-break spot
  if (state.isBreakShot) {
    const rng = resolveRng(options);
    const offsetY = difficulty === 'rookie' ? (rng() - 0.5) * 44 : (rng() - 0.5) * 14;
    const candidate = { x: HEAD_STRING_X - 54, y: PLAY_CENTER_Y + offsetY };
    if (canPlaceCueBall(balls, candidate.x, candidate.y, 'behind-head-string')) {
      return candidate;
    }
    return fallbackSpot;
  }

  let bestPos: { x: number; y: number } | null = null;
  let bestScore = -Infinity;
  let checked = 0;

  const distances = [BALL_DIAMETER * 2.5, BALL_DIAMETER * 4.2, BALL_DIAMETER * 6.0];

  for (const target of legalTargets) {
    for (const pocket of POOL_POCKETS) {
      const pdx = pocket.x - target.x;
      const pdy = pocket.y - target.y;
      const pDist = Math.hypot(pdx, pdy);
      if (pDist < BALL_RADIUS * 2) continue;

      const ux = pdx / pDist;
      const uy = pdy / pDist;

      // Require clear path from target ball to pocket
      if (!isSegmentClearOfBalls(balls, target.x, target.y, pocket.x, pocket.y, [CUE_BALL_ID, target.id], BALL_DIAMETER * 0.92)) {
        continue;
      }

      const ghostX = target.x - ux * BALL_DIAMETER;
      const ghostY = target.y - uy * BALL_DIAMETER;

      for (const distBehind of distances) {
        const cx = ghostX - ux * distBehind;
        const cy = ghostY - uy * distBehind;
        if (!canPlaceCueBall(balls, cx, cy, placementMode)) continue;
        if (!isSegmentClearOfBalls(balls, cx, cy, ghostX, ghostY, [CUE_BALL_ID, target.id], BALL_DIAMETER * 0.94)) {
          continue;
        }

        // Favor short straight-in shots near open pockets
        const score = 1000 - pDist * 1.15 - distBehind * 0.55;
        if (score > bestScore) {
          bestScore = score;
          bestPos = { x: cx, y: cy };
        }
        checked += 1;
        if (checked >= profile.sampleBallInHandCount * 3) {
          break;
        }
      }
      if (checked >= profile.sampleBallInHandCount * 3) break;
    }
    if (checked >= profile.sampleBallInHandCount * 3) break;
  }

  return bestPos ?? fallbackSpot;
}

function generateCutShotCandidates(
  balls: ReadonlyArray<PoolBall>,
  cueX: number,
  cueY: number,
  legalTargets: ReadonlyArray<PoolBall>,
  cuePlacement: { x: number; y: number } | null,
  profile: AiProfile,
): Candidate[] {
  const candidates: Candidate[] = [];

  for (const target of legalTargets) {
    for (const pocket of POOL_POCKETS) {
      const pdx = pocket.x - target.x;
      const pdy = pocket.y - target.y;
      const pDist = Math.hypot(pdx, pdy);
      if (pDist < BALL_RADIUS * 1.5) continue;

      const tux = pdx / pDist;
      const tuy = pdy / pDist;

      // Ghost ball center for dead-center pocket aim
      const ghostX = target.x - tux * BALL_DIAMETER;
      const ghostY = target.y - tuy * BALL_DIAMETER;
      if (!isInsidePlayfield(ghostX, ghostY, BALL_RADIUS * 0.6)) continue;

      const cdx = ghostX - cueX;
      const cdy = ghostY - cueY;
      const cDist = Math.hypot(cdx, cdy);
      if (cDist < BALL_RADIUS * 1.1) continue;

      const cux = cdx / cDist;
      const cuy = cdy / cDist;

      // Dot product between cue direction and object-ball-to-pocket direction
      const align = cux * tux + cuy * tuy;
      if (align < 0.16) continue; // Reject impossible back-cuts (> ~80 deg)

      // Check both segments for blocking balls
      const pathToGhostClear = isSegmentClearOfBalls(
        balls,
        cueX,
        cueY,
        ghostX,
        ghostY,
        [CUE_BALL_ID, target.id],
        BALL_DIAMETER * 0.94,
      );
      if (!pathToGhostClear) continue;

      const pathToPocketClear = isSegmentClearOfBalls(
        balls,
        target.x,
        target.y,
        pocket.x,
        pocket.y,
        [CUE_BALL_ID, target.id],
        BALL_DIAMETER * 0.9,
      );
      if (!pathToPocketClear) continue;

      const idealPower = estimateCutPower(cDist, pDist, align);
      const angle = Math.atan2(cdy, cdx);

      // Prefer aligned, closer shots
      const heuristic =
        align * 500 -
        pDist * 0.65 -
        cDist * 0.25 +
        (pocket.kind === 'corner' ? 18 : 0);

      for (const offset of profile.powerOffsets) {
        candidates.push({
          angle,
          power: clampPower(idealPower + offset),
          cuePlacement,
          targetBallId: target.id,
          pocketId: pocket.id,
          heuristic: heuristic - Math.abs(offset) * 35,
          label: `Cut ${target.id} → pocket ${pocket.id + 1}`,
        });
      }
    }
  }

  candidates.sort((a, b) => b.heuristic - a.heuristic);
  return candidates.slice(0, profile.maxCandidates);
}

function generateSafetyCandidates(
  balls: ReadonlyArray<PoolBall>,
  cueX: number,
  cueY: number,
  legalTargets: ReadonlyArray<PoolBall>,
  cuePlacement: { x: number; y: number } | null,
): Candidate[] {
  const safeties: Candidate[] = [];
  for (const target of legalTargets) {
    const dx = target.x - cueX;
    const dy = target.y - cueY;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) continue;
    const angle = Math.atan2(dy, dx);
    const clear = isSegmentClearOfBalls(
      balls,
      cueX,
      cueY,
      target.x,
      target.y,
      [CUE_BALL_ID, target.id],
      BALL_DIAMETER * 0.9,
    );
    const baseScore = (clear ? 120 : -40) - dist * 0.08;
    safeties.push({
      angle,
      power: 0.42,
      cuePlacement,
      targetBallId: target.id,
      pocketId: null,
      heuristic: baseScore,
      label: `Legal tap on ${target.id}`,
    });
    safeties.push({
      angle,
      power: 0.62,
      cuePlacement,
      targetBallId: target.id,
      pocketId: null,
      heuristic: baseScore - 15,
      label: `Firm hit on ${target.id}`,
    });
  }
  safeties.sort((a, b) => b.heuristic - a.heuristic);
  return safeties.slice(0, 8);
}

function scoreSimulatedCandidate(
  state: PoolGameState,
  preShotBalls: ReadonlyArray<PoolBall>,
  candidate: Candidate,
  profile: AiProfile,
): { score: number; expectedPots: number; expectedFoul: boolean } {
  const { balls: afterBalls, telemetry } = simulateShot(preShotBalls, {
    angle: candidate.angle,
    power: candidate.power,
  });

  const { nextState, summary } = evaluatePoolShot(state, preShotBalls, afterBalls, telemetry);
  const shooter = state.currentTurn;
  const shooterGroup = state.players[shooter].group;

  // Immediate game over outcome dominates everything else
  if (nextState.turnPhase === 'gameover' && nextState.result) {
    if (nextState.result.winner === shooter) {
      return { score: 5000 - candidate.power * 20, expectedPots: summary.pocketedObjectIds.length, expectedFoul: false };
    }
    return { score: -10000, expectedPots: summary.pocketedObjectIds.length, expectedFoul: true };
  }

  let score = 0;
  let ownPots = 0;
  let oppPots = 0;

  for (const id of summary.pocketedObjectIds) {
    if (id === EIGHT_BALL_ID) continue;
    const isSolid = id >= 1 && id <= 7;
    const assigned = shooterGroup ?? summary.assignedGroup;
    if (!assigned) {
      ownPots += 1;
    } else if ((assigned === 'solids' && isSolid) || (assigned === 'stripes' && !isSolid)) {
      ownPots += 1;
    } else {
      oppPots += 1;
    }
  }

  if (summary.foul) {
    if (summary.cueScratch) {
      score -= 1800;
    } else if (summary.foulCode === 'wrong_ball_first' || summary.foulCode === 'no_hit') {
      score -= 1250;
    } else {
      score -= 950;
    }
  }

  if (ownPots > 0 && !summary.foul) {
    score += 650 + (ownPots - 1) * 190;
    if (summary.keepsTurn) score += 120;
  }

  if (oppPots > 0) {
    score -= oppPots * 130;
  }

  // Reward reaching the 8-ball cleanly
  const nextGroup = nextState.players[shooter].group;
  if (!summary.foul && nextGroup && isPlayerOnEightBall(nextState.balls, nextGroup)) {
    score += 240;
  }

  // Mild positional/safety preference: avoid parking the cue ball near a corner pocket mouth
  if (!summary.foul) {
    score += 40;
    const cueAfter = getBallById(afterBalls, CUE_BALL_ID);
    if (cueAfter && !cueAfter.pocketed) {
      let nearestPocketDist = Infinity;
      for (const p of POOL_POCKETS) {
        nearestPocketDist = Math.min(nearestPocketDist, Math.hypot(cueAfter.x - p.x, cueAfter.y - p.y));
      }
      if (nearestPocketDist < 48) {
        score -= (48 - nearestPocketDist) * 2.2 * profile.safetyBonusWeight;
      }
    }
  }

  // Slight bias toward cleaner, calmer stroke power when outcomes tie
  score -= candidate.power * 18;

  return {
    score,
    expectedPots: ownPots,
    expectedFoul: summary.foul,
  };
}

/**
 * Plans an 8-ball AI shot using ghost-ball cut generation, smart ball-in-hand placement,
 * bounded real-physics validation, and tier-scaled aim/power variance.
 */
export function planPoolAiShot(
  state: PoolGameState,
  options: PoolAiOptions,
): PoolAiShotPlan {
  const startTime = nowMs();
  const profile = AI_PROFILES[options.difficulty];
  const budgetMs = options.timeBudgetMs ?? profile.timeBudgetMs;
  const rng = resolveRng(options);

  const shooter = state.currentTurn;
  const shooterGroup = state.players[shooter].group;
  const cuePlacement =
    state.ballInHand !== 'none'
      ? chooseBallInHandPlacement(state, { rng, difficulty: options.difficulty, mode: state.ballInHand })
      : null;

  const workingBalls = clonePoolBalls(state.balls);
  const cue = getBallById(workingBalls, CUE_BALL_ID);
  if (cue) {
    if (cuePlacement) {
      cue.x = cuePlacement.x;
      cue.y = cuePlacement.y;
      cue.pocketed = false;
    } else if (cue.pocketed) {
      const safe = findOpenSpot(workingBalls, getDefaultCueBallPosition().x, PLAY_CENTER_Y, CUE_BALL_ID, 'anywhere');
      cue.x = safe.x;
      cue.y = safe.y;
      cue.pocketed = false;
    }
  }

  const cueX = cue?.x ?? getDefaultCueBallPosition().x;
  const cueY = cue?.y ?? PLAY_CENTER_Y;
  const legalTargets = getLegalTargetBalls(workingBalls, shooterGroup, state.isBreakShot);

  // --- BREAK SHOT STRATEGY ---
  if (state.isBreakShot) {
    const apex = getBallById(workingBalls, 1) ?? legalTargets[0];
    const baseAngle = apex ? Math.atan2(apex.y - cueY, apex.x - cueX) : 0;
    const breakCandidates: Candidate[] = [
      { angle: baseAngle, power: 0.96, cuePlacement, targetBallId: apex?.id ?? null, pocketId: null, heuristic: 100, label: 'Center power break' },
      { angle: baseAngle + 0.014, power: 0.94, cuePlacement, targetBallId: apex?.id ?? null, pocketId: null, heuristic: 90, label: 'Slight-right break' },
      { angle: baseAngle - 0.014, power: 0.94, cuePlacement, targetBallId: apex?.id ?? null, pocketId: null, heuristic: 90, label: 'Slight-left break' },
    ];

    const breakEvalCount = options.difficulty === 'rookie' ? 1 : options.difficulty === 'casual' ? 2 : breakCandidates.length;
    let bestBreak = breakCandidates[0];
    let bestScore = -Infinity;
    let bestMeta = { expectedPots: 0, expectedFoul: false };

    for (let i = 0; i < breakEvalCount; i += 1) {
      const c = breakCandidates[i];
      const ev = scoreSimulatedCandidate(state, workingBalls, c, profile);
      if (ev.score > bestScore) {
        bestScore = ev.score;
        bestBreak = c;
        bestMeta = { expectedPots: ev.expectedPots, expectedFoul: ev.expectedFoul };
      }
      if (nowMs() - startTime >= budgetMs) break;
    }

    const jitterAngle = signedRand(rng) * (profile.angleJitterRad * 0.45);
    const jitterPower = signedRand(rng) * (profile.powerJitter * 0.5);
    return {
      angle: bestBreak.angle + jitterAngle,
      power: clampPower(bestBreak.power + jitterPower),
      cuePlacement,
      label: bestBreak.label,
      score: bestScore,
      targetBallId: bestBreak.targetBallId,
      pocketId: null,
      expectedPots: bestMeta.expectedPots,
      expectedFoul: bestMeta.expectedFoul,
    };
  }

  // --- STANDARD SHOT CANDIDATES (CUT SHOTS + SAFETY FALLBACKS) ---
  const cutCandidates = generateCutShotCandidates(workingBalls, cueX, cueY, legalTargets, cuePlacement, profile);
  const safetyCandidates = generateSafetyCandidates(workingBalls, cueX, cueY, legalTargets, cuePlacement);

  const combined: Candidate[] = [...cutCandidates];
  if (combined.length < 4) {
    combined.push(...safetyCandidates);
  } else {
    combined.push(...safetyCandidates.slice(0, 3));
  }

  // Absolute fallback if no legal target somehow exists
  if (combined.length === 0) {
    return {
      angle: 0,
      power: 0.45,
      cuePlacement,
      label: 'Fallback shot',
      score: -500,
      targetBallId: null,
      pocketId: null,
      expectedPots: 0,
      expectedFoul: true,
    };
  }

  interface ScoredCandidate {
    candidate: Candidate;
    score: number;
    expectedPots: number;
    expectedFoul: boolean;
  }

  const scored: ScoredCandidate[] = [];
  const rolloutLimit = Math.min(profile.maxRollouts, combined.length);

  for (let i = 0; i < rolloutLimit; i += 1) {
    const candidate = combined[i];
    const res = scoreSimulatedCandidate(state, workingBalls, candidate, profile);
    scored.push({
      candidate,
      score: res.score,
      expectedPots: res.expectedPots,
      expectedFoul: res.expectedFoul,
    });
    if (nowMs() - startTime >= budgetMs && scored.length >= 2) {
      break;
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Lower tiers occasionally pick among top non-catastrophic legal options
  const safePool = scored.filter((s) => s.score > -2000);
  const selectionPool = safePool.length > 0 ? safePool : scored;
  const maxIdx = Math.min(profile.pickFromTopK, selectionPool.length);
  const chosenIdx = maxIdx > 1 ? Math.floor(rng() * maxIdx) : 0;
  const chosen = selectionPool[chosenIdx];

  // Apply difficulty-scaled stroke variance (never on Master straight shots beyond tiny dust)
  const angle = chosen.candidate.angle + signedRand(rng) * profile.angleJitterRad;
  const power = clampPower(chosen.candidate.power + signedRand(rng) * profile.powerJitter);

  return {
    angle,
    power,
    cuePlacement,
    label: chosen.candidate.label,
    score: chosen.score,
    targetBallId: chosen.candidate.targetBallId,
    pocketId: chosen.candidate.pocketId,
    expectedPots: chosen.expectedPots,
    expectedFoul: chosen.expectedFoul,
  };
}
