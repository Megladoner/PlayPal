import { Check, Copy, MessageSquare, Send, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FLAPPY_CHAT_MAX_LENGTH, type FlappyChatMessage } from './onlineProtocol';

interface FlappyChatDrawerProps {
  open: boolean;
  onClose: () => void;
  roomCode: string;
  connected: boolean;
  messages: FlappyChatMessage[];
  onSend: (text: string) => void;
  onCopyLink: () => Promise<boolean>;
}

export function FlappyChatDrawer({
  open,
  onClose,
  roomCode,
  connected,
  messages,
  onSend,
  onCopyLink,
}: FlappyChatDrawerProps) {
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number>(0);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, open]);

  useEffect(() => {
    return () => window.clearTimeout(copyTimerRef.current);
  }, []);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setDraft('');
  };

  const handleCopy = async () => {
    const ok = await onCopyLink();
    if (!ok) return;
    setCopied(true);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close chat backdrop"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/55 backdrop-blur-[1px] cursor-pointer"
      />

      {/* Slide-over drawer matching ChatDrawer.tsx */}
      <aside
        aria-label="Room chat"
        data-testid="flappy-chat-drawer"
        className="ui-drawer-right relative z-10 h-full w-full max-w-[340px] flex flex-col bg-[#082f63] border-l-2 border-amber-400/80 shadow-[-12px_0_32px_rgba(2,12,32,0.55)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/15">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="w-4 h-4 text-amber-300 shrink-0" />
            <h2 className="font-display font-semibold text-base text-white truncate">Room Chat</h2>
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

        {/* Room code strip */}
        <div className="px-4 py-2.5 bg-[#06244d] border-b border-white/10 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-blue-200/80">
              Room Code · {connected ? 'Live server' : 'Reconnecting'}
            </div>
            <div className="font-mono font-semibold text-sm text-amber-300 tracking-wider select-all">
              {roomCode}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              copied
                ? 'bg-emerald-400 text-slate-950'
                : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
            }`}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Link copied!' : 'Copy Link'}
          </button>
        </div>

        {/* Messages */}
        <div
          aria-live="polite"
          className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-2.5 select-text"
        >
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-blue-200/75 text-sm px-4">
              <MessageSquare className="w-8 h-8 mb-2 opacity-50" />
              <p>Say hello to everyone in the room.</p>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="rounded-xl bg-white/10 px-3 py-2">
                <div className="text-xs font-semibold text-amber-300 mb-0.5 truncate">
                  {msg.name}
                </div>
                <p className="text-sm text-blue-50 break-words">{msg.text}</p>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-white/10 flex items-center gap-2"
        >
          <label htmlFor="flappy-chat-input" className="sr-only">
            Type a chat message
          </label>
          <input
            id="flappy-chat-input"
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Say something…"
            maxLength={FLAPPY_CHAT_MAX_LENGTH}
            className="flex-1 min-w-0 h-10 rounded-xl bg-[#051e42] border border-white/20 px-3 text-sm text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300 select-text"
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
    </div>
  );
}
