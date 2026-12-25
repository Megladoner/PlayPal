import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPoolMatchToStats,
  createEmptyPoolStats,
  loadPoolStats,
  POOL_STATS_STORAGE_KEY,
  recordPoolMatch,
  resetPoolStats,
  sanitizePoolStats,
} from './poolStats';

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
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('createEmptyPoolStats returns zeroed structure across all tiers', () => {
  const empty = createEmptyPoolStats();
  assert.equal(empty.version, 1);
  assert.equal(empty.played, 0);
  assert.equal(empty.wins, 0);
  assert.equal(empty.losses, 0);
  assert.equal(empty.currentStreak, 0);
  assert.equal(empty.bestStreak, 0);
  assert.equal(empty.ballsPocketed, 0);
  assert.equal(empty.foulsCommitted, 0);
  assert.equal(empty.cleanEightBallWins, 0);
  assert.deepEqual(empty.vsAi.rookie, { wins: 0, losses: 0 });
  assert.deepEqual(empty.vsAi.casual, { wins: 0, losses: 0 });
  assert.deepEqual(empty.vsAi.club, { wins: 0, losses: 0 });
  assert.deepEqual(empty.vsAi.master, { wins: 0, losses: 0 });
  assert.deepEqual(empty.recentMatches, []);
});

test('records Vs AI wins, losses, streaks, and per-difficulty totals without double counting', () => {
  let store = createEmptyPoolStats();

  const w1 = applyPoolMatchToStats(store, {
    id: 'm1',
    mode: 'ai',
    result: 'win',
    opponentLabel: 'AI (Rookie)',
    difficulty: 'rookie',
    shotCount: 14,
    ballsPocketed: 8,
    foulsCommitted: 1,
    cleanEightBallWin: true,
    timestamp: 1000,
  });
  assert.equal(w1.recorded, true);
  store = w1.store;

  // Duplicate ID must be ignored
  const dup = applyPoolMatchToStats(store, {
    id: 'm1',
    mode: 'ai',
    result: 'win',
    opponentLabel: 'AI (Rookie)',
    difficulty: 'rookie',
    shotCount: 14,
    ballsPocketed: 8,
    foulsCommitted: 1,
    cleanEightBallWin: true,
    timestamp: 1001,
  });
  assert.equal(dup.recorded, false);
  store = dup.store;

  const w2 = applyPoolMatchToStats(store, {
    id: 'm2',
    mode: 'ai',
    result: 'win',
    opponentLabel: 'AI (Club)',
    difficulty: 'club',
    shotCount: 18,
    ballsPocketed: 8,
    foulsCommitted: 0,
    cleanEightBallWin: true,
    timestamp: 2000,
  });
  store = w2.store;

  const l1 = applyPoolMatchToStats(store, {
    id: 'm3',
    mode: 'ai',
    result: 'loss',
    opponentLabel: 'AI (Master)',
    difficulty: 'master',
    shotCount: 12,
    ballsPocketed: 4,
    foulsCommitted: 2,
    cleanEightBallWin: false,
    timestamp: 3000,
  });
  store = l1.store;

  assert.equal(store.played, 3);
  assert.equal(store.wins, 2);
  assert.equal(store.losses, 1);
  assert.equal(store.currentStreak, 0);
  assert.equal(store.bestStreak, 2);
  assert.equal(store.ballsPocketed, 20);
  assert.equal(store.foulsCommitted, 3);
  assert.equal(store.cleanEightBallWins, 2);
  assert.deepEqual(store.vsAi.rookie, { wins: 1, losses: 0 });
  assert.deepEqual(store.vsAi.club, { wins: 1, losses: 0 });
  assert.deepEqual(store.vsAi.master, { wins: 0, losses: 1 });
  assert.equal(store.recentMatches[0].id, 'm3');
});

test('local matches track separately from Vs AI win/loss/streak', () => {
  const storage = createMemoryStorage();
  const res = recordPoolMatch(
    {
      id: 'local-1',
      mode: 'local',
      result: 'win',
      opponentLabel: 'Rose',
      shotCount: 22,
      ballsPocketed: 6,
      foulsCommitted: 1,
      cleanEightBallWin: true,
    },
    storage,
  );
  assert.equal(res.recorded, true);

  const loaded = loadPoolStats(storage);
  assert.equal(loaded.played, 0);
  assert.equal(loaded.wins, 0);
  assert.equal(loaded.localPlayed, 1);
  assert.equal(loaded.localP1Wins, 1);
  assert.equal(loaded.ballsPocketed, 6);
  assert.equal(loaded.recentMatches[0].mode, 'local');
});

test('caps recentMatches list at 12 entries', () => {
  let store = createEmptyPoolStats();
  for (let i = 1; i <= 18; i += 1) {
    store = applyPoolMatchToStats(store, {
      id: `match-${i}`,
      mode: 'ai',
      result: i % 2 === 0 ? 'win' : 'loss',
      opponentLabel: 'AI (Casual)',
      difficulty: 'casual',
      shotCount: 10 + i,
      ballsPocketed: 5,
      foulsCommitted: 0,
      cleanEightBallWin: false,
      timestamp: i * 1000,
    }).store;
  }
  assert.equal(store.recentMatches.length, 12);
  assert.equal(store.recentMatches[0].id, 'match-18');
  assert.equal(store.recentMatches[11].id, 'match-7');
});

test('handles corrupted storage data and reset gracefully', () => {
  const storage = createMemoryStorage();
  storage.setItem(POOL_STATS_STORAGE_KEY, '{not valid json');
  const fromCorrupt = loadPoolStats(storage);
  assert.deepEqual(fromCorrupt, createEmptyPoolStats());

  const sanitized = sanitizePoolStats({
    wins: -5,
    losses: 'bad',
    vsAi: { master: { wins: 3.9, losses: null } },
  });
  assert.equal(sanitized.wins, 0);
  assert.equal(sanitized.losses, 0);
  assert.deepEqual(sanitized.vsAi.master, { wins: 3, losses: 0 });

  recordPoolMatch(
    {
      id: 'reset-me',
      mode: 'ai',
      result: 'win',
      opponentLabel: 'AI (Rookie)',
      difficulty: 'rookie',
      shotCount: 9,
      ballsPocketed: 8,
      foulsCommitted: 0,
      cleanEightBallWin: true,
    },
    storage,
  );
  assert.equal(loadPoolStats(storage).played, 1);

  const afterReset = resetPoolStats(storage);
  assert.deepEqual(afterReset, createEmptyPoolStats());
  assert.equal(loadPoolStats(storage).played, 0);
});
