export type SlingPuckSide = 'p1' | 'p2';
export type SlingPuckGameMode = 'local' | 'ai' | 'online';
export type SlingPuckAiDifficulty = 'rookie' | 'casual' | 'club' | 'master';
export type SlingPuckThemeId = 'classic' | 'royal' | 'forest';
export type SlingPuckMatchPhase = 'countdown' | 'playing' | 'gameover';

export interface SlingPuckAiLevelInfo {
  id: SlingPuckAiDifficulty;
  label: string;
  description: string;
}

export const SLINGPUCK_AI_LEVELS: ReadonlyArray<SlingPuckAiLevelInfo> = [
  { id: 'rookie', label: 'Rookie', description: 'Relaxed pace with wider aim scatter' },
  { id: 'casual', label: 'Casual', description: 'Steady rhythm through the center gate' },
  { id: 'club', label: 'Club', description: 'Fast clears with crisp direct shots' },
  { id: 'master', label: 'Master', description: 'Rapid shots with tight gate alignment' },
];

// Logical portrait coordinate space (authentic Fast Sling Puck ratio ~1:1.68)
export const BOARD_W = 500;
export const BOARD_H = 840;
export const RAIL_THICKNESS = 18;

export const PLAY_MIN_X = RAIL_THICKNESS;
export const PLAY_MAX_X = BOARD_W - RAIL_THICKNESS;
export const PLAY_MIN_Y = RAIL_THICKNESS;
export const PLAY_MAX_Y = BOARD_H - RAIL_THICKNESS;
export const PLAY_W = PLAY_MAX_X - PLAY_MIN_X;
export const PLAY_H = PLAY_MAX_Y - PLAY_MIN_Y;
export const PLAY_CENTER_X = BOARD_W / 2;
export const DIVIDER_Y = BOARD_H / 2;

// Puck & divider wall geometry
export const PUCK_RADIUS = 24;
export const PUCK_DIAMETER = PUCK_RADIUS * 2;
export const PUCKS_PER_SIDE = 5;

export const DIVIDER_HALF_THICK = 13;
export const DIVIDER_TOP_Y = DIVIDER_Y - DIVIDER_HALF_THICK;
export const DIVIDER_BOTTOM_Y = DIVIDER_Y + DIVIDER_HALF_THICK;
// Comfortable ~1.625x puck diameter opening so clean shots flow smoothly through the gate
export const GATE_HALF_WIDTH = 39;
export const GATE_LEFT_X = PLAY_CENTER_X - GATE_HALF_WIDTH;
export const GATE_RIGHT_X = PLAY_CENTER_X + GATE_HALF_WIDTH;
export const GATE_CORNER_RADIUS = DIVIDER_HALF_THICK;
export const GATE_LEFT_CORNER_X = GATE_LEFT_X - GATE_CORNER_RADIUS;
export const GATE_RIGHT_CORNER_X = GATE_RIGHT_X + GATE_CORNER_RADIUS;

// Elastic bungee band anchor positions (creates a natural sling pocket behind each band)
export const BAND_OFFSET_FROM_BACK = 132;
export const P1_BAND_Y = PLAY_MAX_Y - BAND_OFFSET_FROM_BACK;
export const P2_BAND_Y = PLAY_MIN_Y + BAND_OFFSET_FROM_BACK;
export const MAX_BAND_STRETCH = BAND_OFFSET_FROM_BACK - PUCK_RADIUS; // 108px
export const MIN_BAND_STRETCH = 2; // Tiny release threshold so intentional pulls fire cleanly forward

// Realistic wooden tabletop Fast Sling Puck launch speeds (~1.85 * BOARD_H/s at max pullback)
export const MIN_LAUNCH_SPEED = 560;
export const MAX_LAUNCH_SPEED = 1560;
export const MAX_FLICK_SPEED = 360;
export const MAX_AIM_ANGLE_SIN = 0.68; // ~43 deg max so shots always drive forward naturally

// Physics constants (smooth waxed-wood glide, realistic wood clack restitution)
export const FIXED_DT = 1 / 60;
export const PHYSICS_SUBSTEPS = 8;
export const SOLVER_ITERATIONS = 3;
export const PUCK_RESTITUTION = 0.84;
export const RAIL_RESTITUTION = 0.68;
export const DIVIDER_RESTITUTION = 0.72;
export const WOOD_FRICTION_DECEL = 225;
export const LINEAR_DAMPING = 0.88;
export const STOP_SPEED_THRESHOLD = 10;

export interface SlingPuck {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  side: SlingPuckSide;
  /** Original owner palette so players can enjoy visual color contrast across sides */
  initialOwner: SlingPuckSide;
  spinAngle: number;
  angularVel: number;
}

export interface SlingPuckEvent {
  type: 'puck_hit' | 'rail_hit' | 'divider_hit' | 'gate_cross';
  intensity: number;
  x: number;
  y: number;
  puckId: number;
}

export interface SlingPuckCounts {
  p1: number;
  p2: number;
}

export interface SlingPuckConfig {
  mode?: SlingPuckGameMode;
  aiDifficulty?: SlingPuckAiDifficulty;
  p1Name: string;
  p2Name: string;
}

export interface SlingPuckMatchStats {
  p1Slings: number;
  p2Slings: number;
  totalSlings: number;
  durationMs: number;
}

export interface SlingPuckGameState {
  config: SlingPuckConfig;
  pucks: SlingPuck[];
  phase: SlingPuckMatchPhase;
  winner: SlingPuckSide | null;
  counts: SlingPuckCounts;
  stats: SlingPuckMatchStats;
}
