import { WifiOff } from 'lucide-react';

interface ReconnectingBannerProps {
  /** Optional test selector preserved per screen. */
  testId?: string;
  /** Optional text override (defaults to "Reconnecting…"). */
  label?: string;
}

/**
 * Floating non-layout-shifting reconnection indicator.
 * Renders fixed at the top center with `pointer-events-none` so it never
 * pushes boards/controls down or intercepts taps/drags during active play.
 */
export function ReconnectingBanner({
  testId,
  label = 'Reconnecting…',
}: ReconnectingBannerProps) {
  return (
    <div
      data-testid={testId}
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed top-[max(0.5rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[60] px-3 py-1 rounded-full bg-[#1a1405]/92 border border-amber-300/75 text-xs font-semibold text-amber-100 shadow-[0_6px_20px_rgba(0,0,0,0.45)] backdrop-blur-sm flex items-center gap-1.5 whitespace-nowrap ui-panel-enter"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0 animate-pulse" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
