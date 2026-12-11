// =============================================================================
// Cloudflare Worker + D1 + Durable Objects WebSocket Realtime Client
// =============================================================================
import { DEFAULT_API_URL } from './config.js';
import { loadCredentials } from './storage.js';

let ws = null;
let pingTimer = null;
let reconnectTimer = null;
let currentHandlers = null;
let manuallyClosed = false;

export function getApiConfig() {
  const creds = loadCredentials();
  const url = (creds.apiUrl || DEFAULT_API_URL || '').trim().replace(/\/+$/, '');
  return { url };
}

export function isBackendConfigured() {
  const { url } = getApiConfig();
  return Boolean(url && /^https?:\/\//.test(url));
}

export function resetClient() {
  clearSubscriptions();
}

export function clearSubscriptions() {
  manuallyClosed = true;
  clearInterval(pingTimer);
  clearTimeout(reconnectTimer);
  pingTimer = null;
  reconnectTimer = null;
  if (ws) {
    try { ws.close(); } catch {}
    ws = null;
  }
}

export function getBadgeUrl(handle, theme = 'dark') {
  const { url } = getApiConfig();
  const clean = (handle || 'studio').replace(/^@+/, '').toLowerCase();
  const base = url || DEFAULT_API_URL;
  return `${base}/api/badge?user=${encodeURIComponent(clean)}&theme=${theme}`;
}

async function apiFetch(path, options = {}) {
  const { url } = getApiConfig();
  if (!url) return { ok: false, error: 'Backend API URL not configured.' };
  try {
    const res = await fetch(`${url}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && data?.ok === undefined) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return data;
  } catch (err) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}

export async function claimHandle(handle) {
  return apiFetch('/api/claim', {
    method: 'POST',
    body: JSON.stringify({ handle })
  });
}

export async function verifyApiKey(apiKey) {
  return apiFetch('/api/verify', {
    method: 'POST',
    body: JSON.stringify({ api_key: apiKey })
  });
}

export async function recordTokens(apiKey, platform, tokens) {
  return apiFetch('/api/record', {
    method: 'POST',
    body: JSON.stringify({
      p_api_key: apiKey,
      p_platform: platform,
      p_tokens: Math.round(tokens)
    })
  });
}

export async function updateProfileMeta(apiKey, { activeNote, nowPlaying, themeConfig }) {
  if (!apiKey) return { ok: false };
  return apiFetch('/api/meta', {
    method: 'POST',
    body: JSON.stringify({
      api_key: apiKey,
      active_note: activeNote ?? null,
      now_playing: nowPlaying ?? null,
      theme_config: themeConfig ?? null
    })
  });
}

export async function fetchProfile(handle) {
  const clean = (handle || '').replace(/^@+/, '').toLowerCase();
  if (!clean) return null;
  const res = await apiFetch(`/api/profile?user=${encodeURIComponent(clean)}`);
  if (!res?.ok || !res.profile) return null;
  return {
    ...res.profile,
    vel_per_min: Number(res.vel_per_min ?? res.profile.vel_per_min ?? 0),
    _rank: res.rank,
    _totalUsers: res.totalUsers
  };
}

export async function fetchEvents(handle, limit = 15) {
  const clean = (handle || '').replace(/^@+/, '').toLowerCase();
  if (!clean) return [];
  const res = await apiFetch(`/api/events?user=${encodeURIComponent(clean)}&limit=${encodeURIComponent(limit)}`);
  if (!res?.ok || !Array.isArray(res.events)) return [];
  return res.events;
}

export async function resolvePlaylistOembed(targetUrl) {
  return apiFetch(`/api/oembed?url=${encodeURIComponent(targetUrl)}`);
}

export async function fetchLeaderboard24h(limit = 50) {
  const res = await apiFetch(`/api/leaderboard?limit=${encodeURIComponent(limit)}`);
  if (!res?.ok || !Array.isArray(res.rows)) return null;
  return res.rows;
}

export async function fetchRoom(roomCode) {
  const clean = (roomCode || '').trim().toLowerCase();
  if (!clean) return null;
  const res = await apiFetch(`/api/room?code=${encodeURIComponent(clean)}`);
  if (!res?.ok || !res.room) return null;
  return {
    room: res.room,
    members: res.members || [],
    combined_vel_per_min: Number(res.combined_vel_per_min || 0)
  };
}

export async function upsertRoom(roomCode, title, memberHandles, themeConfig = {}) {
  return apiFetch('/api/room', {
    method: 'POST',
    body: JSON.stringify({
      room_code: roomCode,
      title,
      member_handles: memberHandles,
      theme_config: themeConfig
    })
  });
}

function connectWebSocket() {
  const { url } = getApiConfig();
  if (!url || manuallyClosed) return;

  const wsUrl = url.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:') + '/ws';
  try {
    ws = new WebSocket(wsUrl);
  } catch {
    return;
  }

  ws.addEventListener('open', () => {
    clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 25000);
  });

  ws.addEventListener('message', (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg?.type === 'profile_update' && msg.profile) {
        currentHandlers?.onProfileChange?.({
          ...msg.profile,
          _delta: Number(msg.delta || 0),
          vel_per_min: Number(msg.vel_per_min ?? msg.profile.vel_per_min ?? 0)
        });
      } else if (msg?.type === 'room_update' && msg.room) {
        currentHandlers?.onRoomChange?.(msg.room);
      }
    } catch {
      // ignore non-JSON
    }
  });

  ws.addEventListener('close', () => {
    clearInterval(pingTimer);
    pingTimer = null;
    if (!manuallyClosed) {
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connectWebSocket, 2500);
    }
  });
}

export function subscribeRealtime(handlers) {
  clearSubscriptions();
  currentHandlers = handlers;
  manuallyClosed = false;
  connectWebSocket();
}
