-- =============================================================================
-- TokenStream Production Schema (Supabase Postgres + Realtime + Anti-Cheat RPC)
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Public Profiles (broadcast via Supabase Realtime; NO secret api_key stored here)
create table if not exists public.profiles (
  handle text primary key check (handle ~ '^[a-z0-9_]{2,24}$'),
  total_tokens bigint not null default 0 check (total_tokens >= 0),
  claude_tokens bigint not null default 0 check (claude_tokens >= 0),
  gemini_tokens bigint not null default 0 check (gemini_tokens >= 0),
  chatgpt_tokens bigint not null default 0 check (chatgpt_tokens >= 0),
  cli_tokens bigint not null default 0 check (cli_tokens >= 0),
  is_supporter boolean not null default false,
  theme_config jsonb not null default '{}'::jsonb,
  active_note text not null default '',
  now_playing jsonb not null default '{}'::jsonb,
  last_active_at timestamptz not null default now()
);

-- 2. Isolated Secret API Keys (zero public RLS access; immune to Realtime WAL leaks)
create table if not exists public.profile_secrets (
  handle text primary key references public.profiles(handle) on delete cascade,
  api_key uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);

-- 3. Token Events Ledger (24h rolling leaderboard + live velocity)
create table if not exists public.token_events (
  id bigint generated always as identity primary key,
  handle text not null references public.profiles(handle) on delete cascade,
  platform text not null check (platform in ('claude', 'gemini', 'chatgpt', 'cli')),
  tokens integer not null check (tokens > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_token_events_created_at
  on public.token_events (created_at desc);

create index if not exists idx_token_events_handle_created_at
  on public.token_events (handle, created_at desc);

create index if not exists idx_profiles_total_tokens_desc
  on public.profiles (total_tokens desc);

-- 4. Multi-User Co-Burn Rooms (2–6 handles on one canvas)
create table if not exists public.rooms (
  room_code text primary key check (room_code ~ '^[a-z0-9_-]{2,24}$'),
  title text not null default 'Co-Burn Room',
  member_handles text[] not null check (cardinality(member_handles) between 2 and 6),
  theme_config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- =============================================================================
-- Row-Level Security (RLS)
-- =============================================================================
alter table public.profiles enable row level security;
alter table public.profile_secrets enable row level security;
alter table public.token_events enable row level security;
alter table public.rooms enable row level security;

-- Public read access for leaderboard, OBS overlays, rooms, and live studio
drop policy if exists "Public read profiles" on public.profiles;
create policy "Public read profiles"
  on public.profiles for select
  to anon, authenticated
  using (true);

drop policy if exists "Public read token_events" on public.token_events;
create policy "Public read token_events"
  on public.token_events for select
  to anon, authenticated
  using (true);

drop policy if exists "Public read rooms" on public.rooms;
create policy "Public read rooms"
  on public.rooms for select
  to anon, authenticated
  using (true);

-- Note: profile_secrets intentionally has NO select/insert/update/delete policies
-- for anon or authenticated. Only SECURITY DEFINER RPCs and service_role access it.

-- =============================================================================
-- Supabase Realtime Publication
-- =============================================================================
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;
end $$;

-- =============================================================================
-- Helper & Mutating RPCs (SECURITY DEFINER)
-- =============================================================================

create or replace function public.normalize_handle(p_raw text)
returns text
language sql
immutable
as $$
  select lower(regexp_replace(trim(coalesce(p_raw, '')), '^@+', ''));
$$;

-- Claim a fresh @handle and mint its secret UUID api_key (returned once)
create or replace function public.claim_handle(p_handle text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_handle text := public.normalize_handle(p_handle);
  v_api_key uuid;
begin
  if v_handle !~ '^[a-z0-9_]{2,24}$' then
    return jsonb_build_object(
      'ok', false,
      'error', 'Handle must be 2–24 characters using lowercase letters, numbers, or underscores.'
    );
  end if;

  if exists (select 1 from public.profiles where handle = v_handle) then
    return jsonb_build_object(
      'ok', false,
      'error', format('Handle @%s is already claimed. Paste your API key to reconnect.', v_handle)
    );
  end if;

  insert into public.profiles (handle) values (v_handle);
  insert into public.profile_secrets (handle) values (v_handle)
  returning api_key into v_api_key;

  return jsonb_build_object(
    'ok', true,
    'handle', v_handle,
    'api_key', v_api_key
  );
end;
$$;

-- Verify an existing api_key when reconnecting from another browser or device
create or replace function public.verify_api_key(p_api_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
begin
  select p.*
    into v_profile
  from public.profile_secrets s
  join public.profiles p on p.handle = s.handle
  where s.api_key = p_api_key;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Invalid API key.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'handle', v_profile.handle,
    'profile', to_jsonb(v_profile)
  );
end;
$$;

-- Record token delta with anti-cheat per-call & rolling 60s rate caps
create or replace function public.record_tokens(
  p_api_key uuid,
  p_platform text,
  p_tokens integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_handle text;
  v_platform text := lower(trim(coalesce(p_platform, '')));
  v_recent_tokens bigint;
  v_profile public.profiles%rowtype;
  v_rank integer;
  c_max_per_call constant integer := 25000;
  c_max_per_min constant integer := 60000;
begin
  if p_api_key is null then
    return jsonb_build_object('ok', false, 'error', 'Missing API key.');
  end if;

  if v_platform not in ('claude', 'gemini', 'chatgpt', 'cli') then
    return jsonb_build_object('ok', false, 'error', 'Invalid platform.');
  end if;

  if p_tokens is null or p_tokens <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Token delta must be positive.');
  end if;

  if p_tokens > c_max_per_call then
    return jsonb_build_object(
      'ok', false,
      'error', format('Spike cap exceeded (%s max per batch).', c_max_per_call)
    );
  end if;

  select handle
    into v_handle
  from public.profile_secrets
  where api_key = p_api_key;

  if v_handle is null then
    return jsonb_build_object('ok', false, 'error', 'Invalid API key.');
  end if;

  -- Serialize concurrent batches for the same handle during rate check
  perform pg_advisory_xact_lock(hashtext(v_handle));

  select coalesce(sum(tokens), 0)
    into v_recent_tokens
  from public.token_events
  where handle = v_handle
    and created_at > now() - interval '60 seconds';

  if (v_recent_tokens + p_tokens) > c_max_per_min then
    return jsonb_build_object(
      'ok', false,
      'error', format('Rate limit exceeded (%s tokens/min max).', c_max_per_min)
    );
  end if;

  update public.profiles
  set
    total_tokens   = total_tokens + p_tokens,
    claude_tokens  = claude_tokens  + case when v_platform = 'claude'  then p_tokens else 0 end,
    gemini_tokens  = gemini_tokens  + case when v_platform = 'gemini'  then p_tokens else 0 end,
    chatgpt_tokens = chatgpt_tokens + case when v_platform = 'chatgpt' then p_tokens else 0 end,
    cli_tokens     = cli_tokens     + case when v_platform = 'cli'     then p_tokens else 0 end,
    last_active_at = now()
  where handle = v_handle
  returning * into v_profile;

  insert into public.token_events (handle, platform, tokens)
  values (v_handle, v_platform, p_tokens);

  select count(*)::integer + 1
    into v_rank
  from public.profiles
  where total_tokens > v_profile.total_tokens;

  return jsonb_build_object(
    'ok', true,
    'handle', v_handle,
    'platform', v_platform,
    'delta', p_tokens,
    'total_tokens', v_profile.total_tokens,
    'rank', v_rank
  );
end;
$$;

-- Sync Studio note, now_playing, and theme_config securely via api_key
create or replace function public.update_profile_meta(
  p_api_key uuid,
  p_active_note text default null,
  p_now_playing jsonb default null,
  p_theme_config jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_handle text;
begin
  select handle into v_handle
  from public.profile_secrets
  where api_key = p_api_key;

  if v_handle is null then
    return jsonb_build_object('ok', false, 'error', 'Invalid API key.');
  end if;

  update public.profiles
  set
    active_note  = case when p_active_note  is not null then left(p_active_note, 140) else active_note end,
    now_playing  = case when p_now_playing  is not null then p_now_playing  else now_playing end,
    theme_config = case when p_theme_config is not null then p_theme_config else theme_config end,
    last_active_at = now()
  where handle = v_handle;

  return jsonb_build_object('ok', true, 'handle', v_handle);
end;
$$;

-- 24h Rolling Leaderboard + 60s Live Velocity
create or replace function public.get_leaderboard_24h(p_limit integer default 50)
returns table (
  handle text,
  total_tokens bigint,
  tokens_24h bigint,
  vel_per_min bigint,
  claude_tokens bigint,
  gemini_tokens bigint,
  chatgpt_tokens bigint,
  cli_tokens bigint,
  is_supporter boolean,
  active_note text,
  now_playing jsonb,
  last_active_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with agg as (
    select
      te.handle,
      coalesce(sum(te.tokens), 0)::bigint as tokens_24h,
      coalesce(sum(te.tokens) filter (where te.created_at > now() - interval '60 seconds'), 0)::bigint as vel_per_min
    from public.token_events te
    where te.created_at > now() - interval '24 hours'
    group by te.handle
  )
  select
    p.handle,
    p.total_tokens,
    coalesce(a.tokens_24h, 0) as tokens_24h,
    coalesce(a.vel_per_min, 0) as vel_per_min,
    p.claude_tokens,
    p.gemini_tokens,
    p.chatgpt_tokens,
    p.cli_tokens,
    p.is_supporter,
    p.active_note,
    p.now_playing,
    p.last_active_at
  from public.profiles p
  left join agg a on a.handle = p.handle
  order by coalesce(a.tokens_24h, 0) desc, p.total_tokens desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;

-- Create or update a 2–6 handle Co-Burn Room
create or replace function public.upsert_room(
  p_room_code text,
  p_title text,
  p_member_handles text[],
  p_theme_config jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := lower(regexp_replace(trim(coalesce(p_room_code, '')), '[^a-z0-9_-]', '', 'g'));
  v_members text[];
  v_room public.rooms%rowtype;
begin
  if v_code !~ '^[a-z0-9_-]{2,24}$' then
    return jsonb_build_object('ok', false, 'error', 'Room code must be 2–24 alphanumeric/dash characters.');
  end if;

  select array_agg(distinct h)
    into v_members
  from (
    select public.normalize_handle(x) as h
    from unnest(coalesce(p_member_handles, array[]::text[])) as x
  ) sub
  where h ~ '^[a-z0-9_]{2,24}$';

  if v_members is null or cardinality(v_members) < 2 or cardinality(v_members) > 6 then
    return jsonb_build_object('ok', false, 'error', 'A Co-Burn room requires 2 to 6 valid handles.');
  end if;

  insert into public.rooms (room_code, title, member_handles, theme_config)
  values (v_code, coalesce(nullif(trim(p_title), ''), 'Co-Burn Room'), v_members, coalesce(p_theme_config, '{}'::jsonb))
  on conflict (room_code) do update
    set title = excluded.title,
        member_handles = excluded.member_handles,
        theme_config = excluded.theme_config
  returning * into v_room;

  return jsonb_build_object('ok', true, 'room', to_jsonb(v_room));
end;
$$;

grant execute on function public.normalize_handle(text) to anon, authenticated;
grant execute on function public.claim_handle(text) to anon, authenticated;
grant execute on function public.verify_api_key(uuid) to anon, authenticated;
grant execute on function public.record_tokens(uuid, text, integer) to anon, authenticated;
grant execute on function public.update_profile_meta(uuid, text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.get_leaderboard_24h(integer) to anon, authenticated;
grant execute on function public.upsert_room(text, text, text[], jsonb) to anon, authenticated;
