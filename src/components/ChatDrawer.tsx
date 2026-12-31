import { Check, Copy, MessageSquare, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { COLOR_THEME } from '../game/boardGeometry';
import { QUICK_REACTIONS } from '../game/presets';
import type { ChatMessage } from '../game/types';
import { buildInviteUrl, type TransportMode } from '../multiplayer/roomTransport';

interface ChatDrawerProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  onSendMessage: (text: string, isReaction?: boolean) => void;
  roomCode: string | null;
  transportMode: TransportMode;
}

export function ChatDrawer({
  open,
  onClose,
  messages,
  onSendMessage,
  roomCode,
  transportMode,
}: ChatDrawerProps) {
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, open]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendMessage(trimmed, false);
    setDraft('');
  };

  const handleCopyInvite = async () => {
    if (!roomCode) return;
    const url = buildInviteUrl(roomCode);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <aside
      aria-label="Room chat"
      data-testid="chat-drawer"
      className="ui-drawer-right fixed inset-y-0 right-0 z-[60] w-full max-w-[340px] flex flex-col bg-[#082f63] border-l-2 border-amber-400/80 shadow-[-12px_0_32px_rgba(2,12,32,0.55)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/15">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-amber-300 shrink-0" />
          <h2 className="font-display font-semibold text-base text-white truncate">Match Chat</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="w-9 h-9 rounded-lg flex items-center justify-center text-blue-100 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Room code share strip when inside a room */}
      {roomCode && (
        <div className="px-4 py-2.5 bg-[#06244d] border-b border-white/10 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-blue-200/80">
              Room Code · {transportMode === 'websocket' ? 'Live server' : 'Same-browser sync'}
            </div>
            <div className="font-mono font-semibold text-sm text-amber-300 tracking-wider">
              {roomCode}
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyInvite}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-semibold text-xs hover:bg-amber-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Invite'}
          </button>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-blue-200/75 text-sm px-4">
            <MessageSquare className="w-8 h-8 mb-2 opacity-50" />
            <p>Send a message or tap a quick reaction below to chat with players.</p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.senderColor === 'system') {
              return (
                <div key={msg.id} className="text-center text-xs text-blue-200/80 py-1">
                  {msg.text}
                </div>
              );
            }
            const theme = COLOR_THEME[msg.senderColor];
            return (
              <div key={msg.id} className="rounded-xl bg-white/10 px-3 py-2">
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: theme.primary }}
                    />
                    {msg.senderName}
                  </span>
                  <span className="text-[10px] text-blue-200/60 tabular-nums">
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className={`text-sm text-blue-50 break-words ${msg.isReaction ? 'font-semibold text-amber-200' : ''}`}>
                  {msg.text}
                </p>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Quick reaction strip */}
      <div className="px-3 pt-2 pb-1 border-t border-white/10 flex flex-wrap gap-1.5">
        {QUICK_REACTIONS.map((phrase) => (
          <button
            key={phrase}
            type="button"
            onClick={() => onSendMessage(phrase, true)}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-blue-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {phrase}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form onSubmit={handleSubmit} className="p-3 border-t border-white/10 flex items-center gap-2">
        <label htmlFor="chat-input" className="sr-only">
          Type a chat message
        </label>
        <input
          id="chat-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Say something..."
          maxLength={140}
          className="flex-1 min-w-0 h-10 rounded-xl bg-[#051e42] border border-white/20 px-3 text-sm text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300"
        />
        <button
          type="submit"
          aria-label="Send message"
          className="h-10 w-10 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </aside>
  );
}
