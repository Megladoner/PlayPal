import type {
  PoolBall,
  PoolEndReason,
  PoolGameState,
  PoolPlayerId,
} from './poolTypes';

export const POOL_CHAT_MAX_LENGTH = 200;
export const POOL_CHAT_MAX_HISTORY = 50;
export const POOL_DISCONNECT_GRACE_MS = 90_000;
export const POOL_MAX_SPECTATORS = 5;
export const POOL_AVATAR_URL_PREFIX = 'data:image/jpeg;base64,';
export const POOL_AVATAR_URL_MAX_LENGTH = 48_000;

export type PoolMatchMode = '1v1' | '2v1' | '2v2';
export type PoolTeam = 0 | 1; // 0 = Team A (p1), 1 = Team B (p2)
export type PoolSeatRole = 'player' | 'spectator';
export type PoolOnlineRoomStatus = 'waiting' | 'playing' | 'finished' | 'closed';
export type PoolAssignTarget = 'teamA' | 'teamB' | 'spectator';

export const POOL_TEAM_CAPACITY: Readonly<Record<PoolMatchMode, readonly [number, number]>> = {
  '1v1': [1, 1],
  '2v1': [2, 1],
  '2v2': [2, 2],
};

export const POOL_MODE_LABELS: Readonly<Record<PoolMatchMode, string>> = {
  '1v1': '1v1',
  '2v1': '2v1',
  '2v2': '2v2',
};

export function getPoolMaxPlayers(mode: PoolMatchMode): number {
  const [a, b] = POOL_TEAM_CAPACITY[mode];
  return a + b;
}

export function isValidPoolMatchMode(raw: unknown): raw is PoolMatchMode {
  return raw === '1v1' || raw === '2v1' || raw === '2v2';
}

export function teamToPlayerId(team: PoolTeam): PoolPlayerId {
  return team === 0 ? 'p1' : 'p2';
}

export function playerIdToTeam(playerId: PoolPlayerId): PoolTeam {
  return playerId === 'p1' ? 0 : 1;
}

export interface PoolOnlineParticipant {
  id: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  role: PoolSeatRole;
  team: PoolTeam | null;
  seatIndex: number | null;
  isHost: boolean;
  joinOrder: number;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface PoolOnlineChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderTeam: PoolTeam | null;
  fromSpectator: boolean;
  text: string;
  sentAt: number;
}

export interface PoolOnlineRoomNotice {
  id: string;
  text: string;
  kind: 'join' | 'leave' | 'seat' | 'mode' | 'host';
  sentAt: number;
}

export interface PoolOnlineShotEvent {
  seq: number;
  shooterId: string;
  shooterTeam: PoolTeam;
  shooterName: string;
  cueX: number;
  cueY: number;
  angle: number;
  power: number;
  preBalls: PoolBall[];
  shotAt: number;
}

export interface PoolOnlineAimPreview {
  shooterId: string;
  team: PoolTeam;
  cueX: number;
  cueY: number;
  angle: number;
  power: number | null;
  ballInHand: boolean;
}

export interface PoolOnlineGameOver {
  winnerTeam: PoolTeam;
  loserTeam: PoolTeam;
  reason: PoolEndReason | 'disconnect';
  headline: string;
  detail: string;
}

export interface PoolOnlineRoomSnapshot {
  roomCode: string;
  status: PoolOnlineRoomStatus;
  matchMode: PoolMatchMode;
  hostId: string;
  participants: PoolOnlineParticipant[];
  teamShooterIndex: [number, number];
  activeShooterId: string | null;
  activeTeam: PoolTeam;
  yourId: string;
  yourRole: PoolSeatRole;
  yourTeam: PoolTeam | null;
  isHost: boolean;
  gameState: PoolGameState;
  lastShot: PoolOnlineShotEvent | null;
  gameOver: PoolOnlineGameOver | null;
  rematchReadyIds: string[];
  chat: PoolOnlineChatMessage[];
  gameNumber: number;
  startedAt: number | null;
  finishedAt: number | null;
  serverNow: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SEAT_TOKEN_PREFIX = 'playpal.pool.seatToken.';
const LAST_ONLINE_ROOM_KEY = 'playpal.pool.lastOnlineRoom';
const memoryTokens = new Map<string, string>();

export function getPoolWsBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_POOL_WS_URL
      ? String(import.meta.env.VITE_POOL_WS_URL).trim()
      : '';
  return raw.replace(/\/+$/, '');
}

export function hasConfiguredPoolServer(): boolean {
  return Boolean(getPoolWsBaseUrl());
}

export function getPoolHttpBaseUrl(): string {
  const wsBase = getPoolWsBaseUrl();
  if (!wsBase) return '';
  if (wsBase.startsWith('wss://')) return `https://${wsBase.slice(6)}`;
  if (wsBase.startsWith('ws://')) return `http://${wsBase.slice(5)}`;
  return wsBase;
}

export function sanitizePoolRoomCode(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 12) return '';
  return cleaned;
}

export function generatePoolRoomCode(length = 6): string {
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

export function getOrCreatePoolSeatToken(roomCode: string): string {
  const clean = sanitizePoolRoomCode(roomCode);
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

export function hasSavedPoolSeatToken(roomCode: string): boolean {
  const clean = sanitizePoolRoomCode(roomCode);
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

export function saveLastOnlinePoolRoom(roomCode: string): void {
  const clean = sanitizePoolRoomCode(roomCode);
  if (!clean) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LAST_ONLINE_ROOM_KEY, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearLastOnlinePoolRoom(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LAST_ONLINE_ROOM_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getPoolInviteUrl(roomCode: string): string {
  const clean = sanitizePoolRoomCode(roomCode);
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://playpal.app';
  return `${origin}/pool?room=${encodeURIComponent(clean)}`;
}

export function getPoolRoomCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return sanitizePoolRoomCode(params.get('room') ?? params.get('game'));
}

export interface PoolRoomProbeResult {
  exists: boolean;
  unreachable?: boolean;
  localFallback?: boolean;
  status?: PoolOnlineRoomStatus;
  matchMode?: PoolMatchMode;
  players?: number;
  maxPlayers?: number;
  spectators?: number;
  maxSpectators?: number;
  canJoin?: boolean;
  full?: boolean;
}

export async function probePoolRoom(
  roomCode: string,
  timeoutMs = 2500,
): Promise<PoolRoomProbeResult> {
  const clean = sanitizePoolRoomCode(roomCode);
  if (!clean) return { exists: false };

  const httpBase = getPoolHttpBaseUrl();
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
    const data = (await res.json()) as Partial<PoolRoomProbeResult>;
    return {
      exists: Boolean(data.exists),
      status: data.status,
      matchMode: isValidPoolMatchMode(data.matchMode) ? data.matchMode : undefined,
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

export function formatPoolOnlineError(code: string, fallback?: string): string {
  switch (code) {
    case 'room_not_found':
      return 'Room is no longer available.';
    case 'room_full':
      return 'Room is full.';
    case 'server_unreachable':
      return 'Could not reach the pool server. Please try again.';
    case 'room_closed':
      return fallback || 'Room is no longer available.';
    case 'not_host':
      return 'Only the host can do that.';
    case 'not_waiting':
      return 'That can only be changed in the lobby.';
    case 'spectator_not_allowed':
      return fallback || 'Spectators can watch and chat only.';
    case 'wrong_turn':
      return "It's not your turn.";
    case 'invalid_placement':
      return 'Cue ball cannot be placed there.';
    case 'invalid_shot':
      return 'Invalid shot.';
    case 'incomplete_teams':
      return fallback || 'Fill all team seats for the selected mode before starting.';
    default:
      return fallback || 'Something went wrong. Please try again.';
  }
}
