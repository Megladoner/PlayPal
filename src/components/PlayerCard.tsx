import { Bot, Crown, Globe2 } from 'lucide-react';
import { COLOR_THEME } from '../game/boardGeometry';
import type { PlayerConfig } from '../game/types';
import { Dice3D } from './Dice3D';
import { PlayerAvatar } from './PlayerAvatar';

interface PlayerCardProps {
  player: PlayerConfig;
  side: 'left' | 'right';
  isActive: boolean;
  isRolling: boolean;
  canRoll: boolean;
  diceValue: number;
  rollTrigger: number;
  finishedCount: number;
  rank?: number;
  speechText?: string | null;
  onRoll: () => void;
  compact?: boolean;
  isLocalOwner?: boolean;
}

export function PlayerCard({
  player,
  side,
  isActive,
  isRolling,
  canRoll,
  diceValue,
  rollTrigger,
  finishedCount,
  rank,
  speechText,
  onRoll,
  compact = false,
  isLocalOwner = true,
}: PlayerCardProps) {
  const theme = COLOR_THEME[player.color];
  const isRight = side === 'right';

  const avatarBlock = (
    <div
      className={`relative shrink-0 rounded-lg overflow-hidden bg-slate-100 border-2 ${
        compact ? 'w-11 h-11' : 'w-14 h-14 xl:w-[68px] xl:h-[68px]'
      }`}
      style={{
        borderColor: isActive ? '#4ade80' : theme.primary,
        boxShadow: isActive ? '0 0 10px rgba(74,222,128,0.6)' : 'none',
      }}
    >
      <PlayerAvatar
        avatarId={player.avatarId}
        imageUrl={player.avatarUrl}
        name={player.name}
      />
      {rank !== undefined && (
        <span className="absolute inset-0 bg-slate-950/65 flex flex-col items-center justify-center text-yellow-300 font-display font-bold text-xs">
          <Crown className="w-4 h-4" />
          #{rank}
        </span>
      )}
    </div>
  );

  const diceBlock = (
    <div
      className={`shrink-0 rounded-xl flex items-center justify-center ${
        compact ? 'p-1' : 'p-1.5 lg:p-2'
      }`}
      style={{
        background: isActive ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.1)',
        border: isActive ? '1.5px solid rgba(253,224,71,0.7)' : '1px solid rgba(255,255,255,0.22)',
      }}
    >
      <Dice3D
        value={diceValue}
        rolling={isRolling}
        canRoll={canRoll}
        color={player.color}
        rollTrigger={rollTrigger}
        onRoll={onRoll}
        size={compact ? 'sm' : 'md'}
        ariaLabel={
          canRoll
            ? `Roll dice for ${player.name}`
            : `${player.name} dice showing ${diceValue}`
        }
      />
    </div>
  );

  return (
    <div
      data-testid={`player-card-${player.color}`}
      data-active={isActive ? 'true' : 'false'}
      className={`relative w-full ${compact ? 'max-w-[200px]' : 'max-w-[250px]'}`}
    >
      {/* Floating white chat bubble matching screenshot */}
      {speechText && (
        <div
          className={`absolute z-30 chat-bubble-pop max-w-[180px] rounded-2xl bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 shadow-[0_6px_16px_rgba(0,0,0,0.3)] border border-slate-200 ${
            compact ? '-top-9' : '-top-10'
          } ${isRight ? 'right-1' : 'left-1'}`}
          role="status"
          aria-live="polite"
        >
          <span className="line-clamp-1">{speechText}</span>
          <span
            className={`absolute -bottom-1.5 w-3 h-3 rotate-45 bg-white border-r border-b border-slate-200 ${
              isRight ? 'right-5' : 'left-5'
            }`}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Progress header row above card (desktop only) */}
      {!compact && (
        <div className={`flex items-center gap-1.5 mb-1 px-1 text-xs font-medium text-white/85 tabular-nums ${isRight ? 'justify-end' : 'justify-start'}`}>
          <span>{finishedCount}/4 home</span>
        </div>
      )}

      <div
        className={`player-card-frame rounded-2xl transition-all duration-200 ${
          isActive ? 'player-card-active' : ''
        } ${compact ? 'p-2' : 'p-2.5 lg:p-3'}`}
      >
        {/* Top strip: Player role/region + color marker */}
        <div className={`flex items-center justify-between gap-2 mb-1.5 ${isRight ? 'flex-row-reverse' : ''}`}>
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/70"
              style={{ backgroundColor: theme.primary }}
              aria-hidden="true"
            />
            <span className={`font-display font-semibold text-white truncate ${compact ? 'text-xs' : 'text-sm'}`}>
              {player.name}
            </span>
          </div>
          <span className="flex items-center gap-1 text-[10px] font-medium text-blue-100/90 shrink-0">
            {!player.isBot && player.aiTakeover ? (
              <span
                data-testid={`player-ai-takeover-${player.color}`}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/25 border border-emerald-300/60 text-[10px] font-bold text-emerald-100"
              >
                <Bot className="w-3 h-3 text-emerald-300" />
                AI
              </span>
            ) : !player.isBot && player.connected === false ? (
              <span
                data-testid={`player-away-${player.color}`}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/25 border border-amber-300/55 text-[10px] font-bold text-amber-200"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-300" aria-hidden="true" />
                Away
              </span>
            ) : (
              <>
                {player.isBot ? (
                  <Bot className="w-3 h-3 text-amber-300" />
                ) : player.isHost ? (
                  <Crown className="w-3 h-3 text-amber-300" />
                ) : (
                  <Globe2 className="w-3 h-3 text-sky-300" />
                )}
                {!compact && <span>{player.isBot ? 'AI' : player.regionLabel}</span>}
              </>
            )}
          </span>
        </div>

        {/* Main inner row: Avatar + Dice Box (mirrored for left/right symmetry) */}
        <div className={`flex items-center justify-between gap-2 ${isRight ? 'flex-row-reverse' : ''}`}>
          {avatarBlock}
          {diceBlock}
        </div>

        {/* Bottom 4 home-progress pips + level / turn state */}
        <div className={`flex items-center justify-between gap-2 mt-2 ${isRight ? 'flex-row-reverse' : ''}`}>
          <div className="flex items-center gap-1" aria-label={`${finishedCount} of 4 pins finished`}>
            {[0, 1, 2, 3].map((slot) => {
              const filled = slot < finishedCount;
              return (
                <span
                  key={slot}
                  className="w-2.5 h-2.5 rounded-full border transition-colors"
                  style={{
                    backgroundColor: filled ? '#4ade80' : 'rgba(15, 23, 42, 0.45)',
                    borderColor: filled ? '#dcfce7' : 'rgba(148, 163, 184, 0.45)',
                  }}
                />
              );
            })}
          </div>
          <span className="text-[11px] font-semibold text-amber-200 tabular-nums whitespace-nowrap">
            {canRoll
              ? 'Roll!'
              : isActive
                ? player.aiTakeover
                  ? 'AI Playing…'
                  : player.isBot || !isLocalOwner
                    ? 'Playing…'
                    : 'Your move'
                : `Lvl ${player.level}`}
          </span>
        </div>
      </div>
    </div>
  );
}
