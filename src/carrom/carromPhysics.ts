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

export const TOWER_COIN_THICKNESS = 2.55;
export const TOWER_VISUAL_LAYER_STEP = 2.45;
const TOWER_GRAVITY = 960; // smooth realistic tabletop drop speed (px/s^2)
const TOWER_BOUNCE_RESTITUTION = 0.28; // crisp damped wooden clack-bounce on plywood

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/**
 * Generates the Tower mode rack: all 19 coins (9 white, 9 black, 1 queen) stacked
 * vertically at the exact center of the board with the Queen sitting in the middle
 * of the stack (stackIndex = 9: 9 coins below, 9 coins above).
 */
export function createTowerRack(): CarromPiece[] {
  const pieces: CarromPiece[] = [];
  let wIdx = 1;
  let bIdx = 1;

  // Exact alternating 19-coin order with Queen at index 9 (middle of 0..18)
  // Below Queen (0..8): W B W B W B W B W (5 white, 4 black)
  // Middle (9): Q
  // Above Queen (10..18): B W B W B W B W B (4 white, 5 black)
  for (let i = 0; i < 19; i += 1) {
    let kind: PieceKind;
    let id: string;
    if (i === 9) {
      kind = 'queen';
      id = 'queen';
    } else if (i < 9) {
      const isWhite = i % 2 === 0;
      kind = isWhite ? 'white' : 'black';
      id = isWhite ? `w-${wIdx++}` : `b-${bIdx++}`;
    } else {
      const isBlack = (i - 10) % 2 === 0;
      kind = isBlack ? 'black' : 'white';
      id = isBlack ? `b-${bIdx++}` : `w-${wIdx++}`;
    }
    pieces.push({
      id,
      kind,
      x: BOARD_CENTER,
      y: BOARD_CENTER,
      vx: 0,
      vy: 0,
      radius: COIN_RADIUS,
      mass: COIN_MASS,
      stackIndex: i,
      z: i * TOWER_COIN_THICKNESS,
      vz: 0,
      tilt: 0,
      vtilt: 0,
    });
  }

  return pieces;
}

/**
 * Returns true if any coin is still stacked inside the intact center Tower.
 */
export function hasStackedTower(pieces: ReadonlyArray<CarromPiece>): boolean {
  for (const p of pieces) {
    if (p.stackIndex !== undefined) return true;
  }
  return false;
}

/**
 * Deterministically triggers a smooth, real-world stacked coin tower break when struck:
 * - Zero position/tilt teleporting on the impact frame so the break reads seamlessly at 60 fps.
 * - Striker cleanly shears out the bottom 1–3 coins and follows through smoothly.
 * - Upper coins (including the middle Queen) start at their exact intact coordinates (z, tilt=0),
 *   lag slightly from inertia, gently hinge & fan outward as they drop under gravity,
 *   bounce softly on the plywood, and settle flat with zero overlap.
 */
function toppleTowerStack(
  pieces: CarromPiece[],
  striker: CarromPiece,
  events: CarromPhysicsEvent[],
): void {
  const stacked = pieces
    .filter((p) => p.stackIndex !== undefined)
    .sort((a, b) => (a.stackIndex ?? 0) - (b.stackIndex ?? 0));
  if (stacked.length === 0) return;

  const towerX = stacked[0].x;
  const towerY = stacked[0].y;
  const dx = towerX - striker.x;
  const dy = towerY - striker.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const nx = dx / dist;
  const ny = dy / dist;
  const perpX = -ny;
  const perpY = nx;

  const rawSpeed = Math.hypot(striker.vx, striker.vy);
  const impactSpeed = Math.max(140, rawSpeed);
  const vn = Math.max(120, striker.vx * nx + striker.vy * ny);
  const vt = striker.vx * perpX + striker.vy * perpY;
  const speedNorm = Math.max(0.15, Math.min(1, impactSpeed / MAX_SHOT_SPEED));

  // How many base coins the striker face cleanly shears out from underneath the tower
  const totalCount = stacked.length;
  const knockedCount =
    speedNorm > 0.72 ? Math.min(3, totalCount) : speedNorm > 0.38 ? Math.min(2, totalCount) : 1;

  const impactBias = Math.max(-1, Math.min(1, vt / Math.max(180, vn)));
  const hitAngle = Math.atan2(ny, nx);
  const hitSeed = Math.sin(hitAngle * 7.3 + impactSpeed * 0.013);
  const maxCoinSpeed = MAX_SHOT_SPEED * 0.86;

  for (let i = 0; i < totalCount; i += 1) {
    const coin = stacked[i];
    const layer = coin.stackIndex ?? i;
    coin.stackIndex = undefined;

    // Start at the exact intact vertical layer height and flat tilt (zero visual jump on frame 0!)
    coin.z = layer * TOWER_COIN_THICKNESS;
    coin.tilt = 0;

    // Deterministic organic disc-to-disc variation (golden-angle dispersion)
    const jitterA = Math.sin(layer * 2.39996 + hitSeed * 3.1);
    const jitterB = Math.cos(layer * 1.61803 - hitSeed * 2.7);
    const sideDir = (i % 2 === 0 ? 1 : -1) * 0.52 + impactBias * 0.58 + jitterA * 0.42;

    if (i < knockedCount) {
      // Base coins: punched straight forward along striker impact vector
      const baseTransfer =
        (1.06 - i * 0.17) * (STRIKER_MASS / (STRIKER_MASS + COIN_MASS * knockedCount * 0.5));
      const forwardSpd = vn * baseTransfer;
      const sideSpd = vt * 0.3 + sideDir * (22 + speedNorm * 58);

      // Tiny forward stagger only along impact axis so base coins don't weld together
      coin.x = towerX + nx * (knockedCount - 1 - i) * 0.9;
      coin.y = towerY + ny * (knockedCount - 1 - i) * 0.9;

      let vx = nx * forwardSpd + perpX * sideSpd;
      let vy = ny * forwardSpd + perpY * sideSpd;
      const spd = Math.hypot(vx, vy);
      if (spd > maxCoinSpeed) {
        vx = (vx / spd) * maxCoinSpeed;
        vy = (vy / spd) * maxCoinSpeed;
      }
      coin.vx = vx;
      coin.vy = vy;
      coin.vz = i === 0 ? 12 + speedNorm * 22 : 28 + speedNorm * 40;
      coin.vtilt = (jitterA >= 0 ? 1 : -1) * (1.8 + speedNorm * 1.6);
    } else {
      // Unsupported upper stack: stays at exact center on frame 0, then lags, hinges, drops & fans out
      const rel = (i - knockedCount) / Math.max(1, totalCount - knockedCount); // 0 just above base .. 1 top
      const isQueen = coin.kind === 'queen';

      // Inertia: coins right above the striker catch a touch of forward drag; upper coins lag backward
      const forwardLag = (0.14 - rel * 0.34) * vn * speedNorm;
      // Natural cascade fan: like a real coin stack tipping over as the base is whipped out
      const spillAngle = hitAngle + Math.PI + layer * 2.39996 + impactBias * 0.85;
      const spillSpeed = (68 + rel * 175 + Math.abs(jitterB) * 52) * (0.52 + speedNorm * 0.58);

      // Exact intact XY coordinates — zero teleport on impact!
      coin.x = towerX;
      coin.y = towerY;

      let vx = nx * forwardLag + Math.cos(spillAngle) * spillSpeed + perpX * vt * (0.12 * (1 - rel));
      let vy = ny * forwardLag + Math.sin(spillAngle) * spillSpeed + perpY * vt * (0.12 * (1 - rel));
      const spd = Math.hypot(vx, vy);
      const cap = maxCoinSpeed * 0.72;
      if (spd > cap) {
        vx = (vx / spd) * cap;
        vy = (vy / spd) * cap;
      }
      coin.vx = vx;
      coin.vy = vy;

      // Subtle lip lift right above the moving striker; upper coins gently arc out then fall smoothly
      coin.vz = (isQueen ? 48 : 16 + (1 - rel) * 38) * (0.45 + speedNorm * 0.55);
      // Angular velocity ramps tilt smoothly from 0 instead of snapping tilted on frame 0
      const tiltSign = jitterA >= 0 ? 1 : -1;
      coin.vtilt = tiltSign * (2.0 + (1 - Math.abs(rel - 0.5)) * 3.2);
    }
  }

  // Striker keeps its exact contact position (zero backward jump!) and follows through smoothly
  const followThrough = Math.max(0.32, 0.70 - knockedCount * 0.10);
  striker.vx = nx * vn * followThrough + perpX * vt * 0.85;
  striker.vy = ny * vn * followThrough + perpY * vt * 0.85;

  events.push({
    type: 'coin_hit',
    intensity: Math.min(1, 0.55 + speedNorm * 0.45),
    x: towerX,
    y: towerY,
  });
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
    if (p.stackIndex === undefined && ((p.z ?? 0) > 0.1 || Math.abs(p.vz ?? 0) > 1)) {
      return false;
    }
  }
  return true;
}

function resolveCircleCollision(
  a: CarromPiece,
  b: CarromPiece,
  events: CarromPhysicsEvent[],
  subDt = 0,
): void {
  // Stacked coins in an intact Tower do not collide with one another
  if (a.stackIndex !== undefined && b.stackIndex !== undefined) {
    return;
  }

  const az = a.z ?? 0;
  const bz = b.z ?? 0;
  const dz = Math.abs(az - bz);

  // Airborne coins at clearly different heights pass cleanly over each other while tumbling!
  if (dz >= TOWER_COIN_THICKNESS * 2.1) {
    return;
  }

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const minDist = a.radius + b.radius;
  const distSq = dx * dx + dy * dy;
  if (distSq >= minDist * minDist) {
    return;
  }

  let dist = Math.sqrt(distSq);
  let nx: number;
  let ny: number;
  if (dist < 1e-4) {
    // Deterministic separation angle if two falling coins land at nearly identical x/y
    const angle = deterministicHash(`${a.id}:${b.id}`) * Math.PI * 2;
    nx = Math.cos(angle);
    ny = Math.sin(angle);
    dist = 0.01;
  } else {
    nx = dx / dist;
    ny = dy / dist;
  }

  // Smooth velocity-only rim slip while either coin is clearly elevated — zero position teleporting!
  const maxZ = az > bz ? az : bz;
  const eitherAirborne = maxZ > TOWER_COIN_THICKNESS * 0.45;
  if (eitherAirborne && dz > TOWER_COIN_THICKNESS * 0.3 && subDt > 0) {
    const upper = az > bz ? a : b;
    const sign = az > bz ? -1 : 1;
    const peel = 165 * subDt;
    upper.vx += nx * sign * peel;
    upper.vy += ny * sign * peel;
    return;
  }

  // Positional correction weighted by inverse mass (smoothly ramped while coins are still landing)
  const invMassA = 1 / a.mass;
  const invMassB = 1 / b.mass;
  const invMassSum = invMassA + invMassB;
  const overlap = minDist - dist;
  let corr: number;
  if (maxZ > 0.05) {
    // dt-scaled smooth touchdown separation: prevents multi-coin crush snaps during landing
    const maxNudge = subDt > 0 ? 140 * subDt : 0.35;
    corr = Math.min(overlap * 0.45, maxNudge) / invMassSum;
  } else {
    corr = (overlap * (subDt > 0 ? Math.min(1, 0.75) : 1)) / invMassSum;
  }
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
  if (impactSpeed > 42) {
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
  const stepEvents: CarromPhysicsEvent[] = [];
  const subDt = dt / substeps;
  const dampingFactor = Math.exp(-LINEAR_DAMPING * subDt);
  const airDragFactor = Math.exp(-0.22 * subDt);
  let loudestCoinHit: CarromPhysicsEvent | null = null;

  for (let step = 0; step < substeps; step += 1) {
    // 1. Integrate positions, 2.5D tower drop gravity/bounce, and sliding friction
    for (const p of pieces) {
      p.x += p.vx * subDt;
      p.y += p.vy * subDt;

      // Free-falling / bouncing coins from a toppled Tower
      if (p.stackIndex === undefined && ((p.z ?? 0) > 0 || (p.vz ?? 0) !== 0)) {
        const nextVz = (p.vz ?? 0) - TOWER_GRAVITY * subDt;
        const nextZ = (p.z ?? 0) + nextVz * subDt;
        p.tilt = (p.tilt ?? 0) + (p.vtilt ?? 0) * subDt;
        if (nextZ <= 0) {
          p.z = 0;
          const hitVz = Math.abs(nextVz);
          if (hitVz > 55) {
            p.vz = hitVz * TOWER_BOUNCE_RESTITUTION;
            p.vtilt = (p.vtilt ?? 0) * 0.38;
            p.tilt = (p.tilt ?? 0) * 0.42;
            const intensity = Math.min(0.4, hitVz / 580);
            if (!loudestCoinHit || (loudestCoinHit.type === 'coin_hit' && intensity > loudestCoinHit.intensity)) {
              loudestCoinHit = {
                type: 'coin_hit',
                intensity,
                x: p.x,
                y: p.y,
              };
            }
          } else {
            p.vz = 0;
            p.tilt = 0;
            p.vtilt = 0;
          }
        } else {
          p.z = nextZ;
          p.vz = nextVz;
        }
      }

      const airborne = p.stackIndex === undefined && (p.z ?? 0) > TOWER_COIN_THICKNESS * 1.4;
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 0) {
        // Airborne coins only feel light air drag until they touch down on the plywood
        const nextSpeed = airborne
          ? Math.max(0, speed * airDragFactor)
          : Math.max(0, speed * dampingFactor - FRICTION_DECEL * subDt);
        if (!airborne && nextSpeed < STOP_SPEED_THRESHOLD * 0.45) {
          p.vx = 0;
          p.vy = 0;
        } else {
          const scale = nextSpeed / speed;
          p.vx *= scale;
          p.vy *= scale;
        }
      }
    }

    // 2. Pairwise elastic circle-circle collisions (topple intact Tower on first impact)
    let towerToppled = false;
    stepEvents.length = 0;
    for (let i = 0; i < pieces.length && !towerToppled; i += 1) {
      for (let j = i + 1; j < pieces.length; j += 1) {
        const a = pieces[i];
        const b = pieces[j];
        const aStacked = a.stackIndex !== undefined;
        const bStacked = b.stackIndex !== undefined;
        if (aStacked && bStacked) continue;
        if (aStacked !== bStacked) {
          const mover = aStacked ? b : a;
          const stackedCoin = aStacked ? a : b;
          const dx = stackedCoin.x - mover.x;
          const dy = stackedCoin.y - mover.y;
          const minDist = mover.radius + stackedCoin.radius;
          if (dx * dx + dy * dy < minDist * minDist) {
            toppleTowerStack(pieces, mover, stepEvents);
            towerToppled = true;
            break;
          }
          continue;
        }
        resolveCircleCollision(a, b, stepEvents, subDt);
      }
    }

    // Coalesce coin_hit events per step to avoid allocation/audio stalls during multi-coin cascades
    for (let eIdx = 0; eIdx < stepEvents.length; eIdx += 1) {
      const ev = stepEvents[eIdx];
      if (ev.type === 'coin_hit') {
        if (!loudestCoinHit || (loudestCoinHit.type === 'coin_hit' && ev.intensity > loudestCoinHit.intensity)) {
          loudestCoinHit = ev;
        }
      } else {
        events.push(ev);
      }
    }

    // 3. Check corner pockets first (only grounded pieces can drop in!), then cushion wall bounces
    for (let i = pieces.length - 1; i >= 0; i -= 1) {
      const p = pieces[i];
      const airborne = p.stackIndex === undefined && (p.z ?? 0) > TOWER_COIN_THICKNESS * 1.6;
      const pocketIndex = airborne ? -1 : checkPocketIndex(p, subDt);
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

  if (loudestCoinHit) {
    events.unshift(loudestCoinHit);
  }

  const settled = arePiecesStopped(pieces);
  if (settled) {
    for (const p of pieces) {
      p.vx = 0;
      p.vy = 0;
      if (p.stackIndex === undefined) {
        p.z = 0;
        p.vz = 0;
        p.tilt = 0;
        p.vtilt = 0;
      }
    }
  }

  return { settled, events };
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
