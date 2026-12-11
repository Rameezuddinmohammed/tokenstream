import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-signature-sha256",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function timingSafeEqualHex(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase().replace(/^sha256=/, "");
  const normB = b.trim().toLowerCase();
  if (normA.length !== normB.length || normA.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < normA.length; i++) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacSha256Hex(secret: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function extractHandle(payload: Record<string, unknown>): string | null {
  const data = (payload.data && typeof payload.data === "object")
    ? (payload.data as Record<string, unknown>)
    : payload;

  const candidates = [
    data.support_note,
    data.message,
    data.note,
    data.supporter_name,
    payload.support_note,
    payload.message,
  ];

  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const match = raw.match(/@([a-zA-Z0-9_]{2,24})/);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const secret = Deno.env.get("BMAC_WEBHOOK_SECRET");
  if (!secret) {
    return new Response(JSON.stringify({ error: "Webhook secret not configured" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const signature = req.headers.get("x-signature-sha256") ?? "";
  const rawBody = await req.text();
  const expectedHex = await computeHmacSha256Hex(secret, rawBody);

  if (!timingSafeEqualHex(signature, expectedHex)) {
    return new Response(JSON.stringify({ error: "Invalid signature" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const handle = extractHandle(payload);
  if (!handle) {
    return new Response(
      JSON.stringify({ ok: true, skipped: true, reason: "No @handle found in support note" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  const { data, error } = await supabase
    .from("profiles")
    .update({ is_supporter: true })
    .eq("handle", handle)
    .select("handle, is_supporter")
    .maybeSingle();

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  return new Response(
    JSON.stringify({ ok: true, handle, updated: Boolean(data), profile: data }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
