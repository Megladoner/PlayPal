import {
  ArrowLeft,
  BookOpen,
  Bot,
  ChevronDown,
  Link2,
  Play,
  Users,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import type { UserProfile } from '../profile/profileStore';
import { SlingPuckThemePicker } from './SlingPuckThemePicker';
import type { SlingPuckConfig, SlingPuckThemeId } from './slingPuckTypes';

interface SlingPuckHubProps {
  profile: UserProfile | null;
  initialP1Name: string;
  initialP2Name: string;
  themeId: SlingPuckThemeId;
  onChangeTheme: (themeId: SlingPuckThemeId) => void;
  onStartGame: (config: SlingPuckConfig) => void;
  onBackHome: () => void;
  onOpenProfile?: () => void;
}

export function SlingPuckHub({
  profile,
  initialP1Name,
  initialP2Name,
  themeId,
  onChangeTheme,
  onStartGame,
  onBackHome,
  onOpenProfile,
}: SlingPuckHubProps) {
  const [p1Name, setP1Name] = useState(initialP1Name);
  const [p2Name, setP2Name] = useState(initialP2Name);
  const [rulesOpen, setRulesOpen] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const resolvedP1 =
      p1Name.trim().slice(0, 18) || profile?.name.trim().slice(0, 18) || 'Player 1';
    const resolvedP2 = p2Name.trim().slice(0, 18) || 'Player 2';
    onStartGame({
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
          data-testid="slingpuck-hub-back-home"
          onClick={onBackHome}
          className="h-10 sm:h-11 px-3 sm:px-3.5 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Home</span>
        </button>

        <div className="flex items-center gap-2 min-w-0 justify-end">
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
            {/* Mode Tabs: Local active; Vs AI and Online visible as disabled SOON */}
            <div
              className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
              role="tablist"
              aria-label="Sling Puck game mode"
            >
              <button
                type="button"
                role="tab"
                data-testid="slingpuck-tab-local"
                aria-selected="true"
                className="relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap bg-amber-400 text-slate-950 shadow-sm cursor-default"
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>Local</span>
              </button>

              <button
                type="button"
                role="tab"
                disabled
                aria-selected="false"
                data-testid="slingpuck-tab-ai"
                className="relative z-10 flex flex-col items-center justify-center gap-0 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap text-blue-200/45 cursor-not-allowed"
              >
                <span className="inline-flex items-center gap-1">
                  <Bot className="w-3.5 h-3.5 shrink-0" />
                  <span>Vs AI</span>
                </span>
                <span className="text-[9px] font-bold tracking-wider uppercase text-amber-300/65 leading-none">
                  SOON
                </span>
              </button>

              <button
                type="button"
                role="tab"
                disabled
                aria-selected="false"
                data-testid="slingpuck-tab-online"
                className="relative z-10 flex flex-col items-center justify-center gap-0 min-h-[44px] sm:h-10 px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap text-blue-200/45 cursor-not-allowed"
              >
                <span className="inline-flex items-center gap-1">
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Online</span>
                </span>
                <span className="text-[9px] font-bold tracking-wider uppercase text-amber-300/65 leading-none">
                  SOON
                </span>
              </button>
            </div>

            {/* Player Name Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 ui-panel-enter">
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
                  className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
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
                  className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
              </div>
            </div>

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
                      same time! Use two thumbs on one screen to sling fast.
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
              className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>Play Sling Puck</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
