import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkSlingPuckWinner,
  clampFlickVelocity,
  clampPuckDragPosition,
  computeBandLaunchVelocity,
  countPucksBySide,
  createInitialPucks,
  getBandStretchDepth,
  isPuckBehindBand,
  resolveDraggedPuckPosition,
  separateAllPucks,
  stepSlingPuckPhysics,
  updateDragBandArmed,
} from './slingPuckPhysics';
import {
  BOARD_H,
  DIVIDER_BOTTOM_Y,
  DIVIDER_TOP_Y,
  DIVIDER_Y,
  FIXED_DT,
  GATE_LEFT_CORNER_X,
  GATE_LEFT_X,
  GATE_RIGHT_CORNER_X,
  GATE_RIGHT_X,
  MAX_BAND_STRETCH,
  MAX_FLICK_SPEED,
  MAX_LAUNCH_SPEED,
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
  type SlingPuck,
} from './slingPuckTypes';

function makePuck(
  overrides: Partial<SlingPuck> & { id: number; x: number; y: number; side: 'p1' | 'p2' },
): SlingPuck {
  return {
    vx: 0,
    vy: 0,
    initialOwner: overrides.side,
    spinAngle: 0,
    angularVel: 0,
    ...overrides,
  };
}

test('initial rack has 5 non-overlapping pucks per side inside board boundaries', () => {
  const pucks = createInitialPucks();
  assert.equal(pucks.length, 10);

  const counts = countPucksBySide(pucks);
  assert.equal(counts.p1, 5);
  assert.equal(counts.p2, 5);
  assert.equal(checkSlingPuckWinner(pucks), null);

  for (let i = 0; i < pucks.length; i += 1) {
    const p = pucks[i];
    assert.ok(p.x - PUCK_RADIUS >= PLAY_MIN_X, `puck ${p.id} inside left rail`);
    assert.ok(p.x + PUCK_RADIUS <= PLAY_MAX_X, `puck ${p.id} inside right rail`);
    assert.ok(p.y - PUCK_RADIUS >= PLAY_MIN_Y, `puck ${p.id} inside top rail`);
    assert.ok(p.y + PUCK_RADIUS <= PLAY_MAX_Y, `puck ${p.id} inside bottom rail`);
    if (p.side === 'p1') {
      assert.ok(p.y - PUCK_RADIUS > DIVIDER_BOTTOM_Y, `p1 puck ${p.id} below divider`);
    } else {
      assert.ok(p.y + PUCK_RADIUS < DIVIDER_TOP_Y, `p2 puck ${p.id} above divider`);
    }

    for (let j = i + 1; j < pucks.length; j += 1) {
      const other = pucks[j];
      const dist = Math.hypot(p.x - other.x, p.y - other.y);
      assert.ok(dist >= PUCK_DIAMETER - 1e-6, `pucks ${p.id} and ${other.id} must not overlap`);
    }
  }
});

test('100% shot aimed at the solid center divider wall bounces back without tunneling', () => {
  const wallX = PLAY_MIN_X + 80; // squarely in front of the left divider wall (far from center gate)
  const launch = computeBandLaunchVelocity('p1', PLAY_CENTER_X, P1_BAND_Y + MAX_BAND_STRETCH);
  assert.equal(launch.canLaunch, true);

  const pucks: SlingPuck[] = [
    makePuck({ id: 1, x: wallX, y: DIVIDER_BOTTOM_Y + 120, vy: -MAX_LAUNCH_SPEED, side: 'p1' }),
    makePuck({ id: 2, x: PLAY_CENTER_X, y: PLAY_MIN_Y + 90, side: 'p2' }),
  ];

  let sawDividerRebound = false;
  for (let tick = 0; tick < 60; tick += 1) {
    stepSlingPuckPhysics(pucks, FIXED_DT, PHYSICS_SUBSTEPS);
    assert.ok(
      pucks[0].y >= DIVIDER_BOTTOM_Y + PUCK_RADIUS - 0.5,
      `puck must never tunnel through solid divider wall (y=${pucks[0].y})`,
    );
    assert.equal(pucks[0].side, 'p1');
    if (pucks[0].vy > 0) {
      sawDividerRebound = true;
    }
  }
  assert.ok(sawDividerRebound, 'puck must rebound cleanly off the divider wall');
});

test('25% pullback crosses at least 65% of BOARD_H and enters opponent half', () => {
  const startY = P1_BAND_Y + MAX_BAND_STRETCH * 0.25;
  const launch = computeBandLaunchVelocity('p1', PLAY_CENTER_X, startY);
  assert.equal(launch.engaged, true);
  assert.equal(launch.canLaunch, true);

  const pucks: SlingPuck[] = [
    makePuck({
      id: 1,
      x: PLAY_CENTER_X,
      y: startY,
      vx: launch.vx,
      vy: launch.vy,
      side: 'p1',
    }),
    makePuck({ id: 2, x: PLAY_MIN_X + 60, y: PLAY_MIN_Y + 60, side: 'p2' }),
  ];

  let maxTravel = 0;
  let crossedMidline = false;
  for (let tick = 0; tick < 180; tick += 1) {
    stepSlingPuckPhysics(pucks, FIXED_DT, PHYSICS_SUBSTEPS);
    const travel = startY - pucks[0].y;
    if (travel > maxTravel) maxTravel = travel;
    if (pucks[0].y < DIVIDER_Y) crossedMidline = true;
  }

  assert.ok(crossedMidline, '25% pullback must cross the center midline');
  assert.ok(
    maxTravel >= BOARD_H * 0.65,
    `25% pullback must travel >= 65% of BOARD_H (${BOARD_H * 0.65}px), got ${maxTravel.toFixed(1)}px`,
  );
});

test('50% pullback flies through the gate, hits opponent back wall, and rebounds', () => {
  const startY = P1_BAND_Y + MAX_BAND_STRETCH * 0.5;
  const launch = computeBandLaunchVelocity('p1', PLAY_CENTER_X, startY);
  assert.equal(launch.canLaunch, true);

  const pucks: SlingPuck[] = [
    makePuck({
      id: 1,
      x: PLAY_CENTER_X,
      y: startY,
      vx: launch.vx,
      vy: launch.vy,
      side: 'p1',
    }),
    makePuck({ id: 2, x: PLAY_MIN_X + 60, y: PLAY_MIN_Y + 60, side: 'p2' }),
  ];

  let hitOppositeWall = false;
  let reboundedAfterWall = false;
  for (let tick = 0; tick < 120; tick += 1) {
    const res = stepSlingPuckPhysics(pucks, FIXED_DT, PHYSICS_SUBSTEPS);
    if (res.events.some((e) => e.type === 'rail_hit' && e.y === PLAY_MIN_Y)) {
      hitOppositeWall = true;
    }
    if (hitOppositeWall && pucks[0].vy > 60) {
      reboundedAfterWall = true;
      break;
    }
  }

  assert.ok(hitOppositeWall, '50% pullback must slam the opposite back wall');
  assert.ok(reboundedAfterWall, '50% pullback must rebound briskly off the opposite back wall');
});

test('100% pullback reaches opposite back wall smoothly (~0.6-0.8s) and rebounds', () => {
  const startY = P1_BAND_Y + MAX_BAND_STRETCH;
  const launch = computeBandLaunchVelocity('p1', PLAY_CENTER_X, startY);
  assert.equal(launch.canLaunch, true);

  const pucks: SlingPuck[] = [
    makePuck({
      id: 1,
      x: PLAY_CENTER_X,
      y: startY,
      vx: launch.vx,
      vy: launch.vy,
      side: 'p1',
    }),
    makePuck({ id: 2, x: PLAY_MIN_X + 60, y: PLAY_MIN_Y + 60, side: 'p2' }),
  ];

  let hitTimeSec: number | null = null;
  let rebounded = false;
  for (let tick = 1; tick <= 80; tick += 1) {
    const res = stepSlingPuckPhysics(pucks, FIXED_DT, PHYSICS_SUBSTEPS);
    if (hitTimeSec === null && res.events.some((e) => e.type === 'rail_hit' && e.y === PLAY_MIN_Y)) {
      hitTimeSec = tick * FIXED_DT;
    }
    if (hitTimeSec !== null && pucks[0].vy > 100) {
      rebounded = true;
      break;
    }
  }

  assert.ok(hitTimeSec !== null, '100% pullback must hit the opposite back wall');
  assert.ok(
    hitTimeSec! >= 0.45 && hitTimeSec! <= 0.85,
    `100% pullback must reach opposite back wall smoothly in 0.45-0.85s (got ${hitTimeSec!.toFixed(3)}s)`,
  );
  assert.ok(rebounded, '100% pullback must rebound briskly after hitting opposite back wall');
});

test('rapidly placing and dragging 5 pucks at identical coordinates leaves zero overlapping pairs', () => {
  const targetX = PLAY_CENTER_X;
  const targetY = PLAY_MAX_Y - PUCK_RADIUS;
  const pucks: SlingPuck[] = [
    makePuck({ id: 1, x: targetX, y: targetY, side: 'p1' }),
    makePuck({ id: 2, x: targetX, y: targetY, side: 'p1' }),
    makePuck({ id: 3, x: targetX, y: targetY, side: 'p1' }),
    makePuck({ id: 4, x: targetX, y: targetY, side: 'p1' }),
    makePuck({ id: 5, x: targetX, y: targetY, side: 'p1' }),
  ];

  // Solve cluster dropped directly on top of one another on the bottom wall
  separateAllPucks(pucks, undefined, 8);

  for (let i = 0; i < pucks.length; i += 1) {
    for (let j = i + 1; j < pucks.length; j += 1) {
      const d = Math.hypot(pucks[i].x - pucks[j].x, pucks[i].y - pucks[j].y);
      assert.ok(
        d >= PUCK_DIAMETER - 0.1,
        `cluster pucks ${pucks[i].id} & ${pucks[j].id} overlapped (dist=${d.toFixed(2)})`,
      );
    }
  }

  // Now actively drag each of the 5 pucks right into the exact same corner pixel
  for (let id = 1; id <= 5; id += 1) {
    const held = new Set<number>([id]);
    resolveDraggedPuckPosition(pucks, id, PLAY_MIN_X + PUCK_RADIUS, PLAY_MAX_Y - PUCK_RADIUS, held);
    for (let i = 0; i < pucks.length; i += 1) {
      for (let j = i + 1; j < pucks.length; j += 1) {
        const d = Math.hypot(pucks[i].x - pucks[j].x, pucks[i].y - pucks[j].y);
        assert.ok(
          d >= PUCK_DIAMETER - 0.1,
          `drag id=${id}: pucks ${pucks[i].id} & ${pucks[j].id} overlapped (dist=${d.toFixed(2)})`,
        );
      }
    }
  }
});

test('winner triggers immediately when any side hits 0 pucks', () => {
  const pucks: SlingPuck[] = [
    makePuck({ id: 1, x: PLAY_CENTER_X, y: DIVIDER_Y + 35, vy: -1200, side: 'p1' }),
    makePuck({ id: 2, x: PLAY_MAX_X - 70, y: PLAY_MIN_Y + 80, side: 'p2' }),
  ];

  let winner: 'p1' | 'p2' | null = null;
  for (let tick = 0; tick < 20; tick += 1) {
    const res = stepSlingPuckPhysics(pucks, FIXED_DT, PHYSICS_SUBSTEPS);
    if (res.winner) {
      winner = res.winner;
      break;
    }
  }
  assert.equal(winner, 'p1');
  assert.equal(checkSlingPuckWinner(pucks), 'p1');

  const p2Test: SlingPuck[] = [
    makePuck({ id: 1, x: PLAY_CENTER_X, y: DIVIDER_Y - 35, vy: 1200, side: 'p2' }),
    makePuck({ id: 2, x: PLAY_MIN_X + 70, y: PLAY_MAX_Y - 80, side: 'p1' }),
  ];
  let p2Winner: 'p1' | 'p2' | null = null;
  for (let tick = 0; tick < 20; tick += 1) {
    const res = stepSlingPuckPhysics(p2Test, FIXED_DT, PHYSICS_SUBSTEPS);
    if (res.winner) {
      p2Winner = res.winner;
      break;
    }
  }
  assert.equal(p2Winner, 'p2');
});

test('band engagement, flick clamp, and forward-only launch direction', () => {
  // Drag clamping stays inside owner half
  const p1Clamped = clampPuckDragPosition('p1', -50, 100);
  assert.ok(p1Clamped.x >= PLAY_MIN_X + PUCK_RADIUS);
  assert.ok(p1Clamped.y >= DIVIDER_BOTTOM_Y + PUCK_RADIUS);

  const p2Clamped = clampPuckDragPosition('p2', PLAY_MAX_X + 100, PLAY_MAX_Y);
  assert.ok(p2Clamped.x <= PLAY_MAX_X - PUCK_RADIUS);
  assert.ok(p2Clamped.y <= DIVIDER_TOP_Y - PUCK_RADIUS);

  // In front of band: NOT engaged, NO sling launch
  assert.equal(isPuckBehindBand('p1', P1_BAND_Y - 30), false);
  assert.equal(isPuckBehindBand('p2', P2_BAND_Y + 30), false);
  assert.equal(computeBandLaunchVelocity('p1', PLAY_CENTER_X, P1_BAND_Y - 30).engaged, false);
  assert.equal(computeBandLaunchVelocity('p2', PLAY_CENTER_X, P2_BAND_Y + 30).engaged, false);

  // Gentle flick fallback caps at MAX_FLICK_SPEED
  const flick = clampFlickVelocity(1800, -1800);
  assert.ok(Math.hypot(flick.vx, flick.vy) <= MAX_FLICK_SPEED + 1e-6);

  // Even a small 3px stretch behind band launches crisply forward (never a dead zero release!)
  const smallStretch = computeBandLaunchVelocity('p1', PLAY_CENTER_X, P1_BAND_Y + 3);
  assert.equal(smallStretch.engaged, true);
  assert.equal(smallStretch.canLaunch, true);
  assert.ok(getBandStretchDepth('p1', P1_BAND_Y + 3) === 3);
  assert.ok(smallStretch.vy < -500);

  // All X positions and stretch depths fire strictly forward
  const xPositions = [
    PLAY_MIN_X + PUCK_RADIUS,
    PLAY_CENTER_X - 90,
    PLAY_CENTER_X,
    PLAY_CENTER_X + 90,
    PLAY_MAX_X - PUCK_RADIUS,
  ];
  for (const x of xPositions) {
    for (const s of [4, 27, 54, MAX_BAND_STRETCH]) {
      const p1Launch = computeBandLaunchVelocity('p1', x, P1_BAND_Y + s);
      assert.ok(p1Launch.vy < 0 && Math.abs(p1Launch.vy) > Math.abs(p1Launch.vx) * 0.85);
      const p2Launch = computeBandLaunchVelocity('p2', x, P2_BAND_Y - s);
      assert.ok(p2Launch.vy > 0 && Math.abs(p2Launch.vy) > Math.abs(p2Launch.vx) * 0.85);
    }
  }
  // Grabbing a puck already resting BEHIND the band must NOT arm/connect it with the elastic band
  assert.equal(updateDragBandArmed('p1', P1_BAND_Y + 35, false), false);
  assert.equal(updateDragBandArmed('p1', P1_BAND_Y + 80, false), false);
  assert.equal(updateDragBandArmed('p2', P2_BAND_Y - 35, false), false);

  // Only once brought in front of the band line does the drag arm the elastic band
  const armedP1 = updateDragBandArmed('p1', P1_BAND_Y - 12, false);
  assert.equal(armedP1, true);
  assert.equal(updateDragBandArmed('p1', P1_BAND_Y + 50, armedP1), true);

  const armedP2 = updateDragBandArmed('p2', P2_BAND_Y + 12, false);
  assert.equal(armedP2, true);
  assert.equal(updateDragBandArmed('p2', P2_BAND_Y - 50, armedP2), true);
});

test('center divider walls and rounded gate corners are strictly symmetrical', () => {
  const leftBarWidth = GATE_LEFT_X - PLAY_MIN_X;
  const rightBarWidth = PLAY_MAX_X - GATE_RIGHT_X;
  assert.equal(leftBarWidth, rightBarWidth);

  const leftCornerDist = PLAY_CENTER_X - GATE_LEFT_CORNER_X;
  const rightCornerDist = GATE_RIGHT_CORNER_X - PLAY_CENTER_X;
  assert.equal(leftCornerDist, rightCornerDist);

  const gateWidth = GATE_RIGHT_X - GATE_LEFT_X;
  assert.ok(gateWidth >= PUCK_DIAMETER * 1.55 && gateWidth <= PUCK_DIAMETER * 1.7);
});
