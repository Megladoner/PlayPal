import { Check, Music, SkipForward, Upload, VolumeX, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  THEME_MUSIC_TRACKS,
  themeMusic,
  type ThemeMusicSettings,
  type ThemeMusicTrackMode,
} from '../audio/themeMusic';
import {
  PRESET_AVATARS,
  resizeImageFileToDataUrl,
  sanitizeProfileName,
  type PresetAvatarId,
  type ProfileInput,
  type UserProfile,
} from '../profile/profileStore';
import { adoptAccount, isSyncConfigured, type AccountResult } from '../sync/syncClient';
import { AccountFields, AccountPanel, useAccountForm } from './AccountSync';
import { PlayerAvatar } from './PlayerAvatar';

interface ProfileModalProps {
  mode: 'onboarding' | 'manage';
  profile: UserProfile | null;
  pendingRoomCode?: string | null;
  onSave: (input: ProfileInput) => void;
  onClose?: () => void;
}

export function ProfileModal({
  mode,
  profile,
  pendingRoomCode = null,
  onSave,
  onClose,
}: ProfileModalProps) {
  const isOnboarding = mode === 'onboarding';
  const [name, setName] = useState(profile?.name ?? '');
  const [avatarType, setAvatarType] = useState<'preset' | 'custom'>(profile?.avatarType ?? 'preset');
  const [avatarId, setAvatarId] = useState<PresetAvatarId>(profile?.avatarId ?? 'explorer');
  const [customImageDataUrl, setCustomImageDataUrl] = useState<string | undefined>(
    profile?.customImageDataUrl,
  );
  const [error, setError] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [musicSettings, setMusicSettings] = useState<ThemeMusicSettings>(() =>
    themeMusic.getSettings(),
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Accounts exist only when a sync server is configured; otherwise the gate is unchanged.
  const account = useAccountForm('register');
  const needsAccount = isOnboarding && isSyncConfigured();
  const isLogin = needsAccount && account.kind === 'login';

  useEffect(() => {
    setMusicSettings(themeMusic.getSettings());
    return themeMusic.subscribe(setMusicSettings);
  }, []);

  useEffect(() => {
    if (isOnboarding || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOnboarding, onClose]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setUploading(true);
    try {
      const dataUrl = await resizeImageFileToDataUrl(file);
      setCustomImageDataUrl(dataUrl);
      setAvatarType('custom');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load image.');
    } finally {
      setUploading(false);
    }
  };

  const profileInput = (displayName: string): ProfileInput => ({
    name: displayName,
    avatarType: avatarType === 'custom' && customImageDataUrl ? 'custom' : 'preset',
    avatarId,
    customImageDataUrl: avatarType === 'custom' ? customImageDataUrl : undefined,
  });

  const enterWithAccount = (result: AccountResult) => {
    const displayName = sanitizeProfileName(result.user.displayName) || result.user.username;
    // Saves the local profile first, so the account's stats have somewhere to go.
    onSave(profileInput(displayName));
    void adoptAccount(result);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = sanitizeProfileName(name);
    if (!cleanName && !isLogin) {
      setError('Please enter your name to continue.');
      return;
    }
    setError('');
    if (needsAccount) {
      void account.submit(cleanName, enterWithAccount);
      return;
    }
    onSave(profileInput(cleanName));
    if (!isOnboarding) {
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1800);
    }
  };

  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      data-testid={isOnboarding ? 'profile-onboarding-modal' : 'profile-manage-modal'}
      onClick={(e) => {
        if (!isOnboarding && onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="ui-modal-card player-card-frame w-full max-w-[440px] max-h-[90vh] overflow-y-auto rounded-3xl p-5 sm:p-6 flex flex-col gap-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 id="profile-modal-title" className="font-display text-2xl font-bold text-white truncate">
              {isOnboarding ? 'Create Your Profile' : 'Player Profile'}
            </h2>
          </div>
          {!isOnboarding && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile menu"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-blue-100 hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Mode notice when invited to a room */}
        {isOnboarding && pendingRoomCode && (
          <div className="rounded-xl bg-[#052654] border border-amber-400/50 px-3 py-2 text-xs text-amber-200 font-medium">
            Set up your profile first to join room <span className="font-mono font-bold text-amber-300">{pendingRoomCode}</span>.
          </div>
        )}

        {!isOnboarding && profile && <AccountPanel displayName={profile.name} />}

        {/* Profile Form */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 ui-panel-enter">
          {/* Avatar Preview & Upload */}
          <div className="flex items-center gap-4">
            <div className="w-20 h-20 rounded-2xl overflow-hidden border-[3px] border-amber-300 bg-slate-100 shadow-lg shrink-0">
              <PlayerAvatar
                avatarId={avatarId}
                imageUrl={avatarType === 'custom' ? customImageDataUrl : undefined}
                name={name || 'Player'}
              />
            </div>
            <div className="flex flex-col gap-2 min-w-0 flex-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
                data-testid="profile-photo-input"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? 'Loading…' : 'Upload Photo'}</span>
              </button>
              {avatarType === 'custom' && customImageDataUrl && (
                <button
                  type="button"
                  onClick={() => setAvatarType('preset')}
                  className="text-[11px] font-medium text-blue-200 hover:text-white underline text-left cursor-pointer"
                >
                  Use a preset avatar instead
                </button>
              )}
            </div>
          </div>

          {/* Static Preset Avatar Picker */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-blue-100">Choose an avatar</span>
            <div className="grid grid-cols-4 gap-2.5">
              {PRESET_AVATARS.map((preset) => {
                const selected = avatarType === 'preset' && avatarId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`preset-avatar-${preset.id}`}
                    aria-label={`${preset.label} avatar`}
                    aria-pressed={selected}
                    onClick={() => {
                      setAvatarType('preset');
                      setAvatarId(preset.id);
                    }}
                    className={`relative aspect-square rounded-xl overflow-hidden border-2 transition-transform cursor-pointer ${
                      selected
                        ? 'scale-105 border-amber-300 shadow-[0_0_0_2px_rgba(250,204,21,0.85)]'
                        : 'border-white/25 hover:border-white/70 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <PlayerAvatar avatarId={preset.id} name={preset.label} />
                    {selected && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-amber-300 text-slate-950 flex items-center justify-center shadow">
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {needsAccount && <AccountFields.Tabs form={account} />}

          {!isLogin && (
            <div className="flex flex-col gap-1">
              <label htmlFor="profile-name-input" className="text-xs font-medium text-blue-100">
                Display name
              </label>
              <input
                id="profile-name-input"
                data-testid="profile-name-input"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter your name"
                maxLength={18}
                autoFocus={isOnboarding}
                className="h-11 rounded-xl bg-[#052654] border border-white/25 px-3.5 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
              />
              {error && (
                <div className="text-xs font-medium text-rose-300" role="alert">
                  {error}
                </div>
              )}
            </div>
          )}

          {needsAccount && <AccountFields.Inputs form={account} onPlayOffline={() => {
            const cleanName = sanitizeProfileName(name);
            if (cleanName) onSave(profileInput(cleanName));
          }} />}

          <button
            type="submit"
            data-testid="profile-save-button"
            disabled={needsAccount && account.busy}
            className="w-full h-11 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 font-display font-bold text-base flex items-center justify-center gap-2 border border-emerald-200/80 shadow-[0_6px_18px_rgba(16,185,129,0.35)] transition-all cursor-pointer"
          >
            {savedNotice ? (
              <>
                <Check className="w-4 h-4 stroke-[3]" />
                <span>Saved</span>
              </>
            ) : needsAccount && account.busy ? (
              <span>Please wait…</span>
            ) : isLogin ? (
              <span>Log in</span>
            ) : isOnboarding && pendingRoomCode ? (
              <span>Continue to Room</span>
            ) : isOnboarding ? (
              <span>Save &amp; Continue</span>
            ) : (
              <span>Save Changes</span>
            )}
          </button>
        </form>

        {!isOnboarding && (
          <div className="pt-3 border-t border-white/15">
            <div className="rounded-2xl bg-[#052654]/90 border border-amber-300/35 p-3.5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center border shrink-0 transition-colors ${
                      musicSettings.enabled
                        ? 'bg-amber-400/15 border-amber-300/50 text-amber-300'
                        : 'bg-slate-800/70 border-white/15 text-blue-200/60'
                    }`}
                  >
                    {musicSettings.enabled ? (
                      <Music className="w-4 h-4" />
                    ) : (
                      <VolumeX className="w-4 h-4" />
                    )}
                  </span>
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-semibold text-white leading-tight">
                      Theme Music
                    </span>
                    <span className="text-[11px] text-blue-200/70 leading-tight truncate">
                      {musicSettings.enabled
                        ? `${THEME_MUSIC_TRACKS[musicSettings.currentTrackIndex].label} · ${
                            musicSettings.trackMode === 'auto' ? 'Auto Playlist' : 'Loop'
                          }`
                        : 'Muted'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-label="Next theme track"
                    title="Next track"
                    data-testid="theme-music-skip"
                    disabled={!musicSettings.enabled}
                    onClick={() => themeMusic.skipTrack()}
                    className="h-8 w-8 rounded-xl bg-[#083875] hover:bg-[#0b4ca0] disabled:opacity-40 disabled:cursor-not-allowed text-amber-200 border border-white/20 inline-flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={musicSettings.enabled}
                    aria-label="Toggle theme music"
                    data-testid="theme-music-toggle"
                    onClick={() => themeMusic.setEnabled(!musicSettings.enabled)}
                    className={`h-8 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 inline-flex items-center gap-1.5 ${
                      musicSettings.enabled
                        ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 border-amber-200 shadow-sm'
                        : 'bg-[#083875] hover:bg-[#0b4ca0] text-blue-100 border-white/20'
                    }`}
                  >
                    {musicSettings.enabled ? (
                      <>
                        <Music className="w-3.5 h-3.5" />
                        <span>On</span>
                      </>
                    ) : (
                      <>
                        <VolumeX className="w-3.5 h-3.5" />
                        <span>Off</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div
                className={`grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#031a3d] border border-white/10 transition-opacity ${
                  musicSettings.enabled ? 'opacity-100' : 'opacity-45'
                }`}
                role="radiogroup"
                aria-label="Theme music track"
                data-testid="theme-music-tracks"
              >
                {(
                  [
                    { mode: 'auto' as ThemeMusicTrackMode, label: 'Auto' },
                    ...THEME_MUSIC_TRACKS.map((t) => ({
                      mode: t.id as ThemeMusicTrackMode,
                      label: t.label,
                    })),
                  ]
                ).map((opt) => {
                  const selected = musicSettings.trackMode === opt.mode;
                  const isCurrentInAuto =
                    musicSettings.trackMode === 'auto' &&
                    musicSettings.enabled &&
                    opt.mode === musicSettings.currentTrackIndex;
                  return (
                    <button
                      key={String(opt.mode)}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={!musicSettings.enabled}
                      data-testid={`theme-music-mode-${opt.mode}`}
                      onClick={() => themeMusic.setTrackMode(opt.mode)}
                      className={`h-7 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:cursor-not-allowed truncate px-1 ${
                        selected
                          ? 'bg-amber-400 text-slate-950 shadow-sm'
                          : isCurrentInAuto
                            ? 'bg-[#0b4ca0]/70 text-amber-200 hover:bg-[#0d5cc2]/80'
                            : 'text-blue-100/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div
                className={`flex items-center gap-3 transition-opacity ${
                  musicSettings.enabled ? 'opacity-100' : 'opacity-45'
                }`}
              >
                <input
                  id="theme-music-volume"
                  data-testid="theme-music-volume"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  disabled={!musicSettings.enabled}
                  value={Math.round(musicSettings.volume * 100)}
                  onChange={(e) => themeMusic.setVolume(Number(e.target.value) / 100)}
                  aria-label="Theme music volume"
                  className="flex-1 h-2 rounded-lg appearance-none bg-[#0b3c7d] accent-amber-400 cursor-pointer disabled:cursor-not-allowed"
                />
                <span
                  data-testid="theme-music-volume-label"
                  className="w-10 text-right font-mono text-xs font-semibold text-amber-200 tabular-nums shrink-0"
                >
                  {Math.round(musicSettings.volume * 100)}%
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
