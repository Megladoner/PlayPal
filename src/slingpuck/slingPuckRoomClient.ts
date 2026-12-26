import {
  SLINGPUCK_BROADCAST_INTERVAL_MS,
  formatSlingPuckOnlineError,
  getSlingPuckWsBaseUrl,
  type SlingPuckAssignTarget,
  type SlingPuckCompactFrame,
  type SlingPuckOnlineChatMessage,
  type SlingPuckOnlineRoomNotice,
  type SlingPuckOnlineRoomSnapshot,
  type SlingPuckOnlineShotFx,
} from './onlineProtocol';
import {
  SlingPuckRoomEngine,
  type PersistedSlingPuckRoomState,
  type SlingPuckEngineActionResult,
} from './slingPuckRoomEngine';
import { FIXED_DT } from './slingPuckTypes';

export type SlingPuckConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed';

export interface SlingPuckOnlineConnectConfig {
  mode: 'create' | 'join';
  roomCode: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  token: string;
}

export interface SlingPuckRoomClientCallbacks {
  onStatusChange: (status: SlingPuckConnectionStatus) => void;
  onState: (snapshot: SlingPuckOnlineRoomSnapshot) => void;
  onFrame?: (frame: SlingPuckCompactFrame) => void;
  onShotFx?: (fx: SlingPuckOnlineShotFx) => void;
  onChat: (message: SlingPuckOnlineChatMessage) => void;
  onNotice?: (notice: SlingPuckOnlineRoomNotice) => void;
  onError: (code: string, message: string, fatal: boolean) => void;
  onRoomClosed: (reason: string) => void;
}

const FATAL_ERROR_CODES = new Set([
  'room_not_found',
  'room_full',
  'room_closed',
  'server_unreachable',
]);

const BC_STORAGE_PREFIX = 'playpal.slingpuck.bcRoom.';
const BC_CHANNEL_PREFIX = 'playpal.slingpuck.room.';
const BC_JOIN_TIMEOUT_MS = 1800;

interface BcActionMessage {
  kind: 'sp_bc_action';
  action:
    | 'join'
    | 'assign_seat'
    | 'swap_sides'
    | 'start_game'
    | 'drag_start'
    | 'drag_move'
    | 'drag_end'
    | 'resign'
    | 'rematch'
    | 'chat'
    | 'leave'
    | 'sync';
  token: string;
  payload?: Record<string, unknown>;
}

interface BcEventMessage {
  kind: 'sp_bc_event';
  targetToken?: string;
  type: 'state' | 'frame' | 'shot_fx' | 'chat' | 'notice' | 'error' | 'room_closed';
  state?: SlingPuckOnlineRoomSnapshot;
  frame?: SlingPuckCompactFrame;
  fx?: SlingPuckOnlineShotFx;
  message?: SlingPuckOnlineChatMessage;
  notice?: SlingPuckOnlineRoomNotice;
  code?: string;
  errorMessage?: string;
  reason?: string;
}

function normalizeSnapshot(raw: SlingPuckOnlineRoomSnapshot): SlingPuckOnlineRoomSnapshot {
  return {
    ...raw,
    participants: Array.isArray(raw.participants) ? raw.participants : [],
    pucks: Array.isArray(raw.pucks) ? raw.pucks : [],
    drags: Array.isArray(raw.drags) ? raw.drags : [],
    rematchReadyIds: Array.isArray(raw.rematchReadyIds) ? raw.rematchReadyIds : [],
    chat: Array.isArray(raw.chat) ? raw.chat : [],
  };
}

function loadLocalRoomState(roomCode: string): PersistedSlingPuckRoomState | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(`${BC_STORAGE_PREFIX}${roomCode}`);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedSlingPuckRoomState;
  } catch {
    return null;
  }
}

function saveLocalRoomState(roomCode: string, state: PersistedSlingPuckRoomState | null): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (!state) {
      window.sessionStorage.removeItem(`${BC_STORAGE_PREFIX}${roomCode}`);
      return;
    }
    window.sessionStorage.setItem(`${BC_STORAGE_PREFIX}${roomCode}`, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export class SlingPuckRoomClient {
  private readonly config: SlingPuckOnlineConnectConfig;
  private readonly callbacks: SlingPuckRoomClientCallbacks;
  private ws: WebSocket | null = null;
  private bc: BroadcastChannel | null = null;
  private hostEngine: SlingPuckRoomEngine | null = null;
  private bcSimTimer: number | null = null;
  private bcLastSimMs = 0;
  private bcSimAcc = 0;
  private bcLastBroadcastMs = 0;
  private bcJoinTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private hasEverConnected = false;
  private awaitingInitialSnapshot = false;
  private manualClose = false;
  private roomClosed = false;
  private useLocalFallback = false;

  constructor(config: SlingPuckOnlineConnectConfig, callbacks: SlingPuckRoomClientCallbacks) {
    this.config = config;
    this.callbacks = callbacks;
  }

  public connect(): void {
    this.manualClose = false;
    this.roomClosed = false;
    const wsBase = getSlingPuckWsBaseUrl();
    if (!wsBase) {
      this.useLocalFallback = true;
      this.connectBroadcastFallback();
      return;
    }
    this.useLocalFallback = false;
    this.openSocket();
  }

  private clearTimers(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.bcJoinTimer !== null) {
      window.clearTimeout(this.bcJoinTimer);
      this.bcJoinTimer = null;
    }
    if (this.bcSimTimer !== null) {
      window.clearInterval(this.bcSimTimer);
      this.bcSimTimer = null;
    }
  }

  private openSocket(): void {
    if (this.manualClose || this.roomClosed) return;
    // Guard against duplicate CONNECTING / OPEN sockets
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)
    ) {
      return;
    }
    const wsBase = getSlingPuckWsBaseUrl();
    if (!wsBase) return;

    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const url = `${wsBase}/ws?room=${encodeURIComponent(this.config.roomCode)}`;
    this.awaitingInitialSnapshot = true;
    this.callbacks.onStatusChange(this.hasEverConnected ? 'reconnecting' : 'connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.callbacks.onError(
        'server_unreachable',
        formatSlingPuckOnlineError('server_unreachable'),
        true,
      );
      return;
    }

    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws || this.manualClose) return;
      const shouldJoin = this.hasEverConnected || this.config.mode === 'join';

      if (shouldJoin) {
        this.rawSend({
          type: 'join',
          name: this.config.name,
          avatarId: this.config.avatarId,
          avatarUrl: this.config.avatarUrl,
          token: this.config.token,
        });
        this.rawSend({ type: 'sync' });
      } else {
        this.rawSend({
          type: 'create',
          name: this.config.name,
          avatarId: this.config.avatarId,
          avatarUrl: this.config.avatarUrl,
          token: this.config.token,
        });
      }

      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
      }
      this.pingTimer = window.setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.rawSend({ type: 'ping' });
        }
      }, 20_000);
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws || this.manualClose) return;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }
      this.handleServerMessage(parsed);
    });

    ws.addEventListener('close', (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.awaitingInitialSnapshot = false;
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.manualClose || this.roomClosed) {
        this.callbacks.onStatusChange('closed');
        return;
      }

      const code = event?.code ?? 1006;
      const reason = typeof event?.reason === 'string' ? event.reason : '';
      if (code !== 1000 || reason) {
        console.warn('[SlingPuckWS] closed', {
          roomCode: this.config.roomCode,
          code,
          reason,
          attempt: this.reconnectAttempts,
        });
      }

      // Never reconnect in a ping-pong loop when replaced, left, or policy-rejected (1008)
      if (reason === 'Replaced by reconnect') {
        this.roomClosed = true;
        this.clearTimers();
        this.callbacks.onStatusChange('closed');
        this.callbacks.onError('replaced', formatSlingPuckOnlineError('replaced'), false);
        return;
      }
      if (reason === 'Left room' || code === 1008) {
        this.roomClosed = true;
        this.clearTimers();
        this.callbacks.onStatusChange('closed');
        if (code === 1008) {
          this.callbacks.onError(
            reason || 'room_closed',
            formatSlingPuckOnlineError(reason || 'room_closed'),
            true,
          );
        }
        return;
      }

      this.scheduleReconnect();
    });

    ws.addEventListener('error', (event) => {
      if (this.ws !== ws || this.manualClose) return;
      console.warn('[SlingPuckWS] socket error', {
        roomCode: this.config.roomCode,
        type: event?.type ?? 'error',
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.manualClose || this.roomClosed) return;
    if (!this.hasEverConnected && this.reconnectAttempts >= 2) {
      this.roomClosed = true;
      this.callbacks.onStatusChange('closed');
      this.callbacks.onError(
        'server_unreachable',
        formatSlingPuckOnlineError('server_unreachable'),
        true,
      );
      return;
    }

    this.reconnectAttempts += 1;
    // Exponential backoff with jitter clamped to [800ms, 15000ms]
    const expDelay = Math.min(15_000, 1000 * 1.75 ** (this.reconnectAttempts - 1));
    const jitter = 0.75 + Math.random() * 0.5;
    const delayMs = Math.max(800, Math.min(15_000, Math.round(expDelay * jitter)));
    this.callbacks.onStatusChange('reconnecting');
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delayMs);
  }

  private confirmSnapshotConnected(): void {
    this.reconnectAttempts = 0;
    if (!this.hasEverConnected || this.awaitingInitialSnapshot) {
      this.hasEverConnected = true;
      this.awaitingInitialSnapshot = false;
      this.callbacks.onStatusChange('connected');
    }
  }

  private handleServerMessage(msg: Record<string, unknown>): void {
    // Ultra-fast hot path for ~30 Hz compact physics frames
    if (msg.t === 'f') {
      this.callbacks.onFrame?.(msg as unknown as SlingPuckCompactFrame);
      return;
    }

    const type = String(msg.type ?? '');
    if (type === 'pong') return;

    if (type === 'shot_fx' && msg.fx) {
      this.callbacks.onShotFx?.(msg.fx as SlingPuckOnlineShotFx);
      return;
    }

    if (type === 'state' && msg.state) {
      this.confirmSnapshotConnected();
      this.callbacks.onState(normalizeSnapshot(msg.state as SlingPuckOnlineRoomSnapshot));
      return;
    }

    if (type === 'chat' && msg.message) {
      this.callbacks.onChat(msg.message as SlingPuckOnlineChatMessage);
      return;
    }

    if (type === 'notice' && msg.notice) {
      this.callbacks.onNotice?.(msg.notice as SlingPuckOnlineRoomNotice);
      return;
    }

    if (type === 'room_closed') {
      this.roomClosed = true;
      this.clearTimers();
      this.callbacks.onStatusChange('closed');
      this.callbacks.onRoomClosed(String(msg.message ?? msg.reason ?? 'This room has been closed.'));
      return;
    }

    if (type === 'error') {
      const code = String(msg.code ?? 'error');
      const message = formatSlingPuckOnlineError(
        code,
        typeof msg.message === 'string' ? msg.message : undefined,
      );
      console.warn('[SlingPuckWS] server error', { roomCode: this.config.roomCode, code, message });
      const fatal = FATAL_ERROR_CODES.has(code);
      if (fatal) {
        this.roomClosed = true;
        this.clearTimers();
        this.callbacks.onStatusChange('closed');
      }
      this.callbacks.onError(code, message, fatal);
    }
  }

  // ---------------------------------------------------------------------------
  // Same-browser BroadcastChannel fallback when VITE_SLINGPUCK_WS_URL is unset
  // ---------------------------------------------------------------------------

  private ensureBcSimLoop(): void {
    const engine = this.hostEngine;
    if (!engine || !engine.isActiveSimulation()) {
      if (this.bcSimTimer !== null) {
        window.clearInterval(this.bcSimTimer);
        this.bcSimTimer = null;
      }
      return;
    }
    if (this.bcSimTimer !== null) return;
    this.bcLastSimMs = performance.now();
    this.bcSimAcc = 0;
    this.bcLastBroadcastMs = 0;
    this.bcSimTimer = window.setInterval(() => {
      const eng = this.hostEngine;
      if (!eng || !eng.isActiveSimulation()) {
        if (this.bcSimTimer !== null) {
          window.clearInterval(this.bcSimTimer);
          this.bcSimTimer = null;
        }
        return;
      }
      const now = performance.now();
      const dtSec = Math.min(0.05, Math.max(0, (now - this.bcLastSimMs) / 1000));
      this.bcLastSimMs = now;
      this.bcSimAcc += dtSec;

      let stateChanged = false;
      let finished = false;
      let latestFrame: SlingPuckCompactFrame | null = null;
      while (this.bcSimAcc >= FIXED_DT) {
        this.bcSimAcc -= FIXED_DT;
        const shouldEmit = now - this.bcLastBroadcastMs >= SLINGPUCK_BROADCAST_INTERVAL_MS;
        const step = eng.stepSimulation(FIXED_DT, shouldEmit);
        if (step.stateChanged) stateChanged = true;
        if (step.finished) {
          finished = true;
          latestFrame = step.frame;
          break;
        }
        if (step.frame) latestFrame = step.frame;
      }

      if (latestFrame && (finished || now - this.bcLastBroadcastMs >= SLINGPUCK_BROADCAST_INTERVAL_MS)) {
        this.bcLastBroadcastMs = now;
        this.emitToAll({ kind: 'sp_bc_event', type: 'frame', frame: latestFrame });
      }
      if (stateChanged || finished) {
        saveLocalRoomState(this.config.roomCode, eng.state);
        if (eng.state) {
          for (const p of eng.state.participants) {
            const snap = eng.getPublicSnapshotForToken(p.token);
            if (snap) {
              this.emitToToken(p.token, {
                kind: 'sp_bc_event',
                targetToken: p.token,
                type: 'state',
                state: snap,
              });
            }
          }
        }
        if (finished && this.bcSimTimer !== null) {
          window.clearInterval(this.bcSimTimer);
          this.bcSimTimer = null;
        }
      }
    }, 16);
  }

  private connectBroadcastFallback(): void {
    this.callbacks.onStatusChange('connecting');
    if (typeof BroadcastChannel === 'undefined') {
      if (this.config.mode === 'create') {
        this.initLocalHostEngine();
        this.callbacks.onStatusChange('connected');
      } else {
        this.callbacks.onStatusChange('closed');
        this.callbacks.onError(
          'room_not_found',
          formatSlingPuckOnlineError('room_not_found'),
          true,
        );
      }
      return;
    }

    const bc = new BroadcastChannel(`${BC_CHANNEL_PREFIX}${this.config.roomCode}`);
    this.bc = bc;
    bc.addEventListener('message', (event: MessageEvent<BcActionMessage | BcEventMessage>) => {
      if (this.manualClose || this.roomClosed) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.kind === 'sp_bc_action' && this.hostEngine) {
        this.executeHostAction(data.token, data.action, data.payload);
        return;
      }

      if (data.kind === 'sp_bc_event') {
        if (data.targetToken && data.targetToken !== this.config.token) return;
        this.handleBcEvent(data);
      }
    });

    const saved = loadLocalRoomState(this.config.roomCode);
    if (this.config.mode === 'create' || (saved && saved.status !== 'closed')) {
      this.initLocalHostEngine(saved);
      this.callbacks.onStatusChange('connected');
      return;
    }

    this.postBcAction('join', {
      name: this.config.name,
      avatarId: this.config.avatarId,
      avatarUrl: this.config.avatarUrl,
      token: this.config.token,
    });

    this.bcJoinTimer = window.setTimeout(() => {
      this.bcJoinTimer = null;
      if (!this.hasEverConnected && !this.manualClose && !this.roomClosed) {
        this.roomClosed = true;
        this.callbacks.onStatusChange('closed');
        this.callbacks.onError(
          'room_not_found',
          formatSlingPuckOnlineError('room_not_found'),
          true,
        );
      }
    }, BC_JOIN_TIMEOUT_MS);
  }

  private initLocalHostEngine(existing?: PersistedSlingPuckRoomState | null): void {
    const engine = new SlingPuckRoomEngine({ initialState: existing ?? null });
    this.hostEngine = engine;
    const result = existing
      ? engine.joinRoom({
          name: this.config.name,
          avatarId: this.config.avatarId,
          avatarUrl: this.config.avatarUrl,
          token: this.config.token,
        })
      : engine.createRoom(this.config.roomCode, {
          name: this.config.name,
          avatarId: this.config.avatarId,
          avatarUrl: this.config.avatarUrl,
          token: this.config.token,
        });

    saveLocalRoomState(this.config.roomCode, engine.state);
    this.hasEverConnected = true;
    this.dispatchHostResult(this.config.token, result);
    this.ensureBcSimLoop();
  }

  private handleBcEvent(ev: BcEventMessage): void {
    if (this.bcJoinTimer !== null) {
      window.clearTimeout(this.bcJoinTimer);
      this.bcJoinTimer = null;
    }
    if (ev.type === 'frame' && ev.frame) {
      this.callbacks.onFrame?.(ev.frame);
      return;
    }
    if (ev.type === 'shot_fx' && ev.fx) {
      this.callbacks.onShotFx?.(ev.fx);
      return;
    }
    if (!this.hasEverConnected && ev.type === 'state') {
      this.hasEverConnected = true;
      this.callbacks.onStatusChange('connected');
    }

    if (ev.type === 'state' && ev.state) {
      this.callbacks.onState(normalizeSnapshot(ev.state));
    } else if (ev.type === 'chat' && ev.message) {
      this.callbacks.onChat(ev.message);
    } else if (ev.type === 'notice' && ev.notice) {
      this.callbacks.onNotice?.(ev.notice);
    } else if (ev.type === 'room_closed') {
      this.roomClosed = true;
      this.clearTimers();
      this.callbacks.onStatusChange('closed');
      this.callbacks.onRoomClosed(ev.reason ?? 'This room has been closed.');
    } else if (ev.type === 'error') {
      const code = ev.code ?? 'error';
      const message = formatSlingPuckOnlineError(code, ev.errorMessage);
      const fatal = FATAL_ERROR_CODES.has(code);
      if (fatal) {
        this.roomClosed = true;
        this.clearTimers();
        this.callbacks.onStatusChange('closed');
      }
      this.callbacks.onError(code, message, fatal);
    }
  }

  private executeHostAction(
    actorToken: string,
    action: BcActionMessage['action'],
    payload: Record<string, unknown> = {},
  ): void {
    const engine = this.hostEngine;
    if (!engine) return;

    if (action === 'drag_start') {
      engine.handleDragStart(actorToken, payload);
      return;
    }
    if (action === 'drag_move') {
      engine.handleDragMove(actorToken, payload);
      return;
    }
    if (action === 'drag_end') {
      const dragRes = engine.handleDragEnd(actorToken, payload);
      if (dragRes.shotFx) {
        this.emitToAll({ kind: 'sp_bc_event', type: 'shot_fx', fx: dragRes.shotFx });
      }
      return;
    }

    if (action === 'join') {
      const result = engine.joinRoom({
        name: payload.name,
        avatarId: payload.avatarId,
        avatarUrl: payload.avatarUrl,
        token: actorToken,
      });
      saveLocalRoomState(this.config.roomCode, engine.state);
      this.dispatchHostResult(actorToken, result);
      this.ensureBcSimLoop();
      return;
    }

    if (action === 'sync') {
      const snap = engine.getPublicSnapshotForToken(actorToken);
      if (snap) {
        this.emitToToken(actorToken, {
          kind: 'sp_bc_event',
          targetToken: actorToken,
          type: 'state',
          state: snap,
        });
      }
      return;
    }

    let result: SlingPuckEngineActionResult;
    switch (action) {
      case 'assign_seat':
        result = engine.handleAssignSeat(actorToken, payload);
        break;
      case 'swap_sides':
        result = engine.handleSwapSides(actorToken);
        break;
      case 'start_game':
        result = engine.handleStartGame(actorToken);
        break;
      case 'resign':
        result = engine.handleResign(actorToken);
        break;
      case 'rematch':
        result = engine.handleRematch(actorToken, payload);
        break;
      case 'chat':
        result = engine.handleChatByToken(actorToken, payload);
        break;
      case 'leave':
        result = engine.handleLeaveByToken(actorToken);
        break;
      default:
        return;
    }

    if (result.deleteStorage) {
      saveLocalRoomState(this.config.roomCode, null);
    } else if (result.persist) {
      saveLocalRoomState(this.config.roomCode, engine.state);
    }
    this.dispatchHostResult(actorToken, result);
    this.ensureBcSimLoop();
  }

  private emitToToken(targetToken: string, event: BcEventMessage): void {
    if (targetToken === this.config.token) {
      this.handleBcEvent(event);
      return;
    }
    this.bc?.postMessage({ ...event, targetToken });
  }

  private emitToAll(event: BcEventMessage): void {
    this.handleBcEvent(event);
    this.bc?.postMessage(event);
  }

  private dispatchHostResult(actorToken: string, result: SlingPuckEngineActionResult): void {
    const engine = this.hostEngine;
    if (!engine) return;

    if (!result.ok && result.error) {
      this.emitToToken(actorToken, {
        kind: 'sp_bc_event',
        targetToken: actorToken,
        type: 'error',
        code: result.error.code,
        errorMessage: result.error.message,
      });
      return;
    }

    if (result.notices?.length) {
      for (const notice of result.notices) {
        this.emitToAll({ kind: 'sp_bc_event', type: 'notice', notice });
      }
    }

    if (result.chatMessage) {
      this.emitToAll({ kind: 'sp_bc_event', type: 'chat', message: result.chatMessage });
    }

    if (result.closeRoom) {
      this.emitToAll({
        kind: 'sp_bc_event',
        type: 'room_closed',
        reason: result.closeReason ?? 'This room has been closed.',
      });
      return;
    }

    if (result.broadcastState && engine.state) {
      for (const p of engine.state.participants) {
        const snap = engine.getPublicSnapshotForToken(p.token);
        if (!snap) continue;
        this.emitToToken(p.token, {
          kind: 'sp_bc_event',
          targetToken: p.token,
          type: 'state',
          state: snap,
        });
      }
    }
  }

  private postBcAction(
    action: BcActionMessage['action'],
    payload?: Record<string, unknown>,
  ): boolean {
    if (this.hostEngine) {
      this.executeHostAction(this.config.token, action, payload);
      return true;
    }
    if (!this.bc) return false;
    this.bc.postMessage({
      kind: 'sp_bc_action',
      action,
      token: this.config.token,
      payload,
    } satisfies BcActionMessage);
    return true;
  }

  private rawSend(payload: Record<string, unknown>): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  public sendAssignSeat(participantId: string, target: SlingPuckAssignTarget): boolean {
    if (this.useLocalFallback) return this.postBcAction('assign_seat', { participantId, target });
    return this.rawSend({ type: 'assign_seat', participantId, target });
  }

  public sendSwapSides(): boolean {
    if (this.useLocalFallback) return this.postBcAction('swap_sides');
    return this.rawSend({ type: 'swap_sides' });
  }

  public sendStartGame(): boolean {
    if (this.useLocalFallback) return this.postBcAction('start_game');
    return this.rawSend({ type: 'start_game' });
  }

  public sendDragStart(puckId: number, x: number, y: number): boolean {
    if (this.useLocalFallback) return this.postBcAction('drag_start', { puckId, x, y });
    return this.rawSend({ type: 'drag_start', puckId, x, y });
  }

  public sendDragMove(x: number, y: number, vx?: number, vy?: number): boolean {
    if (this.useLocalFallback) return this.postBcAction('drag_move', { x, y, vx, vy });
    return this.rawSend({ type: 'drag_move', x, y, vx, vy });
  }

  public sendDragEnd(
    cancelled: boolean,
    x?: number,
    y?: number,
    vx?: number,
    vy?: number,
  ): boolean {
    const payload = { cancelled, x, y, vx, vy };
    if (this.useLocalFallback) return this.postBcAction('drag_end', payload);
    return this.rawSend({ type: 'shot', ...payload });
  }

  public sendResign(): boolean {
    if (this.useLocalFallback) return this.postBcAction('resign');
    return this.rawSend({ type: 'resign' });
  }

  public sendRematch(options?: { gameNumber?: number; cancel?: boolean; toLobby?: boolean }): boolean {
    const payload = {
      gameNumber: options?.gameNumber,
      cancel: options?.cancel,
      toLobby: options?.toLobby,
    };
    if (this.useLocalFallback) return this.postBcAction('rematch', payload);
    return this.rawSend({ type: 'rematch', ...payload });
  }

  public sendChat(text: string): boolean {
    if (this.useLocalFallback) return this.postBcAction('chat', { text });
    return this.rawSend({ type: 'chat', text });
  }

  public leave(): void {
    this.manualClose = true;
    this.clearTimers();
    if (this.useLocalFallback) {
      this.postBcAction('leave');
      this.bc?.close();
      this.bc = null;
      this.hostEngine = null;
      this.callbacks.onStatusChange('closed');
      return;
    }
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.rawSend({ type: 'leave' });
    }
    this.ws?.close(1000, 'leave');
    this.ws = null;
    this.callbacks.onStatusChange('closed');
  }

  public disconnect(): void {
    this.manualClose = true;
    this.clearTimers();
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
    if (this.ws) {
      this.ws.close(1000, 'unmount');
      this.ws = null;
    }
  }
}
