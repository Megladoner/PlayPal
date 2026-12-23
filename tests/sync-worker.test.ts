import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../cloudflare/sync-worker.ts';
import { createD1 } from './sync-d1.ts';

const ORIGIN = 'https://playpal-ludo.nigakola69.workers.dev';

function setup() {
  const DB = createD1();
  const call = async (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) => {
    const res = await worker.fetch(
      new Request(`https://sync.test${path}`, {
        method,
        headers: { Origin: ORIGIN, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      }),
      { DB },
    );
    const text = await res.text();
    return { status: res.status, headers: res.headers, data: text ? JSON.parse(text) : null };
  };
  return { DB, call };
}

test('health, CORS allow-list and preflight', async () => {
  const { call } = setup();
  assert.deepEqual((await call('GET', '/health')).data, { ok: true });
  for (const origin of [ORIGIN, 'http://localhost:3000', 'http://127.0.0.1:5173']) {
    const res = await call('OPTIONS', '/api/backup', undefined, undefined, { Origin: origin });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), origin);
  }
  for (const origin of ['https://evil.example', 'http://localhost.evil.example', `${ORIGIN}.evil.example`]) {
    const res = await call('GET', '/health', undefined, undefined, { Origin: origin });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  }
});

test('register validates, normalizes, hashes and rejects duplicates', async () => {
  const { DB, call } = setup();
  assert.equal((await call('POST', '/api/auth/register', { username: 'ab', password: 'secret1' })).status, 400);
  assert.equal((await call('POST', '/api/auth/register', { username: 'bad name', password: 'secret1' })).status, 400);
  assert.equal((await call('POST', '/api/auth/register', { username: 'ana', password: '12345' })).status, 400);
  assert.equal((await call('POST', '/api/auth/register', 'not json')).status, 400);

  const res = await call('POST', '/api/auth/register', {
    username: '  Ana_1 ', password: 'secret1', displayName: 'Ana', initialBackup: { a: 1 },
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.user.username, 'ana_1');
  assert.equal(res.data.backup.version, 1);
  assert.deepEqual(res.data.backup.payload, { a: 1 });

  const user: any = DB.sqlite.prepare('SELECT * FROM users').get();
  assert.notEqual(user.password_hash, 'secret1');
  assert.equal(user.password_salt.length, 32);
  const session: any = DB.sqlite.prepare('SELECT * FROM sessions').get();
  assert.notEqual(session.token_hash, res.data.token);
  assert.equal(session.expires_at - session.created_at, 60 * 86_400_000);

  assert.equal((await call('POST', '/api/auth/register', { username: 'ANA_1', password: 'secret2' })).status, 409);
});

test('login, logout and expired sessions', async () => {
  const { DB, call } = setup();
  await call('POST', '/api/auth/register', { username: 'ana', password: 'secret1' });
  const wrong = await call('POST', '/api/auth/login', { username: 'ana', password: 'nope00' });
  const unknown = await call('POST', '/api/auth/login', { username: 'ghost', password: 'nope00' });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.data, unknown.data);

  const ok = await call('POST', '/api/auth/login', { username: 'Ana', password: 'secret1' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.backup, null);
  assert.equal((await call('GET', '/api/backup', undefined, ok.data.token)).status, 200);
  assert.equal((await call('POST', '/api/auth/logout', undefined, ok.data.token)).status, 200);
  assert.equal((await call('GET', '/api/backup', undefined, ok.data.token)).status, 401);

  const again = await call('POST', '/api/auth/login', { username: 'ana', password: 'secret1' });
  DB.sqlite.exec('UPDATE sessions SET expires_at = 1');
  assert.equal((await call('GET', '/api/backup', undefined, again.data.token)).status, 401);
});

test('repeated failures are throttled per IP and username', async () => {
  const { call } = setup();
  await call('POST', '/api/auth/register', { username: 'bob', password: 'secret1' });
  const ip = { 'CF-Connecting-IP': '203.0.113.9' };
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await call('POST', '/api/auth/login', { username: 'bob', password: 'wrong00' }, undefined, ip)).status, 401);
  }
  assert.equal((await call('POST', '/api/auth/login', { username: 'bob', password: 'secret1' }, undefined, ip)).status, 429);
  assert.equal((await call('POST', '/api/auth/login', { username: 'bob', password: 'secret1' })).status, 200);
});

test('backup versions increase and stale writes get the server copy', async () => {
  const { call } = setup();
  const { data } = await call('POST', '/api/auth/register', { username: 'cyd', password: 'secret1' });
  const token = data.token;
  assert.equal((await call('PUT', '/api/backup', { payload: { n: 1 }, baseVersion: 0 }, token)).data.version, 1);
  assert.equal((await call('PUT', '/api/backup', { payload: { n: 2 }, baseVersion: 1 }, token)).data.version, 2);

  const stale = await call('PUT', '/api/backup', { payload: { n: 3 }, baseVersion: 1 }, token);
  assert.equal(stale.status, 409);
  assert.equal(stale.data.backup.version, 2);
  assert.deepEqual(stale.data.backup.payload, { n: 2 });
  assert.deepEqual((await call('GET', '/api/backup', undefined, token)).data.backup.payload, { n: 2 });

  assert.equal((await call('PUT', '/api/backup', { payload: [1], baseVersion: 2 }, token)).status, 400);
  const huge = { payload: { x: 'é'.repeat(1_100_000) }, baseVersion: 2 };
  assert.equal((await call('PUT', '/api/backup', huge, token)).status, 413);
  assert.equal((await call('PUT', '/api/backup', { payload: {}, baseVersion: 2 })).status, 401);
});
