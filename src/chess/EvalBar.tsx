import {
  formatEvalLabel,
  isWhiteWinningScore,
  scoreToWhiteWinPct,
  type PositionScore,
} from './reviewAnalysis';

interface EvalBarProps {
  score: PositionScore | null;
  orientation: 'white' | 'black';
}

export function EvalBar({ score, orientation }: EvalBarProps) {
  const whiteWinPct = score ? Math.max(0, Math.min(100, scoreToWhiteWinPct(score))) : 50;
  const label = formatEvalLabel(score);
  const whiteWinning = isWhiteWinningScore(score);

  // When White is at the bottom, the white half fills from the bottom; flip matches board orientation.
  const whiteAtBottom = orientation === 'white';
  const showLabelOnBottom = whiteAtBottom ? whiteWinning : !whiteWinning;

  return (
    <div
      data-testid="chess-eval-bar"
      role="meter"
      aria-label="Evaluation from White's point of view"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(whiteWinPct)}
      aria-valuetext={label || 'Equal'}
      className="relative w-7 sm:w-8 shrink-0 self-stretch rounded-lg overflow-hidden border border-white/25 bg-[#1e293b] shadow-md select-none"
    >
      {/* White share bar (always represents White's win% regardless of orientation) */}
      <div
        className={`absolute left-0 right-0 bg-[#f8fafc] transition-[height] duration-300 ease-out motion-reduce:transition-none ${
          whiteAtBottom ? 'bottom-0' : 'top-0'
        }`}
        style={{ height: `${whiteWinPct}%` }}
      />

      {/* Midpoint marker (50/50 equal position) */}
      <div
        className="pointer-events-none absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[1px] bg-slate-500/50"
        aria-hidden="true"
      />

      {/* Score text pinned to the winning side */}
      <span
        data-testid="chess-eval-label"
        className={`pointer-events-none absolute left-0 right-0 text-center font-mono font-bold text-[9px] sm:text-[10px] tracking-tighter leading-none tabular-nums ${
          showLabelOnBottom ? 'bottom-1.5' : 'top-1.5'
        } ${whiteWinning ? 'text-slate-900' : 'text-white'}`}
      >
        {label}
      </span>
    </div>
  );
}
