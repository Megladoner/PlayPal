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
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSuppressThemeMusic } from '../audio/themeMusic';
import type { UserProfile } from '../profile/profileStore';
import {
  SlingPuckAiController,
  type SlingPuckAiDragCallbacks,
} from './slingPuckAI';
import { slingPuckAudio } from './slingPuckAudio';
import { SlingPuckBoard } from './SlingPuckBoard';
import { SlingPuckHub } from './SlingPuckHub';
import {
  countPucksBySide,
  createInitialPucks,
  stepSlingPuckPhysics,
} from './slingPuckPhysics';
import { recordSlingPuckMatch } from './slingPuckStats';
import { SlingPuckThemePicker } from './SlingPuckThemePicker';
import {
  getSlingPuckTheme,
  loadSlingPuckTheme,
  saveSlingPuckTheme,
} from './slingPuckThemes';
import {
  FIXED_DT,
  PHYSICS_SUBSTEPS,
  SLINGPUCK_AI_LEVELS,
  type SlingPuck,
  type SlingPuckAiDifficulty,
  type SlingPuckConfig,
  type SlingPuckCounts,
  type SlingPuckEvent,
  type SlingPuckGameMode,
  type SlingPuckMatchPhase,
  type SlingPuckSide,
  type SlingPuckThemeId,
} from './slingPuckTypes';

interface SlingPuckGameProps {
  profile: UserProfile | null;
  onBackHome: () => void;
  onOpenProfile?: () => void;
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  if (totalSec < 60) {
    return `${totalSec.toFixed(1)}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const COUNTDOWN_STEPS: ReadonlyArray<{ label: string; isGo: boolean; durationMs: number }> = [
  { label: '3', isGo: false, durationMs: 680 },
  { label: '2', isGo: false, durationMs: 680 },
  { label: '1', isGo: false, durationMs: 680 },
  { label: 'GO!', isGo: true, durationMs: 420 },
];

const FINISH_BEAT_MS = 1450;

function makeMatchId(): string {
  return `sp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function SlingPuckGame({
  profile,
  onBackHome,
  onOpenProfile,
}: SlingPuckGameProps) {
  const [screen, setScreen] = useState<'hub' | 'play'>('hub');
  const [gameMode, setGameMode] = useState<SlingPuckGameMode>('local');
  const [aiDifficulty, setAiDifficulty] = useState<SlingPuckAiDifficulty>('casual');
  const [p1Name, setP1Name] = useState(() => profile?.name || 'Player 1');
  const [p2Name, setP2Name] = useState('Player 2');
  const [themeId, setThemeId] = useState<SlingPuckThemeId>(() => loadSlingPuckTheme());
  const [muted, setMuted] = useState<boolean>(() => slingPuckAudio.isMuted());

  const [phase, setPhase] = useState<SlingPuckMatchPhase>('countdown');
  const [countdownLabel, setCountdownLabel] = useState<string>('3');
  const [showGoBanner, setShowGoBanner] = useState<boolean>(false);
  const [counts, setCounts] = useState<SlingPuckCounts>({ p1: 5, p2: 5 });
  const [winner, setWinner] = useState<SlingPuckSide | null>(null);
  const [finishPhase, setFinishPhase] = useState<'none' | 'banner' | 'results'>('none');
  const [finishStartedAtMs, setFinishStartedAtMs] = useState<number | null>(null);
  const [resultStats, setResultStats] = useState<{
    p1Slings: number;
    p2Slings: number;
    totalSlings: number;
    durationMs: number;
  }>({ p1Slings: 0, p2Slings: 0, totalSlings: 0, durationMs: 0 });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  const pucksRef = useRef<SlingPuck[]>(createInitialPucks());
  const draggedPuckIdsRef = useRef<Set<number>>(new Set());
  const pendingEventsRef = useRef<SlingPuckEvent[]>([]);
  const redrawRef = useRef<(() => void) | null>(null);
  const externalDragControlRef = useRef<SlingPuckAiDragCallbacks | null>(null);
  const aiControllerRef = useRef<SlingPuckAiController | null>(null);
  const phaseRef = useRef<SlingPuckMatchPhase>('countdown');
  const gameModeRef = useRef<SlingPuckGameMode>('local');
  const aiDifficultyRef = useRef<SlingPuckAiDifficulty>('casual');
  const p2NameRef = useRef<string>('Player 2');
  const matchIdRef = useRef<string>('');
  const matchRecordedIdRef = useRef<string | null>(null);
  const pausedRef = useRef<boolean>(false);
  const pauseStartedMsRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const finishTimerRef = useRef<number | null>(null);
  const finishCoastUntilRef = useRef<number>(0);
  const lastFrameMsRef = useRef<number>(0);
  const accumulatorRef = useRef<number>(0);
  const matchStartMsRef = useRef<number>(0);
  const p1SlingsRef = useRef<number>(0);
  const p2SlingsRef = useRef<number>(0);
  const countsRef = useRef<SlingPuckCounts>({ p1: 5, p2: 5 });
  const settingsRef = useRef<HTMLDivElement | null>(null);

  gameModeRef.current = gameMode;
  aiDifficultyRef.current = aiDifficulty;
  p2NameRef.current = p2Name;

  // Pause active Vs AI play while Settings or Rules overlay is open
  const isPaused =
    screen === 'play' &&
    phase === 'playing' &&
    gameMode === 'ai' &&
    (settingsOpen || rulesOpen);
  pausedRef.current = isPaused;

  // Suppress site-wide theme music during active countdown/playing match; fade back in on Hub/end
  const inActiveMatch = screen === 'play' && phase !== 'gameover';
  useSuppressThemeMusic(inActiveMatch);

  const clearTimers = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearTimeout(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    aiControllerRef.current?.cancel(externalDragControlRef.current);
    pauseStartedMsRef.current = null;
    finishCoastUntilRef.current = 0;
    lastFrameMsRef.current = 0;
    accumulatorRef.current = 0;
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      aiControllerRef.current = null;
    };
  }, [clearTimers]);

  // Close settings popover on outside pointer tap or Escape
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

  const handleChangeTheme = useCallback((next: SlingPuckThemeId) => {
    setThemeId(next);
    saveSlingPuckTheme(next);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted(slingPuckAudio.toggleMute());
  }, []);

  const startPhysicsLoop = useCallback(() => {
    if (rafRef.current !== null) return;

    const tick = (nowMs: number) => {
      const currentPhase = phaseRef.current;
      if (currentPhase !== 'playing' && currentPhase !== 'gameover') {
        rafRef.current = null;
        return;
      }

      if (currentPhase === 'gameover' && nowMs >= finishCoastUntilRef.current) {
        rafRef.current = null;
        return;
      }

      if (currentPhase === 'playing' && pausedRef.current) {
        aiControllerRef.current?.cancel(externalDragControlRef.current);
        lastFrameMsRef.current = 0;
        accumulatorRef.current = 0;
        rafRef.current = null;
        return;
      }

      if (lastFrameMsRef.current === 0) {
        lastFrameMsRef.current = nowMs;
      }
      const frameDt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMsRef.current) / 1000));
      lastFrameMsRef.current = nowMs;
      accumulatorRef.current += frameDt;

      // Real-time simultaneous AI driver on top half (p2) in Vs AI mode
      if (currentPhase === 'playing' && gameModeRef.current === 'ai') {
        if (!aiControllerRef.current) {
          aiControllerRef.current = new SlingPuckAiController(aiDifficultyRef.current);
        }
        aiControllerRef.current.step(
          frameDt * 1000,
          pucksRef.current,
          draggedPuckIdsRef.current,
          externalDragControlRef.current,
        );
      }

      let latestCounts = countsRef.current;
      let matchWinner: SlingPuckSide | null = null;
      const dtStep = currentPhase === 'gameover' ? FIXED_DT * 0.55 : FIXED_DT;

      while (accumulatorRef.current >= FIXED_DT) {
        accumulatorRef.current -= FIXED_DT;
        const step = stepSlingPuckPhysics(
          pucksRef.current,
          dtStep,
          PHYSICS_SUBSTEPS,
          draggedPuckIdsRef.current,
        );

        for (let i = 0; i < step.events.length; i += 1) {
          const ev = step.events[i];
          pendingEventsRef.current.push(ev);
          if (currentPhase === 'playing') {
            if (ev.type === 'puck_hit') {
              slingPuckAudio.playPuckClack(ev.intensity);
            } else if (ev.type === 'rail_hit') {
              slingPuckAudio.playRailThud(ev.intensity, false);
            } else if (ev.type === 'divider_hit') {
              slingPuckAudio.playRailThud(ev.intensity, true);
            } else if (ev.type === 'gate_cross') {
              slingPuckAudio.playGateCross();
            }
          }
        }

        latestCounts = step.counts;
        if (currentPhase === 'playing' && step.winner) {
          matchWinner = step.winner;
          break;
        }
      }

      if (
        latestCounts.p1 !== countsRef.current.p1 ||
        latestCounts.p2 !== countsRef.current.p2
      ) {
        countsRef.current = latestCounts;
        setCounts(latestCounts);
      }

      // Imperative 60fps canvas redraw — zero React re-renders during physics frames!
      redrawRef.current?.();

      if (matchWinner) {
        phaseRef.current = 'gameover';
        aiControllerRef.current?.cancel(externalDragControlRef.current);
        draggedPuckIdsRef.current.clear();
        const durationMs = Math.max(0, performance.now() - matchStartMsRef.current);
        setWinner(matchWinner);
        setResultStats({
          p1Slings: p1SlingsRef.current,
          p2Slings: p2SlingsRef.current,
          totalSlings: p1SlingsRef.current + p2SlingsRef.current,
          durationMs,
        });
        setPhase('gameover');
        slingPuckAudio.playWin();

        // Record match lifetime stats strictly once per match ID
        const activeMatchId = matchIdRef.current;
        if (activeMatchId && matchRecordedIdRef.current !== activeMatchId) {
          matchRecordedIdRef.current = activeMatchId;
          const mode = gameModeRef.current;
          const diff = aiDifficultyRef.current;
          const levelLabel =
            SLINGPUCK_AI_LEVELS.find((l) => l.id === diff)?.label ?? 'Casual';
          recordSlingPuckMatch({
            id: activeMatchId,
            mode,
            difficulty: mode === 'ai' ? diff : undefined,
            opponentLabel:
              mode === 'ai' ? `AI (${levelLabel})` : p2NameRef.current || 'Player 2',
            result: matchWinner === 'p1' ? 'win' : 'loss',
            durationMs,
            pucksSlung:
              mode === 'ai'
                ? p1SlingsRef.current
                : p1SlingsRef.current + p2SlingsRef.current,
          });
        }

        const reducedMotion =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        if (reducedMotion) {
          finishCoastUntilRef.current = 0;
          setFinishStartedAtMs(null);
          setFinishPhase('results');
          rafRef.current = null;
          return;
        }

        const winNow = performance.now();
        finishCoastUntilRef.current = winNow + FINISH_BEAT_MS + 250;
        setFinishStartedAtMs(winNow);
        setFinishPhase('banner');
        if (finishTimerRef.current !== null) {
          window.clearTimeout(finishTimerRef.current);
        }
        finishTimerRef.current = window.setTimeout(() => {
          finishTimerRef.current = null;
          setFinishPhase('results');
        }, FINISH_BEAT_MS);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    lastFrameMsRef.current = 0;
    accumulatorRef.current = 0;
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  // Track pause/resume cleanly in Vs AI mode so match duration & AI timers stay accurate
  useEffect(() => {
    if (screen !== 'play' || phase !== 'playing') return;
    if (isPaused) {
      if (pauseStartedMsRef.current === null) {
        pauseStartedMsRef.current = performance.now();
      }
      aiControllerRef.current?.cancel(externalDragControlRef.current);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameMsRef.current = 0;
      accumulatorRef.current = 0;
      return;
    }

    if (pauseStartedMsRef.current !== null) {
      matchStartMsRef.current += Math.max(0, performance.now() - pauseStartedMsRef.current);
      pauseStartedMsRef.current = null;
    }
    phaseRef.current = 'playing';
    startPhysicsLoop();
  }, [isPaused, phase, screen, startPhysicsLoop]);

  const beginCountdown = useCallback(() => {
    clearTimers();
    matchIdRef.current = makeMatchId();
    matchRecordedIdRef.current = null;
    pucksRef.current = createInitialPucks();
    draggedPuckIdsRef.current.clear();
    pendingEventsRef.current = [];
    p1SlingsRef.current = 0;
    p2SlingsRef.current = 0;
    const initialCounts = countPucksBySide(pucksRef.current);
    countsRef.current = initialCounts;
    setCounts(initialCounts);
    setWinner(null);
    setFinishPhase('none');
    setFinishStartedAtMs(null);
    setSettingsOpen(false);
    setRulesOpen(false);
    setShowGoBanner(false);
    phaseRef.current = 'countdown';
    setPhase('countdown');
    setCountdownLabel(COUNTDOWN_STEPS[0].label);
    redrawRef.current?.();

    const runStep = (idx: number) => {
      const step = COUNTDOWN_STEPS[idx];
      if (!step) {
        matchStartMsRef.current = performance.now();
        phaseRef.current = 'playing';
        setPhase('playing');
        setShowGoBanner(false);
        startPhysicsLoop();
        return;
      }
      setCountdownLabel(step.label);
      slingPuckAudio.playCountdownTick(step.isGo);

      if (step.isGo) {
        // Unlock pucks AND flip phase state to 'playing' simultaneously right as GO! flashes
        matchStartMsRef.current = performance.now();
        phaseRef.current = 'playing';
        setPhase('playing');
        setShowGoBanner(true);
        startPhysicsLoop();
      }

      countdownTimerRef.current = window.setTimeout(() => {
        countdownTimerRef.current = null;
        if (step.isGo) {
          setShowGoBanner(false);
        } else {
          runStep(idx + 1);
        }
      }, step.durationMs);
    };

    if (gameModeRef.current === 'ai') {
      aiControllerRef.current = new SlingPuckAiController(aiDifficultyRef.current);
    } else {
      aiControllerRef.current = null;
    }

    runStep(0);
  }, [clearTimers, startPhysicsLoop]);

  const handleStartGame = useCallback(
    (config: SlingPuckConfig) => {
      slingPuckAudio.unlock();
      const nextMode: SlingPuckGameMode = config.mode ?? 'local';
      const nextDiff: SlingPuckAiDifficulty = config.aiDifficulty ?? 'casual';
      gameModeRef.current = nextMode;
      aiDifficultyRef.current = nextDiff;
      p2NameRef.current = config.p2Name;
      setGameMode(nextMode);
      setAiDifficulty(nextDiff);
      setP1Name(config.p1Name);
      setP2Name(config.p2Name);
      setScreen('play');
      beginCountdown();
    },
    [beginCountdown],
  );

  const handleBackToSetup = useCallback(() => {
    clearTimers();
    draggedPuckIdsRef.current.clear();
    setSettingsOpen(false);
    setRulesOpen(false);
    setShowGoBanner(false);
    setFinishPhase('none');
    setFinishStartedAtMs(null);
    phaseRef.current = 'countdown';
    setScreen('hub');
    setPhase('countdown');
    setWinner(null);
  }, [clearTimers]);

  const handleSling = useCallback((side: SlingPuckSide) => {
    if (side === 'p1') {
      p1SlingsRef.current += 1;
    } else {
      p2SlingsRef.current += 1;
    }
  }, []);

  if (screen === 'hub') {
    return (
      <SlingPuckHub
        profile={profile}
        initialGameMode={gameMode}
        initialP1Name={p1Name}
        initialP2Name={gameMode === 'local' ? p2Name : 'Player 2'}
        initialAiDifficulty={aiDifficulty}
        themeId={themeId}
        onChangeTheme={handleChangeTheme}
        onStartGame={handleStartGame}
        onBackHome={onBackHome}
        onOpenProfile={onOpenProfile}
      />
    );
  }

  const theme = getSlingPuckTheme(themeId);
  const p1Urgent = phase === 'playing' && counts.p1 <= 2 && counts.p1 > 0;
  const p2Urgent = phase === 'playing' && counts.p2 <= 2 && counts.p2 > 0;
  const winnerName = winner === 'p1' ? p1Name : winner === 'p2' ? p2Name : '';
  const showCountdownBadge = phase === 'countdown' || showGoBanner;

  return (
    <div className="relative h-dvh w-full ludo-arena-bg flex flex-col overflow-hidden select-none">
      {/* Clean compact top HUD bar */}
      <header className="w-full max-w-[680px] mx-auto px-2 sm:px-3 pt-1.5 pb-1 flex items-center justify-between gap-2 shrink-0 z-30">
        <button
          type="button"
          data-testid="slingpuck-setup-btn"
          onClick={handleBackToSetup}
          className="h-9 px-2.5 sm:px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Setup</span>
        </button>

        {/* Live Side Puck-Count Badges */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <div
            data-testid="slingpuck-count-p2"
            className={`h-9 px-2.5 rounded-xl border inline-flex items-center gap-1.5 text-xs font-bold tabular-nums transition-all min-w-0 ${
              p2Urgent
                ? 'bg-rose-950/85 border-amber-300 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.45)] animate-pulse'
                : 'bg-[#052654]/95 border-white/20 text-blue-50'
            }`}
          >
            <span
              className="w-3 h-3 rounded-full shrink-0 border border-white/40"
              style={{ backgroundColor: theme.p2TopMid }}
              aria-hidden="true"
            />
            <span className="truncate max-w-[64px] sm:max-w-[90px]">{p2Name}:</span>
            <span className="text-amber-300">{counts.p2}</span>
          </div>

          <div
            data-testid="slingpuck-count-p1"
            className={`h-9 px-2.5 rounded-xl border inline-flex items-center gap-1.5 text-xs font-bold tabular-nums transition-all min-w-0 ${
              p1Urgent
                ? 'bg-emerald-950/85 border-amber-300 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.45)] animate-pulse'
                : 'bg-[#052654]/95 border-white/20 text-blue-50'
            }`}
          >
            <span
              className="w-3 h-3 rounded-full shrink-0 border border-white/40"
              style={{ backgroundColor: theme.p1TopMid }}
              aria-hidden="true"
            />
            <span className="truncate max-w-[64px] sm:max-w-[90px]">{p1Name}:</span>
            <span className="text-amber-300">{counts.p1}</span>
          </div>
        </div>

        {/* Settings Gear Popover */}
        <div ref={settingsRef} className="relative shrink-0">
          <button
            type="button"
            data-testid="slingpuck-settings-btn"
            aria-label="Game settings"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((o) => !o)}
            className={`w-9 h-9 rounded-xl border inline-flex items-center justify-center shadow-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
              settingsOpen
                ? 'bg-amber-400 border-amber-200 text-slate-950'
                : 'bg-[#083875]/90 hover:bg-[#0b4ca0] border-white/25 text-white'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>

          {settingsOpen && (
            <div
              data-testid="slingpuck-settings-menu"
              className="ui-modal-card absolute right-0 top-12 z-50 w-[264px] rounded-2xl player-card-frame p-3.5 flex flex-col gap-3 shadow-2xl"
            >
              <SlingPuckThemePicker
                value={themeId}
                onChange={handleChangeTheme}
                compact
              />

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="slingpuck-mute-btn"
                  onClick={handleToggleMute}
                  className="h-10 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {muted ? (
                    <>
                      <VolumeX className="w-4 h-4 text-rose-300" />
                      <span>Muted</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4 text-emerald-300" />
                      <span>Sound On</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="slingpuck-rules-btn"
                  onClick={() => {
                    setSettingsOpen(false);
                    setRulesOpen(true);
                  }}
                  className="h-10 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/20 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-amber-300" />
                  <span>Rules</span>
                </button>
              </div>

              <button
                type="button"
                data-testid="slingpuck-restart-btn"
                onClick={beginCountdown}
                className="w-full h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restart Match</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Responsive Portrait Canvas Stage */}
      <main
        className={`relative flex-1 min-h-0 w-full px-1 pb-1 sm:px-2 sm:pb-2 flex items-center justify-center ${
          finishPhase === 'banner' ? 'flappy-finish-shake' : ''
        }`}
      >
        <SlingPuckBoard
          pucksRef={pucksRef}
          draggedPuckIdsRef={draggedPuckIdsRef}
          pendingEventsRef={pendingEventsRef}
          themeId={themeId}
          interactive={phase === 'playing' && !isPaused}
          disableTopHalf={gameMode === 'ai'}
          winnerSide={winner}
          finishStartedAtMs={finishStartedAtMs}
          onSling={handleSling}
          redrawRef={redrawRef}
          externalDragControlRef={externalDragControlRef}
        />

        {/* Brief celebratory flash on final winning gate clear */}
        {finishPhase === 'banner' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 bg-amber-300/35 flappy-finish-flash"
          />
        )}

        {/* Crisp 3 - 2 - 1 - GO! Countdown Overlay */}
        {showCountdownBadge && (
          <div
            data-testid="slingpuck-countdown-overlay"
            aria-live="assertive"
            className="pointer-events-none absolute inset-0 flex items-center justify-center z-20"
          >
            <div
              key={countdownLabel}
              className={`font-display font-black tracking-tight drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)] transition-transform ${
                countdownLabel === 'GO!'
                  ? 'text-6xl sm:text-7xl text-emerald-300 scale-110'
                  : 'text-7xl sm:text-8xl text-amber-300'
              }`}
            >
              {countdownLabel}
            </div>
          </div>
        )}

        {/* Floating Victory Banner during the slow-mo finish beat before Results appear */}
        {phase === 'gameover' && finishPhase === 'banner' && winner && (
          <div
            data-testid="slingpuck-finish-banner"
            aria-live="polite"
            className="pointer-events-none absolute inset-0 flex items-center justify-center z-30 px-4"
          >
            <div className="flappy-finish-banner-in player-card-frame rounded-2xl px-6 py-4 text-center shadow-[0_14px_40px_rgba(0,0,0,0.6)]">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-300/50 text-[11px] font-bold uppercase tracking-wider text-emerald-200 mb-1.5">
                <Trophy className="w-3.5 h-3.5 text-amber-300" />
                <span>Side Cleared!</span>
              </div>
              <div className="font-display text-2xl sm:text-3xl font-black text-white drop-shadow truncate max-w-[280px]">
                {winnerName} Wins!
              </div>
            </div>
          </div>
        )}
      </main>

      {/* In-Game Rules Modal */}
      {rulesOpen && (
        <div
          className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setRulesOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sling Puck Rules"
            className="ui-modal-card player-card-frame w-full max-w-[380px] rounded-2xl p-5 flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-amber-300" />
                <h2 className="font-display text-lg font-bold text-white">Sling Puck Rules</h2>
              </div>
              <button
                type="button"
                aria-label="Close rules"
                onClick={() => setRulesOpen(false)}
                className="w-9 h-9 rounded-lg bg-[#052654] hover:bg-[#083875] text-blue-100 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="space-y-2 text-xs sm:text-sm text-blue-100/90 list-disc list-outside ml-4 leading-relaxed">
              <li>
                <strong className="text-white">Simultaneous play:</strong> There are no turns. Both
                players pull and launch pucks at the same time using multi-touch!
              </li>
              <li>
                <strong className="text-white">Stretch &amp; release:</strong> Pull any puck on
                your side backward to engage your elastic band, aim for the gate, and let go.
              </li>
              <li>
                <strong className="text-white">Flip sides:</strong> A puck belongs to whichever half
                it lands on after crossing the center divider gate.
              </li>
              <li>
                <strong className="text-amber-200">Win:</strong> First player to reach{' '}
                <strong className="text-white">0 pucks</strong> on their side wins immediately.
              </li>
            </ul>
          </div>
        </div>
      )}

      {/* Result Card on Win (smoothly fades in after celebration beat) */}
      {phase === 'gameover' && finishPhase === 'results' && winner && (
        <div className="flappy-results-backdrop-in fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Match result"
            data-testid="slingpuck-result-card"
            className="flappy-results-card-in player-card-frame w-full max-w-[360px] rounded-2xl p-5 flex flex-col items-center gap-4 text-center"
          >
            <div
              className="flappy-row-stagger w-14 h-14 rounded-2xl bg-amber-400/20 border-2 border-amber-300/70 flex items-center justify-center shadow-lg"
              style={{ ['--stagger-delay' as string]: '40ms' }}
            >
              <Trophy className="w-8 h-8 text-amber-300" />
            </div>

            <div
              className="flappy-row-stagger"
              style={{ ['--stagger-delay' as string]: '90ms' }}
            >
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                Board Cleared!
              </p>
              <h2 className="font-display text-2xl font-bold text-white mt-0.5 truncate max-w-[280px]">
                {winnerName} Wins!
              </h2>
            </div>

            <div
              className="flappy-row-stagger w-full grid grid-cols-2 gap-2 tabular-nums"
              style={{ ['--stagger-delay' as string]: '140ms' }}
            >
              <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                <div className="text-lg font-display font-bold text-amber-300">
                  {formatDuration(resultStats.durationMs)}
                </div>
                <div className="text-[10px] font-medium text-blue-100/75">Match Time</div>
              </div>
              <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                <div className="text-lg font-display font-bold text-emerald-300">
                  {resultStats.totalSlings}
                </div>
                <div className="text-[10px] font-medium text-blue-100/75">
                  Pucks Slung ({resultStats.p1Slings}–{resultStats.p2Slings})
                </div>
              </div>
            </div>

            <div
              className="flappy-row-stagger w-full grid grid-cols-2 gap-2.5"
              style={{ ['--stagger-delay' as string]: '190ms' }}
            >
              <button
                type="button"
                data-testid="slingpuck-rematch-btn"
                onClick={beginCountdown}
                className="h-11 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 font-display font-bold text-sm inline-flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Rematch</span>
              </button>
              <button
                type="button"
                data-testid="slingpuck-result-setup-btn"
                onClick={handleBackToSetup}
                className="h-11 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/25 text-white font-display font-bold text-sm inline-flex items-center justify-center cursor-pointer"
              >
                Setup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
