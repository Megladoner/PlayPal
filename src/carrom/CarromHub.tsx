import { ArrowLeft, Bot, Link2, LogIn, Play, Shuffle, Trophy, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import { SlidingPillGroup } from '../components/SlidingPill';
import type { UserProfile } from '../profile/profileStore';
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
        sideChoice === 'random'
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
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col justify-center items-center px-4 pt-14 pb-6 sm:py-6 sm:px-6 lg:px-10 overflow-x-hidden">
      {/* Top-left corner back button */}
      <button
        type="button"
        data-testid="carrom-hub-back-home"
        onClick={onBackHome}
        className="absolute top-3 left-3 sm:top-5 sm:left-5 z-20 h-10 sm:h-11 px-3.5 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
      >
        <ArrowLeft className="w-4 h-4 shrink-0" />
        <span>Home</span>
      </button>

      {/* Top-right corner profile button */}
      {onOpenProfile && profile && (
        <div className="absolute top-3 right-3 sm:top-5 sm:right-5 z-20">
          <ProfileButton profile={profile} onClick={onOpenProfile} />
        </div>
      )}

      <div className="w-full max-w-[540px] flex flex-col items-center gap-5 sm:gap-6 ui-screen-enter">
        {/* Centered Top Brand Header */}
        <header className="w-full flex flex-col items-center gap-1">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to PlayPal home"
            className="cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 transition-opacity hover:opacity-90"
          >
            <PlayPalLogo size="md" />
          </button>
          <span className="font-display text-sm font-semibold tracking-wide text-amber-300">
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

                {/* Side Choice (White / Black / Random) */}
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
                  aria-checked={matchMode === 'first-to-clear'}
                  data-testid="carrom-mode-clear"
                  onClick={() => setMatchMode('first-to-clear')}
                  className={`relative z-10 min-h-[42px] px-2 rounded-lg text-xs sm:text-sm font-semibold flex flex-col items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                    matchMode === 'first-to-clear'
                      ? 'text-slate-950'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <span>First to Clear</span>
                  <span
                    className={`text-[10px] font-medium ${
                      matchMode === 'first-to-clear' ? 'text-slate-900/75' : 'text-blue-200/65'
                    }`}
                  >
                    Pot all 9 coins first
                  </span>
                </button>
              </SlidingPillGroup>
            </div>
            )}

            {onChangeTheme && (
              <CarromThemePicker value={themeId} onChange={onChangeTheme} />
            )}

            {/* Quick rules note */}
            <div className="rounded-xl bg-[#052654]/85 border border-white/10 px-3 py-2.5 text-[11px] text-blue-100/85 leading-relaxed">
              {gameMode === 'online'
                ? 'Share the room link for 2 players + up to 3 spectators with live chat and host seat swap.'
                : 'Swipe the striker sideways to slide, pull back to aim & charge, then release. Valid pots keep your turn; cover the red Queen on your next shot.'}
            </div>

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
    </div>
  );
}
