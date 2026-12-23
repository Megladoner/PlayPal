import { emit, STATS_MERGED_EVENT, STATS_UPDATED_EVENT } from './events.ts';
import {
  applyBackup,
  emptyBackup,
  knownGames,
  mergeBackup,
  readLocalBackup,
  type BackupPayload,
} from './mergeBackup.ts';

export const SESSION_KEY = 'playpal_sync_session_v1';
/** Which account the stats on this device belong to. Outlives logout. */
const OWNER_KEY = 'playpal_sync_owner_v1';
const PUSH_DELAY_MS = 2000;
const REQUEST_TIMEOUT_MS = 10_000;
// Stay under the Worker's 2,000,000 byte request limit.
const MAX_PAYLOAD_BYTES = 1_900_000;

export interface SyncSession {
  token: string;
  username: string;
  lastSyncedVersion: number;
  lastSyncedAt: number;
  dirty: boolean;
}

export type SyncStatus = 'synced' | 'syncing' | 'offline';

export interface AccountResult {
  token: string;
  user: { id: string; username: string; displayName: string };
  backup: { payload: unknown; version: number; updatedAt: number } | null;
}

export class AccountError extends Error {
  unreachable: boolean;
  constructor(message: string, unreachable = false) {
    super(message);
    this.unreachable = unreachable;
  }
}

type SyncStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

let baseUrl = String(import.meta.env?.VITE_SYNC_URL ?? '').trim().replace(/\/+$/, '');
let storageOverride: SyncStorage | null = null;
let status: SyncStatus = 'synced';
let changes = 0;
let inFlight: Promise<void> | null = null;
let again = false;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let started = false;
const listeners = new Set<() => void>();

/** Points the client at a server and storage other than the defaults (used by tests). */
export function setSyncTarget(url: string, storage: SyncStorage): void {
  baseUrl = url;
  storageOverride = storage;
}

export const isSyncConfigured = () => baseUrl !== '';
const store = (): SyncStorage => storageOverride ?? window.localStorage;
const clean = (username: string) => username.trim().toLowerCase();

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(store().getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked or full: sync simply does not persist.
  }
}

export const getSession = () => readJson<SyncSession>(SESSION_KEY);
const getOwner = () => readJson<{ username: string; unsynced: boolean }>(OWNER_KEY);
export const getOwnerUsername = () => getOwner()?.username ?? null;

export function subscribeSync(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A string so React can compare snapshots. */
export function getSyncSnapshot(): string {
  const session = getSession();
  return session ? `${status}|${session.username}` : '';
}

function publish(next: SyncStatus = status): void {
  status = next;
  listeners.forEach((listener) => listener());
}

async function request(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as any };
}

/** Drops the oldest Flappy replays from the upload (not from this device) if it is too large. */
function fitPayload(payload: BackupPayload): BackupPayload {
  const replays = [...payload.flappy.replays];
  let fitted = payload;
  const size = () => new TextEncoder().encode(JSON.stringify(fitted)).length;
  while (replays.length > 0 && size() > MAX_PAYLOAD_BYTES) {
    replays.splice(-5);
    fitted = { ...payload, flappy: { ...payload.flappy, replays: [...replays] } };
  }
  return fitted;
}

function writeLocal(next: BackupPayload): void {
  applyBackup(store(), next);
  emit(STATS_MERGED_EVENT);
}

async function runSync(): Promise<void> {
  const session = getSession();
  if (!session || !baseUrl) return;
  const { token } = session;
  const startedAt = changes;
  const stale = () => getSession()?.token !== token;
  publish('syncing');

  try {
    let response = await request('GET', '/api/backup', undefined, token);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (stale()) return;
      if (response.status === 401) {
        endSession();
        return;
      }
      if (response.status !== 200 && response.status !== 409) break;

      const remote: AccountResult['backup'] = response.data.backup;
      const local = readLocalBackup(store());
      const merged = mergeBackup(local, remote?.payload);
      if (JSON.stringify(knownGames(merged)) !== JSON.stringify(local)) writeLocal(merged);

      const outgoing = fitPayload(merged);
      let version = remote?.version ?? 0;
      if (!remote || JSON.stringify(outgoing) !== JSON.stringify(mergeBackup(remote.payload, null))) {
        response = await request('PUT', '/api/backup', { payload: outgoing, baseVersion: version }, token);
        if (stale()) return;
        if (response.status !== 200) continue;
        version = response.data.version;
      }
      writeJson(SESSION_KEY, {
        ...session,
        lastSyncedVersion: version,
        lastSyncedAt: Date.now(),
        dirty: changes !== startedAt,
      });
      publish('synced');
      return;
    }
    publish('offline');
  } catch {
    publish('offline');
  }
}

/** One sync at a time; a request made while one is running queues exactly one more. */
export function syncNow(): Promise<void> {
  if (inFlight) {
    again = true;
    return inFlight;
  }
  inFlight = (async () => {
    do {
      again = false;
      await runSync();
    } while (again);
    inFlight = null;
  })();
  return inFlight;
}

export function markDirty(): void {
  changes += 1;
  const session = getSession();
  if (session) {
    writeJson(SESSION_KEY, { ...session, dirty: true });
    return;
  }
  const owner = getOwner();
  if (owner) writeJson(OWNER_KEY, { ...owner, unsynced: true });
}

/** True when signing in as `username` would discard another account's stats that never reached the server. */
export function replacesUnsyncedStats(username: string): boolean {
  const owner = getOwner();
  return Boolean(owner?.unsynced && owner.username !== clean(username));
}

export async function requestAccount(
  kind: 'register' | 'login',
  username: string,
  password: string,
  displayName?: string,
): Promise<AccountResult> {
  const owner = getOwner();
  // Stats left by another account must not be uploaded into a new one.
  const mine = !owner || owner.username === clean(username);
  const body =
    kind === 'register'
      ? { username, password, displayName, initialBackup: mine ? fitPayload(readLocalBackup(store())) : undefined }
      : { username, password };
  let response;
  try {
    response = await request('POST', `/api/auth/${kind}`, body);
  } catch {
    throw new AccountError('Could not reach the server.', true);
  }
  if (response.status !== 200) {
    throw new AccountError(response.data.error ?? 'Something went wrong.', response.status >= 500);
  }
  return response.data as AccountResult;
}

/** Stores the session and brings this device's stats in line with the account. */
export function adoptAccount({ token, user, backup }: AccountResult): Promise<void> {
  const owner = getOwner();
  const local = readLocalBackup(store());
  writeLocal(
    owner && owner.username !== user.username
      ? mergeBackup(backup?.payload ?? emptyBackup(), null)
      : mergeBackup(local, backup?.payload),
  );
  writeJson(OWNER_KEY, { username: user.username, unsynced: false });
  writeJson(SESSION_KEY, {
    token,
    username: user.username,
    lastSyncedVersion: backup?.version ?? 0,
    lastSyncedAt: Date.now(),
    dirty: true,
  } satisfies SyncSession);
  publish('syncing');
  return syncNow();
}

function endSession(): void {
  const session = getSession();
  if (session) writeJson(OWNER_KEY, { username: session.username, unsynced: session.dirty });
  writeJson(SESSION_KEY, null);
  publish('synced');
}

export async function logout(): Promise<void> {
  await syncNow();
  const token = getSession()?.token;
  endSession();
  if (token) await request('POST', '/api/auth/logout', undefined, token).catch(() => {});
}

/** Wires up the silent background triggers. Does nothing without VITE_SYNC_URL. */
export function startSync(): void {
  if (started || !isSyncConfigured() || typeof window === 'undefined') return;
  started = true;
  window.addEventListener(STATS_UPDATED_EVENT, () => {
    markDirty();
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => void syncNow(), PUSH_DELAY_MS);
  });
  window.addEventListener('online', () => void syncNow());
  window.addEventListener('offline', () => publish('offline'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
  });
  void syncNow();
}
