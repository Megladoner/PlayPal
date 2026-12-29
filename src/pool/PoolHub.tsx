import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Bot,
  ChevronDown,
  Link2,
  Play,
  PlayCircle,
  RotateCcw,
  Shuffle,
  Users,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import { SlidingPillGroup } from '../components/SlidingPill';
import type { UserProfile } from '../profile/profileStore';
import { PoolThemePicker } from './PoolThemePicker';
import {
  POOL_MODE_LABELS,
  sanitizePoolRoomCode,
  type PoolMatchMode,
} from './onlineProtocol';
import { PoolReplayModal } from './PoolReplayModal';
import {
  loadPoolStats,
  resetPoolStats,
  type PoolReplayData,
  type PoolStatsStore,
} from './poolStats';
import {
  POOL_AI_LEVELS,
  type PoolAiDifficulty,
  type PoolBreakChoice,
  type PoolConfig,
  type PoolGameMode,
  type PoolPlayerId,
  type PoolThemeId,
} from './poolTypes';

interface PoolHubProps {
  profile: UserProfile | null;
  initialGameMode?: PoolGameMode;
  initialP1Name: string;
  initialP2Name: string;
  initialAiDifficulty?: PoolAiDifficulty;
  initialBreakChoice?: PoolBreakChoice;
  initialOnlineRoomCode?: string;
  onlineError?: string | null;
  themeId: PoolThemeId;
  onChangeTheme: (themeId: PoolThemeId) => void;
  onStartGame: (config: PoolConfig) => void;
  onCreateOnlineRoom?: (opts: { matchMode: PoolMatchMode; playerName: string }) => void;
  onJoinOnlineRoom?: (opts: { roomCode: string; playerName: string }) => void;
  onBackHome: () => void;
  onOpenProfile?: () => void;
}

const ONLINE_MODE_OPTIONS: PoolMatchMode[] = ['1v1', '2v1', '2v2'];

export function PoolHub({
  profile,
  initialGameMode = 'local',
  initialP1Name,
  initialP2Name,
  initialAiDifficulty = 'casual',
  initialBreakChoice = 'player',
  initialOnlineRoomCode,
  onlineError = null,
  themeId,
  onChangeTheme,
  onStartGame,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onBackHome,
  onOpenProfile,
}: PoolHubProps) {
  const [gameMode, setGameMode] = useState<PoolGameMode>(initialGameMode);
  const [p1Name, setP1Name] = useState(initialP1Name);
  const [p2Name, setP2Name] = useState(initialP2Name);
  const [aiDifficulty, setAiDifficulty] = useState<PoolAiDifficulty>(initialAiDifficulty);
  const [breakChoice, setBreakChoice] = useState<PoolBreakChoice>(initialBreakChoice);
  const [onlineAction, setOnlineAction] = useState<'create' | 'join'>(
    initialOnlineRoomCode ? 'join' : 'create',
  );
  const [onlineMatchMode, setOnlineMatchMode] = useState<PoolMatchMode>('1v1');
  const [joinCode, setJoinCode] = useState(initialOnlineRoomCode ?? '');
  const [joinCodeError, setJoinCodeError] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  const [statsOpen, setStatsOpen] = useState(false);
  const [statsTab, setStatsTab] = useState<'ai' | 'online' | 'local'>('ai');
  const [stats, setStats] = useState<PoolStatsStore>(() => loadPoolStats());
  const [confirmReset, setConfirmReset] = useState(false);
  const [activeReplay, setActiveReplay] = useState<PoolReplayData | null>(null);

  const selectedLevel =
    POOL_AI_LEVELS.find((l) => l.id === aiDifficulty) ?? POOL_AI_LEVELS[1];

  const handleOpenStats = () => {
    setStats(loadPoolStats());
    setConfirmReset(false);
    setStatsOpen(true);
  };

  const handleConfirmResetStats = () => {
    const empty = resetPoolStats();
    setStats(empty);
    setConfirmReset(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const resolvedPlayer =
      p1Name.trim().slice(0, 18) || profile?.name.trim().slice(0, 18) || 'Player 1';

    if (gameMode === 'online') {
      if (onlineAction === 'create') {
        setJoinCodeError(null);
        onCreateOnlineRoom?.({
          matchMode: onlineMatchMode,
          playerName: resolvedPlayer,
        });
      } else {
        const clean = sanitizePoolRoomCode(joinCode);
        if (!clean) {
          setJoinCodeError('Enter a valid 4–12 character room code.');
          return;
        }
        setJoinCodeError(null);
        onJoinOnlineRoom?.({
          roomCode: clean,
          playerName: resolvedPlayer,
        });
      }
      return;
    }

    if (gameMode === 'ai') {
      const botName = `AI (${selectedLevel.label})`;
      const aiBreaks =
        breakChoice === 'ai' ? true : breakChoice === 'player' ? false : Math.random() < 0.5;
      const aiSide: PoolPlayerId = aiBreaks ? 'p1' : 'p2';

      onStartGame({
        mode: 'ai',
        p1Name: aiBreaks ? botName : resolvedPlayer,
        p2Name: aiBreaks ? resolvedPlayer : botName,
        aiSide,
        aiDifficulty,
        breakChoice,
      });
      return;
    }

    const resolvedP2 = p2Name.trim().slice(0, 18) || 'Player 2';
    onStartGame({
      mode: 'local',
      p1Name: resolvedPlayer,
      p2Name: resolvedP2,
      aiSide: null,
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
          data-testid="pool-hub-back-home"
          onClick={onBackHome}
          className="h-10 sm:h-11 px-3 sm:px-3.5 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Home</span>
        </button>

        <div className="flex items-center gap-2 min-w-0 justify-end">
          <button
            type="button"
            data-testid="pool-hub-stats-btn"
            onClick={handleOpenStats}
            className="h-10 sm:h-11 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-amber-300/60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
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
          <span className="font-display text-xs sm:text-sm font-semibold tracking-wide text-emerald-300">
            8 Ball Pool
          </span>
        </header>

        {/* Match Setup Card */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full">
          <div className="player-card-frame rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
            {/* Mode Tabs: Local, Vs AI, and Online */}
            <SlidingPillGroup
              activeKey={gameMode}
              pillClassName="bg-amber-400 shadow-sm"
              className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
              role="tablist"
              ariaLabel="8 Ball Pool game mode"
            >
              <button
                type="button"
                role="tab"
                data-testid="pool-tab-local"
                aria-selected={gameMode === 'local'}
                onClick={() => setGameMode('local')}
                className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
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
                data-testid="pool-tab-ai"
                aria-selected={gameMode === 'ai'}
                onClick={() => setGameMode('ai')}
                className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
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
                data-testid="pool-tab-online"
                onClick={() => setGameMode('online')}
                className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  gameMode === 'online'
                    ? 'text-slate-950'
                    : 'text-blue-100 hover:bg-white/10'
                }`}
              >
                <Link2 className="w-4 h-4 shrink-0" />
                <span>Online</span>
              </button>
            </SlidingPillGroup>

            {/* Local / Vs AI / Online Setup Fields */}
            {gameMode === 'online' ? (
              <div key="pool-online-fields" className="flex flex-col gap-3 ui-panel-enter">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="pool-online-name-input"
                    className="text-xs font-medium text-blue-100"
                  >
                    Your name
                  </label>
                  <input
                    id="pool-online-name-input"
                    data-testid="pool-online-name-input"
                    type="text"
                    value={p1Name}
                    onChange={(e) => setP1Name(e.target.value)}
                    placeholder={profile?.name || 'Player 1'}
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                <SlidingPillGroup
                  activeKey={onlineAction}
                  pillClassName="bg-sky-400 shadow-sm"
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]"
                  role="tablist"
                  ariaLabel="Create or join pool room"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="pool-online-create-tab"
                    aria-selected={onlineAction === 'create'}
                    onClick={() => {
                      setOnlineAction('create');
                      setJoinCodeError(null);
                    }}
                    className={`relative z-10 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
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
                    data-testid="pool-online-join-tab"
                    aria-selected={onlineAction === 'join'}
                    onClick={() => setOnlineAction('join')}
                    className={`relative z-10 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      onlineAction === 'join'
                        ? 'text-slate-950'
                        : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    Join Room
                  </button>
                </SlidingPillGroup>

                {onlineAction === 'create' ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-blue-100">Room format</span>
                    <SlidingPillGroup
                      activeKey={onlineMatchMode}
                      pillClassName="bg-emerald-400 shadow-sm"
                      className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
                      role="radiogroup"
                      ariaLabel="Select online match format"
                    >
                      {ONLINE_MODE_OPTIONS.map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          role="radio"
                          data-testid={`pool-create-mode-${mode}`}
                          aria-checked={onlineMatchMode === mode}
                          onClick={() => setOnlineMatchMode(mode)}
                          className={`relative z-10 h-9 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            onlineMatchMode === mode
                              ? 'text-slate-950'
                              : 'text-blue-100 hover:bg-white/10'
                          }`}
                        >
                          {POOL_MODE_LABELS[mode]}
                        </button>
                      ))}
                    </SlidingPillGroup>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="pool-join-code-input"
                      className="text-xs font-medium text-blue-100"
                    >
                      Room code
                    </label>
                    <input
                      id="pool-join-code-input"
                      data-testid="pool-join-code-input"
                      type="text"
                      value={joinCode}
                      onChange={(e) => {
                        setJoinCode(e.target.value.toUpperCase());
                        if (joinCodeError) setJoinCodeError(null);
                      }}
                      placeholder="e.g. A7K2M9"
                      maxLength={12}
                      className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 font-mono text-sm font-bold tracking-widest uppercase text-amber-300 placeholder:text-blue-200/45 placeholder:font-sans placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-amber-300"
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
              <div key="pool-local-fields" className="grid grid-cols-1 sm:grid-cols-2 gap-3 ui-panel-enter">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="pool-p1-name-input"
                    className="text-xs font-medium text-blue-100 inline-flex items-center gap-1.5"
                  >
                    <span
                      className="inline-block w-3 h-3 rounded-full bg-amber-400 border border-amber-900/50 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Player 1 (breaks)</span>
                  </label>
                  <input
                    id="pool-p1-name-input"
                    data-testid="pool-p1-name-input"
                    type="text"
                    value={p1Name}
                    onChange={(e) => setP1Name(e.target.value)}
                    placeholder={profile?.name || 'Player 1'}
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="pool-p2-name-input"
                    className="text-xs font-medium text-blue-100 inline-flex items-center gap-1.5"
                  >
                    <span
                      className="inline-block w-3 h-3 rounded-full bg-sky-400 border border-sky-900/50 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Player 2</span>
                  </label>
                  <input
                    id="pool-p2-name-input"
                    data-testid="pool-p2-name-input"
                    type="text"
                    value={p2Name}
                    onChange={(e) => setP2Name(e.target.value)}
                    placeholder="Player 2"
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>
              </div>
            ) : (
              <div key="pool-ai-fields" className="flex flex-col gap-3 ui-panel-enter">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="pool-p1-name-input"
                    className="text-xs font-medium text-blue-100"
                  >
                    Your name
                  </label>
                  <input
                    id="pool-p1-name-input"
                    data-testid="pool-p1-name-input"
                    type="text"
                    value={p1Name}
                    onChange={(e) => setP1Name(e.target.value)}
                    placeholder={profile?.name || 'Player 1'}
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                {/* Difficulty Selector */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-blue-100">Difficulty</span>
                    <span className="text-[11px] text-amber-200/80 truncate">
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
                    {POOL_AI_LEVELS.map((level) => {
                      const selected = aiDifficulty === level.id;
                      return (
                        <button
                          key={level.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`pool-level-${level.id}`}
                          onClick={() => setAiDifficulty(level.id)}
                          className={`relative z-10 h-9 px-1 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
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

                {/* Who Breaks Selector */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-blue-100">Who breaks</span>
                  <SlidingPillGroup
                    activeKey={breakChoice}
                    pillClassName="bg-amber-400 shadow-sm"
                    className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
                    role="radiogroup"
                    ariaLabel="Choose who breaks first"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={breakChoice === 'player'}
                      data-testid="pool-break-player"
                      onClick={() => setBreakChoice('player')}
                      className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        breakChoice === 'player'
                          ? 'text-slate-950'
                          : 'text-blue-100 hover:bg-white/10'
                      }`}
                    >
                      <span>You</span>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={breakChoice === 'ai'}
                      data-testid="pool-break-ai"
                      onClick={() => setBreakChoice('ai')}
                      className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        breakChoice === 'ai'
                          ? 'text-slate-950'
                          : 'text-blue-100 hover:bg-white/10'
                      }`}
                    >
                      <span>AI</span>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={breakChoice === 'random'}
                      data-testid="pool-break-random"
                      onClick={() => setBreakChoice('random')}
                      className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        breakChoice === 'random'
                          ? 'text-slate-950'
                          : 'text-blue-100 hover:bg-white/10'
                      }`}
                    >
                      <Shuffle className="w-3.5 h-3.5 shrink-0" />
                      <span>Random</span>
                    </button>
                  </SlidingPillGroup>
                </div>
              </div>
            )}

            {/* Table Theme Picker */}
            <PoolThemePicker value={themeId} onChange={onChangeTheme} />

            {/* Collapsible Rule Dropdown */}
            <div className="rounded-xl bg-[#052654]/90 border border-white/15 overflow-hidden">
              <button
                type="button"
                data-testid="pool-hub-rules-toggle"
                aria-expanded={rulesOpen}
                aria-controls="pool-hub-rules-panel"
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
                id="pool-hub-rules-panel"
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                  rulesOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="overflow-hidden">
                  <ul className="px-4 pb-3.5 pt-1 border-t border-white/10 space-y-1.5 text-[11px] sm:text-xs leading-relaxed text-blue-100/90 list-disc list-outside ml-4">
                    <li>
                      <strong className="text-white">Break:</strong> Pot a ball or drive 4+ object
                      balls to a rail for a legal break. Scratching on the break gives ball-in-hand
                      behind the line.
                    </li>
                    <li>
                      <strong className="text-white">Groups:</strong> Table is open after the break.
                      The first legal non-break pot assigns Solids (1–7) or Stripes (9–15).
                    </li>
                    <li>
                      <strong className="text-white">Your turn:</strong> Hit one of your own balls
                      first. Pot one of yours to shoot again; otherwise your turn ends.
                    </li>
                    <li>
                      <strong className="text-white">Fouls:</strong> Scratching, missing all balls,
                      hitting the wrong group first, or failing to reach a rail (when nothing drops)
                      gives your opponent ball-in-hand anywhere.
                    </li>
                    <li>
                      <strong className="text-amber-200">8-Ball:</strong> Clear all 7 of your
                      balls, then pot the 8-ball cleanly to win. Potting it early or scratching on
                      it loses immediately. (An 8-ball on the break is re-spotted.)
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            {/* Primary CTA */}
            <button
              type="submit"
              data-testid="pool-play-button"
              className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>
                {gameMode === 'online'
                  ? onlineAction === 'create'
                    ? 'Create Pool Room'
                    : 'Join Pool Room'
                  : 'Play 8 Ball Pool'}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* Lifetime Stats Modal / Drawer */}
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
            aria-label="8 Ball Pool Stats"
            data-testid="pool-stats-modal"
            className="ui-modal-card player-card-frame w-full max-w-[420px] rounded-2xl p-4 sm:p-5 flex flex-col gap-3 max-h-[88dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-amber-300 shrink-0" />
                <h2 className="font-display text-lg font-bold text-white">Pool Stats</h2>
              </div>
              <button
                type="button"
                aria-label="Close stats"
                onClick={() => {
                  setStatsOpen(false);
                  setConfirmReset(false);
                }}
                className="min-w-[36px] min-h-[36px] w-9 h-9 rounded-lg bg-[#052654] hover:bg-[#083875] text-blue-100 inline-flex items-center justify-center cursor-pointer"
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
              ariaLabel="Pool stats mode"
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
                  data-testid={`pool-stats-tab-${tab.key}`}
                  aria-selected={statsTab === tab.key}
                  onClick={() => setStatsTab(tab.key)}
                  className={`relative z-10 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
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
              <div className="flex flex-col gap-3">
                {/* Overall Vs AI Summary Grid */}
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
                      {stats.ballsPocketed}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Balls Potted</div>
                  </div>
                </div>

                {/* Secondary Counters */}
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-xs">
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-white">{stats.played}</div>
                    <div className="text-[10px] text-blue-100/65">AI Matches</div>
                  </div>
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-amber-200">{stats.cleanEightBallWins}</div>
                    <div className="text-[10px] text-blue-100/65">8-Ball Wins</div>
                  </div>
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-rose-200">{stats.foulsCommitted}</div>
                    <div className="text-[10px] text-blue-100/65">Fouls</div>
                  </div>
                </div>

                {/* Per-Difficulty Vs AI Breakdown */}
                <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                  <div className="text-[11px] font-semibold text-blue-100/80 mb-2">
                    Vs Computer by Difficulty
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
                    {POOL_AI_LEVELS.map((level) => {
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
              <div className="flex flex-col gap-3" data-testid="pool-stats-online-panel">
                {/* Online Summary Grid */}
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
                      {stats.online.ballsPocketed}
                    </div>
                    <div className="text-[10px] font-medium text-blue-100/70">Balls Potted</div>
                  </div>
                </div>

                {/* Secondary Counters */}
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-xs">
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-white">{stats.online.played}</div>
                    <div className="text-[10px] text-blue-100/65">Played</div>
                  </div>
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-amber-200">
                      {stats.online.cleanEightBallWins}
                    </div>
                    <div className="text-[10px] text-blue-100/65">8-Ball Wins</div>
                  </div>
                  <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                    <div className="font-bold text-rose-200">{stats.online.foulsCommitted}</div>
                    <div className="text-[10px] text-blue-100/65">Fouls</div>
                  </div>
                </div>

                {/* Per-Format Breakdown */}
                <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                  <div className="text-[11px] font-semibold text-blue-100/80 mb-2">
                    By Format
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-xs tabular-nums">
                    {ONLINE_MODE_OPTIONS.map((fmt) => {
                      const rec = stats.online.byFormat[fmt];
                      return (
                        <div
                          key={fmt}
                          className="rounded-lg bg-[#041d42] border border-white/10 px-2 py-2 flex flex-col items-center gap-0.5"
                        >
                          <span className="font-semibold text-blue-100">
                            {POOL_MODE_LABELS[fmt]}
                          </span>
                          <span className="font-bold text-amber-300 text-[11px]">
                            {rec.wins}W–{rec.losses}L
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {statsTab === 'local' && (
              <div className="flex flex-col gap-3" data-testid="pool-stats-local-panel">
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
                <div className="divide-y divide-white/10 text-xs max-h-[240px] overflow-y-auto pr-0.5">
                  {stats.recentMatches.map((m) => {
                    const badgeLabel =
                      m.mode === 'online'
                        ? `Online · ${m.matchMode ?? '1v1'}`
                        : m.mode === 'ai'
                          ? 'Vs Computer'
                          : 'Local';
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
                            <span>{m.shotCount} shots</span>
                          </div>
                        </div>

                        {m.replay && (
                          <button
                            type="button"
                            data-testid={`pool-replay-btn-${m.id}`}
                            aria-label={`Watch replay vs ${m.opponentLabel}`}
                            onClick={() => setActiveReplay(m.replay!)}
                            className="min-h-[44px] px-2.5 rounded-lg bg-[#041d42] hover:bg-[#0b4ca0] border border-amber-300/45 text-amber-200 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                          >
                            <PlayCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>Replay</span>
                          </button>
                        )}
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
                  Reset all saved 8 Ball Pool stats? This cannot be undone.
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
                    data-testid="pool-stats-reset-confirm"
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
                data-testid="pool-stats-reset-btn"
                disabled={
                  stats.played === 0 &&
                  stats.online.played === 0 &&
                  stats.localPlayed === 0 &&
                  stats.ballsPocketed === 0
                }
                onClick={() => setConfirmReset(true)}
                className="w-full h-10 rounded-xl bg-[#052654] hover:bg-[#083875] disabled:opacity-40 disabled:cursor-not-allowed border border-white/20 text-xs font-semibold text-blue-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Stats</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Shot-by-Shot Match Replay Modal */}
      {activeReplay && (
        <PoolReplayModal
          replay={activeReplay}
          themeId={themeId}
          onClose={() => setActiveReplay(null)}
        />
      )}
    </div>
  );
}
