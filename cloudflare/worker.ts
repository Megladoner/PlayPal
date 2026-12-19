/**
 * Optional Cloudflare Worker + Durable Object WebSocket relay for global online rooms.
 * Deploy separately if you want cross-device/internet rooms beyond same-browser BroadcastChannel sync:
 *   1. Configure a Durable Object binding named `GAME_ROOMS` in your worker wrangler.jsonc.
 *   2. Deploy with `wrangler deploy`.
 *   3. Set `VITE_WS_URL=wss://<your-worker>.workers.dev` in Cloudflare Pages environment variables.
 */

export interface Env {
  GAME_ROOMS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
}

export class GameRoom {
  private sessions = new Set<WebSocket>();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/status')) {
      return Response.json(
        { exists: this.sessions.size > 0, players: this.sessions.size },
        {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store',
          },
        },
      );
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    this.sessions.add(server);

    server.addEventListener('message', (event) => {
      const payload = typeof event.data === 'string' ? event.data : '';
      if (!payload) return;
      for (const peer of this.sessions) {
        if (peer !== server && peer.readyState === WebSocket.READY_STATE_OPEN) {
          peer.send(payload);
        }
      }
    });

    const cleanup = () => {
      this.sessions.delete(server);
    };

    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/rooms\/([A-Za-z0-9_-]{4,12})(?:\/status)?$/);
    if (match) {
      const roomCode = match[1].toUpperCase();
      const id = env.GAME_ROOMS.idFromName(roomCode);
      return env.GAME_ROOMS.get(id).fetch(request);
    }

    if (url.pathname === '/health') {
      return Response.json({ ok: true, service: 'playpal-rooms' });
    }

    return new Response('Not Found', { status: 404 });
  },
};
