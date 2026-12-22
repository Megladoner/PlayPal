import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chooseCarromAiShot } from './carromAI';
import {
  canPlaceStriker,
  createStrikerPiece,
  getBaselineY,
  launchStriker,
  stepCarromPhysics,
} from './carromPhysics';
import { createNewCarromGame, resolveShotOutcome } from './carromRules';
import {
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BOARD_CENTER,
  COIN_MASS,
  COIN_RADIUS,
  FIXED_DT,
  MIN_SHOT_POWER,
  PHYSICS_SUBSTEPS,
  POCKETS,
  type CarromAiDifficulty,
  type CarromGameState,
  type CarromPiece,
  type PieceKind,
  type PlayerSide,
} from './carromTypes';

function makeCoin(id: string, kind: 'white' | 'black' | 'queen', x: number, y: number): CarromPiece {
  return {
    id,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: COIN_RADIUS,
    mass: COIN_MASS,
  };
}

function makeCustomState(
  pieces: CarromPiece[],
  currentTurn: PlayerSide,
  overrides: Partial<CarromGameState> = {},
): CarromGameState {
  const base = createNewCarromGame({
    mode: 'classic',
    gameMode: 'computer',
    aiSide: currentTurn,
    aiDifficulty: 'master',
    whiteName: 'White',
    blackName: 'Black',
  });
  const strikerX = BOARD_CENTER;
  return {
    ...base,
    ...overrides,
    currentTurn,
    strikerX,
    pieces: [...pieces, createStrikerPiece(strikerX, currentTurn)],
  };
}

function simulateShot(state: CarromGameState, strikerX: number, angleRad: number, power: number) {
  const side = state.currentTurn;
  const sim: CarromGameState = {
    ...state,
    pieces: state.pieces.filter((p) => p.kind !== 'striker').map((p) => ({ ...p })),
    pottedThisShot: [],
    pottedCounts: { ...state.pottedCounts },
    result: null,
  };
  const striker = createStrikerPiece(strikerX, side);
  sim.pieces.push(striker);
  const launched = launchStriker(striker, Math.cos(angleRad), Math.sin(angleRad), power);
  assert.equal(launched, true, 'AI shot must meet minimum launch power');

  const potted: PieceKind[] = [];
  for (let f = 0; f < 300; f += 1) {
    const res = stepCarromPhysics(sim.pieces, FIXED_DT, PHYSICS_SUBSTEPS);
    for (const ev of res.events) {
      if (ev.type === 'pocket') potted.push(ev.kind);
    }
    if (res.settled) break;
  }
  return resolveShotOutcome(sim, potted);
}

describe('Carrom AI planner', () => {
  it('returns valid, unobstructed, clamped shots across all 4 difficulties for White and Black', () => {
    const difficulties: CarromAiDifficulty[] = ['rookie', 'casual', 'club', 'master'];
    const sides: PlayerSide[] = ['white', 'black'];

    for (const side of sides) {
      const state = createNewCarromGame({
        mode: 'classic',
        gameMode: 'computer',
        aiSide: side,
        whiteName: 'P1',
        blackName: 'AI',
      });
      state.currentTurn = side;
      state.pieces = state.pieces.filter((p) => p.kind !== 'striker');
      state.pieces.push(createStrikerPiece(BOARD_CENTER, side));

      const nonStriker = state.pieces.filter((p) => p.kind !== 'striker');
      const by = getBaselineY(side);

      for (const difficulty of difficulties) {
        const shot = chooseCarromAiShot(state, { difficulty, seed: 42 });
        assert.ok(Number.isFinite(shot.strikerX));
        assert.ok(Number.isFinite(shot.angleRad));
        assert.ok(Number.isFinite(shot.power));
        assert.ok(shot.strikerX >= BASELINE_MIN_X - 1e-6 && shot.strikerX <= BASELINE_MAX_X + 1e-6);
        assert.ok(shot.power >= MIN_SHOT_POWER && shot.power <= 1.0);
        assert.equal(
          canPlaceStriker(nonStriker, shot.strikerX, by),
          true,
          `${difficulty} as ${side} picked obstructed strikerX=${shot.strikerX}`,
        );
      }
    }
  });

  it('produces identical shots for the same seed (deterministic)', () => {
    const state = createNewCarromGame({ mode: 'classic', whiteName: 'A', blackName: 'B' });
    const s1 = chooseCarromAiShot(state, { difficulty: 'club', seed: 123456 });
    const s2 = chooseCarromAiShot(state, { difficulty: 'club', seed: 123456 });
    assert.deepEqual(s1, s2);
  });

  it('never crashes on opening break or endgame with 1 coin + Queen remaining', () => {
    const opening = createNewCarromGame({ mode: 'classic', whiteName: 'A', blackName: 'B' });
    const breakShot = chooseCarromAiShot(opening, { difficulty: 'master', seed: 7 });
    assert.ok(breakShot.power >= MIN_SHOT_POWER && breakShot.power <= 1);

    const endgame = makeCustomState(
      [
        makeCoin('w-1', 'white', 190, 210),
        makeCoin('queen', 'queen', 410, 240),
      ],
      'white',
      { queenOwner: null, queenPendingFor: null, shotCount: 18 },
    );
    for (const difficulty of ['rookie', 'casual', 'club', 'master'] as const) {
      const shot = chooseCarromAiShot(endgame, { difficulty, seed: 99 });
      assert.ok(Number.isFinite(shot.strikerX));
      assert.ok(Number.isFinite(shot.angleRad));
      assert.ok(shot.power >= MIN_SHOT_POWER && shot.power <= 1);
    }
  });

  it('pots an obvious straight-in coin without fouling on Club and Master', () => {
    // Place a white coin straight on the line toward the top-left corner pocket from White's baseline
    const pocket = POCKETS[0];
    const targetCoin = makeCoin('w-1', 'white', pocket.x + 88, pocket.y + 88);
    // Keep a distant black coin on the board so the match doesn't end instantly before checking summary
    const otherBlack = makeCoin('b-1', 'black', 490, 320);
    const state = makeCustomState([targetCoin, otherBlack], 'white', { shotCount: 4 });

    for (const difficulty of ['club', 'master'] as const) {
      const shot = chooseCarromAiShot(state, { difficulty, seed: 2025 });
      const outcome = simulateShot(state, shot.strikerX, shot.angleRad, shot.power);
      assert.equal(outcome.foul, false, `${difficulty} fouled on obvious pot`);
      assert.ok(
        outcome.ownPottedCount >= 1,
        `${difficulty} missed obvious straight-in pot (label=${shot.label}, power=${shot.power.toFixed(2)})`,
      );
    }
  });

  it('prioritizes covering the Queen with an own coin when Queen cover is pending', () => {
    // Set up an easy straight-in own coin for White AND a distracting opponent coin near a pocket
    const leftPocket = POCKETS[0];
    const rightPocket = POCKETS[1];
    const ownCoin = makeCoin('w-1', 'white', leftPocket.x + 92, leftPocket.y + 92);
    const opponentCoin = makeCoin('b-1', 'black', rightPocket.x - 86, rightPocket.y + 86);

    const state = makeCustomState([ownCoin, opponentCoin], 'white', {
      queenPendingFor: 'white',
      queenOwner: null,
      shotCount: 6,
    });

    const shot = chooseCarromAiShot(state, { difficulty: 'master', seed: 31415 });
    const outcome = simulateShot(state, shot.strikerX, shot.angleRad, shot.power);
    assert.equal(outcome.foul, false, 'Master must not foul while covering pending Queen');
    assert.equal(outcome.queenCoveredBy, 'white', 'Master must cover the pending Queen');
    assert.ok(outcome.ownPottedCount >= 1);
  });
});
