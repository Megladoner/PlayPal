import {
  ArrowLeft,
  ArrowLeftRight,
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
import { useState } from 'react';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { SlidingPillGroup } from '../components/SlidingPill';
import type { UserProfile } from '../profile/profileStore';
import { CarromChatPanel } from './CarromChat';
import type { CarromConnectionStatus } from './carromRoomClient';
import type { CarromMatchMode } from './carromTypes';
import {
  CARROM_AVATAR_URL_PREFIX,
  CARROM_MAX_SPECTATORS,
  getCarromInviteUrl,
  hasConfiguredCarromServer,
  type CarromOnlineChatMessage,
  type CarromOnlineRoomNotice,
  type CarromOnlineRoomSnapshot,
  type CarromOnlineSeatInfo,
} from './onlineProtocol';

interface OnlineCarromLobbyProps {
  roomCode: string;
  matchMode: CarromMatchMode;
  snapshot: CarromOnlineRoomSnapshot | null;
  profile: UserProfile | null;
  connectionStatus: CarromConnectionStatus;
  errorMessage: string | null;
  activeNotice?: CarromOnlineRoomNotice | null;
  chatOpen: boolean;
  messages: CarromOnlineChatMessage[];
  unreadChat: number;
  onToggleChat: () => void;
  onSendChat: (text: string) => boolean;
  onChangeMatchMode?: (mode: CarromMatchMode) => void;
  onStartMatch: () => void;
  onSwapSpectator?: (spectatorId: string) => void;
  onLeaveRoom: () => void;
}

export function OnlineCarromLobby({
  roomCode,
  matchMode,
  snapshot,
  profile,
  connectionStatus,
  errorMessage,
  activeNotice = null,
  chatOpen,
  messages,
  unreadChat,
  onToggleChat,
  onSendChat,
  onChangeMatchMode,
  onStartMatch,
  onSwapSpectator,
  onLeaveRoom,
}: OnlineCarromLobbyProps) {
  const [copied, setCopied] = useState(false);

  const inviteUrl = getCarromInviteUrl(roomCode);
  const currentMode: CarromMatchMode = snapshot?.matchMode ?? matchMode;
  const usingServer = hasConfiguredCarromServer();

  const seated: CarromOnlineSeatInfo[] = [];
  if (snapshot?.seats.white) seated.push(snapshot.seats.white);
  if (snapshot?.seats.black) seated.push(snapshot.seats.black);

  seated.sort((a, b) => {
    const aHost = a.isHost ?? snapshot?.hostSide === a.side;
    const bHost = b.isHost ?? snapshot?.hostSide === b.side;
    if (aHost === bHost) return 0;
    return aHost ? -1 : 1;
  });

  const isSpectator = Boolean(
    snapshot && (snapshot.yourRole === 'spectator' || snapshot.yourSide === null),
  );
  const spectators = snapshot?.spectators ?? [];
  const hasOpponentSeat = seated.length === 2;

  const displaySeats: Array<(CarromOnlineSeatInfo & { isYou: boolean; isHostSeat: boolean }) | null> =
    snapshot
      ? [0, 1].map((idx) => {
          const seat = seated[idx];
          if (!seat) return null;
          const isHostSeat = Boolean(seat.isHost ?? snapshot.hostSide === seat.side);
          const isYou = !isSpectator && snapshot.yourSide === seat.side;
          return { ...seat, isYou, isHostSeat };
        })
      : [
          {
            side: 'white',
            name: profile?.name.trim().slice(0, 18) || 'Player 1',
            avatarId: profile?.avatarId,
            avatarUrl:
              profile?.avatarType === 'custom' ? profile.customImageDataUrl : undefined,
            isHost: true,
            connected: connectionStatus === 'connected',
            disconnectedAt: null,
            isYou: true,
            isHostSeat: true,
          },
          null,
        ];

  const playerCount = snapshot ? seated.length : 1;
  const isHost = snapshot
    ? !isSpectator &&
      snapshot.yourSide !== null &&
      (snapshot.yourSide === snapshot.hostSide ||
        Boolean(snapshot.seats[snapshot.yourSide]?.isHost))
    : true;
  const hostSeat = displaySeats.find((s) => s?.isHostSeat) ?? displaySeats[0];
  const canStart = Boolean(
    snapshot && isHost && seated.length === 2 && connectionStatus === 'connected',
  );
  const isConnected = connectionStatus === 'connected';

  const handleCopyInvite = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
      } else {
        const input = document.createElement('textarea');
        input.value = inviteUrl;
        input.setAttribute('readonly', 'true');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-3 sm:px-6 lg:px-10 py-4 sm:py-5 overflow-x-hidden">
      {/* Top Bar */}
      <div className="ui-screen-enter w-full max-w-[760px] flex items-center justify-between gap-2 mb-4 sm:mb-5">
        <button
          type="button"
          data-testid="carrom-online-leave"
          onClick={onLeaveRoom}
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
          data-testid="carrom-lobby-chat-button"
          onClick={onToggleChat}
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
              data-testid="carrom-lobby-chat-unread"
              className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center tabular-nums"
            >
              {unreadChat > 99 ? '99+' : unreadChat}
            </span>
          )}
        </button>
      </div>

      {/* Reconnecting Banner */}
      {connectionStatus === 'reconnecting' && (
        <div
          data-testid="carrom-lobby-reconnecting"
          role="status"
          aria-live="polite"
          className="w-full max-w-[760px] mb-3 rounded-xl bg-amber-500/20 border border-amber-300/60 px-4 py-2 text-center text-xs font-semibold text-amber-100 flex items-center justify-center gap-2"
        >
          <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>Reconnecting…</span>
        </div>
      )}

      {/* Main Lobby Card */}
      <div className="ui-card-enter w-full max-w-[760px] player-card-frame rounded-3xl p-4 sm:p-7 flex flex-col gap-4 sm:gap-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 border-b border-white/15 pb-4">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                Carrom Lobby
              </span>
              <span
                data-testid="carrom-lobby-player-count"
                className="px-2.5 py-1 rounded-lg bg-[#052654] border border-white/20 text-xs font-bold text-sky-300 flex items-center gap-1 tabular-nums"
              >
                <Users className="w-3.5 h-3.5" />
                {playerCount}/2 Players
              </span>
              <span
                data-testid="carrom-lobby-spectator-count"
                className="px-2.5 py-1 rounded-lg bg-[#052654] border border-white/20 text-xs font-bold text-blue-200 flex items-center gap-1 tabular-nums"
              >
                <Eye className="w-3.5 h-3.5 text-sky-300" />
                {spectators.length}/{CARROM_MAX_SPECTATORS} Watching
              </span>
              {isSpectator ? (
                <span className="px-2 py-1 rounded-lg bg-sky-400/15 border border-sky-300/40 text-[11px] font-semibold text-sky-200 flex items-center gap-1">
                  <Eye className="w-3 h-3" />
                  Spectating
                </span>
              ) : (
                !isHost &&
                snapshot && (
                  <span className="px-2 py-1 rounded-lg bg-amber-400/15 border border-amber-300/40 text-[11px] font-semibold text-amber-200 flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    Locked by Host
                  </span>
                )
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-blue-100/85">
              {isConnected ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              )}
              <span>
                {isConnected
                  ? usingServer
                    ? 'Connected to live carrom room server'
                    : 'Local browser room active (open link in another tab)'
                  : connectionStatus === 'connecting'
                    ? 'Connecting to room…'
                    : 'Reconnecting…'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-[#052654] border border-white/20 rounded-2xl px-3.5 py-2 self-start sm:self-auto max-w-full">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-blue-200/75 font-semibold">
                Room Code
              </div>
              <div
                data-testid="carrom-online-room-code"
                className="font-mono text-lg font-bold text-amber-300 tracking-widest leading-tight select-all"
              >
                {roomCode}
              </div>
            </div>
            <button
              type="button"
              data-testid="carrom-copy-invite-link"
              onClick={() => void handleCopyInvite()}
              className={`h-9 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ml-2 ${
                copied
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
              }`}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied!' : 'Copy Link'}</span>
            </button>
          </div>
        </div>

        {/* Two Seat Cards */}
        <div
          data-testid="carrom-lobby-slots"
          className="grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          {displaySeats.map((seat, idx) => {
            if (seat) {
              const avatarUrl =
                seat.isYou && profile
                  ? profile.avatarType === 'custom'
                    ? profile.customImageDataUrl
                    : undefined
                  : seat.avatarUrl?.startsWith(CARROM_AVATAR_URL_PREFIX)
                    ? seat.avatarUrl
                    : undefined;
              return (
                <div
                  key={`${idx}-${seat.side}-${seat.name}`}
                  data-testid={`carrom-lobby-slot-${idx}`}
                  data-occupied="true"
                  className={`rounded-2xl p-3.5 flex items-center gap-3 border-2 ${
                    seat.isHostSeat
                      ? 'bg-[#07346d] border-amber-400/80'
                      : 'bg-[#07346d] border-emerald-400/70'
                  }`}
                >
                  <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-slate-100 border-2 border-white/80 shrink-0">
                    <PlayerAvatar
                      avatarId={(seat.avatarId ?? (seat.isYou ? profile?.avatarId : 'explorer')) as UserProfile['avatarId']}
                      imageUrl={avatarUrl}
                      name={seat.name}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`w-2.5 h-2.5 rounded-full border shrink-0 ${
                          seat.side === 'white'
                            ? 'bg-[#f6ecd2] border-amber-800/70'
                            : 'bg-[#2a211b] border-amber-200/60'
                        }`}
                        title={seat.side === 'white' ? 'White striker' : 'Black striker'}
                      />
                      <span className="font-display font-bold text-base text-white truncate">
                        {seat.name}
                      </span>
                      {seat.isYou && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-400/20 border border-sky-300/40 text-[10px] font-bold text-sky-200 uppercase">
                          You
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {seat.isHostSeat ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase tracking-wide">
                          <Crown className="w-3 h-3" />
                          Host
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-400 text-slate-950 text-[10px] font-extrabold uppercase tracking-wide">
                          <UserCheck className="w-3 h-3" />
                          Joined
                        </span>
                      )}
                      {seat.connected ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-200">
                          <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
                          Online
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-300/50 text-[11px] font-semibold text-amber-200">
                          <span className="w-2 h-2 rounded-full bg-amber-400" aria-hidden="true" />
                          Offline
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={`empty-${idx}`}
                data-testid={`carrom-lobby-slot-${idx}`}
                data-occupied="false"
                className="rounded-2xl p-3.5 flex items-center gap-3 border-2 border-dashed border-white/25 bg-[#052654]/50"
              >
                <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/15 flex items-center justify-center shrink-0 text-blue-200/50">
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
            );
          })}
        </div>

        {/* Spectators Section */}
        <div
          data-testid="carrom-lobby-spectators"
          className="rounded-2xl bg-[#052654]/80 border border-white/15 p-3.5 flex flex-col gap-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-200/85">
              <Eye className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <span>Spectators ({spectators.length}/{CARROM_MAX_SPECTATORS})</span>
            </span>
            {isHost && spectators.length > 0 && (
              <span className="text-[11px] text-blue-200/70">
                {hasOpponentSeat ? 'Swap any spectator in' : 'Pick an opponent'}
              </span>
            )}
          </div>

          {spectators.length === 0 ? (
            <div className="text-xs text-blue-200/60 py-1">
              No spectators yet. Extra visitors joining via the link can watch here.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {spectators.map((sp) => {
                const isSelf = isSpectator && snapshot?.yourSpectatorId === sp.id;
                const avatarUrl =
                  isSelf && profile
                    ? profile.avatarType === 'custom'
                      ? profile.customImageDataUrl
                      : undefined
                    : sp.avatarUrl?.startsWith(CARROM_AVATAR_URL_PREFIX)
                      ? sp.avatarUrl
                      : undefined;
                return (
                  <div
                    key={sp.id}
                    data-testid={`carrom-lobby-spectator-${sp.id}`}
                    className="rounded-xl bg-[#07346d] border border-white/15 px-3 py-2 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-lg overflow-hidden bg-slate-100 border border-white/70 shrink-0">
                        <PlayerAvatar
                          avatarId={(sp.avatarId ?? (isSelf ? profile?.avatarId : 'explorer')) as UserProfile['avatarId']}
                          imageUrl={avatarUrl}
                          name={sp.name}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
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

                    {isHost && onSwapSpectator && (
                      <button
                        type="button"
                        data-testid={`carrom-swap-spectator-${sp.id}`}
                        disabled={!isConnected}
                        onClick={() => onSwapSpectator(sp.id)}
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

        {/* Match Mode Bar (Host toggles, others view) */}
        <div className="rounded-2xl bg-[#052654] border border-white/15 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-blue-100/90">
          <div className="inline-flex items-center gap-2 font-semibold">
            <Trophy className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
            <span>
              Match mode:{' '}
              <strong className="text-white">
                {currentMode === 'first-to-clear' ? 'First to Clear' : 'Classic Points'}
              </strong>
            </span>
          </div>

          {isHost && onChangeMatchMode ? (
            <SlidingPillGroup
              activeKey={currentMode}
              pillClassName="bg-amber-400 shadow-sm"
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#041d42] sm:w-[270px]"
              role="radiogroup"
              ariaLabel="Lobby match mode"
            >
              <button
                type="button"
                role="radio"
                aria-checked={currentMode === 'classic'}
                disabled={!isConnected}
                onClick={() => onChangeMatchMode('classic')}
                className={`relative z-10 h-8 px-2 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  currentMode === 'classic'
                    ? 'text-slate-950'
                    : 'text-blue-100 hover:bg-white/10'
                }`}
              >
                Classic Points
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={currentMode === 'first-to-clear'}
                disabled={!isConnected}
                onClick={() => onChangeMatchMode('first-to-clear')}
                className={`relative z-10 h-8 px-2 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  currentMode === 'first-to-clear'
                    ? 'text-slate-950'
                    : 'text-blue-100 hover:bg-white/10'
                }`}
              >
                First to Clear
              </button>
            </SlidingPillGroup>
          ) : (
            <span className="text-blue-200/75 text-[11px]">
              {currentMode === 'first-to-clear'
                ? 'Pot all 9 coins first'
                : '+3 pt Queen cover bonus'}
            </span>
          )}
        </div>

        {/* Latest Chat Peek */}
        {!chatOpen && messages.length > 0 && (
          <button
            type="button"
            onClick={onToggleChat}
            className="self-start text-xs text-sky-300 hover:text-sky-200 font-semibold cursor-pointer truncate max-w-full"
          >
            Latest: {messages[messages.length - 1].senderName}: {messages[messages.length - 1].text}
          </button>
        )}

        {/* Inline Lobby Chat Panel */}
        <CarromChatPanel
          open={chatOpen}
          onClose={onToggleChat}
          messages={messages}
          onSend={onSendChat}
          showSideDot={false}
        />

        {errorMessage && (
          <div
            role="alert"
            className="w-full rounded-xl bg-rose-950/90 border border-rose-300/70 px-3 py-2 text-xs text-rose-100"
          >
            {errorMessage}
          </div>
        )}

        {/* Action Footer */}
        {isHost ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              data-testid="carrom-lobby-start-button"
              disabled={!canStart}
              onClick={onStartMatch}
              className={`w-full h-12 rounded-xl font-display font-bold text-lg flex items-center justify-center gap-2 border-2 transition-all ${
                canStart
                  ? 'bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 border-emerald-200/80 shadow-[0_6px_18px_rgba(16,185,129,0.4)] cursor-pointer'
                  : 'bg-slate-600/50 text-blue-100/60 border-white/15 cursor-not-allowed'
              }`}
            >
              <Play className="w-5 h-5 fill-current" />
              <span>Start Match</span>
            </button>
            {!canStart && (
              <div
                data-testid="carrom-lobby-start-hint"
                className="text-center text-xs font-medium text-amber-200"
              >
                {playerCount < 2
                  ? 'Share the invite link and wait for your opponent to join.'
                  : 'Connecting to room server…'}
              </div>
            )}
          </div>
        ) : (
          <div
            data-testid="carrom-lobby-waiting-banner"
            className="w-full rounded-xl bg-[#052654] border border-amber-300/35 px-4 py-3.5 text-center text-sm font-semibold text-amber-200"
          >
            {isSpectator
              ? `Watching lobby · Waiting for ${hostSeat?.name ?? 'the host'} to start…`
              : `Waiting for ${hostSeat?.name ?? 'the host'} to start the match…`}
          </div>
        )}
      </div>

      {/* Non-blocking fixed bottom toast so notices never shift layout or block taps */}
      {activeNotice && (
        <div
          key={activeNotice.id}
          data-testid="carrom-lobby-notice"
          role="status"
          aria-live="polite"
          className="ui-toast-enter pointer-events-none fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-max max-w-[calc(100vw-24px)] rounded-xl bg-[#052654]/95 border border-sky-300/70 px-3.5 py-2 text-center text-xs font-semibold text-sky-100 shadow-lg backdrop-blur-sm"
        >
          {activeNotice.text}
        </div>
      )}
    </div>
  );
}
