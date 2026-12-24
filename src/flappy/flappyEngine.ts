import {
  DEFAULT_SETTINGS,
  getPhysicsConfig,
  isClassicFair,
  resolveEffectiveSky,
  type FlappySettings,
} from './flappySettings';
import {
  BIRD_HEIGHT,
  BIRD_HITBOX_INSET_X,
  BIRD_HITBOX_INSET_Y,
  BIRD_READY_Y,
  BIRD_WIDTH,
  BIRD_X,
  GROUND_Y,
  PIPE_MIN_GAP_TOP,
  PIPE_SPACING,
  PIPE_START_OFFSET,
  PIPE_WIDTH,
  RESTART_LOCKOUT_SECONDS,
  SCROLL_SPEED,
  WORLD_WIDTH,
  FIXED_DT,
  type BirdColor,
  type BirdColorChoice,
  type FlappyEvent,
  type FlappyState,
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

export function createInitialState(options: {
  bestScore?: number;
  bestCustomScore?: number;
  birdColor?: BirdColor;
  skyTheme?: SkyTheme;
  settings?: FlappySettings;
}): FlappyState {
  const settings = options.settings ?? DEFAULT_SETTINGS;
  const phys = getPhysicsConfig(settings);
  const effectiveSky = options.skyTheme ?? resolveEffectiveSky(settings.skyTheme, 0);

  return {
    phase: 'ready',
    score: 0,
    bestScore: Math.max(0, Math.floor(options.bestScore ?? 0)),
    bestCustomScore: Math.max(0, Math.floor(options.bestCustomScore ?? 0)),
    isFairRun: isClassicFair(settings),
    isNewBest: false,
    medal: 'none',
    birdColor: options.birdColor ?? 'yellow',
    skyTheme: effectiveSky,
    birdScale: phys.birdScale,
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
    godCooldown: 0,
    hitGround: false,
    deathTime: 0,
    cardProgress: 0,
  };
}

function randomGapTop(maxGapTop: number, rng: () => number): number {
  const safeMax = Math.max(PIPE_MIN_GAP_TOP, maxGapTop);
  return Math.floor(PIPE_MIN_GAP_TOP + rng() * (safeMax - PIPE_MIN_GAP_TOP + 1));
}

/** Optional online-room course overrides. Both must be pure so every device builds the same course. */
export interface CourseRules {
  speedAt(score: number): number;
  gapAt(pipeId: number): number;
}

function spawnPipe(
  id: number,
  x: number,
  settings: FlappySettings,
  rng: () => number,
  rules?: CourseRules,
): Pipe {
  const phys = getPhysicsConfig(settings);
  const gapSize = rules ? rules.gapAt(id) : phys.pipeGapPx;
  const baseGapTop = randomGapTop(GROUND_Y - gapSize - 56, rng);
  return {
    id,
    x,
    gapTop: baseGapTop,
    baseGapTop,
    gapSize,
    movePhase: rng() * Math.PI * 2,
    moveAmp: settings.movingPipes ? 26 + rng() * 18 : 0,
    moveSpeed: settings.movingPipes ? 1.55 + rng() * 0.7 : 0,
    passed: false,
  };
}

export function getBirdBounds(state: FlappyState) {
  const scale = state.birdScale || 1;
  const halfW = (BIRD_WIDTH / 2 - BIRD_HITBOX_INSET_X) * scale;
  const halfH = (BIRD_HEIGHT / 2 - BIRD_HITBOX_INSET_Y) * scale;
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
      const gapBottom = pipe.gapTop + pipe.gapSize;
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

  if (state.isFairRun) {
    state.medal = getMedalForScore(state.score);
    if (state.score >= 10 && state.score > state.bestScore) {
      state.bestScore = state.score;
      state.isNewBest = true;
    } else {
      state.isNewBest = false;
    }
  } else {
    state.medal = 'none';
    state.isNewBest = false;
    if (state.score >= 10 && state.score > state.bestCustomScore) {
      state.bestCustomScore = state.score;
    }
  }

  events.push({ type: 'hit' });
  if (!hitGround) {
    events.push({ type: 'die' });
  }
}

export function syncSettingsIntoState(state: FlappyState, settings: FlappySettings): void {
  const phys = getPhysicsConfig(settings);
  state.birdScale = phys.birdScale;
  state.skyTheme = resolveEffectiveSky(settings.skyTheme, state.score);

  if (state.phase === 'ready') {
    state.isFairRun = isClassicFair(settings);
  } else if (!isClassicFair(settings)) {
    // Changing to any non-classic gameplay/fun setting mid-run immediately flags it Custom
    state.isFairRun = false;
  }
}

export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function triggerFlap(
  state: FlappyState,
  events: FlappyEvent[] = [],
  settings: FlappySettings = DEFAULT_SETTINGS,
): boolean {
  const phys = getPhysicsConfig(settings);
  if (state.phase === 'ready') {
    state.phase = 'playing';
    state.elapsed = 0;
    state.isFairRun = isClassicFair(settings);
    state.birdScale = phys.birdScale;
    state.birdVy = phys.flapVelocity;
    state.birdRotation = -0.44;
    state.wingTime = 0;
    events.push({ type: 'flap' });
    return true;
  }
  if (state.phase === 'playing') {
    state.birdVy = phys.flapVelocity;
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
  settings: FlappySettings = DEFAULT_SETTINGS,
): FlappyState {
  events.push({ type: 'swoosh' });
  return createInitialState({
    bestScore: state.bestScore,
    bestCustomScore: state.bestCustomScore,
    birdColor: nextBirdColor,
    settings,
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
  settings: FlappySettings = DEFAULT_SETTINGS,
  rules?: CourseRules,
): FlappyEvent[] {
  const events: FlappyEvent[] = [];

  if (state.phase === 'paused') {
    return events;
  }

  const phys = getPhysicsConfig(settings);
  const scrollSpeed = SCROLL_SPEED * (rules ? rules.speedAt(state.score) : phys.speedMultiplier);

  state.elapsed += dt;
  state.flashAlpha = Math.max(0, state.flashAlpha - dt * 3.8);
  state.shakeTime = Math.max(0, state.shakeTime - dt);
  state.godCooldown = Math.max(0, state.godCooldown - dt);
  state.birdScale = phys.birdScale;
  state.skyTheme = resolveEffectiveSky(settings.skyTheme, state.score);

  if (state.phase === 'ready') {
    state.isFairRun = isClassicFair(settings);
    state.groundX = (state.groundX + scrollSpeed * dt) % 24;
    state.wingTime += dt;
    state.birdY = BIRD_READY_Y + Math.sin(state.elapsed * 5.2) * 5;
    state.birdRotation = 0;
    return events;
  }

  if (state.phase === 'playing') {
    if (!isClassicFair(settings)) {
      state.isFairRun = false;
    }

    state.groundX = (state.groundX + scrollSpeed * dt) % 24;
    state.wingTime += dt;

    // Bird vertical physics scaled by selected gravity feel
    state.birdVy = Math.min(phys.maxFallSpeed, state.birdVy + phys.gravity * dt);
    state.birdY += state.birdVy * dt;

    const minY = -12;
    if (state.birdY < minY) {
      state.birdY = minY;
      if (state.birdVy < 0) state.birdVy = 0;
    }

    // Classic Flappy Bird rotation curve
    if (state.birdVy < 80) {
      const target = -0.44;
      state.birdRotation += (target - state.birdRotation) * Math.min(1, dt * 18);
    } else {
      const t = Math.min(1, (state.birdVy - 80) / Math.max(1, phys.maxFallSpeed - 80));
      const target = -0.44 + t * (Math.PI / 2 + 0.44);
      state.birdRotation += (target - state.birdRotation) * Math.min(1, dt * 10);
    }

    // Pipe spawning
    if (state.pipes.length === 0) {
      state.pipes.push(spawnPipe(state.nextPipeId++, WORLD_WIDTH + PIPE_START_OFFSET, settings, rng, rules));
    } else {
      const last = state.pipes[state.pipes.length - 1];
      if (last && last.x <= WORLD_WIDTH - PIPE_SPACING) {
        state.pipes.push(spawnPipe(state.nextPipeId++, last.x + PIPE_SPACING, settings, rng, rules));
      }
    }

    // Move pipes (horizontally and optionally vertically) & score once per pipe
    for (const pipe of state.pipes) {
      pipe.x -= scrollSpeed * dt;
      if (pipe.moveAmp > 0 && pipe.moveSpeed > 0) {
        const maxTop = Math.max(PIPE_MIN_GAP_TOP, GROUND_Y - pipe.gapSize - 56);
        const offset = Math.sin(state.elapsed * pipe.moveSpeed + pipe.movePhase) * pipe.moveAmp;
        pipe.gapTop = Math.max(PIPE_MIN_GAP_TOP, Math.min(maxTop, pipe.baseGapTop + offset));
      }
      if (!pipe.passed && pipe.x + PIPE_WIDTH / 2 < state.birdX) {
        pipe.passed = true;
        state.score += 1;
        state.skyTheme = resolveEffectiveSky(settings.skyTheme, state.score);
        events.push({ type: 'point', score: state.score });
      }
    }

    if (state.pipes.length > 0 && state.pipes[0].x + PIPE_WIDTH < -16) {
      state.pipes.shift();
    }

    // Ground collision
    const birdBottom = getBirdBounds(state).bottom;
    if (birdBottom >= GROUND_Y) {
      const halfH = (BIRD_HEIGHT / 2 - BIRD_HITBOX_INSET_Y) * state.birdScale;
      state.birdY = GROUND_Y - halfH;
      if (settings.godMode) {
        state.birdVy = phys.flapVelocity * 0.72;
        if (state.godCooldown <= 0) {
          state.godCooldown = 0.35;
          state.flashAlpha = 0.25;
          events.push({ type: 'god_hit' });
        }
      } else {
        state.birdVy = 0;
        state.birdRotation = Math.PI / 2;
        triggerGameOver(state, true, events);
        return events;
      }
    }

    // Pipe collision
    if (checkPipeCollision(state)) {
      if (settings.godMode) {
        if (state.godCooldown <= 0) {
          state.godCooldown = 0.4;
          state.flashAlpha = 0.28;
          state.shakeTime = settings.screenShake ? 0.1 : 0;
          events.push({ type: 'god_hit' });
        }
      } else {
        state.birdVy = Math.max(state.birdVy, 0);
        triggerGameOver(state, false, events);
        return events;
      }
    }

    return events;
  }

  // phase === 'gameover'
  state.deathTime += dt;
  const maxCardDelay = 0.25;
  if (state.deathTime >= maxCardDelay) {
    state.cardProgress = Math.min(1, (state.deathTime - maxCardDelay) / 0.34);
  }

  if (!state.hitGround) {
    state.birdVy = Math.min(phys.maxFallSpeed + 80, state.birdVy + phys.gravity * 1.15 * dt);
    state.birdY += state.birdVy * dt;
    state.birdRotation = Math.min(Math.PI / 2, state.birdRotation + dt * 7.2);
    const birdBottom = getBirdBounds(state).bottom;
    if (birdBottom >= GROUND_Y) {
      const halfH = (BIRD_HEIGHT / 2 - BIRD_HITBOX_INSET_Y) * state.birdScale;
      state.birdY = GROUND_Y - halfH;
      state.birdVy = 0;
      state.birdRotation = Math.PI / 2;
      state.hitGround = true;
    }
  }

  return events;
}
