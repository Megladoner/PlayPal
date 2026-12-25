import { Chess, type Color, type Move, type Square } from 'chess.js';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Eye,
  Flag,
  Handshake,
  RotateCcw,
  Trophy,
  Undo2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Chessboard,
  defaultPieces,
  type PieceRenderObject,
  type SquareRenderer,
} from 'react-chessboard';
import { soundEngine } from '../audio/soundEngine';
import { useSuppressThemeMusic } from '../audio/themeMusic';
import { PlayPalLogo } from '../components/PlayPalLogo';
import type { UserProfile } from '../profile/profileStore';
import {
  ConfirmLeaveModal,
  ConfirmResignModal,
  DrawOfferModal,
  PromotionModal,
} from './ChessDialogs';
import {
  ChessHub,
  type ChessMatchConfig,
  type ChessMode,
  type SideChoice,
} from './ChessHub';
import { ChessPlayerCard } from './ChessPlayerCard';
import { ChessResultModal, type ResultVariant } from './ChessResultModal';
import {
  ChessJumpOverlay,
  computeJumpTiming,
  type ChessPieceAnimation,
} from './ChessJumpOverlay';
import {
  buildHistorySnapshot,
  computeCapturedAndMaterial,
  getGameOverInfo,
  getLastMoveFromHistory,
  hasOnlyKing,
  parseUciMove,
  type GameOverInfo,
  type LastMove,
  type PromotionPiece,
} from './chessUtils';
import { MoveList } from './MoveList';
import { EvalBar } from './EvalBar';
import {
  analyzeGamePositions,
  LABEL_META,
  REVIEW_DEPTH,
  type GameReviewResult,
} from './reviewAnalysis';
import { BoardThemeMenuButton } from './BoardThemePicker';
import {
  getBoardTheme,
  getSquareStyleForTheme,
  isLightChessSquare,
  loadSavedBoardTheme,
  saveBoardTheme,
  type BoardThemeId,
} from './boardThemes';
import { ChessChatPanel, ChessChatToggleButton } from './ChessChat';
import { ChessRoomClient } from './chessRoomClient';
import {
  clearLastOnlineRoom,
  generateChessRoomCode,
  getGameCodeFromUrl,
  getOrCreateSeatToken,
  ONLINE_CHAT_MAX_HISTORY,
  ONLINE_DISCONNECT_GRACE_MS,
  sanitizeChessRoomCode,
  saveLastOnlineRoom,
  type OnlineChatMessage,
  type OnlineGameOver,
  type OnlineRoomNotice,
  type OnlineRoomSnapshot,
} from './onlineProtocol';
import { OnlineRoomLobby } from './OnlineRoomLobby';
import { ReviewMoveBadgeOverlay } from './ReviewMoveBadge';
import { ReviewPanel } from './ReviewPanel';
import {
  getChessAiLevel,
  StockfishClient,
  type ChessAiLevelId,
} from './stockfishEngine';
import {
  mapChessEndReason,
  recordChessGame,
  type SavedChessGame,
} from './chessStats';
import {
  computeAiMovetimeCapMs,
  getTimeControl,
  type TimeControlId,
} from './timeControl';

interface ChessGameProps {
  profile: UserProfile;
  onBackHome: () => void;
  onRoomUnavailable?: (message: string) => void;
  savedGame?: SavedChessGame | null;
  onExitSavedReview?: () => void;
  onOpenSavedChessGame?: (game: SavedChessGame) => void;
  onOpenProfile?: () => void;
}

interface PendingPromotion {
  from: Square;
  to: Square;
  color: Color;
}

type EndingPhase = 'none' | 'pulse' | 'tip' | 'done';

const AI_MIN_DELAY_MS = 400;
const ENDING_TIP_DELAY_MS = 640;
const ENDING_MODAL_DELAY_MS = 1600;

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    if (window.matchMedia('(pointer: coarse)').matches) return true;
    if (window.matchMedia('(any-pointer: coarse)').matches) return true;
  }
  return false;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function mapOnlineGameOver(
  over: OnlineGameOver,
  whiteName: string,
  blackName: string,
): GameOverInfo {
  const winnerName = over.winner === 'w' ? whiteName : over.winner === 'b' ? blackName : null;
  if (!over.winner) {
    return {
      reason: over.reason === 'timeout' ? 'timeout-draw' : over.reason === 'insufficient' ? 'insufficient' : over.reason === 'repetition' ? 'threefold' : over.reason === 'fifty_move' ? 'fifty-move' : over.reason === 'agreement' ? 'agreement' : 'stalemate',
      title: 'Draw',
      subtitle: over.subtitle,
      winner: null,
    };
  }
  return {
    reason: over.reason === 'checkmate' ? 'checkmate' : over.reason === 'timeout' ? 'timeout' : 'resign',
    title: `${winnerName} Wins!`,
    subtitle: over.subtitle,
    winner: over.winner,
    ...(over.reason === 'checkmate' ? { checkmatedColor: over.winner === 'w' ? 'b' : 'w' } : {}),
  };
}

export function ChessGame({
  profile,
  onBackHome,
  onRoomUnavailable,
  savedGame = null,
  onExitSavedReview,
  onOpenSavedChessGame,
  onOpenProfile,
}: ChessGameProps) {
  const gameRef = useRef<Chess>(new Chess());
  const engineRef = useRef<StockfishClient | null>(null);
  const aiTokenRef = useRef<number>(0);
  const aiDelayTimerRef = useRef<number | null>(null);
  const endingTimersRef = useRef<number[]>([]);
  const animIdRef = useRef<number>(0);
  const animTimersRef = useRef<number[]>([]);
  const soundTimersRef = useRef<number[]>([]);
  const gameStartMsRef = useRef<number | null>(null);

  // Clock timing refs (timestamp-based so tab backgrounding stays exact)
  const clockBaseRef = useRef<{ w: number; b: number }>({ w: 0, b: 0 });
  const clockTurnStartRef = useRef<{ color: Color; atMs: number } | null>(null);
  const clockFinishedRef = useRef<boolean>(false);
  const gameRecordIdRef = useRef<string | null>(null);
  const matchConfigRef = useRef<ChessMatchConfig | null>(null);
  const savedGameRef = useRef<SavedChessGame | null>(savedGame);
  const loadedSavedGameIdRef = useRef<string | null>(null);
  savedGameRef.current = savedGame;

  const [matchConfig, setMatchConfig] = useState<ChessMatchConfig | null>(null);
  matchConfigRef.current = matchConfig;
  const [draftMode, setDraftMode] = useState<ChessMode>('local');
  const [draftPlayerName, setDraftPlayerName] = useState<string>(() =>
    profile.name.trim().slice(0, 18),
  );
  const [draftOpponentName, setDraftOpponentName] = useState<string>('');
  const [draftSideChoice, setDraftSideChoice] = useState<SideChoice>('white');
  const [draftFaceToFace, setDraftFaceToFace] = useState<boolean>(() => detectTouchDevice());
  const [draftAiLevelId, setDraftAiLevelId] = useState<ChessAiLevelId>('club');
  const [draftTimeControlId, setDraftTimeControlId] = useState<TimeControlId>('none');
  const [boardThemeId, setBoardThemeId] = useState<BoardThemeId>(() => loadSavedBoardTheme());

  const [fen, setFen] = useState<string>(() => gameRef.current.fen());
  const [version, setVersion] = useState<number>(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [dragSquare, setDragSquare] = useState<Square | null>(null);
  const [lastMove, setLastMove] = useState<LastMove | null>(null);
  const [viewPly, setViewPly] = useState<number | null>(null);

  const [clockDisplay, setClockDisplay] = useState<{ w: number; b: number }>({ w: 0, b: 0 });
  const [manualGameOver, setManualGameOver] = useState<GameOverInfo | null>(null);
  const [gameDurationMs, setGameDurationMs] = useState<number>(0);
  const [endingPhase, setEndingPhase] = useState<EndingPhase>('none');
  const [resultDismissed, setResultDismissed] = useState<boolean>(false);

  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const [confirmBackOpen, setConfirmBackOpen] = useState<boolean>(false);
  const [confirmResignOpen, setConfirmResignOpen] = useState<boolean>(false);
  const [drawOfferFrom, setDrawOfferFrom] = useState<Color | null>(null);

  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [aiThinking, setAiThinking] = useState<boolean>(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [aiRetryTick, setAiRetryTick] = useState<number>(0);
  const [activeAnimations, setActiveAnimations] = useState<ChessPieceAnimation[]>([]);

  const reviewTokenRef = useRef<number>(0);
  const [reviewMode, setReviewMode] = useState<boolean>(false);
  const [reviewRunning, setReviewRunning] = useState<boolean>(false);
  const [reviewProgress, setReviewProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewResult, setReviewResult] = useState<GameReviewResult | null>(null);

  // Online multiplayer refs & state
  const onlineClientRef = useRef<ChessRoomClient | null>(null);
  const onlineClockOffsetMsRef = useRef<number>(0);
  const onlineGameNumberRef = useRef<number>(0);
  const onlineLastMoveCountRef = useRef<number>(0);
  const onlineEndingTriggeredGameRef = useRef<number | null>(null);
  const onlineLastDropKeyRef = useRef<string | null>(null);
  const onlineAutoJoinedRef = useRef<boolean>(false);
  const chatOpenRef = useRef<boolean>(false);
  const onlineNoticeTimerRef = useRef<number | null>(null);
  const onlineSpectatorRef = useRef<boolean>(false);

  const [initialOnlineJoinCode, setInitialOnlineJoinCode] = useState<string>(() =>
    getGameCodeFromUrl(),
  );
  const [onlineConnStatus, setOnlineConnStatus] = useState<
    'connecting' | 'connected' | 'reconnecting' | 'closed'
  >('closed');
  const [onlineSnapshot, setOnlineSnapshot] = useState<OnlineRoomSnapshot | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineNotice, setOnlineNotice] = useState<OnlineRoomNotice | null>(null);
  const [spectatorsOpen, setSpectatorsOpen] = useState<boolean>(false);
  const [onlinePendingRoom, setOnlinePendingRoom] = useState<{
    roomCode: string;
    timeControlId: TimeControlId;
  } | null>(null);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [chatMessages, setChatMessages] = useState<OnlineChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState<number>(0);
  const [disconnectCountdownSec, setDisconnectCountdownSec] = useState<number | null>(null);
  chatOpenRef.current = chatOpen;

  const handleBoardThemeChange = useCallback((nextThemeId: BoardThemeId) => {
    setBoardThemeId(nextThemeId);
    saveBoardTheme(nextThemeId);
  }, []);

  const closeOnlineSession = useCallback((clearUrlAndStorage = false) => {
    if (onlineClientRef.current) {
      onlineClientRef.current.close();
      onlineClientRef.current = null;
    }
    if (onlineNoticeTimerRef.current !== null) {
      window.clearTimeout(onlineNoticeTimerRef.current);
      onlineNoticeTimerRef.current = null;
    }
    setOnlineConnStatus('closed');
    setOnlineSnapshot(null);
    setOnlinePendingRoom(null);
    setOnlineNotice(null);
    setSpectatorsOpen(false);
    setDisconnectCountdownSec(null);
    setChatOpen(false);
    setChatMessages([]);
    setUnreadChat(0);
    onlineSpectatorRef.current = false;
    onlineGameNumberRef.current = 0;
    onlineLastMoveCountRef.current = 0;
    onlineEndingTriggeredGameRef.current = null;
    onlineLastDropKeyRef.current = null;
    if (clearUrlAndStorage) {
      clearLastOnlineRoom();
      if (typeof window !== 'undefined' && window.location.search.includes('game=')) {
        window.history.replaceState(null, '', '/chess');
      }
    }
  }, []);

  const clearMoveTimersAndAnimations = useCallback(() => {
    for (const id of animTimersRef.current) {
      window.clearTimeout(id);
    }
    animTimersRef.current = [];
    for (const id of soundTimersRef.current) {
      window.clearTimeout(id);
    }
    soundTimersRef.current = [];
    setActiveAnimations([]);
  }, []);

  const clearEndingTimers = useCallback(() => {
    for (const id of endingTimersRef.current) {
      window.clearTimeout(id);
    }
    endingTimersRef.current = [];
  }, []);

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

  const cancelReviewAnalysis = useCallback(() => {
    reviewTokenRef.current += 1;
    engineRef.current?.cancelSearch();
    setReviewRunning(false);
  }, []);

  const stopAndResetReview = useCallback(() => {
    reviewTokenRef.current += 1;
    engineRef.current?.cancelSearch();
    setReviewMode(false);
    setReviewRunning(false);
    setReviewProgress({ done: 0, total: 0 });
    setReviewError(null);
    setReviewResult(null);
  }, []);

  useEffect(() => {
    return () => {
      reviewTokenRef.current += 1;
      clearMoveTimersAndAnimations();
      clearEndingTimers();
      disposeEngine();
      if (onlineClientRef.current) {
        onlineClientRef.current.close();
        onlineClientRef.current = null;
      }
    };
  }, [clearEndingTimers, clearMoveTimersAndAnimations, disposeEngine]);

  const isComputerGame = matchConfig?.mode === 'computer';
  const isOnlineGame = matchConfig?.mode === 'online';
  const isOnlineSpectator = Boolean(
    isOnlineGame &&
      onlineSnapshot &&
      (onlineSnapshot.yourRole === 'spectator' || onlineSnapshot.yourColor === null),
  );
  const timeControl = getTimeControl(matchConfig?.timeControlId ?? 'none');
  const isTimedGame = Boolean(matchConfig && timeControl.initialMs > 0);
  const playerSide: Color = matchConfig?.playerSide ?? 'w';
  const playerName = matchConfig?.playerName ?? (profile.name.trim() || 'Player 1');
  const opponentName = matchConfig?.opponentName ?? 'Player 2';
  const whiteName =
    isOnlineGame && onlineSnapshot?.seats.w?.name
      ? onlineSnapshot.seats.w.name
      : playerSide === 'w'
        ? playerName
        : opponentName;
  const blackName =
    isOnlineGame && onlineSnapshot?.seats.b?.name
      ? onlineSnapshot.seats.b.name
      : playerSide === 'b'
        ? playerName
        : opponentName;
  const isFaceToFaceActive = Boolean(
    matchConfig && matchConfig.mode === 'local' && matchConfig.faceToFace,
  );

  const topColor: Color = orientation === 'white' ? 'b' : 'w';
  const bottomColor: Color = orientation === 'white' ? 'w' : 'b';

  const commitActiveClockElapsed = useCallback((nowMs: number): { w: number; b: number } => {
    const running = clockTurnStartRef.current;
    if (running) {
      const elapsed = Math.max(0, nowMs - running.atMs);
      clockBaseRef.current = {
        ...clockBaseRef.current,
        [running.color]: Math.max(0, clockBaseRef.current[running.color] - elapsed),
      };
      clockTurnStartRef.current = null;
    }
    return clockBaseRef.current;
  }, []);

  const getLiveClocks = useCallback((nowMs = Date.now()): { w: number; b: number } => {
    const running = clockTurnStartRef.current;
    if (!running) return clockBaseRef.current;
    const elapsed = Math.max(0, nowMs - running.atMs);
    return {
      ...clockBaseRef.current,
      [running.color]: Math.max(0, clockBaseRef.current[running.color] - elapsed),
    };
  }, []);

  const boardGameOver = useMemo(() => {
    void version;
    return getGameOverInfo(gameRef.current, whiteName, blackName);
  }, [blackName, version, whiteName]);

  const gameOver = manualGameOver ?? boardGameOver;
  const isGameEnded = Boolean(gameOver);
  const isPausedByDialog =
    !isOnlineGame && (confirmBackOpen || confirmResignOpen || drawOfferFrom !== null);

  const getResultVariant = useCallback(
    (info: GameOverInfo): ResultVariant => {
      if (!info.winner) return 'draw';
      if (isOnlineSpectator) return 'draw';
      if (isComputerGame || isOnlineGame) {
        return info.winner === playerSide ? 'win' : 'loss';
      }
      return 'win';
    },
    [isComputerGame, isOnlineGame, isOnlineSpectator, playerSide],
  );

  const getResultHeadline = useCallback(
    (info: GameOverInfo): string => {
      if (!info.winner) return 'Draw';
      if (isOnlineSpectator) return info.title;
      if (isComputerGame || isOnlineGame) {
        return info.winner === playerSide ? 'You Won!' : 'You Lost';
      }
      return info.title;
    },
    [isComputerGame, isOnlineGame, isOnlineSpectator, playerSide],
  );

  const recordFinishedGame = useCallback(
    (
      info: GameOverInfo,
      nowMs: number,
      meta?: {
        config?: ChessMatchConfig;
        recordId?: string;
        onlineReason?: string | null;
        durationMs?: number;
        playedAt?: number;
        isSpectator?: boolean;
      },
    ) => {
      if (savedGameRef.current) return;
      if (meta?.isSpectator || onlineSpectatorRef.current) return;
      const cfg = meta?.config ?? matchConfigRef.current;
      if (!cfg) return;
      const id =
        meta?.recordId ??
        gameRecordIdRef.current ??
        `${cfg.mode}:${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      gameRecordIdRef.current = id;

      const outcome =
        info.winner === null
          ? 'draw'
          : info.winner === cfg.playerSide
            ? 'win'
            : 'loss';
      const endReason = mapChessEndReason(info.reason, meta?.onlineReason, info.subtitle);
      const tc = getTimeControl(cfg.timeControlId);
      const durationMs =
        meta?.durationMs !== undefined
          ? Math.max(0, Math.round(meta.durationMs))
          : gameStartMsRef.current
            ? Math.max(0, nowMs - gameStartMsRef.current)
            : 0;

      const saved: SavedChessGame = {
        id,
        mode: cfg.mode,
        outcome,
        endReason,
        endDetail: info.subtitle,
        playerSide: cfg.playerSide,
        playerName: cfg.playerName,
        opponentName: cfg.opponentName,
        ...(tc.initialMs > 0 ? { timeControlLabel: tc.label } : {}),
        movesSan: gameRef.current.history(),
        durationMs,
        playedAt: meta?.playedAt ?? nowMs,
      };
      recordChessGame(saved);
    },
    [],
  );

  const triggerEndingSequence = useCallback(
    (
      info: GameOverInfo,
      delayResultAudioMs = 0,
      meta?: {
        config?: ChessMatchConfig;
        recordId?: string;
        onlineReason?: string | null;
        durationMs?: number;
        playedAt?: number;
        isSpectator?: boolean;
      },
    ) => {
      clearEndingTimers();
      cancelPendingAi();
      clockFinishedRef.current = true;
      const nowMs = Date.now();
      const settled = commitActiveClockElapsed(nowMs);
      setClockDisplay(settled);
      setGameDurationMs(
        meta?.durationMs !== undefined
          ? Math.max(0, Math.round(meta.durationMs))
          : gameStartMsRef.current
            ? Math.max(0, nowMs - gameStartMsRef.current)
            : 0,
      );
      setSelectedSquare(null);
      setDragSquare(null);
      setPendingPromotion(null);
      setViewPly(null);
      setResultDismissed(false);

      recordFinishedGame(info, nowMs, meta);

      const variant = meta?.config
        ? !info.winner
          ? 'draw'
          : meta.isSpectator
            ? 'draw'
            : meta.config.mode === 'computer' || meta.config.mode === 'online'
              ? info.winner === meta.config.playerSide
                ? 'win'
                : 'loss'
              : 'win'
        : getResultVariant(info);
      const playEndSound = () => {
        if (variant === 'win') {
          soundEngine.playVictory();
        } else if (variant === 'loss') {
          soundEngine.playChessLoss();
        }
      };
      if (delayResultAudioMs > 0) {
        const audioTimer = window.setTimeout(playEndSound, delayResultAudioMs);
        soundTimersRef.current.push(audioTimer);
      } else {
        playEndSound();
      }

      if (info.reason === 'checkmate') {
        if (prefersReducedMotion()) {
          setEndingPhase('done');
          return;
        }
        setEndingPhase('pulse');
        const tipTimer = window.setTimeout(() => {
          setEndingPhase('tip');
        }, ENDING_TIP_DELAY_MS);
        const doneTimer = window.setTimeout(() => {
          setEndingPhase('done');
        }, ENDING_MODAL_DELAY_MS);
        endingTimersRef.current = [tipTimer, doneTimer];
      } else {
        setEndingPhase('done');
      }
    },
    [
      cancelPendingAi,
      clearEndingTimers,
      commitActiveClockElapsed,
      getResultVariant,
      recordFinishedGame,
    ],
  );

  const resetClockState = useCallback((tcId: TimeControlId) => {
    const tc = getTimeControl(tcId);
    clockBaseRef.current = { w: tc.initialMs, b: tc.initialMs };
    clockTurnStartRef.current = null;
    clockFinishedRef.current = false;
    gameStartMsRef.current = null;
    setClockDisplay({ w: tc.initialMs, b: tc.initialMs });
    setGameDurationMs(0);
  }, []);

  const syncFromGame = useCallback((nextLastMove?: LastMove | null) => {
    const game = gameRef.current;
    setFen(game.fen());
    setLastMove(nextLastMove !== undefined ? nextLastMove : getLastMoveFromHistory(game));
    setVersion((v) => v + 1);
  }, []);

  const enqueueMoveJump = useCallback(
    (
      moved: Move,
      options?: { reverse?: boolean; skipOverlay?: boolean },
    ): number => {
      const reduced = prefersReducedMotion();
      const reverse = Boolean(options?.reverse);
      const fromSq: Square = reverse ? moved.to : moved.from;
      const toSq: Square = reverse ? moved.from : moved.to;
      const isCapture = !reverse && Boolean(moved.captured);
      const isKingsideCastle = moved.isKingsideCastle();
      const isQueensideCastle = moved.isQueensideCastle();
      const isCastle = isKingsideCastle || isQueensideCastle;
      const timing = computeJumpTiming(fromSq, toSq, moved.piece === 'n');

      for (const id of animTimersRef.current) {
        window.clearTimeout(id);
      }
      animTimersRef.current = [];
      for (const id of soundTimersRef.current) {
        window.clearTimeout(id);
      }
      soundTimersRef.current = [];

      if (!reduced && !options?.skipOverlay) {
        const nextAnims: ChessPieceAnimation[] = [];
        const isTopMove = isFaceToFaceActive && moved.color === topColor;
        const isReverseCapture = reverse && Boolean(moved.captured);
        // Handle en passant restored pawn square vs normal captured piece square
        const restoreSquare: Square | undefined = isReverseCapture
          ? moved.isEnPassant()
            ? (`${moved.to[0]}${moved.from[1]}` as Square)
            : moved.to
          : undefined;
        nextAnims.push({
          id: ++animIdRef.current,
          pieceKey: `${moved.color}${moved.piece.toUpperCase()}`,
          from: fromSq,
          to: toSq,
          isCapture,
          restoreSquare,
          isKnight: moved.piece === 'n',
          rotated: isTopMove,
          durationMs: timing.durationMs,
          arcPct: timing.arcPct,
        });

        let maxEndMs = timing.durationMs;
        if (isCastle) {
          const rookStart: Square =
            moved.color === 'w'
              ? isKingsideCastle
                ? 'h1'
                : 'a1'
              : isKingsideCastle
                ? 'h8'
                : 'a8';
          const rookEnd: Square =
            moved.color === 'w'
              ? isKingsideCastle
                ? 'f1'
                : 'd1'
              : isKingsideCastle
                ? 'f8'
                : 'd8';
          const rookFrom = reverse ? rookEnd : rookStart;
          const rookTo = reverse ? rookStart : rookEnd;
          const rookTiming = computeJumpTiming(rookFrom, rookTo, false);
          const rookDelayMs = 110;
          nextAnims.push({
            id: ++animIdRef.current,
            pieceKey: `${moved.color}R`,
            from: rookFrom,
            to: rookTo,
            isCapture: false,
            rotated: isTopMove,
            delayMs: rookDelayMs,
            durationMs: rookTiming.durationMs,
            arcPct: rookTiming.arcPct,
          });
          maxEndMs = Math.max(maxEndMs, rookDelayMs + rookTiming.durationMs);
        }

        setActiveAnimations(nextAnims);
        const clearTimer = window.setTimeout(() => {
          setActiveAnimations([]);
          animTimersRef.current = [];
        }, maxEndMs + 30);
        animTimersRef.current = [clearTimer];
      } else {
        setActiveAnimations([]);
      }

      return reduced || options?.skipOverlay ? 0 : Math.round(timing.durationMs * 0.9);
    },
    [isFaceToFaceActive, topColor],
  );

  const handleAfterMoveApplied = useCallback(
    (moved: Move, source: 'jump' | 'drop' = 'jump') => {
      const nowMs = Date.now();
      const current = gameRef.current;
      const plyCount = current.history().length;

      if (plyCount === 1 && gameStartMsRef.current === null) {
        gameStartMsRef.current = nowMs;
      }

      // Jump back to latest position whenever a new move arrives
      setViewPly(null);

      // Enqueue jumping piece animation (plus castling rook) and landing-synced wood audio
      const isCapture = Boolean(moved.captured);
      const isCastle = moved.isKingsideCastle() || moved.isQueensideCastle();
      const isPromotion = moved.isPromotion();
      const soundDelayMs = enqueueMoveJump(moved, { skipOverlay: source === 'drop' });

      // Update clocks: start after White's first move, apply increment after move completes
      if (isTimedGame && !clockFinishedRef.current) {
        if (plyCount === 1) {
          // White's first move starts Black's clock (give White increment if Fischer? No, clock hasn't run yet)
          clockTurnStartRef.current = { color: current.turn(), atMs: nowMs };
          setClockDisplay({ ...clockBaseRef.current });
        } else {
          const settled = commitActiveClockElapsed(nowMs);
          if (timeControl.incrementMs > 0) {
            settled[moved.color] += timeControl.incrementMs;
            clockBaseRef.current = { ...settled };
          }
          setClockDisplay({ ...clockBaseRef.current });
          if (!current.isGameOver()) {
            clockTurnStartRef.current = { color: current.turn(), atMs: nowMs };
          }
        }
      }

      const scheduleMoveSound = (fn: () => void) => {
        if (soundDelayMs <= 0) {
          fn();
          return;
        }
        const tid = window.setTimeout(() => {
          fn();
        }, soundDelayMs);
        soundTimersRef.current.push(tid);
      };

      const overInfo = getGameOverInfo(current, whiteName, blackName);
      if (overInfo) {
        if (isCapture) {
          scheduleMoveSound(() => soundEngine.playChessCapture());
        } else {
          scheduleMoveSound(() => soundEngine.playChessMove(moved.piece));
        }
        triggerEndingSequence(overInfo, soundDelayMs + 220);
      } else if (current.isCheck()) {
        scheduleMoveSound(() => soundEngine.playChessCheck(isCapture));
      } else if (isPromotion) {
        scheduleMoveSound(() => soundEngine.playChessPromote());
      } else if (isCastle) {
        scheduleMoveSound(() => soundEngine.playChessCastle());
      } else if (isCapture) {
        scheduleMoveSound(() => soundEngine.playChessCapture());
      } else {
        scheduleMoveSound(() => soundEngine.playChessMove(moved.piece));
      }
    },
    [
      blackName,
      commitActiveClockElapsed,
      enqueueMoveJump,
      isTimedGame,
      timeControl.incrementMs,
      triggerEndingSequence,
      whiteName,
    ],
  );

  // Clock ticker + visibility sync (pauses while dialog is open or game ended)
  useEffect(() => {
    if (!matchConfig || !isTimedGame || isGameEnded || clockFinishedRef.current) return;
    const plyCount = gameRef.current.history().length;
    if (plyCount < 1) return;

    if (isPausedByDialog) {
      const settled = commitActiveClockElapsed(Date.now());
      setClockDisplay({ ...settled });
      return;
    }

    if (!clockTurnStartRef.current) {
      clockTurnStartRef.current = { color: gameRef.current.turn(), atMs: Date.now() };
    }

    const quantizeClock = (ms: number) =>
      ms < 10_000 ? Math.ceil(ms / 100) : Math.ceil(ms / 1000);

    const tick = () => {
      if (clockFinishedRef.current || isPausedByDialog) return;
      const live = getLiveClocks(Date.now());
      setClockDisplay((prev) =>
        quantizeClock(prev.w) === quantizeClock(live.w) &&
        quantizeClock(prev.b) === quantizeClock(live.b)
          ? prev
          : live,
      );

      const flaggedColor: Color | null = live.w <= 0 ? 'w' : live.b <= 0 ? 'b' : null;
      if (flaggedColor && !isOnlineGame) {
        const winner: Color = flaggedColor === 'w' ? 'b' : 'w';
        const isInsufficient = hasOnlyKing(gameRef.current, winner);
        const info: GameOverInfo = isInsufficient
          ? {
              reason: 'timeout-draw',
              title: 'Draw',
              subtitle: 'Timeout — insufficient material',
              winner: null,
            }
          : {
              reason: 'timeout',
              title: `${winner === 'w' ? whiteName : blackName} Wins!`,
              subtitle: 'Won on time',
              winner,
            };
        setManualGameOver(info);
        triggerEndingSequence(info);
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 100);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    blackName,
    commitActiveClockElapsed,
    getLiveClocks,
    isGameEnded,
    isOnlineGame,
    isPausedByDialog,
    isTimedGame,
    matchConfig,
    triggerEndingSequence,
    version,
    whiteName,
  ]);

  const startFreshBoard = useCallback(
    (config: ChessMatchConfig) => {
      stopAndResetReview();
      clearMoveTimersAndAnimations();
      clearEndingTimers();
      cancelPendingAi();
      if (config.mode !== 'computer') {
        disposeEngine();
      }

      gameRef.current.reset();
      resetClockState(config.timeControlId);
      gameRecordIdRef.current = `${config.mode}:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      matchConfigRef.current = config;
      setMatchConfig(config);
      setOrientation(config.playerSide === 'w' ? 'white' : 'black');
      setSelectedSquare(null);
      setDragSquare(null);
      setPendingPromotion(null);
      setViewPly(null);
      setManualGameOver(null);
      setEndingPhase('none');
      setResultDismissed(false);
      setConfirmBackOpen(false);
      setConfirmResignOpen(false);
      setDrawOfferFrom(null);
      setEngineError(null);
      syncFromGame(null);
    },
    [
      cancelPendingAi,
      clearEndingTimers,
      clearMoveTimersAndAnimations,
      disposeEngine,
      resetClockState,
      stopAndResetReview,
      syncFromGame,
    ],
  );

  const applyOnlineSnapshot = useCallback(
    (snapshot: OnlineRoomSnapshot) => {
      onlineClockOffsetMsRef.current = snapshot.serverNow - Date.now();
      setOnlineSnapshot(snapshot);
      setOnlineError(null);
      setChatMessages(snapshot.chat.slice(-ONLINE_CHAT_MAX_HISTORY));

      if (snapshot.status === 'waiting') {
        setOnlinePendingRoom({
          roomCode: snapshot.roomCode,
          timeControlId: snapshot.timeControlId,
        });
        setMatchConfig(null);
        return;
      }

      setOnlinePendingRoom(null);
      if (snapshot.status === 'closed') {
        return;
      }

      const isSpectator =
        snapshot.yourRole === 'spectator' || snapshot.yourColor === null;
      onlineSpectatorRef.current = isSpectator;
      const selfColor: Color = snapshot.yourColor ?? 'w';
      const selfSeat = !isSpectator ? snapshot.seats[selfColor] : null;
      const oppColor: Color = selfColor === 'w' ? 'b' : 'w';
      const oppSeat = !isSpectator ? snapshot.seats[oppColor] : null;
      const resolvedWhite =
        snapshot.seats.w?.name ??
        (!isSpectator && selfColor === 'w' ? draftPlayerName || 'You' : 'White');
      const resolvedBlack =
        snapshot.seats.b?.name ??
        (!isSpectator && selfColor === 'b' ? draftPlayerName || 'You' : 'Black');

      const nextConfig: ChessMatchConfig = {
        mode: 'online',
        playerName: isSpectator ? resolvedWhite : (selfSeat?.name ?? (draftPlayerName || 'You')),
        opponentName: isSpectator ? resolvedBlack : (oppSeat?.name ?? 'Opponent'),
        playerSide: selfColor,
        sideChoice: selfColor === 'w' ? 'white' : 'black',
        faceToFace: false,
        aiLevelId: draftAiLevelId,
        timeControlId: snapshot.timeControlId,
      };
      matchConfigRef.current = nextConfig;
      setMatchConfig(nextConfig);

      const onlineRecordId = `online:${snapshot.roomCode}:g${snapshot.gameNumber}:${snapshot.startedAt ?? 0}`;
      const isNewOnlineGame = snapshot.gameNumber !== onlineGameNumberRef.current;
      if (isNewOnlineGame) {
        stopAndResetReview();
        clearMoveTimersAndAnimations();
        clearEndingTimers();
        disposeEngine();
        onlineGameNumberRef.current = snapshot.gameNumber;
        gameRecordIdRef.current = onlineRecordId;
        onlineLastMoveCountRef.current = 0;
        onlineEndingTriggeredGameRef.current = null;
        onlineLastDropKeyRef.current = null;
        setOrientation(isSpectator ? 'white' : selfColor === 'w' ? 'white' : 'black');
        setSelectedSquare(null);
        setDragSquare(null);
        setPendingPromotion(null);
        setViewPly(null);
        setManualGameOver(null);
        setEndingPhase('none');
        setResultDismissed(false);
        setConfirmBackOpen(false);
        setConfirmResignOpen(false);
        setDrawOfferFrom(null);
        clockFinishedRef.current = false;
      }

      // Rebuild authoritative board history from server
      const prevMoveCount = onlineLastMoveCountRef.current;
      const chess = new Chess();
      let lastAppliedMove: Move | null = null;
      for (const m of snapshot.moves) {
        try {
          lastAppliedMove = chess.move({
            from: m.from,
            to: m.to,
            promotion: m.promotion,
          });
        } catch {
          break;
        }
      }
      gameRef.current = chess;
      gameStartMsRef.current = snapshot.startedAt;

      // Sync clocks from authoritative server snapshot
      const tc = getTimeControl(snapshot.timeControlId);
      clockBaseRef.current = { ...snapshot.clocksMs };
      if (tc.initialMs > 0 && snapshot.status === 'playing' && snapshot.turnStartedAt !== null) {
        const localTurnStartMs = snapshot.turnStartedAt - onlineClockOffsetMsRef.current;
        clockTurnStartRef.current = { color: snapshot.turn, atMs: localTurnStartMs };
        clockFinishedRef.current = false;
      } else {
        clockTurnStartRef.current = null;
        if (snapshot.status === 'finished') {
          clockFinishedRef.current = true;
        }
      }
      setClockDisplay(getLiveClocks(Date.now()));

      // Sync draw offers from server
      setDrawOfferFrom(snapshot.drawOfferFrom);

      const newCount = snapshot.moves.length;
      if (newCount !== prevMoveCount || isNewOnlineGame) {
        setViewPly(null);
        syncFromGame(
          lastAppliedMove ? { from: lastAppliedMove.from, to: lastAppliedMove.to } : null,
        );
      }

      if (newCount === prevMoveCount + 1 && lastAppliedMove && !isNewOnlineGame) {
        const dropKey = `${lastAppliedMove.from}-${lastAppliedMove.to}-${lastAppliedMove.promotion ?? ''}`;
        const skipOverlay = onlineLastDropKeyRef.current === dropKey;
        onlineLastDropKeyRef.current = null;

        const soundDelayMs = enqueueMoveJump(lastAppliedMove, { skipOverlay });
        const isCapture = Boolean(lastAppliedMove.captured);
        const isCastle =
          lastAppliedMove.isKingsideCastle() || lastAppliedMove.isQueensideCastle();
        const isPromotion = lastAppliedMove.isPromotion();
        const scheduleSound = (fn: () => void) => {
          if (soundDelayMs <= 0) {
            fn();
            return;
          }
          const tid = window.setTimeout(fn, soundDelayMs);
          soundTimersRef.current.push(tid);
        };
        if (snapshot.gameOver) {
          scheduleSound(() =>
            isCapture
              ? soundEngine.playChessCapture()
              : soundEngine.playChessMove(lastAppliedMove.piece),
          );
        } else if (chess.isCheck()) {
          scheduleSound(() => soundEngine.playChessCheck(isCapture));
        } else if (isPromotion) {
          scheduleSound(() => soundEngine.playChessPromote());
        } else if (isCastle) {
          scheduleSound(() => soundEngine.playChessCastle());
        } else if (isCapture) {
          scheduleSound(() => soundEngine.playChessCapture());
        } else {
          scheduleSound(() => soundEngine.playChessMove(lastAppliedMove.piece));
        }
      }

      onlineLastMoveCountRef.current = newCount;

      if (snapshot.gameOver && onlineEndingTriggeredGameRef.current !== snapshot.gameNumber) {
        onlineEndingTriggeredGameRef.current = snapshot.gameNumber;
        const mapped = mapOnlineGameOver(snapshot.gameOver, resolvedWhite, resolvedBlack);
        const durationMs =
          snapshot.startedAt && snapshot.finishedAt
            ? Math.max(0, snapshot.finishedAt - snapshot.startedAt)
            : snapshot.startedAt
              ? Math.max(0, snapshot.serverNow - snapshot.startedAt)
              : 0;
        setManualGameOver(mapped);
        setGameDurationMs(durationMs);
        triggerEndingSequence(mapped, newCount === prevMoveCount + 1 ? 260 : 0, {
          config: nextConfig,
          recordId: onlineRecordId,
          onlineReason: snapshot.gameOver.reason,
          durationMs,
          playedAt: snapshot.finishedAt ?? snapshot.serverNow,
          isSpectator,
        });
      }
    },
    [
      clearEndingTimers,
      clearMoveTimersAndAnimations,
      disposeEngine,
      draftAiLevelId,
      draftPlayerName,
      enqueueMoveJump,
      getLiveClocks,
      stopAndResetReview,
      syncFromGame,
      triggerEndingSequence,
    ],
  );

  const connectToOnlineRoom = useCallback(
    (opts: {
      mode: 'create' | 'join';
      roomCode: string;
      playerName: string;
      timeControlId?: TimeControlId;
    }) => {
      const cleanCode = sanitizeChessRoomCode(opts.roomCode);
      if (!cleanCode) return;
      soundEngine.unlock();
      stopAndResetReview();
      clearMoveTimersAndAnimations();
      clearEndingTimers();
      disposeEngine();
      closeOnlineSession(false);

      const resolvedName = opts.playerName.trim().slice(0, 18) || profile.name.trim().slice(0, 18) || 'Player';
      setDraftMode('online');
      setDraftPlayerName(resolvedName);
      setOnlineError(null);
      setInitialOnlineJoinCode(cleanCode);
      saveLastOnlineRoom(cleanCode);

      if (opts.mode === 'create') {
        const tcId = opts.timeControlId ?? 'none';
        setOnlinePendingRoom({ roomCode: cleanCode, timeControlId: tcId });
      }

      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', `/chess?game=${encodeURIComponent(cleanCode)}`);
      }

      const token = getOrCreateSeatToken(cleanCode);
      const client = new ChessRoomClient(
        {
          mode: opts.mode,
          roomCode: cleanCode,
          name: resolvedName,
          avatarId: profile.avatarId,
          avatarUrl:
            profile.avatarType === 'custom' ? profile.customImageDataUrl : undefined,
          token,
          timeControlId: opts.timeControlId,
        },
        {
          onStatusChange: (status) => {
            setOnlineConnStatus(status);
          },
          onState: (snapshot) => {
            applyOnlineSnapshot(snapshot);
          },
          onChat: (message) => {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === message.id)) return prev;
              return [...prev, message].slice(-ONLINE_CHAT_MAX_HISTORY);
            });
            soundEngine.playChatPop();
            if (!chatOpenRef.current) {
              setUnreadChat((c) => c + 1);
            }
          },
          onNotice: (notice) => {
            setOnlineNotice(notice);
            if (onlineNoticeTimerRef.current !== null) {
              window.clearTimeout(onlineNoticeTimerRef.current);
            }
            onlineNoticeTimerRef.current = window.setTimeout(() => {
              setOnlineNotice((prev) => (prev?.id === notice.id ? null : prev));
              onlineNoticeTimerRef.current = null;
            }, 3500);
          },
          onError: (code, message, fatal) => {
            if (fatal) {
              closeOnlineSession(true);
              setMatchConfig(null);
              if (code === 'room_not_found' && onRoomUnavailable) {
                onRoomUnavailable(
                  `Room ${cleanCode} doesn't exist anymore. Taking you to the home page…`,
                );
                return;
              }
              if (code === 'room_full' && onRoomUnavailable) {
                onRoomUnavailable(
                  `Room ${cleanCode} is full. Taking you to the home page…`,
                );
                return;
              }
              setOnlineError(message);
              setDraftMode('online');
              setInitialOnlineJoinCode(code === 'room_not_found' || code === 'room_full' ? cleanCode : '');
            } else {
              setOnlineError(message);
              window.setTimeout(() => {
                setOnlineError((prev) => (prev === message ? null : prev));
              }, 3500);
            }
          },
          onRoomClosed: (message) => {
            closeOnlineSession(true);
            setMatchConfig(null);
            if (onRoomUnavailable) {
              onRoomUnavailable(
                `Room ${cleanCode} doesn't exist anymore. Taking you to the home page…`,
              );
              return;
            }
            setOnlineError(message);
            setDraftMode('online');
          },
        },
      );

      onlineClientRef.current = client;
      client.connect();
    },
    [
      applyOnlineSnapshot,
      clearEndingTimers,
      clearMoveTimersAndAnimations,
      closeOnlineSession,
      disposeEngine,
      onRoomUnavailable,
      profile.avatarId,
      profile.avatarType,
      profile.customImageDataUrl,
      profile.name,
      stopAndResetReview,
    ],
  );

  // Auto-join invite link (/chess?game=CODE) on mount (never uses Ludo's ?room=)
  useEffect(() => {
    if (savedGame) return;
    if (onlineAutoJoinedRef.current) return;
    const code = getGameCodeFromUrl();
    if (!code) return;
    onlineAutoJoinedRef.current = true;
    connectToOnlineRoom({
      mode: 'join',
      roomCode: code,
      playerName: profile.name.trim().slice(0, 18) || 'Player',
    });
  }, [connectToOnlineRoom, profile.name, savedGame]);

  // Live countdown badge when the online opponent disconnects (players only)
  useEffect(() => {
    if (
      !onlineSnapshot ||
      onlineSnapshot.status !== 'playing' ||
      onlineSnapshot.yourRole === 'spectator' ||
      onlineSnapshot.yourColor === null
    ) {
      setDisconnectCountdownSec(null);
      return;
    }
    const oppColor: Color = onlineSnapshot.yourColor === 'w' ? 'b' : 'w';
    const oppSeat = onlineSnapshot.seats[oppColor];
    if (!oppSeat || oppSeat.connected || oppSeat.disconnectedAt === null) {
      setDisconnectCountdownSec(null);
      return;
    }
    const updateCountdown = () => {
      const serverNowEst = Date.now() + onlineClockOffsetMsRef.current;
      const remainingMs = Math.max(
        0,
        ONLINE_DISCONNECT_GRACE_MS - (serverNowEst - oppSeat.disconnectedAt!),
      );
      setDisconnectCountdownSec(Math.ceil(remainingMs / 1000));
    };
    updateCountdown();
    const id = window.setInterval(updateCountdown, 500);
    return () => window.clearInterval(id);
  }, [onlineSnapshot]);

  const handleCreateOnlineRoom = useCallback(
    (opts: { playerName: string; timeControlId: TimeControlId }) => {
      const roomCode = generateChessRoomCode(6);
      setDraftTimeControlId(opts.timeControlId);
      connectToOnlineRoom({
        mode: 'create',
        roomCode,
        playerName: opts.playerName,
        timeControlId: opts.timeControlId,
      });
    },
    [connectToOnlineRoom],
  );

  const handleJoinOnlineRoom = useCallback(
    (opts: { playerName: string; roomCode: string }) => {
      connectToOnlineRoom({
        mode: 'join',
        roomCode: opts.roomCode,
        playerName: opts.playerName,
      });
    },
    [connectToOnlineRoom],
  );

  const handleStartGame = useCallback(
    (config: ChessMatchConfig) => {
      soundEngine.unlock();
      closeOnlineSession(true);
      setOnlineError(null);
      setDraftMode(config.mode);
      setDraftPlayerName(config.playerName);
      if (config.mode === 'local') {
        setDraftOpponentName(config.opponentName === 'Player 2' ? '' : config.opponentName);
        setDraftFaceToFace(config.faceToFace);
      }
      setDraftSideChoice(config.sideChoice);
      setDraftAiLevelId(config.aiLevelId);
      setDraftTimeControlId(config.timeControlId);
      startFreshBoard(config);
    },
    [closeOnlineSession, startFreshBoard],
  );

  const handleRematch = useCallback(() => {
    if (!matchConfig) return;
    soundEngine.unlock();
    if (matchConfig.mode === 'online') {
      onlineClientRef.current?.sendRematch();
      return;
    }
    const swappedSide: Color = matchConfig.playerSide === 'w' ? 'b' : 'w';
    startFreshBoard({
      ...matchConfig,
      playerSide: swappedSide,
      sideChoice: swappedSide === 'w' ? 'white' : 'black',
    });
  }, [matchConfig, startFreshBoard]);

  const handleNewGame = useCallback(() => {
    if (!matchConfig) return;
    soundEngine.unlock();
    if (matchConfig.mode === 'online') {
      returnToSetupRef.current();
      return;
    }
    startFreshBoard(matchConfig);
  }, [matchConfig, startFreshBoard]);

  const returnToSetupRef = useRef<() => void>(() => {});
  const returnToSetup = useCallback(() => {
    stopAndResetReview();
    clearMoveTimersAndAnimations();
    clearEndingTimers();
    disposeEngine();
    // Explicit Leave Room in lobby frees the player's seat immediately
    onlineClientRef.current?.sendLeaveRoom();
    closeOnlineSession(true);
    setOnlineError(null);
    clockTurnStartRef.current = null;
    clockFinishedRef.current = false;
    setConfirmBackOpen(false);
    setConfirmResignOpen(false);
    setDrawOfferFrom(null);
    setPendingPromotion(null);
    setSelectedSquare(null);
    setDragSquare(null);
    setViewPly(null);
    setManualGameOver(null);
    setEndingPhase('none');
    setResultDismissed(false);
    setMatchConfig(null);
  }, [
    clearEndingTimers,
    clearMoveTimersAndAnimations,
    closeOnlineSession,
    disposeEngine,
    stopAndResetReview,
  ]);
  returnToSetupRef.current = returnToSetup;

  const handleStartOnlineMatch = useCallback(() => {
    soundEngine.unlock();
    onlineClientRef.current?.sendStartGame();
  }, []);

  const handleSwapSpectator = useCallback((spectatorId: string) => {
    soundEngine.unlock();
    onlineClientRef.current?.sendSwapSpectator(spectatorId);
  }, []);

  const runReviewAnalysis = useCallback(async () => {
    const history = gameRef.current.history({ verbose: true });
    if (history.length === 0) return;

    const myToken = ++reviewTokenRef.current;
    setResultDismissed(true);
    setReviewMode(true);
    setReviewRunning(true);
    setReviewError(null);
    setReviewResult(null);
    setReviewProgress({ done: 0, total: history.length + 1 });

    if (!engineRef.current) {
      engineRef.current = new StockfishClient();
    }
    const engine = engineRef.current;

    try {
      const finalResult = await analyzeGamePositions(engine, history, {
        depth: REVIEW_DEPTH,
        isCancelled: () => myToken !== reviewTokenRef.current,
        onProgress: (done, total, snapshot) => {
          if (myToken !== reviewTokenRef.current) return;
          setReviewProgress({ done, total });
          setReviewResult(snapshot);
        },
      });
      if (myToken !== reviewTokenRef.current) return;
      if (finalResult) {
        setReviewResult(finalResult);
      }
      setReviewRunning(false);
    } catch (err) {
      if (myToken !== reviewTokenRef.current) return;
      setReviewRunning(false);
      setReviewError(err instanceof Error ? err.message : 'Failed to analyze game.');
    }
  }, []);

  // Open a saved game from Profile > Stats directly into review mode
  useEffect(() => {
    if (!savedGame) {
      loadedSavedGameIdRef.current = null;
      return;
    }
    if (loadedSavedGameIdRef.current === savedGame.id) return;
    loadedSavedGameIdRef.current = savedGame.id;

    closeOnlineSession(false);
    stopAndResetReview();
    clearMoveTimersAndAnimations();
    clearEndingTimers();
    disposeEngine();

    const replay = new Chess();
    for (const san of savedGame.movesSan) {
      try {
        replay.move(san);
      } catch {
        break;
      }
    }
    gameRef.current = replay;
    clockFinishedRef.current = true;

    const restoredConfig: ChessMatchConfig = {
      mode: savedGame.mode,
      playerName: savedGame.playerName,
      opponentName: savedGame.opponentName,
      playerSide: savedGame.playerSide,
      sideChoice: savedGame.playerSide === 'w' ? 'white' : 'black',
      faceToFace: false,
      aiLevelId: draftAiLevelId,
      timeControlId: 'none',
    };
    const resolvedWhite =
      savedGame.playerSide === 'w' ? savedGame.playerName : savedGame.opponentName;
    const resolvedBlack =
      savedGame.playerSide === 'b' ? savedGame.playerName : savedGame.opponentName;
    const oppSide: Color = savedGame.playerSide === 'w' ? 'b' : 'w';
    const winner: Color | null =
      savedGame.outcome === 'draw'
        ? null
        : savedGame.outcome === 'win'
          ? savedGame.playerSide
          : oppSide;
    const winnerName = winner === 'w' ? resolvedWhite : winner === 'b' ? resolvedBlack : null;
    const mappedReason: GameOverInfo['reason'] =
      savedGame.endReason === 'checkmate'
        ? 'checkmate'
        : savedGame.endReason === 'timeout'
          ? 'timeout'
          : savedGame.endReason === 'resign' || savedGame.endReason === 'disconnect'
            ? 'resign'
            : 'agreement';

    const restoredGameOver: GameOverInfo = winner
      ? {
          reason: mappedReason,
          title: `${winnerName} Wins!`,
          subtitle:
            savedGame.endDetail ||
            (savedGame.endReason === 'disconnect'
              ? 'Opponent disconnected'
              : savedGame.endReason === 'timeout'
                ? 'Won on time'
                : savedGame.endReason === 'checkmate'
                  ? 'Checkmate'
                  : 'Resignation'),
          winner,
          ...(savedGame.endReason === 'checkmate'
            ? { checkmatedColor: winner === 'w' ? 'b' : 'w' }
            : {}),
        }
      : {
          reason: 'agreement',
          title: 'Draw',
          subtitle: savedGame.endDetail || 'Draw',
          winner: null,
        };

    matchConfigRef.current = restoredConfig;
    setMatchConfig(restoredConfig);
    setOrientation(savedGame.playerSide === 'w' ? 'white' : 'black');
    setSelectedSquare(null);
    setDragSquare(null);
    setPendingPromotion(null);
    setViewPly(null);
    setManualGameOver(restoredGameOver);
    setGameDurationMs(savedGame.durationMs);
    setEndingPhase('done');
    setResultDismissed(true);
    setConfirmBackOpen(false);
    setConfirmResignOpen(false);
    setDrawOfferFrom(null);
    setReviewMode(true);
    syncFromGame();

    if (replay.history().length > 0) {
      void runReviewAnalysis();
    }
  }, [
    clearEndingTimers,
    clearMoveTimersAndAnimations,
    closeOnlineSession,
    disposeEngine,
    draftAiLevelId,
    runReviewAnalysis,
    savedGame,
    stopAndResetReview,
    syncFromGame,
  ]);

  const handleExitReview = useCallback(() => {
    stopAndResetReview();
    if (savedGameRef.current && onExitSavedReview) {
      onExitSavedReview();
    }
  }, [onExitSavedReview, stopAndResetReview]);

  const handleBackToSetupClick = useCallback(() => {
    if (savedGameRef.current && onExitSavedReview) {
      stopAndResetReview();
      onExitSavedReview();
      return;
    }
    if (onlineSpectatorRef.current) {
      returnToSetup();
      return;
    }
    const hasMoves = gameRef.current.history().length > 0;
    if (hasMoves && !isGameEnded) {
      setConfirmBackOpen(true);
      return;
    }
    returnToSetup();
  }, [isGameEnded, onExitSavedReview, returnToSetup, stopAndResetReview]);

  const verboseHistory = useMemo<Move[]>(() => {
    void version;
    return gameRef.current.history({ verbose: true });
  }, [version]);

  const sanHistory = useMemo<string[]>(
    () => verboseHistory.map((m) => m.san),
    [verboseHistory],
  );

  const historyLength = verboseHistory.length;
  const isReviewingHistory = viewPly !== null && viewPly < historyLength;
  const activePly = isReviewingHistory ? viewPly : historyLength;

  // Warn before accidentally refreshing/closing an active local/AI chess match
  useEffect(() => {
    const isActiveLocalMatch =
      !isOnlineGame && !savedGame && Boolean(matchConfig) && historyLength > 0 && !isGameEnded;
    if (!isActiveLocalMatch) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [historyLength, isGameEnded, isOnlineGame, matchConfig, savedGame]);

  const game = gameRef.current;
  const activeTurn = game.turn();
  const isPlayerTurn =
    !isOnlineSpectator && ((!isComputerGame && !isOnlineGame) || activeTurn === playerSide);
  const isInteractionBlocked =
    isOnlineSpectator ||
    isGameEnded ||
    isReviewingHistory ||
    isPausedByDialog ||
    Boolean(pendingPromotion);

  const canUndo =
    !isOnlineGame &&
    !isTimedGame &&
    !isGameEnded &&
    !isPausedByDialog &&
    (isComputerGame
      ? activeTurn === playerSide
        ? historyLength >= 2
        : historyLength >= 1
      : historyLength > 0);

  const liveCaptured = useMemo<ReturnType<typeof computeCapturedAndMaterial>>(() => {
    void version;
    return computeCapturedAndMaterial(gameRef.current.board(), verboseHistory);
  }, [verboseHistory, version]);

  const reviewedSnapshot = useMemo(() => {
    if (!isReviewingHistory) return null;
    return buildHistorySnapshot(verboseHistory, activePly);
  }, [activePly, isReviewingHistory, verboseHistory]);

  const liveCheckedKingSquare = useMemo<Square | null>(() => {
    void version;
    if (!gameRef.current.isCheck()) return null;
    return gameRef.current.findPiece({ type: 'k', color: gameRef.current.turn() })[0] ?? null;
  }, [version]);

  const checkmatedKingSquare = useMemo<Square | null>(() => {
    void version;
    if (!gameOver?.checkmatedColor) return null;
    return (
      gameRef.current.findPiece({ type: 'k', color: gameOver.checkmatedColor })[0] ?? null
    );
  }, [gameOver?.checkmatedColor, version]);

  const displayedFen = reviewedSnapshot ? reviewedSnapshot.fen : fen;
  const displayedLastMove = reviewedSnapshot ? reviewedSnapshot.lastMove : lastMove;
  const displayedCheckedKing = reviewedSnapshot
    ? reviewedSnapshot.checkedKingSquare
    : liveCheckedKingSquare;
  const displayedCaptured = reviewedSnapshot ? reviewedSnapshot.captured : liveCaptured;

  // Computer move orchestration (only loads Stockfish when a computer game starts)
  useEffect(() => {
    if (!matchConfig || matchConfig.mode !== 'computer') return;
    if (isGameEnded || isPausedByDialog) {
      setAiThinking(false);
      return;
    }
    const current = gameRef.current;
    if (current.isGameOver() || current.turn() === matchConfig.playerSide) {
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
      if (gameRef.current.fen() !== requestedFen || gameRef.current.isGameOver() || clockFinishedRef.current) {
        setAiThinking(false);
        return;
      }
      try {
        const moved = gameRef.current.move(moveObj);
        setSelectedSquare(null);
        setDragSquare(null);
        setPendingPromotion(null);
        setAiThinking(false);
        syncFromGame({ from: moved.from, to: moved.to });
        handleAfterMoveApplied(moved);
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

        const aiColor = current.turn();
        const aiRemainingMs = isTimedGame ? getLiveClocks(Date.now())[aiColor] : undefined;
        const maxMovetimeCap =
          typeof aiRemainingMs === 'number' ? computeAiMovetimeCapMs(aiRemainingMs) : undefined;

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
          const bestUci = await engine.findBestMove(requestedFen, level, maxMovetimeCap);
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

        const latestAiRemaining = isTimedGame ? getLiveClocks(Date.now())[aiColor] : undefined;
        const effectiveMinDelay =
          typeof latestAiRemaining === 'number'
            ? Math.min(AI_MIN_DELAY_MS, Math.max(0, Math.floor(latestAiRemaining * 0.25)))
            : AI_MIN_DELAY_MS;

        const elapsed = Date.now() - startedAt;
        const waitMs = Math.max(0, effectiveMinDelay - elapsed);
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
  }, [
    aiRetryTick,
    clearAiDelayTimer,
    getLiveClocks,
    handleAfterMoveApplied,
    isGameEnded,
    isPausedByDialog,
    isTimedGame,
    matchConfig,
    syncFromGame,
    version,
  ]);

  const handleRetryEngine = useCallback(() => {
    disposeEngine();
    setEngineError(null);
    setAiRetryTick((t) => t + 1);
  }, [disposeEngine]);

  const activeHighlightSquare = dragSquare ?? selectedSquare;

  const legalMovesForSelected = useMemo<Move[]>(() => {
    void version;
    if (!activeHighlightSquare || !isPlayerTurn || isInteractionBlocked) return [];
    return gameRef.current.moves({ square: activeHighlightSquare, verbose: true });
  }, [activeHighlightSquare, isInteractionBlocked, isPlayerTurn, version]);

  const tryCommitMove = useCallback(
    (
      from: Square,
      to: Square,
      promotion?: PromotionPiece,
      source: 'jump' | 'drop' = 'jump',
    ): boolean => {
      soundEngine.unlock();
      if (isOnlineGame) {
        if (!onlineClientRef.current) return false;
        try {
          const probe = new Chess(gameRef.current.fen());
          probe.move(promotion ? { from, to, promotion } : { from, to });
        } catch {
          return false;
        }
        setSelectedSquare(null);
        setDragSquare(null);
        setPendingPromotion(null);
        if (source === 'drop') {
          onlineLastDropKeyRef.current = `${from}-${to}-${promotion ?? ''}`;
        }
        return onlineClientRef.current.sendMove(from, to, promotion);
      }
      try {
        const moved = gameRef.current.move(
          promotion ? { from, to, promotion } : { from, to },
        );
        setSelectedSquare(null);
        setDragSquare(null);
        setPendingPromotion(null);
        syncFromGame({ from: moved.from, to: moved.to });
        handleAfterMoveApplied(moved, source);
        return true;
      } catch {
        return false;
      }
    },
    [handleAfterMoveApplied, isOnlineGame, syncFromGame],
  );

  const attemptMoveOrPromptPromotion = useCallback(
    (from: Square, to: Square, source: 'jump' | 'drop' = 'jump'): boolean => {
      const current = gameRef.current;
      if (isGameEnded || isReviewingHistory || isOnlineSpectator || current.isGameOver()) return false;
      if ((isComputerGame || isOnlineGame) && current.turn() !== playerSide) return false;

      const legal = current.moves({ square: from, verbose: true });
      const matching = legal.filter((m) => m.to === to);
      if (matching.length === 0) return false;

      if (matching.some((m) => m.isPromotion())) {
        setSelectedSquare(null);
        setPendingPromotion({ from, to, color: current.turn() });
        return false;
      }

      return tryCommitMove(from, to, undefined, source);
    },
    [isComputerGame, isGameEnded, isOnlineGame, isReviewingHistory, playerSide, tryCommitMove],
  );

  const handleSquareClick = useCallback(
    ({ square }: { square: string }) => {
      const sq = square as Square;
      const current = gameRef.current;
      if (isInteractionBlocked || current.isGameOver()) return;
      if ((isComputerGame || isOnlineGame) && current.turn() !== playerSide) return;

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
    [
      attemptMoveOrPromptPromotion,
      isComputerGame,
      isInteractionBlocked,
      isOnlineGame,
      playerSide,
      selectedSquare,
    ],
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
      if (!targetSquare || isInteractionBlocked) return false;
      if ((isComputerGame || isOnlineGame) && gameRef.current.turn() !== playerSide) return false;
      const from = sourceSquare as Square;
      const to = targetSquare as Square;
      if (from === to) return false;
      return attemptMoveOrPromptPromotion(from, to, 'drop');
    },
    [attemptMoveOrPromptPromotion, isComputerGame, isInteractionBlocked, isOnlineGame, playerSide],
  );

  const handleCanDragPiece = useCallback(
    ({ piece }: { piece: { pieceType: string } }): boolean => {
      if (isInteractionBlocked || gameRef.current.isGameOver()) return false;
      if ((isComputerGame || isOnlineGame) && gameRef.current.turn() !== playerSide) return false;
      return piece.pieceType[0] === gameRef.current.turn();
    },
    [isComputerGame, isInteractionBlocked, isOnlineGame, playerSide],
  );

  const handlePieceDrag = useCallback(
    ({ square }: { square: string | null }) => {
      if (!square || isInteractionBlocked || gameRef.current.isGameOver()) return;
      if ((isComputerGame || isOnlineGame) && gameRef.current.turn() !== playerSide) return;
      const sq = square as Square;
      const pieceOnSquare = gameRef.current.get(sq);
      if (pieceOnSquare && pieceOnSquare.color === gameRef.current.turn()) {
        setDragSquare(sq);
      }
    },
    [isComputerGame, isInteractionBlocked, isOnlineGame, playerSide],
  );

  const handlePieceDragCancel = useCallback(() => {
    setDragSquare(null);
  }, []);

  const handleUndo = useCallback(() => {
    if (!canUndo) return;
    clearMoveTimersAndAnimations();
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
    setViewPly(null);
    syncFromGame();
  }, [canUndo, cancelPendingAi, clearMoveTimersAndAnimations, isComputerGame, playerSide, syncFromGame]);

  const handleConfirmResign = useCallback(() => {
    setConfirmResignOpen(false);
    if (isOnlineGame) {
      onlineClientRef.current?.sendResign();
      return;
    }
    const resigningColor: Color = isComputerGame ? playerSide : gameRef.current.turn();
    const winner: Color = resigningColor === 'w' ? 'b' : 'w';
    const info: GameOverInfo = {
      reason: 'resign',
      title: `${winner === 'w' ? whiteName : blackName} Wins!`,
      subtitle: `${resigningColor === 'w' ? whiteName : blackName} resigned`,
      winner,
    };
    setManualGameOver(info);
    triggerEndingSequence(info);
  }, [blackName, isComputerGame, isOnlineGame, playerSide, triggerEndingSequence, whiteName]);

  const handleAcceptDraw = useCallback(() => {
    setDrawOfferFrom(null);
    if (isOnlineGame) {
      onlineClientRef.current?.sendAcceptDraw();
      return;
    }
    const info: GameOverInfo = {
      reason: 'agreement',
      title: 'Draw',
      subtitle: 'Draw by agreement',
      winner: null,
    };
    setManualGameOver(info);
    triggerEndingSequence(info);
  }, [isOnlineGame, triggerEndingSequence]);

  const handleDeclineDraw = useCallback(() => {
    setDrawOfferFrom(null);
    if (isOnlineGame) {
      onlineClientRef.current?.sendDeclineDraw();
    }
  }, [isOnlineGame]);

  const handleToggleChat = useCallback(() => {
    setChatOpen((prev) => {
      const next = !prev;
      if (next) setUnreadChat(0);
      return next;
    });
  }, []);

  const handleSendChat = useCallback((text: string): boolean => {
    if (!onlineClientRef.current) return false;
    return onlineClientRef.current.sendChat(text);
  }, []);

  const handleSelectPly = useCallback(
    (ply: number) => {
      const targetPly = Math.max(0, Math.min(historyLength, ply));
      if (targetPly === activePly) return;

      soundEngine.unlock();
      setSelectedSquare(null);
      setDragSquare(null);
      setViewPly(targetPly >= historyLength ? null : targetPly);

      const delta = targetPly - activePly;
      if (delta === 1) {
        const moved = verboseHistory[activePly];
        if (moved) {
          const soundDelayMs = enqueueMoveJump(moved);
          const isCapture = Boolean(moved.captured);
          const isCastle = moved.isKingsideCastle() || moved.isQueensideCastle();
          const isPromotion = moved.isPromotion();
          const isCheck = moved.san.includes('+');
          const playReviewSound = () => {
            if (isCheck) {
              soundEngine.playChessCheck(isCapture);
            } else if (isPromotion) {
              soundEngine.playChessPromote();
            } else if (isCastle) {
              soundEngine.playChessCastle();
            } else if (isCapture) {
              soundEngine.playChessCapture();
            } else {
              soundEngine.playChessMove(moved.piece);
            }
          };
          if (soundDelayMs > 0) {
            const tid = window.setTimeout(playReviewSound, soundDelayMs);
            soundTimersRef.current.push(tid);
          } else {
            playReviewSound();
          }
          return;
        }
      } else if (delta === -1) {
        const undone = verboseHistory[targetPly];
        if (undone) {
          const soundDelayMs = enqueueMoveJump(undone, { reverse: true });
          if (soundDelayMs > 0) {
            const tid = window.setTimeout(
              () => soundEngine.playChessMove(undone.piece),
              soundDelayMs,
            );
            soundTimersRef.current.push(tid);
          } else {
            soundEngine.playChessMove(undone.piece);
          }
          return;
        }
      }

      clearMoveTimersAndAnimations();
      soundEngine.playChessMove();
    },
    [activePly, clearMoveTimersAndAnimations, enqueueMoveJump, historyLength, verboseHistory],
  );

  const handleToggleMute = useCallback(() => {
    setMuted(soundEngine.toggleMute());
  }, []);

  const shouldTipMatedKing = Boolean(
    !isReviewingHistory &&
      gameOver?.checkmatedColor &&
      (endingPhase === 'tip' || endingPhase === 'done'),
  );
  const shouldPulseMatedKing = Boolean(
    !isReviewingHistory &&
      checkmatedKingSquare &&
      (endingPhase === 'pulse' || endingPhase === 'tip'),
  );

  const boardPieces = useMemo<PieceRenderObject | undefined>(() => {
    if (!isFaceToFaceActive && !shouldTipMatedKing) {
      return undefined;
    }
    const result: PieceRenderObject = {};
    for (const [key, renderFn] of Object.entries(defaultPieces)) {
      const pieceColor = key[0] as Color;
      const isTopPiece = isFaceToFaceActive && pieceColor === topColor;
      const isMatedKing =
        shouldTipMatedKing && key === `${gameOver?.checkmatedColor}K`;

      if (isMatedKing) {
        result[key] = (props) => (
          <div className="w-full h-full flex items-center justify-center overflow-hidden">
            <div
              className={`w-full h-full ${
                isTopPiece ? 'chess-king-tip-flipped' : 'chess-king-tip'
              }`}
            >
              {renderFn(props)}
            </div>
          </div>
        );
      } else if (isTopPiece) {
        result[key] = (props) =>
          renderFn({
            ...props,
            svgStyle: {
              ...props?.svgStyle,
              transform: 'rotate(180deg)',
            },
          });
      } else {
        result[key] = renderFn;
      }
    }
    return result;
  }, [gameOver?.checkmatedColor, isFaceToFaceActive, shouldTipMatedKing, topColor]);

  const squareRenderer = useMemo<SquareRenderer | undefined>(() => {
    if (!shouldPulseMatedKing || !checkmatedKingSquare) return undefined;
    return ({ square, children }) => (
      <div className="relative w-full h-full">
        {children}
        {square === checkmatedKingSquare && (
          <div
            className="pointer-events-none absolute inset-0 chess-king-pulse"
            aria-hidden="true"
          />
        )}
      </div>
    );
  }, [checkmatedKingSquare, shouldPulseMatedKing]);

  const boardTheme = getBoardTheme(boardThemeId);

  const activeReviewedMove =
    reviewMode && !reviewRunning && reviewResult && activePly >= 1
      ? (reviewResult.moves.find((m) => m.ply === activePly) ?? null)
      : null;

  const squareStyles = useMemo<Record<string, React.CSSProperties>>(() => {
    const styles: Record<string, React.CSSProperties> = {};
    const ringBySquare: Record<string, string[]> = {};
    const fillBySquare: Record<string, string[]> = {};

    const pushRing = (square: string, shadow: string) => {
      if (!ringBySquare[square]) ringBySquare[square] = [];
      ringBySquare[square].push(shadow);
    };
    const pushFill = (square: string, shadow: string) => {
      if (!fillBySquare[square]) fillBySquare[square] = [];
      fillBySquare[square].push(shadow);
    };

    if (displayedLastMove) {
      if (reviewMode && activeReviewedMove) {
        const meta = LABEL_META[activeReviewedMove.label];
        pushFill(displayedLastMove.from, `inset 0 0 0 999px ${meta.squareFromBg}`);
        pushFill(displayedLastMove.to, `inset 0 0 0 999px ${meta.squareToBg}`);
        pushRing(displayedLastMove.to, `inset 0 0 0 2.5px ${meta.squareRing}`);
      } else {
        pushFill(displayedLastMove.from, `inset 0 0 0 999px ${boardTheme.lastMoveOverlay}`);
        pushFill(displayedLastMove.to, `inset 0 0 0 999px ${boardTheme.lastMoveOverlay}`);
      }
    }

    if (activeHighlightSquare && isPlayerTurn && !isInteractionBlocked) {
      if (!fillBySquare[activeHighlightSquare]) fillBySquare[activeHighlightSquare] = [];
      fillBySquare[activeHighlightSquare].unshift(
        `inset 0 0 0 999px ${boardTheme.selectedOverlay}`,
      );
    }

    if (displayedCheckedKing) {
      delete fillBySquare[displayedCheckedKing];
      styles[displayedCheckedKing] = {
        ...styles[displayedCheckedKing],
        backgroundImage:
          'radial-gradient(circle, rgba(239, 68, 68, 0.94) 0%, rgba(220, 38, 38, 0.78) 52%, rgba(185, 28, 28, 0.32) 100%)',
      };
    }

    for (const move of legalMovesForSelected) {
      const isCapture = move.isCapture();
      const dotGradient = isCapture
        ? `radial-gradient(circle, transparent 60%, ${boardTheme.legalCaptureRingColor} 62%, ${boardTheme.legalCaptureRingColor} 76%, transparent 78%)`
        : `radial-gradient(circle, ${boardTheme.legalDotColor} 22%, transparent 24%)`;
      const grain = isLightChessSquare(move.to)
        ? boardTheme.lightSquareGrain
        : boardTheme.darkSquareGrain;
      styles[move.to] = {
        ...styles[move.to],
        backgroundImage: grain ? `${dotGradient}, ${grain}` : dotGradient,
      };
    }

    const allShadowSquares = new Set([
      ...Object.keys(ringBySquare),
      ...Object.keys(fillBySquare),
    ]);
    for (const square of allShadowSquares) {
      const shadows = [
        ...(ringBySquare[square] ?? []),
        ...(fillBySquare[square] ?? []),
      ];
      if (shadows.length > 0) {
        styles[square] = {
          ...styles[square],
          boxShadow: shadows.join(', '),
        };
      }
    }

    return styles;
  }, [
    activeHighlightSquare,
    activeReviewedMove,
    boardTheme,
    displayedCheckedKing,
    displayedLastMove,
    isInteractionBlocked,
    isPlayerTurn,
    legalMovesForSelected,
    reviewMode,
  ]);

  const reviewEvalScore =
    reviewMode && !reviewRunning && reviewResult
      ? (reviewResult.positionScores[activePly] ?? null)
      : null;
  const reviewBestArrowUci =
    reviewMode && !reviewRunning && reviewResult && activePly >= 1
      ? (reviewResult.bestMoves[activePly - 1] ?? null)
      : null;
  const reviewArrows = useMemo(() => {
    const parsed = reviewBestArrowUci ? parseUciMove(reviewBestArrowUci) : null;
    if (!parsed) return [];
    return [
      {
        startSquare: parsed.from,
        endSquare: parsed.to,
        color: boardTheme.bestMoveArrowColor,
      },
    ];
  }, [boardTheme.bestMoveArrowColor, reviewBestArrowUci]);

  const inActiveChessMatch =
    Boolean(matchConfig) && !onlinePendingRoom && !isGameEnded && !reviewMode && !savedGame;
  useSuppressThemeMusic(inActiveChessMatch);

  if (onlinePendingRoom) {
    return (
      <OnlineRoomLobby
        roomCode={onlinePendingRoom.roomCode}
        timeControlId={onlinePendingRoom.timeControlId}
        snapshot={onlineSnapshot}
        profile={profile}
        connectionStatus={onlineConnStatus}
        errorMessage={onlineError}
        activeNotice={onlineNotice}
        chatOpen={chatOpen}
        messages={chatMessages}
        unreadChat={unreadChat}
        onToggleChat={handleToggleChat}
        onSendChat={handleSendChat}
        onStartMatch={handleStartOnlineMatch}
        onSwapSpectator={handleSwapSpectator}
        onLeaveRoom={returnToSetup}
      />
    );
  }

  if (savedGame && !matchConfig) {
    return null;
  }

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
        initialTimeControlId={draftTimeControlId}
        boardTheme={boardThemeId}
        onBoardThemeChange={handleBoardThemeChange}
        onlineError={onlineError}
        initialOnlineJoinCode={initialOnlineJoinCode}
        onCreateOnlineRoom={handleCreateOnlineRoom}
        onJoinOnlineRoom={handleJoinOnlineRoom}
        onStartGame={handleStartGame}
        onBackHome={onBackHome}
        onOpenProfile={onOpenProfile}
        onOpenSavedChessGame={onOpenSavedChessGame}
      />
    );
  }

  const activeName = activeTurn === 'w' ? whiteName : blackName;
  const isComputerThinkingNow = isComputerGame && !isPlayerTurn && !isGameEnded && aiThinking;
  const turnBannerText = gameOver
    ? gameOver.winner
      ? `${getResultHeadline(gameOver)} · ${gameOver.subtitle}`
      : `Draw · ${gameOver.subtitle}`
    : isComputerThinkingNow
      ? `${activeName} · Thinking...`
      : game.isCheck()
        ? `${activeName}'s turn · Check`
        : `${activeName}'s turn`;

  const renderCard = (color: Color) => {
    const isWhite = color === 'w';
    const isLocalOwner = !isOnlineSpectator && color === playerSide;
    const isComputerSeat = isComputerGame && !isLocalOwner;
    const isActive = !isGameEnded && activeTurn === color;
    const capturedPieces = isWhite
      ? displayedCaptured.capturedByWhite
      : displayedCaptured.capturedByBlack;
    const materialAdvantage = isWhite
      ? displayedCaptured.whiteAdvantage
      : displayedCaptured.blackAdvantage;
    const clockActive =
      isTimedGame && !isGameEnded && !isPausedByDialog && historyLength >= 1 && isActive;

    const isDisconnectedSeat = Boolean(
      isOnlineGame &&
        onlineSnapshot &&
        !isLocalOwner &&
        onlineSnapshot.seats[color] &&
        !onlineSnapshot.seats[color]?.connected,
    );

    const seatInfo = isOnlineGame && onlineSnapshot ? onlineSnapshot.seats[color] : null;
    const opponentAvatarId = !isLocalOwner ? seatInfo?.avatarId : undefined;
    const opponentAvatarUrl =
      !isLocalOwner && seatInfo?.avatarUrl?.startsWith('data:image/jpeg;base64,')
        ? seatInfo.avatarUrl
        : undefined;

    return (
      <ChessPlayerCard
        color={color}
        name={isWhite ? whiteName : blackName}
        isLocalOwner={isLocalOwner}
        isActive={isActive}
        isThinking={isActive && isComputerSeat && aiThinking}
        isInCheck={isActive && !isReviewingHistory && game.isCheck()}
        isWinner={gameOver?.winner === color}
        rotateCard={isFaceToFaceActive && color === topColor}
        profile={profile}
        capturedPieces={capturedPieces}
        materialAdvantage={materialAdvantage}
        isTimed={isTimedGame}
        remainingMs={isWhite ? clockDisplay.w : clockDisplay.b}
        clockActive={clockActive}
        isDisconnected={isDisconnectedSeat}
        opponentAvatarId={opponentAvatarId}
        opponentAvatarUrl={opponentAvatarUrl}
      />
    );
  };

  const rotatePromotion = Boolean(
    isFaceToFaceActive && pendingPromotion && pendingPromotion.color === topColor,
  );
  const resigningColor: Color = isComputerGame || isOnlineGame ? playerSide : activeTurn;
  const resigningName = resigningColor === 'w' ? whiteName : blackName;
  const drawOfferRecipient: Color = drawOfferFrom === 'w' ? 'b' : 'w';
  const shouldShowDrawOfferModal = Boolean(
    !isOnlineSpectator && drawOfferFrom && (!isOnlineGame || drawOfferFrom !== playerSide),
  );
  const onlineSentDrawOffer = Boolean(
    !isOnlineSpectator && isOnlineGame && drawOfferFrom === playerSide,
  );
  const onlineSelfRematchAccepted = Boolean(
    !isOnlineSpectator && isOnlineGame && onlineSnapshot?.rematchAccepted.includes(playerSide),
  );
  const onlineOpponentRematchAccepted = Boolean(
    !isOnlineSpectator &&
      isOnlineGame &&
      onlineSnapshot?.rematchAccepted.includes(playerSide === 'w' ? 'b' : 'w'),
  );
  const onlineSpectators = isOnlineGame ? (onlineSnapshot?.spectators ?? []) : [];
  const rotateDrawOffer = Boolean(
    isFaceToFaceActive && drawOfferFrom && drawOfferRecipient === topColor,
  );
  const fullMovesPlayed = Math.ceil(historyLength / 2);
  const showResultModal = Boolean(
    gameOver && endingPhase === 'done' && !resultDismissed && !reviewMode,
  );

  return (
    <div className="ui-fade-enter chess-arena-landscape relative min-h-screen w-full ludo-arena-bg flex flex-col items-center justify-start lg:justify-center overflow-x-hidden px-3 lg:pl-24 lg:pr-6 xl:px-6 pt-2.5 pb-4 lg:py-4">
      <div className="chess-grid-landscape w-full max-w-[min(100%,520px)] lg:max-w-[1280px] flex flex-col justify-start lg:grid lg:grid-cols-[auto_340px] xl:grid-cols-[auto_380px] lg:grid-rows-[1fr_repeat(5,auto)_1fr] lg:items-center lg:justify-center gap-2 sm:gap-2.5 lg:gap-x-8 lg:gap-y-2.5">
        {/* Top controls: non-overlapping flex bar on mobile/landscape, corner-pinned on desktop */}
        <nav className="chess-nav-landscape w-full flex items-center justify-between gap-2 z-30 lg:contents">
          <button
            type="button"
            data-testid="chess-back-to-setup"
            onClick={handleBackToSetupClick}
            className="lg:absolute lg:top-4 lg:left-4 z-20 h-9 px-2.5 sm:px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>{savedGame ? 'Home' : 'Setup'}</span>
          </button>

          <div className="lg:absolute lg:top-4 lg:right-4 z-30 flex items-center gap-1.5 shrink-0">
            <BoardThemeMenuButton value={boardThemeId} onChange={handleBoardThemeChange} />

            <button
              type="button"
              data-testid="chess-mute-button"
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              onClick={handleToggleMute}
              className="w-9 h-9 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white flex items-center justify-center shadow-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-rose-300" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-300" />
              )}
            </button>
          </div>
        </nav>

        {/* Header: compact on mobile so board + both cards + clocks fit at 360x740 */}
        <header className="chess-header-landscape w-full flex flex-col items-center gap-1.5 pt-0.5 lg:pt-0 lg:col-start-2 lg:row-start-2">
          <div className="chess-brand-landscape h-8 lg:h-auto flex items-center justify-center">
            <button
              type="button"
              onClick={handleBackToSetupClick}
              aria-label="Back to Chess setup"
              className="cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 transition-opacity hover:opacity-90"
            >
              <span className="lg:hidden font-display font-bold text-lg text-white tracking-tight">
                PlayPal Chess
              </span>
              <span className="hidden lg:inline-flex">
                <PlayPalLogo size="md" />
              </span>
            </button>
          </div>

          <div className="w-full flex items-center justify-center gap-1.5">
            <div
              data-testid="chess-turn-banner"
              aria-live="polite"
              className={`px-3 py-1 rounded-xl border text-xs sm:text-sm font-semibold flex items-center gap-1.5 max-w-full ${
                !isGameEnded && game.isCheck()
                  ? 'bg-rose-600/90 border-rose-200/80 text-white'
                  : 'bg-[#062d61]/90 border-white/15 text-white'
              }`}
            >
              <span
                className={`inline-block w-2 h-2 rounded-full border shrink-0 ${
                  activeTurn === 'w'
                    ? 'bg-white border-slate-300'
                    : 'bg-slate-900 border-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">{turnBannerText}</span>
            </div>

            {gameOver && resultDismissed && (
              <button
                type="button"
                data-testid="chess-reopen-result"
                onClick={() => setResultDismissed(false)}
                className="h-7 px-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-xs inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>Result</span>
              </button>
            )}
          </div>

          {engineError && isComputerGame && (
            <div
              data-testid="chess-engine-error"
              role="alert"
              className="w-full rounded-xl bg-rose-950/90 border border-rose-300/70 px-3 py-1.5 flex items-center justify-between gap-2 text-xs text-rose-100"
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

          {isOnlineGame && (
            <div className="w-full flex flex-col gap-1">
              <div className="w-full flex items-center justify-center gap-1.5 flex-wrap">
                {isOnlineSpectator && (
                  <span
                    data-testid="chess-spectating-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-400/20 border border-sky-300/50 text-[11px] font-bold text-sky-200"
                  >
                    <Eye className="w-3 h-3 shrink-0" />
                    <span>Spectating</span>
                  </span>
                )}
                <button
                  type="button"
                  data-testid="chess-spectators-toggle"
                  onClick={() => setSpectatorsOpen((prev) => !prev)}
                  aria-expanded={spectatorsOpen}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#062d61]/90 hover:bg-[#0b4ca0] border border-white/15 text-[11px] font-semibold text-blue-100 max-w-full cursor-pointer transition-colors"
                >
                  <Eye className="w-3 h-3 text-sky-300 shrink-0" />
                  <span className="tabular-nums shrink-0">
                    Watching: {onlineSpectators.length}
                  </span>
                  {onlineSpectators.length > 0 && (
                    <span className="text-blue-200/80 truncate max-w-[160px]">
                      · {onlineSpectators.map((sp) => sp.name).join(', ')}
                    </span>
                  )}
                </button>
              </div>

              {spectatorsOpen && (
                <div
                  data-testid="chess-spectators-list"
                  className="ui-panel-enter w-full rounded-xl bg-[#052654]/95 border border-white/15 px-3 py-2 text-xs text-blue-100"
                >
                  {onlineSpectators.length === 0 ? (
                    <div className="text-center text-blue-200/65">No spectators watching</div>
                  ) : (
                    <div className="flex flex-wrap gap-x-3 gap-y-1.5 justify-center">
                      {onlineSpectators.map((sp) => (
                        <span
                          key={sp.id}
                          className="inline-flex items-center gap-1.5 font-medium"
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              sp.connected ? 'bg-emerald-400' : 'bg-amber-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate max-w-[140px]">{sp.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {isOnlineGame && onlineConnStatus === 'reconnecting' && (
            <div
              data-testid="chess-online-reconnecting"
              role="status"
              className="w-full rounded-xl bg-amber-500/25 border border-amber-300/70 px-3 py-1 flex items-center justify-center gap-1.5 text-xs font-semibold text-amber-100"
            >
              <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>Reconnecting…</span>
            </div>
          )}

          {isOnlineGame && disconnectCountdownSec !== null && !isGameEnded && (
            <div
              data-testid="chess-opponent-disconnected"
              role="status"
              className="w-full rounded-xl bg-amber-500/20 border border-amber-300/65 px-3 py-1 flex items-center justify-center gap-1.5 text-xs font-semibold text-amber-100 tabular-nums"
            >
              <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>Opponent disconnected · {disconnectCountdownSec}s</span>
            </div>
          )}

          {isOnlineGame && onlineError && (
            <div
              role="alert"
              className="w-full rounded-xl bg-rose-950/90 border border-rose-300/70 px-3 py-1 text-center text-xs text-rose-100"
            >
              {onlineError}
            </div>
          )}
        </header>

        {/* Top Player Card */}
        <div className="chess-top-card-landscape w-full lg:col-start-2 lg:row-start-3">
          {renderCard(topColor)}
        </div>

        {/* Chessboard (+ Evaluation Bar during review) */}
        <main className="chess-board-col-landscape w-full lg:col-start-1 lg:row-start-1 lg:row-end-8 flex items-center justify-center">
          <div
            className={`w-full flex items-stretch justify-center ${
              reviewMode ? 'gap-1.5 sm:gap-2 lg:w-auto' : 'lg:w-auto'
            }`}
          >
            {reviewMode && <EvalBar score={reviewEvalScore} orientation={orientation} />}
            <div
              data-testid="chess-board-container"
              data-board-theme={boardTheme.id}
              className={`chess-board-landscape relative aspect-square rounded-xl ${boardTheme.frameClassName} ${
                reviewMode
                  ? 'flex-1 min-w-0 lg:flex-none lg:w-[min(calc(100vh-56px),calc(100vw-516px),800px)]'
                  : 'w-full lg:w-[min(calc(100vh-56px),calc(100vw-480px),800px)]'
              }`}
            >
              <div className="w-full h-full rounded-[7px] overflow-hidden">
                <Chessboard
                  options={{
                    id: 'playpal-chess-board',
                    position: displayedFen,
                    boardOrientation: orientation,
                    pieces: boardPieces,
                    squareRenderer,
                    arrows: reviewArrows,
                    allowDragging: isPlayerTurn && !isInteractionBlocked,
                    dragActivationDistance: 4,
                    showNotation: true,
                    showAnimations: false,
                    animationDurationInMs: 0,
                    lightSquareStyle: getSquareStyleForTheme(boardTheme, true),
                    darkSquareStyle: getSquareStyleForTheme(boardTheme, false),
                    lightSquareNotationStyle: {
                      color: boardTheme.lightNotationColor,
                      fontWeight: 700,
                    },
                    darkSquareNotationStyle: {
                      color: boardTheme.darkNotationColor,
                      fontWeight: 700,
                    },
                    dropSquareStyle: {
                      boxShadow: `inset 0 0 0 3px ${boardTheme.dropRingColor}`,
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

              <ChessJumpOverlay animations={activeAnimations} orientation={orientation} />

              {reviewMode && activeReviewedMove && displayedLastMove && (() => {
                const landingAnim = activeAnimations.find(
                  (a) => a.to === displayedLastMove.to,
                );
                const badgeDelayMs = landingAnim
                  ? Math.round(landingAnim.durationMs * 0.85)
                  : 0;
                return (
                  <ReviewMoveBadgeOverlay
                    ply={activeReviewedMove.ply}
                    square={displayedLastMove.to}
                    label={activeReviewedMove.label}
                    orientation={orientation}
                    delayMs={badgeDelayMs}
                  />
                );
              })()}
            </div>
          </div>
        </main>

        {/* Bottom Player Card */}
        <div className="chess-bottom-card-landscape w-full lg:col-start-2 lg:row-start-4">
          {renderCard(bottomColor)}
        </div>

        {reviewMode ? (
          <div className="chess-movelist-landscape w-full lg:col-start-2 lg:row-start-5 lg:row-end-7">
            <ReviewPanel
              whiteName={whiteName}
              blackName={blackName}
              sanHistory={sanHistory}
              activePly={activePly}
              running={reviewRunning}
              progressDone={reviewProgress.done}
              progressTotal={reviewProgress.total}
              error={reviewError}
              result={reviewResult}
              onSelectPly={handleSelectPly}
              onCancelAnalysis={cancelReviewAnalysis}
              onRetryAnalysis={() => {
                void runReviewAnalysis();
              }}
              onExitReview={handleExitReview}
            />
          </div>
        ) : (
          <>
            {/* Action Buttons */}
            <div className="chess-actions-landscape w-full flex flex-col gap-1.5 lg:col-start-2 lg:row-start-5">
              {isOnlineGame ? (
                <>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="chess-flip-button"
                      onClick={() => {
                        clearMoveTimersAndAnimations();
                        setOrientation((prev) => (prev === 'white' ? 'black' : 'white'));
                      }}
                      className="h-9 sm:h-10 rounded-xl bg-[#083875]/95 hover:bg-[#0b4ca0] border border-white/25 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1 shadow-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      <span>Flip</span>
                    </button>

                    <ChessChatToggleButton
                      open={chatOpen}
                      unreadCount={unreadChat}
                      onClick={handleToggleChat}
                    />
                  </div>

                  {!isOnlineSpectator ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        data-testid="chess-offer-draw-button"
                        disabled={
                          isGameEnded || historyLength < 1 || Boolean(drawOfferFrom)
                        }
                        onClick={() => onlineClientRef.current?.sendOfferDraw()}
                        className="h-9 rounded-xl bg-[#083875]/95 hover:bg-[#0b4ca0] disabled:opacity-40 disabled:cursor-not-allowed border border-white/25 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Handshake className="w-3.5 h-3.5 shrink-0" />
                        <span>{onlineSentDrawOffer ? 'Draw offered' : 'Offer draw'}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="chess-resign-button"
                        disabled={isGameEnded}
                        onClick={() => setConfirmResignOpen(true)}
                        className="h-9 rounded-xl bg-rose-900/80 hover:bg-rose-800 disabled:opacity-40 disabled:cursor-not-allowed border border-rose-300/40 text-rose-100 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Flag className="w-3.5 h-3.5 shrink-0" />
                        <span>Resign</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid="chess-spectator-leave-button"
                      onClick={returnToSetup}
                      className="h-9 rounded-xl bg-[#083875]/95 hover:bg-[#0b4ca0] border border-white/25 text-blue-100 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                      <span>Leave Room</span>
                    </button>
                  )}
                </>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      data-testid="chess-undo-button"
                      onClick={handleUndo}
                      disabled={!canUndo}
                      className="h-9 sm:h-10 rounded-xl bg-[#083875]/95 hover:bg-[#0b4ca0] disabled:opacity-40 disabled:cursor-not-allowed border border-white/25 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1 shadow-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Undo2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      <span>Undo</span>
                    </button>

                    <button
                      type="button"
                      data-testid="chess-flip-button"
                      onClick={() => {
                        clearMoveTimersAndAnimations();
                        setOrientation((prev) => (prev === 'white' ? 'black' : 'white'));
                      }}
                      className="h-9 sm:h-10 rounded-xl bg-[#083875]/95 hover:bg-[#0b4ca0] border border-white/25 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1 shadow-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      <span>Flip</span>
                    </button>

                    <button
                      type="button"
                      data-testid="chess-new-game-button"
                      onClick={handleNewGame}
                      className="h-9 sm:h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1 shadow-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      <span>New game</span>
                    </button>
                  </div>

                  <div className={`grid gap-1.5 ${isComputerGame ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {!isComputerGame && (
                      <button
                        type="button"
                        data-testid="chess-offer-draw-button"
                        disabled={isGameEnded || isPausedByDialog || historyLength < 1}
                        onClick={() => setDrawOfferFrom(activeTurn)}
                        className="h-9 rounded-xl bg-[#083875]/95 hover:bg-[#0b4ca0] disabled:opacity-40 disabled:cursor-not-allowed border border-white/25 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Handshake className="w-3.5 h-3.5 shrink-0" />
                        <span>Offer draw</span>
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid="chess-resign-button"
                      disabled={isGameEnded || isPausedByDialog}
                      onClick={() => setConfirmResignOpen(true)}
                      className="h-9 rounded-xl bg-rose-900/80 hover:bg-rose-800 disabled:opacity-40 disabled:cursor-not-allowed border border-rose-300/40 text-rose-100 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Flag className="w-3.5 h-3.5 shrink-0" />
                      <span>Resign</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Inline Chat (below board & clocks on 360px mobile) + Move List */}
            <div className="chess-movelist-landscape w-full flex flex-col gap-2 lg:col-start-2 lg:row-start-6">
              {isOnlineGame && (
                <ChessChatPanel
                  open={chatOpen}
                  onClose={() => setChatOpen(false)}
                  messages={chatMessages}
                  onSend={handleSendChat}
                />
              )}
              <MoveList
                sanHistory={sanHistory}
                activePly={activePly}
                isReviewing={isReviewingHistory}
                onSelectPly={handleSelectPly}
              />
            </div>
          </>
        )}
      </div>

      {/* Modals */}
      {confirmBackOpen && (
        <ConfirmLeaveModal
          onCancel={() => setConfirmBackOpen(false)}
          onConfirm={returnToSetup}
        />
      )}

      {confirmResignOpen && (
        <ConfirmResignModal
          playerName={resigningName}
          onCancel={() => setConfirmResignOpen(false)}
          onConfirm={handleConfirmResign}
        />
      )}

      {shouldShowDrawOfferModal && drawOfferFrom && (
        <DrawOfferModal
          offererName={drawOfferFrom === 'w' ? whiteName : blackName}
          recipientName={drawOfferRecipient === 'w' ? whiteName : blackName}
          rotated={rotateDrawOffer}
          onAccept={handleAcceptDraw}
          onDecline={handleDeclineDraw}
        />
      )}

      {pendingPromotion && (
        <PromotionModal
          color={pendingPromotion.color}
          rotated={rotatePromotion}
          onChoose={(piece) => tryCommitMove(pendingPromotion.from, pendingPromotion.to, piece)}
          onCancel={() => {
            setPendingPromotion(null);
            setSelectedSquare(null);
            setDragSquare(null);
          }}
        />
      )}

      {showResultModal && gameOver && (
        <ChessResultModal
          gameOver={gameOver}
          variant={getResultVariant(gameOver)}
          headline={getResultHeadline(gameOver)}
          fullMovesPlayed={fullMovesPlayed}
          durationMs={gameDurationMs}
          piecesCaptured={liveCaptured.totalCaptures}
          canReviewGame={isGameEnded && historyLength > 0}
          isSpectator={isOnlineSpectator}
          setupLabel={isOnlineSpectator ? 'Leave' : 'Setup'}
          rematchLabel={
            onlineSelfRematchAccepted
              ? 'Waiting…'
              : onlineOpponentRematchAccepted
                ? 'Accept rematch'
                : 'Rematch'
          }
          rematchDisabled={onlineSelfRematchAccepted}
          onReviewGame={() => {
            void runReviewAnalysis();
          }}
          onRematch={handleRematch}
          onNewGame={handleNewGame}
          onViewBoard={() => setResultDismissed(true)}
          onSetup={returnToSetup}
          onHome={onBackHome}
        />
      )}

      {/* Non-blocking fixed bottom toast so notices never shift board, clocks, or buttons */}
      {isOnlineGame && onlineNotice && (
        <div
          key={onlineNotice.id}
          data-testid="chess-online-notice"
          role="status"
          aria-live="polite"
          className="ui-toast-enter pointer-events-none fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-max max-w-[calc(100vw-24px)] rounded-xl bg-[#052654]/95 border border-sky-300/70 px-3.5 py-2 text-center text-xs font-semibold text-sky-100 shadow-lg backdrop-blur-sm"
        >
          {onlineNotice.text}
        </div>
      )}
    </div>
  );
}
