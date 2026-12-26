import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SlingPuckRoom,
  type DurableObjectStateLike,
  type SlingPuckWorkerEnv,
} from '../cloudflare/slingpuck-worker';
import { SLINGPUCK_AVATAR_URL_PREFIX, SLINGPUCK_COUNTDOWN_TOTAL_MS } from '../src/slingpuck/onlineProtocol';
import {
  SLINGPUCK_MIN_ALARM_DELAY_MS,
  type PersistedSlingPuckRoomState,
} from '../src/slingpuck/slingPuckRoomEngine';

const tok = (n: number) => `sp_worker_tok_${String(n).padStart(16, '0')}`;

interface FakeSocket {
  readyState: number;
  sent: Array<Record<string, unknown>>;
  closed: boolean;
  closeCode: number | null;
  addEventListener: (type: string, fn: (ev: { data?: unknown }) => void) => void;
  send: (data: string) => void;
  close: (code?: number) => void;
  accept: () => void;
  emit: (type: string, ev?: { data?: unknown }) => void;
}

function createFakeSocket(): FakeSocket {
  const listeners = new Map<string, Array<(ev: { data?: unknown }) => void>>();
  const ws: FakeSocket = {
    readyState: 1,
    sent: [],
    closed: false,
    closeCode: null,
    accept() {},
    addEventListener(type, fn) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    send(data: string) {
      ws.sent.push(JSON.parse(data) as Record<string, unknown>);
    },
    close(code?: number) {
      ws.readyState = 3;
      ws.closed = true;
      ws.closeCode = code ?? 1000;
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

const dummyEnv: SlingPuckWorkerEnv = {
  SLINGPUCK_ROOMS: {
    idFromName: (n) => n,
    get: () => ({ fetch: async () => new Response('ok') }),
  },
};

test('SlingPuckRoom worker: dead-room HTTP probe performs zero storage writes and zero alarm ops', async () => {
  const { ctx, stats } = createFakeStorage();
  const room = new SlingPuckRoom(ctx, dummyEnv);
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

test('SlingPuckRoom worker: stores avatarUrl outside slingPuckRoomState, restores on wake, deletes on leave', async () => {
  const { ctx, data, stats } = createFakeStorage();
  const room1 = new SlingPuckRoom(ctx, dummyEnv);
  await Promise.resolve();

  const fakeAvatar = `${SLINGPUCK_AVATAR_URL_PREFIX}${'A'.repeat(120)}`;
  const ws1 = createFakeSocket();
  const r1 = installWebSocketPair(ws1);
  await room1.fetch(
    new Request('https://example.com/ws?room=AVAT99', { headers: { Upgrade: 'websocket' } }),
  );
  r1();

  ws1.emit('message', {
    data: JSON.stringify({
      type: 'create',
      name: 'Host',
      avatarUrl: fakeAvatar,
      token: tok(1),
    }),
  });
  await new Promise((r) => setTimeout(r, 25));

  const saved = data.get('slingPuckRoomState') as PersistedSlingPuckRoomState;
  assert.ok(saved);
  const hostId = saved.participants[0].id;
  assert.equal(saved.participants[0].avatarUrl, undefined, 'avatarUrl must not live inside slingPuckRoomState');
  assert.equal(data.get(`slingPuckAvatar:${hostId}`), fakeAvatar);
  assert.ok(stats.lastAlarmMs !== null && stats.lastAlarmMs >= Date.now() + SLINGPUCK_MIN_ALARM_DELAY_MS - 1000);

  // Wake a fresh DO instance and verify avatar is restored into snapshot
  const room2 = new SlingPuckRoom(ctx, dummyEnv);
  await new Promise((r) => setTimeout(r, 25));
  const ws1b = createFakeSocket();
  const r1b = installWebSocketPair(ws1b);
  await room2.fetch(
    new Request('https://example.com/ws?room=AVAT99', { headers: { Upgrade: 'websocket' } }),
  );
  r1b();
  ws1b.emit('message', {
    data: JSON.stringify({ type: 'join', name: 'Host', token: tok(1) }),
  });
  await new Promise((r) => setTimeout(r, 25));

  const lastStateMsg = [...ws1b.sent].reverse().find((m) => m.type === 'state');
  const snap = lastStateMsg?.state as { participants: Array<{ avatarUrl?: string }> } | undefined;
  assert.equal(snap?.participants[0]?.avatarUrl, fakeAvatar);

  // Host leaves -> room empties -> all storage & alarm wiped
  ws1b.emit('message', { data: JSON.stringify({ type: 'leave' }) });
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(data.size, 0);
  assert.ok(stats.deleteAlls >= 1);
  assert.ok(stats.deleteAlarms >= 1);
});

test('SlingPuckRoom worker: active physics loop runs in memory with zero ctx.storage.put calls and broadcasts compact frames', async () => {
  const { ctx, stats } = createFakeStorage();
  const room = new SlingPuckRoom(ctx, dummyEnv);
  await Promise.resolve();

  const ws1 = createFakeSocket();
  const r1 = installWebSocketPair(ws1);
  await room.fetch(
    new Request('https://example.com/ws?room=LIVE60', { headers: { Upgrade: 'websocket' } }),
  );
  r1();
  ws1.emit('message', { data: JSON.stringify({ type: 'create', name: 'P1', token: tok(1) }) });
  await new Promise((r) => setTimeout(r, 20));

  const ws2 = createFakeSocket();
  const r2 = installWebSocketPair(ws2);
  await room.fetch(
    new Request('https://example.com/ws?room=LIVE60', { headers: { Upgrade: 'websocket' } }),
  );
  r2();
  ws2.emit('message', { data: JSON.stringify({ type: 'join', name: 'P2', token: tok(2) }) });
  await new Promise((r) => setTimeout(r, 20));

  ws1.emit('message', { data: JSON.stringify({ type: 'start_game' }) });
  await new Promise((r) => setTimeout(r, 25));

  // Wait for countdown -> playing transition to persist once
  await new Promise((r) => setTimeout(r, SLINGPUCK_COUNTDOWN_TOTAL_MS + 120));
  const putsDuringPlayStart = stats.puts;
  const framesBefore = ws1.sent.filter((m) => m.t === 'f').length;

  // Let ~60 Hz simulation + ~30 Hz compact frame broadcast run for ~250ms
  await new Promise((r) => setTimeout(r, 260));
  const framesAfter = ws1.sent.filter((m) => m.t === 'f').length;
  assert.ok(framesAfter > framesBefore + 2, `Expected compact frames to stream, got ${framesAfter - framesBefore}`);
  assert.equal(stats.puts, putsDuringPlayStart, 'Physics ticks must NEVER call ctx.storage.put()');

  // Verify compact frame shape
  const frame = ws1.sent.find((m) => m.t === 'f') as { t: string; p: unknown[]; d: unknown[]; c: unknown[] };
  assert.equal(frame.t, 'f');
  assert.equal(frame.p.length, 10);
  assert.equal(frame.d.length, 2);
  assert.equal(frame.c.length, 2);

  // Clean up interval by leaving
  ws1.emit('message', { data: JSON.stringify({ type: 'leave' }) });
  ws2.emit('message', { data: JSON.stringify({ type: 'leave' }) });
  await new Promise((r) => setTimeout(r, 20));
});

test('SlingPuckRoom worker: rejects 8th participant (6th spectator) with close code 1008', async () => {
  const { ctx } = createFakeStorage();
  const room = new SlingPuckRoom(ctx, dummyEnv);
  await Promise.resolve();

  const sockets: FakeSocket[] = [];
  for (let i = 1; i <= 7; i += 1) {
    const ws = createFakeSocket();
    const restore = installWebSocketPair(ws);
    await room.fetch(
      new Request('https://example.com/ws?room=FULL55', { headers: { Upgrade: 'websocket' } }),
    );
    restore();
    ws.emit('message', {
      data: JSON.stringify({
        type: i === 1 ? 'create' : 'join',
        name: `U${i}`,
        token: tok(i),
      }),
    });
    sockets.push(ws);
    await new Promise((r) => setTimeout(r, 10));
  }

  const overflow = createFakeSocket();
  const rOver = installWebSocketPair(overflow);
  await room.fetch(
    new Request('https://example.com/ws?room=FULL55', { headers: { Upgrade: 'websocket' } }),
  );
  rOver();
  overflow.emit('message', {
    data: JSON.stringify({ type: 'join', name: 'Overflow', token: tok(8) }),
  });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(overflow.closed, true);
  assert.equal(overflow.closeCode, 1008);
  assert.equal(
    overflow.sent.some((m) => m.type === 'error' && m.code === 'room_full'),
    true,
  );

  // Cleanup sockets
  for (let i = 0; i < sockets.length; i += 1) {
    sockets[i].emit('message', { data: JSON.stringify({ type: 'leave' }) });
  }
  await new Promise((r) => setTimeout(r, 20));
});
