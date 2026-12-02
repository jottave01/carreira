# Supabase Backend — Brasileirão 2026 Multiplayer (Pronto para Antigravity MCP)

Esta pasta segue a estrutura padrão oficial do **Supabase CLI / Antigravity Supabase MCP**. Nenhuma chave foi fixada no código: o jogo roda normalmente no servidor local (com persistência em disco + LocalStorage) e muda automaticamente para o Supabase assim que as variáveis de ambiente forem configuradas no Antigravity.

## Estrutura de Pastas

```text
supabase/
├── config.toml                                             # Configuração padrão do projeto Supabase
├── seed.sql                                                # Notas de seed por career_id (isolado por carreira)
├── README.md                                               # Este guia de integração via MCP
└── migrations/
    ├── 20260101000000_brasileirao_multiplayer_schema.sql   # Tabelas principais, RLS, Realtime e RPCs de tática/leilão
    └── 20260102000000_career_isolation_and_transfers.sql   # Isolamento estrito por career_id, tabela club_transfers e RPC anti-rollback

src/services/
├── supabaseClient.ts                                       # Inicialização segura do cliente Supabase (inativo sem chaves)
├── careerPersistence.ts                                    # Motor puro anti-rollback, compactação e integridade de elencos/contratações
├── dataRepository.ts                                       # Camada unificada (Express+Disco/LocalStorage <-> SupabaseDataRepository)
└── realtimeService.ts                                      # Sincronização em tempo real (WebSocket /ws <-> Supabase Realtime)

server/
└── roomStore.ts                                            # Store multiplayer local persistente em disco (.data/multiplayer-rooms.json)
```

## Como conectar no Antigravity pelo MCP do Supabase

1. Conecte seu projeto Supabase via MCP do Antigravity e aplique as 2 migrations em ordem:
   - `supabase/migrations/20260101000000_brasileirao_multiplayer_schema.sql`
   - `supabase/migrations/20260102000000_career_isolation_and_transfers.sql`
2. Defina as variáveis de ambiente no projeto (veja `.env.example`):
   - `VITE_SUPABASE_URL` — URL do projeto Supabase
   - `VITE_SUPABASE_ANON_KEY` — Chave pública `anon` (protegida por RLS)
   - `SUPABASE_SERVICE_ROLE_KEY` — Chave privada apenas no servidor (`server.ts`)
3. Ao detectar `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`, o app ativa automaticamente `SupabaseDataRepository` e `Supabase Realtime`.

## Garantias de Integridade & Anti-Rollback

- **Sem voltar rodadas nem reiniciar carreira**: a RPC `save_career_state_monotonic()` no Postgres (e `chooseFresherCareerState()` no cliente/servidor) recusa qualquer gravação antiga de aba/sessão defasada.
- **Contratações salvas permanentemente**: cada transferência é registrada em `public.club_transfers` com chave primária composta `(career_id, id)` e aplicada atomicamente via `complete_transfer_atomic()`, garantindo que o jogador contratado nunca volte ao clube antigo nem apareça duplicado no mercado.
- **Zero mistura entre carreiras**: todas as tabelas (`clubs`, `players`, `club_transfers`, `transfer_auctions`, `fixtures`, `match_commands`, `lobby_messages`) usam chaves compostas e Foreign Keys com `career_id`, isolando fisicamente uma carreira da outra.
- **Análise do Adversário 100% sincronizada**: qualquer mudança de escalação, formação, estilo de jogo ou postura grava imediatamente via `update_club_tactics_atomic()` e propaga em tempo real.
