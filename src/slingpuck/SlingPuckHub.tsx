import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Bot,
  ChevronDown,
  Link2,
  Play,
  RotateCcw,
  Users,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import { SlidingPillGroup } from '../components/SlidingPill';
import type { UserProfile } from '../profile/profileStore';
import {
  generateSlingPuckRoomCode,
  sanitizeSlingPuckRoomCode,
} from './onlineProtocol';
import {
  loadSlingPuckStats,
  resetSlingPuckStats,
  type SlingPuckStatsStore,
} from './slingPuckStats';
import { SlingPuckThemePicker } from './SlingPuckThemePicker';
import {
  SLINGPUCK_AI_LEVELS,
  type SlingPuckAiDifficulty,
  type SlingPuckConfig,
  type SlingPuckGameMode,
  type SlingPuckThemeId,
} from './slingPuckTypes';

interface SlingPuckHubProps {
  profile: UserProfile | null;
  initialGameMode?: SlingPuckGameMode;
  initialP1Name: string;
  initialP2Name: string;
  initialAiDifficulty?: SlingPuckAiDifficulty;
  initialOnlineRoomCode?: string;
  onlineError?: string | null;
  themeId: SlingPuckThemeId;
  onChangeTheme: (themeId: SlingPuckThemeId) => void;
  onStartGame: (config: SlingPuckConfig) => void;
  onCreateOnlineRoom?: (playerName: string, roomCode: string) => void;
  onJoinOnlineRoom?: (playerName: string, roomCode: string) => void;
  onBackHome: () => void;
  onOpenProfile?: () => void;
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  if (totalSec < 60) {
    return `${totalSec.toFixed(1)}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function SlingPuckHub({
  profile,
  initialGameMode = 'local',
  initialP1Name,
  initialP2Name,
  initialAiDifficulty = 'casual',
  initialOnlineRoomCode = '',
  onlineError = null,
  themeId,
  onChangeTheme,
  onStartGame,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onBackHome,
  onOpenProfile,
}: SlingPuckHubProps) {
  const [gameMode, setGameMode] = useState<SlingPuckGameMode>(
    initialOnlineRoomCode ? 'online' : initialGameMode,
  );
  const [p1Name, setP1Name] = useState(initialP1Name);
  const [p2Name, setP2Name] = useState(initialP2Name);
  const [aiDifficulty, setAiDifficulty] = useState<SlingPuckAiDifficulty>(initialAiDifficulty);
  const [onlineAction, setOnlineAction] = useState<'create' | 'join'>(
    initialOnlineRoomCode ? 'join' : 'create',
  );
  const [joinCode, setJoinCode] = useState(initialOnlineRoomCode);
  const [joinCodeError, setJoinCodeError] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  const [statsOpen, setStatsOpen] = useState(false);
  const [statsTab, setStatsTab] = useState<'ai' | 'online' | 'local'>('ai');
  const [stats, setStats] = useState<SlingPuckStatsStore>(() => loadSlingPuckStats());
  const [confirmReset, setConfirmReset] = useState(false);

  const selectedLevel =
    SLINGPUCK_AI_LEVELS.find((l) => l.id === aiDifficulty) ?? SLINGPUCK_AI_LEVELS[1];

  const handleOpenStats = () => {
    setStats(loadSlingPuckStats());
    setConfirmReset(false);
    setStatsOpen(true);
  };

  const handleConfirmResetStats = () => {
    const empty = resetSlingPuckStats();
    setStats(empty);
    setConfirmReset(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const resolvedP1 =
      p1Name.trim().slice(0, 18) || profile?.name.trim().slice(0, 18) || 'Player 1';

    if (gameMode === 'online') {
      if (onlineAction === 'create') {
        setJoinCodeError(null);
        const code = generateSlingPuckRoomCode(6);
        onCreateOnlineRoom?.(resolvedP1, code);
        return;
      }
      const cleanCode = sanitizeSlingPuckRoomCode(joinCode);
      if (!cleanCode) {
        setJoinCodeError('Enter a valid 4–12 character room code.');
        return;
      }
      setJoinCodeError(null);
      onJoinOnlineRoom?.(resolvedP1, cleanCode);
      return;
    }

    if (gameMode === 'ai') {
      onStartGame({
        mode: 'ai',
        aiDifficulty,
        p1Name: resolvedP1,
        p2Name: `AI (${selectedLevel.label})`,
      });
      return;
    }

    const resolvedP2 = p2Name.trim().slice(0, 18) || 'Player 2';
    onStartGame({
      mode: 'local',
      p1Name: resolvedP1,
      p2Name: resolvedP2,
    });
  };

  const winRate =
    stats.played > 0 ? Math.round((stats.wins / stats.played) * 100) : 0;
  const onlineWinRate =
    stats.online.played > 0
      ? Math.round((stats.online.wins / stats.online.played) * 100)
      : 0;

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-4 py-3 sm:py-5 sm:px-6 lg:px-10 overflow-x-hidden">
      {/* Top non-overlapping header row */}
      <nav className="w-full max-w-[1360px] flex items-center justify-between gap-2 shrink-0 z-20 mb-2 sm:mb-3">
        <button
          type="button"
          data-testid="slingpuck-hub-back-home"
          onClick={onBackHome}
          className="min-h-[44px] h-11 px-3 sm:px-3.5 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Home</span>
        </button>

        <div className="flex items-center gap-2 min-w-0 justify-end">
          <button
            type="button"
            data-testid="slingpuck-hub-stats-btn"
            onClick={handleOpenStats}
            className="min-h-[44px] h-11 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-amber-300/60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <BarChart3 className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Stats</span>
          </button>

          {onOpenProfile && profile && (
            <div className="min-w-0 flex justify-end">
              <ProfileButton profile={profile} onClick={onOpenProfile} />
            </div>
          )}
        </div>
      </nav>

      <div className="w-full flex-1 max-w-[540px] flex flex-col justify-center items-center gap-3 sm:gap-5 ui-screen-enter">
        {/* Centered Top Brand Header */}
        <header className="w-full flex flex-col items-center gap-0.5 sm:gap-1">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to PlayPal home"
            className="cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 transition-opacity hover:opacity-90 scale-[0.78] sm:scale-100 origin-center"
          >
            <PlayPalLogo size="md" />
          </button>
          <span className="font-display text-xs sm:text-sm font-semibold tracking-wide text-amber-300">
            Sling Puck
          </span>
        </header>

        {/* Match Setup Card */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full">
          <div className="player-card-frame rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
            {/* Mode Tabs: Local, Vs AI, and Online 1v1 */}
            <SlidingPillGroup
              activeKey={gameMode}
              pillClassName="bg-amber-400 shadow-sm"
              className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
              role="tablist"
              ariaLabel="Sling Puck game mode"
            >
              <button
                type="button"
                role="tab"
                data-testid="slingpuck-tab-local"
                aria-selected={gameMode === 'local'}
                onClick={() => setGameMode('local')}
                className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] px-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                  gameMode === 'local'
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
                data-testid="slingpuck-tab-ai"
                aria-selected={gameMode === 'ai'}
                onClick={() => setGameMode('ai')}
                className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] px-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                  gameMode === 'ai'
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
                aria-selected={gameMode === 'online'}
                data-testid="slingpuck-tab-online"
                onClick={() => setGameMode('online')}
                className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] px-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                  gameMode === 'online'
                    ? 'text-slate-950'
                    : 'text-blue-100 hover:bg-white/10'
                }`}
              >
                <Link2 className="w-4 h-4 shrink-0" />
                <span>Online</span>
              </button>
            </SlidingPillGroup>

            {/* Mode-Specific Setup Fields */}
            {gameMode === 'online' ? (
              <div key="slingpuck-online-fields" className="flex flex-col gap-3 ui-panel-enter">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="slingpuck-online-name-input"
                    className="text-xs font-medium text-blue-100"
                  >
                    Your name
                  </label>
                  <input
                    id="slingpuck-online-name-input"
                    data-testid="slingpuck-online-name-input"
                    type="text"
                    value={p1Name}
                    onChange={(e) => setP1Name(e.target.value)}
                    placeholder={profile?.name || 'Player 1'}
                    maxLength={18}
                    className="min-h-[44px] h-11 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                <SlidingPillGroup
                  activeKey={onlineAction}
                  pillClassName="bg-sky-400 shadow-sm"
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]"
                  role="tablist"
                  ariaLabel="Create or join Sling Puck room"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="slingpuck-online-create-tab"
                    aria-selected={onlineAction === 'create'}
                    onClick={() => {
                      setOnlineAction('create');
                      setJoinCodeError(null);
                    }}
                    className={`relative z-10 min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      onlineAction === 'create'
                        ? 'text-slate-950'
                        : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    Create Room
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="slingpuck-online-join-tab"
                    aria-selected={onlineAction === 'join'}
                    onClick={() => setOnlineAction('join')}
                    className={`relative z-10 min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      onlineAction === 'join'
                        ? 'text-slate-950'
                        : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    Join Room
                  </button>
                </SlidingPillGroup>

                {onlineAction === 'create' ? (
                  <p className="text-[11px] text-blue-100/80 leading-relaxed px-0.5">
                    Creates a live <strong className="text-amber-300">1v1 room</strong> with room
                    for up to <strong className="text-white">5 spectators</strong> and chat. Share
                    the link once inside the lobby.
                  </p>
                ) : (
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="slingpuck-join-code-input"
                      className="text-xs font-medium text-blue-100"
                    >
                      Room code
                    </label>
                    <input
                      id="slingpuck-join-code-input"
                      data-testid="slingpuck-join-code-input"
                      type="text"
                      value={joinCode}
                      onChange={(e) => {
                        setJoinCode(e.target.value.toUpperCase());
                        if (joinCodeError) setJoinCodeError(null);
                      }}
                      placeholder="e.g. A7K2M9"
                      maxLength={12}
                      className="min-h-[44px] h-11 rounded-xl bg-[#052654] border border-white/25 px-3 font-mono text-sm font-bold tracking-widest uppercase text-amber-300 placeholder:text-blue-200/45 placeholder:font-sans placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </div>
                )}

                {(joinCodeError || onlineError) && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-950/85 border border-rose-300/60 px-3 py-2 text-xs text-rose-100"
                  >
                    {joinCodeError ?? onlineError}
                  </div>
                )}
              </div>
            ) : gameMode === 'local' ? (
              <div
                key="slingpuck-local-fields"
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 ui-panel-enter"
              >
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="slingpuck-p1-name-input"
                    className="text-xs font-medium text-blue-100 inline-flex items-center gap-1.5"
                  >
                    <span
                      className="inline-block w-3 h-3 rounded-full bg-amber-300 border border-amber-900/50 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Player 1 (bottom)</span>
                  </label>
                  <input
                    id="slingpuck-p1-name-input"
                    data-testid="slingpuck-p1-name-input"
                    type="text"
                    value={p1Name}
                    onChange={(e) => setP1Name(e.target.value)}
                    placeholder={profile?.name || 'Player 1'}
                    maxLength={18}
                    className="min-h-[44px] h-11 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="slingpuck-p2-name-input"
                    className="text-xs font-medium text-blue-100 inline-flex items-center gap-1.5"
                  >
                    <span
                      className="inline-block w-3 h-3 rounded-full bg-slate-800 border border-white/50 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Player 2 (top)</span>
                  </label>
                  <input
                    id="slingpuck-p2-name-input"
                    data-testid="slingpuck-p2-name-input"
                    type="text"
                    value={p2Name}
                    onChange={(e) => setP2Name(e.target.value)}
                    placeholder="Player 2"
                    maxLength={18}
                    className="min-h-[44px] h-11 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>
              </div>
            ) : (
              <div key="slingpuck-ai-fields" className="flex flex-col gap-3 ui-panel-enter">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="slingpuck-p1-name-input"
                    className="text-xs font-medium text-blue-100"
                  >
                    Your name
                  </label>
                  <input
                    id="slingpuck-p1-name-input"
                    data-testid="slingpuck-p1-name-input"
                    type="text"
                    value={p1Name}
                    onChange={(e) => setP1Name(e.target.value)}
                    placeholder={profile?.name || 'Player 1'}
                    maxLength={18}
                    className="min-h-[44px] h-11 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                {/* 4-Tier Difficulty Selector */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-blue-100">Difficulty</span>
                    <span className="text-[11px] text-amber-200/85 truncate">
                      {selectedLevel.description}
                    </span>
                  </div>
                  <SlidingPillGroup
                    activeKey={aiDifficulty}
                    pillClassName="bg-emerald-400 shadow-sm"
                    className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#052654]"
                    role="radiogroup"
                    ariaLabel="Choose AI difficulty"
                  >
                    {SLINGPUCK_AI_LEVELS.map((level) => {
                      const selected = aiDifficulty === level.id;
                      return (
                        <button
                          key={level.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`slingpuck-level-${level.id}`}
                          onClick={() => setAiDifficulty(level.id)}
                          className={`relative z-10 min-h-[44px] px-1 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                            selected
                              ? 'text-slate-950'
                              : 'text-blue-100 hover:bg-white/10'
                          }`}
                        >
                          {level.label}
                        </button>
                      );
                    })}
                  </SlidingPillGroup>
                </div>
              </div>
            )}

            {/* Board Theme Picker */}
            <SlingPuckThemePicker value={themeId} onChange={onChangeTheme} />

            {/* Collapsible Rule Dropdown */}
            <div className="rounded-xl bg-[#052654]/90 border border-white/15 overflow-hidden">
              <button
                type="button"
                data-testid="slingpuck-hub-rules-toggle"
                aria-expanded={rulesOpen}
                aria-controls="slingpuck-hub-rules-panel"
                onClick={() => setRulesOpen((open) => !open)}
                className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs sm:text-sm font-semibold text-blue-50 hover:bg-white/5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-300"
              >
                <span className="inline-flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                  <span>Rule</span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-blue-200/80 shrink-0 transition-transform duration-200 ${
                    rulesOpen ? 'rotate-180 text-amber-300' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              <div
                id="slingpuck-hub-rules-panel"
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                  rulesOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="overflow-hidden">
                  <ul className="px-4 pb-3.5 pt-1 border-t border-white/10 space-y-1.5 text-[11px] sm:text-xs leading-relaxed text-blue-100/90 list-disc list-outside ml-4">
                    <li>
                      <strong className="text-white">No turns:</strong> Both players play at the
                      same time! Use two thumbs on one screen or race the AI in real time.
                    </li>
                    <li>
                      <strong className="text-white">How to sling:</strong> Grab any puck on your
                      own half, pull it back to stretch your elastic band, aim for the center gate,
                      and let go.
                    </li>
                    <li>
                      <strong className="text-white">Pass the gate:</strong> Every puck that crosses
                      into your opponent&apos;s half now belongs to their side to clear back.
                    </li>
                    <li>
                      <strong className="text-amber-200">How to win:</strong> Be the first player
                      with <strong className="text-white">0 pucks</strong> left on your side to win
                      immediately!
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            {/* Primary CTA */}
            <button
              type="submit"
              data-testid="slingpuck-play-button"
              className="w-full min-h-[48px] h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>
                {gameMode === 'online'
                  ? onlineAction === 'create'
                    ? 'Create Sling Puck Room'
                    : 'Join Sling Puck Room'
                  : 'Play Sling Puck'}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* Lifetime Stats Modal */}
      {statsOpen && (
        <div
          className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
          onClick={() => {
            setStatsOpen(false);
            setConfirmReset(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sling Puck Stats"
            data-testid="slingpuck-stats-modal"
            className="ui-modal-card player-card-frame w-full max-w-[420px] rounded-2xl p-4 sm:p-5 flex flex-col gap-3 max-h-[88dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-amber-300 shrink-0" />
                <h2 className="font-display text-lg font-bold text-white">Sling Puck Stats</h2>
              </div>
              <button
                type="button"
                aria-label="Close stats"
                onClick={() => {
                  setStatsOpen(false);
                  setConfirmReset(false);
                }}
                className="min-w-[44px] min-h-[44px] rounded-lg bg-[#052654] hover:bg-[#083875] text-blue-100 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Stats Tab Switcher: Vs AI | Online | Local */}
            <SlidingPillGroup
              activeKey={statsTab}
              pillClassName="bg-amber-400 shadow-sm"
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654]"
              role="tablist"
              ariaLabel="Sling Puck stats mode"
            >
              {([
                { key: 'ai', label: 'Vs Computer' },
                { key: 'online', label: 'Online' },
                { key: 'local', label: 'Local' },
              ] as const).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  data-testid={`slingpuck-stats-tab-${tab.key}`}
                  aria-selected={statsTab === tab.key}
                  onClick={() => setStatsTab(tab.key)}
                  className={`relative z-10 min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    statsTab === tab.key
                      ? 'text-slate-950'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </SlidingPillGroup>

            {statsTab === 'ai' && (
              <div className="flex flex-col gap-3" data-testid="slingpuck-stats-ai-panel">
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-white">
                      {stats.wins}–{stats.losses}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">
                      Vs Computer ({winRate}%)
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-amber-300">
                      {stats.currentStreak}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">
                      Streak (Best {stats.bestStreak})
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-emerald-300">
                      {stats.fastestWinMs !== null ? formatDuration(stats.fastestWinMs) : '—'}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Fastest Win</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-center tabular-nums text-xs">
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-white">{stats.played}</div>
                    <div className="text-[10px] text-blue-100/65">Matches Played</div>
                  </div>
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-amber-200">{stats.totalPucksSlung}</div>
                    <div className="text-[10px] text-blue-100/65">Pucks Slung</div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                  <div className="text-[11px] font-semibold text-blue-100/80 mb-2">
                    Vs Computer by Difficulty
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
                    {SLINGPUCK_AI_LEVELS.map((level) => {
                      const rec = stats.vsAi[level.id];
                      return (
                        <div
                          key={level.id}
                          className="rounded-lg bg-[#041d42] border border-white/10 px-2.5 py-1.5 flex items-center justify-between"
                        >
                          <span className="font-semibold text-blue-100">{level.label}</span>
                          <span className="font-bold text-amber-300">
                            {rec.wins}W–{rec.losses}L
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {statsTab === 'online' && (
              <div className="flex flex-col gap-3" data-testid="slingpuck-stats-online-panel">
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-white">
                      {stats.online.wins}–{stats.online.losses}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">
                      W–L ({onlineWinRate}%)
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-amber-300">
                      {stats.online.currentStreak}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">
                      Streak (Best {stats.online.bestStreak})
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-emerald-300">
                      {stats.online.fastestWinMs !== null
                        ? formatDuration(stats.online.fastestWinMs)
                        : '—'}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Fastest Win</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-center tabular-nums text-xs">
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-white">{stats.online.played}</div>
                    <div className="text-[10px] text-blue-100/65">Online Matches</div>
                  </div>
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-amber-200">{stats.online.totalPucksSlung}</div>
                    <div className="text-[10px] text-blue-100/65">Pucks Slung</div>
                  </div>
                </div>

                <p className="text-[11px] text-blue-100/70 text-center">
                  Online 1v1 matches are tracked separately. Spectated games never count.
                </p>
              </div>
            )}

            {statsTab === 'local' && (
              <div className="flex flex-col gap-3" data-testid="slingpuck-stats-local-panel">
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-white">
                      {stats.localPlayed}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Played</div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-amber-300">
                      {stats.localP1Wins}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">P1 Wins</div>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                    <div className="text-lg font-display font-bold text-sky-300">
                      {stats.localP2Wins}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">P2 Wins</div>
                  </div>
                </div>
                <p className="text-[11px] text-blue-100/70 text-center">
                  Local pass-and-play matches are tracked separately from Vs Computer and Online streaks.
                </p>
              </div>
            )}

            {/* Recent Matches */}
            {stats.recentMatches.length > 0 && (
              <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                <div className="text-[11px] font-semibold text-blue-100/80 mb-1.5">
                  Recent Matches
                </div>
                <div className="divide-y divide-white/10 text-xs max-h-[220px] overflow-y-auto pr-0.5">
                  {stats.recentMatches.map((m) => {
                    const badgeLabel =
                      m.mode === 'online' ? 'Online' : m.mode === 'ai' ? 'Vs Computer' : 'Local';
                    const badgeTone =
                      m.mode === 'online'
                        ? 'bg-sky-500/20 text-sky-200'
                        : m.mode === 'ai'
                          ? 'bg-amber-500/20 text-amber-200'
                          : 'bg-blue-400/15 text-blue-100';

                    return (
                      <div
                        key={m.id}
                        className="py-1.5 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <div className="min-w-0 flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-white truncate">
                              {m.opponentLabel}
                            </span>
                            <span
                              className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                                m.result === 'win'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {m.mode === 'local' ? (m.result === 'win' ? 'P1' : 'P2') : m.result}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-blue-200/65">
                            <span className={`px-1.5 py-0.5 rounded font-semibold ${badgeTone}`}>
                              {badgeLabel}
                            </span>
                            <span>{formatDuration(m.durationMs)}</span>
                            <span>· {m.pucksSlung} slung</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Confirmed Reset Stats */}
            {confirmReset ? (
              <div className="rounded-xl bg-rose-950/60 border border-rose-400/50 p-3 flex flex-col gap-2">
                <p className="text-xs text-rose-100 text-center">
                  Reset all saved Sling Puck stats? This cannot be undone.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="min-h-[44px] rounded-lg bg-[#052654] border border-white/20 text-xs font-semibold text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="slingpuck-stats-reset-confirm"
                    onClick={handleConfirmResetStats}
                    className="min-h-[44px] rounded-lg bg-rose-500 hover:bg-rose-400 text-xs font-bold text-white cursor-pointer"
                  >
                    Reset Stats
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                data-testid="slingpuck-stats-reset-btn"
                disabled={
                  stats.played === 0 &&
                  stats.online.played === 0 &&
                  stats.localPlayed === 0 &&
                  stats.totalPucksSlung === 0 &&
                  stats.online.totalPucksSlung === 0 &&
                  stats.recentMatches.length === 0
                }
                onClick={() => setConfirmReset(true)}
                className="w-full min-h-[44px] rounded-xl bg-[#052654] hover:bg-[#083875] disabled:opacity-40 disabled:cursor-not-allowed border border-white/20 text-xs font-semibold text-blue-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Stats</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
