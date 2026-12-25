/**
 * Authoritative Cloudflare Worker + Durable Object server for PlayPal Online 8 Ball Pool.
 * Deploy separately as `playpal-pool-rooms`:
 *   wrangler deploy --config cloudflare/pool-wrangler.jsonc
 */

import {
  PoolRoomEngine,
  POOL_MIN_ALARM_DELAY_MS,
  sanitizePoolToken,
  type PersistedPoolRoomState,
  type PoolEngineActionResult,
} from '../src/pool/poolRoomEngine';
import {
  sanitizePoolRoomCode,
  type PoolOnlineAimPreview,
  type PoolOnlineChatMessage,
  type PoolOnlineRoomNotice,
  type PoolOnlineShotEvent,
  type PoolSeatRole,
} from '../src/pool/onlineProtocol';

export interface PoolWorkerEnv {
  POOL_ROOMS: {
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
const ROOM_STATE_KEY = 'poolRoomState';
const AVATAR_KEY_PREFIX = 'poolAvatar:';
// Hard safety floor so a coarse timer can never degenerate into a tight retry loop.
const MIN_ALARM_DELAY_MS = POOL_MIN_ALARM_DELAY_MS;
const MIN_AIM_PREVIEW_GAP_MS = 35;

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
  role: PoolSeatRole;
  token: string;
}

export { PoolRoomEngine };

export class PoolRoom {
  private readonly ctx: DurableObjectStateLike;
  private readonly engine: PoolRoomEngine;
  private sessions = new Map<WebSocket, SessionInfo>();
  private socketsByToken = new Map<string, WebSocket>();
  private lastAimPreviewAt = new Map<string, number>();
  private persistedAvatars = new Map<string, string>();
  // undefined = unknown after wake, null = explicitly cleared, number = scheduled timestamp (ms)
  private lastScheduledAlarmMs: number | null | undefined = undefined;

  constructor(ctx: DurableObjectStateLike, _env: PoolWorkerEnv) {
    this.ctx = ctx;
    this.engine = new PoolRoomEngine();

    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<PersistedPoolRoomState>(ROOM_STATE_KEY);
      if (!saved || saved.status === 'closed') {
        this.lastScheduledAlarmMs = null;
        return;
      }

      const now = Date.now();
      const normalized = this.engine.normalizePersistedState(saved);
      // Restore per-participant custom avatars stored outside the main room state key
      for (const participant of normalized.participants) {
        if (!participant.avatarUrl) {
          const storedAvatar = await this.ctx.storage.get<string>(
            `${AVATAR_KEY_PREFIX}${participant.id}`,
          );
          if (typeof storedAvatar === 'string' && storedAvatar.length > 0) {
            participant.avatarUrl = storedAvatar;
            this.persistedAvatars.set(participant.id, storedAvatar);
          }
        } else {
          this.persistedAvatars.set(participant.id, participant.avatarUrl);
        }
        if (participant.connected) {
          participant.connected = false;
          participant.disconnectedAt = participant.disconnectedAt ?? now;
        }
      }
      this.engine.state = normalized;

      const deadlineRes = this.engine.checkDeadlines(now);
      if (deadlineRes.deleteStorage) {
        await this.destroyRoomStorage();
        return;
      }
      await this.persistAndSchedule(now);
    });
  }

  private async destroyRoomStorage(): Promise<void> {
    this.engine.state = null;
    this.lastScheduledAlarmMs = null;
    this.lastAimPreviewAt.clear();
    this.persistedAvatars.clear();
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  private async clearAlarm(): Promise<void> {
    if (this.lastScheduledAlarmMs === null) return;
    this.lastScheduledAlarmMs = null;
    await this.ctx.storage.deleteAlarm();
  }

  private async schedule(now = Date.now()): Promise<void> {
    const next = this.engine.getNextAlarmTime(now);
    if (next === null || !Number.isFinite(next) || next <= now) {
      await this.clearAlarm();
      return;
    }
    const target = Math.max(now + MIN_ALARM_DELAY_MS, Math.ceil(next));
    const current = this.lastScheduledAlarmMs;
    // Deduplicate: keep an already-scheduled future alarm that covers this deadline.
    if (typeof current === 'number' && current > now && current >= next && current <= target) {
      return;
    }
    this.lastScheduledAlarmMs = target;
    await this.ctx.storage.setAlarm(target);
  }

  private async persistAndSchedule(now = Date.now()): Promise<void> {
    if (!this.engine.state || this.engine.state.status === 'closed') {
      await this.destroyRoomStorage();
      return;
    }
    // Keep custom avatar data URLs in per-participant keys so poolRoomState never exceeds
    // Cloudflare Durable Object's 128 KiB single-value storage limit.
    const avatarWrites: Promise<unknown>[] = [];
    const strippedState: PersistedPoolRoomState = {
      ...this.engine.state,
      participants: this.engine.state.participants.map((p) => {
        if (p.avatarUrl) {
          if (this.persistedAvatars.get(p.id) !== p.avatarUrl) {
            this.persistedAvatars.set(p.id, p.avatarUrl);
            avatarWrites.push(this.ctx.storage.put(`${AVATAR_KEY_PREFIX}${p.id}`, p.avatarUrl));
          }
          const { avatarUrl: _omit, ...rest } = p;
          return rest;
        }
        return p;
      }),
    };
    await Promise.all([
      this.ctx.storage.put(ROOM_STATE_KEY, strippedState),
      ...avatarWrites,
    ]);
    await this.schedule(now);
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

  private broadcastState(shotEvent?: PoolOnlineShotEvent): void {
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

  private broadcastChat(message: PoolOnlineChatMessage): void {
    this.syncSessions();
    for (const ws of this.socketsByToken.values()) {
      this.sendJson(ws, { type: 'chat', message });
    }
  }

  private broadcastNotices(notices?: PoolOnlineRoomNotice[]): void {
    if (!notices || notices.length === 0) return;
    this.syncSessions();
    for (const ws of this.socketsByToken.values()) {
      for (const notice of notices) {
        this.sendJson(ws, { type: 'notice', notice });
      }
    }
  }

  private broadcastAimPreview(preview: PoolOnlineAimPreview, excludeToken: string): void {
    this.syncSessions();
    for (const [token, ws] of this.socketsByToken.entries()) {
      if (token === excludeToken) continue;
      this.sendJson(ws, { type: 'aim_preview', preview });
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
    this.lastAimPreviewAt.clear();
  }

  public async alarm(): Promise<void> {
    // Unknown/fired state cleared before computing next deadline.
    this.lastScheduledAlarmMs = undefined;
    const now = Date.now();
    if (!this.engine.state || this.engine.state.status === 'closed') {
      await this.destroyRoomStorage();
      return;
    }

    const result = this.engine.checkDeadlines(now);
    if (result.closeRoom) {
      this.closeAllSockets(1000, result.closeReason ?? 'Room closed.');
    } else {
      if (result.broadcastState) {
        this.broadcastState();
      }
      this.broadcastNotices(result.notices);
    }

    if (result.deleteStorage) {
      await this.destroyRoomStorage();
      return;
    }

    if (result.broadcastState) {
      await this.persistAndSchedule(now);
    } else {
      await this.schedule(now);
    }
  }

  public async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Dead-room probe: zero storage writes and zero alarm operations when room doesn't exist or is closed.
    if (url.pathname.startsWith('/api/rooms/')) {
      if (!this.engine.state || this.engine.state.status === 'closed') {
        return new Response(JSON.stringify({ exists: false }), {
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        });
      }

      const now = Date.now();
      const deadlineRes = this.engine.checkDeadlines(now);
      if (deadlineRes.deleteStorage || deadlineRes.closeRoom || !this.engine.state) {
        this.closeAllSockets(1000, deadlineRes.closeReason ?? 'Room closed.');
        await this.destroyRoomStorage();
        return new Response(JSON.stringify({ exists: false }), {
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        });
      }
      if (deadlineRes.broadcastState) {
        this.broadcastState();
        await this.persistAndSchedule(now);
      }
      return new Response(JSON.stringify(this.engine.getRoomProbe()), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426, headers: CORS_HEADERS });
    }

    const roomCode = sanitizePoolRoomCode(url.searchParams.get('room') ?? url.searchParams.get('game'));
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
      void this.handleMessage(server, roomCode, event.data).catch((err) => {
        console.error('[PoolRoom] uncaught handleMessage error', roomCode, err);
        this.sendJson(server, {
          type: 'error',
          code: 'server_error',
          message: 'Server error while processing request.',
        });
      });
    });
    server.addEventListener('close', (event: CloseEvent) => {
      if (event && typeof event.code === 'number' && event.code !== 1000 && event.code !== 1001) {
        console.warn('[PoolRoom] socket closed abnormally', roomCode, {
          code: event.code,
          reason: event.reason ?? '',
        });
      }
      void this.handleDisconnect(server).catch((err) => {
        console.error('[PoolRoom] handleDisconnect error', roomCode, err);
      });
    });
    server.addEventListener('error', (event: Event) => {
      console.warn('[PoolRoom] socket error', roomCode, event?.type ?? 'error');
      void this.handleDisconnect(server).catch((err) => {
        console.error('[PoolRoom] handleDisconnect error on socket error', roomCode, err);
      });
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
    this.lastAimPreviewAt.delete(info.token);

    const res = this.engine.markDisconnectedByToken(info.token);
    if (res.broadcastState) {
      this.broadcastState();
      await this.persistAndSchedule();
    }
  }

  private bindSocketToParticipant(ws: WebSocket, role: PoolSeatRole, token: string): void {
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

  private async applyResult(ws: WebSocket, res: PoolEngineActionResult): Promise<void> {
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
      await this.destroyRoomStorage();
      return;
    }

    if (res.ok && (res.broadcastState || res.chatMessage)) {
      await this.persistAndSchedule();
    }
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
      const token = sanitizePoolToken(parsed.token);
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
      const token = sanitizePoolToken(parsed.token);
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

    if (type === 'sync') {
      this.syncSessions();
      const snap = this.engine.getPublicSnapshotForToken(session.token);
      if (snap) {
        this.sendJson(ws, { type: 'state', state: snap });
      }
      return;
    }

    if (type === 'aim_preview') {
      const now = Date.now();
      if (now - (this.lastAimPreviewAt.get(session.token) ?? 0) < MIN_AIM_PREVIEW_GAP_MS) {
        return;
      }
      this.lastAimPreviewAt.set(session.token, now);
      const previewRes = this.engine.handleAimPreview(session.token, {
        angle: parsed.angle,
        power: parsed.power,
        cueX: parsed.cueX,
        cueY: parsed.cueY,
      });
      if (previewRes.ok && previewRes.aimPreview) {
        this.broadcastAimPreview(previewRes.aimPreview, session.token);
      }
      return;
    }

    let res: PoolEngineActionResult;
    switch (type) {
      case 'set_mode':
        res = this.engine.handleSetMode(session.token, { matchMode: parsed.matchMode });
        break;
      case 'assign_seat':
        res = this.engine.handleAssignSeat(session.token, {
          participantId: parsed.participantId,
          target: parsed.target,
        });
        break;
      case 'start_game':
        res = this.engine.handleStartGame(session.token);
        break;
      case 'place_cue_ball':
        res = this.engine.handlePlaceCueBall(session.token, {
          x: parsed.x,
          y: parsed.y,
        });
        break;
      case 'pool_shoot':
      case 'shoot':
        res = this.engine.handleShoot(session.token, {
          angle: parsed.angle,
          power: parsed.power,
          cueX: parsed.cueX,
          cueY: parsed.cueY,
        });
        break;
      case 'resign':
        res = this.engine.handleResign(session.token);
        break;
      case 'rematch':
        res = this.engine.handleRematch(session.token, {
          gameNumber: parsed.gameNumber,
          cancel: parsed.cancel,
          toLobby: parsed.toLobby,
        });
        break;
      case 'chat':
        res = this.engine.handleChatByToken(session.token, { text: parsed.text });
        break;
      case 'leave': {
        const leavingParticipant = this.engine.findParticipantByToken(session.token);
        res = this.engine.handleLeaveByToken(session.token);
        this.sessions.delete(ws);
        if (this.socketsByToken.get(session.token) === ws) {
          this.socketsByToken.delete(session.token);
        }
        this.lastAimPreviewAt.delete(session.token);
        if (leavingParticipant && !res.deleteStorage) {
          this.persistedAvatars.delete(leavingParticipant.id);
          try {
            await this.ctx.storage.delete(`${AVATAR_KEY_PREFIX}${leavingParticipant.id}`);
          } catch {
            // Best-effort cleanup
          }
        }
        try {
          ws.close(1000, 'Left room');
        } catch {
          // ignore
        }
        break;
      }
      default:
        this.sendJson(ws, { type: 'error', code: 'unknown_type', message: 'Unknown action.' });
        return;
    }

    await this.applyResult(ws, res);
  }
}

export default {
  async fetch(request: Request, env: PoolWorkerEnv): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, service: 'playpal-pool-rooms' }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname.startsWith('/api/rooms/')) {
      const code = sanitizePoolRoomCode(decodeURIComponent(url.pathname.slice('/api/rooms/'.length)));
      if (!code) {
        return new Response(JSON.stringify({ exists: false, error: 'Invalid room code' }), {
          status: 400,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        });
      }
      const id = env.POOL_ROOMS.idFromName(code);
      return env.POOL_ROOMS.get(id).fetch(request);
    }

    if (url.pathname === '/ws') {
      const code = sanitizePoolRoomCode(url.searchParams.get('room') ?? url.searchParams.get('game'));
      if (!code) {
        return new Response('Invalid room code', { status: 400, headers: CORS_HEADERS });
      }
      const id = env.POOL_ROOMS.idFromName(code);
      return env.POOL_ROOMS.get(id).fetch(request);
    }

    return new Response('Not found', { status: 404, headers: CORS_HEADERS });
  },
};
