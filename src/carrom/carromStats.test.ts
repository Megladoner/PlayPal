import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CARROM_STATS_STORAGE_KEY,
  createEmptyCarromStatsStore,
  loadCarromStats,
  recordCarromGame,
} from './carromStats';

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
      return map.has(key) ? (map.get(key) ?? null) : null;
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

test('carromStats records totals across local, vsAi, and online modes and outcomes', () => {
  const storage = createMemoryStorage();

  // Local win as white
  const r1 = recordCarromGame(
    {
      id: 'local:1',
      mode: 'local',
      playerSide: 'white',
      winner: 'white',
      coinsPotted: 9,
      queenCovered: true,
    },
    storage,
  );
  assert.equal(r1.recorded, true);

  // Vs AI loss as black
  const r2 = recordCarromGame(
    {
      id: 'local:2',
      mode: 'computer',
      playerSide: 'black',
      winner: 'white',
      coinsPotted: 5,
      queenCovered: false,
    },
    storage,
  );
  assert.equal(r2.recorded, true);

  // Online draw as white
  const r3 = recordCarromGame(
    {
      id: 'online:ROOM12:g1',
      mode: 'online',
      playerSide: 'white',
      winner: 'draw',
      coinsPotted: 6,
      queenCovered: true,
    },
    storage,
  );
  assert.equal(r3.recorded, true);

  const loaded = loadCarromStats(storage);
  assert.deepEqual(loaded.totals, {
    played: 3,
    vsAi: 1,
    online: 1,
    local: 1,
    wins: 1,
    losses: 1,
    draws: 1,
    coinsPotted: 20,
    queensCovered: 2,
  });

  // Verify no replays or shot history fields are persisted
  const raw = JSON.parse(storage.getItem(CARROM_STATS_STORAGE_KEY) ?? '{}');
  assert.equal('replays' in raw, false);
  assert.equal('history' in raw, false);
  assert.equal('shots' in raw, false);
});

test('carromStats avoids double counting the same game id and records rematches separately', () => {
  const storage = createMemoryStorage();

  const first = recordCarromGame(
    {
      id: 'online:ABCD12:g1',
      mode: 'online',
      playerSide: 'white',
      winner: 'white',
      coinsPotted: 7,
      queenCovered: false,
    },
    storage,
  );
  assert.equal(first.recorded, true);

  const duplicate = recordCarromGame(
    {
      id: 'online:ABCD12:g1',
      mode: 'online',
      playerSide: 'white',
      winner: 'white',
      coinsPotted: 7,
      queenCovered: false,
    },
    storage,
  );
  assert.equal(duplicate.recorded, false);

  const rematch = recordCarromGame(
    {
      id: 'online:ABCD12:g2',
      mode: 'online',
      playerSide: 'black',
      winner: 'black',
      coinsPotted: 9,
      queenCovered: true,
    },
    storage,
  );
  assert.equal(rematch.recorded, true);

  const loaded = loadCarromStats(storage);
  assert.deepEqual(loaded.totals, {
    played: 2,
    vsAi: 0,
    online: 2,
    local: 0,
    wins: 2,
    losses: 0,
    draws: 0,
    coinsPotted: 16,
    queensCovered: 1,
  });
});

test('carromStats excludes spectated online games', () => {
  const storage = createMemoryStorage();

  const res = recordCarromGame(
    {
      id: 'online:SPEC01:g1',
      mode: 'online',
      playerSide: 'white',
      winner: 'white',
      coinsPotted: 9,
      queenCovered: true,
      isSpectator: true,
    },
    storage,
  );
  assert.equal(res.recorded, false);

  const loaded = loadCarromStats(storage);
  assert.deepEqual(loaded, createEmptyCarromStatsStore());
  assert.equal(storage.getItem(CARROM_STATS_STORAGE_KEY), null);
});

test('carromStats handles missing, corrupt, negative, and full storage gracefully', () => {
  // Missing storage
  assert.deepEqual(loadCarromStats(null), createEmptyCarromStatsStore());
  const noStorage = recordCarromGame(
    {
      id: 'local:no-storage',
      mode: 'local',
      playerSide: 'white',
      winner: 'white',
      coinsPotted: 4,
      queenCovered: false,
    },
    null,
  );
  assert.equal(noStorage.recorded, true);
  assert.equal(noStorage.store.totals.played, 1);

  // Corrupt JSON
  const corruptStorage = createMemoryStorage();
  corruptStorage.setItem(CARROM_STATS_STORAGE_KEY, '{broken-json');
  assert.deepEqual(loadCarromStats(corruptStorage), createEmptyCarromStatsStore());

  // Wrong shapes and negative numbers
  corruptStorage.setItem(
    CARROM_STATS_STORAGE_KEY,
    JSON.stringify({
      version: 99,
      totals: {
        played: -5,
        vsAi: 'bad',
        online: 2.9,
        local: NaN,
        wins: -1,
        losses: 1,
        draws: null,
        coinsPotted: -10,
        queensCovered: 1,
      },
      recordedGameIds: ['g1', 42, '', 'g1', '  g2  '],
    }),
  );
  const sanitized = loadCarromStats(corruptStorage);
  assert.deepEqual(sanitized.totals, {
    played: 0,
    vsAi: 0,
    online: 2,
    local: 0,
    wins: 0,
    losses: 1,
    draws: 0,
    coinsPotted: 0,
    queensCovered: 1,
  });
  assert.deepEqual(sanitized.recordedGameIds, ['g1', 'g2']);

  // Quota-exceeded / throwing setItem
  const fullStorage: Storage = {
    length: 0,
    clear() {},
    getItem() {
      return null;
    },
    key() {
      return null;
    },
    removeItem() {},
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  assert.doesNotThrow(() => {
    const res = recordCarromGame(
      {
        id: 'local:quota',
        mode: 'local',
        playerSide: 'white',
        winner: 'draw',
        coinsPotted: 3,
        queenCovered: false,
      },
      fullStorage,
    );
    assert.equal(res.recorded, true);
    assert.equal(res.store.totals.played, 1);
  });
});
