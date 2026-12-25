import {
  canPlaceCueBall,
  clonePoolBalls,
  createShotTelemetry,
  getBallById,
  launchCueBall,
  stepPoolPhysics,
} from './poolPhysics';
import { createNewPoolGame, evaluatePoolShot, resignPoolGame } from './poolRules';
import {
  CUE_BALL_ID,
  FIXED_DT,
  MAX_SHOT_TICKS,
  MIN_SHOT_POWER,
  PHYSICS_SUBSTEPS,
  type PoolGameState,
  type PoolPlayerId,
} from './poolTypes';
import {
  getPoolMaxPlayers,
  isValidPoolMatchMode,
  playerIdToTeam,
  POOL_AVATAR_URL_MAX_LENGTH,
  POOL_AVATAR_URL_PREFIX,
  POOL_CHAT_MAX_HISTORY,
  POOL_CHAT_MAX_LENGTH,
  POOL_DISCONNECT_GRACE_MS,
  POOL_MAX_SPECTATORS,
  POOL_TEAM_CAPACITY,
  teamToPlayerId,
  type PoolAssignTarget,
  type PoolMatchMode,
  type PoolOnlineAimPreview,
  type PoolOnlineChatMessage,
  type PoolOnlineGameOver,
  type PoolOnlineParticipant,
  type PoolOnlineRoomNotice,
  type PoolOnlineRoomSnapshot,
  type PoolOnlineRoomStatus,
  type PoolOnlineShotEvent,
  type PoolRoomProbeResult,
  type PoolSeatRole,
  type PoolTeam,
} from './onlineProtocol';

export const POOL_MIN_ALARM_DELAY_MS = 5_000;
export const POOL_WAITING_ABANDON_MS = 30 * 60_000;
export const POOL_FINISHED_ABANDON_MS = 30 * 60_000;
const CHAT_RATE_WINDOW_MS = 3_000;
const CHAT_RATE_MAX_COUNT = 5;

export interface PoolParticipantInternal {
  id: string;
  token: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string;
  role: PoolSeatRole;
  team: PoolTeam | null;
  seatIndex: number | null;
  isHost: boolean;
  joinOrder: number;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface PersistedPoolRoomState {
  roomCode: string;
  status: PoolOnlineRoomStatus;
  matchMode: PoolMatchMode;
  hostId: string;
  participants: PoolParticipantInternal[];
  nextJoinOrder: number;
  teamShooterIndex: [number, number];
  gameState: PoolGameState;
  lastShot: PoolOnlineShotEvent | null;
  shotSeq: number;
  gameOver: PoolOnlineGameOver | null;
  rematchReadyIds: string[];
  chat: PoolOnlineChatMessage[];
  gameNumber: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  updatedAt: number;
}

export interface PoolEngineActionResult {
  ok: boolean;
  error?: { code: string; message: string };
  broadcastState?: boolean;
  closeRoom?: boolean;
  closeReason?: string;
  shotEvent?: PoolOnlineShotEvent;
  aimPreview?: PoolOnlineAimPreview;
  chatMessage?: PoolOnlineChatMessage;
  notices?: PoolOnlineRoomNotice[];
  participantId?: string;
  role?: PoolSeatRole;
  deleteStorage?: boolean;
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

export function sanitizePoolToken(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.length < 16 || trimmed.length > 128) return '';
  return /^[A-Za-z0-9_-]+$/.test(trimmed) ? trimmed : '';
}

export function sanitizePoolAvatarId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 32);
  return /^[a-z0-9_-]+$/i.test(trimmed) ? trimmed : undefined;
}

export function sanitizePoolAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed.startsWith(POOL_AVATAR_URL_PREFIX)) return undefined;
  if (trimmed.length > POOL_AVATAR_URL_MAX_LENGTH) return undefined;
  return trimmed;
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, POOL_CHAT_MAX_LENGTH);
}

function formatTeamLabel(team: PoolTeam, players: PoolParticipantInternal[]): string {
  if (players.length === 0) return team === 0 ? 'Team A' : 'Team B';
  if (players.length === 1) return players[0].name;
  return `${players[0].name} & ${players[1].name}`;
}

export interface PoolRoomEngineOptions {
  now?: () => number;
  random?: () => number;
  initialState?: PersistedPoolRoomState | null;
}

export class PoolRoomEngine {
  public state: PersistedPoolRoomState | null = null;
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;
  private chatRate = new Map<string, number[]>();
  private idSeq = 0;

  constructor(options: PoolRoomEngineOptions = {}) {
    this.nowFn = options.now ?? (() => Date.now());
    this.randomFn = options.random ?? (() => Math.random());
    if (options.initialState) {
      this.state = this.normalizePersistedState(options.initialState);
    }
  }

  public normalizePersistedState(raw: PersistedPoolRoomState): PersistedPoolRoomState {
    const now = this.nowFn();
    if (!isValidPoolMatchMode(raw.matchMode)) {
      raw.matchMode = '1v1';
    }
    if (!Array.isArray(raw.participants)) {
      raw.participants = [];
    }
    if (!Array.isArray(raw.rematchReadyIds)) {
      raw.rematchReadyIds = [];
    }
    if (!Array.isArray(raw.chat)) {
      raw.chat = [];
    }
    if (!Array.isArray(raw.teamShooterIndex) || raw.teamShooterIndex.length !== 2) {
      raw.teamShooterIndex = [0, 0];
    }
    if (typeof raw.nextJoinOrder !== 'number' || !Number.isFinite(raw.nextJoinOrder)) {
      const maxOrder = raw.participants.reduce(
        (m, p) => (typeof p.joinOrder === 'number' && p.joinOrder > m ? p.joinOrder : m),
        0,
      );
      raw.nextJoinOrder = maxOrder + 1;
    }
    if (typeof raw.createdAt !== 'number' || !Number.isFinite(raw.createdAt)) {
      raw.createdAt = now;
    }
    if (typeof raw.updatedAt !== 'number' || !Number.isFinite(raw.updatedAt)) {
      raw.updatedAt = now;
    }
    if (raw.status === 'playing' && (typeof raw.startedAt !== 'number' || !Number.isFinite(raw.startedAt))) {
      raw.startedAt = now;
    }
    if (raw.status === 'finished' && (typeof raw.finishedAt !== 'number' || !Number.isFinite(raw.finishedAt))) {
      raw.finishedAt = now;
    }
    if (typeof raw.gameNumber !== 'number' || !Number.isFinite(raw.gameNumber) || raw.gameNumber < 1) {
      raw.gameNumber = 1;
    }
    if (typeof raw.shotSeq !== 'number' || !Number.isFinite(raw.shotSeq) || raw.shotSeq < 0) {
      raw.shotSeq = 0;
    }
    this.syncHostFlags(raw);
    return raw;
  }

  private makeId(prefix: string): string {
    this.idSeq += 1;
    return `${prefix}_${this.nowFn().toString(36)}_${this.idSeq.toString(36)}_${Math.floor(this.randomFn() * 1e6).toString(36)}`;
  }

  private makeNotice(text: string, kind: PoolOnlineRoomNotice['kind']): PoolOnlineRoomNotice {
    return {
      id: this.makeId('n'),
      text,
      kind,
      sentAt: this.nowFn(),
    };
  }

  private syncHostFlags(state: PersistedPoolRoomState): void {
    for (const p of state.participants) {
      p.isHost = p.id === state.hostId;
    }
  }

  private getTeamPlayers(state: PersistedPoolRoomState, team: PoolTeam): PoolParticipantInternal[] {
    return state.participants
      .filter((p) => p.role === 'player' && p.team === team)
      .sort((a, b) => (a.seatIndex ?? 99) - (b.seatIndex ?? 99) || a.joinOrder - b.joinOrder);
  }

  private getSpectators(state: PersistedPoolRoomState): PoolParticipantInternal[] {
    return state.participants
      .filter((p) => p.role === 'spectator')
      .sort((a, b) => a.joinOrder - b.joinOrder);
  }

  private compactTeamSeats(state: PersistedPoolRoomState): void {
    for (const team of [0, 1] as const) {
      const members = this.getTeamPlayers(state, team);
      members.forEach((m, idx) => {
        m.seatIndex = idx;
      });
    }
  }

  private getActiveShooter(state: PersistedPoolRoomState): PoolParticipantInternal | null {
    const team: PoolTeam = playerIdToTeam(state.gameState.currentTurn);
    const members = this.getTeamPlayers(state, team);
    if (members.length === 0) return null;
    const rawIdx = state.teamShooterIndex[team] ?? 0;
    const safeIdx = ((rawIdx % members.length) + members.length) % members.length;
    state.teamShooterIndex[team] = safeIdx;
    return members[safeIdx];
  }

  private syncTeamNamesIntoGameState(state: PersistedPoolRoomState): void {
    const teamA = this.getTeamPlayers(state, 0);
    const teamB = this.getTeamPlayers(state, 1);
    const p1Name = formatTeamLabel(0, teamA);
    const p2Name = formatTeamLabel(1, teamB);
    state.gameState.config.p1Name = p1Name;
    state.gameState.config.p2Name = p2Name;
    state.gameState.players.p1.name = p1Name;
    state.gameState.players.p2.name = p2Name;
  }

  private createFreshGameState(state: PersistedPoolRoomState): PoolGameState {
    const teamA = this.getTeamPlayers(state, 0);
    const teamB = this.getTeamPlayers(state, 1);
    const p1Name = formatTeamLabel(0, teamA);
    const p2Name = formatTeamLabel(1, teamB);
    const gs = createNewPoolGame({
      mode: 'online',
      p1Name,
      p2Name,
      aiSide: null,
    });
    const breaker = teamA[0]?.name ?? p1Name;
    gs.statusMessage = `${breaker} breaks — drag felt to aim, pull to shoot`;
    return gs;
  }

  private toPublicParticipant(p: PoolParticipantInternal): PoolOnlineParticipant {
    return {
      id: p.id,
      name: p.name,
      avatarId: p.avatarId,
      avatarUrl: p.avatarUrl,
      role: p.role,
      team: p.team,
      seatIndex: p.seatIndex,
      isHost: p.isHost,
      joinOrder: p.joinOrder,
      joinedAt: p.joinedAt,
      connected: p.connected,
      disconnectedAt: p.disconnectedAt,
    };
  }

  public findParticipantByToken(token: string): PoolParticipantInternal | null {
    if (!this.state || !token) return null;
    return this.state.participants.find((p) => p.token === token) ?? null;
  }

  public getPublicSnapshotForToken(token: string): PoolOnlineRoomSnapshot | null {
    const s = this.state;
    if (!s || s.status === 'closed') return null;
    const you = this.findParticipantByToken(token);
    if (!you) return null;

    const activeShooter = this.getActiveShooter(s);
    const activeTeam = playerIdToTeam(s.gameState.currentTurn);

    return {
      roomCode: s.roomCode,
      status: s.status,
      matchMode: s.matchMode,
      hostId: s.hostId,
      participants: s.participants.map((p) => this.toPublicParticipant(p)),
      teamShooterIndex: [s.teamShooterIndex[0], s.teamShooterIndex[1]],
      activeShooterId: activeShooter?.id ?? null,
      activeTeam,
      yourId: you.id,
      yourRole: you.role,
      yourTeam: you.team,
      isHost: you.id === s.hostId,
      gameState: {
        ...s.gameState,
        balls: clonePoolBalls(s.gameState.balls),
        players: {
          p1: { ...s.gameState.players.p1 },
          p2: { ...s.gameState.players.p2 },
        },
        config: { ...s.gameState.config },
        lastPocketedIds: [...s.gameState.lastPocketedIds],
        result: s.gameState.result ? { ...s.gameState.result } : null,
      },
      lastShot: s.lastShot ? { ...s.lastShot, preBalls: clonePoolBalls(s.lastShot.preBalls) } : null,
      gameOver: s.gameOver ? { ...s.gameOver } : null,
      rematchReadyIds: [...s.rematchReadyIds],
      chat: s.chat.map((c) => ({ ...c })),
      gameNumber: s.gameNumber,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
      serverNow: this.nowFn(),
    };
  }

  public getRoomProbe(): PoolRoomProbeResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { exists: false };
    }
    const maxPlayers = getPoolMaxPlayers(s.matchMode);
    const players = s.participants.filter((p) => p.role === 'player').length;
    const spectators = s.participants.filter((p) => p.role === 'spectator').length;
    const seatOpen = s.status === 'waiting' && players < maxPlayers;
    const spectatorOpen = spectators < POOL_MAX_SPECTATORS;
    const canJoin = seatOpen || spectatorOpen;
    return {
      exists: true,
      status: s.status,
      matchMode: s.matchMode,
      players,
      maxPlayers,
      spectators,
      maxSpectators: POOL_MAX_SPECTATORS,
      canJoin,
      full: !canJoin,
    };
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
  ): PoolEngineActionResult {
    const token = sanitizePoolToken(payload.token);
    if (!token) {
      return { ok: false, error: { code: 'bad_token', message: 'Invalid player token.' } };
    }

    // If the room already exists and isn't closed, treat create as join/reconnect
    if (this.state && this.state.status !== 'closed') {
      return this.joinRoom(payload);
    }

    const now = this.nowFn();
    const matchMode: PoolMatchMode = isValidPoolMatchMode(payload.matchMode)
      ? payload.matchMode
      : '1v1';
    const hostName = sanitizePlayerName(payload.name, 'Player 1');
    const host: PoolParticipantInternal = {
      id: this.makeId('p'),
      token,
      name: hostName,
      avatarId: sanitizePoolAvatarId(payload.avatarId),
      avatarUrl: sanitizePoolAvatarUrl(payload.avatarUrl),
      role: 'player',
      team: 0,
      seatIndex: 0,
      isHost: true,
      joinOrder: 1,
      joinedAt: now,
      connected: true,
      disconnectedAt: null,
    };

    const initialGameState = createNewPoolGame({
      mode: 'online',
      p1Name: hostName,
      p2Name: 'Team B',
      aiSide: null,
    });

    this.state = {
      roomCode,
      status: 'waiting',
      matchMode,
      hostId: host.id,
      participants: [host],
      nextJoinOrder: 2,
      teamShooterIndex: [0, 0],
      gameState: initialGameState,
      lastShot: null,
      shotSeq: 0,
      gameOver: null,
      rematchReadyIds: [],
      chat: [],
      gameNumber: 1,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      updatedAt: now,
    };

    return {
      ok: true,
      broadcastState: true,
      participantId: host.id,
      role: 'player',
    };
  }

  public joinRoom(payload: {
    name?: unknown;
    avatarId?: unknown;
    avatarUrl?: unknown;
    token?: unknown;
  }): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room is no longer available.' } };
    }

    const token = sanitizePoolToken(payload.token);
    if (!token) {
      return { ok: false, error: { code: 'bad_token', message: 'Invalid player token.' } };
    }

    const now = this.nowFn();
    const existing = this.findParticipantByToken(token);
    if (existing) {
      existing.connected = true;
      existing.disconnectedAt = null;
      const nextName = sanitizePlayerName(payload.name, existing.name);
      existing.name = nextName;
      const nextAvatarId = sanitizePoolAvatarId(payload.avatarId);
      const nextAvatarUrl = sanitizePoolAvatarUrl(payload.avatarUrl);
      if (nextAvatarId) existing.avatarId = nextAvatarId;
      if (nextAvatarUrl !== undefined) existing.avatarUrl = nextAvatarUrl;
      s.updatedAt = now;
      if (s.status === 'waiting') {
        this.syncTeamNamesIntoGameState(s);
      }
      return {
        ok: true,
        broadcastState: true,
        participantId: existing.id,
        role: existing.role,
      };
    }

    const name = sanitizePlayerName(payload.name, 'Player');
    const [capA, capB] = POOL_TEAM_CAPACITY[s.matchMode];
    const teamA = this.getTeamPlayers(s, 0);
    const teamB = this.getTeamPlayers(s, 1);
    const spectators = this.getSpectators(s);

    let role: PoolSeatRole = 'spectator';
    let team: PoolTeam | null = null;
    let seatIndex: number | null = null;

    if (s.status === 'waiting') {
      if (teamB.length < capB && (teamA.length >= capA || teamB.length < teamA.length)) {
        role = 'player';
        team = 1;
        seatIndex = teamB.length;
      } else if (teamA.length < capA) {
        role = 'player';
        team = 0;
        seatIndex = teamA.length;
      } else if (teamB.length < capB) {
        role = 'player';
        team = 1;
        seatIndex = teamB.length;
      } else if (spectators.length < POOL_MAX_SPECTATORS) {
        role = 'spectator';
      } else {
        return {
          ok: false,
          error: { code: 'room_full', message: 'Room is full.' },
        };
      }
    } else {
      // Mid-match or finished joins always enter as spectators (if under cap)
      if (spectators.length >= POOL_MAX_SPECTATORS) {
        return {
          ok: false,
          error: { code: 'room_full', message: 'Room is full.' },
        };
      }
      role = 'spectator';
    }

    const participant: PoolParticipantInternal = {
      id: this.makeId(role === 'player' ? 'p' : 's'),
      token,
      name,
      avatarId: sanitizePoolAvatarId(payload.avatarId),
      avatarUrl: sanitizePoolAvatarUrl(payload.avatarUrl),
      role,
      team,
      seatIndex,
      isHost: false,
      joinOrder: s.nextJoinOrder++,
      joinedAt: now,
      connected: true,
      disconnectedAt: null,
    };

    s.participants.push(participant);
    this.compactTeamSeats(s);
    if (s.status === 'waiting') {
      this.syncTeamNamesIntoGameState(s);
    }
    s.updatedAt = now;

    const noticeText =
      role === 'spectator' ? `${name} joined as spectator` : `${name} joined`;

    return {
      ok: true,
      broadcastState: true,
      participantId: participant.id,
      role,
      notices: [this.makeNotice(noticeText, 'join')],
    };
  }

  public handleSetMode(token: string, payload: { matchMode?: unknown }): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }
    const actor = this.findParticipantByToken(token);
    if (!actor) {
      return { ok: false, error: { code: 'unauthorized', message: 'Join the room first.' } };
    }
    if (actor.id !== s.hostId) {
      return { ok: false, error: { code: 'not_host', message: 'Only the host can change the mode.' } };
    }
    if (s.status !== 'waiting') {
      return { ok: false, error: { code: 'not_waiting', message: 'Mode can only be changed in the lobby.' } };
    }
    if (!isValidPoolMatchMode(payload.matchMode)) {
      return { ok: false, error: { code: 'bad_mode', message: 'Invalid match mode.' } };
    }

    const nextMode = payload.matchMode;
    if (s.matchMode === nextMode) {
      return { ok: true, broadcastState: false };
    }

    s.matchMode = nextMode;
    const [capA, capB] = POOL_TEAM_CAPACITY[nextMode];
    const demoted: PoolParticipantInternal[] = [];

    // Shrink each team if over new capacity — demote highest joinOrder (most recently joined),
    // preserving the host's seat if possible.
    for (const [team, cap] of [
      [0, capA],
      [1, capB],
    ] as const) {
      const members = this.getTeamPlayers(s, team);
      if (members.length <= cap) continue;
      // Sort candidates for demotion: non-host first, then highest joinOrder first
      const demotionOrder = [...members].sort((a, b) => {
        if (a.isHost !== b.isHost) return a.isHost ? 1 : -1;
        return b.joinOrder - a.joinOrder;
      });
      const toDemoteCount = members.length - cap;
      for (let i = 0; i < toDemoteCount; i += 1) {
        const victim = demotionOrder[i];
        victim.role = 'spectator';
        victim.team = null;
        victim.seatIndex = null;
        demoted.push(victim);
      }
    }

    this.compactTeamSeats(s);
    this.syncTeamNamesIntoGameState(s);
    s.updatedAt = this.nowFn();

    const notices: PoolOnlineRoomNotice[] = [
      this.makeNotice(
        demoted.length > 0
          ? `Mode set to ${nextMode} · ${demoted.map((d) => d.name).join(', ')} moved to spectators`
          : `Mode set to ${nextMode}`,
        'mode',
      ),
    ];

    return { ok: true, broadcastState: true, notices };
  }

  public handleAssignSeat(
    token: string,
    payload: { participantId?: unknown; target?: unknown },
  ): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }
    const actor = this.findParticipantByToken(token);
    if (!actor) {
      return { ok: false, error: { code: 'unauthorized', message: 'Join the room first.' } };
    }
    if (actor.id !== s.hostId) {
      return { ok: false, error: { code: 'not_host', message: 'Only the host can assign seats.' } };
    }
    if (s.status !== 'waiting') {
      return { ok: false, error: { code: 'not_waiting', message: 'Seats can only be changed in the lobby.' } };
    }

    const participantId = typeof payload.participantId === 'string' ? payload.participantId : '';
    const target = payload.target as PoolAssignTarget;
    if (target !== 'teamA' && target !== 'teamB' && target !== 'spectator') {
      return { ok: false, error: { code: 'bad_target', message: 'Invalid seat target.' } };
    }

    const subject = s.participants.find((p) => p.id === participantId);
    if (!subject) {
      return { ok: false, error: { code: 'not_found', message: 'Participant not found.' } };
    }

    // No-op check
    if (
      (target === 'spectator' && subject.role === 'spectator') ||
      (target === 'teamA' && subject.role === 'player' && subject.team === 0) ||
      (target === 'teamB' && subject.role === 'player' && subject.team === 1)
    ) {
      return { ok: true, broadcastState: false };
    }

    const prevRole = subject.role;
    const prevTeam = subject.team;
    const prevSeatIndex = subject.seatIndex;
    const notices: PoolOnlineRoomNotice[] = [];

    if (target === 'spectator') {
      subject.role = 'spectator';
      subject.team = null;
      subject.seatIndex = null;
      notices.push(this.makeNotice(`${subject.name} moved to spectators`, 'seat'));
    } else {
      const destTeam: PoolTeam = target === 'teamA' ? 0 : 1;
      const destCap = POOL_TEAM_CAPACITY[s.matchMode][destTeam];
      const destMembers = this.getTeamPlayers(s, destTeam);

      if (destMembers.length < destCap) {
        subject.role = 'player';
        subject.team = destTeam;
        subject.seatIndex = destMembers.length;
        notices.push(
          this.makeNotice(
            `${subject.name} moved to ${destTeam === 0 ? 'Team A' : 'Team B'}`,
            'seat',
          ),
        );
      } else {
        // Destination team is full — swap cleanly with a teammate already there.
        // Prefer swapping a non-host with highest joinOrder; if moving a non-host into a
        // team that only has the host, allow swapping with the host as well.
        const swapCandidates = [...destMembers].sort((a, b) => {
          if (a.isHost !== b.isHost) return a.isHost ? 1 : -1;
          return b.joinOrder - a.joinOrder;
        });
        const displaced = swapCandidates[0];
        if (!displaced) {
          return { ok: false, error: { code: 'seat_full', message: 'Seat is full.' } };
        }
        const displacedSeatIdx = displaced.seatIndex;

        displaced.role = prevRole;
        displaced.team = prevTeam;
        displaced.seatIndex = prevRole === 'player' ? prevSeatIndex : null;

        subject.role = 'player';
        subject.team = destTeam;
        subject.seatIndex = displacedSeatIdx;

        notices.push(
          this.makeNotice(
            `${subject.name} swapped with ${displaced.name}`,
            'seat',
          ),
        );
      }
    }

    this.compactTeamSeats(s);
    this.syncTeamNamesIntoGameState(s);
    s.updatedAt = this.nowFn();

    return { ok: true, broadcastState: true, notices };
  }

  public handleStartGame(token: string): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }
    const actor = this.findParticipantByToken(token);
    if (!actor) {
      return { ok: false, error: { code: 'unauthorized', message: 'Join the room first.' } };
    }
    if (actor.id !== s.hostId) {
      return { ok: false, error: { code: 'not_host', message: 'Only the host can start the match.' } };
    }
    if (s.status !== 'waiting') {
      return { ok: false, error: { code: 'not_waiting', message: 'Match already started.' } };
    }

    const [capA, capB] = POOL_TEAM_CAPACITY[s.matchMode];
    const teamA = this.getTeamPlayers(s, 0);
    const teamB = this.getTeamPlayers(s, 1);

    if (teamA.length !== capA || teamB.length !== capB) {
      return {
        ok: false,
        error: {
          code: 'incomplete_teams',
          message: `Need ${capA} on Team A and ${capB} on Team B to start ${s.matchMode}.`,
        },
      };
    }

    const now = this.nowFn();
    s.status = 'playing';
    s.teamShooterIndex = [0, 0];
    s.gameState = this.createFreshGameState(s);
    s.lastShot = null;
    s.gameOver = null;
    s.rematchReadyIds = [];
    s.startedAt = now;
    s.finishedAt = null;
    s.updatedAt = now;

    return { ok: true, broadcastState: true };
  }

  public handlePlaceCueBall(
    token: string,
    payload: { x?: unknown; y?: unknown },
  ): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Match is not active.' } };
    }
    const actor = this.findParticipantByToken(token);
    if (!actor) {
      return { ok: false, error: { code: 'unauthorized', message: 'Join the room first.' } };
    }
    if (actor.role !== 'player') {
      return { ok: false, error: { code: 'spectator_not_allowed', message: 'Spectators cannot play.' } };
    }
    const activeShooter = this.getActiveShooter(s);
    if (!activeShooter || actor.id !== activeShooter.id) {
      return { ok: false, error: { code: 'wrong_turn', message: "It's not your turn." } };
    }
    if (s.gameState.turnPhase !== 'aiming' || s.gameState.ballInHand === 'none') {
      return { ok: false, error: { code: 'invalid_placement', message: 'Cue ball is not in hand.' } };
    }

    const x = Number(payload.x);
    const y = Number(payload.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return { ok: false, error: { code: 'invalid_placement', message: 'Invalid position.' } };
    }
    if (!canPlaceCueBall(s.gameState.balls, x, y, s.gameState.ballInHand)) {
      return { ok: false, error: { code: 'invalid_placement', message: 'Cue ball cannot be placed there.' } };
    }

    const cue = getBallById(s.gameState.balls, CUE_BALL_ID);
    if (!cue) {
      return { ok: false, error: { code: 'invalid_placement', message: 'Cue ball missing.' } };
    }
    cue.x = x;
    cue.y = y;
    cue.vx = 0;
    cue.vy = 0;
    cue.pocketed = false;
    s.updatedAt = this.nowFn();

    return { ok: true, broadcastState: true };
  }

  public handleAimPreview(
    token: string,
    payload: { angle?: unknown; power?: unknown; cueX?: unknown; cueY?: unknown },
  ): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status !== 'playing' || s.gameState.turnPhase !== 'aiming') {
      return { ok: false };
    }
    const actor = this.findParticipantByToken(token);
    if (!actor || actor.role !== 'player' || actor.team === null) return { ok: false };
    const activeShooter = this.getActiveShooter(s);
    if (!activeShooter || actor.id !== activeShooter.id) return { ok: false };

    const angle = Number(payload.angle);
    if (!Number.isFinite(angle)) return { ok: false };
    const rawPower = payload.power === null || payload.power === undefined ? null : Number(payload.power);
    const power =
      rawPower !== null && Number.isFinite(rawPower)
        ? Math.max(0, Math.min(1, rawPower))
        : null;

    const cue = getBallById(s.gameState.balls, CUE_BALL_ID);
    let cueX = cue?.x ?? 0;
    let cueY = cue?.y ?? 0;
    if (s.gameState.ballInHand !== 'none') {
      const px = Number(payload.cueX);
      const py = Number(payload.cueY);
      if (
        Number.isFinite(px) &&
        Number.isFinite(py) &&
        canPlaceCueBall(s.gameState.balls, px, py, s.gameState.ballInHand)
      ) {
        cueX = px;
        cueY = py;
      }
    }

    return {
      ok: true,
      aimPreview: {
        shooterId: actor.id,
        team: actor.team,
        cueX,
        cueY,
        angle,
        power,
        ballInHand: s.gameState.ballInHand !== 'none',
      },
    };
  }

  public handleShoot(
    token: string,
    payload: { angle?: unknown; power?: unknown; cueX?: unknown; cueY?: unknown },
  ): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Match is not active.' } };
    }
    const actor = this.findParticipantByToken(token);
    if (!actor) {
      return { ok: false, error: { code: 'unauthorized', message: 'Join the room first.' } };
    }
    if (actor.role !== 'player' || actor.team === null) {
      return { ok: false, error: { code: 'spectator_not_allowed', message: 'Spectators cannot shoot.' } };
    }
    const activeShooter = this.getActiveShooter(s);
    if (!activeShooter || actor.id !== activeShooter.id) {
      return { ok: false, error: { code: 'wrong_turn', message: "It's not your turn." } };
    }
    if (s.gameState.turnPhase !== 'aiming') {
      return { ok: false, error: { code: 'invalid_shot', message: 'Wait for balls to settle.' } };
    }

    const angle = Number(payload.angle);
    const power = Number(payload.power);
    if (!Number.isFinite(angle) || !Number.isFinite(power) || power < MIN_SHOT_POWER || power > 1) {
      return { ok: false, error: { code: 'invalid_shot', message: 'Invalid shot parameters.' } };
    }

    // Apply optional ball-in-hand coordinates right before shot if valid
    const workingBalls = clonePoolBalls(s.gameState.balls);
    const cueBefore = getBallById(workingBalls, CUE_BALL_ID);
    if (!cueBefore || cueBefore.pocketed) {
      return { ok: false, error: { code: 'invalid_shot', message: 'Cue ball is not on the table.' } };
    }
    if (s.gameState.ballInHand !== 'none' && payload.cueX !== undefined && payload.cueY !== undefined) {
      const px = Number(payload.cueX);
      const py = Number(payload.cueY);
      if (!Number.isFinite(px) || !Number.isFinite(py) || !canPlaceCueBall(workingBalls, px, py, s.gameState.ballInHand)) {
        return { ok: false, error: { code: 'invalid_placement', message: 'Cue ball cannot be placed there.' } };
      }
      cueBefore.x = px;
      cueBefore.y = py;
    }

    const preBalls = clonePoolBalls(workingBalls);
    const cueX = cueBefore.x;
    const cueY = cueBefore.y;

    // Authoritative deterministic shot simulation using shared poolPhysics
    const simBalls = clonePoolBalls(workingBalls);
    if (!launchCueBall(simBalls, { angle, power })) {
      return { ok: false, error: { code: 'invalid_shot', message: 'Shot could not be launched.' } };
    }

    const telemetry = createShotTelemetry();
    for (let tick = 0; tick < MAX_SHOT_TICKS; tick += 1) {
      const res = stepPoolPhysics(simBalls, FIXED_DT, PHYSICS_SUBSTEPS, telemetry);
      if (res.settled) break;
    }

    // Temporarily reflect the individual active shooter's name in status evaluation
    const prevTurnPlayerId: PoolPlayerId = s.gameState.currentTurn;
    const evalState = evaluatePoolShot(s.gameState, preBalls, simBalls, telemetry);
    const nextGs = evalState.nextState;
    const now = this.nowFn();

    // Advance shooter index on the team whose turn JUST ended so when that team returns,
    // the next teammate shoots (keeps the same shooter on a potting streak!)
    const prevTeam = playerIdToTeam(prevTurnPlayerId);
    const nextTeam = playerIdToTeam(nextGs.currentTurn);
    if (nextGs.turnPhase !== 'gameover' && nextTeam !== prevTeam) {
      const prevMembers = this.getTeamPlayers(s, prevTeam);
      if (prevMembers.length > 0) {
        s.teamShooterIndex[prevTeam] = (s.teamShooterIndex[prevTeam] + 1) % prevMembers.length;
      }
    }

    s.gameState = nextGs;
    this.syncTeamNamesIntoGameState(s);

    s.shotSeq += 1;
    const shotEvent: PoolOnlineShotEvent = {
      seq: s.shotSeq,
      shooterId: actor.id,
      shooterTeam: actor.team,
      shooterName: actor.name,
      cueX,
      cueY,
      angle,
      power,
      preBalls,
      shotAt: now,
    };
    s.lastShot = shotEvent;
    s.updatedAt = now;

    if (nextGs.turnPhase === 'gameover' && nextGs.result) {
      const winnerTeam = playerIdToTeam(nextGs.result.winner);
      const loserTeam = playerIdToTeam(nextGs.result.loser);
      s.status = 'finished';
      s.finishedAt = now;
      s.rematchReadyIds = [];
      s.gameOver = {
        winnerTeam,
        loserTeam,
        reason: nextGs.result.reason,
        headline: nextGs.result.headline,
        detail: nextGs.result.detail,
      };
    }

    return {
      ok: true,
      broadcastState: true,
      shotEvent,
    };
  }

  public handleResign(token: string): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status !== 'playing') {
      return { ok: false, error: { code: 'not_playing', message: 'Match is not active.' } };
    }
    const actor = this.findParticipantByToken(token);
    if (!actor || actor.role !== 'player' || actor.team === null) {
      return { ok: false, error: { code: 'spectator_not_allowed', message: 'Spectators cannot resign.' } };
    }

    const now = this.nowFn();
    const resigningPlayerId = teamToPlayerId(actor.team);
    s.gameState = resignPoolGame(s.gameState, resigningPlayerId);
    const winnerTeam: PoolTeam = actor.team === 0 ? 1 : 0;
    s.status = 'finished';
    s.finishedAt = now;
    s.rematchReadyIds = [];
    s.gameOver = {
      winnerTeam,
      loserTeam: actor.team,
      reason: 'resign',
      headline: s.gameState.result?.headline ?? 'Match forfeited',
      detail: `${actor.name} forfeited the match.`,
    };
    s.updatedAt = now;
    return { ok: true, broadcastState: true };
  }

  public handleRematch(
    token: string,
    payload: { gameNumber?: unknown; cancel?: unknown; toLobby?: unknown } = {},
  ): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status !== 'finished') {
      return { ok: false, error: { code: 'not_finished', message: 'Match is not over yet.' } };
    }
    const actor = this.findParticipantByToken(token);
    if (!actor) {
      return { ok: false, error: { code: 'unauthorized', message: 'Join the room first.' } };
    }

    if (payload.toLobby === true) {
      if (actor.id !== s.hostId) {
        return { ok: false, error: { code: 'not_host', message: 'Only the host can return to the lobby.' } };
      }
      const now = this.nowFn();
      s.status = 'waiting';
      s.gameState = this.createFreshGameState(s);
      s.lastShot = null;
      s.gameOver = null;
      s.rematchReadyIds = [];
      s.startedAt = null;
      s.finishedAt = null;
      s.updatedAt = now;
      return { ok: true, broadcastState: true };
    }

    if (actor.role !== 'player' || actor.team === null) {
      return {
        ok: false,
        error: { code: 'spectator_not_allowed', message: 'Spectators cannot vote for rematch.' },
      };
    }

    // Ignore stale votes from an earlier game number
    if (
      typeof payload.gameNumber === 'number' &&
      Number.isFinite(payload.gameNumber) &&
      payload.gameNumber !== s.gameNumber
    ) {
      return { ok: true, broadcastState: false };
    }

    const activePlayers = s.participants.filter((p) => p.role === 'player' && p.connected);
    const connectedTeamA = activePlayers.filter((p) => p.team === 0);
    const connectedTeamB = activePlayers.filter((p) => p.team === 1);
    const validConnectedIds = new Set(activePlayers.map((p) => p.id));

    // Prune disconnected/stale IDs
    const readySet = new Set(s.rematchReadyIds.filter((id) => validConnectedIds.has(id)));

    if (payload.cancel === true) {
      readySet.delete(actor.id);
    } else {
      readySet.add(actor.id);
    }

    s.rematchReadyIds = Array.from(readySet);
    s.updatedAt = this.nowFn();

    // Never auto-start solo if a team has no connected player
    const bothTeamsPresent = connectedTeamA.length > 0 && connectedTeamB.length > 0;
    const allReady =
      bothTeamsPresent && activePlayers.every((p) => readySet.has(p.id));

    if (allReady) {
      const now = this.nowFn();
      s.gameNumber += 1;
      s.status = 'playing';
      s.teamShooterIndex = [0, 0];
      s.gameState = this.createFreshGameState(s);
      s.lastShot = null;
      s.gameOver = null;
      s.rematchReadyIds = [];
      s.startedAt = now;
      s.finishedAt = null;
      s.updatedAt = now;
    }

    return { ok: true, broadcastState: true };
  }

  public handleChatByToken(
    token: string,
    payload: { text?: unknown },
  ): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: false, error: { code: 'room_not_found', message: 'Room not found.' } };
    }
    const actor = this.findParticipantByToken(token);
    if (!actor) {
      return { ok: false, error: { code: 'unauthorized', message: 'Join the room first.' } };
    }

    const text = sanitizeChatText(payload.text);
    if (!text) {
      return { ok: false, error: { code: 'empty_chat', message: 'Message cannot be empty.' } };
    }

    const now = this.nowFn();
    const recent = (this.chatRate.get(actor.token) ?? []).filter(
      (t) => now - t < CHAT_RATE_WINDOW_MS,
    );
    if (recent.length >= CHAT_RATE_MAX_COUNT) {
      return { ok: false, error: { code: 'rate_limited', message: 'Slow down a bit.' } };
    }
    recent.push(now);
    this.chatRate.set(actor.token, recent);

    const message: PoolOnlineChatMessage = {
      id: this.makeId('m'),
      senderId: actor.id,
      senderName: actor.name,
      senderTeam: actor.team,
      fromSpectator: actor.role === 'spectator',
      text,
      sentAt: now,
    };

    s.chat.push(message);
    if (s.chat.length > POOL_CHAT_MAX_HISTORY) {
      s.chat = s.chat.slice(s.chat.length - POOL_CHAT_MAX_HISTORY);
    }
    s.updatedAt = now;

    return { ok: true, chatMessage: message };
  }

  public markDisconnectedByToken(token: string): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') return { ok: true, broadcastState: false };
    const p = this.findParticipantByToken(token);
    if (!p) return { ok: true, broadcastState: false };
    const now = this.nowFn();
    p.connected = false;
    p.disconnectedAt = p.disconnectedAt ?? now;
    // Remove disconnected players from rematch readiness so stale votes don't linger
    if (s.rematchReadyIds.includes(p.id)) {
      s.rematchReadyIds = s.rematchReadyIds.filter((id) => id !== p.id);
    }
    s.updatedAt = now;
    return { ok: true, broadcastState: true };
  }

  public handleLeaveByToken(token: string): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: true, deleteStorage: true };
    }
    const idx = s.participants.findIndex((p) => p.token === token);
    if (idx === -1) return { ok: true };

    const [leaving] = s.participants.splice(idx, 1);
    this.chatRate.delete(leaving.token);
    s.rematchReadyIds = s.rematchReadyIds.filter((id) => id !== leaving.id);
    const now = this.nowFn();
    s.updatedAt = now;

    // Room is completely empty -> close immediately and delete storage
    if (s.participants.length === 0) {
      s.status = 'closed';
      return {
        ok: true,
        closeRoom: true,
        closeReason: 'Room is empty and has closed.',
        deleteStorage: true,
      };
    }

    const notices: PoolOnlineRoomNotice[] = [
      this.makeNotice(`${leaving.name} left`, 'leave'),
    ];

    // Transfer host if host left: prefer seated players (lowest joinOrder), else earliest spectator
    if (leaving.id === s.hostId) {
      const nextHost =
        [...s.participants]
          .filter((p) => p.role === 'player')
          .sort((a, b) => a.joinOrder - b.joinOrder)[0] ??
        [...s.participants].sort((a, b) => a.joinOrder - b.joinOrder)[0];
      if (nextHost) {
        s.hostId = nextHost.id;
        this.syncHostFlags(s);
        notices.push(this.makeNotice(`${nextHost.name} is now the host`, 'host'));
      }
    }

    this.compactTeamSeats(s);

    if (s.status === 'waiting') {
      this.syncTeamNamesIntoGameState(s);
    } else if (s.status === 'playing' && leaving.role === 'player' && leaving.team !== null) {
      const teamA = this.getTeamPlayers(s, 0);
      const teamB = this.getTeamPlayers(s, 1);
      if (teamA.length === 0 || teamB.length === 0) {
        const winnerTeam: PoolTeam = teamA.length === 0 ? 1 : 0;
        const loserTeam: PoolTeam = winnerTeam === 0 ? 1 : 0;
        const winName = formatTeamLabel(winnerTeam, winnerTeam === 0 ? teamA : teamB);
        s.status = 'finished';
        s.finishedAt = now;
        s.rematchReadyIds = [];
        s.gameState.turnPhase = 'gameover';
        s.gameState.ballInHand = 'none';
        s.gameOver = {
          winnerTeam,
          loserTeam,
          reason: 'disconnect',
          headline: `${winName} wins!`,
          detail: `${leaving.name} left the match.`,
        };
        s.gameState.result = {
          winner: teamToPlayerId(winnerTeam),
          loser: teamToPlayerId(loserTeam),
          reason: 'resign',
          headline: s.gameOver.headline,
          detail: s.gameOver.detail,
        };
        s.gameState.statusMessage = s.gameOver.headline;
        s.gameState.statusTone = 'win';
      } else {
        this.syncTeamNamesIntoGameState(s);
        this.getActiveShooter(s); // clamp shooter index cleanly
      }
    }

    return { ok: true, broadcastState: true, notices };
  }

  public checkDeadlines(now = this.nowFn()): PoolEngineActionResult {
    const s = this.state;
    if (!s || s.status === 'closed') {
      return { ok: true, deleteStorage: true };
    }

    // Anchor missing timestamps once rather than sliding forward forever
    if (typeof s.createdAt !== 'number' || !Number.isFinite(s.createdAt)) s.createdAt = now;
    if (s.status === 'playing' && (typeof s.startedAt !== 'number' || !Number.isFinite(s.startedAt))) {
      s.startedAt = now;
    }
    if (s.status === 'finished' && (typeof s.finishedAt !== 'number' || !Number.isFinite(s.finishedAt))) {
      s.finishedAt = now;
    }

    if (s.participants.length === 0) {
      s.status = 'closed';
      return {
        ok: true,
        closeRoom: true,
        closeReason: 'Room is empty.',
        deleteStorage: true,
      };
    }

    const anyConnected = s.participants.some((p) => p.connected);
    if (!anyConnected) {
      const lastSeen = s.participants.reduce(
        (max, p) => Math.max(max, p.disconnectedAt ?? s.updatedAt ?? s.createdAt),
        0,
      );
      if (now - lastSeen >= POOL_DISCONNECT_GRACE_MS) {
        s.status = 'closed';
        return {
          ok: true,
          closeRoom: true,
          closeReason: 'Room expired due to inactivity.',
          deleteStorage: true,
        };
      }
    }

    if (s.status === 'waiting' && now - s.updatedAt >= POOL_WAITING_ABANDON_MS) {
      s.status = 'closed';
      return {
        ok: true,
        closeRoom: true,
        closeReason: 'Room expired after waiting too long.',
        deleteStorage: true,
      };
    }

    if (s.status === 'finished' && s.finishedAt !== null && now - s.finishedAt >= POOL_FINISHED_ABANDON_MS) {
      s.status = 'closed';
      return {
        ok: true,
        closeRoom: true,
        closeReason: 'Room expired after the match ended.',
        deleteStorage: true,
      };
    }

    if (s.status === 'playing') {
      const teamA = this.getTeamPlayers(s, 0);
      const teamB = this.getTeamPlayers(s, 1);
      const aAllExpired =
        teamA.length > 0 &&
        teamA.every((p) => !p.connected && p.disconnectedAt !== null && now - p.disconnectedAt >= POOL_DISCONNECT_GRACE_MS);
      const bAllExpired =
        teamB.length > 0 &&
        teamB.every((p) => !p.connected && p.disconnectedAt !== null && now - p.disconnectedAt >= POOL_DISCONNECT_GRACE_MS);

      if (aAllExpired && bAllExpired) {
        s.status = 'closed';
        return {
          ok: true,
          closeRoom: true,
          closeReason: 'All players disconnected.',
          deleteStorage: true,
        };
      }

      if (aAllExpired || bAllExpired) {
        const loserTeam: PoolTeam = aAllExpired ? 0 : 1;
        const winnerTeam: PoolTeam = loserTeam === 0 ? 1 : 0;
        const winners = winnerTeam === 0 ? teamA : teamB;
        const winName = formatTeamLabel(winnerTeam, winners);
        s.status = 'finished';
        s.finishedAt = now;
        s.rematchReadyIds = [];
        s.gameState.turnPhase = 'gameover';
        s.gameState.ballInHand = 'none';
        s.gameOver = {
          winnerTeam,
          loserTeam,
          reason: 'disconnect',
          headline: `${winName} wins!`,
          detail: 'Opposing team disconnected.',
        };
        s.gameState.result = {
          winner: teamToPlayerId(winnerTeam),
          loser: teamToPlayerId(loserTeam),
          reason: 'resign',
          headline: s.gameOver.headline,
          detail: s.gameOver.detail,
        };
        s.gameState.statusMessage = s.gameOver.headline;
        s.gameState.statusTone = 'win';
        s.updatedAt = now;
        return { ok: true, broadcastState: true };
      }
    }

    return { ok: true, broadcastState: false };
  }

  /**
   * Returns earliest future finite deadline timestamp (ms), or null if no alarm is needed.
   */
  public getNextAlarmTime(now = this.nowFn()): number | null {
    const s = this.state;
    if (!s || s.status === 'closed' || s.participants.length === 0) {
      return null;
    }

    const candidates: number[] = [];
    const pushIfFuture = (ts: number | null | undefined) => {
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > now) {
        candidates.push(ts);
      }
    };

    const anyConnected = s.participants.some((p) => p.connected);
    if (!anyConnected) {
      const lastSeen = s.participants.reduce(
        (max, p) => Math.max(max, p.disconnectedAt ?? s.updatedAt ?? s.createdAt),
        0,
      );
      if (Number.isFinite(lastSeen) && lastSeen > 0) {
        pushIfFuture(lastSeen + POOL_DISCONNECT_GRACE_MS);
      }
    }

    if (s.status === 'waiting') {
      pushIfFuture(s.updatedAt + POOL_WAITING_ABANDON_MS);
    } else if (s.status === 'finished' && s.finishedAt !== null) {
      pushIfFuture(s.finishedAt + POOL_FINISHED_ABANDON_MS);
    } else if (s.status === 'playing') {
      for (const team of [0, 1] as const) {
        const members = this.getTeamPlayers(s, team);
        if (members.length > 0 && members.every((p) => !p.connected && p.disconnectedAt !== null)) {
          const latestDrop = members.reduce(
            (max, p) => Math.max(max, p.disconnectedAt ?? 0),
            0,
          );
          if (latestDrop > 0) {
            pushIfFuture(latestDrop + POOL_DISCONNECT_GRACE_MS);
          }
        }
      }
    }

    if (candidates.length === 0) return null;
    return Math.min(...candidates);
  }
}
