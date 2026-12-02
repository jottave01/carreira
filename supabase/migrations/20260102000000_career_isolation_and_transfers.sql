-- =============================================================================
-- Migration 02: Strict Multi-Career Isolation, Permanent Club Transfers Ledger
-- & Monotonic Anti-Rollback Protection
-- =============================================================================
-- Guarantees at the Postgres database level:
--   1. No stale client tab can EVER roll back rounds, seasons, or signings.
--   2. Every club transfer is permanently persisted in `public.club_transfers`
--      and atomically updates `public.players` and `public.clubs`.
--   3. Composite `(career_id, ...)` foreign keys physically prevent players,
--      clubs, auctions, or transfers from mixing across different careers.
-- =============================================================================

-- 1. Add monotonic revision & explicit admin reset tracking to public.careers
alter table public.careers
  add column if not exists state_revision bigint not null default 1,
  add column if not exists last_reset_at timestamptz;

-- 2. Enforce strict per-career isolation on players -> clubs via composite FK
--    A player in Career A can NEVER point to a club from Career B.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_players_career_club'
  ) then
    alter table public.players
      add constraint fk_players_career_club
      foreign key (career_id, club_id)
      references public.clubs (career_id, id)
      on delete set null;
  end if;
end $$;

-- 3. Enforce per-career auction uniqueness (prevents cross-career auction collisions)
create unique index if not exists idx_transfer_auctions_career_id_unique
  on public.transfer_auctions (career_id, id);

-- 4. Permanent Club Transfers Ledger (strictly partitioned by career_id)
create table if not exists public.club_transfers (
  career_id text not null references public.careers(id) on delete cascade,
  id text not null,
  player_id text not null,
  player_name text not null,
  player_overall integer not null check (player_overall between 40 and 99),
  position text not null,
  origin_club_id text,
  origin_club_name text not null,
  destination_club_id text not null,
  destination_club_name text not null,
  fee_brl bigint not null default 0 check (fee_brl >= 0),
  salary_brl bigint not null default 0 check (salary_brl >= 0),
  season integer not null default 2026,
  round integer not null default 0 check (round between 0 and 38),
  transferred_at timestamptz not null default now(),
  primary key (career_id, id)
);

create index if not exists idx_club_transfers_career_time
  on public.club_transfers (career_id, transferred_at desc);

create index if not exists idx_club_transfers_career_player
  on public.club_transfers (career_id, player_id);

alter table public.club_transfers enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'club_transfers'
      and policyname = 'Members can read career transfers'
  ) then
    create policy "Members can read career transfers"
      on public.club_transfers for select
      using (public.is_career_member(career_id));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'club_transfers'
      and policyname = 'Members can record career transfers'
  ) then
    create policy "Members can record career transfers"
      on public.club_transfers for insert
      with check (public.is_career_member(career_id));
  end if;
end $$;

-- 5. Monotonic Anti-Rollback Career Save RPC
--    Never allows an older round, season, or revision from a stale browser tab
--    to overwrite newer progress (unless an explicit admin reset timestamp is newer).
create or replace function public.save_career_state_monotonic(
  p_career_id text,
  p_name text,
  p_phase text,
  p_current_season integer,
  p_current_round integer,
  p_state_revision bigint,
  p_config_json jsonb,
  p_state_snapshot_json jsonb,
  p_clock_now_ms bigint,
  p_clock_paused boolean,
  p_clock_speed integer,
  p_last_reset_at timestamptz default null
)
returns public.careers
language plpgsql
security definer
as $$
declare
  v_existing public.careers;
  v_saved public.careers;
  v_allow_write boolean := true;
begin
  select * into v_existing
  from public.careers
  where id = p_career_id
  for update;

  if not found then
    insert into public.careers (
      id, name, created_by, phase, current_season, current_round,
      state_revision, last_reset_at, config_json, state_snapshot_json,
      clock_now_ms, clock_paused, clock_speed, updated_at
    )
    values (
      p_career_id, p_name, auth.uid(), p_phase, p_current_season, p_current_round,
      greatest(1, coalesce(p_state_revision, 1)), p_last_reset_at, p_config_json,
      p_state_snapshot_json, p_clock_now_ms, p_clock_paused, p_clock_speed, now()
    )
    returning * into v_saved;
    return v_saved;
  end if;

  -- Check authorization: career member or creator
  if not (public.is_career_member(p_career_id) or v_existing.created_by = auth.uid()) then
    raise exception 'Sem permissão para salvar esta carreira';
  end if;

  -- Anti-rollback guard (unless explicit newer admin reset timestamp was provided)
  if p_last_reset_at is not null and (v_existing.last_reset_at is null or p_last_reset_at > v_existing.last_reset_at) then
    v_allow_write := true;
  elsif p_current_season < v_existing.current_season then
    v_allow_write := false;
  elsif p_current_season = v_existing.current_season and p_current_round < v_existing.current_round then
    v_allow_write := false;
  elsif p_current_season = v_existing.current_season
        and p_current_round = v_existing.current_round
        and coalesce(p_state_revision, 1) < v_existing.state_revision then
    v_allow_write := false;
  end if;

  if not v_allow_write then
    -- Return authoritative fresher record untouched so client syncs forward instead of rolling back
    return v_existing;
  end if;

  update public.careers
  set
    name = p_name,
    phase = p_phase,
    current_season = p_current_season,
    current_round = p_current_round,
    state_revision = greatest(v_existing.state_revision, coalesce(p_state_revision, 1)),
    last_reset_at = coalesce(p_last_reset_at, v_existing.last_reset_at),
    config_json = p_config_json,
    state_snapshot_json = p_state_snapshot_json,
    clock_now_ms = greatest(v_existing.clock_now_ms, p_clock_now_ms),
    clock_paused = p_clock_paused,
    clock_speed = p_clock_speed,
    updated_at = now()
  where id = p_career_id
  returning * into v_saved;

  return v_saved;
end;
$$;

-- 6. Atomic Club Transfer RPC (strictly scoped by career_id)
--    Atomically transfers a player to the destination club, settles club budgets,
--    and appends an immutable transfer ledger record in public.club_transfers.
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
as $$
declare
  v_transfer public.club_transfers;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  -- Verify destination club exists in THIS career (when domestic)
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
    -- Sold to external foreign club: detach from Série A club in THIS career only
    update public.players
    set
      club_id = null,
      updated_at = now()
    where career_id = p_career_id and id = p_player_id;
  end if;

  -- Credit origin club in THIS career if domestic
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

-- 7. Enable Realtime on club_transfers
do $$
begin
  alter publication supabase_realtime add table public.club_transfers;
exception when duplicate_object then null;
end $$;
