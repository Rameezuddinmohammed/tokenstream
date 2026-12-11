// ==UserScript==
// @name         TokenStream — Local AI Token Capture
// @namespace    https://tokenstreamstudio.pages.dev
// @version      1.2.0
// @description  Privacy-first local token estimator for Claude, Gemini, and ChatGPT. Never transmits prompt or response text.
// @author       TokenStream
// @match        https://claude.ai/*
// @match        https://gemini.google.com/*
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const DEFAULT_API_URL = 'https://tokenstream-api.rameezuddinmohammed10.workers.dev';
  const FLUSH_INTERVAL_MS = 5000;
  const MAX_BATCH_SIZE = 25000;
  const CHARS_PER_TOKEN = 4;

  function detectPlatform() {
    const host = location.hostname;
    if (host.includes('claude.ai')) return 'claude';
    if (host.includes('gemini.google.com')) return 'gemini';
    if (host.includes('chatgpt.com') || host.includes('chat.openai.com')) return 'chatgpt';
    return null;
  }

  const PLATFORM = detectPlatform();
  if (!PLATFORM) return;

  const SELECTORS = {
    claude: [
      '[data-testid="user-message"]',
      '.font-claude-message',
      '.font-claude-response',
      '[data-is-streaming]'
    ],
    gemini: [
      'user-query',
      'model-response',
      'message-content',
      '.response-content'
    ],
    chatgpt: [
      '[data-message-author-role="user"]',
      '[data-message-author-role="assistant"]'
    ]
  };

  function getConfig() {
    return {
      apiUrl: (GM_getValue('ts_api_url', DEFAULT_API_URL) || DEFAULT_API_URL).trim().replace(/\/+$/, ''),
      apiKey: (GM_getValue('ts_api_key', '') || '').trim(),
      paused: Boolean(GM_getValue('ts_paused', false))
    };
  }

  function registerMenu() {
    GM_registerMenuCommand('TokenStream: Set API Key', () => {
      const curr = GM_getValue('ts_api_key', '');
      const next = prompt('Paste your TokenStream secret api_key UUID:', curr);
      if (next !== null) GM_setValue('ts_api_key', next.trim());
    });
    GM_registerMenuCommand('TokenStream: Set Edge API URL (Optional)', () => {
      const curr = GM_getValue('ts_api_url', DEFAULT_API_URL);
      const next = prompt('Edge API URL:', curr);
      if (next !== null) GM_setValue('ts_api_url', next.trim().replace(/\/+$/, '') || DEFAULT_API_URL);
    });
    GM_registerMenuCommand('TokenStream: Toggle Pause/Resume', () => {
      const next = !GM_getValue('ts_paused', false);
      GM_setValue('ts_paused', next);
      alert(`TokenStream capture is now ${next ? 'PAUSED' : 'ACTIVE'}.`);
    });
  }
  registerMenu();

  function getCleanTextLength(root) {
    let len = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest('button, nav, svg, style, script, [aria-hidden="true"]')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walker.nextNode()) {
      len += walker.currentNode.nodeValue.length;
    }
    return len;
  }

  const nodeCharMap = new WeakMap();
  let pendingChars = 0;
  let hydrated = false;

  function scanNodes(countDeltas) {
    const selectors = SELECTORS[PLATFORM] || [];
    if (!selectors.length) return;
    const nodes = document.querySelectorAll(selectors.join(','));
    for (const node of nodes) {
      // Avoid counting nested matches twice
      if (node.parentElement && node.parentElement.closest(selectors.join(','))) continue;
      const len = getCleanTextLength(node);
      const prev = nodeCharMap.get(node);
      if (prev === undefined) {
        nodeCharMap.set(node, len);
        if (countDeltas && len > 0) pendingChars += len;
      } else if (len > prev) {
        nodeCharMap.set(node, len);
        if (countDeltas) pendingChars += (len - prev);
      }
    }
  }

  setTimeout(() => {
    scanNodes(false);
    hydrated = true;
  }, 1800);

  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      hydrated = false;
      setTimeout(() => {
        scanNodes(false);
        hydrated = true;
      }, 1500);
    }
  }, 1000);

  let scanScheduled = false;
  const observer = new MutationObserver(() => {
    if (!hydrated || scanScheduled) return;
    scanScheduled = true;
    setTimeout(() => {
      scanScheduled = false;
      const cfg = getConfig();
      scanNodes(!cfg.paused);
    }, 350);
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });

  function enqueueOffline(platform, tokens) {
    const queue = GM_getValue('ts_queue', []);
    queue.push({ platform, tokens, ts: Date.now() });
    GM_setValue('ts_queue', queue.slice(-200));
  }

  function sendBatch(cfg, platform, tokens) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: `${cfg.apiUrl}/api/record`,
        headers: { 'Content-Type': 'application/json' },
        data: JSON.stringify({
          p_api_key: cfg.apiKey,
          p_platform: platform,
          p_tokens: tokens
        }),
        onload: (res) => {
          if (res.status >= 200 && res.status < 300) {
            resolve({ ok: true, retry: false });
          } else {
            resolve({ ok: false, retry: res.status >= 500 || res.status === 0 });
          }
        },
        onerror: () => resolve({ ok: false, retry: true })
      });
    });
  }

  let flushing = false;
  async function flushQueue() {
    if (flushing) return;
    const cfg = getConfig();
    if (cfg.paused) {
      pendingChars = 0;
      return;
    }

    if (pendingChars >= CHARS_PER_TOKEN) {
      const estTokens = Math.floor(pendingChars / CHARS_PER_TOKEN);
      pendingChars = pendingChars % CHARS_PER_TOKEN;
      if (estTokens > 0) {
        let remaining = estTokens;
        while (remaining > 0) {
          const chunk = Math.min(MAX_BATCH_SIZE, remaining);
          enqueueOffline(PLATFORM, chunk);
          remaining -= chunk;
        }
      }
    }

    if (!cfg.apiUrl || !cfg.apiKey || !navigator.onLine) return;

    const queue = GM_getValue('ts_queue', []);
    if (!queue.length) return;

    flushing = true;
    try {
      const remainingQueue = [];
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        const res = await sendBatch(cfg, item.platform, item.tokens);
        if (!res.ok && res.retry) {
          remainingQueue.push(...queue.slice(i));
          break;
        }
      }
      GM_setValue('ts_queue', remainingQueue);
    } finally {
      flushing = false;
    }
  }

  setInterval(flushQueue, FLUSH_INTERVAL_MS);
  window.addEventListener('online', flushQueue);
})();
