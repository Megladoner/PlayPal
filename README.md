# PlayPal — Casual Games Arcade

Play **Ludo**, **Chess**, **Flappy Bird**, and **Carrom** in the browser with crisp animations, Web Audio sound effects, local pass-and-play, AI opponents, and optional real-time online rooms. Built with React 19, Vite, and Tailwind CSS v4.

## Included Games

- **Ludo** — 2–4 players, smart AI (Easy / Medium / Hard), local pass-and-play, 3D tumbling dice, and real-time online rooms with chat.
- **Chess** — Local (with optional face-to-face mode), offline Stockfish AI (no extra download), game review, board themes, lifetime stats & saved games, and real-time online rooms (2 players + up to 3 spectators).
- **Flappy Bird** — Offline-first classic arcade runner with crisp canvas physics, local high scores, lifetime stats, and saved run replays.
- **Carrom** — Local pass-and-play, 3-stage Vs Computer AI (Rookie / Casual / Club / Master), Classic / Royal / Forest board themes, lifetime stats, and real-time online rooms (2 players + up to 3 spectators).

## Local Development

```bash
npm install
npm run dev
```

`predev` and `prebuild` automatically copy the single-threaded Stockfish WebAssembly engine and license files from `node_modules/stockfish` into `public/stockfish/`.

## Typecheck, Build & Unit Tests

```bash
npm run lint
npm run build
npx tsx --test \
  src/carrom/carromAI.test.ts \
  src/carrom/carromPhysics.test.ts \
  src/carrom/carromStats.test.ts \
  src/flappy/flappyEngine.test.ts \
  src/flappy/flappyStats.test.ts \
  src/game/ludoEngine.test.ts \
  src/multiplayer/roomState.test.ts \
  src/profile/profileStore.test.ts \
  tests/carrom-worker.test.ts \
  tests/chess-stats.test.ts \
  tests/chess-worker.test.ts
```

## Deploy to Cloudflare Workers

`wrangler.jsonc` is configured for **Cloudflare Workers Static Assets** (`assets.directory: "./dist"` with `not_found_handling: "single-page-application"`).

### Option A: Deploy with Wrangler CLI

```bash
npm run build
npx wrangler deploy
```

### Option B: Connect Git via Workers Builds

1. Push this repository to GitHub.
2. In the **Cloudflare Dashboard**, go to **Workers & Pages** → **Create** → **Workers** → **Connect to Git**.
3. Configure:
   - **Build command**: `npm run build`
   - **Deploy command**: `npx wrangler deploy`
4. Deploy. `public/_headers` and `wrangler.jsonc` handle asset caching and SPA routing (`/chess`, `/flappy`, `/carrom`, `?room=CODE`).

## Optional: Online Rooms via Cloudflare Durable Objects

The frontend works standalone (and Ludo rooms sync across tabs on the same device via `BroadcastChannel`). To enable internet-wide real-time rooms, deploy the three Durable Object workers under `cloudflare/`:

| Game | Worker Entry | Config | Durable Object Binding | Class | Env Var |
| --- | --- | --- | --- | --- | --- |
| Ludo | `cloudflare/worker.ts` | — | `GAME_ROOMS` | `GameRoom` | `VITE_WS_URL` |
| Chess | `cloudflare/chess-worker.ts` | `cloudflare/chess-wrangler.jsonc` | `CHESS_ROOMS` | `ChessRoom` | `VITE_CHESS_WS_URL` |
| Carrom | `cloudflare/carrom-worker.ts` | `cloudflare/carrom-wrangler.jsonc` | `CARROM_ROOMS` | `CarromRoom` | `VITE_CARROM_WS_URL` |

Example deployments:

```bash
npx wrangler deploy -c cloudflare/chess-wrangler.jsonc
npx wrangler deploy -c cloudflare/carrom-wrangler.jsonc
```

Set the corresponding `VITE_*_WS_URL=wss://<your-worker>.workers.dev` environment variables before running `npm run build` and `npx wrangler deploy`.

## Credits & Licenses

Chess AI is powered by [Stockfish](https://stockfishchess.org/) via [stockfish.js](https://github.com/nmrugg/stockfish.js) (`stockfish` 19.0.2, lite single-threaded WebAssembly build), licensed under the **GPL-3.0** license. The `predev` and `prebuild` scripts copy the engine files and license (`Copying.txt`) from `node_modules/stockfish` into `public/stockfish/`.

## Optional: Flappy Bird Online Rooms

1 vs 1 and Bird Royale (up to 20 birds) with 6 modes. Deploy the room Worker, then build the site with its URL:

```bash
npx wrangler deploy --config cloudflare/flappy-wrangler.jsonc
# .env
VITE_FLAPPY_WS_URL=wss://playpal-flappy-rooms.<your-subdomain>.workers.dev
```

Leave `VITE_FLAPPY_WS_URL` empty to ship Practice only. For local testing, run `npx wrangler dev --config cloudflare/flappy-wrangler.jsonc` and use `ws://localhost:8787`.
