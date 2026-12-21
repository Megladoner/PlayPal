import { BarChart3, Check, ChevronRight, Upload, User, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  formatChessEndReason,
  formatChessGameDate,
  formatChessModeLabel,
  formatChessResultLabel,
  loadChessStats,
  type ChessStatsStore,
  type SavedChessGame,
} from '../chess/chessStats';
import {
  getLudoTotalPlayed,
  PRESET_AVATARS,
  resizeImageFileToDataUrl,
  sanitizeProfileName,
  type PresetAvatarId,
  type ProfileInput,
  type UserProfile,
} from '../profile/profileStore';
import { PlayerAvatar } from './PlayerAvatar';

interface ProfileModalProps {
  mode: 'onboarding' | 'manage';
  profile: UserProfile | null;
  pendingRoomCode?: string | null;
  onSave: (input: ProfileInput) => void;
  onClose?: () => void;
  onOpenSavedChessGame?: (game: SavedChessGame) => void;
}

export function ProfileModal({
  mode,
  profile,
  pendingRoomCode = null,
  onSave,
  onClose,
  onOpenSavedChessGame,
}: ProfileModalProps) {
  const isOnboarding = mode === 'onboarding';
  const [activeTab, setActiveTab] = useState<'profile' | 'stats'>('profile');
  const [name, setName] = useState(profile?.name ?? '');
  const [avatarType, setAvatarType] = useState<'preset' | 'custom'>(profile?.avatarType ?? 'preset');
  const [avatarId, setAvatarId] = useState<PresetAvatarId>(profile?.avatarId ?? 'explorer');
  const [customImageDataUrl, setCustomImageDataUrl] = useState<string | undefined>(
    profile?.customImageDataUrl,
  );
  const [error, setError] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [chessStats, setChessStats] = useState<ChessStatsStore>(() => loadChessStats());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOnboarding || activeTab !== 'stats') return;
    setChessStats(loadChessStats());
  }, [activeTab, isOnboarding]);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = sanitizeProfileName(name);
    if (!cleanName) {
      setError('Please enter your name to continue.');
      return;
    }
    setError('');
    onSave({
      name: cleanName,
      avatarType: avatarType === 'custom' && customImageDataUrl ? 'custom' : 'preset',
      avatarId,
      customImageDataUrl: avatarType === 'custom' ? customImageDataUrl : undefined,
    });
    if (!isOnboarding) {
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1800);
    }
  };

  const ludoStats = profile?.stats.ludo;
  const totalLudoPlayed = ludoStats ? getLudoTotalPlayed(ludoStats) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-[2px]"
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
      <div className="player-card-frame w-full max-w-[440px] max-h-[90vh] overflow-y-auto rounded-3xl p-5 sm:p-6 flex flex-col gap-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <h2 id="profile-modal-title" className="font-display text-2xl font-bold text-white">
            {isOnboarding ? 'Create Your Profile' : 'Player Profile'}
          </h2>
          {!isOnboarding && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile menu"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-blue-100 hover:bg-white/10 transition-colors cursor-pointer"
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

        {/* Tabs in Manage Mode */}
        {!isOnboarding && (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]" role="tablist" aria-label="Profile tabs">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'profile'}
              onClick={() => setActiveTab('profile')}
              className={`h-9 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'profile'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-blue-100 hover:bg-white/10'
              }`}
            >
              <User className="w-4 h-4" />
              <span>Profile</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'stats'}
              data-testid="profile-stats-tab"
              onClick={() => setActiveTab('stats')}
              className={`h-9 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'stats'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-blue-100 hover:bg-white/10'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Stats</span>
            </button>
          </div>
        )}

        {/* Profile Form */}
        {(isOnboarding || activeTab === 'profile') && (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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

            {/* Name Input */}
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

            <button
              type="submit"
              data-testid="profile-save-button"
              className="w-full h-11 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 font-display font-bold text-base flex items-center justify-center gap-2 border border-emerald-200/80 shadow-[0_6px_18px_rgba(16,185,129,0.35)] transition-all cursor-pointer"
            >
              {savedNotice ? (
                <>
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>Saved</span>
                </>
              ) : isOnboarding && pendingRoomCode ? (
                <span>Continue to Room</span>
              ) : isOnboarding ? (
                <span>Save &amp; Continue</span>
              ) : (
                <span>Save Changes</span>
              )}
            </button>
          </form>
        )}

        {/* Per-Game Stats Tracker */}
        {!isOnboarding && activeTab === 'stats' && ludoStats && (
          <div className="flex flex-col gap-3" data-testid="profile-stats-panel">
            {/* Classic Ludo Tracker */}
            <div className="rounded-2xl bg-[#052654] border border-amber-400/50 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-display text-lg font-bold text-white">Classic Ludo</div>
                <div className="text-xs font-bold text-amber-300 tabular-nums">
                  {totalLudoPlayed} Played
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-ludo-ai">
                    {ludoStats.vsAiPlayed}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Vs AI</div>
                </div>
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-ludo-room">
                    {ludoStats.roomPlayed}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Rooms</div>
                </div>
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-ludo-local">
                    {ludoStats.localPlayed}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Local</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10 text-center">
                <div>
                  <div className="text-sm font-bold text-emerald-300 tabular-nums">{ludoStats.wins}</div>
                  <div className="text-[10px] text-blue-200/80">Wins</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-rose-300 tabular-nums">{ludoStats.captures}</div>
                  <div className="text-[10px] text-blue-200/80">Captures</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-amber-300 tabular-nums">{ludoStats.sixesRolled}</div>
                  <div className="text-[10px] text-blue-200/80">Sixes</div>
                </div>
              </div>
            </div>

            {/* Chess Tracker */}
            <div
              className="rounded-2xl bg-[#052654] border border-amber-400/50 p-4 flex flex-col gap-3"
              data-testid="chess-stats-card"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-display text-lg font-bold text-white">Chess</div>
                <div className="text-xs font-bold text-amber-300 tabular-nums" data-testid="stat-chess-played">
                  {chessStats.totals.played} Played
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-chess-ai">
                    {chessStats.totals.computer}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Vs AI</div>
                </div>
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-chess-rooms">
                    {chessStats.totals.online}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Rooms</div>
                </div>
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-chess-local">
                    {chessStats.totals.local}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Local</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10 text-center">
                <div>
                  <div className="text-sm font-bold text-emerald-300 tabular-nums" data-testid="stat-chess-wins">
                    {chessStats.totals.wins}
                  </div>
                  <div className="text-[10px] text-blue-200/80">Wins</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-rose-300 tabular-nums" data-testid="stat-chess-losses">
                    {chessStats.totals.losses}
                  </div>
                  <div className="text-[10px] text-blue-200/80">Losses</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-amber-300 tabular-nums" data-testid="stat-chess-draws">
                    {chessStats.totals.draws}
                  </div>
                  <div className="text-[10px] text-blue-200/80">Draws</div>
                </div>
              </div>
            </div>

            {/* Recent Chess Games */}
            <div className="rounded-2xl bg-[#052654] border border-white/15 p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-display text-sm font-bold text-white">Recent games</div>
                <div className="text-[11px] font-medium text-blue-200/75 tabular-nums">
                  {chessStats.recentGames.length}
                </div>
              </div>

              {chessStats.recentGames.length === 0 ? (
                <div className="py-3 text-center text-xs text-blue-200/70">
                  No finished chess games yet.
                </div>
              ) : (
                <div className="flex flex-col gap-1.5" data-testid="chess-recent-games">
                  {chessStats.recentGames.map((game) => {
                    const resultColor =
                      game.outcome === 'win'
                        ? 'text-emerald-300'
                        : game.outcome === 'loss'
                          ? 'text-rose-300'
                          : 'text-amber-300';
                    const isClickable = Boolean(onOpenSavedChessGame);
                    return (
                      <button
                        key={game.id}
                        type="button"
                        disabled={!isClickable}
                        onClick={() => onOpenSavedChessGame?.(game)}
                        data-testid={`chess-recent-game-${game.id}`}
                        className="w-full rounded-xl bg-[#083875] hover:bg-[#0b4ca0] disabled:hover:bg-[#083875] border border-white/10 px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-bold text-white truncate">
                              vs {game.opponentName}
                            </span>
                            <span className="text-[10px] font-semibold text-blue-200/80 shrink-0">
                              · {formatChessModeLabel(game.mode)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-blue-200/80">
                            <span className={`font-bold ${resultColor}`}>
                              {formatChessResultLabel(game.outcome)}
                            </span>
                            <span>· {formatChessEndReason(game.endReason)}</span>
                            <span>· {formatChessGameDate(game.playedAt)}</span>
                          </div>
                        </div>
                        {isClickable && (
                          <ChevronRight className="w-4 h-4 text-blue-200/70 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
