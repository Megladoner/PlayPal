import assert from 'node:assert/strict';
import { test } from 'node:test';
import { castAim, createRack, simulateShot } from './poolPhysics';
import { BALL_R, FOOT_SPOT, HEAD_STRING_X, MAX_SHOT_TICKS, TABLE_H, TABLE_W, groupOf, type Ball } from './poolTypes';

const at = (id: number, x: number, y: number): Ball => ({ id, x, y, vx: 0, vy: 0, pocketed: false });
const overlaps = (balls: Ball[]) => {
  const on = balls.filter((b) => !b.pocketed);
  return on.some((a, i) => on.slice(i + 1).some((b) => Math.hypot(a.x - b.x, a.y - b.y) < 2 * BALL_R - 0.05));
};

test('rack: 16 balls, no overlaps, 8 centred, mixed back corners, cue behind the line', () => {
  for (const seed of [1, 7, 12345]) {
    const balls = createRack(seed);
    assert.equal(new Set(balls.map((b) => b.id)).size, 16);
    assert.ok(!overlaps(balls));
    const eight = balls[8]!;
    assert.equal(eight.y, FOOT_SPOT.y);
    assert.ok(balls[0]!.x < HEAD_STRING_X);
    const backX = Math.max(...balls.map((b) => b.x));
    const back = balls.filter((b) => b.x === backX).sort((a, b) => a.y - b.y);
    assert.equal(back.length, 5);
    assert.notEqual(groupOf(back[0]!.id), groupOf(back[4]!.id));
  }
});

test('straight hit passes on momentum and settles', () => {
  const { balls, record, ticks } = simulateShot([at(0, 200, 250), at(1, 400, 250)], { angle: 0, power: 0.3 });
  assert.equal(record.firstContactBallId, 1);
  assert.ok(ticks < MAX_SHOT_TICKS);
  const [cue, object] = balls as [Ball, Ball];
  assert.ok(object.x > cue.x + 50);
  assert.ok(Math.abs(object.y - 250) < 1e-9);
});

test('full power never tunnels through rails or balls', () => {
  for (let i = 0; i < 72; i += 1) {
    const { balls, record } = simulateShot(createRack(i + 1), { angle: (i * Math.PI) / 36 + 0.013, power: 1 });
    assert.ok(!overlaps(balls), `overlap at shot ${i}`);
    for (const b of balls.filter((x) => !x.pocketed)) {
      assert.ok(b.x > 0 && b.x < TABLE_W && b.y > 0 && b.y < TABLE_H, `ball ${b.id} left the table at shot ${i}`);
    }
    assert.equal(new Set(record.pocketedBallIds).size, record.pocketedBallIds.length);
  }
  const thin = simulateShot([at(0, 100, 250), at(1, 130, 250)], { angle: 0, power: 1 });
  assert.equal(thin.record.firstContactBallId, 1);
});

test('all six pockets capture and log the ball', () => {
  const targets = [[0, 0], [500, 0], [1000, 0], [0, 500], [500, 500], [1000, 500]];
  for (const [px, py] of targets) {
    const start = at(0, px === 500 ? 500 : px === 0 ? 120 : 880, py === 0 ? 120 : 380);
    const angle = Math.atan2(py! - start.y, px! - start.x);
    const { balls, record } = simulateShot([start], { angle, power: 0.35 });
    assert.deepEqual(record.pocketedBallIds, [0], `pocket ${px},${py}`);
    assert.ok(balls[0]!.pocketed);
  }
});

test('a ball rolling along a rail passes the side pocket', () => {
  const { record } = simulateShot([at(0, 300, BALL_R)], { angle: 0, power: 0.16 });
  assert.deepEqual(record.pocketedBallIds, []);
});

test('same inputs give identical results and leave the input alone', () => {
  const rack = createRack(3);
  const shot = { angle: 0.01, power: 0.97 };
  assert.deepEqual(simulateShot(rack, shot), simulateShot(rack, shot));
  assert.deepEqual(rack, createRack(3));
});

test('aim cast stops at the first ball', () => {
  const hit = castAim([at(0, 100, 250), at(1, 400, 250), at(2, 700, 250)], 0);
  assert.equal(hit.target?.id, 1);
  assert.ok(Math.abs(hit.x - (400 - 2 * BALL_R)) < 1e-9);
});
