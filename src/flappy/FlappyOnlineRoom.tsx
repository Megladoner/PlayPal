import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Eye,
  Lock,
  MessageSquare,
  Play,
  Trophy,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { loadProfile, type UserProfile } from '../profile/profileStore';
import { FlappyChatDrawer } from './FlappyChatDrawer';
import { FlappyRaceView } from './FlappyRaceView';
import { FlappyRoomClient, type FlappyRoomConfig } from './flappyRoomClient';
import { recordFlappyOnlineMatch } from './flappyStats';
import { pushGhostSample, type GhostMap } from './ghostBirds';
import {
  FLAPPY_MAPS,
  FLAPPY_MAX_SPECTATORS,
  FLAPPY_MODES,
  FLAPPY_ROOM_CAPACITY,
  type FlappyRoomSnapshot,
} from './onlineProtocol';

export const panel = 'player-card-frame rounded-2xl p-4 flex flex-col gap-3';
export const primaryButton =
  'min-h-11 px-4 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 font-display font-bold border border-emerald-200 shadow-md cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-default';
export const secondaryButton =
  'min-h-11 px-3 rounded-xl bg-[#0b4ca0] hover:bg-[#115fc2] text-white font-display font-semibold border border-amber-300/60 cursor-pointer inline-flex items-center justify-center gap-1.5';
const DOT = { yellow: 'bg-yellow-300', blue: 'bg-sky-400', red: 'bg-red-400' } as const;
const LOBBY_IDLE_MS = 30 * 60_000;

export function FlappyOnlineRoom({
  config,
  profile: profileProp,
  onExit,
}: {
  config: FlappyRoomConfig;
  profile?: UserProfile | null;
  onExit: (notice?: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<FlappyRoomSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const clientRef = useRef<FlappyRoomClient | null>(null);
  const ghosts = useRef<GhostMap>(new Map());
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const chatOpenRef = useRef(false);
  chatOpenRef.current = chatOpen;
  const seenChatCountRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number>(0);

  const profile = useMemo(
    () => (profileProp !== undefined ? profileProp : loadProfile()),
    [profileProp],
  );

  useEffect(() => {
    return () => window.clearTimeout(copyTimerRef.current);
  }, []);

  useEffect(() => {
    let game = -1;
    seenChatCountRef.current = null;
    setUnreadChat(0);
    const client = new FlappyRoomClient(config, {
      onState: (next) => {
        if (next.gameNumber !== game) {
          game = next.gameNumber;
          ghosts.current.clear();
        }
        const totalMessages = next.chat.length;
        if (seenChatCountRef.current === null) {
          seenChatCountRef.current = totalMessages;
        } else if (totalMessages > seenChatCountRef.current) {
          if (chatOpenRef.current) {
            seenChatCountRef.current = totalMessages;
            setUnreadChat(0);
          } else {
            setUnreadChat(totalMessages - seenChatCountRef.current);
          }
        } else if (totalMessages < seenChatCountRef.current) {
          seenChatCountRef.current = totalMessages;
          setUnreadChat(0);
        }
        setSnapshot(next);
      },
      onPreview: (from, preview) => pushGhostSample(ghosts.current, from, preview, performance.now()),
      onConnection: setConnected,
      onError: setError,
      onClosed: (reason) => exitRef.current(reason),
    });
    clientRef.current = client;
    client.connect();
    return () => client.disconnect();
  }, [config]);

  // An idle open tab keeps the server room awake, so let go after a while.
  useEffect(() => {
    if (snapshot?.status === 'playing') return;
    const timer = window.setTimeout(() => {
      clientRef.current?.leave();
      exitRef.current('You left the room after 30 quiet minutes.');
    }, LOBBY_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [snapshot]);

  useEffect(() => {
    if (snapshot?.status !== 'finished' || !snapshot.results || snapshot.isSpectator) return;
    const mine = snapshot.results.find((r) => r.id === snapshot.yourId);
    if (!mine) return;
    recordFlappyOnlineMatch({
      id: `room-${snapshot.roomCode}-${snapshot.gameNumber}-${snapshot.startedAt}`,
      score: mine.score,
      // A shared first place is a tie, not a win.
      won: mine.place === 1 && snapshot.results.filter((r) => r.place === 1).length === 1 && snapshot.results.length > 1,
    });
  }, [snapshot]);

  const leave = () => {
    clientRef.current?.leave();
    onExit();
  };

  const copyLink = async (): Promise<boolean> => {
    const link = `${window.location.origin}/flappy?room=${config.roomCode}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link);
      } else {
        const input = document.createElement('textarea');
        input.value = link;
        input.setAttribute('readonly', 'true');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
      return true;
    } catch {
      setError(link);
      return false;
    }
  };

  const toggleChat = () => {
    setChatOpen((prev) => {
      const next = !prev;
      if (next) {
        seenChatCountRef.current = snapshot?.chat.length ?? 0;
        setUnreadChat(0);
      }
      return next;
    });
  };

  const sendChatMessage = (text: string) => {
    if (text.trim()) clientRef.current?.send('chat', { text });
  };

  const client = clientRef.current;
  const activeMode = FLAPPY_MODES.find((m) => m.id === snapshot?.mode) ?? FLAPPY_MODES[0];
  const results = snapshot?.results ?? [];
  const podium = [results[1], results[0], results[2]];

  const capacity = snapshot ? FLAPPY_ROOM_CAPACITY[snapshot.kind] : FLAPPY_ROOM_CAPACITY[config.kind];
  const sortedPlayers = snapshot
    ? [...snapshot.players].sort((a, b) => {
        if (a.isHost === b.isHost) return 0;
        return a.isHost ? -1 : 1;
      })
    : [];
  const connectedPlayerCount = snapshot
    ? snapshot.players.filter((p) => p.connected).length
    : 0;
  const remainingSeats = Math.max(0, capacity - sortedPlayers.length);
  const hostPlayer = sortedPlayers.find((p) => p.isHost) ?? sortedPlayers[0];
  const canStart = Boolean(
    snapshot && snapshot.isHost && connectedPlayerCount >= 2 && connected,
  );
  const useCompactGrid = sortedPlayers.length > 2;
  const localCustomAvatar =
    profile?.avatarType === 'custom' ? profile.customImageDataUrl : undefined;
  const maxWidthClass = snapshot?.status === 'waiting' ? 'max-w-[760px]' : 'max-w-[540px]';

  return (
    <div className="h-dvh w-full ludo-arena-bg flex flex-col items-center gap-2.5 px-3 sm:px-6 py-2.5 sm:py-4 overflow-hidden select-none">
      {/* Unified Top Bar matching Carrom / Chess / Ludo */}
      <header className={`w-full ${maxWidthClass} flex items-center justify-between gap-2 shrink-0`}>
        <button
          type="button"
          onClick={leave}
          className="h-10 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Leave Room</span>
        </button>

        <div className="hidden sm:block">
          <PlayPalLogo size="md" />
        </div>

        <button
          type="button"
          onClick={toggleChat}
          aria-expanded={chatOpen}
          aria-label="Open room chat"
          className={`relative h-10 px-3 rounded-xl border text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
            chatOpen
              ? 'bg-amber-400 border-amber-200 text-slate-950'
              : 'bg-[#083875]/90 hover:bg-[#0b4ca0] border-amber-400/75 text-white'
          }`}
        >
          <MessageSquare
            className={`w-4 h-4 shrink-0 ${chatOpen ? 'text-slate-950' : 'text-amber-300'}`}
          />
          <span>Chat</span>
          {!chatOpen && unreadChat > 0 && (
            <span
              aria-label={`${unreadChat} unread messages`}
              className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center tabular-nums"
            >
              {unreadChat > 99 ? '99+' : unreadChat}
            </span>
          )}
        </button>
      </header>

      {/* Reconnecting Banner */}
      {!connected && snapshot && (
        <div
          role="status"
          aria-live="polite"
          className={`w-full ${maxWidthClass} rounded-xl bg-amber-500/20 border border-amber-300/60 px-4 py-1.5 text-center text-xs font-semibold text-amber-100 flex items-center justify-center gap-2 shrink-0`}
        >
          <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>Reconnecting…</span>
        </div>
      )}

      {error && (
        <p
          role="alert"
          onClick={() => setError('')}
          className={`w-full ${maxWidthClass} rounded-xl bg-rose-950/90 border border-rose-300/70 px-3 py-1.5 text-xs font-semibold text-rose-100 break-all select-text shrink-0 cursor-pointer`}
        >
          {error}
        </p>
      )}

      {snapshot?.status === 'playing' && client ? (
        <FlappyRaceView key={snapshot.gameNumber} snapshot={snapshot} client={client} ghosts={ghosts} />
      ) : snapshot ? (
        <main className={`w-full ${maxWidthClass} flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 pb-3 text-white`}>
          {snapshot.status === 'finished' ? (
            <section className={panel}>
              <h2 className="font-display text-2xl font-bold text-amber-300 text-center">
                {results[1]?.place === 1 ? 'It’s a tie' : results[0]?.id === snapshot.yourId ? 'You win!' : `${results[0]?.name ?? 'Nobody'} wins`}
              </h2>
              <div className="flex items-end justify-center gap-2">
                {podium.map((r, i) =>
                  r ? (
                    <div key={r.id} className={`w-24 rounded-t-xl flex flex-col items-center justify-end pb-2 ${i === 1 ? 'h-32 bg-amber-400 text-slate-950' : i === 0 ? 'h-24 bg-slate-300 text-slate-950' : 'h-20 bg-orange-400 text-slate-950'}`}>
                      {i === 1 && <Trophy className="w-6 h-6" />}
                      <span className="max-w-[88px] truncate text-xs font-bold">{r.name}</span>
                      <span className="font-display text-xl font-bold">{r.score}</span>
                    </div>
                  ) : (
                    <div key={i} className="w-24" />
                  ),
                )}
              </div>
              <ol className="text-sm">
                {results.map((r) => (
                  <li key={r.id} className={`flex gap-2 py-1 border-b border-white/10 ${r.id === snapshot.yourId ? 'text-amber-300' : ''}`}>
                    <span className="w-6 tabular-nums">{r.place}.</span>
                    <span className="flex-1 truncate">{r.name}</span>
                    <span className="tabular-nums">{r.score} {r.score === 1 ? 'pipe' : 'pipes'}</span>
                    {snapshot.mode !== 'time_attack' && <span className="w-12 text-right tabular-nums">{(r.survivalMs / 1000).toFixed(1)}s</span>}
                  </li>
                ))}
              </ol>
              {snapshot.isHost ? (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className={primaryButton} onClick={() => client?.send('rematch')}>Rematch</button>
                  <button type="button" className={secondaryButton} onClick={() => client?.send('rematch', { toLobby: true })}>Change mode</button>
                </div>
              ) : (
                <p className="text-center text-xs text-blue-100">The host can start a rematch.</p>
              )}
            </section>
          ) : (
            <section className="ui-card-enter w-full player-card-frame rounded-3xl p-3.5 sm:p-6 flex flex-col gap-3 sm:gap-4">
              {/* Header + Badges + Room Code Strip */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 border-b border-white/15 pb-3 sm:pb-4">
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                    <h1 className="font-display text-xl sm:text-3xl font-bold text-white tracking-tight">
                      Flappy Lobby
                    </h1>
                    <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-[#052654] border border-white/20 text-[11px] sm:text-xs font-bold text-sky-300 flex items-center gap-1 tabular-nums">
                      <Users className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      {connectedPlayerCount}/{capacity} Players
                    </span>
                    <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-[#052654] border border-white/20 text-[11px] sm:text-xs font-bold text-blue-200 flex items-center gap-1 tabular-nums">
                      <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-sky-300" />
                      {snapshot.spectatorCount}/{FLAPPY_MAX_SPECTATORS} Watching
                    </span>
                    {snapshot.isSpectator ? (
                      <span className="px-2 py-0.5 rounded-lg bg-sky-400/15 border border-sky-300/40 text-[11px] font-semibold text-sky-200 flex items-center gap-1">
                        <Eye className="w-3 h-3" />
                        Spectating
                      </span>
                    ) : (
                      !snapshot.isHost && (
                        <span className="px-2 py-0.5 rounded-lg bg-amber-400/15 border border-amber-300/40 text-[11px] font-semibold text-amber-200 flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          Locked by Host
                        </span>
                      )
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-blue-100/85">
                    {connected ? (
                      <Wifi className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    ) : (
                      <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    )}
                    <span>
                      {connected
                        ? 'Connected to live flappy room server'
                        : 'Reconnecting to live flappy room server…'}
                    </span>
                  </div>
                </div>

                {/* Room Code Strip */}
                <div className="flex items-center justify-between sm:justify-start gap-2 bg-[#052654] border border-white/20 rounded-2xl px-3 py-1.5 sm:px-3.5 sm:py-2 w-full sm:w-auto">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-blue-200/75 font-semibold">
                      Room Code
                    </div>
                    <div className="font-mono text-base sm:text-lg font-bold text-amber-300 tracking-widest leading-tight select-all">
                      {config.roomCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyLink()}
                    className={`h-8 sm:h-9 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ml-2 ${
                      copied
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                    }`}
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Link copied!' : 'Copy Link'}</span>
                  </button>
                </div>
              </div>

              {/* Player Seats */}
              <div
                className={
                  useCompactGrid
                    ? 'grid grid-cols-2 gap-2 sm:gap-2.5'
                    : 'grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3'
                }
              >
                {sortedPlayers.map((p) => {
                  const isYou = !snapshot.isSpectator && p.id === snapshot.yourId;
                  const avatarId = (p.avatarId ?? (isYou ? profile?.avatarId : undefined) ?? 'explorer') as UserProfile['avatarId'];
                  const imageUrl = isYou ? localCustomAvatar : undefined;
                  return (
                    <div
                      key={p.id}
                      className={`rounded-2xl flex items-center border-2 ${
                        useCompactGrid ? 'p-2 sm:p-2.5 gap-2' : 'p-2.5 sm:p-3 gap-2.5 sm:gap-3'
                      } ${
                        isYou
                          ? 'bg-[#07346d] border-amber-400/80'
                          : 'bg-[#07346d] border-emerald-400/70'
                      } ${p.connected ? '' : 'opacity-70'}`}
                    >
                      <div
                        className={`relative rounded-xl overflow-hidden bg-slate-100 border-2 border-white/80 shrink-0 ${
                          useCompactGrid ? 'w-9 h-9 sm:w-10 sm:h-10' : 'w-10 h-10 sm:w-11 sm:h-11'
                        }`}
                      >
                        <PlayerAvatar
                          avatarId={avatarId}
                          imageUrl={imageUrl}
                          name={p.name}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${DOT[p.birdColor]}`}
                            aria-hidden="true"
                          />
                          <span
                            className={`font-display font-bold text-white truncate ${
                              useCompactGrid ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
                            }`}
                          >
                            {p.name}
                          </span>
                          {isYou && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-400/20 border border-sky-300/40 text-[9px] font-bold text-sky-200 uppercase shrink-0">
                              You
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          {p.isHost ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wide">
                              <Crown className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                              Host
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-400 text-slate-950 text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wide">
                              <UserCheck className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                              Joined
                            </span>
                          )}
                          {p.connected ? (
                            <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-medium text-emerald-200">
                              <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-emerald-400" aria-hidden="true" />
                              Online
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-300/50 text-[10px] font-semibold text-amber-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                              Offline
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {snapshot.kind === 'duel' ? (
                  remainingSeats > 0 && (
                    <div className="rounded-2xl p-2.5 sm:p-3 flex items-center gap-2.5 sm:gap-3 border-2 border-dashed border-white/25 bg-[#052654]/50">
                      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white/5 border border-white/15 flex items-center justify-center shrink-0 text-blue-200/50">
                        <Users className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-display font-semibold text-sm text-blue-100/75">
                          Open Seat
                        </div>
                        <div className="text-[11px] text-blue-200/60 mt-0.5">
                          Waiting for opponent to open the link…
                        </div>
                      </div>
                    </div>
                  )
                ) : (
                  remainingSeats > 0 && (
                    <div
                      className={`rounded-2xl flex items-center gap-2.5 border-2 border-dashed border-white/25 bg-[#052654]/50 ${
                        useCompactGrid ? 'col-span-2 p-2.5' : 'p-2.5 sm:p-3'
                      }`}
                    >
                      <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/5 border border-white/15 flex items-center justify-center shrink-0 text-blue-200/50">
                        <Users className="w-4 h-4 sm:w-5 sm:h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-display font-semibold text-xs sm:text-sm text-blue-100/80">
                          Open Seats ({remainingSeats} left)
                        </div>
                        <div className="text-[11px] text-blue-200/60">
                          Share the link for more birds to join Bird Royale.
                        </div>
                      </div>
                    </div>
                  )
                )}
              </div>

              {/* Spectators Inset Box */}
              <div className="rounded-2xl bg-[#052654]/80 border border-white/15 p-3 flex flex-col gap-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-200/85">
                  <Eye className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span>Spectators ({snapshot.spectatorCount}/{FLAPPY_MAX_SPECTATORS})</span>
                </span>
                <p className="text-xs text-blue-200/65">
                  {snapshot.spectatorCount === 0
                    ? 'No spectators yet. Extra visitors joining via the link can watch here.'
                    : `${snapshot.spectatorCount} ${snapshot.spectatorCount === 1 ? 'spectator is' : 'spectators are'} watching this room live.`}
                </p>
              </div>

              {/* Match Settings Inset Box */}
              <div className="rounded-2xl bg-[#052654] border border-white/15 p-3 flex flex-col gap-2.5">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-100/90">
                  <Trophy className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                  <span>
                    Match mode: <strong className="text-white">{activeMode.label}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Flappy match modes">
                  {FLAPPY_MODES.map((m) => {
                    const active = snapshot.mode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={active}
                        disabled={!snapshot.isHost || !connected}
                        onClick={() => client?.send('mode', { mode: m.id })}
                        className={`min-h-9 px-1.5 rounded-xl text-[11px] sm:text-xs font-semibold transition-colors border cursor-pointer disabled:cursor-default truncate ${
                          active
                            ? 'bg-amber-400 text-slate-950 border-amber-200/80 shadow-sm'
                            : 'bg-[#041d42] text-blue-100 border-white/10 hover:bg-white/10 disabled:hover:bg-[#041d42]'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>

                <p className="text-[11px] sm:text-xs text-blue-200/80 leading-snug">
                  {activeMode.description}
                </p>

                <label className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs font-semibold text-blue-100">
                  <span>Sky</span>
                  <select
                    value={snapshot.map}
                    disabled={!snapshot.isHost || !connected}
                    onChange={(e) => client?.send('map', { map: e.target.value })}
                    className="h-9 rounded-xl bg-[#041d42] border border-white/20 px-2.5 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-amber-300 disabled:opacity-75"
                  >
                    {FLAPPY_MAPS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Start Match CTA / Waiting Banner */}
              {snapshot.isHost ? (
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    disabled={!canStart}
                    onClick={() => client?.send('start')}
                    className={`w-full h-11 sm:h-12 rounded-xl font-display font-bold text-base sm:text-lg flex items-center justify-center gap-2 border-2 transition-all ${
                      canStart
                        ? 'bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 border-emerald-200/80 shadow-[0_6px_18px_rgba(16,185,129,0.4)] cursor-pointer'
                        : 'bg-slate-600/50 text-blue-100/60 border-white/15 cursor-not-allowed'
                    }`}
                  >
                    <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
                    <span>Start Match</span>
                  </button>
                  {!canStart && (
                    <p className="text-center text-[11px] sm:text-xs font-medium text-amber-200">
                      {connectedPlayerCount < 2
                        ? 'Share the invite link and wait for another player to join.'
                        : 'Connecting to room server…'}
                    </p>
                  )}
                </div>
              ) : (
                <div className="w-full rounded-xl bg-[#052654] border border-amber-300/35 px-4 py-3 text-center text-xs sm:text-sm font-semibold text-amber-200">
                  {snapshot.isSpectator
                    ? `Watching lobby · Waiting for ${hostPlayer?.name ?? 'the host'} to start…`
                    : `Waiting for ${hostPlayer?.name ?? 'the host'} to start the match…`}
                </div>
              )}
            </section>
          )}
        </main>
      ) : (
        <main className="w-full max-w-[760px] flex-1 min-h-0 flex items-center justify-center px-3">
          <div className="player-card-frame rounded-3xl px-6 py-8 flex items-center gap-2.5 text-sm font-semibold text-blue-100">
            <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Connecting to room…</span>
          </div>
        </main>
      )}

      {/* Slide-over Chat Drawer */}
      <FlappyChatDrawer
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        roomCode={config.roomCode}
        connected={connected}
        messages={snapshot?.chat ?? []}
        onSend={sendChatMessage}
        onCopyLink={copyLink}
      />
    </div>
  );
}
