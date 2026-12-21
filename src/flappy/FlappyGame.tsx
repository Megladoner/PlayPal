import {
  ArrowLeft,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Shuffle,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ProfileButton } from '../components/ProfileButton';
import type { UserProfile } from '../profile/profileStore';
import { createEmptyAssets, loadFlappyAssets, renderFlappyFrame, type FlappyAssets } from './flappyAssets';
import { FlappyAudio } from './flappyAudio';
import {
  canRestartFromGameOver,
  createInitialState,
  getWingFrameIndex,
  loadFlappyStorage,
  resetToReady,
  resolveBirdColor,
  saveFlappyStorage,
  stepFlappyState,
  togglePause,
  triggerFlap,
} from './flappyEngine';
import {
  FIXED_DT,
  MAX_FRAME_DT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type BirdColorChoice,
  type FlappyEvent,
  type FlappyPhase,
  type FlappyState,
  type SkyTheme,
} from './flappyTypes';

interface FlappyGameProps {
  profile: UserProfile | null;
  onBackHome: () => void;
  onOpenProfile: () => void;
}

const BIRD_CHOICES: Array<{ id: BirdColorChoice; label: string; dotClass: string }> = [
  { id: 'yellow', label: 'Yellow', dotClass: 'bg-yellow-300 border-yellow-600' },
  { id: 'blue', label: 'Blue', dotClass: 'bg-sky-400 border-sky-700' },
  { id: 'red', label: 'Red', dotClass: 'bg-rose-500 border-rose-800' },
  { id: 'random', label: 'Random', dotClass: '' },
];

const WORLD_ASPECT = WORLD_WIDTH / WORLD_HEIGHT;

export function FlappyGame({ profile, onBackHome, onOpenProfile }: FlappyGameProps) {
  const initialStorage = useRef(loadFlappyStorage()).current;

  const [birdChoice, setBirdChoice] = useState<BirdColorChoice>(initialStorage.birdColor);
  const [skyTheme, setSkyTheme] = useState<SkyTheme>(initialStorage.skyTheme);
  const [muted, setMuted] = useState<boolean>(initialStorage.muted);
  const [phase, setPhase] = useState<FlappyPhase>('ready');
  const [bestScore, setBestScore] = useState<number>(initialStorage.bestScore);
  const [showPlayAgain, setShowPlayAgain] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({
    w: WORLD_WIDTH,
    h: WORLD_HEIGHT,
  });

  const stageAreaRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetsRef = useRef<FlappyAssets>(createEmptyAssets());
  const audioRef = useRef<FlappyAudio | null>(null);
  const stateRef = useRef<FlappyState>(
    createInitialState({
      bestScore: initialStorage.bestScore,
      birdColor: resolveBirdColor(initialStorage.birdColor),
      skyTheme: initialStorage.skyTheme,
    }),
  );

  const birdChoiceRef = useRef<BirdColorChoice>(birdChoice);
  birdChoiceRef.current = birdChoice;
  const skyThemeRef = useRef<SkyTheme>(skyTheme);
  skyThemeRef.current = skyTheme;
  const mutedRef = useRef<boolean>(muted);
  mutedRef.current = muted;
  const settingsOpenRef = useRef<boolean>(settingsOpen);
  settingsOpenRef.current = settingsOpen;
  const showPlayAgainRef = useRef<boolean>(false);

  const persistPrefs = useCallback(
    (
      overrides?: Partial<{
        bestScore: number;
        birdColor: BirdColorChoice;
        skyTheme: SkyTheme;
        muted: boolean;
      }>,
    ) => {
      saveFlappyStorage({
        bestScore: overrides?.bestScore ?? stateRef.current.bestScore,
        birdColor: overrides?.birdColor ?? birdChoiceRef.current,
        skyTheme: overrides?.skyTheme ?? skyThemeRef.current,
        muted: overrides?.muted ?? mutedRef.current,
      });
    },
    [],
  );

  const handleEvents = useCallback(
    (events: FlappyEvent[]) => {
      const audio = audioRef.current;
      for (const ev of events) {
        switch (ev.type) {
          case 'flap':
            audio?.play('wing');
            break;
          case 'point':
            audio?.play('point');
            break;
          case 'hit':
            audio?.play('hit');
            setPhase('gameover');
            setBestScore(stateRef.current.bestScore);
            persistPrefs({ bestScore: stateRef.current.bestScore });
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
    [persistPrefs],
  );

  const handleRestart = useCallback(() => {
    const events: FlappyEvent[] = [];
    const nextColor = resolveBirdColor(birdChoiceRef.current);
    stateRef.current = resetToReady(stateRef.current, nextColor, events);
    stateRef.current.skyTheme = skyThemeRef.current;
    showPlayAgainRef.current = false;
    setShowPlayAgain(false);
    setPhase('ready');
    handleEvents(events);
  }, [handleEvents]);

  const handlePrimaryAction = useCallback(() => {
    if (settingsOpenRef.current) return;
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
    if (triggerFlap(state, events)) {
      if (prevPhase === 'ready') {
        setPhase('playing');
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

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      persistPrefs({ muted: next });
      return next;
    });
  }, [persistPrefs]);

  const handleBirdChoiceChange = useCallback(
    (choice: BirdColorChoice) => {
      setBirdChoice(choice);
      birdChoiceRef.current = choice;
      stateRef.current.birdColor = resolveBirdColor(choice);
      persistPrefs({ birdColor: choice });
    },
    [persistPrefs],
  );

  const handleSkyThemeChange = useCallback(
    (theme: SkyTheme) => {
      setSkyTheme(theme);
      skyThemeRef.current = theme;
      stateRef.current.skyTheme = theme;
      persistPrefs({ skyTheme: theme });
    },
    [persistPrefs],
  );

  // Measure available stage container and fit the exact 288:512 pixel aspect ratio generously
  useLayoutEffect(() => {
    const el = stageAreaRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      // Reserve 4px for the outer dark frame border (2px per side)
      const availW = Math.max(200, Math.floor(rect.width - 4));
      const availH = Math.max(320, Math.floor(rect.height - 4));

      let w = availW;
      let h = Math.floor(w / WORLD_ASPECT);
      if (h > availH) {
        h = availH;
        w = Math.floor(h * WORLD_ASPECT);
      }

      // Snap dimensions to whole integers to avoid sub-pixel canvas seam bleed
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

  // Size backing store to a crisp integer multiple of 288x512 based on display size + DPR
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
    renderFlappyFrame(ctx, assetsRef.current, stateRef.current, getWingFrameIndex(stateRef.current));
  }, [stageSize]);

  // Audio + Asset loading lifecycle
  useEffect(() => {
    const audio = new FlappyAudio(mutedRef.current);
    audioRef.current = audio;
    let active = true;
    loadFlappyAssets().then((assets) => {
      if (active) assetsRef.current = assets;
    });
    return () => {
      active = false;
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  // Fixed-timestep 60 Hz RAF loop (identical speed regardless of canvas size or refresh rate)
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
      accumulator += Math.min(rawDt, MAX_FRAME_DT);

      while (accumulator >= FIXED_DT) {
        const events = stepFlappyState(stateRef.current, FIXED_DT);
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

      renderFlappyFrame(ctx, assetsRef.current, stateRef.current, getWingFrameIndex(stateRef.current));
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [handleEvents]);

  // Keyboard controls: Space / ArrowUp flap, P / Esc pause (or close settings), M mute
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Escape' && settingsOpenRef.current) {
        e.preventDefault();
        setSettingsOpen(false);
        return;
      }

      if (e.code === 'Space' || e.code === 'ArrowUp') {
        if (settingsOpenRef.current) return;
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
        handleToggleMute();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePrimaryAction, handleToggleMute, handleTogglePause]);

  // Auto-pause when tab becomes hidden during active gameplay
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

  return (
    <div className="h-dvh w-full ludo-arena-bg flex flex-col items-center px-1.5 pt-2 pb-1.5 sm:px-4 sm:py-3 overflow-hidden select-none">
      {/* Single compact top header row — zero overlap on 360px */}
      <header className="w-full max-w-[640px] flex items-center justify-between gap-2 shrink-0 mb-1.5 sm:mb-2 px-0.5">
        <button
          type="button"
          data-testid="flappy-home-btn"
          onClick={onBackHome}
          className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border-2 border-amber-400/85 text-white font-display text-xs sm:text-sm font-semibold flex items-center gap-1 shadow-[0_4px_14px_rgba(4,22,54,0.45)] transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Home</span>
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

      {/* Maximized responsive stage filling remaining mobile & desktop viewport */}
      <main
        ref={stageAreaRef}
        className="w-full flex-1 min-h-0 flex items-center justify-center overflow-hidden"
      >
        {/* Solid dark outer frame separate from canvas clip box — eliminates any yellow border seam bleed */}
        <div
          className="p-[2px] rounded-2xl bg-[#052654] shadow-[0_14px_36px_rgba(4,22,54,0.62)] ring-1 ring-amber-300/35 shrink-0"
          style={{ width: stageSize.w + 4, height: stageSize.h + 4 }}
        >
          <div
            className="relative rounded-[14px] overflow-hidden"
            style={{
              width: stageSize.w,
              height: stageSize.h,
              backgroundColor: skyTheme === 'night' ? '#008793' : '#4ec0ca',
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

            {/* Ready prompt badge in lower band */}
            {phase === 'ready' && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[8%] flex flex-col items-center gap-1 px-4 text-center">
                <span
                  className="font-display font-bold tracking-wide text-white drop-shadow-[0_2px_0_rgba(51,36,24,0.92)]"
                  style={{ fontSize: `${Math.max(13, Math.round(stageSize.w * 0.044))}px` }}
                >
                  Tap or press Space to fly
                </span>
                {bestScore > 0 && (
                  <span
                    className="font-semibold text-amber-200 drop-shadow-[0_1.5px_0_rgba(51,36,24,0.92)]"
                    style={{ fontSize: `${Math.max(11, Math.round(stageSize.w * 0.036))}px` }}
                  >
                    Best: {bestScore}
                  </span>
                )}
              </div>
            )}

            {/* Paused overlay (only shown when Settings drawer isn't covering it) */}
            {phase === 'paused' && !settingsOpen && (
              <div className="absolute inset-0 bg-[#052654]/62 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-4">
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
            )}

            {/* Game Over Play Again button positioned directly beneath the canvas score panel */}
            {phase === 'gameover' && showPlayAgain && (
              <div className="absolute inset-x-0 top-[62.5%] flex justify-center px-4">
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
          </div>
        </div>
      </main>

      {/* PlayPal-styled Settings modal/tray */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#031836]/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="flappy-settings-title"
            data-testid="flappy-settings-dialog"
            className="w-full max-w-[332px] player-card-frame rounded-2xl p-5 flex flex-col gap-4 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="flappy-settings-title" className="font-display text-xl font-bold text-amber-300">
                Settings
              </h2>
              <button
                type="button"
                aria-label="Close settings"
                onClick={() => setSettingsOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Bird Color */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-blue-100/85">
                Bird Color
              </span>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Bird color">
                {BIRD_CHOICES.map((opt) => {
                  const active = birdChoice === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleBirdChoiceChange(opt.id)}
                      className={`h-10 px-3 rounded-xl flex items-center justify-center gap-2 font-display text-sm font-semibold transition-all cursor-pointer border-2 ${
                        active
                          ? 'bg-amber-400 border-amber-200 text-slate-950 shadow-sm'
                          : 'bg-[#052654] border-white/15 text-blue-100 hover:bg-white/10'
                      }`}
                    >
                      {opt.id === 'random' ? (
                        <Shuffle className="w-4 h-4 shrink-0" />
                      ) : (
                        <span className={`w-4 h-4 rounded-full border-2 shrink-0 ${opt.dotClass}`} />
                      )}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sky Theme */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-blue-100/85">
                Sky
              </span>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Sky theme">
                <button
                  type="button"
                  aria-pressed={skyTheme === 'day'}
                  onClick={() => handleSkyThemeChange('day')}
                  className={`h-10 rounded-xl flex items-center justify-center gap-2 font-display text-sm font-semibold transition-all cursor-pointer border-2 ${
                    skyTheme === 'day'
                      ? 'bg-amber-400 border-amber-200 text-slate-950 shadow-sm'
                      : 'bg-[#052654] border-white/15 text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <Sun className="w-4 h-4" />
                  <span>Day</span>
                </button>
                <button
                  type="button"
                  aria-pressed={skyTheme === 'night'}
                  onClick={() => handleSkyThemeChange('night')}
                  className={`h-10 rounded-xl flex items-center justify-center gap-2 font-display text-sm font-semibold transition-all cursor-pointer border-2 ${
                    skyTheme === 'night'
                      ? 'bg-amber-400 border-amber-200 text-slate-950 shadow-sm'
                      : 'bg-[#052654] border-white/15 text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <Moon className="w-4 h-4" />
                  <span>Night</span>
                </button>
              </div>
            </div>

            {/* Sound Toggle */}
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-blue-100/85">
                Sound
              </span>
              <button
                type="button"
                data-testid="flappy-mute-btn"
                aria-pressed={muted}
                onClick={handleToggleMute}
                className={`h-10 px-4 rounded-xl flex items-center gap-2 font-display text-sm font-semibold transition-all cursor-pointer border-2 ${
                  muted
                    ? 'bg-[#052654] border-amber-300/60 text-amber-200 hover:bg-white/10'
                    : 'bg-emerald-500 border-emerald-200 text-slate-950 shadow-sm'
                }`}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                <span>{muted ? 'Muted' : 'Sound On'}</span>
              </button>
            </div>

            <div className="pt-2 border-t border-white/15 flex items-center justify-between gap-2 text-[11px] font-medium text-blue-100/75">
              <span>Space / ↑ Flap • P Pause • M Mute</span>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="h-8 px-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-xs font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
