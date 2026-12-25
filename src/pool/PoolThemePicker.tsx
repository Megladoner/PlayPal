import { SlidingPillGroup } from '../components/SlidingPill';
import { POOL_THEMES } from './poolThemes';
import type { PoolThemeId } from './poolTypes';

export function PoolThemePicker({ value, onChange }: { value: PoolThemeId; onChange: (id: PoolThemeId) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-blue-100">Table theme</span>
      <SlidingPillGroup
        activeKey={value}
        pillClassName="bg-amber-400 shadow-sm"
        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654]"
        role="radiogroup"
        ariaLabel="Choose pool table theme"
      >
        {POOL_THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            role="radio"
            aria-checked={value === theme.id}
            data-testid={`pool-theme-${theme.id}`}
            onClick={() => onChange(theme.id)}
            className={`relative z-10 min-w-0 min-h-[52px] px-1 rounded-lg text-[11px] font-semibold leading-tight flex flex-col items-center justify-center gap-1 cursor-pointer ${
              value === theme.id ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
            }`}
          >
            <span
              className="w-8 h-4 rounded-[4px] border-[3px]"
              style={{ backgroundColor: theme.felt, borderColor: theme.wood }}
              aria-hidden="true"
            />
            {theme.label}
          </button>
        ))}
      </SlidingPillGroup>
    </div>
  );
}
