import {
  clonePoolBalls,
  createInitialPoolBalls,
  getDefaultCueBallPosition,
  spotBall,
} from './poolPhysics';
import {
  CUE_BALL_ID,
  EIGHT_BALL_ID,
  FOOT_SPOT_X,
  FOOT_SPOT_Y,
  SOLID_BALL_IDS,
  STRIPE_BALL_IDS,
  getBallGroup,
  getOppositeGroup,
  getOppositePlayer,
  type PoolBall,
  type PoolBallGroup,
  type PoolBallInHandMode,
  type PoolConfig,
  type PoolEndReason,
  type PoolFoulCode,
  type PoolGameState,
  type PoolPlayerId,
  type PoolShotSummary,
  type PoolShotTelemetry,
} from './poolTypes';

export function createNewPoolGame(config: PoolConfig): PoolGameState {
  const p1Name = config.p1Name.trim().slice(0, 18) || 'Player 1';
  const p2Name = config.p2Name.trim().slice(0, 18) || 'Player 2';
  const aiBreaks = config.mode === 'ai' && config.aiSide === 'p1';
  return {
    config: {
      mode: config.mode,
      p1Name,
      p2Name,
      aiSide: config.aiSide ?? null,
      aiDifficulty: config.aiDifficulty,
      breakChoice: config.breakChoice,
    },
    balls: createInitialPoolBalls(),
    players: {
      p1: { id: 'p1', name: p1Name, group: null },
      p2: { id: 'p2', name: p2Name, group: null },
    },
    currentTurn: 'p1',
    turnPhase: 'aiming',
    isBreakShot: true,
    ballInHand: 'behind-head-string',
    shotCount: 0,
    statusMessage: aiBreaks
      ? `${p1Name} is breaking…`
      : 'Break shot — drag to aim, pull cue to shoot',
    statusTone: 'neutral',
    lastPocketedIds: [],
    result: null,
  };
}

export function getGroupBallIds(group: PoolBallGroup): ReadonlyArray<number> {
  return group === 'solids' ? SOLID_BALL_IDS : STRIPE_BALL_IDS;
}

export function getRemainingBallsForGroup(
  balls: ReadonlyArray<PoolBall>,
  group: PoolBallGroup,
): number[] {
  const ids = getGroupBallIds(group);
  return ids.filter((id) => {
    const ball = balls.find((b) => b.id === id);
    return Boolean(ball && !ball.pocketed);
  });
}

export function getPocketedBallsForGroup(
  balls: ReadonlyArray<PoolBall>,
  group: PoolBallGroup,
): number[] {
  const ids = getGroupBallIds(group);
  return ids.filter((id) => {
    const ball = balls.find((b) => b.id === id);
    return Boolean(ball && ball.pocketed);
  });
}

export function isPlayerOnEightBall(
  balls: ReadonlyArray<PoolBall>,
  group: PoolBallGroup | null,
): boolean {
  if (!group) return false;
  return getRemainingBallsForGroup(balls, group).length === 0;
}

/**
 * Checks whether `targetBallId` is a legal first contact for the given player's group.
 * - Open table: any solid or stripe (1..7, 9..15); NOT the 8-ball.
 * - Assigned group with remaining balls: only that group's balls.
 * - Assigned group cleared: only the 8-ball.
 */
export function isLegalFirstContact(
  balls: ReadonlyArray<PoolBall>,
  group: PoolBallGroup | null,
  targetBallId: number,
): boolean {
  const kind = getBallGroup(targetBallId);
  if (kind === 'cue') return false;
  if (!group) {
    return kind === 'solids' || kind === 'stripes';
  }
  if (isPlayerOnEightBall(balls, group)) {
    return kind === 'eight';
  }
  return kind === group;
}

function makeEndResult(
  winner: PoolPlayerId,
  loser: PoolPlayerId,
  reason: PoolEndReason,
  players: PoolGameState['players'],
): PoolGameState['result'] {
  const winName = players[winner].name;
  const loseName = players[loser].name;
  switch (reason) {
    case 'legal_8ball':
      return {
        winner,
        loser,
        reason,
        headline: `${winName} wins!`,
        detail: 'Sank the 8-ball cleanly to take the rack.',
      };
    case 'early_8ball':
      return {
        winner,
        loser,
        reason,
        headline: `${winName} wins!`,
        detail: `${loseName} pocketed the 8-ball early.`,
      };
    case 'scratch_on_8ball':
      return {
        winner,
        loser,
        reason,
        headline: `${winName} wins!`,
        detail: `${loseName} scratched on the 8-ball shot.`,
      };
    case 'foul_on_8ball':
      return {
        winner,
        loser,
        reason,
        headline: `${winName} wins!`,
        detail: `${loseName} fouled while pocketing the 8-ball.`,
      };
    case 'resign':
      return {
        winner,
        loser,
        reason,
        headline: `${winName} wins!`,
        detail: `${loseName} forfeited the match.`,
      };
  }
}

/**
 * Pure official 8-ball rule evaluator.
 * Pass `preShotBalls` (state before shot fired) and `postShotBalls` (settled after shot)
 * alongside `telemetry` from `stepPoolPhysics` / `simulateShot`.
 */
export function evaluatePoolShot(
  state: PoolGameState,
  preShotBalls: ReadonlyArray<PoolBall>,
  postShotBalls: ReadonlyArray<PoolBall>,
  telemetry: PoolShotTelemetry,
): { nextState: PoolGameState; summary: PoolShotSummary } {
  const nextBalls = clonePoolBalls(postShotBalls);
  const nextPlayers: PoolGameState['players'] = {
    p1: { ...state.players.p1 },
    p2: { ...state.players.p2 },
  };

  const shooter = state.currentTurn;
  const opponent = getOppositePlayer(shooter);
  const shooterGroup = nextPlayers[shooter].group;
  const isBreak = state.isBreakShot;
  const onEightBeforeShot = isPlayerOnEightBall(preShotBalls, shooterGroup);

  const pocketedObjectIds = telemetry.pocketedBallIds.filter((id) => id !== CUE_BALL_ID);
  const pocketedNonEightIds = pocketedObjectIds.filter((id) => id !== EIGHT_BALL_ID);
  const eightPocketed = pocketedObjectIds.includes(EIGHT_BALL_ID);
  const cueScratch = telemetry.cueScratch;
  const shotCount = state.shotCount + 1;

  // --- BREAK SHOT RULES ---
  if (isBreak) {
    let eightRespotted = false;
    if (eightPocketed) {
      // Standard casual-friendly rule: re-spot the 8-ball on the foot spot instead of auto-loss
      spotBall(nextBalls, EIGHT_BALL_ID, FOOT_SPOT_X, FOOT_SPOT_Y, 'anywhere');
      eightRespotted = true;
    }

    const legalBreakProgress =
      pocketedNonEightIds.length > 0 || telemetry.objectBallsHitRail.length >= 4;

    if (cueScratch || !legalBreakProgress) {
      const foulCode: PoolFoulCode = cueScratch ? 'scratch' : 'illegal_break';
      const cuePos = getDefaultCueBallPosition();
      spotBall(nextBalls, CUE_BALL_ID, cuePos.x, cuePos.y, 'behind-head-string');

      const message = cueScratch
        ? eightRespotted
          ? `Break scratch! 8-ball re-spotted. ${nextPlayers[opponent].name} has ball-in-hand behind the line.`
          : `Break scratch! ${nextPlayers[opponent].name} has ball-in-hand behind the line.`
        : `Illegal break (need a pot or 4 rails). ${nextPlayers[opponent].name} has ball-in-hand behind the line.`;

      const nextState: PoolGameState = {
        ...state,
        balls: nextBalls,
        players: nextPlayers,
        currentTurn: opponent,
        turnPhase: 'aiming',
        isBreakShot: false,
        ballInHand: 'behind-head-string',
        shotCount,
        statusMessage: message,
        statusTone: 'foul',
        lastPocketedIds: pocketedNonEightIds,
        result: null,
      };
      return {
        nextState,
        summary: {
          isBreak: true,
          foul: true,
          foulCode,
          keepsTurn: false,
          assignedGroup: null,
          pocketedObjectIds,
          eightRespotted,
          cueScratch,
          ballInHand: 'behind-head-string',
          message,
          tone: 'foul',
        },
      };
    }

    // Legal break — table remains OPEN until a non-break shot pockets a ball
    const keepsTurn = pocketedNonEightIds.length > 0 || eightRespotted;
    const nextTurn: PoolPlayerId = keepsTurn ? shooter : opponent;
    const message = eightRespotted
      ? `8-ball re-spotted on the break! ${nextPlayers[nextTurn].name} shoots (open table).`
      : keepsTurn
        ? `Nice break! Table is open — ${nextPlayers[shooter].name} shoots again.`
        : `Open table — ${nextPlayers[opponent].name}'s turn.`;

    const nextState: PoolGameState = {
      ...state,
      balls: nextBalls,
      players: nextPlayers,
      currentTurn: nextTurn,
      turnPhase: 'aiming',
      isBreakShot: false,
      ballInHand: 'none',
      shotCount,
      statusMessage: message,
      statusTone: keepsTurn ? 'good' : 'neutral',
      lastPocketedIds: pocketedNonEightIds,
      result: null,
    };
    return {
      nextState,
      summary: {
        isBreak: true,
        foul: false,
        foulCode: null,
        keepsTurn,
        assignedGroup: null,
        pocketedObjectIds,
        eightRespotted,
        cueScratch: false,
        ballInHand: 'none',
        message,
        tone: keepsTurn ? 'good' : 'neutral',
      },
    };
  }

  // --- REGULAR (NON-BREAK) FOUL EVALUATION ---
  let foulCode: PoolFoulCode | null = null;
  if (cueScratch) {
    foulCode = 'scratch';
  } else if (telemetry.firstContactBallId === null) {
    foulCode = 'no_hit';
  } else if (!isLegalFirstContact(preShotBalls, shooterGroup, telemetry.firstContactBallId)) {
    foulCode = 'wrong_ball_first';
  } else if (pocketedObjectIds.length === 0 && !telemetry.postContactRailHit) {
    foulCode = 'no_rail';
  }
  const isFoul = foulCode !== null;

  // --- 8-BALL WIN / LOSS CHECK ---
  if (eightPocketed) {
    let reason: PoolEndReason;
    let winner: PoolPlayerId;
    let loser: PoolPlayerId;

    if (!onEightBeforeShot) {
      winner = opponent;
      loser = shooter;
      reason = 'early_8ball';
    } else if (cueScratch) {
      winner = opponent;
      loser = shooter;
      reason = 'scratch_on_8ball';
    } else if (isFoul) {
      winner = opponent;
      loser = shooter;
      reason = 'foul_on_8ball';
    } else {
      winner = shooter;
      loser = opponent;
      reason = 'legal_8ball';
    }

    const result = makeEndResult(winner, loser, reason, nextPlayers)!;
    if (cueScratch) {
      const cuePos = getDefaultCueBallPosition();
      spotBall(nextBalls, CUE_BALL_ID, cuePos.x, cuePos.y, 'anywhere');
    }
    const nextState: PoolGameState = {
      ...state,
      balls: nextBalls,
      players: nextPlayers,
      currentTurn: shooter,
      turnPhase: 'gameover',
      isBreakShot: false,
      ballInHand: 'none',
      shotCount,
      statusMessage: result.headline,
      statusTone: 'win',
      lastPocketedIds: pocketedObjectIds,
      result,
    };
    return {
      nextState,
      summary: {
        isBreak: false,
        foul: isFoul,
        foulCode,
        keepsTurn: false,
        assignedGroup: null,
        pocketedObjectIds,
        eightRespotted: false,
        cueScratch,
        ballInHand: 'none',
        message: result.detail,
        tone: 'win',
      },
    };
  }

  // --- FOUL RESOLUTION (turn passes + ball in hand anywhere) ---
  if (isFoul) {
    const ballInHand: PoolBallInHandMode = 'anywhere';
    if (cueScratch) {
      const cuePos = getDefaultCueBallPosition();
      spotBall(nextBalls, CUE_BALL_ID, cuePos.x, cuePos.y, 'anywhere');
    }

    const reasonText =
      foulCode === 'scratch'
        ? 'Scratch'
        : foulCode === 'no_hit'
          ? 'Foul — no ball hit'
          : foulCode === 'wrong_ball_first'
            ? shooterGroup
              ? onEightBeforeShot
                ? 'Foul — must hit the 8-ball'
                : `Foul — hit wrong group first`
              : 'Foul — cannot hit the 8-ball first'
            : 'Foul — no rail after contact';

    const message = `${reasonText}. ${nextPlayers[opponent].name} gets ball-in-hand.`;

    const nextState: PoolGameState = {
      ...state,
      balls: nextBalls,
      players: nextPlayers,
      currentTurn: opponent,
      turnPhase: 'aiming',
      isBreakShot: false,
      ballInHand,
      shotCount,
      statusMessage: message,
      statusTone: 'foul',
      lastPocketedIds: pocketedNonEightIds,
      result: null,
    };
    return {
      nextState,
      summary: {
        isBreak: false,
        foul: true,
        foulCode,
        keepsTurn: false,
        assignedGroup: null,
        pocketedObjectIds,
        eightRespotted: false,
        cueScratch,
        ballInHand,
        message,
        tone: 'foul',
      },
    };
  }

  // --- LEGAL SHOT: GROUP ASSIGNMENT (open table) ---
  let assignedGroup: PoolBallGroup | null = null;
  let activeShooterGroup: PoolBallGroup | null = shooterGroup;
  if (!activeShooterGroup && pocketedNonEightIds.length > 0) {
    const firstKind = getBallGroup(pocketedNonEightIds[0]);
    if (firstKind === 'solids' || firstKind === 'stripes') {
      assignedGroup = firstKind;
      activeShooterGroup = firstKind;
      nextPlayers[shooter].group = firstKind;
      nextPlayers[opponent].group = getOppositeGroup(firstKind);
    }
  }

  // --- TURN CONTINUATION ---
  const pocketedOwn =
    activeShooterGroup !== null &&
    pocketedNonEightIds.some((id) => getBallGroup(id) === activeShooterGroup);
  const keepsTurn = pocketedOwn;
  const nextTurn: PoolPlayerId = keepsTurn ? shooter : opponent;

  const groupLabel = (g: PoolBallGroup | null) =>
    g === 'solids' ? 'Solids' : g === 'stripes' ? 'Stripes' : 'Open';

  let message: string;
  let tone: PoolShotSummary['tone'] = 'neutral';

  if (assignedGroup) {
    message = `${nextPlayers[shooter].name} is ${groupLabel(assignedGroup)}! Shoot again.`;
    tone = 'good';
  } else if (keepsTurn) {
    const nowOnEight = isPlayerOnEightBall(nextBalls, activeShooterGroup);
    message = nowOnEight
      ? `Clear table! ${nextPlayers[shooter].name} is on the 8-ball.`
      : `${nextPlayers[shooter].name} pocketed a ball — shoot again.`;
    tone = 'good';
  } else if (pocketedNonEightIds.length > 0) {
    message = `Opponent's ball dropped. ${nextPlayers[opponent].name}'s turn.`;
    tone = 'neutral';
  } else {
    const oppOnEight = isPlayerOnEightBall(nextBalls, nextPlayers[opponent].group);
    message = oppOnEight
      ? `${nextPlayers[opponent].name}'s turn — shoot the 8-ball!`
      : `${nextPlayers[opponent].name}'s turn.`;
    tone = 'neutral';
  }

  const nextState: PoolGameState = {
    ...state,
    balls: nextBalls,
    players: nextPlayers,
    currentTurn: nextTurn,
    turnPhase: 'aiming',
    isBreakShot: false,
    ballInHand: 'none',
    shotCount,
    statusMessage: message,
    statusTone: tone,
    lastPocketedIds: pocketedNonEightIds,
    result: null,
  };

  return {
    nextState,
    summary: {
      isBreak: false,
      foul: false,
      foulCode: null,
      keepsTurn,
      assignedGroup,
      pocketedObjectIds,
      eightRespotted: false,
      cueScratch: false,
      ballInHand: 'none',
      message,
      tone,
    },
  };
}

export function resignPoolGame(state: PoolGameState, resigningPlayer: PoolPlayerId): PoolGameState {
  const winner = getOppositePlayer(resigningPlayer);
  const result = makeEndResult(winner, resigningPlayer, 'resign', state.players)!;
  return {
    ...state,
    turnPhase: 'gameover',
    ballInHand: 'none',
    statusMessage: result.headline,
    statusTone: 'win',
    result,
  };
}
