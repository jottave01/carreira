-- =============================================================================
-- Brasileirão 2026 — Modo Carreira Multiplayer
-- Production Supabase Schema, Row Level Security (RLS), Atomic RPCs & Realtime
-- =============================================================================

create extension if not exists "pgcrypto";

-- 1. CAREERS (Authoritative League Rooms)
create table if not exists public.careers (
  id text primary key,
  name text not null,
  created_by uuid references auth.users(id) on delete set null,
  phase text not null default 'lobby' check (phase in ('entry', 'wizard', 'lobby', 'active')),
  current_season integer not null default 2026,
  current_round integer not null default 0 check (current_round between 0 and 38),
  config_json jsonb not null,
  state_snapshot_json jsonb,
  clock_now_ms bigint not null,
  clock_paused boolean not null default false,
  clock_speed integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. CAREER PARTICIPANTS (Human Managers + Admin Role)
create table if not exists public.career_participants (
  career_id text not null references public.careers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  avatar_color text not null default '#166534',
  is_admin boolean not null default false,
  club_id text,
  last_seen_at timestamptz not null default now(),
  joined_at timestamptz not null default now(),
  primary key (career_id, user_id)
);

-- 3. CLUBS (Live Synchronized Tactics, Lineups, Finances & Ownership)
create table if not exists public.clubs (
  career_id text not null references public.careers(id) on delete cascade,
  id text not null,
  slug text not null,
  name text not null,
  owner_user_id uuid references auth.users(id) on delete set null,
  owner_name text,
  budget_brl bigint not null default 0,
  reserved_brl bigint not null default 0,
  tactics_json jsonb not null,
  tactics_updated_at timestamptz not null default now(),
  tactics_updated_by text,
  infra_json jsonb not null default '{}'::jsonb,
  board_confidence integer not null default 75 check (board_confidence between 0 and 100),
  updated_at timestamptz not null default now(),
  primary key (career_id, id)
);

create index if not exists idx_clubs_career_owner on public.clubs (career_id, owner_user_id);

-- 4. PLAYERS (Squads, Contracts, Fatigue, Injuries & Season Stats)
create table if not exists public.players (
  career_id text not null references public.careers(id) on delete cascade,
  id text not null,
  club_id text,
  name text not null,
  position text not null,
  age integer not null,
  overall integer not null check (overall between 40 and 99),
  potential integer not null check (potential between 40 and 99),
  attributes_json jsonb not null,
  market_value_brl bigint not null,
  salary_brl bigint not null,
  contract_end text not null,
  fitness integer not null default 95,
  morale integer not null default 80,
  injury_rounds integer not null default 0,
  suspended_rounds integer not null default 0,
  stats_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (career_id, id)
);

create index if not exists idx_players_career_club on public.players (career_id, club_id);

-- 5. TRANSFER AUCTIONS & BIDS (Anti-Snipe Safe)
create table if not exists public.transfer_auctions (
  id text primary key,
  career_id text not null references public.careers(id) on delete cascade,
  player_id text not null,
  player_snapshot_json jsonb not null,
  status text not null default 'ativo' check (status in ('ativo', 'encerrado', 'cancelado')),
  opened_at timestamptz not null default now(),
  closes_at timestamptz not null,
  anti_snipe_count integer not null default 0,
  current_bid_json jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_auctions_career_status on public.transfer_auctions (career_id, status, closes_at);

create table if not exists public.auction_bids (
  id uuid primary key default gen_random_uuid(),
  auction_id text not null references public.transfer_auctions(id) on delete cascade,
  career_id text not null references public.careers(id) on delete cascade,
  club_id text not null,
  user_id uuid references auth.users(id) on delete set null,
  fee_brl bigint not null check (fee_brl > 0),
  salary_brl bigint not null check (salary_brl > 0),
  years integer not null check (years between 1 and 5),
  created_at timestamptz not null default now()
);

-- 6. FIXTURES & LIVE MATCH COMMANDS (Deterministic Event-Sourced Playback)
create table if not exists public.fixtures (
  career_id text not null references public.careers(id) on delete cascade,
  id text not null,
  season integer not null,
  round integer not null check (round between 1 and 38),
  home_club_id text not null,
  away_club_id text not null,
  scheduled_at timestamptz not null,
  status text not null default 'agendado' check (status in ('agendado', 'ao_vivo', 'encerrado')),
  seed bigint not null,
  engine_version text,
  result_json jsonb,
  updated_at timestamptz not null default now(),
  primary key (career_id, id)
);

create index if not exists idx_fixtures_career_round on public.fixtures (career_id, season, round);

create table if not exists public.match_commands (
  id uuid primary key default gen_random_uuid(),
  career_id text not null references public.careers(id) on delete cascade,
  fixture_id text not null,
  minute integer not null check (minute between 1 and 120),
  side text not null check (side in ('home', 'away')),
  command_type text not null check (command_type in ('substitution', 'tactic', 'swap_positions')),
  payload_json jsonb not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_match_commands_fixture on public.match_commands (career_id, fixture_id, minute);

-- 7. LOBBY CHAT & NEWS/LOGS
create table if not exists public.lobby_messages (
  id uuid primary key default gen_random_uuid(),
  career_id text not null references public.careers(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null,
  sender_name text not null,
  sender_color text not null default '#166534',
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create table if not exists public.career_logs_news (
  id uuid primary key default gen_random_uuid(),
  career_id text not null references public.careers(id) on delete cascade,
  kind text not null check (kind in ('news', 'admin_log')),
  round integer not null default 0,
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);

-- =============================================================================
-- ROW LEVEL SECURITY (RLS)
-- =============================================================================

alter table public.careers enable row level security;
alter table public.career_participants enable row level security;
alter table public.clubs enable row level security;
alter table public.players enable row level security;
alter table public.transfer_auctions enable row level security;
alter table public.auction_bids enable row level security;
alter table public.fixtures enable row level security;
alter table public.match_commands enable row level security;
alter table public.lobby_messages enable row level security;
alter table public.career_logs_news enable row level security;

-- Helper: verifies whether current user participates in a career room
create or replace function public.is_career_member(p_career_id text)
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1
    from public.career_participants cp
    where cp.career_id = p_career_id
      and cp.user_id = auth.uid()
  );
$$;

-- Helper: verifies whether current user is admin of a career room
create or replace function public.is_career_admin(p_career_id text)
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1
    from public.career_participants cp
    where cp.career_id = p_career_id
      and cp.user_id = auth.uid()
      and cp.is_admin = true
  );
$$;

-- Careers policies
create policy "Members can read their careers"
  on public.careers for select
  using (public.is_career_member(id) or created_by = auth.uid());

create policy "Authenticated users can create careers"
  on public.careers for insert
  with check (auth.uid() = created_by);

create policy "Admins can update or delete careers"
  on public.careers for update
  using (public.is_career_admin(id));

create policy "Admins can delete careers"
  on public.careers for delete
  using (public.is_career_admin(id));

-- Participants policies
create policy "Members can read room participants"
  on public.career_participants for select
  using (public.is_career_member(career_id));

create policy "Users can join career as themselves"
  on public.career_participants for insert
  with check (auth.uid() = user_id);

create policy "Users update own presence"
  on public.career_participants for update
  using (auth.uid() = user_id or public.is_career_admin(career_id));

-- Clubs policies: EVERY member can scout any rival's live lineup/tactics, ONLY the club owner (or admin) can edit!
create policy "Members can read all clubs and live rival lineups"
  on public.clubs for select
  using (public.is_career_member(career_id));

create policy "Club owner or admin can update club tactics"
  on public.clubs for update
  using (owner_user_id = auth.uid() or public.is_career_admin(career_id))
  with check (owner_user_id = auth.uid() or public.is_career_admin(career_id));

-- Players, Fixtures, Auctions, Bids, Match Commands, Chat, News
create policy "Members can read career players"
  on public.players for select using (public.is_career_member(career_id));

create policy "Members can read fixtures"
  on public.fixtures for select using (public.is_career_member(career_id));

create policy "Members can read auctions"
  on public.transfer_auctions for select using (public.is_career_member(career_id));

create policy "Members can read auction bids"
  on public.auction_bids for select using (public.is_career_member(career_id));

create policy "Members can read match commands"
  on public.match_commands for select using (public.is_career_member(career_id));

create policy "Club owners can submit live match commands"
  on public.match_commands for insert
  with check (public.is_career_member(career_id) and auth.uid() = created_by);

create policy "Members can read and send lobby messages"
  on public.lobby_messages for select using (public.is_career_member(career_id));

create policy "Members can insert own lobby messages"
  on public.lobby_messages for insert
  with check (public.is_career_member(career_id) and auth.uid() = sender_id);

create policy "Members can read career news"
  on public.career_logs_news for select using (public.is_career_member(career_id));

-- =============================================================================
-- ATOMIC MULTIPLAYER RPCs (SECURITY DEFINER)
-- =============================================================================

-- 1. Live Synchronized Club Tactics Update (immediately visible to rival scouting)
create or replace function public.update_club_tactics_atomic(
  p_career_id text,
  p_club_id text,
  p_tactics_json jsonb,
  p_actor_name text default null
)
returns public.clubs
language plpgsql
security definer
as $$
declare
  v_club public.clubs;
begin
  select * into v_club
  from public.clubs
  where career_id = p_career_id and id = p_club_id
  for update;

  if not found then
    raise exception 'Clube não encontrado nesta carreira';
  end if;

  if v_club.owner_user_id is distinct from auth.uid() and not public.is_career_admin(p_career_id) then
    raise exception 'Apenas o técnico dono do clube ou o administrador pode alterar a escalação';
  end if;

  update public.clubs
  set
    tactics_json = p_tactics_json || jsonb_build_object(
      'updatedAt', (extract(epoch from now()) * 1000)::bigint,
      'updatedBy', coalesce(p_actor_name, v_club.owner_name, 'Técnico')
    ),
    tactics_updated_at = now(),
    tactics_updated_by = coalesce(p_actor_name, v_club.owner_name, 'Técnico'),
    updated_at = now()
  where career_id = p_career_id and id = p_club_id
  returning * into v_club;

  return v_club;
end;
$$;

-- 2. Atomic Club Claim in Multiplayer Lobby (prevents two players claiming the same club)
create or replace function public.claim_club_atomic(
  p_career_id text,
  p_club_id text,
  p_display_name text
)
returns public.clubs
language plpgsql
security definer
as $$
declare
  v_club public.clubs;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta sala';
  end if;

  select * into v_club
  from public.clubs
  where career_id = p_career_id and id = p_club_id
  for update;

  if not found then
    raise exception 'Clube não encontrado';
  end if;

  if v_club.owner_user_id is not null and v_club.owner_user_id <> auth.uid() then
    raise exception 'Este clube já foi escolhido por outro técnico';
  end if;

  -- Release any previous club owned by this user in the same career
  update public.clubs
  set owner_user_id = null, owner_name = null, updated_at = now()
  where career_id = p_career_id and owner_user_id = auth.uid();

  update public.clubs
  set owner_user_id = auth.uid(), owner_name = p_display_name, updated_at = now()
  where career_id = p_career_id and id = p_club_id
  returning * into v_club;

  update public.career_participants
  set club_id = p_club_id, last_seen_at = now()
  where career_id = p_career_id and user_id = auth.uid();

  return v_club;
end;
$$;

-- 3. Atomic Anti-Snipe Auction Bid
create or replace function public.place_auction_bid_atomic(
  p_auction_id text,
  p_club_id text,
  p_fee_brl bigint,
  p_salary_brl bigint,
  p_years integer,
  p_anti_snipe_minutes integer default 5
)
returns public.transfer_auctions
language plpgsql
security definer
as $$
declare
  v_auc public.transfer_auctions;
  v_club public.clubs;
  v_prev_fee bigint;
  v_new_close timestamptz;
begin
  select * into v_auc from public.transfer_auctions where id = p_auction_id for update;
  if not found or v_auc.status <> 'ativo' then
    raise exception 'Leilão não está mais ativo';
  end if;

  if now() >= v_auc.closes_at then
    raise exception 'Leilão já encerrado';
  end if;

  select * into v_club
  from public.clubs
  where career_id = v_auc.career_id and id = p_club_id
  for update;

  if not found or v_club.owner_user_id <> auth.uid() then
    raise exception 'Você só pode enviar lances pelo seu próprio clube';
  end if;

  v_prev_fee := coalesce((v_auc.current_bid_json->>'valorTransferencia')::bigint, 0);
  if p_fee_brl <= v_prev_fee then
    raise exception 'O lance precisa ser maior que o valor atual';
  end if;

  if (v_club.budget_brl - v_club.reserved_brl) < p_fee_brl then
    raise exception 'Caixa livre insuficiente para este lance';
  end if;

  v_new_close := v_auc.closes_at;
  if (v_auc.closes_at - now()) < make_interval(mins => p_anti_snipe_minutes) then
    v_new_close := now() + make_interval(mins => p_anti_snipe_minutes);
  end if;

  insert into public.auction_bids (auction_id, career_id, club_id, user_id, fee_brl, salary_brl, years)
  values (p_auction_id, v_auc.career_id, p_club_id, auth.uid(), p_fee_brl, p_salary_brl, p_years);

  update public.transfer_auctions
  set
    closes_at = v_new_close,
    anti_snipe_count = case when v_new_close > v_auc.closes_at then v_auc.anti_snipe_count + 1 else v_auc.anti_snipe_count end,
    current_bid_json = jsonb_build_object(
      'clubId', p_club_id,
      'clubName', v_club.name,
      'ownerName', coalesce(v_club.owner_name, 'Técnico'),
      'isBot', false,
      'valorTransferencia', p_fee_brl,
      'salarioMensal', p_salary_brl,
      'duracaoAnos', p_years,
      'timestamp', (extract(epoch from now()) * 1000)::bigint
    ),
    updated_at = now()
  where id = p_auction_id
  returning * into v_auc;

  return v_auc;
end;
$$;

-- =============================================================================
-- SUPABASE REALTIME PUBLICATION
-- =============================================================================
do $$
begin
  alter publication supabase_realtime add table public.clubs;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.career_participants;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.transfer_auctions;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.auction_bids;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.fixtures;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.match_commands;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.lobby_messages;
exception when duplicate_object then null;
end $$;
