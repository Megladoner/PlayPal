import { createInitialState, createSeededRng, stepFlappyState, triggerFlap, type CourseRules } from './flappyEngine.ts';
import { DEFAULT_SETTINGS, type FlappySettings } from './flappySettings.ts';
import { FIXED_DT, PIPE_SPACING, SCROLL_SPEED, type BirdColor, type FlappyEvent } from './flappyTypes.ts';
import {
  FLAPPY_CHAT_MAX_LENGTH,
  FLAPPY_COUNTDOWN_MS,
  FLAPPY_DISCONNECT_GRACE_MS,
  FLAPPY_MAPS,
  FLAPPY_MAX_SPECTATORS,
  FLAPPY_MODES,
  FLAPPY_ROOM_CAPACITY,
  FLAPPY_TIME_ATTACK_MS,
  type FlappyBirdColor,
  type FlappyChatMessage,
  type FlappyMapId,
  type FlappyResult,
  type FlappyRoomKind,
  type FlappyRoomMode,
  type FlappyRoomSnapshot,
  type FlappyRoomStatus,
} from './onlineProtocol.ts';

export const FINISHED_ABANDON_MS = 30 * 60_000;
export const MIN_ALARM_DELAY_MS = 5_000;
/** A flying bird that sends nothing for this long (backgrounded tab) is ruled down. */
export const STALL_MS = 15_000;
export const MATCH_MAX_MS = 15 * 60_000;
const TIME_ATTACK_SETTLE_MS = 3_000;
const MAX_SPEED = 1.6;

// ---------------------------------------------------------------------------
// Deterministic course
// ---------------------------------------------------------------------------

export type SurpriseTwist = 'fast' | 'slow' | 'wide' | 'tight' | 'rain' | 'snow' | 'storm';
export const TWIST_LABELS: Record<SurpriseTwist, string> = {
  fast: 'Speed up!',
  slow: 'Slow motion',
  wide: 'Wide gaps',
  tight: 'Tight gaps',
  rain: 'Rain rolls in',
  snow: 'Snow falls',
  storm: 'Storm!',
};
const TWISTS = Object.keys(TWIST_LABELS) as SurpriseTwist[];
const TWIST_EVERY = 5;

/** The twist in force once `index` pipes have been reached. */
export function twistAt(seed: number, index: number): SurpriseTwist | null {
  const block = Math.floor(index / TWIST_EVERY);
  if (block < 1) return null;
  const rng = createSeededRng((seed ^ Math.imul(block, 0x9e3779b1)) >>> 0);
  return TWISTS[Math.floor(rng() * TWISTS.length)]!;
}

export function createCourseRules(mode: FlappyRoomMode, seed: number): CourseRules {
  return {
    speedAt(score) {
      if (mode === 'turbo') return 1.4;
      if (mode === 'last_bird') return Math.min(1.4, 1 + score * 0.02);
      if (mode === 'surprise') {
        const twist = twistAt(seed, score);
        return twist === 'fast' ? 1.3 : twist === 'slow' ? 0.85 : 1;
      }
      return 1;
    },
    gapAt(pipeId) {
      if (mode === 'squeeze') return Math.max(82, 112 - (pipeId - 1) * 2);
      if (mode === 'surprise') {
        const twist = twistAt(seed, pipeId - 1);
        return twist === 'wide' ? 118 : twist === 'tight' ? 88 : 100;
      }
      return 100;
    },
  };
}

/** Fair, fixed physics for every player; only the look comes from the map. */
export function roomSettings(map: FlappyMapId, prefs: Partial<FlappySettings> = {}): FlappySettings {
  const look = FLAPPY_MAPS.find((m) => m.id === map) ?? FLAPPY_MAPS[0]!;
  return {
    ...DEFAULT_SETTINGS,
    skyTheme: look.sky,
    weather: look.weather,
    pipeStyle: look.pipes,
    muted: prefs.muted ?? false,
    vibration: prefs.vibration ?? true,
    screenShake: prefs.screenShake ?? true,
    birdTrail: prefs.birdTrail ?? 'none',
  };
}

/**
 * One online attempt: takes off at tick 0 and then advances only in fixed 60 Hz ticks.
 * `spectate` never crashes, so watchers can scroll the same course.
 */
export function createOnlineRun(options: {
  mode: FlappyRoomMode;
  seed: number;
  settings: FlappySettings;
  birdColor?: BirdColor;
  spectate?: boolean;
}) {
  const settings = options.spectate ? { ...options.settings, godMode: true, screenShake: false } : options.settings;
  const state = createInitialState({ birdColor: options.birdColor, settings });
  const rules = createCourseRules(options.mode, options.seed);
  const rng = createSeededRng(options.seed);
  triggerFlap(state, [], settings);
  let tick = 0;
  return {
    state,
    get tick() {
      return tick;
    },
    flap(events: FlappyEvent[] = []) {
      if (state.phase === 'playing') triggerFlap(state, events, settings);
      return events;
    },
    step(): FlappyEvent[] {
      if (state.phase === 'playing') tick += 1;
      return stepFlappyState(state, FIXED_DT, rng, settings, rules);
    },
  };
}

// ---------------------------------------------------------------------------
// Room engine
// ---------------------------------------------------------------------------

export interface FlappySeat {
  id: string;
  token: string;
  name: string;
  avatarId?: string;
  birdColor: FlappyBirdColor;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface FlappyPlayerSeat extends FlappySeat {
  alive: boolean;
  score: number;
  /** Ticks survived (race modes) or the match tick when the best run was set (Time Attack). */
  ticks: number;
}

export interface PersistedFlappyRoomState {
  roomCode: string;
  status: FlappyRoomStatus;
  kind: FlappyRoomKind;
  mode: FlappyRoomMode;
  map: FlappyMapId;
  hostId: string;
  players: FlappyPlayerSeat[];
  spectators: FlappySeat[];
  chat: FlappyChatMessage[];
  seed: number;
  gameNumber: number;
  nextId: number;
  startedAt: number | null;
  finishedAt: number | null;
  results: FlappyResult[] | null;
  rematchReadyIds: string[];
}

export interface FlappyActionResult {
  ok: boolean;
  error?: { code: string; message: string };
  /** State changed: persist and broadcast. */
  changed?: boolean;
  closeRoom?: boolean;
}

export interface FlappyProfileInput {
  token?: unknown;
  name?: unknown;
  avatarId?: unknown;
  birdColor?: unknown;
}

const fail = (code: string, message: string): FlappyActionResult => ({ ok: false, error: { code, message } });

export function sanitizeFlappyToken(raw: unknown): string {
  return typeof raw === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(raw) ? raw : '';
}

function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function count(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

export class FlappyRoomEngine {
  public state: PersistedFlappyRoomState | null;
  private readonly now: () => number;
  private readonly random: () => number;
  /** Memory only: never persisted. */
  private lastSeen = new Map<string, number>();
  private chatTimes = new Map<string, number[]>();

  constructor(options: { now?: () => number; random?: () => number; initialState?: PersistedFlappyRoomState | null } = {}) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.state = options.initialState ?? null;
  }

  private newSeed(): number {
    return Math.floor(this.random() * 0xffffffff) >>> 0 || 1;
  }

  private makeSeat(input: FlappyProfileInput, token: string): FlappySeat {
    const s = this.state!;
    const id = `p${s.nextId++}`;
    const avatar = cleanText(input.avatarId, 24);
    return {
      id,
      token,
      name: cleanText(input.name, 18) || `Bird ${id.slice(1)}`,
      ...(/^[a-z0-9_-]+$/.test(avatar) ? { avatarId: avatar } : {}),
      birdColor: input.birdColor === 'blue' || input.birdColor === 'red' ? input.birdColor : 'yellow',
      connected: true,
      disconnectedAt: null,
    };
  }

  private asPlayer(seat: FlappySeat): FlappyPlayerSeat {
    return { ...seat, alive: true, score: 0, ticks: 0 };
  }

  findByToken(token: string): { seat: FlappySeat; spectator: boolean } | null {
    if (!this.state || !token) return null;
    const player = this.state.players.find((p) => p.token === token);
    if (player) return { seat: player, spectator: false };
    const watcher = this.state.spectators.find((p) => p.token === token);
    return watcher ? { seat: watcher, spectator: true } : null;
  }

  participantTokens(): string[] {
    return this.state ? [...this.state.players, ...this.state.spectators].map((p) => p.token) : [];
  }

  create(roomCode: string, input: FlappyProfileInput & { kind?: unknown; mode?: unknown }): FlappyActionResult {
    const token = sanitizeFlappyToken(input.token);
    if (!token) return fail('bad_token', 'Invalid seat token.');
    if (this.state) {
      return this.findByToken(token) ? this.join(input) : fail('code_taken', 'That room code is already in use.');
    }
    this.state = {
      roomCode,
      status: 'waiting',
      kind: input.kind === 'royale' ? 'royale' : 'duel',
      mode: FLAPPY_MODES.some((m) => m.id === input.mode) ? (input.mode as FlappyRoomMode) : 'standard',
      map: 'day',
      hostId: 'p1',
      players: [],
      spectators: [],
      chat: [],
      seed: this.newSeed(),
      gameNumber: 0,
      nextId: 1,
      startedAt: null,
      finishedAt: null,
      results: null,
      rematchReadyIds: [],
    };
    this.state.players.push(this.asPlayer(this.makeSeat(input, token)));
    return { ok: true, changed: true };
  }

  join(input: FlappyProfileInput): FlappyActionResult {
    const s = this.state;
    if (!s) return fail('room_not_found', 'That room does not exist.');
    const token = sanitizeFlappyToken(input.token);
    if (!token) return fail('bad_token', 'Invalid seat token.');

    const existing = this.findByToken(token);
    if (existing) {
      existing.seat.connected = true;
      existing.seat.disconnectedAt = null;
      this.lastSeen.set(token, this.now());
      return { ok: true, changed: true };
    }
    const capacity = FLAPPY_ROOM_CAPACITY[s.kind];
    if (s.status === 'finished' && s.players.length >= capacity) {
      s.players = s.players.filter((p) => p.connected);
    }
    if (s.status !== 'playing' && s.players.length < capacity) {
      const seat = this.asPlayer(this.makeSeat(input, token));
      if (s.status === 'finished') seat.alive = false;
      s.players.push(seat);
      this.ensureHost();
    } else if (s.spectators.length < FLAPPY_MAX_SPECTATORS) {
      s.spectators.push(this.makeSeat(input, token));
    } else {
      return fail('room_full', 'This room is full.');
    }
    return { ok: true, changed: true };
  }

  private ensureHost(): void {
    const s = this.state!;
    const host = s.players.find((p) => p.id === s.hostId);
    // A disconnected host keeps the role during the grace hold, but not on the results screen.
    if (host && (host.connected || s.status !== 'finished')) return;
    const next = s.players.find((p) => p.connected) ?? s.players[0];
    if (next) s.hostId = next.id;
  }

  private hostAction(token: string): FlappyActionResult | null {
    const found = this.findByToken(token);
    if (!found || found.seat.id !== this.state!.hostId) return fail('not_host', 'Only the host can do that.');
    return null;
  }

  setMode(token: string, mode: unknown): FlappyActionResult {
    const denied = this.hostAction(token);
    if (denied) return denied;
    if (this.state!.status !== 'waiting') return fail('bad_state', 'Change the mode in the lobby.');
    if (!FLAPPY_MODES.some((m) => m.id === mode)) return fail('bad_mode', 'Unknown mode.');
    this.state!.mode = mode as FlappyRoomMode;
    return { ok: true, changed: true };
  }

  setMap(token: string, map: unknown): FlappyActionResult {
    const denied = this.hostAction(token);
    if (denied) return denied;
    if (this.state!.status !== 'waiting') return fail('bad_state', 'Change the sky in the lobby.');
    if (!FLAPPY_MAPS.some((m) => m.id === map)) return fail('bad_map', 'Unknown sky.');
    this.state!.map = map as FlappyMapId;
    return { ok: true, changed: true };
  }

  start(token: string): FlappyActionResult {
    const denied = this.hostAction(token);
    if (denied) return denied;
    if (this.state!.status !== 'waiting') return fail('bad_state', 'The match has already started.');
    return this.beginMatch();
  }

  swapSpectator(token: string, spectatorId: unknown): FlappyActionResult {
    const s = this.state;
    if (!s) return fail('room_not_found', 'That room does not exist.');
    const denied = this.hostAction(token);
    if (denied) return denied;
    if (s.status !== 'waiting') return fail('not_waiting', 'Players can only be swapped before the match starts.');
    const targetId = typeof spectatorId === 'string' ? spectatorId.trim() : '';
    const specIdx = s.spectators.findIndex((sp) => sp.id === targetId);
    if (specIdx < 0) return fail('spectator_not_found', 'Spectator not found.');

    const [promoted] = s.spectators.splice(specIdx, 1);
    const capacity = FLAPPY_ROOM_CAPACITY[s.kind];
    if (s.players.length >= capacity) {
      let oppIdx = s.players.findIndex((p) => p.id !== s.hostId && !p.connected);
      if (oppIdx < 0) {
        for (let i = s.players.length - 1; i >= 0; i -= 1) {
          if (s.players[i]!.id !== s.hostId) {
            oppIdx = i;
            break;
          }
        }
      }
      if (oppIdx < 0) {
        s.spectators.splice(specIdx, 0, promoted!);
        return fail('no_opponent', 'No opponent seat is available to swap.');
      }
      const [demoted] = s.players.splice(oppIdx, 1, this.asPlayer(promoted!));
      s.spectators.push({
        id: demoted!.id,
        token: demoted!.token,
        name: demoted!.name,
        ...(demoted!.avatarId ? { avatarId: demoted!.avatarId } : {}),
        birdColor: demoted!.birdColor,
        connected: demoted!.connected,
        disconnectedAt: demoted!.disconnectedAt,
      });
    } else {
      s.players.push(this.asPlayer(promoted!));
    }
    return { ok: true, changed: true };
  }

  private pruneRematchVotes(): string[] {
    const s = this.state!;
    if (!Array.isArray(s.rematchReadyIds)) s.rematchReadyIds = [];
    const connectedIds = new Set(s.players.filter((p) => p.connected).map((p) => p.id));
    s.rematchReadyIds = [...new Set(s.rematchReadyIds.filter((id) => connectedIds.has(id)))];
    return s.rematchReadyIds;
  }

  private promoteWaitingSpectators(): void {
    const s = this.state!;
    s.players = s.players.filter((p) => p.connected);
    while (s.players.length < FLAPPY_ROOM_CAPACITY[s.kind]) {
      const index = s.spectators.findIndex((p) => p.connected);
      if (index < 0) break;
      s.players.push(this.asPlayer(s.spectators.splice(index, 1)[0]!));
    }
  }

  private maybeStartRematch(): boolean {
    const s = this.state!;
    if (s.status !== 'finished') return false;
    const ready = this.pruneRematchVotes();
    const activeConnected = s.players.filter((p) => p.connected);
    if (activeConnected.length < 2) return false;
    if (!activeConnected.every((p) => ready.includes(p.id))) return false;
    this.promoteWaitingSpectators();
    return this.beginMatch().ok;
  }

  private beginMatch(): FlappyActionResult {
    const s = this.state!;
    const ready = s.players.filter((p) => p.connected);
    if (ready.length < 2) return fail('need_players', 'You need at least 2 connected players.');
    s.players = ready.map((p) => this.asPlayer(p));
    s.status = 'playing';
    s.gameNumber += 1;
    s.seed = this.newSeed();
    s.startedAt = this.now() + FLAPPY_COUNTDOWN_MS;
    s.finishedAt = null;
    s.results = null;
    s.rematchReadyIds = [];
    this.lastSeen.clear();
    return { ok: true, changed: true };
  }

  rematch(
    token: string,
    toLobby = false,
    options?: { gameNumber?: unknown; cancel?: unknown },
  ): FlappyActionResult {
    const s = this.state;
    if (!s) return fail('room_not_found', 'That room does not exist.');
    if (s.status !== 'finished') return fail('bad_state', 'The match is still running.');
    if (options?.gameNumber !== undefined && options.gameNumber !== s.gameNumber) {
      return { ok: true };
    }

    if (toLobby) {
      const denied = this.hostAction(token);
      if (denied) return denied;
      this.promoteWaitingSpectators();
      s.status = 'waiting';
      s.startedAt = null;
      s.finishedAt = null;
      s.results = null;
      s.rematchReadyIds = [];
      return { ok: true, changed: true };
    }

    const player = s.players.find((p) => p.token === token);
    if (!player) return fail('spectator_vote', 'Spectators cannot vote for a rematch.');
    if (!player.connected) return fail('disconnected', 'Reconnect to vote for a rematch.');

    const ready = this.pruneRematchVotes();
    const cancel = options?.cancel === true;
    const alreadyReady = ready.includes(player.id);

    if (cancel) {
      if (!alreadyReady) return { ok: true };
      s.rematchReadyIds = ready.filter((id) => id !== player.id);
      return { ok: true, changed: true };
    }

    if (alreadyReady) return { ok: true };
    s.rematchReadyIds = [...ready, player.id];
    this.maybeStartRematch();
    return { ok: true, changed: true };
  }

  /** Validates a live report from a seated, flying bird. Returns null if it must not be relayed. */
  preview(token: string, data: { score?: unknown; tick?: unknown; gameNumber?: unknown }): (FlappyActionResult & { from: string }) | null {
    const s = this.state;
    if (!s || s.status !== 'playing' || data.gameNumber !== s.gameNumber) return null;
    const player = s.players.find((p) => p.token === token);
    if (!player || !player.alive) return null;
    this.lastSeen.set(token, this.now());
    if (s.mode !== 'time_attack') {
      // Live numbers stay in memory until something else causes a write.
      const tick = this.clampTick(data.tick);
      player.ticks = Math.max(player.ticks, tick);
      player.score = Math.max(player.score, this.clampScore(data.score, tick));
    }
    return { ok: true, from: player.id, changed: this.maybeFinish() };
  }

  private elapsedTicks(): number {
    return Math.max(0, Math.floor(((this.now() - (this.state!.startedAt ?? this.now())) * 60) / 1000));
  }

  private clampTick(raw: unknown): number {
    return Math.min(count(raw), this.elapsedTicks() + 180);
  }

  private clampScore(raw: unknown, tick: number): number {
    const most = Math.floor((tick * SCROLL_SPEED * MAX_SPEED * FIXED_DT) / PIPE_SPACING) + 1;
    return Math.min(count(raw), most);
  }

  /** A crash. In Time Attack only `final` (time is up) ends the player's match. */
  die(token: string, data: { score?: unknown; tick?: unknown; final?: unknown; gameNumber?: unknown }): FlappyActionResult {
    const s = this.state;
    if (!s || s.status !== 'playing' || data.gameNumber !== s.gameNumber) return { ok: true };
    const player = s.players.find((p) => p.token === token);
    if (!player || !player.alive) return { ok: true };
    this.lastSeen.set(token, this.now());
    const tick = this.clampTick(data.tick);
    const score = this.clampScore(data.score, tick);
    let changed = false;
    if (s.mode === 'time_attack') {
      if (score > player.score) {
        player.score = score;
        player.ticks = this.elapsedTicks();
        changed = true;
      }
      if (data.final === true) {
        player.alive = false;
        changed = true;
      }
    } else {
      player.alive = false;
      player.ticks = Math.max(player.ticks, tick);
      player.score = Math.max(player.score, score);
      changed = true;
    }
    const finished = this.maybeFinish();
    return { ok: true, changed: changed || finished };
  }

  private maybeFinish(): boolean {
    const s = this.state!;
    if (s.status !== 'playing') return false;
    const flying = s.players.filter((p) => p.alive);
    if (flying.length === 0) return this.finish();
    if (s.mode === 'last_bird' && flying.length === 1) {
      // Wait until the survivor has provably outlasted everyone, so a slow message cannot flip the winner.
      const best = Math.max(0, ...s.players.filter((p) => !p.alive).map((p) => p.ticks));
      if (flying[0]!.ticks > best) return this.finish();
    }
    return false;
  }

  private finish(): boolean {
    const s = this.state!;
    const keys = (p: FlappyPlayerSeat): number[] =>
      s.mode === 'last_bird'
        ? [p.alive ? 1 : 0, p.ticks, p.score]
        : s.mode === 'time_attack'
          ? [p.score, -p.ticks]
          : [p.score, p.ticks];
    const compare = (a: number[], b: number[]) => {
      for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return b[i]! - a[i]!;
      return 0;
    };
    const ranked = [...s.players].sort((a, b) => compare(keys(a), keys(b)));
    let place = 1;
    s.results = ranked.map((p, i) => {
      if (i > 0 && compare(keys(ranked[i - 1]!), keys(p)) !== 0) place = i + 1;
      return {
        id: p.id,
        name: p.name,
        birdColor: p.birdColor,
        place,
        score: p.score,
        survivalMs: Math.round((p.ticks * 1000) / 60),
      };
    });
    for (const p of s.players) p.alive = false;
    s.status = 'finished';
    s.finishedAt = this.now();
    s.rematchReadyIds = [];
    this.ensureHost();
    return true;
  }

  chat(token: string, text: unknown): FlappyActionResult {
    const found = this.findByToken(token);
    const clean = cleanText(text, FLAPPY_CHAT_MAX_LENGTH);
    if (!found || !clean) return fail('bad_chat', 'Message not sent.');
    const now = this.now();
    const recent = (this.chatTimes.get(token) ?? []).filter((t) => now - t < 3_000);
    if (recent.length >= 5) return fail('chat_rate', 'You are sending messages too fast.');
    this.chatTimes.set(token, [...recent, now]);
    this.state!.chat = [
      ...this.state!.chat,
      { id: `${now.toString(36)}-${Math.floor(this.random() * 1e6).toString(36)}`, name: found.seat.name, text: clean },
    ].slice(-30);
    return { ok: true, changed: true };
  }

  leave(token: string): FlappyActionResult {
    const found = this.findByToken(token);
    if (!found) return { ok: true };
    this.remove(token);
    return this.settle();
  }

  private remove(token: string): void {
    const s = this.state!;
    const departingPlayer = s.players.find((p) => p.token === token);
    if (departingPlayer && Array.isArray(s.rematchReadyIds)) {
      s.rematchReadyIds = s.rematchReadyIds.filter((id) => id !== departingPlayer.id);
    }
    s.spectators = s.spectators.filter((p) => p.token !== token);
    s.players = s.players.filter((p) => p.token !== token);
    this.lastSeen.delete(token);
  }

  /** Tidies up after people go: hands over host, promotes watchers, ends or closes the room. */
  private settle(): FlappyActionResult {
    const s = this.state!;
    if (s.status === 'waiting' && s.players.length === 0 && s.spectators.length > 0) {
      s.players.push(this.asPlayer(s.spectators.shift()!));
    }
    if (s.players.length === 0 && s.spectators.length === 0) {
      this.state = null;
      return { ok: true, closeRoom: true };
    }
    this.ensureHost();
    if (s.status === 'playing') this.maybeFinish();
    else if (s.status === 'finished') this.maybeStartRematch();
    return { ok: true, changed: true };
  }

  disconnect(token: string): FlappyActionResult {
    const found = this.findByToken(token);
    if (!found) return { ok: true };
    found.seat.connected = false;
    found.seat.disconnectedAt = this.now();
    if (this.state!.status === 'finished') {
      if (Array.isArray(this.state!.rematchReadyIds)) {
        this.state!.rematchReadyIds = this.state!.rematchReadyIds.filter((id) => id !== found.seat.id);
      }
      this.ensureHost();
      this.maybeStartRematch();
    }
    return { ok: true, changed: true };
  }

  /** Runs every expired deadline. Cheap, and safe to call on any incoming message. */
  checkDeadlines(): FlappyActionResult {
    const s = this.state;
    if (!s) return { ok: true };
    const now = this.now();
    if (s.players.length === 0 && s.spectators.length === 0) {
      this.state = null;
      return { ok: true, closeRoom: true };
    }
    if (s.status === 'finished') {
      if (s.finishedAt === null || !Number.isFinite(s.finishedAt)) {
        s.finishedAt = now;
        return { ok: true, changed: true };
      }
      if (now >= s.finishedAt + FINISHED_ABANDON_MS) {
        this.state = null;
        return { ok: true, closeRoom: true };
      }
      return { ok: true };
    }
    let changed = false;
    const expired = (p: FlappySeat) =>
      !p.connected && p.disconnectedAt !== null && now - p.disconnectedAt >= FLAPPY_DISCONNECT_GRACE_MS;
    const watchers = s.spectators.filter((p) => !expired(p));
    if (watchers.length !== s.spectators.length) {
      s.spectators = watchers;
      changed = true;
    }
    if (s.status === 'waiting') {
      const stay = s.players.filter((p) => !expired(p));
      if (stay.length !== s.players.length) {
        s.players = stay;
        changed = true;
      }
    } else {
      if (s.startedAt === null || !Number.isFinite(s.startedAt)) {
        s.startedAt = now;
        changed = true;
      }
      const run = now - s.startedAt;
      const timeUp =
        run >= MATCH_MAX_MS || (s.mode === 'time_attack' && run >= FLAPPY_TIME_ATTACK_MS + TIME_ATTACK_SETTLE_MS);
      for (const p of s.players) {
        if (!p.alive) continue;
        let stalled = false;
        if (s.mode !== 'time_attack' && p.connected && run > 0) {
          const seen = this.lastSeen.get(p.token);
          if (seen === undefined) this.lastSeen.set(p.token, Math.max(now, s.startedAt));
          else stalled = now - seen >= STALL_MS;
        }
        if (expired(p) || stalled || timeUp) {
          p.alive = false;
          changed = true;
        }
      }
      if (this.maybeFinish()) changed = true;
    }
    if (!changed) return { ok: true };
    return this.settle();
  }

  /** Earliest future deadline that needs the server to wake itself, or null for none. */
  getNextAlarmTime(): number | null {
    const s = this.state;
    if (!s) return null;
    if (s.players.length === 0 && s.spectators.length === 0) return null;
    const now = this.now();
    let times: number[];
    if (s.status === 'finished') {
      times = [(s.finishedAt ?? now) + FINISHED_ABANDON_MS];
    } else {
      // Forfeited birds in a running match need no further wake-up.
      const holds = [...(s.status === 'playing' ? s.players.filter((p) => p.alive) : s.players), ...s.spectators];
      times = holds
        .filter((p) => !p.connected && p.disconnectedAt !== null)
        .map((p) => p.disconnectedAt! + FLAPPY_DISCONNECT_GRACE_MS);
    }
    const future = times.filter((t) => Number.isFinite(t) && t > now);
    return future.length ? Math.min(...future) : null;
  }

  snapshot(token: string): FlappyRoomSnapshot | null {
    const found = this.findByToken(token);
    const s = this.state;
    if (!found || !s) return null;
    return {
      roomCode: s.roomCode,
      status: s.status,
      kind: s.kind,
      mode: s.mode,
      map: s.map,
      players: s.players.map((p) => ({
        id: p.id,
        name: p.name,
        ...(p.avatarId ? { avatarId: p.avatarId } : {}),
        birdColor: p.birdColor,
        isHost: p.id === s.hostId,
        connected: p.connected,
        alive: p.alive,
        score: p.score,
      })),
      spectators: s.spectators.map((sp) => ({
        id: sp.id,
        name: sp.name,
        ...(sp.avatarId ? { avatarId: sp.avatarId } : {}),
        birdColor: sp.birdColor,
        connected: sp.connected,
      })),
      spectatorCount: s.spectators.length,
      chat: [...s.chat],
      seed: s.seed,
      gameNumber: s.gameNumber,
      startedAt: s.startedAt,
      results: s.results,
      rematchReadyIds: s.status === 'finished' ? [...this.pruneRematchVotes()] : [],
      yourId: found.seat.id,
      isSpectator: found.spectator,
      isHost: found.seat.id === s.hostId,
      serverNow: this.now(),
    };
  }
}
