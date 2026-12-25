import assert from 'node:assert/strict';
import test from 'node:test';
import { PoolRoomEngine } from './poolRoomEngine';
import { POOL_MAX_SPECTATORS } from './onlineProtocol';
import { getBallById } from './poolPhysics';
import { CUE_BALL_ID, EIGHT_BALL_ID, POOL_POCKETS } from './poolTypes';

const tok = (n: number) => `token_${String(n).padStart(20, '0')}`;

function createClock(start = 1_700_000_000_000) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test('PoolRoomEngine: mode switching is host-only and shrinking demotes highest joinOrder while preserving host', () => {
  const clock = createClock();
  const engine = new PoolRoomEngine({ now: clock.now, random: () => 0.123 });

  assert.equal(engine.createRoom('POOL01', { name: 'Host', matchMode: '2v2', token: tok(1) }).ok, true);
  assert.equal(engine.joinRoom({ name: 'P2', token: tok(2) }).ok, true); // Team B
  assert.equal(engine.joinRoom({ name: 'P3', token: tok(3) }).ok, true); // Team A
  assert.equal(engine.joinRoom({ name: 'P4', token: tok(4) }).ok, true); // Team B

  // Non-host cannot change mode
  const bad = engine.handleSetMode(tok(2), { matchMode: '1v1' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error?.code, 'not_host');

  // Shrink 2v2 -> 2v1 (demotes P4 from Team B, keeps Host on A, P3 on A, P2 on B)
  const shrink1 = engine.handleSetMode(tok(1), { matchMode: '2v1' });
  assert.equal(shrink1.ok, true);
  assert.equal(engine.findParticipantByToken(tok(1))?.role, 'player');
  assert.equal(engine.findParticipantByToken(tok(3))?.role, 'player');
  assert.equal(engine.findParticipantByToken(tok(2))?.role, 'player');
  assert.equal(engine.findParticipantByToken(tok(4))?.role, 'spectator');

  // Shrink 2v1 -> 1v1 (demotes P3 from Team A, preserves Host seat!)
  const shrink2 = engine.handleSetMode(tok(1), { matchMode: '1v1' });
  assert.equal(shrink2.ok, true);
  assert.equal(engine.findParticipantByToken(tok(1))?.role, 'player');
  assert.equal(engine.findParticipantByToken(tok(1))?.team, 0);
  assert.equal(engine.findParticipantByToken(tok(2))?.role, 'player');
  assert.equal(engine.findParticipantByToken(tok(2))?.team, 1);
  assert.equal(engine.findParticipantByToken(tok(3))?.role, 'spectator');
  assert.equal(engine.findParticipantByToken(tok(4))?.role, 'spectator');
});

test('PoolRoomEngine: host can move/swap themselves and spectators between Team A, Team B, and Spectators', () => {
  const clock = createClock();
  const engine = new PoolRoomEngine({ now: clock.now, random: () => 0.456 });

  engine.createRoom('POOL02', { name: 'Host', matchMode: '1v1', token: tok(1) });
  engine.joinRoom({ name: 'Bob', token: tok(2) });
  engine.joinRoom({ name: 'Spec', token: tok(3) });

  const host = engine.findParticipantByToken(tok(1))!;
  const bob = engine.findParticipantByToken(tok(2))!;
  const spec = engine.findParticipantByToken(tok(3))!;

  assert.equal(host.team, 0);
  assert.equal(bob.team, 1);
  assert.equal(spec.role, 'spectator');

  // Non-host cannot assign seats
  const denied = engine.handleAssignSeat(tok(2), { participantId: spec.id, target: 'teamA' });
  assert.equal(denied.ok, false);
  assert.equal(denied.error?.code, 'not_host');

  // Host moves themselves to Spectator
  const toSpec = engine.handleAssignSeat(tok(1), { participantId: host.id, target: 'spectator' });
  assert.equal(toSpec.ok, true);
  assert.equal(engine.findParticipantByToken(tok(1))?.role, 'spectator');

  // Host assigns spectator into empty Team A seat
  const toA = engine.handleAssignSeat(tok(1), { participantId: spec.id, target: 'teamA' });
  assert.equal(toA.ok, true);
  assert.equal(engine.findParticipantByToken(tok(3))?.role, 'player');
  assert.equal(engine.findParticipantByToken(tok(3))?.team, 0);

  // Host swaps themselves into Team B (displacing Bob to Spectators)
  const swapSelf = engine.handleAssignSeat(tok(1), { participantId: host.id, target: 'teamB' });
  assert.equal(swapSelf.ok, true);
  assert.equal(engine.findParticipantByToken(tok(1))?.role, 'player');
  assert.equal(engine.findParticipantByToken(tok(1))?.team, 1);
  assert.equal(engine.findParticipantByToken(tok(2))?.role, 'spectator');
});

test('PoolRoomEngine: enforces max 5 spectator cap and mid-match joins enter as spectators with notice', () => {
  const clock = createClock();
  const engine = new PoolRoomEngine({ now: clock.now, random: () => 0.789 });

  engine.createRoom('POOL03', { name: 'A', matchMode: '1v1', token: tok(1) });
  engine.joinRoom({ name: 'B', token: tok(2) });
  assert.equal(engine.handleStartGame(tok(1)).ok, true);

  for (let i = 0; i < POOL_MAX_SPECTATORS; i += 1) {
    const res = engine.joinRoom({ name: `Watch${i}`, token: tok(10 + i) });
    assert.equal(res.ok, true);
    assert.equal(res.role, 'spectator');
    assert.equal(res.notices?.[0]?.text, `Watch${i} joined as spectator`);
  }

  // 6th spectator is rejected
  const overflow = engine.joinRoom({ name: 'Extra', token: tok(99) });
  assert.equal(overflow.ok, false);
  assert.equal(overflow.error?.code, 'room_full');
});

test('PoolRoomEngine: team rotation in 2v2, potting streak keeps shooter, and out-of-turn/spectator shots rejected', () => {
  const clock = createClock();
  const engine = new PoolRoomEngine({ now: clock.now, random: () => 0.222 });

  engine.createRoom('POOL04', { name: 'A1', matchMode: '2v2', token: tok(1) });
  engine.joinRoom({ name: 'B1', token: tok(2) });
  engine.joinRoom({ name: 'A2', token: tok(3) });
  engine.joinRoom({ name: 'B2', token: tok(4) });
  engine.joinRoom({ name: 'Spec', token: tok(5) });

  assert.equal(engine.handleStartGame(tok(1)).ok, true);

  // Mode cannot change mid-match
  assert.equal(engine.handleSetMode(tok(1), { matchMode: '1v1' }).ok, false);

  const s1 = engine.getPublicSnapshotForToken(tok(1))!;
  assert.equal(s1.activeShooterId, engine.findParticipantByToken(tok(1))?.id);

  // Spectator & teammate & opponent cannot shoot out of turn
  assert.equal(engine.handleShoot(tok(5), { angle: 0, power: 0.5 }).error?.code, 'spectator_not_allowed');
  assert.equal(engine.handleShoot(tok(3), { angle: 0, power: 0.5 }).error?.code, 'wrong_turn');
  assert.equal(engine.handleShoot(tok(2), { angle: 0, power: 0.5 }).error?.code, 'wrong_turn');

  // A1 misses into open felt (passes turn to Team B; Team A shooter rotates to A2)
  const badShot = engine.handleShoot(tok(1), { angle: Math.PI, power: 0.35 });
  assert.equal(badShot.ok, true);

  const s2 = engine.getPublicSnapshotForToken(tok(2))!;
  assert.equal(s2.activeTeam, 1);
  assert.equal(s2.activeShooterId, engine.findParticipantByToken(tok(2))?.id);
  assert.equal(s2.teamShooterIndex[0], 1); // Next time Team A is up, A2 shoots

  // Team B1 legally pots a solid ball by setting up a clean direct shot
  const st = engine.state!;
  st.gameState.isBreakShot = false;
  st.gameState.ballInHand = 'none';
  st.gameState.players.p2.group = 'solids';
  st.gameState.players.p1.group = 'stripes';
  const cue = getBallById(st.gameState.balls, CUE_BALL_ID)!;
  const solid1 = getBallById(st.gameState.balls, 1)!;
  const pocket = POOL_POCKETS[2];
  // Place solid1 very close to the top-right pocket, cue ball aligned straight behind it
  solid1.x = pocket.x - 42;
  solid1.y = pocket.y + 42;
  cue.x = solid1.x - 75;
  cue.y = solid1.y + 75;
  for (const b of st.gameState.balls) {
    if (b.id !== CUE_BALL_ID && b.id !== 1 && b.id !== EIGHT_BALL_ID) {
      b.pocketed = true;
    }
  }
  const eight = getBallById(st.gameState.balls, EIGHT_BALL_ID)!;
  eight.x = 220;
  eight.y = 320;

  const angleToPocket = Math.atan2(solid1.y - cue.y, solid1.x - cue.x);
  const potShot = engine.handleShoot(tok(2), { angle: angleToPocket, power: 0.22 });
  assert.equal(potShot.ok, true);

  const s3 = engine.getPublicSnapshotForToken(tok(2))!;
  assert.equal(s3.activeTeam, 1);
  assert.equal(s3.activeShooterId, engine.findParticipantByToken(tok(2))?.id); // Keeps shooter on streak
});

test('PoolRoomEngine: chat works for both players and spectators and enforces sanitization and rate limits', () => {
  const clock = createClock();
  const engine = new PoolRoomEngine({ now: clock.now, random: () => 0.333 });

  engine.createRoom('POOL05', { name: 'Host', matchMode: '1v1', token: tok(1) });
  engine.joinRoom({ name: 'Guest', token: tok(2) });
  engine.joinRoom({ name: 'Watcher', token: tok(3) });

  const playerChat = engine.handleChatByToken(tok(1), { text: '  hello\n\tworld  ' });
  assert.equal(playerChat.ok, true);
  assert.equal(playerChat.chatMessage?.text, 'hello world');
  assert.equal(playerChat.chatMessage?.fromSpectator, false);

  const specChat = engine.handleChatByToken(tok(3), { text: 'nice break!' });
  assert.equal(specChat.ok, true);
  assert.equal(specChat.chatMessage?.fromSpectator, true);
  assert.equal(specChat.chatMessage?.senderTeam, null);

  // Rate limit: 5 messages allowed per 3s window per sender
  for (let i = 0; i < 4; i += 1) {
    assert.equal(engine.handleChatByToken(tok(1), { text: `msg ${i}` }).ok, true);
  }
  const blocked = engine.handleChatByToken(tok(1), { text: 'too fast' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error?.code, 'rate_limited');
});

test('PoolRoomEngine: mutual rematch requires all connected active players, ignores spectators/stale gameNumber, supports cancel', () => {
  const clock = createClock();
  const engine = new PoolRoomEngine({ now: clock.now, random: () => 0.555 });

  engine.createRoom('POOL06', { name: 'A', matchMode: '1v1', token: tok(1) });
  engine.joinRoom({ name: 'B', token: tok(2) });
  engine.joinRoom({ name: 'Spec', token: tok(3) });
  engine.handleStartGame(tok(1));

  // Finish game 1 via resign
  assert.equal(engine.handleResign(tok(2)).ok, true);
  assert.equal(engine.state?.status, 'finished');
  assert.equal(engine.state?.gameNumber, 1);

  // Spectator cannot vote for rematch
  assert.equal(engine.handleRematch(tok(3), { gameNumber: 1 }).error?.code, 'spectator_not_allowed');

  // Stale gameNumber ignored
  const stale = engine.handleRematch(tok(1), { gameNumber: 99 });
  assert.equal(stale.ok, true);
  assert.equal(engine.state?.rematchReadyIds.length, 0);

  // First vote does not start
  assert.equal(engine.handleRematch(tok(1), { gameNumber: 1 }).ok, true);
  assert.equal(engine.state?.status, 'finished');
  assert.equal(engine.state?.rematchReadyIds.length, 1);

  // Cancel clears vote
  assert.equal(engine.handleRematch(tok(1), { gameNumber: 1, cancel: true }).ok, true);
  assert.equal(engine.state?.rematchReadyIds.length, 0);

  // Disconnect cleanup: if B disconnects, A alone never auto-starts solo
  engine.handleRematch(tok(1), { gameNumber: 1 });
  engine.markDisconnectedByToken(tok(2));
  assert.equal(engine.state?.status, 'finished');

  // B reconnects and both confirm -> game 2 begins with reset votes
  engine.joinRoom({ name: 'B', token: tok(2) });
  engine.handleRematch(tok(1), { gameNumber: 1 });
  assert.equal(engine.state?.status, 'finished');
  engine.handleRematch(tok(2), { gameNumber: 1 });
  assert.equal(engine.state?.status, 'playing');
  assert.equal(engine.state?.gameNumber, 2);
  assert.equal(engine.state?.rematchReadyIds.length, 0);
});
