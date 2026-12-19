import {
  COLOR_THEME,
  getOuterTrackIndex,
  isSafeProgress,
  MAX_PROGRESS,
  OUTER_PROGRESS_LIMIT,
  OUTER_TRACK,
} from './boardGeometry';
import type {
  AiDifficulty,
  LudoGameState,
  MoveResult,
  PlayerColor,
  PlayerConfig,
  PlayerStats,
  TokenState,
} from './types';

function emptyStats(): PlayerStats {
  return {
    captures: 0,
    capturedByOthers: 0,
    sixesRolled: 0,
    totalRolls: 0,
    movesMade: 0,
  };
}

export function createInitialTokens(colors: PlayerColor[]): TokenState[] {
  const tokens: TokenState[] = [];
  for (const color of colors) {
    for (let i = 0; i < 4; i++) {
      tokens.push({
        id: `${color}-${i}`,
        color,
        index: i,
        progress: -1,
      });
    }
  }
  return tokens;
}

function formatTurnLabel(name: string): string {
  return name.toLowerCase() === 'you' ? 'Your turn' : `${name}'s turn`;
}

function formatRollFirst(name: string): string {
  return name.toLowerCase() === 'you' ? 'You roll first!' : `${name} rolls first!`;
}

export function createInitialGameState(players: PlayerConfig[]): LudoGameState {
  if (players.length < 2 || players.length > 4) {
    throw new Error('Ludo requires between 2 and 4 players.');
  }

  const stats: Record<PlayerColor, PlayerStats> = {
    blue: emptyStats(),
    red: emptyStats(),
    green: emptyStats(),
    yellow: emptyStats(),
  };

  return {
    players,
    tokens: createInitialTokens(players.map((p) => p.color)),
    activePlayerIndex: 0,
    turnPhase: 'await_roll',
    diceValue: 1,
    consecutiveSixes: 0,
    lastRollWasForfeited: false,
    movableTokenIds: [],
    rankings: [],
    stats,
    lastEventMessage: formatRollFirst(players[0].name),
    lastEventKind: 'info',
    turnNumber: 1,
  };
}

/**
 * Creates a lively showcase board state for the title screen preview matching the reference screenshot.
 */
export function createShowcaseTokens(): TokenState[] {
  return [
    // Blue: 3 in base, 1 advanced near red arm
    { id: 'blue-0', color: 'blue', index: 0, progress: -1 },
    { id: 'blue-1', color: 'blue', index: 1, progress: -1 },
    { id: 'blue-2', color: 'blue', index: 2, progress: -1 },
    { id: 'blue-3', color: 'blue', index: 3, progress: 12 },
    // Red: 3 in base, 1 descending near home
    { id: 'red-0', color: 'red', index: 0, progress: -1 },
    { id: 'red-1', color: 'red', index: 1, progress: -1 },
    { id: 'red-2', color: 'red', index: 2, progress: -1 },
    { id: 'red-3', color: 'red', index: 3, progress: 4 },
    // Yellow: 3 in base, 1 sitting safely on top star square (6,2)
    { id: 'yellow-0', color: 'yellow', index: 0, progress: -1 },
    { id: 'yellow-1', color: 'yellow', index: 1, progress: -1 },
    { id: 'yellow-2', color: 'yellow', index: 2, progress: -1 },
    { id: 'yellow-3', color: 'yellow', index: 3, progress: 21 },
    // Green: 4 in base
    { id: 'green-0', color: 'green', index: 0, progress: -1 },
    { id: 'green-1', color: 'green', index: 1, progress: -1 },
    { id: 'green-2', color: 'green', index: 2, progress: -1 },
    { id: 'green-3', color: 'green', index: 3, progress: -1 },
  ];
}

export function getActivePlayer(state: LudoGameState): PlayerConfig {
  return state.players[state.activePlayerIndex];
}

export function getPlayerTokens(state: LudoGameState, color: PlayerColor): TokenState[] {
  return state.tokens.filter((t) => t.color === color);
}

export function getFinishedCount(state: LudoGameState, color: PlayerColor): number {
  return state.tokens.filter((t) => t.color === color && t.progress === MAX_PROGRESS).length;
}

export function getMovableTokenIds(state: LudoGameState, color: PlayerColor, diceValue: number): string[] {
  if (diceValue < 1 || diceValue > 6) {
    return [];
  }
  const movable: string[] = [];
  for (const token of state.tokens) {
    if (token.color !== color) continue;
    if (token.progress === MAX_PROGRESS) continue;
    if (token.progress === -1) {
      if (diceValue === 6) {
        movable.push(token.id);
      }
      continue;
    }
    if (token.progress + diceValue <= MAX_PROGRESS) {
      movable.push(token.id);
    }
  }
  return movable;
}

/**
 * Returns true when a player has 3 tokens finished, 1 token outside the home yard,
 * and 0 tokens left in the home yard (enabling full automation including rolls of 6).
 */
export function isSingleEndgameTokenMode(state: LudoGameState, color: PlayerColor): boolean {
  let finished = 0;
  let onBoard = 0;
  let inBase = 0;
  for (const token of state.tokens) {
    if (token.color !== color) continue;
    if (token.progress === MAX_PROGRESS) {
      finished += 1;
    } else if (token.progress === -1) {
      inBase += 1;
    } else {
      onBoard += 1;
    }
  }
  return finished === 3 && onBoard === 1 && inBase === 0;
}

/**
 * Returns the single token ID that should move automatically without manual selection,
 * or null when manual selection (or no move) should apply.
 *
 * Rules:
 * - Only applies during `await_move` when exactly 1 genuinely playable token exists.
 * - Tokens inside the home yard (-1) or already finished (MAX_PROGRESS) do not qualify.
 * - On a roll of 6, manual choice is preserved unless the player is in single-token
 *   endgame mode (3 finished, 1 on board, 0 in home yard).
 */
export function getAutoMoveTokenId(state: LudoGameState): string | null {
  if (state.turnPhase !== 'await_move' || state.movableTokenIds.length !== 1) {
    return null;
  }

  const activePlayer = getActivePlayer(state);
  if (!activePlayer) return null;

  const onlyId = state.movableTokenIds[0];
  const token = state.tokens.find((t) => t.id === onlyId && t.color === activePlayer.color);
  if (!token || token.progress < 0 || token.progress >= MAX_PROGRESS) {
    return null;
  }

  if (state.diceValue === 6 && !isSingleEndgameTokenMode(state, activePlayer.color)) {
    return null;
  }

  return onlyId;
}

export function findNextActivePlayerIndex(state: LudoGameState, fromIndex: number): number {
  const count = state.players.length;
  for (let offset = 1; offset <= count; offset++) {
    const idx = (fromIndex + offset) % count;
    const candidate = state.players[idx];
    if (!state.rankings.includes(candidate.color)) {
      return idx;
    }
  }
  return fromIndex;
}

export function rollDiceValue(rng: () => number = Math.random): number {
  return Math.floor(rng() * 6) + 1;
}

/**
 * Applies a dice roll result to the current game state (pure transition).
 * Call this after the dice tumble animation completes.
 */
export function applyDiceRoll(state: LudoGameState, diceValue: number): LudoGameState {
  if (state.turnPhase === 'finished') {
    return state;
  }

  const activePlayer = getActivePlayer(state);
  const color = activePlayer.color;
  const nextStats: Record<PlayerColor, PlayerStats> = {
    ...state.stats,
    [color]: {
      ...state.stats[color],
      totalRolls: state.stats[color].totalRolls + 1,
      sixesRolled: state.stats[color].sixesRolled + (diceValue === 6 ? 1 : 0),
    },
  };

  const nextSixes = diceValue === 6 ? state.consecutiveSixes + 1 : 0;

  // Classic triple-6 rule: rolling three 6s in a row forfeits the turn
  if (nextSixes >= 3) {
    const nextIdx = findNextActivePlayerIndex(state, state.activePlayerIndex);
    const nextPlayer = state.players[nextIdx];
    return {
      ...state,
      diceValue,
      consecutiveSixes: 0,
      lastRollWasForfeited: true,
      movableTokenIds: [],
      activePlayerIndex: nextIdx,
      turnPhase: 'await_roll',
      stats: nextStats,
      turnNumber: state.turnNumber + 1,
      lastEventMessage: `${activePlayer.name} rolled three 6s! Turn passed to ${nextPlayer.name}.`,
      lastEventKind: 'forfeit',
    };
  }

  const movableTokenIds = getMovableTokenIds(state, color, diceValue);

  if (movableTokenIds.length === 0) {
    const nextIdx = findNextActivePlayerIndex(state, state.activePlayerIndex);
    const nextPlayer = state.players[nextIdx];
    return {
      ...state,
      diceValue,
      consecutiveSixes: 0,
      lastRollWasForfeited: false,
      movableTokenIds: [],
      activePlayerIndex: nextIdx,
      turnPhase: 'await_roll',
      stats: nextStats,
      turnNumber: state.turnNumber + 1,
      lastEventMessage: `${activePlayer.name} rolled ${diceValue} — no moves. ${formatTurnLabel(nextPlayer.name)}.`,
      lastEventKind: 'roll',
    };
  }

  const nextState: LudoGameState = {
    ...state,
    diceValue,
    consecutiveSixes: nextSixes,
    lastRollWasForfeited: false,
    movableTokenIds,
    turnPhase: 'await_move',
    stats: nextStats,
    lastEventMessage: `${activePlayer.name} rolled ${diceValue}! Choose a ${COLOR_THEME[color].label.toLowerCase()} pin.`,
    lastEventKind: 'roll',
  };
  if (getAutoMoveTokenId(nextState)) {
    nextState.lastEventMessage = `${activePlayer.name} rolled ${diceValue}!`;
  }
  return nextState;
}

/**
 * Executes moving a valid token by the current diceValue (pure transition).
 */
export function applyTokenMove(state: LudoGameState, tokenId: string): MoveResult {
  if (state.turnPhase !== 'await_move' || !state.movableTokenIds.includes(tokenId)) {
    throw new Error(`Token ${tokenId} is not currently movable.`);
  }

  const activePlayer = getActivePlayer(state);
  const color = activePlayer.color;
  const diceValue = state.diceValue;
  const token = state.tokens.find((t) => t.id === tokenId);
  if (!token) {
    throw new Error(`Token ${tokenId} not found.`);
  }

  const fromProgress = token.progress;
  const toProgress = fromProgress === -1 ? 0 : fromProgress + diceValue;
  const pathSteps: number[] = [];
  if (fromProgress === -1) {
    pathSteps.push(0);
  } else {
    for (let step = fromProgress + 1; step <= toProgress; step++) {
      pathSteps.push(step);
    }
  }

  const reachedHome = toProgress === MAX_PROGRESS;
  const landedOnSafe = isSafeProgress(color, toProgress);
  const capturedTokenIds: string[] = [];

  // Clone tokens and update position + check captures on non-safe outer squares
  const destOuterIdx = getOuterTrackIndex(color, toProgress);
  const nextTokens = state.tokens.map((t) => {
    if (t.id === tokenId) {
      return { ...t, progress: toProgress };
    }
    if (
      destOuterIdx !== null &&
      !landedOnSafe &&
      t.color !== color &&
      t.progress >= 0 &&
      t.progress <= OUTER_PROGRESS_LIMIT
    ) {
      const otherOuterIdx = getOuterTrackIndex(t.color, t.progress);
      if (otherOuterIdx === destOuterIdx) {
        capturedTokenIds.push(t.id);
        return { ...t, progress: -1 };
      }
    }
    return t;
  });

  // Update stats
  const nextStats: Record<PlayerColor, PlayerStats> = {
    blue: { ...state.stats.blue },
    red: { ...state.stats.red },
    green: { ...state.stats.green },
    yellow: { ...state.stats.yellow },
  };
  nextStats[color].movesMade += 1;
  if (capturedTokenIds.length > 0) {
    nextStats[color].captures += capturedTokenIds.length;
    for (const capturedId of capturedTokenIds) {
      const capturedToken = state.tokens.find((t) => t.id === capturedId);
      if (capturedToken) {
        nextStats[capturedToken.color].capturedByOthers += 1;
      }
    }
  }

  // Check if player just finished all 4 tokens
  const finishedTokensNow = nextTokens.filter((t) => t.color === color && t.progress === MAX_PROGRESS).length;
  const playerFinished = finishedTokensNow === 4 && !state.rankings.includes(color);
  const nextRankings = playerFinished ? [...state.rankings, color] : [...state.rankings];

  // Game ends when winner finishes and only 1 unfinished player remains (or in 2p when 1st finishes)
  const remainingPlayers = state.players.filter((p) => !nextRankings.includes(p.color));
  const gameEnded = remainingPlayers.length <= 1;

  if (gameEnded && remainingPlayers.length === 1) {
    nextRankings.push(remainingPlayers[0].color);
  }

  const bonusTurn = !gameEnded && !playerFinished && (diceValue === 6 || capturedTokenIds.length > 0 || reachedHome);

  let nextActiveIndex = state.activePlayerIndex;
  let nextTurnNumber = state.turnNumber;
  let nextConsecutiveSixes = state.consecutiveSixes;

  if (gameEnded) {
    nextConsecutiveSixes = 0;
  } else if (bonusTurn) {
    // Keep same player! Reset consecutiveSixes unless earned by rolling a 6
    if (diceValue !== 6) {
      nextConsecutiveSixes = 0;
    }
  } else {
    const tempState: LudoGameState = { ...state, rankings: nextRankings };
    nextActiveIndex = findNextActivePlayerIndex(tempState, state.activePlayerIndex);
    nextTurnNumber += 1;
    nextConsecutiveSixes = 0;
  }

  const nextPlayer = state.players[nextActiveIndex];
  let lastEventMessage = `${activePlayer.name} moved a pin.`;
  let lastEventKind: LudoGameState['lastEventKind'] = 'info';

  if (gameEnded) {
    const winner = state.players.find((p) => p.color === nextRankings[0]) ?? activePlayer;
    lastEventMessage = `${winner.name} wins the match!`;
    lastEventKind = 'win';
  } else if (playerFinished) {
    lastEventMessage = `${activePlayer.name} brought all 4 pins home!`;
    lastEventKind = 'home';
  } else if (capturedTokenIds.length > 0) {
    lastEventMessage = `${activePlayer.name} captured ${capturedTokenIds.length > 1 ? `${capturedTokenIds.length} pins` : 'a pin'}! Roll again.`;
    lastEventKind = 'capture';
  } else if (reachedHome) {
    lastEventMessage = `${activePlayer.name} reached home! Roll again.`;
    lastEventKind = 'home';
  } else if (fromProgress === -1) {
    lastEventMessage = `${activePlayer.name} unlocked a pin! Roll again.`;
    lastEventKind = 'unlock';
  } else if (landedOnSafe && toProgress <= OUTER_PROGRESS_LIMIT) {
    lastEventMessage = `${activePlayer.name} landed on a safe star.${bonusTurn ? ' Roll again!' : ` ${formatTurnLabel(nextPlayer.name)}.`}`;
    lastEventKind = 'safe';
  } else if (bonusTurn) {
    lastEventMessage = `${activePlayer.name} gets a bonus roll!`;
    lastEventKind = 'roll';
  } else {
    lastEventMessage = `${formatTurnLabel(nextPlayer.name)} to roll.`;
    lastEventKind = 'info';
  }

  const nextState: LudoGameState = {
    ...state,
    tokens: nextTokens,
    activePlayerIndex: nextActiveIndex,
    turnPhase: gameEnded ? 'finished' : 'await_roll',
    consecutiveSixes: nextConsecutiveSixes,
    lastRollWasForfeited: false,
    movableTokenIds: [],
    rankings: nextRankings,
    stats: nextStats,
    lastEventMessage,
    lastEventKind,
    turnNumber: nextTurnNumber,
  };

  return {
    nextState,
    tokenId,
    fromProgress,
    toProgress,
    pathSteps,
    capturedTokenIds,
    reachedHome,
    landedOnSafe,
    bonusTurn,
    playerFinished,
    gameEnded,
  };
}

/**
 * Counts how many opponent tokens are within 1..6 steps behind the given outer track index.
 */
function countThreateningOpponents(state: LudoGameState, color: PlayerColor, outerIdx: number): number {
  const trackLen = OUTER_TRACK.length;
  let threats = 0;
  for (const token of state.tokens) {
    if (token.color === color) continue;
    if (token.progress < 0 || token.progress > OUTER_PROGRESS_LIMIT) continue;
    const otherIdx = getOuterTrackIndex(token.color, token.progress);
    if (otherIdx === null) continue;
    const dist = (outerIdx - otherIdx + trackLen) % trackLen;
    if (dist >= 1 && dist <= 6) {
      threats += 1;
    }
  }
  return threats;
}

/**
 * Algorithmic AI move chooser supporting easy, medium, and hard difficulty.
 */
export function chooseAiMove(
  state: LudoGameState,
  difficulty: AiDifficulty = 'medium',
  rng: () => number = Math.random,
): string | null {
  const movable = state.movableTokenIds;
  if (movable.length === 0) return null;
  if (movable.length === 1) return movable[0];

  if (difficulty === 'easy' && rng() < 0.55) {
    return movable[Math.floor(rng() * movable.length)];
  }

  const activePlayer = getActivePlayer(state);
  const color = activePlayer.color;

  let bestId = movable[0];
  let bestScore = -Infinity;

  for (const tokenId of movable) {
    const token = state.tokens.find((t) => t.id === tokenId);
    if (!token) continue;

    const fromProgress = token.progress;
    const toProgress = fromProgress === -1 ? 0 : fromProgress + state.diceValue;
    const destOuterIdx = getOuterTrackIndex(color, toProgress);
    const currOuterIdx = getOuterTrackIndex(color, fromProgress);
    const safeDest = isSafeProgress(color, toProgress);
    const safeCurr = isSafeProgress(color, fromProgress);

    let score = 0;

    // Prioritize reaching home
    if (toProgress === MAX_PROGRESS) {
      score += difficulty === 'hard' ? 140 : 110;
    }

    // Prioritize entering safe home stretch
    if (fromProgress <= OUTER_PROGRESS_LIMIT && toProgress > OUTER_PROGRESS_LIMIT && toProgress < MAX_PROGRESS) {
      score += 55;
    }

    // Prioritize unlocking a token from base
    if (fromProgress === -1) {
      const activeOut = state.tokens.filter(
        (t) => t.color === color && t.progress >= 0 && t.progress < MAX_PROGRESS,
      ).length;
      score += activeOut === 0 ? 105 : 62;
    }

    // Prioritize capturing opponents!
    if (destOuterIdx !== null && !safeDest) {
      const canCapture = state.tokens.some((t) => {
        if (t.color === color || t.progress < 0 || t.progress > OUTER_PROGRESS_LIMIT) return false;
        return getOuterTrackIndex(t.color, t.progress) === destOuterIdx;
      });
      if (canCapture) {
        score += difficulty === 'hard' ? 130 : 95;
      }
    }

    // Safe star bonuses
    if (safeDest && !safeCurr && toProgress <= OUTER_PROGRESS_LIMIT) {
      score += 36;
    }

    // Threat evaluation (stronger on hard)
    if (difficulty !== 'easy') {
      const dangerWeight = difficulty === 'hard' ? 18 : 9;
      if (currOuterIdx !== null && !safeCurr) {
        const currentThreats = countThreateningOpponents(state, color, currOuterIdx);
        score += currentThreats * dangerWeight; // escaping danger is good
      }
      if (destOuterIdx !== null && !safeDest) {
        const newThreats = countThreateningOpponents(state, color, destOuterIdx);
        score -= newThreats * dangerWeight;
      }
    }

    // Mild preference for advancing the leading pin slightly
    score += toProgress * (difficulty === 'hard' ? 0.65 : 0.35);

    // Small random jitter so bots feel natural
    score += rng() * (difficulty === 'hard' ? 2 : 6);

    if (score > bestScore) {
      bestScore = score;
      bestId = tokenId;
    }
  }

  return bestId;
}

/**
 * Computes full final standings sorted by finished order first, then total progress.
 */
export function getFinalStandings(state: LudoGameState): Array<{
  rank: number;
  player: PlayerConfig;
  finishedCount: number;
  totalProgress: number;
  stats: PlayerStats;
}> {
  const rankMap = new Map<PlayerColor, number>();
  state.rankings.forEach((c, idx) => rankMap.set(c, idx));

  return state.players
    .map((player) => {
      const tokens = state.tokens.filter((t) => t.color === player.color);
      const finishedCount = tokens.filter((t) => t.progress === MAX_PROGRESS).length;
      const totalProgress = tokens.reduce((acc, t) => acc + Math.max(0, t.progress), 0);
      return {
        player,
        finishedCount,
        totalProgress,
        stats: state.stats[player.color],
        rankIdx: rankMap.get(player.color) ?? 999,
      };
    })
    .sort((a, b) => {
      if (a.rankIdx !== b.rankIdx) return a.rankIdx - b.rankIdx;
      if (a.finishedCount !== b.finishedCount) return b.finishedCount - a.finishedCount;
      return b.totalProgress - a.totalProgress;
    })
    .map((entry, idx) => ({
      rank: idx + 1,
      player: entry.player,
      finishedCount: entry.finishedCount,
      totalProgress: entry.totalProgress,
      stats: entry.stats,
    }));
}
