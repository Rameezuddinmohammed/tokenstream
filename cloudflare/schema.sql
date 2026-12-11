-- =============================================================================
-- TokenStream D1 (SQLite) Schema
-- =============================================================================

CREATE TABLE IF NOT EXISTS profiles (
  handle TEXT PRIMARY KEY,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  claude_tokens INTEGER NOT NULL DEFAULT 0,
  gemini_tokens INTEGER NOT NULL DEFAULT 0,
  chatgpt_tokens INTEGER NOT NULL DEFAULT 0,
  cli_tokens INTEGER NOT NULL DEFAULT 0,
  is_supporter INTEGER NOT NULL DEFAULT 0,
  theme_config TEXT NOT NULL DEFAULT '{}',
  active_note TEXT NOT NULL DEFAULT '',
  now_playing TEXT NOT NULL DEFAULT '{}',
  last_active_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_secrets (
  handle TEXT PRIMARY KEY REFERENCES profiles(handle) ON DELETE CASCADE,
  api_key TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS token_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handle TEXT NOT NULL REFERENCES profiles(handle) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('claude', 'gemini', 'chatgpt', 'cli')),
  tokens INTEGER NOT NULL CHECK (tokens > 0),
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_token_events_created_at
  ON token_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_token_events_handle_created_at
  ON token_events (handle, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_profiles_total_tokens_desc
  ON profiles (total_tokens DESC);

CREATE TABLE IF NOT EXISTS rooms (
  room_code TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT 'Co-Burn Room',
  member_handles TEXT NOT NULL DEFAULT '[]',
  theme_config TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
