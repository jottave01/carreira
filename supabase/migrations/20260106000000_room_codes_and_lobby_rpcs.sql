-- =============================================================================
-- Migration 06: Room Codes, Authoritative Lobby Creation/Join/Claim & Delete RPCs
-- =============================================================================
-- Fixes multiplayer room lifecycle under strict RLS (no direct client DML):
--   1. Adds unique case-insensitive `room_code` to `public.careers`.
--   2. `rpc_create_career`: creates room + inserts ONLY the creator (zero bots)
--      + seeds 20 unclaimed clubs + initial scheduled fixtures.
--   3. `rpc_join_career_by_code`: lets invited friends join by short room code
--      or `?sala=...` invite link (respects `numHumanos` limit, emits `participant_joined`).
--   4. `rpc_claim_club`: atomic club claim (`for update`, no stealing, emits `club_assigned`).
--   5. `rpc_delete_career`: admin/creator deletion of owned career rooms.
-- =============================================================================

-- 1. Room code column + unique index
alter table public.careers
  add column if not exists room_code text;

create unique index if not exists uq_careers_room_code
  on public.careers (upper(room_code))
  where room_code is not null;

update public.careers
set room_code = upper(left(regexp_replace(id, '[^A-Za-z0-9]', '', 'g'), 10))
where room_code is null;

-- 2. Create Career Room (creator only, 0 bots)
create or replace function public.rpc_create_career(
  p_career_id text,
  p_room_code text,
  p_name text,
  p_display_name text,
  p_config_json jsonb,
  p_state_snapshot_json jsonb,
  p_clubs_json jsonb,
  p_fixtures_json jsonb,
  p_clock_now_ms bigint,
  p_next_round_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_career_id text := trim(coalesce(p_career_id, ''));
  v_name text := coalesce(nullif(trim(p_name), ''), 'Brasileirão 2026');
  v_display_name text := coalesce(nullif(trim(p_display_name), ''), 'Técnico Admin');
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_room_code text;
  v_try integer;
  v_i integer;
  v_rand text;
  v_config jsonb;
  v_club jsonb;
  v_fx jsonb;
  v_seq bigint;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado';
  end if;

  if v_career_id = '' then
    raise exception 'ID da carreira é obrigatório';
  end if;

  if exists (select 1 from public.careers where id = v_career_id) then
    raise exception 'Já existe uma carreira com este identificador';
  end if;

  v_room_code := upper(left(regexp_replace(coalesce(p_room_code, ''), '[^A-Za-z0-9]', '', 'g'), 10));

  for v_try in 1..6 loop
    if v_room_code = '' or char_length(v_room_code) < 4 or exists (
      select 1 from public.careers where upper(room_code) = v_room_code
    ) then
      v_rand := '';
      for v_i in 1..6 loop
        v_rand := v_rand || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::integer, 1);
      end loop;
      v_room_code := v_rand;
    else
      exit;
    end if;
  end loop;

  if exists (select 1 from public.careers where upper(room_code) = v_room_code) then
    raise exception 'Não foi possível gerar um código de sala único';
  end if;

  v_config := coalesce(p_config_json, '{}'::jsonb) || jsonb_build_object('roomCode', v_room_code);

  insert into public.careers (
    id,
    room_code,
    name,
    created_by,
    phase,
    current_season,
    current_round,
    config_json,
    state_snapshot_json,
    clock_now_ms,
    clock_paused,
    clock_speed,
    next_round_at,
    state_revision,
    event_seq,
    created_at,
    updated_at
  )
  values (
    v_career_id,
    v_room_code,
    v_name,
    v_uid,
    'lobby',
    2026,
    0,
    v_config,
    coalesce(p_state_snapshot_json, '{}'::jsonb),
    coalesce(p_clock_now_ms, (extract(epoch from clock_timestamp()) * 1000)::bigint),
    false,
    1,
    p_next_round_at,
    1,
    0,
    clock_timestamp(),
    clock_timestamp()
  );

  insert into public.career_participants (
    career_id,
    user_id,
    display_name,
    avatar_color,
    is_admin,
    club_id,
    last_seen_at,
    joined_at
  )
  values (
    v_career_id,
    v_uid,
    v_display_name,
    '#166534',
    true,
    null,
    clock_timestamp(),
    clock_timestamp()
  );

  if jsonb_typeof(p_clubs_json) = 'array' then
    for v_club in select value from jsonb_array_elements(p_clubs_json) loop
      insert into public.clubs (
        career_id,
        id,
        slug,
        name,
        owner_user_id,
        owner_name,
        budget_brl,
        reserved_brl,
        tactics_json,
        tactics_updated_by,
        infra_json,
        board_confidence,
        updated_at
      )
      values (
        v_career_id,
        v_club->>'id',
        coalesce(nullif(v_club->>'slug', ''), v_club->>'id'),
        coalesce(nullif(v_club->>'nomeCurto', ''), nullif(v_club->>'name', ''), v_club->>'id'),
        null,
        null,
        coalesce((v_club->>'caixa')::bigint, 0),
        coalesce((v_club->>'caixaReservado')::bigint, 0),
        coalesce(v_club->'tatica', '{}'::jsonb),
        'Bot IA',
        coalesce(v_club->'infra', '{}'::jsonb),
        greatest(0, least(100, coalesce((v_club->>'confiancaDiretoria')::integer, 75))),
        clock_timestamp()
      )
      on conflict (career_id, id) do nothing;
    end loop;
  end if;

  if jsonb_typeof(p_fixtures_json) = 'array' then
    for v_fx in select value from jsonb_array_elements(p_fixtures_json) loop
      if coalesce((v_fx->>'rodada')::integer, 0) between 1 and 38
         and coalesce(trim(v_fx->>'id'), '') <> '' then
        insert into public.fixtures (
          career_id,
          id,
          season,
          round,
          home_club_id,
          away_club_id,
          scheduled_at,
          status,
          seed,
          engine_version,
          updated_at
        )
        values (
          v_career_id,
          v_fx->>'id',
          2026,
          (v_fx->>'rodada')::integer,
          v_fx->>'homeClubId',
          v_fx->>'awayClubId',
          to_timestamp(coalesce((v_fx->>'scheduledAt')::double precision, 0) / 1000.0),
          'agendado',
          coalesce((v_fx->>'seed')::bigint, 1),
          '2026.3',
          clock_timestamp()
        )
        on conflict (career_id, id) do nothing;
      end if;
    end loop;
  end if;

  v_seq := public.append_event(
    v_career_id,
    'room_created',
    jsonb_build_object(
      'roomCode', v_room_code,
      'createdBy', v_uid::text
    )
  );

  return jsonb_build_object(
    'ok', true,
    'careerId', v_career_id,
    'roomCode', v_room_code,
    'seq', v_seq
  );
end;
$$;

revoke all on function public.rpc_create_career(text, text, text, text, jsonb, jsonb, jsonb, jsonb, bigint, timestamptz) from public, anon;
grant execute on function public.rpc_create_career(text, text, text, text, jsonb, jsonb, jsonb, jsonb, bigint, timestamptz) to authenticated;

-- 3. Join Career Room by Short Room Code or Invite Link (strictly invited humans)
create or replace function public.rpc_join_career_by_code(
  p_code text,
  p_display_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_input text := trim(coalesce(p_code, ''));
  v_extracted text;
  v_raw text;
  v_code text;
  v_career public.careers;
  v_count integer;
  v_max_humans integer;
  v_palette text[] := array['#166534','#1D4ED8','#B91C1C','#9333EA','#D97706','#0F766E','#BE185D','#4338CA'];
  v_color text;
  v_name text := coalesce(nullif(trim(p_display_name), ''), 'Técnico');
  v_now timestamptz := clock_timestamp();
  v_now_ms bigint := (extract(epoch from v_now) * 1000)::bigint;
  v_seq bigint;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado';
  end if;

  if v_input = '' then
    raise exception 'Informe o código da sala.';
  end if;

  v_extracted := (regexp_match(v_input, '(?:^|[?&])sala=([^&#\s]+)', 'i'))[1];
  v_raw := coalesce(nullif(trim(v_extracted), ''), v_input);
  v_code := upper(regexp_replace(v_raw, '[^A-Za-z0-9]', '', 'g'));

  select * into v_career
  from public.careers
  where (v_code <> '' and upper(room_code) = v_code)
     or lower(id) = lower(v_raw)
  order by created_at desc
  limit 1
  for update;

  if not found then
    raise exception 'Sala não encontrada. Confira o código com o administrador.';
  end if;

  if exists (
    select 1 from public.career_participants
    where career_id = v_career.id and user_id = v_uid
  ) then
    update public.career_participants
    set last_seen_at = v_now
    where career_id = v_career.id and user_id = v_uid;

    return jsonb_build_object(
      'ok', true,
      'alreadyMember', true,
      'careerId', v_career.id,
      'roomCode', v_career.room_code,
      'name', v_career.name,
      'phase', v_career.phase
    );
  end if;

  select count(*)::integer into v_count
  from public.career_participants
  where career_id = v_career.id;

  v_max_humans := greatest(1, least(20, coalesce((v_career.config_json->>'numHumanos')::integer, 4)));
  if v_count >= v_max_humans then
    raise exception 'Esta sala já atingiu o limite máximo de técnicos.';
  end if;

  v_color := v_palette[1 + (v_count % array_length(v_palette, 1))];

  insert into public.career_participants (
    career_id,
    user_id,
    display_name,
    avatar_color,
    is_admin,
    club_id,
    last_seen_at,
    joined_at
  )
  values (
    v_career.id,
    v_uid,
    v_name,
    v_color,
    false,
    null,
    v_now,
    v_now
  );

  v_seq := public.append_event(
    v_career.id,
    'participant_joined',
    jsonb_build_object(
      'userId', v_uid::text,
      'displayName', v_name,
      'avatarColor', v_color,
      'isAdmin', false,
      'joinedAt', v_now_ms
    )
  );

  return jsonb_build_object(
    'ok', true,
    'alreadyMember', false,
    'careerId', v_career.id,
    'roomCode', v_career.room_code,
    'name', v_career.name,
    'phase', v_career.phase,
    'seq', v_seq
  );
end;
$$;

revoke all on function public.rpc_join_career_by_code(text, text) from public, anon;
grant execute on function public.rpc_join_career_by_code(text, text) to authenticated;

-- 4. Atomic Club Claim in Multiplayer Lobby (prevents stealing clubs)
create or replace function public.rpc_claim_club(
  p_career_id text,
  p_club_id text,
  p_display_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_career public.careers;
  v_member public.career_participants;
  v_club public.clubs;
  v_name text;
  v_now timestamptz := clock_timestamp();
  v_seq bigint;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado';
  end if;

  if not public.is_career_member(p_career_id) then
    raise exception 'Usuário não pertence a esta sala';
  end if;

  select * into v_career from public.careers where id = p_career_id;
  if not found then
    raise exception 'Sala não encontrada';
  end if;

  select * into v_member
  from public.career_participants
  where career_id = p_career_id and user_id = v_uid
  for update;

  if v_career.phase <> 'lobby'
     and v_member.club_id is not null
     and v_member.club_id <> p_club_id then
    raise exception 'Não é possível trocar de clube depois que a carreira começou.';
  end if;

  select * into v_club
  from public.clubs
  where career_id = p_career_id and id = p_club_id
  for update;

  if not found then
    raise exception 'Clube não encontrado nesta carreira';
  end if;

  if v_club.owner_user_id is not null and v_club.owner_user_id <> v_uid then
    raise exception 'Este clube já foi escolhido por outro técnico.';
  end if;

  v_name := coalesce(nullif(trim(p_display_name), ''), v_member.display_name, 'Técnico');

  update public.clubs
  set owner_user_id = null,
      owner_name = null,
      updated_at = v_now
  where career_id = p_career_id
    and owner_user_id = v_uid
    and id <> p_club_id;

  update public.clubs
  set owner_user_id = v_uid,
      owner_name = v_name,
      updated_at = v_now
  where career_id = p_career_id and id = p_club_id;

  update public.career_participants
  set club_id = p_club_id,
      display_name = v_name,
      last_seen_at = v_now
  where career_id = p_career_id and user_id = v_uid;

  v_seq := public.append_event(
    p_career_id,
    'club_assigned',
    jsonb_build_object(
      'userId', v_uid::text,
      'clubId', p_club_id,
      'ownerName', v_name
    )
  );

  return jsonb_build_object(
    'ok', true,
    'clubId', p_club_id,
    'ownerName', v_name,
    'seq', v_seq
  );
end;
$$;

revoke all on function public.rpc_claim_club(text, text, text) from public, anon;
grant execute on function public.rpc_claim_club(text, text, text) to authenticated;

-- 5. Admin / Creator Career Room Deletion
create or replace function public.rpc_delete_career(
  p_career_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado';
  end if;

  if not public.is_career_admin(p_career_id) and not exists (
    select 1 from public.careers where id = p_career_id and created_by = v_uid
  ) then
    raise exception 'Apenas o administrador pode excluir esta carreira.';
  end if;

  delete from public.careers where id = p_career_id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.rpc_delete_career(text) from public, anon;
grant execute on function public.rpc_delete_career(text) to authenticated;
