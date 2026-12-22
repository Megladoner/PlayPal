import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  Crown,
  Lock,
  MessageSquare,
  Play,
  Shuffle,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useState } from 'react';
import type { ChatMessage, RoomLobbyState } from '../game/types';
import { canHostStartLobby } from '../multiplayer/roomState';
import { buildInviteUrl, type TransportMode } from '../multiplayer/roomTransport';
import type { UserProfile } from '../profile/profileStore';
import { PlayerAvatar } from './PlayerAvatar';
import { PlayPalLogo } from './PlayPalLogo';
import { ProfileButton } from './ProfileButton';
import { SlidingPillGroup } from './SlidingPill';

interface RoomLobbyProps {
  lobby: RoomLobbyState;
  localPeerId: string;
  transportMode: TransportMode;
  socketConnected?: boolean;
  profile: UserProfile;
  messages: ChatMessage[];
  unreadChat: number;
  onOpenProfile: () => void;
  onOpenChat: () => void;
  onChangeMaxPlayers: (count: 2 | 3 | 4) => void;
  onToggleFillWithBots: (fill: boolean) => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
}

export function RoomLobby({
  lobby,
  localPeerId,
  transportMode,
  socketConnected = true,
  profile,
  messages,
  unreadChat,
  onOpenProfile,
  onOpenChat,
  onChangeMaxPlayers,
  onToggleFillWithBots,
  onStartMatch,
  onLeaveRoom,
}: RoomLobbyProps) {
  const [copied, setCopied] = useState(false);

  const isHost = lobby.hostId === localPeerId;
  const hostMember = lobby.members.find((m) => m.isHost) ?? lobby.members[0];
  const startCheck = canHostStartLobby(lobby, localPeerId);
  const inviteUrl = buildInviteUrl(lobby.roomCode, lobby.maxPlayers);

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const slots = Array.from({ length: lobby.maxPlayers }, (_, idx) => {
    const member = lobby.members[idx];
    const botIndex = member ? null : idx - lobby.members.length + 1;
    return { idx, member, botIndex };
  });

  const isLiveServer = transportMode === 'websocket';

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-4 py-5 sm:px-6 lg:px-10">
      {/* Top Bar */}
      <div className="w-full max-w-[920px] flex items-center justify-between gap-3 mb-5 ui-screen-enter">
        <button
          type="button"
          onClick={onLeaveRoom}
          className="h-10 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Leave Room</span>
        </button>

        <div className="hidden sm:block">
          <PlayPalLogo size="md" />
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenChat}
            data-testid="lobby-chat-button"
            aria-label="Open room chat"
            className="relative h-10 px-2.5 sm:px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-amber-400/75 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="hidden sm:inline">Chat</span>
            {unreadChat > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                {unreadChat}
              </span>
            )}
          </button>
          <ProfileButton profile={profile} onClick={onOpenProfile} />
        </div>
      </div>

      {/* Reconnecting banner when WebSocket connection drops */}
      {!socketConnected && (
        <div
          data-testid="lobby-reconnecting-banner"
          role="status"
          aria-live="polite"
          className="w-full max-w-[760px] mb-3 rounded-xl bg-amber-500/20 border border-amber-300/60 px-4 py-2 text-center text-xs font-semibold text-amber-100 flex items-center justify-center gap-2"
        >
          <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>Reconnecting…</span>
        </div>
      )}

      {/* Main Lobby Card */}
      <div className="w-full max-w-[760px] player-card-frame rounded-3xl p-5 sm:p-7 flex flex-col gap-5 ui-card-enter">
        {/* Room Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/15 pb-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                Room Lobby
              </span>
              <span
                data-testid="lobby-player-count-badge"
                className="px-2.5 py-1 rounded-lg bg-[#052654] border border-white/20 text-xs font-bold text-sky-300 flex items-center gap-1 tabular-nums"
              >
                <Users className="w-3.5 h-3.5" />
                {lobby.members.length}/{lobby.maxPlayers} Players
              </span>
              {!isHost && (
                <span className="px-2 py-1 rounded-lg bg-amber-400/15 border border-amber-300/40 text-[11px] font-semibold text-amber-200 flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  Locked by Host
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs text-blue-100/85">
              {transportMode === 'offline' ? (
                <WifiOff className="w-3.5 h-3.5 text-rose-300 shrink-0" />
              ) : (
                <Wifi className={`w-3.5 h-3.5 shrink-0 ${isLiveServer ? 'text-emerald-300' : 'text-amber-300'}`} />
              )}
              <span data-testid="lobby-transport-label">
                {isLiveServer
                  ? 'Connected to live online room server'
                  : transportMode === 'broadcast'
                    ? 'Same-browser sync (open invite link in another tab to test, or deploy the Cloudflare Worker for cross-device play)'
                    : 'Offline mode'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-[#052654] border border-white/20 rounded-2xl px-3.5 py-2 self-start sm:self-auto">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-blue-200/75 font-semibold">
                Room Code
              </div>
              <div
                data-testid="lobby-room-code"
                className="font-mono text-lg font-bold text-amber-300 tracking-widest leading-tight"
              >
                {lobby.roomCode}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyInvite}
              data-testid="copy-invite-link"
              className="h-9 px-3 rounded-xl bg-sky-400 hover:bg-sky-300 text-xs font-bold text-slate-950 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ml-2"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied!' : 'Copy Link'}</span>
            </button>
          </div>
        </div>

        {/* Player Slots Grid */}
        <div
          data-testid="lobby-slots-grid"
          className={`grid gap-3 ${lobby.maxPlayers === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}
        >
          {slots.map(({ idx, member, botIndex }) => {
            if (member) {
              const isYou = member.peerId === localPeerId;
              return (
                <div
                  key={member.peerId}
                  data-testid={`lobby-slot-${idx}`}
                  data-occupied="true"
                  data-role={member.isHost ? 'host' : 'joined'}
                  className={`rounded-2xl p-3.5 flex items-center gap-3 border-2 transition-colors ${
                    member.isHost
                      ? 'bg-[#07346d] border-amber-400/80'
                      : 'bg-[#07346d] border-emerald-400/70'
                  }`}
                >
                  <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-slate-100 border-2 border-white/80 shrink-0">
                    <PlayerAvatar
                      avatarId={member.avatarId}
                      imageUrl={member.avatarUrl}
                      name={member.name}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-display font-bold text-base text-white truncate">
                        {member.name}
                      </span>
                      {isYou && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-400/20 border border-sky-300/40 text-[10px] font-bold text-sky-200 uppercase">
                          You
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {member.isHost ? (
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
                      {member.connected === false ? (
                        <span
                          data-testid={`lobby-member-away-${idx}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-300/50 text-[11px] font-semibold text-amber-200"
                        >
                          <span className="w-2 h-2 rounded-full bg-amber-400" aria-hidden="true" />
                          Away
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-200">
                          <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
                          Online
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            if (lobby.fillWithBots && botIndex !== null) {
              return (
                <div
                  key={`bot-slot-${idx}`}
                  data-testid={`lobby-slot-${idx}`}
                  data-occupied="bot"
                  className="rounded-2xl p-3.5 flex items-center gap-3 border-2 border-dashed border-sky-300/40 bg-[#052654]/80"
                >
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-800 border border-white/25 shrink-0">
                    <PlayerAvatar
                      avatarId={botIndex === 1 ? 'robot1' : botIndex === 2 ? 'robot2' : 'robot3'}
                      name={`Computer ${botIndex}`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-display font-semibold text-sm text-blue-100">
                      Computer {botIndex}
                    </div>
                    <div className="inline-flex items-center gap-1 mt-1 text-[11px] text-sky-300 font-medium">
                      <Bot className="w-3.5 h-3.5" />
                      AI Bot Fill (replaced if a friend joins)
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={`empty-slot-${idx}`}
                data-testid={`lobby-slot-${idx}`}
                data-occupied="false"
                className="rounded-2xl p-3.5 flex items-center gap-3 border-2 border-dashed border-white/25 bg-[#052654]/50"
              >
                <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/15 flex items-center justify-center shrink-0 text-blue-200/50">
                  <Users className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-display font-semibold text-sm text-blue-100/75">
                    Open Seat #{idx + 1}
                  </div>
                  <div className="text-[11px] text-blue-200/60 mt-0.5">
                    Waiting for friend to open the link…
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Settings Bar */}
        <div className="rounded-2xl bg-[#052654] border border-white/15 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {isHost ? (
            <>
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-xs font-semibold text-blue-100">Match Size</span>
                <SlidingPillGroup
                  activeKey={lobby.maxPlayers}
                  pillClassName="bg-sky-400 shadow-sm"
                  className="flex items-center gap-1 p-1 rounded-xl bg-[#083066]"
                  role="radiogroup"
                  ariaLabel="Match size"
                >
                  {([2, 3, 4] as const).map((count) => {
                    const disabled = count < lobby.members.length;
                    const active = lobby.maxPlayers === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={disabled}
                        onClick={() => onChangeMaxPlayers(count)}
                        data-testid={`lobby-size-${count}`}
                        className={`relative z-10 h-8 px-3 rounded-lg text-xs font-bold tabular-nums transition-colors ${
                          disabled
                            ? 'text-blue-200/30 cursor-not-allowed'
                            : active
                              ? 'text-slate-950 cursor-pointer'
                              : 'text-blue-100 hover:bg-white/10 cursor-pointer'
                        }`}
                      >
                        {count}P
                      </button>
                    );
                  })}
                </SlidingPillGroup>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-blue-100 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lobby.fillWithBots}
                  onChange={(e) => onToggleFillWithBots(e.target.checked)}
                  data-testid="lobby-fill-bots-toggle"
                  className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
                />
                <span>Fill empty slots with AI bots</span>
              </label>
            </>
          ) : (
            <div className="flex items-center justify-between gap-3 w-full flex-wrap text-xs text-blue-100/90">
              <div className="flex items-center gap-2 font-semibold">
                <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>
                  {lobby.maxPlayers}-Player Match · Set by {hostMember?.name ?? 'Host'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-blue-200/80">
                <Shuffle className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>Colors randomized at start</span>
              </div>
            </div>
          )}
        </div>

        {/* Randomized Colors Note (Host) & Recent Chat Peek */}
        <div className="flex items-center justify-between gap-3 text-xs text-blue-100/80 flex-wrap">
          <div className="flex items-center gap-1.5">
            <Shuffle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>Token colors are randomized for everyone when the match begins.</span>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onOpenChat}
              className="text-sky-300 hover:text-sky-200 font-semibold cursor-pointer truncate max-w-[260px]"
            >
              Latest: {messages[messages.length - 1].text}
            </button>
          )}
        </div>

        {/* Action Footer */}
        {isHost ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              data-testid="lobby-start-button"
              disabled={!startCheck.allowed}
              onClick={onStartMatch}
              className={`w-full h-12 rounded-xl font-display font-bold text-lg flex items-center justify-center gap-2 border-2 transition-all ${
                startCheck.allowed
                  ? 'bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 active:scale-[0.99] text-slate-950 border-emerald-200/80 shadow-[0_6px_18px_rgba(16,185,129,0.4)] cursor-pointer'
                  : 'bg-slate-600/50 text-blue-100/60 border-white/15 cursor-not-allowed'
              }`}
            >
              <Play className="w-5 h-5 fill-current" />
              <span>
                {startCheck.willUseBots
                  ? `Start Match with ${startCheck.emptySlots} Bot${startCheck.emptySlots > 1 ? 's' : ''}`
                  : 'Start Match'}
              </span>
            </button>
            {!startCheck.allowed && startCheck.reason && (
              <div
                data-testid="lobby-start-hint"
                className="text-center text-xs font-medium text-amber-200"
              >
                {startCheck.reason}
              </div>
            )}
          </div>
        ) : (
          <div
            data-testid="lobby-waiting-banner"
            className="w-full rounded-xl bg-[#052654] border border-amber-300/35 px-4 py-3.5 text-center text-sm font-semibold text-amber-200"
          >
            Waiting for {hostMember?.name ?? 'the host'} to start the match…
          </div>
        )}
      </div>
    </div>
  );
}
