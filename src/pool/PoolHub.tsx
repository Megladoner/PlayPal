import { ArrowLeft, Bot, Link2, Play, Trophy, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import { SlidingPillGroup } from '../components/SlidingPill';
import type { UserProfile } from '../profile/profileStore';
import { PoolThemePicker } from './PoolThemePicker';
import type { PoolConfig, PoolThemeId } from './poolTypes';

interface PoolHubProps {
  profile: UserProfile | null;
  initialP1Name: string;
  initialP2Name: string;
  themeId: PoolThemeId;
  onChangeTheme: (themeId: PoolThemeId) => void;
  onStartGame: (config: PoolConfig) => void;
  onBackHome: () => void;
  onOpenProfile?: () => void;
}

export function PoolHub({
  profile,
  initialP1Name,
  initialP2Name,
  themeId,
  onChangeTheme,
  onStartGame,
  onBackHome,
  onOpenProfile,
}: PoolHubProps) {
  const [p1Name, setP1Name] = useState(initialP1Name);
  const [p2Name, setP2Name] = useState(initialP2Name);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const resolvedP1 =
      p1Name.trim().slice(0, 18) || profile?.name.trim().slice(0, 18) || 'Player 1';
    const resolvedP2 = p2Name.trim().slice(0, 18) || 'Player 2';
    onStartGame({
      mode: 'local',
      p1Name: resolvedP1,
      p2Name: resolvedP2,
    });
  };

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

        {onOpenProfile && profile && (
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
          <span className="font-display text-xs sm:text-sm font-semibold tracking-wide text-emerald-300">
            8 Ball Pool
          </span>
        </header>

        {/* Match Setup Card */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full">
          <div className="player-card-frame rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
            {/* Mode Tabs: Local active; Vs Computer & Online shown as coming soon */}
            <SlidingPillGroup
              activeKey="local"
              pillClassName="bg-amber-400 shadow-sm"
              className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
              role="tablist"
              ariaLabel="8 Ball Pool game mode"
            >
              <button
                type="button"
                role="tab"
                data-testid="pool-tab-local"
                aria-selected="true"
                className="relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap text-slate-950 cursor-default"
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>Local</span>
              </button>

              <button
                type="button"
                role="tab"
                disabled
                aria-selected="false"
                data-testid="pool-tab-computer"
                className="relative z-10 flex flex-col items-center justify-center gap-0 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap text-blue-200/45 cursor-not-allowed"
              >
                <span className="inline-flex items-center gap-1">
                  <Bot className="w-3.5 h-3.5 shrink-0" />
                  <span>Vs AI</span>
                </span>
                <span className="text-[9px] font-bold uppercase tracking-wider text-amber-300/65">
                  Soon
                </span>
              </button>

              <button
                type="button"
                role="tab"
                disabled
                aria-selected="false"
                data-testid="pool-tab-online"
                className="relative z-10 flex flex-col items-center justify-center gap-0 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap text-blue-200/45 cursor-not-allowed"
              >
                <span className="inline-flex items-center gap-1">
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Online</span>
                </span>
                <span className="text-[9px] font-bold uppercase tracking-wider text-amber-300/65">
                  Soon
                </span>
              </button>
            </SlidingPillGroup>

            {/* Player Names Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 ui-panel-enter">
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

            {/* Table Theme Picker */}
            <PoolThemePicker value={themeId} onChange={onChangeTheme} />

            {/* Compact Rules Summary */}
            <div className="rounded-xl bg-[#052654]/85 border border-white/15 px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] leading-relaxed text-blue-100/85">
              <Trophy className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                Open table after break. Sink a <strong className="text-white">Solid (1–7)</strong> or{' '}
                <strong className="text-white">Stripe (9–15)</strong> to claim your group, clear
                all 7, then pocket the <strong className="text-amber-200">8-ball</strong> cleanly.
                Fouls give ball-in-hand.
              </p>
            </div>

            {/* Primary CTA */}
            <button
              type="submit"
              data-testid="pool-play-button"
              className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>Play 8 Ball Pool</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
