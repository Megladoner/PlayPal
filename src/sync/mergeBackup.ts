import {
  CARROM_STATS_STORAGE_KEY,
  loadCarromStats,
  saveCarromStats,
  type CarromStatsStore,
} from '../carrom/carromStats.ts';
import {
  CHESS_MAX_RECORDED_IDS,
  CHESS_MAX_SAVED_GAMES,
  CHESS_STATS_STORAGE_KEY,
  loadChessStats,
  saveChessStats,
  type ChessStatsStore,
} from '../chess/chessStats.ts';
import {
  emptyFlappyOnlineDetails,
  FLAPPY_MAX_ONLINE_RECENT,
  FLAPPY_MAX_RECORDED_IDS,
  FLAPPY_MAX_REPLAYS,
  FLAPPY_STATS_STORAGE_KEY,
  loadFlappyStats,
  saveFlappyStats,
  type FlappyStatsStore,
} from '../flappy/flappyStats.ts';
import { createEmptyLudoStats, PROFILE_STORAGE_KEY, type LudoProfileStats } from '../profile/profileStore.ts';

export interface BackupPayload {
  ludoStats: LudoProfileStats;
  chess: ChessStatsStore;
  flappy: FlappyStatsStore;
  carrom: CarromStatsStore;
}

export type BackupStorage = Pick<Storage, 'getItem' | 'setItem'>;

const CARROM_MAX_RECORDED_IDS = 500;
const CARROM_MAX_RECENT_MATCHES = 30;

function parse(raw: string | null): any {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function maxCounts<T extends object>(a: T, b: T): T {
  const out: any = {};
  for (const key of Object.keys(a)) {
    const x = (a as any)[key];
    const y = (b as any)[key];
    out[key] = typeof x === 'object' ? maxCounts(x, y) : Math.max(x, y);
  }
  return out;
}

/** The games this build knows, run through the same sanitizers the games use. */
export function knownGames(raw: unknown): BackupPayload {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const read = (value: unknown) => ({ getItem: () => JSON.stringify(value ?? null), setItem: () => {} });
  const ludo = createEmptyLudoStats();
  for (const key of Object.keys(ludo)) ludo[key] = count((source.ludoStats as any)?.[key]);
  return {
    ludoStats: ludo,
    chess: loadChessStats(read(source.chess)),
    flappy: loadFlappyStats(read(source.flappy)),
    carrom: loadCarromStats(read(source.carrom) as unknown as Storage),
  };
}

export function emptyBackup(): BackupPayload {
  return knownGames(null);
}

function unionById<T extends { id: string; playedAt: number }>(local: T[], remote: T[], cap: number): T[] {
  const byId = new Map([...local, ...remote].map((item) => [item.id, item]));
  return [...byId.values()]
    .sort((a, b) => b.playedAt - a.playedAt || a.id.localeCompare(b.id))
    .slice(0, cap);
}

/** IDs only the local device knows are the new ones; the rest keep the server's order. */
function onlyIn(local: string[], remote: string[]): string[] {
  const known = new Set(remote);
  return local.filter((id) => !known.has(id));
}

export function mergeBackup(local: unknown, remote: unknown): BackupPayload {
  const a = knownGames(local);
  const b = remote ? knownGames(remote) : a;

  const bestA = a.flappy.bestClassicReplay;
  const bestB = b.flappy.bestClassicReplay;

  return {
    // Games added after this build was made are carried along untouched, so an old tab cannot erase them.
    ...(local as object),
    ...(remote as object),
    ludoStats: maxCounts(a.ludoStats, b.ludoStats),
    chess: {
      version: 1,
      totals: maxCounts(a.chess.totals, b.chess.totals),
      recentGames: unionById(a.chess.recentGames, b.chess.recentGames, CHESS_MAX_SAVED_GAMES),
      // Chess and Flappy keep IDs newest-first.
      recordedGameIds: [
        ...onlyIn(a.chess.recordedGameIds, b.chess.recordedGameIds),
        ...b.chess.recordedGameIds,
      ].slice(0, CHESS_MAX_RECORDED_IDS),
    },
    flappy: {
      version: 1,
      totals: maxCounts(a.flappy.totals, b.flappy.totals),
      replays: unionById(a.flappy.replays, b.flappy.replays, FLAPPY_MAX_REPLAYS),
      bestClassicReplay: bestA && (!bestB || bestA.score > bestB.score) ? bestA : bestB,
      recordedRunIds: [
        ...onlyIn(a.flappy.recordedRunIds, b.flappy.recordedRunIds),
        ...b.flappy.recordedRunIds,
      ].slice(0, FLAPPY_MAX_RECORDED_IDS),
      onlineDetails: (() => {
        const odA = a.flappy.onlineDetails ?? emptyFlappyOnlineDetails();
        const odB = b.flappy.onlineDetails ?? emptyFlappyOnlineDetails();
        return {
          losses: Math.max(odA.losses, odB.losses),
          ties: Math.max(odA.ties, odB.ties),
          currentStreak: Math.max(odA.currentStreak, odB.currentStreak),
          bestStreak: Math.max(odA.bestStreak, odB.bestStreak),
          byMode: maxCounts(odA.byMode, odB.byMode),
          recentMatches: unionById(odA.recentMatches, odB.recentMatches, FLAPPY_MAX_ONLINE_RECENT),
        };
      })(),
    },
    carrom: {
      version: 1,
      totals: maxCounts(a.carrom.totals, b.carrom.totals),
      vsAi: maxCounts(a.carrom.vsAi, b.carrom.vsAi),
      online: maxCounts(a.carrom.online, b.carrom.online),
      local: maxCounts(a.carrom.local, b.carrom.local),
      byMatchMode: maxCounts(a.carrom.byMatchMode, b.carrom.byMatchMode),
      recentMatches: unionById(a.carrom.recentMatches, b.carrom.recentMatches, CARROM_MAX_RECENT_MATCHES),
      // Carrom keeps IDs newest-last.
      recordedGameIds: [
        ...b.carrom.recordedGameIds,
        ...onlyIn(a.carrom.recordedGameIds, b.carrom.recordedGameIds),
      ].slice(-CARROM_MAX_RECORDED_IDS),
    },
  };
}

export function readLocalBackup(storage: BackupStorage): BackupPayload {
  return knownGames({
    ludoStats: parse(storage.getItem(PROFILE_STORAGE_KEY))?.stats?.ludo,
    chess: parse(storage.getItem(CHESS_STATS_STORAGE_KEY)),
    flappy: parse(storage.getItem(FLAPPY_STATS_STORAGE_KEY)),
    carrom: parse(storage.getItem(CARROM_STATS_STORAGE_KEY)),
  });
}

/** Writes stats only; the local name and avatar fields are left as they are. */
export function applyBackup(storage: BackupStorage, backup: BackupPayload): void {
  const profile = parse(storage.getItem(PROFILE_STORAGE_KEY));
  if (profile) {
    profile.stats = { ...profile.stats, ludo: backup.ludoStats };
    try {
      storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Storage full: keep the existing profile.
    }
  }
  saveChessStats(backup.chess, storage);
  saveFlappyStats(backup.flappy, storage);
  saveCarromStats(backup.carrom, storage as Storage);
}
