// =============================================================================
// Co-Burn Room Mode (?room=<code>&obs=1) — 2 to 6 Handles on One Canvas
// =============================================================================
import { MEMBER_COLORS } from './config.js';

export function computeRoomAggregate(room, membersMap) {
  const handles = room?.member_handles || [];
  const members = handles.map((h, idx) => {
    const clean = h.replace(/^@+/, '').toLowerCase();
    const prof = membersMap.get(clean);
    return {
      handle: `@${clean}`,
      cleanHandle: clean,
      color: MEMBER_COLORS[idx % MEMBER_COLORS.length],
      total_tokens: Number(prof?.total_tokens || 0),
      claude_tokens: Number(prof?.claude_tokens || 0),
      gemini_tokens: Number(prof?.gemini_tokens || 0),
      chatgpt_tokens: Number(prof?.chatgpt_tokens || 0),
      cli_tokens: Number(prof?.cli_tokens || 0),
      is_supporter: Boolean(prof?.is_supporter),
      active_note: prof?.active_note || ''
    };
  });

  const combinedTotal = members.reduce((s, m) => s + m.total_tokens, 0);
  const combinedClaude = members.reduce((s, m) => s + m.claude_tokens, 0);
  const combinedGemini = members.reduce((s, m) => s + m.gemini_tokens, 0);
  const combinedChatgpt = members.reduce((s, m) => s + m.chatgpt_tokens, 0);
  const combinedCli = members.reduce((s, m) => s + m.cli_tokens, 0);

  return {
    members,
    combinedTotal,
    platformTotals: {
      claude: combinedClaude,
      gemini: combinedGemini,
      chatgpt: combinedChatgpt,
      cli: combinedCli
    }
  };
}

export function renderRoomPanel(room, membersMap, fmt) {
  const panel = document.getElementById('coBurnRoomPanel');
  if (!panel) return;
  if (!room) {
    panel.classList.add('hidden');
    return;
  }

  panel.classList.remove('hidden');
  const { members, combinedTotal } = computeRoomAggregate(room, membersMap);
  const safeTotal = Math.max(1, combinedTotal);

  const barEl = document.getElementById('coBurnSplitBar');
  const listEl = document.getElementById('coBurnMemberList');
  const codeEl = document.getElementById('coBurnCodeLabel');

  if (codeEl) codeEl.textContent = `ROOM / ${room.room_code.toUpperCase()} · ${members.length} CREATORS`;

  if (barEl) {
    barEl.innerHTML = members
      .map((m) => {
        const pct = combinedTotal > 0 ? (m.total_tokens / safeTotal) * 100 : 100 / Math.max(1, members.length);
        return `<div style="width:${pct.toFixed(2)}%; background:${m.color};" class="h-full transition-all duration-500"></div>`;
      })
      .join('');
  }

  if (listEl) {
    listEl.innerHTML = members
      .map((m) => {
        const pct = combinedTotal > 0 ? Math.round((m.total_tokens / safeTotal) * 100) : 0;
        return `
          <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[10px] font-mono-ibm tabular"
               style="background: var(--c-glass); border-color: var(--c-glass-border); color: var(--c-ink);">
            <span class="inline-flex items-center gap-1.5 truncate">
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${m.color};"></span>
              <span class="truncate">${m.handle}${m.is_supporter ? ' ★' : ''}</span>
            </span>
            <span class="shrink-0 opacity-80">${fmt(m.total_tokens)} <span class="opacity-55">(${pct}%)</span></span>
          </div>
        `;
      })
      .join('');
  }
}
