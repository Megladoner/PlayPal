import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bot,
  ChevronRight,
  Clock,
  History,
  Link2,
  Play,
  RotateCcw,
  RotateCw,
  Shuffle,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import { SlidingPillGroup } from '../components/SlidingPill';
import type { UserProfile } from '../profile/profileStore';
import { STATS_MERGED_EVENT, STATS_UPDATED_EVENT } from '../sync/events';
import {
  computeChessDetailedStats,
  formatChessDuration,
  formatChessEndReason,
  formatChessGameDateGroup,
  formatChessGameTime,
  formatChessModeLabel,
  formatChessResultLabel,
  loadChessStats,
  resetChessStats,
  type ChessStatsStore,
  type SavedChessGame,
} from './chessStats';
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
  onOpenSavedChessGame?: (game: SavedChessGame) => void;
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
  onOpenSavedChessGame,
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
  const [statsOpen, setStatsOpen] = useState(false);
  const [showReplays, setShowReplays] = useState(false);
  const [statsTab, setStatsTab] = useState<'ai' | 'online' | 'local'>('ai');
  const [confirmReset, setConfirmReset] = useState(false);
  const [chessStats, setChessStats] = useState<ChessStatsStore>(() => loadChessStats());

  const handleOpenStats = () => {
    setChessStats(loadChessStats());
    setShowReplays(false);
    setConfirmReset(false);
    setStatsOpen(true);
  };

  const handleConfirmResetStats = () => {
    const next = resetChessStats();
    setChessStats(next);
    setConfirmReset(false);
  };

  useEffect(() => {
    const refresh = () => setChessStats(loadChessStats());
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
        setShowReplays(false);
        setConfirmReset(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [statsOpen]);

  const detailed = useMemo(() => computeChessDetailedStats(chessStats), [chessStats]);

  const replayGroups = useMemo(() => {
    const sorted = [...chessStats.recentGames].sort((a, b) => b.playedAt - a.playedAt);
    const groups: { label: string; games: SavedChessGame[] }[] = [];
    const nowMs = Date.now();
    for (const game of sorted) {
      const label = formatChessGameDateGroup(game.playedAt, nowMs);
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.games.push(game);
      } else {
        groups.push({ label, games: [game] });
      }
    }
    return groups;
  }, [chessStats.recentGames]);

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

        <div className="flex items-center gap-2 min-w-0 justify-end">
          <button
            type="button"
            data-testid="chess-hub-stats-btn"
            onClick={handleOpenStats}
            className="h-10 sm:h-11 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-amber-300/60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <BarChart3 className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Stats</span>
          </button>

          {onOpenProfile && (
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

      {/* Chess Stats & Replays Modal */}
      {statsOpen && (
        <div
          className="ui-modal-backdrop fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => {
            setStatsOpen(false);
            setShowReplays(false);
            setConfirmReset(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={showReplays ? 'Chess Replays' : 'Chess Stats'}
            data-testid="chess-stats-modal"
            className="ui-modal-card player-card-frame w-full max-w-[440px] rounded-2xl p-5 flex flex-col gap-3.5 max-h-[88dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 min-w-0">
                {showReplays ? (
                  <button
                    type="button"
                    data-testid="chess-replays-back"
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
                  {showReplays ? 'Chess Replays' : 'Chess Stats'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close stats"
                onClick={() => {
                  setStatsOpen(false);
                  setShowReplays(false);
                  setConfirmReset(false);
                }}
                className="w-8 h-8 rounded-lg bg-[#052654] hover:bg-[#083875] text-blue-100 inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!showReplays ? (
              (() => {
                const aiDecided = detailed.computer.wins + detailed.computer.losses;
                const aiWinRate = aiDecided > 0 ? Math.round((detailed.computer.wins / aiDecided) * 100) : 0;
                const onlineDecided = detailed.online.wins + detailed.online.losses;
                const onlineWinRate = onlineDecided > 0 ? Math.round((detailed.online.wins / onlineDecided) * 100) : 0;
                const renderRecentList = (games: SavedChessGame[], emptyText: string) => (
                  <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[11px] font-semibold text-blue-100/80">
                        Recent Matches
                      </span>
                      <span className="text-[10px] text-blue-200/65 tabular-nums">
                        {games.length} saved
                      </span>
                    </div>
                    {games.length === 0 ? (
                      <div className="text-xs text-blue-200/65 text-center py-4">{emptyText}</div>
                    ) : (
                      <div className="divide-y divide-white/10 text-xs max-h-[210px] overflow-y-auto pr-0.5">
                        {games.slice(0, 12).map((game) => {
                          const outcomeStyle =
                            game.outcome === 'win'
                              ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
                              : game.outcome === 'loss'
                                ? 'text-rose-300 bg-rose-500/15 border-rose-400/35'
                                : 'text-amber-300 bg-amber-500/15 border-amber-400/35';
                          const fullMoves = Math.ceil(game.movesSan.length / 2);
                          const duration = formatChessDuration(game.durationMs);
                          const isClickable = Boolean(onOpenSavedChessGame);
                          return (
                            <button
                              key={game.id}
                              type="button"
                              disabled={!isClickable}
                              onClick={() => {
                                setStatsOpen(false);
                                setShowReplays(false);
                                onOpenSavedChessGame?.(game);
                              }}
                              className="w-full py-2 first:pt-0.5 last:pb-0.5 flex items-center justify-between gap-2 text-left hover:bg-white/5 disabled:hover:bg-transparent rounded-md px-1 -mx-1 transition-colors cursor-pointer disabled:cursor-default"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-semibold text-white truncate">
                                    vs {game.opponentName}
                                  </span>
                                  {game.timeControlLabel && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#041d42] border border-white/10 text-[9px] font-semibold text-blue-200/80 shrink-0">
                                      {game.timeControlLabel}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-blue-200/70 tabular-nums mt-0.5">
                                  {formatChessEndReason(game.endReason)} · {fullMoves} {fullMoves === 1 ? 'move' : 'moves'}
                                  {duration ? ` · ${duration}` : ''} · {game.playerSide === 'w' ? 'White' : 'Black'}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${outcomeStyle}`}>
                                  {formatChessResultLabel(game.outcome)}
                                </span>
                                {isClickable && <ChevronRight className="w-3.5 h-3.5 text-blue-200/60" />}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
                const renderEndingsGrid = (endings: typeof detailed.computer.endings) => (
                  <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                    <div className="text-[11px] font-semibold text-blue-100/80 mb-2">
                      By Ending
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-center tabular-nums text-xs">
                      <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5 px-1">
                        <div className="font-bold text-emerald-300">{endings.checkmate}</div>
                        <div className="text-[9px] text-blue-100/65">Mate</div>
                      </div>
                      <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5 px-1">
                        <div className="font-bold text-rose-300">{endings.resign}</div>
                        <div className="text-[9px] text-blue-100/65">Resign</div>
                      </div>
                      <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5 px-1">
                        <div className="font-bold text-amber-300">{endings.timeout}</div>
                        <div className="text-[9px] text-blue-100/65">Flag</div>
                      </div>
                      <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5 px-1">
                        <div className="font-bold text-sky-200">{endings.draw + endings.disconnect}</div>
                        <div className="text-[9px] text-blue-100/65">Draw/DC</div>
                      </div>
                    </div>
                  </div>
                );

                return (
                  <div className="flex flex-col gap-3" data-testid="chess-stats-card">
                    <SlidingPillGroup
                      activeKey={statsTab}
                      role="tablist"
                      ariaLabel="Chess stats view"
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
                            <div className="text-lg font-display font-bold text-white" data-testid="stat-chess-wins">
                              {detailed.computer.wins}–{detailed.computer.losses}
                            </div>
                            <div className="text-[10px] font-medium text-blue-100/70">
                              W–L ({aiWinRate}%)
                            </div>
                          </div>
                          <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                            <div className="text-lg font-display font-bold text-amber-300">
                              {detailed.computer.currentStreak}
                            </div>
                            <div className="text-[10px] font-medium text-blue-100/70">
                              Streak (Best {detailed.computer.bestStreak})
                            </div>
                          </div>
                          <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                            <div className="text-lg font-display font-bold text-emerald-300">
                              {detailed.computer.endings.checkmate}
                            </div>
                            <div className="text-[10px] font-medium text-blue-100/70">Checkmates</div>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-xs">
                          <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                            <div className="font-bold text-white" data-testid="stat-chess-ai">
                              {detailed.computer.played}
                            </div>
                            <div className="text-[10px] text-blue-100/65">Played</div>
                          </div>
                          <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                            <div className="font-bold text-amber-200" data-testid="stat-chess-draws">
                              {detailed.computer.draws}
                            </div>
                            <div className="text-[10px] text-blue-100/65">Draws</div>
                          </div>
                          <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                            <div className="font-bold text-sky-200">{detailed.computer.avgMoves}</div>
                            <div className="text-[10px] text-blue-100/65">Avg Moves</div>
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                          <div className="text-[11px] font-semibold text-blue-100/80 mb-2">
                            Vs Computer by Level
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
                            {CHESS_AI_LEVELS.map((lvl, idx) => {
                              const rec = detailed.computer.byLevel[idx] ?? { wins: 0, losses: 0, draws: 0 };
                              return (
                                <div
                                  key={lvl.id}
                                  className="rounded-lg bg-[#041d42] border border-white/10 px-2.5 py-1.5 flex items-center justify-between gap-2"
                                >
                                  <span className="font-semibold text-blue-100 truncate">{lvl.label}</span>
                                  <span className="font-bold text-white shrink-0">
                                    <span className="text-emerald-300">{rec.wins}</span>–
                                    <span className="text-rose-300">{rec.losses}</span>
                                    {rec.draws > 0 && (
                                      <span className="text-amber-300">–{rec.draws}</span>
                                    )}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {renderEndingsGrid(detailed.computer.endings)}

                        <div className="rounded-xl bg-[#052654] border border-white/15 p-3">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-blue-100/80 mb-2">
                            <span>Lifetime Totals (All Modes)</span>
                            <span className="text-amber-300 tabular-nums" data-testid="stat-chess-played">
                              {chessStats.totals.played} Played
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 text-center tabular-nums text-xs">
                            <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5">
                              <div className="font-bold text-emerald-300">{chessStats.totals.wins}</div>
                              <div className="text-[10px] text-blue-100/65">Wins</div>
                            </div>
                            <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5">
                              <div className="font-bold text-rose-300" data-testid="stat-chess-losses">
                                {chessStats.totals.losses}
                              </div>
                              <div className="text-[10px] text-blue-100/65">Losses</div>
                            </div>
                            <div className="rounded-lg bg-[#041d42] border border-white/10 py-1.5">
                              <div className="font-bold text-amber-300">{chessStats.totals.draws}</div>
                              <div className="text-[10px] text-blue-100/65">Draws</div>
                            </div>
                          </div>
                        </div>

                        {renderRecentList(detailed.computer.recentGames, 'No Vs Computer games yet.')}
                      </div>
                    )}

                    {statsTab === 'online' && (
                      <div className="flex flex-col gap-3">
                        <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                          <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                            <div className="text-lg font-display font-bold text-white">
                              {detailed.online.wins}–{detailed.online.losses}
                            </div>
                            <div className="text-[10px] font-medium text-blue-100/70">
                              W–L ({onlineWinRate}%)
                            </div>
                          </div>
                          <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                            <div className="text-lg font-display font-bold text-amber-300">
                              {detailed.online.currentStreak}
                            </div>
                            <div className="text-[10px] font-medium text-blue-100/70">
                              Streak (Best {detailed.online.bestStreak})
                            </div>
                          </div>
                          <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                            <div className="text-lg font-display font-bold text-emerald-300">
                              {detailed.online.endings.checkmate}
                            </div>
                            <div className="text-[10px] font-medium text-blue-100/70">Checkmates</div>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-center tabular-nums text-xs">
                          <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                            <div className="font-bold text-white" data-testid="stat-chess-rooms">
                              {detailed.online.played}
                            </div>
                            <div className="text-[10px] text-blue-100/65">Played</div>
                          </div>
                          <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                            <div className="font-bold text-amber-200">{detailed.online.draws}</div>
                            <div className="text-[10px] text-blue-100/65">Draws</div>
                          </div>
                          <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                            <div className="font-bold text-sky-200">{detailed.online.avgMoves}</div>
                            <div className="text-[10px] text-blue-100/65">Avg Moves</div>
                          </div>
                        </div>

                        {renderEndingsGrid(detailed.online.endings)}
                        {renderRecentList(detailed.online.recentGames, 'No online room games yet.')}
                      </div>
                    )}

                    {statsTab === 'local' && (
                      <div className="flex flex-col gap-3">
                        <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                          <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                            <div className="text-lg font-display font-bold text-white" data-testid="stat-chess-local">
                              {detailed.local.played}
                            </div>
                            <div className="text-[10px] font-medium text-blue-100/70">Played</div>
                          </div>
                          <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                            <div className="text-lg font-display font-bold text-emerald-300">
                              {detailed.local.whiteWins}
                            </div>
                            <div className="text-[10px] font-medium text-blue-100/70">White Wins</div>
                          </div>
                          <div className="rounded-xl bg-[#052654] border border-white/15 py-2.5 px-2">
                            <div className="text-lg font-display font-bold text-sky-200">
                              {detailed.local.blackWins}
                            </div>
                            <div className="text-[10px] font-medium text-blue-100/70">Black Wins</div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-center tabular-nums text-xs">
                          <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                            <div className="font-bold text-amber-200">{detailed.local.draws}</div>
                            <div className="text-[10px] text-blue-100/65">Draws</div>
                          </div>
                          <div className="rounded-xl bg-[#052654]/75 border border-white/10 py-2 px-1.5">
                            <div className="font-bold text-sky-200">{detailed.local.avgMoves}</div>
                            <div className="text-[10px] text-blue-100/65">Avg Moves</div>
                          </div>
                        </div>

                        {renderEndingsGrid(detailed.local.endings)}
                        {renderRecentList(detailed.local.recentGames, 'No local pass-and-play games yet.')}
                      </div>
                    )}

                    <button
                      type="button"
                      data-testid="chess-replays-button"
                      onClick={() => setShowReplays(true)}
                      className="w-full h-10 px-3 rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/15 flex items-center justify-between gap-2 text-xs font-semibold text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <History className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span>All Replays</span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-blue-200/85 tabular-nums shrink-0">
                        <span>{chessStats.recentGames.length}</span>
                        <ChevronRight className="w-4 h-4 text-blue-200/70" />
                      </span>
                    </button>

                    {confirmReset ? (
                      <div className="rounded-xl bg-rose-950/60 border border-rose-400/50 p-3 flex flex-col gap-2">
                        <p className="text-xs text-rose-100 text-center">
                          Reset all saved Chess stats and replays? This cannot be undone.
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
                        disabled={chessStats.totals.played === 0 && chessStats.recentGames.length === 0}
                        onClick={() => setConfirmReset(true)}
                        className="w-full h-10 rounded-xl bg-[#052654] hover:bg-[#083875] disabled:opacity-40 disabled:cursor-not-allowed border border-white/20 text-xs font-semibold text-blue-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset Stats</span>
                      </button>
                    )}
                  </div>
                );
              })()
            ) : (
              <div className="flex flex-col gap-3 ui-slide-left" data-testid="chess-replays-section">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="text-xs font-medium text-blue-200/80">
                    Sorted by date &amp; time (newest first)
                  </div>
                  <div className="text-xs font-bold text-amber-300 tabular-nums shrink-0">
                    {chessStats.recentGames.length} Saved
                  </div>
                </div>

                {replayGroups.length === 0 ? (
                  <div className="rounded-2xl bg-[#052654] border border-white/15 px-4 py-8 text-center text-xs text-blue-200/75">
                    No finished chess games yet.
                  </div>
                ) : (
                  <div className="flex flex-col gap-3" data-testid="chess-recent-games">
                    {replayGroups.map((group) => (
                      <div key={group.label} className="flex flex-col gap-1.5">
                        <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-amber-300/90">
                          {group.label}
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {group.games.map((game) => {
                            const resultColor =
                              game.outcome === 'win'
                                ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
                                : game.outcome === 'loss'
                                  ? 'text-rose-300 bg-rose-500/15 border-rose-400/35'
                                  : 'text-amber-300 bg-amber-500/15 border-amber-400/35';
                            const fullMoves = Math.ceil(game.movesSan.length / 2);
                            const duration = formatChessDuration(game.durationMs);
                            const isClickable = Boolean(onOpenSavedChessGame);
                            return (
                              <button
                                key={game.id}
                                type="button"
                                disabled={!isClickable}
                                onClick={() => {
                                  setStatsOpen(false);
                                  setShowReplays(false);
                                  onOpenSavedChessGame?.(game);
                                }}
                                data-testid={`chess-recent-game-${game.id}`}
                                className="w-full rounded-2xl bg-[#052654] hover:bg-[#083875] disabled:hover:bg-[#052654] border border-white/15 px-3 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                              >
                                <div className="min-w-0 flex-1 flex flex-col gap-1">
                                  <div className="flex items-center justify-between gap-2 min-w-0">
                                    <span className="text-sm font-bold text-white truncate">
                                      vs {game.opponentName}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${resultColor}`}
                                    >
                                      {formatChessResultLabel(game.outcome)}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-blue-200/85">
                                    <span className="font-semibold text-sky-200">
                                      {formatChessModeLabel(game.mode)}
                                    </span>
                                    {game.timeControlLabel && (
                                      <span>· {game.timeControlLabel}</span>
                                    )}
                                    <span>· {formatChessEndReason(game.endReason)}</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-blue-200/70 tabular-nums">
                                    <span>{formatChessGameTime(game.playedAt)}</span>
                                    <span>· {fullMoves} {fullMoves === 1 ? 'move' : 'moves'}</span>
                                    {duration && <span>· {duration}</span>}
                                    <span className="capitalize">
                                      · {game.playerSide === 'w' ? 'White' : 'Black'}
                                    </span>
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
      )}
    </div>
  );
}
