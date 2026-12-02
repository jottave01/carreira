# Operação e Deploy em Produção — Brasileirão 2026 (Supabase Free Tier)

Guia definitivo para colocar o jogo no ar em hospedagem estática gratuita, conectar os **4 jogadores humanos + 16 bots** no projeto `carreira` (`qlitgonwzlaroqvhxjku`) e operar sem risco de cobrança nem perda de dados.

---

## 1. Hospedagem Estática Gratuita (sem `server.ts`)

O build de produção (`npm run build:online`) gera um aplicativo 100% estático em `dist/` (Vite + React + PWA), sem depender de Express, WebSocket próprio (`ws`) ou `@google/genai`.

Escolha **um** dos hosts gratuitos abaixo:

### Opção A — Cloudflare Pages (Recomendado · bandwidth ilimitado no plano Free)
1. Conecte o repositório no painel do Cloudflare Pages (ou suba a pasta `dist/` via Dashboard / Wrangler).
2. Configuração de build:
   - **Build command:** `npm install && npm run build:online`
   - **Build output directory:** `dist`
   - **Variáveis de ambiente:**
     - `VITE_ONLINE_MODE` = `true`
     - `VITE_SUPABASE_URL` = `https://qlitgonwzlaroqvhxjku.supabase.co`
     - `VITE_SUPABASE_ANON_KEY` = `sb_publishable_zzs3ocPe42Fr2GqxhVPDbQ_10q2H7d7`
3. Roteamento SPA e headers já estão prontos em `public/_redirects` e `public/_headers`.

### Opção B — Netlify ou Vercel (Alternativas)
- **Netlify:** já configurado em `netlify.toml` (`publish = "dist"`, redirect `/* -> /index.html`).
- **Vercel:** já configurado em `vercel.json` (`outputDirectory = "dist"`, rewrite `/(.*) -> /index.html`).
- Configure as mesmas 3 variáveis `VITE_*` acima nas configurações de ambiente do projeto (nunca adicione `service_role`).

---

## 2. Cadastro dos 4 Amigos e Atribuição de Clubes

1. No Supabase Dashboard (`qlitgonwzlaroqvhxjku`) → **Authentication → Sign In / Providers**: mantenha **Allow new users to sign up** **DESLIGADO**.
2. Em **Authentication → Users → Add user → Create new user**, cadastre o e-mail e a senha de cada um dos **4 amigos**.
3. Edite `scripts/assign-managers.sql` com o ID da carreira, o e-mail de cada usuário, o `club_id` escolhido, nome e cor do técnico (os outros 16 clubes permanecem com `owner_user_id = null` e serão geridos por Bots IA).
4. Execute `scripts/assign-managers.sql` no **SQL Editor** do projeto `carreira`.
5. Em **Authentication → URL Configuration**: adicione a URL pública do seu host estático em **Site URL** e **Redirect URLs**.

---

## 3. Ativar Cron Automático de Rodadas 24h (`CRON_SHARED_SECRET`)

As Edge Functions (`round-runner`, `match-command`, `season-rollover`, `backup`) já estão implantadas e ativas (`ACTIVE`). Para que o `pg_cron` (`br26-authoritative-tick`, que roda a cada 1 min e só invoca Edge Function quando uma rodada vence) dispare rodadas com todos offline:

1. Gere um segredo aleatório forte (ex.: 32+ caracteres).
2. No Terminal (com Supabase CLI):
   ```powershell
   npx.cmd supabase secrets set CRON_SHARED_SECRET="SEU_SEGREDO_FORTE" --project-ref qlitgonwzlaroqvhxjku
   ```
3. No **SQL Editor** do projeto `carreira` (`qlitgonwzlaroqvhxjku`), salve o mesmo segredo no Vault:
   ```sql
   select vault.create_secret('SEU_SEGREDO_FORTE', 'cron_shared_secret');
   ```
   *(Se já existir, atualize com `select vault.update_secret((select id from vault.secrets where name='cron_shared_secret'), 'SEU_SEGREDO_FORTE');`.)*

---

## 4. Service Worker (PWA) e Cache Seguro

- O arquivo `vite.config.ts` já configura o Workbox (`dist/sw.js`) com:
  - `handler: 'NetworkOnly'` para `*.supabase.co`, `*.supabase.in` e `/api/*` (nunca faz cache de chamadas Auth, PostgREST, Storage ou Edge Functions).
  - `navigateFallbackDenylist` excluindo `/api/`, `/rest/`, `/auth/`, `/storage/`, `/functions/`, `/realtime/`.
- Assets estáticos da UI (escudos, bandeiras, JS/CSS) seguem em cache offline normalmente.

---

## 5. Monitoramento, Alertas de Consumo, Backup e Pausa de 7 Dias

1. **Alertas de consumo:**
   - No Painel Supabase (`qlitgonwzlaroqvhxjku`) → **Organization / Project Settings → Billing / Usage**: acompanhe Egress (`5 GB`), Realtime (`2M msgs`), Edge Functions (`500k`) e Banco (`500 MB`).
   - Dentro do jogo (Admin → aba **Consumo**): o semáforo exibe projeção mensal em tempo real para 4 humanos + 16 bots e ativa automaticamente o **modo econômico** se qualquer métrica atingir semáforo vermelho.
2. **Backups (Plano Free não tem backup automático nativo):**
   - **Semanal automático:** a Edge Function `backup` + cron `br26-weekly-backup` (domingos `04:00 UTC`) salva checkpoint comprimido em Storage privado `backups/<careerId>/...` mantendo os **4 arquivos mais recentes**.
   - **Manual instantâneo:** no painel Admin → aba **Dados** → botão **"Baixar backup JSON"** (baixa o JSON local e dispara cópia no Storage no modo online).
3. **Pausa por inatividade (7 dias sem tráfego):**
   - Projetos Supabase Free pausam após **7 dias consecutivos sem atividade**.
   - Se `br26-authoritative-tick` (`pg_cron` a cada 1 min) estiver ativo ou algum jogador abrir o jogo ao menos 1× por semana, o projeto permanece ativo; caso pause por férias, basta clicar em **Restore project** no Dashboard Supabase (`qlitgonwzlaroqvhxjku`) — os checkpoints e backups continuam salvos.
