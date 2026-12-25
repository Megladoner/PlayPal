// Canvas drawing for the table and balls. View-only: never changes physics state.
import { CUSHIONS, POCKETS } from './poolPhysics';
import type { PoolTheme } from './poolThemes';
import { BALL_R, HEAD_STRING_X, TABLE_H, TABLE_W } from './poolTypes';

export const RAIL = 56;
export const OUTER_W = TABLE_W + RAIL * 2;
export const OUTER_H = TABLE_H + RAIL * 2;

const COLORS = ['#f6f1e3', '#f2bb13', '#1550b8', '#d32a22', '#5b2d91', '#ea6d14', '#12764a', '#7c1f28', '#161616'];
export const ballColor = (id: number) => COLORS[id > 8 ? id - 8 : id]!;

type Vec = [number, number, number];
export interface Orientation {
  axis: Vec; // stripe axis
  face: Vec; // where the number sits
  x: number;
  y: number;
}

/** Rotate by the distance rolled since the last frame. */
export function roll(o: Orientation, x: number, y: number): boolean {
  const dx = x - o.x;
  const dy = y - o.y;
  const d = Math.hypot(dx, dy);
  o.x = x;
  o.y = y;
  if (d < 0.01 || d > BALL_R * 6) return false; // re-spotted balls don't spin
  const k: Vec = [-dy / d, dx / d, 0];
  const cos = Math.cos(d / BALL_R);
  const sin = Math.sin(d / BALL_R);
  for (const v of [o.axis, o.face]) {
    const [vx, vy, vz] = v;
    const dot = (k[0] * vx + k[1] * vy) * (1 - cos);
    v[0] = vx * cos + k[1] * vz * sin + k[0] * dot;
    v[1] = vy * cos - k[0] * vz * sin + k[1] * dot;
    v[2] = vz * cos + (k[0] * vy - k[1] * vx) * sin;
  }
  return true;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Shade a sphere per pixel so stripes and number circles roll in 3D. `turned` = portrait table. */
export function paintBall(canvas: HTMLCanvasElement, id: number, o: Orientation, size: number, turned: boolean): void {
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  const map = ([x, y, z]: Vec): Vec => (turned ? [y, -x, z] : [x, y, z]);
  const axis = map(o.axis);
  const face = map(o.face);
  const base = rgb(ballColor(id));
  const ivory = rgb(COLORS[0]!);
  const half = size / 2;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const x = (px + 0.5 - half) / half;
      const y = (py + 0.5 - half) / half;
      const r2 = x * x + y * y;
      if (r2 > 1) continue;
      const z = Math.sqrt(1 - r2);
      let color = base;
      if (id > 8 && Math.abs(x * axis[0] + y * axis[1] + z * axis[2]) > 0.56) color = ivory;
      if (id > 0 && Math.abs(x * face[0] + y * face[1] + z * face[2]) > 0.84) color = ivory;
      const light = Math.max(0, -0.45 * x - 0.55 * y + 0.7 * z);
      const shade = 0.42 + 0.68 * light;
      const spec = Math.pow(light, 28) * 210;
      const i = (py * size + px) * 4;
      for (let c = 0; c < 3; c += 1) image.data[i + c] = color[c]! * shade + spec;
      image.data[i + 3] = 255 * Math.min(1, (1 - Math.sqrt(r2)) * half);
    }
  }
  ctx.putImageData(image, 0, 0);
  const side = face[2] >= 0 ? 1 : -1;
  const nz = face[2] * side;
  if (id > 0 && nz > 0.45) {
    ctx.save();
    ctx.translate(half + face[0] * side * half, half + face[1] * side * half);
    ctx.scale(nz, nz);
    ctx.fillStyle = '#111';
    ctx.font = `700 ${Math.round(size * 0.3)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(id), 0, size * 0.015);
    ctx.restore();
  }
}

const circle = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string | CanvasGradient) => {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
};

/** Static table, drawn in table units with the origin at the top-left cushion nose. */
export function drawTable(ctx: CanvasRenderingContext2D, theme: PoolTheme): void {
  const wood = ctx.createLinearGradient(0, -RAIL, 0, TABLE_H + RAIL);
  wood.addColorStop(0, theme.wood);
  wood.addColorStop(0.5, theme.woodDark);
  wood.addColorStop(1, theme.wood);
  ctx.fillStyle = wood;
  ctx.beginPath();
  ctx.roundRect(-RAIL, -RAIL, OUTER_W, OUTER_H, 34);
  ctx.fill();

  ctx.fillStyle = theme.cushion;
  ctx.fillRect(-20, -20, TABLE_W + 40, TABLE_H + 40);
  const felt = ctx.createRadialGradient(TABLE_W / 2, TABLE_H / 2, 60, TABLE_W / 2, TABLE_H / 2, 600);
  felt.addColorStop(0, theme.felt);
  felt.addColorStop(1, theme.feltEdge);
  ctx.fillStyle = felt;
  ctx.fillRect(0, 0, TABLE_W, TABLE_H);
  for (let i = 0; i < 5200; i += 1) {
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect((i * 193.7) % TABLE_W, (i * 71.3 + i * i * 0.013) % TABLE_H, 1.6, 1.6);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(HEAD_STRING_X, 0);
  ctx.lineTo(HEAD_STRING_X, TABLE_H);
  ctx.stroke();
  circle(ctx, 750, TABLE_H / 2, 3.5, 'rgba(255,255,255,0.3)');

  for (const p of POCKETS) {
    const corner = p.x !== TABLE_W / 2;
    const metal = ctx.createLinearGradient(p.x - 30, p.y - 30, p.x + 30, p.y + 30);
    metal.addColorStop(0, theme.metal);
    metal.addColorStop(1, theme.metalDark);
    const offset = p.y < 0 ? -5 : 5;
    circle(ctx, p.x, p.y + (corner ? 0 : offset), corner ? 39 : 31, metal);
    circle(ctx, p.x, p.y, corner ? 30 : 24, '#070707');
  }

  // Cushion noses and jaws.
  ctx.lineCap = 'round';
  for (const [ax, ay, bx, by] of CUSHIONS) {
    ctx.strokeStyle = theme.cushion;
    ctx.lineWidth = 9;
    const ox = ax === 0 && bx === 0 ? -4.5 : ax === TABLE_W && bx === TABLE_W ? 4.5 : 0;
    const oy = ay === 0 && by === 0 ? -4.5 : ay === TABLE_H && by === TABLE_H ? 4.5 : 0;
    ctx.beginPath();
    ctx.moveTo(ax + ox, ay + oy);
    ctx.lineTo(bx + ox, by + oy);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }

  // Diamond sights.
  const sight = (x: number, y: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = theme.metal;
    ctx.fillRect(-4.5, -4.5, 9, 9);
    ctx.restore();
  };
  for (const i of [1, 2, 3, 5, 6, 7]) {
    sight((TABLE_W / 8) * i, -RAIL / 2 - 4);
    sight((TABLE_W / 8) * i, TABLE_H + RAIL / 2 + 4);
  }
  for (const i of [1, 2, 3]) {
    sight(-RAIL / 2 - 4, (TABLE_H / 4) * i);
    sight(TABLE_W + RAIL / 2 + 4, (TABLE_H / 4) * i);
  }
}
