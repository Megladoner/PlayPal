import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { FlappyRoom } from '../cloudflare/flappy-worker.ts';
import { MIN_ALARM_DELAY_MS } from '../src/flappy/flappyRoomEngine.ts';

const realNow = Date.now;
const clock = { t: 1_000_000 };
test.before(() => (Date.now = () => clock.t));
test.after(() => (Date.now = realNow));

function setup() {
  const log = { puts: 0, alarms: [] as Array<{ at: number; delay: number }>, pending: null as number | null };
  let saved: unknown;
  const ctx = {
    storage: {
      get: async <T>() => saved as T | undefined,
      put: async (_k: string, v: unknown) => {
        log.puts += 1;
        saved = structuredClone(v);
      },
      deleteAll: async () => void (saved = undefined),
      setAlarm: async (at: number) => {
        log.alarms.push({ at, delay: at - clock.t });
        log.pending = at;
      },
      deleteAlarm: async () => void (log.pending = null),
    },
    blockConcurrencyWhile: <T>(fn: () => Promise<T>) => fn(),
  };
  const room = new FlappyRoom(ctx);
  const socket = () => {
    const inbox: any[] = [];
    return { readyState: 1, inbox, send: (d: string) => inbox.push(JSON.parse(d)), close() {} } as unknown as WebSocket & { inbox: any[] };
  };
  const say = (ws: WebSocket, msg: object) => room.handleMessage(ws, 'ABC234', JSON.stringify(msg));
  return { room, ctx, log, socket, say };
}

async function duel() {
  const s = setup();
  const a = s.socket();
  const b = s.socket();
  await s.say(a, { type: 'create', token: 'host-token-00000000', name: 'A' });
  await s.say(b, { type: 'join', token: 'guest-token-0000000', name: 'B' });
  await s.say(a, { type: 'start' });
  return { ...s, a, b };
}

test('connected play sets no alarms and previews never touch storage', async () => {
  const { log, say, a, b } = await duel();
  const puts = log.puts;
  clock.t += 5_000;
  for (let i = 1; i <= 100; i += 1) {
    clock.t += 100;
    await say(a, { type: 'bird_preview', y: 200, vy: 0, angle: 0, score: 0, alive: true, tick: i * 6, gameNumber: 1 });
    await say(b, { type: 'bird_preview', y: 210, vy: 0, angle: 0, score: 0, alive: true, tick: i * 6, gameNumber: 1 });
  }
  assert.equal(log.puts, puts);
  assert.equal(log.alarms.length, 0);
  assert.equal(log.pending, null);
  assert.equal(b.inbox.filter((m) => m.type === 'bird_preview').length, 100);
});

test('sockets without a seat cannot relay', async () => {
  const { say, socket, b } = await duel();
  await say(socket(), { type: 'bird_preview', gameNumber: 1, alive: true });
  assert.equal(b.inbox.filter((m) => m.type === 'bird_preview').length, 0);
});

test('a disconnect holds one 90 s alarm; a reconnect removes it', async () => {
  const { room, log, say, socket, b } = await duel();
  await room.handleDisconnect(b);
  assert.deepEqual(log.alarms.map((x) => x.delay), [90_000]);
  await say(socket(), { type: 'join', token: 'guest-token-0000000' });
  assert.equal(log.pending, null);
});

test('finished rooms schedule exactly one 30 minute cleanup, even after everyone leaves', async () => {
  const { room, log, say, a, b } = await duel();
  clock.t += 30_000;
  await say(a, { type: 'die', score: 1, tick: 300, gameNumber: 1 });
  await say(b, { type: 'die', score: 2, tick: 400, gameNumber: 1 });
  await room.handleDisconnect(a);
  await room.handleDisconnect(b);
  assert.deepEqual(log.alarms.map((x) => x.delay), [30 * 60_000]);
  clock.t += 30 * 60_000;
  await room.alarm();
  assert.equal(log.alarms.length, 1);
  assert.deepEqual(await (await room.fetch(new Request('https://x/api/rooms/ABC234'))).json(), { exists: false });
});

test('near deadlines are floored at MIN_ALARM_DELAY_MS', async () => {
  const { room, log, a, b } = await duel();
  assert.ok(MIN_ALARM_DELAY_MS >= 5_000);
  await room.handleDisconnect(a);
  clock.t += 89_000;
  await room.handleDisconnect(b);
  clock.t += 1_000;
  await room.alarm();
  assert.ok(log.alarms.every((x) => x.delay >= MIN_ALARM_DELAY_MS), JSON.stringify(log.alarms));
});

test('an expired room is cleared as soon as the object wakes', async () => {
  const { ctx, say, a, b, log } = await duel();
  clock.t += 30_000;
  await say(a, { type: 'die', score: 1, tick: 300, gameNumber: 1 });
  await say(b, { type: 'die', score: 2, tick: 400, gameNumber: 1 });
  clock.t += 31 * 60_000;
  const woken = new FlappyRoom(ctx);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(await (await woken.fetch(new Request('https://x/api/rooms/ABC234'))).json(), { exists: false });
  assert.equal(log.pending, null);
});

test('health and routing', async () => {
  const env = {} as never;
  assert.equal((await worker.fetch(new Request('https://x/health'), env)).status, 200);
  assert.equal((await worker.fetch(new Request('https://x/ws?room=bad'), env)).status, 400);
});

test('mutual rematch flow broadcasts readiness and prevents instant host override', async () => {
  const { room, say, socket, a, b } = await duel();
  const spectator = socket();
  await say(spectator, { type: 'join', token: 'spec-token-00000000', name: 'Watch' });

  // Active-round rematch vote is rejected with bad_state.
  await say(a, { type: 'rematch', gameNumber: 1 });
  assert.equal(a.inbox.filter((m) => m.type === 'error').at(-1)?.code, 'bad_state');

  clock.t += 30_000;
  await say(a, { type: 'die', score: 2, tick: 300, gameNumber: 1 });
  await say(b, { type: 'die', score: 3, tick: 400, gameNumber: 1 });

  // Spectator vote is rejected.
  await say(spectator, { type: 'rematch', gameNumber: 1 });
  assert.equal(spectator.inbox.filter((m) => m.type === 'error').at(-1)?.code, 'spectator_vote');

  // Host alone does not start round 2.
  await say(a, { type: 'rematch', gameNumber: 1 });
  let latestB = b.inbox.filter((m) => m.type === 'state').at(-1)?.state;
  assert.equal(latestB.status, 'finished');
  assert.deepEqual(latestB.rematchReadyIds, ['p1']);

  // Host cancels vote cleanly.
  await say(a, { type: 'rematch', gameNumber: 1, cancel: true });
  latestB = b.inbox.filter((m) => m.type === 'state').at(-1)?.state;
  assert.deepEqual(latestB.rematchReadyIds, []);

  // Guest alone does not start round 2.
  await say(b, { type: 'rematch', gameNumber: 1 });
  let latestA = a.inbox.filter((m) => m.type === 'state').at(-1)?.state;
  assert.equal(latestA.status, 'finished');
  assert.deepEqual(latestA.rematchReadyIds, ['p2']);

  // Disconnecting guest drops their vote and stays in results.
  await room.handleDisconnect(b);
  latestA = a.inbox.filter((m) => m.type === 'state').at(-1)?.state;
  assert.equal(latestA.status, 'finished');
  assert.deepEqual(latestA.rematchReadyIds, []);

  // Reconnect guest and confirm both players must tap rematch.
  const b2 = socket();
  await say(b2, { type: 'join', token: 'guest-token-0000000', name: 'B' });
  await say(a, { type: 'rematch', gameNumber: 1 });
  await say(b2, { type: 'rematch', gameNumber: 1 });
  latestA = a.inbox.filter((m) => m.type === 'state').at(-1)?.state;
  assert.equal(latestA.status, 'playing');
  assert.equal(latestA.gameNumber, 2);
  assert.deepEqual(latestA.rematchReadyIds, []);
});

test('swap_spectator lets host promote a spectator and demote the opponent', async () => {
  const { say, socket } = setup();
  const a = socket();
  const b = socket();
  const c = socket();
  await say(a, { type: 'create', token: 'host-token-00000000', name: 'Host' });
  await say(b, { type: 'join', token: 'guest-token-0000000', name: 'Opp' });
  await say(c, { type: 'join', token: 'spec-token-00000000', name: 'Spec' });

  const hostLobby = a.inbox.filter((m) => m.type === 'state').at(-1)?.state;
  assert.deepEqual(hostLobby.spectators.map((s: any) => s.id), ['p3']);

  await say(b, { type: 'swap_spectator', spectatorId: 'p3' });
  assert.equal(b.inbox.filter((m) => m.type === 'error').at(-1)?.code, 'not_host');

  await say(a, { type: 'swap_spectator', spectatorId: 'p3' });
  const bSnap = b.inbox.filter((m) => m.type === 'state').at(-1)?.state;
  const cSnap = c.inbox.filter((m) => m.type === 'state').at(-1)?.state;
  assert.equal(bSnap.isSpectator, true);
  assert.equal(cSnap.isSpectator, false);
  assert.deepEqual(cSnap.players.map((p: any) => p.id), ['p1', 'p3']);
  assert.deepEqual(cSnap.spectators.map((s: any) => s.id), ['p2']);
});

test('dead probes write nothing and finished rooms with null finishedAt still terminate in one alarm cycle', async () => {
  const { room, log } = setup();
  let deletes = 0;
  let deleteAlarms = 0;
  let saved: any = undefined;
  const ctx = {
    storage: {
      get: async <T>() => saved as T | undefined,
      put: async (_k: string, v: unknown) => {
        saved = structuredClone(v);
      },
      deleteAll: async () => {
        deletes += 1;
        saved = undefined;
      },
      setAlarm: async (at: number) => {
        log.alarms.push({ at, delay: at - clock.t });
        log.pending = at;
      },
      deleteAlarm: async () => {
        deleteAlarms += 1;
        log.pending = null;
      },
    },
    blockConcurrencyWhile: <T>(fn: () => Promise<T>) => fn(),
  };

  // Dead room probe must never trigger storage writes or alarm operations.
  assert.deepEqual(await (await room.fetch(new Request('https://x/api/rooms/DEAD01'))).json(), { exists: false });
  assert.equal(log.puts, 0);
  assert.equal(log.alarms.length, 0);

  // Finished room with null finishedAt anchors finishedAt once and cleans up after 30 minutes.
  saved = {
    roomCode: 'LEGACY',
    status: 'finished',
    kind: 'duel',
    mode: 'standard',
    map: 'day',
    hostId: 'p1',
    players: [
      { id: 'p1', token: 'host-token-00000000', name: 'A', birdColor: 'yellow', connected: false, disconnectedAt: clock.t - 120_000, alive: false, score: 1, ticks: 60 },
    ],
    spectators: [],
    chat: [],
    seed: 1,
    gameNumber: 1,
    nextId: 2,
    startedAt: clock.t - 150_000,
    finishedAt: null,
    results: [],
    rematchReadyIds: [],
  };
  const woken = new FlappyRoom(ctx);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(saved.finishedAt, clock.t);
  assert.equal(log.alarms.length, 1);
  assert.equal(log.alarms[0]!.delay, 30 * 60_000);

  clock.t += 30 * 60_000;
  await woken.alarm();
  assert.equal(saved, undefined);
  assert.equal(log.pending, null);
  assert.equal(log.alarms.length, 1);
  assert.ok(deletes >= 1);
  assert.ok(deleteAlarms >= 1);

  // Empty finished room closes immediately with zero alarms.
  log.alarms.length = 0;
  saved = {
    roomCode: 'EMPTY1',
    status: 'finished',
    kind: 'duel',
    mode: 'standard',
    map: 'day',
    hostId: 'p1',
    players: [],
    spectators: [],
    chat: [],
    seed: 1,
    gameNumber: 1,
    nextId: 1,
    startedAt: null,
    finishedAt: clock.t,
    results: [],
    rematchReadyIds: [],
  };
  const emptyRoom = new FlappyRoom(ctx);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(saved, undefined);
  assert.equal(log.alarms.length, 0);
  assert.deepEqual(await (await emptyRoom.fetch(new Request('https://x/api/rooms/EMPTY1'))).json(), { exists: false });
});
