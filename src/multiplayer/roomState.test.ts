import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialGameState } from '../game/ludoEngine';
import {
  addMemberToLobby,
  buildPlayersFromLobby,
  canHostStartLobby,
  clearRoomSession,
  convertSeatsToBots,
  createRoomLobby,
  expireDisconnectedMembers,
  getOrCreatePeerId,
  isPlayersTurnInRoom,
  isSessionFresh,
  LOBBY_GRACE_MS,
  loadRoomSession,
  markMemberDisconnected,
  PLAYING_GRACE_MS,
  removeMemberFromLobby,
  saveRoomSession,
  SESSION_MAX_AGE_MS,
  syncPlayerConnectionInState,
  updateLobbyFillWithBots,
  updateLobbyMaxPlayers,
  type StorageLike,
} from './roomState';

function createMockStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('creating a room lobby assigns the creator as host with locked player count and bot fill off', () => {
  const lobby = createRoomLobby('abc123', 3, {
    peerId: 'host-1',
    name: 'Alex',
    avatarId: 'fox',
  });

  assert.equal(lobby.roomCode, 'ABC123');
  assert.equal(lobby.hostId, 'host-1');
  assert.equal(lobby.maxPlayers, 3);
  assert.equal(lobby.fillWithBots, false);
  assert.equal(lobby.status, 'waiting');
  assert.equal(lobby.members.length, 1);
  assert.equal(lobby.members[0].isHost, true);
  assert.equal(lobby.members[0].name, 'Alex');
});

test('joining is idempotent, enforces maxPlayers, and rejects joins after match starts', () => {
  let lobby = createRoomLobby('ROOM99', 2, {
    peerId: 'host-1',
    name: 'Host',
    avatarId: 'crown',
  });

  // Guest joins
  const guestJoin = addMemberToLobby(lobby, {
    peerId: 'guest-1',
    name: 'Sam',
    avatarId: 'cat',
  });
  assert.equal(guestJoin.accepted, true);
  lobby = guestJoin.lobby;
  assert.equal(lobby.members.length, 2);
  assert.equal(lobby.members[1].isHost, false);

  // Re-joining same peer updates profile without duplicating seat
  const duplicate = addMemberToLobby(lobby, {
    peerId: 'guest-1',
    name: 'Sammy',
    avatarId: 'star',
  });
  assert.equal(duplicate.accepted, true);
  assert.equal(duplicate.lobby.members.length, 2);
  assert.equal(duplicate.lobby.members[1].name, 'Sammy');

  // 3rd player rejected because room is 2P
  const extra = addMemberToLobby(duplicate.lobby, {
    peerId: 'guest-2',
    name: 'Jordan',
    avatarId: 'bolt',
  });
  assert.equal(extra.accepted, false);
  assert.equal(extra.reason, 'room_full');

  // Started room rejects new joins
  const started = { ...lobby, status: 'playing' as const };
  const late = addMemberToLobby(started, {
    peerId: 'guest-3',
    name: 'Late',
    avatarId: 'rose',
  });
  assert.equal(late.accepted, false);
  assert.equal(late.reason, 'match_started');
});

test('only the host can change player count or bot fill, and cannot shrink below joined count', () => {
  let lobby = createRoomLobby('LOCK3P', 3, {
    peerId: 'host-1',
    name: 'Host',
    avatarId: 'explorer',
  });
  lobby = addMemberToLobby(lobby, {
    peerId: 'guest-1',
    name: 'Guest 1',
    avatarId: 'rose',
  }).lobby;
  lobby = addMemberToLobby(lobby, {
    peerId: 'guest-2',
    name: 'Guest 2',
    avatarId: 'cat',
  }).lobby;

  // Guest attempts to change settings -> ignored
  assert.equal(updateLobbyMaxPlayers(lobby, 'guest-1', 4).maxPlayers, 3);
  assert.equal(updateLobbyFillWithBots(lobby, 'guest-1', true).fillWithBots, false);

  // Host tries to shrink to 2 with 3 players joined -> clamped to 3
  assert.equal(updateLobbyMaxPlayers(lobby, 'host-1', 2).maxPlayers, 3);

  // Host expands to 4 -> accepted
  const expanded = updateLobbyMaxPlayers(lobby, 'host-1', 4);
  assert.equal(expanded.maxPlayers, 4);
});

test('host transfer happens automatically when host leaves, and start guard prevents silent AI spawns', () => {
  let lobby = createRoomLobby('HOSTX1', 3, {
    peerId: 'host-1',
    name: 'Host',
    avatarId: 'crown',
  });

  // Solo host cannot start without bots enabled
  assert.equal(canHostStartLobby(lobby, 'host-1').allowed, false);

  // Guest joins -> still needs 3rd player unless bot fill toggled on
  lobby = addMemberToLobby(lobby, {
    peerId: 'guest-1',
    name: 'Guest',
    avatarId: 'fox',
  }).lobby;
  assert.equal(canHostStartLobby(lobby, 'host-1').allowed, false);
  assert.equal(canHostStartLobby(lobby, 'guest-1').allowed, false);

  // Enabling bot fill lets host start with 1 bot
  const withBots = updateLobbyFillWithBots(lobby, 'host-1', true);
  const startInfo = canHostStartLobby(withBots, 'host-1');
  assert.equal(startInfo.allowed, true);
  assert.equal(startInfo.willUseBots, true);
  assert.equal(startInfo.emptySlots, 1);

  // Host leaves -> guest becomes host
  const afterLeave = removeMemberFromLobby(lobby, 'host-1');
  assert.equal(afterLeave.hostId, 'guest-1');
  assert.equal(afterLeave.members[0].isHost, true);
});

test('buildPlayersFromLobby preserves real human peers, randomizes colors, and enforces turn ownership', () => {
  let lobby = createRoomLobby('PLAY3P', 3, {
    peerId: 'host-1',
    name: 'Alex',
    avatarId: 'fox',
    avatarUrl: 'data:image/jpeg;base64,abc',
  });
  lobby = addMemberToLobby(lobby, {
    peerId: 'guest-1',
    name: 'Maya',
    avatarId: 'cat',
  }).lobby;
  lobby = updateLobbyFillWithBots(lobby, 'host-1', true);

  const players = buildPlayersFromLobby(lobby, () => 0.35);
  assert.equal(players.length, 3);
  assert.equal(new Set(players.map((p) => p.color)).size, 3);

  const hostSeat = players.find((p) => p.ownerPeerId === 'host-1');
  const guestSeat = players.find((p) => p.ownerPeerId === 'guest-1');
  const botSeat = players.find((p) => p.isBot);

  assert.ok(hostSeat);
  assert.equal(hostSeat.name, 'Alex');
  assert.equal(hostSeat.isHost, true);
  assert.equal(hostSeat.regionLabel, 'Host');
  assert.equal(hostSeat.avatarUrl, 'data:image/jpeg;base64,abc');

  assert.ok(guestSeat);
  assert.equal(guestSeat.name, 'Maya');
  assert.equal(guestSeat.isHost, false);
  assert.equal(guestSeat.regionLabel, 'Joined');

  assert.ok(botSeat);
  assert.equal(botSeat.name, 'Computer 1');

  // Turn ownership checks
  assert.equal(isPlayersTurnInRoom(hostSeat, 'host-1', true), true);
  assert.equal(isPlayersTurnInRoom(hostSeat, 'guest-1', false), false);
  assert.equal(isPlayersTurnInRoom(guestSeat, 'guest-1', false), true);
  assert.equal(isPlayersTurnInRoom(guestSeat, 'host-1', true), false);
  assert.equal(isPlayersTurnInRoom(botSeat, 'host-1', true), true);
  assert.equal(isPlayersTurnInRoom(botSeat, 'guest-1', false), false);
});

test('room session persists peerId, checks freshness, and clears cleanly', () => {
  const storage = createMockStorage();

  const firstPeerId = getOrCreatePeerId(storage);
  assert.ok(firstPeerId.startsWith('peer-'));
  // Reloading returns the exact same peerId
  assert.equal(getOrCreatePeerId(storage), firstPeerId);
  assert.equal(isSessionFresh(loadRoomSession(storage), 1000), false);

  saveRoomSession({ peerId: firstPeerId, roomCode: 'room77', savedAt: 1000 }, storage);
  const loaded = loadRoomSession(storage);
  assert.ok(loaded);
  assert.equal(loaded.peerId, firstPeerId);
  assert.equal(loaded.roomCode, 'ROOM77');
  assert.equal(isSessionFresh(loaded, 1000 + 60_000), true);
  assert.equal(isSessionFresh(loaded, 1000 + SESSION_MAX_AGE_MS + 1), false);

  clearRoomSession(storage);
  assert.equal(loadRoomSession(storage), null);
});

test('disconnect marks member away without removal or host reassignment until grace expires', () => {
  let lobby = createRoomLobby(
    'GRACE1',
    2,
    { peerId: 'host-1', name: 'Host', avatarId: 'crown' },
    { now: 1000 },
  );
  lobby = addMemberToLobby(
    lobby,
    { peerId: 'guest-1', name: 'Guest', avatarId: 'cat' },
    2000,
  ).lobby;

  // Host disconnects in waiting lobby at t=5000
  const disconnected = markMemberDisconnected(lobby, 'host-1', 5000);
  assert.equal(disconnected.members.length, 2);
  assert.equal(disconnected.hostId, 'host-1'); // Host NOT reassigned during grace
  assert.equal(disconnected.members[0].connected, false);
  assert.equal(disconnected.members[0].disconnectedAt, 5000);

  // Before 60s lobby grace expires, host stays in lobby
  const beforeExpiry = expireDisconnectedMembers(disconnected, 5000 + LOBBY_GRACE_MS - 1);
  assert.equal(beforeExpiry.expiredPeerIds.length, 0);
  assert.equal(beforeExpiry.lobby.hostId, 'host-1');
  assert.equal(beforeExpiry.lobby.members.length, 2);

  // Host reconnects within grace -> marked connected again, disconnectedAt cleared
  const rejoined = addMemberToLobby(
    beforeExpiry.lobby,
    { peerId: 'host-1', name: 'Host', avatarId: 'crown' },
    20_000,
  );
  assert.equal(rejoined.accepted, true);
  assert.equal(rejoined.rejoined, true);
  assert.equal(rejoined.lobby.members[0].connected, true);
  assert.equal(rejoined.lobby.members[0].disconnectedAt, undefined);

  // If host disconnects and grace expires -> removed and host transferred to connected guest
  const droppedAgain = markMemberDisconnected(rejoined.lobby, 'host-1', 30_000);
  const expired = expireDisconnectedMembers(droppedAgain, 30_000 + LOBBY_GRACE_MS);
  assert.deepEqual(expired.expiredPeerIds, ['host-1']);
  assert.equal(expired.hostChanged, true);
  assert.equal(expired.lobby.members.length, 1);
  assert.equal(expired.lobby.hostId, 'guest-1');
  assert.equal(expired.lobby.members[0].isHost, true);
});

test('returning member can rejoin mid-match, and expired seats convert to bots without stalling', () => {
  let lobby = createRoomLobby(
    'PLAY99',
    2,
    { peerId: 'host-1', name: 'Host', avatarId: 'fox' },
    { now: 0 },
  );
  lobby = addMemberToLobby(
    lobby,
    { peerId: 'guest-1', name: 'Maya', avatarId: 'cat' },
    1000,
  ).lobby;
  lobby = { ...lobby, status: 'playing' };

  let state = createInitialGameState(buildPlayersFromLobby(lobby, () => 0.25));

  // Unknown peer rejected during running match
  const stranger = addMemberToLobby(
    lobby,
    { peerId: 'stranger-9', name: 'Intruder', avatarId: 'bolt' },
    2000,
  );
  assert.equal(stranger.accepted, false);
  assert.equal(stranger.reason, 'match_started');

  // Guest disconnects mid-match
  lobby = markMemberDisconnected(lobby, 'guest-1', 10_000);
  state = syncPlayerConnectionInState(state, lobby);
  const guestWhileAway = state.players.find((p) => p.ownerPeerId === 'guest-1');
  assert.equal(guestWhileAway?.connected, false);

  // Existing member CAN rejoin mid-match before 90s playing grace expires
  const rejoinAttempt = addMemberToLobby(
    lobby,
    { peerId: 'guest-1', name: 'Maya', avatarId: 'cat' },
    10_000 + 30_000,
  );
  assert.equal(rejoinAttempt.accepted, true);
  assert.equal(rejoinAttempt.rejoined, true);
  state = syncPlayerConnectionInState(state, rejoinAttempt.lobby);
  assert.equal(state.players.find((p) => p.ownerPeerId === 'guest-1')?.connected, true);

  // If guest disconnects and stays away past 90s -> removed & seat converted to AI bot
  const dropped = markMemberDisconnected(rejoinAttempt.lobby, 'guest-1', 50_000);
  const stillHeld = expireDisconnectedMembers(dropped, 50_000 + PLAYING_GRACE_MS - 1);
  assert.equal(stillHeld.expiredPeerIds.length, 0);

  const expired = expireDisconnectedMembers(dropped, 50_000 + PLAYING_GRACE_MS);
  assert.deepEqual(expired.expiredPeerIds, ['guest-1']);

  const withBot = convertSeatsToBots(state, expired.expiredPeerIds);
  const formerGuest = withBot.players.find((p) => p.name === 'Maya');
  assert.ok(formerGuest);
  assert.equal(formerGuest.isBot, true);
  assert.equal(formerGuest.regionLabel, 'AI Bot');
  assert.equal(formerGuest.ownerPeerId, undefined);
  assert.equal(formerGuest.connected, true);
});

test('persists and clears optional seatToken in room session storage', () => {
  const map = new Map<string, string>();
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };

  saveRoomSession({ peerId: 'peer-a', roomCode: 'ab12cd', seatToken: 'tok_secret_123', savedAt: 1000 }, storage);
  const loaded = loadRoomSession(storage);
  assert.equal(loaded?.peerId, 'peer-a');
  assert.equal(loaded?.roomCode, 'AB12CD');
  assert.equal(loaded?.seatToken, 'tok_secret_123');

  saveRoomSession({ peerId: 'peer-a', roomCode: 'ZX99YY', savedAt: 2000 }, storage);
  const replaced = loadRoomSession(storage);
  assert.equal(replaced?.roomCode, 'ZX99YY');
  assert.equal(replaced?.seatToken, undefined);

  clearRoomSession(storage);
  assert.equal(loadRoomSession(storage), null);
});
