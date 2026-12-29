import { notifyStatsUpdated } from '../sync/events.ts';
import type {
  CarromAiDifficulty,
  CarromMatchMode,
  PlayerSide,
} from './carromTypes';

export const CARROM_STATS_STORAGE_KEY = 'playpal_carrom_stats_v1';
const MAX_RECORDED_GAME_IDS = 500;
const MAX_RECENT_MATCHES = 30;

export type CarromStatMode = 'computer' | 'online' | 'local';
export type CarromStatOutcome = 'win' | 'loss' | 'draw';

export interface CarromDifficultyRecord {
  wins: number;
  losses: number;
  draws: number;
}

export interface CarromFormatRecord {
  played: number;
  wins: number;
}

export interface CarromRecentMatch {
  id: string;
  mode: CarromStatMode;
  matchMode: CarromMatchMode;
  result: CarromStatOutcome;
  opponentLabel: string;
  coinsPotted: number;
  queenCovered: boolean;
  aiDifficulty?: CarromAiDifficulty;
  playedAt: number;
}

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
  vsAi: {
    played: number;
    wins: number;
    losses: number;
    draws: number;
    currentStreak: number;
    bestStreak: number;
    coinsPotted: number;
    queensCovered: number;
    byDifficulty: Record<CarromAiDifficulty, CarromDifficultyRecord>;
  };
  online: {
    played: number;
    wins: number;
    losses: number;
    draws: number;
    currentStreak: number;
    bestStreak: number;
    coinsPotted: number;
    queensCovered: number;
  };
  local: {
    played: number;
    whiteWins: number;
    blackWins: number;
    draws: number;
    coinsPotted: number;
    queensCovered: number;
  };
  byMatchMode: Record<CarromMatchMode, CarromFormatRecord>;
  recentMatches: CarromRecentMatch[];
  recordedGameIds: string[];
}

export interface RecordCarromGameInput {
  id: string;
  mode: CarromStatMode;
  matchMode?: CarromMatchMode;
  aiDifficulty?: CarromAiDifficulty;
  opponentLabel?: string;
  playerSide: PlayerSide;
  winner: PlayerSide | 'draw';
  coinsPotted: number;
  queenCovered: boolean;
  playedAt?: number;
  /** True when the local user only watched an online game as a spectator. */
  isSpectator?: boolean;
}

const VALID_DIFFS = new Set<CarromAiDifficulty>(['rookie', 'casual', 'club', 'master']);
const VALID_MATCH_MODES = new Set<CarromMatchMode>(['classic', 'tower']);
const VALID_MODES = new Set<CarromStatMode>(['computer', 'online', 'local']);
const VALID_OUTCOMES = new Set<CarromStatOutcome>(['win', 'loss', 'draw']);

function emptyDifficultyRecord(): CarromDifficultyRecord {
  return { wins: 0, losses: 0, draws: 0 };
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
    vsAi: {
      played: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      currentStreak: 0,
      bestStreak: 0,
      coinsPotted: 0,
      queensCovered: 0,
      byDifficulty: {
        rookie: emptyDifficultyRecord(),
        casual: emptyDifficultyRecord(),
        club: emptyDifficultyRecord(),
        master: emptyDifficultyRecord(),
      },
    },
    online: {
      played: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      currentStreak: 0,
      bestStreak: 0,
      coinsPotted: 0,
      queensCovered: 0,
    },
    local: {
      played: 0,
      whiteWins: 0,
      blackWins: 0,
      draws: 0,
      coinsPotted: 0,
      queensCovered: 0,
    },
    byMatchMode: {
      classic: { played: 0, wins: 0 },
      tower: { played: 0, wins: 0 },
    },
    recentMatches: [],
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

function sanitizeDiffRecord(raw: unknown): CarromDifficultyRecord {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    wins: toNonNegInt(o.wins),
    losses: toNonNegInt(o.losses),
    draws: toNonNegInt(o.draws),
  };
}

function sanitizeFormatRecord(raw: unknown): CarromFormatRecord {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    played: toNonNegInt(o.played),
    wins: toNonNegInt(o.wins),
  };
}

function sanitizeRecentMatch(raw: unknown): CarromRecentMatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id.trim()) return null;
  if (!VALID_MODES.has(o.mode as CarromStatMode)) return null;
  if (!VALID_OUTCOMES.has(o.result as CarromStatOutcome)) return null;
  const matchMode: CarromMatchMode = VALID_MATCH_MODES.has(o.matchMode as CarromMatchMode)
    ? (o.matchMode as CarromMatchMode)
    : 'classic';
  const entry: CarromRecentMatch = {
    id: o.id.trim(),
    mode: o.mode as CarromStatMode,
    matchMode,
    result: o.result as CarromStatOutcome,
    opponentLabel:
      typeof o.opponentLabel === 'string' && o.opponentLabel.trim()
        ? o.opponentLabel.trim().slice(0, 32)
        : 'Opponent',
    coinsPotted: toNonNegInt(o.coinsPotted),
    queenCovered: Boolean(o.queenCovered),
    playedAt: toNonNegInt(o.playedAt),
  };
  if (VALID_DIFFS.has(o.aiDifficulty as CarromAiDifficulty)) {
    entry.aiDifficulty = o.aiDifficulty as CarromAiDifficulty;
  }
  return entry;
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
  const rawAi = (obj.vsAi && typeof obj.vsAi === 'object'
    ? obj.vsAi
    : {}) as Record<string, unknown>;
  const rawAiDiffs = (rawAi.byDifficulty && typeof rawAi.byDifficulty === 'object'
    ? rawAi.byDifficulty
    : {}) as Record<string, unknown>;
  const rawOnline = (obj.online && typeof obj.online === 'object'
    ? obj.online
    : {}) as Record<string, unknown>;
  const rawLocal = (obj.local && typeof obj.local === 'object'
    ? obj.local
    : {}) as Record<string, unknown>;
  const rawFormats = (obj.byMatchMode && typeof obj.byMatchMode === 'object'
    ? obj.byMatchMode
    : {}) as Record<string, unknown>;

  const rawRecent = Array.isArray(obj.recentMatches) ? obj.recentMatches : [];
  const seenMatch = new Set<string>();
  const recentMatches: CarromRecentMatch[] = [];
  for (const item of rawRecent) {
    const clean = sanitizeRecentMatch(item);
    if (!clean || seenMatch.has(clean.id)) continue;
    seenMatch.add(clean.id);
    recentMatches.push(clean);
    if (recentMatches.length >= MAX_RECENT_MATCHES) break;
  }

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
    vsAi: {
      played: toNonNegInt(rawAi.played),
      wins: toNonNegInt(rawAi.wins),
      losses: toNonNegInt(rawAi.losses),
      draws: toNonNegInt(rawAi.draws),
      currentStreak: toNonNegInt(rawAi.currentStreak),
      bestStreak: toNonNegInt(rawAi.bestStreak),
      coinsPotted: toNonNegInt(rawAi.coinsPotted),
      queensCovered: toNonNegInt(rawAi.queensCovered),
      byDifficulty: {
        rookie: sanitizeDiffRecord(rawAiDiffs.rookie),
        casual: sanitizeDiffRecord(rawAiDiffs.casual),
        club: sanitizeDiffRecord(rawAiDiffs.club),
        master: sanitizeDiffRecord(rawAiDiffs.master),
      },
    },
    online: {
      played: toNonNegInt(rawOnline.played),
      wins: toNonNegInt(rawOnline.wins),
      losses: toNonNegInt(rawOnline.losses),
      draws: toNonNegInt(rawOnline.draws),
      currentStreak: toNonNegInt(rawOnline.currentStreak),
      bestStreak: toNonNegInt(rawOnline.bestStreak),
      coinsPotted: toNonNegInt(rawOnline.coinsPotted),
      queensCovered: toNonNegInt(rawOnline.queensCovered),
    },
    local: {
      played: toNonNegInt(rawLocal.played),
      whiteWins: toNonNegInt(rawLocal.whiteWins),
      blackWins: toNonNegInt(rawLocal.blackWins),
      draws: toNonNegInt(rawLocal.draws),
      coinsPotted: toNonNegInt(rawLocal.coinsPotted),
      queensCovered: toNonNegInt(rawLocal.queensCovered),
    },
    byMatchMode: {
      classic: sanitizeFormatRecord(rawFormats.classic),
      tower: sanitizeFormatRecord(rawFormats.tower),
    },
    recentMatches,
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

export function resetCarromStats(storage?: Storage | null): CarromStatsStore {
  const empty = createEmptyCarromStatsStore();
  saveCarromStats(empty, storage);
  notifyStatsUpdated();
  return empty;
}

/**
 * Pure reducer that records a single finished Carrom match into the stats store.
 * Never records spectated games or duplicate game IDs.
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
  const queen = input.queenCovered ? 1 : 0;
  const matchMode: CarromMatchMode = input.matchMode === 'tower' ? 'tower' : 'classic';
  const playedAt =
    typeof input.playedAt === 'number' && Number.isFinite(input.playedAt) && input.playedAt > 0
      ? Math.floor(input.playedAt)
      : Date.now();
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
    queensCovered: current.totals.queensCovered + queen,
  };

  let vsAi = current.vsAi;
  let online = current.online;
  let local = current.local;

  if (input.mode === 'computer') {
    const diff: CarromAiDifficulty =
      input.aiDifficulty && VALID_DIFFS.has(input.aiDifficulty) ? input.aiDifficulty : 'casual';
    const prevDiff = current.vsAi.byDifficulty[diff];
    const nextStreak = outcome === 'win' ? current.vsAi.currentStreak + 1 : 0;
    vsAi = {
      played: current.vsAi.played + 1,
      wins: current.vsAi.wins + (outcome === 'win' ? 1 : 0),
      losses: current.vsAi.losses + (outcome === 'loss' ? 1 : 0),
      draws: current.vsAi.draws + (outcome === 'draw' ? 1 : 0),
      currentStreak: nextStreak,
      bestStreak: Math.max(current.vsAi.bestStreak, nextStreak),
      coinsPotted: current.vsAi.coinsPotted + coins,
      queensCovered: current.vsAi.queensCovered + queen,
      byDifficulty: {
        ...current.vsAi.byDifficulty,
        [diff]: {
          wins: prevDiff.wins + (outcome === 'win' ? 1 : 0),
          losses: prevDiff.losses + (outcome === 'loss' ? 1 : 0),
          draws: prevDiff.draws + (outcome === 'draw' ? 1 : 0),
        },
      },
    };
  } else if (input.mode === 'online') {
    const nextStreak = outcome === 'win' ? current.online.currentStreak + 1 : 0;
    online = {
      played: current.online.played + 1,
      wins: current.online.wins + (outcome === 'win' ? 1 : 0),
      losses: current.online.losses + (outcome === 'loss' ? 1 : 0),
      draws: current.online.draws + (outcome === 'draw' ? 1 : 0),
      currentStreak: nextStreak,
      bestStreak: Math.max(current.online.bestStreak, nextStreak),
      coinsPotted: current.online.coinsPotted + coins,
      queensCovered: current.online.queensCovered + queen,
    };
  } else {
    local = {
      played: current.local.played + 1,
      whiteWins: current.local.whiteWins + (input.winner === 'white' ? 1 : 0),
      blackWins: current.local.blackWins + (input.winner === 'black' ? 1 : 0),
      draws: current.local.draws + (input.winner === 'draw' ? 1 : 0),
      coinsPotted: current.local.coinsPotted + coins,
      queensCovered: current.local.queensCovered + queen,
    };
  }

  const prevFmt = current.byMatchMode[matchMode];
  const byMatchMode: Record<CarromMatchMode, CarromFormatRecord> = {
    ...current.byMatchMode,
    [matchMode]: {
      played: prevFmt.played + 1,
      wins: prevFmt.wins + (outcome === 'win' ? 1 : 0),
    },
  };

  const defaultOpponent =
    input.mode === 'computer'
      ? `Computer (${(input.aiDifficulty ?? 'casual').replace(/^\w/, (c) => c.toUpperCase())})`
      : input.mode === 'online'
        ? 'Online Opponent'
        : 'Local Match';
  const entry: CarromRecentMatch = {
    id: cleanId,
    mode: input.mode,
    matchMode,
    result: outcome,
    opponentLabel: (input.opponentLabel?.trim() || defaultOpponent).slice(0, 32),
    coinsPotted: coins,
    queenCovered: input.queenCovered,
    ...(input.mode === 'computer' && input.aiDifficulty
      ? { aiDifficulty: input.aiDifficulty }
      : {}),
    playedAt,
  };

  const recentMatches = [entry, ...current.recentMatches].slice(0, MAX_RECENT_MATCHES);

  return {
    store: {
      version: 1,
      totals,
      vsAi,
      online,
      local,
      byMatchMode,
      recentMatches,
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
