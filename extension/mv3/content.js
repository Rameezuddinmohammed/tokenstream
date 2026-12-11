// =============================================================================
// TokenStream MV3 Content Script — Strictly Local Numeric Token Estimation
// =============================================================================
(function () {
  'use strict';

  const CHARS_PER_TOKEN = 4;

  function detectPlatform() {
    const h = location.hostname;
    if (h.includes('claude.ai')) return 'claude';
    if (h.includes('gemini.google.com')) return 'gemini';
    if (h.includes('chatgpt.com') || h.includes('chat.openai.com')) return 'chatgpt';
    return null;
  }

  const PLATFORM = detectPlatform();
  if (!PLATFORM) return;

  const SELECTORS = {
    claude: ['[data-testid="user-message"]', '.font-claude-message', '.font-claude-response', '[data-is-streaming]'],
    gemini: ['user-query', 'model-response', 'message-content', '.response-content'],
    chatgpt: ['[data-message-author-role="user"]', '[data-message-author-role="assistant"]']
  };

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
    const selectorStr = selectors.join(',');
    const nodes = document.querySelectorAll(selectorStr);
    for (const node of nodes) {
      if (node.parentElement && node.parentElement.closest(selectorStr)) continue;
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
      scanNodes(true);
    }, 350);
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });

  setInterval(() => {
    if (pendingChars < CHARS_PER_TOKEN) return;
    const tokens = Math.floor(pendingChars / CHARS_PER_TOKEN);
    pendingChars = pendingChars % CHARS_PER_TOKEN;
    if (tokens > 0) {
      chrome.runtime.sendMessage({
        type: 'TOKEN_DELTA',
        platform: PLATFORM,
        tokens
      }).catch(() => {});
    }
  }, 5000);
})();
