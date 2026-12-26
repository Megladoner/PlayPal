/**
 * Authoritative Cloudflare Worker + Durable Object server for PlayPal Online Sling Puck (1v1).
 * Deploy separately as `playpal-slingpuck-rooms`:
 *   wrangler deploy --config cloudflare/slingpuck-wrangler.jsonc
 *
 * Physics runs strictly in memory at 60 Hz (`stepSimulation`) while `status === 'countdown' | 'playing'`
 * and broadcasts tiny ~30 Hz compact frames (`{ t: 'f', seq, ts, p, d, c }`) with ZERO storage writes
 * per physics tick. The Durable Object `alarm()` uses a >=5s floor strictly for disconnect grace and
 * idle room cleanup.
 */

import {
  SlingPuckRoomEngine,
  SLINGPUCK_MIN_ALARM_DELAY_MS,
  sanitizeSlingPuckToken,
  type PersistedSlingPuckRoomState,
  type SlingPuckEngineActionResult,
} from '../src/slingpuck/slingPuckRoomEngine';
import {
  SLINGPUCK_BROADCAST_INTERVAL_MS,
  sanitizeSlingPuckRoomCode,
  type SlingPuckCompactFrame,
  type SlingPuckOnlineChatMessage,
  type SlingPuckOnlineRoomNotice,
  type SlingPuckOnlineShotFx,
  type SlingPuckSeatRole,
} from '../src/slingpuck/onlineProtocol';
import { FIXED_DT } from '../src/slingpuck/slingPuckTypes';

export interface SlingPuckWorkerEnv {
  SLINGPUCK_ROOMS: {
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
const ROOM_STATE_KEY = 'slingPuckRoomState';
const AVATAR_KEY_PREFIX = 'slingPuckAvatar:';
const SIM_TICK_INTERVAL_MS = 16; // ~60 Hz in-memory accumulator tick
const MAX_SIM_DT_SEC = 0.05;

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
  role: SlingPuckSeatRole;
  token: string;
}

export { SlingPuckRoomEngine };

export class SlingPuckRoom {
  private readonly ctx: DurableObjectStateLike;
  private readonly engine: SlingPuckRoomEngine;
  private sessions = new Map<WebSocket, SessionInfo>();
  private socketsByToken = new Map<string, WebSocket>();
  private persistedAvatars = new Map<string, string>();
  private lastScheduledAlarmMs: number | null | undefined = undefined;

  // In-memory 60 Hz simulation timer (NEVER backed by ctx.storage.put or DO alarm!)
  private simTimer: ReturnType<typeof setInterval> | null = null;
  private lastSimMs = 0;
  private simAccumulatorSec = 0;
  private lastBroadcastMs = 0;

  constructor(ctx: DurableObjectStateLike, _env: SlingPuckWorkerEnv) {
    this.ctx = ctx;
    this.engine = new SlingPuckRoomEngine();

    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<PersistedSlingPuckRoomState>(ROOM_STATE_KEY);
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

  private stopSimLoop(): void {
    if (this.simTimer !== null) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }
    this.lastSimMs = 0;
    this.simAccumulatorSec = 0;
    this.lastBroadcastMs = 0;
  }

  private ensureSimLoop(): void {
    if (!this.engine.isActiveSimulation() || this.socketsByToken.size === 0) {
      this.stopSimLoop();
      return;
    }
    if (this.simTimer !== null) return;
    this.lastSimMs = Date.now();
    this.lastBroadcastMs = 0;
    this.simAccumulatorSec = 0;
    this.simTimer = setInterval(() => {
      this.runSimTick();
    }, SIM_TICK_INTERVAL_MS);
  }

  private runSimTick(): void {
    if (!this.engine.isActiveSimulation() || this.socketsByToken.size === 0) {
      this.stopSimLoop();
      return;
    }

    const now = Date.now();
    const dtSec = Math.min(MAX_SIM_DT_SEC, Math.max(0, (now - this.lastSimMs) / 1000));
    this.lastSimMs = now;
    this.simAccumulatorSec += dtSec;

    let anyStateChanged = false;
    let finished = false;
    let latestFrame: SlingPuckCompactFrame | null = null;

    while (this.simAccumulatorSec >= FIXED_DT) {
      this.simAccumulatorSec -= FIXED_DT;
      const shouldEmit = now - this.lastBroadcastMs >= SLINGPUCK_BROADCAST_INTERVAL_MS;
      const step = this.engine.stepSimulation(FIXED_DT, shouldEmit);
      if (step.stateChanged) anyStateChanged = true;
      if (step.finished) {
        finished = true;
        latestFrame = step.frame;
        break;
      }
      if (step.frame) {
        latestFrame = step.frame;
      }
    }

    if (latestFrame && now - this.lastBroadcastMs >= SLINGPUCK_BROADCAST_INTERVAL_MS) {
      this.lastBroadcastMs = now;
      this.broadcastRawFrame(latestFrame);
    }

    if (finished || anyStateChanged) {
      // Broadcast authoritative lifecycle change (countdown -> playing or playing -> finished)
      if (finished && latestFrame) {
        this.broadcastRawFrame(latestFrame);
      }
      this.broadcastState();
      void this.persistAndSchedule(now).catch((err) => {
        console.error('[SlingPuckRoom] persist on lifecycle tick failed', err);
      });
      if (finished) {
        this.stopSimLoop();
      }
    }
  }

  private async destroyRoomStorage(): Promise<void> {
    this.stopSimLoop();
    this.engine.state = null;
    this.lastScheduledAlarmMs = null;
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
    const target = Math.max(now + SLINGPUCK_MIN_ALARM_DELAY_MS, Math.ceil(next));
    const current = this.lastScheduledAlarmMs;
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
    // Keep custom avatar data URLs in per-participant keys so slingPuckRoomState never exceeds
    // Cloudflare Durable Object's 128 KiB single-value storage limit.
    const avatarWrites: Promise<unknown>[] = [];
    const strippedState: PersistedSlingPuckRoomState = {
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

  private broadcastRawFrame(frame: SlingPuckCompactFrame): void {
    const serialized = JSON.stringify(frame);
    for (const ws of this.socketsByToken.values()) {
      try {
        if (ws.readyState === WS_OPEN_STATE) {
          ws.send(serialized);
        }
      } catch {
        // Ignore closed socket send errors
      }
    }
  }

  private broadcastState(): void {
    this.syncSessions();
    for (const [token, ws] of this.socketsByToken.entries()) {
      const snapshot = this.engine.getPublicSnapshotForToken(token);
      if (snapshot) {
        this.sendJson(ws, { type: 'state', state: snapshot });
      }
    }
  }

  private broadcastShotFx(fx: SlingPuckOnlineShotFx): void {
    const payload = JSON.stringify({ type: 'shot_fx', fx });
    for (const ws of this.socketsByToken.values()) {
      try {
        if (ws.readyState === WS_OPEN_STATE) {
          ws.send(payload);
        }
      } catch {
        // ignore
      }
    }
  }

  private broadcastChat(message: SlingPuckOnlineChatMessage): void {
    this.syncSessions();
    for (const ws of this.socketsByToken.values()) {
      this.sendJson(ws, { type: 'chat', message });
    }
  }

  private broadcastNotices(notices?: SlingPuckOnlineRoomNotice[]): void {
    if (!notices || notices.length === 0) return;
    this.syncSessions();
    for (const ws of this.socketsByToken.values()) {
      for (const notice of notices) {
        this.sendJson(ws, { type: 'notice', notice });
      }
    }
  }

  private closeAllSockets(code: number, reason: string): void {
    this.stopSimLoop();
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
    this.ensureSimLoop();
  }

  public async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Dead-room probe: zero storage writes and zero alarm ops when room doesn't exist or is closed.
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

    const roomCode = sanitizeSlingPuckRoomCode(url.searchParams.get('room') ?? url.searchParams.get('game'));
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
        console.error('[SlingPuckRoom] uncaught handleMessage error', roomCode, err);
        this.sendJson(server, {
          type: 'error',
          code: 'server_error',
          message: 'Server error while processing request.',
        });
      });
    });
    server.addEventListener('close', (event: CloseEvent) => {
      if (event && typeof event.code === 'number' && event.code !== 1000 && event.code !== 1001) {
        console.warn('[SlingPuckRoom] socket closed abnormally', roomCode, {
          code: event.code,
          reason: event.reason ?? '',
        });
      }
      void this.handleDisconnect(server).catch((err) => {
        console.error('[SlingPuckRoom] handleDisconnect error', roomCode, err);
      });
    });
    server.addEventListener('error', (event: Event) => {
      console.warn('[SlingPuckRoom] socket error', roomCode, event?.type ?? 'error');
      void this.handleDisconnect(server).catch((err) => {
        console.error('[SlingPuckRoom] handleDisconnect error on socket error', roomCode, err);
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

    const res = this.engine.markDisconnectedByToken(info.token);
    if (this.socketsByToken.size === 0) {
      this.stopSimLoop();
    }
    if (res.broadcastState) {
      this.broadcastState();
      await this.persistAndSchedule();
    }
  }

  private bindSocketToParticipant(ws: WebSocket, role: SlingPuckSeatRole, token: string): void {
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

  private async applyResult(ws: WebSocket, res: SlingPuckEngineActionResult): Promise<void> {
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

    if (res.shotFx) {
      this.broadcastShotFx(res.shotFx);
    }

    if (res.closeRoom) {
      this.closeAllSockets(1000, res.closeReason ?? 'Room closed.');
    } else {
      if (res.broadcastState) {
        this.broadcastState();
      }
      this.broadcastNotices(res.notices);
    }

    if (res.deleteStorage) {
      await this.destroyRoomStorage();
      return;
    }

    if (res.ok && res.persist) {
      await this.persistAndSchedule();
    }
    this.ensureSimLoop();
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
      const token = sanitizeSlingPuckToken(parsed.token);
      const res = this.engine.createRoom(roomCode, {
        name: parsed.name,
        avatarId: parsed.avatarId,
        avatarUrl: parsed.avatarUrl,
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
      this.ensureSimLoop();
      return;
    }

    if (type === 'join') {
      const token = sanitizeSlingPuckToken(parsed.token);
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
      this.ensureSimLoop();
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

    // Ultra-fast hot-path drag handlers: zero storage writes, zero full-snapshot broadcasts
    if (type === 'drag_start') {
      this.engine.handleDragStart(session.token, {
        puckId: parsed.puckId,
        x: parsed.x,
        y: parsed.y,
      });
      return;
    }
    if (type === 'drag_move') {
      this.engine.handleDragMove(session.token, {
        x: parsed.x,
        y: parsed.y,
        vx: parsed.vx,
        vy: parsed.vy,
      });
      return;
    }
    if (type === 'drag_end' || type === 'shot') {
      const dragRes = this.engine.handleDragEnd(session.token, {
        cancelled: parsed.cancelled,
        x: parsed.x,
        y: parsed.y,
        vx: parsed.vx,
        vy: parsed.vy,
      });
      if (dragRes.shotFx) {
        this.broadcastShotFx(dragRes.shotFx);
      }
      return;
    }

    let res: SlingPuckEngineActionResult;
    switch (type) {
      case 'assign_seat':
        res = this.engine.handleAssignSeat(session.token, {
          participantId: parsed.participantId,
          target: parsed.target,
        });
        break;
      case 'swap_sides':
        res = this.engine.handleSwapSides(session.token);
        break;
      case 'start_game':
        res = this.engine.handleStartGame(session.token);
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
  async fetch(request: Request, env: SlingPuckWorkerEnv): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, service: 'playpal-slingpuck-rooms' }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname.startsWith('/api/rooms/')) {
      const code = sanitizeSlingPuckRoomCode(
        decodeURIComponent(url.pathname.slice('/api/rooms/'.length)),
      );
      if (!code) {
        return new Response(JSON.stringify({ exists: false, error: 'Invalid room code' }), {
          status: 400,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        });
      }
      const id = env.SLINGPUCK_ROOMS.idFromName(code);
      return env.SLINGPUCK_ROOMS.get(id).fetch(request);
    }

    if (url.pathname === '/ws') {
      const code = sanitizeSlingPuckRoomCode(
        url.searchParams.get('room') ?? url.searchParams.get('game'),
      );
      if (!code) {
        return new Response('Invalid room code', { status: 400, headers: CORS_HEADERS });
      }
      const id = env.SLINGPUCK_ROOMS.idFromName(code);
      return env.SLINGPUCK_ROOMS.get(id).fetch(request);
    }

    return new Response('Not found', { status: 404, headers: CORS_HEADERS });
  },
};
