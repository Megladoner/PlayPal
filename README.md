# PlayPal — Casual Games Arcade

Play **Ludo**, **Chess**, **Flappy Bird**, **Carrom**, **8 Ball Pool**, and **Sling Puck** right in the browser with smooth canvas/3D physics, Web Audio sound effects, local pass-and-play, Vs Computer opponents, real-time online rooms with chat & spectators, and optional cross-device cloud sync.

Built with **React 19**, **Vite 8**, **TypeScript**, and **Tailwind CSS v4**.

---

## Games

| Game | Route | Modes | Highlights |
| --- | --- | --- | --- |
| **Classic Ludo** | `/ludo` | Local · Vs Computer · Room | 2–4 players, Easy / Medium / Hard AI, 3D tumbling dice, live chat, lifetime stats |
| **Chess** | `/chess` | Local · Vs Computer · Room | Offline Stockfish 19.0.2 WASM AI (no external download), face-to-face mode, game review, board themes, lifetime stats, 2 players + up to 3 spectators |
| **Flappy Bird** | `/flappy` | Practice · 1v1 Duel · Bird Royale | Offline-first arcade runner, 6 online modes (Standard, Last Bird, Time Attack, Squeeze, Turbo, Surprise), 7 maps, Bird Royale (up to 20 birds), run replays & lifetime stats |
| **Carrom** | `/carrom` | Local · Vs Computer · Room | **Classic** & **Tower** modes (19-coin center stack with Queen in the middle, W=10 / B=5 / Q=50, dual W+B cover, –10 pt foul return choices & 3D coin toss tie-breakers), striker dragbar + direct baseline dragging, Rookie / Casual / Club / Master AI, Classic / Royal / Forest themes, 2 players + up to 3 spectators |
| **8 Ball Pool** | `/pool` | Local · Vs Computer · Room | Full-featured 8-ball physics, Rookie / Casual / Club / Master AI, Forest / Royal / Classic themes, 1v1 / 2v1 / 2v2 online rooms + up to 5 spectators, match replays & lifetime stats |
| **Sling Puck** | `/slingpuck` | Local · Vs Computer · Online 1v1 | Simultaneous rapid-fire sling physics, Rookie / Casual / Club / Master AI, Classic / Royal / Forest themes, authoritative 60 Hz / 30 Hz-sync real-time 1v1 rooms + up to 5 spectators, mirrored player perspective |

### Shared Platform Features
- **Profiles & Avatars**: Local player profile with custom avatar support, lifetime stats per game, and automatic merging when syncing across devices.
- **Resilient Online UX**: Non-layout-shifting floating `Reconnecting…` indicator, 90-second disconnect grace timers, live spectator support, in-room chat with unread badges, synchronized countdowns, and mutual rematches.
- **Offline / Same-Browser Fallback**: When multiplayer Worker URLs are unset, rooms for Ludo, Carrom, Pool, and Sling Puck fall back to `BroadcastChannel` across tabs in the same browser.
- **Error Recovery & Cache Safety**: React ErrorBoundary, chunk-preload recovery, one-time stylesheet retry, and Cloudflare cache headers (`no-cache, no-store, must-revalidate` on HTML routes; `public, max-age=0, must-revalidate` on `/assets/*`).

---

## Local Development

```bash
npm install
npm run dev
```

The dev server starts on port `3000`. Both `predev` and `prebuild` automatically copy the single-threaded Stockfish WebAssembly engine and license files from `node_modules/stockfish` into `public/stockfish/`.

---

## Typecheck, Build & Tests

```bash
npm run lint
npm run build
```

Run the full unit & Worker test suite:

```bash
npx tsx --test \
  src/carrom/carromAI.test.ts \
  src/carrom/carromPhysics.test.ts \
  src/carrom/carromStats.test.ts \
  src/flappy/flappyEngine.test.ts \
  src/flappy/flappyPhase2.test.ts \
  src/flappy/flappyRoomEngine.test.ts \
  src/flappy/flappyStats.test.ts \
  src/game/ludoEngine.test.ts \
  src/multiplayer/roomState.test.ts \
  src/pool/poolAI.test.ts \
  src/pool/poolPhysics.test.ts \
  src/pool/poolRoomEngine.test.ts \
  src/pool/poolRules.test.ts \
  src/pool/poolStats.test.ts \
  src/profile/profileStore.test.ts \
  src/slingpuck/slingPuckAI.test.ts \
  src/slingpuck/slingPuckPhysics.test.ts \
  src/slingpuck/slingPuckRoomEngine.test.ts \
  src/slingpuck/slingPuckStats.test.ts \
  src/sync/mergeBackup.test.ts \
  tests/carrom-worker.test.ts \
  tests/chess-stats.test.ts \
  tests/chess-worker.test.ts \
  tests/flappy-worker.test.ts \
  tests/ludo-worker.test.ts \
  tests/pool-worker.test.ts \
  tests/slingpuck-worker.test.ts \
  tests/sync-client.test.ts \
  tests/sync-worker.test.ts
```

---

## Deploy Frontend to Cloudflare Workers

`wrangler.jsonc` configures **Cloudflare Workers Static Assets** (`assets.directory: "./dist"` with `not_found_handling: "single-page-application"`).

### Option A: Wrangler CLI

```bash
npm run build
npx wrangler deploy
```

### Option B: Workers Builds (Git Integration)

1. Push the repository to GitHub.
2. In the **Cloudflare Dashboard**, go to **Workers & Pages** → **Create** → **Workers** → **Connect to Git**.
3. Configure:
   - **Build command**: `npm run build`
   - **Deploy command**: `npx wrangler deploy`
4. Set any desired `VITE_*` environment variables (see below) in the build environment before deploying.

`public/_headers` handles security headers and safe cache revalidation, and `wrangler.jsonc` serves SPA routes (`/ludo`, `/chess`, `/flappy`, `/carrom`, `/pool`, `/slingpuck`, and `?room=CODE` invite links).

---

## Optional Backend Workers (Cloudflare Durable Objects & D1)

The frontend runs standalone without any backend. To enable internet-wide real-time multiplayer rooms and cross-device profile/stats sync, deploy the corresponding Workers under `cloudflare/`:

| Service | Worker Entry | Wrangler Config | Binding | Class / Resource | Frontend Env Var |
| --- | --- | --- | --- | --- | --- |
| Ludo Rooms | `cloudflare/worker.ts` | — | `GAME_ROOMS` | `GameRoom` (DO) | `VITE_WS_URL` |
| Chess Rooms | `cloudflare/chess-worker.ts` | `cloudflare/chess-wrangler.jsonc` | `CHESS_ROOMS` | `ChessRoom` (DO) | `VITE_CHESS_WS_URL` |
| Flappy Rooms | `cloudflare/flappy-worker.ts` | `cloudflare/flappy-wrangler.jsonc` | `FLAPPY_ROOMS` | `FlappyRoom` (DO) | `VITE_FLAPPY_WS_URL` |
| Carrom Rooms | `cloudflare/carrom-worker.ts` | `cloudflare/carrom-wrangler.jsonc` | `CARROM_ROOMS` | `CarromRoom` (DO) | `VITE_CARROM_WS_URL` |
| 8 Ball Pool Rooms | `cloudflare/pool-worker.ts` | `cloudflare/pool-wrangler.jsonc` | `POOL_ROOMS` | `PoolRoom` (DO) | `VITE_POOL_WS_URL` |
| Sling Puck Rooms | `cloudflare/slingpuck-worker.ts` | `cloudflare/slingpuck-wrangler.jsonc` | `SLINGPUCK_ROOMS` | `SlingPuckRoom` (DO) | `VITE_SLINGPUCK_WS_URL` |
| Cloud Sync | `cloudflare/sync-worker.ts` | `cloudflare/sync-wrangler.jsonc` | `DB` | `playpal-db` (D1) | `VITE_SYNC_URL` |

### Example Deployments

```bash
npx wrangler deploy -c cloudflare/chess-wrangler.jsonc
npx wrangler deploy -c cloudflare/flappy-wrangler.jsonc
npx wrangler deploy -c cloudflare/carrom-wrangler.jsonc
npx wrangler deploy -c cloudflare/pool-wrangler.jsonc
npx wrangler deploy -c cloudflare/slingpuck-wrangler.jsonc
npx wrangler deploy -c cloudflare/sync-wrangler.jsonc
```

Set the matching `VITE_*_WS_URL=wss://<worker>.workers.dev` (and `VITE_SYNC_URL=https://<sync-worker>.workers.dev`) values before running `npm run build` and `npx wrangler deploy`.

For local Worker testing, run `npx wrangler dev -c cloudflare/<game>-wrangler.jsonc` and point the matching env var at `ws://localhost:8787` (or `http://localhost:8787` for sync).

---

## Project Structure

```text
src/
  App.tsx          # Arcade home, routing & Classic Ludo
  audio/           # Web Audio sound effects & background theme music
  carrom/          # Carrom physics, AI, Tower mode, striker dragbar & online room
  chess/           # Chess board, Stockfish worker, review, themes & online room
  components/      # Shared UI (TitleHub, ErrorBoundary, ReconnectingBanner, SlidingPill, etc.)
  flappy/          # Flappy Bird engine, replays, 1v1 Duel & Bird Royale
  game/            # Ludo engine, presets & geometry
  multiplayer/     # Ludo room transport & state helpers
  pool/            # 8 Ball Pool physics, AI, rules, replays & online room
  profile/         # Local player profile & lifetime stats store
  slingpuck/       # Sling Puck physics, AI, themes & 60 Hz online 1v1 room
  sync/            # Cross-device profile/stats backup merging & sync client
cloudflare/        # Durable Object room Workers & D1 cloud sync Worker
scripts/           # Stockfish WASM copy script (predev / prebuild)
tests/             # Worker & integration test suites
public/            # Icons, manifest, _headers & copied Stockfish assets
```

---

## Credits & Licenses

Chess AI is powered by [Stockfish](https://stockfishchess.org/) via [stockfish.js](https://github.com/nmrugg/stockfish.js) (`stockfish` 19.0.2, lite single-threaded WebAssembly build), licensed under the **GPL-3.0** license. The `predev` and `prebuild` scripts copy the engine files and license (`Copying.txt`) from `node_modules/stockfish` into `public/stockfish/`.
