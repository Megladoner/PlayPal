import {
  clampFlickVelocity,
  computeBandLaunchVelocity,
  countPucksBySide,
  createInitialPucks,
  resolveDraggedPuckPosition,
  stepSlingPuckPhysics,
  updateDragBandArmed,
} from './slingPuckPhysics';
import {
  FIXED_DT,
  PHYSICS_SUBSTEPS,
  type SlingPuck,
  type SlingPuckCounts,
  type SlingPuckSide,
} from './slingPuckTypes';
import {
  encodeCompactFrame,
  SLINGPUCK_AVATAR_URL_MAX_LENGTH,
  SLINGPUCK_AVATAR_URL_PREFIX,
  SLINGPUCK_CHAT_MAX_HISTORY,
  SLINGPUCK_CHAT_MAX_LENGTH,
  SLINGPUCK_COUNTDOWN_TOTAL_MS,
  SLINGPUCK_DISCONNECT_GRACE_MS,
  SLINGPUCK_MAX_PLAYERS,
  SLINGPUCK_MAX_SPECTATORS,
  type SlingPuckAssignTarget,
  type SlingPuckCompactFrame,
  type SlingPuckOnlineChatMessage,
  type SlingPuckOnlineDragState,
  type SlingPuckOnlineGameOver,
  type SlingPuckOnlineParticipant,
  type SlingPuckOnlineRoomNotice,
  type SlingPuckOnlineRoomSnapshot,
  type SlingPuckOnlineShotFx,
  type SlingPuckOnlineStatus,
  type SlingPuckRoomProbeResult,
  type SlingPuckSeatRole,
} from './onlineProtocol';

export const SLINGPUCK_MIN_ALARM_DELAY_MS = 5_000;
export const SLINGPUCK_WAITING_ABANDON_MS = 30 * 60_000;
export const SLINGPUCK_FINISHED_ABANDON_MS = 30 * 60_000;
const CHAT_RATE_WINDOW_MS = 3_000;
const CHAT_RATE_MAX_COUNT = 5;

export interface SlingPuckParticipantInternal {
  id: string;
  token: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  role: SlingPuckSeatRole;
  side: SlingPuckSide | null;
  isHost: boolean;
  joinOrder: number;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface PersistedSlingPuckRoomState {
  roomCode: string;
  status: SlingPuckOnlineStatus;
  hostId: string;
  participants: SlingPuckParticipantInternal[];
  nextJoinOrder: number;
  pucks: SlingPuck[];
  counts: SlingPuckCounts;
  p1Slings: number;
  p2Slings: number;
  countdownEndsAt: number | null;
  startedAt: number | null;
  finishedAt: number | null;
  gameOver: SlingPuckOnlineGameOver | null;
  rematchReadyIds: string[];
  chat: SlingPuckOnlineChatMessage[];
  gameNumber: number;
  createdAt: number;
  updatedAt: number;
}

interface LiveDrag {
  puckId: number;
  side: SlingPuckSide;
  token: string;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  lastMoveMs: number;
  velX: number;
  velY: number;
  bandArmed: boolean;
}

export interface SlingPuckEngineActionResult {
  ok: boolean;
  error?: { code: string; message: string };
  broadcastState?: boolean;
  persist?: boolean;
  closeRoom?: boolean;
  closeReason?: string;
  deleteStorage?: boolean;
  chatMessage?: SlingPuckOnlineChatMessage;
  notices?: SlingPuckOnlineRoomNotice[];
  shotFx?: SlingPuckOnlineShotFx;
  participantId?: string;
  role?: SlingPuckSeatRole;
}

export interface SlingPuckSimulationStepResult {
  stateChanged: boolean;
  finished: boolean;
  persist: boolean;
  frame: SlingPuckCompactFrame | null;
}

function sanitizePlayerName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
  return cleaned || fallback;
}

export function sanitizeSlingPuckToken(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.length < 16 || trimmed.length > 128) return '';
  return /^[A-Za-z0-9_-]+$/.test(trimmed) ? trimmed : '';
}

export function sanitizeSlingPuckAvatarId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 32);
  return /^[a-z0-9_-]+$/i.test(trimmed) ? trimmed : undefined;
}

export function sanitizeSlingPuckAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed.startsWith(SLINGPUCK_AVATAR_URL_PREFIX)) return undefined;
  if (trimmed.length > SLINGPUCK_AVATAR_URL_MAX_LENGTH) return undefined;
  return trimmed;
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SLINGPUCK_CHAT_MAX_LENGTH);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clonePucks(pucks: ReadonlyArray<SlingPuck>): SlingPuck[] {
  return pucks.map((p) => ({ ...p }));
}

export interface SlingPuckRoomEngineOptions {
  now?: () => number;
  random?: () => number;
  initialState?: PersistedSlingPuckRoomState | null;
}

/**
 * Pure, authoritative 1v1 Sling Puck room engine shared between Cloudflare Durable Objects
 * and the local BroadcastChannel fallback.
 *
 * Physics ticks run strictly in memory (`stepSimulation`) with zero storage writes; only
 * lifecycle transitions signal `persist: true`.
 */
export class SlingPuckRoomEngine {
  public state: PersistedSlingPuckRoomState | null = null;
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;
  private chatRate = new Map<string, number[]>();
  private liveDrags = new Map<SlingPuckSide, LiveDrag>();
  private draggedIds = new Set<number>();
  private frameSeq = 0;
  private idSeq = 0;

  constructor(options: SlingPuckRoomEngineOptions = {}) {
    this.nowFn = options.now ?? (() => Date.now());
    this.randomFn = options.random ?? (() => Math.random());
    if (options.initialState) {
      this.state = this.normalizePersistedState(options.initialState);
    }
  }

  public normalizePersistedState(raw: PersistedSlingPuckRoomState): PersistedSlingPuckRoomState {
    const now = this.nowFn();
    if (!Array.isArray(raw.participants)) raw.participants = [];
    if (!Array.isArray(raw.rematchReadyIds)) raw.rematchReadyIds = [];
    if (!Array.isArray(raw.chat)) raw.chat = [];
    if (!Array.isArray(raw.pucks) || raw.pucks.length !== 10) {
      raw.pucks = createInitialPucks();
    }
    raw.counts = countPucksBySide(raw.pucks);
    if (typeof raw.nextJoinOrder !== 'number' || !Number.isFinite(raw.nextJoinOrder)) {
      const maxOrder = raw.participants.reduce(
        (m, p) => (typeof p.joinOrder === 'number' && p.joinOrder > m ? p.joinOrder : m),
        0,
      );
      raw.nextJoinOrder = maxOrder + 1;
    }
    if (!isFiniteNum(raw.p1Slings) || raw.p1Slings < 0) raw.p1Slings = 0;
    if (!isFiniteNum(raw.p2Slings) || raw.p2Slings < 0) raw.p2Slings = 0;
    if (!isFiniteNum(raw.gameNumber) || raw.gameNumber < 1) raw.gameNumber = 1;
    if (!isFiniteNum(raw.createdAt)) raw.createdAt = now;
    if (!isFiniteNum(raw.updatedAt)) raw.updatedAt = now;
    if (raw.status === 'countdown' && !isFiniteNum(raw.countdownEndsAt)) {
      raw.countdownEndsAt = now + SLINGPUCK_COUNTDOWN_TOTAL_MS;
    }
    if (raw.status === 'playing' && !isFiniteNum(raw.startedAt)) {
      raw.startedAt = now;
    }
    if (raw.status === 'finished' && !isFiniteNum(raw.finishedAt)) {
      raw.finishedAt = now;
    }
    this.syncHostFlags(raw);
    return raw;
  }

  private makeId(prefix: string): string {
    this.idSeq += 1;
    return `${prefix}_${this.nowFn().toString(36)}_${this.idSeq.toString(36)}_${Math.floor(this.randomFn() * 1e6).toString(36)}`;
  }

  private makeNotice(text: string, kind: SlingPuckOnlineRoomNotice['kind']): SlingPuckOnlineRoomNotice {
    return {
      id: this.makeId('n'),
      text,
      kind,
      sentAt: this.nowFn(),
    };
  }

  private syncHostFlags(state: PersistedSlingPuckRoomState): void {
    for (const p of state.participants) {
      p.isHost = p.id === state.hostId;
    }
  }

  private clearLiveDrags(): void {
    this.liveDrags.clear();
    this.draggedIds.clear();
  }

  private getSidePlayer(
    state: PersistedSlingPuckRoomState,
    side: SlingPuckSide,
  ): SlingPuckParticipantInternal | undefined {
    return state.participants.find((p) => p.role === 'player' && p.side === side);
  }

  private getPlayers(state: PersistedSlingPuckRoomState): SlingPuckParticipantInternal[] {
    return state.participants
      .filter((p) => p.role === 'player')
      .sort((a, b) => (a.side === 'p1' ? 0 : 1) - (b.side === 'p1' ? 0 : 1));
  }

  private getSpectators(state: PersistedSlingPuckRoomState): SlingPuckParticipantInternal[] {
    return state.participants
      .filter((p) => p.role === 'spectator')
      .sort((a, b) => a.joinOrder - b.joinOrder);
  }

  public findParticipantByToken(token: string): SlingPuckParticipantInternal | undefined {
    if (!this.state || !token) return undefined;
    return this.state.participants.find((p) => p.token === token);
  }

  private toPublicParticipant(p: SlingPuckParticipantInternal): SlingPuckOnlineParticipant {
    return {
      id: p.id,
      name: p.name,
      avatarId: p.avatarId,
      avatarUrl: p.avatarUrl,
      role: p.role,
      side: p.side,
      isHost: p.isHost,
      joinOrder: p.joinOrder,
      joinedAt: p.joinedAt,
      connected: p.connected,
      disconnectedAt: p.disconnectedAt,
    };
  }

  public getPublicDrags(): SlingPuckOnlineDragState[] {
    const out: SlingPuckOnlineDragState[] = [];
    for (const drag of this.liveDrags.values()) {
      out.push({
        puckId: drag.puckId,
        side: drag.side,
        x: drag.x,
        y: drag.y,
        bandArmed: drag.bandArmed,
      });
    }
    return out;
  }

  public getPublicSnapshotForToken(token: string): SlingPuckOnlineRoomSnapshot | null {
    const s = this.state;
    if (!s || s.status === 'closed') return null;
    const you = s.participants.find((p) => p.token === token);
    if (!you) return null;

    return {
      roomCode: s.roomCode,
      status: s.status,
      hostId: s.hostId,
      participants: s.participants.map((p) => this.toPublicParticipant(p)),
      yourId: you.id,
      yourRole: you.role,
      yourSide: you.side,
      isHost: you.id === s.hostId,
      pucks: clonePucks(s.pucks),
      counts: { ...s.counts },
      drags: this.getPublicDrags(),
      p1Slings: s.p1Slings,
      p2Slings: s.p2Slings,
      countdownEndsAt: s.countdownEndsAt,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
      gameOver: s.gameOver ? { ...s.gameOver } : null,
      rematchReadyIds: [...s.rematchReadyIds],
      chat: s.chat.slice(-SLINGPUCK_CHAT_MAX_HISTORY),
      gameNumber: s.gameNumber,
      frameSeq: this.frameSeq,
      serverNow: this.nowFn(),
    };
  }

  public getRoomProbe(): SlingPuckRoomProbeResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { exists: false };
    }
    const players = this.getPlayers(s).length;
    const spectators = this.getSpectators(s).length;
    const openPlayerSeat = s.status === 'waiting' && players < SLINGPUCK_MAX_PLAYERS;
    const openSpectatorSeat = spectators < SLINGPUCK_MAX_SPECTATORS;
    return {
      exists: true,
      status: s.status,
      players,
      maxPlayers: SLINGPUCK_MAX_PLAYERS,
      spectators,
      maxSpectators: SLINGPUCK_MAX_SPECTATORS,
      canJoin: openPlayerSeat || openSpectatorSeat,
      full: !openPlayerSeat && !openSpectatorSeat,
    };
  }

  public isActiveSimulation(): boolean {
    return Boolean(
      this.state && (this.state.status === 'countdown' || this.state.status === 'playing'),
    );
  }

  public createRoom(
    roomCode: string,
    payload: {
      name?: unknown;
      avatarId?: unknown;
      avatarUrl?: unknown;
      token?: unknown;
    },
  ): SlingPuckEngineActionResult {
    const token = sanitizeSlingPuckToken(payload.token);
    if (!token) {
      return { ok: false, error: { code: 'bad_token', message: 'Invalid player token.' } };
    }
    if (this.state && this.state.status !== 'closed') {
      // Idempotent reconnect if creator already exists
      const existing = this.findParticipantByToken(token);
      if (existing) {
        return this.joinRoom(payload);
      }
      return this.joinRoom(payload);
    }

    const now = this.nowFn();
    const hostId = this.makeId('p');
    const host: SlingPuckParticipantInternal = {
      id: hostId,
      token,
      name: sanitizePlayerName(payload.name, 'Player 1'),
      avatarId: sanitizeSlingPuckAvatarId(payload.avatarId),
      avatarUrl: sanitizeSlingPuckAvatarUrl(payload.avatarUrl),
      role: 'player',
      side: 'p1',
      isHost: true,
      joinOrder: 1,
      joinedAt: now,
      connected: true,
      disconnectedAt: null,
    };
    const pucks = createInitialPucks();
    this.clearLiveDrags();
    this.frameSeq = 0;

    this.state = {
      roomCode,
      status: 'waiting',
      hostId,
      participants: [host],
      nextJoinOrder: 2,
      pucks,
      counts: countPucksBySide(pucks),
      p1Slings: 0,
      p2Slings: 0,
      countdownEndsAt: null,
      startedAt: null,
      finishedAt: null,
      gameOver: null,
      rematchReadyIds: [],
      chat: [],
      gameNumber: 1,
      createdAt: now,
      updatedAt: now,
    };

    return {
      ok: true,
      broadcastState: true,
      persist: true,
      participantId: hostId,
      role: 'player',
    };
  }

  public joinRoom(payload: {
    name?: unknown;
    avatarId?: unknown;
    avatarUrl?: unknown;
    token?: unknown;
  }): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room is no longer available.' } };
    }
    const token = sanitizeSlingPuckToken(payload.token);
    if (!token) {
      return { ok: false, error: { code: 'bad_token', message: 'Invalid player token.' } };
    }

    const now = this.nowFn();
    const avatarId = sanitizeSlingPuckAvatarId(payload.avatarId);
    const avatarUrl = sanitizeSlingPuckAvatarUrl(payload.avatarUrl);

    // Reconnecting participant ALWAYS reclaims their existing slot — even when spectator cap is 5/5!
    const existing = s.participants.find((p) => p.token === token);
    if (existing) {
      existing.name = sanitizePlayerName(payload.name, existing.name);
      if (avatarId !== undefined) existing.avatarId = avatarId;
      if (avatarUrl !== undefined) existing.avatarUrl = avatarUrl;
      existing.connected = true;
      existing.disconnectedAt = null;
      s.updatedAt = now;
      return {
        ok: true,
        broadcastState: true,
        persist: true,
        participantId: existing.id,
        role: existing.role,
      };
    }

    const displayName = sanitizePlayerName(payload.name, `Player ${s.nextJoinOrder}`);
    const p1Taken = Boolean(this.getSidePlayer(s, 'p1'));
    const p2Taken = Boolean(this.getSidePlayer(s, 'p2'));
    const canSeatAsPlayer = s.status === 'waiting' && (!p1Taken || !p2Taken);

    if (canSeatAsPlayer) {
      const side: SlingPuckSide = !p1Taken ? 'p1' : 'p2';
      const participant: SlingPuckParticipantInternal = {
        id: this.makeId('p'),
        token,
        name: displayName,
        avatarId,
        avatarUrl,
        role: 'player',
        side,
        isHost: false,
        joinOrder: s.nextJoinOrder++,
        joinedAt: now,
        connected: true,
        disconnectedAt: null,
      };
      s.participants.push(participant);
      s.updatedAt = now;
      return {
        ok: true,
        broadcastState: true,
        persist: true,
        participantId: participant.id,
        role: 'player',
        notices: [this.makeNotice(`${participant.name} joined the room`, 'join')],
      };
    }

    // Active match or 2/2 players already seated -> auto-spectator (max 5)
    const spectators = this.getSpectators(s);
    if (spectators.length >= SLINGPUCK_MAX_SPECTATORS) {
      return { ok: false, error: { code: 'room_full', message: 'Room is full.' } };
    }
    const spectator: SlingPuckParticipantInternal = {
      id: this.makeId('p'),
      token,
      name: displayName,
      avatarId,
      avatarUrl,
      role: 'spectator',
      side: null,
      isHost: false,
      joinOrder: s.nextJoinOrder++,
      joinedAt: now,
      connected: true,
      disconnectedAt: null,
    };
    s.participants.push(spectator);
    s.updatedAt = now;
    return {
      ok: true,
      broadcastState: true,
      persist: true,
      participantId: spectator.id,
      role: 'spectator',
      notices: [this.makeNotice(`${spectator.name} joined as spectator`, 'join')],
    };
  }

  public handleAssignSeat(
    actorToken: string,
    payload: { participantId?: unknown; target?: unknown },
  ): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }
    const actor = this.findParticipantByToken(actorToken);
    if (!actor || actor.id !== s.hostId) {
      return { ok: false, error: { code: 'not_host', message: 'Only the host can manage seats.' } };
    }
    if (s.status !== 'waiting') {
      return { ok: false, error: { code: 'not_waiting', message: 'Seats can only be changed in the lobby.' } };
    }

    const participantId = typeof payload.participantId === 'string' ? payload.participantId : '';
    const target = payload.target as SlingPuckAssignTarget;
    if (target !== 'p1' && target !== 'p2' && target !== 'spectator') {
      return { ok: false, error: { code: 'bad_target', message: 'Invalid seat target.' } };
    }

    const person = s.participants.find((p) => p.id === participantId);
    if (!person) {
      return { ok: false, error: { code: 'participant_not_found', message: 'Participant not found.' } };
    }

    if (target === 'spectator') {
      if (person.role === 'spectator') return { ok: true };
      if (this.getSpectators(s).length >= SLINGPUCK_MAX_SPECTATORS) {
        return { ok: false, error: { code: 'room_full', message: 'Spectator list is full.' } };
      }
      person.role = 'spectator';
      person.side = null;
      s.updatedAt = this.nowFn();
      return {
        ok: true,
        broadcastState: true,
        persist: true,
        notices: [this.makeNotice(`${person.name} moved to spectators`, 'seat')],
      };
    }

    // Target is 'p1' or 'p2'
    if (person.role === 'player' && person.side === target) {
      return { ok: true };
    }

    const occupant = this.getSidePlayer(s, target);
    const prevRole = person.role;
    const prevSide = person.side;

    person.role = 'player';
    person.side = target;

    if (occupant && occupant.id !== person.id) {
      if (prevRole === 'player' && prevSide) {
        // Swap sides between the two seated players
        occupant.side = prevSide;
        s.updatedAt = this.nowFn();
        return {
          ok: true,
          broadcastState: true,
          persist: true,
          notices: [this.makeNotice(`${person.name} and ${occupant.name} swapped sides`, 'seat')],
        };
      }
      // Promoting a spectator into an occupied seat swaps the old occupant to spectator cleanly
      occupant.role = 'spectator';
      occupant.side = null;
      s.updatedAt = this.nowFn();
      return {
        ok: true,
        broadcastState: true,
        persist: true,
        notices: [
          this.makeNotice(
            `${person.name} moved in · ${occupant.name} moved to spectators`,
            'seat',
          ),
        ],
      };
    }

    s.updatedAt = this.nowFn();
    return {
      ok: true,
      broadcastState: true,
      persist: true,
      notices: [
        this.makeNotice(
          `${person.name} took ${target === 'p1' ? 'Amber (Side A)' : 'Ebony (Side B)'}`,
          'seat',
        ),
      ],
    };
  }

  public handleSwapSides(actorToken: string): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }
    const actor = this.findParticipantByToken(actorToken);
    if (!actor || actor.id !== s.hostId) {
      return { ok: false, error: { code: 'not_host', message: 'Only the host can swap sides.' } };
    }
    if (s.status !== 'waiting') {
      return { ok: false, error: { code: 'not_waiting', message: 'Sides can only be swapped in the lobby.' } };
    }

    const p1 = this.getSidePlayer(s, 'p1');
    const p2 = this.getSidePlayer(s, 'p2');
    if (!p1 && !p2) return { ok: true };
    if (p1) p1.side = 'p2';
    if (p2) p2.side = 'p1';
    s.updatedAt = this.nowFn();
    return {
      ok: true,
      broadcastState: true,
      persist: true,
      notices: [this.makeNotice('Player sides swapped', 'seat')],
    };
  }

  private beginMatchCountdown(s: PersistedSlingPuckRoomState, now: number): void {
    this.clearLiveDrags();
    s.pucks = createInitialPucks();
    s.counts = countPucksBySide(s.pucks);
    s.p1Slings = 0;
    s.p2Slings = 0;
    s.gameOver = null;
    s.rematchReadyIds = [];
    s.status = 'countdown';
    s.countdownEndsAt = now + SLINGPUCK_COUNTDOWN_TOTAL_MS;
    s.startedAt = null;
    s.finishedAt = null;
    s.updatedAt = now;
  }

  public handleStartGame(actorToken: string): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }
    const actor = this.findParticipantByToken(actorToken);
    if (!actor || actor.id !== s.hostId) {
      return { ok: false, error: { code: 'not_host', message: 'Only the host can start the match.' } };
    }
    if (s.status !== 'waiting') {
      return { ok: false, error: { code: 'not_waiting', message: 'Match already started.' } };
    }
    const p1 = this.getSidePlayer(s, 'p1');
    const p2 = this.getSidePlayer(s, 'p2');
    if (!p1 || !p2) {
      return {
        ok: false,
        error: { code: 'incomplete_players', message: 'Seat both players before starting.' },
      };
    }

    this.beginMatchCountdown(s, this.nowFn());
    return { ok: true, broadcastState: true, persist: true };
  }

  public handleDragStart(
    actorToken: string,
    payload: { puckId?: unknown; x?: unknown; y?: unknown },
  ): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status !== 'playing') return { ok: true };
    const actor = this.findParticipantByToken(actorToken);
    if (!actor || actor.role !== 'player' || !actor.side) {
      return { ok: false, error: { code: 'spectator_not_allowed', message: 'Spectators can watch and chat only.' } };
    }

    const puckId = typeof payload.puckId === 'number' ? Math.round(payload.puckId) : -1;
    const puck = s.pucks.find((p) => p.id === puckId);
    if (!puck || puck.side !== actor.side) return { ok: true };

    // Prevent grabbing a puck the opponent somehow already holds
    if (this.draggedIds.has(puckId)) return { ok: true };

    // Release any previous stale drag owned by this player
    const prevDrag = this.liveDrags.get(actor.side);
    if (prevDrag) {
      this.draggedIds.delete(prevDrag.puckId);
      this.liveDrags.delete(actor.side);
    }

    const now = this.nowFn();
    puck.vx = 0;
    puck.vy = 0;
    const bandArmed = updateDragBandArmed(actor.side, puck.y, false);
    this.draggedIds.add(puckId);
    this.liveDrags.set(actor.side, {
      puckId,
      side: actor.side,
      token: actorToken,
      x: puck.x,
      y: puck.y,
      lastX: puck.x,
      lastY: puck.y,
      lastMoveMs: now,
      velX: 0,
      velY: 0,
      bandArmed,
    });

    if (isFiniteNum(payload.x) && isFiniteNum(payload.y)) {
      this.handleDragMove(actorToken, payload);
    }

    return { ok: true };
  }

  public handleDragMove(
    actorToken: string,
    payload: { x?: unknown; y?: unknown; vx?: unknown; vy?: unknown },
  ): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status !== 'playing') return { ok: true };
    const actor = this.findParticipantByToken(actorToken);
    if (!actor || actor.role !== 'player' || !actor.side) return { ok: true };

    const drag = this.liveDrags.get(actor.side);
    if (!drag || drag.token !== actorToken) return { ok: true };

    if (!isFiniteNum(payload.x) || !isFiniteNum(payload.y)) return { ok: true };

    const puck = s.pucks.find((p) => p.id === drag.puckId);
    if (!puck || puck.side !== drag.side) {
      this.draggedIds.delete(drag.puckId);
      this.liveDrags.delete(drag.side);
      return { ok: true };
    }

    const now = this.nowFn();
    if (isFiniteNum(payload.vx) && isFiniteNum(payload.vy)) {
      drag.velX = Math.max(-2500, Math.min(2500, payload.vx));
      drag.velY = Math.max(-2500, Math.min(2500, payload.vy));
    } else {
      const dtSec = (now - drag.lastMoveMs) / 1000;
      if (dtSec > 0.12) {
        drag.velX = 0;
        drag.velY = 0;
      } else if (dtSec >= 0.004) {
        drag.velX = drag.velX * 0.35 + ((payload.x - drag.lastX) / dtSec) * 0.65;
        drag.velY = drag.velY * 0.35 + ((payload.y - drag.lastY) / dtSec) * 0.65;
      }
    }

    const resolved = resolveDraggedPuckPosition(
      s.pucks,
      drag.puckId,
      payload.x,
      payload.y,
      this.draggedIds,
      drag.velX,
      drag.velY,
    );
    if (!resolved) return { ok: true };

    drag.x = resolved.x;
    drag.y = resolved.y;
    drag.lastX = resolved.x;
    drag.lastY = resolved.y;
    drag.lastMoveMs = now;
    drag.bandArmed = updateDragBandArmed(drag.side, resolved.y, drag.bandArmed);

    return { ok: true };
  }

  public handleDragEnd(
    actorToken: string,
    payload: { cancelled?: unknown; x?: unknown; y?: unknown; vx?: unknown; vy?: unknown },
  ): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status !== 'playing') return { ok: true };
    const actor = this.findParticipantByToken(actorToken);
    if (!actor || actor.role !== 'player' || !actor.side) return { ok: true };

    const drag = this.liveDrags.get(actor.side);
    if (!drag || drag.token !== actorToken) return { ok: true };

    // Apply final release coordinate before clearing drag so fast flick shots never lose pullback depth
    if (!payload.cancelled && isFiniteNum(payload.x) && isFiniteNum(payload.y)) {
      this.handleDragMove(actorToken, payload);
    }

    this.liveDrags.delete(actor.side);
    this.draggedIds.delete(drag.puckId);

    const puck = s.pucks.find((p) => p.id === drag.puckId);
    if (!puck || payload.cancelled || puck.side !== drag.side) {
      return { ok: true };
    }

    const launch = computeBandLaunchVelocity(drag.side, puck.x, puck.y);
    if (drag.bandArmed && launch.canLaunch) {
      puck.vx = launch.vx;
      puck.vy = launch.vy;
      if (drag.side === 'p1') s.p1Slings += 1;
      else s.p2Slings += 1;

      return {
        ok: true,
        shotFx: {
          side: drag.side,
          puckId: puck.id,
          power: Math.round(launch.power * 100) / 100,
          stretch: Math.round(launch.stretch * 10) / 10,
          x: Math.round(puck.x * 10) / 10,
        },
      };
    }

    if (!drag.bandArmed || !launch.engaged) {
      const ageMs = this.nowFn() - drag.lastMoveMs;
      if (ageMs < 110) {
        const flick = clampFlickVelocity(drag.velX, drag.velY);
        puck.vx = flick.vx;
        puck.vy = flick.vy;
      }
    }

    return { ok: true };
  }

  /**
   * Advances the authoritative simulation by one fixed step (`FIXED_DT`) purely in memory.
   * NEVER writes to Durable Object storage except on the lifecycle transitions
   * (`countdown -> playing` or `playing -> finished`).
   */
  public stepSimulation(dt: number = FIXED_DT, emitFrame = true): SlingPuckSimulationStepResult {
    const s = this.state;
    if (!s) return { stateChanged: false, finished: false, persist: false, frame: null };

    const now = this.nowFn();

    if (s.status === 'countdown') {
      if (s.countdownEndsAt !== null && now >= s.countdownEndsAt) {
        s.status = 'playing';
        s.startedAt = now;
        s.countdownEndsAt = null;
        s.updatedAt = now;
        return { stateChanged: true, finished: false, persist: true, frame: null };
      }
      return { stateChanged: false, finished: false, persist: false, frame: null };
    }

    if (s.status !== 'playing') {
      return { stateChanged: false, finished: false, persist: false, frame: null };
    }

    const res = stepSlingPuckPhysics(s.pucks, dt, PHYSICS_SUBSTEPS, this.draggedIds);
    s.counts = res.counts;

    if (res.winner) {
      const loserSide: SlingPuckSide = res.winner === 'p1' ? 'p2' : 'p1';
      const winnerPlayer = this.getSidePlayer(s, res.winner);
      const durationMs = Math.max(0, now - (s.startedAt ?? now));
      this.clearLiveDrags();
      s.status = 'finished';
      s.finishedAt = now;
      s.updatedAt = now;
      s.rematchReadyIds = [];
      s.gameOver = {
        winnerSide: res.winner,
        loserSide,
        reason: 'cleared',
        headline: `${winnerPlayer?.name ?? (res.winner === 'p1' ? 'Player 1' : 'Player 2')} Wins!`,
        detail: 'All pucks cleared through the gate!',
        durationMs,
        p1Slings: s.p1Slings,
        p2Slings: s.p2Slings,
      };
      const frame = this.buildCompactFrame(now);
      return { stateChanged: true, finished: true, persist: true, frame };
    }

    const frame = emitFrame ? this.buildCompactFrame(now) : null;
    return { stateChanged: false, finished: false, persist: false, frame };
  }

  public buildCompactFrame(now = this.nowFn()): SlingPuckCompactFrame | null {
    const s = this.state;
    if (!s) return null;
    this.frameSeq += 1;
    const d1 = this.liveDrags.get('p1')?.puckId ?? null;
    const d2 = this.liveDrags.get('p2')?.puckId ?? null;
    return encodeCompactFrame(this.frameSeq, now, s.pucks, d1, d2, s.counts);
  }

  public handleResign(actorToken: string): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || (s.status !== 'playing' && s.status !== 'countdown')) {
      return { ok: false, error: { code: 'not_playing', message: 'No active match.' } };
    }
    const actor = this.findParticipantByToken(actorToken);
    if (!actor || actor.role !== 'player' || !actor.side) {
      return { ok: false, error: { code: 'spectator_not_allowed', message: 'Spectators cannot resign.' } };
    }

    const now = this.nowFn();
    const winnerSide: SlingPuckSide = actor.side === 'p1' ? 'p2' : 'p1';
    const winnerPlayer = this.getSidePlayer(s, winnerSide);
    const durationMs = Math.max(0, now - (s.startedAt ?? now));
    this.clearLiveDrags();
    s.status = 'finished';
    s.finishedAt = now;
    s.updatedAt = now;
    s.rematchReadyIds = [];
    s.gameOver = {
      winnerSide,
      loserSide: actor.side,
      reason: 'resign',
      headline: `${winnerPlayer?.name ?? 'Opponent'} Wins!`,
      detail: `${actor.name} resigned.`,
      durationMs,
      p1Slings: s.p1Slings,
      p2Slings: s.p2Slings,
    };

    return { ok: true, broadcastState: true, persist: true };
  }

  public handleRematch(
    actorToken: string,
    payload: { gameNumber?: unknown; cancel?: unknown; toLobby?: unknown },
  ): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }
    const actor = this.findParticipantByToken(actorToken);
    if (!actor || actor.role !== 'player') {
      return { ok: false, error: { code: 'spectator_not_allowed', message: 'Only seated players can rematch.' } };
    }

    if (payload.toLobby) {
      if (s.status !== 'finished' && s.status !== 'waiting') {
        return { ok: false, error: { code: 'not_finished', message: 'Finish the match first.' } };
      }
      this.clearLiveDrags();
      s.status = 'waiting';
      s.pucks = createInitialPucks();
      s.counts = countPucksBySide(s.pucks);
      s.p1Slings = 0;
      s.p2Slings = 0;
      s.countdownEndsAt = null;
      s.startedAt = null;
      s.finishedAt = null;
      s.gameOver = null;
      s.rematchReadyIds = [];
      s.updatedAt = this.nowFn();
      return { ok: true, broadcastState: true, persist: true };
    }

    if (s.status !== 'finished') {
      return { ok: false, error: { code: 'not_finished', message: 'Match has not finished yet.' } };
    }
    if (isFiniteNum(payload.gameNumber) && payload.gameNumber !== s.gameNumber) {
      return { ok: true };
    }

    if (payload.cancel) {
      s.rematchReadyIds = s.rematchReadyIds.filter((id) => id !== actor.id);
      s.updatedAt = this.nowFn();
      return { ok: true, broadcastState: true, persist: true };
    }

    if (!s.rematchReadyIds.includes(actor.id)) {
      s.rematchReadyIds.push(actor.id);
    }

    const p1 = this.getSidePlayer(s, 'p1');
    const p2 = this.getSidePlayer(s, 'p2');
    const bothReady =
      Boolean(p1 && p2) &&
      s.rematchReadyIds.includes(p1!.id) &&
      s.rematchReadyIds.includes(p2!.id);

    if (bothReady) {
      s.gameNumber += 1;
      this.beginMatchCountdown(s, this.nowFn());
    } else {
      s.updatedAt = this.nowFn();
    }

    return { ok: true, broadcastState: true, persist: true };
  }

  public handleChatByToken(
    actorToken: string,
    payload: { text?: unknown },
  ): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }
    const actor = this.findParticipantByToken(actorToken);
    if (!actor) {
      return { ok: false, error: { code: 'unauthorized', message: 'Join the room first.' } };
    }

    const text = sanitizeChatText(payload.text);
    if (!text) return { ok: true };

    const now = this.nowFn();
    const recent = (this.chatRate.get(actor.id) ?? []).filter(
      (t) => now - t < CHAT_RATE_WINDOW_MS,
    );
    if (recent.length >= CHAT_RATE_MAX_COUNT) {
      return { ok: false, error: { code: 'rate_limited', message: 'Sending messages too quickly.' } };
    }
    recent.push(now);
    this.chatRate.set(actor.id, recent);

    const chatMessage: SlingPuckOnlineChatMessage = {
      id: this.makeId('c'),
      senderId: actor.id,
      senderName: actor.name,
      senderSide: actor.role === 'player' ? actor.side : null,
      fromSpectator: actor.role === 'spectator',
      text,
      sentAt: now,
    };
    s.chat.push(chatMessage);
    if (s.chat.length > SLINGPUCK_CHAT_MAX_HISTORY) {
      s.chat.splice(0, s.chat.length - SLINGPUCK_CHAT_MAX_HISTORY);
    }
    s.updatedAt = now;

    return { ok: true, chatMessage, persist: true };
  }

  public markDisconnectedByToken(token: string): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') return { ok: true };
    const p = s.participants.find((item) => item.token === token);
    if (!p || !p.connected) return { ok: true };

    p.connected = false;
    p.disconnectedAt = this.nowFn();
    // Drop any live drag held by the disconnecting player so no puck stays frozen
    if (p.side) {
      const drag = this.liveDrags.get(p.side);
      if (drag && drag.token === token) {
        this.draggedIds.delete(drag.puckId);
        this.liveDrags.delete(p.side);
      }
    }
    s.updatedAt = this.nowFn();
    return { ok: true, broadcastState: true, persist: true };
  }

  private promoteNextHost(s: PersistedSlingPuckRoomState): SlingPuckOnlineRoomNotice | null {
    if (s.participants.some((p) => p.id === s.hostId)) return null;
    const candidates = [...s.participants].sort((a, b) => {
      if (a.connected !== b.connected) return a.connected ? -1 : 1;
      if (a.role !== b.role) return a.role === 'player' ? -1 : 1;
      return a.joinOrder - b.joinOrder;
    });
    const nextHost = candidates[0];
    if (!nextHost) return null;
    s.hostId = nextHost.id;
    this.syncHostFlags(s);
    return this.makeNotice(`${nextHost.name} is now the host`, 'host');
  }

  public handleLeaveByToken(token: string): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') return { ok: true };
    const idx = s.participants.findIndex((p) => p.token === token);
    if (idx === -1) return { ok: true };

    const [leaving] = s.participants.splice(idx, 1);
    const notices: SlingPuckOnlineRoomNotice[] = [
      this.makeNotice(`${leaving.name} left the room`, 'leave'),
    ];
    this.chatRate.delete(leaving.id);
    s.rematchReadyIds = s.rematchReadyIds.filter((id) => id !== leaving.id);

    if (leaving.side) {
      const drag = this.liveDrags.get(leaving.side);
      if (drag && drag.token === token) {
        this.draggedIds.delete(drag.puckId);
        this.liveDrags.delete(leaving.side);
      }
    }

    if (s.participants.length === 0) {
      this.clearLiveDrags();
      s.status = 'closed';
      return {
        ok: true,
        closeRoom: true,
        closeReason: 'Room closed.',
        deleteStorage: true,
      };
    }

    const hostNotice = this.promoteNextHost(s);
    if (hostNotice) notices.push(hostNotice);

    if (
      leaving.role === 'player' &&
      leaving.side &&
      (s.status === 'countdown' || s.status === 'playing')
    ) {
      const now = this.nowFn();
      const winnerSide: SlingPuckSide = leaving.side === 'p1' ? 'p2' : 'p1';
      const winnerPlayer = this.getSidePlayer(s, winnerSide);
      this.clearLiveDrags();
      s.status = 'finished';
      s.finishedAt = now;
      s.gameOver = {
        winnerSide,
        loserSide: leaving.side,
        reason: 'disconnect',
        headline: `${winnerPlayer?.name ?? 'Opponent'} Wins!`,
        detail: `${leaving.name} left the match.`,
        durationMs: Math.max(0, now - (s.startedAt ?? now)),
        p1Slings: s.p1Slings,
        p2Slings: s.p2Slings,
      };
    }

    s.updatedAt = this.nowFn();
    return {
      ok: true,
      broadcastState: true,
      persist: true,
      notices,
    };
  }

  public checkDeadlines(now = this.nowFn()): SlingPuckEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: true, deleteStorage: true };
    }

    let changed = false;
    const notices: SlingPuckOnlineRoomNotice[] = [];

    // Expire disconnected spectators/players past grace window
    const remaining: SlingPuckParticipantInternal[] = [];
    for (const p of s.participants) {
      if (!p.connected && p.disconnectedAt !== null && now - p.disconnectedAt >= SLINGPUCK_DISCONNECT_GRACE_MS) {
        changed = true;
        this.chatRate.delete(p.id);
        s.rematchReadyIds = s.rematchReadyIds.filter((id) => id !== p.id);
        if (
          p.role === 'player' &&
          p.side &&
          (s.status === 'countdown' || s.status === 'playing')
        ) {
          const winnerSide: SlingPuckSide = p.side === 'p1' ? 'p2' : 'p1';
          const winnerPlayer = this.getSidePlayer(s, winnerSide);
          this.clearLiveDrags();
          s.status = 'finished';
          s.finishedAt = now;
          s.gameOver = {
            winnerSide,
            loserSide: p.side,
            reason: 'disconnect',
            headline: `${winnerPlayer?.name ?? 'Opponent'} Wins!`,
            detail: `${p.name} disconnected.`,
            durationMs: Math.max(0, now - (s.startedAt ?? now)),
            p1Slings: s.p1Slings,
            p2Slings: s.p2Slings,
          };
        }
        continue;
      }
      remaining.push(p);
    }
    s.participants = remaining;

    if (s.participants.length === 0) {
      this.clearLiveDrags();
      s.status = 'closed';
      return {
        ok: true,
        closeRoom: true,
        closeReason: 'Room expired.',
        deleteStorage: true,
      };
    }

    if (changed) {
      const hostNotice = this.promoteNextHost(s);
      if (hostNotice) notices.push(hostNotice);
    }

    // Idle abandon timeout for waiting/finished rooms
    const allOffline = s.participants.every((p) => !p.connected);
    if (
      (s.status === 'waiting' && allOffline && now - s.updatedAt >= SLINGPUCK_WAITING_ABANDON_MS) ||
      (s.status === 'finished' && now - (s.finishedAt ?? s.updatedAt) >= SLINGPUCK_FINISHED_ABANDON_MS)
    ) {
      this.clearLiveDrags();
      s.status = 'closed';
      return {
        ok: true,
        closeRoom: true,
        closeReason: 'Room expired due to inactivity.',
        deleteStorage: true,
      };
    }

    if (changed) {
      s.updatedAt = now;
      return { ok: true, broadcastState: true, persist: true, notices };
    }
    return { ok: true };
  }

  /**
   * Computes next Durable Object alarm timestamp strictly for disconnect grace / idle cleanup.
   * NEVER schedules alarms for the 60 Hz physics loop!
   */
  public getNextAlarmTime(now = this.nowFn()): number | null {
    const s = this.state;
    if (!s || s.status === 'closed') return null;

    let earliest: number | null = null;
    const consider = (ts: number | null) => {
      if (ts === null || !Number.isFinite(ts)) return;
      const clamped = Math.max(now + SLINGPUCK_MIN_ALARM_DELAY_MS, ts);
      if (earliest === null || clamped < earliest) {
        earliest = clamped;
      }
    };

    for (const p of s.participants) {
      if (!p.connected && p.disconnectedAt !== null) {
        consider(p.disconnectedAt + SLINGPUCK_DISCONNECT_GRACE_MS);
      }
    }

    if (s.status === 'waiting') {
      consider(s.updatedAt + SLINGPUCK_WAITING_ABANDON_MS);
    } else if (s.status === 'finished') {
      consider((s.finishedAt ?? s.updatedAt) + SLINGPUCK_FINISHED_ABANDON_MS);
    }

    return earliest;
  }
}
