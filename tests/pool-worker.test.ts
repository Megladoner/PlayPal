import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PoolRoom,
  type DurableObjectStateLike,
  type PoolWorkerEnv,
} from '../cloudflare/pool-worker';
import { POOL_MIN_ALARM_DELAY_MS, type PersistedPoolRoomState } from '../src/pool/poolRoomEngine';

const tok = (n: number) => `worker_token_${String(n).padStart(16, '0')}`;

interface FakeSocket {
  readyState: number;
  sent: Array<Record<string, unknown>>;
  closed: boolean;
  addEventListener: (type: string, fn: (ev: { data?: unknown }) => void) => void;
  send: (data: string) => void;
  close: () => void;
  accept: () => void;
  emit: (type: string, ev?: { data?: unknown }) => void;
}

function createFakeSocket(): FakeSocket {
  const listeners = new Map<string, Array<(ev: { data?: unknown }) => void>>();
  const ws: FakeSocket = {
    readyState: 1,
    sent: [],
    closed: false,
    accept() {},
    addEventListener(type, fn) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    send(data: string) {
      ws.sent.push(JSON.parse(data) as Record<string, unknown>);
    },
    close() {
      ws.readyState = 3;
      ws.closed = true;
    },
    emit(type, ev = {}) {
      for (const fn of listeners.get(type) ?? []) {
        fn(ev);
      }
    },
  };
  return ws;
}

function createFakeStorage() {
  const data = new Map<string, unknown>();
  const stats = {
    puts: 0,
    setAlarms: 0,
    deleteAlarms: 0,
    deleteAlls: 0,
    lastAlarmMs: null as number | null,
  };

  const ctx: DurableObjectStateLike = {
    storage: {
      async get<T>(key: string): Promise<T | undefined> {
        return data.get(key) as T | undefined;
      },
      async put<T>(key: string, value: T): Promise<void> {
        stats.puts += 1;
        data.set(key, structuredClone(value));
      },
      async delete(key: string): Promise<boolean> {
        return data.delete(key);
      },
      async deleteAll(): Promise<void> {
        stats.deleteAlls += 1;
        data.clear();
      },
      async setAlarm(time: number | Date): Promise<void> {
        stats.setAlarms += 1;
        stats.lastAlarmMs = time instanceof Date ? time.getTime() : time;
      },
      async deleteAlarm(): Promise<void> {
        stats.deleteAlarms += 1;
        stats.lastAlarmMs = null;
      },
    },
    async blockConcurrencyWhile<T>(cb: () => Promise<T>): Promise<T> {
      return cb();
    },
  };

  return { ctx, data, stats };
}

function installWebSocketPair(serverSocket: FakeSocket) {
  const clientSocket = createFakeSocket();
  const prevPair = (globalThis as { WebSocketPair?: unknown }).WebSocketPair;
  const prevResponse = globalThis.Response;
  (globalThis as { WebSocketPair?: unknown }).WebSocketPair = class {
    0 = clientSocket;
    1 = serverSocket;
  };
  globalThis.Response = class FakeResponse extends prevResponse {
    constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: WebSocket }) {
      if (init?.status === 101) {
        super(body ?? null, { ...init, status: 200 });
        Object.defineProperty(this, 'status', { value: 101 });
        return;
      }
      super(body, init);
    }
  } as typeof Response;
  return () => {
    (globalThis as { WebSocketPair?: unknown }).WebSocketPair = prevPair;
    globalThis.Response = prevResponse;
  };
}

const dummyEnv: PoolWorkerEnv = {
  POOL_ROOMS: {
    idFromName: (n) => n,
    get: () => ({ fetch: async () => new Response('ok') }),
  },
};

test('PoolRoom worker: dead-room HTTP probe performs zero storage writes and zero alarm ops', async () => {
  const { ctx, stats } = createFakeStorage();
  const room = new PoolRoom(ctx, dummyEnv);
  await Promise.resolve();

  const res = await room.fetch(new Request('https://example.com/api/rooms/DEAD99'));
  assert.equal(res.status, 200);
  const json = (await res.json()) as { exists: boolean };
  assert.equal(json.exists, false);

  assert.equal(stats.puts, 0);
  assert.equal(stats.setAlarms, 0);
  assert.equal(stats.deleteAlarms, 0);
  assert.equal(stats.deleteAlls, 0);
});

test('PoolRoom worker: empty room closes immediately and deletes storage + alarm; wake backfills defaults', async () => {
  const { ctx, data, stats } = createFakeStorage();
  const room = new PoolRoom(ctx, dummyEnv);
  await Promise.resolve();

  const s1 = createFakeSocket();
  const restore1 = installWebSocketPair(s1);
  await room.fetch(
    new Request('https://example.com/ws?room=POOLW1', { headers: { Upgrade: 'websocket' } }),
  );
  restore1();

  s1.emit('message', {
    data: JSON.stringify({ type: 'create', name: 'Host', matchMode: '1v1', token: tok(1) }),
  });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(stats.setAlarms >= 1, true);
  assert.ok(stats.lastAlarmMs !== null && stats.lastAlarmMs >= Date.now() + POOL_MIN_ALARM_DELAY_MS - 1000);

  // Deduplication: repeated probe does not schedule duplicate alarms
  const alarmCountBefore = stats.setAlarms;
  const probeRes = await room.fetch(new Request('https://example.com/api/rooms/POOLW1'));
  assert.equal(((await probeRes.json()) as { exists: boolean }).exists, true);
  assert.equal(stats.setAlarms, alarmCountBefore);

  // Host leaves -> room is empty -> storage & alarm deleted immediately
  s1.emit('message', { data: JSON.stringify({ type: 'leave' }) });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(stats.deleteAlls >= 1, true);
  assert.equal(stats.deleteAlarms >= 1, true);
  assert.equal(data.size, 0);

  // Dead probe after close stays zero-write
  const putsAfter = stats.puts;
  const alarmsAfter = stats.setAlarms;
  const res2 = await room.fetch(new Request('https://example.com/api/rooms/POOLW1'));
  assert.equal(((await res2.json()) as { exists: boolean }).exists, false);
  assert.equal(stats.puts, putsAfter);
  assert.equal(stats.setAlarms, alarmsAfter);
});

test('PoolRoom worker: wake backfills rematchReadyIds and enforces non-host rejection', async () => {
  const { ctx, data, stats } = createFakeStorage();

  // Seed legacy state missing rematchReadyIds & nextJoinOrder
  const room1 = new PoolRoom(ctx, dummyEnv);
  await Promise.resolve();
  const wsA = createFakeSocket();
  const rA = installWebSocketPair(wsA);
  await room1.fetch(new Request('https://example.com/ws?room=POOLW2', { headers: { Upgrade: 'websocket' } }));
  rA();
  wsA.emit('message', { data: JSON.stringify({ type: 'create', name: 'A', matchMode: '1v1', token: tok(1) }) });
  await new Promise((r) => setTimeout(r, 15));

  const wsB = createFakeSocket();
  const rB = installWebSocketPair(wsB);
  await room1.fetch(new Request('https://example.com/ws?room=POOLW2', { headers: { Upgrade: 'websocket' } }));
  rB();
  wsB.emit('message', { data: JSON.stringify({ type: 'join', name: 'B', token: tok(2) }) });
  await new Promise((r) => setTimeout(r, 15));

  // Non-host trying to set mode gets rejected
  wsB.emit('message', { data: JSON.stringify({ type: 'set_mode', matchMode: '2v2' }) });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(wsB.sent.some((m) => m.type === 'error' && m.code === 'not_host'), true);

  // Strip rematchReadyIds to simulate older persisted room, then wake a fresh instance
  const saved = data.get('poolRoomState') as Partial<PersistedPoolRoomState>;
  delete saved.rematchReadyIds;
  data.set('poolRoomState', saved);

  const room2 = new PoolRoom(ctx, dummyEnv);
  await new Promise((r) => setTimeout(r, 15));
  const afterWake = data.get('poolRoomState') as PersistedPoolRoomState;
  assert.equal(Array.isArray(afterWake.rematchReadyIds), true);
  assert.equal(afterWake.participants.every((p) => p.connected === false), true);
  assert.ok(stats.setAlarms >= 1);

  // Trigger alarm on empty engine (after deleting storage) does not loop
  data.clear();
  const putsBefore = stats.puts;
  await room2.alarm();
  assert.equal(stats.puts, putsBefore);
});

test('PoolRoom worker: large custom avatars stay outside poolRoomState key and restore on wake', async () => {
  const { ctx, data } = createFakeStorage();
  const room1 = new PoolRoom(ctx, dummyEnv);
  await Promise.resolve();

  const makeAvatar = (tag: string) => `data:image/jpeg;base64,${tag.repeat(20_000)}`; // ~40 KB each

  const connectAndSend = async (msg: Record<string, unknown>) => {
    const ws = createFakeSocket();
    const restore = installWebSocketPair(ws);
    await room1.fetch(new Request('https://example.com/ws?room=AVTR1', { headers: { Upgrade: 'websocket' } }));
    restore();
    ws.emit('message', { data: JSON.stringify(msg) });
    await new Promise((r) => setTimeout(r, 15));
    return ws;
  };

  await connectAndSend({
    type: 'create',
    name: 'Host',
    matchMode: '2v2',
    avatarUrl: makeAvatar('aa'),
    token: tok(10),
  });
  await connectAndSend({
    type: 'join',
    name: 'P2',
    avatarUrl: makeAvatar('bb'),
    token: tok(11),
  });
  await connectAndSend({
    type: 'join',
    name: 'P3',
    avatarUrl: makeAvatar('cc'),
    token: tok(12),
  });
  const wsP4 = await connectAndSend({
    type: 'join',
    name: 'P4',
    avatarUrl: makeAvatar('dd'),
    token: tok(13),
  });
  assert.equal(wsP4.sent.some((m) => m.type === 'state'), true);

  // Main poolRoomState key stays well under Cloudflare DO 128 KiB value limit
  const storedState = data.get('poolRoomState') as PersistedPoolRoomState;
  const serializedSize = JSON.stringify(storedState).length;
  assert.ok(serializedSize < 30_000, `expected poolRoomState < 30KB, got ${serializedSize}`);
  assert.equal(storedState.participants.every((p) => p.avatarUrl === undefined), true);

  // Wake a fresh DO instance and verify avatars are restored in snapshots
  const room2 = new PoolRoom(ctx, dummyEnv);
  await new Promise((r) => setTimeout(r, 15));
  const wsRejoin = createFakeSocket();
  const restoreRejoin = installWebSocketPair(wsRejoin);
  await room2.fetch(new Request('https://example.com/ws?room=AVTR1', { headers: { Upgrade: 'websocket' } }));
  restoreRejoin();
  wsRejoin.emit('message', {
    data: JSON.stringify({ type: 'join', name: 'Host', token: tok(10) }),
  });
  await new Promise((r) => setTimeout(r, 20));
  const lastState = [...wsRejoin.sent].reverse().find((m) => m.type === 'state') as
    | { state?: { participants?: Array<{ name: string; avatarUrl?: string }> } }
    | undefined;
  assert.ok(lastState?.state?.participants?.length === 4);
  assert.equal(
    lastState?.state?.participants?.every((p) => Boolean(p.avatarUrl?.startsWith('data:image/jpeg;base64,'))),
    true,
  );
});

test('PoolRoom worker: spectator reconnect resumes existing slot when cap is full and receives aim_preview', async () => {
  const { ctx } = createFakeStorage();
  const room = new PoolRoom(ctx, dummyEnv);
  await Promise.resolve();

  const openSock = async () => {
    const ws = createFakeSocket();
    const restore = installWebSocketPair(ws);
    await room.fetch(new Request('https://example.com/ws?room=SPEC1', { headers: { Upgrade: 'websocket' } }));
    restore();
    return ws;
  };

  const wsP1 = await openSock();
  wsP1.emit('message', { data: JSON.stringify({ type: 'create', name: 'P1', matchMode: '1v1', token: tok(20) }) });
  await new Promise((r) => setTimeout(r, 10));

  const wsP2 = await openSock();
  wsP2.emit('message', { data: JSON.stringify({ type: 'join', name: 'P2', token: tok(21) }) });
  await new Promise((r) => setTimeout(r, 10));

  wsP1.emit('message', { data: JSON.stringify({ type: 'start_game' }) });
  await new Promise((r) => setTimeout(r, 10));

  // Fill all 5 spectator slots
  const specSockets: FakeSocket[] = [];
  for (let i = 0; i < 5; i += 1) {
    const ws = await openSock();
    ws.emit('message', { data: JSON.stringify({ type: 'join', name: `Spec${i}`, token: tok(30 + i) }) });
    await new Promise((r) => setTimeout(r, 10));
    specSockets.push(ws);
  }

  // Spectator 0 disconnects and reconnects with same token while cap (5/5) is full
  specSockets[0].emit('close');
  await new Promise((r) => setTimeout(r, 10));

  const wsSpecReconnect = await openSock();
  wsSpecReconnect.emit('message', {
    data: JSON.stringify({ type: 'join', name: 'Spec0', token: tok(30) }),
  });
  await new Promise((r) => setTimeout(r, 15));

  const rejoinedState = [...wsSpecReconnect.sent].reverse().find((m) => m.type === 'state') as
    | { state?: { yourRole?: string; status?: string } }
    | undefined;
  assert.equal(rejoinedState?.state?.yourRole, 'spectator');
  assert.equal(rejoinedState?.state?.status, 'playing');

  // Shooter sends live aim_preview -> reconnected spectator receives it without error
  wsP1.emit('message', {
    data: JSON.stringify({ type: 'aim_preview', angle: 0.42, power: 0.5 }),
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(
    wsSpecReconnect.sent.some((m) => m.type === 'aim_preview'),
    true,
  );
  assert.equal(wsSpecReconnect.closed, false);

  // Brand-new 6th spectator is rejected with room_full
  const wsExtra = await openSock();
  wsExtra.emit('message', { data: JSON.stringify({ type: 'join', name: 'Extra', token: tok(99) }) });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(
    wsExtra.sent.some((m) => m.type === 'error' && m.code === 'room_full'),
    true,
  );
});

