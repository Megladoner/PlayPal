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

interface CfWebSocket extends WebSocket {
  accept(): void;
}

declare const WebSocketPair: {
  new (): { 0: CfWebSocket; 1: CfWebSocket };
};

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
  rematchReadyIds?: string[];
  aiTakeoverPeerIds?: string[];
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
  aiTakeover?: boolean;
  [key: string]: unknown;
}

interface ServerGameState {
  players?: ServerGamePlayer[];
  activePlayerIndex?: number;
  turnNumber?: number;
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
const POST_MOVE_CONFIRM_WINDOW_MS = 5_000;
const WS_OPEN_STATE = 1;
const MAX_AVATAR_URL_LENGTH = 48_000;
const MAX_CHAT_LENGTH = 200;
const VALID_PLAYER_COLORS = new Set(['blue', 'red', 'green', 'yellow']);

const STORAGE_KEYS = {
  roomCode: 'roomCode',
  lobby: 'lobby',
  latestGameState: 'latestGameState',
  disconnectDeadlines: 'disconnectDeadlines',
  seatTokens: 'seatTokens',
} as const;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Cache-Control': 'no-store',
};

function clampCount(raw: unknown): 2 | 3 | 4 {
  const num = Number(raw);
  if (num === 2) return 2;
  if (num === 3) return 3;
  return 4;
}

function generateSeatToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function tokensEqual(expected: string | undefined, provided: string | undefined): boolean {
  if (!expected || !provided) return false;
  if (expected.length !== provided.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}

function extractBearerToken(request: Request): string {
  const header = request.headers.get('Authorization') ?? '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function isValidPeerId(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64 || trimmed !== raw) return false;
  if (trimmed === 'server') return false;
  return !/[\s\u0000-\u001f\u007f]/.test(trimmed);
}

function sanitizeDisplayName(raw: unknown, fallback = 'Player'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 18);
  return cleaned || fallback;
}

function sanitizeAvatarId(raw: unknown, fallback = 'explorer'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return cleaned || fallback;
}

function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  if (!raw.startsWith('data:image/jpeg;base64,')) return undefined;
  if (raw.length > MAX_AVATAR_URL_LENGTH) return undefined;
  return raw;
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_CHAT_LENGTH);
}

function isValidGameStateObject(value: unknown): value is ServerGameState {
  if (!value || typeof value !== 'object') return false;
  const gs = value as ServerGameState;
  if (!Array.isArray(gs.players) || gs.players.length < 2 || gs.players.length > 4) {
    return false;
  }
  return gs.players.every((p) => Boolean(p && typeof p === 'object' && typeof p.id === 'string' && typeof p.color === 'string'));
}

function getTurnKey(gs: ServerGameState | null): string | null {
  if (!gs || typeof gs !== 'object') return null;
  if (typeof gs.turnNumber !== 'number' || typeof gs.activePlayerIndex !== 'number') return null;
  return `${gs.turnNumber}:${gs.activePlayerIndex}`;
}

function getStateProgressSeq(gs: ServerGameState | null): number {
  if (!gs || typeof gs !== 'object') return 0;
  let total = gs.turnPhase === 'finished' ? 1 : 0;
  const stats = gs.stats;
  if (stats && typeof stats === 'object') {
    for (const entry of Object.values(stats as Record<string, Record<string, unknown>>)) {
      if (!entry || typeof entry !== 'object') continue;
      if (typeof entry.totalRolls === 'number' && Number.isFinite(entry.totalRolls)) {
        total += entry.totalRolls;
      }
      if (typeof entry.movesMade === 'number' && Number.isFinite(entry.movesMade)) {
        total += entry.movesMade;
      }
    }
  }
  return total;
}

function isStateRegression(prev: unknown, next: ServerGameState): boolean {
  if (!prev || typeof prev !== 'object') return false;
  const prevGs = prev as ServerGameState;
  const prevSeq = getStateProgressSeq(prevGs);
  const nextSeq = getStateProgressSeq(next);
  if (prevSeq > 0 || nextSeq > 0) {
    return nextSeq < prevSeq;
  }
  if (typeof prevGs.turnNumber === 'number' && typeof next.turnNumber === 'number') {
    if (next.turnNumber < prevGs.turnNumber) return true;
    if (
      next.turnNumber === prevGs.turnNumber &&
      prevGs.turnPhase === 'await_move' &&
      next.turnPhase === 'await_roll'
    ) {
      return true;
    }
  }
  return false;
}

function hasMatchingSeatOwnership(prev: unknown, next: ServerGameState): boolean {
  if (!prev || typeof prev !== 'object') return true;
  const prevGs = prev as ServerGameState;
  if (!Array.isArray(prevGs.players)) return true;
  if (!Array.isArray(next.players) || next.players.length !== prevGs.players.length) {
    return false;
  }
  for (let i = 0; i < prevGs.players.length; i += 1) {
    const prevPlayer = prevGs.players[i];
    const nextPlayer = next.players[i];
    if (!nextPlayer || typeof nextPlayer !== 'object') return false;
    if (nextPlayer.id !== prevPlayer.id || nextPlayer.color !== prevPlayer.color) return false;
    if (Boolean(nextPlayer.isBot) !== Boolean(prevPlayer.isBot)) return false;
    const prevOwner = typeof prevPlayer.ownerPeerId === 'string' ? prevPlayer.ownerPeerId : undefined;
    const nextOwner = typeof nextPlayer.ownerPeerId === 'string' ? nextPlayer.ownerPeerId : undefined;
    if (prevOwner !== nextOwner) return false;
  }
  return true;
}

export class GameRoom {
  private readonly ctx: DurableObjectStateLike;
  private readonly env: Env;
  private sessions = new Map<WebSocket, string>();
  private socketsByPeer = new Map<string, WebSocket>();
  private verifiedQueryPeerBySocket = new Map<WebSocket, string>();
  private lobby: ServerRoomLobby | null = null;
  private latestGameState: unknown = null;
  private disconnectDeadlines: Record<string, number> = {};
  private seatTokens: Record<string, string> = {};
  private roomCode = '';
  private lastActionActorPeerId: string | null = null;
  private lastActionAt = 0;
  private lastActionTurnKey: string | null = null;

  constructor(ctx: DurableObjectStateLike, env: Env) {
    this.ctx = ctx;
    this.env = env;

    this.ctx.blockConcurrencyWhile(async () => {
      const [storedCode, storedLobby, storedGameState, storedDeadlines, storedTokens] =
        await Promise.all([
          this.ctx.storage.get<string>(STORAGE_KEYS.roomCode),
          this.ctx.storage.get<ServerRoomLobby>(STORAGE_KEYS.lobby),
          this.ctx.storage.get<unknown>(STORAGE_KEYS.latestGameState),
          this.ctx.storage.get<Record<string, number>>(STORAGE_KEYS.disconnectDeadlines),
          this.ctx.storage.get<Record<string, string>>(STORAGE_KEYS.seatTokens),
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
      if (storedTokens && typeof storedTokens === 'object') {
        this.seatTokens = { ...storedTokens };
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

  private isTurnActorAllowed(peerId: string): boolean {
    if (!this.lobby || !isValidGameStateObject(this.latestGameState)) return false;
    const gs = this.latestGameState;
    const activeIndex =
      typeof gs.activePlayerIndex === 'number' &&
      gs.activePlayerIndex >= 0 &&
      gs.activePlayerIndex < gs.players!.length
        ? gs.activePlayerIndex
        : -1;
    if (activeIndex < 0) return false;

    const activePlayer = gs.players![activeIndex];
    if (!activePlayer) return false;
    const takeoverSet = new Set(this.lobby.aiTakeoverPeerIds ?? []);
    const hasAiTakeover = Boolean(
      activePlayer.aiTakeover ||
        (typeof activePlayer.ownerPeerId === 'string' && takeoverSet.has(activePlayer.ownerPeerId)),
    );
    if (activePlayer.isBot || hasAiTakeover) {
      return peerId === this.lobby.hostId;
    }
    if (activePlayer.ownerPeerId === peerId) {
      return true;
    }
    // Host is permitted to take a turn on behalf of a disconnected away human seat
    if (peerId === this.lobby.hostId) {
      const ownerMember = activePlayer.ownerPeerId
        ? this.lobby.members.find((m) => m.peerId === activePlayer.ownerPeerId)
        : undefined;
      if (activePlayer.connected === false || ownerMember?.connected === false) {
        return true;
      }
    }
    return false;
  }

  private isRecentActionConfirmation(peerId: string, nextState: ServerGameState): boolean {
    if (!this.lastActionActorPeerId || this.lastActionActorPeerId !== peerId) return false;
    if (Date.now() - this.lastActionAt > POST_MOVE_CONFIRM_WINDOW_MS) return false;
    const nextTurnKey = getTurnKey(nextState);
    return Boolean(nextTurnKey && this.lastActionTurnKey && nextTurnKey === this.lastActionTurnKey);
  }

  private recordTurnAction(peerId: string, nextState: ServerGameState): void {
    this.lastActionActorPeerId = peerId;
    this.lastActionAt = Date.now();
    this.lastActionTurnKey = getTurnKey(nextState);
  }

  private sendError(ws: WebSocket, code: string, message: string): void {
    this.sendTo(ws, {
      roomCode: this.roomCode,
      senderId: 'server',
      type: 'error',
      payload: { code, message },
      sentAt: Date.now(),
    });
  }

  private sendLobbyError(ws: WebSocket, code: string, message: string): void {
    this.sendTo(ws, {
      roomCode: this.roomCode,
      senderId: 'server',
      type: 'lobby_error',
      payload: { code, message },
      sentAt: Date.now(),
    });
  }

  private syncGameStateConnections(): void {
    if (!this.lobby || !this.latestGameState || typeof this.latestGameState !== 'object') return;
    const gs = this.latestGameState as ServerGameState;
    if (!Array.isArray(gs.players)) return;

    const memberById = new Map(this.lobby.members.map((m) => [m.peerId, m]));
    const takeoverSet = new Set(this.lobby.aiTakeoverPeerIds ?? []);
    for (const player of gs.players) {
      if (player.isBot || !player.ownerPeerId) continue;
      const member = memberById.get(player.ownerPeerId);
      if (!member) continue;
      const isHost = member.peerId === this.lobby.hostId;
      player.connected = member.connected !== false;
      player.isHost = isHost;
      player.aiTakeover = takeoverSet.has(player.ownerPeerId);
      player.regionLabel = isHost ? 'Host' : 'Joined';
    }
  }

  private getConnectedMemberIds(): string[] {
    if (!this.lobby) return [];
    return this.lobby.members.filter((m) => m.connected !== false).map((m) => m.peerId);
  }

  private pruneRematchVotes(): void {
    if (!this.lobby) return;
    const connectedSet = new Set(this.getConnectedMemberIds());
    this.lobby.rematchReadyIds = Array.from(
      new Set((this.lobby.rematchReadyIds ?? []).filter((id) => connectedSet.has(id))),
    );
  }

  private hasAllRematchVotes(): boolean {
    if (!this.lobby) return false;
    const connectedIds = this.getConnectedMemberIds();
    if (connectedIds.length <= 1) return true;
    const readySet = new Set(this.lobby.rematchReadyIds ?? []);
    return connectedIds.every((id) => readySet.has(id));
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

  private resetRoomState(): void {
    this.lobby = null;
    this.latestGameState = null;
    this.disconnectDeadlines = {};
    this.seatTokens = {};
    this.lastActionActorPeerId = null;
    this.lastActionAt = 0;
    this.lastActionTurnKey = null;
  }

  private async persistAndScheduleAlarm(): Promise<void> {
    if (!this.lobby || this.lobby.members.length === 0) {
      this.resetRoomState();
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
      return;
    }

    await Promise.all([
      this.ctx.storage.put(STORAGE_KEYS.roomCode, this.roomCode),
      this.ctx.storage.put(STORAGE_KEYS.lobby, this.lobby),
      this.ctx.storage.put(STORAGE_KEYS.latestGameState, this.latestGameState),
      this.ctx.storage.put(STORAGE_KEYS.disconnectDeadlines, this.disconnectDeadlines),
      this.ctx.storage.put(STORAGE_KEYS.seatTokens, this.seatTokens),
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
        delete this.seatTokens[member.peerId];
      } else {
        remaining.push(member);
      }
    }

    if (expiredPeerIds.length === 0) {
      await this.persistAndScheduleAlarm();
      return;
    }

    if (remaining.length === 0) {
      this.resetRoomState();
      await this.persistAndScheduleAlarm();
      return;
    }

    const stillHasHost = remaining.some((m) => m.peerId === this.lobby!.hostId);
    const nextHostId = stillHasHost ? this.lobby.hostId : this.pickNextHostId(remaining);
    const expiredSet = new Set(expiredPeerIds);
    this.lobby.hostId = nextHostId;
    this.lobby.members = remaining.map((m) => ({ ...m, isHost: m.peerId === nextHostId }));
    this.lobby.rematchReadyIds = (this.lobby.rematchReadyIds ?? []).filter((id) => !expiredSet.has(id));
    this.lobby.aiTakeoverPeerIds = (this.lobby.aiTakeoverPeerIds ?? []).filter((id) => !expiredSet.has(id));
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
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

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
      const bearerToken = extractBearerToken(request);
      const exists = this.lobby !== null && this.lobby.members.length > 0;
      const isMember = Boolean(
        peerParam &&
          this.lobby &&
          this.lobby.members.some((m) => m.peerId === peerParam) &&
          tokensEqual(this.seatTokens[peerParam], bearerToken),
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

    const queryPeer = url.searchParams.get('peer') || '';
    const queryToken = url.searchParams.get('token') || '';
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    // Only auto-attach on upgrade when the caller proves ownership of an existing seat via its secret token.
    // Unverified sockets stay unjoined (not added to this.sessions) until they complete a valid `join`.
    const verifiedMember =
      isValidPeerId(queryPeer) &&
      this.lobby?.members.find((m) => m.peerId === queryPeer) &&
      tokensEqual(this.seatTokens[queryPeer], queryToken)
        ? this.lobby.members.find((m) => m.peerId === queryPeer)
        : undefined;

    if (verifiedMember && this.lobby) {
      this.attachSocketForPeer(server, verifiedMember.peerId);
      this.verifiedQueryPeerBySocket.set(server, verifiedMember.peerId);
      verifiedMember.connected = true;
      delete verifiedMember.disconnectedAt;
      delete this.disconnectDeadlines[verifiedMember.peerId];
      this.lobby.updatedAt = Date.now();
      this.syncGameStateConnections();
      await this.persistAndScheduleAlarm();

      this.sendTo(server, {
        roomCode: this.roomCode,
        senderId: 'server',
        type: 'lobby_state',
        payload: this.lobby,
        sentAt: Date.now(),
      });
      if (
        (this.lobby.status === 'playing' || this.lobby.status === 'finished') &&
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
      this.broadcastLobby(server);
    }

    server.addEventListener('message', (event: MessageEvent) => {
      void this.handleSocketMessage(server, queryPeer, event.data);
    });

    const cleanup = () => {
      void this.handleSocketClose(server);
    };

    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  private async handleSocketMessage(
    server: WebSocket,
    queryPeerId: string,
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
        seatToken?: unknown;
      };
      const incoming = p.member;
      if (!incoming || !incoming.name) {
        this.sendLobbyError(server, 'invalid_join', 'A player name is required to join.');
        return;
      }

      const boundPeerId = this.sessions.get(server);
      const requestedPeerId = boundPeerId ?? incoming.peerId ?? queryPeerId;
      if (!isValidPeerId(requestedPeerId)) {
        this.sendLobbyError(server, 'invalid_peer', 'Invalid player identifier.');
        return;
      }

      const now = Date.now();
      const safeName = sanitizeDisplayName(incoming.name);
      const safeAvatarId = sanitizeAvatarId(incoming.avatarId);
      const safeAvatarUrl = sanitizeAvatarUrl(incoming.avatarUrl);
      const incomingToken = typeof p.seatToken === 'string' ? p.seatToken : '';
      const hasVerifiedQueryForPeer =
        this.verifiedQueryPeerBySocket.get(server) === requestedPeerId ||
        boundPeerId === requestedPeerId;

      if (!this.lobby || this.lobby.members.length === 0) {
        const seatToken = generateSeatToken();
        this.seatTokens = { [requestedPeerId]: seatToken };
        this.lobby = {
          roomCode: this.roomCode,
          hostId: requestedPeerId,
          maxPlayers: clampCount(p.maxPlayers),
          fillWithBots: Boolean(p.fillWithBots),
          status: 'waiting',
          members: [
            {
              peerId: requestedPeerId,
              name: safeName,
              avatarId: safeAvatarId,
              avatarUrl: safeAvatarUrl,
              isHost: true,
              joinedAt: now,
              connected: true,
            },
          ],
          updatedAt: now,
        };
        this.latestGameState = null;
        this.disconnectDeadlines = {};
        this.lastActionActorPeerId = null;
        this.lastActionAt = 0;
        this.lastActionTurnKey = null;
        this.attachSocketForPeer(server, requestedPeerId);
        await this.persistAndScheduleAlarm();
        this.sendTo(server, {
          roomCode: this.roomCode,
          senderId: 'server',
          type: 'seat_token',
          payload: { peerId: requestedPeerId, roomCode: this.roomCode, seatToken },
          sentAt: now,
        });
        this.broadcastLobby();
        return;
      }

      const existing = this.lobby.members.find((m) => m.peerId === requestedPeerId);
      if (existing) {
        // Reclaiming an existing seat requires proving ownership with the secret seat token
        if (!hasVerifiedQueryForPeer && !tokensEqual(this.seatTokens[requestedPeerId], incomingToken)) {
          this.sendLobbyError(
            server,
            'invalid_token',
            'Could not verify your seat token for this room.',
          );
          return;
        }

        existing.name = safeName;
        existing.avatarId = sanitizeAvatarId(incoming.avatarId, existing.avatarId);
        if (safeAvatarUrl !== undefined) {
          existing.avatarUrl = safeAvatarUrl;
        }
        existing.connected = true;
        delete existing.disconnectedAt;
        delete this.disconnectDeadlines[requestedPeerId];
        this.lobby.updatedAt = now;
        this.attachSocketForPeer(server, requestedPeerId);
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

      if (this.lobby.status === 'playing' || this.lobby.status === 'finished') {
        this.sendLobbyError(server, 'match_started', 'This match has already started.');
        return;
      }

      if (this.lobby.members.length >= this.lobby.maxPlayers) {
        this.sendLobbyError(server, 'room_full', 'This room is already full.');
        return;
      }

      const seatToken = generateSeatToken();
      this.seatTokens[requestedPeerId] = seatToken;
      this.lobby.members.push({
        peerId: requestedPeerId,
        name: safeName,
        avatarId: safeAvatarId,
        avatarUrl: safeAvatarUrl,
        isHost: false,
        joinedAt: now,
        connected: true,
      });
      this.lobby.updatedAt = now;
      this.attachSocketForPeer(server, requestedPeerId);
      await this.persistAndScheduleAlarm();
      this.sendTo(server, {
        roomCode: this.roomCode,
        senderId: 'server',
        type: 'seat_token',
        payload: { peerId: requestedPeerId, roomCode: this.roomCode, seatToken },
        sentAt: now,
      });
      this.broadcastLobby();
      return;
    }

    // All non-join messages require an authenticated socket bound to a current room member.
    // Client-supplied envelope.senderId is NEVER trusted.
    const boundPeerId = this.sessions.get(server);
    if (!boundPeerId || !this.lobby || !this.lobby.members.some((m) => m.peerId === boundPeerId)) {
      this.sendError(server, 'not_joined', 'Join the room before sending messages.');
      return;
    }

    // Never accept server-originated control events from clients
    if (
      envelope.type === 'lobby_state' ||
      envelope.type === 'lobby_error' ||
      envelope.type === 'seat_token' ||
      envelope.type === 'error'
    ) {
      this.sendError(server, 'unauthorized', 'Only the room server can emit this message.');
      return;
    }

    if (envelope.type === 'lobby_settings') {
      if (boundPeerId !== this.lobby.hostId) {
        this.sendError(server, 'not_host', 'Only the room host can update lobby settings.');
        return;
      }
      if (this.lobby.status !== 'waiting') {
        this.sendError(server, 'match_started', 'Lobby settings cannot be changed mid-match.');
        return;
      }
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
      if (boundPeerId !== this.lobby.hostId) {
        this.sendError(server, 'not_host', 'Only the room host can start the match.');
        return;
      }
      if (this.lobby.status !== 'waiting' && this.lobby.status !== 'finished') {
        this.sendError(server, 'already_playing', 'A match is already in progress.');
        return;
      }
      if (!isValidGameStateObject(envelope.payload)) {
        this.sendError(server, 'invalid_state', 'Invalid initial game state.');
        return;
      }
      const memberIds = new Set(this.lobby.members.map((m) => m.peerId));
      const hasValidSeats = envelope.payload.players!.every(
        (player) =>
          player.isBot || (typeof player.ownerPeerId === 'string' && memberIds.has(player.ownerPeerId)),
      );
      if (!hasValidSeats) {
        this.sendError(server, 'invalid_state', 'Game seats do not match room members.');
        return;
      }

      if (this.lobby.status === 'finished' && !this.hasAllRematchVotes()) {
        this.sendError(
          server,
          'rematch_not_ready',
          'Waiting for all players to accept the rematch.',
        );
        return;
      }

      this.lobby.status = 'playing';
      this.lobby.rematchReadyIds = [];
      this.lobby.aiTakeoverPeerIds = [];
      this.lobby.updatedAt = Date.now();
      this.latestGameState = envelope.payload;
      this.lastActionActorPeerId = null;
      this.lastActionAt = 0;
      this.lastActionTurnKey = null;
      this.syncGameStateConnections();
      await this.persistAndScheduleAlarm();
      this.broadcastLobby();
      this.broadcast({
        roomCode: this.roomCode,
        senderId: boundPeerId,
        type: 'start_game',
        payload: this.latestGameState,
        sentAt: Date.now(),
      });
      return;
    }

    if (envelope.type === 'dice_roll') {
      if (this.lobby.status !== 'playing') {
        this.sendError(server, 'not_playing', 'The match is not active.');
        return;
      }
      if (!this.isTurnActorAllowed(boundPeerId)) {
        this.sendError(server, 'not_your_turn', 'It is not your turn to roll.');
        return;
      }
      const currentPhase = (this.latestGameState as ServerGameState | null)?.turnPhase;
      if (currentPhase && currentPhase !== 'await_roll') {
        this.sendError(server, 'invalid_phase', 'Dice cannot be rolled right now.');
        return;
      }
      const p = (envelope.payload ?? {}) as { value?: unknown; rollId?: unknown; color?: unknown };
      if (typeof p.value !== 'number' || !Number.isInteger(p.value) || p.value < 1 || p.value > 6) {
        this.sendError(server, 'invalid_roll', 'Invalid dice roll value.');
        return;
      }
      this.broadcast(
        {
          roomCode: this.roomCode,
          senderId: boundPeerId,
          type: 'dice_roll',
          payload: envelope.payload,
          sentAt: Date.now(),
        },
        server,
      );
      return;
    }

    if (envelope.type === 'dice_land') {
      if (this.lobby.status !== 'playing') {
        this.sendError(server, 'not_playing', 'The match is not active.');
        return;
      }
      if (!this.isTurnActorAllowed(boundPeerId)) {
        this.sendError(server, 'not_your_turn', 'It is not your turn to complete this roll.');
        return;
      }
      const p = (envelope.payload ?? {}) as { value?: unknown; nextState?: unknown };
      if (typeof p.value !== 'number' || !Number.isInteger(p.value) || p.value < 1 || p.value > 6) {
        this.sendError(server, 'invalid_roll', 'Invalid dice landing value.');
        return;
      }
      if (!isValidGameStateObject(p.nextState)) {
        this.sendError(server, 'invalid_state', 'Invalid game state after dice roll.');
        return;
      }
      if (!hasMatchingSeatOwnership(this.latestGameState, p.nextState)) {
        this.sendError(server, 'invalid_state', 'Game seats cannot be modified mid-match.');
        return;
      }
      if (isStateRegression(this.latestGameState, p.nextState)) {
        this.sendError(server, 'stale_state', 'Ignoring outdated dice landing state.');
        return;
      }

      this.latestGameState = p.nextState;
      this.recordTurnAction(boundPeerId, p.nextState);
      this.syncGameStateConnections();
      await this.persistAndScheduleAlarm();
      this.broadcast(
        {
          roomCode: this.roomCode,
          senderId: boundPeerId,
          type: 'dice_land',
          payload: {
            ...(envelope.payload as Record<string, unknown>),
            nextState: this.latestGameState,
          },
          sentAt: Date.now(),
        },
        server,
      );
      return;
    }

    if (envelope.type === 'token_move') {
      if (this.lobby.status !== 'playing') {
        this.sendError(server, 'not_playing', 'The match is not active.');
        return;
      }
      if (!this.isTurnActorAllowed(boundPeerId)) {
        this.sendError(server, 'not_your_turn', 'It is not your turn to move a token.');
        return;
      }
      const p = (envelope.payload ?? {}) as { nextState?: unknown };
      if (!isValidGameStateObject(p.nextState)) {
        this.sendError(server, 'invalid_state', 'Invalid game state after token move.');
        return;
      }
      if (!hasMatchingSeatOwnership(this.latestGameState, p.nextState)) {
        this.sendError(server, 'invalid_state', 'Game seats cannot be modified mid-match.');
        return;
      }
      if (isStateRegression(this.latestGameState, p.nextState)) {
        this.sendError(server, 'stale_state', 'Ignoring outdated move state.');
        return;
      }

      this.latestGameState = p.nextState;
      this.recordTurnAction(boundPeerId, p.nextState);
      const justFinished = p.nextState.turnPhase === 'finished';
      if (justFinished) {
        this.lobby.status = 'finished';
        this.lobby.rematchReadyIds = [];
        this.lobby.updatedAt = Date.now();
      }
      this.syncGameStateConnections();
      await this.persistAndScheduleAlarm();
      this.broadcast(
        {
          roomCode: this.roomCode,
          senderId: boundPeerId,
          type: 'token_move',
          payload: {
            ...(envelope.payload as Record<string, unknown>),
            nextState: this.latestGameState,
          },
          sentAt: Date.now(),
        },
        server,
      );
      if (justFinished) {
        this.broadcastLobby();
      }
      return;
    }

    if (envelope.type === 'game_state') {
      if (this.lobby.status !== 'playing') {
        this.sendError(server, 'not_playing', 'Game state updates are only accepted during an active match.');
        return;
      }
      if (!isValidGameStateObject(envelope.payload)) {
        this.sendError(server, 'invalid_state', 'Invalid game state update.');
        return;
      }
      if (!hasMatchingSeatOwnership(this.latestGameState, envelope.payload)) {
        this.sendError(server, 'invalid_state', 'Game seats cannot be modified mid-match.');
        return;
      }
      if (isStateRegression(this.latestGameState, envelope.payload)) {
        this.sendError(server, 'stale_state', 'Ignoring outdated game state update.');
        return;
      }
      if (
        !this.isTurnActorAllowed(boundPeerId) &&
        !this.isRecentActionConfirmation(boundPeerId, envelope.payload)
      ) {
        this.sendError(server, 'not_your_turn', 'It is not your turn to update game state.');
        return;
      }

      this.latestGameState = envelope.payload;
      const justFinished = envelope.payload.turnPhase === 'finished';
      if (justFinished) {
        this.lobby.status = 'finished';
        this.lobby.rematchReadyIds = [];
        this.lobby.updatedAt = Date.now();
      }
      this.syncGameStateConnections();
      await this.persistAndScheduleAlarm();
      this.broadcast(
        {
          roomCode: this.roomCode,
          senderId: boundPeerId,
          type: 'game_state',
          payload: this.latestGameState,
          sentAt: Date.now(),
        },
        server,
      );
      if (justFinished) {
        this.broadcastLobby();
      }
      return;
    }

    if (envelope.type === 'set_ai_takeover') {
      if (this.lobby.status !== 'playing') {
        this.sendError(server, 'not_playing', 'AI takeover is only available during an active match.');
        return;
      }
      const p = (envelope.payload ?? {}) as { enabled?: unknown };
      const enabled = Boolean(p.enabled);
      const nextSet = new Set(this.lobby.aiTakeoverPeerIds ?? []);
      if (enabled) {
        nextSet.add(boundPeerId);
      } else {
        nextSet.delete(boundPeerId);
      }
      this.lobby.aiTakeoverPeerIds = Array.from(nextSet);
      this.lobby.updatedAt = Date.now();
      this.syncGameStateConnections();
      await this.persistAndScheduleAlarm();
      this.broadcastLobby();
      if (this.latestGameState) {
        this.broadcastGameState();
      }
      return;
    }

    if (envelope.type === 'rematch_vote') {
      if (this.lobby.status !== 'finished') {
        this.sendError(server, 'not_finished', 'Rematch voting is only available after a match ends.');
        return;
      }
      const p = (envelope.payload ?? {}) as { ready?: unknown };
      const ready = p.ready !== false;
      this.pruneRematchVotes();
      const readySet = new Set(this.lobby.rematchReadyIds ?? []);
      if (ready) {
        readySet.add(boundPeerId);
      } else {
        readySet.delete(boundPeerId);
      }
      this.lobby.rematchReadyIds = Array.from(readySet);
      this.lobby.updatedAt = Date.now();
      await this.persistAndScheduleAlarm();
      this.broadcastLobby();
      return;
    }

    if (envelope.type === 'leave') {
      // Never trust payload.peerId or envelope.senderId — only remove the verified socket's seat
      await this.handleExplicitLeave(boundPeerId);
      return;
    }

    if (envelope.type === 'request_sync') {
      this.sendTo(server, {
        roomCode: this.roomCode,
        senderId: 'server',
        type: 'lobby_state',
        payload: this.lobby,
        sentAt: Date.now(),
      });
      if (
        (this.lobby.status === 'playing' || this.lobby.status === 'finished') &&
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
      return;
    }

    if (envelope.type === 'chat') {
      const p = (envelope.payload ?? {}) as {
        id?: unknown;
        senderName?: unknown;
        senderColor?: unknown;
        text?: unknown;
        timestamp?: unknown;
      };
      const text = sanitizeChatText(p.text);
      if (!text) return;
      const member = this.lobby.members.find((m) => m.peerId === boundPeerId);
      const safeColor =
        typeof p.senderColor === 'string' && VALID_PLAYER_COLORS.has(p.senderColor)
          ? p.senderColor
          : 'blue';
      this.broadcast(
        {
          roomCode: this.roomCode,
          senderId: boundPeerId,
          type: 'chat',
          payload: {
            id: typeof p.id === 'string' ? p.id.slice(0, 64) : `chat-${Date.now()}`,
            senderName: sanitizeDisplayName(member?.name ?? p.senderName),
            senderColor: safeColor,
            text,
            timestamp: typeof p.timestamp === 'number' && Number.isFinite(p.timestamp) ? p.timestamp : Date.now(),
          },
          sentAt: Date.now(),
        },
        server,
      );
      return;
    }

    if (envelope.type === 'presence') {
      this.broadcast(
        {
          roomCode: this.roomCode,
          senderId: boundPeerId,
          type: 'presence',
          payload: envelope.payload,
          sentAt: Date.now(),
        },
        server,
      );
      return;
    }

    this.sendError(server, 'unknown_type', 'Unsupported message type.');
  }

  private async handleSocketClose(ws: WebSocket): Promise<void> {
    this.verifiedQueryPeerBySocket.delete(ws);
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
    this.pruneRematchVotes();
    this.lobby.updatedAt = now;
    this.syncGameStateConnections();

    await this.persistAndScheduleAlarm();
    this.broadcastLobby();
  }

  private async handleExplicitLeave(peerId: string): Promise<void> {
    const departingSocket = this.socketsByPeer.get(peerId);
    if (departingSocket) {
      this.sessions.delete(departingSocket);
      this.verifiedQueryPeerBySocket.delete(departingSocket);
      this.socketsByPeer.delete(peerId);
    }
    delete this.seatTokens[peerId];
    delete this.disconnectDeadlines[peerId];

    if (!this.lobby) return;
    const remaining = this.lobby.members.filter((m) => m.peerId !== peerId);

    if (remaining.length === this.lobby.members.length) {
      return;
    }

    if (remaining.length === 0) {
      this.resetRoomState();
      await this.persistAndScheduleAlarm();
      return;
    }

    const stillHasHost = remaining.some((m) => m.peerId === this.lobby!.hostId);
    const nextHostId = stillHasHost ? this.lobby.hostId : this.pickNextHostId(remaining);
    this.lobby.hostId = nextHostId;
    this.lobby.members = remaining.map((m) => ({ ...m, isHost: m.peerId === nextHostId }));
    this.lobby.rematchReadyIds = (this.lobby.rematchReadyIds ?? []).filter((id) => id !== peerId);
    this.lobby.aiTakeoverPeerIds = (this.lobby.aiTakeoverPeerIds ?? []).filter((id) => id !== peerId);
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
