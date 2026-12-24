import {
  CloudLightning,
  CloudRain,
  CloudSnow,
  ExternalLink,
  Info,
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
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getCachedFlappyAssets, renderFlappyFrame } from './flappyAssets';
import { createEffectsState, stepEffects } from './flappyEffects';
import { createInitialState } from './flappyEngine';
import { SlidingPillGroup } from '../components/SlidingPill';
import {
  applyLike2013,
  applyPreset,
  DEFAULT_SETTINGS,
  FLAPPY_PRESETS,
  GAME_SPEED_OPTIONS,
  getActivePresetId,
  isClassicFair,
  type BirdSizeChoice,
  type BirdTrail,
  type FlappySettings,
  type GraphicsQuality,
  type GravityFeel,
  type PipeGapChoice,
  type PipeStyle,
  type PresetId,
  type SkyChoice,
  type WeatherType,
} from './flappySettings';
import { FIXED_DT, WORLD_HEIGHT, WORLD_WIDTH, type BirdColorChoice } from './flappyTypes';

type SettingsTab = 'visuals' | 'gameplay' | 'fun' | 'about';
const TAB_ORDER: SettingsTab[] = ['visuals', 'gameplay', 'fun', 'about'];

interface FlappySettingsModalProps {
  settings: FlappySettings;
  bestScore: number;
  bestCustomScore: number;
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
        className={`relative w-10 h-6 rounded-full p-0.5 flex items-center shrink-0 transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          checked ? 'bg-emerald-500' : 'bg-white/20'
        }`}
        aria-hidden="true"
      >
        <span
          className={`w-5 h-5 rounded-full bg-white shadow-sm block transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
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
      className={`relative z-10 h-8 px-1.5 rounded-lg flex items-center justify-center gap-1 font-display text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
        active ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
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

const QUALITIES: Array<{ id: GraphicsQuality; label: string }> = [
  { id: 'classic', label: 'Classic' },
  { id: 'high', label: 'High' },
  { id: 'xhigh', label: 'XHigh' },
];

/** A still scene with drifting clouds and weather, drawn by the game's own renderer. */
function GraphicsPreview({ settings }: { settings: FlappySettings }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const assets = getCachedFlappyAssets();
    if (!canvas || !ctx || !assets) return;
    canvas.width = WORLD_WIDTH;
    canvas.height = WORLD_HEIGHT;
    const scene = { ...settings, showFps: false, upsideDown: false, drunkMode: false };
    const state = createInitialState({
      birdColor: settings.birdColor === 'random' ? 'yellow' : settings.birdColor,
      settings: scene,
    });
    state.phase = 'paused';
    state.pipes = [
      { id: 1, x: 170, gapTop: 150, baseGapTop: 150, gapSize: 100, movePhase: 0, moveAmp: 0, moveSpeed: 0, passed: false },
    ];
    const effects = createEffectsState();
    let raf = 0;
    const frame = () => {
      state.elapsed += FIXED_DT;
      // Effects get a "ready" copy so weather keeps falling; the frame hides the Ready overlay.
      stepEffects(effects, { ...state, phase: 'ready' }, scene.weather, 'none', FIXED_DT, 1, {
        quality: scene.graphicsQuality,
      });
      renderFlappyFrame(ctx, assets, state, 1, scene, effects);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [settings]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="Graphics preview"
      data-testid="flappy-graphics-preview"
      className="self-center w-36 aspect-[9/16] rounded-xl border border-white/15"
    />
  );
}

function countChangedSettings(settings: FlappySettings): number {
  let changed = 0;
  for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof FlappySettings>) {
    if (settings[key] !== DEFAULT_SETTINGS[key]) {
      changed += 1;
    }
  }
  return changed;
}

export function FlappySettingsModal({
  settings,
  bestScore,
  bestCustomScore,
  onChange,
  onResetToClassic,
  onClose,
}: FlappySettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('visuals');
  const [tabDirection, setTabDirection] = useState<'none' | 'left' | 'right'>('none');
  const fair = isClassicFair(settings);
  const activePreset = getActivePresetId(settings);
  const changedCount = countChangedSettings(settings);

  const patch = (partial: Partial<FlappySettings>) => {
    onChange({ ...settings, ...partial });
  };

  const handleSelectTab = (nextTab: SettingsTab) => {
    if (nextTab === tab) return;
    const prevIdx = TAB_ORDER.indexOf(tab);
    const nextIdx = TAB_ORDER.indexOf(nextTab);
    setTabDirection(nextIdx > prevIdx ? 'left' : 'right');
    setTab(nextTab);
  };

  const panelMotionClass =
    tabDirection === 'left'
      ? 'ui-slide-left'
      : tabDirection === 'right'
        ? 'ui-slide-right'
        : 'ui-panel-enter';

  return (
    <div
      className="ui-modal-backdrop fixed inset-0 z-50 bg-[#031836]/72 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="flappy-settings-title"
        data-testid="flappy-settings-dialog"
        className="ui-modal-card w-full max-w-[356px] max-h-[86dvh] player-card-frame rounded-2xl flex flex-col text-white overflow-hidden"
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

        {/* 4 Tabs: Visuals / Gameplay / Fun / About */}
        <SlidingPillGroup
          activeKey={tab}
          pillClassName="bg-amber-400 shadow-sm"
          className="grid grid-cols-4 gap-1 mx-3 sm:mx-4 mt-3 p-1 rounded-xl bg-[#052654] shrink-0"
          role="tablist"
          ariaLabel="Settings categories"
        >
          {(
            [
              { id: 'visuals', label: 'Visuals', icon: <Sun className="w-3.5 h-3.5 shrink-0" /> },
              { id: 'gameplay', label: 'Gameplay', icon: <Sliders className="w-3.5 h-3.5 shrink-0" /> },
              { id: 'fun', label: 'Fun', icon: <Sparkles className="w-3.5 h-3.5 shrink-0" /> },
              { id: 'about', label: 'About', icon: <Info className="w-3.5 h-3.5 shrink-0" /> },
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
                onClick={() => handleSelectTab(item.id)}
                className={`relative z-10 h-9 px-1 rounded-lg flex items-center justify-center gap-1 font-display text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  selected ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </SlidingPillGroup>

        {/* Scrollable body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-3.5">
          <div key={tab} className={`flex flex-col gap-3.5 ${panelMotionClass}`}>
          {tab === 'visuals' && (
            <>
              <button
                type="button"
                data-testid="flappy-preset-2013"
                onClick={() => onChange(applyLike2013(settings))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-sm font-bold cursor-pointer"
              >
                Play it like 2013
              </button>

              <SettingSection label="Graphics Quality">
                <SlidingPillGroup
                  activeKey={settings.graphicsQuality}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Graphics quality"
                >
                  {QUALITIES.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.graphicsQuality === opt.id}
                      onClick={() => patch({ graphicsQuality: opt.id })}
                    >
                      {opt.label}
                    </PillButton>
                  ))}
                </SlidingPillGroup>
                <GraphicsPreview settings={settings} />
                <p className="text-[11px] text-center text-blue-200/70">Changes apply from your next round.</p>
              </SettingSection>

              <SettingSection label="Bird Color">
                <SlidingPillGroup
                  activeKey={settings.birdColor}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Bird color"
                >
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
                </SlidingPillGroup>
              </SettingSection>

              <SettingSection label="Bird Trail">
                <SlidingPillGroup
                  activeKey={settings.birdTrail}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Bird trail"
                >
                  {TRAILS.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.birdTrail === opt.id}
                      onClick={() => patch({ birdTrail: opt.id })}
                    >
                      <span className="text-[11px]">{opt.label}</span>
                    </PillButton>
                  ))}
                </SlidingPillGroup>
              </SettingSection>

              <SettingSection label="Sky">
                <SlidingPillGroup
                  activeKey={settings.skyTheme}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Sky theme"
                >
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
                </SlidingPillGroup>
              </SettingSection>

              <SettingSection label="Weather">
                <SlidingPillGroup
                  activeKey={settings.weather}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Weather"
                >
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
                </SlidingPillGroup>
              </SettingSection>

              <SettingSection label="Pipe Style">
                <SlidingPillGroup
                  activeKey={settings.pipeStyle}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Pipe style"
                >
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
                </SlidingPillGroup>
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
                  hint="Brief shake on crashes and lightning"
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
                <SlidingPillGroup
                  activeKey={activePreset ?? 'none'}
                  pillClassName="bg-amber-400 shadow-sm !rounded-xl"
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Gameplay presets"
                >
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
                        className={`relative z-10 p-2 rounded-lg text-left cursor-pointer transition-colors ${
                          selected
                            ? 'text-slate-950'
                            : 'text-white hover:bg-white/10'
                        }`}
                      >
                        <div className="font-display text-xs font-bold leading-tight">
                          {preset.label}
                        </div>
                        <div
                          className={`text-[10px] leading-tight mt-0.5 transition-colors ${
                            selected ? 'text-slate-900/80' : 'text-blue-200/75'
                          }`}
                        >
                          {preset.description}
                        </div>
                      </button>
                    );
                  })}
                </SlidingPillGroup>
              </SettingSection>

              <SettingSection label="Game Speed">
                <SlidingPillGroup
                  activeKey={settings.gameSpeed}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Game speed"
                >
                  {GAME_SPEED_OPTIONS.map((spd) => (
                    <PillButton
                      key={spd}
                      active={settings.gameSpeed === spd}
                      onClick={() => patch({ gameSpeed: spd })}
                    >
                      {spd.toFixed(spd === 1 ? 1 : spd === 1.5 ? 1 : 2)}x
                    </PillButton>
                  ))}
                </SlidingPillGroup>
              </SettingSection>

              <SettingSection label="Pipe Gap">
                <SlidingPillGroup
                  activeKey={settings.pipeGap}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Pipe gap"
                >
                  {GAP_OPTIONS.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.pipeGap === opt.id}
                      onClick={() => patch({ pipeGap: opt.id })}
                    >
                      {opt.label}
                    </PillButton>
                  ))}
                </SlidingPillGroup>
              </SettingSection>

              <SettingSection label="Gravity Feel">
                <SlidingPillGroup
                  activeKey={settings.gravityFeel}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Gravity feel"
                >
                  {GRAVITY_OPTIONS.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.gravityFeel === opt.id}
                      onClick={() => patch({ gravityFeel: opt.id })}
                    >
                      {opt.label}
                    </PillButton>
                  ))}
                </SlidingPillGroup>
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
                <SlidingPillGroup
                  activeKey={settings.birdSize}
                  pillClassName="bg-amber-400 shadow-sm"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#052654] border border-white/15"
                  role="group"
                  ariaLabel="Bird size"
                >
                  {SIZE_OPTIONS.map((opt) => (
                    <PillButton
                      key={opt.id}
                      active={settings.birdSize === opt.id}
                      onClick={() => patch({ birdSize: opt.id })}
                    >
                      {opt.label}
                    </PillButton>
                  ))}
                </SlidingPillGroup>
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

          {tab === 'about' && (
            <div className="flex flex-col gap-3" data-testid="flappy-about-tab">
              {/* Header card */}
              <div className="rounded-2xl bg-[#052654] border border-amber-400/45 p-3.5 flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-[#083875] border border-amber-300/50 flex items-center justify-center shrink-0">
                  <img
                    src="/flappy/yellowbird-midflap.png"
                    alt="Flappy Bird"
                    className="w-9 h-auto"
                    style={{ imageRendering: 'pixelated' }}
                  />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-base font-bold text-white leading-tight">
                    Flappy Bird
                  </div>
                  <div className="text-xs text-blue-200/85 mt-0.5">Ported for PlayPal</div>
                  <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/45 text-[10px] font-semibold text-amber-200">
                    PlayPal Web Port
                  </span>
                </div>
              </div>

              {/* Original creator credit */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90 px-0.5">
                  With Respect to the Original
                </span>
                <div className="rounded-xl bg-[#052654] border border-white/15 p-3 text-xs text-blue-100/90 leading-relaxed flex flex-col gap-1.5">
                  <p>
                    <strong className="text-white">Flappy Bird</strong> was created by{' '}
                    <strong className="text-white">Dong Nguyen</strong> and{' '}
                    <strong className="text-white">.GEARS Studios</strong> (2013). The original
                    idea, design, characters, artwork, and sounds belong to its creator.
                  </p>
                  <p className="text-[11px] text-blue-200/75">
                    This tribute port will be promptly removed if the original creator or rights
                    holder requests it.
                  </p>
                </div>
              </div>

              {/* Based on */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90 px-0.5">
                  Based On
                </span>
                <div className="rounded-xl bg-[#052654] border border-white/15 p-3 text-xs text-blue-100/90 leading-relaxed">
                  Adapted from <strong className="text-white">Flappy Bird 64-bit Android</strong>{' '}
                  (<span className="font-mono text-[11px] text-sky-200">FlappyRecreator/FlappyB64bitAndroid</span>)
                  by <strong className="text-white">Breathe</strong> and contributors. PlayPal
                  adapted its sprites, fonts, classic sound effects, Classic 1.3 physics reference,
                  and customization ideas for the web.
                </div>
              </div>

              {/* This Game */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90 px-0.5">
                  This Game
                </span>
                <div className="rounded-xl bg-[#052654] border border-white/15 divide-y divide-white/10 overflow-hidden">
                  <div className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">High score</div>
                      <div className="text-[10px] text-blue-200/75">
                        Best Classic score · earned by playing fairly
                      </div>
                    </div>
                    <span className="font-display text-sm font-bold text-emerald-300 tabular-nums shrink-0">
                      {bestScore}
                    </span>
                  </div>

                  {bestCustomScore > 0 && (
                    <div className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white">Custom best</div>
                        <div className="text-[10px] text-blue-200/75">
                          Highest score with modifiers
                        </div>
                      </div>
                      <span className="font-display text-sm font-bold text-amber-300 tabular-nums shrink-0">
                        {bestCustomScore}
                      </span>
                    </div>
                  )}

                  <div className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">Your setup</div>
                      <div className="text-[10px] text-blue-200/75">
                        Options changed from Classic defaults
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-blue-100 tabular-nums shrink-0">
                      {changedCount === 0 ? 'Classic defaults' : `${changedCount} changed`}
                    </span>
                  </div>
                </div>
              </div>

              {/* Links */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90 px-0.5">
                  Links
                </span>
                <a
                  href="https://github.com/FlappyRecreator/FlappyB64bitAndroid"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl bg-[#052654] hover:bg-[#083875] border border-white/15 px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-white transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate">FlappyB64bitAndroid on GitHub</div>
                    <div className="text-[10px] text-blue-200/75 truncate">
                      github.com/FlappyRecreator/FlappyB64bitAndroid
                    </div>
                  </div>
                  <ExternalLink className="w-4 h-4 text-amber-300 shrink-0" />
                </a>
              </div>
            </div>
          )}
          </div>
        </div>

        {/* Bottom bar */}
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
