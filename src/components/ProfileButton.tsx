import type { UserProfile } from '../profile/profileStore';
import { PlayerAvatar } from './PlayerAvatar';

interface ProfileButtonProps {
  profile: UserProfile;
  onClick: () => void;
}

export function ProfileButton({ profile, onClick }: ProfileButtonProps) {
  return (
    <button
      type="button"
      data-testid="profile-button"
      onClick={onClick}
      aria-label={`Open profile menu for ${profile.name}`}
      className="h-10 sm:h-11 pl-1 pr-2.5 sm:pl-1.5 sm:pr-3.5 rounded-full bg-[#083875]/92 hover:bg-[#0b4ca0] border-2 border-amber-400/85 text-white flex items-center gap-1.5 sm:gap-2 shadow-[0_4px_14px_rgba(4,22,54,0.45)] transition-colors cursor-pointer min-w-0 max-w-[144px] sm:max-w-[190px]"
    >
      <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-full overflow-hidden border border-white/75 bg-slate-100 shrink-0 block">
        <PlayerAvatar
          avatarId={profile.avatarId}
          imageUrl={profile.avatarType === 'custom' ? profile.customImageDataUrl : undefined}
          name={profile.name}
        />
      </span>
      <span className="font-display text-xs sm:text-sm font-semibold truncate">{profile.name}</span>
    </button>
  );
}
