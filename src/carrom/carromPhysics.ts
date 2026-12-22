import {
  BASELINE_BLACK_Y,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BASELINE_WHITE_Y,
  BOARD_CENTER,
  COIN_MASS,
  COIN_RADIUS,
  COIN_RESTITUTION,
  FIXED_DT,
  FRICTION_DECEL,
  LINEAR_DAMPING,
  MAX_SHOT_SPEED,
  MIN_SHOT_POWER,
  PHYSICS_SUBSTEPS,
  PLAY_MAX,
  PLAY_MIN,
  POCKET_RADIUS,
  POCKETS,
  STOP_SPEED_THRESHOLD,
  STRIKER_MASS,
  STRIKER_RADIUS,
  WALL_RESTITUTION,
  type CarromPhysicsEvent,
  type CarromPiece,
  type PieceKind,
  type PlayerSide,
} from './carromTypes';

export function getBaselineY(side: PlayerSide): number {
  return side === 'white' ? BASELINE_WHITE_Y : BASELINE_BLACK_Y;
}

/**
 * Generates the classic tight 19-piece Carrom rack (Queen center, 6 inner, 12 outer):
 * 9 White coins, 9 Black coins, 1 Red Queen.
 */
export function createInitialRack(): CarromPiece[] {
  const pieces: CarromPiece[] = [];
  const step = COIN_RADIUS * 2 + 0.6;

  // Center Red Queen
  pieces.push({
    id: 'queen',
    kind: 'queen',
    x: BOARD_CENTER,
    y: BOARD_CENTER,
    vx: 0,
    vy: 0,
    radius: COIN_RADIUS,
    mass: COIN_MASS,
  });

  // Inner ring of 6 alternating White / Black coins
  let wIdx = 1;
  let bIdx = 1;
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const isWhite = i % 2 === 0;
    const kind: PieceKind = isWhite ? 'white' : 'black';
    const id = isWhite ? `w-${wIdx++}` : `b-${bIdx++}`;
    pieces.push({
      id,
      kind,
      x: BOARD_CENTER + Math.cos(angle) * step,
      y: BOARD_CENTER + Math.sin(angle) * step,
      vx: 0,
      vy: 0,
      radius: COIN_RADIUS,
      mass: COIN_MASS,
    });
  }

  // Outer ring of 12 coins in classic hex formation (3 along each inner direction + 6 midpoints)
  const outerWhiteIndices = new Set([0, 2, 4, 6, 8, 10]);
  for (let i = 0; i < 12; i += 1) {
    const angle = (Math.PI / 6) * i - Math.PI / 2;
    const isCorner = i % 2 === 0;
    // Exact tight hexagonal lattice distance: corners = 2*step, edge midpoints = sqrt(3)*step
    const dist = isCorner ? step * 2 : step * Math.sqrt(3);
    const isWhite = outerWhiteIndices.has(i);
    const kind: PieceKind = isWhite ? 'white' : 'black';
    const id = isWhite ? `w-${wIdx++}` : `b-${bIdx++}`;
    pieces.push({
      id,
      kind,
      x: BOARD_CENTER + Math.cos(angle) * dist,
      y: BOARD_CENTER + Math.sin(angle) * dist,
      vx: 0,
      vy: 0,
      radius: COIN_RADIUS,
      mass: COIN_MASS,
    });
  }

  return pieces;
}

export function createStrikerPiece(x: number, side: PlayerSide): CarromPiece {
  const clampedX = Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, x));
  return {
    id: 'striker',
    kind: 'striker',
    x: clampedX,
    y: getBaselineY(side),
    vx: 0,
    vy: 0,
    radius: STRIKER_RADIUS,
    mass: STRIKER_MASS,
  };
}

export function canPlaceStriker(
  pieces: ReadonlyArray<CarromPiece>,
  x: number,
  y: number,
  radius: number = STRIKER_RADIUS,
  clearance = 0.75,
): boolean {
  if (x < BASELINE_MIN_X - 0.01 || x > BASELINE_MAX_X + 0.01) {
    return false;
  }
  for (const p of pieces) {
    if (p.kind === 'striker') continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const minDist = p.radius + radius + clearance;
    if (dx * dx + dy * dy < minDist * minDist) {
      return false;
    }
  }
  return true;
}

/**
 * Finds the closest valid striker X coordinate on the baseline that does not overlap any coin.
 */
export function findNearestValidStrikerX(
  pieces: ReadonlyArray<CarromPiece>,
  targetX: number,
  y: number,
  radius: number = STRIKER_RADIUS,
): number {
  const clamped = Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, targetX));
  if (canPlaceStriker(pieces, clamped, y, radius)) {
    return clamped;
  }

  // Search symmetrically outward in 2px increments for the nearest clear spot
  const maxSpan = BASELINE_MAX_X - BASELINE_MIN_X;
  for (let delta = 2; delta <= maxSpan; delta += 2) {
    const right = clamped + delta;
    if (right <= BASELINE_MAX_X && canPlaceStriker(pieces, right, y, radius)) {
      return right;
    }
    const left = clamped - delta;
    if (left >= BASELINE_MIN_X && canPlaceStriker(pieces, left, y, radius)) {
      return left;
    }
  }
  return clamped;
}

/**
 * Finds a free spot near center (or spirals outward) to respawn the Queen or a penalty coin.
 */
export function placeRespawnedPiece(
  pieces: CarromPiece[],
  kind: 'white' | 'black' | 'queen',
  id: string,
  preferredX: number = BOARD_CENTER,
  preferredY: number = BOARD_CENTER,
): CarromPiece {
  const isClear = (cx: number, cy: number): boolean => {
    if (
      cx < PLAY_MIN + COIN_RADIUS + 4 ||
      cx > PLAY_MAX - COIN_RADIUS - 4 ||
      cy < PLAY_MIN + COIN_RADIUS + 4 ||
      cy > PLAY_MAX - COIN_RADIUS - 4
    ) {
      return false;
    }
    for (const p of pieces) {
      const dx = p.x - cx;
      const dy = p.y - cy;
      const minDist = p.radius + COIN_RADIUS + 1;
      if (dx * dx + dy * dy < minDist * minDist) {
        return false;
      }
    }
    return true;
  };

  let x = preferredX;
  let y = preferredY;
  if (!isClear(x, y)) {
    let found = false;
    for (let ring = 1; ring <= 14 && !found; ring += 1) {
      const rad = ring * (COIN_RADIUS * 1.45);
      const samples = Math.max(8, ring * 10);
      for (let s = 0; s < samples; s += 1) {
        const a = (Math.PI * 2 * s) / samples;
        const tx = preferredX + Math.cos(a) * rad;
        const ty = preferredY + Math.sin(a) * rad;
        if (isClear(tx, ty)) {
          x = tx;
          y = ty;
          found = true;
          break;
        }
      }
    }
  }

  const respawned: CarromPiece = {
    id,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: COIN_RADIUS,
    mass: COIN_MASS,
  };
  pieces.push(respawned);
  return respawned;
}

/**
 * Sets striker velocity from a normalized aim direction and power (0..1).
 * Returns false if power is below the minimum threshold.
 */
export function launchStriker(
  striker: CarromPiece,
  dirX: number,
  dirY: number,
  power: number,
): boolean {
  const clampedPower = Math.max(0, Math.min(1, power));
  if (clampedPower < MIN_SHOT_POWER) {
    return false;
  }
  const len = Math.hypot(dirX, dirY);
  if (len < 1e-6) {
    return false;
  }
  // Slight ease curve gives soft shots fine control while keeping full power explosive
  const speed = (0.14 + 0.86 * Math.pow(clampedPower, 1.15)) * MAX_SHOT_SPEED;
  striker.vx = (dirX / len) * speed;
  striker.vy = (dirY / len) * speed;
  return true;
}

export function arePiecesStopped(pieces: ReadonlyArray<CarromPiece>): boolean {
  for (const p of pieces) {
    if (p.vx * p.vx + p.vy * p.vy > STOP_SPEED_THRESHOLD * STOP_SPEED_THRESHOLD) {
      return false;
    }
  }
  return true;
}

function resolveCircleCollision(
  a: CarromPiece,
  b: CarromPiece,
  events: CarromPhysicsEvent[],
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const minDist = a.radius + b.radius;
  const distSq = dx * dx + dy * dy;
  if (distSq >= minDist * minDist || distSq === 0) {
    return;
  }

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const ny = dy / dist;

  // Positional correction weighted by inverse mass to prevent sinking / sticking
  const invMassA = 1 / a.mass;
  const invMassB = 1 / b.mass;
  const invMassSum = invMassA + invMassB;
  const overlap = minDist - dist;
  const corr = overlap / invMassSum;
  a.x -= nx * corr * invMassA;
  a.y -= ny * corr * invMassA;
  b.x += nx * corr * invMassB;
  b.y += ny * corr * invMassB;

  // Relative velocity along contact normal
  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const velAlongNormal = rvx * nx + rvy * ny;
  if (velAlongNormal > 0) {
    return;
  }

  const impulse = (-(1 + COIN_RESTITUTION) * velAlongNormal) / invMassSum;
  const ix = impulse * nx;
  const iy = impulse * ny;
  a.vx -= ix * invMassA;
  a.vy -= iy * invMassA;
  b.vx += ix * invMassB;
  b.vy += iy * invMassB;

  const impactSpeed = -velAlongNormal;
  if (impactSpeed > 26) {
    const intensity = Math.min(1, impactSpeed / 760);
    events.push({
      type: 'coin_hit',
      intensity,
      x: (a.x + b.x) * 0.5,
      y: (a.y + b.y) * 0.5,
    });
  }
}

function resolveWallCollisions(p: CarromPiece, events: CarromPhysicsEvent[]): void {
  const minX = PLAY_MIN + p.radius;
  const maxX = PLAY_MAX - p.radius;
  const minY = PLAY_MIN + p.radius;
  const maxY = PLAY_MAX - p.radius;

  let hitSpeed = 0;

  if (p.x < minX) {
    p.x = minX;
    if (p.vx < 0) {
      hitSpeed = Math.max(hitSpeed, -p.vx);
      p.vx = -p.vx * WALL_RESTITUTION;
    }
  } else if (p.x > maxX) {
    p.x = maxX;
    if (p.vx > 0) {
      hitSpeed = Math.max(hitSpeed, p.vx);
      p.vx = -p.vx * WALL_RESTITUTION;
    }
  }

  if (p.y < minY) {
    p.y = minY;
    if (p.vy < 0) {
      hitSpeed = Math.max(hitSpeed, -p.vy);
      p.vy = -p.vy * WALL_RESTITUTION;
    }
  } else if (p.y > maxY) {
    p.y = maxY;
    if (p.vy > 0) {
      hitSpeed = Math.max(hitSpeed, p.vy);
      p.vy = -p.vy * WALL_RESTITUTION;
    }
  }

  if (hitSpeed > 32) {
    events.push({
      type: 'wall_hit',
      intensity: Math.min(1, hitSpeed / 720),
      x: p.x,
      y: p.y,
    });
  }
}

function checkPocketIndex(p: CarromPiece, subDt: number): number {
  const captureRadius = p.kind === 'striker' ? POCKET_RADIUS * 0.96 : POCKET_RADIUS * 1.02;
  const suctionRadius = POCKET_RADIUS * 1.24;

  for (let i = 0; i < POCKETS.length; i += 1) {
    const pocket = POCKETS[i];
    const dx = pocket.x - p.x;
    const dy = pocket.y - p.y;
    const distSq = dx * dx + dy * dy;

    if (distSq <= captureRadius * captureRadius) {
      return i;
    }

    // Subtle rim funnel pull when a slow piece hangs on the beveled pocket lip
    if (distSq <= suctionRadius * suctionRadius) {
      const speed = Math.hypot(p.vx, p.vy);
      if (speed < 340) {
        const dist = Math.max(1, Math.sqrt(distSq));
        const pull = 340 * subDt;
        p.vx += (dx / dist) * pull;
        p.vy += (dy / dist) * pull;
      }
    }
  }
  return -1;
}

/**
 * Steps the Carrom rigid-body simulation forward by `dt` seconds using fixed sub-stepping
 * so fast striker shots never tunnel through coins or cushion walls.
 */
export function stepCarromPhysics(
  pieces: CarromPiece[],
  dt: number = FIXED_DT,
  substeps: number = PHYSICS_SUBSTEPS,
): { settled: boolean; events: CarromPhysicsEvent[] } {
  const events: CarromPhysicsEvent[] = [];
  const subDt = dt / substeps;
  const dampingFactor = Math.exp(-LINEAR_DAMPING * subDt);

  for (let step = 0; step < substeps; step += 1) {
    // 1. Integrate positions & apply smooth sliding friction
    for (const p of pieces) {
      p.x += p.vx * subDt;
      p.y += p.vy * subDt;

      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 0) {
        const nextSpeed = Math.max(0, speed * dampingFactor - FRICTION_DECEL * subDt);
        if (nextSpeed < STOP_SPEED_THRESHOLD * 0.45) {
          p.vx = 0;
          p.vy = 0;
        } else {
          const scale = nextSpeed / speed;
          p.vx *= scale;
          p.vy *= scale;
        }
      }
    }

    // 2. Pairwise elastic circle-circle collisions
    for (let i = 0; i < pieces.length; i += 1) {
      for (let j = i + 1; j < pieces.length; j += 1) {
        resolveCircleCollision(pieces[i], pieces[j], events);
      }
    }

    // 3. Check corner pockets first, then cushion wall bounces for remaining pieces
    for (let i = pieces.length - 1; i >= 0; i -= 1) {
      const p = pieces[i];
      const pocketIndex = checkPocketIndex(p, subDt);
      if (pocketIndex >= 0) {
        events.push({
          type: 'pocket',
          pieceId: p.id,
          kind: p.kind,
          pocketIndex,
          x: p.x,
          y: p.y,
        });
        pieces.splice(i, 1);
      } else {
        resolveWallCollisions(p, events);
      }
    }
  }

  const settled = arePiecesStopped(pieces);
  if (settled) {
    for (const p of pieces) {
      p.vx = 0;
      p.vy = 0;
    }
  }

  return { settled, events };
}

export function getTotalKineticEnergy(pieces: ReadonlyArray<CarromPiece>): number {
  let energy = 0;
  for (const p of pieces) {
    energy += 0.5 * p.mass * (p.vx * p.vx + p.vy * p.vy);
  }
  return energy;
}

export function getTotalMomentum(pieces: ReadonlyArray<CarromPiece>): { px: number; py: number } {
  let px = 0;
  let py = 0;
  for (const p of pieces) {
    px += p.mass * p.vx;
    py += p.mass * p.vy;
  }
  return { px, py };
}
