import {
  ArrowLeft,
  BarChart3,
  Crown,
  Gamepad2,
  Link2,
  LogIn,
  Moon,
  Play,
  Shuffle,
  Sun,
  Sunset,
  Trophy,
  Users,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import { SlidingPillGroup } from '../components/SlidingPill';
import type { UserProfile } from '../profile/profileStore';
import { resolveBirdColor } from './flappyEngine';
import { FlappyOnlineRoom } from './FlappyOnlineRoom';
import type { FlappyRoomConfig } from './flappyRoomClient';
import {
  applyPreset,
  FLAPPY_PRESETS,
  getActivePresetId,
  isClassicFair,
  saveFlappyPersistedData,
  type FlappySettings,
  type PresetId,
  type SkyChoice,
} from './flappySettings';
import {
  loadFlappyStats,
  loadReconciledFlappyData,
  type SavedFlappyRun,
} from './flappyStats';
import { FlappyStatsModal } from './FlappyStatsModal';
import type { BirdColorChoice } from './flappyTypes';
import {
  generateFlappyRoomCode,
  getFlappyRoomCodeFromUrl,
  sanitizeFlappyRoomCode,
  type FlappyRoomKind,
} from './onlineProtocol';

type FlappyHubTab = 'practice' | 'online';

interface Props {
  profile: UserProfile | null;
  initialOnlineRoomCode?: string;
  onRoomUnavailable?: (message: string) => void;
  onBackHome: () => void;
  onOpenProfile: () => void;
  onOpenSavedFlappyRun?: (run: SavedFlappyRun) => void;
  practice?: ReactNode;
  renderPractice?: (onBackToHub: () => void) => ReactNode;
}

const BIRD_OPTIONS: Array<{ id: BirdColorChoice; label: string; sprite?: string }> = [
  { id: 'yellow', label: 'Yellow', sprite: '/flappy/yellowbird-midflap.png' },
  { id: 'blue', label: 'Blue', sprite: '/flappy/bluebird-midflap.png' },
  { id: 'red', label: 'Red', sprite: '/flappy/redbird-midflap.png' },
  { id: 'random', label: 'Random' },
];

const SKY_OPTIONS: Array<{ id: SkyChoice; label: string }> = [
  { id: 'day', label: 'Day' },
  { id: 'night', label: 'Night' },
  { id: 'auto', label: 'Auto' },
];

const PRESET_ORDER: PresetId[] = ['classic', 'chill', 'fast', 'chaos'];

const KINDS: Array<{ id: FlappyRoomKind; label: string; hint: string }> = [
  { id: 'duel', label: '1 vs 1', hint: 'Two birds · 5 watching' },
  { id: 'royale', label: 'Bird Royale', hint: 'Up to 20 birds at once' },
];

export function FlappyOnline({
  profile,
  initialOnlineRoomCode,
  onRoomUnavailable,
  onBackHome,
  onOpenProfile,
  onOpenSavedFlappyRun,
  practice,
  renderPractice,
}: Props) {
  const resolveInviteCode = () =>
    sanitizeFlappyRoomCode(initialOnlineRoomCode ?? '') || getFlappyRoomCodeFromUrl();

  const [persisted, setPersisted] = useState(() => loadReconciledFlappyData());
  const [stats, setStats] = useState(() => loadFlappyStats());
  const [tab, setTab] = useState<FlappyHubTab>(() => (resolveInviteCode() ? 'online' : 'practice'));
  const [onlineAction, setOnlineAction] = useState<'create' | 'join'>('create');
  const [playerName, setPlayerName] = useState(() => profile?.name ?? '');
  const [kind, setKind] = useState<FlappyRoomKind>('duel');
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const [practicing, setPracticing] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);

  const seatConfig = (
    mode: 'create' | 'join',
    roomCode: string,
    roomKind: FlappyRoomKind,
    chosenName?: string,
  ): FlappyRoomConfig => ({
    mode,
    roomCode,
    kind: roomKind,
    name: (chosenName ?? profile?.name ?? 'Player').trim().slice(0, 18) || 'Player',
    avatarId: profile?.avatarId,
    birdColor: resolveBirdColor(persisted.settings.birdColor),
  });

  const [room, setRoom] = useState<FlappyRoomConfig | null>(() => {
    const invited = resolveInviteCode();
    return invited ? seatConfig('join', invited, 'duel') : null;
  });

  const refreshLocalData = () => {
    setPersisted(loadReconciledFlappyData());
    setStats(loadFlappyStats());
  };

  const updateSettings = (next: FlappySettings) => {
    const updated = { ...persisted, settings: next };
    setPersisted(updated);
    saveFlappyPersistedData(updated);
  };

  if (practicing) {
    const exitPractice = () => {
      refreshLocalData();
      setPracticing(false);
    };
    return <>{renderPractice ? renderPractice(exitPractice) : practice}</>;
  }

  const enterRoom = (config: FlappyRoomConfig) => {
    setNotice('');
    window.history.replaceState(null, '', `/flappy?room=${config.roomCode}`);
    setRoom(config);
  };

  if (room) {
    return (
      <FlappyOnlineRoom
        config={room}
        profile={profile}
        onExit={(message, code) => {
          const exitedRoomCode = room.roomCode;
          if (
            onRoomUnavailable &&
            (code === 'room_not_found' || code === 'room_closed' || code === 'room_full')
          ) {
            setRoom(null);
            onRoomUnavailable(
              code === 'room_full'
                ? `Room ${exitedRoomCode} is full. Taking you to the home page…`
                : `Room ${exitedRoomCode} doesn't exist anymore. Taking you to the home page…`,
            );
            return;
          }
          window.history.replaceState(null, '', '/flappy');
          refreshLocalData();
          setTab('online');
          setNotice(message ?? '');
          setRoom(null);
        }}
      />
    );
  }

  const activePreset = getActivePresetId(persisted.settings);
  const isFair = isClassicFair(persisted.settings);
  const totals = stats.totals;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (tab === 'practice') {
      setNotice('');
      setPracticing(true);
      return;
    }

    const resolvedName =
      playerName.trim().slice(0, 18) || profile?.name.trim().slice(0, 18) || 'Player';

    if (onlineAction === 'create') {
      enterRoom(seatConfig('create', generateFlappyRoomCode(), kind, resolvedName));
      return;
    }

    const clean = sanitizeFlappyRoomCode(code);
    if (!clean) {
      setNotice('Enter a valid 6-character room code.');
      return;
    }
    enterRoom(seatConfig('join', clean, 'duel', resolvedName));
  };

  const renderBirdPicker = () => (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-blue-100">Your bird</span>
      <SlidingPillGroup
        activeKey={persisted.settings.birdColor}
        pillClassName="bg-sky-400 shadow-sm"
        className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#052654]"
        role="radiogroup"
        ariaLabel="Choose your bird color"
      >
        {BIRD_OPTIONS.map((opt) => {
          const selected = persisted.settings.birdColor === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => updateSettings({ ...persisted.settings, birdColor: opt.id })}
              className={`relative z-10 min-h-[48px] sm:h-10 px-1 sm:px-1.5 rounded-lg text-[10px] sm:text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                selected ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
              }`}
            >
              {opt.sprite ? (
                <img
                  src={opt.sprite}
                  alt=""
                  aria-hidden="true"
                  className="w-6 h-4 sm:w-5 sm:h-3.5 object-contain shrink-0"
                  style={{ imageRendering: 'pixelated' }}
                />
              ) : (
                <Shuffle className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </SlidingPillGroup>
    </div>
  );

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-4 py-3 sm:py-5 sm:px-6 lg:px-10 overflow-x-hidden">
      {/* Top non-overlapping header row */}
      <nav className="w-full max-w-[1360px] flex items-center justify-between gap-2 shrink-0 z-20 mb-2 sm:mb-3">
        <button
          type="button"
          data-testid="flappy-hub-back-home"
          onClick={onBackHome}
          className="h-10 sm:h-11 px-3 sm:px-3.5 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Home</span>
        </button>

        <div className="flex items-center gap-2 min-w-0 justify-end">
          <button
            type="button"
            data-testid="flappy-hub-stats-btn"
            onClick={() => {
              setStats(loadFlappyStats());
              setStatsOpen(true);
            }}
            className="h-10 sm:h-11 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-amber-300/60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <BarChart3 className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Stats</span>
          </button>

          {profile && (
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
            Flappy Bird
          </span>
        </header>

        {/* Centered Setup Card */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 w-full">
          <div className="player-card-frame rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
            {/* Primary Mode Tabs: Practice & Online */}
            <SlidingPillGroup
              activeKey={tab}
              pillClassName="bg-amber-400 shadow-sm"
              className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]"
              role="tablist"
              ariaLabel="Flappy Bird game mode"
            >
              <button
                type="button"
                role="tab"
                data-testid="flappy-hub-tab-practice"
                aria-selected={tab === 'practice'}
                onClick={() => {
                  setTab('practice');
                  setNotice('');
                }}
                className={`relative z-10 flex items-center justify-center gap-1.5 min-h-[42px] sm:h-10 px-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  tab === 'practice' ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
                }`}
              >
                <Gamepad2 className="w-4 h-4 shrink-0" />
                <span>Practice</span>
              </button>

              <button
                type="button"
                role="tab"
                data-testid="flappy-hub-tab-online"
                aria-selected={tab === 'online'}
                onClick={() => {
                  setTab('online');
                  setNotice('');
                }}
                className={`relative z-10 flex items-center justify-center gap-1.5 min-h-[42px] sm:h-10 px-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  tab === 'online' ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
                }`}
              >
                <Link2 className="w-4 h-4 shrink-0" />
                <span>Online</span>
              </button>
            </SlidingPillGroup>

            {tab === 'practice' ? (
              <div key="flappy-practice-panel" className="flex flex-col gap-3.5 ui-panel-enter">
                {/* Personal Bests Strip */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-[#052654] border border-white/15 px-2.5 py-2 flex flex-col items-center">
                    <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider font-semibold text-blue-200/75">
                      <Trophy className="w-3 h-3 text-amber-300" />
                      Best
                    </span>
                    <span className="font-display text-lg font-bold text-amber-300 tabular-nums leading-tight mt-0.5">
                      {persisted.bestScore}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 px-2.5 py-2 flex flex-col items-center">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-blue-200/75">
                      Custom
                    </span>
                    <span className="font-display text-lg font-bold text-sky-300 tabular-nums leading-tight mt-0.5">
                      {persisted.bestCustomScore > 0 ? persisted.bestCustomScore : '—'}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#052654] border border-white/15 px-2.5 py-2 flex flex-col items-center">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-blue-200/75">
                      Runs
                    </span>
                    <span className="font-display text-lg font-bold text-white tabular-nums leading-tight mt-0.5">
                      {totals.totalRuns}
                    </span>
                  </div>
                </div>

                {/* Bird Picker */}
                {renderBirdPicker()}

                {/* Physics Preset Picker */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-100">
                      <span>Physics</span>
                      {!isFair && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-300/45 text-[9px] font-bold text-amber-200 uppercase">
                          Custom
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] text-amber-200/80 truncate">
                      {activePreset ? FLAPPY_PRESETS[activePreset].description : 'Tweaked in Settings'}
                    </span>
                  </div>
                  <SlidingPillGroup
                    activeKey={activePreset ?? 'none'}
                    pillClassName="bg-emerald-400 shadow-sm"
                    className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#052654]"
                    role="radiogroup"
                    ariaLabel="Choose physics preset"
                  >
                    {PRESET_ORDER.map((presetId) => {
                      const selected = activePreset === presetId;
                      return (
                        <button
                          key={presetId}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => updateSettings(applyPreset(persisted.settings, presetId))}
                          className={`relative z-10 h-9 px-1 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                            selected ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
                          }`}
                        >
                          {presetId === 'classic' ? 'Classic' : FLAPPY_PRESETS[presetId].label}
                        </button>
                      );
                    })}
                  </SlidingPillGroup>
                </div>

                {/* Sky Selector */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-blue-100">Sky</span>
                  <SlidingPillGroup
                    activeKey={persisted.settings.skyTheme}
                    pillClassName="bg-amber-400 shadow-sm"
                    className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
                    role="radiogroup"
                    ariaLabel="Choose sky theme"
                  >
                    {SKY_OPTIONS.map((opt) => {
                      const selected = persisted.settings.skyTheme === opt.id;
                      const Icon =
                        opt.id === 'day' ? Sun : opt.id === 'night' ? Moon : Sunset;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => updateSettings({ ...persisted.settings, skyTheme: opt.id })}
                          className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                            selected ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </SlidingPillGroup>
                </div>

                <p className="text-[11px] text-center text-blue-200/70">
                  Weather, pipe styles &amp; fun modifiers live in Settings while you play.
                </p>
              </div>
            ) : (
              <div key="flappy-online-panel" className="flex flex-col gap-3.5 ui-panel-enter">
                {/* Create / Join Toggle */}
                <SlidingPillGroup
                  activeKey={onlineAction}
                  pillClassName="bg-sky-400 shadow-sm"
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]"
                  role="tablist"
                  ariaLabel="Online room action"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="flappy-online-create-tab"
                    aria-selected={onlineAction === 'create'}
                    onClick={() => {
                      setOnlineAction('create');
                      setNotice('');
                    }}
                    className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      onlineAction === 'create'
                        ? 'text-slate-950'
                        : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Create Room</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="flappy-online-join-tab"
                    aria-selected={onlineAction === 'join'}
                    onClick={() => {
                      setOnlineAction('join');
                      setNotice('');
                    }}
                    className={`relative z-10 h-9 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      onlineAction === 'join'
                        ? 'text-slate-950'
                        : 'text-blue-100 hover:bg-white/10'
                    }`}
                  >
                    <LogIn className="w-3.5 h-3.5 shrink-0" />
                    <span>Join Room</span>
                  </button>
                </SlidingPillGroup>

                {/* Your Name */}
                <div className="flex flex-col gap-1">
                  <label htmlFor="flappy-player-name-input" className="text-xs font-medium text-blue-100">
                    Your name
                  </label>
                  <input
                    id="flappy-player-name-input"
                    type="text"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    placeholder={profile?.name || 'Player'}
                    maxLength={18}
                    className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </div>

                {/* Bird Picker shared for Online rooms */}
                {renderBirdPicker()}

                {onlineAction === 'create' ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-100">
                      <Users className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                      <span>Room format</span>
                    </span>
                    <SlidingPillGroup
                      activeKey={kind}
                      pillClassName="bg-amber-400 shadow-sm"
                      className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]"
                      role="radiogroup"
                      ariaLabel="Flappy room format"
                    >
                      {KINDS.map((k) => {
                        const selected = kind === k.id;
                        return (
                          <button
                            key={k.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => setKind(k.id)}
                            className={`relative z-10 min-h-[46px] px-2 rounded-lg text-xs sm:text-sm font-semibold flex flex-col items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                              selected ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1">
                              {k.id === 'royale' && <Crown className="w-3.5 h-3.5 shrink-0" />}
                              <span>{k.label}</span>
                            </span>
                            <span
                              className={`text-[10px] font-medium ${
                                selected ? 'text-slate-900/75' : 'text-blue-200/65'
                              }`}
                            >
                              {k.hint}
                            </span>
                          </button>
                        );
                      })}
                    </SlidingPillGroup>
                    <p className="text-[11px] text-center text-blue-200/70">
                      Pick from 6 race modes and sky themes inside the room lobby.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <label htmlFor="flappy-room-code-input" className="text-xs font-medium text-blue-100">
                      Room code
                    </label>
                    <input
                      id="flappy-room-code-input"
                      type="text"
                      value={code}
                      onChange={(e) => {
                        setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
                        if (notice) setNotice('');
                      }}
                      placeholder="e.g. H5KWMY"
                      maxLength={6}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      className="h-10 rounded-xl bg-[#052654] border border-white/25 px-3 font-mono text-sm font-bold tracking-widest text-amber-300 placeholder:text-blue-200/40 placeholder:font-sans placeholder:tracking-normal placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-amber-300 uppercase"
                    />
                  </div>
                )}

                {totals.onlineRuns > 0 && (
                  <div className="rounded-xl bg-[#052654]/80 border border-white/15 px-3 py-2 flex items-center justify-around text-xs">
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] uppercase tracking-wider text-blue-200/70">Played</span>
                      <span className="font-display font-bold text-white tabular-nums">{totals.onlineRuns}</span>
                    </div>
                    <div className="w-px h-6 bg-white/15" />
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] uppercase tracking-wider text-blue-200/70">Wins</span>
                      <span className="font-display font-bold text-emerald-300 tabular-nums">{totals.onlineWins}</span>
                    </div>
                    <div className="w-px h-6 bg-white/15" />
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] uppercase tracking-wider text-blue-200/70">Best</span>
                      <span className="font-display font-bold text-amber-300 tabular-nums">{totals.bestOnlineScore}</span>
                    </div>
                  </div>
                )}

                {notice && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-950/90 border border-rose-300/65 px-3 py-2 text-xs text-rose-100"
                  >
                    {notice}
                  </div>
                )}
              </div>
            )}

            {/* Primary CTA */}
            <button
              type="submit"
              data-testid="flappy-play-button"
              className="w-full h-12 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 font-display font-bold text-lg flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(16,185,129,0.4)] border-2 border-emerald-200/80 transition-all cursor-pointer"
            >
              {tab === 'online' ? (
                onlineAction === 'create' ? (
                  <>
                    <Link2 className="w-5 h-5" />
                    <span>Create Room</span>
                  </>
                ) : (
                  <>
                    <LogIn className="w-5 h-5" />
                    <span>Join Room</span>
                  </>
                )
              ) : (
                <>
                  <Play className="w-5 h-5 fill-current" />
                  <span>Fly Practice</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Bottom controls hint matching TitleHub */}
        <div className="text-xs text-blue-100/80 flex items-center justify-center gap-2 flex-wrap">
          <span>Tap or Space to flap</span>
          <span aria-hidden="true">·</span>
          <span>P to pause</span>
          <span aria-hidden="true">·</span>
          <span>M to mute</span>
        </div>
      </div>

      {statsOpen && (
        <FlappyStatsModal
          onClose={() => setStatsOpen(false)}
          onOpenSavedFlappyRun={onOpenSavedFlappyRun}
        />
      )}
    </div>
  );
}
