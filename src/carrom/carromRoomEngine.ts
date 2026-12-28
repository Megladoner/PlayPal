import {
  canPlaceStriker,
  createStrikerPiece,
  findNearestValidStrikerX,
  getBaselineY,
  launchStriker,
  stepCarromPhysics,
} from './carromPhysics';
import {
  applyTowerFoulChoice,
  applyTowerTossChoice,
  callTowerCoinToss,
  createNewCarromGame,
  getOppositeSide,
  resolveShotOutcome,
} from './carromRules';
import {
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  FIXED_DT,
  MIN_SHOT_POWER,
  PHYSICS_SUBSTEPS,
  type CarromGameState,
  type CarromMatchMode,
  type CarromPiece,
  type CoinFace,
  type PieceKind,
  type PlayerSide,
  type TowerFoulChoice,
  type TowerTossSupplyChoice,
} from './carromTypes';
import {
  CARROM_AVATAR_URL_MAX_LENGTH,
  CARROM_AVATAR_URL_PREFIX,
  CARROM_CHAT_MAX_HISTORY,
  CARROM_CHAT_MAX_LENGTH,
  CARROM_DISCONNECT_GRACE_MS,
  CARROM_MAX_SPECTATORS,
  type CarromOnlineChatMessage,
  type CarromOnlineGameOver,
  type CarromOnlineRole,
  type CarromOnlineRoomNotice,
  type CarromOnlineRoomSnapshot,
  type CarromOnlineRoomStatus,
  type CarromOnlineSeatInfo,
  type CarromOnlineShotEvent,
  type CarromOnlineSpectatorInfo,
  type CarromOnlineStrikerPreview,
} from './onlineProtocol';

export const WAITING_ABANDON_MS = 30 * 60_000;
export const FINISHED_ABANDON_MS = 30 * 60_000;
const CHAT_RATE_WINDOW_MS = 3_000;
const CHAT_RATE_MAX_COUNT = 5;
const MAX_SERVER_SHOT_FRAMES = 420;

export interface CarromSeatInternal {
  token: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface CarromSpectatorInternal {
  id: string;
  token: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface PersistedCarromRoomState {
  roomCode: string;
  status: CarromOnlineRoomStatus;
  matchMode: CarromMatchMode;
  hostSide: PlayerSide;
  seats: Partial<Record<PlayerSide, CarromSeatInternal>>;
  spectators: CarromSpectatorInternal[];
  gameState: CarromGameState;
  lastShot: CarromOnlineShotEvent | null;
  shotSeq: number;
  gameOver: CarromOnlineGameOver | null;
  rematchAccepted: PlayerSide[];
  chat: CarromOnlineChatMessage[];
  gameNumber: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  updatedAt: number;
}

export interface CarromEngineActionResult {
  ok: boolean;
  error?: { code: string; message: string };
  broadcastState?: boolean;
  closeRoom?: boolean;
  closeReason?: string;
  shotEvent?: CarromOnlineShotEvent;
  strikerPreview?: CarromOnlineStrikerPreview;
  chatMessage?: CarromOnlineChatMessage;
  notices?: CarromOnlineRoomNotice[];
  role?: CarromOnlineRole;
  seatSide?: PlayerSide;
  spectatorId?: string;
  deleteStorage?: boolean;
}

export type CarromParticipantLookup =
  | { role: PlayerSide; side: PlayerSide; seat: CarromSeatInternal }
  | { role: 'spectator'; spectatorId: string; spectator: CarromSpectatorInternal };

function sanitizePlayerName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
  return cleaned || fallback;
}

export function sanitizeCarromToken(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.length < 16 || trimmed.length > 128) return '';
  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) return '';
  return trimmed;
}

function sanitizeMatchMode(raw: unknown): CarromMatchMode {
  return raw === 'tower' ? 'tower' : 'classic';
}

function sanitizeAvatarId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,24}$/.test(cleaned)) return undefined;
  return cleaned;
}

export function sanitizeCarromAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  if (!raw.startsWith(CARROM_AVATAR_URL_PREFIX)) return undefined;
  if (raw.length > CARROM_AVATAR_URL_MAX_LENGTH) return undefined;
  return raw;
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, CARROM_CHAT_MAX_LENGTH);
}

function clonePiece(p: CarromPiece): CarromPiece {
  return {
    id: p.id,
    kind: p.kind,
    x: p.x,
    y: p.y,
    vx: p.vx,
    vy: p.vy,
    radius: p.radius,
    mass: p.mass,
    ...(p.stackIndex !== undefined ? { stackIndex: p.stackIndex } : {}),
    ...(p.z !== undefined ? { z: p.z } : {}),
    ...(p.vz !== undefined ? { vz: p.vz } : {}),
    ...(p.tilt !== undefined ? { tilt: p.tilt } : {}),
    ...(p.vtilt !== undefined ? { vtilt: p.vtilt } : {}),
  };
}

function cloneGameState(gs: CarromGameState): CarromGameState {
  return {
    ...gs,
    config: { ...gs.config },
    pieces: gs.pieces.map(clonePiece),
    pottedThisShot: [...gs.pottedThisShot],
    pottedCounts: { ...gs.pottedCounts },
    ...(gs.playerPotted
      ? {
          playerPotted: {
            white: { ...gs.playerPotted.white },
            black: { ...gs.playerPotted.black },
          },
        }
      : {}),
    ...(gs.pendingPenalty !== undefined
      ? {
          pendingPenalty: gs.pendingPenalty ? { ...gs.pendingPenalty } : null,
        }
      : {}),
    ...(gs.pendingToss !== undefined
      ? {
          pendingToss: gs.pendingToss
            ? {
                ...gs.pendingToss,
                missing: [...gs.pendingToss.missing],
                calls: { ...gs.pendingToss.calls },
              }
            : null,
        }
      : {}),
    ...(gs.extraTurns ? { extraTurns: { ...gs.extraTurns } } : {}),
    ...(gs.queenCoverProgress !== undefined
      ? {
          queenCoverProgress: gs.queenCoverProgress ? { ...gs.queenCoverProgress } : null,
        }
      : {}),
    result: gs.result
      ? {
          ...gs.result,
          scores: { ...gs.result.scores },
        }
      : null,
  };
}

/**
 * Pure authoritative Carrom room engine.
 * Shared by Cloudflare Durable Object (`cloudflare/carrom-worker.ts`),
 * unit tests (`tests/carrom-worker.test.ts`), and same-browser fallback.
 */
export class CarromRoomEngine {
  public state: PersistedCarromRoomState | null = null;
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;
  private chatTimestamps = new Map<string, number[]>();

  constructor(options?: {
    now?: () => number;
    random?: () => number;
    initialState?: PersistedCarromRoomState | null;
  }) {
    this.nowFn = options?.now ?? (() => Date.now());
    this.randomFn = options?.random ?? (() => Math.random());
    if (options?.initialState) {
      this.state = {
        ...options.initialState,
        spectators: Array.isArray(options.initialState.spectators)
          ? options.initialState.spectators
          : [],
      };
    } else {
      this.state = null;
    }
  }

  private makeNotice(
    text: string,
    kind: CarromOnlineRoomNotice['kind'],
    now: number,
  ): CarromOnlineRoomNotice {
    return {
      id: `n-${now.toString(36)}-${Math.floor(this.randomFn() * 1e6).toString(36)}`,
      text,
      kind,
      sentAt: now,
    };
  }

  private makeSpectatorId(now: number): string {
    return `sp-${now.toString(36)}-${Math.floor(this.randomFn() * 1e6).toString(36)}`;
  }

  private getSpectators(): CarromSpectatorInternal[] {
    if (!this.state) return [];
    if (!Array.isArray(this.state.spectators)) {
      this.state.spectators = [];
    }
    return this.state.spectators;
  }

  private syncConfigNames(): void {
    if (!this.state) return;
    this.state.gameState.config = {
      mode: this.state.matchMode,
      gameMode: 'local',
      aiSide: null,
      whiteName: this.state.seats.white?.name ?? 'Player 1',
      blackName: this.state.seats.black?.name ?? 'Player 2',
    };
  }

  private applyAvatarUpdate(
    target: { avatarId?: string; avatarUrl?: string },
    avatarIdRaw: unknown,
    avatarUrlRaw: unknown,
  ): void {
    const updatedAvatar = sanitizeAvatarId(avatarIdRaw);
    if (updatedAvatar) {
      target.avatarId = updatedAvatar;
    }
    const updatedAvatarUrl = sanitizeCarromAvatarUrl(avatarUrlRaw);
    if (updatedAvatarUrl) {
      target.avatarUrl = updatedAvatarUrl;
    } else if (avatarUrlRaw === null || avatarUrlRaw === '') {
      delete target.avatarUrl;
    }
  }

  public getRoomProbe(): {
    exists: boolean;
    status?: CarromOnlineRoomStatus;
    players?: number;
    spectators?: number;
    maxSpectators?: number;
    matchMode?: CarromMatchMode;
    canJoin?: boolean;
    full?: boolean;
  } {
    if (!this.state || this.state.status === 'closed') {
      return { exists: false };
    }
    const players = (this.state.seats.white ? 1 : 0) + (this.state.seats.black ? 1 : 0);
    const spectators = this.getSpectators().length;
    const hasOpenPlayerSeat = this.state.status === 'waiting' && players < 2;
    const hasOpenSpectatorSlot = spectators < CARROM_MAX_SPECTATORS;
    const canJoin = hasOpenPlayerSeat || hasOpenSpectatorSlot;
    return {
      exists: true,
      status: this.state.status,
      players,
      spectators,
      maxSpectators: CARROM_MAX_SPECTATORS,
      matchMode: this.state.matchMode,
      canJoin,
      full: !canJoin,
    };
  }

  public findParticipantByToken(token: string): CarromParticipantLookup | null {
    if (!this.state || !token) return null;
    if (this.state.seats.white?.token === token) {
      return { role: 'white', side: 'white', seat: this.state.seats.white };
    }
    if (this.state.seats.black?.token === token) {
      return { role: 'black', side: 'black', seat: this.state.seats.black };
    }
    const spectator = this.getSpectators().find((sp) => sp.token === token);
    if (spectator) {
      return { role: 'spectator', spectatorId: spectator.id, spectator };
    }
    return null;
  }

  public getPublicSnapshotForToken(token: string): CarromOnlineRoomSnapshot | null {
    const participant = this.findParticipantByToken(token);
    if (!participant) return null;
    if (participant.role === 'spectator') {
      return this.getPublicSnapshot('spectator', participant.spectatorId);
    }
    return this.getPublicSnapshot(participant.role, null);
  }

  public getPublicSnapshot(
    forRole: CarromOnlineRole,
    forSpectatorId: string | null = null,
  ): CarromOnlineRoomSnapshot | null {
    if (!this.state) return null;
    const s = this.state;

    const toPublicSeat = (side: PlayerSide): CarromOnlineSeatInfo | null => {
      const seat = s.seats[side];
      if (!seat) return null;
      return {
        side,
        name: seat.name,
        ...(seat.avatarId ? { avatarId: seat.avatarId } : {}),
        ...(seat.avatarUrl ? { avatarUrl: seat.avatarUrl } : {}),
        isHost: s.hostSide === side,
        connected: seat.connected,
        disconnectedAt: seat.disconnectedAt,
      };
    };

    const publicSpectators: CarromOnlineSpectatorInfo[] = this.getSpectators().map((sp) => ({
      id: sp.id,
      name: sp.name,
      ...(sp.avatarId ? { avatarId: sp.avatarId } : {}),
      ...(sp.avatarUrl ? { avatarUrl: sp.avatarUrl } : {}),
      joinedAt: sp.joinedAt,
      connected: sp.connected,
      disconnectedAt: sp.disconnectedAt,
    }));

    return {
      roomCode: s.roomCode,
      status: s.status,
      matchMode: s.matchMode,
      hostSide: s.hostSide,
      seats: {
        white: toPublicSeat('white'),
        black: toPublicSeat('black'),
      },
      spectators: publicSpectators,
      yourRole: forRole,
      yourSide: forRole === 'spectator' ? null : forRole,
      yourSpectatorId: forRole === 'spectator' ? forSpectatorId : null,
      gameState: cloneGameState(s.gameState),
      lastShot: s.lastShot
        ? {
            ...s.lastShot,
            prePieces: s.lastShot.prePieces.map(clonePiece),
          }
        : null,
      gameOver: s.gameOver ? { ...s.gameOver } : null,
      rematchAccepted: [...s.rematchAccepted],
      chat: [...s.chat],
      gameNumber: s.gameNumber,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
      serverNow: this.nowFn(),
    };
  }

  private promoteNextHost(now: number, notices: CarromOnlineRoomNotice[]): boolean {
    if (!this.state) return false;
    const s = this.state;

    // 1. If an opponent remains in a player seat, they become host
    const remainingSide: PlayerSide | null = s.seats.white
      ? 'white'
      : s.seats.black
        ? 'black'
        : null;
    if (remainingSide) {
      s.hostSide = remainingSide;
      const nextHost = s.seats[remainingSide]!;
      notices.push(this.makeNotice(`${nextHost.name} is now host`, 'host', now));
      return true;
    }

    // 2. Otherwise promote the longest-waiting spectator into the host seat
    const spectators = this.getSpectators();
    if (spectators.length > 0) {
      let oldestIdx = 0;
      for (let i = 1; i < spectators.length; i += 1) {
        if (spectators[i].joinedAt < spectators[oldestIdx].joinedAt) {
          oldestIdx = i;
        }
      }
      const [promoted] = spectators.splice(oldestIdx, 1);
      s.seats.white = {
        token: promoted.token,
        name: promoted.name,
        ...(promoted.avatarId ? { avatarId: promoted.avatarId } : {}),
        ...(promoted.avatarUrl ? { avatarUrl: promoted.avatarUrl } : {}),
        connected: promoted.connected,
        disconnectedAt: promoted.disconnectedAt,
      };
      s.hostSide = 'white';
      this.syncConfigNames();
      notices.push(this.makeNotice(`${promoted.name} is now host`, 'host', now));
      return true;
    }

    return false;
  }

  public createRoom(
    roomCode: string,
    payload: {
      name?: unknown;
      avatarId?: unknown;
      avatarUrl?: unknown;
      matchMode?: unknown;
      token?: unknown;
    },
  ): CarromEngineActionResult {
    const token = sanitizeCarromToken(payload.token);
    if (!token) {
      return { ok: false, error: { code: 'invalid_token', message: 'Invalid player token.' } };
    }

    if (this.state && this.state.status !== 'closed') {
      const existing = this.findParticipantByToken(token);
      if (existing) {
        if (existing.role === 'spectator') {
          existing.spectator.connected = true;
          existing.spectator.disconnectedAt = null;
          this.applyAvatarUpdate(existing.spectator, payload.avatarId, payload.avatarUrl);
          this.state.updatedAt = this.nowFn();
          return {
            ok: true,
            role: 'spectator',
            spectatorId: existing.spectatorId,
            broadcastState: true,
          };
        }
        existing.seat.connected = true;
        existing.seat.disconnectedAt = null;
        this.applyAvatarUpdate(existing.seat, payload.avatarId, payload.avatarUrl);
        this.state.updatedAt = this.nowFn();
        return {
          ok: true,
          role: existing.side,
          seatSide: existing.side,
          broadcastState: true,
        };
      }
      return { ok: false, error: { code: 'room_full', message: 'Room is full.' } };
    }

    const now = this.nowFn();
    const matchMode = sanitizeMatchMode(payload.matchMode);
    const hostName = sanitizePlayerName(payload.name, 'Player 1');
    const avatarId = sanitizeAvatarId(payload.avatarId);
    const avatarUrl = sanitizeCarromAvatarUrl(payload.avatarUrl);

    const gameState = createNewCarromGame({
      mode: matchMode,
      gameMode: 'local',
      aiSide: null,
      whiteName: hostName,
      blackName: 'Waiting...',
    });

    this.state = {
      roomCode,
      status: 'waiting',
      matchMode,
      hostSide: 'white',
      seats: {
        white: {
          token,
          name: hostName,
          ...(avatarId ? { avatarId } : {}),
          ...(avatarUrl ? { avatarUrl } : {}),
          connected: true,
          disconnectedAt: null,
        },
      },
      spectators: [],
      gameState,
      lastShot: null,
      shotSeq: 0,
      gameOver: null,
      rematchAccepted: [],
      chat: [],
      gameNumber: 1,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      updatedAt: now,
    };

    return { ok: true, role: 'white', seatSide: 'white', broadcastState: true };
  }

  public joinRoom(payload: {
    name?: unknown;
    avatarId?: unknown;
    avatarUrl?: unknown;
    token?: unknown;
  }): CarromEngineActionResult {
    const token = sanitizeCarromToken(payload.token);
    if (!token) {
      return { ok: false, error: { code: 'invalid_token', message: 'Invalid player token.' } };
    }
    if (!this.state || this.state.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }

    const now = this.nowFn();
    const deadlineRes = this.checkDeadlines(now);
    if (deadlineRes.closeRoom || deadlineRes.deleteStorage || !this.state) {
      return { ok: false, error: { code: 'room_not_found', message: 'Room has been closed.' } };
    }

    // Reclaim existing seat or spectator slot on reconnect / refresh
    const existing = this.findParticipantByToken(token);
    if (existing) {
      if (existing.role === 'spectator') {
        existing.spectator.connected = true;
        existing.spectator.disconnectedAt = null;
        this.applyAvatarUpdate(existing.spectator, payload.avatarId, payload.avatarUrl);
        this.state.updatedAt = now;
        return {
          ok: true,
          role: 'spectator',
          spectatorId: existing.spectatorId,
          broadcastState: true,
        };
      }
      existing.seat.connected = true;
      existing.seat.disconnectedAt = null;
      this.applyAvatarUpdate(existing.seat, payload.avatarId, payload.avatarUrl);
      this.state.updatedAt = now;
      return {
        ok: true,
        role: existing.side,
        seatSide: existing.side,
        broadcastState: true,
      };
    }

    const avatarId = sanitizeAvatarId(payload.avatarId);
    const avatarUrl = sanitizeCarromAvatarUrl(payload.avatarUrl);

    // Waiting lobby with open player seat -> fill opponent seat
    if (this.state.status === 'waiting' && (!this.state.seats.white || !this.state.seats.black)) {
      const assignedSide: PlayerSide = this.state.seats.white ? 'black' : 'white';
      const playerName = sanitizePlayerName(payload.name, 'Player 2');
      this.state.seats[assignedSide] = {
        token,
        name: playerName,
        ...(avatarId ? { avatarId } : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
        connected: true,
        disconnectedAt: null,
      };
      this.syncConfigNames();
      this.state.updatedAt = now;
      return {
        ok: true,
        role: assignedSide,
        seatSide: assignedSide,
        broadcastState: true,
        notices: [this.makeNotice(`${playerName} joined`, 'join', now)],
      };
    }

    // Otherwise join as spectator (max 3)
    const spectators = this.getSpectators();
    if (spectators.length >= CARROM_MAX_SPECTATORS) {
      return { ok: false, error: { code: 'room_full', message: 'Room is full.' } };
    }

    const spectatorName = sanitizePlayerName(payload.name, 'Spectator');
    const spectatorId = this.makeSpectatorId(now);
    spectators.push({
      id: spectatorId,
      token,
      name: spectatorName,
      ...(avatarId ? { avatarId } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
      joinedAt: now,
      connected: true,
      disconnectedAt: null,
    });
    this.state.updatedAt = now;

    return {
      ok: true,
      role: 'spectator',
      spectatorId,
      broadcastState: true,
      notices: [this.makeNotice(`${spectatorName} joined to watch`, 'join', now)],
    };
  }

  public handleSetMode(actorRole: CarromOnlineRole, payload: { matchMode?: unknown }): CarromEngineActionResult {
    if (!this.state || this.state.status !== 'waiting') {
      return {
        ok: false,
        error: { code: 'not_waiting', message: 'Match mode can only be changed in the lobby.' },
      };
    }
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot change room settings.' },
      };
    }
    if (actorRole !== this.state.hostSide) {
      return {
        ok: false,
        error: { code: 'not_host', message: 'Only the host can change match mode.' },
      };
    }

    this.state.matchMode = sanitizeMatchMode(payload.matchMode);
    this.syncConfigNames();
    this.state.updatedAt = this.nowFn();
    return { ok: true, broadcastState: true };
  }

  public handleSwapSpectator(
    actorRole: CarromOnlineRole,
    payload: { spectatorId?: unknown },
  ): CarromEngineActionResult {
    if (!this.state || this.state.status !== 'waiting') {
      return {
        ok: false,
        error: { code: 'not_waiting', message: 'Players can only be swapped before the match starts.' },
      };
    }
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot swap seats.' },
      };
    }
    if (actorRole !== this.state.hostSide) {
      return {
        ok: false,
        error: { code: 'not_host', message: 'Only the host can swap players.' },
      };
    }

    const spectatorId = typeof payload.spectatorId === 'string' ? payload.spectatorId.trim() : '';
    const spectators = this.getSpectators();
    const idx = spectators.findIndex((sp) => sp.id === spectatorId);
    if (idx === -1) {
      return { ok: false, error: { code: 'spectator_not_found', message: 'Spectator not found.' } };
    }

    const now = this.nowFn();
    const [promoted] = spectators.splice(idx, 1);
    const oppSide = getOppositeSide(this.state.hostSide);
    const previousOpponent = this.state.seats[oppSide];

    this.state.seats[oppSide] = {
      token: promoted.token,
      name: promoted.name,
      ...(promoted.avatarId ? { avatarId: promoted.avatarId } : {}),
      ...(promoted.avatarUrl ? { avatarUrl: promoted.avatarUrl } : {}),
      connected: promoted.connected,
      disconnectedAt: promoted.disconnectedAt,
    };

    let noticeText = `${promoted.name} took the opponent seat`;
    if (previousOpponent) {
      spectators.push({
        id: this.makeSpectatorId(now),
        token: previousOpponent.token,
        name: previousOpponent.name,
        ...(previousOpponent.avatarId ? { avatarId: previousOpponent.avatarId } : {}),
        ...(previousOpponent.avatarUrl ? { avatarUrl: previousOpponent.avatarUrl } : {}),
        joinedAt: now,
        connected: previousOpponent.connected,
        disconnectedAt: previousOpponent.disconnectedAt,
      });
      noticeText = `${promoted.name} swapped in for ${previousOpponent.name}`;
    }

    this.syncConfigNames();
    this.state.updatedAt = now;
    return {
      ok: true,
      broadcastState: true,
      notices: [this.makeNotice(noticeText, 'swap', now)],
    };
  }

  public handleStartGame(actorRole: CarromOnlineRole): CarromEngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot start the match.' },
      };
    }
    if (!this.state || this.state.status !== 'waiting') {
      return { ok: false, error: { code: 'not_waiting', message: 'Match has already started.' } };
    }
    if (actorRole !== this.state.hostSide) {
      return { ok: false, error: { code: 'not_host', message: 'Only the host can start the match.' } };
    }
    if (!this.state.seats.white || !this.state.seats.black) {
      return {
        ok: false,
        error: { code: 'need_opponent', message: 'Wait for an opponent to join before starting.' },
      };
    }

    const now = this.nowFn();
    this.state.status = 'playing';
    this.state.gameState = createNewCarromGame({
      mode: this.state.matchMode,
      gameMode: 'local',
      aiSide: null,
      whiteName: this.state.seats.white.name,
      blackName: this.state.seats.black.name,
    });
    this.state.lastShot = null;
    this.state.gameOver = null;
    this.state.rematchAccepted = [];
    this.state.startedAt = now;
    this.state.finishedAt = null;
    this.state.updatedAt = now;

    return { ok: true, broadcastState: true };
  }

  public handleStrikerPreview(
    actorRole: CarromOnlineRole,
    payload: { strikerX?: unknown; aiming?: unknown; angleRad?: unknown; power?: unknown },
  ): CarromEngineActionResult {
    if (actorRole === 'spectator') {
      return { ok: false, error: { code: 'spectator_not_allowed', message: 'Spectators cannot move the striker.' } };
    }
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Match is not active.' } };
    }
    const g = this.state.gameState;
    if (g.turnPhase !== 'aiming') {
      return { ok: false, error: { code: 'not_ready', message: 'Wait for pieces to stop.' } };
    }
    if (g.currentTurn !== actorRole) {
      return { ok: false, error: { code: 'wrong_turn', message: "It's not your turn." } };
    }

    const rawStrikerX = Number(payload.strikerX);
    if (!Number.isFinite(rawStrikerX)) {
      return { ok: false, error: { code: 'invalid_preview', message: 'Invalid striker position.' } };
    }

    const baselineY = getBaselineY(actorRole);
    const nonStriker = g.pieces.filter((p) => p.kind !== 'striker');
    const validX = findNearestValidStrikerX(nonStriker, rawStrikerX, baselineY);

    // Keep in-memory striker position in sync without bumping shotSeq or forcing durable storage writes
    g.strikerX = validX;
    const existingStriker = g.pieces.find((p) => p.kind === 'striker');
    if (existingStriker) {
      existingStriker.x = validX;
      existingStriker.y = baselineY;
      existingStriker.vx = 0;
      existingStriker.vy = 0;
    } else {
      g.pieces.push(createStrikerPiece(validX, actorRole));
    }

    const rawAngle = payload.angleRad !== null && payload.angleRad !== undefined ? Number(payload.angleRad) : NaN;
    const rawPower = payload.power !== null && payload.power !== undefined ? Number(payload.power) : NaN;
    const aiming = Boolean(payload.aiming) && Number.isFinite(rawAngle) && Number.isFinite(rawPower);

    const strikerPreview: CarromOnlineStrikerPreview = {
      side: actorRole,
      strikerX: validX,
      aiming,
      angleRad: aiming ? rawAngle : null,
      power: aiming ? Math.max(0, Math.min(1, rawPower)) : null,
    };

    return { ok: true, strikerPreview };
  }

  public handleShoot(
    actorRole: CarromOnlineRole,
    payload: { strikerX?: unknown; angleRad?: unknown; power?: unknown },
  ): CarromEngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot shoot.' },
      };
    }
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Match is not active.' } };
    }
    const g = this.state.gameState;
    if (g.turnPhase !== 'aiming') {
      return { ok: false, error: { code: 'not_ready', message: 'Wait for pieces to stop.' } };
    }
    if (g.currentTurn !== actorRole) {
      return { ok: false, error: { code: 'wrong_turn', message: "It's not your turn." } };
    }

    const rawStrikerX = Number(payload.strikerX);
    const rawAngle = Number(payload.angleRad);
    const rawPower = Number(payload.power);
    if (!Number.isFinite(rawStrikerX) || !Number.isFinite(rawAngle) || !Number.isFinite(rawPower)) {
      return { ok: false, error: { code: 'invalid_shot', message: 'Invalid shot parameters.' } };
    }

    const clampedStrikerX = Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, rawStrikerX));
    const clampedPower = Math.max(MIN_SHOT_POWER, Math.min(1, rawPower));
    const baselineY = getBaselineY(actorRole);

    const nonStriker = g.pieces.filter((p) => p.kind !== 'striker');
    if (!canPlaceStriker(nonStriker, clampedStrikerX, baselineY)) {
      return {
        ok: false,
        error: { code: 'obstructed_striker', message: 'Striker overlaps another coin.' },
      };
    }

    // Snapshot pre-shot pieces so every client animates the exact same physics trajectory
    const prePieces = nonStriker.map(clonePiece);
    const striker = createStrikerPiece(clampedStrikerX, actorRole);
    const launched = launchStriker(
      striker,
      Math.cos(rawAngle),
      Math.sin(rawAngle),
      clampedPower,
    );
    if (!launched) {
      return { ok: false, error: { code: 'invalid_shot', message: 'Shot power too low.' } };
    }

    const simPieces: CarromPiece[] = [...nonStriker.map(clonePiece), striker];
    g.pieces = simPieces;
    g.strikerX = clampedStrikerX;
    g.shotCount += 1;
    g.pottedThisShot = [];

    const potted: PieceKind[] = [];
    for (let frame = 0; frame < MAX_SERVER_SHOT_FRAMES; frame += 1) {
      const step = stepCarromPhysics(g.pieces, FIXED_DT, PHYSICS_SUBSTEPS);
      for (const ev of step.events) {
        if (ev.type === 'pocket') {
          potted.push(ev.kind);
        }
      }
      if (step.settled) break;
    }

    resolveShotOutcome(g, potted);

    const now = this.nowFn();
    this.state.shotSeq += 1;
    const shotEvent: CarromOnlineShotEvent = {
      seq: this.state.shotSeq,
      shooterSide: actorRole,
      strikerX: clampedStrikerX,
      angleRad: rawAngle,
      power: clampedPower,
      prePieces,
      shotAt: now,
    };
    this.state.lastShot = shotEvent;
    this.state.updatedAt = now;

    if (g.result) {
      this.state.status = 'finished';
      this.state.finishedAt = now;
      this.state.gameOver = {
        winner: g.result.winner,
        reason: 'points',
        subtitle: g.result.reason,
      };
      this.state.rematchAccepted = [];
    }

    return { ok: true, broadcastState: true, shotEvent };
  }

  public handleTowerFoulChoice(
    actorRole: CarromOnlineRole,
    payload: { choice?: unknown },
  ): CarromEngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot resolve penalties.' },
      };
    }
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Match is not active.' } };
    }
    const rawChoice = payload.choice;
    if (rawChoice !== 'white' && rawChoice !== 'two-black') {
      return { ok: false, error: { code: 'invalid_choice', message: 'Choose 1 White or 2 Black coins.' } };
    }
    const g = this.state.gameState;
    const outcome = applyTowerFoulChoice(g, actorRole, rawChoice as TowerFoulChoice);
    if (!outcome.ok) {
      return { ok: false, error: { code: 'penalty_error', message: outcome.error ?? 'Invalid penalty choice.' } };
    }
    const now = this.nowFn();
    this.state.updatedAt = now;
    if (g.result) {
      this.state.status = 'finished';
      this.state.finishedAt = now;
      this.state.gameOver = {
        winner: g.result.winner,
        reason: 'points',
        subtitle: g.result.reason,
      };
      this.state.rematchAccepted = [];
    }
    return { ok: true, broadcastState: true };
  }

  public handleTowerTossCall(
    actorRole: CarromOnlineRole,
    payload: { face?: unknown },
  ): CarromEngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot call the coin toss.' },
      };
    }
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Match is not active.' } };
    }
    const rawFace = payload.face;
    if (rawFace !== 'heads' && rawFace !== 'tails') {
      return { ok: false, error: { code: 'invalid_face', message: 'Choose Heads or Tails.' } };
    }
    const g = this.state.gameState;
    const flipResult: CoinFace = this.randomFn() < 0.5 ? 'heads' : 'tails';
    const outcome = callTowerCoinToss(g, actorRole, rawFace, flipResult);
    if (!outcome.ok) {
      return {
        ok: false,
        error: { code: 'toss_error', message: outcome.error ?? 'Could not call coin toss.' },
      };
    }
    this.state.updatedAt = this.nowFn();
    return { ok: true, broadcastState: true };
  }

  public handleTowerTossChoice(
    actorRole: CarromOnlineRole,
    payload: { choice?: unknown },
  ): CarromEngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot decide the coin toss.' },
      };
    }
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Match is not active.' } };
    }
    const rawChoice = payload.choice;
    if (rawChoice !== 'self' && rawChoice !== 'opponent') {
      return { ok: false, error: { code: 'invalid_choice', message: 'Invalid supply choice.' } };
    }
    const g = this.state.gameState;
    const outcome = applyTowerTossChoice(g, actorRole, rawChoice as TowerTossSupplyChoice);
    if (!outcome.ok) {
      return {
        ok: false,
        error: { code: 'toss_error', message: outcome.error ?? 'Could not apply toss choice.' },
      };
    }
    this.state.updatedAt = this.nowFn();
    return { ok: true, broadcastState: true };
  }

  public handleResign(actorRole: CarromOnlineRole): CarromEngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot resign.' },
      };
    }
    if (!this.state || this.state.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Match is not active.' } };
    }

    const now = this.nowFn();
    const winner = getOppositeSide(actorRole);
    const loserName = this.state.seats[actorRole]?.name ?? (actorRole === 'white' ? 'White' : 'Black');
    const winnerName = this.state.seats[winner]?.name ?? (winner === 'white' ? 'White' : 'Black');

    this.state.status = 'finished';
    this.state.finishedAt = now;
    this.state.updatedAt = now;
    this.state.rematchAccepted = [];
    this.state.gameOver = {
      winner,
      reason: 'resign',
      subtitle: `${loserName} resigned · ${winnerName} wins!`,
    };
    this.state.gameState.turnPhase = 'gameover';
    this.state.gameState.statusMessage = this.state.gameOver.subtitle;
    this.state.gameState.statusTone = 'good';
    this.state.gameState.result = {
      winner,
      reason: this.state.gameOver.subtitle,
      scores: {
        whiteCoins: 0,
        blackCoins: 0,
        whiteQueenBonus: 0,
        blackQueenBonus: 0,
        whiteTotal: 0,
        blackTotal: 0,
      },
    };
    return { ok: true, broadcastState: true };
  }

  public handleRematch(actorRole: CarromOnlineRole): CarromEngineActionResult {
    if (actorRole === 'spectator') {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot request a rematch.' },
      };
    }
    if (!this.state || this.state.status !== 'finished') {
      return { ok: false, error: { code: 'not_finished', message: 'Match is not finished yet.' } };
    }
    if (!this.state.seats.white || !this.state.seats.black) {
      return { ok: false, error: { code: 'need_opponent', message: 'Opponent is not available.' } };
    }

    if (!this.state.rematchAccepted.includes(actorRole)) {
      this.state.rematchAccepted.push(actorRole);
    }

    const now = this.nowFn();
    if (this.state.rematchAccepted.length >= 2) {
      // Swap sides between the same two players on rematch
      const prevWhite = this.state.seats.white;
      const prevBlack = this.state.seats.black;
      this.state.seats = { white: prevBlack, black: prevWhite };
      this.state.hostSide = getOppositeSide(this.state.hostSide);
      this.state.gameNumber += 1;
      this.state.status = 'playing';
      this.state.gameState = createNewCarromGame({
        mode: this.state.matchMode,
        gameMode: 'local',
        aiSide: null,
        whiteName: this.state.seats.white!.name,
        blackName: this.state.seats.black!.name,
      });
      this.state.lastShot = null;
      this.state.gameOver = null;
      this.state.rematchAccepted = [];
      this.state.startedAt = now;
      this.state.finishedAt = null;
    }

    this.state.updatedAt = now;
    return { ok: true, broadcastState: true };
  }

  public handleChatByToken(token: string, payload: { text?: unknown }): CarromEngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: false, error: { code: 'room_closed', message: 'Room is closed.' } };
    }
    const participant = this.findParticipantByToken(token);
    if (!participant) {
      return { ok: false, error: { code: 'unauthorized', message: 'Join the room first.' } };
    }

    const text = sanitizeChatText(payload.text);
    if (!text) {
      return { ok: false, error: { code: 'empty_chat', message: 'Message cannot be empty.' } };
    }

    const now = this.nowFn();
    const recent = (this.chatTimestamps.get(token) ?? []).filter(
      (ts) => now - ts < CHAT_RATE_WINDOW_MS,
    );
    if (recent.length >= CHAT_RATE_MAX_COUNT) {
      return { ok: false, error: { code: 'rate_limited', message: 'Sending messages too fast.' } };
    }
    recent.push(now);
    this.chatTimestamps.set(token, recent);

    const senderName =
      participant.role === 'spectator' ? participant.spectator.name : participant.seat.name;
    const msg: CarromOnlineChatMessage = {
      id: `m-${now.toString(36)}-${Math.floor(this.randomFn() * 1e6).toString(36)}`,
      fromSide: participant.role === 'spectator' ? null : participant.side,
      ...(participant.role === 'spectator' ? { fromSpectator: true } : {}),
      senderName,
      text,
      sentAt: now,
    };
    this.state.chat.push(msg);
    if (this.state.chat.length > CARROM_CHAT_MAX_HISTORY) {
      this.state.chat.splice(0, this.state.chat.length - CARROM_CHAT_MAX_HISTORY);
    }
    this.state.updatedAt = now;
    return { ok: true, chatMessage: msg };
  }

  public handleLeaveByToken(token: string): CarromEngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: true };
    }
    const participant = this.findParticipantByToken(token);
    if (!participant) return { ok: true };

    const now = this.nowFn();
    const notices: CarromOnlineRoomNotice[] = [];

    // Spectators always leave immediately and free their slot
    if (participant.role === 'spectator') {
      const spectators = this.getSpectators();
      const idx = spectators.findIndex((sp) => sp.token === token);
      if (idx !== -1) {
        const [removed] = spectators.splice(idx, 1);
        this.chatTimestamps.delete(token);
        notices.push(this.makeNotice(`${removed.name} left`, 'leave', now));
      }
      this.state.updatedAt = now;
      if (!this.state.seats.white && !this.state.seats.black && spectators.length === 0) {
        this.state.status = 'closed';
        return {
          ok: true,
          closeRoom: true,
          closeReason: 'Room closed.',
          deleteStorage: true,
        };
      }
      return { ok: true, broadcastState: true, notices };
    }

    // Active / finished game player leaving enters 90s disconnect hold
    if (this.state.status !== 'waiting') {
      return this.markDisconnectedByToken(token);
    }

    // Lobby leave frees the seat immediately
    const departingSide = participant.side;
    const departing = this.state.seats[departingSide];
    if (!departing) return { ok: true };
    notices.push(this.makeNotice(`${departing.name} left`, 'leave', now));
    this.chatTimestamps.delete(departing.token);
    delete this.state.seats[departingSide];

    if (this.state.hostSide === departingSide) {
      const promoted = this.promoteNextHost(now, notices);
      if (!promoted) {
        this.state.status = 'closed';
        this.state.updatedAt = now;
        return {
          ok: true,
          closeRoom: true,
          closeReason: 'Room closed.',
          deleteStorage: true,
        };
      }
    } else if (
      !this.state.seats.white &&
      !this.state.seats.black &&
      this.getSpectators().length === 0
    ) {
      this.state.status = 'closed';
      this.state.updatedAt = now;
      return {
        ok: true,
        closeRoom: true,
        closeReason: 'Room closed.',
        deleteStorage: true,
      };
    }

    this.syncConfigNames();
    this.state.updatedAt = now;
    return { ok: true, broadcastState: true, notices };
  }

  public markDisconnectedByToken(token: string): CarromEngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: true };
    }
    const participant = this.findParticipantByToken(token);
    if (!participant) return { ok: true };

    const now = this.nowFn();
    if (participant.role === 'spectator') {
      participant.spectator.connected = false;
      participant.spectator.disconnectedAt = now;
    } else {
      participant.seat.connected = false;
      participant.seat.disconnectedAt = now;
    }
    this.state.updatedAt = now;
    return { ok: true, broadcastState: true };
  }

  public checkDeadlines(now: number = this.nowFn()): CarromEngineActionResult {
    if (!this.state || this.state.status === 'closed') {
      return { ok: true };
    }
    const s = this.state;
    const notices: CarromOnlineRoomNotice[] = [];
    let changed = false;

    // Expire disconnected spectators after 90s
    const spectators = this.getSpectators();
    for (let i = spectators.length - 1; i >= 0; i -= 1) {
      const sp = spectators[i];
      if (!sp.connected && sp.disconnectedAt !== null && now - sp.disconnectedAt >= CARROM_DISCONNECT_GRACE_MS) {
        spectators.splice(i, 1);
        this.chatTimestamps.delete(sp.token);
        notices.push(this.makeNotice(`${sp.name} left`, 'leave', now));
        changed = true;
      }
    }

    // Check player seat disconnects
    for (const side of ['white', 'black'] as PlayerSide[]) {
      const seat = s.seats[side];
      if (!seat || seat.connected || seat.disconnectedAt === null) continue;
      if (now - seat.disconnectedAt < CARROM_DISCONNECT_GRACE_MS) continue;

      if (s.status === 'waiting') {
        delete s.seats[side];
        this.chatTimestamps.delete(seat.token);
        notices.push(this.makeNotice(`${seat.name} left`, 'leave', now));
        if (s.hostSide === side) {
          const promoted = this.promoteNextHost(now, notices);
          if (!promoted) {
            s.status = 'closed';
            return { ok: true, closeRoom: true, closeReason: 'Room closed.', deleteStorage: true };
          }
        }
        this.syncConfigNames();
        changed = true;
      } else if (s.status === 'playing') {
        const winner = getOppositeSide(side);
        const winnerName = s.seats[winner]?.name ?? (winner === 'white' ? 'White' : 'Black');
        s.status = 'finished';
        s.finishedAt = now;
        s.gameOver = {
          winner,
          reason: 'disconnect',
          subtitle: `${seat.name} disconnected · ${winnerName} wins!`,
        };
        s.gameState.turnPhase = 'gameover';
        s.gameState.statusMessage = s.gameOver.subtitle;
        s.gameState.statusTone = 'good';
        changed = true;
      }
    }

    if (!s.seats.white && !s.seats.black && this.getSpectators().length === 0) {
      s.status = 'closed';
      return { ok: true, closeRoom: true, closeReason: 'Room closed.', deleteStorage: true };
    }

    if (s.status === 'waiting' && now - s.updatedAt >= WAITING_ABANDON_MS) {
      s.status = 'closed';
      return { ok: true, closeRoom: true, closeReason: 'Room expired.', deleteStorage: true };
    }

    if (s.status === 'finished') {
      const finishedAt = s.finishedAt ?? s.updatedAt;
      s.finishedAt = finishedAt;
      if (now - finishedAt >= FINISHED_ABANDON_MS) {
        s.status = 'closed';
        return { ok: true, closeRoom: true, closeReason: 'Room expired.', deleteStorage: true };
      }
    }

    return { ok: true, broadcastState: changed, notices };
  }

  public getNextAlarmTime(now: number = this.nowFn()): number | null {
    if (!this.state || this.state.status === 'closed') return null;
    const s = this.state;
    const times: number[] = [];

    // Only schedule 90s disconnect hold alarms while waiting or playing.
    // Finished rooms must never keep disconnect alarms because checkDeadlines()
    // does not forfeit finished seats — doing so caused a 20 Hz (50ms) alarm loop.
    if (s.status === 'waiting' || s.status === 'playing') {
      for (const side of ['white', 'black'] as PlayerSide[]) {
        const seat = s.seats[side];
        if (seat && !seat.connected && seat.disconnectedAt !== null) {
          times.push(seat.disconnectedAt + CARROM_DISCONNECT_GRACE_MS);
        }
      }
      for (const sp of this.getSpectators()) {
        if (!sp.connected && sp.disconnectedAt !== null) {
          times.push(sp.disconnectedAt + CARROM_DISCONNECT_GRACE_MS);
        }
      }
    }

    if (s.status === 'waiting') {
      times.push(s.updatedAt + WAITING_ABANDON_MS);
    } else if (s.status === 'finished') {
      const finishedAt = s.finishedAt ?? s.updatedAt;
      times.push(finishedAt + FINISHED_ABANDON_MS);
    }

    const futureTimes = times.filter((t) => Number.isFinite(t) && t > now);
    return futureTimes.length > 0 ? Math.min(...futureTimes) : null;
  }
}
