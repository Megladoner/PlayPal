import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_POINTER_ID,
  computeGateCrossingX,
  isHeadingCleanlyThroughGate,
  planAiShot,
  selectAiPuck,
  SlingPuckAiController,
  SLINGPUCK_AI_TUNING,
  type SlingPuckAiDragCallbacks,
} from './slingPuckAI';
import { computeBandLaunchVelocity, createInitialPucks } from './slingPuckPhysics';
import {
  DIVIDER_TOP_Y,
  GATE_HALF_WIDTH,
  P2_BAND_Y,
  PLAY_CENTER_X,
  PLAY_MAX_X,
  PLAY_MIN_X,
  PLAY_MIN_Y,
  PUCK_RADIUS,
  type SlingPuck,
} from './slingPuckTypes';

function makeRng(seed = 123456789): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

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

test('selectAiPuck always picks a valid puck on p2 and skips blocked/human pucks', () => {
  const rng = makeRng(42);
  const pucks = createInitialPucks();

  for (const diff of ['rookie', 'casual', 'club', 'master'] as const) {
    for (let i = 0; i < 40; i += 1) {
      const picked = selectAiPuck(pucks, diff, undefined, rng);
      assert.ok(picked !== null, `expected a valid p2 puck for ${diff}`);
      assert.equal(picked.side, 'p2', `AI must never pick a p1 puck (${picked.id})`);
    }
  }

  // When human is dragging all but one p2 puck, AI picks the remaining one
  const blocked = new Set([6, 7, 8, 9]);
  const onlyFree = selectAiPuck(pucks, 'master', blocked, rng);
  assert.equal(onlyFree?.id, 10);

  // When all p2 pucks are blocked, returns null safely
  const allBlocked = new Set([6, 7, 8, 9, 10]);
  assert.equal(selectAiPuck(pucks, 'club', allBlocked, rng), null);
});

test('selectAiPuck handles an empty 0-puck AI side safely', () => {
  const rng = makeRng(99);
  const onlyHumanPucks: SlingPuck[] = [
    makePuck({ id: 1, x: PLAY_CENTER_X, y: 600, side: 'p1' }),
    makePuck({ id: 2, x: PLAY_CENTER_X + 60, y: 620, side: 'p1' }),
  ];

  assert.equal(selectAiPuck([], 'casual', undefined, rng), null);
  assert.equal(selectAiPuck(onlyHumanPucks, 'master', undefined, rng), null);
});

test('planAiShot returns valid finite aim, power, and bounds inside top half', () => {
  const rng = makeRng(2026);
  const pucks = createInitialPucks();
  const samplePuck = pucks.find((p) => p.side === 'p2')!;

  for (const diff of ['rookie', 'casual', 'club', 'master'] as const) {
    for (let i = 0; i < 50; i += 1) {
      const plan = planAiShot(samplePuck, pucks, diff, rng);
      assert.ok(Number.isFinite(plan.targetX));
      assert.ok(Number.isFinite(plan.targetY));
      assert.ok(Number.isFinite(plan.power));
      assert.ok(Number.isFinite(plan.vx));
      assert.ok(Number.isFinite(plan.vy));
      assert.ok(Number.isFinite(plan.gateCrossX));

      // Clamped inside top half bounds & behind P2 elastic band
      assert.ok(plan.targetX >= PLAY_MIN_X + PUCK_RADIUS - 1e-6);
      assert.ok(plan.targetX <= PLAY_MAX_X - PUCK_RADIUS + 1e-6);
      assert.ok(plan.targetY >= PLAY_MIN_Y + PUCK_RADIUS - 1e-6);
      assert.ok(plan.targetY < P2_BAND_Y);
      assert.ok(plan.targetY <= DIVIDER_TOP_Y - PUCK_RADIUS);

      // Must shoot forward (downward toward p1 half) and obey computeBandLaunchVelocity
      assert.ok(plan.vy > 0, `expected downward vy for ${diff}, got ${plan.vy}`);
      assert.ok(plan.power > 0 && plan.power <= 1);
      const verify = computeBandLaunchVelocity('p2', plan.targetX, plan.targetY);
      assert.equal(verify.canLaunch, true);
      assert.ok(Math.abs(verify.vx - plan.vx) < 1e-6);
      assert.ok(Math.abs(verify.vy - plan.vy) < 1e-6);
    }
  }
});

test('Master aligns with the center gate significantly tighter and shoots faster than Rookie', () => {
  const sampleCount = 240;
  const pucks: SlingPuck[] = [
    makePuck({ id: 6, x: PLAY_CENTER_X, y: P2_BAND_Y + 28, side: 'p2' }),
    makePuck({ id: 1, x: PLAY_CENTER_X + 120, y: 650, side: 'p1' }),
  ];
  const shooter = pucks[0];

  const statsFor = (diff: 'rookie' | 'casual' | 'club' | 'master') => {
    const rng = makeRng(777);
    let totalErr = 0;
    let totalPower = 0;
    let totalCycleMs = 0;
    let cleanPassCount = 0;
    const safeGateMargin = GATE_HALF_WIDTH - PUCK_RADIUS;

    for (let i = 0; i < sampleCount; i += 1) {
      const plan = planAiShot(shooter, pucks, diff, rng);
      const crossX = computeGateCrossingX('p2', plan.targetX, plan.targetY);
      const err = Math.abs(crossX - PLAY_CENTER_X);
      totalErr += err;
      totalPower += plan.power;
      totalCycleMs += plan.reactionDelayMs + plan.pullDurationMs + plan.aimHoldMs;
      if (err <= safeGateMargin) cleanPassCount += 1;
    }

    return {
      meanErr: totalErr / sampleCount,
      meanPower: totalPower / sampleCount,
      meanCycleMs: totalCycleMs / sampleCount,
      cleanRate: cleanPassCount / sampleCount,
    };
  };

  const rookie = statsFor('rookie');
  const casual = statsFor('casual');
  const club = statsFor('club');
  const master = statsFor('master');

  assert.ok(
    master.meanErr < club.meanErr &&
      club.meanErr < casual.meanErr &&
      casual.meanErr < rookie.meanErr,
    `expected strictly tighter gate error Master < Club < Casual < Rookie, got ${JSON.stringify({ master, club, casual, rookie })}`,
  );
  assert.ok(
    master.cleanRate > rookie.cleanRate + 0.4,
    `expected Master clean gate rate (${master.cleanRate}) much higher than Rookie (${rookie.cleanRate})`,
  );
  assert.ok(
    master.meanPower > rookie.meanPower,
    `expected Master power (${master.meanPower}) higher than Rookie (${rookie.meanPower})`,
  );
  assert.ok(
    master.meanCycleMs < rookie.meanCycleMs,
    `expected Master shot rhythm (${master.meanCycleMs}ms) faster than Rookie (${rookie.meanCycleMs}ms)`,
  );
  assert.ok(SLINGPUCK_AI_TUNING.master.aimScatterX < SLINGPUCK_AI_TUNING.rookie.aimScatterX);

  // When a human puck sits dead-center, Master nudges inside the safe gate margin to avoid rebound loops
  const blockedPucks: SlingPuck[] = [
    makePuck({ id: 6, x: PLAY_CENTER_X, y: P2_BAND_Y + 28, side: 'p2' }),
    makePuck({ id: 1, x: PLAY_CENTER_X, y: 620, side: 'p1' }),
  ];
  const dodgePlan = planAiShot(blockedPucks[0], blockedPucks, 'master', () => 0.5);
  const dodgeOffset = Math.abs(dodgePlan.gateCrossX - PLAY_CENTER_X);
  assert.ok(dodgeOffset > 4 && dodgeOffset <= GATE_HALF_WIDTH - PUCK_RADIUS + 1);
});

test('SlingPuckAiController arms a behind-band puck, releases cleanly, and aborts if puck crosses sides', () => {
  const rng = makeRng(31415);
  const pucks: SlingPuck[] = [
    makePuck({ id: 6, x: PLAY_CENTER_X - 40, y: P2_BAND_Y - 36, side: 'p2' }),
    makePuck({ id: 1, x: PLAY_CENTER_X, y: 650, side: 'p1' }),
  ];
  const dragged = new Set<number>();
  const events: string[] = [];
  let maxMoveY = -Infinity;
  let minMoveY = Infinity;

  const callbacks: SlingPuckAiDragCallbacks = {
    startDrag: (pointerId, puckId) => {
      assert.equal(pointerId, AI_POINTER_ID);
      const p = pucks.find((x) => x.id === puckId);
      if (!p || p.side !== 'p2' || dragged.has(puckId)) return false;
      dragged.add(puckId);
      events.push(`start:${puckId}`);
      return true;
    },
    moveDrag: (pointerId, x, y) => {
      assert.equal(pointerId, AI_POINTER_ID);
      const id = [...dragged][0];
      const p = pucks.find((item) => item.id === id);
      if (!p) return false;
      p.x = x;
      p.y = y;
      if (y > maxMoveY) maxMoveY = y;
      if (y < minMoveY) minMoveY = y;
      return true;
    },
    endDrag: (pointerId, cancelled = false) => {
      assert.equal(pointerId, AI_POINTER_ID);
      dragged.clear();
      events.push(cancelled ? 'cancel' : 'release');
      return !cancelled;
    },
  };

  const controller = new SlingPuckAiController('club', rng);
  for (let i = 0; i < 120; i += 1) {
    controller.step(16.67, pucks, dragged, callbacks);
    if (events.includes('release')) break;
  }

  assert.ok(events.includes('start:6'), 'controller should grab p2 puck 6');
  assert.ok(maxMoveY > P2_BAND_Y, 'behind-band puck must slide forward past P2_BAND_Y to arm first');
  assert.ok(minMoveY < P2_BAND_Y, 'controller must pull puck back behind P2_BAND_Y before release');
  assert.ok(events.includes('release'), 'controller should release through endDrag');

  // Now verify mid-drag cancel if the puck crosses sides
  events.length = 0;
  pucks[0].y = P2_BAND_Y + 25;
  pucks[0].side = 'p2';
  const controller2 = new SlingPuckAiController('master', makeRng(99));
  for (let i = 0; i < 40; i += 1) {
    controller2.step(16.67, pucks, dragged, callbacks);
    if (controller2.isDragging()) {
      pucks[0].side = 'p1'; // Simulate crossing to human side mid-drag
      controller2.step(16.67, pucks, dragged, callbacks);
      break;
    }
  }
  assert.ok(events.includes('cancel'), 'controller must cancel cleanly if grabbed puck crosses sides');
  assert.equal(controller2.isDragging(), false);
  assert.equal(dragged.size, 0);
});

test('AI skips fast pucks heading cleanly through the gate and does not re-grab its own shot mid-flight', () => {
  const flyingAtGate = makePuck({
    id: 6,
    x: PLAY_CENTER_X,
    y: 260,
    vx: 0,
    vy: 1100,
    side: 'p2',
  });
  const stationary = makePuck({
    id: 7,
    x: PLAY_CENTER_X - 90,
    y: P2_BAND_Y + 30,
    side: 'p2',
  });
  const rebounding = makePuck({
    id: 8,
    x: PLAY_CENTER_X,
    y: 260,
    vx: 0,
    vy: -600,
    side: 'p2',
  });

  assert.equal(isHeadingCleanlyThroughGate(flyingAtGate), true);
  assert.equal(isHeadingCleanlyThroughGate(stationary), false);
  assert.equal(isHeadingCleanlyThroughGate(rebounding), false);

  // When only the flying shot is on p2, AI lets it clear cleanly
  assert.equal(selectAiPuck([flyingAtGate], 'master', undefined, makeRng(1)), null);
  // When another puck is available, AI picks the stationary one instead
  assert.equal(selectAiPuck([flyingAtGate, stationary], 'club', undefined, makeRng(1))?.id, 7);

  // Master controller releases a single shot and must NOT snatch it again while flying downward
  const soloPuck = makePuck({
    id: 6,
    x: PLAY_CENTER_X,
    y: P2_BAND_Y + 25,
    side: 'p2',
  });
  const pucks = [soloPuck, makePuck({ id: 1, x: PLAY_CENTER_X + 120, y: 650, side: 'p1' })];
  const dragged = new Set<number>();
  let grabCount = 0;
  let released = false;

  const callbacks: SlingPuckAiDragCallbacks = {
    startDrag: (_pid, puckId) => {
      if (dragged.has(puckId)) return false;
      grabCount += 1;
      dragged.add(puckId);
      soloPuck.vx = 0;
      soloPuck.vy = 0;
      return true;
    },
    moveDrag: (_pid, x, y) => {
      soloPuck.x = x;
      soloPuck.y = y;
      return true;
    },
    endDrag: (_pid, cancelled = false) => {
      dragged.clear();
      if (!cancelled) {
        released = true;
        soloPuck.vy = 1150;
      }
      return !cancelled;
    },
  };

  const master = new SlingPuckAiController('master', makeRng(5));
  for (let i = 0; i < 60; i += 1) {
    master.step(16.67, pucks, dragged, callbacks);
    if (released) {
      soloPuck.y += soloPuck.vy * 0.01667;
      if (soloPuck.y > 390) break;
    }
  }
  assert.equal(released, true, 'master AI should fire the shot');
  assert.equal(grabCount, 1, 'master AI must not re-grab its own flying shot before it exits');
});
