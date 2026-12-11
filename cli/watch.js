#!/usr/bin/env node
// =============================================================================
// TokenStream CLI Watcher — Zero-Dependency Local Coding Telemetry
// Tails AI transcript/usage logs from Claude Code, Codex CLI, and Cursor.
// Strictly extracts numeric token counts/deltas; NEVER reads/sends source text.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';

const DEFAULT_API_URL = 'https://tokenstream-api.rameezuddinmohammed10.workers.dev';
const CONFIG_PATH = path.join(os.homedir(), '.tokenstreamrc.json');
const QUEUE_PATH = path.join(os.homedir(), '.tokenstream-queue.json');
const MAX_BATCH = 25000;
const DEFAULT_INTERVAL_MS = 5000;

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('--') && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      args[k.slice(2)] = argv[++i];
    } else if (k === '--help' || k === '-h') {
      args.help = true;
    } else if (k === '--dry-run') {
      args.dryRun = true;
    }
  }
  return args;
}

function loadJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch {
    // ignore corrupt config
  }
  return fallback;
}

function saveJson(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // ignore write errors
  }
}

async function promptMissing(cfg) {
  if (cfg.apiUrl && cfg.apiKey) return cfg;
  if (!process.stdin.isTTY) return cfg;

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((res) => rl.question(q, (ans) => res(ans.trim())));

  console.log('\nTokenStream CLI Setup (saved to ~/.tokenstreamrc.json)');
  if (!cfg.apiKey) cfg.apiKey = await ask('Secret API Key (from Studio Connect): ');
  rl.close();
  return cfg;
}

function getWatchRoots(extraDirs = []) {
  const home = os.homedir();
  const roots = [
    path.join(home, '.claude', 'projects'),
    path.join(home, '.codex', 'sessions'),
    path.join(home, '.cursor', 'projects'),
    ...extraDirs
  ];
  return roots.filter((r) => {
    try {
      return fs.existsSync(r);
    } catch {
      return false;
    }
  });
}

function isAiTranscriptFile(filePath, extraDirs) {
  const norm = filePath.replace(/\\/g, '/').toLowerCase();
  if (extraDirs.some((d) => norm.startsWith(d.replace(/\\/g, '/').toLowerCase()))) {
    return /\.(jsonl|log|txt)$/i.test(norm);
  }
  if (norm.includes('/.claude/projects/') || norm.includes('/.codex/sessions/')) {
    return norm.endsWith('.jsonl');
  }
  if (norm.includes('/.cursor/projects/')) {
    return norm.includes('/agent-transcripts/') && /\.(jsonl|txt|json)$/i.test(norm);
  }
  return false;
}

function collectFiles(dir, extraDirs, out = [], depth = 0) {
  if (depth > 6) return out;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      collectFiles(full, extraDirs, out, depth + 1);
    } else if (ent.isFile() && isAiTranscriptFile(full, extraDirs)) {
      out.push(full);
    }
  }
  return out;
}

// Track cumulative tokens seen per message ID so streaming partial JSONL lines never double-count
const seenMessageTotals = new Map();

function extractUsageDeltaFromJsonLine(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const obj = JSON.parse(trimmed);
    const usage = obj?.message?.usage || obj?.usage || obj?.token_usage || obj?.info?.last_token_usage;
    if (usage && typeof usage === 'object') {
      const input = Number(usage.input_tokens || usage.prompt_tokens || 0);
      const output = Number(usage.output_tokens || usage.completion_tokens || 0);
      const cacheCreate = Number(usage.cache_creation_input_tokens || 0);
      const cacheRead = Number(usage.cache_read_input_tokens || 0);
      const sum = Math.round(input + output + cacheCreate + cacheRead);
      if (sum <= 0 || !Number.isFinite(sum)) return 0;

      const msgId = obj?.message?.id || obj?.requestId || obj?.responseId;
      if (msgId) {
        const prev = seenMessageTotals.get(msgId) || 0;
        if (sum <= prev) return 0;
        seenMessageTotals.set(msgId, sum);
        if (seenMessageTotals.size > 2000) {
          const firstKey = seenMessageTotals.keys().next().value;
          seenMessageTotals.delete(firstKey);
        }
        return sum - prev;
      }
      return sum;
    }
  } catch {
    // partial or non-JSON line
  }
  return null;
}

const fileOffsets = new Map();
let pendingTokens = 0;

function hydrateBaselines(roots, extraDirs) {
  for (const root of roots) {
    for (const file of collectFiles(root, extraDirs)) {
      try {
        const stat = fs.statSync(file);
        fileOffsets.set(file, stat.size);
      } catch {
        // ignore
      }
    }
  }
}

function pollLogDeltas(roots, extraDirs) {
  for (const root of roots) {
    for (const file of collectFiles(root, extraDirs)) {
      let stat;
      try {
        stat = fs.statSync(file);
      } catch {
        continue;
      }

      const prevSize = fileOffsets.get(file);
      if (prevSize === undefined) {
        fileOffsets.set(file, 0);
      }
      const start = fileOffsets.get(file) || 0;
      if (stat.size <= start) {
        if (stat.size < start) fileOffsets.set(file, stat.size);
        continue;
      }

      const deltaBytes = stat.size - start;
      let parsedFromJson = 0;
      let anyStructuredUsage = false;

      try {
        const fd = fs.openSync(file, 'r');
        const buf = Buffer.alloc(Math.min(deltaBytes, 512 * 1024));
        const bytesRead = fs.readSync(fd, buf, 0, buf.length, start);
        fs.closeSync(fd);
        fileOffsets.set(file, start + bytesRead);

        if (file.endsWith('.jsonl')) {
          const text = buf.subarray(0, bytesRead).toString('utf8');
          for (const line of text.split('\n')) {
            const tok = extractUsageDeltaFromJsonLine(line);
            if (tok !== null) {
              parsedFromJson += tok;
              anyStructuredUsage = true;
            }
          }
        }

        if (anyStructuredUsage) {
          pendingTokens += parsedFromJson;
        } else if (!file.endsWith('.jsonl') && bytesRead > 0) {
          // Only apply byte heuristic to plain-text transcripts (never structured .jsonl without usage)
          pendingTokens += Math.max(1, Math.floor(bytesRead / 8));
        }
      } catch {
        // ignore transient file lock
      }
    }
  }
}

async function verifyCredentials(cfg) {
  try {
    const res = await fetch(`${cfg.apiUrl}/api/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: cfg.apiKey })
    });
    const data = await res.json().catch(() => ({}));
    return data;
  } catch (err) {
    return { ok: false, error: err?.message || 'Connection failed' };
  }
}

async function flushQueue(cfg, dryRun) {
  let queue = loadJson(QUEUE_PATH, []);

  if (pendingTokens > 0) {
    let rem = Math.round(pendingTokens);
    pendingTokens = 0;
    while (rem > 0) {
      const chunk = Math.min(MAX_BATCH, rem);
      queue.push({ tokens: chunk, ts: Date.now() });
      rem -= chunk;
    }
    queue = queue.slice(-250);
    saveJson(QUEUE_PATH, queue);
  }

  if (!queue.length) return;
  if (dryRun) {
    const sum = queue.reduce((s, x) => s + x.tokens, 0);
    console.log(`[dry-run] +${sum} CLI tokens captured`);
    saveJson(QUEUE_PATH, []);
    return;
  }

  const remaining = [];
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    try {
      const res = await fetch(`${cfg.apiUrl}/api/record`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_api_key: cfg.apiKey,
          p_platform: 'cli',
          p_tokens: item.tokens
        })
      });

      if (!res.ok) {
        if (res.status >= 500) {
          remaining.push(...queue.slice(i));
          break;
        }
        const errText = await res.text();
        console.warn(`[warn] API rejected batch (${res.status}): ${errText}`);
      } else {
        const json = await res.json().catch(() => ({}));
        if (json?.ok) {
          console.log(`[live] +${item.tokens} cli tokens -> total ${Number(json.total_tokens || 0).toLocaleString('en-US')} (#${json.rank} global)`);
        }
      }
    } catch {
      remaining.push(...queue.slice(i));
      break;
    }
  }
  saveJson(QUEUE_PATH, remaining);
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(`
TokenStream CLI Watcher
Usage:
  npx tokenstream-cli --key <API_KEY>

Options:
  --key <uuid>       Your secret TokenStream api_key
  --url <url>        Edge API URL (default: ${DEFAULT_API_URL})
  --dir <path>       Extra log directory to tail
  --interval <ms>    Flush interval in ms (default: 5000)
  --dry-run          Print captured deltas without sending API calls
`);
    process.exit(0);
  }

  const saved = loadJson(CONFIG_PATH, {});
  const cfg = await promptMissing({
    apiUrl: (args.url || saved.apiUrl || DEFAULT_API_URL).trim().replace(/\/+$/, ''),
    apiKey: (args.key || saved.apiKey || '').trim()
  });

  if (cfg.apiUrl && cfg.apiKey) {
    saveJson(CONFIG_PATH, cfg);
  } else if (!args.dryRun) {
    console.error('Missing --key. Run with --help for usage.');
    process.exit(1);
  }

  if (!args.dryRun) {
    const check = await verifyCredentials(cfg);
    if (!check?.ok) {
      console.error(`API key verification failed: ${check?.error || 'Invalid key'}`);
      process.exit(1);
    }
    console.log(`Verified @${check.handle} (current total: ${Number(check.profile?.total_tokens || 0).toLocaleString('en-US')} tokens)`);
  }

  const extraDirs = args.dir ? [path.resolve(args.dir)] : [];
  const roots = getWatchRoots(extraDirs);
  const intervalMs = Math.max(2000, Number(args.interval || DEFAULT_INTERVAL_MS));

  hydrateBaselines(roots, extraDirs);
  console.log(`TokenStream CLI watching ${roots.length} transcript directories (every ${intervalMs / 1000}s)...`);
  roots.forEach((r) => console.log(`  · ${r}`));

  setInterval(async () => {
    pollLogDeltas(roots, extraDirs);
    await flushQueue(cfg, Boolean(args.dryRun));
  }, intervalMs);
}

main();
