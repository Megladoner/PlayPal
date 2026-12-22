import { ArrowLeft, Play, Shuffle, UserCheck, Users } from 'lucide-react';
import type { LocalPlayerInput } from '../game/presets';
import { PRESET_AVATARS, type PresetAvatarId, type UserProfile } from '../profile/profileStore';
import { PlayerAvatar } from './PlayerAvatar';
import { PlayPalLogo } from './PlayPalLogo';
import { ProfileButton } from './ProfileButton';

interface LocalSetupProps {
  players: LocalPlayerInput[];
  profile: UserProfile;
  onUpdatePlayer: (index: number, patch: Partial<LocalPlayerInput>) => void;
  onStartMatch: () => void;
  onBack: () => void;
  onOpenProfile: () => void;
}

export function LocalSetup({
  players,
  profile,
  onUpdatePlayer,
  onStartMatch,
  onBack,
  onOpenProfile,
}: LocalSetupProps) {
  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-4 py-5 sm:px-6 lg:px-10">
      {/* Top Bar */}
      <div className="w-full max-w-[920px] flex items-center justify-between gap-2 sm:gap-3 mb-5 ui-screen-enter">
        <button
          type="button"
          onClick={onBack}
          className="h-10 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back</span>
        </button>

        <div className="hidden sm:block shrink-0">
          <PlayPalLogo size="md" />
        </div>

        <div className="min-w-0 flex justify-end">
          <ProfileButton profile={profile} onClick={onOpenProfile} />
        </div>
      </div>

      {/* Main Card */}
      <div className="w-full max-w-[820px] player-card-frame rounded-3xl p-5 sm:p-7 flex flex-col gap-5 ui-card-enter">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/15 pb-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                Local Players
              </span>
              <span
                data-testid="local-setup-count"
                className="px-2.5 py-1 rounded-lg bg-[#052654] border border-white/20 text-xs font-bold text-sky-300 flex items-center gap-1 tabular-nums"
              >
                <Users className="w-3.5 h-3.5" />
                {players.length} Players
              </span>
            </div>
            <p className="text-xs text-blue-100/85">
              Pick a name and avatar for each friend playing on this device. These apply to this match only.
            </p>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl bg-[#052654] border border-white/15 px-3 py-2 text-xs text-amber-200 font-medium self-start sm:self-auto shrink-0">
            <Shuffle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>Colors randomized at start</span>
          </div>
        </div>

        {/* Player Cards Grid */}
        <div
          data-testid="local-setup-grid"
          className="grid grid-cols-1 sm:grid-cols-2 gap-3.5"
        >
          {players.map((entry, idx) => {
            const isPrimary = idx === 0;
            const inputId = `local-player-name-${idx}`;
            return (
              <div
                key={idx}
                data-testid={`local-player-card-${idx}`}
                className={`rounded-2xl p-4 flex flex-col gap-3 border-2 ${
                  isPrimary
                    ? 'bg-[#07346d] border-amber-400/75'
                    : 'bg-[#062d61] border-sky-300/35'
                }`}
              >
                {/* Avatar preview + Name input */}
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-xl overflow-hidden bg-slate-100 border-2 border-white/85 shrink-0">
                    <PlayerAvatar
                      avatarId={entry.avatarId}
                      imageUrl={entry.avatarUrl}
                      name={entry.name || `Player ${idx + 1}`}
                    />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={inputId} className="text-xs font-semibold text-blue-100">
                        {isPrimary ? 'Player 1' : `Friend ${idx}`}
                      </label>
                      {isPrimary ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase tracking-wide shrink-0">
                          <UserCheck className="w-3 h-3" />
                          Your Profile
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-sky-400/20 border border-sky-300/40 text-[10px] font-bold text-sky-200 uppercase shrink-0">
                          This Match
                        </span>
                      )}
                    </div>
                    <input
                      id={inputId}
                      data-testid={`local-name-input-${idx}`}
                      type="text"
                      value={entry.name}
                      onChange={(e) =>
                        onUpdatePlayer(idx, { name: e.target.value.slice(0, 18) })
                      }
                      placeholder={isPrimary ? profile.name : `Player ${idx + 1}`}
                      maxLength={18}
                      className="h-10 rounded-xl bg-[#041f46] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/45 focus:outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </div>
                </div>

                {/* Preset Avatar Quick Picker */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-medium text-blue-200/80">
                    Choose avatar
                  </span>
                  <div className="grid grid-cols-8 gap-1.5">
                    {PRESET_AVATARS.map((preset) => {
                      const selected = !entry.avatarUrl && entry.avatarId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-label={`Select ${preset.label} avatar for ${isPrimary ? 'Player 1' : `Friend ${idx}`}`}
                          aria-pressed={selected}
                          data-testid={`local-avatar-${idx}-${preset.id}`}
                          onClick={() =>
                            onUpdatePlayer(idx, {
                              avatarId: preset.id as PresetAvatarId,
                              avatarUrl: undefined,
                            })
                          }
                          className={`aspect-square rounded-lg overflow-hidden bg-slate-100 border-2 transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                            selected
                              ? 'border-amber-300 scale-105 shadow-[0_0_0_1px_rgba(250,204,21,0.9)]'
                              : 'border-white/25 opacity-75 hover:opacity-100 hover:scale-105'
                          }`}
                        >
                          <PlayerAvatar avatarId={preset.id} name={preset.label} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Start Match Button */}
        <button
          type="button"
          data-testid="local-start-match-btn"
          onClick={onStartMatch}
          className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
        >
          <Play className="w-5 h-5 fill-current" />
          <span>Start Match</span>
        </button>
      </div>
    </div>
  );
}
