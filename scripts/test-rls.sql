-- =============================================================================
-- Phase 2 RLS & Security Attack Verification Suite (Transactional — Rollback)
-- =============================================================================
-- Execute in Supabase SQL Editor (or via MCP execute_sql) AFTER applying
-- migrations 20260101..20260103. Everything rolls back cleanly at the end.
-- =============================================================================

begin;

-- Seed 2 synthetic auth users + 2 isolated careers
insert into auth.users (id, email, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'user_a@test.local', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'user_b@test.local', 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.careers (id, name, created_by, phase, config_json, clock_now_ms)
values
  ('c1', 'Carreira 1', '11111111-1111-1111-1111-111111111111', 'active', '{"antiSnipeMinutos":5}'::jsonb, 1780000000000),
  ('c2', 'Carreira 2', '22222222-2222-2222-2222-222222222222', 'active', '{"antiSnipeMinutos":5}'::jsonb, 1780000000000);

-- User A = non-admin member of c1 (flamengo); User B = non-admin member of c1 (palmeiras) AND admin of c2
insert into public.career_participants (career_id, user_id, display_name, is_admin, club_id)
values
  ('c1', '11111111-1111-1111-1111-111111111111', 'Tecnico A', false, 'flamengo'),
  ('c1', '22222222-2222-2222-2222-222222222222', 'Tecnico B', false, 'palmeiras'),
  ('c2', '22222222-2222-2222-2222-222222222222', 'Admin C2',  true,  'botafogo');

insert into public.clubs (career_id, id, slug, name, owner_user_id, owner_name, budget_brl, reserved_brl, tactics_json)
values
  ('c1', 'flamengo',  'flamengo',  'Flamengo',  '11111111-1111-1111-1111-111111111111', 'Tecnico A', 100000000, 0, '{"formacao":"4-3-3"}'::jsonb),
  ('c1', 'palmeiras', 'palmeiras', 'Palmeiras', '22222222-2222-2222-2222-222222222222', 'Tecnico B', 100000000, 0, '{"formacao":"4-2-3-1"}'::jsonb),
  ('c2', 'botafogo',  'botafogo',  'Botafogo',  '22222222-2222-2222-2222-222222222222', 'Admin C2',  100000000, 0, '{"formacao":"4-3-3"}'::jsonb);

insert into public.incoming_offers (career_id, id, club_id, player_id, offer_json, expires_at)
values
  ('c1', 'off_b1', 'palmeiras', 'p_pal_1', '{"valorOferta":25000000}'::jsonb, now() + interval '1 day');

insert into public.transfer_auctions (id, career_id, player_id, player_snapshot_json, status, closes_at, current_bid_json)
values
  ('auc_c1_1', 'c1', 'p_mkt_1', '{"nome":"Craque Teste","overall":82,"posicao":"MEI"}'::jsonb, 'ativo', now() + interval '3 minutes', '{"valorTransferencia":5000000}'::jsonb);

insert into public.fixtures (career_id, id, season, round, home_club_id, away_club_id, scheduled_at, status, seed)
values
  ('c1', 'fix_c1_1', 2026, 1, 'flamengo', 'palmeiras', now(), 'ao_vivo', 12345);

-- Switch session to authenticated User A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

do $$
declare
  v_cnt integer;
  v_res jsonb;
  v_blocked boolean;
begin
  -- 1. Cross-career isolation: User A CANNOT read Career 2
  select count(*) into v_cnt from public.careers where id = 'c2';
  if v_cnt <> 0 then raise exception 'FAIL 1a: User A read career c2'; end if;

  select count(*) into v_cnt from public.clubs where career_id = 'c2';
  if v_cnt <> 0 then raise exception 'FAIL 1b: User A read clubs of c2'; end if;

  -- 2. Incoming offers privacy: User A CANNOT read Palmeiras incoming_offers
  select count(*) into v_cnt from public.incoming_offers where id = 'off_b1';
  if v_cnt <> 0 then raise exception 'FAIL 2: User A read rival incoming offer'; end if;

  -- 3. Direct INSERT into career_participants (admin self-promotion) MUST FAIL
  v_blocked := false;
  begin
    insert into public.career_participants (career_id, user_id, display_name, is_admin)
    values ('c2', '11111111-1111-1111-1111-111111111111', 'Hacker', true);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL 3: Direct insert on career_participants succeeded!';
  end if;

  -- 4. Direct UPDATE of clubs.budget_brl MUST FAIL
  v_blocked := false;
  begin
    update public.clubs set budget_brl = 999999999 where career_id = 'c1' and id = 'flamengo';
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL 4: Direct update on clubs succeeded!';
  end if;

  -- 5. Calling legacy/internal RPCs directly MUST FAIL
  v_blocked := false;
  begin
    perform public.append_event('c1', 'forged', '{}'::jsonb);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL 5a: Direct append_event succeeded!';
  end if;

  v_blocked := false;
  begin
    perform public.save_career_state_monotonic('c1','x','active',2026,38,999,'{}'::jsonb,'{}'::jsonb,0,false,1,null);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL 5b: Direct save_career_state_monotonic succeeded!';
  end if;

  -- 6. Editing rival club tactics or admin RPC as non-admin MUST FAIL
  v_blocked := false;
  begin
    perform public.rpc_commit_tactics('c1', 'palmeiras', '{"formacao":"3-5-2"}'::jsonb, 0);
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL 6a: User A edited Palmeiras tactics!';
  end if;

  v_blocked := false;
  begin
    perform public.rpc_admin_set_phase('c1', 'lobby');
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL 6b: Non-admin User A called rpc_admin_set_phase!';
  end if;

  -- 6c. Own-club tactics commit succeeds and stale base_rev is rejected
  v_res := public.rpc_commit_tactics('c1', 'flamengo', '{"formacao":"4-4-2"}'::jsonb, 0);
  if (v_res->>'ok')::boolean is not true or (v_res->>'rev')::bigint <> 1 then
    raise exception 'FAIL 6c: Own-club rpc_commit_tactics failed: %', v_res;
  end if;

  v_res := public.rpc_commit_tactics('c1', 'flamengo', '{"formacao":"3-4-3"}'::jsonb, 0);
  if (v_res->>'ok')::boolean is not false
     or (v_res->>'stale')::boolean is not true
     or (v_res->>'current_rev')::bigint <> 1 then
    raise exception 'FAIL 6d: Stale tactics rev was not rejected properly: %', v_res;
  end if;

  -- 7. Live match command for rival side ('away' = palmeiras) MUST FAIL
  v_blocked := false;
  begin
    perform public.rpc_submit_match_command('c1', 'fix_c1_1', 30, 'away', 'tactic', '{}'::jsonb);
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL 7: User A submitted match command for away rival!';
  end if;

  -- 8. Chat rate limit (1 msg/s): 1st succeeds, 2nd in <1s fails
  v_res := public.rpc_send_chat('c1', 'Bora pro jogo!');
  if (v_res->>'ok')::boolean is not true then
    raise exception 'FAIL 8a: Valid chat failed';
  end if;
  v_blocked := false;
  begin
    perform public.rpc_send_chat('c1', 'Spam imediato');
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL 8b: Chat rate limit did not block spam!';
  end if;

  -- 9. Closing an open auction early must report closed=false without error, then valid bid + anti-snipe triggers
  v_res := public.rpc_close_auction_if_due('c1', 'auc_c1_1');
  if (v_res->>'ok')::boolean is not true or (v_res->>'closed')::boolean is not false then
    raise exception 'FAIL 9x: Open auction close check failed: %', v_res;
  end if;

  v_res := public.rpc_place_bid('c1', 'auc_c1_1', 'flamengo', 8000000, 250000, 3);
  if (v_res->>'ok')::boolean is not true or (v_res->>'antiSnipeCount')::integer <> 1 then
    raise exception 'FAIL 9a: Valid bid + anti-snipe failed: %', v_res;
  end if;
end $$;

-- Switch to User B and outbid User A -> verifies atomic reserve swap!
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

do $$
declare
  v_res jsonb;
  v_fla_res bigint;
  v_pal_res bigint;
begin
  v_res := public.rpc_place_bid('c1', 'auc_c1_1', 'palmeiras', 10000000, 300000, 4);
  if (v_res->>'ok')::boolean is not true then
    raise exception 'FAIL 9b: User B outbid failed';
  end if;

  select reserved_brl into v_fla_res from public.clubs where career_id = 'c1' and id = 'flamengo';
  select reserved_brl into v_pal_res from public.clubs where career_id = 'c1' and id = 'palmeiras';

  if v_fla_res <> 0 or v_pal_res <> 10000000 then
    raise exception 'FAIL 9c: Wrong reserves after outbid (fla=%, pal=%)', v_fla_res, v_pal_res;
  end if;

  -- Verify rpc_sync_since returns ordered events for c1
  v_res := public.rpc_sync_since('c1', 0, 200);
  if jsonb_array_length(v_res->'events') < 3 then
    raise exception 'FAIL 10: Expected >= 3 events in career_events, got %', v_res;
  end if;

  raise notice 'ALL PHASE 2 RLS & RPC SECURITY TESTS PASSED!';
end $$;

reset role;
select 'ALL PHASE 2 RLS & RPC SECURITY TESTS PASSED!' as result;

rollback;
