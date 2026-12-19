import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createUserProfile,
  getLudoTotalPlayed,
  recordLudoMatchStats,
  sanitizeProfileName,
  updateUserProfile,
} from './profileStore';

test('createUserProfile initializes sanitized name, avatar, and empty Ludo stats', () => {
  const profile = createUserProfile(
    { name: '  Alice   B.  ', avatarType: 'preset', avatarId: 'fox' },
    1000,
  );
  assert.equal(profile.name, 'Alice B.');
  assert.equal(profile.avatarType, 'preset');
  assert.equal(profile.avatarId, 'fox');
  assert.equal(profile.customImageDataUrl, undefined);
  assert.equal(getLudoTotalPlayed(profile.stats.ludo), 0);
  assert.equal(profile.stats.ludo.vsAiPlayed, 0);
  assert.equal(profile.stats.ludo.roomPlayed, 0);
  assert.equal(profile.stats.ludo.localPlayed, 0);
});

test('createUserProfile rejects blank names and trims to 18 characters', () => {
  assert.throws(() =>
    createUserProfile({ name: '   ', avatarType: 'preset', avatarId: 'rose' }),
  );
  assert.equal(sanitizeProfileName('A'.repeat(30)).length, 18);
});

test('updateUserProfile supports switching between custom image and preset avatar', () => {
  const base = createUserProfile({ name: 'Sam', avatarType: 'preset', avatarId: 'explorer' }, 100);
  const withCustom = updateUserProfile(
    base,
    { avatarType: 'custom', customImageDataUrl: 'data:image/jpeg;base64,abc123' },
    200,
  );
  assert.equal(withCustom.avatarType, 'custom');
  assert.equal(withCustom.customImageDataUrl, 'data:image/jpeg;base64,abc123');
  assert.equal(withCustom.updatedAt, 200);

  const backToPreset = updateUserProfile(
    withCustom,
    { name: 'Sammy', avatarType: 'preset', avatarId: 'crown' },
    300,
  );
  assert.equal(backToPreset.name, 'Sammy');
  assert.equal(backToPreset.avatarType, 'preset');
  assert.equal(backToPreset.avatarId, 'crown');
  assert.equal(backToPreset.customImageDataUrl, undefined);
});

test('recordLudoMatchStats accurately increments per-mode counts, wins, captures, and sixes', () => {
  let profile = createUserProfile({ name: 'Jay', avatarType: 'preset', avatarId: 'star' });

  profile = recordLudoMatchStats(profile, {
    mode: 'computer',
    won: true,
    captures: 3,
    sixesRolled: 7,
  });
  profile = recordLudoMatchStats(profile, {
    mode: 'room',
    won: false,
    captures: 1,
    sixesRolled: 4,
  });
  profile = recordLudoMatchStats(profile, {
    mode: 'local',
    won: true,
    captures: 2,
    sixesRolled: 5,
  });

  assert.equal(profile.stats.ludo.vsAiPlayed, 1);
  assert.equal(profile.stats.ludo.roomPlayed, 1);
  assert.equal(profile.stats.ludo.localPlayed, 1);
  assert.equal(getLudoTotalPlayed(profile.stats.ludo), 3);
  assert.equal(profile.stats.ludo.wins, 2);
  assert.equal(profile.stats.ludo.captures, 6);
  assert.equal(profile.stats.ludo.sixesRolled, 16);
});
