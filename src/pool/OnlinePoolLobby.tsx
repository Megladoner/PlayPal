import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Eye,
  MessageSquare,
  Play,
  Trophy,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useState } from 'react';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { PlayPalLogo } from '../components/PlayPalLogo';
import { SlidingPillGroup } from '../components/SlidingPill';
import type { UserProfile } from '../profile/profileStore';
import { PoolChatPanel } from './PoolChat';
import type { PoolConnectionStatus } from './poolRoomClient';
import {
  POOL_AVATAR_URL_PREFIX,
  POOL_MAX_SPECTATORS,
  POOL_MODE_LABELS,
  POOL_TEAM_CAPACITY,
  getPoolInviteUrl,
  getPoolMaxPlayers,
  hasConfiguredPoolServer,
  type PoolAssignTarget,
  type PoolMatchMode,
  type PoolOnlineChatMessage,
  type PoolOnlineParticipant,
  type PoolOnlineRoomNotice,
  type PoolOnlineRoomSnapshot,
  type PoolTeam,
} from './onlineProtocol';

interface OnlinePoolLobbyProps {
  roomCode: string;
  matchMode: PoolMatchMode;
  snapshot: PoolOnlineRoomSnapshot | null;
  profile: UserProfile | null;
  connectionStatus: PoolConnectionStatus;
  errorMessage: string | null;
  activeNotice?: PoolOnlineRoomNotice | null;
  chatOpen: boolean;
  messages: PoolOnlineChatMessage[];
  unreadChat: number;
  onToggleChat: () => void;
  onSendChat: (text: string) => boolean;
  onChangeMatchMode: (mode: PoolMatchMode) => void;
  onAssignSeat: (participantId: string, target: PoolAssignTarget) => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
}

const MODE_OPTIONS: PoolMatchMode[] = ['1v1', '2v1', '2v2'];

export function OnlinePoolLobby({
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
  onAssignSeat,
  onStartMatch,
  onLeaveRoom,
}: OnlinePoolLobbyProps) {
  const [copied, setCopied] = useState(false);

  const inviteUrl = getPoolInviteUrl(roomCode);
  const currentMode: PoolMatchMode = snapshot?.matchMode ?? matchMode;
  const usingServer = hasConfiguredPoolServer();
  const isConnected = connectionStatus === 'connected';
  const [capA, capB] = POOL_TEAM_CAPACITY[currentMode];
  const maxPlayers = getPoolMaxPlayers(currentMode);

  const participants: PoolOnlineParticipant[] = snapshot
    ? snapshot.participants
    : [
        {
          id: 'local-host',
          name: profile?.name.trim().slice(0, 18) || 'Player 1',
          avatarId: profile?.avatarId,
          avatarUrl: profile?.avatarType === 'custom' ? profile.customImageDataUrl : undefined,
          role: 'player',
          team: 0,
          seatIndex: 0,
          isHost: true,
          joinOrder: 1,
          joinedAt: Date.now(),
          connected: isConnected,
          disconnectedAt: null,
        },
      ];

  const teamA = participants
    .filter((p) => p.role === 'player' && p.team === 0)
    .sort((a, b) => (a.seatIndex ?? 99) - (b.seatIndex ?? 99) || a.joinOrder - b.joinOrder);
  const teamB = participants
    .filter((p) => p.role === 'player' && p.team === 1)
    .sort((a, b) => (a.seatIndex ?? 99) - (b.seatIndex ?? 99) || a.joinOrder - b.joinOrder);
  const spectators = participants
    .filter((p) => p.role === 'spectator')
    .sort((a, b) => a.joinOrder - b.joinOrder);

  const playerCount = teamA.length + teamB.length;
  const isHost = snapshot ? snapshot.isHost : true;
  const isSpectator = Boolean(snapshot && snapshot.yourRole === 'spectator');
  const hostParticipant = participants.find((p) => p.isHost) ?? participants[0];
  const teamsReady = teamA.length === capA && teamB.length === capB;
  const canStart = Boolean(snapshot && isHost && teamsReady && isConnected);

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

  const renderAvatarUrl = (p: PoolOnlineParticipant) => {
    const isYou = snapshot ? p.id === snapshot.yourId : p.id === 'local-host';
    if (isYou && profile) {
      return profile.avatarType === 'custom' ? profile.customImageDataUrl : undefined;
    }
    return p.avatarUrl?.startsWith(POOL_AVATAR_URL_PREFIX) ? p.avatarUrl : undefined;
  };

  const renderSeatControls = (p: PoolOnlineParticipant) => {
    if (!isHost || !snapshot) return null;
    const isTeamA = p.role === 'player' && p.team === 0;
    const isTeamB = p.role === 'player' && p.team === 1;
    const isWatch = p.role === 'spectator';

    return (
      <div className="flex items-center gap-1 shrink-0" role="group" aria-label={`Assign ${p.name}`}>
        {!isTeamA && (
          <button
            type="button"
            data-testid={`pool-assign-teamA-${p.id}`}
            disabled={!isConnected}
            onClick={() => onAssignSeat(p.id, 'teamA')}
            className="h-7 px-2 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-300/60 text-amber-100 text-[10px] font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            title="Move to Team A"
          >
            A
          </button>
        )}
        {!isTeamB && (
          <button
            type="button"
            data-testid={`pool-assign-teamB-${p.id}`}
            disabled={!isConnected}
            onClick={() => onAssignSeat(p.id, 'teamB')}
            className="h-7 px-2 rounded-lg bg-sky-400/20 hover:bg-sky-400/35 border border-sky-300/60 text-sky-100 text-[10px] font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            title="Move to Team B"
          >
            B
          </button>
        )}
        {!isWatch && (
          <button
            type="button"
            data-testid={`pool-assign-spectator-${p.id}`}
            disabled={!isConnected}
            onClick={() => onAssignSeat(p.id, 'spectator')}
            className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/25 text-blue-100 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            title="Move to Spectators"
          >
            <Eye className="w-3 h-3" />
          </button>
        )}
      </div>
    );
  };

  const renderTeamColumn = (team: PoolTeam, members: PoolOnlineParticipant[], cap: number) => {
    const isA = team === 0;
    const accentBorder = isA ? 'border-amber-400/70' : 'border-sky-400/70';
    const accentText = isA ? 'text-amber-300' : 'text-sky-300';
    const accentDot = isA ? 'bg-amber-400' : 'bg-sky-400';

    return (
      <div
        data-testid={isA ? 'pool-lobby-team-a' : 'pool-lobby-team-b'}
        className={`rounded-2xl bg-[#052654]/85 border ${isA ? 'border-amber-400/35' : 'border-sky-400/35'} p-3 flex flex-col gap-2.5`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className={`inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider ${accentText}`}>
            <span className={`w-2.5 h-2.5 rounded-full ${accentDot}`} />
            <span>{isA ? 'Team A' : 'Team B'}</span>
          </span>
          <span className="text-[11px] font-mono font-bold text-blue-200/80 tabular-nums">
            {members.length}/{cap}
          </span>
        </div>

        <div className="flex flex-col gap-2">
          {Array.from({ length: cap }).map((_, idx) => {
            const p = members[idx];
            if (p) {
              const isYou = snapshot ? p.id === snapshot.yourId : p.id === 'local-host';
              return (
                <div
                  key={p.id}
                  data-testid={`pool-lobby-seat-${isA ? 'A' : 'B'}-${idx}`}
                  className={`rounded-xl bg-[#07346d] border-2 ${accentBorder} p-2.5 flex items-center gap-2.5 min-w-0`}
                >
                  <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-100 border border-white/80 shrink-0">
                    <PlayerAvatar
                      avatarId={(p.avatarId ?? (isYou ? profile?.avatarId : 'explorer')) as UserProfile['avatarId']}
                      imageUrl={renderAvatarUrl(p)}
                      name={p.name}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-display font-bold text-sm text-white truncate">
                        {p.name}
                      </span>
                      {isYou && (
                        <span className="px-1 py-0.5 rounded bg-sky-400/20 border border-sky-300/40 text-[9px] font-bold text-sky-200 uppercase shrink-0">
                          You
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      {p.isHost && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-extrabold uppercase">
                          <Crown className="w-2.5 h-2.5" />
                          Host
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-[10px] text-blue-100/80">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            p.connected ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                        />
                        {p.connected ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  </div>
                  {renderSeatControls(p)}
                </div>
              );
            }

            return (
              <div
                key={`empty-${team}-${idx}`}
                data-testid={`pool-lobby-seat-${isA ? 'A' : 'B'}-${idx}`}
                data-empty="true"
                className="rounded-xl p-2.5 flex items-center gap-2.5 border-2 border-dashed border-white/20 bg-[#052654]/45"
              >
                <div className="w-10 h-10 rounded-lg bg-white/5 border border-white/15 flex items-center justify-center shrink-0 text-blue-200/45">
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-blue-100/70">Open Seat</div>
                  <div className="text-[10px] text-blue-200/55">Waiting for player…</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="relative min-h-screen w-full ludo-arena-bg flex flex-col items-center px-3 sm:px-6 lg:px-10 py-4 sm:py-5 overflow-x-hidden">
      {/* Top Bar */}
      <div className="ui-screen-enter w-full max-w-[780px] flex items-center justify-between gap-2 mb-4 sm:mb-5">
        <button
          type="button"
          data-testid="pool-online-leave"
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
          data-testid="pool-lobby-chat-button"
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
              data-testid="pool-lobby-chat-unread"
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
          data-testid="pool-lobby-reconnecting"
          role="status"
          aria-live="polite"
          className="w-full max-w-[780px] mb-3 rounded-xl bg-amber-500/20 border border-amber-300/60 px-4 py-2 text-center text-xs font-semibold text-amber-100 flex items-center justify-center gap-2"
        >
          <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>Reconnecting…</span>
        </div>
      )}

      {/* Main Lobby Card */}
      <div className="ui-card-enter w-full max-w-[780px] player-card-frame rounded-3xl p-4 sm:p-7 flex flex-col gap-4 sm:gap-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 border-b border-white/15 pb-4">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                Pool Lobby
              </span>
              <span
                data-testid="pool-lobby-player-count"
                className="px-2.5 py-1 rounded-lg bg-[#052654] border border-white/20 text-xs font-bold text-sky-300 flex items-center gap-1 tabular-nums"
              >
                <Users className="w-3.5 h-3.5" />
                {playerCount}/{maxPlayers} Players
              </span>
              <span
                data-testid="pool-lobby-spectator-count"
                className="px-2.5 py-1 rounded-lg bg-[#052654] border border-white/20 text-xs font-bold text-blue-200 flex items-center gap-1 tabular-nums"
              >
                <Eye className="w-3.5 h-3.5 text-sky-300" />
                {spectators.length}/{POOL_MAX_SPECTATORS}
              </span>
              {!isHost && (
                <span
                  data-testid="pool-lobby-mode-badge"
                  className="px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-300/45 text-xs font-bold text-amber-200"
                >
                  {POOL_MODE_LABELS[currentMode]}
                </span>
              )}
              {isSpectator && (
                <span className="px-2 py-1 rounded-lg bg-sky-400/15 border border-sky-300/40 text-[11px] font-semibold text-sky-200 flex items-center gap-1">
                  <Eye className="w-3 h-3" />
                  Spectating
                </span>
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
                    ? 'Connected to live pool room server'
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
                data-testid="pool-online-room-code"
                className="font-mono text-lg font-bold text-amber-300 tracking-widest leading-tight select-all"
              >
                {roomCode}
              </div>
            </div>
            <button
              type="button"
              data-testid="pool-copy-invite-link"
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

        {/* Host-only Mode Selector (Non-hosts see only the read-only badge above) */}
        {isHost && (
          <div className="rounded-2xl bg-[#052654] border border-white/15 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-blue-100/90">
            <div className="inline-flex items-center gap-2 font-semibold">
              <Trophy className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
              <span>Match format</span>
            </div>
            <SlidingPillGroup
              activeKey={currentMode}
              pillClassName="bg-amber-400 shadow-sm"
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#041d42] sm:w-[240px]"
              role="radiogroup"
              ariaLabel="Pool match format"
            >
              {MODE_OPTIONS.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  data-testid={`pool-lobby-mode-${mode}`}
                  aria-checked={currentMode === mode}
                  disabled={!isConnected}
                  onClick={() => onChangeMatchMode(mode)}
                  className={`relative z-10 h-8 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    currentMode === mode
                      ? 'text-slate-950'
                      : 'text-blue-100 hover:bg-white/10'
                  }`}
                >
                  {POOL_MODE_LABELS[mode]}
                </button>
              ))}
            </SlidingPillGroup>
          </div>
        )}

        {/* Team A & Team B */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {renderTeamColumn(0, teamA, capA)}
          {renderTeamColumn(1, teamB, capB)}
        </div>

        {/* Spectators Section */}
        <div
          data-testid="pool-lobby-spectators"
          className="rounded-2xl bg-[#052654]/80 border border-white/15 p-3.5 flex flex-col gap-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-200/85">
              <Eye className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <span>
                Spectators ({spectators.length}/{POOL_MAX_SPECTATORS})
              </span>
            </span>
            {isHost && (
              <span className="text-[11px] text-blue-200/65">Use A / B / Eye to move seats</span>
            )}
          </div>

          {spectators.length === 0 ? (
            <div className="text-xs text-blue-200/60 py-1">
              No spectators yet. Extra visitors joining via the link can watch &amp; chat here.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {spectators.map((sp) => {
                const isSelf = snapshot ? sp.id === snapshot.yourId : false;
                return (
                  <div
                    key={sp.id}
                    data-testid={`pool-lobby-spectator-${sp.id}`}
                    className="rounded-xl bg-[#07346d] border border-white/15 px-3 py-2 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-lg overflow-hidden bg-slate-100 border border-white/70 shrink-0">
                        <PlayerAvatar
                          avatarId={(sp.avatarId ?? (isSelf ? profile?.avatarId : 'explorer')) as UserProfile['avatarId']}
                          imageUrl={renderAvatarUrl(sp)}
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
                          {sp.isHost && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9px] font-extrabold uppercase shrink-0">
                              <Crown className="w-2.5 h-2.5" />
                              Host
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-blue-200/75 flex items-center gap-1 mt-0.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              sp.connected ? 'bg-emerald-400' : 'bg-amber-400'
                            }`}
                          />
                          <span>{sp.connected ? 'Online' : 'Offline'}</span>
                        </div>
                      </div>
                    </div>
                    {renderSeatControls(sp)}
                  </div>
                );
              })}
            </div>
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
        <PoolChatPanel
          open={chatOpen}
          onClose={onToggleChat}
          messages={messages}
          onSend={onSendChat}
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
              data-testid="pool-lobby-start-button"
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
                data-testid="pool-lobby-start-hint"
                className="text-center text-xs font-medium text-amber-200"
              >
                {!teamsReady
                  ? `Need ${capA} on Team A and ${capB} on Team B to start ${currentMode}.`
                  : 'Connecting to room server…'}
              </div>
            )}
          </div>
        ) : (
          <div
            data-testid="pool-lobby-waiting-banner"
            className="w-full rounded-xl bg-[#052654] border border-amber-300/35 px-4 py-3.5 text-center text-sm font-semibold text-amber-200"
          >
            {isSpectator
              ? `Watching lobby · Waiting for ${hostParticipant?.name ?? 'the host'} to start…`
              : `Waiting for ${hostParticipant?.name ?? 'the host'} to start the match…`}
          </div>
        )}
      </div>

      {/* Non-blocking fixed bottom toast */}
      {activeNotice && (
        <div
          key={activeNotice.id}
          data-testid="pool-lobby-notice"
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
