import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  LABEL_META,
  MOVE_LABELS,
  type GameReviewResult,
  type PlayerReviewSummary,
  type ReviewedMove,
} from './reviewAnalysis';
import { MoveQualityBadgeIcon } from './ReviewMoveBadge';

interface ReviewPanelProps {
  whiteName: string;
  blackName: string;
  sanHistory: string[];
  activePly: number;
  running: boolean;
  progressDone: number;
  progressTotal: number;
  error: string | null;
  result: GameReviewResult | null;
  onSelectPly: (ply: number) => void;
  onCancelAnalysis: () => void;
  onRetryAnalysis: () => void;
  onExitReview: () => void;
}

interface ReviewRow {
  moveNumber: number;
  white?: { san: string; ply: number; reviewed?: ReviewedMove };
  black?: { san: string; ply: number; reviewed?: ReviewedMove };
}

function PlayerSummaryCard({
  name,
  color,
  summary,
}: {
  name: string;
  color: 'w' | 'b';
  summary: PlayerReviewSummary | null;
}) {
  return (
    <div className="rounded-xl bg-[#052654]/95 border border-white/15 p-2 flex flex-col gap-1.5 min-w-0">
      <div className="flex items-center justify-between gap-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full border shrink-0 ${
              color === 'w'
                ? 'bg-white border-slate-300'
                : 'bg-slate-900 border-slate-400'
            }`}
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-white truncate">{name}</span>
        </div>
        <span
          data-testid={`review-accuracy-${color}`}
          className="font-display font-bold text-xs sm:text-sm text-amber-300 tabular-nums shrink-0"
        >
          {summary && summary.totalMoves > 0 ? `${summary.accuracy.toFixed(1)}%` : '—'}
        </span>
      </div>

      <div className="flex flex-col gap-0.5">
        {MOVE_LABELS.map((label) => {
          const meta = LABEL_META[label];
          const count = summary ? summary.counts[label] : 0;
          return (
            <div
              key={label}
              className="flex items-center justify-between gap-1 text-[10px] leading-tight"
            >
              <span className={`inline-flex items-center gap-1.5 truncate ${meta.textClass}`}>
                <MoveQualityBadgeIcon label={label} size="xs" />
                <span className="truncate">{label}</span>
              </span>
              <span className="font-mono font-semibold text-white/90 tabular-nums shrink-0">
                {count}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ReviewPanel({
  whiteName,
  blackName,
  sanHistory,
  activePly,
  running,
  progressDone,
  progressTotal,
  error,
  result,
  onSelectPly,
  onCancelAnalysis,
  onRetryAnalysis,
  onExitReview,
}: ReviewPanelProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [autoPlaying, setAutoPlaying] = useState(false);
  const totalPlies = sanHistory.length;

  const reviewedByPly = new Map<number, ReviewedMove>();
  if (!running && result) {
    for (const m of result.moves) {
      reviewedByPly.set(m.ply, m);
    }
  }

  const rows: ReviewRow[] = [];
  for (let i = 0; i < totalPlies; i += 2) {
    rows.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: { san: sanHistory[i], ply: i + 1, reviewed: reviewedByPly.get(i + 1) },
      black: sanHistory[i + 1]
        ? { san: sanHistory[i + 1], ply: i + 2, reviewed: reviewedByPly.get(i + 2) }
        : undefined,
    });
  }

  useEffect(() => {
    if (running) return;
    const container = scrollRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLButtonElement>(`[data-review-ply="${activePly}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activePly, running]);

  useEffect(() => {
    if (!autoPlaying) return;
    if (running || activePly >= totalPlies) {
      setAutoPlaying(false);
      return;
    }
    const id = window.setTimeout(() => {
      onSelectPly(activePly + 1);
    }, 1050);
    return () => window.clearTimeout(id);
  }, [activePly, autoPlaying, onSelectPly, running, totalPlies]);

  const activeReviewed = !running && activePly > 0 ? reviewedByPly.get(activePly) : undefined;
  const hasSummaryCounts = Boolean(
    !running &&
      result &&
      (result.summary.white.totalMoves > 0 || result.summary.black.totalMoves > 0),
  );
  const pct = progressTotal > 0 ? Math.round((progressDone / progressTotal) * 100) : 0;
  const canGoBack = activePly > 0;
  const canGoForward = activePly < totalPlies;

  const jumpManual = (ply: number) => {
    setAutoPlaying(false);
    onSelectPly(ply);
  };

  const handleToggleAutoPlay = () => {
    if (totalPlies === 0) return;
    if (autoPlaying) {
      setAutoPlaying(false);
      return;
    }
    if (activePly >= totalPlies) {
      onSelectPly(0);
    }
    setAutoPlaying(true);
  };

  const renderMoveBtn = (entry?: { san: string; ply: number; reviewed?: ReviewedMove }) => {
    if (!entry) return <span />;
    const isActive = activePly === entry.ply;
    const meta = entry.reviewed ? LABEL_META[entry.reviewed.label] : null;
    return (
      <button
        type="button"
        data-review-ply={entry.ply}
        data-label={entry.reviewed?.label ?? ''}
        onClick={() => jumpManual(entry.ply)}
        className={`min-w-0 px-1.5 py-1 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-1 ${
          isActive
            ? 'bg-amber-400 border-amber-200 text-slate-950 font-bold'
            : 'bg-white/5 hover:bg-white/12 border-white/10 text-white'
        }`}
      >
        <span className="font-mono text-[11px] font-semibold shrink-0">{entry.san}</span>
        {entry.reviewed && meta && (
          <span className="inline-flex items-center gap-1 min-w-0 shrink">
            <MoveQualityBadgeIcon label={entry.reviewed.label} size="xs" />
            <span
              className={`px-1 py-0.5 rounded text-[9px] font-semibold leading-none truncate ${
                isActive
                  ? 'bg-slate-950/15 text-slate-950'
                  : `border ${meta.badgeClass}`
              }`}
            >
              {entry.reviewed.label}
            </span>
          </span>
        )}
      </button>
    );
  };

  if (running) {
    return (
      <div
        key="review-running"
        data-testid="chess-review-panel"
        className="ui-panel-enter w-full flex flex-col gap-2 min-w-0"
      >
        <div
          data-testid="review-progress-banner"
          className="rounded-xl bg-[#052654]/95 border border-amber-300/40 px-3 py-2.5 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white min-w-0">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300 shrink-0" />
              <span className="truncate tabular-nums">
                Analyzing {progressDone} / {progressTotal}
              </span>
            </span>
            <button
              type="button"
              data-testid="review-cancel-button"
              onClick={onCancelAnalysis}
              className="h-7 px-2.5 rounded-lg bg-white/12 hover:bg-white/22 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Cancel</span>
            </button>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-[width] duration-200 ease-out motion-reduce:transition-none"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      key="review-done"
      data-testid="chess-review-panel"
      className="ui-panel-enter w-full flex flex-col gap-2 min-w-0 pb-[72px] lg:pb-0"
    >
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-rose-950/90 border border-rose-300/70 px-2.5 py-2 flex items-center justify-between gap-2 text-xs text-rose-100"
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
            <span className="truncate">Analysis failed.</span>
          </span>
          <button
            type="button"
            onClick={onRetryAnalysis}
            className="h-7 px-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-xs shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {activeReviewed && (
        <div
          key={activeReviewed.ply}
          data-testid="review-active-move"
          className="ui-fade-enter rounded-xl bg-[#052654]/95 border border-white/15 px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-mono font-bold text-white shrink-0">
              {Math.ceil(activeReviewed.ply / 2)}
              {activeReviewed.color === 'w' ? '.' : '...'} {activeReviewed.san}
            </span>
            <MoveQualityBadgeIcon label={activeReviewed.label} size="sm" />
            <span
              className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${
                LABEL_META[activeReviewed.label].badgeClass
              }`}
            >
              {activeReviewed.label}
            </span>
          </div>
          {activeReviewed.bestMoveSan && activeReviewed.label !== 'Best' && (
            <span className="text-[11px] font-mono text-emerald-300 truncate">
              Best: {activeReviewed.bestMoveSan}
            </span>
          )}
        </div>
      )}

      {/* Per-player summaries (hidden until analysis produces move results) */}
      {hasSummaryCounts && result && (
        <div className="grid grid-cols-2 gap-1.5 min-w-0">
          <PlayerSummaryCard
            name={whiteName}
            color="w"
            summary={result.summary.white}
          />
          <PlayerSummaryCard
            name={blackName}
            color="b"
            summary={result.summary.black}
          />
        </div>
      )}

      {/* Review Move List */}
      <div className="w-full rounded-2xl bg-[#052654]/95 border border-white/15 flex flex-col overflow-hidden min-w-0">
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/10">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-200/80">
            Review
          </span>
          <span className="font-mono text-[11px] font-semibold text-blue-200/65 tabular-nums">
            {activePly} / {totalPlies}
          </span>
        </div>

        <div
          ref={scrollRef}
          className="max-h-[180px] lg:max-h-[210px] overflow-y-auto px-1.5 py-1.5"
        >
          <div className="flex flex-col gap-1">
            {rows.map((row) => (
              <div
                key={row.moveNumber}
                className="grid grid-cols-[1.5rem_1fr_1fr] items-center gap-1 min-w-0"
              >
                <span className="font-mono text-[10px] text-blue-200/60 tabular-nums text-right pr-0.5">
                  {row.moveNumber}.
                </span>
                {renderMoveBtn(row.white)}
                {renderMoveBtn(row.black)}
              </div>
            ))}
          </div>
        </div>
      </div>

      <button
        type="button"
        data-testid="review-exit-button"
        onClick={() => {
          setAutoPlaying(false);
          onExitReview();
        }}
        className="h-9 rounded-xl bg-[#083875]/95 hover:bg-[#0b4ca0] border border-white/25 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 shrink-0" />
        <span>Exit review</span>
      </button>

      {/* Chess.com-style full-width navigation bar: pinned at bottom on mobile, docked on desktop */}
      <nav
        aria-label="Review move controls"
        data-testid="review-nav-bar"
        className="fixed bottom-0 inset-x-0 z-30 bg-[#041d42]/95 backdrop-blur-sm border-t border-white/15 px-2.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] shadow-[0_-8px_24px_rgba(0,0,0,0.45)] lg:static lg:bg-transparent lg:backdrop-blur-none lg:border-t-0 lg:p-0 lg:shadow-none"
      >
        <div className="grid grid-cols-5 gap-2 max-w-[540px] mx-auto lg:max-w-none">
          <button
            type="button"
            data-testid="review-move-first"
            aria-label="First position"
            disabled={!canGoBack}
            onClick={() => jumpManual(0)}
            className="h-12 rounded-xl bg-[#0b3e82] hover:bg-[#1152a8] active:scale-[0.97] disabled:opacity-35 disabled:cursor-not-allowed border border-white/20 text-white shadow-md flex items-center justify-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <SkipBack className="w-5 h-5 fill-current" />
          </button>
          <button
            type="button"
            data-testid="review-move-prev"
            aria-label="Previous move"
            disabled={!canGoBack}
            onClick={() => jumpManual(Math.max(0, activePly - 1))}
            className="h-12 rounded-xl bg-[#0b3e82] hover:bg-[#1152a8] active:scale-[0.97] disabled:opacity-35 disabled:cursor-not-allowed border border-white/20 text-white shadow-md flex items-center justify-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <ChevronLeft className="w-6 h-6" strokeWidth={2.75} />
          </button>
          <button
            type="button"
            data-testid="review-move-autoplay"
            aria-label={autoPlaying ? 'Pause replay' : 'Play moves'}
            disabled={totalPlies === 0}
            onClick={handleToggleAutoPlay}
            className={`h-12 rounded-xl active:scale-[0.97] disabled:opacity-35 disabled:cursor-not-allowed border shadow-md flex items-center justify-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
              autoPlaying
                ? 'bg-amber-400 hover:bg-amber-300 border-amber-200 text-slate-950'
                : 'bg-[#0b3e82] hover:bg-[#1152a8] border-white/20 text-white'
            }`}
          >
            {autoPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current" />
            )}
          </button>
          <button
            type="button"
            data-testid="review-move-next"
            aria-label="Next move"
            disabled={!canGoForward}
            onClick={() => jumpManual(Math.min(totalPlies, activePly + 1))}
            className="h-12 rounded-xl bg-[#0b3e82] hover:bg-[#1152a8] active:scale-[0.97] disabled:opacity-35 disabled:cursor-not-allowed border border-white/20 text-white shadow-md flex items-center justify-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <ChevronRight className="w-6 h-6" strokeWidth={2.75} />
          </button>
          <button
            type="button"
            data-testid="review-move-last"
            aria-label="Latest position"
            disabled={!canGoForward}
            onClick={() => jumpManual(totalPlies)}
            className="h-12 rounded-xl bg-[#0b3e82] hover:bg-[#1152a8] active:scale-[0.97] disabled:opacity-35 disabled:cursor-not-allowed border border-white/20 text-white shadow-md flex items-center justify-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <SkipForward className="w-5 h-5 fill-current" />
          </button>
        </div>
      </nav>
    </div>
  );
}
