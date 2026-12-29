import {
  ArrowLeft,
  BarChart3,
  Bot,
  Link2,
  LogIn,
  Play,
  RotateCcw,
  Shuffle,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import { SlidingPillGroup } from '../components/SlidingPill';
import type { UserProfile } from '../profile/profileStore';
import { STATS_MERGED_EVENT, STATS_UPDATED_EVENT } from '../sync/events';
import { loadCarromStats, resetCarromStats, type CarromStatsStore } from './carromStats';
import {
  CARROM_AI_LEVELS,
  type CarromAiDifficulty,
  type CarromConfig,
  type CarromGameMode,
  type CarromMatchMode,
  type CarromSideChoice,
  type PlayerSide,
} from './carromTypes';
import { CarromThemePicker } from './CarromThemePicker';
import type { CarromBoardThemeId } from './carromThemes';
import { generateCarromRoomCode, sanitizeCarromRoomCode } from './onlineProtocol';

type CarromHubTab = CarromGameMode | 'online';

interface CarromHubProps {
  profile: UserProfile | null;
  initialGameMode: CarromGameMode;
  initialWhiteName: string;
  initialBlackName: string;
  initialMode: CarromMatchMode;
  initialAiDifficulty: CarromAiDifficulty;
  initialSideChoice: CarromSideChoice;
  onlineError?: string | null;
  themeId?: CarromBoardThemeId;
  onChangeTheme?: (themeId: CarromBoardThemeId) => void;
  onStartGame: (config: CarromConfig, sideChoice: CarromSideChoice) => void;
  onCreateOnlineRoom?: (params: {
    roomCode: string;
    matchMode: CarromMatchMode;
    playerName: string;
  }) => void;
  onJoinOnlineRoom?: (params: {
    roomCode: string;
    playerName: string;
  }) => void;
  onBackHome: () => void;
  onOpenProfile?: () => void;
}

export function CarromHub({
  profile,
  initialGameMode,
  initialWhiteName,
  initialBlackName,
  initialMode,
  initialAiDifficulty,
  initialSideChoice,
  onlineError = null,
  themeId = 'classic',
  onChangeTheme,
  onStartGame,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onBackHome,
  onOpenProfile,
}: CarromHubProps) {
  const [gameMode, setGameMode] = useState<CarromHubTab>(initialGameMode);
  const [whiteName, setWhiteName] = useState(initialWhiteName);
  const [blackName, setBlackName] = useState(initialBlackName);
  const [matchMode, setMatchMode] = useState<CarromMatchMode>(initialMode);
  const [aiDifficulty, setAiDifficulty] = useState<CarromAiDifficulty>(initialAiDifficulty);
  const [sideChoice, setSideChoice] = useState<CarromSideChoice>(initialSideChoice);
  const [onlineAction, setOnlineAction] = useState<'create' | 'join'>('create');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [statsTab, setStatsTab] = useState<'ai' | 'online' | 'local'>('ai');
  const [confirmReset, setConfirmReset] = useState(false);
  const [carromStats, setCarromStats] = useState<CarromStatsStore>(() => loadCarromStats());

  const handleOpenStats = () => {
    setCarromStats(loadCarromStats());
    setStatsOpen(true);
  };

  useEffect(() => {
    const refresh = () => setCarromStats(loadCarromStats());
    window.addEventListener(STATS_MERGED_EVENT, refresh);
    window.addEventListener(STATS_UPDATED_EVENT, refresh);
    return () => {
      window.removeEventListener(STATS_MERGED_EVENT, refresh);
      window.removeEventListener(STATS_UPDATED_EVENT, refresh);
    };
  }, []);

  useEffect(() => {
    if (!statsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStatsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [statsOpen]);

  const selectedLevel =
    CARROM_AI_LEVELS.find((l) => l.id === aiDifficulty) ?? CARROM_AI_LEVELS[2];

  const handleStart = (e: FormEvent) => {
    e.preventDefault();
    const resolvedPlayerName =
      whiteName.trim().slice(0, 18) || profile?.name.trim().slice(0, 18) || 'Player 1';

    if (gameMode === 'online') {
      if (onlineAction === 'create') {
        const roomCode = generateCarromRoomCode(6);
        onCreateOnlineRoom?.({
          roomCode,
          matchMode,
          playerName: resolvedPlayerName,
        });
      } else {
        const clean = sanitizeCarromRoomCode(joinCodeInput);
        if (!clean) {
          setJoinError('Enter a valid 4–12 character room code.');
          return;
        }
        setJoinError(null);
        onJoinOnlineRoom?.({
          roomCode: clean,
          playerName: resolvedPlayerName,
        });
      }
      return;
    }

    if (gameMode === 'computer') {
      const humanSide: PlayerSide =
        matchMode === 'tower'
          ? 'white'
          : sideChoice === 'random'
            ? Math.random() < 0.5
              ? 'white'
              : 'black'
            : sideChoice;
      const aiSide: PlayerSide = humanSide === 'white' ? 'black' : 'white';
      const botName = `Computer (${selectedLevel.label})`;

      onStartGame(
        {
          mode: matchMode,
          gameMode: 'computer',
          aiSide,
          aiDifficulty,
          whiteName: humanSide === 'white' ? resolvedPlayerName : botName,
          blackName: humanSide === 'black' ? resolvedPlayerName : botName,
        },
        sideChoice,
      );
      return;
    }

    const resolvedBlack = blackName.trim().slice(0, 18) || 'Player 2';
    onStartGame(
      {
        mode: matchMode,
        gameMode: 'local',
        aiSide: null,
        aiDifficulty,
        whiteName: resolvedPlayerName,
        blackName: resolvedBlack,
      },
      sideChoice,
    );
  };

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-4 py-3 sm:py-5 sm:px-6 lg:px-10 overflow-x-hidden">
      {/* Top non-overlapping header row */}
      <nav className="w-full max-w-[1360px] flex items-center justify-between gap-2 shrink-0 z-20 mb-2 sm:mb-3">
        <button
          type="button"
          data-testid="carrom-hub-back-home"
          onClick={onBackHome}
          className="h-10 sm:h-11 px-3 sm:px-3.5 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Home</span>
        </button>

        <div className="flex items-center gap-2 min-w-0 justify-end">
          <button
            type="button"
            data-testid="carrom-hub-stats-btn"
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
          <span className="font-display text-xs sm:text-sm font-semibold tracking-wide text-amber-300">
            Carrom
          </span>
        </header>

        {/* Centered Match Setup */}
        <form onSubmit={handleStart} className="flex flex-col gap-4 w-full">
          <div className="player-card-frame rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
            {/* Mode Tabs: Local & Vs Computer active, Online disabled/Soon */}
            <SlidingPillGroup
              activeKey={gameMode}
              pillClassName="bg-amber-400 shadow-sm"
              className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
              role="tablist"
              ariaLabel="Carrom game mode"
            >
              <button
                type="button"
                role="tab"
                data-testid="carrom-tab-local"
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
                data-testid="carrom-tab-computer"
                aria-selected={gameMode === 'computer'}
                onClick={() => setGameMode('computer')}
                className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-[11px] sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  gameMode === 'computer'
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
                data-testid="carrom-tab-online"
                aria-selected={gameMode === 'online'}
                onClick={() => {
                  setGameMode('online');
                  setJoinError(null);
                }}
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

            {/* Player Names Row */}
            {gameMode === 'local' ? (
              <div key="names-local" className="grid grid-cols-1 sm:grid-cols-2 gap-3 ui-panel-enter">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="carrom-white-name-input"
                    className="text-xs font-medium text-blue-100 inline-flex items-center gap-1.5"
                  >
                    <span
                      className="inline-block w-3 h-3 rounded-full bg-[#f6ecd2] border border-amber-900/50 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Your name (White)</span>
                  </label>
                  <input
                    id="carrom-white-name-input"
                    data-testid="carrom-white-name-input"
                    type="text"
                    value={whiteName}
                    onChange={(e) => setWhiteName(e.target.value)}
                    placeholder={profile?.name || 'Player 1'}
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="carrom-black-name-input"
                    className="text-xs font-medium text-blue-100 inline-flex items-center gap-1.5"
                  >
                    <span
                      className="inline-block w-3 h-3 rounded-full bg-[#2a211b] border border-amber-200/45 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Opponent name (Black)</span>
                  </label>
                  <input
                    id="carrom-black-name-input"
                    data-testid="carrom-black-name-input"
                    type="text"
                    value={blackName}
                    onChange={(e) => setBlackName(e.target.value)}
                    placeholder="Player 2"
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>
              </div>
            ) : gameMode === 'online' ? (
              <div key="setup-online" className="flex flex-col gap-3 ui-panel-enter">
                <SlidingPillGroup
                  activeKey={onlineAction}
                  pillClassName="bg-sky-400 shadow-sm"
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]"
                  role="tablist"
                  ariaLabel="Online room action"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="carrom-online-create-tab"
                    aria-selected={onlineAction === 'create'}
                    onClick={() => {
                      setOnlineAction('create');
                      setJoinError(null);
                    }}
                    className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      onlineAction === 'create'
                        ? 'text-slate-950'
                        : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Create Room</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="carrom-online-join-tab"
                    aria-selected={onlineAction === 'join'}
                    onClick={() => {
                      setOnlineAction('join');
                      setJoinError(null);
                    }}
                    className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      onlineAction === 'join'
                        ? 'text-slate-950'
                        : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    <LogIn className="w-3.5 h-3.5 shrink-0" />
                    <span>Join Room</span>
                  </button>
                </SlidingPillGroup>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="carrom-white-name-input"
                    className="text-xs font-medium text-blue-100"
                  >
                    Your name
                  </label>
                  <input
                    id="carrom-white-name-input"
                    data-testid="carrom-white-name-input"
                    type="text"
                    value={whiteName}
                    onChange={(e) => setWhiteName(e.target.value)}
                    placeholder={profile?.name || 'Player 1'}
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                {onlineAction === 'join' && (
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="carrom-room-code-input"
                      className="text-xs font-medium text-blue-100"
                    >
                      Room code
                    </label>
                    <input
                      id="carrom-room-code-input"
                      data-testid="carrom-room-code-input"
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) => {
                        setJoinCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12));
                        if (joinError) setJoinError(null);
                      }}
                      placeholder="e.g. AB7K9Q"
                      maxLength={12}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 font-mono text-sm font-bold tracking-widest text-amber-300 placeholder:text-blue-200/40 placeholder:font-sans placeholder:tracking-normal placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-amber-300 uppercase"
                    />
                  </div>
                )}

                {(joinError || onlineError) && (
                  <div
                    role="alert"
                    data-testid="carrom-online-error"
                    className="rounded-xl bg-rose-950/90 border border-rose-300/65 px-3 py-2 text-xs text-rose-100"
                  >
                    {joinError || onlineError}
                  </div>
                )}
              </div>
            ) : (
              <div key="setup-computer" className="flex flex-col gap-3 ui-panel-enter">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="carrom-white-name-input"
                    className="text-xs font-medium text-blue-100"
                  >
                    Your name
                  </label>
                  <input
                    id="carrom-white-name-input"
                    data-testid="carrom-white-name-input"
                    type="text"
                    value={whiteName}
                    onChange={(e) => setWhiteName(e.target.value)}
                    placeholder={profile?.name || 'Player 1'}
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                {/* Difficulty Selector (no numeric Elo ratings, matching Chess) */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-blue-100">Level</span>
                    <span className="text-[11px] text-amber-200/80">{selectedLevel.description}</span>
                  </div>
                  <SlidingPillGroup
                    activeKey={aiDifficulty}
                    pillClassName="bg-emerald-400 shadow-sm"
                    className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#052654]"
                    role="radiogroup"
                    ariaLabel="Choose computer level"
                  >
                    {CARROM_AI_LEVELS.map((level) => {
                      const selected = aiDifficulty === level.id;
                      return (
                        <button
                          key={level.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`carrom-level-${level.id}`}
                          onClick={() => setAiDifficulty(level.id)}
                          className={`relative z-10 h-9 px-1.5 rounded-lg text-xs font-semibold flex items-center justify-center leading-tight transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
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

                {/* Side Choice (White / Black / Random) — hidden in Tower mode */}
                {matchMode !== 'tower' && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-blue-100">Play as</span>
                  <SlidingPillGroup
                    activeKey={sideChoice}
                    pillClassName="bg-amber-400 shadow-sm"
                    className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
                    role="radiogroup"
                    ariaLabel="Choose coin color"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={sideChoice === 'white'}
                      data-testid="carrom-side-white"
                      onClick={() => setSideChoice('white')}
                      className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        sideChoice === 'white'
                          ? 'text-slate-950'
                          : 'text-blue-100 hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full bg-[#f6ecd2] border border-amber-900/60 shrink-0"
                        aria-hidden="true"
                      />
                      <span>White</span>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={sideChoice === 'black'}
                      data-testid="carrom-side-black"
                      onClick={() => setSideChoice('black')}
                      className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        sideChoice === 'black'
                          ? 'text-slate-950'
                          : 'text-blue-100 hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full bg-[#2a211b] border border-amber-100/50 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Black</span>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={sideChoice === 'random'}
                      data-testid="carrom-side-random"
                      onClick={() => setSideChoice('random')}
                      className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        sideChoice === 'random'
                          ? 'text-slate-950'
                          : 'text-blue-100 hover:bg-white/10'
                      }`}
                    >
                      <Shuffle className="w-3.5 h-3.5 shrink-0" />
                      <span>Random</span>
                    </button>
                  </SlidingPillGroup>
                </div>
                )}
              </div>
            )}

            {/* Match Mode Toggle (hidden when joining an existing online room) */}
            {!(gameMode === 'online' && onlineAction === 'join') && (
            <div className="flex flex-col gap-1.5 ui-panel-enter">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-100">
                <Trophy className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                <span>Match mode</span>
              </span>
              <SlidingPillGroup
                activeKey={matchMode}
                pillClassName="bg-amber-400 shadow-sm"
                className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]"
                role="radiogroup"
                ariaLabel="Carrom match mode"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={matchMode === 'classic'}
                  data-testid="carrom-mode-classic"
                  onClick={() => setMatchMode('classic')}
                  className={`relative z-10 min-h-[42px] px-2 rounded-lg text-xs sm:text-sm font-semibold flex flex-col items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                    matchMode === 'classic'
                      ? 'text-slate-950'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <span>Classic Points</span>
                  <span
                    className={`text-[10px] font-medium ${
                      matchMode === 'classic' ? 'text-slate-900/75' : 'text-blue-200/65'
                    }`}
                  >
                    +3 pt Queen bonus
                  </span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={matchMode === 'tower'}
                  data-testid="carrom-mode-tower"
                  onClick={() => setMatchMode('tower')}
                  className={`relative z-10 min-h-[42px] px-2 rounded-lg text-xs sm:text-sm font-semibold flex flex-col items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                    matchMode === 'tower'
                      ? 'text-slate-950'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <span>Tower</span>
                  <span
                    className={`text-[10px] font-medium ${
                      matchMode === 'tower' ? 'text-slate-900/75' : 'text-blue-200/65'
                    }`}
                  >
                    W=10 · B=5 · Q=50
                  </span>
                </button>
              </SlidingPillGroup>
            </div>
            )}

            {onChangeTheme && (
              <CarromThemePicker value={themeId} onChange={onChangeTheme} />
            )}

            {/* Primary CTA */}
            <button
              type="submit"
              data-testid="carrom-play-button"
              className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
            >
              {gameMode === 'online' && onlineAction === 'join' ? (
                <LogIn className="w-5 h-5" />
              ) : (
                <Play className="w-5 h-5 fill-current" />
              )}
              <span>
                {gameMode === 'online'
                  ? onlineAction === 'create'
                    ? 'Create Room'
                    : 'Join Room'
                  : 'Play Carrom'}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* Carrom Stats Modal */}
      {statsOpen && (() => {
        const aiPlayed = carromStats.vsAi.played;
        const aiWinRate = aiPlayed > 0 ? Math.round((carromStats.vsAi.wins / aiPlayed) * 100) : 0;
        const onlinePlayed = carromStats.online.played;
        const onlineWinRate =
          onlinePlayed > 0 ? Math.round((carromStats.online.wins / onlinePlayed) * 100) : 0;
        const hasAnyStats =
          carromStats.totals.played > 0 ||
          carromStats.totals.coinsPotted > 0 ||
          carromStats.recentMatches.length > 0;
        const handleReset = () => {
          setCarromStats(resetCarromStats());
          setConfirmReset(false);
        };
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
              aria-label="Carrom Stats"
              data-testid="carrom-stats-modal"
              className="ui-modal-card player-card-frame w-full max-w-[440px] rounded-2xl p-5 flex flex-col gap-3.5 max-h-[88dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-amber-300 shrink-0" />
                  <h2 className="font-display text-lg font-bold text-white">Carrom Stats</h2>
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

              <SlidingPillGroup
                activeKey={statsTab}
                pillClassName="bg-amber-400 shadow-sm"
                className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654]"
                role="tablist"
                ariaLabel="Carrom stats mode"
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
                    data-testid={`carrom-stats-tab-${tab.key}`}
                    aria-selected={statsTab === tab.key}
                    onClick={() => setStatsTab(tab.key)}
                    className={`relative z-10 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      statsTab === tab.key ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </SlidingPillGroup>

              {statsTab === 'ai' && (
                <div className="flex flex-col gap-3" data-testid="carrom-stats-card">
                  <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                    <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                      <div className="text-lg font-display font-bold text-white" data-testid="stat-carrom-wins">
                        {carromStats.vsAi.wins}–{carromStats.vsAi.losses}
                      </div>
                      <div className="text-[10px] font-medium text-blue-100/70">
                        Vs Computer ({aiWinRate}%)
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                      <div className="text-lg font-display font-bold text-amber-300">
                        {carromStats.vsAi.currentStreak}
                      </div>
                      <div className="text-[10px] font-medium text-blue-100/70">
                        Streak (Best {carromStats.vsAi.bestStreak})
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                      <div className="text-lg font-display font-bold text-emerald-300" data-testid="stat-carrom-coins">
                        {carromStats.vsAi.coinsPotted || carromStats.totals.coinsPotted}
                      </div>
                      <div className="text-[10px] font-medium text-blue-100/70">
                        {carromStats.vsAi.played > 0 ? 'Coins Potted' : 'Total Coins'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-xs">
                    <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                      <div className="font-bold text-white" data-testid="stat-carrom-ai">
                        {carromStats.totals.vsAi}
                      </div>
                      <div className="text-[10px] text-blue-100/65">Played</div>
                    </div>
                    <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                      <div className="font-bold text-rose-300" data-testid="stat-carrom-queens">
                        {carromStats.vsAi.queensCovered}
                      </div>
                      <div className="text-[10px] text-blue-100/65">Queens Covered</div>
                    </div>
                    <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                      <div className="font-bold text-amber-200" data-testid="stat-carrom-draws">
                        {carromStats.vsAi.draws}
                      </div>
                      <div className="text-[10px] text-blue-100/65">Draws</div>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                    <div className="text-[11px] font-semibold text-blue-100/80 mb-2">
                      Vs Computer by Difficulty
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
                      {CARROM_AI_LEVELS.map((level) => {
                        const rec = carromStats.vsAi.byDifficulty[level.id];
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

                  <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-blue-100/80 mb-2">
                      <span>Lifetime Totals (All Modes)</span>
                      <span className="text-amber-300 tabular-nums" data-testid="stat-carrom-played">
                        {carromStats.totals.played} Played
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-center text-[11px] tabular-nums">
                      <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5 px-1">
                        <div className="font-bold text-emerald-300">{carromStats.totals.wins}</div>
                        <div className="text-[10px] text-blue-100/65">Wins</div>
                      </div>
                      <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5 px-1">
                        <div className="font-bold text-rose-300" data-testid="stat-carrom-losses">{carromStats.totals.losses}</div>
                        <div className="text-[10px] text-blue-100/65">Losses</div>
                      </div>
                      <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5 px-1">
                        <div className="font-bold text-sky-200">{carromStats.totals.coinsPotted}</div>
                        <div className="text-[10px] text-blue-100/65">Coins</div>
                      </div>
                      <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5 px-1">
                        <div className="font-bold text-rose-200">{carromStats.totals.queensCovered}</div>
                        <div className="text-[10px] text-blue-100/65">Queens</div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {statsTab === 'online' && (
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                    <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                      <div className="text-lg font-display font-bold text-white">
                        {carromStats.online.wins}–{carromStats.online.losses}
                      </div>
                      <div className="text-[10px] font-medium text-blue-100/70">
                        W–L ({onlineWinRate}%)
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                      <div className="text-lg font-display font-bold text-amber-300">
                        {carromStats.online.currentStreak}
                      </div>
                      <div className="text-[10px] font-medium text-blue-100/70">
                        Streak (Best {carromStats.online.bestStreak})
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                      <div className="text-lg font-display font-bold text-emerald-300">
                        {carromStats.online.coinsPotted}
                      </div>
                      <div className="text-[10px] font-medium text-blue-100/70">Coins Potted</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-xs">
                    <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                      <div className="font-bold text-white" data-testid="stat-carrom-rooms">
                        {carromStats.totals.online}
                      </div>
                      <div className="text-[10px] text-blue-100/65">Rooms Played</div>
                    </div>
                    <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                      <div className="font-bold text-rose-300">{carromStats.online.queensCovered}</div>
                      <div className="text-[10px] text-blue-100/65">Queens Covered</div>
                    </div>
                    <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                      <div className="font-bold text-amber-200">{carromStats.online.draws}</div>
                      <div className="text-[10px] text-blue-100/65">Draws</div>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                    <div className="text-[11px] font-semibold text-blue-100/80 mb-2">
                      By Format
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
                      {(['classic', 'tower'] as const).map((fmt) => {
                        const rec = carromStats.byMatchMode[fmt];
                        return (
                          <div
                            key={fmt}
                            className="rounded-lg bg-[#041d42] border border-white/10 px-2.5 py-2 flex items-center justify-between"
                          >
                            <span className="font-semibold text-blue-100 capitalize">{fmt}</span>
                            <span className="font-bold text-amber-300">
                              {rec.wins}W / {rec.played}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {statsTab === 'local' && (
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                    <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                      <div className="text-lg font-display font-bold text-white" data-testid="stat-carrom-local">
                        {carromStats.totals.local}
                      </div>
                      <div className="text-[10px] font-medium text-blue-100/70">Played</div>
                    </div>
                    <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                      <div className="text-lg font-display font-bold text-amber-300">
                        {carromStats.local.whiteWins}
                      </div>
                      <div className="text-[10px] font-medium text-blue-100/70">White Wins</div>
                    </div>
                    <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                      <div className="text-lg font-display font-bold text-sky-300">
                        {carromStats.local.blackWins}
                      </div>
                      <div className="text-[10px] font-medium text-blue-100/70">Black Wins</div>
                    </div>
                  </div>
                  <p className="text-[11px] text-blue-100/70 text-center">
                    Local pass-and-play matches are tracked separately from Vs Computer and Online streaks.
                  </p>
                </div>
              )}

              {carromStats.recentMatches.length > 0 && (
                <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                  <div className="text-[11px] font-semibold text-blue-100/80 mb-1.5">
                    Recent Matches
                  </div>
                  <div className="divide-y divide-white/10 text-xs max-h-[210px] overflow-y-auto pr-0.5">
                    {carromStats.recentMatches.map((m) => {
                      const badgeLabel =
                        m.mode === 'online'
                          ? `Online · ${m.matchMode === 'tower' ? 'Tower' : 'Classic'}`
                          : m.mode === 'computer'
                            ? `Vs Computer · ${m.matchMode === 'tower' ? 'Tower' : 'Classic'}`
                            : `Local · ${m.matchMode === 'tower' ? 'Tower' : 'Classic'}`;
                      const badgeTone =
                        m.mode === 'online'
                          ? 'bg-sky-500/20 text-sky-200'
                          : m.mode === 'computer'
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'bg-blue-400/15 text-blue-100';
                      const resTone =
                        m.result === 'win'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : m.result === 'loss'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-200';
                      return (
                        <div key={m.id} className="py-1.5 flex items-center justify-between gap-2 tabular-nums">
                          <div className="min-w-0 flex flex-col gap-0.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-white truncate">{m.opponentLabel}</span>
                              <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${resTone}`}>
                                {m.result}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-blue-200/65 flex-wrap">
                              <span className={`px-1.5 py-0.5 rounded font-semibold ${badgeTone}`}>
                                {badgeLabel}
                              </span>
                              <span>{m.coinsPotted} coins</span>
                              {m.queenCovered && <span className="text-rose-300">· Queen</span>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {confirmReset ? (
                <div className="rounded-xl bg-rose-950/60 border border-rose-400/50 p-3 flex flex-col gap-2">
                  <p className="text-xs text-rose-100 text-center">
                    Reset all saved Carrom stats? This cannot be undone.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[40px] rounded-lg bg-[#052654] border border-white/20 text-xs font-semibold text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-testid="carrom-stats-reset-confirm"
                      onClick={handleReset}
                      className="min-h-[40px] rounded-lg bg-rose-500 hover:bg-rose-400 text-xs font-bold text-white cursor-pointer"
                    >
                      Reset Stats
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="carrom-stats-reset-btn"
                  disabled={!hasAnyStats}
                  onClick={() => setConfirmReset(true)}
                  className="w-full min-h-[40px] rounded-xl bg-[#052654] hover:bg-[#083875] disabled:opacity-40 disabled:cursor-not-allowed border border-white/20 text-xs font-semibold text-blue-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Stats</span>
                </button>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
