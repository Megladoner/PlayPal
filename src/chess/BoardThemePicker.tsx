import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { SlidingPillGroup } from '../components/SlidingPill';
import {
  BOARD_THEMES,
  getBoardTheme,
  type BoardThemeDefinition,
  type BoardThemeId,
} from './boardThemes';

function ThemeSwatch({
  theme,
  size = 'sm',
}: {
  theme: BoardThemeDefinition;
  size?: 'xs' | 'sm';
}) {
  const dim = size === 'xs' ? 'w-5 h-5' : 'w-6 h-6';
  return (
    <span
      className={`${dim} rounded-[5px] overflow-hidden grid grid-cols-2 grid-rows-2 border-[1.5px] shrink-0 shadow-inner`}
      style={{ borderColor: theme.previewFrame }}
      aria-hidden="true"
    >
      <span
        style={{
          backgroundColor: theme.previewLight,
          ...(theme.lightSquareGrain ? { backgroundImage: theme.lightSquareGrain } : {}),
        }}
      />
      <span
        style={{
          backgroundColor: theme.previewDark,
          ...(theme.darkSquareGrain ? { backgroundImage: theme.darkSquareGrain } : {}),
        }}
      />
      <span
        style={{
          backgroundColor: theme.previewDark,
          ...(theme.darkSquareGrain ? { backgroundImage: theme.darkSquareGrain } : {}),
        }}
      />
      <span
        style={{
          backgroundColor: theme.previewLight,
          ...(theme.lightSquareGrain ? { backgroundImage: theme.lightSquareGrain } : {}),
        }}
      />
    </span>
  );
}

interface BoardThemePickerProps {
  value: BoardThemeId;
  onChange: (themeId: BoardThemeId) => void;
}

export function BoardThemePicker({ value, onChange }: BoardThemePickerProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-blue-100">Board</span>
      <SlidingPillGroup
        activeKey={value}
        pillClassName="bg-amber-400 shadow-sm"
        className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#052654]"
        role="radiogroup"
        ariaLabel="Choose board theme"
      >
        {BOARD_THEMES.map((theme) => {
          const selected = value === theme.id;
          return (
            <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`chess-theme-option-${theme.id}`}
              onClick={() => onChange(theme.id)}
              className={`relative z-10 h-10 px-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 whitespace-nowrap ${
                selected
                  ? 'text-slate-950'
                  : 'text-blue-100 hover:bg-white/10'
              }`}
            >
              <ThemeSwatch theme={theme} size="xs" />
              <span>{theme.label}</span>
            </button>
          );
        })}
      </SlidingPillGroup>
    </div>
  );
}

interface BoardThemeMenuButtonProps {
  value: BoardThemeId;
  onChange: (themeId: BoardThemeId) => void;
}

export function BoardThemeMenuButton({ value, onChange }: BoardThemeMenuButtonProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeTheme = getBoardTheme(value);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        data-testid="chess-theme-menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Board theme: ${activeTheme.label}`}
        onClick={() => setOpen((prev) => !prev)}
        className="w-9 h-9 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white flex items-center justify-center shadow-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
      >
        <ThemeSwatch theme={activeTheme} size="xs" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Board theme"
          data-testid="chess-theme-menu"
          className="ui-menu-pop absolute top-11 right-0 z-40 min-w-[144px] rounded-xl bg-[#052654]/98 border border-white/20 p-1.5 shadow-[0_12px_28px_rgba(3,14,34,0.7)] flex flex-col gap-1"
        >
          {BOARD_THEMES.map((theme) => {
            const selected = value === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                data-testid={`chess-theme-menu-${theme.id}`}
                onClick={() => {
                  onChange(theme.id);
                  setOpen(false);
                }}
                className={`w-full h-9 px-2 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  selected
                    ? 'bg-amber-400/20 text-amber-200 border border-amber-300/60'
                    : 'text-white hover:bg-white/10 border border-transparent'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <ThemeSwatch theme={theme} size="xs" />
                  <span>{theme.label}</span>
                </span>
                {selected && <Check className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
