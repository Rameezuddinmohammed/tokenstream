// =============================================================================
// Crisp PNG Exporter (All 4 Layouts) & 1-Click Theme Remix Links (?remix=...)
// =============================================================================
import { PRESETS, FONT_PAIRINGS, EQUIV_MODES, LAYOUTS, BRAND_DOMAIN } from './config.js';
import { computeRoomAggregate } from './rooms.js';

export function encodeRemixConfig(state) {
  const payload = {
    l: state.layout,
    p: state.presetId,
    s: state.scrim,
    b: state.blur,
    g: state.grain,
    i: state.inkMode,
    f: state.fontIndex,
    h: state.showHairline ? 1 : 0,
    e: state.showEquiv ? 1 : 0,
    em: state.equivMode,
    np: state.showNowPlaying ? 1 : 0,
    r: state.showRankBadge ? 1 : 0
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeRemixConfig(token) {
  try {
    const norm = token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = norm + '='.repeat((4 - (norm.length % 4)) % 4);
    const bin = atob(pad);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const data = JSON.parse(json);
    const patch = {};

    if (LAYOUTS.some((l) => l.id === data.l)) patch.layout = data.l;
    if (PRESETS.some((p) => p.id === data.p)) patch.presetId = data.p;
    if (typeof data.s === 'number') patch.scrim = Math.max(0, Math.min(85, data.s));
    if (typeof data.b === 'number') patch.blur = Math.max(0, Math.min(24, data.b));
    if (typeof data.g === 'number') patch.grain = Math.max(0, Math.min(20, data.g));
    if (['auto', 'light', 'dark'].includes(data.i)) patch.inkMode = data.i;
    if (typeof data.f === 'number' && FONT_PAIRINGS[data.f]) patch.fontIndex = data.f;
    if (data.h !== undefined) patch.showHairline = Boolean(data.h);
    if (data.e !== undefined) patch.showEquiv = Boolean(data.e);
    if (EQUIV_MODES.some((m) => m.id === data.em)) patch.equivMode = data.em;
    if (data.np !== undefined) patch.showNowPlaying = Boolean(data.np);
    if (data.r !== undefined) patch.showRankBadge = Boolean(data.r);

    return patch;
  } catch {
    return null;
  }
}

export function buildRemixUrl(state) {
  const base = `${window.location.origin}${window.location.pathname}`;
  const encoded = encodeRemixConfig(state);
  return `${base}?remix=${encoded}`;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function exportCanvasPng({ state, tools, getResolvedInk, fmt, showToast }) {
  try {
    await document.fonts?.ready;
  } catch {}

  const isBanner = state.frameMode === 'banner';
  const W = isBanner ? 1500 : 1920;
  const H = isBanner ? 500 : 1080;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 1. Background
  if (state.frameMode !== 'transparent') {
    if (state.customBgImg) {
      ctx.save();
      if (state.blur > 0) ctx.filter = `blur(${state.blur * 1.4}px)`;
      const img = state.customBgImg;
      const scale = Math.max(W / img.width, H / img.height) * (state.blur > 0 ? 1.06 : 1);
      ctx.drawImage(
        img,
        (W - img.width * scale) / 2,
        (H - img.height * scale) / 2,
        img.width * scale,
        img.height * scale
      );
      ctx.restore();
    } else {
      const preset = PRESETS.find((p) => p.id === state.presetId) || PRESETS[0];
      const grad = ctx.createRadialGradient(W * 0.5, H * 0.3, 40, W * 0.5, H * 0.5, W * 0.8);
      grad.addColorStop(0, preset.canvasStops[0]);
      grad.addColorStop(1, preset.canvasStops[1]);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }
    if (state.scrim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${state.scrim / 100})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // 2. Palette & Typography
  const isDark = getResolvedInk() === 'dark';
  const ink = isDark ? '#141413' : '#F4F3EF';
  const inkMuted = isDark ? 'rgba(20,20,19,0.64)' : 'rgba(244,243,239,0.64)';
  const inkFaint = isDark ? 'rgba(20,20,19,0.42)' : 'rgba(244,243,239,0.40)';
  const rule = isDark ? 'rgba(20,20,19,0.18)' : 'rgba(244,243,239,0.18)';
  const glassBg = isDark ? 'rgba(244,241,234,0.78)' : 'rgba(10,10,12,0.65)';
  const pad = isBanner ? 64 : 110;
  const displayFont = FONT_PAIRINGS[state.fontIndex].display.split(',')[0].replace(/'/g, '');
  const activeTools = tools.filter((t) => t.active);
  const equivDef = EQUIV_MODES.find((m) => m.id === state.equivMode) || EQUIV_MODES[0];
  const equivStr = state.showEquiv ? equivDef.format(state.targetTokens) : '';
  const rateVal = state.autoStream || state.liveConnected || state.remoteMode ? state.tokPerSec : 0;
  const rankStr = state.showRankBadge ? ` · #${state.currentRank} GLOBAL` : '';
  const wm = `☕ ${BRAND_DOMAIN} · Buy me a coffee`;

  if (state.layout === 'lowerthird') {
    const barH = isBanner ? 170 : 210;
    const barY = H - pad - barH + 30;
    const barW = W - pad * 2;
    drawRoundedRect(ctx, pad, barY, barW, barH, 24);
    ctx.fillStyle = glassBg;
    ctx.fill();
    ctx.strokeStyle = rule;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#34D399';
    ctx.beginPath();
    ctx.arc(pad + 42, barY + 46, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = inkMuted;
    ctx.font = `400 ${isBanner ? 17 : 20}px "IBM Plex Mono", monospace`;
    ctx.fillText(`LIVE · ${state.handle}${rankStr}`, pad + 60, barY + 52);

    ctx.fillStyle = ink;
    ctx.font = `400 ${isBanner ? 34 : 44}px "${displayFont}", serif`;
    ctx.fillText(state.title || 'Untitled', pad + 36, barY + 112);

    ctx.fillStyle = inkMuted;
    ctx.font = `400 ${isBanner ? 18 : 22}px "Inter", sans-serif`;
    ctx.fillText(`${state.note || ''}${equivStr ? `  ·  ${equivStr}` : ''}`, pad + 36, barY + 154);

    ctx.textAlign = 'right';
    ctx.fillStyle = inkFaint;
    ctx.font = `400 18px "IBM Plex Mono", monospace`;
    ctx.fillText(`TOKENS · ${rateVal}/S`, pad + barW - 36, barY + 52);

    ctx.fillStyle = ink;
    ctx.font = `400 ${isBanner ? 74 : 96}px "${displayFont}", serif`;
    ctx.fillText(fmt(state.targetTokens), pad + barW - 36, barY + 138);

    if (state.showWatermark) {
      ctx.fillStyle = inkFaint;
      ctx.font = `400 17px "IBM Plex Mono", monospace`;
      ctx.fillText(`☕ ${BRAND_DOMAIN}`, pad + barW - 36, barY + 174);
    }
    ctx.textAlign = 'left';
  } else if (state.layout === 'swiss') {
    const splitX = pad + (W - pad * 2) * 0.66;
    const bottomRuleY = H - pad - 150;

    ctx.strokeStyle = rule;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(splitX, pad);
    ctx.lineTo(splitX, bottomRuleY);
    ctx.moveTo(pad, bottomRuleY);
    ctx.lineTo(W - pad, bottomRuleY);
    ctx.stroke();

    ctx.fillStyle = inkFaint;
    ctx.font = `400 19px "IBM Plex Mono", monospace`;
    ctx.fillText('01 / CUMULATIVE BURN', pad, pad + 20);
    if (state.showRankBadge) {
      ctx.textAlign = 'right';
      ctx.fillStyle = ink;
      ctx.fillText(`#${state.currentRank} GLOBAL`, splitX - 36, pad + 20);
      ctx.textAlign = 'left';
    }

    ctx.fillStyle = ink;
    ctx.font = `400 ${isBanner ? 104 : 184}px "${displayFont}", serif`;
    ctx.fillText(fmt(state.targetTokens), pad, isBanner ? H * 0.56 : H * 0.46);
    if (equivStr) {
      ctx.fillStyle = inkFaint;
      ctx.font = `400 22px "IBM Plex Mono", monospace`;
      ctx.fillText(equivStr, pad, isBanner ? H * 0.65 : H * 0.54);
    }

    ctx.fillStyle = inkMuted;
    ctx.font = `400 ${isBanner ? 26 : 38}px "${displayFont}", serif`;
    ctx.fillText(state.title || 'Untitled', pad, bottomRuleY - 36);

    const rightX = splitX + 42;
    ctx.fillStyle = inkFaint;
    ctx.font = `400 19px "IBM Plex Mono", monospace`;
    ctx.fillText('02 / VELOCITY', rightX, pad + 20);

    ctx.fillStyle = '#34D399';
    ctx.beginPath();
    ctx.arc(rightX + 7, pad + 62, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = ink;
    ctx.font = `400 42px "IBM Plex Mono", monospace`;
    ctx.fillText(`${rateVal} tok/s`, rightX + 26, pad + 75);

    ctx.fillStyle = inkFaint;
    ctx.font = `400 19px "IBM Plex Mono", monospace`;
    ctx.fillText('03 / MODEL SPLIT', rightX, pad + 160);

    activeTools.forEach((t, idx) => {
      const ty = pad + 215 + idx * 44;
      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.arc(rightX + 6, ty - 6, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = inkMuted;
      ctx.font = `400 21px "IBM Plex Mono", monospace`;
      ctx.fillText(t.name, rightX + 24, ty);
      ctx.textAlign = 'right';
      ctx.fillText(fmt(t.tokens), W - pad, ty);
      ctx.textAlign = 'left';
    });

    ctx.fillStyle = inkFaint;
    ctx.font = `400 19px "IBM Plex Mono", monospace`;
    ctx.fillText(`04 / SESSION NOTE · ${state.handle}`, pad, bottomRuleY + 46);
    if (state.showWatermark) {
      ctx.textAlign = 'right';
      ctx.fillText(wm, W - pad, bottomRuleY + 46);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = inkMuted;
    ctx.font = `400 28px "Inter", sans-serif`;
    ctx.fillText(state.note || '', pad, bottomRuleY + 104);
  } else {
    // Monolith & Kinetic
    if (state.layout === 'monolith') {
      ctx.fillStyle = '#34D399';
      ctx.beginPath();
      ctx.arc(pad + 6, pad + 6, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = inkMuted;
      ctx.font = `400 ${isBanner ? 18 : 22}px "IBM Plex Mono", monospace`;
      ctx.fillText(`LIVE · ${state.handle}${rankStr}`, pad + 24, pad + 13);

      const rateText = `${rateVal} TOK/S`;
      ctx.fillText(rateText, W - pad - ctx.measureText(rateText).width, pad + 13);

      ctx.strokeStyle = rule;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pad, pad + 34);
      ctx.lineTo(W - pad, pad + 34);
      ctx.stroke();
    }

    const centerX = state.layout === 'kinetic' ? W / 2 : pad;
    ctx.textAlign = state.layout === 'kinetic' ? 'center' : 'left';

    ctx.fillStyle = inkMuted;
    ctx.font = `400 ${isBanner ? 30 : 48}px "${displayFont}", serif`;
    const titleLabel = state.layout === 'kinetic'
      ? `${state.title || 'Untitled'}${state.showRankBadge ? `  ·  #${state.currentRank} GLOBAL` : ''}`
      : (state.title || 'Untitled');
    ctx.fillText(titleLabel, centerX, isBanner ? H * 0.42 : H * 0.39);

    ctx.fillStyle = ink;
    ctx.font = `400 ${isBanner ? 116 : 210}px "${displayFont}", serif`;
    ctx.fillText(fmt(state.targetTokens), centerX, isBanner ? H * 0.67 : H * 0.60);

    ctx.fillStyle = inkMuted;
    ctx.font = `400 ${isBanner ? 20 : 28}px "Inter", sans-serif`;
    const equivSuffix = equivStr ? `  (${equivStr})` : '';
    ctx.fillText((state.note || '') + equivSuffix, centerX, isBanner ? H * 0.77 : H * 0.68);

    ctx.textAlign = 'left';
    const bottomY = H - pad;
    ctx.strokeStyle = rule;
    ctx.beginPath();
    ctx.moveTo(pad, bottomY - 38);
    ctx.lineTo(W - pad, bottomY - 38);
    ctx.stroke();

    let xCursor = pad;
    activeTools.forEach((t) => {
      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.arc(xCursor + 6, bottomY - 6, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = inkMuted;
      ctx.font = `400 ${isBanner ? 17 : 21}px "IBM Plex Mono", monospace`;
      const lbl = `${t.name} ${fmt(t.tokens)}`;
      ctx.fillText(lbl, xCursor + 20, bottomY);
      xCursor += ctx.measureText(lbl).width + 48;
    });

    if (state.showWatermark) {
      ctx.fillStyle = inkMuted;
      ctx.font = `400 ${isBanner ? 16 : 19}px "IBM Plex Mono", monospace`;
      ctx.fillText(wm, W - pad - ctx.measureText(wm).width, bottomY);
    }
  }

  // Co-Burn Room split ribbon if active
  if (state.room && state.roomMembers) {
    const { members, combinedTotal } = computeRoomAggregate(state.room, state.roomMembers);
    const barY = H - 28;
    const safeTotal = Math.max(1, combinedTotal);
    let rx = pad;
    const rw = W - pad * 2;
    members.forEach((m) => {
      const segW = (combinedTotal > 0 ? m.total_tokens / safeTotal : 1 / Math.max(1, members.length)) * rw;
      ctx.fillStyle = m.color;
      ctx.fillRect(rx, barY, segW, 6);
      rx += segW;
    });
  }

  const link = document.createElement('a');
  link.download = `tokenstream-${state.layout}-${state.frameMode}-${W}x${H}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  showToast(`Exported ${W}×${H} PNG`);
}
