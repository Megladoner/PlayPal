import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface PillRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SlidingPillGroupProps {
  /** Changes whenever the active tab/option changes to smoothly glide the pill. */
  activeKey: string | number;
  /** CSS classes for the sliding pill background (e.g. "bg-amber-400 shadow-sm"). */
  pillClassName: string;
  /** Layout classes for the container (e.g. "grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"). */
  className: string;
  role?: 'tablist' | 'radiogroup' | 'group';
  ariaLabel?: string;
  children: ReactNode;
}

/**
 * Wraps any row or 2D grid of buttons/tabs and smoothly glides a pill indicator
 * behind whichever child currently has `aria-selected="true"`, `aria-checked="true"`,
 * `aria-pressed="true"`, or `data-pill-active="true"`.
 */
export function SlidingPillGroup({
  activeKey,
  pillClassName,
  className,
  role,
  ariaLabel,
  children,
}: SlidingPillGroupProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [rect, setRect] = useState<PillRect | null>(null);
  const [ready, setReady] = useState(false);
  const mountedOnceRef = useRef(false);

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const active = container.querySelector<HTMLElement>(
      '[aria-selected="true"], [aria-checked="true"], [aria-pressed="true"], [data-pill-active="true"]',
    );
    if (!active) {
      setRect(null);
      return;
    }
    const next: PillRect = {
      x: active.offsetLeft,
      y: active.offsetTop,
      width: active.offsetWidth,
      height: active.offsetHeight,
    };
    setRect((prev) => {
      if (
        prev &&
        prev.x === next.x &&
        prev.y === next.y &&
        prev.width === next.width &&
        prev.height === next.height
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    measure();
    if (!mountedOnceRef.current) {
      mountedOnceRef.current = true;
      // Enable smooth transitions after initial paint so pill never flies from (0,0).
      const raf = window.requestAnimationFrame(() => setReady(true));
      return () => window.cancelAnimationFrame(raf);
    }
  }, [activeKey, measure]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(container);
    return () => observer.disconnect();
  }, [measure]);

  return (
    <div
      ref={containerRef}
      role={role}
      aria-label={ariaLabel}
      className={`relative ${className}`}
    >
      {rect && (
        <span
          aria-hidden="true"
          className={`ui-sliding-pill ${ready ? 'ui-sliding-pill-ready' : ''} ${pillClassName}`}
          style={{
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
          }}
        />
      )}
      {children}
    </div>
  );
}
