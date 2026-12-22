import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialState,
  createSeededRng,
  stepFlappyState,
  triggerFlap,
} from './flappyEngine';
import { DEFAULT_SETTINGS } from './flappySettings';
import {
  FLAPPY_MAX_REPLAYS,
  FLAPPY_MIN_REPLAY_SCORE,
  FLAPPY_STATS_STORAGE_KEY,
  getDisplayFlappyReplays,
  loadFlappyStats,
  recordFlappyRun,
  simulateFlappyReplayAtTick,
  type FlappyStorageLike,
  type SavedFlappyRun,
} from './flappyStats';
import { FIXED_DT } from './flappyTypes';

function createMemoryStorage(): FlappyStorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function makeRun(overrides: Partial<SavedFlappyRun> & { id: string }): SavedFlappyRun {
  return {
    score: 0,
    isFair: true,
    medal: 'none',
    durationMs: 4000,
    playedAt: Date.now(),
    birdColor: 'yellow',
    skyTheme: 'day',
    weather: 'clear',
    pipeStyle: 'green',
    settings: { ...DEFAULT_SETTINGS },
    seed: 12345,
    flapTicks: [0, 30, 60],
    totalTicks: 180,
    ...overrides,
  };
}

test('tracks totals for Classic/Custom, pipes, medals, and prevents double recording', () => {
  const storage = createMemoryStorage();

  const r1 = recordFlappyRun(
    makeRun({ id: 'run-1', score: 12, isFair: true, medal: 'bronze', playedAt: 1000 }),
    storage,
  );
  assert.equal(r1.recorded, true);

  // Duplicate id must not double count
  const dup = recordFlappyRun(
    makeRun({ id: 'run-1', score: 12, isFair: true, medal: 'bronze', playedAt: 1000 }),
    storage,
  );
  assert.equal(dup.recorded, false);

  recordFlappyRun(
    makeRun({ id: 'run-2', score: 31, isFair: true, medal: 'gold', playedAt: 2000 }),
    storage,
  );
  recordFlappyRun(
    makeRun({
      id: 'run-3',
      score: 45,
      isFair: false,
      medal: 'platinum', // must be ignored for custom runs
      playedAt: 3000,
      settings: { ...DEFAULT_SETTINGS, godMode: true },
    }),
    storage,
  );

  const loaded = loadFlappyStats(storage);
  assert.equal(loaded.totals.totalRuns, 3);
  assert.equal(loaded.totals.classicRuns, 2);
  assert.equal(loaded.totals.customRuns, 1);
  assert.equal(loaded.totals.bestClassicScore, 31);
  assert.equal(loaded.totals.bestCustomScore, 45);
  assert.equal(loaded.totals.totalPipes, 88);
  assert.equal(loaded.totals.medals.bronze, 1);
  assert.equal(loaded.totals.medals.gold, 1);
  assert.equal(loaded.totals.medals.platinum, 0);
  assert.equal(loaded.bestClassicReplay?.id, 'run-2');
});

test('ignores runs below score 10 in both lifetime stats totals and replays', () => {
  const storage = createMemoryStorage();

  const r0 = recordFlappyRun(
    makeRun({ id: 'low-0', score: 0, isFair: true, medal: 'none', playedAt: 1000 }),
    storage,
  );
  const r9 = recordFlappyRun(
    makeRun({ id: 'low-9', score: 9, isFair: true, medal: 'none', playedAt: 2000 }),
    storage,
  );
  const rCustom8 = recordFlappyRun(
    makeRun({ id: 'low-custom-8', score: 8, isFair: false, medal: 'none', playedAt: 3000 }),
    storage,
  );
  assert.equal(r0.recorded, false);
  assert.equal(r9.recorded, false);
  assert.equal(rCustom8.recorded, false);

  const r10 = recordFlappyRun(
    makeRun({ id: 'qualify-10', score: 10, isFair: true, medal: 'bronze', playedAt: 4000 }),
    storage,
  );
  assert.equal(r10.recorded, true);

  const loaded = loadFlappyStats(storage);
  assert.equal(FLAPPY_MIN_REPLAY_SCORE, 10);
  assert.equal(loaded.totals.totalRuns, 1);
  assert.equal(loaded.totals.classicRuns, 1);
  assert.equal(loaded.totals.customRuns, 0);
  assert.equal(loaded.totals.bestClassicScore, 10);
  assert.equal(loaded.totals.bestCustomScore, 0);
  assert.equal(loaded.totals.totalPipes, 10);
  assert.deepEqual(
    loaded.replays.map((r) => r.id),
    ['qualify-10'],
  );
  assert.equal(loaded.bestClassicReplay?.id, 'qualify-10');
});

test('caps latest replays at 100 while preserving Best Classic replay even if older', () => {
  const storage = createMemoryStorage();

  // First run is our Best Classic score (42)
  recordFlappyRun(
    makeRun({ id: 'best-old', score: 42, isFair: true, medal: 'platinum', playedAt: 1000 }),
    storage,
  );

  // Add 105 newer qualifying runs (score >= 10) with lower scores
  for (let i = 1; i <= 105; i += 1) {
    recordFlappyRun(
      makeRun({
        id: `newer-${i}`,
        score: 10 + (i % 15),
        isFair: true,
        medal: 'bronze',
        playedAt: 1000 + i * 1000,
      }),
      storage,
    );
  }

  const loaded = loadFlappyStats(storage);
  assert.equal(FLAPPY_MAX_REPLAYS, 100);
  assert.equal(loaded.totals.totalRuns, 106);
  assert.equal(loaded.replays.length, FLAPPY_MAX_REPLAYS);
  assert.equal(loaded.replays.some((r) => r.id === 'best-old'), false);
  assert.equal(loaded.bestClassicReplay?.id, 'best-old');

  const display = getDisplayFlappyReplays(loaded);
  assert.equal(display.length, FLAPPY_MAX_REPLAYS + 1);
  assert.equal(display.some((r) => r.id === 'best-old'), true);
  assert.equal(display[0]?.id, 'newer-105');
});

test('handles missing and corrupt storage gracefully', () => {
  const storage = createMemoryStorage();
  const empty = loadFlappyStats(storage);
  assert.equal(empty.totals.totalRuns, 0);
  assert.deepEqual(empty.replays, []);

  storage.setItem(FLAPPY_STATS_STORAGE_KEY, '{corrupt json');
  const corrupt = loadFlappyStats(storage);
  assert.equal(corrupt.totals.totalRuns, 0);
  assert.equal(corrupt.bestClassicReplay, null);

  storage.setItem(
    FLAPPY_STATS_STORAGE_KEY,
    JSON.stringify({
      version: 1,
      totals: { totalRuns: -5, classicRuns: 'nope', medals: { gold: 2 } },
      replays: [
        null,
        { id: '' },
        { id: 'too-low', score: 7, isFair: true, seed: 98, totalTicks: 100 },
        { id: 'ok-1', score: 12, isFair: true, seed: 99, totalTicks: 100 },
      ],
      bestClassicReplay: { id: 'too-low-best', score: 9, isFair: true, seed: 77, totalTicks: 100 },
    }),
  );
  const partial = loadFlappyStats(storage);
  assert.equal(partial.totals.totalRuns, 0);
  assert.equal(partial.totals.medals.gold, 2);
  assert.equal(partial.replays.length, 1);
  assert.equal(partial.replays[0]?.id, 'ok-1');
  assert.equal(partial.bestClassicReplay, null);
});

test('deterministic replay simulation matches live recorded score and final phase', () => {
  const seed = 987654321;
  const settings = { ...DEFAULT_SETTINGS, movingPipes: true };
  const liveState = createInitialState({ birdColor: 'blue', settings });
  const rng = createSeededRng(seed);
  const flapTicks: number[] = [0];

  triggerFlap(liveState, [], settings);
  let ticks = 0;

  // Fly with a simple periodic flap pattern until game over
  while (liveState.phase === 'playing' && ticks < 1800) {
    if (ticks > 0 && ticks % 28 === 0) {
      flapTicks.push(ticks);
      triggerFlap(liveState, [], settings);
    }
    stepFlappyState(liveState, FIXED_DT, rng, settings);
    ticks += 1;
  }

  const saved = makeRun({
    id: 'det-run',
    score: liveState.score,
    isFair: false,
    birdColor: 'blue',
    settings,
    seed,
    flapTicks,
    totalTicks: ticks,
  });

  const replayed = simulateFlappyReplayAtTick(saved, ticks);
  assert.equal(replayed.state.score, liveState.score);
  assert.equal(replayed.state.phase, liveState.phase);
  assert.equal(replayed.state.birdY, liveState.birdY);
});
