import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createNewPoolGame,
  evaluatePoolShot,
  isLegalFirstContact,
  resignPoolGame,
} from './poolRules';
import {
  CUE_BALL_ID,
  EIGHT_BALL_ID,
  type PoolBall,
  type PoolShotTelemetry,
} from './poolTypes';

function makeTelemetry(overrides: Partial<PoolShotTelemetry> = {}): PoolShotTelemetry {
  return {
    firstContactBallId: null,
    railContacts: [],
    objectBallsHitRail: [],
    postContactRailHit: false,
    pocketedBallIds: [],
    cueScratch: false,
    maxBallSpeed: 400,
    ticks: 90,
    settled: true,
    events: [],
    ...overrides,
  };
}

function makeSparseBalls(pocketedIds: number[] = []): PoolBall[] {
  const ids = [CUE_BALL_ID, 1, 2, 3, 4, 5, 6, 7, EIGHT_BALL_ID, 9, 10, 11, 12, 13, 14, 15];
  return ids.map((id, i) => ({
    id,
    x: 120 + (i % 8) * 60,
    y: 160 + Math.floor(i / 8) * 80,
    vx: 0,
    vy: 0,
    pocketed: pocketedIds.includes(id),
  }));
}

test('open table assigns group after first legal non-break pocket and keeps shooter turn', () => {
  const base = {
    ...createNewPoolGame({ mode: 'local', p1Name: 'Alice', p2Name: 'Bob' }),
    isBreakShot: false,
    ballInHand: 'none' as const,
  };
  const pre = makeSparseBalls();
  const post = makeSparseBalls([3]);

  const { nextState, summary } = evaluatePoolShot(
    base,
    pre,
    post,
    makeTelemetry({ firstContactBallId: 3, pocketedBallIds: [3], postContactRailHit: true }),
  );

  assert.equal(summary.foul, false);
  assert.equal(summary.keepsTurn, true);
  assert.equal(summary.assignedGroup, 'solids');
  assert.equal(nextState.players.p1.group, 'solids');
  assert.equal(nextState.players.p2.group, 'stripes');
  assert.equal(nextState.currentTurn, 'p1');
});

test('scratch passes turn with ball-in-hand anywhere and respots cue ball', () => {
  const base = {
    ...createNewPoolGame({ mode: 'local', p1Name: 'Alice', p2Name: 'Bob' }),
    isBreakShot: false,
    ballInHand: 'none' as const,
  };
  const pre = makeSparseBalls();
  const post = makeSparseBalls([CUE_BALL_ID]);

  const { nextState, summary } = evaluatePoolShot(
    base,
    pre,
    post,
    makeTelemetry({ firstContactBallId: 2, cueScratch: true, pocketedBallIds: [CUE_BALL_ID] }),
  );

  assert.equal(summary.foul, true);
  assert.equal(summary.foulCode, 'scratch');
  assert.equal(summary.keepsTurn, false);
  assert.equal(nextState.currentTurn, 'p2');
  assert.equal(nextState.ballInHand, 'anywhere');
  assert.equal(nextState.balls.find((b) => b.id === CUE_BALL_ID)?.pocketed, false);
});

test('wrong ball first and no-hit shots trigger fouls with ball-in-hand', () => {
  const base = {
    ...createNewPoolGame({ mode: 'local', p1Name: 'Alice', p2Name: 'Bob' }),
    isBreakShot: false,
    ballInHand: 'none' as const,
    players: {
      p1: { id: 'p1' as const, name: 'Alice', group: 'solids' as const },
      p2: { id: 'p2' as const, name: 'Bob', group: 'stripes' as const },
    },
  };
  const pre = makeSparseBalls();

  // Hit opponent stripe first
  const wrongHit = evaluatePoolShot(
    base,
    pre,
    pre,
    makeTelemetry({ firstContactBallId: 11, postContactRailHit: true }),
  );
  assert.equal(wrongHit.summary.foul, true);
  assert.equal(wrongHit.summary.foulCode, 'wrong_ball_first');
  assert.equal(wrongHit.nextState.currentTurn, 'p2');
  assert.equal(wrongHit.nextState.ballInHand, 'anywhere');

  // Missed every ball
  const noHit = evaluatePoolShot(base, pre, pre, makeTelemetry({ firstContactBallId: null }));
  assert.equal(noHit.summary.foul, true);
  assert.equal(noHit.summary.foulCode, 'no_hit');
  assert.equal(noHit.nextState.currentTurn, 'p2');
});

test('pocketing 8-ball early loses immediately', () => {
  const base = {
    ...createNewPoolGame({ mode: 'local', p1Name: 'Alice', p2Name: 'Bob' }),
    isBreakShot: false,
    ballInHand: 'none' as const,
    players: {
      p1: { id: 'p1' as const, name: 'Alice', group: 'solids' as const },
      p2: { id: 'p2' as const, name: 'Bob', group: 'stripes' as const },
    },
  };
  const pre = makeSparseBalls([1, 2, 3, 4, 5, 6]); // Ball 7 still left!
  const post = makeSparseBalls([1, 2, 3, 4, 5, 6, EIGHT_BALL_ID]);

  const { nextState } = evaluatePoolShot(
    base,
    pre,
    post,
    makeTelemetry({ firstContactBallId: EIGHT_BALL_ID, pocketedBallIds: [EIGHT_BALL_ID] }),
  );

  assert.equal(nextState.turnPhase, 'gameover');
  assert.equal(nextState.result?.winner, 'p2');
  assert.equal(nextState.result?.reason, 'early_8ball');
});

test('pocketing 8-ball cleanly after clearing group wins the game', () => {
  const base = {
    ...createNewPoolGame({ mode: 'local', p1Name: 'Alice', p2Name: 'Bob' }),
    isBreakShot: false,
    ballInHand: 'none' as const,
    players: {
      p1: { id: 'p1' as const, name: 'Alice', group: 'solids' as const },
      p2: { id: 'p2' as const, name: 'Bob', group: 'stripes' as const },
    },
  };
  const pre = makeSparseBalls([1, 2, 3, 4, 5, 6, 7]);
  const post = makeSparseBalls([1, 2, 3, 4, 5, 6, 7, EIGHT_BALL_ID]);

  assert.equal(isLegalFirstContact(pre, 'solids', EIGHT_BALL_ID), true);

  const { nextState } = evaluatePoolShot(
    base,
    pre,
    post,
    makeTelemetry({ firstContactBallId: EIGHT_BALL_ID, pocketedBallIds: [EIGHT_BALL_ID] }),
  );

  assert.equal(nextState.turnPhase, 'gameover');
  assert.equal(nextState.result?.winner, 'p1');
  assert.equal(nextState.result?.reason, 'legal_8ball');
});

test('scratching on the 8-ball shot loses immediately', () => {
  const base = {
    ...createNewPoolGame({ mode: 'local', p1Name: 'Alice', p2Name: 'Bob' }),
    isBreakShot: false,
    ballInHand: 'none' as const,
    players: {
      p1: { id: 'p1' as const, name: 'Alice', group: 'solids' as const },
      p2: { id: 'p2' as const, name: 'Bob', group: 'stripes' as const },
    },
  };
  const pre = makeSparseBalls([1, 2, 3, 4, 5, 6, 7]);
  const post = makeSparseBalls([1, 2, 3, 4, 5, 6, 7, EIGHT_BALL_ID, CUE_BALL_ID]);

  const { nextState } = evaluatePoolShot(
    base,
    pre,
    post,
    makeTelemetry({
      firstContactBallId: EIGHT_BALL_ID,
      pocketedBallIds: [EIGHT_BALL_ID, CUE_BALL_ID],
      cueScratch: true,
    }),
  );

  assert.equal(nextState.turnPhase, 'gameover');
  assert.equal(nextState.result?.winner, 'p2');
  assert.equal(nextState.result?.reason, 'scratch_on_8ball');
});

test('8-ball pocketed on break is re-spotted without ending match', () => {
  const base = createNewPoolGame({ mode: 'local', p1Name: 'Alice', p2Name: 'Bob' });
  const pre = makeSparseBalls();
  const post = makeSparseBalls([EIGHT_BALL_ID]);

  const { nextState, summary } = evaluatePoolShot(
    base,
    pre,
    post,
    makeTelemetry({
      firstContactBallId: 1,
      pocketedBallIds: [EIGHT_BALL_ID],
      objectBallsHitRail: [1, 2, 3, 4],
    }),
  );

  assert.equal(summary.eightRespotted, true);
  assert.equal(nextState.turnPhase, 'aiming');
  assert.equal(nextState.balls.find((b) => b.id === EIGHT_BALL_ID)?.pocketed, false);
});

test('resignPoolGame ends the match for the opponent', () => {
  const base = createNewPoolGame({ mode: 'local', p1Name: 'Alice', p2Name: 'Bob' });
  const resigned = resignPoolGame(base, 'p1');
  assert.equal(resigned.turnPhase, 'gameover');
  assert.equal(resigned.result?.winner, 'p2');
  assert.equal(resigned.result?.reason, 'resign');
});

test('createNewPoolGame preserves aiSide, aiDifficulty, and breakChoice across shots', () => {
  const state = createNewPoolGame({
    mode: 'ai',
    p1Name: 'Alice',
    p2Name: 'AI (Club)',
    aiSide: 'p2',
    aiDifficulty: 'club',
    breakChoice: 'player',
  });
  assert.equal(state.config.mode, 'ai');
  assert.equal(state.config.aiSide, 'p2');
  assert.equal(state.config.aiDifficulty, 'club');
  assert.equal(state.config.breakChoice, 'player');

  const { nextState } = evaluatePoolShot(
    state,
    state.balls,
    state.balls,
    makeTelemetry({ firstContactBallId: 1, objectBallsHitRail: [1, 2, 3, 4] }),
  );
  assert.equal(nextState.currentTurn, 'p2');
  assert.equal(nextState.config.aiSide, 'p2');
  assert.equal(nextState.config.aiDifficulty, 'club');
  assert.equal(nextState.config.breakChoice, 'player');
});
