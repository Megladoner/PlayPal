// Pure fixed-timestep simulation. No DOM, no clock, no randomness during a shot.
import {
  BALL_R, FIXED_DT, FOOT_SPOT, MAX_SHOT_SPEED, MAX_SHOT_TICKS, TABLE_H, TABLE_W,
  type Ball, type PhysicsEvent, type ShotInput, type ShotRecord,
} from './poolTypes';

const BALL_RESTITUTION = 0.96;
const RAIL_RESTITUTION = 0.8;
const RAIL_GRIP = 0.98;
const ROLL_DECEL = 90; // units/s²
const DRAG = 0.45; // 1/s
const STOP_SPEED = 4;
const MAX_STEP_TRAVEL = BALL_R / 3;

/** Distance from a corner to the cushion nose, and half the side pocket mouth. */
export const CORNER_GAP = 40;
export const SIDE_GAP = 29;

export const POCKETS = [
  { x: -6, y: -6, r: 30 },
  { x: TABLE_W / 2, y: -16, r: 24 },
  { x: TABLE_W + 6, y: -6, r: 30 },
  { x: -6, y: TABLE_H + 6, r: 30 },
  { x: TABLE_W / 2, y: TABLE_H + 16, r: 24 },
  { x: TABLE_W + 6, y: TABLE_H + 6, r: 30 },
];

type Segment = [number, number, number, number];

/** Cushion noses plus the angled jaws that lead into each pocket. */
export const CUSHIONS: Segment[] = (() => {
  const g = CORNER_GAP;
  const s = SIDE_GAP;
  const half = TABLE_W / 2;
  const out: Segment[] = [];
  for (const [y, dir] of [[0, -1], [TABLE_H, 1]] as const) {
    out.push(
      [g, y, half - s, y], [half + s, y, TABLE_W - g, y],
      [g, y, g - 20, y + 20 * dir], [TABLE_W - g, y, TABLE_W - g + 20, y + 20 * dir],
      [half - s, y, half - s + 6, y + 20 * dir], [half + s, y, half + s - 6, y + 20 * dir],
    );
  }
  for (const [x, dir] of [[0, -1], [TABLE_W, 1]] as const) {
    out.push(
      [x, g, x, TABLE_H - g],
      [x, g, x + 20 * dir, g - 20], [x, TABLE_H - g, x + 20 * dir, TABLE_H - g + 20],
    );
  }
  return out;
})();

const ball = (id: number, x: number, y: number): Ball => ({ id, x, y, vx: 0, vy: 0, pocketed: false });

/** 8 in the middle of the triangle, one solid and one stripe on the back corners. */
export function createRack(seed = 1): Ball[] {
  let state = seed >>> 0 || 1;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const shuffle = (list: number[]) => {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j]!, list[i]!];
    }
    return list;
  };
  const solids = shuffle([1, 2, 3, 4, 5, 6, 7]);
  const stripes = shuffle([9, 10, 11, 12, 13, 14, 15]);
  const corners = shuffle([solids.pop()!, stripes.pop()!]);
  const rest = shuffle([...solids, ...stripes]);
  const gap = 0.1;
  const balls = [ball(0, 230, TABLE_H / 2)];
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col <= row; col += 1) {
      const id = row === 2 && col === 1 ? 8
        : row === 4 && col === 0 ? corners[0]!
          : row === 4 && col === 4 ? corners[1]!
            : rest.pop()!;
      balls.push(ball(
        id,
        FOOT_SPOT.x + row * (Math.sqrt(3) * BALL_R + gap),
        FOOT_SPOT.y + (col - row / 2) * (2 * BALL_R + gap),
      ));
    }
  }
  return balls.sort((a, b) => a.id - b.id);
}

export const emptyRecord = (): ShotRecord => ({
  firstContactBallId: null,
  railContacts: [],
  pocketedBallIds: [],
});

export function strikeCueBall(balls: Ball[], shot: ShotInput): boolean {
  const cue = balls.find((b) => b.id === 0);
  const power = Math.min(1, Math.max(0, shot.power));
  if (!cue || cue.pocketed || !(power > 0) || !Number.isFinite(shot.angle)) return false;
  const speed = power * MAX_SHOT_SPEED;
  cue.vx = Math.cos(shot.angle) * speed;
  cue.vy = Math.sin(shot.angle) * speed;
  return true;
}

export const isSettled = (balls: Ball[]) => balls.every((b) => b.pocketed || (b.vx === 0 && b.vy === 0));

function collideCushions(b: Ball, record: ShotRecord, events: PhysicsEvent[]): void {
  if (b.x > BALL_R + 20 && b.x < TABLE_W - BALL_R - 20 && b.y > BALL_R + 20 && b.y < TABLE_H - BALL_R - 20) return;
  for (const [ax, ay, bx, by] of CUSHIONS) {
    const sx = bx - ax;
    const sy = by - ay;
    const t = Math.min(1, Math.max(0, ((b.x - ax) * sx + (b.y - ay) * sy) / (sx * sx + sy * sy)));
    const dx = b.x - (ax + sx * t);
    const dy = b.y - (ay + sy * t);
    const d2 = dx * dx + dy * dy;
    if (d2 >= BALL_R * BALL_R || d2 === 0) continue;
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const ny = dy / d;
    b.x += nx * (BALL_R - d);
    b.y += ny * (BALL_R - d);
    const vn = b.vx * nx + b.vy * ny;
    if (vn >= 0) continue;
    const tx = (b.vx - vn * nx) * RAIL_GRIP;
    const ty = (b.vy - vn * ny) * RAIL_GRIP;
    b.vx = tx - vn * RAIL_RESTITUTION * nx;
    b.vy = ty - vn * RAIL_RESTITUTION * ny;
    record.railContacts.push({ ballId: b.id, afterContact: record.firstContactBallId !== null });
    events.push({ type: 'rail', ballId: b.id, speed: -vn });
  }
}

function collideBalls(balls: Ball[], record: ShotRecord, events: PhysicsEvent[]): void {
  const min = BALL_R * 2;
  for (let i = 0; i < balls.length; i += 1) {
    const a = balls[i]!;
    if (a.pocketed) continue;
    for (let j = i + 1; j < balls.length; j += 1) {
      const b = balls[j]!;
      if (b.pocketed) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min || d2 === 0) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      const push = (min - d) / 2;
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;
      const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (closing <= 0) continue;
      const impulse = (closing * (1 + BALL_RESTITUTION)) / 2;
      a.vx -= impulse * nx;
      a.vy -= impulse * ny;
      b.vx += impulse * nx;
      b.vy += impulse * ny;
      if (record.firstContactBallId === null && (a.id === 0 || b.id === 0)) {
        record.firstContactBallId = a.id === 0 ? b.id : a.id;
      }
      events.push({ type: 'ball', ballId: a.id, speed: closing });
    }
  }
}

function capture(b: Ball, record: ShotRecord, events: PhysicsEvent[]): void {
  const outside = b.x < 0 || b.x > TABLE_W || b.y < 0 || b.y > TABLE_H;
  for (const p of POCKETS) {
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const d2 = dx * dx + dy * dy;
    // A centre past the cushion line can only have gone through a pocket mouth.
    const deep = outside && d2 < 50 * 50 && (b.x < -14 || b.x > TABLE_W + 14 || b.y < -14 || b.y > TABLE_H + 14);
    if (d2 < p.r * p.r || deep) {
      events.push({ type: 'pocket', ballId: b.id, speed: Math.sqrt(b.vx * b.vx + b.vy * b.vy) });
      record.pocketedBallIds.push(b.id);
      b.pocketed = true;
      b.vx = 0;
      b.vy = 0;
      return;
    }
  }
}

/** Advance one FIXED_DT tick in place. Sub-steps so no ball moves more than a third of its radius. */
export function stepPhysics(balls: Ball[], record: ShotRecord): PhysicsEvent[] {
  const events: PhysicsEvent[] = [];
  let top = 0;
  for (const b of balls) {
    if (!b.pocketed) top = Math.max(top, b.vx * b.vx + b.vy * b.vy);
  }
  const steps = Math.max(1, Math.ceil((Math.sqrt(top) * FIXED_DT) / MAX_STEP_TRAVEL));
  const h = FIXED_DT / steps;
  for (let s = 0; s < steps; s += 1) {
    for (const b of balls) {
      if (b.pocketed) continue;
      b.x += b.vx * h;
      b.y += b.vy * h;
      capture(b, record, events);
    }
    collideBalls(balls, record, events);
    for (const b of balls) {
      if (!b.pocketed) collideCushions(b, record, events);
    }
  }
  for (const b of balls) {
    if (b.pocketed) continue;
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    if (speed === 0) continue;
    const next = speed - (ROLL_DECEL + DRAG * speed) * FIXED_DT;
    const scale = next < STOP_SPEED ? 0 : next / speed;
    b.vx *= scale;
    b.vy *= scale;
  }
  return events;
}

/** Headless shot: clones the balls and runs until everything stops (or the tick cap). */
export function simulateShot(input: Ball[], shot: ShotInput) {
  const balls = input.map((b) => ({ ...b }));
  const record = emptyRecord();
  let ticks = 0;
  if (strikeCueBall(balls, shot)) {
    while (!isSettled(balls) && ticks < MAX_SHOT_TICKS) {
      stepPhysics(balls, record);
      ticks += 1;
    }
  }
  for (const b of balls) {
    b.vx = 0;
    b.vy = 0;
  }
  return { balls, record, ticks };
}

/** Where the cue ball first touches a ball or cushion along an aim line. */
export function castAim(balls: Ball[], angle: number) {
  const cue = balls.find((b) => b.id === 0)!;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let distance = Infinity;
  if (dx > 1e-9) distance = Math.min(distance, (TABLE_W - BALL_R - cue.x) / dx);
  if (dx < -1e-9) distance = Math.min(distance, (BALL_R - cue.x) / dx);
  if (dy > 1e-9) distance = Math.min(distance, (TABLE_H - BALL_R - cue.y) / dy);
  if (dy < -1e-9) distance = Math.min(distance, (BALL_R - cue.y) / dy);
  distance = Math.max(0, distance);
  let target: Ball | null = null;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    const along = (b.x - cue.x) * dx + (b.y - cue.y) * dy;
    if (along <= 0) continue;
    const off2 = (b.x - cue.x) ** 2 + (b.y - cue.y) ** 2 - along * along;
    const reach2 = 4 * BALL_R * BALL_R - off2;
    if (reach2 < 0) continue;
    const hit = along - Math.sqrt(reach2);
    if (hit < distance) {
      distance = hit;
      target = b;
    }
  }
  return { x: cue.x + dx * distance, y: cue.y + dy * distance, target };
}
