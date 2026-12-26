import { notifyStatsUpdated } from '../sync/events.ts';
import type {
  PoolAiDifficulty,
  PoolEndReason,
  PoolGameMode,
  PoolPlayerId,
} from './poolTypes';

export const POOL_STATS_STORAGE_KEY = 'playpal_pool_stats_v1';
export const MAX_RECENT_MATCHES = 12;
export const MAX_RECORDED_MATCH_IDS = 500;
export const MAX_STORED_REPLAYS = 8;
export const MAX_REPLAY_SHOTS = 120;

export type PoolOnlineFormat = '1v1' | '2v1' | '2v2';
export type PoolReplayReason = PoolEndReason | 'disconnect';

export interface PoolDifficultyRecord {
  wins: number;
  losses: number;
}

export interface PoolOnlineStatsBucket {
  played: number;
  wins: number;
  losses: number;
  currentStreak: number;
  bestStreak: number;
  ballsPocketed: number;
  foulsCommitted: number;
  cleanEightBallWins: number;
  byFormat: Record<PoolOnlineFormat, PoolDifficultyRecord>;
}

export interface PoolReplayShot {
  shooterSide: PoolPlayerId;
  shooterName: string;
  angle: number;
  power: number;
  cuePlacement?: { x: number; y: number };
  note?: string;
  foul?: boolean;
}

export interface PoolReplayData {
  p1Name: string;
  p2Name: string;
  mode: PoolGameMode;
  matchMode?: PoolOnlineFormat;
  winnerSide: PoolPlayerId;
  reason: PoolReplayReason;
  shots: PoolReplayShot[];
}

export interface PoolRecentMatch {
  id: string;
  mode: PoolGameMode;
  matchMode?: PoolOnlineFormat;
  opponentLabel: string;
  difficulty?: PoolAiDifficulty;
  result: 'win' | 'loss';
  shotCount: number;
  ballsPocketed: number;
  timestamp: number;
  replay?: PoolReplayData;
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
  online: PoolOnlineStatsBucket;
  localPlayed: number;
  localP1Wins: number;
  localP2Wins: number;
  recentMatches: PoolRecentMatch[];
  recordedMatchIds: string[];
}

export interface RecordPoolMatchInput {
  id: string;
  mode: PoolGameMode;
  matchMode?: PoolOnlineFormat;
  result: 'win' | 'loss'; // From local player / team / Player 1 perspective
  opponentLabel: string;
  difficulty?: PoolAiDifficulty;
  shotCount: number;
  ballsPocketed: number;
  foulsCommitted: number;
  cleanEightBallWin: boolean;
  timestamp?: number;
  replay?: PoolReplayData;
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

function isValidPoolGameMode(raw: unknown): raw is PoolGameMode {
  return raw === 'ai' || raw === 'online' || raw === 'local';
}

function sanitizeDiff(raw: unknown): PoolAiDifficulty | undefined {
  if (raw === 'rookie' || raw === 'casual' || raw === 'club' || raw === 'master') {
    return raw;
  }
  return undefined;
}

function sanitizeMatchMode(raw: unknown): PoolOnlineFormat | undefined {
  if (raw === '1v1' || raw === '2v1' || raw === '2v2') {
    return raw;
  }
  return undefined;
}

function sanitizeReplayReason(raw: unknown): PoolReplayReason {
  if (
    raw === 'legal_8ball' ||
    raw === 'early_8ball' ||
    raw === 'scratch_on_8ball' ||
    raw === 'foul_on_8ball' ||
    raw === 'resign' ||
    raw === 'disconnect'
  ) {
    return raw;
  }
  return 'legal_8ball';
}

function sanitizeDiffRecord(raw: unknown): PoolDifficultyRecord {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    wins: toNonNegInt(obj.wins),
    losses: toNonNegInt(obj.losses),
  };
}

function createEmptyOnlineStats(): PoolOnlineStatsBucket {
  return {
    played: 0,
    wins: 0,
    losses: 0,
    currentStreak: 0,
    bestStreak: 0,
    ballsPocketed: 0,
    foulsCommitted: 0,
    cleanEightBallWins: 0,
    byFormat: {
      '1v1': { wins: 0, losses: 0 },
      '2v1': { wins: 0, losses: 0 },
      '2v2': { wins: 0, losses: 0 },
    },
  };
}

function sanitizeOnlineStats(raw: unknown): PoolOnlineStatsBucket {
  const empty = createEmptyOnlineStats();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;
  const rawByFormat =
    obj.byFormat && typeof obj.byFormat === 'object'
      ? (obj.byFormat as Record<string, unknown>)
      : {};
  return {
    played: toNonNegInt(obj.played),
    wins: toNonNegInt(obj.wins),
    losses: toNonNegInt(obj.losses),
    currentStreak: toNonNegInt(obj.currentStreak),
    bestStreak: toNonNegInt(obj.bestStreak),
    ballsPocketed: toNonNegInt(obj.ballsPocketed),
    foulsCommitted: toNonNegInt(obj.foulsCommitted),
    cleanEightBallWins: toNonNegInt(obj.cleanEightBallWins),
    byFormat: {
      '1v1': sanitizeDiffRecord(rawByFormat['1v1']),
      '2v1': sanitizeDiffRecord(rawByFormat['2v1']),
      '2v2': sanitizeDiffRecord(rawByFormat['2v2']),
    },
  };
}

export function sanitizePoolReplay(raw: unknown): PoolReplayData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (!isValidPoolGameMode(obj.mode)) return undefined;
  if (!Array.isArray(obj.shots) || obj.shots.length === 0) return undefined;

  const shots: PoolReplayShot[] = [];
  for (const item of obj.shots) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const shooterSide: PoolPlayerId | null =
      s.shooterSide === 'p1' ? 'p1' : s.shooterSide === 'p2' ? 'p2' : null;
    if (!shooterSide) continue;
    if (typeof s.angle !== 'number' || !Number.isFinite(s.angle)) continue;
    if (typeof s.power !== 'number' || !Number.isFinite(s.power) || s.power <= 0) continue;

    const power = Math.min(1, s.power);
    const shooterName =
      typeof s.shooterName === 'string' && s.shooterName.trim()
        ? s.shooterName.trim().slice(0, 28)
        : shooterSide === 'p1'
          ? 'Player 1'
          : 'Player 2';

    const shot: PoolReplayShot = {
      shooterSide,
      shooterName,
      angle: Math.round(s.angle * 10000) / 10000,
      power: Math.round(power * 1000) / 1000,
    };

    if (s.cuePlacement && typeof s.cuePlacement === 'object') {
      const cp = s.cuePlacement as Record<string, unknown>;
      if (
        typeof cp.x === 'number' &&
        Number.isFinite(cp.x) &&
        typeof cp.y === 'number' &&
        Number.isFinite(cp.y)
      ) {
        shot.cuePlacement = {
          x: Math.round(cp.x * 100) / 100,
          y: Math.round(cp.y * 100) / 100,
        };
      }
    }

    if (typeof s.note === 'string' && s.note.trim()) {
      shot.note = s.note.trim().slice(0, 80);
    }

    if (s.foul === true) {
      shot.foul = true;
    }

    shots.push(shot);
    if (shots.length >= MAX_REPLAY_SHOTS) break;
  }

  if (shots.length === 0) return undefined;

  const p1Name =
    typeof obj.p1Name === 'string' && obj.p1Name.trim()
      ? obj.p1Name.trim().slice(0, 28)
      : 'Player 1';
  const p2Name =
    typeof obj.p2Name === 'string' && obj.p2Name.trim()
      ? obj.p2Name.trim().slice(0, 28)
      : 'Player 2';
  const winnerSide: PoolPlayerId = obj.winnerSide === 'p2' ? 'p2' : 'p1';
  const matchMode = obj.mode === 'online' ? sanitizeMatchMode(obj.matchMode) : undefined;

  const replay: PoolReplayData = {
    p1Name,
    p2Name,
    mode: obj.mode,
    winnerSide,
    reason: sanitizeReplayReason(obj.reason),
    shots,
  };
  if (matchMode) {
    replay.matchMode = matchMode;
  }
  return replay;
}

function capStoredReplays(matches: PoolRecentMatch[]): PoolRecentMatch[] {
  let kept = 0;
  return matches.map((m) => {
    if (!m.replay) return m;
    if (kept < MAX_STORED_REPLAYS) {
      kept += 1;
      return m;
    }
    const { replay: _dropped, ...rest } = m;
    return rest;
  });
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
    online: createEmptyOnlineStats(),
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
      if (!id || !isValidPoolGameMode(m.mode)) continue;
      const mode: PoolGameMode = m.mode;
      const result: 'win' | 'loss' = m.result === 'win' ? 'win' : 'loss';
      const matchMode = mode === 'online' ? sanitizeMatchMode(m.matchMode) : undefined;
      const replay = sanitizePoolReplay(m.replay);

      const entry: PoolRecentMatch = {
        id,
        mode,
        opponentLabel: typeof m.opponentLabel === 'string' ? m.opponentLabel.slice(0, 28) : 'Opponent',
        difficulty: mode === 'ai' ? sanitizeDiff(m.difficulty) : undefined,
        result,
        shotCount: toNonNegInt(m.shotCount),
        ballsPocketed: toNonNegInt(m.ballsPocketed),
        timestamp: typeof m.timestamp === 'number' && Number.isFinite(m.timestamp) ? m.timestamp : Date.now(),
      };
      if (matchMode) {
        entry.matchMode = matchMode;
      }
      if (replay) {
        entry.replay = replay;
      }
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
    ballsPocketed: toNonNegInt(obj.ballsPocketed),
    foulsCommitted: toNonNegInt(obj.foulsCommitted),
    cleanEightBallWins: toNonNegInt(obj.cleanEightBallWins),
    vsAi: {
      rookie: sanitizeDiffRecord(rawVsAi.rookie),
      casual: sanitizeDiffRecord(rawVsAi.casual),
      club: sanitizeDiffRecord(rawVsAi.club),
      master: sanitizeDiffRecord(rawVsAi.master),
    },
    online: sanitizeOnlineStats(obj.online),
    localPlayed: toNonNegInt(obj.localPlayed),
    localP1Wins: toNonNegInt(obj.localP1Wins),
    localP2Wins: toNonNegInt(obj.localP2Wins),
    recentMatches: capStoredReplays(recentMatches),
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
 * Tracks Vs AI, Online (1v1/2v1/2v2), and Local matches independently.
 */
export function applyPoolMatchToStats(
  current: PoolStatsStore,
  input: RecordPoolMatchInput,
): { store: PoolStatsStore; recorded: boolean } {
  const cleanId = input.id.trim();
  if (!cleanId || !isValidPoolGameMode(input.mode) || current.recordedMatchIds.includes(cleanId)) {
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

  const sanitizedMatchMode =
    input.mode === 'online' ? sanitizeMatchMode(input.matchMode) ?? '1v1' : undefined;
  const sanitizedReplay = sanitizePoolReplay(input.replay);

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
  if (sanitizedMatchMode) {
    entry.matchMode = sanitizedMatchMode;
  }
  if (sanitizedReplay) {
    entry.replay = sanitizedReplay;
  }

  const recentMatches = capStoredReplays(
    [entry, ...current.recentMatches].slice(0, MAX_RECENT_MATCHES),
  );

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

  if (input.mode === 'online') {
    const fmt: PoolOnlineFormat = sanitizedMatchMode ?? '1v1';
    const prevOnline = current.online ?? createEmptyOnlineStats();
    const nextStreak = isWin ? prevOnline.currentStreak + 1 : 0;
    const nextBestStreak = Math.max(prevOnline.bestStreak, nextStreak);
    const prevFmt = prevOnline.byFormat[fmt];

    return {
      store: {
        ...current,
        ballsPocketed: current.ballsPocketed + ballsPocketed,
        foulsCommitted: current.foulsCommitted + foulsCommitted,
        online: {
          played: prevOnline.played + 1,
          wins: prevOnline.wins + (isWin ? 1 : 0),
          losses: prevOnline.losses + (isWin ? 0 : 1),
          currentStreak: nextStreak,
          bestStreak: nextBestStreak,
          ballsPocketed: prevOnline.ballsPocketed + ballsPocketed,
          foulsCommitted: prevOnline.foulsCommitted + foulsCommitted,
          cleanEightBallWins:
            prevOnline.cleanEightBallWins + (isWin && input.cleanEightBallWin ? 1 : 0),
          byFormat: {
            ...prevOnline.byFormat,
            [fmt]: {
              wins: prevFmt.wins + (isWin ? 1 : 0),
              losses: prevFmt.losses + (isWin ? 0 : 1),
            },
          },
        },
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

