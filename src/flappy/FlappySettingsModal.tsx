import {
  CloudLightning,
  CloudRain,
  CloudSnow,
  Moon,
  RotateCcw,
  ShieldCheck,
  Shuffle,
  Sliders,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  applyPreset,
  FLAPPY_PRESETS,
  GAME_SPEED_OPTIONS,
  getActivePresetId,
  isClassicFair,
  type BirdSizeChoice,
  type BirdTrail,
  type FlappySettings,
  type GravityFeel,
  type PipeGapChoice,
  type PipeStyle,
  type PresetId,
  type SkyChoice,
  type WeatherType,
} from './flappySettings';
import type { BirdColorChoice } from './flappyTypes';

type SettingsTab = 'visuals' | 'gameplay' | 'fun';

interface FlappySettingsModalProps {
  settings: FlappySettings;
  onChange: (next: FlappySettings) => void;
  onResetToClassic: () => void;
  onClose: () => void;
}

function SettingSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-100/80">
        {label}
      </span>
      {children}
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onToggle,
  testId,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onToggle: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={checked}
      onClick={onToggle}
      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#052654] hover:bg-[#083470] border border-white/15 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
    >
      <div className="min-w-0">
        <div className="font-display text-sm font-semibold text-white leading-tight">{label}</div>
        {hint && <div className="text-[11px] text-blue-200/70 leading-tight mt-0.5">{hint}</div>}
      </div>
      <span
        className={`w-10 h-6 rounded-full p-0.5 flex items-center shrink-0 transition-colors ${
          checked ? 'bg-emerald-500 justify-end' : 'bg-white/20 justify-start'
        }`}
        aria-hidden="true"
      >
        <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
      </span>
    </button>
  );
}

function PillButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`h-9 px-2 rounded-xl flex items-center justify-center gap-1 font-display text-xs font-semibold transition-all cursor-pointer border-2 whitespace-nowrap ${
        active
          ? 'bg-amber-400 border-amber-200 text-slate-950 shadow-sm'
          : 'bg-[#052654] border-white/15 text-blue-100 hover:bg-white/10'
      }`}
    >
      {children}
    </button>
  );
}

const BIRD_COLORS: Array<{ id: BirdColorChoice; label: string; dot: string }> = [
  { id: 'yellow', label: 'Yellow', dot: 'bg-yellow-300 border-yellow-600' },
  { id: 'blue', label: 'Blue', dot: 'bg-sky-400 border-sky-700' },
  { id: 'red', label: 'Red', dot: 'bg-rose-500 border-rose-800' },
  { id: 'random', label: 'Random', dot: '' },
];

const TRAILS: Array<{ id: BirdTrail; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'sparkle', label: 'Sparkle' },
  { id: 'ghost', label: 'Ghost' },
  { id: 'rainbow', label: 'Rainbow' },
];

const SKIES: Array<{ id: SkyChoice; label: string }> = [
  { id: 'day', label: 'Day' },
  { id: 'night', label: 'Night' },
  { id: 'auto', label: 'Auto' },
];

const WEATHERS: Array<{ id: WeatherType; label: string }> = [
  { id: 'clear', label: 'Clear' },
  { id: 'rain', label: 'Rain' },
  { id: 'snow', label: 'Snow' },
  { id: 'storm', label: 'Storm' },
];

const PIPE_STYLES: Array<{ id: PipeStyle; label: string; dot: string }> = [
  { id: 'green', label: 'Green', dot: 'bg-lime-500 border-lime-800' },
  { id: 'red', label: 'Red', dot: 'bg-orange-500 border-orange-900' },
  { id: 'gold', label: 'Gold', dot: 'bg-amber-300 border-amber-700' },
];

const GAP_OPTIONS: Array<{ id: PipeGapChoice; label: string }> = [
  { id: 'tight', label: 'Tight' },
  { id: 'classic', label: 'Classic' },
  { id: 'wide', label: 'Wide' },
];

const GRAVITY_OPTIONS: Array<{ id: GravityFeel; label: string }> = [
  { id: 'floaty', label: 'Floaty' },
  { id: 'classic', label: 'Classic' },
  { id: 'heavy', label: 'Heavy' },
];

const SIZE_OPTIONS: Array<{ id: BirdSizeChoice; label: string }> = [
  { id: 'tiny', label: 'Tiny' },
  { id: 'classic', label: 'Classic' },
  { id: 'giant', label: 'Giant' },
];

export function FlappySettingsModal({
  settings,
  onChange,
  onResetToClassic,
  onClose,
}: FlappySettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('visuals');
  const fair = isClassicFair(settings);
  const activePreset = getActivePresetId(settings);

  const patch = (partial: Partial<FlappySettings>) => {
    onChange({ ...settings, ...partial });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#031836]/72 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="flappy-settings-title"
        data-testid="flappy-settings-dialog"
        className="w-full max-w-[356px] max-h-[86dvh] player-card-frame rounded-2xl flex flex-col text-white overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between gap-2 border-b border-white/15 shrink-0">
          <h2
            id="flappy-settings-title"
            className="font-display text-lg font-bold text-amber-300 flex items-center gap-2"
          >
            <Sliders className="w-4 h-4" />
            <span>Settings</span>
          </h2>
          <button
            type="button"
            aria-label="Close settings"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Settings categories"
          className="grid grid-cols-3 gap-1 mx-4 mt-3 p-1 rounded-xl bg-[#052654] shrink-0"
        >
          {(
            [
              { id: 'visuals', label: 'Visuals', icon: <Sun className="w-3.5 h-3.5" /> },
              { id: 'gameplay', label: 'Gameplay', icon: <Sliders className="w-3.5 h-3.5" /> },
              { id: 'fun', label: 'Fun', icon: <Sparkles className="w-3.5 h-3.5" /> },
            ] as const
          ).map((item) => {
            const selected = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                data-testid={`flappy-tab-${item.id}`}
                aria-selected={selected}
                onClick={() => setTab(item.id)}
                className={`h-9 rounded-lg flex items-center justify-center gap-1 font-display text-xs font-semibold cursor-pointer transition-colors ${
                  selected ? 'bg-amber-400 text-slate-950 shadow-sm' : 'text-blue-100 hover:bg-white/10'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 flex flex-col gap-3.5">
          {tab === 'visuals' && (
            <>
              <SettingSection label="Bird Color">
                <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Bird color">
                  {BIRD_COLORS.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.birdColor === opt.id}
                      onClick={() => patch({ birdColor: opt.id })}
                    >
                      {opt.id === 'random' ? (
                        <Shuffle className="w-3.5 h-3.5" />
                      ) : (
                        <span className={`w-3 h-3 rounded-full border shrink-0 ${opt.dot}`} />
                      )}
                      <span className="text-[11px]">{opt.label}</span>
                    </PillButton>
                  ))}
                </div>
              </SettingSection>

              <SettingSection label="Bird Trail">
                <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Bird trail">
                  {TRAILS.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.birdTrail === opt.id}
                      onClick={() => patch({ birdTrail: opt.id })}
                    >
                      <span className="text-[11px]">{opt.label}</span>
                    </PillButton>
                  ))}
                </div>
              </SettingSection>

              <SettingSection label="Sky">
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Sky theme">
                  {SKIES.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.skyTheme === opt.id}
                      onClick={() => patch({ skyTheme: opt.id })}
                    >
                      {opt.id === 'day' && <Sun className="w-3.5 h-3.5" />}
                      {opt.id === 'night' && <Moon className="w-3.5 h-3.5" />}
                      <span>{opt.label}</span>
                    </PillButton>
                  ))}
                </div>
              </SettingSection>

              <SettingSection label="Weather">
                <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Weather">
                  {WEATHERS.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.weather === opt.id}
                      onClick={() => patch({ weather: opt.id })}
                    >
                      {opt.id === 'rain' && <CloudRain className="w-3.5 h-3.5" />}
                      {opt.id === 'snow' && <CloudSnow className="w-3.5 h-3.5" />}
                      {opt.id === 'storm' && <CloudLightning className="w-3.5 h-3.5" />}
                      <span className="text-[11px]">{opt.label}</span>
                    </PillButton>
                  ))}
                </div>
              </SettingSection>

              <SettingSection label="Pipe Style">
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Pipe style">
                  {PIPE_STYLES.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.pipeStyle === opt.id}
                      onClick={() => patch({ pipeStyle: opt.id })}
                    >
                      <span className={`w-3 h-3 rounded-sm border shrink-0 ${opt.dot}`} />
                      <span>{opt.label}</span>
                    </PillButton>
                  ))}
                </div>
              </SettingSection>

              <div className="flex flex-col gap-2 pt-0.5">
                <button
                  type="button"
                  data-testid="flappy-mute-btn"
                  aria-pressed={settings.muted}
                  onClick={() => patch({ muted: !settings.muted })}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#052654] hover:bg-[#083470] border border-white/15 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                >
                  <span className="font-display text-sm font-semibold text-white flex items-center gap-2">
                    {settings.muted ? (
                      <VolumeX className="w-4 h-4 text-amber-300" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-emerald-400" />
                    )}
                    <span>Sound Effects</span>
                  </span>
                  <span
                    className={`text-xs font-display font-bold px-2.5 py-0.5 rounded-full ${
                      settings.muted
                        ? 'bg-amber-400/20 text-amber-200 border border-amber-300/40'
                        : 'bg-emerald-500 text-slate-950'
                    }`}
                  >
                    {settings.muted ? 'Muted' : 'On'}
                  </span>
                </button>

                <ToggleRow
                  label="Vibration"
                  hint="Haptic feedback on flap, point & crash"
                  checked={settings.vibration}
                  onToggle={() => patch({ vibration: !settings.vibration })}
                />
                <ToggleRow
                  label="Screen Shake"
                  hint="Brief impact shake on collision"
                  checked={settings.screenShake}
                  onToggle={() => patch({ screenShake: !settings.screenShake })}
                />
                <ToggleRow
                  label="Hitbox Outline"
                  hint="Shows actual bird & pipe collision boxes"
                  checked={settings.showHitboxes}
                  onToggle={() => patch({ showHitboxes: !settings.showHitboxes })}
                />
                <ToggleRow
                  label="FPS Counter"
                  checked={settings.showFps}
                  onToggle={() => patch({ showFps: !settings.showFps })}
                />
              </div>
            </>
          )}

          {tab === 'gameplay' && (
            <>
              <SettingSection label="Presets">
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(FLAPPY_PRESETS) as PresetId[]).map((presetId) => {
                    const preset = FLAPPY_PRESETS[presetId];
                    const selected = activePreset === presetId;
                    return (
                      <button
                        key={presetId}
                        type="button"
                        data-testid={`flappy-preset-${presetId}`}
                        aria-pressed={selected}
                        onClick={() => onChange(applyPreset(settings, presetId))}
                        className={`p-2 rounded-xl border-2 text-left cursor-pointer transition-all ${
                          selected
                            ? 'bg-amber-400 border-amber-200 text-slate-950 shadow-sm'
                            : 'bg-[#052654] border-white/15 text-white hover:bg-white/10'
                        }`}
                      >
                        <div className="font-display text-xs font-bold leading-tight">
                          {preset.label}
                        </div>
                        <div
                          className={`text-[10px] leading-tight mt-0.5 ${
                            selected ? 'text-slate-900/80' : 'text-blue-200/75'
                          }`}
                        >
                          {preset.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </SettingSection>

              <SettingSection label="Game Speed">
                <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Game speed">
                  {GAME_SPEED_OPTIONS.map((spd) => (
                    <PillButton
                      key={spd}
                      active={settings.gameSpeed === spd}
                      onClick={() => patch({ gameSpeed: spd })}
                    >
                      {spd.toFixed(spd === 1 ? 1 : spd === 1.5 ? 1 : 2)}x
                    </PillButton>
                  ))}
                </div>
              </SettingSection>

              <SettingSection label="Pipe Gap">
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Pipe gap">
                  {GAP_OPTIONS.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.pipeGap === opt.id}
                      onClick={() => patch({ pipeGap: opt.id })}
                    >
                      {opt.label}
                    </PillButton>
                  ))}
                </div>
              </SettingSection>

              <SettingSection label="Gravity Feel">
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Gravity feel">
                  {GRAVITY_OPTIONS.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.gravityFeel === opt.id}
                      onClick={() => patch({ gravityFeel: opt.id })}
                    >
                      {opt.label}
                    </PillButton>
                  ))}
                </div>
              </SettingSection>

              <ToggleRow
                label="Moving Pipes"
                hint="Gently oscillates gaps up and down"
                checked={settings.movingPipes}
                onToggle={() => patch({ movingPipes: !settings.movingPipes })}
              />
            </>
          )}

          {tab === 'fun' && (
            <>
              <SettingSection label="Bird Size">
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Bird size">
                  {SIZE_OPTIONS.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.birdSize === opt.id}
                      onClick={() => patch({ birdSize: opt.id })}
                    >
                      {opt.label}
                    </PillButton>
                  ))}
                </div>
              </SettingSection>

              <div className="flex flex-col gap-2">
                <ToggleRow
                  label="God Mode"
                  hint="Survive hits & keep scoring (marks run Custom)"
                  checked={settings.godMode}
                  onToggle={() => patch({ godMode: !settings.godMode })}
                />
                <ToggleRow
                  label="Drunk Mode"
                  hint="Subtle camera wave sway"
                  checked={settings.drunkMode}
                  onToggle={() => patch({ drunkMode: !settings.drunkMode })}
                />
                <ToggleRow
                  label="Upside Down"
                  hint="Flips game world vertically; HUD stays upright"
                  checked={settings.upsideDown}
                  onToggle={() => patch({ upsideDown: !settings.upsideDown })}
                />
              </div>

              <div className="rounded-xl bg-[#052654]/80 border border-white/10 p-3 text-[11px] text-blue-100/80 leading-relaxed">
                Any gameplay or fun modifier marks the run as <strong className="text-amber-300">Custom</strong> and tracks its high score separately so your <strong className="text-emerald-300">Classic</strong> best score and medals stay fair.
              </div>
            </>
          )}
        </div>

        {/* Bottom bar: Classic/Custom badge + Reset to Classic + Done */}
        <div className="px-4 py-3 border-t border-white/15 bg-[#052654]/70 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              data-testid="flappy-fairness-badge"
              className={`px-2 py-0.5 rounded-full text-[11px] font-display font-bold flex items-center gap-1 shrink-0 border ${
                fair
                  ? 'bg-emerald-500/20 border-emerald-300/60 text-emerald-200'
                  : 'bg-amber-400/20 border-amber-300/70 text-amber-200'
              }`}
            >
              {fair ? <ShieldCheck className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
              <span>{fair ? 'Classic' : 'Custom'}</span>
            </span>

            <button
              type="button"
              data-testid="flappy-reset-classic-btn"
              onClick={onResetToClassic}
              className="text-[11px] font-semibold text-blue-100 hover:text-amber-300 flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset to Classic</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-xs font-bold cursor-pointer shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
