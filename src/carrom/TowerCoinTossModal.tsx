import { useEffect, useRef, useState } from 'react';
import { carromAudio } from './carromAudio';
import { canSupplyTowerCoins, getOppositeSide } from './carromRules';
import type {
  CarromPendingToss,
  CoinFace,
  PlayerSide,
  TowerTossSupplyChoice,
} from './carromTypes';

export const TOSS_FLIP_DURATION_MS = 1400;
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

function cloneToss(toss: CarromPendingToss): CarromPendingToss {
  return {
    ...toss,
    missing: [...toss.missing],
    calls: { ...toss.calls },
  };
}

function getTossSignature(toss: CarromPendingToss | null): string {
  if (!toss) return '';
  return [
    toss.tossId,
    toss.stage,
    toss.callerSide,
    toss.calls.white ?? '',
    toss.calls.black ?? '',
    toss.flipResult ?? '',
    toss.winner ?? '',
    toss.missing.join(','),
  ].join('|');
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function HeadsCoinSvg() {
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
      <defs>
        <radialGradient id="tossGoldOuter" cx="34%" cy="26%" r="74%">
          <stop offset="0%" stopColor="#fff7cc" />
          <stop offset="32%" stopColor="#facc15" />
          <stop offset="72%" stopColor="#d97706" />
          <stop offset="100%" stopColor="#78350f" />
        </radialGradient>
        <radialGradient id="tossGoldInner" cx="36%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="48%" stopColor="#eab308" />
          <stop offset="88%" stopColor="#b45309" />
          <stop offset="100%" stopColor="#92400e" />
        </radialGradient>
        <linearGradient id="tossCrownGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fffbeb" />
          <stop offset="55%" stopColor="#fde047" />
          <stop offset="100%" stopColor="#92400e" />
        </linearGradient>
      </defs>

      {/* Outer rim */}
      <circle cx="50" cy="50" r="49" fill="url(#tossGoldOuter)" />
      {/* Beaded milled border */}
      <circle
        cx="50"
        cy="50"
        r="43.5"
        fill="none"
        stroke="#fef9c3"
        strokeWidth="2.2"
        strokeDasharray="1.8 4.2"
        strokeLinecap="round"
        opacity="0.9"
      />
      {/* Recessed inner groove */}
      <circle cx="50" cy="50" r="39" fill="url(#tossGoldInner)" stroke="#78350f" strokeWidth="1.6" />
      <circle cx="50" cy="50" r="36" fill="none" stroke="#fef08a" strokeWidth="0.9" opacity="0.55" />

      {/* Top tiny laurel/star */}
      <polygon
        points="50,18 51.6,22.2 56,22.5 52.5,25.2 53.6,29.5 50,27 46.4,29.5 47.5,25.2 44,22.5 48.4,22.2"
        fill="#78350f"
        opacity="0.7"
      />

      {/* Embossed royal crown shadow + highlight */}
      <g transform="translate(0, 2)">
        <path
          d="M28 58 L32 39 L42 48 L50 34 L58 48 L68 39 L72 58 Z"
          fill="#451a03"
          opacity="0.4"
          transform="translate(0, 2)"
        />
        <path
          d="M28 58 L32 39 L42 48 L50 34 L58 48 L68 39 L72 58 Z"
          fill="url(#tossCrownGrad)"
          stroke="#78350f"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <rect x="29" y="59" width="42" height="5" rx="2.5" fill="#78350f" />
        <rect x="30" y="59.6" width="40" height="3" rx="1.5" fill="#fef08a" opacity="0.85" />
        <circle cx="32" cy="37.5" r="2.6" fill="#fffbeb" stroke="#78350f" strokeWidth="1.2" />
        <circle cx="50" cy="32.5" r="3" fill="#fffbeb" stroke="#78350f" strokeWidth="1.2" />
        <circle cx="68" cy="37.5" r="2.6" fill="#fffbeb" stroke="#78350f" strokeWidth="1.2" />
        {/* Crown jewel */}
        <circle cx="50" cy="52" r="2.6" fill="#be123c" stroke="#fef08a" strokeWidth="0.9" />
      </g>

      {/* Engraved label */}
      <text
        x="50"
        y="78.5"
        textAnchor="middle"
        fontSize="10.5"
        fontWeight="900"
        letterSpacing="1.6"
        fill="#451a03"
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        HEADS
      </text>
    </svg>
  );
}

function TailsCoinSvg() {
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden="true">
      <defs>
        <radialGradient id="tossBronzeOuter" cx="34%" cy="26%" r="74%">
          <stop offset="0%" stopColor="#ffedd5" />
          <stop offset="30%" stopColor="#fb923c" />
          <stop offset="72%" stopColor="#c2410c" />
          <stop offset="100%" stopColor="#431407" />
        </radialGradient>
        <radialGradient id="tossBronzeInner" cx="36%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#fed7aa" />
          <stop offset="46%" stopColor="#ea580c" />
          <stop offset="86%" stopColor="#9a3412" />
          <stop offset="100%" stopColor="#7c2d12" />
        </radialGradient>
        <linearGradient id="tossStarGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff7ed" />
          <stop offset="55%" stopColor="#fdba74" />
          <stop offset="100%" stopColor="#7c2d12" />
        </linearGradient>
      </defs>

      {/* Outer rim */}
      <circle cx="50" cy="50" r="49" fill="url(#tossBronzeOuter)" />
      {/* Beaded milled border */}
      <circle
        cx="50"
        cy="50"
        r="43.5"
        fill="none"
        stroke="#ffedd5"
        strokeWidth="2.2"
        strokeDasharray="1.8 4.2"
        strokeLinecap="round"
        opacity="0.9"
      />
      {/* Recessed inner groove */}
      <circle cx="50" cy="50" r="39" fill="url(#tossBronzeInner)" stroke="#431407" strokeWidth="1.6" />
      <circle cx="50" cy="50" r="36" fill="none" stroke="#fed7aa" strokeWidth="0.9" opacity="0.55" />

      {/* Ornate Carrom 8-point compass star */}
      <g transform="translate(50, 46)">
        <circle r="19" fill="none" stroke="#431407" strokeWidth="1.3" opacity="0.45" />
        <polygon
          points="0,-20 4.5,-6 18,-6 7,3 11,17 0,9 -11,17 -7,3 -18,-6 -4.5,-6"
          fill="#431407"
          opacity="0.35"
          transform="translate(0, 1.8) scale(0.88)"
        />
        <polygon
          points="0,-20 4.5,-6 18,-6 7,3 11,17 0,9 -11,17 -7,3 -18,-6 -4.5,-6"
          fill="url(#tossStarGrad)"
          stroke="#431407"
          strokeWidth="1.5"
          strokeLinejoin="round"
          transform="scale(0.88)"
        />
        <circle r="4.8" fill="#431407" />
        <circle r="3.4" fill="#ffedd5" />
      </g>

      {/* Engraved label */}
      <text
        x="50"
        y="78.5"
        textAnchor="middle"
        fontSize="10.5"
        fontWeight="900"
        letterSpacing="1.6"
        fill="#431407"
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        TAILS
      </text>
    </svg>
  );
}

const EDGE_SLICES_Z = [-3, -2, -1, 0, 1, 2, 3];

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
  const incomingSig = getTossSignature(pendingToss);
  const [displayedToss, setDisplayedToss] = useState<CarromPendingToss | null>(() =>
    pendingToss ? cloneToss(pendingToss) : null,
  );
  const [isClosing, setIsClosing] = useState(false);
  const [flipState, setFlipState] = useState<'idle' | 'flipping' | 'landed'>('idle');
  const [showBurst, setShowBurst] = useState(false);

  const exitTimerRef = useRef<number | null>(null);
  const flipTimerRef = useRef<number | null>(null);
  const animatedFlipKeyRef = useRef<string | null>(null);
  const displayedTossRef = useRef<CarromPendingToss | null>(displayedToss);
  displayedTossRef.current = displayedToss;
  const latestTossRef = useRef<CarromPendingToss | null>(pendingToss ? cloneToss(pendingToss) : null);
  latestTossRef.current = pendingToss ? cloneToss(pendingToss) : null;

  // Sync incoming toss snapshot using a primitive signature so even in-place mutations always update.
  useEffect(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }

    const latest = latestTossRef.current;
    if (latest) {
      setDisplayedToss(latest);
      setIsClosing(false);
      return;
    }

    if (displayedTossRef.current) {
      setIsClosing(true);
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        setDisplayedToss(null);
        setIsClosing(false);
        setFlipState('idle');
        setShowBurst(false);
        animatedFlipKeyRef.current = null;
      }, TOSS_EXIT_DURATION_MS);
    }
  }, [incomingSig]);

  // Trigger the 3D flip animation deterministically whenever a toss enters choose-supplier.
  const displayedStage = displayedToss?.stage ?? null;
  const displayedTossId = displayedToss?.tossId ?? null;
  const displayedFlipResult = displayedToss?.flipResult ?? null;

  useEffect(() => {
    if (isClosing || !displayedStage || displayedTossId === null) return;

    if (displayedStage === 'calling') {
      if (flipTimerRef.current !== null) {
        window.clearTimeout(flipTimerRef.current);
        flipTimerRef.current = null;
      }
      animatedFlipKeyRef.current = null;
      setFlipState('idle');
      setShowBurst(false);
      return;
    }

    if (displayedStage === 'choose-supplier' && displayedFlipResult) {
      const flipKey = `${displayedTossId}:${displayedFlipResult}`;
      if (animatedFlipKeyRef.current === flipKey) return;
      animatedFlipKeyRef.current = flipKey;

      if (flipTimerRef.current !== null) {
        window.clearTimeout(flipTimerRef.current);
        flipTimerRef.current = null;
      }

      if (prefersReducedMotion()) {
        setFlipState('landed');
        setShowBurst(true);
        carromAudio.playCoinLand();
        return;
      }

      setShowBurst(false);
      setFlipState('flipping');
      carromAudio.playCoinFlip();
      flipTimerRef.current = window.setTimeout(() => {
        flipTimerRef.current = null;
        setFlipState('landed');
        setShowBurst(true);
        carromAudio.playCoinLand();
      }, TOSS_FLIP_DURATION_MS);
    }
  }, [displayedFlipResult, displayedStage, displayedTossId, isClosing]);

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

  const isFlipping = toss.stage === 'choose-supplier' && flipState !== 'landed';
  const showLandedResult = toss.stage === 'choose-supplier' && flipState === 'landed';

  const winner = toss.winner;
  const loser = winner ? getOppositeSide(winner) : null;
  const canWinnerSupply = winner ? canSupplyTowerCoins(sidePotted(winner), toss.missing) : false;
  const canLoserSupply = loser ? canSupplyTowerCoins(sidePotted(loser), toss.missing) : false;
  const isSplitFallback = winner !== null && !canWinnerSupply && !canLoserSupply;

  const canChoose =
    !isClosing &&
    showLandedResult &&
    winner !== null &&
    (mode === 'online'
      ? !isSpectator && yourSide === winner
      : mode === 'computer'
        ? aiSide !== winner
        : true);

  const coinClass =
    toss.stage === 'calling'
      ? 'toss-coin toss-coin-idle'
      : isFlipping
        ? toss.flipResult === 'heads'
          ? 'toss-coin toss-coin-flip-heads'
          : 'toss-coin toss-coin-flip-tails'
        : toss.flipResult === 'heads'
          ? 'toss-coin toss-coin-rest-heads'
          : 'toss-coin toss-coin-rest-tails';

  const shadowClass =
    toss.stage === 'calling'
      ? 'toss-coin-shadow toss-coin-shadow-idle'
      : isFlipping
        ? 'toss-coin-shadow toss-coin-shadow-flip'
        : 'toss-coin-shadow';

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
        className={`player-card-frame w-full max-w-[336px] rounded-2xl p-3.5 sm:p-4 text-center flex flex-col items-center gap-2.5 shadow-2xl ${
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
              : isFlipping
                ? 'Flipping the coin…'
                : `${toss.flipResult === 'heads' ? 'Heads' : 'Tails'}! ${
                    winner ? sideName(winner) : ''
                  } wins`}
          </div>
          <MissingCoinsBadges missing={toss.missing} />
        </div>

        {/* 3D Thick Metallic Coin Stage */}
        <div className="toss-coin-stage my-0.5" aria-hidden="true">
          <div
            key={`shadow-${toss.tossId}-${toss.stage === 'choose-supplier' ? 'flip' : 'idle'}`}
            className={shadowClass}
          />
          {showBurst && showLandedResult && (
            <div key={`burst-${toss.tossId}`} className="toss-coin-burst" />
          )}
          <div
            key={`coin-${toss.tossId}-${toss.stage === 'choose-supplier' ? toss.flipResult ?? 'flip' : 'idle'}`}
            className={coinClass}
          >
            {EDGE_SLICES_Z.map((z) => (
              <div
                key={z}
                className="toss-coin-edge"
                style={{ transform: `translateZ(${z}px)` }}
              />
            ))}
            <div className="toss-coin-face toss-coin-face-heads">
              <div className="relative w-full h-full rounded-full overflow-hidden">
                <HeadsCoinSvg />
                <div className="toss-coin-sheen" />
              </div>
            </div>
            <div className="toss-coin-face toss-coin-face-tails">
              <div className="relative w-full h-full rounded-full overflow-hidden">
                <TailsCoinSvg />
                <div className="toss-coin-sheen" />
              </div>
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
            highlight={showLandedResult && winner === 'white'}
          />
          <MaterialPill
            name={blackName}
            side="black"
            potted={blackPotted}
            call={toss.calls.black}
            highlight={showLandedResult && winner === 'black'}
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
                    className="h-12 rounded-xl bg-gradient-to-b from-orange-300 to-orange-500 hover:from-orange-200 hover:to-orange-400 active:scale-[0.98] text-amber-950 font-display text-sm font-bold border-2 border-orange-100/80 shadow-md cursor-pointer transition-all"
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

        {/* Stage 2a: Coin tumbling through the air */}
        {isFlipping && (
          <div className="w-full rounded-xl bg-[#052654]/85 border border-amber-300/40 px-3 py-2.5 text-xs font-semibold text-amber-100 tracking-wide">
            Coin in the air…
          </div>
        )}

        {/* Stage 2b: Landed — Winner selects supplier */}
        {showLandedResult && winner && loser && (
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
