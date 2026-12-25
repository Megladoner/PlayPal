import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canPlaceCueBall,
  computeAimGuide,
  createInitialPoolBalls,
  getBallById,
  simulateShot,
  spotBall,
} from './poolPhysics';
import {
  BALL_DIAMETER,
  BALL_RADIUS,
  CUE_BALL_ID,
  EIGHT_BALL_ID,
  FOOT_SPOT_X,
  FOOT_SPOT_Y,
  HEAD_STRING_X,
  PLAY_MAX_X,
  PLAY_MAX_Y,
  PLAY_MIN_X,
  PLAY_MIN_Y,
  POOL_POCKETS,
  type PoolBall,
} from './poolTypes';

test('initial rack has 16 non-overlapping balls with 8-ball centered and cue behind head string', () => {
  const balls = createInitialPoolBalls();
  assert.equal(balls.length, 16);

  const ids = balls.map((b) => b.id).sort((a, b) => a - b);
  assert.deepEqual(ids, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

  // Zero overlaps
  for (let i = 0; i < balls.length; i += 1) {
    for (let j = i + 1; j < balls.length; j += 1) {
      const dist = Math.hypot(balls[i].x - balls[j].x, balls[i].y - balls[j].y);
      assert.ok(dist >= BALL_DIAMETER - 1e-6, `Balls ${balls[i].id} and ${balls[j].id} overlap (${dist})`);
    }
  }

  // Cue ball behind head string
  const cue = getBallById(balls, CUE_BALL_ID)!;
  assert.ok(cue.x < HEAD_STRING_X);
  assert.equal(cue.pocketed, false);

  // Apex ball sits on foot spot
  const apex = getBallById(balls, 1)!;
  assert.ok(Math.abs(apex.x - FOOT_SPOT_X) < 0.01);
  assert.ok(Math.abs(apex.y - FOOT_SPOT_Y) < 0.01);

  // 8-ball sits in the center of the triangle (row 2, middle)
  const eight = getBallById(balls, EIGHT_BALL_ID)!;
  assert.ok(eight.x > apex.x);
  assert.ok(Math.abs(eight.y - FOOT_SPOT_Y) < 0.01);

  // Back corners are opposite groups (one solid, one stripe)
  const backCornerA = getBallById(balls, 5)!;
  const backCornerB = getBallById(balls, 12)!;
  assert.ok(Math.abs(backCornerA.x - backCornerB.x) < 0.01);
  assert.ok(backCornerA.y < FOOT_SPOT_Y && backCornerB.y > FOOT_SPOT_Y);
});

test('straight-on collision transfers momentum and settles cleanly within tick cap', () => {
  const balls: PoolBall[] = [
    { id: CUE_BALL_ID, x: 250, y: 248, vx: 0, vy: 0, pocketed: false },
    { id: 1, x: 400, y: 248, vx: 0, vy: 0, pocketed: false },
  ];

  const { balls: after, telemetry } = simulateShot(balls, { angle: 0, power: 0.45 });
  const cue = getBallById(after, CUE_BALL_ID)!;
  const target = getBallById(after, 1)!;

  assert.equal(telemetry.settled, true);
  assert.equal(telemetry.firstContactBallId, 1);
  assert.ok(target.x > cue.x + 120, 'Target ball should travel well ahead of cue ball');
  assert.equal(cue.vx, 0);
  assert.equal(cue.vy, 0);
  assert.equal(target.vx, 0);
  assert.equal(target.vy, 0);
});

test('full-power break shot never tunnels outside outer table boundaries', () => {
  const balls = createInitialPoolBalls();
  const { balls: after, telemetry } = simulateShot(balls, { angle: 0, power: 1.0 });

  assert.equal(telemetry.settled, true);
  assert.equal(telemetry.firstContactBallId, 1);
  assert.ok(telemetry.objectBallsHitRail.length > 0 || telemetry.pocketedBallIds.length > 0);

  for (const b of after) {
    if (b.pocketed) continue;
    assert.ok(
      b.x >= PLAY_MIN_X - 24 && b.x <= PLAY_MAX_X + 24,
      `Ball ${b.id} escaped X bounds at ${b.x}`,
    );
    assert.ok(
      b.y >= PLAY_MIN_Y - 24 && b.y <= PLAY_MAX_Y + 24,
      `Ball ${b.id} escaped Y bounds at ${b.y}`,
    );
  }
});

test('pocket capture removes object ball and records pocketedBallIds', () => {
  const topLeftPocket = POOL_POCKETS[0];
  const balls: PoolBall[] = [
    { id: CUE_BALL_ID, x: topLeftPocket.x + 150, y: topLeftPocket.y + 150, vx: 0, vy: 0, pocketed: false },
    { id: 3, x: topLeftPocket.x + 48, y: topLeftPocket.y + 48, vx: 0, vy: 0, pocketed: false },
  ];

  const angle = Math.atan2(topLeftPocket.y - (topLeftPocket.y + 150), topLeftPocket.x - (topLeftPocket.x + 150));
  const { balls: after, telemetry } = simulateShot(balls, { angle, power: 0.4 });
  const target = getBallById(after, 3)!;

  assert.equal(target.pocketed, true);
  assert.ok(telemetry.pocketedBallIds.includes(3));
});

test('simulation is strictly deterministic across identical runs', () => {
  const init = createInitialPoolBalls();
  const shot = { angle: 0.018, power: 0.92 };
  const runA = simulateShot(init, shot);
  const runB = simulateShot(init, shot);

  assert.deepEqual(runA.balls, runB.balls);
  assert.equal(runA.telemetry.ticks, runB.telemetry.ticks);
  assert.deepEqual(runA.telemetry.pocketedBallIds, runB.telemetry.pocketedBallIds);
  assert.equal(runA.telemetry.firstContactBallId, runB.telemetry.firstContactBallId);
});

test('canPlaceCueBall respects head string restriction and overlap prevention', () => {
  const balls: PoolBall[] = [
    { id: CUE_BALL_ID, x: 180, y: 248, vx: 0, vy: 0, pocketed: false },
    { id: 2, x: 160, y: 200, vx: 0, vy: 0, pocketed: false },
  ];

  assert.equal(canPlaceCueBall(balls, 160, 200, 'behind-head-string'), false);
  assert.equal(canPlaceCueBall(balls, HEAD_STRING_X + 60, 248, 'behind-head-string'), false);
  assert.equal(canPlaceCueBall(balls, HEAD_STRING_X + 60, 248, 'anywhere'), true);
  assert.equal(canPlaceCueBall(balls, PLAY_MIN_X + BALL_RADIUS + 10, 300, 'behind-head-string'), true);

  // Spot helper moves overlapping ball to an open location
  spotBall(balls, CUE_BALL_ID, 160, 200, 'anywhere');
  const cue = getBallById(balls, CUE_BALL_ID)!;
  assert.ok(Math.hypot(cue.x - 160, cue.y - 200) >= BALL_DIAMETER);
});

test('computeAimGuide predicts first object ball impact accurately', () => {
  const balls: PoolBall[] = [
    { id: CUE_BALL_ID, x: 200, y: 248, vx: 0, vy: 0, pocketed: false },
    { id: 7, x: 400, y: 248, vx: 0, vy: 0, pocketed: false },
  ];
  const guide = computeAimGuide(balls, 0);
  assert.ok(guide);
  assert.equal(guide.hitBallId, 7);
  assert.ok(Math.abs(guide.impactX - (400 - BALL_DIAMETER)) < 0.01);
  assert.ok(Math.abs(guide.impactY - 248) < 0.01);
  assert.ok(guide.targetDirX > 0.99);
});
