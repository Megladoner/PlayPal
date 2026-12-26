import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getBaselineY,
  TOWER_COIN_THICKNESS,
  TOWER_VISUAL_LAYER_STEP,
} from './carromPhysics';
import {
  BASELINE_BLACK_Y,
  BASELINE_END_RADIUS,
  BASELINE_INSET,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BASELINE_WHITE_Y,
  BOARD_CENTER,
  BOARD_SIZE,
  DRAG_MAX_DISTANCE,
  MIN_SHOT_POWER,
  PLAY_MAX,
  PLAY_MIN,
  PLAY_SIZE,
  POCKET_RADIUS,
  POCKETS,
  type CarromPiece,
  type CarromTurnPhase,
  type PieceKind,
  type PlayerSide,
  type PocketingAnimation,
} from './carromTypes';

import {
  DEFAULT_CARROM_PALETTE,
  readCarromThemePaletteFromElement,
  type CarromBoardThemeId,
  type CarromThemePalette,
} from './carromThemes';

interface CarromBoardProps {
  pieces: ReadonlyArray<CarromPiece>;
  pocketingAnims: ReadonlyArray<PocketingAnimation>;
  currentTurn: PlayerSide;
  turnPhase: CarromTurnPhase;
  flipped: boolean;
  sizePx: number;
  renderVersion: number;
  themeId?: CarromBoardThemeId;
  isInputDisabled?: boolean;
  aiAimPreview?: { angleRad: number; power: number } | null;
  onSlideStriker: (targetX: number) => void;
  onAimPreviewChange?: (aim: { angleRad: number; power: number } | null) => void;
  onShoot: (dirX: number, dirY: number, power: number) => void;
  onRegisterDraw?: (draw: (() => void) | null) => void;
}

interface DragState {
  pointerId: number;
  mode: 'decide' | 'slide' | 'aim';
  grabbedStriker: boolean;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  anchorX: number;
}

const BOARD_SURFACE_VERSION = 3;
const cachedBoardSurfaces = new Map<string, HTMLCanvasElement>();
const TOWER_LIFT_PER_Z = TOWER_VISUAL_LAYER_STEP / TOWER_COIN_THICKNESS;

interface PieceSprite {
  canvas: HTMLCanvasElement;
  logicalRadius: number;
  pad: number;
}
const cachedPieceSprites = new Map<PieceKind, PieceSprite>();

function getPieceSprite(kind: PieceKind, baseRadius: number): PieceSprite | null {
  if (typeof document === 'undefined') return null;
  const cached = cachedPieceSprites.get(kind);
  if (cached && Math.abs(cached.logicalRadius - baseRadius) < 0.01) {
    return cached;
  }
  const pad = 8;
  const logicalHalf = baseRadius + pad;
  const scale = 3;
  const off = document.createElement('canvas');
  off.width = Math.ceil(logicalHalf * 2 * scale);
  off.height = Math.ceil(logicalHalf * 2 * scale);
  const sctx = off.getContext('2d');
  if (!sctx) return null;
  sctx.scale(scale, scale);
  drawPieceDirect(sctx, kind, logicalHalf, logicalHalf, baseRadius, 1, false);
  const sprite: PieceSprite = { canvas: off, logicalRadius: baseRadius, pad };
  cachedPieceSprites.set(kind, sprite);
  return sprite;
}

/**
 * Draws a single Carrom baseline centered at (cx, cy) rotated by `angleRad`,
 * with double parallel rails and two distinct end-circles capping the ends.
 */
function drawBaseline(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfLength: number,
  angleRad: number,
  palette: CarromThemePalette,
): void {
  const halfGap = BASELINE_END_RADIUS - 0.5;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);

  // Subtle recessed track tint between rails
  ctx.fillStyle = palette.baselineTint;
  ctx.fillRect(-halfLength, -halfGap, halfLength * 2, halfGap * 2);

  // Double horizontal rails
  ctx.strokeStyle = palette.linePrimary;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-halfLength, -halfGap);
  ctx.lineTo(halfLength, -halfGap);
  ctx.moveTo(-halfLength, halfGap);
  ctx.lineTo(halfLength, halfGap);
  ctx.stroke();

  // Inner faint center guideline
  ctx.strokeStyle = palette.baselineGuide;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-halfLength + BASELINE_END_RADIUS + 4, 0);
  ctx.lineTo(halfLength - BASELINE_END_RADIUS - 4, 0);
  ctx.stroke();

  // Center alignment notch pointing inward toward board center (local -y)
  ctx.strokeStyle = palette.baselineNotch;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0, -halfGap - 2);
  ctx.lineTo(0, -halfGap - 7);
  ctx.stroke();

  // Two distinct accent end circles
  for (const ex of [-halfLength, halfLength]) {
    ctx.beginPath();
    ctx.arc(ex, 0, BASELINE_END_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = palette.baselineCircleFill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = palette.baselineCircleStroke;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(ex, 0, BASELINE_END_RADIUS * 0.62, 0, Math.PI * 2);
    ctx.strokeStyle = palette.baselineCircleRing;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(ex, 0, 2, 0, Math.PI * 2);
    ctx.fillStyle = palette.baselineCircleStroke;
    ctx.fill();
  }

  ctx.restore();
}

function drawCornerGuideArrow(
  ctx: CanvasRenderingContext2D,
  pocketX: number,
  pocketY: number,
  palette: CarromThemePalette,
): void {
  const dx = pocketX - BOARD_CENTER;
  const dy = pocketY - BOARD_CENTER;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;

  const startDist = 112;
  const endDist = len - POCKET_RADIUS - 32;
  const sx = BOARD_CENTER + ux * startDist;
  const sy = BOARD_CENTER + uy * startDist;
  const ex = BOARD_CENTER + ux * endDist;
  const ey = BOARD_CENTER + uy * endDist;

  ctx.save();
  ctx.strokeStyle = palette.guideArrow;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  // Small arrowhead pointing toward corner pocket
  const angle = Math.atan2(uy, ux);
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - Math.cos(angle - 0.45) * 10, ey - Math.sin(angle - 0.45) * 10);
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - Math.cos(angle + 0.45) * 10, ey - Math.sin(angle + 0.45) * 10);
  ctx.stroke();

  // Decorative curved arc crossing the shaft (classic Carrom motif)
  const arcCx = BOARD_CENTER + ux * (startDist + 26);
  const arcCy = BOARD_CENTER + uy * (startDist + 26);
  ctx.beginPath();
  ctx.arc(arcCx, arcCy, 24, angle + Math.PI - 0.85, angle + Math.PI + 0.85);
  ctx.strokeStyle = palette.guideArc;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}

function getBoardSurfaceCanvas(
  palette: CarromThemePalette,
  cacheKey: string,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const existing = cachedBoardSurfaces.get(cacheKey);
  if (existing) {
    return existing;
  }

  const off = document.createElement('canvas');
  const scale = 2;
  off.width = BOARD_SIZE * scale;
  off.height = BOARD_SIZE * scale;
  const ctx = off.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);

  // Outer polished frame driven by CSS variables
  const frameGrad = ctx.createLinearGradient(0, 0, BOARD_SIZE, BOARD_SIZE);
  frameGrad.addColorStop(0, palette.frameStart);
  frameGrad.addColorStop(0.5, palette.frameMid);
  frameGrad.addColorStop(1, palette.frameEnd);
  ctx.fillStyle = frameGrad;
  ctx.beginPath();
  ctx.roundRect(0, 0, BOARD_SIZE, BOARD_SIZE, 28);
  ctx.fill();

  // Frame inner bevel highlight
  ctx.strokeStyle = palette.frameBevel;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(3, 3, BOARD_SIZE - 6, BOARD_SIZE - 6, 25);
  ctx.stroke();

  // Subtle metallic corner accent pins on the outer frame
  const brassPins = [
    [18, 18],
    [BOARD_SIZE - 18, 18],
    [18, BOARD_SIZE - 18],
    [BOARD_SIZE - 18, BOARD_SIZE - 18],
  ];
  for (const [px, py] of brassPins) {
    const pg = ctx.createRadialGradient(px - 2, py - 2, 1, px, py, 7);
    pg.addColorStop(0, palette.pinHi);
    pg.addColorStop(0.6, palette.pinMid);
    pg.addColorStop(1, palette.pinDark);
    ctx.beginPath();
    ctx.arc(px, py, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = pg;
    ctx.fill();
  }

  // Playing surface radial gradient
  const playGrad = ctx.createRadialGradient(
    BOARD_CENTER - 40,
    BOARD_CENTER - 40,
    30,
    BOARD_CENTER,
    BOARD_CENTER,
    PLAY_SIZE * 0.72,
  );
  playGrad.addColorStop(0, palette.surfaceCenter);
  playGrad.addColorStop(0.55, palette.surfaceMid);
  playGrad.addColorStop(1, palette.surfaceEdge);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE, 16);
  ctx.clip();
  ctx.fillStyle = playGrad;
  ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);

  // Subtle procedural horizontal grain lines tinted by theme
  ctx.lineWidth = 1;
  for (let i = 0; i < 64; i += 1) {
    const gy = PLAY_MIN + (i / 64) * PLAY_SIZE;
    const alpha = 0.03 + ((i * 19) % 5) * 0.008;
    ctx.strokeStyle = `rgba(${palette.grainRgb}, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(PLAY_MIN, gy);
    ctx.bezierCurveTo(
      PLAY_MIN + PLAY_SIZE * 0.33,
      gy + Math.sin(i * 0.9) * 3,
      PLAY_MIN + PLAY_SIZE * 0.66,
      gy - Math.cos(i * 0.7) * 3,
      PLAY_MAX,
      gy,
    );
    ctx.stroke();
  }

  // Subtle radial corner vignette across playfield
  const vignetteGrad = ctx.createRadialGradient(
    BOARD_CENTER,
    BOARD_CENTER,
    PLAY_SIZE * 0.32,
    BOARD_CENTER,
    BOARD_CENTER,
    PLAY_SIZE * 0.76,
  );
  vignetteGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignetteGrad.addColorStop(1, palette.vignette);
  ctx.fillStyle = vignetteGrad;
  ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);

  // Inner edge shadow cast by raised rails
  const edgeShadow = ctx.createLinearGradient(0, PLAY_MIN, 0, PLAY_MIN + 14);
  edgeShadow.addColorStop(0, palette.edgeShadow);
  edgeShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = edgeShadow;
  ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, 14);

  const leftShadow = ctx.createLinearGradient(PLAY_MIN, 0, PLAY_MIN + 14, 0);
  leftShadow.addColorStop(0, palette.edgeShadow);
  leftShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = leftShadow;
  ctx.fillRect(PLAY_MIN, PLAY_MIN, 14, PLAY_SIZE);

  // Corner diagonal guide arrows
  for (const pocket of POCKETS) {
    drawCornerGuideArrow(ctx, pocket.x, pocket.y, palette);
  }

  // Center rings & 8-point compass star motif
  ctx.beginPath();
  ctx.arc(BOARD_CENTER, BOARD_CENTER, 76, 0, Math.PI * 2);
  ctx.strokeStyle = palette.linePrimary;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(BOARD_CENTER, BOARD_CENTER, 69, 0, Math.PI * 2);
  ctx.strokeStyle = palette.lineAccent;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // 8-point star petals
  for (let i = 0; i < 8; i += 1) {
    const angle = (Math.PI / 4) * i - Math.PI / 2;
    const isMajor = i % 2 === 0;
    const tipR = isMajor ? 66 : 48;
    const wingR = isMajor ? 18 : 13;

    ctx.beginPath();
    ctx.moveTo(BOARD_CENTER, BOARD_CENTER);
    ctx.lineTo(
      BOARD_CENTER + Math.cos(angle - 0.24) * wingR,
      BOARD_CENTER + Math.sin(angle - 0.24) * wingR,
    );
    ctx.lineTo(BOARD_CENTER + Math.cos(angle) * tipR, BOARD_CENTER + Math.sin(angle) * tipR);
    ctx.closePath();
    ctx.fillStyle = isMajor ? palette.starMajorDark : palette.starMinorDark;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(BOARD_CENTER, BOARD_CENTER);
    ctx.lineTo(
      BOARD_CENTER + Math.cos(angle + 0.24) * wingR,
      BOARD_CENTER + Math.sin(angle + 0.24) * wingR,
    );
    ctx.lineTo(BOARD_CENTER + Math.cos(angle) * tipR, BOARD_CENTER + Math.sin(angle) * tipR);
    ctx.closePath();
    ctx.fillStyle = isMajor ? palette.starMajorLight : palette.starMinorLight;
    ctx.fill();
  }

  // Center red dot ring matching Queen size
  ctx.beginPath();
  ctx.arc(BOARD_CENTER, BOARD_CENTER, 16, 0, Math.PI * 2);
  ctx.fillStyle = palette.centerDot;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = palette.linePrimary;
  ctx.stroke();

  // All 4 symmetric baselines -> 8 cleanly separated end circles
  const halfLen = (BASELINE_MAX_X - BASELINE_MIN_X) / 2;
  drawBaseline(ctx, BOARD_CENTER, BASELINE_WHITE_Y, halfLen, 0, palette);
  drawBaseline(ctx, BOARD_CENTER, BASELINE_BLACK_Y, halfLen, Math.PI, palette);
  drawBaseline(ctx, PLAY_MIN + BASELINE_INSET, BOARD_CENTER, halfLen, Math.PI / 2, palette);
  drawBaseline(ctx, PLAY_MAX - BASELINE_INSET, BOARD_CENTER, halfLen, -Math.PI / 2, palette);

  // 4 deep corner pockets
  for (const pocket of POCKETS) {
    const rimGrad = ctx.createRadialGradient(
      pocket.x,
      pocket.y,
      POCKET_RADIUS * 0.55,
      pocket.x,
      pocket.y,
      POCKET_RADIUS + 4,
    );
    rimGrad.addColorStop(0, palette.pocketInner);
    rimGrad.addColorStop(0.76, palette.pocketMid);
    rimGrad.addColorStop(1, palette.pocketRim);

    ctx.beginPath();
    ctx.arc(pocket.x, pocket.y, POCKET_RADIUS + 2, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(pocket.x, pocket.y, POCKET_RADIUS * 0.86, 0, Math.PI * 2);
    ctx.fillStyle = palette.pocketInner;
    ctx.fill();
  }

  ctx.restore();

  // Inner rail bevel border around playfield
  ctx.strokeStyle = palette.railBorder;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE, 16);
  ctx.stroke();

  cachedBoardSurfaces.set(cacheKey, off);
  if (cachedBoardSurfaces.size > 6) {
    const oldestKey = cachedBoardSurfaces.keys().next().value;
    if (oldestKey !== undefined) cachedBoardSurfaces.delete(oldestKey);
  }
  return off;
}

function drawPieceDirect(
  ctx: CanvasRenderingContext2D,
  kind: PieceKind,
  x: number,
  y: number,
  r: number,
  alpha = 1,
  withShadow = true,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;

  if (withShadow) {
    ctx.beginPath();
    ctx.arc(x + 1.8, y + 2.8, r * 0.99, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(28, 14, 4, 0.34)';
    ctx.fill();
  }

  const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.32, r * 0.1, x, y, r);
  if (kind === 'white') {
    grad.addColorStop(0, '#fffdf5');
    grad.addColorStop(0.58, '#f1e1bc');
    grad.addColorStop(1, '#c7ad7b');
  } else if (kind === 'black') {
    grad.addColorStop(0, '#5a4e47');
    grad.addColorStop(0.42, '#2d2420');
    grad.addColorStop(1, '#120d0a');
  } else if (kind === 'queen') {
    grad.addColorStop(0, '#ff6b72');
    grad.addColorStop(0.48, '#c91d30');
    grad.addColorStop(1, '#7a0b19');
  } else {
    // Shiny pearl & gold striker
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.48, '#e8f4fa');
    grad.addColorStop(0.8, '#b8d4e8');
    grad.addColorStop(1, '#7ea0bd');
  }

  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Outer rim bevel stroke
  ctx.lineWidth = kind === 'striker' ? 2.4 : 1.5;
  ctx.strokeStyle =
    kind === 'white'
      ? '#8b6f47'
      : kind === 'black'
        ? '#090605'
        : kind === 'queen'
          ? '#4a060e'
          : '#d49a2a';
  ctx.stroke();

  // Concentric lathe grooves
  if (kind === 'striker') {
    ctx.beginPath();
    ctx.arc(x, y, r * 0.72, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(212, 154, 42, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Subtle 8-point engraved star on striker
    ctx.strokeStyle = 'rgba(13, 56, 117, 0.55)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i += 1) {
      const a = (Math.PI / 4) * i;
      ctx.beginPath();
      ctx.moveTo(x - Math.cos(a) * r * 0.45, y - Math.sin(a) * r * 0.45);
      ctx.lineTo(x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, r * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = '#0b4ca0';
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(x, y, r * 0.72, 0, Math.PI * 2);
    ctx.strokeStyle =
      kind === 'white'
        ? 'rgba(139, 111, 71, 0.55)'
        : kind === 'black'
          ? 'rgba(235, 220, 200, 0.25)'
          : 'rgba(253, 224, 71, 0.78)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, r * 0.4, 0, Math.PI * 2);
    ctx.stroke();

    if (kind === 'queen') {
      ctx.beginPath();
      ctx.arc(x, y, r * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#fde68a';
      ctx.fill();
    }
  }

  // Top-left specular highlight glint
  ctx.beginPath();
  ctx.ellipse(x - r * 0.28, y - r * 0.3, r * 0.26, r * 0.14, -Math.PI / 4, 0, Math.PI * 2);
  ctx.fillStyle =
    kind === 'black' ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.42)';
  ctx.fill();

  ctx.restore();
}

function drawPiece(
  ctx: CanvasRenderingContext2D,
  kind: PieceKind,
  x: number,
  y: number,
  r: number,
  alpha = 1,
  withShadow = true,
): void {
  const sprite = getPieceSprite(kind, kind === 'striker' ? 18.5 : 13.5);
  if (!sprite) {
    drawPieceDirect(ctx, kind, x, y, r, alpha, withShadow);
    return;
  }

  const prevAlpha = ctx.globalAlpha;
  if (alpha < 1) ctx.globalAlpha = prevAlpha * alpha;

  if (withShadow) {
    ctx.beginPath();
    ctx.arc(x + 1.8, y + 2.8, r * 0.99, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(28, 14, 4, 0.34)';
    ctx.fill();
  }

  const ratio = r / sprite.logicalRadius;
  const drawHalf = (sprite.logicalRadius + sprite.pad) * ratio;
  ctx.drawImage(sprite.canvas, x - drawHalf, y - drawHalf, drawHalf * 2, drawHalf * 2);

  if (alpha < 1) ctx.globalAlpha = prevAlpha;
}

export function CarromBoard({
  pieces,
  pocketingAnims,
  currentTurn,
  turnPhase,
  flipped,
  sizePx,
  renderVersion,
  themeId = 'classic',
  isInputDisabled = false,
  aiAimPreview = null,
  onSlideStriker,
  onAimPreviewChange,
  onShoot,
  onRegisterDraw,
}: CarromBoardProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [dragTick, setDragTick] = useState(0);
  const paletteRef = useRef<CarromThemePalette>(DEFAULT_CARROM_PALETTE);
  const paletteCacheKeyRef = useRef<string>(`${BOARD_SURFACE_VERSION}:default`);
  const [themeTick, setThemeTick] = useState(0);
  const stackedCoinsBufRef = useRef<CarromPiece[]>([]);
  const looseCoinsBufRef = useRef<CarromPiece[]>([]);

  // Re-read computed CSS custom properties whenever the active data-carrom-theme changes
  useEffect(() => {
    const nextPalette = readCarromThemePaletteFromElement(wrapperRef.current);
    paletteRef.current = nextPalette;
    paletteCacheKeyRef.current = `${BOARD_SURFACE_VERSION}:${JSON.stringify(nextPalette)}`;
    setThemeTick((v) => v + 1);
  }, [themeId]);

  // Latest props ref so window pointer listeners and imperative 60fps draws never read stale state
  const latestRef = useRef({
    pieces,
    pocketingAnims,
    currentTurn,
    turnPhase,
    flipped,
    sizePx,
    isInputDisabled,
    aiAimPreview,
    onSlideStriker,
    onAimPreviewChange,
    onShoot,
  });
  latestRef.current = {
    pieces,
    pocketingAnims,
    currentTurn,
    turnPhase,
    flipped,
    sizePx,
    isInputDisabled,
    aiAimPreview,
    onSlideStriker,
    onAimPreviewChange,
    onShoot,
  };

  const emitAimPreview = useCallback((curX: number, curY: number) => {
    const { pieces: curPieces, onAimPreviewChange: notify } = latestRef.current;
    if (!notify) return;
    const striker = curPieces.find((p) => p.kind === 'striker');
    if (!striker) {
      notify(null);
      return;
    }
    const pullX = striker.x - curX;
    const pullY = striker.y - curY;
    const pullDist = Math.hypot(pullX, pullY);
    const power = Math.min(1, pullDist / DRAG_MAX_DISTANCE);
    if (pullDist <= 1e-4) {
      notify(null);
      return;
    }
    notify({ angleRad: Math.atan2(pullY, pullX), power });
  }, []);

  const clientToBoard = useCallback((clientX: number, clientY: number): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: BOARD_CENTER, y: BOARD_CENTER };
    const rect = canvas.getBoundingClientRect();
    const rawX = ((clientX - rect.left) / Math.max(1, rect.width)) * BOARD_SIZE;
    const rawY = ((clientY - rect.top) / Math.max(1, rect.height)) * BOARD_SIZE;
    if (latestRef.current.flipped) {
      return { x: BOARD_SIZE - rawX, y: BOARD_SIZE - rawY };
    }
    return { x: rawX, y: rawY };
  }, []);

  // Process pointer movement for slide vs slingshot aim
  const processDragMove = useCallback(
    (pointerId: number, clientX: number, clientY: number) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;
      const {
        currentTurn: turn,
        turnPhase: phase,
        isInputDisabled: disabled,
        onSlideStriker: slide,
      } = latestRef.current;
      if (phase !== 'aiming' || disabled) return;

      const pt = clientToBoard(clientX, clientY);
      drag.curX = pt.x;
      drag.curY = pt.y;

      const by = getBaselineY(turn);
      const backSign = turn === 'white' ? 1 : -1;
      const backPull = (pt.y - by) * backSign;
      const dxFromStart = pt.x - drag.startX;
      const dyFromStart = pt.y - drag.startY;
      const dyBack = dyFromStart * backSign;
      const moveDist = Math.hypot(dxFromStart, dyFromStart);

      if (drag.mode === 'decide') {
        if (moveDist < 7) {
          setDragTick((v) => v + 1);
          return;
        }
        // Horizontal swipe slides the striker; vertical swipe either way (back OR forward) aims immediately
        // so coins sitting directly under/behind the baseline can be targeted in one pull.
        const pullingAway =
          Math.abs(dyBack) >= 6 && Math.abs(dyBack) >= Math.abs(dxFromStart) * 0.75;
        if (pullingAway) {
          drag.mode = 'aim';
          emitAimPreview(pt.x, pt.y);
          setDragTick((v) => v + 1);
        } else {
          drag.mode = 'slide';
          slide(drag.anchorX + dxFromStart);
          setDragTick((v) => v + 1);
        }
        return;
      }

      if (drag.mode === 'slide') {
        // Seamless single-gesture handoff: pull clearly away from baseline in either direction
        if (Math.abs(backPull) >= 36 && Math.abs(dyBack) >= 20) {
          drag.mode = 'aim';
          emitAimPreview(pt.x, pt.y);
          setDragTick((v) => v + 1);
          return;
        }
        const targetX = drag.grabbedStriker ? drag.anchorX + dxFromStart : pt.x;
        slide(targetX);
        setDragTick((v) => v + 1);
        return;
      }

      emitAimPreview(pt.x, pt.y);
      setDragTick((v) => v + 1);
    },
    [clientToBoard, emitAimPreview],
  );

  const finishDrag = useCallback(
    (pointerId: number, cancel: boolean) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;
      const wasAiming = drag.mode === 'aim';
      dragRef.current = null;

      const {
        pieces: curPieces,
        turnPhase: phase,
        isInputDisabled: disabled,
        onAimPreviewChange: notifyAim,
        onShoot: shoot,
      } = latestRef.current;
      if (wasAiming) {
        notifyAim?.(null);
      }
      if (!cancel && !disabled && wasAiming && phase === 'aiming') {
        const striker = curPieces.find((p) => p.kind === 'striker');
        if (striker) {
          const pullX = striker.x - drag.curX;
          const pullY = striker.y - drag.curY;
          const pullDist = Math.hypot(pullX, pullY);
          const power = Math.min(1, pullDist / DRAG_MAX_DISTANCE);
          if (power >= MIN_SHOT_POWER && pullDist > 1e-4) {
            shoot(pullX / pullDist, pullY / pullDist, power);
          }
        }
      }
      setDragTick((v) => v + 1);
    },
    [],
  );

  // Global window pointer listeners guarantee drags keep working even if pulled off the canvas edge
  useEffect(() => {
    const onWinMove = (e: PointerEvent) => {
      if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
      if (e.cancelable) e.preventDefault();
      processDragMove(e.pointerId, e.clientX, e.clientY);
    };
    const onWinUp = (e: PointerEvent) => {
      if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
      finishDrag(e.pointerId, false);
    };
    const onWinCancel = (e: PointerEvent) => {
      if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
      finishDrag(e.pointerId, true);
    };

    window.addEventListener('pointermove', onWinMove, { passive: false });
    window.addEventListener('pointerup', onWinUp);
    window.addEventListener('pointercancel', onWinCancel);
    return () => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('pointercancel', onWinCancel);
    };
  }, [finishDrag, processDragMove]);

  // Imperative 60fps board painter — called directly from physics rAF without triggering React re-renders
  const renderBoard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const {
      pieces: curPieces,
      pocketingAnims: curAnims,
      currentTurn: curTurn,
      turnPhase: curPhase,
      flipped: curFlipped,
      sizePx: curSizePx,
      isInputDisabled: curDisabled,
      aiAimPreview: curAiAim,
    } = latestRef.current;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const backingPx = Math.max(BOARD_SIZE, Math.round(curSizePx * dpr));
    if (canvas.width !== backingPx || canvas.height !== backingPx) {
      canvas.width = backingPx;
      canvas.height = backingPx;
    }

    const scale = backingPx / BOARD_SIZE;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, BOARD_SIZE, BOARD_SIZE);

    ctx.save();
    if (curFlipped) {
      ctx.translate(BOARD_SIZE, BOARD_SIZE);
      ctx.rotate(Math.PI);
    }

    const boardSurface = getBoardSurfaceCanvas(paletteRef.current, paletteCacheKeyRef.current);
    if (boardSurface) {
      ctx.drawImage(boardSurface, 0, 0, BOARD_SIZE, BOARD_SIZE);
    }

    // Highlight active shooter's baseline cleanly without touching side baseline circles
    if (curPhase === 'aiming') {
      const by = getBaselineY(curTurn);
      ctx.save();
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.78)';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.roundRect(
        BASELINE_MIN_X - BASELINE_END_RADIUS - 3,
        by - BASELINE_END_RADIUS - 4,
        BASELINE_MAX_X - BASELINE_MIN_X + (BASELINE_END_RADIUS + 3) * 2,
        (BASELINE_END_RADIUS + 4) * 2,
        BASELINE_END_RADIUS + 4,
      );
      ctx.stroke();
      ctx.restore();
    }

    // Pocketing drop animations (rendered under active coins)
    for (let i = 0; i < curAnims.length; i += 1) {
      const anim = curAnims[i];
      const eased = 1 - (1 - anim.progress) ** 2;
      const ax = anim.startX + (anim.targetX - anim.startX) * eased;
      const ay = anim.startY + (anim.targetY - anim.startY) * eased;
      const ar = Math.max(2, anim.radius * (1 - eased * 0.72));
      drawPiece(ctx, anim.kind, ax, ay, ar, Math.max(0, 1 - eased * 0.9), true);
    }

    let striker: CarromPiece | null = null;
    const stackedCoins = stackedCoinsBufRef.current;
    const looseCoins = looseCoinsBufRef.current;
    stackedCoins.length = 0;
    looseCoins.length = 0;

    for (let i = 0; i < curPieces.length; i += 1) {
      const p = curPieces[i];
      if (p.kind === 'striker') {
        striker = p;
      } else if (p.stackIndex !== undefined) {
        stackedCoins.push(p);
      } else {
        looseCoins.push(p);
      }
    }

    const drag = dragRef.current;

    // Resolve active slingshot vector from either user drag or AI aim preview
    let activeAim: { ux: number; uy: number; pullDist: number; power: number } | null = null;
    if (drag && drag.mode === 'aim' && striker && curPhase === 'aiming' && !curDisabled) {
      const pullX = striker.x - drag.curX;
      const pullY = striker.y - drag.curY;
      const pullDist = Math.hypot(pullX, pullY);
      const power = Math.min(1, pullDist / DRAG_MAX_DISTANCE);
      activeAim = {
        ux: pullDist > 1e-4 ? pullX / pullDist : 0,
        uy: pullDist > 1e-4 ? pullY / pullDist : -1,
        pullDist,
        power,
      };
    } else if (curAiAim && striker && curPhase === 'aiming') {
      const clampedPower = Math.max(0, Math.min(1, curAiAim.power));
      activeAim = {
        ux: Math.cos(curAiAim.angleRad),
        uy: Math.sin(curAiAim.angleRad),
        pullDist: clampedPower * DRAG_MAX_DISTANCE,
        power: clampedPower,
      };
    }

    // Draw aiming helper underneath striker when dragging back or previewing AI shot
    if (activeAim && striker && curPhase === 'aiming') {
      const { ux, uy, pullDist, power } = activeAim;

      const powerColor =
        power < MIN_SHOT_POWER
          ? 'rgba(148, 163, 184, 0.85)'
          : power < 0.45
            ? '#10b981'
            : power < 0.78
              ? '#f59e0b'
              : '#ef4444';

      ctx.save();
      ctx.beginPath();
      ctx.arc(striker.x, striker.y, striker.radius + 9 + power * 18, 0, Math.PI * 2);
      ctx.strokeStyle = powerColor;
      ctx.lineWidth = 3.2;
      ctx.globalAlpha = 0.86;
      ctx.stroke();

      const rearDist = Math.min(pullDist, DRAG_MAX_DISTANCE);
      const rearX = striker.x - ux * rearDist;
      const rearY = striker.y - uy * rearDist;
      ctx.beginPath();
      ctx.moveTo(striker.x, striker.y);
      ctx.lineTo(rearX, rearY);
      ctx.strokeStyle = powerColor;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(rearX, rearY, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = powerColor;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      if (power >= MIN_SHOT_POWER) {
        const arrowLen = 62 + power * 210;
        const pad = 16;
        let clampedLen = arrowLen;
        if (ux > 1e-4) clampedLen = Math.min(clampedLen, (BOARD_SIZE - pad - striker.x) / ux);
        else if (ux < -1e-4) clampedLen = Math.min(clampedLen, (pad - striker.x) / ux);
        if (uy > 1e-4) clampedLen = Math.min(clampedLen, (BOARD_SIZE - pad - striker.y) / uy);
        else if (uy < -1e-4) clampedLen = Math.min(clampedLen, (pad - striker.y) / uy);
        clampedLen = Math.max(striker.radius + 14, clampedLen);
        const tipX = striker.x + ux * clampedLen;
        const tipY = striker.y + uy * clampedLen;

        ctx.beginPath();
        ctx.moveTo(striker.x + ux * (striker.radius + 6), striker.y + uy * (striker.radius + 6));
        ctx.lineTo(tipX, tipY);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.58)';
        ctx.lineWidth = 5.5;
        ctx.lineCap = 'round';
        ctx.setLineDash([8, 7]);
        ctx.stroke();

        ctx.strokeStyle = '#fffbeb';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.setLineDash([]);

        const angle = Math.atan2(uy, ux);
        ctx.beginPath();
        ctx.moveTo(tipX + Math.cos(angle) * 4, tipY + Math.sin(angle) * 4);
        ctx.lineTo(tipX - Math.cos(angle - 0.5) * 13, tipY - Math.sin(angle - 0.5) * 13);
        ctx.lineTo(tipX - Math.cos(angle + 0.5) * 13, tipY - Math.sin(angle + 0.5) * 13);
        ctx.closePath();
        ctx.fillStyle = powerColor;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    } else if (striker && curPhase === 'aiming' && !curDisabled) {
      const isHeld = Boolean(drag);
      ctx.save();
      ctx.beginPath();
      ctx.arc(striker.x, striker.y, striker.radius + (isHeld ? 8 : 6), 0, Math.PI * 2);
      ctx.strokeStyle = isHeld ? '#10b981' : 'rgba(16, 185, 129, 0.72)';
      ctx.lineWidth = isHeld ? 3.2 : 2.4;
      if (!isHeld) {
        ctx.setLineDash([5, 5]);
      }
      ctx.stroke();
      ctx.restore();

      if (drag && drag.mode === 'slide') {
        ctx.save();
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.9)';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const r = striker.radius + 14;
        ctx.beginPath();
        ctx.moveTo(striker.x - r, striker.y - 5);
        ctx.lineTo(striker.x - r - 6, striker.y);
        ctx.lineTo(striker.x - r, striker.y + 5);
        ctx.moveTo(striker.x + r, striker.y - 5);
        ctx.lineTo(striker.x + r + 6, striker.y);
        ctx.lineTo(striker.x + r, striker.y + 5);
        ctx.stroke();
        ctx.restore();
      }
    }

    const upY = curFlipped ? 1 : -1; // Always rise visually upward toward top of screen

    // Pass 1: grounded flat coins (ultra-fast sprite blits)
    let hasAirborne = false;
    for (let i = 0; i < looseCoins.length; i += 1) {
      const p = looseCoins[i];
      if ((p.z ?? 0) > 0.25) {
        hasAirborne = true;
      } else {
        drawPiece(ctx, p.kind, p.x, p.y, p.radius, 1, true);
      }
    }

    // Pass 2: airborne coins sorted by height so upper coins smoothly overlap lower ones
    if (hasAirborne) {
      looseCoins.sort((a, b) => (a.z ?? 0) - (b.z ?? 0));

      // Draw soft detached plywood shadows first (reads cleanly beneath falling tower cascade)
      for (let i = 0; i < looseCoins.length; i += 1) {
        const p = looseCoins[i];
        const z = p.z ?? 0;
        if (z <= 0.25) continue;
        const shadowScale = 1 + Math.min(0.14, z * 0.0028);
        const shadowAlpha = Math.max(0.06, 0.26 - z * 0.0038);
        const sx = p.x + (curFlipped ? -1 : 1) * (1.8 + z * 0.14);
        const sy = p.y + (curFlipped ? -1 : 1) * (2.6 + z * 0.18);
        ctx.beginPath();
        ctx.arc(sx, sy, p.radius * shadowScale, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(12, 8, 4, ${shadowAlpha.toFixed(3)})`;
        ctx.fill();
      }

      // Draw lifted/tilting coin bodies matching intact tower lift & scale 1:1 (zero frame-0 snap!)
      for (let i = 0; i < looseCoins.length; i += 1) {
        const p = looseCoins[i];
        const z = p.z ?? 0;
        if (z <= 0.25) continue;

        const liftY = p.y + upY * z * TOWER_LIFT_PER_Z;
        const visualScale = 1 + Math.min(0.06, z * 0.0012);
        const tilt = p.tilt ?? 0;
        const squashY = Math.max(0.62, Math.abs(Math.cos(tilt)));
        const edgeFill =
          p.kind === 'white'
            ? '#c9b28a'
            : p.kind === 'black'
              ? '#1b140f'
              : '#9f1239';

        ctx.save();
        ctx.translate(p.x, liftY);
        if (Math.abs(tilt) > 0.01) {
          ctx.rotate(tilt * 0.28);
        }
        ctx.scale(visualScale, visualScale * squashY);

        // Visible wooden disc thickness edge underneath elevated coin
        ctx.beginPath();
        ctx.arc(0, -upY * 2.4, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = edgeFill;
        ctx.fill();

        drawPiece(ctx, p.kind, 0, 0, p.radius, 1, false);
        ctx.restore();
      }
    }

    if (stackedCoins.length > 0) {
      stackedCoins.sort((a, b) => (a.stackIndex ?? 0) - (b.stackIndex ?? 0));
      const base = stackedCoins[0];
      const edgeThick = 2.8;

      // Grounded ambient shadow beneath the full coin tower
      ctx.save();
      const shadowGrad = ctx.createRadialGradient(
        base.x + (curFlipped ? -4 : 4),
        base.y + (curFlipped ? -6 : 6),
        base.radius * 0.25,
        base.x + (curFlipped ? -6 : 6),
        base.y + (curFlipped ? -10 : 10),
        base.radius * 2.15,
      );
      shadowGrad.addColorStop(0, 'rgba(12, 8, 4, 0.44)');
      shadowGrad.addColorStop(0.55, 'rgba(12, 8, 4, 0.18)');
      shadowGrad.addColorStop(1, 'rgba(12, 8, 4, 0)');
      ctx.fillStyle = shadowGrad;
      ctx.beginPath();
      ctx.arc(
        base.x + (curFlipped ? -6 : 6),
        base.y + (curFlipped ? -10 : 10),
        base.radius * 2.15,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();

      for (let i = 0; i < stackedCoins.length; i += 1) {
        const coin = stackedCoins[i];
        const z = i * TOWER_COIN_THICKNESS;
        const cy = coin.y + upY * z * TOWER_LIFT_PER_Z;
        const visualScale = 1 + Math.min(0.06, z * 0.0012);
        const r = coin.radius * visualScale;
        const isTop = i === stackedCoins.length - 1;
        const isQueen = coin.kind === 'queen';

        const edgeFill =
          coin.kind === 'white'
            ? '#c9b28a'
            : coin.kind === 'black'
              ? '#1b140f'
              : '#9f1239';
        const rimHighlight =
          coin.kind === 'white'
            ? '#f5ead0'
            : coin.kind === 'black'
              ? '#4b3b30'
              : '#fda4af';

        ctx.beginPath();
        ctx.arc(coin.x, cy - upY * edgeThick * 0.55, r + (isQueen ? 0.45 : 0), 0, Math.PI * 2);
        ctx.fillStyle = edgeFill;
        ctx.fill();
        ctx.strokeStyle = isQueen ? 'rgba(253, 224, 71, 0.9)' : 'rgba(15, 10, 6, 0.42)';
        ctx.lineWidth = isQueen ? 1.5 : 0.8;
        ctx.stroke();

        if (!isTop) {
          ctx.beginPath();
          ctx.arc(coin.x, cy, r + (isQueen ? 0.35 : 0), 0, Math.PI * 2);
          ctx.fillStyle = rimHighlight;
          ctx.fill();
          ctx.strokeStyle = isQueen ? '#fde047' : 'rgba(15, 10, 6, 0.35)';
          ctx.lineWidth = isQueen ? 1.2 : 0.7;
          ctx.stroke();
        } else {
          drawPiece(ctx, coin.kind, coin.x, cy, r, 1, false);
        }
      }
    }

    if (striker) {
      drawPiece(ctx, 'striker', striker.x, striker.y, striker.radius, 1, true);
    }

    ctx.restore();
  }, []);

  useEffect(() => {
    onRegisterDraw?.(renderBoard);
    return () => onRegisterDraw?.(null);
  }, [onRegisterDraw, renderBoard]);

  useEffect(() => {
    renderBoard();
  }, [
    aiAimPreview,
    currentTurn,
    dragTick,
    flipped,
    isInputDisabled,
    pieces,
    pocketingAnims,
    renderBoard,
    renderVersion,
    sizePx,
    themeId,
    themeTick,
    turnPhase,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (turnPhase !== 'aiming' || isInputDisabled) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const striker = pieces.find((p) => p.kind === 'striker');
    if (!striker) return;

    const pt = clientToBoard(e.clientX, e.clientY);
    const by = getBaselineY(currentTurn);
    const distToStriker = Math.hypot(pt.x - striker.x, pt.y - striker.y);

    // Priority 1: grabbed directly on/around the striker -> decide slide vs slingshot aim by swipe direction
    if (distToStriker <= 46) {
      if (e.cancelable) e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Fallback window listeners handle devices/WebViews where pointer capture throws
      }
      dragRef.current = {
        pointerId: e.pointerId,
        mode: 'decide',
        grabbedStriker: true,
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
        anchorX: striker.x,
      };
      setDragTick((v) => v + 1);
      return;
    }

    // Priority 2: tap/swipe anywhere along the active baseline band -> slide striker immediately
    if (
      Math.abs(pt.y - by) <= 36 &&
      pt.x >= BASELINE_MIN_X - 32 &&
      pt.x <= BASELINE_MAX_X + 32
    ) {
      if (e.cancelable) e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Fallback window listeners handle devices/WebViews where pointer capture throws
      }
      onSlideStriker(pt.x);
      dragRef.current = {
        pointerId: e.pointerId,
        mode: 'slide',
        grabbedStriker: false,
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
        anchorX: pt.x,
      };
      setDragTick((v) => v + 1);
    }
  };

  return (
    <div
      ref={wrapperRef}
      data-carrom-theme={themeId}
      data-testid="carrom-board-theme-wrapper"
      className="shrink-0 rounded-[18px]"
      style={{ width: sizePx, height: sizePx }}
    >
      <canvas
        ref={canvasRef}
        data-testid="carrom-board-canvas"
        role="img"
        aria-label="Carrom board"
        onPointerDown={handlePointerDown}
        style={{
          width: sizePx,
          height: sizePx,
          touchAction: 'none',
        }}
        className={`block rounded-[18px] shadow-[0_14px_34px_rgba(4,16,38,0.62)] select-none shrink-0 ${
          isInputDisabled ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
        }`}
      />
    </div>
  );
}
