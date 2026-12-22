import {
  createInitialRack,
  createStrikerPiece,
  findNearestValidStrikerX,
  getBaselineY,
  placeRespawnedPiece,
} from './carromPhysics';
import {
  BOARD_CENTER,
  COINS_PER_PLAYER,
  QUEEN_BONUS_POINTS,
  type CarromConfig,
  type CarromGameState,
  type CarromMatchResult,
  type CarromScoreBreakdown,
  type CarromShotSummary,
  type PieceKind,
  type PlayerSide,
} from './carromTypes';

export function getOppositeSide(side: PlayerSide): PlayerSide {
  return side === 'white' ? 'black' : 'white';
}

export function countCoinsOnBoard(state: Pick<CarromGameState, 'pieces'>, kind: PieceKind): number {
  let count = 0;
  for (const p of state.pieces) {
    if (p.kind === kind) count += 1;
  }
  return count;
}

export function getRemainingCoins(state: Pick<CarromGameState, 'pieces'>, side: PlayerSide): number {
  return countCoinsOnBoard(state, side);
}

export function computeScoreBreakdown(state: Pick<CarromGameState, 'pieces' | 'queenOwner'>): CarromScoreBreakdown {
  const whiteCoins = COINS_PER_PLAYER - countCoinsOnBoard(state, 'white');
  const blackCoins = COINS_PER_PLAYER - countCoinsOnBoard(state, 'black');
  const whiteQueenBonus = state.queenOwner === 'white' ? QUEEN_BONUS_POINTS : 0;
  const blackQueenBonus = state.queenOwner === 'black' ? QUEEN_BONUS_POINTS : 0;
  return {
    whiteCoins,
    blackCoins,
    whiteQueenBonus,
    blackQueenBonus,
    whiteTotal: whiteCoins + whiteQueenBonus,
    blackTotal: blackCoins + blackQueenBonus,
  };
}

export function createNewCarromGame(config: CarromConfig): CarromGameState {
  const pieces = createInitialRack();
  const currentTurn: PlayerSide = 'white';
  const strikerX = findNearestValidStrikerX(pieces, BOARD_CENTER, getBaselineY(currentTurn));
  pieces.push(createStrikerPiece(strikerX, currentTurn));

  return {
    config,
    pieces,
    currentTurn,
    turnPhase: 'aiming',
    strikerX,
    shotCount: 0,
    pottedThisShot: [],
    pottedCounts: { white: 0, black: 0 },
    queenOwner: null,
    queenPendingFor: null,
    statusMessage: null,
    statusTone: 'neutral',
    result: null,
  };
}

function checkWinCondition(state: CarromGameState): CarromMatchResult | null {
  const whiteLeft = getRemainingCoins(state, 'white');
  const blackLeft = getRemainingCoins(state, 'black');
  if (whiteLeft > 0 && blackLeft > 0) {
    return null;
  }

  const scores = computeScoreBreakdown(state);

  if (state.config.mode === 'first-to-clear') {
    if (whiteLeft === 0 && blackLeft === 0) {
      if (scores.whiteTotal === scores.blackTotal) {
        return {
          winner: 'draw',
          reason: 'Both players cleared on the final shot with equal points.',
          scores,
        };
      }
      const winner: PlayerSide = scores.whiteTotal > scores.blackTotal ? 'white' : 'black';
      return {
        winner,
        reason: `${winner === 'white' ? state.config.whiteName : state.config.blackName} won the tiebreaker with the Queen bonus.`,
        scores,
      };
    }
    const winner: PlayerSide = whiteLeft === 0 ? 'white' : 'black';
    const winnerName = winner === 'white' ? state.config.whiteName : state.config.blackName;
    return {
      winner,
      reason: `${winnerName} cleared all ${COINS_PER_PLAYER} coins first!`,
      scores,
    };
  }

  // Classic Points mode: coins = 1pt each, covered Queen = +3pts
  if (scores.whiteTotal > scores.blackTotal) {
    return {
      winner: 'white',
      reason: `${state.config.whiteName} wins ${scores.whiteTotal}–${scores.blackTotal}!`,
      scores,
    };
  }
  if (scores.blackTotal > scores.whiteTotal) {
    return {
      winner: 'black',
      reason: `${state.config.blackName} wins ${scores.blackTotal}–${scores.whiteTotal}!`,
      scores,
    };
  }
  return {
    winner: 'draw',
    reason: `Draw at ${scores.whiteTotal}–${scores.blackTotal}!`,
    scores,
  };
}

/**
 * Applies classic Carrom rules once all moving pieces come to rest after a shot.
 * Mutates `state` in place and returns a summary describing everything that happened.
 */
export function resolveShotOutcome(
  state: CarromGameState,
  pottedKinds: ReadonlyArray<PieceKind>,
): CarromShotSummary {
  const shooter = state.currentTurn;
  const opponent = getOppositeSide(shooter);

  const strikerPotted = pottedKinds.includes('striker');
  const queenPotted = pottedKinds.includes('queen');
  const ownPottedCount = pottedKinds.filter((k) => k === shooter).length;
  const opponentPottedCount = pottedKinds.filter((k) => k === opponent).length;

  // Update potted counts before applying any foul return
  state.pottedCounts.white += pottedKinds.filter((k) => k === 'white').length;
  state.pottedCounts.black += pottedKinds.filter((k) => k === 'black').length;

  let keepsTurn = false;
  let foul = false;
  let queenCoveredBy: PlayerSide | null = null;
  let queenReturned = false;
  let penaltyReturned: PlayerSide | null = null;
  let message = '';
  let tone: CarromGameState['statusTone'] = 'neutral';

  const wasQueenPending = state.queenPendingFor === shooter;

  if (strikerPotted) {
    foul = true;
    keepsTurn = false;
    tone = 'foul';

    // If shooter had a pending Queen (or potted Queen on this foul shot), return Queen to center
    if (wasQueenPending || queenPotted) {
      placeRespawnedPiece(state.pieces, 'queen', 'queen');
      state.queenPendingFor = null;
      queenReturned = true;
    }

    // Return one of shooter's potted coins to center as a foul penalty (if they own any)
    if (state.pottedCounts[shooter] > 0) {
      state.pottedCounts[shooter] -= 1;
      placeRespawnedPiece(
        state.pieces,
        shooter,
        `${shooter === 'white' ? 'w' : 'b'}-foul-${state.shotCount}`,
      );
      penaltyReturned = shooter;
      message = queenReturned
        ? 'Foul! Striker potted · Queen & 1 coin returned'
        : 'Foul! Striker potted · 1 coin returned to center';
    } else {
      message = queenReturned
        ? 'Foul! Striker potted · Queen returned to center'
        : 'Foul! Striker potted · Turn ends';
    }
  } else if (queenPotted) {
    if (ownPottedCount > 0) {
      // Potted Queen AND covered it with own coin on the same shot!
      state.queenOwner = shooter;
      state.queenPendingFor = null;
      queenCoveredBy = shooter;
      keepsTurn = true;
      tone = 'queen';
      message = 'Queen potted & covered! +3 bonus · Shoot again';
    } else {
      // Queen needs to be covered on the very next shot
      state.queenPendingFor = shooter;
      keepsTurn = true;
      tone = 'queen';
      message = 'Queen potted! Cover it with your coin next shot';
    }
  } else if (wasQueenPending) {
    if (ownPottedCount > 0) {
      state.queenOwner = shooter;
      state.queenPendingFor = null;
      queenCoveredBy = shooter;
      keepsTurn = true;
      tone = 'queen';
      message = 'Queen covered! +3 bonus · Shoot again';
    } else {
      // Failed to cover the Queen: return it to center
      placeRespawnedPiece(state.pieces, 'queen', 'queen');
      state.queenPendingFor = null;
      queenReturned = true;
      keepsTurn = false;
      tone = 'foul';
      message = 'Queen not covered — returned to center';
    }
  } else if (ownPottedCount > 0) {
    keepsTurn = true;
    tone = 'good';
    message = ownPottedCount > 1 ? `Double pot! +${ownPottedCount} · Shoot again` : 'Nice pot! Shoot again';
  } else if (opponentPottedCount > 0) {
    keepsTurn = false;
    tone = 'neutral';
    message = 'Opponent coin potted · Turn ends';
  }

  // Sync pottedCounts with actual board absence so counts never drift
  state.pottedCounts.white = COINS_PER_PLAYER - countCoinsOnBoard(state, 'white');
  state.pottedCounts.black = COINS_PER_PLAYER - countCoinsOnBoard(state, 'black');

  // Remove any leftover striker before repositioning for the next turn
  state.pieces = state.pieces.filter((p) => p.kind !== 'striker');
  state.pottedThisShot = [];

  // Check if the match is finished
  const result = checkWinCondition(state);
  if (result) {
    state.result = result;
    state.turnPhase = 'gameover';
    state.statusMessage = result.reason;
    state.statusTone = result.winner === 'draw' ? 'neutral' : 'good';
  } else {
    state.currentTurn = keepsTurn ? shooter : opponent;
    state.strikerX = findNearestValidStrikerX(
      state.pieces,
      BOARD_CENTER,
      getBaselineY(state.currentTurn),
    );
    state.pieces.push(createStrikerPiece(state.strikerX, state.currentTurn));
    state.turnPhase = 'aiming';
    state.statusMessage = message || null;
    state.statusTone = tone;
  }

  return {
    pottedKinds: [...pottedKinds],
    strikerPotted,
    queenPotted,
    ownPottedCount,
    opponentPottedCount,
    keepsTurn,
    foul,
    queenCoveredBy,
    queenReturned,
    penaltyReturned,
    message,
  };
}
