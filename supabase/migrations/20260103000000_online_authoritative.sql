-- =============================================================================
-- Migration 03 (Phase 2): Authoritative Online Event Log, Strict RLS & Safe RPCs
-- =============================================================================
-- Fixes all identified security & egress vulnerabilities:
--   1. Event-sourced monotonic log (`career_events` + `append_event` -> private `realtime.send`).
--   2. Removes heavy tables from `supabase_realtime` publication.
--   3. Revokes ALL direct INSERT/UPDATE/DELETE from `anon` and `authenticated` on `public`.
--   4. Fixes admin self-promotion (`career_participants`), direct `budget_brl` edits (`clubs`),
--      and unrestricted `save_career_state_monotonic` / `complete_transfer_atomic` access.
--   5. Enforces `set search_path = public`, `(select auth.uid())`, `to authenticated`,
--      rate limits, ownership checks, and minimal JSONB RPC returns.
--   6. Provisions private Storage bucket `career-data` + RLS and daily `pg_cron` pruning.
-- =============================================================================

-- 0. Extensions
create extension if not exists pg_cron;

-- 1. Authoritative columns & new tables
alter table public.careers
  add column if not exists event_seq bigint not null default 0,
  add column if not exists round_lock timestamptz,
  add column if not exists next_round_at timestamptz,
  add column if not exists checkpoint_seq bigint not null default 0,
  add column if not exists checkpoint_path text,
  add column if not exists state_hash text;

alter table public.clubs
  add column if not exists tactics_rev bigint not null default 0;

alter table public.career_participants
  add column if not exists last_chat_at timestamptz;

create table if not exists public.career_events (
  career_id text not null references public.careers(id) on delete cascade,
  seq bigint not null,
  kind text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key (career_id, seq)
);

create index if not exists idx_career_events_career_time
  on public.career_events (career_id, created_at desc);

create table if not exists public.incoming_offers (
  career_id text not null references public.careers(id) on delete cascade,
  id text not null,
  club_id text not null,
  player_id text not null,
  offer_json jsonb not null,
  status text not null default 'pendente' check (status in ('pendente', 'aceita', 'recusada', 'expirada')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (career_id, id),
  constraint fk_incoming_offers_career_club
    foreign key (career_id, club_id)
    references public.clubs (career_id, id)
    on delete cascade
);

create index if not exists idx_incoming_offers_club_status
  on public.incoming_offers (career_id, club_id, status);

-- Missing FK & RLS performance indexes
create index if not exists idx_career_participants_user_id
  on public.career_participants (user_id);

create index if not exists idx_careers_created_by
  on public.careers (created_by);

create index if not exists idx_auction_bids_auction
  on public.auction_bids (auction_id, created_at desc);

create index if not exists idx_auction_bids_career
  on public.auction_bids (career_id);

create index if not exists idx_lobby_messages_career_time
  on public.lobby_messages (career_id, created_at desc);

create index if not exists idx_career_logs_news_career_time
  on public.career_logs_news (career_id, created_at desc);

alter table public.career_events enable row level security;
alter table public.incoming_offers enable row level security;

-- 2. Harden helper functions (search_path + (select auth.uid()) + explicit EXECUTE grants)
create or replace function public.is_career_member(p_career_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.career_participants cp
    where cp.career_id = p_career_id
      and cp.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_career_admin(p_career_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.career_participants cp
    where cp.career_id = p_career_id
      and cp.user_id = (select auth.uid())
      and cp.is_admin = true
  );
$$;

revoke all on function public.is_career_member(text) from public, anon;
grant execute on function public.is_career_member(text) to authenticated;

revoke all on function public.is_career_admin(text) from public, anon;
grant execute on function public.is_career_admin(text) to authenticated;

-- Internal event log + private realtime broadcast emitter (NEVER directly callable by clients)
create or replace function public.append_event(
  p_career_id text,
  p_kind text,
  p_payload jsonb
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq bigint;
begin
  update public.careers
  set event_seq = event_seq + 1,
      updated_at = now()
  where id = p_career_id
  returning event_seq into v_seq;

  if not found then
    raise exception 'Carreira % não encontrada', p_career_id;
  end if;

  insert into public.career_events (career_id, seq, kind, payload)
  values (p_career_id, v_seq, p_kind, coalesce(p_payload, '{}'::jsonb));

  perform realtime.send(
    jsonb_build_object('seq', v_seq, 'k', p_kind, 'd', coalesce(p_payload, '{}'::jsonb)),
    'ev',
    'career:' || p_career_id,
    true
  );

  return v_seq;
end;
$$;

revoke all on function public.append_event(text, text, jsonb) from public, anon, authenticated;

-- 3. Strip all heavy tables from supabase_realtime publication
do $$
declare
  v_tbl text;
begin
  foreach v_tbl in array array[
    'clubs',
    'career_participants',
    'transfer_auctions',
    'auction_bids',
    'fixtures',
    'match_commands',
    'lobby_messages',
    'club_transfers'
  ] loop
    begin
      execute format('alter publication supabase_realtime drop table public.%I', v_tbl);
    exception
      when undefined_object then null;
      when invalid_parameter_value then null;
      when object_not_in_prerequisite_state then null;
    end;
  end loop;
end $$;

-- Authorize private Realtime broadcast channels (SELECT only; clients CANNOT broadcast raw events)
do $$
begin
  drop policy if exists "Career members can receive private room broadcasts" on realtime.messages;
  create policy "Career members can receive private room broadcasts"
    on realtime.messages for select
    to authenticated
    using (
      extension = 'broadcast'
      and (select realtime.topic()) like 'career:%'
      and public.is_career_member(substring((select realtime.topic()) from 8))
    );
exception
  when insufficient_privilege then
    raise notice 'Skipped realtime.messages policy due to privilege boundary';
end $$;

-- 4. Revoke ALL direct client writes on public schema & clean up permissive policies
revoke insert, update, delete on all tables in schema public from anon, authenticated;
revoke all on all tables in schema public from public;
revoke all on all sequences in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;

-- Drop all existing permissive write & unoptimized SELECT policies from migrations 01/02
drop policy if exists "Members can read their careers" on public.careers;
drop policy if exists "Authenticated users can create careers" on public.careers;
drop policy if exists "Admins can update or delete careers" on public.careers;
drop policy if exists "Admins can delete careers" on public.careers;

drop policy if exists "Members can read room participants" on public.career_participants;
drop policy if exists "Users can join career as themselves" on public.career_participants;
drop policy if exists "Users update own presence" on public.career_participants;

drop policy if exists "Members can read all clubs and live rival lineups" on public.clubs;
drop policy if exists "Club owner or admin can update club tactics" on public.clubs;

drop policy if exists "Members can read career players" on public.players;
drop policy if exists "Members can read fixtures" on public.fixtures;
drop policy if exists "Members can read auctions" on public.transfer_auctions;
drop policy if exists "Members can read auction bids" on public.auction_bids;
drop policy if exists "Members can read match commands" on public.match_commands;
drop policy if exists "Club owners can submit live match commands" on public.match_commands;
drop policy if exists "Members can read and send lobby messages" on public.lobby_messages;
drop policy if exists "Members can insert own lobby messages" on public.lobby_messages;
drop policy if exists "Members can read career news" on public.career_logs_news;
drop policy if exists "Members can read career transfers" on public.club_transfers;
drop policy if exists "Members can record career transfers" on public.club_transfers;

-- Recreate strict SELECT-only RLS policies (`to authenticated` + `(select auth.uid())`)
create policy "Members can read their careers"
  on public.careers for select to authenticated
  using (public.is_career_member(id) or created_by = (select auth.uid()));

create policy "Members can read room participants"
  on public.career_participants for select to authenticated
  using (public.is_career_member(career_id));

create policy "Members can read career clubs"
  on public.clubs for select to authenticated
  using (public.is_career_member(career_id));

create policy "Members can read career players"
  on public.players for select to authenticated
  using (public.is_career_member(career_id));

create policy "Members can read career transfers"
  on public.club_transfers for select to authenticated
  using (public.is_career_member(career_id));

create policy "Members can read auctions"
  on public.transfer_auctions for select to authenticated
  using (public.is_career_member(career_id));

create policy "Members can read auction bids"
  on public.auction_bids for select to authenticated
  using (public.is_career_member(career_id));

create policy "Members can read fixtures"
  on public.fixtures for select to authenticated
  using (public.is_career_member(career_id));

create policy "Members can read match commands"
  on public.match_commands for select to authenticated
  using (public.is_career_member(career_id));

create policy "Members can read lobby messages"
  on public.lobby_messages for select to authenticated
  using (public.is_career_member(career_id));

create policy "Members can read career news"
  on public.career_logs_news for select to authenticated
  using (public.is_career_member(career_id));

create policy "Members can read career events"
  on public.career_events for select to authenticated
  using (public.is_career_member(career_id));

create policy "Club owner or admin can read incoming offers"
  on public.incoming_offers for select to authenticated
  using (
    public.is_career_admin(career_id)
    or exists (
      select 1 from public.clubs c
      where c.career_id = incoming_offers.career_id
        and c.id = incoming_offers.club_id
        and c.owner_user_id = (select auth.uid())
    )
  );

-- 5. Lock down legacy RPCs (fix search_path & revoke direct client execution)
alter function public.update_club_tactics_atomic(text, text, jsonb, text) set search_path = public;
alter function public.claim_club_atomic(text, text, text) set search_path = public;
alter function public.place_auction_bid_atomic(text, text, bigint, bigint, integer, integer) set search_path = public;
alter function public.save_career_state_monotonic(text, text, text, integer, integer, bigint, jsonb, jsonb, bigint, boolean, integer, timestamptz) set search_path = public;

create or replace function public.complete_transfer_atomic(
  p_career_id text,
  p_transfer_id text,
  p_player_id text,
  p_player_name text,
  p_player_overall integer,
  p_position text,
  p_origin_club_id text,
  p_origin_club_name text,
  p_destination_club_id text,
  p_destination_club_name text,
  p_fee_brl bigint,
  p_salary_brl bigint,
  p_contract_end text,
  p_season integer,
  p_round integer
)
returns public.club_transfers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_transfer public.club_transfers;
  v_is_system boolean := (select auth.uid()) is null
    or coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), '') = 'service_role';
begin
  if not v_is_system and not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  if exists (
    select 1 from public.clubs
    where career_id = p_career_id and id = p_destination_club_id
  ) then
    update public.clubs
    set
      budget_brl = budget_brl - p_fee_brl,
      reserved_brl = greatest(0, reserved_brl - p_fee_brl),
      updated_at = now()
    where career_id = p_career_id and id = p_destination_club_id;

    update public.players
    set
      club_id = p_destination_club_id,
      salary_brl = p_salary_brl,
      contract_end = p_contract_end,
      updated_at = now()
    where career_id = p_career_id and id = p_player_id;
  else
    update public.players
    set
      club_id = null,
      updated_at = now()
    where career_id = p_career_id and id = p_player_id;
  end if;

  if p_origin_club_id is not null and exists (
    select 1 from public.clubs
    where career_id = p_career_id and id = p_origin_club_id
  ) then
    update public.clubs
    set
      budget_brl = budget_brl + p_fee_brl,
      updated_at = now()
    where career_id = p_career_id and id = p_origin_club_id;
  end if;

  insert into public.club_transfers (
    career_id, id, player_id, player_name, player_overall, position,
    origin_club_id, origin_club_name, destination_club_id, destination_club_name,
    fee_brl, salary_brl, season, round, transferred_at
  )
  values (
    p_career_id, p_transfer_id, p_player_id, p_player_name, p_player_overall, p_position,
    p_origin_club_id, p_origin_club_name, p_destination_club_id, p_destination_club_name,
    p_fee_brl, p_salary_brl, p_season, p_round, now()
  )
  on conflict (career_id, id) do nothing
  returning * into v_transfer;

  return v_transfer;
end;
$$;

revoke all on function public.save_career_state_monotonic(text, text, text, integer, integer, bigint, jsonb, jsonb, bigint, boolean, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.save_career_state_minimal(text, text, text, integer, integer, bigint, jsonb, jsonb, bigint, boolean, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.complete_transfer_atomic(text, text, text, text, integer, text, text, text, text, text, bigint, bigint, text, integer, integer) from public, anon, authenticated;
revoke all on function public.update_club_tactics_atomic(text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.update_club_tactics_minimal(text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.claim_club_atomic(text, text, text) from public, anon, authenticated;
revoke all on function public.place_auction_bid_atomic(text, text, bigint, bigint, integer, integer) from public, anon, authenticated;

-- 6. Authoritative Minimal RPCs for Online Clients (Phase 2)

-- 6.1 Authoritative server clock (epoch ms)
create or replace function public.rpc_server_now()
returns bigint
language sql
volatile
security invoker
set search_path = public
as $$
  select (extract(epoch from clock_timestamp()) * 1000)::bigint;
$$;

revoke all on function public.rpc_server_now() from public, anon;
grant execute on function public.rpc_server_now() to authenticated;

-- 6.2 Incremental event catch-up (max 200 events per call)
create or replace function public.rpc_sync_since(
  p_career_id text,
  p_last_seq bigint default 0,
  p_limit integer default 200
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_career public.careers;
  v_limit integer := greatest(1, least(coalesce(p_limit, 200), 200));
  v_events jsonb;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Acesso negado à carreira %', p_career_id;
  end if;

  select * into v_career from public.careers where id = p_career_id;
  if not found then
    raise exception 'Carreira % não encontrada', p_career_id;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'seq', e.seq,
        'k', e.kind,
        'd', e.payload,
        'ts', (extract(epoch from e.created_at) * 1000)::bigint
      )
      order by e.seq asc
    ),
    '[]'::jsonb
  )
  into v_events
  from (
    select seq, kind, payload, created_at
    from public.career_events
    where career_id = p_career_id
      and seq > coalesce(p_last_seq, 0)
    order by seq asc
    limit v_limit
  ) e;

  return jsonb_build_object(
    'current_seq', v_career.event_seq,
    'checkpoint_seq', v_career.checkpoint_seq,
    'checkpoint_path', v_career.checkpoint_path,
    'state_hash', v_career.state_hash,
    'server_now_ms', (extract(epoch from clock_timestamp()) * 1000)::bigint,
    'events', v_events
  );
end;
$$;

revoke all on function public.rpc_sync_since(text, bigint, integer) from public, anon;
grant execute on function public.rpc_sync_since(text, bigint, integer) to authenticated;

-- 6.3 Commit club tactics (owner/admin only, optimistic revision check, broadcasts minimal delta)
create or replace function public.rpc_commit_tactics(
  p_career_id text,
  p_club_id text,
  p_tactics jsonb,
  p_base_rev bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_club public.clubs;
  v_now timestamptz := clock_timestamp();
  v_now_ms bigint := (extract(epoch from v_now) * 1000)::bigint;
  v_next_rev bigint;
  v_actor text;
  v_payload jsonb;
  v_seq bigint;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  select * into v_club
  from public.clubs
  where career_id = p_career_id and id = p_club_id
  for update;

  if not found then
    raise exception 'Clube não encontrado nesta carreira';
  end if;

  if v_club.owner_user_id is distinct from (select auth.uid()) and not public.is_career_admin(p_career_id) then
    raise exception 'Apenas o técnico dono do clube ou o administrador pode alterar a escalação';
  end if;

  if coalesce(p_base_rev, 0) < v_club.tactics_rev then
    return jsonb_build_object(
      'ok', false,
      'stale', true,
      'current_rev', v_club.tactics_rev
    );
  end if;

  v_next_rev := v_club.tactics_rev + 1;
  v_actor := coalesce(nullif(trim(p_tactics->>'updatedBy'), ''), v_club.owner_name, 'Técnico');
  v_payload := p_tactics || jsonb_build_object(
    'updatedAt', v_now_ms,
    'updatedBy', v_actor
  );

  update public.clubs
  set
    tactics_json = v_payload,
    tactics_rev = v_next_rev,
    tactics_updated_at = v_now,
    tactics_updated_by = v_actor,
    updated_at = v_now
  where career_id = p_career_id and id = p_club_id;

  v_seq := public.append_event(
    p_career_id,
    'tactics_committed',
    jsonb_build_object(
      'clubId', p_club_id,
      'rev', v_next_rev,
      'tatica', v_payload
    )
  );

  return jsonb_build_object(
    'ok', true,
    'seq', v_seq,
    'rev', v_next_rev,
    'updated_at_ms', v_now_ms
  );
end;
$$;

revoke all on function public.rpc_commit_tactics(text, text, jsonb, bigint) from public, anon;
grant execute on function public.rpc_commit_tactics(text, text, jsonb, bigint) to authenticated;

-- 6.4 Place auction bid (owner-only, atomic reserve lock/release, server anti-snipe)
create or replace function public.rpc_place_bid(
  p_career_id text,
  p_auction_id text,
  p_club_id text,
  p_fee_brl bigint,
  p_salary_brl bigint,
  p_years integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_career public.careers;
  v_auc public.transfer_auctions;
  v_club public.clubs;
  v_prev_fee bigint;
  v_prev_club_id text;
  v_available bigint;
  v_anti_snipe_mins integer;
  v_new_close timestamptz;
  v_new_anti_count integer;
  v_now timestamptz := clock_timestamp();
  v_now_ms bigint := (extract(epoch from v_now) * 1000)::bigint;
  v_bid_json jsonb;
  v_seq bigint;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  if p_fee_brl is null or p_fee_brl <= 0 or p_salary_brl is null or p_salary_brl <= 0 or p_years is null or p_years not between 1 and 5 then
    raise exception 'Valores de lance inválidos';
  end if;

  select * into v_career from public.careers where id = p_career_id;
  if not found or v_career.phase <> 'active' then
    raise exception 'Carreira não está ativa';
  end if;

  select * into v_auc
  from public.transfer_auctions
  where career_id = p_career_id and id = p_auction_id
  for update;

  if not found or v_auc.status <> 'ativo' then
    raise exception 'Leilão não está mais ativo';
  end if;

  if v_now >= v_auc.closes_at then
    raise exception 'Leilão já encerrado';
  end if;

  select * into v_club
  from public.clubs
  where career_id = p_career_id and id = p_club_id
  for update;

  if not found or v_club.owner_user_id is distinct from (select auth.uid()) then
    raise exception 'Você só pode enviar lances pelo seu próprio clube';
  end if;

  v_prev_fee := coalesce((v_auc.current_bid_json->>'valorTransferencia')::bigint, 0);
  v_prev_club_id := v_auc.current_bid_json->>'clubId';

  if p_fee_brl <= v_prev_fee then
    raise exception 'O lance precisa ser maior que o valor atual';
  end if;

  -- If the same club already holds the leading reserve on this auction, credit that back for free-cash check
  v_available := (v_club.budget_brl - v_club.reserved_brl)
    + case when v_prev_club_id = p_club_id then v_prev_fee else 0 end;

  if v_available < p_fee_brl then
    raise exception 'Caixa livre insuficiente para este lance';
  end if;

  -- Release previous leader's reserved funds (if different club)
  if v_prev_club_id is not null and v_prev_club_id <> p_club_id and v_prev_fee > 0 then
    update public.clubs
    set reserved_brl = greatest(0, reserved_brl - v_prev_fee),
        updated_at = v_now
    where career_id = p_career_id and id = v_prev_club_id;
  end if;

  -- Update bidder's reserved funds
  update public.clubs
  set reserved_brl = greatest(0, reserved_brl - case when v_prev_club_id = p_club_id then v_prev_fee else 0 end) + p_fee_brl,
      updated_at = v_now
  where career_id = p_career_id and id = p_club_id;

  v_anti_snipe_mins := greatest(1, coalesce((v_career.config_json->>'antiSnipeMinutos')::integer, 5));
  v_new_close := v_auc.closes_at;
  if (v_auc.closes_at - v_now) < make_interval(mins => v_anti_snipe_mins) then
    v_new_close := v_now + make_interval(mins => v_anti_snipe_mins);
  end if;
  v_new_anti_count := case when v_new_close > v_auc.closes_at then v_auc.anti_snipe_count + 1 else v_auc.anti_snipe_count end;

  insert into public.auction_bids (auction_id, career_id, club_id, user_id, fee_brl, salary_brl, years)
  values (p_auction_id, p_career_id, p_club_id, (select auth.uid()), p_fee_brl, p_salary_brl, p_years);

  v_bid_json := jsonb_build_object(
    'id', 'bid_' || v_now_ms || '_' || p_club_id,
    'clubId', p_club_id,
    'clubName', v_club.name,
    'ownerName', coalesce(v_club.owner_name, 'Técnico'),
    'isBot', false,
    'valorTransferencia', p_fee_brl,
    'salarioMensal', p_salary_brl,
    'duracaoAnos', p_years,
    'timestamp', v_now_ms
  );

  update public.transfer_auctions
  set
    closes_at = v_new_close,
    anti_snipe_count = v_new_anti_count,
    current_bid_json = v_bid_json,
    updated_at = v_now
  where career_id = p_career_id and id = p_auction_id;

  v_seq := public.append_event(
    p_career_id,
    'auction_bid',
    jsonb_build_object(
      'auctionId', p_auction_id,
      'clubId', p_club_id,
      'clubName', v_club.name,
      'ownerName', coalesce(v_club.owner_name, 'Técnico'),
      'isBot', false,
      'fee', p_fee_brl,
      'salary', p_salary_brl,
      'years', p_years,
      'closesAt', (extract(epoch from v_new_close) * 1000)::bigint,
      'antiSnipeCount', v_new_anti_count,
      'timestamp', v_now_ms
    )
  );

  return jsonb_build_object(
    'ok', true,
    'seq', v_seq,
    'closesAt', (extract(epoch from v_new_close) * 1000)::bigint,
    'antiSnipeCount', v_new_anti_count
  );
end;
$$;

revoke all on function public.rpc_place_bid(text, text, text, bigint, bigint, integer) from public, anon;
grant execute on function public.rpc_place_bid(text, text, text, bigint, bigint, integer) to authenticated;

-- 6.5 Idempotent auction close when due (pure SQL)
create or replace function public.rpc_close_auction_if_due(
  p_career_id text,
  p_auction_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_career public.careers;
  v_auc public.transfer_auctions;
  v_now timestamptz := clock_timestamp();
  v_now_ms bigint := (extract(epoch from v_now) * 1000)::bigint;
  v_winner_club_id text;
  v_winner_club public.clubs;
  v_fee bigint;
  v_salary bigint;
  v_years integer;
  v_player_name text;
  v_player_ovr integer;
  v_player_pos text;
  v_origin_club_id text;
  v_origin_club_name text;
  v_existing_owner_club_id text;
  v_existing_owner_user uuid;
  v_contract_end text;
  v_transfer_id text;
  v_seq bigint;
  v_is_system boolean := (select auth.uid()) is null
    or coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), '') = 'service_role';
begin
  if not v_is_system and not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  select * into v_career from public.careers where id = p_career_id;
  if not found then
    raise exception 'Carreira não encontrada';
  end if;

  select * into v_auc
  from public.transfer_auctions
  where career_id = p_career_id and id = p_auction_id
  for update;

  if not found then
    raise exception 'Leilão não encontrado';
  end if;

  if v_auc.status <> 'ativo' then
    return jsonb_build_object('ok', true, 'already_closed', true, 'status', v_auc.status);
  end if;

  if v_now < v_auc.closes_at then
    return jsonb_build_object(
      'ok', true,
      'closed', false,
      'closesAt', (extract(epoch from v_auc.closes_at) * 1000)::bigint
    );
  end if;

  v_winner_club_id := v_auc.current_bid_json->>'clubId';
  v_fee := coalesce((v_auc.current_bid_json->>'valorTransferencia')::bigint, 0);
  v_salary := coalesce((v_auc.current_bid_json->>'salarioMensal')::bigint, 100000);
  v_years := greatest(1, least(5, coalesce((v_auc.current_bid_json->>'duracaoAnos')::integer, 3)));

  select * into v_winner_club
  from public.clubs
  where career_id = p_career_id and id = v_winner_club_id
  for update;

  if not found then
    update public.transfer_auctions
    set status = 'cancelado', updated_at = v_now
    where career_id = p_career_id and id = p_auction_id;

    v_seq := public.append_event(
      p_career_id,
      'auction_closed',
      jsonb_build_object('auctionId', p_auction_id, 'status', 'cancelado')
    );
    return jsonb_build_object('ok', true, 'closed', true, 'status', 'cancelado', 'seq', v_seq);
  end if;

  -- Safeguard: human club players cannot leave via auction if owned by another human
  select p.club_id, c.owner_user_id
  into v_existing_owner_club_id, v_existing_owner_user
  from public.players p
  left join public.clubs c on c.career_id = p.career_id and c.id = p.club_id
  where p.career_id = p_career_id and p.id = v_auc.player_id;

  if v_existing_owner_club_id is not null
     and v_existing_owner_club_id <> v_winner_club_id
     and v_existing_owner_user is not null then
    update public.clubs
    set reserved_brl = greatest(0, reserved_brl - v_fee),
        updated_at = v_now
    where career_id = p_career_id and id = v_winner_club_id;

    update public.transfer_auctions
    set status = 'cancelado', updated_at = v_now
    where career_id = p_career_id and id = p_auction_id;

    v_seq := public.append_event(
      p_career_id,
      'auction_closed',
      jsonb_build_object('auctionId', p_auction_id, 'status', 'cancelado')
    );
    return jsonb_build_object('ok', true, 'closed', true, 'status', 'cancelado', 'seq', v_seq);
  end if;

  v_player_name := coalesce(v_auc.player_snapshot_json->>'nome', 'Jogador');
  v_player_ovr := greatest(40, least(99, coalesce((v_auc.player_snapshot_json->>'overall')::integer, 75)));
  v_player_pos := coalesce(v_auc.player_snapshot_json->>'posicao', 'MC');
  v_origin_club_id := coalesce(v_existing_owner_club_id, nullif(v_auc.player_snapshot_json->>'clubeId', ''));
  v_origin_club_name := coalesce(v_auc.player_snapshot_json->>'clubeAtualNome', 'Mercado Internacional');
  v_contract_end := (v_career.current_season + v_years)::text || '-12';
  v_transfer_id := 'trf_' || p_auction_id;

  -- Ensure market player exists in public.players before settling transfer
  insert into public.players (
    career_id, id, club_id, name, position, age, overall, potential,
    attributes_json, market_value_brl, salary_brl, contract_end, fitness, morale
  )
  values (
    p_career_id,
    v_auc.player_id,
    v_origin_club_id,
    v_player_name,
    v_player_pos,
    coalesce((v_auc.player_snapshot_json->>'idade')::integer, 24),
    v_player_ovr,
    greatest(v_player_ovr, coalesce((v_auc.player_snapshot_json->>'potencial')::integer, v_player_ovr)),
    coalesce(v_auc.player_snapshot_json->'atributos', '{}'::jsonb),
    coalesce((v_auc.player_snapshot_json->>'valorMercado')::bigint, v_fee),
    v_salary,
    v_contract_end,
    coalesce((v_auc.player_snapshot_json->>'condicaoFisica')::integer, 95),
    90
  )
  on conflict (career_id, id) do nothing;

  perform public.complete_transfer_atomic(
    p_career_id,
    v_transfer_id,
    v_auc.player_id,
    v_player_name,
    v_player_ovr,
    v_player_pos,
    v_origin_club_id,
    v_origin_club_name,
    v_winner_club_id,
    v_winner_club.name,
    v_fee,
    v_salary,
    v_contract_end,
    v_career.current_season,
    v_career.current_round
  );

  update public.transfer_auctions
  set status = 'encerrado', updated_at = v_now
  where career_id = p_career_id and id = p_auction_id;

  perform public.append_event(
    p_career_id,
    'auction_closed',
    jsonb_build_object(
      'auctionId', p_auction_id,
      'status', 'encerrado',
      'winnerClubId', v_winner_club_id,
      'fee', v_fee
    )
  );

  v_seq := public.append_event(
    p_career_id,
    'transfer_done',
    jsonb_build_object(
      'transferId', v_transfer_id,
      'playerId', v_auc.player_id,
      'playerName', v_player_name,
      'playerOverall', v_player_ovr,
      'posicao', v_player_pos,
      'origemClubId', v_origin_club_id,
      'origemNome', v_origin_club_name,
      'destinoClubId', v_winner_club_id,
      'destinoNome', v_winner_club.name,
      'fee', v_fee,
      'salary', v_salary,
      'contractEnd', v_contract_end,
      'timestamp', v_now_ms
    )
  );

  return jsonb_build_object(
    'ok', true,
    'closed', true,
    'status', 'encerrado',
    'winnerClubId', v_winner_club_id,
    'seq', v_seq
  );
end;
$$;

revoke all on function public.rpc_close_auction_if_due(text, text) from public, anon;
grant execute on function public.rpc_close_auction_if_due(text, text) to authenticated;

-- 6.6 Respond to incoming transfer offer (owner-only)
create or replace function public.rpc_respond_offer(
  p_career_id text,
  p_offer_id text,
  p_action text,
  p_counter_fee bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_offer public.incoming_offers;
  v_club public.clubs;
  v_career public.careers;
  v_now timestamptz := clock_timestamp();
  v_now_ms bigint := (extract(epoch from v_now) * 1000)::bigint;
  v_fee bigint;
  v_seq bigint;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  if p_action not in ('accept', 'reject', 'counter') then
    raise exception 'Ação inválida';
  end if;

  select * into v_offer
  from public.incoming_offers
  where career_id = p_career_id and id = p_offer_id
  for update;

  if not found or v_offer.status <> 'pendente' then
    raise exception 'Proposta não está mais pendente';
  end if;

  select * into v_club
  from public.clubs
  where career_id = p_career_id and id = v_offer.club_id
  for update;

  if not found or v_club.owner_user_id is distinct from (select auth.uid()) then
    raise exception 'Apenas o técnico dono do clube pode responder esta proposta';
  end if;

  if v_now >= v_offer.expires_at then
    update public.incoming_offers set status = 'expirada', updated_at = v_now
    where career_id = p_career_id and id = p_offer_id;
    return jsonb_build_object('ok', false, 'expired', true);
  end if;

  if p_action = 'reject' then
    update public.incoming_offers set status = 'recusada', updated_at = v_now
    where career_id = p_career_id and id = p_offer_id;
    return jsonb_build_object('ok', true, 'status', 'recusada');
  end if;

  if p_action = 'counter' then
    if p_counter_fee is null or p_counter_fee <= 0 then
      raise exception 'Valor de contraproposta inválido';
    end if;
    update public.incoming_offers
    set offer_json = offer_json || jsonb_build_object('contraPropostaValor', p_counter_fee),
        updated_at = v_now
    where career_id = p_career_id and id = p_offer_id;
    return jsonb_build_object('ok', true, 'status', 'pendente', 'counterFee', p_counter_fee);
  end if;

  -- Accept offer -> execute external sale via complete_transfer_atomic
  select * into v_career from public.careers where id = p_career_id;
  v_fee := coalesce((v_offer.offer_json->>'valorOferta')::bigint, 0);

  perform public.complete_transfer_atomic(
    p_career_id,
    'trf_offer_' || p_offer_id,
    v_offer.player_id,
    coalesce(v_offer.offer_json->'playerSnapshot'->>'nome', 'Jogador'),
    greatest(40, least(99, coalesce((v_offer.offer_json->'playerSnapshot'->>'overall')::integer, 75))),
    coalesce(v_offer.offer_json->'playerSnapshot'->>'posicao', 'MC'),
    v_offer.club_id,
    v_club.name,
    coalesce(v_offer.offer_json->>'buyerClubId', 'ext_buyer'),
    coalesce(v_offer.offer_json->>'buyerClubName', 'Clube Exterior'),
    v_fee,
    0,
    v_career.current_season::text || '-12',
    v_career.current_season,
    v_career.current_round
  );

  update public.incoming_offers set status = 'aceita', updated_at = v_now
  where career_id = p_career_id and id = p_offer_id;

  v_seq := public.append_event(
    p_career_id,
    'transfer_done',
    jsonb_build_object(
      'transferId', 'trf_offer_' || p_offer_id,
      'playerId', v_offer.player_id,
      'origemClubId', v_offer.club_id,
      'origemNome', v_club.name,
      'destinoClubId', coalesce(v_offer.offer_json->>'buyerClubId', 'ext_buyer'),
      'destinoNome', coalesce(v_offer.offer_json->>'buyerClubName', 'Clube Exterior'),
      'fee', v_fee,
      'timestamp', v_now_ms
    )
  );

  return jsonb_build_object('ok', true, 'status', 'aceita', 'seq', v_seq);
end;
$$;

revoke all on function public.rpc_respond_offer(text, text, text, bigint) from public, anon;
grant execute on function public.rpc_respond_offer(text, text, text, bigint) to authenticated;

-- 6.7 Send lobby chat message (member-only, <= 280 chars, 1 msg/sec rate limit)
create or replace function public.rpc_send_chat(
  p_career_id text,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member public.career_participants;
  v_clean text := trim(coalesce(p_body, ''));
  v_now timestamptz := clock_timestamp();
  v_now_ms bigint := (extract(epoch from v_now) * 1000)::bigint;
  v_msg_id uuid;
  v_seq bigint;
begin
  select * into v_member
  from public.career_participants
  where career_id = p_career_id and user_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  if char_length(v_clean) < 1 or char_length(v_clean) > 280 then
    raise exception 'Mensagem deve ter entre 1 e 280 caracteres';
  end if;

  if v_member.last_chat_at is not null and (v_now - v_member.last_chat_at) < interval '1 second' then
    raise exception 'Aguarde 1 segundo antes de enviar outra mensagem';
  end if;

  update public.career_participants
  set last_chat_at = v_now,
      last_seen_at = v_now
  where career_id = p_career_id and user_id = (select auth.uid());

  insert into public.lobby_messages (career_id, sender_id, sender_name, sender_color, body, created_at)
  values (p_career_id, (select auth.uid()), v_member.display_name, v_member.avatar_color, v_clean, v_now)
  returning id into v_msg_id;

  v_seq := public.append_event(
    p_career_id,
    'chat_message',
    jsonb_build_object(
      'id', v_msg_id::text,
      'senderId', (select auth.uid())::text,
      'senderName', v_member.display_name,
      'senderColor', v_member.avatar_color,
      'texto', v_clean,
      'timestamp', v_now_ms
    )
  );

  return jsonb_build_object('ok', true, 'id', v_msg_id::text, 'seq', v_seq);
end;
$$;

revoke all on function public.rpc_send_chat(text, text) from public, anon;
grant execute on function public.rpc_send_chat(text, text) to authenticated;

-- 6.8 Submit live match command (live fixture only, side owner/admin only, minute >= 1)
create or replace function public.rpc_submit_match_command(
  p_career_id text,
  p_fixture_id text,
  p_minute integer,
  p_side text,
  p_command_type text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fixture public.fixtures;
  v_target_club_id text;
  v_owner_id uuid;
  v_cmd_id uuid;
  v_seq bigint;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  if p_side not in ('home', 'away') or p_command_type not in ('substitution', 'tactic', 'swap_positions') then
    raise exception 'Comando de partida inválido';
  end if;

  if p_minute is null or p_minute not between 1 and 120 then
    raise exception 'Minuto de comando inválido';
  end if;

  select * into v_fixture
  from public.fixtures
  where career_id = p_career_id and id = p_fixture_id
  for update;

  if not found or v_fixture.status <> 'ao_vivo' then
    raise exception 'Partida não está ao vivo';
  end if;

  v_target_club_id := case when p_side = 'home' then v_fixture.home_club_id else v_fixture.away_club_id end;

  select owner_user_id into v_owner_id
  from public.clubs
  where career_id = p_career_id and id = v_target_club_id;

  if v_owner_id is distinct from (select auth.uid()) and not public.is_career_admin(p_career_id) then
    raise exception 'Você só pode enviar comandos para o seu próprio clube na partida';
  end if;

  insert into public.match_commands (career_id, fixture_id, minute, side, command_type, payload_json, created_by)
  values (p_career_id, p_fixture_id, p_minute, p_side, p_command_type, coalesce(p_payload, '{}'::jsonb), (select auth.uid()))
  returning id into v_cmd_id;

  v_seq := public.append_event(
    p_career_id,
    'match_command_queued',
    jsonb_build_object(
      'commandId', v_cmd_id::text,
      'fixtureId', p_fixture_id,
      'minute', p_minute,
      'side', p_side,
      'type', p_command_type
    )
  );

  return jsonb_build_object('ok', true, 'id', v_cmd_id::text, 'seq', v_seq);
end;
$$;

revoke all on function public.rpc_submit_match_command(text, text, integer, text, text, jsonb) from public, anon;
grant execute on function public.rpc_submit_match_command(text, text, integer, text, text, jsonb) to authenticated;

-- 6.9 Acknowledge halftime break
create or replace function public.rpc_ack_halftime(
  p_career_id text,
  p_fixture_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  select status into v_status
  from public.fixtures
  where career_id = p_career_id and id = p_fixture_id;

  if not found then
    raise exception 'Partida não encontrada';
  end if;

  return jsonb_build_object('ok', true, 'fixture_id', p_fixture_id, 'status', v_status);
end;
$$;

revoke all on function public.rpc_ack_halftime(text, text) from public, anon;
grant execute on function public.rpc_ack_halftime(text, text) to authenticated;

-- 6.10 Admin RPCs (strictly guarded by is_career_admin)
create or replace function public.rpc_admin_set_phase(
  p_career_id text,
  p_phase text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq bigint;
begin
  if not public.is_career_admin(p_career_id) then
    raise exception 'Apenas o administrador da carreira pode alterar a fase';
  end if;

  if p_phase not in ('entry', 'wizard', 'lobby', 'active') then
    raise exception 'Fase inválida';
  end if;

  update public.careers
  set phase = p_phase, updated_at = clock_timestamp()
  where id = p_career_id;

  v_seq := public.append_event(
    p_career_id,
    'phase_changed',
    jsonb_build_object('phase', p_phase)
  );

  return jsonb_build_object('ok', true, 'phase', p_phase, 'seq', v_seq);
end;
$$;

revoke all on function public.rpc_admin_set_phase(text, text) from public, anon;
grant execute on function public.rpc_admin_set_phase(text, text) to authenticated;

create or replace function public.rpc_admin_assign_club(
  p_career_id text,
  p_user_id uuid,
  p_club_id text,
  p_display_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_seq bigint;
begin
  if not public.is_career_admin(p_career_id) then
    raise exception 'Apenas o administrador pode atribuir clubes';
  end if;

  if not exists (select 1 from public.clubs where career_id = p_career_id and id = p_club_id) then
    raise exception 'Clube não encontrado nesta carreira';
  end if;

  select coalesce(nullif(trim(p_display_name), ''), display_name)
  into v_name
  from public.career_participants
  where career_id = p_career_id and user_id = p_user_id;

  if not found then
    raise exception 'Usuário não é participante desta carreira';
  end if;

  update public.clubs
  set owner_user_id = null, owner_name = null, updated_at = clock_timestamp()
  where career_id = p_career_id and owner_user_id = p_user_id;

  update public.clubs
  set owner_user_id = p_user_id, owner_name = v_name, updated_at = clock_timestamp()
  where career_id = p_career_id and id = p_club_id;

  update public.career_participants
  set club_id = p_club_id
  where career_id = p_career_id and user_id = p_user_id;

  v_seq := public.append_event(
    p_career_id,
    'club_assigned',
    jsonb_build_object('userId', p_user_id::text, 'clubId', p_club_id, 'ownerName', v_name)
  );

  return jsonb_build_object('ok', true, 'clubId', p_club_id, 'seq', v_seq);
end;
$$;

revoke all on function public.rpc_admin_assign_club(text, uuid, text, text) from public, anon;
grant execute on function public.rpc_admin_assign_club(text, uuid, text, text) to authenticated;

create or replace function public.rpc_admin_update_schedule(
  p_career_id text,
  p_next_round_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq bigint;
begin
  if not public.is_career_admin(p_career_id) then
    raise exception 'Apenas o administrador pode reagendar a rodada';
  end if;

  update public.careers
  set next_round_at = p_next_round_at, updated_at = clock_timestamp()
  where id = p_career_id;

  v_seq := public.append_event(
    p_career_id,
    'schedule_updated',
    jsonb_build_object('nextRoundAt', (extract(epoch from p_next_round_at) * 1000)::bigint)
  );

  return jsonb_build_object('ok', true, 'seq', v_seq);
end;
$$;

revoke all on function public.rpc_admin_update_schedule(text, timestamptz) from public, anon;
grant execute on function public.rpc_admin_update_schedule(text, timestamptz) to authenticated;

-- 7. Private Storage bucket `career-data` (checkpoints/, fixtures/, backups/) + RLS
insert into storage.buckets (id, name, public, file_size_limit)
values ('career-data', 'career-data', false, 5242880)
on conflict (id) do nothing;

do $$
begin
  drop policy if exists "Members can read career checkpoints and fixtures" on storage.objects;
  create policy "Members can read career checkpoints and fixtures"
    on storage.objects for select
    to authenticated
    using (
      bucket_id = 'career-data'
      and (storage.foldername(name))[1] in ('checkpoints', 'fixtures')
      and public.is_career_member((storage.foldername(name))[2])
    );

  drop policy if exists "Admins can read career backups" on storage.objects;
  create policy "Admins can read career backups"
    on storage.objects for select
    to authenticated
    using (
      bucket_id = 'career-data'
      and (storage.foldername(name))[1] = 'backups'
      and public.is_career_admin((storage.foldername(name))[2])
    );
exception
  when insufficient_privilege then
    raise notice 'Skipped storage.objects policy due to privilege boundary';
end $$;

-- 8. Daily Retention / Pruning (pg_cron)
create or replace function public.prune_old_career_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_c record;
begin
  for v_c in select id, checkpoint_seq from public.careers loop
    -- Keep events from recent checkpoints (last ~200 buffer) + last 7 days
    delete from public.career_events
    where career_id = v_c.id
      and seq < greatest(0, v_c.checkpoint_seq - 200)
      and created_at < now() - interval '7 days';

    -- Keep at most 200 lobby chat messages per room
    delete from public.lobby_messages
    where career_id = v_c.id
      and id not in (
        select id from public.lobby_messages
        where career_id = v_c.id
        order by created_at desc
        limit 200
      );

    -- Keep at most 300 news/admin logs per room
    delete from public.career_logs_news
    where career_id = v_c.id
      and id not in (
        select id from public.career_logs_news
        where career_id = v_c.id
        order by created_at desc
        limit 300
      );
  end loop;
end;
$$;

revoke all on function public.prune_old_career_data() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('br26-daily-prune');
    perform cron.schedule('br26-daily-prune', '15 4 * * *', $job$select public.prune_old_career_data();$job$);
  end if;
exception
  when others then
    -- cron.unschedule throws if job does not exist yet
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
      perform cron.schedule('br26-daily-prune', '15 4 * * *', $job$select public.prune_old_career_data();$job$);
    end if;
end $$;
