import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Crown,
  Home,
  Loader2,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chessboard, defaultPieces, type PieceRenderObject } from 'react-chessboard';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { PlayerAvatar } from '../components/PlayerAvatar';
import type { UserProfile } from '../profile/profileStore';
import {
  ChessHub,
  type ChessMatchConfig,
  type ChessMode,
  type SideChoice,
} from './ChessHub';
import {
  getChessAiLevel,
  StockfishClient,
  type ChessAiLevelId,
} from './stockfishEngine';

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
const AI_MIN_DELAY_MS = 400;

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    if (window.matchMedia('(pointer: coarse)').matches) return true;
    if (window.matchMedia('(any-pointer: coarse)').matches) return true;
  }
  return false;
}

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

function parseUciMove(uci: string): {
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

export function ChessGame({ profile, onBackHome }: ChessGameProps) {
  const gameRef = useRef<Chess>(new Chess());
  const engineRef = useRef<StockfishClient | null>(null);
  const aiTokenRef = useRef<number>(0);
  const aiDelayTimerRef = useRef<number | null>(null);

  const [matchConfig, setMatchConfig] = useState<ChessMatchConfig | null>(null);
  const [draftMode, setDraftMode] = useState<ChessMode>('local');
  const [draftPlayerName, setDraftPlayerName] = useState<string>(() =>
    profile.name.trim().slice(0, 18),
  );
  const [draftOpponentName, setDraftOpponentName] = useState<string>('');
  const [draftSideChoice, setDraftSideChoice] = useState<SideChoice>('white');
  const [draftFaceToFace, setDraftFaceToFace] = useState<boolean>(() => detectTouchDevice());
  const [draftAiLevelId, setDraftAiLevelId] = useState<ChessAiLevelId>('club');

  const [fen, setFen] = useState<string>(() => gameRef.current.fen());
  const [version, setVersion] = useState<number>(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [dragSquare, setDragSquare] = useState<Square | null>(null);
  const [lastMove, setLastMove] = useState<LastMove | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const [gameOverDismissed, setGameOverDismissed] = useState<boolean>(false);
  const [confirmBackOpen, setConfirmBackOpen] = useState<boolean>(false);

  const [aiThinking, setAiThinking] = useState<boolean>(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [aiRetryTick, setAiRetryTick] = useState<number>(0);

  const clearAiDelayTimer = useCallback(() => {
    if (aiDelayTimerRef.current !== null) {
      window.clearTimeout(aiDelayTimerRef.current);
      aiDelayTimerRef.current = null;
    }
  }, []);

  const cancelPendingAi = useCallback(() => {
    aiTokenRef.current += 1;
    clearAiDelayTimer();
    engineRef.current?.cancelSearch();
    setAiThinking(false);
    setEngineError(null);
  }, [clearAiDelayTimer]);

  const disposeEngine = useCallback(() => {
    cancelPendingAi();
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }
  }, [cancelPendingAi]);

  useEffect(() => {
    return () => {
      disposeEngine();
    };
  }, [disposeEngine]);

  const isComputerGame = matchConfig?.mode === 'computer';
  const playerSide: Color = matchConfig?.playerSide ?? 'w';
  const playerName = matchConfig?.playerName ?? (profile.name.trim() || 'Player 1');
  const opponentName = matchConfig?.opponentName ?? 'Player 2';
  const whiteName = playerSide === 'w' ? playerName : opponentName;
  const blackName = playerSide === 'b' ? playerName : opponentName;
  const isFaceToFaceActive = Boolean(matchConfig && matchConfig.mode === 'local' && matchConfig.faceToFace);

  const topColor: Color = orientation === 'white' ? 'b' : 'w';
  const bottomColor: Color = orientation === 'white' ? 'w' : 'b';

  const syncFromGame = useCallback((nextLastMove?: LastMove | null) => {
    const game = gameRef.current;
    setFen(game.fen());
    setLastMove(nextLastMove !== undefined ? nextLastMove : getLastMoveFromHistory(game));
    setVersion((v) => v + 1);
  }, []);

  const handleStartGame = useCallback(
    (config: ChessMatchConfig) => {
      cancelPendingAi();
      if (config.mode !== 'computer') {
        disposeEngine();
      }
      setDraftMode(config.mode);
      setDraftPlayerName(config.playerName);
      if (config.mode === 'local') {
        setDraftOpponentName(config.opponentName === 'Player 2' ? '' : config.opponentName);
        setDraftFaceToFace(config.faceToFace);
      }
      setDraftSideChoice(config.sideChoice);
      setDraftAiLevelId(config.aiLevelId);
      setMatchConfig(config);

      gameRef.current.reset();
      setOrientation(config.playerSide === 'w' ? 'white' : 'black');
      setSelectedSquare(null);
      setDragSquare(null);
      setPendingPromotion(null);
      setGameOverDismissed(false);
      setConfirmBackOpen(false);
      setEngineError(null);
      syncFromGame(null);
    },
    [cancelPendingAi, disposeEngine, syncFromGame],
  );

  const returnToSetup = useCallback(() => {
    disposeEngine();
    setConfirmBackOpen(false);
    setPendingPromotion(null);
    setSelectedSquare(null);
    setDragSquare(null);
    setGameOverDismissed(false);
    setMatchConfig(null);
  }, [disposeEngine]);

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
  const historyLength = useMemo(() => {
    void version;
    return gameRef.current.history().length;
  }, [version]);

  const isPlayerTurn = !isComputerGame || activeTurn === playerSide;

  const gameOver = useMemo(() => {
    void version;
    return getGameOverInfo(gameRef.current, whiteName, blackName);
  }, [blackName, version, whiteName]);

  const canUndo = isComputerGame
    ? activeTurn === playerSide
      ? historyLength >= 2
      : historyLength >= 1
    : historyLength > 0;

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

  // Computer move orchestration (only loads Stockfish when a computer game starts)
  useEffect(() => {
    if (!matchConfig || matchConfig.mode !== 'computer') return;
    const current = gameRef.current;
    if (current.isGameOver()) {
      setAiThinking(false);
      return;
    }
    if (current.turn() === matchConfig.playerSide) {
      setAiThinking(false);
      return;
    }

    const myToken = ++aiTokenRef.current;
    const requestedFen = current.fen();
    const level = getChessAiLevel(matchConfig.aiLevelId);
    const startedAt = Date.now();

    setEngineError(null);
    setAiThinking(true);

    if (!engineRef.current) {
      engineRef.current = new StockfishClient();
    }
    const engine = engineRef.current;

    const applyChosenMove = (moveObj: {
      from: Square;
      to: Square;
      promotion?: PromotionPiece;
    }) => {
      if (myToken !== aiTokenRef.current) return;
      if (gameRef.current.fen() !== requestedFen || gameRef.current.isGameOver()) {
        setAiThinking(false);
        return;
      }
      try {
        const moved = gameRef.current.move(moveObj);
        setSelectedSquare(null);
        setDragSquare(null);
        setPendingPromotion(null);
        setGameOverDismissed(false);
        setAiThinking(false);
        syncFromGame({ from: moved.from, to: moved.to });
      } catch {
        setAiThinking(false);
        setEngineError('The computer returned an invalid move.');
      }
    };

    void (async () => {
      try {
        await engine.init();
        if (myToken !== aiTokenRef.current || gameRef.current.fen() !== requestedFen) {
          return;
        }

        let chosen: { from: Square; to: Square; promotion?: PromotionPiece } | null = null;
        if (level.randomChance > 0 && Math.random() < level.randomChance) {
          const legal = gameRef.current.moves({ verbose: true });
          if (legal.length > 0) {
            const pick = legal[Math.floor(Math.random() * legal.length)];
            chosen = {
              from: pick.from,
              to: pick.to,
              promotion: pick.promotion as PromotionPiece | undefined,
            };
          }
        } else {
          const bestUci = await engine.findBestMove(requestedFen, level);
          if (myToken !== aiTokenRef.current || gameRef.current.fen() !== requestedFen) {
            return;
          }
          if (bestUci) {
            chosen = parseUciMove(bestUci);
          }
        }

        if (myToken !== aiTokenRef.current || gameRef.current.fen() !== requestedFen) {
          return;
        }

        if (!chosen) {
          setAiThinking(false);
          setEngineError('Could not compute a move.');
          return;
        }

        const elapsed = Date.now() - startedAt;
        const waitMs = Math.max(0, AI_MIN_DELAY_MS - elapsed);
        if (waitMs > 0) {
          aiDelayTimerRef.current = window.setTimeout(() => {
            aiDelayTimerRef.current = null;
            applyChosenMove(chosen!);
          }, waitMs);
        } else {
          applyChosenMove(chosen);
        }
      } catch (err) {
        if (myToken !== aiTokenRef.current) return;
        setAiThinking(false);
        const msg = err instanceof Error ? err.message : 'Failed to load Stockfish engine.';
        setEngineError(msg);
      }
    })();

    return () => {
      if (aiTokenRef.current === myToken) {
        aiTokenRef.current += 1;
        clearAiDelayTimer();
        engine.cancelSearch();
      }
    };
  }, [aiRetryTick, clearAiDelayTimer, matchConfig, syncFromGame, version]);

  const handleRetryEngine = useCallback(() => {
    disposeEngine();
    setEngineError(null);
    setAiRetryTick((t) => t + 1);
  }, [disposeEngine]);

  const activeHighlightSquare = dragSquare ?? selectedSquare;

  const legalMovesForSelected = useMemo<Move[]>(() => {
    void version;
    if (!activeHighlightSquare || !isPlayerTurn) return [];
    return gameRef.current.moves({ square: activeHighlightSquare, verbose: true });
  }, [activeHighlightSquare, isPlayerTurn, version]);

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
      if (isComputerGame && current.turn() !== playerSide) return false;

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
    [isComputerGame, playerSide, tryCommitMove],
  );

  const handleSquareClick = useCallback(
    ({ square }: { square: string }) => {
      const sq = square as Square;
      const current = gameRef.current;
      if (current.isGameOver() || pendingPromotion || confirmBackOpen) return;
      if (isComputerGame && current.turn() !== playerSide) return;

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
    [attemptMoveOrPromptPromotion, confirmBackOpen, isComputerGame, pendingPromotion, playerSide, selectedSquare],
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
      if (isComputerGame && gameRef.current.turn() !== playerSide) return false;
      const from = sourceSquare as Square;
      const to = targetSquare as Square;
      if (from === to) return false;
      return attemptMoveOrPromptPromotion(from, to);
    },
    [attemptMoveOrPromptPromotion, confirmBackOpen, isComputerGame, pendingPromotion, playerSide],
  );

  const handleCanDragPiece = useCallback(
    ({ piece }: { piece: { pieceType: string } }): boolean => {
      if (pendingPromotion || confirmBackOpen || gameRef.current.isGameOver()) return false;
      if (isComputerGame && gameRef.current.turn() !== playerSide) return false;
      const pieceColor = piece.pieceType[0];
      return pieceColor === gameRef.current.turn();
    },
    [confirmBackOpen, isComputerGame, pendingPromotion, playerSide],
  );

  const handlePieceDrag = useCallback(
    ({ square }: { square: string | null }) => {
      if (!square || pendingPromotion || confirmBackOpen || gameRef.current.isGameOver()) return;
      if (isComputerGame && gameRef.current.turn() !== playerSide) return;
      const sq = square as Square;
      const pieceOnSquare = gameRef.current.get(sq);
      if (pieceOnSquare && pieceOnSquare.color === gameRef.current.turn()) {
        setDragSquare(sq);
      }
    },
    [confirmBackOpen, isComputerGame, pendingPromotion, playerSide],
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
    cancelPendingAi();
    const current = gameRef.current;

    if (isComputerGame) {
      const len = current.history().length;
      if (current.turn() === playerSide) {
        if (len < 2) return;
        current.undo();
        current.undo();
      } else {
        if (len < 1) return;
        current.undo();
      }
    } else {
      const undone = current.undo();
      if (!undone) return;
    }

    setSelectedSquare(null);
    setDragSquare(null);
    setPendingPromotion(null);
    setGameOverDismissed(false);
    syncFromGame();
  }, [cancelPendingAi, isComputerGame, playerSide, syncFromGame]);

  const handleNewGame = useCallback(() => {
    cancelPendingAi();
    gameRef.current.reset();
    setSelectedSquare(null);
    setDragSquare(null);
    setPendingPromotion(null);
    setGameOverDismissed(false);
    setConfirmBackOpen(false);
    syncFromGame(null);
  }, [cancelPendingAi, syncFromGame]);

  const handleFlipBoard = useCallback(() => {
    setOrientation((prev) => (prev === 'white' ? 'black' : 'white'));
  }, []);

  const boardPieces = useMemo<PieceRenderObject | undefined>(() => {
    if (!isFaceToFaceActive) return undefined;
    const rotated: PieceRenderObject = {};
    for (const [key, renderFn] of Object.entries(defaultPieces)) {
      const isTopPiece = key[0] === topColor;
      rotated[key] = isTopPiece
        ? (props) =>
            renderFn({
              ...props,
              svgStyle: {
                ...props?.svgStyle,
                transform: 'rotate(180deg)',
              },
            })
        : renderFn;
    }
    return rotated;
  }, [isFaceToFaceActive, topColor]);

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

    if (activeHighlightSquare && isPlayerTurn) {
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
  }, [activeHighlightSquare, checkedKingSquare, isPlayerTurn, lastMove, legalMovesForSelected]);

  if (!matchConfig) {
    return (
      <ChessHub
        profile={profile}
        initialMode={draftMode}
        initialPlayerName={draftPlayerName}
        initialOpponentName={draftOpponentName}
        initialSideChoice={draftSideChoice}
        initialFaceToFace={draftFaceToFace}
        initialAiLevelId={draftAiLevelId}
        onStartGame={handleStartGame}
        onBackHome={onBackHome}
      />
    );
  }

  const activeName = activeTurn === 'w' ? whiteName : blackName;
  const isComputerThinkingNow = isComputerGame && !isPlayerTurn && !gameOver && aiThinking;
  const turnBannerText = gameOver
    ? gameOver.winner
      ? `${gameOver.title} · ${gameOver.subtitle}`
      : `Draw · ${gameOver.subtitle}`
    : isComputerThinkingNow
      ? `${activeName} · Thinking...`
      : inCheck
        ? `${activeName}'s turn · Check`
        : `${activeName}'s turn`;

  const renderPlayerBar = (color: Color) => {
    const isWhite = color === 'w';
    const isLocalOwner = color === playerSide;
    const isComputerSeat = isComputerGame && !isLocalOwner;
    const name = isWhite ? whiteName : blackName;
    const isActive = !gameOver && activeTurn === color;
    const isInCheck = isActive && inCheck;
    const isWinner = gameOver?.winner === color;
    const isThinking = isActive && isComputerSeat && aiThinking;
    const rotateCard = isFaceToFaceActive && color === topColor;
    const kingIcon = defaultPieces[isWhite ? 'wK' : 'bK'];

    return (
      <div
        data-testid={`chess-player-${isWhite ? 'white' : 'black'}`}
        data-rotated={rotateCard ? 'true' : 'false'}
        className={`w-full player-card-frame rounded-2xl px-3 py-2 sm:px-3.5 sm:py-2.5 flex items-center justify-between gap-2.5 transition-shadow ${
          isActive ? 'player-card-active' : ''
        } ${rotateCard ? 'rotate-180' : ''}`}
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
          ) : isThinking ? (
            <span
              data-testid="chess-ai-thinking"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-400 text-slate-950 font-display font-bold text-xs"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              Thinking...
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

  const rotatePromotion = Boolean(
    isFaceToFaceActive && pendingPromotion && pendingPromotion.color === topColor,
  );

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center justify-center overflow-x-hidden px-3 lg:pl-24 lg:pr-6 xl:px-6 pt-14 pb-2.5 lg:py-4">
      {/* Top-left corner back button */}
      <button
        type="button"
        data-testid="chess-back-to-setup"
        onClick={handleBackToSetupClick}
        className="absolute top-3 left-3 sm:top-5 sm:left-5 z-20 h-9 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
      >
        <ArrowLeft className="w-4 h-4 shrink-0" />
        <span>Setup</span>
      </button>

      <div className="w-full max-w-[min(100%,520px,62vh)] lg:max-w-[1260px] flex flex-col justify-center lg:grid lg:grid-cols-[auto_320px] xl:grid-cols-[auto_360px] lg:grid-rows-[1fr_repeat(4,auto)_1fr] lg:items-center lg:justify-center gap-2.5 sm:gap-3 lg:gap-x-8 lg:gap-y-3">
        {/* Header with PlayPalLogo + turn banner */}
        <header className="w-full flex flex-col items-center gap-2 pb-1 lg:pb-0 lg:col-start-2 lg:row-start-2">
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

          {engineError && isComputerGame && (
            <div
              data-testid="chess-engine-error"
              role="alert"
              className="w-full rounded-xl bg-rose-950/90 border border-rose-300/70 px-3 py-2 flex items-center justify-between gap-2 text-xs text-rose-100"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
                <span className="truncate">Engine failed to load.</span>
              </span>
              <button
                type="button"
                data-testid="chess-engine-retry"
                onClick={handleRetryEngine}
                className="h-7 px-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-xs shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
        </header>

        {/* Top Player Bar (follows Flip board) */}
        <div className="w-full lg:col-start-2 lg:row-start-3">
          {renderPlayerBar(topColor)}
        </div>

        {/* Chessboard */}
        <main className="w-full lg:col-start-1 lg:row-start-1 lg:row-end-7 flex items-center justify-center">
          <div
            data-testid="chess-board-container"
            className="w-full lg:w-[min(calc(100vh-64px),calc(100vw-460px),820px)] aspect-square rounded-xl overflow-hidden shadow-[0_12px_34px_rgba(4,22,54,0.65)] ring-[3px] ring-amber-400/85 bg-[#052654]"
          >
            <Chessboard
              options={{
                id: 'playpal-chess-board',
                position: fen,
                boardOrientation: orientation,
                pieces: boardPieces,
                allowDragging:
                  isPlayerTurn && !gameOver && !pendingPromotion && !confirmBackOpen,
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
          <div
            data-testid="chess-promotion-dialog"
            data-rotated={rotatePromotion ? 'true' : 'false'}
            className={`player-card-frame w-full max-w-[340px] rounded-2xl p-5 flex flex-col gap-4 text-center ${
              rotatePromotion ? 'rotate-180' : ''
            }`}
          >
            <h2
              id="chess-promotion-title"
              className="font-display text-2xl font-bold text-white"
            >
              Promote Pawn
            </h2>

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
