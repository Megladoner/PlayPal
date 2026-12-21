import {
  BIRD_HEIGHT,
  BIRD_HITBOX_INSET_X,
  BIRD_HITBOX_INSET_Y,
  BIRD_READY_Y,
  BIRD_WIDTH,
  BIRD_X,
  DEFAULT_STORAGE,
  FIXED_DT,
  FLAP_VELOCITY,
  GRAVITY,
  GROUND_Y,
  MAX_FALL_SPEED,
  PIPE_GAP,
  PIPE_MAX_GAP_TOP,
  PIPE_MIN_GAP_TOP,
  PIPE_SPACING,
  PIPE_START_OFFSET,
  PIPE_WIDTH,
  RESTART_LOCKOUT_SECONDS,
  SCROLL_SPEED,
  STORAGE_KEY,
  WORLD_WIDTH,
  type BirdColor,
  type BirdColorChoice,
  type FlappyEvent,
  type FlappyState,
  type FlappyStorageData,
  type MedalTier,
  type Pipe,
  type SkyTheme,
} from './flappyTypes';

const BIRD_COLORS: BirdColor[] = ['yellow', 'blue', 'red'];

export function resolveBirdColor(
  choice: BirdColorChoice,
  rng: () => number = Math.random,
): BirdColor {
  if (choice !== 'random') return choice;
  const idx = Math.floor(rng() * BIRD_COLORS.length) % BIRD_COLORS.length;
  return BIRD_COLORS[idx] ?? 'yellow';
}

export function getMedalForScore(score: number): MedalTier {
  if (score >= 40) return 'platinum';
  if (score >= 30) return 'gold';
  if (score >= 20) return 'silver';
  if (score >= 10) return 'bronze';
  return 'none';
}

export function loadFlappyStorage(): FlappyStorageData {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_STORAGE };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STORAGE };
    const parsed = JSON.parse(raw) as Partial<FlappyStorageData>;
    const bestScore =
      typeof parsed.bestScore === 'number' && Number.isFinite(parsed.bestScore) && parsed.bestScore >= 0
        ? Math.floor(parsed.bestScore)
        : 0;
    const birdColor: BirdColorChoice =
      parsed.birdColor === 'yellow' ||
      parsed.birdColor === 'blue' ||
      parsed.birdColor === 'red' ||
      parsed.birdColor === 'random'
        ? parsed.birdColor
        : 'yellow';
    const skyTheme: SkyTheme =
      parsed.skyTheme === 'day' || parsed.skyTheme === 'night' ? parsed.skyTheme : 'day';
    const muted = Boolean(parsed.muted);
    return { bestScore, birdColor, skyTheme, muted };
  } catch {
    return { ...DEFAULT_STORAGE };
  }
}

export function saveFlappyStorage(data: FlappyStorageData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function createInitialState(options: {
  bestScore?: number;
  birdColor?: BirdColor;
  skyTheme?: SkyTheme;
}): FlappyState {
  return {
    phase: 'ready',
    score: 0,
    bestScore: Math.max(0, Math.floor(options.bestScore ?? 0)),
    isNewBest: false,
    medal: 'none',
    birdColor: options.birdColor ?? 'yellow',
    skyTheme: options.skyTheme ?? 'day',
    birdX: BIRD_X,
    birdY: BIRD_READY_Y,
    birdVy: 0,
    birdRotation: 0,
    wingTime: 0,
    groundX: 0,
    pipes: [],
    nextPipeId: 1,
    elapsed: 0,
    flashAlpha: 0,
    shakeTime: 0,
    hitGround: false,
    deathTime: 0,
    cardProgress: 0,
  };
}

function randomGapTop(rng: () => number): number {
  return Math.floor(PIPE_MIN_GAP_TOP + rng() * (PIPE_MAX_GAP_TOP - PIPE_MIN_GAP_TOP + 1));
}

function spawnPipe(id: number, x: number, rng: () => number): Pipe {
  return {
    id,
    x,
    gapTop: randomGapTop(rng),
    passed: false,
  };
}

function getBirdBounds(state: FlappyState) {
  const halfW = BIRD_WIDTH / 2 - BIRD_HITBOX_INSET_X;
  const halfH = BIRD_HEIGHT / 2 - BIRD_HITBOX_INSET_Y;
  return {
    left: state.birdX - halfW,
    right: state.birdX + halfW,
    top: state.birdY - halfH,
    bottom: state.birdY + halfH,
  };
}

function checkPipeCollision(state: FlappyState): boolean {
  const bird = getBirdBounds(state);
  for (const pipe of state.pipes) {
    if (bird.right > pipe.x && bird.left < pipe.x + PIPE_WIDTH) {
      const gapBottom = pipe.gapTop + PIPE_GAP;
      if (bird.top < pipe.gapTop || bird.bottom > gapBottom) {
        return true;
      }
    }
  }
  return false;
}

function triggerGameOver(state: FlappyState, hitGround: boolean, events: FlappyEvent[]): void {
  state.phase = 'gameover';
  state.flashAlpha = 0.92;
  state.shakeTime = 0.22;
  state.deathTime = 0;
  state.cardProgress = 0;
  state.hitGround = hitGround;
  state.medal = getMedalForScore(state.score);
  if (state.score > state.bestScore) {
    state.bestScore = state.score;
    state.isNewBest = true;
  }
  events.push({ type: 'hit' });
  if (!hitGround) {
    // Classic 1.3 plays die shortly after pipe hit as bird starts tumbling
    events.push({ type: 'die' });
  }
}

export function triggerFlap(state: FlappyState, events: FlappyEvent[] = []): boolean {
  if (state.phase === 'ready') {
    state.phase = 'playing';
    state.birdVy = FLAP_VELOCITY;
    state.birdRotation = -0.44;
    state.wingTime = 0;
    events.push({ type: 'flap' });
    return true;
  }
  if (state.phase === 'playing') {
    state.birdVy = FLAP_VELOCITY;
    state.birdRotation = -0.44;
    events.push({ type: 'flap' });
    return true;
  }
  return false;
}

export function resetToReady(
  state: FlappyState,
  nextBirdColor: BirdColor,
  events: FlappyEvent[] = [],
): FlappyState {
  events.push({ type: 'swoosh' });
  return createInitialState({
    bestScore: state.bestScore,
    birdColor: nextBirdColor,
    skyTheme: state.skyTheme,
  });
}

export function togglePause(state: FlappyState): boolean {
  if (state.phase === 'playing') {
    state.phase = 'paused';
    return true;
  }
  if (state.phase === 'paused') {
    state.phase = 'playing';
    return true;
  }
  return false;
}

export function canRestartFromGameOver(state: FlappyState): boolean {
  return state.phase === 'gameover' && state.deathTime >= RESTART_LOCKOUT_SECONDS;
}

/**
 * Returns the bird wing frame index (0 = up, 1 = mid, 2 = down) for crisp animation.
 */
export function getWingFrameIndex(state: FlappyState): 0 | 1 | 2 {
  if (state.phase === 'gameover') {
    return 1;
  }
  if (state.phase === 'playing' && state.birdVy > 220) {
    return 1;
  }
  const cycle: Array<0 | 1 | 2> = [0, 1, 2, 1];
  const speed = state.phase === 'ready' ? 7 : 12;
  const idx = Math.floor(state.wingTime * speed) % cycle.length;
  return cycle[idx] ?? 1;
}

/**
 * Advances the simulation by one fixed 60 Hz step (`FIXED_DT`).
 */
export function stepFlappyState(
  state: FlappyState,
  dt: number = FIXED_DT,
  rng: () => number = Math.random,
): FlappyEvent[] {
  const events: FlappyEvent[] = [];

  if (state.phase === 'paused') {
    return events;
  }

  state.elapsed += dt;
  state.flashAlpha = Math.max(0, state.flashAlpha - dt * 3.8);
  state.shakeTime = Math.max(0, state.shakeTime - dt);

  if (state.phase === 'ready') {
    state.groundX = (state.groundX + SCROLL_SPEED * dt) % 24;
    state.wingTime += dt;
    state.birdY = BIRD_READY_Y + Math.sin(state.elapsed * 5.2) * 5;
    state.birdRotation = 0;
    return events;
  }

  if (state.phase === 'playing') {
    state.groundX = (state.groundX + SCROLL_SPEED * dt) % 24;
    state.wingTime += dt;

    // Bird vertical physics
    state.birdVy = Math.min(MAX_FALL_SPEED, state.birdVy + GRAVITY * dt);
    state.birdY += state.birdVy * dt;

    // Prevent flying above the screen to skip pipes
    const minY = -12;
    if (state.birdY < minY) {
      state.birdY = minY;
      if (state.birdVy < 0) state.birdVy = 0;
    }

    // Classic Flappy Bird rotation curve: quick nose-up, smooth dive toward +90 deg
    if (state.birdVy < 80) {
      const target = -0.44;
      state.birdRotation += (target - state.birdRotation) * Math.min(1, dt * 18);
    } else {
      const t = Math.min(1, (state.birdVy - 80) / (MAX_FALL_SPEED - 80));
      const target = -0.44 + t * (Math.PI / 2 + 0.44);
      state.birdRotation += (target - state.birdRotation) * Math.min(1, dt * 10);
    }

    // Pipe spawning
    if (state.pipes.length === 0) {
      state.pipes.push(spawnPipe(state.nextPipeId++, WORLD_WIDTH + PIPE_START_OFFSET, rng));
    } else {
      const last = state.pipes[state.pipes.length - 1];
      if (last && last.x <= WORLD_WIDTH - PIPE_SPACING) {
        state.pipes.push(spawnPipe(state.nextPipeId++, last.x + PIPE_SPACING, rng));
      }
    }

    // Move pipes & score single point when bird center passes pipe center
    for (const pipe of state.pipes) {
      pipe.x -= SCROLL_SPEED * dt;
      if (!pipe.passed && pipe.x + PIPE_WIDTH / 2 < state.birdX) {
        pipe.passed = true;
        state.score += 1;
        events.push({ type: 'point', score: state.score });
      }
    }

    // Prune off-screen pipes
    if (state.pipes.length > 0 && state.pipes[0].x + PIPE_WIDTH < -16) {
      state.pipes.shift();
    }

    // Ground collision
    const birdBottom = state.birdY + BIRD_HEIGHT / 2 - BIRD_HITBOX_INSET_Y;
    if (birdBottom >= GROUND_Y) {
      state.birdY = GROUND_Y - (BIRD_HEIGHT / 2 - BIRD_HITBOX_INSET_Y);
      state.birdVy = 0;
      state.birdRotation = Math.PI / 2;
      triggerGameOver(state, true, events);
      return events;
    }

    // Pipe collision
    if (checkPipeCollision(state)) {
      state.birdVy = Math.max(state.birdVy, 0);
      triggerGameOver(state, false, events);
      return events;
    }

    return events;
  }

  // phase === 'gameover': bird tumbles to the ground, score card slides up
  state.deathTime += dt;
  const maxCardDelay = 0.25;
  if (state.deathTime >= maxCardDelay) {
    state.cardProgress = Math.min(1, (state.deathTime - maxCardDelay) / 0.34);
  }

  if (!state.hitGround) {
    state.birdVy = Math.min(MAX_FALL_SPEED + 80, state.birdVy + GRAVITY * 1.15 * dt);
    state.birdY += state.birdVy * dt;
    state.birdRotation = Math.min(Math.PI / 2, state.birdRotation + dt * 7.2);
    const birdBottom = state.birdY + BIRD_HEIGHT / 2 - BIRD_HITBOX_INSET_Y;
    if (birdBottom >= GROUND_Y) {
      state.birdY = GROUND_Y - (BIRD_HEIGHT / 2 - BIRD_HITBOX_INSET_Y);
      state.birdVy = 0;
      state.birdRotation = Math.PI / 2;
      state.hitGround = true;
    }
  }

  return events;
}
