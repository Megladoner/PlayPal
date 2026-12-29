import type { SlingPuckThemeId } from './slingPuckTypes';

export const SLINGPUCK_THEME_STORAGE_KEY = 'playpal_slingpuck_theme_v1';

export interface SlingPuckThemeDefinition {
  id: SlingPuckThemeId;
  label: string;
  subtitle: string;
  surfaceType: 'wood' | 'felt';
  boardCenter: string;
  boardMid: string;
  boardEdge: string;
  grainRgb: string;
  grainAlpha: number;
  laneStripeColor: string;
  arrowColor: string;
  centerLineColor: string;
  gateHighlightColor: string;
  railStart: string;
  railMid: string;
  railEnd: string;
  railBevel: string;
  dividerStart: string;
  dividerMid: string;
  dividerEnd: string;
  pegFill: string;
  pegRim: string;
  bandColorP1: string;
  bandColorP2: string;
  bandTensionColor: string;
  p1TopLight: string;
  p1TopMid: string;
  p1TopDark: string;
  p1Rim: string;
  p1Ring: string;
  p1Label: string;
  p2TopLight: string;
  p2TopMid: string;
  p2TopDark: string;
  p2Rim: string;
  p2Ring: string;
  p2Label: string;
  previewSurface: string;
  previewRail: string;
  previewAccent: string;
}

export const SLINGPUCK_THEMES: ReadonlyArray<SlingPuckThemeDefinition> = [
  {
    id: 'classic',
    label: 'Classic',
    subtitle: 'Birch & Walnut',
    surfaceType: 'wood',
    boardCenter: '#e4c390',
    boardMid: '#d1a86f',
    boardEdge: '#b88c51',
    grainRgb: '110, 68, 28',
    grainAlpha: 0.085,
    laneStripeColor: 'rgba(102, 62, 24, 0.075)',
    arrowColor: 'rgba(92, 52, 20, 0.17)',
    centerLineColor: 'rgba(102, 62, 24, 0.25)',
    gateHighlightColor: 'rgba(253, 224, 71, 0.22)',
    railStart: '#6c4022',
    railMid: '#482813',
    railEnd: '#2b1508',
    railBevel: 'rgba(247, 214, 152, 0.30)',
    dividerStart: '#7d4c2a',
    dividerMid: '#523018',
    dividerEnd: '#321a0b',
    pegFill: '#d9a441',
    pegRim: '#5c3c09',
    bandColorP1: '#c83e32',
    bandColorP2: '#2d3748',
    bandTensionColor: '#f59e0b',
    p1TopLight: '#fffdf7',
    p1TopMid: '#efe0c1',
    p1TopDark: '#bfa171',
    p1Rim: '#785a32',
    p1Ring: 'rgba(120, 90, 50, 0.45)',
    p1Label: 'Ivory',
    p2TopLight: '#5a504a',
    p2TopMid: '#2a2421',
    p2TopDark: '#120f0d',
    p2Rim: '#090706',
    p2Ring: 'rgba(235, 214, 180, 0.32)',
    p2Label: 'Ebony',
    previewSurface: '#d4ac73',
    previewRail: '#482813',
    previewAccent: '#f5e6c8',
  },
  {
    id: 'royal',
    label: 'Royal',
    subtitle: 'Navy & Brass',
    surfaceType: 'felt',
    boardCenter: '#184b85',
    boardMid: '#103563',
    boardEdge: '#092140',
    grainRgb: '200, 225, 255',
    grainAlpha: 0.04,
    laneStripeColor: 'rgba(255, 255, 255, 0.04)',
    arrowColor: 'rgba(251, 191, 36, 0.2)',
    centerLineColor: 'rgba(147, 197, 253, 0.22)',
    gateHighlightColor: 'rgba(56, 189, 248, 0.24)',
    railStart: '#4c3528',
    railMid: '#2e1f17',
    railEnd: '#1a100b',
    railBevel: 'rgba(253, 224, 71, 0.28)',
    dividerStart: '#5e4232',
    dividerMid: '#3c291e',
    dividerEnd: '#211610',
    pegFill: '#eab308',
    pegRim: '#713f12',
    bandColorP1: '#fbbf24',
    bandColorP2: '#38bdf8',
    bandTensionColor: '#fb7185',
    p1TopLight: '#fef08a',
    p1TopMid: '#f59e0b',
    p1TopDark: '#b45309',
    p1Rim: '#78350f',
    p1Ring: 'rgba(255, 251, 235, 0.55)',
    p1Label: 'Amber',
    p2TopLight: '#a5f3fc',
    p2TopMid: '#06b6d4',
    p2TopDark: '#0e7490',
    p2Rim: '#164e63',
    p2Ring: 'rgba(236, 254, 255, 0.5)',
    p2Label: 'Cyan',
    previewSurface: '#123b6c',
    previewRail: '#2e1f17',
    previewAccent: '#f59e0b',
  },
  {
    id: 'forest',
    label: 'Forest',
    subtitle: 'Emerald & Pine',
    surfaceType: 'felt',
    boardCenter: '#188055',
    boardMid: '#105f3e',
    boardEdge: '#083a26',
    grainRgb: '215, 255, 232',
    grainAlpha: 0.045,
    laneStripeColor: 'rgba(236, 253, 245, 0.06)',
    arrowColor: 'rgba(253, 230, 138, 0.24)',
    centerLineColor: 'rgba(187, 247, 208, 0.26)',
    gateHighlightColor: 'rgba(134, 239, 172, 0.28)',
    railStart: '#28593f',
    railMid: '#183b28',
    railEnd: '#0c2116',
    railBevel: 'rgba(187, 247, 208, 0.28)',
    dividerStart: '#32684b',
    dividerMid: '#1e4631',
    dividerEnd: '#10291c',
    pegFill: '#e6b84c',
    pegRim: '#5f430a',
    bandColorP1: '#f0c85a',
    bandColorP2: '#e25a47',
    bandTensionColor: '#fef08a',
    p1TopLight: '#fffdf4',
    p1TopMid: '#f2e4c2',
    p1TopDark: '#c2a773',
    p1Rim: '#6d5529',
    p1Ring: 'rgba(109, 85, 41, 0.45)',
    p1Label: 'Ivory',
    p2TopLight: '#fca592',
    p2TopMid: '#c94335',
    p2TopDark: '#7d1e15',
    p2Rim: '#4a100b',
    p2Ring: 'rgba(255, 241, 230, 0.48)',
    p2Label: 'Crimson',
    previewSurface: '#106240',
    previewRail: '#183b28',
    previewAccent: '#e6b84c',
  },
];

export function getSlingPuckTheme(id: SlingPuckThemeId): SlingPuckThemeDefinition {
  return SLINGPUCK_THEMES.find((t) => t.id === id) ?? SLINGPUCK_THEMES[0];
}

export function sanitizeSlingPuckThemeId(raw: unknown): SlingPuckThemeId {
  if (raw === 'royal' || raw === 'forest' || raw === 'classic') {
    return raw;
  }
  // Preserve players who previously selected 'oak' on the renamed 'Classic' wood theme.
  if (raw === 'oak') {
    return 'classic';
  }
  return 'classic';
}

export function loadSlingPuckTheme(): SlingPuckThemeId {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return sanitizeSlingPuckThemeId(window.localStorage.getItem(SLINGPUCK_THEME_STORAGE_KEY));
    }
  } catch {
    // ignore storage errors
  }
  return 'classic';
}

export function saveSlingPuckTheme(id: SlingPuckThemeId): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SLINGPUCK_THEME_STORAGE_KEY, id);
    }
  } catch {
    // ignore storage errors
  }
}
