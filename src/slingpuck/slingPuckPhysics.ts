import {
  DIVIDER_BOTTOM_Y,
  DIVIDER_RESTITUTION,
  DIVIDER_TOP_Y,
  DIVIDER_Y,
  FIXED_DT,
  GATE_CORNER_RADIUS,
  GATE_LEFT_CORNER_X,
  GATE_RIGHT_CORNER_X,
  LINEAR_DAMPING,
  MAX_AIM_ANGLE_SIN,
  MAX_BAND_STRETCH,
  MAX_FLICK_SPEED,
  MAX_LAUNCH_SPEED,
  MIN_BAND_STRETCH,
  MIN_LAUNCH_SPEED,
  P1_BAND_Y,
  P2_BAND_Y,
  PHYSICS_SUBSTEPS,
  PLAY_CENTER_X,
  PLAY_MAX_X,
  PLAY_MAX_Y,
  PLAY_MIN_X,
  PLAY_MIN_Y,
  PUCK_DIAMETER,
  PUCK_RADIUS,
  PUCK_RESTITUTION,
  PUCKS_PER_SIDE,
  RAIL_RESTITUTION,
  SOLVER_ITERATIONS,
  STOP_SPEED_THRESHOLD,
  WOOD_FRICTION_DECEL,
  type SlingPuck,
  type SlingPuckConfig,
  type SlingPuckCounts,
  type SlingPuckEvent,
  type SlingPuckGameState,
  type SlingPuckSide,
} from './slingPuckTypes';

const GATE_CORNERS = [
  { x: GATE_LEFT_CORNER_X, y: DIVIDER_Y, r: GATE_CORNER_RADIUS },
  { x: GATE_RIGHT_CORNER_X, y: DIVIDER_Y, r: GATE_CORNER_RADIUS },
] as const;

export function createInitialPucks(): SlingPuck[] {
  const pucks: SlingPuck[] = [];
  const spacing = 80;
  const startX = PLAY_CENTER_X - ((PUCKS_PER_SIDE - 1) * spacing) / 2;

  // Line pucks cleanly just in front of each elastic band ready to pull back & sling
  const p1Y = P1_BAND_Y - PUCK_RADIUS - 4;
  const p2Y = P2_BAND_Y + PUCK_RADIUS + 4;

  // Player 1 (bottom half) — IDs 1..5
  for (let i = 0; i < PUCKS_PER_SIDE; i += 1) {
    pucks.push({
      id: i + 1,
      x: startX + i * spacing,
      y: p1Y,
      vx: 0,
      vy: 0,
      side: 'p1',
      initialOwner: 'p1',
      spinAngle: 0,
      angularVel: 0,
    });
  }

  // Player 2 (top half) — IDs 6..10
  for (let i = 0; i < PUCKS_PER_SIDE; i += 1) {
    pucks.push({
      id: PUCKS_PER_SIDE + i + 1,
      x: startX + i * spacing,
      y: p2Y,
      vx: 0,
      vy: 0,
      side: 'p2',
      initialOwner: 'p2',
      spinAngle: 0,
      angularVel: 0,
    });
  }

  return pucks;
}

export function createNewSlingPuckGame(config: SlingPuckConfig): SlingPuckGameState {
  const pucks = createInitialPucks();
  return {
    config: {
      p1Name: config.p1Name.trim().slice(0, 18) || 'Player 1',
      p2Name: config.p2Name.trim().slice(0, 18) || 'Player 2',
    },
    pucks,
    phase: 'countdown',
    winner: null,
    counts: countPucksBySide(pucks),
    stats: {
      p1Slings: 0,
      p2Slings: 0,
      totalSlings: 0,
      durationMs: 0,
    },
  };
}

export function countPucksBySide(pucks: ReadonlyArray<SlingPuck>): SlingPuckCounts {
  let p1 = 0;
  let p2 = 0;
  for (let i = 0; i < pucks.length; i += 1) {
    if (pucks[i].side === 'p1') p1 += 1;
    else p2 += 1;
  }
  return { p1, p2 };
}

export function checkSlingPuckWinner(pucks: ReadonlyArray<SlingPuck>): SlingPuckSide | null {
  const counts = countPucksBySide(pucks);
  if (counts.p1 === 0) return 'p1';
  if (counts.p2 === 0) return 'p2';
  return null;
}

export function getSideBandY(side: SlingPuckSide): number {
  return side === 'p1' ? P1_BAND_Y : P2_BAND_Y;
}

/**
 * True physical check: is the puck pulled into that player's back sling pocket
 * (behind the elastic band line)? Only then does the rubber band stretch and engage.
 */
export function getBandStretchDepth(side: SlingPuckSide, puckY: number): number {
  const bandY = getSideBandY(side);
  const raw = side === 'p1' ? puckY - bandY : bandY - puckY;
  return Math.max(0, Math.min(MAX_BAND_STRETCH, raw));
}

export function isPuckBehindBand(side: SlingPuckSide, puckY: number): boolean {
  return getBandStretchDepth(side, puckY) > 0;
}

/**
 * Physical band-engagement rule: a puck only catches and stretches the elastic band if the drag
 * started on/in front of the band line (or the puck is first slid forward past the band line).
 * Grabbing a puck already sitting behind the band does NOT magically connect the band to it.
 */
export function updateDragBandArmed(
  side: SlingPuckSide,
  puckY: number,
  wasArmed: boolean,
): boolean {
  if (wasArmed) return true;
  const bandY = getSideBandY(side);
  return side === 'p1' ? puckY <= bandY + 1 : puckY >= bandY - 1;
}

/**
 * Clamps a dragged puck cleanly inside its owner's half so players can never
 * drag a puck directly across the center divider wall or outside the outer rails.
 */
export function clampPuckDragPosition(
  side: SlingPuckSide,
  x: number,
  y: number,
): { x: number; y: number } {
  const minX = PLAY_MIN_X + PUCK_RADIUS;
  const maxX = PLAY_MAX_X - PUCK_RADIUS;
  const clampedX = Math.max(minX, Math.min(maxX, x));

  if (side === 'p1') {
    const minY = DIVIDER_BOTTOM_Y + PUCK_RADIUS + 1;
    const maxY = PLAY_MAX_Y - PUCK_RADIUS;
    return { x: clampedX, y: Math.max(minY, Math.min(maxY, y)) };
  }

  const minY = PLAY_MIN_Y + PUCK_RADIUS;
  const maxY = DIVIDER_TOP_Y - PUCK_RADIUS - 1;
  return { x: clampedX, y: Math.max(minY, Math.min(maxY, y)) };
}

export interface BandLaunchResult {
  engaged: boolean;
  canLaunch: boolean;
  vx: number;
  vy: number;
  dirX: number;
  dirY: number;
  power: number;
  stretch: number;
}

/**
 * Computes realistic tabletop Sling Puck launch velocity from a puck's position behind its band.
 * - If the puck is in front of the band line, returns `engaged: false, canLaunch: false`.
 * - If behind the band line, velocity points STRICTLY FORWARD toward the opponent's half
 *   with controllable natural elastic aiming and realistic speed (560–1560 px/s).
 */
export function computeBandLaunchVelocity(
  side: SlingPuckSide,
  puckX: number,
  puckY: number,
): BandLaunchResult {
  const forwardSign = side === 'p1' ? -1 : 1;
  const stretch = getBandStretchDepth(side, puckY);

  if (stretch <= 0) {
    return {
      engaged: false,
      canLaunch: false,
      vx: 0,
      vy: 0,
      dirX: 0,
      dirY: forwardSign,
      power: 0,
      stretch: 0,
    };
  }

  // Normalized power from stretch depth behind the band line
  const power = Math.max(0, Math.min(1, stretch / MAX_BAND_STRETCH));

  // Realistic rubber-band aim vector: smoothly proportional to lateral offset from center
  // without whipping sharply sideways on small pulls near the band.
  const steerX = (PLAY_CENTER_X - puckX) * 0.85;
  const forwardRefY = Math.max(135, stretch * 1.75);
  const rawLen = Math.hypot(steerX, forwardRefY);
  let nx = steerX / rawLen;
  let ny = (forwardRefY / rawLen) * forwardSign;

  // Clamp horizontal sin component so shots ALWAYS fire cleanly forward toward the opponent
  if (Math.abs(nx) > MAX_AIM_ANGLE_SIN) {
    nx = Math.sign(nx) * MAX_AIM_ANGLE_SIN;
    ny = Math.sqrt(1 - nx * nx) * forwardSign;
  }

  if (stretch < MIN_BAND_STRETCH) {
    return {
      engaged: true,
      canLaunch: false,
      vx: 0,
      vy: 0,
      dirX: nx,
      dirY: ny,
      power,
      stretch,
    };
  }

  // Smooth progressive elastic response: light pulls glide cleanly through the gate,
  // medium pulls reach the opposite side, full pulls slam the back wall briskly (~0.55-0.65s).
  const speed = MIN_LAUNCH_SPEED + (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED) * Math.pow(power, 0.82);

  return {
    engaged: true,
    canLaunch: true,
    vx: nx * speed,
    vy: ny * speed,
    dirX: nx,
    dirY: ny,
    power,
    stretch,
  };
}

/**
 * Clamps gentle drag-flick momentum when a player releases a puck IN FRONT of the elastic band.
 */
export function clampFlickVelocity(vx: number, vy: number): { vx: number; vy: number } {
  const speed = Math.hypot(vx, vy);
  if (speed <= 40) return { vx: 0, vy: 0 };
  if (speed <= MAX_FLICK_SPEED) return { vx, vy };
  const scale = MAX_FLICK_SPEED / speed;
  return { vx: vx * scale, vy: vy * scale };
}

/**
 * Deterministic fallback normal when two pucks occupy identical coordinates so
 * stacked clusters always burst apart cleanly instead of dividing by zero.
 */
function fallbackSeparationNormal(aId: number, bId: number): { nx: number; ny: number } {
  const golden = 2.399963229728653; // ~137.5 deg spreads stacked clusters evenly
  const angle = (aId * 3 + bId * 7) * golden;
  return { nx: Math.cos(angle), ny: Math.sin(angle) };
}

/**
 * Position-only outer rail clamp (used by iterative no-overlap solver passes).
 */
function clampPositionToOuterRails(puck: SlingPuck): void {
  const minX = PLAY_MIN_X + PUCK_RADIUS;
  const maxX = PLAY_MAX_X - PUCK_RADIUS;
  const minY = PLAY_MIN_Y + PUCK_RADIUS;
  const maxY = PLAY_MAX_Y - PUCK_RADIUS;
  if (puck.x < minX) puck.x = minX;
  else if (puck.x > maxX) puck.x = maxX;
  if (puck.y < minY) puck.y = minY;
  else if (puck.y > maxY) puck.y = maxY;
}

/**
 * Position-only divider rect & rounded gate corner pushout (used by iterative solver passes).
 */
function pushOutOfDivider(puck: SlingPuck): void {
  // Left straight divider segment
  pushOutOfRect(puck, PLAY_MIN_X, GATE_LEFT_CORNER_X, DIVIDER_TOP_Y, DIVIDER_BOTTOM_Y);
  // Right straight divider segment
  pushOutOfRect(puck, GATE_RIGHT_CORNER_X, PLAY_MAX_X, DIVIDER_TOP_Y, DIVIDER_BOTTOM_Y);
  // Rounded gate corner bumpers
  for (let i = 0; i < GATE_CORNERS.length; i += 1) {
    const c = GATE_CORNERS[i];
    const dx = puck.x - c.x;
    const dy = puck.y - c.y;
    const minDist = PUCK_RADIUS + c.r;
    const distSq = dx * dx + dy * dy;
    if (distSq < minDist * minDist) {
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const pen = minDist - dist;
        puck.x += (dx / dist) * pen;
        puck.y += (dy / dist) * pen;
      } else {
        puck.y = puck.side === 'p1' ? DIVIDER_BOTTOM_Y + PUCK_RADIUS : DIVIDER_TOP_Y - PUCK_RADIUS;
      }
    }
  }
}

function pushOutOfRect(
  puck: SlingPuck,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): void {
  const closestX = Math.max(minX, Math.min(maxX, puck.x));
  const closestY = Math.max(minY, Math.min(maxY, puck.y));
  const dx = puck.x - closestX;
  const dy = puck.y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= PUCK_RADIUS * PUCK_RADIUS) return;

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const pen = PUCK_RADIUS - dist;
    puck.x += (dx / dist) * pen;
    puck.y += (dy / dist) * pen;
  } else {
    puck.y = puck.y >= DIVIDER_Y ? DIVIDER_BOTTOM_Y + PUCK_RADIUS : DIVIDER_TOP_Y - PUCK_RADIUS;
  }
}

/**
 * Hard positional no-overlap solver: runs iterative passes (with early exit once converged)
 * enforcing circle-circle separation (`dist >= 2 * PUCK_RADIUS`), outer rails, and divider bounds.
 */
export function separateAllPucks(
  pucks: SlingPuck[],
  draggedPuckIds?: ReadonlySet<number>,
  iterations: number = SOLVER_ITERATIONS,
  preferredAnchorId?: number,
): void {
  const n = pucks.length;
  const minDistSq = PUCK_DIAMETER * PUCK_DIAMETER;
  const maxPasses = Math.max(iterations, 24);

  for (let iter = 0; iter < maxPasses; iter += 1) {
    let hadOverlap = false;
    // Allow anchors to yield after pass 3 so tight wall corners never wedge overlapping pucks
    const softenAnchors = iter >= 3;

    for (let i = 0; i < n; i += 1) {
      const a = pucks[i];
      const aAnchored =
        !softenAnchors && (a.id === preferredAnchorId || Boolean(draggedPuckIds?.has(a.id)));

      for (let j = i + 1; j < n; j += 1) {
        const b = pucks[j];
        const bAnchored =
          !softenAnchors && (b.id === preferredAnchorId || Boolean(draggedPuckIds?.has(b.id)));

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDistSq - 1e-4) continue;

        let nx: number;
        let ny: number;
        let dist: number;
        if (distSq > 1e-8) {
          dist = Math.sqrt(distSq);
          nx = dx / dist;
          ny = dy / dist;
        } else {
          const fb = fallbackSeparationNormal(a.id, b.id);
          dist = 0;
          nx = fb.nx;
          ny = fb.ny;
        }

        const overlap = PUCK_DIAMETER - dist;
        if (overlap > 0.02) hadOverlap = true;

        if (aAnchored && !bAnchored) {
          b.x += nx * overlap;
          b.y += ny * overlap;
          pushOutOfDivider(b);
          clampPositionToOuterRails(b);
          const rdx = b.x - a.x;
          const rdy = b.y - a.y;
          const rDist = Math.hypot(rdx, rdy);
          if (rDist < PUCK_DIAMETER - 1e-3) {
            const rem = PUCK_DIAMETER - rDist;
            const rnx = rDist > 1e-6 ? rdx / rDist : nx;
            const rny = rDist > 1e-6 ? rdy / rDist : ny;
            a.x -= rnx * rem;
            a.y -= rny * rem;
            pushOutOfDivider(a);
            clampPositionToOuterRails(a);
          }
        } else if (!aAnchored && bAnchored) {
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          pushOutOfDivider(a);
          clampPositionToOuterRails(a);
          const rdx = b.x - a.x;
          const rdy = b.y - a.y;
          const rDist = Math.hypot(rdx, rdy);
          if (rDist < PUCK_DIAMETER - 1e-3) {
            const rem = PUCK_DIAMETER - rDist;
            const rnx = rDist > 1e-6 ? rdx / rDist : nx;
            const rny = rDist > 1e-6 ? rdy / rDist : ny;
            b.x += rnx * rem;
            b.y += rny * rem;
            pushOutOfDivider(b);
            clampPositionToOuterRails(b);
          }
        } else {
          const half = overlap * 0.5;
          a.x -= nx * half;
          a.y -= ny * half;
          b.x += nx * half;
          b.y += ny * half;
        }
      }
    }

    // Clamp every puck back inside rails and outside divider after each pass
    for (let i = 0; i < n; i += 1) {
      const p = pucks[i];
      if (draggedPuckIds?.has(p.id)) {
        const clamped = clampPuckDragPosition(p.side, p.x, p.y);
        p.x = clamped.x;
        p.y = clamped.y;
      } else {
        pushOutOfDivider(p);
        clampPositionToOuterRails(p);
      }
    }

    if (!hadOverlap) break;
  }
}

/**
 * Moves a dragged puck toward `(targetX, targetY)` while enforcing hard circle-circle separation:
 * dragging into another puck smoothly bumps it along the contact normal with realistic momentum
 * (never stacking or leaving static teleports), while stopping cleanly if pinned against a wall.
 */
export function resolveDraggedPuckPosition(
  pucks: SlingPuck[],
  draggedPuckId: number,
  targetX: number,
  targetY: number,
  draggedPuckIds?: ReadonlySet<number>,
  dragVelX: number = 0,
  dragVelY: number = 0,
): SlingPuck | undefined {
  const dragged = pucks.find((p) => p.id === draggedPuckId);
  if (!dragged) return undefined;

  const clamped = clampPuckDragPosition(dragged.side, targetX, targetY);
  const moveDx = clamped.x - dragged.x;
  const moveDy = clamped.y - dragged.y;
  dragged.x = clamped.x;
  dragged.y = clamped.y;
  dragged.vx = 0;
  dragged.vy = 0;

  // Transfer realistic bump impulse to any non-dragged puck touched by the held puck
  const minDistSq = PUCK_DIAMETER * PUCK_DIAMETER;
  for (let i = 0; i < pucks.length; i += 1) {
    const other = pucks[i];
    if (other.id === draggedPuckId || draggedPuckIds?.has(other.id)) continue;
    const dx = other.x - dragged.x;
    const dy = other.y - dragged.y;
    const distSq = dx * dx + dy * dy;
    if (distSq < minDistSq) {
      const dist = distSq > 1e-8 ? Math.sqrt(distSq) : 0;
      const nx = dist > 1e-8 ? dx / dist : 1;
      const ny = dist > 1e-8 ? dy / dist : 0;
      // Nudge velocity along the contact normal based on finger drag speed (capped gently)
      const projSpeed = Math.max(0, dragVelX * nx + dragVelY * ny);
      const bump = Math.min(340, Math.max(95, projSpeed * 0.68 + Math.hypot(moveDx, moveDy) * 8));
      const curVn = other.vx * nx + other.vy * ny;
      if (curVn < bump) {
        const delta = bump - curVn;
        other.vx += nx * delta;
        other.vy += ny * delta;
      }
    }
  }

  separateAllPucks(pucks, draggedPuckIds, SOLVER_ITERATIONS + 1, draggedPuckId);
  const reClamped = clampPuckDragPosition(dragged.side, dragged.x, dragged.y);
  dragged.x = reClamped.x;
  dragged.y = reClamped.y;
  return dragged;
}

/**
 * Resolves circle vs axis-aligned solid rectangle for the two straight divider segments.
 */
function resolveDividerRect(
  puck: SlingPuck,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  events: SlingPuckEvent[],
): void {
  const closestX = Math.max(minX, Math.min(maxX, puck.x));
  const closestY = Math.max(minY, Math.min(maxY, puck.y));
  const dx = puck.x - closestX;
  const dy = puck.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= PUCK_RADIUS * PUCK_RADIUS) return;

  let nx: number;
  let ny: number;
  let penetration: number;

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    nx = dx / dist;
    ny = dy / dist;
    penetration = PUCK_RADIUS - dist;
  } else {
    nx = 0;
    ny = puck.y >= DIVIDER_Y ? 1 : -1;
    penetration = PUCK_RADIUS + (DIVIDER_BOTTOM_Y - DIVIDER_TOP_Y) * 0.5;
  }

  puck.x += nx * penetration;
  puck.y += ny * penetration;

  const vn = puck.vx * nx + puck.vy * ny;
  if (vn < 0) {
    const tx = -ny;
    const ty = nx;
    const vt = puck.vx * tx + puck.vy * ty;
    puck.vx -= (1 + DIVIDER_RESTITUTION) * vn * nx;
    puck.vy -= (1 + DIVIDER_RESTITUTION) * vn * ny;
    puck.vx -= vt * 0.025 * tx;
    puck.vy -= vt * 0.025 * ty;
    puck.angularVel = puck.angularVel * 0.65 + (vt / PUCK_RADIUS) * 0.35;

    const impact = Math.abs(vn);
    if (impact > 40) {
      events.push({
        type: 'divider_hit',
        intensity: Math.min(1, impact / 1200),
        x: closestX,
        y: closestY,
        puckId: puck.id,
      });
    }
  }
}

/**
 * Resolves circle vs rounded gate corner circle bumper so near-miss shots deflect naturally.
 */
function resolveGateCorner(
  puck: SlingPuck,
  cx: number,
  cy: number,
  cr: number,
  events: SlingPuckEvent[],
): void {
  const dx = puck.x - cx;
  const dy = puck.y - cy;
  const minDist = PUCK_RADIUS + cr;
  const distSq = dx * dx + dy * dy;

  if (distSq >= minDist * minDist || distSq < 1e-8) return;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const ny = dy / dist;
  const penetration = minDist - dist;

  puck.x += nx * penetration;
  puck.y += ny * penetration;

  const vn = puck.vx * nx + puck.vy * ny;
  if (vn < 0) {
    puck.vx -= (1 + DIVIDER_RESTITUTION) * vn * nx;
    puck.vy -= (1 + DIVIDER_RESTITUTION) * vn * ny;
    const impact = Math.abs(vn);
    if (impact > 40) {
      events.push({
        type: 'divider_hit',
        intensity: Math.min(1, impact / 1150),
        x: cx + nx * cr,
        y: cy + ny * cr,
        puckId: puck.id,
      });
    }
  }
}

function resolveOuterRails(puck: SlingPuck, events: SlingPuckEvent[]): void {
  const minX = PLAY_MIN_X + PUCK_RADIUS;
  const maxX = PLAY_MAX_X - PUCK_RADIUS;
  const minY = PLAY_MIN_Y + PUCK_RADIUS;
  const maxY = PLAY_MAX_Y - PUCK_RADIUS;

  if (puck.x < minX) {
    puck.x = minX;
    if (puck.vx < 0) {
      const impact = Math.abs(puck.vx);
      puck.vx = -puck.vx * RAIL_RESTITUTION;
      puck.vy *= 0.98;
      if (impact > 40) {
        events.push({
          type: 'rail_hit',
          intensity: Math.min(1, impact / 1200),
          x: PLAY_MIN_X,
          y: puck.y,
          puckId: puck.id,
        });
      }
    }
  } else if (puck.x > maxX) {
    puck.x = maxX;
    if (puck.vx > 0) {
      const impact = Math.abs(puck.vx);
      puck.vx = -puck.vx * RAIL_RESTITUTION;
      puck.vy *= 0.98;
      if (impact > 40) {
        events.push({
          type: 'rail_hit',
          intensity: Math.min(1, impact / 1200),
          x: PLAY_MAX_X,
          y: puck.y,
          puckId: puck.id,
        });
      }
    }
  }

  if (puck.y < minY) {
    puck.y = minY;
    if (puck.vy < 0) {
      const impact = Math.abs(puck.vy);
      puck.vy = -puck.vy * RAIL_RESTITUTION;
      puck.vx *= 0.98;
      if (impact > 40) {
        events.push({
          type: 'rail_hit',
          intensity: Math.min(1, impact / 1200),
          x: puck.x,
          y: PLAY_MIN_Y,
          puckId: puck.id,
        });
      }
    }
  } else if (puck.y > maxY) {
    puck.y = maxY;
    if (puck.vy > 0) {
      const impact = Math.abs(puck.vy);
      puck.vy = -puck.vy * RAIL_RESTITUTION;
      puck.vx *= 0.98;
      if (impact > 40) {
        events.push({
          type: 'rail_hit',
          intensity: Math.min(1, impact / 1200),
          x: puck.x,
          y: PLAY_MAX_Y,
          puckId: puck.id,
        });
      }
    }
  }
}

export interface StepPhysicsResult {
  events: SlingPuckEvent[];
  counts: SlingPuckCounts;
  winner: SlingPuckSide | null;
}

/**
 * Pure deterministic fixed-timestep physics update with dynamic speed-scaled substeps:
 *   `steps = Math.max(8, Math.ceil((maxSpeed * dt) / (PUCK_RADIUS * 0.35)))`
 * Guarantees zero tunneling at explosive Fast Sling Puck velocities and zero puck stacking.
 */
export function stepSlingPuckPhysics(
  pucks: SlingPuck[],
  dt: number = FIXED_DT,
  minSubsteps: number = PHYSICS_SUBSTEPS,
  draggedPuckIds?: ReadonlySet<number>,
): StepPhysicsResult {
  let maxSpeed = 0;
  for (let i = 0; i < pucks.length; i += 1) {
    if (draggedPuckIds?.has(pucks[i].id)) continue;
    const spd = Math.hypot(pucks[i].vx, pucks[i].vy);
    if (spd > maxSpeed) maxSpeed = spd;
  }

  const dynamicSubsteps = Math.max(
    8,
    minSubsteps,
    Math.ceil((maxSpeed * dt) / (PUCK_RADIUS * 0.35)),
  );
  const subDt = dt / dynamicSubsteps;
  const dampingFactor = Math.exp(-LINEAR_DAMPING * subDt);
  const events: SlingPuckEvent[] = [];

  for (let s = 0; s < dynamicSubsteps; s += 1) {
    // 1. Integrate positions + low waxed-wood friction
    for (let i = 0; i < pucks.length; i += 1) {
      const p = pucks[i];
      if (draggedPuckIds?.has(p.id)) {
        p.vx = 0;
        p.vy = 0;
        continue;
      }

      p.x += p.vx * subDt;
      p.y += p.vy * subDt;
      p.spinAngle += p.angularVel * subDt;
      p.angularVel *= dampingFactor;

      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 0) {
        const dampedSpeed = speed * dampingFactor;
        const nextSpeed = Math.max(0, dampedSpeed - WOOD_FRICTION_DECEL * subDt);
        if (nextSpeed <= STOP_SPEED_THRESHOLD) {
          p.vx = 0;
          p.vy = 0;
          p.angularVel *= 0.5;
        } else {
          const scale = nextSpeed / speed;
          p.vx *= scale;
          p.vy *= scale;
        }
      }
    }

    // 2. Puck-to-puck elastic impulse transfer (0.90 restitution scatters neighboring pucks briskly)
    const n = pucks.length;
    for (let i = 0; i < n; i += 1) {
      const a = pucks[i];
      const aDragged = Boolean(draggedPuckIds?.has(a.id));
      for (let j = i + 1; j < n; j += 1) {
        const b = pucks[j];
        const bDragged = Boolean(draggedPuckIds?.has(b.id));

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        if (distSq >= PUCK_DIAMETER * PUCK_DIAMETER) continue;

        let nx: number;
        let ny: number;
        let dist: number;
        if (distSq > 1e-8) {
          dist = Math.sqrt(distSq);
          nx = dx / dist;
          ny = dy / dist;
        } else {
          const fb = fallbackSeparationNormal(a.id, b.id);
          dist = 0;
          nx = fb.nx;
          ny = fb.ny;
        }

        const overlap = PUCK_DIAMETER - dist;
        if (aDragged && !bDragged) {
          b.x += nx * overlap;
          b.y += ny * overlap;
        } else if (!aDragged && bDragged) {
          a.x -= nx * overlap;
          a.y -= ny * overlap;
        } else {
          const half = overlap * 0.5;
          a.x -= nx * half;
          a.y -= ny * half;
          b.x += nx * half;
          b.y += ny * half;
        }

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relVelNormal = rvx * nx + rvy * ny;
        if (relVelNormal < 0) {
          if (aDragged && !bDragged) {
            const jImp = -(1 + PUCK_RESTITUTION) * relVelNormal;
            b.vx += jImp * nx;
            b.vy += jImp * ny;
          } else if (!aDragged && bDragged) {
            const jImp = -(1 + PUCK_RESTITUTION) * relVelNormal;
            a.vx -= jImp * nx;
            a.vy -= jImp * ny;
          } else if (!aDragged && !bDragged) {
            const jImp = -(1 + PUCK_RESTITUTION) * relVelNormal * 0.5;
            a.vx -= jImp * nx;
            a.vy -= jImp * ny;
            b.vx += jImp * nx;
            b.vy += jImp * ny;
            const tx = -ny;
            const ty = nx;
            const rvt = rvx * tx + rvy * ty;
            a.angularVel += (rvt / PUCK_RADIUS) * 0.14;
            b.angularVel -= (rvt / PUCK_RADIUS) * 0.14;
          }

          const impact = Math.abs(relVelNormal);
          if (impact > 40) {
            events.push({
              type: 'puck_hit',
              intensity: Math.min(1, impact / 1250),
              x: (a.x + b.x) * 0.5,
              y: (a.y + b.y) * 0.5,
              puckId: a.id,
            });
          }
        }
      }
    }

    // 3. Center divider straight walls, rounded gate corners, and outer rails (with velocity bounce)
    for (let i = 0; i < pucks.length; i += 1) {
      const p = pucks[i];
      if (draggedPuckIds?.has(p.id)) {
        const clamped = clampPuckDragPosition(p.side, p.x, p.y);
        p.x = clamped.x;
        p.y = clamped.y;
        continue;
      }

      resolveDividerRect(p, PLAY_MIN_X, GATE_LEFT_CORNER_X, DIVIDER_TOP_Y, DIVIDER_BOTTOM_Y, events);
      resolveDividerRect(
        p,
        GATE_RIGHT_CORNER_X,
        PLAY_MAX_X,
        DIVIDER_TOP_Y,
        DIVIDER_BOTTOM_Y,
        events,
      );
      resolveGateCorner(p, GATE_CORNERS[0].x, GATE_CORNERS[0].y, GATE_CORNERS[0].r, events);
      resolveGateCorner(p, GATE_CORNERS[1].x, GATE_CORNERS[1].y, GATE_CORNERS[1].r, events);
      resolveOuterRails(p, events);
    }

    // 4. Hard positional solver passes guarantee zero stacking in tight wall/corner clusters
    // Use compact pass count during active substeps for smooth motion (no jittery 28-pass snaps).
    separateAllPucks(pucks, draggedPuckIds, SOLVER_ITERATIONS);
  }

  // 5. Side ownership flips whenever a puck's center crosses the gate midline
  for (let i = 0; i < pucks.length; i += 1) {
    const p = pucks[i];
    if (draggedPuckIds?.has(p.id)) continue;
    const nextSide: SlingPuckSide = p.y > DIVIDER_Y ? 'p1' : 'p2';
    if (nextSide !== p.side) {
      p.side = nextSide;
      events.push({
        type: 'gate_cross',
        intensity: Math.min(1, Math.hypot(p.vx, p.vy) / 1300),
        x: p.x,
        y: DIVIDER_Y,
        puckId: p.id,
      });
    }
  }

  const counts = countPucksBySide(pucks);
  const winner: SlingPuckSide | null =
    counts.p1 === 0 ? 'p1' : counts.p2 === 0 ? 'p2' : null;

  return { events, counts, winner };
}
