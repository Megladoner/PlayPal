import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canPlaceStriker,
  createInitialRack,
  createStrikerPiece,
  findNearestValidStrikerX,
  getBaselineY,
  getTotalMomentum,
  launchStriker,
  stepCarromPhysics,
} from './carromPhysics';
import { countCoinsOnBoard, createNewCarromGame, resolveShotOutcome } from './carromRules';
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
