import {
  Bot,
  HelpCircle,
  MessageSquare,
  Pause,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import { themeMusic, useSuppressThemeMusic } from './audio/themeMusic';
import { ReconnectingBanner } from './components/ReconnectingBanner';
import {
  getCarromRoomCodeFromUrl,
  hasSavedCarromSeatToken,
  probeCarromRoom,
  sanitizeCarromRoomCode,
} from './carrom/onlineProtocol';
import type { SavedChessGame } from './chess/chessStats';
import {
  hasSavedSeatToken,
  probeChessRoom,
  sanitizeChessRoomCode,
} from './chess/onlineProtocol';
import {
  getPoolRoomCodeFromUrl,
  hasSavedPoolSeatToken,
  probePoolRoom,
  sanitizePoolRoomCode,
} from './pool/onlineProtocol';
import {
  getSlingPuckRoomCodeFromUrl,
  hasSavedSlingPuckSeatToken,
  probeSlingPuckRoom,
  sanitizeSlingPuckRoomCode,
} from './slingpuck/onlineProtocol';
import { ChatDrawer } from './components/ChatDrawer';
import { LandingPage } from './components/LandingPage';
import { LocalSetup } from './components/LocalSetup';
import { LudoBoard } from './components/LudoBoard';
import { PauseModal, RulesModal, VictoryModal } from './components/Modals';
import { PlayerCard } from './components/PlayerCard';
import { ProfileModal } from './components/ProfileModal';
import { RoomLobby } from './components/RoomLobby';
import { TitleHub } from './components/TitleHub';
import { recordLudoDetailedMatch } from './game/ludoDetailedStats';
import type { SavedFlappyRun } from './flappy/flappyStats';
import {
  getFlappyRoomCodeFromUrl,
  probeFlappyRoom,
  sanitizeFlappyRoomCode,
} from './flappy/onlineProtocol';

const CarromGame = lazy(() =>
  import('./carrom/CarromGame').then((m) => ({ default: m.CarromGame })),
);
const ChessGame = lazy(() =>
  import('./chess/ChessGame').then((m) => ({ default: m.ChessGame })),
);
const FlappyGame = lazy(() =>
  import('./flappy/FlappyGame').then((m) => ({ default: m.FlappyGame })),
);
const PoolGame = lazy(() =>
  import('./pool/PoolGame').then((m) => ({ default: m.PoolGame })),
);
const SlingPuckGame = lazy(() =>
  import('./slingpuck/SlingPuckGame').then((m) => ({ default: m.SlingPuckGame })),
);
import { COLOR_THEME, getTokenBoardPosition } from './game/boardGeometry';
import {
  applyDiceRoll,
  applyTokenMove,
  chooseAiMove,
  createInitialGameState,
  getActivePlayer,
  getAutoMoveTokenId,
  getFinishedCount,
  rollDiceValue,
} from './game/ludoEngine';
import { buildPlayersForMatch, type LocalPlayerInput } from './game/presets';
import type {
  AiDifficulty,
  AppScreen,
  ChatMessage,
  DiceLandPayload,
  DiceRollPayload,
  GameMode,
  LudoGameState,
  PlayerColor,
  RoomLobbyState,
  RoomMember,
  RoomSyncEnvelope,
  TokenMovePayload,
} from './game/types';
import {
  addMemberToLobby,
  buildPlayersFromLobby,
  canHostStartLobby,
  clampPlayerCount,
  clearRoomSession,
  convertSeatsToBots,
  createRoomLobby,
  getOrCreatePeerId,
  getRematchStatus,
  getStateProgressSeq,
  isPlayersTurnInRoom,
  isSessionFresh,
  loadRoomSession,
  removeMemberFromLobby,
  saveRoomSession,
  syncPlayerConnectionInState,
  updateLobbyFillWithBots,
  updateLobbyMaxPlayers,
} from './multiplayer/roomState';
import {
  generateRoomCode,
  probeRoom,
  RoomTransport,
  sanitizeRoomCode,
  type TransportMode,
} from './multiplayer/roomTransport';
import {
  createUserProfile,
  loadProfile,
  PRESET_AVATARS,
  recordLudoMatchStats,
  saveProfile,
  updateUserProfile,
  type ProfileInput,
  type UserProfile,
} from './profile/profileStore';
import { notifyStatsUpdated, STATS_MERGED_EVENT } from './sync/events';

const DICE_ROLL_DURATION_MS = 680;
const HOP_STEP_MS = 220;
const AUTO_MOVE_DELAY_MS = 280;

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function rememberBoundedId(set: Set<string>, id: string, maxSize = 80): void {
  set.add(id);
  if (set.size > maxSize) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) set.delete(oldest);
  }
}

function normalizeRoute(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

function getQueryDefaults(): {
  route: string;
  autostart: boolean;
  roomFromUrl: string;
  chessGameFromUrl: string;
  carromRoomFromUrl: string;
  flappyRoomFromUrl: string;
  poolRoomFromUrl: string;
  slingPuckRoomFromUrl: string;
  playersFromUrl: 2 | 3 | 4 | null;
} {
  if (typeof window === 'undefined') {
    return {
      route: '/',
      autostart: false,
      roomFromUrl: '',
      chessGameFromUrl: '',
      carromRoomFromUrl: '',
      flappyRoomFromUrl: '',
      poolRoomFromUrl: '',
      slingPuckRoomFromUrl: '',
      playersFromUrl: null,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const autostart = params.get('autostart') === '1';
  const rawRoute = normalizeRoute(window.location.pathname);
  const carromRoomFromUrl =
    rawRoute === '/carrom' ? sanitizeCarromRoomCode(params.get('room') ?? params.get('game') ?? '') : '';
  const flappyRoomFromUrl =
    rawRoute === '/flappy' ? sanitizeFlappyRoomCode(params.get('room') ?? params.get('game') ?? '') : '';
  const poolRoomFromUrl =
    rawRoute === '/pool' ? sanitizePoolRoomCode(params.get('room') ?? params.get('game') ?? '') : '';
  const slingPuckRoomFromUrl =
    rawRoute === '/slingpuck'
      ? sanitizeSlingPuckRoomCode(params.get('room') ?? params.get('game') ?? '')
      : '';
  // Carrom, Flappy, Pool, and Sling Puck do not treat ?room= as a Ludo invite
  const roomFromUrl =
    rawRoute === '/carrom' ||
    rawRoute === '/flappy' ||
    rawRoute === '/pool' ||
    rawRoute === '/slingpuck'
      ? ''
      : sanitizeRoomCode(params.get('room') ?? '');
  const chessGameFromUrl = sanitizeChessRoomCode(params.get('game') ?? '');
  const rawPlayers = params.get('players');
  const playersFromUrl = rawPlayers ? clampPlayerCount(rawPlayers) : null;
  let route = rawRoute;
  // Keep direct ?room= or ?autostart= links working cleanly on /ludo
  if (route === '/' && (roomFromUrl || autostart)) {
    route = '/ludo';
  }
  return {
    route,
    autostart,
    roomFromUrl,
    chessGameFromUrl,
    carromRoomFromUrl,
    flappyRoomFromUrl,
    poolRoomFromUrl,
    slingPuckRoomFromUrl,
    playersFromUrl,
  };
}

function makeRoomMember(peerId: string, profile: UserProfile, displayName?: string): Omit<RoomMember, 'isHost' | 'joinedAt'> {
  return {
    peerId,
    name: (displayName?.trim() || profile.name || 'Player').slice(0, 18),
    avatarId: profile.avatarId,
    avatarUrl: profile.avatarType === 'custom' ? profile.customImageDataUrl : undefined,
  };
}

function createLocalDraftPlayers(
  count: 2 | 3 | 4,
  profile: UserProfile | null,
  displayName: string,
): LocalPlayerInput[] {
  const hostAvatarId = profile?.avatarId ?? 'explorer';
  const hostAvatarUrl = profile?.avatarType === 'custom' ? profile.customImageDataUrl : undefined;
  const hostName = (displayName.trim() || profile?.name || 'You').slice(0, 18);

  const guestAvatarPool = PRESET_AVATARS.map((a) => a.id).filter(
    (id) => hostAvatarUrl || id !== hostAvatarId,
  );

  return Array.from({ length: count }, (_, idx) => {
    if (idx === 0) {
      return {
        name: hostName,
        avatarId: hostAvatarId,
        avatarUrl: hostAvatarUrl,
      };
    }
    return {
      name: '',
      avatarId: guestAvatarPool[(idx - 1) % guestAvatarPool.length],
    };
  });
}

export default function App() {
  const queryDefaults = useMemo(() => getQueryDefaults(), []);
  const savedSession = useMemo(() => loadRoomSession(), []);
  const autoRejoinRoomCode = useMemo(() => {
    if (['/chess', '/carrom', '/flappy', '/pool', '/slingpuck'].includes(queryDefaults.route)) return '';
    if (queryDefaults.roomFromUrl) return queryDefaults.roomFromUrl;
    return isSessionFresh(savedSession) ? savedSession!.roomCode : '';
  }, [queryDefaults.roomFromUrl, queryDefaults.route, savedSession]);
  const [localPeerId] = useState<string>(() => getOrCreatePeerId());
  const peerIdRef = useRef<string>(localPeerId);
  const seatTokenRef = useRef<string | null>(
    autoRejoinRoomCode && savedSession?.roomCode === autoRejoinRoomCode
      ? savedSession.seatToken ?? null
      : null,
  );

  const [profile, setProfile] = useState<UserProfile | null>(() => loadProfile());
  const [profileMenuOpen, setProfileMenuOpen] = useState<boolean>(false);
  const [savedChessReview, setSavedChessReview] = useState<SavedChessGame | null>(null);
  const [savedFlappyReplay, setSavedFlappyReplay] = useState<SavedFlappyRun | null>(null);
  const [pendingInviteRoom, setPendingInviteRoom] = useState<string | null>(() =>
    !loadProfile() &&
    queryDefaults.roomFromUrl &&
    queryDefaults.route !== '/chess' &&
    queryDefaults.route !== '/carrom' &&
    queryDefaults.route !== '/flappy' &&
    queryDefaults.route !== '/pool' &&
    queryDefaults.route !== '/slingpuck'
      ? queryDefaults.roomFromUrl
      : null,
  );
  const [pendingChessInvite, setPendingChessInvite] = useState<string | null>(() =>
    !loadProfile() && queryDefaults.route === '/chess' && queryDefaults.chessGameFromUrl
      ? queryDefaults.chessGameFromUrl
      : null,
  );
  const [pendingCarromInvite, setPendingCarromInvite] = useState<string | null>(() =>
    !loadProfile() && queryDefaults.route === '/carrom' && queryDefaults.carromRoomFromUrl
      ? queryDefaults.carromRoomFromUrl
      : null,
  );
  const [activeCarromInvite, setActiveCarromInvite] = useState<string | null>(() =>
    loadProfile() && queryDefaults.route === '/carrom' && queryDefaults.carromRoomFromUrl
      ? queryDefaults.carromRoomFromUrl
      : null,
  );
  const [pendingFlappyInvite, setPendingFlappyInvite] = useState<string | null>(() =>
    !loadProfile() && queryDefaults.route === '/flappy' && queryDefaults.flappyRoomFromUrl
      ? queryDefaults.flappyRoomFromUrl
      : null,
  );
  const [activeFlappyInvite, setActiveFlappyInvite] = useState<string | null>(() =>
    loadProfile() && queryDefaults.route === '/flappy' && queryDefaults.flappyRoomFromUrl
      ? queryDefaults.flappyRoomFromUrl
      : null,
  );
  const [pendingPoolInvite, setPendingPoolInvite] = useState<string | null>(() =>
    !loadProfile() && queryDefaults.route === '/pool' && queryDefaults.poolRoomFromUrl
      ? queryDefaults.poolRoomFromUrl
      : null,
  );
  const [activePoolInvite, setActivePoolInvite] = useState<string | null>(() =>
    loadProfile() && queryDefaults.route === '/pool' && queryDefaults.poolRoomFromUrl
      ? queryDefaults.poolRoomFromUrl
      : null,
  );
  const [pendingSlingPuckInvite, setPendingSlingPuckInvite] = useState<string | null>(() =>
    !loadProfile() && queryDefaults.route === '/slingpuck' && queryDefaults.slingPuckRoomFromUrl
      ? queryDefaults.slingPuckRoomFromUrl
      : null,
  );
  const [activeSlingPuckInvite, setActiveSlingPuckInvite] = useState<string | null>(() =>
    loadProfile() && queryDefaults.route === '/slingpuck' && queryDefaults.slingPuckRoomFromUrl
      ? queryDefaults.slingPuckRoomFromUrl
      : null,
  );
  const probedFlappyInviteRef = useRef<string | null>(null);
  const [checkingRoom, setCheckingRoom] = useState<boolean>(() =>
    Boolean(loadProfile() && queryDefaults.route === '/flappy' && queryDefaults.flappyRoomFromUrl),
  );
  const [roomMissingNotice, setRoomMissingNotice] = useState<string | null>(null);
  const [roomLobby, setRoomLobby] = useState<RoomLobbyState | null>(null);
  const [localDraftPlayers, setLocalDraftPlayers] = useState<LocalPlayerInput[] | null>(null);
  const matchIdRef = useRef<string>(makeId('match'));
  const recordedMatchIdRef = useRef<string | null>(null);
  const autoJoinedInitialRef = useRef<boolean>(false);

  const [route, setRoute] = useState<string>(() =>
    autoRejoinRoomCode && loadProfile() ? '/ludo' : queryDefaults.route,
  );
  const [screen, setScreen] = useState<AppScreen>(queryDefaults.autostart ? 'playing' : 'title');
  const [mode, setMode] = useState<GameMode>(autoRejoinRoomCode ? 'room' : 'computer');
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4>(queryDefaults.playersFromUrl ?? 4);
  const [difficulty, setDifficulty] = useState<AiDifficulty>('medium');
  const [preferredColor, setPreferredColor] = useState<PlayerColor>('blue');
  const [playerName, setPlayerName] = useState<string>(() => loadProfile()?.name ?? 'You');
  const [roomCode, setRoomCode] = useState<string>(autoRejoinRoomCode || '');
  const [transportMode, setTransportMode] = useState<TransportMode>('offline');
  const [socketConnected, setSocketConnected] = useState<boolean>(true);

  const [gameState, setGameState] = useState<LudoGameState>(() => {
    const existing = loadProfile();
    return createInitialGameState(
      buildPlayersForMatch('computer', 4, existing?.name ?? 'You', {
        preferredColor: 'blue',
        hostAvatarId: existing?.avatarId,
        hostAvatarUrl: existing?.avatarType === 'custom' ? existing.customImageDataUrl : undefined,
      }),
    );
  });
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [rulesOpen, setRulesOpen] = useState<boolean>(false);
  const [unreadChat, setUnreadChat] = useState<number>(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [speechBubbles, setSpeechBubbles] = useState<Partial<Record<PlayerColor, string>>>({});
  const [rollTrigger, setRollTrigger] = useState<number>(0);
  const [lastDiceByColor, setLastDiceByColor] = useState<Record<PlayerColor, number>>({
    blue: 1,
    red: 1,
    green: 1,
    yellow: 1,
  });
  const [captureShake, setCaptureShake] = useState<boolean>(false);
  const [burstEffect, setBurstEffect] = useState<{ x: number; y: number; color: string; id: number } | null>(null);
  const [hoppingTokenId, setHoppingTokenId] = useState<string | null>(null);
  const [hopTick, setHopTick] = useState<number>(0);

  const timersRef = useRef<number[]>([]);
  const bubbleTimersRef = useRef<Partial<Record<PlayerColor, number>>>({});
  const transportRef = useRef<RoomTransport | null>(null);
  const rolledLocallyRef = useRef<boolean>(false);
  const stateRef = useRef<LudoGameState>(gameState);
  stateRef.current = gameState;
  const lobbyRef = useRef<RoomLobbyState | null>(roomLobby);
  lobbyRef.current = roomLobby;
  const profileRef = useRef<UserProfile | null>(profile);
  profileRef.current = profile;
  const playerNameRef = useRef<string>(playerName);
  playerNameRef.current = playerName;
  const isJoiningRef = useRef<boolean>(false);
  const screenRef = useRef<AppScreen>(screen);
  screenRef.current = screen;

  // Synchronized animation coordination refs (prevents mid-hop snapping or duplicate replays)
  const moveTimersRef = useRef<number[]>([]);
  const rollTimersRef = useRef<number[]>([]);
  const activeMoveIdRef = useRef<string | null>(null);
  const activeMoveStartedAtRef = useRef<number>(0);
  const lastAnimatedMoveIdsRef = useRef<Set<string>>(new Set());
  const pendingStateRef = useRef<LudoGameState | null>(null);
  const activeRollIdRef = useRef<string | null>(null);
  const activeRollStartedAtRef = useRef<number>(0);
  const lastLandedRollIdsRef = useRef<Set<string>>(new Set());
  const autoStartedRematchKeyRef = useRef<string | null>(null);
  const remoteHandlersRef = useRef<{
    onDiceRoll: (payload: DiceRollPayload) => void;
    onDiceLand: (payload: DiceLandPayload) => void;
    onTokenMove: (payload: TokenMovePayload) => void;
  }>({
    onDiceRoll: () => {},
    onDiceLand: () => {},
    onTokenMove: () => {},
  });

  const scheduleTimeout = useCallback((fn: () => void, ms: number): number => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  const cancelTimeout = useCallback((id: number) => {
    window.clearTimeout(id);
    timersRef.current = timersRef.current.filter((t) => t !== id);
  }, []);

  const clearMoveTimers = useCallback(() => {
    for (const id of moveTimersRef.current) {
      window.clearTimeout(id);
      timersRef.current = timersRef.current.filter((t) => t !== id);
    }
    moveTimersRef.current = [];
  }, []);

  const clearRollTimers = useCallback(() => {
    for (const id of rollTimersRef.current) {
      window.clearTimeout(id);
      timersRef.current = timersRef.current.filter((t) => t !== id);
    }
    rollTimersRef.current = [];
  }, []);

  const clearScheduledTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    moveTimersRef.current = [];
    rollTimersRef.current = [];
    activeMoveIdRef.current = null;
    activeMoveStartedAtRef.current = 0;
    pendingStateRef.current = null;
    activeRollIdRef.current = null;
    activeRollStartedAtRef.current = 0;
  }, []);

  const isLudoRoute = route === '/ludo';

  const navigateTo = useCallback(
    (targetRoute: string) => {
      const clean = normalizeRoute(targetRoute);
      if (typeof window !== 'undefined' && normalizeRoute(window.location.pathname) !== clean) {
        window.history.pushState(null, '', clean);
      }
      if (clean !== '/ludo') {
        clearScheduledTimers();
        setChatOpen(false);
        setRulesOpen(false);
        setScreen('title');
      } else {
        setScreen('title');
      }
      if (clean !== '/chess') {
        setSavedChessReview(null);
      }
      if (clean !== '/flappy') {
        setSavedFlappyReplay(null);
      }
      setRoute(clean);
    },
    [clearScheduledTimers],
  );

  const handleOpenSavedChessGame = useCallback(
    (game: SavedChessGame) => {
      setProfileMenuOpen(false);
      setSavedChessReview(game);
      if (typeof window !== 'undefined' && normalizeRoute(window.location.pathname) !== '/chess') {
        window.history.pushState(null, '', '/chess');
      }
      clearScheduledTimers();
      setChatOpen(false);
      setRulesOpen(false);
      setScreen('title');
      setRoute('/chess');
    },
    [clearScheduledTimers],
  );

  const handleOpenSavedFlappyRun = useCallback(
    (run: SavedFlappyRun) => {
      setProfileMenuOpen(false);
      setSavedFlappyReplay(run);
      if (typeof window !== 'undefined' && normalizeRoute(window.location.pathname) !== '/flappy') {
        window.history.pushState(null, '', '/flappy');
      }
      clearScheduledTimers();
      setChatOpen(false);
      setRulesOpen(false);
      setScreen('title');
      setRoute('/flappy');
    },
    [clearScheduledTimers],
  );

  // Sync browser Back/Forward navigation
  useEffect(() => {
    const onPopState = () => {
      const nextRoute = normalizeRoute(window.location.pathname);
      if (nextRoute !== '/ludo') {
        clearScheduledTimers();
        setChatOpen(false);
        setRulesOpen(false);
        setScreen('title');
      } else {
        setScreen('title');
      }
      if (nextRoute !== '/chess') {
        setSavedChessReview(null);
      }
      if (nextRoute !== '/flappy') {
        setSavedFlappyReplay(null);
      }
      setRoute(nextRoute);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [clearScheduledTimers]);

  // Normalize /?room=... or /?autostart=1 URLs to /ludo cleanly
  useEffect(() => {
    if (typeof window !== 'undefined' && route === '/ludo' && normalizeRoute(window.location.pathname) === '/') {
      window.history.replaceState(null, '', `/ludo${window.location.search}`);
    }
  }, [route]);

  // Initialize site-wide ambient theme music (auto-unlocks on first interaction if blocked)
  useEffect(() => {
    themeMusic.init();
  }, []);

  // Sync document.body.dataset.state for accessibility & automated state inspection
  useEffect(() => {
    document.body.dataset.state = isLudoRoute ? screen : 'landing';
  }, [isLudoRoute, screen]);

  // Clear timers on unmount
  useEffect(() => {
    return () => {
      clearScheduledTimers();
      Object.values(bubbleTimersRef.current).forEach((t) => {
        if (t !== undefined) window.clearTimeout(t);
      });
      transportRef.current?.close();
    };
  }, [clearScheduledTimers]);

  const showSpeechBubble = useCallback((color: PlayerColor, text: string) => {
    setSpeechBubbles((prev) => ({ ...prev, [color]: text }));
    const existing = bubbleTimersRef.current[color];
    if (existing !== undefined) {
      window.clearTimeout(existing);
    }
    bubbleTimersRef.current[color] = window.setTimeout(() => {
      setSpeechBubbles((prev) => {
        const next = { ...prev };
        delete next[color];
        return next;
      });
    }, 3200);
  }, []);

  const pushChatMessage = useCallback(
    (msg: ChatMessage, broadcast = true) => {
      setMessages((prev) => [...prev.slice(-60), msg]);
      if (msg.senderColor !== 'system') {
        showSpeechBubble(msg.senderColor, msg.text);
        soundEngine.playChatPop();
        if (!chatOpen) {
          setUnreadChat((c) => c + 1);
        }
      }
      if (broadcast && transportRef.current) {
        transportRef.current.send('chat', msg);
      }
    },
    [chatOpen, showSpeechBubble],
  );

  const redirectToHomeWithNotice = useCallback((message: string, clearSaved = true) => {
    if (clearSaved) {
      seatTokenRef.current = null;
      clearRoomSession();
    }
    transportRef.current?.close();
    transportRef.current = null;
    setSocketConnected(true);
    setRoomLobby(null);
    lobbyRef.current = null;
    setRoomCode('');
    setMode('computer');
    setRoomMissingNotice(message);
    window.setTimeout(() => {
      setRoomMissingNotice(null);
      setScreen('title');
      setRoute('/');
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/');
      }
    }, 2500);
  }, []);

  // Room Transport lifecycle — stays active in room_lobby, playing, paused, and gameover!
  // Closing or unmounting NEVER sends 'leave'; only the explicit Leave button sends 'leave'.
  useEffect(() => {
    if (mode !== 'room' || !roomCode || screen === 'title') {
      if (transportRef.current) {
        transportRef.current.close();
        transportRef.current = null;
      }
      setSocketConnected(true);
      return;
    }

    // Keep existing transport alive while transitioning between room_lobby <-> playing <-> gameover
    if (transportRef.current) {
      return;
    }

    const transport = new RoomTransport({
      roomCode,
      senderId: peerIdRef.current,
      seatToken: seatTokenRef.current ?? undefined,
      onSeatToken: (token) => {
        seatTokenRef.current = token;
        saveRoomSession({ peerId: peerIdRef.current, roomCode, seatToken: token });
      },
      getRoomInfo: () => {
        const current = lobbyRef.current;
        return {
          active: Boolean(current && current.members.length > 0),
          players: current?.members.length ?? 0,
          maxPlayers: current?.maxPlayers ?? 4,
          status: current?.status ?? 'waiting',
          hostName: current?.members.find((m) => m.isHost)?.name ?? null,
          memberIds: current?.members.map((m) => m.peerId) ?? [],
        };
      },
      onStatusChange: (nextMode, isConnected) => {
        setTransportMode(nextMode);
        setSocketConnected(isConnected);
      },
      onReconnect: () => {
        const activeProfile = profileRef.current;
        if (activeProfile) {
          const member = makeRoomMember(peerIdRef.current, activeProfile, playerNameRef.current);
          transport.send('join', { member });
        }
        transport.send('request_sync', null);
      },
      onMessage: (envelope: RoomSyncEnvelope) => {
        if (envelope.type === 'join') {
          const payload = (envelope.payload ?? {}) as {
            member?: Omit<RoomMember, 'isHost' | 'joinedAt'>;
          };
          const incomingMember = payload.member;
          if (!incomingMember) return;

          const currentLobby = lobbyRef.current;
          // In BroadcastChannel mode (no server), the host is authoritative for accepting/rejecting joins
          if (currentLobby && currentLobby.hostId === peerIdRef.current) {
            const result = addMemberToLobby(currentLobby, incomingMember);
            if (!result.accepted) {
              transport.send('lobby_error', {
                targetPeerId: incomingMember.peerId,
                code: result.reason,
                message:
                  result.reason === 'room_full'
                    ? 'This room is already full.'
                    : 'This match has already started.',
              });
              return;
            }
            lobbyRef.current = result.lobby;
            setRoomLobby(result.lobby);
            transport.send('lobby_state', result.lobby);
          }
          return;
        }

        if (envelope.type === 'leave') {
          const payload = (envelope.payload ?? {}) as { peerId?: string };
          const departingId = payload.peerId || envelope.senderId;
          const currentLobby = lobbyRef.current;
          if (!currentLobby) return;
          const next = removeMemberFromLobby(currentLobby, departingId);
          if (next !== currentLobby) {
            lobbyRef.current = next;
            setRoomLobby(next);
            const converted = convertSeatsToBots(stateRef.current, [departingId]);
            if (converted !== stateRef.current) {
              stateRef.current = converted;
              setGameState(converted);
            }
            if (next.hostId === peerIdRef.current && next.status === 'waiting') {
              transport.send('lobby_state', next);
            }
          }
          return;
        }

        if (envelope.type === 'lobby_state') {
          const incoming = envelope.payload as RoomLobbyState;
          if (!incoming || !Array.isArray(incoming.members)) return;
          const current = lobbyRef.current;
          // Accept authoritative server snapshots or newer/peer-matching snapshots
          if (
            envelope.senderId === 'server' ||
            !current ||
            incoming.updatedAt >= current.updatedAt
          ) {
            lobbyRef.current = incoming;
            setRoomLobby(incoming);
            setPlayerCount(incoming.maxPlayers);
            const synced = syncPlayerConnectionInState(stateRef.current, incoming);
            if (synced !== stateRef.current) {
              stateRef.current = synced;
              setGameState(synced);
            }
          }
          return;
        }

        if (envelope.type === 'lobby_error') {
          const err = (envelope.payload ?? {}) as {
            targetPeerId?: string;
            message?: string;
          };
          if (!err.targetPeerId || err.targetPeerId === peerIdRef.current) {
            redirectToHomeWithNotice(err.message || `Could not join room ${roomCode}.`, true);
          }
          return;
        }

        if (envelope.type === 'error') {
          return;
        }

        if (envelope.type === 'start_game') {
          const incomingState = envelope.payload as LudoGameState;
          if (!incomingState || !Array.isArray(incomingState.players)) return;
          clearScheduledTimers();
          lastAnimatedMoveIdsRef.current.clear();
          lastLandedRollIdsRef.current.clear();
          autoStartedRematchKeyRef.current = null;
          matchIdRef.current = makeId('match');
          recordedMatchIdRef.current = null;
          rolledLocallyRef.current = false;
          if (lobbyRef.current) {
            const resetLobby: RoomLobbyState = {
              ...lobbyRef.current,
              status: 'playing',
              rematchReadyIds: [],
              aiTakeoverPeerIds: [],
              updatedAt: Date.now(),
            };
            lobbyRef.current = resetLobby;
            setRoomLobby(resetLobby);
          }
          const normalized = lobbyRef.current
            ? syncPlayerConnectionInState(incomingState, lobbyRef.current)
            : incomingState;
          stateRef.current = normalized;
          setGameState(normalized);
          setLastDiceByColor({ blue: 1, red: 1, green: 1, yellow: 1 });
          setCaptureShake(false);
          setBurstEffect(null);
          setHoppingTokenId(null);
          setScreen('playing');
          return;
        }

        if (envelope.type === 'dice_roll') {
          const payload = envelope.payload as DiceRollPayload;
          if (payload && payload.color && payload.value) {
            remoteHandlersRef.current.onDiceRoll(payload);
          }
          return;
        }

        if (envelope.type === 'dice_land') {
          const payload = envelope.payload as DiceLandPayload;
          if (payload && payload.nextState && Array.isArray(payload.nextState.players)) {
            remoteHandlersRef.current.onDiceLand(payload);
          }
          return;
        }

        if (envelope.type === 'token_move') {
          const payload = envelope.payload as TokenMovePayload;
          if (payload && payload.moveId && payload.tokenId && Array.isArray(payload.pathSteps)) {
            remoteHandlersRef.current.onTokenMove(payload);
          }
          return;
        }

        if (envelope.type === 'chat') {
          const incoming = envelope.payload as ChatMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev.slice(-60), incoming];
          });
          if (incoming.senderColor !== 'system') {
            showSpeechBubble(incoming.senderColor, incoming.text);
            soundEngine.playChatPop();
          }
          return;
        }

        if (envelope.type === 'game_state') {
          const incomingState = envelope.payload as LudoGameState;
          if (incomingState && Array.isArray(incomingState.players)) {
            const incomingSeq = getStateProgressSeq(incomingState);
            const currentSeq = getStateProgressSeq(stateRef.current);
            const isOlder =
              incomingSeq < currentSeq ||
              (incomingSeq === 0 &&
                currentSeq === 0 &&
                incomingState.turnNumber < stateRef.current.turnNumber);
            if (isOlder && incomingState.turnPhase !== 'finished') {
              return;
            }
            // Never snap a token mid-hop OR cancel an active dice spin with a delayed/sync snapshot
            if (activeMoveIdRef.current || activeRollIdRef.current) {
              if (
                !pendingStateRef.current ||
                incomingSeq >= getStateProgressSeq(pendingStateRef.current)
              ) {
                pendingStateRef.current = incomingState;
              }
              return;
            }
            rolledLocallyRef.current = false;
            const withConn = lobbyRef.current
              ? syncPlayerConnectionInState(incomingState, lobbyRef.current)
              : incomingState;
            stateRef.current = withConn;
            setGameState(withConn);
            if (withConn.turnPhase === 'finished') {
              if (lobbyRef.current && lobbyRef.current.status !== 'finished') {
                const finishedLobby: RoomLobbyState = {
                  ...lobbyRef.current,
                  status: 'finished',
                  rematchReadyIds: [],
                  updatedAt: Date.now(),
                };
                lobbyRef.current = finishedLobby;
                setRoomLobby(finishedLobby);
              }
              setScreen('gameover');
            } else if (screenRef.current === 'room_lobby') {
              setScreen('playing');
            }
          }
          return;
        }

        if (envelope.type === 'set_ai_takeover') {
          // BroadcastChannel fallback (server handles this authoritatively over WebSocket)
          const currentLobby = lobbyRef.current;
          if (
            currentLobby &&
            currentLobby.hostId === peerIdRef.current &&
            currentLobby.status === 'playing'
          ) {
            const p = (envelope.payload ?? {}) as { enabled?: unknown };
            const enabled = Boolean(p.enabled);
            const nextSet = new Set(currentLobby.aiTakeoverPeerIds ?? []);
            if (enabled) {
              nextSet.add(envelope.senderId);
            } else {
              nextSet.delete(envelope.senderId);
            }
            const nextLobby: RoomLobbyState = {
              ...currentLobby,
              aiTakeoverPeerIds: Array.from(nextSet),
              updatedAt: Date.now(),
            };
            lobbyRef.current = nextLobby;
            setRoomLobby(nextLobby);
            const synced = syncPlayerConnectionInState(stateRef.current, nextLobby);
            stateRef.current = synced;
            setGameState(synced);
            transport.send('lobby_state', nextLobby);
            transport.send('game_state', synced);
          }
          return;
        }

        if (envelope.type === 'rematch_vote') {
          // BroadcastChannel fallback (server handles this authoritatively over WebSocket)
          const currentLobby = lobbyRef.current;
          if (currentLobby && currentLobby.hostId === peerIdRef.current) {
            const p = (envelope.payload ?? {}) as { ready?: unknown };
            const ready = p.ready !== false;
            const connectedSet = new Set(
              currentLobby.members.filter((m) => m.connected !== false).map((m) => m.peerId),
            );
            const nextSet = new Set(
              (currentLobby.rematchReadyIds ?? []).filter((id) => connectedSet.has(id)),
            );
            if (ready && connectedSet.has(envelope.senderId)) {
              nextSet.add(envelope.senderId);
            } else {
              nextSet.delete(envelope.senderId);
            }
            const nextLobby: RoomLobbyState = {
              ...currentLobby,
              status: 'finished',
              rematchReadyIds: Array.from(nextSet),
              updatedAt: Date.now(),
            };
            lobbyRef.current = nextLobby;
            setRoomLobby(nextLobby);
            transport.send('lobby_state', nextLobby);
          }
          return;
        }

        if (envelope.type === 'request_sync') {
          if (lobbyRef.current?.hostId === peerIdRef.current) {
            transport.send('lobby_state', lobbyRef.current);
            if (screenRef.current !== 'room_lobby') {
              transport.send('game_state', stateRef.current);
            }
          }
        }
      },
    });

    transportRef.current = transport;

    const currentProfile = profileRef.current;
    if (currentProfile) {
      const member = makeRoomMember(peerIdRef.current, currentProfile, playerNameRef.current);
      if (isJoiningRef.current) {
        transport.send('join', { member });
        transport.send('request_sync', null);
        isJoiningRef.current = false;
      } else {
        const currentLobby = lobbyRef.current;
        transport.send('join', {
          member,
          maxPlayers: currentLobby?.maxPlayers ?? playerCount,
          fillWithBots: currentLobby?.fillWithBots ?? false,
        });
        if (currentLobby) {
          transport.send('lobby_state', currentLobby);
        }
      }
    }
  }, [clearScheduledTimers, mode, playerCount, redirectToHomeWithNotice, roomCode, screen, showSpeechBubble]);

  // Clean up transport only when leaving room mode or returning to title/landing (never sends 'leave')
  useEffect(() => {
    if (mode !== 'room' || screen === 'title' || !isLudoRoute) {
      if (transportRef.current) {
        transportRef.current.close();
        transportRef.current = null;
      }
      setSocketConnected(true);
    }
  }, [isLudoRoute, mode, screen]);

  // Optional screen wake lock during an active multiplayer match so mobile screens stay awake
  useEffect(() => {
    if (mode !== 'room' || screen !== 'playing') return;
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;

    let released = false;
    let sentinel: { release: () => Promise<void> } | null = null;
    const wakeLockApi = (
      navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      }
    ).wakeLock;

    const acquire = () => {
      if (released || !wakeLockApi || document.visibilityState !== 'visible') return;
      wakeLockApi
        .request('screen')
        .then((lock) => {
          if (released) {
            void lock.release().catch(() => {});
          } else {
            sentinel = lock;
          }
        })
        .catch(() => {
          // Silently ignore unsupported or rejected wake lock requests
        });
    };

    acquire();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        acquire();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      released = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (sentinel) {
        void sentinel.release().catch(() => {});
        sentinel = null;
      }
    };
  }, [mode, screen]);

  const broadcastStateIfRoom = useCallback((next: LudoGameState) => {
    if (transportRef.current) {
      transportRef.current.send('game_state', next);
    }
  }, []);

  const joinExistingRoom = useCallback(
    async (rawCode: string, playersHint?: 2 | 3 | 4 | null) => {
      const code = sanitizeRoomCode(rawCode);
      if (!code || !profileRef.current) return;

      setCheckingRoom(true);
      const saved = loadRoomSession();
      const matchingToken =
        saved?.roomCode === code
          ? saved.seatToken ?? seatTokenRef.current ?? undefined
          : undefined;
      seatTokenRef.current = matchingToken ?? null;
      const result = await probeRoom(code, 800, peerIdRef.current, matchingToken);
      setCheckingRoom(false);

      if (!result.exists) {
        redirectToHomeWithNotice(`Room ${code} doesn't exist anymore. Taking you to the home page…`, true);
        return;
      }
      if (result.status === 'playing' && !result.isMember) {
        redirectToHomeWithNotice(`Room ${code} has already started playing.`, true);
        return;
      }
      if (
        !result.isMember &&
        typeof result.players === 'number' &&
        typeof result.maxPlayers === 'number' &&
        result.players >= result.maxPlayers
      ) {
        redirectToHomeWithNotice(`Room ${code} is already full (${result.players}/${result.maxPlayers}).`, true);
        return;
      }

      const resolvedMax = result.maxPlayers ?? playersHint ?? 4;
      const selfMember = makeRoomMember(peerIdRef.current, profileRef.current, playerNameRef.current);
      // Provisional lobby state while authoritative lobby_state (and game_state if playing) arrives
      const provisional: RoomLobbyState = {
        roomCode: code,
        hostId: '__pending__',
        maxPlayers: resolvedMax,
        fillWithBots: false,
        status: result.status ?? 'waiting',
        members: [
          {
            ...selfMember,
            isHost: false,
            joinedAt: Date.now(),
            connected: true,
          },
        ],
        updatedAt: 0,
      };

      saveRoomSession({
        peerId: peerIdRef.current,
        roomCode: code,
        seatToken: seatTokenRef.current ?? undefined,
      });
      isJoiningRef.current = true;
      setMode('room');
      setRoomCode(code);
      setPlayerCount(resolvedMax);
      lobbyRef.current = provisional;
      setRoomLobby(provisional);
      setMessages([]);
      setUnreadChat(0);
      setRoute('/ludo');
      setScreen('room_lobby');
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', `/ludo?room=${encodeURIComponent(code)}&players=${resolvedMax}`);
      }
    },
    [redirectToHomeWithNotice],
  );

  // Returning users with an invite URL OR a fresh saved session (<10m) auto-rejoin straight away
  useEffect(() => {
    if (autoJoinedInitialRef.current) return;
    if (!profile || !autoRejoinRoomCode) return;
    autoJoinedInitialRef.current = true;
    void joinExistingRoom(autoRejoinRoomCode, queryDefaults.playersFromUrl);
  }, [autoRejoinRoomCode, joinExistingRoom, profile, queryDefaults.playersFromUrl]);

  // Verify returning users' Flappy Bird invite link before mounting the room client
  useEffect(() => {
    if (!profile || route !== '/flappy' || !activeFlappyInvite) return;
    if (probedFlappyInviteRef.current === activeFlappyInvite) return;
    const invitedCode = activeFlappyInvite;
    probedFlappyInviteRef.current = invitedCode;
    let cancelled = false;
    let settled = false;
    setCheckingRoom(true);
    void probeFlappyRoom(invitedCode, 2500).then((result) => {
      settled = true;
      if (cancelled) return;
      setCheckingRoom(false);
      if (!result.exists) {
        setActiveFlappyInvite(null);
        redirectToHomeWithNotice(
          result.unreachable || result.unconfigured
            ? 'Could not reach the flappy server. Taking you to the home page…'
            : `Room ${invitedCode} doesn't exist anymore. Taking you to the home page…`,
          false,
        );
      }
    });
    return () => {
      cancelled = true;
      if (!settled && probedFlappyInviteRef.current === invitedCode) {
        probedFlappyInviteRef.current = null;
      }
    };
  }, [activeFlappyInvite, profile, redirectToHomeWithNotice, route]);

  const handleCreateRoom = useCallback(
    (rawCode: string) => {
      if (!profile) return;
      soundEngine.unlock();
      soundEngine.playButtonClick();
      clearScheduledTimers();

      const code = sanitizeRoomCode(rawCode) || generateRoomCode(6);
      const hostMember = makeRoomMember(peerIdRef.current, profile, playerName);
      const lobby = createRoomLobby(code, playerCount, hostMember, { fillWithBots: false });

      seatTokenRef.current = null;
      saveRoomSession({ peerId: peerIdRef.current, roomCode: code });
      isJoiningRef.current = false;
      setMode('room');
      setRoomCode(code);
      lobbyRef.current = lobby;
      setRoomLobby(lobby);
      setMessages([
        {
          id: makeId('sys'),
          senderName: 'System',
          senderColor: 'system',
          text: `Room ${code} created (${playerCount} players). Share the invite link to invite friends.`,
          timestamp: Date.now(),
        },
      ]);
      setUnreadChat(0);
      setScreen('room_lobby');
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', `/ludo?room=${encodeURIComponent(code)}&players=${playerCount}`);
      }
    },
    [clearScheduledTimers, playerCount, playerName, profile],
  );

  const handleLeaveRoom = useCallback(() => {
    soundEngine.playButtonClick();
    clearScheduledTimers();
    seatTokenRef.current = null;
    clearRoomSession();
    if (transportRef.current) {
      transportRef.current.send('leave', { peerId: peerIdRef.current });
      transportRef.current.close();
      transportRef.current = null;
    }
    setSocketConnected(true);
    setRoomLobby(null);
    lobbyRef.current = null;
    setRoomCode('');
    setChatOpen(false);
    setScreen('title');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/ludo');
    }
  }, [clearScheduledTimers]);

  const handleChangeLobbyMaxPlayers = useCallback((count: 2 | 3 | 4) => {
    const current = lobbyRef.current;
    if (!current || current.hostId !== peerIdRef.current) return;
    const next = updateLobbyMaxPlayers(current, peerIdRef.current, count);
    if (next === current) return;
    lobbyRef.current = next;
    setRoomLobby(next);
    setPlayerCount(next.maxPlayers);
    transportRef.current?.send('lobby_settings', { maxPlayers: next.maxPlayers });
    transportRef.current?.send('lobby_state', next);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/ludo?room=${encodeURIComponent(next.roomCode)}&players=${next.maxPlayers}`);
    }
  }, []);

  const handleToggleLobbyFillBots = useCallback((fill: boolean) => {
    const current = lobbyRef.current;
    if (!current || current.hostId !== peerIdRef.current) return;
    const next = updateLobbyFillWithBots(current, peerIdRef.current, fill);
    lobbyRef.current = next;
    setRoomLobby(next);
    transportRef.current?.send('lobby_settings', { fillWithBots: fill });
    transportRef.current?.send('lobby_state', next);
  }, []);

  const handleStartRoomMatch = useCallback(
    (skipRematchCheck = false) => {
      const current = lobbyRef.current;
      if (!current) return;
      const check = canHostStartLobby(current, peerIdRef.current);
      if (!check.allowed) return;
      if (!skipRematchCheck && current.status === 'finished') {
        const rematch = getRematchStatus(current);
        if (rematch.needsConsent && !rematch.allReady) return;
      }

      soundEngine.unlock();
      soundEngine.playButtonClick();
      clearScheduledTimers();

      const players = buildPlayersFromLobby(current);
      const initial = createInitialGameState(players);
      const startedLobby: RoomLobbyState = {
        ...current,
        status: 'playing',
        rematchReadyIds: [],
        aiTakeoverPeerIds: [],
        updatedAt: Date.now(),
      };
      lobbyRef.current = startedLobby;
      setRoomLobby(startedLobby);

      matchIdRef.current = makeId('match');
      recordedMatchIdRef.current = null;
      autoStartedRematchKeyRef.current = null;
      rolledLocallyRef.current = false;
      lastAnimatedMoveIdsRef.current.clear();
      lastLandedRollIdsRef.current.clear();
      stateRef.current = initial;
      setGameState(initial);
      setLastDiceByColor({ blue: 1, red: 1, green: 1, yellow: 1 });
      setCaptureShake(false);
      setBurstEffect(null);
      setHoppingTokenId(null);
      setScreen('playing');

      transportRef.current?.send('lobby_state', startedLobby);
      transportRef.current?.send('start_game', initial);
    },
    [clearScheduledTimers],
  );

  const handleToggleAiTakeover = useCallback(() => {
    if (mode !== 'room') return;
    const currentLobby = lobbyRef.current;
    if (!currentLobby || currentLobby.status !== 'playing') return;
    const myPeerId = peerIdRef.current;
    const nextSet = new Set(currentLobby.aiTakeoverPeerIds ?? []);
    const nextEnabled = !nextSet.has(myPeerId);
    if (nextEnabled) {
      nextSet.add(myPeerId);
    } else {
      nextSet.delete(myPeerId);
    }
    const nextLobby: RoomLobbyState = {
      ...currentLobby,
      aiTakeoverPeerIds: Array.from(nextSet),
      updatedAt: Date.now(),
    };
    lobbyRef.current = nextLobby;
    setRoomLobby(nextLobby);
    const synced = syncPlayerConnectionInState(stateRef.current, nextLobby);
    stateRef.current = synced;
    setGameState(synced);
    soundEngine.playButtonClick();

    if (transportRef.current) {
      transportRef.current.send('set_ai_takeover', { enabled: nextEnabled });
      if (transportMode === 'broadcast' && nextLobby.hostId === myPeerId) {
        transportRef.current.send('lobby_state', nextLobby);
        transportRef.current.send('game_state', synced);
      }
    }
  }, [mode, transportMode]);

  const handleVoteRematch = useCallback(
    (ready: boolean) => {
      const currentLobby = lobbyRef.current;
      if (!currentLobby) return;
      const status = getRematchStatus(currentLobby);
      if (ready && !status.needsConsent && currentLobby.hostId === peerIdRef.current) {
        handleStartRoomMatch(true);
        return;
      }
      soundEngine.playButtonClick();
      const connectedSet = new Set(status.eligiblePeerIds);
      const nextSet = new Set(
        (currentLobby.rematchReadyIds ?? []).filter((id) => connectedSet.has(id)),
      );
      if (ready) {
        nextSet.add(peerIdRef.current);
      } else {
        nextSet.delete(peerIdRef.current);
      }
      const nextLobby: RoomLobbyState = {
        ...currentLobby,
        status: 'finished',
        rematchReadyIds: Array.from(nextSet),
        updatedAt: Date.now(),
      };
      lobbyRef.current = nextLobby;
      setRoomLobby(nextLobby);

      if (transportRef.current) {
        transportRef.current.send('rematch_vote', { ready });
        if (transportMode === 'broadcast' && nextLobby.hostId === peerIdRef.current) {
          transportRef.current.send('lobby_state', nextLobby);
        }
      }
    },
    [handleStartRoomMatch, transportMode],
  );

  const handleOpenLocalSetup = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playButtonClick();
    clearScheduledTimers();
    setLocalDraftPlayers(createLocalDraftPlayers(playerCount, profile, playerName));
    setScreen('local_setup');
  }, [clearScheduledTimers, playerCount, playerName, profile]);

  const handleUpdateLocalDraftPlayer = useCallback(
    (index: number, patch: Partial<LocalPlayerInput>) => {
      setLocalDraftPlayers((prev) => {
        if (!prev) return prev;
        return prev.map((entry, idx) => (idx === index ? { ...entry, ...patch } : entry));
      });
    },
    [],
  );

  const startNewMatch = useCallback(
    (overrideLocalParticipants?: LocalPlayerInput[]) => {
      if (mode === 'room') {
        handleStartRoomMatch();
        return;
      }

      soundEngine.unlock();
      soundEngine.playButtonClick();
      clearScheduledTimers();

      const effectiveName = playerName.trim() || profile?.name || 'You';
      const localList =
        mode === 'local'
          ? overrideLocalParticipants ?? localDraftPlayers ?? undefined
          : undefined;
      const players = buildPlayersForMatch(mode, playerCount, effectiveName, {
        preferredColor,
        hostAvatarId: profile?.avatarId,
        hostAvatarUrl: profile?.avatarType === 'custom' ? profile.customImageDataUrl : undefined,
        localParticipants: localList,
      });
      const initial = createInitialGameState(players);
      matchIdRef.current = makeId('match');
      recordedMatchIdRef.current = null;
      rolledLocallyRef.current = false;
      lastAnimatedMoveIdsRef.current.clear();
      lastLandedRollIdsRef.current.clear();
      stateRef.current = initial;
      setGameState(initial);
      setMessages([]);
      setUnreadChat(0);
      setSpeechBubbles({});
      setLastDiceByColor({ blue: 1, red: 1, green: 1, yellow: 1 });
      setCaptureShake(false);
      setBurstEffect(null);
      setHoppingTokenId(null);
      setScreen('playing');
    },
    [clearScheduledTimers, handleStartRoomMatch, localDraftPlayers, mode, playerCount, playerName, preferredColor, profile],
  );

  const isRoomHost = Boolean(roomLobby && roomLobby.hostId === peerIdRef.current);

  // Auto-start rematch once every connected human player in the room has accepted
  useEffect(() => {
    if (mode !== 'room' || screen !== 'gameover' || !isRoomHost || !roomLobby) return;
    if (roomLobby.status !== 'finished') return;
    const status = getRematchStatus(roomLobby);
    if (!status.needsConsent || !status.allReady) {
      autoStartedRematchKeyRef.current = null;
      return;
    }
    const startKey = `${roomLobby.roomCode}:${matchIdRef.current}`;
    if (autoStartedRematchKeyRef.current === startKey) return;
    autoStartedRematchKeyRef.current = startKey;
    handleStartRoomMatch(true);
  }, [handleStartRoomMatch, isRoomHost, mode, roomLobby, screen]);

  const settleMoveEffects = useCallback(
    (payload: TokenMovePayload) => {
      const landPos = getTokenBoardPosition(payload.tokenColor, payload.tokenIndex, payload.toProgress);
      const triggerBurst = (color: string) => {
        const effectId = Date.now() + Math.random();
        setBurstEffect({ x: landPos.x, y: landPos.y, color, id: effectId });
        scheduleTimeout(() => {
          setBurstEffect((prev) => (prev?.id === effectId ? null : prev));
        }, 500);
      };

      if (payload.gameEnded) {
        soundEngine.playVictory();
        triggerBurst('#facc15');
      } else if (payload.capturedTokenIds.length > 0) {
        soundEngine.playCapture();
        setCaptureShake(true);
        triggerBurst('#ef4444');
        scheduleTimeout(() => setCaptureShake(false), 360);
      } else if (payload.reachedHome) {
        soundEngine.playHomeArrival();
        triggerBurst('#4ade80');
      } else if (payload.fromProgress === -1) {
        soundEngine.playUnlock();
      } else if (payload.landedOnSafe) {
        soundEngine.playSafeStar();
      }
    },
    [scheduleTimeout],
  );

  /**
   * Shared step-by-step hop animation player used identically for:
   * - Local player moves
   * - AI bot moves
   * - Remote opponent moves received via `token_move`
   */
  const playMoveAnimation = useCallback(
    (payload: TokenMovePayload, broadcastFinalState: boolean) => {
      if (lastAnimatedMoveIdsRef.current.has(payload.moveId)) return;

      // Flush any previous in-flight move cleanly so no token ever freezes mid-air
      if (activeMoveIdRef.current && pendingStateRef.current) {
        clearMoveTimers();
        const prevFinal = pendingStateRef.current;
        pendingStateRef.current = null;
        activeMoveIdRef.current = null;
        activeMoveStartedAtRef.current = 0;
        setHoppingTokenId(null);
        stateRef.current = prevFinal;
        setGameState(prevFinal);
      }

      // If a roll animation was still lingering, clear it cleanly so hop takes over
      if (activeRollIdRef.current) {
        clearRollTimers();
        activeRollIdRef.current = null;
        activeRollStartedAtRef.current = 0;
      }

      rememberBoundedId(lastAnimatedMoveIdsRef.current, payload.moveId);
      activeMoveIdRef.current = payload.moveId;
      activeMoveStartedAtRef.current = Date.now();
      pendingStateRef.current = payload.nextState;

      // Synchronously enter moving phase and clear bounce hints so board stays crisp
      const movingBase = stateRef.current;
      const movingState: LudoGameState = {
        ...movingBase,
        turnPhase: 'moving',
        movableTokenIds: [],
      };
      stateRef.current = movingState;
      setGameState(movingState);

      const steps = Array.isArray(payload.pathSteps) ? payload.pathSteps : [];
      steps.forEach((stepProgress, idx) => {
        const hopTimer = scheduleTimeout(() => {
          soundEngine.playTokenHop(idx);
          setHoppingTokenId(payload.tokenId);
          setHopTick((tick) => tick + 1);
          setGameState((prev) => ({
            ...prev,
            tokens: prev.tokens.map((t) =>
              t.id === payload.tokenId ? { ...t, progress: stepProgress } : t,
            ),
          }));
        }, idx * HOP_STEP_MS);
        moveTimersRef.current.push(hopTimer);
      });

      const settleDelay = Math.max(steps.length * HOP_STEP_MS + 90, 260);
      const settleTimer = scheduleTimeout(() => {
        moveTimersRef.current = [];
        activeMoveIdRef.current = null;
        activeMoveStartedAtRef.current = 0;
        setHoppingTokenId(null);
        settleMoveEffects(payload);

        const candidatePending = pendingStateRef.current;
        pendingStateRef.current = null;
        const baseFinal =
          candidatePending &&
          getStateProgressSeq(candidatePending) >= getStateProgressSeq(payload.nextState)
            ? candidatePending
            : payload.nextState;
        const finalState = lobbyRef.current
          ? syncPlayerConnectionInState(baseFinal, lobbyRef.current)
          : baseFinal;
        if (!broadcastFinalState) {
          rolledLocallyRef.current = false;
        }
        stateRef.current = finalState;
        setGameState(finalState);

        // NOTE: Do NOT re-broadcast `game_state` after animation in room mode —
        // `token_move` already sent the authoritative `nextState` immediately.
        // Re-sending it late can clobber the next player's roll spin!

        if (payload.gameEnded || finalState.turnPhase === 'finished') {
          if (lobbyRef.current && lobbyRef.current.status !== 'finished') {
            const finishedLobby: RoomLobbyState = {
              ...lobbyRef.current,
              status: 'finished',
              rematchReadyIds: [],
              updatedAt: Date.now(),
            };
            lobbyRef.current = finishedLobby;
            setRoomLobby(finishedLobby);
          }
          scheduleTimeout(() => setScreen('gameover'), 480);
        }
      }, settleDelay);
      moveTimersRef.current.push(settleTimer);
    },
    [clearMoveTimers, clearRollTimers, scheduleTimeout, settleMoveEffects],
  );

  // Keep remote WebSocket/BroadcastChannel handlers pointed at fresh callbacks
  remoteHandlersRef.current = {
    onDiceRoll: (payload: DiceRollPayload) => {
      if (stateRef.current.turnPhase === 'finished') return;
      if (activeRollIdRef.current === payload.rollId) return;
      if (lastLandedRollIdsRef.current.has(payload.rollId)) return;
      // Flush any finished hop immediately so the new roll animates on the right die
      if (activeMoveIdRef.current && pendingStateRef.current) {
        clearMoveTimers();
        const prevFinal = pendingStateRef.current;
        pendingStateRef.current = null;
        activeMoveIdRef.current = null;
        activeMoveStartedAtRef.current = 0;
        setHoppingTokenId(null);
        stateRef.current = prevFinal;
      }
      clearRollTimers();
      activeRollIdRef.current = payload.rollId;
      activeRollStartedAtRef.current = Date.now();
      setRollTrigger((n) => n + 1);
      setLastDiceByColor((prev) => ({ ...prev, [payload.color]: payload.value }));
      soundEngine.playDiceRoll();

      const rollingState: LudoGameState = {
        ...stateRef.current,
        turnPhase: 'rolling',
        diceValue: payload.value,
      };
      stateRef.current = rollingState;
      setGameState(rollingState);
    },
    onDiceLand: (payload: DiceLandPayload) => {
      if (lastLandedRollIdsRef.current.has(payload.rollId)) return;
      const incomingSeq = getStateProgressSeq(payload.nextState);
      const currentSeq = getStateProgressSeq(stateRef.current);
      if (incomingSeq > 0 && currentSeq > 0 && incomingSeq < currentSeq) {
        rememberBoundedId(lastLandedRollIdsRef.current, payload.rollId);
        return;
      }
      rememberBoundedId(lastLandedRollIdsRef.current, payload.rollId);

      const finishLand = () => {
        clearRollTimers();
        if (activeRollIdRef.current === payload.rollId) {
          activeRollIdRef.current = null;
          activeRollStartedAtRef.current = 0;
        }
        // If a hop was still open when dice_land finalized, close it cleanly first
        if (activeMoveIdRef.current) {
          clearMoveTimers();
          activeMoveIdRef.current = null;
          activeMoveStartedAtRef.current = 0;
          setHoppingTokenId(null);
        }
        pendingStateRef.current = null;
        setLastDiceByColor((prev) => ({ ...prev, [payload.color]: payload.value }));
        soundEngine.playDiceLand(payload.value);
        if (payload.forfeited) {
          soundEngine.playForfeit();
        }
        rolledLocallyRef.current = false;
        const synced = lobbyRef.current
          ? syncPlayerConnectionInState(payload.nextState, lobbyRef.current)
          : payload.nextState;
        stateRef.current = synced;
        setGameState(synced);
      };

      // If `dice_land` arrived slightly early, let the 3D cube finish its tumble cleanly
      const elapsed =
        activeRollIdRef.current === payload.rollId
          ? Date.now() - activeRollStartedAtRef.current
          : 0;
      const remaining =
        activeRollIdRef.current === payload.rollId
          ? Math.max(0, DICE_ROLL_DURATION_MS - elapsed)
          : 0;

      if (remaining > 40) {
        const timerId = scheduleTimeout(finishLand, remaining);
        rollTimersRef.current.push(timerId);
      } else {
        finishLand();
      }
    },
    onTokenMove: (payload: TokenMovePayload) => {
      playMoveAnimation(payload, false);
    },
  };

  // Trigger a tactile 3D dice roll with realistic sound effects
  const triggerRoll = useCallback(
    (allowAwayOverride = false) => {
      const current = stateRef.current;
      const activeScreenAllowed =
        screen === 'playing' || (mode === 'room' && screen === 'paused');
      if (!activeScreenAllowed || current.turnPhase !== 'await_roll') return;
      const roller = getActivePlayer(current);
      if (
        mode === 'room' &&
        !(allowAwayOverride === true && isRoomHost && roller.connected === false) &&
        !isPlayersTurnInRoom(roller, peerIdRef.current, isRoomHost)
      ) {
        return;
      }

      soundEngine.unlock();
      const rolledValue = rollDiceValue();
      const rollerColor = roller.color;
      const rollId = makeId('roll');

      clearRollTimers();
      activeRollIdRef.current = rollId;
      activeRollStartedAtRef.current = Date.now();
      setRollTrigger((n) => n + 1);
      setLastDiceByColor((prev) => ({ ...prev, [rollerColor]: rolledValue }));
      soundEngine.playDiceRoll();

      if (mode === 'room' && transportRef.current) {
        const rollPayload: DiceRollPayload = { rollId, color: rollerColor, value: rolledValue };
        transportRef.current.send('dice_roll', rollPayload);
      }

      rolledLocallyRef.current = true;
      const rollingState: LudoGameState = {
        ...current,
        turnPhase: 'rolling',
        diceValue: rolledValue,
      };
      stateRef.current = rollingState;
      setGameState(rollingState);

      const landTimer = scheduleTimeout(() => {
        if (activeRollIdRef.current !== rollId) return;
        rollTimersRef.current = [];
        activeRollIdRef.current = null;
        activeRollStartedAtRef.current = 0;
        rememberBoundedId(lastLandedRollIdsRef.current, rollId);
        soundEngine.playDiceLand(rolledValue);
        const latest = stateRef.current;
        if (latest.turnPhase === 'finished') return;

        const baseForLand =
          latest.turnPhase === 'rolling' ? latest : rollingState;
        const resolvedRaw = applyDiceRoll(baseForLand, rolledValue);
        const resolved = lobbyRef.current
          ? syncPlayerConnectionInState(resolvedRaw, lobbyRef.current)
          : resolvedRaw;
        if (resolved.lastRollWasForfeited) {
          soundEngine.playForfeit();
        }
        pendingStateRef.current = null;
        stateRef.current = resolved;
        setGameState(resolved);

        if (mode === 'room' && transportRef.current) {
          const landPayload: DiceLandPayload = {
            rollId,
            color: rollerColor,
            value: rolledValue,
            forfeited: resolved.lastRollWasForfeited,
            nextState: resolved,
          };
          transportRef.current.send('dice_land', landPayload);
        } else {
          broadcastStateIfRoom(resolved);
        }
      }, DICE_ROLL_DURATION_MS);
      rollTimersRef.current.push(landTimer);
    },
    [broadcastStateIfRoom, clearRollTimers, isRoomHost, mode, scheduleTimeout, screen],
  );

  // Execute a token move with synchronized step-by-step hop animations and event audio
  const executeMove = useCallback(
    (tokenId: string, allowAwayOverride = false) => {
      const current = stateRef.current;
      const activeScreenAllowed =
        screen === 'playing' || (mode === 'room' && screen === 'paused');
      if (!activeScreenAllowed || current.turnPhase !== 'await_move') return;
      if (!current.movableTokenIds.includes(tokenId)) return;
      const mover = getActivePlayer(current);
      if (
        mode === 'room' &&
        !(allowAwayOverride === true && isRoomHost && mover.connected === false) &&
        !isPlayersTurnInRoom(mover, peerIdRef.current, isRoomHost)
      ) {
        return;
      }

      soundEngine.unlock();
      const result = applyTokenMove(current, tokenId);
      const movedToken = result.nextState.tokens.find((t) => t.id === tokenId);
      const movePayload: TokenMovePayload = {
        moveId: makeId('move'),
        tokenId,
        tokenColor: movedToken?.color ?? 'blue',
        tokenIndex: movedToken?.index ?? 0,
        fromProgress: result.fromProgress,
        toProgress: result.toProgress,
        pathSteps: result.pathSteps,
        capturedTokenIds: result.capturedTokenIds,
        reachedHome: result.reachedHome,
        landedOnSafe: result.landedOnSafe,
        gameEnded: result.gameEnded,
        nextState: result.nextState,
      };

      // Broadcast move start immediately so every opponent replays the exact hop arc & sound in sync
      if (mode === 'room' && transportRef.current) {
        transportRef.current.send('token_move', movePayload);
      }

      playMoveAnimation(movePayload, true);
    },
    [isRoomHost, mode, playMoveAnimation, screen],
  );

  // Safety watchdog in Room mode: recover automatically if a roll or hop ever stalls
  // due to dropped packets or mobile background tab throttling.
  useEffect(() => {
    if (mode !== 'room' || (screen !== 'playing' && screen !== 'paused')) return;
    const interval = window.setInterval(() => {
      const current = stateRef.current;
      const now = Date.now();
      if (current.turnPhase === 'rolling' && now - activeRollStartedAtRef.current > 3500) {
        clearRollTimers();
        activeRollIdRef.current = null;
        activeRollStartedAtRef.current = 0;
        const pending = pendingStateRef.current;
        pendingStateRef.current = null;
        if (pending && getStateProgressSeq(pending) >= getStateProgressSeq(current)) {
          const synced = lobbyRef.current
            ? syncPlayerConnectionInState(pending, lobbyRef.current)
            : pending;
          stateRef.current = synced;
          setGameState(synced);
        } else {
          const recovered: LudoGameState = {
            ...current,
            turnPhase: 'await_roll',
          };
          stateRef.current = recovered;
          setGameState(recovered);
        }
        transportRef.current?.send('request_sync', null);
        return;
      }

      if (current.turnPhase === 'moving') {
        const stalledNoTimer = !activeMoveIdRef.current;
        const stalledTooLong =
          Boolean(activeMoveIdRef.current) && now - activeMoveStartedAtRef.current > 5500;
        if (stalledNoTimer || stalledTooLong) {
          clearMoveTimers();
          activeMoveIdRef.current = null;
          activeMoveStartedAtRef.current = 0;
          setHoppingTokenId(null);
          const pending = pendingStateRef.current;
          pendingStateRef.current = null;
          if (pending) {
            const synced = lobbyRef.current
              ? syncPlayerConnectionInState(pending, lobbyRef.current)
              : pending;
            stateRef.current = synced;
            setGameState(synced);
          } else {
            transportRef.current?.send('request_sync', null);
          }
        }
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [clearMoveTimers, clearRollTimers, mode, screen]);

  const activePlayer = getActivePlayer(gameState);
  const activeTurnKey = `${gameState.turnNumber}:${gameState.activePlayerIndex}:${gameState.turnPhase}:${gameState.diceValue}:${gameState.movableTokenIds.join(',')}`;
  const activeIsAiControlled = Boolean(activePlayer?.isBot || activePlayer?.aiTakeover);
  const activeConnected = activePlayer?.connected !== false;
  const activeOwnerPeerId = activePlayer?.ownerPeerId ?? '';

  // Automatic AI Bot & AI Takeover turn handling (only host runs them in Room mode!)
  // Uses primitive deps so unrelated lobby/connection updates never cancel or restart active timers.
  useEffect(() => {
    const canRun = screen === 'playing' || (mode === 'room' && screen === 'paused');
    if (!canRun || (mode !== 'room' && rulesOpen)) return;
    if (!activeIsAiControlled) return;
    if (mode === 'room' && !isRoomHost) return;

    if (gameState.turnPhase === 'await_roll') {
      const id = scheduleTimeout(() => triggerRoll(), 680);
      return () => cancelTimeout(id);
    }

    if (gameState.turnPhase === 'await_move') {
      const choice = chooseAiMove(stateRef.current, difficulty);
      if (choice) {
        const id = scheduleTimeout(() => executeMove(choice), 540);
        return () => cancelTimeout(id);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeIsAiControlled,
    activeTurnKey,
    cancelTimeout,
    difficulty,
    executeMove,
    isRoomHost,
    mode,
    rulesOpen,
    scheduleTimeout,
    screen,
    triggerRoll,
  ]);

  // Away-player turn safeguard: if a human opponent is temporarily disconnected in Room mode,
  // host auto-plays their turn after 15s so the match never stalls while waiting for them.
  useEffect(() => {
    const canRun = screen === 'playing' || screen === 'paused';
    if (mode !== 'room' || !isRoomHost || !canRun) return;
    if (activeIsAiControlled || activeConnected) return;
    if (activeOwnerPeerId === peerIdRef.current) return;

    if (gameState.turnPhase === 'await_roll') {
      const id = scheduleTimeout(() => triggerRoll(true), 15_000);
      return () => cancelTimeout(id);
    }
    if (gameState.turnPhase === 'await_move') {
      const choice =
        chooseAiMove(stateRef.current, 'medium') ?? stateRef.current.movableTokenIds[0];
      if (choice) {
        const id = scheduleTimeout(() => executeMove(choice, true), 4_000);
        return () => cancelTimeout(id);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeConnected,
    activeIsAiControlled,
    activeOwnerPeerId,
    activeTurnKey,
    cancelTimeout,
    executeMove,
    isRoomHost,
    mode,
    scheduleTimeout,
    screen,
    triggerRoll,
  ]);

  // Smart automatic move execution when a player has exactly one eligible playable token
  const isMyHumanTurn =
    mode !== 'room' ||
    (!activePlayer.isBot &&
      !activePlayer.aiTakeover &&
      activePlayer.ownerPeerId === peerIdRef.current);
  const autoMoveTokenId = useMemo(
    () => (activeIsAiControlled || !isMyHumanTurn ? null : getAutoMoveTokenId(gameState)),
    [activeIsAiControlled, gameState, isMyHumanTurn],
  );

  useEffect(() => {
    if (screen !== 'playing' || rulesOpen) return;
    if (!autoMoveTokenId) return;
    if (mode === 'room' && !rolledLocallyRef.current) return;

    const id = scheduleTimeout(() => {
      executeMove(autoMoveTokenId);
    }, AUTO_MOVE_DELAY_MS);
    return () => cancelTimeout(id);
  }, [autoMoveTokenId, cancelTimeout, executeMove, mode, rulesOpen, scheduleTimeout, screen]);

  // Sync may update saved stats behind React's back; reload so they are not overwritten
  useEffect(() => {
    const onMerged = () => setProfile((prev) => (prev ? (loadProfile() ?? prev) : prev));
    window.addEventListener(STATS_MERGED_EVENT, onMerged);
    return () => window.removeEventListener(STATS_MERGED_EVENT, onMerged);
  }, []);

  // Record Ludo match statistics once per completed match
  useEffect(() => {
    if (!profile || gameState.turnPhase !== 'finished') return;
    if (recordedMatchIdRef.current === matchIdRef.current) return;
    recordedMatchIdRef.current = matchIdRef.current;

    const localPlayer =
      mode === 'local'
        ? gameState.players[0]
        : gameState.players.find((p) => !p.isBot) ?? gameState.players[0];
    const localStats = localPlayer ? gameState.stats[localPlayer.color] : undefined;
    const won = Boolean(localPlayer && gameState.rankings[0] === localPlayer.color);
    const rankIndex = localPlayer ? gameState.rankings.indexOf(localPlayer.color) : -1;
    const place = rankIndex >= 0 ? rankIndex + 1 : gameState.players.length;
    const resolvedCount = (
      gameState.players.length === 2 || gameState.players.length === 3
        ? gameState.players.length
        : 4
    ) as 2 | 3 | 4;

    const updated = recordLudoMatchStats(profile, {
      mode,
      won,
      captures: localStats?.captures ?? 0,
      sixesRolled: localStats?.sixesRolled ?? 0,
    });
    setProfile(updated);
    saveProfile(updated);
    recordLudoDetailedMatch({
      id: `${mode}-${matchIdRef.current}`,
      mode,
      playerCount: resolvedCount,
      difficulty,
      won,
      place,
      captures: localStats?.captures ?? 0,
      sixesRolled: localStats?.sixesRolled ?? 0,
      playedAt: Date.now(),
    });
    notifyStatsUpdated();
  }, [difficulty, gameState, mode, profile]);

  const handleSaveOnboardingProfile = useCallback(
    async (input: ProfileInput) => {
      const created = createUserProfile(input);
      saveProfile(created);
      profileRef.current = created;
      setProfile(created);
      setPlayerName(created.name);
      playerNameRef.current = created.name;

      if (pendingChessInvite) {
        const invitedCode = pendingChessInvite;
        setPendingChessInvite(null);
        setCheckingRoom(true);
        const result = await probeChessRoom(invitedCode, 2500);
        setCheckingRoom(false);

        if (!result.exists) {
          redirectToHomeWithNotice(
            result.unreachable
              ? 'Could not reach the chess server. Taking you to the home page…'
              : `Room ${invitedCode} doesn't exist anymore. Taking you to the home page…`,
            false,
          );
          return;
        }
        if (!result.canJoin && !hasSavedSeatToken(invitedCode)) {
          redirectToHomeWithNotice(
            result.full || result.status === 'waiting' || result.status === 'playing' || result.status === 'finished'
              ? `Room ${invitedCode} is full. Taking you to the home page…`
              : `Room ${invitedCode} doesn't exist anymore. Taking you to the home page…`,
            false,
          );
          return;
        }

        setRoute('/chess');
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', `/chess?game=${encodeURIComponent(invitedCode)}`);
        }
        return;
      }

      if (pendingCarromInvite) {
        const invitedCode = pendingCarromInvite;
        setPendingCarromInvite(null);
        setCheckingRoom(true);
        const result = await probeCarromRoom(invitedCode, 2500);
        setCheckingRoom(false);

        if (!result.exists) {
          redirectToHomeWithNotice(
            result.unreachable
              ? 'Could not reach the carrom server. Taking you to the home page…'
              : `Room ${invitedCode} doesn't exist anymore. Taking you to the home page…`,
            false,
          );
          return;
        }
        if (!result.canJoin && !hasSavedCarromSeatToken(invitedCode)) {
          redirectToHomeWithNotice(
            result.full || result.status === 'waiting' || result.status === 'playing' || result.status === 'finished'
              ? `Room ${invitedCode} is full. Taking you to the home page…`
              : `Room ${invitedCode} doesn't exist anymore. Taking you to the home page…`,
            false,
          );
          return;
        }

        setActiveCarromInvite(invitedCode);
        setRoute('/carrom');
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', `/carrom?room=${encodeURIComponent(invitedCode)}`);
        }
        return;
      }

      if (pendingFlappyInvite) {
        const invitedCode = pendingFlappyInvite;
        setPendingFlappyInvite(null);
        setCheckingRoom(true);
        const result = await probeFlappyRoom(invitedCode, 2500);
        setCheckingRoom(false);

        if (!result.exists) {
          redirectToHomeWithNotice(
            result.unreachable || result.unconfigured
              ? 'Could not reach the flappy server. Taking you to the home page…'
              : `Room ${invitedCode} doesn't exist anymore. Taking you to the home page…`,
            false,
          );
          return;
        }

        probedFlappyInviteRef.current = invitedCode;
        setActiveFlappyInvite(invitedCode);
        setRoute('/flappy');
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', `/flappy?room=${encodeURIComponent(invitedCode)}`);
        }
        return;
      }

      if (pendingPoolInvite) {
        const invitedCode = pendingPoolInvite;
        setPendingPoolInvite(null);
        setCheckingRoom(true);
        const result = await probePoolRoom(invitedCode, 2500);
        setCheckingRoom(false);

        if (!result.exists) {
          redirectToHomeWithNotice(
            result.unreachable
              ? 'Could not reach the pool server. Taking you to the home page…'
              : `Room ${invitedCode} doesn't exist anymore. Taking you to the home page…`,
            false,
          );
          return;
        }
        if (!result.canJoin && !hasSavedPoolSeatToken(invitedCode)) {
          redirectToHomeWithNotice(
            result.full || result.status === 'waiting' || result.status === 'playing' || result.status === 'finished'
              ? `Room ${invitedCode} is full. Taking you to the home page…`
              : `Room ${invitedCode} doesn't exist anymore. Taking you to the home page…`,
            false,
          );
          return;
        }

        setActivePoolInvite(invitedCode);
        setRoute('/pool');
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', `/pool?room=${encodeURIComponent(invitedCode)}`);
        }
        return;
      }

      if (pendingSlingPuckInvite) {
        const invitedCode = pendingSlingPuckInvite;
        setPendingSlingPuckInvite(null);
        setCheckingRoom(true);
        const result = await probeSlingPuckRoom(invitedCode, 2500);
        setCheckingRoom(false);

        if (!result.exists) {
          redirectToHomeWithNotice(
            result.unreachable
              ? 'Could not reach the Sling Puck server. Taking you to the home page…'
              : `Room ${invitedCode} doesn't exist anymore. Taking you to the home page…`,
            false,
          );
          return;
        }
        if (!result.canJoin && !hasSavedSlingPuckSeatToken(invitedCode)) {
          redirectToHomeWithNotice(
            result.full ||
              result.status === 'waiting' ||
              result.status === 'playing' ||
              result.status === 'finished'
              ? `Room ${invitedCode} is full. Taking you to the home page…`
              : `Room ${invitedCode} doesn't exist anymore. Taking you to the home page…`,
            false,
          );
          return;
        }

        setActiveSlingPuckInvite(invitedCode);
        setRoute('/slingpuck');
        if (typeof window !== 'undefined') {
          window.history.replaceState(
            null,
            '',
            `/slingpuck?room=${encodeURIComponent(invitedCode)}`,
          );
        }
        return;
      }

      if (pendingInviteRoom) {
        const invitedCode = pendingInviteRoom;
        setPendingInviteRoom(null);
        autoJoinedInitialRef.current = true;
        await joinExistingRoom(invitedCode, queryDefaults.playersFromUrl);
      }
    },
    [
      joinExistingRoom,
      pendingCarromInvite,
      pendingChessInvite,
      pendingFlappyInvite,
      pendingInviteRoom,
      pendingPoolInvite,
      pendingSlingPuckInvite,
      queryDefaults.playersFromUrl,
      redirectToHomeWithNotice,
    ],
  );

  const handleUpdateProfile = useCallback((input: ProfileInput) => {
    setProfile((prev) => {
      const next = prev ? updateUserProfile(prev, input) : createUserProfile(input);
      saveProfile(next);
      profileRef.current = next;
      setPlayerName(next.name);
      playerNameRef.current = next.name;
      // Keep profile changes live in the room lobby
      if (transportRef.current && lobbyRef.current) {
        const updatedMember = makeRoomMember(peerIdRef.current, next, next.name);
        transportRef.current.send('join', { member: updatedMember });
      }
      return next;
    });
  }, []);

  const isLudoMatchActive =
    isLudoRoute &&
    mode !== 'room' &&
    (screen === 'playing' || screen === 'paused') &&
    gameState.turnPhase !== 'finished' &&
    (gameState.turnNumber > 1 ||
      Object.values(gameState.stats).some((s) => s.totalRolls > 0) ||
      gameState.tokens.some((t) => t.progress >= 0));

  const suppressThemeMusicForLudo =
    isLudoRoute &&
    (screen === 'playing' || screen === 'paused') &&
    gameState.turnPhase !== 'finished';
  useSuppressThemeMusic(suppressThemeMusicForLudo);

  // Warn before accidentally refreshing/closing an active local/AI Ludo match
  useEffect(() => {
    if (!isLudoMatchActive) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isLudoMatchActive]);

  // Global keyboard shortcuts (Enter/Space on Title, Space to roll, P/Esc pause, M mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!profile || profileMenuOpen || checkingRoom || roomMissingNotice) return;
      if (!isLudoRoute) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isTyping) return;

      if (screen === 'title' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        if (mode === 'local') {
          handleOpenLocalSetup();
        } else if (mode === 'computer') {
          startNewMatch();
        }
        return;
      }

      if (e.key.toLowerCase() === 'm') {
        const nextMuted = soundEngine.toggleMute();
        setMuted(nextMuted);
        return;
      }

      if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
        if (chatOpen) {
          setChatOpen(false);
          return;
        }
        if (rulesOpen) {
          setRulesOpen(false);
          return;
        }
        if (screen === 'playing') {
          setScreen('paused');
        } else if (screen === 'paused') {
          setScreen('playing');
        }
        return;
      }

      if (screen === 'playing' && e.key === ' ') {
        const active = getActivePlayer(stateRef.current);
        const allowed =
          active &&
          !active.isBot &&
          !active.aiTakeover &&
          stateRef.current.turnPhase === 'await_roll' &&
          (mode !== 'room' || active.ownerPeerId === peerIdRef.current);
        if (allowed) {
          e.preventDefault();
          triggerRoll();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chatOpen, checkingRoom, handleOpenLocalSetup, isLudoRoute, mode, profile, profileMenuOpen, roomMissingNotice, rulesOpen, screen, startNewMatch, triggerRoll]);

  const handleToggleMute = () => {
    const nextMuted = soundEngine.toggleMute();
    setMuted(nextMuted);
  };

  const handleOpenChat = () => {
    setChatOpen((open) => {
      const next = !open;
      if (next) setUnreadChat(0);
      return next;
    });
  };

  const handleSendChat = (text: string, isReaction = false) => {
    const active = getActivePlayer(gameState);
    const localSender =
      mode === 'local'
        ? active
        : mode === 'room'
          ? gameState.players.find((p) => p.ownerPeerId === peerIdRef.current)
          : gameState.players.find((p) => !p.isBot) ?? gameState.players[0];

    const fallbackName = playerName.trim() || profile?.name || 'You';
    pushChatMessage({
      id: makeId('msg'),
      senderName: localSender?.name ?? fallbackName,
      senderColor: localSender?.color ?? 'blue',
      text,
      timestamp: Date.now(),
      isReaction,
    });
  };

  // Map colors to the 4 corner seats matching the attached screenshot:
  // Top-Left: Blue | Top-Right: Red | Bottom-Left: Yellow | Bottom-Right: Green
  const playerByColor = (color: PlayerColor) =>
    gameState.players.find((p) => p.color === color);

  const renderCornerCard = (color: PlayerColor, side: 'left' | 'right', compact = false) => {
    const player = playerByColor(color);
    if (!player) {
      return <div className={compact ? 'flex-1' : 'hidden lg:block w-full max-w-[250px]'} aria-hidden="true" />;
    }
    const isActive = activePlayer.color === color && gameState.turnPhase !== 'finished';
    const isRolling = isActive && gameState.turnPhase === 'rolling';
    const isLocalOwner =
      mode !== 'room' ||
      (!player.isBot && !player.aiTakeover && player.ownerPeerId === peerIdRef.current);
    const canRoll =
      isActive && !player.isBot && !player.aiTakeover && isLocalOwner && gameState.turnPhase === 'await_roll';
    const finishedCount = getFinishedCount(gameState, color);
    const rankIdx = gameState.rankings.indexOf(color);
    const rank = rankIdx >= 0 ? rankIdx + 1 : undefined;

    return (
      <PlayerCard
        player={player}
        side={side}
        isActive={isActive}
        isRolling={isRolling}
        canRoll={canRoll}
        diceValue={isActive ? gameState.diceValue : lastDiceByColor[color]}
        rollTrigger={rollTrigger}
        finishedCount={finishedCount}
        rank={rank}
        speechText={speechBubbles[color] ?? null}
        onRoll={() => triggerRoll(false)}
        compact={compact}
        isLocalOwner={isLocalOwner}
      />
    );
  };

  // Hold site access behind mandatory profile setup for new users
  if (!profile) {
    return (
      <div className="min-h-screen w-full ludo-arena-bg">
        <ProfileModal
          mode="onboarding"
          profile={null}
          pendingRoomCode={
            pendingInviteRoom ??
            pendingChessInvite ??
            pendingCarromInvite ??
            pendingFlappyInvite ??
            pendingPoolInvite ??
            pendingSlingPuckInvite
          }
          onSave={handleSaveOnboardingProfile}
        />
      </div>
    );
  }

  // Room invite existence verification state right after onboarding
  if (checkingRoom) {
    return (
      <div className="min-h-screen w-full ludo-arena-bg flex items-center justify-center p-4">
        <div className="ui-modal-card player-card-frame rounded-3xl px-8 py-6 text-center max-w-[360px] w-full">
          <div className="font-display text-xl font-bold text-white">Checking room…</div>
        </div>
      </div>
    );
  }

  if (roomMissingNotice) {
    return (
      <div className="min-h-screen w-full ludo-arena-bg flex items-center justify-center p-4">
        <div
          data-testid="room-missing-notice"
          role="alert"
          className="ui-modal-card player-card-frame rounded-3xl px-6 py-6 text-center max-w-[390px] w-full flex flex-col gap-2"
        >
          <div className="font-display text-2xl font-bold text-amber-300">
            {/is full/i.test(roomMissingNotice) ? 'Room Full' : 'Room Unavailable'}
          </div>
          <div className="text-sm font-medium text-blue-100 leading-relaxed">{roomMissingNotice}</div>
        </div>
      </div>
    );
  }

  const profileModal = profileMenuOpen ? (
    <ProfileModal
      mode="manage"
      profile={profile}
      onSave={handleUpdateProfile}
      onClose={() => setProfileMenuOpen(false)}
    />
  ) : null;

  const gameRouteFallback = <div className="min-h-dvh w-full ludo-arena-bg" />;

  if (route === '/chess') {
    return (
      <>
        <Suspense fallback={gameRouteFallback}>
          <ChessGame
            profile={profile}
            savedGame={savedChessReview}
            onExitSavedReview={() => navigateTo('/')}
            onOpenSavedChessGame={handleOpenSavedChessGame}
            onBackHome={() => navigateTo('/')}
            onOpenProfile={() => setProfileMenuOpen(true)}
            onRoomUnavailable={(message) => redirectToHomeWithNotice(message, false)}
          />
        </Suspense>
        {profileModal}
      </>
    );
  }

  if (route === '/flappy') {
    const inviteCode = activeFlappyInvite ?? getFlappyRoomCodeFromUrl();
    return (
      <>
        <Suspense fallback={gameRouteFallback}>
          <FlappyGame
            profile={profile}
            initialOnlineRoomCode={inviteCode || undefined}
            replayRun={savedFlappyReplay}
            onExitReplay={() => navigateTo('/')}
            onOpenSavedFlappyRun={handleOpenSavedFlappyRun}
            onRoomUnavailable={(message) => {
              setActiveFlappyInvite(null);
              redirectToHomeWithNotice(message, false);
            }}
            onBackHome={() => {
              setActiveFlappyInvite(null);
              navigateTo('/');
            }}
            onOpenProfile={() => setProfileMenuOpen(true)}
          />
        </Suspense>
        {profileModal}
      </>
    );
  }

  if (route === '/carrom') {
    const inviteCode = activeCarromInvite ?? getCarromRoomCodeFromUrl();
    return (
      <>
        <Suspense fallback={gameRouteFallback}>
          <CarromGame
            profile={profile}
            initialOnlineRoomCode={inviteCode || undefined}
            initialOnlineMode="join"
            onRoomUnavailable={(message) => {
              setActiveCarromInvite(null);
              redirectToHomeWithNotice(message, false);
            }}
            onBackHome={() => {
              setActiveCarromInvite(null);
              navigateTo('/');
            }}
            onOpenProfile={() => setProfileMenuOpen(true)}
          />
        </Suspense>
        {profileModal}
      </>
    );
  }

  if (route === '/pool') {
    const inviteCode = activePoolInvite ?? getPoolRoomCodeFromUrl();
    return (
      <>
        <Suspense fallback={gameRouteFallback}>
          <PoolGame
            profile={profile}
            initialOnlineRoomCode={inviteCode || undefined}
            onRoomUnavailable={(message) => {
              setActivePoolInvite(null);
              redirectToHomeWithNotice(message, false);
            }}
            onBackHome={() => {
              setActivePoolInvite(null);
              navigateTo('/');
            }}
            onOpenProfile={() => setProfileMenuOpen(true)}
          />
        </Suspense>
        {profileModal}
      </>
    );
  }

  if (route === '/slingpuck') {
    const inviteCode = activeSlingPuckInvite ?? getSlingPuckRoomCodeFromUrl();
    return (
      <>
        <Suspense fallback={gameRouteFallback}>
          <SlingPuckGame
            profile={profile}
            initialOnlineRoomCode={inviteCode || undefined}
            onRoomUnavailable={(message) => {
              setActiveSlingPuckInvite(null);
              redirectToHomeWithNotice(message, false);
            }}
            onBackHome={() => {
              setActiveSlingPuckInvite(null);
              navigateTo('/');
            }}
            onOpenProfile={() => setProfileMenuOpen(true)}
          />
        </Suspense>
        {profileModal}
      </>
    );
  }

  if (!isLudoRoute) {
    return (
      <>
        <LandingPage
          profile={profile}
          onOpenProfile={() => setProfileMenuOpen(true)}
          onOpenGame={navigateTo}
        />
        {profileModal}
      </>
    );
  }

  if (screen === 'room_lobby' && roomLobby) {
    return (
      <>
        <RoomLobby
          lobby={roomLobby}
          localPeerId={peerIdRef.current}
          transportMode={transportMode}
          socketConnected={socketConnected}
          profile={profile}
          messages={messages}
          unreadChat={unreadChat}
          onOpenProfile={() => setProfileMenuOpen(true)}
          onOpenChat={handleOpenChat}
          onChangeMaxPlayers={handleChangeLobbyMaxPlayers}
          onToggleFillWithBots={handleToggleLobbyFillBots}
          onStartMatch={handleStartRoomMatch}
          onLeaveRoom={handleLeaveRoom}
        />
        <ChatDrawer
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          messages={messages}
          onSendMessage={handleSendChat}
          roomCode={roomCode}
          transportMode={transportMode}
        />
        {profileModal}
      </>
    );
  }

  if (screen === 'local_setup' && localDraftPlayers) {
    return (
      <>
        <LocalSetup
          players={localDraftPlayers}
          profile={profile}
          onUpdatePlayer={handleUpdateLocalDraftPlayer}
          onStartMatch={() => startNewMatch(localDraftPlayers)}
          onBack={() => {
            setLocalDraftPlayers(null);
            setScreen('title');
          }}
          onOpenProfile={() => setProfileMenuOpen(true)}
        />
        {profileModal}
      </>
    );
  }

  if (screen === 'title') {
    return (
      <>
        <TitleHub
          mode={mode}
          onModeChange={setMode}
          playerCount={playerCount}
          onPlayerCountChange={setPlayerCount}
          difficulty={difficulty}
          onDifficultyChange={setDifficulty}
          preferredColor={preferredColor}
          onPreferredColorChange={setPreferredColor}
          playerName={playerName}
          onPlayerNameChange={setPlayerName}
          roomCode={roomCode}
          onRoomCodeChange={setRoomCode}
          onStartGame={() => {
            if (mode === 'local') {
              handleOpenLocalSetup();
            } else {
              startNewMatch();
            }
          }}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={(code) => void joinExistingRoom(code, null)}
          onBackHome={() => navigateTo('/')}
          profile={profile}
          onOpenProfile={() => setProfileMenuOpen(true)}
        />
        {profileModal}
      </>
    );
  }

  const isRoomMode = mode === 'room';
  const isChatOpen = isRoomMode && chatOpen;
  const myAiTakeoverEnabled = Boolean(
    isRoomMode && roomLobby?.aiTakeoverPeerIds?.includes(peerIdRef.current),
  );
  const rematchStatus = getRematchStatus(isRoomMode ? roomLobby : null);
  const iVotedRematch = rematchStatus.readyPeerIds.includes(peerIdRef.current);
  const readySet = new Set(rematchStatus.readyPeerIds);
  const otherRematchVoters = isRoomMode && roomLobby
    ? roomLobby.members
        .filter((m) => m.connected !== false && m.peerId !== peerIdRef.current && readySet.has(m.peerId))
        .map((m) => m.name)
    : [];
  const waitingForRematchNames = isRoomMode && roomLobby
    ? roomLobby.members
        .filter((m) => m.connected !== false && !readySet.has(m.peerId))
        .map((m) => m.name)
    : [];

  return (
    <div
      className={`ui-fade-enter ludo-arena-landscape min-h-screen w-full ludo-arena-bg flex flex-col justify-between overflow-x-hidden transition-[padding] duration-200 ${
        isChatOpen ? 'lg:pr-[340px]' : ''
      }`}
    >
      {/* Compact top utility strip */}
      <div className="w-full px-3 sm:px-5 pt-2.5 pb-1 flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setScreen('paused');
            }}
            aria-label="Pause game"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-amber-400/70 text-white flex items-center justify-center shadow-md transition-colors cursor-pointer shrink-0"
          >
            <Pause className="w-4 h-4" />
          </button>
          <span
            data-testid="turn-banner"
            className="px-3 py-1.5 rounded-xl bg-[#062d61]/90 border border-white/15 text-xs sm:text-sm font-semibold text-white truncate max-w-[52vw] sm:max-w-[360px]"
            aria-live="polite"
          >
            <span
              className="inline-block w-2 h-2 rounded-full mr-2 align-middle"
              style={{ backgroundColor: COLOR_THEME[activePlayer.color].primary }}
              aria-hidden="true"
            />
            {gameState.lastEventMessage}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setRulesOpen(true);
            }}
            aria-label="Game rules"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white flex items-center justify-center shadow-md transition-colors cursor-pointer"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
          {isRoomMode && gameState.turnPhase !== 'finished' && (
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                handleToggleAiTakeover();
              }}
              aria-pressed={myAiTakeoverEnabled}
              aria-label={myAiTakeoverEnabled ? 'Disable AI takeover and take back control' : 'Enable AI takeover'}
              data-testid="ai-takeover-toggle"
              className={`h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl border flex items-center gap-1.5 text-xs font-semibold shadow-md transition-colors cursor-pointer whitespace-nowrap ${
                myAiTakeoverEnabled
                  ? 'bg-emerald-400 hover:bg-emerald-300 border-emerald-200 text-slate-950'
                  : 'bg-[#083875]/90 hover:bg-[#0b4ca0] border-white/25 text-white'
              }`}
            >
              <Bot className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">
                {myAiTakeoverEnabled ? 'AI On' : 'AI Takeover'}
              </span>
              <span className="sm:hidden">{myAiTakeoverEnabled ? 'AI On' : 'AI'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              handleToggleMute();
            }}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            data-testid="mute-button"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-white/25 text-white flex items-center justify-center shadow-md transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4 text-emerald-300" />}
          </button>
          {isRoomMode && (
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                handleOpenChat();
              }}
              aria-label="Open chat"
              data-testid="chat-button"
              className="relative h-9 sm:h-10 px-3 rounded-xl bg-[#083875]/90 hover:bg-[#0b4ca0] border border-amber-400/75 text-white flex items-center gap-1.5 text-xs font-semibold shadow-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4 text-amber-300" />
              <span className="hidden sm:inline">Chat</span>
              {unreadChat > 0 && (
                <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                  {unreadChat}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Floating Reconnecting banner during active Room matches (zero layout shift) */}
      {isRoomMode && !socketConnected && (
        <ReconnectingBanner testId="game-reconnecting-banner" />
      )}

      {/* Main Arena: Desktop 3-column (left cards | square board | right cards), Mobile vertical (top 2 | board | bottom 2) */}
      <main className="ludo-main-landscape flex-1 w-full max-w-[1360px] mx-auto px-3 sm:px-6 py-2 sm:py-3 flex flex-col justify-center items-center">
        {/* Mobile Top Row (Blue + Red) */}
        <div className="ludo-mobile-row-landscape w-full flex lg:hidden items-end justify-between gap-2.5 mb-3">
          <div className="flex-1 flex justify-start">{renderCornerCard('blue', 'left', true)}</div>
          <div className="flex-1 flex justify-end">{renderCornerCard('red', 'right', true)}</div>
        </div>

        {/* Desktop 3-Column Frame */}
        <div
          className={`ludo-columns-landscape w-full flex items-stretch justify-center ${
            isChatOpen ? 'gap-3 lg:gap-4' : 'gap-4 lg:gap-8'
          }`}
        >
          {/* Left Side Cards (Blue top-left, Yellow bottom-left) */}
          <div
            className={`ludo-side-col-landscape hidden lg:flex flex-col justify-between items-start py-2 shrink-0 min-w-0 transition-all duration-200 ${
              isChatOpen ? 'w-[205px] xl:w-[235px]' : 'w-[235px] xl:w-[250px]'
            }`}
          >
            {renderCornerCard('blue', 'left', false)}
            {renderCornerCard('yellow', 'left', false)}
          </div>

          {/* Center 15×15 Ludo Board */}
          <div className="ludo-board-col-landscape flex-1 min-w-0 max-w-[min(92vw,74vh,640px)] flex items-center justify-center">
            <LudoBoard
              tokens={gameState.tokens}
              movableTokenIds={
                activePlayer.isBot || activePlayer.aiTakeover || !isMyHumanTurn
                  ? []
                  : gameState.movableTokenIds
              }
              activeColor={activePlayer.color}
              onTokenClick={(tokenId) => executeMove(tokenId, false)}
              captureShake={captureShake}
              burstEffect={burstEffect}
              hoppingTokenId={hoppingTokenId}
              hopTick={hopTick}
            />
          </div>

          {/* Right Side Cards (Red top-right, Green bottom-right) */}
          <div
            className={`ludo-side-col-landscape hidden lg:flex flex-col justify-between items-end py-2 shrink-0 min-w-0 transition-all duration-200 ${
              isChatOpen ? 'w-[205px] xl:w-[235px]' : 'w-[235px] xl:w-[250px]'
            }`}
          >
            {renderCornerCard('red', 'right', false)}
            {renderCornerCard('green', 'right', false)}
          </div>
        </div>

        {/* Mobile Bottom Row (Yellow + Green) */}
        <div className="ludo-mobile-row-landscape w-full flex lg:hidden items-start justify-between gap-2.5 mt-3">
          <div className="flex-1 flex justify-start">{renderCornerCard('yellow', 'left', true)}</div>
          <div className="flex-1 flex justify-end">{renderCornerCard('green', 'right', true)}</div>
        </div>
      </main>

      {/* Subtle bottom safe margin hint */}
      <footer className="ludo-footer-landscape w-full px-4 pb-2.5 pt-1 text-center text-[11px] text-blue-100/80 flex items-center justify-center gap-x-2 gap-y-0.5 flex-wrap">
        <span className="whitespace-nowrap">
          {mode === 'room' && roomCode
            ? `Room ${roomCode}`
            : mode === 'local'
              ? 'Local Pass & Play'
              : `Vs Computer (${difficulty})`}
        </span>
        <span aria-hidden="true">·</span>
        <span className="whitespace-nowrap tabular-nums">Turn {gameState.turnNumber}</span>
        {activePlayer.aiTakeover ? (
          <span className="whitespace-nowrap text-emerald-200 font-semibold">
            · AI is playing for {activePlayer.ownerPeerId === peerIdRef.current ? 'you' : activePlayer.name}
          </span>
        ) : activePlayer.isBot ? (
          <span className="whitespace-nowrap text-blue-100/90">
            · {activePlayer.name} is thinking…
          </span>
        ) : !isMyHumanTurn ? (
          <span className="whitespace-nowrap text-blue-100/90">
            · Waiting for {activePlayer.name}…
          </span>
        ) : gameState.turnPhase === 'await_roll' ? (
          <span className="whitespace-nowrap text-amber-200 font-semibold">
            · Tap the glowing die <span className="hidden sm:inline">or press Space</span>
          </span>
        ) : gameState.turnPhase === 'await_move' ? (
          <span className="whitespace-nowrap text-emerald-200 font-semibold">
            · {autoMoveTokenId ? 'Moving automatically…' : 'Select a bouncing pin to move'}
          </span>
        ) : null}
      </footer>

      {/* Chat Drawer (Room mode only) */}
      {isRoomMode && (
        <ChatDrawer
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          messages={messages}
          onSendMessage={handleSendChat}
          roomCode={roomCode}
          transportMode={transportMode}
        />
      )}

      {/* Modals */}
      {rulesOpen && <RulesModal onClose={() => setRulesOpen(false)} />}
      {screen === 'paused' && (
        <PauseModal
          confirmExitOnLeave={isLudoMatchActive}
          hideRestart={isRoomMode}
          leaveLabel={isRoomMode ? 'Leave Room' : 'Back to Lobby'}
          onResume={() => setScreen('playing')}
          onRestart={() => startNewMatch()}
          onExitToTitle={() => {
            if (mode === 'room') {
              handleLeaveRoom();
              return;
            }
            clearScheduledTimers();
            setChatOpen(false);
            setLocalDraftPlayers(null);
            setScreen('title');
          }}
        />
      )}
      {screen === 'gameover' && (
        <VictoryModal
          state={gameState}
          isRoomMode={isRoomMode}
          rematchReadyCount={rematchStatus.readyCount}
          rematchTotalCount={rematchStatus.totalCount}
          iVotedRematch={iVotedRematch}
          otherRematchVoters={otherRematchVoters}
          waitingForNames={waitingForRematchNames}
          onPlayAgain={() => {
            if (isRoomMode) {
              handleVoteRematch(true);
            } else {
              startNewMatch();
            }
          }}
          onCancelRematch={() => handleVoteRematch(false)}
          onExitToTitle={() => {
            if (mode === 'room') {
              handleLeaveRoom();
              return;
            }
            clearScheduledTimers();
            setChatOpen(false);
            setLocalDraftPlayers(null);
            setScreen('title');
          }}
        />
      )}
    </div>
  );
}
