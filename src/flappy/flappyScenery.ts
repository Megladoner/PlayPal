// Canvas 2D extras for High / XHigh. Draws only; never reads or changes game physics.
import type { GraphicsQuality } from './flappySettings';
import { GROUND_Y, PIPE_HEIGHT, PIPE_WIDTH, WORLD_HEIGHT, WORLD_WIDTH } from './flappyTypes';

function cloud(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.ellipse(x, y, r * 1.7, r * 0.55, 0, 0, Math.PI * 2);
  ctx.ellipse(x - r * 0.5, y - r * 0.35, r * 0.7, r * 0.6, 0, 0, Math.PI * 2);
  ctx.ellipse(x + r * 0.45, y - r * 0.25, r * 0.55, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function drawSkyExtras(
  ctx: CanvasRenderingContext2D,
  quality: GraphicsQuality,
  night: number,
  time: number,
  crowded: boolean,
): void {
  const tint = (day: number[], dark: number[], alpha: number) =>
    `rgba(${day.map((c, i) => Math.round(c + (dark[i]! - c) * night)).join(', ')}, ${alpha})`;

  const horizon = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
  horizon.addColorStop(0, tint([30, 110, 190], [8, 10, 46], 0.28));
  horizon.addColorStop(0.55, tint([255, 255, 255], [40, 30, 90], 0));
  horizon.addColorStop(1, tint([255, 190, 120], [150, 90, 170], 0.34));
  ctx.fillStyle = horizon;
  ctx.fillRect(0, 0, WORLD_WIDTH, GROUND_Y);
  if (crowded) return;

  if (quality === 'xhigh') {
    const glow = ctx.createRadialGradient(228, 76, 4, 228, 76, 80);
    glow.addColorStop(0, tint([255, 244, 200], [200, 215, 255], 0.75));
    glow.addColorStop(1, tint([255, 244, 200], [200, 215, 255], 0));
    ctx.fillStyle = glow;
    ctx.fillRect(148, 0, 140, 156);
  }

  const layers = quality === 'xhigh' ? 3 : 2;
  const span = WORLD_WIDTH + 120;
  for (let layer = 0; layer < layers; layer += 1) {
    ctx.fillStyle = tint([255, 255, 255], [120, 140, 200], 0.14 + layer * 0.07);
    for (let i = 0; i < 3; i += 1) {
      const travel = i * (span / 3) + layer * 47 - time * (4 + layer * 5);
      const x = ((travel % span) + span) % span - 60;
      cloud(ctx, x, 70 + layer * 58 + (i % 2) * 22, 12 + layer * 5);
    }
  }
}

export function drawPipeShading(
  ctx: CanvasRenderingContext2D,
  x: number,
  gapTop: number,
  gapSize: number,
): void {
  const px = Math.round(x);
  for (const y of [Math.round(gapTop - PIPE_HEIGHT), Math.round(gapTop + gapSize)]) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fillRect(px + 7, y, 3, PIPE_HEIGHT);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.fillRect(px + PIPE_WIDTH - 12, y, 8, PIPE_HEIGHT);
  }
}

export function drawGroundDepth(ctx: CanvasRenderingContext2D): void {
  const shade = ctx.createLinearGradient(0, GROUND_Y + 20, 0, WORLD_HEIGHT);
  shade.addColorStop(0, 'rgba(70, 40, 20, 0)');
  shade.addColorStop(1, 'rgba(70, 40, 20, 0.35)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, GROUND_Y + 20, WORLD_WIDTH, WORLD_HEIGHT - GROUND_Y - 20);
}
