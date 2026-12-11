const DEFAULT_API_URL = 'https://tokenstream-api.rameezuddinmohammed10.workers.dev';

async function refresh() {
  const st = await chrome.storage.local.get([
    'apiUrl',
    'apiKey',
    'verifiedHandle',
    'paused',
    'queue',
    'sessionTokens'
  ]);
  document.getElementById('apiUrl').value = st.apiUrl || DEFAULT_API_URL;
  document.getElementById('apiKey').value = st.apiKey || '';
  document.getElementById('handleLabel').textContent = st.verifiedHandle ? `@${st.verifiedHandle}` : 'Not linked';
  document.getElementById('sessionCount').textContent = Number(st.sessionTokens || 0).toLocaleString('en-US');
  document.getElementById('queueCount').textContent = Array.isArray(st.queue) ? st.queue.length : 0;

  const paused = Boolean(st.paused);
  const badge = document.getElementById('statusBadge');
  badge.textContent = paused ? 'PAUSED' : 'ACTIVE';
  badge.style.color = paused ? '#8A8A92' : '#34D399';
  document.getElementById('togglePauseBtn').textContent = paused ? 'Resume' : 'Pause';
}

document.getElementById('saveBtn').addEventListener('click', async () => {
  const apiUrl = document.getElementById('apiUrl').value.trim().replace(/\/+$/, '') || DEFAULT_API_URL;
  const apiKey = document.getElementById('apiKey').value.trim();
  await chrome.storage.local.set({ apiUrl, apiKey });

  document.getElementById('msg').textContent = 'Verifying key...';
  const res = await chrome.runtime.sendMessage({ type: 'VERIFY_KEY', apiUrl, apiKey });
  if (res?.ok) {
    document.getElementById('msg').textContent = `Connected as @${res.handle}`;
    await chrome.runtime.sendMessage({ type: 'FLUSH_NOW' });
  } else {
    document.getElementById('msg').textContent = res?.error || 'Verification failed';
  }
  await refresh();
});

document.getElementById('togglePauseBtn').addEventListener('click', async () => {
  const { paused } = await chrome.storage.local.get(['paused']);
  await chrome.storage.local.set({ paused: !paused });
  await refresh();
});

document.getElementById('testPingBtn').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'TEST_PING' });
  document.getElementById('msg').textContent = '+100 test tokens sent.';
  await refresh();
});

document.getElementById('flushBtn').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'FLUSH_NOW' });
  document.getElementById('msg').textContent = 'Flushed.';
  await refresh();
});

refresh();
