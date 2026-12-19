import type { RoomLobbyState, RoomStatus, RoomSyncEnvelope } from '../game/types';

/**
 * Clean real-time room transport supporting:
 * 1. Global WebSocket multiplayer via Cloudflare Durable Objects when VITE_WS_URL is configured.
 * 2. Instant zero-config BroadcastChannel sync across browser tabs when running purely statically.
 */

export type TransportMode = 'websocket' | 'broadcast' | 'offline';

export interface RoomProbeResult {
  exists: boolean;
  players?: number;
  maxPlayers?: 2 | 3 | 4;
  status?: RoomStatus;
  hostName?: string | null;
}

export interface RoomTransportOptions {
  roomCode: string;
  senderId: string;
  onMessage: (envelope: RoomSyncEnvelope) => void;
  onStatusChange?: (mode: TransportMode, connected: boolean) => void;
  getRoomInfo?: () => {
    active: boolean;
    players: number;
    maxPlayers: 2 | 3 | 4;
    status: RoomStatus;
    hostName: string | null;
  };
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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

export function isWebSocketServerConfigured(): boolean {
  return Boolean(import.meta.env.VITE_WS_URL);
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
 * - Uses Cloudflare Worker `/rooms/:code/status` when VITE_WS_URL is configured.
 * - Falls back to a quick BroadcastChannel ping/pong across same-browser tabs.
 */
export async function probeRoom(roomCode: string, timeoutMs = 800): Promise<RoomProbeResult> {
  const cleanCode = sanitizeRoomCode(roomCode);
  if (!cleanCode || typeof window === 'undefined') return { exists: false };

  const wsBase = import.meta.env.VITE_WS_URL as string | undefined;
  if (wsBase) {
    try {
      const httpBase = wsBase
        .replace(/^wss:\/\//i, 'https://')
        .replace(/^ws:\/\//i, 'http://')
        .replace(/\/$/, '');
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), timeoutMs + 1500);
      const res = await fetch(`${httpBase}/rooms/${encodeURIComponent(cleanCode)}/status`, {
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as RoomProbeResult;
        return {
          exists: Boolean(data.exists),
          players: data.players,
          maxPlayers: data.maxPlayers,
          status: data.status,
          hostName: data.hostName,
        };
      }
      if (res.status === 404) {
        return { exists: false };
      }
    } catch {
      // Fall through to BroadcastChannel probe for local/same-browser testing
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
        const info = (parsed.payload ?? {}) as Partial<RoomProbeResult> & { active?: boolean };
        finish({
          exists: info.active !== false,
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
      payload: null,
      sentAt: Date.now(),
    };
    ch.postMessage(ping);
  });
}

export async function checkRoomExists(roomCode: string, timeoutMs = 800): Promise<boolean> {
  const result = await probeRoom(roomCode, timeoutMs);
  return result.exists;
}

export class RoomTransport {
  private readonly roomCode: string;
  private readonly senderId: string;
  private readonly onMessage: (envelope: RoomSyncEnvelope) => void;
  private readonly onStatusChange?: (mode: TransportMode, connected: boolean) => void;
  private readonly getRoomInfo?: RoomTransportOptions['getRoomInfo'];
  private channel: BroadcastChannel | null = null;
  private socket: WebSocket | null = null;
  private mode: TransportMode = 'offline';
  private closed = false;
  private pendingQueue: Array<RoomSyncEnvelope> = [];

  constructor(options: RoomTransportOptions) {
    this.roomCode = sanitizeRoomCode(options.roomCode);
    this.senderId = options.senderId;
    this.onMessage = options.onMessage;
    this.onStatusChange = options.onStatusChange;
    this.getRoomInfo = options.getRoomInfo;

    this.connect();
  }

  public getMode(): TransportMode {
    return this.mode;
  }

  private handlePing(): void {
    const info = this.getRoomInfo?.();
    this.send('room_pong', {
      active: info ? info.active : true,
      players: info?.players,
      maxPlayers: info?.maxPlayers,
      status: info?.status,
      hostName: info?.hostName,
    });
  }

  private connect(): void {
    const wsBase = import.meta.env.VITE_WS_URL as string | undefined;

    if (wsBase && typeof WebSocket !== 'undefined') {
      try {
        const cleanBase = wsBase.replace(/\/$/, '');
        const wsUrl = `${cleanBase}/rooms/${encodeURIComponent(this.roomCode)}?peer=${encodeURIComponent(this.senderId)}`;
        const ws = new WebSocket(wsUrl);
        this.socket = ws;

        ws.addEventListener('open', () => {
          if (this.closed) return;
          this.mode = 'websocket';
          this.onStatusChange?.('websocket', true);
          // Flush queued envelopes sent while connecting
          const queue = this.pendingQueue.splice(0, this.pendingQueue.length);
          for (const env of queue) {
            ws.send(JSON.stringify(env));
          }
        });

        ws.addEventListener('message', (event) => {
          try {
            const parsed = JSON.parse(String(event.data)) as RoomSyncEnvelope;
            if (parsed && parsed.senderId !== this.senderId && parsed.roomCode === this.roomCode) {
              if (parsed.type === 'room_ping') {
                this.handlePing();
                return;
              }
              this.onMessage(parsed);
            }
          } catch {
            // ignore malformed frames
          }
        });

        ws.addEventListener('error', () => {
          if (!this.closed && this.mode !== 'broadcast') {
            this.setupBroadcastFallback();
          }
        });

        ws.addEventListener('close', () => {
          if (!this.closed && this.mode === 'websocket') {
            this.onStatusChange?.('websocket', false);
          }
        });
        return;
      } catch {
        // fall through to BroadcastChannel
      }
    }

    this.setupBroadcastFallback();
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
      this.onStatusChange?.('broadcast', true);
      const queue = this.pendingQueue.splice(0, this.pendingQueue.length);
      for (const env of queue) {
        ch.postMessage(env);
      }
      return;
    }

    this.mode = 'offline';
    this.onStatusChange?.('offline', false);
  }

  public send(type: RoomSyncEnvelope['type'], payload: unknown): void {
    if (this.closed) return;
    const envelope: RoomSyncEnvelope = {
      roomCode: this.roomCode,
      senderId: this.senderId,
      type,
      payload,
      sentAt: Date.now(),
    };

    if (this.socket) {
      if (this.socket.readyState === WebSocket.OPEN) {
        this.socket.send(JSON.stringify(envelope));
      } else if (this.socket.readyState === WebSocket.CONNECTING) {
        this.pendingQueue.push(envelope);
      }
    }
    if (this.channel) {
      this.channel.postMessage(envelope);
    }
  }

  public close(): void {
    this.closed = true;
    this.pendingQueue = [];
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // ignore
      }
      this.socket = null;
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
