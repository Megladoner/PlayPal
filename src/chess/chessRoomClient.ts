import {
  formatOnlineErrorMessage,
  getChessWsBaseUrl,
  sanitizeChessRoomCode,
  type OnlineChatMessage,
  type OnlineRoomNotice,
  type OnlineRoomSnapshot,
} from './onlineProtocol';
import type { TimeControlId } from './timeControl';

export interface OnlineConnectConfig {
  mode: 'create' | 'join';
  roomCode: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  token: string;
  timeControlId?: TimeControlId;
}

export interface ChessRoomClientCallbacks {
  onStatusChange: (status: 'connecting' | 'connected' | 'reconnecting' | 'closed') => void;
  onState: (snapshot: OnlineRoomSnapshot) => void;
  onChat: (message: OnlineChatMessage) => void;
  onNotice?: (notice: OnlineRoomNotice) => void;
  onError: (code: string, message: string, fatal: boolean) => void;
  onRoomClosed: (message: string) => void;
}

const FATAL_ERROR_CODES = new Set([
  'room_not_found',
  'room_full',
  'invalid_token',
  'room_closed',
]);

export class ChessRoomClient {
  private readonly callbacks: ChessRoomClientCallbacks;
  private config: OnlineConnectConfig;
  private ws: WebSocket | null = null;
  private closedManually = false;
  private hasEverOpened = false;
  private hasJoinedSeat = false;
  private receivedFatalError = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private connectTimeoutTimer: number | null = null;

  constructor(config: OnlineConnectConfig, callbacks: ChessRoomClientCallbacks) {
    this.config = {
      ...config,
      roomCode: sanitizeChessRoomCode(config.roomCode),
    };
    this.callbacks = callbacks;
  }

  public connect(): void {
    this.closedManually = false;
    this.receivedFatalError = false;
    this.openSocket();
  }

  public close(): void {
    this.closedManually = true;
    this.clearTimers();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      try {
        sock.close(1000, 'Client left');
      } catch {
        // ignore
      }
    }
    this.callbacks.onStatusChange('closed');
  }

  public sendMove(from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n'): boolean {
    return this.send({
      type: 'move',
      from,
      to,
      ...(promotion ? { promotion } : {}),
    });
  }

  public sendResign(): boolean {
    return this.send({ type: 'resign' });
  }

  public sendOfferDraw(): boolean {
    return this.send({ type: 'offer_draw' });
  }

  public sendAcceptDraw(): boolean {
    return this.send({ type: 'accept_draw' });
  }

  public sendDeclineDraw(): boolean {
    return this.send({ type: 'decline_draw' });
  }

  public sendRematch(): boolean {
    return this.send({ type: 'rematch' });
  }

  public sendStartGame(): boolean {
    return this.send({ type: 'start_game' });
  }

  public sendSwapSpectator(spectatorId: string): boolean {
    return this.send({ type: 'swap_spectator', spectatorId });
  }

  public sendLeaveRoom(): boolean {
    return this.send({ type: 'leave' });
  }

  public sendChat(text: string): boolean {
    return this.send({ type: 'chat', text });
  }

  public requestSync(): boolean {
    return this.send({ type: 'sync' });
  }

  private send(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.connectTimeoutTimer !== null) {
      window.clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
  }

  private openSocket(): void {
    if (this.closedManually || this.receivedFatalError) return;
    this.clearTimers();

    const wsUrl = `${getChessWsBaseUrl()}/ws?game=${encodeURIComponent(this.config.roomCode)}`;
    this.callbacks.onStatusChange(this.hasEverOpened ? 'reconnecting' : 'connecting');

    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
    } catch {
      this.handleUnreachable();
      return;
    }
    this.ws = socket;

    this.connectTimeoutTimer = window.setTimeout(() => {
      if (socket.readyState !== WebSocket.OPEN) {
        try {
          socket.close();
        } catch {
          // ignore
        }
      }
    }, 8_000);

    socket.onopen = () => {
      if (this.ws !== socket || this.closedManually) return;
      if (this.connectTimeoutTimer !== null) {
        window.clearTimeout(this.connectTimeoutTimer);
        this.connectTimeoutTimer = null;
      }
      this.hasEverOpened = true;
      this.reconnectAttempt = 0;
      this.callbacks.onStatusChange('connected');

      // Once a room has been created and joined, always reconnect with `join` + secret token
      if (!this.hasJoinedSeat && this.config.mode === 'create') {
        this.send({
          type: 'create',
          name: this.config.name,
          ...(this.config.avatarId ? { avatarId: this.config.avatarId } : {}),
          avatarUrl: this.config.avatarUrl ?? null,
          token: this.config.token,
          timeControlId: this.config.timeControlId ?? 'none',
        });
      } else {
        this.send({
          type: 'join',
          name: this.config.name,
          ...(this.config.avatarId ? { avatarId: this.config.avatarId } : {}),
          avatarUrl: this.config.avatarUrl ?? null,
          token: this.config.token,
        });
      }

      this.pingTimer = window.setInterval(() => {
        this.send({ type: 'ping' });
      }, 20_000);
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket || this.closedManually) return;
      if (typeof event.data !== 'string') return;
      let msg: { type?: string; [key: string]: unknown };
      try {
        msg = JSON.parse(event.data) as { type?: string; [key: string]: unknown };
      } catch {
        return;
      }

      if (msg.type === 'pong') return;

      if (msg.type === 'state' && msg.state) {
        this.hasJoinedSeat = true;
        this.config.mode = 'join';
        this.callbacks.onState(msg.state as OnlineRoomSnapshot);
        return;
      }

      if (msg.type === 'chat' && msg.message) {
        this.callbacks.onChat(msg.message as OnlineChatMessage);
        return;
      }

      if (msg.type === 'notice' && msg.notice) {
        this.callbacks.onNotice?.(msg.notice as OnlineRoomNotice);
        return;
      }

      if (msg.type === 'room_closed') {
        const message = typeof msg.message === 'string' ? msg.message : 'Room closed.';
        this.receivedFatalError = true;
        this.clearTimers();
        this.callbacks.onRoomClosed(message);
        return;
      }

      if (msg.type === 'error') {
        const code = typeof msg.code === 'string' ? msg.code : 'error';
        const message = formatOnlineErrorMessage(
          code,
          typeof msg.message === 'string' ? msg.message : undefined,
        );
        const fatal = FATAL_ERROR_CODES.has(code);
        if (fatal) {
          this.receivedFatalError = true;
          this.clearTimers();
        }
        this.callbacks.onError(code, message, fatal);
      }
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.clearTimers();
      if (this.closedManually || this.receivedFatalError) return;

      if (!this.hasEverOpened) {
        this.handleUnreachable();
        return;
      }

      this.scheduleReconnect();
    };

    socket.onerror = () => {
      // onclose handles cleanup and retry
    };
  }

  private handleUnreachable(): void {
    this.reconnectAttempt += 1;
    if (this.reconnectAttempt >= 2) {
      this.receivedFatalError = true;
      this.callbacks.onError(
        'server_unreachable',
        formatOnlineErrorMessage('server_unreachable'),
        true,
      );
      this.callbacks.onStatusChange('closed');
      return;
    }
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.closedManually || this.receivedFatalError) return;
    this.callbacks.onStatusChange('reconnecting');
    const delay = Math.min(1_000 * 2 ** Math.min(this.reconnectAttempt, 4), 10_000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }
}
