import { ArrowLeft, ChevronLeft, ChevronRight, Home, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { ProfileButton } from '../components/ProfileButton';
import type { UserProfile } from '../profile/profileStore';
import { PoolBoard, type BoardLive } from './PoolBoard';
import { PoolHub } from './PoolHub';
import { poolAudio } from './poolAudio';
import { emptyRecord, isSettled, stepPhysics, strikeCueBall } from './poolPhysics';
import { ballColor } from './poolRender';
import { applyShot, createMatch, isValidCuePosition, remainingIn } from './poolRules';
import { loadPoolTheme, savePoolTheme } from './poolThemes';
import { FIXED_DT, MAX_SHOT_TICKS, type PlayerIndex, type PoolMatch, type PoolThemeId } from './poolTypes';

const MIN_POWER = 0.05;
const newSeed = () => Math.floor(Math.random() * 1e9) + 1;
const chrome = 'rounded-xl bg-[#083875]/92 hover:bg-[#0b4ca0] border border-white/25 text-white cursor-pointer';

interface PoolGameProps {
  profile: UserProfile | null;
  onBackHome: () => void;
  onOpenProfile: () => void;
}

/** Drag along the bar to set power, release to shoot. Slide back to the start to cancel. */
function PowerBar({ power, disabled, onChange, onRelease }: {
  power: number;
  disabled: boolean;
  onChange: (power: number) => void;
  onRelease: (shoot: boolean) => void;
}) {
  const activeRef = useRef<number | null>(null);
  const update = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onChange(Math.min(1, Math.max(0, (e.clientX - rect.left - 8) / (rect.width - 16))));
  };
  const finish = (e: PointerEvent, shoot: boolean) => {
    if (activeRef.current !== e.pointerId) return;
    activeRef.current = null;
    onRelease(shoot);
  };
  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Shot power. Release to shoot."
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(power * 100)}
      data-testid="pool-power"
      className={`relative flex-1 h-12 rounded-xl bg-[#052654] border-2 border-amber-400/70 overflow-hidden touch-none select-none ${disabled ? 'opacity-40' : 'cursor-ew-resize'}`}
      onPointerDown={(e) => {
        if (disabled || activeRef.current !== null) return;
        activeRef.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e);
      }}
      onPointerMove={(e) => activeRef.current === e.pointerId && update(e)}
      onPointerUp={(e) => finish(e, true)}
      onPointerCancel={(e) => finish(e, false)}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'ArrowRight') onChange(Math.min(1, power + 0.05));
        if (e.key === 'ArrowLeft') onChange(Math.max(0, power - 0.05));
        if (e.key === 'Enter') onRelease(true);
      }}
    >
      <div
        className="absolute inset-y-0 left-0 bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500"
        style={{ width: `${power * 100}%` }}
      />
      <span className="absolute inset-0 flex items-center justify-center font-display text-sm font-bold text-white drop-shadow pointer-events-none">
        {power >= MIN_POWER ? `${Math.round(power * 100)}% · release` : 'Power →'}
      </span>
    </div>
  );
}

function PlayerCard({ match, index, name }: { match: PoolMatch; index: PlayerIndex; name: string }) {
  const group = match.groups[index];
  const left = group ? remainingIn(match.balls, group) : [];
  const active = match.winner === null && match.current === index;
  return (
    <div
      data-testid={`pool-player-${index + 1}`}
      className={`min-w-0 rounded-xl px-2.5 py-1.5 border-2 ${
        active ? 'bg-[#084692] border-emerald-400 shadow-[0_0_14px_rgba(16,185,129,0.35)]' : 'bg-[#052654]/92 border-white/15'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="font-display text-sm font-bold text-white truncate">{name}</span>
        <span className="text-[11px] font-semibold text-amber-300 capitalize shrink-0">{group ?? 'Open'}</span>
      </div>
      <div className="h-4 mt-1 flex items-center gap-0.5">
        {left.map((id) => (
          <span
            key={id}
            title={`Ball ${id}`}
            className="w-3.5 h-3.5 rounded-full border border-black/30"
            style={{
              background: id > 8 ? `linear-gradient(#f6f1e3 22%, ${ballColor(id)} 22% 78%, #f6f1e3 78%)` : ballColor(id),
            }}
          />
        ))}
        {group && left.length === 0 && <span className="text-[11px] font-bold text-white">On the 8-ball</span>}
      </div>
    </div>
  );
}

export function PoolGame({ profile, onBackHome, onOpenProfile }: PoolGameProps) {
  const [screen, setScreen] = useState<'hub' | 'playing'>('hub');
  const [names, setNames] = useState<[string, string]>([profile?.name?.slice(0, 18) || 'Player 1', 'Player 2']);
  const [themeId, setThemeId] = useState<PoolThemeId>(loadPoolTheme);
  const [match, setMatch] = useState<PoolMatch>(() => createMatch(newSeed()));
  const [rolling, setRolling] = useState(false);
  const [power, setPower] = useState(0);
  const [muted, setMuted] = useState(() => poolAudio.isMuted());
  const [confirm, setConfirm] = useState<'hub' | 'home' | 'restart' | null>(null);
  const liveRef = useRef<BoardLive>({ balls: match.balls.map((b) => ({ ...b })), rolling: false, angle: 0, power: 0 });
  const matchRef = useRef(match);
  const rafRef = useRef(0);
  const display: [string, string] = [names[0].trim() || 'Player 1', names[1].trim() || 'Player 2'];

  const commit = useCallback((next: PoolMatch) => {
    matchRef.current = next;
    liveRef.current.balls = next.balls.map((b) => ({ ...b }));
    setMatch(next);
  }, []);

  const changePower = useCallback((value: number) => {
    liveRef.current.power = value;
    setPower(value);
  }, []);

  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    liveRef.current.rolling = false;
    setRolling(false);
  }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback((breaker: PlayerIndex = 0) => {
    poolAudio.unlock();
    stop();
    changePower(0);
    liveRef.current.angle = 0;
    commit(createMatch(newSeed(), breaker));
    setConfirm(null);
    setScreen('playing');
  }, [changePower, commit, stop]);

  const shoot = (strength: number) => {
    const live = liveRef.current;
    if (live.rolling || matchRef.current.winner !== null || confirm) return;
    poolAudio.unlock();
    if (!strikeCueBall(live.balls, { angle: live.angle, power: strength })) return;
    poolAudio.strike(strength);
    live.rolling = true;
    setRolling(true);
    const record = emptyRecord();
    let last = performance.now();
    let pending = 0;
    let ticks = 0;
    const frame = (now: number) => {
      pending += Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      while (pending >= FIXED_DT && !isSettled(live.balls) && ticks < MAX_SHOT_TICKS) {
        for (const event of stepPhysics(live.balls, record)) {
          if (event.type === 'ball') poolAudio.clack(event.speed);
          else if (event.type === 'rail') poolAudio.cushion(event.speed);
          else poolAudio.pocket();
        }
        pending -= FIXED_DT;
        ticks += 1;
      }
      if (!isSettled(live.balls) && ticks < MAX_SHOT_TICKS) {
        rafRef.current = requestAnimationFrame(frame);
        return;
      }
      live.rolling = false;
      setRolling(false);
      const next = applyShot(matchRef.current, live.balls, record, display);
      commit(next);
      // Start the next aim towards the middle of the table.
      const cue = next.balls[0]!;
      live.angle = Math.atan2(250 - cue.y, 500 - cue.x);
      if (next.winner !== null) poolAudio.win();
      else if (next.foul) poolAudio.foul();
    };
    rafRef.current = requestAnimationFrame(frame);
  };

  const release = (fire: boolean) => {
    const strength = liveRef.current.power;
    changePower(0);
    if (fire && strength >= MIN_POWER) shoot(strength);
  };

  const inProgress = match.shotCount > 0 && match.winner === null;
  useEffect(() => {
    if (screen !== 'playing' || !(inProgress || rolling)) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [inProgress, rolling, screen]);

  const act = (action: 'hub' | 'home' | 'restart') => {
    setConfirm(null);
    if (action === 'restart') return start(match.current);
    stop();
    if (action === 'home') onBackHome();
    else setScreen('hub');
  };
  const request = (action: 'hub' | 'home' | 'restart') => (inProgress || rolling ? setConfirm(action) : act(action));

  if (screen === 'hub') {
    return (
      <PoolHub
        profile={profile}
        names={names}
        themeId={themeId}
        onChangeNames={setNames}
        onChangeTheme={(id) => {
          setThemeId(id);
          savePoolTheme(id);
        }}
        onStart={() => start()}
        onBackHome={onBackHome}
        onOpenProfile={onOpenProfile}
      />
    );
  }

  const locked = rolling || match.winner !== null || confirm !== null;
  const nudge = (direction: number) => {
    liveRef.current.angle += direction * (Math.PI / 720); // quarter of a degree
  };

  return (
    <div data-testid="pool-game-view" className="h-dvh w-full ludo-arena-bg flex flex-col gap-1.5 p-2 overflow-hidden select-none [@media(orientation:landscape)_and_(max-height:520px)]:grid [@media(orientation:landscape)_and_(max-height:520px)]:grid-cols-[220px_minmax(0,1fr)] [@media(orientation:landscape)_and_(max-height:520px)]:grid-rows-[auto_auto_auto_minmax(0,1fr)]">
      <header className="w-full max-w-[1100px] mx-auto flex items-center justify-between gap-2 [@media(orientation:landscape)_and_(max-height:520px)]:col-start-1 [@media(orientation:landscape)_and_(max-height:520px)]:row-start-1 [@media(orientation:landscape)_and_(max-height:520px)]:gap-1">
        <button type="button" data-testid="pool-back-setup" onClick={() => request('hub')} className={`${chrome} h-9 px-3 text-xs font-semibold flex items-center gap-1`}>
          <ArrowLeft className="w-3.5 h-3.5" /> Setup
        </button>
        <div className="flex items-center gap-1.5">
          <button type="button" aria-label={muted ? 'Unmute sound' : 'Mute sound'} onClick={() => setMuted(poolAudio.toggleMute())} className={`${chrome} w-9 h-9 flex items-center justify-center`}>
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button type="button" aria-label="Restart match" onClick={() => request('restart')} className={`${chrome} w-9 h-9 flex items-center justify-center`}>
            <RotateCcw className="w-4 h-4" />
          </button>
          <button type="button" aria-label="Home" onClick={() => request('home')} className={`${chrome} w-9 h-9 flex items-center justify-center`}>
            <Home className="w-4 h-4" />
          </button>
          {profile && (
            <div className="hidden sm:block [@media(orientation:landscape)_and_(max-height:520px)]:hidden">
              <ProfileButton profile={profile} onClick={onOpenProfile} />
            </div>
          )}
        </div>
      </header>

      <div className="w-full max-w-[1100px] mx-auto grid grid-cols-2 gap-2 [@media(orientation:landscape)_and_(max-height:520px)]:grid-cols-1 [@media(orientation:landscape)_and_(max-height:520px)]:col-start-1 [@media(orientation:landscape)_and_(max-height:520px)]:row-start-2">
        <PlayerCard match={match} index={0} name={display[0]} />
        <PlayerCard match={match} index={1} name={display[1]} />
      </div>

      <div
        role="status"
        data-testid="pool-status"
        className={`mx-auto max-w-full px-3 py-1 rounded-2xl border text-[11px] font-semibold text-center [@media(orientation:landscape)_and_(max-height:520px)]:col-start-1 [@media(orientation:landscape)_and_(max-height:520px)]:row-start-3 ${
          match.foul ? 'bg-rose-950/90 border-rose-400/70 text-rose-100' : 'bg-[#052654]/92 border-white/20 text-blue-100'
        }`}
      >
        {rolling ? 'Balls rolling…' : match.message}
        {!rolling && match.ballInHand !== 'none' && match.winner === null && ' · Drag the cue ball to place it'}
      </div>

      <main className="flex-1 min-h-0 w-full [@media(orientation:landscape)_and_(max-height:520px)]:col-start-2 [@media(orientation:landscape)_and_(max-height:520px)]:row-start-1 [@media(orientation:landscape)_and_(max-height:520px)]:row-span-4 [@media(orientation:landscape)_and_(max-height:520px)]:h-full">
        <PoolBoard
          liveRef={liveRef}
          themeId={themeId}
          ballInHand={match.ballInHand}
          disabled={locked}
          onAim={(angle) => {
            liveRef.current.angle = angle;
          }}
          onPlaceCue={(x, y) => {
            const current = matchRef.current;
            if (!isValidCuePosition(current.balls, x, y, current.ballInHand === 'kitchen')) return;
            commit({ ...current, balls: current.balls.map((b) => (b.id === 0 ? { ...b, x, y } : b)) });
          }}
        />
      </main>

      <footer className="w-full max-w-[640px] mx-auto flex items-center gap-2 pb-[env(safe-area-inset-bottom)] [@media(orientation:landscape)_and_(max-height:520px)]:col-start-1 [@media(orientation:landscape)_and_(max-height:520px)]:row-start-4 [@media(orientation:landscape)_and_(max-height:520px)]:self-end [@media(orientation:landscape)_and_(max-height:520px)]:gap-1">
        <button type="button" aria-label="Nudge aim anticlockwise" disabled={locked} onClick={() => nudge(-1)} className={`${chrome} w-12 h-12 [@media(orientation:landscape)_and_(max-height:520px)]:w-9 shrink-0 flex items-center justify-center disabled:opacity-40`}>
          <ChevronLeft className="w-5 h-5" />
        </button>
        <PowerBar power={power} disabled={locked} onChange={changePower} onRelease={release} />
        <button type="button" aria-label="Nudge aim clockwise" disabled={locked} onClick={() => nudge(1)} className={`${chrome} w-12 h-12 [@media(orientation:landscape)_and_(max-height:520px)]:w-9 shrink-0 flex items-center justify-center disabled:opacity-40`}>
          <ChevronRight className="w-5 h-5" />
        </button>
      </footer>

      {confirm && (
        <div className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4" onClick={() => setConfirm(null)}>
          <div role="dialog" aria-modal="true" className="ui-modal-card player-card-frame w-full max-w-[340px] rounded-2xl p-5 flex flex-col gap-4 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="font-display text-lg font-bold text-white">{confirm === 'restart' ? 'Restart this match?' : 'Leave current match?'}</div>
            <p className="text-xs text-blue-100/80">Your current table will be lost.</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => setConfirm(null)} className="h-10 rounded-xl bg-[#052654] border border-white/20 text-white text-sm font-semibold cursor-pointer">Cancel</button>
              <button type="button" data-testid="pool-confirm" onClick={() => act(confirm)} className="h-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-sm font-bold cursor-pointer">
                {confirm === 'restart' ? 'Restart' : 'Leave'}
              </button>
            </div>
          </div>
        </div>
      )}

      {match.winner !== null && !confirm && (
        <div className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" data-testid="pool-result" className="ui-modal-card player-card-frame w-full max-w-[360px] rounded-3xl p-5 flex flex-col items-center gap-4 text-center">
            <Trophy className="w-10 h-10 text-amber-300" />
            <div>
              <h2 className="font-display text-2xl font-bold text-white">{display[match.winner]} Wins!</h2>
              <p className="text-xs text-blue-100/85 mt-1">{match.winReason}</p>
              <p className="text-xs text-blue-100/70 mt-1">{match.shotCount} shots</p>
            </div>
            <button type="button" data-testid="pool-rematch" onClick={() => start(match.winner === 0 ? 1 : 0)} className="w-full h-11 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 font-display font-bold flex items-center justify-center gap-2 cursor-pointer">
              <RotateCcw className="w-4 h-4" /> Rematch
            </button>
            <button type="button" onClick={() => act('hub')} className="w-full h-10 rounded-xl bg-[#052654] border border-white/20 text-white text-xs font-semibold cursor-pointer">Back to Pool menu</button>
          </div>
        </div>
      )}
    </div>
  );
}
