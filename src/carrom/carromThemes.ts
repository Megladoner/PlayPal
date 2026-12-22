export type CarromBoardThemeId = 'classic' | 'royal' | 'forest';

export const CARROM_THEME_STORAGE_KEY = 'playpal_carrom_theme_v1';

export interface CarromBoardThemeDefinition {
  id: CarromBoardThemeId;
  label: string;
  previewFrame: string;
  previewSurface: string;
  previewAccent: string;
}

export const CARROM_BOARD_THEMES: ReadonlyArray<CarromBoardThemeDefinition> = [
  {
    id: 'classic',
    label: 'Classic',
    previewFrame: '#4a2612',
    previewSurface: '#edd5a7',
    previewAccent: '#c83232',
  },
  {
    id: 'royal',
    label: 'Royal',
    previewFrame: '#163078',
    previewSurface: '#dbe8f8',
    previewAccent: '#d99b1e',
  },
  {
    id: 'forest',
    label: 'Forest',
    previewFrame: '#143d27',
    previewSurface: '#d5e5d1',
    previewAccent: '#c68f2e',
  },
];

export interface CarromThemePalette {
  frameStart: string;
  frameMid: string;
  frameEnd: string;
  frameBevel: string;
  pinHi: string;
  pinMid: string;
  pinDark: string;
  surfaceCenter: string;
  surfaceMid: string;
  surfaceEdge: string;
  grainRgb: string;
  edgeShadow: string;
  vignette: string;
  railBorder: string;
  linePrimary: string;
  lineAccent: string;
  guideArrow: string;
  guideArc: string;
  starMajorDark: string;
  starMajorLight: string;
  starMinorDark: string;
  starMinorLight: string;
  centerDot: string;
  baselineTint: string;
  baselineGuide: string;
  baselineNotch: string;
  baselineCircleFill: string;
  baselineCircleRing: string;
  baselineCircleStroke: string;
  pocketInner: string;
  pocketMid: string;
  pocketRim: string;
}

export const DEFAULT_CARROM_PALETTE: CarromThemePalette = {
  frameStart: '#5a3018',
  frameMid: '#3f200f',
  frameEnd: '#2d160a',
  frameBevel: 'rgba(244, 196, 118, 0.35)',
  pinHi: '#fde68a',
  pinMid: '#d97706',
  pinDark: '#78350f',
  surfaceCenter: '#f5e2bd',
  surfaceMid: '#e8cfa0',
  surfaceEdge: '#d3b27b',
  grainRgb: '116, 70, 32',
  edgeShadow: 'rgba(30, 14, 4, 0.36)',
  vignette: 'rgba(45, 22, 10, 0.14)',
  railBorder: 'rgba(24, 10, 3, 0.82)',
  linePrimary: '#332218',
  lineAccent: '#b9382e',
  guideArrow: 'rgba(56, 36, 22, 0.58)',
  guideArc: 'rgba(180, 48, 42, 0.62)',
  starMajorDark: '#332218',
  starMajorLight: '#f3ddb1',
  starMinorDark: '#b9382e',
  starMinorLight: '#e08d6c',
  centerDot: '#c83232',
  baselineTint: 'rgba(130, 74, 34, 0.08)',
  baselineGuide: 'rgba(130, 74, 34, 0.28)',
  baselineNotch: 'rgba(51, 34, 24, 0.5)',
  baselineCircleFill: '#c83232',
  baselineCircleRing: '#f5e1c0',
  baselineCircleStroke: '#2b1b12',
  pocketInner: '#050404',
  pocketMid: '#140c08',
  pocketRim: 'rgba(56, 30, 12, 0.85)',
};

export function sanitizeCarromThemeId(raw: unknown): CarromBoardThemeId {
  if (raw === 'royal' || raw === 'forest' || raw === 'classic') return raw;
  return 'classic';
}

export function getCarromBoardTheme(id: CarromBoardThemeId): CarromBoardThemeDefinition {
  return CARROM_BOARD_THEMES.find((t) => t.id === id) ?? CARROM_BOARD_THEMES[0];
}

export function loadCarromTheme(): CarromBoardThemeId {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return sanitizeCarromThemeId(window.localStorage.getItem(CARROM_THEME_STORAGE_KEY));
    }
  } catch {
    // ignore storage errors
  }
  return 'classic';
}

export function saveCarromTheme(themeId: CarromBoardThemeId): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(CARROM_THEME_STORAGE_KEY, themeId);
    }
  } catch {
    // ignore storage errors
  }
}

export function readCarromThemePaletteFromElement(el: HTMLElement | null): CarromThemePalette {
  if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return DEFAULT_CARROM_PALETTE;
  }
  const styles = window.getComputedStyle(el);
  const pick = (name: string, fallback: string) => {
    const val = styles.getPropertyValue(name).trim();
    return val || fallback;
  };
  const d = DEFAULT_CARROM_PALETTE;
  return {
    frameStart: pick('--carrom-frame-start', d.frameStart),
    frameMid: pick('--carrom-frame-mid', d.frameMid),
    frameEnd: pick('--carrom-frame-end', d.frameEnd),
    frameBevel: pick('--carrom-frame-bevel', d.frameBevel),
    pinHi: pick('--carrom-pin-hi', d.pinHi),
    pinMid: pick('--carrom-pin-mid', d.pinMid),
    pinDark: pick('--carrom-pin-dark', d.pinDark),
    surfaceCenter: pick('--carrom-surface-center', d.surfaceCenter),
    surfaceMid: pick('--carrom-surface-mid', d.surfaceMid),
    surfaceEdge: pick('--carrom-surface-edge', d.surfaceEdge),
    grainRgb: pick('--carrom-grain-rgb', d.grainRgb),
    edgeShadow: pick('--carrom-edge-shadow', d.edgeShadow),
    vignette: pick('--carrom-vignette', d.vignette),
    railBorder: pick('--carrom-rail-border', d.railBorder),
    linePrimary: pick('--carrom-line-primary', d.linePrimary),
    lineAccent: pick('--carrom-line-accent', d.lineAccent),
    guideArrow: pick('--carrom-guide-arrow', d.guideArrow),
    guideArc: pick('--carrom-guide-arc', d.guideArc),
    starMajorDark: pick('--carrom-star-major-dark', d.starMajorDark),
    starMajorLight: pick('--carrom-star-major-light', d.starMajorLight),
    starMinorDark: pick('--carrom-star-minor-dark', d.starMinorDark),
    starMinorLight: pick('--carrom-star-minor-light', d.starMinorLight),
    centerDot: pick('--carrom-center-dot', d.centerDot),
    baselineTint: pick('--carrom-baseline-tint', d.baselineTint),
    baselineGuide: pick('--carrom-baseline-guide', d.baselineGuide),
    baselineNotch: pick('--carrom-baseline-notch', d.baselineNotch),
    baselineCircleFill: pick('--carrom-baseline-circle-fill', d.baselineCircleFill),
    baselineCircleRing: pick('--carrom-baseline-circle-ring', d.baselineCircleRing),
    baselineCircleStroke: pick('--carrom-baseline-circle-stroke', d.baselineCircleStroke),
    pocketInner: pick('--carrom-pocket-inner', d.pocketInner),
    pocketMid: pick('--carrom-pocket-mid', d.pocketMid),
    pocketRim: pick('--carrom-pocket-rim', d.pocketRim),
  };
}
