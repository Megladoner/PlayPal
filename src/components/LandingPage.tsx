import { Dices, Play } from 'lucide-react';
import { defaultPieces } from 'react-chessboard';
import { ARCADE_GAMES, type ArcadeGameTile } from '../game/presets';
import type { UserProfile } from '../profile/profileStore';
import { PlayPalLogo } from './PlayPalLogo';
import { ProfileButton } from './ProfileButton';

interface LandingPageProps {
  profile: UserProfile | null;
  onOpenProfile: () => void;
  onOpenGame: (route: string) => void;
}

function GameCardArt({ gameId }: { gameId: string }) {
  if (gameId === 'ludo') {
    return (
      <div
        className="w-24 h-24 rounded-3xl bg-[#052654] border-2 border-amber-300/60 flex items-center justify-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.45),0_8px_20px_rgba(0,0,0,0.3)] transition-transform duration-200 group-hover:scale-105"
        aria-hidden="true"
      >
        <Dices className="w-12 h-12 text-amber-300" />
      </div>
    );
  }

  if (gameId === 'chess') {
    const renderKnight = defaultPieces.wN;
    return (
      <div
        className="w-24 h-24 rounded-3xl bg-[#052654] border-2 border-amber-300/60 flex items-center justify-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.45),0_8px_20px_rgba(0,0,0,0.3)] transition-transform duration-200 group-hover:scale-105 p-3"
        aria-hidden="true"
      >
        {renderKnight?.({ svgStyle: { width: '100%', height: '100%' } })}
      </div>
    );
  }

  if (gameId === 'flappy') {
    return (
      <div
        className="w-24 h-24 rounded-3xl bg-[#052654] border-2 border-amber-300/60 flex items-center justify-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.45),0_8px_20px_rgba(0,0,0,0.3)] transition-transform duration-200 group-hover:scale-105 overflow-hidden"
        aria-hidden="true"
      >
        <img
          src="/flappy/yellowbird-midflap.png"
          alt=""
          className="w-14 h-auto select-none"
          style={{ imageRendering: 'pixelated' }}
        />
      </div>
    );
  }

  return null;
}

export function LandingPage({ profile, onOpenProfile, onOpenGame }: LandingPageProps) {
  const activeGames: ArcadeGameTile[] = ARCADE_GAMES.filter((g) => g.status === 'live');
  const isSingle = activeGames.length === 1;
  const isDouble = activeGames.length === 2;

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center justify-center px-4 py-10 sm:px-6">
      {profile && (
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20">
          <ProfileButton profile={profile} onClick={onOpenProfile} />
        </div>
      )}

      <div className="w-full max-w-[960px] flex flex-col items-center gap-10 sm:gap-12">
        <header className="w-full flex items-center justify-center ui-screen-enter">
          <PlayPalLogo size="lg" />
        </header>

        <main
          aria-label="Active games"
          className={`w-full grid gap-6 mx-auto ${
            isSingle
              ? 'grid-cols-1 max-w-[320px] sm:max-w-[340px]'
              : isDouble
                ? 'grid-cols-1 sm:grid-cols-2 max-w-[340px] sm:max-w-[700px]'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 max-w-[340px] sm:max-w-[700px] lg:max-w-[960px]'
          }`}
        >
          {activeGames.map((game, idx) => (
            <button
              key={game.id}
              type="button"
              data-testid={`game-card-${game.id}`}
              onClick={() => onOpenGame(game.route)}
              style={{ '--enter-delay': `${idx * 70}ms` } as React.CSSProperties}
              className="ui-card-enter group player-card-frame rounded-3xl p-5 sm:p-6 flex flex-col items-center gap-5 text-center transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_14px_32px_rgba(4,22,54,0.6),0_0_0_2px_rgba(253,224,71,0.9)] active:translate-y-0 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/80 cursor-pointer"
            >
              <GameCardArt gameId={game.id} />

              <div className="w-full flex items-center justify-between gap-3 pt-1">
                <div className="text-left min-w-0">
                  <div className="font-display text-2xl font-bold text-white leading-tight truncate">
                    {game.title}
                  </div>
                  <div className="text-xs font-medium text-blue-100/85 mt-0.5">
                    {game.players}
                  </div>
                </div>

                <span
                  className="w-11 h-11 rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 flex items-center justify-center shadow-[0_4px_14px_rgba(16,185,129,0.45)] border border-emerald-200/80 shrink-0 transition-transform duration-200 group-hover:scale-105"
                  aria-hidden="true"
                >
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                </span>
              </div>
            </button>
          ))}
        </main>
      </div>
    </div>
  );
}
