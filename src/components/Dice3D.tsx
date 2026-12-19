import type { CSSProperties } from 'react';
import { COLOR_THEME } from '../game/boardGeometry';
import type { PlayerColor } from '../game/types';

interface Dice3DProps {
  value: number;
  rolling: boolean;
  canRoll: boolean;
  color: PlayerColor;
  rollTrigger: number;
  onRoll: () => void;
  ariaLabel: string;
  size?: 'sm' | 'md' | 'lg';
}

const PIP_LAYOUTS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/**
 * Target cube rotation so the rolled face points straight toward the viewer.
 */
const FACE_ROTATIONS: Record<number, { rx: number; ry: number }> = {
  1: { rx: 0, ry: 0 },
  2: { rx: 0, ry: -90 },
  3: { rx: -90, ry: 0 },
  4: { rx: 90, ry: 0 },
  5: { rx: 0, ry: 90 },
  6: { rx: 0, ry: 180 },
};

function DiceFace({ face, transform }: { face: number; transform: string }) {
  const pips = PIP_LAYOUTS[face] ?? PIP_LAYOUTS[1];
  return (
    <div className="dice-face" style={{ transform }}>
      {Array.from({ length: 9 }).map((_, idx) => {
        const active = pips.includes(idx);
        return (
          <div key={idx} className="w-full h-full flex items-center justify-center">
            {active && <span className="dice-pip" />}
          </div>
        );
      })}
    </div>
  );
}

export function Dice3D({
  value,
  rolling,
  canRoll,
  color,
  rollTrigger,
  onRoll,
  ariaLabel,
  size = 'md',
}: Dice3DProps) {
  const theme = COLOR_THEME[color];
  const clamped = Math.min(6, Math.max(1, value || 1));
  const target = FACE_ROTATIONS[clamped];

  // Cube half-depth matches rendered face width so all 6 faces form a seamless solid die
  const sizeClass =
    size === 'sm'
      ? 'w-11 h-11'
      : size === 'lg'
        ? 'w-16 h-16'
        : 'w-12 h-12 sm:w-14 sm:h-14';
  const cubeSizePx = size === 'sm' ? 30 : size === 'lg' ? 44 : 36;
  const half = cubeSizePx / 2;

  const cubeStyle = {
    width: `${cubeSizePx}px`,
    height: `${cubeSizePx}px`,
    '--target-rx': `${target.rx + 720}deg`,
    '--target-ry': `${target.ry + 720}deg`,
    transform: rolling ? undefined : `rotateX(${target.rx}deg) rotateY(${target.ry}deg)`,
  } as CSSProperties;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.currentTarget.blur();
        if (canRoll && !rolling) {
          onRoll();
        }
      }}
      disabled={!canRoll && !rolling}
      aria-label={ariaLabel}
      data-testid={`dice-${color}`}
      data-value={clamped}
      data-rolling={rolling ? 'true' : 'false'}
      className={`relative shrink-0 rounded-xl flex items-center justify-center transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-300 ${sizeClass} ${
        canRoll && !rolling
          ? 'cursor-pointer hover:scale-105 active:scale-95 dice-ready-ring'
          : 'cursor-default'
      }`}
      style={{
        background: `linear-gradient(145deg, ${theme.light}33 0%, ${theme.primary} 55%, ${theme.dark} 100%)`,
        border: `2px solid ${canRoll ? '#fde047' : 'rgba(255,255,255,0.45)'}`,
        boxShadow: canRoll
          ? 'inset 0 1px 0 rgba(255,255,255,0.55), 0 6px 14px rgba(0,0,0,0.35)'
          : 'inset 0 1px 0 rgba(255,255,255,0.35), 0 3px 8px rgba(0,0,0,0.28)',
      }}
    >
      <div className="dice-scene" style={{ width: `${cubeSizePx}px`, height: `${cubeSizePx}px` }}>
        {rolling ? (
          <div
            key={`roll-${rollTrigger}`}
            className="dice-cube dice-cube-rolling"
            style={cubeStyle}
          >
            <DiceFace face={1} transform={`translateZ(${half}px)`} />
            <DiceFace face={2} transform={`rotateY(90deg) translateZ(${half}px)`} />
            <DiceFace face={3} transform={`rotateX(90deg) translateZ(${half}px)`} />
            <DiceFace face={4} transform={`rotateX(-90deg) translateZ(${half}px)`} />
            <DiceFace face={5} transform={`rotateY(-90deg) translateZ(${half}px)`} />
            <DiceFace face={6} transform={`rotateY(180deg) translateZ(${half}px)`} />
          </div>
        ) : (
          <div className="relative w-full h-full">
            <DiceFace face={clamped} transform="none" />
          </div>
        )}
      </div>
    </button>
  );
}
