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

export interface FlappyStatsStore {
  version: 1;
  totals: FlappyStatsTotals;
  replays: SavedFlappyRun[];
  bestClassicReplay: SavedFlappyRun | null;
  recordedRunIds: string[];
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

export function emptyFlappyStatsStore(): FlappyStatsStore {
  return {
    version: 1,
    totals: emptyFlappyStatsTotals(),
    replays: [],
    bestClassicReplay: null,
    recordedRunIds: [],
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
  match: { id: string; score: number; won: boolean },
  storage?: FlappyStorageLike | null,
): boolean {
  const current = loadFlappyStats(storage);
  if (!match.id || current.recordedRunIds.includes(match.id)) return false;
  saveFlappyStats(
    {
      ...current,
      totals: {
        ...current.totals,
        onlineRuns: current.totals.onlineRuns + 1,
        onlineWins: current.totals.onlineWins + (match.won ? 1 : 0),
        bestOnlineScore: Math.max(current.totals.bestOnlineScore, toSafeCount(match.score)),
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
