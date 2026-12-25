import type { PoolThemeId } from './poolTypes';

export const POOL_THEME_STORAGE_KEY = 'playpal_pool_theme_v1';

export interface PoolThemeDefinition {
  id: PoolThemeId;
  label: string;
  subtitle: string;
  feltCenter: string;
  feltMid: string;
  feltEdge: string;
  feltGrainRgb: string;
  cushionFace: string;
  cushionShade: string;
  railStart: string;
  railMid: string;
  railEnd: string;
  railBevel: string;
  cornerPlateHi: string;
  cornerPlateMid: string;
  cornerPlateDark: string;
  diamondFill: string;
  diamondStroke: string;
  headStringColor: string;
  pocketCupInner: string;
  pocketCupRim: string;
  cueButt: string;
  cueWrap: string;
  previewFelt: string;
  previewRail: string;
  previewAccent: string;
}

export const POOL_THEMES: ReadonlyArray<PoolThemeDefinition> = [
  {
    id: 'classic-green',
    label: 'Classic Green',
    subtitle: 'Mahogany & Brass',
    feltCenter: '#138255',
    feltMid: '#0d6340',
    feltEdge: '#073c26',
    feltGrainRgb: '255, 255, 240',
    cushionFace: '#0a5134',
    cushionShade: '#052b1b',
    railStart: '#7d4425',
    railMid: '#522914',
    railEnd: '#32160a',
    railBevel: 'rgba(247, 207, 134, 0.28)',
    cornerPlateHi: '#f6d887',
    cornerPlateMid: '#c69334',
    cornerPlateDark: '#6b4a11',
    diamondFill: '#f7efd8',
    diamondStroke: '#462612',
    headStringColor: 'rgba(240, 253, 244, 0.28)',
    pocketCupInner: '#050606',
    pocketCupRim: '#22140c',
    cueButt: '#5c2c16',
    cueWrap: '#1f2937',
    previewFelt: '#0e6b46',
    previewRail: '#522914',
    previewAccent: '#d9a441',
  },
  {
    id: 'tournament-blue',
    label: 'Tournament Blue',
    subtitle: 'Walnut & Steel',
    feltCenter: '#1f88cc',
    feltMid: '#156299',
    feltEdge: '#0c3f68',
    feltGrainRgb: '224, 242, 254',
    cushionFace: '#104f7e',
    cushionShade: '#082c48',
    railStart: '#5a4033',
    railMid: '#3a281f',
    railEnd: '#201510',
    railBevel: 'rgba(203, 213, 225, 0.25)',
    cornerPlateHi: '#f1f5f9',
    cornerPlateMid: '#94a3b8',
    cornerPlateDark: '#475569',
    diamondFill: '#e2e8f0',
    diamondStroke: '#1e293b',
    headStringColor: 'rgba(224, 242, 254, 0.34)',
    pocketCupInner: '#05070a',
    pocketCupRim: '#1e252e',
    cueButt: '#1e3a5f',
    cueWrap: '#0f172a',
    previewFelt: '#166aa6',
    previewRail: '#3a281f',
    previewAccent: '#cbd5e1',
  },
  {
    id: 'burgundy-lounge',
    label: 'Burgundy Lounge',
    subtitle: 'Espresso & Gold',
    feltCenter: '#8d243c',
    feltMid: '#68172b',
    feltEdge: '#3e0c18',
    feltGrainRgb: '255, 228, 230',
    cushionFace: '#541222',
    cushionShade: '#2e0811',
    railStart: '#492d24',
    railMid: '#2e1a15',
    railEnd: '#1a0e0b',
    railBevel: 'rgba(253, 224, 71, 0.25)',
    cornerPlateHi: '#fde68a',
    cornerPlateMid: '#d4a02c',
    cornerPlateDark: '#714e0b',
    diamondFill: '#fef3c7',
    diamondStroke: '#2e1a15',
    headStringColor: 'rgba(255, 241, 242, 0.28)',
    pocketCupInner: '#080405',
    pocketCupRim: '#21130e',
    cueButt: '#4c1122',
    cueWrap: '#18181b',
    previewFelt: '#68172b',
    previewRail: '#2e1a15',
    previewAccent: '#eab308',
  },
];

export function getPoolTheme(id: PoolThemeId): PoolThemeDefinition {
  return POOL_THEMES.find((t) => t.id === id) ?? POOL_THEMES[0];
}

export function sanitizePoolThemeId(raw: unknown): PoolThemeId {
  if (raw === 'tournament-blue' || raw === 'burgundy-lounge' || raw === 'classic-green') {
    return raw;
  }
  return 'classic-green';
}

export function loadPoolTheme(): PoolThemeId {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return sanitizePoolThemeId(window.localStorage.getItem(POOL_THEME_STORAGE_KEY));
    }
  } catch {
    // ignore storage errors
  }
  return 'classic-green';
}

export function savePoolTheme(id: PoolThemeId): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(POOL_THEME_STORAGE_KEY, id);
    }
  } catch {
    // ignore storage errors
  }
}
