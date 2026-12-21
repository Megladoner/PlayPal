import { ArrowLeft, Bot, Link2, Play, Shuffle, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import type { UserProfile } from '../profile/profileStore';

export type SideChoice = 'white' | 'black' | 'random';

export interface ChessMatchConfig {
  playerName: string;
  opponentName: string;
  playerSide: 'w' | 'b';
  sideChoice: SideChoice;
}

interface ChessHubProps {
  profile: UserProfile;
  initialPlayerName: string;
  initialOpponentName: string;
  initialSideChoice: SideChoice;
  onStartGame: (config: ChessMatchConfig) => void;
  onBackHome: () => void;
}

export function ChessHub({
  profile,
  initialPlayerName,
  initialOpponentName,
  initialSideChoice,
  onStartGame,
  onBackHome,
}: ChessHubProps) {
  const [playerName, setPlayerName] = useState<string>(initialPlayerName);
  const [opponentName, setOpponentName] = useState<string>(initialOpponentName);
  const [sideChoice, setSideChoice] = useState<SideChoice>(initialSideChoice);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const resolvedPlayerName =
      playerName.trim().slice(0, 18) || profile.name.trim().slice(0, 18) || 'Player 1';
    const resolvedOpponentName = opponentName.trim().slice(0, 18) || 'Player 2';
    const playerSide: 'w' | 'b' =
      sideChoice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : sideChoice === 'white' ? 'w' : 'b';

    onStartGame({
      playerName: resolvedPlayerName,
      opponentName: resolvedOpponentName,
      playerSide,
      sideChoice,
    });
  };

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col justify-center items-center px-4 py-6 sm:px-6 lg:px-10 overflow-x-hidden">
      <div className="w-full max-w-[540px] flex flex-col items-center gap-5 sm:gap-6">
        {/* Top bar with visible back button */}
        <div className="w-full flex items-center justify-start">
          <button
            type="button"
            data-testid="chess-hub-back-home"
            onClick={onBackHome}
            className="h-9 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Home</span>
          </button>
        </div>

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
            Chess
          </span>
        </header>

        {/* Centered Match Setup */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full">
          {/* Launch Panel */}
          <div className="player-card-frame rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
            {/* Mode Tabs */}
            <div
              className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
              role="tablist"
              aria-label="Chess game mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected="true"
                className="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-amber-400 text-slate-950 shadow-sm cursor-default whitespace-nowrap"
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>Local</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected="false"
                disabled
                className="flex flex-col items-center justify-center leading-tight min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs font-semibold text-blue-200/45 cursor-not-allowed whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-1">
                  <Bot className="w-3.5 h-3.5 shrink-0" />
                  <span>Vs AI</span>
                </span>
                <span className="text-[10px] font-medium text-blue-200/40">Soon</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected="false"
                disabled
                className="flex flex-col items-center justify-center leading-tight min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs font-semibold text-blue-200/45 cursor-not-allowed whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-1">
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Online</span>
                </span>
                <span className="text-[10px] font-medium text-blue-200/40">Soon</span>
              </button>
            </div>

            {/* Player Names Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

            {/* Side Picker */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-blue-100">Your side</span>
              <div
                className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
                role="radiogroup"
                aria-label="Choose your chess side"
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
                      className={`h-9 px-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                        selected
                          ? 'bg-sky-400 text-slate-950 shadow-sm'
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
              </div>
            </div>

            {/* Primary CTA */}
            <button
              type="submit"
              data-testid="chess-play-button"
              className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>Play Chess</span>
            </button>
          </div>

          <div className="text-xs text-blue-100/80 flex items-center justify-center gap-2 flex-wrap">
            <span>Pass &amp; Play on one device</span>
            <span aria-hidden="true">·</span>
            <span>Tap or drag to move</span>
          </div>
        </form>
      </div>
    </div>
  );
}
