import {
  FastForward,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { poolAudio } from './poolAudio';
import { PoolBoard } from './PoolBoard';
import {
  clonePoolBalls,
  createShotTelemetry,
  getBallById,
  launchCueBall,
  stepPoolPhysics,
} from './poolPhysics';
import { createNewPoolGame, evaluatePoolShot } from './poolRules';
import type { PoolReplayData, PoolReplayShot } from './poolStats';
import {
  CUE_BALL_ID,
  FIXED_DT,
  MAX_SHOT_TICKS,
  PHYSICS_SUBSTEPS,
  POOL_POCKETS,
  type PoolBall,
  type PoolGameState,
  type PoolPocketingAnimation,
  type PoolShotTelemetry,
  type PoolThemeId,
} from './poolTypes';

interface PoolReplayModalProps {
  replay: PoolReplayData;
  themeId: PoolThemeId;
  onClose: () => void;
}

function cloneGameState(state: PoolGameState): PoolGameState {
  return {
    ...state,
    balls: clonePoolBalls(state.balls),
    players: {
      p1: { ...state.players.p1 },
      p2: { ...state.players.p2 },
    },
    lastPocketedIds: [...state.lastPocketedIds],
    result: state.result ? { ...state.result } : null,
  };
}

function prepareStateForShot(base: PoolGameState, shot: PoolReplayShot): PoolGameState {
  const prepared = cloneGameState(base);
  prepared.currentTurn = shot.shooterSide;
  prepared.turnPhase = 'aiming';
  if (shot.cuePlacement) {
    const cue = getBallById(prepared.balls, CUE_BALL_ID);
    if (cue) {
      cue.x = shot.cuePlacement.x;
      cue.y = shot.cuePlacement.y;
      cue.vx = 0;
      cue.vy = 0;
      cue.pocketed = false;
    }
  }
  return prepared;
}

function buildReplayTimeline(replay: PoolReplayData): {
  states: PoolGameState[];
  captions: string[];
} {
  const initial = createNewPoolGame({
    mode: replay.mode,
    p1Name: replay.p1Name,
    p2Name: replay.p2Name,
    aiSide: null,
  });

  const states: PoolGameState[] = [initial];
  const captions: string[] = [];

  for (const shot of replay.shots) {
    const prev = states[states.length - 1];
    const preState = prepareStateForShot(prev, shot);
    const preBalls = clonePoolBalls(preState.balls);
    const simBalls = clonePoolBalls(preState.balls);
    const telemetry = createShotTelemetry();

    const launched = launchCueBall(simBalls, { angle: shot.angle, power: shot.power });
    if (launched) {
      for (let tick = 0; tick < MAX_SHOT_TICKS; tick += 1) {
        const res = stepPoolPhysics(simBalls, FIXED_DT, PHYSICS_SUBSTEPS, telemetry);
        if (res.settled) break;
      }
      const { nextState, summary } = evaluatePoolShot(preState, preBalls, simBalls, telemetry);
      states.push(nextState);
      captions.push(shot.note || summary.message || '');
    } else {
      states.push(cloneGameState(preState));
      captions.push(shot.note || '');
    }
  }

  return { states, captions };
}

function safeAudioCall(fn: () => void): void {
  try {
    fn();
  } catch {
    // Ignore audio errors when Web Audio isn't unlocked or available
  }
}

export function PoolReplayModal({ replay, themeId, onClose }: PoolReplayModalProps) {
  const totalShots = replay.shots.length;

  const { states: timeline, captions: computedCaptions } = useMemo(
    () => buildReplayTimeline(replay),
    [replay],
  );

  // shotIndex represents the active shot (0 .. totalShots - 1).
  // When showingEndState is true, the board displays the settled post-shot table of the final shot.
  const [shotIndex, setShotIndex] = useState(0);
  const [showingEndState, setShowingEndState] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [captionText, setCaptionText] = useState<string>(() => {
    const first = replay.shots[0];
    return first ? `${first.shooterName} to break` : 'No shots recorded';
  });
  const [captionIsFoul, setCaptionIsFoul] = useState(false);
  const [renderVersion, setRenderVersion] = useState(0);

  const liveBallsRef = useRef<PoolBall[]>(clonePoolBalls(timeline[0].balls));
  const livePhaseRef = useRef<'aiming' | 'moving'>('aiming');
  const pocketAnimsRef = useRef<PoolPocketingAnimation[]>([]);
  const telemetryRef = useRef<PoolShotTelemetry | null>(null);
  const rafRef = useRef<number | null>(null);
  const nextTimerRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const accumulatorRef = useRef<number>(0);
  const isPlayingRef = useRef(isPlaying);
  const speedRef = useRef<1 | 2>(speed);
  const activeShotIndexRef = useRef(shotIndex);

  isPlayingRef.current = isPlaying;
  speedRef.current = speed;
  activeShotIndexRef.current = shotIndex;

  const stopAllLoops = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (nextTimerRef.current !== null) {
      window.clearTimeout(nextTimerRef.current);
      nextTimerRef.current = null;
    }
    lastFrameMsRef.current = 0;
    accumulatorRef.current = 0;
    telemetryRef.current = null;
    pocketAnimsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      stopAllLoops();
    };
  }, [stopAllLoops]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const showStaticShot = useCallback(
    (idx: number, endState = false) => {
      stopAllLoops();
      const clamped = Math.max(0, Math.min(totalShots - 1, idx));
      activeShotIndexRef.current = clamped;
      setShotIndex(clamped);
      setShowingEndState(endState);

      if (endState) {
        const finalState = timeline[totalShots] ?? timeline[timeline.length - 1];
        liveBallsRef.current = clonePoolBalls(finalState.balls);
        livePhaseRef.current = 'aiming';
        const lastShot = replay.shots[totalShots - 1];
        const summary = computedCaptions[totalShots - 1] || lastShot?.note || 'Match complete';
        setCaptionText(lastShot ? `${lastShot.shooterName}: ${summary}` : 'Match complete');
        setCaptionIsFoul(Boolean(lastShot?.foul));
      } else {
        const shot = replay.shots[clamped];
        const preState = prepareStateForShot(timeline[clamped], shot);
        liveBallsRef.current = clonePoolBalls(preState.balls);
        livePhaseRef.current = 'aiming';
        const powerPct = Math.round(shot.power * 100);
        setCaptionText(
          clamped === 0
            ? `${shot.shooterName} breaks (${powerPct}% power)`
            : `${shot.shooterName} · Shot ${clamped + 1} (${powerPct}% power)`,
        );
        setCaptionIsFoul(false);
      }

      setRenderVersion((v) => v + 1);
    },
    [computedCaptions, replay.shots, stopAllLoops, timeline, totalShots],
  );

  const animateShotRef = useRef<(idx: number) => void>(() => {});

  const animateShot = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= totalShots) {
        setIsPlaying(false);
        return;
      }

      stopAllLoops();
      activeShotIndexRef.current = idx;
      setShotIndex(idx);
      setShowingEndState(false);

      const shot = replay.shots[idx];
      const preState = prepareStateForShot(timeline[idx], shot);
      const balls = clonePoolBalls(preState.balls);
      const telemetry = createShotTelemetry();

      if (!launchCueBall(balls, { angle: shot.angle, power: shot.power })) {
        showStaticShot(idx + 1 < totalShots ? idx + 1 : idx, idx + 1 >= totalShots);
        return;
      }

      safeAudioCall(() => poolAudio.playCueStrike(shot.power));

      liveBallsRef.current = balls;
      livePhaseRef.current = 'moving';
      telemetryRef.current = telemetry;
      pocketAnimsRef.current = [];
      setCaptionText(`${shot.shooterName} shoots…`);
      setCaptionIsFoul(false);
      setRenderVersion((v) => v + 1);

      const step = (nowMs: number) => {
        if (lastFrameMsRef.current === 0) {
          lastFrameMsRef.current = nowMs;
        }
        const frameDt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMsRef.current) / 1000));
        lastFrameMsRef.current = nowMs;
        const speedMult = speedRef.current;
        accumulatorRef.current += frameDt * speedMult;

        if (pocketAnimsRef.current.length > 0) {
          pocketAnimsRef.current = pocketAnimsRef.current
            .map((a) => ({ ...a, progress: a.progress + frameDt * speedMult * 3.8 }))
            .filter((a) => a.progress < 1);
        }

        let settledNow = false;
        const activeTelemetry = telemetryRef.current;

        if (livePhaseRef.current === 'moving' && activeTelemetry) {
          while (accumulatorRef.current >= FIXED_DT) {
            accumulatorRef.current -= FIXED_DT;
            const res = stepPoolPhysics(
              liveBallsRef.current,
              FIXED_DT,
              PHYSICS_SUBSTEPS,
              activeTelemetry,
            );

            for (const ev of res.events) {
              if (ev.type === 'ball_hit') {
                safeAudioCall(() => poolAudio.playBallHit(ev.intensity));
              } else if (ev.type === 'rail_hit') {
                safeAudioCall(() => poolAudio.playRailHit(ev.intensity));
              } else if (ev.type === 'pocket') {
                safeAudioCall(() => poolAudio.playPocketDrop());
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

        if (settledNow) {
          livePhaseRef.current = 'aiming';
          telemetryRef.current = null;
          const postState = timeline[idx + 1] ?? timeline[timeline.length - 1];
          liveBallsRef.current = clonePoolBalls(postState.balls);

          const note = computedCaptions[idx] || shot.note || 'Shot complete';
          setCaptionText(`${shot.shooterName}: ${note}`);
          setCaptionIsFoul(Boolean(shot.foul));
          if (shot.foul) {
            safeAudioCall(() => poolAudio.playFoul());
          }
          if (idx + 1 >= totalShots) {
            setShowingEndState(true);
            setIsPlaying(false);
            safeAudioCall(() => poolAudio.playWin());
          }
        }

        setRenderVersion((v) => v + 1);

        if (livePhaseRef.current === 'moving' || pocketAnimsRef.current.length > 0) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          rafRef.current = null;
          lastFrameMsRef.current = 0;
          accumulatorRef.current = 0;

          if (settledNow && isPlayingRef.current && idx + 1 < totalShots) {
            const delayMs = speedRef.current === 2 ? 420 : 720;
            nextTimerRef.current = window.setTimeout(() => {
              nextTimerRef.current = null;
              if (isPlayingRef.current) {
                animateShotRef.current(idx + 1);
              }
            }, delayMs);
          }
        }
      };

      rafRef.current = requestAnimationFrame(step);
    },
    [computedCaptions, replay.shots, showStaticShot, stopAllLoops, timeline, totalShots],
  );

  animateShotRef.current = animateShot;

  const handleTogglePlay = () => {
    safeAudioCall(() => poolAudio.unlock());
    if (isPlaying) {
      setIsPlaying(false);
      isPlayingRef.current = false;
      if (nextTimerRef.current !== null) {
        window.clearTimeout(nextTimerRef.current);
        nextTimerRef.current = null;
      }
      if (livePhaseRef.current === 'moving') {
        showStaticShot(shotIndex, false);
      }
      return;
    }

    const startIdx = showingEndState ? 0 : shotIndex;
    setIsPlaying(true);
    isPlayingRef.current = true;
    animateShot(startIdx);
  };

  const handlePrev = () => {
    setIsPlaying(false);
    isPlayingRef.current = false;
    if (showingEndState) {
      showStaticShot(totalShots - 1, false);
      return;
    }
    showStaticShot(Math.max(0, shotIndex - 1), false);
  };

  const handleNext = () => {
    setIsPlaying(false);
    isPlayingRef.current = false;
    if (showingEndState) {
      showStaticShot(totalShots - 1, true);
      return;
    }
    if (shotIndex + 1 < totalShots) {
      showStaticShot(shotIndex + 1, false);
    } else {
      showStaticShot(totalShots - 1, true);
    }
  };

  const handleToggleSpeed = () => {
    setSpeed((prev) => (prev === 1 ? 2 : 1));
  };

  const activeShot = replay.shots[shotIndex];
  const displayState = showingEndState ? timeline[totalShots] : timeline[shotIndex];
  const winnerName = replay.winnerSide === 'p1' ? replay.p1Name : replay.p2Name;
  const modeLabel =
    replay.mode === 'online'
      ? `Online · ${replay.matchMode ?? '1v1'}`
      : replay.mode === 'ai'
        ? 'Vs Computer'
        : 'Local';

  const noop = useCallback(() => {}, []);

  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="8 Ball Pool Match Replay"
        data-testid="pool-replay-modal"
        className="ui-modal-card player-card-frame w-full max-w-[680px] rounded-2xl p-3 sm:p-4 flex flex-col gap-2.5 max-h-[94dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                {replay.p1Name} vs {replay.p2Name}
              </h2>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-300/30 shrink-0">
                {modeLabel}
              </span>
            </div>
            <p className="text-[11px] text-blue-100/75 truncate">
              Winner: <span className="font-semibold text-amber-300">{winnerName}</span>
            </p>
          </div>
          <button
            type="button"
            aria-label="Close replay"
            data-testid="pool-replay-close"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/15 text-blue-100 inline-flex items-center justify-center cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Read-only Pool Board */}
        <div className="w-full rounded-xl overflow-hidden bg-[#041d42] border border-white/10">
          <PoolBoard
            balls={liveBallsRef.current}
            pocketingAnims={pocketAnimsRef.current}
            turnPhase={livePhaseRef.current}
            isBreakShot={!showingEndState && shotIndex === 0}
            ballInHand="none"
            currentGroup={
              activeShot && displayState
                ? displayState.players[activeShot.shooterSide].group
                : null
            }
            themeId={themeId}
            aimAngle={activeShot?.angle ?? 0}
            renderVersion={renderVersion}
            disabled
            hidePowerBar
            showGuideWhenDisabled={!showingEndState && livePhaseRef.current === 'aiming'}
            onAimChange={noop}
            onPlaceCueBall={noop}
            onShoot={noop}
          />
        </div>

        {/* Status Caption */}
        <div
          data-testid="pool-replay-caption"
          className={`rounded-xl px-3 py-2 text-xs font-medium border truncate text-center ${
            captionIsFoul
              ? 'bg-rose-950/70 border-rose-400/50 text-rose-100'
              : 'bg-[#052654] border-white/15 text-blue-50'
          }`}
        >
          {captionText}
        </div>

        {/* Playback Controls */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span
            data-testid="pool-replay-counter"
            className="text-xs font-bold tabular-nums text-amber-300 px-2"
          >
            Shot {Math.min(shotIndex + 1, totalShots)} / {totalShots}
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous shot"
              data-testid="pool-replay-prev"
              disabled={!showingEndState && shotIndex <= 0}
              onClick={handlePrev}
              className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-[#052654] hover:bg-[#083875] disabled:opacity-40 disabled:cursor-not-allowed border border-white/20 text-white inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              type="button"
              aria-label={isPlaying ? 'Pause replay' : showingEndState ? 'Replay from start' : 'Play replay'}
              data-testid="pool-replay-play"
              onClick={handleTogglePlay}
              className="min-h-[44px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-4 h-4 fill-current" />
                  <span>Pause</span>
                </>
              ) : showingEndState ? (
                <>
                  <RotateCcw className="w-4 h-4" />
                  <span>Replay</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              aria-label="Next shot"
              data-testid="pool-replay-next"
              disabled={showingEndState}
              onClick={handleNext}
              className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-[#052654] hover:bg-[#083875] disabled:opacity-40 disabled:cursor-not-allowed border border-white/20 text-white inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <button
              type="button"
              aria-label={`Playback speed ${speed}x`}
              data-testid="pool-replay-speed"
              onClick={handleToggleSpeed}
              className={`min-w-[48px] min-h-[44px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                speed === 2
                  ? 'bg-emerald-500/25 border-emerald-300/60 text-emerald-200'
                  : 'bg-[#052654] hover:bg-[#083875] border-white/20 text-blue-100'
              }`}
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>{speed}×</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
