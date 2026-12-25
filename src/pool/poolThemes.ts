import type { PoolThemeId } from './poolTypes';

export interface PoolTheme {
  id: PoolThemeId;
  label: string;
  felt: string;
  feltEdge: string;
  cushion: string;
  wood: string;
  woodDark: string;
  metal: string;
  metalDark: string;
}

export const POOL_THEMES: PoolTheme[] = [
  { id: 'green', label: 'Classic Green', felt: '#178a58', feltEdge: '#0d5c3a', cushion: '#106b43', wood: '#7b3a20', woodDark: '#45190d', metal: '#e8c66a', metalDark: '#8a6a22' },
  { id: 'blue', label: 'Tournament Blue', felt: '#1787d4', feltEdge: '#0b5796', cushion: '#0e6db3', wood: '#4a3125', woodDark: '#24160f', metal: '#d5dbe1', metalDark: '#6d7781' },
  { id: 'burgundy', label: 'Burgundy Lounge', felt: '#8a2340', feltEdge: '#571226', cushion: '#6d1a31', wood: '#3b241b', woodDark: '#1b0f0b', metal: '#f0cf7a', metalDark: '#93702a' },
];

const KEY = 'playpal_pool_theme';

export const getPoolTheme = (id: PoolThemeId) => POOL_THEMES.find((t) => t.id === id) ?? POOL_THEMES[0]!;

export function loadPoolTheme(): PoolThemeId {
  try {
    return getPoolTheme(window.localStorage.getItem(KEY) as PoolThemeId).id;
  } catch {
    return 'green';
  }
}

export function savePoolTheme(id: PoolThemeId): void {
  try {
    window.localStorage.setItem(KEY, id);
  } catch {
    // Storage can be unavailable in private browsing.
  }
}
