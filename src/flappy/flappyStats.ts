import { createInitialState, createSeededRng, stepFlappyState, triggerFlap } from './flappyEngine';
import {
  DEFAULT_SETTINGS,
  loadFlappyPersistedData,
  type FlappyPersistedData,
  sanitizeSettings,
  type FlappySettings,
  type PipeStyle,
  type SkyChoice,
  type WeatherType,
} from './flappySettings';
import {
  FIXED_DT,
  type BirdColor,
  type FlappyEvent,
  type FlappyState,
  type MedalTier,
} from './flappyTypes';
import { notifyStatsUpdated } from '../sync/events.ts';

export const FLAPPY_STATS_STORAGE_KEY = 'playpal_flappy_stats_v1';
export const FLAPPY_MAX_REPLAYS = 100;
export const FLAPPY_MIN_REPLAY_SCORE = 10;
export const FLAPPY_MAX_RECORDED_IDS = 500;
export const FLAPPY_REPLAY_SETTLE_TICKS = 75; // ~1.25s post-crash card slide

export interface FlappyMedalCounts {
  bronze: number;
  silver: number;
  gold: number;
  platinum: number;
}

export interface FlappyStatsTotals {
  totalRuns: number;
  classicRuns: number;
  customRuns: number;
  bestClassicScore: number;
  bestCustomScore: number;
  totalPipes: number;
  onlineRuns: number;
  onlineWins: number;
  bestOnlineScore: number;
  medals: FlappyMedalCounts;
}

export interface SavedFlappyRun {
  id: string;
  score: number;
  isFair: boolean;
  medal: MedalTier;
  durationMs: number;
  playedAt: number;
  birdColor: BirdColor;
  skyTheme: SkyChoice;
  weather: WeatherType;
  pipeStyle: PipeStyle;
  settings: FlappySettings;
  seed: number;
  flapTicks: number[];
  totalTicks: number;
}

export const FLAPPY_MAX_ONLINE_RECENT = 30;
export type FlappyOnlineModeId =
  | 'standard'
  | 'last_bird'
  | 'time_attack'
  | 'squeeze'
  | 'turbo'
  | 'surprise';

export interface FlappyOnlineModeRecord {
  played: number;
  wins: number;
  bestScore: number;
}

export interface FlappyOnlineRecentMatch {
  id: string;
  kind: 'duel' | 'royale';
  mode: FlappyOnlineModeId;
  score: number;
  place: number;
  totalPlayers: number;
  won: boolean;
  tied: boolean;
  playedAt: number;
}

export interface FlappyOnlineDetails {
  losses: number;
  ties: number;
  currentStreak: number;
  bestStreak: number;
  byMode: Record<FlappyOnlineModeId, FlappyOnlineModeRecord>;
  recentMatches: FlappyOnlineRecentMatch[];
}

export interface FlappyStatsStore {
  version: 1;
  totals: FlappyStatsTotals;
  replays: SavedFlappyRun[];
  bestClassicReplay: SavedFlappyRun | null;
  recordedRunIds: string[];
  onlineDetails?: FlappyOnlineDetails;
}

export type FlappyStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const VALID_BIRD_COLORS = new Set<BirdColor>(['yellow', 'blue', 'red']);
const VALID_MEDALS = new Set<MedalTier>(['none', 'bronze', 'silver', 'gold', 'platinum']);
const VALID_SKIES = new Set<SkyChoice>(['day', 'night', 'auto']);
const VALID_WEATHER = new Set<WeatherType>(['clear', 'rain', 'snow', 'storm']);
const VALID_PIPES = new Set<PipeStyle>(['green', 'red', 'gold']);

function getDefaultStorage(): FlappyStorageLike | null {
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

export function emptyFlappyStatsTotals(): FlappyStatsTotals {
  return {
    totalRuns: 0,
    classicRuns: 0,
    customRuns: 0,
    bestClassicScore: 0,
    bestCustomScore: 0,
    totalPipes: 0,
    onlineRuns: 0,
    onlineWins: 0,
    bestOnlineScore: 0,
    medals: {
      bronze: 0,
      silver: 0,
      gold: 0,
      platinum: 0,
    },
  };
}

export const FLAPPY_ONLINE_MODE_IDS: FlappyOnlineModeId[] = [
  'standard',
  'last_bird',
  'time_attack',
  'squeeze',
  'turbo',
  'surprise',
];

const VALID_ONLINE_MODES = new Set<FlappyOnlineModeId>(FLAPPY_ONLINE_MODE_IDS);

export function emptyFlappyOnlineDetails(): FlappyOnlineDetails {
  return {
    losses: 0,
    ties: 0,
    currentStreak: 0,
    bestStreak: 0,
    byMode: {
      standard: { played: 0, wins: 0, bestScore: 0 },
      last_bird: { played: 0, wins: 0, bestScore: 0 },
      time_attack: { played: 0, wins: 0, bestScore: 0 },
      squeeze: { played: 0, wins: 0, bestScore: 0 },
      turbo: { played: 0, wins: 0, bestScore: 0 },
      surprise: { played: 0, wins: 0, bestScore: 0 },
    },
    recentMatches: [],
  };
}

function sanitizeOnlineModeRecord(raw: unknown): FlappyOnlineModeRecord {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    played: toSafeCount(o.played),
    wins: toSafeCount(o.wins),
    bestScore: toSafeCount(o.bestScore),
  };
}

function sanitizeOnlineRecentMatch(raw: unknown): FlappyOnlineRecentMatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id.trim()) return null;
  const mode: FlappyOnlineModeId = VALID_ONLINE_MODES.has(o.mode as FlappyOnlineModeId)
    ? (o.mode as FlappyOnlineModeId)
    : 'standard';
  return {
    id: o.id.trim(),
    kind: o.kind === 'royale' ? 'royale' : 'duel',
    mode,
    score: toSafeCount(o.score),
    place: Math.max(1, toSafeCount(o.place) || 1),
    totalPlayers: Math.max(1, toSafeCount(o.totalPlayers) || 2),
    won: Boolean(o.won),
    tied: Boolean(o.tied),
    playedAt: toSafeCount(o.playedAt),
  };
}

function sanitizeOnlineDetails(raw: unknown): FlappyOnlineDetails {
  const empty = emptyFlappyOnlineDetails();
  if (!raw || typeof raw !== 'object') return empty;
  const o = raw as Record<string, unknown>;
  const rawByMode = (o.byMode && typeof o.byMode === 'object' ? o.byMode : {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const recentMatches: FlappyOnlineRecentMatch[] = [];
  if (Array.isArray(o.recentMatches)) {
    for (const item of o.recentMatches) {
      const clean = sanitizeOnlineRecentMatch(item);
      if (!clean || seen.has(clean.id)) continue;
      seen.add(clean.id);
      recentMatches.push(clean);
      if (recentMatches.length >= FLAPPY_MAX_ONLINE_RECENT) break;
    }
  }
  return {
    losses: toSafeCount(o.losses),
    ties: toSafeCount(o.ties),
    currentStreak: toSafeCount(o.currentStreak),
    bestStreak: toSafeCount(o.bestStreak),
    byMode: {
      standard: sanitizeOnlineModeRecord(rawByMode.standard),
      last_bird: sanitizeOnlineModeRecord(rawByMode.last_bird),
      time_attack: sanitizeOnlineModeRecord(rawByMode.time_attack),
      squeeze: sanitizeOnlineModeRecord(rawByMode.squeeze),
      turbo: sanitizeOnlineModeRecord(rawByMode.turbo),
      surprise: sanitizeOnlineModeRecord(rawByMode.surprise),
    },
    recentMatches,
  };
}

export function emptyFlappyStatsStore(): FlappyStatsStore {
  return {
    version: 1,
    totals: emptyFlappyStatsTotals(),
    replays: [],
    bestClassicReplay: null,
    recordedRunIds: [],
    onlineDetails: emptyFlappyOnlineDetails(),
  };
}

function sanitizeFlapTicks(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const ticks: number[] = [];
  let last = -1;
  for (const val of raw) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) continue;
    const t = Math.floor(val);
    if (t > last) {
      ticks.push(t);
      last = t;
    }
    if (ticks.length >= 20_000) break;
  }
  return ticks;
}

function sanitizeSavedRun(raw: unknown): SavedFlappyRun | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || obj.id.trim().length === 0) return null;

  const isFair = Boolean(obj.isFair);
  const medal: MedalTier = VALID_MEDALS.has(obj.medal as MedalTier)
    ? (obj.medal as MedalTier)
    : 'none';
  const birdColor: BirdColor = VALID_BIRD_COLORS.has(obj.birdColor as BirdColor)
    ? (obj.birdColor as BirdColor)
    : 'yellow';
  const skyTheme: SkyChoice = VALID_SKIES.has(obj.skyTheme as SkyChoice)
    ? (obj.skyTheme as SkyChoice)
    : 'day';
  const weather: WeatherType = VALID_WEATHER.has(obj.weather as WeatherType)
    ? (obj.weather as WeatherType)
    : 'clear';
  const pipeStyle: PipeStyle = VALID_PIPES.has(obj.pipeStyle as PipeStyle)
    ? (obj.pipeStyle as PipeStyle)
    : 'green';
  const seed =
    typeof obj.seed === 'number' && Number.isFinite(obj.seed) ? obj.seed >>> 0 : 1;

  return {
    id: obj.id,
    score: toSafeCount(obj.score),
    isFair,
    medal: isFair ? medal : 'none',
    durationMs: toSafeCount(obj.durationMs),
    playedAt: toSafeCount(obj.playedAt),
    birdColor,
    skyTheme,
    weather,
    pipeStyle,
    settings: sanitizeSettings(obj.settings ?? DEFAULT_SETTINGS),
    seed,
    flapTicks: sanitizeFlapTicks(obj.flapTicks),
    totalTicks: Math.max(1, toSafeCount(obj.totalTicks)),
  };
}

export function loadFlappyStats(storage?: FlappyStorageLike | null): FlappyStatsStore {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return emptyFlappyStatsStore();

  let raw: string | null = null;
  try {
    raw = target.getItem(FLAPPY_STATS_STORAGE_KEY);
  } catch {
    return emptyFlappyStatsStore();
  }

  if (!raw) return emptyFlappyStatsStore();

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return emptyFlappyStatsStore();
    }

    const obj = parsed as Record<string, unknown>;
    const rawTotals =
      obj.totals && typeof obj.totals === 'object'
        ? (obj.totals as Record<string, unknown>)
        : {};
    const rawMedals =
      rawTotals.medals && typeof rawTotals.medals === 'object'
        ? (rawTotals.medals as Record<string, unknown>)
        : {};

    const totals: FlappyStatsTotals = {
      totalRuns: toSafeCount(rawTotals.totalRuns),
      classicRuns: toSafeCount(rawTotals.classicRuns),
      customRuns: toSafeCount(rawTotals.customRuns),
      bestClassicScore: toSafeCount(rawTotals.bestClassicScore),
      bestCustomScore: toSafeCount(rawTotals.bestCustomScore),
      totalPipes: toSafeCount(rawTotals.totalPipes),
      onlineRuns: toSafeCount(rawTotals.onlineRuns),
      onlineWins: toSafeCount(rawTotals.onlineWins),
      bestOnlineScore: toSafeCount(rawTotals.bestOnlineScore),
      medals: {
        bronze: toSafeCount(rawMedals.bronze),
        silver: toSafeCount(rawMedals.silver),
        gold: toSafeCount(rawMedals.gold),
        platinum: toSafeCount(rawMedals.platinum),
      },
    };

    const replays: SavedFlappyRun[] = [];
    const seen = new Set<string>();
    if (Array.isArray(obj.replays)) {
      for (const entry of obj.replays) {
        const sanitized = sanitizeSavedRun(entry);
        if (!sanitized || sanitized.score < FLAPPY_MIN_REPLAY_SCORE || seen.has(sanitized.id)) {
          continue;
        }
        seen.add(sanitized.id);
        replays.push(sanitized);
        if (replays.length >= FLAPPY_MAX_REPLAYS) break;
      }
    }

    const rawBestClassicReplay = sanitizeSavedRun(obj.bestClassicReplay);
    const bestClassicReplay =
      rawBestClassicReplay && rawBestClassicReplay.score >= FLAPPY_MIN_REPLAY_SCORE
        ? rawBestClassicReplay
        : null;

    const recordedRunIds: string[] = [];
    const seenIds = new Set<string>();
    if (Array.isArray(obj.recordedRunIds)) {
      for (const id of obj.recordedRunIds) {
        if (typeof id !== 'string' || id.trim().length === 0 || seenIds.has(id)) continue;
        seenIds.add(id);
        recordedRunIds.push(id);
        if (recordedRunIds.length >= FLAPPY_MAX_RECORDED_IDS) break;
      }
    }

    for (const r of replays) {
      if (recordedRunIds.length >= FLAPPY_MAX_RECORDED_IDS) break;
      if (!seenIds.has(r.id)) {
        seenIds.add(r.id);
        recordedRunIds.push(r.id);
      }
    }
    if (bestClassicReplay && !seenIds.has(bestClassicReplay.id) && recordedRunIds.length < FLAPPY_MAX_RECORDED_IDS) {
      recordedRunIds.push(bestClassicReplay.id);
    }

    return {
      version: 1,
      totals,
      replays,
      bestClassicReplay,
      recordedRunIds,
      onlineDetails: sanitizeOnlineDetails(obj.onlineDetails),
    };
  } catch {
    return emptyFlappyStatsStore();
  }
}

/** Local data with Best raised to the synced Classic best. Never lowers either side. */
export function loadReconciledFlappyData(
  local: FlappyPersistedData = loadFlappyPersistedData(),
  storage?: FlappyStorageLike | null,
): FlappyPersistedData {
  const synced = loadFlappyStats(storage).totals.bestClassicScore;
  return { ...local, bestScore: Math.max(local.bestScore, synced) };
}

export function saveFlappyStats(
  store: FlappyStatsStore,
  storage?: FlappyStorageLike | null,
): { saved: boolean; trimmed: boolean } {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return { saved: false, trimmed: false };

  const normalized: FlappyStatsStore = {
    version: 1,
    totals: store.totals,
    replays: store.replays.slice(0, FLAPPY_MAX_REPLAYS),
    bestClassicReplay: store.bestClassicReplay,
    recordedRunIds: store.recordedRunIds.slice(0, FLAPPY_MAX_RECORDED_IDS),
    onlineDetails: store.onlineDetails
      ? {
          ...store.onlineDetails,
          recentMatches: store.onlineDetails.recentMatches.slice(0, FLAPPY_MAX_ONLINE_RECENT),
        }
      : emptyFlappyOnlineDetails(),
  };

  try {
    target.setItem(FLAPPY_STATS_STORAGE_KEY, JSON.stringify(normalized));
    return { saved: true, trimmed: false };
  } catch {
    // Storage may be full (QuotaExceededError). Keep totals, bestClassicReplay, and dedupe IDs.
    const trimLimits = [50, 20, 10, 5, 1, 0];
    for (const limit of trimLimits) {
      try {
        const trimmedStore: FlappyStatsStore = {
          version: 1,
          totals: normalized.totals,
          replays: normalized.replays.slice(0, limit),
          bestClassicReplay: normalized.bestClassicReplay,
          recordedRunIds: normalized.recordedRunIds,
          onlineDetails: normalized.onlineDetails,
        };
        target.setItem(FLAPPY_STATS_STORAGE_KEY, JSON.stringify(trimmedStore));
        return { saved: true, trimmed: true };
      } catch {
        // Try smaller replay list
      }
    }
    return { saved: false, trimmed: true };
  }
}

export function resetFlappyStats(storage?: FlappyStorageLike | null): FlappyStatsStore {
  const empty = emptyFlappyStatsStore();
  saveFlappyStats(empty, storage);
  notifyStatsUpdated();
  return empty;
}

export function recordFlappyRun(
  run: SavedFlappyRun,
  storage?: FlappyStorageLike | null,
): { store: FlappyStatsStore; recorded: boolean } {
  const current = loadFlappyStats(storage);
  if (!run.id || current.recordedRunIds.includes(run.id)) {
    return { store: current, recorded: false };
  }

  const sanitized = sanitizeSavedRun(run);
  if (!sanitized || sanitized.score < FLAPPY_MIN_REPLAY_SCORE) {
    return { store: current, recorded: false };
  }

  const medals: FlappyMedalCounts = { ...current.totals.medals };
  if (sanitized.isFair && sanitized.medal !== 'none') {
    medals[sanitized.medal] += 1;
  }

  const nextTotals: FlappyStatsTotals = {
    ...current.totals,
    totalRuns: current.totals.totalRuns + 1,
    classicRuns: current.totals.classicRuns + (sanitized.isFair ? 1 : 0),
    customRuns: current.totals.customRuns + (sanitized.isFair ? 0 : 1),
    bestClassicScore: sanitized.isFair
      ? Math.max(current.totals.bestClassicScore, sanitized.score)
      : current.totals.bestClassicScore,
    bestCustomScore: !sanitized.isFair
      ? Math.max(current.totals.bestCustomScore, sanitized.score)
      : current.totals.bestCustomScore,
    totalPipes: current.totals.totalPipes + sanitized.score,
    medals,
  };

  let bestClassicReplay = current.bestClassicReplay;
  if (sanitized.isFair) {
    if (!bestClassicReplay || sanitized.score > bestClassicReplay.score) {
      bestClassicReplay = sanitized;
    }
  }

  const nextReplays = [sanitized, ...current.replays]
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, FLAPPY_MAX_REPLAYS);

  const nextStore: FlappyStatsStore = {
    version: 1,
    totals: nextTotals,
    replays: nextReplays,
    bestClassicReplay,
    recordedRunIds: [sanitized.id, ...current.recordedRunIds].slice(0, FLAPPY_MAX_RECORDED_IDS),
    onlineDetails: current.onlineDetails ?? emptyFlappyOnlineDetails(),
  };

  saveFlappyStats(nextStore, storage);
  notifyStatsUpdated();
  return { store: nextStore, recorded: true };
}

/**
 * Counts one finished online match. Kept apart from Practice totals, bests and replays,
 * because room modes use different speeds and gaps.
 */
export function recordFlappyOnlineMatch(
  match: {
    id: string;
    score: number;
    won: boolean;
    kind?: 'duel' | 'royale';
    mode?: FlappyOnlineModeId;
    place?: number;
    totalPlayers?: number;
    tied?: boolean;
    playedAt?: number;
  },
  storage?: FlappyStorageLike | null,
): boolean {
  const current = loadFlappyStats(storage);
  if (!match.id || current.recordedRunIds.includes(match.id)) return false;

  const safeScore = toSafeCount(match.score);
  const mode: FlappyOnlineModeId =
    match.mode && VALID_ONLINE_MODES.has(match.mode) ? match.mode : 'standard';
  const kind = match.kind === 'royale' ? 'royale' : 'duel';
  const tied = Boolean(match.tied) && !match.won;
  const lost = !match.won && !tied;
  const prevDetails = current.onlineDetails ?? emptyFlappyOnlineDetails();
  const prevMode = prevDetails.byMode[mode];
  const nextStreak = match.won ? prevDetails.currentStreak + 1 : 0;
  const playedAt =
    typeof match.playedAt === 'number' && Number.isFinite(match.playedAt) && match.playedAt > 0
      ? Math.floor(match.playedAt)
      : Date.now();

  const recentEntry: FlappyOnlineRecentMatch = {
    id: match.id,
    kind,
    mode,
    score: safeScore,
    place: Math.max(1, toSafeCount(match.place) || (match.won ? 1 : 2)),
    totalPlayers: Math.max(1, toSafeCount(match.totalPlayers) || 2),
    won: match.won,
    tied,
    playedAt,
  };

  saveFlappyStats(
    {
      ...current,
      totals: {
        ...current.totals,
        onlineRuns: current.totals.onlineRuns + 1,
        onlineWins: current.totals.onlineWins + (match.won ? 1 : 0),
        bestOnlineScore: Math.max(current.totals.bestOnlineScore, safeScore),
      },
      onlineDetails: {
        losses: prevDetails.losses + (lost ? 1 : 0),
        ties: prevDetails.ties + (tied ? 1 : 0),
        currentStreak: nextStreak,
        bestStreak: Math.max(prevDetails.bestStreak, nextStreak),
        byMode: {
          ...prevDetails.byMode,
          [mode]: {
            played: prevMode.played + 1,
            wins: prevMode.wins + (match.won ? 1 : 0),
            bestScore: Math.max(prevMode.bestScore, safeScore),
          },
        },
        recentMatches: [recentEntry, ...prevDetails.recentMatches].slice(0, FLAPPY_MAX_ONLINE_RECENT),
      },
      recordedRunIds: [match.id, ...current.recordedRunIds].slice(0, FLAPPY_MAX_RECORDED_IDS),
    },
    storage,
  );
  notifyStatsUpdated();
  return true;
}

/**
 * Returns up to the latest 100 saved replays (score >= 10) plus the Best Classic replay
 * (if older than the latest 100), sorted newest first without duplicates.
 */
export function getDisplayFlappyReplays(store: FlappyStatsStore): SavedFlappyRun[] {
  const list = [...store.replays];
  if (
    store.bestClassicReplay &&
    !list.some((item) => item.id === store.bestClassicReplay!.id)
  ) {
    list.push(store.bestClassicReplay);
  }
  return list.sort((a, b) => b.playedAt - a.playedAt);
}

export function getTotalMedalCount(medals: FlappyMedalCounts): number {
  return medals.bronze + medals.silver + medals.gold + medals.platinum;
}

/**
 * Deterministically simulates a saved replay from tick 0 up to `targetTick`.
 */
export function simulateFlappyReplayAtTick(
  run: SavedFlappyRun,
  targetTick: number,
): { state: FlappyState; events: FlappyEvent[] } {
  const clampedTarget = Math.max(0, Math.floor(targetTick));
  const settings = sanitizeSettings(run.settings);
  const state = createInitialState({
    birdColor: run.birdColor,
    bestScore: run.isFair ? run.score : 0,
    bestCustomScore: run.isFair ? 0 : run.score,
    settings,
  });
  state.isFairRun = run.isFair;

  const rng = createSeededRng(run.seed);
  const flapSet = new Set(run.flapTicks);
  const events: FlappyEvent[] = [];

  triggerFlap(state, [], settings);
  state.isFairRun = run.isFair;

  for (let t = 0; t < clampedTarget; t += 1) {
    if (t > 0 && flapSet.has(t) && state.phase === 'playing') {
      triggerFlap(state, [], settings);
    }
    const stepEvents = stepFlappyState(state, FIXED_DT, rng, settings);
    if (t === clampedTarget - 1) {
      events.push(...stepEvents);
    }
  }

  return { state, events };
}

export function createReplayRunner(run: SavedFlappyRun) {
  const settings = sanitizeSettings(run.settings);
  const state = createInitialState({
    birdColor: run.birdColor,
    bestScore: run.isFair ? run.score : 0,
    bestCustomScore: run.isFair ? 0 : run.score,
    settings,
  });
  state.isFairRun = run.isFair;
  const rng = createSeededRng(run.seed);
  const flapSet = new Set(run.flapTicks);
  let tick = 0;

  triggerFlap(state, [], settings);
  state.isFairRun = run.isFair;

  return {
    getState: () => state,
    getTick: () => tick,
    getSettings: () => settings,
    step: (): FlappyEvent[] => {
      const events: FlappyEvent[] = [];
      if (tick > 0 && flapSet.has(tick) && state.phase === 'playing') {
        triggerFlap(state, events, settings);
      }
      const stepEvents = stepFlappyState(state, FIXED_DT, rng, settings);
      events.push(...stepEvents);
      tick += 1;
      return events;
    },
  };
}

export function formatFlappyDate(playedAt: number): string {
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

export function formatFlappyTime(playedAt: number): string {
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

export function formatFlappyDateGroup(playedAt: number, nowMs = Date.now()): string {
  if (!Number.isFinite(playedAt) || playedAt <= 0) return 'Unknown Date';
  const date = new Date(playedAt);
  const now = new Date(nowMs);
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return formatFlappyDate(playedAt);
}

export function formatFlappyDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return '0:00';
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

export function formatFlappyMedalLabel(medal: MedalTier): string {
  switch (medal) {
    case 'bronze':
      return 'Bronze';
    case 'silver':
      return 'Silver';
    case 'gold':
      return 'Gold';
    case 'platinum':
      return 'Platinum';
    default:
      return '';
  }
}

export function formatFlappySkyLabel(sky: SkyChoice): string {
  if (sky === 'night') return 'Night';
  if (sky === 'auto') return 'Auto Sky';
  return 'Day';
}

export function formatFlappyBirdLabel(color: BirdColor): string {
  if (color === 'blue') return 'Blue';
  if (color === 'red') return 'Red';
  return 'Yellow';
}
