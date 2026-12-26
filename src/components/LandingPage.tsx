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
        className="w-16 h-16 sm:w-24 sm:h-24 rounded-2xl sm:rounded-3xl bg-[#052654] border-2 border-amber-300/60 flex items-center justify-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.45),0_8px_20px_rgba(0,0,0,0.3)] transition-transform duration-200 group-hover:scale-105"
        aria-hidden="true"
      >
        <Dices className="w-9 h-9 sm:w-12 sm:h-12 text-amber-300" />
      </div>
    );
  }

  if (gameId === 'chess') {
    const renderKnight = defaultPieces.wN;
    return (
      <div
        className="w-16 h-16 sm:w-24 sm:h-24 rounded-2xl sm:rounded-3xl bg-[#052654] border-2 border-amber-300/60 flex items-center justify-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.45),0_8px_20px_rgba(0,0,0,0.3)] transition-transform duration-200 group-hover:scale-105 p-2 sm:p-3"
        aria-hidden="true"
      >
        {renderKnight?.({ svgStyle: { width: '100%', height: '100%' } })}
      </div>
    );
  }

  if (gameId === 'flappy') {
    return (
      <div
        className="w-16 h-16 sm:w-24 sm:h-24 rounded-2xl sm:rounded-3xl bg-[#052654] border-2 border-amber-300/60 flex items-center justify-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.45),0_8px_20px_rgba(0,0,0,0.3)] transition-transform duration-200 group-hover:scale-105 overflow-hidden"
        aria-hidden="true"
      >
        <img
          src="/flappy/yellowbird-midflap.png"
          alt=""
          className="w-10 sm:w-14 h-auto select-none"
          style={{ imageRendering: 'pixelated' }}
        />
      </div>
    );
  }

  if (gameId === 'carrom') {
    return (
      <div
        className="w-16 h-16 sm:w-24 sm:h-24 rounded-2xl sm:rounded-3xl bg-[#052654] border-2 border-amber-300/60 flex items-center justify-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.45),0_8px_20px_rgba(0,0,0,0.3)] transition-transform duration-200 group-hover:scale-105 p-1.5 sm:p-2.5"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 80 80"
          className="w-full h-full drop-shadow-[0_4px_6px_rgba(0,0,0,0.45)]"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="carrom-black-side" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#120d0a" />
              <stop offset="35%" stopColor="#463830" />
              <stop offset="70%" stopColor="#261e19" />
              <stop offset="100%" stopColor="#0d0907" />
            </linearGradient>
            <radialGradient id="carrom-black-top" cx="38%" cy="32%" r="70%">
              <stop offset="0%" stopColor="#5e5047" />
              <stop offset="55%" stopColor="#2b221e" />
              <stop offset="100%" stopColor="#120d0a" />
            </radialGradient>
            <linearGradient id="carrom-white-side" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#9c8052" />
              <stop offset="32%" stopColor="#e8d3ab" />
              <stop offset="72%" stopColor="#c4a672" />
              <stop offset="100%" stopColor="#7c623b" />
            </linearGradient>
            <radialGradient id="carrom-white-top" cx="38%" cy="32%" r="70%">
              <stop offset="0%" stopColor="#fffdf5" />
              <stop offset="58%" stopColor="#f0deba" />
              <stop offset="100%" stopColor="#c9ad78" />
            </radialGradient>
            <linearGradient id="carrom-queen-side" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#690a15" />
              <stop offset="35%" stopColor="#e02e42" />
              <stop offset="72%" stopColor="#a81627" />
              <stop offset="100%" stopColor="#4d060e" />
            </linearGradient>
            <radialGradient id="carrom-queen-top" cx="36%" cy="30%" r="72%">
              <stop offset="0%" stopColor="#ff747a" />
              <stop offset="50%" stopColor="#c91d30" />
              <stop offset="100%" stopColor="#7a0b19" />
            </radialGradient>
          </defs>

          {/* Soft ground contact shadow */}
          <ellipse cx="40" cy="67" rx="26" ry="7.5" fill="rgba(0,0,0,0.38)" />

          {/* Bottom Coin: Black */}
          <g transform="translate(-2, 0)">
            <path
              d="M17 55.5 V62.5 A23 9 0 0 0 63 62.5 V55.5 Z"
              fill="url(#carrom-black-side)"
              stroke="#0a0705"
              strokeWidth="1.2"
            />
            <ellipse
              cx="40"
              cy="55.5"
              rx="23"
              ry="9"
              fill="url(#carrom-black-top)"
              stroke="#0a0705"
              strokeWidth="1.2"
            />
            <ellipse
              cx="40"
              cy="55.5"
              rx="16.5"
              ry="6.2"
              stroke="rgba(240,220,192,0.28)"
              strokeWidth="1"
            />
          </g>

          {/* Second Coin: Ivory White */}
          <g transform="translate(3, -1)">
            <path
              d="M17 44.5 V51.5 A23 9 0 0 0 63 51.5 V44.5 Z"
              fill="url(#carrom-white-side)"
              stroke="#7a5e37"
              strokeWidth="1.2"
            />
            <ellipse
              cx="40"
              cy="44.5"
              rx="23"
              ry="9"
              fill="url(#carrom-white-top)"
              stroke="#8b6f47"
              strokeWidth="1.2"
            />
            <ellipse
              cx="40"
              cy="44.5"
              rx="16.5"
              ry="6.2"
              stroke="rgba(139,111,71,0.5)"
              strokeWidth="1"
            />
          </g>

          {/* Third Coin: Black */}
          <g transform="translate(-2, -1)">
            <path
              d="M17 33.5 V40.5 A23 9 0 0 0 63 40.5 V33.5 Z"
              fill="url(#carrom-black-side)"
              stroke="#0a0705"
              strokeWidth="1.2"
            />
            <ellipse
              cx="40"
              cy="33.5"
              rx="23"
              ry="9"
              fill="url(#carrom-black-top)"
              stroke="#0a0705"
              strokeWidth="1.2"
            />
            <ellipse
              cx="40"
              cy="33.5"
              rx="16.5"
              ry="6.2"
              stroke="rgba(240,220,192,0.32)"
              strokeWidth="1"
            />
          </g>

          {/* Top Hero Coin: Red Queen */}
          <g transform="translate(2, -1)">
            <path
              d="M17 22 V29 A23 9 0 0 0 63 29 V22 Z"
              fill="url(#carrom-queen-side)"
              stroke="#4a060e"
              strokeWidth="1.2"
            />
            <ellipse
              cx="40"
              cy="22"
              rx="23"
              ry="9"
              fill="url(#carrom-queen-top)"
              stroke="#4a060e"
              strokeWidth="1.2"
            />
            <ellipse
              cx="40"
              cy="22"
              rx="16.5"
              ry="6.2"
              stroke="rgba(253,224,71,0.85)"
              strokeWidth="1.25"
            />
            <ellipse
              cx="40"
              cy="22"
              rx="9.5"
              ry="3.6"
              stroke="rgba(253,224,71,0.68)"
              strokeWidth="1.1"
            />
            <ellipse cx="40" cy="22" rx="3.4" ry="1.4" fill="#fde68a" />
            {/* Crisp top-left specular sheen */}
            <ellipse
              cx="30"
              cy="17.8"
              rx="6.2"
              ry="2"
              transform="rotate(-12 30 17.8)"
              fill="rgba(255,255,255,0.36)"
            />
          </g>
        </svg>
      </div>
    );
  }

  if (gameId === 'pool') {
    return (
      <div
        className="w-16 h-16 sm:w-24 sm:h-24 rounded-2xl sm:rounded-3xl bg-[#052654] border-2 border-emerald-300/65 flex items-center justify-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.45),0_8px_20px_rgba(0,0,0,0.3)] transition-transform duration-200 group-hover:scale-105 p-1.5 sm:p-2.5"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 80 80"
          className="w-full h-full drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)]"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <radialGradient id="pool-felt-glow" cx="50%" cy="50%" r="55%">
              <stop offset="0%" stopColor="#14915f" />
              <stop offset="70%" stopColor="#0b5c3b" />
              <stop offset="100%" stopColor="#053020" />
            </radialGradient>
            <radialGradient id="pool-8ball-body" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#525b6b" />
              <stop offset="32%" stopColor="#1e2430" />
              <stop offset="72%" stopColor="#0c0f14" />
              <stop offset="100%" stopColor="#040507" />
            </radialGradient>
          </defs>
          {/* Felt disc backdrop */}
          <circle cx="40" cy="40" r="33" fill="url(#pool-felt-glow)" stroke="#0f7a50" strokeWidth="1.5" />
          {/* Contact shadow */}
          <ellipse cx="42" cy="61" rx="18" ry="5" fill="rgba(0,0,0,0.45)" />
          {/* 8-ball sphere */}
          <circle cx="40" cy="39" r="22" fill="url(#pool-8ball-body)" stroke="#020305" strokeWidth="1" />
          {/* White number circle */}
          <circle cx="40" cy="37" r="10.2" fill="#f8fafc" />
          <text
            x="40"
            y="38.2"
            textAnchor="middle"
            dominantBaseline="central"
            fill="#0f172a"
            fontSize="14.5"
            fontWeight="900"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            8
          </text>
          {/* Crisp top-left specular highlight */}
          <ellipse
            cx="30"
            cy="24.5"
            rx="6.2"
            ry="3.1"
            transform="rotate(-32 30 24.5)"
            fill="rgba(255,255,255,0.42)"
          />
          {/* Subtle bottom felt bounce rim light */}
          <path
            d="M27 54 A19 19 0 0 0 53 54"
            stroke="rgba(52, 211, 153, 0.28)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }

  if (gameId === 'slingpuck') {
    return (
      <div
        className="w-16 h-16 sm:w-24 sm:h-24 rounded-2xl sm:rounded-3xl bg-[#052654] border-2 border-amber-300/70 flex items-center justify-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.45),0_8px_20px_rgba(0,0,0,0.3)] transition-transform duration-200 group-hover:scale-105 p-1.5 sm:p-2.5"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 80 80"
          className="w-full h-full drop-shadow-[0_4px_6px_rgba(0,0,0,0.45)]"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="sp-frame" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#7a4826" />
              <stop offset="55%" stopColor="#4c2a13" />
              <stop offset="100%" stopColor="#2c1608" />
            </linearGradient>
            <radialGradient id="sp-board" cx="50%" cy="50%" r="60%">
              <stop offset="0%" stopColor="#e8c897" />
              <stop offset="100%" stopColor="#c29559" />
            </radialGradient>
            <radialGradient id="sp-ivory" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#fffdf5" />
              <stop offset="65%" stopColor="#eddab3" />
              <stop offset="100%" stopColor="#b59460" />
            </radialGradient>
            <radialGradient id="sp-ebony" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#6b6059" />
              <stop offset="55%" stopColor="#292320" />
              <stop offset="100%" stopColor="#0f0c0b" />
            </radialGradient>
          </defs>

          {/* Outer wooden frame */}
          <rect x="13" y="5" width="54" height="70" rx="7" fill="url(#sp-frame)" stroke="#231105" strokeWidth="1.4" />
          {/* Playfield */}
          <rect x="18" y="10" width="44" height="60" rx="3" fill="url(#sp-board)" />

          {/* Subtle center lane highlight */}
          <rect x="33" y="10" width="14" height="60" fill="rgba(102,62,24,0.08)" />

          {/* Center divider wall with rounded gate cheeks */}
          <path d="M18 37 H30 A3 3 0 0 1 30 43 H18 Z" fill="#4f2d16" stroke="#241207" strokeWidth="1" />
          <path d="M62 37 H50 A3 3 0 0 0 50 43 H62 Z" fill="#4f2d16" stroke="#241207" strokeWidth="1" />
          <circle cx="30" cy="40" r="1.4" fill="#eab308" />
          <circle cx="50" cy="40" r="1.4" fill="#eab308" />

          {/* Top elastic band (relaxed) */}
          <path d="M18 20 Q40 20 62 20" stroke="#2d3748" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="17" cy="20" r="2.2" fill="#d9a441" stroke="#5c3c09" strokeWidth="0.9" />
          <circle cx="63" cy="20" r="2.2" fill="#d9a441" stroke="#5c3c09" strokeWidth="0.9" />

          {/* Top ebony pucks */}
          <circle cx="29" cy="26" r="5.4" fill="rgba(0,0,0,0.28)" transform="translate(0.5 1.3)" />
          <circle cx="29" cy="26" r="5.4" fill="url(#sp-ebony)" stroke="#0d0a09" strokeWidth="0.9" />
          <circle cx="51" cy="26" r="5.4" fill="rgba(0,0,0,0.28)" transform="translate(0.5 1.3)" />
          <circle cx="51" cy="26" r="5.4" fill="url(#sp-ebony)" stroke="#0d0a09" strokeWidth="0.9" />

          {/* Motion aim line from pulled ivory puck toward the gate */}
          <line x1="40" y1="53" x2="40" y2="33" stroke="#d97706" strokeWidth="1.8" strokeDasharray="3 2.5" strokeLinecap="round" />
          <path d="M37 36 L40 32.5 L43 36" stroke="#d97706" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />

          {/* Bottom elastic band (stretched in crisp V behind puck!) */}
          <path d="M18 56 L40 65.5 L62 56" stroke="#c83e32" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="17" cy="56" r="2.2" fill="#d9a441" stroke="#5c3c09" strokeWidth="0.9" />
          <circle cx="63" cy="56" r="2.2" fill="#d9a441" stroke="#5c3c09" strokeWidth="0.9" />

          {/* Pulled hero ivory puck */}
          <circle cx="40" cy="59.5" r="6.6" fill="rgba(0,0,0,0.32)" transform="translate(0.6 1.8)" />
          <circle cx="40" cy="59.5" r="6.6" fill="url(#sp-ivory)" stroke="#785a32" strokeWidth="1" />
          <circle cx="40" cy="59.5" r="4.1" stroke="rgba(120,90,50,0.45)" strokeWidth="0.8" />
          <ellipse cx="38" cy="57" rx="2.2" ry="0.9" transform="rotate(-28 38 57)" fill="rgba(255,255,255,0.65)" />
        </svg>
      </div>
    );
  }

  return null;
}

const POOL_GAME_TILE: ArcadeGameTile = {
  id: 'pool',
  title: '8 Ball Pool',
  route: '/pool',
  players: '2 Players',
  status: 'live',
  accent: '#10b981',
  description: 'Local 2-player 8 Ball Pool with crisp physics, angled pocket jaws & 3 table themes.',
};

export function LandingPage({ profile, onOpenProfile, onOpenGame }: LandingPageProps) {
  const activeGames: ArcadeGameTile[] = [
    ...ARCADE_GAMES.filter((g) => g.status === 'live'),
    POOL_GAME_TILE,
  ];
  const isSingle = activeGames.length === 1;
  const isDouble = activeGames.length === 2;
  const isQuad = activeGames.length === 4;

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-3.5 py-4 sm:px-6 sm:py-6">
      {profile && (
        <div className="w-full flex items-center justify-end shrink-0 z-20 mb-2 sm:mb-0">
          <ProfileButton profile={profile} onClick={onOpenProfile} />
        </div>
      )}

      <div className="w-full flex-1 max-w-[960px] flex flex-col items-center justify-center gap-6 sm:gap-10 pb-4 sm:pb-8">
        <header className="w-full flex items-center justify-center ui-screen-enter">
          <div className="scale-[0.82] sm:scale-100 origin-center">
            <PlayPalLogo size="lg" />
          </div>
        </header>

        <main
          aria-label="Active games"
          className={`w-full grid mx-auto ${
            isSingle
              ? 'gap-6 grid-cols-1 max-w-[320px] sm:max-w-[340px]'
              : isQuad
                ? 'gap-3 sm:gap-6 grid-cols-2 max-w-[440px] sm:max-w-[700px]'
                : isDouble
                  ? 'gap-4 sm:gap-6 grid-cols-1 sm:grid-cols-2 max-w-[340px] sm:max-w-[700px]'
                  : 'gap-3 sm:gap-6 grid-cols-2 lg:grid-cols-3 max-w-[440px] sm:max-w-[700px] lg:max-w-[960px]'
          }`}
        >
          {activeGames.map((game, idx) => (
            <button
              key={game.id}
              type="button"
              data-testid={`game-card-${game.id}`}
              onClick={() => onOpenGame(game.route)}
              style={{ '--enter-delay': `${idx * 70}ms` } as React.CSSProperties}
              className="ui-card-enter group player-card-frame rounded-2xl sm:rounded-3xl p-3 sm:p-6 flex flex-col items-center gap-3 sm:gap-5 text-center transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_14px_32px_rgba(4,22,54,0.6),0_0_0_2px_rgba(253,224,71,0.9)] active:translate-y-0 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/80 cursor-pointer min-w-0"
            >
              <GameCardArt gameId={game.id} />

              <div className="w-full flex items-center justify-between gap-2 sm:gap-3 pt-0.5 sm:pt-1 min-w-0">
                <div className="text-left min-w-0">
                  <div className="font-display text-base sm:text-2xl font-bold text-white leading-tight truncate">
                    {game.title}
                  </div>
                  <div className="text-[11px] sm:text-xs font-medium text-blue-100/85 mt-0.5 truncate">
                    {game.players}
                  </div>
                </div>

                <span
                  className="w-8 h-8 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 flex items-center justify-center shadow-[0_4px_14px_rgba(16,185,129,0.45)] border border-emerald-200/80 shrink-0 transition-transform duration-200 group-hover:scale-105"
                  aria-hidden="true"
                >
                  <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
                </span>
              </div>
            </button>
          ))}
        </main>
      </div>
    </div>
  );
}
