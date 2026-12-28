export type PieceKind = 'white' | 'black' | 'queen' | 'striker';
export type PlayerSide = 'white' | 'black';
export type CarromMatchMode = 'classic' | 'tower';
export type CarromTurnPhase = 'aiming' | 'moving' | 'penalty' | 'toss' | 'gameover';

export const BOARD_SIZE = 600;
export const BOARD_CENTER = BOARD_SIZE / 2;
export const FRAME_THICKNESS = 44;
export const PLAY_MIN = FRAME_THICKNESS;
export const PLAY_MAX = BOARD_SIZE - FRAME_THICKNESS;
export const PLAY_SIZE = PLAY_MAX - PLAY_MIN; // 512

export const COIN_RADIUS = 13.5;
export const STRIKER_RADIUS = 18.5;
export const POCKET_RADIUS = 24;

export const COIN_MASS = 1.0;
export const STRIKER_MASS = 2.6;

export const COINS_PER_PLAYER = 9;
export const QUEEN_BONUS_POINTS = 3;

export const TOWER_WHITE_POINTS = 10;
export const TOWER_BLACK_POINTS = 5;
export const TOWER_QUEEN_POINTS = 50;

// Pocket centers sit right inside the 4 inner corners
const POCKET_OFFSET = POCKET_RADIUS - 3.5;
export const POCKETS: ReadonlyArray<{ x: number; y: number }> = [
  { x: PLAY_MIN + POCKET_OFFSET, y: PLAY_MIN + POCKET_OFFSET },
  { x: PLAY_MAX - POCKET_OFFSET, y: PLAY_MIN + POCKET_OFFSET },
  { x: PLAY_MIN + POCKET_OFFSET, y: PLAY_MAX - POCKET_OFFSET },
  { x: PLAY_MAX - POCKET_OFFSET, y: PLAY_MAX - POCKET_OFFSET },
];

// Baselines for White (bottom) and Black (top), matching left/right decorative baselines
export const BASELINE_INSET = 82;
export const BASELINE_WHITE_Y = PLAY_MAX - BASELINE_INSET; // 474
export const BASELINE_BLACK_Y = PLAY_MIN + BASELINE_INSET; // 126
export const BASELINE_MIN_X = PLAY_MIN + 120; // 164
export const BASELINE_MAX_X = PLAY_MAX - 120; // 436
export const BASELINE_END_RADIUS = 13.5;

// Physics constants (pure logical units per second)
export const FIXED_DT = 1 / 60;
export const PHYSICS_SUBSTEPS = 8;
export const MAX_SHOT_SPEED = 1160;
export const MIN_SHOT_POWER = 0.08;
export const DRAG_MAX_DISTANCE = 115;
export const COIN_RESTITUTION = 0.88;
export const WALL_RESTITUTION = 0.82;
export const FRICTION_DECEL = 350;
export const LINEAR_DAMPING = 0.55; // per second exponential bleed
export const STOP_SPEED_THRESHOLD = 4.5;

export interface CarromPiece {
  id: string;
  kind: PieceKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  /** Defined only while a coin is stacked inside the center Tower (0 = bottom, 9 = Queen, 18 = top). */
  stackIndex?: number;
  /** Height above board plane (logical px) while toppling/tumbling in Tower mode. */
  z?: number;
  /** Vertical velocity (logical px/sec) while falling/bouncing in Tower mode. */
  vz?: number;
  /** Visual wobble/tumble tilt angle (radians) while falling. */
  tilt?: number;
  /** Tilt angular velocity (rad/sec) while falling. */
  vtilt?: number;
}

export interface PocketingAnimation {
  id: string;
  kind: PieceKind;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  radius: number;
  progress: number; // 0..1
}

export interface CarromPlayerInfo {
  name: string;
  side: PlayerSide;
}

export type CarromGameMode = 'local' | 'computer';
export type CarromAiDifficulty = 'rookie' | 'casual' | 'club' | 'master';
export type CarromSideChoice = 'white' | 'black' | 'random';

export interface CarromAiLevelInfo {
  id: CarromAiDifficulty;
  label: string;
  description: string;
}

export const CARROM_AI_LEVELS: ReadonlyArray<CarromAiLevelInfo> = [
  { id: 'rookie', label: 'Rookie', description: 'Relaxed shots with noticeable scatter' },
  { id: 'casual', label: 'Casual', description: 'Direct pots with light aim variance' },
  { id: 'club', label: 'Club', description: 'Ghost-ball sweeps & multi-power planning' },
  { id: 'master', label: 'Master', description: 'Deep bank shots & Queen-cover priority' },
];

export interface CarromConfig {
  mode: CarromMatchMode;
  whiteName: string;
  blackName: string;
  gameMode?: CarromGameMode;
  aiSide?: PlayerSide | null;
  aiDifficulty?: CarromAiDifficulty;
}

export interface PottedCounts {
  white: number;
  black: number;
}

export interface CarromScoreBreakdown {
  whiteCoins: number;
  blackCoins: number;
  whiteQueenBonus: number;
  blackQueenBonus: number;
  whiteTotal: number;
  blackTotal: number;
}

export interface CarromMatchResult {
  winner: PlayerSide | 'draw';
  reason: string;
  scores: CarromScoreBreakdown;
}

export interface CarromShotSummary {
  pottedKinds: PieceKind[];
  strikerPotted: boolean;
  queenPotted: boolean;
  ownPottedCount: number;
  opponentPottedCount: number;
  keepsTurn: boolean;
  foul: boolean;
  queenCoveredBy: PlayerSide | null;
  queenReturned: boolean;
  penaltyReturned: PlayerSide | null;
  message: string;
}

export interface QueenCoverProgress {
  white: boolean;
  black: boolean;
}

export interface TowerPlayerPotted {
  white: PottedCounts;
  black: PottedCounts;
}

export type TowerFoulChoice = 'white' | 'two-black';

export interface CarromPendingPenalty {
  side: PlayerSide;
  canReturnWhite: boolean;
  canReturnTwoBlack: boolean;
  queenReturned: boolean;
}

export interface TowerExtraTurns {
  white: number;
  black: number;
}

export type CoinFace = 'heads' | 'tails';
export type TowerTossSupplyChoice = 'self' | 'opponent';

export interface CarromPendingToss {
  stage: 'calling' | 'choose-supplier';
  missing: Array<'white' | 'black'>;
  callerSide: PlayerSide;
  calls: {
    white: CoinFace | null;
    black: CoinFace | null;
  };
  flipResult: CoinFace | null;
  winner: PlayerSide | null;
  chosenSupplier: PlayerSide | null;
  actualSupplier: PlayerSide | null;
  resumeTurn: PlayerSide;
  penaltyTriggered: boolean;
  forcedFallback: boolean;
  /** Increments per toss so UI animates each fresh flip independently. */
  tossId: number;
}

export interface CarromGameState {
  config: CarromConfig;
  pieces: CarromPiece[];
  currentTurn: PlayerSide;
  turnPhase: CarromTurnPhase;
  strikerX: number;
  shotCount: number;
  pottedThisShot: PieceKind[];
  pottedCounts: PottedCounts;
  /** Tracks exact white/black coins potted by each player (used in Tower scoring mode). */
  playerPotted?: TowerPlayerPotted;
  /** Pending foul penalty choice in Tower mode when player can return 1 White or 2 Black coins. */
  pendingPenalty?: CarromPendingPenalty | null;
  /** Pending coin toss in Tower mode when Queen remains and a required cover color is missing. */
  pendingToss?: CarromPendingToss | null;
  /** Extra consecutive turns owed to a side when the opponent fouled or lacked toss material. */
  extraTurns?: TowerExtraTurns;
  queenOwner: PlayerSide | null;
  queenPendingFor: PlayerSide | null;
  /** Tracks the required 1 white + 1 black covers for a pending Queen in Tower mode. */
  queenCoverProgress?: QueenCoverProgress | null;
  statusMessage: string | null;
  statusTone: 'neutral' | 'good' | 'queen' | 'foul';
  result: CarromMatchResult | null;
}

export type CarromPhysicsEvent =
  | { type: 'coin_hit'; intensity: number; x: number; y: number }
  | { type: 'wall_hit'; intensity: number; x: number; y: number }
  | { type: 'pocket'; pieceId: string; kind: PieceKind; pocketIndex: number; x: number; y: number };
