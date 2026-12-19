import { Bot, Check, Copy, Link2, Play, Shuffle, Users } from 'lucide-react';
import { useState } from 'react';
import { COLOR_THEME } from '../game/boardGeometry';
import { createShowcaseTokens } from '../game/ludoEngine';
import { ARCADE_GAMES, CLOCKWISE_COLORS } from '../game/presets';
import type { AiDifficulty, GameMode, PlayerColor } from '../game/types';
import { buildInviteUrl, generateRoomCode, sanitizeRoomCode } from '../multiplayer/roomTransport';
import { LudoBoard } from './LudoBoard';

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
  onStartGame: (overrideRoomCode?: string) => void;
}

const SHOWCASE_TOKENS = createShowcaseTokens();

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
}: TitleHubProps) {
  const [joinInput, setJoinInput] = useState(roomCode);
  const [copied, setCopied] = useState(false);

  const handleCreateNewRoom = () => {
    const code = generateRoomCode(6);
    onRoomCodeChange(code);
    setJoinInput(code);
    onModeChange('room');
  };

  const handleCopyLink = async () => {
    const activeCode = roomCode || generateRoomCode(6);
    if (!roomCode) onRoomCodeChange(activeCode);
    const url = buildInviteUrl(activeCode);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="min-h-screen w-full ludo-arena-bg flex flex-col justify-between items-center px-4 py-5 sm:px-6 lg:px-10">
      <div className="w-full max-w-[1160px] flex flex-col gap-6 sm:gap-7">
        {/* Centered Top Brand Header */}
        <header className="w-full flex items-center justify-center gap-3 pt-1">
          <svg viewBox="0 0 48 48" className="w-11 h-11 sm:w-12 sm:h-12 shrink-0 drop-shadow-[0_4px_10px_rgba(0,0,0,0.35)]" aria-hidden="true">
            <rect x="3" y="3" width="42" height="42" rx="11" fill="#0b4ea2" stroke="#f4c430" strokeWidth="3" />
            <rect x="11" y="11" width="26" height="26" rx="6" fill="#ffffff" />
            <circle cx="18" cy="18" r="2.7" fill="#26a6f5" />
            <circle cx="30" cy="18" r="2.7" fill="#e61c24" />
            <circle cx="24" cy="24" r="2.9" fill="#dc2626" />
            <circle cx="18" cy="30" r="2.7" fill="#f5d216" />
            <circle cx="30" cy="30" r="2.7" fill="#12994a" />
          </svg>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white leading-none text-center [text-shadow:0_3px_10px_rgba(0,0,0,0.35)]">
            PlayPal
          </h1>
        </header>

        {/* Asymmetric Hero Showcase: Left Controls + Right Live Ludo Board Centerpiece */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)] gap-8 lg:gap-12 items-center">
          {/* Left: Match Setup */}
          <div className="flex flex-col gap-4 max-w-[540px] w-full mx-auto lg:mx-0">
            {/* Launch Panel */}
            <div className="player-card-frame rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
              {/* Mode Tabs */}
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]" role="tablist" aria-label="Game mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'computer'}
                  onClick={() => onModeChange('computer')}
                  className={`flex items-center justify-center gap-1.5 h-10 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'computer'
                      ? 'bg-amber-400 text-slate-950 shadow-sm'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <Bot className="w-4 h-4 shrink-0" />
                  <span>Vs AI</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'local'}
                  onClick={() => onModeChange('local')}
                  className={`flex items-center justify-center gap-1.5 h-10 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'local'
                      ? 'bg-amber-400 text-slate-950 shadow-sm'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>Local</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'room'}
                  onClick={() => {
                    onModeChange('room');
                    if (!roomCode) {
                      const code = generateRoomCode(6);
                      onRoomCodeChange(code);
                      setJoinInput(code);
                    }
                  }}
                  className={`flex items-center justify-center gap-1.5 h-10 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === 'room'
                      ? 'bg-amber-400 text-slate-950 shadow-sm'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  <Link2 className="w-4 h-4 shrink-0" />
                  <span>Room</span>
                </button>
              </div>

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
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[#052654]">
                    {([2, 3, 4] as const).map((count) => (
                      <button
                        key={count}
                        type="button"
                        onClick={() => onPlayerCountChange(count)}
                        className={`h-8 px-3 rounded-lg text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                          playerCount === count
                            ? 'bg-sky-400 text-slate-950'
                            : 'text-blue-100 hover:bg-white/10'
                        }`}
                      >
                        {count}P
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Mode-specific controls */}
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
                            className={`w-9 h-9 rounded-full flex items-center justify-center border-2 transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                              selected
                                ? 'scale-110 border-white shadow-[0_0_0_2px_rgba(250,204,21,0.95)]'
                                : 'border-white/40 hover:scale-105 opacity-85 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: theme.primary }}
                          >
                            {selected && (
                              <Check
                                className="w-4 h-4 stroke-[3]"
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
                    <div className="flex items-center gap-1 p-1 rounded-xl bg-[#052654]">
                      {(['easy', 'medium', 'hard'] as const).map((diff) => (
                        <button
                          key={diff}
                          type="button"
                          onClick={() => onDifficultyChange(diff)}
                          className={`h-8 px-3 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                            difficulty === diff
                              ? 'bg-emerald-400 text-slate-950'
                              : 'text-blue-100 hover:bg-white/10'
                          }`}
                        >
                          {diff}
                        </button>
                      ))}
                    </div>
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
                <div className="flex flex-col gap-2.5 rounded-xl bg-[#052654] p-3 border border-white/15">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] text-blue-200/80">Shareable room code</div>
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
                  <div className="flex items-center gap-2">
                    <label htmlFor="join-room-input" className="sr-only">
                      Join existing room code
                    </label>
                    <input
                      id="join-room-input"
                      type="text"
                      value={joinInput}
                      onChange={(e) => {
                        const clean = sanitizeRoomCode(e.target.value);
                        setJoinInput(clean);
                        if (clean.length >= 4) {
                          onRoomCodeChange(clean);
                        }
                      }}
                      placeholder="Enter code to join"
                      maxLength={8}
                      className="flex-1 min-w-0 h-9 rounded-lg bg-[#083066] border border-white/20 px-3 text-xs font-mono text-white uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </div>
                  <p className="text-[11px] text-blue-200/75 leading-snug">
                    Colors are randomized in room play. Syncs across browser tabs out of the box; deploy the included Cloudflare Worker for global rooms.
                  </p>
                </div>
              )}

              {/* Primary CTA */}
              <button
                type="button"
                data-start="true"
                onClick={() => onStartGame(mode === 'room' ? sanitizeRoomCode(joinInput || roomCode) || generateRoomCode(6) : undefined)}
                className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
              >
                <Play className="w-5 h-5 fill-current" />
                <span>{mode === 'room' ? 'Enter Room & Play' : 'Play Ludo'}</span>
              </button>
            </div>

            <div className="text-xs text-blue-100/80 flex items-center justify-center lg:justify-start gap-2 flex-wrap">
              <span>Space to roll</span>
              <span aria-hidden="true">·</span>
              <span>Click pin to move</span>
              <span aria-hidden="true">·</span>
              <span>P to pause</span>
              <span aria-hidden="true">·</span>
              <span>M to mute</span>
            </div>
          </div>

          {/* Right: Live Centerpiece Ludo Board matching the screenshot */}
          <div className="w-full max-w-[460px] mx-auto lg:max-w-none pointer-events-none select-none">
            <LudoBoard
              tokens={SHOWCASE_TOKENS}
              movableTokenIds={[]}
              onTokenClick={() => {}}
            />
          </div>
        </div>

        {/* Bottom Arcade Preview Strip: Ludo live + Chess, Snakes & Ladders, Checkers upcoming */}
        <section aria-label="Game library" className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
          {ARCADE_GAMES.map((game) => (
            <div
              key={game.id}
              className={`rounded-2xl p-3.5 border transition-colors ${
                game.status === 'live'
                  ? 'bg-[#093e82]/90 border-amber-400/90'
                  : 'bg-[#072c5e]/70 border-white/15'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-display font-semibold text-sm text-white truncate">
                  {game.title}
                </span>
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: game.accent }}
                  aria-hidden="true"
                />
              </div>
              <div className="text-[11px] text-blue-200/85">
                {game.players} · {game.status === 'live' ? 'Playable now' : 'Coming next'}
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
