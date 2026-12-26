import type { SlingPuck, SlingPuckCounts, SlingPuckSide } from './slingPuckTypes';

export const SLINGPUCK_MAX_PLAYERS = 2;
export const SLINGPUCK_MAX_SPECTATORS = 5;
export const SLINGPUCK_CHAT_MAX_LENGTH = 200;
export const SLINGPUCK_CHAT_MAX_HISTORY = 50;
export const SLINGPUCK_DISCONNECT_GRACE_MS = 90_000;
export const SLINGPUCK_COUNTDOWN_STEP_MS = 680;
export const SLINGPUCK_COUNTDOWN_TOTAL_MS = SLINGPUCK_COUNTDOWN_STEP_MS * 3; // 3 - 2 - 1 -> GO!
export const SLINGPUCK_GO_BANNER_MS = 420;
export const SLINGPUCK_AVATAR_URL_PREFIX = 'data:image/jpeg;base64,';
export const SLINGPUCK_AVATAR_URL_MAX_LENGTH = 48_000;
export const SLINGPUCK_PHYSICS_HZ = 60;
export const SLINGPUCK_BROADCAST_HZ = 30;
export const SLINGPUCK_BROADCAST_INTERVAL_MS = 33;
export const SLINGPUCK_DRAG_THROTTLE_MS = 33;

export type SlingPuckSeatRole = 'player' | 'spectator';
export type SlingPuckOnlineStatus = 'waiting' | 'countdown' | 'playing' | 'finished' | 'closed';
export type SlingPuckAssignTarget = 'p1' | 'p2' | 'spectator';

export interface SlingPuckOnlineParticipant {
  id: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  role: SlingPuckSeatRole;
  side: SlingPuckSide | null;
  isHost: boolean;
  joinOrder: number;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface SlingPuckOnlineChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderSide: SlingPuckSide | null;
  fromSpectator: boolean;
  text: string;
  sentAt: number;
}

export interface SlingPuckOnlineRoomNotice {
  id: string;
  text: string;
  kind: 'join' | 'leave' | 'seat' | 'host';
  sentAt: number;
}

export interface SlingPuckOnlineDragState {
  puckId: number;
  side: SlingPuckSide;
  x: number;
  y: number;
  bandArmed: boolean;
}

export interface SlingPuckOnlineShotFx {
  side: SlingPuckSide;
  puckId: number;
  power: number;
  stretch: number;
  x: number;
}

/**
 * Compact flat tuple per puck rounded to 1 decimal place:
 * [id, x, y, vx, vy, side (0 = p1, 1 = p2)]
 */
export type CompactPuckTuple = [
  id: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  side: 0 | 1,
];

/**
 * Tiny ~30 Hz authoritative physics frame broadcast over WebSocket (~300–450 bytes).
 */
export interface SlingPuckCompactFrame {
  t: 'f';
  seq: number;
  ts: number;
  p: CompactPuckTuple[];
  d: [number | null, number | null];
  c: [number, number];
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function encodeCompactFrame(
  seq: number,
  ts: number,
  pucks: ReadonlyArray<SlingPuck>,
  dragP1: number | null,
  dragP2: number | null,
  counts: SlingPuckCounts,
): SlingPuckCompactFrame {
  const p: CompactPuckTuple[] = new Array(pucks.length);
  for (let i = 0; i < pucks.length; i += 1) {
    const pk = pucks[i];
    p[i] = [
      pk.id,
      round1(pk.x),
      round1(pk.y),
      round1(pk.vx),
      round1(pk.vy),
      pk.side === 'p1' ? 0 : 1,
    ];
  }
  return {
    t: 'f',
    seq,
    ts,
    p,
    d: [dragP1, dragP2],
    c: [counts.p1, counts.p2],
  };
}

export interface SlingPuckOnlineGameOver {
  winnerSide: SlingPuckSide;
  loserSide: SlingPuckSide;
  reason: 'cleared' | 'resign' | 'disconnect';
  headline: string;
  detail: string;
  durationMs: number;
  p1Slings: number;
  p2Slings: number;
}

export interface SlingPuckOnlineRoomSnapshot {
  roomCode: string;
  status: SlingPuckOnlineStatus;
  hostId: string;
  participants: SlingPuckOnlineParticipant[];
  yourId: string;
  yourRole: SlingPuckSeatRole;
  yourSide: SlingPuckSide | null;
  isHost: boolean;
  pucks: SlingPuck[];
  counts: SlingPuckCounts;
  drags: SlingPuckOnlineDragState[];
  p1Slings: number;
  p2Slings: number;
  countdownEndsAt: number | null;
  startedAt: number | null;
  finishedAt: number | null;
  gameOver: SlingPuckOnlineGameOver | null;
  rematchReadyIds: string[];
  chat: SlingPuckOnlineChatMessage[];
  gameNumber: number;
  frameSeq: number;
  serverNow: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SEAT_TOKEN_PREFIX = 'playpal.slingpuck.seatToken.';
const LAST_ONLINE_ROOM_KEY = 'playpal.slingpuck.lastOnlineRoom';
const memoryTokens = new Map<string, string>();

export function getSlingPuckWsBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SLINGPUCK_WS_URL
      ? String(import.meta.env.VITE_SLINGPUCK_WS_URL).trim()
      : '';
  return raw.replace(/\/+$/, '');
}

export function hasConfiguredSlingPuckServer(): boolean {
  return Boolean(getSlingPuckWsBaseUrl());
}

export function getSlingPuckHttpBaseUrl(): string {
  const wsBase = getSlingPuckWsBaseUrl();
  if (!wsBase) return '';
  if (wsBase.startsWith('wss://')) return `https://${wsBase.slice(6)}`;
  if (wsBase.startsWith('ws://')) return `http://${wsBase.slice(5)}`;
  return wsBase;
}

export function sanitizeSlingPuckRoomCode(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 12) return '';
  return cleaned;
}

export function generateSlingPuckRoomCode(length = 6): string {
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

export function getOrCreateSlingPuckSeatToken(roomCode: string): string {
  const clean = sanitizeSlingPuckRoomCode(roomCode);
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

export function hasSavedSlingPuckSeatToken(roomCode: string): boolean {
  const clean = sanitizeSlingPuckRoomCode(roomCode);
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

export function saveLastOnlineSlingPuckRoom(roomCode: string): void {
  const clean = sanitizeSlingPuckRoomCode(roomCode);
  if (!clean) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LAST_ONLINE_ROOM_KEY, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearLastOnlineSlingPuckRoom(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LAST_ONLINE_ROOM_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getSlingPuckInviteUrl(roomCode: string): string {
  const clean = sanitizeSlingPuckRoomCode(roomCode);
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://playpal.app';
  return `${origin}/slingpuck?room=${encodeURIComponent(clean)}`;
}

export function getSlingPuckRoomCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return sanitizeSlingPuckRoomCode(params.get('room') ?? params.get('game'));
}

export interface SlingPuckRoomProbeResult {
  exists: boolean;
  unreachable?: boolean;
  localFallback?: boolean;
  status?: SlingPuckOnlineStatus;
  players?: number;
  maxPlayers?: number;
  spectators?: number;
  maxSpectators?: number;
  canJoin?: boolean;
  full?: boolean;
}

export async function probeSlingPuckRoom(
  roomCode: string,
  timeoutMs = 2500,
): Promise<SlingPuckRoomProbeResult> {
  const clean = sanitizeSlingPuckRoomCode(roomCode);
  if (!clean) return { exists: false };

  const httpBase = getSlingPuckHttpBaseUrl();
  if (!httpBase) {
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
    const data = (await res.json()) as Partial<SlingPuckRoomProbeResult>;
    return {
      exists: Boolean(data.exists),
      status: data.status,
      players: typeof data.players === 'number' ? data.players : undefined,
      maxPlayers: typeof data.maxPlayers === 'number' ? data.maxPlayers : undefined,
      spectators: typeof data.spectators === 'number' ? data.spectators : undefined,
      maxSpectators: typeof data.maxSpectators === 'number' ? data.maxSpectators : undefined,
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

export function formatSlingPuckOnlineError(code: string, fallback?: string): string {
  switch (code) {
    case 'room_not_found':
      return 'Room is no longer available.';
    case 'room_full':
      return 'Room is full.';
    case 'server_unreachable':
      return 'Could not reach the Sling Puck server. Please try again.';
    case 'room_closed':
      return fallback || 'Room is no longer available.';
    case 'not_host':
      return 'Only the host can do that.';
    case 'not_waiting':
      return 'That can only be changed in the lobby.';
    case 'spectator_not_allowed':
      return fallback || 'Spectators can watch and chat only.';
    case 'incomplete_players':
      return fallback || 'Need both players seated before starting.';
    case 'replaced':
      return 'This room was opened in another tab or window.';
    default:
      return fallback || 'Something went wrong. Please try again.';
  }
}
