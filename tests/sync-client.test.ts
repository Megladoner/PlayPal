// Drives the real client against the real Worker, with one memory storage per "device".
import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../cloudflare/sync-worker.ts';
import {
  adoptAccount,
  getSession,
  logout,
  markDirty,
  replacesUnsyncedStats,
  requestAccount,
  setSyncTarget,
  syncNow,
} from '../src/sync/syncClient.ts';
import { createD1 } from './sync-d1.ts';

const DB = createD1();
let online = true;
globalThis.fetch = async (input: any, init?: RequestInit) => {
  if (!online) throw new TypeError('fetch failed');
  return worker.fetch(new Request(input, init), { DB });
};

function device(wins?: number) {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
  if (wins !== undefined) setWins(storage, wins);
  return storage;
}
type Device = ReturnType<typeof device>;
function setWins(storage: Device, wins: number) {
  storage.setItem('playpal_profile_v1', JSON.stringify({ name: 'Ana', stats: { ludo: { wins } } }));
}
const wins = (storage: Device) => JSON.parse(storage.getItem('playpal_profile_v1')!).stats.ludo.wins;
const use = (storage: Device) => setSyncTarget('https://sync.test', storage);
const serverRow = (username: string): any =>
  DB.sqlite
    .prepare('SELECT b.* FROM user_backups b JOIN users u ON u.id = b.user_id WHERE u.username = ?')
    .get(username);
const serverWins = (username: string) => JSON.parse(serverRow(username).payload_json).ludoStats.wins;

const phone = device(4);
const laptop = device(0);

test('registering an existing local player uploads their stats', async () => {
  use(phone);
  await adoptAccount(await requestAccount('register', 'ana', 'secret1', 'Ana'));
  assert.equal(serverWins('ana'), 4);
  assert.equal(getSession()?.dirty, false);
  assert.equal(wins(phone), 4);
});

test('a second device hydrates on login and an idle sync does not bump the version', async () => {
  use(laptop);
  await adoptAccount(await requestAccount('login', 'ana', 'secret1'));
  assert.equal(wins(laptop), 4);
  const version = serverRow('ana').version;
  await syncNow();
  use(phone);
  await syncNow();
  assert.equal(serverRow('ana').version, version);
});

test('offline changes stay dirty and upload on the next trigger', async () => {
  use(phone);
  online = false;
  setWins(phone, 7);
  markDirty();
  await syncNow();
  assert.equal(getSession()?.dirty, true);
  online = true;
  await syncNow();
  assert.equal(getSession()?.dirty, false);
  assert.equal(serverWins('ana'), 7);
});

test('another account on the same device never inherits the previous stats', async () => {
  use(phone);
  await logout();
  assert.equal(replacesUnsyncedStats('ben'), false);
  await adoptAccount(await requestAccount('register', 'ben', 'secret1', 'Ben'));
  assert.equal(wins(phone), 0);
  assert.equal(serverWins('ben'), 0);
  assert.equal(serverWins('ana'), 7);
});

test('warns before replacing stats that were never backed up', async () => {
  use(phone);
  await logout();
  markDirty();
  assert.equal(replacesUnsyncedStats('ana'), true);
  assert.equal(replacesUnsyncedStats(' BEN '), false);
});

test('a revoked session is cleared and local stats are kept', async () => {
  use(laptop);
  DB.sqlite.exec('DELETE FROM sessions');
  await syncNow();
  assert.equal(getSession(), null);
  assert.equal(wins(laptop), 4);
});

test('an older build keeps a newer game on the server and does not rewrite local stats for it', async () => {
  const tablet = device(1);
  use(tablet);
  await adoptAccount(await requestAccount('register', 'cleo', 'secret1', 'Cleo'));
  const payload = { ...JSON.parse(serverRow('cleo').payload_json), snake: { best: 9 } };
  DB.sqlite.prepare('UPDATE user_backups SET payload_json = ?, version = version + 1').run(JSON.stringify(payload));

  let writes = 0;
  const setItem = tablet.setItem;
  tablet.setItem = (k, v) => { if (k === 'playpal_profile_v1') writes += 1; setItem(k, v); };
  await syncNow();
  assert.equal(writes, 0);

  setWins(tablet, 3);
  markDirty();
  await syncNow();
  assert.equal(serverWins('cleo'), 3);
  assert.deepEqual(JSON.parse(serverRow('cleo').payload_json).snake, { best: 9 });
});
