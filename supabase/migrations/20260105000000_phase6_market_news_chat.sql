-- =============================================================================
-- Migration 05 (Phase 6): Open Auction, Cursor News/Chat, Incoming Offers,
-- Tactics Optimistic Revisions & Private Presence Policy
-- =============================================================================

-- 1. Partial unique index & cursor indexes
create unique index if not exists uq_active_auction_per_player
  on public.transfer_auctions (career_id, player_id)
  where status = 'ativo';

create index if not exists idx_career_logs_news_cursor
  on public.career_logs_news (career_id, created_at asc, id asc)
  where kind = 'news';

create index if not exists idx_lobby_messages_career_created
  on public.lobby_messages (career_id, created_at desc);

-- 2. Allow private Realtime Presence (join/leave only) while keeping Broadcast SELECT-only
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'realtime' and tablename = 'messages'
      and policyname = 'Career members can receive private presence'
  ) then
    create policy "Career members can receive private presence"
      on realtime.messages for select
      to authenticated
      using (
        extension = 'presence'
        and (select realtime.topic()) like 'career:%'
        and public.is_career_member(substring((select realtime.topic()) from 8))
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'realtime' and tablename = 'messages'
      and policyname = 'Career members can publish own presence'
  ) then
    create policy "Career members can publish own presence"
      on realtime.messages for insert
      to authenticated
      with check (
        extension = 'presence'
        and (select realtime.topic()) like 'career:%'
        and public.is_career_member(substring((select realtime.topic()) from 8))
      );
  end if;
exception
  when insufficient_privilege then
    raise notice 'Skipped realtime.messages presence policy due to privilege boundary';
end $$;

-- 3. Open a brand-new public transfer auction atomically (server-authoritative)
create or replace function public.rpc_open_auction(
  p_career_id text,
  p_club_id text,
  p_player_id text,
  p_player_snapshot jsonb,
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
  v_club public.clubs;
  v_now timestamptz := clock_timestamp();
  v_now_ms bigint := (extract(epoch from v_now) * 1000)::bigint;
  v_available bigint;
  v_duration_hours integer;
  v_closes_at timestamptz;
  v_closes_at_ms bigint;
  v_auction_id text;
  v_existing_owner_club_id text;
  v_existing_owner_user uuid;
  v_compact_snap jsonb;
  v_bid_json jsonb;
  v_seq bigint;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  if p_player_id is null or trim(p_player_id) = '' then
    raise exception 'Jogador inválido';
  end if;

  if p_fee_brl is null or p_fee_brl <= 0 or p_salary_brl is null or p_salary_brl <= 0 or p_years is null or p_years not between 1 and 5 then
    raise exception 'Valores de lance inválidos';
  end if;

  select * into v_career from public.careers where id = p_career_id;
  if not found or v_career.phase <> 'active' then
    raise exception 'Carreira não está ativa';
  end if;

  select * into v_club
  from public.clubs
  where career_id = p_career_id and id = p_club_id
  for update;

  if not found or v_club.owner_user_id is distinct from (select auth.uid()) then
    raise exception 'Você só pode abrir leilões pelo seu próprio clube';
  end if;

  -- Prevent duplicate active auction on same player
  perform 1
  from public.transfer_auctions
  where career_id = p_career_id
    and player_id = p_player_id
    and status = 'ativo'
  for update;

  if found then
    raise exception 'Já existe um leilão ativo para este jogador';
  end if;

  -- Prevent auctioning a player owned by a human club
  select p.club_id, c.owner_user_id
  into v_existing_owner_club_id, v_existing_owner_user
  from public.players p
  left join public.clubs c on c.career_id = p.career_id and c.id = p.club_id
  where p.career_id = p_career_id and p.id = p_player_id;

  if v_existing_owner_club_id is not null and v_existing_owner_club_id = p_club_id then
    raise exception 'Este jogador já pertence ao seu elenco';
  end if;

  if v_existing_owner_user is not null then
    raise exception 'Jogador pertence a um clube humano e não pode ser leiloado diretamente';
  end if;

  v_available := v_club.budget_brl - v_club.reserved_brl;
  if v_available < p_fee_brl then
    raise exception 'Caixa livre insuficiente para abrir este leilão';
  end if;

  update public.clubs
  set reserved_brl = reserved_brl + p_fee_brl,
      updated_at = v_now
  where career_id = p_career_id and id = p_club_id;

  v_duration_hours := greatest(1, least(24, coalesce((v_career.config_json->>'duracaoLeilaoHoras')::integer, 5)));
  v_closes_at := v_now + make_interval(hours => v_duration_hours);
  v_closes_at_ms := (extract(epoch from v_closes_at) * 1000)::bigint;
  v_auction_id := 'auc_' || p_career_id || '_' || p_player_id || '_' || v_now_ms;

  v_compact_snap := jsonb_strip_nulls(jsonb_build_object(
    'id', p_player_id,
    'nome', coalesce(p_player_snapshot->>'nome', 'Jogador'),
    'posicao', coalesce(p_player_snapshot->>'posicao', 'MC'),
    'overall', greatest(40, least(99, coalesce((p_player_snapshot->>'overall')::integer, 75))),
    'potencial', greatest(40, least(99, coalesce((p_player_snapshot->>'potencial')::integer, 75))),
    'idade', greatest(15, least(45, coalesce((p_player_snapshot->>'idade')::integer, 24))),
    'valorMercado', coalesce((p_player_snapshot->>'valorMercado')::bigint, p_fee_brl),
    'salarioMensal', coalesce((p_player_snapshot->>'salarioMensal')::bigint, p_salary_brl),
    'clubeId', nullif(coalesce(v_existing_owner_club_id, p_player_snapshot->>'clubeId'), ''),
    'clubeAtualNome', coalesce(p_player_snapshot->>'clubeAtualNome', 'Mercado Internacional'),
    'ligaOrigem', p_player_snapshot->>'ligaOrigem',
    'nacionalidade', coalesce(p_player_snapshot->>'nacionalidade', 'Brasil'),
    'bandeira', coalesce(p_player_snapshot->>'bandeira', '🇧🇷')
  ));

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

  insert into public.transfer_auctions (
    id, career_id, player_id, player_snapshot_json, status,
    opened_at, closes_at, anti_snipe_count, current_bid_json, updated_at
  )
  values (
    v_auction_id, p_career_id, p_player_id, v_compact_snap, 'ativo',
    v_now, v_closes_at, 0, v_bid_json, v_now
  );

  insert into public.auction_bids (auction_id, career_id, club_id, user_id, fee_brl, salary_brl, years, created_at)
  values (v_auction_id, p_career_id, p_club_id, (select auth.uid()), p_fee_brl, p_salary_brl, p_years, v_now);

  v_seq := public.append_event(
    p_career_id,
    'auction_opened',
    jsonb_build_object(
      'auctionId', v_auction_id,
      'playerId', p_player_id,
      'playerSnapshot', v_compact_snap,
      'clubId', p_club_id,
      'clubName', v_club.name,
      'ownerName', coalesce(v_club.owner_name, 'Técnico'),
      'fee', p_fee_brl,
      'salary', p_salary_brl,
      'years', p_years,
      'openedAt', v_now_ms,
      'closesAt', v_closes_at_ms
    )
  );

  return jsonb_build_object(
    'ok', true,
    'auctionId', v_auction_id,
    'seq', v_seq,
    'openedAt', v_now_ms,
    'closesAt', v_closes_at_ms
  );
end;
$$;

revoke all on function public.rpc_open_auction(text, text, text, jsonb, bigint, bigint, integer) from public, anon;
grant execute on function public.rpc_open_auction(text, text, text, jsonb, bigint, bigint, integer) to authenticated;

-- 4. Cursor-paginated incremental news reader (max 40 rows per call)
create or replace function public.rpc_fetch_news_since(
  p_career_id text,
  p_after_created_at timestamptz default null,
  p_limit integer default 40
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 40), 40));
  v_items jsonb;
  v_latest timestamptz;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', n.id::text,
        'rodada', n.round,
        'categoria', 'Rodada',
        'titulo', n.title,
        'resumo', n.body,
        'timestamp', (extract(epoch from n.created_at) * 1000)::bigint,
        'createdAt', n.created_at
      )
      order by n.created_at asc, n.id asc
    ),
    '[]'::jsonb
  ),
  max(n.created_at)
  into v_items, v_latest
  from (
    select id, round, title, body, created_at
    from public.career_logs_news
    where career_id = p_career_id
      and kind = 'news'
      and (p_after_created_at is null or created_at > p_after_created_at)
    order by created_at asc, id asc
    limit v_limit
  ) n;

  return jsonb_build_object(
    'items', v_items,
    'latest_created_at', coalesce(v_latest, p_after_created_at)
  );
end;
$$;

revoke all on function public.rpc_fetch_news_since(text, timestamptz, integer) from public, anon;
grant execute on function public.rpc_fetch_news_since(text, timestamptz, integer) to authenticated;

-- 5. Recent lobby chat messages on join (max 50 rows)
create or replace function public.rpc_fetch_recent_chat(
  p_career_id text,
  p_limit integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 50));
  v_messages jsonb;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id::text,
        'senderId', coalesce(m.sender_id::text, ''),
        'senderName', m.sender_name,
        'senderColor', m.sender_color,
        'texto', m.body,
        'timestamp', (extract(epoch from m.created_at) * 1000)::bigint
      )
      order by m.created_at asc, m.id asc
    ),
    '[]'::jsonb
  )
  into v_messages
  from (
    select id, sender_id, sender_name, sender_color, body, created_at
    from public.lobby_messages
    where career_id = p_career_id
    order by created_at desc, id desc
    limit v_limit
  ) m;

  return jsonb_build_object('messages', v_messages);
end;
$$;

revoke all on function public.rpc_fetch_recent_chat(text, integer) from public, anon;
grant execute on function public.rpc_fetch_recent_chat(text, integer) to authenticated;

-- 6. Owner-only pending incoming offers reader
create or replace function public.rpc_fetch_incoming_offers(
  p_career_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_offers jsonb;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  select coalesce(
    jsonb_agg(
      (o.offer_json || jsonb_build_object(
        'id', o.id,
        'playerId', o.player_id,
        'status', o.status,
        'expiraEm', (extract(epoch from o.expires_at) * 1000)::bigint
      ))
      order by o.created_at desc
    ),
    '[]'::jsonb
  )
  into v_offers
  from public.incoming_offers o
  join public.clubs c
    on c.career_id = o.career_id
   and c.id = o.club_id
  where o.career_id = p_career_id
    and o.status = 'pendente'
    and c.owner_user_id = (select auth.uid());

  return jsonb_build_object('offers', v_offers);
end;
$$;

revoke all on function public.rpc_fetch_incoming_offers(text) from public, anon;
grant execute on function public.rpc_fetch_incoming_offers(text) to authenticated;

-- 7. Lightweight tactics revisions map for optimistic locking (~150 B)
create or replace function public.rpc_get_club_tactics_revs(
  p_career_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_revs jsonb;
begin
  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta carreira';
  end if;

  select coalesce(
    jsonb_object_agg(c.id, c.tactics_rev),
    '{}'::jsonb
  )
  into v_revs
  from public.clubs c
  where c.career_id = p_career_id
    and c.owner_user_id is not null;

  return jsonb_build_object('revs', v_revs);
end;
$$;

revoke all on function public.rpc_get_club_tactics_revs(text) from public, anon;
grant execute on function public.rpc_get_club_tactics_revs(text) to authenticated;
