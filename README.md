# PlayPal

A mobile-first, casual multiplayer games arcade built with **React**, **TypeScript**, **Vite**, **Tailwind CSS**, and **Cloudflare Workers + Durable Objects**.

Play solo against AI, pass-and-play locally on one device, or share a room link to jump straight into real-time online matches with chat and spectator support.

**Live App:** https://playpal-ludo.nigakola69.workers.dev/

---

## Games

| Game | Route | Local | Vs AI | Online | Highlights |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Ludo** | `/ludo` | Yes | Yes | Yes | Classic board play with real-time online rooms |
| **Chess** | `/chess` | Yes | Stockfish | Yes | Stockfish `19.0.2` WASM engine (`chess.js` + `react-chessboard`) |
| **Carrom** | `/carrom` | Yes | Yes | Yes | Classic & Tower mode mechanics, physics, and online rooms |
| **Flappy Bird** | `/flappy` | Yes | — | Yes | Online multiplayer races with mutual rematch |
| **8 Ball Pool** | `/pool` | Yes | 4 tiers | `1v1` / `2v1` / `2v2` | Custom themes (`Forest`, `Royal`, `Classic`), shot-by-shot replays, host-managed seats, max 5 spectators |
| **Sling Puck** | `/slingpuck` | Multi-touch | 4 tiers | `1v1` | Simultaneous real-time physics, 60 Hz authoritative DO simulation, elastic band mechanics, max 5 spectators |

---

## Key Features

- **Real-time online multiplayer** powered by dedicated Cloudflare Durable Object rooms with WebSocket sync, room chat, join notifications, dead-room redirect, new-user profile gate, and mutual rematch.
- **Per-game Stats Hubs** — every game hub tracks its own lifetime W/L record, streaks, and recent matches (with Pool supporting `Vs AI`, `Online`, and `Local` tabs plus compact deterministic **shot-by-shot replays**).
- **Profile & Cloud Sync** — create a player profile with avatar and sync progress across devices via `playpal-sync`.
- **Site-wide Theme Music** — loops seamlessly in menus, hubs, and online lobbies, smoothly fades out when a match starts, and fades back in afterward, with independent volume/mute controls in Profile.
- **Mobile-first design** — responsive portrait layouts, touch-friendly controls, installable web manifest, and synthesized Web Audio SFX.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, `lucide-react`
- **Chess Engine:** `chess.js`, `react-chessboard`, Stockfish `19.0.2` (lite single-threaded WASM)
- **Backend & Hosting:** Cloudflare Workers + Durable Objects (WebSockets)
- **Testing:** `tsx` + Node test runner

---

## Project Structure

```text
.
├── cloudflare/          # Cloudflare Workers & Wrangler configs for online rooms + sync
├── public/              # Static assets, PWA icons, manifest, audio, headers
├── scripts/             # Build helpers (e.g., copying Stockfish WASM assets)
├── src/
│   ├── audio/           # Site-wide theme music manager & suppression hooks
│   ├── carrom/          # Carrom & Tower mode game engine, UI, AI, online client
│   ├── chess/           # Chess game UI, Stockfish worker, online client
│   ├── components/      # Shared UI (LandingPage, modals, layout)
│   ├── flappy/          # Flappy Bird solo & online race
│   ├── game/            # Ludo game logic & shared presets
│   ├── multiplayer/     # Shared online multiplayer helpers
│   ├── pool/            # 8 Ball Pool physics, rules, AI, stats, replays, online rooms
│   ├── profile/         # Player profile modal & storage
│   ├── slingpuck/       # Sling Puck physics, AI, stats, multi-touch UI, online rooms
│   └── sync/            # Cross-device backup merge & sync client
└── tests/               # Worker & backend integration tests
```

---

## Local Development

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in your Worker WebSocket/HTTP URLs:

```env
VITE_WS_URL=wss://playpal-rooms.nigakola69.workers.dev
VITE_CHESS_WS_URL=wss://playpal-chess-rooms.nigakola69.workers.dev
VITE_CARROM_WS_URL=wss://playpal-carrom-rooms.nigakola69.workers.dev
VITE_FLAPPY_WS_URL=wss://playpal-flappy-rooms.nigakola69.workers.dev
VITE_POOL_WS_URL=wss://playpal-pool-rooms.nigakola69.workers.dev
VITE_SLINGPUCK_WS_URL=wss://playpal-slingpuck-rooms.nigakola69.workers.dev
VITE_SYNC_URL=https://playpal-sync.nigakola69.workers.dev
```

*(You can still play local and Vs AI modes without configuring online Worker URLs.)*

### 3. Run locally

```bash
npm run dev
```

### 4. Type-check & build

```bash
npm run lint
npm run build
```

---

## Cloudflare Workers

| Worker | Config | Purpose |
| :--- | :--- | :--- |
| `playpal-ludo` | `wrangler.jsonc` | Static frontend hosting |
| `playpal-rooms` | — | Ludo online multiplayer rooms |
| `playpal-chess-rooms` | `cloudflare/chess-wrangler.jsonc` | Chess online rooms |
| `playpal-carrom-rooms` | `cloudflare/carrom-wrangler.jsonc` | Carrom online rooms |
| `playpal-flappy-rooms` | `cloudflare/flappy-wrangler.jsonc` | Flappy Bird online races |
| `playpal-pool-rooms` | `cloudflare/pool-wrangler.jsonc` | 8 Ball Pool online rooms (`1v1`, `2v1`, `2v2`) |
| `playpal-slingpuck-rooms` | `cloudflare/slingpuck-wrangler.jsonc` | Sling Puck real-time `1v1` online rooms |
| `playpal-sync` | `cloudflare/sync-wrangler.jsonc` | Cross-device profile & stats sync |

---

## License

PlayPal's original source code and assets are licensed under the [MIT License](LICENSE).

### Excluded Third-Party Assets & Dependencies
- **`public/audio/theme.m4a`** is a third-party background audio asset and is **not** covered by the MIT License. All rights remain with its respective copyright holder.
- **Stockfish** (`stockfish` / bundled WASM chess engine assets) is licensed separately under the **GNU General Public License v3.0 (GPL-3.0)**.
- Other third-party npm packages and dependencies remain governed by their respective licenses.
