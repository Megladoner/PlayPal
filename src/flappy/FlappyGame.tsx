import { ArrowLeft, BarChart3, Info, Pause, Play, RotateCcw, Settings, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSuppressThemeMusic } from '../audio/themeMusic';
import { ProfileButton } from '../components/ProfileButton';
import type { UserProfile } from '../profile/profileStore';
import {
  createEmptyAssets,
  getCachedFlappyAssets,
  loadFlappyAssets,
  renderFlappyFrame,
  type FlappyAssets,
} from './flappyAssets';
import { FlappyAudio } from './flappyAudio';
import {
  createEffectsState,
  recordFpsSample,
  resetEffectsTrail,
  stepEffects,
  type FlappyEffectsState,
} from './flappyEffects';
import {
  canRestartFromGameOver,
  createInitialState,
  createSeededRng,
  getWingFrameIndex,
  resetToReady,
  resolveBirdColor,
  stepFlappyState,
  syncSettingsIntoState,
  togglePause,
  triggerFlap,
} from './flappyEngine';
import { FlappyOnline } from './FlappyOnlineHub';
import { FlappyReplayView } from './FlappyReplayView';
import {
  isClassicFair,
  resetSettingsToClassic,
  resolveRenderQuality,
  saveFlappyPersistedData,
  type FlappySettings,
} from './flappySettings';
import { FlappySettingsModal } from './FlappySettingsModal';
import {
  FLAPPY_MIN_REPLAY_SCORE,
  loadReconciledFlappyData,
  recordFlappyRun,
  type SavedFlappyRun,
} from './flappyStats';
import { FlappyStatsModal } from './FlappyStatsModal';
import { STATS_MERGED_EVENT } from '../sync/events';
import { getFlappyWsBaseUrl } from './onlineProtocol';
import {
  FIXED_DT,
  MAX_FRAME_DT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type FlappyEvent,
  type FlappyPhase,
  type FlappyState,
} from './flappyTypes';

interface FlappyGameProps {
  profile: UserProfile | null;
  onBackHome: () => void;
  onOpenProfile: () => void;
  initialOnlineRoomCode?: string;
  onRoomUnavailable?: (message: string) => void;
  replayRun?: SavedFlappyRun | null;
  onExitReplay?: () => void;
  onOpenSavedFlappyRun?: (run: SavedFlappyRun) => void;
}

const WORLD_ASPECT = WORLD_WIDTH / WORLD_HEIGHT;

function makeRunSeed(): number {
  return ((Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0) || 1;
}

function makeRunId(): string {
  return `flappy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function triggerHaptic(pattern: number | number[], enabled: boolean): void {
  if (!enabled || typeof navigator === 'undefined') return;
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported vibration API errors
  }
}

export function FlappyGame({
  profile,
  onBackHome,
  onOpenProfile,
  initialOnlineRoomCode,
  onRoomUnavailable,
  replayRun = null,
  onExitReplay,
  onOpenSavedFlappyRun,
}: FlappyGameProps) {
  const hasWsServer = Boolean(getFlappyWsBaseUrl());

  useEffect(() => {
    if (!replayRun && !hasWsServer && initialOnlineRoomCode && onRoomUnavailable) {
      onRoomUnavailable('Could not reach the flappy server. Taking you to the home page…');
    }
  }, [hasWsServer, initialOnlineRoomCode, onRoomUnavailable, replayRun]);

  if (replayRun) {
    return (
      <FlappyReplayView
        run={replayRun}
        profile={profile}
        onBackHome={onExitReplay ?? onBackHome}
        onOpenProfile={onOpenProfile}
      />
    );
  }

  // Without a room server this build is Practice only, exactly as before.
  if (!hasWsServer) {
    return (
      <FlappyLiveGame
        profile={profile}
        onBackHome={onBackHome}
        onOpenProfile={onOpenProfile}
        showStatsButton
        onOpenSavedFlappyRun={onOpenSavedFlappyRun}
      />
    );
  }
  return (
    <FlappyOnline
      profile={profile}
      initialOnlineRoomCode={initialOnlineRoomCode}
      onRoomUnavailable={onRoomUnavailable}
      onBackHome={onBackHome}
      onOpenProfile={onOpenProfile}
      onOpenSavedFlappyRun={onOpenSavedFlappyRun}
      renderPractice={(onBackToHub) => (
        <FlappyLiveGame
          profile={profile}
          onBackHome={onBackToHub}
          backLabel="Back"
          onOpenProfile={onOpenProfile}
        />
      )}
    />
  );
}

function FlappyLiveGame({
  profile,
  onBackHome,
  onOpenProfile,
  backLabel = 'Home',
  showStatsButton = false,
  onOpenSavedFlappyRun,
}: Omit<FlappyGameProps, 'replayRun' | 'onExitReplay'> & {
  backLabel?: string;
  showStatsButton?: boolean;
}) {
  const initialData = useState(() => loadReconciledFlappyData())[0];

  const [settings, setSettings] = useState<FlappySettings>(initialData.settings);
  const [phase, setPhase] = useState<FlappyPhase>('ready');
  const [bestScore, setBestScore] = useState<number>(initialData.bestScore);
  const [bestCustomScore, setBestCustomScore] = useState<number>(initialData.bestCustomScore);
  const [isFairRun, setIsFairRun] = useState<boolean>(() => isClassicFair(initialData.settings));
  const [showPlayAgain, setShowPlayAgain] = useState<boolean>(false);
  const [ignoredScoreNotice, setIgnoredScoreNotice] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [statsOpen, setStatsOpen] = useState<boolean>(false);
  useSuppressThemeMusic(phase === 'playing' || phase === 'paused');
  const [assetsReady, setAssetsReady] = useState<boolean>(() => Boolean(getCachedFlappyAssets()?.ready));
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({
    w: WORLD_WIDTH,
    h: WORLD_HEIGHT,
  });

  const stageAreaRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetsRef = useRef<FlappyAssets>(getCachedFlappyAssets() ?? createEmptyAssets());
  const audioRef = useRef<FlappyAudio | null>(null);
  const effectsRef = useRef<FlappyEffectsState>(createEffectsState());
  const stateRef = useRef<FlappyState>(
    createInitialState({
      bestScore: initialData.bestScore,
      bestCustomScore: initialData.bestCustomScore,
      birdColor: resolveBirdColor(initialData.settings.birdColor),
      settings: initialData.settings,
    }),
  );

  // Deterministic replay recording state for the active live run
  const runIdRef = useRef<string>(makeRunId());
  const runRecordedRef = useRef<boolean>(false);
  const runSeedRef = useRef<number>(makeRunSeed());
  const runRngRef = useRef<() => number>(createSeededRng(runSeedRef.current));
  const runTickRef = useRef<number>(0);
  const flapTicksRef = useRef<number[]>([]);
  const runSettingsSnapshotRef = useRef<FlappySettings>({ ...initialData.settings });

  const settingsRef = useRef<FlappySettings>(settings);
  settingsRef.current = settings;
  const settingsOpenRef = useRef<boolean>(settingsOpen);
  settingsOpenRef.current = settingsOpen;
  const statsOpenRef = useRef<boolean>(statsOpen);
  statsOpenRef.current = statsOpen;
  const showPlayAgainRef = useRef<boolean>(false);

  const persistAll = useCallback((nextSettings?: FlappySettings) => {
    saveFlappyPersistedData({
      bestScore: stateRef.current.bestScore,
      bestCustomScore: stateRef.current.bestCustomScore,
      settings: nextSettings ?? settingsRef.current,
    });
  }, []);

  useEffect(() => {
    const onMerged = () => {
      const current = stateRef.current;
      const { bestScore: next } = loadReconciledFlappyData();
      if (next <= current.bestScore) return;
      current.bestScore = next;
      setBestScore(next);
      persistAll();
    };
    onMerged(); // a sync may have finished between first render and this subscription
    window.addEventListener(STATS_MERGED_EVENT, onMerged);
    return () => window.removeEventListener(STATS_MERGED_EVENT, onMerged);
  }, [persistAll]);

  /** Current settings with quality held at its round-start value. */
  const getRenderSettings = useCallback((): FlappySettings => {
    const current = settingsRef.current;
    const graphicsQuality = resolveRenderQuality(
      stateRef.current.phase,
      current.graphicsQuality,
      runSettingsSnapshotRef.current.graphicsQuality,
    );
    return { ...current, graphicsQuality };
  }, []);

  const commitFinishedRun = useCallback(() => {
    if (runRecordedRef.current) return;
    runRecordedRef.current = true;
    const state = stateRef.current;
    const snap = runSettingsSnapshotRef.current;
    recordFlappyRun({
      id: runIdRef.current,
      score: state.score,
      isFair: state.isFairRun,
      medal: state.isFairRun ? state.medal : 'none',
      durationMs: Math.round((runTickRef.current / 60) * 1000),
      playedAt: Date.now(),
      birdColor: state.birdColor,
      skyTheme: snap.skyTheme,
      weather: snap.weather,
      pipeStyle: snap.pipeStyle,
      settings: snap,
      seed: runSeedRef.current,
      flapTicks: [...flapTicksRef.current],
      totalTicks: Math.max(1, runTickRef.current),
    });
  }, []);

  const handleEvents = useCallback(
    (events: FlappyEvent[]) => {
      const audio = audioRef.current;
      const vib = settingsRef.current.vibration;
      for (const ev of events) {
        switch (ev.type) {
          case 'flap':
            audio?.play('wing');
            triggerHaptic(10, vib);
            break;
          case 'point':
            audio?.play('point');
            triggerHaptic(18, vib);
            break;
          case 'god_hit':
            audio?.play('hit');
            triggerHaptic(28, vib);
            break;
          case 'hit':
            audio?.play('hit');
            triggerHaptic([45, 30, 65], vib);
            setPhase('gameover');
            setBestScore(stateRef.current.bestScore);
            setBestCustomScore(stateRef.current.bestCustomScore);
            setIsFairRun(stateRef.current.isFairRun);
            setIgnoredScoreNotice(stateRef.current.score < FLAPPY_MIN_REPLAY_SCORE);
            persistAll();
            commitFinishedRun();
            break;
          case 'die':
            window.setTimeout(() => audioRef.current?.play('die'), 110);
            break;
          case 'swoosh':
            audio?.play('swooshing');
            break;
        }
      }
    },
    [commitFinishedRun, persistAll],
  );

  const handleSettingsChange = useCallback(
    (next: FlappySettings) => {
      const prev = settingsRef.current;
      setSettings(next);
      settingsRef.current = next;

      audioRef.current?.setMuted(next.muted);
      if (next.birdColor !== prev.birdColor) {
        stateRef.current.birdColor = resolveBirdColor(next.birdColor);
      }
      syncSettingsIntoState(stateRef.current, next);
      setIsFairRun(stateRef.current.isFairRun);
      persistAll(next);
    },
    [persistAll],
  );

  const handleResetToClassic = useCallback(() => {
    handleSettingsChange(resetSettingsToClassic());
  }, [handleSettingsChange]);

  const handleRestart = useCallback(() => {
    const events: FlappyEvent[] = [];
    const currentSettings = settingsRef.current;
    const nextColor = resolveBirdColor(currentSettings.birdColor);
    stateRef.current = resetToReady(stateRef.current, nextColor, events, currentSettings);
    resetEffectsTrail(effectsRef.current);

    runIdRef.current = makeRunId();
    runRecordedRef.current = false;
    runSeedRef.current = makeRunSeed();
    runRngRef.current = createSeededRng(runSeedRef.current);
    runTickRef.current = 0;
    flapTicksRef.current = [];
    runSettingsSnapshotRef.current = { ...currentSettings };

    showPlayAgainRef.current = false;
    setShowPlayAgain(false);
    setIgnoredScoreNotice(false);
    setPhase('ready');
    setIsFairRun(stateRef.current.isFairRun);
    handleEvents(events);
  }, [handleEvents]);

  const handlePrimaryAction = useCallback(() => {
    if (settingsOpenRef.current || statsOpenRef.current) return;
    audioRef.current?.unlockAndPreload();
    const state = stateRef.current;
    if (state.phase === 'paused') return;

    if (state.phase === 'gameover') {
      if (canRestartFromGameOver(state)) {
        handleRestart();
      }
      return;
    }

    const events: FlappyEvent[] = [];
    const prevPhase = state.phase;
    if (triggerFlap(state, events, settingsRef.current)) {
      if (prevPhase === 'ready') {
        runIdRef.current = makeRunId();
        runRecordedRef.current = false;
        runSeedRef.current = makeRunSeed();
        runRngRef.current = createSeededRng(runSeedRef.current);
        runTickRef.current = 0;
        flapTicksRef.current = [0];
        runSettingsSnapshotRef.current = { ...settingsRef.current };
        setIgnoredScoreNotice(false);
        setPhase('playing');
        setIsFairRun(state.isFairRun);
      } else {
        const tick = runTickRef.current;
        if (flapTicksRef.current[flapTicksRef.current.length - 1] !== tick) {
          flapTicksRef.current.push(tick);
        }
      }
      handleEvents(events);
    }
  }, [handleEvents, handleRestart]);

  const handleTogglePause = useCallback(() => {
    const state = stateRef.current;
    if (togglePause(state)) {
      setPhase(state.phase);
    }
  }, []);

  const handleOpenSettings = useCallback(() => {
    if (stateRef.current.phase === 'playing') {
      stateRef.current.phase = 'paused';
      setPhase('paused');
    }
    setSettingsOpen(true);
  }, []);

  useLayoutEffect(() => {
    const el = stageAreaRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const availW = Math.max(200, Math.floor(rect.width - 4));
      const availH = Math.max(320, Math.floor(rect.height - 4));
      let w = availW;
      let h = Math.floor(w / WORLD_ASPECT);
      if (h > availH) {
        h = availH;
        w = Math.floor(h * WORLD_ASPECT);
      }
      w = Math.max(200, Math.floor(w));
      h = Math.max(320, Math.floor(h));
      setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('orientationchange', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.max(1, Math.min(3, Math.ceil((stageSize.w * dpr) / WORLD_WIDTH)));
    canvas.width = WORLD_WIDTH * scale;
    canvas.height = WORLD_HEIGHT * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    renderFlappyFrame(
      ctx,
      assetsRef.current,
      stateRef.current,
      getWingFrameIndex(stateRef.current),
      getRenderSettings(),
      effectsRef.current,
    );
  }, [getRenderSettings, stageSize]);

  useEffect(() => {
    const audio = new FlappyAudio(settingsRef.current.muted);
    audioRef.current = audio;
    let active = true;
    const cached = getCachedFlappyAssets();
    if (cached) {
      assetsRef.current = cached;
      setAssetsReady(true);
    } else {
      loadFlappyAssets().then((assets) => {
        if (active) {
          assetsRef.current = assets;
          setAssetsReady(true);
        }
      });
    }
    return () => {
      active = false;
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  // Fixed-timestep 60 Hz RAF loop using deterministic seeded PRNG during runs
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;

    const tick = (now: number) => {
      const rawDt = Math.max(0, (now - lastTime) / 1000);
      lastTime = now;
      recordFpsSample(effectsRef.current, rawDt);
      accumulator += Math.min(rawDt, MAX_FRAME_DT);

      const curSettings = settingsRef.current;
      while (accumulator >= FIXED_DT) {
        const wasPlaying = stateRef.current.phase === 'playing';
        const events = stepFlappyState(stateRef.current, FIXED_DT, runRngRef.current, curSettings);
        if (wasPlaying) {
          runTickRef.current += 1;
        }
        stepEffects(
          effectsRef.current,
          stateRef.current,
          curSettings.weather,
          curSettings.birdTrail,
          FIXED_DT,
          curSettings.gameSpeed,
          { quality: getRenderSettings().graphicsQuality, autoSky: curSettings.skyTheme === 'auto' },
        );
        if (events.length > 0) {
          handleEvents(events);
        }
        accumulator -= FIXED_DT;
      }

      const readyForPlayAgain =
        stateRef.current.phase === 'gameover' && stateRef.current.cardProgress >= 0.92;
      if (readyForPlayAgain !== showPlayAgainRef.current) {
        showPlayAgainRef.current = readyForPlayAgain;
        setShowPlayAgain(readyForPlayAgain);
      }

      renderFlappyFrame(
        ctx,
        assetsRef.current,
        stateRef.current,
        getWingFrameIndex(stateRef.current),
        getRenderSettings(),
        effectsRef.current,
      );
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [getRenderSettings, handleEvents]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Escape' && statsOpenRef.current) {
        e.preventDefault();
        setStatsOpen(false);
        return;
      }

      if (e.code === 'Escape' && settingsOpenRef.current) {
        e.preventDefault();
        setSettingsOpen(false);
        return;
      }

      if (e.code === 'Space' || e.code === 'ArrowUp') {
        if (settingsOpenRef.current || statsOpenRef.current) return;
        e.preventDefault();
        if (!e.repeat) {
          handlePrimaryAction();
        }
        return;
      }

      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (stateRef.current.phase === 'playing' || stateRef.current.phase === 'paused') {
          e.preventDefault();
          handleTogglePause();
        }
        return;
      }

      if (e.code === 'KeyM') {
        e.preventDefault();
        handleSettingsChange({ ...settingsRef.current, muted: !settingsRef.current.muted });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePrimaryAction, handleSettingsChange, handleTogglePause]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && stateRef.current.phase === 'playing') {
        stateRef.current.phase = 'paused';
        setPhase('paused');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const showPauseButton = phase === 'playing' || phase === 'paused';
  const showCustomBadge = !isFairRun;
  const activeBestLabel = isFairRun ? bestScore : bestCustomScore;

  return (
    <div className="ui-screen-enter h-dvh w-full ludo-arena-bg flex flex-col items-center px-1.5 pt-2 pb-1.5 sm:px-4 sm:py-3 overflow-hidden select-none">
      <header className="w-full max-w-[640px] flex items-center justify-between gap-2 shrink-0 mb-1.5 sm:mb-2 px-0.5">
        <button
          type="button"
          data-testid="flappy-home-btn"
          onClick={onBackHome}
          className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border-2 border-amber-400/85 text-white font-display text-xs sm:text-sm font-semibold flex items-center gap-1 shadow-[0_4px_14px_rgba(4,22,54,0.45)] transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>{backLabel}</span>
        </button>

        <div className="flex items-center gap-1.5 min-w-0 shrink">
          {showPauseButton && (
            <button
              type="button"
              data-testid="flappy-pause-btn"
              title={phase === 'paused' ? 'Resume (P)' : 'Pause (P)'}
              aria-label={phase === 'paused' ? 'Resume game' : 'Pause game'}
              onClick={handleTogglePause}
              className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border-2 border-amber-400/85 text-white flex items-center justify-center shadow-[0_4px_14px_rgba(4,22,54,0.45)] transition-colors cursor-pointer shrink-0"
            >
              {phase === 'paused' ? (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              ) : (
                <Pause className="w-4 h-4" />
              )}
            </button>
          )}

          {showStatsButton && (
            <button
              type="button"
              data-testid="flappy-hub-stats-btn"
              title="Stats"
              aria-label="Flappy Bird stats"
              aria-haspopup="dialog"
              aria-expanded={statsOpen}
              onClick={() => {
                if (stateRef.current.phase === 'playing') {
                  stateRef.current.phase = 'paused';
                  setPhase('paused');
                }
                setStatsOpen(true);
              }}
              className="h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-amber-300/60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <BarChart3 className="w-4 h-4 text-amber-300 shrink-0" />
              <span className="hidden sm:inline">Stats</span>
            </button>
          )}

          <button
            type="button"
            data-testid="flappy-settings-btn"
            title="Settings"
            aria-label="Flappy Bird settings"
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={handleOpenSettings}
            className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border-2 border-amber-400/85 text-white flex items-center justify-center shadow-[0_4px_14px_rgba(4,22,54,0.45)] transition-colors cursor-pointer shrink-0"
          >
            <Settings className="w-4 h-4" />
          </button>

          {profile ? (
            <div className="min-w-0 max-w-[146px] sm:max-w-[190px] [&>button]:max-w-full [&>button]:h-9 sm:[&>button]:h-10 [&>button]:pl-1 [&>button]:pr-2.5 sm:[&>button]:pr-3.5">
              <ProfileButton profile={profile} onClick={onOpenProfile} />
            </div>
          ) : (
            <span className="font-display text-xs sm:text-sm font-semibold text-amber-200 px-1.5 whitespace-nowrap">
              Best: {bestScore}
            </span>
          )}
        </div>
      </header>

      <main
        ref={stageAreaRef}
        className="w-full flex-1 min-h-0 flex items-center justify-center overflow-hidden"
      >
        <div
          className="p-[2px] rounded-2xl bg-[#052654] shadow-[0_14px_36px_rgba(4,22,54,0.62)] ring-1 ring-amber-300/35 shrink-0"
          style={{ width: stageSize.w + 4, height: stageSize.h + 4 }}
        >
          <div
            className="relative rounded-[14px] overflow-hidden"
            style={{
              width: stageSize.w,
              height: stageSize.h,
              backgroundColor: stateRef.current.skyTheme === 'night' ? '#008793' : '#4ec0ca',
            }}
          >
            <canvas
              ref={canvasRef}
              data-testid="flappy-canvas"
              aria-label="Flappy Bird game canvas"
              role="img"
              onPointerDown={(e) => {
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                e.preventDefault();
                handlePrimaryAction();
              }}
              className="block w-full h-full touch-none cursor-pointer"
              style={{ imageRendering: 'pixelated' }}
            />

            {showCustomBadge && phase !== 'gameover' && (
              <div
                data-testid="flappy-hud-custom-badge"
                className="pointer-events-none absolute top-2 right-2 px-2 py-0.5 rounded bg-amber-400 border border-amber-900/70 font-mono text-[10px] font-bold tracking-wide text-slate-950 shadow-sm"
              >
                CUSTOM
              </div>
            )}

            {phase === 'ready' && assetsReady && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[8%] flex flex-col items-center gap-1 px-4 text-center">
                <span
                  className="font-display font-bold tracking-wide text-white drop-shadow-[0_2px_0_rgba(51,36,24,0.92)]"
                  style={{ fontSize: `${Math.max(13, Math.round(stageSize.w * 0.044))}px` }}
                >
                  Tap or press Space to fly
                </span>
                {activeBestLabel > 0 && (
                  <span
                    className="font-semibold text-amber-200 drop-shadow-[0_1.5px_0_rgba(51,36,24,0.92)]"
                    style={{ fontSize: `${Math.max(11, Math.round(stageSize.w * 0.036))}px` }}
                  >
                    {isFairRun ? `Best: ${bestScore}` : `Custom Best: ${bestCustomScore}`}
                  </span>
                )}
              </div>
            )}

            {phase === 'paused' && !settingsOpen && (
              <div className="ui-fade-enter absolute inset-0 bg-[#052654]/62 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-4">
                <div className="ui-modal-card flex flex-col items-center gap-3">
                  <div
                    className="font-display font-bold text-amber-300 drop-shadow-[0_3px_0_rgba(5,38,84,0.9)]"
                    style={{ fontSize: `${Math.max(26, Math.round(stageSize.w * 0.095))}px` }}
                  >
                    Paused
                  </div>
                  <div className="flex flex-col gap-2 w-44">
                    <button
                      type="button"
                      onClick={handleTogglePause}
                      className="h-11 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 font-display font-bold flex items-center justify-center gap-2 border border-emerald-200 shadow-md cursor-pointer active:scale-[0.98]"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Resume</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRestart}
                      className="h-10 rounded-xl bg-[#0b4ca0] hover:bg-[#115fc2] text-white font-display font-semibold flex items-center justify-center gap-2 border border-amber-300/60 shadow cursor-pointer active:scale-[0.98]"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Restart</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {phase === 'gameover' && showPlayAgain && (
              <div className="ui-panel-enter absolute inset-x-0 top-[62.5%] flex justify-center px-4">
                <button
                  type="button"
                  data-testid="flappy-play-again-btn"
                  onClick={handleRestart}
                  className="rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 font-display font-bold flex items-center gap-2 border-2 border-white shadow-[0_5px_0_#065f46,0_10px_20px_rgba(0,0,0,0.4)] cursor-pointer transition-transform active:translate-y-0.5"
                  style={{
                    height: `${Math.max(44, Math.round(stageSize.h * 0.082))}px`,
                    paddingInline: `${Math.max(22, Math.round(stageSize.w * 0.075))}px`,
                    fontSize: `${Math.max(16, Math.round(stageSize.w * 0.052))}px`,
                  }}
                >
                  <RotateCcw className="w-5 h-5 shrink-0" />
                  <span>Play Again</span>
                </button>
              </div>
            )}

            {phase === 'gameover' && showPlayAgain && ignoredScoreNotice && (
              <div
                role="status"
                aria-live="polite"
                data-testid="flappy-ignored-score-popup"
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute inset-x-3 bottom-3 flex items-start gap-2 rounded-xl bg-[#052654]/95 border border-amber-400/75 px-3 py-2 text-left text-[11px] leading-snug text-amber-100 shadow-[0_8px_20px_rgba(4,22,54,0.65)] ui-modal-card"
              >
                <Info className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <span className="flex-1 min-w-0">
                  Scores below {FLAPPY_MIN_REPLAY_SCORE} are ignored everywhere (stats, best score &amp; replays).
                </span>
                <button
                  type="button"
                  aria-label="Dismiss notice"
                  onClick={() => setIgnoredScoreNotice(false)}
                  className="w-5 h-5 rounded-md flex items-center justify-center text-blue-200 hover:bg-white/10 shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </main>

      {settingsOpen && (
        <FlappySettingsModal
          settings={settings}
          bestScore={bestScore}
          bestCustomScore={bestCustomScore}
          onChange={handleSettingsChange}
          onResetToClassic={handleResetToClassic}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {statsOpen && (
        <FlappyStatsModal
          onClose={() => setStatsOpen(false)}
          onOpenSavedFlappyRun={onOpenSavedFlappyRun}
        />
      )}
    </div>
  );
}
