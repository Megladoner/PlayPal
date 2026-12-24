import {
  getFlappyWsBaseUrl,
  type FlappyBirdPreview,
  type FlappyRoomKind,
  type FlappyRoomSnapshot,
} from './onlineProtocol';

export interface FlappyRoomConfig {
  mode: 'create' | 'join';
  roomCode: string;
  kind: FlappyRoomKind;
  name: string;
  avatarId?: string;
  birdColor: string;
}

export interface FlappyRoomCallbacks {
  onState: (snapshot: FlappyRoomSnapshot) => void;
  onPreview: (from: string, preview: FlappyBirdPreview) => void;
  onConnection: (connected: boolean) => void;
  onError: (message: string) => void;
  /** The session is over and will not reconnect. */
  onClosed: (reason: string, code?: string) => void;
}

const FATAL = new Set(['room_not_found', 'room_full', 'code_taken', 'bad_token']);

function seatToken(roomCode: string): string {
  const key = `playpal.flappy.seat.${roomCode}`;
  try {
    const saved = sessionStorage.getItem(key);
    if (saved) return saved;
  } catch {
    // Storage blocked: the seat simply will not survive a reload
  }
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    sessionStorage.setItem(key, token);
  } catch {
    // ignore
  }
  return token;
}

export class FlappyRoomClient {
  private ws: WebSocket | null = null;
  private pingTimer = 0;
  private pingTimeouts: number[] = [];
  private retryTimer = 0;
  private attempts = 0;
  private joined = false;
  private done = false;
  private clockOffset = 0;
  private bestRtt = Infinity;

  constructor(
    private readonly config: FlappyRoomConfig,
    private readonly callbacks: FlappyRoomCallbacks,
  ) {}

  /** Server time estimate, so every device counts down and ticks together. */
  now = (): number => Date.now() + this.clockOffset;

  connect(): void {
    this.done = false;
    const ws = new WebSocket(`${getFlappyWsBaseUrl()}/ws?room=${this.config.roomCode}`);
    this.ws = ws;
    ws.onopen = () => {
      const { mode, kind, name, avatarId, birdColor, roomCode } = this.config;
      this.raw({
        type: mode === 'create' && !this.joined ? 'create' : 'join',
        kind,
        name,
        avatarId,
        birdColor,
        token: seatToken(roomCode),
      });
      this.bestRtt = Infinity;
      this.ping();
      this.clearPingTimers();
      this.pingTimeouts = [
        window.setTimeout(() => this.ping(), 400),
        window.setTimeout(() => this.ping(), 900),
      ];
      this.pingTimer = window.setInterval(() => this.ping(), 25_000);
    };
    ws.onmessage = (event) => this.receive(String(event.data));
    ws.onclose = (event) => {
      this.clearPingTimers();
      if (this.done || this.ws !== ws) return;
      this.callbacks.onConnection(false);
      if (event.code === 4001) return this.end('This seat was opened in another tab.');
      this.attempts += 1;
      // Stay within the server's 90 s seat hold.
      if (this.attempts > (this.joined ? 14 : 3)) return this.end('Could not reach the room server.');
      this.retryTimer = window.setTimeout(() => this.connect(), Math.min(8_000, 700 * 1.5 ** this.attempts));
    };
  }

  private ping(): void {
    this.raw({ type: 'ping', sentAt: Date.now() });
  }

  private receive(data: string): void {
    let msg: any;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg.type === 'bird_preview') {
      this.callbacks.onPreview(msg.from, msg.preview);
    } else if (msg.type === 'state') {
      if (this.bestRtt === Infinity) this.clockOffset = msg.state.serverNow - Date.now();
      this.joined = true;
      this.attempts = 0;
      this.callbacks.onConnection(true);
      this.callbacks.onState({
        ...msg.state,
        spectators: Array.isArray(msg.state.spectators) ? msg.state.spectators : [],
        rematchReadyIds: Array.isArray(msg.state.rematchReadyIds) ? msg.state.rematchReadyIds : [],
      });
    } else if (msg.type === 'pong') {
      const rtt = Date.now() - msg.sentAt;
      if (rtt >= 0 && rtt < this.bestRtt) {
        this.bestRtt = rtt;
        this.clockOffset = msg.serverNow + rtt / 2 - Date.now();
      }
    } else if (msg.type === 'error') {
      if (FATAL.has(msg.code)) this.end(msg.message, msg.code);
      else this.callbacks.onError(msg.message);
    } else if (msg.type === 'room_closed') {
      this.end(msg.message, 'room_closed');
    }
  }

  private raw(payload: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }

  send(type: 'start' | 'mode' | 'map' | 'swap_spectator' | 'rematch' | 'die' | 'chat' | 'bird_preview', data: object = {}): void {
    this.raw({ ...data, type });
  }

  private end(reason: string, code?: string): void {
    this.disconnect();
    this.callbacks.onClosed(reason, code);
  }

  private clearPingTimers(): void {
    window.clearInterval(this.pingTimer);
    for (const id of this.pingTimeouts) window.clearTimeout(id);
    this.pingTimeouts = [];
  }

  /** Drop the socket but keep the seat (reload, navigation). */
  disconnect(): void {
    this.done = true;
    this.clearPingTimers();
    window.clearTimeout(this.retryTimer);
    this.ws?.close(1000);
  }

  leave(): void {
    this.raw({ type: 'leave' });
    this.disconnect();
  }
}
