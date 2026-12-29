import {
  ArrowLeft,
  BarChart3,
  Bot,
  Check,
  Copy,
  Link2,
  Play,
  RotateCcw,
  Shuffle,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { COLOR_THEME } from '../game/boardGeometry';
import {
  loadLudoDetailedStats,
  resetLudoDetailedStats,
  type LudoDetailedStats,
  type LudoRecentMatch,
} from '../game/ludoDetailedStats';
import { CLOCKWISE_COLORS } from '../game/presets';
import type { AiDifficulty, GameMode, PlayerColor } from '../game/types';
import { buildInviteUrl, generateRoomCode, sanitizeRoomCode } from '../multiplayer/roomTransport';
import {
  createEmptyLudoStats,
  getLudoTotalPlayed,
  loadProfile,
  saveProfile,
  type LudoProfileStats,
  type UserProfile,
} from '../profile/profileStore';
import { notifyStatsUpdated, STATS_MERGED_EVENT, STATS_UPDATED_EVENT } from '../sync/events';
import { PlayPalLogo } from './PlayPalLogo';
import { ProfileButton } from './ProfileButton';
import { SlidingPillGroup } from './SlidingPill';

interface TitleHubProps {
  mode: GameMode;
  onModeChange: (mode: GameMode) => void;
  playerCount: 2 | 3 | 4;
  onPlayerCountChange: (count: 2 | 3 | 4) => void;
  difficulty: AiDifficulty;
  onDifficultyChange: (diff: AiDifficulty) => void;
  preferredColor: PlayerColor;
  onPreferredColorChange: (color: PlayerColor) => void;
  playerName: string;
  onPlayerNameChange: (name: string) => void;
  roomCode: string;
  onRoomCodeChange: (code: string) => void;
  onStartGame: () => void;
  onCreateRoom: (code: string) => void;
  onJoinRoom: (code: string) => void;
  onBackHome: () => void;
  profile: UserProfile | null;
  onOpenProfile: () => void;
}

export function TitleHub({
  mode,
  onModeChange,
  playerCount,
  onPlayerCountChange,
  difficulty,
  onDifficultyChange,
  preferredColor,
  onPreferredColorChange,
  playerName,
  onPlayerNameChange,
  roomCode,
  onRoomCodeChange,
  onStartGame,
  onCreateRoom,
  onJoinRoom,
  onBackHome,
  profile,
  onOpenProfile,
}: TitleHubProps) {
  const [joinInput, setJoinInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [statsTab, setStatsTab] = useState<'ai' | 'online' | 'local'>('ai');
  const [confirmReset, setConfirmReset] = useState(false);
  const [ludoStats, setLudoStats] = useState<LudoProfileStats | null>(
    () => profile?.stats.ludo ?? loadProfile()?.stats.ludo ?? null,
  );
  const [detailedStats, setDetailedStats] = useState<LudoDetailedStats>(() =>
    loadLudoDetailedStats(),
  );

  useEffect(() => {
    setLudoStats(profile?.stats.ludo ?? loadProfile()?.stats.ludo ?? null);
  }, [profile]);

  useEffect(() => {
    const refresh = () => {
      setLudoStats(loadProfile()?.stats.ludo ?? profile?.stats.ludo ?? null);
      setDetailedStats(loadLudoDetailedStats());
    };
    window.addEventListener(STATS_MERGED_EVENT, refresh);
    window.addEventListener(STATS_UPDATED_EVENT, refresh);
    return () => {
      window.removeEventListener(STATS_MERGED_EVENT, refresh);
      window.removeEventListener(STATS_UPDATED_EVENT, refresh);
    };
  }, [profile]);

  useEffect(() => {
    if (!statsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStatsOpen(false);
        setConfirmReset(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [statsOpen]);

  const handleOpenStats = () => {
    setLudoStats(loadProfile()?.stats.ludo ?? profile?.stats.ludo ?? null);
    setDetailedStats(loadLudoDetailedStats());
    setConfirmReset(false);
    setStatsOpen(true);
  };

  const handleConfirmResetStats = () => {
    const emptyDetailed = resetLudoDetailedStats();
    setDetailedStats(emptyDetailed);
    const currentProfile = loadProfile() ?? profile;
    if (currentProfile) {
      const resetProfile: UserProfile = {
        ...currentProfile,
        stats: { ...currentProfile.stats, ludo: createEmptyLudoStats() },
      };
      saveProfile(resetProfile);
      setLudoStats(resetProfile.stats.ludo);
    } else {
      setLudoStats(createEmptyLudoStats());
    }
    notifyStatsUpdated();
    setConfirmReset(false);
  };

  const resolvedLudoStats: LudoProfileStats = ludoStats ?? {
    vsAiPlayed: 0,
    roomPlayed: 0,
    localPlayed: 0,
    wins: 0,
    captures: 0,
    sixesRolled: 0,
  };
  const totalLudoPlayed = getLudoTotalPlayed(resolvedLudoStats);

  const handleCreateNewRoom = () => {
    const code = generateRoomCode(6);
    onRoomCodeChange(code);
  };

  const handleCopyLink = async () => {
    const activeCode = roomCode || generateRoomCode(6);
    if (!roomCode) onRoomCodeChange(activeCode);
    const url = buildInviteUrl(activeCode, playerCount);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-4 py-3 sm:py-5 sm:px-6 lg:px-10">
      {/* Top non-overlapping header row */}
      <nav className="w-full max-w-[1360px] flex items-center justify-between gap-2 shrink-0 z-20 mb-2 sm:mb-3">
        <button
          type="button"
          data-testid="ludo-hub-back-home"
          onClick={onBackHome}
          className="h-10 sm:h-11 px-3 sm:px-3.5 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Home</span>
        </button>

        <div className="flex items-center gap-2 min-w-0 justify-end">
          <button
            type="button"
            data-testid="ludo-hub-stats-btn"
            onClick={handleOpenStats}
            className="h-10 sm:h-11 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-amber-300/60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <BarChart3 className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Stats</span>
          </button>

          {profile && (
            <div className="min-w-0 flex justify-end">
              <ProfileButton profile={profile} onClick={onOpenProfile} />
            </div>
          )}
        </div>
      </nav>

      <div className="w-full flex-1 max-w-[540px] flex flex-col justify-center items-center gap-3 sm:gap-5 ui-screen-enter">
        {/* Centered Top Brand Header */}
        <header className="w-full flex items-center justify-center">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to PlayPal home"
            className="cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 transition-opacity hover:opacity-90 scale-[0.78] sm:scale-100 origin-center"
          >
            <PlayPalLogo size="md" />
          </button>
        </header>

        {/* Centered Match Setup */}
        <div className="flex flex-col gap-4 w-full">
            {/* Launch Panel */}
            <div className="player-card-frame rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
              {/* Mode Tabs */}
              <SlidingPillGroup
                activeKey={mode}
                pillClassName="bg-amber-400 shadow-sm"
                className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
                role="tablist"
                ariaLabel="Game mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'local'}
                  onClick={() => onModeChange('local')}
                  className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'local'
                      ? 'text-slate-950'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>Local</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'computer'}
                  onClick={() => onModeChange('computer')}
                  className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'computer'
                      ? 'text-slate-950'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <Bot className="w-4 h-4 shrink-0" />
                  <span>Vs Computer</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'room'}
                  onClick={() => {
                    onModeChange('room');
                    if (!roomCode) {
                      onRoomCodeChange(generateRoomCode(6));
                    }
                  }}
                  className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'room'
                      ? 'text-slate-950'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <Link2 className="w-4 h-4 shrink-0" />
                  <span>Room</span>
                </button>
              </SlidingPillGroup>

              {/* Player Name & Count Row */}
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
                <div className="flex flex-col gap-1">
                  <label htmlFor="player-name-input" className="text-xs font-medium text-blue-100">
                    Your name
                  </label>
                  <input
                    id="player-name-input"
                    type="text"
                    value={playerName}
                    onChange={(e) => onPlayerNameChange(e.target.value)}
                    placeholder="Enter your name"
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-blue-100">Players</span>
                  <SlidingPillGroup
                    activeKey={playerCount}
                    pillClassName="bg-sky-400 shadow-sm"
                    className="grid grid-cols-3 sm:flex items-center gap-1 p-1 rounded-xl bg-[#052654]"
                    role="radiogroup"
                    ariaLabel="Player count"
                  >
                    {([2, 3, 4] as const).map((count) => (
                      <button
                        key={count}
                        type="button"
                        role="radio"
                        aria-checked={playerCount === count}
                        onClick={() => onPlayerCountChange(count)}
                        className={`relative z-10 w-full sm:w-auto flex items-center justify-center h-11 px-3 rounded-lg text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                          playerCount === count
                            ? 'text-slate-950'
                            : 'text-blue-100 hover:bg-white/10'
                        }`}
                      >
                        {count}P
                      </button>
                    ))}
                  </SlidingPillGroup>
                </div>
              </div>

              {/* Mode-specific controls */}
              <div key={mode} className="ui-panel-enter">
              {mode === 'computer' && (
                <div className="flex flex-col gap-3 pt-1">
                  {/* Preferred token color picker (Vs AI only) */}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-blue-100">Your color</span>
                    <div className="flex items-center gap-2" role="radiogroup" aria-label="Choose your token color">
                      {CLOCKWISE_COLORS.map((color) => {
                        const theme = COLOR_THEME[color];
                        const selected = preferredColor === color;
                        return (
                          <button
                            key={color}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            aria-label={`${theme.label} tokens`}
                            data-testid={`pick-color-${color}`}
                            onClick={() => onPreferredColorChange(color)}
                            className={`w-9 h-9 rounded-full flex items-center justify-center border-2 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                              selected
                                ? 'scale-110 border-white shadow-[0_0_0_2px_rgba(250,204,21,0.95)]'
                                : 'border-white/40 hover:scale-105 opacity-85 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: theme.primary }}
                          >
                            {selected && (
                              <Check
                                className="w-4 h-4 stroke-[3] ui-panel-enter"
                                style={{ color: color === 'yellow' ? '#0f172a' : '#ffffff' }}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-blue-100">AI Difficulty</span>
                    <SlidingPillGroup
                      activeKey={difficulty}
                      pillClassName="bg-emerald-400 shadow-sm"
                      className="flex items-center gap-1 p-1 rounded-xl bg-[#052654]"
                      role="radiogroup"
                      ariaLabel="AI difficulty"
                    >
                      {(['easy', 'medium', 'hard'] as const).map((diff) => (
                        <button
                          key={diff}
                          type="button"
                          role="radio"
                          aria-checked={difficulty === diff}
                          onClick={() => onDifficultyChange(diff)}
                          className={`relative z-10 h-11 px-3 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                            difficulty === diff
                              ? 'text-slate-950'
                              : 'text-blue-100 hover:bg-white/10'
                          }`}
                        >
                          {diff}
                        </button>
                      ))}
                    </SlidingPillGroup>
                  </div>
                </div>
              )}

              {mode === 'local' && (
                <div className="flex items-center gap-2 rounded-xl bg-[#052654] px-3 py-2 text-xs text-blue-100/90 border border-white/15">
                  <Shuffle className="w-4 h-4 text-amber-300 shrink-0" />
                  <span>Token colors are randomized for every player when the match starts.</span>
                </div>
              )}

              {mode === 'room' && (
                <div className="flex flex-col gap-3 rounded-xl bg-[#052654] p-3 border border-white/15">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] text-blue-200/80">Host a new {playerCount}P room</div>
                      <div className="font-mono text-lg font-bold text-amber-300 tracking-widest">
                        {roomCode || '------'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleCreateNewRoom}
                        className="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                      >
                        New
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className="h-9 px-3 rounded-lg bg-sky-400 hover:bg-sky-300 text-xs font-bold text-slate-950 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied ? 'Copied' : 'Copy Link'}
                      </button>
                    </div>
                  </div>
                  <div className="border-t border-white/10 pt-2.5 flex items-center gap-2">
                    <label htmlFor="join-room-input" className="sr-only">
                      Join existing room code
                    </label>
                    <input
                      id="join-room-input"
                      type="text"
                      value={joinInput}
                      onChange={(e) => setJoinInput(sanitizeRoomCode(e.target.value))}
                      placeholder="Have a code? Enter it"
                      maxLength={8}
                      className="flex-1 min-w-0 h-9 rounded-lg bg-[#083066] border border-white/20 px-3 text-xs font-mono text-white uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-300"
                    />
                    <button
                      type="button"
                      data-testid="join-room-code-btn"
                      disabled={sanitizeRoomCode(joinInput).length < 4}
                      onClick={() => onJoinRoom(sanitizeRoomCode(joinInput))}
                      className="h-9 px-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-white/10 disabled:text-blue-200/40 text-xs font-bold text-slate-950 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      Join Room
                    </button>
                  </div>
                </div>
              )}
              </div>

              {/* Primary CTA */}
              <button
                type="button"
                data-start="true"
                onClick={() => {
                  if (mode === 'room') {
                    onCreateRoom(sanitizeRoomCode(roomCode) || generateRoomCode(6));
                  } else {
                    onStartGame();
                  }
                }}
                className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
              >
                {mode === 'room' ? <Users className="w-5 h-5" /> : <Play className="w-5 h-5 fill-current" />}
                <span>
                  {mode === 'room'
                    ? `Open ${playerCount}P Room Lobby`
                    : mode === 'local'
                      ? 'Set Up Players'
                      : 'Play Ludo'}
                </span>
              </button>
            </div>

          <div className="text-xs text-blue-100/80 flex items-center justify-center gap-2 flex-wrap">
            <span>Space to roll</span>
            <span aria-hidden="true">·</span>
            <span>Click pin to move</span>
            <span aria-hidden="true">·</span>
            <span>P to pause</span>
            <span aria-hidden="true">·</span>
            <span>M to mute</span>
          </div>
        </div>
      </div>

      {/* Classic Ludo Stats Modal */}
      {statsOpen && (() => {
        const aiDecided = detailedStats.vsAi.wins + detailedStats.vsAi.losses;
        const aiWinRate = aiDecided > 0 ? Math.round((detailedStats.vsAi.wins / aiDecided) * 100) : 0;
        const onlineDecided = detailedStats.online.wins + detailedStats.online.losses;
        const onlineWinRate = onlineDecided > 0 ? Math.round((detailedStats.online.wins / onlineDecided) * 100) : 0;
        const aiMatches = detailedStats.recentMatches.filter((m) => m.mode === 'computer');
        const onlineMatches = detailedStats.recentMatches.filter((m) => m.mode === 'room');
        const localMatches = detailedStats.recentMatches.filter((m) => m.mode === 'local');
        const hasAnyStats =
          totalLudoPlayed > 0 ||
          detailedStats.recentMatches.length > 0 ||
          resolvedLudoStats.captures > 0 ||
          resolvedLudoStats.sixesRolled > 0;

        const renderRecentList = (matches: LudoRecentMatch[], emptyText: string) => (
          <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-semibold text-blue-100/80">Recent Matches</span>
              <span className="text-[10px] text-blue-200/65 tabular-nums">{matches.length} saved</span>
            </div>
            {matches.length === 0 ? (
              <div className="text-xs text-blue-200/65 text-center py-4">{emptyText}</div>
            ) : (
              <div className="divide-y divide-white/10 text-xs max-h-[210px] overflow-y-auto pr-0.5">
                {matches.slice(0, 12).map((m) => {
                  const badgeStyle = m.won
                    ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
                    : 'text-rose-300 bg-rose-500/15 border-rose-400/35';
                  const placeSuffix = m.place === 1 ? '1st' : m.place === 2 ? '2nd' : m.place === 3 ? '3rd' : '4th';
                  return (
                    <div
                      key={m.id}
                      className="py-2 first:pt-0.5 last:pb-0.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-white truncate">{m.opponentLabel}</span>
                          <span className="px-1.5 py-0.5 rounded bg-[#041d42] border border-white/10 text-[9px] font-semibold text-blue-200/80 shrink-0">
                            {m.playerCount}P
                          </span>
                        </div>
                        <div className="text-[10px] text-blue-200/70 tabular-nums mt-0.5">
                          {placeSuffix} place · {m.captures} cap · {m.sixesRolled} sixes
                        </div>
                      </div>
                      <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${badgeStyle}`}>
                        {m.mode === 'local' ? (m.won ? 'P1 Win' : 'Other') : m.won ? 'Win' : 'Loss'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );

        const renderTableSizes = () => (
          <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
            <div className="text-[11px] font-semibold text-blue-100/80 mb-2">By Table Size</div>
            <div className="grid grid-cols-3 gap-1.5 text-xs tabular-nums">
              {(['2', '3', '4'] as const).map((sz) => {
                const rec = detailedStats.byPlayerCount[sz];
                return (
                  <div
                    key={sz}
                    className="rounded-lg bg-[#041d42] border border-white/10 px-2 py-2 flex flex-col items-center gap-0.5"
                  >
                    <span className="font-semibold text-blue-100">{sz} Players</span>
                    <span className="font-bold text-white">
                      {rec.wins}W / {rec.played}P
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );

        return (
          <div
            className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => {
              setStatsOpen(false);
              setConfirmReset(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Ludo Stats"
              data-testid="ludo-stats-modal"
              className="ui-modal-card player-card-frame w-full max-w-[440px] rounded-2xl p-5 flex flex-col gap-3.5 max-h-[88dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-amber-300 shrink-0" />
                  <h2 className="font-display text-lg font-bold text-white">Ludo Stats</h2>
                </div>
                <button
                  type="button"
                  aria-label="Close stats"
                  onClick={() => {
                    setStatsOpen(false);
                    setConfirmReset(false);
                  }}
                  className="w-8 h-8 rounded-lg bg-[#052654] hover:bg-[#083875] text-blue-100 inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col gap-3" data-testid="ludo-stats-card">
                <SlidingPillGroup
                  activeKey={statsTab}
                  role="tablist"
                  ariaLabel="Ludo stats view"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654]"
                  pillClassName="bg-amber-400 shadow-sm rounded-lg"
                >
                  {(
                    [
                      ['ai', 'Vs Computer'],
                      ['online', 'Online'],
                      ['local', 'Local'],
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

                {statsTab === 'ai' && (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                      <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                        <div className="text-lg font-display font-bold text-white">
                          {detailedStats.vsAi.wins}–{detailedStats.vsAi.losses}
                        </div>
                        <div className="text-[10px] font-medium text-blue-100/70">
                          W–L ({aiWinRate}%)
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                        <div className="text-lg font-display font-bold text-amber-300">
                          {detailedStats.vsAi.currentStreak}
                        </div>
                        <div className="text-[10px] font-medium text-blue-100/70">
                          Streak (Best {detailedStats.vsAi.bestStreak})
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                        <div className="text-lg font-display font-bold text-rose-300">
                          {detailedStats.vsAi.captures}
                        </div>
                        <div className="text-[10px] font-medium text-blue-100/70">Captures</div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-xs">
                      <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                        <div className="font-bold text-white" data-testid="stat-ludo-ai">
                          {Math.max(resolvedLudoStats.vsAiPlayed, detailedStats.vsAi.played)}
                        </div>
                        <div className="text-[10px] text-blue-100/65">Played</div>
                      </div>
                      <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                        <div className="font-bold text-amber-200">{detailedStats.vsAi.sixesRolled}</div>
                        <div className="text-[10px] text-blue-100/65">Sixes</div>
                      </div>
                      <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                        <div className="font-bold text-emerald-300">{detailedStats.vsAi.wins}</div>
                        <div className="text-[10px] text-blue-100/65">Wins</div>
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                      <div className="text-[11px] font-semibold text-blue-100/80 mb-2">
                        Vs Computer by Difficulty
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-xs tabular-nums">
                        {(['easy', 'medium', 'hard'] as const).map((diff) => {
                          const rec = detailedStats.vsAi.byDifficulty[diff];
                          return (
                            <div
                              key={diff}
                              className="rounded-lg bg-[#041d42] border border-white/10 px-2 py-2 flex flex-col items-center gap-0.5"
                            >
                              <span className="font-semibold text-blue-100 capitalize">{diff}</span>
                              <span className="font-bold text-white">
                                <span className="text-emerald-300">{rec.wins}</span>–
                                <span className="text-rose-300">{rec.losses}</span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {renderTableSizes()}

                    <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-blue-100/80 mb-2">
                        <span>Lifetime Totals (All Modes)</span>
                        <span className="text-amber-300 tabular-nums" data-testid="stat-ludo-played">
                          {totalLudoPlayed} Played
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-center tabular-nums text-xs">
                        <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5">
                          <div className="font-bold text-emerald-300" data-testid="stat-ludo-wins">
                            {resolvedLudoStats.wins}
                          </div>
                          <div className="text-[10px] text-blue-100/65">Wins</div>
                        </div>
                        <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5">
                          <div className="font-bold text-rose-300" data-testid="stat-ludo-captures">
                            {resolvedLudoStats.captures}
                          </div>
                          <div className="text-[10px] text-blue-100/65">Captures</div>
                        </div>
                        <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5">
                          <div className="font-bold text-amber-300" data-testid="stat-ludo-sixes">
                            {resolvedLudoStats.sixesRolled}
                          </div>
                          <div className="text-[10px] text-blue-100/65">Sixes</div>
                        </div>
                      </div>
                    </div>

                    {renderRecentList(aiMatches, 'No Vs Computer matches recorded yet.')}
                  </div>
                )}

                {statsTab === 'online' && (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                      <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                        <div className="text-lg font-display font-bold text-white">
                          {detailedStats.online.wins}–{detailedStats.online.losses}
                        </div>
                        <div className="text-[10px] font-medium text-blue-100/70">
                          W–L ({onlineWinRate}%)
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                        <div className="text-lg font-display font-bold text-amber-300">
                          {detailedStats.online.currentStreak}
                        </div>
                        <div className="text-[10px] font-medium text-blue-100/70">
                          Streak (Best {detailedStats.online.bestStreak})
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                        <div className="text-lg font-display font-bold text-rose-300">
                          {detailedStats.online.captures}
                        </div>
                        <div className="text-[10px] font-medium text-blue-100/70">Captures</div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-xs">
                      <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                        <div className="font-bold text-white" data-testid="stat-ludo-room">
                          {Math.max(resolvedLudoStats.roomPlayed, detailedStats.online.played)}
                        </div>
                        <div className="text-[10px] text-blue-100/65">Played</div>
                      </div>
                      <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                        <div className="font-bold text-amber-200">{detailedStats.online.sixesRolled}</div>
                        <div className="text-[10px] text-blue-100/65">Sixes</div>
                      </div>
                      <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                        <div className="font-bold text-emerald-300">{detailedStats.online.wins}</div>
                        <div className="text-[10px] text-blue-100/65">Wins</div>
                      </div>
                    </div>

                    {renderTableSizes()}
                    {renderRecentList(onlineMatches, 'No online room matches recorded yet.')}
                  </div>
                )}

                {statsTab === 'local' && (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                      <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                        <div className="text-lg font-display font-bold text-white" data-testid="stat-ludo-local">
                          {Math.max(resolvedLudoStats.localPlayed, detailedStats.local.played)}
                        </div>
                        <div className="text-[10px] font-medium text-blue-100/70">Played</div>
                      </div>
                      <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                        <div className="text-lg font-display font-bold text-emerald-300">
                          {detailedStats.local.p1Wins}
                        </div>
                        <div className="text-[10px] font-medium text-blue-100/70">P1 Wins</div>
                      </div>
                      <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                        <div className="text-lg font-display font-bold text-sky-200">
                          {detailedStats.local.otherWins}
                        </div>
                        <div className="text-[10px] font-medium text-blue-100/70">Other Wins</div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-center tabular-nums text-xs">
                      <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                        <div className="font-bold text-rose-300">{detailedStats.local.captures}</div>
                        <div className="text-[10px] text-blue-100/65">Captures</div>
                      </div>
                      <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                        <div className="font-bold text-amber-200">{detailedStats.local.sixesRolled}</div>
                        <div className="text-[10px] text-blue-100/65">Sixes</div>
                      </div>
                    </div>

                    {renderRecentList(localMatches, 'No local pass-and-play matches recorded yet.')}
                  </div>
                )}

                {confirmReset ? (
                  <div className="rounded-xl bg-rose-950/60 border border-rose-400/50 p-3 flex flex-col gap-2">
                    <p className="text-xs text-rose-100 text-center">
                      Reset all saved Ludo stats? This cannot be undone.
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
                        onClick={handleConfirmResetStats}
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
            </div>
          </div>
        );
      })()}
    </div>
  );
}
