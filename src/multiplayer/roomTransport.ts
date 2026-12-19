import type { RoomSyncEnvelope } from '../game/types';

/**
 * Clean real-time room transport supporting:
 * 1. Global WebSocket multiplayer via Cloudflare Durable Objects when VITE_WS_URL is configured.
 * 2. Instant zero-config BroadcastChannel sync across browser tabs when running purely statically.
 */

export type TransportMode = 'websocket' | 'broadcast' | 'offline';

export interface RoomTransportOptions {
  roomCode: string;
  senderId: string;
  onMessage: (envelope: RoomSyncEnvelope) => void;
  onStatusChange?: (mode: TransportMode, connected: boolean) => void;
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

export function buildInviteUrl(roomCode: string): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.pathname = '/ludo';
  url.searchParams.delete('autostart');
  url.searchParams.set('room', roomCode);
  return url.toString();
}

export class RoomTransport {
  private readonly roomCode: string;
  private readonly senderId: string;
  private readonly onMessage: (envelope: RoomSyncEnvelope) => void;
  private readonly onStatusChange?: (mode: TransportMode, connected: boolean) => void;
  private channel: BroadcastChannel | null = null;
  private socket: WebSocket | null = null;
  private mode: TransportMode = 'offline';
  private closed = false;

  constructor(options: RoomTransportOptions) {
    this.roomCode = sanitizeRoomCode(options.roomCode);
    this.senderId = options.senderId;
    this.onMessage = options.onMessage;
    this.onStatusChange = options.onStatusChange;

    this.connect();
  }

  public getMode(): TransportMode {
    return this.mode;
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
        });

        ws.addEventListener('message', (event) => {
          try {
            const parsed = JSON.parse(String(event.data)) as RoomSyncEnvelope;
            if (parsed && parsed.senderId !== this.senderId && parsed.roomCode === this.roomCode) {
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
          this.onMessage(parsed);
        }
      };
      this.channel = ch;
      this.mode = 'broadcast';
      this.onStatusChange?.('broadcast', true);
      return;
    }

    this.mode = 'offline';
    this.onStatusChange?.('offline', false);
  }

  public send(type: RoomSyncEnvelope['type'], payload: unknown): void {
    const envelope: RoomSyncEnvelope = {
      roomCode: this.roomCode,
      senderId: this.senderId,
      type,
      payload,
      sentAt: Date.now(),
    };

    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(envelope));
    }
    if (this.channel) {
      this.channel.postMessage(envelope);
    }
  }

  public close(): void {
    this.closed = true;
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
