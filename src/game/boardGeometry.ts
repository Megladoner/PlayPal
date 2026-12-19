import type { PlayerColor } from './types';

export interface GridCoord {
  col: number; // 0..14
  row: number; // 0..14
}

/**
 * Exact 52-square clockwise outer track matching the classic 15×15 Ludo board
 * (Blue starts top-left arm, Red top arm, Green right arm, Yellow bottom arm).
 */
export const OUTER_TRACK: GridCoord[] = [
  // Blue start -> top-left corner going right (0..4)
  { col: 1, row: 6 },  // 0  - Blue Start
  { col: 2, row: 6 },  // 1
  { col: 3, row: 6 },  // 2
  { col: 4, row: 6 },  // 3
  { col: 5, row: 6 },  // 4
  // Up left column of top arm (5..10)
  { col: 6, row: 5 },  // 5
  { col: 6, row: 4 },  // 6
  { col: 6, row: 3 },  // 7
  { col: 6, row: 2 },  // 8  - Safe Star
  { col: 6, row: 1 },  // 9
  { col: 6, row: 0 },  // 10
  // Across top edge (11..12)
  { col: 7, row: 0 },  // 11 - Red Entry Arrow ↓
  { col: 8, row: 0 },  // 12
  // Down right column of top arm (13..17)
  { col: 8, row: 1 },  // 13 - Red Start
  { col: 8, row: 2 },  // 14
  { col: 8, row: 3 },  // 15
  { col: 8, row: 4 },  // 16
  { col: 8, row: 5 },  // 17
  // Right along top row of right arm (18..23)
  { col: 9, row: 6 },  // 18
  { col: 10, row: 6 }, // 19
  { col: 11, row: 6 }, // 20
  { col: 12, row: 6 }, // 21 - Safe Star
  { col: 13, row: 6 }, // 22
  { col: 14, row: 6 }, // 23
  // Down right edge (24..25)
  { col: 14, row: 7 }, // 24 - Green Entry Arrow ←
  { col: 14, row: 8 }, // 25
  // Left along bottom row of right arm (26..30)
  { col: 13, row: 8 }, // 26 - Green Start
  { col: 12, row: 8 }, // 27
  { col: 11, row: 8 }, // 28
  { col: 10, row: 8 }, // 29
  { col: 9, row: 8 },  // 30
  // Down right column of bottom arm (31..36)
  { col: 8, row: 9 },  // 31
  { col: 8, row: 10 }, // 32
  { col: 8, row: 11 }, // 33
  { col: 8, row: 12 }, // 34 - Safe Star
  { col: 8, row: 13 }, // 35
  { col: 8, row: 14 }, // 36
  // Left along bottom edge (37..38)
  { col: 7, row: 14 }, // 37 - Yellow Entry Arrow ↑
  { col: 6, row: 14 }, // 38
  // Up left column of bottom arm (39..43)
  { col: 6, row: 13 }, // 39 - Yellow Start
  { col: 6, row: 12 }, // 40
  { col: 6, row: 11 }, // 41
  { col: 6, row: 10 }, // 42
  { col: 6, row: 9 },  // 43
  // Left along bottom row of left arm (44..49)
  { col: 5, row: 8 },  // 44
  { col: 4, row: 8 },  // 45
  { col: 3, row: 8 },  // 46
  { col: 2, row: 8 },  // 47 - Safe Star
  { col: 1, row: 8 },  // 48
  { col: 0, row: 8 },  // 49
  // Up left edge (50..51)
  { col: 0, row: 7 },  // 50 - Blue Entry Arrow →
  { col: 0, row: 6 },  // 51
];

export const START_INDEX: Record<PlayerColor, number> = {
  blue: 0,
  red: 13,
  green: 26,
  yellow: 39,
};

/**
 * 8 safe outer-track indices (4 colored start squares + 4 star squares).
 */
export const SAFE_OUTER_INDICES = new Set<number>([0, 8, 13, 21, 26, 34, 39, 47]);

export const STAR_OUTER_INDICES = new Set<number>([8, 21, 34, 47]);

export const ARROW_CELLS: Array<{ col: number; row: number; dir: 'right' | 'down' | 'left' | 'up'; color: PlayerColor }> = [
  { col: 0, row: 7, dir: 'right', color: 'blue' },
  { col: 7, row: 0, dir: 'down', color: 'red' },
  { col: 14, row: 7, dir: 'left', color: 'green' },
  { col: 7, row: 14, dir: 'up', color: 'yellow' },
];

export const HOME_STRETCH: Record<PlayerColor, GridCoord[]> = {
  blue: [
    { col: 1, row: 7 },
    { col: 2, row: 7 },
    { col: 3, row: 7 },
    { col: 4, row: 7 },
    { col: 5, row: 7 },
  ],
  red: [
    { col: 7, row: 1 },
    { col: 7, row: 2 },
    { col: 7, row: 3 },
    { col: 7, row: 4 },
    { col: 7, row: 5 },
  ],
  green: [
    { col: 13, row: 7 },
    { col: 12, row: 7 },
    { col: 11, row: 7 },
    { col: 10, row: 7 },
    { col: 9, row: 7 },
  ],
  yellow: [
    { col: 7, row: 13 },
    { col: 7, row: 12 },
    { col: 7, row: 11 },
    { col: 7, row: 10 },
    { col: 7, row: 9 },
  ],
};

/**
 * Exact center-coordinates (in 0..15 board grid units, so center of square c is c + 0.5)
 * for each of the 4 circular slots inside each quadrant's white inner square.
 * Each quadrant is 6×6, inner white square is 4×4 inset by 1 cell.
 */
export const BASE_SLOTS: Record<PlayerColor, Array<{ x: number; y: number }>> = {
  blue: [
    { x: 2.0, y: 2.0 },
    { x: 4.0, y: 2.0 },
    { x: 2.0, y: 4.0 },
    { x: 4.0, y: 4.0 },
  ],
  red: [
    { x: 11.0, y: 2.0 },
    { x: 13.0, y: 2.0 },
    { x: 11.0, y: 4.0 },
    { x: 13.0, y: 4.0 },
  ],
  yellow: [
    { x: 2.0, y: 11.0 },
    { x: 4.0, y: 11.0 },
    { x: 2.0, y: 13.0 },
    { x: 4.0, y: 13.0 },
  ],
  green: [
    { x: 11.0, y: 11.0 },
    { x: 13.0, y: 11.0 },
    { x: 11.0, y: 13.0 },
    { x: 13.0, y: 13.0 },
  ],
};

/**
 * Position of finished tokens resting inside each color's center triangle.
 */
export const HOME_GOAL_SLOTS: Record<PlayerColor, Array<{ x: number; y: number }>> = {
  blue: [
    { x: 6.45, y: 7.5 },
    { x: 6.22, y: 7.1 },
    { x: 6.22, y: 7.9 },
    { x: 6.72, y: 7.5 },
  ],
  red: [
    { x: 7.5, y: 6.45 },
    { x: 7.1, y: 6.22 },
    { x: 7.9, y: 6.22 },
    { x: 7.5, y: 6.72 },
  ],
  green: [
    { x: 8.55, y: 7.5 },
    { x: 8.78, y: 7.1 },
    { x: 8.78, y: 7.9 },
    { x: 8.28, y: 7.5 },
  ],
  yellow: [
    { x: 7.5, y: 8.55 },
    { x: 7.1, y: 8.78 },
    { x: 7.9, y: 8.78 },
    { x: 7.5, y: 8.28 },
  ],
};

export const MAX_PROGRESS = 56;
export const OUTER_PROGRESS_LIMIT = 50; // 0..50 are on OUTER_TRACK, 51..55 on HOME_STRETCH, 56 = HOME

/**
 * Converts a token's relative progress (0..50) to its absolute index on OUTER_TRACK (0..51).
 * Returns null if the token is in base (-1), home stretch (51..55), or finished (56).
 */
export function getOuterTrackIndex(color: PlayerColor, progress: number): number | null {
  if (progress < 0 || progress > OUTER_PROGRESS_LIMIT) {
    return null;
  }
  return (START_INDEX[color] + progress) % OUTER_TRACK.length;
}

export function isSafeProgress(color: PlayerColor, progress: number): boolean {
  if (progress < 0 || progress > OUTER_PROGRESS_LIMIT) {
    return true; // Base, home column, and goal are always safe
  }
  const outerIdx = getOuterTrackIndex(color, progress);
  return outerIdx !== null && SAFE_OUTER_INDICES.has(outerIdx);
}

/**
 * Returns normalized board coordinates (0..15) for a token center.
 */
export function getTokenBoardPosition(
  color: PlayerColor,
  index: number,
  progress: number,
): { x: number; y: number } {
  if (progress < 0) {
    return BASE_SLOTS[color][index] ?? BASE_SLOTS[color][0];
  }
  if (progress <= OUTER_PROGRESS_LIMIT) {
    const outerIdx = getOuterTrackIndex(color, progress)!;
    const cell = OUTER_TRACK[outerIdx];
    return { x: cell.col + 0.5, y: cell.row + 0.5 };
  }
  if (progress < MAX_PROGRESS) {
    const stretchIdx = progress - (OUTER_PROGRESS_LIMIT + 1);
    const cell = HOME_STRETCH[color][stretchIdx] ?? HOME_STRETCH[color][4];
    return { x: cell.col + 0.5, y: cell.row + 0.5 };
  }
  return HOME_GOAL_SLOTS[color][index] ?? HOME_GOAL_SLOTS[color][0];
}

/**
 * Visual offsets & scale when multiple tokens share the same board cell.
 */
export function getStackLayout(count: number, positionIndex: number): { dx: number; dy: number; scale: number } {
  if (count <= 1) {
    return { dx: 0, dy: 0, scale: 1 };
  }
  if (count === 2) {
    return {
      dx: positionIndex === 0 ? -0.18 : 0.18,
      dy: positionIndex === 0 ? -0.05 : 0.05,
      scale: 0.82,
    };
  }
  if (count === 3) {
    const offsets = [
      { dx: 0, dy: -0.2 },
      { dx: -0.2, dy: 0.14 },
      { dx: 0.2, dy: 0.14 },
    ];
    const o = offsets[positionIndex % 3];
    return { ...o, scale: 0.74 };
  }
  const offsets = [
    { dx: -0.2, dy: -0.18 },
    { dx: 0.2, dy: -0.18 },
    { dx: -0.2, dy: 0.18 },
    { dx: 0.2, dy: 0.18 },
  ];
  const o = offsets[positionIndex % 4];
  return { ...o, scale: 0.68 };
}

export const COLOR_THEME: Record<
  PlayerColor,
  {
    label: string;
    primary: string;
    dark: string;
    light: string;
    accentBg: string;
    border: string;
    text: string;
  }
> = {
  blue: {
    label: 'Blue',
    primary: '#26a6f5',
    dark: '#0c78be',
    light: '#7fd0ff',
    accentBg: '#1c96e6',
    border: '#0c6fb0',
    text: '#084c7a',
  },
  red: {
    label: 'Red',
    primary: '#e61c24',
    dark: '#a71016',
    light: '#ff7076',
    accentBg: '#dc2626',
    border: '#991b1b',
    text: '#7f1d1d',
  },
  green: {
    label: 'Green',
    primary: '#12994a',
    dark: '#0b6d34',
    light: '#52d687',
    accentBg: '#16a34a',
    border: '#166534',
    text: '#14532d',
  },
  yellow: {
    label: 'Yellow',
    primary: '#f5d216',
    dark: '#c29f00',
    light: '#fff07c',
    accentBg: '#eab308',
    border: '#a16207',
    text: '#713f12',
  },
};
