-- =============================================================================
-- Migration: Instant Sub-Minute Match Commands & Full Multiplayer Sync
-- Preserves all prior migrations; adds second-level + command_seq precision
-- to match_commands, full payload broadcast in match_command_queued, and
-- p_from_second support in commit_fixture_tail.
-- =============================================================================

alter table public.match_commands
  add column if not exists second integer not null default 0
  check (second between 0 and 59);

alter table public.match_commands
  add column if not exists command_seq integer not null default 0;

create index if not exists idx_match_commands_fixture_time
  on public.match_commands (career_id, fixture_id, minute, second, command_seq);

drop function if exists public.rpc_submit_match_command(text, text, integer, text, text, jsonb);

create or replace function public.rpc_submit_match_command(
  p_career_id text,
  p_fixture_id text,
  p_minute integer,
  p_side text,
  p_command_type text,
  p_payload jsonb,
  p_second integer default 0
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
  v_command_seq integer;
  v_second integer := greatest(0, least(59, coalesce(p_second, 0)));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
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

  if p_second is not null and p_second not between 0 and 59 then
    raise exception 'Segundo de comando inválido';
  end if;

  if p_command_type = 'substitution' then
    if coalesce(v_payload->>'playerOutId', '') = '' or coalesce(v_payload->>'playerInId', '') = '' then
      raise exception 'Substituição exige playerOutId e playerInId';
    end if;
  elsif p_command_type = 'swap_positions' then
    if not (v_payload ? 'swapSlotA' and v_payload ? 'swapSlotB') then
      raise exception 'Troca de posições exige swapSlotA e swapSlotB';
    end if;
  elsif p_command_type = 'tactic' then
    if coalesce(v_payload->>'novoModelo', '') = ''
      and coalesce(v_payload->>'novaPostura', '') = ''
      and coalesce(v_payload->>'novaFormacao', '') = '' then
      raise exception 'Comando tático sem alteração definida';
    end if;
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

  select coalesce(max(command_seq), 0) + 1 into v_command_seq
  from public.match_commands
  where career_id = p_career_id
    and fixture_id = p_fixture_id;

  insert into public.match_commands (
    career_id,
    fixture_id,
    minute,
    second,
    command_seq,
    side,
    command_type,
    payload_json,
    created_by
  )
  values (
    p_career_id,
    p_fixture_id,
    p_minute,
    v_second,
    v_command_seq,
    p_side,
    p_command_type,
    v_payload,
    (select auth.uid())
  )
  returning id into v_cmd_id;

  v_seq := public.append_event(
    p_career_id,
    'match_command_queued',
    jsonb_build_object(
      'commandId', v_cmd_id::text,
      'fixtureId', p_fixture_id,
      'minute', p_minute,
      'second', v_second,
      'commandSeq', v_command_seq,
      'side', p_side,
      'type', p_command_type,
      'payload', v_payload
    )
  );

  return jsonb_build_object(
    'ok', true,
    'id', v_cmd_id::text,
    'minute', p_minute,
    'second', v_second,
    'commandSeq', v_command_seq,
    'seq', v_seq
  );
end;
$$;

revoke all on function public.rpc_submit_match_command(text, text, integer, text, text, jsonb, integer) from public, anon;
grant execute on function public.rpc_submit_match_command(text, text, integer, text, text, jsonb, integer) to authenticated;

drop function if exists public.commit_fixture_tail(text, text, integer, text, jsonb);

create or replace function public.commit_fixture_tail(
  p_career_id text,
  p_fixture_id text,
  p_from_minute integer,
  p_replay_path text,
  p_tail_payload jsonb,
  p_from_second integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rev integer;
  v_seq bigint;
  v_from_second integer := greatest(0, least(59, coalesce(p_from_second, 0)));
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
    v_rev := 1;
  end if;

  v_seq := public.append_event(
    p_career_id,
    'fixture_rev',
    coalesce(p_tail_payload, '{}'::jsonb)
      || jsonb_build_object(
        'rev', v_rev,
        'fromMinute', p_from_minute,
        'fromSecond', v_from_second,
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

revoke all on function public.commit_fixture_tail(text, text, integer, text, jsonb, integer) from public, anon, authenticated;
