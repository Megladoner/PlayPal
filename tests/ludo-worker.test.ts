import assert from 'node:assert/strict';
import test from 'node:test';
import { GameRoom, type Env } from '../cloudflare/worker';

interface RecordedEnvelope {
  roomCode: string;
  senderId: string;
  type: string;
  payload: unknown;
  sentAt: number;
}

type Listener = (event: { data?: unknown }) => void;

class MockSocket {
  readyState = 1;
  sent: RecordedEnvelope[] = [];
  closedWith: { code?: number; reason?: string } | null = null;
  private listeners = new Map<string, Listener[]>();

  accept(): void {}

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  send(raw: string): void {
    this.sent.push(JSON.parse(raw) as RecordedEnvelope);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.closedWith = { code, reason };
    const list = this.listeners.get('close') ?? [];
    for (const fn of list) fn({});
  }

  emitMessage(envelope: Partial<RecordedEnvelope> & { type: string }): void {
    const list = this.listeners.get('message') ?? [];
    const data = JSON.stringify({
      roomCode: envelope.roomCode ?? 'LUDO12',
      senderId: envelope.senderId ?? '',
      type: envelope.type,
      payload: envelope.payload ?? null,
      sentAt: envelope.sentAt ?? Date.now(),
    });
    for (const fn of list) fn({ data });
  }

  clearSent(): void {
    this.sent = [];
  }

  findLast(type: string): RecordedEnvelope | undefined {
    for (let i = this.sent.length - 1; i >= 0; i -= 1) {
      if (this.sent[i].type === type) return this.sent[i];
    }
    return undefined;
  }
}

class MockStorage {
  private map = new Map<string, unknown>();
  alarmAt: number | null = null;

  async get<T = unknown>(key: string): Promise<T | undefined> {
    return this.map.get(key) as T | undefined;
  }

  async put<T = unknown>(key: string, value: T): Promise<void> {
    this.map.set(key, structuredClone(value));
  }

  async delete(key: string): Promise<boolean> {
    return this.map.delete(key);
  }

  async deleteAll(): Promise<void> {
    this.map.clear();
  }

  async setAlarm(scheduledTime: number | Date): Promise<void> {
    this.alarmAt = scheduledTime instanceof Date ? scheduledTime.getTime() : scheduledTime;
  }

  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
  }
}

function makeRoom(): {
  room: GameRoom;
  storage: MockStorage;
  connect: (peer?: string, token?: string) => Promise<MockSocket>;
  status: (peer?: string, bearerToken?: string) => Promise<Response>;
} {
  const storage = new MockStorage();
  const state = {
    storage,
    blockConcurrencyWhile: async <T>(cb: () => Promise<T>) => cb(),
  };
  const room = new GameRoom(state, {} as Env);

  // Polyfill WebSocketPair / Response status 101 handling for Node test environment
  const OriginalResponse = globalThis.Response;
  const connect = async (peer?: string, token?: string): Promise<MockSocket> => {
    const serverSocket = new MockSocket();
    const clientSocket = new MockSocket();
    (globalThis as Record<string, unknown>).WebSocketPair = function MockWebSocketPair(
      this: [MockSocket, MockSocket],
    ) {
      return [clientSocket, serverSocket];
    };
    (globalThis as Record<string, unknown>).Response = class MockResponse {
      status: number;
      webSocket?: unknown;
      constructor(_body: unknown, init?: { status?: number; webSocket?: unknown }) {
        this.status = init?.status ?? 200;
        this.webSocket = init?.webSocket;
      }
      static json(data: unknown, init?: ResponseInit) {
        return OriginalResponse.json(data, init);
      }
    };

    try {
      const params = new URLSearchParams();
      if (peer) params.set('peer', peer);
      if (token) params.set('token', token);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await room.fetch(
        new Request(`https://worker.test/rooms/LUDO12${qs}`, {
          headers: { Upgrade: 'websocket' },
        }),
      );
      assert.equal(res.status, 101);
    } finally {
      globalThis.Response = OriginalResponse;
    }

    return serverSocket;
  };

  const status = async (peer?: string, bearerToken?: string): Promise<Response> => {
    const qs = peer ? `?peer=${encodeURIComponent(peer)}` : '';
    const headers: Record<string, string> = {};
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
    return room.fetch(new Request(`https://worker.test/rooms/LUDO12/status${qs}`, { headers }));
  };

  return { room, storage, connect, status };
}

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10));
}

function makeSampleGameState(
  hostPeerId: string,
  guestPeerId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    players: [
      {
        id: 'p1',
        color: 'blue',
        name: 'Alice',
        isBot: false,
        connected: true,
        isHost: true,
        ownerPeerId: hostPeerId,
      },
      {
        id: 'p2',
        color: 'red',
        name: 'Bob',
        isBot: false,
        connected: true,
        isHost: false,
        ownerPeerId: guestPeerId,
      },
    ],
    activePlayerIndex: 0,
    turnNumber: 1,
    turnPhase: 'await_roll',
    tokens: [],
    stats: {},
    ...overrides,
  };
}

async function setupStartedMatch() {
  const ctx = makeRoom();
  const host = await ctx.connect('host-1');
  host.emitMessage({
    senderId: 'host-1',
    type: 'join',
    payload: { member: { peerId: 'host-1', name: 'Alice', avatarId: 'explorer' }, maxPlayers: 2 },
  });
  await flushAsync();
  const hostTokenMsg = host.findLast('seat_token');
  assert.ok(hostTokenMsg, 'host should receive a secret seat token');
  const hostToken = (hostTokenMsg.payload as { seatToken: string }).seatToken;
  assert.ok(hostToken.length >= 32);

  const guest = await ctx.connect('guest-1');
  guest.emitMessage({
    senderId: 'guest-1',
    type: 'join',
    payload: { member: { peerId: 'guest-1', name: 'Bob', avatarId: 'robot1' } },
  });
  await flushAsync();
  const guestTokenMsg = guest.findLast('seat_token');
  assert.ok(guestTokenMsg, 'guest should receive a secret seat token');
  const guestToken = (guestTokenMsg.payload as { seatToken: string }).seatToken;
  assert.notEqual(guestToken, hostToken);

  const initialState = makeSampleGameState('host-1', 'guest-1');
  host.emitMessage({
    senderId: 'host-1',
    type: 'start_game',
    payload: initialState,
  });
  await flushAsync();

  return { ...ctx, host, hostToken, guest, guestToken, initialState };
}

test('(a) rejects game state, moves, chat, sync, leave, and forged lobby_state from an unjoined socket', async () => {
  const ctx = makeRoom();
  const legitHost = await ctx.connect('host-1');
  legitHost.emitMessage({
    senderId: 'host-1',
    type: 'join',
    payload: { member: { peerId: 'host-1', name: 'Alice', avatarId: 'explorer' }, maxPlayers: 2 },
  });
  await flushAsync();
  const legitHostToken = (legitHost.findLast('seat_token')!.payload as { seatToken: string }).seatToken;

  const legitGuest = await ctx.connect('guest-1');
  legitGuest.emitMessage({
    senderId: 'guest-1',
    type: 'join',
    payload: { member: { peerId: 'guest-1', name: 'Bob', avatarId: 'robot1' } },
  });
  await flushAsync();
  const legitGuestToken = (legitGuest.findLast('seat_token')!.payload as { seatToken: string }).seatToken;

  legitHost.emitMessage({
    senderId: 'host-1',
    type: 'start_game',
    payload: makeSampleGameState('host-1', 'guest-1'),
  });
  await flushAsync();

  legitHost.clearSent();
  legitGuest.clearSent();

  const attacker = await ctx.connect('host-1'); // NO token!
  // Must NOT receive lobby_state or game_state automatically on upgrade
  assert.equal(attacker.sent.length, 0);

  const forgedState = makeSampleGameState('host-1', 'guest-1', { turnNumber: 99, turnPhase: 'finished' });
  attacker.emitMessage({ senderId: 'host-1', type: 'game_state', payload: forgedState });
  attacker.emitMessage({ senderId: 'host-1', type: 'dice_roll', payload: { rollId: 'r1', color: 'blue', value: 6 } });
  attacker.emitMessage({ senderId: 'host-1', type: 'dice_land', payload: { rollId: 'r1', color: 'blue', value: 6, nextState: forgedState } });
  attacker.emitMessage({ senderId: 'host-1', type: 'token_move', payload: { moveId: 'm1', nextState: forgedState } });
  attacker.emitMessage({ senderId: 'host-1', type: 'chat', payload: { text: 'hijack!' } });
  attacker.emitMessage({ senderId: 'host-1', type: 'request_sync', payload: null });
  attacker.emitMessage({ senderId: 'host-1', type: 'leave', payload: { peerId: 'host-1' } });
  attacker.emitMessage({ senderId: 'server', type: 'lobby_state', payload: { roomCode: 'LUDO12', members: [] } });
  await flushAsync();

  // Neither legitimate player received any injected broadcast
  assert.equal(legitHost.sent.length, 0);
  assert.equal(legitGuest.sent.length, 0);
  // Every attacker message was rejected with an error
  assert.equal(attacker.sent.length, 8);
  assert.ok(attacker.sent.every((m) => m.type === 'error'));

  // Room state is intact & host is still a member (only when presenting the valid Bearer token)
  const unauthStatus = await (await ctx.status('host-1')).json() as { exists: boolean; isMember: boolean; status: string };
  assert.equal(unauthStatus.exists, true);
  assert.equal(unauthStatus.isMember, false);
  assert.equal(unauthStatus.status, 'playing');

  const authStatusResp = await ctx.status('host-1', legitHostToken);
  const authStatusText = await authStatusResp.text();
  assert.equal(authStatusText.includes(legitHostToken), false);
  assert.equal(authStatusText.includes(legitGuestToken), false);
  const authStatus = JSON.parse(authStatusText) as { isMember: boolean };
  assert.equal(authStatus.isMember, true);
});

test('(b) rejects spoofed senderId, non-host controls, out-of-turn moves, ownership tampering, and tokenless rejoins', async () => {
  const { connect, host, hostToken, guest, guestToken, initialState } = await setupStartedMatch();

  // Verify secret tokens never appear in lobby_state or game_state broadcasts
  for (const msg of [...host.sent, ...guest.sent]) {
    if (msg.type === 'seat_token') continue;
    const raw = JSON.stringify(msg);
    assert.equal(raw.includes(hostToken), false, `token leaked in ${msg.type}`);
    assert.equal(raw.includes(guestToken), false, `token leaked in ${msg.type}`);
  }

  host.clearSent();
  guest.clearSent();

  // 1. Guest spoofs host's senderId on host-only actions and out-of-turn moves
  guest.emitMessage({ senderId: 'host-1', type: 'lobby_settings', payload: { maxPlayers: 4 } });
  guest.emitMessage({ senderId: 'host-1', type: 'start_game', payload: initialState });
  guest.emitMessage({ senderId: 'host-1', type: 'dice_roll', payload: { rollId: 'r1', color: 'blue', value: 6 } });
  guest.emitMessage({ senderId: 'host-1', type: 'game_state', payload: makeSampleGameState('host-1', 'guest-1', { turnNumber: 2 }) });
  guest.emitMessage({ senderId: 'server', type: 'lobby_state', payload: { roomCode: 'LUDO12', members: [] } });
  guest.emitMessage({ senderId: 'server', type: 'seat_token', payload: { seatToken: 'fake' } });
  await flushAsync();

  assert.equal(host.sent.length, 0);
  assert.ok(guest.sent.every((m) => m.type === 'error'));
  assert.equal(guest.sent.length, 6);

  // 2. Host tries to tamper with seat ownership in game_state
  host.clearSent();
  guest.clearSent();
  const tamperedState = makeSampleGameState('host-1', 'host-1'); // stole guest's seat
  host.emitMessage({ senderId: 'host-1', type: 'game_state', payload: tamperedState });
  await flushAsync();
  assert.equal(host.findLast('error')?.type, 'error');
  assert.equal(guest.sent.length, 0);

  // 3. Guest tries to force host to leave via payload.peerId + senderId spoofing
  guest.clearSent();
  host.clearSent();
  const impostor = await connect('host-1');
  impostor.emitMessage({
    senderId: 'host-1',
    type: 'join',
    payload: { member: { peerId: 'host-1', name: 'Evil', avatarId: 'robot1' }, seatToken: 'wrong-token' },
  });
  await flushAsync();
  assert.equal(impostor.findLast('lobby_error')?.type, 'lobby_error');
  assert.equal((impostor.findLast('lobby_error')!.payload as { code: string }).code, 'invalid_token');
  // Legitimate host socket must NOT have been replaced or closed
  assert.equal(host.closedWith, null);
});

test('(c) allows valid member/host turn flow, post-animation confirmation, chat sanitization, away override, leave, and token reconnect', async () => {
  const { connect, status, host, hostToken, guest, guestToken, initialState } = await setupStartedMatch();

  // Reconnect test: close guest socket, reconnect with valid token -> immediately restored with lobby + game state
  guest.close(1006, 'Network drop');
  await flushAsync();
  const hostAfterDrop = host.findLast('lobby_state')!.payload as { members: Array<{ peerId: string; connected: boolean }> };
  assert.equal(hostAfterDrop.members.find((m) => m.peerId === 'guest-1')?.connected, false);

  // While guest is disconnected, host IS allowed to roll on behalf of the away seat if it's guest's turn
  host.clearSent();
  host.emitMessage({ senderId: 'host-1', type: 'dice_roll', payload: { rollId: 'r1', color: 'blue', value: 4 } });
  await flushAsync();
  const afterRollState = makeSampleGameState('host-1', 'guest-1', { turnPhase: 'await_move', diceValue: 4 });
  host.emitMessage({
    senderId: 'host-1',
    type: 'dice_land',
    payload: { rollId: 'r1', color: 'blue', value: 4, nextState: afterRollState },
  });
  await flushAsync();

  // Host executes token move that advances turn to guest (activePlayerIndex: 1)
  const afterMoveState = makeSampleGameState('host-1', 'guest-1', {
    turnPhase: 'await_roll',
    activePlayerIndex: 1,
    turnNumber: 2,
  });
  host.emitMessage({
    senderId: 'host-1',
    type: 'token_move',
    payload: { moveId: 'm1', nextState: afterMoveState },
  });
  await flushAsync();

  // Host sends post-animation game_state confirmation for the same turnNumber/activePlayerIndex -> ACCEPTED!
  host.clearSent();
  host.emitMessage({
    senderId: 'host-1',
    type: 'game_state',
    payload: afterMoveState,
  });
  await flushAsync();
  assert.equal(host.findLast('error'), undefined);

  // Host takes away-player roll while guest is still disconnected -> ACCEPTED!
  host.emitMessage({ senderId: 'host-1', type: 'dice_roll', payload: { rollId: 'r2', color: 'red', value: 2 } });
  await flushAsync();
  assert.equal(host.findLast('error'), undefined);

  // Guest reconnects with valid token -> immediately gets lobby_state + latest game_state
  const guestReconnected = await connect('guest-1', guestToken);
  await flushAsync();
  assert.ok(guestReconnected.findLast('lobby_state'));
  const syncedState = guestReconnected.findLast('game_state')!.payload as { turnNumber: number; activePlayerIndex: number };
  assert.equal(syncedState.turnNumber, 2);
  assert.equal(syncedState.activePlayerIndex, 1);

  // Now that guest is back online, host can NO longer roll for guest's seat
  host.clearSent();
  host.emitMessage({ senderId: 'host-1', type: 'dice_roll', payload: { rollId: 'r3', color: 'red', value: 5 } });
  await flushAsync();
  assert.equal((host.findLast('error')?.payload as { code: string }).code, 'not_your_turn');

  // Guest chats while trying to spoof senderId/senderName/senderColor -> server enforces verified identity
  host.clearSent();
  guestReconnected.emitMessage({
    senderId: 'host-1',
    type: 'chat',
    payload: { id: 'c1', senderName: 'FakeHost', senderColor: 'system', text: '  gg\u0000 friend!  ' },
  });
  await flushAsync();
  const chatMsg = host.findLast('chat');
  assert.ok(chatMsg);
  assert.equal(chatMsg.senderId, 'guest-1');
  const chatPayload = chatMsg.payload as { senderName: string; senderColor: string; text: string };
  assert.equal(chatPayload.senderName, 'Bob');
  assert.equal(chatPayload.senderColor, 'blue');
  assert.equal(chatPayload.text, 'gg  friend!');

  // Guest sends leave trying to kick host via payload.peerId -> ONLY guest is removed, host remains
  guestReconnected.emitMessage({
    senderId: 'host-1',
    type: 'leave',
    payload: { peerId: 'host-1' },
  });
  await flushAsync();

  const hostStatus = await (await status('host-1', hostToken)).json() as { exists: boolean; isMember: boolean; players: number };
  const guestStatus = await (await status('guest-1', guestToken)).json() as { isMember: boolean };
  assert.equal(hostStatus.exists, true);
  assert.equal(hostStatus.isMember, true);
  assert.equal(hostStatus.players, 1);
  assert.equal(guestStatus.isMember, false);

  // Keep reference to initialState used
  assert.equal(initialState.players.length, 2);
});

test('(d) supports reversible AI takeover, enforces mutual rematch voting, and rejects stale state regressions', async () => {
  const { host, guest } = await setupStartedMatch();

  // 1. Guest turns AI takeover ON mid-match -> host can now play guest's turn
  host.clearSent();
  guest.clearSent();
  guest.emitMessage({
    senderId: 'guest-1',
    type: 'set_ai_takeover',
    payload: { enabled: true },
  });
  await flushAsync();

  const lobbyWithAi = host.findLast('lobby_state')!.payload as { aiTakeoverPeerIds?: string[] };
  assert.deepEqual(lobbyWithAi.aiTakeoverPeerIds, ['guest-1']);
  const stateWithAi = host.findLast('game_state')!.payload as {
    players: Array<{ ownerPeerId?: string; aiTakeover?: boolean; isBot: boolean }>;
  };
  const guestSeat = stateWithAi.players.find((p) => p.ownerPeerId === 'guest-1');
  assert.equal(guestSeat?.aiTakeover, true);
  assert.equal(guestSeat?.isBot, false);

  // Move to guest's turn (index 1, with monotonic stats)
  const afterHostRoll = makeSampleGameState('host-1', 'guest-1', {
    turnPhase: 'await_move',
    diceValue: 3,
    stats: { blue: { totalRolls: 1, movesMade: 0 } },
  });
  host.emitMessage({
    senderId: 'host-1',
    type: 'dice_land',
    payload: { rollId: 'r1', color: 'blue', value: 3, nextState: afterHostRoll },
  });
  await flushAsync();

  // Stale regression (lower stats total) must be REJECTED
  host.clearSent();
  host.emitMessage({
    senderId: 'host-1',
    type: 'game_state',
    payload: makeSampleGameState('host-1', 'guest-1', {
      turnPhase: 'await_roll',
      stats: { blue: { totalRolls: 0, movesMade: 0 } },
    }),
  });
  await flushAsync();
  assert.equal((host.findLast('error')?.payload as { code: string }).code, 'stale_state');

  const guestTurnState = makeSampleGameState('host-1', 'guest-1', {
    activePlayerIndex: 1,
    turnNumber: 2,
    turnPhase: 'await_roll',
    stats: { blue: { totalRolls: 1, movesMade: 1 } },
  });
  host.emitMessage({
    senderId: 'host-1',
    type: 'token_move',
    payload: { moveId: 'm1', nextState: guestTurnState },
  });
  await flushAsync();

  // Host IS allowed to roll for guest while AI takeover is ON
  host.clearSent();
  host.emitMessage({
    senderId: 'host-1',
    type: 'dice_roll',
    payload: { rollId: 'r2', color: 'red', value: 5 },
  });
  await flushAsync();
  assert.equal(host.findLast('error'), undefined);

  // Guest turns AI takeover OFF -> host can no longer act for guest
  guest.emitMessage({
    senderId: 'guest-1',
    type: 'set_ai_takeover',
    payload: { enabled: false },
  });
  await flushAsync();
  host.clearSent();
  host.emitMessage({
    senderId: 'host-1',
    type: 'dice_roll',
    payload: { rollId: 'r3', color: 'red', value: 2 },
  });
  await flushAsync();
  assert.equal((host.findLast('error')?.payload as { code: string }).code, 'not_your_turn');

  // 2. Guest finishes match -> server broadcasts lobby_state status='finished' and requires mutual rematch
  host.clearSent();
  guest.clearSent();
  const finishedState = makeSampleGameState('host-1', 'guest-1', {
    activePlayerIndex: 1,
    turnNumber: 12,
    turnPhase: 'finished',
    stats: { blue: { totalRolls: 1, movesMade: 1 }, red: { totalRolls: 1, movesMade: 1 } },
  });
  guest.emitMessage({
    senderId: 'guest-1',
    type: 'token_move',
    payload: { moveId: 'm-win', nextState: finishedState },
  });
  await flushAsync();

  assert.equal(
    (host.findLast('lobby_state')?.payload as { status: string }).status,
    'finished',
  );

  // Host tries to force start_game without everyone voting -> REJECTED!
  host.clearSent();
  host.emitMessage({
    senderId: 'host-1',
    type: 'start_game',
    payload: makeSampleGameState('host-1', 'guest-1'),
  });
  await flushAsync();
  assert.equal((host.findLast('error')?.payload as { code: string }).code, 'rematch_not_ready');

  // Host votes ready -> still rejected until guest accepts
  host.emitMessage({ senderId: 'host-1', type: 'rematch_vote', payload: { ready: true } });
  await flushAsync();
  host.clearSent();
  host.emitMessage({
    senderId: 'host-1',
    type: 'start_game',
    payload: makeSampleGameState('host-1', 'guest-1'),
  });
  await flushAsync();
  assert.equal((host.findLast('error')?.payload as { code: string }).code, 'rematch_not_ready');

  // Guest accepts rematch -> start_game succeeds and clears rematch/AI flags
  guest.emitMessage({ senderId: 'guest-1', type: 'rematch_vote', payload: { ready: true } });
  await flushAsync();
  host.clearSent();
  guest.clearSent();
  host.emitMessage({
    senderId: 'host-1',
    type: 'start_game',
    payload: makeSampleGameState('host-1', 'guest-1'),
  });
  await flushAsync();
  assert.equal(host.findLast('error'), undefined);
  const startedLobby = guest.findLast('lobby_state')!.payload as {
    status: string;
    rematchReadyIds: string[];
    aiTakeoverPeerIds: string[];
  };
  assert.equal(startedLobby.status, 'playing');
  assert.deepEqual(startedLobby.rematchReadyIds, []);
  assert.deepEqual(startedLobby.aiTakeoverPeerIds, []);
});

