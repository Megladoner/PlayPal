import { SlidingPillGroup } from '../components/SlidingPill';
import type { PoolThemeId } from './poolTypes';
import { POOL_THEMES, type PoolThemeDefinition } from './poolThemes';

function PoolThemeSwatch({
  theme,
  size = 'xs',
}: {
  theme: PoolThemeDefinition;
  size?: 'xs' | 'sm';
}) {
  const dim = size === 'xs' ? 'w-5 h-5' : 'w-6 h-6';
  return (
    <span
      className={`${dim} rounded-[5px] border-[3px] flex items-center justify-center shrink-0 shadow-inner`}
      style={{
        backgroundColor: theme.previewFelt,
        borderColor: theme.previewRail,
      }}
      aria-hidden="true"
    >
      <span
        className="w-2 h-2 rounded-full"
        style={{ backgroundColor: theme.previewAccent }}
      />
    </span>
  );
}

interface PoolThemePickerProps {
  value: PoolThemeId;
  onChange: (themeId: PoolThemeId) => void;
  compact?: boolean;
}

export function PoolThemePicker({
  value,
  onChange,
  compact = false,
}: PoolThemePickerProps) {
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      <span className="text-xs font-medium text-blue-100">Table theme</span>
      <SlidingPillGroup
        activeKey={value}
        pillClassName="bg-amber-400 shadow-sm"
        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654] min-w-0"
        role="radiogroup"
        ariaLabel="Choose pool table theme"
      >
        {POOL_THEMES.map((theme) => {
          const selected = value === theme.id;
          return (
            <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`pool-theme-option-${theme.id}`}
              onClick={() => onChange(theme.id)}
              className={`relative z-10 min-w-0 rounded-lg font-semibold flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                compact
                  ? 'flex-col gap-1 min-h-[52px] px-1.5 py-1.5 text-[11px] leading-tight'
                  : 'h-10 gap-1.5 px-1.5 text-xs sm:text-sm whitespace-nowrap'
              } ${
                selected ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
              }`}
            >
              <PoolThemeSwatch theme={theme} size={compact ? 'sm' : 'xs'} />
              <span className="truncate max-w-full">
                {compact ? theme.label.split(' ')[1] || theme.label : theme.label}
              </span>
            </button>
          );
        })}
      </SlidingPillGroup>
    </div>
  );
}
