import {
  ARROW_CELLS,
  BASE_SLOTS,
  COLOR_THEME,
  getStackLayout,
  getTokenBoardPosition,
  HOME_STRETCH,
  MAX_PROGRESS,
  OUTER_TRACK,
  STAR_OUTER_INDICES,
  START_INDEX,
} from '../game/boardGeometry';
import type { PlayerColor, TokenState } from '../game/types';

interface LudoBoardProps {
  tokens: TokenState[];
  movableTokenIds: string[];
  activeColor?: PlayerColor;
  onTokenClick: (tokenId: string) => void;
  captureShake?: boolean;
  /** Optional transient burst coord in 0..15 grid units for capture / home feedback */
  burstEffect?: { x: number; y: number; color: string; id: number } | null;
  /** Token currently executing a square-to-square hop arc */
  hoppingTokenId?: string | null;
  /** Incremented each square stepped so the jump keyframe restarts cleanly */
  hopTick?: number;
  /** When false, renders pins as static spans so the board can sit inside clickable cards */
  interactive?: boolean;
}

const CELL_STROKE = '#64748b';
const GRID_UNIT = 100 / 15; // percentage per cell

function BoardStar({ cx, cy }: { cx: number; cy: number }) {
  // Clean crisp outlined 5-point star centered at (cx, cy) matching the reference screenshot
  const outer = 0.37;
  const inner = 0.16;
  const points: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const px = cx + r * Math.cos(angle);
    const py = cy + r * Math.sin(angle);
    points.push(`${px.toFixed(3)},${py.toFixed(3)}`);
  }
  return (
    <polygon
      points={points.join(' ')}
      fill="rgba(255,255,255,0.9)"
      stroke="#64748b"
      strokeWidth="0.065"
      strokeLinejoin="round"
    />
  );
}

function EntryArrow({
  col,
  row,
  dir,
  color,
}: {
  col: number;
  row: number;
  dir: 'right' | 'down' | 'left' | 'up';
  color: PlayerColor;
}) {
  const cx = col + 0.5;
  const cy = row + 0.5;
  const deg = dir === 'right' ? 0 : dir === 'down' ? 90 : dir === 'left' ? 180 : 270;
  return (
    <g transform={`translate(${cx} ${cy}) rotate(${deg})`}>
      <line x1="-0.28" y1="0" x2="0.24" y2="0" stroke={COLOR_THEME[color].primary} strokeWidth="0.08" strokeLinecap="round" />
      <polyline
        points="0.06,-0.18 0.26,0 0.06,0.18"
        fill="none"
        stroke={COLOR_THEME[color].primary}
        strokeWidth="0.08"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

function TokenPin({
  token,
  isMovable,
  isActiveColor,
  isHopping,
  hopTick,
  interactive,
  onClick,
  zIndex,
  styleLeft,
  styleTop,
  scale,
}: {
  token: TokenState;
  isMovable: boolean;
  isActiveColor: boolean;
  isHopping: boolean;
  hopTick: number;
  interactive: boolean;
  onClick: () => void;
  zIndex: number;
  styleLeft: string;
  styleTop: string;
  scale: number;
}) {
  const theme = COLOR_THEME[token.color];
  const label = `${theme.label} pin ${token.index + 1}${
    token.progress === -1 ? ' in base' : token.progress === MAX_PROGRESS ? ' at home' : ` on step ${token.progress}`
  }${isMovable ? ', movable' : ''}`;

  const className = `absolute flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-300 ${
    isMovable ? 'cursor-pointer' : 'cursor-default pointer-events-none'
  }`;
  const pinStyle = {
    left: styleLeft,
    top: styleTop,
    width: `${GRID_UNIT * 1.15}%`,
    height: `${GRID_UNIT * 1.15}%`,
    transform: `translate(-50%, -50%) scale(${scale})`,
    transition: 'left 205ms cubic-bezier(0.32, 0.05, 0.25, 1), top 205ms cubic-bezier(0.32, 0.05, 0.25, 1), transform 180ms ease-out',
    zIndex: isHopping ? 70 : isMovable ? zIndex + 40 : zIndex + (isActiveColor ? 10 : 0),
  };

  const innerContent = (
    <>
      {/* Pulsing target ring for movable pins */}
      {isMovable && (
        <span
          className="absolute inset-[-12%] rounded-full border-[3px] border-yellow-300 token-pulse-ring pointer-events-none"
          style={{
            boxShadow: '0 0 12px rgba(250, 204, 21, 0.85)',
          }}
        />
      )}

      {/* Ground ring stays on the square and shrinks while pin jumps into the air */}
      <span
        key={isHopping ? `shadow-${hopTick}` : 'shadow-rest'}
        className={`absolute inset-0 pointer-events-none ${isHopping ? 'token-shadow-hop' : ''}`}
        style={{ transformOrigin: '50% 83%' }}
      >
        <svg viewBox="0 0 44 50" className="w-full h-full overflow-visible">
          <ellipse
            cx="22"
            cy="41.5"
            rx="12.5"
            ry="6.5"
            fill={isHopping ? 'rgba(15,23,42,0.28)' : 'rgba(255,255,255,0.2)'}
            stroke={theme.dark}
            strokeWidth="3.2"
          />
          <ellipse cx="22" cy="41.5" rx="7.5" ry="3.5" fill={theme.primary} opacity="0.7" />
        </svg>
      </span>

      {/* Metallic teardrop pin body hops in a parabolic arc on every step */}
      <span
        key={isHopping ? `hop-${hopTick}` : 'pin-rest'}
        className={`relative w-full h-full flex items-center justify-center ${
          isHopping ? 'token-hop-arc' : isMovable ? 'token-ready-bob' : ''
        }`}
        style={{ transformOrigin: '50% 84%' }}
      >
        <svg viewBox="0 0 44 50" className="w-full h-full overflow-visible drop-shadow-[0_3px_2.5px_rgba(15,23,42,0.45)]">
          {/* Metallic outer teardrop shell */}
          <path
            d="M22 42 C18 35, 7 25.5, 7 16.5 C7 8.2 13.7 1.5 22 1.5 C30.3 1.5 37 8.2 37 16.5 C37 25.5 26 35 22 42 Z"
            fill="url(#pin-metal)"
            stroke="#1e293b"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          {/* Colored inner dome */}
          <circle cx="22" cy="16.5" r="9.4" fill={theme.primary} stroke="#0f172a" strokeWidth="1.4" />
          {/* Glossy specular highlight */}
          <ellipse cx="18.6" cy="12.6" rx="3.4" ry="2.2" transform="rotate(-24 18.6 12.6)" fill="rgba(255,255,255,0.62)" />
        </svg>
      </span>
    </>
  );

  if (!interactive) {
    return (
      <span
        aria-hidden="true"
        data-testid={`token-${token.id}`}
        data-progress={token.progress}
        className={className}
        style={pinStyle}
      >
        {innerContent}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.currentTarget.blur();
        if (isMovable) {
          onClick();
        }
      }}
      aria-label={label}
      data-testid={`token-${token.id}`}
      data-progress={token.progress}
      data-movable={isMovable ? 'true' : 'false'}
      data-hopping={isHopping ? 'true' : 'false'}
      tabIndex={isMovable ? 0 : -1}
      disabled={!isMovable}
      className={className}
      style={pinStyle}
    >
      {innerContent}
    </button>
  );
}

export function LudoBoard({
  tokens,
  movableTokenIds,
  activeColor,
  onTokenClick,
  captureShake = false,
  burstEffect = null,
  hoppingTokenId = null,
  hopTick = 0,
  interactive = true,
}: LudoBoardProps) {
  // Group overlapping tokens by rounded grid coordinate so stacked pins offset cleanly
  const grouped = new Map<string, TokenState[]>();
  for (const token of tokens) {
    const pos = getTokenBoardPosition(token.color, token.index, token.progress);
    const key = `${pos.x.toFixed(2)},${pos.y.toFixed(2)}`;
    const list = grouped.get(key) ?? [];
    list.push(token);
    grouped.set(key, list);
  }

  return (
    <div
      data-testid="ludo-board"
      className={`relative z-0 isolate aspect-square w-full select-none rounded-md overflow-visible bg-white shadow-[0_14px_40px_rgba(4,20,52,0.55)] ring-4 ring-white/90 ${
        captureShake ? 'board-capture-shake' : ''
      }`}
    >
      {/* Shared SVG gradient definition for metallic pins */}
      <svg className="absolute w-0 h-0" aria-hidden="true">
        <defs>
          <linearGradient id="pin-metal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="45%" stopColor="#e2e8f0" />
            <stop offset="100%" stopColor="#94a3b8" />
          </linearGradient>
        </defs>
      </svg>

      {/* Crisp 15×15 Vector Classic Ludo Board matching the screenshot */}
      <svg
        viewBox="0 0 15 15"
        className="w-full h-full block rounded-[4px]"
        role="img"
        aria-label="Ludo game board"
      >
        {/* Crisp white canvas */}
        <rect x="0" y="0" width="15" height="15" fill="#ffffff" />

        {/* Outer Track Cells */}
        {OUTER_TRACK.map((cell, idx) => {
          let fill = '#ffffff';
          if (idx === START_INDEX.blue) fill = COLOR_THEME.blue.primary;
          else if (idx === START_INDEX.red) fill = COLOR_THEME.red.primary;
          else if (idx === START_INDEX.green) fill = COLOR_THEME.green.primary;
          else if (idx === START_INDEX.yellow) fill = COLOR_THEME.yellow.primary;
          return (
            <rect
              key={`outer-${idx}`}
              x={cell.col}
              y={cell.row}
              width="1"
              height="1"
              fill={fill}
              stroke={CELL_STROKE}
              strokeWidth="0.045"
            />
          );
        })}

        {/* Home Stretch Colored Columns */}
        {(['blue', 'red', 'green', 'yellow'] as PlayerColor[]).map((color) =>
          HOME_STRETCH[color].map((cell, idx) => (
            <rect
              key={`home-${color}-${idx}`}
              x={cell.col}
              y={cell.row}
              width="1"
              height="1"
              fill={COLOR_THEME[color].primary}
              stroke={CELL_STROKE}
              strokeWidth="0.045"
            />
          )),
        )}

        {/* Safe Star Icons on the 4 Star Cells */}
        {Array.from(STAR_OUTER_INDICES).map((idx) => {
          const cell = OUTER_TRACK[idx];
          return <BoardStar key={`star-${idx}`} cx={cell.col + 0.5} cy={cell.row + 0.5} />;
        })}

        {/* Entry Arrows pointing into each color's home column */}
        {ARROW_CELLS.map((arrow) => (
          <EntryArrow key={`arrow-${arrow.color}`} {...arrow} />
        ))}

        {/* 4 Corner Quadrants (6×6 outer color + 4×4 crisp white inner square + 4 colored circular slots) */}
        {/* Blue Top-Left */}
        <g>
          <rect x="0" y="0" width="6" height="6" fill={COLOR_THEME.blue.primary} />
          <rect x="1" y="1" width="4" height="4" fill="#ffffff" />
          {BASE_SLOTS.blue.map((slot, i) => (
            <circle key={`slot-blue-${i}`} cx={slot.x} cy={slot.y} r="0.54" fill={COLOR_THEME.blue.primary} />
          ))}
        </g>

        {/* Red Top-Right */}
        <g>
          <rect x="9" y="0" width="6" height="6" fill={COLOR_THEME.red.primary} />
          <rect x="10" y="1" width="4" height="4" fill="#ffffff" />
          {BASE_SLOTS.red.map((slot, i) => (
            <circle key={`slot-red-${i}`} cx={slot.x} cy={slot.y} r="0.54" fill={COLOR_THEME.red.primary} />
          ))}
        </g>

        {/* Yellow Bottom-Left */}
        <g>
          <rect x="0" y="9" width="6" height="6" fill={COLOR_THEME.yellow.primary} />
          <rect x="1" y="10" width="4" height="4" fill="#ffffff" />
          {BASE_SLOTS.yellow.map((slot, i) => (
            <circle key={`slot-yellow-${i}`} cx={slot.x} cy={slot.y} r="0.54" fill={COLOR_THEME.yellow.primary} />
          ))}
        </g>

        {/* Green Bottom-Right */}
        <g>
          <rect x="9" y="9" width="6" height="6" fill={COLOR_THEME.green.primary} />
          <rect x="10" y="10" width="4" height="4" fill="#ffffff" />
          {BASE_SLOTS.green.map((slot, i) => (
            <circle key={`slot-green-${i}`} cx={slot.x} cy={slot.y} r="0.54" fill={COLOR_THEME.green.primary} />
          ))}
        </g>

        {/* Center 3×3 Home Goal Triangles */}
        <g>
          <polygon points="6,6 9,6 7.5,7.5" fill={COLOR_THEME.red.primary} stroke={CELL_STROKE} strokeWidth="0.03" />
          <polygon points="9,6 9,9 7.5,7.5" fill={COLOR_THEME.green.primary} stroke={CELL_STROKE} strokeWidth="0.03" />
          <polygon points="9,9 6,9 7.5,7.5" fill={COLOR_THEME.yellow.primary} stroke={CELL_STROKE} strokeWidth="0.03" />
          <polygon points="6,9 6,6 7.5,7.5" fill={COLOR_THEME.blue.primary} stroke={CELL_STROKE} strokeWidth="0.03" />
        </g>
      </svg>

      {/* Capture / Home arrival one-shot burst ring */}
      {burstEffect && (
        <span
          key={burstEffect.id}
          className="absolute pointer-events-none rounded-full border-4 burst-ring-once"
          style={{
            left: `${burstEffect.x * GRID_UNIT}%`,
            top: `${burstEffect.y * GRID_UNIT}%`,
            width: `${GRID_UNIT * 1.9}%`,
            height: `${GRID_UNIT * 1.9}%`,
            borderColor: burstEffect.color,
            zIndex: 35,
          }}
        />
      )}

      {/* Tokens Layer */}
      {tokens.map((token) => {
        const pos = getTokenBoardPosition(token.color, token.index, token.progress);
        const key = `${pos.x.toFixed(2)},${pos.y.toFixed(2)}`;
        const group = grouped.get(key) ?? [token];
        const idxInGroup = group.findIndex((t) => t.id === token.id);
        const stack = getStackLayout(group.length, idxInGroup);
        const isMovable = movableTokenIds.includes(token.id);
        const leftPct = (pos.x + stack.dx) * GRID_UNIT;
        const topPct = (pos.y + stack.dy - 0.14) * GRID_UNIT; // lift pin slightly so tip lands on cell center

        return (
          <TokenPin
            key={token.id}
            token={token}
            isMovable={isMovable}
            isActiveColor={token.color === activeColor}
            isHopping={hoppingTokenId === token.id}
            hopTick={hopTick}
            interactive={interactive}
            onClick={() => onTokenClick(token.id)}
            zIndex={10 + idxInGroup}
            styleLeft={`${leftPct}%`}
            styleTop={`${topPct}%`}
            scale={token.progress === MAX_PROGRESS ? 0.64 : stack.scale}
          />
        );
      })}
    </div>
  );
}
