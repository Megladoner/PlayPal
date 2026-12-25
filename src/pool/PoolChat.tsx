import { Eye, MessageSquare, Send, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { POOL_CHAT_MAX_LENGTH, type PoolOnlineChatMessage } from './onlineProtocol';

interface PoolChatPanelProps {
  open: boolean;
  onClose: () => void;
  messages: PoolOnlineChatMessage[];
  onSend: (text: string) => boolean;
  showTeamDot?: boolean;
}

/**
 * Docked inline chat panel usable by both players and spectators.
 */
export function PoolChatPanel({
  open,
  onClose,
  messages,
  onSend,
  showTeamDot = true,
}: PoolChatPanelProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length, open]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim().slice(0, POOL_CHAT_MAX_LENGTH);
    if (!trimmed) return;
    if (onSend(trimmed)) {
      setDraft('');
    }
  };

  return (
    <section
      data-testid="pool-chat-panel"
      aria-label="Room chat"
      className="ui-panel-enter w-full rounded-2xl bg-[#052654]/95 border border-white/20 flex flex-col overflow-hidden min-w-0"
    >
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/10">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200/85">
          <MessageSquare className="w-3.5 h-3.5 text-amber-300" />
          <span>Chat</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="w-6 h-6 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div
        ref={listRef}
        className="h-[136px] overflow-y-auto px-2.5 py-2 flex flex-col gap-1.5"
      >
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-blue-200/55">
            No messages yet
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="ui-panel-enter text-xs leading-snug break-words min-w-0">
              <span className="inline-flex items-center gap-1 font-semibold text-amber-200 mr-1.5">
                {msg.fromSpectator || msg.senderTeam === null ? (
                  <Eye className="w-3 h-3 text-sky-300 shrink-0" aria-label="Spectator" />
                ) : showTeamDot ? (
                  <span
                    className={`inline-block w-2 h-2 rounded-full border shrink-0 ${
                      msg.senderTeam === 0
                        ? 'bg-amber-400 border-amber-200/80'
                        : 'bg-sky-400 border-sky-200/80'
                    }`}
                  />
                ) : null}
                <span>{msg.senderName}</span>
              </span>
              <span className="text-white/95">{msg.text}</span>
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-1.5 p-1.5 border-t border-white/10 bg-[#041d42]/90"
      >
        <input
          type="text"
          data-testid="pool-chat-input"
          value={draft}
          maxLength={POOL_CHAT_MAX_LENGTH}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message…"
          className="flex-1 min-w-0 h-8 rounded-lg bg-[#052654] border border-white/20 px-2.5 text-xs text-white placeholder:text-blue-200/45 focus:outline-none focus:ring-2 focus:ring-amber-300"
        />
        {draft.length >= 160 && (
          <span className="text-[10px] font-mono text-amber-200/80 tabular-nums shrink-0">
            {draft.length}/{POOL_CHAT_MAX_LENGTH}
          </span>
        )}
        <button
          type="submit"
          data-testid="pool-chat-send"
          disabled={!draft.trim()}
          aria-label="Send message"
          className="w-8 h-8 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 flex items-center justify-center shrink-0 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </section>
  );
}
