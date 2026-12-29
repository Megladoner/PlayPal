import { useCallback, useId, useRef, useState } from 'react';
import { BASELINE_MAX_X, BASELINE_MIN_X } from './carromTypes';

interface CarromStrikerSliderProps {
  /** Logical board X position of the striker (`BASELINE_MIN_X..BASELINE_MAX_X`). */
  strikerX: number;
  /** Matches the rendered canvas width so the rail aligns cleanly under the board. */
  widthPx: number;
  /** When the board is rotated 180°, dragging left/right still matches screen direction. */
  flipped: boolean;
  /** True when the local player cannot reposition the striker (moving, opponent/AI turn, foul, toss, spectating). */
  disabled: boolean;
  /** Shared striker positioning callback (same path as direct canvas baseline dragging). */
  onSlideStriker: (targetX: number) => void;
  /** Optional test ID prefix for dual-slider local play. */
  testId?: string;
  /** Optional accessible label describing which side the slider controls. */
  ariaLabel?: string;
}

const BASELINE_SPAN = BASELINE_MAX_X - BASELINE_MIN_X;
const KEY_STEP_X = 6;
const KEY_BIG_STEP_X = 18;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function clampBaselineX(x: number): number {
  if (!Number.isFinite(x)) return (BASELINE_MIN_X + BASELINE_MAX_X) / 2;
  return Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, x));
}

export function CarromStrikerSlider({
  strikerX,
  widthPx,
  flipped,
  disabled,
  onSlideStriker,
  testId = 'carrom-striker-slider',
  ariaLabel = 'Slide striker position',
}: CarromStrikerSliderProps) {
  const gradId = useId();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingPointerRef = useRef<number | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const lastTargetXRef = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const clampedX = clampBaselineX(strikerX);
  const logicalRatio = (clampedX - BASELINE_MIN_X) / BASELINE_SPAN;
  const visualRatio = flipped ? 1 - logicalRatio : logicalRatio;

  const clientXToBoardX = useCallback(
    (clientX: number): number => {
      const rect = rectRef.current ?? trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return clampedX;
      const ratio = clamp01((clientX - rect.left) / rect.width);
      return flipped
        ? BASELINE_MAX_X - ratio * BASELINE_SPAN
        : BASELINE_MIN_X + ratio * BASELINE_SPAN;
    },
    [clampedX, flipped],
  );

  const emitSlide = useCallback(
    (targetX: number) => {
      const clamped = clampBaselineX(targetX);
      if (lastTargetXRef.current !== null && Math.abs(clamped - lastTargetXRef.current) < 0.25) {
        return;
      }
      lastTargetXRef.current = clamped;
      onSlideStriker(clamped);
    },
    [onSlideStriker],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.cancelable) e.preventDefault();

    const trackEl = trackRef.current;
    if (trackEl) {
      rectRef.current = trackEl.getBoundingClientRect();
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unsupported
    }

    draggingPointerRef.current = e.pointerId;
    lastTargetXRef.current = null;
    setIsDragging(true);
    emitSlide(clientXToBoardX(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || draggingPointerRef.current !== e.pointerId) return;
    if (e.cancelable) e.preventDefault();
    emitSlide(clientXToBoardX(e.clientX));
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingPointerRef.current !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore release errors
    }
    draggingPointerRef.current = null;
    rectRef.current = null;
    lastTargetXRef.current = null;
    setIsDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? KEY_BIG_STEP_X : KEY_STEP_X;
    const dir = flipped ? -1 : 1;
    let nextX: number | null = null;
    if (e.key === 'ArrowLeft') nextX = clampedX - step * dir;
    else if (e.key === 'ArrowRight') nextX = clampedX + step * dir;
    else if (e.key === 'Home') nextX = flipped ? BASELINE_MAX_X : BASELINE_MIN_X;
    else if (e.key === 'End') nextX = flipped ? BASELINE_MIN_X : BASELINE_MAX_X;
    if (nextX !== null) {
      e.preventDefault();
      onSlideStriker(clampBaselineX(nextX));
    }
  };

  const barWidth = Math.max(200, Math.min(540, widthPx));

  return (
    <div
      className="shrink-0 flex items-center justify-center px-2"
      style={{ width: barWidth }}
      data-testid={`${testId}-wrap`}
    >
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-valuemin={BASELINE_MIN_X}
        aria-valuemax={BASELINE_MAX_X}
        aria-valuenow={Math.round(clampedX)}
        aria-disabled={disabled}
        data-testid={testId}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={handleKeyDown}
        style={{ touchAction: 'none' }}
        className={`relative w-full h-10 rounded-full flex items-center px-5 select-none transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
          disabled
            ? 'bg-[#052654]/65 border border-white/15 opacity-55 cursor-default'
            : 'bg-[#052654]/95 border border-amber-400/55 shadow-[inset_0_2px_6px_rgba(2,10,28,0.72),0_4px_12px_rgba(4,16,38,0.45)] cursor-grab active:cursor-grabbing'
        }`}
      >
        {/* Inner rail matching the active striker baseline span */}
        <div ref={trackRef} className="relative w-full h-full flex items-center">
          {/* Baseline groove */}
          <div className="relative w-full h-2.5 rounded-full bg-[#02142e] border border-white/10 shadow-inner">
            {/* Subtle center notch */}
            <span
              aria-hidden="true"
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[2px] h-4 rounded-full bg-amber-300/35"
            />
            {/* Quarter ticks for fine alignment */}
            <span
              aria-hidden="true"
              className="absolute top-1/2 left-1/4 -translate-x-1/2 -translate-y-1/2 w-[1.5px] h-2.5 rounded-full bg-white/15"
            />
            <span
              aria-hidden="true"
              className="absolute top-1/2 left-3/4 -translate-x-1/2 -translate-y-1/2 w-[1.5px] h-2.5 rounded-full bg-white/15"
            />
          </div>

          {/* Left & right endcap rings echoing the real carrom baseline circles */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#083066] border-2 border-amber-400/60"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-1/2 translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#083066] border-2 border-amber-400/60"
          />

          {/* Tactile miniature carrom striker knob */}
          <span
            aria-hidden="true"
            data-testid={`${testId}-knob`}
            style={{ left: `${visualRatio * 100}%` }}
            className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center transition-transform duration-100 ${
              isDragging
                ? 'scale-110 shadow-[0_0_0_4px_rgba(251,191,36,0.38),0_3px_10px_rgba(0,0,0,0.5)]'
                : disabled
                  ? 'shadow-[0_2px_6px_rgba(0,0,0,0.35)]'
                  : 'shadow-[0_0_0_2px_rgba(251,191,36,0.22),0_3px_8px_rgba(0,0,0,0.45)]'
            }`}
          >
            <svg viewBox="0 0 32 32" className="w-full h-full">
              <defs>
                <radialGradient id={gradId} cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#fffdf7" />
                  <stop offset="68%" stopColor="#f2e4c4" />
                  <stop offset="100%" stopColor="#d1b57d" />
                </radialGradient>
              </defs>
              <circle
                cx="16"
                cy="16"
                r="14.5"
                fill={`url(#${gradId})`}
                stroke="#d49a2a"
                strokeWidth="2.5"
              />
              <circle
                cx="16"
                cy="16"
                r="10"
                fill="none"
                stroke="rgba(212, 154, 42, 0.85)"
                strokeWidth="1.4"
              />
              <path
                d="M16 9.5L16 22.5M9.5 16L22.5 16M11.4 11.4L20.6 20.6M20.6 11.4L11.4 20.6"
                stroke="rgba(13, 56, 117, 0.52)"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
              <circle cx="16" cy="16" r="3" fill="#0b4ca0" />
            </svg>
          </span>
        </div>
      </div>
    </div>
  );
}
