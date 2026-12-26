import {
  ArrowLeft,
  BookOpen,
  Eye,
  LogOut,
  MessageSquare,
  RotateCcw,
  Settings,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSuppressThemeMusic } from '../audio/themeMusic';
import { ProfileButton } from '../components/ProfileButton';
import type { UserProfile } from '../profile/profileStore';
import { OnlinePoolLobby } from './OnlinePoolLobby';
import { PoolChatPanel } from './PoolChat';
import {
  generatePoolRoomCode,
  POOL_MODE_LABELS,
  type PoolMatchMode,
  type PoolOnlineAimPreview,
  type PoolOnlineRoomSnapshot,
  type PoolOnlineShotEvent,
} from './onlineProtocol';
import { planPoolAiShot } from './poolAI';
import { poolAudio } from './poolAudio';
import { PoolBoard } from './PoolBoard';
import { PoolHub } from './PoolHub';
import {
  canPlaceCueBall,
  clonePoolBalls,
  createShotTelemetry,
  getBallById,
  launchCueBall,
  stepPoolPhysics,
} from './poolPhysics';
import {
  createNewPoolGame,
  evaluatePoolShot,
  getGroupBallIds,
  isPlayerOnEightBall,
} from './poolRules';
import {
  MAX_REPLAY_SHOTS,
  recordPoolMatch,
  type PoolReplayData,
  type PoolReplayReason,
  type PoolReplayShot,
} from './poolStats';
import { loadPoolTheme, POOL_THEMES, savePoolTheme } from './poolThemes';
import {
  CUE_BALL_ID,
  EIGHT_BALL_ID,
  FIXED_DT,
  PHYSICS_SUBSTEPS,
  POOL_AI_LEVELS,
  POOL_BALL_COLORS,
  POOL_POCKETS,
  type PoolAiDifficulty,
  type PoolBall,
  type PoolBreakChoice,
  type PoolConfig,
  type PoolGameMode,
  type PoolGameState,
  type PoolPlayerId,
  type PoolPocketingAnimation,
  type PoolShotTelemetry,
  type PoolThemeId,
} from './poolTypes';
import { useOnlinePoolRoom } from './useOnlinePoolRoom';

interface PoolGameProps {
  profile: UserProfile | null;
  initialOnlineRoomCode?: string;
  onRoomUnavailable?: (message: string) => void;
  onBackHome: () => void;
  onOpenProfile?: () => void;
}

function MiniPoolBall({
  ballId,
  pocketed,
  highlight = false,
  sizeClass = 'w-[19px] h-[19px] min-[390px]:w-5 min-[390px]:h-5 sm:w-[22px] sm:h-[22px]',
}: {
  ballId: number;
  pocketed: boolean;
  highlight?: boolean;
  sizeClass?: string;
}) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const color = POOL_BALL_COLORS[ballId] ?? '#64748b';
  const isStripe = ballId >= 9 && ballId <= 15;
  const isEight = ballId === EIGHT_BALL_ID;
  const isTwoDigit = ballId >= 10;

  if (pocketed) {
    return (
      <span
        title={`Ball ${ballId} (pocketed)`}
        aria-label={`Ball ${ballId} pocketed`}
        className={`${sizeClass} relative inline-flex items-center justify-center rounded-full shrink-0 bg-[#03152e]/85 border border-dashed border-white/20 shadow-[inset_0_1px_3px_rgba(0,0,0,0.65)]`}
      >
        <span
          className="text-[8px] font-bold text-white/20 leading-none select-none tabular-nums"
          aria-hidden="true"
        >
          {ballId}
        </span>
      </span>
    );
  }

  return (
    <span
      title={`Ball ${ballId}`}
      aria-label={`Ball ${ballId}`}
      className={`${sizeClass} relative inline-flex items-center justify-center rounded-full shrink-0 ${
        highlight ? 'ring-2 ring-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.75)]' : ''
      }`}
    >
      <svg
        viewBox="0 0 32 32"
        className="w-full h-full drop-shadow-[0_1.5px_2px_rgba(0,0,0,0.55)]"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={`mb-clip-${uid}`}>
            <circle cx="16" cy="16" r="14.6" />
          </clipPath>
          <radialGradient id={`mb-shade-${uid}`} cx="34%" cy="28%" r="72%">
            <stop offset="0%" stopColor={isEight ? '#64748b' : '#ffffff'} stopOpacity={isEight ? '0.45' : '0.32'} />
            <stop offset="48%" stopColor="#000000" stopOpacity="0" />
            <stop offset="82%" stopColor="#000000" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.54" />
          </radialGradient>
        </defs>

        {/* Sphere base */}
        <g clipPath={`url(#mb-clip-${uid})`}>
          {isStripe ? (
            <>
              <rect x="0" y="0" width="32" height="32" fill="#f8fafc" />
              <rect x="0" y="7.2" width="32" height="17.6" fill={color} />
            </>
          ) : (
            <rect x="0" y="0" width="32" height="32" fill={isEight ? '#111827' : color} />
          )}

          {/* Soft 3D spherical shading & bottom inner shadow */}
          <circle cx="16" cy="16" r="14.8" fill={`url(#mb-shade-${uid})`} />

          {/* Top-left glossy specular highlight */}
          <ellipse
            cx="11.2"
            cy="8.6"
            rx="5.2"
            ry="2.6"
            transform="rotate(-28 11.2 8.6)"
            fill="rgba(255,255,255,0.58)"
          />
        </g>

        {/* White center number badge */}
        <circle
          cx="16"
          cy="16.2"
          r="8.2"
          fill="#ffffff"
          stroke={isStripe ? 'rgba(15,23,42,0.28)' : isEight ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.16)'}
          strokeWidth="0.9"
        />
        <text
          x="16"
          y="16.9"
          textAnchor="middle"
          dominantBaseline="central"
          fill="#0f172a"
          fontSize={isTwoDigit ? '10.6' : '12.6'}
          fontWeight="900"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing={isTwoDigit ? '-0.6' : '0'}
        >
          {ballId}
        </text>

        {/* Thin crisp outer rim */}
        <circle
          cx="16"
          cy="16"
          r="14.6"
          fill="none"
          stroke={highlight ? '#fde68a' : 'rgba(0,0,0,0.45)'}
          strokeWidth={highlight ? '1.3' : '1'}
        />
      </svg>
    </span>
  );
}

function PlayerHudCard({
  name,
  group,
  balls,
  isActive,
  accentColor,
  shooterLabel,
  isShooterYou,
}: {
  name: string;
  group: 'solids' | 'stripes' | null;
  balls: ReadonlyArray<PoolBall>;
  isActive: boolean;
  accentColor: string;
  shooterLabel?: string | null;
  isShooterYou?: boolean;
}) {
  const groupIds = group ? getGroupBallIds(group) : [];
  const onEight = isPlayerOnEightBall(balls, group);
  const remainingCount = group
    ? groupIds.filter((id) => {
        const b = balls.find((ball) => ball.id === id);
        return Boolean(b && !b.pocketed);
      }).length
    : null;

  return (
    <div
      className={`min-w-0 flex-1 rounded-2xl px-2 py-2 sm:px-3.5 sm:py-2.5 border-2 transition-all ${
        isActive
          ? 'bg-[#0b3c7d]/95 border-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.38)]'
          : 'bg-[#052654]/80 border-white/15 opacity-85'
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              isActive ? 'animate-pulse ring-2 ring-amber-200/70' : ''
            }`}
            style={{ backgroundColor: accentColor }}
            aria-hidden="true"
          />
          <span className="font-display text-xs sm:text-sm font-bold text-white truncate">
            {name}
          </span>
          {shooterLabel && (
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase shrink-0 ${
                isShooterYou
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-amber-400/20 border border-amber-300/50 text-amber-100'
              }`}
            >
              {shooterLabel}
            </span>
          )}
        </div>

        <span
          className={`text-[9.5px] sm:text-[10px] font-bold uppercase tracking-wide shrink-0 px-1.5 py-0.5 rounded-md ${
            onEight
              ? 'bg-amber-400 text-slate-950'
              : group === 'solids'
                ? 'bg-amber-500/25 text-amber-200 border border-amber-300/40'
                : group === 'stripes'
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-300/40'
                  : 'bg-white/10 text-blue-100/75'
          }`}
        >
          {onEight
            ? '8-Ball'
            : group === 'solids'
              ? `Solids (${remainingCount})`
              : group === 'stripes'
                ? `Stripes (${remainingCount})`
                : 'Open'}
        </span>
      </div>

      {/* Mini 3D ball slots */}
      <div className="mt-1.5 flex items-center flex-nowrap gap-[2px] min-[390px]:gap-[3px] sm:gap-1 min-h-[22px] overflow-hidden">
        {group ? (
          onEight ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <MiniPoolBall
                ballId={EIGHT_BALL_ID}
                pocketed={false}
                highlight
                sizeClass="w-[21px] h-[21px] sm:w-[22px] sm:h-[22px]"
              />
              <span className="text-[11px] font-semibold text-amber-200 truncate">
                Pocket the 8-ball!
              </span>
            </div>
          ) : (
            groupIds.map((id) => {
              const b = balls.find((ball) => ball.id === id);
              return <MiniPoolBall key={id} ballId={id} pocketed={Boolean(b?.pocketed)} />;
            })
          )
        ) : (
          <span className="text-[10px] text-blue-100/55 truncate">
            Sink a ball to claim group
          </span>
        )}
      </div>
    </div>
  );
}

function normalizeAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function PoolGame({
  profile,
  initialOnlineRoomCode,
  onRoomUnavailable,
  onBackHome,
  onOpenProfile,
}: PoolGameProps) {
  const [screen, setScreen] = useState<'hub' | 'play'>('hub');
  const [gameMode, setGameMode] = useState<PoolGameMode>(initialOnlineRoomCode ? 'online' : 'local');
  const [p1Name, setP1Name] = useState(() => profile?.name || 'Player 1');
  const [p2Name, setP2Name] = useState('Player 2');
  const [aiDifficulty, setAiDifficulty] = useState<PoolAiDifficulty>('casual');
  const [breakChoice, setBreakChoice] = useState<PoolBreakChoice>('player');
  const [themeId, setThemeId] = useState<PoolThemeId>(() => loadPoolTheme());
  const [muted, setMuted] = useState<boolean>(() => poolAudio.isMuted());

  const gameRef = useRef<PoolGameState>(
    createNewPoolGame({ mode: 'local', p1Name: profile?.name || 'Player 1', p2Name: 'Player 2' }),
  );
  const telemetryRef = useRef<PoolShotTelemetry | null>(null);
  const preShotBallsRef = useRef<PoolBall[] | null>(null);
  const preShotShooterRef = useRef<PoolPlayerId>('p1');
  const pocketAnimsRef = useRef<PoolPocketingAnimation[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const accumulatorRef = useRef<number>(0);

  // Per-match stats tracking & duplicate-record guard
  const matchIdRef = useRef<string>('');
  const recordedMatchIdRef = useRef<string>('');
  const humanBallsPocketedRef = useRef<number>(0);
  const humanFoulsRef = useRef<number>(0);
  const replayShotsRef = useRef<PoolReplayShot[]>([]);
  const pendingShotMetaRef = useRef<{
    shooterSide: PoolPlayerId;
    shooterName: string;
    angle: number;
    power: number;
    cuePlacement?: { x: number; y: number };
    preGameState?: PoolGameState;
  } | null>(null);

  // Online sync & stats/replay refs
  const isOnlineRef = useRef<boolean>(false);
  const pendingOnlineSnapshotRef = useRef<PoolOnlineRoomSnapshot | null>(null);
  const lastProcessedShotSeqRef = useRef<number>(0);
  const lastOnlineGameNumberRef = useRef<number>(0);
  const onlineShotInFlightRef = useRef<boolean>(false);
  const onlineAutoEnteredRef = useRef<boolean>(false);
  const onlineSnapshotRef = useRef<PoolOnlineRoomSnapshot | null>(null);
  const onlineTeamBallsRef = useRef<number>(0);
  const onlineTeamFoulsRef = useRef<number>(0);
  const onlineReplayShotsRef = useRef<PoolReplayShot[]>([]);
  const onlineReplayCompleteRef = useRef<boolean>(false);
  const onlineRecordedMatchIdRef = useRef<string>('');

  // AI animation & timer refs
  const aiTimersRef = useRef<number[]>([]);
  const aiRafRef = useRef<number | null>(null);
  const aiRunTokenRef = useRef<number>(0);
  const aiActiveRef = useRef<boolean>(false);
  const aimAngleRef = useRef<number>(0);
  const externalStrikeSeqRef = useRef<number>(0);

  const [renderVersion, setRenderVersion] = useState(0);
  const [aimAngle, setAimAngleState] = useState<number>(0);
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [aiPullPower, setAiPullPower] = useState<number | null>(null);
  const [remotePower, setRemotePower] = useState<number | null>(null);
  const [externalStrike, setExternalStrike] = useState<{
    id: number;
    angle: number;
    power: number;
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'setup' | 'restart' | 'home' | 'leave' | null>(null);
  const [showFinishBanner, setShowFinishBanner] = useState(false);
  const [showResultCard, setShowResultCard] = useState(false);
  const [onlineHubError, setOnlineHubError] = useState<string | null>(null);
  const resultTimerRef = useRef<number | null>(null);
  const settingsRef = useRef<HTMLDivElement | null>(null);

  const setAimAngle = useCallback((angle: number) => {
    aimAngleRef.current = angle;
    setAimAngleState(angle);
  }, []);

  const stopAiSequence = useCallback(() => {
    aiRunTokenRef.current += 1;
    aiActiveRef.current = false;
    for (const tid of aiTimersRef.current) {
      window.clearTimeout(tid);
    }
    aiTimersRef.current = [];
    if (aiRafRef.current !== null) {
      cancelAnimationFrame(aiRafRef.current);
      aiRafRef.current = null;
    }
    setAiStatus(null);
    setAiPullPower(null);
  }, []);

  const stopPhysicsLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    accumulatorRef.current = 0;
    lastFrameMsRef.current = 0;
  }, []);

  const clearResultTimer = useCallback(() => {
    if (resultTimerRef.current !== null) {
      window.clearTimeout(resultTimerRef.current);
      resultTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopAiSequence();
      stopPhysicsLoop();
      clearResultTimer();
    };
  }, [clearResultTimer, stopAiSequence, stopPhysicsLoop]);

  // Close settings popover on outside tap or Escape key
  useEffect(() => {
    if (!settingsOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [settingsOpen]);

  const handleChangeTheme = useCallback((next: PoolThemeId) => {
    setThemeId(next);
    savePoolTheme(next);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted(poolAudio.toggleMute());
  }, []);

  const aimAtRack = useCallback(
    (balls: ReadonlyArray<PoolBall>) => {
      const cue = getBallById(balls, CUE_BALL_ID);
      const apex = getBallById(balls, 1) ?? balls.find((b) => !b.pocketed && b.id !== CUE_BALL_ID);
      if (cue && apex) {
        setAimAngle(Math.atan2(apex.y - cue.y, apex.x - cue.x));
      } else {
        setAimAngle(0);
      }
    },
    [setAimAngle],
  );

  const startMatch = useCallback(
    (config: PoolConfig) => {
      stopAiSequence();
      stopPhysicsLoop();
      clearResultTimer();
      pocketAnimsRef.current = [];
      telemetryRef.current = null;
      preShotBallsRef.current = null;
      setExternalStrike(null);

      matchIdRef.current = `pool-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      recordedMatchIdRef.current = '';
      humanBallsPocketedRef.current = 0;
      humanFoulsRef.current = 0;
      replayShotsRef.current = [];
      pendingShotMetaRef.current = null;

      setGameMode(config.mode);
      if (config.mode === 'ai') {
        const humanName = config.aiSide === 'p1' ? config.p2Name : config.p1Name;
        setP1Name(humanName);
        if (config.aiDifficulty) setAiDifficulty(config.aiDifficulty);
        if (config.breakChoice) setBreakChoice(config.breakChoice);
      } else {
        setP1Name(config.p1Name);
        setP2Name(config.p2Name);
      }

      const next = createNewPoolGame(config);
      gameRef.current = next;
      aimAtRack(next.balls);
      setShowResultCard(false);
      setSettingsOpen(false);
      setScreen('play');
      setRenderVersion((v) => v + 1);
    },
    [aimAtRack, clearResultTimer, stopAiSequence, stopPhysicsLoop],
  );

  const handleRestartMatch = useCallback(() => {
    const cfg = gameRef.current.config;
    if (cfg.mode === 'ai') {
      const choice = cfg.breakChoice ?? breakChoice;
      const diff = cfg.aiDifficulty ?? aiDifficulty;
      const diffLabel = POOL_AI_LEVELS.find((l) => l.id === diff)?.label ?? 'Casual';
      const humanName = cfg.aiSide === 'p1' ? cfg.p2Name : cfg.p1Name;
      const botName = `AI (${diffLabel})`;
      const aiBreaks =
        choice === 'ai' ? true : choice === 'player' ? false : Math.random() < 0.5;
      startMatch({
        mode: 'ai',
        p1Name: aiBreaks ? botName : humanName,
        p2Name: aiBreaks ? humanName : botName,
        aiSide: aiBreaks ? 'p1' : 'p2',
        aiDifficulty: diff,
        breakChoice: choice,
      });
      return;
    }
    startMatch(cfg);
  }, [aiDifficulty, breakChoice, startMatch]);

  // Forward ref for triggering AI turn right after physics settles
  const maybeScheduleAiRef = useRef<() => void>(() => {});

  const scheduleFinishTransition = useCallback(
    (delayMs = 1050) => {
      clearResultTimer();
      if (prefersReducedMotion()) {
        setShowFinishBanner(false);
        setShowResultCard(true);
        return;
      }
      setShowFinishBanner(true);
      setShowResultCard(false);
      resultTimerRef.current = window.setTimeout(() => {
        resultTimerRef.current = null;
        setShowFinishBanner(false);
        setShowResultCard(true);
      }, delayMs);
    },
    [clearResultTimer],
  );

  const recordFinishedOnlineMatch = useCallback(
    (snap: PoolOnlineRoomSnapshot, nextState: PoolGameState) => {
      // Spectators must NEVER record online stats or replays
      if (snap.yourRole !== 'player' || snap.yourTeam === null) return;
      if (snap.status !== 'finished') return;

      const matchId = `online-${snap.roomCode}-${snap.gameNumber}`;
      if (onlineRecordedMatchIdRef.current === matchId) return;
      onlineRecordedMatchIdRef.current = matchId;

      const mySide: PoolPlayerId = snap.yourTeam === 0 ? 'p1' : 'p2';
      const oppSide: PoolPlayerId = snap.yourTeam === 0 ? 'p2' : 'p1';
      const winnerSide: PoolPlayerId = snap.gameOver
        ? snap.gameOver.winnerTeam === 0
          ? 'p1'
          : 'p2'
        : (nextState.result?.winner ?? 'p1');
      const reason: PoolReplayReason =
        snap.gameOver?.reason ?? nextState.result?.reason ?? 'legal_8ball';
      const humanWon = winnerSide === mySide;
      const oppLabel = nextState.players[oppSide].name;

      const canAttachReplay =
        onlineReplayCompleteRef.current &&
        onlineReplayShotsRef.current.length > 0 &&
        onlineReplayShotsRef.current.length === nextState.shotCount;

      const replay: PoolReplayData | undefined = canAttachReplay
        ? {
            p1Name: nextState.players.p1.name,
            p2Name: nextState.players.p2.name,
            mode: 'online',
            matchMode: snap.matchMode,
            winnerSide,
            reason,
            shots: [...onlineReplayShotsRef.current],
          }
        : undefined;

      recordPoolMatch({
        id: matchId,
        mode: 'online',
        matchMode: snap.matchMode,
        result: humanWon ? 'win' : 'loss',
        opponentLabel: oppLabel,
        shotCount: nextState.shotCount,
        ballsPocketed: onlineTeamBallsRef.current,
        foulsCommitted: onlineTeamFoulsRef.current,
        cleanEightBallWin: humanWon && reason === 'legal_8ball',
        replay,
      });
    },
    [],
  );

  // Fixed-timestep 60 Hz physics loop
  const runPhysicsLoop = useCallback(() => {
    const step = (nowMs: number) => {
      if (lastFrameMsRef.current === 0) {
        lastFrameMsRef.current = nowMs;
      }
      const frameDt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMsRef.current) / 1000));
      lastFrameMsRef.current = nowMs;
      accumulatorRef.current += frameDt;

      // Advance pocket shrink animations
      if (pocketAnimsRef.current.length > 0) {
        pocketAnimsRef.current = pocketAnimsRef.current
          .map((a) => ({ ...a, progress: a.progress + frameDt * 3.8 }))
          .filter((a) => a.progress < 1);
      }

      const g = gameRef.current;
      const telemetry = telemetryRef.current;
      let settledNow = false;

      if (g.turnPhase === 'moving' && telemetry) {
        while (accumulatorRef.current >= FIXED_DT) {
          accumulatorRef.current -= FIXED_DT;
          const res = stepPoolPhysics(g.balls, FIXED_DT, PHYSICS_SUBSTEPS, telemetry);

          for (const ev of res.events) {
            if (ev.type === 'ball_hit') {
              poolAudio.playBallHit(ev.intensity);
            } else if (ev.type === 'rail_hit') {
              poolAudio.playRailHit(ev.intensity);
            } else if (ev.type === 'pocket') {
              poolAudio.playPocketDrop();
              const pocket = POOL_POCKETS.find((p) => p.id === ev.pocketId);
              if (pocket) {
                pocketAnimsRef.current.push({
                  ballId: ev.ballId,
                  startX: ev.x,
                  startY: ev.y,
                  targetX: pocket.x,
                  targetY: pocket.y,
                  progress: 0,
                });
              }
            }
          }

          if (res.settled) {
            settledNow = true;
            break;
          }
        }
      }

      if (settledNow && telemetry && preShotBallsRef.current) {
        if (isOnlineRef.current) {
          // Online mode: apply server-authoritative post-shot state
          const authoritative = pendingOnlineSnapshotRef.current;
          const pendingMeta = pendingShotMetaRef.current;
          const shotTeam = preShotShooterRef.current === 'p1' ? 0 : 1;
          pendingOnlineSnapshotRef.current = null;
          pendingShotMetaRef.current = null;
          onlineShotInFlightRef.current = false;

          let shotNote: string | undefined;
          let shotFoul = false;
          let pocketedCount = telemetry.pocketedBallIds.filter((id) => id !== CUE_BALL_ID).length;

          if (pendingMeta?.preGameState) {
            try {
              const evalRes = evaluatePoolShot(
                pendingMeta.preGameState,
                preShotBallsRef.current,
                g.balls,
                telemetry,
              );
              shotNote = evalRes.summary.message;
              shotFoul = evalRes.summary.foul;
              pocketedCount = evalRes.summary.pocketedObjectIds.filter(
                (id) => id !== CUE_BALL_ID,
              ).length;
            } catch {
              shotNote = authoritative?.gameState.statusMessage ?? undefined;
              shotFoul = authoritative?.gameState.statusTone === 'foul';
            }
          } else if (authoritative) {
            shotNote = authoritative.gameState.statusMessage ?? undefined;
            shotFoul = authoritative.gameState.statusTone === 'foul';
          }

          if (pendingMeta && onlineReplayCompleteRef.current && onlineReplayShotsRef.current.length < MAX_REPLAY_SHOTS) {
            const shotRecord: PoolReplayShot = {
              shooterSide: pendingMeta.shooterSide,
              shooterName: pendingMeta.shooterName,
              angle: pendingMeta.angle,
              power: pendingMeta.power,
            };
            if (pendingMeta.cuePlacement) shotRecord.cuePlacement = pendingMeta.cuePlacement;
            if (shotNote) shotRecord.note = shotNote.slice(0, 80);
            if (shotFoul) shotRecord.foul = true;
            onlineReplayShotsRef.current.push(shotRecord);
          }

          if (
            authoritative &&
            authoritative.yourRole === 'player' &&
            authoritative.yourTeam !== null &&
            authoritative.yourTeam === shotTeam
          ) {
            onlineTeamBallsRef.current += pocketedCount;
            if (shotFoul) {
              onlineTeamFoulsRef.current += 1;
            }
          }

          telemetryRef.current = null;
          preShotBallsRef.current = null;

          if (authoritative) {
            const nextState: PoolGameState = {
              ...authoritative.gameState,
              balls: clonePoolBalls(authoritative.gameState.balls),
            };
            gameRef.current = nextState;
            if (nextState.turnPhase === 'gameover') {
              poolAudio.playWin();
              recordFinishedOnlineMatch(authoritative, nextState);
              scheduleFinishTransition(1100);
            } else {
              if (nextState.statusTone === 'foul') {
                poolAudio.playFoul();
              }
              aimAtRack(nextState.balls);
            }
          }
        } else {
          const shooter = preShotShooterRef.current;
          const pendingMeta = pendingShotMetaRef.current;
          pendingShotMetaRef.current = null;
          const { nextState, summary } = evaluatePoolShot(
            g,
            preShotBallsRef.current,
            g.balls,
            telemetry,
          );

          if (pendingMeta && replayShotsRef.current.length < MAX_REPLAY_SHOTS) {
            const shotRecord: PoolReplayShot = {
              shooterSide: pendingMeta.shooterSide,
              shooterName: pendingMeta.shooterName,
              angle: pendingMeta.angle,
              power: pendingMeta.power,
            };
            if (pendingMeta.cuePlacement) shotRecord.cuePlacement = pendingMeta.cuePlacement;
            if (summary.message) shotRecord.note = summary.message.slice(0, 80);
            if (summary.foul) shotRecord.foul = true;
            replayShotsRef.current.push(shotRecord);
          }

          // Track stats for human (or P1 in local)
          const trackedPlayer: PoolPlayerId =
            nextState.config.mode === 'ai' && nextState.config.aiSide === 'p1' ? 'p2' : 'p1';
          if (shooter === trackedPlayer) {
            humanBallsPocketedRef.current += summary.pocketedObjectIds.filter(
              (id) => id !== CUE_BALL_ID,
            ).length;
            if (summary.foul) {
              humanFoulsRef.current += 1;
            }
          }

          gameRef.current = nextState;
          telemetryRef.current = null;
          preShotBallsRef.current = null;

          if (nextState.turnPhase === 'gameover' && nextState.result) {
            poolAudio.playWin();
            stopAiSequence();

            // Record lifetime stats strictly once per finished match
            const matchId = matchIdRef.current;
            if (matchId && recordedMatchIdRef.current !== matchId && nextState.config.mode !== 'online') {
              recordedMatchIdRef.current = matchId;
              const humanWon = nextState.result.winner === trackedPlayer;
              const diff = nextState.config.aiDifficulty ?? 'casual';
              const oppLabel =
                nextState.config.mode === 'ai'
                  ? nextState.players[nextState.config.aiSide ?? 'p2'].name
                  : nextState.players.p2.name;

              const replay: PoolReplayData | undefined =
                replayShotsRef.current.length > 0
                  ? {
                      p1Name: nextState.players.p1.name,
                      p2Name: nextState.players.p2.name,
                      mode: nextState.config.mode,
                      winnerSide: nextState.result.winner,
                      reason: nextState.result.reason,
                      shots: [...replayShotsRef.current],
                    }
                  : undefined;

              recordPoolMatch({
                id: matchId,
                mode: nextState.config.mode,
                result: humanWon ? 'win' : 'loss',
                opponentLabel: oppLabel,
                difficulty: nextState.config.mode === 'ai' ? diff : undefined,
                shotCount: nextState.shotCount,
                ballsPocketed: humanBallsPocketedRef.current,
                foulsCommitted: humanFoulsRef.current,
                cleanEightBallWin: humanWon && nextState.result.reason === 'legal_8ball',
                replay,
              });
            }

            scheduleFinishTransition(680);
          } else {
            if (summary.foul) {
              poolAudio.playFoul();
            }
            // Gently re-aim toward a valid ball for the next shooter
            const cue = getBallById(nextState.balls, CUE_BALL_ID);
            const group = nextState.players[nextState.currentTurn].group;
            const preferred =
              nextState.balls.find((b) => {
                if (b.pocketed || b.id === CUE_BALL_ID) return false;
                if (!group) return b.id !== EIGHT_BALL_ID;
                if (isPlayerOnEightBall(nextState.balls, group)) return b.id === EIGHT_BALL_ID;
                return group === 'solids' ? b.id >= 1 && b.id <= 7 : b.id >= 9 && b.id <= 15;
              }) ?? nextState.balls.find((b) => !b.pocketed && b.id !== CUE_BALL_ID);
            if (cue && preferred) {
              setAimAngle(Math.atan2(preferred.y - cue.y, preferred.x - cue.x));
            }
            maybeScheduleAiRef.current();
          }
        }
      }

      setRenderVersion((v) => v + 1);

      if (gameRef.current.turnPhase === 'moving' || pocketAnimsRef.current.length > 0) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        lastFrameMsRef.current = 0;
        accumulatorRef.current = 0;
      }
    };

    if (rafRef.current === null) {
      lastFrameMsRef.current = 0;
      accumulatorRef.current = 0;
      rafRef.current = requestAnimationFrame(step);
    }
  }, [aimAtRack, recordFinishedOnlineMatch, scheduleFinishTransition, setAimAngle, stopAiSequence]);

  const applyOnlineSnapshot = useCallback(
    (snap: PoolOnlineRoomSnapshot) => {
      onlineSnapshotRef.current = snap;
      const isNewGame = snap.gameNumber !== lastOnlineGameNumberRef.current;
      if (isNewGame) {
        lastOnlineGameNumberRef.current = snap.gameNumber;
        lastProcessedShotSeqRef.current = snap.lastShot?.seq ?? 0;
        onlineShotInFlightRef.current = false;
        pendingOnlineSnapshotRef.current = null;
        pendingShotMetaRef.current = null;
        onlineTeamBallsRef.current = 0;
        onlineTeamFoulsRef.current = 0;
        onlineReplayShotsRef.current = [];
        onlineReplayCompleteRef.current =
          snap.status === 'waiting' ||
          (snap.status === 'playing' && snap.gameState.shotCount === 0 && !snap.lastShot);
        onlineRecordedMatchIdRef.current = '';
        stopPhysicsLoop();
        clearResultTimer();
        pocketAnimsRef.current = [];
        telemetryRef.current = null;
        preShotBallsRef.current = null;
        setShowFinishBanner(false);
        setShowResultCard(false);
        setRemotePower(null);
      }

      if (snap.status === 'waiting') {
        setShowFinishBanner(false);
        setShowResultCard(false);
        setRemotePower(null);
        return;
      }

      setScreen('play');
      setGameMode('online');

      if (onlineShotInFlightRef.current) {
        pendingOnlineSnapshotRef.current = snap;
        return;
      }

      const nextState: PoolGameState = {
        ...snap.gameState,
        balls: clonePoolBalls(snap.gameState.balls),
      };
      gameRef.current = nextState;

      if (isNewGame) {
        aimAtRack(nextState.balls);
      }

      if (snap.status === 'finished' && nextState.turnPhase === 'gameover') {
        recordFinishedOnlineMatch(snap, nextState);
        if (!showResultCard && !resultTimerRef.current) {
          scheduleFinishTransition(900);
        }
      } else if (snap.status === 'playing') {
        setShowFinishBanner(false);
        setShowResultCard(false);
      }

      setRenderVersion((v) => v + 1);
    },
    [
      aimAtRack,
      clearResultTimer,
      recordFinishedOnlineMatch,
      scheduleFinishTransition,
      showResultCard,
      stopPhysicsLoop,
    ],
  );

  const replayOnlineShot = useCallback(
    (shot: PoolOnlineShotEvent, snap: PoolOnlineRoomSnapshot) => {
      onlineSnapshotRef.current = snap;
      if (snap.gameNumber !== lastOnlineGameNumberRef.current) {
        lastOnlineGameNumberRef.current = snap.gameNumber;
        lastProcessedShotSeqRef.current = 0;
        onlineTeamBallsRef.current = 0;
        onlineTeamFoulsRef.current = 0;
        onlineReplayShotsRef.current = [];
        onlineReplayCompleteRef.current = shot.seq === 1;
        onlineRecordedMatchIdRef.current = '';
      }
      if (shot.seq <= lastProcessedShotSeqRef.current) {
        applyOnlineSnapshot(snap);
        return;
      }
      if (
        shot.seq !== lastProcessedShotSeqRef.current + 1 ||
        (shot.seq > 1 && onlineReplayShotsRef.current.length === 0)
      ) {
        onlineReplayCompleteRef.current = false;
      }
      lastProcessedShotSeqRef.current = shot.seq;
      pendingOnlineSnapshotRef.current = snap;
      onlineShotInFlightRef.current = true;
      setRemotePower(null);

      // Capture pre-shot metadata for online stats & replay before mutating state
      const preGame = gameRef.current;
      const shooterSide: PoolPlayerId = shot.shooterTeam === 0 ? 'p1' : 'p2';
      const hadBallInHand = preGame.ballInHand !== 'none';
      const preGameClone: PoolGameState = {
        ...preGame,
        balls: clonePoolBalls(shot.preBalls),
        currentTurn: shooterSide,
        turnPhase: 'moving',
        ballInHand: 'none',
      };

      // Replay deterministically from authoritative preBalls
      stopPhysicsLoop();
      pocketAnimsRef.current = [];
      const replayBalls = clonePoolBalls(shot.preBalls);
      const cue = getBallById(replayBalls, CUE_BALL_ID);
      if (cue) {
        cue.x = shot.cueX;
        cue.y = shot.cueY;
        cue.pocketed = false;
      }

      if (!launchCueBall(replayBalls, { angle: shot.angle, power: shot.power })) {
        onlineShotInFlightRef.current = false;
        applyOnlineSnapshot(snap);
        return;
      }

      poolAudio.playCueStrike(shot.power);
      externalStrikeSeqRef.current += 1;
      setExternalStrike({
        id: externalStrikeSeqRef.current,
        angle: shot.angle,
        power: shot.power,
      });

      pendingShotMetaRef.current = {
        shooterSide,
        shooterName: shot.shooterName,
        angle: shot.angle,
        power: shot.power,
        cuePlacement: hadBallInHand ? { x: shot.cueX, y: shot.cueY } : undefined,
        preGameState: preGameClone,
      };
      preShotBallsRef.current = clonePoolBalls(shot.preBalls);
      preShotShooterRef.current = shooterSide;
      telemetryRef.current = createShotTelemetry();
      gameRef.current = {
        ...gameRef.current,
        balls: replayBalls,
        turnPhase: 'moving',
        ballInHand: 'none',
        statusMessage: null,
      };
      setScreen('play');
      setRenderVersion((v) => v + 1);
      runPhysicsLoop();
    },
    [applyOnlineSnapshot, runPhysicsLoop, stopPhysicsLoop],
  );

  const handleRemoteAimPreview = useCallback(
    (preview: PoolOnlineAimPreview) => {
      const snap = onlineSnapshotRef.current;
      if (!snap || snap.status !== 'playing' || onlineShotInFlightRef.current) return;
      if (preview.shooterId === snap.yourId) return;
      if (!Number.isFinite(preview.angle)) return;
      setAimAngle(preview.angle);
      setRemotePower(
        preview.power !== null && Number.isFinite(preview.power) ? preview.power : null,
      );
      if (
        preview.ballInHand &&
        Number.isFinite(preview.cueX) &&
        Number.isFinite(preview.cueY)
      ) {
        const cue = getBallById(gameRef.current.balls, CUE_BALL_ID);
        if (cue) {
          cue.x = preview.cueX;
          cue.y = preview.cueY;
          setRenderVersion((v) => v + 1);
        }
      }
    },
    [setAimAngle],
  );

  const handleOnlineFatalExit = useCallback(
    (message: string) => {
      isOnlineRef.current = false;
      onlineShotInFlightRef.current = false;
      pendingOnlineSnapshotRef.current = null;
      stopPhysicsLoop();
      clearResultTimer();
      setScreen('hub');
      setOnlineHubError(message);
      onRoomUnavailable?.(message);
    },
    [clearResultTimer, onRoomUnavailable, stopPhysicsLoop],
  );

  const online = useOnlinePoolRoom({
    profile,
    delegateFatalRedirect: Boolean(onRoomUnavailable),
    onShotEvent: replayOnlineShot,
    onAimPreview: handleRemoteAimPreview,
    onSnapshotSync: applyOnlineSnapshot,
    onFatalExit: handleOnlineFatalExit,
  });

  isOnlineRef.current = Boolean(online.activeRoom);

  useEffect(() => {
    if (!initialOnlineRoomCode || onlineAutoEnteredRef.current) return;
    onlineAutoEnteredRef.current = true;
    setGameMode('online');
    setOnlineHubError(null);
    online.enterRoom({
      roomCode: initialOnlineRoomCode,
      mode: 'join',
      matchMode: '1v1',
      playerName: profile?.name.trim().slice(0, 18) || 'Player',
    });
  }, [initialOnlineRoomCode, online, profile?.name]);

  const handleCreateOnlineRoom = useCallback(
    (opts: { matchMode: PoolMatchMode; playerName: string }) => {
      setOnlineHubError(null);
      setP1Name(opts.playerName);
      setGameMode('online');
      lastOnlineGameNumberRef.current = 0;
      lastProcessedShotSeqRef.current = 0;
      onlineTeamBallsRef.current = 0;
      onlineTeamFoulsRef.current = 0;
      onlineReplayShotsRef.current = [];
      onlineReplayCompleteRef.current = false;
      onlineRecordedMatchIdRef.current = '';
      online.enterRoom({
        roomCode: generatePoolRoomCode(6),
        mode: 'create',
        matchMode: opts.matchMode,
        playerName: opts.playerName,
      });
    },
    [online],
  );

  const handleJoinOnlineRoom = useCallback(
    (opts: { roomCode: string; playerName: string }) => {
      setOnlineHubError(null);
      setP1Name(opts.playerName);
      setGameMode('online');
      lastOnlineGameNumberRef.current = 0;
      lastProcessedShotSeqRef.current = 0;
      onlineTeamBallsRef.current = 0;
      onlineTeamFoulsRef.current = 0;
      onlineReplayShotsRef.current = [];
      onlineReplayCompleteRef.current = false;
      onlineRecordedMatchIdRef.current = '';
      online.enterRoom({
        roomCode: opts.roomCode,
        mode: 'join',
        matchMode: '1v1',
        playerName: opts.playerName,
      });
    },
    [online],
  );

  const handleBoardAimChange = useCallback(
    (angle: number) => {
      setAimAngle(angle);
      const snap = online.snapshot;
      if (
        online.activeRoom &&
        snap &&
        snap.status === 'playing' &&
        snap.activeShooterId === snap.yourId &&
        !onlineShotInFlightRef.current
      ) {
        const cue = getBallById(gameRef.current.balls, CUE_BALL_ID);
        online.sendAimPreview({
          angle,
          power: null,
          cueX: cue?.x,
          cueY: cue?.y,
        });
      }
    },
    [online, setAimAngle],
  );

  const handlePlaceCueBall = useCallback(
    (x: number, y: number) => {
      const g = gameRef.current;
      if (g.turnPhase !== 'aiming' || g.ballInHand === 'none') return;
      if (g.config.mode === 'ai' && g.config.aiSide === g.currentTurn) return;
      if (online.activeRoom) {
        const snap = online.snapshot;
        if (!snap || snap.status !== 'playing' || snap.activeShooterId !== snap.yourId) return;
      }
      if (!canPlaceCueBall(g.balls, x, y, g.ballInHand)) return;
      const cue = getBallById(g.balls, CUE_BALL_ID);
      if (!cue) return;
      cue.x = x;
      cue.y = y;
      cue.vx = 0;
      cue.vy = 0;
      cue.pocketed = false;
      setRenderVersion((v) => v + 1);
      if (online.activeRoom) {
        online.sendPlaceCueBall(x, y);
      }
    },
    [online],
  );

  const launchShot = useCallback(
    (angle: number, power: number, isAi = false) => {
      const g = gameRef.current;
      if (g.turnPhase !== 'aiming') return;

      if (!isAi) {
        poolAudio.unlock();
      }
      const preSnapshot = g.balls.map((b) => ({ ...b }));
      const cueBefore = getBallById(preSnapshot, CUE_BALL_ID);
      const cuePlacement =
        g.ballInHand !== 'none' && cueBefore
          ? { x: cueBefore.x, y: cueBefore.y }
          : undefined;
      if (!launchCueBall(g.balls, { angle, power })) {
        return;
      }

      poolAudio.playCueStrike(power);
      pendingShotMetaRef.current = {
        shooterSide: g.currentTurn,
        shooterName: g.players[g.currentTurn].name,
        angle,
        power,
        cuePlacement,
      };
      preShotBallsRef.current = preSnapshot;
      preShotShooterRef.current = g.currentTurn;
      telemetryRef.current = createShotTelemetry();
      gameRef.current = {
        ...g,
        turnPhase: 'moving',
        ballInHand: 'none',
        statusMessage: null,
      };
      setRenderVersion((v) => v + 1);
      runPhysicsLoop();
    },
    [runPhysicsLoop],
  );

  const handleShoot = useCallback(
    (angle: number, power: number) => {
      const g = gameRef.current;
      if (online.activeRoom) {
        const snap = online.snapshot;
        if (
          !snap ||
          snap.status !== 'playing' ||
          snap.activeShooterId !== snap.yourId ||
          onlineShotInFlightRef.current
        ) {
          return;
        }
        poolAudio.unlock();
        const cue = getBallById(g.balls, CUE_BALL_ID);
        online.sendShoot({
          angle,
          power,
          cueX: g.ballInHand !== 'none' ? cue?.x : undefined,
          cueY: g.ballInHand !== 'none' ? cue?.y : undefined,
        });
        return;
      }
      if (g.config.mode === 'ai' && g.config.aiSide === g.currentTurn) return;
      launchShot(angle, power, false);
    },
    [launchShot, online],
  );

  const maybeScheduleAiTurn = useCallback(() => {
    const g = gameRef.current;
    if (
      g.config.mode !== 'ai' ||
      g.config.aiSide !== g.currentTurn ||
      g.turnPhase !== 'aiming'
    ) {
      return;
    }

    stopAiSequence();
    const token = aiRunTokenRef.current;
    const isStale = () => aiRunTokenRef.current !== token;
    aiActiveRef.current = true;

    setAiStatus('AI is thinking…');
    setAiPullPower(0);

    const pushTimer = (fn: () => void, ms: number) => {
      const tid = window.setTimeout(() => {
        if (!isStale()) fn();
      }, ms);
      aiTimersRef.current.push(tid);
    };

    const runPullbackAndFire = (angle: number, power: number) => {
      setAiStatus('AI is shooting…');
      const pullStart = performance.now();
      const pullDuration = 400;

      const animatePull = (now: number) => {
        if (isStale()) return;
        const t = Math.min(1, (now - pullStart) / pullDuration);
        const ease = 1 - Math.pow(1 - t, 2);
        setAiPullPower(power * ease);

        if (t < 1) {
          aiRafRef.current = requestAnimationFrame(animatePull);
          return;
        }

        // Brief hold at peak pullback, then strike animation + shoot
        aiRafRef.current = null;
        pushTimer(() => {
          aiActiveRef.current = false;
          setAiPullPower(null);
          setAiStatus(null);
          externalStrikeSeqRef.current += 1;
          setExternalStrike({ id: externalStrikeSeqRef.current, angle, power });
          launchShot(angle, power, true);
        }, 90);
      };

      aiRafRef.current = requestAnimationFrame(animatePull);
    };

    const runAngleSweep = (targetAngle: number, targetPower: number) => {
      const startAngle = aimAngleRef.current;
      const delta = normalizeAngleDelta(startAngle, targetAngle);
      const sweepStart = performance.now();
      const sweepDuration = Math.max(220, Math.min(460, Math.abs(delta) * 280));

      const animateSweep = (now: number) => {
        if (isStale()) return;
        const t = Math.min(1, (now - sweepStart) / sweepDuration);
        const ease = 1 - Math.pow(1 - t, 3);
        setAimAngle(startAngle + delta * ease);

        if (t < 1) {
          aiRafRef.current = requestAnimationFrame(animateSweep);
          return;
        }
        aiRafRef.current = null;
        runPullbackAndFire(targetAngle, targetPower);
      };

      aiRafRef.current = requestAnimationFrame(animateSweep);
    };

    pushTimer(() => {
      const curr = gameRef.current;
      if (
        curr.config.mode !== 'ai' ||
        curr.config.aiSide !== curr.currentTurn ||
        curr.turnPhase !== 'aiming'
      ) {
        stopAiSequence();
        return;
      }

      const plan = planPoolAiShot(curr, {
        difficulty: curr.config.aiDifficulty ?? 'casual',
      });

      if (curr.ballInHand !== 'none' && plan.cuePlacement) {
        const { x, y } = plan.cuePlacement;
        pushTimer(() => {
          const gNow = gameRef.current;
          const cue = getBallById(gNow.balls, CUE_BALL_ID);
          if (cue && canPlaceCueBall(gNow.balls, x, y, gNow.ballInHand !== 'none' ? gNow.ballInHand : 'anywhere')) {
            cue.x = x;
            cue.y = y;
            cue.vx = 0;
            cue.vy = 0;
            cue.pocketed = false;
            setRenderVersion((v) => v + 1);
          }
          pushTimer(() => runAngleSweep(plan.angle, plan.power), 160);
        }, 320);
      } else {
        runAngleSweep(plan.angle, plan.power);
      }
    }, 240);
  }, [launchShot, setAimAngle, stopAiSequence]);

  useEffect(() => {
    maybeScheduleAiRef.current = maybeScheduleAiTurn;
  }, [maybeScheduleAiTurn]);

  // Kick off AI break automatically if AI starts the rack
  useEffect(() => {
    if (screen !== 'play') return;
    const g = gameRef.current;
    if (
      g.config.mode === 'ai' &&
      g.config.aiSide === g.currentTurn &&
      g.turnPhase === 'aiming' &&
      !aiActiveRef.current
    ) {
      maybeScheduleAiTurn();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, renderVersion]);

  const handleLeaveOnlineRoom = useCallback(() => {
    stopAiSequence();
    stopPhysicsLoop();
    clearResultTimer();
    onlineShotInFlightRef.current = false;
    pendingOnlineSnapshotRef.current = null;
    lastOnlineGameNumberRef.current = 0;
    lastProcessedShotSeqRef.current = 0;
    setShowFinishBanner(false);
    setShowResultCard(false);
    setRemotePower(null);
    setSettingsOpen(false);
    online.leaveRoom();
    setScreen('hub');
  }, [clearResultTimer, online, stopAiSequence, stopPhysicsLoop]);

  const requestExit = (action: 'setup' | 'restart' | 'home' | 'leave') => {
    if (online.activeRoom) {
      if (action === 'leave' || action === 'setup' || action === 'home') {
        const snap = online.snapshot;
        if (snap && snap.status === 'playing' && snap.yourRole === 'player') {
          setConfirmAction(action === 'home' ? 'home' : 'leave');
          return;
        }
        handleLeaveOnlineRoom();
        if (action === 'home') onBackHome();
      }
      return;
    }

    const g = gameRef.current;
    if (g.shotCount > 0 && g.turnPhase !== 'gameover') {
      setConfirmAction(action);
      return;
    }
    if (action === 'setup') {
      stopAiSequence();
      stopPhysicsLoop();
      clearResultTimer();
      setScreen('hub');
    } else if (action === 'home') {
      stopAiSequence();
      stopPhysicsLoop();
      clearResultTimer();
      onBackHome();
    } else if (action === 'restart') {
      handleRestartMatch();
    }
  };

  const executeConfirm = () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (action === 'leave') {
      handleLeaveOnlineRoom();
    } else if (action === 'setup') {
      stopAiSequence();
      stopPhysicsLoop();
      clearResultTimer();
      setScreen('hub');
    } else if (action === 'home') {
      if (online.activeRoom) {
        handleLeaveOnlineRoom();
      } else {
        stopAiSequence();
        stopPhysicsLoop();
        clearResultTimer();
      }
      onBackHome();
    } else if (action === 'restart') {
      handleRestartMatch();
    }
  };

  const isInOnlineWaitingLobby = Boolean(
    online.activeRoom && (!online.snapshot || online.snapshot.status === 'waiting'),
  );
  const inActivePoolMatch =
    !isInOnlineWaitingLobby &&
    !(screen === 'hub' && !online.activeRoom) &&
    gameRef.current.turnPhase !== 'gameover';
  useSuppressThemeMusic(inActivePoolMatch);

  // Online Lobby View (before match starts)
  if (isInOnlineWaitingLobby && online.activeRoom) {
    return (
      <OnlinePoolLobby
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
        onAssignSeat={online.sendAssignSeat}
        onStartMatch={online.sendStartGame}
        onLeaveRoom={handleLeaveOnlineRoom}
      />
    );
  }

  if (screen === 'hub' && !online.activeRoom) {
    return (
      <PoolHub
        profile={profile}
        initialGameMode={gameMode}
        initialP1Name={p1Name}
        initialP2Name={p2Name}
        initialAiDifficulty={aiDifficulty}
        initialBreakChoice={breakChoice}
        initialOnlineRoomCode={initialOnlineRoomCode}
        onlineError={onlineHubError}
        themeId={themeId}
        onChangeTheme={handleChangeTheme}
        onStartGame={startMatch}
        onCreateOnlineRoom={handleCreateOnlineRoom}
        onJoinOnlineRoom={handleJoinOnlineRoom}
        onBackHome={onBackHome}
        onOpenProfile={onOpenProfile}
      />
    );
  }

  const g = gameRef.current;
  const activePlayer: PoolPlayerId = g.currentTurn;
  const currentGroup = g.players[activePlayer].group;
  const isOnline = Boolean(online.activeRoom && online.snapshot);
  const onlineSnap = online.snapshot;
  const isOnlineSpectator = Boolean(isOnline && onlineSnap?.yourRole === 'spectator');
  const activeShooter =
    onlineSnap?.participants.find((p) => p.id === onlineSnap.activeShooterId) ?? null;
  const isMyOnlineTurn = Boolean(
    isOnline &&
      onlineSnap &&
      onlineSnap.status === 'playing' &&
      onlineSnap.activeShooterId === onlineSnap.yourId &&
      !onlineShotInFlightRef.current,
  );
  const isAiTurn =
    !isOnline &&
    g.config.mode === 'ai' &&
    g.config.aiSide === activePlayer &&
    g.turnPhase !== 'gameover';
  const isBoardInputDisabled = isOnline
    ? g.turnPhase !== 'aiming' || !isMyOnlineTurn
    : g.turnPhase !== 'aiming' || isAiTurn;

  // Mutual Rematch state (online)
  const onlineActivePlayers = onlineSnap
    ? onlineSnap.participants.filter((p) => p.role === 'player' && p.connected)
    : [];
  const rematchReadySet = new Set(onlineSnap?.rematchReadyIds ?? []);
  const rematchReadyCount = onlineActivePlayers.filter((p) => rematchReadySet.has(p.id)).length;
  const rematchTotalCount = onlineActivePlayers.length;
  const iVotedRematch = Boolean(onlineSnap && rematchReadySet.has(onlineSnap.yourId));
  const otherRematchVoter = onlineActivePlayers.find(
    (p) => onlineSnap && p.id !== onlineSnap.yourId && rematchReadySet.has(p.id),
  );
  const showRematchPulse = Boolean(
    isOnline && !isOnlineSpectator && !iVotedRematch && rematchReadyCount > 0,
  );

  const statusToneClass =
    g.statusTone === 'foul'
      ? 'bg-rose-950/92 border-rose-400/75 text-rose-100'
      : g.statusTone === 'good'
        ? 'bg-emerald-950/92 border-emerald-400/75 text-emerald-100'
        : g.statusTone === 'win'
          ? 'bg-amber-950/92 border-amber-300/80 text-amber-100'
          : 'bg-[#052654]/92 border-white/20 text-blue-100';

  const teamAShooterLabel =
    isOnline && onlineSnap?.activeTeam === 0 && onlineSnap.matchMode !== '1v1' && activeShooter
      ? activeShooter.id === onlineSnap.yourId
        ? 'Your shot'
        : activeShooter.name
      : isOnline && onlineSnap?.activeTeam === 0 && onlineSnap.yourId === activeShooter?.id
        ? 'You'
        : null;
  const teamBShooterLabel =
    isOnline && onlineSnap?.activeTeam === 1 && onlineSnap.matchMode !== '1v1' && activeShooter
      ? activeShooter.id === onlineSnap.yourId
        ? 'Your shot'
        : activeShooter.name
      : isOnline && onlineSnap?.activeTeam === 1 && onlineSnap.yourId === activeShooter?.id
        ? 'You'
        : null;

  return (
    <div
      data-testid="pool-game-view"
      className="ui-screen-enter h-dvh w-full ludo-arena-bg flex flex-col items-center px-2 pt-2 pb-2 sm:px-4 sm:py-3 overflow-hidden select-none gap-1.5 sm:gap-2"
    >
      {/* Top Bar */}
      <header className="w-full max-w-[980px] flex items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="pool-back-setup-btn"
            onClick={() => requestExit(isOnline ? 'leave' : 'setup')}
            className="h-9 px-2.5 sm:px-3 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border border-amber-400/80 text-white font-display text-xs font-semibold inline-flex items-center gap-1 shadow-md transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>{isOnline ? 'Leave' : 'Setup'}</span>
          </button>

          {!isOnline && (
            <button
              type="button"
              data-testid="pool-home-btn"
              onClick={() => requestExit('home')}
              className="hidden sm:inline-flex h-9 px-3 rounded-full bg-[#052654]/85 hover:bg-[#083875] border border-white/20 text-blue-100 text-xs font-semibold items-center gap-1 transition-colors cursor-pointer shrink-0"
            >
              <span>Home</span>
            </button>
          )}

          {isOnline && onlineSnap && (
            <span className="px-2 py-1 rounded-full bg-[#052654]/90 border border-white/15 text-[10px] font-bold text-amber-200 inline-flex items-center gap-1 shrink-0">
              <Users className="w-3 h-3 text-amber-300" />
              {POOL_MODE_LABELS[onlineSnap.matchMode]}
            </span>
          )}

          {isOnlineSpectator && (
            <span className="px-2 py-1 rounded-full bg-sky-500/20 border border-sky-300/45 text-[10px] font-bold text-sky-100 inline-flex items-center gap-1 shrink-0">
              <Eye className="w-3 h-3" />
              Watching
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isOnline && (
            <button
              type="button"
              data-testid="pool-game-chat-btn"
              onClick={() => online.setChatOpen((o) => !o)}
              aria-expanded={online.chatOpen}
              aria-label="Toggle chat"
              className={`relative h-9 px-2.5 sm:px-3 rounded-full border font-display text-xs font-semibold inline-flex items-center gap-1 shadow-md transition-colors cursor-pointer shrink-0 ${
                online.chatOpen
                  ? 'bg-amber-400 border-amber-200 text-slate-950'
                  : 'bg-[#083875]/92 hover:bg-[#0b4ca0] border-amber-400/80 text-white'
              }`}
            >
              <MessageSquare
                className={`w-3.5 h-3.5 shrink-0 ${
                  online.chatOpen ? 'text-slate-950' : 'text-amber-300'
                }`}
              />
              <span className="hidden sm:inline">Chat</span>
              {!online.chatOpen && online.unreadChat > 0 && (
                <span
                  data-testid="pool-game-chat-unread"
                  className="min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-[9px] font-bold text-white flex items-center justify-center tabular-nums"
                >
                  {online.unreadChat > 99 ? '99+' : online.unreadChat}
                </span>
              )}
            </button>
          )}

          {/* Single Settings Gear Menu */}
          <div ref={settingsRef} className="relative">
            <button
              type="button"
              data-testid="pool-settings-btn"
              aria-haspopup="menu"
              aria-expanded={settingsOpen}
              aria-label="Game settings"
              onClick={() => setSettingsOpen((open) => !open)}
              className={`h-9 px-2.5 sm:px-3 rounded-full border font-display text-xs font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                settingsOpen
                  ? 'bg-amber-400 border-amber-200 text-slate-950'
                  : 'bg-[#083875]/92 hover:bg-[#0b4ca0] border-amber-400/80 text-white'
              }`}
            >
              <Settings
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                  settingsOpen ? 'rotate-90' : ''
                }`}
              />
              <span className="hidden sm:inline">Settings</span>
            </button>

            {settingsOpen && (
              <div
                role="menu"
                aria-label="Pool settings"
                data-testid="pool-settings-menu"
                className="ui-panel-enter absolute right-0 top-11 z-40 w-[256px] rounded-2xl player-card-frame bg-[#06285a]/98 border border-amber-300/60 shadow-[0_16px_42px_rgba(2,10,28,0.75)] p-2.5 flex flex-col gap-1.5"
              >
                {/* Inline 3-way Table Theme Selector */}
                <div className="px-1 pt-0.5 pb-1.5 border-b border-white/10">
                  <span className="block text-[11px] font-semibold text-blue-100/80 mb-1.5 px-1">
                    Table theme
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Choose table theme"
                    className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#041d42]"
                  >
                    {POOL_THEMES.map((theme) => {
                      const selected = theme.id === themeId;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`pool-settings-theme-${theme.id}`}
                          onClick={() => handleChangeTheme(theme.id)}
                          className={`min-h-[44px] rounded-lg px-1 py-1 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                            selected
                              ? 'bg-amber-400 text-slate-950 shadow-sm'
                              : 'text-blue-100 hover:bg-white/10'
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded-[4px] border-2 flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: theme.previewFelt,
                              borderColor: theme.previewRail,
                            }}
                            aria-hidden="true"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: theme.previewAccent }}
                            />
                          </span>
                          <span className="leading-none">{theme.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Sound Mute / Unmute */}
                <button
                  type="button"
                  role="menuitem"
                  data-testid="pool-settings-mute"
                  onClick={handleToggleMute}
                  className="w-full min-h-[44px] px-3 rounded-xl flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    {muted ? (
                      <VolumeX className="w-4 h-4 text-rose-300 shrink-0" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-emerald-300 shrink-0" />
                    )}
                    <span>Sound</span>
                  </span>
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${
                      muted
                        ? 'bg-rose-500/20 text-rose-200 border border-rose-300/40'
                        : 'bg-emerald-500/20 text-emerald-200 border border-emerald-300/40'
                    }`}
                  >
                    {muted ? 'Muted' : 'On'}
                  </span>
                </button>

                {/* Rule */}
                <button
                  type="button"
                  role="menuitem"
                  data-testid="pool-settings-rules"
                  onClick={() => {
                    setSettingsOpen(false);
                    setRulesOpen(true);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>Rule</span>
                </button>

                {/* Restart / Leave Room */}
                {isOnline ? (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="pool-settings-leave"
                    onClick={() => {
                      setSettingsOpen(false);
                      requestExit('leave');
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-rose-200 hover:bg-rose-500/15 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-rose-300 shrink-0" />
                    <span>Leave Room</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="pool-settings-restart"
                    onClick={() => {
                      setSettingsOpen(false);
                      requestExit('restart');
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-amber-200 hover:bg-amber-400/15 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>Restart</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {profile && onOpenProfile && (
            <div className="hidden sm:block max-w-[150px] [&>button]:max-w-full [&>button]:h-9 [&>button]:pl-1 [&>button]:pr-2.5">
              <ProfileButton profile={profile} onClick={onOpenProfile} />
            </div>
          )}
        </div>
      </header>

      {/* Player / Team HUD Strip */}
      <section className="w-full max-w-[980px] flex items-stretch gap-2 shrink-0">
        <PlayerHudCard
          name={g.players.p1.name}
          group={g.players.p1.group}
          balls={g.balls}
          isActive={g.turnPhase !== 'gameover' && activePlayer === 'p1'}
          accentColor="#fbbf24"
          shooterLabel={teamAShooterLabel}
          isShooterYou={Boolean(
            isOnline && onlineSnap?.activeTeam === 0 && onlineSnap.activeShooterId === onlineSnap.yourId,
          )}
        />
        <PlayerHudCard
          name={g.players.p2.name}
          group={g.players.p2.group}
          balls={g.balls}
          isActive={g.turnPhase !== 'gameover' && activePlayer === 'p2'}
          accentColor="#38bdf8"
          shooterLabel={teamBShooterLabel}
          isShooterYou={Boolean(
            isOnline && onlineSnap?.activeTeam === 1 && onlineSnap.activeShooterId === onlineSnap.yourId,
          )}
        />
      </section>

      {/* Reconnecting Banner (online, delayed ~1.5s to prevent brief flicker) */}
      {isOnline && online.showReconnectingBanner && (
        <div
          role="status"
          className="w-full max-w-[980px] px-3 py-1 rounded-full bg-amber-500/20 border border-amber-300/60 text-[11px] font-semibold text-amber-100 inline-flex items-center justify-center gap-1.5 shrink-0"
        >
          <WifiOff className="w-3 h-3 text-amber-300" />
          <span>Reconnecting…</span>
        </div>
      )}

      {/* Live Status / Foul / Ball-in-Hand Banner */}
      <div className="w-full max-w-[980px] min-h-[26px] flex items-center justify-center shrink-0">
        {isAiTurn && aiStatus ? (
          <div
            role="status"
            data-testid="pool-ai-status"
            className="px-3 py-1 rounded-full border border-sky-300/70 bg-[#072e63]/95 text-[11px] font-semibold text-sky-100 text-center shadow-md inline-flex items-center gap-1.5"
          >
            <span className="w-2 h-2 rounded-full bg-sky-300 animate-pulse" aria-hidden="true" />
            <span>{aiStatus}</span>
          </div>
        ) : g.statusMessage && g.turnPhase !== 'gameover' ? (
          <div
            role="status"
            data-testid="pool-status-banner"
            className={`px-3 py-1 rounded-full border text-[11px] font-semibold text-center shadow-md truncate max-w-full ${statusToneClass}`}
          >
            {g.statusMessage}
          </div>
        ) : g.turnPhase === 'aiming' ? (
          <div className="px-3 py-0.5 rounded-full bg-[#052654]/65 border border-white/15 text-[11px] font-medium text-blue-100/80 text-center truncate max-w-full">
            {isOnline
              ? isMyOnlineTurn
                ? g.ballInHand !== 'none'
                  ? 'Your shot · Ball-in-hand: place cue ball & aim'
                  : 'Your shot · Drag felt to aim, pull to shoot'
                : `${activeShooter?.name ?? g.players[activePlayer].name} is shooting…`
              : g.ballInHand === 'behind-head-string'
                ? 'Drag cue ball behind the line · Drag felt to aim'
                : g.ballInHand === 'anywhere'
                  ? 'Ball-in-hand: drag cue ball anywhere · Drag felt to aim'
                  : `${g.players[activePlayer].name}'s turn · Drag felt to aim`}
          </div>
        ) : null}
      </div>

      {/* Main Interactive Pool Table + Power Bar */}
      <main className="relative w-full max-w-[980px] flex-1 min-h-0 flex items-center justify-center overflow-hidden">
        <PoolBoard
          balls={g.balls}
          pocketingAnims={pocketAnimsRef.current}
          turnPhase={g.turnPhase}
          isBreakShot={g.isBreakShot}
          ballInHand={g.ballInHand}
          currentGroup={currentGroup}
          themeId={themeId}
          aimAngle={aimAngle}
          renderVersion={renderVersion}
          disabled={isBoardInputDisabled}
          externalCuePower={isAiTurn ? aiPullPower : isOnline && !isMyOnlineTurn ? remotePower : null}
          showGuideWhenDisabled={
            (isAiTurn || (isOnline && !isMyOnlineTurn)) && g.turnPhase === 'aiming'
          }
          externalStrike={externalStrike}
          hidePowerBar={isOnlineSpectator}
          statusHint={
            isAiTurn
              ? aiStatus ?? 'AI turn…'
              : isOnline && !isMyOnlineTurn && g.turnPhase === 'aiming'
                ? `${activeShooter?.name ?? 'Opponent'} is aiming…`
                : undefined
          }
          onAimChange={handleBoardAimChange}
          onPlaceCueBall={handlePlaceCueBall}
          onShoot={handleShoot}
        />

        {/* Smooth Finish Beat Banner over frozen table */}
        {g.turnPhase === 'gameover' && g.result && showFinishBanner && !showResultCard && (
          <div
            data-testid="pool-finish-banner"
            className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center p-4"
          >
            <div className="flappy-results-card-in rounded-3xl bg-[#06285a]/95 border-2 border-amber-300 shadow-[0_18px_48px_rgba(2,10,28,0.8)] px-7 py-5 text-center">
              <div className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                Match Over
              </div>
              <div className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
                {g.result.headline}
              </div>
            </div>
          </div>
        )}

        {/* Docked In-Game Chat Drawer (Online) */}
        {isOnline && online.chatOpen && (
          <div className="absolute right-1 bottom-1 z-30 w-[min(320px,calc(100vw-16px))] shadow-2xl">
            <PoolChatPanel
              open={online.chatOpen}
              onClose={() => online.setChatOpen(false)}
              messages={online.messages}
              onSend={online.sendChat}
            />
          </div>
        )}
      </main>

      {/* Non-blocking Join/Leave/Notice Toast */}
      {isOnline && online.activeNotice && (
        <div
          key={online.activeNotice.id}
          data-testid="pool-game-notice"
          role="status"
          aria-live="polite"
          className="ui-toast-enter pointer-events-none fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-max max-w-[calc(100vw-24px)] rounded-xl bg-[#052654]/95 border border-sky-300/70 px-3.5 py-2 text-center text-xs font-semibold text-sky-100 shadow-lg backdrop-blur-sm"
        >
          {online.activeNotice.text}
        </div>
      )}

      {/* Rules Modal */}
      {rulesOpen && (
        <div
          className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setRulesOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="ui-modal-card player-card-frame w-full max-w-[380px] rounded-2xl p-5 flex flex-col gap-3 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-white">8 Ball Pool Rules</h2>
              <button
                type="button"
                onClick={() => setRulesOpen(false)}
                aria-label="Close rules"
                className="w-8 h-8 rounded-lg bg-[#052654] hover:bg-[#083875] text-blue-100 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="text-xs text-blue-100/85 space-y-2 leading-relaxed list-disc pl-4">
              <li>
                <strong className="text-white">Break:</strong> Place the cue ball behind the head
                string. A legal break pockets a ball or drives 4 object balls to a rail. An 8-ball
                pocketed on the break is re-spotted.
              </li>
              <li>
                <strong className="text-white">Open table:</strong> After the break, the first
                player to legally pocket a Solid (1–7) or Stripe (9–15) claims that group.
              </li>
              <li>
                <strong className="text-white">Controls:</strong> Drag anywhere on the felt to aim.
                Use the power pull bar below the table to charge and release your shot (release
                below 6% to cancel).
              </li>
              <li>
                <strong className="text-white">Fouls (ball-in-hand):</strong> Scratching, missing
                every ball, hitting the wrong group first, or failing to hit a rail after contact
                passes the turn with ball-in-hand.
              </li>
              <li>
                <strong className="text-white">Winning:</strong> Clear all 7 of your balls, then
                pocket the 8-ball cleanly. Pocketing the 8-ball early or scratching on the 8-ball
                shot loses immediately.
              </li>
            </ul>
            <button
              type="button"
              onClick={() => setRulesOpen(false)}
              className="mt-1 h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-sm font-bold cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Mid-match Confirm Modal */}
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
              {confirmAction === 'restart'
                ? 'Restart this rack?'
                : confirmAction === 'leave'
                  ? 'Leave online match?'
                  : 'Leave current match?'}
            </div>
            <p className="text-xs text-blue-100/80 leading-relaxed">
              {confirmAction === 'leave'
                ? 'Leaving mid-match may forfeit your team if no teammate remains.'
                : 'Your current table progress will be lost.'}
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
                data-testid="pool-confirm-btn"
                onClick={executeConfirm}
                className="h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-sm font-bold cursor-pointer"
              >
                {confirmAction === 'restart' ? 'Restart' : 'Leave'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Animated End-of-Match Card with Mutual Rematch */}
      {g.turnPhase === 'gameover' && g.result && showResultCard && (
        <div className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/78 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            data-testid="pool-result-modal"
            className="flappy-results-card-in player-card-frame w-full max-w-[380px] rounded-3xl p-5 sm:p-6 flex flex-col items-center gap-4 text-center"
          >
            <div
              className="flappy-row-stagger w-14 h-14 rounded-2xl bg-amber-400/20 border-2 border-amber-300/70 flex items-center justify-center"
              style={{ ['--stagger-delay' as string]: '40ms' }}
            >
              <Trophy className="w-8 h-8 text-amber-300" />
            </div>

            <div
              className="flappy-row-stagger"
              style={{ ['--stagger-delay' as string]: '100ms' }}
            >
              <h2 className="font-display text-2xl font-bold text-white">{g.result.headline}</h2>
              <p className="text-xs text-blue-100/85 mt-1">{g.result.detail}</p>
            </div>

            <div
              className="flappy-row-stagger w-full rounded-2xl bg-[#052654] border border-white/15 px-3.5 py-2.5 flex items-center justify-between text-xs tabular-nums"
              style={{ ['--stagger-delay' as string]: '160ms' }}
            >
              <span className="text-blue-100/75 font-medium">Total shots</span>
              <span className="text-amber-300 font-bold">{g.shotCount}</span>
            </div>

            {isOnline && onlineSnap ? (
              <div
                className="flappy-row-stagger w-full flex flex-col gap-2"
                style={{ ['--stagger-delay' as string]: '220ms' }}
              >
                {rematchReadyCount > 0 && (
                  <div className="text-xs font-semibold text-amber-200">
                    {otherRematchVoter && !iVotedRematch
                      ? `${otherRematchVoter.name} wants a rematch!`
                      : `${rematchReadyCount}/${rematchTotalCount} ready for rematch`}
                  </div>
                )}

                {!isOnlineSpectator ? (
                  <button
                    type="button"
                    data-testid="pool-rematch-btn"
                    onClick={() =>
                      online.sendRematch({
                        gameNumber: onlineSnap.gameNumber,
                        cancel: iVotedRematch,
                      })
                    }
                    className={`w-full h-11 rounded-xl font-display font-bold text-base flex items-center justify-center gap-2 border transition-colors cursor-pointer ${
                      iVotedRematch
                        ? 'bg-[#083875] hover:bg-[#0b4ca0] text-amber-200 border-amber-300/60'
                        : 'bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 border-emerald-200/80'
                    } ${showRematchPulse ? 'flappy-rematch-pulse' : ''}`}
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>
                      {iVotedRematch
                        ? `Waiting… (${rematchReadyCount}/${rematchTotalCount}) · Cancel`
                        : rematchReadyCount > 0
                          ? `Rematch (${rematchReadyCount}/${rematchTotalCount})`
                          : 'Rematch'}
                    </span>
                  </button>
                ) : (
                  <div className="rounded-xl bg-[#052654] border border-white/15 px-3 py-2.5 text-xs text-blue-200/80">
                    Waiting for players to rematch… ({rematchReadyCount}/{rematchTotalCount})
                  </div>
                )}

                {onlineSnap.isHost && (
                  <button
                    type="button"
                    data-testid="pool-back-lobby-btn"
                    onClick={() => online.sendRematch({ toLobby: true })}
                    className="w-full h-10 rounded-xl bg-[#083875] hover:bg-[#0b4ca0] border border-amber-300/45 text-amber-100 text-xs font-semibold cursor-pointer"
                  >
                    Back to Lobby
                  </button>
                )}

                <button
                  type="button"
                  data-testid="pool-result-leave-btn"
                  onClick={handleLeaveOnlineRoom}
                  className="w-full h-10 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-white text-xs font-semibold cursor-pointer"
                >
                  Leave Room
                </button>
              </div>
            ) : (
              <div
                className="flappy-row-stagger w-full flex flex-col gap-2"
                style={{ ['--stagger-delay' as string]: '220ms' }}
              >
                <button
                  type="button"
                  data-testid="pool-rematch-btn"
                  onClick={handleRestartMatch}
                  className="w-full h-11 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 font-display font-bold text-base flex items-center justify-center gap-2 border border-emerald-200/80 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Rematch</span>
                </button>
                <button
                  type="button"
                  data-testid="pool-result-hub-btn"
                  onClick={() => {
                    stopPhysicsLoop();
                    clearResultTimer();
                    setShowFinishBanner(false);
                    setShowResultCard(false);
                    setScreen('hub');
                  }}
                  className="w-full h-10 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-white text-xs font-semibold cursor-pointer"
                >
                  Back to Hub
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
