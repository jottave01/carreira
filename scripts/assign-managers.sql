-- =============================================================================
-- Brasileirão 2026 — Atribuição Manual dos 4 Técnicos Humanos (16 Bots)
-- =============================================================================
-- Como usar:
--   1. Crie os 4 usuários (e-mail + senha) em Authentication -> Users no painel
--      do Supabase (e confirme que "Enable Signups" está DESLIGADO).
--   2. Substitua abaixo `p_career_id`, os 4 e-mails reais, nomes de exibição,
--      cores e `club_id` desejados (os outros 16 clubes permanecem como Bots).
--   3. Execute este script no SQL Editor do Supabase (roda como admin/service_role).
--   4. O script é 100% idempotente: pode rodar novamente para trocar clubes ou nomes.
-- =============================================================================

do $$
declare
  v_career_id text := 'SUBSTITUA_PELO_CAREER_ID'; -- ex.: 'br26_liga_amigos'
  v_mgr record;
  v_uid uuid;
begin
  if not exists (select 1 from public.careers where id = v_career_id) then
    raise exception 'Carreira "%" não encontrada em public.careers. Crie/inicialize a sala antes.', v_career_id;
  end if;

  -- Libera atribuições anteriores dos clubes que serão reatribuídos
  for v_mgr in
    select * from (
      values
        -- (email, display_name, avatar_color, club_id, is_admin)
        ('admin@exemplo.com',   'Técnico 1 (Admin)', '#166534', 'flamengo',    true),
        ('amigo2@exemplo.com',  'Técnico 2',         '#1D4ED8', 'palmeiras',   false),
        ('amigo3@exemplo.com',  'Técnico 3',         '#B91C1C', 'botafogo',    false),
        ('amigo4@exemplo.com',  'Técnico 4',         '#7C3AED', 'corinthians', false)
    ) as t(email, display_name, avatar_color, club_id, is_admin)
  loop
    select id into v_uid
    from auth.users
    where lower(email) = lower(trim(v_mgr.email))
    limit 1;

    if v_uid is null then
      raise exception 'Usuário "%" não encontrado em auth.users. Crie-o primeiro no painel Authentication -> Users.', v_mgr.email;
    end if;

    if not exists (select 1 from public.clubs where career_id = v_career_id and id = v_mgr.club_id) then
      raise exception 'Clube "%" não encontrado na carreira "%".', v_mgr.club_id, v_career_id;
    end if;

    -- Remove posse anterior desse usuário na mesma carreira
    update public.clubs
    set owner_user_id = null,
        owner_name = null,
        updated_at = now()
    where career_id = v_career_id
      and owner_user_id = v_uid
      and id <> v_mgr.club_id;

    -- Vincula o técnico ao clube escolhido
    update public.clubs
    set owner_user_id = v_uid,
        owner_name = v_mgr.display_name,
        updated_at = now()
    where career_id = v_career_id
      and id = v_mgr.club_id;

    -- Insere ou atualiza participante (único canal autorizado a definir is_admin)
    insert into public.career_participants (
      career_id, user_id, display_name, avatar_color, is_admin, club_id, last_seen_at
    )
    values (
      v_career_id, v_uid, v_mgr.display_name, v_mgr.avatar_color, v_mgr.is_admin, v_mgr.club_id, now()
    )
    on conflict (career_id, user_id) do update
      set display_name = excluded.display_name,
          avatar_color = excluded.avatar_color,
          is_admin = excluded.is_admin,
          club_id = excluded.club_id,
          last_seen_at = now();
  end loop;
end $$;
