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

export interface LabelMeta {
  short: string;
  colorHex: string;
  iconColorClass: string;
  badgeClass: string;
  textClass: string;
  dotClass: string;
  squareFromBg: string;
  squareToBg: string;
  squareRing: string;
}

export const LABEL_META: Record<MoveLabel, LabelMeta> = {
  Best: {
    short: '★',
    colorHex: '#52b141',
    iconColorClass: 'text-white',
    badgeClass: 'bg-[#52b141]/25 border-[#52b141]/80 text-[#bbf7d0]',
    textClass: 'text-[#86efac]',
    dotClass: 'bg-[#52b141]',
    squareFromBg: 'rgba(82, 177, 65, 0.36)',
    squareToBg: 'rgba(82, 177, 65, 0.56)',
    squareRing: 'rgba(187, 247, 208, 0.92)',
  },
  Excellent: {
    short: '👍',
    colorHex: '#8bbf3e',
    iconColorClass: 'text-slate-950',
    badgeClass: 'bg-[#8bbf3e]/25 border-[#8bbf3e]/80 text-[#ecfccb]',
    textClass: 'text-[#bef264]',
    dotClass: 'bg-[#8bbf3e]',
    squareFromBg: 'rgba(139, 191, 62, 0.34)',
    squareToBg: 'rgba(139, 191, 62, 0.54)',
    squareRing: 'rgba(236, 252, 203, 0.9)',
  },
  Good: {
    short: '✓',
    colorHex: '#7f94a8',
    iconColorClass: 'text-white',
    badgeClass: 'bg-[#7f94a8]/30 border-[#94a3b8]/75 text-slate-100',
    textClass: 'text-slate-200',
    dotClass: 'bg-[#90a4b7]',
    squareFromBg: 'rgba(144, 153, 162, 0.34)',
    squareToBg: 'rgba(144, 153, 162, 0.52)',
    squareRing: 'rgba(226, 232, 240, 0.85)',
  },
  Inaccuracy: {
    short: '?!',
    colorHex: '#f7c631',
    iconColorClass: 'text-slate-950',
    badgeClass: 'bg-[#f7c631]/25 border-[#f7c631]/85 text-[#fef08a]',
    textClass: 'text-[#fde047]',
    dotClass: 'bg-[#f7c631]',
    squareFromBg: 'rgba(247, 198, 49, 0.36)',
    squareToBg: 'rgba(247, 198, 49, 0.56)',
    squareRing: 'rgba(254, 240, 138, 0.95)',
  },
  Mistake: {
    short: '?',
    colorHex: '#e69126',
    iconColorClass: 'text-white',
    badgeClass: 'bg-[#e69126]/28 border-[#e69126]/85 text-[#fed7aa]',
    textClass: 'text-[#fdba74]',
    dotClass: 'bg-[#e69126]',
    squareFromBg: 'rgba(230, 145, 38, 0.38)',
    squareToBg: 'rgba(230, 145, 38, 0.58)',
    squareRing: 'rgba(253, 186, 116, 0.95)',
  },
  Blunder: {
    short: '??',
    colorHex: '#ca3431',
    iconColorClass: 'text-white',
    badgeClass: 'bg-[#ca3431]/32 border-[#ef4444]/85 text-[#fecaca]',
    textClass: 'text-[#fca5a5]',
    dotClass: 'bg-[#ca3431]',
    squareFromBg: 'rgba(202, 52, 49, 0.40)',
    squareToBg: 'rgba(202, 52, 49, 0.62)',
    squareRing: 'rgba(254, 202, 202, 0.95)',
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
