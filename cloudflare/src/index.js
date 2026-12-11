import { DurableObject } from "cloudflare:workers";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-signature-sha256",
};

const VALID_PLATFORMS = new Set(["claude", "gemini", "chatgpt", "cli"]);
const MAX_PER_CALL = 25000;
const MAX_PER_MIN = 60000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function normalizeHandle(raw) {
  return String(raw || "").trim().replace(/^@+/, "").toLowerCase();
}

function isValidHandle(handle) {
  return /^[a-z0-9_]{2,24}$/.test(handle);
}

function parseJsonField(val, fallback) {
  if (val && typeof val === "object") return val;
  try {
    return JSON.parse(val || "");
  } catch {
    return fallback;
  }
}

function hydrateProfile(row) {
  if (!row) return null;
  return {
    handle: row.handle,
    total_tokens: Number(row.total_tokens || 0),
    claude_tokens: Number(row.claude_tokens || 0),
    gemini_tokens: Number(row.gemini_tokens || 0),
    chatgpt_tokens: Number(row.chatgpt_tokens || 0),
    cli_tokens: Number(row.cli_tokens || 0),
    is_supporter: Boolean(row.is_supporter),
    theme_config: parseJsonField(row.theme_config, {}),
    active_note: row.active_note || "",
    now_playing: parseJsonField(row.now_playing, {}),
    last_active_at: Number(row.last_active_at || 0),
  };
}

function hydrateRoom(row) {
  if (!row) return null;
  return {
    room_code: row.room_code,
    title: row.title || "Co-Burn Room",
    member_handles: parseJsonField(row.member_handles, []),
    theme_config: parseJsonField(row.theme_config, {}),
    created_at: Number(row.created_at || 0),
  };
}

function escapeXml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatTokens(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  return Math.round(n).toLocaleString("en-US");
}

function pickTopModel(p) {
  const models = [
    { name: "Claude", color: "#D97757", value: Number(p.claude_tokens || 0) },
    { name: "Gemini", color: "#4E86F5", value: Number(p.gemini_tokens || 0) },
    { name: "ChatGPT", color: "#10A37F", value: Number(p.chatgpt_tokens || 0) },
    { name: "CLI", color: "#A855F7", value: Number(p.cli_tokens || 0) },
  ];
  models.sort((a, b) => b.value - a.value);
  return models[0].value > 0
    ? { name: models[0].name, color: models[0].color }
    : { name: "Ready", color: "#34D399" };
}

function renderSwissBadgeSvg({ handle, totalTokens, topModel, rankLabel, isSupporter, theme }) {
  const isLight = theme === "light";
  const bg = isLight ? "#F6F2E9" : "#0A0A0C";
  const cardBorder = isLight ? "rgba(20,20,19,0.16)" : "rgba(244,243,239,0.16)";
  const rule = isLight ? "rgba(20,20,19,0.12)" : "rgba(244,243,239,0.12)";
  const ink = isLight ? "#141413" : "#F4F3EF";
  const muted = isLight ? "#5B5B56" : "#8A8A92";

  const handleText = escapeXml(`@${handle}`);
  const tokensText = escapeXml(formatTokens(totalTokens));
  const modelText = escapeXml(topModel.name.toUpperCase());
  const rankText = escapeXml(rankLabel);
  const star = isSupporter ? " ★" : "";
  const dotX = Math.max(20, 144 - modelText.length * 8.4 - 12);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="104" viewBox="0 0 460 104" role="img" aria-label="TokenStream badge for ${handleText}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bg}" />
      <stop offset="100%" stop-color="${isLight ? "#EAE3D3" : "#121216"}" />
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="459" height="103" rx="10" fill="url(#bgGrad)" stroke="${cardBorder}" />
  <circle cx="22" cy="24" r="3.5" fill="#34D399" />
  <text x="33" y="27.5" fill="${muted}" font-family="'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" letter-spacing="1.2">TOKENSTREAM · ${handleText}${star}</text>
  <rect x="332" y="13" width="110" height="22" rx="11" fill="none" stroke="${cardBorder}" />
  <text x="387" y="27.5" text-anchor="middle" fill="${ink}" font-family="'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" letter-spacing="1">${rankText}</text>
  <line x1="18" y1="43" x2="442" y2="43" stroke="${rule}" stroke-width="1" />
  <text x="18" y="81" fill="${ink}" font-family="Georgia, 'Instrument Serif', 'Times New Roman', serif" font-size="34" letter-spacing="-0.8">${tokensText}</text>
  <text x="18" y="94" fill="${muted}" font-family="'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9" letter-spacing="1.4">TOTAL TOKENS BURNED</text>
  <g transform="translate(298, 60)">
    <text x="144" y="5" text-anchor="end" fill="${muted}" font-family="'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" letter-spacing="1.3">TOP MODEL</text>
    <circle cx="${dotX}" cy="21" r="4" fill="${topModel.color}" />
    <text x="144" y="25" text-anchor="end" fill="${ink}" font-family="'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" font-weight="600" letter-spacing="0.8">${modelText}</text>
  </g>
</svg>`;
}

function timingSafeEqualHex(a, b) {
  const normA = String(a || "").trim().toLowerCase().replace(/^sha256=/, "");
  const normB = String(b || "").trim().toLowerCase();
  if (normA.length !== normB.length || normA.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < normA.length; i++) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacSha256Hex(secret, body) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function extractHandleFromBmac(payload) {
  const data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
  const candidates = [
    data?.support_note,
    data?.message,
    data?.note,
    data?.supporter_name,
    payload?.support_note,
    payload?.message,
  ];
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const m = raw.match(/@([a-zA-Z0-9_]{2,24})/);
    if (m?.[1]) return m[1].toLowerCase();
  }
  return null;
}

async function notifyHub(env, ctx, eventObj) {
  const hubId = env.REALTIME_HUB.idFromName("global-hub");
  const stub = env.REALTIME_HUB.get(hubId);
  const promise = stub.fetch("https://hub.internal/broadcast", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(eventObj),
  });
  if (ctx?.waitUntil) ctx.waitUntil(promise);
  else await promise;
}

// =============================================================================
// Durable Object: Hibernatable WebSocket RealtimeHub (Free-Tier Friendly)
// =============================================================================
export class RealtimeHub extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ connectedAt: Date.now() });
      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === "POST" && url.pathname === "/broadcast") {
      const payload = await request.text();
      const sockets = this.ctx.getWebSockets();
      for (const ws of sockets) {
        try {
          ws.send(payload);
        } catch {
          try { ws.close(1011, "Send failed"); } catch {}
        }
      }
      return new Response("ok");
    }

    return new Response("RealtimeHub", { status: 200 });
  }

  webSocketMessage(ws, message) {
    try {
      const data = JSON.parse(String(message));
      if (data?.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", ts: Date.now() }));
      }
    } catch {
      // ignore malformed frames
    }
  }

  webSocketClose(ws) {
    try { ws.close(); } catch {}
  }

  webSocketError(ws) {
    try { ws.close(); } catch {}
  }
}

// =============================================================================
// Worker HTTP Router
// =============================================================================
export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response("ok", { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // WebSocket Realtime Upgrade
    if (path === "/ws" && request.headers.get("Upgrade") === "websocket") {
      const hubId = env.REALTIME_HUB.idFromName("global-hub");
      return env.REALTIME_HUB.get(hubId).fetch(request);
    }

    if (path === "/api/health" || path === "/") {
      return json({ ok: true, service: "tokenstream-api", runtime: "cloudflare-d1-do" });
    }

    // 1. Claim @handle
    if (path === "/api/claim" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const handle = normalizeHandle(body.handle ?? body.p_handle);
      if (!isValidHandle(handle)) {
        return json({
          ok: false,
          error: "Handle must be 2–24 characters using lowercase letters, numbers, or underscores.",
        }, 400);
      }

      const existing = await env.DB.prepare("SELECT handle FROM profiles WHERE handle = ?")
        .bind(handle)
        .first();
      if (existing) {
        return json({
          ok: false,
          error: `Handle @${handle} is already claimed. Paste your API key to reconnect.`,
        }, 409);
      }

      const apiKey = crypto.randomUUID();
      const now = Date.now();
      await env.DB.batch([
        env.DB.prepare("INSERT INTO profiles (handle, last_active_at) VALUES (?, ?)").bind(handle, now),
        env.DB.prepare("INSERT INTO profile_secrets (handle, api_key, created_at) VALUES (?, ?, ?)").bind(handle, apiKey, now),
      ]);

      const profRow = await env.DB.prepare("SELECT * FROM profiles WHERE handle = ?").bind(handle).first();
      await notifyHub(env, ctx, { type: "profile_update", profile: hydrateProfile(profRow) });
      return json({ ok: true, handle, api_key: apiKey });
    }

    // 2. Verify existing API key
    if (path === "/api/verify" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const apiKey = String(body.api_key ?? body.p_api_key ?? "").trim();
      if (!apiKey) return json({ ok: false, error: "Missing API key." }, 400);

      const row = await env.DB.prepare(
        `SELECT p.* FROM profile_secrets s
         JOIN profiles p ON p.handle = s.handle
         WHERE s.api_key = ?`
      ).bind(apiKey).first();

      if (!row) return json({ ok: false, error: "Invalid API key." }, 401);
      return json({ ok: true, handle: row.handle, profile: hydrateProfile(row) });
    }

    // 3. Record Tokens (Anti-cheat batch & 60s rolling cap)
    if (path === "/api/record" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const apiKey = String(body.p_api_key ?? body.api_key ?? "").trim();
      const platform = String(body.p_platform ?? body.platform ?? "").trim().toLowerCase();
      const tokens = Math.round(Number(body.p_tokens ?? body.tokens ?? 0));

      if (!apiKey) return json({ ok: false, error: "Missing API key." }, 400);
      if (!VALID_PLATFORMS.has(platform)) return json({ ok: false, error: "Invalid platform." }, 400);
      if (!Number.isFinite(tokens) || tokens <= 0) {
        return json({ ok: false, error: "Token delta must be positive." }, 400);
      }
      if (tokens > MAX_PER_CALL) {
        return json({ ok: false, error: `Spike cap exceeded (${MAX_PER_CALL} max per batch).` }, 429);
      }

      const secretRow = await env.DB.prepare("SELECT handle FROM profile_secrets WHERE api_key = ?")
        .bind(apiKey)
        .first();
      if (!secretRow) return json({ ok: false, error: "Invalid API key." }, 401);

      const handle = secretRow.handle;
      const now = Date.now();
      const windowStart = now - 60_000;

      const recentRow = await env.DB.prepare(
        "SELECT COALESCE(SUM(tokens), 0) AS recent FROM token_events WHERE handle = ? AND created_at > ?"
      ).bind(handle, windowStart).first();

      const recentTokens = Number(recentRow?.recent || 0);
      if (recentTokens + tokens > MAX_PER_MIN) {
        return json({ ok: false, error: `Rate limit exceeded (${MAX_PER_MIN} tokens/min max).` }, 429);
      }

      const col = `${platform}_tokens`;
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE profiles
           SET total_tokens = total_tokens + ?,
               ${col} = ${col} + ?,
               last_active_at = ?
           WHERE handle = ?`
        ).bind(tokens, tokens, now, handle),
        env.DB.prepare(
          "INSERT INTO token_events (handle, platform, tokens, created_at) VALUES (?, ?, ?, ?)"
        ).bind(handle, platform, tokens, now),
      ]);

      const profRow = await env.DB.prepare("SELECT * FROM profiles WHERE handle = ?").bind(handle).first();
      const rankRow = await env.DB.prepare(
        "SELECT COUNT(*) + 1 AS rank FROM profiles WHERE total_tokens > ?"
      ).bind(profRow.total_tokens).first();

      const hydrated = hydrateProfile(profRow);
      const velPerMin = recentTokens + tokens;
      hydrated.vel_per_min = velPerMin;
      await notifyHub(env, ctx, {
        type: "profile_update",
        profile: hydrated,
        delta: tokens,
        vel_per_min: velPerMin,
      });

      return json({
        ok: true,
        handle,
        platform,
        delta: tokens,
        total_tokens: hydrated.total_tokens,
        vel_per_min: velPerMin,
        rank: Number(rankRow?.rank || 1),
      });
    }

    // 4. Update Profile Meta (active_note, now_playing, theme_config)
    if (path === "/api/meta" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const apiKey = String(body.api_key ?? body.p_api_key ?? "").trim();
      if (!apiKey) return json({ ok: false, error: "Missing API key." }, 400);

      const secretRow = await env.DB.prepare("SELECT handle FROM profile_secrets WHERE api_key = ?")
        .bind(apiKey)
        .first();
      if (!secretRow) return json({ ok: false, error: "Invalid API key." }, 401);

      const handle = secretRow.handle;
      const existing = await env.DB.prepare("SELECT * FROM profiles WHERE handle = ?").bind(handle).first();
      const nextNote = body.active_note !== undefined && body.active_note !== null
        ? String(body.active_note).slice(0, 140)
        : existing.active_note;
      const nextPlaying = body.now_playing !== undefined && body.now_playing !== null
        ? JSON.stringify(body.now_playing)
        : existing.now_playing;
      const nextTheme = body.theme_config !== undefined && body.theme_config !== null
        ? JSON.stringify(body.theme_config)
        : existing.theme_config;

      await env.DB.prepare(
        "UPDATE profiles SET active_note = ?, now_playing = ?, theme_config = ?, last_active_at = ? WHERE handle = ?"
      ).bind(nextNote, nextPlaying, nextTheme, Date.now(), handle).run();

      const updated = await env.DB.prepare("SELECT * FROM profiles WHERE handle = ?").bind(handle).first();
      await notifyHub(env, ctx, { type: "profile_update", profile: hydrateProfile(updated) });
      return json({ ok: true, handle });
    }

    // 5. Get Single Profile + Rank + 60s Velocity
    if (path === "/api/profile" && request.method === "GET") {
      const handle = normalizeHandle(url.searchParams.get("user") || url.searchParams.get("handle"));
      if (!handle) return json({ ok: false, error: "Missing user param" }, 400);

      const row = await env.DB.prepare("SELECT * FROM profiles WHERE handle = ?").bind(handle).first();
      if (!row) return json({ ok: false, profile: null });

      const minAgo = Date.now() - 60_000;
      const [rankRow, totalRow, velRow] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) + 1 AS rank FROM profiles WHERE total_tokens > ?")
          .bind(row.total_tokens)
          .first(),
        env.DB.prepare("SELECT COUNT(*) AS cnt FROM profiles").first(),
        env.DB.prepare("SELECT COALESCE(SUM(tokens), 0) AS vel FROM token_events WHERE handle = ? AND created_at > ?")
          .bind(handle, minAgo)
          .first(),
      ]);

      const profile = hydrateProfile(row);
      profile.vel_per_min = Number(velRow?.vel || 0);

      return json({
        ok: true,
        profile,
        vel_per_min: profile.vel_per_min,
        rank: Number(rankRow?.rank || 1),
        totalUsers: Math.max(1, Number(totalRow?.cnt || 1)),
      });
    }

    // 5b. Recent Token Events Feed for Connect Drawer
    if (path === "/api/events" && request.method === "GET") {
      const handle = normalizeHandle(url.searchParams.get("user") || url.searchParams.get("handle"));
      if (!handle) return json({ ok: false, error: "Missing user param" }, 400);
      const limit = Math.max(1, Math.min(30, Number(url.searchParams.get("limit") || 15)));

      const { results } = await env.DB.prepare(
        "SELECT id, platform, tokens, created_at FROM token_events WHERE handle = ? ORDER BY created_at DESC, id DESC LIMIT ?"
      ).bind(handle, limit).all();

      return json({ ok: true, events: results || [] });
    }

    // 5c. Public oEmbed Metadata Proxy (Spotify, YouTube, SoundCloud)
    if (path === "/api/oembed" && request.method === "GET") {
      const rawUrl = String(url.searchParams.get("url") || "").trim();
      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return json({ ok: false, error: "Invalid URL" }, 400);
      }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return json({ ok: false, error: "Invalid URL protocol" }, 400);
      }

      const host = parsed.hostname.toLowerCase();
      let endpoint = "";
      let provider = "";
      if (host.endsWith("spotify.com")) {
        provider = "Spotify";
        endpoint = `https://open.spotify.com/oembed?url=${encodeURIComponent(rawUrl)}`;
      } else if (host.endsWith("youtube.com") || host === "youtu.be") {
        provider = "YouTube";
        endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(rawUrl)}&format=json`;
      } else if (host.endsWith("soundcloud.com")) {
        provider = "SoundCloud";
        endpoint = `https://soundcloud.com/oembed?url=${encodeURIComponent(rawUrl)}&format=json`;
      } else {
        return json({ ok: false, error: "Supported providers: Spotify, YouTube, SoundCloud" }, 400);
      }

      const extractOembedTitle = (meta) => {
        const rawTitle = String(meta?.title || "").trim();
        if (rawTitle && !/^https?:\/\//i.test(rawTitle)) return rawTitle;
        const htmlMatch = String(meta?.html || "").match(/\btitle="([^"]+)"/i);
        return htmlMatch?.[1]?.trim() || "";
      };

      const tryFetchOembed = async (target) => {
        const res = await fetch(target, {
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; TokenStream/3.0; +https://tokenstreamstudio.pages.dev)",
            "Accept": "application/json",
          },
        });
        if (!res.ok) return null;
        const meta = await res.json().catch(() => null);
        if (!meta) return null;
        const title = extractOembedTitle(meta);
        if (!title) return null;
        return {
          title,
          author: String(meta?.author_name || "").trim(),
        };
      };

      try {
        let resolved = await tryFetchOembed(endpoint);
        if (!resolved) {
          resolved = await tryFetchOembed(`https://noembed.com/embed?url=${encodeURIComponent(rawUrl)}`);
        }
        if (!resolved) {
          return json({ ok: false, error: `Could not resolve ${provider} metadata` }, 502);
        }
        return json({
          ok: true,
          provider,
          title: resolved.title,
          author: resolved.author,
        });
      } catch {
        return json({ ok: false, error: `Failed to fetch ${provider} oEmbed` }, 502);
      }
    }

    // 6. 24h Rolling Leaderboard + 60s Live Velocity
    if (path === "/api/leaderboard" && request.method === "GET") {
      const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") || 50)));
      const now = Date.now();
      const dayAgo = now - 24 * 60 * 60 * 1000;
      const minAgo = now - 60 * 1000;

      const { results } = await env.DB.prepare(
        `SELECT
           p.handle,
           p.total_tokens,
           p.claude_tokens,
           p.gemini_tokens,
           p.chatgpt_tokens,
           p.cli_tokens,
           p.is_supporter,
           p.active_note,
           p.now_playing,
           p.last_active_at,
           COALESCE(SUM(CASE WHEN te.created_at > ? THEN te.tokens ELSE 0 END), 0) AS tokens_24h,
           COALESCE(SUM(CASE WHEN te.created_at > ? THEN te.tokens ELSE 0 END), 0) AS vel_per_min
         FROM profiles p
         LEFT JOIN token_events te ON te.handle = p.handle AND te.created_at > ?
         GROUP BY p.handle
         ORDER BY tokens_24h DESC, p.total_tokens DESC
         LIMIT ?`
      ).bind(dayAgo, minAgo, dayAgo, limit).all();

      const rows = (results || []).map((r) => ({
        ...hydrateProfile(r),
        tokens_24h: Number(r.tokens_24h || 0),
        vel_per_min: Number(r.vel_per_min || 0),
      }));
      return json({ ok: true, rows });
    }

    // 7. Co-Burn Rooms (GET / POST)
    if (path === "/api/room" && request.method === "GET") {
      const code = String(url.searchParams.get("code") || "").trim().toLowerCase();
      if (!code) return json({ ok: false, error: "Missing code" }, 400);

      const roomRow = await env.DB.prepare("SELECT * FROM rooms WHERE room_code = ?").bind(code).first();
      if (!roomRow) return json({ ok: false, room: null, members: [] });

      const room = hydrateRoom(roomRow);
      const handles = room.member_handles.filter((h) => isValidHandle(h));
      let members = [];
      let combinedVelPerMin = 0;
      if (handles.length > 0) {
        const placeholders = handles.map(() => "?").join(",");
        const minAgo = Date.now() - 60_000;
        const [profRes, velRes] = await Promise.all([
          env.DB.prepare(`SELECT * FROM profiles WHERE handle IN (${placeholders})`)
            .bind(...handles)
            .all(),
          env.DB.prepare(
            `SELECT COALESCE(SUM(tokens), 0) AS vel FROM token_events WHERE handle IN (${placeholders}) AND created_at > ?`
          ).bind(...handles, minAgo).first(),
        ]);
        members = (profRes.results || []).map(hydrateProfile);
        combinedVelPerMin = Number(velRes?.vel || 0);
      }

      return json({ ok: true, room, members, combined_vel_per_min: combinedVelPerMin });
    }

    if (path === "/api/room" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const code = String(body.room_code || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (!/^[a-z0-9_-]{2,24}$/.test(code)) {
        return json({ ok: false, error: "Room code must be 2–24 alphanumeric/dash characters." }, 400);
      }

      const rawList = Array.isArray(body.member_handles) ? body.member_handles : [];
      const unique = [...new Set(rawList.map(normalizeHandle).filter(isValidHandle))];
      if (unique.length < 2 || unique.length > 6) {
        return json({ ok: false, error: "A Co-Burn room requires 2 to 6 valid handles." }, 400);
      }

      const title = String(body.title || "").trim() || "Co-Burn Room";
      const themeJson = JSON.stringify(body.theme_config || {});
      const now = Date.now();

      await env.DB.prepare(
        `INSERT INTO rooms (room_code, title, member_handles, theme_config, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (room_code) DO UPDATE SET
           title = excluded.title,
           member_handles = excluded.member_handles,
           theme_config = excluded.theme_config`
      ).bind(code, title, JSON.stringify(unique), themeJson, now).run();

      const roomRow = await env.DB.prepare("SELECT * FROM rooms WHERE room_code = ?").bind(code).first();
      const room = hydrateRoom(roomRow);
      await notifyHub(env, ctx, { type: "room_update", room });
      return json({ ok: true, room });
    }

    // 8. Buy Me a Coffee Webhook
    if (path === "/api/bmac-webhook" && request.method === "POST") {
      const secret = env.BMAC_WEBHOOK_SECRET;
      if (!secret) return json({ error: "Webhook secret not configured" }, 500);

      const sig = request.headers.get("x-signature-sha256") || "";
      const rawBody = await request.text();
      const expected = await computeHmacSha256Hex(secret, rawBody);
      if (!timingSafeEqualHex(sig, expected)) {
        return json({ error: "Invalid signature" }, 401);
      }

      let payload;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return json({ error: "Invalid JSON payload" }, 400);
      }

      const handle = extractHandleFromBmac(payload);
      if (!handle) {
        return json({ ok: true, skipped: true, reason: "No @handle found in support note" });
      }

      await env.DB.prepare("UPDATE profiles SET is_supporter = 1 WHERE handle = ?").bind(handle).run();
      const updated = await env.DB.prepare("SELECT * FROM profiles WHERE handle = ?").bind(handle).first();
      if (updated) {
        await notifyHub(env, ctx, { type: "profile_update", profile: hydrateProfile(updated) });
      }
      return json({ ok: true, handle, updated: Boolean(updated) });
    }

    // 9. Swiss SVG Badge Endpoint
    if (path === "/api/badge" && request.method === "GET") {
      const handle = normalizeHandle(url.searchParams.get("user") || url.searchParams.get("handle") || "studio");
      const theme = url.searchParams.get("theme") === "light" ? "light" : "dark";

      const row = await env.DB.prepare("SELECT * FROM profiles WHERE handle = ?").bind(handle).first();
      let svg;
      if (!row) {
        svg = renderSwissBadgeSvg({
          handle: handle || "unknown",
          totalTokens: 0,
          topModel: { name: "Unclaimed", color: "#8A8A92" },
          rankLabel: "UNRANKED",
          isSupporter: false,
          theme,
        });
      } else {
        const rankRow = await env.DB.prepare(
          "SELECT COUNT(*) + 1 AS rank FROM profiles WHERE total_tokens > ?"
        ).bind(row.total_tokens).first();
        svg = renderSwissBadgeSvg({
          handle: row.handle,
          totalTokens: Number(row.total_tokens || 0),
          topModel: pickTopModel(row),
          rankLabel: `#${Number(rankRow?.rank || 1)} GLOBAL`,
          isSupporter: Boolean(row.is_supporter),
          theme,
        });
      }

      return new Response(svg, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "public, max-age=30, s-maxage=30",
        },
      });
    }

    return json({ error: "Not found" }, 404);
  },
};
