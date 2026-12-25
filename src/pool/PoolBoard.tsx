import { Crosshair, Hand } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  canPlaceCueBall,
  clampCueBallPosition,
  computeAimGuide,
  getBallById,
  RACK_CORNER_GAP,
  RACK_SIDE_GAP,
} from './poolPhysics';
import { isLegalFirstContact } from './poolRules';
import { getPoolTheme, type PoolThemeDefinition } from './poolThemes';
import {
  BALL_RADIUS,
  CUE_BALL_ID,
  EIGHT_BALL_ID,
  FOOT_SPOT_X,
  FOOT_SPOT_Y,
  HEAD_STRING_X,
  MIN_SHOT_POWER,
  PLAY_CENTER_X,
  PLAY_CENTER_Y,
  PLAY_H,
  PLAY_MAX_X,
  PLAY_MAX_Y,
  PLAY_MIN_X,
  PLAY_MIN_Y,
  PLAY_W,
  POOL_BALL_COLORS,
  POOL_POCKETS,
  RAIL_THICKNESS,
  TABLE_H,
  TABLE_W,
  type PoolBall,
  type PoolBallGroup,
  type PoolBallInHandMode,
  type PoolPocketingAnimation,
  type PoolThemeId,
  type PoolTurnPhase,
} from './poolTypes';

interface BallVisualState {
  prevX: number;
  prevY: number;
  rollAngle: number;
  stripePhase: number;
  dotAngle: number;
  dotDist: number;
}

interface PoolBoardProps {
  balls: ReadonlyArray<PoolBall>;
  pocketingAnims: ReadonlyArray<PoolPocketingAnimation>;
  turnPhase: PoolTurnPhase;
  isBreakShot: boolean;
  ballInHand: PoolBallInHandMode;
  currentGroup: PoolBallGroup | null;
  themeId: PoolThemeId;
  aimAngle: number;
  renderVersion: number;
  disabled?: boolean;
  externalCuePower?: number | null;
  showGuideWhenDisabled?: boolean;
  externalStrike?: { id: number; angle: number; power: number } | null;
  statusHint?: string;
  hidePowerBar?: boolean;
  onAimChange: (angle: number) => void;
  onPlaceCueBall: (x: number, y: number) => void;
  onShoot: (angle: number, power: number) => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: string,
  stroke: string,
): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

/**
 * Deterministic PRNG for subtle cloth texture speckles (avoids flicker across re-renders).
 */
function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildTableCanvas(theme: PoolThemeDefinition, scale: number): HTMLCanvasElement {
  const off = document.createElement('canvas');
  const dpr = Math.max(1, Math.min(2.5, scale));
  off.width = Math.round(TABLE_W * dpr);
  off.height = Math.round(TABLE_H * dpr);
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  ctx.scale(dpr, dpr);

  // Outer hardwood frame
  const woodGrad = ctx.createLinearGradient(0, 0, TABLE_W, TABLE_H);
  woodGrad.addColorStop(0, theme.railStart);
  woodGrad.addColorStop(0.5, theme.railMid);
  woodGrad.addColorStop(1, theme.railEnd);
  drawRoundedRect(ctx, 2, 2, TABLE_W - 4, TABLE_H - 4, 28);
  ctx.fillStyle = woodGrad;
  ctx.fill();

  // Subtle wood grain streaks on rails
  ctx.save();
  drawRoundedRect(ctx, 2, 2, TABLE_W - 4, TABLE_H - 4, 28);
  ctx.clip();
  const rng = seededRandom(4207);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 42; i += 1) {
    const y = (i / 42) * TABLE_H;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      TABLE_W * 0.33,
      y + (rng() - 0.5) * 14,
      TABLE_W * 0.66,
      y + (rng() - 0.5) * 14,
      TABLE_W,
      y + (rng() - 0.5) * 8,
    );
    ctx.stroke();
  }
  ctx.restore();

  // Outer specular bevel highlight
  drawRoundedRect(ctx, 3, 3, TABLE_W - 6, TABLE_H - 6, 27);
  ctx.strokeStyle = theme.railBevel;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Inner dark shadow groove surrounding cushions
  drawRoundedRect(ctx, PLAY_MIN_X - 18, PLAY_MIN_Y - 18, PLAY_W + 36, PLAY_H + 36, 12);
  ctx.fillStyle = theme.pocketCupRim;
  ctx.fill();

  // Metallic corner & side rail plates
  const plateGrad = ctx.createLinearGradient(0, 0, 64, 64);
  plateGrad.addColorStop(0, theme.cornerPlateHi);
  plateGrad.addColorStop(0.5, theme.cornerPlateMid);
  plateGrad.addColorStop(1, theme.cornerPlateDark);

  const drawCornerPlate = (ox: number, oy: number, sx: number, sy: number) => {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sx, sy);
    ctx.beginPath();
    ctx.moveTo(28, 2);
    ctx.lineTo(74, 2);
    ctx.lineTo(74, 17);
    ctx.lineTo(30, 17);
    ctx.quadraticCurveTo(17, 17, 17, 30);
    ctx.lineTo(17, 74);
    ctx.lineTo(2, 74);
    ctx.lineTo(2, 28);
    ctx.quadraticCurveTo(2, 2, 28, 2);
    ctx.closePath();
    ctx.fillStyle = plateGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  };
  drawCornerPlate(0, 0, 1, 1);
  drawCornerPlate(TABLE_W, 0, -1, 1);
  drawCornerPlate(0, TABLE_H, 1, -1);
  drawCornerPlate(TABLE_W, TABLE_H, -1, -1);

  const drawSidePlate = (cy: number, flip: number) => {
    ctx.save();
    ctx.translate(PLAY_CENTER_X, cy);
    ctx.scale(1, flip);
    drawRoundedRect(ctx, -36, 0, 72, 16, 5);
    ctx.fillStyle = plateGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  };
  drawSidePlate(2, 1);
  drawSidePlate(TABLE_H - 2, -1);

  // Main felt playfield (slightly oversized under cushions for seamless pocket openings)
  const feltPad = 17;
  drawRoundedRect(
    ctx,
    PLAY_MIN_X - feltPad,
    PLAY_MIN_Y - feltPad,
    PLAY_W + feltPad * 2,
    PLAY_H + feltPad * 2,
    10,
  );
  const feltGrad = ctx.createRadialGradient(
    PLAY_CENTER_X,
    PLAY_CENTER_Y,
    24,
    PLAY_CENTER_X,
    PLAY_CENTER_Y,
    PLAY_W * 0.62,
  );
  feltGrad.addColorStop(0, theme.feltCenter);
  feltGrad.addColorStop(0.65, theme.feltMid);
  feltGrad.addColorStop(1, theme.feltEdge);
  ctx.fillStyle = feltGrad;
  ctx.fill();

  // Subtle cloth grain speckles
  ctx.save();
  drawRoundedRect(
    ctx,
    PLAY_MIN_X - feltPad,
    PLAY_MIN_Y - feltPad,
    PLAY_W + feltPad * 2,
    PLAY_H + feltPad * 2,
    10,
  );
  ctx.clip();
  for (let i = 0; i < 3600; i += 1) {
    const gx = PLAY_MIN_X - feltPad + rng() * (PLAY_W + feltPad * 2);
    const gy = PLAY_MIN_Y - feltPad + rng() * (PLAY_H + feltPad * 2);
    const alpha = rng() * 0.045;
    ctx.fillStyle =
      rng() > 0.45
        ? `rgba(${theme.feltGrainRgb}, ${alpha.toFixed(3)})`
        : `rgba(0, 0, 0, ${(alpha * 1.15).toFixed(3)})`;
    ctx.fillRect(gx, gy, 1.5, 1.5);
  }
  ctx.restore();

  // Cushion rubber beveled strips around all 6 segments
  const cg = RACK_CORNER_GAP;
  const sg = RACK_SIDE_GAP;
  const depth = 16;

  const drawCushionPoly = (pts: ReadonlyArray<[number, number]>, isVertical: boolean) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.closePath();
    ctx.fillStyle = isVertical ? theme.cushionShade : theme.cushionFace;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Inner bright cushion nose highlight
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  };

  // Top cushions
  drawCushionPoly(
    [
      [PLAY_MIN_X + cg, PLAY_MIN_Y],
      [PLAY_CENTER_X - sg, PLAY_MIN_Y],
      [PLAY_CENTER_X - sg + 5, PLAY_MIN_Y - depth],
      [PLAY_MIN_X + cg - 16, PLAY_MIN_Y - depth],
    ],
    false,
  );
  drawCushionPoly(
    [
      [PLAY_CENTER_X + sg, PLAY_MIN_Y],
      [PLAY_MAX_X - cg, PLAY_MIN_Y],
      [PLAY_MAX_X - cg + 16, PLAY_MIN_Y - depth],
      [PLAY_CENTER_X + sg - 5, PLAY_MIN_Y - depth],
    ],
    false,
  );

  // Bottom cushions
  drawCushionPoly(
    [
      [PLAY_MIN_X + cg, PLAY_MAX_Y],
      [PLAY_CENTER_X - sg, PLAY_MAX_Y],
      [PLAY_CENTER_X - sg + 5, PLAY_MAX_Y + depth],
      [PLAY_MIN_X + cg - 16, PLAY_MAX_Y + depth],
    ],
    false,
  );
  drawCushionPoly(
    [
      [PLAY_CENTER_X + sg, PLAY_MAX_Y],
      [PLAY_MAX_X - cg, PLAY_MAX_Y],
      [PLAY_MAX_X - cg + 16, PLAY_MAX_Y + depth],
      [PLAY_CENTER_X + sg - 5, PLAY_MAX_Y + depth],
    ],
    false,
  );

  // Left cushion
  drawCushionPoly(
    [
      [PLAY_MIN_X, PLAY_MIN_Y + cg],
      [PLAY_MIN_X, PLAY_MAX_Y - cg],
      [PLAY_MIN_X - depth, PLAY_MAX_Y - cg + 16],
      [PLAY_MIN_X - depth, PLAY_MIN_Y + cg - 16],
    ],
    true,
  );

  // Right cushion
  drawCushionPoly(
    [
      [PLAY_MAX_X, PLAY_MIN_Y + cg],
      [PLAY_MAX_X, PLAY_MAX_Y - cg],
      [PLAY_MAX_X + depth, PLAY_MAX_Y - cg + 16],
      [PLAY_MAX_X + depth, PLAY_MIN_Y + cg - 16],
    ],
    true,
  );

  // Soft cast shadows from cushions onto felt
  const drawEdgeShadow = (x: number, y: number, w: number, h: number, dir: 't' | 'b' | 'l' | 'r') => {
    const g =
      dir === 't'
        ? ctx.createLinearGradient(0, y, 0, y + h)
        : dir === 'b'
          ? ctx.createLinearGradient(0, y + h, 0, y)
          : dir === 'l'
            ? ctx.createLinearGradient(x, 0, x + w, 0)
            : ctx.createLinearGradient(x + w, 0, x, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  };
  drawEdgeShadow(PLAY_MIN_X, PLAY_MIN_Y, PLAY_W, 12, 't');
  drawEdgeShadow(PLAY_MIN_X, PLAY_MAX_Y - 12, PLAY_W, 12, 'b');
  drawEdgeShadow(PLAY_MIN_X, PLAY_MIN_Y, 12, PLAY_H, 'l');
  drawEdgeShadow(PLAY_MAX_X - 12, PLAY_MIN_Y, 12, PLAY_H, 'r');

  // Head string (baulk line) & spot markers
  ctx.save();
  ctx.strokeStyle = theme.headStringColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(HEAD_STRING_X, PLAY_MIN_Y + 4);
  ctx.lineTo(HEAD_STRING_X, PLAY_MAX_Y - 4);
  ctx.stroke();

  // Subtle head spot and foot spot
  ctx.fillStyle = theme.headStringColor;
  ctx.beginPath();
  ctx.arc(HEAD_STRING_X, PLAY_CENTER_Y, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(FOOT_SPOT_X, FOOT_SPOT_Y, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Six recessed leather pocket cups
  for (const p of POOL_POCKETS) {
    // Dark rim collar
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.visualRadius + 4.5, 0, Math.PI * 2);
    ctx.fillStyle = theme.pocketCupRim;
    ctx.fill();

    // Inner pocket pit gradient
    const pit = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.visualRadius + 1);
    pit.addColorStop(0, '#000000');
    pit.addColorStop(0.7, theme.pocketCupInner);
    pit.addColorStop(1, '#1d1d22');
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.visualRadius, 0, Math.PI * 2);
    ctx.fillStyle = pit;
    ctx.fill();
  }

  // Rail diamond sights
  const sideSpan = PLAY_W / 2;
  for (let i = 1; i <= 3; i += 1) {
    const lx = PLAY_MIN_X + (sideSpan * i) / 4;
    const rx = PLAY_CENTER_X + (sideSpan * i) / 4;
    drawDiamond(ctx, lx, RAIL_THICKNESS * 0.44, 4.5, 3.2, theme.diamondFill, theme.diamondStroke);
    drawDiamond(ctx, rx, RAIL_THICKNESS * 0.44, 4.5, 3.2, theme.diamondFill, theme.diamondStroke);
    drawDiamond(ctx, lx, TABLE_H - RAIL_THICKNESS * 0.44, 4.5, 3.2, theme.diamondFill, theme.diamondStroke);
    drawDiamond(ctx, rx, TABLE_H - RAIL_THICKNESS * 0.44, 4.5, 3.2, theme.diamondFill, theme.diamondStroke);
  }
  for (let i = 1; i <= 3; i += 1) {
    const ry = PLAY_MIN_Y + (PLAY_H * i) / 4;
    drawDiamond(ctx, RAIL_THICKNESS * 0.44, ry, 3.2, 4.5, theme.diamondFill, theme.diamondStroke);
    drawDiamond(ctx, TABLE_W - RAIL_THICKNESS * 0.44, ry, 3.2, 4.5, theme.diamondFill, theme.diamondStroke);
  }

  return off;
}

function drawPoolBall(
  ctx: CanvasRenderingContext2D,
  ballId: number,
  x: number,
  y: number,
  radius: number,
  visual: BallVisualState | undefined,
  rotated: boolean,
  alpha = 1,
): void {
  const baseColor = POOL_BALL_COLORS[ballId] ?? '#ffffff';
  const isCue = ballId === CUE_BALL_ID;
  const isStripe = ballId >= 9 && ballId <= 15;
  const isEight = ballId === EIGHT_BALL_ID;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Ground contact shadow (angled slightly from overhead lamp toward bottom-right of screen)
  const sx = rotated ? -3.2 : 3.2;
  const sy = rotated ? 3.2 : 3.2;
  ctx.beginPath();
  ctx.ellipse(x + sx, y + sy, radius * 1.02, radius * 0.94, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.fill();

  // Clip sphere body
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.clip();

  if (isCue) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);

    // Subtle rolling pro-cup red dot on cue ball
    const da = visual?.dotAngle ?? -0.7;
    const dd = visual?.dotDist ?? 0.38;
    const dx = Math.cos(da) * radius * dd;
    const dy = Math.sin(da) * radius * dd;
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, radius * 0.16, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.72)';
    ctx.fill();
  } else if (isStripe) {
    // Ivory base with rolling colored stripe band
    ctx.fillStyle = '#faf8f1';
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(visual?.rollAngle ?? 0);
    const bandOffset = Math.sin(visual?.stripePhase ?? 0) * radius * 0.25;
    ctx.fillStyle = baseColor;
    ctx.fillRect(-radius * 1.4, -radius * 0.56 + bandOffset, radius * 2.8, radius * 1.12);
    ctx.restore();
  } else {
    ctx.fillStyle = baseColor;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  // Spherical ambient shading
  const lightX = x + (rotated ? radius * 0.34 : -radius * 0.34);
  const lightY = y + (rotated ? -radius * 0.34 : -radius * 0.34);
  const shade = ctx.createRadialGradient(
    lightX,
    lightY,
    radius * 0.12,
    x,
    y,
    radius * 1.08,
  );
  if (isEight) {
    shade.addColorStop(0, 'rgba(148, 163, 184, 0.36)');
    shade.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
    shade.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
  } else {
    shade.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    shade.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
    shade.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
  }
  ctx.fillStyle = shade;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);

  // Crisp white number circle & upright numeral
  if (!isCue) {
    ctx.save();
    ctx.translate(x, y);
    if (rotated) {
      ctx.rotate(Math.PI / 2);
    }
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.48, 0, Math.PI * 2);
    ctx.fillStyle = '#fffdf7';
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.font = `800 ${Math.round(radius * 0.68)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(ballId), 0, 0.6);
    ctx.restore();
  }

  // Glossy specular highlight dot
  ctx.beginPath();
  ctx.ellipse(
    lightX,
    lightY,
    radius * 0.28,
    radius * 0.16,
    rotated ? 0.8 : -0.7,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.fill();

  ctx.restore();

  // Crisp hairline rim outline
  ctx.beginPath();
  ctx.arc(x, y, radius - 0.3, 0, Math.PI * 2);
  ctx.strokeStyle = isCue ? 'rgba(15, 23, 42, 0.24)' : 'rgba(0, 0, 0, 0.34)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.restore();
}

function drawCueStick(
  ctx: CanvasRenderingContext2D,
  cueX: number,
  cueY: number,
  aimAngle: number,
  pullPower: number,
  strikeOffset: number,
  theme: PoolThemeDefinition,
): void {
  const pullBack = 16 + pullPower * 78 - strikeOffset;
  const cueLen = 250;

  ctx.save();
  ctx.translate(cueX, cueY);
  ctx.rotate(aimAngle + Math.PI);

  // Soft stick shadow
  ctx.save();
  ctx.translate(3, 5);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.moveTo(pullBack, -2.8);
  ctx.lineTo(pullBack + cueLen, -5.6);
  ctx.lineTo(pullBack + cueLen, 5.6);
  ctx.lineTo(pullBack, 2.8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Leather chalked tip
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(pullBack, -2.7, 4, 5.4);

  // Ivory ferrule
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(pullBack + 4, -2.8, 7, 5.6);

  // Maple shaft
  const shaftGrad = ctx.createLinearGradient(0, -4, 0, 4);
  shaftGrad.addColorStop(0, '#fef3c7');
  shaftGrad.addColorStop(0.45, '#e7c288');
  shaftGrad.addColorStop(1, '#a97a41');
  ctx.beginPath();
  ctx.moveTo(pullBack + 11, -2.9);
  ctx.lineTo(pullBack + 128, -4.3);
  ctx.lineTo(pullBack + 128, 4.3);
  ctx.lineTo(pullBack + 11, 2.9);
  ctx.closePath();
  ctx.fillStyle = shaftGrad;
  ctx.fill();

  // Brass joint collar
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(pullBack + 128, -4.4, 5, 8.8);

  // Wrapped grip
  ctx.beginPath();
  ctx.moveTo(pullBack + 133, -4.4);
  ctx.lineTo(pullBack + 205, -5.1);
  ctx.lineTo(pullBack + 205, 5.1);
  ctx.lineTo(pullBack + 133, 4.4);
  ctx.closePath();
  ctx.fillStyle = theme.cueWrap;
  ctx.fill();

  // Butt sleeve
  ctx.beginPath();
  ctx.moveTo(pullBack + 205, -5.1);
  ctx.lineTo(pullBack + cueLen, -5.8);
  ctx.lineTo(pullBack + cueLen, 5.8);
  ctx.lineTo(pullBack + 205, 5.1);
  ctx.closePath();
  ctx.fillStyle = theme.cueButt;
  ctx.fill();

  // Rubber bumper cap
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(pullBack + cueLen, 0, 5.4, -Math.PI / 2, Math.PI / 2);
  ctx.fill();

  ctx.restore();
}

export function PoolBoard({
  balls,
  pocketingAnims,
  turnPhase,
  isBreakShot,
  ballInHand,
  currentGroup,
  themeId,
  aimAngle,
  renderVersion,
  disabled = false,
  externalCuePower = null,
  showGuideWhenDisabled = false,
  externalStrike = null,
  statusHint,
  hidePowerBar = false,
  onAimChange,
  onPlaceCueBall,
  onShoot,
}: PoolBoardProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tableCacheRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const visualMapRef = useRef<Map<number, BallVisualState>>(new Map());

  const [layout, setLayout] = useState<{ w: number; h: number; rotated: boolean; scale: number }>({
    w: 640,
    h: 354,
    rotated: false,
    scale: 640 / TABLE_W,
  });

  // Dedicated power bar state (never tied to felt drag!)
  const [pullPower, setPullPower] = useState<number>(0);
  const [isPullingPower, setIsPullingPower] = useState<boolean>(false);
  const powerTrackRef = useRef<HTMLDivElement | null>(null);
  const powerPointerIdRef = useRef<number | null>(null);
  const pullPowerRef = useRef<number>(0);

  // Cue strike animation transient
  const strikeAnimRef = useRef<{ startMs: number; power: number; angle: number } | null>(null);
  const lastExternalStrikeIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!externalStrike || externalStrike.id === lastExternalStrikeIdRef.current) return;
    lastExternalStrikeIdRef.current = externalStrike.id;
    strikeAnimRef.current = {
      startMs: performance.now(),
      power: externalStrike.power,
      angle: externalStrike.angle,
    };
  }, [externalStrike]);

  // Felt pointer interaction state
  const pointerModeRef = useRef<'none' | 'aim' | 'place_cue'>('none');
  const activePointerIdRef = useRef<number | null>(null);
  const lastValidCueRef = useRef<{ x: number; y: number } | null>(null);
  const [draggingCuePos, setDraggingCuePos] = useState<{ x: number; y: number; valid: boolean } | null>(
    null,
  );

  // Measure container and choose landscape vs auto-rotated portrait
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const availW = Math.max(220, rect.width);
      const availH = Math.max(180, rect.height);
      const rotated = availH > availW * 1.12;
      const logicalW = rotated ? TABLE_H : TABLE_W;
      const logicalH = rotated ? TABLE_W : TABLE_H;
      const scale = Math.min(availW / logicalW, availH / logicalH);
      setLayout({
        w: Math.max(160, Math.floor(logicalW * scale)),
        h: Math.max(160, Math.floor(logicalH * scale)),
        rotated,
        scale,
      });
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Update visual rolling states whenever balls move
  useEffect(() => {
    const map = visualMapRef.current;
    for (const b of balls) {
      const prev = map.get(b.id);
      if (!prev) {
        map.set(b.id, {
          prevX: b.x,
          prevY: b.y,
          rollAngle: ((b.id * 1.37) % (Math.PI * 2)),
          stripePhase: (b.id * 0.73) % (Math.PI * 2),
          dotAngle: -0.7,
          dotDist: 0.42,
        });
        continue;
      }
      const dx = b.x - prev.prevX;
      const dy = b.y - prev.prevY;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.05) {
        prev.rollAngle = Math.atan2(dy, dx);
        prev.stripePhase += dist / (BALL_RADIUS * 1.15);
        prev.dotAngle += dist / (BALL_RADIUS * 0.9);
        prev.dotDist = 0.28 + Math.abs(Math.sin(prev.stripePhase * 0.6)) * 0.34;
      }
      prev.prevX = b.x;
      prev.prevY = b.y;
    }
  }, [balls, renderVersion]);

  const screenToTable = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const lx = (sx - rect.width / 2) / layout.scale;
      const ly = (sy - rect.height / 2) / layout.scale;
      if (layout.rotated) {
        return {
          x: -ly + TABLE_W / 2,
          y: lx + TABLE_H / 2,
        };
      }
      return {
        x: lx + TABLE_W / 2,
        y: ly + TABLE_H / 2,
      };
    },
    [layout],
  );

  // Main canvas render
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));
    const targetW = Math.round(layout.w * dpr);
    const targetH = Math.round(layout.h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const theme = getPoolTheme(themeId);
    const cacheKey = `${themeId}_${Math.round(Math.max(1, layout.scale * dpr) * 10)}`;
    if (!tableCacheRef.current || tableCacheRef.current.key !== cacheKey) {
      tableCacheRef.current = {
        key: cacheKey,
        canvas: buildTableCanvas(theme, layout.scale * dpr),
      };
    }

    const drawFrame = () => {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, layout.w, layout.h);

      // Apply landscape or portrait (-90°) camera transform
      ctx.translate(layout.w / 2, layout.h / 2);
      ctx.scale(layout.scale, layout.scale);
      if (layout.rotated) {
        ctx.rotate(-Math.PI / 2);
      }
      ctx.translate(-TABLE_W / 2, -TABLE_H / 2);

      // Cached hardwood table, felt, cushions, diamonds, pockets
      ctx.drawImage(tableCacheRef.current!.canvas, 0, 0, TABLE_W, TABLE_H);

      // Highlight valid kitchen area when placing cue ball behind head string
      if (turnPhase === 'aiming' && ballInHand === 'behind-head-string' && !disabled) {
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
        ctx.fillRect(PLAY_MIN_X + 1, PLAY_MIN_Y + 1, HEAD_STRING_X - PLAY_MIN_X - 2, PLAY_H - 2);
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.moveTo(HEAD_STRING_X, PLAY_MIN_Y + 4);
        ctx.lineTo(HEAD_STRING_X, PLAY_MAX_Y - 4);
        ctx.stroke();
        ctx.restore();
      }

      // Draw pocket-drop shrink animations underneath active balls
      for (const anim of pocketingAnims) {
        const t = Math.max(0, Math.min(1, anim.progress));
        const ease = 1 - Math.pow(1 - t, 2);
        const ax = anim.startX + (anim.targetX - anim.startX) * ease;
        const ay = anim.startY + (anim.targetY - anim.startY) * ease;
        const ar = BALL_RADIUS * (1 - 0.52 * ease);
        drawPoolBall(ctx, anim.ballId, ax, ay, ar, visualMapRef.current.get(anim.ballId), layout.rotated, 1 - ease * 0.85);
      }

      // Aim guide line (drawn beneath cue ball & cue stick)
      const cue = getBallById(balls, CUE_BALL_ID);
      const effectivePower =
        externalCuePower !== null ? Math.max(0, Math.min(1, externalCuePower)) : pullPowerRef.current;
      const showAim =
        turnPhase === 'aiming' &&
        (!disabled || showGuideWhenDisabled) &&
        cue &&
        !cue.pocketed &&
        !draggingCuePos;
      if (showAim && cue) {
        const guide = computeAimGuide(balls, aimAngle);
        if (guide) {
          const isIllegal =
            !isBreakShot &&
            guide.hitBallId !== null &&
            !isLegalFirstContact(balls, currentGroup, guide.hitBallId);

          const lineColor = isIllegal ? 'rgba(251, 113, 133, 0.85)' : 'rgba(255, 255, 255, 0.82)';

          ctx.save();
          // Cue path dashed line
          ctx.beginPath();
          ctx.setLineDash([6, 7]);
          ctx.moveTo(guide.cueStartX, guide.cueStartY);
          ctx.lineTo(guide.impactX, guide.impactY);
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 2.2;
          ctx.lineCap = 'round';
          ctx.stroke();

          // Ghost impact circle
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(guide.impactX, guide.impactY, BALL_RADIUS - 0.5, 0, Math.PI * 2);
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 1.9;
          ctx.fillStyle = isIllegal ? 'rgba(244, 63, 94, 0.16)' : 'rgba(255, 255, 255, 0.1)';
          ctx.fill();
          ctx.stroke();

          if (guide.hitBallId !== null) {
            if (isIllegal) {
              // Subtle X warning inside ghost ball for illegal target
              ctx.beginPath();
              ctx.moveTo(guide.impactX - 4.5, guide.impactY - 4.5);
              ctx.lineTo(guide.impactX + 4.5, guide.impactY + 4.5);
              ctx.moveTo(guide.impactX + 4.5, guide.impactY - 4.5);
              ctx.lineTo(guide.impactX - 4.5, guide.impactY + 4.5);
              ctx.strokeStyle = 'rgba(254, 205, 211, 0.95)';
              ctx.lineWidth = 2.2;
              ctx.stroke();
            } else {
              // Target object-ball travel direction line
              const targetLen = 58 + effectivePower * 24;
              ctx.beginPath();
              ctx.moveTo(
                guide.impactX + guide.targetDirX * BALL_RADIUS * 1.9,
                guide.impactY + guide.targetDirY * BALL_RADIUS * 1.9,
              );
              ctx.lineTo(
                guide.impactX + guide.targetDirX * (BALL_RADIUS * 1.9 + targetLen),
                guide.impactY + guide.targetDirY * (BALL_RADIUS * 1.9 + targetLen),
              );
              ctx.strokeStyle = 'rgba(253, 224, 71, 0.92)';
              ctx.lineWidth = 2.5;
              ctx.stroke();

              // Short cue-ball tangent deflection line
              if (guide.cueDeflectX !== 0 || guide.cueDeflectY !== 0) {
                ctx.beginPath();
                ctx.moveTo(guide.impactX, guide.impactY);
                ctx.lineTo(
                  guide.impactX + guide.cueDeflectX * 36,
                  guide.impactY + guide.cueDeflectY * 36,
                );
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
                ctx.lineWidth = 1.6;
                ctx.stroke();
              }
            }
          }
          ctx.restore();
        }
      }

      // Draw all active object balls first, then cue ball on top
      for (const b of balls) {
        if (b.pocketed || b.id === CUE_BALL_ID) continue;
        drawPoolBall(ctx, b.id, b.x, b.y, BALL_RADIUS, visualMapRef.current.get(b.id), layout.rotated);
      }

      if (cue && !cue.pocketed) {
        const cx = draggingCuePos ? draggingCuePos.x : cue.x;
        const cy = draggingCuePos ? draggingCuePos.y : cue.y;

        if (turnPhase === 'aiming' && ballInHand !== 'none' && !disabled) {
          const valid = draggingCuePos ? draggingCuePos.valid : true;
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, BALL_RADIUS + 6.5, 0, Math.PI * 2);
          ctx.strokeStyle = valid ? 'rgba(52, 211, 153, 0.92)' : 'rgba(251, 113, 133, 0.95)';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([4, 4]);
          ctx.stroke();
          ctx.restore();
        }

        drawPoolBall(
          ctx,
          CUE_BALL_ID,
          cx,
          cy,
          BALL_RADIUS,
          visualMapRef.current.get(CUE_BALL_ID),
          layout.rotated,
          draggingCuePos && !draggingCuePos.valid ? 0.65 : 1,
        );
      }

      // Draw cue stick while aiming or playing quick forward strike animation
      const strikeAnim = strikeAnimRef.current;
      if (strikeAnim) {
        const elapsed = performance.now() - strikeAnim.startMs;
        if (elapsed < 120) {
          const t = elapsed / 120;
          const ease = t * t;
          const strikeOffset = ease * (strikeAnim.power * 78 + 12);
          const cueStart = cue ?? { x: PLAY_CENTER_X, y: PLAY_CENTER_Y };
          drawCueStick(ctx, cueStart.x, cueStart.y, strikeAnim.angle, strikeAnim.power, strikeOffset, theme);
        } else {
          strikeAnimRef.current = null;
        }
      } else if (showAim && cue) {
        drawCueStick(ctx, cue.x, cue.y, aimAngle, effectivePower, 0, theme);
      }

      ctx.restore();
    };

    drawFrame();

    if (strikeAnimRef.current) {
      let raf = 0;
      const tick = () => {
        drawFrame();
        if (strikeAnimRef.current) {
          raf = requestAnimationFrame(tick);
        }
      };
      raf = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(raf);
    }
  }, [
    aimAngle,
    ballInHand,
    balls,
    currentGroup,
    disabled,
    draggingCuePos,
    externalCuePower,
    externalStrike,
    isBreakShot,
    layout,
    pocketingAnims,
    pullPower,
    renderVersion,
    showGuideWhenDisabled,
    themeId,
    turnPhase,
  ]);

  // Felt pointer handlers: drag to aim (never shoots!), or drag cue ball during ball-in-hand
  const handleFeltPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled || turnPhase !== 'aiming') return;
    const pt = screenToTable(e.clientX, e.clientY);
    if (!pt) return;

    const cue = getBallById(balls, CUE_BALL_ID);
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (cue && !cue.pocketed && ballInHand !== 'none') {
      const dist = Math.hypot(pt.x - cue.x, pt.y - cue.y);
      if (dist <= BALL_RADIUS * 2.8) {
        pointerModeRef.current = 'place_cue';
        lastValidCueRef.current = { x: cue.x, y: cue.y };
        const clamped = clampCueBallPosition(pt.x, pt.y, ballInHand);
        const valid = canPlaceCueBall(balls, clamped.x, clamped.y, ballInHand);
        setDraggingCuePos({ x: clamped.x, y: clamped.y, valid });
        return;
      }
    }

    if (cue && !cue.pocketed) {
      pointerModeRef.current = 'aim';
      onAimChange(Math.atan2(pt.y - cue.y, pt.x - cue.x));
    }
  };

  const handleFeltPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    const pt = screenToTable(e.clientX, e.clientY);
    if (!pt) return;

    if (pointerModeRef.current === 'place_cue' && ballInHand !== 'none') {
      const clamped = clampCueBallPosition(pt.x, pt.y, ballInHand);
      const valid = canPlaceCueBall(balls, clamped.x, clamped.y, ballInHand);
      if (valid) {
        lastValidCueRef.current = clamped;
      }
      setDraggingCuePos({ x: clamped.x, y: clamped.y, valid });
      return;
    }

    if (pointerModeRef.current === 'aim') {
      const cue = getBallById(balls, CUE_BALL_ID);
      if (!cue || cue.pocketed) return;
      if (Math.hypot(pt.x - cue.x, pt.y - cue.y) > 4) {
        onAimChange(Math.atan2(pt.y - cue.y, pt.x - cue.x));
      }
    }
  };

  const handleFeltPointerEnd = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;

    if (pointerModeRef.current === 'place_cue') {
      const pos = draggingCuePos;
      if (pos?.valid) {
        onPlaceCueBall(pos.x, pos.y);
      } else if (lastValidCueRef.current) {
        onPlaceCueBall(lastValidCueRef.current.x, lastValidCueRef.current.y);
      }
      setDraggingCuePos(null);
    }
    pointerModeRef.current = 'none';
  };

  // Dedicated Power Pull Slider handlers (release >= 6% fires, < 6% cancels)
  const updatePowerFromClientX = (clientX: number) => {
    const track = powerTrackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const usable = Math.max(1, rect.width - 24);
    const raw = (clientX - (rect.left + 12)) / usable;
    const clamped = Math.max(0, Math.min(1, raw));
    pullPowerRef.current = clamped;
    setPullPower(clamped);
  };

  const handlePowerPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || turnPhase !== 'aiming') return;
    e.preventDefault();
    powerPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPullingPower(true);
    updatePowerFromClientX(e.clientX);
  };

  const handlePowerPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (powerPointerIdRef.current !== e.pointerId) return;
    updatePowerFromClientX(e.clientX);
  };

  const handlePowerPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (powerPointerIdRef.current !== e.pointerId) return;
    powerPointerIdRef.current = null;
    setIsPullingPower(false);

    const finalPower = pullPowerRef.current;
    pullPowerRef.current = 0;
    setPullPower(0);

    if (e.type !== 'pointercancel' && finalPower >= MIN_SHOT_POWER && !disabled && turnPhase === 'aiming') {
      strikeAnimRef.current = {
        startMs: performance.now(),
        power: finalPower,
        angle: aimAngle,
      };
      onShoot(aimAngle, finalPower);
    }
  };

  // Desktop arrow-key micro-aim support
  useEffect(() => {
    if (disabled || turnPhase !== 'aiming') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const step = e.shiftKey ? 0.008 : 0.032;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onAimChange(aimAngle - step);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onAimChange(aimAngle + step);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [aimAngle, disabled, onAimChange, turnPhase]);

  const canShootNow = !disabled && turnPhase === 'aiming';
  const powerPct = Math.round(pullPower * 100);
  const powerBarTone =
    pullPower < MIN_SHOT_POWER
      ? 'from-slate-400 to-slate-500'
      : pullPower < 0.45
        ? 'from-emerald-400 to-lime-400'
        : pullPower < 0.78
          ? 'from-amber-400 to-orange-400'
          : 'from-orange-500 to-rose-500';

  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-2 min-h-0 min-w-0">
      {/* Responsive table stage */}
      <div
        ref={stageRef}
        className="relative flex-1 w-full min-h-0 min-w-0 flex items-center justify-center"
      >
        <canvas
          ref={canvasRef}
          data-testid="pool-board-canvas"
          style={{ width: `${layout.w}px`, height: `${layout.h}px` }}
          onPointerDown={handleFeltPointerDown}
          onPointerMove={handleFeltPointerMove}
          onPointerUp={handleFeltPointerEnd}
          onPointerCancel={handleFeltPointerEnd}
          className={`touch-none select-none rounded-2xl shadow-[0_18px_46px_rgba(2,10,28,0.68)] ${
            !canShootNow
              ? 'cursor-default'
              : draggingCuePos
                ? 'cursor-grabbing'
                : 'cursor-crosshair'
          }`}
        />
      </div>

      {/* Bottom Power Pull Bar (or clean status bar for spectators) */}
      {hidePowerBar ? (
        <div
          data-testid="pool-spectator-status-bar"
          className="w-full shrink-0 flex items-center justify-center px-1"
          style={{ maxWidth: `${Math.max(260, Math.min(layout.w, 640))}px` }}
        >
          <div className="w-full h-11 rounded-2xl bg-[#041d42]/75 border border-white/15 flex items-center justify-center px-4 text-xs font-semibold text-blue-100/85">
            {statusHint
              ? statusHint
              : turnPhase === 'moving'
                ? 'Balls in motion…'
                : 'Match over'}
          </div>
        </div>
      ) : (
        <div
          className="w-full shrink-0 flex items-center gap-2.5 px-1"
          style={{ maxWidth: `${Math.max(260, Math.min(layout.w, 640))}px` }}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-100/90 shrink-0">
            {ballInHand !== 'none' && canShootNow ? (
              <Hand className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
            ) : (
              <Crosshair className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
            )}
            <span className="tabular-nums w-8">
              {isPullingPower ? `${powerPct}%` : 'Power'}
            </span>
          </div>

          <div
            ref={powerTrackRef}
            role="slider"
            aria-label="Pull to set shot power and release to shoot"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={powerPct}
            aria-disabled={!canShootNow}
            data-testid="pool-power-slider"
            onPointerDown={handlePowerPointerDown}
            onPointerMove={handlePowerPointerMove}
            onPointerUp={handlePowerPointerEnd}
            onPointerCancel={handlePowerPointerEnd}
            className={`relative flex-1 h-11 rounded-2xl border-2 touch-none select-none flex items-center px-1.5 overflow-hidden transition-opacity ${
              canShootNow
                ? 'bg-[#041d42]/95 border-amber-300/65 shadow-[inset_0_2px_10px_rgba(0,0,0,0.65)] cursor-ew-resize'
                : 'bg-[#041d42]/60 border-white/15 opacity-55 cursor-not-allowed'
            }`}
          >
            {/* Minimum cancel threshold marker */}
            <div
              className="absolute top-1.5 bottom-1.5 w-px bg-white/30 pointer-events-none"
              style={{ left: `${MIN_SHOT_POWER * 100}%` }}
              aria-hidden="true"
            />

            {/* Fill bar */}
            <div
              className={`absolute inset-y-1 left-1 rounded-xl bg-gradient-to-r ${powerBarTone} pointer-events-none`}
              style={{
                width: pullPower > 0 ? `calc(${Math.max(4, powerPct)}% - 4px)` : '0%',
                opacity: pullPower > 0 ? 0.92 : 0,
              }}
            />

            {/* Cue-tip draggable handle */}
            <div
              className={`relative z-10 w-9 h-8 rounded-xl border-2 flex items-center justify-center shadow-lg pointer-events-none transition-transform ${
                isPullingPower
                  ? 'bg-amber-300 border-white scale-105'
                  : 'bg-gradient-to-b from-amber-200 to-amber-400 border-amber-100'
              }`}
              style={{
                position: 'absolute',
                left: `calc(6px + ${pullPower} * (100% - 48px))`,
              }}
            >
              <span className="flex items-center gap-0.5">
                <span className="w-0.5 h-3.5 rounded-full bg-slate-900/70" />
                <span className="w-0.5 h-3.5 rounded-full bg-slate-900/70" />
                <span className="w-0.5 h-3.5 rounded-full bg-slate-900/70" />
              </span>
            </div>

            {/* Center hint label */}
            <span
              className={`w-full text-center text-[11px] font-semibold pointer-events-none transition-opacity ${
                isPullingPower ? 'opacity-0' : 'text-blue-100/75 opacity-100'
              }`}
            >
              {canShootNow
                ? 'Pull & release to shoot'
                : statusHint
                  ? statusHint
                  : turnPhase === 'moving'
                    ? 'Balls in motion…'
                    : 'Match over'}
            </span>
            {isPullingPower && pullPower < MIN_SHOT_POWER && (
              <span className="absolute right-3 text-[10px] font-bold text-rose-200 pointer-events-none">
                Release to cancel
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
