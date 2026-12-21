import { Chess } from 'chess.js';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AVATAR_URL_MAX_LENGTH,
  AVATAR_URL_PREFIX,
  CHAT_MAX_HISTORY,
  CHAT_MAX_LENGTH,
  ChessRoomEngine,
  DISCONNECT_GRACE_MS,
  hasOnlyKing,
  MAX_CREATE_JOIN_MESSAGE_LENGTH,
  MAX_MESSAGE_LENGTH,
  parseWsMessage,
  type PersistedRoomState,
} from '../cloudflare/chess-worker.ts';

const TOKEN_A = 'aaaa1111bbbb2222cccc3333dddd4444';
const TOKEN_B = 'eeee5555ffff6666gggg7777hhhh8888';
const TOKEN_C = 'iiii9999jjjj0000kkkk1111llll2222';

function createClock(startMs = 1_700_000_000_000) {
  let now = startMs;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

function setupTwoPlayerGame(options?: {
  timeControlId?: 'none' | '1+0' | '3+2';
  startMs?: number;
}) {
  const clock = createClock(options?.startMs);
  let calls = 0;
  // Call 1 (createRoom): 0.1 -> creator is White. Call 2 (handleStartGame): 0.9 -> keep seats.
  const engine = new ChessRoomEngine({
    now: clock.now,
    random: () => (calls++ === 0 ? 0.1 : 0.9),
  });
  const created = engine.createRoom('K7M4PX', {
    name: 'Alice',
    token: TOKEN_A,
    timeControlId: options?.timeControlId ?? 'none',
  });
  assert.equal(created.ok, true);
  assert.equal(created.seatColor, 'w');
  assert.equal(engine.state!.status, 'waiting');

  const joined = engine.joinRoom({
    name: 'Bob',
    token: TOKEN_B,
  });
  assert.equal(joined.ok, true);
  assert.equal(joined.seatColor, 'b');
  // Opponent joining must keep room in lobby until host starts
  assert.equal(engine.state!.status, 'waiting');

  const started = engine.handleStartGame(engine.state!.hostColor);
  assert.equal(started.ok, true);
  assert.equal(engine.state!.status, 'playing');
  assert.equal(engine.findSeatByToken(TOKEN_A), 'w');
  assert.equal(engine.findSeatByToken(TOKEN_B), 'b');

  return { engine, clock };
}

describe('ChessRoomEngine server rules', () => {
  it('keeps room in lobby on join, restricts start to host, allows lobby chat, and randomizes sides at start', () => {
    const engine = new ChessRoomEngine({ random: () => 0.9 });
    const created = engine.createRoom('LOBBY1', {
      name: 'Host',
      avatarId: 'explorer',
      token: TOKEN_A,
      timeControlId: '3+2',
    });
    assert.equal(created.ok, true);
    assert.equal(engine.state!.status, 'waiting');
    assert.equal(engine.state!.hostColor, created.seatColor);

    // Host cannot start alone
    const tooEarly = engine.handleStartGame(engine.state!.hostColor);
    assert.equal(tooEarly.ok, false);
    assert.equal(tooEarly.error?.code, 'need_opponent');

    // Lobby chat works before opponent joins
    assert.equal(engine.handleChat(created.seatColor!, { text: 'Welcome!' }).ok, true);

    // Guest joins and takes second seat WITHOUT auto-starting the game
    const joined = engine.joinRoom({ name: 'Guest', avatarId: 'fox', token: TOKEN_B });
    assert.equal(joined.ok, true);
    assert.equal(engine.state!.status, 'waiting');

    // Lobby chat works with both seated
    assert.equal(engine.handleChat(joined.seatColor!, { text: 'Ready!' }).ok, true);
    assert.equal(engine.state!.chat.length, 2);

    // Guest cannot start the match
    const guestStart = engine.handleStartGame(joined.seatColor!);
    assert.equal(guestStart.ok, false);
    assert.equal(guestStart.error?.code, 'not_host');

    // Host starts -> match begins cleanly
    const started = engine.handleStartGame(engine.state!.hostColor);
    assert.equal(started.ok, true);
    assert.equal(engine.state!.status, 'playing');

    // Random < 0.5 swaps seats at match start and updates hostColor
    const swapEngine = new ChessRoomEngine({ random: () => 0.1 });
    const c2 = swapEngine.createRoom('SWAP01', { name: 'A', token: TOKEN_A, timeControlId: 'none' });
    const j2 = swapEngine.joinRoom({ name: 'B', token: TOKEN_B });
    assert.equal(c2.seatColor, 'w');
    assert.equal(j2.seatColor, 'b');
    assert.equal(swapEngine.handleStartGame('w').ok, true);
    assert.equal(swapEngine.findSeatByToken(TOKEN_A), 'b');
    assert.equal(swapEngine.findSeatByToken(TOKEN_B), 'w');
    assert.equal(swapEngine.state!.hostColor, 'b');
  });

  it('handles leaving the lobby cleanly (guest frees seat, host transfers or deletes empty room)', () => {
    const engine = new ChessRoomEngine({ random: () => 0.1 });
    engine.createRoom('LEAV01', { name: 'Host', token: TOKEN_A, timeControlId: 'none' });
    engine.joinRoom({ name: 'Guest', token: TOKEN_B });

    // Guest leaves -> seat opens back up for someone else
    const guestLeave = engine.handleLeaveLobby('b');
    assert.equal(guestLeave.ok, true);
    assert.equal(engine.state!.seats.b, undefined);
    assert.equal(engine.state!.status, 'waiting');

    // New guest joins
    const joined2 = engine.joinRoom({ name: 'Guest2', token: TOKEN_C });
    assert.equal(joined2.ok, true);
    assert.equal(joined2.seatColor, 'b');

    // Host leaves -> host transfers to remaining guest
    const hostLeave = engine.handleLeaveLobby('w');
    assert.equal(hostLeave.ok, true);
    assert.equal(engine.state!.hostColor, 'b');

    // Last player leaves -> room closes & deletes storage
    const lastLeave = engine.handleLeaveLobby('b');
    assert.equal(lastLeave.ok, true);
    assert.equal(lastLeave.deleteStorage, true);
    assert.equal(engine.state!.status, 'closed');
  });

  it('always randomizes room sides and ignores client sideChoice', () => {
    const engineBlack = new ChessRoomEngine({ random: () => 0.9 });
    const resBlack = engineBlack.createRoom('RAND01', {
      name: 'Alice',
      token: TOKEN_A,
      timeControlId: 'none',
      ...({ sideChoice: 'white' } as object),
    });
    assert.equal(resBlack.ok, true);
    assert.equal(resBlack.seatColor, 'b');

    const engineWhite = new ChessRoomEngine({ random: () => 0.1 });
    const resWhite = engineWhite.createRoom('RAND02', {
      name: 'Alice',
      token: TOKEN_A,
      timeControlId: 'none',
      ...({ sideChoice: 'black' } as object),
    });
    assert.equal(resWhite.ok, true);
    assert.equal(resWhite.seatColor, 'w');
  });
  it('rejects illegal moves without changing board state or turn', () => {
    const { engine } = setupTwoPlayerGame();
    const beforeFen = engine.state!.fen;

    const illegal = engine.handleMove('w', { from: 'e2', to: 'e5' });
    assert.equal(illegal.ok, false);
    assert.equal(illegal.error?.code, 'illegal_move');
    assert.equal(engine.state!.fen, beforeFen);
    assert.equal(engine.state!.moves.length, 0);

    const badCoords = engine.handleMove('w', { from: 'z9', to: 'e4' });
    assert.equal(badCoords.ok, false);
    assert.equal(badCoords.error?.code, 'illegal_move');
  });

  it('rejects moves played out of turn', () => {
    const { engine } = setupTwoPlayerGame();

    const blackFirst = engine.handleMove('b', { from: 'e7', to: 'e5' });
    assert.equal(blackFirst.ok, false);
    assert.equal(blackFirst.error?.code, 'wrong_turn');
    assert.equal(engine.state!.moves.length, 0);

    const whiteMove = engine.handleMove('w', { from: 'e2', to: 'e4' });
    assert.equal(whiteMove.ok, true);

    const whiteTwice = engine.handleMove('w', { from: 'd2', to: 'd4' });
    assert.equal(whiteTwice.ok, false);
    assert.equal(whiteTwice.error?.code, 'wrong_turn');
    assert.equal(engine.state!.moves.length, 1);
  });

  it('allows only two seats, rejects a third player, and never leaks secret tokens', () => {
    const { engine } = setupTwoPlayerGame();

    const third = engine.joinRoom({ name: 'Eve', token: TOKEN_C });
    assert.equal(third.ok, false);
    assert.equal(third.error?.code, 'room_full');

    // Original player reconnecting with their secret token succeeds
    engine.markDisconnected('b');
    assert.equal(engine.state!.seats.b!.connected, false);
    const rejoin = engine.joinRoom({ name: 'Bob', token: TOKEN_B });
    assert.equal(rejoin.ok, true);
    assert.equal(rejoin.seatColor, 'b');
    assert.equal(engine.state!.seats.b!.connected, true);

    // Public snapshots must never contain either secret token
    const whiteSnap = JSON.stringify(engine.getPublicSnapshot('w'));
    const blackSnap = JSON.stringify(engine.getPublicSnapshot('b'));
    assert.equal(whiteSnap.includes(TOKEN_A), false);
    assert.equal(whiteSnap.includes(TOKEN_B), false);
    assert.equal(blackSnap.includes(TOKEN_A), false);
    assert.equal(blackSnap.includes(TOKEN_B), false);
  });

  it('enforces flag fall via deadline alarm and blocks late moves', () => {
    const { engine, clock } = setupTwoPlayerGame({ timeControlId: '1+0' });

    // Clock does not start until after White's first move
    assert.equal(engine.state!.turnStartedAt, null);
    clock.advance(120_000);
    assert.equal(engine.checkDeadlines(clock.now()).broadcastState, undefined);
    assert.equal(engine.state!.status, 'playing');

    assert.equal(engine.handleMove('w', { from: 'e2', to: 'e4' }).ok, true);
    const alarmAt = engine.getNextAlarmTime();
    assert.equal(alarmAt, clock.now() + 60_000);

    // Advance past Black's clock: a late move must NOT apply and must flag Black
    clock.advance(60_500);
    const lateMove = engine.handleMove('b', { from: 'e7', to: 'e5' });
    assert.equal(lateMove.ok, false);
    assert.equal(lateMove.error?.code, 'time_expired');
    assert.equal(engine.state!.status, 'finished');
    assert.equal(engine.state!.gameOver?.reason, 'timeout');
    assert.equal(engine.state!.gameOver?.winner, 'w');
    assert.equal(engine.state!.moves.length, 1);
  });

  it('detects lone king on timeout and triggers flag fall through checkDeadlines alarm', () => {
    const loneKingBoard = new Chess('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
    assert.equal(hasOnlyKing(loneKingBoard, 'b'), true);
    assert.equal(hasOnlyKing(loneKingBoard, 'w'), false);

    const { engine, clock } = setupTwoPlayerGame({ timeControlId: '1+0' });
    assert.equal(engine.handleMove('w', { from: 'e2', to: 'e4' }).ok, true);
    const alarmTime = engine.getNextAlarmTime();
    assert.notEqual(alarmTime, null);

    // Fire alarm at the scheduled deadline
    clock.advance(60_000);
    const res = engine.checkDeadlines(clock.now());
    assert.equal(res.broadcastState, true);
    assert.equal(engine.state!.status, 'finished');
    assert.equal(engine.state!.gameOver?.reason, 'timeout');
    assert.equal(engine.state!.gameOver?.winner, 'w');
    assert.equal(engine.state!.clocksMs.b, 0);
  });

  it('gives disconnected players 90s to return; awards win after move 1, closes room before move 1', () => {
    // Case A: 0 moves played -> room closes and deletes storage after 90s
    const { engine: e0, clock: c0 } = setupTwoPlayerGame();
    e0.markDisconnected('b');
    c0.advance(DISCONNECT_GRACE_MS - 1_000);
    assert.equal(e0.checkDeadlines(c0.now()).closeRoom, undefined);
    assert.equal(e0.state!.status, 'playing');

    c0.advance(1_500);
    const closedRes = e0.checkDeadlines(c0.now());
    assert.equal(closedRes.closeRoom, true);
    assert.equal(closedRes.deleteStorage, true);
    assert.equal(e0.state!.status, 'closed');

    // Case B: >= 1 move played, opponent reconnects inside 90s -> game continues
    const { engine: e1, clock: c1 } = setupTwoPlayerGame();
    assert.equal(e1.handleMove('w', { from: 'e2', to: 'e4' }).ok, true);
    e1.markDisconnected('b');
    c1.advance(45_000);
    assert.equal(e1.joinRoom({ name: 'Bob', token: TOKEN_B }).ok, true);
    c1.advance(60_000);
    assert.equal(e1.checkDeadlines(c1.now()).broadcastState, undefined);
    assert.equal(e1.state!.status, 'playing');

    // Case C: >= 1 move played, opponent stays gone 90s -> remaining player wins
    e1.markDisconnected('b');
    c1.advance(DISCONNECT_GRACE_MS);
    const winRes = e1.checkDeadlines(c1.now());
    assert.equal(winRes.broadcastState, true);
    assert.equal(e1.state!.status, 'finished');
    assert.equal(e1.state!.gameOver?.reason, 'disconnect');
    assert.equal(e1.state!.gameOver?.winner, 'w');
  });

  it('swaps colours on rematch only after both players accept and preserves persisted state', () => {
    const { engine } = setupTwoPlayerGame({ timeControlId: '3+2' });
    assert.equal(engine.handleMove('w', { from: 'f2', to: 'f3' }).ok, true);
    assert.equal(engine.handleMove('b', { from: 'e7', to: 'e5' }).ok, true);
    assert.equal(engine.handleMove('w', { from: 'g2', to: 'g4' }).ok, true);
    assert.equal(engine.handleMove('b', { from: 'd8', to: 'h4' }).ok, true);

    assert.equal(engine.state!.status, 'finished');
    assert.equal(engine.state!.gameOver?.reason, 'checkmate');
    assert.equal(engine.state!.gameOver?.winner, 'b');

    // Only White accepts so far -> stays finished
    engine.handleRematch('w');
    assert.equal(engine.state!.status, 'finished');

    // Black accepts -> new game starts with swapped colours
    engine.handleRematch('b');
    assert.equal(engine.state!.status, 'playing');
    assert.equal(engine.state!.gameNumber, 2);
    assert.equal(engine.state!.moves.length, 0);
    assert.equal(engine.state!.seats.w!.token, TOKEN_B);
    assert.equal(engine.state!.seats.b!.token, TOKEN_A);

    // Survives reload from JSON storage snapshot
    const serialized = JSON.parse(JSON.stringify(engine.state)) as PersistedRoomState;
    const restored = new ChessRoomEngine({ initialState: serialized });
    assert.equal(restored.findSeatByToken(TOKEN_B), 'w');
    assert.equal(restored.findSeatByToken(TOKEN_A), 'b');
  });

  it('caps chat messages to 200 chars, strips control chars, and retains the last 50', () => {
    const { engine, clock } = setupTwoPlayerGame();
    const longText = `Hello\u0007\nworld ${'x'.repeat(250)}`;
    const first = engine.handleChat('w', { text: longText });
    assert.equal(first.ok, true);
    assert.equal(first.chatMessage!.text.length, CHAT_MAX_LENGTH);
    assert.equal(first.chatMessage!.text.includes('\u0007'), false);

    for (let i = 0; i < 60; i += 1) {
      clock.advance(1_000);
      assert.equal(engine.handleChat('b', { text: `msg ${i}` }).ok, true);
    }
    assert.equal(engine.state!.chat.length, CHAT_MAX_HISTORY);
    assert.equal(engine.state!.chat[engine.state!.chat.length - 1].text, 'msg 59');
  });

  it('shares valid JPEG avatarUrl with opponent, preserves it across rematch, and clears it on preset switch', () => {
    const photoA = `${AVATAR_URL_PREFIX}${'A'.repeat(200)}`;
    const photoB = `${AVATAR_URL_PREFIX}${'B'.repeat(200)}`;
    let calls = 0;
    const engine = new ChessRoomEngine({ random: () => (calls++ === 0 ? 0.1 : 0.9) });

    assert.equal(
      engine.createRoom('AVAT01', {
        name: 'Alice',
        avatarId: 'explorer',
        avatarUrl: photoA,
        token: TOKEN_A,
        timeControlId: 'none',
      }).ok,
      true,
    );
    assert.equal(
      engine.joinRoom({
        name: 'Bob',
        avatarId: 'fox',
        avatarUrl: photoB,
        token: TOKEN_B,
      }).ok,
      true,
    );

    // Each player sees the opponent's photo in the lobby snapshot
    const aliceSnap = engine.getPublicSnapshot('w')!;
    const bobSnap = engine.getPublicSnapshot('b')!;
    assert.equal(aliceSnap.seats.b?.avatarUrl, photoB);
    assert.equal(bobSnap.seats.w?.avatarUrl, photoA);

    // Start, finish, rematch -> photos follow players to their swapped colors
    assert.equal(engine.handleStartGame('w').ok, true);
    assert.equal(engine.handleResign('w').ok, true);
    assert.equal(engine.handleRematch('w').ok, true);
    assert.equal(engine.handleRematch('b').ok, true);

    const afterRematchSnap = engine.getPublicSnapshot('w')!;
    assert.equal(afterRematchSnap.seats.w?.name, 'Bob');
    assert.equal(afterRematchSnap.seats.w?.avatarUrl, photoB);
    assert.equal(afterRematchSnap.seats.b?.name, 'Alice');
    assert.equal(afterRematchSnap.seats.b?.avatarUrl, photoA);

    // Switching back to preset (no avatarUrl) clears the old photo
    assert.equal(
      engine.joinRoom({
        name: 'Alice',
        avatarId: 'panda',
        avatarUrl: null,
        token: TOKEN_A,
      }).ok,
      true,
    );
    assert.equal(engine.getPublicSnapshot('w')!.seats.b?.avatarUrl, undefined);
    assert.equal(engine.getPublicSnapshot('w')!.seats.b?.avatarId, 'panda');

    // Creator idempotently re-sending create without avatarUrl also clears stale photo
    assert.equal(
      engine.joinRoom({ name: 'Bob', avatarId: 'fox', avatarUrl: photoB, token: TOKEN_B }).ok,
      true,
    );
    assert.equal(
      engine.createRoom('AVAT01', {
        name: 'Bob',
        avatarId: 'owl',
        avatarUrl: undefined,
        token: TOKEN_B,
      }).ok,
      true,
    );
    assert.equal(engine.getPublicSnapshot('b')!.seats.w?.avatarUrl, undefined);
    assert.equal(engine.getPublicSnapshot('b')!.seats.w?.avatarId, 'owl');
  });

  it('ignores oversized or non-JPEG avatarUrl values', () => {
    const oversized = `${AVATAR_URL_PREFIX}${'A'.repeat(AVATAR_URL_MAX_LENGTH)}`;
    const pngDataUrl = 'data:image/png;base64,AAAA';
    const jsUrl = 'javascript:alert(1)';
    const httpUrl = 'https://example.com/pic.jpg';
    const exactLimit = `${AVATAR_URL_PREFIX}${'C'.repeat(AVATAR_URL_MAX_LENGTH - AVATAR_URL_PREFIX.length)}`;

    const engine = new ChessRoomEngine({ random: () => 0.1 });
    engine.createRoom('AVAT02', {
      name: 'Alice',
      avatarUrl: oversized,
      token: TOKEN_A,
      timeControlId: 'none',
    });
    assert.equal(engine.getPublicSnapshot('w')!.seats.w?.avatarUrl, undefined);

    engine.joinRoom({ name: 'Bob', avatarUrl: pngDataUrl, token: TOKEN_B });
    assert.equal(engine.getPublicSnapshot('w')!.seats.b?.avatarUrl, undefined);

    engine.joinRoom({ name: 'Bob', avatarUrl: jsUrl, token: TOKEN_B });
    assert.equal(engine.getPublicSnapshot('w')!.seats.b?.avatarUrl, undefined);

    engine.joinRoom({ name: 'Bob', avatarUrl: httpUrl, token: TOKEN_B });
    assert.equal(engine.getPublicSnapshot('w')!.seats.b?.avatarUrl, undefined);

    // Exactly 48,000 characters is accepted
    assert.equal(exactLimit.length, AVATAR_URL_MAX_LENGTH);
    engine.joinRoom({ name: 'Bob', avatarUrl: exactLimit, token: TOKEN_B });
    assert.equal(engine.getPublicSnapshot('w')!.seats.b?.avatarUrl, exactLimit);
  });

  it('allows up to 64,000 chars for create/join and keeps 8,192 limit for other messages', () => {
    const bigJoin = JSON.stringify({
      type: 'join',
      name: 'Bob',
      token: TOKEN_B,
      avatarUrl: `${AVATAR_URL_PREFIX}${'A'.repeat(40_000)}`,
    });
    assert.equal(bigJoin.length > MAX_MESSAGE_LENGTH, true);
    assert.equal(bigJoin.length <= MAX_CREATE_JOIN_MESSAGE_LENGTH, true);
    assert.equal(parseWsMessage(bigJoin).ok, true);

    const bigCreate = JSON.stringify({
      type: 'create',
      name: 'Alice',
      token: TOKEN_A,
      avatarUrl: `${AVATAR_URL_PREFIX}${'B'.repeat(40_000)}`,
    });
    assert.equal(parseWsMessage(bigCreate).ok, true);

    const overCreate = JSON.stringify({
      type: 'create',
      pad: 'x'.repeat(MAX_CREATE_JOIN_MESSAGE_LENGTH),
    });
    assert.equal(parseWsMessage(overCreate).ok, false);

    const bigChat = JSON.stringify({
      type: 'chat',
      text: 'x'.repeat(MAX_MESSAGE_LENGTH + 50),
    });
    assert.equal(parseWsMessage(bigChat).ok, false);

    const bigMove = JSON.stringify({
      type: 'move',
      from: 'e2',
      to: 'e4',
      pad: 'x'.repeat(MAX_MESSAGE_LENGTH),
    });
    assert.equal(parseWsMessage(bigMove).ok, false);
  });
});
