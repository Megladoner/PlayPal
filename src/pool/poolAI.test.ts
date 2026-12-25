import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseBallInHandPlacement, planPoolAiShot } from './poolAI';
import { canPlaceCueBall, createInitialPoolBalls, simulateShot } from './poolPhysics';
import { createNewPoolGame, evaluatePoolShot } from './poolRules';
import {
  CUE_BALL_ID,
  EIGHT_BALL_ID,
  HEAD_STRING_X,
  POOL_POCKETS,
  type PoolAiDifficulty,
  type PoolBall,
  type PoolGameState,
} from './poolTypes';

function makeCustomState(
  balls: PoolBall[],
  overrides: Partial<PoolGameState> = {},
): PoolGameState {
  const base = createNewPoolGame({
    mode: 'ai',
    p1Name: 'Player',
    p2Name: 'AI (Master)',
    aiSide: 'p2',
    aiDifficulty: 'master',
  });
  return {
    ...base,
    balls,
    currentTurn: 'p2',
    isBreakShot: false,
    ballInHand: 'none',
    ...overrides,
  };
}

test('AI always returns valid finite angle and power in (0, 1] across all game phases', () => {
  const difficulties: PoolAiDifficulty[] = ['rookie', 'casual', 'club', 'master'];

  for (const difficulty of difficulties) {
    // 1. Break shot
    const breakState = createNewPoolGame({
      mode: 'ai',
      p1Name: 'AI',
      p2Name: 'Player',
      aiSide: 'p1',
      aiDifficulty: difficulty,
    });
    const breakPlan = planPoolAiShot(breakState, { difficulty, seed: 42 });
    assert.ok(Number.isFinite(breakPlan.angle));
    assert.ok(breakPlan.power > 0 && breakPlan.power <= 1);

    // 2. Open table
    const openState = makeCustomState(createInitialPoolBalls(), { isBreakShot: false });
    const openPlan = planPoolAiShot(openState, { difficulty, seed: 43 });
    assert.ok(Number.isFinite(openPlan.angle));
    assert.ok(openPlan.power > 0 && openPlan.power <= 1);

    // 3. Assigned group
    const groupBalls: PoolBall[] = [
      { id: CUE_BALL_ID, x: 250, y: 248, vx: 0, vy: 0, pocketed: false },
      { id: 2, x: 420, y: 200, vx: 0, vy: 0, pocketed: false },
      { id: 10, x: 500, y: 310, vx: 0, vy: 0, pocketed: false },
      { id: EIGHT_BALL_ID, x: 640, y: 248, vx: 0, vy: 0, pocketed: false },
    ];
    const groupState = makeCustomState(groupBalls, {
      players: {
        p1: { id: 'p1', name: 'Player', group: 'stripes' },
        p2: { id: 'p2', name: 'AI', group: 'solids' },
      },
    });
    const groupPlan = planPoolAiShot(groupState, { difficulty, seed: 44 });
    assert.ok(Number.isFinite(groupPlan.angle));
    assert.ok(groupPlan.power > 0 && groupPlan.power <= 1);

    // 4. 8-ball shot
    const eightBalls: PoolBall[] = [
      { id: CUE_BALL_ID, x: 260, y: 248, vx: 0, vy: 0, pocketed: false },
      { id: 12, x: 300, y: 360, vx: 0, vy: 0, pocketed: false },
      { id: EIGHT_BALL_ID, x: 540, y: 248, vx: 0, vy: 0, pocketed: false },
    ];
    const eightState = makeCustomState(eightBalls, {
      players: {
        p1: { id: 'p1', name: 'Player', group: 'stripes' },
        p2: { id: 'p2', name: 'AI', group: 'solids' },
      },
    });
    const eightPlan = planPoolAiShot(eightState, { difficulty, seed: 45 });
    assert.ok(Number.isFinite(eightPlan.angle));
    assert.ok(eightPlan.power > 0 && eightPlan.power <= 1);
  }
});

test('AI respects ball-in-hand bounds and never overlaps existing balls', () => {
  const crowdedKitchen: PoolBall[] = [
    { id: CUE_BALL_ID, x: 180, y: 248, vx: 0, vy: 0, pocketed: false },
    { id: 1, x: 180, y: 248, vx: 0, vy: 0, pocketed: false },
    { id: 2, x: 155, y: 210, vx: 0, vy: 0, pocketed: false },
    { id: 3, x: 420, y: 248, vx: 0, vy: 0, pocketed: false },
  ];

  // Kitchen / behind-head-string restriction
  const kitchenState = makeCustomState(crowdedKitchen, {
    ballInHand: 'behind-head-string',
    players: {
      p1: { id: 'p1', name: 'Player', group: 'stripes' },
      p2: { id: 'p2', name: 'AI', group: 'solids' },
    },
  });
  const kitchenSpot = chooseBallInHandPlacement(kitchenState, { difficulty: 'club', rng: () => 0.5 });
  assert.ok(kitchenSpot.x < HEAD_STRING_X, `Expected x < ${HEAD_STRING_X}, got ${kitchenSpot.x}`);
  assert.equal(canPlaceCueBall(crowdedKitchen, kitchenSpot.x, kitchenSpot.y, 'behind-head-string'), true);

  // Anywhere restriction
  const anywhereState = makeCustomState(crowdedKitchen, {
    ballInHand: 'anywhere',
    players: {
      p1: { id: 'p1', name: 'Player', group: 'stripes' },
      p2: { id: 'p2', name: 'AI', group: 'solids' },
    },
  });
  const anywhereSpot = chooseBallInHandPlacement(anywhereState, { difficulty: 'master', rng: () => 0.5 });
  assert.equal(canPlaceCueBall(crowdedKitchen, anywhereSpot.x, anywhereSpot.y, 'anywhere'), true);
});

test('AI avoids potting the 8-ball early when an easy legal alternative exists', () => {
  const topRight = POOL_POCKETS[2];
  const topLeft = POOL_POCKETS[0];

  const balls: PoolBall[] = [
    { id: CUE_BALL_ID, x: 448, y: 200, vx: 0, vy: 0, pocketed: false },
    // 8-ball sitting right in front of top-right pocket (tempting trap!)
    { id: EIGHT_BALL_ID, x: topRight.x - 42, y: topRight.y + 42, vx: 0, vy: 0, pocketed: false },
    // Easy legal solid (ball 3) lined cleanly toward top-left pocket
    { id: 3, x: topLeft.x + 120, y: topLeft.y + 120, vx: 0, vy: 0, pocketed: false },
  ];

  const state = makeCustomState(balls, {
    players: {
      p1: { id: 'p1', name: 'Player', group: 'stripes' },
      p2: { id: 'p2', name: 'AI', group: 'solids' },
    },
  });

  const plan = planPoolAiShot(state, { difficulty: 'master', seed: 101 });
  assert.equal(plan.targetBallId, 3);

  const { balls: after, telemetry } = simulateShot(balls, { angle: plan.angle, power: plan.power });
  const { nextState } = evaluatePoolShot(state, balls, after, telemetry);
  assert.notEqual(nextState.result?.reason, 'early_8ball');
});

test('Master AI consistently pockets an easy straight-in shot', () => {
  const topLeft = POOL_POCKETS[0];
  const balls: PoolBall[] = [
    { id: CUE_BALL_ID, x: topLeft.x + 210, y: topLeft.y + 210, vx: 0, vy: 0, pocketed: false },
    { id: 5, x: topLeft.x + 95, y: topLeft.y + 95, vx: 0, vy: 0, pocketed: false },
  ];

  const state = makeCustomState(balls, {
    players: {
      p1: { id: 'p1', name: 'Player', group: 'stripes' },
      p2: { id: 'p2', name: 'AI', group: 'solids' },
    },
  });

  let pocketedCount = 0;
  for (let seed = 1; seed <= 5; seed += 1) {
    const plan = planPoolAiShot(state, { difficulty: 'master', seed });
    const { telemetry } = simulateShot(balls, { angle: plan.angle, power: plan.power });
    if (telemetry.pocketedBallIds.includes(5) && !telemetry.cueScratch) {
      pocketedCount += 1;
    }
  }

  assert.equal(pocketedCount, 5);
});
