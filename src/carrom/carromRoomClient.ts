import {
  CarromRoomEngine,
  type CarromEngineActionResult,
  type PersistedCarromRoomState,
} from './carromRoomEngine';
import type { CarromMatchMode, CoinFace, TowerFoulChoice, TowerTossSupplyChoice } from './carromTypes';
import {
  formatCarromOnlineError,
  getCarromWsBaseUrl,
  type CarromOnlineChatMessage,
  type CarromOnlineRoomNotice,
  type CarromOnlineRoomSnapshot,
  type CarromOnlineShotEvent,
  type CarromOnlineStrikerPreview,
} from './onlineProtocol';

export type CarromConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed';

export interface CarromOnlineConnectConfig {
  mode: 'create' | 'join';
  roomCode: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  token: string;
  matchMode?: CarromMatchMode;
}

export interface CarromRoomClientCallbacks {
  onStatusChange: (status: CarromConnectionStatus) => void;
  onState: (snapshot: CarromOnlineRoomSnapshot) => void;
  onShot?: (shot: CarromOnlineShotEvent, snapshot: CarromOnlineRoomSnapshot) => void;
  onStrikerPreview?: (preview: CarromOnlineStrikerPreview) => void;
  onChat: (message: CarromOnlineChatMessage) => void;
  onNotice?: (notice: CarromOnlineRoomNotice) => void;
  onError: (code: string, message: string, fatal: boolean) => void;
  onRoomClosed: (reason: string) => void;
}

const FATAL_ERROR_CODES = new Set([
  'room_not_found',
  'room_full',
  'room_closed',
  'server_unreachable',
]);

const BC_STORAGE_PREFIX = 'playpal.carrom.bcRoom.';
const BC_CHANNEL_PREFIX = 'playpal.carrom.room.';
const BC_JOIN_TIMEOUT_MS = 1800;

interface BcActionMessage {
  kind: 'carrom_bc_action';
  action:
    | 'join'
    | 'start_game'
    | 'set_mode'
    | 'swap_spectator'
    | 'carrom_shoot'
    | 'foul_return'
    | 'toss_call'
    | 'toss_choose'
    | 'striker_preview'
    | 'resign'
    | 'rematch'
    | 'chat'
    | 'leave'
    | 'sync';
  token: string;
  payload?: Record<string, unknown>;
}

interface BcEventMessage {
  kind: 'carrom_bc_event';
  targetToken?: string;
  type: 'state' | 'shot' | 'striker_preview' | 'chat' | 'notice' | 'error' | 'room_closed';
  state?: CarromOnlineRoomSnapshot;
  shot?: CarromOnlineShotEvent;
  preview?: CarromOnlineStrikerPreview;
  message?: CarromOnlineChatMessage;
  notice?: CarromOnlineRoomNotice;
  code?: string;
  errorMessage?: string;
  reason?: string;
}

function loadLocalRoomState(roomCode: string): PersistedCarromRoomState | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(`${BC_STORAGE_PREFIX}${roomCode}`);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedCarromRoomState;
  } catch {
    return null;
  }
}

function saveLocalRoomState(roomCode: string, state: PersistedCarromRoomState | null): void {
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

export class CarromRoomClient {
  private readonly config: CarromOnlineConnectConfig;
  private readonly callbacks: CarromRoomClientCallbacks;
  private ws: WebSocket | null = null;
  private bc: BroadcastChannel | null = null;
  private hostEngine: CarromRoomEngine | null = null;
  private bcJoinTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private hasEverConnected = false;
  private manualClose = false;
  private roomClosed = false;
  private useLocalFallback = false;

  constructor(config: CarromOnlineConnectConfig, callbacks: CarromRoomClientCallbacks) {
    this.config = config;
    this.callbacks = callbacks;
  }

  public connect(): void {
    this.manualClose = false;
    this.roomClosed = false;
    const wsBase = getCarromWsBaseUrl();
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
    const wsBase = getCarromWsBaseUrl();
    if (!wsBase) return;

    const url = `${wsBase}/ws?room=${encodeURIComponent(this.config.roomCode)}`;
    this.callbacks.onStatusChange(this.hasEverConnected ? 'reconnecting' : 'connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.callbacks.onError(
        'server_unreachable',
        formatCarromOnlineError('server_unreachable'),
        true,
      );
      return;
    }

    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws || this.manualClose) return;
      this.reconnectAttempts = 0;
      const shouldJoin = this.hasEverConnected || this.config.mode === 'join';
      this.hasEverConnected = true;
      this.callbacks.onStatusChange('connected');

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
          matchMode: this.config.matchMode ?? 'classic',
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

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.manualClose || this.roomClosed) {
        this.callbacks.onStatusChange('closed');
        return;
      }
      this.scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      // Handled by the close event
    });
  }

  private scheduleReconnect(): void {
    if (this.manualClose || this.roomClosed) return;
    if (!this.hasEverConnected && this.reconnectAttempts >= 2) {
      this.roomClosed = true;
      this.callbacks.onStatusChange('closed');
      this.callbacks.onError(
        'server_unreachable',
        formatCarromOnlineError('server_unreachable'),
        true,
      );
      return;
    }

    this.reconnectAttempts += 1;
    const delayMs = Math.min(8000, 600 * 1.6 ** (this.reconnectAttempts - 1));
    this.callbacks.onStatusChange('reconnecting');
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delayMs);
  }

  private handleServerMessage(msg: Record<string, unknown>): void {
    const type = String(msg.type ?? '');
    if (type === 'pong') return;

    if (type === 'state' && msg.state) {
      this.callbacks.onState(msg.state as CarromOnlineRoomSnapshot);
      return;
    }

    if (type === 'shot' && msg.shot && msg.state) {
      const shot = msg.shot as CarromOnlineShotEvent;
      const snapshot = msg.state as CarromOnlineRoomSnapshot;
      if (this.callbacks.onShot) {
        this.callbacks.onShot(shot, snapshot);
      } else {
        this.callbacks.onState(snapshot);
      }
      return;
    }

    if (type === 'striker_preview' && msg.preview) {
      this.callbacks.onStrikerPreview?.(msg.preview as CarromOnlineStrikerPreview);
      return;
    }

    if (type === 'chat' && msg.message) {
      this.callbacks.onChat(msg.message as CarromOnlineChatMessage);
      return;
    }

    if (type === 'notice' && msg.notice) {
      this.callbacks.onNotice?.(msg.notice as CarromOnlineRoomNotice);
      return;
    }

    if (type === 'room_closed') {
      this.roomClosed = true;
      this.clearTimers();
      this.callbacks.onStatusChange('closed');
      this.callbacks.onRoomClosed(String(msg.reason ?? 'This room has been closed.'));
      return;
    }

    if (type === 'error') {
      const code = String(msg.code ?? 'error');
      const message = formatCarromOnlineError(code, typeof msg.message === 'string' ? msg.message : undefined);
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
  // Same-browser BroadcastChannel fallback when VITE_CARROM_WS_URL is unset
  // ---------------------------------------------------------------------------

  private connectBroadcastFallback(): void {
    this.callbacks.onStatusChange('connecting');
    if (typeof BroadcastChannel === 'undefined') {
      // Single-tab degraded host mode if BroadcastChannel is unsupported
      if (this.config.mode === 'create') {
        this.initLocalHostEngine();
        this.callbacks.onStatusChange('connected');
      } else {
        this.callbacks.onStatusChange('closed');
        this.callbacks.onError(
          'room_not_found',
          formatCarromOnlineError('room_not_found'),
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

      if (data.kind === 'carrom_bc_action' && this.hostEngine) {
        this.executeHostAction(data.token, data.action, data.payload);
        return;
      }

      if (data.kind === 'carrom_bc_event') {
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

    // Guest tab: ask any host tab in the same browser to admit us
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
          formatCarromOnlineError('room_not_found'),
          true,
        );
      }
    }, BC_JOIN_TIMEOUT_MS);
  }

  private initLocalHostEngine(existing?: PersistedCarromRoomState | null): void {
    const engine = new CarromRoomEngine({ initialState: existing ?? null });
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
          matchMode: this.config.matchMode ?? 'classic',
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
      this.callbacks.onState(ev.state);
    } else if (ev.type === 'shot' && ev.shot && ev.state) {
      if (this.callbacks.onShot) {
        this.callbacks.onShot(ev.shot, ev.state);
      } else {
        this.callbacks.onState(ev.state);
      }
    } else if (ev.type === 'striker_preview' && ev.preview) {
      this.callbacks.onStrikerPreview?.(ev.preview);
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
      const message = formatCarromOnlineError(code, ev.errorMessage);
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
        this.emitToToken(actorToken, { kind: 'carrom_bc_event', targetToken: actorToken, type: 'state', state: snap });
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

    const participant = engine.findParticipantByToken(actorToken);
    if (!participant) {
      this.emitToToken(actorToken, {
        kind: 'carrom_bc_event',
        targetToken: actorToken,
        type: 'error',
        code: 'unauthorized',
        errorMessage: 'Join the room first.',
      });
      return;
    }

    let result: CarromEngineActionResult;
    switch (action) {
      case 'start_game':
        result = engine.handleStartGame(participant.role);
        break;
      case 'set_mode':
        result = engine.handleSetMode(participant.role, { matchMode: payload.matchMode });
        break;
      case 'swap_spectator':
        result = engine.handleSwapSpectator(participant.role, { spectatorId: payload.spectatorId });
        break;
      case 'striker_preview': {
        const previewRes = engine.handleStrikerPreview(participant.role, {
          strikerX: payload.strikerX,
          aiming: payload.aiming,
          angleRad: payload.angleRad,
          power: payload.power,
        });
        if (previewRes.ok && previewRes.strikerPreview && engine.state) {
          const tokens: string[] = [];
          if (engine.state.seats.white) tokens.push(engine.state.seats.white.token);
          if (engine.state.seats.black) tokens.push(engine.state.seats.black.token);
          for (const sp of engine.state.spectators) {
            tokens.push(sp.token);
          }
          for (const token of tokens) {
            if (token === actorToken) continue;
            this.emitToToken(token, {
              kind: 'carrom_bc_event',
              targetToken: token,
              type: 'striker_preview',
              preview: previewRes.strikerPreview,
            });
          }
        }
        return;
      }
      case 'carrom_shoot':
        result = engine.handleShoot(participant.role, {
          strikerX: payload.strikerX,
          angleRad: payload.angleRad,
          power: payload.power,
        });
        break;
      case 'foul_return':
        result = engine.handleTowerFoulChoice(participant.role, {
          choice: payload.choice,
        });
        break;
      case 'toss_call':
        result = engine.handleTowerTossCall(participant.role, {
          face: payload.face,
        });
        break;
      case 'toss_choose':
        result = engine.handleTowerTossChoice(participant.role, {
          choice: payload.choice,
        });
        break;
      case 'resign':
        result = engine.handleResign(participant.role);
        break;
      case 'rematch':
        result = engine.handleRematch(participant.role);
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

  private dispatchHostResult(actorToken: string, result: CarromEngineActionResult): void {
    const engine = this.hostEngine;
    if (!engine) return;

    if (!result.ok && result.error) {
      this.emitToToken(actorToken, {
        kind: 'carrom_bc_event',
        targetToken: actorToken,
        type: 'error',
        code: result.error.code,
        errorMessage: result.error.message,
      });
      return;
    }

    if (result.notices?.length) {
      for (const notice of result.notices) {
        this.emitToAll({ kind: 'carrom_bc_event', type: 'notice', notice });
      }
    }

    if (result.chatMessage) {
      this.emitToAll({ kind: 'carrom_bc_event', type: 'chat', message: result.chatMessage });
    }

    if (result.closeRoom) {
      this.emitToAll({
        kind: 'carrom_bc_event',
        type: 'room_closed',
        reason: result.closeReason ?? 'This room has been closed.',
      });
      return;
    }

    if (result.broadcastState && engine.state) {
      const tokens: string[] = [];
      if (engine.state.seats.white) tokens.push(engine.state.seats.white.token);
      if (engine.state.seats.black) tokens.push(engine.state.seats.black.token);
      for (const sp of engine.state.spectators) {
        tokens.push(sp.token);
      }

      for (const token of tokens) {
        const snap = engine.getPublicSnapshotForToken(token);
        if (!snap) continue;
        if (result.shotEvent) {
          this.emitToToken(token, {
            kind: 'carrom_bc_event',
            targetToken: token,
            type: 'shot',
            shot: result.shotEvent,
            state: snap,
          });
        } else {
          this.emitToToken(token, {
            kind: 'carrom_bc_event',
            targetToken: token,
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
      kind: 'carrom_bc_action',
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

  public sendStartGame(): boolean {
    if (this.useLocalFallback) return this.postBcAction('start_game');
    return this.rawSend({ type: 'start_game' });
  }

  public sendSetMode(matchMode: CarromMatchMode): boolean {
    if (this.useLocalFallback) return this.postBcAction('set_mode', { matchMode });
    return this.rawSend({ type: 'set_mode', matchMode });
  }

  public sendSwapSpectator(spectatorId: string): boolean {
    if (this.useLocalFallback) return this.postBcAction('swap_spectator', { spectatorId });
    return this.rawSend({ type: 'swap_spectator', spectatorId });
  }

  public sendStrikerPreview(
    strikerX: number,
    aim?: { angleRad: number; power: number } | null,
  ): boolean {
    const payload = {
      strikerX,
      aiming: Boolean(aim),
      angleRad: aim ? aim.angleRad : null,
      power: aim ? aim.power : null,
    };
    if (this.useLocalFallback) {
      return this.postBcAction('striker_preview', payload);
    }
    return this.rawSend({ type: 'striker_preview', ...payload });
  }

  public sendShoot(strikerX: number, angleRad: number, power: number): boolean {
    if (this.useLocalFallback) {
      return this.postBcAction('carrom_shoot', { strikerX, angleRad, power });
    }
    return this.rawSend({ type: 'carrom_shoot', strikerX, angleRad, power });
  }

  public sendFoulReturn(choice: TowerFoulChoice): boolean {
    if (this.useLocalFallback) {
      return this.postBcAction('foul_return', { choice });
    }
    return this.rawSend({ type: 'foul_return', choice });
  }

  public sendTossCall(face: CoinFace): boolean {
    if (this.useLocalFallback) {
      return this.postBcAction('toss_call', { face });
    }
    return this.rawSend({ type: 'toss_call', face });
  }

  public sendTossChoose(choice: TowerTossSupplyChoice): boolean {
    if (this.useLocalFallback) {
      return this.postBcAction('toss_choose', { choice });
    }
    return this.rawSend({ type: 'toss_choose', choice });
  }

  public sendResign(): boolean {
    if (this.useLocalFallback) return this.postBcAction('resign');
    return this.rawSend({ type: 'resign' });
  }

  public sendRematch(): boolean {
    if (this.useLocalFallback) return this.postBcAction('rematch');
    return this.rawSend({ type: 'rematch' });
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
