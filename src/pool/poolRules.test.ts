import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyShot, createMatch, isValidCuePosition } from './poolRules';
import { groupOf, type PoolMatch, type ShotRecord } from './poolTypes';

const open = (): PoolMatch => ({ ...createMatch(), isBreak: false, ballInHand: 'none' });
const shot = (match: PoolMatch, first: number | null, potted: number[] = [], rail = true) => {
  const record: ShotRecord = {
    firstContactBallId: first,
    railContacts: rail && first !== null ? [{ ballId: first, afterContact: true }] : [],
    pocketedBallIds: potted,
  };
  const balls = match.balls.map((b) => ({ ...b, pocketed: b.pocketed || potted.includes(b.id) }));
  return applyShot(match, balls, record);
};
const cleared = (): PoolMatch => {
  const m = open();
  m.groups = ['solids', 'stripes'];
  m.balls = m.balls.map((b) => ({ ...b, pocketed: groupOf(b.id) === 'solids' }));
  return m;
};

test('open table assigns groups on a legal pot and keeps the turn', () => {
  const next = shot(open(), 9, [3]);
  assert.deepEqual(next.groups, ['solids', 'stripes']);
  assert.equal(next.current, 0);
  assert.equal(next.foul, null);
});

test('break: no group assigned; four rails needed', () => {
  const potted = shot(createMatch(), 1, [3]);
  assert.deepEqual(potted.groups, [null, null]);
  assert.equal(potted.current, 0);
  const weak = shot(createMatch(), 1);
  assert.equal(weak.ballInHand, 'kitchen');
  assert.equal(weak.current, 1);
  const spread = applyShot(createMatch(), createMatch().balls, {
    firstContactBallId: 1,
    railContacts: [1, 2, 3, 4].map((ballId) => ({ ballId, afterContact: true })),
    pocketedBallIds: [],
  });
  assert.equal(spread.foul, null);
});

test('8 on the break is re-spotted', () => {
  const next = shot(createMatch(), 1, [8]);
  assert.equal(next.winner, null);
  assert.equal(next.balls[8]!.pocketed, false);
});

test('scratch: foul, ball in hand, turn passes, cue ball returns', () => {
  const next = shot(open(), 1, [0]);
  assert.equal(next.foul, 'Scratch');
  assert.equal(next.ballInHand, 'anywhere');
  assert.equal(next.current, 1);
  assert.equal(next.balls[0]!.pocketed, false);
  assert.ok(isValidCuePosition(next.balls, next.balls[0]!.x, next.balls[0]!.y, false));
});

test('wrong ball first, 8 first on an open table, no hit and no rail are fouls', () => {
  const mine = { ...open(), groups: ['solids', 'stripes'] } as PoolMatch;
  assert.equal(shot(mine, 9).foul, 'Wrong ball first');
  assert.equal(shot(open(), 8).foul, 'Wrong ball first');
  assert.equal(shot(open(), null).foul, 'No ball hit');
  assert.equal(shot(mine, 1, [], false).foul, 'No rail after contact');
  assert.equal(shot(mine, 9).current, 1);
});

test('potting only the opponent ball passes the turn without a foul', () => {
  const mine = { ...open(), groups: ['solids', 'stripes'] } as PoolMatch;
  const next = shot(mine, 1, [9]);
  assert.equal(next.foul, null);
  assert.equal(next.current, 1);
});

test('early 8 loses, including with the last group ball', () => {
  assert.equal(shot(open(), 1, [8]).winner, 1);
  const m = cleared();
  m.balls[1]!.pocketed = false;
  assert.equal(shot(m, 1, [1, 8]).winner, 1);
});

test('clean 8 after clearing wins; scratch or wrong ball on it loses', () => {
  assert.equal(shot(cleared(), 8, [8]).winner, 0);
  assert.equal(shot(cleared(), 8, [8, 0]).winner, 1);
  assert.equal(shot(cleared(), 9, [8]).winner, 1);
});

test('ball in hand rejects overlaps, rails and the wrong side of the line', () => {
  const { balls } = createMatch();
  assert.ok(isValidCuePosition(balls, 200, 250, true));
  assert.ok(!isValidCuePosition(balls, 400, 250, true));
  assert.ok(!isValidCuePosition(balls, balls[1]!.x, balls[1]!.y, false));
  assert.ok(!isValidCuePosition(balls, 2, 250, false));
});

test('break foul brings the cue ball back behind the line', () => {
  const m = createMatch();
  m.balls[0]!.x = 600;
  const next = shot(m, 1);
  assert.equal(next.ballInHand, 'kitchen');
  assert.ok(isValidCuePosition(next.balls, next.balls[0]!.x, next.balls[0]!.y, true));
});
