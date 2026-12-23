/**
 * Account auth and stats/replay backup for PlayPal, stored in the D1 database `playpal-db`.
 * Deploy separately as `playpal-sync`:
 *   wrangler deploy --config cloudflare/sync-wrangler.jsonc
 */

export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta: { changes: number } }>;
}

export interface SyncWorkerEnv {
  DB: {
    prepare(sql: string): D1StatementLike;
    batch(statements: D1StatementLike[]): Promise<unknown>;
  };
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  password_salt: string;
}

const APP_ORIGIN = 'https://playpal-ludo.nigakola69.workers.dev';
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
// D1 caps a single row at 2,000,000 bytes.
const MAX_BODY_BYTES = 2_000_000;
const SESSION_MS = 60 * 86_400_000;
const PBKDF2_ITERATIONS = 100_000;
const MAX_FAILURES = 5;
const LOCKOUT_MS = 15 * 60_000;
const USERNAME_PATTERN = /^[a-z0-9_.-]{3,24}$/;

// Best-effort only: each Worker isolate keeps its own counts.
const failures = new Map<string, { count: number; until: number }>();

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

const randomHex = (length: number) => hex(crypto.getRandomValues(new Uint8Array(length)));

const sha256 = async (text: string) =>
  hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const salt = Uint8Array.from(saltHex.match(/../g)!, (pair) => parseInt(pair, 16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  return hex(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
      key,
      256,
    ),
  );
}

function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('Content-Length')) > MAX_BODY_BYTES) {
    throw new HttpError(413, 'Request is too large.');
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    throw new HttpError(413, 'Request is too large.');
  }
  try {
    const body: unknown = JSON.parse(text);
    if (isObject(body)) return body;
  } catch {
    // Fall through to the error below.
  }
  throw new HttpError(400, 'Invalid JSON body.');
}

const publicUser = (row: Pick<UserRow, 'id' | 'username' | 'display_name'>) => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
});

async function loadBackup(env: SyncWorkerEnv, userId: string) {
  const row = await env.DB.prepare('SELECT payload_json, version, updated_at FROM user_backups WHERE user_id = ?')
    .bind(userId)
    .first<{ payload_json: string; version: number; updated_at: number }>();
  return row
    ? { payload: JSON.parse(row.payload_json), version: row.version, updatedAt: row.updated_at }
    : null;
}

async function newSession(env: SyncWorkerEnv, userId: string) {
  const token = randomHex(32);
  const now = Date.now();
  const insert = env.DB.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  ).bind(await sha256(token), userId, now, now + SESSION_MS);
  return { token, insert };
}

const bearerToken = (request: Request) =>
  request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/)?.[1] ?? null;

async function requireUser(request: Request, env: SyncWorkerEnv) {
  const token = bearerToken(request);
  const row = token
    ? await env.DB.prepare(
        `SELECT u.id, u.username, u.display_name FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
        .bind(await sha256(token), Date.now())
        .first<UserRow>()
    : null;
  if (!row) throw new HttpError(401, 'Please log in again.');
  return row;
}

async function register(request: Request, env: SyncWorkerEnv) {
  const body = await readBody(request);
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!USERNAME_PATTERN.test(username)) {
    throw new HttpError(400, 'Username must be 3–24 characters: letters, numbers, _ . -');
  }
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters.');
  const taken = new HttpError(409, 'That username is already taken.');
  if (await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first()) throw taken;

  const displayName =
    (typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 18) : '') || username;
  const id = crypto.randomUUID();
  const salt = randomHex(16);
  const now = Date.now();
  const { token, insert } = await newSession(env, id);
  const statements = [
    env.DB.prepare(
      `INSERT INTO users (id, username, display_name, password_hash, password_salt, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, username, displayName, await hashPassword(password, salt), salt, now, now),
    insert,
  ];
  const payload = isObject(body.initialBackup) ? body.initialBackup : null;
  if (payload) {
    statements.push(
      env.DB.prepare(
        'INSERT INTO user_backups (user_id, payload_json, version, updated_at) VALUES (?, ?, 1, ?)',
      ).bind(id, JSON.stringify(payload), now),
    );
  }
  try {
    await env.DB.batch(statements);
  } catch (error) {
    // Lost a race for the same username.
    if (/UNIQUE/i.test(String(error))) throw taken;
    throw error;
  }
  return {
    token,
    user: { id, username, displayName },
    backup: payload ? { payload, version: 1, updatedAt: now } : null,
  };
}

async function login(request: Request, env: SyncWorkerEnv) {
  const body = await readBody(request);
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const key = `${request.headers.get('CF-Connecting-IP') ?? 'unknown'}|${username}`;
  const now = Date.now();
  const previous = failures.get(key);
  const recent = previous && previous.until > now ? previous.count : 0;
  if (recent >= MAX_FAILURES) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');

  const user = await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<UserRow>();
  // Hash even for unknown users so both failures take about as long.
  const hash = await hashPassword(password, user?.password_salt ?? '0'.repeat(32));
  if (!user || !constantTimeEqual(hash, user.password_hash)) {
    if (failures.size > 10_000) failures.clear();
    failures.set(key, { count: recent + 1, until: now + LOCKOUT_MS });
    throw new HttpError(401, 'Invalid username or password.');
  }
  failures.delete(key);
  const { token, insert } = await newSession(env, user.id);
  await insert.run();
  return { token, user: publicUser(user), backup: await loadBackup(env, user.id) };
}

async function saveBackup(request: Request, env: SyncWorkerEnv): Promise<[number, unknown]> {
  const user = await requireUser(request, env);
  const { payload, baseVersion } = await readBody(request);
  if (!isObject(payload) || !Number.isInteger(baseVersion)) {
    throw new HttpError(400, 'Expected { payload, baseVersion }.');
  }
  const base = baseVersion as number;
  const now = Date.now();
  // The version check is part of the write, so two devices cannot both win.
  const result = await (base === 0
    ? env.DB.prepare(
        `INSERT INTO user_backups (user_id, payload_json, version, updated_at) VALUES (?, ?, 1, ?)
         ON CONFLICT (user_id) DO NOTHING`,
      ).bind(user.id, JSON.stringify(payload), now)
    : env.DB.prepare(
        `UPDATE user_backups SET payload_json = ?, version = version + 1, updated_at = ?
         WHERE user_id = ? AND version = ?`,
      ).bind(JSON.stringify(payload), now, user.id, base)
  ).run();
  if (result.meta.changes === 0) {
    return [409, { error: 'Backup is newer on the server.', backup: await loadBackup(env, user.id) }];
  }
  return [200, { version: base + 1, updatedAt: now }];
}

async function route(request: Request, env: SyncWorkerEnv): Promise<[number, unknown]> {
  const { pathname } = new URL(request.url);
  switch (`${request.method} ${pathname}`) {
    case 'GET /health':
      return [200, { ok: true }];
    case 'POST /api/auth/register':
      return [200, await register(request, env)];
    case 'POST /api/auth/login':
      return [200, await login(request, env)];
    case 'POST /api/auth/logout': {
      const token = bearerToken(request);
      if (token) {
        await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
      }
      return [200, { ok: true }];
    }
    case 'GET /api/backup': {
      const user = await requireUser(request, env);
      return [200, { user: publicUser(user), backup: await loadBackup(env, user.id) }];
    }
    case 'PUT /api/backup':
      return saveBackup(request, env);
    default:
      return [404, { error: 'Not found.' }];
  }
}

export default {
  async fetch(request: Request, env: SyncWorkerEnv): Promise<Response> {
    const origin = request.headers.get('Origin');
    // Requests without an Origin are not from a browser page, so CORS does not apply to them.
    if (origin && origin !== APP_ORIGIN && !LOCAL_ORIGIN.test(origin)) {
      return Response.json({ error: 'Origin not allowed.' }, { status: 403 });
    }
    const headers: Record<string, string> = { 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (origin) headers['Access-Control-Allow-Origin'] = origin;

    if (request.method === 'OPTIONS') {
      headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
      headers['Access-Control-Max-Age'] = '86400';
      return new Response(null, { status: 204, headers });
    }
    try {
      const [status, data] = await route(request, env);
      return Response.json(data, { status, headers });
    } catch (error) {
      if (error instanceof HttpError) {
        return Response.json({ error: error.message }, { status: error.status, headers });
      }
      console.error(error);
      return Response.json({ error: 'Something went wrong.' }, { status: 500, headers });
    }
  },
};
