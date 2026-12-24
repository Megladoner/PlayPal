# PlayPal — agent notes

React 19 + Vite + TypeScript front end, with Cloudflare Workers for the online
game modes and for account sync.

## Commands

| What | Command |
|---|---|
| Install | `bun install --frozen-lockfile` |
| Tests | `bun test` |
| Typecheck | `bun run lint` (this is `tsc --noEmit`) |
| Production build | `bun run build` |
| Dev server | `bun run dev` (port 3000) |

**Use Bun, not Node, for the test runner.** The repo ships `bun.lock` and has no
`test` script in `package.json`, but every test file imports `node:test` and
`node:assert/strict`. Plain `node --test` fails with `ERR_MODULE_NOT_FOUND`
on extensionless imports such as `./flappyEngine`, because the repo resolves
modules the bundler way (`moduleResolution: "bundler"`). That failure exists on
a clean `main` and is **not** a regression.

## Rules for changing code

1. Never push without running `bun test`, `bun run lint` and `bun run build`.
   All three must pass. Report the real numbers, do not assume them.
2. Work on a branch: `git checkout -b feature/<name>` from an up-to-date `main`.
   Never force-push `main`.
3. Open a PR with `gh pr create`, then merge with `gh pr merge --squash`.
4. Commit messages: Conventional Commits (`feat(...)`, `fix(...)`, `chore(...)`,
   `test(...)`, `docs(...)`). Subject under 72 characters, imperative mood, no
   trailing period. The body explains **why**, not what — lead with the
   user-visible change, then the implementation detail.
5. After pushing, read the remote back (`gh pr view`, `gh api repos/:owner/:repo/contents/<path>`)
   to confirm the right content landed. A successful push call is not proof.
6. `bun install` blocks the stockfish postinstall. That is expected and the
   build still works.

## Layout

- `src/App.tsx` — routing, query-string defaults, app shell
- `src/game/`, `src/carrom/`, `src/chess/`, `src/flappy/` — one folder per game
- `src/multiplayer/` — room state for the Ludo, Chess and Carrom online modes
- `src/sync/` — account sync client, backup merge rules, cross-component events
- `src/profile/` — local profile and stats store
- `cloudflare/` — one Worker per feature, each with its own wrangler config:
  - `worker.ts` → `playpal-ludo` (also serves the built site)
  - `chess-worker.ts`, `carrom-worker.ts`, `flappy-worker.ts` — game rooms
    (`flappy-worker.ts` uses a Durable Object)
  - `sync-worker.ts` — accounts and stat backup, backed by D1
- `tests/` — Worker tests. Game tests live next to the game in `src/`.

## Cloudflare Workers

Each worker has its own config. Deploy one, never the whole folder:

```bash
npx wrangler deploy --config cloudflare/flappy-wrangler.jsonc
```

Workers that need D1 or Durable Objects must be deployed before the front end
can talk to them, and the matching `VITE_*_WS_URL` must be set.

## Environment variables

| Variable | Used for |
|---|---|
| `VITE_WS_URL` | Ludo rooms |
| `VITE_CHESS_WS_URL` | Chess rooms |
| `VITE_CARROM_WS_URL` | Carrom rooms |
| `VITE_FLAPPY_WS_URL` | Flappy rooms |
| `VITE_SYNC_URL` | Account sync |

Every one of them is optional. With them unset the app runs offline-only and
each game falls back to its local mode. Never hard-code a URL — read the env var
and handle the empty case.
