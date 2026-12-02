# PROMPT PARA O ANTIGRAVITY — Modo Online do "Brasileirão 2026 — Modo Carreira" (Supabase Free, consumo mínimo)

> **Como usar:** salve este arquivo na raiz do projeto como `docs/PROMPT_MODO_ONLINE.md` e envie ao agente:
> *"Leia `docs/PROMPT_MODO_ONLINE.md` por inteiro. Entre em modo de planejamento, gere o plano de implementação e só avance de fase quando eu aprovar."*
> Ou cole o conteúdo direto no chat. Peça sempre para ele **parar e relatar ao fim de cada fase**.

---

## 0. PAPEL E MISSÃO

Você é um **engenheiro sênior de sistemas multiplayer em tempo real** (TypeScript, React, Postgres/Supabase, Edge Functions). Sua missão é transformar este jogo (hoje single-client, com sincronização improvisada) em um **modo online persistente para ~8 amigos**, rodando 24h na internet, com:

1. **Sincronia 100%** entre todos os jogadores da sala: partidas ao vivo, mercado de transferências/leilões, campeonatos/copas/classificação, notícias, táticas, chat.
2. **Consumo do Supabase muito abaixo do plano gratuito**, com margem de 5x. Jamais pode estourar.
3. **Fluidez sem lag** em desktop e mobile (PWA).

Uso esperado: até **8 jogadores humanos**, ~**3 h/dia cada**, 30 dias/mês, **2 rodadas/dia** (config `horarioRodada1/2`). Projete para 12 jogadores como teto.

**Prioridade em caso de conflito:** (1) não estourar o free tier → (2) consistência/sincronia → (3) fluidez → (4) beleza do código. Nunca troque (1) por conveniência.

---

## 1. FATOS DO PROJETO (levantados lendo o código — confirme antes de agir)

- Stack: Vite + React 19 + TypeScript, Pixi.js (campo 2D), PWA (`vite-plugin-pwa`), Tailwind 4. Veio do Google AI Studio.
- `package.json` ainda roda `tsx server.ts` (Express + `ws`) — **servidor que só existe no AI Studio**. Em produção com Supabase/hospedagem estática ele não existe. `@google/genai` está nas dependências, mas `aiTacticsService.ts` é 100% local (sem chamada de rede).
- Estado do jogo: **um único objeto `CareerState`** (`src/types/domain.ts` ~L656) com `clubs`, `players`, `marketPool`, `auctions`, `transfers`, `fixtures`, `liveCupFixtures`, `activeCups`, `news`, `notifications`, `chat`, `adminLogs`, `seasonHistory`, `liveCommands`… tudo em um `useState` dentro de `src/store/CareerContext.tsx` (**~3.300 linhas**).
- Motor de partida **determinístico por seed** (`simulateMatch({ seed })`, `src/engine/matchEngine.ts`, RNG `mulberry32` em `src/engine/rng.ts`). Isso é o nosso maior trunfo.
- Elencos base são gerados por `src/data/squadGenerator.ts` com seed `squad-2026-h2-${club.id}` → **a base é idêntica em todas as carreiras**; só mudanças (contrato, clube, overall, lesão, fitness…) precisam ir ao banco.
- Já existem (criados no AI Studio): `supabase/migrations/20260101…_schema.sql` e `…20260102…_career_isolation_and_transfers.sql`, `src/services/{supabaseClient,realtimeService,dataRepository,careerPersistence,authService}.ts`, `server.ts`, `server/roomStore.ts`.
- Tela de login existe (`LoginScreen.tsx`). **Os logins dos amigos serão criados manualmente por mim no painel do Supabase** (cada um com seu clube).
- `engine.test.ts` tem ~6.000 linhas, mas **não há runner de teste** instalado (sem `vitest`).

---

## 2. DIAGNÓSTICO — por que o consumo estourou (causas já identificadas)

Valide cada item medindo (Fase 0) antes de corrigir.

| # | Causa | Onde |
|---|---|---|
| A | **Todo cliente grava o `CareerState` inteiro no Postgres a cada ≤4 s.** O efeito de autosave dispara a cada mudança de estado, e o estado muda **todo segundo** por causa do tick. | `CareerContext.tsx` ~L659–733; `dataRepository.ts` `SupabaseDataRepository.saveCareer` ~L493–567 |
| B | **A RPC devolve a linha inteira**: `save_career_state_monotonic` é `returns public.careers` → o servidor **manda de volta o `state_snapshot_json` completo** a cada gravação. Cada save = upload + **download** do snapshot. É o maior vilão de *egress*. | migration `…0102…` |
| C | Cada save ainda faz `upsert` de até 50 `club_transfers`, sempre, mesmo sem mudança. | `dataRepository.ts` ~L555–567 |
| D | **Tick de 1 s com `setState` global** em cada cliente: re-renderiza o contexto gigante todo segundo (causa de lag) e alimenta o autosave (A). | `CareerContext.tsx` ~L1495–1541 |
| E | **N autoridades**: cada cliente, por conta própria, resolve leilões vencidos, roda bots de mercado (`runIntelligentBotTransferStep`), gera ofertas, dispara rodada (`maybeAutoTriggerScheduledRound`) e simula partidas. Resultado: escrita duplicada, risco de divergência, corrida entre abas. | `CareerContext.tsx` ~L1212, L1495–1541, L2660, L2765 |
| F | `loadCareer` baixa snapshot completo **+ todas as linhas de `clubs` + todas as de `players`** a cada abertura. | `dataRepository.ts` ~L416–470 |
| G | `realtime.params.eventsPerSecond: 10`; publicação Realtime inclui `fixtures`, `auction_bids`, `match_commands`, `career_participants`… com payloads grandes (`result_json`). | `supabaseClient.ts`; migration `…0101…` (final) |
| H | Sem pausa quando a aba está em segundo plano; reconexões refazem carga completa. | geral |

**Ordem de grandeza (meça!):** se o snapshot tiver centenas de KB, 1 save/4 s × 8 clientes × 3 h ≈ milhares de downloads de snapshot por dia → **gigabytes/dia** (o free tier inclui 5 GB/mês).

### Falhas de segurança/integridade encontradas (corrigir na Fase 2)
1. `save_career_state_monotonic` permite que **qualquer membro** sobrescreva o estado inteiro da carreira.
2. `career_participants` aceita INSERT com `auth.uid() = user_id` **sem restringir `is_admin`** → qualquer usuário autenticado pode se autopromover a admin de qualquer sala cujo id conheça.
3. Política `UPDATE` em `clubs` libera **todas as colunas** ao dono (inclusive `budget_brl`) via API REST direta.
4. Funções `SECURITY DEFINER` sem `set search_path = public`.
5. `authService.ts` (~L190) cria **sessão "local" falsa** quando não autentica no Supabase — em produção isso deve ser impossível.
6. `match_commands` / `lobby_messages` / `club_transfers` aceitam INSERT direto de qualquer membro (sem validar dono do clube, rodada, rate limit).

### Determinismo — itens a auditar
- `Math.random` em `src/engine/careerSimulation.ts` (1 ocorrência) → trocar por RNG com seed.
- `matchPitchEngine.ts` usa `Math.sin/cos/exp/pow/atan2`: pode diferir milimetricamente entre navegadores. Se **só afeta visual** (posição no campo), ok; se alimentar placar/eventos, isolar. `matchEngine.ts` não usa transcendentais (ótimo).
- Proibir `Date.now()`/`Math.random()` em qualquer função pura do motor: receber `nowMs`/`rng` por parâmetro.

---

## 3. ORÇAMENTO RÍGIDO (metas inegociáveis)

Limites do Supabase Free (confirmados na página oficial de preços; **reconfira na doc ao iniciar**): 500 MB de banco · 5 GB de egress (+5 GB cached) · 1 GB de Storage · 2 M mensagens Realtime/mês (máx. 256 KB cada) · 200 conexões Realtime simultâneas · 500 k invocações de Edge Function/mês · projeto pausa após 7 dias sem atividade · **sem backups automáticos** · logs de 1 dia · 2 projetos por conta.

| Recurso | Limite Free | **Meta do projeto (≤)** |
|---|---|---|
| Egress total | 5 GB/mês | **1 GB/mês** (esperado: dezenas de MB) |
| Mensagens Realtime | 2.000.000/mês | **300.000/mês** |
| Edge Function (invocações) | 500.000/mês | **50.000/mês** |
| Tamanho do banco | 500 MB | **100 MB** (com poda automática) |
| Conexões Realtime simultâneas | 200 | ≤ 20 |
| Escritas periódicas por cliente | — | **ZERO** (nenhum save por tempo/tick) |
| Polling | — | **ZERO** (nada de `setInterval` + fetch) |
| Tráfego com aba oculta/jogador ocioso | — | **ZERO** |

**Cenário de referência para o simulador de custo:** 8 jogadores, 3 h/dia, 30 dias, 2 rodadas/dia, ~150 lances/dia, ~150 commits de tática/dia, ~150 msgs de chat/dia. Assuma que **cada broadcast conta 1 mensagem enviada + 1 por destinatário** (verifique na doc de billing do Realtime). Estimativa esperada: ~4–5 mil mensagens/dia (~130 k/mês).

**Instrumentação obrigatória (Fase 0 e permanente):** crie `src/online/usageMeter.ts` que envolve `fetch`/RPC/Realtime e acumula bytes e nº de mensagens por tipo; painel "Consumo" no `AdminPanelModal` (só admin) mostrando projeção mensal vs. limite, com semáforo (verde <30 %, amarelo 30–60 %, vermelho >60 % da meta). Em vermelho, o cliente entra em **modo econômico** (desliga presença, aumenta debounces, para de buscar eventos de partidas não assistidas).

---

## 4. ARQUITETURA ALVO

### Princípios (não negociáveis)

**P1 — Um único árbitro (servidor), clientes são "telas".**
Clientes **nunca** simulam o mundo, **nunca** rodam bots, **nunca** resolvem leilão/rodada por conta própria, **nunca** gravam snapshot. Eles (a) enviam *intenções* via RPC pequenas e (b) aplicam *eventos/deltas* recebidos.

**P2 — Log de eventos com `seq` + broadcast mínimo + catch-up por delta.**
Toda mudança do mundo vira uma linha em `career_events (career_id, seq, kind, payload)`; `seq` é monotônico por carreira. O servidor publica **o próprio evento** (≤ 1–4 KB) no canal da sala. O cliente guarda `lastSeq`; ao reconectar/voltar do background pede só `seq > lastSeq` (máx. 200 por vez). Se detectar buraco de `seq`, busca o intervalo. Isso garante ordem, exatamente-uma-vez e sync perfeito sem re-baixar estado.

**P3 — Bootstrap com checkpoint + cache local.**
O servidor grava um **checkpoint comprimido (gzip)** do estado a cada rodada (e após eventos grandes) em **Supabase Storage** (bucket privado `checkpoints/<career_id>/<seq>.json.gz`; **não** use `bytea` via PostgREST — volta em hex, 2× maior). O cliente baixa o checkpoint **uma vez por dispositivo**, guarda em **IndexedDB** (`DecompressionStream('gzip')` nativo) e nas sessões seguintes baixa só `eventos > lastSeq`. Otimização opcional se o checkpoint passar de ~150 KB gz: omitir campos-base dos jogadores (regeneráveis por `squadGenerator`) e guardar só *overrides*.

**P4 — Servidor calcula, clientes aplicam *deltas de dados*** (não "lockstep" de lógica). Para economia/lesões/fitness/prêmios/classificação, o servidor roda o motor e emite um delta compacto (`{players:{id:[fitness,morale,lesão,susp,gols…]}, clubs:{id:{budget…}}}`). Cliente só aplica dados → divergência impossível por construção. Cada evento de fim de rodada leva um `stateHash` curto (agregados) e, se o hash local divergir, o cliente **auto-cura** baixando o último checkpoint.

**P5 — Relógio único.** Um offset de relógio servidor↔cliente obtido **1 vez na conexão e a cada ~10 min** (RPC `server_now()` ou cabeçalho `Date` de uma chamada que já ocorreria). **Proibido** relógio no `useState` global ticando por segundo. Crie `useServerClock()` baseado em `useSyncExternalStore` (ou `requestAnimationFrame` só nos componentes que mostram contagem), fora do `CareerState`.

**P6 — Ocioso = zero tráfego.** Use Page Visibility: aba oculta por >60 s → `removeChannel`; ao voltar → reconecta + catch-up por `seq`. Presença: só entrada/saída (sem heartbeat próprio, sem escrita de `last_seen_at`).

**P7 — Modo duplo preservado.** Mantenha o modo local/solo (`LocalStorageDataRepository`) funcionando. O online liga com `VITE_ONLINE_MODE=true` + Supabase configurado. Nada do fluxo antigo deve quebrar no modo solo.

### Peças

```
[Cliente React/PWA]  --RPC pequena-->  [Postgres: RPCs atômicas + RLS estrita]
   ▲  ▲                                      │ append_event() → realtime.send(payload mínimo)
   │  └── Realtime (canal privado da sala)◄──┘
   │
   └── bootstrap: Storage (checkpoint .gz) + eventos > lastSeq
[pg_cron] --a cada 1 min--> checa "algo vencido?" (SQL puro, barato)
      └─ se rodada devida/virada de temporada → pg_net → [Edge Function round-runner] (usa o MESMO motor TS)
```

- **Edge Functions** (Deno/TS): `round-runner` (simula rodada, liquida economia, notícias, checkpoint), `match-command` (recalcula o restante de uma partida após substituição/tática ao vivo), `season-rollover`, `backup`. Idempotentes via *compare-and-swap* (`careers.round_lock`/`status` da fixture): se duas chamadas ocorrerem, só uma executa.
- **SQL puro** (sem Edge, mais barato): lances, fechamento de leilão, transferência (`complete_transfer_atomic`), chat, commit de tática, `append_event`.
- **Fallback sem cron:** qualquer cliente que perceba "devido e atrasado" chama a RPC idempotente; o cron é só garantia para o jogo andar com todos offline.
- **Motor compartilhado:** extraia a lógica hoje dentro de `useCallback`s do `CareerContext` (`resolveExpiredAuctions`, `launchSynchronizedRoundMatchday`, `runIntelligentBotTransferStep`, `advanceNaturalIncomingOffers`, liquidação pós-rodada) para **funções puras** em `src/engine/` (ou `packages/engine`), sem React, sem `Date.now`/`Math.random`. Empacote com `esbuild` (já é devDependency) em um bundle único para `supabase/functions/_shared/` — evita o problema de imports sem extensão `.ts` no Deno.

---

## 5. MODELO DE DADOS E SEGURANÇA (nova migration `20260103…_online_authoritative.sql`)

**Regra:** crie a migration como arquivo, revise, e só então aplique pelo MCP. O plano Free não tem branching nem backup: **nunca rode `drop`/`truncate` em dados existentes; faça `pg_dump`/export antes.**

Esqueleto (valide sintaxe/semântica na doc oficial — em especial `realtime.send` e autorização de canais privados via RLS em `realtime.messages`):

```sql
-- contador de seq por carreira
alter table public.careers
  add column if not exists event_seq bigint not null default 0,
  add column if not exists round_lock timestamptz,
  add column if not exists next_round_at timestamptz,
  add column if not exists checkpoint_seq bigint not null default 0;

create table if not exists public.career_events (
  career_id text not null references public.careers(id) on delete cascade,
  seq bigint not null,
  kind text not null,
  payload jsonb not null,            -- ≤ 4 KB; se maior, payload = ponteiro p/ Storage
  created_at timestamptz not null default now(),
  primary key (career_id, seq)
);

create or replace function public.append_event(p_career_id text, p_kind text, p_payload jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_seq bigint;
begin
  update public.careers set event_seq = event_seq + 1
   where id = p_career_id returning event_seq into v_seq;
  insert into public.career_events(career_id, seq, kind, payload)
  values (p_career_id, v_seq, p_kind, p_payload);
  perform realtime.send(
    jsonb_build_object('seq', v_seq, 'k', p_kind, 'd', p_payload),
    'ev', 'career:' || p_career_id, true);   -- canal privado
  return v_seq;
end $$;
```

**Tabelas pesadas fora do Realtime:** remova `fixtures`, `auction_bids`, `match_commands`, `players`, `clubs`, `career_participants` da publicação `supabase_realtime` (ou garanta que nenhuma é assinada). O **único** canal é o broadcast de `append_event`. Preserve `lobby_messages` apenas se o chat usar Postgres Changes — preferível: chat por broadcast + gravação das últimas 50 mensagens.

**Cortar escrita direta:**
```sql
revoke insert, update, delete on all tables in schema public from anon, authenticated;
-- SELECT continua por RLS (is_career_member). Toda mutação passa por RPC SECURITY DEFINER
-- com `set search_path = public`, validando auth.uid(), dono do clube, janela de mercado, rate limit.
```

**RPCs do cliente (todas pequenas; retornam `void` ou poucos bytes — NUNCA `returns <tabela>`):**
`rpc_server_now()`, `rpc_sync_since(career, last_seq)` (≤200 eventos), `rpc_commit_tactics(career, club, tactics, base_rev)`, `rpc_place_bid(auction, club, fee, salary, years)`, `rpc_close_auction_if_due(auction)`, `rpc_respond_offer(...)`, `rpc_send_chat(career, body)` (≤280 chars, 1 msg/s), `rpc_submit_match_command(fixture, minute, side, type, payload)` (valida: jogo ao vivo, dono do lado, minuto ≥ atual+1), `rpc_ack_halftime(fixture)`. RPCs administrativas (`rpc_admin_*`) checam `is_career_admin`.

**Participantes e clubes (login manual):** gere `scripts/assign-managers.sql` com `INSERT` idempotente mapeando `email → user_id (auth.users) → clube`, `display_name`, cor. Apenas service role/admin insere em `career_participants` (corrige a falha de auto-admin). Bots = clubes sem dono.

**Auth em produção:** desabilitar signup público (`enable_signup=false` / painel), remover o provedor `local` de `authService.ts` quando `VITE_ONLINE_MODE=true` (falha de login = mensagem de erro, jamais sessão falsa). Chave `service_role` **só** nas Edge Functions (secret), nunca no bundle/`VITE_`.

**Retenção/poda (pg_cron diário):** manter eventos dos últimos N checkpoints (ex.: 2 temporadas de rodadas recentes), `lobby_messages` ≤ 200 por sala, notícias ≤ 300, checkpoints: os 3 últimos + 1 de backup semanal. **Backup** (Free não tem): Edge Function semanal salva checkpoint completo em `backups/` (últimos 4) + botão "Baixar backup JSON" no painel admin.

---

## 6. SINCRONIZAÇÃO POR DOMÍNIO

### 6.1 Partidas ao vivo
- No horário da rodada (`next_round_at`), `round-runner` **trava as escalações** (snapshot da tática de cada clube humano; bots usam a lógica atual), simula **todas** as partidas da rodada (+ copas da rodada) com `seed` da fixture e grava: resultado compacto, **linha do placar** por partida (`[(minuto, gM, gV)…]`, ~100 B) e os **eventos completos comprimidos** (Storage `fixtures/<career>/<fixtureId>.json.gz`, ~5–15 KB gz).
- Emite 1 evento `round_started {round, kickoffAt, fixtures:[{id, scoreline}]}` (poucos KB). Todos veem o mesmo "ao vivo": **tabela de classificação ao vivo e ticker saem das linhas do placar** (barato).
- O cliente baixa os eventos completos **só da partida que está assistindo** (a sua, ou outra se abrir) e cacheia em IndexedDB.
- **Playhead derivado do relógio, não integrado:** `posição = f(serverNow − kickoffAt)` usando tabela de somas acumuladas das durações dos eventos (`getLiveEventDurationMs`) — assim, aba throttled, reload ou quem entra no meio do jogo cai **exatamente** no mesmo minuto. Intervalo de 60 s é parte da linha do tempo (`secondHalfStartAt`). Em modo online a velocidade é fixa em 1× (botões 2×/skip viram "ver resultado agora", **local** e sem afetar os outros).
- **Comandos ao vivo (substituição/tática):** `rpc_submit_match_command` grava e chama `match-command` (Edge), que recalcula **apenas a partir do minuto m** reproduzindo a lógica hoje em `CareerContext.tsx` ~L2740–2790, e emite `fixture_rev {fixtureId, fromMinute, rev}`. Clientes que assistem aquele jogo baixam só a **cauda** (minuto ≥ m). Latência alvo < 1 s.
- Fim: `round_finished {round, results, delta, stateHash, newsIds}` → classificação, finanças, lesões, fitness, prêmios atualizam juntos.
- Quem estiver offline: escalação travada = última tática confirmada (com substituição automática de lesionados/suspensos pelo código existente).

### 6.2 Mercado e leilões
- Lance = `rpc_place_bid` (atômica, valida caixa livre/janela/dono, aplica anti-snipe no servidor com `now()` do banco) → evento `auction_bid {auctionId, clubId, fee, closesAt, antiSnipeCount}` (~200 B). **Não** reenviar a lista de leilões.
- **Fechamento:** contagem regressiva local; ao chegar em `closes_at`, qualquer cliente online chama `rpc_close_auction_if_due` (idempotente, SQL puro, resolve na hora); `pg_cron` é a rede de segurança. Resultado → evento `auction_closed` + `transfer_done` (via `complete_transfer_atomic`, que continua sendo a fonte da verdade do elenco).
- **Bots do mercado: só no servidor.** Preferência: **bots como função determinística do tempo** — o preço/ritmo do lance de bot de um leilão é `f(auctionSeed, tempo)`, calculado igualmente no cliente (para exibir) e no servidor (para liquidar), **sem nenhuma escrita/mensagem por tick**. Só persistem quando influenciam o resultado (fechamento ou quando um humano supera o bot). Alternativa aceitável: passo de bots no servidor **a cada ≥60 s**, publicando **um único** evento agregado com apenas os leilões que mudaram.
- Ofertas recebidas (`incomingOffers`) por clube humano: geradas no servidor (tabela com RLS "só o dono lê"), resposta por RPC.
- Janela de transferências/`janelaAbertaAte`: valor do servidor; cliente só exibe.

### 6.3 Campeonatos, copas e classificação
- Fonte da verdade: **resultados compactos por fixture**. **Classificação é derivada localmente** (`computeStandings`) — nunca trafega.
- Copas e continentais (`continentalCups.ts`, `activeCups`): sorteios/chaveamentos gerados **no servidor** (seeded) e entregues como eventos `cup_draw`/`cup_round`; nada de gerar no cliente.
- Virada de temporada (`season-rollover`): progressão de jogadores, contratos, premiação, calendário novo → grava **novo checkpoint** e emite `season_started`. Clientes baixam o checkpoint novo (uma vez).

### 6.4 Notícias
- Geradas **no servidor** em lote ao fim de rodada/evento relevante (reaproveitando os geradores existentes). Persistência: tabela `career_logs_news` (≤ 40/rodada). O evento `news {fromId,toId}` só avisa; o cliente busca **com cursor** (`id > lastNewsId`) e o texto fica cacheado localmente. Nada de reenviar o array `news` inteiro.

### 6.5 Tática e "Análise do Adversário"
- Edição local livre; **commit explícito** (botão "Confirmar escalação") ou debounce ≥ 1,5 s → `rpc_commit_tactics` (retorna `void`) → evento `tactics_committed {clubId, rev}` + **payload da tática** (~1–2 KB). Só clubes **humanos** emitem. Rivais humanos ficam atualizados via evento; bots são derivados localmente. Rejeitar commits antigos por `rev`.
- Proibido gravar a cada arraste/clique no campo.

### 6.6 Chat e presença
- Chat: broadcast + `rpc_send_chat` (rate limit); histórico = últimas 50 ao entrar. Presença: join/leave apenas.

---

## 7. PLANO EM FASES (pare e relate ao final de cada uma)

**Fase 0 — Medir e congelar (sem mudar comportamento).**
Instale `vitest` e faça `engine.test.ts` rodar (relate o que quebra). Crie `usageMeter`. Meça: tamanho de `JSON.stringify(state)` e do snapshot compactado, bytes/min por cliente, nº de mensagens. Entregue relatório confirmando/refutando A–H da seção 2. Rode `npm run lint` (tsc) e registre o baseline.
*Aceite:* relatório com números reais + testes do motor executando.

**Fase 1 — Estancar o sangramento (alívio imediato, baixo risco).**
Em modo online: desligar o autosave periódico do snapshot na nuvem (manter `saveCareerSync` local); remover o `upsert` de transfers a cada save; trocar `returns public.careers` por retorno mínimo; `eventsPerSecond` → 2; `loadCareer` sem baixar `players`/`clubs` inteiros; pausa por Page Visibility.
*Aceite:* com 3 janelas abertas por 10 min, tráfego de rede ≈ 0 em idle e < 50 KB/min em uso normal.

**Fase 2 — Segurança e schema.**
Migration `…0103…` (seção 5): `career_events`, `append_event`, revokes, RPCs, search_path, correção de auto-admin, poda. Script `assign-managers.sql`. Desabilitar signup; remover login `local` em produção. Teste de RLS: usuário A **não** consegue ler/gravar carreira de B, nem editar `budget_brl`, nem virar admin.
*Aceite:* suíte SQL/RLS verde; advisors de segurança do Supabase sem alertas críticos.

**Fase 3 — Servidor autoritativo.**
Extrair motor puro; bundle esbuild; Edge Functions `round-runner`, `match-command`, `season-rollover`, `backup`; `pg_cron` (checagem de 1 min) + `pg_net` (segredos no Vault); CAS/idempotência; checkpoint no Storage; testes de determinismo (mesma seed ⇒ mesmo hash em Node **e** no bundle Deno; arquivos "golden").
*Aceite:* chamar `round-runner` 5× simultâneas processa a rodada **uma** vez; reexecução produz hash idêntico.

**Fase 4 — Camada de sync no cliente.**
`src/online/syncClient.ts` (bootstrap, IndexedDB, `lastSeq`, catch-up, detecção de buraco, auto-cura por `stateHash`), `src/online/reducers.ts` (aplicar eventos/deltas puros), `useServerClock()`. Em `VITE_ONLINE_MODE`, o `CareerContext` **não** roda tick de mundo, bots, resolução de leilão nem autosave: só despacha intenções e aplica eventos. Quebre o contexto gigante em *slices/selectors* (ou `useSyncExternalStore`) para parar re-render global.
*Aceite:* 0 `setState` por segundo no modo online; perfil React sem re-render global em idle.

**Fase 5 — Partidas ao vivo sincronizadas** (6.1). *Aceite:* 2 jogadores + 1 espectador veem **o mesmo minuto e placar** (±1 s) mesmo com um deles recarregando/ficando em background; substituição aparece para todos em < 1 s.

**Fase 6 — Mercado, campeonatos, notícias, tática, chat** (6.2–6.6). *Aceite:* dois lances simultâneos no mesmo jogador → só um vence, os dois clientes convergem; leilão fecha mesmo com todos offline (cron).

**Fase 7 — Provas de custo e caos.**
(a) **Simulador de carga** `scripts/loadsim.ts`: 8 clientes virtuais × 3 h comprimidas, contando mensagens/bytes e **projetando o mês** vs. seção 3. (b) **E2E** com o navegador do Antigravity em 3 perfis: login, rodada completa, lances concorrentes, queda de rede, aba em segundo plano 5 min, reload no meio da partida, duas abas do mesmo usuário. (c) Relatório final de consumo. *Aceite:* todas as metas da seção 3 atendidas com folga; zero divergência de estado entre clientes (comparar `stateHash`).

**Fase 8 — Deploy e operação.**
Build estático (Cloudflare Pages/Netlify/Vercel — gratuito), `.env` de produção, remover `server.ts`/`server/`/`ws`/`express`/`@google/genai` do caminho de produção (manter só se o modo solo local precisar), garantir que o service worker (PWA) **não** faz cache de chamadas à API do Supabase. Checklist operacional: alertas de uso no painel, rotina semanal de backup, aviso sobre pausa por inatividade de 7 dias.
*Aceite:* os amigos acessam por URL pública, logam e jogam sem passar nada pelo `server.ts`.

---

## 8. TESTES E PROVAS OBRIGATÓRIOS
- Determinismo do motor (Node ≡ Deno bundle) com *golden files*; teste que falha se alguém reintroduzir `Math.random`/`Date.now` nas funções puras.
- RLS e RPCs: casos felizes e de ataque (cliente tentando `update` direto, lance com clube alheio, comando de partida de outro lado).
- Idempotência: `round-runner`, `close_auction`, `complete_transfer_atomic` chamados em duplicidade.
- Sync: lacuna de `seq`, reconexão, eventos fora de ordem, `stateHash` divergente ⇒ auto-cura.
- Orçamento: `loadsim` falha o CI se a projeção passar de 60 % de qualquer meta da seção 3.

---

## 9. REGRAS DE OURO E PROIBIÇÕES
1. **Nunca** enviar/baixar `CareerState` (ou arrays grandes) inteiro em runtime normal. Só checkpoint (1× por dispositivo/temporada) e deltas.
2. **Nunca** `returns <tabela>` em RPC chamada com frequência. **Nunca** `select *`.
3. **Nunca** `setInterval` que faça rede. **Nunca** salvar por tempo.
4. Cada mensagem Realtime ≤ 4 KB (limite do plano é 256 KB, mas é custo); maior ⇒ ponteiro para Storage.
5. Toda mutação por RPC validada no servidor; cliente **nunca** é confiável (nem os amigos — evita trapaça e bug).
6. Toda função usada pelo servidor é **pura e determinística** (sem `Date.now`, sem `Math.random`, sem DOM/React).
7. Comprimir (gzip) qualquer blob > 8 KB; cachear tudo que for imutável (eventos de partida, checkpoints) em IndexedDB.
8. Não quebrar o modo solo. Não apagar dados existentes. Migrations como arquivos versionados, revisadas antes de aplicar.
9. Em dúvida sobre cobrança/limite/API do Supabase, **consulte a documentação oficial pelo MCP/web antes de assumir**.
10. Ao ver qualquer métrica passar de 30 % da meta, **pare e proponha redução** antes de seguir.

---

## 10. LINGUAGENS E FERRAMENTAS ADICIONAIS (decisão técnica)
- **Não adicione outra linguagem de programação.** O gargalo aqui é **rede e arquitetura**, não CPU. Manter **TypeScript de ponta a ponta** é o que permite o mesmo motor rodar no navegador e na Edge Function (Deno), garantindo resultados idênticos.
- Rust/WASM só se o *profiling* provar gargalo real no motor tático — improvável (partidas de 90 min geram poucos milhares de eventos).
- Para o motor tático/campo: rodar `simulateMatch`/pitch em **Web Worker** (fora da thread de UI) e manter Pixi em `requestAnimationFrame` desacoplado do React.
- Ferramentas OK: `vitest`, `zod` (validar payloads de RPC/eventos), `idb` (IndexedDB), Playwright/navegador do Antigravity (E2E). **Evite** novas dependências pesadas; nada de Socket.IO/servidor Node próprio.

---

## 11. O QUE EU (HUMANO) FAÇO MANUALMENTE — peça confirmação antes de depender disso
1. Criar o projeto Supabase na região **South America (São Paulo)** e conectar o MCP.
2. Criar os usuários (e-mail+senha) dos amigos em *Auth → Users* e **desligar o cadastro público**.
3. Informar `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e (apenas como *secret* de Edge Function) a `service_role`.
4. Decidir qual clube é de quem (o agente gera o `assign-managers.sql` para eu revisar).
5. Escolher o host estático e conectar o repositório.

---

## 12. FORMATO DAS SUAS RESPOSTAS
Ao fim de cada fase: (1) o que mudou (arquivos), (2) números medidos antes/depois (bytes/min, msgs/min, projeção mensal), (3) testes executados e resultado, (4) riscos/pendências, (5) o que precisa de mim. **Não prossiga para a fase seguinte sem meu "ok".** Se encontrar algo neste documento que contradiga o código real, **pare e me avise** em vez de adivinhar.
