import {
  ArrowLeft,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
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

export function FlappyGame({ profile, onBackHome, onOpenProfile }: FlappyGameProps) {
  const initialStorage = useRef(loadFlappyStorage()).current;

  const [birdChoice, setBirdChoice] = useState<BirdColorChoice>(initialStorage.birdColor);
  const [skyTheme, setSkyTheme] = useState<SkyTheme>(initialStorage.skyTheme);
  const [muted, setMuted] = useState<boolean>(initialStorage.muted);
  const [phase, setPhase] = useState<FlappyPhase>('ready');
  const [bestScore, setBestScore] = useState<number>(initialStorage.bestScore);
  const [showPlayAgain, setShowPlayAgain] = useState<boolean>(false);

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
  const showPlayAgainRef = useRef<boolean>(false);

  const persistPrefs = useCallback(
    (overrides?: Partial<{ bestScore: number; birdColor: BirdColorChoice; skyTheme: SkyTheme; muted: boolean }>) => {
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

  // Fixed-timestep 60 Hz RAF loop (identical speed on 60/90/120/144 Hz screens)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(WORLD_WIDTH * dpr);
    canvas.height = Math.round(WORLD_HEIGHT * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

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

  // Keyboard controls: Space / ArrowUp flap, P / Esc pause, M mute
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space' || e.code === 'ArrowUp') {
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

  return (
    <div className="min-h-dvh w-full ludo-arena-bg flex flex-col items-center px-3 pt-3 pb-4 sm:px-6 sm:py-5 overflow-x-hidden select-none">
      {/* Top navigation matching ChessHub / TitleHub with zero overlap on 360px */}
      <header className="w-full max-w-[440px] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          data-testid="flappy-home-btn"
          onClick={onBackHome}
          className="h-10 sm:h-11 px-3 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border-2 border-amber-400/85 text-white font-display text-sm font-semibold flex items-center gap-1.5 shadow-[0_4px_14px_rgba(4,22,54,0.45)] transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Home</span>
        </button>

        {profile ? (
          <ProfileButton profile={profile} onClick={onOpenProfile} />
        ) : (
          <span className="font-display text-sm font-semibold text-amber-200 px-2">
            Best: {bestScore}
          </span>
        )}
      </header>

      {/* Compact options bar: Bird color, Sky theme, Pause, Mute */}
      <div
        className="w-full max-w-[440px] mt-2.5 px-2 py-1.5 rounded-2xl bg-[#052654]/90 border border-amber-300/45 shadow-[0_4px_14px_rgba(4,22,54,0.35)] flex items-center justify-between gap-1.5 shrink-0"
        role="toolbar"
        aria-label="Flappy Bird options"
      >
        <div className="flex items-center gap-1" role="group" aria-label="Bird color">
          {BIRD_CHOICES.map((opt) => {
            const active = birdChoice === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                title={`Bird: ${opt.label}`}
                aria-label={`${opt.label} bird`}
                aria-pressed={active}
                onClick={() => handleBirdChoiceChange(opt.id)}
                className={`h-8 w-8 rounded-lg flex items-center justify-center transition-all cursor-pointer border ${
                  active
                    ? 'bg-amber-400 border-amber-200 text-slate-950 shadow-sm'
                    : 'bg-white/5 border-white/15 text-blue-100 hover:bg-white/15'
                }`}
              >
                {opt.id === 'random' ? (
                  <Shuffle className="w-3.5 h-3.5" />
                ) : (
                  <span className={`w-4 h-4 rounded-full border-2 ${opt.dotClass}`} />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <div className="flex items-center rounded-lg bg-white/5 border border-white/15 p-0.5">
            <button
              type="button"
              title="Day sky"
              aria-label="Day sky"
              aria-pressed={skyTheme === 'day'}
              onClick={() => handleSkyThemeChange('day')}
              className={`h-7 w-7 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                skyTheme === 'day'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-blue-100 hover:bg-white/10'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Night sky"
              aria-label="Night sky"
              aria-pressed={skyTheme === 'night'}
              onClick={() => handleSkyThemeChange('night')}
              className={`h-7 w-7 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                skyTheme === 'night'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-blue-100 hover:bg-white/10'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            title={phase === 'paused' ? 'Resume (P)' : 'Pause (P)'}
            aria-label={phase === 'paused' ? 'Resume game' : 'Pause game'}
            disabled={phase !== 'playing' && phase !== 'paused'}
            onClick={handleTogglePause}
            className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 disabled:cursor-default border border-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            {phase === 'paused' ? (
              <Play className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Pause className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            title={muted ? 'Unmute (M)' : 'Mute (M)'}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            aria-pressed={muted}
            onClick={handleToggleMute}
            className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            {muted ? <VolumeX className="w-4 h-4 text-amber-300" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Main game stage sized cleanly for 360x740 mobile and desktop */}
      <main className="w-full flex-1 flex flex-col items-center justify-center min-h-0 mt-2.5">
        <div
          className="relative w-full max-w-[332px] sm:max-w-[360px] max-h-[calc(100dvh-158px)] rounded-2xl overflow-hidden border-[3px] border-amber-400/90 shadow-[0_14px_36px_rgba(4,22,54,0.6)] bg-[#4ec0ca]"
          style={{ aspectRatio: `${WORLD_WIDTH} / ${WORLD_HEIGHT}` }}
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

          {/* Ready prompt badge in lower sky/ground band */}
          {phase === 'ready' && (
            <div className="pointer-events-none absolute inset-x-0 bottom-[10%] flex flex-col items-center gap-1 px-4 text-center">
              <span className="font-display text-sm font-bold tracking-wide text-white drop-shadow-[0_2px_0_rgba(51,36,24,0.9)]">
                Tap or press Space to fly
              </span>
              {bestScore > 0 && (
                <span className="text-xs font-semibold text-amber-200 drop-shadow-[0_1.5px_0_rgba(51,36,24,0.9)]">
                  Best: {bestScore}
                </span>
              )}
            </div>
          )}

          {/* Paused overlay */}
          {phase === 'paused' && (
            <div className="absolute inset-0 bg-[#052654]/65 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-4">
              <div className="font-display text-3xl font-bold text-amber-300 drop-shadow-[0_3px_0_rgba(5,38,84,0.9)]">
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
            <div className="absolute inset-x-0 bottom-[18%] flex justify-center px-4">
              <button
                type="button"
                data-testid="flappy-play-again-btn"
                onClick={handleRestart}
                className="h-12 px-7 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 font-display text-lg font-bold flex items-center gap-2 border-2 border-white shadow-[0_6px_0_#065f46,0_10px_20px_rgba(0,0,0,0.4)] cursor-pointer transition-transform active:translate-y-0.5"
              >
                <RotateCcw className="w-5 h-5" />
                <span>Play Again</span>
              </button>
            </div>
          )}
        </div>

        <p className="hidden sm:block mt-2.5 text-xs font-medium text-blue-100/80 tracking-wide">
          Space / ↑ Flap &nbsp;•&nbsp; P Pause &nbsp;•&nbsp; M Mute
        </p>
      </main>
    </div>
  );
}
