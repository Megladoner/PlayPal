import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CarromRoomEngine,
  sanitizeCarromAvatarUrl,
} from '../src/carrom/carromRoomEngine';
import {
  CARROM_AVATAR_URL_MAX_LENGTH,
  CARROM_AVATAR_URL_PREFIX,
  CARROM_DISCONNECT_GRACE_MS,
  CARROM_MAX_SPECTATORS,
} from '../src/carrom/onlineProtocol';

const TOKENS = {
  host: 'tok_host_aaaaaaaaaaaaaaaa',
  opp: 'tok_opp_bbbbbbbbbbbbbbbbb',
  spec1: 'tok_spec1_ccccccccccccccc',
  spec2: 'tok_spec2_ddddddddddddddd',
  spec3: 'tok_spec3_eeeeeeeeeeeeeee',
  sixth: 'tok_sixth_fffffffffffffff',
};

function makeClock(start = 1_700_000_000_000) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

function createFullLobby(clock = makeClock()) {
  const engine = new CarromRoomEngine({ now: clock.now, random: () => 0.42 });
  assert.equal(
    engine.createRoom('CAR123', { name: 'Alice', token: TOKENS.host, matchMode: 'classic' }).ok,
    true,
  );
  assert.equal(engine.joinRoom({ name: 'Bob', token: TOKENS.opp }).role, 'black');
  assert.equal(engine.joinRoom({ name: 'Cara', token: TOKENS.spec1 }).role, 'spectator');
  clock.advance(10);
  assert.equal(engine.joinRoom({ name: 'Dan', token: TOKENS.spec2 }).role, 'spectator');
  clock.advance(10);
  assert.equal(engine.joinRoom({ name: 'Eli', token: TOKENS.spec3 }).role, 'spectator');
  return { engine, clock };
}

test('assigns host white, opponent black, up to 3 spectators, and rejects 6th visitor', () => {
  const { engine } = createFullLobby();
  const snap = engine.getPublicSnapshotForToken(TOKENS.host);
  assert.ok(snap);
  assert.equal(snap.seats.white?.name, 'Alice');
  assert.equal(snap.seats.black?.name, 'Bob');
  assert.equal(snap.spectators.length, CARROM_MAX_SPECTATORS);

  const sixthRes = engine.joinRoom({ name: 'Frank', token: TOKENS.sixth });
  assert.equal(sixthRes.ok, false);
  assert.equal(sixthRes.error?.code, 'room_full');
  assert.match(sixthRes.error?.message ?? '', /full/i);

  // Never leaks secret tokens in public snapshots
  const serialized = JSON.stringify(snap);
  for (const tok of Object.values(TOKENS)) {
    assert.equal(serialized.includes(tok), false);
  }
});

test('host can swap a spectator into opponent seat in lobby; non-host and mid-game swaps rejected', () => {
  const { engine } = createFullLobby();
  const initialSnap = engine.getPublicSnapshotForToken(TOKENS.host)!;
  const caraId = initialSnap.spectators.find((s) => s.name === 'Cara')!.id;

  // Non-host opponent rejected
  const oppSwap = engine.handleSwapSpectator('black', { spectatorId: caraId });
  assert.equal(oppSwap.ok, false);
  assert.equal(oppSwap.error?.code, 'not_host');

  // Spectator rejected
  const specSwap = engine.handleSwapSpectator('spectator', { spectatorId: caraId });
  assert.equal(specSwap.ok, false);
  assert.equal(specSwap.error?.code, 'spectator_not_allowed');

  // Host swap succeeds: Cara becomes black, Bob becomes spectator
  const hostSwap = engine.handleSwapSpectator('white', { spectatorId: caraId });
  assert.equal(hostSwap.ok, true);
  assert.equal(hostSwap.broadcastState, true);

  const afterSwap = engine.getPublicSnapshotForToken(TOKENS.host)!;
  assert.equal(afterSwap.seats.black?.name, 'Cara');
  assert.equal(afterSwap.spectators.some((s) => s.name === 'Bob'), true);
  assert.equal(afterSwap.spectators.some((s) => s.name === 'Cara'), false);

  // Swap blocked once playing
  assert.equal(engine.handleStartGame('white').ok, true);
  const bobId = afterSwap.spectators.find((s) => s.name === 'Bob')!.id;
  const midGameSwap = engine.handleSwapSpectator('white', { spectatorId: bobId });
  assert.equal(midGameSwap.ok, false);
  assert.equal(midGameSwap.error?.code, 'not_waiting');
});

test('host leave in lobby transfers host to opponent, else longest-waiting spectator, else closes room', () => {
  // Case 1: Host leaves while opponent is present -> opponent becomes host
  {
    const { engine } = createFullLobby();
    const res = engine.handleLeaveByToken(TOKENS.host);
    assert.equal(res.ok, true);
    assert.equal(res.closeRoom, undefined);
    const snap = engine.getPublicSnapshotForToken(TOKENS.opp)!;
    assert.equal(snap.hostSide, 'black');
    assert.equal(snap.seats.black?.isHost, true);
    assert.equal(snap.seats.white, null);
  }

  // Case 2: Both players leave -> longest-waiting spectator (Cara) is promoted to host
  {
    const { engine } = createFullLobby();
    engine.handleLeaveByToken(TOKENS.opp);
    const res = engine.handleLeaveByToken(TOKENS.host);
    assert.equal(res.ok, true);
    assert.equal(res.closeRoom, undefined);
    const snap = engine.getPublicSnapshotForToken(TOKENS.spec1)!;
    assert.equal(snap.yourRole, 'white');
    assert.equal(snap.seats.white?.name, 'Cara');
    assert.equal(snap.seats.white?.isHost, true);
    assert.equal(snap.spectators.length, 2);
  }

  // Case 3: Last participant leaves -> room closes
  {
    const engine = new CarromRoomEngine();
    engine.createRoom('EMPTY1', { name: 'Solo', token: TOKENS.host });
    const res = engine.handleLeaveByToken(TOKENS.host);
    assert.equal(res.ok, true);
    assert.equal(res.closeRoom, true);
    assert.equal(res.deleteStorage, true);
  }
});

test('spectators can only chat and all gameplay/lobby actions are rejected', () => {
  const { engine } = createFullLobby();
  assert.equal(engine.handleSetMode('spectator', { matchMode: 'tower' }).ok, false);
  assert.equal(engine.handleStartGame('spectator').ok, false);
  assert.equal(engine.handleSwapSpectator('spectator', { spectatorId: 'sp-1' }).ok, false);

  assert.equal(engine.handleStartGame('white').ok, true);
  assert.equal(
    engine.handleShoot('spectator', { strikerX: 300, angleRad: -Math.PI / 2, power: 0.7 }).error?.code,
    'spectator_not_allowed',
  );
  assert.equal(engine.handleResign('spectator').error?.code, 'spectator_not_allowed');
  assert.equal(engine.handleRematch('spectator').error?.code, 'spectator_not_allowed');

  const chatRes = engine.handleChatByToken(TOKENS.spec1, { text: 'Nice break!' });
  assert.equal(chatRes.ok, true);
  assert.equal(chatRes.chatMessage?.fromSide, null);
  assert.equal(chatRes.chatMessage?.fromSpectator, true);
  assert.equal(chatRes.chatMessage?.text, 'Nice break!');
});

test('validates turn ownership, clamps shot params, runs deterministic physics, and rejects obstructed striker', () => {
  const { engine } = createFullLobby();
  assert.equal(engine.handleStartGame('black').error?.code, 'not_host');
  assert.equal(engine.handleStartGame('white').ok, true);

  // Wrong turn rejected
  const wrongTurn = engine.handleShoot('black', {
    strikerX: 300,
    angleRad: Math.PI / 2,
    power: 0.7,
  });
  assert.equal(wrongTurn.ok, false);
  assert.equal(wrongTurn.error?.code, 'wrong_turn');

  // Valid white shot updates authoritative state & emits shot event
  const shot = engine.handleShoot('white', {
    strikerX: 300,
    angleRad: -Math.PI / 2,
    power: 1.5, // clamped to 1
  });
  assert.equal(shot.ok, true);
  assert.ok(shot.shotEvent);
  assert.equal(shot.shotEvent.power, 1);
  assert.equal(shot.shotEvent.shooterSide, 'white');
  assert.ok(shot.shotEvent.prePieces.length > 0);

  const afterSnap = engine.getPublicSnapshotForToken(TOKENS.opp)!;
  assert.equal(afterSnap.gameState.shotCount, 1);
  assert.equal(afterSnap.lastShot?.seq, 1);

  // Obstructed striker rejected when a coin sits on the baseline
  const whiteTurn = afterSnap.gameState.currentTurn;
  const g = engine.state!.gameState;
  const coin = g.pieces.find((p) => p.kind !== 'striker')!;
  coin.x = 300;
  coin.y = whiteTurn === 'white' ? 474 : 126;
  const blocked = engine.handleShoot(whiteTurn, {
    strikerX: 300,
    angleRad: whiteTurn === 'white' ? -Math.PI / 2 : Math.PI / 2,
    power: 0.5,
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error?.code, 'obstructed_striker');
});

test('late join mid-game and refresh reconnect receive full live snapshot', () => {
  const clock = makeClock();
  const engine = new CarromRoomEngine({ now: clock.now });
  engine.createRoom('LIVE01', { name: 'Alice', token: TOKENS.host });
  engine.joinRoom({ name: 'Bob', token: TOKENS.opp });
  assert.equal(engine.handleStartGame('white').ok, true);
  assert.equal(
    engine.handleShoot('white', { strikerX: 300, angleRad: -Math.PI / 2, power: 0.65 }).ok,
    true,
  );

  // Late visitor joins mid-game -> spectator with full board state
  const late = engine.joinRoom({ name: 'LateSpec', token: TOKENS.spec1 });
  assert.equal(late.ok, true);
  assert.equal(late.role, 'spectator');
  const lateSnap = engine.getPublicSnapshotForToken(TOKENS.spec1)!;
  assert.equal(lateSnap.status, 'playing');
  assert.equal(lateSnap.gameState.shotCount, 1);
  assert.equal(lateSnap.lastShot?.seq, 1);

  // Simulate refresh reconnect for Alice
  engine.markDisconnectedByToken(TOKENS.host);
  assert.equal(engine.getPublicSnapshotForToken(TOKENS.opp)!.seats.white?.connected, false);
  const rejoin = engine.joinRoom({ name: 'Alice', token: TOKENS.host });
  assert.equal(rejoin.ok, true);
  assert.equal(rejoin.role, 'white');
  assert.equal(engine.getPublicSnapshotForToken(TOKENS.host)!.seats.white?.connected, true);
});

test('explicit leave in lobby frees slot immediately; mid-game disconnect holds seat for 90s then forfeits', () => {
  // Explicit lobby leave frees opponent seat immediately
  {
    const clock = makeClock();
    const engine = new CarromRoomEngine({ now: clock.now });
    engine.createRoom('LOBBY1', { name: 'Alice', token: TOKENS.host });
    engine.joinRoom({ name: 'Bob', token: TOKENS.opp });
    assert.equal(engine.handleLeaveByToken(TOKENS.opp).ok, true);
    assert.equal(engine.getPublicSnapshotForToken(TOKENS.host)!.seats.black, null);

    // New visitor immediately gets the freed opponent seat
    const replacement = engine.joinRoom({ name: 'Cara', token: TOKENS.spec1 });
    assert.equal(replacement.role, 'black');

    // Spectator explicit leave frees spectator slot immediately
    engine.joinRoom({ name: 'Dan', token: TOKENS.spec2 });
    assert.equal(engine.getPublicSnapshotForToken(TOKENS.host)!.spectators.length, 1);
    engine.handleLeaveByToken(TOKENS.spec2);
    assert.equal(engine.getPublicSnapshotForToken(TOKENS.host)!.spectators.length, 0);
  }

  // Mid-game disconnect holds seat for 90s then awards forfeit win
  {
    const clock = makeClock();
    const engine = new CarromRoomEngine({ now: clock.now });
    engine.createRoom('HOLD90', { name: 'Alice', token: TOKENS.host });
    engine.joinRoom({ name: 'Bob', token: TOKENS.opp });
    assert.equal(engine.handleStartGame('white').ok, true);

    engine.markDisconnectedByToken(TOKENS.opp);
    clock.advance(CARROM_DISCONNECT_GRACE_MS - 1_000);
    engine.checkDeadlines(clock.now());
    assert.equal(engine.state?.status, 'playing');

    clock.advance(1_500);
    engine.checkDeadlines(clock.now());
    assert.equal(engine.state?.status, 'finished');
    assert.equal(engine.state?.gameOver?.winner, 'white');
    assert.equal(engine.state?.gameOver?.reason, 'disconnect');
  }
});

test('custom avatar sanitization accepts valid JPEG data URLs and rejects invalid/oversized ones', () => {
  const valid = `${CARROM_AVATAR_URL_PREFIX}/9j/4AAQSkZJRg==`;
  assert.equal(sanitizeCarromAvatarUrl(valid), valid);
  assert.equal(sanitizeCarromAvatarUrl('data:image/png;base64,abc'), undefined);
  assert.equal(sanitizeCarromAvatarUrl('https://evil.example/a.jpg'), undefined);
  assert.equal(
    sanitizeCarromAvatarUrl(`${CARROM_AVATAR_URL_PREFIX}${'A'.repeat(CARROM_AVATAR_URL_MAX_LENGTH)}`),
    undefined,
  );
});

test('validates live striker_preview updates, clamps bounds/power, and rejects wrong turn or spectator', () => {
  const { engine } = createFullLobby();
  assert.equal(engine.handleStartGame('white').ok, true);

  // Wrong turn and spectator rejected
  assert.equal(
    engine.handleStrikerPreview('black', { strikerX: 250, aiming: false }).error?.code,
    'wrong_turn',
  );
  assert.equal(
    engine.handleStrikerPreview('spectator', { strikerX: 250, aiming: false }).error?.code,
    'spectator_not_allowed',
  );

  // Valid white slide + aim preview updates in-memory striker position without advancing shot count
  const move = engine.handleStrikerPreview('white', {
    strikerX: 999, // clamped to baseline max
    aiming: true,
    angleRad: Math.PI / 2, // aiming back down under the baseline is allowed
    power: 1.4, // clamped to 1
  });
  assert.equal(move.ok, true);
  assert.ok(move.strikerPreview);
  assert.equal(move.strikerPreview.side, 'white');
  assert.equal(move.strikerPreview.strikerX, 436);
  assert.equal(move.strikerPreview.aiming, true);
  assert.equal(move.strikerPreview.power, 1);
  assert.equal(move.strikerPreview.angleRad, Math.PI / 2);
  assert.equal(engine.state?.gameState.shotCount, 0);
  assert.equal(engine.state?.gameState.strikerX, 436);

  // Clearing aim keeps updated strikerX
  const clearAim = engine.handleStrikerPreview('white', {
    strikerX: 240,
    aiming: false,
    angleRad: null,
    power: null,
  });
  assert.equal(clearAim.ok, true);
  assert.equal(clearAim.strikerPreview?.aiming, false);
  assert.equal(clearAim.strikerPreview?.strikerX, 240);
  assert.equal(clearAim.strikerPreview?.angleRad, null);
  assert.equal(clearAim.strikerPreview?.power, null);
});

test('no alarms scheduled during active connected match, and finished rooms never loop 50ms alarms for disconnected seats', () => {
  const clock = makeClock();
  const engine = new CarromRoomEngine({ now: clock.now });
  engine.createRoom('ALRM01', { name: 'Alice', token: TOKENS.host });
  engine.joinRoom({ name: 'Bob', token: TOKENS.opp });
  assert.equal(engine.handleStartGame('white').ok, true);

  // Active match with both players connected -> zero alarms
  assert.equal(engine.getNextAlarmTime(clock.now()), null);

  // Taking a shot does not schedule any alarm
  assert.equal(
    engine.handleShoot('white', { strikerX: 300, angleRad: -Math.PI / 2, power: 0.7 }).ok,
    true,
  );
  assert.equal(engine.getNextAlarmTime(clock.now()), null);

  // One player disconnects during active play -> exactly one 90s grace alarm
  engine.markDisconnectedByToken(TOKENS.opp);
  const graceAlarm = engine.getNextAlarmTime(clock.now());
  assert.equal(graceAlarm, clock.now() + CARROM_DISCONNECT_GRACE_MS);

  // Reconnect clears the alarm immediately
  engine.joinRoom({ name: 'Bob', token: TOKENS.opp });
  assert.equal(engine.getNextAlarmTime(clock.now()), null);

  // Match finishes via disconnect forfeit; the forfeited seat stays disconnected past 90s
  engine.markDisconnectedByToken(TOKENS.opp);
  clock.advance(CARROM_DISCONNECT_GRACE_MS);
  const forfeitRes = engine.checkDeadlines(clock.now());
  assert.equal(forfeitRes.broadcastState, true);
  assert.equal(engine.state?.status, 'finished');
  const finishedAt = engine.state!.finishedAt!;

  // Must ONLY schedule the single 30-minute finished-room cleanup alarm (never the expired 90s seat alarm)
  const expectedCleanup = finishedAt + 30 * 60_000;
  assert.equal(engine.getNextAlarmTime(clock.now()), expectedCleanup);

  // Also disconnect the other player + a spectator and advance past 90s
  engine.joinRoom({ name: 'Cara', token: TOKENS.spec1 });
  engine.markDisconnectedByToken(TOKENS.host);
  engine.markDisconnectedByToken(TOKENS.spec1);
  clock.advance(CARROM_DISCONNECT_GRACE_MS + 60_000);
  const tickRes = engine.checkDeadlines(clock.now());
  assert.equal(tickRes.closeRoom, undefined);
  assert.equal(engine.getNextAlarmTime(clock.now()), expectedCleanup);

  // At 30m after finish, room closes cleanly with deleteStorage and zero remaining alarms
  clock.advance(30 * 60_000);
  const cleanupRes = engine.checkDeadlines(clock.now());
  assert.equal(cleanupRes.closeRoom, true);
  assert.equal(cleanupRes.deleteStorage, true);
  assert.equal(engine.getNextAlarmTime(clock.now()), null);
});

test('validates Tower foul_return choices server-side (blocks spectator and wrong side)', () => {
  const engine = new CarromRoomEngine();
  engine.createRoom('TOWR01', { name: 'Alice', token: TOKENS.host, matchMode: 'tower' });
  engine.joinRoom({ name: 'Bob', token: TOKENS.opp });
  engine.joinRoom({ name: 'Cara', token: TOKENS.spec1 });
  assert.equal(engine.handleStartGame('white').ok, true);

  const g = engine.state!.gameState;
  g.pieces = g.pieces.filter((p) => !['w-1', 'b-1', 'b-2'].includes(p.id));
  g.playerPotted = {
    white: { white: 1, black: 2 },
    black: { white: 0, black: 0 },
  };
  g.turnPhase = 'penalty';
  g.pendingPenalty = {
    side: 'white',
    canReturnWhite: true,
    canReturnTwoBlack: true,
    queenReturned: false,
  };

  assert.equal(engine.handleTowerFoulChoice('spectator', { choice: 'white' }).error?.code, 'spectator_not_allowed');
  assert.equal(engine.handleTowerFoulChoice('black', { choice: 'white' }).ok, false);

  const okRes = engine.handleTowerFoulChoice('white', { choice: 'two-black' });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.broadcastState, true);
  assert.equal(engine.state!.gameState.turnPhase, 'aiming');
  assert.equal(engine.state!.gameState.currentTurn, 'black');
  assert.equal(engine.state!.gameState.pendingPenalty, null);
  assert.deepEqual(engine.state!.gameState.playerPotted?.white, { white: 1, black: 0 });
});

test('validates Tower coin toss server-side (RNG flip, blocks spectator & non-winner, applies 2-turn penalty)', () => {
  // Deterministic randomFn < 0.5 -> 'heads'
  const engine = new CarromRoomEngine({ random: () => 0.1 });
  engine.createRoom('TOSS01', { name: 'Alice', token: TOKENS.host, matchMode: 'tower' });
  engine.joinRoom({ name: 'Bob', token: TOKENS.opp });
  engine.joinRoom({ name: 'Cara', token: TOKENS.spec1 });
  assert.equal(engine.handleStartGame('white').ok, true);

  const g = engine.state!.gameState;
  // Set up Queen + 1 Black left, 0 White left; Alice has 0 White, Bob has 9 White
  g.pieces = g.pieces.filter((p) => p.kind === 'striker' || p.kind === 'queen' || p.id === 'b-1');
  g.playerPotted = {
    white: { white: 0, black: 8 },
    black: { white: 9, black: 0 },
  };
  g.turnPhase = 'toss';
  g.pendingToss = {
    stage: 'calling',
    missing: ['white'],
    callerSide: 'white',
    calls: { white: null, black: null },
    flipResult: null,
    winner: null,
    chosenSupplier: null,
    actualSupplier: null,
    resumeTurn: 'white',
    penaltyTriggered: false,
    forcedFallback: false,
    tossId: 12,
  };

  // Spectator cannot call
  assert.equal(engine.handleTowerTossCall('spectator', { face: 'heads' }).error?.code, 'spectator_not_allowed');
  // Invalid face rejected
  assert.equal(engine.handleTowerTossCall('white', { face: 'edge' }).error?.code, 'invalid_face');

  // Bob calls 'heads' -> RNG returns 0.1 ('heads') -> Bob wins
  const callRes = engine.handleTowerTossCall('black', { face: 'heads' });
  assert.equal(callRes.ok, true);
  assert.equal(callRes.broadcastState, true);
  assert.equal(engine.state!.gameState.pendingToss?.flipResult, 'heads');
  assert.equal(engine.state!.gameState.pendingToss?.winner, 'black');
  assert.deepEqual(engine.state!.gameState.pendingToss?.calls, { white: 'tails', black: 'heads' });

  // Spectator and loser (White) cannot choose supplier
  assert.equal(engine.handleTowerTossChoice('spectator', { choice: 'opponent' }).error?.code, 'spectator_not_allowed');
  assert.equal(engine.handleTowerTossChoice('white', { choice: 'self' }).ok, false);

  // Bob chooses opponent (Alice), who has 0 White -> Bob supplies 1W and gets 2 consecutive turns
  const chooseRes = engine.handleTowerTossChoice('black', { choice: 'opponent' });
  assert.equal(chooseRes.ok, true);
  assert.equal(chooseRes.broadcastState, true);
  assert.equal(engine.state!.gameState.turnPhase, 'aiming');
  assert.equal(engine.state!.gameState.pendingToss, null);
  assert.equal(engine.state!.gameState.currentTurn, 'black');
  assert.equal(engine.state!.gameState.extraTurns?.black, 1);
  assert.deepEqual(engine.state!.gameState.playerPotted?.black, { white: 8, black: 0 });
  assert.equal(engine.state!.gameState.pieces.filter((p) => p.kind === 'white').length, 1);
});

