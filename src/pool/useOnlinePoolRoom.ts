import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UserProfile } from '../profile/profileStore';
import {
  POOL_AVATAR_URL_PREFIX,
  clearLastOnlinePoolRoom,
  getOrCreatePoolSeatToken,
  sanitizePoolRoomCode,
  saveLastOnlinePoolRoom,
  type PoolAssignTarget,
  type PoolMatchMode,
  type PoolOnlineAimPreview,
  type PoolOnlineChatMessage,
  type PoolOnlineRoomNotice,
  type PoolOnlineRoomSnapshot,
  type PoolOnlineShotEvent,
} from './onlineProtocol';
import { PoolRoomClient, type PoolConnectionStatus } from './poolRoomClient';

export interface ActiveOnlinePoolRoomConfig {
  roomCode: string;
  mode: 'create' | 'join';
  matchMode: PoolMatchMode;
  playerName: string;
}

interface UseOnlinePoolRoomOptions {
  profile: UserProfile | null;
  delegateFatalRedirect?: boolean;
  onShotEvent: (shot: PoolOnlineShotEvent, snapshot: PoolOnlineRoomSnapshot) => void;
  onAimPreview?: (preview: PoolOnlineAimPreview) => void;
  onSnapshotSync: (snapshot: PoolOnlineRoomSnapshot) => void;
  onFatalExit: (message: string) => void;
}

const AIM_PREVIEW_THROTTLE_MS = 45;
const RECONNECT_BANNER_DELAY_MS = 1500;

export function useOnlinePoolRoom({
  profile,
  delegateFatalRedirect = false,
  onShotEvent,
  onAimPreview,
  onSnapshotSync,
  onFatalExit,
}: UseOnlinePoolRoomOptions) {
  const [activeRoom, setActiveRoom] = useState<ActiveOnlinePoolRoomConfig | null>(null);
  const [snapshot, setSnapshot] = useState<PoolOnlineRoomSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<PoolConnectionStatus>('closed');
  const [showReconnectingBanner, setShowReconnectingBanner] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fatalNotice, setFatalNotice] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<PoolOnlineChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [activeNotice, setActiveNotice] = useState<PoolOnlineRoomNotice | null>(null);

  const clientRef = useRef<PoolRoomClient | null>(null);
  const chatOpenRef = useRef(chatOpen);
  const lastChatCountRef = useRef(0);
  const noticeTimerRef = useRef<number | null>(null);
  const fatalTimerRef = useRef<number | null>(null);
  const reconnectBannerTimerRef = useRef<number | null>(null);
  const fatalHandledRef = useRef(false);
  const lastPreviewSentRef = useRef(0);

  const profileRef = useRef(profile);
  const delegateFatalRef = useRef(delegateFatalRedirect);
  const onShotEventRef = useRef(onShotEvent);
  const onAimPreviewRef = useRef(onAimPreview);
  const onSnapshotSyncRef = useRef(onSnapshotSync);
  const onFatalExitRef = useRef(onFatalExit);
  profileRef.current = profile;
  delegateFatalRef.current = delegateFatalRedirect;
  onShotEventRef.current = onShotEvent;
  onAimPreviewRef.current = onAimPreview;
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
    (notice: PoolOnlineRoomNotice) => {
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
      clearLastOnlinePoolRoom();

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

  const enterRoom = useCallback((config: ActiveOnlinePoolRoomConfig) => {
    const cleanCode = sanitizePoolRoomCode(config.roomCode);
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
    clearLastOnlinePoolRoom();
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
      window.history.replaceState(null, '', '/pool');
    }
  }, [clearFatalTimer, clearNoticeTimer, clearReconnectBannerTimer]);

  useEffect(() => {
    if (!activeRoom) return;

    const cleanCode = activeRoom.roomCode;
    const token = getOrCreatePoolSeatToken(cleanCode);
    const currentProfile = profileRef.current;
    const avatarUrl =
      currentProfile?.avatarType === 'custom' &&
      currentProfile.customImageDataUrl?.startsWith(POOL_AVATAR_URL_PREFIX)
        ? currentProfile.customImageDataUrl
        : undefined;

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/pool?room=${encodeURIComponent(cleanCode)}`);
    }
    saveLastOnlinePoolRoom(cleanCode);

    const client = new PoolRoomClient(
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
        matchMode: activeRoom.matchMode,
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
        onShot: (shot, nextSnap) => {
          clearReconnectBannerTimer();
          setShowReconnectingBanner(false);
          setSnapshot(nextSnap);
          setErrorMessage(null);
          onShotEventRef.current(shot, nextSnap);
        },
        onAimPreview: (preview) => {
          onAimPreviewRef.current?.(preview);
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

  const sendSetMode = useCallback(
    (mode: PoolMatchMode) => clientRef.current?.sendSetMode(mode) ?? false,
    [],
  );
  const sendAssignSeat = useCallback(
    (participantId: string, target: PoolAssignTarget) =>
      clientRef.current?.sendAssignSeat(participantId, target) ?? false,
    [],
  );
  const sendStartGame = useCallback(() => clientRef.current?.sendStartGame() ?? false, []);
  const sendPlaceCueBall = useCallback(
    (x: number, y: number) => clientRef.current?.sendPlaceCueBall(x, y) ?? false,
    [],
  );
  const sendAimPreview = useCallback(
    (payload: { angle: number; power?: number | null; cueX?: number; cueY?: number }) => {
      const now = Date.now();
      if (now - lastPreviewSentRef.current < AIM_PREVIEW_THROTTLE_MS) return false;
      lastPreviewSentRef.current = now;
      return clientRef.current?.sendAimPreview(payload) ?? false;
    },
    [],
  );
  const sendShoot = useCallback(
    (payload: { angle: number; power: number; cueX?: number; cueY?: number }) =>
      clientRef.current?.sendShoot(payload) ?? false,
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
      sendSetMode,
      sendAssignSeat,
      sendStartGame,
      sendPlaceCueBall,
      sendAimPreview,
      sendShoot,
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
      sendAimPreview,
      sendAssignSeat,
      sendChat,
      sendPlaceCueBall,
      sendRematch,
      sendResign,
      sendSetMode,
      sendShoot,
      sendStartGame,
      showReconnectingBanner,
      snapshot,
      unreadChat,
    ],
  );
}
