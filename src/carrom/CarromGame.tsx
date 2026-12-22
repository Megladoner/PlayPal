import {
  ArrowLeft,
  Crown,
  FlipVertical2,
  Home,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ProfileButton } from '../components/ProfileButton';
import type { UserProfile } from '../profile/profileStore';
import { carromAudio } from './carromAudio';
import { chooseCarromAiShot } from './carromAI';
import { CarromBoard } from './CarromBoard';
import { CarromHub } from './CarromHub';
import {
  findNearestValidStrikerX,
  getBaselineY,
  launchStriker,
  stepCarromPhysics,
} from './carromPhysics';
import {
  computeScoreBreakdown,
  createNewCarromGame,
  getRemainingCoins,
  resolveShotOutcome,
} from './carromRules';
import {
  COINS_PER_PLAYER,
  FIXED_DT,
  POCKETS,
  type CarromAiDifficulty,
  type CarromConfig,
  type CarromGameMode,
  type CarromGameState,
  type CarromMatchMode,
  type CarromSideChoice,
  type CarromTurnPhase,
  type PlayerSide,
  type PocketingAnimation,
} from './carromTypes';

interface CarromGameProps {
  profile: UserProfile | null;
  onBackHome: () => void;
  onOpenProfile: () => void;
}

const MAX_FRAME_DT = 0.05;
const POCKET_ANIM_DURATION_SEC = 0.24;
const AI_THINK_DELAY_MS = 180;
const AI_SLIDE_DURATION_MS = 350;
const AI_AIM_PREVIEW_MS = 450;

function PlayerStrip({
  name,
  side,
  remaining,
  score,
  isActive,
  isThinking = false,
  hasQueen,
  queenPending,
}: {
  name: string;
  side: PlayerSide;
  remaining: number;
  score: number;
  isActive: boolean;
  isThinking?: boolean;
  hasQueen: boolean;
  queenPending: boolean;
}) {
  return (
    <div
      data-testid={`carrom-player-${side}`}
      className={`w-full max-w-[540px] h-11 sm:h-12 px-3 rounded-xl flex items-center justify-between gap-2 transition-all duration-200 ${
        isActive
          ? 'bg-[#084692] border-2 border-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.3)]'
          : 'bg-[#052654]/92 border border-white/15'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`w-5 h-5 rounded-full border-2 shrink-0 ${
            side === 'white'
              ? 'bg-[#f6ecd2] border-amber-800/70'
              : 'bg-[#2a211b] border-amber-200/60'
          }`}
          aria-hidden="true"
        />
        <span className="font-display text-sm font-bold text-white truncate">{name}</span>
        {hasQueen && (
          <span
            title="Queen covered (+3)"
            className="inline-flex items-center gap-0.5 text-[11px] font-bold text-rose-300 shrink-0"
          >
            <Crown className="w-3.5 h-3.5 fill-rose-400/30" />
            <span>+3</span>
          </span>
        )}
        {queenPending && !hasQueen && (
          <span className="text-[11px] font-bold text-amber-300 shrink-0">Cover Q</span>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0 tabular-nums text-xs">
        <span className="text-blue-100/80">
          {remaining}/{COINS_PER_PLAYER} left
        </span>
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

export function CarromGame({ profile, onBackHome, onOpenProfile }: CarromGameProps) {
  const [screen, setScreen] = useState<'hub' | 'playing'>('hub');
  const [gameMode, setGameMode] = useState<CarromGameMode>('local');
  const [whiteName, setWhiteName] = useState(profile?.name?.trim().slice(0, 18) || 'Player 1');
  const [blackName, setBlackName] = useState('Player 2');
  const [matchMode, setMatchMode] = useState<CarromMatchMode>('classic');
  const [aiDifficulty, setAiDifficulty] = useState<CarromAiDifficulty>('club');
  const [sideChoice, setSideChoice] = useState<CarromSideChoice>('white');
  const [flipped, setFlipped] = useState(false);
  const [muted, setMuted] = useState(() => carromAudio.isMuted());
  const [confirmAction, setConfirmAction] = useState<'setup' | 'new_game' | 'home' | null>(null);
  const [boardSizePx, setBoardSizePx] = useState(340);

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

  const [renderVersion, setRenderVersion] = useState(0);
  const [turnPhase, setTurnPhase] = useState<CarromTurnPhase>('aiming');
  const [currentTurn, setCurrentTurn] = useState<PlayerSide>('white');
  const [shotCount, setShotCount] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<CarromGameState['statusTone']>('neutral');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiAimPreview, setAiAimPreview] = useState<{ angleRad: number; power: number } | null>(null);

  const stageRef = useRef<HTMLElement | null>(null);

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
      gameRef.current = createNewCarromGame(config);
      pocketAnimsRef.current = [];
      // Orient the board so the human player shoots from the bottom against the computer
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
    gameRef.current = createNewCarromGame(gameRef.current.config);
    pocketAnimsRef.current = [];
    setConfirmAction(null);
    syncHudFromState();
  }, [cancelPendingAi, syncHudFromState]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = carromAudio.toggleMute();
    setMuted(nextMuted);
  }, []);

  const handleSlideStriker = useCallback((targetX: number) => {
    const g = gameRef.current;
    if (g.turnPhase !== 'aiming') return;
    const by = getBaselineY(g.currentTurn);
    const validX = findNearestValidStrikerX(g.pieces, targetX, by);
    g.strikerX = validX;
    const striker = g.pieces.find((p) => p.kind === 'striker');
    if (striker) {
      striker.x = validX;
      striker.y = by;
      striker.vx = 0;
      striker.vy = 0;
    }
    setRenderVersion((v) => v + 1);
  }, []);

  const handleShoot = useCallback(
    (dirX: number, dirY: number, power: number) => {
      carromAudio.unlock();
      const g = gameRef.current;
      if (g.turnPhase !== 'aiming') return;
      const striker = g.pieces.find((p) => p.kind === 'striker');
      if (!striker) return;
      if (launchStriker(striker, dirX, dirY, power)) {
        g.shotCount += 1;
        g.pottedThisShot = [];
        g.turnPhase = 'moving';
        g.statusMessage = null;
        carromAudio.playCoinHit(Math.min(1, 0.35 + power * 0.65));
        syncHudFromState();
      }
    },
    [syncHudFromState],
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
  }, [screen]);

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
      if (g.turnPhase === 'moving') {
        while (accumulator >= FIXED_DT && g.turnPhase === 'moving') {
          const { settled, events } = stepCarromPhysics(g.pieces, FIXED_DT);
          for (const ev of events) {
            if (ev.type === 'coin_hit') {
              carromAudio.playCoinHit(ev.intensity);
            } else if (ev.type === 'wall_hit') {
              carromAudio.playWallHit(ev.intensity);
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
            const summary = resolveShotOutcome(g, g.pottedThisShot);
            if (summary.foul) {
              carromAudio.playFoul();
            } else if (summary.queenCoveredBy || summary.queenPotted) {
              carromAudio.playQueen();
            }
            if (g.result !== null) {
              carromAudio.playWin();
            }
            syncHudFromState();
            accumulator = 0;
            dirty = true;
            break;
          }

          accumulator -= FIXED_DT;
          dirty = true;
        }
      } else {
        accumulator = 0;
      }

      if (dirty) {
        setRenderVersion((v) => v + 1);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [screen, syncHudFromState]);

  // Animated AI turn choreography: compute off-frame -> smooth slide -> aim preview -> fire
  useEffect(() => {
    if (screen !== 'playing' || turnPhase !== 'aiming') return;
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
      const startX = live.strikerX;
      const targetX = findNearestValidStrikerX(live.pieces, plan.strikerX, by);
      const slideStart = performance.now();

      // Phase 1: Smoothly slide the striker across the baseline (~350ms)
      const stepSlide = (now: number) => {
        if (aiRunTokenRef.current !== token) return;
        const t = Math.min(1, (now - slideStart) / AI_SLIDE_DURATION_MS);
        const eased = 1 - (1 - t) ** 3;
        const curX = startX + (targetX - startX) * eased;
        const curStriker = live.pieces.find((p) => p.kind === 'striker');
        if (curStriker) {
          curStriker.x = curX;
          curStriker.y = by;
          live.strikerX = curX;
        }
        setRenderVersion((v) => v + 1);

        if (t < 1) {
          aiRafRef.current = window.requestAnimationFrame(stepSlide);
          return;
        }

        // Snap cleanly to final legal unobstructed position
        if (curStriker) {
          curStriker.x = targetX;
          curStriker.y = by;
          live.strikerX = targetX;
        }

        // Phase 2: Reveal aim arrow & ramp power (~450ms) before shooting
        const aimStart = performance.now();
        const stepAim = (aimNow: number) => {
          if (aiRunTokenRef.current !== token) return;
          const aimT = Math.min(1, (aimNow - aimStart) / AI_AIM_PREVIEW_MS);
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
          handleShoot(Math.cos(plan.angleRad), Math.sin(plan.angleRad), plan.power);
        };

        aiRafRef.current = window.requestAnimationFrame(stepAim);
      };

      aiRafRef.current = window.requestAnimationFrame(stepSlide);
    }, AI_THINK_DELAY_MS);

    return () => {
      cancelPendingAi();
    };
  }, [cancelPendingAi, currentTurn, handleShoot, screen, shotCount, turnPhase]);

  // Cancel any pending AI timers on unmount
  useEffect(() => cancelPendingAi, [cancelPendingAi]);

  if (screen === 'hub') {
    return (
      <CarromHub
        profile={profile}
        initialGameMode={gameMode}
        initialWhiteName={whiteName}
        initialBlackName={blackName}
        initialMode={matchMode}
        initialAiDifficulty={aiDifficulty}
        initialSideChoice={sideChoice}
        onStartGame={startMatch}
        onBackHome={() => {
          cancelPendingAi();
          onBackHome();
        }}
        onOpenProfile={onOpenProfile}
      />
    );
  }

  const g = gameRef.current;
  const scores = computeScoreBreakdown(g);
  const whiteLeft = getRemainingCoins(g, 'white');
  const blackLeft = getRemainingCoins(g, 'black');
  const topSide: PlayerSide = flipped ? 'white' : 'black';
  const bottomSide: PlayerSide = flipped ? 'black' : 'white';
  const isAiTurnActive =
    g.config.gameMode === 'computer' &&
    g.config.aiSide === currentTurn &&
    turnPhase !== 'gameover';
  const hasProgress = g.shotCount > 0 && turnPhase !== 'gameover';

  const requestExit = (action: 'setup' | 'new_game' | 'home') => {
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
    if (action === 'setup') {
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
        <button
          type="button"
          data-testid="carrom-back-setup-btn"
          onClick={() => requestExit('setup')}
          className="h-9 px-2.5 sm:px-3 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border border-amber-400/80 text-white font-display text-xs font-semibold flex items-center gap-1 shadow-md transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span>Setup</span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="carrom-flip-btn"
            title="Flip board"
            aria-label="Flip board"
            onClick={() => setFlipped((prev) => !prev)}
            className={`h-9 w-9 rounded-full border flex items-center justify-center shadow-md transition-colors cursor-pointer ${
              flipped
                ? 'bg-amber-400 border-amber-200 text-slate-950'
                : 'bg-[#083875]/92 hover:bg-[#0b4ca0] border-white/25 text-white'
            }`}
          >
            <FlipVertical2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="carrom-mute-btn"
            title={muted ? 'Unmute sound' : 'Mute sound'}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            onClick={handleToggleMute}
            className="h-9 w-9 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border border-white/25 text-white flex items-center justify-center shadow-md transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-amber-300" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            data-testid="carrom-new-game-btn"
            title="New game"
            aria-label="New game"
            onClick={() => requestExit('new_game')}
            className="h-9 w-9 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border border-white/25 text-white flex items-center justify-center shadow-md transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          {profile && (
            <div className="hidden sm:block max-w-[160px] [&>button]:max-w-full [&>button]:h-9 [&>button]:pl-1 [&>button]:pr-2.5">
              <ProfileButton profile={profile} onClick={onOpenProfile} />
            </div>
          )}
        </div>
      </header>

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
      />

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
          renderVersion={renderVersion}
          isInputDisabled={isAiTurnActive}
          aiAimPreview={aiAimPreview}
          onSlideStriker={handleSlideStriker}
          onShoot={handleShoot}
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

        {!statusMessage && g.shotCount === 0 && turnPhase === 'aiming' && !isAiTurnActive && (
          <div
            className="pointer-events-none absolute bottom-2 inset-x-3 mx-auto w-fit max-w-[92%] px-3 py-1 rounded-full bg-[#052654]/88 border border-white/20 text-[11px] font-medium text-blue-100 text-center shadow-md"
          >
            Swipe striker sideways to slide · Pull back to shoot
          </div>
        )}
      </main>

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
      />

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
              {confirmAction === 'new_game' ? 'Restart this match?' : 'Leave current match?'}
            </div>
            <p className="text-xs text-blue-100/80 leading-relaxed">
              Your current board progress will be lost.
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
                className="h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-sm font-bold cursor-pointer"
              >
                {confirmAction === 'new_game' ? 'Restart' : 'Leave'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over Result Modal */}
      {turnPhase === 'gameover' && g.result && (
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
                {g.result.winner === 'draw'
                  ? 'It’s a Draw!'
                  : `${g.result.winner === 'white' ? g.config.whiteName : g.config.blackName} Wins!`}
              </h2>
              <p className="text-xs text-blue-100/85 mt-1">{g.result.reason}</p>
            </div>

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

            <div className="w-full flex flex-col gap-2">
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
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
