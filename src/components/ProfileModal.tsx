import { ArrowLeft, BarChart3, Check, ChevronRight, History, Upload, User, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { loadCarromStats, type CarromStatsStore } from '../carrom/carromStats';
import {
  formatChessDuration,
  formatChessEndReason,
  formatChessGameDateGroup,
  formatChessGameTime,
  formatChessModeLabel,
  formatChessResultLabel,
  loadChessStats,
  type ChessStatsStore,
  type SavedChessGame,
} from '../chess/chessStats';
import {
  FLAPPY_MAX_REPLAYS,
  FLAPPY_MIN_REPLAY_SCORE,
  formatFlappyBirdLabel,
  formatFlappyDateGroup,
  formatFlappyDuration,
  formatFlappyMedalLabel,
  formatFlappySkyLabel,
  formatFlappyTime,
  getDisplayFlappyReplays,
  getTotalMedalCount,
  loadFlappyStats,
  type FlappyStatsStore,
  type SavedFlappyRun,
} from '../flappy/flappyStats';
import {
  getLudoTotalPlayed,
  PRESET_AVATARS,
  resizeImageFileToDataUrl,
  sanitizeProfileName,
  type PresetAvatarId,
  type ProfileInput,
  type UserProfile,
} from '../profile/profileStore';
import { STATS_MERGED_EVENT, STATS_UPDATED_EVENT } from '../sync/events';
import { adoptAccount, isSyncConfigured, type AccountResult } from '../sync/syncClient';
import { AccountFields, AccountPanel, useAccountForm } from './AccountSync';
import { PlayerAvatar } from './PlayerAvatar';
import { SlidingPillGroup } from './SlidingPill';

interface ProfileModalProps {
  mode: 'onboarding' | 'manage';
  profile: UserProfile | null;
  pendingRoomCode?: string | null;
  onSave: (input: ProfileInput) => void;
  onClose?: () => void;
  onOpenSavedChessGame?: (game: SavedChessGame) => void;
  onOpenSavedFlappyRun?: (run: SavedFlappyRun) => void;
}

export function ProfileModal({
  mode,
  profile,
  pendingRoomCode = null,
  onSave,
  onClose,
  onOpenSavedChessGame,
  onOpenSavedFlappyRun,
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
  const [showChessReplays, setShowChessReplays] = useState(false);
  const [flappyStats, setFlappyStats] = useState<FlappyStatsStore>(() => loadFlappyStats());
  const [showFlappyReplays, setShowFlappyReplays] = useState(false);
  const [carromStats, setCarromStats] = useState<CarromStatsStore>(() => loadCarromStats());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Accounts exist only when a sync server is configured; otherwise the gate is unchanged.
  const account = useAccountForm('register');
  const needsAccount = isOnboarding && isSyncConfigured();
  const isLogin = needsAccount && account.kind === 'login';

  useEffect(() => {
    if (isOnboarding || activeTab !== 'stats') return;
    setChessStats(loadChessStats());
    setFlappyStats(loadFlappyStats());
    setCarromStats(loadCarromStats());
  }, [activeTab, isOnboarding]);

  useEffect(() => {
    const onMerged = () => {
      setChessStats(loadChessStats());
      setFlappyStats(loadFlappyStats());
      setCarromStats(loadCarromStats());
    };
    window.addEventListener(STATS_MERGED_EVENT, onMerged);
    window.addEventListener(STATS_UPDATED_EVENT, onMerged);
    return () => {
      window.removeEventListener(STATS_MERGED_EVENT, onMerged);
      window.removeEventListener(STATS_UPDATED_EVENT, onMerged);
    };
  }, []);

  const replayGroups = useMemo(() => {
    const sorted = [...chessStats.recentGames].sort((a, b) => b.playedAt - a.playedAt);
    const groups: { label: string; games: SavedChessGame[] }[] = [];
    const nowMs = Date.now();
    for (const game of sorted) {
      const label = formatChessGameDateGroup(game.playedAt, nowMs);
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.games.push(game);
      } else {
        groups.push({ label, games: [game] });
      }
    }
    return groups;
  }, [chessStats.recentGames]);

  const flappyDisplayReplays = useMemo(
    () => getDisplayFlappyReplays(flappyStats),
    [flappyStats],
  );

  const flappyReplayGroups = useMemo(() => {
    const groups: { label: string; runs: SavedFlappyRun[] }[] = [];
    const nowMs = Date.now();
    for (const run of flappyDisplayReplays) {
      const label = formatFlappyDateGroup(run.playedAt, nowMs);
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.runs.push(run);
      } else {
        groups.push({ label, runs: [run] });
      }
    }
    return groups;
  }, [flappyDisplayReplays]);

  const flappyTotalMedals = getTotalMedalCount(flappyStats.totals.medals);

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

  const ludoStats = profile?.stats.ludo;
  const totalLudoPlayed = ludoStats ? getLudoTotalPlayed(ludoStats) : 0;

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
            {!isOnboarding && activeTab === 'stats' && (showChessReplays || showFlappyReplays) && (
              <button
                type="button"
                data-testid={showFlappyReplays ? 'flappy-replays-back' : 'chess-replays-back'}
                onClick={() => {
                  setShowChessReplays(false);
                  setShowFlappyReplays(false);
                }}
                aria-label="Back to stats"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-blue-100 bg-[#052654] hover:bg-[#083875] border border-white/15 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h2 id="profile-modal-title" className="font-display text-2xl font-bold text-white truncate">
              {isOnboarding
                ? 'Create Your Profile'
                : activeTab === 'stats' && showChessReplays
                  ? 'Chess Replays'
                  : activeTab === 'stats' && showFlappyReplays
                    ? 'Flappy Replays'
                    : 'Player Profile'}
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

        {/* Tabs in Manage Mode */}
        {!isOnboarding && !showChessReplays && !showFlappyReplays && (
          <SlidingPillGroup
            activeKey={activeTab}
            pillClassName="bg-amber-400 shadow-sm"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]"
            role="tablist"
            ariaLabel="Profile tabs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'profile'}
              onClick={() => {
                setShowChessReplays(false);
                setShowFlappyReplays(false);
                setActiveTab('profile');
              }}
              className={`relative z-10 h-9 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'profile'
                  ? 'text-slate-950'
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
              onClick={() => {
                setShowChessReplays(false);
                setShowFlappyReplays(false);
                setActiveTab('stats');
              }}
              className={`relative z-10 h-9 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'stats'
                  ? 'text-slate-950'
                  : 'text-blue-100 hover:bg-white/10'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Stats</span>
            </button>
          </SlidingPillGroup>
        )}

        {!isOnboarding && activeTab === 'profile' && profile && <AccountPanel displayName={profile.name} />}

        {/* Profile Form */}
        {(isOnboarding || activeTab === 'profile') && (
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
        )}

        {/* Per-Game Stats Tracker */}
        {!isOnboarding && activeTab === 'stats' && !showChessReplays && !showFlappyReplays && ludoStats && (
          <div className="flex flex-col gap-3 ui-slide-right" data-testid="profile-stats-panel">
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

              <button
                type="button"
                data-testid="chess-replays-button"
                onClick={() => setShowChessReplays(true)}
                className="w-full h-9 px-3 rounded-xl bg-[#083875] hover:bg-[#0b4ca0] border border-white/15 flex items-center justify-between gap-2 text-xs font-semibold text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <History className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>Replays</span>
                </span>
                <span className="inline-flex items-center gap-1 text-blue-200/85 tabular-nums shrink-0">
                  <span>{chessStats.recentGames.length}</span>
                  <ChevronRight className="w-4 h-4 text-blue-200/70" />
                </span>
              </button>
            </div>

            {/* Flappy Bird Tracker */}
            <div
              className="rounded-2xl bg-[#052654] border border-amber-400/50 p-4 flex flex-col gap-3"
              data-testid="flappy-stats-card"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-display text-lg font-bold text-white">Flappy Bird</div>
                <div className="text-xs font-bold text-amber-300 tabular-nums" data-testid="stat-flappy-runs">
                  {flappyStats.totals.totalRuns} {flappyStats.totals.totalRuns === 1 ? 'Run' : 'Runs'}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-flappy-classic">
                    {flappyStats.totals.classicRuns}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Classic</div>
                </div>
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-flappy-custom">
                    {flappyStats.totals.customRuns}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Custom</div>
                </div>
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-amber-300 tabular-nums" data-testid="stat-flappy-best-classic">
                    {flappyStats.totals.bestClassicScore}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Best Classic</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/10 text-center">
                <div>
                  <div className="text-sm font-bold text-emerald-300 tabular-nums" data-testid="stat-flappy-pipes">
                    {flappyStats.totals.totalPipes}
                  </div>
                  <div className="text-[10px] text-blue-200/80">Total Pipes</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-amber-300 tabular-nums" data-testid="stat-flappy-medals">
                    {flappyTotalMedals}
                  </div>
                  <div className="text-[10px] text-blue-200/80">Medals</div>
                </div>
              </div>

              <div
                className="grid grid-cols-4 gap-1.5 pt-1 border-t border-white/10 text-center text-[10px] tabular-nums"
                data-testid="stat-flappy-medal-breakdown"
              >
                <div className="rounded-lg bg-[#083875]/70 px-1 py-1">
                  <span className="font-bold text-orange-300">
                    {flappyStats.totals.medals.bronze}
                  </span>
                  <div className="text-[9px] text-blue-200/75 leading-tight">Bronze</div>
                </div>
                <div className="rounded-lg bg-[#083875]/70 px-1 py-1">
                  <span className="font-bold text-slate-200">
                    {flappyStats.totals.medals.silver}
                  </span>
                  <div className="text-[9px] text-blue-200/75 leading-tight">Silver</div>
                </div>
                <div className="rounded-lg bg-[#083875]/70 px-1 py-1">
                  <span className="font-bold text-amber-300">
                    {flappyStats.totals.medals.gold}
                  </span>
                  <div className="text-[9px] text-blue-200/75 leading-tight">Gold</div>
                </div>
                <div className="rounded-lg bg-[#083875]/70 px-1 py-1">
                  <span className="font-bold text-cyan-200">
                    {flappyStats.totals.medals.platinum}
                  </span>
                  <div className="text-[9px] text-blue-200/75 leading-tight">Platinum</div>
                </div>
              </div>

              <div
                className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10 text-center"
                data-testid="stat-flappy-online"
              >
                {(
                  [
                    ['Online runs', flappyStats.totals.onlineRuns, 'runs'],
                    ['Online wins', flappyStats.totals.onlineWins, 'wins'],
                    ['Best online', flappyStats.totals.bestOnlineScore, 'best'],
                  ] as const
                ).map(([label, value, id]) => (
                  <div key={id}>
                    <div className="text-sm font-bold text-sky-200 tabular-nums" data-testid={`stat-flappy-online-${id}`}>
                      {value}
                    </div>
                    <div className="text-[10px] text-blue-200/80">{label}</div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                data-testid="flappy-replays-button"
                onClick={() => setShowFlappyReplays(true)}
                className="w-full h-9 px-3 rounded-xl bg-[#083875] hover:bg-[#0b4ca0] border border-white/15 flex items-center justify-between gap-2 text-xs font-semibold text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <History className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>Replays</span>
                </span>
                <span className="inline-flex items-center gap-1 text-blue-200/85 tabular-nums shrink-0">
                  <span>{flappyDisplayReplays.length}</span>
                  <ChevronRight className="w-4 h-4 text-blue-200/70" />
                </span>
              </button>
            </div>

            {/* Carrom Tracker (lifetime totals only, no replays) */}
            <div
              className="rounded-2xl bg-[#052654] border border-amber-400/50 p-4 flex flex-col gap-3"
              data-testid="carrom-stats-card"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-display text-lg font-bold text-white">Carrom</div>
                <div className="text-xs font-bold text-amber-300 tabular-nums" data-testid="stat-carrom-played">
                  {carromStats.totals.played} Played
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-carrom-ai">
                    {carromStats.totals.vsAi}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Vs AI</div>
                </div>
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-carrom-rooms">
                    {carromStats.totals.online}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Rooms</div>
                </div>
                <div className="rounded-xl bg-[#083875] border border-white/10 p-2.5 text-center">
                  <div className="font-display text-xl font-bold text-white tabular-nums" data-testid="stat-carrom-local">
                    {carromStats.totals.local}
                  </div>
                  <div className="text-[11px] font-medium text-blue-200/85">Local</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10 text-center">
                <div>
                  <div className="text-sm font-bold text-emerald-300 tabular-nums" data-testid="stat-carrom-wins">
                    {carromStats.totals.wins}
                  </div>
                  <div className="text-[10px] text-blue-200/80">Wins</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-rose-300 tabular-nums" data-testid="stat-carrom-losses">
                    {carromStats.totals.losses}
                  </div>
                  <div className="text-[10px] text-blue-200/80">Losses</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-amber-300 tabular-nums" data-testid="stat-carrom-draws">
                    {carromStats.totals.draws}
                  </div>
                  <div className="text-[10px] text-blue-200/80">Draws</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/10 text-center">
                <div className="rounded-lg bg-[#083875]/70 px-2 py-1.5">
                  <div className="text-sm font-bold text-sky-200 tabular-nums" data-testid="stat-carrom-coins">
                    {carromStats.totals.coinsPotted}
                  </div>
                  <div className="text-[10px] text-blue-200/80">Coins Potted</div>
                </div>
                <div className="rounded-lg bg-[#083875]/70 px-2 py-1.5">
                  <div className="text-sm font-bold text-rose-300 tabular-nums" data-testid="stat-carrom-queens">
                    {carromStats.totals.queensCovered}
                  </div>
                  <div className="text-[10px] text-blue-200/80">Queens Covered</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Dedicated Chess Replays Section */}
        {!isOnboarding && activeTab === 'stats' && showChessReplays && (
          <div className="flex flex-col gap-3 ui-slide-left" data-testid="chess-replays-section">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="text-xs font-medium text-blue-200/80">
                Sorted by date &amp; time (newest first)
              </div>
              <div className="text-xs font-bold text-amber-300 tabular-nums shrink-0">
                {chessStats.recentGames.length} Saved
              </div>
            </div>

            {replayGroups.length === 0 ? (
              <div className="rounded-2xl bg-[#052654] border border-white/15 px-4 py-8 text-center text-xs text-blue-200/75">
                No finished chess games yet.
              </div>
            ) : (
              <div className="flex flex-col gap-3" data-testid="chess-recent-games">
                {replayGroups.map((group) => (
                  <div key={group.label} className="flex flex-col gap-1.5">
                    <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-amber-300/90">
                      {group.label}
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {group.games.map((game) => {
                        const resultColor =
                          game.outcome === 'win'
                            ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
                            : game.outcome === 'loss'
                              ? 'text-rose-300 bg-rose-500/15 border-rose-400/35'
                              : 'text-amber-300 bg-amber-500/15 border-amber-400/35';
                        const fullMoves = Math.ceil(game.movesSan.length / 2);
                        const duration = formatChessDuration(game.durationMs);
                        const isClickable = Boolean(onOpenSavedChessGame);
                        return (
                          <button
                            key={game.id}
                            type="button"
                            disabled={!isClickable}
                            onClick={() => onOpenSavedChessGame?.(game)}
                            data-testid={`chess-recent-game-${game.id}`}
                            className="w-full rounded-2xl bg-[#052654] hover:bg-[#083875] disabled:hover:bg-[#052654] border border-white/15 px-3 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                          >
                            <div className="min-w-0 flex-1 flex flex-col gap-1">
                              <div className="flex items-center justify-between gap-2 min-w-0">
                                <span className="text-sm font-bold text-white truncate">
                                  vs {game.opponentName}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${resultColor}`}
                                >
                                  {formatChessResultLabel(game.outcome)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-blue-200/85">
                                <span className="font-semibold text-sky-200">
                                  {formatChessModeLabel(game.mode)}
                                </span>
                                {game.timeControlLabel && (
                                  <span>· {game.timeControlLabel}</span>
                                )}
                                <span>· {formatChessEndReason(game.endReason)}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-blue-200/70 tabular-nums">
                                <span>{formatChessGameTime(game.playedAt)}</span>
                                <span>· {fullMoves} {fullMoves === 1 ? 'move' : 'moves'}</span>
                                {duration && <span>· {duration}</span>}
                                <span className="capitalize">
                                  · {game.playerSide === 'w' ? 'White' : 'Black'}
                                </span>
                              </div>
                            </div>
                            {isClickable && (
                              <ChevronRight className="w-4 h-4 text-blue-200/70 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Dedicated Flappy Replays Section */}
        {!isOnboarding && activeTab === 'stats' && showFlappyReplays && (
          <div className="flex flex-col gap-3 ui-slide-left" data-testid="flappy-replays-section">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="text-xs font-medium text-blue-200/80">
                Scores {FLAPPY_MIN_REPLAY_SCORE}+ saved · newest first (max {FLAPPY_MAX_REPLAYS})
              </div>
              <div className="text-xs font-bold text-amber-300 tabular-nums shrink-0">
                {flappyDisplayReplays.length} Saved
              </div>
            </div>

            {flappyReplayGroups.length === 0 ? (
              <div className="rounded-2xl bg-[#052654] border border-white/15 px-4 py-8 text-center text-xs text-blue-200/75">
                No replays saved yet. Score {FLAPPY_MIN_REPLAY_SCORE} or more to store a replay.
              </div>
            ) : (
              <div className="flex flex-col gap-3" data-testid="flappy-recent-runs">
                {flappyReplayGroups.map((group) => (
                  <div key={group.label} className="flex flex-col gap-1.5">
                    <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-amber-300/90">
                      {group.label}
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {group.runs.map((run) => {
                        const isBestClassic = flappyStats.bestClassicReplay?.id === run.id;
                        const medalLabel = formatFlappyMedalLabel(run.medal);
                        const medalClass =
                          run.medal === 'platinum'
                            ? 'text-cyan-200 bg-cyan-500/15 border-cyan-300/35'
                            : run.medal === 'gold'
                              ? 'text-amber-300 bg-amber-500/15 border-amber-400/35'
                              : run.medal === 'silver'
                                ? 'text-slate-200 bg-slate-400/15 border-slate-300/35'
                                : 'text-orange-300 bg-orange-500/15 border-orange-400/35';
                        const isClickable = Boolean(onOpenSavedFlappyRun);
                        return (
                          <button
                            key={run.id}
                            type="button"
                            disabled={!isClickable}
                            onClick={() => onOpenSavedFlappyRun?.(run)}
                            data-testid={`flappy-recent-run-${run.id}`}
                            className="w-full rounded-2xl bg-[#052654] hover:bg-[#083875] disabled:hover:bg-[#052654] border border-white/15 px-3 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                          >
                            <div className="min-w-0 flex-1 flex flex-col gap-1">
                              <div className="flex items-center justify-between gap-2 min-w-0">
                                <span className="text-sm font-bold text-white tabular-nums truncate">
                                  Score {run.score}
                                </span>
                                <span className="flex items-center gap-1 shrink-0">
                                  {isBestClassic && (
                                    <span className="px-1.5 py-0.5 rounded-md border text-[10px] font-bold text-amber-200 bg-amber-500/20 border-amber-300/45">
                                      Best
                                    </span>
                                  )}
                                  <span
                                    className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${
                                      run.isFair
                                        ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35'
                                        : 'text-sky-200 bg-sky-500/15 border-sky-400/35'
                                    }`}
                                  >
                                    {run.isFair ? 'Classic' : 'Custom'}
                                  </span>
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-blue-200/85">
                                <span className="font-semibold text-sky-200">
                                  {formatFlappyBirdLabel(run.birdColor)} · {formatFlappySkyLabel(run.skyTheme)}
                                </span>
                                {medalLabel && (
                                  <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none ${medalClass}`}>
                                    {medalLabel}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-blue-200/70 tabular-nums">
                                <span>{formatFlappyTime(run.playedAt)}</span>
                                <span>· {formatFlappyDuration(run.durationMs)}</span>
                              </div>
                            </div>
                            {isClickable && (
                              <ChevronRight className="w-4 h-4 text-blue-200/70 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
