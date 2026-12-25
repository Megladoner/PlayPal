import {
  POOL_TEAM_CAPACITY,
  formatPoolOnlineError,
  getPoolWsBaseUrl,
  type PoolAssignTarget,
  type PoolMatchMode,
  type PoolOnlineAimPreview,
  type PoolOnlineChatMessage,
  type PoolOnlineRoomNotice,
  type PoolOnlineRoomSnapshot,
  type PoolOnlineShotEvent,
} from './onlineProtocol';
import {
  PoolRoomEngine,
  type PersistedPoolRoomState,
  type PoolEngineActionResult,
} from './poolRoomEngine';

export type PoolConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed';

export interface PoolOnlineConnectConfig {
  mode: 'create' | 'join';
  roomCode: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  token: string;
  matchMode?: PoolMatchMode;
}

export interface PoolRoomClientCallbacks {
  onStatusChange: (status: PoolConnectionStatus) => void;
  onState: (snapshot: PoolOnlineRoomSnapshot) => void;
  onShot?: (shot: PoolOnlineShotEvent, snapshot: PoolOnlineRoomSnapshot) => void;
  onAimPreview?: (preview: PoolOnlineAimPreview) => void;
  onChat: (message: PoolOnlineChatMessage) => void;
  onNotice?: (notice: PoolOnlineRoomNotice) => void;
  onError: (code: string, message: string, fatal: boolean) => void;
  onRoomClosed: (reason: string) => void;
}

const FATAL_ERROR_CODES = new Set([
  'room_not_found',
  'room_full',
  'room_closed',
  'server_unreachable',
]);

const BC_STORAGE_PREFIX = 'playpal.pool.bcRoom.';
const BC_CHANNEL_PREFIX = 'playpal.pool.room.';
const BC_JOIN_TIMEOUT_MS = 1800;

interface BcActionMessage {
  kind: 'pool_bc_action';
  action:
    | 'join'
    | 'set_mode'
    | 'assign_seat'
    | 'start_game'
    | 'place_cue_ball'
    | 'aim_preview'
    | 'pool_shoot'
    | 'resign'
    | 'rematch'
    | 'chat'
    | 'leave'
    | 'sync';
  token: string;
  payload?: Record<string, unknown>;
}

interface BcEventMessage {
  kind: 'pool_bc_event';
  targetToken?: string;
  type: 'state' | 'shot' | 'aim_preview' | 'chat' | 'notice' | 'error' | 'room_closed';
  state?: PoolOnlineRoomSnapshot;
  shot?: PoolOnlineShotEvent;
  preview?: PoolOnlineAimPreview;
  message?: PoolOnlineChatMessage;
  notice?: PoolOnlineRoomNotice;
  code?: string;
  errorMessage?: string;
  reason?: string;
}

function normalizeSnapshot(raw: PoolOnlineRoomSnapshot): PoolOnlineRoomSnapshot {
  const mode: PoolMatchMode =
    raw.matchMode && raw.matchMode in POOL_TEAM_CAPACITY ? raw.matchMode : '1v1';
  return {
    ...raw,
    matchMode: mode,
    participants: Array.isArray(raw.participants) ? raw.participants : [],
    rematchReadyIds: Array.isArray(raw.rematchReadyIds) ? raw.rematchReadyIds : [],
    chat: Array.isArray(raw.chat) ? raw.chat : [],
    teamShooterIndex:
      Array.isArray(raw.teamShooterIndex) && raw.teamShooterIndex.length === 2
        ? [raw.teamShooterIndex[0], raw.teamShooterIndex[1]]
        : [0, 0],
  };
}

function loadLocalRoomState(roomCode: string): PersistedPoolRoomState | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(`${BC_STORAGE_PREFIX}${roomCode}`);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedPoolRoomState;
  } catch {
    return null;
  }
}

function saveLocalRoomState(roomCode: string, state: PersistedPoolRoomState | null): void {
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

export class PoolRoomClient {
  private readonly config: PoolOnlineConnectConfig;
  private readonly callbacks: PoolRoomClientCallbacks;
  private ws: WebSocket | null = null;
  private bc: BroadcastChannel | null = null;
  private hostEngine: PoolRoomEngine | null = null;
  private bcJoinTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private hasEverConnected = false;
  private awaitingInitialSnapshot = false;
  private manualClose = false;
  private roomClosed = false;
  private useLocalFallback = false;

  constructor(config: PoolOnlineConnectConfig, callbacks: PoolRoomClientCallbacks) {
    this.config = config;
    this.callbacks = callbacks;
  }

  public connect(): void {
    this.manualClose = false;
    this.roomClosed = false;
    const wsBase = getPoolWsBaseUrl();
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
  }

  private openSocket(): void {
    if (this.manualClose || this.roomClosed) return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)
    ) {
      return;
    }
    const wsBase = getPoolWsBaseUrl();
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
        formatPoolOnlineError('server_unreachable'),
        true,
      );
      return;
    }

    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws || this.manualClose) return;
      const shouldJoin = this.hasEverConnected || this.config.mode === 'join';

      // Keep status in connecting/reconnecting until a real snapshot arrives so a
      // rapid drop-after-open loop cannot flash "connected" on and off.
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
          matchMode: this.config.matchMode ?? '1v1',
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
        console.warn('[PoolWS] closed', {
          roomCode: this.config.roomCode,
          code,
          reason,
          attempt: this.reconnectAttempts,
        });
      }

      // Never reconnect in a ping-pong loop when replaced by another tab/session
      // or explicitly rejected by policy.
      if (reason === 'Replaced by reconnect') {
        this.roomClosed = true;
        this.clearTimers();
        this.callbacks.onStatusChange('closed');
        this.callbacks.onError(
          'replaced',
          'This room was opened in another tab or window.',
          false,
        );
        return;
      }
      if (reason === 'Left room' || code === 1008) {
        this.roomClosed = true;
        this.clearTimers();
        this.callbacks.onStatusChange('closed');
        if (code === 1008) {
          this.callbacks.onError(
            reason || 'room_closed',
            formatPoolOnlineError(reason || 'room_closed'),
            true,
          );
        }
        return;
      }

      this.scheduleReconnect();
    });

    ws.addEventListener('error', (event) => {
      if (this.ws !== ws || this.manualClose) return;
      console.warn('[PoolWS] socket error', {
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
        formatPoolOnlineError('server_unreachable'),
        true,
      );
      return;
    }

    this.reconnectAttempts += 1;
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
    const type = String(msg.type ?? '');
    if (type === 'pong') return;

    if (type === 'state' && msg.state) {
      this.confirmSnapshotConnected();
      this.callbacks.onState(normalizeSnapshot(msg.state as PoolOnlineRoomSnapshot));
      return;
    }

    if (type === 'shot' && msg.shot && msg.state) {
      this.confirmSnapshotConnected();
      const shot = msg.shot as PoolOnlineShotEvent;
      const snapshot = normalizeSnapshot(msg.state as PoolOnlineRoomSnapshot);
      if (this.callbacks.onShot) {
        this.callbacks.onShot(shot, snapshot);
      } else {
        this.callbacks.onState(snapshot);
      }
      return;
    }

    if (type === 'aim_preview' && msg.preview) {
      this.callbacks.onAimPreview?.(msg.preview as PoolOnlineAimPreview);
      return;
    }

    if (type === 'chat' && msg.message) {
      this.callbacks.onChat(msg.message as PoolOnlineChatMessage);
      return;
    }

    if (type === 'notice' && msg.notice) {
      this.callbacks.onNotice?.(msg.notice as PoolOnlineRoomNotice);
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
      const message = formatPoolOnlineError(
        code,
        typeof msg.message === 'string' ? msg.message : undefined,
      );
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
  // Same-browser BroadcastChannel fallback when VITE_POOL_WS_URL is unset
  // ---------------------------------------------------------------------------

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
          formatPoolOnlineError('room_not_found'),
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

      if (data.kind === 'pool_bc_action' && this.hostEngine) {
        this.executeHostAction(data.token, data.action, data.payload);
        return;
      }

      if (data.kind === 'pool_bc_event') {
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
          formatPoolOnlineError('room_not_found'),
          true,
        );
      }
    }, BC_JOIN_TIMEOUT_MS);
  }

  private initLocalHostEngine(existing?: PersistedPoolRoomState | null): void {
    const engine = new PoolRoomEngine({ initialState: existing ?? null });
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
          matchMode: this.config.matchMode ?? '1v1',
          token: this.config.token,
        });

    saveLocalRoomState(this.config.roomCode, engine.state);
    this.hasEverConnected = true;
    this.dispatchHostResult(this.config.token, result);
  }

  private handleBcEvent(ev: BcEventMessage): void {
    if (this.bcJoinTimer !== null) {
      window.clearTimeout(this.bcJoinTimer);
      this.bcJoinTimer = null;
    }
    if (!this.hasEverConnected && (ev.type === 'state' || ev.type === 'shot')) {
      this.hasEverConnected = true;
      this.callbacks.onStatusChange('connected');
    }

    if (ev.type === 'state' && ev.state) {
      this.callbacks.onState(normalizeSnapshot(ev.state));
    } else if (ev.type === 'shot' && ev.shot && ev.state) {
      const normalized = normalizeSnapshot(ev.state);
      if (this.callbacks.onShot) {
        this.callbacks.onShot(ev.shot, normalized);
      } else {
        this.callbacks.onState(normalized);
      }
    } else if (ev.type === 'aim_preview' && ev.preview) {
      this.callbacks.onAimPreview?.(ev.preview);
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
      const message = formatPoolOnlineError(code, ev.errorMessage);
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

    if (action === 'join') {
      const result = engine.joinRoom({
        name: payload.name,
        avatarId: payload.avatarId,
        avatarUrl: payload.avatarUrl,
        token: actorToken,
      });
      saveLocalRoomState(this.config.roomCode, engine.state);
      this.dispatchHostResult(actorToken, result);
      return;
    }

    if (action === 'sync') {
      const snap = engine.getPublicSnapshotForToken(actorToken);
      if (snap) {
        this.emitToToken(actorToken, {
          kind: 'pool_bc_event',
          targetToken: actorToken,
          type: 'state',
          state: snap,
        });
      }
      return;
    }

    if (action === 'chat') {
      const result = engine.handleChatByToken(actorToken, { text: payload.text });
      saveLocalRoomState(this.config.roomCode, engine.state);
      this.dispatchHostResult(actorToken, result);
      return;
    }

    if (action === 'leave') {
      const result = engine.handleLeaveByToken(actorToken);
      if (result.deleteStorage) {
        saveLocalRoomState(this.config.roomCode, null);
      } else {
        saveLocalRoomState(this.config.roomCode, engine.state);
      }
      this.dispatchHostResult(actorToken, result);
      return;
    }

    if (action === 'aim_preview') {
      const previewRes = engine.handleAimPreview(actorToken, {
        angle: payload.angle,
        power: payload.power,
        cueX: payload.cueX,
        cueY: payload.cueY,
      });
      if (previewRes.ok && previewRes.aimPreview && engine.state) {
        for (const p of engine.state.participants) {
          if (p.token === actorToken) continue;
          this.emitToToken(p.token, {
            kind: 'pool_bc_event',
            targetToken: p.token,
            type: 'aim_preview',
            preview: previewRes.aimPreview,
          });
        }
      }
      return;
    }

    let result: PoolEngineActionResult;
    switch (action) {
      case 'set_mode':
        result = engine.handleSetMode(actorToken, { matchMode: payload.matchMode });
        break;
      case 'assign_seat':
        result = engine.handleAssignSeat(actorToken, {
          participantId: payload.participantId,
          target: payload.target,
        });
        break;
      case 'start_game':
        result = engine.handleStartGame(actorToken);
        break;
      case 'place_cue_ball':
        result = engine.handlePlaceCueBall(actorToken, {
          x: payload.x,
          y: payload.y,
        });
        break;
      case 'pool_shoot':
        result = engine.handleShoot(actorToken, {
          angle: payload.angle,
          power: payload.power,
          cueX: payload.cueX,
          cueY: payload.cueY,
        });
        break;
      case 'resign':
        result = engine.handleResign(actorToken);
        break;
      case 'rematch':
        result = engine.handleRematch(actorToken, {
          gameNumber: payload.gameNumber,
          cancel: payload.cancel,
          toLobby: payload.toLobby,
        });
        break;
      default:
        return;
    }

    saveLocalRoomState(this.config.roomCode, engine.state);
    this.dispatchHostResult(actorToken, result);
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

  private dispatchHostResult(actorToken: string, result: PoolEngineActionResult): void {
    const engine = this.hostEngine;
    if (!engine) return;

    if (!result.ok && result.error) {
      this.emitToToken(actorToken, {
        kind: 'pool_bc_event',
        targetToken: actorToken,
        type: 'error',
        code: result.error.code,
        errorMessage: result.error.message,
      });
      return;
    }

    if (result.notices?.length) {
      for (const notice of result.notices) {
        this.emitToAll({ kind: 'pool_bc_event', type: 'notice', notice });
      }
    }

    if (result.chatMessage) {
      this.emitToAll({ kind: 'pool_bc_event', type: 'chat', message: result.chatMessage });
    }

    if (result.closeRoom) {
      this.emitToAll({
        kind: 'pool_bc_event',
        type: 'room_closed',
        reason: result.closeReason ?? 'This room has been closed.',
      });
      return;
    }

    if (result.broadcastState && engine.state) {
      for (const p of engine.state.participants) {
        const snap = engine.getPublicSnapshotForToken(p.token);
        if (!snap) continue;
        if (result.shotEvent) {
          this.emitToToken(p.token, {
            kind: 'pool_bc_event',
            targetToken: p.token,
            type: 'shot',
            shot: result.shotEvent,
            state: snap,
          });
        } else {
          this.emitToToken(p.token, {
            kind: 'pool_bc_event',
            targetToken: p.token,
            type: 'state',
            state: snap,
          });
        }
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
      kind: 'pool_bc_action',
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

  public sendSetMode(matchMode: PoolMatchMode): boolean {
    if (this.useLocalFallback) return this.postBcAction('set_mode', { matchMode });
    return this.rawSend({ type: 'set_mode', matchMode });
  }

  public sendAssignSeat(participantId: string, target: PoolAssignTarget): boolean {
    if (this.useLocalFallback) return this.postBcAction('assign_seat', { participantId, target });
    return this.rawSend({ type: 'assign_seat', participantId, target });
  }

  public sendStartGame(): boolean {
    if (this.useLocalFallback) return this.postBcAction('start_game');
    return this.rawSend({ type: 'start_game' });
  }

  public sendPlaceCueBall(x: number, y: number): boolean {
    if (this.useLocalFallback) return this.postBcAction('place_cue_ball', { x, y });
    return this.rawSend({ type: 'place_cue_ball', x, y });
  }

  public sendAimPreview(payload: {
    angle: number;
    power?: number | null;
    cueX?: number;
    cueY?: number;
  }): boolean {
    if (this.useLocalFallback) return this.postBcAction('aim_preview', payload);
    return this.rawSend({ type: 'aim_preview', ...payload });
  }

  public sendShoot(payload: {
    angle: number;
    power: number;
    cueX?: number;
    cueY?: number;
  }): boolean {
    if (this.useLocalFallback) return this.postBcAction('pool_shoot', payload);
    return this.rawSend({ type: 'pool_shoot', ...payload });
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
