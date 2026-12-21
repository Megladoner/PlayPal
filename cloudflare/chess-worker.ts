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

export interface SeatInternal {
  token: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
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

export interface ChatMessageRecord {
  id: string;
  fromColor: Color;
  senderName: string;
  text: string;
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
  yourColor: Color;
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
  seatColor?: Color;
  deleteStorage?: boolean;
}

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
  private chatTimestamps: Record<Color, number[]> = { w: [], b: [] };

  constructor(options?: { now?: () => number; random?: () => number; initialState?: PersistedRoomState | null }) {
    this.nowFn = options?.now ?? (() => Date.now());
    this.randomFn = options?.random ?? (() => Math.random());
    this.state = options?.initialState ?? null;
  }

  public getRoomProbe(): {
    exists: boolean;
    status?: RoomStatus;
    players?: number;
    timeControlId?: TimeControlId;
    canJoin?: boolean;
  } {
    if (!this.state || this.state.status === 'closed') {
      return { exists: false };
    }
    const players = (this.state.seats.w ? 1 : 0) + (this.state.seats.b ? 1 : 0);
    return {
      exists: true,
      status: this.state.status,
      players,
      timeControlId: this.state.timeControlId,
      canJoin: this.state.status === 'waiting' && players < 2,
    };
  }

  public findSeatByToken(token: string): Color | null {
    if (!this.state || !token) return null;
    if (this.state.seats.w?.token === token) return 'w';
    if (this.state.seats.b?.token === token) return 'b';
    return null;
  }

  public getPublicSnapshot(forColor: Color): PublicRoomSnapshot | null {
    if (!this.state) return null;
    const s = this.state;
    const chess = rebuildChess(s.moves);
    const toPublic = (color: Color): PublicSeat | null => {
      const seat = s.seats[color];
      if (!seat) return null;
      // NEVER expose seat.token to either client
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

    return {
      roomCode: s.roomCode,
      status: s.status,
      timeControlId: s.timeControlId,
      hostColor: s.hostColor,
      seats: {
        w: toPublic('w'),
        b: toPublic('b'),
      },
      yourColor: forColor,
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
      const existingSeat = this.findSeatByToken(token);
      if (existingSeat) {
        const seat = this.state.seats[existingSeat]!;
        seat.connected = true;
        seat.disconnectedAt = null;
        const updatedAvatar = sanitizeAvatarId(payload.avatarId);
        if (updatedAvatar) {
          seat.avatarId = updatedAvatar;
        }
        const updatedAvatarUrl = sanitizeAvatarUrl(payload.avatarUrl);
        if (updatedAvatarUrl) {
          seat.avatarUrl = updatedAvatarUrl;
        } else {
          delete seat.avatarUrl;
        }
        this.state.updatedAt = this.nowFn();
        return { ok: true, seatColor: existingSeat, broadcastState: true };
      }
      return {
        ok: false,
        error: { code: 'room_full', message: 'This room code is already in use.' },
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

    return { ok: true, seatColor: chosenColor, broadcastState: true };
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

    // Reclaim seat if returning player matches stored secret token
    const existingSeat = this.findSeatByToken(token);
    if (existingSeat) {
      const seat = this.state.seats[existingSeat]!;
      seat.connected = true;
      seat.disconnectedAt = null;
      const updatedAvatar = sanitizeAvatarId(payload.avatarId);
      if (updatedAvatar) {
        seat.avatarId = updatedAvatar;
      }
      const updatedAvatarUrl = sanitizeAvatarUrl(payload.avatarUrl);
      if (updatedAvatarUrl) {
        seat.avatarUrl = updatedAvatarUrl;
      } else {
        delete seat.avatarUrl;
      }
      this.state.updatedAt = now;
      return { ok: true, seatColor: existingSeat, broadcastState: true };
    }

    // Two seats only: reject any third person
    if (this.state.seats.w && this.state.seats.b) {
      return {
        ok: false,
        error: { code: 'room_full', message: 'This room is already full.' },
      };
    }

    if (this.state.status !== 'waiting') {
      return {
        ok: false,
        error: { code: 'room_full', message: 'This game is already in progress.' },
      };
    }

    const assignedColor: Color = this.state.seats.w ? 'b' : 'w';
    const avatarId = sanitizeAvatarId(payload.avatarId);
    const avatarUrl = sanitizeAvatarUrl(payload.avatarUrl);
    this.state.seats[assignedColor] = {
      token,
      name: sanitizePlayerName(payload.name, 'Player 2'),
      ...(avatarId ? { avatarId } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
      connected: true,
      disconnectedAt: null,
    };
    // Stay in the lobby until the host explicitly starts the match
    this.state.updatedAt = now;

    return { ok: true, seatColor: assignedColor, broadcastState: true };
  }

  public handleStartGame(seatColor: Color): EngineActionResult {
    if (!this.state || this.state.status !== 'waiting') {
      return { ok: false, error: { code: 'not_waiting', message: 'Match has already started.' } };
    }
    if (seatColor !== this.state.hostColor) {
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

  public handleLeaveLobby(seatColor: Color): EngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: true };
    }
    if (this.state.status !== 'waiting') {
      // During an active game, leaving counts as disconnecting (90s return window)
      return this.markDisconnected(seatColor);
    }

    const now = this.nowFn();
    delete this.state.seats[seatColor];
    const remainingColor: Color | null = this.state.seats.w
      ? 'w'
      : this.state.seats.b
        ? 'b'
        : null;

    if (!remainingColor) {
      this.state.status = 'closed';
      this.state.updatedAt = now;
      return {
        ok: true,
        closeRoom: true,
        closeReason: 'Room closed.',
        deleteStorage: true,
      };
    }

    if (this.state.hostColor === seatColor) {
      this.state.hostColor = remainingColor;
    }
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
    seatColor: Color,
    payload: { from?: unknown; to?: unknown; promotion?: unknown },
  ): EngineActionResult {
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Game is not active.' } };
    }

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

  public handleResign(seatColor: Color): EngineActionResult {
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Game is not active.' } };
    }
    const now = this.nowFn();
    this.state.status = 'finished';
    this.state.gameOver = {
      winner: otherColor(seatColor),
      reason: 'resign',
      subtitle: 'Resignation',
    };
    this.state.turnStartedAt = null;
    this.state.drawOfferFrom = null;
    this.state.finishedAt = now;
    this.state.updatedAt = now;
    return { ok: true, broadcastState: true };
  }

  public handleOfferDraw(seatColor: Color): EngineActionResult {
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Game is not active.' } };
    }
    if (this.state.moves.length < 1) {
      return { ok: false, error: { code: 'too_early', message: 'Play a move before offering a draw.' } };
    }
    if (this.state.drawOfferFrom) {
      return { ok: false, error: { code: 'offer_exists', message: 'A draw offer is already pending.' } };
    }
    this.state.drawOfferFrom = seatColor;
    this.state.updatedAt = this.nowFn();
    return { ok: true, broadcastState: true };
  }

  public handleRespondDraw(seatColor: Color, accept: boolean): EngineActionResult {
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Game is not active.' } };
    }
    if (!this.state.drawOfferFrom || this.state.drawOfferFrom === seatColor) {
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

  public handleRematch(seatColor: Color): EngineActionResult {
    if (!this.state || this.state.status !== 'finished') {
      return { ok: false, error: { code: 'not_finished', message: 'Game has not finished.' } };
    }
    if (!this.state.rematchAccepted.includes(seatColor)) {
      this.state.rematchAccepted.push(seatColor);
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

  public handleChat(seatColor: Color, payload: { text?: unknown }): EngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: false, error: { code: 'not_in_room', message: 'Room is closed.' } };
    }
    const text = sanitizeChatText(payload.text);
    if (!text) {
      return { ok: false, error: { code: 'empty_chat', message: 'Message cannot be empty.' } };
    }

    const now = this.nowFn();
    const recent = this.chatTimestamps[seatColor].filter((t) => now - t < CHAT_RATE_WINDOW_MS);
    if (recent.length >= CHAT_RATE_MAX_COUNT) {
      return { ok: false, error: { code: 'rate_limited', message: 'Slow down a little.' } };
    }
    recent.push(now);
    this.chatTimestamps[seatColor] = recent;

    const senderName = this.state.seats[seatColor]?.name ?? (seatColor === 'w' ? 'White' : 'Black');
    const msg: ChatMessageRecord = {
      id: `${now.toString(36)}-${Math.floor(this.randomFn() * 1e6).toString(36)}`,
      fromColor: seatColor,
      senderName,
      text,
      sentAt: now,
    };
    this.state.chat = [...this.state.chat, msg].slice(-CHAT_MAX_HISTORY);
    this.state.updatedAt = now;
    return { ok: true, chatMessage: msg };
  }

  public checkDeadlines(now = this.nowFn()): EngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: true, deleteStorage: true };
    }

    const s = this.state;

    // 1. Flag fall during active timed game
    if (s.status === 'playing') {
      const spec = TIME_CONTROL_SPECS[s.timeControlId];
      if (spec.initialMs > 0 && s.turnStartedAt !== null) {
        const chess = rebuildChess(s.moves);
        const turn = chess.turn();
        const elapsed = Math.max(0, now - s.turnStartedAt);
        if (elapsed >= s.clocksMs[turn]) {
          this.applyFlagFall(turn, now, chess);
          return { ok: true, broadcastState: true };
        }
      }

      // 2. Disconnect timeout (90s)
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
            return { ok: true, broadcastState: true };
          }
        }
      }
      return { ok: true };
    }

    // 3. Waiting room abandonment (90s after a seated player disconnects, or 30 min idle)
    if (s.status === 'waiting') {
      let removedAny = false;
      for (const color of ['w', 'b'] as Color[]) {
        const seat = s.seats[color];
        if (seat && !seat.connected && seat.disconnectedAt !== null) {
          if (now - seat.disconnectedAt >= DISCONNECT_GRACE_MS) {
            delete s.seats[color];
            removedAny = true;
          }
        }
      }
      if (removedAny) {
        const remainingColor: Color | null = s.seats.w ? 'w' : s.seats.b ? 'b' : null;
        if (!remainingColor) {
          s.status = 'closed';
          return {
            ok: true,
            closeRoom: true,
            closeReason: 'Room closed.',
            deleteStorage: true,
          };
        }
        if (!s.seats[s.hostColor]) {
          s.hostColor = remainingColor;
        }
        s.updatedAt = now;
        return { ok: true, broadcastState: true };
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
    }

    return { ok: true };
  }

  public getNextAlarmTime(): number | null {
    if (!this.state || this.state.status === 'closed') return null;
    const s = this.state;
    const candidates: number[] = [];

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

    if (candidates.length === 0) return null;
    return Math.min(...candidates);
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
  color: Color;
  token: string;
}

export class ChessRoom {
  private readonly ctx: DurableObjectStateLike;
  private readonly engine: ChessRoomEngine;
  private sessions = new Map<WebSocket, SessionInfo>();
  private socketsByColor = new Map<Color, WebSocket>();

  constructor(ctx: DurableObjectStateLike, _env: ChessWorkerEnv) {
    this.ctx = ctx;
    this.engine = new ChessRoomEngine();

    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<PersistedRoomState>(ROOM_STATE_KEY);
      if (saved && saved.status !== 'closed') {
        const now = Date.now();
        // After a DO restart, live sockets are gone until players auto-reconnect
        for (const color of ['w', 'b'] as Color[]) {
          const seat = saved.seats[color];
          if (seat && seat.connected) {
            seat.connected = false;
            seat.disconnectedAt = seat.disconnectedAt ?? now;
          }
        }
        this.engine.state = saved;
        await this.persistAndSchedule();
      }
    });
  }

  private async persistAndSchedule(): Promise<void> {
    if (!this.engine.state || this.engine.state.status === 'closed') {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.ctx.storage.put(ROOM_STATE_KEY, this.engine.state);
    const nextAlarm = this.engine.getNextAlarmTime();
    if (nextAlarm !== null) {
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 50, nextAlarm));
    } else {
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

  private syncSocketColors(): void {
    this.socketsByColor.clear();
    for (const [ws, info] of this.sessions.entries()) {
      const actualColor = this.engine.findSeatByToken(info.token);
      if (actualColor) {
        info.color = actualColor;
        this.socketsByColor.set(actualColor, ws);
      } else {
        this.sessions.delete(ws);
      }
    }
  }

  private broadcastState(): void {
    this.syncSocketColors();
    for (const [color, ws] of this.socketsByColor.entries()) {
      const snapshot = this.engine.getPublicSnapshot(color);
      if (snapshot) {
        this.sendJson(ws, { type: 'state', state: snapshot });
      }
    }
  }

  private broadcastChat(message: ChatMessageRecord): void {
    for (const ws of this.socketsByColor.values()) {
      this.sendJson(ws, { type: 'chat', message });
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
    this.socketsByColor.clear();
  }

  public async alarm(): Promise<void> {
    const result = this.engine.checkDeadlines(Date.now());
    if (result.closeRoom) {
      this.closeAllSockets(1000, result.closeReason ?? 'Room closed.');
    } else if (result.broadcastState) {
      this.broadcastState();
    }
    if (result.deleteStorage) {
      this.engine.state = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.persistAndSchedule();
  }

  public async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/rooms/')) {
      this.engine.checkDeadlines(Date.now());
      if (!this.engine.state || this.engine.state.status === 'closed') {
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

    // Only mark disconnected if this socket is still the active socket for that seat
    if (this.socketsByColor.get(info.color) !== ws) {
      return;
    }
    this.socketsByColor.delete(info.color);

    const res = this.engine.markDisconnected(info.color);
    if (res.broadcastState) {
      this.broadcastState();
    }
    await this.persistAndSchedule();
  }

  private bindSocketToSeat(ws: WebSocket, color: Color, token: string): void {
    const existingWs = this.socketsByColor.get(color);
    if (existingWs && existingWs !== ws) {
      this.sessions.delete(existingWs);
      try {
        existingWs.close(1000, 'Replaced by reconnect');
      } catch {
        // ignore
      }
    }
    this.sessions.set(ws, { color, token });
    this.socketsByColor.set(color, ws);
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
      if (!res.ok || !res.seatColor) {
        this.sendJson(ws, {
          type: 'error',
          code: res.error?.code ?? 'create_failed',
          message: res.error?.message ?? 'Could not create room.',
        });
        return;
      }
      this.bindSocketToSeat(ws, res.seatColor, token);
      await this.persistAndSchedule();
      this.broadcastState();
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
      if (!res.ok || !res.seatColor) {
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
      this.bindSocketToSeat(ws, res.seatColor, token);
      await this.persistAndSchedule();
      this.broadcastState();
      return;
    }

    const session = this.sessions.get(ws);
    if (!session) {
      this.sendJson(ws, { type: 'error', code: 'unauthorized', message: 'Join the room first.' });
      return;
    }

    let res: EngineActionResult;
    switch (type) {
      case 'start_game':
        res = this.engine.handleStartGame(session.color);
        break;
      case 'leave':
        res = this.engine.handleLeaveLobby(session.color);
        this.sessions.delete(ws);
        if (this.socketsByColor.get(session.color) === ws) {
          this.socketsByColor.delete(session.color);
        }
        try {
          ws.close(1000, 'Left room');
        } catch {
          // ignore
        }
        break;
      case 'move':
        res = this.engine.handleMove(session.color, {
          from: parsed.from,
          to: parsed.to,
          promotion: parsed.promotion,
        });
        break;
      case 'resign':
        res = this.engine.handleResign(session.color);
        break;
      case 'offer_draw':
        res = this.engine.handleOfferDraw(session.color);
        break;
      case 'accept_draw':
        res = this.engine.handleRespondDraw(session.color, true);
        break;
      case 'decline_draw':
        res = this.engine.handleRespondDraw(session.color, false);
        break;
      case 'rematch':
        res = this.engine.handleRematch(session.color);
        break;
      case 'chat':
        res = this.engine.handleChat(session.color, { text: parsed.text });
        break;
      case 'sync': {
        this.syncSocketColors();
        const actual = this.engine.findSeatByToken(session.token);
        if (actual) {
          const snap = this.engine.getPublicSnapshot(actual);
          if (snap) {
            this.sendJson(ws, { type: 'state', state: snap });
          }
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
    } else if (res.broadcastState) {
      this.broadcastState();
    }
    if (res.deleteStorage) {
      this.engine.state = null;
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
