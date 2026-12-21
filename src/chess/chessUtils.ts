import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';

export type PromotionPiece = Extract<PieceSymbol, 'q' | 'r' | 'b' | 'n'>;

export interface LastMove {
  from: Square;
  to: Square;
}

export type GameOverReason =
  | 'checkmate'
  | 'stalemate'
  | 'threefold'
  | 'insufficient'
  | 'fifty-move'
  | 'timeout'
  | 'timeout-draw'
  | 'resign'
  | 'agreement'
  | 'draw';

export interface GameOverInfo {
  reason: GameOverReason;
  title: string;
  subtitle: string;
  winner: Color | null;
  checkmatedColor?: Color;
}

export interface CapturedAndMaterial {
  capturedByWhite: PieceSymbol[];
  capturedByBlack: PieceSymbol[];
  whiteAdvantage: number;
  blackAdvantage: number;
  totalCaptures: number;
}

export interface HistorySnapshot {
  fen: string;
  lastMove: LastMove | null;
  checkedKingSquare: Square | null;
  captured: CapturedAndMaterial;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const CAPTURE_SORT_ORDER: Record<PieceSymbol, number> = {
  q: 0,
  r: 1,
  b: 2,
  n: 3,
  p: 4,
  k: 5,
};

export function hasOnlyKing(game: Chess, color: Color): boolean {
  const board = game.board();
  for (const row of board) {
    for (const cell of row) {
      if (cell && cell.color === color && cell.type !== 'k') {
        return false;
      }
    }
  }
  return true;
}

export function getGameOverInfo(
  game: Chess,
  whiteName: string,
  blackName: string,
): GameOverInfo | null {
  if (!game.isGameOver()) return null;

  if (game.isCheckmate()) {
    const loser: Color = game.turn();
    const winner: Color = loser === 'w' ? 'b' : 'w';
    const winnerName = winner === 'w' ? whiteName : blackName;
    return {
      reason: 'checkmate',
      title: `${winnerName} Wins!`,
      subtitle: 'Checkmate',
      winner,
      checkmatedColor: loser,
    };
  }

  if (game.isStalemate()) {
    return { reason: 'stalemate', title: 'Draw', subtitle: 'Stalemate', winner: null };
  }

  if (game.isThreefoldRepetition()) {
    return { reason: 'threefold', title: 'Draw', subtitle: 'Threefold repetition', winner: null };
  }

  if (game.isInsufficientMaterial()) {
    return { reason: 'insufficient', title: 'Draw', subtitle: 'Insufficient material', winner: null };
  }

  if (game.isDrawByFiftyMoves()) {
    return { reason: 'fifty-move', title: 'Draw', subtitle: '50-move rule', winner: null };
  }

  if (game.isDraw()) {
    return { reason: 'draw', title: 'Draw', subtitle: 'Drawn position', winner: null };
  }

  return null;
}

export function getLastMoveFromHistory(game: Chess): LastMove | null {
  const history = game.history({ verbose: true });
  const latest = history[history.length - 1];
  return latest ? { from: latest.from, to: latest.to } : null;
}

export function computeCapturedAndMaterial(
  board: ReturnType<Chess['board']>,
  verboseHistory: Move[],
): CapturedAndMaterial {
  const capturedByWhite: PieceSymbol[] = [];
  const capturedByBlack: PieceSymbol[] = [];

  for (const move of verboseHistory) {
    if (move.captured) {
      if (move.color === 'w') {
        capturedByWhite.push(move.captured);
      } else {
        capturedByBlack.push(move.captured);
      }
    }
  }

  const sortCaptured = (a: PieceSymbol, b: PieceSymbol) =>
    CAPTURE_SORT_ORDER[a] - CAPTURE_SORT_ORDER[b];
  capturedByWhite.sort(sortCaptured);
  capturedByBlack.sort(sortCaptured);

  let whiteMaterial = 0;
  let blackMaterial = 0;
  for (const row of board) {
    for (const cell of row) {
      if (!cell) continue;
      if (cell.color === 'w') {
        whiteMaterial += PIECE_VALUES[cell.type];
      } else {
        blackMaterial += PIECE_VALUES[cell.type];
      }
    }
  }

  const diff = whiteMaterial - blackMaterial;
  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdvantage: diff > 0 ? diff : 0,
    blackAdvantage: diff < 0 ? -diff : 0,
    totalCaptures: capturedByWhite.length + capturedByBlack.length,
  };
}

export function buildHistorySnapshot(verboseHistory: Move[], ply: number): HistorySnapshot {
  const replay = new Chess();
  const clampedPly = Math.max(0, Math.min(ply, verboseHistory.length));
  const slice = verboseHistory.slice(0, clampedPly);

  for (const move of slice) {
    replay.move(move.san);
  }

  const latest = slice[slice.length - 1];
  const checkedKingSquare = replay.isCheck()
    ? replay.findPiece({ type: 'k', color: replay.turn() })[0] ?? null
    : null;

  return {
    fen: replay.fen(),
    lastMove: latest ? { from: latest.from, to: latest.to } : null,
    checkedKingSquare,
    captured: computeCapturedAndMaterial(replay.board(), slice),
  };
}

export function parseUciMove(uci: string): {
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
} | null {
  const match = uci.trim().match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i);
  if (!match) return null;
  return {
    from: match[1].toLowerCase() as Square,
    to: match[2].toLowerCase() as Square,
    promotion: match[3] ? (match[3].toLowerCase() as PromotionPiece) : undefined,
  };
}

export function formatDurationMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
