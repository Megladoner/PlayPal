import { getRandomizedSeats } from '../game/presets';
import type { PlayerConfig, RoomLobbyState, RoomMember } from '../game/types';

const BOT_AVATARS: Array<PlayerConfig['avatarId']> = ['robot1', 'robot2', 'robot3'];
const DEFAULT_COINS = [2840, 4100, 4670, 1950];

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
      },
    ],
    updatedAt: now,
  };
}

export interface AddMemberResult {
  lobby: RoomLobbyState;
  accepted: boolean;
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
    updatedMembers[existingIdx] = {
      ...existing,
      name: incoming.name.trim() || existing.name,
      avatarId: incoming.avatarId,
      avatarUrl: incoming.avatarUrl,
    };
    return {
      accepted: true,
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
  const nextHostId = stillHasHost ? lobby.hostId : remaining[0].peerId;
  const normalized = remaining.map((m) => ({
    ...m,
    isHost: m.peerId === nextHostId,
  }));

  return {
    ...lobby,
    hostId: nextHostId,
    members: normalized,
    updatedAt: now,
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
  if (activePlayer.isBot) {
    return isRoomHost;
  }
  return activePlayer.ownerPeerId === localPeerId;
}
