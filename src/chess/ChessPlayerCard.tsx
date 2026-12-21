import type { Color, PieceSymbol } from 'chess.js';
import { Crown, Loader2 } from 'lucide-react';
import { defaultPieces } from 'react-chessboard';
import { PlayerAvatar } from '../components/PlayerAvatar';
import type { UserProfile } from '../profile/profileStore';
import { formatClockMs } from './timeControl';

interface ChessPlayerCardProps {
  color: Color;
  name: string;
  isLocalOwner: boolean;
  isActive: boolean;
  isThinking: boolean;
  isInCheck: boolean;
  isWinner: boolean;
  rotateCard: boolean;
  profile: UserProfile;
  capturedPieces: PieceSymbol[];
  materialAdvantage: number;
  isTimed: boolean;
  remainingMs: number;
  clockActive: boolean;
  isDisconnected?: boolean;
  opponentAvatarId?: string;
  opponentAvatarUrl?: string;
}

export function ChessPlayerCard({
  color,
  name,
  isLocalOwner,
  isActive,
  isThinking,
  isInCheck,
  isWinner,
  rotateCard,
  profile,
  capturedPieces,
  materialAdvantage,
  isTimed,
  remainingMs,
  clockActive,
  isDisconnected = false,
  opponentAvatarId,
  opponentAvatarUrl,
}: ChessPlayerCardProps) {
  const isWhite = color === 'w';
  const kingIcon = defaultPieces[isWhite ? 'wK' : 'bK'];
  const enemyColorPrefix = isWhite ? 'b' : 'w';
  const isLowTime = isTimed && remainingMs <= 10_000;

  return (
    <div
      data-testid={`chess-player-${isWhite ? 'white' : 'black'}`}
      data-rotated={rotateCard ? 'true' : 'false'}
      className={`w-full player-card-frame rounded-2xl px-2.5 py-1.5 sm:px-3 sm:py-2 flex items-center justify-between gap-2 transition-shadow ${
        isActive ? 'player-card-active' : ''
      } ${rotateCard ? 'rotate-180' : ''}`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl overflow-hidden border-2 border-amber-300/75 bg-[#052654] shrink-0 flex items-center justify-center">
          {isLocalOwner ? (
            <PlayerAvatar
              avatarId={profile.avatarId}
              name={name}
              imageUrl={profile.avatarType === 'custom' ? profile.customImageDataUrl : undefined}
            />
          ) : opponentAvatarId || opponentAvatarUrl ? (
            <PlayerAvatar
              avatarId={(opponentAvatarId ?? 'explorer') as UserProfile['avatarId']}
              name={name}
              imageUrl={opponentAvatarUrl}
            />
          ) : (
            kingIcon?.({ svgStyle: { width: '82%', height: '82%' } })
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`inline-block w-2.5 h-2.5 rounded-full border shrink-0 ${
                isWhite
                  ? 'bg-white border-slate-300'
                  : 'bg-slate-900 border-slate-400'
              }`}
              aria-hidden="true"
            />
            <span className="font-display font-bold text-sm text-white leading-tight truncate">
              {name}
            </span>
          </div>

          {/* Captured pieces + material advantage */}
          <div
            data-testid={`chess-captured-${isWhite ? 'white' : 'black'}`}
            className="flex items-center gap-1 min-h-[16px] mt-0.5 overflow-hidden"
          >
            {capturedPieces.length > 0 && (
              <div className="flex items-center -space-x-1 shrink-0" aria-label="Captured pieces">
                {capturedPieces.map((symbol, idx) => {
                  const key = `${enemyColorPrefix}${symbol.toUpperCase()}`;
                  const renderPiece = defaultPieces[key];
                  return (
                    <span
                      key={`${symbol}-${idx}`}
                      className="w-3.5 h-3.5 inline-flex items-center justify-center"
                    >
                      {renderPiece?.({ svgStyle: { width: '100%', height: '100%' } })}
                    </span>
                  );
                })}
              </div>
            )}
            {materialAdvantage > 0 && (
              <span
                data-testid={`chess-advantage-${isWhite ? 'white' : 'black'}`}
                className="text-[11px] font-bold font-mono text-amber-300 tabular-nums leading-none shrink-0"
              >
                +{materialAdvantage}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right side: status badge + clock */}
      <div className="flex items-center gap-1.5 shrink-0">
        {isWinner ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-400 text-slate-950 font-display font-bold text-[11px]">
            <Crown className="w-3 h-3" />
            Win
          </span>
        ) : isDisconnected ? (
          <span
            data-testid={`chess-disconnected-${isWhite ? 'white' : 'black'}`}
            className="inline-flex items-center px-2 py-0.5 rounded-lg bg-amber-500/25 border border-amber-300/70 text-amber-100 font-display font-bold text-[10px]"
          >
            Offline
          </span>
        ) : isThinking ? (
          <span
            data-testid="chess-ai-thinking"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-400 text-slate-950 font-display font-bold text-[11px]"
          >
            <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            Thinking...
          </span>
        ) : isInCheck ? (
          <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-rose-500 text-white font-display font-bold text-[11px]">
            Check!
          </span>
        ) : isActive && !isTimed ? (
          <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-400 text-slate-950 font-display font-bold text-[11px]">
            Turn
          </span>
        ) : null}

        {isTimed && (
          <span
            data-testid={`chess-clock-${isWhite ? 'white' : 'black'}`}
            data-active={clockActive ? 'true' : 'false'}
            className={`min-w-[58px] px-2 py-1 rounded-lg font-mono font-bold text-xs sm:text-sm tabular-nums text-center border transition-colors ${
              clockActive
                ? isLowTime
                  ? 'bg-rose-600 text-white border-rose-200 animate-pulse'
                  : 'bg-amber-400 text-slate-950 border-amber-100'
                : isLowTime
                  ? 'bg-rose-950/90 text-rose-200 border-rose-400/70'
                  : 'bg-[#052654] text-blue-100 border-white/20'
            }`}
          >
            {formatClockMs(remainingMs)}
          </span>
        )}
      </div>
    </div>
  );
}
