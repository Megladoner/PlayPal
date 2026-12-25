import { notifyStatsUpdated } from '../sync/events.ts';
import type { PoolAiDifficulty, PoolGameMode } from './poolTypes';

export const POOL_STATS_STORAGE_KEY = 'playpal_pool_stats_v1';
const MAX_RECENT_MATCHES = 12;
const MAX_RECORDED_MATCH_IDS = 500;

export interface PoolDifficultyRecord {
  wins: number;
  losses: number;
}

export interface PoolRecentMatch {
  id: string;
  mode: PoolGameMode;
  opponentLabel: string;
  difficulty?: PoolAiDifficulty;
  result: 'win' | 'loss';
  shotCount: number;
  ballsPocketed: number;
  timestamp: number;
}

export interface PoolStatsStore {
  version: 1;
  played: number;
  wins: number;
  losses: number;
  currentStreak: number;
  bestStreak: number;
  ballsPocketed: number;
  foulsCommitted: number;
  cleanEightBallWins: number;
  vsAi: Record<PoolAiDifficulty, PoolDifficultyRecord>;
  localPlayed: number;
  localP1Wins: number;
  localP2Wins: number;
  recentMatches: PoolRecentMatch[];
  recordedMatchIds: string[];
}

export interface RecordPoolMatchInput {
  id: string;
  mode: PoolGameMode;
  result: 'win' | 'loss'; // From Player 1 / human perspective
  opponentLabel: string;
  difficulty?: PoolAiDifficulty;
  shotCount: number;
  ballsPocketed: number;
  foulsCommitted: number;
  cleanEightBallWin: boolean;
  timestamp?: number;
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

function sanitizeDiff(raw: unknown): PoolAiDifficulty | undefined {
  if (raw === 'rookie' || raw === 'casual' || raw === 'club' || raw === 'master') {
    return raw;
  }
  return undefined;
}

function sanitizeDiffRecord(raw: unknown): PoolDifficultyRecord {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    wins: toNonNegInt(obj.wins),
    losses: toNonNegInt(obj.losses),
  };
}

export function createEmptyPoolStats(): PoolStatsStore {
  return {
    version: 1,
    played: 0,
    wins: 0,
    losses: 0,
    currentStreak: 0,
    bestStreak: 0,
    ballsPocketed: 0,
    foulsCommitted: 0,
    cleanEightBallWins: 0,
    vsAi: {
      rookie: { wins: 0, losses: 0 },
      casual: { wins: 0, losses: 0 },
      club: { wins: 0, losses: 0 },
      master: { wins: 0, losses: 0 },
    },
    localPlayed: 0,
    localP1Wins: 0,
    localP2Wins: 0,
    recentMatches: [],
    recordedMatchIds: [],
  };
}

export function sanitizePoolStats(raw: unknown): PoolStatsStore {
  const empty = createEmptyPoolStats();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;
  const rawVsAi = obj.vsAi && typeof obj.vsAi === 'object' ? (obj.vsAi as Record<string, unknown>) : {};

  const recentMatches: PoolRecentMatch[] = [];
  if (Array.isArray(obj.recentMatches)) {
    for (const item of obj.recentMatches) {
      if (!item || typeof item !== 'object') continue;
      const m = item as Record<string, unknown>;
      const id = typeof m.id === 'string' ? m.id.trim() : '';
      const mode: PoolGameMode = m.mode === 'ai' ? 'ai' : 'local';
      const result: 'win' | 'loss' = m.result === 'win' ? 'win' : 'loss';
      if (!id) continue;
      recentMatches.push({
        id,
        mode,
        opponentLabel: typeof m.opponentLabel === 'string' ? m.opponentLabel.slice(0, 28) : 'Opponent',
        difficulty: mode === 'ai' ? sanitizeDiff(m.difficulty) : undefined,
        result,
        shotCount: toNonNegInt(m.shotCount),
        ballsPocketed: toNonNegInt(m.ballsPocketed),
        timestamp: typeof m.timestamp === 'number' && Number.isFinite(m.timestamp) ? m.timestamp : Date.now(),
      });
      if (recentMatches.length >= MAX_RECENT_MATCHES) break;
    }
  }

  const seen = new Set<string>();
  const recordedMatchIds: string[] = [];
  if (Array.isArray(obj.recordedMatchIds)) {
    for (const item of obj.recordedMatchIds) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      recordedMatchIds.push(trimmed);
    }
  }
  const cappedIds =
    recordedMatchIds.length > MAX_RECORDED_MATCH_IDS
      ? recordedMatchIds.slice(recordedMatchIds.length - MAX_RECORDED_MATCH_IDS)
      : recordedMatchIds;

  return {
    version: 1,
    played: toNonNegInt(obj.played),
    wins: toNonNegInt(obj.wins),
    losses: toNonNegInt(obj.losses),
    currentStreak: toNonNegInt(obj.currentStreak),
    bestStreak: toNonNegInt(obj.bestStreak),
    ballsPocketed: toNonNegInt(obj.ballsPocketed),
    foulsCommitted: toNonNegInt(obj.foulsCommitted),
    cleanEightBallWins: toNonNegInt(obj.cleanEightBallWins),
    vsAi: {
      rookie: sanitizeDiffRecord(rawVsAi.rookie),
      casual: sanitizeDiffRecord(rawVsAi.casual),
      club: sanitizeDiffRecord(rawVsAi.club),
      master: sanitizeDiffRecord(rawVsAi.master),
    },
    localPlayed: toNonNegInt(obj.localPlayed),
    localP1Wins: toNonNegInt(obj.localP1Wins),
    localP2Wins: toNonNegInt(obj.localP2Wins),
    recentMatches,
    recordedMatchIds: cappedIds,
  };
}

export function loadPoolStats(storage?: Storage | null): PoolStatsStore {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (!target) return createEmptyPoolStats();
  try {
    const raw = target.getItem(POOL_STATS_STORAGE_KEY);
    if (!raw) return createEmptyPoolStats();
    return sanitizePoolStats(JSON.parse(raw));
  } catch {
    return createEmptyPoolStats();
  }
}

export function savePoolStats(store: PoolStatsStore, storage?: Storage | null): boolean {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (!target) return false;
  try {
    target.setItem(POOL_STATS_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function resetPoolStats(storage?: Storage | null): PoolStatsStore {
  const empty = createEmptyPoolStats();
  const target = storage === undefined ? getSafeStorage() : storage;
  if (target) {
    try {
      target.removeItem(POOL_STATS_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
  notifyStatsUpdated();
  return empty;
}

/**
 * Pure reducer that records a finished Pool match into the stats store.
 * Guards against duplicate match IDs so React re-renders never double-count.
 * Streaks and W/L totals track Vs AI matches; Local matches are tracked separately.
 */
export function applyPoolMatchToStats(
  current: PoolStatsStore,
  input: RecordPoolMatchInput,
): { store: PoolStatsStore; recorded: boolean } {
  const cleanId = input.id.trim();
  if (!cleanId || current.recordedMatchIds.includes(cleanId)) {
    return { store: current, recorded: false };
  }

  const ballsPocketed = toNonNegInt(input.ballsPocketed);
  const foulsCommitted = toNonNegInt(input.foulsCommitted);
  const shotCount = toNonNegInt(input.shotCount);
  const isWin = input.result === 'win';
  const nextIds = [...current.recordedMatchIds, cleanId];
  const cappedIds =
    nextIds.length > MAX_RECORDED_MATCH_IDS
      ? nextIds.slice(nextIds.length - MAX_RECORDED_MATCH_IDS)
      : nextIds;

  const entry: PoolRecentMatch = {
    id: cleanId,
    mode: input.mode,
    opponentLabel: input.opponentLabel.trim().slice(0, 28) || 'Opponent',
    difficulty: input.mode === 'ai' ? input.difficulty : undefined,
    result: input.result,
    shotCount,
    ballsPocketed,
    timestamp: input.timestamp ?? Date.now(),
  };

  const recentMatches = [entry, ...current.recentMatches].slice(0, MAX_RECENT_MATCHES);

  if (input.mode === 'local') {
    return {
      store: {
        ...current,
        ballsPocketed: current.ballsPocketed + ballsPocketed,
        foulsCommitted: current.foulsCommitted + foulsCommitted,
        localPlayed: current.localPlayed + 1,
        localP1Wins: current.localP1Wins + (isWin ? 1 : 0),
        localP2Wins: current.localP2Wins + (isWin ? 0 : 1),
        recentMatches,
        recordedMatchIds: cappedIds,
      },
      recorded: true,
    };
  }

  const diff: PoolAiDifficulty = input.difficulty ?? 'casual';
  const nextStreak = isWin ? current.currentStreak + 1 : 0;
  const nextBestStreak = Math.max(current.bestStreak, nextStreak);
  const prevDiff = current.vsAi[diff];

  return {
    store: {
      ...current,
      played: current.played + 1,
      wins: current.wins + (isWin ? 1 : 0),
      losses: current.losses + (isWin ? 0 : 1),
      currentStreak: nextStreak,
      bestStreak: nextBestStreak,
      ballsPocketed: current.ballsPocketed + ballsPocketed,
      foulsCommitted: current.foulsCommitted + foulsCommitted,
      cleanEightBallWins: current.cleanEightBallWins + (isWin && input.cleanEightBallWin ? 1 : 0),
      vsAi: {
        ...current.vsAi,
        [diff]: {
          wins: prevDiff.wins + (isWin ? 1 : 0),
          losses: prevDiff.losses + (isWin ? 0 : 1),
        },
      },
      recentMatches,
      recordedMatchIds: cappedIds,
    },
    recorded: true,
  };
}

export function recordPoolMatch(
  input: RecordPoolMatchInput,
  storage?: Storage | null,
): { store: PoolStatsStore; recorded: boolean } {
  const current = loadPoolStats(storage);
  const result = applyPoolMatchToStats(current, input);
  if (result.recorded) {
    savePoolStats(result.store, storage);
    notifyStatsUpdated();
  }
  return result;
}
