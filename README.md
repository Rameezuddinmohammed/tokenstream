# TokenStream

**$0-cost, production-grade live AI token studio, OBS broadcast overlay, browser capture extension, and CLI telemetry watcher — running 100% on Cloudflare.**

- **Live Studio:** https://tokenstreamstudio.pages.dev
- **Edge API & WebSocket Hub:** https://tokenstream-api.rameezuddinmohammed10.workers.dev
- **Support ($1 watermark unlock):** https://buymeacoffee.com/tokenstream

---

## Architecture

- [`/web`](./web) — Swiss editorial Studio & Broadcast App hosted on Cloudflare Pages (4 layouts: Monolith, Lower-Third, Swiss Index, Kinetic; IndexedDB custom backgrounds; Web Audio velocity-reactive soundscape; Spotify/YouTube/SoundCloud oEmbed linking; 4-layout PNG exporter; `?remix=` links; Co-Burn Rooms; OBS modes).
- [`/cloudflare`](./cloudflare) — Cloudflare Worker + D1 (SQLite) + Hibernatable Durable Objects WebSocket hub (`RealtimeHub`), anti-cheat `POST /api/record`, `POST /api/bmac-webhook` HMAC verification, `GET /api/oembed`, and `GET /api/badge` dynamic SVG generator.
- [`/extension`](./extension) — Privacy-first local token estimator (`claude.ai`, `gemini.google.com`, `chatgpt.com`) as both a [Tampermonkey/Violentmonkey Userscript](./extension/userscript/tokenstream.user.js) and a [Manifest V3 extension](./extension/mv3) (Edge Add-ons, Firefox AMO, Chrome Load Unpacked). Never stores or transmits prompt/response text.
- [`/cli`](./cli) — Zero-dependency Node.js (`>=18`) watcher tailing Claude Code, Codex CLI, and Cursor AI transcripts (`node cli/watch.js --key YOUR_API_KEY`).

## URL Modes

- `/?user=<handle>&obs=1` — Frameless 16:9 OBS stream
- `/?user=<handle>&obs=1&overlay=1` — Transparent OBS Browser Source overlay
- `/?view=leaderboard&obs=1` — 24/7 Global Token Burn Index broadcast
- `/?room=<code>&obs=1` — Multi-user Co-Burn Room (2–6 handles)
- `/?remix=<base64>` — 1-Click shared aesthetic config
