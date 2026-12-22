import type { RoomLobbyState, RoomStatus, RoomSyncEnvelope } from '../game/types';

/**
 * Clean real-time room transport supporting:
 * 1. Global WebSocket multiplayer via Cloudflare Durable Objects when VITE_WS_URL is configured
 *    (with exponential backoff reconnect, heartbeat ping/pong, and tab/network wake triggers).
 * 2. Instant zero-config BroadcastChannel sync across browser tabs when VITE_WS_URL is NOT configured.
 */

export type TransportMode = 'websocket' | 'broadcast' | 'offline';

export interface RoomProbeResult {
  exists: boolean;
  isMember?: boolean;
  players?: number;
  maxPlayers?: 2 | 3 | 4;
  status?: RoomStatus;
  hostName?: string | null;
}

export interface RoomTransportOptions {
  roomCode: string;
  senderId: string;
  seatToken?: string;
  onSeatToken?: (token: string, peerId: string) => void;
  onMessage: (envelope: RoomSyncEnvelope) => void;
  onStatusChange?: (mode: TransportMode, connected: boolean) => void;
  onReconnect?: () => void;
  getRoomInfo?: () => {
    active: boolean;
    players: number;
    maxPlayers: 2 | 3 | 4;
    status: RoomStatus;
    hostName: string | null;
    memberIds?: string[];
  };
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 10_000;
const HEARTBEAT_INTERVAL_MS = 20_000;
const HEARTBEAT_TIMEOUT_MS = 10_000;

export function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

export function sanitizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function buildInviteUrl(roomCode: string, maxPlayers?: 2 | 3 | 4): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.pathname = '/ludo';
  url.searchParams.delete('autostart');
  url.searchParams.set('room', sanitizeRoomCode(roomCode));
  if (maxPlayers) {
    url.searchParams.set('players', String(maxPlayers));
  }
  return url.toString();
}

/**
 * Probes whether an active room exists and returns its live metadata.
 * - Uses Cloudflare Worker `/rooms/:code/status?peer=ID` when VITE_WS_URL is configured.
 *   (Does NOT fall back to BroadcastChannel when VITE_WS_URL is set.)
 * - Uses a quick BroadcastChannel ping/pong across same-browser tabs when VITE_WS_URL is NOT set.
 */
export async function probeRoom(
  roomCode: string,
  timeoutMs = 800,
  peerId?: string,
  seatToken?: string,
): Promise<RoomProbeResult> {
  const cleanCode = sanitizeRoomCode(roomCode);
  if (!cleanCode || typeof window === 'undefined') return { exists: false };

  const wsBase = import.meta.env.VITE_WS_URL as string | undefined;
  if (wsBase) {
    try {
      const httpBase = wsBase
        .replace(/^wss:\/\//i, 'https://')
        .replace(/^ws:\/\//i, 'http://')
        .replace(/\/$/, '');
      const query = peerId ? `?peer=${encodeURIComponent(peerId)}` : '';
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), timeoutMs + 2500);
      const headers: Record<string, string> = {};
      if (seatToken) {
        headers.Authorization = `Bearer ${seatToken}`;
      }
      const res = await fetch(`${httpBase}/rooms/${encodeURIComponent(cleanCode)}/status${query}`, {
        signal: controller.signal,
        cache: 'no-store',
        headers,
      });
      window.clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as RoomProbeResult;
        return {
          exists: Boolean(data.exists),
          isMember: Boolean(data.isMember),
          players: data.players,
          maxPlayers: data.maxPlayers,
          status: data.status,
          hostName: data.hostName,
        };
      }
      if (res.status === 404) {
        return { exists: false };
      }
      return { exists: false };
    } catch {
      return { exists: false };
    }
  }

  if (typeof BroadcastChannel === 'undefined') {
    return { exists: false };
  }

  return new Promise<RoomProbeResult>((resolve) => {
    const probeId = `probe-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    let settled = false;
    const ch = new BroadcastChannel(`playpal_room_${cleanCode}`);

    const finish = (result: RoomProbeResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        ch.close();
      } catch {
        // ignore
      }
      resolve(result);
    };

    const timer = window.setTimeout(() => finish({ exists: false }), timeoutMs);

    ch.onmessage = (event) => {
      const parsed = event.data as RoomSyncEnvelope;
      if (!parsed || parsed.roomCode !== cleanCode || parsed.senderId === probeId) return;

      if (parsed.type === 'room_pong') {
        const info = (parsed.payload ?? {}) as Partial<RoomProbeResult> & {
          active?: boolean;
          memberIds?: string[];
        };
        const isMember =
          Boolean(info.isMember) ||
          Boolean(peerId && Array.isArray(info.memberIds) && info.memberIds.includes(peerId));
        finish({
          exists: info.active !== false,
          isMember,
          players: info.players,
          maxPlayers: info.maxPlayers,
          status: info.status,
          hostName: info.hostName,
        });
      } else if (parsed.type === 'lobby_state') {
        const lobby = parsed.payload as RoomLobbyState;
        if (lobby && Array.isArray(lobby.members) && lobby.members.length > 0) {
          finish({
            exists: true,
            isMember: Boolean(peerId && lobby.members.some((m) => m.peerId === peerId)),
            players: lobby.members.length,
            maxPlayers: lobby.maxPlayers,
            status: lobby.status,
            hostName: lobby.members.find((m) => m.isHost)?.name ?? null,
          });
        }
      } else if (parsed.type === 'game_state') {
        finish({ exists: true, status: 'playing' });
      }
    };

    const ping: RoomSyncEnvelope = {
      roomCode: cleanCode,
      senderId: probeId,
      type: 'room_ping',
      payload: { peerId },
      sentAt: Date.now(),
    };
    ch.postMessage(ping);
  });
}

export class RoomTransport {
  private readonly roomCode: string;
  private readonly senderId: string;
  private readonly onSeatToken?: (token: string, peerId: string) => void;
  private readonly onMessage: (envelope: RoomSyncEnvelope) => void;
  private readonly onStatusChange?: (mode: TransportMode, connected: boolean) => void;
  private readonly onReconnect?: () => void;
  private readonly getRoomInfo?: RoomTransportOptions['getRoomInfo'];
  private readonly useWebSocket: boolean;

  private seatToken: string | null = null;
  private channel: BroadcastChannel | null = null;
  private socket: WebSocket | null = null;
  private mode: TransportMode = 'offline';
  private closed = false;
  private connected = false;
  private hasOpenedOnce = false;
  private pendingQueue: Array<RoomSyncEnvelope> = [];

  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private heartbeatInterval: number | null = null;
  private heartbeatTimeout: number | null = null;

  private readonly handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.reconnectNowIfNeeded();
    }
  };
  private readonly handlePageShow = () => {
    this.reconnectNowIfNeeded();
  };
  private readonly handleOnline = () => {
    this.reconnectNowIfNeeded();
  };

  constructor(options: RoomTransportOptions) {
    this.roomCode = sanitizeRoomCode(options.roomCode);
    this.senderId = options.senderId;
    this.seatToken = options.seatToken ?? null;
    this.onSeatToken = options.onSeatToken;
    this.onMessage = options.onMessage;
    this.onStatusChange = options.onStatusChange;
    this.onReconnect = options.onReconnect;
    this.getRoomInfo = options.getRoomInfo;

    const wsBase = import.meta.env.VITE_WS_URL as string | undefined;
    this.useWebSocket = Boolean(wsBase && typeof WebSocket !== 'undefined');

    if (this.useWebSocket && typeof window !== 'undefined') {
      window.addEventListener('pageshow', this.handlePageShow);
      window.addEventListener('online', this.handleOnline);
    }
    if (this.useWebSocket && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.connect();
  }

  public getMode(): TransportMode {
    return this.mode;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public getSeatToken(): string | null {
    return this.seatToken;
  }

  public setSeatToken(token: string | null): void {
    this.seatToken = token;
  }

  public reconnectNowIfNeeded(): void {
    if (this.closed || !this.useWebSocket) return;
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)
    ) {
      // Send a quick heartbeat probe to confirm the resumed socket is actually alive
      if (this.socket.readyState === WebSocket.OPEN) {
        this.sendHeartbeatPing();
      }
      return;
    }
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.connectWebSocket();
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearHeartbeatTimers(): void {
    if (this.heartbeatInterval !== null) {
      window.clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    if (this.heartbeatTimeout !== null) {
      window.clearTimeout(this.heartbeatTimeout);
      this.heartbeatTimeout = null;
    }
  }

  private clearHeartbeatTimeout(): void {
    if (this.heartbeatTimeout !== null) {
      window.clearTimeout(this.heartbeatTimeout);
      this.heartbeatTimeout = null;
    }
  }

  private startHeartbeat(): void {
    this.clearHeartbeatTimers();
    this.heartbeatInterval = window.setInterval(() => {
      this.sendHeartbeatPing();
    }, HEARTBEAT_INTERVAL_MS);
  }

  private sendHeartbeatPing(): void {
    if (this.closed || !this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    try {
      this.socket.send(
        JSON.stringify({
          roomCode: this.roomCode,
          senderId: this.senderId,
          type: 'ping',
          payload: null,
          sentAt: Date.now(),
        }),
      );
    } catch {
      this.forceReconnectDeadSocket();
      return;
    }
    this.clearHeartbeatTimeout();
    this.heartbeatTimeout = window.setTimeout(() => {
      this.forceReconnectDeadSocket();
    }, HEARTBEAT_TIMEOUT_MS);
  }

  private forceReconnectDeadSocket(): void {
    if (this.closed) return;
    this.clearHeartbeatTimers();
    const dead = this.socket;
    this.socket = null;
    if (dead) {
      try {
        dead.close(4001, 'Heartbeat timeout');
      } catch {
        // ignore
      }
    }
    this.connected = false;
    this.onStatusChange?.('websocket', false);
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.closed || !this.useWebSocket || this.reconnectTimer !== null) return;
    const delay = Math.min(RECONNECT_MIN_MS * 2 ** this.reconnectAttempt, RECONNECT_MAX_MS);
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 10);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closed) {
        this.connectWebSocket();
      }
    }, delay);
  }

  private handlePing(): void {
    const info = this.getRoomInfo?.();
    this.send('room_pong', {
      active: info ? info.active : true,
      players: info?.players,
      maxPlayers: info?.maxPlayers,
      status: info?.status,
      hostName: info?.hostName,
      memberIds: info?.memberIds,
    });
  }

  private connect(): void {
    if (this.useWebSocket) {
      this.connectWebSocket();
      return;
    }
    this.setupBroadcastFallback();
  }

  private connectWebSocket(): void {
    if (this.closed) return;
    const wsBase = import.meta.env.VITE_WS_URL as string | undefined;
    if (!wsBase || typeof WebSocket === 'undefined') return;

    this.mode = 'websocket';
    if (this.socket) {
      const old = this.socket;
      this.socket = null;
      try {
        old.close(4000, 'Reconnecting');
      } catch {
        // ignore
      }
    }

    let ws: WebSocket;
    try {
      const cleanBase = wsBase.replace(/\/$/, '');
      const tokenParam = this.seatToken ? `&token=${encodeURIComponent(this.seatToken)}` : '';
      const wsUrl = `${cleanBase}/rooms/${encodeURIComponent(this.roomCode)}?peer=${encodeURIComponent(this.senderId)}${tokenParam}`;
      ws = new WebSocket(wsUrl);
      this.socket = ws;
    } catch {
      this.connected = false;
      this.onStatusChange?.('websocket', false);
      this.scheduleReconnect();
      return;
    }

    ws.addEventListener('open', () => {
      if (this.closed || this.socket !== ws) return;
      const isReconnect = this.hasOpenedOnce;
      this.hasOpenedOnce = true;
      this.reconnectAttempt = 0;
      this.clearReconnectTimer();
      this.mode = 'websocket';
      this.connected = true;
      this.startHeartbeat();
      this.onStatusChange?.('websocket', true);

      // Flush queued envelopes sent while connecting
      const queue = this.pendingQueue.splice(0, this.pendingQueue.length);
      for (const env of queue) {
        try {
          ws.send(JSON.stringify(env));
        } catch {
          // ignore
        }
      }

      if (isReconnect) {
        this.onReconnect?.();
      }
    });

    ws.addEventListener('message', (event) => {
      if (this.closed || this.socket !== ws) return;
      try {
        const parsed = JSON.parse(String(event.data)) as RoomSyncEnvelope;
        if (!parsed || parsed.roomCode !== this.roomCode) return;
        if (parsed.type === 'pong') {
          this.clearHeartbeatTimeout();
          return;
        }
        if (parsed.type === 'seat_token' && parsed.senderId === 'server') {
          const p = (parsed.payload ?? {}) as { seatToken?: unknown; peerId?: unknown };
          if (typeof p.seatToken === 'string' && p.seatToken.trim()) {
            this.seatToken = p.seatToken;
            this.onSeatToken?.(
              p.seatToken,
              typeof p.peerId === 'string' && p.peerId ? p.peerId : this.senderId,
            );
          }
          return;
        }
        if (parsed.senderId === this.senderId) return;
        if (parsed.type === 'room_ping') {
          this.handlePing();
          return;
        }
        this.onMessage(parsed);
      } catch {
        // ignore malformed frames
      }
    });

    ws.addEventListener('error', () => {
      if (this.closed || this.socket !== ws) return;
      // Never fall back to BroadcastChannel when VITE_WS_URL is configured;
      // let close/reconnect retry the real server cleanly.
      this.clearHeartbeatTimers();
      this.connected = false;
      this.onStatusChange?.('websocket', false);
      this.scheduleReconnect();
    });

    ws.addEventListener('close', () => {
      if (this.closed || this.socket !== ws) return;
      this.socket = null;
      this.clearHeartbeatTimers();
      this.connected = false;
      this.onStatusChange?.('websocket', false);
      this.scheduleReconnect();
    });
  }

  private setupBroadcastFallback(): void {
    if (this.closed) return;
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(`playpal_room_${this.roomCode}`);
      ch.onmessage = (event) => {
        const parsed = event.data as RoomSyncEnvelope;
        if (parsed && parsed.senderId !== this.senderId && parsed.roomCode === this.roomCode) {
          if (parsed.type === 'room_ping') {
            this.handlePing();
            return;
          }
          this.onMessage(parsed);
        }
      };
      this.channel = ch;
      this.mode = 'broadcast';
      this.connected = true;
      this.onStatusChange?.('broadcast', true);
      const queue = this.pendingQueue.splice(0, this.pendingQueue.length);
      for (const env of queue) {
        ch.postMessage(env);
      }
      return;
    }

    this.mode = 'offline';
    this.connected = false;
    this.onStatusChange?.('offline', false);
  }

  public send(type: RoomSyncEnvelope['type'], payload: unknown): void {
    if (this.closed) return;
    let finalPayload = payload;
    if (
      type === 'join' &&
      this.seatToken &&
      payload &&
      typeof payload === 'object' &&
      !('seatToken' in (payload as Record<string, unknown>))
    ) {
      finalPayload = { ...(payload as Record<string, unknown>), seatToken: this.seatToken };
    }
    const envelope: RoomSyncEnvelope = {
      roomCode: this.roomCode,
      senderId: this.senderId,
      type,
      payload: finalPayload,
      sentAt: Date.now(),
    };

    if (this.useWebSocket) {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        try {
          this.socket.send(JSON.stringify(envelope));
        } catch {
          this.pendingQueue.push(envelope);
          this.forceReconnectDeadSocket();
        }
      } else {
        // Keep queue bounded while waiting for reconnection
        if (this.pendingQueue.length < 40) {
          this.pendingQueue.push(envelope);
        }
      }
      return;
    }

    if (this.channel) {
      this.channel.postMessage(envelope);
    }
  }

  public close(): void {
    this.closed = true;
    this.connected = false;
    this.pendingQueue = [];
    this.clearReconnectTimer();
    this.clearHeartbeatTimers();

    if (this.useWebSocket && typeof window !== 'undefined') {
      window.removeEventListener('pageshow', this.handlePageShow);
      window.removeEventListener('online', this.handleOnline);
    }
    if (this.useWebSocket && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }

    if (this.socket) {
      const ws = this.socket;
      this.socket = null;
      try {
        ws.close(1000, 'Closed by client');
      } catch {
        // ignore
      }
    }
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // ignore
      }
      this.channel = null;
    }
  }
}
