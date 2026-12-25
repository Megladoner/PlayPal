import { ArrowLeft, BarChart3, ChevronRight, History, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { STATS_MERGED_EVENT, STATS_UPDATED_EVENT } from '../sync/events';
import {
  FLAPPY_MAX_REPLAYS,
  FLAPPY_MIN_REPLAY_SCORE,
  formatFlappyBirdLabel,
  formatFlappyDateGroup,
  formatFlappyDuration,
  formatFlappyMedalLabel,
  formatFlappySkyLabel,
  formatFlappyTime,
  getDisplayFlappyReplays,
  getTotalMedalCount,
  loadFlappyStats,
  type FlappyStatsStore,
  type SavedFlappyRun,
} from './flappyStats';

interface FlappyStatsModalProps {
  onClose: () => void;
  onOpenSavedFlappyRun?: (run: SavedFlappyRun) => void;
}

export function FlappyStatsModal({ onClose, onOpenSavedFlappyRun }: FlappyStatsModalProps) {
  const [flappyStats, setFlappyStats] = useState<FlappyStatsStore>(() => loadFlappyStats());
  const [showReplays, setShowReplays] = useState(false);

  useEffect(() => {
    const refresh = () => setFlappyStats(loadFlappyStats());
    window.addEventListener(STATS_MERGED_EVENT, refresh);
    window.addEventListener(STATS_UPDATED_EVENT, refresh);
    return () => {
      window.removeEventListener(STATS_MERGED_EVENT, refresh);
      window.removeEventListener(STATS_UPDATED_EVENT, refresh);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const flappyDisplayReplays = useMemo(
    () => getDisplayFlappyReplays(flappyStats),
    [flappyStats],
  );

  const flappyReplayGroups = useMemo(() => {
    const groups: { label: string; runs: SavedFlappyRun[] }[] = [];
    const nowMs = Date.now();
    for (const run of flappyDisplayReplays) {
      const label = formatFlappyDateGroup(run.playedAt, nowMs);
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.runs.push(run);
      } else {
        groups.push({ label, runs: [run] });
      }
    }
    return groups;
  }, [flappyDisplayReplays]);

  const flappyTotalMedals = getTotalMedalCount(flappyStats.totals.medals);

  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={showReplays ? 'Flappy Replays' : 'Flappy Bird Stats'}
        data-testid="flappy-stats-modal"
        className="ui-modal-card player-card-frame w-full max-w-[420px] rounded-2xl p-5 flex flex-col gap-3.5 max-h-[88dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 min-w-0">
            {showReplays ? (
              <button
                type="button"
                data-testid="flappy-replays-back"
                aria-label="Back to stats"
                onClick={() => setShowReplays(false)}
                className="w-8 h-8 rounded-lg bg-[#052654] hover:bg-[#083875] border border-white/15 text-blue-100 inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <BarChart3 className="w-5 h-5 text-amber-300 shrink-0" />
            )}
            <h2 className="font-display text-lg font-bold text-white truncate">
              {showReplays ? 'Flappy Replays' : 'Flappy Bird Stats'}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close stats"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-[#052654] hover:bg-[#083875] text-blue-100 inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!showReplays ? (
          <div
            className="rounded-2xl bg-[#052654] border border-amber-400/50 p-4 flex flex-col gap-3"
            data-testid="flappy-stats-card"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-display text-base font-bold text-white">Lifetime Totals</div>
              <div className="text-xs font-bold text-amber-300 tabular-nums" data-testid="stat-flappy-runs">
                {flappyStats.totals.totalRuns} {flappyStats.totals.totalRuns === 1 ? 'Run' : 'Runs'}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-flappy-classic">
                  {flappyStats.totals.classicRuns}
                </div>
                <div className="text-[11px] font-medium text-blue-200/85">Classic</div>
              </div>
              <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-flappy-custom">
                  {flappyStats.totals.customRuns}
                </div>
                <div className="text-[11px] font-medium text-blue-200/85">Custom</div>
              </div>
              <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                <div className="font-display text-xl font-bold text-amber-300 tabular-nums" data-testid="stat-flappy-best-classic">
                  {flappyStats.totals.bestClassicScore}
                </div>
                <div className="text-[11px] font-medium text-blue-200/85">Best Classic</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/10 text-center">
              <div>
                <div className="text-sm font-bold text-emerald-300 tabular-nums" data-testid="stat-flappy-pipes">
                  {flappyStats.totals.totalPipes}
                </div>
                <div className="text-[10px] text-blue-200/80">Total Pipes</div>
              </div>
              <div>
                <div className="text-sm font-bold text-amber-300 tabular-nums" data-testid="stat-flappy-medals">
                  {flappyTotalMedals}
                </div>
                <div className="text-[10px] text-blue-200/80">Medals</div>
              </div>
            </div>

            <div
              className="grid grid-cols-4 gap-1.5 pt-1 border-t border-white/10 text-center text-[10px] tabular-nums"
              data-testid="stat-flappy-medal-breakdown"
            >
              <div className="rounded-lg bg-[#083875]/70 px-1 py-1">
                <span className="font-bold text-orange-300">
                  {flappyStats.totals.medals.bronze}
                </span>
                <div className="text-[9px] text-blue-200/75 leading-tight">Bronze</div>
              </div>
              <div className="rounded-lg bg-[#083875]/70 px-1 py-1">
                <span className="font-bold text-slate-200">
                  {flappyStats.totals.medals.silver}
                </span>
                <div className="text-[9px] text-blue-200/75 leading-tight">Silver</div>
              </div>
              <div className="rounded-lg bg-[#083875]/70 px-1 py-1">
                <span className="font-bold text-amber-300">
                  {flappyStats.totals.medals.gold}
                </span>
                <div className="text-[9px] text-blue-200/75 leading-tight">Gold</div>
              </div>
              <div className="rounded-lg bg-[#083875]/70 px-1 py-1">
                <span className="font-bold text-cyan-200">
                  {flappyStats.totals.medals.platinum}
                </span>
                <div className="text-[9px] text-blue-200/75 leading-tight">Platinum</div>
              </div>
            </div>

            <div
              className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10 text-center"
              data-testid="stat-flappy-online"
            >
              {(
                [
                  ['Online runs', flappyStats.totals.onlineRuns, 'runs'],
                  ['Online wins', flappyStats.totals.onlineWins, 'wins'],
                  ['Best online', flappyStats.totals.bestOnlineScore, 'best'],
                ] as const
              ).map(([label, value, id]) => (
                <div key={id}>
                  <div className="text-sm font-bold text-sky-200 tabular-nums" data-testid={`stat-flappy-online-${id}`}>
                    {value}
                  </div>
                  <div className="text-[10px] text-blue-200/80">{label}</div>
                </div>
              ))}
            </div>

            <button
              type="button"
              data-testid="flappy-replays-button"
              onClick={() => setShowReplays(true)}
              className="w-full h-9 px-3 rounded-xl bg-[#083875] hover:bg-[#0b4ca0] border border-white/15 flex items-center justify-between gap-2 text-xs font-semibold text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <History className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>Replays</span>
              </span>
              <span className="inline-flex items-center gap-1 text-blue-200/85 tabular-nums shrink-0">
                <span>{flappyDisplayReplays.length}</span>
                <ChevronRight className="w-4 h-4 text-blue-200/70" />
              </span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 ui-slide-left" data-testid="flappy-replays-section">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="text-xs font-medium text-blue-200/80">
                Scores {FLAPPY_MIN_REPLAY_SCORE}+ saved · newest first (max {FLAPPY_MAX_REPLAYS})
              </div>
              <div className="text-xs font-bold text-amber-300 tabular-nums shrink-0">
                {flappyDisplayReplays.length} Saved
              </div>
            </div>

            {flappyReplayGroups.length === 0 ? (
              <div className="rounded-2xl bg-[#052654] border border-white/15 px-4 py-8 text-center text-xs text-blue-200/75">
                No replays saved yet. Score {FLAPPY_MIN_REPLAY_SCORE} or more to store a replay.
              </div>
            ) : (
              <div className="flex flex-col gap-3" data-testid="flappy-recent-runs">
                {flappyReplayGroups.map((group) => (
                  <div key={group.label} className="flex flex-col gap-1.5">
                    <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-amber-300/90">
                      {group.label}
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {group.runs.map((run) => {
                        const isBestClassic = flappyStats.bestClassicReplay?.id === run.id;
                        const medalLabel = formatFlappyMedalLabel(run.medal);
                        const medalClass =
                          run.medal === 'platinum'
                            ? 'text-cyan-200 bg-cyan-500/15 border-cyan-300/35'
                            : run.medal === 'gold'
                              ? 'text-amber-300 bg-amber-500/15 border-amber-400/35'
                              : run.medal === 'silver'
                                ? 'text-slate-200 bg-slate-400/15 border-slate-300/35'
                                : 'text-orange-300 bg-orange-500/15 border-orange-400/35';
                        const isClickable = Boolean(onOpenSavedFlappyRun);
                        return (
                          <button
                            key={run.id}
                            type="button"
                            disabled={!isClickable}
                            onClick={() => {
                              onClose();
                              onOpenSavedFlappyRun?.(run);
                            }}
                            data-testid={`flappy-recent-run-${run.id}`}
                            className="w-full rounded-2xl bg-[#052654] hover:bg-[#083875] disabled:hover:bg-[#052654] border border-white/15 px-3 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                          >
                            <div className="min-w-0 flex-1 flex flex-col gap-1">
                              <div className="flex items-center justify-between gap-2 min-w-0">
                                <span className="text-sm font-bold text-white tabular-nums truncate">
                                  Score {run.score}
                                </span>
                                <span className="flex items-center gap-1 shrink-0">
                                  {isBestClassic && (
                                    <span className="px-1.5 py-0.5 rounded-md border text-[10px] font-bold text-amber-200 bg-amber-500/20 border-amber-300/45">
                                      Best
                                    </span>
                                  )}
                                  <span
                                    className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${
                                      run.isFair
                                        ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
                                        : 'text-sky-200 bg-sky-500/15 border-sky-400/35'
                                    }`}
                                  >
                                    {run.isFair ? 'Classic' : 'Custom'}
                                  </span>
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-blue-200/85">
                                <span className="font-semibold text-sky-200">
                                  {formatFlappyBirdLabel(run.birdColor)} · {formatFlappySkyLabel(run.skyTheme)}
                                </span>
                                {medalLabel && (
                                  <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none ${medalClass}`}>
                                    {medalLabel}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-blue-200/70 tabular-nums">
                                <span>{formatFlappyTime(run.playedAt)}</span>
                                <span>· {formatFlappyDuration(run.durationMs)}</span>
                              </div>
                            </div>
                            {isClickable && (
                              <ChevronRight className="w-4 h-4 text-blue-200/70 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
