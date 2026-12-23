import { notifyStatsUpdated } from '../sync/events.ts';
import type { PlayerSide } from './carromTypes';

export const CARROM_STATS_STORAGE_KEY = 'playpal_carrom_stats_v1';
const MAX_RECORDED_GAME_IDS = 500;

export type CarromStatMode = 'computer' | 'online' | 'local';
export type CarromStatOutcome = 'win' | 'loss' | 'draw';

export interface CarromStatsTotals {
  played: number;
  vsAi: number;
  online: number;
  local: number;
  wins: number;
  losses: number;
  draws: number;
  coinsPotted: number;
  queensCovered: number;
}

export interface CarromStatsStore {
  version: 1;
  totals: CarromStatsTotals;
  recordedGameIds: string[];
}

export interface RecordCarromGameInput {
  id: string;
  mode: CarromStatMode;
  playerSide: PlayerSide;
  winner: PlayerSide | 'draw';
  coinsPotted: number;
  queenCovered: boolean;
  /** True when the local user only watched an online game as a spectator. */
  isSpectator?: boolean;
}

export function createEmptyCarromStatsStore(): CarromStatsStore {
  return {
    version: 1,
    totals: {
      played: 0,
      vsAi: 0,
      online: 0,
      local: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      coinsPotted: 0,
      queensCovered: 0,
    },
    recordedGameIds: [],
  };
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage disabled / inaccessible
  }
  return null;
}

function toNonNegInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

export function getCarromOutcomeForSide(
  winner: PlayerSide | 'draw',
  playerSide: PlayerSide,
): CarromStatOutcome {
  if (winner === 'draw') return 'draw';
  return winner === playerSide ? 'win' : 'loss';
}

export function sanitizeCarromStatsStore(raw: unknown): CarromStatsStore {
  const empty = createEmptyCarromStatsStore();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;
  const t = (obj.totals && typeof obj.totals === 'object'
    ? obj.totals
    : {}) as Record<string, unknown>;

  const rawIds = Array.isArray(obj.recordedGameIds) ? obj.recordedGameIds : [];
  const seen = new Set<string>();
  const recordedGameIds: string[] = [];
  for (const item of rawIds) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    recordedGameIds.push(trimmed);
  }
  const cappedIds =
    recordedGameIds.length > MAX_RECORDED_GAME_IDS
      ? recordedGameIds.slice(recordedGameIds.length - MAX_RECORDED_GAME_IDS)
      : recordedGameIds;

  return {
    version: 1,
    totals: {
      played: toNonNegInt(t.played),
      vsAi: toNonNegInt(t.vsAi),
      online: toNonNegInt(t.online),
      local: toNonNegInt(t.local),
      wins: toNonNegInt(t.wins),
      losses: toNonNegInt(t.losses),
      draws: toNonNegInt(t.draws),
      coinsPotted: toNonNegInt(t.coinsPotted),
      queensCovered: toNonNegInt(t.queensCovered),
    },
    recordedGameIds: cappedIds,
  };
}

export function loadCarromStats(storage?: Storage | null): CarromStatsStore {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (!target) return createEmptyCarromStatsStore();
  try {
    const raw = target.getItem(CARROM_STATS_STORAGE_KEY);
    if (!raw) return createEmptyCarromStatsStore();
    return sanitizeCarromStatsStore(JSON.parse(raw));
  } catch {
    return createEmptyCarromStatsStore();
  }
}

export function saveCarromStats(store: CarromStatsStore, storage?: Storage | null): boolean {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (!target) return false;
  try {
    target.setItem(CARROM_STATS_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    // Storage quota exceeded or blocked
    return false;
  }
}

/**
 * Pure reducer that records a single finished Carrom match into the stats store.
 * Never records spectated games or duplicate game IDs.
 * Stores lifetime totals only (no replays or shot history).
 */
export function applyCarromGameToStats(
  current: CarromStatsStore,
  input: RecordCarromGameInput,
): { store: CarromStatsStore; recorded: boolean } {
  const cleanId = input.id.trim();
  if (!cleanId || input.isSpectator) {
    return { store: current, recorded: false };
  }
  if (current.recordedGameIds.includes(cleanId)) {
    return { store: current, recorded: false };
  }

  const outcome = getCarromOutcomeForSide(input.winner, input.playerSide);
  const coins = toNonNegInt(input.coinsPotted);
  const nextIds = [...current.recordedGameIds, cleanId];
  const cappedIds =
    nextIds.length > MAX_RECORDED_GAME_IDS
      ? nextIds.slice(nextIds.length - MAX_RECORDED_GAME_IDS)
      : nextIds;

  const totals: CarromStatsTotals = {
    played: current.totals.played + 1,
    vsAi: current.totals.vsAi + (input.mode === 'computer' ? 1 : 0),
    online: current.totals.online + (input.mode === 'online' ? 1 : 0),
    local: current.totals.local + (input.mode === 'local' ? 1 : 0),
    wins: current.totals.wins + (outcome === 'win' ? 1 : 0),
    losses: current.totals.losses + (outcome === 'loss' ? 1 : 0),
    draws: current.totals.draws + (outcome === 'draw' ? 1 : 0),
    coinsPotted: current.totals.coinsPotted + coins,
    queensCovered: current.totals.queensCovered + (input.queenCovered ? 1 : 0),
  };

  return {
    store: {
      version: 1,
      totals,
      recordedGameIds: cappedIds,
    },
    recorded: true,
  };
}

export function recordCarromGame(
  input: RecordCarromGameInput,
  storage?: Storage | null,
): { store: CarromStatsStore; recorded: boolean } {
  const current = loadCarromStats(storage);
  const result = applyCarromGameToStats(current, input);
  if (result.recorded) {
    saveCarromStats(result.store, storage);
    notifyStatsUpdated();
  }
  return result;
}
