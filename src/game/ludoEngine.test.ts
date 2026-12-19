import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BASE_SLOTS,
  getOuterTrackIndex,
  getTokenBoardPosition,
  isSafeProgress,
  MAX_PROGRESS,
  OUTER_TRACK,
  SAFE_OUTER_INDICES,
  START_INDEX,
} from './boardGeometry';
import {
  applyDiceRoll,
  applyTokenMove,
  chooseAiMove,
  createInitialGameState,
  getAutoMoveTokenId,
  getFinalStandings,
  getMovableTokenIds,
  isSingleEndgameTokenMode,
} from './ludoEngine';
import { buildPlayersForMatch } from './presets';

test('board geometry defines a 52-cell outer loop and 8 safe squares', () => {
  assert.equal(OUTER_TRACK.length, 52);
  assert.equal(SAFE_OUTER_INDICES.size, 8);

  // Every outer track coordinate should be inside the 15x15 grid
  for (const cell of OUTER_TRACK) {
    assert.ok(cell.col >= 0 && cell.col <= 14, `col out of range: ${cell.col}`);
    assert.ok(cell.row >= 0 && cell.row <= 14, `row out of range: ${cell.row}`);
  }

  // Unique coordinates along outer track
  const unique = new Set(OUTER_TRACK.map((c) => `${c.col},${c.row}`));
  assert.equal(unique.size, 52);

  // Each color start index must be a safe square
  for (const color of ['blue', 'red', 'green', 'yellow'] as const) {
    assert.ok(SAFE_OUTER_INDICES.has(START_INDEX[color]));
    assert.equal(isSafeProgress(color, 0), true);
    assert.equal(isSafeProgress(color, 8), true);
    assert.equal(BASE_SLOTS[color].length, 4);
  }
});

test('token progress maps accurately from base to home goal', () => {
  assert.equal(getOuterTrackIndex('blue', -1), null);
  assert.equal(getOuterTrackIndex('blue', 0), 0);
  assert.equal(getOuterTrackIndex('red', 0), 13);
  assert.equal(getOuterTrackIndex('green', 0), 26);
  assert.equal(getOuterTrackIndex('yellow', 0), 39);
  assert.equal(getOuterTrackIndex('blue', 51), null);
  assert.equal(getOuterTrackIndex('blue', MAX_PROGRESS), null);

  const blueBase = getTokenBoardPosition('blue', 0, -1);
  assert.equal(blueBase.x, 2);
  assert.equal(blueBase.y, 2);

  const blueStart = getTokenBoardPosition('blue', 0, 0);
  assert.equal(blueStart.x, 1.5);
  assert.equal(blueStart.y, 6.5);
});

test('only rolling a 6 unlocks a token from home base', () => {
  const players = buildPlayersForMatch('computer', 2, 'Alice', { preferredColor: 'blue' });
  const state = createInitialGameState(players);

  assert.deepEqual(getMovableTokenIds(state, 'blue', 5), []);
  assert.equal(getMovableTokenIds(state, 'blue', 6).length, 4);

  const afterNonSix = applyDiceRoll(state, 3);
  assert.equal(afterNonSix.activePlayerIndex, 1);
  assert.equal(afterNonSix.turnPhase, 'await_roll');

  const afterSix = applyDiceRoll(state, 6);
  assert.equal(afterSix.activePlayerIndex, 0);
  assert.equal(afterSix.turnPhase, 'await_move');
  assert.equal(afterSix.movableTokenIds.length, 4);

  const move = applyTokenMove(afterSix, 'blue-0');
  assert.equal(move.fromProgress, -1);
  assert.equal(move.toProgress, 0);
  assert.equal(move.bonusTurn, true);
  assert.equal(move.nextState.activePlayerIndex, 0);
});

test('capturing an opponent on a non-safe square sends them back to base and grants a bonus turn', () => {
  const players = buildPlayersForMatch('computer', 2, 'Alice', { preferredColor: 'blue' });
  let state = createInitialGameState(players);

  // Place Blue at progress 10 (outer 10) and Green at progress 38 (outer (26+38)%52 = 12)
  state = {
    ...state,
    tokens: state.tokens.map((t) => {
      if (t.id === 'blue-0') return { ...t, progress: 10 };
      if (t.id === 'green-0') return { ...t, progress: 38 };
      return t;
    }),
  };

  assert.equal(getOuterTrackIndex('blue', 12), 12);
  assert.equal(getOuterTrackIndex('green', 38), 12);
  assert.equal(isSafeProgress('blue', 12), false);

  const rolled = applyDiceRoll(state, 2);
  const move = applyTokenMove(rolled, 'blue-0');

  assert.deepEqual(move.capturedTokenIds, ['green-0']);
  assert.equal(move.bonusTurn, true);
  const greenToken = move.nextState.tokens.find((t) => t.id === 'green-0');
  assert.equal(greenToken?.progress, -1);
  assert.equal(move.nextState.stats.blue.captures, 1);
  assert.equal(move.nextState.stats.green.capturedByOthers, 1);
});

test('safe star squares protect opponent tokens from capture', () => {
  const players = buildPlayersForMatch('computer', 2, 'Alice', { preferredColor: 'blue' });
  let state = createInitialGameState(players);

  // Outer index 8 is a safe star square!
  // Blue reaches 8 with progress 8; Green reaches 8 with progress 34 ((26+34)%52 = 8)
  state = {
    ...state,
    tokens: state.tokens.map((t) => {
      if (t.id === 'blue-0') return { ...t, progress: 5 };
      if (t.id === 'green-0') return { ...t, progress: 34 };
      return t;
    }),
  };

  const rolled = applyDiceRoll(state, 3);
  const move = applyTokenMove(rolled, 'blue-0');

  assert.deepEqual(move.capturedTokenIds, []);
  assert.equal(move.landedOnSafe, true);
  const greenToken = move.nextState.tokens.find((t) => t.id === 'green-0');
  assert.equal(greenToken?.progress, 34);
});

test('rolling three consecutive sixes forfeits the turn', () => {
  const players = buildPlayersForMatch('computer', 2, 'Alice', { preferredColor: 'blue' });
  let state = createInitialGameState(players);

  state = applyDiceRoll(state, 6);
  state = applyTokenMove(state, 'blue-0').nextState;
  assert.equal(state.consecutiveSixes, 1);

  state = applyDiceRoll(state, 6);
  state = applyTokenMove(state, 'blue-0').nextState;
  assert.equal(state.consecutiveSixes, 2);

  state = applyDiceRoll(state, 6);
  assert.equal(state.lastRollWasForfeited, true);
  assert.equal(state.activePlayerIndex, 1);
  assert.equal(state.consecutiveSixes, 0);
});

test('exact roll is required to enter center home and finishing all 4 tokens ends a 2-player game', () => {
  const players = buildPlayersForMatch('computer', 2, 'Alice', { preferredColor: 'blue' });
  let state = createInitialGameState(players);

  state = {
    ...state,
    tokens: state.tokens.map((t) => {
      if (t.color === 'blue' && t.index < 3) return { ...t, progress: MAX_PROGRESS };
      if (t.id === 'blue-3') return { ...t, progress: 54 };
      return t;
    }),
  };

  // Rolling 3 overshoots 56 -> not movable
  assert.deepEqual(getMovableTokenIds(state, 'blue', 3), []);

  // Rolling 2 hits exactly 56 -> finishes game!
  const rolled = applyDiceRoll(state, 2);
  const move = applyTokenMove(rolled, 'blue-3');

  assert.equal(move.reachedHome, true);
  assert.equal(move.playerFinished, true);
  assert.equal(move.gameEnded, true);
  assert.equal(move.nextState.turnPhase, 'finished');
  assert.deepEqual(move.nextState.rankings, ['blue', 'green']);

  const standings = getFinalStandings(move.nextState);
  assert.equal(standings[0].rank, 1);
  assert.equal(standings[0].player.color, 'blue');
  assert.equal(standings[0].finishedCount, 4);
});

test('AI prefers capturing an opponent over an ordinary move on medium/hard difficulty', () => {
  const players = buildPlayersForMatch('computer', 2, 'Alice');
  let state = createInitialGameState(players);

  state = {
    ...state,
    tokens: state.tokens.map((t) => {
      if (t.id === 'blue-0') return { ...t, progress: 10 }; // rolling 2 hits outer 12 (captures green-0)
      if (t.id === 'blue-1') return { ...t, progress: 20 }; // ordinary move
      if (t.id === 'green-0') return { ...t, progress: 38 }; // sits at outer 12
      return t;
    }),
  };

  const rolled = applyDiceRoll(state, 2);
  const choice = chooseAiMove(rolled, 'hard', () => 0.1);
  assert.equal(choice, 'blue-0');
});

test('AI players are named Computer 1..3 and player gets preferred color in Vs AI mode', () => {
  const players = buildPlayersForMatch('computer', 4, 'Alice', { preferredColor: 'red' });
  assert.equal(players[0].name, 'Alice');
  assert.equal(players[0].color, 'red');
  assert.equal(players[0].isBot, false);

  assert.equal(players[1].name, 'Computer 1');
  assert.equal(players[2].name, 'Computer 2');
  assert.equal(players[3].name, 'Computer 3');
  assert.ok(players.slice(1).every((p) => p.isBot));

  const uniqueColors = new Set(players.map((p) => p.color));
  assert.equal(uniqueColors.size, 4);
});

test('Local and Room modes assign unique randomized colors ignoring preferredColor', () => {
  const localA = buildPlayersForMatch('local', 4, 'Alice', {
    preferredColor: 'red',
    rng: () => 0.0,
  });
  const localB = buildPlayersForMatch('local', 4, 'Alice', {
    preferredColor: 'red',
    rng: () => 0.99,
  });

  assert.equal(new Set(localA.map((p) => p.color)).size, 4);
  assert.equal(new Set(localB.map((p) => p.color)).size, 4);
  assert.notEqual(
    localA.map((p) => p.color).join(','),
    localB.map((p) => p.color).join(','),
  );

  const roomPlayers = buildPlayersForMatch('room', 3, 'Host', {
    preferredColor: 'yellow',
    rng: () => 0.25,
  });
  assert.equal(new Set(roomPlayers.map((p) => p.color)).size, 3);
  assert.equal(roomPlayers[1].name, 'Computer 1');
  assert.equal(roomPlayers[2].name, 'Computer 2');
});

test('Local mode supports match-only custom names and avatars with fallback names and randomized colors', () => {
  const players = buildPlayersForMatch('local', 3, 'Alex', {
    rng: () => 0.4,
    localParticipants: [
      { name: 'Alex', avatarId: 'fox', avatarUrl: 'data:image/jpeg;base64,p1' },
      { name: 'Maya', avatarId: 'cat' },
      { name: '   ', avatarId: 'crown' },
    ],
  });

  assert.equal(players.length, 3);
  assert.equal(new Set(players.map((p) => p.color)).size, 3);
  assert.ok(players.every((p) => !p.isBot));

  assert.equal(players[0].name, 'Alex');
  assert.equal(players[0].avatarId, 'fox');
  assert.equal(players[0].avatarUrl, 'data:image/jpeg;base64,p1');
  assert.equal(players[0].regionLabel, 'You');

  assert.equal(players[1].name, 'Maya');
  assert.equal(players[1].avatarId, 'cat');
  assert.equal(players[1].regionLabel, 'Local');

  // Blank friend name falls back cleanly to "Player 3"
  assert.equal(players[2].name, 'Player 3');
  assert.equal(players[2].avatarId, 'crown');
});

test('smart auto-move triggers for a single playable token on non-6 rolls across all 4 colors', () => {
  const players = buildPlayersForMatch('computer', 4, 'Alice', { preferredColor: 'blue' });
  const baseState = createInitialGameState(players);

  for (let playerIdx = 0; playerIdx < 4; playerIdx++) {
    const color = players[playerIdx].color;
    const oneOut = {
      ...baseState,
      activePlayerIndex: playerIdx,
      tokens: baseState.tokens.map((t) =>
        t.id === `${color}-0` ? { ...t, progress: 5 } : t,
      ),
    };

    for (const die of [1, 2, 3, 4, 5]) {
      const rolled = applyDiceRoll(oneOut, die);
      assert.equal(rolled.turnPhase, 'await_move');
      assert.equal(
        getAutoMoveTokenId(rolled),
        `${color}-0`,
        `Expected auto-move for ${color} on roll ${die}`,
      );
      assert.equal(rolled.lastEventMessage.includes('Choose a'), false);
    }
  }
});

test('smart auto-move preserves manual choice on a 6 when another token is in home yard', () => {
  const players = buildPlayersForMatch('computer', 2, 'Alice', { preferredColor: 'red' });
  let state = createInitialGameState(players);

  // 1 token on board, 3 tokens still in home yard
  state = {
    ...state,
    tokens: state.tokens.map((t) =>
      t.id === 'red-0' ? { ...t, progress: 8 } : t,
    ),
  };

  const rolledSix = applyDiceRoll(state, 6);
  assert.equal(rolledSix.turnPhase, 'await_move');
  assert.equal(rolledSix.movableTokenIds.length, 4);
  assert.equal(getAutoMoveTokenId(rolledSix), null);

  // Also preserves manual choice when the on-board token is blocked and only base tokens can move
  const blockedOnBoard = {
    ...state,
    tokens: state.tokens.map((t) =>
      t.id === 'red-0' ? { ...t, progress: 54 } : t,
    ),
  };
  const rolledSixBlocked = applyDiceRoll(blockedOnBoard, 6);
  assert.equal(getAutoMoveTokenId(rolledSixBlocked), null);

  // Also preserves manual choice with 2 finished, 1 blocked on board, and 1 in base
  const singleInBaseBlocked = {
    ...state,
    tokens: state.tokens.map((t) => {
      if (t.id === 'red-0') return { ...t, progress: 54 };
      if (t.id === 'red-1') return { ...t, progress: MAX_PROGRESS };
      if (t.id === 'red-2') return { ...t, progress: MAX_PROGRESS };
      return t; // red-3 remains in base (-1)
    }),
  };
  const rolledSixSingleBase = applyDiceRoll(singleInBaseBlocked, 6);
  assert.deepEqual(rolledSixSingleBase.movableTokenIds, ['red-3']);
  assert.equal(getAutoMoveTokenId(rolledSixSingleBase), null);
});

test('smart auto-move is disabled with two or more playable tokens on the board', () => {
  const players = buildPlayersForMatch('computer', 2, 'Alice', { preferredColor: 'blue' });
  const state = {
    ...createInitialGameState(players),
    tokens: createInitialGameState(players).tokens.map((t) => {
      if (t.id === 'blue-0') return { ...t, progress: 4 };
      if (t.id === 'blue-1') return { ...t, progress: 12 };
      return t;
    }),
  };

  for (const die of [1, 2, 3, 4, 5, 6]) {
    const rolled = applyDiceRoll(state, die);
    assert.equal(getAutoMoveTokenId(rolled), null, `Expected manual choice for roll ${die}`);
  }
});

test('smart auto-move dynamically activates after capture or home arrival', () => {
  const players = buildPlayersForMatch('computer', 2, 'Alice', { preferredColor: 'blue' });

  // Scenario A: Blue has 2 tokens out; Green captures one -> Blue drops to 1 out
  let captureScenario = createInitialGameState(players);
  captureScenario = {
    ...captureScenario,
    activePlayerIndex: 1, // Green's turn
    tokens: captureScenario.tokens.map((t) => {
      if (t.id === 'blue-0') return { ...t, progress: 12 }; // outer 12 (non-safe)
      if (t.id === 'blue-1') return { ...t, progress: 20 };
      if (t.id === 'green-0') return { ...t, progress: 36 }; // outer (26+36)%52 = 10 -> rolling 2 hits 12
      return t;
    }),
  };
  // Before capture, if Blue rolled 3, manual choice would be required
  assert.equal(getAutoMoveTokenId(applyDiceRoll({ ...captureScenario, activePlayerIndex: 0 }, 3)), null);

  // Green captures blue-0, then Blue's turn returns after Green's bonus non-6 roll
  const greenRoll = applyDiceRoll(captureScenario, 2);
  const afterCapture = applyTokenMove(greenRoll, 'green-0').nextState;
  assert.equal(afterCapture.tokens.find((t) => t.id === 'blue-0')?.progress, -1);
  const blueTurnAfterCapture = { ...afterCapture, activePlayerIndex: 0, turnPhase: 'await_roll' as const };
  const blueRollAfterCapture = applyDiceRoll(blueTurnAfterCapture, 4);
  assert.equal(getAutoMoveTokenId(blueRollAfterCapture), 'blue-1');

  // Scenario B: Blue has 2 tokens out; one reaches home -> only 1 remains outside
  let homeScenario = createInitialGameState(players);
  homeScenario = {
    ...homeScenario,
    tokens: homeScenario.tokens.map((t) => {
      if (t.id === 'blue-0') return { ...t, progress: 54 };
      if (t.id === 'blue-1') return { ...t, progress: 15 };
      return t;
    }),
  };
  assert.equal(getAutoMoveTokenId(applyDiceRoll(homeScenario, 1)), null);

  const finishMove = applyTokenMove(applyDiceRoll(homeScenario, 2), 'blue-0');
  assert.equal(finishMove.reachedHome, true);
  assert.equal(finishMove.bonusTurn, true);
  const blueBonusRoll = applyDiceRoll(finishMove.nextState, 3);
  assert.equal(getAutoMoveTokenId(blueBonusRoll), 'blue-1');
});

test('smart auto-move enables full automation (including 6) in single-token endgame mode', () => {
  const players = buildPlayersForMatch('computer', 2, 'Alice', { preferredColor: 'yellow' });
  const base = createInitialGameState(players);

  const endgameState = {
    ...base,
    tokens: base.tokens.map((t) => {
      if (t.color === 'yellow' && t.index < 3) return { ...t, progress: MAX_PROGRESS };
      if (t.id === 'yellow-3') return { ...t, progress: 40 };
      return t;
    }),
  };

  assert.equal(isSingleEndgameTokenMode(endgameState, 'yellow'), true);

  // Non-6 rolls auto-move
  assert.equal(getAutoMoveTokenId(applyDiceRoll(endgameState, 4)), 'yellow-3');

  // 6 also auto-moves in endgame single-token mode
  const rollSix = applyDiceRoll(endgameState, 6);
  assert.equal(getAutoMoveTokenId(rollSix), 'yellow-3');

  // Move executes properly and grants bonus turn on 6
  const sixMove = applyTokenMove(rollSix, 'yellow-3');
  assert.equal(sixMove.toProgress, 46);
  assert.equal(sixMove.bonusTurn, true);

  // Exact roll requirement preserved when overshooting home (54 + 6 > 56)
  const nearHome = {
    ...endgameState,
    tokens: endgameState.tokens.map((t) =>
      t.id === 'yellow-3' ? { ...t, progress: 54 } : t,
    ),
  };
  const overshootSix = applyDiceRoll(nearHome, 6);
  assert.equal(overshootSix.turnPhase, 'await_roll');
  assert.equal(overshootSix.activePlayerIndex, 1);
  assert.equal(getAutoMoveTokenId(overshootSix), null);

  // Rolling exact 2 finishes the final token and wins normally
  const winningRoll = applyDiceRoll(nearHome, 2);
  assert.equal(getAutoMoveTokenId(winningRoll), 'yellow-3');
  const winningMove = applyTokenMove(winningRoll, 'yellow-3');
  assert.equal(winningMove.gameEnded, true);
  assert.equal(winningMove.nextState.turnPhase, 'finished');
  assert.equal(getAutoMoveTokenId(winningMove.nextState), null);

  // Triple-6 forfeit rule remains intact in endgame mode
  const twoSixes = { ...endgameState, consecutiveSixes: 2 };
  const thirdSix = applyDiceRoll(twoSixes, 6);
  assert.equal(thirdSix.lastRollWasForfeited, true);
  assert.equal(thirdSix.activePlayerIndex, 1);
  assert.equal(getAutoMoveTokenId(thirdSix), null);
});
