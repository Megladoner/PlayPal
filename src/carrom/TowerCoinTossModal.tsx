import { useEffect, useRef, useState } from 'react';
import { canSupplyTowerCoins, getOppositeSide } from './carromRules';
import type {
  CarromPendingToss,
  CoinFace,
  PlayerSide,
  TowerTossSupplyChoice,
} from './carromTypes';

export const TOSS_FLIP_DURATION_MS = 1250;
const TOSS_EXIT_DURATION_MS = 260;

interface TowerCoinTossModalProps {
  pendingToss: CarromPendingToss | null;
  whiteName: string;
  blackName: string;
  whitePotted: { white: number; black: number };
  blackPotted: { white: number; black: number };
  mode: 'local' | 'computer' | 'online';
  aiSide: PlayerSide | null;
  yourSide: PlayerSide | null;
  isSpectator: boolean;
  onCall: (face: CoinFace) => void;
  onChoose: (choice: TowerTossSupplyChoice) => void;
}

function MissingCoinsBadges({ missing }: { missing: ReadonlyArray<'white' | 'black'> }) {
  return (
    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#052654] border border-amber-300/45 text-[11px] font-bold text-amber-200">
      {missing.includes('white') && (
        <span className="inline-flex items-center gap-1">
          <span className="w-3 h-3 rounded-full bg-[#f6ecd2] border border-amber-800/80 inline-block" />
          <span>1 White</span>
        </span>
      )}
      {missing.length === 2 && <span className="text-amber-300/70">+</span>}
      {missing.includes('black') && (
        <span className="inline-flex items-center gap-1">
          <span className="w-3 h-3 rounded-full bg-[#2a211b] border border-amber-200/80 inline-block" />
          <span>1 Black</span>
        </span>
      )}
    </div>
  );
}

function MaterialPill({
  name,
  side,
  potted,
  call,
  highlight,
}: {
  name: string;
  side: PlayerSide;
  potted: { white: number; black: number };
  call: CoinFace | null;
  highlight: boolean;
}) {
  return (
    <div
      className={`rounded-xl px-2.5 py-1.5 border flex flex-col gap-0.5 text-left transition-colors ${
        highlight
          ? 'bg-emerald-950/75 border-emerald-400/75'
          : 'bg-[#052654]/90 border-white/15'
      }`}
    >
      <div className="flex items-center justify-between gap-1 min-w-0">
        <span className="inline-flex items-center gap-1 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full border shrink-0 ${
              side === 'white'
                ? 'bg-[#f6ecd2] border-amber-800/80'
                : 'bg-[#2a211b] border-amber-200/80'
            }`}
          />
          <span className="text-[11px] font-bold text-white truncate">{name}</span>
        </span>
        {call && (
          <span
            className={`text-[9px] font-bold uppercase tracking-wider px-1 py-0.5 rounded shrink-0 ${
              highlight
                ? 'bg-emerald-400/25 text-emerald-200'
                : 'bg-white/10 text-blue-100/80'
            }`}
          >
            {call === 'heads' ? 'H' : 'T'}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 text-[10px] font-semibold tabular-nums text-blue-100/85">
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-[#f6ecd2] border border-amber-800/70" />
          {potted.white}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-[#2a211b] border border-amber-200/70" />
          {potted.black}
        </span>
      </div>
    </div>
  );
}

export function TowerCoinTossModal({
  pendingToss,
  whiteName,
  blackName,
  whitePotted,
  blackPotted,
  mode,
  aiSide,
  yourSide,
  isSpectator,
  onCall,
  onChoose,
}: TowerCoinTossModalProps) {
  const [displayedToss, setDisplayedToss] = useState<CarromPendingToss | null>(pendingToss);
  const [isClosing, setIsClosing] = useState(false);
  const [flipState, setFlipState] = useState<'idle' | 'flipping' | 'landed'>('idle');

  const exitTimerRef = useRef<number | null>(null);
  const flipTimerRef = useRef<number | null>(null);
  const animatedTossIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }

    if (pendingToss) {
      setDisplayedToss(pendingToss);
      setIsClosing(false);
      return;
    }

    if (displayedToss) {
      setIsClosing(true);
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        setDisplayedToss(null);
        setIsClosing(false);
        setFlipState('idle');
        animatedTossIdRef.current = null;
      }, TOSS_EXIT_DURATION_MS);
    }
  }, [pendingToss, displayedToss]);

  useEffect(() => {
    if (!displayedToss || isClosing) return;

    if (displayedToss.stage === 'calling') {
      if (flipTimerRef.current !== null) {
        window.clearTimeout(flipTimerRef.current);
        flipTimerRef.current = null;
      }
      setFlipState('idle');
      return;
    }

    if (displayedToss.stage === 'choose-supplier' && displayedToss.flipResult) {
      if (animatedTossIdRef.current === displayedToss.tossId) return;
      animatedTossIdRef.current = displayedToss.tossId;
      setFlipState('flipping');
      if (flipTimerRef.current !== null) {
        window.clearTimeout(flipTimerRef.current);
      }
      flipTimerRef.current = window.setTimeout(() => {
        flipTimerRef.current = null;
        setFlipState('landed');
      }, TOSS_FLIP_DURATION_MS);
    }
  }, [displayedToss, isClosing]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      if (flipTimerRef.current !== null) window.clearTimeout(flipTimerRef.current);
    };
  }, []);

  if (!displayedToss) return null;

  const toss = displayedToss;
  const sideName = (side: PlayerSide) => (side === 'white' ? whiteName : blackName);
  const sidePotted = (side: PlayerSide) => (side === 'white' ? whitePotted : blackPotted);

  const humanSide: PlayerSide =
    mode === 'computer' && aiSide ? getOppositeSide(aiSide) : toss.callerSide;

  const canCall =
    !isClosing &&
    toss.stage === 'calling' &&
    (mode === 'online' ? !isSpectator && yourSide !== null : true);

  const winner = toss.winner;
  const loser = winner ? getOppositeSide(winner) : null;
  const canWinnerSupply = winner ? canSupplyTowerCoins(sidePotted(winner), toss.missing) : false;
  const canLoserSupply = loser ? canSupplyTowerCoins(sidePotted(loser), toss.missing) : false;
  const isSplitFallback = winner !== null && !canWinnerSupply && !canLoserSupply;

  const canChoose =
    !isClosing &&
    toss.stage === 'choose-supplier' &&
    flipState === 'landed' &&
    winner !== null &&
    (mode === 'online'
      ? !isSpectator && yourSide === winner
      : mode === 'computer'
        ? aiSide !== winner
        : true);

  const coinAnimClass =
    toss.stage === 'choose-supplier' && toss.flipResult
      ? flipState === 'flipping'
        ? toss.flipResult === 'heads'
          ? 'toss-coin-flip-heads'
          : 'toss-coin-flip-tails'
        : toss.flipResult === 'heads'
          ? 'toss-coin-rest-heads'
          : 'toss-coin-rest-tails'
      : 'toss-coin-rest-heads';

  const missingText =
    toss.missing.length === 2
      ? '1 White & 1 Black'
      : toss.missing[0] === 'white'
        ? '1 White'
        : '1 Black';

  return (
    <div
      className={`absolute inset-0 z-30 flex items-center justify-center p-2.5 sm:p-3 bg-slate-950/55 backdrop-blur-[2px] ${
        isClosing ? 'toss-backdrop-exit pointer-events-none' : 'toss-backdrop-enter'
      }`}
    >
      <div
        role="dialog"
        aria-modal="false"
        aria-label="Tower Coin Toss"
        data-testid="carrom-tower-toss-modal"
        className={`player-card-frame w-full max-w-[332px] rounded-2xl p-3.5 sm:p-4 text-center flex flex-col items-center gap-2.5 shadow-2xl ${
          isClosing ? 'toss-modal-exit' : 'toss-modal-enter'
        }`}
      >
        <div className="flex flex-col items-center gap-1">
          <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
            Coin Toss Required
          </span>
          <div className="font-display text-sm sm:text-base font-bold text-white leading-tight">
            {toss.stage === 'calling'
              ? 'Queen needs cover coins'
              : flipState === 'flipping'
                ? 'Flipping the coin…'
                : `${toss.flipResult === 'heads' ? 'Heads' : 'Tails'}! ${
                    winner ? sideName(winner) : ''
                  } wins`}
          </div>
          <MissingCoinsBadges missing={toss.missing} />
        </div>

        {/* 3D Flipping Coin */}
        <div className="toss-coin-scene my-0.5" aria-hidden="true">
          <div key={`coin-${toss.tossId}-${toss.stage}`} className={`toss-coin ${coinAnimClass}`}>
            <div className="toss-coin-face toss-coin-face-heads">
              <span className="font-display text-xl font-black leading-none">H</span>
              <span className="text-[8px] font-extrabold tracking-widest uppercase mt-0.5">
                Heads
              </span>
            </div>
            <div className="toss-coin-face toss-coin-face-tails">
              <span className="font-display text-xl font-black leading-none">T</span>
              <span className="text-[8px] font-extrabold tracking-widest uppercase mt-0.5">
                Tails
              </span>
            </div>
          </div>
        </div>

        {/* Both players' live material tracker & calls */}
        <div className="grid grid-cols-2 gap-2 w-full">
          <MaterialPill
            name={whiteName}
            side="white"
            potted={whitePotted}
            call={toss.calls.white}
            highlight={flipState === 'landed' && winner === 'white'}
          />
          <MaterialPill
            name={blackName}
            side="black"
            potted={blackPotted}
            call={toss.calls.black}
            highlight={flipState === 'landed' && winner === 'black'}
          />
        </div>

        {/* Stage 1: Heads / Tails Call */}
        {toss.stage === 'calling' && (
          <div className="w-full flex flex-col gap-2">
            {canCall ? (
              <>
                <p className="text-[11px] text-blue-100/80">
                  {mode === 'online'
                    ? 'Call Heads or Tails — opponent gets the opposite.'
                    : mode === 'computer'
                      ? `${sideName(humanSide)}, call Heads or Tails:`
                      : `${sideName(toss.callerSide)} calls — ${sideName(
                          getOppositeSide(toss.callerSide),
                        )} gets opposite:`}
                </p>
                <div className="grid grid-cols-2 gap-2.5 w-full">
                  <button
                    type="button"
                    data-testid="carrom-toss-call-heads"
                    onClick={() => onCall('heads')}
                    className="h-12 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 active:scale-[0.98] text-amber-950 font-display text-sm font-bold border-2 border-amber-100/80 shadow-md cursor-pointer transition-all"
                  >
                    Heads
                  </button>
                  <button
                    type="button"
                    data-testid="carrom-toss-call-tails"
                    onClick={() => onCall('tails')}
                    className="h-12 rounded-xl bg-gradient-to-b from-slate-200 to-slate-400 hover:from-white hover:to-slate-300 active:scale-[0.98] text-slate-950 font-display text-sm font-bold border-2 border-white/80 shadow-md cursor-pointer transition-all"
                  >
                    Tails
                  </button>
                </div>
              </>
            ) : (
              <div className="w-full rounded-xl bg-[#052654]/90 border border-white/15 px-3 py-2 text-xs text-blue-100/85">
                Waiting for players to call Heads or Tails…
              </div>
            )}
          </div>
        )}

        {/* Stage 2: Flipping / Choose Supplier */}
        {toss.stage === 'choose-supplier' && flipState === 'flipping' && (
          <div className="w-full rounded-xl bg-[#052654]/85 border border-amber-300/35 px-3 py-2 text-xs font-medium text-amber-100">
            Coin in the air…
          </div>
        )}

        {toss.stage === 'choose-supplier' && flipState === 'landed' && winner && loser && (
          <div className="w-full flex flex-col gap-2 toss-reveal-enter">
            {isSplitFallback ? (
              <>
                <div className="rounded-xl bg-amber-950/80 border border-amber-300/60 px-2.5 py-2 text-[11px] text-amber-100 leading-snug">
                  Neither player holds both colors. Returning 1 coin from each side.
                </div>
                {canChoose ? (
                  <button
                    type="button"
                    data-testid="carrom-toss-choose-self"
                    onClick={() => onChoose('self')}
                    className="h-11 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 font-display text-xs sm:text-sm font-bold border border-emerald-200/80 cursor-pointer transition-colors"
                  >
                    Return 1 from Each Player
                  </button>
                ) : (
                  <div className="w-full rounded-xl bg-[#052654]/90 border border-white/15 px-3 py-2 text-xs text-blue-100/85">
                    Waiting for {sideName(winner)} to continue…
                  </div>
                )}
              </>
            ) : canChoose ? (
              <>
                {!canLoserSupply && (
                  <div className="rounded-xl bg-rose-950/80 border border-rose-400/60 px-2.5 py-1.5 text-[10px] sm:text-[11px] text-rose-100 leading-snug">
                    {sideName(loser)} lacks {missingText} — if you pick them, you supply &amp; get 2 turns!
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 w-full">
                  <button
                    type="button"
                    data-testid="carrom-toss-choose-self"
                    disabled={!canWinnerSupply}
                    onClick={() => onChoose('self')}
                    className={`min-h-[54px] rounded-xl px-2 py-2 flex flex-col items-center justify-center gap-0.5 border-2 transition-colors ${
                      canWinnerSupply
                        ? 'bg-[#052654] hover:bg-[#083875] border-emerald-400/75 hover:border-emerald-300 text-white cursor-pointer'
                        : 'bg-slate-900/60 border-white/10 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <span className="font-display text-xs font-bold leading-tight">
                      Supply Myself
                    </span>
                    <span className="text-[10px] font-semibold text-emerald-300">
                      {canWinnerSupply ? `Give ${missingText}` : 'Not enough'}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="carrom-toss-choose-opponent"
                    onClick={() => onChoose('opponent')}
                    className="min-h-[54px] rounded-xl bg-[#052654] hover:bg-[#083875] border-2 border-amber-300/75 hover:border-amber-200 px-2 py-2 flex flex-col items-center justify-center gap-0.5 text-white cursor-pointer transition-colors"
                  >
                    <span className="font-display text-xs font-bold leading-tight">
                      {sideName(loser)}
                    </span>
                    <span
                      className={`text-[10px] font-semibold ${
                        canLoserSupply ? 'text-amber-300' : 'text-rose-300'
                      }`}
                    >
                      {canLoserSupply ? `Gives ${missingText}` : 'You supply + 2 turns'}
                    </span>
                  </button>
                </div>
              </>
            ) : (
              <div className="w-full rounded-xl bg-[#052654]/90 border border-white/15 px-3 py-2 text-xs text-blue-100/85">
                Waiting for {sideName(winner)} to choose who supplies {missingText}…
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
