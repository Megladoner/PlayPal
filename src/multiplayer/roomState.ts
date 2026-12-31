import { getRandomizedSeats } from '../game/presets';
import type { LudoGameState, PlayerConfig, RoomLobbyState, RoomMember } from '../game/types';

const BOT_AVATARS: Array<PlayerConfig['avatarId']> = ['robot1', 'robot2', 'robot3'];
const DEFAULT_COINS = [2840, 4100, 4670, 1950];

export const LOBBY_GRACE_MS = 60_000;
export const PLAYING_GRACE_MS = 90_000;
export const SESSION_STORAGE_KEY = 'playpal_room_session';
export const SESSION_MAX_AGE_MS = 10 * 60 * 1000;

export interface RoomSession {
  peerId: string;
  roomCode: string;
  savedAt: number;
  seatToken?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

export function makePeerId(): string {
  return `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function loadRoomSession(storage: StorageLike | null = getDefaultStorage()): RoomSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RoomSession>;
    if (typeof parsed.peerId !== 'string' || !parsed.peerId.trim()) return null;
    const session: RoomSession = {
      peerId: parsed.peerId,
      roomCode: typeof parsed.roomCode === 'string' ? parsed.roomCode.toUpperCase() : '',
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
    };
    if (typeof parsed.seatToken === 'string' && parsed.seatToken.trim()) {
      session.seatToken = parsed.seatToken;
    }
    return session;
  } catch {
    return null;
  }
}

export function saveRoomSession(
  session: { peerId: string; roomCode: string; savedAt?: number; seatToken?: string },
  storage: StorageLike | null = getDefaultStorage(),
): RoomSession {
  const next: RoomSession = {
    peerId: session.peerId,
    roomCode: session.roomCode.toUpperCase(),
    savedAt: session.savedAt ?? Date.now(),
  };
  if (typeof session.seatToken === 'string' && session.seatToken.trim()) {
    next.seatToken = session.seatToken;
  }
  if (storage) {
    try {
      storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota/private-mode errors
    }
  }
  return next;
}

export function clearRoomSession(
  storage: StorageLike | null = getDefaultStorage(),
  preservePeerId?: string,
): void {
  if (!storage) return;
  try {
    if (preservePeerId) {
      const next: RoomSession = { peerId: preservePeerId, roomCode: '', savedAt: 0 };
      storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
    } else {
      storage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function getOrCreatePeerId(storage: StorageLike | null = getDefaultStorage()): string {
  const existing = loadRoomSession(storage);
  if (existing?.peerId) {
    return existing.peerId;
  }
  const peerId = makePeerId();
  if (storage) {
    try {
      const next: RoomSession = { peerId, roomCode: '', savedAt: 0 };
      storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return peerId;
}

export function isSessionFresh(
  session: RoomSession | null,
  now: number = Date.now(),
  maxAgeMs: number = SESSION_MAX_AGE_MS,
): boolean {
  if (!session || !session.roomCode || !session.savedAt) return false;
  return now - session.savedAt >= 0 && now - session.savedAt <= maxAgeMs;
}

function pickNextHostId(members: RoomMember[]): string {
  const connected = members.find((m) => m.connected !== false);
  return (connected ?? members[0]).peerId;
}

export function clampPlayerCount(raw: unknown): 2 | 3 | 4 {
  const num = Number(raw);
  if (num === 2) return 2;
  if (num === 3) return 3;
  return 4;
}

export function createRoomLobby(
  roomCode: string,
  maxPlayers: 2 | 3 | 4,
  host: Omit<RoomMember, 'isHost' | 'joinedAt'>,
  options?: { fillWithBots?: boolean; now?: number },
): RoomLobbyState {
  const now = options?.now ?? Date.now();
  return {
    roomCode: roomCode.toUpperCase(),
    hostId: host.peerId,
    maxPlayers: clampPlayerCount(maxPlayers),
    fillWithBots: options?.fillWithBots ?? false,
    status: 'waiting',
    members: [
      {
        ...host,
        name: host.name.trim() || 'Player',
        isHost: true,
        joinedAt: now,
        connected: true,
      },
    ],
    updatedAt: now,
  };
}

export interface AddMemberResult {
  lobby: RoomLobbyState;
  accepted: boolean;
  rejoined?: boolean;
  reason?: 'room_full' | 'match_started';
}

export function addMemberToLobby(
  lobby: RoomLobbyState,
  incoming: Omit<RoomMember, 'isHost' | 'joinedAt'>,
  now: number = Date.now(),
): AddMemberResult {
  const existingIdx = lobby.members.findIndex((m) => m.peerId === incoming.peerId);
  if (existingIdx >= 0) {
    const existing = lobby.members[existingIdx];
    const updatedMembers = [...lobby.members];
    const rejoinedMember: RoomMember = {
      ...existing,
      name: incoming.name.trim() || existing.name,
      avatarId: incoming.avatarId,
      avatarUrl: incoming.avatarUrl ?? existing.avatarUrl,
      connected: true,
    };
    delete rejoinedMember.disconnectedAt;
    updatedMembers[existingIdx] = rejoinedMember;
    return {
      accepted: true,
      rejoined: true,
      lobby: {
        ...lobby,
        members: updatedMembers,
        updatedAt: now,
      },
    };
  }

  if (lobby.status === 'playing') {
    return { accepted: false, reason: 'match_started', lobby };
  }

  if (lobby.members.length >= lobby.maxPlayers) {
    return { accepted: false, reason: 'room_full', lobby };
  }

  const nextMembers: RoomMember[] = [
    ...lobby.members,
    {
      ...incoming,
      name: incoming.name.trim() || 'Player',
      isHost: false,
      joinedAt: now,
      connected: true,
    },
  ];

  return {
    accepted: true,
    lobby: {
      ...lobby,
      members: nextMembers,
      updatedAt: now,
    },
  };
}

export function markMemberDisconnected(
  lobby: RoomLobbyState,
  peerId: string,
  now: number = Date.now(),
): RoomLobbyState {
  const idx = lobby.members.findIndex((m) => m.peerId === peerId);
  if (idx < 0) return lobby;
  const target = lobby.members[idx];
  if (target.connected === false && target.disconnectedAt !== undefined) {
    return lobby;
  }
  const updatedMembers = [...lobby.members];
  updatedMembers[idx] = {
    ...target,
    connected: false,
    disconnectedAt: target.disconnectedAt ?? now,
  };
  return {
    ...lobby,
    members: updatedMembers,
    updatedAt: now,
  };
}

export function getMemberGraceMs(status: RoomLobbyState['status']): number {
  return status === 'playing' ? PLAYING_GRACE_MS : LOBBY_GRACE_MS;
}

export interface ExpireMembersResult {
  lobby: RoomLobbyState;
  expiredPeerIds: string[];
  hostChanged: boolean;
}

export function expireDisconnectedMembers(
  lobby: RoomLobbyState,
  now: number = Date.now(),
): ExpireMembersResult {
  const graceMs = getMemberGraceMs(lobby.status);
  const expiredPeerIds: string[] = [];
  const remaining: RoomMember[] = [];

  for (const member of lobby.members) {
    if (
      member.connected === false &&
      typeof member.disconnectedAt === 'number' &&
      now - member.disconnectedAt >= graceMs
    ) {
      expiredPeerIds.push(member.peerId);
    } else {
      remaining.push(member);
    }
  }

  if (expiredPeerIds.length === 0) {
    return { lobby, expiredPeerIds, hostChanged: false };
  }

  if (remaining.length === 0) {
    return {
      lobby: {
        ...lobby,
        members: [],
        updatedAt: now,
      },
      expiredPeerIds,
      hostChanged: true,
    };
  }

  const stillHasHost = remaining.some((m) => m.peerId === lobby.hostId);
  const nextHostId = stillHasHost ? lobby.hostId : pickNextHostId(remaining);
  const normalized = remaining.map((m) => ({
    ...m,
    isHost: m.peerId === nextHostId,
  }));

  const expiredSet = new Set(expiredPeerIds);
  return {
    lobby: {
      ...lobby,
      hostId: nextHostId,
      members: normalized,
      rematchReadyIds: (lobby.rematchReadyIds ?? []).filter((id) => !expiredSet.has(id)),
      aiTakeoverPeerIds: (lobby.aiTakeoverPeerIds ?? []).filter((id) => !expiredSet.has(id)),
      updatedAt: now,
    },
    expiredPeerIds,
    hostChanged: !stillHasHost,
  };
}

export function removeMemberFromLobby(
  lobby: RoomLobbyState,
  peerId: string,
  now: number = Date.now(),
): RoomLobbyState {
  const remaining = lobby.members.filter((m) => m.peerId !== peerId);
  if (remaining.length === lobby.members.length) {
    return lobby;
  }

  if (remaining.length === 0) {
    return {
      ...lobby,
      members: [],
      updatedAt: now,
    };
  }

  const stillHasHost = remaining.some((m) => m.peerId === lobby.hostId);
  const nextHostId = stillHasHost ? lobby.hostId : pickNextHostId(remaining);
  const normalized = remaining.map((m) => ({
    ...m,
    isHost: m.peerId === nextHostId,
  }));

  return {
    ...lobby,
    hostId: nextHostId,
    members: normalized,
    rematchReadyIds: (lobby.rematchReadyIds ?? []).filter((id) => id !== peerId),
    aiTakeoverPeerIds: (lobby.aiTakeoverPeerIds ?? []).filter((id) => id !== peerId),
    updatedAt: now,
  };
}

export function convertSeatsToBots(
  state: LudoGameState,
  departedPeerIds: string[],
): LudoGameState {
  if (departedPeerIds.length === 0) return state;
  const departedSet = new Set(departedPeerIds);
  let changed = false;
  const nextPlayers = state.players.map((player) => {
    if (!player.isBot && player.ownerPeerId && departedSet.has(player.ownerPeerId)) {
      changed = true;
      const converted: PlayerConfig = {
        ...player,
        isBot: true,
        isHost: false,
        connected: true,
        regionLabel: 'AI Bot',
        regionCode: 'AI',
      };
      delete converted.ownerPeerId;
      return converted;
    }
    return player;
  });
  if (!changed) return state;
  return {
    ...state,
    players: nextPlayers,
  };
}

export function syncPlayerConnectionInState(
  state: LudoGameState,
  lobby: RoomLobbyState,
): LudoGameState {
  const memberById = new Map(lobby.members.map((m) => [m.peerId, m]));
  const takeoverSet = new Set(lobby.aiTakeoverPeerIds ?? []);
  let changed = false;
  const nextPlayers = state.players.map((player) => {
    if (player.isBot || !player.ownerPeerId) return player;
    const member = memberById.get(player.ownerPeerId);
    if (!member) return player;
    const isConnected = member.connected !== false;
    const isHost = member.peerId === lobby.hostId;
    const aiTakeover = takeoverSet.has(player.ownerPeerId);
    if (
      player.connected !== isConnected ||
      player.isHost !== isHost ||
      Boolean(player.aiTakeover) !== aiTakeover
    ) {
      changed = true;
      return {
        ...player,
        connected: isConnected,
        isHost,
        aiTakeover,
        regionLabel: isHost ? 'Host' : 'Joined',
      };
    }
    return player;
  });
  if (!changed) return state;
  return {
    ...state,
    players: nextPlayers,
  };
}

export function getStateProgressSeq(state: Pick<LudoGameState, 'stats' | 'turnPhase'> | null | undefined): number {
  if (!state || typeof state !== 'object') return 0;
  let total = state.turnPhase === 'finished' ? 1 : 0;
  const stats = state.stats;
  if (stats && typeof stats === 'object') {
    for (const entry of Object.values(stats)) {
      if (!entry || typeof entry !== 'object') continue;
      if (typeof entry.totalRolls === 'number' && Number.isFinite(entry.totalRolls)) {
        total += entry.totalRolls;
      }
      if (typeof entry.movesMade === 'number' && Number.isFinite(entry.movesMade)) {
        total += entry.movesMade;
      }
    }
  }
  return total;
}

export function getRematchStatus(lobby: RoomLobbyState | null | undefined): {
  eligiblePeerIds: string[];
  readyPeerIds: string[];
  readyCount: number;
  totalCount: number;
  allReady: boolean;
  needsConsent: boolean;
} {
  if (!lobby) {
    return {
      eligiblePeerIds: [],
      readyPeerIds: [],
      readyCount: 0,
      totalCount: 0,
      allReady: false,
      needsConsent: false,
    };
  }
  const eligiblePeerIds = lobby.members
    .filter((m) => m.connected !== false)
    .map((m) => m.peerId);
  const eligibleSet = new Set(eligiblePeerIds);
  const readyPeerIds = Array.from(
    new Set((lobby.rematchReadyIds ?? []).filter((id) => eligibleSet.has(id))),
  );
  const totalCount = eligiblePeerIds.length;
  const readyCount = readyPeerIds.length;
  return {
    eligiblePeerIds,
    readyPeerIds,
    readyCount,
    totalCount,
    allReady: totalCount > 0 && readyCount >= totalCount,
    needsConsent: totalCount > 1,
  };
}

export function updateLobbyMaxPlayers(
  lobby: RoomLobbyState,
  actorId: string,
  nextMaxPlayers: 2 | 3 | 4,
  now: number = Date.now(),
): RoomLobbyState {
  if (actorId !== lobby.hostId || lobby.status !== 'waiting') {
    return lobby;
  }
  const safeMax = Math.max(clampPlayerCount(nextMaxPlayers), lobby.members.length) as 2 | 3 | 4;
  if (safeMax === lobby.maxPlayers) return lobby;
  return {
    ...lobby,
    maxPlayers: safeMax,
    updatedAt: now,
  };
}

export function updateLobbyFillWithBots(
  lobby: RoomLobbyState,
  actorId: string,
  fillWithBots: boolean,
  now: number = Date.now(),
): RoomLobbyState {
  if (actorId !== lobby.hostId || lobby.status !== 'waiting') {
    return lobby;
  }
  return {
    ...lobby,
    fillWithBots,
    updatedAt: now,
  };
}

export interface StartCheckResult {
  allowed: boolean;
  reason?: string;
  willUseBots: boolean;
  emptySlots: number;
}

export function canHostStartLobby(lobby: RoomLobbyState, actorId: string): StartCheckResult {
  const emptySlots = Math.max(0, lobby.maxPlayers - lobby.members.length);
  if (actorId !== lobby.hostId) {
    return {
      allowed: false,
      reason: 'Only the host can start the match.',
      willUseBots: false,
      emptySlots,
    };
  }
  if (lobby.members.length < 2 && !lobby.fillWithBots) {
    return {
      allowed: false,
      reason: 'Wait for a friend to join, or turn on "Fill empty slots with AI bots".',
      willUseBots: false,
      emptySlots,
    };
  }
  if (emptySlots > 0 && !lobby.fillWithBots) {
    return {
      allowed: false,
      reason: `Waiting for ${emptySlots} more player${emptySlots > 1 ? 's' : ''} — or turn on AI bot fill.`,
      willUseBots: false,
      emptySlots,
    };
  }
  return {
    allowed: true,
    willUseBots: emptySlots > 0 && lobby.fillWithBots,
    emptySlots,
  };
}

/**
 * Builds the authoritative Ludo seat list from the room lobby:
 * - Colors are ALWAYS randomized across all seats.
 * - Real joined human members keep their exact name, avatar, host tag, and peerId.
 * - Only empty seats become "Computer N" bots when the host explicitly enabled fillWithBots.
 */
export function buildPlayersFromLobby(
  lobby: RoomLobbyState,
  rng: () => number = Math.random,
): PlayerConfig[] {
  const totalSeats = lobby.fillWithBots
    ? lobby.maxPlayers
    : (Math.min(Math.max(lobby.members.length, 2), lobby.maxPlayers) as 2 | 3 | 4);
  const colors = getRandomizedSeats(totalSeats, rng);
  const players: PlayerConfig[] = [];

  for (let i = 0; i < totalSeats; i++) {
    const color = colors[i];
    const member = lobby.members[i];
    if (member) {
      players.push({
        id: `player-${color}`,
        color,
        name: member.name,
        isBot: false,
        level: member.isHost ? 3 : 2,
        coins: DEFAULT_COINS[i % DEFAULT_COINS.length],
        avatarId: member.avatarId,
        avatarUrl: member.avatarUrl,
        regionLabel: member.isHost ? 'Host' : 'Joined',
        regionCode: 'GL',
        connected: true,
        ownerPeerId: member.peerId,
        isHost: member.isHost,
      });
    } else {
      const botNumber = i - lobby.members.length + 1;
      players.push({
        id: `player-${color}`,
        color,
        name: `Computer ${botNumber}`,
        isBot: true,
        level: botNumber + 1,
        coins: DEFAULT_COINS[i % DEFAULT_COINS.length],
        avatarId: BOT_AVATARS[(botNumber - 1) % BOT_AVATARS.length],
        regionLabel: 'AI Bot',
        regionCode: 'AI',
        connected: true,
        isHost: false,
      });
    }
  }

  return players;
}

export function isPlayersTurnInRoom(
  activePlayer: PlayerConfig | undefined,
  localPeerId: string,
  isRoomHost: boolean,
): boolean {
  if (!activePlayer) return false;
  if (activePlayer.isBot || activePlayer.aiTakeover) {
    return isRoomHost;
  }
  return activePlayer.ownerPeerId === localPeerId;
}
