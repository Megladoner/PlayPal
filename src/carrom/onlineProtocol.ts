import type {
  CarromGameState,
  CarromMatchMode,
  CarromPiece,
  PlayerSide,
} from './carromTypes';

export const CARROM_CHAT_MAX_LENGTH = 200;
export const CARROM_CHAT_MAX_HISTORY = 50;
export const CARROM_DISCONNECT_GRACE_MS = 90_000;
export const CARROM_MAX_SPECTATORS = 3;
export const CARROM_AVATAR_URL_PREFIX = 'data:image/jpeg;base64,';
export const CARROM_AVATAR_URL_MAX_LENGTH = 48_000;

export type CarromOnlineRoomStatus = 'waiting' | 'playing' | 'finished' | 'closed';
export type CarromOnlineRole = PlayerSide | 'spectator';

export interface CarromOnlineSeatInfo {
  side: PlayerSide;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  isHost: boolean;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface CarromOnlineSpectatorInfo {
  id: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface CarromOnlineChatMessage {
  id: string;
  fromSide: PlayerSide | null;
  fromSpectator?: boolean;
  senderName: string;
  text: string;
  sentAt: number;
}

export interface CarromOnlineRoomNotice {
  id: string;
  text: string;
  kind: 'join' | 'leave' | 'swap' | 'host';
  sentAt: number;
}

export interface CarromOnlineShotEvent {
  seq: number;
  shooterSide: PlayerSide;
  strikerX: number;
  angleRad: number;
  power: number;
  prePieces: CarromPiece[];
  shotAt: number;
}

export interface CarromOnlineStrikerPreview {
  side: PlayerSide;
  strikerX: number;
  aiming: boolean;
  angleRad: number | null;
  power: number | null;
}

export interface CarromOnlineGameOver {
  winner: PlayerSide | 'draw';
  reason: 'cleared' | 'points' | 'resign' | 'disconnect';
  subtitle: string;
}

export interface CarromOnlineRoomSnapshot {
  roomCode: string;
  status: CarromOnlineRoomStatus;
  matchMode: CarromMatchMode;
  hostSide: PlayerSide;
  seats: {
    white: CarromOnlineSeatInfo | null;
    black: CarromOnlineSeatInfo | null;
  };
  spectators: CarromOnlineSpectatorInfo[];
  yourRole: CarromOnlineRole;
  yourSide: PlayerSide | null;
  yourSpectatorId: string | null;
  gameState: CarromGameState;
  lastShot: CarromOnlineShotEvent | null;
  gameOver: CarromOnlineGameOver | null;
  rematchAccepted: PlayerSide[];
  chat: CarromOnlineChatMessage[];
  gameNumber: number;
  startedAt: number | null;
  finishedAt: number | null;
  serverNow: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SEAT_TOKEN_PREFIX = 'playpal.carrom.seatToken.';
const LAST_ONLINE_ROOM_KEY = 'playpal.carrom.lastOnlineRoom';
const memoryTokens = new Map<string, string>();

export function getCarromWsBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_CARROM_WS_URL
      ? String(import.meta.env.VITE_CARROM_WS_URL).trim()
      : '';
  return raw.replace(/\/+$/, '');
}

export function hasConfiguredCarromServer(): boolean {
  return Boolean(getCarromWsBaseUrl());
}

export function getCarromHttpBaseUrl(): string {
  const wsBase = getCarromWsBaseUrl();
  if (!wsBase) return '';
  if (wsBase.startsWith('wss://')) return `https://${wsBase.slice(6)}`;
  if (wsBase.startsWith('ws://')) return `http://${wsBase.slice(5)}`;
  return wsBase;
}

export function sanitizeCarromRoomCode(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 12) return '';
  return cleaned;
}

export function generateCarromRoomCode(length = 6): string {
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

export function getOrCreateCarromSeatToken(roomCode: string): string {
  const clean = sanitizeCarromRoomCode(roomCode);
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
    // Fall back to memory map when localStorage is unavailable
  }

  const cached = memoryTokens.get(clean);
  if (cached) return cached;
  const created = generateSecretToken();
  memoryTokens.set(clean, created);
  return created;
}

export function hasSavedCarromSeatToken(roomCode: string): boolean {
  const clean = sanitizeCarromRoomCode(roomCode);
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

export function saveLastOnlineCarromRoom(roomCode: string): void {
  const clean = sanitizeCarromRoomCode(roomCode);
  if (!clean) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LAST_ONLINE_ROOM_KEY, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearLastOnlineCarromRoom(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LAST_ONLINE_ROOM_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getCarromInviteUrl(roomCode: string): string {
  const clean = sanitizeCarromRoomCode(roomCode);
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://playpal.app';
  return `${origin}/carrom?room=${encodeURIComponent(clean)}`;
}

export function getCarromRoomCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return sanitizeCarromRoomCode(params.get('room') ?? params.get('game'));
}

export interface CarromRoomProbeResult {
  exists: boolean;
  unreachable?: boolean;
  localFallback?: boolean;
  status?: CarromOnlineRoomStatus;
  players?: number;
  spectators?: number;
  maxSpectators?: number;
  matchMode?: CarromMatchMode;
  canJoin?: boolean;
  full?: boolean;
}

export async function probeCarromRoom(
  roomCode: string,
  timeoutMs = 2500,
): Promise<CarromRoomProbeResult> {
  const clean = sanitizeCarromRoomCode(roomCode);
  if (!clean) return { exists: false };

  const httpBase = getCarromHttpBaseUrl();
  if (!httpBase) {
    // Same-browser BroadcastChannel fallback handles room resolution client-side
    return { exists: true, canJoin: true, localFallback: true };
  }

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
    const data = (await res.json()) as Partial<CarromRoomProbeResult>;
    return {
      exists: Boolean(data.exists),
      status: data.status,
      players: typeof data.players === 'number' ? data.players : undefined,
      spectators: typeof data.spectators === 'number' ? data.spectators : undefined,
      maxSpectators: typeof data.maxSpectators === 'number' ? data.maxSpectators : undefined,
      matchMode: data.matchMode,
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

export function formatCarromOnlineError(code: string, fallback?: string): string {
  switch (code) {
    case 'room_not_found':
      return 'Room not found. Check the invite code and try again.';
    case 'room_full':
      return 'Room is full.';
    case 'server_unreachable':
      return 'Could not reach the carrom server. Please try again.';
    case 'room_closed':
      return fallback || 'This room has been closed.';
    case 'spectator_not_allowed':
      return fallback || 'Spectators can only chat during this match.';
    case 'wrong_turn':
      return "It's not your turn.";
    case 'obstructed_striker':
      return 'Striker overlaps another coin.';
    default:
      return fallback || 'Something went wrong. Please try again.';
  }
}
