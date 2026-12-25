import {
  ArrowLeft,
  BookOpen,
  RotateCcw,
  Settings,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ProfileButton } from '../components/ProfileButton';
import type { UserProfile } from '../profile/profileStore';
import { poolAudio } from './poolAudio';
import { PoolBoard } from './PoolBoard';
import { PoolHub } from './PoolHub';
import {
  canPlaceCueBall,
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
import { loadPoolTheme, POOL_THEMES, savePoolTheme } from './poolThemes';
import {
  CUE_BALL_ID,
  EIGHT_BALL_ID,
  FIXED_DT,
  PHYSICS_SUBSTEPS,
  POOL_BALL_COLORS,
  POOL_POCKETS,
  type PoolBall,
  type PoolConfig,
  type PoolGameState,
  type PoolPlayerId,
  type PoolPocketingAnimation,
  type PoolShotTelemetry,
  type PoolThemeId,
} from './poolTypes';

interface PoolGameProps {
  profile: UserProfile | null;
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
}: {
  name: string;
  group: 'solids' | 'stripes' | null;
  balls: ReadonlyArray<PoolBall>;
  isActive: boolean;
  accentColor: string;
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

export function PoolGame({ profile, onBackHome, onOpenProfile }: PoolGameProps) {
  const [screen, setScreen] = useState<'hub' | 'play'>('hub');
  const [p1Name, setP1Name] = useState(() => profile?.name || 'Player 1');
  const [p2Name, setP2Name] = useState('Player 2');
  const [themeId, setThemeId] = useState<PoolThemeId>(() => loadPoolTheme());
  const [muted, setMuted] = useState<boolean>(() => poolAudio.isMuted());

  const gameRef = useRef<PoolGameState>(
    createNewPoolGame({ mode: 'local', p1Name: profile?.name || 'Player 1', p2Name: 'Player 2' }),
  );
  const telemetryRef = useRef<PoolShotTelemetry | null>(null);
  const preShotBallsRef = useRef<PoolBall[] | null>(null);
  const pocketAnimsRef = useRef<PoolPocketingAnimation[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const accumulatorRef = useRef<number>(0);

  const [renderVersion, setRenderVersion] = useState(0);
  const [aimAngle, setAimAngle] = useState<number>(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'setup' | 'restart' | 'home' | null>(null);
  const [showResultCard, setShowResultCard] = useState(false);
  const resultTimerRef = useRef<number | null>(null);
  const settingsRef = useRef<HTMLDivElement | null>(null);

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
      stopPhysicsLoop();
      clearResultTimer();
    };
  }, [clearResultTimer, stopPhysicsLoop]);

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

  const aimAtRack = useCallback((balls: ReadonlyArray<PoolBall>) => {
    const cue = getBallById(balls, CUE_BALL_ID);
    const apex = getBallById(balls, 1) ?? balls.find((b) => !b.pocketed && b.id !== CUE_BALL_ID);
    if (cue && apex) {
      setAimAngle(Math.atan2(apex.y - cue.y, apex.x - cue.x));
    } else {
      setAimAngle(0);
    }
  }, []);

  const startMatch = useCallback(
    (config: PoolConfig) => {
      stopPhysicsLoop();
      clearResultTimer();
      pocketAnimsRef.current = [];
      telemetryRef.current = null;
      preShotBallsRef.current = null;

      setP1Name(config.p1Name);
      setP2Name(config.p2Name);
      const next = createNewPoolGame(config);
      gameRef.current = next;
      aimAtRack(next.balls);
      setShowResultCard(false);
      setSettingsOpen(false);
      setScreen('play');
      setRenderVersion((v) => v + 1);
    },
    [aimAtRack, clearResultTimer, stopPhysicsLoop],
  );

  const handleRestartMatch = useCallback(() => {
    const cfg = gameRef.current.config;
    startMatch(cfg);
  }, [startMatch]);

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
        const { nextState, summary } = evaluatePoolShot(
          g,
          preShotBallsRef.current,
          g.balls,
          telemetry,
        );
        gameRef.current = nextState;
        telemetryRef.current = null;
        preShotBallsRef.current = null;

        if (nextState.turnPhase === 'gameover') {
          poolAudio.playWin();
          clearResultTimer();
          resultTimerRef.current = window.setTimeout(() => {
            setShowResultCard(true);
          }, 680);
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
  }, [clearResultTimer]);

  const handlePlaceCueBall = useCallback((x: number, y: number) => {
    const g = gameRef.current;
    if (g.turnPhase !== 'aiming' || g.ballInHand === 'none') return;
    if (!canPlaceCueBall(g.balls, x, y, g.ballInHand)) return;
    const cue = getBallById(g.balls, CUE_BALL_ID);
    if (!cue) return;
    cue.x = x;
    cue.y = y;
    cue.vx = 0;
    cue.vy = 0;
    cue.pocketed = false;
    setRenderVersion((v) => v + 1);
  }, []);

  const handleShoot = useCallback(
    (angle: number, power: number) => {
      const g = gameRef.current;
      if (g.turnPhase !== 'aiming') return;

      poolAudio.unlock();
      const preSnapshot = g.balls.map((b) => ({ ...b }));
      if (!launchCueBall(g.balls, { angle, power })) {
        return;
      }

      poolAudio.playCueStrike(power);
      preShotBallsRef.current = preSnapshot;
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

  const requestExit = (action: 'setup' | 'restart' | 'home') => {
    const g = gameRef.current;
    if (g.shotCount > 0 && g.turnPhase !== 'gameover') {
      setConfirmAction(action);
      return;
    }
    if (action === 'setup') {
      stopPhysicsLoop();
      clearResultTimer();
      setScreen('hub');
    } else if (action === 'home') {
      stopPhysicsLoop();
      clearResultTimer();
      onBackHome();
    } else {
      handleRestartMatch();
    }
  };

  const executeConfirm = () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (action === 'setup') {
      stopPhysicsLoop();
      clearResultTimer();
      setScreen('hub');
    } else if (action === 'home') {
      stopPhysicsLoop();
      clearResultTimer();
      onBackHome();
    } else if (action === 'restart') {
      handleRestartMatch();
    }
  };

  if (screen === 'hub') {
    return (
      <PoolHub
        profile={profile}
        initialP1Name={p1Name}
        initialP2Name={p2Name}
        themeId={themeId}
        onChangeTheme={handleChangeTheme}
        onStartGame={startMatch}
        onBackHome={onBackHome}
        onOpenProfile={onOpenProfile}
      />
    );
  }

  const g = gameRef.current;
  const activePlayer: PoolPlayerId = g.currentTurn;
  const currentGroup = g.players[activePlayer].group;

  const statusToneClass =
    g.statusTone === 'foul'
      ? 'bg-rose-950/92 border-rose-400/75 text-rose-100'
      : g.statusTone === 'good'
        ? 'bg-emerald-950/92 border-emerald-400/75 text-emerald-100'
        : g.statusTone === 'win'
          ? 'bg-amber-950/92 border-amber-300/80 text-amber-100'
          : 'bg-[#052654]/92 border-white/20 text-blue-100';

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
            onClick={() => requestExit('setup')}
            className="h-9 px-2.5 sm:px-3 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border border-amber-400/80 text-white font-display text-xs font-semibold inline-flex items-center gap-1 shadow-md transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Setup</span>
          </button>

          <button
            type="button"
            data-testid="pool-home-btn"
            onClick={() => requestExit('home')}
            className="hidden sm:inline-flex h-9 px-3 rounded-full bg-[#052654]/85 hover:bg-[#083875] border border-white/20 text-blue-100 text-xs font-semibold items-center gap-1 transition-colors cursor-pointer shrink-0"
          >
            <span>Home</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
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

                {/* Restart */}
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

      {/* Player HUD Strip */}
      <section className="w-full max-w-[980px] flex items-stretch gap-2 shrink-0">
        <PlayerHudCard
          name={g.players.p1.name}
          group={g.players.p1.group}
          balls={g.balls}
          isActive={g.turnPhase !== 'gameover' && activePlayer === 'p1'}
          accentColor="#fbbf24"
        />
        <PlayerHudCard
          name={g.players.p2.name}
          group={g.players.p2.group}
          balls={g.balls}
          isActive={g.turnPhase !== 'gameover' && activePlayer === 'p2'}
          accentColor="#38bdf8"
        />
      </section>

      {/* Live Status / Foul / Ball-in-Hand Banner */}
      <div className="w-full max-w-[980px] min-h-[26px] flex items-center justify-center shrink-0">
        {g.statusMessage && g.turnPhase !== 'gameover' ? (
          <div
            role="status"
            data-testid="pool-status-banner"
            className={`px-3 py-1 rounded-full border text-[11px] font-semibold text-center shadow-md truncate max-w-full ${statusToneClass}`}
          >
            {g.statusMessage}
          </div>
        ) : g.turnPhase === 'aiming' ? (
          <div className="px-3 py-0.5 rounded-full bg-[#052654]/65 border border-white/15 text-[11px] font-medium text-blue-100/80 text-center truncate max-w-full">
            {g.ballInHand === 'behind-head-string'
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
          disabled={g.turnPhase !== 'aiming'}
          onAimChange={setAimAngle}
          onPlaceCueBall={handlePlaceCueBall}
          onShoot={handleShoot}
        />
      </main>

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
              {confirmAction === 'restart' ? 'Restart this rack?' : 'Leave current match?'}
            </div>
            <p className="text-xs text-blue-100/80 leading-relaxed">
              Your current table progress will be lost.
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

      {/* Animated End-of-Match Card */}
      {g.turnPhase === 'gameover' && g.result && showResultCard && (
        <div className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/78 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            data-testid="pool-result-modal"
            className="ui-modal-card player-card-frame w-full max-w-[360px] rounded-3xl p-5 sm:p-6 flex flex-col items-center gap-4 text-center"
          >
            <div className="w-14 h-14 rounded-2xl bg-amber-400/20 border-2 border-amber-300/70 flex items-center justify-center">
              <Trophy className="w-8 h-8 text-amber-300" />
            </div>

            <div>
              <h2 className="font-display text-2xl font-bold text-white">{g.result.headline}</h2>
              <p className="text-xs text-blue-100/85 mt-1">{g.result.detail}</p>
            </div>

            <div className="w-full rounded-2xl bg-[#052654] border border-white/15 px-3.5 py-2.5 flex items-center justify-between text-xs tabular-nums">
              <span className="text-blue-100/75 font-medium">Total shots</span>
              <span className="text-amber-300 font-bold">{g.shotCount}</span>
            </div>

            <div className="w-full flex flex-col gap-2">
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
                  setScreen('hub');
                }}
                className="w-full h-10 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-white text-xs font-semibold cursor-pointer"
              >
                Back to Hub
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
