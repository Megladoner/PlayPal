import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySlingPuckMatchToStats,
  createEmptySlingPuckStats,
  loadSlingPuckStats,
  MAX_RECENT_MATCHES,
  MAX_RECORDED_MATCH_IDS,
  resetSlingPuckStats,
  sanitizeSlingPuckStats,
  saveSlingPuckStats,
  SLINGPUCK_STATS_STORAGE_KEY,
} from './slingPuckStats';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

test('tracks Vs AI W/L, streaks, fastestWinMs, totalPucksSlung, and per-difficulty breakdown', () => {
  let store = createEmptySlingPuckStats();

  // Win #1 vs Rookie (14.2s)
  let res = applySlingPuckMatchToStats(store, {
    id: 'm-1',
    mode: 'ai',
    difficulty: 'rookie',
    opponentLabel: 'AI (Rookie)',
    result: 'win',
    durationMs: 14200,
    pucksSlung: 9,
    timestamp: 1000,
  });
  assert.equal(res.recorded, true);
  store = res.store;

  assert.equal(store.played, 1);
  assert.equal(store.wins, 1);
  assert.equal(store.losses, 0);
  assert.equal(store.currentStreak, 1);
  assert.equal(store.bestStreak, 1);
  assert.equal(store.fastestWinMs, 14200);
  assert.equal(store.totalPucksSlung, 9);
  assert.deepEqual(store.vsAi.rookie, { wins: 1, losses: 0 });

  // Win #2 vs Master (9.5s — new fastest win!)
  res = applySlingPuckMatchToStats(store, {
    id: 'm-2',
    mode: 'ai',
    difficulty: 'master',
    opponentLabel: 'AI (Master)',
    result: 'win',
    durationMs: 9500,
    pucksSlung: 7,
    timestamp: 2000,
  });
  store = res.store;

  assert.equal(store.wins, 2);
  assert.equal(store.currentStreak, 2);
  assert.equal(store.bestStreak, 2);
  assert.equal(store.fastestWinMs, 9500);
  assert.equal(store.totalPucksSlung, 16);
  assert.deepEqual(store.vsAi.master, { wins: 1, losses: 0 });

  // Loss vs Club (3.0s — must NOT update fastestWinMs, resets currentStreak, preserves bestStreak)
  res = applySlingPuckMatchToStats(store, {
    id: 'm-3',
    mode: 'ai',
    difficulty: 'club',
    opponentLabel: 'AI (Club)',
    result: 'loss',
    durationMs: 3000,
    pucksSlung: 4,
    timestamp: 3000,
  });
  store = res.store;

  assert.equal(store.played, 3);
  assert.equal(store.wins, 2);
  assert.equal(store.losses, 1);
  assert.equal(store.currentStreak, 0);
  assert.equal(store.bestStreak, 2);
  assert.equal(store.fastestWinMs, 9500);
  assert.equal(store.totalPucksSlung, 20);
  assert.deepEqual(store.vsAi.club, { wins: 0, losses: 1 });
});

test('guards against duplicate match IDs so re-renders never double-count', () => {
  const initial = createEmptySlingPuckStats();
  const first = applySlingPuckMatchToStats(initial, {
    id: 'dup-1',
    mode: 'ai',
    difficulty: 'casual',
    opponentLabel: 'AI (Casual)',
    result: 'win',
    durationMs: 12000,
    pucksSlung: 8,
  });
  assert.equal(first.recorded, true);

  const second = applySlingPuckMatchToStats(first.store, {
    id: 'dup-1',
    mode: 'ai',
    difficulty: 'casual',
    opponentLabel: 'AI (Casual)',
    result: 'win',
    durationMs: 5000,
    pucksSlung: 6,
  });
  assert.equal(second.recorded, false);
  assert.equal(second.store.played, 1);
  assert.equal(second.store.wins, 1);
  assert.equal(second.store.fastestWinMs, 12000);
  assert.equal(second.store.totalPucksSlung, 8);
  assert.equal(second.store.recentMatches.length, 1);
});

test('tracks Local 2P matches separately from Vs AI W/L, streaks, and fastestWinMs', () => {
  let store = createEmptySlingPuckStats();
  store = applySlingPuckMatchToStats(store, {
    id: 'ai-1',
    mode: 'ai',
    difficulty: 'casual',
    opponentLabel: 'AI (Casual)',
    result: 'win',
    durationMs: 11000,
    pucksSlung: 6,
  }).store;

  store = applySlingPuckMatchToStats(store, {
    id: 'loc-1',
    mode: 'local',
    opponentLabel: 'Alex',
    result: 'loss', // P2 won
    durationMs: 4000,
    pucksSlung: 14,
  }).store;

  store = applySlingPuckMatchToStats(store, {
    id: 'loc-2',
    mode: 'local',
    opponentLabel: 'Sam',
    result: 'win', // P1 won
    durationMs: 3000,
    pucksSlung: 11,
  }).store;

  assert.equal(store.played, 1);
  assert.equal(store.wins, 1);
  assert.equal(store.losses, 0);
  assert.equal(store.currentStreak, 1);
  assert.equal(store.bestStreak, 1);
  assert.equal(store.fastestWinMs, 11000);
  assert.equal(store.totalPucksSlung, 6);
  assert.equal(store.localPlayed, 2);
  assert.equal(store.localP1Wins, 1);
  assert.equal(store.localP2Wins, 1);
  assert.equal(store.recentMatches.length, 3);
  assert.equal(store.recentMatches[0].mode, 'local');
});

test('caps recentMatches at 12 and recordedMatchIds at 500', () => {
  let store = createEmptySlingPuckStats();
  for (let i = 0; i < MAX_RECENT_MATCHES + 5; i += 1) {
    store = applySlingPuckMatchToStats(store, {
      id: `match-${i}`,
      mode: 'ai',
      difficulty: 'rookie',
      opponentLabel: 'AI (Rookie)',
      result: 'win',
      durationMs: 10000 + i * 100,
      pucksSlung: 5,
      timestamp: 1000 + i,
    }).store;
  }
  assert.equal(store.recentMatches.length, MAX_RECENT_MATCHES);
  assert.equal(store.recentMatches[0].id, `match-${MAX_RECENT_MATCHES + 4}`);

  const manyIds = Array.from({ length: MAX_RECORDED_MATCH_IDS + 25 }, (_, i) => `id-${i}`);
  const sanitized = sanitizeSlingPuckStats({ recordedMatchIds: manyIds });
  assert.equal(sanitized.recordedMatchIds.length, MAX_RECORDED_MATCH_IDS);
  assert.equal(sanitized.recordedMatchIds[0], 'id-25');
});

test('falls back safely on corrupt JSON and negative/invalid fields, persists & resets cleanly', () => {
  const storage = createMemoryStorage();
  assert.equal(SLINGPUCK_STATS_STORAGE_KEY, 'playpal_slingpuck_stats_v1');

  // Corrupt JSON string
  storage.setItem(SLINGPUCK_STATS_STORAGE_KEY, '{not-valid-json');
  assert.deepEqual(loadSlingPuckStats(storage), createEmptySlingPuckStats());

  // Malformed values sanitized cleanly
  const bad = sanitizeSlingPuckStats({
    played: -5,
    wins: Number.NaN,
    fastestWinMs: -100,
    totalPucksSlung: 'oops',
    vsAi: { rookie: { wins: 3.9, losses: -2 } },
    recentMatches: [{ id: '', mode: 'ai' }, { id: 'ok', mode: 'bogus' }],
  });
  assert.equal(bad.played, 0);
  assert.equal(bad.wins, 0);
  assert.equal(bad.fastestWinMs, null);
  assert.equal(bad.totalPucksSlung, 0);
  assert.deepEqual(bad.vsAi.rookie, { wins: 3, losses: 0 });
  assert.equal(bad.recentMatches.length, 0);

  // Save, load, and reset
  let store = createEmptySlingPuckStats();
  store = applySlingPuckMatchToStats(store, {
    id: 'save-1',
    mode: 'ai',
    difficulty: 'club',
    opponentLabel: 'AI (Club)',
    result: 'win',
    durationMs: 8500,
    pucksSlung: 6,
  }).store;
  assert.equal(saveSlingPuckStats(store, storage), true);
  assert.deepEqual(loadSlingPuckStats(storage), store);

  const cleared = resetSlingPuckStats(storage);
  assert.deepEqual(cleared, createEmptySlingPuckStats());
  assert.equal(storage.getItem(SLINGPUCK_STATS_STORAGE_KEY), null);
});

test('tracks Online 1v1 stats independently from Vs AI and Local with duplicate-ID guard', () => {
  let store = createEmptySlingPuckStats();

  // Seed one Vs AI win and one Local match
  store = applySlingPuckMatchToStats(store, {
    id: 'ai-seed',
    mode: 'ai',
    difficulty: 'club',
    opponentLabel: 'AI (Club)',
    result: 'win',
    durationMs: 12000,
    pucksSlung: 8,
  }).store;

  store = applySlingPuckMatchToStats(store, {
    id: 'loc-seed',
    mode: 'local',
    opponentLabel: 'Jordan',
    result: 'win',
    durationMs: 9000,
    pucksSlung: 14,
  }).store;

  // Online win #1
  let res = applySlingPuckMatchToStats(store, {
    id: 'online-ROOM12-1',
    mode: 'online',
    opponentLabel: 'Taylor',
    result: 'win',
    durationMs: 8400,
    pucksSlung: 6,
  });
  assert.equal(res.recorded, true);
  store = res.store;

  // Duplicate online match ID must be ignored
  res = applySlingPuckMatchToStats(store, {
    id: 'online-ROOM12-1',
    mode: 'online',
    opponentLabel: 'Taylor',
    result: 'win',
    durationMs: 4000,
    pucksSlung: 5,
  });
  assert.equal(res.recorded, false);

  // Online win #2 (faster win)
  store = applySlingPuckMatchToStats(store, {
    id: 'online-ROOM12-2',
    mode: 'online',
    opponentLabel: 'Taylor',
    result: 'win',
    durationMs: 6200,
    pucksSlung: 5,
  }).store;

  // Online loss (resets current streak, preserves bestStreak and fastestWinMs)
  store = applySlingPuckMatchToStats(store, {
    id: 'online-ROOM12-3',
    mode: 'online',
    opponentLabel: 'Riley',
    result: 'loss',
    durationMs: 2500,
    pucksSlung: 3,
  }).store;

  // Online section assertions
  assert.deepEqual(store.online, {
    played: 3,
    wins: 2,
    losses: 1,
    currentStreak: 0,
    bestStreak: 2,
    fastestWinMs: 6200,
    totalPucksSlung: 14,
  });

  // Vs AI and Local must remain untouched
  assert.equal(store.played, 1);
  assert.equal(store.wins, 1);
  assert.equal(store.currentStreak, 1);
  assert.equal(store.fastestWinMs, 12000);
  assert.equal(store.totalPucksSlung, 8);
  assert.equal(store.localPlayed, 1);
  assert.equal(store.localP1Wins, 1);
  assert.equal(store.recentMatches[0].mode, 'online');
});

test('sanitizes legacy v1 stats JSON without online section seamlessly', () => {
  const migrated = sanitizeSlingPuckStats({
    version: 1,
    played: 4,
    wins: 3,
    losses: 1,
    currentStreak: 2,
    bestStreak: 2,
    fastestWinMs: 7500,
    totalPucksSlung: 24,
    localPlayed: 1,
    localP1Wins: 1,
    localP2Wins: 0,
  });
  assert.equal(migrated.played, 4);
  assert.deepEqual(migrated.online, {
    played: 0,
    wins: 0,
    losses: 0,
    currentStreak: 0,
    bestStreak: 0,
    fastestWinMs: null,
    totalPucksSlung: 0,
  });
});
