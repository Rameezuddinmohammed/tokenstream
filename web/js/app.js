import {
  LAYOUTS,
  PRESETS,
  FONT_PAIRINGS,
  INITIAL_TOOLS,
  RADIO_PRESETS,
  EQUIV_MODES,
  DEMO_PEERS
} from './config.js';
import {
  saveCustomBackdrop,
  loadCustomBackdrop,
  clearCustomBackdrop,
  loadCredentials,
  saveCredentials,
  loadStudioSettings,
  saveStudioSettings
} from './storage.js';
import {
  startSoundscape,
  stopSoundscape,
  setSoundscapeVolume,
  playVelocityTick,
  updateEqAnimationState
} from './audio.js';
import {
  encodeRemixConfig,
  decodeRemixConfig,
  buildRemixUrl,
  exportCanvasPng
} from './exporter.js';
import {
  computeRoomAggregate,
  renderRoomPanel
} from './rooms.js';
import {
  getApiConfig,
  isBackendConfigured,
  resetClient,
  getBadgeUrl,
  claimHandle,
  verifyApiKey,
  recordTokens,
  updateProfileMeta,
  fetchProfile,
  fetchEvents,
  resolvePlaylistOembed,
  fetchLeaderboard24h,
  fetchRoom,
  upsertRoom,
  subscribeRealtime
} from './api-client.js';

/* =========================================================================
   STATE
   ========================================================================= */
const TOOLS = INITIAL_TOOLS.map((t) => ({ ...t }));
const PEERS = DEMO_PEERS.map((p) => ({ ...p }));

const state = {
  activeView: 'studio', // 'studio' | 'leaderboard' | 'obs'
  leaderboardObs: false,
  frameMode: 'stream',  // 'stream' | 'banner' | 'transparent'
  obsChecker: false,
  layout: 'monolith',
  presetId: 'obsidian',
  customBgUrl: null,
  customBgImg: null,
  scrim: 24,
  blur: 0,
  grain: 6,
  inkMode: 'auto',
  fontIndex: 0,
  handle: '@studio',
  title: 'Shipping TokenStream v3',
  note: 'Building the live leaderboard & ambient soundscapes',
  autoStream: true,
  showHairline: true,
  showEquiv: true,
  equivMode: 'novels',
  showNowPlaying: true,
  showRankBadge: true,
  isSupporter: false,
  showWatermark: true,
  radioId: 'midnight',
  trackName: 'Midnight Coding Lo-Fi',
  soundPlaying: false,
  volume: 0.45,
  tokPerSec: 42,
  displayedTokens: 64820,
  targetTokens: 64820,
  lastMilestoneBucket: 6,
  currentRank: 7,
  totalUsers: 2500,
  lastRank: 7,
  // Live Backend & Co-Burn State
  liveConnected: false,
  remoteMode: false,
  remoteHandle: '',
  apiKey: '',
  lastPingAt: 0,
  authoritativeRank: null,
  liveLeaderboard: null,
  liveEvents: [],
  room: null,
  roomMembers: new Map()
};

/* =========================================================================
   UTILITIES
   ========================================================================= */
function computeTargetTokens() {
  if (state.room) {
    return computeRoomAggregate(state.room, state.roomMembers).combinedTotal;
  }
  return TOOLS.reduce((sum, t) => sum + (t.active ? t.tokens : 0), 0);
}

function fmt(n) {
  return Math.round(n || 0).toLocaleString('en-US');
}

function cleanHandle(raw) {
  return String(raw || '').trim().replace(/^@+/, '').toLowerCase();
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('opacity-0', 'translate-y-2');
  el.classList.add('opacity-100', 'translate-y-0');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    el.classList.add('opacity-0', 'translate-y-2');
    el.classList.remove('opacity-100', 'translate-y-0');
  }, 2200);
}

function showMilestone(msg) {
  const el = document.getElementById('milestoneBanner');
  if (!el) return;
  document.getElementById('milestoneText').textContent = msg;
  el.classList.remove('milestone-hidden');
  el.classList.add('milestone-visible');
  clearTimeout(window._milestoneTimer);
  window._milestoneTimer = setTimeout(() => {
    el.classList.remove('milestone-visible');
    el.classList.add('milestone-hidden');
  }, 3200);
}

function copyText(text, msg) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast(msg),
      () => fallbackCopy(text, msg)
    );
  } else {
    fallbackCopy(text, msg);
  }
}

function fallbackCopy(text, msg) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
  showToast(msg);
}

function getResolvedInk() {
  if (state.inkMode === 'light') return 'light';
  if (state.inkMode === 'dark') return 'dark';
  if (state.customBgUrl || state.frameMode === 'transparent') return 'light';
  const preset = PRESETS.find((p) => p.id === state.presetId);
  return preset ? preset.ink : 'light';
}

function persistLocalSettings() {
  if (state.remoteMode) return;
  saveStudioSettings({
    layout: state.layout,
    presetId: state.presetId,
    scrim: state.scrim,
    blur: state.blur,
    grain: state.grain,
    inkMode: state.inkMode,
    fontIndex: state.fontIndex,
    title: state.title,
    note: state.note,
    showHairline: state.showHairline,
    showEquiv: state.showEquiv,
    equivMode: state.equivMode,
    showNowPlaying: state.showNowPlaying,
    showRankBadge: state.showRankBadge,
    radioId: state.radioId,
    trackName: state.trackName
  });
}

let metaSyncTimer = null;
function scheduleMetaSync() {
  persistLocalSettings();
  if (!state.apiKey || !isBackendConfigured() || state.remoteMode) return;
  clearTimeout(metaSyncTimer);
  metaSyncTimer = setTimeout(() => {
    updateProfileMeta(state.apiKey, {
      activeNote: state.note,
      nowPlaying: { trackName: state.trackName, radioId: state.radioId, show: state.showNowPlaying },
      themeConfig: {
        layout: state.layout,
        presetId: state.presetId,
        scrim: state.scrim,
        blur: state.blur,
        grain: state.grain,
        inkMode: state.inkMode,
        fontIndex: state.fontIndex,
        title: state.title,
        showHairline: state.showHairline,
        showEquiv: state.showEquiv,
        equivMode: state.equivMode,
        showRankBadge: state.showRankBadge
      }
    });
  }, 600);
}

/* =========================================================================
   LEADERBOARD & RANKING
   ========================================================================= */
function getSortedLeaderboard() {
  if (Array.isArray(state.liveLeaderboard) && state.liveLeaderboard.length > 0) {
    const myClean = cleanHandle(state.remoteHandle || state.handle);
    return state.liveLeaderboard.map((row) => {
      const total = Math.max(1, Number(row.total_tokens || 0));
      const split = [
        Math.round((Number(row.claude_tokens || 0) / total) * 100),
        Math.round((Number(row.gemini_tokens || 0) / total) * 100),
        Math.round((Number(row.chatgpt_tokens || 0) / total) * 100),
        Math.round((Number(row.cli_tokens || 0) / total) * 100)
      ];
      return {
        handle: `@${row.handle}`,
        note: row.active_note || 'Burning tokens live',
        tokens: Number(row.total_tokens || 0),
        vel: Number(row.vel_per_min || 0),
        split,
        isSupporter: Boolean(row.is_supporter),
        isUser: row.handle === myClean
      };
    });
  }

  const total = Math.max(1, computeTargetTokens());
  const userSplit = TOOLS.map((t) => Math.round(((t.active ? t.tokens : 0) / total) * 100));
  const userRow = {
    handle: state.handle || '@studio',
    note: state.note || 'Live session',
    tokens: state.targetTokens,
    vel: state.autoStream ? state.tokPerSec * 60 : 0,
    split: userSplit,
    isSupporter: state.isSupporter,
    isUser: true
  };
  const all = [...PEERS.map((p) => ({ ...p, isUser: false })), userRow];
  all.sort((a, b) => b.tokens - a.tokens);
  return all;
}

function updateRankAndMilestones() {
  const sorted = getSortedLeaderboard();
  const idx = sorted.findIndex((r) => r.isUser);
  const newRank = idx >= 0 ? idx + 1 : (state.authoritativeRank || state.currentRank);

  if (newRank < state.lastRank && state.lastRank > 0) {
    showMilestone(`Climbed to #${newRank} Global!`);
  }
  state.currentRank = newRank;
  state.lastRank = newRank;

  const bucket = Math.floor(state.targetTokens / 10000);
  if (bucket > state.lastMilestoneBucket && state.lastMilestoneBucket >= 0) {
    state.lastMilestoneBucket = bucket;
    showMilestone(`+${bucket * 10}K Session Milestone`);
  }

  const denom = Math.max(state.totalUsers || 2500, newRank);
  const pct = Math.max(0.1, (newRank / denom) * 100).toFixed(1);
  const rankLabel = `#${newRank} GLOBAL · TOP ${pct}%`;

  document.querySelectorAll('.bind-rank-pill').forEach((el) => {
    el.textContent = rankLabel;
    el.style.display = state.showRankBadge ? '' : 'none';
  });
  const readout = document.getElementById('inspectorRankReadout');
  if (readout) readout.textContent = rankLabel;
}

/* =========================================================================
   RENDER INSPECTOR CONTROLS
   ========================================================================= */
function renderLayoutSelector() {
  const el = document.getElementById('layoutSelector');
  el.innerHTML = '';
  LAYOUTS.forEach((l) => {
    const active = state.layout === l.id;
    const btn = document.createElement('button');
    btn.className = `p-2.5 rounded-xl border text-left transition cursor-pointer ${
      active
        ? 'bg-[#1A1A20] border-[rgba(255,255,255,0.26)] text-[#F4F3EF]'
        : 'bg-[#121216] border-[rgba(255,255,255,0.07)] text-[#8A8A92] hover:text-[#D8D7D2]'
    }`;
    btn.innerHTML = `<div class="text-xs font-medium">${l.name}</div><div class="text-[10px] opacity-60 mt-0.5">${l.desc}</div>`;
    btn.addEventListener('click', () => {
      state.layout = l.id;
      applyLayout();
      renderLayoutSelector();
      scheduleMetaSync();
    });
    el.appendChild(btn);
  });
}

function renderPresetList() {
  const el = document.getElementById('presetList');
  el.innerHTML = '';
  PRESETS.forEach((p) => {
    const active = !state.customBgUrl && state.frameMode !== 'transparent' && state.presetId === p.id;
    const btn = document.createElement('button');
    btn.className = `flex items-center justify-between px-3 py-2 rounded-xl border transition cursor-pointer ${
      active
        ? 'bg-[#1A1A20] border-[rgba(255,255,255,0.24)] text-[#F4F3EF]'
        : 'bg-[#121216] border-[rgba(255,255,255,0.07)] text-[#9A9AA2] hover:text-[#F4F3EF]'
    }`;
    btn.innerHTML = `
      <div class="flex items-center gap-2.5">
        <span class="w-4 h-4 rounded-full border border-white/15 shrink-0" style="background:${p.swatch};"></span>
        <span class="text-xs">${p.name}</span>
      </div>
      ${active ? '<span class="w-1.5 h-1.5 rounded-full bg-[#F4F3EF]"></span>' : ''}
    `;
    btn.addEventListener('click', () => {
      state.presetId = p.id;
      if (state.frameMode === 'transparent') {
        state.frameMode = 'stream';
        applyFrameMode();
      }
      if (state.customBgUrl) {
        state.customBgUrl = null;
        state.customBgImg = null;
        clearCustomBackdrop();
        document.getElementById('clearBgBtn').classList.add('hidden');
      }
      if (p.id === 'parchment') {
        state.scrim = 0;
        document.getElementById('scrimSlider').value = 0;
        document.getElementById('scrimVal').textContent = '0%';
      } else if (state.scrim === 0) {
        state.scrim = 24;
        document.getElementById('scrimSlider').value = 24;
        document.getElementById('scrimVal').textContent = '24%';
      }
      applyBackdrop();
      renderPresetList();
      scheduleMetaSync();
    });
    el.appendChild(btn);
  });
}

function renderFontList() {
  const el = document.getElementById('fontList');
  el.innerHTML = '';
  FONT_PAIRINGS.forEach((f, idx) => {
    const active = state.fontIndex === idx;
    const btn = document.createElement('button');
    btn.className = `flex items-center justify-between px-3 py-2 rounded-xl border transition cursor-pointer ${
      active
        ? 'bg-[#1A1A20] border-[rgba(255,255,255,0.24)] text-[#F4F3EF]'
        : 'bg-[#121216] border-[rgba(255,255,255,0.07)] text-[#9A9AA2] hover:text-[#F4F3EF]'
    }`;
    btn.innerHTML = `<span class="text-xs" style="font-family:${f.display}">${f.name}</span><span class="text-[10px] font-mono-ibm opacity-50">Aa</span>`;
    btn.addEventListener('click', () => {
      state.fontIndex = idx;
      applyFontPairing();
      renderFontList();
      scheduleMetaSync();
    });
    el.appendChild(btn);
  });
}

function renderToolsList() {
  const el = document.getElementById('toolsList');
  el.innerHTML = '';
  TOOLS.forEach((t) => {
    const row = document.createElement('button');
    row.className = `flex items-center justify-between px-3 py-2 rounded-xl border transition cursor-pointer ${
      t.active
        ? 'bg-[#17171C] border-[rgba(255,255,255,0.16)] text-[#F4F3EF]'
        : 'bg-[#111115] border-[rgba(255,255,255,0.06)] text-[#6C6C74] hover:text-[#A8A8B0]'
    }`;
    row.innerHTML = `
      <div class="flex items-center gap-2.5">
        <span class="w-2 h-2 rounded-full" style="background:${t.color}; opacity:${t.active ? 1 : 0.3}"></span>
        <span class="text-xs font-medium">${t.name}</span>
      </div>
      <span class="text-[11px] font-mono-ibm tabular opacity-75">${t.active ? fmt(t.tokens) : 'OFF'}</span>
    `;
    row.addEventListener('click', () => {
      const activeCount = TOOLS.filter((x) => x.active).length;
      if (t.active && activeCount === 1) {
        showToast('Keep at least one AI tool active');
        return;
      }
      t.active = !t.active;
      if (t.active && t.tokens === 0 && !state.liveConnected) t.tokens = 2400;
      state.targetTokens = computeTargetTokens();
      renderToolsList();
      syncStageData();
      updateRankAndMilestones();
    });
    el.appendChild(row);
  });
}

function renderRadioPresets() {
  const el = document.getElementById('radioPresetList');
  el.innerHTML = '';
  RADIO_PRESETS.forEach((r) => {
    const active = state.radioId === r.id && state.trackName === r.name;
    const btn = document.createElement('button');
    btn.className = `flex items-center justify-between px-3 py-2 rounded-xl border transition cursor-pointer ${
      active
        ? 'bg-[#1A1A20] border-[rgba(255,255,255,0.24)] text-[#F4F3EF]'
        : 'bg-[#121216] border-[rgba(255,255,255,0.07)] text-[#9A9AA2] hover:text-[#F4F3EF]'
    }`;
    btn.innerHTML = `<span class="text-xs">${r.name}</span><span class="text-[10px] font-mono-ibm opacity-60">${active ? 'ACTIVE' : 'SELECT'}</span>`;
    btn.addEventListener('click', () => {
      state.radioId = r.id;
      state.trackName = r.name;
      if (state.soundPlaying) {
        startSoundscape(
          state,
          (playing) => { document.getElementById('soundscapeBtn').textContent = playing ? 'Mute' : 'Play'; },
          showToast
        );
      }
      renderRadioPresets();
      syncStageData();
      scheduleMetaSync();
    });
    el.appendChild(btn);
  });
}

function renderLeaderboard() {
  const rowsEl = document.getElementById('leaderboardRows');
  const sorted = getSortedLeaderboard();
  let totalVel = 0;
  rowsEl.innerHTML = '';

  const tagEl = document.getElementById('lbSourceTag');
  if (tagEl) {
    tagEl.textContent = Array.isArray(state.liveLeaderboard)
      ? 'LIVE 24H CLOUDFLARE EDGE FEED'
      : 'YOUTUBE & X BROADCAST (DEMO)';
  }

  sorted.forEach((item, i) => {
    totalVel += item.vel;
    const row = document.createElement('div');
    row.className = `grid grid-cols-12 items-center px-5 py-3.5 text-xs transition ${
      item.isUser ? 'bg-[#F4F3EF]/[0.07] border-l-2 border-emerald-400' : 'hover:bg-white/[0.02]'
    }`;

    const colors = ['#D97757', '#4E86F5', '#10A37F', '#A855F7'];
    const barHtml = item.split
      .map((p, idx) => `<div style="width:${p}%; background:${colors[idx]};" class="h-full"></div>`)
      .join('');

    row.innerHTML = `
      <div class="col-span-1 font-mono-ibm tabular ${i < 3 ? 'text-[#F4F3EF] font-medium' : 'text-[#8A8A92]'}">#${i + 1}</div>
      <div class="col-span-4 sm:col-span-3 flex items-center gap-2 min-w-0">
        <span class="font-mono-ibm truncate ${item.isUser ? 'text-emerald-300 font-medium' : 'text-[#F4F3EF]'}">${item.handle}</span>
        ${item.isSupporter ? '<span class="text-amber-300 text-[10px]">★</span>' : ''}
        ${item.isUser ? '<span class="px-1.5 py-0.5 rounded bg-emerald-400/15 text-emerald-300 text-[9px] font-mono-ibm">YOU</span>' : ''}
      </div>
      <div class="hidden sm:block sm:col-span-3 text-[#8A8A92] truncate pr-3">${item.note}</div>
      <div class="col-span-3 sm:col-span-2 pr-4">
        <div class="w-full h-1.5 rounded-full overflow-hidden flex bg-white/10">${barHtml}</div>
      </div>
      <div class="col-span-2 text-right font-mono-ibm tabular text-[#A8A8B0]">${fmt(item.vel)} <span class="text-[10px] opacity-50">/m</span></div>
      <div class="col-span-2 sm:col-span-1 text-right font-mono-ibm tabular text-[#F4F3EF] font-medium">${fmt(item.tokens)}</div>
    `;
    rowsEl.appendChild(row);
  });

  document.getElementById('lbGlobalVel').innerHTML = `${fmt(totalVel)} <span class="text-xs text-[#8A8A92]">tok/min</span>`;
}

/* =========================================================================
   APPLY VISUAL STATE TO STAGE
   ========================================================================= */
function applyFontPairing() {
  const f = FONT_PAIRINGS[state.fontIndex] || FONT_PAIRINGS[0];
  document.documentElement.style.setProperty('--active-display-font', f.display);
  document.documentElement.style.setProperty('--active-body-font', f.body);
}

function applyLayout() {
  document.querySelectorAll('.layout-view').forEach((el) => el.classList.add('hidden'));
  const target = document.getElementById(`layout-${state.layout}`);
  if (target) target.classList.remove('hidden');
  const found = LAYOUTS.find((l) => l.id === state.layout);
  document.getElementById('stageLayoutLabel').textContent = found ? found.name : '';
}

function applyBackdrop() {
  const frame = document.getElementById('liveFrame');
  const bgLayer = document.getElementById('backdropLayer');
  const scrimLayer = document.getElementById('scrimLayer');
  const grainLayer = document.getElementById('grainLayer');

  frame.classList.remove('checkerboard');
  const isTransparent = state.frameMode === 'transparent';

  if (isTransparent) {
    bgLayer.style.backgroundImage = 'none';
    bgLayer.style.background = 'transparent';
    if (state.activeView !== 'obs') frame.classList.add('checkerboard');
  } else if (state.customBgUrl) {
    bgLayer.style.background = 'none';
    bgLayer.style.backgroundImage = `url("${state.customBgUrl}")`;
    bgLayer.style.backgroundSize = 'cover';
    bgLayer.style.backgroundPosition = 'center';
  } else {
    const preset = PRESETS.find((p) => p.id === state.presetId) || PRESETS[0];
    bgLayer.style.backgroundImage = 'none';
    bgLayer.style.background = preset.css;
  }

  bgLayer.style.filter = state.blur > 0 ? `blur(${state.blur}px)` : 'none';
  bgLayer.style.transform = state.blur > 0 ? 'scale(1.06)' : 'scale(1)';

  scrimLayer.style.opacity = isTransparent ? '0' : (state.scrim / 100).toFixed(2);
  grainLayer.style.opacity = isTransparent ? '0' : (state.grain / 100).toFixed(2);

  const ink = getResolvedInk();
  frame.classList.toggle('ink-light', ink === 'light');
  frame.classList.toggle('ink-dark', ink === 'dark');

  document.querySelectorAll('.ink-btn').forEach((b) => {
    const active = b.dataset.ink === state.inkMode;
    b.className = active
      ? 'ink-btn py-1 rounded-md text-[11px] bg-[#25252C] text-[#F4F3EF] transition cursor-pointer'
      : 'ink-btn py-1 rounded-md text-[11px] text-[#8A8A92] hover:text-[#F4F3EF] transition cursor-pointer';
  });

  const isTrueObsTransparent = state.activeView === 'obs' && isTransparent;
  document.documentElement.classList.toggle('obs-transparent', isTrueObsTransparent);
  document.body.classList.toggle('obs-transparent', isTrueObsTransparent);
}

function applyFrameMode() {
  const frame = document.getElementById('liveFrame');
  const safeOverlay = document.getElementById('xSafeZone');
  const dimLabel = document.getElementById('stageDimensions');

  document.querySelectorAll('.frame-btn').forEach((b) => {
    const isMatch = b.dataset.frame === state.frameMode;
    b.className = isMatch
      ? 'frame-btn px-2.5 py-1 rounded-md transition cursor-pointer bg-[#232329] text-[#F4F3EF]'
      : 'frame-btn px-2.5 py-1 rounded-md transition cursor-pointer text-[#8A8A92] hover:text-[#F4F3EF]';
  });

  if (state.frameMode === 'banner') {
    frame.classList.remove('aspect-[16/9]');
    frame.classList.add('aspect-[3/1]');
    safeOverlay.classList.remove('hidden');
    dimLabel.textContent = '1500 × 500 · X BANNER';
  } else {
    frame.classList.remove('aspect-[3/1]');
    frame.classList.add('aspect-[16/9]');
    safeOverlay.classList.add('hidden');
    dimLabel.textContent = state.frameMode === 'transparent'
      ? '1920 × 1080 · OBS ALPHA (?overlay=1)'
      : '1920 × 1080 · 16:9';
  }
  applyBackdrop();
  renderPresetList();
}

function applySupporterUi() {
  const supporterPill = document.getElementById('supporterPill');
  const openBtn = document.getElementById('openUnlockModalBtn');
  const wrap = document.getElementById('toggleWatermarkWrap');
  const desc = document.getElementById('watermarkDesc');
  const checkbox = document.getElementById('showWatermarkCheckbox');

  if (state.isSupporter) {
    supporterPill.classList.remove('hidden');
    openBtn.classList.add('hidden');
    desc.textContent = 'Thank you for supporting TokenStream! Your watermark is unlocked and can be toggled anytime.';
    wrap.classList.remove('hidden');
    wrap.classList.add('flex');
    if (checkbox) checkbox.checked = state.showWatermark;
  } else {
    supporterPill.classList.add('hidden');
    openBtn.classList.remove('hidden');
    wrap.classList.add('hidden');
    wrap.classList.remove('flex');
  }
}

function syncStageData() {
  const activeTools = TOOLS.filter((t) => t.active);
  const total = Math.max(1, computeTargetTokens());

  document.querySelectorAll('.bind-title').forEach((el) => { el.textContent = state.title || 'Untitled'; });
  document.querySelectorAll('.bind-note').forEach((el) => { el.textContent = state.note || ''; });
  document.querySelectorAll('.bind-handle').forEach((el) => { el.textContent = state.handle || '@studio'; });
  document.querySelectorAll('.bind-rate').forEach((el) => {
    el.textContent = state.autoStream || state.liveConnected || state.remoteMode ? state.tokPerSec : 0;
  });
  document.querySelectorAll('.bind-track-name').forEach((el) => { el.textContent = state.trackName; });

  // Human-scale equivalent
  const equivDef = EQUIV_MODES.find((m) => m.id === state.equivMode) || EQUIV_MODES[0];
  const equivText = equivDef.format(state.targetTokens);
  document.querySelectorAll('.bind-equiv').forEach((el) => {
    el.textContent = equivText;
    el.style.display = state.showEquiv ? '' : 'none';
  });
  document.querySelectorAll('.equiv-btn').forEach((b) => {
    const active = b.dataset.equiv === state.equivMode;
    b.className = active
      ? 'equiv-btn py-1 rounded-md text-[10px] font-mono-ibm bg-[#25252C] text-[#F4F3EF] transition cursor-pointer'
      : 'equiv-btn py-1 rounded-md text-[10px] font-mono-ibm text-[#8A8A92] hover:text-[#F4F3EF] transition cursor-pointer';
  });

  // Context / Rate-limit hairline
  const hairlineWrap = document.getElementById('contextHairlineWrap');
  hairlineWrap.style.display = state.showHairline ? 'block' : 'none';
  const pctLimit = Math.min(100, ((state.targetTokens % 200000) / 200000) * 100);
  document.getElementById('contextHairlineFill').style.width = `${Math.max(6, pctLimit)}%`;

  // Now Playing & Watermark
  document.querySelectorAll('.bind-now-playing').forEach((el) => {
    el.style.display = state.showNowPlaying ? '' : 'none';
  });
  document.querySelectorAll('.bind-watermark').forEach((el) => {
    el.style.display = state.showWatermark ? '' : 'none';
  });

  const isLive = state.autoStream || state.liveConnected || state.remoteMode;
  document.querySelectorAll('.live-label').forEach((el) => { el.textContent = isLive ? 'LIVE' : 'IDLE'; });
  document.querySelectorAll('.live-dot').forEach((el) => {
    el.className = isLive
      ? 'live-dot w-1.5 h-1.5 rounded-full bg-emerald-400 breath-dot'
      : 'live-dot w-1.5 h-1.5 rounded-full bg-[#8A8A92]';
  });

  // Proportion bar
  const toolSum = Math.max(1, activeTools.reduce((s, t) => s + t.tokens, 0));
  const barHtml = activeTools
    .map((t) => `<div style="width:${(t.tokens / toolSum) * 100}%; background:${t.color};" class="h-full transition-all duration-500"></div>`)
    .join('');
  document.querySelectorAll('.bind-prop-bar').forEach((el) => { el.innerHTML = barHtml; });

  // Inline tools
  const inlineHtml = activeTools
    .map((t) => `
      <span class="inline-flex items-center gap-1.5">
        <span class="w-1.5 h-1.5 rounded-full" style="background:${t.color}"></span>
        <span>${t.name}</span>
        <span class="opacity-60">${fmt(t.tokens)}</span>
      </span>
    `)
    .join('');
  document.querySelectorAll('.bind-tools-inline').forEach((el) => { el.innerHTML = inlineHtml; });

  // Stacked tools
  const stackHtml = activeTools
    .slice(0, 4)
    .map((t) => `
      <div class="flex items-center justify-between gap-4">
        <span class="inline-flex items-center gap-1.5">
          <span class="w-1.5 h-1.5 rounded-full" style="background:${t.color}"></span>
          <span>${t.name}</span>
        </span>
        <span class="opacity-70">${fmt(t.tokens)}</span>
      </div>
    `)
    .join('');
  document.querySelectorAll('.bind-tools-stack').forEach((el) => { el.innerHTML = stackHtml; });

  if (state.room) {
    renderRoomPanel(state.room, state.roomMembers, fmt);
  } else {
    renderRoomPanel(null, state.roomMembers, fmt);
  }

  syncToggleButtons();
  updateEqAnimationState(state);
}

function syncToggleButtons() {
  const applyPill = (toggleId, knobId, on) => {
    const t = document.getElementById(toggleId);
    const k = document.getElementById(knobId);
    if (!t || !k) return;
    t.className = on
      ? 'w-9 h-5 rounded-full bg-[#F4F3EF] relative transition cursor-pointer'
      : 'w-9 h-5 rounded-full bg-[#27272E] relative transition cursor-pointer';
    k.className = on
      ? 'absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-[#0A0A0C] transition-all'
      : 'absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-[#8A8A92] transition-all';
  };
  applyPill('autoStreamToggle', 'autoStreamKnob', state.autoStream);
  applyPill('nowPlayingToggle', 'nowPlayingKnob', state.showNowPlaying);
  applyPill('rankBadgeToggle', 'rankBadgeKnob', state.showRankBadge);
  const dot = document.getElementById('sidebarLiveDot');
  if (dot) {
    dot.className = state.autoStream
      ? 'w-2 h-2 rounded-full bg-emerald-400 breath-dot'
      : 'w-2 h-2 rounded-full bg-[#686870]';
  }
}

function switchView(view) {
  state.activeView = view;
  document.querySelectorAll('.view-tab').forEach((btn) => {
    const active = btn.dataset.view === view;
    btn.className = active
      ? 'view-tab px-3 py-1 rounded-md text-xs font-medium transition cursor-pointer bg-[#F4F3EF] text-[#0A0A0C] flex items-center gap-1.5'
      : 'view-tab px-3 py-1 rounded-md text-xs font-medium transition cursor-pointer text-[#8A8A92] hover:text-[#F4F3EF] flex items-center gap-1.5';
  });

  document.body.classList.toggle('view-obs', view === 'obs');
  document.body.classList.toggle('leaderboard-obs', view === 'leaderboard' && state.leaderboardObs);
  document.getElementById('studioView').classList.toggle('hidden', view === 'leaderboard');
  document.getElementById('leaderboardView').classList.toggle('hidden', view !== 'leaderboard');

  applyBackdrop();
  if (view === 'leaderboard') renderLeaderboard();
}

/* =========================================================================
   60FPS ROLLING COUNTER & LIVE SIMULATION
   ========================================================================= */
function animateCounter() {
  const diff = state.targetTokens - state.displayedTokens;
  if (Math.abs(diff) > 0.5) {
    state.displayedTokens += diff * 0.14;
  } else {
    state.displayedTokens = state.targetTokens;
  }
  const formatted = fmt(state.displayedTokens);
  document.querySelectorAll('.bind-total').forEach((el) => {
    if (el.textContent !== formatted) el.textContent = formatted;
  });
  requestAnimationFrame(animateCounter);
}

function triggerBurst(manual = false, amountOverride = null) {
  const activeTools = TOOLS.filter((t) => t.active);
  if (!activeTools.length) return;
  const tool = activeTools[Math.floor(Math.random() * activeTools.length)];
  const delta = amountOverride !== null
    ? amountOverride
    : (manual ? Math.floor(850 + Math.random() * 1400) : Math.floor(40 + Math.random() * 140));

  // If live connected with an API key, send real RPC delta on manual burst!
  if (manual && state.liveConnected && state.apiKey && isBackendConfigured()) {
    sendPing(tool.id, delta);
    return;
  }

  tool.tokens += delta;
  state.targetTokens = computeTargetTokens();
  state.tokPerSec = manual ? Math.floor(80 + Math.random() * 75) : Math.floor(24 + Math.random() * 46);

  playVelocityTick(state, manual ? 1.4 : 0.7);
  renderToolsList();
  syncStageData();
  updateRankAndMilestones();
  if (state.activeView === 'leaderboard') renderLeaderboard();
}

setInterval(() => {
  if (state.autoStream && !state.liveConnected && !state.remoteMode && !state.room) {
    triggerBurst(false);
    PEERS.forEach((p) => { p.tokens += Math.floor(p.vel / 30); });
    if (state.activeView === 'leaderboard') renderLeaderboard();
    return;
  }

  // Smoothly decay live/remote tok/s back toward 0 when idle
  if ((state.liveConnected || state.remoteMode) && state.tokPerSec > 0) {
    const idleMs = Date.now() - (state.lastPingAt || 0);
    if (idleMs > 8000) {
      state.tokPerSec = Math.max(0, Math.floor(state.tokPerSec * 0.55));
      document.querySelectorAll('.bind-rate').forEach((el) => { el.textContent = state.tokPerSec; });
    }
  }
}, 2000);

/* =========================================================================
   LIVE CLOUDFLARE DATA SYNC & REALTIME
   ========================================================================= */
function applyThemeConfig(tc) {
  if (!tc || typeof tc !== 'object') return;
  if (tc.layout && LAYOUTS.some((l) => l.id === tc.layout)) { state.layout = tc.layout; applyLayout(); }
  if (tc.presetId && PRESETS.some((p) => p.id === tc.presetId)) { state.presetId = tc.presetId; }
  if (typeof tc.scrim === 'number') state.scrim = tc.scrim;
  if (typeof tc.blur === 'number') state.blur = tc.blur;
  if (typeof tc.grain === 'number') state.grain = tc.grain;
  if (tc.inkMode) state.inkMode = tc.inkMode;
  if (typeof tc.fontIndex === 'number') { state.fontIndex = tc.fontIndex; applyFontPairing(); }
  if (tc.title) { state.title = tc.title; document.getElementById('inputTitle').value = tc.title; }
  if (typeof tc.showHairline === 'boolean') state.showHairline = tc.showHairline;
  if (typeof tc.showEquiv === 'boolean') state.showEquiv = tc.showEquiv;
  if (tc.equivMode) state.equivMode = tc.equivMode;
  if (typeof tc.showRankBadge === 'boolean') state.showRankBadge = tc.showRankBadge;
  applyBackdrop();
}

function applyRemoteProfile(profile) {
  if (!profile) return;
  const prevTotal = state.targetTokens;
  const map = {
    claude: Number(profile.claude_tokens || 0),
    gemini: Number(profile.gemini_tokens || 0),
    chatgpt: Number(profile.chatgpt_tokens || 0),
    cli: Number(profile.cli_tokens || 0)
  };
  TOOLS.forEach((t) => {
    if (map[t.id] !== undefined) t.tokens = map[t.id];
  });

  state.handle = `@${profile.handle}`;
  document.getElementById('inputHandle').value = state.handle;

  if (profile.active_note) {
    state.note = profile.active_note;
    document.getElementById('inputNote').value = state.note;
  }
  if (profile.now_playing?.trackName) {
    state.trackName = profile.now_playing.trackName;
    if (profile.now_playing.show !== undefined) state.showNowPlaying = Boolean(profile.now_playing.show);
  }
  if (profile.is_supporter) {
    const justUnlocked = !state.isSupporter;
    state.isSupporter = true;
    state.showWatermark = false;
    applySupporterUi();
    if (justUnlocked && state.liveConnected) showMilestone('★ Supporter Unlocked');
  }

  if (profile.theme_config && state.remoteMode) {
    applyThemeConfig(profile.theme_config);
  }

  const nextTotal = Number(profile.total_tokens || computeTargetTokens());
  const delta = Number(profile._delta || (nextTotal - prevTotal));
  if (delta > 0) {
    state.lastPingAt = Date.now();
    state.tokPerSec = Math.max(1, Math.min(450, Math.round(delta / 4)));
    playVelocityTick(state, 1.1);
  } else if (typeof profile.vel_per_min === 'number') {
    state.tokPerSec = Math.round(profile.vel_per_min / 60);
    if (state.tokPerSec > 0) state.lastPingAt = Date.now();
  }
  state.targetTokens = nextTotal;
  renderToolsList();
  syncStageData();
}

function renderLiveEvents() {
  const card = document.getElementById('liveEventsCard');
  const list = document.getElementById('liveEventsList');
  if (!card || !list) return;

  if (!state.liveConnected || !state.apiKey) {
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');

  if (!state.liveEvents.length) {
    list.innerHTML = '<span class="text-[#686870]">No events yet. Send a test ping or prompt in Claude/Gemini/ChatGPT.</span>';
    return;
  }

  const colors = { claude: '#D97757', gemini: '#4E86F5', chatgpt: '#10A37F', cli: '#A855F7' };
  list.innerHTML = state.liveEvents
    .slice(0, 8)
    .map((ev) => {
      const agoSec = Math.max(1, Math.round((Date.now() - Number(ev.created_at || Date.now())) / 1000));
      const agoLabel = agoSec < 60 ? `${agoSec}s` : `${Math.round(agoSec / 60)}m`;
      const dotColor = colors[ev.platform] || '#34D399';
      return `
        <div class="flex items-center justify-between py-1 border-b border-white/[0.04] last:border-none">
          <span class="inline-flex items-center gap-2">
            <span class="w-1.5 h-1.5 rounded-full" style="background:${dotColor}"></span>
            <span class="uppercase text-[#E4E3DF]">${ev.platform}</span>
          </span>
          <span>+${fmt(ev.tokens)} <span class="text-[#686870] ml-1">${agoLabel} ago</span></span>
        </div>
      `;
    })
    .join('');
}

async function refreshLiveBackend() {
  if (!isBackendConfigured()) {
    updateConnectionUi();
    return;
  }

  const lb = await fetchLeaderboard24h(50);
  if (Array.isArray(lb)) {
    state.liveLeaderboard = lb;
    state.totalUsers = Math.max(lb.length, 1);
  }

  if (state.room) {
    const res = await fetchRoom(state.room.room_code);
    if (res) {
      state.room = res.room;
      if (state.remoteMode && res.room.theme_config) applyThemeConfig(res.room.theme_config);
      state.roomMembers.clear();
      res.members.forEach((m) => state.roomMembers.set(m.handle, m));
      const agg = computeRoomAggregate(state.room, state.roomMembers);
      TOOLS.forEach((t) => { t.tokens = agg.platformTotals[t.id] || 0; });
      state.targetTokens = agg.combinedTotal;
      state.title = state.room.title || `Room ${state.room.room_code}`;
      state.handle = `${res.members.length} builders`;
      state.note = state.room.member_handles.map((h) => `@${h}`).join(' · ');
      state.tokPerSec = Math.round((res.combined_vel_per_min || 0) / 60);
      if (state.tokPerSec > 0) state.lastPingAt = Date.now();
    }
  } else {
    const targetHandle = cleanHandle(state.remoteMode ? state.remoteHandle : (state.liveConnected ? state.handle : ''));
    if (targetHandle) {
      const [prof, events] = await Promise.all([
        fetchProfile(targetHandle),
        state.liveConnected ? fetchEvents(targetHandle, 10) : Promise.resolve([])
      ]);
      if (prof) {
        applyRemoteProfile(prof);
        state.authoritativeRank = prof._rank || 1;
        state.currentRank = prof._rank || 1;
        state.totalUsers = prof._totalUsers || 1;
      }
      state.liveEvents = events;
    }
  }

  updateConnectionUi();
  renderLiveEvents();
  syncStageData();
  updateRankAndMilestones();
  if (state.activeView === 'leaderboard') renderLeaderboard();

  subscribeRealtime({
    handle: state.remoteMode ? state.remoteHandle : state.handle,
    roomCode: state.room?.room_code,
    onProfileChange: async (newProf) => {
      if (state.room && state.room.member_handles?.includes(newProf.handle)) {
        state.roomMembers.set(newProf.handle, newProf);
        const agg = computeRoomAggregate(state.room, state.roomMembers);
        TOOLS.forEach((t) => { t.tokens = agg.platformTotals[t.id] || 0; });
        state.targetTokens = agg.combinedTotal;
        if (newProf._delta > 0) {
          state.lastPingAt = Date.now();
          state.tokPerSec = Math.max(1, Math.round(newProf._delta / 4));
          playVelocityTick(state, 1.0);
        }
        syncStageData();
      } else if (newProf.handle === cleanHandle(state.remoteMode ? state.remoteHandle : state.handle)) {
        applyRemoteProfile(newProf);
        if (state.liveConnected) {
          state.liveEvents = await fetchEvents(newProf.handle, 10);
          renderLiveEvents();
        }
      }
      const updatedLb = await fetchLeaderboard24h(50);
      if (Array.isArray(updatedLb)) {
        state.liveLeaderboard = updatedLb;
        updateRankAndMilestones();
        if (state.activeView === 'leaderboard') renderLeaderboard();
      }
    },
    onRoomChange: async (newRoom) => {
      state.room = newRoom;
      await refreshLiveBackend();
    }
  });
}

async function sendPing(platform, tokens) {
  if (!state.apiKey) {
    showToast('Claim a @handle or paste an API key first');
    return;
  }
  const res = await recordTokens(state.apiKey, platform, tokens);
  if (!res?.ok) {
    showToast(res?.error || 'Ping failed');
    return;
  }
  state.tokPerSec = Math.max(24, Math.round(tokens / 4));
  playVelocityTick(state, 1.3);
  showToast(`+${fmt(tokens)} ${platform.toUpperCase()} tokens recorded`);
  await refreshLiveBackend();
}

/* =========================================================================
   CONNECT DRAWER & BADGE SNIPPET
   ========================================================================= */
function updateConnectionUi() {
  const { url } = getApiConfig();
  const configured = isBackendConfigured();
  const dot = document.getElementById('connectStatusDot');
  const label = document.getElementById('connectBtnLabel');
  const sbBadge = document.getElementById('backendConfigBadge');
  const syncBadge = document.getElementById('stageSyncBadge');

  const apiUrlEl = document.getElementById('apiUrlInput');
  if (apiUrlEl) apiUrlEl.value = url;

  if (sbBadge) {
    sbBadge.textContent = configured ? 'CONNECTED' : 'NOT SET';
    sbBadge.className = configured
      ? 'text-[10px] font-mono-ibm text-emerald-400'
      : 'text-[10px] font-mono-ibm text-[#8A8A92]';
  }

  if (state.liveConnected && state.apiKey) {
    dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-400 breath-dot';
    label.textContent = state.handle;
    syncBadge.textContent = 'REALTIME LIVE';
    syncBadge.className = 'hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-400/10 border border-emerald-400/30 text-[10px] text-emerald-300';
  } else if (configured) {
    dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-400';
    label.textContent = 'Connect';
    syncBadge.textContent = state.remoteMode ? 'REMOTE LIVE' : 'EDGE READY';
    syncBadge.className = 'hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#121216] border border-white/10 text-[10px] text-[#B8B8C0]';
  } else {
    dot.className = 'w-1.5 h-1.5 rounded-full bg-[#8A8A92]';
    label.textContent = 'Connect';
    syncBadge.textContent = 'DEMO';
    syncBadge.className = 'hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#121216] border border-white/10 text-[10px] text-[#8A8A92]';
  }

  const keyCard = document.getElementById('activeKeyCard');
  if (state.apiKey) {
    keyCard.classList.remove('hidden');
    document.getElementById('connectedHandleDisplay').textContent = state.handle;
    document.getElementById('activeApiKeyDisplay').value = state.apiKey;
    document.getElementById('cliQuickCmd').textContent = `npx tokenstream-cli --key ${state.apiKey}`;
  } else {
    keyCard.classList.add('hidden');
  }

  const handleSlug = cleanHandle(state.handle) || 'studio';
  const badgeUrl = getBadgeUrl(handleSlug, 'dark');
  document.getElementById('badgeSnippetPreview').textContent = `[![TokenStream](${badgeUrl})](${window.location.origin}/?user=${handleSlug})`;
}

/* =========================================================================
   CUSTOM BACKGROUND UPLOAD (INDEXEDDB)
   ========================================================================= */
function applyLoadedImageDataUrl(dataUrl, fileName, persist = true) {
  const img = new Image();
  img.onload = () => {
    state.customBgUrl = dataUrl;
    state.customBgImg = img;
    if (state.frameMode === 'transparent') {
      state.frameMode = 'stream';
      applyFrameMode();
    }
    document.getElementById('clearBgBtn').classList.remove('hidden');
    document.getElementById('dropZoneLabel').innerHTML = `
      <span class="text-xs text-[#F4F3EF] truncate max-w-[220px]">${fileName || 'Custom Background'}</span>
      <span class="text-[10px] text-[#8A8A92]">Saved in IndexedDB · Click to replace</span>
    `;
    applyBackdrop();
    renderPresetList();
    if (persist) {
      saveCustomBackdrop({ dataUrl, name: fileName || 'custom-backdrop' });
      showToast('Background saved locally');
    }
  };
  img.src = dataUrl;
}

function handleImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('Please upload a JPG, PNG, WebP, or GIF image');
    return;
  }
  const reader = new FileReader();
  reader.onload = (e) => applyLoadedImageDataUrl(e.target.result, file.name, true);
  reader.readAsDataURL(file);
}

/* =========================================================================
   OBS & REMIX URL BUILDERS
   ========================================================================= */
function buildObsUrl() {
  const base = `${window.location.origin}${window.location.pathname}`;
  const params = new URLSearchParams();
  if (state.room) {
    params.set('room', state.room.room_code);
  } else {
    params.set('user', cleanHandle(state.handle) || 'studio');
  }
  params.set('obs', '1');
  if (state.frameMode === 'transparent') params.set('overlay', '1');
  params.set('layout', state.layout);
  params.set('rank', state.showRankBadge ? '1' : '0');
  params.set('music', state.showNowPlaying ? '1' : '0');
  return `${base}?${params.toString()}`;
}

/* =========================================================================
   EVENT LISTENERS
   ========================================================================= */
function bindEvents() {
  // Top 3-View Switcher
  document.querySelectorAll('.view-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.leaderboardObs = false;
      switchView(btn.dataset.view);
    });
  });
  document.getElementById('exitObsBtn').addEventListener('click', () => {
    state.leaderboardObs = false;
    switchView('studio');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (state.activeView === 'obs' || state.leaderboardObs)) {
      state.leaderboardObs = false;
      switchView('studio');
    }
  });
  document.getElementById('obsToggleCheckerBtn').addEventListener('click', (e) => {
    state.obsChecker = !state.obsChecker;
    document.body.classList.toggle('obs-checker', state.obsChecker);
    e.target.textContent = `?overlay=1 Checker: ${state.obsChecker ? 'ON' : 'OFF'}`;
  });

  // Inspector Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.remove('border-[#F4F3EF]', 'text-[#F4F3EF]');
        b.classList.add('border-transparent', 'text-[#8A8A92]');
      });
      btn.classList.add('border-[#F4F3EF]', 'text-[#F4F3EF]');
      btn.classList.remove('border-transparent', 'text-[#8A8A92]');
      document.querySelectorAll('.tab-content').forEach((c) => c.classList.add('hidden'));
      document.getElementById(`tab-${target}`).classList.remove('hidden');
    });
  });

  // Frame Mode
  document.querySelectorAll('.frame-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.frameMode = btn.dataset.frame;
      applyFrameMode();
    });
  });

  // Copy OBS URL, Remix URL, Export PNG & Inspector Toggle
  document.getElementById('copyObsUrlBtn').addEventListener('click', () => copyText(buildObsUrl(), 'OBS Browser Source URL copied'));
  document.getElementById('obsCopyInlineBtn').addEventListener('click', () => copyText(buildObsUrl(), 'OBS Browser Source URL copied'));
  document.getElementById('copyRemixBtn').addEventListener('click', () => copyText(buildRemixUrl(state), '1-Click Theme Remix URL copied'));
  document.getElementById('sidebarCopyRemixBtn').addEventListener('click', () => copyText(buildRemixUrl(state), '1-Click Theme Remix URL copied'));
  document.getElementById('exportPngBtn').addEventListener('click', () => {
    exportCanvasPng({ state, tools: TOOLS, getResolvedInk, fmt, showToast });
  });
  document.getElementById('toggleInspectorBtn').addEventListener('click', () => {
    document.getElementById('inspectorPanel').classList.toggle('hidden');
  });

  // Custom Background Upload
  const dropZone = document.getElementById('dropZone');
  const bgFileInput = document.getElementById('bgFileInput');
  dropZone.addEventListener('click', () => bgFileInput.click());
  bgFileInput.addEventListener('change', (e) => { if (e.target.files[0]) handleImageFile(e.target.files[0]); });
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('border-white/50', 'bg-[#1A1A20]'); });
  dropZone.addEventListener('dragleave', () => { dropZone.classList.remove('border-white/50', 'bg-[#1A1A20]'); });
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('border-white/50', 'bg-[#1A1A20]');
    if (e.dataTransfer.files[0]) handleImageFile(e.dataTransfer.files[0]);
  });
  document.getElementById('clearBgBtn').addEventListener('click', () => {
    state.customBgUrl = null;
    state.customBgImg = null;
    bgFileInput.value = '';
    clearCustomBackdrop();
    document.getElementById('clearBgBtn').classList.add('hidden');
    document.getElementById('dropZoneLabel').innerHTML = `
      <svg class="w-5 h-5 text-[#8A8A92]" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5"/>
      </svg>
      <span class="text-xs text-[#E4E3DF]">Upload or drop image</span>
      <span class="text-[10px] text-[#787880]">Saved locally in IndexedDB</span>
    `;
    applyBackdrop();
    renderPresetList();
  });

  // Treatment Sliders & Ink
  document.getElementById('scrimSlider').addEventListener('input', (e) => {
    state.scrim = Number(e.target.value);
    document.getElementById('scrimVal').textContent = `${state.scrim}%`;
    applyBackdrop();
    scheduleMetaSync();
  });
  document.getElementById('blurSlider').addEventListener('input', (e) => {
    state.blur = Number(e.target.value);
    document.getElementById('blurVal').textContent = `${state.blur}px`;
    applyBackdrop();
    scheduleMetaSync();
  });
  document.getElementById('grainSlider').addEventListener('input', (e) => {
    state.grain = Number(e.target.value);
    document.getElementById('grainVal').textContent = `${state.grain}%`;
    applyBackdrop();
    scheduleMetaSync();
  });
  document.querySelectorAll('.ink-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.inkMode = btn.dataset.ink;
      document.querySelectorAll('.ink-btn').forEach((b) => {
        b.className = 'ink-btn py-1 rounded-md text-[11px] text-[#8A8A92] hover:text-[#F4F3EF] transition cursor-pointer';
      });
      btn.className = 'ink-btn py-1 rounded-md text-[11px] bg-[#25252C] text-[#F4F3EF] transition cursor-pointer';
      applyBackdrop();
      scheduleMetaSync();
    });
  });

  // Identity Inputs
  document.getElementById('inputHandle').addEventListener('input', (e) => {
    state.handle = e.target.value;
    syncStageData();
    updateConnectionUi();
  });
  document.getElementById('inputTitle').addEventListener('input', (e) => {
    state.title = e.target.value;
    syncStageData();
    scheduleMetaSync();
  });
  document.getElementById('inputNote').addEventListener('input', (e) => {
    state.note = e.target.value;
    syncStageData();
    scheduleMetaSync();
  });
  document.getElementById('toggleHairline').addEventListener('change', (e) => {
    state.showHairline = e.target.checked;
    syncStageData();
    scheduleMetaSync();
  });
  document.getElementById('toggleEquiv').addEventListener('change', (e) => {
    state.showEquiv = e.target.checked;
    syncStageData();
    scheduleMetaSync();
  });

  // Human-Scale Equivalents mode switcher & click-to-cycle
  document.querySelectorAll('.equiv-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.equivMode = btn.dataset.equiv;
      syncStageData();
      scheduleMetaSync();
    });
  });
  document.querySelectorAll('.bind-equiv').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = EQUIV_MODES.findIndex((m) => m.id === state.equivMode);
      state.equivMode = EQUIV_MODES[(idx + 1) % EQUIV_MODES.length].id;
      syncStageData();
      scheduleMetaSync();
    });
  });

  // Live Engine Controls
  document.getElementById('autoStreamToggle').addEventListener('click', () => {
    state.autoStream = !state.autoStream;
    document.getElementById('autoStreamToggle').className = state.autoStream
      ? 'w-9 h-5 rounded-full bg-[#F4F3EF] relative transition cursor-pointer'
      : 'w-9 h-5 rounded-full bg-[#27272E] relative transition cursor-pointer';
    document.getElementById('autoStreamKnob').className = state.autoStream
      ? 'absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-[#0A0A0C] transition-all'
      : 'absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-[#8A8A92] transition-all';
    document.getElementById('sidebarLiveDot').className = state.autoStream
      ? 'w-2 h-2 rounded-full bg-emerald-400 breath-dot'
      : 'w-2 h-2 rounded-full bg-[#686870]';
    syncStageData();
  });
  document.getElementById('stageBurstBtn').addEventListener('click', () => triggerBurst(true));
  document.getElementById('sidebarBurstBtn').addEventListener('click', () => triggerBurst(true));
  document.getElementById('lbBoostSelfBtn').addEventListener('click', () => {
    triggerBurst(true, 8000);
    if (!state.liveConnected) showToast('+8,000 tokens burned');
  });
  document.getElementById('resetSessionBtn').addEventListener('click', () => {
    if (state.liveConnected) {
      showToast('Live counter cannot be reset locally');
      return;
    }
    TOOLS.forEach((t) => { if (t.active) t.tokens = 0; });
    state.targetTokens = 0;
    state.displayedTokens = 0;
    state.lastMilestoneBucket = 0;
    renderToolsList();
    syncStageData();
    updateRankAndMilestones();
    showToast('Session reset');
  });

  // Co-Burn Room Builder
  document.getElementById('launchRoomBtn').addEventListener('click', async () => {
    const code = document.getElementById('roomCodeInput').value.trim().toLowerCase();
    const rawMembers = document.getElementById('roomMembersInput').value
      .split(',')
      .map((s) => cleanHandle(s))
      .filter(Boolean);

    if (!code) {
      showToast('Enter a room code (e.g. weekend-ship)');
      return;
    }
    if (rawMembers.length < 2 || rawMembers.length > 6) {
      showToast('Enter 2 to 6 @handles separated by commas');
      return;
    }

    if (isBackendConfigured()) {
      const roomTheme = {
        layout: state.layout,
        presetId: state.presetId,
        scrim: state.scrim,
        blur: state.blur,
        grain: state.grain,
        inkMode: state.inkMode,
        fontIndex: state.fontIndex,
        title: state.title
      };
      const res = await upsertRoom(code, state.title || `Room ${code}`, rawMembers, roomTheme);
      if (!res?.ok) {
        showToast(res?.error || 'Could not create room');
        return;
      }
      state.room = res.room;
      state.autoStream = false;
      document.getElementById('exitRoomBtn').classList.remove('hidden');
      await refreshLiveBackend();
      showToast(`Co-Burn Room "${code}" active`);
    } else {
      // Offline preview room
      state.room = { room_code: code, title: state.title || `Room ${code}`, member_handles: rawMembers };
      state.roomMembers.clear();
      rawMembers.forEach((h, idx) => {
        state.roomMembers.set(h, {
          handle: h,
          total_tokens: 18000 + idx * 9400,
          claude_tokens: 9000 + idx * 3000,
          gemini_tokens: 5000 + idx * 2400,
          chatgpt_tokens: 2500 + idx * 2000,
          cli_tokens: 1500 + idx * 2000,
          is_supporter: idx === 0
        });
      });
      state.targetTokens = computeTargetTokens();
      document.getElementById('exitRoomBtn').classList.remove('hidden');
      syncStageData();
      showToast(`Preview Co-Burn Room "${code}" active`);
    }
  });

  document.getElementById('copyRoomObsBtn').addEventListener('click', () => {
    const code = document.getElementById('roomCodeInput').value.trim().toLowerCase() || state.room?.room_code;
    if (!code) {
      showToast('Enter or open a room first');
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}&obs=1`;
    copyText(url, 'Co-Burn Room OBS URL copied');
  });

  document.getElementById('exitRoomBtn').addEventListener('click', () => {
    state.room = null;
    state.roomMembers.clear();
    document.getElementById('exitRoomBtn').classList.add('hidden');
    state.targetTokens = computeTargetTokens();
    syncStageData();
    showToast('Exited Co-Burn Room');
  });

  // Audio & Lo-Fi Controls
  document.getElementById('nowPlayingToggle').addEventListener('click', () => {
    state.showNowPlaying = !state.showNowPlaying;
    document.getElementById('nowPlayingToggle').className = state.showNowPlaying
      ? 'w-9 h-5 rounded-full bg-[#F4F3EF] relative transition cursor-pointer'
      : 'w-9 h-5 rounded-full bg-[#27272E] relative transition cursor-pointer';
    document.getElementById('nowPlayingKnob').className = state.showNowPlaying
      ? 'absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-[#0A0A0C] transition-all'
      : 'absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-[#8A8A92] transition-all';
    syncStageData();
    scheduleMetaSync();
  });
  document.getElementById('soundscapeBtn').addEventListener('click', () => {
    const btn = document.getElementById('soundscapeBtn');
    if (state.soundPlaying) {
      stopSoundscape(state, (p) => { btn.textContent = p ? 'Mute' : 'Play'; });
    } else {
      startSoundscape(state, (p) => { btn.textContent = p ? 'Mute' : 'Play'; }, showToast);
    }
  });
  document.getElementById('volumeSlider').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    state.volume = v / 100;
    document.getElementById('volVal').textContent = `${v}%`;
    setSoundscapeVolume(state.volume);
  });
  document.getElementById('connectPlaylistBtn').addEventListener('click', async () => {
    const raw = document.getElementById('playlistUrlInput').value.trim();
    if (!raw) {
      showToast('Paste a Spotify, YouTube, or SoundCloud link');
      return;
    }
    const btn = document.getElementById('connectPlaylistBtn');
    btn.textContent = '...';
    const res = await resolvePlaylistOembed(raw);
    btn.textContent = 'Link';

    let label = '';
    if (res?.ok && res.title) {
      label = `${res.provider} · ${res.title}`;
    } else if (raw.includes('spotify')) {
      label = 'Spotify · Deep Focus Mix';
    } else if (raw.includes('youtu')) {
      label = 'YouTube · Lo-Fi Live Radio';
    } else if (raw.includes('soundcloud')) {
      label = 'SoundCloud · Ambient Tape';
    } else {
      label = raw.slice(0, 32);
    }

    state.trackName = label;
    state.showNowPlaying = true;
    renderRadioPresets();
    syncStageData();
    scheduleMetaSync();
    showToast(`Linked: ${label}`);
  });

  // Global Rank & $1 Watermark Unlock
  document.getElementById('rankBadgeToggle').addEventListener('click', () => {
    state.showRankBadge = !state.showRankBadge;
    document.getElementById('rankBadgeToggle').className = state.showRankBadge
      ? 'w-9 h-5 rounded-full bg-[#F4F3EF] relative transition cursor-pointer'
      : 'w-9 h-5 rounded-full bg-[#27272E] relative transition cursor-pointer';
    document.getElementById('rankBadgeKnob').className = state.showRankBadge
      ? 'absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-[#0A0A0C] transition-all'
      : 'absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-[#8A8A92] transition-all';
    updateRankAndMilestones();
    scheduleMetaSync();
  });
  document.getElementById('jumpLeaderboardBtn').addEventListener('click', () => switchView('leaderboard'));

  const unlockModal = document.getElementById('unlockModal');
  document.getElementById('openUnlockModalBtn').addEventListener('click', () => unlockModal.classList.remove('hidden'));
  document.getElementById('closeUnlockModalBtn').addEventListener('click', () => unlockModal.classList.add('hidden'));
  unlockModal.addEventListener('click', (e) => { if (e.target === unlockModal) unlockModal.classList.add('hidden'); });

  document.getElementById('verifySupporterBtn').addEventListener('click', async () => {
    const targetHandle = cleanHandle(state.handle);
    if (!targetHandle || !isBackendConfigured()) {
      showToast('Claim or connect your @handle first');
      return;
    }
    const prof = await fetchProfile(targetHandle);
    if (prof?.is_supporter) {
      state.isSupporter = true;
      state.showWatermark = false;
      unlockModal.classList.add('hidden');
      applySupporterUi();
      syncStageData();
      showMilestone('★ Supporter Verified — Watermark Removed');
    } else {
      showToast(`Tip $1 with @${targetHandle} in your BMAC note, then verify`);
    }
  });

  document.getElementById('showWatermarkCheckbox').addEventListener('change', (e) => {
    state.showWatermark = e.target.checked;
    syncStageData();
  });

  // Connect Drawer
  const drawerOverlay = document.getElementById('connectDrawerOverlay');
  document.getElementById('openConnectDrawerBtn').addEventListener('click', async () => {
    updateConnectionUi();
    renderLiveEvents();
    drawerOverlay.classList.remove('hidden');
    if (state.liveConnected && state.apiKey) {
      state.liveEvents = await fetchEvents(cleanHandle(state.handle), 10);
      renderLiveEvents();
    }
  });
  document.getElementById('closeConnectDrawerBtn').addEventListener('click', () => drawerOverlay.classList.add('hidden'));
  drawerOverlay.addEventListener('click', (e) => { if (e.target === drawerOverlay) drawerOverlay.classList.add('hidden'); });

  document.getElementById('saveBackendConfigBtn').addEventListener('click', async () => {
    const apiUrl = document.getElementById('apiUrlInput').value.trim().replace(/\/+$/, '');
    const creds = loadCredentials();
    saveCredentials({ ...creds, apiUrl });
    resetClient();
    showToast('Edge API config saved — connecting...');
    await refreshLiveBackend();
  });

  document.getElementById('claimHandleBtn').addEventListener('click', async () => {
    const raw = document.getElementById('claimHandleInput').value;
    const res = await claimHandle(raw);
    if (!res?.ok) {
      showToast(res?.error || 'Could not claim handle');
      return;
    }
    state.handle = `@${res.handle}`;
    state.apiKey = res.api_key;
    state.liveConnected = true;
    state.autoStream = false;
    state.tokPerSec = 0;
    state.lastPingAt = 0;
    state.targetTokens = 0;
    state.displayedTokens = 0;
    TOOLS.forEach((t) => { t.tokens = 0; });

    const creds = loadCredentials();
    saveCredentials({ ...creds, handle: res.handle, apiKey: res.api_key });
    document.getElementById('inputHandle').value = state.handle;
    showToast(`Claimed @${res.handle} — copy your secret API key!`);
    await refreshLiveBackend();
  });

  document.getElementById('restoreApiKeyBtn').addEventListener('click', async () => {
    const key = document.getElementById('restoreApiKeyInput').value.trim();
    if (!key) {
      showToast('Paste your API key UUID');
      return;
    }
    const res = await verifyApiKey(key);
    if (!res?.ok) {
      showToast(res?.error || 'Invalid API key');
      return;
    }
    state.handle = `@${res.handle}`;
    state.apiKey = key;
    state.liveConnected = true;
    state.autoStream = false;
    const creds = loadCredentials();
    saveCredentials({ ...creds, handle: res.handle, apiKey: key });
    applyRemoteProfile(res.profile);
    showToast(`Reconnected @${res.handle}`);
    await refreshLiveBackend();
  });

  document.getElementById('copyApiKeyBtn').addEventListener('click', () => {
    if (state.apiKey) copyText(state.apiKey, 'Secret API key copied');
  });

  document.getElementById('disconnectHandleBtn').addEventListener('click', () => {
    const creds = loadCredentials();
    saveCredentials({ apiUrl: creds.apiUrl || '' });
    state.apiKey = '';
    state.liveConnected = false;
    state.liveEvents = [];
    state.authoritativeRank = null;
    state.handle = '@studio';
    state.autoStream = true;
    state.isSupporter = false;
    state.showWatermark = true;
    state.tokPerSec = 42;
    TOOLS.forEach((t, idx) => { t.tokens = [28400, 19220, 10800, 6400][idx] || 0; });
    state.targetTokens = computeTargetTokens();
    state.displayedTokens = state.targetTokens;
    document.getElementById('inputHandle').value = state.handle;
    applySupporterUi();
    renderToolsList();
    renderLiveEvents();
    updateConnectionUi();
    syncStageData();
    updateRankAndMilestones();
    showToast('Switched back to local studio preview');
  });

  document.getElementById('refreshEventsBtn').addEventListener('click', async () => {
    if (!state.liveConnected) return;
    state.liveEvents = await fetchEvents(cleanHandle(state.handle), 10);
    renderLiveEvents();
    showToast('Telemetry refreshed');
  });

  document.getElementById('sendTestPingBtn').addEventListener('click', () => {
    const platform = document.getElementById('pingPlatformSelect').value;
    sendPing(platform, 250);
  });

  document.getElementById('copyBadgeMarkdownBtn').addEventListener('click', () => {
    const snippet = document.getElementById('badgeSnippetPreview').textContent;
    copyText(snippet, 'SVG Badge Markdown copied');
  });
}

/* =========================================================================
   BOOTSTRAP & URL MODE ROUTING
   ========================================================================= */
async function bootstrap() {
  const params = new URLSearchParams(window.location.search);
  const remixParam = params.get('remix');
  const userParam = params.get('user');
  const roomParam = params.get('room');
  const viewParam = params.get('view');
  const obsParam = params.get('obs');
  const overlayParam = params.get('overlay');
  const layoutParam = params.get('layout');
  const rankParam = params.get('rank');
  const musicParam = params.get('music');

  // 1. Load saved local studio settings (when not viewing a remote user/room)
  if (!userParam && !roomParam) {
    const saved = loadStudioSettings();
    Object.assign(state, saved);
  }

  // 2. Apply ?remix=<base64-config>
  if (remixParam) {
    const patch = decodeRemixConfig(remixParam);
    if (patch) {
      Object.assign(state, patch);
      showToast('Theme Remix loaded');
    }
  }

  // 3. Apply saved credentials if present
  const creds = loadCredentials();
  if (creds.apiKey && creds.handle && !userParam && !roomParam) {
    state.apiKey = creds.apiKey;
    state.handle = `@${cleanHandle(creds.handle)}`;
    state.liveConnected = isBackendConfigured();
    if (state.liveConnected) {
      state.autoStream = false;
      state.tokPerSec = 0;
    }
  }

  // 4. URL query overrides
  if (layoutParam && LAYOUTS.some((l) => l.id === layoutParam)) state.layout = layoutParam;
  if (rankParam !== null) state.showRankBadge = rankParam !== '0';
  if (musicParam !== null) state.showNowPlaying = musicParam !== '0';

  if (userParam) {
    state.remoteMode = true;
    state.remoteHandle = cleanHandle(userParam);
    state.handle = `@${state.remoteHandle}`;
    state.autoStream = false;
    state.tokPerSec = 0;
    TOOLS.forEach((t) => { t.tokens = 0; });
    state.targetTokens = 0;
    state.displayedTokens = 0;
  }

  if (roomParam) {
    state.remoteMode = true;
    state.autoStream = false;
    state.tokPerSec = 0;
    state.room = { room_code: roomParam.trim().toLowerCase(), title: `Room ${roomParam}`, member_handles: [] };
    document.getElementById('roomCodeInput').value = state.room.room_code;
    document.getElementById('exitRoomBtn').classList.remove('hidden');
  }

  if (overlayParam === '1') {
    state.frameMode = 'transparent';
  }

  // Sync form controls with initial state
  document.getElementById('inputHandle').value = state.handle;
  document.getElementById('inputTitle').value = state.title;
  document.getElementById('inputNote').value = state.note;
  document.getElementById('scrimSlider').value = state.scrim;
  document.getElementById('scrimVal').textContent = `${state.scrim}%`;
  document.getElementById('blurSlider').value = state.blur;
  document.getElementById('blurVal').textContent = `${state.blur}px`;
  document.getElementById('grainSlider').value = state.grain;
  document.getElementById('grainVal').textContent = `${state.grain}%`;
  document.getElementById('toggleHairline').checked = state.showHairline;
  document.getElementById('toggleEquiv').checked = state.showEquiv;

  // Load IndexedDB custom background if saved
  if (!userParam && !roomParam) {
    const savedBg = await loadCustomBackdrop();
    if (savedBg?.dataUrl) {
      applyLoadedImageDataUrl(savedBg.dataUrl, savedBg.name, false);
    }
  }

  applyFontPairing();
  renderLayoutSelector();
  renderPresetList();
  renderFontList();
  renderToolsList();
  renderRadioPresets();
  applyLayout();
  applyFrameMode();
  applySupporterUi();
  bindEvents();
  syncStageData();
  updateConnectionUi();
  updateRankAndMilestones();

  // Route initial view
  if (viewParam === 'leaderboard') {
    state.leaderboardObs = obsParam === '1';
    switchView('leaderboard');
  } else if (obsParam === '1' || viewParam === 'obs') {
    switchView('obs');
  } else {
    switchView('studio');
  }

  animateCounter();
  await refreshLiveBackend();
}

window.addEventListener('DOMContentLoaded', bootstrap);
