-- =============================================================================
-- Migration 03 (Phase 1): Minimal RPC Returns to Stop Egress Bleeding
-- =============================================================================
-- Replaces full-row returns (`returns public.careers` / `returns public.clubs`)
-- with lightweight ~90-110 byte JSONB acknowledgements so saving career state or
-- club tactics NEVER echoes megabytes of state_snapshot_json back to the client.
-- Preserves existing monotonic anti-rollback & owner/admin authorization checks.
-- =============================================================================

create or replace function public.save_career_state_minimal(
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
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.careers;
  v_allow_write boolean := true;
  v_out_season integer;
  v_out_round integer;
  v_out_rev bigint;
begin
  select * into v_existing
  from public.careers
  where id = p_career_id
  for update;

  if not found then
    v_out_season := p_current_season;
    v_out_round := p_current_round;
    v_out_rev := greatest(1, coalesce(p_state_revision, 1));

    insert into public.careers (
      id, name, created_by, phase, current_season, current_round,
      state_revision, last_reset_at, config_json, state_snapshot_json,
      clock_now_ms, clock_paused, clock_speed, updated_at
    )
    values (
      p_career_id, p_name, auth.uid(), p_phase, v_out_season, v_out_round,
      v_out_rev, p_last_reset_at, p_config_json,
      p_state_snapshot_json, p_clock_now_ms, p_clock_paused, p_clock_speed, now()
    );

    return jsonb_build_object(
      'ok', true,
      'written', true,
      'current_season', v_out_season,
      'current_round', v_out_round,
      'state_revision', v_out_rev
    );
  end if;

  if not (public.is_career_member(p_career_id) or v_existing.created_by = auth.uid()) then
    raise exception 'Sem permissão para salvar esta carreira';
  end if;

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
    return jsonb_build_object(
      'ok', true,
      'written', false,
      'current_season', v_existing.current_season,
      'current_round', v_existing.current_round,
      'state_revision', v_existing.state_revision
    );
  end if;

  v_out_season := p_current_season;
  v_out_round := p_current_round;
  v_out_rev := greatest(v_existing.state_revision, coalesce(p_state_revision, 1));

  update public.careers
  set
    name = p_name,
    phase = p_phase,
    current_season = v_out_season,
    current_round = v_out_round,
    state_revision = v_out_rev,
    last_reset_at = coalesce(p_last_reset_at, v_existing.last_reset_at),
    config_json = p_config_json,
    state_snapshot_json = p_state_snapshot_json,
    clock_now_ms = greatest(v_existing.clock_now_ms, p_clock_now_ms),
    clock_paused = p_clock_paused,
    clock_speed = p_clock_speed,
    updated_at = now()
  where id = p_career_id;

  return jsonb_build_object(
    'ok', true,
    'written', true,
    'current_season', v_out_season,
    'current_round', v_out_round,
    'state_revision', v_out_rev
  );
end;
$$;

create or replace function public.update_club_tactics_minimal(
  p_career_id text,
  p_club_id text,
  p_tactics_json jsonb,
  p_actor_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_club public.clubs;
  v_now timestamptz := now();
  v_actor text;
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

  v_actor := coalesce(p_actor_name, v_club.owner_name, 'Técnico');

  update public.clubs
  set
    tactics_json = p_tactics_json || jsonb_build_object(
      'updatedAt', (extract(epoch from v_now) * 1000)::bigint,
      'updatedBy', v_actor
    ),
    tactics_updated_at = v_now,
    tactics_updated_by = v_actor,
    updated_at = v_now
  where career_id = p_career_id and id = p_club_id;

  return jsonb_build_object(
    'ok', true,
    'club_id', p_club_id,
    'owner_user_id', v_club.owner_user_id,
    'owner_name', v_club.owner_name,
    'updated_at_ms', (extract(epoch from v_now) * 1000)::bigint
  );
end;
$$;

revoke all on function public.save_career_state_minimal(text, text, text, integer, integer, bigint, jsonb, jsonb, bigint, boolean, integer, timestamptz) from public, anon;
grant execute on function public.save_career_state_minimal(text, text, text, integer, integer, bigint, jsonb, jsonb, bigint, boolean, integer, timestamptz) to authenticated;

revoke all on function public.update_club_tactics_minimal(text, text, jsonb, text) from public, anon;
grant execute on function public.update_club_tactics_minimal(text, text, jsonb, text) to authenticated;
