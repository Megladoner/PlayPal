import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { createEmptyAssets, getCachedFlappyAssets, loadFlappyAssets, renderFlappyFrame } from './flappyAssets';
import { FlappyAudio } from './flappyAudio';
import { createEffectsState, stepEffects } from './flappyEffects';
import { createInitialState, getWingFrameIndex, stepFlappyState } from './flappyEngine';
import { createOnlineRun, roomSettings, twistAt, TWIST_LABELS } from './flappyRoomEngine';
import type { FlappyRoomClient } from './flappyRoomClient';
import { loadFlappyPersistedData } from './flappySettings';
import { FIXED_DT, WORLD_HEIGHT, WORLD_WIDTH, type FlappyEvent } from './flappyTypes';
import { drawGhostBirds, sampleGhost, type GhostMap } from './ghostBirds';
import {
  FLAPPY_PREVIEW_INTERVAL_MS,
  FLAPPY_TIME_ATTACK_MS,
  type FlappyRoomSnapshot,
} from './onlineProtocol';

type Run = ReturnType<typeof createOnlineRun>;

interface Hud {
  /** ms until GO; negative once racing. */
  wait: number;
  rows: Array<{ id: string; rank: number; name: string; score: number; flying: boolean }>;
  note: string;
}

interface Props {
  snapshot: FlappyRoomSnapshot;
  client: FlappyRoomClient;
  ghosts: MutableRefObject<GhostMap>;
  finished?: boolean;
}

/** Mounted once per match (keyed by game number). */
export function FlappyRaceView({ snapshot, client, ghosts, finished = false }: Props) {
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const finishedRef = useRef(finished);
  finishedRef.current = finished;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const flapRef = useRef<() => void>(() => {});
  const resendRef = useRef<() => void>(() => {});
  const renderFrozenRef = useRef<() => void>(() => {});
  const [size, setSize] = useState({ w: WORLD_WIDTH, h: WORLD_HEIGHT });
  const [hud, setHud] = useState<Hud>({ wait: 4_500, rows: [], note: '' });

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const availW = Math.max(120, Math.floor(rect.width - 4));
      const availH = Math.max(160, Math.floor(rect.height - 4));
      let w = availW;
      let h = Math.floor((w * WORLD_HEIGHT) / WORLD_WIDTH);
      if (h > availH) {
        h = availH;
        w = Math.floor((h * WORLD_WIDTH) / WORLD_HEIGHT);
      }
      w = Math.max(120, Math.floor(w));
      h = Math.max(160, Math.floor(h));
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener('orientationchange', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.max(1, Math.min(3, Math.ceil((size.w * dpr) / WORLD_WIDTH)));
    canvas.width = WORLD_WIDTH * scale;
    canvas.height = WORLD_HEIGHT * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    renderFrozenRef.current();
  }, [size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;

    const first = snapshotRef.current;
    const prefs = loadFlappyPersistedData().settings;
    const settings = {
      ...roomSettings(first.map, prefs),
      graphicsQuality: prefs.graphicsQuality,
      screenShake: prefs.screenShake,
    };
    const timeAttack = first.mode === 'time_attack';
    const me = first.players.find((p) => p.id === first.yourId);
    const color = me?.birdColor ?? 'yellow';
    const audio = new FlappyAudio(settings.muted);
    const effects = createEffectsState();
    const idle = createInitialState({ birdColor: color, settings });
    let assets = getCachedFlappyAssets() ?? createEmptyAssets();
    void loadFlappyAssets().then((loaded) => (assets = loaded));

    let playing = Boolean(me?.alive) && !first.isSpectator;
    let run: Run | null = null;
    let runStart = 0;
    let watch: Run | null = null;
    let watchId = '';
    let deadAt = 0;
    let best = me?.score ?? 0;
    let bestTick = 0;
    let lastSent = 0;
    let lastHud = 0;
    let accumulator = 0;
    let previous = performance.now();
    let raf = 0;
    let finishBeatAt = 0;
    let freezeRendered = false;
    let lastView = idle;
    let lastWatching = false;
    let lastLeaderId: string | null = null;
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Reloading mid-race loses the run: race modes end it, Time Attack starts a fresh one.
    const late = client.now() - (first.startedAt ?? 0) > 2_500;
    if (playing && late && !timeAttack) {
      client.send('die', { score: best, tick: 0, gameNumber: first.gameNumber });
      playing = false;
    }

    const sendPreview = (now: number, force: boolean) => {
      if (!run || now - lastSent < (force ? 40 : FLAPPY_PREVIEW_INTERVAL_MS)) return;
      lastSent = now;
      const s = run.state;
      client.send('bird_preview', {
        y: Math.round(s.birdY * 10) / 10,
        vy: Math.round(s.birdVy),
        angle: Math.round(s.birdRotation * 100) / 100,
        score: s.score,
        alive: s.phase === 'playing',
        tick: run.tick,
        gameNumber: first.gameNumber,
      });
    };
    const sendDie = (score: number, tick: number, final: boolean) =>
      client.send('die', { score, tick, final, gameNumber: first.gameNumber });

    const onEvents = (events: FlappyEvent[], quiet: boolean, now: number) => {
      for (const event of events) {
        if (event.type === 'point') {
          if (!quiet) audio.play('point');
          sendPreview(now, true);
        } else if (event.type === 'hit') {
          if (!quiet) audio.play('hit');
          if (settings.vibration) navigator.vibrate?.(60);
          deadAt = now;
          if (run!.state.score > best) {
            best = run!.state.score;
            bestTick = run!.tick;
          }
          lastSent = 0;
          sendPreview(now, true);
          sendDie(run!.state.score, run!.tick, false);
          if (!timeAttack) playing = false;
        }
      }
    };

    resendRef.current = () => {
      const snap = snapshotRef.current;
      const mine = snap.players.find((p) => p.id === snap.yourId);
      if (!mine?.alive || !run) return;
      // The server never heard about a crash (socket was down): tell it again.
      if (!timeAttack && run.state.phase === 'gameover') sendDie(run.state.score, run.tick, false);
      else if (timeAttack && !playing) sendDie(best, bestTick, true);
    };

    flapRef.current = () => {
      if (finishedRef.current) return;
      audio.unlockAndPreload();
      if (!playing || !run || run.state.phase !== 'playing') return;
      run.flap();
      audio.play('wing');
      sendPreview(performance.now(), true);
    };

    const drawFrame = (now: number, view: Run['state'], hideBird: boolean, leaderId: string | null) => {
      const snap = snapshotRef.current;
      renderFlappyFrame(ctx, assets, view, getWingFrameIndex(view), settings, effects, {
        hideBird,
        crowded: snap.players.length > 6,
        underBird: (layer) =>
          drawGhostBirds(layer, assets, ghosts.current, snap.players, {
            now,
            skipId: snap.isSpectator ? '' : snap.yourId,
            leaderId,
          }),
      });
    };

    renderFrozenRef.current = () => {
      if (freezeRendered) {
        drawFrame(finishBeatAt || performance.now(), lastView, lastWatching, lastLeaderId);
      }
    };

    const frame = (now: number) => {
      const snap = snapshotRef.current;
      const dt = Math.min(0.1, Math.max(0, (now - previous) / 1000));
      previous = now;
      accumulator += dt;
      const matchMs = client.now() - (snap.startedAt ?? 0);

      if (finishedRef.current) {
        if (!finishBeatAt) {
          finishBeatAt = now;
          playing = false;
          const justHit = deadAt > 0 && now - deadAt < 450;
          if (!justHit && !reducedMotion && settings.screenShake) {
            lastView.shakeTime = Math.max(lastView.shakeTime, 0.22);
          }
          if (!justHit && !snap.isSpectator) {
            audio.play(timeAttack ? 'swooshing' : 'die');
          } else if (snap.isSpectator) {
            audio.play('swooshing');
          }
        }
        const settleElapsed = now - finishBeatAt;
        const holdMs = reducedMotion ? 0 : 300;
        if (settleElapsed < holdMs) {
          while (accumulator >= FIXED_DT) {
            accumulator -= FIXED_DT;
            if (lastView === run?.state && run.state.phase === 'gameover') {
              run.step();
            }
            const twist = first.mode === 'surprise' ? twistAt(first.seed, lastView.score) : null;
            const weather = twist === 'rain' || twist === 'snow' || twist === 'storm' ? twist : settings.weather;
            const crowded = snap.players.length > 6;
            stepEffects(effects, lastView, weather, crowded ? 'none' : settings.birdTrail, FIXED_DT, 0, {
              quality: settings.graphicsQuality,
              crowded,
              autoSky: settings.skyTheme === 'auto',
            });
          }
          drawFrame(now, lastView, lastWatching, lastLeaderId);
          raf = requestAnimationFrame(frame);
        } else {
          lastView.shakeTime = 0;
          freezeRendered = true;
          drawFrame(now, lastView, lastWatching, lastLeaderId);
          raf = 0;
        }
        return;
      }

      if (timeAttack && playing && matchMs >= FLAPPY_TIME_ATTACK_MS) {
        if (run && run.state.score > best) {
          best = run.state.score;
          bestTick = run.tick;
        }
        playing = false;
        sendDie(best, bestTick, true);
      }

      if (playing && matchMs >= 0) {
        if (!run || (timeAttack && run.state.phase === 'gameover' && now - deadAt > 1_000)) {
          // Everyone's first run starts exactly at GO.
          runStart = run || (timeAttack && late) ? client.now() : (snap.startedAt ?? 0);
          run = createOnlineRun({ mode: first.mode, seed: first.seed, settings, birdColor: color });
        }
      }

      if (run && run.state.phase === 'playing') {
        const target = Math.floor(((client.now() - runStart) * 60) / 1000);
        // Catch up after a hidden tab instead of pausing: no free time-outs.
        const behind = target - run.tick;
        for (let i = 0; i < behind && run.state.phase === 'playing'; i += 1) {
          onEvents(run.step(), behind > 20, now);
        }
        if (run.state.phase === 'playing') sendPreview(now, false);
      }

      const score = (id: string, saved: number) => {
        if (id === snap.yourId && !snap.isSpectator) return timeAttack ? Math.max(best, run?.state.score ?? 0) : Math.max(saved, run?.state.score ?? 0);
        const list = ghosts.current.get(id);
        return Math.max(saved, list?.[list.length - 1]?.score ?? 0);
      };
      const ranked = [...snap.players]
        .map((p) => ({ id: p.id, name: p.name, score: score(p.id, p.score), flying: p.alive }))
        .sort((a, b) => b.score - a.score);
      const leader = ranked.find((r) => r.flying && r.id !== snap.yourId) ?? null;

      const watching = !playing && matchMs >= 0 && (!run || (run.state.phase === 'gameover' && now - deadAt > 1_200));
      let view = run?.state ?? idle;
      if (watching && leader) {
        const sample = sampleGhost(ghosts.current.get(leader.id) ?? [], now);
        const target = timeAttack ? (sample?.tick ?? 0) : Math.floor((matchMs * 60) / 1000);
        if (!watch || (timeAttack && (watchId !== leader.id || target < watch.tick - 30))) {
          watch = createOnlineRun({ mode: first.mode, seed: first.seed, settings, spectate: true });
        }
        watchId = leader.id;
        while (watch.tick < target && watch.state.phase === 'playing') watch.step();
        watch.state.flashAlpha = 0;
        view = watch.state;
      }

      while (accumulator >= FIXED_DT) {
        accumulator -= FIXED_DT;
        if (view === idle) stepFlappyState(idle, FIXED_DT, Math.random, settings);
        else if (view === run?.state && run.state.phase === 'gameover') run.step();
        const twist = first.mode === 'surprise' ? twistAt(first.seed, view.score) : null;
        const weather = twist === 'rain' || twist === 'snow' || twist === 'storm' ? twist : settings.weather;
        const crowded = snap.players.length > 6;
        const trail = crowded ? 'none' : settings.birdTrail;
        stepEffects(effects, view, weather, trail, FIXED_DT, settings.gameSpeed, {
          quality: settings.graphicsQuality,
          crowded,
          autoSky: settings.skyTheme === 'auto',
        });
      }

      lastView = view;
      lastWatching = watching;
      lastLeaderId = watching ? (leader?.id ?? null) : null;
      drawFrame(now, view, watching, lastLeaderId);

      if (now - lastHud > 100) {
        lastHud = now;
        const rows = ranked.map((r, i) => ({ ...r, rank: i + 1 }));
        const top = rows.slice(0, 3);
        const own = rows.find((r) => r.id === snap.yourId);
        if (own && !top.includes(own)) top.push(own);
        const twist = first.mode === 'surprise' ? twistAt(first.seed, view.score) : null;
        const clock = timeAttack ? `${Math.max(0, Math.ceil((FLAPPY_TIME_ATTACK_MS - Math.max(0, matchMs)) / 1000))}s` : '';
        const status = watching
          ? leader
            ? `Watching ${leader.name}`
            : 'Waiting for results'
          : timeAttack && run?.state.phase === 'gameover'
            ? 'Back in a moment'
            : twist
              ? TWIST_LABELS[twist]
              : '';
        setHud({ wait: -matchMs, rows: top, note: [clock, status].filter(Boolean).join('  ') });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'BUTTON' || (e.code !== 'Space' && e.code !== 'ArrowUp')) return;
      e.preventDefault();
      if (!e.repeat) flapRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      renderFrozenRef.current = () => {};
      audio.dispose();
    };
  }, [client, ghosts]);

  useEffect(() => resendRef.current(), [snapshot]);

  const countdown = !finished && hud.wait > 0 ? Math.ceil(hud.wait / 1000) : !finished && hud.wait > -700 ? 'GO!' : null;
  const lineup = !finished && hud.wait > 3_000;

  return (
    <div ref={areaRef} className="w-full h-full flex-1 min-h-0 flex items-center justify-center overflow-hidden">
      <div
        className="relative rounded-2xl overflow-hidden shadow-[0_14px_36px_rgba(4,22,54,0.62)] ring-1 ring-amber-300/35 shrink-0"
        style={{
          width: size.w,
          height: size.h,
          backgroundColor:
            snapshot.map === 'night' || snapshot.map === 'snow' || snapshot.map === 'storm'
              ? '#008793'
              : '#4ec0ca',
        }}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Flappy Bird online race"
          data-testid="flappy-race-canvas"
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            e.preventDefault();
            flapRef.current();
          }}
          className="block w-full h-full touch-none cursor-pointer"
          style={{ imageRendering: 'pixelated' }}
        />
        {!lineup && (
          <ol className="pointer-events-none absolute top-2.5 left-2.5 sm:top-3 sm:left-3 rounded-xl bg-[#052654]/80 border border-white/15 px-2.5 py-1.5 text-xs font-semibold text-white shadow-md backdrop-blur-[2px]">
            {hud.rows.map((r) => (
              <li key={r.id} className={`flex justify-between gap-3 leading-snug ${r.id === snapshot.yourId ? 'text-amber-300' : ''} ${r.flying ? '' : 'opacity-55'}`}>
                <span className="max-w-[116px] truncate">{r.rank}. {r.name}</span>
                <span className="tabular-nums">{r.score}</span>
              </li>
            ))}
          </ol>
        )}
        {hud.note && !lineup && !finished && (
          <p className="pointer-events-none absolute inset-x-2 bottom-3 text-center font-display font-bold text-white drop-shadow-[0_2px_0_#052654]">
            {hud.note}
          </p>
        )}
        {lineup ? (
          <div className="absolute inset-0 bg-[#052654]/90 flex flex-col items-center justify-center gap-3 p-4 text-white font-display">
            {snapshot.kind === 'duel' ? (
              <>
                <span className="text-2xl font-bold">{snapshot.players[0]?.name}</span>
                <span className="text-4xl font-bold text-amber-300">VS</span>
                <span className="text-2xl font-bold">{snapshot.players[1]?.name}</span>
              </>
            ) : (
              <>
                <span className="text-xl font-bold text-amber-300">{snapshot.players.length} birds</span>
                <ul className="flex flex-wrap justify-center gap-1.5">
                  {snapshot.players.map((p) => (
                    <li key={p.id} className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold">{p.name}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ) : (
          countdown !== null && (
            <div aria-live="assertive" className="pointer-events-none absolute inset-0 flex items-center justify-center font-display text-7xl font-bold text-amber-300 drop-shadow-[0_5px_0_#052654]">
              {countdown}
            </div>
          )
        )}
      </div>
    </div>
  );
}
