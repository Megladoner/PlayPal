import { ArrowLeft, BarChart3, ChevronRight, History, Play, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { SlidingPillGroup } from '../components/SlidingPill';
import { STATS_MERGED_EVENT, STATS_UPDATED_EVENT } from '../sync/events';
import {
  emptyFlappyOnlineDetails,
  FLAPPY_MAX_REPLAYS,
  FLAPPY_MIN_REPLAY_SCORE,
  FLAPPY_ONLINE_MODE_IDS,
  formatFlappyBirdLabel,
  formatFlappyDateGroup,
  formatFlappyDuration,
  formatFlappyMedalLabel,
  formatFlappySkyLabel,
  formatFlappyTime,
  getDisplayFlappyReplays,
  getTotalMedalCount,
  loadFlappyStats,
  resetFlappyStats,
  type FlappyOnlineModeId,
  type FlappyStatsStore,
  type SavedFlappyRun,
} from './flappyStats';

const ONLINE_MODE_LABELS: Record<FlappyOnlineModeId, string> = {
  standard: 'Standard',
  last_bird: 'Last Bird',
  time_attack: 'Time Attack',
  squeeze: 'Squeeze',
  turbo: 'Turbo',
  surprise: 'Surprise',
};

interface FlappyStatsModalProps {
  onClose: () => void;
  onOpenSavedFlappyRun?: (run: SavedFlappyRun) => void;
}

export function FlappyStatsModal({ onClose, onOpenSavedFlappyRun }: FlappyStatsModalProps) {
  const [flappyStats, setFlappyStats] = useState<FlappyStatsStore>(() => loadFlappyStats());
  const [showReplays, setShowReplays] = useState(false);
  const [statsTab, setStatsTab] = useState<'practice' | 'online' | 'records'>('practice');
  const [confirmReset, setConfirmReset] = useState(false);

  const handleConfirmReset = () => {
    setFlappyStats(resetFlappyStats());
    setConfirmReset(false);
  };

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
  const onlineDetails = flappyStats.onlineDetails ?? emptyFlappyOnlineDetails();
  const avgPipes =
    flappyStats.totals.totalRuns > 0
      ? Math.round(flappyStats.totals.totalPipes / flappyStats.totals.totalRuns)
      : 0;
  const onlineDecided = flappyStats.totals.onlineWins + onlineDetails.losses;
  const onlineWinRate =
    onlineDecided > 0 ? Math.round((flappyStats.totals.onlineWins / onlineDecided) * 100) : 0;
  const hasAnyStats =
    flappyStats.totals.totalRuns > 0 ||
    flappyStats.totals.onlineRuns > 0 ||
    flappyDisplayReplays.length > 0;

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
        className="ui-modal-card player-card-frame w-full max-w-[440px] rounded-2xl p-5 flex flex-col gap-3.5 max-h-[88dvh] overflow-y-auto"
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
          <div className="flex flex-col gap-3" data-testid="flappy-stats-card">
            <SlidingPillGroup
              activeKey={statsTab}
              role="tablist"
              ariaLabel="Flappy Bird stats view"
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654]"
              pillClassName="bg-amber-400 shadow-sm rounded-lg"
            >
              {(
                [
                  ['practice', 'Practice'],
                  ['online', 'Online'],
                  ['records', 'Records'],
                ] as const
              ).map(([tab, label]) => {
                const active = statsTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatsTab(tab)}
                    className={`relative z-10 h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      active ? 'text-[#052654]' : 'text-blue-100/80 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </SlidingPillGroup>

            {statsTab === 'practice' && (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-white" data-testid="stat-flappy-classic">
                      {flappyStats.totals.classicRuns}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Classic Runs</div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-sky-200" data-testid="stat-flappy-custom">
                      {flappyStats.totals.customRuns}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Custom Runs</div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-amber-300" data-testid="stat-flappy-best-classic">
                      {flappyStats.totals.bestClassicScore}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Best Classic</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-xs">
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-white" data-testid="stat-flappy-runs">
                      {flappyStats.totals.totalRuns}
                    </div>
                    <div className="text-[10px] text-blue-100/65">Runs ({FLAPPY_MIN_REPLAY_SCORE}+)</div>
                  </div>
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-emerald-300" data-testid="stat-flappy-pipes">
                      {flappyStats.totals.totalPipes}
                    </div>
                    <div className="text-[10px] text-blue-100/65">Total Pipes</div>
                  </div>
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-sky-200">{avgPipes}</div>
                    <div className="text-[10px] text-blue-100/65">Avg Pipes</div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-blue-100/80 mb-2">
                    <span>Medals Earned</span>
                    <span className="text-amber-300 tabular-nums" data-testid="stat-flappy-medals">
                      {flappyTotalMedals} Total
                    </span>
                  </div>
                  <div
                    className="grid grid-cols-4 gap-1.5 text-center tabular-nums text-xs"
                    data-testid="stat-flappy-medal-breakdown"
                  >
                    <div className="rounded-lg bg-[#041d42] border border-white/10 py-2 px-1">
                      <div className="font-bold text-orange-300">{flappyStats.totals.medals.bronze}</div>
                      <div className="text-[9px] text-blue-100/65">Bronze</div>
                    </div>
                    <div className="rounded-lg bg-[#041d42] border border-white/10 py-2 px-1">
                      <div className="font-bold text-slate-200">{flappyStats.totals.medals.silver}</div>
                      <div className="text-[9px] text-blue-100/65">Silver</div>
                    </div>
                    <div className="rounded-lg bg-[#041d42] border border-white/10 py-2 px-1">
                      <div className="font-bold text-amber-300">{flappyStats.totals.medals.gold}</div>
                      <div className="text-[9px] text-blue-100/65">Gold</div>
                    </div>
                    <div className="rounded-lg bg-[#041d42] border border-white/10 py-2 px-1">
                      <div className="font-bold text-cyan-200">{flappyStats.totals.medals.platinum}</div>
                      <div className="text-[9px] text-blue-100/65">Platinum</div>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[11px] font-semibold text-blue-100/80">Recent Runs</span>
                    <span className="text-[10px] text-blue-200/65 tabular-nums">
                      {flappyDisplayReplays.length} saved
                    </span>
                  </div>
                  {flappyDisplayReplays.length === 0 ? (
                    <div className="text-xs text-blue-200/65 text-center py-4">
                      Score {FLAPPY_MIN_REPLAY_SCORE}+ to save runs &amp; replays.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/10 text-xs max-h-[190px] overflow-y-auto pr-0.5">
                      {flappyDisplayReplays.slice(0, 10).map((run) => {
                        const isClickable = Boolean(onOpenSavedFlappyRun);
                        const medalLabel = formatFlappyMedalLabel(run.medal);
                        return (
                          <button
                            key={run.id}
                            type="button"
                            disabled={!isClickable}
                            onClick={() => {
                              onClose();
                              onOpenSavedFlappyRun?.(run);
                            }}
                            className="w-full py-2 first:pt-0.5 last:pb-0.5 flex items-center justify-between gap-2 text-left hover:bg-white/5 disabled:hover:bg-transparent rounded-md px-1 -mx-1 cursor-pointer disabled:cursor-default"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-white tabular-nums">Score {run.score}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                                    run.isFair
                                      ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
                                      : 'text-sky-200 bg-sky-500/15 border-sky-400/35'
                                  }`}
                                >
                                  {run.isFair ? 'Classic' : 'Custom'}
                                </span>
                                {medalLabel && (
                                  <span className="text-[9px] font-semibold text-amber-300">{medalLabel}</span>
                                )}
                              </div>
                              <div className="text-[10px] text-blue-200/70 tabular-nums mt-0.5">
                                {formatFlappyBirdLabel(run.birdColor)} · {formatFlappySkyLabel(run.skyTheme)} · {formatFlappyDuration(run.durationMs)}
                              </div>
                            </div>
                            {isClickable && <ChevronRight className="w-3.5 h-3.5 text-blue-200/60 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {statsTab === 'online' && (
              <div className="flex flex-col gap-3" data-testid="stat-flappy-online">
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-white" data-testid="stat-flappy-online-wins">
                      {flappyStats.totals.onlineWins}–{onlineDetails.losses}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">
                      W–L ({onlineWinRate}%)
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-amber-300">
                      {onlineDetails.currentStreak}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">
                      Streak (Best {onlineDetails.bestStreak})
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-sky-200" data-testid="stat-flappy-online-best">
                      {flappyStats.totals.bestOnlineScore}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Best Online</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-xs">
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-white" data-testid="stat-flappy-online-runs">
                      {flappyStats.totals.onlineRuns}
                    </div>
                    <div className="text-[10px] text-blue-100/65">Matches</div>
                  </div>
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-amber-200">{onlineDetails.ties}</div>
                    <div className="text-[10px] text-blue-100/65">Ties</div>
                  </div>
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-emerald-300">{flappyStats.totals.onlineWins}</div>
                    <div className="text-[10px] text-blue-100/65">1st Places</div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                  <div className="text-[11px] font-semibold text-blue-100/80 mb-2">
                    Online by Mode
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
                    {FLAPPY_ONLINE_MODE_IDS.map((modeId) => {
                      const rec = onlineDetails.byMode[modeId];
                      return (
                        <div
                          key={modeId}
                          className="rounded-lg bg-[#041d42] border border-white/10 px-2.5 py-1.5 flex items-center justify-between gap-2"
                        >
                          <span className="font-semibold text-blue-100 truncate">
                            {ONLINE_MODE_LABELS[modeId]}
                          </span>
                          <span className="font-bold text-white shrink-0">
                            <span className="text-emerald-300">{rec.wins}W</span>
                            <span className="text-blue-200/60"> / {rec.played}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[11px] font-semibold text-blue-100/80">
                      Recent Online Matches
                    </span>
                    <span className="text-[10px] text-blue-200/65 tabular-nums">
                      {onlineDetails.recentMatches.length} saved
                    </span>
                  </div>
                  {onlineDetails.recentMatches.length === 0 ? (
                    <div className="text-xs text-blue-200/65 text-center py-4">
                      No online Flappy races recorded yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/10 text-xs max-h-[190px] overflow-y-auto pr-0.5">
                      {onlineDetails.recentMatches.slice(0, 12).map((m) => {
                        const badgeClass = m.won
                          ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
                          : m.tied
                            ? 'text-amber-300 bg-amber-500/15 border-amber-400/35'
                            : 'text-rose-300 bg-rose-500/15 border-rose-400/35';
                        return (
                          <div
                            key={m.id}
                            className="py-2 first:pt-0.5 last:pb-0.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-white truncate">
                                  {ONLINE_MODE_LABELS[m.mode]}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-[#041d42] border border-white/10 text-[9px] font-semibold text-blue-200/80 uppercase">
                                  {m.kind}
                                </span>
                              </div>
                              <div className="text-[10px] text-blue-200/70 tabular-nums mt-0.5">
                                Score {m.score} · #{m.place} of {m.totalPlayers}
                              </div>
                            </div>
                            <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${badgeClass}`}>
                              {m.won ? 'Win' : m.tied ? 'Tie' : `#${m.place}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {statsTab === 'records' && (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-amber-300">
                      {flappyStats.totals.bestClassicScore}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Best Classic</div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-sky-200">
                      {flappyStats.totals.bestCustomScore}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Best Custom</div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-emerald-300">
                      {flappyStats.totals.bestOnlineScore}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Best Online</div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                  <div className="text-[11px] font-semibold text-blue-100/80 mb-2">
                    Run Breakdown
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-center tabular-nums text-xs">
                    <div className="rounded-lg bg-[#041d42] border border-white/10 py-2">
                      <div className="font-bold text-white">{flappyStats.totals.classicRuns}</div>
                      <div className="text-[10px] text-blue-100/65">Classic</div>
                    </div>
                    <div className="rounded-lg bg-[#041d42] border border-white/10 py-2">
                      <div className="font-bold text-white">{flappyStats.totals.customRuns}</div>
                      <div className="text-[10px] text-blue-100/65">Custom</div>
                    </div>
                    <div className="rounded-lg bg-[#041d42] border border-white/10 py-2">
                      <div className="font-bold text-white">{flappyStats.totals.onlineRuns}</div>
                      <div className="text-[10px] text-blue-100/65">Online</div>
                    </div>
                  </div>
                </div>

                {flappyStats.bestClassicReplay && onOpenSavedFlappyRun && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSavedFlappyRun(flappyStats.bestClassicReplay!);
                    }}
                    className="w-full rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/45 px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-amber-200">
                        Watch Best Classic Run (Score {flappyStats.bestClassicReplay.score})
                      </div>
                      <div className="text-[10px] text-blue-100/75 tabular-nums">
                        {formatFlappyBirdLabel(flappyStats.bestClassicReplay.birdColor)} · {formatFlappySkyLabel(flappyStats.bestClassicReplay.skyTheme)} · {formatFlappyDuration(flappyStats.bestClassicReplay.durationMs)}
                      </div>
                    </div>
                    <Play className="w-4 h-4 text-amber-300 shrink-0" />
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              data-testid="flappy-replays-button"
              onClick={() => setShowReplays(true)}
              className="w-full h-10 px-3 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/15 flex items-center justify-between gap-2 text-xs font-semibold text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <History className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>All Replays</span>
              </span>
              <span className="inline-flex items-center gap-1 text-blue-200/85 tabular-nums shrink-0">
                <span>{flappyDisplayReplays.length}</span>
                <ChevronRight className="w-4 h-4 text-blue-200/70" />
              </span>
            </button>

            {confirmReset ? (
              <div className="rounded-xl bg-rose-950/60 border border-rose-400/50 p-3 flex flex-col gap-2">
                <p className="text-xs text-rose-100 text-center">
                  Reset all saved Flappy Bird stats and replays? This cannot be undone.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="h-9 rounded-lg bg-[#052654] border border-white/20 text-xs font-semibold text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmReset}
                    className="h-9 rounded-lg bg-rose-500 hover:bg-rose-400 text-xs font-bold text-white cursor-pointer"
                  >
                    Reset Stats
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={!hasAnyStats}
                onClick={() => setConfirmReset(true)}
                className="w-full h-10 rounded-xl bg-[#052654] hover:bg-[#083875] disabled:opacity-40 disabled:cursor-not-allowed border border-white/20 text-xs font-semibold text-blue-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Stats</span>
              </button>
            )}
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
