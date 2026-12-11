// =============================================================================
// TokenStream MV3 Background Worker — 5s Batching & Offline Retry Queue
// =============================================================================
const DEFAULT_API_URL = 'https://tokenstream-api.rameezuddinmohammed10.workers.dev';
const MAX_BATCH = 25000;

async function getState() {
  const res = await chrome.storage.local.get([
    'apiUrl',
    'apiKey',
    'verifiedHandle',
    'paused',
    'queue',
    'sessionTokens'
  ]);
  return {
    apiUrl: (res.apiUrl || DEFAULT_API_URL).trim().replace(/\/+$/, ''),
    apiKey: (res.apiKey || '').trim(),
    verifiedHandle: res.verifiedHandle || '',
    paused: Boolean(res.paused),
    queue: Array.isArray(res.queue) ? res.queue : [],
    sessionTokens: Number(res.sessionTokens || 0)
  };
}

async function verifyKey(apiUrl, apiKey) {
  if (!apiUrl || !apiKey) return { ok: false, error: 'Missing API key' };
  try {
    const res = await fetch(`${apiUrl}/api/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey })
    });
    const data = await res.json().catch(() => ({}));
    if (data?.ok && data.handle) {
      await chrome.storage.local.set({ verifiedHandle: data.handle });
    }
    return data;
  } catch (err) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}

async function enqueueTokens(platform, tokens) {
  const st = await getState();
  if (st.paused) return;

  const nextQueue = [...st.queue];
  let rem = Math.round(tokens);
  while (rem > 0) {
    const chunk = Math.min(MAX_BATCH, rem);
    nextQueue.push({ platform, tokens: chunk, ts: Date.now() });
    rem -= chunk;
  }

  await chrome.storage.local.set({
    queue: nextQueue.slice(-250),
    sessionTokens: st.sessionTokens + Math.round(tokens)
  });
  await flushQueue();
}

let flushing = false;
async function flushQueue() {
  if (flushing) return;
  const st = await getState();
  if (st.paused || !st.queue.length || !st.apiUrl || !st.apiKey) {
    updateBadge(st);
    return;
  }

  flushing = true;
  try {
    const remaining = [];
    for (let i = 0; i < st.queue.length; i++) {
      const item = st.queue[i];
      try {
        const res = await fetch(`${st.apiUrl}/api/record`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p_api_key: st.apiKey,
            p_platform: item.platform,
            p_tokens: item.tokens
          })
        });

        if (!res.ok && res.status >= 500) {
          remaining.push(...st.queue.slice(i));
          break;
        }
      } catch {
        remaining.push(...st.queue.slice(i));
        break;
      }
    }
    await chrome.storage.local.set({ queue: remaining });
    updateBadge({ ...st, queue: remaining });
  } finally {
    flushing = false;
  }
}

function updateBadge(st) {
  if (st.paused) {
    chrome.action.setBadgeText({ text: 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: '#52525B' });
  } else if (st.queue.length > 0) {
    chrome.action.setBadgeText({ text: String(st.queue.length) });
    chrome.action.setBadgeBackgroundColor({ color: '#F59E0B' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'TOKEN_DELTA' && msg.platform && msg.tokens > 0) {
    enqueueTokens(msg.platform, msg.tokens).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'FLUSH_NOW') {
    flushQueue().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'VERIFY_KEY') {
    verifyKey(msg.apiUrl, msg.apiKey).then((res) => sendResponse(res));
    return true;
  }
  if (msg?.type === 'TEST_PING') {
    enqueueTokens('claude', 100).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

chrome.alarms.create('tokenstream-flush', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'tokenstream-flush') flushQueue();
});
