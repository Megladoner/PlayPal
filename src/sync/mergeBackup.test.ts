import assert from 'node:assert/strict';
import test from 'node:test';
import { applyBackup, emptyBackup, mergeBackup, readLocalBackup, type BackupPayload } from './mergeBackup.ts';

export function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

const chessGame = (id: string, playedAt: number) => ({
  id, playedAt, mode: 'computer' as const, outcome: 'win' as const, endReason: 'checkmate' as const,
  endDetail: '', playerSide: 'w' as const, playerName: 'A', opponentName: 'B', movesSan: ['e4'], durationMs: 1,
});
const flappyRun = (id: string, playedAt: number, score = 20) => ({ id, playedAt, score, isFair: true });
const ids = (n: number, p: string) => Array.from({ length: n }, (_, i) => `${p}${i}`);

function backup(patch: (b: any) => void): BackupPayload {
  const b: any = emptyBackup();
  patch(b);
  return b;
}

test('takes the max of every numeric total and best score', () => {
  const local = backup((b) => {
    b.ludoStats.wins = 5; b.ludoStats.captures = 1;
    b.chess.totals.played = 3; b.carrom.totals.coinsPotted = 40;
    b.flappy.totals.bestClassicScore = 12; b.flappy.totals.medals.gold = 2;
  });
  const remote = backup((b) => {
    b.ludoStats.wins = 2; b.ludoStats.captures = 9;
    b.chess.totals.played = 7; b.carrom.totals.coinsPotted = 4;
    b.flappy.totals.bestClassicScore = 30; b.flappy.totals.medals.gold = 1;
  });
  const m = mergeBackup(local, remote);
  assert.equal(m.ludoStats.wins, 5);
  assert.equal(m.ludoStats.captures, 9);
  assert.equal(m.chess.totals.played, 7);
  assert.equal(m.carrom.totals.coinsPotted, 40);
  assert.equal(m.flappy.totals.bestClassicScore, 30);
  assert.equal(m.flappy.totals.medals.gold, 2);
});

test('unions replays and IDs without duplicates, newest first', () => {
  const local = backup((b) => {
    b.chess.recentGames = [chessGame('x', 30), chessGame('a', 10)];
    b.flappy.replays = [flappyRun('f1', 5)];
    b.flappy.bestClassicReplay = flappyRun('f1', 5, 20);
    b.carrom.recordedGameIds = ['c1', 'c2'];
  });
  const remote = backup((b) => {
    b.chess.recentGames = [chessGame('y', 20), chessGame('a', 10)];
    b.flappy.replays = [flappyRun('f2', 9), flappyRun('f1', 5)];
    b.flappy.bestClassicReplay = flappyRun('f2', 9, 50);
    b.carrom.recordedGameIds = ['c0', 'c1'];
  });
  const m = mergeBackup(local, remote);
  assert.deepEqual(m.chess.recentGames.map((g) => g.id), ['x', 'y', 'a']);
  assert.deepEqual(m.flappy.replays.map((r) => r.id), ['f2', 'f1']);
  assert.equal(m.flappy.bestClassicReplay?.id, 'f2');
  assert.deepEqual([...m.chess.recordedGameIds].sort(), ['a', 'x', 'y']);
  assert.deepEqual(m.carrom.recordedGameIds, ['c0', 'c1', 'c2']);
});

test('respects caps: 100 replays, 500 IDs, keeping the newest', () => {
  const local = backup((b) => {
    b.chess.recentGames = ids(80, 'l').map((id, i) => chessGame(id, 1000 + i));
    b.flappy.replays = ids(80, 'l').map((id, i) => flappyRun(id, 1000 + i));
    b.chess.recordedGameIds = ids(400, 'newc');
    b.carrom.recordedGameIds = ids(400, 'new');
  });
  const remote = backup((b) => {
    b.chess.recentGames = ids(80, 'r').map((id, i) => chessGame(id, i));
    b.flappy.replays = ids(80, 'r').map((id, i) => flappyRun(id, i));
    b.chess.recordedGameIds = ids(400, 'oldc');
    b.carrom.recordedGameIds = ids(400, 'old');
  });
  const m = mergeBackup(local, remote);
  assert.equal(m.chess.recentGames.length, 100);
  assert.equal(m.flappy.replays.length, 100);
  assert.equal(m.chess.recentGames[0].id, 'l79');
  assert.equal(m.chess.recordedGameIds.length, 500);
  assert.ok(m.chess.recordedGameIds.includes('newc399'));
  assert.equal(m.carrom.recordedGameIds.length, 500);
  assert.equal(m.carrom.recordedGameIds.at(-1), 'new399');
});

test('is stable: merging data the server already has changes nothing', () => {
  const remote = mergeBackup(
    backup((b) => { b.chess.recordedGameIds = ['b', 'a']; b.carrom.recordedGameIds = ['a', 'b']; }),
    null,
  );
  const local = backup((b) => { b.chess.recordedGameIds = ['a']; b.carrom.recordedGameIds = ['b']; });
  assert.equal(JSON.stringify(mergeBackup(local, remote)), JSON.stringify(remote));
});

test('tolerates a missing or malformed remote backup', () => {
  const local = backup((b) => { b.ludoStats.wins = 1; });
  for (const remote of [null, undefined, {}, { chess: 'junk', ludoStats: { wins: -4 } }]) {
    assert.equal(mergeBackup(local, remote).ludoStats.wins, 1);
  }
});

test('applyBackup keeps local name and avatar, and the payload never carries the image', () => {
  const profile = {
    name: 'Ana', avatarType: 'custom', avatarId: 'cat', customImageDataUrl: 'data:image/jpeg;base64,AAAA',
    createdAt: 1, updatedAt: 2, stats: { ludo: { wins: 1 } },
  };
  const storage = memoryStorage({ playpal_profile_v1: JSON.stringify(profile) });
  assert.ok(!JSON.stringify(readLocalBackup(storage)).includes('data:image'));

  applyBackup(storage, mergeBackup(readLocalBackup(storage), backup((b) => { b.ludoStats.wins = 8; })));
  const saved = JSON.parse(storage.getItem('playpal_profile_v1')!);
  assert.equal(saved.stats.ludo.wins, 8);
  for (const k of ['name', 'avatarType', 'avatarId', 'customImageDataUrl'] as const) {
    assert.equal(saved[k], profile[k]);
  }
  assert.ok(storage.getItem('playpal.chess.stats.v1'));
  assert.ok(storage.getItem('playpal_flappy_stats_v1'));
  assert.ok(storage.getItem('playpal_carrom_stats_v1'));
});

test('passes through games this build does not know about, preferring the server copy', () => {
  const snake = { totals: { best: 9 } };
  const local = backup((b) => { b.ludoStats.wins = 2; });
  const merged: any = mergeBackup(local, { ...emptyBackup(), snake });
  assert.deepEqual(merged.snake, snake);
  assert.equal(merged.ludoStats.wins, 2);
  assert.deepEqual((mergeBackup(merged, null) as any).snake, snake);
  assert.deepEqual((mergeBackup({ ...local, snake: { old: 1 } }, merged) as any).snake, snake);
});
