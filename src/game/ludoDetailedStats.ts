import { notifyStatsUpdated } from '../sync/events.ts';
import type { AiDifficulty, GameMode } from './types';

export const LUDO_DETAILED_STATS_KEY = 'playpal_ludo_stats_v1';
const MAX_RECENT_MATCHES = 30;
const MAX_RECORDED_IDS = 500;

export interface LudoDifficultyRecord {
  wins: number;
  losses: number;
}

export interface LudoTableSizeRecord {
  played: number;
  wins: number;
}

export interface LudoRecentMatch {
  id: string;
  mode: GameMode;
  playerCount: 2 | 3 | 4;
  won: boolean;
  place: number;
  captures: number;
  sixesRolled: number;
  difficulty?: AiDifficulty;
  opponentLabel: string;
  playedAt: number;
}

export interface LudoDetailedStats {
  version: 1;
  vsAi: {
    played: number;
    wins: number;
    losses: number;
    currentStreak: number;
    bestStreak: number;
    captures: number;
    sixesRolled: number;
    byDifficulty: Record<AiDifficulty, LudoDifficultyRecord>;
  };
  online: {
    played: number;
    wins: number;
    losses: number;
    currentStreak: number;
    bestStreak: number;
    captures: number;
    sixesRolled: number;
  };
  local: {
    played: number;
    p1Wins: number;
    otherWins: number;
    captures: number;
    sixesRolled: number;
  };
  byPlayerCount: Record<'2' | '3' | '4', LudoTableSizeRecord>;
  recentMatches: LudoRecentMatch[];
  recordedMatchIds: string[];
}

export interface RecordLudoDetailedMatchInput {
  id: string;
  mode: GameMode;
  playerCount: 2 | 3 | 4;
  difficulty?: AiDifficulty;
  won: boolean;
  place: number;
  captures: number;
  sixesRolled: number;
  opponentLabel?: string;
  playedAt?: number;
}

const VALID_MODES = new Set<GameMode>(['computer', 'room', 'local']);
const VALID_DIFFS = new Set<AiDifficulty>(['easy', 'medium', 'hard']);

function toNonNegInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage disabled / blocked
  }
  return null;
}

function sanitizeDiff(raw: unknown): LudoDifficultyRecord {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    wins: toNonNegInt(o.wins),
    losses: toNonNegInt(o.losses),
  };
}

function sanitizeTableSize(raw: unknown): LudoTableSizeRecord {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    played: toNonNegInt(o.played),
    wins: toNonNegInt(o.wins),
  };
}

function sanitizeRecentMatch(raw: unknown): LudoRecentMatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id.trim()) return null;
  if (!VALID_MODES.has(o.mode as GameMode)) return null;
  const count = o.playerCount === 2 || o.playerCount === 3 || o.playerCount === 4 ? o.playerCount : 4;
  const entry: LudoRecentMatch = {
    id: o.id.trim(),
    mode: o.mode as GameMode,
    playerCount: count,
    won: Boolean(o.won),
    place: Math.max(1, Math.min(4, toNonNegInt(o.place) || 1)),
    captures: toNonNegInt(o.captures),
    sixesRolled: toNonNegInt(o.sixesRolled),
    opponentLabel:
      typeof o.opponentLabel === 'string' && o.opponentLabel.trim()
        ? o.opponentLabel.trim().slice(0, 32)
        : 'Match',
    playedAt: toNonNegInt(o.playedAt),
  };
  if (VALID_DIFFS.has(o.difficulty as AiDifficulty)) {
    entry.difficulty = o.difficulty as AiDifficulty;
  }
  return entry;
}

export function createEmptyLudoDetailedStats(): LudoDetailedStats {
  return {
    version: 1,
    vsAi: {
      played: 0,
      wins: 0,
      losses: 0,
      currentStreak: 0,
      bestStreak: 0,
      captures: 0,
      sixesRolled: 0,
      byDifficulty: {
        easy: { wins: 0, losses: 0 },
        medium: { wins: 0, losses: 0 },
        hard: { wins: 0, losses: 0 },
      },
    },
    online: {
      played: 0,
      wins: 0,
      losses: 0,
      currentStreak: 0,
      bestStreak: 0,
      captures: 0,
      sixesRolled: 0,
    },
    local: {
      played: 0,
      p1Wins: 0,
      otherWins: 0,
      captures: 0,
      sixesRolled: 0,
    },
    byPlayerCount: {
      '2': { played: 0, wins: 0 },
      '3': { played: 0, wins: 0 },
      '4': { played: 0, wins: 0 },
    },
    recentMatches: [],
    recordedMatchIds: [],
  };
}

export function sanitizeLudoDetailedStats(raw: unknown): LudoDetailedStats {
  const empty = createEmptyLudoDetailedStats();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;
  const rawAi = (obj.vsAi && typeof obj.vsAi === 'object' ? obj.vsAi : {}) as Record<string, unknown>;
  const rawDiffs = (rawAi.byDifficulty && typeof rawAi.byDifficulty === 'object'
    ? rawAi.byDifficulty
    : {}) as Record<string, unknown>;
  const rawOnline = (obj.online && typeof obj.online === 'object' ? obj.online : {}) as Record<string, unknown>;
  const rawLocal = (obj.local && typeof obj.local === 'object' ? obj.local : {}) as Record<string, unknown>;
  const rawSizes = (obj.byPlayerCount && typeof obj.byPlayerCount === 'object'
    ? obj.byPlayerCount
    : {}) as Record<string, unknown>;

  const seenMatches = new Set<string>();
  const recentMatches: LudoRecentMatch[] = [];
  if (Array.isArray(obj.recentMatches)) {
    for (const item of obj.recentMatches) {
      const clean = sanitizeRecentMatch(item);
      if (!clean || seenMatches.has(clean.id)) continue;
      seenMatches.add(clean.id);
      recentMatches.push(clean);
      if (recentMatches.length >= MAX_RECENT_MATCHES) break;
    }
  }

  const seenIds = new Set<string>();
  const recordedMatchIds: string[] = [];
  if (Array.isArray(obj.recordedMatchIds)) {
    for (const item of obj.recordedMatchIds) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed || seenIds.has(trimmed)) continue;
      seenIds.add(trimmed);
      recordedMatchIds.push(trimmed);
    }
  }

  return {
    version: 1,
    vsAi: {
      played: toNonNegInt(rawAi.played),
      wins: toNonNegInt(rawAi.wins),
      losses: toNonNegInt(rawAi.losses),
      currentStreak: toNonNegInt(rawAi.currentStreak),
      bestStreak: toNonNegInt(rawAi.bestStreak),
      captures: toNonNegInt(rawAi.captures),
      sixesRolled: toNonNegInt(rawAi.sixesRolled),
      byDifficulty: {
        easy: sanitizeDiff(rawDiffs.easy),
        medium: sanitizeDiff(rawDiffs.medium),
        hard: sanitizeDiff(rawDiffs.hard),
      },
    },
    online: {
      played: toNonNegInt(rawOnline.played),
      wins: toNonNegInt(rawOnline.wins),
      losses: toNonNegInt(rawOnline.losses),
      currentStreak: toNonNegInt(rawOnline.currentStreak),
      bestStreak: toNonNegInt(rawOnline.bestStreak),
      captures: toNonNegInt(rawOnline.captures),
      sixesRolled: toNonNegInt(rawOnline.sixesRolled),
    },
    local: {
      played: toNonNegInt(rawLocal.played),
      p1Wins: toNonNegInt(rawLocal.p1Wins),
      otherWins: toNonNegInt(rawLocal.otherWins),
      captures: toNonNegInt(rawLocal.captures),
      sixesRolled: toNonNegInt(rawLocal.sixesRolled),
    },
    byPlayerCount: {
      '2': sanitizeTableSize(rawSizes['2']),
      '3': sanitizeTableSize(rawSizes['3']),
      '4': sanitizeTableSize(rawSizes['4']),
    },
    recentMatches,
    recordedMatchIds: recordedMatchIds.slice(-MAX_RECORDED_IDS),
  };
}

export function loadLudoDetailedStats(storage?: Storage | null): LudoDetailedStats {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (!target) return createEmptyLudoDetailedStats();
  try {
    const raw = target.getItem(LUDO_DETAILED_STATS_KEY);
    if (!raw) return createEmptyLudoDetailedStats();
    return sanitizeLudoDetailedStats(JSON.parse(raw));
  } catch {
    return createEmptyLudoDetailedStats();
  }
}

export function saveLudoDetailedStats(
  store: LudoDetailedStats,
  storage?: Storage | null,
): boolean {
  const target = storage === undefined ? getSafeStorage() : storage;
  if (!target) return false;
  try {
    target.setItem(LUDO_DETAILED_STATS_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function resetLudoDetailedStats(storage?: Storage | null): LudoDetailedStats {
  const empty = createEmptyLudoDetailedStats();
  saveLudoDetailedStats(empty, storage);
  notifyStatsUpdated();
  return empty;
}

export function recordLudoDetailedMatch(
  input: RecordLudoDetailedMatchInput,
  storage?: Storage | null,
): { store: LudoDetailedStats; recorded: boolean } {
  const current = loadLudoDetailedStats(storage);
  const cleanId = input.id.trim();
  if (!cleanId || current.recordedMatchIds.includes(cleanId)) {
    return { store: current, recorded: false };
  }

  const captures = toNonNegInt(input.captures);
  const sixesRolled = toNonNegInt(input.sixesRolled);
  const sizeKey = String(input.playerCount) as '2' | '3' | '4';
  const playedAt =
    typeof input.playedAt === 'number' && Number.isFinite(input.playedAt) && input.playedAt > 0
      ? Math.floor(input.playedAt)
      : Date.now();

  let vsAi = current.vsAi;
  let online = current.online;
  let local = current.local;

  if (input.mode === 'computer') {
    const diff: AiDifficulty =
      input.difficulty && VALID_DIFFS.has(input.difficulty) ? input.difficulty : 'medium';
    const prevDiff = current.vsAi.byDifficulty[diff];
    const nextStreak = input.won ? current.vsAi.currentStreak + 1 : 0;
    vsAi = {
      played: current.vsAi.played + 1,
      wins: current.vsAi.wins + (input.won ? 1 : 0),
      losses: current.vsAi.losses + (input.won ? 0 : 1),
      currentStreak: nextStreak,
      bestStreak: Math.max(current.vsAi.bestStreak, nextStreak),
      captures: current.vsAi.captures + captures,
      sixesRolled: current.vsAi.sixesRolled + sixesRolled,
      byDifficulty: {
        ...current.vsAi.byDifficulty,
        [diff]: {
          wins: prevDiff.wins + (input.won ? 1 : 0),
          losses: prevDiff.losses + (input.won ? 0 : 1),
        },
      },
    };
  } else if (input.mode === 'room') {
    const nextStreak = input.won ? current.online.currentStreak + 1 : 0;
    online = {
      played: current.online.played + 1,
      wins: current.online.wins + (input.won ? 1 : 0),
      losses: current.online.losses + (input.won ? 0 : 1),
      currentStreak: nextStreak,
      bestStreak: Math.max(current.online.bestStreak, nextStreak),
      captures: current.online.captures + captures,
      sixesRolled: current.online.sixesRolled + sixesRolled,
    };
  } else {
    local = {
      played: current.local.played + 1,
      p1Wins: current.local.p1Wins + (input.won ? 1 : 0),
      otherWins: current.local.otherWins + (input.won ? 0 : 1),
      captures: current.local.captures + captures,
      sixesRolled: current.local.sixesRolled + sixesRolled,
    };
  }

  const prevSize = current.byPlayerCount[sizeKey];
  const byPlayerCount: Record<'2' | '3' | '4', LudoTableSizeRecord> = {
    ...current.byPlayerCount,
    [sizeKey]: {
      played: prevSize.played + 1,
      wins: prevSize.wins + (input.won ? 1 : 0),
    },
  };

  const diffLabel = input.difficulty
    ? `${input.difficulty.charAt(0).toUpperCase()}${input.difficulty.slice(1)}`
    : 'Medium';
  const defaultOpponent =
    input.mode === 'computer'
      ? `Computer (${diffLabel})`
      : input.mode === 'room'
        ? `${input.playerCount}P Online Room`
        : `${input.playerCount}P Local`;

  const entry: LudoRecentMatch = {
    id: cleanId,
    mode: input.mode,
    playerCount: input.playerCount,
    won: input.won,
    place: Math.max(1, Math.min(4, Math.floor(input.place) || 1)),
    captures,
    sixesRolled,
    ...(input.mode === 'computer' && input.difficulty ? { difficulty: input.difficulty } : {}),
    opponentLabel: (input.opponentLabel?.trim() || defaultOpponent).slice(0, 32),
    playedAt,
  };

  const nextStore: LudoDetailedStats = {
    version: 1,
    vsAi,
    online,
    local,
    byPlayerCount,
    recentMatches: [entry, ...current.recentMatches].slice(0, MAX_RECENT_MATCHES),
    recordedMatchIds: [...current.recordedMatchIds, cleanId].slice(-MAX_RECORDED_IDS),
  };

  saveLudoDetailedStats(nextStore, storage);
  notifyStatsUpdated();
  return { store: nextStore, recorded: true };
}
