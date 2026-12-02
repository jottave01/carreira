-- =============================================================================
-- Migration 04 (Phase 3): Authoritative Server CAS Locks, Commit RPCs,
-- Missing FK Indexes & 1-Minute Pure-SQL pg_cron Dispatcher
-- =============================================================================
-- Zero client writes: all new commit/lock RPCs are revoked from public/anon/authenticated
-- and restricted exclusively to service_role (Edge Functions) or internal pg_cron.
-- =============================================================================

-- 1. Enable pg_net for asynchronous pg_cron -> Edge Function dispatch
create extension if not exists pg_net;

-- 2. Resolve the 4 remaining unindexed FK hints from Phase 2 Performance Advisor
create index if not exists idx_auction_bids_user_id
  on public.auction_bids (user_id);

create index if not exists idx_clubs_owner_user_id
  on public.clubs (owner_user_id);

create index if not exists idx_lobby_messages_sender_id
  on public.lobby_messages (sender_id);

create index if not exists idx_match_commands_created_by
  on public.match_commands (created_by);

-- 3. Track authoritative live replay revisions & Storage pointer on fixtures
alter table public.fixtures
  add column if not exists live_rev integer not null default 0,
  add column if not exists replay_path text;

-- 4. Compare-And-Swap (CAS) lock for round-runner (strictly internal/service_role)
create or replace function public.acquire_round_lock(
  p_career_id text,
  p_expected_round integer default null,
  p_stale_seconds integer default 90
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_stale integer := greatest(10, coalesce(p_stale_seconds, 90));
begin
  update public.careers
  set round_lock = clock_timestamp(),
      updated_at = clock_timestamp()
  where id = p_career_id
    and phase = 'active'
    and current_round < 38
    and (p_expected_round is null or current_round = p_expected_round)
    and (
      round_lock is null
      or round_lock < clock_timestamp() - make_interval(secs => v_stale)
    )
  returning
    id,
    current_season,
    current_round,
    event_seq,
    checkpoint_seq,
    checkpoint_path,
    next_round_at
  into v_row;

  if not found then
    return jsonb_build_object('acquired', false);
  end if;

  return jsonb_build_object(
    'acquired', true,
    'career_id', v_row.id,
    'current_season', v_row.current_season,
    'current_round', v_row.current_round,
    'event_seq', v_row.event_seq,
    'checkpoint_seq', v_row.checkpoint_seq,
    'checkpoint_path', v_row.checkpoint_path,
    'next_round_at', v_row.next_round_at
  );
end;
$$;

create or replace function public.release_round_lock(p_career_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.careers
  set round_lock = null,
      updated_at = clock_timestamp()
  where id = p_career_id;
end;
$$;

revoke all on function public.acquire_round_lock(text, integer, integer) from public, anon, authenticated;
revoke all on function public.release_round_lock(text) from public, anon, authenticated;

-- 5. Transactional round commit (updates fixtures/news/career & emits round_started + round_finished)
create or replace function public.commit_authoritative_round(
  p_career_id text,
  p_mode text,
  p_round integer,
  p_next_round_at timestamptz,
  p_checkpoint_path text,
  p_state_hash text,
  p_clock_now_ms bigint,
  p_round_started_payload jsonb,
  p_round_finished_payload jsonb,
  p_fixture_updates jsonb default '[]'::jsonb,
  p_news_items jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fx jsonb;
  v_news jsonb;
  v_start_seq bigint;
  v_fin_seq bigint;
  v_next_round integer;
begin
  if p_mode not in ('league', 'cup') then
    raise exception 'Modo de rodada inválido: %', p_mode;
  end if;

  if p_mode = 'league' then
    for v_fx in select * from jsonb_array_elements(coalesce(p_fixture_updates, '[]'::jsonb)) loop
      update public.fixtures
      set
        status = 'encerrado',
        result_json = v_fx->'result',
        replay_path = v_fx->>'replayPath',
        updated_at = clock_timestamp()
      where career_id = p_career_id
        and id = v_fx->>'id';
    end loop;
  end if;

  for v_news in select * from jsonb_array_elements(coalesce(p_news_items, '[]'::jsonb)) loop
    insert into public.career_logs_news (career_id, kind, round, title, body, created_at)
    values (
      p_career_id,
      'news',
      coalesce((v_news->>'rodada')::integer, p_round),
      coalesce(v_news->>'titulo', 'Rodada'),
      coalesce(v_news->>'resumo', ''),
      clock_timestamp()
    );
  end loop;

  v_start_seq := public.append_event(
    p_career_id,
    'round_started',
    coalesce(p_round_started_payload, '{}'::jsonb)
  );

  v_fin_seq := public.append_event(
    p_career_id,
    'round_finished',
    coalesce(p_round_finished_payload, '{}'::jsonb)
      || jsonb_build_object('checkpointPath', p_checkpoint_path)
  );

  update public.careers
  set
    current_round = case when p_mode = 'league' then p_round else current_round end,
    next_round_at = p_next_round_at,
    checkpoint_seq = v_fin_seq,
    checkpoint_path = p_checkpoint_path,
    state_hash = p_state_hash,
    clock_now_ms = greatest(clock_now_ms, p_clock_now_ms),
    state_revision = state_revision + 1,
    round_lock = null,
    updated_at = clock_timestamp()
  where id = p_career_id
  returning current_round into v_next_round;

  return jsonb_build_object(
    'ok', true,
    'mode', p_mode,
    'round', v_next_round,
    'start_seq', v_start_seq,
    'finish_seq', v_fin_seq,
    'checkpoint_path', p_checkpoint_path,
    'state_hash', p_state_hash
  );
end;
$$;

revoke all on function public.commit_authoritative_round(text, text, integer, timestamptz, text, text, bigint, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;

-- 6. Live fixture tail revision commit (called by match-command Edge Function)
create or replace function public.commit_fixture_tail(
  p_career_id text,
  p_fixture_id text,
  p_from_minute integer,
  p_replay_path text,
  p_tail_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rev integer;
  v_seq bigint;
begin
  update public.fixtures
  set
    live_rev = live_rev + 1,
    replay_path = p_replay_path,
    updated_at = clock_timestamp()
  where career_id = p_career_id
    and id = p_fixture_id
  returning live_rev into v_rev;

  if not found then
    -- Cup fixtures live inside activeCups / live replay Storage; track monotonic rev via event_seq
    v_rev := 1;
  end if;

  v_seq := public.append_event(
    p_career_id,
    'fixture_rev',
    coalesce(p_tail_payload, '{}'::jsonb)
      || jsonb_build_object(
        'rev', v_rev,
        'fromMinute', p_from_minute,
        'replayPath', p_replay_path
      )
  );

  return jsonb_build_object(
    'ok', true,
    'fixtureId', p_fixture_id,
    'rev', v_rev,
    'seq', v_seq
  );
end;
$$;

revoke all on function public.commit_fixture_tail(text, text, integer, text, jsonb) from public, anon, authenticated;

-- 7. CAS lock & commit for season rollover (called by season-rollover Edge Function)
create or replace function public.acquire_season_lock(
  p_career_id text,
  p_expected_season integer default null,
  p_stale_seconds integer default 120
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_stale integer := greatest(10, coalesce(p_stale_seconds, 120));
begin
  update public.careers
  set round_lock = clock_timestamp(),
      updated_at = clock_timestamp()
  where id = p_career_id
    and phase = 'active'
    and current_round >= 38
    and (p_expected_season is null or current_season = p_expected_season)
    and (
      round_lock is null
      or round_lock < clock_timestamp() - make_interval(secs => v_stale)
    )
  returning
    id,
    current_season,
    current_round,
    event_seq,
    checkpoint_seq,
    checkpoint_path
  into v_row;

  if not found then
    return jsonb_build_object('acquired', false);
  end if;

  return jsonb_build_object(
    'acquired', true,
    'career_id', v_row.id,
    'current_season', v_row.current_season,
    'current_round', v_row.current_round,
    'event_seq', v_row.event_seq,
    'checkpoint_seq', v_row.checkpoint_seq,
    'checkpoint_path', v_row.checkpoint_path
  );
end;
$$;

create or replace function public.commit_season_rollover(
  p_career_id text,
  p_new_season integer,
  p_next_round_at timestamptz,
  p_checkpoint_path text,
  p_state_hash text,
  p_clock_now_ms bigint,
  p_season_payload jsonb,
  p_fixtures jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fx jsonb;
  v_seq bigint;
begin
  for v_fx in select * from jsonb_array_elements(coalesce(p_fixtures, '[]'::jsonb)) loop
    insert into public.fixtures (
      career_id, id, season, round, home_club_id, away_club_id,
      scheduled_at, status, seed
    )
    values (
      p_career_id,
      v_fx->>'id',
      p_new_season,
      (v_fx->>'rodada')::integer,
      v_fx->>'homeClubId',
      v_fx->>'awayClubId',
      to_timestamp(((v_fx->>'scheduledAt')::bigint) / 1000.0),
      'agendado',
      (v_fx->>'seed')::bigint
    )
    on conflict (career_id, id) do update
      set scheduled_at = excluded.scheduled_at,
          seed = excluded.seed,
          updated_at = clock_timestamp();
  end loop;

  v_seq := public.append_event(
    p_career_id,
    'season_started',
    coalesce(p_season_payload, '{}'::jsonb)
      || jsonb_build_object('checkpointPath', p_checkpoint_path)
  );

  update public.careers
  set
    current_season = p_new_season,
    current_round = 0,
    next_round_at = p_next_round_at,
    checkpoint_seq = v_seq,
    checkpoint_path = p_checkpoint_path,
    state_hash = p_state_hash,
    clock_now_ms = greatest(clock_now_ms, p_clock_now_ms),
    state_revision = state_revision + 1,
    round_lock = null,
    updated_at = clock_timestamp()
  where id = p_career_id;

  return jsonb_build_object(
    'ok', true,
    'temporada', p_new_season,
    'seq', v_seq,
    'checkpoint_path', p_checkpoint_path,
    'state_hash', p_state_hash
  );
end;
$$;

revoke all on function public.acquire_season_lock(text, integer, integer) from public, anon, authenticated;
revoke all on function public.commit_season_rollover(text, integer, timestamptz, text, text, bigint, jsonb, jsonb) from public, anon, authenticated;

-- 8. Vault project URL seed (non-secret public API origin) + Pure-SQL 1-min Cron Tick
do $$
begin
  if exists (select 1 from pg_extension where extname = 'supabase_vault')
     and not exists (select 1 from vault.secrets where name = 'project_url') then
    perform vault.create_secret('https://qlitgonwzlaroqvhxjku.supabase.co', 'project_url');
  end if;
end $$;

create or replace function public.cron_tick_authoritative()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auc record;
  v_career record;
  v_url text;
  v_cron_secret text;
begin
  -- Step A: Close all expired active auctions in pure SQL (0 Edge invocations)
  for v_auc in
    select career_id, id
    from public.transfer_auctions
    where status = 'ativo'
      and closes_at <= clock_timestamp()
    limit 25
  loop
    perform public.rpc_close_auction_if_due(v_auc.career_id, v_auc.id);
  end loop;

  -- Step B: Invoke round-runner Edge Function ONLY if an active round is due
  select decrypted_secret into v_url
  from vault.decrypted_secrets
  where name = 'project_url'
  limit 1;

  select decrypted_secret into v_cron_secret
  from vault.decrypted_secrets
  where name = 'cron_shared_secret'
  limit 1;

  if v_url is null or v_cron_secret is null or length(v_cron_secret) = 0 then
    return;
  end if;

  for v_career in
    select id, current_round
    from public.careers
    where phase = 'active'
      and current_round < 38
      and next_round_at is not null
      and next_round_at <= clock_timestamp()
      and (round_lock is null or round_lock < clock_timestamp() - interval '90 seconds')
    limit 5
  loop
    perform net.http_post(
      url := v_url || '/functions/v1/round-runner',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', v_cron_secret
      ),
      body := jsonb_build_object(
        'careerId', v_career.id,
        'expectedRound', v_career.current_round
      )
    );
  end loop;
end;
$$;

create or replace function public.cron_trigger_weekly_backup()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_cron_secret text;
begin
  select decrypted_secret into v_url
  from vault.decrypted_secrets
  where name = 'project_url'
  limit 1;

  select decrypted_secret into v_cron_secret
  from vault.decrypted_secrets
  where name = 'cron_shared_secret'
  limit 1;

  if v_url is null or v_cron_secret is null or length(v_cron_secret) = 0 then
    return;
  end if;

  perform net.http_post(
    url := v_url || '/functions/v1/backup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_cron_secret
    ),
    body := jsonb_build_object('weekly', true)
  );
end;
$$;

revoke all on function public.cron_tick_authoritative() from public, anon, authenticated;
revoke all on function public.cron_trigger_weekly_backup() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('br26-authoritative-tick');
    exception when others then null;
    end;
    perform cron.schedule('br26-authoritative-tick', '* * * * *', $job$select public.cron_tick_authoritative();$job$);

    begin
      perform cron.unschedule('br26-weekly-backup');
    exception when others then null;
    end;
    perform cron.schedule('br26-weekly-backup', '0 4 * * 0', $job$select public.cron_trigger_weekly_backup();$job$);
  end if;
end $$;
