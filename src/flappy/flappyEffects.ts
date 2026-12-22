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

export interface FlappyEffectsState {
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
): void {
  if (effects.weather !== weather) {
    effects.weather = weather;
    effects.particles = seedWeatherParticles(weather);
    effects.lightningAlpha = 0;
    effects.nextLightningAt = state.elapsed + 3 + Math.random() * 4;
  }

  if (state.phase === 'paused') return;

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
    effects.lightningAlpha = Math.max(0, effects.lightningAlpha - dt * 2.4);
    if (state.elapsed >= effects.nextLightningAt) {
      effects.lightningAlpha = 0.28 + Math.random() * 0.2;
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

  if (effects.lightningAlpha > 0.01) {
    ctx.fillStyle = `rgba(240, 249, 255, ${effects.lightningAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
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
