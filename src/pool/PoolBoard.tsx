import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { castAim } from './poolPhysics';
import { OUTER_H, OUTER_W, RAIL, drawTable, paintBall, roll, type Orientation } from './poolRender';
import { isValidCuePosition } from './poolRules';
import { getPoolTheme } from './poolThemes';
import { BALL_R, TABLE_H, TABLE_W, type Ball, type BallInHand, type PoolThemeId } from './poolTypes';

export interface BoardLive {
  balls: Ball[];
  rolling: boolean;
  angle: number;
  power: number;
}

interface PoolBoardProps {
  liveRef: RefObject<BoardLive>;
  themeId: PoolThemeId;
  ballInHand: BallInHand;
  disabled: boolean;
  onAim: (angle: number) => void;
  onPlaceCue: (x: number, y: number) => void;
}

interface Sprite {
  canvas: HTMLCanvasElement;
  orientation: Orientation;
  key: string;
}

export function PoolBoard({ liveRef, themeId, ballInHand, disabled, onAim, onPlaceCue }: PoolBoardProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef({ scale: 1, turned: false });
  const dragRef = useRef<{ id: number; mode: 'aim' | 'place'; x: number; y: number } | null>(null);
  const propsRef = useRef({ ballInHand, disabled });
  propsRef.current = { ballInHand, disabled };

  useEffect(() => {
    const wrap = wrapRef.current!;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const table = document.createElement('canvas');
    const sprites = new Map<number, Sprite>();
    const theme = getPoolTheme(themeId);
    let pixel = 1; // device pixels per table unit

    const resize = () => {
      const { width, height } = wrap.getBoundingClientRect();
      if (width < 10 || height < 10) return;
      const flat = Math.min(width / OUTER_W, height / OUTER_H);
      const tall = Math.min(width / OUTER_H, height / OUTER_W);
      const turned = tall > flat * 1.15;
      const scale = turned ? tall : flat;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const cssW = (turned ? OUTER_H : OUTER_W) * scale;
      const cssH = (turned ? OUTER_W : OUTER_H) * scale;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      viewRef.current = { scale, turned };
      pixel = scale * dpr;
      table.width = canvas.width;
      table.height = canvas.height;
      const tctx = table.getContext('2d')!;
      orient(tctx);
      drawTable(tctx, theme);
      sprites.forEach((s) => (s.key = ''));
    };

    // Table units -> device pixels. Portrait turns the table so the break is shot upwards.
    const orient = (c: CanvasRenderingContext2D) => {
      const { turned } = viewRef.current;
      if (turned) c.setTransform(0, -pixel, pixel, 0, RAIL * pixel, (TABLE_W + RAIL) * pixel);
      else c.setTransform(pixel, 0, 0, pixel, RAIL * pixel, RAIL * pixel);
    };

    const line = (points: number[], color: string, width: number, dash: number[] = []) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(points[0]!, points[1]!);
      ctx.lineTo(points[2]!, points[3]!);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    const ring = (x: number, y: number, color: string, r = BALL_R) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
    };

    const draw = () => {
      const live = liveRef.current!;
      const { turned } = viewRef.current;
      const { ballInHand: inHand, disabled: locked } = propsRef.current;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(table, 0, 0);
      orient(ctx);
      const size = Math.max(16, Math.min(72, Math.round(BALL_R * 2 * pixel)));
      const drag = dragRef.current;
      for (const b of live.balls) {
        let sprite = sprites.get(b.id);
        if (!sprite) {
          sprite = {
            canvas: document.createElement('canvas'),
            orientation: { axis: [0, 1, 0], face: [0, 0, 1], x: b.x, y: b.y },
            key: '',
          };
          sprites.set(b.id, sprite);
        }
        const moved = roll(sprite.orientation, b.x, b.y);
        if (b.pocketed) continue;
        const key = `${size}${turned}`;
        if (moved || sprite.key !== key) {
          paintBall(sprite.canvas, b.id, sprite.orientation, size, turned);
          sprite.key = key;
        }
        const placing = b.id === 0 && drag?.mode === 'place';
        const x = placing ? drag.x : b.x;
        const y = placing ? drag.y : b.y;
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.arc(x + 4, y + 5, BALL_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(x, y);
        if (turned) ctx.rotate(Math.PI / 2); // keep the lighting upright
        ctx.globalAlpha = placing ? 0.8 : 1;
        ctx.drawImage(sprite.canvas, -BALL_R, -BALL_R, BALL_R * 2, BALL_R * 2);
        ctx.restore();
      }

      const cue = live.balls.find((b) => b.id === 0)!;
      if (inHand !== 'none' && !locked && !cue.pocketed) {
        const x = drag?.mode === 'place' ? drag.x : cue.x;
        const y = drag?.mode === 'place' ? drag.y : cue.y;
        const ok = isValidCuePosition(live.balls, x, y, inHand === 'kitchen');
        const pulse = 4 + Math.sin(performance.now() / 180) * 2;
        ring(x, y, ok ? '#fde68a' : '#fb7185', BALL_R + pulse);
      }

      if (!live.rolling && !locked && !cue.pocketed && drag?.mode !== 'place') {
        const hit = castAim(live.balls, live.angle);
        line([cue.x, cue.y, hit.x, hit.y], 'rgba(255,255,255,0.75)', 2, [9, 7]);
        ring(hit.x, hit.y, 'rgba(255,255,255,0.85)');
        if (hit.target) {
          const dx = hit.target.x - hit.x;
          const dy = hit.target.y - hit.y;
          const d = Math.hypot(dx, dy) || 1;
          line(
            [hit.target.x, hit.target.y, hit.target.x + (dx / d) * 55, hit.target.y + (dy / d) * 55],
            '#fde68a', 3,
          );
        }
        // Cue stick, pulled back with power.
        ctx.save();
        ctx.translate(cue.x, cue.y);
        ctx.rotate(live.angle + Math.PI);
        const start = BALL_R + 6 + live.power * 90;
        ctx.lineCap = 'round';
        line([start + 5, 4, start + 300, 8], 'rgba(0,0,0,0.25)', 8);
        line([start, 0, start + 7, 0], '#3b82c4', 5);
        line([start + 6, 0, start + 14, 0], '#f4efe0', 5.5);
        line([start + 14, 0, start + 205, 0], '#d9a865', 7);
        line([start + 205, 0, start + 300, 0], '#3a1d10', 9);
        ctx.restore();
      }
    };

    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    resize();
    let raf = requestAnimationFrame(function frame() {
      draw();
      raf = requestAnimationFrame(frame);
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [liveRef, themeId]);

  const toTable = (e: PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const { scale, turned } = viewRef.current;
    const vx = (e.clientX - rect.left) / scale - RAIL;
    const vy = (e.clientY - rect.top) / scale - RAIL;
    return turned ? { x: TABLE_W - vy, y: vx } : { x: vx, y: vy };
  };

  const clampToTable = (x: number, y: number) => ({
    x: Math.min(TABLE_W - BALL_R, Math.max(BALL_R, x)),
    y: Math.min(TABLE_H - BALL_R, Math.max(BALL_R, y)),
  });

  const move = (e: PointerEvent) => {
    const drag = dragRef.current;
    const live = liveRef.current!;
    if (!drag || drag.id !== e.pointerId || live.rolling) return;
    const p = toTable(e);
    if (drag.mode === 'place') {
      Object.assign(drag, clampToTable(p.x, p.y));
      return;
    }
    const cue = live.balls[0]!;
    if (Math.hypot(p.x - cue.x, p.y - cue.y) > BALL_R) onAim(Math.atan2(p.y - cue.y, p.x - cue.x));
  };

  const end = (e: PointerEvent, commit: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    if (drag.mode === 'place' && commit) onPlaceCue(drag.x, drag.y);
    dragRef.current = null;
  };

  return (
    <div ref={wrapRef} className="w-full h-full min-h-0 min-w-0 flex items-center justify-center overflow-hidden">
      <canvas
        ref={canvasRef}
        data-testid="pool-canvas"
        role="img"
        aria-label="Pool table. Drag to aim; use the power bar to shoot."
        className="touch-none select-none"
        onPointerDown={(e) => {
          if (disabled || dragRef.current || liveRef.current!.rolling) return;
          const p = toTable(e);
          const cue = liveRef.current!.balls[0]!;
          // Generous finger-sized grab area for placing the cue ball.
          const grab = Math.max(BALL_R * 2.5, 24 / viewRef.current.scale);
          const place = ballInHand !== 'none' && Math.hypot(p.x - cue.x, p.y - cue.y) <= grab;
          dragRef.current = { id: e.pointerId, mode: place ? 'place' : 'aim', x: cue.x, y: cue.y };
          e.currentTarget.setPointerCapture(e.pointerId);
          if (!place) move(e);
        }}
        onPointerMove={move}
        onPointerUp={(e) => end(e, true)}
        onPointerCancel={(e) => end(e, false)}
      />
    </div>
  );
}
