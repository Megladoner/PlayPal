import type { Square } from 'chess.js';
import type { CSSProperties } from 'react';
import { defaultPieces } from 'react-chessboard';

export interface ChessPieceAnimation {
  id: number;
  pieceKey: string;
  from: Square;
  to: Square;
  isCapture?: boolean;
  restoreSquare?: Square;
  isKnight?: boolean;
  rotated?: boolean;
  delayMs?: number;
  durationMs: number;
  arcPct: number;
}

interface ChessJumpOverlayProps {
  animations: ChessPieceAnimation[];
  orientation: 'white' | 'black';
  boardId?: string;
}

function squareToGrid(square: Square, orientation: 'white' | 'black'): { col: number; row: number } {
  const fileIdx = square.charCodeAt(0) - 97;
  const rankIdx = Number(square[1]) - 1;
  if (orientation === 'black') {
    return { col: 7 - fileIdx, row: rankIdx };
  }
  return { col: fileIdx, row: 7 - rankIdx };
}

export function computeJumpTiming(
  from: Square,
  to: Square,
  isKnight: boolean,
): { durationMs: number; arcPct: number } {
  const fileDist = Math.abs(to.charCodeAt(0) - from.charCodeAt(0));
  const rankDist = Math.abs(Number(to[1]) - Number(from[1]));
  const distance = Math.hypot(fileDist, rankDist);

  if (isKnight) {
    return { durationMs: 430, arcPct: 58 };
  }
  return {
    durationMs: Math.round(Math.min(500, Math.max(340, 300 + distance * 32))),
    arcPct: Math.round(Math.min(56, Math.max(30, 24 + distance * 5.2))),
  };
}

export function ChessJumpOverlay({
  animations,
  orientation,
  boardId = 'playpal-chess-board',
}: ChessJumpOverlayProps) {
  if (animations.length === 0) return null;

  // Hide destination pieces via CSS selector instead of re-rendering react-chessboard pieces
  const hideCss = animations
    .map((anim) => `#${boardId}-square-${anim.to} [data-piece]`)
    .join(', ');

  // Smoothly fade in any restored captured piece after the reversing piece lifts off
  const restoreRules = animations
    .filter((anim) => anim.restoreSquare)
    .map(
      (anim) =>
        `#${boardId}-square-${anim.restoreSquare} [data-piece] { animation: chess-restore-fade ${anim.durationMs}ms ease-out both; }`,
    )
    .join(' ');

  return (
    <>
      <style>{`${hideCss} { opacity: 0 !important; } ${restoreRules}`}</style>
      <div
        className="pointer-events-none absolute inset-0 z-30 overflow-visible"
        aria-hidden="true"
      >
        {animations.map((anim) => {
          const PieceSvg = defaultPieces[anim.pieceKey];
          if (!PieceSvg) return null;

          const fromGrid = squareToGrid(anim.from, orientation);
          const toGrid = squareToGrid(anim.to, orientation);
          const dxPct = (toGrid.col - fromGrid.col) * 100;
          const dyPct = (toGrid.row - fromGrid.row) * 100;
          const delayMs = anim.delayMs ?? 0;
          const impactDelayMs = delayMs + Math.round(anim.durationMs * 0.92);

          const outerStyle = {
            left: `${fromGrid.col * 12.5}%`,
            top: `${fromGrid.row * 12.5}%`,
            width: '12.5%',
            height: '12.5%',
            '--jump-dx': `${dxPct}%`,
            '--jump-dy': `${dyPct}%`,
            '--jump-arc': `${-anim.arcPct}%`,
            '--jump-dur': `${anim.durationMs}ms`,
            '--jump-delay': `${delayMs}ms`,
          } as CSSProperties;

          const ringStyle = {
            left: `${toGrid.col * 12.5}%`,
            top: `${toGrid.row * 12.5}%`,
            width: '12.5%',
            height: '12.5%',
            '--ring-delay': `${impactDelayMs}ms`,
          } as CSSProperties;

          return (
            <div key={anim.id}>
              {anim.isCapture && (
                <div
                  className="pointer-events-none absolute flex items-center justify-center"
                  style={ringStyle}
                >
                  <div className="w-[82%] h-[82%] rounded-full border-[3px] border-amber-300/90 chess-capture-ring" />
                </div>
              )}

              <div
                className="pointer-events-none absolute chess-jump-slide"
                style={outerStyle}
              >
                {/* Soft radial-gradient ground shadow (no blur filter for smooth 60fps) */}
                <div
                  className="absolute bottom-[6%] left-[16%] right-[16%] h-[18%] rounded-full chess-jump-shadow"
                  style={{
                    background:
                      'radial-gradient(ellipse at center, rgba(10, 20, 38, 0.42) 0%, rgba(10, 20, 38, 0.14) 55%, rgba(10, 20, 38, 0) 78%)',
                  }}
                />

                {/* Smooth parabolic lift without SVG filter re-rasterization */}
                <div
                  className={`relative w-full h-full chess-jump-arc ${
                    anim.rotated ? 'rotate-180' : ''
                  }`}
                >
                  <PieceSvg square={anim.to} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
