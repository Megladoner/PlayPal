import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canRestartFromGameOver,
  createInitialState,
  getMedalForScore,
  resolveBirdColor,
  stepFlappyState,
  togglePause,
  triggerFlap,
} from './flappyEngine';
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

test('pipe collision ends game, updates best score, and assigns medals', () => {
  const state = createInitialState({ bestScore: 9 });
  triggerFlap(state);
  state.score = 10;
  state.pipes = [
    {
      id: 1,
      x: state.birdX - 10,
      gapTop: state.birdY + 40, // bird is above the gap -> hits upper pipe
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

test('ground collision stops bird at ground level', () => {
  const state = createInitialState({});
  triggerFlap(state);
  state.birdY = GROUND_Y - 2;
  state.birdVy = 200;

  const events = stepFlappyState(state, FIXED_DT);
  assert.equal(state.phase, 'gameover');
  assert.equal(state.hitGround, true);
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
