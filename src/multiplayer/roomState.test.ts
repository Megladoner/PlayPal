import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addMemberToLobby,
  buildPlayersFromLobby,
  canHostStartLobby,
  createRoomLobby,
  isPlayersTurnInRoom,
  removeMemberFromLobby,
  updateLobbyFillWithBots,
  updateLobbyMaxPlayers,
} from './roomState';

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
