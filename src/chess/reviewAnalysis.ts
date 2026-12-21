import { Chess, type Color, type Move } from 'chess.js';
import type { RawUciScore, StockfishClient } from './stockfishEngine';

export const REVIEW_DEPTH = 14;

export type MoveLabel =
  | 'Best'
  | 'Excellent'
  | 'Good'
  | 'Inaccuracy'
  | 'Mistake'
  | 'Blunder';

export const MOVE_LABELS: MoveLabel[] = [
  'Best',
  'Excellent',
  'Good',
  'Inaccuracy',
  'Mistake',
  'Blunder',
];

export type PositionScore =
  | { kind: 'cp'; cp: number }
  | { kind: 'mate'; mate: number }
  | { kind: 'checkmate'; winner: Color }
  | { kind: 'draw' };

export interface ReviewedMove {
  ply: number; // 1-indexed ply matching move index + 1
  color: Color;
  san: string;
  playedUci: string;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  label: MoveLabel;
  drop: number;
  accuracy: number;
  scoreBefore: PositionScore;
  scoreAfter: PositionScore;
}

export interface PlayerReviewSummary {
  accuracy: number;
  counts: Record<MoveLabel, number>;
  totalMoves: number;
}

export interface GameReviewResult {
  positionScores: Array<PositionScore | null>; // index = ply (0..historyLength)
  bestMoves: Array<string | null>; // index = ply (0..historyLength)
  moves: ReviewedMove[]; // length = historyLength (entry i is ply i + 1)
  summary: {
    white: PlayerReviewSummary;
    black: PlayerReviewSummary;
  };
  complete: boolean;
}

export const LABEL_META: Record<
  MoveLabel,
  { short: string; badgeClass: string; textClass: string; dotClass: string }
> = {
  Best: {
    short: '★',
    badgeClass: 'bg-emerald-500/25 border-emerald-400/70 text-emerald-200',
    textClass: 'text-emerald-300',
    dotClass: 'bg-emerald-400',
  },
  Excellent: {
    short: '!',
    badgeClass: 'bg-teal-500/25 border-teal-400/60 text-teal-200',
    textClass: 'text-teal-300',
    dotClass: 'bg-teal-400',
  },
  Good: {
    short: '✓',
    badgeClass: 'bg-sky-500/25 border-sky-400/60 text-sky-200',
    textClass: 'text-sky-300',
    dotClass: 'bg-sky-400',
  },
  Inaccuracy: {
    short: '?!',
    badgeClass: 'bg-amber-500/25 border-amber-400/70 text-amber-200',
    textClass: 'text-amber-300',
    dotClass: 'bg-amber-400',
  },
  Mistake: {
    short: '?',
    badgeClass: 'bg-orange-500/25 border-orange-400/70 text-orange-200',
    textClass: 'text-orange-300',
    dotClass: 'bg-orange-400',
  },
  Blunder: {
    short: '??',
    badgeClass: 'bg-rose-500/30 border-rose-400/80 text-rose-100',
    textClass: 'text-rose-300',
    dotClass: 'bg-rose-500',
  },
};

export function createEmptyCounts(): Record<MoveLabel, number> {
  return {
    Best: 0,
    Excellent: 0,
    Good: 0,
    Inaccuracy: 0,
    Mistake: 0,
    Blunder: 0,
  };
}

/**
 * Convert a raw UCI score (always from side-to-move POV) to White's point of view.
 */
export function scoreFromUci(raw: RawUciScore, sideToMove: Color): PositionScore {
  if (raw.type === 'mate') {
    if (raw.value === 0) {
      return { kind: 'checkmate', winner: sideToMove === 'w' ? 'b' : 'w' };
    }
    const whiteMate = sideToMove === 'w' ? raw.value : -raw.value;
    return { kind: 'mate', mate: whiteMate };
  }
  const whiteCp = sideToMove === 'w' ? raw.value : -raw.value;
  return { kind: 'cp', cp: whiteCp };
}

/**
 * Score finished positions directly without invoking Stockfish.
 */
export function scoreFinishedPosition(game: Chess): PositionScore | null {
  if (game.isCheckmate()) {
    return { kind: 'checkmate', winner: game.turn() === 'w' ? 'b' : 'w' };
  }
  if (game.isDraw()) {
    return { kind: 'draw' };
  }
  return null;
}

/**
 * Convert White's POV score into White's win percentage (0..100).
 * Formula: win = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)
 */
export function scoreToWhiteWinPct(score: PositionScore): number {
  if (score.kind === 'draw') return 50;
  if (score.kind === 'checkmate') return score.winner === 'w' ? 100 : 0;
  if (score.kind === 'mate') return score.mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * score.cp)) - 1);
}

export function scoreToMoverWinPct(score: PositionScore, mover: Color): number {
  const whiteWin = scoreToWhiteWinPct(score);
  return mover === 'w' ? whiteWin : 100 - whiteWin;
}

export function moveToUci(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`.toLowerCase();
}

export function classifyMove(
  playedUci: string,
  bestMoveUci: string | null,
  scoreBefore: PositionScore,
  scoreAfter: PositionScore,
  mover: Color,
): { label: MoveLabel; drop: number; accuracy: number } {
  const winBefore = scoreToMoverWinPct(scoreBefore, mover);
  const winAfter = scoreToMoverWinPct(scoreAfter, mover);
  const drop = Math.max(0, winBefore - winAfter);

  const isBest =
    bestMoveUci !== null && playedUci.toLowerCase() === bestMoveUci.toLowerCase();

  let label: MoveLabel;
  if (isBest) {
    label = 'Best';
  } else if (drop < 2) {
    label = 'Excellent';
  } else if (drop < 5) {
    label = 'Good';
  } else if (drop < 10) {
    label = 'Inaccuracy';
  } else if (drop < 20) {
    label = 'Mistake';
  } else {
    label = 'Blunder';
  }

  const rawAccuracy = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  const accuracy = Math.max(0, Math.min(100, rawAccuracy));

  return { label, drop, accuracy };
}

export function uciToSanOnFen(fen: string, uci: string | null): string | null {
  if (!uci || uci.length < 4) return null;
  try {
    const temp = new Chess(fen);
    const move = temp.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length >= 5 ? uci[4] : undefined,
    });
    return move.san;
  } catch {
    return null;
  }
}

export function formatEvalLabel(score: PositionScore | null): string {
  if (!score) return '…';
  if (score.kind === 'checkmate') {
    return score.winner === 'w' ? '1-0' : '0-1';
  }
  if (score.kind === 'draw') return '0.0';
  if (score.kind === 'mate') {
    return `M${Math.abs(score.mate)}`;
  }
  const pawns = score.cp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export function isWhiteWinningScore(score: PositionScore | null): boolean {
  if (!score) return true;
  if (score.kind === 'checkmate') return score.winner === 'w';
  if (score.kind === 'draw') return true;
  if (score.kind === 'mate') return score.mate > 0;
  return score.cp >= 0;
}

export function buildReviewSummary(moves: ReviewedMove[]): {
  white: PlayerReviewSummary;
  black: PlayerReviewSummary;
} {
  const whiteCounts = createEmptyCounts();
  const blackCounts = createEmptyCounts();
  let whiteSum = 0;
  let whiteCount = 0;
  let blackSum = 0;
  let blackCount = 0;

  for (const m of moves) {
    if (m.color === 'w') {
      whiteCounts[m.label] += 1;
      whiteSum += m.accuracy;
      whiteCount += 1;
    } else {
      blackCounts[m.label] += 1;
      blackSum += m.accuracy;
      blackCount += 1;
    }
  }

  return {
    white: {
      accuracy: whiteCount > 0 ? whiteSum / whiteCount : 100,
      counts: whiteCounts,
      totalMoves: whiteCount,
    },
    black: {
      accuracy: blackCount > 0 ? blackSum / blackCount : 100,
      counts: blackCounts,
      totalMoves: blackCount,
    },
  };
}

export function buildPartialReviewResult(
  verboseHistory: Move[],
  fens: string[],
  positionScores: Array<PositionScore | null>,
  bestMoves: Array<string | null>,
  complete: boolean,
): GameReviewResult {
  const moves: ReviewedMove[] = [];
  for (let i = 0; i < verboseHistory.length; i++) {
    const before = positionScores[i];
    const after = positionScores[i + 1];
    if (!before || !after) continue;

    const mv = verboseHistory[i];
    const playedUci = moveToUci(mv);
    const bestUci = bestMoves[i] ?? null;
    const { label, drop, accuracy } = classifyMove(
      playedUci,
      bestUci,
      before,
      after,
      mv.color,
    );
    moves.push({
      ply: i + 1,
      color: mv.color,
      san: mv.san,
      playedUci,
      bestMoveUci: bestUci,
      bestMoveSan: uciToSanOnFen(fens[i], bestUci),
      label,
      drop,
      accuracy,
      scoreBefore: before,
      scoreAfter: after,
    });
  }

  return {
    positionScores: [...positionScores],
    bestMoves: [...bestMoves],
    moves,
    summary: buildReviewSummary(moves),
    complete,
  };
}

export async function analyzeGamePositions(
  engine: StockfishClient,
  verboseHistory: Move[],
  options: {
    depth?: number;
    isCancelled: () => boolean;
    onProgress: (completed: number, total: number, snapshot: GameReviewResult) => void;
  },
): Promise<GameReviewResult | null> {
  const depth = options.depth ?? REVIEW_DEPTH;
  const temp = new Chess();
  const fens: string[] = [temp.fen()];
  const finishedScores: Array<PositionScore | null> = [scoreFinishedPosition(temp)];
  const turns: Color[] = [temp.turn()];

  for (const mv of verboseHistory) {
    temp.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
    fens.push(temp.fen());
    finishedScores.push(scoreFinishedPosition(temp));
    turns.push(temp.turn());
  }

  const total = fens.length;
  const positionScores: Array<PositionScore | null> = new Array(total).fill(null);
  const bestMoves: Array<string | null> = new Array(total).fill(null);

  for (let ply = 0; ply < total; ply++) {
    if (options.isCancelled()) {
      return buildPartialReviewResult(
        verboseHistory,
        fens,
        positionScores,
        bestMoves,
        false,
      );
    }

    const finished = finishedScores[ply];
    if (finished) {
      positionScores[ply] = finished;
      bestMoves[ply] = null;
    } else {
      const evalRes = await engine.evaluatePosition(fens[ply], depth);
      if (options.isCancelled() || !evalRes) {
        return buildPartialReviewResult(
          verboseHistory,
          fens,
          positionScores,
          bestMoves,
          false,
        );
      }
      bestMoves[ply] = evalRes.bestMove;
      positionScores[ply] = evalRes.score
        ? scoreFromUci(evalRes.score, turns[ply])
        : { kind: 'cp', cp: 0 };
    }

    options.onProgress(
      ply + 1,
      total,
      buildPartialReviewResult(
        verboseHistory,
        fens,
        positionScores,
        bestMoves,
        ply + 1 === total,
      ),
    );
  }

  return buildPartialReviewResult(
    verboseHistory,
    fens,
    positionScores,
    bestMoves,
    true,
  );
}
