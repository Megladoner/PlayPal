import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UserProfile } from '../profile/profileStore';
import {
  SLINGPUCK_AVATAR_URL_PREFIX,
  SLINGPUCK_DRAG_THROTTLE_MS,
  clearLastOnlineSlingPuckRoom,
  getOrCreateSlingPuckSeatToken,
  sanitizeSlingPuckRoomCode,
  saveLastOnlineSlingPuckRoom,
  type SlingPuckAssignTarget,
  type SlingPuckCompactFrame,
  type SlingPuckOnlineChatMessage,
  type SlingPuckOnlineRoomNotice,
  type SlingPuckOnlineRoomSnapshot,
  type SlingPuckOnlineShotFx,
} from './onlineProtocol';
import {
  SlingPuckRoomClient,
  type SlingPuckConnectionStatus,
} from './slingPuckRoomClient';

export interface ActiveOnlineSlingPuckRoomConfig {
  roomCode: string;
  mode: 'create' | 'join';
  playerName: string;
}

interface UseOnlineSlingPuckRoomOptions {
  profile: UserProfile | null;
  delegateFatalRedirect?: boolean;
  onFrame: (frame: SlingPuckCompactFrame) => void;
  onShotFx?: (fx: SlingPuckOnlineShotFx) => void;
  onSnapshotSync: (snapshot: SlingPuckOnlineRoomSnapshot) => void;
  onFatalExit: (message: string) => void;
}

const RECONNECT_BANNER_DELAY_MS = 1500;

export function useOnlineSlingPuckRoom({
  profile,
  delegateFatalRedirect = false,
  onFrame,
  onShotFx,
  onSnapshotSync,
  onFatalExit,
}: UseOnlineSlingPuckRoomOptions) {
  const [activeRoom, setActiveRoom] = useState<ActiveOnlineSlingPuckRoomConfig | null>(null);
  const [snapshot, setSnapshot] = useState<SlingPuckOnlineRoomSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] =
    useState<SlingPuckConnectionStatus>('closed');
  const [showReconnectingBanner, setShowReconnectingBanner] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fatalNotice, setFatalNotice] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<SlingPuckOnlineChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [activeNotice, setActiveNotice] = useState<SlingPuckOnlineRoomNotice | null>(null);

  const clientRef = useRef<SlingPuckRoomClient | null>(null);
  const chatOpenRef = useRef(chatOpen);
  const lastChatCountRef = useRef(0);
  const noticeTimerRef = useRef<number | null>(null);
  const fatalTimerRef = useRef<number | null>(null);
  const reconnectBannerTimerRef = useRef<number | null>(null);
  const fatalHandledRef = useRef(false);
  const lastDragMoveSentRef = useRef(0);

  // Store profile and callbacks in refs so identity changes NEVER tear down the WebSocket
  const profileRef = useRef(profile);
  const delegateFatalRef = useRef(delegateFatalRedirect);
  const onFrameRef = useRef(onFrame);
  const onShotFxRef = useRef(onShotFx);
  const onSnapshotSyncRef = useRef(onSnapshotSync);
  const onFatalExitRef = useRef(onFatalExit);
  profileRef.current = profile;
  delegateFatalRef.current = delegateFatalRedirect;
  onFrameRef.current = onFrame;
  onShotFxRef.current = onShotFx;
  onSnapshotSyncRef.current = onSnapshotSync;
  onFatalExitRef.current = onFatalExit;

  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen) setUnreadChat(0);
  }, [chatOpen]);

  const clearNoticeTimer = useCallback(() => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  }, []);

  const clearFatalTimer = useCallback(() => {
    if (fatalTimerRef.current !== null) {
      window.clearTimeout(fatalTimerRef.current);
      fatalTimerRef.current = null;
    }
  }, []);

  const clearReconnectBannerTimer = useCallback(() => {
    if (reconnectBannerTimerRef.current !== null) {
      window.clearTimeout(reconnectBannerTimerRef.current);
      reconnectBannerTimerRef.current = null;
    }
  }, []);

  const showNotice = useCallback(
    (notice: SlingPuckOnlineRoomNotice) => {
      clearNoticeTimer();
      setActiveNotice(notice);
      noticeTimerRef.current = window.setTimeout(() => {
        noticeTimerRef.current = null;
        setActiveNotice((prev) => (prev?.id === notice.id ? null : prev));
      }, 3200);
    },
    [clearNoticeTimer],
  );

  const triggerFatalRedirect = useCallback(
    (message: string) => {
      if (fatalHandledRef.current) return;
      fatalHandledRef.current = true;
      clearFatalTimer();
      clearLastOnlineSlingPuckRoom();

      if (delegateFatalRef.current) {
        if (clientRef.current) {
          clientRef.current.disconnect();
          clientRef.current = null;
        }
        setFatalNotice(null);
        setActiveRoom(null);
        setSnapshot(null);
        setConnectionStatus('closed');
        onFatalExitRef.current(message);
        return;
      }

      setFatalNotice(message);
      fatalTimerRef.current = window.setTimeout(() => {
        fatalTimerRef.current = null;
        setFatalNotice(null);
        setActiveRoom(null);
        setSnapshot(null);
        onFatalExitRef.current(message);
      }, 2500);
    },
    [clearFatalTimer],
  );

  const enterRoom = useCallback((config: ActiveOnlineSlingPuckRoomConfig) => {
    const cleanCode = sanitizeSlingPuckRoomCode(config.roomCode);
    if (!cleanCode) return;
    fatalHandledRef.current = false;
    setErrorMessage(null);
    setFatalNotice(null);
    setSnapshot(null);
    setMessages([]);
    setUnreadChat(0);
    setChatOpen(false);
    setActiveNotice(null);
    lastChatCountRef.current = 0;
    setActiveRoom({ ...config, roomCode: cleanCode });
  }, []);

  const leaveRoom = useCallback(() => {
    fatalHandledRef.current = false;
    clearNoticeTimer();
    clearFatalTimer();
    clearReconnectBannerTimer();
    clearLastOnlineSlingPuckRoom();
    if (clientRef.current) {
      clientRef.current.leave();
      clientRef.current = null;
    }
    setActiveRoom(null);
    setSnapshot(null);
    setConnectionStatus('closed');
    setShowReconnectingBanner(false);
    setErrorMessage(null);
    setFatalNotice(null);
    setMessages([]);
    setUnreadChat(0);
    setChatOpen(false);
    setActiveNotice(null);
    if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
      window.history.replaceState(null, '', '/slingpuck');
    }
  }, [clearFatalTimer, clearNoticeTimer, clearReconnectBannerTimer]);

  useEffect(() => {
    if (!activeRoom) return;

    const cleanCode = activeRoom.roomCode;
    const token = getOrCreateSlingPuckSeatToken(cleanCode);
    const currentProfile = profileRef.current;
    const avatarUrl =
      currentProfile?.avatarType === 'custom' &&
      currentProfile.customImageDataUrl?.startsWith(SLINGPUCK_AVATAR_URL_PREFIX)
        ? currentProfile.customImageDataUrl
        : undefined;

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/slingpuck?room=${encodeURIComponent(cleanCode)}`);
    }
    saveLastOnlineSlingPuckRoom(cleanCode);

    const client = new SlingPuckRoomClient(
      {
        mode: activeRoom.mode,
        roomCode: cleanCode,
        name:
          activeRoom.playerName.trim().slice(0, 18) ||
          currentProfile?.name.trim().slice(0, 18) ||
          'Player',
        avatarId: currentProfile?.avatarId,
        avatarUrl,
        token,
      },
      {
        onStatusChange: (status) => {
          setConnectionStatus(status);
          if (status === 'reconnecting') {
            if (reconnectBannerTimerRef.current === null) {
              reconnectBannerTimerRef.current = window.setTimeout(() => {
                reconnectBannerTimerRef.current = null;
                setShowReconnectingBanner(true);
              }, RECONNECT_BANNER_DELAY_MS);
            }
          } else if (status !== 'connected') {
            clearReconnectBannerTimer();
            setShowReconnectingBanner(false);
          }
        },
        onState: (nextSnap) => {
          clearReconnectBannerTimer();
          setShowReconnectingBanner(false);
          setSnapshot(nextSnap);
          setMessages(nextSnap.chat);
          if (nextSnap.chat.length > lastChatCountRef.current) {
            if (!chatOpenRef.current && lastChatCountRef.current > 0) {
              setUnreadChat((u) => u + (nextSnap.chat.length - lastChatCountRef.current));
            }
          }
          lastChatCountRef.current = nextSnap.chat.length;
          setErrorMessage(null);
          onSnapshotSyncRef.current(nextSnap);
        },
        onFrame: (frame) => {
          // Imperative hot path — zero React setState calls at 30 Hz!
          onFrameRef.current(frame);
        },
        onShotFx: (fx) => {
          onShotFxRef.current?.(fx);
        },
        onChat: (msg) => {
          setMessages((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev;
            const next = [...prev, msg];
            lastChatCountRef.current = next.length;
            return next;
          });
          if (!chatOpenRef.current) {
            setUnreadChat((u) => u + 1);
          }
        },
        onNotice: (notice) => {
          showNotice(notice);
        },
        onError: (_code, message, fatal) => {
          if (fatal) {
            triggerFatalRedirect(message);
          } else {
            setErrorMessage(message);
          }
        },
        onRoomClosed: (reason) => {
          triggerFatalRedirect(reason);
        },
      },
    );

    clientRef.current = client;
    client.connect();

    return () => {
      clearReconnectBannerTimer();
      setShowReconnectingBanner(false);
      client.disconnect();
      if (clientRef.current === client) {
        clientRef.current = null;
      }
    };
  }, [activeRoom, clearReconnectBannerTimer, showNotice, triggerFatalRedirect]);

  useEffect(() => {
    return () => {
      clearNoticeTimer();
      clearFatalTimer();
      clearReconnectBannerTimer();
    };
  }, [clearFatalTimer, clearNoticeTimer, clearReconnectBannerTimer]);

  const sendAssignSeat = useCallback(
    (participantId: string, target: SlingPuckAssignTarget) =>
      clientRef.current?.sendAssignSeat(participantId, target) ?? false,
    [],
  );
  const sendSwapSides = useCallback(() => clientRef.current?.sendSwapSides() ?? false, []);
  const sendStartGame = useCallback(() => clientRef.current?.sendStartGame() ?? false, []);

  const sendDragStart = useCallback(
    (puckId: number, x: number, y: number) =>
      clientRef.current?.sendDragStart(puckId, x, y) ?? false,
    [],
  );

  // Throttled to ~30 Hz (33ms) so rapid touch drags never flood WebSocket bandwidth
  const sendDragMove = useCallback((x: number, y: number, vx?: number, vy?: number) => {
    const now = performance.now();
    if (now - lastDragMoveSentRef.current < SLINGPUCK_DRAG_THROTTLE_MS) return false;
    lastDragMoveSentRef.current = now;
    return clientRef.current?.sendDragMove(x, y, vx, vy) ?? false;
  }, []);

  // Unthrottled instant shot/release send
  const sendDragEnd = useCallback(
    (cancelled: boolean, x?: number, y?: number, vx?: number, vy?: number) => {
      lastDragMoveSentRef.current = 0;
      return clientRef.current?.sendDragEnd(cancelled, x, y, vx, vy) ?? false;
    },
    [],
  );

  const sendResign = useCallback(() => clientRef.current?.sendResign() ?? false, []);
  const sendRematch = useCallback(
    (options?: { gameNumber?: number; cancel?: boolean; toLobby?: boolean }) =>
      clientRef.current?.sendRematch(options) ?? false,
    [],
  );
  const sendChat = useCallback((text: string) => clientRef.current?.sendChat(text) ?? false, []);

  return useMemo(
    () => ({
      activeRoom,
      snapshot,
      connectionStatus,
      showReconnectingBanner,
      errorMessage,
      fatalNotice,
      chatOpen,
      setChatOpen,
      messages,
      unreadChat,
      activeNotice,
      enterRoom,
      leaveRoom,
      sendAssignSeat,
      sendSwapSides,
      sendStartGame,
      sendDragStart,
      sendDragMove,
      sendDragEnd,
      sendResign,
      sendRematch,
      sendChat,
    }),
    [
      activeNotice,
      activeRoom,
      chatOpen,
      connectionStatus,
      enterRoom,
      errorMessage,
      fatalNotice,
      leaveRoom,
      messages,
      sendAssignSeat,
      sendChat,
      sendDragEnd,
      sendDragMove,
      sendDragStart,
      sendRematch,
      sendResign,
      sendStartGame,
      sendSwapSides,
      showReconnectingBanner,
      snapshot,
      unreadChat,
    ],
  );
}
