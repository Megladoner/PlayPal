import { ArrowLeft } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ProfileButton } from '../components/ProfileButton';
import type { UserProfile } from '../profile/profileStore';
import { resolveBirdColor } from './flappyEngine';
import { FlappyOnlineRoom, panel, primaryButton, secondaryButton } from './FlappyOnlineRoom';
import type { FlappyRoomConfig } from './flappyRoomClient';
import { loadFlappyPersistedData } from './flappySettings';
import { loadFlappyStats } from './flappyStats';
import { generateFlappyRoomCode, sanitizeFlappyRoomCode, type FlappyRoomKind } from './onlineProtocol';

interface Props {
  profile: UserProfile | null;
  onBackHome: () => void;
  onOpenProfile: () => void;
  practice: ReactNode;
}

const KINDS: Array<{ id: FlappyRoomKind; label: string; hint: string }> = [
  { id: 'duel', label: '1 vs 1', hint: 'Two birds, up to 5 watching' },
  { id: 'royale', label: 'Bird Royale', hint: 'Up to 20 birds at once' },
];

export function FlappyOnline({ profile, onBackHome, onOpenProfile, practice }: Props) {
  const inviteCode = () => sanitizeFlappyRoomCode(new URLSearchParams(window.location.search).get('room'));
  const seatConfig = (mode: 'create' | 'join', roomCode: string, kind: FlappyRoomKind): FlappyRoomConfig => ({
    mode,
    roomCode,
    kind,
    name: profile?.name ?? 'Player',
    avatarId: profile?.avatarId,
    birdColor: resolveBirdColor(loadFlappyPersistedData().settings.birdColor),
  });

  const [room, setRoom] = useState<FlappyRoomConfig | null>(() => (inviteCode() ? seatConfig('join', inviteCode(), 'duel') : null));
  const [practicing, setPracticing] = useState(false);
  const [kind, setKind] = useState<FlappyRoomKind>('duel');
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');

  if (practicing) return <>{practice}</>;

  const enter = (config: FlappyRoomConfig) => {
    setNotice('');
    window.history.replaceState(null, '', `/flappy?room=${config.roomCode}`);
    setRoom(config);
  };

  if (room) {
    return (
      <FlappyOnlineRoom
        config={room}
        onExit={(message) => {
          window.history.replaceState(null, '', '/flappy');
          setNotice(message ?? '');
          setRoom(null);
        }}
      />
    );
  }

  const join = (e: FormEvent) => {
    e.preventDefault();
    const clean = sanitizeFlappyRoomCode(code);
    if (!clean) return setNotice('Room codes are 6 letters or numbers.');
    enter(seatConfig('join', clean, 'duel'));
  };
  const totals = loadFlappyStats().totals;

  return (
    <div className="ui-screen-enter min-h-dvh w-full ludo-arena-bg flex flex-col items-center gap-3 px-4 py-3">
      <nav className="w-full max-w-[540px] flex items-center justify-between gap-2">
        <button type="button" onClick={onBackHome} className={secondaryButton}>
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        {profile && <ProfileButton profile={profile} onClick={onOpenProfile} />}
      </nav>
      <header className="flex flex-col items-center">
        <PlayPalLogo size="md" />
        <h1 className="font-display text-sm font-semibold text-amber-300">Flappy Bird</h1>
      </header>
      <div className="w-full max-w-[540px] flex flex-col gap-3 text-white">
        {notice && <p role="alert" className="rounded-lg bg-amber-200 px-3 py-2 text-sm font-semibold text-slate-900">{notice}</p>}
        <section className={panel}>
          <div className="grid grid-cols-2 gap-2">
            {KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                aria-pressed={kind === k.id}
                onClick={() => setKind(k.id)}
                className={`min-h-20 rounded-xl p-2 font-display cursor-pointer ${kind === k.id ? 'bg-amber-400 text-slate-950' : 'bg-[#052654] text-blue-100'}`}
              >
                <span className="block text-lg font-bold">{k.label}</span>
                <span className="block text-xs">{k.hint}</span>
              </button>
            ))}
          </div>
          <button type="button" className={primaryButton} onClick={() => enter(seatConfig('create', generateFlappyRoomCode(), kind))}>
            Create Room
          </button>
        </section>
        <form onSubmit={join} className={panel}>
          <div className="flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={6}
              aria-label="Room code"
              placeholder="Room code"
              autoCapitalize="characters"
              className="flex-1 min-w-0 h-11 rounded-xl bg-[#052654] px-3 tracking-widest text-white"
            />
            <button type="submit" className={secondaryButton}>Join Room</button>
          </div>
        </form>
        <button type="button" className={secondaryButton} onClick={() => setPracticing(true)}>Practice</button>
        {totals.onlineRuns > 0 && (
          <p className="text-center text-xs text-blue-100">
            Online: {totals.onlineRuns} played, {totals.onlineWins} won, best {totals.bestOnlineScore}
          </p>
        )}
      </div>
    </div>
  );
}
