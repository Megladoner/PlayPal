import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UserProfile } from '../profile/profileStore';
import {
  CarromRoomClient,
  type CarromConnectionStatus,
} from './carromRoomClient';
import type { CarromMatchMode, CoinFace, TowerFoulChoice, TowerTossSupplyChoice } from './carromTypes';
import {
  CARROM_AVATAR_URL_PREFIX,
  clearLastOnlineCarromRoom,
  getOrCreateCarromSeatToken,
  sanitizeCarromRoomCode,
  saveLastOnlineCarromRoom,
  type CarromOnlineChatMessage,
  type CarromOnlineRoomNotice,
  type CarromOnlineRoomSnapshot,
  type CarromOnlineShotEvent,
  type CarromOnlineStrikerPreview,
} from './onlineProtocol';

export interface ActiveOnlineRoomConfig {
  roomCode: string;
  mode: 'create' | 'join';
  matchMode: CarromMatchMode;
  playerName: string;
}

interface UseOnlineCarromRoomOptions {
  profile: UserProfile | null;
  delegateFatalRedirect?: boolean;
  onShotEvent: (shot: CarromOnlineShotEvent, snapshot: CarromOnlineRoomSnapshot) => void;
  onStrikerPreview?: (preview: CarromOnlineStrikerPreview) => void;
  onSnapshotSync: (snapshot: CarromOnlineRoomSnapshot) => void;
  onFatalExit: (message: string) => void;
}

export function useOnlineCarromRoom({
  profile,
  delegateFatalRedirect = false,
  onShotEvent,
  onStrikerPreview,
  onSnapshotSync,
  onFatalExit,
}: UseOnlineCarromRoomOptions) {
  const [activeRoom, setActiveRoom] = useState<ActiveOnlineRoomConfig | null>(null);
  const [snapshot, setSnapshot] = useState<CarromOnlineRoomSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<CarromConnectionStatus>('closed');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fatalNotice, setFatalNotice] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<CarromOnlineChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [activeNotice, setActiveNotice] = useState<CarromOnlineRoomNotice | null>(null);

  const clientRef = useRef<CarromRoomClient | null>(null);
  const chatOpenRef = useRef(chatOpen);
  const lastChatCountRef = useRef(0);
  const noticeTimerRef = useRef<number | null>(null);
  const fatalTimerRef = useRef<number | null>(null);
  const fatalHandledRef = useRef(false);

  const delegateFatalRef = useRef(delegateFatalRedirect);
  const onShotEventRef = useRef(onShotEvent);
  const onStrikerPreviewRef = useRef(onStrikerPreview);
  const onSnapshotSyncRef = useRef(onSnapshotSync);
  const onFatalExitRef = useRef(onFatalExit);
  delegateFatalRef.current = delegateFatalRedirect;
  onShotEventRef.current = onShotEvent;
  onStrikerPreviewRef.current = onStrikerPreview;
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

  const showNotice = useCallback(
    (notice: CarromOnlineRoomNotice) => {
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
      clearLastOnlineCarromRoom();

      // When App.tsx handles the modal & redirect via onRoomUnavailable, delegate immediately
      // without showing Carrom's own modal or running a second 2.5s timer.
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

  const enterRoom = useCallback((config: ActiveOnlineRoomConfig) => {
    const cleanCode = sanitizeCarromRoomCode(config.roomCode);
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
    clearLastOnlineCarromRoom();
    if (clientRef.current) {
      clientRef.current.leave();
      clientRef.current = null;
    }
    setActiveRoom(null);
    setSnapshot(null);
    setConnectionStatus('closed');
    setErrorMessage(null);
    setFatalNotice(null);
    setMessages([]);
    setUnreadChat(0);
    setChatOpen(false);
    setActiveNotice(null);
    if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
      window.history.replaceState(null, '', '/carrom');
    }
  }, [clearFatalTimer, clearNoticeTimer]);

  // Manage CarromRoomClient lifecycle whenever activeRoom changes
  useEffect(() => {
    if (!activeRoom) return;

    const cleanCode = activeRoom.roomCode;
    const token = getOrCreateCarromSeatToken(cleanCode);
    const avatarUrl =
      profile?.avatarType === 'custom' &&
      profile.customImageDataUrl?.startsWith(CARROM_AVATAR_URL_PREFIX)
        ? profile.customImageDataUrl
        : undefined;

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/carrom?room=${encodeURIComponent(cleanCode)}`);
    }
    saveLastOnlineCarromRoom(cleanCode);

    const client = new CarromRoomClient(
      {
        mode: activeRoom.mode,
        roomCode: cleanCode,
        name: activeRoom.playerName.trim().slice(0, 18) || profile?.name.trim().slice(0, 18) || 'Player',
        avatarId: profile?.avatarId,
        avatarUrl,
        token,
        matchMode: activeRoom.matchMode,
      },
      {
        onStatusChange: (status) => {
          setConnectionStatus(status);
        },
        onState: (nextSnap) => {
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
          setSnapshot(nextSnap);
          setErrorMessage(null);
          onShotEventRef.current(shot, nextSnap);
        },
        onStrikerPreview: (preview) => {
          onStrikerPreviewRef.current?.(preview);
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
      client.disconnect();
      if (clientRef.current === client) {
        clientRef.current = null;
      }
    };
  }, [activeRoom, profile, showNotice, triggerFatalRedirect]);

  useEffect(() => {
    return () => {
      clearNoticeTimer();
      clearFatalTimer();
    };
  }, [clearFatalTimer, clearNoticeTimer]);

  const sendStartGame = useCallback(() => clientRef.current?.sendStartGame() ?? false, []);
  const sendSetMode = useCallback(
    (mode: CarromMatchMode) => clientRef.current?.sendSetMode(mode) ?? false,
    [],
  );
  const sendSwapSpectator = useCallback(
    (spectatorId: string) => clientRef.current?.sendSwapSpectator(spectatorId) ?? false,
    [],
  );
  const sendStrikerPreview = useCallback(
    (strikerX: number, aim?: { angleRad: number; power: number } | null) =>
      clientRef.current?.sendStrikerPreview(strikerX, aim) ?? false,
    [],
  );
  const sendShoot = useCallback(
    (strikerX: number, angleRad: number, power: number) =>
      clientRef.current?.sendShoot(strikerX, angleRad, power) ?? false,
    [],
  );
  const sendFoulReturn = useCallback(
    (choice: TowerFoulChoice) => clientRef.current?.sendFoulReturn(choice) ?? false,
    [],
  );
  const sendTossCall = useCallback(
    (face: CoinFace) => clientRef.current?.sendTossCall(face) ?? false,
    [],
  );
  const sendTossChoose = useCallback(
    (choice: TowerTossSupplyChoice) => clientRef.current?.sendTossChoose(choice) ?? false,
    [],
  );
  const sendResign = useCallback(() => clientRef.current?.sendResign() ?? false, []);
  const sendRematch = useCallback(() => clientRef.current?.sendRematch() ?? false, []);
  const sendChat = useCallback((text: string) => clientRef.current?.sendChat(text) ?? false, []);

  return useMemo(
    () => ({
      activeRoom,
      snapshot,
      connectionStatus,
      errorMessage,
      fatalNotice,
      chatOpen,
      setChatOpen,
      messages,
      unreadChat,
      activeNotice,
      enterRoom,
      leaveRoom,
      sendStartGame,
      sendSetMode,
      sendSwapSpectator,
      sendStrikerPreview,
      sendShoot,
      sendFoulReturn,
      sendTossCall,
      sendTossChoose,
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
      sendChat,
      sendFoulReturn,
      sendRematch,
      sendResign,
      sendSetMode,
      sendShoot,
      sendStartGame,
      sendStrikerPreview,
      sendSwapSpectator,
      sendTossCall,
      sendTossChoose,
      snapshot,
      unreadChat,
    ],
  );
}
