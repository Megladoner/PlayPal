export type PlayerColor = 'blue' | 'red' | 'green' | 'yellow';

export type GameMode = 'computer' | 'local' | 'room';

export type AiDifficulty = 'easy' | 'medium' | 'hard';

export type AppScreen = 'title' | 'local_setup' | 'room_lobby' | 'playing' | 'paused' | 'gameover';

export type TurnPhase = 'await_roll' | 'rolling' | 'await_move' | 'moving' | 'finished';

export type RoomStatus = 'waiting' | 'playing' | 'finished';

export interface RoomMember {
  peerId: string;
  name: string;
  avatarId: PlayerConfig['avatarId'];
  avatarUrl?: string;
  isHost: boolean;
  joinedAt: number;
  connected?: boolean;
  disconnectedAt?: number;
}

export interface RoomLobbyState {
  roomCode: string;
  hostId: string;
  maxPlayers: 2 | 3 | 4;
  fillWithBots: boolean;
  status: RoomStatus;
  members: RoomMember[];
  rematchReadyIds?: string[];
  aiTakeoverPeerIds?: string[];
  updatedAt: number;
}

export interface PlayerConfig {
  id: string;
  color: PlayerColor;
  name: string;
  isBot: boolean;
  level: number;
  coins: number;
  avatarId:
    | 'rose'
    | 'explorer'
    | 'portrait'
    | 'classic'
    | 'crown'
    | 'cat'
    | 'fox'
    | 'star'
    | 'bolt'
    | 'robot1'
    | 'robot2'
    | 'robot3';
  avatarUrl?: string;
  regionLabel: string;
  regionCode: string;
  connected?: boolean;
  ownerPeerId?: string;
  isHost?: boolean;
  aiTakeover?: boolean;
}

export interface TokenState {
  id: string;
  color: PlayerColor;
  index: number; // 0..3 within player's 4 tokens
  /**
   * -1 = inside home base
   * 0..50 = steps along the 52-square outer track relative to player's start index
   * 51..55 = inside player's colored home stretch column
   * 56 = reached center home triangle!
   */
  progress: number;
}

export interface PlayerStats {
  captures: number;
  capturedByOthers: number;
  sixesRolled: number;
  totalRolls: number;
  movesMade: number;
}

export interface MoveResult {
  nextState: LudoGameState;
  tokenId: string;
  fromProgress: number;
  toProgress: number;
  pathSteps: number[]; // intermediate progress values for step-by-step hop animation
  capturedTokenIds: string[];
  reachedHome: boolean;
  landedOnSafe: boolean;
  bonusTurn: boolean;
  playerFinished: boolean;
  gameEnded: boolean;
}

export interface LudoGameState {
  players: PlayerConfig[];
  tokens: TokenState[];
  activePlayerIndex: number;
  turnPhase: TurnPhase;
  diceValue: number;
  consecutiveSixes: number;
  lastRollWasForfeited: boolean;
  movableTokenIds: string[];
  rankings: PlayerColor[]; // colors in order of finishing all 4 tokens
  stats: Record<PlayerColor, PlayerStats>;
  lastEventMessage: string;
  lastEventKind: 'info' | 'roll' | 'unlock' | 'capture' | 'safe' | 'home' | 'forfeit' | 'win';
  turnNumber: number;
}

export interface ChatMessage {
  id: string;
  senderName: string;
  senderColor: PlayerColor | 'system';
  text: string;
  timestamp: number;
  isReaction?: boolean;
}

export interface DiceRollPayload {
  rollId: string;
  color: PlayerColor;
  value: number;
}

export interface DiceLandPayload {
  rollId: string;
  color: PlayerColor;
  value: number;
  forfeited: boolean;
  nextState: LudoGameState;
}

export interface TokenMovePayload {
  moveId: string;
  tokenId: string;
  tokenColor: PlayerColor;
  tokenIndex: number;
  fromProgress: number;
  toProgress: number;
  pathSteps: number[];
  capturedTokenIds: string[];
  reachedHome: boolean;
  landedOnSafe: boolean;
  gameEnded: boolean;
  nextState: LudoGameState;
}

export interface RoomSyncEnvelope {
  roomCode: string;
  senderId: string;
  type:
    | 'join'
    | 'leave'
    | 'lobby_state'
    | 'lobby_settings'
    | 'lobby_error'
    | 'lobby_heartbeat'
    | 'seat_token'
    | 'error'
    | 'start_game'
    | 'dice_roll'
    | 'dice_land'
    | 'token_move'
    | 'game_state'
    | 'set_ai_takeover'
    | 'rematch_vote'
    | 'chat'
    | 'request_sync'
    | 'presence'
    | 'room_ping'
    | 'room_pong'
    | 'ping'
    | 'pong';
  payload: unknown;
  sentAt: number;
}
