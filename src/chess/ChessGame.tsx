import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import { ArrowLeft, ArrowLeftRight, Crown, Home, RotateCcw, Undo2 } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Chessboard, defaultPieces } from 'react-chessboard';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { PlayerAvatar } from '../components/PlayerAvatar';
import type { UserProfile } from '../profile/profileStore';
import { ChessHub, type ChessMatchConfig, type SideChoice } from './ChessHub';

interface ChessGameProps {
  profile: UserProfile;
  onBackHome: () => void;
}

interface PendingPromotion {
  from: Square;
  to: Square;
  color: Color;
}

interface LastMove {
  from: Square;
  to: Square;
}

type PromotionPiece = Extract<PieceSymbol, 'q' | 'r' | 'b' | 'n'>;

type GameOverReason =
  | 'checkmate'
  | 'stalemate'
  | 'threefold'
  | 'insufficient'
  | 'fifty-move'
  | 'draw';

interface GameOverInfo {
  reason: GameOverReason;
  title: string;
  subtitle: string;
  winner: Color | null;
}

const PROMOTION_OPTIONS: Array<{ symbol: PromotionPiece; label: string }> = [
  { symbol: 'q', label: 'Queen' },
  { symbol: 'r', label: 'Rook' },
  { symbol: 'b', label: 'Bishop' },
  { symbol: 'n', label: 'Knight' },
];

const LIGHT_SQUARE_COLOR = '#f0e7d5';
const DARK_SQUARE_COLOR = '#3a6ea5';

function getGameOverInfo(game: Chess, whiteName: string, blackName: string): GameOverInfo | null {
  if (!game.isGameOver()) return null;

  if (game.isCheckmate()) {
    const winner: Color = game.turn() === 'w' ? 'b' : 'w';
    const winnerName = winner === 'w' ? whiteName : blackName;
    return {
      reason: 'checkmate',
      title: `${winnerName} Wins!`,
      subtitle: 'Checkmate',
      winner,
    };
  }

  if (game.isStalemate()) {
    return {
      reason: 'stalemate',
      title: 'Draw',
      subtitle: 'Stalemate',
      winner: null,
    };
  }

  if (game.isThreefoldRepetition()) {
    return {
      reason: 'threefold',
      title: 'Draw',
      subtitle: 'Threefold repetition',
      winner: null,
    };
  }

  if (game.isInsufficientMaterial()) {
    return {
      reason: 'insufficient',
      title: 'Draw',
      subtitle: 'Insufficient material',
      winner: null,
    };
  }

  if (game.isDrawByFiftyMoves()) {
    return {
      reason: 'fifty-move',
      title: 'Draw',
      subtitle: '50-move rule',
      winner: null,
    };
  }

  if (game.isDraw()) {
    return {
      reason: 'draw',
      title: 'Draw',
      subtitle: 'Drawn position',
      winner: null,
    };
  }

  return null;
}

function getLastMoveFromHistory(game: Chess): LastMove | null {
  const history = game.history({ verbose: true });
  const latest = history[history.length - 1];
  return latest ? { from: latest.from, to: latest.to } : null;
}

export function ChessGame({ profile, onBackHome }: ChessGameProps) {
  const gameRef = useRef<Chess>(new Chess());
  const [matchConfig, setMatchConfig] = useState<ChessMatchConfig | null>(null);
  const [draftPlayerName, setDraftPlayerName] = useState<string>(() =>
    profile.name.trim().slice(0, 18),
  );
  const [draftOpponentName, setDraftOpponentName] = useState<string>('');
  const [draftSideChoice, setDraftSideChoice] = useState<SideChoice>('white');

  const [fen, setFen] = useState<string>(() => gameRef.current.fen());
  const [version, setVersion] = useState<number>(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [dragSquare, setDragSquare] = useState<Square | null>(null);
  const [lastMove, setLastMove] = useState<LastMove | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const [gameOverDismissed, setGameOverDismissed] = useState<boolean>(false);
  const [confirmBackOpen, setConfirmBackOpen] = useState<boolean>(false);

  const playerSide: Color = matchConfig?.playerSide ?? 'w';
  const playerName = matchConfig?.playerName ?? (profile.name.trim() || 'Player 1');
  const opponentName = matchConfig?.opponentName ?? 'Player 2';
  const whiteName = playerSide === 'w' ? playerName : opponentName;
  const blackName = playerSide === 'b' ? playerName : opponentName;

  const syncFromGame = useCallback((nextLastMove?: LastMove | null) => {
    const game = gameRef.current;
    setFen(game.fen());
    setLastMove(nextLastMove !== undefined ? nextLastMove : getLastMoveFromHistory(game));
    setVersion((v) => v + 1);
  }, []);

  const handleStartGame = useCallback(
    (config: ChessMatchConfig) => {
      setDraftPlayerName(config.playerName);
      setDraftOpponentName(config.opponentName === 'Player 2' ? '' : config.opponentName);
      setDraftSideChoice(config.sideChoice);
      setMatchConfig(config);

      gameRef.current.reset();
      setOrientation(config.playerSide === 'w' ? 'white' : 'black');
      setSelectedSquare(null);
      setDragSquare(null);
      setPendingPromotion(null);
      setGameOverDismissed(false);
      setConfirmBackOpen(false);
      syncFromGame(null);
    },
    [syncFromGame],
  );

  const returnToSetup = useCallback(() => {
    setConfirmBackOpen(false);
    setPendingPromotion(null);
    setSelectedSquare(null);
    setDragSquare(null);
    setGameOverDismissed(false);
    setMatchConfig(null);
  }, []);

  const handleBackToSetupClick = useCallback(() => {
    const hasMoves = gameRef.current.history().length > 0;
    const isOver = gameRef.current.isGameOver();
    if (hasMoves && !isOver) {
      setConfirmBackOpen(true);
      return;
    }
    returnToSetup();
  }, [returnToSetup]);

  const game = gameRef.current;
  const activeTurn = game.turn();
  const inCheck = game.isCheck();
  const gameOver = useMemo(() => {
    void version;
    return getGameOverInfo(gameRef.current, whiteName, blackName);
  }, [blackName, version, whiteName]);

  const canUndo = useMemo(() => {
    void version;
    return gameRef.current.history().length > 0;
  }, [version]);

  const moveNumber = useMemo(() => {
    void version;
    return gameRef.current.moveNumber();
  }, [version]);

  const checkedKingSquare = useMemo<Square | null>(() => {
    void version;
    if (!gameRef.current.isCheck()) return null;
    const kings = gameRef.current.findPiece({ type: 'k', color: gameRef.current.turn() });
    return kings[0] ?? null;
  }, [version]);

  const activeHighlightSquare = dragSquare ?? selectedSquare;

  const legalMovesForSelected = useMemo<Move[]>(() => {
    void version;
    if (!activeHighlightSquare) return [];
    return gameRef.current.moves({ square: activeHighlightSquare, verbose: true });
  }, [activeHighlightSquare, version]);

  const tryCommitMove = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece): boolean => {
      try {
        const moved = gameRef.current.move(
          promotion ? { from, to, promotion } : { from, to },
        );
        setSelectedSquare(null);
        setDragSquare(null);
        setPendingPromotion(null);
        setGameOverDismissed(false);
        syncFromGame({ from: moved.from, to: moved.to });
        return true;
      } catch {
        return false;
      }
    },
    [syncFromGame],
  );

  const attemptMoveOrPromptPromotion = useCallback(
    (from: Square, to: Square): boolean => {
      const current = gameRef.current;
      if (current.isGameOver()) return false;

      const legal = current.moves({ square: from, verbose: true });
      const matching = legal.filter((m) => m.to === to);
      if (matching.length === 0) {
        return false;
      }

      if (matching.some((m) => m.isPromotion())) {
        setSelectedSquare(null);
        setPendingPromotion({ from, to, color: current.turn() });
        return false;
      }

      return tryCommitMove(from, to);
    },
    [tryCommitMove],
  );

  const handleSquareClick = useCallback(
    ({ square }: { square: string }) => {
      const sq = square as Square;
      const current = gameRef.current;
      if (current.isGameOver() || pendingPromotion || confirmBackOpen) return;

      if (selectedSquare === sq) {
        setSelectedSquare(null);
        return;
      }

      if (selectedSquare) {
        const isTarget = current
          .moves({ square: selectedSquare, verbose: true })
          .some((m) => m.to === sq);
        if (isTarget) {
          attemptMoveOrPromptPromotion(selectedSquare, sq);
          return;
        }
      }

      const pieceOnSquare = current.get(sq);
      if (pieceOnSquare && pieceOnSquare.color === current.turn()) {
        setSelectedSquare(sq);
      } else {
        setSelectedSquare(null);
      }
    },
    [attemptMoveOrPromptPromotion, confirmBackOpen, pendingPromotion, selectedSquare],
  );

  const handlePieceDrop = useCallback(
    ({
      sourceSquare,
      targetSquare,
    }: {
      sourceSquare: string;
      targetSquare: string | null;
    }): boolean => {
      setDragSquare(null);
      if (!targetSquare || pendingPromotion || confirmBackOpen) return false;
      const from = sourceSquare as Square;
      const to = targetSquare as Square;
      if (from === to) return false;
      return attemptMoveOrPromptPromotion(from, to);
    },
    [attemptMoveOrPromptPromotion, confirmBackOpen, pendingPromotion],
  );

  const handleCanDragPiece = useCallback(
    ({ piece }: { piece: { pieceType: string } }): boolean => {
      if (pendingPromotion || confirmBackOpen || gameRef.current.isGameOver()) return false;
      const pieceColor = piece.pieceType[0];
      return pieceColor === gameRef.current.turn();
    },
    [confirmBackOpen, pendingPromotion],
  );

  const handlePieceDrag = useCallback(
    ({ square }: { square: string | null }) => {
      if (!square || pendingPromotion || confirmBackOpen || gameRef.current.isGameOver()) return;
      const sq = square as Square;
      const pieceOnSquare = gameRef.current.get(sq);
      if (pieceOnSquare && pieceOnSquare.color === gameRef.current.turn()) {
        setDragSquare(sq);
      }
    },
    [confirmBackOpen, pendingPromotion],
  );

  const handlePieceDragCancel = useCallback(() => {
    setDragSquare(null);
  }, []);

  const handlePromotionChoice = useCallback(
    (piece: PromotionPiece) => {
      if (!pendingPromotion) return;
      tryCommitMove(pendingPromotion.from, pendingPromotion.to, piece);
    },
    [pendingPromotion, tryCommitMove],
  );

  const handleCancelPromotion = useCallback(() => {
    setPendingPromotion(null);
    setSelectedSquare(null);
    setDragSquare(null);
  }, []);

  const handleUndo = useCallback(() => {
    const undone = gameRef.current.undo();
    if (!undone) return;
    setSelectedSquare(null);
    setDragSquare(null);
    setPendingPromotion(null);
    setGameOverDismissed(false);
    syncFromGame();
  }, [syncFromGame]);

  const handleNewGame = useCallback(() => {
    gameRef.current.reset();
    setSelectedSquare(null);
    setDragSquare(null);
    setPendingPromotion(null);
    setGameOverDismissed(false);
    setConfirmBackOpen(false);
    syncFromGame(null);
  }, [syncFromGame]);

  const handleFlipBoard = useCallback(() => {
    setOrientation((prev) => (prev === 'white' ? 'black' : 'white'));
  }, []);

  const squareStyles = useMemo<Record<string, React.CSSProperties>>(() => {
    const styles: Record<string, React.CSSProperties> = {};

    if (lastMove) {
      styles[lastMove.from] = {
        backgroundColor: 'rgba(244, 196, 48, 0.42)',
      };
      styles[lastMove.to] = {
        backgroundColor: 'rgba(244, 196, 48, 0.42)',
      };
    }

    if (activeHighlightSquare) {
      styles[activeHighlightSquare] = {
        ...styles[activeHighlightSquare],
        backgroundColor: 'rgba(253, 224, 71, 0.58)',
      };
    }

    if (checkedKingSquare) {
      styles[checkedKingSquare] = {
        ...styles[checkedKingSquare],
        backgroundColor: 'rgba(220, 38, 38, 0.42)',
        backgroundImage:
          'radial-gradient(circle, rgba(239, 68, 68, 0.94) 0%, rgba(220, 38, 38, 0.72) 52%, rgba(185, 28, 28, 0.25) 100%)',
      };
    }

    for (const move of legalMovesForSelected) {
      const isCapture = move.isCapture();
      styles[move.to] = {
        ...styles[move.to],
        backgroundImage: isCapture
          ? 'radial-gradient(circle, transparent 60%, rgba(15, 23, 42, 0.4) 62%, rgba(15, 23, 42, 0.4) 76%, transparent 78%)'
          : 'radial-gradient(circle, rgba(15, 23, 42, 0.36) 22%, transparent 24%)',
      };
    }

    return styles;
  }, [activeHighlightSquare, checkedKingSquare, lastMove, legalMovesForSelected]);

  if (!matchConfig) {
    return (
      <ChessHub
        profile={profile}
        initialPlayerName={draftPlayerName}
        initialOpponentName={draftOpponentName}
        initialSideChoice={draftSideChoice}
        onStartGame={handleStartGame}
        onBackHome={onBackHome}
      />
    );
  }

  const activeName = activeTurn === 'w' ? whiteName : blackName;
  const turnBannerText = gameOver
    ? gameOver.winner
      ? `${gameOver.title} · ${gameOver.subtitle}`
      : `Draw · ${gameOver.subtitle}`
    : inCheck
      ? `${activeName}'s turn · Check`
      : `${activeName}'s turn`;

  const renderPlayerBar = (color: Color) => {
    const isWhite = color === 'w';
    const isLocalOwner = color === playerSide;
    const name = isWhite ? whiteName : blackName;
    const isActive = !gameOver && activeTurn === color;
    const isInCheck = isActive && inCheck;
    const isWinner = gameOver?.winner === color;
    const kingIcon = defaultPieces[isWhite ? 'wK' : 'bK'];

    return (
      <div
        data-testid={`chess-player-${isWhite ? 'white' : 'black'}`}
        className={`w-full player-card-frame rounded-2xl px-3 py-2 sm:px-3.5 sm:py-2.5 flex items-center justify-between gap-2.5 transition-shadow ${
          isActive ? 'player-card-active' : ''
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl overflow-hidden border-2 border-amber-300/75 bg-[#052654] shrink-0 flex items-center justify-center">
            {isLocalOwner ? (
              <PlayerAvatar
                avatarId={profile.avatarId}
                name={name}
                imageUrl={profile.avatarType === 'custom' ? profile.customImageDataUrl : undefined}
              />
            ) : (
              kingIcon?.({ svgStyle: { width: '82%', height: '82%' } })
            )}
          </div>

          <div className="min-w-0">
            <div className="font-display font-bold text-sm sm:text-base text-white leading-tight truncate">
              {name}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-blue-100/85">
              <span
                className={`inline-block w-2.5 h-2.5 rounded-full border shrink-0 ${
                  isWhite
                    ? 'bg-white border-slate-300'
                    : 'bg-slate-900 border-slate-400'
                }`}
                aria-hidden="true"
              />
              <span>{isWhite ? 'White' : 'Black'}</span>
            </div>
          </div>
        </div>

        <div className="shrink-0 text-right">
          {isWinner ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-display font-bold text-xs">
              <Crown className="w-3.5 h-3.5" />
              Winner
            </span>
          ) : isInCheck ? (
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-rose-500 text-white font-display font-bold text-xs">
              Check!
            </span>
          ) : isActive ? (
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-400 text-slate-950 font-display font-bold text-xs">
              Your turn
            </span>
          ) : null}
        </div>
      </div>
    );
  };

  const topColor: Color = orientation === 'white' ? 'b' : 'w';
  const bottomColor: Color = orientation === 'white' ? 'w' : 'b';

  return (
    <div className="min-h-screen w-full ludo-arena-bg flex flex-col items-center justify-center overflow-x-hidden px-3 lg:px-6 pt-2.5 pb-2.5 lg:py-4">
      <div className="w-full max-w-[min(100%,520px,62vh)] lg:max-w-[1260px] flex flex-col justify-center lg:grid lg:grid-cols-[auto_320px] xl:grid-cols-[auto_360px] lg:grid-rows-[1fr_repeat(5,auto)_1fr] lg:items-center lg:justify-center gap-2.5 sm:gap-3 lg:gap-x-8 lg:gap-y-3">
        {/* Header with visible back button + PlayPalLogo */}
        <header className="w-full flex flex-col items-center gap-2 pb-1 lg:pb-0 lg:col-start-2 lg:row-start-2">
          <div className="w-full flex items-center justify-start">
            <button
              type="button"
              data-testid="chess-back-to-setup"
              onClick={handleBackToSetupClick}
              className="h-9 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Setup</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleBackToSetupClick}
            aria-label="Back to Chess setup"
            className="cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 transition-opacity hover:opacity-90"
          >
            <PlayPalLogo size="md" />
          </button>

          <div
            data-testid="chess-turn-banner"
            aria-live="polite"
            className={`px-3.5 py-1 rounded-xl border text-xs sm:text-sm font-semibold flex items-center gap-2 max-w-full ${
              inCheck && !gameOver
                ? 'bg-rose-600/90 border-rose-200/80 text-white'
                : 'bg-[#062d61]/90 border-white/15 text-white'
            }`}
          >
            <span
              className={`inline-block w-2.5 h-2.5 rounded-full border shrink-0 ${
                activeTurn === 'w'
                  ? 'bg-white border-slate-300'
                  : 'bg-slate-900 border-slate-400'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">{turnBannerText}</span>
            <span className="text-blue-200/80 tabular-nums shrink-0">· #{moveNumber}</span>
          </div>
        </header>

        {/* Top Player Bar (follows Flip board) */}
        <div className="w-full lg:col-start-2 lg:row-start-3">
          {renderPlayerBar(topColor)}
        </div>

        {/* Chessboard */}
        <main className="w-full lg:col-start-1 lg:row-start-1 lg:row-end-8 flex items-center justify-center">
          <div
            data-testid="chess-board-container"
            className="w-full lg:w-[min(calc(100vh-64px),calc(100vw-440px),820px)] aspect-square rounded-xl overflow-hidden shadow-[0_12px_34px_rgba(4,22,54,0.65)] ring-[3px] ring-amber-400/85 bg-[#052654]"
          >
            <Chessboard
              options={{
                id: 'playpal-chess-board',
                position: fen,
                boardOrientation: orientation,
                allowDragging: !gameOver && !pendingPromotion && !confirmBackOpen,
                dragActivationDistance: 4,
                showNotation: true,
                animationDurationInMs: 180,
                lightSquareStyle: { backgroundColor: LIGHT_SQUARE_COLOR },
                darkSquareStyle: { backgroundColor: DARK_SQUARE_COLOR },
                lightSquareNotationStyle: {
                  color: DARK_SQUARE_COLOR,
                  fontWeight: 700,
                },
                darkSquareNotationStyle: {
                  color: LIGHT_SQUARE_COLOR,
                  fontWeight: 700,
                },
                dropSquareStyle: {
                  boxShadow: 'inset 0 0 0 3px rgba(253, 224, 71, 0.9)',
                },
                boardStyle: {
                  width: '100%',
                  height: '100%',
                },
                squareStyles,
                canDragPiece: handleCanDragPiece,
                onPieceDrag: handlePieceDrag,
                onPieceDragCancel: handlePieceDragCancel,
                onPieceDrop: handlePieceDrop,
                onSquareClick: handleSquareClick,
              }}
            />
          </div>
        </main>

        {/* Bottom Player Bar (follows Flip board) */}
        <div className="w-full lg:col-start-2 lg:row-start-4">
          {renderPlayerBar(bottomColor)}
        </div>

        {/* Controls */}
        <div className="grid grid-cols-3 gap-2 w-full lg:col-start-2 lg:row-start-5">
          <button
            type="button"
            data-testid="chess-undo-button"
            onClick={handleUndo}
            disabled={!canUndo}
            className="h-10 sm:h-11 rounded-xl bg-[#083875]/95 hover:bg-[#0b4ca0] disabled:opacity-45 disabled:cursor-not-allowed border border-white/25 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors cursor-pointer"
          >
            <Undo2 className="w-4 h-4 shrink-0" />
            <span>Undo</span>
          </button>

          <button
            type="button"
            data-testid="chess-flip-button"
            onClick={handleFlipBoard}
            className="h-10 sm:h-11 rounded-xl bg-[#083875]/95 hover:bg-[#0b4ca0] border border-white/25 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeftRight className="w-4 h-4 shrink-0" />
            <span>Flip board</span>
          </button>

          <button
            type="button"
            data-testid="chess-new-game-button"
            onClick={handleNewGame}
            className="h-10 sm:h-11 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>New game</span>
          </button>
        </div>

        <footer className="w-full pt-0.5 text-center text-[11px] text-blue-100/80 lg:col-start-2 lg:row-start-6">
          Pass &amp; Play · Tap or drag pieces to move
        </footer>
      </div>

      {/* Confirm Leave Game Modal */}
      {confirmBackOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chess-leave-title"
        >
          <div className="player-card-frame w-full max-w-[340px] rounded-2xl p-5 flex flex-col gap-4 text-center">
            <div>
              <h2
                id="chess-leave-title"
                className="font-display text-2xl font-bold text-white"
              >
                Leave this game?
              </h2>
              <p className="text-xs sm:text-sm text-blue-100/85 mt-1">
                Returning to setup will end the current match.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="chess-leave-cancel"
                onClick={() => setConfirmBackOpen(false)}
                className="h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                Keep playing
              </button>
              <button
                type="button"
                data-testid="chess-leave-confirm"
                onClick={returnToSetup}
                className="h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-sm transition-colors cursor-pointer"
              >
                Back to setup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pawn Promotion Picker */}
      {pendingPromotion && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chess-promotion-title"
        >
          <div className="player-card-frame w-full max-w-[340px] rounded-2xl p-5 flex flex-col gap-4 text-center">
            <div>
              <h2
                id="chess-promotion-title"
                className="font-display text-2xl font-bold text-white"
              >
                Promote Pawn
              </h2>
              <p className="text-xs sm:text-sm text-blue-100/85 mt-1">
                Choose a piece to replace your pawn.
              </p>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {PROMOTION_OPTIONS.map(({ symbol, label }) => {
                const pieceKey = `${pendingPromotion.color}${symbol.toUpperCase()}`;
                const renderPiece = defaultPieces[pieceKey];
                return (
                  <button
                    key={symbol}
                    type="button"
                    data-testid={`promote-${symbol}`}
                    aria-label={`Promote to ${label}`}
                    onClick={() => handlePromotionChoice(symbol)}
                    className="aspect-square rounded-xl bg-[#052654] hover:bg-[#0d468c] border-2 border-amber-300/60 hover:border-amber-300 p-1.5 flex flex-col items-center justify-center transition-colors cursor-pointer"
                  >
                    {renderPiece?.({ svgStyle: { width: '100%', height: '100%' } })}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleCancelPromotion}
              className="h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Game-Over Modal */}
      {gameOver && !gameOverDismissed && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/72"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chess-gameover-title"
        >
          <div className="player-card-frame w-full max-w-[380px] rounded-2xl p-6 text-center flex flex-col gap-5">
            <div>
              <div className="w-14 h-14 mx-auto mb-2 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg">
                <Crown className="w-8 h-8" />
              </div>
              <h2
                id="chess-gameover-title"
                className="font-display text-3xl font-bold text-white"
              >
                {gameOver.title}
              </h2>
              <p className="text-sm font-medium text-blue-100/90 mt-1">
                {gameOver.subtitle}
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                data-testid="chess-gameover-new-game"
                onClick={handleNewGame}
                className="h-11 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-display font-bold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>New game</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGameOverDismissed(true)}
                  className="h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm transition-colors cursor-pointer"
                >
                  View board
                </button>
                <button
                  type="button"
                  onClick={onBackHome}
                  className="h-10 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Home className="w-4 h-4" />
                  <span>Home</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
