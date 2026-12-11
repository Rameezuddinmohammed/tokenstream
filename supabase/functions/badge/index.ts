import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  return Math.round(n).toLocaleString("en-US");
}

function pickTopModel(profile: {
  claude_tokens: number;
  gemini_tokens: number;
  chatgpt_tokens: number;
  cli_tokens: number;
}): { name: string; color: string } {
  const models = [
    { name: "Claude", color: "#D97757", value: Number(profile.claude_tokens || 0) },
    { name: "Gemini", color: "#4E86F5", value: Number(profile.gemini_tokens || 0) },
    { name: "ChatGPT", color: "#10A37F", value: Number(profile.chatgpt_tokens || 0) },
    { name: "CLI", color: "#A855F7", value: Number(profile.cli_tokens || 0) },
  ];
  models.sort((a, b) => b.value - a.value);
  return models[0].value > 0
    ? { name: models[0].name, color: models[0].color }
    : { name: "Ready", color: "#34D399" };
}

function renderSwissBadgeSvg(opts: {
  handle: string;
  totalTokens: number;
  topModel: { name: string; color: string };
  rankLabel: string;
  isSupporter: boolean;
  theme: "dark" | "light";
}): string {
  const isLight = opts.theme === "light";
  const bg = isLight ? "#F6F2E9" : "#0A0A0C";
  const cardBorder = isLight ? "rgba(20,20,19,0.16)" : "rgba(244,243,239,0.16)";
  const rule = isLight ? "rgba(20,20,19,0.12)" : "rgba(244,243,239,0.12)";
  const ink = isLight ? "#141413" : "#F4F3EF";
  const muted = isLight ? "#5B5B56" : "#8A8A92";

  const handleText = escapeXml(`@${opts.handle}`);
  const tokensText = escapeXml(formatTokens(opts.totalTokens));
  const modelText = escapeXml(opts.topModel.name.toUpperCase());
  const rankText = escapeXml(opts.rankLabel);
  const star = opts.isSupporter ? " ★" : "";
  const dotX = Math.max(20, 144 - modelText.length * 8.4 - 12);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="104" viewBox="0 0 460 104" role="img" aria-label="TokenStream badge for ${handleText}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bg}" />
      <stop offset="100%" stop-color="${isLight ? "#EAE3D3" : "#121216"}" />
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="459" height="103" rx="10" fill="url(#bgGrad)" stroke="${cardBorder}" />

  <!-- Top Row: Live dot + @handle + Rank pill -->
  <circle cx="22" cy="24" r="3.5" fill="#34D399" />
  <text x="33" y="27.5" fill="${muted}" font-family="'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" letter-spacing="1.2">TOKENSTREAM · ${handleText}${star}</text>

  <rect x="332" y="13" width="110" height="22" rx="11" fill="none" stroke="${cardBorder}" />
  <text x="387" y="27.5" text-anchor="middle" fill="${ink}" font-family="'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" letter-spacing="1">${rankText}</text>

  <line x1="18" y1="43" x2="442" y2="43" stroke="${rule}" stroke-width="1" />

  <!-- Bottom Row: Total Tokens + Top Model -->
  <text x="18" y="81" fill="${ink}" font-family="Georgia, 'Instrument Serif', 'Times New Roman', serif" font-size="34" letter-spacing="-0.8">${tokensText}</text>
  <text x="18" y="94" fill="${muted}" font-family="'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9" letter-spacing="1.4">TOTAL TOKENS BURNED</text>

  <g transform="translate(298, 60)">
    <text x="144" y="5" text-anchor="end" fill="${muted}" font-family="'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" letter-spacing="1.3">TOP MODEL</text>
    <circle cx="${dotX}" cy="21" r="4" fill="${opts.topModel.color}" />
    <text x="144" y="25" text-anchor="end" fill="${ink}" font-family="'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" font-weight="600" letter-spacing="0.8">${modelText}</text>
  </g>
</svg>`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" },
    });
  }

  const url = new URL(req.url);
  const rawHandle = url.searchParams.get("user") ?? url.searchParams.get("handle") ?? "studio";
  const handle = rawHandle.trim().replace(/^@+/, "").toLowerCase();
  const theme = url.searchParams.get("theme") === "light" ? "light" : "dark";

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, supabaseKey);

  const { data: profile } = await supabase
    .from("profiles")
    .select("handle, total_tokens, claude_tokens, gemini_tokens, chatgpt_tokens, cli_tokens, is_supporter")
    .eq("handle", handle)
    .maybeSingle();

  let svg: string;
  if (!profile) {
    svg = renderSwissBadgeSvg({
      handle: handle || "unknown",
      totalTokens: 0,
      topModel: { name: "Unclaimed", color: "#8A8A92" },
      rankLabel: "UNRANKED",
      isSupporter: false,
      theme,
    });
  } else {
    const { count } = await supabase
      .from("profiles")
      .select("handle", { count: "exact", head: true })
      .gt("total_tokens", profile.total_tokens);

    const rank = (count ?? 0) + 1;
    svg = renderSwissBadgeSvg({
      handle: profile.handle,
      totalTokens: Number(profile.total_tokens || 0),
      topModel: pickTopModel(profile),
      rankLabel: `#${rank} GLOBAL`,
      isSupporter: Boolean(profile.is_supporter),
      theme,
    });
  }

  return new Response(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=30, s-maxage=30",
      "Access-Control-Allow-Origin": "*",
    },
  });
});
