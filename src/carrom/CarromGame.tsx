import {
  ArrowLeft,
  Crown,
  Eye,
  Home,
  RotateCcw,
  Trophy,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { useSuppressThemeMusic } from '../audio/themeMusic';
import { ProfileButton } from '../components/ProfileButton';
import { ReconnectingBanner } from '../components/ReconnectingBanner';
import type { UserProfile } from '../profile/profileStore';
import { carromAudio } from './carromAudio';
import { chooseCarromAiShot } from './carromAI';
import { CarromBoard } from './CarromBoard';
import { CarromChatPanel } from './CarromChat';
import { CarromHub } from './CarromHub';
import { CarromSettingsTray } from './CarromSettingsTray';
import { CarromStrikerSlider } from './CarromStrikerSlider';
import {
  createStrikerPiece,
  findNearestValidStrikerX,
  getBaselineY,
  launchStriker,
  stepCarromPhysics,
} from './carromPhysics';
import {
  applyTowerFoulChoice,
  applyTowerTossChoice,
  callTowerCoinToss,
  computeScoreBreakdown,
  createNewCarromGame,
  getRemainingCoins,
  resolveShotOutcome,
} from './carromRules';
import { recordCarromGame } from './carromStats';
import {
  loadCarromTheme,
  saveCarromTheme,
  type CarromBoardThemeId,
} from './carromThemes';
import {
  BOARD_CENTER,
  COINS_PER_PLAYER,
  FIXED_DT,
  POCKETS,
  type CarromAiDifficulty,
  type CarromConfig,
  type CarromGameMode,
  type CarromGameState,
  type CarromMatchMode,
  type CarromPiece,
  type CarromSideChoice,
  type CarromTurnPhase,
  type CoinFace,
  type PlayerSide,
  type PocketingAnimation,
  type TowerFoulChoice,
  type TowerTossSupplyChoice,
} from './carromTypes';
import { OnlineCarromLobby } from './OnlineCarromLobby';
import { TOSS_FLIP_DURATION_MS, TowerCoinTossModal } from './TowerCoinTossModal';
import {
  CARROM_AVATAR_URL_PREFIX,
  sanitizeCarromRoomCode,
  type CarromOnlineRoomSnapshot,
  type CarromOnlineShotEvent,
  type CarromOnlineStrikerPreview,
} from './onlineProtocol';
import { useOnlineCarromRoom } from './useOnlineCarromRoom';

interface CarromGameProps {
  profile: UserProfile | null;
  initialOnlineRoomCode?: string;
  initialOnlineMode?: 'create' | 'join';
  onRoomUnavailable?: (message: string) => void;
  onBackHome: () => void;
  onOpenProfile: () => void;
}

function clonePiece(p: CarromPiece): CarromPiece {
  return {
    ...p,
    ...(p.stackIndex !== undefined ? { stackIndex: p.stackIndex } : {}),
    ...(p.z !== undefined ? { z: p.z } : {}),
    ...(p.vz !== undefined ? { vz: p.vz } : {}),
    ...(p.tilt !== undefined ? { tilt: p.tilt } : {}),
    ...(p.vtilt !== undefined ? { vtilt: p.vtilt } : {}),
  };
}

function cloneGameState(gs: CarromGameState): CarromGameState {
  return {
    ...gs,
    config: { ...gs.config },
    pieces: gs.pieces.map(clonePiece),
    pottedThisShot: [...gs.pottedThisShot],
    pottedCounts: { ...gs.pottedCounts },
    ...(gs.playerPotted
      ? {
          playerPotted: {
            white: { ...gs.playerPotted.white },
            black: { ...gs.playerPotted.black },
          },
        }
      : {}),
    ...(gs.pendingPenalty !== undefined
      ? {
          pendingPenalty: gs.pendingPenalty ? { ...gs.pendingPenalty } : null,
        }
      : {}),
    ...(gs.pendingToss !== undefined
      ? {
          pendingToss: gs.pendingToss
            ? {
                ...gs.pendingToss,
                missing: [...gs.pendingToss.missing],
                calls: { ...gs.pendingToss.calls },
              }
            : null,
        }
      : {}),
    ...(gs.extraTurns
      ? {
          extraTurns: { ...gs.extraTurns },
        }
      : {}),
    ...(gs.queenCoverProgress !== undefined
      ? {
          queenCoverProgress: gs.queenCoverProgress ? { ...gs.queenCoverProgress } : null,
        }
      : {}),
    result: gs.result
      ? {
          ...gs.result,
          scores: { ...gs.result.scores },
        }
      : null,
  };
}

const MAX_FRAME_DT = 0.05;
const POCKET_ANIM_DURATION_SEC = 0.24;
const AI_THINK_DELAY_MS = 180;
const AI_SLIDE_DURATION_MS = 350;
const AI_AIM_PREVIEW_MS = 450;

function makeCarromMatchId(): string {
  return `local:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
}

function ensureAimingStriker(g: CarromGameState): CarromPiece {
  const existing = g.pieces.find((p) => p.kind === 'striker');
  if (existing && Number.isFinite(existing.x) && Number.isFinite(existing.y)) {
    return existing;
  }
  // Remove any corrupted striker entry before respawning on the active baseline
  g.pieces = g.pieces.filter((p) => p.kind !== 'striker');
  const by = getBaselineY(g.currentTurn);
  const preferredX = Number.isFinite(g.strikerX) ? g.strikerX : BOARD_CENTER;
  const sx = findNearestValidStrikerX(g.pieces, preferredX, by);
  const fresh = createStrikerPiece(sx, g.currentTurn);
  g.strikerX = sx;
  g.pieces.push(fresh);
  return fresh;
}

function PlayerStrip({
  name,
  side,
  remaining,
  score,
  isActive,
  isThinking = false,
  hasQueen,
  queenPending,
  queenBonusPoints = 3,
  queenCoverLabel = 'Cover Q',
  isTowerMode = false,
  towerPotted,
  bonusTurns = 0,
  avatarId,
  avatarUrl,
  offline = false,
}: {
  name: string;
  side: PlayerSide;
  remaining: number;
  score: number;
  isActive: boolean;
  isThinking?: boolean;
  hasQueen: boolean;
  queenPending: boolean;
  queenBonusPoints?: number;
  queenCoverLabel?: string;
  isTowerMode?: boolean;
  towerPotted?: { white: number; black: number };
  bonusTurns?: number;
  avatarId?: string;
  avatarUrl?: string;
  offline?: boolean;
}) {
  return (
    <div
      data-testid={`carrom-player-${side}`}
      className={`w-full max-w-[540px] h-11 sm:h-12 px-2.5 sm:px-3 rounded-xl flex items-center justify-between gap-2 transition-all duration-200 ${
        isActive
          ? 'bg-[#084692] border-2 border-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.3)]'
          : 'bg-[#052654]/92 border border-white/15'
      }`}
    >
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
        {avatarId || avatarUrl ? (
          <div className="relative w-7 h-7 rounded-lg overflow-hidden bg-slate-100 border border-white/80 shrink-0">
            <PlayerAvatar
              avatarId={(avatarId ?? 'explorer') as UserProfile['avatarId']}
              imageUrl={avatarUrl?.startsWith(CARROM_AVATAR_URL_PREFIX) ? avatarUrl : undefined}
              name={name}
            />
          </div>
        ) : null}
        <span
          className={`w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full border-2 shrink-0 ${
            side === 'white'
              ? 'bg-[#f6ecd2] border-amber-800/70'
              : 'bg-[#2a211b] border-amber-200/60'
          }`}
          aria-hidden="true"
        />
        <span className="font-display text-xs sm:text-sm font-bold text-white truncate">{name}</span>
        {offline && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500/25 border border-amber-300/60 text-[10px] font-bold text-amber-200 shrink-0">
            Offline
          </span>
        )}
        {hasQueen && (
          <span
            title={`Queen covered (+${queenBonusPoints})`}
            className="inline-flex items-center gap-0.5 text-[11px] font-bold text-rose-300 shrink-0"
          >
            <Crown className="w-3.5 h-3.5 fill-rose-400/30" />
            <span>+{queenBonusPoints}</span>
          </span>
        )}
        {queenPending && !hasQueen && (
          <span className="text-[10px] sm:text-[11px] font-bold text-amber-300 shrink-0">{queenCoverLabel}</span>
        )}
        {bonusTurns > 0 && (
          <span
            data-testid={`carrom-bonus-turns-${side}`}
            title="Opponent fouled without 10 pts — bonus turn banked"
            className="px-1.5 py-0.5 rounded bg-emerald-500/25 border border-emerald-300/60 text-[10px] font-bold text-emerald-200 shrink-0 tabular-nums"
          >
            +{bonusTurns} turn
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0 tabular-nums text-xs">
        {isTowerMode ? (
          <div
            data-testid={`carrom-tower-tracker-${side}`}
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slate-950/45 border border-white/15"
            aria-label={`${towerPotted?.white ?? 0} white coins, ${towerPotted?.black ?? 0} black coins`}
          >
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#f6ecd2]">
              <span
                className="w-2.5 h-2.5 rounded-full bg-[#f6ecd2] border border-amber-800/80 inline-block shrink-0"
                aria-hidden="true"
              />
              {towerPotted?.white ?? 0}
            </span>
            <span className="w-px h-3 bg-white/15" aria-hidden="true" />
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-200">
              <span
                className="w-2.5 h-2.5 rounded-full bg-[#2a211b] border border-amber-200/75 inline-block shrink-0"
                aria-hidden="true"
              />
              {towerPotted?.black ?? 0}
            </span>
          </div>
        ) : (
          <span className="text-blue-100/80">{`${remaining}/${COINS_PER_PLAYER} left`}</span>
        )}
        <span className="font-display text-sm font-bold text-amber-300">
          {score} {score === 1 ? 'pt' : 'pts'}
        </span>
        {isThinking ? (
          <span
            data-testid={`carrom-thinking-${side}`}
            className="text-[11px] font-semibold text-amber-300 animate-pulse"
          >
            Thinking...
          </span>
        ) : (
          isActive && (
            <span className="hidden sm:inline text-[11px] font-semibold text-emerald-300">
              Turn
            </span>
          )
        )}
      </div>
    </div>
  );
}

export function CarromGame({
  profile,
  initialOnlineRoomCode,
  initialOnlineMode = 'join',
  onRoomUnavailable,
  onBackHome,
  onOpenProfile,
}: CarromGameProps) {
  const [screen, setScreen] = useState<'hub' | 'playing'>('hub');
  const [gameMode, setGameMode] = useState<CarromGameMode>('local');
  const [whiteName, setWhiteName] = useState(profile?.name?.trim().slice(0, 18) || 'Player 1');
  const [blackName, setBlackName] = useState('Player 2');
  const [matchMode, setMatchMode] = useState<CarromMatchMode>('classic');
  const [aiDifficulty, setAiDifficulty] = useState<CarromAiDifficulty>('club');
  const [sideChoice, setSideChoice] = useState<CarromSideChoice>('white');
  const [flipped, setFlipped] = useState(false);
  const [muted, setMuted] = useState(() => carromAudio.isMuted());
  const [confirmAction, setConfirmAction] = useState<'setup' | 'new_game' | 'home' | 'resign' | 'leave_online' | null>(null);
  const [boardSizePx, setBoardSizePx] = useState(340);
  const [boardTheme, setBoardTheme] = useState<CarromBoardThemeId>(() => loadCarromTheme());

  const handleChangeTheme = useCallback((nextTheme: CarromBoardThemeId) => {
    setBoardTheme(nextTheme);
    saveCarromTheme(nextTheme);
  }, []);

  const defaultConfig: CarromConfig = {
    mode: matchMode,
    gameMode,
    aiSide: null,
    aiDifficulty,
    whiteName,
    blackName,
  };
  const gameRef = useRef<CarromGameState>(createNewCarromGame(defaultConfig));
  const pocketAnimsRef = useRef<PocketingAnimation[]>([]);
  const aiRunTokenRef = useRef(0);
  const aiTimeoutRef = useRef<number | null>(null);
  const aiRafRef = useRef<number | null>(null);
  const pendingAuthStateRef = useRef<CarromOnlineRoomSnapshot | null>(null);
  const lastAnimatedShotSeqRef = useRef(0);
  const onlineGameNumberRef = useRef(0);
  const autoEnteredOnlineRef = useRef(false);
  const matchIdRef = useRef<string>(makeCarromMatchId());

  const [renderVersion, setRenderVersion] = useState(0);
  const [turnPhase, setTurnPhase] = useState<CarromTurnPhase>('aiming');
  const [currentTurn, setCurrentTurn] = useState<PlayerSide>('white');
  const [shotCount, setShotCount] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<CarromGameState['statusTone']>('neutral');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiAimPreview, setAiAimPreview] = useState<{ angleRad: number; power: number } | null>(null);
  const [remoteAimPreview, setRemoteAimPreview] = useState<{ angleRad: number; power: number } | null>(null);
  const remoteStrikerTargetXRef = useRef<number | null>(null);
  const previewSendTimerRef = useRef<number | null>(null);
  const lastPreviewSendAtRef = useRef(0);
  const pendingPreviewRef = useRef<{ strikerX: number; aim: { angleRad: number; power: number } | null } | null>(null);
  const onlineSendStrikerPreviewRef = useRef<
    (strikerX: number, aim?: { angleRad: number; power: number } | null) => boolean
  >(() => false);

  const stageRef = useRef<HTMLElement | null>(null);
  const boardDrawRef = useRef<(() => void) | null>(null);
  const registerBoardDraw = useCallback((draw: (() => void) | null) => {
    boardDrawRef.current = draw;
  }, []);

  const cancelPendingAi = useCallback(() => {
    aiRunTokenRef.current += 1;
    if (aiTimeoutRef.current !== null) {
      window.clearTimeout(aiTimeoutRef.current);
      aiTimeoutRef.current = null;
    }
    if (aiRafRef.current !== null) {
      window.cancelAnimationFrame(aiRafRef.current);
      aiRafRef.current = null;
    }
    setAiBusy(false);
    setAiAimPreview(null);
  }, []);

  // Sync HUD React state from the mutable physics ref cleanly
  const syncHudFromState = useCallback(() => {
    const g = gameRef.current;
    setTurnPhase(g.turnPhase);
    setCurrentTurn(g.currentTurn);
    setShotCount(g.shotCount);
    setStatusMessage(g.statusMessage);
    setStatusTone(g.statusTone);
    setRenderVersion((v) => v + 1);
  }, []);

  const handleOnlineSnapshotSync = useCallback(
    (snap: CarromOnlineRoomSnapshot) => {
      if (snap.status === 'waiting') {
        pendingAuthStateRef.current = null;
        pocketAnimsRef.current = [];
        onlineGameNumberRef.current = 0;
        lastAnimatedShotSeqRef.current = 0;
        return;
      }

      const isNewMatch = onlineGameNumberRef.current !== snap.gameNumber;
      const isForceFinished = snap.status === 'finished' && snap.gameOver?.reason !== 'cleared' && snap.gameOver?.reason !== 'points';

      // Avoid interrupting an active shot rollout unless a new match started or someone resigned/disconnected
      if (pendingAuthStateRef.current && !isNewMatch && !isForceFinished) {
        pendingAuthStateRef.current = snap;
        return;
      }

      if (isNewMatch) {
        onlineGameNumberRef.current = snap.gameNumber;
        lastAnimatedShotSeqRef.current = snap.lastShot?.seq ?? 0;
        setFlipped(snap.yourSide === 'black');
      }

      pendingAuthStateRef.current = null;
      remoteStrikerTargetXRef.current = null;
      setRemoteAimPreview(null);
      pocketAnimsRef.current = [];
      gameRef.current = cloneGameState(snap.gameState);
      setScreen('playing');
      syncHudFromState();
    },
    [syncHudFromState],
  );

  const handleOnlineStrikerPreview = useCallback((preview: CarromOnlineStrikerPreview) => {
    const g = gameRef.current;
    if (pendingAuthStateRef.current || g.turnPhase !== 'aiming' || g.currentTurn !== preview.side) {
      return;
    }
    remoteStrikerTargetXRef.current = preview.strikerX;
    if (preview.aiming && preview.angleRad !== null && preview.power !== null) {
      setRemoteAimPreview({ angleRad: preview.angleRad, power: preview.power });
    } else {
      setRemoteAimPreview(null);
    }
    setRenderVersion((v) => v + 1);
  }, []);

  const handleOnlineShotEvent = useCallback(
    (shot: CarromOnlineShotEvent, snap: CarromOnlineRoomSnapshot) => {
      if (lastAnimatedShotSeqRef.current >= shot.seq) {
        pendingAuthStateRef.current = snap;
        return;
      }
      lastAnimatedShotSeqRef.current = shot.seq;
      pendingAuthStateRef.current = snap;
      if (onlineGameNumberRef.current !== snap.gameNumber) {
        onlineGameNumberRef.current = snap.gameNumber;
        setFlipped(snap.yourSide === 'black');
      }

      const striker = createStrikerPiece(shot.strikerX, shot.shooterSide);
      const launched = launchStriker(
        striker,
        Math.cos(shot.angleRad),
        Math.sin(shot.angleRad),
        shot.power,
      );
      if (!launched) {
        pendingAuthStateRef.current = null;
        gameRef.current = cloneGameState(snap.gameState);
        setScreen('playing');
        syncHudFromState();
        return;
      }

      const nextState = cloneGameState(snap.gameState);
      nextState.pieces = [...shot.prePieces.map(clonePiece), striker];
      nextState.currentTurn = shot.shooterSide;
      nextState.strikerX = shot.strikerX;
      nextState.turnPhase = 'moving';
      nextState.pottedThisShot = [];
      nextState.statusMessage = null;
      nextState.result = null;
      gameRef.current = nextState;
      remoteStrikerTargetXRef.current = null;
      setRemoteAimPreview(null);
      pocketAnimsRef.current = [];
      setScreen('playing');
      carromAudio.playCoinHit(Math.min(1, 0.35 + shot.power * 0.65));
      syncHudFromState();
    },
    [syncHudFromState],
  );

  const handleOnlineFatalExit = useCallback(
    (message: string) => {
      pendingAuthStateRef.current = null;
      setScreen('hub');
      if (onRoomUnavailable) {
        onRoomUnavailable(message);
      } else {
        onBackHome();
      }
    },
    [onBackHome, onRoomUnavailable],
  );

  const online = useOnlineCarromRoom({
    profile,
    delegateFatalRedirect: Boolean(onRoomUnavailable),
    onShotEvent: handleOnlineShotEvent,
    onStrikerPreview: handleOnlineStrikerPreview,
    onSnapshotSync: handleOnlineSnapshotSync,
    onFatalExit: handleOnlineFatalExit,
  });

  const {
    snapshot: onlineSnapshot,
    sendStrikerPreview: onlineSendStrikerPreview,
    sendShoot: onlineSendShoot,
    sendFoulReturn: onlineSendFoulReturn,
    sendTossCall: onlineSendTossCall,
    sendTossChoose: onlineSendTossChoose,
    enterRoom: onlineEnterRoom,
  } = online;
  onlineSendStrikerPreviewRef.current = onlineSendStrikerPreview;

  const cancelPendingPreviewSend = useCallback(() => {
    if (previewSendTimerRef.current !== null) {
      window.clearTimeout(previewSendTimerRef.current);
      previewSendTimerRef.current = null;
    }
    pendingPreviewRef.current = null;
  }, []);

  useEffect(() => cancelPendingPreviewSend, [cancelPendingPreviewSend]);

  const queueStrikerPreview = useCallback(
    (strikerX: number, aim: { angleRad: number; power: number } | null, immediate = false) => {
      const PREVIEW_INTERVAL_MS = 90;
      const now = performance.now();
      const sendNow = () => {
        lastPreviewSendAtRef.current = performance.now();
        pendingPreviewRef.current = null;
        if (previewSendTimerRef.current !== null) {
          window.clearTimeout(previewSendTimerRef.current);
          previewSendTimerRef.current = null;
        }
        onlineSendStrikerPreviewRef.current(strikerX, aim);
      };

      if (immediate || now - lastPreviewSendAtRef.current >= PREVIEW_INTERVAL_MS) {
        sendNow();
        return;
      }

      pendingPreviewRef.current = { strikerX, aim };
      if (previewSendTimerRef.current === null) {
        const waitMs = Math.max(8, PREVIEW_INTERVAL_MS - (now - lastPreviewSendAtRef.current));
        previewSendTimerRef.current = window.setTimeout(() => {
          previewSendTimerRef.current = null;
          const pending = pendingPreviewRef.current;
          if (!pending) return;
          pendingPreviewRef.current = null;
          lastPreviewSendAtRef.current = performance.now();
          onlineSendStrikerPreviewRef.current(pending.strikerX, pending.aim);
        }, waitMs);
      }
    },
    [],
  );

  const isOnlineSession = Boolean(online.activeRoom);
  const isOnlineSpectator = Boolean(
    onlineSnapshot && (onlineSnapshot.yourRole === 'spectator' || onlineSnapshot.yourSide === null),
  );

  // Auto-join invite link (/carrom?room=CODE) passed from App.tsx
  useEffect(() => {
    if (autoEnteredOnlineRef.current) return;
    const clean = sanitizeCarromRoomCode(initialOnlineRoomCode);
    if (!clean) return;
    autoEnteredOnlineRef.current = true;
    onlineEnterRoom({
      roomCode: clean,
      mode: initialOnlineMode,
      matchMode,
      playerName: profile?.name?.trim().slice(0, 18) || 'Player',
    });
  }, [initialOnlineMode, initialOnlineRoomCode, matchMode, onlineEnterRoom, profile]);

  const startMatch = useCallback(
    (config: CarromConfig, chosenSide: CarromSideChoice) => {
      cancelPendingAi();
      carromAudio.unlock();
      const mode: CarromGameMode = config.gameMode ?? 'local';
      setGameMode(mode);
      setMatchMode(config.mode);
      setSideChoice(chosenSide);
      if (config.aiDifficulty) {
        setAiDifficulty(config.aiDifficulty);
      }
      if (mode === 'computer') {
        const humanName = config.aiSide === 'white' ? config.blackName : config.whiteName;
        setWhiteName(humanName);
      } else {
        setWhiteName(config.whiteName);
        setBlackName(config.blackName);
      }
      matchIdRef.current = makeCarromMatchId();
      gameRef.current = createNewCarromGame(config);
      pocketAnimsRef.current = [];
      setFlipped(mode === 'computer' && config.aiSide === 'white');
      setConfirmAction(null);
      setScreen('playing');
      syncHudFromState();
    },
    [cancelPendingAi, syncHudFromState],
  );

  const handleRestartMatch = useCallback(() => {
    cancelPendingAi();
    carromAudio.unlock();
    matchIdRef.current = makeCarromMatchId();
    gameRef.current = createNewCarromGame(gameRef.current.config);
    pocketAnimsRef.current = [];
    setConfirmAction(null);
    syncHudFromState();
  }, [cancelPendingAi, syncHudFromState]);

  // Persist lifetime Carrom stats once per finished match (never spectators or unfinished matches).
  useEffect(() => {
    if (screen !== 'playing' || turnPhase !== 'gameover') return;

    if (isOnlineSession) {
      const snap = online.snapshot;
      const roomCode = online.activeRoom?.roomCode;
      if (
        !roomCode ||
        !snap ||
        snap.status !== 'finished' ||
        !snap.gameOver ||
        isOnlineSpectator ||
        !snap.yourSide
      ) {
        return;
      }
      const playerSide = snap.yourSide;
      const towerPot = snap.gameState.playerPotted?.[playerSide];
      const onlineCoinsPotted =
        snap.gameState.config.mode === 'tower' && towerPot
          ? towerPot.white + towerPot.black
          : snap.gameState.pottedCounts[playerSide];
      const opponentSide: PlayerSide = playerSide === 'white' ? 'black' : 'white';
      const opponentName =
        snap.seats[opponentSide]?.name ||
        (opponentSide === 'white' ? snap.gameState.config.whiteName : snap.gameState.config.blackName);
      recordCarromGame({
        id: `online:${roomCode}:g${snap.gameNumber}`,
        mode: 'online',
        matchMode: snap.gameState.config.mode,
        opponentLabel: opponentName,
        playerSide,
        winner: snap.gameOver.winner,
        coinsPotted: onlineCoinsPotted,
        queenCovered: snap.gameState.queenOwner === playerSide,
        playedAt: Date.now(),
        isSpectator: false,
      });
      return;
    }

    const g = gameRef.current;
    if (!g.result) return;
    const mode = g.config.gameMode === 'computer' ? 'computer' : 'local';
    const playerSide: PlayerSide =
      mode === 'computer'
        ? g.config.aiSide === 'white'
          ? 'black'
          : 'white'
        : 'white';
    const localTowerPot = g.playerPotted?.[playerSide];
    const coinsPotted =
      g.config.mode === 'tower' && localTowerPot
        ? localTowerPot.white + localTowerPot.black
        : g.pottedCounts[playerSide];
    const opponentLabel =
      mode === 'computer'
        ? g.config.aiSide === 'white'
          ? g.config.whiteName
          : g.config.blackName
        : `${g.config.whiteName} vs ${g.config.blackName}`;

    recordCarromGame({
      id: matchIdRef.current,
      mode,
      matchMode: g.config.mode,
      aiDifficulty: mode === 'computer' ? g.config.aiDifficulty : undefined,
      opponentLabel,
      playerSide,
      winner: g.result.winner,
      coinsPotted,
      queenCovered: g.queenOwner === playerSide,
      playedAt: Date.now(),
    });
  }, [
    isOnlineSession,
    isOnlineSpectator,
    online.activeRoom,
    online.snapshot,
    renderVersion,
    screen,
    turnPhase,
  ]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = carromAudio.toggleMute();
    setMuted(nextMuted);
  }, []);

  const handleSlideStriker = useCallback((targetX: number) => {
    const g = gameRef.current;
    if (g.turnPhase !== 'aiming') return;
    if (isOnlineSession) {
      if (!onlineSnapshot || onlineSnapshot.status !== 'playing' || onlineSnapshot.yourSide !== g.currentTurn) return;
    }
    const by = getBaselineY(g.currentTurn);
    const validX = findNearestValidStrikerX(g.pieces, targetX, by);
    g.strikerX = validX;
    const striker = ensureAimingStriker(g);
    striker.x = validX;
    striker.y = by;
    striker.vx = 0;
    striker.vy = 0;
    if (isOnlineSession) {
      queueStrikerPreview(validX, null);
    }
    setRenderVersion((v) => v + 1);
  }, [isOnlineSession, onlineSnapshot, queueStrikerPreview]);

  const handleAimPreviewChange = useCallback(
    (aim: { angleRad: number; power: number } | null) => {
      if (!isOnlineSession) return;
      const g = gameRef.current;
      if (g.turnPhase !== 'aiming') return;
      if (!onlineSnapshot || onlineSnapshot.status !== 'playing' || onlineSnapshot.yourSide !== g.currentTurn) return;
      queueStrikerPreview(g.strikerX, aim, aim === null);
    },
    [isOnlineSession, onlineSnapshot, queueStrikerPreview],
  );

  const handleShoot = useCallback(
    (dirX: number, dirY: number, power: number) => {
      carromAudio.unlock();
      const g = gameRef.current;
      if (g.turnPhase !== 'aiming') return;

      if (isOnlineSession) {
        if (!onlineSnapshot || onlineSnapshot.status !== 'playing' || onlineSnapshot.yourSide !== g.currentTurn) return;
        cancelPendingPreviewSend();
        const angleRad = Math.atan2(dirY, dirX);
        onlineSendShoot(g.strikerX, angleRad, power);
        return;
      }

      const striker = ensureAimingStriker(g);
      if (launchStriker(striker, dirX, dirY, power)) {
        g.shotCount += 1;
        g.pottedThisShot = [];
        g.turnPhase = 'moving';
        g.statusMessage = null;
        carromAudio.playCoinHit(Math.min(1, 0.35 + power * 0.65));
        syncHudFromState();
      }
    },
    [cancelPendingPreviewSend, isOnlineSession, onlineSendShoot, onlineSnapshot, syncHudFromState],
  );

  const handleShootRef = useRef(handleShoot);
  handleShootRef.current = handleShoot;

  const handleTowerFoulChoice = useCallback(
    (choice: TowerFoulChoice) => {
      carromAudio.unlock();
      const g = gameRef.current;
      if (g.turnPhase !== 'penalty' || !g.pendingPenalty) return;

      if (isOnlineSession) {
        if (
          !onlineSnapshot ||
          onlineSnapshot.status !== 'playing' ||
          onlineSnapshot.yourSide !== g.pendingPenalty.side
        ) {
          return;
        }
        onlineSendFoulReturn(choice);
        return;
      }

      const res = applyTowerFoulChoice(g, g.pendingPenalty.side, choice);
      if (res.ok) {
        carromAudio.playWallHit(0.45);
        syncHudFromState();
      }
    },
    [isOnlineSession, onlineSendFoulReturn, onlineSnapshot, syncHudFromState],
  );

  const handleTowerTossCall = useCallback(
    (face: CoinFace) => {
      carromAudio.unlock();
      const g = gameRef.current;
      if (g.turnPhase !== 'toss' || !g.pendingToss || g.pendingToss.stage !== 'calling') return;

      if (isOnlineSession) {
        if (!onlineSnapshot || onlineSnapshot.status !== 'playing' || !onlineSnapshot.yourSide) {
          return;
        }
        onlineSendTossCall(face);
        return;
      }

      const callerSide: PlayerSide =
        g.config.gameMode === 'computer' && g.config.aiSide
          ? g.config.aiSide === 'white'
            ? 'black'
            : 'white'
          : g.pendingToss.callerSide;
      const res = callTowerCoinToss(g, callerSide, face);
      if (res.ok) {
        syncHudFromState();
      }
    },
    [isOnlineSession, onlineSendTossCall, onlineSnapshot, syncHudFromState],
  );

  const handleTowerTossChoice = useCallback(
    (choice: TowerTossSupplyChoice) => {
      carromAudio.unlock();
      const g = gameRef.current;
      const toss = g.pendingToss;
      if (g.turnPhase !== 'toss' || !toss || toss.stage !== 'choose-supplier' || !toss.winner) {
        return;
      }

      if (isOnlineSession) {
        if (
          !onlineSnapshot ||
          onlineSnapshot.status !== 'playing' ||
          onlineSnapshot.yourSide !== toss.winner
        ) {
          return;
        }
        onlineSendTossChoose(choice);
        return;
      }

      const res = applyTowerTossChoice(g, toss.winner, choice);
      if (res.ok) {
        if (res.penaltyTriggered) {
          carromAudio.playFoul();
        } else {
          carromAudio.playWallHit(0.45);
        }
        syncHudFromState();
      }
    },
    [isOnlineSession, onlineSendTossChoose, onlineSnapshot, syncHudFromState],
  );

  // Measure available board space so 360x740 mobile shows maximum board + both cards with zero scroll
  useLayoutEffect(() => {
    if (screen !== 'playing') return;
    const el = stageRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const size = Math.max(220, Math.min(540, Math.floor(Math.min(rect.width - 4, rect.height - 4))));
      setBoardSizePx((prev) => (prev === size ? prev : size));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('orientationchange', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', update);
    };
  }, [screen, online.chatOpen]);

  // Fixed-timestep 60 Hz physics loop while moving or playing pocket animations
  useEffect(() => {
    if (screen !== 'playing') return;

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;

    const tick = (now: number) => {
      const rawDt = Math.max(0, (now - lastTime) / 1000);
      lastTime = now;
      accumulator += Math.min(rawDt, MAX_FRAME_DT);

      let dirty = false;

      // Advance pocket drop animations
      const anims = pocketAnimsRef.current;
      if (anims.length > 0) {
        const stepProgress = Math.min(rawDt, MAX_FRAME_DT) / POCKET_ANIM_DURATION_SEC;
        for (let i = anims.length - 1; i >= 0; i -= 1) {
          anims[i].progress += stepProgress;
          if (anims[i].progress >= 1) {
            anims.splice(i, 1);
          }
        }
        dirty = true;
      }

      const g = gameRef.current;
      let peakCoinHit = 0;
      let peakWallHit = 0;
      if (g.turnPhase === 'moving') {
        while (accumulator >= FIXED_DT && g.turnPhase === 'moving') {
          const { settled, events } = stepCarromPhysics(g.pieces, FIXED_DT);
          for (let eIdx = 0; eIdx < events.length; eIdx += 1) {
            const ev = events[eIdx];
            if (ev.type === 'coin_hit') {
              if (ev.intensity > peakCoinHit) peakCoinHit = ev.intensity;
            } else if (ev.type === 'wall_hit') {
              if (ev.intensity > peakWallHit) peakWallHit = ev.intensity;
            } else if (ev.type === 'pocket') {
              g.pottedThisShot.push(ev.kind);
              const target = POCKETS[ev.pocketIndex] ?? POCKETS[0];
              pocketAnimsRef.current.push({
                id: `${ev.pieceId}-${now}`,
                kind: ev.kind,
                startX: ev.x,
                startY: ev.y,
                targetX: target.x,
                targetY: target.y,
                radius: ev.kind === 'striker' ? 18.5 : 13.5,
                progress: 0,
              });
              carromAudio.playPocketDrop();
            }
          }

          if (settled) {
            if (pendingAuthStateRef.current) {
              const authSnap = pendingAuthStateRef.current;
              pendingAuthStateRef.current = null;
              const prevQueenOwner = gameRef.current.queenOwner;
              const prevQueenPending = gameRef.current.queenPendingFor;
              gameRef.current = cloneGameState(authSnap.gameState);
              const nextG = gameRef.current;
              if (nextG.statusTone === 'foul') {
                carromAudio.playFoul();
              } else if (
                (nextG.queenOwner && nextG.queenOwner !== prevQueenOwner) ||
                (nextG.queenPendingFor && nextG.queenPendingFor !== prevQueenPending)
              ) {
                carromAudio.playQueen();
              }
              if (nextG.result !== null) {
                carromAudio.playWin();
              }
            } else {
              const summary = resolveShotOutcome(g, g.pottedThisShot);
              const resolvedPhase = g.turnPhase as CarromTurnPhase;
              if (g.result === null && resolvedPhase === 'aiming') {
                ensureAimingStriker(g);
              }
              if (summary.foul) {
                carromAudio.playFoul();
              } else if (summary.queenCoveredBy || summary.queenPotted) {
                carromAudio.playQueen();
              }
              if (g.result !== null) {
                carromAudio.playWin();
              }
            }
            if (peakCoinHit > 0) carromAudio.playCoinHit(peakCoinHit);
            if (peakWallHit > 0) carromAudio.playWallHit(peakWallHit);
            syncHudFromState();
            accumulator = 0;
            dirty = false;
            break;
          }

          accumulator -= FIXED_DT;
          dirty = true;
        }
      } else {
        accumulator = 0;
        const remoteTargetX = remoteStrikerTargetXRef.current;
        if (remoteTargetX !== null && g.turnPhase === 'aiming') {
          const striker = ensureAimingStriker(g);
          const by = getBaselineY(g.currentTurn);
          const diff = remoteTargetX - striker.x;
          if (Math.abs(diff) <= 0.35) {
            striker.x = remoteTargetX;
            striker.y = by;
            g.strikerX = remoteTargetX;
            remoteStrikerTargetXRef.current = null;
          } else {
            const blend = 1 - Math.exp(-Math.min(rawDt, MAX_FRAME_DT) * 18);
            const nextX = striker.x + diff * blend;
            striker.x = nextX;
            striker.y = by;
            g.strikerX = nextX;
          }
          dirty = true;
        }
      }

      if (peakCoinHit > 0 && g.turnPhase === 'moving') {
        carromAudio.playCoinHit(peakCoinHit);
      }
      if (peakWallHit > 0 && g.turnPhase === 'moving') {
        carromAudio.playWallHit(peakWallHit);
      }

      if (dirty) {
        if (boardDrawRef.current) {
          boardDrawRef.current();
        } else {
          setRenderVersion((v) => v + 1);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [screen, syncHudFromState]);

  // Animated AI turn choreography: compute off-frame -> smooth slide -> aim preview -> fire
  useEffect(() => {
    if (isOnlineSession || screen !== 'playing' || turnPhase !== 'aiming') return;
    const g = gameRef.current;
    const isAi =
      g.config.gameMode === 'computer' &&
      g.config.aiSide === g.currentTurn &&
      g.turnPhase === 'aiming';
    if (!isAi) return;

    const token = ++aiRunTokenRef.current;
    setAiBusy(true);
    setAiAimPreview(null);

    aiTimeoutRef.current = window.setTimeout(() => {
      aiTimeoutRef.current = null;
      if (aiRunTokenRef.current !== token) return;
      const live = gameRef.current;
      if (live.turnPhase !== 'aiming' || live.config.aiSide !== live.currentTurn) return;

      const difficulty: CarromAiDifficulty = live.config.aiDifficulty ?? 'club';
      const seed = (Date.now() & 0xffff) ^ (live.shotCount * 7919 + 1337);
      const plan = chooseCarromAiShot(live, { difficulty, seed });

      if (aiRunTokenRef.current !== token) return;
      const by = getBaselineY(live.currentTurn);
      const strikerBeforeSlide = ensureAimingStriker(live);
      const startX = Number.isFinite(strikerBeforeSlide.x) ? strikerBeforeSlide.x : live.strikerX;
      const targetX = findNearestValidStrikerX(live.pieces, plan.strikerX, by);
      const slideStart = performance.now();

      // Phase 1: Smoothly slide the striker across the baseline (~350ms)
      const stepSlide = (now: number) => {
        if (aiRunTokenRef.current !== token) return;
        const t = Math.max(0, Math.min(1, (now - slideStart) / AI_SLIDE_DURATION_MS));
        const eased = 1 - (1 - t) ** 3;
        const curX = startX + (targetX - startX) * eased;
        const curStriker = ensureAimingStriker(live);
        curStriker.x = curX;
        curStriker.y = by;
        live.strikerX = curX;
        if (boardDrawRef.current) {
          boardDrawRef.current();
        } else {
          setRenderVersion((v) => v + 1);
        }

        if (t < 1) {
          aiRafRef.current = window.requestAnimationFrame(stepSlide);
          return;
        }

        // Snap cleanly to final legal unobstructed position
        curStriker.x = targetX;
        curStriker.y = by;
        live.strikerX = targetX;

        // Phase 2: Reveal aim arrow & ramp power (~450ms) before shooting
        const aimStart = performance.now();
        const stepAim = (aimNow: number) => {
          if (aiRunTokenRef.current !== token) return;
          const aimT = Math.max(0, Math.min(1, (aimNow - aimStart) / AI_AIM_PREVIEW_MS));
          const ramp = Math.min(1, aimT / 0.48);
          setAiAimPreview({
            angleRad: plan.angleRad,
            power: plan.power * (0.2 + 0.8 * (1 - (1 - ramp) ** 2)),
          });

          if (aimT < 1) {
            aiRafRef.current = window.requestAnimationFrame(stepAim);
            return;
          }

          // Phase 3: Fire!
          aiRafRef.current = null;
          setAiAimPreview(null);
          setAiBusy(false);
          handleShootRef.current(Math.cos(plan.angleRad), Math.sin(plan.angleRad), plan.power);
        };

        aiRafRef.current = window.requestAnimationFrame(stepAim);
      };

      aiRafRef.current = window.requestAnimationFrame(stepSlide);
    }, AI_THINK_DELAY_MS);

    return () => {
      cancelPendingAi();
    };
  }, [cancelPendingAi, currentTurn, isOnlineSession, screen, shotCount, turnPhase]);

  // AI auto-choice when computer player owes a Tower -10pt foul penalty return
  useEffect(() => {
    if (isOnlineSession || screen !== 'playing' || turnPhase !== 'penalty') return;
    const g = gameRef.current;
    const pending = g.pendingPenalty;
    if (!pending || g.config.gameMode !== 'computer' || g.config.aiSide !== pending.side) {
      return;
    }
    const timer = window.setTimeout(() => {
      const live = gameRef.current;
      if (live.turnPhase !== 'penalty' || !live.pendingPenalty) return;
      if (live.pendingPenalty.side !== live.config.aiSide) return;
      const pp = live.playerPotted?.[live.pendingPenalty.side];
      const choice: TowerFoulChoice =
        pp && pp.black >= 2 && (pp.black >= 3 || pp.white === 1) ? 'two-black' : 'white';
      const res = applyTowerFoulChoice(live, live.pendingPenalty.side, choice);
      if (res.ok) {
        carromAudio.playWallHit(0.45);
        syncHudFromState();
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [isOnlineSession, screen, syncHudFromState, turnPhase]);

  // AI auto-choice when computer wins a Tower coin toss (waits for 3D flip animation to land)
  const aiTossChooseKey = (() => {
    if (isOnlineSession || screen !== 'playing' || turnPhase !== 'toss') return null;
    const g = gameRef.current;
    const toss = g.pendingToss;
    if (
      !toss ||
      toss.stage !== 'choose-supplier' ||
      g.config.gameMode !== 'computer' ||
      !toss.winner ||
      toss.winner !== g.config.aiSide
    ) {
      return null;
    }
    return `${toss.tossId}:${toss.winner}`;
  })();

  useEffect(() => {
    if (!aiTossChooseKey) return;
    const timer = window.setTimeout(() => {
      const live = gameRef.current;
      const toss = live.pendingToss;
      if (
        live.turnPhase !== 'toss' ||
        !toss ||
        toss.stage !== 'choose-supplier' ||
        !toss.winner ||
        toss.winner !== live.config.aiSide
      ) {
        return;
      }
      const res = applyTowerTossChoice(live, toss.winner, 'opponent');
      if (res.ok) {
        if (res.penaltyTriggered) {
          carromAudio.playFoul();
        } else {
          carromAudio.playWallHit(0.45);
        }
        syncHudFromState();
      }
    }, TOSS_FLIP_DURATION_MS + 650);
    return () => window.clearTimeout(timer);
  }, [aiTossChooseKey, syncHudFromState]);

  // Cancel any pending AI timers on unmount
  useEffect(() => cancelPendingAi, [cancelPendingAi]);

  // Warn before accidentally refreshing/closing an active local/AI Carrom match
  useEffect(() => {
    const isActiveLocalMatch =
      !isOnlineSession && screen === 'playing' && shotCount > 0 && turnPhase !== 'gameover';
    if (!isActiveLocalMatch) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isOnlineSession, screen, shotCount, turnPhase]);

  // Fatal online room error popup (only for standalone usage when App.tsx isn't handling it)
  const fatalOverlay = !onRoomUnavailable && online.fatalNotice ? (
    <div className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        data-testid="carrom-room-fatal-modal"
        className="ui-modal-card player-card-frame w-full max-w-[340px] rounded-2xl p-5 text-center flex flex-col items-center gap-3"
      >
        <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-300/60 flex items-center justify-center">
          <WifiOff className="w-6 h-6 text-rose-300" />
        </div>
        <div className="font-display text-lg font-bold text-white">{online.fatalNotice}</div>
        <p className="text-xs text-blue-100/75">Taking you back to Home…</p>
      </div>
    </div>
  ) : null;

  const isInOnlineWaitingLobby =
    isOnlineSession &&
    online.activeRoom &&
    (!online.snapshot || online.snapshot.status === 'waiting');
  const inActiveCarromMatch =
    !isInOnlineWaitingLobby && screen === 'playing' && turnPhase !== 'gameover';
  useSuppressThemeMusic(inActiveCarromMatch);

  // Online Waiting Lobby
  if (isInOnlineWaitingLobby && online.activeRoom) {
    return (
      <>
        <OnlineCarromLobby
          roomCode={online.activeRoom.roomCode}
          matchMode={online.activeRoom.matchMode}
          snapshot={online.snapshot}
          profile={profile}
          connectionStatus={online.connectionStatus}
          errorMessage={online.errorMessage}
          activeNotice={online.activeNotice}
          chatOpen={online.chatOpen}
          messages={online.messages}
          unreadChat={online.unreadChat}
          onToggleChat={() => online.setChatOpen((o) => !o)}
          onSendChat={online.sendChat}
          onChangeMatchMode={online.sendSetMode}
          onStartMatch={online.sendStartGame}
          onSwapSpectator={online.sendSwapSpectator}
          onLeaveRoom={() => {
            online.leaveRoom();
            setScreen('hub');
          }}
        />
        {fatalOverlay}
      </>
    );
  }

  if (screen === 'hub') {
    return (
      <>
        <CarromHub
          profile={profile}
          initialGameMode={gameMode}
          initialWhiteName={whiteName}
          initialBlackName={blackName}
          initialMode={matchMode}
          initialAiDifficulty={aiDifficulty}
          initialSideChoice={sideChoice}
          onlineError={online.errorMessage}
          themeId={boardTheme}
          onChangeTheme={handleChangeTheme}
          onStartGame={startMatch}
          onCreateOnlineRoom={({ roomCode, matchMode: nextMode, playerName }) => {
            cancelPendingAi();
            setMatchMode(nextMode);
            setWhiteName(playerName);
            online.enterRoom({
              roomCode,
              mode: 'create',
              matchMode: nextMode,
              playerName,
            });
          }}
          onJoinOnlineRoom={({ roomCode, playerName }) => {
            cancelPendingAi();
            setWhiteName(playerName);
            online.enterRoom({
              roomCode,
              mode: 'join',
              matchMode,
              playerName,
            });
          }}
          onBackHome={() => {
            cancelPendingAi();
            onBackHome();
          }}
          onOpenProfile={onOpenProfile}
        />
        {fatalOverlay}
      </>
    );
  }

  const g = gameRef.current;
  const isTowerMode = g.config.mode === 'tower';
  const queenBonusPoints = isTowerMode ? 50 : 3;
  const towerCoverLabel = (() => {
    if (!isTowerMode) return 'Cover Q';
    const prog = g.queenCoverProgress;
    if (prog?.white && !prog?.black) return 'Cover B';
    if (prog?.black && !prog?.white) return 'Cover W';
    return 'Cover W+B';
  })();
  const getTowerPotted = (side: PlayerSide): { white: number; black: number } | undefined => {
    if (!isTowerMode) return undefined;
    return g.playerPotted?.[side] ?? { white: 0, black: 0 };
  };
  const scores = computeScoreBreakdown(g);
  const whiteLeft = getRemainingCoins(g, 'white');
  const blackLeft = getRemainingCoins(g, 'black');
  const topSide: PlayerSide = flipped ? 'white' : 'black';
  const bottomSide: PlayerSide = flipped ? 'black' : 'white';
  const pendingPenalty = turnPhase === 'penalty' ? g.pendingPenalty ?? null : null;
  const canPickPenaltyChoice = Boolean(
    pendingPenalty &&
      (isOnlineSession
        ? !isOnlineSpectator &&
          online.snapshot?.status === 'playing' &&
          online.snapshot.yourSide === pendingPenalty.side
        : g.config.gameMode !== 'computer' || g.config.aiSide !== pendingPenalty.side),
  );
  const isLocalSession = !isOnlineSession && g.config.gameMode === 'local';
  const isAiTurnActive =
    !isOnlineSession &&
    g.config.gameMode === 'computer' &&
    g.config.aiSide === currentTurn &&
    turnPhase !== 'gameover';
  const isBoardInputDisabled = isOnlineSession
    ? isOnlineSpectator ||
      !online.snapshot ||
      online.snapshot.status !== 'playing' ||
      online.snapshot.yourSide !== currentTurn ||
      turnPhase !== 'aiming'
    : isAiTurnActive || turnPhase === 'penalty' || turnPhase === 'toss';
  const liveStrikerPiece = g.pieces.find((p) => p.kind === 'striker');
  const activeStrikerX =
    liveStrikerPiece && turnPhase === 'aiming' ? liveStrikerPiece.x : g.strikerX;
  const isTopSliderActive =
    isLocalSession && !isBoardInputDisabled && turnPhase === 'aiming' && currentTurn === topSide;
  const isBottomSliderActive =
    !isBoardInputDisabled &&
    turnPhase === 'aiming' &&
    (!isLocalSession || currentTurn === bottomSide);
  const hasProgress = g.shotCount > 0 && turnPhase !== 'gameover';
  const topSeat = isOnlineSession ? online.snapshot?.seats[topSide] : null;
  const bottomSeat = isOnlineSession ? online.snapshot?.seats[bottomSide] : null;
  const onlineGameOver = isOnlineSession ? online.snapshot?.gameOver : null;
  const rematchAccepted = online.snapshot?.rematchAccepted ?? [];
  const iAcceptedRematch = Boolean(
    online.snapshot?.yourSide && rematchAccepted.includes(online.snapshot.yourSide),
  );

  const requestExit = (action: 'setup' | 'new_game' | 'home' | 'resign' | 'leave_online') => {
    if (action === 'leave_online') {
      if (isOnlineSpectator || turnPhase === 'gameover') {
        online.leaveRoom();
        setScreen('hub');
        return;
      }
      setConfirmAction('leave_online');
      return;
    }
    if (action === 'resign') {
      setConfirmAction('resign');
      return;
    }
    if (hasProgress) {
      setConfirmAction(action);
      return;
    }
    if (action === 'setup') {
      cancelPendingAi();
      setScreen('hub');
    } else if (action === 'home') {
      cancelPendingAi();
      onBackHome();
    } else {
      handleRestartMatch();
    }
  };

  const executeConfirm = () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (action === 'leave_online') {
      online.leaveRoom();
      setScreen('hub');
    } else if (action === 'resign') {
      online.sendResign();
    } else if (action === 'setup') {
      cancelPendingAi();
      setScreen('hub');
    } else if (action === 'home') {
      cancelPendingAi();
      onBackHome();
    } else if (action === 'new_game') {
      handleRestartMatch();
    }
  };

  const bannerToneClass =
    statusTone === 'foul'
      ? 'bg-rose-950/92 border-rose-400/70 text-rose-100'
      : statusTone === 'queen'
        ? 'bg-amber-950/92 border-amber-300/80 text-amber-100'
        : statusTone === 'good'
          ? 'bg-emerald-950/92 border-emerald-400/75 text-emerald-100'
          : 'bg-[#052654]/92 border-white/20 text-blue-100';

  return (
    <div
      className="ui-screen-enter h-dvh w-full ludo-arena-bg flex flex-col items-center justify-between px-2 pt-2 pb-2 sm:px-4 sm:py-3 overflow-hidden select-none gap-1.5"
      data-testid="carrom-game-view"
    >
      {/* Compact Header Bar */}
      <header className="w-full max-w-[540px] flex items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            data-testid={isOnlineSession ? 'carrom-online-leave-game' : 'carrom-back-setup-btn'}
            onClick={() => requestExit(isOnlineSession ? 'leave_online' : 'setup')}
            className="h-9 px-2.5 sm:px-3 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border border-amber-400/80 text-white font-display text-xs font-semibold flex items-center gap-1 shadow-md transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>{isOnlineSession ? 'Leave' : 'Setup'}</span>
          </button>

          {isOnlineSession && isOnlineSpectator && (
            <span
              data-testid="carrom-spectator-badge"
              className="h-7 px-2 rounded-full bg-sky-400/20 border border-sky-300/50 text-[11px] font-bold text-sky-200 inline-flex items-center gap-1 shrink-0"
            >
              <Eye className="w-3 h-3" />
              <span className="hidden sm:inline">Spectating</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <CarromSettingsTray
            boardTheme={boardTheme}
            flipped={flipped}
            muted={muted}
            isOnlineSession={isOnlineSession}
            canResign={!isOnlineSpectator && turnPhase !== 'gameover'}
            chatOpen={online.chatOpen}
            unreadChat={online.unreadChat}
            onChangeTheme={handleChangeTheme}
            onToggleFlip={() => setFlipped((prev) => !prev)}
            onToggleMute={handleToggleMute}
            onToggleChat={() => online.setChatOpen((o) => !o)}
            onNewGame={() => requestExit('new_game')}
            onResign={() => requestExit('resign')}
          />

          {profile && (
            <div className="hidden sm:block max-w-[160px] [&>button]:max-w-full [&>button]:h-9 [&>button]:pl-1 [&>button]:pr-2.5">
              <ProfileButton profile={profile} onClick={onOpenProfile} />
            </div>
          )}
        </div>
      </header>

      {/* Floating Reconnecting Banner (zero layout shift) */}
      {isOnlineSession && online.connectionStatus === 'reconnecting' && (
        <ReconnectingBanner />
      )}

      {/* Top Player Card */}
      <PlayerStrip
        name={topSide === 'white' ? g.config.whiteName : g.config.blackName}
        side={topSide}
        remaining={topSide === 'white' ? whiteLeft : blackLeft}
        score={topSide === 'white' ? scores.whiteTotal : scores.blackTotal}
        isActive={turnPhase !== 'gameover' && currentTurn === topSide}
        isThinking={aiBusy && currentTurn === topSide && isAiTurnActive}
        hasQueen={g.queenOwner === topSide}
        queenPending={g.queenPendingFor === topSide}
        queenBonusPoints={queenBonusPoints}
        queenCoverLabel={towerCoverLabel}
        isTowerMode={isTowerMode}
        towerPotted={getTowerPotted(topSide)}
        bonusTurns={isTowerMode ? g.extraTurns?.[topSide] ?? 0 : 0}
        avatarId={topSeat?.avatarId}
        avatarUrl={topSeat?.avatarUrl}
        offline={Boolean(topSeat && !topSeat.connected)}
      />

      {/* Top Striker Positioning Dragbar (local pass-and-play only) */}
      {isLocalSession && (
        <CarromStrikerSlider
          strikerX={currentTurn === topSide ? activeStrikerX : BOARD_CENTER}
          widthPx={boardSizePx}
          flipped={flipped}
          disabled={!isTopSliderActive}
          onSlideStriker={handleSlideStriker}
          testId="carrom-striker-slider-top"
          ariaLabel={`Slide ${topSide === 'white' ? g.config.whiteName : g.config.blackName} striker position`}
        />
      )}

      {/* Centered Canvas Stage */}
      <main
        ref={stageRef}
        className="relative w-full flex-1 min-h-0 flex items-center justify-center overflow-hidden touch-none"
      >
        <CarromBoard
          pieces={g.pieces}
          pocketingAnims={pocketAnimsRef.current}
          currentTurn={currentTurn}
          turnPhase={turnPhase}
          flipped={flipped}
          sizePx={boardSizePx}
          themeId={boardTheme}
          renderVersion={renderVersion}
          isInputDisabled={isBoardInputDisabled}
          aiAimPreview={aiAimPreview ?? remoteAimPreview}
          onSlideStriker={handleSlideStriker}
          onAimPreviewChange={handleAimPreviewChange}
          onShoot={handleShoot}
          onRegisterDraw={registerBoardDraw}
        />

        {statusMessage && turnPhase !== 'gameover' && (
          <div
            role="status"
            data-testid="carrom-status-banner"
            className={`pointer-events-none absolute top-2 inset-x-3 mx-auto w-fit max-w-[92%] px-3 py-1 rounded-full border text-[11px] font-semibold text-center shadow-lg ui-panel-enter ${bannerToneClass}`}
          >
            {statusMessage}
          </div>
        )}

        {!statusMessage &&
          g.shotCount === 0 &&
          turnPhase === 'aiming' &&
          !isBoardInputDisabled && (
            <div
              className="pointer-events-none absolute bottom-2 inset-x-3 mx-auto w-fit max-w-[92%] px-3 py-1 rounded-full bg-[#052654]/88 border border-white/20 text-[11px] font-medium text-blue-100 text-center shadow-md"
            >
              Slide sideways · Drag up or down to aim &amp; shoot
            </div>
          )}
        {pendingPenalty && (
          <div className="absolute inset-0 z-20 flex items-center justify-center p-3 bg-slate-950/35 backdrop-blur-[1px]">
            <div
              role="dialog"
              aria-modal="false"
              data-testid="carrom-tower-penalty-modal"
              className="ui-modal-card player-card-frame w-full max-w-[320px] rounded-2xl p-4 text-center flex flex-col items-center gap-3"
            >
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-300">
                  Striker Foul · –10 pts
                </span>
                <div className="font-display text-base font-bold text-white">
                  {pendingPenalty.side === 'white' ? g.config.whiteName : g.config.blackName}
                </div>
                <p className="text-[11px] text-blue-100/80">
                  {pendingPenalty.queenReturned
                    ? 'Queen returned · Return 10 pts of coins:'
                    : 'Choose 10 pts of coins to return to the board:'}
                </p>
              </div>

              {canPickPenaltyChoice ? (
                <div className="grid grid-cols-2 gap-2.5 w-full">
                  <button
                    type="button"
                    data-testid="carrom-foul-return-white"
                    onClick={() => handleTowerFoulChoice('white')}
                    className="h-16 rounded-xl bg-[#052654] hover:bg-[#083875] border-2 border-amber-300/70 hover:border-amber-200 px-2 py-2 flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <span className="w-5 h-5 rounded-full bg-[#f6ecd2] border-2 border-amber-800/80 shadow-sm" />
                    <span className="font-display text-xs font-bold text-white">1 White</span>
                    <span className="text-[10px] font-semibold text-amber-300 tabular-nums">–10 pts</span>
                  </button>
                  <button
                    type="button"
                    data-testid="carrom-foul-return-two-black"
                    onClick={() => handleTowerFoulChoice('two-black')}
                    className="h-16 rounded-xl bg-[#052654] hover:bg-[#083875] border-2 border-amber-300/70 hover:border-amber-200 px-2 py-2 flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <span className="inline-flex items-center -space-x-1.5">
                      <span className="w-5 h-5 rounded-full bg-[#2a211b] border-2 border-amber-200/70 shadow-sm" />
                      <span className="w-5 h-5 rounded-full bg-[#2a211b] border-2 border-amber-200/70 shadow-sm" />
                    </span>
                    <span className="font-display text-xs font-bold text-white">2 Black</span>
                    <span className="text-[10px] font-semibold text-amber-300 tabular-nums">–10 pts</span>
                  </button>
                </div>
              ) : (
                <div className="w-full rounded-xl bg-[#052654]/90 border border-white/15 px-3 py-2 text-xs text-blue-100/85">
                  Waiting for{' '}
                  {pendingPenalty.side === 'white' ? g.config.whiteName : g.config.blackName} to
                  return 10 pts of coins…
                </div>
              )}
            </div>
          </div>
        )}
        <TowerCoinTossModal
          pendingToss={
            turnPhase === 'toss' && g.pendingToss
              ? {
                  ...g.pendingToss,
                  missing: [...g.pendingToss.missing],
                  calls: { ...g.pendingToss.calls },
                }
              : null
          }
          whiteName={g.config.whiteName}
          blackName={g.config.blackName}
          whitePotted={{ ...(g.playerPotted?.white ?? { white: 0, black: 0 }) }}
          blackPotted={{ ...(g.playerPotted?.black ?? { white: 0, black: 0 }) }}
          mode={isOnlineSession ? 'online' : g.config.gameMode === 'computer' ? 'computer' : 'local'}
          aiSide={g.config.aiSide ?? null}
          yourSide={online.snapshot?.yourSide ?? null}
          isSpectator={isOnlineSpectator}
          onCall={handleTowerTossCall}
          onChoose={handleTowerTossChoice}
        />
      </main>

      {/* Striker Positioning Dragbar (works alongside direct baseline dragging) */}
      <CarromStrikerSlider
        strikerX={
          isLocalSession && currentTurn !== bottomSide ? BOARD_CENTER : activeStrikerX
        }
        widthPx={boardSizePx}
        flipped={flipped}
        disabled={!isBottomSliderActive}
        onSlideStriker={handleSlideStriker}
        ariaLabel={
          isLocalSession
            ? `Slide ${bottomSide === 'white' ? g.config.whiteName : g.config.blackName} striker position`
            : 'Slide striker position'
        }
      />

      {/* Bottom Player Card */}
      <PlayerStrip
        name={bottomSide === 'white' ? g.config.whiteName : g.config.blackName}
        side={bottomSide}
        remaining={bottomSide === 'white' ? whiteLeft : blackLeft}
        score={bottomSide === 'white' ? scores.whiteTotal : scores.blackTotal}
        isActive={turnPhase !== 'gameover' && currentTurn === bottomSide}
        isThinking={aiBusy && currentTurn === bottomSide && isAiTurnActive}
        hasQueen={g.queenOwner === bottomSide}
        queenPending={g.queenPendingFor === bottomSide}
        queenBonusPoints={queenBonusPoints}
        queenCoverLabel={towerCoverLabel}
        isTowerMode={isTowerMode}
        towerPotted={getTowerPotted(bottomSide)}
        bonusTurns={isTowerMode ? g.extraTurns?.[bottomSide] ?? 0 : 0}
        avatarId={bottomSeat?.avatarId}
        avatarUrl={bottomSeat?.avatarUrl}
        offline={Boolean(bottomSeat && !bottomSeat.connected)}
      />

      {/* Docked Online Chat Panel */}
      {isOnlineSession && online.chatOpen && (
        <div className="w-full max-w-[540px] shrink-0">
          <CarromChatPanel
            open={online.chatOpen}
            onClose={() => online.setChatOpen(false)}
            messages={online.messages}
            onSend={online.sendChat}
          />
        </div>
      )}

      {/* Non-blocking fixed bottom notice toast */}
      {isOnlineSession && online.activeNotice && (
        <div
          key={online.activeNotice.id}
          data-testid="carrom-game-notice"
          role="status"
          aria-live="polite"
          className="ui-toast-enter pointer-events-none fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-max max-w-[calc(100vw-24px)] rounded-xl bg-[#052654]/95 border border-sky-300/70 px-3.5 py-2 text-center text-xs font-semibold text-sky-100 shadow-lg backdrop-blur-sm"
        >
          {online.activeNotice.text}
        </div>
      )}

      {/* Mid-game Confirm Modal */}
      {confirmAction && (
        <div
          className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setConfirmAction(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="ui-modal-card player-card-frame w-full max-w-[340px] rounded-2xl p-5 flex flex-col gap-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="font-display text-lg font-bold text-white">
              {confirmAction === 'new_game'
                ? 'Restart this match?'
                : confirmAction === 'resign'
                  ? 'Resign this match?'
                  : confirmAction === 'leave_online'
                    ? 'Leave this room?'
                    : 'Leave current match?'}
            </div>
            <p className="text-xs text-blue-100/80 leading-relaxed">
              {confirmAction === 'resign'
                ? 'Your opponent will win this match.'
                : confirmAction === 'leave_online'
                  ? 'Your seat is held for 90 seconds if you want to reconnect.'
                  : 'Your current board progress will be lost.'}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="h-10 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-white text-sm font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="carrom-confirm-btn"
                onClick={executeConfirm}
                className={`h-10 rounded-xl font-display text-sm font-bold cursor-pointer ${
                  confirmAction === 'resign'
                    ? 'bg-rose-500 hover:bg-rose-400 text-white'
                    : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                }`}
              >
                {confirmAction === 'new_game'
                  ? 'Restart'
                  : confirmAction === 'resign'
                    ? 'Resign'
                    : 'Leave'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over Result Modal */}
      {turnPhase === 'gameover' && (g.result || onlineGameOver) && (
        <div className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/78 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            data-testid="carrom-result-modal"
            className="ui-modal-card player-card-frame w-full max-w-[360px] rounded-3xl p-5 sm:p-6 flex flex-col items-center gap-4 text-center"
          >
            <div className="w-14 h-14 rounded-2xl bg-amber-400/20 border-2 border-amber-300/70 flex items-center justify-center">
              <Trophy className="w-8 h-8 text-amber-300" />
            </div>

            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                {(onlineGameOver?.winner ?? g.result?.winner) === 'draw'
                  ? 'It’s a Draw!'
                  : `${(onlineGameOver?.winner ?? g.result?.winner) === 'white' ? g.config.whiteName : g.config.blackName} Wins!`}
              </h2>
              <p className="text-xs text-blue-100/85 mt-1">
                {onlineGameOver?.subtitle ?? g.result?.reason}
              </p>
            </div>

            {g.result && onlineGameOver?.reason !== 'resign' && onlineGameOver?.reason !== 'disconnect' && (
              <div className="w-full rounded-2xl bg-[#052654] border border-white/15 divide-y divide-white/10 text-xs tabular-nums">
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-semibold text-white min-w-0">
                    <span className="w-3 h-3 rounded-full bg-[#f6ecd2] border border-amber-800/60 shrink-0" />
                    <span className="truncate">{g.config.whiteName}</span>
                  </span>
                  <span className="text-amber-300 font-bold shrink-0">
                    {g.result.scores.whiteCoins} + {g.result.scores.whiteQueenBonus} = {g.result.scores.whiteTotal}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-semibold text-white min-w-0">
                    <span className="w-3 h-3 rounded-full bg-[#2a211b] border border-amber-200/50 shrink-0" />
                    <span className="truncate">{g.config.blackName}</span>
                  </span>
                  <span className="text-amber-300 font-bold shrink-0">
                    {g.result.scores.blackCoins} + {g.result.scores.blackQueenBonus} = {g.result.scores.blackTotal}
                  </span>
                </div>
              </div>
            )}

            <div className="w-full flex flex-col gap-2">
              {isOnlineSession ? (
                <>
                  {!isOnlineSpectator && (
                    <button
                      type="button"
                      data-testid="carrom-rematch-btn"
                      disabled={iAcceptedRematch}
                      onClick={() => online.sendRematch()}
                      className={`w-full h-11 rounded-xl font-display font-bold text-base flex items-center justify-center gap-2 border transition-colors ${
                        iAcceptedRematch
                          ? 'bg-slate-600/60 border-white/15 text-blue-100/80 cursor-default'
                          : 'bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 border-emerald-200/80 cursor-pointer'
                      }`}
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>
                        {iAcceptedRematch
                          ? `Waiting for rematch (${rematchAccepted.length}/2)…`
                          : rematchAccepted.length > 0
                            ? `Accept Rematch (${rematchAccepted.length}/2)`
                            : 'Rematch'}
                      </span>
                    </button>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        online.leaveRoom();
                        setScreen('hub');
                      }}
                      className="h-10 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-white text-xs font-semibold cursor-pointer"
                    >
                      Leave Room
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        online.leaveRoom();
                        onBackHome();
                      }}
                      className="h-10 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Home className="w-3.5 h-3.5" />
                      <span>Home</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="carrom-rematch-btn"
                    onClick={handleRestartMatch}
                    className="w-full h-11 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 font-display font-bold text-base flex items-center justify-center gap-2 border border-emerald-200/80 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Rematch</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setScreen('hub')}
                      className="h-10 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-white text-xs font-semibold cursor-pointer"
                    >
                      Setup
                    </button>
                    <button
                      type="button"
                      onClick={onBackHome}
                      className="h-10 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Home className="w-3.5 h-3.5" />
                      <span>Home</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {fatalOverlay}
    </div>
  );
}
