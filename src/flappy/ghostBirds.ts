import { drawBird, type FlappyAssets } from './flappyAssets';
import { BIRD_X } from './flappyTypes';
import type { FlappyBirdPreview, FlappyPlayerInfo } from './onlineProtocol';

export type GhostSample = FlappyBirdPreview & { at: number };
export type GhostMap = Map<string, GhostSample[]>;

/** Draw this far in the past so there are usually two samples to blend. */
const DELAY_MS = 120;

export function pushGhostSample(ghosts: GhostMap, id: string, preview: FlappyBirdPreview, at: number): void {
  const list = ghosts.get(id) ?? [];
  list.push({ ...preview, at });
  if (list.length > 6) list.shift();
  ghosts.set(id, list);
}

export function sampleGhost(list: GhostSample[], now: number): GhostSample | null {
  const target = now - DELAY_MS;
  const last = list[list.length - 1];
  if (!last || now - last.at > 1_500) return null;
  if (target >= last.at) {
    const dt = Math.min(0.1, (target - last.at) / 1000);
    return { ...last, y: last.alive ? last.y + last.vy * dt : last.y };
  }
  for (let i = list.length - 1; i > 0; i -= 1) {
    const a = list[i - 1]!;
    const b = list[i]!;
    if (target >= a.at) {
      const k = (target - a.at) / Math.max(1, b.at - a.at);
      return { ...b, y: a.y + (b.y - a.y) * k, angle: a.angle + (b.angle - a.angle) * k };
    }
  }
  return list[0]!;
}

/** One pass, no shadows or filters, so 20 birds stay smooth on phones. */
export function drawGhostBirds(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  ghosts: GhostMap,
  players: FlappyPlayerInfo[],
  options: { now: number; skipId: string; leaderId: string | null },
): void {
  const visible = players
    .filter((p) => p.id !== options.skipId)
    .map((player) => ({ player, sample: sampleGhost(ghosts.get(player.id) ?? [], options.now) }))
    .filter((g): g is { player: FlappyPlayerInfo; sample: GhostSample } => Boolean(g.sample?.alive))
    .sort((a, b) => b.sample.score - a.sample.score);
  const wing = (Math.floor(options.now / 90) % 3) as 0 | 1 | 2;

  ctx.save();
  for (let i = visible.length - 1; i >= 0; i -= 1) {
    const { player, sample } = visible[i]!;
    ctx.globalAlpha = player.id === options.leaderId ? 1 : 0.45;
    drawBird(ctx, assets, player.birdColor, BIRD_X, sample.y, sample.angle, wing, 1);
  }

  ctx.globalAlpha = 0.95;
  ctx.font = '600 9px Fredoka, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#052654';
  ctx.fillStyle = '#ffffff';
  const taken: number[] = [];
  for (const { player, sample } of visible) {
    const y = sample.y - 18;
    // Leaders get their label first; drop labels that would pile up.
    if (taken.some((other) => Math.abs(other - y) < 9)) continue;
    taken.push(y);
    const label = `${player.name.slice(0, 10)} ${sample.score}`;
    ctx.strokeText(label, BIRD_X, y);
    ctx.fillText(label, BIRD_X, y);
  }
  ctx.restore();
}
