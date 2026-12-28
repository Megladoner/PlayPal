/**
 * Authoritative Cloudflare Worker + Durable Object server for PlayPal Online Carrom.
 * Deploy separately as `playpal-carrom-rooms`:
 *   wrangler deploy --config cloudflare/carrom-wrangler.jsonc
 */

import {
  CarromRoomEngine,
  sanitizeCarromToken,
  type CarromEngineActionResult,
  type PersistedCarromRoomState,
} from '../src/carrom/carromRoomEngine';
import {
  sanitizeCarromRoomCode,
  type CarromOnlineChatMessage,
  type CarromOnlineRole,
  type CarromOnlineRoomNotice,
  type CarromOnlineShotEvent,
  type CarromOnlineStrikerPreview,
} from '../src/carrom/onlineProtocol';

export interface CarromWorkerEnv {
  CARROM_ROOMS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
}

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  deleteAll(): Promise<void>;
  setAlarm(scheduledTime: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

export const MAX_MESSAGE_LENGTH = 8_192;
export const MAX_CREATE_JOIN_MESSAGE_LENGTH = 64_000;
const WS_OPEN_STATE = 1;
const ROOM_STATE_KEY = 'carromRoomState';
// Hard safety floor so a coarse timer can never degenerate into a tight retry loop.
const MIN_ALARM_DELAY_MS = 5_000;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

function parseWsMessage(
  rawData: unknown,
):
  | { ok: true; type: string; parsed: { type?: unknown; [key: string]: unknown } }
  | { ok: false; code: 'bad_message' | 'bad_json'; message: string } {
  if (typeof rawData !== 'string' || rawData.length > MAX_CREATE_JOIN_MESSAGE_LENGTH) {
    return { ok: false, code: 'bad_message', message: 'Invalid message.' };
  }

  let parsed: { type?: unknown; [key: string]: unknown };
  try {
    const val = JSON.parse(rawData);
    if (!val || typeof val !== 'object') throw new Error('not object');
    parsed = val as { type?: unknown; [key: string]: unknown };
  } catch {
    return { ok: false, code: 'bad_json', message: 'Malformed JSON.' };
  }

  const type = typeof parsed.type === 'string' ? parsed.type : '';
  if (type !== 'create' && type !== 'join' && rawData.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, code: 'bad_message', message: 'Invalid message.' };
  }
  return { ok: true, type, parsed };
}

interface SessionInfo {
  role: CarromOnlineRole;
  token: string;
}

export { CarromRoomEngine };

export class CarromRoom {
  private readonly ctx: DurableObjectStateLike;
  private readonly engine: CarromRoomEngine;
  private sessions = new Map<WebSocket, SessionInfo>();
  private socketsByToken = new Map<string, WebSocket>();
  private lastScheduledAlarmMs: number | null = null;

  constructor(ctx: DurableObjectStateLike, _env: CarromWorkerEnv) {
    this.ctx = ctx;
    this.engine = new CarromRoomEngine();

    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<PersistedCarromRoomState>(ROOM_STATE_KEY);
      if (saved && saved.status !== 'closed') {
        const now = Date.now();
        if (!Array.isArray(saved.spectators)) {
          saved.spectators = [];
        }
        for (const side of ['white', 'black'] as const) {
          const seat = saved.seats[side];
          if (seat && seat.connected) {
            seat.connected = false;
            seat.disconnectedAt = seat.disconnectedAt ?? now;
          }
        }
        for (const sp of saved.spectators) {
          if (sp.connected) {
            sp.connected = false;
            sp.disconnectedAt = sp.disconnectedAt ?? now;
          }
        }
        this.engine.state = saved;
        const deadlineRes = this.engine.checkDeadlines(now);
        if (deadlineRes.deleteStorage) {
          this.engine.state = null;
          this.lastScheduledAlarmMs = null;
          await this.ctx.storage.deleteAlarm();
          await this.ctx.storage.deleteAll();
          return;
        }
        await this.persistAndSchedule();
      }
    });
  }

  private async persistAndSchedule(): Promise<void> {
    if (!this.engine.state || this.engine.state.status === 'closed') {
      this.lastScheduledAlarmMs = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    const now = Date.now();
    await this.ctx.storage.put(ROOM_STATE_KEY, this.engine.state);
    const nextAlarm = this.engine.getNextAlarmTime(now);
    if (nextAlarm !== null && Number.isFinite(nextAlarm)) {
      const target = Math.max(now + MIN_ALARM_DELAY_MS, Math.ceil(nextAlarm));
      if (this.lastScheduledAlarmMs !== target) {
        this.lastScheduledAlarmMs = target;
        await this.ctx.storage.setAlarm(target);
      }
    } else {
      this.lastScheduledAlarmMs = null;
      await this.ctx.storage.deleteAlarm();
    }
  }

  private sendJson(ws: WebSocket, data: unknown): void {
    try {
      if (ws.readyState === WS_OPEN_STATE) {
        ws.send(JSON.stringify(data));
      }
    } catch {
      // Ignore closed socket send errors
    }
  }

  private syncSessions(): void {
    this.socketsByToken.clear();
    for (const [ws, info] of this.sessions.entries()) {
      const participant = this.engine.findParticipantByToken(info.token);
      if (participant) {
        info.role = participant.role;
        this.socketsByToken.set(info.token, ws);
      } else {
        this.sessions.delete(ws);
      }
    }
  }

  private broadcastState(shotEvent?: CarromOnlineShotEvent): void {
    this.syncSessions();
    for (const [token, ws] of this.socketsByToken.entries()) {
      const snapshot = this.engine.getPublicSnapshotForToken(token);
      if (!snapshot) continue;
      if (shotEvent) {
        this.sendJson(ws, { type: 'shot', shot: shotEvent, state: snapshot });
      } else {
        this.sendJson(ws, { type: 'state', state: snapshot });
      }
    }
  }

  private broadcastChat(message: CarromOnlineChatMessage): void {
    for (const ws of this.socketsByToken.values()) {
      this.sendJson(ws, { type: 'chat', message });
    }
  }

  private broadcastNotices(notices?: CarromOnlineRoomNotice[]): void {
    if (!notices || notices.length === 0) return;
    for (const ws of this.socketsByToken.values()) {
      for (const notice of notices) {
        this.sendJson(ws, { type: 'notice', notice });
      }
    }
  }

  private broadcastStrikerPreview(preview: CarromOnlineStrikerPreview, excludeToken: string): void {
    this.syncSessions();
    for (const [token, ws] of this.socketsByToken.entries()) {
      if (token === excludeToken) continue;
      this.sendJson(ws, { type: 'striker_preview', preview });
    }
  }

  private closeAllSockets(code: number, reason: string): void {
    for (const ws of this.sessions.keys()) {
      this.sendJson(ws, { type: 'room_closed', message: reason });
      try {
        ws.close(code, reason);
      } catch {
        // ignore
      }
    }
    this.sessions.clear();
    this.socketsByToken.clear();
  }

  public async alarm(): Promise<void> {
    this.lastScheduledAlarmMs = null;
    const result = this.engine.checkDeadlines(Date.now());
    if (result.closeRoom) {
      this.closeAllSockets(1000, result.closeReason ?? 'Room closed.');
    } else {
      if (result.broadcastState) {
        this.broadcastState();
      }
      this.broadcastNotices(result.notices);
    }
    if (result.deleteStorage) {
      this.engine.state = null;
      this.lastScheduledAlarmMs = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.persistAndSchedule();
  }

  public async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/rooms/')) {
      const hadState = Boolean(this.engine.state && this.engine.state.status !== 'closed');
      this.engine.checkDeadlines(Date.now());
      if (hadState && (!this.engine.state || this.engine.state.status === 'closed')) {
        await this.persistAndSchedule();
      }
      return new Response(JSON.stringify(this.engine.getRoomProbe()), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426, headers: CORS_HEADERS });
    }

    const roomCode = sanitizeCarromRoomCode(url.searchParams.get('room') ?? url.searchParams.get('game'));
    if (!roomCode) {
      return new Response('Invalid room code', { status: 400, headers: CORS_HEADERS });
    }

    const pair = new (globalThis as unknown as {
      WebSocketPair: new () => { 0: WebSocket; 1: WebSocket };
    }).WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    (server as unknown as { accept(): void }).accept();

    server.addEventListener('message', (event: MessageEvent) => {
      void this.handleMessage(server, roomCode, event.data);
    });
    server.addEventListener('close', () => {
      void this.handleDisconnect(server);
    });
    server.addEventListener('error', () => {
      void this.handleDisconnect(server);
    });

    return new Response(null, {
      status: 101,
      webSocket: client,
    } as ResponseInit & { webSocket: WebSocket });
  }

  private async handleDisconnect(ws: WebSocket): Promise<void> {
    const info = this.sessions.get(ws);
    if (!info) return;
    this.sessions.delete(ws);

    if (this.socketsByToken.get(info.token) !== ws) {
      return;
    }
    this.socketsByToken.delete(info.token);

    const res = this.engine.markDisconnectedByToken(info.token);
    if (res.broadcastState) {
      this.broadcastState();
    }
    await this.persistAndSchedule();
  }

  private bindSocketToParticipant(ws: WebSocket, role: CarromOnlineRole, token: string): void {
    const existingWs = this.socketsByToken.get(token);
    if (existingWs && existingWs !== ws) {
      this.sessions.delete(existingWs);
      try {
        existingWs.close(1000, 'Replaced by reconnect');
      } catch {
        // ignore
      }
    }
    this.sessions.set(ws, { role, token });
    this.socketsByToken.set(token, ws);
  }

  private async handleMessage(ws: WebSocket, roomCode: string, rawData: unknown): Promise<void> {
    const validated = parseWsMessage(rawData);
    if (!validated.ok) {
      this.sendJson(ws, { type: 'error', code: validated.code, message: validated.message });
      return;
    }
    const { type, parsed } = validated;

    if (type === 'ping') {
      this.sendJson(ws, { type: 'pong', serverNow: Date.now() });
      return;
    }

    if (type === 'create') {
      const token = sanitizeCarromToken(parsed.token);
      const res = this.engine.createRoom(roomCode, {
        name: parsed.name,
        avatarId: parsed.avatarId,
        avatarUrl: parsed.avatarUrl,
        matchMode: parsed.matchMode,
        token: parsed.token,
      });
      if (!res.ok || !res.role) {
        this.sendJson(ws, {
          type: 'error',
          code: res.error?.code ?? 'create_failed',
          message: res.error?.message ?? 'Could not create room.',
        });
        return;
      }
      this.bindSocketToParticipant(ws, res.role, token);
      await this.persistAndSchedule();
      this.broadcastState();
      this.broadcastNotices(res.notices);
      return;
    }

    if (type === 'join') {
      const token = sanitizeCarromToken(parsed.token);
      const res = this.engine.joinRoom({
        name: parsed.name,
        avatarId: parsed.avatarId,
        avatarUrl: parsed.avatarUrl,
        token: parsed.token,
      });
      if (!res.ok || !res.role) {
        this.sendJson(ws, {
          type: 'error',
          code: res.error?.code ?? 'join_failed',
          message: res.error?.message ?? 'Could not join room.',
        });
        try {
          ws.close(1008, res.error?.code ?? 'join_failed');
        } catch {
          // ignore
        }
        return;
      }
      this.bindSocketToParticipant(ws, res.role, token);
      await this.persistAndSchedule();
      this.broadcastState();
      this.broadcastNotices(res.notices);
      return;
    }

    const session = this.sessions.get(ws);
    if (!session) {
      this.sendJson(ws, { type: 'error', code: 'unauthorized', message: 'Join the room first.' });
      return;
    }
    const current = this.engine.findParticipantByToken(session.token);
    if (!current) {
      this.sessions.delete(ws);
      this.socketsByToken.delete(session.token);
      this.sendJson(ws, { type: 'error', code: 'unauthorized', message: 'Join the room first.' });
      return;
    }
    session.role = current.role;

    let res: CarromEngineActionResult;
    switch (type) {
      case 'start_game':
        res = this.engine.handleStartGame(current.role);
        break;
      case 'set_mode':
        res = this.engine.handleSetMode(current.role, { matchMode: parsed.matchMode });
        break;
      case 'swap_spectator':
        res = this.engine.handleSwapSpectator(current.role, {
          spectatorId: parsed.spectatorId,
        });
        break;
      case 'carrom_shoot':
      case 'shoot':
        res = this.engine.handleShoot(current.role, {
          strikerX: parsed.strikerX,
          angleRad: parsed.angleRad,
          power: parsed.power,
        });
        break;
      case 'foul_return':
        res = this.engine.handleTowerFoulChoice(current.role, {
          choice: parsed.choice,
        });
        break;
      case 'toss_call':
        res = this.engine.handleTowerTossCall(current.role, {
          face: parsed.face,
        });
        break;
      case 'toss_choose':
        res = this.engine.handleTowerTossChoice(current.role, {
          choice: parsed.choice,
        });
        break;
      case 'resign':
        res = this.engine.handleResign(current.role);
        break;
      case 'rematch':
        res = this.engine.handleRematch(current.role);
        break;
      case 'chat':
        res = this.engine.handleChatByToken(session.token, { text: parsed.text });
        break;
      case 'leave':
        res = this.engine.handleLeaveByToken(session.token);
        this.sessions.delete(ws);
        if (this.socketsByToken.get(session.token) === ws) {
          this.socketsByToken.delete(session.token);
        }
        try {
          ws.close(1000, 'Left room');
        } catch {
          // ignore
        }
        break;
      case 'striker_preview': {
        const previewRes = this.engine.handleStrikerPreview(current.role, {
          strikerX: parsed.strikerX,
          aiming: parsed.aiming,
          angleRad: parsed.angleRad,
          power: parsed.power,
        });
        if (previewRes.ok && previewRes.strikerPreview) {
          this.broadcastStrikerPreview(previewRes.strikerPreview, session.token);
        }
        return;
      }
      case 'sync': {
        this.syncSessions();
        const snap = this.engine.getPublicSnapshotForToken(session.token);
        if (snap) {
          this.sendJson(ws, { type: 'state', state: snap });
        }
        return;
      }
      default:
        this.sendJson(ws, { type: 'error', code: 'unknown_type', message: 'Unknown action.' });
        return;
    }

    if (!res.ok) {
      this.sendJson(ws, {
        type: 'error',
        code: res.error?.code ?? 'action_rejected',
        message: res.error?.message ?? 'Action rejected.',
      });
    }

    if (res.chatMessage) {
      this.broadcastChat(res.chatMessage);
    }
    if (res.closeRoom) {
      this.closeAllSockets(1000, res.closeReason ?? 'Room closed.');
    } else {
      if (res.broadcastState) {
        this.broadcastState(res.shotEvent);
      }
      this.broadcastNotices(res.notices);
    }
    if (res.deleteStorage) {
      this.engine.state = null;
      this.lastScheduledAlarmMs = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.persistAndSchedule();
  }
}

export default {
  async fetch(request: Request, env: CarromWorkerEnv): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, service: 'playpal-carrom-rooms' }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname.startsWith('/api/rooms/')) {
      const code = sanitizeCarromRoomCode(decodeURIComponent(url.pathname.slice('/api/rooms/'.length)));
      if (!code) {
        return new Response(JSON.stringify({ exists: false, error: 'Invalid room code' }), {
          status: 400,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        });
      }
      const id = env.CARROM_ROOMS.idFromName(code);
      return env.CARROM_ROOMS.get(id).fetch(request);
    }

    if (url.pathname === '/ws') {
      const code = sanitizeCarromRoomCode(url.searchParams.get('room') ?? url.searchParams.get('game'));
      if (!code) {
        return new Response('Invalid room code', { status: 400, headers: CORS_HEADERS });
      }
      const id = env.CARROM_ROOMS.idFromName(code);
      return env.CARROM_ROOMS.get(id).fetch(request);
    }

    return new Response('Not found', { status: 404, headers: CORS_HEADERS });
  },
};
