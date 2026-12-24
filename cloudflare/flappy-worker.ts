/**
 * Cloudflare Worker + Durable Object for PlayPal Flappy Bird rooms.
 * Deploy separately as `playpal-flappy-rooms`:
 *   wrangler deploy --config cloudflare/flappy-wrangler.jsonc
 *
 * Birds are simulated on each device from a shared seed. The room only referees
 * results and relays live positions, so a connected match needs no alarms.
 */

import {
  FlappyRoomEngine,
  MIN_ALARM_DELAY_MS,
  sanitizeFlappyToken,
  type FlappyActionResult,
  type PersistedFlappyRoomState,
} from '../src/flappy/flappyRoomEngine';
import { sanitizeFlappyRoomCode } from '../src/flappy/onlineProtocol';

export interface FlappyWorkerEnv {
  FLAPPY_ROOMS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
}

export interface DurableObjectStateLike {
  storage: {
    get<T = unknown>(key: string): Promise<T | undefined>;
    put<T = unknown>(key: string, value: T): Promise<void>;
    deleteAll(): Promise<void>;
    setAlarm(scheduledTime: number): Promise<void>;
    deleteAlarm(): Promise<void>;
  };
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

const ROOM_STATE_KEY = 'flappyRoomState';
const MAX_MESSAGE_LENGTH = 2_048;
const MIN_PREVIEW_GAP_MS = 30;
const WS_OPEN = 1;
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });

const finite = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : 0;

export class FlappyRoom {
  private readonly ctx: DurableObjectStateLike;
  private engine = new FlappyRoomEngine();
  private tokens = new Map<WebSocket, string>();
  private sockets = new Map<string, WebSocket>();
  private lastPreviewAt = new Map<string, number>();
  /** undefined = unknown after a wake, null = no alarm set. */
  private lastScheduledAlarmMs: number | null | undefined = undefined;

  constructor(ctx: DurableObjectStateLike, _env?: FlappyWorkerEnv) {
    this.ctx = ctx;
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<PersistedFlappyRoomState>(ROOM_STATE_KEY);
      if (!saved) return;
      // Sockets do not survive a restart, so everyone starts as disconnected.
      const now = Date.now();
      for (const seat of [...saved.players, ...saved.spectators]) {
        if (seat.connected) {
          seat.connected = false;
          seat.disconnectedAt = now;
        }
      }
      if (!Array.isArray(saved.rematchReadyIds)) saved.rematchReadyIds = [];
      this.engine.state = saved;
      this.engine.checkDeadlines();
      await this.persist();
    });
  }

  private async clearAlarm(): Promise<void> {
    if (this.lastScheduledAlarmMs === null) return;
    this.lastScheduledAlarmMs = null;
    await this.ctx.storage.deleteAlarm();
  }

  private async schedule(): Promise<void> {
    const next = this.engine.getNextAlarmTime();
    if (next === null || !Number.isFinite(next)) return this.clearAlarm();
    const now = Date.now();
    const target = Math.max(now + MIN_ALARM_DELAY_MS, Math.ceil(next));
    const current = this.lastScheduledAlarmMs;
    // Keep an alarm that already covers this deadline.
    if (typeof current === 'number' && current > now && current >= next && current <= target) return;
    this.lastScheduledAlarmMs = target;
    await this.ctx.storage.setAlarm(target);
  }

  private async persist(): Promise<void> {
    if (!this.engine.state) {
      this.lastScheduledAlarmMs = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.ctx.storage.put(ROOM_STATE_KEY, this.engine.state);
    await this.schedule();
  }

  private send(ws: WebSocket, data: unknown): void {
    try {
      if (ws.readyState === WS_OPEN) ws.send(JSON.stringify(data));
    } catch {
      // Socket closed mid-send
    }
  }

  private broadcastState(): void {
    for (const [token, ws] of this.sockets) {
      const state = this.engine.snapshot(token);
      if (state) this.send(ws, { type: 'state', state });
    }
  }

  private async apply(result: FlappyActionResult): Promise<void> {
    if (result.closeRoom) {
      for (const ws of this.tokens.keys()) {
        this.send(ws, { type: 'room_closed', message: 'This room has closed.' });
        try {
          ws.close(1000, 'Room closed');
        } catch {
          // already closed
        }
      }
      this.tokens.clear();
      this.sockets.clear();
    } else if (result.changed) {
      this.broadcastState();
    } else {
      return;
    }
    await this.persist();
  }

  async alarm(): Promise<void> {
    this.lastScheduledAlarmMs = null;
    const result = this.engine.checkDeadlines();
    if (result.changed || result.closeRoom) await this.apply(result);
    else if (this.engine.state) await this.schedule();
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/rooms/')) {
      await this.apply(this.engine.checkDeadlines());
      return json({ exists: this.engine.state !== null });
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426, headers: CORS_HEADERS });
    }
    const roomCode = sanitizeFlappyRoomCode(url.searchParams.get('room'));
    if (!roomCode) return new Response('Invalid room code', { status: 400, headers: CORS_HEADERS });

    const pair = new (globalThis as unknown as { WebSocketPair: new () => { 0: WebSocket; 1: WebSocket } })
      .WebSocketPair();
    const server = pair[1];
    (server as unknown as { accept(): void }).accept();
    server.addEventListener('message', (e: MessageEvent) => void this.handleMessage(server, roomCode, e.data));
    server.addEventListener('close', () => void this.handleDisconnect(server));
    server.addEventListener('error', () => void this.handleDisconnect(server));
    return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit & { webSocket: WebSocket });
  }

  async handleDisconnect(ws: WebSocket): Promise<void> {
    const token = this.tokens.get(ws);
    if (!token) return;
    this.tokens.delete(ws);
    if (this.sockets.get(token) !== ws) return;
    this.sockets.delete(token);
    await this.apply(this.engine.disconnect(token));
  }

  private bind(ws: WebSocket, token: string): void {
    const old = this.sockets.get(token);
    if (old && old !== ws) {
      this.tokens.delete(old);
      try {
        old.close(4001, 'Replaced by another tab');
      } catch {
        // already closed
      }
    }
    this.tokens.set(ws, token);
    this.sockets.set(token, ws);
  }

  async handleMessage(ws: WebSocket, roomCode: string, raw: unknown): Promise<void> {
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_LENGTH) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const bound = this.tokens.get(ws);

    if (msg.type === 'bird_preview') {
      if (!bound) return;
      const now = Date.now();
      if (now - (this.lastPreviewAt.get(bound) ?? 0) < MIN_PREVIEW_GAP_MS) return;
      this.lastPreviewAt.set(bound, now);
      const accepted = this.engine.preview(bound, msg);
      if (accepted) {
        const relay = {
          type: 'bird_preview',
          from: accepted.from,
          preview: {
            y: finite(msg.y, -50, 600),
            vy: finite(msg.vy, -1000, 1000),
            angle: finite(msg.angle, -2, 2),
            score: finite(msg.score, 0, 100_000),
            tick: finite(msg.tick, 0, 100_000),
            alive: msg.alive === true,
            gameNumber: msg.gameNumber,
          },
        };
        for (const [token, socket] of this.sockets) if (token !== bound) this.send(socket, relay);
        if (accepted.changed) await this.apply(accepted);
      }
      // Lazy deadlines ride on live traffic instead of alarms.
      const due = this.engine.checkDeadlines();
      if (due.changed || due.closeRoom) await this.apply(due);
      return;
    }

    if (msg.type === 'ping') {
      this.send(ws, { type: 'pong', sentAt: msg.sentAt, serverNow: Date.now() });
      if (bound) await this.apply(this.engine.checkDeadlines());
      return;
    }

    if (msg.type === 'create' || msg.type === 'join') {
      const token = sanitizeFlappyToken(msg.token);
      if (bound && bound !== token) return;
      await this.apply(this.engine.checkDeadlines());
      const result = msg.type === 'create' ? this.engine.create(roomCode, msg) : this.engine.join(msg);
      if (!result.ok) {
        this.send(ws, { type: 'error', ...result.error });
        return;
      }
      this.bind(ws, token);
      await this.apply(result);
      return;
    }

    if (!bound || !this.engine.findByToken(bound)) {
      this.send(ws, { type: 'error', code: 'unauthorized', message: 'Join the room first.' });
      return;
    }

    let result: FlappyActionResult;
    switch (msg.type) {
      case 'start':
        result = this.engine.start(bound);
        break;
      case 'mode':
        result = this.engine.setMode(bound, msg.mode);
        break;
      case 'map':
        result = this.engine.setMap(bound, msg.map);
        break;
      case 'swap_spectator':
        result = this.engine.swapSpectator(bound, msg.spectatorId);
        break;
      case 'rematch':
        result = this.engine.rematch(bound, msg.toLobby === true, {
          gameNumber: msg.gameNumber,
          cancel: msg.cancel === true,
        });
        break;
      case 'die':
        result = this.engine.die(bound, msg);
        break;
      case 'chat':
        result = this.engine.chat(bound, msg.text);
        break;
      case 'leave':
        result = this.engine.leave(bound);
        this.tokens.delete(ws);
        this.sockets.delete(bound);
        try {
          ws.close(1000, 'Left room');
        } catch {
          // already closed
        }
        break;
      default:
        return;
    }
    if (!result.ok) this.send(ws, { type: 'error', ...result.error });
    await this.apply(result);
  }
}

export default {
  async fetch(request: Request, env: FlappyWorkerEnv): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true, service: 'playpal-flappy-rooms' });

    const isProbe = url.pathname.startsWith('/api/rooms/');
    if (!isProbe && url.pathname !== '/ws') return new Response('Not found', { status: 404, headers: CORS_HEADERS });
    const code = sanitizeFlappyRoomCode(
      isProbe ? url.pathname.slice('/api/rooms/'.length) : url.searchParams.get('room'),
    );
    if (!code) return json({ exists: false, error: 'Invalid room code' }, 400);
    return env.FLAPPY_ROOMS.get(env.FLAPPY_ROOMS.idFromName(code)).fetch(request);
  },
};
