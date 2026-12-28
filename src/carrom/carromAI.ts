import {
  canPlaceStriker,
  createStrikerPiece,
  findNearestValidStrikerX,
  getBaselineY,
  hasStackedTower,
  launchStriker,
  stepCarromPhysics,
} from './carromPhysics';
import { countCoinsOnBoard, getOppositeSide, resolveShotOutcome } from './carromRules';
import {
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BOARD_CENTER,
  COIN_RADIUS,
  FIXED_DT,
  MIN_SHOT_POWER,
  PHYSICS_SUBSTEPS,
  PLAY_MAX,
  PLAY_MIN,
  POCKETS,
  STRIKER_RADIUS,
  type CarromAiDifficulty,
  type CarromGameState,
  type CarromPiece,
  type PieceKind,
  type PlayerSide,
} from './carromTypes';

export interface CarromAiShot {
  strikerX: number;
  angleRad: number;
  power: number;
  label: string;
  score: number;
  expectedOwnPots: number;
  expectedQueenPot: boolean;
  expectedFoul: boolean;
}

export interface CarromAiPlanOptions {
  difficulty: CarromAiDifficulty;
  seed?: number;
  rng?: () => number;
  timeBudgetMs?: number;
  maxRollouts?: number;
}

interface CandidateShot {
  strikerX: number;
  angleRad: number;
  power: number;
  priority: number;
  label: string;
}

interface DifficultyProfile {
  maxCandidates: number;
  maxRollouts: number;
  timeBudgetMs: number;
  powerVariants: ReadonlyArray<number>;
  baselineCutOffsets: ReadonlyArray<number>;
  includeBanks: boolean;
  maxBankTargets: number;
  useDeepRollouts: boolean;
  angleNoiseRad: number;
  powerNoise: number;
  strikerNoise: number;
}

export const CARROM_AI_WEIGHTS = {
  ownCoinPocketed: 100,
  queenPocketedAndCovered: 280,
  queenPendingCoverBonus: 420,
  queenPocketedUncovered: 115,
  queenReturnedPenalty: -200,
  strikerFoulPenalty: -260,
  strikerFoulCoinLostExtra: -90,
  opponentCoinPenalty: -75,
  matchWinBonus: 600,
  matchLossPenalty: -600,
  firstContactOwnBonus: 16,
  clusterBreakBonus: 18,
  positionImprovementScale: 0.45,
  powerCostScale: -6,
} as const;

const DIFFICULTY_PROFILES: Record<CarromAiDifficulty, DifficultyProfile> = {
  rookie: {
    maxCandidates: 10,
    maxRollouts: 6,
    timeBudgetMs: 30,
    powerVariants: [0.68],
    baselineCutOffsets: [],
    includeBanks: false,
    maxBankTargets: 0,
    useDeepRollouts: false,
    angleNoiseRad: 0.14,
    powerNoise: 0.16,
    strikerNoise: 12,
  },
  casual: {
    maxCandidates: 24,
    maxRollouts: 18,
    timeBudgetMs: 65,
    powerVariants: [0.58, 0.78],
    baselineCutOffsets: [-44, 44],
    includeBanks: false,
    maxBankTargets: 0,
    useDeepRollouts: true,
    angleNoiseRad: 0.048,
    powerNoise: 0.08,
    strikerNoise: 5,
  },
  club: {
    maxCandidates: 64,
    maxRollouts: 56,
    timeBudgetMs: 125,
    powerVariants: [0.5, 0.72, 0.92],
    baselineCutOffsets: [-64, 0, 64],
    includeBanks: true,
    maxBankTargets: 4,
    useDeepRollouts: true,
    angleNoiseRad: 0.014,
    powerNoise: 0.032,
    strikerNoise: 1.5,
  },
  master: {
    maxCandidates: 160,
    maxRollouts: 140,
    timeBudgetMs: 200,
    powerVariants: [0.46, 0.68, 0.88, 0.99],
    baselineCutOffsets: [-96, -48, 0, 48, 96],
    includeBanks: true,
    maxBankTargets: 8,
    useDeepRollouts: true,
    angleNoiseRad: 0.004,
    powerNoise: 0.012,
    strikerNoise: 0.4,
  },
};

const MAX_ROLLOUT_FRAMES = 220;

/**
 * Deterministic Mulberry32 PRNG (pure TS, zero DOM dependencies).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function centeredNoise(rng: () => number): number {
  // Triangular noise in [-1, 1], concentrated gently around 0
  return rng() - rng();
}

function clonePiece(p: CarromPiece): CarromPiece {
  return {
    id: p.id,
    kind: p.kind,
    x: p.x,
    y: p.y,
    vx: p.vx,
    vy: p.vy,
    radius: p.radius,
    mass: p.mass,
    ...(p.stackIndex !== undefined ? { stackIndex: p.stackIndex } : {}),
    ...(p.z !== undefined ? { z: p.z } : {}),
    ...(p.vz !== undefined ? { vz: p.vz } : {}),
    ...(p.tilt !== undefined ? { tilt: p.tilt } : {}),
    ...(p.vtilt !== undefined ? { vtilt: p.vtilt } : {}),
  };
}

function cloneGameStateForRollout(state: CarromGameState): CarromGameState {
  return {
    config: state.config,
    pieces: state.pieces.filter((p) => p.kind !== 'striker').map(clonePiece),
    currentTurn: state.currentTurn,
    turnPhase: 'aiming',
    strikerX: state.strikerX,
    shotCount: state.shotCount + 1,
    pottedThisShot: [],
    pottedCounts: {
      white: state.pottedCounts.white,
      black: state.pottedCounts.black,
    },
    ...(state.playerPotted
      ? {
          playerPotted: {
            white: { ...state.playerPotted.white },
            black: { ...state.playerPotted.black },
          },
        }
      : {}),
    pendingPenalty: state.pendingPenalty ? { ...state.pendingPenalty } : null,
    pendingToss: null,
    ...(state.extraTurns ? { extraTurns: { ...state.extraTurns } } : {}),
    queenOwner: state.queenOwner,
    queenPendingFor: state.queenPendingFor,
    queenCoverProgress: state.queenCoverProgress ? { ...state.queenCoverProgress } : null,
    statusMessage: null,
    statusTone: 'neutral',
    result: null,
  };
}

function distPointToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / abLenSq, 0, 1);
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function isSegmentClear(
  pieces: ReadonlyArray<CarromPiece>,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  movingRadius: number,
  ignoreIds: ReadonlySet<string>,
): boolean {
  for (const p of pieces) {
    if (p.kind === 'striker' || ignoreIds.has(p.id)) continue;
    const minDist = p.radius + movingRadius - 0.5;
    if (distPointToSegmentSq(p.x, p.y, ax, ay, bx, by) < minDist * minDist) {
      return false;
    }
  }
  return true;
}

function nearestPocketDistance(x: number, y: number): number {
  let best = Infinity;
  for (const pocket of POCKETS) {
    const d = Math.hypot(pocket.x - x, pocket.y - y);
    if (d < best) best = d;
  }
  return best;
}

function averageOwnPocketDistance(pieces: ReadonlyArray<CarromPiece>, side: PlayerSide): number {
  let total = 0;
  let count = 0;
  for (const p of pieces) {
    if (p.kind !== side) continue;
    total += nearestPocketDistance(p.x, p.y);
    count += 1;
  }
  return count > 0 ? total / count : 0;
}

function totalClusterSpread(pieces: ReadonlyArray<CarromPiece>): number {
  let total = 0;
  let count = 0;
  for (const p of pieces) {
    if (p.kind === 'striker') continue;
    total += Math.hypot(p.x - BOARD_CENTER, p.y - BOARD_CENTER);
    count += 1;
  }
  return count > 0 ? total / count : 0;
}

function estimateShotPower(
  strikerDist: number,
  targetDist: number,
  cutCos: number,
  isBank = false,
): number {
  const totalDist = strikerDist + targetDist * (isBank ? 1.45 : 1.05);
  const cutFactor = 1 / Math.max(0.45, cutCos);
  const base = 0.28 + (totalDist / 760) * 0.42 * Math.min(1.45, cutFactor);
  return clamp(base, 0.34, 0.96);
}

/**
 * Computes the ideal unobstructed striker X for shooting a ghost-ball point along (ux, uy).
 * Returns null if the backward ray doesn't hit the legal baseline segment.
 */
function intersectRayWithBaseline(
  gx: number,
  gy: number,
  ux: number,
  uy: number,
  baselineY: number,
): number | null {
  if (Math.abs(uy) < 0.08) return null;
  // Backtrack from ghost ball along -u until y === baselineY
  const t = (gy - baselineY) / uy;
  if (t <= 4) return null;
  const x = gx - ux * t;
  if (x < BASELINE_MIN_X || x > BASELINE_MAX_X) return null;
  return x;
}

/**
 * Reflects a pocket point across one of the 4 cushion walls to build 1-bank mirror targets.
 */
function getMirroredPockets(pocket: { x: number; y: number }): ReadonlyArray<{ x: number; y: number; wall: string }> {
  const leftX = PLAY_MIN + COIN_RADIUS;
  const rightX = PLAY_MAX - COIN_RADIUS;
  const topY = PLAY_MIN + COIN_RADIUS;
  const bottomY = PLAY_MAX - COIN_RADIUS;
  return [
    { x: leftX * 2 - pocket.x, y: pocket.y, wall: 'left' },
    { x: rightX * 2 - pocket.x, y: pocket.y, wall: 'right' },
    { x: pocket.x, y: topY * 2 - pocket.y, wall: 'top' },
    { x: pocket.x, y: bottomY * 2 - pocket.y, wall: 'bottom' },
  ];
}

function generateCandidates(
  state: CarromGameState,
  side: PlayerSide,
  profile: DifficultyProfile,
): CandidateShot[] {
  const isTower = state.config.mode === 'tower';
  const baselineY = getBaselineY(side);
  const shootSignY = side === 'white' ? -1 : 1;
  const nonStrikerPieces = state.pieces.filter((p) => p.kind !== 'striker');
  const ownCoins = nonStrikerPieces.filter((p) => p.kind === side);
  const queen = nonStrikerPieces.find((p) => p.kind === 'queen') ?? null;

  const queenPending = state.queenPendingFor === side;
  const shouldTargetQueen = Boolean(queen) && !queenPending && state.queenOwner === null;

  // In Tower mode, while the stack stands intact, aim directly at the center tower to break it!
  if (isTower && hasStackedTower(nonStrikerPieces)) {
    const breakXs = [BOARD_CENTER, BOARD_CENTER - 36, BOARD_CENTER + 36, BOARD_CENTER - 72, BOARD_CENTER + 72];
    const breakCandidates: CandidateShot[] = [];
    for (const bx of breakXs) {
      if (!canPlaceStriker(nonStrikerPieces, bx, baselineY)) continue;
      const angleRad = Math.atan2(BOARD_CENTER - baselineY, BOARD_CENTER - bx);
      breakCandidates.push({
        strikerX: bx,
        angleRad,
        power: bx === BOARD_CENTER ? 0.96 : 0.88,
        priority: bx === BOARD_CENTER ? 200 : 175,
        label: 'Tower break',
      });
    }
    if (breakCandidates.length > 0) {
      return breakCandidates;
    }
  }

  const targets: Array<{ piece: CarromPiece; bonus: number }> = [];
  if (isTower) {
    const needWhite = queenPending && !(state.queenCoverProgress?.white ?? false);
    const needBlack = queenPending && !(state.queenCoverProgress?.black ?? false);
    for (const c of nonStrikerPieces) {
      if (c.kind === 'white') {
        targets.push({ piece: c, bonus: needWhite ? 85 : 24 });
      } else if (c.kind === 'black') {
        targets.push({ piece: c, bonus: needBlack ? 85 : 14 });
      }
    }
    if (shouldTargetQueen && queen) {
      targets.push({ piece: queen, bonus: 60 });
    }
  } else {
    for (const c of ownCoins) {
      // When covering a pending Queen, own coins get massive priority
      targets.push({ piece: c, bonus: queenPending ? 60 : 12 });
    }
    if (shouldTargetQueen && queen) {
      // Prioritize Queen when eligible in Classic Points
      targets.push({ piece: queen, bonus: 32 });
    }
  }

  // Fallback if somehow only Queen/empty remain
  if (targets.length === 0 && queen) {
    targets.push({ piece: queen, bonus: 10 });
  }

  const candidates: CandidateShot[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (cand: CandidateShot) => {
    const key = `${Math.round(cand.strikerX / 4)}:${Math.round(cand.angleRad * 90)}:${Math.round(cand.power * 20)}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push(cand);
  };

  // Stage 1A: Direct straight-in ghost-ball shots + cut shots across all 4 corner pockets
  for (const { piece: target, bonus } of targets) {
    const ignoreTarget = new Set([target.id]);

    for (const pocket of POCKETS) {
      const tpX = pocket.x - target.x;
      const tpY = pocket.y - target.y;
      const tpDist = Math.hypot(tpX, tpY);
      if (tpDist < 1) continue;
      const ux = tpX / tpDist;
      const uy = tpY / tpDist;

      // Ghost ball point where striker must arrive to send target straight into pocket
      const contactDist = COIN_RADIUS + STRIKER_RADIUS;
      const gx = target.x - ux * contactDist;
      const gy = target.y - uy * contactDist;

      // Check coin-to-pocket clearance
      const pocketClear = isSegmentClear(
        nonStrikerPieces,
        target.x,
        target.y,
        pocket.x,
        pocket.y,
        COIN_RADIUS,
        ignoreTarget,
      );

      // 1) Ideal straight-in shot along the baseline
      const idealX = intersectRayWithBaseline(gx, gy, ux, uy, baselineY);
      if (idealX !== null && canPlaceStriker(nonStrikerPieces, idealX, baselineY)) {
        const sdx = gx - idealX;
        const sdy = gy - baselineY;
        const sDist = Math.hypot(sdx, sdy);
        if (sDist > 1 && sdy * shootSignY > 0) {
          const strikerClear = isSegmentClear(
            nonStrikerPieces,
            idealX,
            baselineY,
            gx,
            gy,
            STRIKER_RADIUS,
            ignoreTarget,
          );
          const angleRad = Math.atan2(sdy, sdx);
          const estPower = estimateShotPower(sDist, tpDist, 1.0, false);
          const priority =
            (strikerClear ? 90 : 20) +
            (pocketClear ? 80 : 12) +
            bonus -
            (sDist + tpDist) * 0.08;

          const powers = profile.useDeepRollouts
            ? profile.powerVariants.length >= 2
              ? [clamp(estPower, MIN_SHOT_POWER, 1), clamp(estPower + 0.18, MIN_SHOT_POWER, 1)]
              : [clamp(estPower, MIN_SHOT_POWER, 1)]
            : [clamp(estPower, MIN_SHOT_POWER, 1)];

          for (const pwr of powers) {
            pushUnique({
              strikerX: idealX,
              angleRad,
              power: pwr,
              priority: priority + (pwr === powers[0] ? 6 : 0),
              label: `Direct ${target.kind}`,
            });
          }
        }
      }

      // 2) Angled cut shots from legal baseline offsets
      if (profile.baselineCutOffsets.length > 0 && pocketClear) {
        for (const offset of profile.baselineCutOffsets) {
          const rawX = clamp(BOARD_CENTER + offset, BASELINE_MIN_X, BASELINE_MAX_X);
          const sx = findNearestValidStrikerX(nonStrikerPieces, rawX, baselineY);
          if (!canPlaceStriker(nonStrikerPieces, sx, baselineY)) continue;

          const sdx = gx - sx;
          const sdy = gy - baselineY;
          const sDist = Math.hypot(sdx, sdy);
          if (sDist < 1 || sdy * shootSignY <= 0) continue;

          const cutCos = (sdx / sDist) * ux + (sdy / sDist) * uy;
          if (cutCos < 0.32) continue; // too thin to reliably pot

          const strikerClear = isSegmentClear(
            nonStrikerPieces,
            sx,
            baselineY,
            gx,
            gy,
            STRIKER_RADIUS,
            ignoreTarget,
          );
          if (!strikerClear) continue;

          const estPower = estimateShotPower(sDist, tpDist, cutCos, false);
          pushUnique({
            strikerX: sx,
            angleRad: Math.atan2(sdy, sdx),
            power: estPower,
            priority: 65 + cutCos * 45 + bonus - (sDist + tpDist) * 0.09,
            label: `Cut ${target.kind}`,
          });
        }
      }
    }
  }

  // Stage 1B: 1-cushion bank / mirror candidates (Club & Master)
  if (profile.includeBanks) {
    const bankTargets = [...targets]
      .sort(
        (a, b) =>
          nearestPocketDistance(a.piece.x, a.piece.y) -
          nearestPocketDistance(b.piece.x, b.piece.y),
      )
      .slice(0, profile.maxBankTargets);

    for (const { piece: target, bonus } of bankTargets) {
      const ignoreTarget = new Set([target.id]);
      for (const pocket of POCKETS) {
        const mirrors = getMirroredPockets(pocket);
        for (const mirrored of mirrors) {
          const mpX = mirrored.x - target.x;
          const mpY = mirrored.y - target.y;
          const mpDist = Math.hypot(mpX, mpY);
          if (mpDist < 1 || mpDist > 680) continue;
          const ux = mpX / mpDist;
          const uy = mpY / mpDist;

          const gx = target.x - ux * (COIN_RADIUS + STRIKER_RADIUS);
          const gy = target.y - uy * (COIN_RADIUS + STRIKER_RADIUS);
          const sx = intersectRayWithBaseline(gx, gy, ux, uy, baselineY);
          if (sx === null || !canPlaceStriker(nonStrikerPieces, sx, baselineY)) continue;

          const sdx = gx - sx;
          const sdy = gy - baselineY;
          const sDist = Math.hypot(sdx, sdy);
          if (sDist < 1 || sdy * shootSignY <= 0) continue;

          if (
            !isSegmentClear(
              nonStrikerPieces,
              sx,
              baselineY,
              gx,
              gy,
              STRIKER_RADIUS,
              ignoreTarget,
            )
          ) {
            continue;
          }

          const estPower = estimateShotPower(sDist, mpDist, 0.85, true);
          pushUnique({
            strikerX: sx,
            angleRad: Math.atan2(sdy, sdx),
            power: estPower,
            priority: 42 + bonus - mpDist * 0.06,
            label: `Bank (${mirrored.wall}) ${target.kind}`,
          });
        }
      }
    }
  }

  // Stage 1C: Safe cluster-break / center-rack fallback candidates (including opening break)
  const breakStations = [
    { x: BOARD_CENTER, aimX: BOARD_CENTER, aimY: BOARD_CENTER, power: 0.96, label: 'Center break' },
    { x: BOARD_CENTER - 42, aimX: BOARD_CENTER + 10, aimY: BOARD_CENTER, power: 0.92, label: 'Left break' },
    { x: BOARD_CENTER + 42, aimX: BOARD_CENTER - 10, aimY: BOARD_CENTER, power: 0.92, label: 'Right break' },
  ];
  for (const st of breakStations) {
    const sx = findNearestValidStrikerX(nonStrikerPieces, st.x, baselineY);
    if (!canPlaceStriker(nonStrikerPieces, sx, baselineY)) continue;
    pushUnique({
      strikerX: sx,
      angleRad: Math.atan2(st.aimY - baselineY, st.aimX - sx),
      power: st.power,
      priority: state.shotCount === 0 ? 50 : 10,
      label: st.label,
    });
  }

  // Also add direct bump shots toward own coins so AI never misses hitting its own piece
  for (const coin of ownCoins.slice(0, 4)) {
    const sx = findNearestValidStrikerX(nonStrikerPieces, clamp(coin.x, BASELINE_MIN_X, BASELINE_MAX_X), baselineY);
    if (!canPlaceStriker(nonStrikerPieces, sx, baselineY)) continue;
    const dx = coin.x - sx;
    const dy = coin.y - baselineY;
    if (dy * shootSignY <= 0) continue;
    pushUnique({
      strikerX: sx,
      angleRad: Math.atan2(dy, dx),
      power: 0.72,
      priority: 8,
      label: 'Direct bump',
    });
  }

  candidates.sort((a, b) => b.priority - a.priority);
  return candidates.slice(0, profile.maxCandidates);
}

interface RolloutResult {
  score: number;
  ownPots: number;
  queenPot: boolean;
  foul: boolean;
}

function evaluateCandidateByRollout(
  state: CarromGameState,
  candidate: CandidateShot,
  side: PlayerSide,
): RolloutResult {
  const sim = cloneGameStateForRollout(state);
  const baselineY = getBaselineY(side);
  const strikerX = findNearestValidStrikerX(sim.pieces, candidate.strikerX, baselineY);
  const striker = createStrikerPiece(strikerX, side);
  sim.pieces.push(striker);

  const avgPocketBefore = averageOwnPocketDistance(sim.pieces, side);
  const spreadBefore = totalClusterSpread(sim.pieces);
  const wasQueenPending = state.queenPendingFor === side;
  const ownBefore = countCoinsOnBoard(sim, side);

  const launched = launchStriker(
    striker,
    Math.cos(candidate.angleRad),
    Math.sin(candidate.angleRad),
    candidate.power,
  );
  if (!launched) {
    return { score: -999, ownPots: 0, queenPot: false, foul: false };
  }

  const potted: PieceKind[] = [];
  let hitOwnFirst = false;
  let checkedFirstHit = false;
  let frames = 0;

  // Track striker collision direction for light positional scoring
  const ownPiecePositions = sim.pieces
    .filter((p) => p.kind === side)
    .map((p) => ({ x: p.x, y: p.y }));

  while (frames < MAX_ROLLOUT_FRAMES) {
    const step = stepCarromPhysics(sim.pieces, FIXED_DT, PHYSICS_SUBSTEPS);
    for (const ev of step.events) {
      if (ev.type === 'coin_hit' && !checkedFirstHit) {
        checkedFirstHit = true;
        // Approximate whether impact occurred near an own coin
        hitOwnFirst = ownPiecePositions.some(
          (pos) => Math.hypot(pos.x - ev.x, pos.y - ev.y) <= COIN_RADIUS + STRIKER_RADIUS + 14,
        );
      } else if (ev.type === 'pocket') {
        potted.push(ev.kind);
      }
    }
    frames += 1;
    if (step.settled) break;
  }

  const summary = resolveShotOutcome(sim, potted);
  const opponent = getOppositeSide(side);
  const avgPocketAfter = averageOwnPocketDistance(sim.pieces, side);
  const spreadAfter = totalClusterSpread(sim.pieces);

  let score = 0;

  if (state.config.mode === 'tower') {
    const whitePotted = potted.filter((k) => k === 'white').length;
    const blackPotted = potted.filter((k) => k === 'black').length;
    score += whitePotted * 140 + blackPotted * 85;
    if (summary.queenCoveredBy === side) {
      score += wasQueenPending ? 560 : 480;
    } else if (summary.queenPotted && !summary.foul) {
      score += 210;
    } else if (wasQueenPending && summary.keepsTurn && !summary.foul) {
      // Reward making progress on the 2-cover Queen rule
      score += 260;
    }
    if (summary.queenReturned) {
      score += -280;
    }
    if (summary.foul) {
      score += CARROM_AI_WEIGHTS.strikerFoulPenalty;
      if (summary.penaltyReturned === side) {
        score += CARROM_AI_WEIGHTS.strikerFoulCoinLostExtra;
      }
    }
  } else {
    // 1. Own coin(s) pocketed
    score += summary.ownPottedCount * CARROM_AI_WEIGHTS.ownCoinPocketed;

    // 2. Queen pocketed & covered (extra high priority if Queen cover is pending!)
    if (summary.queenCoveredBy === side) {
      score += wasQueenPending
        ? CARROM_AI_WEIGHTS.queenPendingCoverBonus
        : CARROM_AI_WEIGHTS.queenPocketedAndCovered;
    } else if (summary.queenPotted && !summary.foul) {
      score += CARROM_AI_WEIGHTS.queenPocketedUncovered;
    }
    if (summary.queenReturned) {
      score += CARROM_AI_WEIGHTS.queenReturnedPenalty;
    }

    // 3. Striker foul risk
    if (summary.foul) {
      score += CARROM_AI_WEIGHTS.strikerFoulPenalty;
      if (summary.penaltyReturned === side) {
        score += CARROM_AI_WEIGHTS.strikerFoulCoinLostExtra;
      }
    }

    // 4. Opponent coin pocketed
    score += summary.opponentPottedCount * CARROM_AI_WEIGHTS.opponentCoinPenalty;
  }

  // 5. Match win / loss terminal value
  if (sim.result) {
    if (sim.result.winner === side) {
      score += CARROM_AI_WEIGHTS.matchWinBonus;
    } else if (sim.result.winner === opponent) {
      score += CARROM_AI_WEIGHTS.matchLossPenalty;
    }
  }

  // 6. Positional & cluster-break improvement when no shot pots cleanly
  if (hitOwnFirst) {
    score += CARROM_AI_WEIGHTS.firstContactOwnBonus;
  }
  const pocketDelta = avgPocketBefore - avgPocketAfter;
  if (Number.isFinite(pocketDelta) && ownBefore > 0) {
    score += clamp(pocketDelta * CARROM_AI_WEIGHTS.positionImprovementScale, -30, 35);
  }
  if (summary.ownPottedCount === 0 && !summary.queenPotted) {
    const spreadGain = spreadAfter - spreadBefore;
    if (spreadGain > 2) {
      score += Math.min(CARROM_AI_WEIGHTS.clusterBreakBonus, spreadGain * 0.7);
    }
  }

  // Slight preference for controlled power when outcome is tied
  score += candidate.power * CARROM_AI_WEIGHTS.powerCostScale;

  return {
    score,
    ownPots: summary.ownPottedCount,
    queenPot: summary.queenPotted || summary.queenCoveredBy === side,
    foul: summary.foul,
  };
}

/**
 * Deterministic 3-stage Carrom AI planner:
 * Stage 1: Generate ghost-ball direct, cut, bank, and safe break candidates.
 * Stage 2: Run bounded physics rollouts using carromPhysics + carromRules.
 * Stage 3: Score with named multi-factor utility weights, then apply difficulty-scaled noise.
 */
export function chooseCarromAiShot(
  state: CarromGameState,
  options: CarromAiPlanOptions,
): CarromAiShot {
  const side = state.currentTurn;
  const profile = DIFFICULTY_PROFILES[options.difficulty];
  const rng = options.rng ?? createSeededRng(options.seed ?? (state.shotCount * 7919 + 4241));
  const timeBudgetMs = options.timeBudgetMs ?? profile.timeBudgetMs;
  const maxRollouts = options.maxRollouts ?? profile.maxRollouts;
  const baselineY = getBaselineY(side);
  const nonStrikerPieces = state.pieces.filter((p) => p.kind !== 'striker');

  // Stage 1: Candidate generation
  const candidates = generateCandidates(state, side, profile);

  // Fallback shot if the board were somehow completely empty
  const fallbackStrikerX = findNearestValidStrikerX(nonStrikerPieces, BOARD_CENTER, baselineY);
  const fallbackAngle = side === 'white' ? -Math.PI / 2 : Math.PI / 2;
  let bestShot: CarromAiShot = {
    strikerX: fallbackStrikerX,
    angleRad: fallbackAngle,
    power: 0.75,
    label: 'Fallback center',
    score: -1000,
    expectedOwnPots: 0,
    expectedQueenPot: false,
    expectedFoul: false,
  };

  if (candidates.length === 0) {
    return bestShot;
  }

  // Stage 2 & 3: Bounded physics rollouts + utility scoring
  const startTime = Date.now();
  const rolloutLimit = Math.min(candidates.length, maxRollouts);

  if (profile.useDeepRollouts) {
    for (let i = 0; i < rolloutLimit; i += 1) {
      if (i > 0 && Date.now() - startTime >= timeBudgetMs) {
        break;
      }
      const cand = candidates[i];
      const evalRes = evaluateCandidateByRollout(state, cand, side);
      if (evalRes.score > bestShot.score) {
        bestShot = {
          strikerX: cand.strikerX,
          angleRad: cand.angleRad,
          power: cand.power,
          label: cand.label,
          score: evalRes.score,
          expectedOwnPots: evalRes.ownPots,
          expectedQueenPot: evalRes.queenPot,
          expectedFoul: evalRes.foul,
        };
      }
    }
  } else {
    // Rookie skips deep rollouts: picks among top geometric candidates with a tiny quick sanity check
    const topSlice = candidates.slice(0, Math.min(6, candidates.length));
    const pickIdx = Math.floor(rng() * Math.min(3, topSlice.length));
    const picked = topSlice[pickIdx];
    bestShot = {
      strikerX: picked.strikerX,
      angleRad: picked.angleRad,
      power: picked.power,
      label: picked.label,
      score: picked.priority,
      expectedOwnPots: 0,
      expectedQueenPot: false,
      expectedFoul: false,
    };
  }

  // Controlled action noise (Carrom_rl inspired) scaled strictly by difficulty
  const noisyStrikerRaw = clamp(
    bestShot.strikerX + centeredNoise(rng) * profile.strikerNoise,
    BASELINE_MIN_X,
    BASELINE_MAX_X,
  );
  const safeStrikerX = findNearestValidStrikerX(nonStrikerPieces, noisyStrikerRaw, baselineY);
  const safeAngle = bestShot.angleRad + centeredNoise(rng) * profile.angleNoiseRad;
  const safePower = clamp(
    bestShot.power + centeredNoise(rng) * profile.powerNoise,
    MIN_SHOT_POWER,
    1.0,
  );

  // Keep shot aiming forward into the board playfield (never firing straight backward off the wall)
  const shootSignY = side === 'white' ? -1 : 1;
  const finalAngle =
    Math.sin(safeAngle) * shootSignY < 0.08 ? bestShot.angleRad : safeAngle;

  return {
    ...bestShot,
    strikerX: safeStrikerX,
    angleRad: finalAngle,
    power: safePower,
  };
}
