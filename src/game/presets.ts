import type { GameMode, PlayerColor, PlayerConfig } from './types';

export const CLOCKWISE_COLORS: PlayerColor[] = ['blue', 'red', 'green', 'yellow'];

const OPPOSITE_COLOR: Record<PlayerColor, PlayerColor> = {
  blue: 'green',
  green: 'blue',
  red: 'yellow',
  yellow: 'red',
};

const HUMAN_AVATARS: Array<PlayerConfig['avatarId']> = ['rose', 'explorer', 'portrait', 'crown'];
const BOT_AVATARS: Array<PlayerConfig['avatarId']> = ['robot1', 'robot2', 'robot3'];

const DEFAULT_COINS = [2840, 4100, 4670, 1950];

function shuffleColors(rng: () => number): PlayerColor[] {
  const arr = [...CLOCKWISE_COLORS];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function getSeatsForPreferredColor(
  preferredColor: PlayerColor,
  playerCount: 2 | 3 | 4,
): PlayerColor[] {
  if (playerCount === 2) {
    return [preferredColor, OPPOSITE_COLOR[preferredColor]];
  }
  const startIdx = CLOCKWISE_COLORS.indexOf(preferredColor);
  const rotated = [
    ...CLOCKWISE_COLORS.slice(startIdx),
    ...CLOCKWISE_COLORS.slice(0, startIdx),
  ];
  return rotated.slice(0, playerCount);
}

export function getRandomizedSeats(
  playerCount: 2 | 3 | 4,
  rng: () => number = Math.random,
): PlayerColor[] {
  return shuffleColors(rng).slice(0, playerCount);
}

export interface LocalPlayerInput {
  name: string;
  avatarId: PlayerConfig['avatarId'];
  avatarUrl?: string;
}

export interface BuildPlayersOptions {
  preferredColor?: PlayerColor;
  rng?: () => number;
  hostAvatarId?: PlayerConfig['avatarId'];
  hostAvatarUrl?: string;
  localParticipants?: LocalPlayerInput[];
}

export function buildPlayersForMatch(
  mode: GameMode,
  playerCount: 2 | 3 | 4,
  hostName: string,
  options: BuildPlayersOptions = {},
): PlayerConfig[] {
  const cleanHost = hostName.trim() || 'You';
  const rng = options.rng ?? Math.random;

  // Vs AI uses the player's preferred color; Local & Room always randomize colors
  const colors =
    mode === 'computer'
      ? getSeatsForPreferredColor(options.preferredColor ?? 'blue', playerCount)
      : getRandomizedSeats(playerCount, rng);

  const localList = mode === 'local' ? options.localParticipants : undefined;

  return colors.map((color, idx) => {
    if (localList && localList[idx]) {
      const entry = localList[idx];
      const fallbackName = idx === 0 ? cleanHost : `Player ${idx + 1}`;
      return {
        id: `player-${color}`,
        color,
        name: entry.name.trim() || fallbackName,
        isBot: false,
        level: idx === 0 ? 3 : idx + 1,
        coins: DEFAULT_COINS[idx % DEFAULT_COINS.length],
        avatarId: entry.avatarId,
        avatarUrl: entry.avatarUrl,
        regionLabel: idx === 0 ? 'You' : 'Local',
        regionCode: 'GL',
        connected: true,
      };
    }

    if (idx === 0) {
      return {
        id: `player-${color}`,
        color,
        name: mode === 'local' ? `${cleanHost} (P1)` : cleanHost,
        isBot: false,
        level: 3,
        coins: DEFAULT_COINS[0],
        avatarId: options.hostAvatarId ?? HUMAN_AVATARS[0],
        avatarUrl: options.hostAvatarUrl,
        regionLabel: mode === 'room' ? 'Host' : 'You',
        regionCode: 'GL',
        connected: true,
      };
    }

    if (mode === 'local') {
      return {
        id: `player-${color}`,
        color,
        name: `Player ${idx + 1}`,
        isBot: false,
        level: idx + 1,
        coins: DEFAULT_COINS[idx % DEFAULT_COINS.length],
        avatarId: HUMAN_AVATARS[idx % HUMAN_AVATARS.length],
        regionLabel: 'Local',
        regionCode: 'GL',
        connected: true,
      };
    }

    // Both Vs AI and Room bot-fill seats are cleanly named "Computer 1", "Computer 2", ...
    return {
      id: `player-${color}`,
      color,
      name: `Computer ${idx}`,
      isBot: true,
      level: idx + 1,
      coins: DEFAULT_COINS[idx % DEFAULT_COINS.length],
      avatarId: BOT_AVATARS[(idx - 1) % BOT_AVATARS.length],
      regionLabel: mode === 'room' ? 'Bot Fill' : 'Computer',
      regionCode: 'AI',
      connected: true,
    };
  });
}

export const QUICK_REACTIONS = [
  'Nice roll!',
  'Lucky 6!',
  'Good game!',
  'Oops!',
  'Watch out!',
  'Well played!',
];

export interface ArcadeGameTile {
  id: string;
  title: string;
  route: string;
  players: string;
  status: 'live' | 'soon';
  accent: string;
  description: string;
}

export const ARCADE_GAMES: ArcadeGameTile[] = [
  {
    id: 'ludo',
    title: 'Classic Ludo',
    route: '/ludo',
    players: '2–4 Players',
    status: 'live',
    accent: '#26a6f5',
    description: '3D dice, captures, safe stars, AI bots, local play & room chat.',
  },
  {
    id: 'chess',
    title: 'Chess',
    route: '/chess',
    players: '2 Players',
    status: 'live',
    accent: '#f4c430',
    description: 'Two-player pass-and-play chess on one device with legal moves, undo & board flip.',
  },
  {
    id: 'flappy',
    title: 'Flappy Bird',
    route: '/flappy',
    players: '1 Player',
    status: 'live',
    accent: '#73bf2e',
    description: 'Classic arcade flight with crisp pixel art, day & night skies, medals & high scores.',
  },
  {
    id: 'carrom',
    title: 'Carrom',
    route: '/carrom',
    players: '2 Players',
    status: 'live',
    accent: '#d97706',
    description: 'Local 2-player Carrom with crisp physics, Queen cover rule, striker fouls & board flip.',
  },
  {
    id: 'slingpuck',
    title: 'Sling Puck',
    route: '/slingpuck',
    players: '2 Players',
    status: 'live',
    accent: '#f59e0b',
    description: 'Real-time 2-player Fast Sling Puck with multi-touch elastic bands, wood physics & 3 themes.',
  },
  {
    id: 'snakes',
    title: 'Snakes & Ladders',
    route: '/snakes',
    players: '2–4 Players',
    status: 'soon',
    accent: '#12994a',
    description: 'Classic climb-and-slide board race with friends.',
  },
  {
    id: 'checkers',
    title: 'Checkers',
    route: '/checkers',
    players: '2 Players',
    status: 'soon',
    accent: '#e61c24',
    description: 'Fast tactical jumps and king promotions.',
  },
];
