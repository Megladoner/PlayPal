/**
 * Cloudflare Worker + Durable Object WebSocket relay & authoritative room lobby server.
 * Deploy separately when you want cross-device/internet rooms beyond same-browser BroadcastChannel sync:
 *   1. Configure a Durable Object binding named `GAME_ROOMS` in your worker wrangler.jsonc.
 *   2. Deploy with `wrangler deploy`.
 *   3. Set `VITE_WS_URL=wss://<your-worker>.workers.dev` in Cloudflare Pages environment variables.
 */

export interface Env {
  GAME_ROOMS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
}

interface ServerRoomMember {
  peerId: string;
  name: string;
  avatarId: string;
  avatarUrl?: string;
  isHost: boolean;
  joinedAt: number;
}

interface ServerRoomLobby {
  roomCode: string;
  hostId: string;
  maxPlayers: 2 | 3 | 4;
  fillWithBots: boolean;
  status: 'waiting' | 'playing' | 'finished';
  members: ServerRoomMember[];
  updatedAt: number;
}

interface Envelope {
  roomCode: string;
  senderId: string;
  type: string;
  payload: unknown;
  sentAt: number;
}

function clampCount(raw: unknown): 2 | 3 | 4 {
  const num = Number(raw);
  if (num === 2) return 2;
  if (num === 3) return 3;
  return 4;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store',
};

export class GameRoom {
  private sessions = new Map<WebSocket, string>();
  private lobby: ServerRoomLobby | null = null;
  private latestGameState: unknown = null;
  private roomCode = '';

  private broadcast(envelope: Envelope, exclude?: WebSocket): void {
    const raw = JSON.stringify(envelope);
    for (const [peer] of this.sessions) {
      if (peer !== exclude && peer.readyState === WebSocket.READY_STATE_OPEN) {
        peer.send(raw);
      }
    }
  }

  private broadcastLobby(): void {
    if (!this.lobby) return;
    this.broadcast({
      roomCode: this.roomCode,
      senderId: 'server',
      type: 'lobby_state',
      payload: this.lobby,
      sentAt: Date.now(),
    });
  }

  private sendTo(ws: WebSocket, envelope: Envelope): void {
    if (ws.readyState === WebSocket.READY_STATE_OPEN) {
      ws.send(JSON.stringify(envelope));
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/rooms\/([A-Za-z0-9_-]{4,12})(?:\/status)?$/);
    if (match) {
      this.roomCode = match[1].toUpperCase();
    }

    if (url.pathname.endsWith('/status')) {
      const exists = this.sessions.size > 0 && this.lobby !== null && this.lobby.members.length > 0;
      return Response.json(
        {
          exists,
          players: this.lobby?.members.length ?? 0,
          maxPlayers: this.lobby?.maxPlayers ?? 4,
          status: this.lobby?.status ?? 'waiting',
          hostName: this.lobby?.members.find((m) => m.isHost)?.name ?? null,
        },
        { headers: CORS_HEADERS },
      );
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const peerId = url.searchParams.get('peer') || `peer-${Date.now().toString(36)}`;
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    this.sessions.set(server, peerId);

    // Send current authoritative lobby & game state to newly connected socket
    if (this.lobby) {
      this.sendTo(server, {
        roomCode: this.roomCode,
        senderId: 'server',
        type: 'lobby_state',
        payload: this.lobby,
        sentAt: Date.now(),
      });
    }
    if (this.lobby?.status === 'playing' && this.latestGameState) {
      this.sendTo(server, {
        roomCode: this.roomCode,
        senderId: 'server',
        type: 'game_state',
        payload: this.latestGameState,
        sentAt: Date.now(),
      });
    }

    server.addEventListener('message', (event) => {
      const raw = typeof event.data === 'string' ? event.data : '';
      if (!raw) return;

      let envelope: Envelope;
      try {
        envelope = JSON.parse(raw) as Envelope;
      } catch {
        return;
      }
      if (!envelope || typeof envelope.type !== 'string') return;

      const senderId = envelope.senderId || peerId;

      if (envelope.type === 'room_ping') {
        this.sendTo(server, {
          roomCode: this.roomCode,
          senderId: 'server',
          type: 'room_pong',
          payload: {
            active: Boolean(this.lobby && this.lobby.members.length > 0),
            maxPlayers: this.lobby?.maxPlayers ?? 4,
            players: this.lobby?.members.length ?? 0,
            status: this.lobby?.status ?? 'waiting',
          },
          sentAt: Date.now(),
        });
        return;
      }

      if (envelope.type === 'join') {
        const p = (envelope.payload ?? {}) as {
          member?: Partial<ServerRoomMember>;
          maxPlayers?: unknown;
          createIfMissing?: boolean;
          fillWithBots?: boolean;
        };
        const incoming = p.member;
        if (!incoming || !incoming.name) return;

        const now = Date.now();
        if (!this.lobby || this.lobby.members.length === 0) {
          this.lobby = {
            roomCode: this.roomCode,
            hostId: senderId,
            maxPlayers: clampCount(p.maxPlayers),
            fillWithBots: Boolean(p.fillWithBots),
            status: 'waiting',
            members: [
              {
                peerId: senderId,
                name: String(incoming.name).slice(0, 18),
                avatarId: String(incoming.avatarId ?? 'explorer'),
                avatarUrl: typeof incoming.avatarUrl === 'string' ? incoming.avatarUrl : undefined,
                isHost: true,
                joinedAt: now,
              },
            ],
            updatedAt: now,
          };
          this.latestGameState = null;
          this.broadcastLobby();
          return;
        }

        const existing = this.lobby.members.find((m) => m.peerId === senderId);
        if (existing) {
          existing.name = String(incoming.name).slice(0, 18);
          existing.avatarId = String(incoming.avatarId ?? existing.avatarId);
          existing.avatarUrl =
            typeof incoming.avatarUrl === 'string' ? incoming.avatarUrl : existing.avatarUrl;
          this.lobby.updatedAt = now;
          this.broadcastLobby();
          return;
        }

        if (this.lobby.status === 'playing') {
          this.sendTo(server, {
            roomCode: this.roomCode,
            senderId: 'server',
            type: 'lobby_error',
            payload: { code: 'match_started', message: 'This match has already started.' },
            sentAt: now,
          });
          return;
        }

        if (this.lobby.members.length >= this.lobby.maxPlayers) {
          this.sendTo(server, {
            roomCode: this.roomCode,
            senderId: 'server',
            type: 'lobby_error',
            payload: { code: 'room_full', message: 'This room is already full.' },
            sentAt: now,
          });
          return;
        }

        this.lobby.members.push({
          peerId: senderId,
          name: String(incoming.name).slice(0, 18),
          avatarId: String(incoming.avatarId ?? 'explorer'),
          avatarUrl: typeof incoming.avatarUrl === 'string' ? incoming.avatarUrl : undefined,
          isHost: false,
          joinedAt: now,
        });
        this.lobby.updatedAt = now;
        this.broadcastLobby();
        return;
      }

      if (envelope.type === 'lobby_settings') {
        if (!this.lobby || senderId !== this.lobby.hostId || this.lobby.status !== 'waiting') return;
        const p = (envelope.payload ?? {}) as { maxPlayers?: unknown; fillWithBots?: unknown };
        if (p.maxPlayers !== undefined) {
          this.lobby.maxPlayers = Math.max(
            clampCount(p.maxPlayers),
            this.lobby.members.length,
          ) as 2 | 3 | 4;
        }
        if (typeof p.fillWithBots === 'boolean') {
          this.lobby.fillWithBots = p.fillWithBots;
        }
        this.lobby.updatedAt = Date.now();
        this.broadcastLobby();
        return;
      }

      if (envelope.type === 'start_game') {
        if (!this.lobby || senderId !== this.lobby.hostId) return;
        this.lobby.status = 'playing';
        this.lobby.updatedAt = Date.now();
        this.latestGameState = envelope.payload;
        this.broadcastLobby();
        this.broadcast(envelope);
        return;
      }

      if (envelope.type === 'game_state') {
        this.latestGameState = envelope.payload;
        const gs = envelope.payload as { turnPhase?: string } | null;
        if (this.lobby && gs?.turnPhase === 'finished') {
          this.lobby.status = 'finished';
          this.lobby.updatedAt = Date.now();
        }
        this.broadcast(envelope, server);
        return;
      }

      if (envelope.type === 'leave') {
        this.handlePeerDisconnect(server, senderId);
        return;
      }

      // Relay chat, dice_roll, presence, request_sync, etc.
      this.broadcast(envelope, server);
    });

    const cleanup = () => {
      this.handlePeerDisconnect(server, this.sessions.get(server) ?? peerId);
    };

    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    return new Response(null, { status: 101, webSocket: client });
  }

  private handlePeerDisconnect(ws: WebSocket, peerId: string): void {
    if (!this.sessions.has(ws)) return;
    this.sessions.delete(ws);

    if (!this.lobby) return;
    const remaining = this.lobby.members.filter((m) => m.peerId !== peerId);
    if (remaining.length === 0) {
      this.lobby = null;
      this.latestGameState = null;
      return;
    }

    const stillHasHost = remaining.some((m) => m.peerId === this.lobby!.hostId);
    const nextHostId = stillHasHost ? this.lobby.hostId : remaining[0].peerId;
    this.lobby.hostId = nextHostId;
    this.lobby.members = remaining.map((m) => ({ ...m, isHost: m.peerId === nextHostId }));
    this.lobby.updatedAt = Date.now();
    this.broadcastLobby();
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/rooms\/([A-Za-z0-9_-]{4,12})(?:\/status)?$/);
    if (match) {
      const roomCode = match[1].toUpperCase();
      const id = env.GAME_ROOMS.idFromName(roomCode);
      return env.GAME_ROOMS.get(id).fetch(request);
    }

    if (url.pathname === '/health') {
      return Response.json({ ok: true, service: 'playpal-rooms' }, { headers: CORS_HEADERS });
    }

    return new Response('Not Found', { status: 404, headers: CORS_HEADERS });
  },
};
