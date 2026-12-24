export type FlappyRoomKind = 'duel' | 'royale';
export type FlappyRoomMode = 'standard' | 'last_bird' | 'time_attack' | 'squeeze' | 'turbo' | 'surprise';
export type FlappyMapId = 'day' | 'night' | 'cycle' | 'rain' | 'snow' | 'storm' | 'gold';
export type FlappyRoomStatus = 'waiting' | 'playing' | 'finished';
export type FlappyBirdColor = 'yellow' | 'blue' | 'red';

export const FLAPPY_MODES: Array<{ id: FlappyRoomMode; label: string; description: string }> = [
  { id: 'standard', label: 'Standard', description: 'Classic race. Highest score wins.' },
  { id: 'last_bird', label: 'Last Bird', description: 'Speeds up as you go. Last one flying wins.' },
  { id: 'time_attack', label: 'Time Attack', description: '60 seconds. Crash and you restart; your best run counts.' },
  { id: 'squeeze', label: 'Squeeze', description: 'Gaps shrink with every pipe, down to a fair minimum.' },
  { id: 'turbo', label: 'Turbo', description: 'Much faster from the first pipe.' },
  { id: 'surprise', label: 'Surprise', description: 'A new twist every 5 pipes, the same for everyone.' },
];

export const FLAPPY_MAPS: Array<{
  id: FlappyMapId;
  label: string;
  sky: 'day' | 'night' | 'auto';
  weather: 'clear' | 'rain' | 'snow' | 'storm';
  pipes: 'green' | 'red' | 'gold';
}> = [
  { id: 'day', label: 'Sunny day', sky: 'day', weather: 'clear', pipes: 'green' },
  { id: 'night', label: 'Night city', sky: 'night', weather: 'clear', pipes: 'green' },
  { id: 'cycle', label: 'Day to night', sky: 'auto', weather: 'clear', pipes: 'green' },
  { id: 'rain', label: 'Rainy day', sky: 'day', weather: 'rain', pipes: 'green' },
  { id: 'snow', label: 'Snowfall', sky: 'night', weather: 'snow', pipes: 'green' },
  { id: 'storm', label: 'Storm', sky: 'night', weather: 'storm', pipes: 'red' },
  { id: 'gold', label: 'Golden pipes', sky: 'day', weather: 'clear', pipes: 'gold' },
];

export const FLAPPY_ROOM_CAPACITY: Record<FlappyRoomKind, number> = { duel: 2, royale: 20 };
export const FLAPPY_MAX_SPECTATORS = 5;
export const FLAPPY_COUNTDOWN_MS = 4_500;
export const FLAPPY_TIME_ATTACK_MS = 60_000;
export const FLAPPY_DISCONNECT_GRACE_MS = 90_000;
export const FLAPPY_CHAT_MAX_LENGTH = 140;
export const FLAPPY_PREVIEW_INTERVAL_MS = 100;

export interface FlappyBirdPreview {
  y: number;
  vy: number;
  angle: number;
  score: number;
  alive: boolean;
  /** Simulation tick of the sender's current run. */
  tick: number;
  gameNumber: number;
}

export interface FlappyPlayerInfo {
  id: string;
  name: string;
  avatarId?: string;
  birdColor: FlappyBirdColor;
  isHost: boolean;
  connected: boolean;
  alive: boolean;
  score: number;
}

export interface FlappySpectatorInfo {
  id: string;
  name: string;
  avatarId?: string;
  birdColor: FlappyBirdColor;
  connected: boolean;
}

export interface FlappyResult {
  id: string;
  name: string;
  birdColor: FlappyBirdColor;
  place: number;
  score: number;
  survivalMs: number;
}

export interface FlappyChatMessage {
  id: string;
  name: string;
  text: string;
}

export interface FlappyRoomSnapshot {
  roomCode: string;
  status: FlappyRoomStatus;
  kind: FlappyRoomKind;
  mode: FlappyRoomMode;
  map: FlappyMapId;
  players: FlappyPlayerInfo[];
  spectators: FlappySpectatorInfo[];
  spectatorCount: number;
  chat: FlappyChatMessage[];
  seed: number;
  gameNumber: number;
  startedAt: number | null;
  results: FlappyResult[] | null;
  rematchReadyIds: string[];
  yourId: string;
  isSpectator: boolean;
  isHost: boolean;
  serverNow: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateFlappyRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export function sanitizeFlappyRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const code = raw.trim().toUpperCase();
  return /^[A-Z0-9]{6}$/.test(code) ? code : '';
}

/** Empty string means online rooms are switched off in this build. */
export function getFlappyWsBaseUrl(): string {
  const raw = String(import.meta.env?.VITE_FLAPPY_WS_URL ?? '').trim().replace(/\/+$/, '');
  return raw.replace(/^http/i, 'ws');
}

export function getFlappyHttpBaseUrl(): string {
  const wsBase = getFlappyWsBaseUrl();
  if (!wsBase) return '';
  if (wsBase.startsWith('wss://')) return `https://${wsBase.slice(6)}`;
  if (wsBase.startsWith('ws://')) return `http://${wsBase.slice(5)}`;
  return wsBase;
}

export function getFlappyRoomCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return sanitizeFlappyRoomCode(params.get('room') ?? params.get('game'));
}

export interface FlappyRoomProbeResult {
  exists: boolean;
  unreachable?: boolean;
  unconfigured?: boolean;
}

export async function probeFlappyRoom(
  roomCode: string,
  timeoutMs = 2500,
): Promise<FlappyRoomProbeResult> {
  const clean = sanitizeFlappyRoomCode(roomCode);
  if (!clean) return { exists: false };

  const httpBase = getFlappyHttpBaseUrl();
  if (!httpBase) {
    return { exists: false, unconfigured: true };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch(`${httpBase}/api/rooms/${encodeURIComponent(clean)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!res.ok) {
      return { exists: false };
    }
    const data = (await res.json()) as Partial<FlappyRoomProbeResult>;
    return { exists: Boolean(data.exists) };
  } catch {
    return { exists: false, unreachable: true };
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}
