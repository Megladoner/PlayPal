import {
  createInitialRack,
  createStrikerPiece,
  createTowerRack,
  findNearestValidStrikerX,
  getBaselineY,
  placeRespawnedPiece,
} from './carromPhysics';
import {
  BOARD_CENTER,
  COINS_PER_PLAYER,
  QUEEN_BONUS_POINTS,
  TOWER_BLACK_POINTS,
  TOWER_QUEEN_POINTS,
  TOWER_WHITE_POINTS,
  type CarromConfig,
  type CarromGameState,
  type CarromMatchResult,
  type CarromScoreBreakdown,
  type CarromShotSummary,
  type CoinFace,
  type PieceKind,
  type PlayerSide,
  type TowerExtraTurns,
  type TowerFoulChoice,
  type TowerPlayerPotted,
  type TowerTossSupplyChoice,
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

function ensureTowerPlayerPotted(state: CarromGameState): TowerPlayerPotted {
  if (!state.playerPotted) {
    state.playerPotted = {
      white: { white: 0, black: 0 },
      black: { white: 0, black: 0 },
    };
  }
  return state.playerPotted;
}

function ensureExtraTurns(state: CarromGameState): TowerExtraTurns {
  if (!state.extraTurns) {
    state.extraTurns = { white: 0, black: 0 };
  }
  return state.extraTurns;
}

export function canSupplyTowerCoins(
  potted: { white: number; black: number },
  missing: ReadonlyArray<'white' | 'black'>,
): boolean {
  let needWhite = 0;
  let needBlack = 0;
  for (const color of missing) {
    if (color === 'white') needWhite += 1;
    else needBlack += 1;
  }
  return potted.white >= needWhite && potted.black >= needBlack;
}

/**
 * Returns the coin color(s) missing from the Tower board that would prevent the Queen
 * from being covered with one White and one Black coin.
 */
export function getTowerTossMissingCoins(
  state: Pick<CarromGameState, 'config' | 'pieces' | 'queenPendingFor' | 'queenCoverProgress'>,
): Array<'white' | 'black'> {
  if (state.config.mode !== 'tower') return [];
  const whiteLeft = countCoinsOnBoard(state, 'white');
  const blackLeft = countCoinsOnBoard(state, 'black');
  const queenOnBoard = countCoinsOnBoard(state, 'queen') > 0;

  if (queenOnBoard) {
    if (whiteLeft === 0 && blackLeft === 0) return ['white', 'black'];
    if (whiteLeft === 0) return ['white'];
    if (blackLeft === 0) return ['black'];
    return [];
  }

  if (state.queenPendingFor !== null) {
    const progress = state.queenCoverProgress ?? { white: false, black: false };
    const missing: Array<'white' | 'black'> = [];
    if (!progress.white && whiteLeft === 0) missing.push('white');
    if (!progress.black && blackLeft === 0) missing.push('black');
    return missing;
  }

  return [];
}

function formatMissingCoinsLabel(missing: ReadonlyArray<'white' | 'black'>): string {
  if (missing.length === 2) return '1 White & 1 Black';
  if (missing[0] === 'white') return '1 White';
  return '1 Black';
}

function maybeTriggerTowerToss(
  state: CarromGameState,
  resumeTurn: PlayerSide,
  baseMessage?: string,
): boolean {
  const missing = getTowerTossMissingCoins(state);
  if (missing.length === 0) return false;

  state.pieces = state.pieces.filter((p) => p.kind !== 'striker');
  state.pendingToss = {
    stage: 'calling',
    missing,
    callerSide: resumeTurn,
    calls: { white: null, black: null },
    flipResult: null,
    winner: null,
    chosenSupplier: null,
    actualSupplier: null,
    resumeTurn,
    penaltyTriggered: false,
    forcedFallback: false,
    tossId: state.shotCount + 1,
  };
  state.turnPhase = 'toss';
  const label = formatMissingCoinsLabel(missing);
  state.statusMessage = baseMessage
    ? `${baseMessage} · Coin Toss for ${label}`
    : `Coin Toss! Call Heads or Tails to supply ${label}`;
  state.statusTone = 'queen';
  return true;
}

export function computeScoreBreakdown(
  state: Pick<CarromGameState, 'pieces' | 'queenOwner' | 'config' | 'playerPotted'>,
): CarromScoreBreakdown {
  if (state.config?.mode === 'tower') {
    const pp = state.playerPotted ?? {
      white: { white: 0, black: 0 },
      black: { white: 0, black: 0 },
    };
    const whiteCoins = pp.white.white * TOWER_WHITE_POINTS + pp.white.black * TOWER_BLACK_POINTS;
    const blackCoins = pp.black.white * TOWER_WHITE_POINTS + pp.black.black * TOWER_BLACK_POINTS;
    const whiteQueenBonus = state.queenOwner === 'white' ? TOWER_QUEEN_POINTS : 0;
    const blackQueenBonus = state.queenOwner === 'black' ? TOWER_QUEEN_POINTS : 0;
    return {
      whiteCoins,
      blackCoins,
      whiteQueenBonus,
      blackQueenBonus,
      whiteTotal: whiteCoins + whiteQueenBonus,
      blackTotal: blackCoins + blackQueenBonus,
    };
  }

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
  const isTower = config.mode === 'tower';
  const pieces = isTower ? createTowerRack() : createInitialRack();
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
    playerPotted: isTower
      ? {
          white: { white: 0, black: 0 },
          black: { white: 0, black: 0 },
        }
      : undefined,
    pendingPenalty: null,
    pendingToss: null,
    extraTurns: isTower ? { white: 0, black: 0 } : undefined,
    queenOwner: null,
    queenPendingFor: null,
    queenCoverProgress: null,
    statusMessage: null,
    statusTone: 'neutral',
    result: null,
  };
}

function checkWinCondition(state: CarromGameState): CarromMatchResult | null {
  const whiteLeft = getRemainingCoins(state, 'white');
  const blackLeft = getRemainingCoins(state, 'black');

  if (state.config.mode === 'tower') {
    // Tower mode continues until the Queen is pocketed & covered AND all other coins are cleared
    const queenOnBoard = countCoinsOnBoard(state, 'queen') > 0;
    if (queenOnBoard || state.queenPendingFor !== null || whiteLeft > 0 || blackLeft > 0) {
      return null;
    }
    const scores = computeScoreBreakdown(state);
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

  if (whiteLeft > 0 && blackLeft > 0) {
    return null;
  }

  const scores = computeScoreBreakdown(state);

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

function resolveTowerShotOutcome(
  state: CarromGameState,
  pottedKinds: ReadonlyArray<PieceKind>,
): CarromShotSummary {
  const shooter = state.currentTurn;
  const opponent = getOppositeSide(shooter);
  const pp = ensureTowerPlayerPotted(state);
  const extraTurns = ensureExtraTurns(state);

  const strikerPotted = pottedKinds.includes('striker');
  const queenPotted = pottedKinds.includes('queen');
  const whitePottedCount = pottedKinds.filter((k) => k === 'white').length;
  const blackPottedCount = pottedKinds.filter((k) => k === 'black').length;
  const anyCoinPotted = whitePottedCount + blackPottedCount > 0;
  const shotPoints =
    whitePottedCount * TOWER_WHITE_POINTS + blackPottedCount * TOWER_BLACK_POINTS;

  // Credit shooter with every white & black coin they potted this shot
  pp[shooter].white += whitePottedCount;
  pp[shooter].black += blackPottedCount;

  let keepsTurn = false;
  let foul = false;
  let queenCoveredBy: PlayerSide | null = null;
  let queenReturned = false;
  let penaltyReturned: PlayerSide | null = null;
  let waitForPenaltyChoice = false;
  let message = '';
  let tone: CarromGameState['statusTone'] = 'neutral';

  const wasQueenPending = state.queenPendingFor === shooter;
  const prevCover = wasQueenPending
    ? state.queenCoverProgress ?? { white: false, black: false }
    : { white: false, black: false };

  if (strikerPotted) {
    foul = true;
    keepsTurn = false;
    tone = 'foul';

    // Return pending or just-potted Queen to center on a foul
    if (wasQueenPending || queenPotted) {
      placeRespawnedPiece(state.pieces, 'queen', 'queen');
      state.queenPendingFor = null;
      state.queenCoverProgress = null;
      queenReturned = true;
    }

    const canReturnWhite = pp[shooter].white >= 1;
    const canReturnTwoBlack = pp[shooter].black >= 2;

    if (canReturnWhite && canReturnTwoBlack) {
      // Player chooses between returning 1 White (10 pts) or 2 Black (10 pts)
      state.pendingPenalty = {
        side: shooter,
        canReturnWhite: true,
        canReturnTwoBlack: true,
        queenReturned,
      };
      waitForPenaltyChoice = true;
      message = queenReturned
        ? 'Foul (–10 pts)! Queen returned · Pick 1 White or 2 Black'
        : 'Foul (–10 pts)! Pick 1 White or 2 Black to return';
    } else if (canReturnWhite) {
      pp[shooter].white -= 1;
      placeRespawnedPiece(state.pieces, 'white', `w-foul-${state.shotCount}`);
      penaltyReturned = shooter;
      message = queenReturned
        ? 'Foul (–10 pts)! Queen & 1 White returned'
        : 'Foul (–10 pts)! 1 White coin returned to board';
    } else if (canReturnTwoBlack) {
      pp[shooter].black -= 2;
      placeRespawnedPiece(state.pieces, 'black', `b-foul-${state.shotCount}-a`);
      placeRespawnedPiece(state.pieces, 'black', `b-foul-${state.shotCount}-b`);
      penaltyReturned = shooter;
      message = queenReturned
        ? 'Foul (–10 pts)! Queen & 2 Black returned'
        : 'Foul (–10 pts)! 2 Black coins returned to board';
    } else {
      // Less than 10 pts of coins available -> keep coins, wait 2 rounds (opponent shoots twice back to back)
      extraTurns[opponent] += 1;
      message = queenReturned
        ? 'Foul (<10 pts)! Queen returned · Opponent gets 2 turns'
        : 'Foul (<10 pts)! Skip 2 rounds · Opponent gets 2 turns';
    }
  } else if (queenPotted) {
    const gotWhite = whitePottedCount > 0;
    const gotBlack = blackPottedCount > 0;
    if (gotWhite && gotBlack) {
      state.queenOwner = shooter;
      state.queenPendingFor = null;
      state.queenCoverProgress = null;
      queenCoveredBy = shooter;
      keepsTurn = true;
      tone = 'queen';
      message = `Queen covered (W+B)! +${TOWER_QUEEN_POINTS} pts · Shoot again`;
    } else {
      state.queenPendingFor = shooter;
      state.queenCoverProgress = { white: gotWhite, black: gotBlack };
      keepsTurn = true;
      tone = 'queen';
      if (gotWhite) {
        message = 'Queen potted! White covered — need 1 Black coin';
      } else if (gotBlack) {
        message = 'Queen potted! Black covered — need 1 White coin';
      } else {
        message = 'Queen potted! Cover with 1 White & 1 Black coin';
      }
    }
  } else if (wasQueenPending) {
    const needWhite = !prevCover.white;
    const needBlack = !prevCover.black;
    const madeProgress = (needWhite && whitePottedCount > 0) || (needBlack && blackPottedCount > 0);
    const hasWhite = prevCover.white || whitePottedCount > 0;
    const hasBlack = prevCover.black || blackPottedCount > 0;

    if (hasWhite && hasBlack) {
      state.queenOwner = shooter;
      state.queenPendingFor = null;
      state.queenCoverProgress = null;
      queenCoveredBy = shooter;
      keepsTurn = true;
      tone = 'queen';
      message = `Queen covered (W+B)! +${TOWER_QUEEN_POINTS} pts · Shoot again`;
    } else if (madeProgress) {
      state.queenCoverProgress = { white: hasWhite, black: hasBlack };
      keepsTurn = true;
      tone = 'queen';
      message = hasWhite
        ? `White cover done! Need 1 Black coin for Queen (+${TOWER_QUEEN_POINTS})`
        : `Black cover done! Need 1 White coin for Queen (+${TOWER_QUEEN_POINTS})`;
    } else {
      // Failed to cover the Queen: return it to center
      placeRespawnedPiece(state.pieces, 'queen', 'queen');
      state.queenPendingFor = null;
      state.queenCoverProgress = null;
      queenReturned = true;
      keepsTurn = false;
      tone = 'foul';
      message = 'Queen not covered (needs W+B) — returned to center';
    }
  } else if (anyCoinPotted) {
    keepsTurn = true;
    tone = 'good';
    const parts: string[] = [];
    if (whitePottedCount > 0) parts.push(`${whitePottedCount}W`);
    if (blackPottedCount > 0) parts.push(`${blackPottedCount}B`);
    message = `Scored +${shotPoints} pts (${parts.join(' + ')}) · Shoot again`;
  }

  // Sync pottedCounts with actual board absence so counts never drift
  state.pottedCounts.white = COINS_PER_PLAYER - countCoinsOnBoard(state, 'white');
  state.pottedCounts.black = COINS_PER_PLAYER - countCoinsOnBoard(state, 'black');

  // Remove any leftover striker before repositioning for the next turn
  state.pieces = state.pieces.filter((p) => p.kind !== 'striker');
  state.pottedThisShot = [];

  if (waitForPenaltyChoice) {
    state.turnPhase = 'penalty';
    state.statusMessage = message;
    state.statusTone = 'foul';
  } else {
    // Check if the match is finished
    const result = checkWinCondition(state);
    if (result) {
      state.result = result;
      state.turnPhase = 'gameover';
      state.statusMessage = result.reason;
      state.statusTone = result.winner === 'draw' ? 'neutral' : 'good';
    } else {
      // If shooter missed (no foul) and still owes a bonus back-to-back turn, keep shooting!
      let nextTurn: PlayerSide;
      if (keepsTurn) {
        nextTurn = shooter;
      } else if (!foul && extraTurns[shooter] > 0) {
        extraTurns[shooter] -= 1;
        nextTurn = shooter;
        message = message
          ? `${message} · Bonus turn (${shooter === 'white' ? state.config.whiteName : state.config.blackName})`
          : 'Bonus turn! Shoot again (opponent penalized)';
        tone = 'queen';
      } else {
        nextTurn = opponent;
      }

      if (!maybeTriggerTowerToss(state, nextTurn, message || undefined)) {
        state.currentTurn = nextTurn;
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
    }
  }

  return {
    pottedKinds: [...pottedKinds],
    strikerPotted,
    queenPotted,
    ownPottedCount: whitePottedCount + blackPottedCount,
    opponentPottedCount: 0,
    keepsTurn,
    foul,
    queenCoveredBy,
    queenReturned,
    penaltyReturned,
    message,
  };
}

/**
 * Resolves a pending Tower striker foul penalty when the fouling player chooses to return
 * either 1 White coin (10 pts) or 2 Black coins (10 pts) back to the board.
 */
export function applyTowerFoulChoice(
  state: CarromGameState,
  side: PlayerSide,
  choice: TowerFoulChoice,
): { ok: boolean; error?: string; message?: string } {
  if (state.config.mode !== 'tower' || state.turnPhase !== 'penalty' || !state.pendingPenalty) {
    return { ok: false, error: 'No penalty choice is currently pending.' };
  }
  if (state.pendingPenalty.side !== side) {
    return { ok: false, error: 'Only the fouling player can choose which coins to return.' };
  }

  const pp = ensureTowerPlayerPotted(state);
  if (choice === 'white') {
    if (pp[side].white < 1) {
      return { ok: false, error: 'You do not have a White coin to return.' };
    }
    pp[side].white -= 1;
    placeRespawnedPiece(state.pieces, 'white', `w-foul-${state.shotCount}-${state.pieces.length}`);
  } else if (choice === 'two-black') {
    if (pp[side].black < 2) {
      return { ok: false, error: 'You need at least 2 Black coins to return.' };
    }
    pp[side].black -= 2;
    placeRespawnedPiece(state.pieces, 'black', `b-foul-${state.shotCount}-a-${state.pieces.length}`);
    placeRespawnedPiece(state.pieces, 'black', `b-foul-${state.shotCount}-b-${state.pieces.length}`);
  } else {
    return { ok: false, error: 'Invalid foul return choice.' };
  }

  state.pendingPenalty = null;
  state.pottedCounts.white = COINS_PER_PLAYER - countCoinsOnBoard(state, 'white');
  state.pottedCounts.black = COINS_PER_PLAYER - countCoinsOnBoard(state, 'black');
  state.pieces = state.pieces.filter((p) => p.kind !== 'striker');

  const label = choice === 'white' ? '1 White coin (–10 pts)' : '2 Black coins (–10 pts)';
  const playerName = side === 'white' ? state.config.whiteName : state.config.blackName;
  const message = `${playerName} returned ${label}`;

  const result = checkWinCondition(state);
  if (result) {
    state.result = result;
    state.turnPhase = 'gameover';
    state.statusMessage = result.reason;
    state.statusTone = result.winner === 'draw' ? 'neutral' : 'good';
  } else {
    const nextTurn = getOppositeSide(side);
    if (!maybeTriggerTowerToss(state, nextTurn, message)) {
      state.currentTurn = nextTurn;
      state.strikerX = findNearestValidStrikerX(
        state.pieces,
        BOARD_CENTER,
        getBaselineY(state.currentTurn),
      );
      state.pieces.push(createStrikerPiece(state.strikerX, state.currentTurn));
      state.turnPhase = 'aiming';
      state.statusMessage = message;
      state.statusTone = 'foul';
    }
  }

  return { ok: true, message };
}

/**
 * Records a Heads/Tails call for a pending Tower coin toss and flips the coin.
 * Pass `flipResultOverride` in server-authoritative or unit-test contexts.
 */
export function callTowerCoinToss(
  state: CarromGameState,
  callerSide: PlayerSide,
  face: CoinFace,
  flipResultOverride?: CoinFace,
): { ok: boolean; error?: string; flipResult?: CoinFace; winner?: PlayerSide } {
  if (state.config.mode !== 'tower' || state.turnPhase !== 'toss' || !state.pendingToss) {
    return { ok: false, error: 'No coin toss is currently pending.' };
  }
  const toss = state.pendingToss;
  if (toss.stage !== 'calling') {
    return { ok: false, error: 'The coin has already been flipped.' };
  }
  if (face !== 'heads' && face !== 'tails') {
    return { ok: false, error: 'Choose Heads or Tails.' };
  }

  const oppositeSide = getOppositeSide(callerSide);
  const oppositeFace: CoinFace = face === 'heads' ? 'tails' : 'heads';
  const flipResult: CoinFace =
    flipResultOverride ?? (Math.random() < 0.5 ? 'heads' : 'tails');
  const winner: PlayerSide = flipResult === face ? callerSide : oppositeSide;

  toss.callerSide = callerSide;
  toss.calls =
    callerSide === 'white'
      ? { white: face, black: oppositeFace }
      : { white: oppositeFace, black: face };
  toss.flipResult = flipResult;
  toss.winner = winner;
  toss.stage = 'choose-supplier';

  const winnerName = winner === 'white' ? state.config.whiteName : state.config.blackName;
  state.statusMessage = `${flipResult === 'heads' ? 'Heads' : 'Tails'}! ${winnerName} wins the toss`;
  state.statusTone = 'queen';

  return { ok: true, flipResult, winner };
}

/**
 * Applies the toss winner's choice of who supplies the missing coin(s) to the Tower board.
 * If the loser lacks sufficient material, the winner supplies the coin(s) and gets 2 consecutive turns.
 */
export function applyTowerTossChoice(
  state: CarromGameState,
  actorSide: PlayerSide,
  choice: TowerTossSupplyChoice,
): {
  ok: boolean;
  error?: string;
  message?: string;
  penaltyTriggered?: boolean;
  forcedFallback?: boolean;
} {
  if (state.config.mode !== 'tower' || state.turnPhase !== 'toss' || !state.pendingToss) {
    return { ok: false, error: 'No coin toss is currently pending.' };
  }
  const toss = state.pendingToss;
  if (toss.stage !== 'choose-supplier' || !toss.winner) {
    return { ok: false, error: 'Flip the coin before choosing who supplies.' };
  }
  if (toss.winner !== actorSide) {
    return { ok: false, error: 'Only the toss winner can choose who supplies the coin(s).' };
  }
  if (choice !== 'self' && choice !== 'opponent') {
    return { ok: false, error: 'Invalid supply choice.' };
  }

  const pp = ensureTowerPlayerPotted(state);
  const extraTurns = ensureExtraTurns(state);
  const winner = toss.winner;
  const loser = getOppositeSide(winner);
  const winnerName = winner === 'white' ? state.config.whiteName : state.config.blackName;
  const loserName = loser === 'white' ? state.config.whiteName : state.config.blackName;
  const missing = toss.missing;
  const missingLabel = formatMissingCoinsLabel(missing);

  const canWinnerSupply = canSupplyTowerCoins(pp[winner], missing);
  const canLoserSupply = canSupplyTowerCoins(pp[loser], missing);

  let nextTurn: PlayerSide = toss.resumeTurn;
  let penaltyTriggered = false;
  let forcedFallback = false;
  let message = '';
  let tone: CarromGameState['statusTone'] = 'queen';

  const respawnFrom = (side: PlayerSide, color: 'white' | 'black', idx: number) => {
    pp[side][color] -= 1;
    placeRespawnedPiece(
      state.pieces,
      color,
      `${color[0]}-toss-${toss.tossId}-${idx}-${state.pieces.length}`,
    );
  };

  if (!canWinnerSupply && !canLoserSupply) {
    // Rare split-material edge case (missing W+B while one holds all 9W and the other holds all 9B)
    forcedFallback = true;
    missing.forEach((color, idx) => {
      const donor: PlayerSide = pp[winner][color] > 0 ? winner : loser;
      respawnFrom(donor, color, idx);
    });
    toss.chosenSupplier = choice === 'self' ? winner : loser;
    toss.actualSupplier = null;
    toss.forcedFallback = true;
    message = `Split supply: ${missingLabel} returned (1 from each player)`;
  } else if (choice === 'self') {
    if (!canWinnerSupply) {
      return { ok: false, error: 'You do not have the required coin(s) to supply.' };
    }
    missing.forEach((color, idx) => respawnFrom(winner, color, idx));
    toss.chosenSupplier = winner;
    toss.actualSupplier = winner;
    message = `${winnerName} supplied ${missingLabel} to the board`;
  } else if (canLoserSupply) {
    missing.forEach((color, idx) => respawnFrom(loser, color, idx));
    toss.chosenSupplier = loser;
    toss.actualSupplier = loser;
    message = `${loserName} supplied ${missingLabel} to the board`;
  } else {
    // Loser lacks sufficient material: winner supplies & loser sits out 2 rounds (winner shoots twice)
    missing.forEach((color, idx) => respawnFrom(winner, color, idx));
    extraTurns[winner] += 1;
    nextTurn = winner;
    penaltyTriggered = true;
    tone = 'foul';
    toss.chosenSupplier = loser;
    toss.actualSupplier = winner;
    toss.penaltyTriggered = true;
    if (state.queenPendingFor && state.queenPendingFor !== winner) {
      placeRespawnedPiece(state.pieces, 'queen', 'queen');
      state.queenPendingFor = null;
      state.queenCoverProgress = null;
    }
    message = `${loserName} lacked material · ${winnerName} supplied ${missingLabel} & gets 2 turns!`;
  }

  state.pendingToss = null;
  state.pottedCounts.white = COINS_PER_PLAYER - countCoinsOnBoard(state, 'white');
  state.pottedCounts.black = COINS_PER_PLAYER - countCoinsOnBoard(state, 'black');
  state.pieces = state.pieces.filter((p) => p.kind !== 'striker');

  state.currentTurn = nextTurn;
  state.strikerX = findNearestValidStrikerX(
    state.pieces,
    BOARD_CENTER,
    getBaselineY(state.currentTurn),
  );
  state.pieces.push(createStrikerPiece(state.strikerX, state.currentTurn));
  state.turnPhase = 'aiming';
  state.statusMessage = message;
  state.statusTone = tone;

  return { ok: true, message, penaltyTriggered, forcedFallback };
}

/**
 * Applies Carrom rules (Classic or Tower) once all moving pieces come to rest after a shot.
 * Mutates `state` in place and returns a summary describing everything that happened.
 */
export function resolveShotOutcome(
  state: CarromGameState,
  pottedKinds: ReadonlyArray<PieceKind>,
): CarromShotSummary {
  if (state.config.mode === 'tower') {
    return resolveTowerShotOutcome(state, pottedKinds);
  }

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
