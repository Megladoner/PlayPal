import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canPlaceStriker,
  createInitialRack,
  createStrikerPiece,
  createTowerRack,
  findNearestValidStrikerX,
  getBaselineY,
  getTotalMomentum,
  hasStackedTower,
  launchStriker,
  stepCarromPhysics,
} from './carromPhysics';
import {
  applyTowerFoulChoice,
  applyTowerTossChoice,
  callTowerCoinToss,
  computeScoreBreakdown,
  countCoinsOnBoard,
  createNewCarromGame,
  getTowerTossMissingCoins,
  resolveShotOutcome,
} from './carromRules';
import {
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BOARD_CENTER,
  COIN_MASS,
  COIN_RADIUS,
  COIN_RESTITUTION,
  FIXED_DT,
  FRICTION_DECEL,
  LINEAR_DAMPING,
  MAX_SHOT_SPEED,
  PHYSICS_SUBSTEPS,
  PLAY_MAX,
  PLAY_MIN,
  POCKETS,
  STRIKER_MASS,
  STRIKER_RADIUS,
  TOWER_BLACK_POINTS,
  TOWER_QUEEN_POINTS,
  TOWER_WHITE_POINTS,
  type CarromPiece,
  type PieceKind,
} from './carromTypes';

function makePiece(
  id: string,
  kind: PieceKind,
  x: number,
  y: number,
  vx = 0,
  vy = 0,
): CarromPiece {
  const isStriker = kind === 'striker';
  return {
    id,
    kind,
    x,
    y,
    vx,
    vy,
    radius: isStriker ? STRIKER_RADIUS : COIN_RADIUS,
    mass: isStriker ? STRIKER_MASS : COIN_MASS,
  };
}

describe('Carrom initial rack', () => {
  it('creates 9 white, 9 black, and 1 queen with zero overlap', () => {
    const rack = createInitialRack();
    assert.equal(rack.length, 19);
    assert.equal(rack.filter((p) => p.kind === 'white').length, 9);
    assert.equal(rack.filter((p) => p.kind === 'black').length, 9);
    assert.equal(rack.filter((p) => p.kind === 'queen').length, 1);

    for (let i = 0; i < rack.length; i += 1) {
      for (let j = i + 1; j < rack.length; j += 1) {
        const a = rack[i];
        const b = rack[j];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        assert.ok(
          dist >= a.radius + b.radius - 1e-6,
          `Pieces ${a.id} and ${b.id} overlap (dist=${dist})`,
        );
      }
    }
  });
});

describe('Carrom physics', () => {
  it('conserves linear momentum across a circle-circle collision (accounting for sliding friction)', () => {
    const striker = makePiece('striker', 'striker', 260, BOARD_CENTER, 500, 0);
    const coin = makePiece('w-1', 'white', 260 + STRIKER_RADIUS + COIN_RADIUS + 2, BOARD_CENTER, 0, 0);
    const pieces = [striker, coin];

    // Step one tiny collision slice to isolate elastic impulse from cumulative friction
    const dt = 0.008;
    const pBefore = getTotalMomentum(pieces);
    const res = stepCarromPhysics(pieces, dt, 8);
    const pAfter = getTotalMomentum(pieces);

    assert.ok(
      res.events.some((e) => e.type === 'coin_hit'),
      'Expected a coin_hit collision event',
    );
    assert.ok(coin.vx > 0, 'Struck coin should move forward along +x');
    assert.equal(Math.abs(coin.vy) < 1e-6, true, 'Head-on hit should have zero y velocity');

    // Upper bound on momentum bleed from damping + Coulomb friction over dt
    const maxFrictionLoss =
      (striker.mass + coin.mass) * (500 * (1 - Math.exp(-LINEAR_DAMPING * dt)) + FRICTION_DECEL * dt) +
      1;
    assert.ok(
      Math.abs(pAfter.px - pBefore.px) <= maxFrictionLoss,
      `Momentum deviated too much: before=${pBefore.px.toFixed(2)}, after=${pAfter.px.toFixed(2)}, tol=${maxFrictionLoss.toFixed(2)}`,
    );
    assert.ok(Math.abs(pAfter.py - pBefore.py) < 1e-4);

    // Relative speed check confirms restitution coefficient is applied
    const expectedCoinSpeedRangeMin = (1 + COIN_RESTITUTION) * (STRIKER_MASS / (STRIKER_MASS + COIN_MASS)) * 490;
    assert.ok(
      coin.vx >= expectedCoinSpeedRangeMin * 0.96,
      `Coin velocity ${coin.vx.toFixed(1)} below expected elastic transfer`,
    );
  });

  it('bounces pieces off cushion walls and keeps them strictly inside the playfield', () => {
    const pieces = [
      makePiece('w-1', 'white', PLAY_MAX - COIN_RADIUS - 3, BOARD_CENTER, 620, 0),
      makePiece('b-1', 'black', BOARD_CENTER, PLAY_MIN + COIN_RADIUS + 3, 0, -580),
    ];

    let wallHits = 0;
    for (let f = 0; f < 6; f += 1) {
      const res = stepCarromPhysics(pieces, FIXED_DT, PHYSICS_SUBSTEPS);
      wallHits += res.events.filter((e) => e.type === 'wall_hit').length;
      for (const p of pieces) {
        assert.ok(p.x >= PLAY_MIN + p.radius - 1e-6, `Piece ${p.id} escaped left wall`);
        assert.ok(p.x <= PLAY_MAX - p.radius + 1e-6, `Piece ${p.id} escaped right wall`);
        assert.ok(p.y >= PLAY_MIN + p.radius - 1e-6, `Piece ${p.id} escaped top wall`);
        assert.ok(p.y <= PLAY_MAX - p.radius + 1e-6, `Piece ${p.id} escaped bottom wall`);
      }
    }

    assert.ok(wallHits >= 2, 'Expected both pieces to record wall_hit events');
    assert.ok(pieces[0].vx < 0, 'Right wall bounce should reverse vx');
    assert.ok(pieces[1].vy > 0, 'Top wall bounce should reverse vy');
  });

  it('prevents high-speed tunneling through stationary coins and outer walls', () => {
    const striker = makePiece('striker', 'striker', BOARD_CENTER, 470, 0, 0);
    const targetCoin = makePiece('b-1', 'black', BOARD_CENTER, 300, 0, 0);
    const ok = launchStriker(striker, 0, -1, 1.0);
    assert.equal(ok, true);
    assert.ok(Math.abs(striker.vy) >= MAX_SHOT_SPEED * 0.99);

    const pieces = [striker, targetCoin];
    let hitRecorded = false;
    for (let f = 0; f < 45; f += 1) {
      const res = stepCarromPhysics(pieces, FIXED_DT, PHYSICS_SUBSTEPS);
      if (res.events.some((e) => e.type === 'coin_hit')) {
        hitRecorded = true;
      }
      for (const p of pieces) {
        assert.ok(p.x >= PLAY_MIN + p.radius - 1e-6);
        assert.ok(p.x <= PLAY_MAX - p.radius + 1e-6);
        assert.ok(p.y >= PLAY_MIN + p.radius - 1e-6);
        assert.ok(p.y <= PLAY_MAX - p.radius + 1e-6);
      }
      if (pieces.length === 2) {
        assert.ok(
          targetCoin.y <= striker.y,
          `Striker tunneled past target coin (striker.y=${striker.y}, coin.y=${targetCoin.y})`,
        );
      }
    }

    assert.equal(hitRecorded, true, 'High-speed striker must collide with target coin');
    assert.ok(targetCoin.y < 300, 'Target coin must be driven upward by collision');
  });

  it('detects corner pockets and removes potted pieces from simulation', () => {
    const pocket = POCKETS[0];
    const coin = makePiece('w-1', 'white', pocket.x + 28, pocket.y + 28, -220, -220);
    const pieces = [coin];

    let pocketedId: string | null = null;
    for (let f = 0; f < 30; f += 1) {
      const res = stepCarromPhysics(pieces, FIXED_DT, PHYSICS_SUBSTEPS);
      const pocketEvent = res.events.find((e) => e.type === 'pocket');
      if (pocketEvent && pocketEvent.type === 'pocket') {
        pocketedId = pocketEvent.pieceId;
        break;
      }
    }

    assert.equal(pocketedId, 'w-1');
    assert.equal(pieces.length, 0);
  });

  it('rejects overlapping or out-of-bounds striker placement and snaps to nearest valid x', () => {
    const y = getBaselineY('white');
    const blockingCoin = makePiece('w-1', 'white', BOARD_CENTER, y);
    const pieces = [blockingCoin];

    assert.equal(canPlaceStriker(pieces, BOARD_CENTER, y), false);
    assert.equal(canPlaceStriker(pieces, BASELINE_MIN_X - 5, y), false);
    assert.equal(canPlaceStriker(pieces, BASELINE_MAX_X + 5, y), false);

    const validX = findNearestValidStrikerX(pieces, BOARD_CENTER, y);
    assert.equal(canPlaceStriker(pieces, validX, y), true);
    assert.ok(Math.abs(validX - BOARD_CENTER) >= STRIKER_RADIUS + COIN_RADIUS);
    assert.ok(validX >= BASELINE_MIN_X && validX <= BASELINE_MAX_X);
  });
});

describe('Carrom rules', () => {
  it('enforces the Queen cover rule (same shot, next shot cover, and return when uncovered)', () => {
    // 1. Queen + own coin on same shot covers immediately
    const sameShot = createNewCarromGame({ mode: 'classic', whiteName: 'A', blackName: 'B' });
    sameShot.pieces = sameShot.pieces.filter((p) => p.id !== 'queen' && p.id !== 'w-1');
    const s1 = resolveShotOutcome(sameShot, ['queen', 'white']);
    assert.equal(s1.queenCoveredBy, 'white');
    assert.equal(sameShot.queenOwner, 'white');
    assert.equal(sameShot.queenPendingFor, null);
    assert.equal(s1.keepsTurn, true);

    // 2. Queen alone sets pending, covering next shot claims Queen
    const nextShot = createNewCarromGame({ mode: 'classic', whiteName: 'A', blackName: 'B' });
    nextShot.pieces = nextShot.pieces.filter((p) => p.id !== 'queen');
    const s2 = resolveShotOutcome(nextShot, ['queen']);
    assert.equal(nextShot.queenPendingFor, 'white');
    assert.equal(nextShot.queenOwner, null);
    assert.equal(s2.keepsTurn, true);

    nextShot.pieces = nextShot.pieces.filter((p) => p.id !== 'w-1');
    const s3 = resolveShotOutcome(nextShot, ['white']);
    assert.equal(s3.queenCoveredBy, 'white');
    assert.equal(nextShot.queenOwner, 'white');
    assert.equal(nextShot.queenPendingFor, null);
    assert.equal(s3.keepsTurn, true);

    // 3. Failing to cover returns Queen to board and passes turn
    const missedCover = createNewCarromGame({ mode: 'classic', whiteName: 'A', blackName: 'B' });
    missedCover.pieces = missedCover.pieces.filter((p) => p.id !== 'queen');
    resolveShotOutcome(missedCover, ['queen']);
    const s4 = resolveShotOutcome(missedCover, []);
    assert.equal(s4.queenReturned, true);
    assert.equal(missedCover.queenPendingFor, null);
    assert.equal(missedCover.queenOwner, null);
    assert.equal(countCoinsOnBoard(missedCover, 'queen'), 1);
    assert.equal(missedCover.currentTurn, 'black');
  });

  it('handles striker fouls by ending turn and returning 1 owned potted coin if any', () => {
    // Foul with 0 potted coins -> no coin returned
    const earlyFoul = createNewCarromGame({ mode: 'classic', whiteName: 'A', blackName: 'B' });
    const f1 = resolveShotOutcome(earlyFoul, ['striker']);
    assert.equal(f1.foul, true);
    assert.equal(f1.penaltyReturned, null);
    assert.equal(countCoinsOnBoard(earlyFoul, 'white'), 9);
    assert.equal(earlyFoul.currentTurn, 'black');

    // Foul with an owned coin already potted -> 1 coin returned
    const ownedFoul = createNewCarromGame({ mode: 'classic', whiteName: 'A', blackName: 'B' });
    ownedFoul.pieces = ownedFoul.pieces.filter((p) => p.id !== 'w-1' && p.id !== 'w-2');
    resolveShotOutcome(ownedFoul, ['white', 'white']);
    assert.equal(countCoinsOnBoard(ownedFoul, 'white'), 7);
    assert.equal(ownedFoul.currentTurn, 'white');

    const f2 = resolveShotOutcome(ownedFoul, ['striker']);
    assert.equal(f2.foul, true);
    assert.equal(f2.penaltyReturned, 'white');
    assert.equal(countCoinsOnBoard(ownedFoul, 'white'), 8);
    assert.equal(ownedFoul.pottedCounts.white, 1);
    assert.equal(ownedFoul.currentTurn, 'black');

    // Foul with pending Queen -> Queen also returns to board
    const queenFoul = createNewCarromGame({ mode: 'classic', whiteName: 'A', blackName: 'B' });
    queenFoul.pieces = queenFoul.pieces.filter((p) => p.id !== 'queen');
    resolveShotOutcome(queenFoul, ['queen']);
    assert.equal(queenFoul.queenPendingFor, 'white');
    const f3 = resolveShotOutcome(queenFoul, ['striker']);
    assert.equal(f3.queenReturned, true);
    assert.equal(queenFoul.queenPendingFor, null);
    assert.equal(countCoinsOnBoard(queenFoul, 'queen'), 1);
    assert.equal(queenFoul.currentTurn, 'black');
  });
});

describe('Carrom determinism', () => {
  it('produces identical final board state for identical shots', () => {
    const runShot = () => {
      const game = createNewCarromGame({ mode: 'classic', whiteName: 'A', blackName: 'B' });
      const striker = game.pieces.find((p) => p.kind === 'striker') ?? createStrikerPiece(BOARD_CENTER, 'white');
      launchStriker(striker, -0.04, -1, 0.92);
      const potted: PieceKind[] = [];
      let frames = 0;
      while (frames < 360) {
        const res = stepCarromPhysics(game.pieces, FIXED_DT, PHYSICS_SUBSTEPS);
        for (const ev of res.events) {
          if (ev.type === 'pocket') potted.push(ev.kind);
        }
        frames += 1;
        if (res.settled) break;
      }
      const summary = resolveShotOutcome(game, potted);
      return {
        frames,
        pieces: game.pieces.map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, vx: p.vx, vy: p.vy })),
        pottedCounts: game.pottedCounts,
        currentTurn: game.currentTurn,
        statusMessage: summary.message,
      };
    };

    assert.deepEqual(runShot(), runShot());
  });
});

describe('Carrom Tower mode', () => {
  it('stacks all 19 coins at center with the Queen in the exact middle (stackIndex 9)', () => {
    const rack = createTowerRack();
    assert.equal(rack.length, 19);
    assert.equal(rack.filter((p) => p.kind === 'white').length, 9);
    assert.equal(rack.filter((p) => p.kind === 'black').length, 9);
    assert.equal(rack.filter((p) => p.kind === 'queen').length, 1);
    assert.equal(hasStackedTower(rack), true);

    const queen = rack.find((p) => p.kind === 'queen')!;
    assert.equal(queen.stackIndex, 9);
    for (const p of rack) {
      assert.equal(p.x, BOARD_CENTER);
      assert.equal(p.y, BOARD_CENTER);
      assert.equal(typeof p.stackIndex, 'number');
    }
  });

  it('stays motionless until struck, breaks in 2.5D with airborne upper coins, and settles flat with zero overlap deterministically', () => {
    const runBreak = () => {
      const game = createNewCarromGame({ mode: 'tower', whiteName: 'A', blackName: 'B' });
      // Verify untouched stack never self-explodes
      stepCarromPhysics(game.pieces, FIXED_DT, PHYSICS_SUBSTEPS);
      assert.equal(hasStackedTower(game.pieces), true);

      const striker = game.pieces.find((p) => p.kind === 'striker')!;
      assert.equal(launchStriker(striker, 0, -1, 0.96), true);

      let frames = 0;
      let sawTopple = false;
      let sawAirborne = false;
      let settled = false;
      while (frames < 420) {
        const res = stepCarromPhysics(game.pieces, FIXED_DT, PHYSICS_SUBSTEPS);
        if (!sawTopple && !hasStackedTower(game.pieces)) {
          sawTopple = true;
        }
        if (sawTopple && game.pieces.some((p) => (p.z ?? 0) > 1)) {
          sawAirborne = true;
        }
        frames += 1;
        if (res.settled) {
          settled = true;
          break;
        }
      }
      assert.equal(sawTopple, true);
      assert.equal(sawAirborne, true, 'Upper stack coins should briefly be airborne during realistic tower break');
      assert.equal(settled, true, 'Tower break should come to rest cleanly');

      // After settling, every coin must be flat, in bounds, and non-overlapping
      for (let i = 0; i < game.pieces.length; i += 1) {
        const a = game.pieces[i];
        assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y));
        assert.equal(a.z ?? 0, 0, `Coin ${a.id} should settle flat on the board`);
        assert.equal(a.vz ?? 0, 0, `Coin ${a.id} should have zero vertical velocity`);
        assert.ok(a.x >= PLAY_MIN + a.radius - 1e-4 && a.x <= PLAY_MAX - a.radius + 1e-4);
        assert.ok(a.y >= PLAY_MIN + a.radius - 1e-4 && a.y <= PLAY_MAX - a.radius + 1e-4);
        for (let j = i + 1; j < game.pieces.length; j += 1) {
          const b = game.pieces[j];
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          assert.ok(
            dist >= a.radius + b.radius - 1e-4,
            `Overlap after tower settle: ${a.id} & ${b.id} dist=${dist.toFixed(2)}`,
          );
        }
      }
      return game.pieces.map((p) => ({ id: p.id, x: p.x, y: p.y, z: p.z ?? 0 }));
    };

    assert.deepEqual(runBreak(), runBreak());
  });

  it('scores White=10, Black=5, Queen=50 and requires BOTH 1 white + 1 black cover for Queen', () => {
    // 1. Same-shot double cover (Queen + white + black) awards +50 immediately
    const sameShot = createNewCarromGame({ mode: 'tower', whiteName: 'A', blackName: 'B' });
    sameShot.pieces = sameShot.pieces.filter((p) => p.id !== 'queen' && p.id !== 'w-1' && p.id !== 'b-1');
    const s1 = resolveShotOutcome(sameShot, ['queen', 'white', 'black']);
    assert.equal(s1.queenCoveredBy, 'white');
    assert.equal(sameShot.queenOwner, 'white');
    assert.equal(sameShot.queenPendingFor, null);
    assert.equal(
      computeScoreBreakdown(sameShot).whiteTotal,
      TOWER_WHITE_POINTS + TOWER_BLACK_POINTS + TOWER_QUEEN_POINTS,
    );

    // 2. Multi-shot two-cover: Queen alone -> white only (still pending, needs black) -> black (covered +50!)
    const multiShot = createNewCarromGame({ mode: 'tower', whiteName: 'A', blackName: 'B' });
    multiShot.pieces = multiShot.pieces.filter((p) => p.id !== 'queen');
    const q1 = resolveShotOutcome(multiShot, ['queen']);
    assert.equal(q1.keepsTurn, true);
    assert.equal(multiShot.queenPendingFor, 'white');
    assert.deepEqual(multiShot.queenCoverProgress, { white: false, black: false });

    multiShot.pieces = multiShot.pieces.filter((p) => p.id !== 'w-1');
    const q2 = resolveShotOutcome(multiShot, ['white']);
    assert.equal(q2.keepsTurn, true);
    assert.equal(multiShot.queenOwner, null);
    assert.equal(multiShot.queenPendingFor, 'white');
    assert.deepEqual(multiShot.queenCoverProgress, { white: true, black: false });

    multiShot.pieces = multiShot.pieces.filter((p) => p.id !== 'b-1');
    const q3 = resolveShotOutcome(multiShot, ['black']);
    assert.equal(q3.queenCoveredBy, 'white');
    assert.equal(multiShot.queenOwner, 'white');
    assert.equal(multiShot.queenPendingFor, null);
    assert.equal(multiShot.queenCoverProgress, null);
    assert.equal(
      computeScoreBreakdown(multiShot).whiteTotal,
      TOWER_WHITE_POINTS + TOWER_BLACK_POINTS + TOWER_QUEEN_POINTS,
    );

    // 3. Failing to pot the missing cover color returns Queen to board and passes turn
    const missed = createNewCarromGame({ mode: 'tower', whiteName: 'A', blackName: 'B' });
    missed.pieces = missed.pieces.filter((p) => p.id !== 'queen');
    resolveShotOutcome(missed, ['queen']);
    missed.pieces = missed.pieces.filter((p) => p.id !== 'w-1');
    resolveShotOutcome(missed, ['white']);
    missed.pieces = missed.pieces.filter((p) => p.id !== 'w-2'); // duplicate white does NOT satisfy black cover
    const qMiss = resolveShotOutcome(missed, ['white']);
    assert.equal(qMiss.queenReturned, true);
    assert.equal(missed.queenPendingFor, null);
    assert.equal(missed.queenCoverProgress, null);
    assert.equal(countCoinsOnBoard(missed, 'queen'), 1);
    assert.equal(missed.currentTurn, 'black');
  });

  it('ends when all white and black coins are cleared and awards victory to the highest score', () => {
    const game = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    game.playerPotted = {
      white: { white: 2, black: 2 }, // 20 + 10 = 30
      black: { white: 6, black: 7 }, // 60 + 35 = 95
    };
    game.queenOwner = 'white'; // +50 -> Alice = 80, Bob = 95
    // Leave only one last white coin on board
    game.pieces = game.pieces.filter((p) => p.kind === 'striker' || p.id === 'w-1');
    game.pieces = game.pieces.filter((p) => p.id !== 'w-1');
    game.currentTurn = 'white';
    // Alice pots last white coin (+10 -> 90, Bob = 95 -> Bob wins!)
    const summary = resolveShotOutcome(game, ['white']);
    assert.equal(summary.ownPottedCount, 1);
    assert.equal(game.turnPhase, 'gameover');
    assert.equal(game.result?.winner, 'black');
    assert.equal(game.result?.scores.whiteTotal, 90);
    assert.equal(game.result?.scores.blackTotal, 95);
  });

  it('enforces -10 pt striker foul penalty: choice of 1 White or 2 Black, auto-return, and 2 back-to-back opponent turns when < 10 pts', () => {
    // 1. Both options affordable -> enters penalty phase and lets fouling player pick 1 White OR 2 Black
    const pickWhite = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    pickWhite.pieces = pickWhite.pieces.filter((p) => !['w-1', 'b-1', 'b-2'].includes(p.id));
    pickWhite.playerPotted = {
      white: { white: 1, black: 2 }, // 20 pts
      black: { white: 0, black: 0 },
    };
    const pf1 = resolveShotOutcome(pickWhite, ['striker']);
    assert.equal(pf1.foul, true);
    assert.equal(pickWhite.turnPhase, 'penalty');
    assert.equal(pickWhite.pendingPenalty?.side, 'white');
    // Opponent cannot choose for the fouling player
    assert.equal(applyTowerFoulChoice(pickWhite, 'black', 'white').ok, false);
    assert.equal(applyTowerFoulChoice(pickWhite, 'white', 'white').ok, true);
    assert.equal(pickWhite.pendingPenalty, null);
    assert.equal(pickWhite.turnPhase, 'aiming');
    assert.equal(pickWhite.currentTurn, 'black');
    assert.deepEqual(pickWhite.playerPotted.white, { white: 0, black: 2 });
    assert.equal(computeScoreBreakdown(pickWhite).whiteTotal, 10);
    assert.equal(countCoinsOnBoard(pickWhite, 'white'), 9);

    const pickTwoBlack = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    pickTwoBlack.pieces = pickTwoBlack.pieces.filter((p) => !['w-1', 'b-1', 'b-2'].includes(p.id));
    pickTwoBlack.playerPotted = {
      white: { white: 1, black: 2 },
      black: { white: 0, black: 0 },
    };
    resolveShotOutcome(pickTwoBlack, ['striker']);
    assert.equal(applyTowerFoulChoice(pickTwoBlack, 'white', 'two-black').ok, true);
    assert.deepEqual(pickTwoBlack.playerPotted.white, { white: 1, black: 0 });
    assert.equal(computeScoreBreakdown(pickTwoBlack).whiteTotal, 10);
    assert.equal(countCoinsOnBoard(pickTwoBlack, 'black'), 9);
    assert.equal(pickTwoBlack.currentTurn, 'black');

    // 2. Only 1 White affordable -> auto-returns 1 White
    const autoWhite = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    autoWhite.pieces = autoWhite.pieces.filter((p) => !['w-1', 'b-1'].includes(p.id));
    autoWhite.playerPotted = {
      white: { white: 1, black: 1 }, // 15 pts, only white option valid
      black: { white: 0, black: 0 },
    };
    const aw = resolveShotOutcome(autoWhite, ['striker']);
    assert.equal(aw.penaltyReturned, 'white');
    assert.equal(autoWhite.turnPhase, 'aiming');
    assert.deepEqual(autoWhite.playerPotted.white, { white: 0, black: 1 });
    assert.equal(countCoinsOnBoard(autoWhite, 'white'), 9);
    assert.equal(autoWhite.currentTurn, 'black');

    // 3. Only 2 Black affordable -> auto-returns 2 Black
    const autoBlack = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    autoBlack.pieces = autoBlack.pieces.filter((p) => !['b-1', 'b-2'].includes(p.id));
    autoBlack.playerPotted = {
      white: { white: 0, black: 2 }, // 10 pts, only two-black option valid
      black: { white: 0, black: 0 },
    };
    const ab = resolveShotOutcome(autoBlack, ['striker']);
    assert.equal(ab.penaltyReturned, 'white');
    assert.equal(autoBlack.turnPhase, 'aiming');
    assert.deepEqual(autoBlack.playerPotted.white, { white: 0, black: 0 });
    assert.equal(countCoinsOnBoard(autoBlack, 'black'), 9);
    assert.equal(autoBlack.currentTurn, 'black');

    // 4. < 10 pts (only 1 Black = 5 pts) -> keeps coin, opponent gets 2 turns back-to-back
    const skipGame = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    skipGame.pieces = skipGame.pieces.filter((p) => p.id !== 'b-1');
    skipGame.playerPotted = {
      white: { white: 0, black: 1 }, // 5 pts < 10
      black: { white: 0, black: 0 },
    };
    const sk = resolveShotOutcome(skipGame, ['striker']);
    assert.equal(sk.penaltyReturned, null);
    assert.deepEqual(skipGame.playerPotted.white, { white: 0, black: 1 });
    assert.equal(skipGame.currentTurn, 'black');
    assert.equal(skipGame.extraTurns?.black, 1);
    // Bob's 1st turn misses -> Bob keeps turn for his 2nd back-to-back turn
    resolveShotOutcome(skipGame, []);
    assert.equal(skipGame.currentTurn, 'black');
    assert.equal(skipGame.extraTurns?.black, 0);
    // Bob's 2nd turn misses -> turn passes back to Alice
    resolveShotOutcome(skipGame, []);
    assert.equal(skipGame.currentTurn, 'white');

    // 5. Pending Queen + striker foul returns Queen to center
    const qFoul = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    qFoul.pieces = qFoul.pieces.filter((p) => p.id !== 'queen');
    resolveShotOutcome(qFoul, ['queen']);
    assert.equal(qFoul.queenPendingFor, 'white');
    const qf = resolveShotOutcome(qFoul, ['striker']);
    assert.equal(qf.queenReturned, true);
    assert.equal(qFoul.queenPendingFor, null);
    assert.equal(qFoul.queenCoverProgress, null);
    assert.equal(countCoinsOnBoard(qFoul, 'queen'), 1);
    assert.equal(qFoul.currentTurn, 'black');
  });

  it('requires Queen to be pocketed & covered to win and triggers coin toss when colors are missing', () => {
    // 1. Only Queen left (0W, 0B) -> game does NOT end; triggers toss for ['white', 'black']
    const queenAlone = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    queenAlone.playerPotted = {
      white: { white: 4, black: 4 },
      black: { white: 4, black: 5 },
    };
    queenAlone.pieces = queenAlone.pieces.filter(
      (p) => p.kind === 'striker' || p.kind === 'queen' || p.id === 'w-1',
    );
    // Simulate potting the last white coin while Queen stays on board
    queenAlone.pieces = queenAlone.pieces.filter((p) => p.id !== 'w-1');
    resolveShotOutcome(queenAlone, ['white']);
    assert.equal(queenAlone.result, null);
    assert.equal(queenAlone.turnPhase, 'toss');
    assert.deepEqual(queenAlone.pendingToss?.missing, ['white', 'black']);
    assert.equal(queenAlone.pendingToss?.stage, 'calling');

    // Deterministic call & flip: White calls heads, flip is tails -> Black wins toss
    const callRes = callTowerCoinToss(queenAlone, 'white', 'heads', 'tails');
    assert.equal(callRes.ok, true);
    assert.equal(callRes.winner, 'black');
    assert.deepEqual(queenAlone.pendingToss?.calls, { white: 'heads', black: 'tails' });
    assert.equal(queenAlone.pendingToss?.stage, 'choose-supplier');

    // Loser cannot choose supplier
    assert.equal(applyTowerTossChoice(queenAlone, 'white', 'self').ok, false);
    // Winner (Black) chooses opponent (White) to supply 1W + 1B
    const chooseRes = applyTowerTossChoice(queenAlone, 'black', 'opponent');
    assert.equal(chooseRes.ok, true);
    assert.equal(queenAlone.turnPhase, 'aiming');
    assert.equal(queenAlone.pendingToss, null);
    assert.equal(countCoinsOnBoard(queenAlone, 'white'), 1);
    assert.equal(countCoinsOnBoard(queenAlone, 'black'), 1);
    assert.deepEqual(queenAlone.playerPotted.white, { white: 4, black: 3 });

    // 2. Queen on board + only White left -> triggers toss for ['black']
    const onlyWhite = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    onlyWhite.playerPotted = {
      white: { white: 4, black: 5 },
      black: { white: 3, black: 4 },
    };
    onlyWhite.pieces = onlyWhite.pieces.filter(
      (p) => p.kind === 'striker' || p.kind === 'queen' || p.id === 'w-1' || p.id === 'w-2',
    );
    assert.deepEqual(getTowerTossMissingCoins(onlyWhite), ['black']);
    resolveShotOutcome(onlyWhite, []);
    assert.equal(onlyWhite.turnPhase, 'toss');
    assert.deepEqual(onlyWhite.pendingToss?.missing, ['black']);
    callTowerCoinToss(onlyWhite, 'black', 'tails', 'tails');
    assert.equal(onlyWhite.pendingToss?.winner, 'black');
    // Winner chooses 'self' to supply 1 Black coin
    assert.equal(applyTowerTossChoice(onlyWhite, 'black', 'self').ok, true);
    assert.equal(countCoinsOnBoard(onlyWhite, 'black'), 1);
    assert.deepEqual(onlyWhite.playerPotted.black, { white: 3, black: 3 });

    // 3. Repeated toss when Queen is still on board after clearing the supplied coin again
    onlyWhite.pieces = onlyWhite.pieces.filter((p) => p.kind !== 'black');
    onlyWhite.playerPotted.black.black += 1;
    resolveShotOutcome(onlyWhite, ['black']);
    assert.equal(onlyWhite.turnPhase, 'toss');
    assert.deepEqual(onlyWhite.pendingToss?.missing, ['black']);

    // 4. Queen pending (off board) and missing required cover color triggers toss
    const pendingMissing = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    pendingMissing.playerPotted = {
      white: { white: 4, black: 5 },
      black: { white: 5, black: 4 },
    };
    pendingMissing.pieces = pendingMissing.pieces.filter((p) => p.kind === 'striker' || p.kind === 'queen');
    pendingMissing.pieces = pendingMissing.pieces.filter((p) => p.kind !== 'queen');
    resolveShotOutcome(pendingMissing, ['queen']);
    assert.equal(pendingMissing.queenPendingFor, 'white');
    assert.equal(pendingMissing.turnPhase, 'toss');
    assert.deepEqual(pendingMissing.pendingToss?.missing, ['white', 'black']);

    // 5. Insufficient material: loser lacks required coin -> winner supplies & gets 2 turns back-to-back
    const shortLoser = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    shortLoser.playerPotted = {
      white: { white: 0, black: 9 }, // Alice holds 0 White
      black: { white: 8, black: 0 }, // Bob holds 8 White
    };
    shortLoser.pieces = shortLoser.pieces.filter(
      (p) => p.kind === 'striker' || p.kind === 'queen' || p.id === 'b-1',
    );
    resolveShotOutcome(shortLoser, []); // black on board, 0 white left
    assert.equal(shortLoser.turnPhase, 'toss');
    assert.deepEqual(shortLoser.pendingToss?.missing, ['white']);
    callTowerCoinToss(shortLoser, 'black', 'heads', 'heads'); // Bob wins; Alice (loser) has 0 White
    // Winner Bob cannot choose 'self' to fail? No, Bob HAS white, so Bob CAN choose 'opponent' to trigger penalty
    const penRes = applyTowerTossChoice(shortLoser, 'black', 'opponent');
    assert.equal(penRes.ok, true);
    assert.equal(penRes.penaltyTriggered, true);
    assert.equal(shortLoser.currentTurn, 'black');
    assert.equal(shortLoser.extraTurns?.black, 1);
    assert.equal(countCoinsOnBoard(shortLoser, 'white'), 1);
    assert.deepEqual(shortLoser.playerPotted.black, { white: 7, black: 0 });
    // Bob misses his 1st turn -> keeps turn for 2nd back-to-back turn
    resolveShotOutcome(shortLoser, []);
    assert.equal(shortLoser.currentTurn, 'black');
    assert.equal(shortLoser.extraTurns?.black, 0);
    // Bob misses his 2nd turn -> turn passes to Alice
    resolveShotOutcome(shortLoser, []);
    assert.equal(shortLoser.currentTurn, 'white');

    // 6. Rare split-supply edge case: missing W+B where White holds 9W/0B and Black holds 0W/9B
    const split = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    split.playerPotted = {
      white: { white: 9, black: 0 },
      black: { white: 0, black: 9 },
    };
    split.pieces = split.pieces.filter((p) => p.kind === 'striker' || p.kind === 'queen');
    resolveShotOutcome(split, []);
    assert.equal(split.turnPhase, 'toss');
    callTowerCoinToss(split, 'white', 'heads', 'heads');
    const splitRes = applyTowerTossChoice(split, 'white', 'self');
    assert.equal(splitRes.ok, true);
    assert.equal(splitRes.forcedFallback, true);
    assert.equal(countCoinsOnBoard(split, 'white'), 1);
    assert.equal(countCoinsOnBoard(split, 'black'), 1);
    assert.deepEqual(split.playerPotted.white, { white: 8, black: 0 });
    assert.deepEqual(split.playerPotted.black, { white: 0, black: 8 });

    // 7. Foul penalty resolves BEFORE checking coin toss trigger
    const foulThenToss = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    foulThenToss.playerPotted = {
      white: { white: 4, black: 5 },
      black: { white: 5, black: 4 },
    };
    foulThenToss.pieces = foulThenToss.pieces.filter((p) => p.kind === 'striker' || p.kind === 'queen');
    resolveShotOutcome(foulThenToss, ['striker']);
    assert.equal(foulThenToss.turnPhase, 'penalty'); // foul modal FIRST
    // Returning 1 White leaves Queen + 1 White (still missing Black!) -> triggers toss for ['black']
    assert.equal(applyTowerFoulChoice(foulThenToss, 'white', 'white').ok, true);
    assert.equal(foulThenToss.turnPhase, 'toss');
    assert.deepEqual(foulThenToss.pendingToss?.missing, ['black']);

    // 8. Match ends cleanly only once Queen is covered AND all white & black coins are gone
    const finishGame = createNewCarromGame({ mode: 'tower', whiteName: 'Alice', blackName: 'Bob' });
    finishGame.playerPotted = {
      white: { white: 4, black: 5 },
      black: { white: 4, black: 4 },
    };
    finishGame.queenPendingFor = 'black';
    finishGame.queenCoverProgress = { white: false, black: false };
    finishGame.currentTurn = 'black';
    finishGame.pieces = finishGame.pieces.filter(
      (p) => p.kind === 'striker' || p.id === 'w-1' || p.id === 'b-1',
    );
    finishGame.pieces = finishGame.pieces.filter((p) => p.id !== 'w-1' && p.id !== 'b-1');
    const fin = resolveShotOutcome(finishGame, ['white', 'black']);
    assert.equal(fin.queenCoveredBy, 'black');
    assert.equal(finishGame.turnPhase, 'gameover');
    assert.equal(finishGame.result?.winner, 'black');
  });
});
