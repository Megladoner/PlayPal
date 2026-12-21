import { ArrowLeftRight, Crown, Eye, Handshake, Home, RotateCcw, ScanSearch, ShieldX, SlidersHorizontal, Trophy } from 'lucide-react';
import type { CSSProperties } from 'react';
import { formatDurationMs, type GameOverInfo } from './chessUtils';

export type ResultVariant = 'win' | 'loss' | 'draw';

interface ChessResultModalProps {
  gameOver: GameOverInfo;
  variant: ResultVariant;
  headline: string;
  fullMovesPlayed: number;
  durationMs: number;
  piecesCaptured: number;
  canReviewGame: boolean;
  isSpectator?: boolean;
  rematchLabel?: string;
  rematchDisabled?: boolean;
  setupLabel?: string;
  onReviewGame: () => void;
  onRematch: () => void;
  onNewGame: () => void;
  onViewBoard: () => void;
  onSetup: () => void;
  onHome: () => void;
}

const CONFETTI_COLORS = ['#facc15', '#34d399', '#38bdf8', '#f472b6', '#fb923c', '#ffffff'];

const CONFETTI_PIECES = Array.from({ length: 34 }, (_, idx) => {
  const leftPct = (idx * 29) % 100;
  const dx = ((idx % 2 === 0 ? 1 : -1) * (18 + (idx * 7) % 52));
  const rot = (idx % 2 === 0 ? 1 : -1) * (320 + (idx * 37) % 420);
  const dur = 2.1 + ((idx * 13) % 16) / 10;
  const delay = ((idx * 11) % 14) / 20;
  const color = CONFETTI_COLORS[idx % CONFETTI_COLORS.length];
  const width = idx % 3 === 0 ? 10 : 7;
  const height = idx % 3 === 0 ? 10 : 14;
  return { id: idx, leftPct, dx, rot, dur, delay, color, width, height };
});

export function ChessResultModal({
  gameOver,
  variant,
  headline,
  fullMovesPlayed,
  durationMs,
  piecesCaptured,
  canReviewGame,
  isSpectator = false,
  rematchLabel = 'Rematch',
  rematchDisabled = false,
  setupLabel = 'Setup',
  onReviewGame,
  onRematch,
  onNewGame,
  onViewBoard,
  onSetup,
  onHome,
}: ChessResultModalProps) {
  const frameStyle =
    variant === 'win'
      ? 'border-amber-300 shadow-[0_0_0_3px_rgba(52,211,153,0.7),0_0_48px_rgba(250,204,21,0.35),0_20px_48px_rgba(0,0,0,0.65)] bg-gradient-to-b from-[#0d5fa8] via-[#094387] to-[#062a5c]'
      : variant === 'loss'
        ? 'border-rose-400/80 shadow-[0_0_36px_rgba(225,29,72,0.28),0_20px_48px_rgba(0,0,0,0.7)] bg-gradient-to-b from-[#3b2135] via-[#26172a] to-[#161020]'
        : 'border-sky-300/80 shadow-[0_0_32px_rgba(56,189,248,0.24),0_20px_48px_rgba(0,0,0,0.65)] bg-gradient-to-b from-[#174a7a] via-[#10355d] to-[#0a2342]';

  const iconWrapStyle =
    variant === 'win'
      ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 shadow-[0_8px_22px_rgba(245,158,11,0.45)]'
      : variant === 'loss'
        ? 'bg-gradient-to-b from-rose-500 to-rose-700 text-white shadow-[0_8px_20px_rgba(225,29,72,0.35)]'
        : 'bg-gradient-to-b from-sky-300 to-sky-500 text-slate-950 shadow-[0_8px_20px_rgba(56,189,248,0.35)]';

  const Icon = variant === 'win' ? Trophy : variant === 'loss' ? ShieldX : Handshake;

  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chess-gameover-title"
      data-testid="chess-result-modal"
      data-variant={variant}
    >
      {variant === 'win' && (
        <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
          {CONFETTI_PIECES.map((piece) => (
            <span
              key={piece.id}
              className="chess-confetti-piece absolute top-0 rounded-xs"
              style={
                {
                  left: `${piece.leftPct}%`,
                  width: `${piece.width}px`,
                  height: `${piece.height}px`,
                  backgroundColor: piece.color,
                  '--confetti-dx': `${piece.dx}px`,
                  '--confetti-rot': `${piece.rot}deg`,
                  '--confetti-dur': `${piece.dur}s`,
                  '--confetti-delay': `${piece.delay}s`,
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}

      <div
        className={`ui-modal-card relative z-10 w-full max-w-[400px] rounded-3xl border-[2.5px] p-5 sm:p-6 text-center flex flex-col gap-4 ${frameStyle}`}
      >
        <div>
          <div
            className={`w-16 h-16 mx-auto mb-2.5 rounded-2xl flex items-center justify-center ${iconWrapStyle}`}
          >
            <Icon className="w-8 h-8" />
          </div>
          <h2
            id="chess-gameover-title"
            className="font-display text-3xl font-bold text-white leading-tight"
          >
            {headline}
          </h2>
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-100/95 mt-1">
            {variant === 'win' && <Crown className="w-4 h-4 text-amber-300" />}
            <span>{gameOver.subtitle}</span>
          </p>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-black/25 border border-white/12 px-2 py-2.5">
            <div className="text-[11px] font-medium text-blue-100/75">Moves</div>
            <div className="font-display font-bold text-lg text-white tabular-nums leading-tight mt-0.5">
              {fullMovesPlayed}
            </div>
          </div>
          <div className="rounded-xl bg-black/25 border border-white/12 px-2 py-2.5">
            <div className="text-[11px] font-medium text-blue-100/75">Duration</div>
            <div className="font-display font-bold text-lg text-white tabular-nums leading-tight mt-0.5">
              {formatDurationMs(durationMs)}
            </div>
          </div>
          <div className="rounded-xl bg-black/25 border border-white/12 px-2 py-2.5">
            <div className="text-[11px] font-medium text-blue-100/75">Captures</div>
            <div className="font-display font-bold text-lg text-white tabular-nums leading-tight mt-0.5">
              {piecesCaptured}
            </div>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex flex-col gap-2">
          {canReviewGame && (
            <button
              type="button"
              data-testid="chess-result-review-game"
              onClick={onReviewGame}
              className="h-11 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-display font-bold text-sm sm:text-base flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <ScanSearch className="w-4 h-4 shrink-0" />
              <span>Review game</span>
            </button>
          )}

          {!isSpectator && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="chess-result-rematch"
                disabled={rematchDisabled}
                onClick={onRematch}
                className="h-11 rounded-xl bg-emerald-400 hover:bg-emerald-300 disabled:opacity-65 disabled:cursor-not-allowed text-slate-950 font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer px-2"
              >
                <ArrowLeftRight className="w-4 h-4 shrink-0" />
                <span className="truncate">{rematchLabel}</span>
              </button>
              <button
                type="button"
                data-testid="chess-gameover-new-game"
                onClick={onNewGame}
                className="h-11 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-sm sm:text-base flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>New game</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              data-testid="chess-result-view-board"
              onClick={onViewBoard}
              className="h-10 rounded-xl bg-white/12 hover:bg-white/22 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-4 h-4 shrink-0" />
              <span>View board</span>
            </button>
            <button
              type="button"
              data-testid="chess-result-setup"
              onClick={onSetup}
              className="h-10 rounded-xl bg-white/12 hover:bg-white/22 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" />
              <span>{setupLabel}</span>
            </button>
            <button
              type="button"
              data-testid="chess-result-home"
              onClick={onHome}
              className="h-10 rounded-xl bg-white/12 hover:bg-white/22 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Home className="w-4 h-4 shrink-0" />
              <span>Home</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
