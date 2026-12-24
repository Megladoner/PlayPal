import { ArrowLeft, Pause, Play, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
import { createEffectsState, resetEffectsTrail, stepEffects, type FlappyEffectsState } from './flappyEffects';
import { getWingFrameIndex } from './flappyEngine';
import { loadFlappyPersistedData } from './flappySettings';
import {
  createReplayRunner,
  FLAPPY_REPLAY_SETTLE_TICKS,
  formatFlappyBirdLabel,
  formatFlappyDuration,
  formatFlappySkyLabel,
  type SavedFlappyRun,
} from './flappyStats';
import { FIXED_DT, MAX_FRAME_DT, WORLD_HEIGHT, WORLD_WIDTH, type FlappyEvent } from './flappyTypes';

interface FlappyReplayViewProps {
  run: SavedFlappyRun;
  profile: UserProfile | null;
  onBackHome: () => void;
  onOpenProfile: () => void;
}

const SPEED_OPTIONS: Array<0.5 | 1 | 2> = [0.5, 1, 2];
const WORLD_ASPECT = WORLD_WIDTH / WORLD_HEIGHT;

export function FlappyReplayView({
  run,
  profile,
  onBackHome,
  onOpenProfile,
}: FlappyReplayViewProps) {
  const maxTick = Math.max(1, run.totalTicks + FLAPPY_REPLAY_SETTLE_TICKS);

  const [playing, setPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<0.5 | 1 | 2>(1);
  const [currentTick, setCurrentTick] = useState<number>(0);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({
    w: WORLD_WIDTH,
    h: WORLD_HEIGHT,
  });

  const stageAreaRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetsRef = useRef<FlappyAssets>(getCachedFlappyAssets() ?? createEmptyAssets());
  const audioRef = useRef<FlappyAudio | null>(null);
  const effectsRef = useRef<FlappyEffectsState>(createEffectsState());
  const runnerRef = useRef(createReplayRunner(run));
  const playingRef = useRef<boolean>(playing);
  playingRef.current = playing;
  const speedRef = useRef<0.5 | 1 | 2>(speed);
  speedRef.current = speed;
  const lastReportedTickRef = useRef<number>(0);

  const playEvents = useCallback((events: FlappyEvent[]) => {
    const audio = audioRef.current;
    if (!audio) return;
    for (const ev of events) {
      if (ev.type === 'flap') audio.play('wing');
      else if (ev.type === 'point') audio.play('point');
      else if (ev.type === 'hit' || ev.type === 'god_hit') audio.play('hit');
      else if (ev.type === 'die') window.setTimeout(() => audioRef.current?.play('die'), 110);
    }
  }, []);

  const drawCurrent = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const state = runnerRef.current.getState();
    renderFlappyFrame(
      ctx,
      assetsRef.current,
      state,
      getWingFrameIndex(state),
      runnerRef.current.getSettings(),
      effectsRef.current,
    );
  }, []);

  const seekToTick = useCallback(
    (targetTick: number, resumePlaying?: boolean) => {
      const clamped = Math.max(0, Math.min(maxTick, Math.floor(targetTick)));
      const rebuilt = createReplayRunner(run);
      resetEffectsTrail(effectsRef.current);
      const settings = rebuilt.getSettings();
      while (rebuilt.getTick() < clamped) {
        rebuilt.step();
        stepEffects(
          effectsRef.current,
          rebuilt.getState(),
          settings.weather,
          settings.birdTrail,
          FIXED_DT,
          settings.gameSpeed,
          { quality: settings.graphicsQuality, autoSky: settings.skyTheme === 'auto' },
        );
      }
      runnerRef.current = rebuilt;
      lastReportedTickRef.current = clamped;
      setCurrentTick(clamped);
      if (resumePlaying !== undefined) {
        setPlaying(resumePlaying);
      }
      drawCurrent();
    },
    [drawCurrent, maxTick, run],
  );

  // Reset runner whenever a different saved run is loaded
  useEffect(() => {
    runnerRef.current = createReplayRunner(run);
    resetEffectsTrail(effectsRef.current);
    lastReportedTickRef.current = 0;
    setCurrentTick(0);
    setPlaying(true);
    drawCurrent();
  }, [drawCurrent, run]);

  // Measure available stage area cleanly matching FlappyGame.tsx
  useLayoutEffect(() => {
    const el = stageAreaRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const availW = Math.max(200, Math.floor(rect.width - 4));
      const availH = Math.max(260, Math.floor(rect.height - 4));
      let w = availW;
      let h = Math.floor(w / WORLD_ASPECT);
      if (h > availH) {
        h = availH;
        w = Math.floor(h * WORLD_ASPECT);
      }
      w = Math.max(200, Math.floor(w));
      h = Math.max(260, Math.floor(h));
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

  // Size DPR backing store crisp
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
    drawCurrent();
  }, [drawCurrent, stageSize]);

  // Preload assets & muted-aware audio
  useEffect(() => {
    const muted = loadFlappyPersistedData().settings.muted;
    const audio = new FlappyAudio(muted);
    audioRef.current = audio;
    let active = true;
    const cached = getCachedFlappyAssets();
    if (cached) {
      assetsRef.current = cached;
      drawCurrent();
    } else {
      loadFlappyAssets().then((assets) => {
        if (active) {
          assetsRef.current = assets;
          drawCurrent();
        }
      });
    }
    return () => {
      active = false;
      audio.dispose();
      audioRef.current = null;
    };
  }, [drawCurrent]);

  // Playback RAF loop using fixed 60 Hz steps scaled by playback speed
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;

    const tick = (now: number) => {
      const rawDt = Math.max(0, (now - lastTime) / 1000);
      lastTime = now;

      if (playingRef.current) {
        accumulator += Math.min(rawDt, MAX_FRAME_DT) * speedRef.current;
        const runner = runnerRef.current;
        const settings = runner.getSettings();

        while (accumulator >= FIXED_DT && runner.getTick() < maxTick) {
          const events = runner.step();
          stepEffects(
            effectsRef.current,
            runner.getState(),
            settings.weather,
            settings.birdTrail,
            FIXED_DT,
            settings.gameSpeed,
            { quality: settings.graphicsQuality, autoSky: settings.skyTheme === 'auto' },
          );
          if (events.length > 0 && speedRef.current <= 1) {
            playEvents(events);
          } else if (events.some((e) => e.type === 'point' || e.type === 'hit')) {
            playEvents(events.filter((e) => e.type === 'point' || e.type === 'hit'));
          }
          accumulator -= FIXED_DT;
        }

        const current = runner.getTick();
        if (current !== lastReportedTickRef.current && (current - lastReportedTickRef.current >= 2 || current >= maxTick)) {
          lastReportedTickRef.current = current;
          setCurrentTick(current);
        }

        if (current >= maxTick) {
          setPlaying(false);
          accumulator = 0;
        }
      }

      drawCurrent();
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [drawCurrent, maxTick, playEvents]);

  // Keyboard shortcuts: Space play/pause, Esc back home
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onBackHome();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        audioRef.current?.unlockAndPreload();
        if (runnerRef.current.getTick() >= maxTick) {
          seekToTick(0, true);
        } else {
          setPlaying((p) => !p);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [maxTick, onBackHome, seekToTick]);

  const handleTogglePlay = () => {
    audioRef.current?.unlockAndPreload();
    if (runnerRef.current.getTick() >= maxTick) {
      seekToTick(0, true);
    } else {
      setPlaying((p) => !p);
    }
  };

  const handleCycleSpeed = () => {
    setSpeed((prev) => {
      const idx = SPEED_OPTIONS.indexOf(prev);
      return SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] ?? 1;
    });
  };

  const totalSecMs = Math.round((maxTick / 60) * 1000);
  const currentSecMs = Math.round((currentTick / 60) * 1000);

  return (
    <div
      className="ui-screen-enter h-dvh w-full ludo-arena-bg flex flex-col items-center px-1.5 pt-2 pb-2 sm:px-4 sm:py-3 overflow-hidden select-none"
      data-testid="flappy-replay-view"
    >
      {/* Header matching FlappyGame */}
      <header className="w-full max-w-[640px] flex items-center justify-between gap-2 shrink-0 mb-1.5 sm:mb-2 px-0.5">
        <button
          type="button"
          data-testid="flappy-replay-home-btn"
          onClick={onBackHome}
          className="h-9 sm:h-10 px-2.5 sm:px-3.5 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border-2 border-amber-400/85 text-white font-display text-xs sm:text-sm font-semibold flex items-center gap-1 shadow-[0_4px_14px_rgba(4,22,54,0.45)] transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Home</span>
        </button>

        <div className="min-w-0 text-center hidden sm:block">
          <span className="font-display text-sm font-bold text-amber-200 truncate">
            {run.score} pts · {formatFlappyBirdLabel(run.birdColor)} · {formatFlappySkyLabel(run.skyTheme)}
          </span>
        </div>

        {profile ? (
          <div className="min-w-0 max-w-[146px] sm:max-w-[190px] [&>button]:max-w-full [&>button]:h-9 sm:[&>button]:h-10 [&>button]:pl-1 [&>button]:pr-2.5 sm:[&>button]:pr-3.5">
            <ProfileButton profile={profile} onClick={onOpenProfile} />
          </div>
        ) : (
          <span className="font-display text-xs font-semibold text-amber-200 px-1.5 whitespace-nowrap">
            {run.score} pts
          </span>
        )}
      </header>

      {/* Canvas stage */}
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
              backgroundColor: run.skyTheme === 'night' ? '#008793' : '#4ec0ca',
            }}
          >
            <canvas
              ref={canvasRef}
              data-testid="flappy-replay-canvas"
              aria-label="Flappy Bird replay canvas"
              onClick={handleTogglePlay}
              className="block w-full h-full cursor-pointer"
              style={{ imageRendering: 'pixelated' }}
            />

            <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5">
              <span
                data-testid="flappy-replay-badge"
                className="px-2 py-0.5 rounded bg-rose-500 border border-rose-900/70 font-mono text-[10px] font-bold tracking-wider text-white shadow-sm"
              >
                REPLAY
              </span>
              {!run.isFair && (
                <span className="px-2 py-0.5 rounded bg-amber-400 border border-amber-900/70 font-mono text-[10px] font-bold tracking-wide text-slate-950 shadow-sm">
                  CUSTOM
                </span>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Compact Replay Controls bar */}
      <div className="w-full max-w-[420px] mt-2 px-3 py-2 rounded-2xl bg-[#052654]/92 border border-amber-400/45 shadow-[0_6px_18px_rgba(4,22,54,0.45)] flex flex-col gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-blue-100/85 tabular-nums w-8 shrink-0">
            {formatFlappyDuration(currentSecMs)}
          </span>
          <input
            type="range"
            data-testid="flappy-replay-scrubber"
            aria-label="Replay progress"
            min={0}
            max={maxTick}
            value={currentTick}
            onChange={(e) => seekToTick(Number(e.target.value), false)}
            className="flex-1 h-2 rounded-full accent-amber-400 cursor-pointer bg-[#083875]"
          />
          <span className="font-mono text-[10px] text-blue-100/85 tabular-nums w-8 text-right shrink-0">
            {formatFlappyDuration(totalSecMs)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="flappy-replay-toggle-btn"
              onClick={handleTogglePlay}
              aria-label={playing ? 'Pause replay' : 'Play replay'}
              className="h-9 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{playing ? 'Pause' : currentTick >= maxTick ? 'Replay' : 'Play'}</span>
            </button>
            <button
              type="button"
              data-testid="flappy-replay-restart-btn"
              onClick={() => seekToTick(0, true)}
              aria-label="Restart replay"
              className="h-9 w-9 rounded-xl bg-[#083875] hover:bg-[#0b4ca0] border border-white/15 text-white flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            data-testid="flappy-replay-speed-btn"
            onClick={handleCycleSpeed}
            aria-label={`Playback speed ${speed}x`}
            className="h-9 px-3 rounded-xl bg-[#083875] hover:bg-[#0b4ca0] border border-amber-300/45 text-amber-200 font-mono text-xs font-bold cursor-pointer tabular-nums"
          >
            {speed}x
          </button>
        </div>
      </div>
    </div>
  );
}
