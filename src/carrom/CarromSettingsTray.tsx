import {
  Flag,
  FlipVertical2,
  MessageSquare,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CarromThemePicker } from './CarromThemePicker';
import type { CarromBoardThemeId } from './carromThemes';

interface CarromSettingsTrayProps {
  boardTheme: CarromBoardThemeId;
  flipped: boolean;
  muted: boolean;
  isOnlineSession: boolean;
  canResign: boolean;
  chatOpen?: boolean;
  unreadChat?: number;
  onChangeTheme: (themeId: CarromBoardThemeId) => void;
  onToggleFlip: () => void;
  onToggleMute: () => void;
  onToggleChat?: () => void;
  onNewGame?: () => void;
  onResign?: () => void;
}

export function CarromSettingsTray({
  boardTheme,
  flipped,
  muted,
  isOnlineSession,
  canResign,
  chatOpen = false,
  unreadChat = 0,
  onChangeTheme,
  onToggleFlip,
  onToggleMute,
  onToggleChat,
  onNewGame,
  onResign,
}: CarromSettingsTrayProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const showUnreadBadge = isOnlineSession && !chatOpen && unreadChat > 0 && !open;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="carrom-settings-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Settings"
        title="Settings"
        onClick={() => setOpen((prev) => !prev)}
        className={`relative h-9 w-9 rounded-full border flex items-center justify-center shadow-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
          open
            ? 'bg-amber-400 border-amber-200 text-slate-950'
            : 'bg-[#083875]/92 hover:bg-[#0b4ca0] border-white/25 text-white'
        }`}
      >
        <Settings
          className={`w-4 h-4 transition-transform duration-200 ${open ? 'rotate-45' : ''}`}
        />
        {showUnreadBadge && (
          <span
            aria-label={`${unreadChat} unread messages`}
            className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 border border-white text-[10px] font-bold text-white flex items-center justify-center leading-none"
          >
            {unreadChat > 9 ? '9+' : unreadChat}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Carrom settings"
          data-testid="carrom-settings-tray"
          className="ui-menu-pop absolute top-11 right-0 z-40 w-[272px] max-w-[calc(100vw-20px)] rounded-2xl bg-[#052654]/98 border border-white/20 p-3 shadow-[0_14px_34px_rgba(3,14,34,0.75)] flex flex-col gap-2.5"
        >
          {/* Board theme selector */}
          <div className="rounded-xl bg-[#083875]/55 border border-white/10 p-2">
            <CarromThemePicker value={boardTheme} onChange={onChangeTheme} compact />
          </div>

          {/* Quick toggles & actions */}
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={flipped}
              data-testid="carrom-flip-btn"
              onClick={onToggleFlip}
              className={`w-full h-10 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                flipped
                  ? 'bg-amber-400/20 border-amber-300/65 text-amber-100'
                  : 'bg-[#083875]/75 hover:bg-[#0b4ca0]/90 border-white/15 text-white'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <FlipVertical2 className="w-4 h-4 shrink-0" />
                <span>Flip board</span>
              </span>
              <span
                className={`text-[11px] font-bold ${
                  flipped ? 'text-amber-300' : 'text-blue-200/70'
                }`}
              >
                {flipped ? 'On' : 'Off'}
              </span>
            </button>

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={!muted}
              data-testid="carrom-mute-btn"
              onClick={onToggleMute}
              className={`w-full h-10 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                muted
                  ? 'bg-[#083875]/60 hover:bg-[#0b4ca0]/85 border-white/15 text-blue-100'
                  : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/45 text-emerald-100'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                {muted ? (
                  <VolumeX className="w-4 h-4 text-amber-300 shrink-0" />
                ) : (
                  <Volume2 className="w-4 h-4 text-emerald-300 shrink-0" />
                )}
                <span>Sound</span>
              </span>
              <span
                className={`text-[11px] font-bold ${
                  muted ? 'text-amber-300' : 'text-emerald-300'
                }`}
              >
                {muted ? 'Muted' : 'On'}
              </span>
            </button>

            {isOnlineSession && onToggleChat && (
              <button
                type="button"
                role="menuitem"
                data-testid="carrom-chat-toggle-btn"
                onClick={() => {
                  onToggleChat();
                  setOpen(false);
                }}
                className={`w-full h-10 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                  chatOpen
                    ? 'bg-sky-400/20 border-sky-300/60 text-sky-100'
                    : 'bg-[#083875]/75 hover:bg-[#0b4ca0]/90 border-white/15 text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span>{chatOpen ? 'Hide chat' : 'Room chat'}</span>
                </span>
                {unreadChat > 0 && !chatOpen && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                    {unreadChat > 9 ? '9+' : unreadChat}
                  </span>
                )}
              </button>
            )}

            {isOnlineSession ? (
              canResign && onResign && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="carrom-resign-btn"
                  onClick={() => {
                    setOpen(false);
                    onResign();
                  }}
                  className="w-full h-10 px-3 rounded-xl bg-rose-950/80 hover:bg-rose-900 border border-rose-400/55 text-rose-100 text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Flag className="w-4 h-4 shrink-0 text-rose-300" />
                  <span>Resign match</span>
                </button>
              )
            ) : (
              onNewGame && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="carrom-new-game-btn"
                  onClick={() => {
                    setOpen(false);
                    onNewGame();
                  }}
                  className="w-full h-10 px-3 rounded-xl bg-[#083875]/75 hover:bg-[#0b4ca0]/90 border border-white/15 text-white text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>New game</span>
                </button>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}
