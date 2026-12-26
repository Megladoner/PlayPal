import { notifyStatsUpdated } from '../sync/events.ts';
import type { SlingPuckAiDifficulty, SlingPuckGameMode } from './slingPuckTypes';

export const SLINGPUCK_STATS_STORAGE_KEY = 'playpal_slingpuck_stats_v1';
export const MAX_RECENT_MATCHES = 12;
export const MAX_RECORDED_MATCH_IDS = 500;

export interface SlingPuckDifficultyRecord {
  wins: number;
  losses: number;
}

export interface SlingPuckOnlineStats {
  played: number;
  wins: number;
  losses: number;
  currentStreak: number;
  bestStreak: number;
  fastestWinMs: number | null;
  totalPucksSlung: number;
}

export interface SlingPuckRecentMatch {
  id: string;
  mode: SlingPuckGameMode;
  opponentLabel: string;
  difficulty?: SlingPuckAiDifficulty;
  result: 'win' | 'loss';
  durationMs: number;
  pucksSlung: number;
  timestamp: number;
}

export interface SlingPuckStatsStore {
  version: 1;
  played: number;
  wins: number;
  losses: number;
  currentStreak: number;
  bestStreak: number;
  fastestWinMs: number | null;
  totalPucksSlung: number;
  vsAi: Record<SlingPuckAiDifficulty, SlingPuckDifficultyRecord>;
  online: SlingPuckOnlineStats;
  localPlayed: number;
  localP1Wins: number;
  localP2Wins: number;
  recentMatches: SlingPuckRecentMatch[];
  recordedMatchIds: string[];
}

export interface RecordSlingPuckMatchInput {
  id: string;
  mode: SlingPuckGameMode;
  result: 'win' | 'loss'; // From human / Player 1 perspective
  opponentLabel: string;
  difficulty?: SlingPuckAiDifficulty;
  durationMs: number;
  pucksSlung: number;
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

function toOptionalPositiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : null;
}

function isValidMode(raw: unknown): raw is SlingPuckGameMode {
  return raw === 'ai' || raw === 'local' || raw === 'online';
}

function sanitizeDifficulty(raw: unknown): SlingPuckAiDifficulty | undefined {
  if (raw === 'rookie' || raw === 'casual' || raw === 'club' || raw === 'master') {
    return raw;
  }
  return undefined;
}

function sanitizeDifficultyRecord(raw: unknown): SlingPuckDifficultyRecord {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    wins: toNonNegInt(obj.wins),
    losses: toNonNegInt(obj.losses),
  };
}

function createEmptyOnlineStats(): SlingPuckOnlineStats {
  return {
    played: 0,
    wins: 0,
    losses: 0,
    currentStreak: 0,
    bestStreak: 0,
    fastestWinMs: null,
    totalPucksSlung: 0,
  };
}

function sanitizeOnlineStats(raw: unknown): SlingPuckOnlineStats {
  if (!raw || typeof raw !== 'object') return createEmptyOnlineStats();
  const obj = raw as Record<string, unknown>;
  return {
    played: toNonNegInt(obj.played),
    wins: toNonNegInt(obj.wins),
    losses: toNonNegInt(obj.losses),
    currentStreak: toNonNegInt(obj.currentStreak),
    bestStreak: toNonNegInt(obj.bestStreak),
    fastestWinMs: toOptionalPositiveInt(obj.fastestWinMs),
    totalPucksSlung: toNonNegInt(obj.totalPucksSlung),
  };
}

export function createEmptySlingPuckStats(): SlingPuckStatsStore {
  return {
    version: 1,
    played: 0,
    wins: 0,
    losses: 0,
    currentStreak: 0,
    bestStreak: 0,
    fastestWinMs: null,
    totalPucksSlung: 0,
    vsAi: {
      rookie: { wins: 0, losses: 0 },
      casual: { wins: 0, losses: 0 },
      club: { wins: 0, losses: 0 },
      master: { wins: 0, losses: 0 },
    },
    online: createEmptyOnlineStats(),
    localPlayed: 0,
    localP1Wins: 0,
    localP2Wins: 0,
    recentMatches: [],
    recordedMatchIds: [],
  };
}

export function sanitizeSlingPuckStats(raw: unknown): SlingPuckStatsStore {
  const empty = createEmptySlingPuckStats();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;
  const rawVsAi =
    obj.vsAi && typeof obj.vsAi === 'object' ? (obj.vsAi as Record<string, unknown>) : {};

  const recentMatches: SlingPuckRecentMatch[] = [];
  if (Array.isArray(obj.recentMatches)) {
    for (const item of obj.recentMatches) {
      if (!item || typeof item !== 'object') continue;
      const m = item as Record<string, unknown>;
      const id = typeof m.id === 'string' ? m.id.trim() : '';
      if (!id || !isValidMode(m.mode)) continue;
      const mode: SlingPuckGameMode = m.mode;
      const result: 'win' | 'loss' = m.result === 'win' ? 'win' : 'loss';
      const entry: SlingPuckRecentMatch = {
        id,
        mode,
        opponentLabel:
          typeof m.opponentLabel === 'string' && m.opponentLabel.trim()
            ? m.opponentLabel.trim().slice(0, 28)
            : 'Opponent',
        difficulty: mode === 'ai' ? sanitizeDifficulty(m.difficulty) : undefined,
        result,
        durationMs: toNonNegInt(m.durationMs),
        pucksSlung: toNonNegInt(m.pucksSlung),
        timestamp:
          typeof m.timestamp === 'number' && Number.isFinite(m.timestamp) ? m.timestamp : Date.now(),
      };
      recentMatches.push(entry);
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
    fastestWinMs: toOptionalPositiveInt(obj.fastestWinMs),
    totalPucksSlung: toNonNegInt(obj.totalPucksSlung),
    vsAi: {
      rookie: sanitizeDifficultyRecord(rawVsAi.rookie),
      casual: sanitizeDifficultyRecord(rawVsAi.casual),
      club: sanitizeDifficultyRecord(rawVsAi.club),
      master: sanitizeDifficultyRecord(rawVsAi.master),
    },
    online: sanitizeOnlineStats(obj.online),
    localPlayed: toNonNegInt(obj.localPlayed),
    localP1Wins: toNonNegInt(obj.localP1Wins),
    localP2Wins: toNonNegInt(obj.localP2Wins),
    recentMatches,
    recordedMatchIds: cappedIds,
  };
}

export function loadSlingPuckStats(storage?: Storage | null): SlingPuckStatsStore {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (!target) return createEmptySlingPuckStats();
  try {
    const raw = target.getItem(SLINGPUCK_STATS_STORAGE_KEY);
    if (!raw) return createEmptySlingPuckStats();
    return sanitizeSlingPuckStats(JSON.parse(raw));
  } catch {
    return createEmptySlingPuckStats();
  }
}

export function saveSlingPuckStats(
  store: SlingPuckStatsStore,
  storage?: Storage | null,
): boolean {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (!target) return false;
  try {
    target.setItem(SLINGPUCK_STATS_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function resetSlingPuckStats(storage?: Storage | null): SlingPuckStatsStore {
  const empty = createEmptySlingPuckStats();
  const target = storage === undefined ? getSafeStorage() : storage;
  if (target) {
    try {
      target.removeItem(SLINGPUCK_STATS_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
  notifyStatsUpdated();
  return empty;
}

/**
 * Pure reducer that records a finished Sling Puck match into the stats store.
 * Guards against duplicate match IDs so React re-renders never double-count.
 * Tracks Vs AI, Online, and Local matches independently.
 */
export function applySlingPuckMatchToStats(
  current: SlingPuckStatsStore,
  input: RecordSlingPuckMatchInput,
): { store: SlingPuckStatsStore; recorded: boolean } {
  const cleanId = input.id.trim();
  if (!cleanId || !isValidMode(input.mode) || current.recordedMatchIds.includes(cleanId)) {
    return { store: current, recorded: false };
  }

  const durationMs = toNonNegInt(input.durationMs);
  const pucksSlung = toNonNegInt(input.pucksSlung);
  const isWin = input.result === 'win';
  const nextIds = [...current.recordedMatchIds, cleanId];
  const cappedIds =
    nextIds.length > MAX_RECORDED_MATCH_IDS
      ? nextIds.slice(nextIds.length - MAX_RECORDED_MATCH_IDS)
      : nextIds;

  const entry: SlingPuckRecentMatch = {
    id: cleanId,
    mode: input.mode,
    opponentLabel: input.opponentLabel.trim().slice(0, 28) || 'Opponent',
    difficulty: input.mode === 'ai' ? sanitizeDifficulty(input.difficulty) : undefined,
    result: input.result,
    durationMs,
    pucksSlung,
    timestamp: input.timestamp ?? Date.now(),
  };

  const recentMatches = [entry, ...current.recentMatches].slice(0, MAX_RECENT_MATCHES);

  if (input.mode === 'local') {
    return {
      store: {
        ...current,
        localPlayed: current.localPlayed + 1,
        localP1Wins: current.localP1Wins + (isWin ? 1 : 0),
        localP2Wins: current.localP2Wins + (isWin ? 0 : 1),
        recentMatches,
        recordedMatchIds: cappedIds,
      },
      recorded: true,
    };
  }

  if (input.mode === 'online') {
    const prevOnline = current.online ?? createEmptyOnlineStats();
    const nextStreak = isWin ? prevOnline.currentStreak + 1 : 0;
    const nextBestStreak = Math.max(prevOnline.bestStreak, nextStreak);
    const nextFastestWinMs =
      isWin && durationMs > 0
        ? prevOnline.fastestWinMs === null
          ? durationMs
          : Math.min(prevOnline.fastestWinMs, durationMs)
        : prevOnline.fastestWinMs;

    return {
      store: {
        ...current,
        online: {
          played: prevOnline.played + 1,
          wins: prevOnline.wins + (isWin ? 1 : 0),
          losses: prevOnline.losses + (isWin ? 0 : 1),
          currentStreak: nextStreak,
          bestStreak: nextBestStreak,
          fastestWinMs: nextFastestWinMs,
          totalPucksSlung: prevOnline.totalPucksSlung + pucksSlung,
        },
        recentMatches,
        recordedMatchIds: cappedIds,
      },
      recorded: true,
    };
  }

  const diff: SlingPuckAiDifficulty = sanitizeDifficulty(input.difficulty) ?? 'casual';
  const nextStreak = isWin ? current.currentStreak + 1 : 0;
  const nextBestStreak = Math.max(current.bestStreak, nextStreak);
  const prevDiff = current.vsAi[diff];
  const nextFastestWinMs =
    isWin && durationMs > 0
      ? current.fastestWinMs === null
        ? durationMs
        : Math.min(current.fastestWinMs, durationMs)
      : current.fastestWinMs;

  return {
    store: {
      ...current,
      played: current.played + 1,
      wins: current.wins + (isWin ? 1 : 0),
      losses: current.losses + (isWin ? 0 : 1),
      currentStreak: nextStreak,
      bestStreak: nextBestStreak,
      fastestWinMs: nextFastestWinMs,
      totalPucksSlung: current.totalPucksSlung + pucksSlung,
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

export function recordSlingPuckMatch(
  input: RecordSlingPuckMatchInput,
  storage?: Storage | null,
): { store: SlingPuckStatsStore; recorded: boolean } {
  const current = loadSlingPuckStats(storage);
  const result = applySlingPuckMatchToStats(current, input);
  if (result.recorded) {
    saveSlingPuckStats(result.store, storage);
    notifyStatsUpdated();
  }
  return result;
}
