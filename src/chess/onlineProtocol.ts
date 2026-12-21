import type { Color, Square } from 'chess.js';
import type { TimeControlId } from './timeControl';

export const DEFAULT_CHESS_WS_URL = 'wss://playpal-chess-rooms.nigakola69.workers.dev';
export const ONLINE_CHAT_MAX_LENGTH = 200;
export const ONLINE_CHAT_MAX_HISTORY = 50;
export const ONLINE_DISCONNECT_GRACE_MS = 90_000;
export const ONLINE_MAX_SPECTATORS = 3;

export type OnlineRoomStatus = 'waiting' | 'playing' | 'finished' | 'closed';
export type OnlineRole = Color | 'spectator';

export interface OnlineSeatInfo {
  color: Color;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  isHost?: boolean;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface OnlineSpectatorInfo {
  id: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface OnlineChatMessage {
  id: string;
  fromColor: Color | null;
  fromSpectator?: boolean;
  senderName: string;
  text: string;
  sentAt: number;
}

export interface OnlineRoomNotice {
  id: string;
  text: string;
  kind: 'join' | 'leave' | 'swap' | 'host';
  sentAt: number;
}

export interface OnlineStoredMove {
  from: Square;
  to: Square;
  promotion?: 'q' | 'r' | 'b' | 'n';
  san: string;
}

export interface OnlineGameOver {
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

export interface OnlineRoomSnapshot {
  roomCode: string;
  status: OnlineRoomStatus;
  timeControlId: TimeControlId;
  hostColor?: Color;
  seats: {
    w: OnlineSeatInfo | null;
    b: OnlineSeatInfo | null;
  };
  spectators?: OnlineSpectatorInfo[];
  yourRole?: OnlineRole;
  yourColor: Color | null;
  yourSpectatorId?: string | null;
  moves: OnlineStoredMove[];
  fen: string;
  turn: Color;
  clocksMs: { w: number; b: number };
  turnStartedAt: number | null;
  gameOver: OnlineGameOver | null;
  drawOfferFrom: Color | null;
  rematchAccepted: Color[];
  chat: OnlineChatMessage[];
  gameNumber: number;
  startedAt: number | null;
  finishedAt: number | null;
  serverNow: number;
}

export type OnlineErrorCode =
  | 'room_not_found'
  | 'room_full'
  | 'server_unreachable'
  | 'room_closed'
  | 'wrong_turn'
  | 'illegal_move'
  | 'time_expired'
  | 'invalid_token'
  | 'rate_limited'
  | 'empty_chat'
  | string;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SEAT_TOKEN_PREFIX = 'playpal.chess.seatToken.';
const LAST_ONLINE_ROOM_KEY = 'playpal.chess.lastOnlineRoom';

const memoryTokens = new Map<string, string>();

export function getChessWsBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_CHESS_WS_URL
      ? String(import.meta.env.VITE_CHESS_WS_URL).trim()
      : '';
  const base = raw || DEFAULT_CHESS_WS_URL;
  return base.replace(/\/+$/, '');
}

export function getChessHttpBaseUrl(): string {
  const wsBase = getChessWsBaseUrl();
  if (wsBase.startsWith('wss://')) return `https://${wsBase.slice(6)}`;
  if (wsBase.startsWith('ws://')) return `http://${wsBase.slice(5)}`;
  return wsBase;
}

export function sanitizeChessRoomCode(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 12) return '';
  return cleaned;
}

export function generateChessRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function generateSecretToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getOrCreateSeatToken(roomCode: string): string {
  const clean = sanitizeChessRoomCode(roomCode);
  if (!clean) return generateSecretToken();
  const key = `${SEAT_TOKEN_PREFIX}${clean}`;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(key);
      if (existing && existing.length >= 16) {
        memoryTokens.set(clean, existing);
        return existing;
      }
      const created = generateSecretToken();
      window.localStorage.setItem(key, created);
      memoryTokens.set(clean, created);
      return created;
    }
  } catch {
    // Fall back to in-memory map if localStorage is unavailable
  }

  const cached = memoryTokens.get(clean);
  if (cached) return cached;
  const created = generateSecretToken();
  memoryTokens.set(clean, created);
  return created;
}

export function saveLastOnlineRoom(roomCode: string): void {
  const clean = sanitizeChessRoomCode(roomCode);
  if (!clean) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LAST_ONLINE_ROOM_KEY, clean);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearLastOnlineRoom(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LAST_ONLINE_ROOM_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getChessInviteUrl(roomCode: string): string {
  const clean = sanitizeChessRoomCode(roomCode);
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://playpal.app';
  return `${origin}/chess?game=${encodeURIComponent(clean)}`;
}

export function getGameCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return sanitizeChessRoomCode(params.get('game'));
}

export function hasSavedSeatToken(roomCode: string): boolean {
  const clean = sanitizeChessRoomCode(roomCode);
  if (!clean) return false;
  if (memoryTokens.has(clean)) return true;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(`${SEAT_TOKEN_PREFIX}${clean}`);
      return Boolean(existing && existing.length >= 16);
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

export interface ChessRoomProbeResult {
  exists: boolean;
  unreachable?: boolean;
  status?: OnlineRoomStatus;
  players?: number;
  spectators?: number;
  maxSpectators?: number;
  timeControlId?: TimeControlId;
  canJoin?: boolean;
  full?: boolean;
}

export async function probeChessRoom(
  roomCode: string,
  timeoutMs = 2500,
): Promise<ChessRoomProbeResult> {
  const clean = sanitizeChessRoomCode(roomCode);
  if (!clean) return { exists: false };

  const httpBase = getChessHttpBaseUrl();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? window.setTimeout(() => controller.abort(), timeoutMs)
    : null;

  try {
    const res = await fetch(`${httpBase}/api/rooms/${encodeURIComponent(clean)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!res.ok) {
      return { exists: false };
    }
    const data = (await res.json()) as Partial<ChessRoomProbeResult>;
    return {
      exists: Boolean(data.exists),
      status: data.status,
      players: typeof data.players === 'number' ? data.players : undefined,
      spectators: typeof data.spectators === 'number' ? data.spectators : undefined,
      maxSpectators: typeof data.maxSpectators === 'number' ? data.maxSpectators : undefined,
      timeControlId: data.timeControlId,
      canJoin: typeof data.canJoin === 'boolean' ? data.canJoin : undefined,
      full: typeof data.full === 'boolean' ? data.full : undefined,
    };
  } catch {
    return { exists: false, unreachable: true };
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

export function formatOnlineErrorMessage(code: string, fallback?: string): string {
  switch (code) {
    case 'room_not_found':
      return 'Room not found. Check the invite code and try again.';
    case 'room_full':
      return 'Room is full.';
    case 'server_unreachable':
      return 'Could not reach the chess server. Please try again.';
    case 'room_closed':
      return fallback || 'This room has been closed.';
    default:
      return fallback || 'Something went wrong. Please try again.';
  }
}
