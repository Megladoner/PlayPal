import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { slingPuckAudio } from './slingPuckAudio';
import { AI_POINTER_ID, type SlingPuckAiDragCallbacks } from './slingPuckAI';
import {
  clampFlickVelocity,
  computeBandLaunchVelocity,
  getSideBandY,
  resolveDraggedPuckPosition,
  updateDragBandArmed,
} from './slingPuckPhysics';
import { getSlingPuckTheme, type SlingPuckThemeDefinition } from './slingPuckThemes';
import {
  BOARD_H,
  BOARD_W,
  DIVIDER_BOTTOM_Y,
  DIVIDER_HALF_THICK,
  DIVIDER_TOP_Y,
  DIVIDER_Y,
  GATE_CORNER_RADIUS,
  GATE_LEFT_CORNER_X,
  GATE_LEFT_X,
  GATE_RIGHT_CORNER_X,
  GATE_RIGHT_X,
  MIN_BAND_STRETCH,
  P1_BAND_Y,
  P2_BAND_Y,
  PLAY_CENTER_X,
  PLAY_H,
  PLAY_MAX_X,
  PLAY_MAX_Y,
  PLAY_MIN_X,
  PLAY_MIN_Y,
  PLAY_W,
  PUCK_RADIUS,
  RAIL_THICKNESS,
  type SlingPuck,
  type SlingPuckEvent,
  type SlingPuckSide,
  type SlingPuckThemeId,
} from './slingPuckTypes';

interface ActiveDrag {
  pointerId: number;
  puckId: number;
  side: SlingPuckSide;
  currentX: number;
  currentY: number;
  lastX: number;
  lastY: number;
  lastMoveMs: number;
  velX: number;
  velY: number;
  bandArmed: boolean;
  engaged: boolean;
  power: number;
  stretch: number;
  dirX: number;
  dirY: number;
  lastPullStep: number;
}

interface BandTwang {
  startMs: number;
  pullDepth: number;
  pullX: number;
}

interface ImpactRipple {
  x: number;
  y: number;
  startMs: number;
  durationMs: number;
  kind: 'puck' | 'wall' | 'gate';
  intensity: number;
}

interface ConfettiSpark {
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  rot0: number;
  vRot: number;
  w: number;
  h: number;
  color: string;
}

interface SlingPuckBoardProps {
  pucksRef: MutableRefObject<SlingPuck[]>;
  draggedPuckIdsRef: MutableRefObject<Set<number>>;
  pendingEventsRef?: MutableRefObject<SlingPuckEvent[]>;
  themeId: SlingPuckThemeId;
  interactive: boolean;
  /** Disable human pointer grabs on the top half (p2) when controlled by the AI */
  disableTopHalf?: boolean;
  /** Restrict human pointer grabs strictly to one logical side (used in Online 1v1) */
  allowedSide?: SlingPuckSide;
  /** Rotate logical coordinates 180° so the local p2 player sits at the bottom */
  mirrorView?: boolean;
  /** Spectator mode hides interactive cursor/grab cues cleanly */
  spectatorMode?: boolean;
  /** Remote player dragged puck IDs per side (rendered straight from 30 Hz compact frames) */
  remoteDraggedPuckIdsRef?: MutableRefObject<Partial<Record<SlingPuckSide, number>>>;
  /** Hook allowing server shot_fx events to trigger remote elastic band twangs */
  externalTwangRef?: MutableRefObject<
    ((side: SlingPuckSide, power: number, stretch: number, x: number) => void) | null
  >;
  /** Local drag lifecycle callbacks for low-latency online sync */
  onLocalDragStart?: (puckId: number, x: number, y: number) => void;
  onLocalDragMove?: (x: number, y: number, vx: number, vy: number) => void;
  onLocalDragEnd?: (
    cancelled: boolean,
    x?: number,
    y?: number,
    vx?: number,
    vy?: number,
  ) => void;
  winnerSide?: SlingPuckSide | null;
  finishStartedAtMs?: number | null;
  onSling: (side: SlingPuckSide) => void;
  /** Direct imperative redraw hook called by the parent 60fps physics loop */
  redrawRef: MutableRefObject<(() => void) | null>;
  /** Shared drag/arm/release hooks allowing the AI to obey exact human band physics */
  externalDragControlRef?: MutableRefObject<SlingPuckAiDragCallbacks | null>;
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = Number.parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function blendHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const k = Math.max(0, Math.min(1, t));
  return `rgb(${Math.round(ar + (br - ar) * k)}, ${Math.round(ag + (bg - ag) * k)}, ${Math.round(ab + (bb - ab) * k)})`;
}

function drawArrowChevron(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dir: -1 | 1,
  halfW: number,
  height: number,
): void {
  ctx.beginPath();
  ctx.moveTo(cx - halfW, cy - dir * height * 0.5);
  ctx.lineTo(cx, cy + dir * height * 0.5);
  ctx.lineTo(cx + halfW, cy - dir * height * 0.5);
  ctx.stroke();
}

const SURFACE_SHADOW_PAD = 32;
const PUCK_SPRITE_HALF = 30; // Logical half-size (radius 24 + shadow + rim padding)

/**
 * Renders the static wooden/felt Sling Puck board surface, outer drop shadow, rails, divider,
 * gate cheeks, lane stripes, arrows, and peg anchors once into an offscreen canvas per theme.
 * Baking the shadow eliminates expensive per-frame `ctx.shadowBlur` software blurs on mobile.
 */
function buildBoardSurfaceCanvas(theme: SlingPuckThemeDefinition): HTMLCanvasElement {
  const scale = 2;
  const totalW = BOARD_W + SURFACE_SHADOW_PAD * 2;
  const totalH = BOARD_H + SURFACE_SHADOW_PAD * 2;
  const off = document.createElement('canvas');
  off.width = totalW * scale;
  off.height = totalH * scale;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  ctx.scale(scale, scale);
  ctx.translate(SURFACE_SHADOW_PAD, SURFACE_SHADOW_PAD);

  // 0. Baked soft outer ambient board shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 10;
  drawRoundedRect(ctx, 2, 2, BOARD_W - 4, BOARD_H - 4, 22);
  ctx.fillStyle = theme.railEnd;
  ctx.fill();
  ctx.restore();

  // 1. Outer wooden frame body
  const railGrad = ctx.createLinearGradient(0, 0, BOARD_W, BOARD_H);
  railGrad.addColorStop(0, theme.railStart);
  railGrad.addColorStop(0.5, theme.railMid);
  railGrad.addColorStop(1, theme.railEnd);
  drawRoundedRect(ctx, 0, 0, BOARD_W, BOARD_H, 22);
  ctx.fillStyle = railGrad;
  ctx.fill();

  // Subtle wood grain along outer rails
  ctx.save();
  drawRoundedRect(ctx, 0, 0, BOARD_W, BOARD_H, 22);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255, 232, 196, 0.05)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < BOARD_W; i += 9) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.bezierCurveTo(i + 5, BOARD_H * 0.3, i - 4, BOARD_H * 0.7, i + 2, BOARD_H);
    ctx.stroke();
  }
  ctx.restore();

  // Outer rail bevel highlight
  drawRoundedRect(ctx, 1.5, 1.5, BOARD_W - 3, BOARD_H - 3, 21);
  ctx.strokeStyle = theme.railBevel;
  ctx.lineWidth = 2;
  ctx.stroke();

  // 2. Interior playing surface
  ctx.save();
  drawRoundedRect(ctx, PLAY_MIN_X, PLAY_MIN_Y, PLAY_W, PLAY_H, 10);
  ctx.clip();

  const surfaceGrad = ctx.createRadialGradient(
    PLAY_CENTER_X,
    DIVIDER_Y,
    30,
    PLAY_CENTER_X,
    DIVIDER_Y,
    PLAY_H * 0.62,
  );
  surfaceGrad.addColorStop(0, theme.boardCenter);
  surfaceGrad.addColorStop(0.65, theme.boardMid);
  surfaceGrad.addColorStop(1, theme.boardEdge);
  ctx.fillStyle = surfaceGrad;
  ctx.fillRect(PLAY_MIN_X, PLAY_MIN_Y, PLAY_W, PLAY_H);

  // Subtle surface grain (long vertical wood fibers or fine woven felt)
  if (theme.surfaceType === 'wood') {
    ctx.strokeStyle = `rgba(${theme.grainRgb}, ${theme.grainAlpha})`;
    ctx.lineWidth = 1.4;
    for (let x = PLAY_MIN_X; x <= PLAY_MAX_X; x += 6) {
      const wave = Math.sin(x * 0.11) * 7;
      ctx.beginPath();
      ctx.moveTo(x, PLAY_MIN_Y);
      ctx.bezierCurveTo(
        x + wave,
        PLAY_MIN_Y + PLAY_H * 0.33,
        x - wave * 0.7,
        PLAY_MIN_Y + PLAY_H * 0.66,
        x + wave * 0.3,
        PLAY_MAX_Y,
      );
      ctx.stroke();
    }
    // Subtle vertical plank join lines
    ctx.strokeStyle = `rgba(${theme.grainRgb}, ${theme.grainAlpha * 1.15})`;
    ctx.lineWidth = 1;
    const planks = 4;
    for (let p = 1; p < planks; p += 1) {
      const px = PLAY_MIN_X + (PLAY_W / planks) * p;
      ctx.beginPath();
      ctx.moveTo(px, PLAY_MIN_Y);
      ctx.lineTo(px, PLAY_MAX_Y);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = `rgba(${theme.grainRgb}, ${theme.grainAlpha})`;
    for (let y = PLAY_MIN_Y; y < PLAY_MAX_Y; y += 8) {
      for (let x = PLAY_MIN_X; x < PLAY_MAX_X; x += 8) {
        if ((x + y) % 16 === 0) {
          ctx.fillRect(x, y, 2, 2);
        }
      }
    }
  }

  // 3. Center gate lane stripe & subtle directional arrows
  const laneHalfW = GATE_RIGHT_X - PLAY_CENTER_X;
  ctx.fillStyle = theme.laneStripeColor;
  ctx.fillRect(PLAY_CENTER_X - laneHalfW, PLAY_MIN_Y, laneHalfW * 2, PLAY_H);

  // Side accent stripes framing the center launch lane
  ctx.strokeStyle = theme.centerLineColor;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([8, 10]);
  ctx.beginPath();
  ctx.moveTo(GATE_LEFT_X, PLAY_MIN_Y + 24);
  ctx.lineTo(GATE_LEFT_X, PLAY_MAX_Y - 24);
  ctx.moveTo(GATE_RIGHT_X, PLAY_MIN_Y + 24);
  ctx.lineTo(GATE_RIGHT_X, PLAY_MAX_Y - 24);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle glowing strip right inside the center gate opening
  const gateGlow = ctx.createRadialGradient(
    PLAY_CENTER_X,
    DIVIDER_Y,
    4,
    PLAY_CENTER_X,
    DIVIDER_Y,
    68,
  );
  gateGlow.addColorStop(0, theme.gateHighlightColor);
  gateGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gateGlow;
  ctx.fillRect(PLAY_CENTER_X - 72, DIVIDER_Y - 68, 144, 136);

  // Directional arrows guiding both players toward the gate
  ctx.strokeStyle = theme.arrowColor;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Bottom half (P1 shoots UP: dir = -1)
  drawArrowChevron(ctx, PLAY_CENTER_X, DIVIDER_Y + 86, -1, 16, 12);
  drawArrowChevron(ctx, PLAY_CENTER_X, DIVIDER_Y + 124, -1, 20, 14);
  drawArrowChevron(ctx, PLAY_CENTER_X, DIVIDER_Y + 166, -1, 16, 12);
  // Top half (P2 shoots DOWN: dir = 1)
  drawArrowChevron(ctx, PLAY_CENTER_X, DIVIDER_Y - 86, 1, 16, 12);
  drawArrowChevron(ctx, PLAY_CENTER_X, DIVIDER_Y - 124, 1, 20, 14);
  drawArrowChevron(ctx, PLAY_CENTER_X, DIVIDER_Y - 166, 1, 16, 12);

  // Subtle sling pocket zone shading behind each elastic band so players read the pull zone
  const p2ZoneGrad = ctx.createLinearGradient(0, PLAY_MIN_Y, 0, P2_BAND_Y);
  p2ZoneGrad.addColorStop(0, 'rgba(0, 0, 0, 0.22)');
  p2ZoneGrad.addColorStop(1, 'rgba(0, 0, 0, 0.05)');
  ctx.fillStyle = p2ZoneGrad;
  ctx.fillRect(PLAY_MIN_X, PLAY_MIN_Y, PLAY_W, P2_BAND_Y - PLAY_MIN_Y);

  const p1ZoneGrad = ctx.createLinearGradient(0, P1_BAND_Y, 0, PLAY_MAX_Y);
  p1ZoneGrad.addColorStop(0, 'rgba(0, 0, 0, 0.05)');
  p1ZoneGrad.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
  ctx.fillStyle = p1ZoneGrad;
  ctx.fillRect(PLAY_MIN_X, P1_BAND_Y, PLAY_W, PLAY_MAX_Y - P1_BAND_Y);

  // Subtle rest-line markers across elastic band zones
  ctx.strokeStyle = theme.centerLineColor;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(PLAY_MIN_X + 12, P1_BAND_Y);
  ctx.lineTo(PLAY_MAX_X - 12, P1_BAND_Y);
  ctx.moveTo(PLAY_MIN_X + 12, P2_BAND_Y);
  ctx.lineTo(PLAY_MAX_X - 12, P2_BAND_Y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Crisp inner wall recessed shadow
  const topShad = ctx.createLinearGradient(0, PLAY_MIN_Y, 0, PLAY_MIN_Y + 16);
  topShad.addColorStop(0, 'rgba(0,0,0,0.4)');
  topShad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topShad;
  ctx.fillRect(PLAY_MIN_X, PLAY_MIN_Y, PLAY_W, 16);

  const botShad = ctx.createLinearGradient(0, PLAY_MAX_Y, 0, PLAY_MAX_Y - 14);
  botShad.addColorStop(0, 'rgba(0,0,0,0.34)');
  botShad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = botShad;
  ctx.fillRect(PLAY_MIN_X, PLAY_MAX_Y - 14, PLAY_W, 14);

  const leftShad = ctx.createLinearGradient(PLAY_MIN_X, 0, PLAY_MIN_X + 14, 0);
  leftShad.addColorStop(0, 'rgba(0,0,0,0.36)');
  leftShad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = leftShad;
  ctx.fillRect(PLAY_MIN_X, PLAY_MIN_Y, 14, PLAY_H);

  const rightShad = ctx.createLinearGradient(PLAY_MAX_X, 0, PLAY_MAX_X - 14, 0);
  rightShad.addColorStop(0, 'rgba(0,0,0,0.36)');
  rightShad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rightShad;
  ctx.fillRect(PLAY_MAX_X - 14, PLAY_MIN_Y, 14, PLAY_H);

  ctx.restore();

  // Inner playing field crisp border edge
  drawRoundedRect(ctx, PLAY_MIN_X, PLAY_MIN_Y, PLAY_W, PLAY_H, 10);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 4. Solid center divider wall with rounded gate cheeks (exact match to collision circles!)
  const drawDividerSegment = (xStart: number, xEnd: number, roundSide: 'right' | 'left') => {
    const r = GATE_CORNER_RADIUS;
    const h = DIVIDER_HALF_THICK * 2;
    const yTop = DIVIDER_TOP_Y;

    // Ground drop shadow under divider bar
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    if (roundSide === 'right') {
      ctx.moveTo(xStart, yTop + 4);
      ctx.lineTo(xEnd, yTop + 4);
      ctx.arc(xEnd, DIVIDER_Y + 4, r, -Math.PI / 2, Math.PI / 2, false);
      ctx.lineTo(xStart, DIVIDER_BOTTOM_Y + 4);
    } else {
      ctx.moveTo(xEnd, yTop + 4);
      ctx.lineTo(xStart, yTop + 4);
      ctx.arc(xStart, DIVIDER_Y + 4, r, -Math.PI / 2, Math.PI / 2, true);
      ctx.lineTo(xEnd, DIVIDER_BOTTOM_Y + 4);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const divGrad = ctx.createLinearGradient(0, yTop, 0, yTop + h);
    divGrad.addColorStop(0, theme.dividerStart);
    divGrad.addColorStop(0.5, theme.dividerMid);
    divGrad.addColorStop(1, theme.dividerEnd);

    ctx.beginPath();
    if (roundSide === 'right') {
      ctx.moveTo(xStart, yTop);
      ctx.lineTo(xEnd, yTop);
      ctx.arc(xEnd, DIVIDER_Y, r, -Math.PI / 2, Math.PI / 2, false);
      ctx.lineTo(xStart, DIVIDER_BOTTOM_Y);
    } else {
      ctx.moveTo(xEnd, yTop);
      ctx.lineTo(xStart, yTop);
      ctx.arc(xStart, DIVIDER_Y, r, -Math.PI / 2, Math.PI / 2, true);
      ctx.lineTo(xEnd, DIVIDER_BOTTOM_Y);
    }
    ctx.closePath();
    ctx.fillStyle = divGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.48)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Top bevel highlight strip along divider
    ctx.strokeStyle = theme.railBevel;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (roundSide === 'right') {
      ctx.moveTo(xStart + 2, yTop + 2.5);
      ctx.lineTo(xEnd - 2, yTop + 2.5);
    } else {
      ctx.moveTo(xStart + 2, yTop + 2.5);
      ctx.lineTo(xEnd - 2, yTop + 2.5);
    }
    ctx.stroke();

    // Subtle brass cap rivet on the gate cheek
    const capX = roundSide === 'right' ? xEnd : xStart;
    ctx.beginPath();
    ctx.arc(capX, DIVIDER_Y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = theme.pegFill;
    ctx.fill();
    ctx.strokeStyle = theme.pegRim;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  };

  drawDividerSegment(PLAY_MIN_X, GATE_LEFT_CORNER_X, 'right');
  drawDividerSegment(GATE_RIGHT_CORNER_X, PLAY_MAX_X, 'left');

  // 5. Corner frame decorative pins
  const corners = [
    [RAIL_THICKNESS * 0.5, RAIL_THICKNESS * 0.5],
    [BOARD_W - RAIL_THICKNESS * 0.5, RAIL_THICKNESS * 0.5],
    [RAIL_THICKNESS * 0.5, BOARD_H - RAIL_THICKNESS * 0.5],
    [BOARD_W - RAIL_THICKNESS * 0.5, BOARD_H - RAIL_THICKNESS * 0.5],
  ];
  for (const [cx, cy] of corners) {
    ctx.beginPath();
    ctx.arc(cx, cy, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = theme.pegFill;
    ctx.fill();
    ctx.strokeStyle = theme.pegRim;
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  return off;
}

function drawElasticBand(
  ctx: CanvasRenderingContext2D,
  side: SlingPuckSide,
  theme: SlingPuckThemeDefinition,
  activeDrag: ActiveDrag | undefined,
  twang: BandTwang | undefined,
  nowMs: number,
): void {
  const bandY = getSideBandY(side);
  const leftAnchorX = PLAY_MIN_X;
  const rightAnchorX = PLAY_MAX_X;
  const baseColor = side === 'p1' ? theme.bandColorP1 : theme.bandColorP2;
  const pullDir = side === 'p1' ? 1 : -1;

  let bandColor = baseColor;
  let lineWidth = 6.5;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (activeDrag && activeDrag.engaged && activeDrag.stretch > 0) {
    // Wrap elastic band smoothly around the curved back rim of the puck
    const power = activeDrag.power;
    bandColor = blendHex(baseColor, theme.bandTensionColor, Math.pow(power, 1.35) * 0.8);
    lineWidth = 6.5 - power * 1.9;

    const backX = -activeDrag.dirX;
    const backY = -activeDrag.dirY;
    const perpX = -activeDrag.dirY;
    const perpY = activeDrag.dirX;
    const rWrap = PUCK_RADIUS + 1.5;

    // Left & right shoulder points on the puck perimeter + curved control point behind tail
    let sh1X = activeDrag.currentX + perpX * rWrap;
    let sh1Y = activeDrag.currentY + perpY * rWrap;
    let sh2X = activeDrag.currentX - perpX * rWrap;
    let sh2Y = activeDrag.currentY - perpY * rWrap;
    // Keep sh1 on the left side and sh2 on the right side so the cord never crosses itself
    if (sh1X > sh2X) {
      [sh1X, sh2X] = [sh2X, sh1X];
      [sh1Y, sh2Y] = [sh2Y, sh1Y];
    }

    const ctrlX = Math.max(
      PLAY_MIN_X + 6,
      Math.min(PLAY_MAX_X - 6, activeDrag.currentX + backX * (rWrap * 1.85)),
    );
    const ctrlY = Math.max(
      PLAY_MIN_Y + 4,
      Math.min(PLAY_MAX_Y - 4, activeDrag.currentY + backY * (rWrap * 1.85)),
    );

    const drawCradledPath = (yOff: number) => {
      ctx.beginPath();
      ctx.moveTo(leftAnchorX, bandY + yOff);
      ctx.lineTo(sh1X, sh1Y + yOff);
      ctx.quadraticCurveTo(ctrlX, ctrlY + yOff, sh2X, sh2Y + yOff);
      ctx.lineTo(rightAnchorX, bandY + yOff);
    };

    // Ground shadow
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.lineWidth = lineWidth + 1;
    drawCradledPath(4);
    ctx.stroke();

    // Main elastic cord
    ctx.strokeStyle = bandColor;
    ctx.lineWidth = lineWidth;
    drawCradledPath(0);
    ctx.stroke();

    // Specular braided highlight thread
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1.6;
    drawCradledPath(-1.2);
    ctx.stroke();
  } else {
    // At rest or snapping forward smoothly from release depth using damped cosine oscillation
    let midOffset = 0;
    let midX = PLAY_CENTER_X;
    if (twang) {
      const ageSec = (nowMs - twang.startMs) / 1000;
      if (ageSec < 0.42) {
        const decay = Math.exp(-ageSec * 10.5);
        midOffset = twang.pullDepth * decay * Math.cos(ageSec * 36) * pullDir;
        midX = PLAY_CENTER_X + (twang.pullX - PLAY_CENTER_X) * decay;
      }
    }

    // Shadow
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(leftAnchorX, bandY + 3.5);
    ctx.quadraticCurveTo(midX, bandY + midOffset + 3.5, rightAnchorX, bandY + 3.5);
    ctx.stroke();

    // Main cord
    ctx.strokeStyle = bandColor;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(leftAnchorX, bandY);
    ctx.quadraticCurveTo(midX, bandY + midOffset, rightAnchorX, bandY);
    ctx.stroke();

    // Specular highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(leftAnchorX + 2, bandY - 1.2);
    ctx.quadraticCurveTo(midX, bandY + midOffset - 1.2, rightAnchorX - 2, bandY - 1.2);
    ctx.stroke();
  }

  // Metallic peg mounts on both side rails anchoring the bungee cord
  for (const pegX of [PLAY_MIN_X - 5, PLAY_MAX_X + 5]) {
    ctx.beginPath();
    ctx.arc(pegX, bandY, 7, 0, Math.PI * 2);
    ctx.fillStyle = theme.pegFill;
    ctx.fill();
    ctx.strokeStyle = theme.pegRim;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pegX - 2, bandY - 2, 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fill();
  }

  ctx.restore();
}

function drawAimPreview(
  ctx: CanvasRenderingContext2D,
  drag: ActiveDrag,
  theme: SlingPuckThemeDefinition,
): void {
  if (!drag.engaged || drag.stretch < MIN_BAND_STRETCH) return;

  const nx = drag.dirX;
  const ny = drag.dirY;
  const lineLen = 68 + drag.power * 165;
  const startX = drag.currentX + nx * (PUCK_RADIUS + 6);
  const startY = drag.currentY + ny * (PUCK_RADIUS + 6);
  const endX = startX + nx * lineLen;
  const endY = startY + ny * lineLen;

  const color = blendHex('#ffffff', theme.bandTensionColor, drag.power * 0.65);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.35 + drag.power * 0.45;
  ctx.lineWidth = 2.6;
  ctx.setLineDash([7, 7]);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(endX, endY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Small chevron arrowhead at preview tip
  const head = 8.5;
  const angle = Math.atan2(ny, nx);
  ctx.beginPath();
  ctx.moveTo(endX - head * Math.cos(angle - 0.52), endY - head * Math.sin(angle - 0.52));
  ctx.lineTo(endX, endY);
  ctx.lineTo(endX - head * Math.cos(angle + 0.52), endY - head * Math.sin(angle + 0.52));
  ctx.stroke();
  ctx.restore();
}

function buildPuckSpriteCanvas(
  theme: SlingPuckThemeDefinition,
  owner: SlingPuckSide,
): HTMLCanvasElement {
  const scale = 2;
  const size = PUCK_SPRITE_HALF * 2;
  const off = document.createElement('canvas');
  off.width = size * scale;
  off.height = size * scale;
  const ctx = off.getContext('2d');
  if (!ctx) return off;
  ctx.scale(scale, scale);
  ctx.translate(PUCK_SPRITE_HALF, PUCK_SPRITE_HALF);

  const isP1 = owner === 'p1';
  const topLight = isP1 ? theme.p1TopLight : theme.p2TopLight;
  const topMid = isP1 ? theme.p1TopMid : theme.p2TopMid;
  const topDark = isP1 ? theme.p1TopDark : theme.p2TopDark;
  const rim = isP1 ? theme.p1Rim : theme.p2Rim;
  const ring = isP1 ? theme.p1Ring : theme.p2Ring;

  // Lower cylindrical thickness rim for 3D wood-puck feel
  ctx.beginPath();
  ctx.arc(0, 2.2, PUCK_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = rim;
  ctx.fill();

  // Main puck body radial shading
  const topGrad = ctx.createRadialGradient(
    -PUCK_RADIUS * 0.32,
    -PUCK_RADIUS * 0.34,
    2,
    0,
    0,
    PUCK_RADIUS * 1.05,
  );
  topGrad.addColorStop(0, topLight);
  topGrad.addColorStop(0.58, topMid);
  topGrad.addColorStop(1, topDark);

  ctx.beginPath();
  ctx.arc(0, 0, PUCK_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = topGrad;
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Turned lathe concentric inner rings
  ctx.beginPath();
  ctx.arc(0, 0, PUCK_RADIUS * 0.72, 0, Math.PI * 2);
  ctx.strokeStyle = ring;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, PUCK_RADIUS * 0.4, 0, Math.PI * 2);
  ctx.strokeStyle = ring;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Crisp top-left specular crescent highlight
  ctx.save();
  ctx.rotate(-0.62);
  ctx.beginPath();
  ctx.ellipse(-1, -PUCK_RADIUS * 0.48, PUCK_RADIUS * 0.38, PUCK_RADIUS * 0.14, 0, 0, Math.PI * 2);
  ctx.fillStyle = isP1 ? 'rgba(255, 255, 255, 0.42)' : 'rgba(255, 255, 255, 0.24)';
  ctx.fill();
  ctx.restore();

  return off;
}

function drawPuck(
  ctx: CanvasRenderingContext2D,
  puck: SlingPuck,
  theme: SlingPuckThemeDefinition,
  sprite: HTMLCanvasElement,
  isDragged: boolean,
): void {
  const isP1 = puck.initialOwner === 'p1';
  const ring = isP1 ? theme.p1Ring : theme.p2Ring;

  ctx.save();

  // Subtle translucent speed wake when sliding fast across the board
  const speedSq = puck.vx * puck.vx + puck.vy * puck.vy;
  if (!isDragged && speedSq > 360 * 360) {
    const speed = Math.sqrt(speedSq);
    const wakeNorm = Math.min(1, (speed - 360) / 1100);
    const nx = puck.vx / speed;
    const ny = puck.vy / speed;
    const wakeLen = PUCK_RADIUS * (0.65 + wakeNorm * 1.15);
    const grad = ctx.createLinearGradient(
      puck.x,
      puck.y,
      puck.x - nx * wakeLen,
      puck.y - ny * wakeLen,
    );
    grad.addColorStop(0, isP1 ? 'rgba(255, 244, 214, 0.16)' : 'rgba(255, 210, 180, 0.14)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = PUCK_RADIUS * 1.35;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(puck.x - nx * 4, puck.y - ny * 4);
    ctx.lineTo(puck.x - nx * wakeLen, puck.y - ny * wakeLen);
    ctx.stroke();
  }

  // Tactile grounded contact drop shadow (slightly offset lower when lifted/dragged)
  const liftOffset = isDragged ? 6 : 3.2;
  ctx.beginPath();
  ctx.arc(puck.x + 1.5, puck.y + liftOffset, PUCK_RADIUS + (isDragged ? 1.5 : 0.4), 0, Math.PI * 2);
  ctx.fillStyle = isDragged ? 'rgba(0, 0, 0, 0.36)' : 'rgba(0, 0, 0, 0.28)';
  ctx.fill();

  const drawX = puck.x;
  const drawY = puck.y - (isDragged ? 1.5 : 0);
  const drawScale = isDragged ? 1.05 : 1;
  const half = PUCK_SPRITE_HALF * drawScale;

  ctx.drawImage(sprite, drawX - half, drawY - half, half * 2, half * 2);

  // Subtle rotating spin marks on bevel so glancing spins read naturally
  const cosA = Math.cos(puck.spinAngle) * drawScale;
  const sinA = Math.sin(puck.spinAngle) * drawScale;
  const rInner = PUCK_RADIUS * 0.45;
  const rOuter = PUCK_RADIUS * 0.66;
  ctx.strokeStyle = ring;
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(drawX + cosA * rInner, drawY + sinA * rInner);
  ctx.lineTo(drawX + cosA * rOuter, drawY + sinA * rOuter);
  ctx.moveTo(drawX - cosA * rInner, drawY - sinA * rInner);
  ctx.lineTo(drawX - cosA * rOuter, drawY - sinA * rOuter);
  ctx.stroke();

  // Subtle active grab halo
  if (isDragged) {
    ctx.beginPath();
    ctx.arc(drawX, drawY, (PUCK_RADIUS + 3.5) * drawScale, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  ctx.restore();
}

const CONFETTI_COLORS = [
  '#fbbf24', // amber
  '#34d399', // emerald
  '#60a5fa', // sky blue
  '#fde047', // bright gold
  '#f472b6', // rose
  '#ffffff', // ivory
] as const;

function createVictoryConfetti(winnerSide: SlingPuckSide): ConfettiSpark[] {
  const sparks: ConfettiSpark[] = [];
  const biasDir = winnerSide === 'p1' ? 1 : -1;
  for (let i = 0; i < 44; i += 1) {
    // Fan outward in a full celebratory burst biased lightly toward the cleared winning half
    const baseAngle = ((i / 44) * Math.PI * 2) + ((i % 3) - 1) * 0.08;
    const speed = 150 + ((i * 73) % 280);
    sparks.push({
      x0: PLAY_CENTER_X + (((i * 29) % 44) - 22),
      y0: DIVIDER_Y + (((i * 17) % 18) - 9),
      vx: Math.cos(baseAngle) * speed * 0.92,
      vy: Math.sin(baseAngle) * speed * 0.88 + biasDir * 70,
      rot0: (i * 0.7) % (Math.PI * 2),
      vRot: ((i % 2 === 0 ? 1 : -1) * (4 + (i % 7))),
      w: 7 + (i % 4),
      h: 4 + (i % 3),
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    });
  }
  return sparks;
}

export function SlingPuckBoard({
  pucksRef,
  draggedPuckIdsRef,
  pendingEventsRef,
  themeId,
  interactive,
  disableTopHalf = false,
  allowedSide,
  mirrorView = false,
  spectatorMode = false,
  remoteDraggedPuckIdsRef,
  externalTwangRef,
  onLocalDragStart,
  onLocalDragMove,
  onLocalDragEnd,
  winnerSide = null,
  finishStartedAtMs = null,
  onSling,
  redrawRef,
  externalDragControlRef,
}: SlingPuckBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const surfaceCacheRef = useRef<{
    themeId: SlingPuckThemeId;
    canvas: HTMLCanvasElement;
    p1Sprite: HTMLCanvasElement;
    p2Sprite: HTMLCanvasElement;
  } | null>(null);
  const activeDragsRef = useRef<Map<number, ActiveDrag>>(new Map());
  const bandTwangsRef = useRef<Partial<Record<SlingPuckSide, BandTwang>>>({});
  const impactRipplesRef = useRef<ImpactRipple[]>([]);
  const confettiCacheRef = useRef<{ key: number; sparks: ConfettiSpark[] } | null>(null);
  const twangRafRef = useRef<number | null>(null);
  const transformRef = useRef<{ scale: number; offsetX: number; offsetY: number }>({
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  });
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const mirrorViewRef = useRef(mirrorView);
  mirrorViewRef.current = mirrorView;
  const allowedSideRef = useRef(allowedSide);
  allowedSideRef.current = allowedSide;
  const onLocalDragStartRef = useRef(onLocalDragStart);
  const onLocalDragMoveRef = useRef(onLocalDragMove);
  const onLocalDragEndRef = useRef(onLocalDragEnd);
  onLocalDragStartRef.current = onLocalDragStart;
  onLocalDragMoveRef.current = onLocalDragMove;
  onLocalDragEndRef.current = onLocalDragEnd;

  const theme = getSlingPuckTheme(themeId);

  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;
    if (cssW <= 0 || cssH <= 0) return;

    const nowMs = performance.now();

    // Drain queued physics collision/gate events into subtle impact ripples
    if (pendingEventsRef && pendingEventsRef.current.length > 0) {
      const queued = pendingEventsRef.current;
      for (let i = 0; i < queued.length; i += 1) {
        const ev = queued[i];
        if (ev.intensity < 0.14 && ev.type !== 'gate_cross') continue;
        impactRipplesRef.current.push({
          x: ev.x,
          y: ev.y,
          startMs: nowMs,
          durationMs: ev.type === 'gate_cross' ? 220 : 150,
          kind:
            ev.type === 'puck_hit'
              ? 'puck'
              : ev.type === 'gate_cross'
                ? 'gate'
                : 'wall',
          intensity: ev.intensity,
        });
      }
      pendingEventsRef.current = [];
      if (impactRipplesRef.current.length > 18) {
        impactRipplesRef.current.splice(0, impactRipplesRef.current.length - 18);
      }
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // Fill portrait viewport edge-to-edge while preserving board aspect ratio
    const pad = 1;
    const scale = Math.min((cssW - pad * 2) / BOARD_W, (cssH - pad * 2) / BOARD_H);
    const offsetX = (cssW - BOARD_W * scale) * 0.5;
    const offsetY = (cssH - BOARD_H * scale) * 0.5;
    transformRef.current = { scale, offsetX, offsetY };

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    if (mirrorView) {
      ctx.translate(BOARD_W, BOARD_H);
      ctx.scale(-1, -1);
    }

    // Cached offscreen board surface (with baked outer drop shadow) and puck sprites
    if (!surfaceCacheRef.current || surfaceCacheRef.current.themeId !== themeId) {
      surfaceCacheRef.current = {
        themeId,
        canvas: buildBoardSurfaceCanvas(theme),
        p1Sprite: buildPuckSpriteCanvas(theme, 'p1'),
        p2Sprite: buildPuckSpriteCanvas(theme, 'p2'),
      };
    }

    const cache = surfaceCacheRef.current;
    ctx.drawImage(
      cache.canvas,
      -SURFACE_SHADOW_PAD,
      -SURFACE_SHADOW_PAD,
      BOARD_W + SURFACE_SHADOW_PAD * 2,
      BOARD_H + SURFACE_SHADOW_PAD * 2,
    );

    // Victory cleared-half illumination sweep during end-of-match finish beat
    if (winnerSide && finishStartedAtMs !== null) {
      const winAgeSec = Math.max(0, (nowMs - finishStartedAtMs) / 1000);
      const pulse = 0.22 + 0.08 * Math.sin(winAgeSec * 7.5);
      const fadeIn = Math.min(1, winAgeSec / 0.22);
      const halfY = winnerSide === 'p1' ? DIVIDER_BOTTOM_Y : PLAY_MIN_Y;
      const halfH = winnerSide === 'p1' ? PLAY_MAX_Y - DIVIDER_BOTTOM_Y : DIVIDER_TOP_Y - PLAY_MIN_Y;
      const glowCenterY = winnerSide === 'p1' ? DIVIDER_Y + halfH * 0.45 : DIVIDER_Y - halfH * 0.45;
      const winGlow = ctx.createRadialGradient(
        PLAY_CENTER_X,
        glowCenterY,
        16,
        PLAY_CENTER_X,
        glowCenterY,
        halfH * 0.85,
      );
      winGlow.addColorStop(0, `rgba(251, 191, 36, ${(pulse * fadeIn).toFixed(3)})`);
      winGlow.addColorStop(0.55, `rgba(52, 211, 153, ${(pulse * 0.65 * fadeIn).toFixed(3)})`);
      winGlow.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.save();
      ctx.fillStyle = winGlow;
      ctx.fillRect(PLAY_MIN_X, halfY, PLAY_W, halfH);

      // Subtle glowing pulse through the center gate
      const gateRingT = Math.min(1, winAgeSec / 0.55);
      ctx.beginPath();
      ctx.arc(PLAY_CENTER_X, DIVIDER_Y, 18 + gateRingT * 46, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(253, 224, 71, ${((1 - gateRingT) * 0.85).toFixed(3)})`;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    }

    // Only engage a side's elastic band when a dragged puck is actually BEHIND that band line
    let p1Drag: ActiveDrag | undefined;
    let p2Drag: ActiveDrag | undefined;
    const allAimDrags: ActiveDrag[] = [];
    for (const drag of activeDragsRef.current.values()) {
      if (!drag.engaged) continue;
      allAimDrags.push(drag);
      if (drag.side === 'p1' && (!p1Drag || drag.stretch >= p1Drag.stretch)) {
        p1Drag = drag;
      } else if (drag.side === 'p2' && (!p2Drag || drag.stretch >= p2Drag.stretch)) {
        p2Drag = drag;
      }
    }

    // Synthesize remote player drag visuals directly from 30 Hz compact frame positions
    const pucks = pucksRef.current;
    const remoteDrags = remoteDraggedPuckIdsRef?.current;
    if (remoteDrags) {
      for (const side of ['p1', 'p2'] as const) {
        const existing = side === 'p1' ? p1Drag : p2Drag;
        const rId = remoteDrags[side];
        if (existing || typeof rId !== 'number') continue;
        const rPuck = pucks.find((p) => p.id === rId);
        if (!rPuck || rPuck.side !== side) continue;
        const launch = computeBandLaunchVelocity(side, rPuck.x, rPuck.y);
        if (!launch.engaged) continue;
        const synth: ActiveDrag = {
          pointerId: -999,
          puckId: rPuck.id,
          side,
          currentX: rPuck.x,
          currentY: rPuck.y,
          lastX: rPuck.x,
          lastY: rPuck.y,
          lastMoveMs: nowMs,
          velX: 0,
          velY: 0,
          bandArmed: true,
          engaged: true,
          power: launch.power,
          stretch: launch.stretch,
          dirX: launch.dirX,
          dirY: launch.dirY,
          lastPullStep: 0,
        };
        if (side === 'p1') p1Drag = synth;
        else p2Drag = synth;
        allAimDrags.push(synth);
      }
    }

    drawElasticBand(ctx, 'p1', theme, p1Drag, bandTwangsRef.current.p1, nowMs);
    drawElasticBand(ctx, 'p2', theme, p2Drag, bandTwangsRef.current.p2, nowMs);

    // Subtle forward aim previews ONLY for pucks stretched behind their band line
    for (let i = 0; i < allAimDrags.length; i += 1) {
      drawAimPreview(ctx, allAimDrags[i], theme);
    }

    // Crisp transient collision & gate-cross ripples
    if (impactRipplesRef.current.length > 0) {
      const alive: ImpactRipple[] = [];
      for (let i = 0; i < impactRipplesRef.current.length; i += 1) {
        const rip = impactRipplesRef.current[i];
        const t = (nowMs - rip.startMs) / rip.durationMs;
        if (t >= 1) continue;
        alive.push(rip);
        const alpha = (1 - t) * (rip.kind === 'gate' ? 0.55 : 0.45 * Math.max(0.4, rip.intensity));
        const rad =
          rip.kind === 'gate'
            ? 14 + t * 24
            : 6 + t * (16 + rip.intensity * 10);
        ctx.save();
        ctx.beginPath();
        ctx.arc(rip.x, rip.y, rad, 0, Math.PI * 2);
        ctx.strokeStyle =
          rip.kind === 'gate'
            ? `rgba(110, 231, 183, ${alpha.toFixed(3)})`
            : rip.kind === 'puck'
              ? `rgba(254, 240, 138, ${alpha.toFixed(3)})`
              : `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
        ctx.lineWidth = rip.kind === 'gate' ? 2.5 : 2;
        ctx.stroke();
        ctx.restore();
      }
      impactRipplesRef.current = alive;
    }

    // Render resting pucks first, then actively dragged pucks on top for crisp depth
    const draggedIds = draggedPuckIdsRef.current;
    const isPuckDraggedVisual = (id: number) =>
      draggedIds.has(id) ||
      (remoteDrags !== undefined && (remoteDrags.p1 === id || remoteDrags.p2 === id));
    for (let i = 0; i < pucks.length; i += 1) {
      const p = pucks[i];
      if (!isPuckDraggedVisual(p.id)) {
        const sprite = p.initialOwner === 'p1' ? cache.p1Sprite : cache.p2Sprite;
        drawPuck(ctx, p, theme, sprite, false);
      }
    }
    for (let i = 0; i < pucks.length; i += 1) {
      const p = pucks[i];
      if (isPuckDraggedVisual(p.id)) {
        const sprite = p.initialOwner === 'p1' ? cache.p1Sprite : cache.p2Sprite;
        drawPuck(ctx, p, theme, sprite, true);
      }
    }

    // Celebratory gate confetti burst on win
    if (winnerSide && finishStartedAtMs !== null) {
      if (!confettiCacheRef.current || confettiCacheRef.current.key !== finishStartedAtMs) {
        confettiCacheRef.current = {
          key: finishStartedAtMs,
          sparks: createVictoryConfetti(winnerSide),
        };
      }
      const ageSec = Math.max(0, (nowMs - finishStartedAtMs) / 1000);
      if (ageSec < 1.6) {
        const drag = 1.6;
        const factor = (1 - Math.exp(-drag * ageSec)) / drag;
        const alpha = ageSec < 1.05 ? 1 : Math.max(0, 1 - (ageSec - 1.05) / 0.55);
        const sparks = confettiCacheRef.current.sparks;
        ctx.save();
        for (let i = 0; i < sparks.length; i += 1) {
          const sp = sparks[i];
          const sx = sp.x0 + sp.vx * factor;
          const sy = sp.y0 + sp.vy * factor + 75 * ageSec * ageSec;
          const rot = sp.rot0 + sp.vRot * ageSec;
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(rot);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = sp.color;
          ctx.fillRect(-sp.w * 0.5, -sp.h * 0.5, sp.w, sp.h);
          ctx.restore();
        }
        ctx.restore();
      }
    }

    ctx.restore();
  }, [
    draggedPuckIdsRef,
    finishStartedAtMs,
    mirrorView,
    pendingEventsRef,
    pucksRef,
    remoteDraggedPuckIdsRef,
    theme,
    themeId,
    winnerSide,
  ]);

  const scheduleTwangAnimation = useCallback(() => {
    // During active gameplay the parent 60fps loop already redraws every frame; only run fallback RAF at gameover
    if (interactive || twangRafRef.current !== null) return;
    const tick = () => {
      const now = performance.now();
      const hasActiveTwang = (['p1', 'p2'] as const).some((s) => {
        const tw = bandTwangsRef.current[s];
        return tw && now - tw.startMs < 440;
      });
      renderFrame();
      if (hasActiveTwang) {
        twangRafRef.current = requestAnimationFrame(tick);
      } else {
        twangRafRef.current = null;
      }
    };
    twangRafRef.current = requestAnimationFrame(tick);
  }, [interactive, renderFrame]);

  // Clear active drags whenever board becomes non-interactive (countdown or gameover)
  useEffect(() => {
    if (!interactive) {
      activeDragsRef.current.clear();
      draggedPuckIdsRef.current.clear();
      renderFrame();
    }
  }, [draggedPuckIdsRef, interactive, renderFrame]);

  useEffect(() => {
    return () => {
      if (twangRafRef.current !== null) {
        cancelAnimationFrame(twangRafRef.current);
        twangRafRef.current = null;
      }
    };
  }, []);

  // Size canvas cleanly to container via ResizeObserver
  useLayoutEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      renderFrame();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => ro.disconnect();
  }, [renderFrame]);

  // Expose imperative renderFrame hook to the parent RAF physics loop (zero React re-renders!)
  useEffect(() => {
    redrawRef.current = renderFrame;
    renderFrame();
    return () => {
      if (redrawRef.current === renderFrame) {
        redrawRef.current = null;
      }
    };
  }, [redrawRef, renderFrame]);

  // Expose remote elastic band twang trigger for online shot_fx events
  useEffect(() => {
    if (!externalTwangRef) return;
    const trigger = (side: SlingPuckSide, power: number, stretch: number, x: number) => {
      slingPuckAudio.playTwang(power);
      bandTwangsRef.current[side] = {
        startMs: performance.now(),
        pullDepth: stretch + PUCK_RADIUS,
        pullX: x,
      };
      scheduleTwangAnimation();
    };
    externalTwangRef.current = trigger;
    return () => {
      if (externalTwangRef.current === trigger) {
        externalTwangRef.current = null;
      }
    };
  }, [externalTwangRef, scheduleTwangAnimation]);

  const toLogicalCoords = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const { scale, offsetX, offsetY } = transformRef.current;
    if (scale <= 0) return null;
    const lx = (clientX - rect.left - offsetX) / scale;
    const ly = (clientY - rect.top - offsetY) / scale;
    if (mirrorViewRef.current) {
      return { x: BOARD_W - lx, y: BOARD_H - ly };
    }
    return { x: lx, y: ly };
  }, []);

  const startPuckDrag = useCallback(
    (pointerId: number, puck: SlingPuck): boolean => {
      if (!interactiveRef.current) return false;
      if (draggedPuckIdsRef.current.has(puck.id)) return false;

      puck.vx = 0;
      puck.vy = 0;
      draggedPuckIdsRef.current.add(puck.id);

      const nowMs = performance.now();
      const bandArmed = updateDragBandArmed(puck.side, puck.y, false);
      const initialLaunch = computeBandLaunchVelocity(puck.side, puck.x, puck.y);
      const initiallyEngaged = bandArmed && initialLaunch.engaged;
      activeDragsRef.current.set(pointerId, {
        pointerId,
        puckId: puck.id,
        side: puck.side,
        currentX: puck.x,
        currentY: puck.y,
        lastX: puck.x,
        lastY: puck.y,
        lastMoveMs: nowMs,
        velX: 0,
        velY: 0,
        bandArmed,
        engaged: initiallyEngaged,
        power: initiallyEngaged ? initialLaunch.power : 0,
        stretch: initiallyEngaged ? initialLaunch.stretch : 0,
        dirX: initialLaunch.dirX,
        dirY: initialLaunch.dirY,
        lastPullStep: 0,
      });

      if (pointerId !== AI_POINTER_ID) {
        onLocalDragStartRef.current?.(puck.id, puck.x, puck.y);
      }

      return true;
    },
    [draggedPuckIdsRef],
  );

  const movePuckDrag = useCallback(
    (
      pointerId: number,
      targetX: number,
      targetY: number,
      explicitVel?: { vx: number; vy: number },
    ): boolean => {
      const drag = activeDragsRef.current.get(pointerId);
      if (!drag || !interactiveRef.current) return false;

      const puck = pucksRef.current.find((p) => p.id === drag.puckId);
      if (!puck || puck.side !== drag.side) {
        activeDragsRef.current.delete(pointerId);
        draggedPuckIdsRef.current.delete(drag.puckId);
        return false;
      }

      const nowMs = performance.now();
      if (explicitVel) {
        drag.velX = explicitVel.vx;
        drag.velY = explicitVel.vy;
      } else {
        const dtSec = (nowMs - drag.lastMoveMs) / 1000;
        if (dtSec > 0.12) {
          drag.velX = 0;
          drag.velY = 0;
        } else if (dtSec >= 0.004) {
          const instVx = (targetX - drag.lastX) / dtSec;
          const instVy = (targetY - drag.lastY) / dtSec;
          drag.velX = drag.velX * 0.35 + instVx * 0.65;
          drag.velY = drag.velY * 0.35 + instVy * 0.65;
        }
      }

      const resolvedPuck = resolveDraggedPuckPosition(
        pucksRef.current,
        drag.puckId,
        targetX,
        targetY,
        draggedPuckIdsRef.current,
        drag.velX,
        drag.velY,
      );
      if (!resolvedPuck) return false;

      drag.lastX = resolvedPuck.x;
      drag.lastY = resolvedPuck.y;
      drag.lastMoveMs = nowMs;
      drag.currentX = resolvedPuck.x;
      drag.currentY = resolvedPuck.y;

      drag.bandArmed = updateDragBandArmed(drag.side, resolvedPuck.y, drag.bandArmed);
      const launch = computeBandLaunchVelocity(drag.side, resolvedPuck.x, resolvedPuck.y);
      const isEngaged = drag.bandArmed && launch.engaged;
      drag.engaged = isEngaged;
      drag.power = isEngaged ? launch.power : 0;
      drag.stretch = isEngaged ? launch.stretch : 0;
      drag.dirX = launch.dirX;
      drag.dirY = launch.dirY;

      if (isEngaged) {
        const step = Math.floor(launch.power * 4);
        if (step > drag.lastPullStep && step > 0) {
          drag.lastPullStep = step;
          // Keep tactile pull ticks strictly for human thumb drags (avoids AI audio spam)
          if (pointerId !== AI_POINTER_ID) {
            slingPuckAudio.playPullTick(launch.power);
          }
        } else if (step < drag.lastPullStep) {
          drag.lastPullStep = step;
        }
      } else {
        drag.lastPullStep = 0;
      }

      if (pointerId !== AI_POINTER_ID) {
        onLocalDragMoveRef.current?.(resolvedPuck.x, resolvedPuck.y, drag.velX, drag.velY);
      }

      return true;
    },
    [draggedPuckIdsRef, pucksRef],
  );

  const releasePointer = useCallback(
    (pointerId: number, cancelled: boolean, shouldRender = true): boolean => {
      const drag = activeDragsRef.current.get(pointerId);
      if (!drag) return false;
      activeDragsRef.current.delete(pointerId);
      draggedPuckIdsRef.current.delete(drag.puckId);

      const puck = pucksRef.current.find((p) => p.id === drag.puckId);
      if (!puck || cancelled || puck.side !== drag.side) {
        if (pointerId !== AI_POINTER_ID) {
          onLocalDragEndRef.current?.(true, drag.currentX, drag.currentY, 0, 0);
        }
        if (shouldRender) renderFrame();
        return false;
      }

      const launch = computeBandLaunchVelocity(drag.side, puck.x, puck.y);

      if (drag.bandArmed && launch.canLaunch) {
        puck.vx = launch.vx;
        puck.vy = launch.vy;
        slingPuckAudio.playTwang(launch.power);

        bandTwangsRef.current[drag.side] = {
          startMs: performance.now(),
          pullDepth: launch.stretch + PUCK_RADIUS,
          pullX: drag.currentX,
        };
        scheduleTwangAnimation();
        if (pointerId !== AI_POINTER_ID) {
          onLocalDragEndRef.current?.(false, puck.x, puck.y, drag.velX, drag.velY);
        }
        onSling(drag.side);
        return true;
      }
      if (!drag.bandArmed || !launch.engaged) {
        // Released in front of the band OR moved freely behind without arming: gentle flick only
        const ageMs = performance.now() - drag.lastMoveMs;
        if (ageMs < 90) {
          const flick = clampFlickVelocity(drag.velX, drag.velY);
          puck.vx = flick.vx;
          puck.vy = flick.vy;
        }
      }
      if (pointerId !== AI_POINTER_ID) {
        onLocalDragEndRef.current?.(false, puck.x, puck.y, drag.velX, drag.velY);
      }
      if (shouldRender) renderFrame();
      return false;
    },
    [draggedPuckIdsRef, onSling, pucksRef, renderFrame, scheduleTwangAnimation],
  );

  // Expose imperative drag controls so Vs AI plays through the exact same band rules & visuals
  useEffect(() => {
    if (!externalDragControlRef) return;
    const controls: SlingPuckAiDragCallbacks = {
      startDrag: (pointerId, puckId) => {
        if (!interactiveRef.current) return false;
        const puck = pucksRef.current.find((p) => p.id === puckId);
        if (!puck || puck.side !== 'p2') return false;
        return startPuckDrag(pointerId, puck);
      },
      moveDrag: (pointerId, x, y, velX = 0, velY = 0) => {
        return movePuckDrag(pointerId, x, y, { vx: velX, vy: velY });
      },
      endDrag: (pointerId, cancelled = false) => {
        return releasePointer(pointerId, cancelled, false);
      },
    };
    externalDragControlRef.current = controls;
    return () => {
      if (externalDragControlRef.current === controls) {
        externalDragControlRef.current = null;
      }
    };
  }, [externalDragControlRef, movePuckDrag, pucksRef, releasePointer, startPuckDrag]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    slingPuckAudio.unlock();

    const pt = toLogicalCoords(e.clientX, e.clientY);
    if (!pt) return;

    const pointerHalf: SlingPuckSide = pt.y > DIVIDER_Y ? 'p1' : 'p2';
    // In Vs AI mode, ignore human pointer grabs on the AI's top half
    if (disableTopHalf && pointerHalf === 'p2') return;
    // In Online 1v1 mode, allow grabs only on the local player's assigned logical side
    if (allowedSideRef.current && pointerHalf !== allowedSideRef.current) return;

    // Pick closest non-dragged puck within generous thumb grab radius
    const hitRadius = PUCK_RADIUS * 1.48;
    const pucks = pucksRef.current;
    let bestPuck: SlingPuck | null = null;
    let bestDistSq = hitRadius * hitRadius;

    for (let i = 0; i < pucks.length; i += 1) {
      const p = pucks[i];
      if (draggedPuckIdsRef.current.has(p.id)) continue;
      if (
        remoteDraggedPuckIdsRef?.current &&
        (remoteDraggedPuckIdsRef.current.p1 === p.id ||
          remoteDraggedPuckIdsRef.current.p2 === p.id)
      ) {
        continue;
      }
      // Players can only grab pucks sitting on their own half
      if (p.side !== pointerHalf) continue;

      const dSq = (pt.x - p.x) * (pt.x - p.x) + (pt.y - p.y) * (pt.y - p.y);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestPuck = p;
      }
    }

    if (!bestPuck) return;

    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }

    if (startPuckDrag(e.pointerId, bestPuck)) {
      renderFrame();
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!activeDragsRef.current.has(e.pointerId) || !interactive) return;

    const pt = toLogicalCoords(e.clientX, e.clientY);
    if (!pt) return;

    if (movePuckDrag(e.pointerId, pt.x, pt.y)) {
      renderFrame();
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    releasePointer(e.pointerId, false);
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    releasePointer(e.pointerId, true);
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex items-center justify-center select-none"
    >
      <canvas
        ref={canvasRef}
        data-testid="slingpuck-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={(e) => releasePointer(e.pointerId, true)}
        className={`w-full h-full block touch-none ${
          spectatorMode || !interactive
            ? 'cursor-default'
            : 'cursor-grab active:cursor-grabbing'
        }`}
        style={{ touchAction: 'none' }}
      />
    </div>
  );
}
