import { notifyStatsUpdated } from '../sync/events.ts';

export const CHESS_STATS_STORAGE_KEY = 'playpal.chess.stats.v1';
export const CHESS_MAX_SAVED_GAMES = 100;
export const CHESS_MAX_RECORDED_IDS = 500;

export type ChessStatsMode = 'computer' | 'online' | 'local';
export type ChessStatsOutcome = 'win' | 'loss' | 'draw';
export type ChessStatsEndReason =
  | 'checkmate'
  | 'resign'
  | 'timeout'
  | 'draw'
  | 'disconnect';

export interface ChessStatsTotals {
  played: number;
  wins: number;
  losses: number;
  draws: number;
  computer: number;
  online: number;
  local: number;
}

export interface SavedChessGame {
  id: string;
  mode: ChessStatsMode;
  outcome: ChessStatsOutcome;
  endReason: ChessStatsEndReason;
  endDetail: string;
  playerSide: 'w' | 'b';
  playerName: string;
  opponentName: string;
  opponentLevel?: number;
  timeControlLabel?: string;
  movesSan: string[];
  durationMs: number;
  playedAt: number;
}

export interface ChessStatsStore {
  version: 1;
  totals: ChessStatsTotals;
  recentGames: SavedChessGame[];
  recordedGameIds: string[];
}

export type ChessStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const VALID_MODES = new Set<ChessStatsMode>(['computer', 'online', 'local']);
const VALID_OUTCOMES = new Set<ChessStatsOutcome>(['win', 'loss', 'draw']);
const VALID_END_REASONS = new Set<ChessStatsEndReason>([
  'checkmate',
  'resign',
  'timeout',
  'draw',
  'disconnect',
]);

function getDefaultStorage(): ChessStorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function toSafeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function toSafeString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function emptyChessStatsTotals(): ChessStatsTotals {
  return {
    played: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    computer: 0,
    online: 0,
    local: 0,
  };
}

export function emptyChessStatsStore(): ChessStatsStore {
  return {
    version: 1,
    totals: emptyChessStatsTotals(),
    recentGames: [],
    recordedGameIds: [],
  };
}

function sanitizeSavedGame(raw: unknown): SavedChessGame | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.id !== 'string' || obj.id.trim().length === 0) return null;
  if (!VALID_MODES.has(obj.mode as ChessStatsMode)) return null;
  if (!VALID_OUTCOMES.has(obj.outcome as ChessStatsOutcome)) return null;
  if (!VALID_END_REASONS.has(obj.endReason as ChessStatsEndReason)) return null;
  if (obj.playerSide !== 'w' && obj.playerSide !== 'b') return null;

  const movesSan = Array.isArray(obj.movesSan)
    ? obj.movesSan.filter((m): m is string => typeof m === 'string' && m.length > 0)
    : [];

  const durationMs =
    typeof obj.durationMs === 'number' && Number.isFinite(obj.durationMs) && obj.durationMs >= 0
      ? Math.floor(obj.durationMs)
      : 0;

  const playedAt =
    typeof obj.playedAt === 'number' && Number.isFinite(obj.playedAt) && obj.playedAt >= 0
      ? Math.floor(obj.playedAt)
      : 0;

  const game: SavedChessGame = {
    id: obj.id,
    mode: obj.mode as ChessStatsMode,
    outcome: obj.outcome as ChessStatsOutcome,
    endReason: obj.endReason as ChessStatsEndReason,
    endDetail: toSafeString(obj.endDetail),
    playerSide: obj.playerSide,
    playerName: toSafeString(obj.playerName, 'You'),
    opponentName: toSafeString(obj.opponentName, 'Opponent'),
    movesSan,
    durationMs,
    playedAt,
  };

  if (typeof obj.opponentLevel === 'number' && Number.isFinite(obj.opponentLevel)) {
    game.opponentLevel = Math.floor(obj.opponentLevel);
  }
  if (typeof obj.timeControlLabel === 'string' && obj.timeControlLabel.length > 0) {
    game.timeControlLabel = obj.timeControlLabel;
  }

  return game;
}

export function loadChessStats(storage?: ChessStorageLike | null): ChessStatsStore {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return emptyChessStatsStore();

  let raw: string | null = null;
  try {
    raw = target.getItem(CHESS_STATS_STORAGE_KEY);
  } catch {
    return emptyChessStatsStore();
  }

  if (!raw) return emptyChessStatsStore();

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return emptyChessStatsStore();
    }

    const obj = parsed as Record<string, unknown>;
    const rawTotals =
      obj.totals && typeof obj.totals === 'object'
        ? (obj.totals as Record<string, unknown>)
        : {};

    const totals: ChessStatsTotals = {
      played: toSafeCount(rawTotals.played),
      wins: toSafeCount(rawTotals.wins),
      losses: toSafeCount(rawTotals.losses),
      draws: toSafeCount(rawTotals.draws),
      computer: toSafeCount(rawTotals.computer),
      online: toSafeCount(rawTotals.online),
      local: toSafeCount(rawTotals.local),
    };

    const recentGames: SavedChessGame[] = [];
    const seenGameIds = new Set<string>();
    if (Array.isArray(obj.recentGames)) {
      for (const entry of obj.recentGames) {
        const sanitized = sanitizeSavedGame(entry);
        if (!sanitized || seenGameIds.has(sanitized.id)) continue;
        seenGameIds.add(sanitized.id);
        recentGames.push(sanitized);
        if (recentGames.length >= CHESS_MAX_SAVED_GAMES) break;
      }
    }

    const recordedGameIds: string[] = [];
    const seenIds = new Set<string>();
    if (Array.isArray(obj.recordedGameIds)) {
      for (const id of obj.recordedGameIds) {
        if (typeof id !== 'string' || id.trim().length === 0 || seenIds.has(id)) continue;
        seenIds.add(id);
        recordedGameIds.push(id);
        if (recordedGameIds.length >= CHESS_MAX_RECORDED_IDS) break;
      }
    }

    // Ensure every saved recent game id is tracked to prevent accidental double-counting.
    for (const g of recentGames) {
      if (recordedGameIds.length >= CHESS_MAX_RECORDED_IDS) break;
      if (!seenIds.has(g.id)) {
        seenIds.add(g.id);
        recordedGameIds.push(g.id);
      }
    }

    return {
      version: 1,
      totals,
      recentGames,
      recordedGameIds,
    };
  } catch {
    return emptyChessStatsStore();
  }
}

export function saveChessStats(
  store: ChessStatsStore,
  storage?: ChessStorageLike | null
): { saved: boolean; trimmed: boolean } {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return { saved: false, trimmed: false };

  const normalized: ChessStatsStore = {
    version: 1,
    totals: store.totals,
    recentGames: store.recentGames.slice(0, CHESS_MAX_SAVED_GAMES),
    recordedGameIds: store.recordedGameIds.slice(0, CHESS_MAX_RECORDED_IDS),
  };

  try {
    target.setItem(CHESS_STATS_STORAGE_KEY, JSON.stringify(normalized));
    return { saved: true, trimmed: false };
  } catch {
    // Storage may be full (QuotaExceededError). Keep totals & dedupe IDs intact
    // while progressively trimming saved move histories.
    const trimLimits = [50, 20, 5, 0];
    for (const limit of trimLimits) {
      try {
        const trimmedStore: ChessStatsStore = {
          version: 1,
          totals: normalized.totals,
          recentGames: normalized.recentGames.slice(0, limit),
          recordedGameIds: normalized.recordedGameIds,
        };
        target.setItem(CHESS_STATS_STORAGE_KEY, JSON.stringify(trimmedStore));
        return { saved: true, trimmed: true };
      } catch {
        // Continue trying smaller payloads.
      }
    }
    return { saved: false, trimmed: true };
  }
}

export function recordChessGame(
  game: SavedChessGame,
  storage?: ChessStorageLike | null
): { store: ChessStatsStore; recorded: boolean } {
  const current = loadChessStats(storage);
  if (!game.id || current.recordedGameIds.includes(game.id)) {
    return { store: current, recorded: false };
  }

  const sanitized = sanitizeSavedGame({
    ...game,
    movesSan: [...game.movesSan],
  });
  if (!sanitized) {
    return { store: current, recorded: false };
  }

  const nextTotals: ChessStatsTotals = {
    played: current.totals.played + 1,
    wins: current.totals.wins + (sanitized.outcome === 'win' ? 1 : 0),
    losses: current.totals.losses + (sanitized.outcome === 'loss' ? 1 : 0),
    draws: current.totals.draws + (sanitized.outcome === 'draw' ? 1 : 0),
    computer: current.totals.computer + (sanitized.mode === 'computer' ? 1 : 0),
    online: current.totals.online + (sanitized.mode === 'online' ? 1 : 0),
    local: current.totals.local + (sanitized.mode === 'local' ? 1 : 0),
  };

  const nextStore: ChessStatsStore = {
    version: 1,
    totals: nextTotals,
    recentGames: [sanitized, ...current.recentGames].slice(0, CHESS_MAX_SAVED_GAMES),
    recordedGameIds: [sanitized.id, ...current.recordedGameIds].slice(0, CHESS_MAX_RECORDED_IDS),
  };

  saveChessStats(nextStore, storage);
  notifyStatsUpdated();
  return { store: nextStore, recorded: true };
}

export function resetChessStats(storage?: ChessStorageLike | null): ChessStatsStore {
  const empty = emptyChessStatsStore();
  saveChessStats(empty, storage);
  notifyStatsUpdated();
  return empty;
}

export interface ChessRecordCounts {
  wins: number;
  losses: number;
  draws: number;
}

export interface ChessEndingCounts {
  checkmate: number;
  resign: number;
  timeout: number;
  draw: number;
  disconnect: number;
}

export interface ChessModeDetailedStats {
  played: number;
  wins: number;
  losses: number;
  draws: number;
  currentStreak: number;
  bestStreak: number;
  avgMoves: number;
  endings: ChessEndingCounts;
  recentGames: SavedChessGame[];
}

export interface ChessLocalDetailedStats {
  played: number;
  whiteWins: number;
  blackWins: number;
  draws: number;
  avgMoves: number;
  endings: ChessEndingCounts;
  recentGames: SavedChessGame[];
}

export interface ChessDetailedStats {
  computer: ChessModeDetailedStats & {
    byLevel: Record<number, ChessRecordCounts>;
  };
  online: ChessModeDetailedStats;
  local: ChessLocalDetailedStats;
}

const AI_LEVEL_LABELS = [
  'rookie',
  'casual',
  'club',
  'strong',
  'expert',
  'master',
  'grandmaster',
];

function inferOpponentLevelIndex(game: SavedChessGame): number | null {
  if (typeof game.opponentLevel === 'number' && game.opponentLevel >= 0 && game.opponentLevel < AI_LEVEL_LABELS.length) {
    return Math.floor(game.opponentLevel);
  }
  const lower = game.opponentName.toLowerCase();
  for (let i = AI_LEVEL_LABELS.length - 1; i >= 0; i -= 1) {
    if (lower.includes(AI_LEVEL_LABELS[i])) return i;
  }
  return null;
}

function emptyEndings(): ChessEndingCounts {
  return { checkmate: 0, resign: 0, timeout: 0, draw: 0, disconnect: 0 };
}

function computeStreaks(gamesNewestFirst: SavedChessGame[]): {
  currentStreak: number;
  bestStreak: number;
} {
  const chronological = [...gamesNewestFirst].sort((a, b) => a.playedAt - b.playedAt);
  let current = 0;
  let best = 0;
  for (const g of chronological) {
    if (g.outcome === 'win') {
      current += 1;
      if (current > best) best = current;
    } else {
      current = 0;
    }
  }
  return { currentStreak: current, bestStreak: best };
}

function computeAvgFullMoves(games: SavedChessGame[]): number {
  if (games.length === 0) return 0;
  const totalMoves = games.reduce((sum, g) => sum + Math.ceil(g.movesSan.length / 2), 0);
  return Math.round(totalMoves / games.length);
}

function tallyEndings(games: SavedChessGame[]): ChessEndingCounts {
  const endings = emptyEndings();
  for (const g of games) {
    endings[g.endReason] += 1;
  }
  return endings;
}

export function computeChessDetailedStats(store: ChessStatsStore): ChessDetailedStats {
  const sorted = [...store.recentGames].sort((a, b) => b.playedAt - a.playedAt);
  const computerGames = sorted.filter((g) => g.mode === 'computer');
  const onlineGames = sorted.filter((g) => g.mode === 'online');
  const localGames = sorted.filter((g) => g.mode === 'local');

  const computerStreaks = computeStreaks(computerGames);
  const onlineStreaks = computeStreaks(onlineGames);

  const byLevel: Record<number, ChessRecordCounts> = {};
  for (let i = 0; i < AI_LEVEL_LABELS.length; i += 1) {
    byLevel[i] = { wins: 0, losses: 0, draws: 0 };
  }
  for (const g of computerGames) {
    const idx = inferOpponentLevelIndex(g);
    if (idx === null) continue;
    if (g.outcome === 'win') byLevel[idx].wins += 1;
    else if (g.outcome === 'loss') byLevel[idx].losses += 1;
    else byLevel[idx].draws += 1;
  }

  let localWhiteWins = 0;
  let localBlackWins = 0;
  let localDraws = 0;
  for (const g of localGames) {
    if (g.outcome === 'draw') {
      localDraws += 1;
    } else if (g.endDetail && /\bwhite\b/i.test(g.endDetail) && /won|checkmate|victory/i.test(g.endDetail)) {
      localWhiteWins += 1;
    } else if (g.endDetail && /\bblack\b/i.test(g.endDetail) && /won|checkmate|victory/i.test(g.endDetail)) {
      localBlackWins += 1;
    } else if (g.outcome === 'win') {
      if (g.playerSide === 'w') localWhiteWins += 1;
      else localBlackWins += 1;
    } else {
      if (g.playerSide === 'w') localBlackWins += 1;
      else localWhiteWins += 1;
    }
  }

  return {
    computer: {
      played: Math.max(store.totals.computer, computerGames.length),
      wins: computerGames.filter((g) => g.outcome === 'win').length,
      losses: computerGames.filter((g) => g.outcome === 'loss').length,
      draws: computerGames.filter((g) => g.outcome === 'draw').length,
      currentStreak: computerStreaks.currentStreak,
      bestStreak: computerStreaks.bestStreak,
      avgMoves: computeAvgFullMoves(computerGames),
      endings: tallyEndings(computerGames),
      recentGames: computerGames,
      byLevel,
    },
    online: {
      played: Math.max(store.totals.online, onlineGames.length),
      wins: onlineGames.filter((g) => g.outcome === 'win').length,
      losses: onlineGames.filter((g) => g.outcome === 'loss').length,
      draws: onlineGames.filter((g) => g.outcome === 'draw').length,
      currentStreak: onlineStreaks.currentStreak,
      bestStreak: onlineStreaks.bestStreak,
      avgMoves: computeAvgFullMoves(onlineGames),
      endings: tallyEndings(onlineGames),
      recentGames: onlineGames,
    },
    local: {
      played: Math.max(store.totals.local, localGames.length),
      whiteWins: localWhiteWins,
      blackWins: localBlackWins,
      draws: localDraws,
      avgMoves: computeAvgFullMoves(localGames),
      endings: tallyEndings(localGames),
      recentGames: localGames,
    },
  };
}

export function mapChessEndReason(
  reason: string,
  onlineReason?: string | null,
  subtitle?: string | null
): ChessStatsEndReason {
  if (onlineReason === 'disconnect') return 'disconnect';
  if (onlineReason === 'timeout') return 'timeout';
  if (onlineReason === 'resign') return 'resign';
  if (onlineReason === 'checkmate') return 'checkmate';
  if (
    onlineReason === 'draw' ||
    onlineReason === 'stalemate' ||
    onlineReason === 'repetition' ||
    onlineReason === 'insufficient' ||
    onlineReason === 'fifty_move'
  ) {
    return 'draw';
  }

  if (reason === 'checkmate') return 'checkmate';
  if (reason === 'timeout') return 'timeout';
  if (reason === 'resign') {
    if (subtitle && /disconnect/i.test(subtitle)) {
      return 'disconnect';
    }
    return 'resign';
  }
  return 'draw';
}

export function formatChessModeLabel(mode: ChessStatsMode): string {
  switch (mode) {
    case 'computer':
      return 'Vs Computer';
    case 'online':
      return 'Rooms';
    case 'local':
      return 'Local';
  }
}

export function formatChessResultLabel(outcome: ChessStatsOutcome): string {
  switch (outcome) {
    case 'win':
      return 'Win';
    case 'loss':
      return 'Loss';
    case 'draw':
      return 'Draw';
  }
}

export function formatChessEndReason(reason: ChessStatsEndReason): string {
  switch (reason) {
    case 'checkmate':
      return 'Checkmate';
    case 'resign':
      return 'Resign';
    case 'timeout':
      return 'Timeout';
    case 'draw':
      return 'Draw';
    case 'disconnect':
      return 'Disconnect';
  }
}

export function formatChessGameDate(playedAt: number): string {
  if (!Number.isFinite(playedAt) || playedAt <= 0) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(playedAt));
  } catch {
    return new Date(playedAt).toISOString().slice(0, 10);
  }
}

export function formatChessGameTime(playedAt: number): string {
  if (!Number.isFinite(playedAt) || playedAt <= 0) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(playedAt));
  } catch {
    return new Date(playedAt).toISOString().slice(11, 16);
  }
}

export function formatChessGameDateGroup(playedAt: number, nowMs = Date.now()): string {
  if (!Number.isFinite(playedAt) || playedAt <= 0) return 'Unknown Date';
  const date = new Date(playedAt);
  const now = new Date(nowMs);
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return formatChessGameDate(playedAt);
}

export function formatChessDuration(durationMs: number): string | null {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return null;
  const totalSeconds = Math.floor(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const remMinutes = minutes % 60;
    return `${hours}h ${remMinutes}m`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

