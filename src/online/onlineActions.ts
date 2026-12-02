import { getSupabaseClient } from '../services/supabaseClient';
import { dehydrateCareerForStorage } from '../services/careerPersistence';
import type {
  CareerState,
  ChatMessage,
  ClubTactics,
  IncomingTransferOffer,
  NewsItem,
  Player,
} from '../types/domain';
import { getCachedNews, mergeCachedNews } from './indexedDbCache';

export interface OnlineRpcCaller {
  rpc<T = unknown>(
    fnName: string,
    args: Record<string, unknown>
  ): Promise<{ data: T | null; error: { message: string } | null }>;
}

function getDefaultRpcCaller(): OnlineRpcCaller {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Cliente Supabase indisponível no modo online.');
  }
  return {
    async rpc<T>(fnName: string, args: Record<string, unknown>) {
      const res = await sb.rpc(fnName, args);
      return {
        data: (res.data as T | null) ?? null,
        error: res.error ? { message: res.error.message } : null,
      };
    },
  };
}

class TacticsRevisionTracker {
  private readonly revs = new Map<string, number>();

  private key(careerId: string, clubId: string): string {
    return `${careerId}:${clubId}`;
  }

  getRev(careerId: string, clubId: string): number {
    return this.revs.get(this.key(careerId, clubId)) ?? 0;
  }

  setRev(careerId: string, clubId: string, rev: number): void {
    if (!Number.isFinite(rev) || rev < 0) return;
    const k = this.key(careerId, clubId);
    const prev = this.revs.get(k) ?? 0;
    if (rev >= prev) {
      this.revs.set(k, rev);
    }
  }

  seedFromMap(careerId: string, revs: Record<string, number>): void {
    for (const [clubId, rev] of Object.entries(revs)) {
      this.setRev(careerId, clubId, Number(rev));
    }
  }

  reset(): void {
    this.revs.clear();
  }
}

export const tacticsRevTracker = new TacticsRevisionTracker();

export async function fetchClubTacticsRevsOnline(
  careerId: string,
  caller?: OnlineRpcCaller
): Promise<Record<string, number>> {
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{ revs?: Record<string, number> }>(
    'rpc_get_club_tactics_revs',
    { p_career_id: careerId }
  );
  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao carregar revisões táticas.');
  }
  const revs = data.revs ?? {};
  tacticsRevTracker.seedFromMap(careerId, revs);
  return revs;
}

export interface CommitTacticsResult {
  ok: boolean;
  stale?: boolean;
  rev: number;
  seq?: number;
  updatedAtMs?: number;
}

export async function commitTacticsOnline(
  careerId: string,
  clubId: string,
  tatica: ClubTactics,
  caller?: OnlineRpcCaller
): Promise<CommitTacticsResult> {
  const client = caller ?? getDefaultRpcCaller();
  const baseRev = tacticsRevTracker.getRev(careerId, clubId);
  const { data, error } = await client.rpc<{
    ok: boolean;
    stale?: boolean;
    current_rev?: number;
    rev?: number;
    seq?: number;
    updated_at_ms?: number;
  }>('rpc_commit_tactics', {
    p_career_id: careerId,
    p_club_id: clubId,
    p_tactics: tatica,
    p_base_rev: baseRev,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao confirmar tática no servidor.');
  }

  if (!data.ok && data.stale) {
    const serverRev = Number(data.current_rev ?? baseRev);
    tacticsRevTracker.setRev(careerId, clubId, serverRev);
    return {
      ok: false,
      stale: true,
      rev: serverRev,
    };
  }

  const nextRev = Number(data.rev ?? baseRev + 1);
  tacticsRevTracker.setRev(careerId, clubId, nextRev);
  return {
    ok: true,
    rev: nextRev,
    seq: data.seq,
    updatedAtMs: data.updated_at_ms,
  };
}

export function buildCompactPlayerSnapshot(player: Player): Record<string, unknown> {
  return {
    id: player.id,
    nome: player.nome,
    posicao: player.posicao,
    overall: player.overall,
    potencial: player.potencial,
    idade: player.idade,
    valorMercado: player.valorMercado,
    salarioMensal: player.salarioMensal,
    clubeId: player.clubeId,
    clubeAtualNome: player.clubeAtualNome ?? 'Mercado Internacional',
    ligaOrigem: player.ligaOrigem ?? null,
    nacionalidade: player.nacionalidade,
    bandeira: player.bandeira,
  };
}

export async function openAuctionOnline(
  params: {
    careerId: string;
    clubId: string;
    player: Player;
    feeBrl: number;
    salaryBrl: number;
    years: number;
  },
  caller?: OnlineRpcCaller
): Promise<{ ok: boolean; auctionId: string; seq: number; closesAt: number }> {
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{
    ok: boolean;
    auctionId: string;
    seq: number;
    closesAt: number;
  }>('rpc_open_auction', {
    p_career_id: params.careerId,
    p_club_id: params.clubId,
    p_player_id: params.player.id,
    p_player_snapshot: buildCompactPlayerSnapshot(params.player),
    p_fee_brl: Math.round(params.feeBrl),
    p_salary_brl: Math.round(params.salaryBrl),
    p_years: Math.round(params.years),
  });
  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao abrir leilão.');
  }
  return data;
}

export async function placeBidOnline(
  params: {
    careerId: string;
    auctionId: string;
    clubId: string;
    feeBrl: number;
    salaryBrl: number;
    years: number;
  },
  caller?: OnlineRpcCaller
): Promise<{ ok: boolean; seq: number; closesAt: number; antiSnipeCount: number }> {
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{
    ok: boolean;
    seq: number;
    closesAt: number;
    antiSnipeCount: number;
  }>('rpc_place_bid', {
    p_career_id: params.careerId,
    p_auction_id: params.auctionId,
    p_club_id: params.clubId,
    p_fee_brl: Math.round(params.feeBrl),
    p_salary_brl: Math.round(params.salaryBrl),
    p_years: Math.round(params.years),
  });
  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao enviar lance.');
  }
  return data;
}

export async function closeDueAuctionOnline(
  careerId: string,
  auctionId: string,
  caller?: OnlineRpcCaller
): Promise<{ ok: boolean; closed?: boolean; already_closed?: boolean; status?: string }> {
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{
    ok: boolean;
    closed?: boolean;
    already_closed?: boolean;
    status?: string;
  }>('rpc_close_auction_if_due', {
    p_career_id: careerId,
    p_auction_id: auctionId,
  });
  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao encerrar leilão.');
  }
  return data;
}

export async function fetchIncomingOffersOnline(
  careerId: string,
  caller?: OnlineRpcCaller
): Promise<IncomingTransferOffer[]> {
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{ offers?: IncomingTransferOffer[] }>(
    'rpc_fetch_incoming_offers',
    { p_career_id: careerId }
  );
  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao buscar propostas recebidas.');
  }
  return Array.isArray(data.offers) ? data.offers : [];
}

export async function respondIncomingOfferOnline(
  careerId: string,
  offerId: string,
  action: 'accept' | 'reject' | 'counter',
  counterFee?: number,
  caller?: OnlineRpcCaller
): Promise<{ ok: boolean; status?: string; expired?: boolean; counterFee?: number }> {
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{
    ok: boolean;
    status?: string;
    expired?: boolean;
    counterFee?: number;
  }>('rpc_respond_offer', {
    p_career_id: careerId,
    p_offer_id: offerId,
    p_action: action,
    p_counter_fee: counterFee !== undefined ? Math.round(counterFee) : null,
  });
  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao responder proposta.');
  }
  return data;
}

export const MAX_CHAT_LENGTH = 280;

export async function sendChatOnline(
  careerId: string,
  body: string,
  caller?: OnlineRpcCaller
): Promise<{ ok: boolean; id: string; seq: number }> {
  const clean = body.trim();
  if (!clean) {
    throw new Error('Digite uma mensagem antes de enviar.');
  }
  if (clean.length > MAX_CHAT_LENGTH) {
    throw new Error(`Mensagem deve ter no máximo ${MAX_CHAT_LENGTH} caracteres.`);
  }
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{ ok: boolean; id: string; seq: number }>(
    'rpc_send_chat',
    {
      p_career_id: careerId,
      p_body: clean,
    }
  );
  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao enviar mensagem no chat.');
  }
  return data;
}

export async function fetchRecentChatOnline(
  careerId: string,
  limit = 50,
  caller?: OnlineRpcCaller
): Promise<ChatMessage[]> {
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{ messages?: ChatMessage[] }>(
    'rpc_fetch_recent_chat',
    {
      p_career_id: careerId,
      p_limit: Math.max(1, Math.min(50, limit)),
    }
  );
  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao carregar histórico do chat.');
  }
  return Array.isArray(data.messages)
    ? data.messages.map((m) => ({ ...m, tipo: 'chat' as const }))
    : [];
}

export async function fetchNewsIncrementalOnline(
  careerId: string,
  caller?: OnlineRpcCaller
): Promise<{ items: NewsItem[]; fetchedCount: number; latestCreatedAt: string | null }> {
  const client = caller ?? getDefaultRpcCaller();
  const cached = await getCachedNews(careerId);
  const afterCursor = cached?.latestCreatedAt ?? null;

  const { data, error } = await client.rpc<{
    items?: Array<NewsItem & { createdAt?: string }>;
    latest_created_at?: string | null;
  }>('rpc_fetch_news_since', {
    p_career_id: careerId,
    p_after_created_at: afterCursor,
    p_limit: 40,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao buscar notícias incrementais.');
  }

  const freshItems = Array.isArray(data.items)
    ? data.items.map((n) => ({
        id: n.id,
        rodada: Number(n.rodada ?? 0),
        categoria: n.categoria ?? ('Rodada' as const),
        titulo: n.titulo,
        resumo: n.resumo,
        timestamp: Number(n.timestamp ?? Date.now()),
      }))
    : [];

  const merged = await mergeCachedNews(
    careerId,
    freshItems,
    data.latest_created_at ?? afterCursor
  );
  return {
    items: merged.items,
    fetchedCount: freshItems.length,
    latestCreatedAt: merged.latestCreatedAt,
  };
}

export async function startCareerPhaseOnline(
  careerId: string,
  caller?: OnlineRpcCaller
): Promise<{ ok: boolean; seq: number }> {
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{ ok: boolean; seq: number }>(
    'rpc_admin_set_phase',
    {
      p_career_id: careerId,
      p_phase: 'active',
    }
  );
  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao iniciar carreira no servidor.');
  }
  return data;
}

export function extractRoomCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/(?:^|[?&])sala=([^&#\s]+)/i);
  const extracted = match?.[1] ? decodeURIComponent(match[1]).trim() : trimmed;
  if (/^br26_/i.test(extracted)) {
    return extracted;
  }
  const alnum = extracted.replace(/[^A-Za-z0-9]/g, '');
  if (/^[A-Za-z0-9]{4,10}$/.test(alnum)) {
    return alnum.toUpperCase();
  }
  return extracted;
}

export async function createCareerOnline(
  state: CareerState,
  displayName: string,
  caller?: OnlineRpcCaller
): Promise<{ ok: boolean; careerId: string; roomCode: string; seq: number }> {
  const client = caller ?? getDefaultRpcCaller();
  const compactSnapshot = dehydrateCareerForStorage(state);
  const compactClubs = state.clubs.map((c) => ({
    id: c.id,
    slug: c.slug,
    nomeCurto: c.nomeCurto,
    caixa: c.caixa,
    caixaReservado: c.caixaReservado,
    tatica: c.tatica,
    infra: c.infra,
    confiancaDiretoria: c.confiancaDiretoria,
  }));
  const compactFixtures = state.fixtures
    .filter((f) => f.rodada >= 1 && f.rodada <= 38)
    .map((f) => ({
      id: f.id,
      rodada: f.rodada,
      homeClubId: f.homeClubId,
      awayClubId: f.awayClubId,
      scheduledAt: f.scheduledAt,
      seed: f.seed,
    }));

  const round1Times = compactFixtures
    .filter((f) => f.rodada === 1 && Number.isFinite(f.scheduledAt) && f.scheduledAt > 0)
    .map((f) => f.scheduledAt);
  const nextRoundAt =
    round1Times.length > 0 ? new Date(Math.min(...round1Times)).toISOString() : null;

  const { data, error } = await client.rpc<{
    ok: boolean;
    careerId: string;
    roomCode: string;
    seq: number;
  }>('rpc_create_career', {
    p_career_id: state.config.id,
    p_room_code: state.config.roomCode ?? '',
    p_name: state.config.nome,
    p_display_name: displayName,
    p_config_json: state.config,
    p_state_snapshot_json: compactSnapshot,
    p_clubs_json: compactClubs,
    p_fixtures_json: compactFixtures,
    p_clock_now_ms: state.clockNowMs,
    p_next_round_at: nextRoundAt,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'Falha ao criar sala no servidor.');
  }
  return data;
}

export async function joinCareerByCodeOnline(
  codeInput: string,
  displayName: string,
  caller?: OnlineRpcCaller
): Promise<{
  ok: boolean;
  alreadyMember: boolean;
  careerId: string;
  roomCode: string;
  name: string;
  phase: 'entry' | 'wizard' | 'lobby' | 'active';
  seq?: number;
}> {
  const code = extractRoomCode(codeInput);
  if (!code) {
    throw new Error('Informe o código da sala.');
  }
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{
    ok: boolean;
    alreadyMember: boolean;
    careerId: string;
    roomCode: string;
    name: string;
    phase: 'entry' | 'wizard' | 'lobby' | 'active';
    seq?: number;
  }>('rpc_join_career_by_code', {
    p_code: code,
    p_display_name: displayName,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'Sala não encontrada. Confira o código informado.');
  }
  return data;
}

export async function claimClubOnline(
  careerId: string,
  clubId: string,
  displayName: string,
  caller?: OnlineRpcCaller
): Promise<{ ok: boolean; clubId: string; ownerName: string; seq: number }> {
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{
    ok: boolean;
    clubId: string;
    ownerName: string;
    seq: number;
  }>('rpc_claim_club', {
    p_career_id: careerId,
    p_club_id: clubId,
    p_display_name: displayName,
  });
  if (error || !data) {
    throw new Error(error?.message ?? 'Não foi possível escolher este clube.');
  }
  return data;
}

export async function deleteCareerOnline(
  careerId: string,
  caller?: OnlineRpcCaller
): Promise<{ ok: boolean }> {
  const client = caller ?? getDefaultRpcCaller();
  const { data, error } = await client.rpc<{ ok: boolean }>('rpc_delete_career', {
    p_career_id: careerId,
  });
  if (error || !data) {
    throw new Error(error?.message ?? 'Não foi possível excluir a carreira no servidor.');
  }
  return data;
}

export async function triggerSeasonRolloverOnline(
  careerId: string,
  expectedSeason?: number
): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Cliente Supabase indisponível para virada de temporada.');
  }
  const { data, error } = await sb.functions.invoke('season-rollover', {
    body: {
      careerId,
      expectedSeason: expectedSeason ?? null,
    },
  });
  if (error) {
    throw new Error(error.message ?? 'Falha ao executar virada de temporada.');
  }
  return (data as { ok: boolean; skipped?: boolean; reason?: string }) ?? { ok: true };
}

export async function triggerCloudBackupOnline(
  careerId: string
): Promise<{ ok: boolean; backupPath?: string }> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('Cliente Supabase indisponível para backup na nuvem.');
  }
  const { data, error } = await sb.functions.invoke('backup', {
    body: { careerId },
  });
  if (error) {
    throw new Error(error.message ?? 'Falha ao gerar backup no Storage.');
  }
  const first = Array.isArray((data as { results?: Array<{ backupPath?: string }> })?.results)
    ? (data as { results: Array<{ backupPath?: string }> }).results[0]
    : undefined;
  return {
    ok: true,
    backupPath: first?.backupPath,
  };
}
