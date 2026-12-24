/**
 * Authoritative Cloudflare Worker + Durable Object server for PlayPal Online Chess.
 * Deploy separately as `playpal-chess-rooms`:
 *   wrangler deploy --config cloudflare/chess-wrangler.jsonc
 */

import { Chess, type Color, type Move, type Square } from 'chess.js';

export interface ChessWorkerEnv {
  CHESS_ROOMS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
}

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  deleteAll(): Promise<void>;
  setAlarm(scheduledTime: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

export type TimeControlId = 'none' | '1+0' | '3+0' | '3+2' | '5+0' | '10+0' | '15+10';
export type RoomStatus = 'waiting' | 'playing' | 'finished' | 'closed';
export type ParticipantRole = Color | 'spectator';

export interface TimeControlSpec {
  id: TimeControlId;
  initialMs: number;
  incrementMs: number;
}

export const TIME_CONTROL_SPECS: Record<TimeControlId, TimeControlSpec> = {
  none: { id: 'none', initialMs: 0, incrementMs: 0 },
  '1+0': { id: '1+0', initialMs: 60_000, incrementMs: 0 },
  '3+0': { id: '3+0', initialMs: 180_000, incrementMs: 0 },
  '3+2': { id: '3+2', initialMs: 180_000, incrementMs: 2_000 },
  '5+0': { id: '5+0', initialMs: 300_000, incrementMs: 0 },
  '10+0': { id: '10+0', initialMs: 600_000, incrementMs: 0 },
  '15+10': { id: '15+10', initialMs: 900_000, incrementMs: 10_000 },
};

export const MAX_SPECTATORS = 3;
export const DISCONNECT_GRACE_MS = 90_000;
export const WAITING_ABANDON_MS = 30 * 60_000;
export const FINISHED_ABANDON_MS = 30 * 60_000;
export const CHAT_MAX_LENGTH = 200;
export const CHAT_MAX_HISTORY = 50;
export const AVATAR_URL_PREFIX = 'data:image/jpeg;base64,';
export const AVATAR_URL_MAX_LENGTH = 48_000;
export const MAX_MESSAGE_LENGTH = 8_192;
export const MAX_CREATE_JOIN_MESSAGE_LENGTH = 64_000;
const CHAT_RATE_WINDOW_MS = 3_000;
const CHAT_RATE_MAX_COUNT = 5;
const WS_OPEN_STATE = 1;
const ROOM_STATE_KEY = 'roomState';
// Hard safety floor so a coarse timer can never degenerate into a tight retry loop.
const MIN_ALARM_DELAY_MS = 5_000;

export interface SeatInternal {
  token: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface SpectatorInternal {
  id: string;
  token: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface PublicSeat {
  color: Color;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  isHost: boolean;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface PublicSpectator {
  id: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface ChatMessageRecord {
  id: string;
  fromColor: Color | null;
  fromSpectator?: boolean;
  senderName: string;
  text: string;
  sentAt: number;
}

export interface RoomNoticeRecord {
  id: string;
  text: string;
  kind: 'join' | 'leave' | 'swap' | 'host';
  sentAt: number;
}

export interface GameOverRecord {
  winner: Color | null;
  reason:
    | 'checkmate'
    | 'stalemate'
    | 'insufficient'
    | 'repetition'
    | 'fifty_move'
    | 'timeout'
    | 'resign'
    | 'agreement'
    | 'disconnect';
  subtitle: string;
}

export interface StoredMove {
  from: Square;
  to: Square;
  promotion?: 'q' | 'r' | 'b' | 'n';
  san: string;
}

export interface PersistedRoomState {
  roomCode: string;
  status: RoomStatus;
  timeControlId: TimeControlId;
  hostColor: Color;
  seats: Partial<Record<Color, SeatInternal>>;
  spectators: SpectatorInternal[];
  moves: StoredMove[];
  fen: string;
  clocksMs: { w: number; b: number };
  turnStartedAt: number | null;
  gameOver: GameOverRecord | null;
  drawOfferFrom: Color | null;
  rematchAccepted: Color[];
  chat: ChatMessageRecord[];
  gameNumber: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  updatedAt: number;
}

export interface PublicRoomSnapshot {
  roomCode: string;
  status: RoomStatus;
  timeControlId: TimeControlId;
  hostColor: Color;
  seats: {
    w: PublicSeat | null;
    b: PublicSeat | null;
  };
  spectators: PublicSpectator[];
  yourRole: ParticipantRole;
  yourColor: Color | null;
  yourSpectatorId: string | null;
  moves: StoredMove[];
  fen: string;
  turn: Color;
  clocksMs: { w: number; b: number };
  turnStartedAt: number | null;
  gameOver: GameOverRecord | null;
  drawOfferFrom: Color | null;
  rematchAccepted: Color[];
  chat: ChatMessageRecord[];
  gameNumber: number;
  startedAt: number | null;
  finishedAt: number | null;
  serverNow: number;
}

export interface EngineActionResult {
  ok: boolean;
  error?: { code: string; message: string };
  broadcastState?: boolean;
  closeRoom?: boolean;
  closeReason?: string;
  chatMessage?: ChatMessageRecord;
  notices?: RoomNoticeRecord[];
  role?: ParticipantRole;
  seatColor?: Color;
  spectatorId?: string;
  deleteStorage?: boolean;
}

export type ParticipantLookup =
  | { role: Color; color: Color; seat: SeatInternal }
  | { role: 'spectator'; spectatorId: string; spectator: SpectatorInternal };

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

export function sanitizeRoomCode(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 12) return '';
  return cleaned;
}

function sanitizePlayerName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
  return cleaned || fallback;
}

function sanitizeToken(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.length < 16 || trimmed.length > 128) return '';
  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) return '';
  return trimmed;
}

function sanitizeTimeControlId(raw: unknown): TimeControlId {
  if (typeof raw === 'string' && raw in TIME_CONTROL_SPECS) {
    return raw as TimeControlId;
  }
  return 'none';
}

function sanitizeAvatarId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,24}$/.test(cleaned)) return undefined;
  return cleaned;
}

export function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  if (!raw.startsWith(AVATAR_URL_PREFIX)) return undefined;
  if (raw.length > AVATAR_URL_MAX_LENGTH) return undefined;
  return raw;
}

export function parseWsMessage(
  rawData: unknown,
):
  | { ok: true; type: string; parsed: { type?: unknown; [key: string]: unknown } }
  | { ok: false; code: 'bad_message' | 'bad_json'; message: string } {
  if (typeof rawData !== 'string' || rawData.length > MAX_CREATE_JOIN_MESSAGE_LENGTH) {
    return { ok: false, code: 'bad_message', message: 'Invalid message.' };
  }

  let parsed: { type?: unknown; [key: string]: unknown };
  try {
    const val = JSON.parse(rawData);
    if (!val || typeof val !== 'object') throw new Error('not object');
    parsed = val as { type?: unknown; [key: string]: unknown };
  } catch {
    return { ok: false, code: 'bad_json', message: 'Malformed JSON.' };
  }

  const type = typeof parsed.type === 'string' ? parsed.type : '';
  if (type !== 'create' && type !== 'join' && rawData.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, code: 'bad_message', message: 'Invalid message.' };
  }

  return { ok: true, type, parsed };
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, CHAT_MAX_LENGTH);
}

function otherColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

export function hasOnlyKing(chess: Chess, color: Color): boolean {
  const board = chess.board();
  let count = 0;
  for (const row of board) {
    for (const piece of row) {
      if (piece && piece.color === color) {
        if (piece.type !== 'k') return false;
        count += 1;
      }
    }
  }
  return count === 1;
}

function rebuildChess(moves: StoredMove[]): Chess {
  const chess = new Chess();
  for (const m of moves) {
    chess.move({
      from: m.from,
      to: m.to,
      promotion: m.promotion,
    });
  }
  return chess;
}

function evaluateBoardGameOver(chess: Chess, lastMover: Color): GameOverRecord | null {
  if (chess.isCheckmate()) {
    return {
      winner: lastMover,
      reason: 'checkmate',
      subtitle: 'Checkmate',
    };
  }
  if (chess.isStalemate()) {
    return {
      winner: null,
      reason: 'stalemate',
      subtitle: 'Stalemate',
    };
  }
  if (chess.isInsufficientMaterial()) {
    return {
      winner: null,
      reason: 'insufficient',
      subtitle: 'Insufficient material',
    };
  }
  if (chess.isThreefoldRepetition()) {
    return {
      winner: null,
      reason: 'repetition',
      subtitle: 'Threefold repetition',
    };
  }
  if (chess.isDraw()) {
    return {
      winner: null,
      reason: 'fifty_move',
      subtitle: '50-move rule',
    };
  }
  return null;
}

/**
 * Pure authoritative room engine — fully unit-testable in Node without Cloudflare runtime.
 */
export class ChessRoomEngine {
  public state: PersistedRoomState | null = null;
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;
  private chatTimestamps = new Map<string, number[]>();

  constructor(options?: { now?: () => number; random?: () => number; initialState?: PersistedRoomState | null }) {
    this.nowFn = options?.now ?? (() => Date.now());
    this.randomFn = options?.random ?? (() => Math.random());
    if (options?.initialState) {
      this.state = {
        ...options.initialState,
        spectators: Array.isArray(options.initialState.spectators)
          ? options.initialState.spectators
          : [],
      };
    } else {
      this.state = null;
    }
  }

  private makeNotice(text: string, kind: RoomNoticeRecord['kind'], now: number): RoomNoticeRecord {
    return {
      id: `n-${now.toString(36)}-${Math.floor(this.randomFn() * 1e6).toString(36)}`,
      text,
      kind,
      sentAt: now,
    };
  }

  private makeSpectatorId(now: number): string {
    return `sp-${now.toString(36)}-${Math.floor(this.randomFn() * 1e6).toString(36)}`;
  }

  private getSpectators(): SpectatorInternal[] {
    if (!this.state) return [];
    if (!Array.isArray(this.state.spectators)) {
      this.state.spectators = [];
    }
    return this.state.spectators;
  }

  public getRoomProbe(): {
    exists: boolean;
    status?: RoomStatus;
    players?: number;
    spectators?: number;
    maxSpectators?: number;
    timeControlId?: TimeControlId;
    canJoin?: boolean;
    full?: boolean;
  } {
    if (!this.state || this.state.status === 'closed') {
      return { exists: false };
    }
    const players = (this.state.seats.w ? 1 : 0) + (this.state.seats.b ? 1 : 0);
    const spectators = this.getSpectators().length;
    const hasOpenPlayerSeat = this.state.status === 'waiting' && players < 2;
    const hasOpenSpectatorSlot = spectators < MAX_SPECTATORS;
    const canJoin = hasOpenPlayerSeat || hasOpenSpectatorSlot;
    return {
      exists: true,
      status: this.state.status,
      players,
      spectators,
      maxSpectators: MAX_SPECTATORS,
      timeControlId: this.state.timeControlId,
      canJoin,
      full: !canJoin,
    };
  }

  public findSeatByToken(token: string): Color | null {
    if (!this.state || !token) return null;
    if (this.state.seats.w?.token === token) return 'w';
    if (this.state.seats.b?.token === token) return 'b';
    return null;
  }

  public findParticipantByToken(token: string): ParticipantLookup | null {
    if (!this.state || !token) return null;
    if (this.state.seats.w?.token === token) {
      return { role: 'w', color: 'w', seat: this.state.seats.w };
    }
    if (this.state.seats.b?.token === token) {
      return { role: 'b', color: 'b', seat: this.state.seats.b };
    }
    const spectator = this.getSpectators().find((sp) => sp.token === token);
    if (spectator) {
      return { role: 'spectator', spectatorId: spectator.id, spectator };
    }
    return null;
  }

  public getPublicSnapshotForToken(token: string): PublicRoomSnapshot | null {
    const participant = this.findParticipantByToken(token);
    if (!participant) return null;
    if (participant.role === 'spectator') {
      return this.getPublicSnapshot('spectator', participant.spectatorId);
    }
    return this.getPublicSnapshot(participant.role, null);
  }

  public getPublicSnapshot(
    forRole: ParticipantRole,
    forSpectatorId: string | null = null,
  ): PublicRoomSnapshot | null {
    if (!this.state) return null;
    const s = this.state;
    const chess = rebuildChess(s.moves);
    const toPublicSeat = (color: Color): PublicSeat | null => {
      const seat = s.seats[color];
      if (!seat) return null;
      // NEVER expose seat.token to any client
      return {
        color,
        name: seat.name,
        ...(seat.avatarId ? { avatarId: seat.avatarId } : {}),
        ...(seat.avatarUrl ? { avatarUrl: seat.avatarUrl } : {}),
        isHost: s.hostColor === color,
        connected: seat.connected,
        disconnectedAt: seat.disconnectedAt,
      };
    };

    const publicSpectators: PublicSpectator[] = this.getSpectators().map((sp) => ({
      // NEVER expose sp.token to any client
      id: sp.id,
      name: sp.name,
      ...(sp.avatarId ? { avatarId: sp.avatarId } : {}),
      ...(sp.avatarUrl ? { avatarUrl: sp.avatarUrl } : {}),
      joinedAt: sp.joinedAt,
      connected: sp.connected,
      disconnectedAt: sp.disconnectedAt,
    }));

    return {
      roomCode: s.roomCode,
      status: s.status,
      timeControlId: s.timeControlId,
      hostColor: s.hostColor,
      seats: {
        w: toPublicSeat('w'),
        b: toPublicSeat('b'),
      },
      spectators: publicSpectators,
      yourRole: forRole,
      yourColor: forRole === 'spectator' ? null : forRole,
      yourSpectatorId: forRole === 'spectator' ? forSpectatorId : null,
      moves: s.moves,
      fen: s.fen,
      turn: chess.turn(),
      clocksMs: { w: s.clocksMs.w, b: s.clocksMs.b },
      turnStartedAt: s.turnStartedAt,
      gameOver: s.gameOver,
      drawOfferFrom: s.drawOfferFrom,
      rematchAccepted: [...s.rematchAccepted],
      chat: s.chat,
      gameNumber: s.gameNumber,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
      serverNow: this.nowFn(),
    };
  }

  private applyAvatarUpdate(
    target: { avatarId?: string; avatarUrl?: string },
    avatarIdRaw: unknown,
    avatarUrlRaw: unknown,
  ): void {
    const updatedAvatar = sanitizeAvatarId(avatarIdRaw);
    if (updatedAvatar) {
      target.avatarId = updatedAvatar;
    }
    const updatedAvatarUrl = sanitizeAvatarUrl(avatarUrlRaw);
    if (updatedAvatarUrl) {
      target.avatarUrl = updatedAvatarUrl;
    } else {
      delete target.avatarUrl;
    }
  }

  private promoteNextHost(now: number, notices: RoomNoticeRecord[]): boolean {
    if (!this.state) return false;
    const s = this.state;
    const remainingSeat: Color | null = s.seats.w ? 'w' : s.seats.b ? 'b' : null;
    if (remainingSeat) {
      s.hostColor = remainingSeat;
      const newHost = s.seats[remainingSeat]!;
      notices.push(this.makeNotice(`${newHost.name} is now host`, 'host', now));
      return true;
    }

    const spectators = this.getSpectators();
    if (spectators.length > 0) {
      // Longest-waiting spectator (earliest joinedAt; stable on array order)
      let oldestIdx = 0;
      for (let i = 1; i < spectators.length; i += 1) {
        if (spectators[i].joinedAt < spectators[oldestIdx].joinedAt) {
          oldestIdx = i;
        }
      }
      const [promoted] = spectators.splice(oldestIdx, 1);
      const seatColor: Color = this.randomFn() < 0.5 ? 'w' : 'b';
      s.seats[seatColor] = {
        token: promoted.token,
        name: promoted.name,
        ...(promoted.avatarId ? { avatarId: promoted.avatarId } : {}),
        ...(promoted.avatarUrl ? { avatarUrl: promoted.avatarUrl } : {}),
        connected: promoted.connected,
        disconnectedAt: promoted.disconnectedAt,
      };
      s.hostColor = seatColor;
      notices.push(this.makeNotice(`${promoted.name} is now host`, 'host', now));
      return true;
    }

    return false;
  }

  public createRoom(
    roomCode: string,
    payload: {
      name?: unknown;
      avatarId?: unknown;
      avatarUrl?: unknown;
      timeControlId?: unknown;
      token?: unknown;
    },
  ): EngineActionResult {
    const token = sanitizeToken(payload.token);
    if (!token) {
      return { ok: false, error: { code: 'invalid_token', message: 'Invalid player token.' } };
    }

    // Reconnect idempotency if creator re-sends create
    if (this.state && this.state.status !== 'closed') {
      const existing = this.findParticipantByToken(token);
      if (existing) {
        if (existing.role === 'spectator') {
          existing.spectator.connected = true;
          existing.spectator.disconnectedAt = null;
          this.applyAvatarUpdate(existing.spectator, payload.avatarId, payload.avatarUrl);
          this.state.updatedAt = this.nowFn();
          return {
            ok: true,
            role: 'spectator',
            spectatorId: existing.spectatorId,
            broadcastState: true,
          };
        }
        existing.seat.connected = true;
        existing.seat.disconnectedAt = null;
        this.applyAvatarUpdate(existing.seat, payload.avatarId, payload.avatarUrl);
        this.state.updatedAt = this.nowFn();
        return {
          ok: true,
          role: existing.color,
          seatColor: existing.color,
          broadcastState: true,
        };
      }
      return {
        ok: false,
        error: { code: 'room_full', message: 'Room is full.' },
      };
    }

    const now = this.nowFn();
    const timeControlId = sanitizeTimeControlId(payload.timeControlId);
    const chosenColor: Color = this.randomFn() < 0.5 ? 'w' : 'b';
    const avatarId = sanitizeAvatarId(payload.avatarId);
    const avatarUrl = sanitizeAvatarUrl(payload.avatarUrl);
    const spec = TIME_CONTROL_SPECS[timeControlId];
    const startFen = new Chess().fen();

    this.state = {
      roomCode,
      status: 'waiting',
      timeControlId,
      hostColor: chosenColor,
      seats: {
        [chosenColor]: {
          token,
          name: sanitizePlayerName(payload.name, 'Player 1'),
          ...(avatarId ? { avatarId } : {}),
          ...(avatarUrl ? { avatarUrl } : {}),
          connected: true,
          disconnectedAt: null,
        },
      },
      spectators: [],
      moves: [],
      fen: startFen,
      clocksMs: { w: spec.initialMs, b: spec.initialMs },
      turnStartedAt: null,
      gameOver: null,
      drawOfferFrom: null,
      rematchAccepted: [],
      chat: [],
      gameNumber: 1,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      updatedAt: now,
    };

    return { ok: true, role: chosenColor, seatColor: chosenColor, broadcastState: true };
  }

  public joinRoom(payload: {
    name?: unknown;
    avatarId?: unknown;
    avatarUrl?: unknown;
    token?: unknown;
  }): EngineActionResult {
    const token = sanitizeToken(payload.token);
    if (!token) {
      return { ok: false, error: { code: 'invalid_token', message: 'Invalid player token.' } };
    }

    if (!this.state || this.state.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }

    const now = this.nowFn();
    const deadlineRes = this.checkDeadlines(now);
    if (deadlineRes.closeRoom || deadlineRes.deleteStorage || !this.state) {
      return { ok: false, error: { code: 'room_not_found', message: 'Room has been closed.' } };
    }

    // Reclaim seat or spectator slot if returning participant matches stored secret token (no join notice)
    const existing = this.findParticipantByToken(token);
    if (existing) {
      if (existing.role === 'spectator') {
        existing.spectator.connected = true;
        existing.spectator.disconnectedAt = null;
        this.applyAvatarUpdate(existing.spectator, payload.avatarId, payload.avatarUrl);
        this.state.updatedAt = now;
        return {
          ok: true,
          role: 'spectator',
          spectatorId: existing.spectatorId,
          broadcastState: true,
        };
      }
      existing.seat.connected = true;
      existing.seat.disconnectedAt = null;
      this.applyAvatarUpdate(existing.seat, payload.avatarId, payload.avatarUrl);
      this.state.updatedAt = now;
      return {
        ok: true,
        role: existing.color,
        seatColor: existing.color,
        broadcastState: true,
      };
    }

    const avatarId = sanitizeAvatarId(payload.avatarId);
    const avatarUrl = sanitizeAvatarUrl(payload.avatarUrl);

    // If waiting and an opponent player seat is open, take that seat (never auto-start)
    if (this.state.status === 'waiting' && (!this.state.seats.w || !this.state.seats.b)) {
      const assignedColor: Color = this.state.seats.w ? 'b' : 'w';
      const playerName = sanitizePlayerName(payload.name, 'Player 2');
      this.state.seats[assignedColor] = {
        token,
        name: playerName,
        ...(avatarId ? { avatarId } : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
        connected: true,
        disconnectedAt: null,
      };
      this.state.updatedAt = now;
      return {
        ok: true,
        role: assignedColor,
        seatColor: assignedColor,
        broadcastState: true,
        notices: [this.makeNotice(`${playerName} joined`, 'join', now)],
      };
    }

    // Otherwise join as spectator (up to MAX_SPECTATORS)
    const spectators = this.getSpectators();
    if (spectators.length >= MAX_SPECTATORS) {
      return {
        ok: false,
        error: { code: 'room_full', message: 'Room is full.' },
      };
    }

    const spectatorName = sanitizePlayerName(payload.name, 'Spectator');
    const spectatorId = this.makeSpectatorId(now);
    spectators.push({
      id: spectatorId,
      token,
      name: spectatorName,
      ...(avatarId ? { avatarId } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
      joinedAt: now,
      connected: true,
      disconnectedAt: null,
    });
    this.state.updatedAt = now;

    return {
      ok: true,
      role: 'spectator',
      spectatorId,
      broadcastState: true,
      notices: [this.makeNotice(`${spectatorName} joined to watch`, 'join', now)],
    };
  }

  public handleSwapSpectator(
    actorRole: ParticipantRole,
    payload: { spectatorId?: unknown },
  ): EngineActionResult {
    if (!this.state || this.state.status !== 'waiting') {
      return {
        ok: false,
        error: { code: 'not_waiting', message: 'Players can only be swapped before the match starts.' },
      };
    }
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot swap seats.' },
      };
    }
    if (actorRole !== this.state.hostColor) {
      return {
        ok: false,
        error: { code: 'not_host', message: 'Only the host can swap players.' },
      };
    }

    const spectatorId = typeof payload.spectatorId === 'string' ? payload.spectatorId.trim() : '';
    const spectators = this.getSpectators();
    const idx = spectators.findIndex((sp) => sp.id === spectatorId);
    if (idx === -1) {
      return {
        ok: false,
        error: { code: 'spectator_not_found', message: 'Spectator not found.' },
      };
    }

    const now = this.nowFn();
    const [promoted] = spectators.splice(idx, 1);
    const oppColor = otherColor(this.state.hostColor);
    const previousOpponent = this.state.seats[oppColor];

    this.state.seats[oppColor] = {
      token: promoted.token,
      name: promoted.name,
      ...(promoted.avatarId ? { avatarId: promoted.avatarId } : {}),
      ...(promoted.avatarUrl ? { avatarUrl: promoted.avatarUrl } : {}),
      connected: promoted.connected,
      disconnectedAt: promoted.disconnectedAt,
    };

    let noticeText = `${promoted.name} took the opponent seat`;
    if (previousOpponent) {
      spectators.push({
        id: this.makeSpectatorId(now),
        token: previousOpponent.token,
        name: previousOpponent.name,
        ...(previousOpponent.avatarId ? { avatarId: previousOpponent.avatarId } : {}),
        ...(previousOpponent.avatarUrl ? { avatarUrl: previousOpponent.avatarUrl } : {}),
        joinedAt: now,
        connected: previousOpponent.connected,
        disconnectedAt: previousOpponent.disconnectedAt,
      });
      noticeText = `${promoted.name} swapped in for ${previousOpponent.name}`;
    }

    this.state.updatedAt = now;
    return {
      ok: true,
      broadcastState: true,
      notices: [this.makeNotice(noticeText, 'swap', now)],
    };
  }

  public handleStartGame(actorRole: ParticipantRole): EngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot start the match.' },
      };
    }
    if (!this.state || this.state.status !== 'waiting') {
      return { ok: false, error: { code: 'not_waiting', message: 'Match has already started.' } };
    }
    if (actorRole !== this.state.hostColor) {
      return { ok: false, error: { code: 'not_host', message: 'Only the host can start the match.' } };
    }
    if (!this.state.seats.w || !this.state.seats.b) {
      return {
        ok: false,
        error: { code: 'need_opponent', message: 'Wait for an opponent to join before starting.' },
      };
    }

    // Randomize White and Black at match start so neither player chooses a side
    if (this.randomFn() < 0.5) {
      const prevW = this.state.seats.w;
      const prevB = this.state.seats.b;
      this.state.seats = { w: prevB, b: prevW };
      this.state.hostColor = otherColor(this.state.hostColor);
    }

    const now = this.nowFn();
    const spec = TIME_CONTROL_SPECS[this.state.timeControlId];
    this.state.status = 'playing';
    this.state.moves = [];
    this.state.fen = new Chess().fen();
    this.state.clocksMs = { w: spec.initialMs, b: spec.initialMs };
    this.state.turnStartedAt = null;
    this.state.gameOver = null;
    this.state.drawOfferFrom = null;
    this.state.rematchAccepted = [];
    this.state.startedAt = now;
    this.state.finishedAt = null;
    this.state.updatedAt = now;

    return { ok: true, broadcastState: true };
  }

  public handleLeaveByToken(token: string): EngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: true };
    }
    const participant = this.findParticipantByToken(token);
    if (!participant) return { ok: true };

    const now = this.nowFn();
    const notices: RoomNoticeRecord[] = [];

    // Spectators always leave immediately and free their slot without affecting the game
    if (participant.role === 'spectator') {
      const spectators = this.getSpectators();
      const idx = spectators.findIndex((sp) => sp.token === token);
      if (idx !== -1) {
        const [removed] = spectators.splice(idx, 1);
        this.chatTimestamps.delete(token);
        notices.push(this.makeNotice(`${removed.name} left`, 'leave', now));
      }
      this.state.updatedAt = now;
      if (
        !this.state.seats.w &&
        !this.state.seats.b &&
        this.getSpectators().length === 0
      ) {
        this.state.status = 'closed';
        return {
          ok: true,
          closeRoom: true,
          closeReason: 'Room closed.',
          deleteStorage: true,
        };
      }
      return { ok: true, broadcastState: true, notices };
    }

    // Players leaving during an active/finished game count as disconnecting (90s return window)
    if (this.state.status !== 'waiting') {
      return this.markDisconnectedByToken(token);
    }

    return this.handleLeaveLobby(participant.color);
  }

  public handleLeaveLobby(seatColor: Color): EngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: true };
    }
    if (this.state.status !== 'waiting') {
      const seat = this.state.seats[seatColor];
      if (!seat) return { ok: true };
      return this.markDisconnected(seatColor);
    }

    const departing = this.state.seats[seatColor];
    if (!departing) return { ok: true };

    const now = this.nowFn();
    const notices: RoomNoticeRecord[] = [
      this.makeNotice(`${departing.name} left`, 'leave', now),
    ];
    this.chatTimestamps.delete(departing.token);
    delete this.state.seats[seatColor];

    const wasHost = this.state.hostColor === seatColor;
    if (wasHost) {
      const hasNewHost = this.promoteNextHost(now, notices);
      if (!hasNewHost) {
        this.state.status = 'closed';
        this.state.updatedAt = now;
        return {
          ok: true,
          closeRoom: true,
          closeReason: 'Room closed.',
          deleteStorage: true,
        };
      }
    } else if (
      !this.state.seats.w &&
      !this.state.seats.b &&
      this.getSpectators().length === 0
    ) {
      this.state.status = 'closed';
      this.state.updatedAt = now;
      return {
        ok: true,
        closeRoom: true,
        closeReason: 'Room closed.',
        deleteStorage: true,
      };
    }

    // If opponent left (and host remains), leave seat open for host to pick or next visitor
    this.state.updatedAt = now;
    return { ok: true, broadcastState: true, notices };
  }

  public markDisconnectedByToken(token: string): EngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: true };
    }
    const participant = this.findParticipantByToken(token);
    if (!participant) return { ok: true };

    const now = this.nowFn();
    if (participant.role === 'spectator') {
      participant.spectator.connected = false;
      participant.spectator.disconnectedAt = now;
      this.state.updatedAt = now;
      return { ok: true, broadcastState: true };
    }
    participant.seat.connected = false;
    participant.seat.disconnectedAt = now;
    this.state.updatedAt = now;
    return { ok: true, broadcastState: true };
  }

  public markDisconnected(color: Color): EngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: true };
    }
    const seat = this.state.seats[color];
    if (!seat) return { ok: true };
    const now = this.nowFn();
    seat.connected = false;
    seat.disconnectedAt = now;
    this.state.updatedAt = now;
    return { ok: true, broadcastState: true };
  }

  public handleMove(
    actorRole: ParticipantRole,
    payload: { from?: unknown; to?: unknown; promotion?: unknown },
  ): EngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot make moves.' },
      };
    }
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Game is not active.' } };
    }

    const seatColor: Color = actorRole;
    const now = this.nowFn();
    const spec = TIME_CONTROL_SPECS[this.state.timeControlId];
    const chess = rebuildChess(this.state.moves);

    // Check flag fall before processing any move so a late move cannot beat the clock
    if (spec.initialMs > 0 && this.state.turnStartedAt !== null) {
      const turn = chess.turn();
      const elapsed = Math.max(0, now - this.state.turnStartedAt);
      const remaining = this.state.clocksMs[turn] - elapsed;
      if (remaining <= 0) {
        this.applyFlagFall(turn, now, chess);
        return {
          ok: false,
          broadcastState: true,
          error: { code: 'time_expired', message: 'Time ran out.' },
        };
      }
    }

    if (chess.turn() !== seatColor) {
      return {
        ok: false,
        error: { code: 'wrong_turn', message: 'It is not your turn.' },
      };
    }

    const from = typeof payload.from === 'string' ? payload.from.trim().toLowerCase() : '';
    const to = typeof payload.to === 'string' ? payload.to.trim().toLowerCase() : '';
    if (!/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to)) {
      return {
        ok: false,
        error: { code: 'illegal_move', message: 'Invalid move coordinates.' },
      };
    }

    const rawPromo = typeof payload.promotion === 'string' ? payload.promotion.toLowerCase() : undefined;
    const promotion: 'q' | 'r' | 'b' | 'n' | undefined =
      rawPromo === 'q' || rawPromo === 'r' || rawPromo === 'b' || rawPromo === 'n'
        ? rawPromo
        : undefined;

    let applied: Move;
    try {
      applied = chess.move({ from: from as Square, to: to as Square, promotion });
    } catch {
      return {
        ok: false,
        error: { code: 'illegal_move', message: 'Illegal move.' },
      };
    }

    // Update authoritative clock
    if (spec.initialMs > 0) {
      if (this.state.turnStartedAt !== null) {
        const elapsed = Math.max(0, now - this.state.turnStartedAt);
        this.state.clocksMs[seatColor] = Math.max(0, this.state.clocksMs[seatColor] - elapsed);
      }
      this.state.clocksMs[seatColor] += spec.incrementMs;
    }

    const storedMove: StoredMove = {
      from: applied.from,
      to: applied.to,
      ...(applied.promotion ? { promotion: applied.promotion as 'q' | 'r' | 'b' | 'n' } : {}),
      san: applied.san,
    };
    this.state.moves.push(storedMove);
    this.state.fen = chess.fen();
    this.state.drawOfferFrom = null;
    this.state.updatedAt = now;

    const end = evaluateBoardGameOver(chess, seatColor);
    if (end) {
      this.state.status = 'finished';
      this.state.gameOver = end;
      this.state.turnStartedAt = null;
      this.state.finishedAt = now;
    } else if (spec.initialMs > 0) {
      // Clocks begin ticking right after White's first move
      this.state.turnStartedAt = now;
    }

    return { ok: true, broadcastState: true };
  }

  public handleResign(actorRole: ParticipantRole): EngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot resign.' },
      };
    }
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Game is not active.' } };
    }
    const now = this.nowFn();
    this.state.status = 'finished';
    this.state.gameOver = {
      winner: otherColor(actorRole),
      reason: 'resign',
      subtitle: 'Resignation',
    };
    this.state.turnStartedAt = null;
    this.state.drawOfferFrom = null;
    this.state.finishedAt = now;
    this.state.updatedAt = now;
    return { ok: true, broadcastState: true };
  }

  public handleOfferDraw(actorRole: ParticipantRole): EngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot offer a draw.' },
      };
    }
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Game is not active.' } };
    }
    if (this.state.moves.length < 1) {
      return { ok: false, error: { code: 'too_early', message: 'Play a move before offering a draw.' } };
    }
    if (this.state.drawOfferFrom) {
      return { ok: false, error: { code: 'offer_exists', message: 'A draw offer is already pending.' } };
    }
    this.state.drawOfferFrom = actorRole;
    this.state.updatedAt = this.nowFn();
    return { ok: true, broadcastState: true };
  }

  public handleRespondDraw(actorRole: ParticipantRole, accept: boolean): EngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot respond to draw offers.' },
      };
    }
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Game is not active.' } };
    }
    if (!this.state.drawOfferFrom || this.state.drawOfferFrom === actorRole) {
      return { ok: false, error: { code: 'no_offer', message: 'No draw offer to respond to.' } };
    }
    const now = this.nowFn();
    this.state.drawOfferFrom = null;
    if (accept) {
      this.state.status = 'finished';
      this.state.gameOver = {
        winner: null,
        reason: 'agreement',
        subtitle: 'Agreed draw',
      };
      this.state.turnStartedAt = null;
      this.state.finishedAt = now;
    }
    this.state.updatedAt = now;
    return { ok: true, broadcastState: true };
  }

  public handleRematch(actorRole: ParticipantRole): EngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot request a rematch.' },
      };
    }
    if (!this.state || this.state.status !== 'finished') {
      return { ok: false, error: { code: 'not_finished', message: 'Game has not finished.' } };
    }
    if (!this.state.rematchAccepted.includes(actorRole)) {
      this.state.rematchAccepted.push(actorRole);
    }
    const now = this.nowFn();

    if (
      this.state.rematchAccepted.includes('w') &&
      this.state.rematchAccepted.includes('b') &&
      this.state.seats.w &&
      this.state.seats.b
    ) {
      // Swap colours on rematch
      const prevW = this.state.seats.w;
      const prevB = this.state.seats.b;
      this.state.seats = { w: prevB, b: prevW };
      this.state.hostColor = otherColor(this.state.hostColor);

      const spec = TIME_CONTROL_SPECS[this.state.timeControlId];
      this.state.status = 'playing';
      this.state.moves = [];
      this.state.fen = new Chess().fen();
      this.state.clocksMs = { w: spec.initialMs, b: spec.initialMs };
      this.state.turnStartedAt = null;
      this.state.gameOver = null;
      this.state.drawOfferFrom = null;
      this.state.rematchAccepted = [];
      this.state.gameNumber += 1;
      this.state.startedAt = now;
      this.state.finishedAt = null;
    }

    this.state.updatedAt = now;
    return { ok: true, broadcastState: true };
  }

  public handleChatByToken(token: string, payload: { text?: unknown }): EngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: false, error: { code: 'not_in_room', message: 'Room is closed.' } };
    }
    const participant = this.findParticipantByToken(token);
    if (!participant) {
      return { ok: false, error: { code: 'unauthorized', message: 'Join the room first.' } };
    }
    const text = sanitizeChatText(payload.text);
    if (!text) {
      return { ok: false, error: { code: 'empty_chat', message: 'Message cannot be empty.' } };
    }

    const now = this.nowFn();
    const recent = (this.chatTimestamps.get(token) ?? []).filter(
      (t) => now - t < CHAT_RATE_WINDOW_MS,
    );
    if (recent.length >= CHAT_RATE_MAX_COUNT) {
      return { ok: false, error: { code: 'rate_limited', message: 'Slow down a little.' } };
    }
    recent.push(now);
    this.chatTimestamps.set(token, recent);

    const senderName =
      participant.role === 'spectator'
        ? participant.spectator.name
        : participant.seat.name;
    const msg: ChatMessageRecord = {
      id: `${now.toString(36)}-${Math.floor(this.randomFn() * 1e6).toString(36)}`,
      fromColor: participant.role === 'spectator' ? null : participant.color,
      ...(participant.role === 'spectator' ? { fromSpectator: true } : {}),
      senderName,
      text,
      sentAt: now,
    };
    this.state.chat = [...this.state.chat, msg].slice(-CHAT_MAX_HISTORY);
    this.state.updatedAt = now;
    return { ok: true, chatMessage: msg };
  }

  public handleChat(seatColor: Color, payload: { text?: unknown }): EngineActionResult {
    const token = this.state?.seats[seatColor]?.token;
    if (!token) {
      return { ok: false, error: { code: 'not_in_room', message: 'Seat not found.' } };
    }
    return this.handleChatByToken(token, payload);
  }

  private expireDisconnectedSpectators(now: number, notices: RoomNoticeRecord[]): boolean {
    const spectators = this.getSpectators();
    let removedAny = false;
    for (let i = spectators.length - 1; i >= 0; i -= 1) {
      const sp = spectators[i];
      if (!sp.connected && sp.disconnectedAt !== null && now - sp.disconnectedAt >= DISCONNECT_GRACE_MS) {
        spectators.splice(i, 1);
        this.chatTimestamps.delete(sp.token);
        notices.push(this.makeNotice(`${sp.name} left`, 'leave', now));
        removedAny = true;
      }
    }
    return removedAny;
  }

  public checkDeadlines(now = this.nowFn()): EngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: true, deleteStorage: true };
    }

    const s = this.state;
    const notices: RoomNoticeRecord[] = [];

    // Always clean up expired disconnected spectators without affecting the game
    const expiredSpectators = this.expireDisconnectedSpectators(now, notices);

    // 1. Flag fall during active timed game
    if (s.status === 'playing') {
      const spec = TIME_CONTROL_SPECS[s.timeControlId];
      if (spec.initialMs > 0 && s.turnStartedAt !== null) {
        const chess = rebuildChess(s.moves);
        const turn = chess.turn();
        const elapsed = Math.max(0, now - s.turnStartedAt);
        if (elapsed >= s.clocksMs[turn]) {
          this.applyFlagFall(turn, now, chess);
          return { ok: true, broadcastState: true, notices };
        }
      }

      // 2. Player disconnect timeout (90s)
      for (const color of ['w', 'b'] as Color[]) {
        const seat = s.seats[color];
        if (seat && !seat.connected && seat.disconnectedAt !== null) {
          if (now - seat.disconnectedAt >= DISCONNECT_GRACE_MS) {
            if (s.moves.length === 0) {
              s.status = 'closed';
              s.updatedAt = now;
              return {
                ok: true,
                closeRoom: true,
                closeReason: 'Opponent disconnected before the first move.',
                deleteStorage: true,
              };
            }
            s.status = 'finished';
            s.gameOver = {
              winner: otherColor(color),
              reason: 'disconnect',
              subtitle: 'Opponent disconnected',
            };
            s.turnStartedAt = null;
            s.drawOfferFrom = null;
            s.finishedAt = now;
            s.updatedAt = now;
            return { ok: true, broadcastState: true, notices };
          }
        }
      }
      if (expiredSpectators) {
        s.updatedAt = now;
        return { ok: true, broadcastState: true, notices };
      }
      return { ok: true };
    }

    // 3. Waiting room abandonment (90s after a seated player/spectator disconnects, or 30 min idle)
    if (s.status === 'waiting') {
      let removedAnyPlayer = false;
      for (const color of ['w', 'b'] as Color[]) {
        const seat = s.seats[color];
        if (seat && !seat.connected && seat.disconnectedAt !== null) {
          if (now - seat.disconnectedAt >= DISCONNECT_GRACE_MS) {
            notices.push(this.makeNotice(`${seat.name} left`, 'leave', now));
            this.chatTimestamps.delete(seat.token);
            delete s.seats[color];
            removedAnyPlayer = true;
          }
        }
      }
      if (removedAnyPlayer) {
        if (!s.seats[s.hostColor]) {
          const hasNewHost = this.promoteNextHost(now, notices);
          if (!hasNewHost) {
            s.status = 'closed';
            return {
              ok: true,
              closeRoom: true,
              closeReason: 'Room closed.',
              deleteStorage: true,
            };
          }
        }
        s.updatedAt = now;
        return { ok: true, broadcastState: true, notices };
      }
      if (expiredSpectators) {
        if (!s.seats.w && !s.seats.b && this.getSpectators().length === 0) {
          s.status = 'closed';
          return {
            ok: true,
            closeRoom: true,
            closeReason: 'Room closed.',
            deleteStorage: true,
          };
        }
        s.updatedAt = now;
        return { ok: true, broadcastState: true, notices };
      }
      if (now - s.updatedAt >= WAITING_ABANDON_MS) {
        s.status = 'closed';
        return {
          ok: true,
          closeRoom: true,
          closeReason: 'Room expired.',
          deleteStorage: true,
        };
      }
      return { ok: true };
    }

    // 4. Finished room cleanup after 30 minutes of inactivity
    if (s.status === 'finished') {
      const refTime = s.finishedAt ?? s.updatedAt;
      if (now - refTime >= FINISHED_ABANDON_MS) {
        s.status = 'closed';
        return { ok: true, deleteStorage: true };
      }
      if (expiredSpectators) {
        s.updatedAt = now;
        return { ok: true, broadcastState: true, notices };
      }
    }

    return { ok: true };
  }

  public getNextAlarmTime(): number | null {
    if (!this.state || this.state.status === 'closed') return null;
    const s = this.state;
    const now = this.nowFn();
    const candidates: number[] = [];

    if (s.status === 'waiting' || s.status === 'playing') {
      for (const sp of this.getSpectators()) {
        if (!sp.connected && sp.disconnectedAt !== null) {
          candidates.push(sp.disconnectedAt + DISCONNECT_GRACE_MS);
        }
      }
    }

    if (s.status === 'playing') {
      const spec = TIME_CONTROL_SPECS[s.timeControlId];
      if (spec.initialMs > 0 && s.turnStartedAt !== null) {
        const chess = rebuildChess(s.moves);
        const turn = chess.turn();
        candidates.push(s.turnStartedAt + s.clocksMs[turn]);
      }
      for (const color of ['w', 'b'] as Color[]) {
        const seat = s.seats[color];
        if (seat && !seat.connected && seat.disconnectedAt !== null) {
          candidates.push(seat.disconnectedAt + DISCONNECT_GRACE_MS);
        }
      }
    } else if (s.status === 'waiting') {
      for (const color of ['w', 'b'] as Color[]) {
        const seat = s.seats[color];
        if (seat && !seat.connected && seat.disconnectedAt !== null) {
          candidates.push(seat.disconnectedAt + DISCONNECT_GRACE_MS);
        }
      }
      candidates.push(s.updatedAt + WAITING_ABANDON_MS);
    } else if (s.status === 'finished') {
      const refTime = s.finishedAt ?? s.updatedAt;
      candidates.push(refTime + FINISHED_ABANDON_MS);
    }

    const future = candidates.filter((t) => Number.isFinite(t) && t > now);
    if (future.length === 0) return null;
    return Math.min(...future);
  }

  private applyFlagFall(flaggedColor: Color, now: number, chess: Chess): void {
    if (!this.state) return;
    const opponent = otherColor(flaggedColor);
    const drawOnTimeout = hasOnlyKing(chess, opponent);
    this.state.clocksMs[flaggedColor] = 0;
    this.state.status = 'finished';
    this.state.turnStartedAt = null;
    this.state.drawOfferFrom = null;
    this.state.finishedAt = now;
    this.state.updatedAt = now;
    this.state.gameOver = drawOnTimeout
      ? {
          winner: null,
          reason: 'timeout',
          subtitle: 'Time out · Insufficient material',
        }
      : {
          winner: opponent,
          reason: 'timeout',
          subtitle: 'Time out',
        };
  }
}

interface SessionInfo {
  role: ParticipantRole;
  token: string;
}

export class ChessRoom {
  private readonly ctx: DurableObjectStateLike;
  private readonly engine: ChessRoomEngine;
  private sessions = new Map<WebSocket, SessionInfo>();
  private socketsByToken = new Map<string, WebSocket>();
  private lastScheduledAlarmMs: number | null = null;

  constructor(ctx: DurableObjectStateLike, _env: ChessWorkerEnv) {
    this.ctx = ctx;
    this.engine = new ChessRoomEngine();

    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<PersistedRoomState>(ROOM_STATE_KEY);
      if (saved && saved.status !== 'closed') {
        const now = Date.now();
        if (!Array.isArray(saved.spectators)) {
          saved.spectators = [];
        }
        // After a DO restart, live sockets are gone until participants auto-reconnect
        for (const color of ['w', 'b'] as Color[]) {
          const seat = saved.seats[color];
          if (seat && seat.connected) {
            seat.connected = false;
            seat.disconnectedAt = seat.disconnectedAt ?? now;
          }
        }
        for (const sp of saved.spectators) {
          if (sp.connected) {
            sp.connected = false;
            sp.disconnectedAt = sp.disconnectedAt ?? now;
          }
        }
        this.engine.state = saved;
        const deadlineRes = this.engine.checkDeadlines(now);
        if (deadlineRes.deleteStorage) {
          this.engine.state = null;
          this.lastScheduledAlarmMs = null;
          await this.ctx.storage.deleteAlarm();
          await this.ctx.storage.deleteAll();
          return;
        }
        await this.persistAndSchedule();
      }
    });
  }

  private async persistAndSchedule(): Promise<void> {
    if (!this.engine.state || this.engine.state.status === 'closed') {
      this.lastScheduledAlarmMs = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    const now = Date.now();
    await this.ctx.storage.put(ROOM_STATE_KEY, this.engine.state);
    const nextAlarm = this.engine.getNextAlarmTime();
    if (nextAlarm !== null && Number.isFinite(nextAlarm)) {
      const target = Math.max(now + MIN_ALARM_DELAY_MS, Math.ceil(nextAlarm));
      if (this.lastScheduledAlarmMs !== target) {
        this.lastScheduledAlarmMs = target;
        await this.ctx.storage.setAlarm(target);
      }
    } else {
      this.lastScheduledAlarmMs = null;
      await this.ctx.storage.deleteAlarm();
    }
  }

  private sendJson(ws: WebSocket, data: unknown): void {
    try {
      if (ws.readyState === WS_OPEN_STATE) {
        ws.send(JSON.stringify(data));
      }
    } catch {
      // Ignore closed socket send errors
    }
  }

  private syncSessions(): void {
    this.socketsByToken.clear();
    for (const [ws, info] of this.sessions.entries()) {
      const participant = this.engine.findParticipantByToken(info.token);
      if (participant) {
        info.role = participant.role;
        this.socketsByToken.set(info.token, ws);
      } else {
        this.sessions.delete(ws);
      }
    }
  }

  private broadcastState(): void {
    this.syncSessions();
    for (const [token, ws] of this.socketsByToken.entries()) {
      const snapshot = this.engine.getPublicSnapshotForToken(token);
      if (snapshot) {
        this.sendJson(ws, { type: 'state', state: snapshot });
      }
    }
  }

  private broadcastChat(message: ChatMessageRecord): void {
    for (const ws of this.socketsByToken.values()) {
      this.sendJson(ws, { type: 'chat', message });
    }
  }

  private broadcastNotices(notices?: RoomNoticeRecord[]): void {
    if (!notices || notices.length === 0) return;
    for (const ws of this.socketsByToken.values()) {
      for (const notice of notices) {
        this.sendJson(ws, { type: 'notice', notice });
      }
    }
  }

  private closeAllSockets(code: number, reason: string): void {
    for (const ws of this.sessions.keys()) {
      this.sendJson(ws, { type: 'room_closed', message: reason });
      try {
        ws.close(code, reason);
      } catch {
        // ignore
      }
    }
    this.sessions.clear();
    this.socketsByToken.clear();
  }

  public async alarm(): Promise<void> {
    this.lastScheduledAlarmMs = null;
    const result = this.engine.checkDeadlines(Date.now());
    if (result.closeRoom) {
      this.closeAllSockets(1000, result.closeReason ?? 'Room closed.');
    } else {
      if (result.broadcastState) {
        this.broadcastState();
      }
      this.broadcastNotices(result.notices);
    }
    if (result.deleteStorage) {
      this.engine.state = null;
      this.lastScheduledAlarmMs = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.persistAndSchedule();
  }

  public async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/rooms/')) {
      const hadState = Boolean(this.engine.state && this.engine.state.status !== 'closed');
      this.engine.checkDeadlines(Date.now());
      if (hadState && (!this.engine.state || this.engine.state.status === 'closed')) {
        await this.persistAndSchedule();
      }
      return new Response(JSON.stringify(this.engine.getRoomProbe()), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426, headers: CORS_HEADERS });
    }

    const roomCode = sanitizeRoomCode(url.searchParams.get('room') ?? url.searchParams.get('game'));
    if (!roomCode) {
      return new Response('Invalid room code', { status: 400, headers: CORS_HEADERS });
    }

    const pair = new (globalThis as unknown as {
      WebSocketPair: new () => { 0: WebSocket; 1: WebSocket };
    }).WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    (server as unknown as { accept(): void }).accept();

    server.addEventListener('message', (event: MessageEvent) => {
      void this.handleMessage(server, roomCode, event.data);
    });

    server.addEventListener('close', () => {
      void this.handleDisconnect(server);
    });

    server.addEventListener('error', () => {
      void this.handleDisconnect(server);
    });

    return new Response(null, {
      status: 101,
      webSocket: client,
    } as ResponseInit & { webSocket: WebSocket });
  }

  private async handleDisconnect(ws: WebSocket): Promise<void> {
    const info = this.sessions.get(ws);
    if (!info) return;
    this.sessions.delete(ws);

    // Only mark disconnected if this socket is still the active socket for that token
    if (this.socketsByToken.get(info.token) !== ws) {
      return;
    }
    this.socketsByToken.delete(info.token);

    const res = this.engine.markDisconnectedByToken(info.token);
    if (res.broadcastState) {
      this.broadcastState();
    }
    await this.persistAndSchedule();
  }

  private bindSocketToParticipant(ws: WebSocket, role: ParticipantRole, token: string): void {
    const existingWs = this.socketsByToken.get(token);
    if (existingWs && existingWs !== ws) {
      this.sessions.delete(existingWs);
      try {
        existingWs.close(1000, 'Replaced by reconnect');
      } catch {
        // ignore
      }
    }
    this.sessions.set(ws, { role, token });
    this.socketsByToken.set(token, ws);
  }

  private async handleMessage(ws: WebSocket, roomCode: string, rawData: unknown): Promise<void> {
    const validated = parseWsMessage(rawData);
    if (!validated.ok) {
      this.sendJson(ws, { type: 'error', code: validated.code, message: validated.message });
      return;
    }

    const { type, parsed } = validated;

    if (type === 'ping') {
      this.sendJson(ws, { type: 'pong', serverNow: Date.now() });
      return;
    }

    if (type === 'create') {
      const token = sanitizeToken(parsed.token);
      const res = this.engine.createRoom(roomCode, {
        name: parsed.name,
        avatarId: parsed.avatarId,
        avatarUrl: parsed.avatarUrl,
        timeControlId: parsed.timeControlId,
        token: parsed.token,
      });
      if (!res.ok || !res.role) {
        this.sendJson(ws, {
          type: 'error',
          code: res.error?.code ?? 'create_failed',
          message: res.error?.message ?? 'Could not create room.',
        });
        return;
      }
      this.bindSocketToParticipant(ws, res.role, token);
      await this.persistAndSchedule();
      this.broadcastState();
      this.broadcastNotices(res.notices);
      return;
    }

    if (type === 'join') {
      const token = sanitizeToken(parsed.token);
      const res = this.engine.joinRoom({
        name: parsed.name,
        avatarId: parsed.avatarId,
        avatarUrl: parsed.avatarUrl,
        token: parsed.token,
      });
      if (!res.ok || !res.role) {
        this.sendJson(ws, {
          type: 'error',
          code: res.error?.code ?? 'join_failed',
          message: res.error?.message ?? 'Could not join room.',
        });
        try {
          ws.close(1008, res.error?.code ?? 'join_failed');
        } catch {
          // ignore
        }
        return;
      }
      this.bindSocketToParticipant(ws, res.role, token);
      await this.persistAndSchedule();
      this.broadcastState();
      this.broadcastNotices(res.notices);
      return;
    }

    const session = this.sessions.get(ws);
    if (!session) {
      this.sendJson(ws, { type: 'error', code: 'unauthorized', message: 'Join the room first.' });
      return;
    }

    // Always resolve current authoritative role from token (handles swaps/promotions)
    const current = this.engine.findParticipantByToken(session.token);
    if (!current) {
      this.sessions.delete(ws);
      this.socketsByToken.delete(session.token);
      this.sendJson(ws, { type: 'error', code: 'unauthorized', message: 'Join the room first.' });
      return;
    }
    session.role = current.role;

    let res: EngineActionResult;
    switch (type) {
      case 'start_game':
        res = this.engine.handleStartGame(current.role);
        break;
      case 'swap_spectator':
        res = this.engine.handleSwapSpectator(current.role, {
          spectatorId: parsed.spectatorId,
        });
        break;
      case 'leave':
        res = this.engine.handleLeaveByToken(session.token);
        this.sessions.delete(ws);
        if (this.socketsByToken.get(session.token) === ws) {
          this.socketsByToken.delete(session.token);
        }
        try {
          ws.close(1000, 'Left room');
        } catch {
          // ignore
        }
        break;
      case 'move':
        res = this.engine.handleMove(current.role, {
          from: parsed.from,
          to: parsed.to,
          promotion: parsed.promotion,
        });
        break;
      case 'resign':
        res = this.engine.handleResign(current.role);
        break;
      case 'offer_draw':
        res = this.engine.handleOfferDraw(current.role);
        break;
      case 'accept_draw':
        res = this.engine.handleRespondDraw(current.role, true);
        break;
      case 'decline_draw':
        res = this.engine.handleRespondDraw(current.role, false);
        break;
      case 'rematch':
        res = this.engine.handleRematch(current.role);
        break;
      case 'chat':
        res = this.engine.handleChatByToken(session.token, { text: parsed.text });
        break;
      case 'sync': {
        this.syncSessions();
        const snap = this.engine.getPublicSnapshotForToken(session.token);
        if (snap) {
          this.sendJson(ws, { type: 'state', state: snap });
        }
        return;
      }
      default:
        this.sendJson(ws, { type: 'error', code: 'unknown_type', message: 'Unknown action.' });
        return;
    }

    if (!res.ok) {
      this.sendJson(ws, {
        type: 'error',
        code: res.error?.code ?? 'action_rejected',
        message: res.error?.message ?? 'Action rejected.',
      });
    }

    if (res.chatMessage) {
      this.broadcastChat(res.chatMessage);
    }
    if (res.closeRoom) {
      this.closeAllSockets(1000, res.closeReason ?? 'Room closed.');
    } else {
      if (res.broadcastState) {
        this.broadcastState();
      }
      this.broadcastNotices(res.notices);
    }
    if (res.deleteStorage) {
      this.engine.state = null;
      this.lastScheduledAlarmMs = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.persistAndSchedule();
  }
}

export default {
  async fetch(request: Request, env: ChessWorkerEnv): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, service: 'playpal-chess-rooms' }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname.startsWith('/api/rooms/')) {
      const code = sanitizeRoomCode(decodeURIComponent(url.pathname.slice('/api/rooms/'.length)));
      if (!code) {
        return new Response(JSON.stringify({ exists: false, error: 'Invalid room code' }), {
          status: 400,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        });
      }
      const id = env.CHESS_ROOMS.idFromName(code);
      return env.CHESS_ROOMS.get(id).fetch(request);
    }

    if (url.pathname === '/ws') {
      const code = sanitizeRoomCode(url.searchParams.get('room') ?? url.searchParams.get('game'));
      if (!code) {
        return new Response('Invalid room code', { status: 400, headers: CORS_HEADERS });
      }
      const id = env.CHESS_ROOMS.idFromName(code);
      return env.CHESS_ROOMS.get(id).fetch(request);
    }

    return new Response('Not found', { status: 404, headers: CORS_HEADERS });
  },
};
