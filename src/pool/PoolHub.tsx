import { ArrowLeft, Bot, Link2, Play, Users } from 'lucide-react';
import type { FormEvent } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import type { UserProfile } from '../profile/profileStore';
import { PoolThemePicker } from './PoolThemePicker';
import type { PoolThemeId } from './poolTypes';

interface PoolHubProps {
  profile: UserProfile | null;
  names: [string, string];
  themeId: PoolThemeId;
  onChangeNames: (names: [string, string]) => void;
  onChangeTheme: (id: PoolThemeId) => void;
  onStart: () => void;
  onBackHome: () => void;
  onOpenProfile: () => void;
}

export function PoolHub(props: PoolHubProps) {
  const { profile, names, themeId, onChangeNames, onChangeTheme, onStart, onBackHome, onOpenProfile } = props;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onStart();
  };
  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-4 py-3 sm:py-5">
      <nav className="w-full max-w-[1360px] flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid="pool-hub-back-home"
          onClick={onBackHome}
          className="h-10 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Home
        </button>
        {profile && <ProfileButton profile={profile} onClick={onOpenProfile} />}
      </nav>

      <div className="w-full max-w-[540px] flex-1 flex flex-col justify-center items-center gap-3 ui-screen-enter">
        <header className="flex flex-col items-center gap-1">
          <PlayPalLogo size="md" />
          <span className="font-display text-sm font-semibold text-amber-300">8 Ball Pool</span>
        </header>

        <form onSubmit={submit} className="w-full player-card-frame rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654] text-[11px] sm:text-sm font-semibold">
            <span className="min-h-[44px] rounded-lg bg-amber-400 text-slate-950 flex flex-col items-center justify-center">
              <Users className="w-4 h-4" /> Local
            </span>
            {([['Vs Computer', Bot], ['Online', Link2]] as const).map(([label, Icon]) => (
              <button
                key={label}
                type="button"
                disabled
                className="min-h-[44px] rounded-lg text-blue-200/50 flex flex-col items-center justify-center"
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
                <span className="text-[9px] font-medium">Coming soon</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {([0, 1] as const).map((i) => (
              <label key={i} className="flex flex-col gap-1 text-xs font-medium text-blue-100">
                Player {i + 1}
                <input
                  data-testid={`pool-name-${i + 1}`}
                  value={names[i]}
                  maxLength={18}
                  placeholder={`Player ${i + 1}`}
                  onChange={(e) => onChangeNames(i === 0 ? [e.target.value, names[1]] : [names[0], e.target.value])}
                  className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
              </label>
            ))}
          </div>

          <PoolThemePicker value={themeId} onChange={onChangeTheme} />

          <details className="rounded-xl bg-[#052654] border border-white/15 px-3 py-2 text-xs text-blue-100">
            <summary className="font-semibold cursor-pointer">Quick rules</summary>
            <ul className="mt-2 list-disc pl-4 space-y-1">
              <li>The table is open until someone legally pots a solid or stripe after the break.</li>
              <li>A legal break pots a ball or sends four object balls to a cushion.</li>
              <li>Hit your own group first, then pot a ball or reach a cushion, or it’s a foul.</li>
              <li>A foul gives your opponent ball in hand.</li>
              <li>Clear your group, then pot the 8-ball to win. Potting it early or scratching on it loses.</li>
            </ul>
          </details>

          <button
            type="submit"
            data-testid="pool-play-button"
            className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 border-2 border-emerald-200/80 cursor-pointer"
          >
            <Play className="w-5 h-5 fill-current" /> Play Pool
          </button>
        </form>
      </div>
    </div>
  );
}
