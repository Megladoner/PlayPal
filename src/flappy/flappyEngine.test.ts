import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canRestartFromGameOver,
  createInitialState,
  getMedalForScore,
  resolveBirdColor,
  stepFlappyState,
  syncSettingsIntoState,
  togglePause,
  triggerFlap,
} from './flappyEngine';
import {
  applyPreset,
  DEFAULT_SETTINGS,
  getActivePresetId,
  isClassicFair,
  parsePersistedData,
  resetSettingsToClassic,
  resolveEffectiveSky,
  sanitizeSettings,
} from './flappySettings';
import { FIXED_DT, GROUND_Y, PIPE_GAP, PIPE_WIDTH } from './flappyTypes';

test('ready state hovers bird and transitions to playing on flap', () => {
  const state = createInitialState({ bestScore: 5 });
  const initialY = state.birdY;
  stepFlappyState(state, FIXED_DT);
  assert.equal(state.phase, 'ready');
  assert.notEqual(state.birdY, initialY);

  const events: Array<{ type: string }> = [];
  assert.equal(triggerFlap(state, events as never), true);
  assert.equal(state.phase, 'playing');
  assert.equal(events[0]?.type, 'flap');
});

test('scores exactly one point per pipe passed', () => {
  const state = createInitialState({});
  triggerFlap(state);
  state.pipes = [
    {
      id: 1,
      x: state.birdX - PIPE_WIDTH / 2 + 1,
      gapTop: state.birdY - PIPE_GAP / 2,
      baseGapTop: state.birdY - PIPE_GAP / 2,
      gapSize: PIPE_GAP,
      movePhase: 0,
      moveAmp: 0,
      moveSpeed: 0,
      passed: false,
    },
  ];
  state.birdVy = 0;

  const ev1 = stepFlappyState(state, FIXED_DT);
  assert.equal(state.score, 1);
  assert.equal(ev1.filter((e) => e.type === 'point').length, 1);

  const ev2 = stepFlappyState(state, FIXED_DT);
  assert.equal(state.score, 1);
  assert.equal(ev2.filter((e) => e.type === 'point').length, 0);
});

test('pipe collision ends fair game, updates best score, and assigns medals', () => {
  const state = createInitialState({ bestScore: 9 });
  triggerFlap(state);
  state.score = 10;
  state.pipes = [
    {
      id: 1,
      x: state.birdX - 10,
      gapTop: state.birdY + 40,
      baseGapTop: state.birdY + 40,
      gapSize: PIPE_GAP,
      movePhase: 0,
      moveAmp: 0,
      moveSpeed: 0,
      passed: false,
    },
  ];

  const events = stepFlappyState(state, FIXED_DT);
  assert.equal(state.phase, 'gameover');
  assert.equal(state.isNewBest, true);
  assert.equal(state.bestScore, 10);
  assert.equal(state.medal, 'bronze');
  assert.ok(events.some((e) => e.type === 'hit'));
  assert.equal(canRestartFromGameOver(state), false);
});

test('ground collision stops bird at ground level and ignores scores below 10 for bestScore', () => {
  const state = createInitialState({});
  triggerFlap(state);
  state.score = 9;
  state.birdY = GROUND_Y - 2;
  state.birdVy = 200;

  const events = stepFlappyState(state, FIXED_DT);
  assert.equal(state.phase, 'gameover');
  assert.equal(state.hitGround, true);
  assert.equal(state.bestScore, 0);
  assert.equal(state.isNewBest, false);
  assert.ok(events.some((e) => e.type === 'hit'));
});

test('pause freezes simulation and resumes cleanly', () => {
  const state = createInitialState({});
  triggerFlap(state);
  assert.equal(togglePause(state), true);
  assert.equal(state.phase, 'paused');

  const y = state.birdY;
  stepFlappyState(state, FIXED_DT);
  assert.equal(state.birdY, y);

  assert.equal(togglePause(state), true);
  assert.equal(state.phase, 'playing');
});

test('medal tiers and random bird color resolve properly', () => {
  assert.equal(getMedalForScore(0), 'none');
  assert.equal(getMedalForScore(9), 'none');
  assert.equal(getMedalForScore(10), 'bronze');
  assert.equal(getMedalForScore(19), 'bronze');
  assert.equal(getMedalForScore(20), 'silver');
  assert.equal(getMedalForScore(30), 'gold');
  assert.equal(getMedalForScore(40), 'platinum');
  assert.equal(resolveBirdColor('blue'), 'blue');
  assert.equal(resolveBirdColor('random', () => 0.99), 'red');
});

test('isClassicFair keeps pure visual/audio/QoL changes fair and marks gameplay/fun changes custom', () => {
  assert.equal(isClassicFair(DEFAULT_SETTINGS), true);

  // All visual, audio, and QoL tweaks stay fair
  const visualOnly = {
    ...DEFAULT_SETTINGS,
    birdColor: 'red' as const,
    birdTrail: 'rainbow' as const,
    skyTheme: 'auto' as const,
    weather: 'storm' as const,
    pipeStyle: 'gold' as const,
    screenShake: false,
    showHitboxes: true,
    showFps: true,
    muted: true,
    vibration: false,
  };
  assert.equal(isClassicFair(visualOnly), true);

  // Every gameplay / fun modifier marks run Custom
  assert.equal(isClassicFair({ ...DEFAULT_SETTINGS, gameSpeed: 0.75 }), false);
  assert.equal(isClassicFair({ ...DEFAULT_SETTINGS, gameSpeed: 1.5 }), false);
  assert.equal(isClassicFair({ ...DEFAULT_SETTINGS, pipeGap: 'wide' }), false);
  assert.equal(isClassicFair({ ...DEFAULT_SETTINGS, gravityFeel: 'floaty' }), false);
  assert.equal(isClassicFair({ ...DEFAULT_SETTINGS, movingPipes: true }), false);
  assert.equal(isClassicFair({ ...DEFAULT_SETTINGS, birdSize: 'tiny' }), false);
  assert.equal(isClassicFair({ ...DEFAULT_SETTINGS, godMode: true }), false);
  assert.equal(isClassicFair({ ...DEFAULT_SETTINGS, drunkMode: true }), false);
  assert.equal(isClassicFair({ ...DEFAULT_SETTINGS, upsideDown: true }), false);
});

test('presets and Reset to Classic configure expected options', () => {
  const chill = applyPreset(DEFAULT_SETTINGS, 'chill');
  assert.equal(chill.gameSpeed, 0.75);
  assert.equal(chill.pipeGap, 'wide');
  assert.equal(chill.gravityFeel, 'floaty');
  assert.equal(isClassicFair(chill), false);
  assert.equal(getActivePresetId(chill), 'chill');

  const fast = applyPreset(chill, 'fast');
  assert.equal(fast.gameSpeed, 1.5);
  assert.equal(fast.gravityFeel, 'heavy');
  assert.equal(getActivePresetId(fast), 'fast');

  const chaos = applyPreset(fast, 'chaos');
  assert.equal(chaos.movingPipes, true);
  assert.equal(chaos.drunkMode, true);
  assert.equal(chaos.birdSize, 'tiny');
  assert.equal(chaos.pipeGap, 'tight');
  assert.equal(getActivePresetId(chaos), 'chaos');

  const reset = resetSettingsToClassic();
  assert.deepEqual(reset, DEFAULT_SETTINGS);
  assert.equal(isClassicFair(reset), true);
  assert.equal(getActivePresetId(reset), 'classic');
});

test('custom run protects Classic bestScore and updates bestCustomScore separately', () => {
  const customSettings = { ...DEFAULT_SETTINGS, pipeGap: 'wide' as const };
  const state = createInitialState({ bestScore: 12, bestCustomScore: 3, settings: customSettings });
  assert.equal(state.isFairRun, false);
  triggerFlap(state, [], customSettings);
  state.score = 25;
  state.pipes = [
    {
      id: 1,
      x: state.birdX - 10,
      gapTop: state.birdY + 40,
      baseGapTop: state.birdY + 40,
      gapSize: 122,
      movePhase: 0,
      moveAmp: 0,
      moveSpeed: 0,
      passed: false,
    },
  ];
  stepFlappyState(state, FIXED_DT, Math.random, customSettings);
  assert.equal(state.phase, 'gameover');
  assert.equal(state.bestScore, 12); // Classic protected!
  assert.equal(state.bestCustomScore, 25);
  assert.equal(state.medal, 'none');
  assert.equal(state.isNewBest, false);

  // Mid-run switch from classic to custom must also protect Classic bestScore
  const midRun = createInitialState({ bestScore: 5 });
  triggerFlap(midRun, [], DEFAULT_SETTINGS);
  assert.equal(midRun.isFairRun, true);
  syncSettingsIntoState(midRun, { ...DEFAULT_SETTINGS, godMode: true });
  assert.equal(midRun.isFairRun, false);
});

test('god mode survives pipe and ground collisions while still scoring', () => {
  const godSettings = { ...DEFAULT_SETTINGS, godMode: true };
  const state = createInitialState({ settings: godSettings });
  triggerFlap(state, [], godSettings);
  state.pipes = [
    {
      id: 1,
      x: state.birdX - PIPE_WIDTH / 2 + 1,
      gapTop: state.birdY + 40, // collides with top pipe
      baseGapTop: state.birdY + 40,
      gapSize: PIPE_GAP,
      movePhase: 0,
      moveAmp: 0,
      moveSpeed: 0,
      passed: false,
    },
  ];

  const events = stepFlappyState(state, FIXED_DT, Math.random, godSettings);
  assert.equal(state.phase, 'playing');
  assert.equal(state.score, 1);
  assert.ok(events.some((e) => e.type === 'god_hit'));

  state.birdY = GROUND_Y + 10;
  stepFlappyState(state, FIXED_DT, Math.random, godSettings);
  assert.equal(state.phase, 'playing');
});

test('sanitizeSettings and parsePersistedData handle corrupt data, clamping, and Step 1 migration', () => {
  assert.deepEqual(sanitizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(sanitizeSettings(['bad']), DEFAULT_SETTINGS);

  const clamped = sanitizeSettings({
    gameSpeed: 9.9,
    birdColor: 'purple',
    skyTheme: 'sunset',
    weather: 'tornado',
    pipeStyle: 'diamond',
    godMode: 'yes',
    movingPipes: true,
    birdSize: 'giant',
  });
  assert.equal(clamped.gameSpeed, 1.5);
  assert.equal(clamped.birdColor, 'yellow');
  assert.equal(clamped.skyTheme, 'day');
  assert.equal(clamped.weather, 'clear');
  assert.equal(clamped.pipeStyle, 'green');
  assert.equal(clamped.godMode, false);
  assert.equal(clamped.movingPipes, true);
  assert.equal(clamped.birdSize, 'giant');

  // Corrupt JSON returns safe defaults
  const corrupt = parsePersistedData('{not valid json');
  assert.equal(corrupt.bestScore, 0);
  assert.equal(corrupt.bestCustomScore, 0);
  assert.deepEqual(corrupt.settings, DEFAULT_SETTINGS);

  // Step 1 flat format migrates cleanly without losing bestScore
  const migrated = parsePersistedData(
    JSON.stringify({ bestScore: 37, birdColor: 'blue', skyTheme: 'night', muted: true }),
  );
  assert.equal(migrated.bestScore, 37);
  assert.equal(migrated.settings.birdColor, 'blue');
  assert.equal(migrated.settings.skyTheme, 'night');
  assert.equal(migrated.settings.muted, true);
  assert.equal(isClassicFair(migrated.settings), true);

  // Auto sky toggles every 10 points
  assert.equal(resolveEffectiveSky('auto', 0), 'day');
  assert.equal(resolveEffectiveSky('auto', 9), 'day');
  assert.equal(resolveEffectiveSky('auto', 10), 'night');
  assert.equal(resolveEffectiveSky('auto', 20), 'day');
});
