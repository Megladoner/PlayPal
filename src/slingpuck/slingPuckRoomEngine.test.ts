import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SLINGPUCK_COUNTDOWN_TOTAL_MS,
  SLINGPUCK_DISCONNECT_GRACE_MS,
  SLINGPUCK_MAX_PLAYERS,
  SLINGPUCK_MAX_SPECTATORS,
  encodeCompactFrame,
} from './onlineProtocol';
import {
  SLINGPUCK_MIN_ALARM_DELAY_MS,
  SlingPuckRoomEngine,
} from './slingPuckRoomEngine';
import { FIXED_DT } from './slingPuckTypes';

const tok = (n: number) => `engine_token_${String(n).padStart(18, '0')}`;

function createClock(start = 1_000_000) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test('enforces strict 1v1 seat limit, max 5 spectators, and token reclaim at 5/5 cap', () => {
  const clock = createClock();
  const engine = new SlingPuckRoomEngine({ now: clock.now });

  const host = engine.createRoom('SP11AA', { name: 'Host', token: tok(1) });
  assert.equal(host.ok, true);
  assert.equal(host.role, 'player');

  const opp = engine.joinRoom({ name: 'Opp', token: tok(2) });
  assert.equal(opp.ok, true);
  assert.equal(opp.role, 'player');

  // Next 5 participants become spectators
  let spec5Id: string | undefined;
  for (let i = 3; i <= 7; i += 1) {
    const spec = engine.joinRoom({ name: `Spec${i}`, token: tok(i) });
    assert.equal(spec.ok, true);
    assert.equal(spec.role, 'spectator');
    if (i === 5) spec5Id = spec.participantId;
  }

  // 8th participant (6th spectator) is rejected as full
  const rejected = engine.joinRoom({ name: 'Overflow', token: tok(8) });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error?.code, 'room_full');

  const probe = engine.getRoomProbe();
  assert.equal(probe.exists, true);
  assert.equal(probe.players, SLINGPUCK_MAX_PLAYERS);
  assert.equal(probe.spectators, SLINGPUCK_MAX_SPECTATORS);
  assert.equal(probe.full, true);
  assert.equal(probe.canJoin, false);

  // Existing spectator disconnecting and reconnecting with same token reclaims slot even at 5/5 cap
  engine.markDisconnectedByToken(tok(5));
  const reclaimed = engine.joinRoom({ name: 'Spec5', token: tok(5) });
  assert.equal(reclaimed.ok, true);
  assert.equal(reclaimed.participantId, spec5Id);
  assert.equal(reclaimed.role, 'spectator');
  assert.equal(engine.state!.participants.length, SLINGPUCK_MAX_PLAYERS + SLINGPUCK_MAX_SPECTATORS);
  assert.equal(engine.state!.participants.find((p) => p.id === spec5Id)?.connected, true);
});

test('enforces host-only seat management, clean swap, side swap, and auto-spectator mid-match', () => {
  const clock = createClock();
  const engine = new SlingPuckRoomEngine({ now: clock.now });

  engine.createRoom('SWAP22', { name: 'Host', token: tok(1) });
  engine.joinRoom({ name: 'Opp', token: tok(2) });
  engine.joinRoom({ name: 'Spec', token: tok(3) });

  const state = engine.state!;
  const p2Id = state.participants.find((p) => p.token === tok(2))!.id;
  const specId = state.participants.find((p) => p.token === tok(3))!.id;

  // Non-host cannot assign seats, swap sides, or start match
  assert.equal(
    engine.handleAssignSeat(tok(2), { participantId: specId, target: 'p2' }).error?.code,
    'not_host',
  );
  assert.equal(engine.handleSwapSides(tok(2)).error?.code, 'not_host');
  assert.equal(engine.handleStartGame(tok(2)).error?.code, 'not_host');

  // Host promotes spectator into occupied p2 seat -> old opponent cleanly moves to spectator
  const swapRes = engine.handleAssignSeat(tok(1), { participantId: specId, target: 'p2' });
  assert.equal(swapRes.ok, true);
  const afterSwap = engine.state!;
  assert.equal(afterSwap.participants.find((p) => p.id === specId)?.role, 'player');
  assert.equal(afterSwap.participants.find((p) => p.id === specId)?.side, 'p2');
  assert.equal(afterSwap.participants.find((p) => p.id === p2Id)?.role, 'spectator');
  assert.equal(afterSwap.participants.find((p) => p.id === p2Id)?.side, null);

  // Host swaps sides
  assert.equal(engine.handleSwapSides(tok(1)).ok, true);
  assert.equal(engine.state!.participants.find((p) => p.token === tok(1))?.side, 'p2');
  assert.equal(engine.state!.participants.find((p) => p.id === specId)?.side, 'p1');

  // Host starts match -> new joiner during active match automatically becomes spectator
  assert.equal(engine.handleStartGame(tok(1)).ok, true);
  assert.equal(engine.state!.status, 'countdown');

  const lateJoin = engine.joinRoom({ name: 'Late', token: tok(9) });
  assert.equal(lateJoin.ok, true);
  assert.equal(lateJoin.role, 'spectator');
});

test('runs in-memory countdown -> playing -> drag/shot -> compact frame encoding under 600B', () => {
  const clock = createClock();
  const engine = new SlingPuckRoomEngine({ now: clock.now });

  engine.createRoom('PHYS99', { name: 'P1', token: tok(1) });
  engine.joinRoom({ name: 'P2', token: tok(2) });
  engine.handleStartGame(tok(1));

  // Countdown transitions to playing after SLINGPUCK_COUNTDOWN_TOTAL_MS
  clock.advance(SLINGPUCK_COUNTDOWN_TOTAL_MS + 10);
  const transition = engine.stepSimulation(FIXED_DT, true);
  assert.equal(transition.stateChanged, true);
  assert.equal(transition.persist, true);
  assert.equal(engine.state!.status, 'playing');

  // Active ticks stay purely in memory (persist === false)
  const tickRes = engine.stepSimulation(FIXED_DT, true);
  assert.equal(tickRes.persist, false);
  assert.ok(tickRes.frame);

  // P1 grabs one of its own pucks, pulls back behind P1 band, releases to fire
  const p1Puck = engine.state!.pucks.find((p) => p.side === 'p1')!;
  const startRes = engine.handleDragStart(tok(1), {
    puckId: p1Puck.id,
    x: p1Puck.x,
    y: p1Puck.y,
  });
  assert.equal(startRes.ok, true);

  engine.handleDragMove(tok(1), { x: 250, y: 785, vx: 0, vy: 200 });
  const endRes = engine.handleDragEnd(tok(1), { cancelled: false, x: 250, y: 785, vx: 0, vy: 0 });
  assert.equal(endRes.ok, true);
  assert.ok(endRes.shotFx, 'launching behind the band emits shotFx');
  assert.equal(engine.state!.p1Slings, 1);

  // Compact frame JSON is tiny and numbers are rounded to 1 decimal
  const frame = encodeCompactFrame(
    7,
    clock.now(),
    engine.state!.pucks,
    null,
    null,
    engine.state!.counts,
  );
  assert.equal(frame.t, 'f');
  assert.equal(frame.p.length, 10);
  const serialized = JSON.stringify(frame);
  assert.ok(serialized.length < 600, `Expected compact frame <600B, got ${serialized.length}B`);
});

test('requires mutual rematch ready, rate-limits chat, promotes host on leave, and enforces >=5s alarm floor', () => {
  const clock = createClock();
  const engine = new SlingPuckRoomEngine({ now: clock.now });

  engine.createRoom('MISC77', { name: 'Host', token: tok(1) });
  engine.joinRoom({ name: 'Opp', token: tok(2) });
  engine.handleStartGame(tok(1));

  // Transition into playing then resign so match finishes
  clock.advance(SLINGPUCK_COUNTDOWN_TOTAL_MS + 10);
  engine.stepSimulation(FIXED_DT, false);
  assert.equal(engine.handleResign(tok(2)).ok, true);
  assert.equal(engine.state!.status, 'finished');
  assert.equal(engine.state!.gameOver?.winnerSide, 'p1');

  // Mutual rematch: 1 player ready keeps status finished; both ready starts game #2
  const gn = engine.state!.gameNumber;
  assert.equal(engine.handleRematch(tok(1), { gameNumber: gn }).ok, true);
  assert.equal(engine.state!.status, 'finished');
  assert.equal(engine.handleRematch(tok(2), { gameNumber: gn }).ok, true);
  assert.equal(engine.state!.status, 'countdown');
  assert.equal(engine.state!.gameNumber, gn + 1);

  // Chat rate limit: 5 messages accepted, 6th inside window rejected
  for (let i = 0; i < 5; i += 1) {
    assert.equal(engine.handleChatByToken(tok(1), { text: `hi ${i}` }).ok, true);
  }
  assert.equal(engine.handleChatByToken(tok(1), { text: 'spam' }).error?.code, 'rate_limited');

  // Disconnect grace alarm uses >=5s floor
  engine.markDisconnectedByToken(tok(2));
  const alarmAt = engine.getNextAlarmTime();
  assert.ok(alarmAt !== null);
  assert.ok(alarmAt >= clock.now() + SLINGPUCK_MIN_ALARM_DELAY_MS);

  // Host leaving promotes opponent to host and forfeits active match
  engine.handleLeaveByToken(tok(1));
  const afterLeave = engine.state!;
  assert.equal(afterLeave.hostId, afterLeave.participants.find((p) => p.token === tok(2))!.id);

  // Disconnect grace expiry closes empty room and requests storage deletion
  clock.advance(SLINGPUCK_DISCONNECT_GRACE_MS + 1_000);
  const expired = engine.checkDeadlines();
  assert.equal(expired.closeRoom, true);
  assert.equal(expired.deleteStorage, true);
});
