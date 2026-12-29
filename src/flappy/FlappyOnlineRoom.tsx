import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  Lock,
  MessageSquare,
  Play,
  RotateCcw,
  Trophy,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useSuppressThemeMusic } from '../audio/themeMusic';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { ReconnectingBanner } from '../components/ReconnectingBanner';
import { loadProfile, type UserProfile } from '../profile/profileStore';
import { FlappyChatDrawer } from './FlappyChatDrawer';
import { FlappyRaceView } from './FlappyRaceView';
import { FlappyRoomClient, type FlappyRoomConfig } from './flappyRoomClient';
import { loadFlappyPersistedData } from './flappySettings';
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
const FINISH_BEAT_MS = 1350;

function playRematchConfirmSound(): void {
  if (typeof window === 'undefined') return;
  try {
    if (loadFlappyPersistedData().settings.muted) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.001, now + idx * 0.07);
      gain.gain.linearRampToValueAtTime(0.08, now + idx * 0.07 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.2);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 550);
  } catch {
    // Ignore audio errors on locked browsers
  }
}

function staggerStyle(delayMs: number): CSSProperties {
  return { '--stagger-delay': `${delayMs}ms` } as CSSProperties;
}

export function FlappyOnlineRoom({
  config,
  profile: profileProp,
  onExit,
}: {
  config: FlappyRoomConfig;
  profile?: UserProfile | null;
  onExit: (notice?: string, code?: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<FlappyRoomSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const [finishPhase, setFinishPhase] = useState<'none' | 'banner' | 'results'>('none');
  const clientRef = useRef<FlappyRoomClient | null>(null);
  const ghosts = useRef<GhostMap>(new Map());
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const chatOpenRef = useRef(false);
  chatOpenRef.current = chatOpen;
  const seenChatCountRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number>(0);
  const finishTimerRef = useRef<number>(0);
  const activeGameRef = useRef<number>(-1);
  const handledFinishGameRef = useRef<number>(-1);
  const prevStatusRef = useRef<FlappyRoomSnapshot['status'] | null>(null);

  const profile = useMemo(
    () => (profileProp !== undefined ? profileProp : loadProfile()),
    [profileProp],
  );

  useEffect(() => {
    return () => {
      window.clearTimeout(copyTimerRef.current);
      window.clearTimeout(finishTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let game = -1;
    seenChatCountRef.current = null;
    setUnreadChat(0);
    window.clearTimeout(finishTimerRef.current);
    activeGameRef.current = -1;
    handledFinishGameRef.current = -1;
    prevStatusRef.current = null;
    setFinishPhase('none');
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
      onClosed: (reason, code) => exitRef.current(reason, code),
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
    const status = snapshot?.status;
    const gameNumber = snapshot?.gameNumber ?? -1;
    const prevStatus = prevStatusRef.current;

    if (status === 'playing') {
      window.clearTimeout(finishTimerRef.current);
      if (prevStatus === 'finished') {
        playRematchConfirmSound();
      }
      activeGameRef.current = gameNumber;
      if (handledFinishGameRef.current !== gameNumber) {
        handledFinishGameRef.current = -1;
      }
      setFinishPhase('none');
    } else if (status === 'waiting') {
      window.clearTimeout(finishTimerRef.current);
      activeGameRef.current = -1;
      handledFinishGameRef.current = -1;
      setFinishPhase('none');
    } else if (status === 'finished') {
      if (handledFinishGameRef.current !== gameNumber) {
        handledFinishGameRef.current = gameNumber;
        const reducedMotion =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (activeGameRef.current === gameNumber && !reducedMotion) {
          setFinishPhase('banner');
          window.clearTimeout(finishTimerRef.current);
          finishTimerRef.current = window.setTimeout(() => {
            setFinishPhase('results');
          }, FINISH_BEAT_MS);
        } else {
          setFinishPhase('results');
        }
      }
    }

    prevStatusRef.current = status ?? null;
  }, [snapshot?.status, snapshot?.gameNumber]);

  useEffect(() => {
    if (snapshot?.status !== 'finished' || !snapshot.results || snapshot.isSpectator) return;
    const mine = snapshot.results.find((r) => r.id === snapshot.yourId);
    if (!mine) return;
    const firstPlaceCount = snapshot.results.filter((r) => r.place === 1).length;
    const isSoloFirst = mine.place === 1 && firstPlaceCount === 1 && snapshot.results.length > 1;
    const isTie = mine.place === 1 && firstPlaceCount > 1;
    recordFlappyOnlineMatch({
      id: `room-${snapshot.roomCode}-${snapshot.gameNumber}-${snapshot.startedAt}`,
      score: mine.score,
      // A shared first place is a tie, not a win.
      won: isSoloFirst,
      tied: isTie,
      kind: snapshot.kind,
      mode: snapshot.mode,
      place: mine.place,
      totalPlayers: snapshot.results.length,
      playedAt: Date.now(),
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

  const connectedPlayersList = snapshot ? snapshot.players.filter((p) => p.connected) : [];
  const readyIds = new Set(snapshot?.rematchReadyIds ?? []);
  const readyCount = connectedPlayersList.filter((p) => readyIds.has(p.id)).length;
  const totalConnectedPlayers = connectedPlayersList.length;
  const iAmReady = Boolean(snapshot && !snapshot.isSpectator && readyIds.has(snapshot.yourId));
  const othersReady = snapshot
    ? connectedPlayersList.filter((p) => p.id !== snapshot.yourId && readyIds.has(p.id))
    : [];
  const waitingForOpponents = totalConnectedPlayers < 2;

  const isTie = results.length > 1 && results[1]?.place === 1;
  const myResult = snapshot && !snapshot.isSpectator ? results.find((r) => r.id === snapshot.yourId) : undefined;
  const didWin = Boolean(!isTie && myResult?.place === 1 && results.length > 1);
  const finishBannerTitle = isTie
    ? 'TIE!'
    : snapshot?.isSpectator
      ? 'FINISH!'
      : didWin
        ? 'YOU WIN!'
        : snapshot?.mode === 'time_attack'
          ? 'FINISH!'
          : 'GAME OVER';
  const finishBannerSub = isTie
    ? '#1 DRAW'
    : snapshot?.isSpectator
      ? `${results[0]?.name ?? 'Race'} wins`
      : myResult
        ? `#${myResult.place} PLACE`
        : 'RACE COMPLETE';
  const finishBannerAccent =
    isTie || didWin
      ? 'text-amber-300 border-amber-300/80 shadow-[0_14px_38px_rgba(245,158,11,0.38)]'
      : snapshot?.isSpectator || snapshot?.mode === 'time_attack'
        ? 'text-sky-200 border-sky-300/75 shadow-[0_14px_38px_rgba(14,165,233,0.32)]'
        : 'text-rose-200 border-rose-300/75 shadow-[0_14px_38px_rgba(244,63,94,0.32)]';

  const isOnlineRaceLive = snapshot?.status === 'playing';
  useSuppressThemeMusic(isOnlineRaceLive);

  const showRaceView = Boolean(
    snapshot &&
      client &&
      (snapshot.status === 'playing' ||
        (snapshot.status === 'finished' && activeGameRef.current === snapshot.gameNumber)),
  );
  const effectiveFinishPhase =
    snapshot?.status === 'finished'
      ? finishPhase === 'none'
        ? 'results'
        : finishPhase
      : 'none';

  const renderResultsCard = (animatedOverlay: boolean) => {
    if (!snapshot) return null;
    const otherNamesText =
      othersReady.length === 1
        ? `${othersReady[0]!.name} wants a rematch!`
        : `${othersReady.length} players want a rematch!`;
    const missingCount = Math.max(0, totalConnectedPlayers - readyCount);

    return (
      <section
        aria-label="Match results"
        className={`${panel} w-full max-w-[440px] ${
          animatedOverlay
            ? 'flappy-results-card-in shadow-[0_20px_50px_rgba(2,12,34,0.78)] border-amber-300/85'
            : 'ui-card-enter'
        }`}
      >
        <div className="flappy-row-stagger flex flex-col items-center gap-0.5" style={staggerStyle(0)}>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-amber-300 text-center leading-tight">
            {isTie
              ? 'It’s a tie!'
              : didWin
                ? 'You win!'
                : `${results[0]?.name ?? 'Nobody'} wins`}
          </h2>
          <p className="text-xs font-semibold text-blue-100/80">
            {activeMode.label}
            {snapshot.isSpectator ? ' · Spectating' : myResult ? ` · You placed #${myResult.place}` : ''}
          </p>
        </div>

        <div className="flex items-end justify-center gap-2 pt-1">
          {podium.map((r, i) =>
            r ? (
              <div
                key={r.id}
                style={staggerStyle(i === 1 ? 60 : i === 0 ? 120 : 170)}
                className={`flappy-row-stagger w-24 rounded-t-xl flex flex-col items-center justify-end pb-2 ${
                  i === 1
                    ? 'h-28 bg-amber-400 text-slate-950 shadow-md'
                    : i === 0
                      ? 'h-22 bg-slate-300 text-slate-950'
                      : 'h-18 bg-orange-400 text-slate-950'
                }`}
              >
                {i === 1 && <Trophy className="w-5 h-5 mb-0.5" />}
                <span className="max-w-[88px] truncate text-xs font-bold">{r.name}</span>
                <span className="font-display text-xl font-bold leading-none mt-0.5 tabular-nums">{r.score}</span>
              </div>
            ) : (
              <div key={i} className="w-24" />
            ),
          )}
        </div>

        <ol className="text-sm rounded-xl bg-[#052654]/65 border border-white/10 px-2.5 py-1">
          {results.map((r, idx) => {
            const seat = snapshot.players.find((p) => p.id === r.id);
            const playerReady = Boolean(seat?.connected && readyIds.has(r.id));
            return (
              <li
                key={r.id}
                style={staggerStyle(180 + Math.min(idx, 6) * 40)}
                className={`flappy-row-stagger flex items-center gap-2 py-1.5 border-b last:border-b-0 border-white/10 ${
                  r.id === snapshot.yourId ? 'text-amber-300 font-semibold' : ''
                } ${seat && !seat.connected ? 'opacity-55' : ''}`}
              >
                <span className="w-6 tabular-nums">{r.place}.</span>
                <span className="flex-1 truncate flex items-center gap-1.5 min-w-0">
                  <span className="truncate">{r.name}</span>
                  {playerReady && (
                    <span
                      title="Ready for rematch"
                      aria-label={`${r.name} is ready for rematch`}
                      className="inline-flex items-center shrink-0 text-emerald-300"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </span>
                  )}
                  {seat && !seat.connected && (
                    <span className="text-[10px] font-semibold uppercase text-amber-200/80 shrink-0">
                      Offline
                    </span>
                  )}
                </span>
                <span className="tabular-nums shrink-0">
                  {r.score} {r.score === 1 ? 'pipe' : 'pipes'}
                </span>
                {snapshot.mode !== 'time_attack' && (
                  <span className="w-12 text-right tabular-nums shrink-0 text-xs text-blue-100/80">
                    {(r.survivalMs / 1000).toFixed(1)}s
                  </span>
                )}
              </li>
            );
          })}
        </ol>

        <div className="flappy-row-stagger flex flex-col gap-2" style={staggerStyle(260)}>
          {/* Live Rematch Status Strip */}
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl px-3 py-2 border text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
              waitingForOpponents
                ? 'bg-[#052654]/85 border-white/15 text-blue-100/85'
                : othersReady.length > 0 && !iAmReady
                  ? 'bg-amber-400/20 border-amber-300/80 text-amber-100'
                  : iAmReady
                    ? 'bg-emerald-500/15 border-emerald-300/60 text-emerald-100'
                    : 'bg-[#052654]/85 border-white/15 text-blue-100'
            }`}
          >
            <span className="min-w-0 truncate">
              {waitingForOpponents
                ? 'Waiting for an opponent to join or reconnect…'
                : iAmReady
                  ? `Waiting for ${missingCount === 1 ? 'opponent' : `${missingCount} players`}…`
                  : othersReady.length > 0
                    ? otherNamesText
                    : snapshot.kind === 'duel'
                      ? 'Both players must confirm to rematch'
                      : 'All connected players must confirm'}
            </span>
            {!waitingForOpponents && (
              <span className="px-2 py-0.5 rounded-full bg-[#041d42]/80 border border-white/20 text-[11px] font-bold tabular-nums shrink-0 text-white">
                {readyCount}/{totalConnectedPlayers} ready
              </span>
            )}
          </div>

          {!snapshot.isSpectator ? (
            <div className={snapshot.isHost ? 'grid grid-cols-2 gap-2' : 'flex flex-col'}>
              {iAmReady ? (
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() =>
                    client?.send('rematch', {
                      gameNumber: snapshot.gameNumber,
                      cancel: true,
                    })
                  }
                  className={`${secondaryButton} w-full transition-all border-emerald-300/75 bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-100`}
                >
                  <X className="w-4 h-4 shrink-0" />
                  <span className="truncate">Waiting… (Cancel)</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={waitingForOpponents || !connected}
                  onClick={() =>
                    client?.send('rematch', {
                      gameNumber: snapshot.gameNumber,
                    })
                  }
                  className={`${primaryButton} w-full inline-flex items-center justify-center gap-1.5 transition-all ${
                    othersReady.length > 0 && !waitingForOpponents && connected
                      ? 'flappy-rematch-pulse from-emerald-300 to-emerald-500 border-amber-200'
                      : ''
                  }`}
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>Rematch</span>
                </button>
              )}
              {snapshot.isHost && (
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() => client?.send('rematch', { toLobby: true })}
                  className={`${secondaryButton} w-full disabled:opacity-50 disabled:cursor-default`}
                >
                  Change mode
                </button>
              )}
            </div>
          ) : (
            <p className="text-center text-xs text-blue-100/85 py-1">
              Spectating · Waiting for players to confirm rematch ({readyCount}/{totalConnectedPlayers} ready).
            </p>
          )}
        </div>
      </section>
    );
  };

  return (
    <div
      className={`h-dvh min-h-dvh w-full ludo-arena-bg flex flex-col items-center overflow-hidden select-none ${
        showRaceView
          ? 'gap-1.5 px-1.5 pt-2 pb-1.5 sm:gap-2.5 sm:px-6 sm:py-4'
          : 'gap-2.5 px-3 py-2.5 sm:px-6 sm:py-4'
      }`}
    >
      {/* Unified Top Bar matching Carrom / Chess / Ludo */}
      <header
        className={`w-full ${showRaceView ? 'max-w-[640px] px-0.5' : maxWidthClass} flex items-center justify-between gap-2 shrink-0`}
      >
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

      {/* Floating Reconnecting Banner (zero layout shift) */}
      {!connected && snapshot && <ReconnectingBanner />}

      {error && (
        <p
          role="alert"
          onClick={() => setError('')}
          className={`w-full ${maxWidthClass} rounded-xl bg-rose-950/90 border border-rose-300/70 px-3 py-1.5 text-xs font-semibold text-rose-100 break-all select-text shrink-0 cursor-pointer`}
        >
          {error}
        </p>
      )}

      {showRaceView && snapshot && client ? (
        <div
          className={`relative w-full flex-1 min-h-0 flex flex-col items-center justify-center overflow-hidden ${
            effectiveFinishPhase !== 'results' ? 'touch-none' : ''
          }`}
        >
          <div
            className={`w-full h-full flex-1 min-h-0 flex flex-col items-center justify-center transition-[filter,transform] duration-300 ${
              effectiveFinishPhase === 'banner'
                ? 'flappy-finish-shake blur-[2px] brightness-[0.82]'
                : effectiveFinishPhase === 'results'
                  ? 'blur-[5px] brightness-[0.65] scale-[0.985]'
                  : ''
            }`}
          >
            <FlappyRaceView
              key={snapshot.gameNumber}
              snapshot={snapshot}
              client={client}
              ghosts={ghosts}
              finished={snapshot.status === 'finished'}
            />
          </div>

          {effectiveFinishPhase === 'banner' && (
            <>
              <div
                aria-hidden="true"
                className="flappy-finish-flash pointer-events-none absolute inset-0 bg-white/80"
              />
              <div
                role="status"
                aria-live="assertive"
                className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4"
              >
                <div
                  className={`flappy-finish-banner-in rounded-3xl bg-[#052654]/92 border-2 px-7 py-4 flex flex-col items-center gap-1 backdrop-blur-xs ${finishBannerAccent}`}
                >
                  <span className="font-display text-4xl sm:text-5xl font-bold tracking-tight leading-none drop-shadow-[0_3px_0_#041838]">
                    {finishBannerTitle}
                  </span>
                  <span className="font-mono text-xs sm:text-sm font-bold tracking-widest uppercase text-white/95">
                    {finishBannerSub}
                  </span>
                </div>
              </div>
            </>
          )}

          {effectiveFinishPhase === 'results' && (
            <div className="flappy-results-backdrop-in absolute inset-0 z-20 flex items-center justify-center p-2 sm:p-3 overflow-y-auto bg-[#041838]/40">
              <div className="w-full flex items-center justify-center my-auto text-white">
                {renderResultsCard(true)}
              </div>
            </div>
          )}
        </div>
      ) : snapshot ? (
        <main className={`w-full ${maxWidthClass} flex-1 min-h-0 overflow-y-auto flex flex-col items-center gap-3 pb-3 text-white`}>
          {snapshot.status === 'finished' ? (
            renderResultsCard(false)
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
              <div
                data-testid="flappy-lobby-spectators"
                className="rounded-2xl bg-[#052654]/80 border border-white/15 p-3 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-200/85">
                    <Eye className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                    <span>Spectators ({snapshot.spectatorCount}/{FLAPPY_MAX_SPECTATORS})</span>
                  </span>
                  {snapshot.isHost && snapshot.spectators.length > 0 && (
                    <span className="text-[11px] text-blue-200/70">
                      {remainingSeats > 0 ? 'Pick an opponent' : 'Swap any spectator in'}
                    </span>
                  )}
                </div>

                {snapshot.spectators.length === 0 ? (
                  <p className="text-xs text-blue-200/65">
                    {snapshot.spectatorCount === 0
                      ? 'No spectators yet. Extra visitors joining via the link can watch here.'
                      : `${snapshot.spectatorCount} ${snapshot.spectatorCount === 1 ? 'spectator is' : 'spectators are'} watching this room live.`}
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {snapshot.spectators.map((sp) => {
                      const isSelf = snapshot.isSpectator && snapshot.yourId === sp.id;
                      const avatarId = (sp.avatarId ?? (isSelf ? profile?.avatarId : undefined) ?? 'explorer') as UserProfile['avatarId'];
                      const imageUrl = isSelf ? localCustomAvatar : undefined;
                      return (
                        <div
                          key={sp.id}
                          data-testid={`flappy-lobby-spectator-${sp.id}`}
                          className="rounded-xl bg-[#07346d] border border-white/15 px-3 py-2 flex items-center justify-between gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-9 h-9 rounded-lg overflow-hidden bg-slate-100 border border-white/70 shrink-0">
                              <PlayerAvatar
                                avatarId={avatarId}
                                imageUrl={imageUrl}
                                name={sp.name}
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${DOT[sp.birdColor]}`}
                                  aria-hidden="true"
                                />
                                <span className="text-sm font-semibold text-white truncate">
                                  {sp.name}
                                </span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-400/20 border border-sky-300/40 text-[9px] font-bold text-sky-200 uppercase shrink-0">
                                    You
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-blue-200/75 flex items-center gap-1 mt-0.5">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    sp.connected ? 'bg-emerald-400' : 'bg-amber-400'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span>{sp.connected ? 'Online' : 'Offline'}</span>
                              </div>
                            </div>
                          </div>

                          {snapshot.isHost && (
                            <button
                              type="button"
                              data-testid={`flappy-swap-spectator-${sp.id}`}
                              disabled={!connected}
                              onClick={() => client?.send('swap_spectator', { spectatorId: sp.id })}
                              className="h-8 px-2.5 rounded-lg bg-sky-400 hover:bg-sky-300 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors whitespace-nowrap"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                              <span>Make opponent</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Match Settings Inset Box (Host only) */}
              {snapshot.isHost && (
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
                          disabled={!connected}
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
                      disabled={!connected}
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
              )}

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
