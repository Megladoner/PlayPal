# PlayPal — Casual Games & Ludo

Play classic Ludo with 3D tumbling dice animations, realistic Web Audio sound effects, smart AI opponents, local pass-and-play multiplayer, and real-time room chat. Built with React 19, Vite, and Tailwind CSS — ready to push to GitHub and deploy directly on Cloudflare Pages.

## Local Development

```bash
npm install
npm run dev
```

## Run Unit Tests

```bash
npx tsx --test src/game/ludoEngine.test.ts
```

## Deploy to Cloudflare Pages (Recommended)

1. Push this repository to GitHub.
2. In the **Cloudflare Dashboard**, go to **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Select your repository and configure:
   - **Framework preset**: `Vite`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Click **Save and Deploy**.

`public/_redirects`, `public/_headers`, and `wrangler.jsonc` are already included so client-side routing (`?room=CODE`, `?autostart=1`) and asset caching work immediately on Cloudflare.

## Optional: Global Online Rooms via Cloudflare Durable Objects

Out of the box, the Room lobby syncs instantly across browser tabs on the same device using `BroadcastChannel`. To enable internet-wide real-time rooms across different devices:

1. Deploy `cloudflare/worker.ts` as a Cloudflare Worker with a Durable Object binding named `GAME_ROOMS` (class `GameRoom`).
2. Add the environment variable `VITE_WS_URL=wss://<your-worker>.workers.dev` in your Cloudflare Pages project settings and redeploy.
