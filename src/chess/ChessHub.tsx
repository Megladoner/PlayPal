import { AlertTriangle, ArrowLeft, Bot, Clock, Link2, Play, RotateCw, Shuffle, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import { SlidingPillGroup } from '../components/SlidingPill';
import type { UserProfile } from '../profile/profileStore';
import { sanitizeChessRoomCode } from './onlineProtocol';
import {
  CHESS_AI_LEVELS,
  getChessAiLevel,
  type ChessAiLevelId,
} from './stockfishEngine';
import { BoardThemePicker } from './BoardThemePicker';
import type { BoardThemeId } from './boardThemes';
import { TIME_CONTROLS, type TimeControlId } from './timeControl';

export type ChessMode = 'local' | 'computer' | 'online';
export type SideChoice = 'white' | 'black' | 'random';

export interface ChessMatchConfig {
  mode: ChessMode;
  playerName: string;
  opponentName: string;
  playerSide: 'w' | 'b';
  sideChoice: SideChoice;
  faceToFace: boolean;
  aiLevelId: ChessAiLevelId;
  timeControlId: TimeControlId;
}

interface ChessHubProps {
  profile: UserProfile;
  initialMode: ChessMode;
  initialPlayerName: string;
  initialOpponentName: string;
  initialSideChoice: SideChoice;
  initialFaceToFace: boolean;
  initialAiLevelId: ChessAiLevelId;
  initialTimeControlId: TimeControlId;
  boardTheme: BoardThemeId;
  onBoardThemeChange: (themeId: BoardThemeId) => void;
  onlineError?: string | null;
  initialOnlineJoinCode?: string;
  onCreateOnlineRoom: (opts: {
    playerName: string;
    timeControlId: TimeControlId;
  }) => void;
  onJoinOnlineRoom: (opts: { playerName: string; roomCode: string }) => void;
  onStartGame: (config: ChessMatchConfig) => void;
  onBackHome: () => void;
  onOpenProfile?: () => void;
}

export function ChessHub({
  profile,
  initialMode,
  initialPlayerName,
  initialOpponentName,
  initialSideChoice,
  initialFaceToFace,
  initialAiLevelId,
  initialTimeControlId,
  boardTheme,
  onBoardThemeChange,
  onlineError,
  initialOnlineJoinCode = '',
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onStartGame,
  onBackHome,
  onOpenProfile,
}: ChessHubProps) {
  const [mode, setMode] = useState<ChessMode>(initialMode);
  const [playerName, setPlayerName] = useState<string>(initialPlayerName);
  const [opponentName, setOpponentName] = useState<string>(initialOpponentName);
  const [sideChoice, setSideChoice] = useState<SideChoice>(initialSideChoice);
  const [faceToFace, setFaceToFace] = useState<boolean>(initialFaceToFace);
  const [aiLevelId, setAiLevelId] = useState<ChessAiLevelId>(initialAiLevelId);
  const [timeControlId, setTimeControlId] = useState<TimeControlId>(initialTimeControlId);
  const [onlineAction, setOnlineAction] = useState<'create' | 'join'>(
    initialOnlineJoinCode ? 'join' : 'create',
  );
  const [joinCode, setJoinCode] = useState<string>(initialOnlineJoinCode);
  const [localJoinError, setLocalJoinError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const resolvedPlayerName =
      playerName.trim().slice(0, 18) || profile.name.trim().slice(0, 18) || 'Player 1';

    if (mode === 'online') {
      if (onlineAction === 'create') {
        setLocalJoinError(null);
        onCreateOnlineRoom({
          playerName: resolvedPlayerName,
          timeControlId,
        });
      } else {
        const clean = sanitizeChessRoomCode(joinCode);
        if (!clean) {
          setLocalJoinError('Enter a valid room code (4–12 letters/numbers).');
          return;
        }
        setLocalJoinError(null);
        onJoinOnlineRoom({
          playerName: resolvedPlayerName,
          roomCode: clean,
        });
      }
      return;
    }
    const selectedLevel = getChessAiLevel(aiLevelId);
    const resolvedOpponentName =
      mode === 'computer'
        ? `Stockfish (${selectedLevel.label})`
        : opponentName.trim().slice(0, 18) || 'Player 2';
    const playerSide: 'w' | 'b' =
      sideChoice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : sideChoice === 'white' ? 'w' : 'b';

    onStartGame({
      mode,
      playerName: resolvedPlayerName,
      opponentName: resolvedOpponentName,
      playerSide,
      sideChoice,
      faceToFace: mode === 'local' ? faceToFace : false,
      aiLevelId,
      timeControlId,
    });
  };

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-4 py-3 sm:py-5 sm:px-6 lg:px-10 overflow-x-hidden">
      {/* Top non-overlapping header row */}
      <nav className="w-full max-w-[1360px] flex items-center justify-between gap-2 shrink-0 z-20 mb-2 sm:mb-3">
        <button
          type="button"
          data-testid="chess-hub-back-home"
          onClick={onBackHome}
          className="h-10 sm:h-11 px-3 sm:px-3.5 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Home</span>
        </button>

        {onOpenProfile && (
          <div className="min-w-0 flex justify-end">
            <ProfileButton profile={profile} onClick={onOpenProfile} />
          </div>
        )}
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
            Chess
          </span>
        </header>

        {/* Centered Match Setup */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full">
          {/* Launch Panel */}
          <div className="player-card-frame rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
            {/* Mode Tabs */}
            <SlidingPillGroup
              activeKey={mode}
              pillClassName="bg-amber-400 shadow-sm"
              className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
              role="tablist"
              ariaLabel="Chess game mode"
            >
              <button
                type="button"
                role="tab"
                data-testid="chess-tab-local"
                aria-selected={mode === 'local'}
                onClick={() => setMode('local')}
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
                data-testid="chess-tab-computer"
                aria-selected={mode === 'computer'}
                onClick={() => setMode('computer')}
                className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-[11px] sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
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
                data-testid="chess-tab-online"
                aria-selected={mode === 'online'}
                onClick={() => {
                  setMode('online');
                  setLocalJoinError(null);
                }}
                className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'online'
                    ? 'text-slate-950'
                    : 'text-blue-100 hover:bg-white/10'
                }`}
              >
                <Link2 className="w-4 h-4 shrink-0" />
                <span>Online</span>
              </button>
            </SlidingPillGroup>

            {/* Player Names Row */}
            {mode === 'local' ? (
              <div key="names-local" className="grid grid-cols-1 sm:grid-cols-2 gap-3 ui-panel-enter">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="chess-player-name-input"
                    className="text-xs font-medium text-blue-100"
                  >
                    Your name
                  </label>
                  <input
                    id="chess-player-name-input"
                    type="text"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    placeholder={profile.name || 'Enter your name'}
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="chess-opponent-name-input"
                    className="text-xs font-medium text-blue-100"
                  >
                    Opponent name
                  </label>
                  <input
                    id="chess-opponent-name-input"
                    type="text"
                    value={opponentName}
                    onChange={(e) => setOpponentName(e.target.value)}
                    placeholder="Player 2"
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="chess-player-name-input"
                    className="text-xs font-medium text-blue-100"
                  >
                    Your name
                  </label>
                  <input
                    id="chess-player-name-input"
                    type="text"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    placeholder={profile.name || 'Enter your name'}
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                {/* Computer Level Selector (Vs Computer mode only) */}
                {mode === 'computer' && (
                  <div className="flex flex-col gap-1.5 ui-panel-enter">
                    <span className="text-xs font-medium text-blue-100">Level</span>
                    <SlidingPillGroup
                      activeKey={aiLevelId}
                      pillClassName="bg-emerald-400 shadow-sm"
                      className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#052654]"
                      role="radiogroup"
                      ariaLabel="Choose computer level"
                    >
                      {CHESS_AI_LEVELS.map((level) => {
                        const selected = aiLevelId === level.id;
                        const isGm = level.id === 'grandmaster';
                        return (
                          <button
                            key={level.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            data-testid={`chess-level-${level.id}`}
                            onClick={() => setAiLevelId(level.id)}
                            className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold flex items-center justify-center leading-tight transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                              isGm ? 'col-span-2 sm:col-span-2' : ''
                            } ${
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
                )}
              </>
            )}

            {mode === 'online' && (
              <div className="flex flex-col gap-3 ui-panel-enter">
                <SlidingPillGroup
                  activeKey={onlineAction}
                  pillClassName="bg-sky-400 shadow-sm"
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]"
                  role="radiogroup"
                  ariaLabel="Online action"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={onlineAction === 'create'}
                    data-testid="chess-online-mode-create"
                    onClick={() => {
                      setOnlineAction('create');
                      setLocalJoinError(null);
                    }}
                    className={`relative z-10 h-9 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                      onlineAction === 'create'
                        ? 'text-slate-950'
                        : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    Create room
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={onlineAction === 'join'}
                    data-testid="chess-online-mode-join"
                    onClick={() => {
                      setOnlineAction('join');
                      setLocalJoinError(null);
                    }}
                    className={`relative z-10 h-9 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                      onlineAction === 'join'
                        ? 'text-slate-950'
                        : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    Join by code
                  </button>
                </SlidingPillGroup>

                {onlineAction === 'join' && (
                  <div className="flex flex-col gap-1 ui-panel-enter">
                    <label
                      htmlFor="chess-join-code-input"
                      className="text-xs font-medium text-blue-100"
                    >
                      Room code
                    </label>
                    <input
                      id="chess-join-code-input"
                      data-testid="chess-join-code-input"
                      type="text"
                      value={joinCode}
                      onChange={(e) => {
                        setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                        setLocalJoinError(null);
                      }}
                      placeholder="e.g. K7M4PX"
                      maxLength={12}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 font-mono tracking-widest text-sm font-bold text-white placeholder:font-sans placeholder:tracking-normal placeholder:font-normal placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </div>
                )}

                {(localJoinError || onlineError) && (
                  <div
                    role="alert"
                    data-testid="chess-online-error"
                    className="rounded-xl bg-rose-950/90 border border-rose-300/70 px-3 py-2 flex items-center gap-2 text-xs text-rose-100 ui-panel-enter"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
                    <span>{localJoinError || onlineError}</span>
                  </div>
                )}
              </div>
            )}

            {/* Time Control Selector (local, computer, and online create) */}
            {(mode !== 'online' || onlineAction === 'create') && (
              <div className="flex flex-col gap-1.5 ui-panel-enter">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-100">
                  <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                  <span>Time control</span>
                </span>
                <SlidingPillGroup
                  activeKey={timeControlId}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#052654]"
                  role="radiogroup"
                  ariaLabel="Choose time control"
                >
                  {TIME_CONTROLS.map((tc) => {
                    const selected = timeControlId === tc.id;
                    const isNone = tc.id === 'none';
                    return (
                      <button
                        key={tc.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-testid={`chess-time-${tc.id}`}
                        onClick={() => setTimeControlId(tc.id)}
                        className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold flex items-center justify-center tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 whitespace-nowrap ${
                          isNone ? 'col-span-2' : ''
                        } ${
                          selected
                            ? 'text-slate-950'
                            : 'text-blue-100 hover:bg-white/10'
                        }`}
                      >
                        {tc.label}
                      </button>
                    );
                  })}
                </SlidingPillGroup>
              </div>
            )}

            {/* Side Picker (local and computer modes only; online rooms are always randomized) */}
            {mode !== 'online' && (
              <div className="flex flex-col gap-1.5 ui-panel-enter">
                <span className="text-xs font-medium text-blue-100">Your side</span>
                <SlidingPillGroup
                  activeKey={sideChoice}
                  pillClassName="bg-sky-400 shadow-sm"
                  className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
                  role="radiogroup"
                  ariaLabel="Choose your chess side"
                >
                  {(
                    [
                      { value: 'white', label: 'White' },
                      { value: 'black', label: 'Black' },
                      { value: 'random', label: 'Random' },
                    ] as const
                  ).map(({ value, label }) => {
                    const selected = sideChoice === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-testid={`chess-side-${value}`}
                        onClick={() => setSideChoice(value)}
                        className={`relative z-10 h-9 px-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                          selected
                            ? 'text-slate-950'
                            : 'text-blue-100 hover:bg-white/10'
                        }`}
                      >
                        {value === 'random' ? (
                          <Shuffle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <span
                            className={`inline-block w-3 h-3 rounded-full border shrink-0 ${
                              value === 'white'
                                ? 'bg-white border-slate-300'
                                : 'bg-slate-900 border-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </SlidingPillGroup>
              </div>
            )}

            {/* Board Theme Picker */}
            <BoardThemePicker value={boardTheme} onChange={onBoardThemeChange} />

            {/* Face-to-face toggle (Local mode only) */}
            {mode === 'local' && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[#052654] px-3 py-2.5 border border-white/15 ui-panel-enter">
                <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-white">
                  <RotateCw className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                  <span>Face-to-face</span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={faceToFace}
                  aria-label="Face-to-face"
                  data-testid="chess-face-to-face-toggle"
                  onClick={() => setFaceToFace((prev) => !prev)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                    faceToFace
                      ? 'bg-emerald-400 border-emerald-200'
                      : 'bg-slate-700 border-white/25'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      faceToFace ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Primary CTA */}
            <button
              type="submit"
              data-testid={
                mode === 'online'
                  ? onlineAction === 'create'
                    ? 'chess-online-create-submit'
                    : 'chess-online-join-submit'
                  : 'chess-play-button'
              }
              className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
            >
              {mode === 'online' ? (
                <>
                  <Link2 className="w-5 h-5" />
                  <span>{onlineAction === 'create' ? 'Create room' : 'Join room'}</span>
                </>
              ) : (
                <>
                  <Play className="w-5 h-5 fill-current" />
                  <span>Play Chess</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
