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

// Minimal local Durable Object interfaces so `tsc --noEmit` passes without @cloudflare/workers-types
interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  deleteAll(): Promise<void>;
  setAlarm(scheduledTime: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
}

interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

interface ServerRoomMember {
  peerId: string;
  name: string;
  avatarId: string;
  avatarUrl?: string;
  isHost: boolean;
  joinedAt: number;
  connected: boolean;
  disconnectedAt?: number;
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

interface ServerGamePlayer {
  id: string;
  color: string;
  name: string;
  isBot: boolean;
  regionLabel?: string;
  regionCode?: string;
  connected?: boolean;
  ownerPeerId?: string;
  isHost?: boolean;
  [key: string]: unknown;
}

interface ServerGameState {
  players?: ServerGamePlayer[];
  turnPhase?: string;
  [key: string]: unknown;
}

interface Envelope {
  roomCode: string;
  senderId: string;
  type: string;
  payload: unknown;
  sentAt: number;
}

const LOBBY_GRACE_MS = 60_000;
const PLAYING_GRACE_MS = 90_000;
const WS_OPEN_STATE = 1;

const STORAGE_KEYS = {
  roomCode: 'roomCode',
  lobby: 'lobby',
  latestGameState: 'latestGameState',
  disconnectDeadlines: 'disconnectDeadlines',
} as const;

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
  private readonly ctx: DurableObjectStateLike;
  private readonly env: Env;
  private sessions = new Map<WebSocket, string>();
  private socketsByPeer = new Map<string, WebSocket>();
  private lobby: ServerRoomLobby | null = null;
  private latestGameState: unknown = null;
  private disconnectDeadlines: Record<string, number> = {};
  private roomCode = '';

  constructor(ctx: DurableObjectStateLike, env: Env) {
    this.ctx = ctx;
    this.env = env;

    this.ctx.blockConcurrencyWhile(async () => {
      const [storedCode, storedLobby, storedGameState, storedDeadlines] = await Promise.all([
        this.ctx.storage.get<string>(STORAGE_KEYS.roomCode),
        this.ctx.storage.get<ServerRoomLobby>(STORAGE_KEYS.lobby),
        this.ctx.storage.get<unknown>(STORAGE_KEYS.latestGameState),
        this.ctx.storage.get<Record<string, number>>(STORAGE_KEYS.disconnectDeadlines),
      ]);

      if (typeof storedCode === 'string') {
        this.roomCode = storedCode;
      }
      if (storedLobby && Array.isArray(storedLobby.members)) {
        this.lobby = storedLobby;
      }
      if (storedGameState !== undefined) {
        this.latestGameState = storedGameState;
      }
      if (storedDeadlines && typeof storedDeadlines === 'object') {
        this.disconnectDeadlines = { ...storedDeadlines };
      }

      // After eviction/restart, no in-memory sockets exist yet; ensure active members have valid grace state
      if (this.lobby && this.lobby.members.length > 0 && this.sessions.size === 0) {
        const now = Date.now();
        let mutated = false;
        const graceMs = this.getGraceMs();
        for (const member of this.lobby.members) {
          if (member.connected !== false) {
            member.connected = false;
            member.disconnectedAt = member.disconnectedAt ?? now;
            mutated = true;
          }
          if (!this.disconnectDeadlines[member.peerId]) {
            this.disconnectDeadlines[member.peerId] = (member.disconnectedAt ?? now) + graceMs;
            mutated = true;
          }
        }
        if (mutated) {
          await this.persistAndScheduleAlarm();
        }
      }
    });
  }

  private getGraceMs(): number {
    return this.lobby?.status === 'playing' ? PLAYING_GRACE_MS : LOBBY_GRACE_MS;
  }

  private pickNextHostId(members: ServerRoomMember[]): string {
    const connected = members.find((m) => m.connected !== false);
    return (connected ?? members[0]).peerId;
  }

  private syncGameStateConnections(): void {
    if (!this.lobby || !this.latestGameState || typeof this.latestGameState !== 'object') return;
    const gs = this.latestGameState as ServerGameState;
    if (!Array.isArray(gs.players)) return;

    const memberById = new Map(this.lobby.members.map((m) => [m.peerId, m]));
    for (const player of gs.players) {
      if (player.isBot || !player.ownerPeerId) continue;
      const member = memberById.get(player.ownerPeerId);
      if (!member) continue;
      const isHost = member.peerId === this.lobby.hostId;
      player.connected = member.connected !== false;
      player.isHost = isHost;
      player.regionLabel = isHost ? 'Host' : 'Joined';
    }
  }

  private convertDepartedSeatsToBots(departedPeerIds: string[]): boolean {
    if (departedPeerIds.length === 0) return false;
    if (!this.latestGameState || typeof this.latestGameState !== 'object') return false;
    const gs = this.latestGameState as ServerGameState;
    if (!Array.isArray(gs.players)) return false;

    const departed = new Set(departedPeerIds);
    let changed = false;
    for (const player of gs.players) {
      if (!player.isBot && player.ownerPeerId && departed.has(player.ownerPeerId)) {
        player.isBot = true;
        player.isHost = false;
        player.connected = true;
        player.regionLabel = 'AI Bot';
        player.regionCode = 'AI';
        delete player.ownerPeerId;
        changed = true;
      }
    }
    return changed;
  }

  private async persistAndScheduleAlarm(): Promise<void> {
    if (!this.lobby || this.lobby.members.length === 0) {
      this.lobby = null;
      this.latestGameState = null;
      this.disconnectDeadlines = {};
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
      return;
    }

    await Promise.all([
      this.ctx.storage.put(STORAGE_KEYS.roomCode, this.roomCode),
      this.ctx.storage.put(STORAGE_KEYS.lobby, this.lobby),
      this.ctx.storage.put(STORAGE_KEYS.latestGameState, this.latestGameState),
      this.ctx.storage.put(STORAGE_KEYS.disconnectDeadlines, this.disconnectDeadlines),
    ]);

    const deadlines = Object.values(this.disconnectDeadlines).filter(
      (ts) => typeof ts === 'number' && Number.isFinite(ts),
    );
    if (deadlines.length > 0) {
      const earliest = Math.min(...deadlines);
      await this.ctx.storage.setAlarm(Math.max(earliest, Date.now() + 250));
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private broadcast(envelope: Envelope, exclude?: WebSocket): void {
    const raw = JSON.stringify(envelope);
    for (const [peer] of this.sessions) {
      if (peer !== exclude && peer.readyState === WS_OPEN_STATE) {
        try {
          peer.send(raw);
        } catch {
          // ignore send errors on closing sockets
        }
      }
    }
  }

  private broadcastLobby(exclude?: WebSocket): void {
    if (!this.lobby) return;
    this.broadcast(
      {
        roomCode: this.roomCode,
        senderId: 'server',
        type: 'lobby_state',
        payload: this.lobby,
        sentAt: Date.now(),
      },
      exclude,
    );
  }

  private broadcastGameState(exclude?: WebSocket): void {
    if (!this.latestGameState) return;
    this.broadcast(
      {
        roomCode: this.roomCode,
        senderId: 'server',
        type: 'game_state',
        payload: this.latestGameState,
        sentAt: Date.now(),
      },
      exclude,
    );
  }

  private sendTo(ws: WebSocket, envelope: Envelope): void {
    if (ws.readyState === WS_OPEN_STATE) {
      try {
        ws.send(JSON.stringify(envelope));
      } catch {
        // ignore send errors
      }
    }
  }

  private attachSocketForPeer(ws: WebSocket, peerId: string): void {
    const existingSocket = this.socketsByPeer.get(peerId);
    if (existingSocket && existingSocket !== ws) {
      // Remove old socket from sessions BEFORE closing so its close handler never disconnects the new socket
      this.sessions.delete(existingSocket);
      try {
        existingSocket.close(4000, 'Replaced by new connection');
      } catch {
        // ignore
      }
    }
    this.sessions.set(ws, peerId);
    this.socketsByPeer.set(peerId, ws);
  }

  private async expireDisconnected(now: number): Promise<void> {
    if (!this.lobby || this.lobby.members.length === 0) {
      await this.persistAndScheduleAlarm();
      return;
    }

    const graceMs = this.getGraceMs();
    const expiredPeerIds: string[] = [];
    const remaining: ServerRoomMember[] = [];

    for (const member of this.lobby.members) {
      const deadline =
        this.disconnectDeadlines[member.peerId] ??
        (typeof member.disconnectedAt === 'number' ? member.disconnectedAt + graceMs : undefined);

      if (member.connected === false && typeof deadline === 'number' && deadline <= now) {
        expiredPeerIds.push(member.peerId);
        delete this.disconnectDeadlines[member.peerId];
      } else {
        remaining.push(member);
      }
    }

    if (expiredPeerIds.length === 0) {
      await this.persistAndScheduleAlarm();
      return;
    }

    if (remaining.length === 0) {
      this.lobby = null;
      this.latestGameState = null;
      this.disconnectDeadlines = {};
      await this.persistAndScheduleAlarm();
      return;
    }

    const stillHasHost = remaining.some((m) => m.peerId === this.lobby!.hostId);
    const nextHostId = stillHasHost ? this.lobby.hostId : this.pickNextHostId(remaining);
    this.lobby.hostId = nextHostId;
    this.lobby.members = remaining.map((m) => ({ ...m, isHost: m.peerId === nextHostId }));
    this.lobby.updatedAt = now;

    const convertedBots =
      this.lobby.status === 'playing' ? this.convertDepartedSeatsToBots(expiredPeerIds) : false;
    this.syncGameStateConnections();

    await this.persistAndScheduleAlarm();
    this.broadcastLobby();
    if (convertedBots) {
      this.broadcastGameState();
    }
  }

  async alarm(): Promise<void> {
    void this.env;
    await this.expireDisconnected(Date.now());
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/rooms\/([A-Za-z0-9_-]{4,12})(?:\/status)?$/);
    if (match) {
      this.roomCode = match[1].toUpperCase();
    }

    if (url.pathname.endsWith('/status')) {
      // Opportunistically expire past-grace members before answering status checks
      if (this.lobby && this.lobby.members.length > 0) {
        await this.expireDisconnected(Date.now());
      }
      const peerParam = url.searchParams.get('peer') || '';
      const exists = this.lobby !== null && this.lobby.members.length > 0;
      const isMember = Boolean(
        peerParam && this.lobby && this.lobby.members.some((m) => m.peerId === peerParam),
      );
      return Response.json(
        {
          exists,
          isMember,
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

    this.attachSocketForPeer(server, peerId);

    // If this peer is already a room member (refresh / brief background / network blip), reattach immediately
    const returningMember = this.lobby?.members.find((m) => m.peerId === peerId);
    let rejoinedOnConnect = false;
    if (returningMember && this.lobby) {
      returningMember.connected = true;
      delete returningMember.disconnectedAt;
      delete this.disconnectDeadlines[peerId];
      this.lobby.updatedAt = Date.now();
      this.syncGameStateConnections();
      await this.persistAndScheduleAlarm();
      rejoinedOnConnect = true;
    }

    // Send current authoritative lobby & game state directly to this socket
    if (this.lobby) {
      this.sendTo(server, {
        roomCode: this.roomCode,
        senderId: 'server',
        type: 'lobby_state',
        payload: this.lobby,
        sentAt: Date.now(),
      });
    }
    if (
      (this.lobby?.status === 'playing' || this.lobby?.status === 'finished') &&
      this.latestGameState
    ) {
      this.sendTo(server, {
        roomCode: this.roomCode,
        senderId: 'server',
        type: 'game_state',
        payload: this.latestGameState,
        sentAt: Date.now(),
      });
    }
    if (rejoinedOnConnect) {
      this.broadcastLobby(server);
    }

    server.addEventListener('message', (event) => {
      void this.handleSocketMessage(server, peerId, event.data);
    });

    const cleanup = () => {
      void this.handleSocketClose(server);
    };

    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    return new Response(null, { status: 101, webSocket: client });
  }

  private async handleSocketMessage(
    server: WebSocket,
    initialPeerId: string,
    rawData: unknown,
  ): Promise<void> {
    const raw = typeof rawData === 'string' ? rawData : '';
    if (!raw) return;

    let envelope: Envelope;
    try {
      envelope = JSON.parse(raw) as Envelope;
    } catch {
      return;
    }
    if (!envelope || typeof envelope.type !== 'string') return;

    const senderId = envelope.senderId || this.sessions.get(server) || initialPeerId;

    if (envelope.type === 'ping') {
      this.sendTo(server, {
        roomCode: this.roomCode,
        senderId: 'server',
        type: 'pong',
        payload: null,
        sentAt: Date.now(),
      });
      return;
    }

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
          hostName: this.lobby?.members.find((m) => m.isHost)?.name ?? null,
        },
        sentAt: Date.now(),
      });
      return;
    }

    if (envelope.type === 'join') {
      const p = (envelope.payload ?? {}) as {
        member?: Partial<ServerRoomMember>;
        maxPlayers?: unknown;
        fillWithBots?: boolean;
      };
      const incoming = p.member;
      if (!incoming || !incoming.name) return;

      const now = Date.now();
      this.attachSocketForPeer(server, senderId);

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
              connected: true,
            },
          ],
          updatedAt: now,
        };
        this.latestGameState = null;
        this.disconnectDeadlines = {};
        await this.persistAndScheduleAlarm();
        this.broadcastLobby();
        return;
      }

      const existing = this.lobby.members.find((m) => m.peerId === senderId);
      if (existing) {
        // Returning member is allowed to rejoin at ANY status, including 'playing'
        existing.name = String(incoming.name).slice(0, 18);
        existing.avatarId = String(incoming.avatarId ?? existing.avatarId);
        existing.avatarUrl =
          typeof incoming.avatarUrl === 'string' ? incoming.avatarUrl : existing.avatarUrl;
        existing.connected = true;
        delete existing.disconnectedAt;
        delete this.disconnectDeadlines[senderId];
        this.lobby.updatedAt = now;
        this.syncGameStateConnections();
        await this.persistAndScheduleAlarm();
        this.broadcastLobby();
        if (
          (this.lobby.status === 'playing' || this.lobby.status === 'finished') &&
          this.latestGameState
        ) {
          this.sendTo(server, {
            roomCode: this.roomCode,
            senderId: 'server',
            type: 'game_state',
            payload: this.latestGameState,
            sentAt: now,
          });
        }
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
        connected: true,
      });
      this.lobby.updatedAt = now;
      await this.persistAndScheduleAlarm();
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
      await this.persistAndScheduleAlarm();
      this.broadcastLobby();
      return;
    }

    if (envelope.type === 'start_game') {
      if (!this.lobby || senderId !== this.lobby.hostId) return;
      this.lobby.status = 'playing';
      this.lobby.updatedAt = Date.now();
      this.latestGameState = envelope.payload;
      this.syncGameStateConnections();
      await this.persistAndScheduleAlarm();
      this.broadcastLobby();
      this.broadcast(envelope);
      return;
    }

    if (envelope.type === 'game_state') {
      this.latestGameState = envelope.payload;
      const gs = envelope.payload as ServerGameState | null;
      if (this.lobby && gs?.turnPhase === 'finished') {
        this.lobby.status = 'finished';
        this.lobby.updatedAt = Date.now();
      }
      this.syncGameStateConnections();
      await this.persistAndScheduleAlarm();
      this.broadcast(envelope, server);
      return;
    }

    if (envelope.type === 'leave') {
      await this.handleExplicitLeave(senderId);
      return;
    }

    if (envelope.type === 'request_sync') {
      if (this.lobby) {
        this.sendTo(server, {
          roomCode: this.roomCode,
          senderId: 'server',
          type: 'lobby_state',
          payload: this.lobby,
          sentAt: Date.now(),
        });
      }
      if (
        (this.lobby?.status === 'playing' || this.lobby?.status === 'finished') &&
        this.latestGameState
      ) {
        this.sendTo(server, {
          roomCode: this.roomCode,
          senderId: 'server',
          type: 'game_state',
          payload: this.latestGameState,
          sentAt: Date.now(),
        });
        return;
      }
      this.broadcast(envelope, server);
      return;
    }

    // Relay chat, dice_roll, dice_land, token_move, presence, etc.
    this.broadcast(envelope, server);
  }

  private async handleSocketClose(ws: WebSocket): Promise<void> {
    if (!this.sessions.has(ws)) return;
    const peerId = this.sessions.get(ws)!;
    this.sessions.delete(ws);

    // Ignore close events for older sockets that were already replaced on reconnect
    if (this.socketsByPeer.get(peerId) !== ws) {
      return;
    }
    this.socketsByPeer.delete(peerId);

    if (!this.lobby) return;
    const member = this.lobby.members.find((m) => m.peerId === peerId);
    if (!member) return;

    const now = Date.now();
    // Do NOT remove member, reassign host, or wipe room — hold seat for the grace period
    member.connected = false;
    member.disconnectedAt = now;
    this.disconnectDeadlines[peerId] = now + this.getGraceMs();
    this.lobby.updatedAt = now;
    this.syncGameStateConnections();

    await this.persistAndScheduleAlarm();
    this.broadcastLobby();
  }

  private async handleExplicitLeave(peerId: string): Promise<void> {
    if (!this.lobby) return;
    const remaining = this.lobby.members.filter((m) => m.peerId !== peerId);
    delete this.disconnectDeadlines[peerId];

    if (remaining.length === this.lobby.members.length) {
      return;
    }

    if (remaining.length === 0) {
      this.lobby = null;
      this.latestGameState = null;
      this.disconnectDeadlines = {};
      await this.persistAndScheduleAlarm();
      return;
    }

    const stillHasHost = remaining.some((m) => m.peerId === this.lobby!.hostId);
    const nextHostId = stillHasHost ? this.lobby.hostId : this.pickNextHostId(remaining);
    this.lobby.hostId = nextHostId;
    this.lobby.members = remaining.map((m) => ({ ...m, isHost: m.peerId === nextHostId }));
    this.lobby.updatedAt = Date.now();

    const convertedBots =
      this.lobby.status === 'playing' ? this.convertDepartedSeatsToBots([peerId]) : false;
    this.syncGameStateConnections();

    await this.persistAndScheduleAlarm();
    this.broadcastLobby();
    if (convertedBots) {
      this.broadcastGameState();
    }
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
