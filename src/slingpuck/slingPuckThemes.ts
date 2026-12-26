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
    id: 'oak',
    label: 'Oak',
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
    id: 'classic',
    label: 'Classic',
    subtitle: 'Crimson & Mahogany',
    surfaceType: 'wood',
    boardCenter: '#8e2433',
    boardMid: '#6b1825',
    boardEdge: '#430e17',
    grainRgb: '255, 220, 215',
    grainAlpha: 0.05,
    laneStripeColor: 'rgba(255, 240, 230, 0.045)',
    arrowColor: 'rgba(253, 230, 138, 0.2)',
    centerLineColor: 'rgba(254, 243, 199, 0.22)',
    gateHighlightColor: 'rgba(251, 191, 36, 0.22)',
    railStart: '#5a3222',
    railMid: '#3a1f14',
    railEnd: '#200f09',
    railBevel: 'rgba(253, 224, 71, 0.28)',
    dividerStart: '#693c28',
    dividerMid: '#442416',
    dividerEnd: '#24120a',
    pegFill: '#f5d07a',
    pegRim: '#6d4b12',
    bandColorP1: '#eab308',
    bandColorP2: '#e2e8f0',
    bandTensionColor: '#fb7185',
    p1TopLight: '#fffbeb',
    p1TopMid: '#f3dfb4',
    p1TopDark: '#c4a46a',
    p1Rim: '#785a2c',
    p1Ring: 'rgba(120, 90, 44, 0.45)',
    p1Label: 'Cream',
    p2TopLight: '#64748b',
    p2TopMid: '#272c35',
    p2TopDark: '#101318',
    p2Rim: '#050608',
    p2Ring: 'rgba(241, 245, 249, 0.34)',
    p2Label: 'Charcoal',
    previewSurface: '#6b1825',
    previewRail: '#3a1f14',
    previewAccent: '#eab308',
  },
];

export function getSlingPuckTheme(id: SlingPuckThemeId): SlingPuckThemeDefinition {
  return SLINGPUCK_THEMES.find((t) => t.id === id) ?? SLINGPUCK_THEMES[0];
}

export function sanitizeSlingPuckThemeId(raw: unknown): SlingPuckThemeId {
  if (raw === 'royal' || raw === 'classic' || raw === 'oak') {
    return raw;
  }
  return 'oak';
}

export function loadSlingPuckTheme(): SlingPuckThemeId {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return sanitizeSlingPuckThemeId(window.localStorage.getItem(SLINGPUCK_THEME_STORAGE_KEY));
    }
  } catch {
    // ignore storage errors
  }
  return 'oak';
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
