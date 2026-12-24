import { Copy, Trophy } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FlappyRaceView } from './FlappyRaceView';
import { FlappyRoomClient, type FlappyRoomConfig } from './flappyRoomClient';
import { recordFlappyOnlineMatch } from './flappyStats';
import { pushGhostSample, type GhostMap } from './ghostBirds';
import {
  FLAPPY_CHAT_MAX_LENGTH,
  FLAPPY_MAPS,
  FLAPPY_MODES,
  FLAPPY_ROOM_CAPACITY,
  type FlappyRoomSnapshot,
} from './onlineProtocol';

export const panel = 'player-card-frame rounded-2xl p-4 flex flex-col gap-3';
export const primaryButton =
  'min-h-11 px-4 rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 font-display font-bold border border-emerald-200 shadow-md cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-default';
export const secondaryButton =
  'min-h-11 px-3 rounded-xl bg-[#0b4ca0] hover:bg-[#115fc2] text-white font-display font-semibold border border-amber-300/60 cursor-pointer inline-flex items-center justify-center gap-1.5';
const DOT = { yellow: 'bg-yellow-300', blue: 'bg-sky-400', red: 'bg-red-400' } as const;
const LOBBY_IDLE_MS = 30 * 60_000;

export function FlappyOnlineRoom({ config, onExit }: { config: FlappyRoomConfig; onExit: (notice?: string) => void }) {
  const [snapshot, setSnapshot] = useState<FlappyRoomSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState('');
  const clientRef = useRef<FlappyRoomClient | null>(null);
  const ghosts = useRef<GhostMap>(new Map());
  const exitRef = useRef(onExit);
  exitRef.current = onExit;

  useEffect(() => {
    let game = -1;
    const client = new FlappyRoomClient(config, {
      onState: (next) => {
        if (next.gameNumber !== game) {
          game = next.gameNumber;
          ghosts.current.clear();
        }
        setSnapshot(next);
      },
      onPreview: (from, preview) => pushGhostSample(ghosts.current, from, preview, performance.now()),
      onConnection: setConnected,
      onError: setError,
      onClosed: (reason) => exitRef.current(reason),
    });
    clientRef.current = client;
    client.connect();
    return () => client.disconnect();
  }, [config]);

  // An idle open tab keeps the server room awake, so let go after a while.
  useEffect(() => {
    if (snapshot?.status === 'playing') return;
    const timer = window.setTimeout(() => {
      clientRef.current?.leave();
      exitRef.current('You left the room after 30 quiet minutes.');
    }, LOBBY_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [snapshot]);

  useEffect(() => {
    if (snapshot?.status !== 'finished' || !snapshot.results || snapshot.isSpectator) return;
    const mine = snapshot.results.find((r) => r.id === snapshot.yourId);
    if (!mine) return;
    recordFlappyOnlineMatch({
      id: `room-${snapshot.roomCode}-${snapshot.gameNumber}-${snapshot.startedAt}`,
      score: mine.score,
      // A shared first place is a tie, not a win.
      won: mine.place === 1 && snapshot.results.filter((r) => r.place === 1).length === 1 && snapshot.results.length > 1,
    });
  }, [snapshot]);

  const leave = () => {
    clientRef.current?.leave();
    onExit();
  };

  const copyLink = async () => {
    const link = `${window.location.origin}/flappy?room=${config.roomCode}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError(link);
    }
  };

  const sendChat = (e: FormEvent) => {
    e.preventDefault();
    if (draft.trim()) clientRef.current?.send('chat', { text: draft });
    setDraft('');
  };

  const client = clientRef.current;
  const mode = FLAPPY_MODES.find((m) => m.id === snapshot?.mode);
  const results = snapshot?.results ?? [];
  const podium = [results[1], results[0], results[2]];

  return (
    <div className="h-dvh w-full ludo-arena-bg flex flex-col items-center gap-2 px-3 py-2 overflow-hidden select-none">
      <header className="w-full max-w-[540px] flex items-center justify-between gap-2 shrink-0">
        <button type="button" onClick={leave} className={secondaryButton}>Back to Hub</button>
        <span className="font-display text-sm font-semibold text-amber-300 text-right">
          {connected ? `Room ${config.roomCode}` : 'Connecting…'}
          {snapshot && <span className="block text-xs text-white">{mode?.label}{snapshot.isSpectator && ', spectating'}</span>}
        </span>
      </header>
      {error && (
        <p role="alert" onClick={() => setError('')} className="w-full max-w-[540px] rounded-lg bg-amber-200 px-3 py-1.5 text-xs font-semibold text-slate-900 break-all select-text">
          {error}
        </p>
      )}

      {snapshot?.status === 'playing' && client ? (
        <FlappyRaceView key={snapshot.gameNumber} snapshot={snapshot} client={client} ghosts={ghosts} />
      ) : snapshot ? (
        <main className="w-full max-w-[540px] flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 pb-3 text-white">
          {snapshot.status === 'finished' ? (
            <section className={panel}>
              <h2 className="font-display text-2xl font-bold text-amber-300 text-center">
                {results[1]?.place === 1 ? 'It’s a tie' : results[0]?.id === snapshot.yourId ? 'You win!' : `${results[0]?.name ?? 'Nobody'} wins`}
              </h2>
              <div className="flex items-end justify-center gap-2">
                {podium.map((r, i) =>
                  r ? (
                    <div key={r.id} className={`w-24 rounded-t-xl flex flex-col items-center justify-end pb-2 ${i === 1 ? 'h-32 bg-amber-400 text-slate-950' : i === 0 ? 'h-24 bg-slate-300 text-slate-950' : 'h-20 bg-orange-400 text-slate-950'}`}>
                      {i === 1 && <Trophy className="w-6 h-6" />}
                      <span className="max-w-[88px] truncate text-xs font-bold">{r.name}</span>
                      <span className="font-display text-xl font-bold">{r.score}</span>
                    </div>
                  ) : (
                    <div key={i} className="w-24" />
                  ),
                )}
              </div>
              <ol className="text-sm">
                {results.map((r) => (
                  <li key={r.id} className={`flex gap-2 py-1 border-b border-white/10 ${r.id === snapshot.yourId ? 'text-amber-300' : ''}`}>
                    <span className="w-6 tabular-nums">{r.place}.</span>
                    <span className="flex-1 truncate">{r.name}</span>
                    <span className="tabular-nums">{r.score} {r.score === 1 ? 'pipe' : 'pipes'}</span>
                    {snapshot.mode !== 'time_attack' && <span className="w-12 text-right tabular-nums">{(r.survivalMs / 1000).toFixed(1)}s</span>}
                  </li>
                ))}
              </ol>
              {snapshot.isHost ? (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className={primaryButton} onClick={() => client?.send('rematch')}>Rematch</button>
                  <button type="button" className={secondaryButton} onClick={() => client?.send('rematch', { toLobby: true })}>Change mode</button>
                </div>
              ) : (
                <p className="text-center text-xs text-blue-100">The host can start a rematch.</p>
              )}
            </section>
          ) : (
            <>
              <section className={panel}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-3xl font-bold tracking-widest select-text">{config.roomCode}</span>
                  <button type="button" onClick={copyLink} className={secondaryButton}>
                    <Copy className="w-4 h-4" />
                    {copied ? 'Link copied' : 'Copy link'}
                  </button>
                </div>
                <p className="text-xs text-blue-100">
                  {snapshot.players.length} of {FLAPPY_ROOM_CAPACITY[snapshot.kind]} birds
                  {snapshot.spectatorCount > 0 && `, ${snapshot.spectatorCount} watching`}
                </p>
                <ul className="grid grid-cols-2 gap-1.5 text-sm">
                  {snapshot.players.map((p) => (
                    <li key={p.id} className={`flex items-center gap-2 rounded-lg bg-[#052654] px-2 py-1.5 ${p.connected ? '' : 'opacity-50'}`}>
                      <span className={`w-2.5 h-2.5 rounded-full ${DOT[p.birdColor]}`} />
                      <span className="truncate">{p.name}{p.isHost && ' (host)'}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <section className={panel}>
                <div className="grid grid-cols-3 gap-1.5">
                  {FLAPPY_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={snapshot.mode === m.id}
                      disabled={!snapshot.isHost}
                      onClick={() => client?.send('mode', { mode: m.id })}
                      className={`min-h-11 rounded-lg text-xs font-semibold cursor-pointer disabled:cursor-default ${snapshot.mode === m.id ? 'bg-amber-400 text-slate-950' : 'bg-[#052654] text-blue-100'}`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-blue-100">{mode?.description}</p>
                <label className="flex items-center justify-between gap-2 text-sm font-semibold">
                  Sky
                  <select
                    value={snapshot.map}
                    disabled={!snapshot.isHost}
                    onChange={(e) => client?.send('map', { map: e.target.value })}
                    className="h-10 rounded-lg bg-[#052654] px-2 text-white"
                  >
                    {FLAPPY_MAPS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                </label>
                {snapshot.isHost ? (
                  <button type="button" className={primaryButton} disabled={snapshot.players.filter((p) => p.connected).length < 2} onClick={() => client?.send('start')}>
                    Start Match
                  </button>
                ) : (
                  <p className="text-center text-xs text-blue-100">Waiting for the host to start.</p>
                )}
              </section>
            </>
          )}
          <section className={panel}>
            <ul aria-live="polite" className="max-h-28 overflow-y-auto text-sm select-text">
              {snapshot.chat.length === 0 && <li className="text-blue-200">Say hello to the room.</li>}
              {snapshot.chat.map((c) => (
                <li key={c.id} className="break-words"><span className="font-semibold text-amber-300">{c.name}:</span> {c.text}</li>
              ))}
            </ul>
            <form onSubmit={sendChat} className="flex gap-2">
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={FLAPPY_CHAT_MAX_LENGTH}
                aria-label="Chat message"
                placeholder="Message"
                className="flex-1 min-w-0 h-11 rounded-xl bg-[#052654] px-3 text-white select-text"
              />
              <button type="submit" className={secondaryButton}>Send</button>
            </form>
          </section>
        </main>
      ) : null}
    </div>
  );
}
