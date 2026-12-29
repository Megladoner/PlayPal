import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHESS_MAX_SAVED_GAMES,
  CHESS_STATS_STORAGE_KEY,
  formatChessEndReason,
  formatChessModeLabel,
  formatChessResultLabel,
  loadChessStats,
  mapChessEndReason,
  recordChessGame,
  type ChessStorageLike,
  type SavedChessGame,
} from '../src/chess/chessStats.ts';

function createMemoryStorage(initial?: Record<string, string>): ChessStorageLike & {
  data: Map<string, string>;
} {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    data,
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

function makeGame(overrides: Partial<SavedChessGame> & { id: string }): SavedChessGame {
  return {
    mode: 'computer',
    outcome: 'win',
    endReason: 'checkmate',
    endDetail: 'Checkmate',
    playerSide: 'w',
    playerName: 'Alice',
    opponentName: 'Stockfish',
    movesSan: ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'],
    durationMs: 42_000,
    playedAt: 1_735_000_000_000,
    ...overrides,
  };
}

test('tracks totals per mode and result across all end reasons', () => {
  const storage = createMemoryStorage();

  recordChessGame(
    makeGame({ id: 'g1', mode: 'computer', outcome: 'win', endReason: 'checkmate' }),
    storage,
  );
  recordChessGame(
    makeGame({ id: 'g2', mode: 'online', outcome: 'loss', endReason: 'timeout' }),
    storage,
  );
  recordChessGame(
    makeGame({ id: 'g3', mode: 'local', outcome: 'draw', endReason: 'draw' }),
    storage,
  );
  recordChessGame(
    makeGame({ id: 'g4', mode: 'online', outcome: 'win', endReason: 'disconnect' }),
    storage,
  );
  recordChessGame(
    makeGame({ id: 'g5', mode: 'local', outcome: 'loss', endReason: 'resign' }),
    storage,
  );

  const loaded = loadChessStats(storage);
  assert.deepEqual(loaded.totals, {
    played: 5,
    wins: 2,
    losses: 2,
    draws: 1,
    computer: 1,
    online: 2,
    local: 2,
  });
  assert.equal(loaded.recentGames.length, 5);
  assert.equal(loaded.recentGames[0].id, 'g5');
  assert.equal(loaded.recentGames[1].endReason, 'disconnect');

  assert.equal(mapChessEndReason('resign', 'disconnect', 'Opponent disconnected'), 'disconnect');
  assert.equal(mapChessEndReason('resign', undefined, 'Opponent disconnected'), 'disconnect');
  assert.equal(mapChessEndReason('resign', undefined, 'White resigned'), 'resign');
  assert.equal(mapChessEndReason('timeout-draw'), 'draw');
  assert.equal(mapChessEndReason('stalemate'), 'draw');
  assert.equal(formatChessModeLabel('computer'), 'Vs Computer');
  assert.equal(formatChessModeLabel('online'), 'Rooms');
  assert.equal(formatChessModeLabel('local'), 'Local');
  assert.equal(formatChessResultLabel('win'), 'Win');
  assert.equal(formatChessEndReason('disconnect'), 'Disconnect');
});

test('prevents double counting for same game id while recording rematches as new games', () => {
  const storage = createMemoryStorage();
  const first = makeGame({
    id: 'online:ABC123:g1:1700000000',
    mode: 'online',
    outcome: 'win',
    endReason: 'checkmate',
  });

  const r1 = recordChessGame(first, storage);
  const r2 = recordChessGame(first, storage);
  const r3 = recordChessGame({ ...first, playedAt: first.playedAt + 90_000 }, storage);

  assert.equal(r1.recorded, true);
  assert.equal(r2.recorded, false);
  assert.equal(r3.recorded, false);

  const rematch = makeGame({
    id: 'online:ABC123:g2:1700000120',
    mode: 'online',
    outcome: 'loss',
    endReason: 'resign',
    playerSide: 'b',
  });
  const r4 = recordChessGame(rematch, storage);
  assert.equal(r4.recorded, true);

  const loaded = loadChessStats(storage);
  assert.deepEqual(loaded.totals, {
    played: 2,
    wins: 1,
    losses: 1,
    draws: 0,
    computer: 0,
    online: 2,
    local: 0,
  });
  assert.equal(loaded.recentGames.length, 2);
});

test('caps saved move history at 100 games while keeping totals forever', () => {
  const storage = createMemoryStorage();
  const totalGames = CHESS_MAX_SAVED_GAMES + 15;

  for (let i = 1; i <= totalGames; i++) {
    recordChessGame(
      makeGame({
        id: `game-${i}`,
        mode: i % 3 === 0 ? 'online' : i % 2 === 0 ? 'local' : 'computer',
        outcome: i % 5 === 0 ? 'draw' : i % 2 === 0 ? 'loss' : 'win',
        playedAt: 1_735_000_000_000 + i * 1000,
      }),
      storage,
    );
  }

  const loaded = loadChessStats(storage);
  assert.equal(loaded.totals.played, totalGames);
  assert.equal(loaded.recentGames.length, CHESS_MAX_SAVED_GAMES);
  assert.equal(loaded.recentGames[0].id, `game-${totalGames}`);
  assert.equal(loaded.recentGames[CHESS_MAX_SAVED_GAMES - 1].id, 'game-16');
});

test('recovers safely from corrupted stored data, bad entries, and unavailable storage', () => {
  const corrupted = createMemoryStorage({ [CHESS_STATS_STORAGE_KEY]: '{not valid json' });
  assert.deepEqual(loadChessStats(corrupted).totals.played, 0);
  assert.deepEqual(loadChessStats(corrupted).recentGames, []);

  const wrongType = createMemoryStorage({ [CHESS_STATS_STORAGE_KEY]: '"hello"' });
  assert.equal(loadChessStats(wrongType).totals.played, 0);

  const partial = createMemoryStorage({
    [CHESS_STATS_STORAGE_KEY]: JSON.stringify({
      version: 1,
      totals: { played: 4, wins: -2, losses: 'bad', draws: 1, computer: 2, online: 2, local: NaN },
      recentGames: [
        null,
        { id: 'bad-mode', mode: 'space', outcome: 'win', endReason: 'checkmate', playerSide: 'w' },
        makeGame({ id: 'valid-1', mode: 'online', outcome: 'draw', endReason: 'draw' }),
      ],
      recordedGameIds: [123, '', 'valid-1'],
    }),
  });
  const recovered = loadChessStats(partial);
  assert.deepEqual(recovered.totals, {
    played: 4,
    wins: 0,
    losses: 0,
    draws: 1,
    computer: 2,
    online: 2,
    local: 0,
  });
  assert.equal(recovered.recentGames.length, 1);
  assert.equal(recovered.recentGames[0].id, 'valid-1');

  // Unavailable storage should never throw
  assert.equal(loadChessStats(null).totals.played, 0);
  assert.doesNotThrow(() => {
    const res = recordChessGame(makeGame({ id: 'no-storage' }), null);
    assert.equal(res.recorded, true);
  });

  // QuotaExceededError should trim move histories while preserving totals
  let stored = '';
  const quotaStorage: ChessStorageLike = {
    getItem: (key) => (key === CHESS_STATS_STORAGE_KEY && stored ? stored : null),
    setItem: (_key, value) => {
      if (value.length > 500) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      stored = value;
    },
  };
  for (let i = 1; i <= 5; i++) {
    recordChessGame(
      makeGame({
        id: `q-${i}`,
        movesSan: Array.from({ length: 40 }, () => 'Nf3'),
      }),
      quotaStorage,
    );
  }
  const afterQuota = loadChessStats(quotaStorage);
  assert.equal(afterQuota.totals.played, 5);
  assert.equal(afterQuota.recentGames.length, 0);
  assert.equal(afterQuota.recordedGameIds.length, 5);
});
