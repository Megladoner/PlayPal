import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPoolMatchToStats,
  createEmptyPoolStats,
  loadPoolStats,
  MAX_REPLAY_SHOTS,
  MAX_STORED_REPLAYS,
  POOL_STATS_STORAGE_KEY,
  recordPoolMatch,
  resetPoolStats,
  sanitizePoolReplay,
  sanitizePoolStats,
  type PoolReplayData,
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

function makeSampleReplay(shotCount = 2, overrides?: Partial<PoolReplayData>): PoolReplayData {
  return {
    p1Name: 'Labbo',
    p2Name: 'Rose',
    mode: 'online',
    matchMode: '1v1',
    winnerSide: 'p1',
    reason: 'legal_8ball',
    shots: Array.from({ length: shotCount }, (_, i) => ({
      shooterSide: i % 2 === 0 ? 'p1' : 'p2',
      shooterName: i % 2 === 0 ? 'Labbo' : 'Rose',
      angle: 0.1 * i,
      power: 0.75,
      note: i === 0 ? 'Good break' : 'Sank solid 1',
    })),
    ...overrides,
  };
}

test('createEmptyPoolStats returns zeroed structure across all tiers and online formats', () => {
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
  assert.equal(empty.online.played, 0);
  assert.equal(empty.online.wins, 0);
  assert.equal(empty.online.losses, 0);
  assert.equal(empty.online.currentStreak, 0);
  assert.equal(empty.online.bestStreak, 0);
  assert.equal(empty.online.ballsPocketed, 0);
  assert.equal(empty.online.foulsCommitted, 0);
  assert.equal(empty.online.cleanEightBallWins, 0);
  assert.deepEqual(empty.online.byFormat['1v1'], { wins: 0, losses: 0 });
  assert.deepEqual(empty.online.byFormat['2v1'], { wins: 0, losses: 0 });
  assert.deepEqual(empty.online.byFormat['2v2'], { wins: 0, losses: 0 });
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
  assert.equal(store.online.played, 0);
  assert.equal(store.recentMatches[0].id, 'm3');
});

test('records online 1v1, 2v1, and 2v2 stats, streaks, and duplicate-ID protection separately from Vs AI', () => {
  let store = createEmptyPoolStats();

  const g1 = applyPoolMatchToStats(store, {
    id: 'online-ROOM1-1',
    mode: 'online',
    matchMode: '1v1',
    result: 'win',
    opponentLabel: 'Rival',
    shotCount: 16,
    ballsPocketed: 8,
    foulsCommitted: 0,
    cleanEightBallWin: true,
    replay: makeSampleReplay(3, { matchMode: '1v1' }),
    timestamp: 1000,
  });
  assert.equal(g1.recorded, true);
  store = g1.store;

  // Duplicate online ID must be ignored
  const dup = applyPoolMatchToStats(store, {
    id: 'online-ROOM1-1',
    mode: 'online',
    matchMode: '1v1',
    result: 'win',
    opponentLabel: 'Rival',
    shotCount: 16,
    ballsPocketed: 8,
    foulsCommitted: 0,
    cleanEightBallWin: true,
    timestamp: 1001,
  });
  assert.equal(dup.recorded, false);
  store = dup.store;

  store = applyPoolMatchToStats(store, {
    id: 'online-ROOM2-1',
    mode: 'online',
    matchMode: '2v1',
    result: 'win',
    opponentLabel: 'Team B',
    shotCount: 20,
    ballsPocketed: 6,
    foulsCommitted: 1,
    cleanEightBallWin: false,
    timestamp: 2000,
  }).store;

  store = applyPoolMatchToStats(store, {
    id: 'online-ROOM3-2',
    mode: 'online',
    matchMode: '2v2',
    result: 'loss',
    opponentLabel: 'Sharks',
    shotCount: 14,
    ballsPocketed: 3,
    foulsCommitted: 2,
    cleanEightBallWin: false,
    timestamp: 3000,
  }).store;

  // Vs AI counters remain untouched
  assert.equal(store.played, 0);
  assert.equal(store.wins, 0);
  assert.equal(store.currentStreak, 0);

  // Online counters track accurately
  assert.equal(store.online.played, 3);
  assert.equal(store.online.wins, 2);
  assert.equal(store.online.losses, 1);
  assert.equal(store.online.currentStreak, 0);
  assert.equal(store.online.bestStreak, 2);
  assert.equal(store.online.ballsPocketed, 17);
  assert.equal(store.online.foulsCommitted, 3);
  assert.equal(store.online.cleanEightBallWins, 1);
  assert.deepEqual(store.online.byFormat['1v1'], { wins: 1, losses: 0 });
  assert.deepEqual(store.online.byFormat['2v1'], { wins: 1, losses: 0 });
  assert.deepEqual(store.online.byFormat['2v2'], { wins: 0, losses: 1 });
  assert.equal(store.recentMatches[0].mode, 'online');
  assert.equal(store.recentMatches[0].matchMode, '2v2');
  assert.equal(store.recentMatches[2].replay?.shots.length, 3);
});

test('local matches track separately from Vs AI and Online win/loss/streak', () => {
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
  assert.equal(loaded.online.played, 0);
  assert.equal(loaded.localPlayed, 1);
  assert.equal(loaded.localP1Wins, 1);
  assert.equal(loaded.ballsPocketed, 6);
  assert.equal(loaded.recentMatches[0].mode, 'local');
});

test('migrates legacy v1 stats cleanly and skips unknown match modes', () => {
  const legacyV1 = {
    version: 1,
    played: 4,
    wins: 3,
    losses: 1,
    currentStreak: 2,
    bestStreak: 2,
    ballsPocketed: 28,
    foulsCommitted: 3,
    cleanEightBallWins: 2,
    vsAi: {
      rookie: { wins: 2, losses: 0 },
      casual: { wins: 1, losses: 1 },
      club: { wins: 0, losses: 0 },
      master: { wins: 0, losses: 0 },
    },
    localPlayed: 2,
    localP1Wins: 1,
    localP2Wins: 1,
    recentMatches: [
      {
        id: 'old-ai',
        mode: 'ai',
        opponentLabel: 'AI (Rookie)',
        difficulty: 'rookie',
        result: 'win',
        shotCount: 15,
        ballsPocketed: 8,
        timestamp: 500,
      },
      {
        id: 'unknown-mode',
        mode: 'tournament',
        opponentLabel: 'Weird',
        result: 'win',
        shotCount: 10,
        ballsPocketed: 5,
        timestamp: 600,
      },
    ],
    recordedMatchIds: ['old-ai'],
  };

  const migrated = sanitizePoolStats(legacyV1);
  assert.equal(migrated.played, 4);
  assert.equal(migrated.wins, 3);
  assert.equal(migrated.localPlayed, 2);
  assert.equal(migrated.online.played, 0);
  assert.deepEqual(migrated.online.byFormat['2v2'], { wins: 0, losses: 0 });
  // Unknown mode MUST be skipped, not coerced to 'local'
  assert.equal(migrated.recentMatches.length, 1);
  assert.equal(migrated.recentMatches[0].id, 'old-ai');
  assert.equal(migrated.recentMatches[0].mode, 'ai');
});

test('sanitizes replays, filters invalid shots, caps shots at 120, and caps stored replays at 8', () => {
  const sanitized = sanitizePoolReplay({
    p1Name: '  Alice  ',
    p2Name: 'Bob',
    mode: 'online',
    matchMode: '2v1',
    winnerSide: 'p2',
    reason: 'disconnect',
    shots: [
      { shooterSide: 'p1', shooterName: 'Alice', angle: Number.NaN, power: 0.5 },
      { shooterSide: 'p1', shooterName: 'Alice', angle: 0.5, power: 0 },
      ...Array.from({ length: 140 }, (_, i) => ({
        shooterSide: i % 2 === 0 ? 'p1' : 'p2',
        shooterName: i % 2 === 0 ? 'Alice' : 'Bob',
        angle: i * 0.01,
        power: i === 0 ? 1.8 : 0.6,
        cuePlacement: i === 2 ? { x: 120.456, y: 200.789 } : undefined,
        foul: i === 2 ? true : false,
      })),
    ],
  });

  assert.ok(sanitized);
  assert.equal(sanitized.p1Name, 'Alice');
  assert.equal(sanitized.matchMode, '2v1');
  assert.equal(sanitized.winnerSide, 'p2');
  assert.equal(sanitized.reason, 'disconnect');
  assert.equal(sanitized.shots.length, MAX_REPLAY_SHOTS);
  assert.equal(sanitized.shots[0].power, 1);
  assert.deepEqual(sanitized.shots[2].cuePlacement, { x: 120.46, y: 200.79 });
  assert.equal(sanitized.shots[2].foul, true);

  // Record 12 matches each with a replay -> only 8 newest keep replay
  let store = createEmptyPoolStats();
  for (let i = 1; i <= 12; i += 1) {
    store = applyPoolMatchToStats(store, {
      id: `replay-match-${i}`,
      mode: 'online',
      matchMode: '1v1',
      result: i % 2 === 0 ? 'win' : 'loss',
      opponentLabel: `Opp ${i}`,
      shotCount: 2,
      ballsPocketed: 4,
      foulsCommitted: 0,
      cleanEightBallWin: false,
      replay: makeSampleReplay(2),
      timestamp: i * 1000,
    }).store;
  }

  assert.equal(store.recentMatches.length, 12);
  const withReplays = store.recentMatches.filter((m) => Boolean(m.replay));
  assert.equal(withReplays.length, MAX_STORED_REPLAYS);
  assert.equal(store.recentMatches[0].id, 'replay-match-12');
  assert.ok(store.recentMatches[0].replay);
  assert.ok(store.recentMatches[7].replay);
  assert.equal(store.recentMatches[8].replay, undefined);
  assert.equal(store.recentMatches[11].replay, undefined);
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
