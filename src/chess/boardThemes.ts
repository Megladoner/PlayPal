import type { CSSProperties } from 'react';

export type BoardThemeId = 'royal' | 'forest' | 'classic';

export interface BoardThemeDefinition {
  id: BoardThemeId;
  label: string;
  lightSquare: string;
  darkSquare: string;
  lightSquareGrain?: string;
  darkSquareGrain?: string;
  lightNotationColor: string;
  darkNotationColor: string;
  frameClassName: string;
  lastMoveOverlay: string;
  selectedOverlay: string;
  legalDotColor: string;
  legalCaptureRingColor: string;
  dropRingColor: string;
  bestMoveArrowColor: string;
  previewLight: string;
  previewDark: string;
  previewFrame: string;
}

const MAPLE_GRAIN =
  'repeating-linear-gradient(176deg, rgba(145, 96, 48, 0.055) 0px, rgba(145, 96, 48, 0.055) 2px, transparent 2px, transparent 7px), linear-gradient(135deg, rgba(255, 245, 224, 0.24) 0%, rgba(176, 124, 68, 0.14) 100%)';

const WALNUT_GRAIN =
  'repeating-linear-gradient(177deg, rgba(46, 22, 8, 0.14) 0px, rgba(46, 22, 8, 0.14) 2px, transparent 2px, transparent 6px), linear-gradient(135deg, rgba(214, 158, 106, 0.14) 0%, rgba(58, 28, 12, 0.2) 100%)';

export const BOARD_THEMES: BoardThemeDefinition[] = [
  {
    id: 'royal',
    label: 'Royal',
    lightSquare: '#f0e7d5',
    darkSquare: '#3a6ea5',
    lightNotationColor: '#3a6ea5',
    darkNotationColor: '#f0e7d5',
    frameClassName:
      'border-[3px] border-amber-400/85 bg-[#052654] shadow-[0_12px_34px_rgba(4,22,54,0.65)]',
    lastMoveOverlay: 'rgba(244, 196, 48, 0.44)',
    selectedOverlay: 'rgba(253, 224, 71, 0.56)',
    legalDotColor: 'rgba(15, 23, 42, 0.36)',
    legalCaptureRingColor: 'rgba(15, 23, 42, 0.42)',
    dropRingColor: 'rgba(253, 224, 71, 0.92)',
    bestMoveArrowColor: 'rgba(16, 185, 129, 0.94)',
    previewLight: '#f0e7d5',
    previewDark: '#3a6ea5',
    previewFrame: '#f5b82e',
  },
  {
    id: 'forest',
    label: 'Forest',
    lightSquare: '#eeeed2',
    darkSquare: '#5e884b',
    lightNotationColor: '#456a35',
    darkNotationColor: '#eeeed2',
    frameClassName:
      'border-[4px] border-[#2e4d26] ring-1 ring-[#98c275]/70 bg-[#263f20] shadow-[0_12px_34px_rgba(12,28,14,0.68)]',
    lastMoveOverlay: 'rgba(246, 246, 105, 0.50)',
    selectedOverlay: 'rgba(250, 204, 21, 0.58)',
    legalDotColor: 'rgba(15, 23, 42, 0.36)',
    legalCaptureRingColor: 'rgba(15, 23, 42, 0.42)',
    dropRingColor: 'rgba(254, 240, 138, 0.95)',
    bestMoveArrowColor: 'rgba(14, 165, 233, 0.95)',
    previewLight: '#eeeed2',
    previewDark: '#5e884b',
    previewFrame: '#98c275',
  },
  {
    id: 'classic',
    label: 'Classic',
    lightSquare: '#e8cfa6',
    darkSquare: '#9c6644',
    lightSquareGrain: MAPLE_GRAIN,
    darkSquareGrain: WALNUT_GRAIN,
    lightNotationColor: '#6f4326',
    darkNotationColor: '#f5e4c8',
    frameClassName:
      'border-[5px] border-[#5c361d] ring-1 ring-[#d4a367]/80 chess-frame-classic shadow-[0_14px_36px_rgba(30,14,6,0.72)]',
    lastMoveOverlay: 'rgba(250, 204, 21, 0.44)',
    selectedOverlay: 'rgba(253, 224, 71, 0.56)',
    legalDotColor: 'rgba(34, 18, 8, 0.42)',
    legalCaptureRingColor: 'rgba(34, 18, 8, 0.48)',
    dropRingColor: 'rgba(254, 240, 138, 0.95)',
    bestMoveArrowColor: 'rgba(16, 185, 129, 0.95)',
    previewLight: '#e8cfa6',
    previewDark: '#9c6644',
    previewFrame: '#c9975b',
  },
];

export const DEFAULT_BOARD_THEME_ID: BoardThemeId = 'royal';
const BOARD_THEME_STORAGE_KEY = 'playpal.chess.boardTheme';

function isValidBoardThemeId(value: string | null): value is BoardThemeId {
  return value === 'royal' || value === 'forest' || value === 'classic';
}

export function getBoardTheme(id: BoardThemeId): BoardThemeDefinition {
  return BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0];
}

export function loadSavedBoardTheme(): BoardThemeId {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_BOARD_THEME_ID;
    }
    const stored = window.localStorage.getItem(BOARD_THEME_STORAGE_KEY);
    return isValidBoardThemeId(stored) ? stored : DEFAULT_BOARD_THEME_ID;
  } catch {
    return DEFAULT_BOARD_THEME_ID;
  }
}

export function saveBoardTheme(id: BoardThemeId): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(BOARD_THEME_STORAGE_KEY, id);
  } catch {
    // Ignore storage quota or private-browsing failures
  }
}

export function getSquareStyleForTheme(
  theme: BoardThemeDefinition,
  isLight: boolean,
): CSSProperties {
  const grain = isLight ? theme.lightSquareGrain : theme.darkSquareGrain;
  return {
    backgroundColor: isLight ? theme.lightSquare : theme.darkSquare,
    ...(grain ? { backgroundImage: grain } : {}),
  };
}

export function isLightChessSquare(square: string): boolean {
  const fileIdx = square.charCodeAt(0) - 97;
  const rankIdx = Number(square[1]) - 1;
  return (fileIdx + rankIdx) % 2 === 1;
}
