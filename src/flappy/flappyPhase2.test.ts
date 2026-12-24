import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInitialState } from './flappyEngine';
import { createEffectsState, resetEffectsTrail, stepEffects } from './flappyEffects';
import {
  applyLike2013,
  DEFAULT_SETTINGS,
  isClassicFair,
  parsePersistedData,
  resolveRenderQuality,
  sanitizeSettings,
} from './flappySettings';
import {
  emptyFlappyStatsStore,
  FLAPPY_STATS_STORAGE_KEY,
  loadReconciledFlappyData,
} from './flappyStats';

function statsStorage(best: number) {
  const store = emptyFlappyStatsStore();
  store.totals.bestClassicScore = best;
  const writes: string[] = [];
  return {
    writes,
    getItem: (key: string) => (key === FLAPPY_STATS_STORAGE_KEY ? JSON.stringify(store) : null),
    setItem: (key: string) => void writes.push(key),
  };
}

const local = (bestScore: number) => ({ bestScore, bestCustomScore: 3, settings: DEFAULT_SETTINGS });

test('Best takes the higher of local and synced, and never writes stats', () => {
  const synced = statsStorage(42);
  assert.equal(loadReconciledFlappyData(local(0), synced).bestScore, 42);
  assert.equal(loadReconciledFlappyData(local(77), synced).bestScore, 77);
  assert.equal(loadReconciledFlappyData(local(12), statsStorage(0)).bestScore, 12);
  assert.equal(synced.writes.length, 0);
});

test('Play it like 2013 sets the classic experience and only returns settings', () => {
  const custom = sanitizeSettings({
    graphicsQuality: 'xhigh', weather: 'storm', muted: true, gameSpeed: 1.5,
    godMode: true, skyTheme: 'auto', screenShake: true, vibration: false,
  });
  const next = applyLike2013(custom);
  assert.equal(next.graphicsQuality, 'classic');
  assert.equal(next.weather, 'clear');
  assert.equal(next.muted, false);
  assert.equal(next.skyTheme, 'day');
  assert.equal(next.birdColor, 'random');
  assert.equal(next.screenShake, true);
  assert.equal(next.vibration, false);
  assert.ok(isClassicFair(next));
  assert.deepEqual(Object.keys(next).sort(), Object.keys(DEFAULT_SETTINGS).sort());
});

test('graphicsQuality persists and defaults to classic for older saves', () => {
  const load = (settings: object) => parsePersistedData(JSON.stringify({ bestScore: 1, settings })).settings;
  assert.equal(load({ weather: 'rain' }).graphicsQuality, 'classic');
  assert.equal(load({ graphicsQuality: 'ultra' }).graphicsQuality, 'classic');
  assert.equal(load({ graphicsQuality: 'high' }).graphicsQuality, 'high');
});

test('quality is locked once a round starts', () => {
  assert.equal(resolveRenderQuality('ready', 'xhigh', 'classic'), 'xhigh');
  for (const phase of ['playing', 'paused', 'gameover'] as const) {
    assert.equal(resolveRenderQuality(phase, 'xhigh', 'classic'), 'classic');
  }
});

test('fades and feathers follow quality and room size', () => {
  const state = createInitialState({});
  state.phase = 'playing';
  const run = (quality: 'classic' | 'high', crowded = false) => {
    const fx = createEffectsState();
    resetEffectsTrail(fx);
    state.score = 0;
    state.skyTheme = 'day';
    const step = () => stepEffects(fx, state, 'rain', 'none', 1 / 60, 1, { quality, crowded, autoSky: true });
    step();
    state.score = 1;
    state.skyTheme = 'night';
    step();
    return fx;
  };
  const high = run('high');
  assert.ok(high.skyBlend! > 0 && high.skyBlend! < 1);
  assert.ok(high.weatherAlpha < 1);
  assert.ok(high.feathers.length > 0);
  assert.equal(run('high', true).feathers.length, 0);
  const classic = run('classic');
  assert.equal(classic.skyBlend, 1);
  assert.equal(classic.weatherAlpha, 1);
  assert.equal(classic.feathers.length, 0);
});

test('every lightning strike shakes, in classic too', () => {
  const fx = createEffectsState();
  const state = createInitialState({});
  stepEffects(fx, state, 'storm', 'none', 1 / 60, 1);
  state.elapsed = fx.nextLightningAt;
  stepEffects(fx, state, 'storm', 'none', 1 / 60, 1);
  assert.ok(fx.quake > 0);
  assert.ok(fx.bolt.length > 1);
});
