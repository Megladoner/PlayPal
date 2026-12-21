import type { Square } from 'chess.js';
import { Check, Star, ThumbsUp } from 'lucide-react';
import type { CSSProperties } from 'react';
import { LABEL_META, type MoveLabel } from './reviewAnalysis';

interface MoveQualityBadgeIconProps {
  label: MoveLabel;
  size?: 'xs' | 'sm' | 'board';
}

export function MoveQualityBadgeIcon({
  label,
  size = 'board',
}: MoveQualityBadgeIconProps) {
  const meta = LABEL_META[label];

  const sizeClass =
    size === 'xs'
      ? 'w-3.5 h-3.5 border text-[7.5px]'
      : size === 'sm'
        ? 'w-4 h-4 border text-[8.5px]'
        : 'w-full h-full border-[1.5px] sm:border-2 text-[9px] sm:text-[11px] shadow-[0_2px_6px_rgba(0,0,0,0.45)]';

  const iconClass =
    size === 'xs'
      ? 'w-2 h-2'
      : size === 'sm'
        ? 'w-2.5 h-2.5'
        : 'w-[58%] h-[58%]';

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full border-white/95 font-display font-extrabold leading-none tracking-tighter select-none shrink-0 ${sizeClass} ${meta.iconColorClass}`}
      style={{ backgroundColor: meta.colorHex }}
      aria-label={label}
      title={label}
    >
      {label === 'Best' && <Star className={iconClass} fill="currentColor" strokeWidth={1.6} />}
      {label === 'Excellent' && (
        <ThumbsUp className={iconClass} strokeWidth={2.5} />
      )}
      {label === 'Good' && <Check className={iconClass} strokeWidth={3.2} />}
      {label === 'Inaccuracy' && <span>?!</span>}
      {label === 'Mistake' && <span>?</span>}
      {label === 'Blunder' && <span>??</span>}
    </span>
  );
}

interface ReviewMoveBadgeOverlayProps {
  ply: number;
  square: Square;
  label: MoveLabel;
  orientation: 'white' | 'black';
  delayMs?: number;
}

function squareToGrid(square: Square, orientation: 'white' | 'black'): { col: number; row: number } {
  const fileIdx = square.charCodeAt(0) - 97;
  const rankIdx = Number(square[1]) - 1;
  if (orientation === 'black') {
    return { col: 7 - fileIdx, row: rankIdx };
  }
  return { col: fileIdx, row: 7 - rankIdx };
}

export function ReviewMoveBadgeOverlay({
  ply,
  square,
  label,
  orientation,
  delayMs = 0,
}: ReviewMoveBadgeOverlayProps) {
  const { col, row } = squareToGrid(square, orientation);

  // Tuck slightly inward on top rank / right file so the badge never clips past the board border
  const topOffset = row === 0 ? '2%' : '-14%';
  const rightOffset = col === 7 ? '2%' : '-14%';

  return (
    <div
      className="pointer-events-none absolute inset-0 z-40"
      aria-hidden="true"
    >
      <div
        className="pointer-events-none absolute"
        style={{
          left: `${col * 12.5}%`,
          top: `${row * 12.5}%`,
          width: '12.5%',
          height: '12.5%',
        }}
      >
        <div
          key={`${ply}-${square}-${label}`}
          data-testid="review-board-badge"
          data-label={label}
          data-square={square}
          className="absolute w-[44%] h-[44%] min-w-[18px] min-h-[18px] max-w-[30px] max-h-[30px] chess-badge-pop"
          style={
            {
              top: topOffset,
              right: rightOffset,
              '--badge-delay': `${delayMs}ms`,
            } as CSSProperties
          }
        >
          <MoveQualityBadgeIcon label={label} size="board" />
        </div>
      </div>
    </div>
  );
}
