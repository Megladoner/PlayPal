import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useEffect, useRef } from 'react';

interface MoveListProps {
  sanHistory: string[];
  activePly: number;
  isReviewing: boolean;
  onSelectPly: (ply: number) => void;
}

interface MoveRow {
  moveNumber: number;
  white?: { san: string; ply: number };
  black?: { san: string; ply: number };
}

export function MoveList({
  sanHistory,
  activePly,
  isReviewing,
  onSelectPly,
}: MoveListProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const totalPlies = sanHistory.length;

  const rows: MoveRow[] = [];
  for (let i = 0; i < totalPlies; i += 2) {
    rows.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: { san: sanHistory[i], ply: i + 1 },
      black: sanHistory[i + 1] ? { san: sanHistory[i + 1], ply: i + 2 } : undefined,
    });
  }

  // Keep active move visible while playing or stepping through history
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    if (activePly === totalPlies) {
      container.scrollTop = container.scrollHeight;
      return;
    }
    const activeEl = container.querySelector<HTMLButtonElement>(`[data-ply="${activePly}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activePly, totalPlies]);

  const canGoBack = activePly > 0;
  const canGoForward = activePly < totalPlies;

  return (
    <div
      data-testid="chess-move-list"
      className="w-full rounded-2xl bg-[#052654]/90 border border-white/15 flex flex-col overflow-hidden"
    >
      {/* Navigation controls */}
      <div className="flex items-center justify-between gap-1 px-2 py-1.5 border-b border-white/10">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-200/80 pl-1">
          Moves
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="chess-move-first"
            aria-label="First position"
            disabled={!canGoBack}
            onClick={() => onSelectPly(0)}
            className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronsLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-testid="chess-move-prev"
            aria-label="Previous move"
            disabled={!canGoBack}
            onClick={() => onSelectPly(Math.max(0, activePly - 1))}
            className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-testid="chess-move-next"
            aria-label="Next move"
            disabled={!canGoForward}
            onClick={() => onSelectPly(Math.min(totalPlies, activePly + 1))}
            className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-testid="chess-move-last"
            aria-label="Latest position"
            disabled={!canGoForward}
            onClick={() => onSelectPly(totalPlies)}
            className={`w-7 h-7 rounded-lg disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer ${
              isReviewing
                ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <ChevronsRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable SAN rows */}
      <div
        ref={scrollRef}
        className="max-h-[104px] lg:max-h-[132px] overflow-y-auto px-2 py-1.5"
      >
        {rows.length === 0 ? (
          <div className="py-2 text-center text-xs text-blue-200/50">—</div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {rows.map((row) => (
              <div
                key={row.moveNumber}
                className="grid grid-cols-[2rem_1fr_1fr] items-center gap-1 text-xs"
              >
                <span className="font-mono text-[11px] text-blue-200/60 tabular-nums text-right pr-1">
                  {row.moveNumber}.
                </span>
                {row.white ? (
                  <button
                    type="button"
                    data-ply={row.white.ply}
                    onClick={() => onSelectPly(row.white!.ply)}
                    className={`h-6 px-2 rounded-md text-left font-mono font-medium transition-colors cursor-pointer truncate ${
                      activePly === row.white.ply
                        ? 'bg-amber-400 text-slate-950 font-bold'
                        : 'text-white hover:bg-white/10'
                    }`}
                  >
                    {row.white.san}
                  </button>
                ) : (
                  <span />
                )}
                {row.black ? (
                  <button
                    type="button"
                    data-ply={row.black.ply}
                    onClick={() => onSelectPly(row.black!.ply)}
                    className={`h-6 px-2 rounded-md text-left font-mono font-medium transition-colors cursor-pointer truncate ${
                      activePly === row.black.ply
                        ? 'bg-amber-400 text-slate-950 font-bold'
                        : 'text-white hover:bg-white/10'
                    }`}
                  >
                    {row.black.san}
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
