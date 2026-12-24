import { getBirdBounds } from './flappyEngine';
import type { BirdTrail, WeatherType } from './flappySettings';
import {
  GROUND_Y,
  PIPE_HEIGHT,
  PIPE_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type FlappyState,
} from './flappyTypes';

interface WeatherParticle {
  x: number;
  y: number;
  speed: number;
  size: number;
  drift: number;
  phase: number;
}

interface TrailParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: BirdTrail;
}

interface Feather {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface StepEffectsOptions {
  /** High/XHigh: fade sky and weather, and emit feathers. */
  quality?: 'classic' | 'high' | 'xhigh';
  /** Large Bird Royale rooms: drop the heavy effects. */
  crowded?: boolean;
  autoSky?: boolean;
}

export interface FlappyEffectsState {
  /** 0 = day, 1 = night. null snaps to the current sky on the next step. */
  skyBlend: number | null;
  weatherAlpha: number;
  quake: number;
  bolt: Array<[number, number]>;
  feathers: Feather[];
  lastVy: number;
  lastScore: number;
  lastPhase: FlappyState['phase'];

  weather: WeatherType;
  particles: WeatherParticle[];
  lightningAlpha: number;
  nextLightningAt: number;
  trail: TrailParticle[];
  trailSpawnTimer: number;
  rainbowHue: number;
  fps: number;
  fpsSamples: number;
  fpsElapsed: number;
}

const RAINBOW_COLORS = ['#ff4d4f', '#ffa940', '#ffec3d', '#52c41a', '#1890ff', '#9254de'];

export function createEffectsState(): FlappyEffectsState {
  return {
    skyBlend: null,
    weatherAlpha: 1,
    quake: 0,
    bolt: [],
    feathers: [],
    lastVy: 0,
    lastScore: 0,
    lastPhase: 'ready',
    weather: 'clear',
    particles: [],
    lightningAlpha: 0,
    nextLightningAt: 4.5,
    trail: [],
    trailSpawnTimer: 0,
    rainbowHue: 0,
    fps: 60,
    fpsSamples: 0,
    fpsElapsed: 0,
  };
}

function seedWeatherParticles(weather: WeatherType): WeatherParticle[] {
  if (weather === 'clear') return [];
  const count = weather === 'storm' ? 70 : weather === 'rain' ? 46 : 38;
  return Array.from({ length: count }, () => ({
    x: Math.random() * (WORLD_WIDTH + 40) - 20,
    y: Math.random() * GROUND_Y,
    speed:
      weather === 'snow'
        ? 24 + Math.random() * 28
        : weather === 'storm'
          ? 270 + Math.random() * 110
          : 210 + Math.random() * 80,
    size: weather === 'snow' ? (Math.random() > 0.5 ? 2 : 3) : weather === 'storm' ? 11 : 8,
    drift: weather === 'snow' ? (Math.random() - 0.5) * 20 : weather === 'storm' ? -72 : -44,
    phase: Math.random() * Math.PI * 2,
  }));
}

export function resetEffectsTrail(effects: FlappyEffectsState): void {
  effects.trail = [];
  effects.trailSpawnTimer = 0;
  effects.feathers = [];
  effects.skyBlend = null;
  effects.quake = 0;
  effects.lightningAlpha = 0;
  effects.bolt = [];
  effects.nextLightningAt = 3 + Math.random() * 4;
  effects.lastVy = 0;
  effects.lastScore = 0;
  effects.lastPhase = 'ready';
}

function makeBolt(): Array<[number, number]> {
  const points: Array<[number, number]> = [[40 + Math.random() * 208, 0]];
  const bottom = 140 + Math.random() * 130;
  while (points[points.length - 1]![1] < bottom) {
    const [x, y] = points[points.length - 1]!;
    points.push([x + (Math.random() - 0.5) * 36, y + 18 + Math.random() * 16]);
  }
  return points;
}

function burst(effects: FlappyEffectsState, x: number, y: number, count: number, color: string): void {
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const cap = coarse ? 24 : 48;
  for (let i = 0; i < count; i += 1) {
    effects.feathers.push({
      x,
      y,
      vx: (Math.random() - 0.7) * 90,
      vy: (Math.random() - 0.5) * 90,
      life: 0,
      maxLife: 0.35 + Math.random() * 0.3,
      color: i % 2 === 0 ? color : '#ffffff',
    });
  }
  if (effects.feathers.length > cap) effects.feathers.splice(0, effects.feathers.length - cap);
}

function stepFeathers(effects: FlappyEffectsState, state: FlappyState, dt: number, enabled: boolean): void {
  if (!enabled) {
    effects.feathers = [];
  } else {
    const color = state.birdColor === 'blue' ? '#4bb8f0' : state.birdColor === 'red' ? '#eb5244' : '#f8d238';
    // Gravity only ever raises vy, so a drop during play is a flap.
    if (state.phase === 'playing' && state.birdVy < effects.lastVy - 0.5) {
      burst(effects, state.birdX - 8, state.birdY + 4, 3, color);
    }
    if (state.score > effects.lastScore) burst(effects, state.birdX, state.birdY, 8, '#ffe96a');
    if (state.phase === 'gameover' && effects.lastPhase === 'playing') {
      burst(effects, state.birdX, state.birdY, 18, color);
    }
    for (const f of effects.feathers) {
      f.life += dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy += 140 * dt;
    }
    effects.feathers = effects.feathers.filter((f) => f.life < f.maxLife);
  }
  effects.lastVy = state.birdVy;
  effects.lastScore = state.score;
  effects.lastPhase = state.phase;
}

export function recordFpsSample(effects: FlappyEffectsState, rawDt: number): void {
  if (rawDt <= 0 || rawDt > 0.5) return;
  effects.fpsSamples += 1;
  effects.fpsElapsed += rawDt;
  if (effects.fpsElapsed >= 0.4) {
    effects.fps = Math.round(effects.fpsSamples / effects.fpsElapsed);
    effects.fpsSamples = 0;
    effects.fpsElapsed = 0;
  }
}

export function stepEffects(
  effects: FlappyEffectsState,
  state: FlappyState,
  weather: WeatherType,
  trailKind: BirdTrail,
  dt: number,
  speedMultiplier: number,
  { quality = 'classic', crowded = false, autoSky = false }: StepEffectsOptions = {},
): void {
  const smooth = quality !== 'classic';

  // Fade the old weather out before swapping, then fade the new one in (runs while paused too).
  if (effects.weather !== weather) {
    if (smooth && effects.weather !== 'clear' && effects.weatherAlpha > 0) {
      effects.weatherAlpha = Math.max(0, effects.weatherAlpha - dt / 0.6);
    } else {
      effects.weather = weather;
      effects.particles = seedWeatherParticles(weather);
      effects.weatherAlpha = smooth ? 0 : 1;
      effects.lightningAlpha = 0;
      effects.nextLightningAt = state.elapsed + 3 + Math.random() * 4;
    }
  } else {
    effects.weatherAlpha = smooth ? Math.min(1, effects.weatherAlpha + dt / 0.9) : 1;
  }

  const night = state.skyTheme === 'night' ? 1 : 0;
  if (effects.skyBlend === null || !smooth || !autoSky) {
    effects.skyBlend = night;
  } else {
    const step = dt / 2.5;
    effects.skyBlend = night > effects.skyBlend
      ? Math.min(night, effects.skyBlend + step)
      : Math.max(night, effects.skyBlend - step);
  }

  if (state.phase === 'paused') return;

  stepFeathers(effects, state, dt, smooth && !crowded);
  effects.quake = Math.max(0, effects.quake - dt);

  // Update weather particles
  for (const p of effects.particles) {
    if (weather === 'snow') {
      p.y += p.speed * dt;
      p.x += (p.drift + Math.sin(state.elapsed * 2 + p.phase) * 14) * dt;
    } else {
      p.y += p.speed * dt;
      p.x += p.drift * dt;
    }

    if (p.y > GROUND_Y) {
      p.y = -8 - Math.random() * 16;
      p.x = Math.random() * (WORLD_WIDTH + 60) - 10;
    }
    if (p.x < -30) p.x += WORLD_WIDTH + 60;
    if (p.x > WORLD_WIDTH + 30) p.x -= WORLD_WIDTH + 60;
  }

  // Subtle lightning flash on Storm
  if (weather === 'storm') {
    effects.lightningAlpha = Math.max(0, effects.lightningAlpha - dt * 3.2);
    if (state.elapsed >= effects.nextLightningAt) {
      effects.lightningAlpha = 0.46 + Math.random() * 0.14;
      effects.quake = 0.18;
      effects.bolt = makeBolt();
      effects.nextLightningAt = state.elapsed + 3.5 + Math.random() * 5.5;
    }
  } else {
    effects.lightningAlpha = 0;
  }

  // Update bird trail particles
  if (trailKind === 'none') {
    if (effects.trail.length > 0) effects.trail = [];
    return;
  }

  for (let i = effects.trail.length - 1; i >= 0; i--) {
    const t = effects.trail[i];
    t.life += dt;
    t.x += t.vx * dt;
    t.y += t.vy * dt;
    if (t.life >= t.maxLife) {
      effects.trail.splice(i, 1);
    }
  }

  if (state.phase === 'playing') {
    effects.trailSpawnTimer += dt;
    const interval = trailKind === 'ghost' ? 0.065 : 0.032;
    if (effects.trailSpawnTimer >= interval) {
      effects.trailSpawnTimer = 0;
      const scrollVx = -120 * speedMultiplier;
      if (trailKind === 'sparkle') {
        effects.trail.push({
          x: state.birdX - 8 * state.birdScale,
          y: state.birdY + (Math.random() - 0.5) * 10 * state.birdScale,
          vx: scrollVx * 0.75,
          vy: (Math.random() - 0.5) * 18,
          life: 0,
          maxLife: 0.42,
          size: Math.random() > 0.45 ? 3 : 2,
          color: Math.random() > 0.4 ? '#ffe96a' : '#ffffff',
          kind: 'sparkle',
        });
      } else if (trailKind === 'rainbow') {
        const color = RAINBOW_COLORS[effects.rainbowHue % RAINBOW_COLORS.length];
        effects.rainbowHue += 1;
        effects.trail.push({
          x: state.birdX - 10 * state.birdScale,
          y: state.birdY,
          vx: scrollVx,
          vy: 0,
          life: 0,
          maxLife: 0.45,
          size: Math.max(4, Math.round(6 * state.birdScale)),
          color,
          kind: 'rainbow',
        });
      } else if (trailKind === 'ghost') {
        effects.trail.push({
          x: state.birdX,
          y: state.birdY,
          vx: scrollVx * 0.85,
          vy: 0,
          life: 0,
          maxLife: 0.34,
          size: Math.max(6, Math.round(10 * state.birdScale)),
          color: '#ffffff',
          kind: 'ghost',
        });
      }
      if (effects.trail.length > 48) {
        effects.trail.splice(0, effects.trail.length - 48);
      }
    }
  }
}

export function drawBirdTrail(
  ctx: CanvasRenderingContext2D,
  effects: FlappyEffectsState,
  state: FlappyState,
): void {
  if (effects.trail.length === 0) return;

  const ghostFill =
    state.birdColor === 'blue'
      ? '#4bb8f0'
      : state.birdColor === 'red'
        ? '#eb5244'
        : '#f8d238';

  ctx.save();
  for (const t of effects.trail) {
    const alpha = Math.max(0, 1 - t.life / t.maxLife);
    if (t.kind === 'sparkle') {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = t.color;
      const x = Math.round(t.x);
      const y = Math.round(t.y);
      const s = t.size;
      ctx.fillRect(x - s, y, s * 2 + 1, 1);
      ctx.fillRect(x, y - s, 1, s * 2 + 1);
    } else if (t.kind === 'rainbow') {
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillStyle = t.color;
      const h = t.size;
      ctx.fillRect(Math.round(t.x - 3), Math.round(t.y - h / 2), 6, h);
    } else if (t.kind === 'ghost') {
      ctx.globalAlpha = alpha * 0.35;
      ctx.fillStyle = ghostFill;
      ctx.beginPath();
      ctx.ellipse(
        Math.round(t.x),
        Math.round(t.y),
        t.size * 1.1,
        t.size * 0.78,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawWeatherEffects(
  ctx: CanvasRenderingContext2D,
  effects: FlappyEffectsState,
): void {
  if (effects.weather === 'clear' || effects.particles.length === 0) return;

  ctx.save();
  ctx.globalAlpha = effects.weatherAlpha;
  if (effects.weather === 'storm') {
    ctx.fillStyle = 'rgba(10, 22, 40, 0.22)';
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  }

  if (effects.weather === 'snow') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    for (const p of effects.particles) {
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
  } else {
    ctx.strokeStyle =
      effects.weather === 'storm' ? 'rgba(186, 230, 253, 0.72)' : 'rgba(224, 242, 254, 0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const dx = effects.weather === 'storm' ? -2.8 : -1.6;
    for (const p of effects.particles) {
      ctx.moveTo(Math.round(p.x), Math.round(p.y));
      ctx.lineTo(Math.round(p.x + dx), Math.round(p.y + p.size));
    }
    ctx.stroke();
  }

  if (effects.lightningAlpha > 0.12 && effects.bolt.length > 1) {
    ctx.beginPath();
    for (const [x, y] of effects.bolt) ctx.lineTo(x, y);
    ctx.lineJoin = 'miter';
    ctx.strokeStyle = 'rgba(147, 197, 253, 0.55)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  if (effects.lightningAlpha > 0.01) {
    ctx.fillStyle = `rgba(240, 249, 255, ${effects.lightningAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  }
  ctx.restore();
}

export function drawFeathers(ctx: CanvasRenderingContext2D, effects: FlappyEffectsState): void {
  if (effects.feathers.length === 0) return;
  ctx.save();
  for (const f of effects.feathers) {
    ctx.globalAlpha = Math.max(0, 1 - f.life / f.maxLife);
    ctx.fillStyle = f.color;
    ctx.fillRect(Math.round(f.x), Math.round(f.y), 3, 2);
  }
  ctx.restore();
}

export function drawHitboxOverlay(
  ctx: CanvasRenderingContext2D,
  state: FlappyState,
): void {
  ctx.save();
  ctx.lineWidth = 1.5;

  // Pipe collision rectangles
  ctx.strokeStyle = '#ff3b30';
  ctx.fillStyle = 'rgba(255, 59, 48, 0.12)';
  for (const pipe of state.pipes) {
    const px = Math.round(pipe.x);
    const topY = Math.round(pipe.gapTop - PIPE_HEIGHT);
    const botY = Math.round(pipe.gapTop + pipe.gapSize);
    ctx.fillRect(px, topY, PIPE_WIDTH, PIPE_HEIGHT);
    ctx.strokeRect(px + 0.5, topY + 0.5, PIPE_WIDTH - 1, PIPE_HEIGHT - 1);
    ctx.fillRect(px, botY, PIPE_WIDTH, PIPE_HEIGHT);
    ctx.strokeRect(px + 0.5, botY + 0.5, PIPE_WIDTH - 1, PIPE_HEIGHT - 1);
  }

  // Ground line
  ctx.strokeStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y + 0.5);
  ctx.lineTo(WORLD_WIDTH, GROUND_Y + 0.5);
  ctx.stroke();

  // Bird exact collision box
  const b = getBirdBounds(state);
  ctx.fillStyle = 'rgba(34, 197, 94, 0.2)';
  ctx.strokeStyle = '#22c55e';
  ctx.fillRect(b.left, b.top, b.right - b.left, b.bottom - b.top);
  ctx.strokeRect(b.left + 0.5, b.top + 0.5, b.right - b.left - 1, b.bottom - b.top - 1);
  ctx.restore();
}

export function drawFpsCounter(
  ctx: CanvasRenderingContext2D,
  fps: number,
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(5, 38, 84, 0.72)';
  ctx.fillRect(6, 6, 48, 16);
  ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = fps >= 50 ? '#6ee7b7' : '#fcd34d';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(`FPS ${Math.min(999, Math.max(0, fps))}`, 10, 14);
  ctx.restore();
}
