import zlib from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialClubs } from '../data/clubs2026';
import { generateMarketPool } from '../data/marketGenerator';
import { generateAllSquads } from '../data/squadGenerator';
import { encodeAuthoritativeCheckpoint } from '../engine/authoritative/checkpoint';
import { computeCanonicalStateHash } from '../engine/authoritative/stateHash';
import { createSeasonCupsState } from '../engine/continentalCups';
import { generateBrasileiraoSchedule } from '../engine/schedule';
import type {
  CareerConfig,
  CareerState,
  Club,
  LobbyParticipant,
  TransferAuction,
} from '../types/domain';
import { computeDeterministicBotBidState } from './deterministicBotAuctions';
import { getCachedNews, resetMemoryCacheForTests } from './indexedDbCache';
import {
  MAX_CHAT_LENGTH,
  commitTacticsOnline,
  fetchNewsIncrementalOnline,
  sendChatOnline,
  tacticsRevTracker,
  type OnlineRpcCaller,
} from './onlineActions';
import { applyCareerEvent, type CareerEventRecord } from './reducers';
import {
  OnlineSyncClient,
  type OnlineSyncTransport,
  type RpcSyncSinceResponse,
} from './syncClient';
import {
  getUsageSnapshot,
  resetUsageMeter,
  setEconomyModeOverride,
} from './usageMeter';

const BASE_NOW = 1_780_000_000_000;
const HUMAN_CLUB_IDS = ['flamengo', 'palmeiras', 'botafogo', 'corinthians'];

function createPhase6TestCareer(): CareerState {
  const config: CareerConfig = {
    id: 'br26_phase6_test',
    nome: 'Liga Phase 6 Test',
    numHumanos: 4,
    temporadas: 0,
    idioma: 'pt-BR',
    rodadasPorDia: 2,
    horarioRodada1: '19:00',
    horarioRodada2: '21:30',
    fusoHorario: 'America/Sao_Paulo',
    duracaoPartidaMinutos: 12,
    intervaloMinutos: 2,
    janelaInicialHoras: 24,
    duracaoLeilaoHoras: 5,
    antiSnipeMinutos: 5,
    preset: 'Realista',
    dificuldadeContratacao: 'Normal',
    nivelBots: 76,
    frequenciaLesoes: 35,
    intensidadeFadiga: 55,
    rigorCartoes: 55,
    aleatoriedade: 50,
    rigorFinanceiro: 65,
    ritmoEvolucao: 60,
    tetoFolhaMultiplicador: 0.72,
    limiteElenco: 32,
    multaRescisoriaMultiplicador: 2.5,
    multiplicadorBilheteria: 1,
    multiplicadorTv: 1,
    multiplicadorPatrocinio: 1,
    criadoEm: BASE_NOW,
    linkConvite: 'https://brasileirao2026.app/?sala=br26_phase6_test',
  };

  const baseClubs = createInitialClubs();
  const { clubs: squadClubs, players } = generateAllSquads(baseClubs);
  const marketPool = generateMarketPool();
  const participants: LobbyParticipant[] = HUMAN_CLUB_IDS.map((clubId, idx) => ({
    id: `user_${idx + 1}`,
    nome: `Técnico ${idx + 1}`,
    avatarCor: '#166534',
    iniciais: `T${idx + 1}`,
    isAdmin: idx === 0,
    isOnline: true,
    clubeId: clubId,
    joinedAt: BASE_NOW + idx * 1000,
  }));
  const clubs: Club[] = squadClubs.map((c) => {
    const owner = participants.find((p) => p.clubeId === c.id);
    return owner ? { ...c, ownerId: owner.id, ownerName: owner.nome } : c;
  });

  const windowEnds = BASE_NOW + 24 * 3600_000;
  return {
    version: '2026.3.0',
    phase: 'active',
    config,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    janelaAbertaAte: windowEnds,
    clockNowMs: BASE_NOW,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_1',
    currentUserName: 'Técnico 1',
    participants,
    chat: [],
    clubs,
    players,
    marketPool,
    watchlistIds: [],
    auctions: [],
    incomingOffers: [],
    transfers: [],
    fixtures: generateBrasileiraoSchedule(clubs, config, 2026, windowEnds),
    liveCupFixtures: [],
    activeCups: createSeasonCupsState(2026, clubs, players, []),
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: BASE_NOW,
    stateRevision: 1,
  };
}

function makeFakeServer(initialState: CareerState) {
  let serverState = initialState;
  let seq = 0;
  const events: CareerEventRecord[] = [];
  const cpPath = `checkpoints/${initialState.config.id}/s2026_r0_init.json.gz`;
  const initialCpGz = zlib.gzipSync(
    Buffer.from(JSON.stringify(encodeAuthoritativeCheckpoint(initialState)))
  );

  const emit = (k: string, d: Record<string, unknown>, ts = BASE_NOW + seq * 1000) => {
    seq += 1;
    const ev: CareerEventRecord = { seq, k, d, ts };
    events.push(ev);
    serverState = applyCareerEvent(serverState, ev).state;
    return ev;
  };

  const makeTransport = (): OnlineSyncTransport => ({
    async rpcSyncSince(_careerId, lastSeq, limit = 200): Promise<RpcSyncSinceResponse> {
      const slice = events.filter((e) => e.seq > lastSeq).slice(0, limit);
      return {
        current_seq: seq,
        checkpoint_seq: 0,
        checkpoint_path: cpPath,
        state_hash: computeCanonicalStateHash(serverState),
        server_now_ms: BASE_NOW + seq * 1000,
        events: slice,
      };
    },
    async downloadCheckpointBytes() {
      return initialCpGz.buffer.slice(
        initialCpGz.byteOffset,
        initialCpGz.byteOffset + initialCpGz.byteLength
      );
    },
    subscribeChannel() {},
    unsubscribeChannel() {},
  });

  return {
    emit,
    makeTransport,
    getState: () => serverState,
  };
}

describe('Phase 6 — Mercado, Notícias, Tática e Chat Online', () => {
  beforeEach(() => {
    resetMemoryCacheForTests();
    tacticsRevTracker.reset();
    resetUsageMeter();
    setEconomyModeOverride(null);
  });

  it('converge dois clientes no mesmo stateHash após lances concorrentes e encerramento do leilão', async () => {
    const initial = createPhase6TestCareer();
    const targetPlayer = initial.marketPool[0];
    const flaBefore = initial.clubs.find((c) => c.id === 'flamengo')!;
    const palBefore = initial.clubs.find((c) => c.id === 'palmeiras')!;

    const server = makeFakeServer(initial);
    const clientA = new OnlineSyncClient(server.makeTransport());
    const clientB = new OnlineSyncClient(server.makeTransport());

    let latestA: CareerState | null = null;
    let latestB: CareerState | null = null;
    clientA.onStateUpdate((s) => {
      latestA = s;
    });
    clientB.onStateUpdate((s) => {
      latestB = s;
    });

    await clientA.bootstrap(initial.config.id);
    await clientB.bootstrap(initial.config.id);

    const auctionId = `auc_${initial.config.id}_${targetPlayer.id}_1`;
    const fee1 = 10_000_000;
    const fee2 = 12_500_000;

    const evOpen = server.emit('auction_opened', {
      auctionId,
      playerId: targetPlayer.id,
      playerSnapshot: {
        id: targetPlayer.id,
        nome: targetPlayer.nome,
        posicao: targetPlayer.posicao,
        overall: targetPlayer.overall,
        potencial: targetPlayer.potencial,
        idade: targetPlayer.idade,
        valorMercado: targetPlayer.valorMercado,
        salarioMensal: targetPlayer.salarioMensal,
        clubeId: targetPlayer.clubeId,
        clubeAtualNome: targetPlayer.clubeAtualNome ?? 'Mercado',
      },
      clubId: 'flamengo',
      clubName: flaBefore.nomeCurto,
      ownerName: flaBefore.ownerName ?? 'Técnico 1',
      fee: fee1,
      salary: 400_000,
      years: 3,
      openedAt: BASE_NOW + 1000,
      closesAt: BASE_NOW + 5 * 3600_000,
    });

    const evBid = server.emit('auction_bid', {
      auctionId,
      clubId: 'palmeiras',
      clubName: palBefore.nomeCurto,
      ownerName: palBefore.ownerName ?? 'Técnico 2',
      isBot: false,
      fee: fee2,
      salary: 420_000,
      years: 3,
      closesAt: BASE_NOW + 5 * 3600_000,
      antiSnipeCount: 0,
      timestamp: BASE_NOW + 2000,
    });

    const evClosed = server.emit('auction_closed', {
      auctionId,
      status: 'encerrado',
      winnerClubId: 'palmeiras',
      fee: fee2,
    });

    const evTransfer = server.emit('transfer_done', {
      transferId: `trf_${auctionId}`,
      playerId: targetPlayer.id,
      playerName: targetPlayer.nome,
      playerOverall: targetPlayer.overall,
      posicao: targetPlayer.posicao,
      origemClubId: null,
      origemNome: 'Mercado Internacional',
      destinoClubId: 'palmeiras',
      destinoNome: palBefore.nomeCurto,
      fee: fee2,
      salary: 420_000,
      contractEnd: '2029-12',
      timestamp: BASE_NOW + 4000,
    });

    // Cliente A recebe em ordem
    await clientA.handleIncomingEvent(evOpen);
    await clientA.handleIncomingEvent(evBid);
    await clientA.handleIncomingEvent(evClosed);
    await clientA.handleIncomingEvent(evTransfer);

    // Cliente B recebe fora de ordem (pula evOpen, recebe evBid primeiro) e faz catch-up
    await clientB.handleIncomingEvent(evBid);
    await clientB.catchUp();

    expect(latestA).not.toBeNull();
    expect(latestB).not.toBeNull();
    expect(computeCanonicalStateHash(latestA!)).toBe(
      computeCanonicalStateHash(latestB!)
    );
    expect(computeCanonicalStateHash(latestA!)).toBe(
      computeCanonicalStateHash(server.getState())
    );

    const flaAfter = latestA!.clubs.find((c) => c.id === 'flamengo')!;
    const palAfter = latestA!.clubs.find((c) => c.id === 'palmeiras')!;
    expect(flaAfter.caixaReservado).toBe(0);
    expect(flaAfter.caixa).toBe(flaBefore.caixa);
    expect(palAfter.caixaReservado).toBe(0);
    expect(palAfter.caixa).toBe(palBefore.caixa - fee2);
    expect(
      latestA!.players.some(
        (p) => p.id === targetPlayer.id && p.clubeId === 'palmeiras'
      )
    ).toBe(true);
    expect(
      latestA!.marketPool.some((p) => p.id === targetPlayer.id)
    ).toBe(false);
  });

  it('bots determinísticos do mercado geram lances idênticos nos clientes com 0 tráfego de rede', () => {
    const career = createPhase6TestCareer();
    const targetPlayer = career.marketPool[1];
    const auction: TransferAuction = {
      id: `auc_${career.config.id}_${targetPlayer.id}_det`,
      playerId: targetPlayer.id,
      playerSnapshot: {
        ...targetPlayer,
        valorMercado: 12_000_000,
        overall: 83,
      },
      status: 'ativo',
      abertoEm: BASE_NOW,
      encerraEm: BASE_NOW + 5 * 3600_000,
      extensoesAntiSnipe: 0,
      lances: [
        {
          id: 'bid_init_fla',
          clubId: 'flamengo',
          clubName: 'Flamengo',
          ownerName: 'Técnico 1',
          isBot: false,
          valorTransferencia: 8_000_000,
          salarioMensal: 300_000,
          duracaoAnos: 3,
          timestamp: BASE_NOW + 1000,
        },
      ],
      lanceAtual: {
        id: 'bid_init_fla',
        clubId: 'flamengo',
        clubName: 'Flamengo',
        ownerName: 'Técnico 1',
        isBot: false,
        valorTransferencia: 8_000_000,
        salarioMensal: 300_000,
        duracaoAnos: 3,
        timestamp: BASE_NOW + 1000,
      },
      participantesClubIds: ['flamengo'],
    };

    const atMidWindow = BASE_NOW + Math.round(5 * 3600_000 * 0.7);
    const evalClient1 = computeDeterministicBotBidState(
      auction,
      career.clubs,
      atMidWindow
    );
    const evalClient2 = computeDeterministicBotBidState(
      auction,
      career.clubs,
      atMidWindow
    );

    expect(evalClient1.hasBotBid).toBe(true);
    expect(evalClient1.effectiveLeader).toEqual(evalClient2.effectiveLeader);
    expect(evalClient1.virtualBids).toEqual(evalClient2.virtualBids);

    // Quando humano cobre acima do teto do bot, nenhum bot ultrapassa o teto
    const aboveCeilingAuction: TransferAuction = {
      ...auction,
      lanceAtual: {
        ...auction.lanceAtual,
        valorTransferencia: evalClient1.ceilingBrl + 1_000_000,
        timestamp: BASE_NOW + 5000,
      },
      lances: [
        {
          ...auction.lanceAtual,
          valorTransferencia: evalClient1.ceilingBrl + 1_000_000,
          timestamp: BASE_NOW + 5000,
        },
      ],
    };
    const evalAfterHumanOutbid = computeDeterministicBotBidState(
      aboveCeilingAuction,
      career.clubs,
      atMidWindow
    );
    expect(evalAfterHumanOutbid.hasBotBid).toBe(false);
    expect(evalAfterHumanOutbid.effectiveLeader.clubId).toBe('flamengo');

    // Zero tráfego HTTP/Realtime ao avaliar bots
    const usage = getUsageSnapshot();
    expect(usage.httpRequests).toBe(0);
    expect(usage.realtimeRawEvents).toBe(0);
  });

  it('tática rejeita commit com base_rev obsoleto e preserva revisão mais nova', async () => {
    let serverRev = 3;
    const career = createPhase6TestCareer();
    const club = career.clubs.find((c) => c.id === 'flamengo')!;

    const mockCaller: OnlineRpcCaller = {
      async rpc<T>(fnName: string, args: Record<string, unknown>) {
        if (fnName === 'rpc_commit_tactics') {
          const baseRev = Number(args.p_base_rev ?? 0);
          if (baseRev < serverRev) {
            return {
              data: { ok: false, stale: true, current_rev: serverRev } as T,
              error: null,
            };
          }
          serverRev += 1;
          return {
            data: {
              ok: true,
              rev: serverRev,
              seq: 42,
              updated_at_ms: BASE_NOW,
            } as T,
            error: null,
          };
        }
        return { data: null, error: { message: 'Unexpected RPC' } };
      },
    };

    // Cliente local está atrasado com rev 1, servidor está em rev 3
    tacticsRevTracker.setRev(career.config.id, club.id, 1);
    const staleAttempt = await commitTacticsOnline(
      career.config.id,
      club.id,
      club.tatica,
      mockCaller
    );
    expect(staleAttempt.ok).toBe(false);
    expect(staleAttempt.stale).toBe(true);
    expect(staleAttempt.rev).toBe(3);
    expect(tacticsRevTracker.getRev(career.config.id, club.id)).toBe(3);

    // Próximo commit já usa rev 3 e é aceito -> rev 4
    const freshAttempt = await commitTacticsOnline(
      career.config.id,
      club.id,
      club.tatica,
      mockCaller
    );
    expect(freshAttempt.ok).toBe(true);
    expect(freshAttempt.rev).toBe(4);
    expect(Buffer.byteLength(JSON.stringify(club.tatica), 'utf8')).toBeLessThan(
      2048
    );
  });

  it('notícias incrementais usam cursor em IndexedDB e não rebaixam itens já vistos', async () => {
    const rpcCursors: Array<string | null> = [];
    const mockCaller: OnlineRpcCaller = {
      async rpc<T>(_fnName: string, args: Record<string, unknown>) {
        const after = (args.p_after_created_at as string | null) ?? null;
        rpcCursors.push(after);
        if (!after) {
          return {
            data: {
              items: [
                {
                  id: 'n1',
                  rodada: 1,
                  categoria: 'Rodada',
                  titulo: 'Flamengo vence na estreia',
                  resumo: '2x0 no Maracanã.',
                  timestamp: BASE_NOW + 1000,
                },
                {
                  id: 'n2',
                  rodada: 1,
                  categoria: 'Rodada',
                  titulo: 'Palmeiras empata fora',
                  resumo: '1x1 intenso.',
                  timestamp: BASE_NOW + 2000,
                },
              ],
              latest_created_at: '2026-04-01T22:00:00.000Z',
            } as T,
            error: null,
          };
        }
        return {
          data: {
            items: [],
            latest_created_at: after,
          } as T,
          error: null,
        };
      },
    };

    const first = await fetchNewsIncrementalOnline('br26_news_test', mockCaller);
    expect(first.fetchedCount).toBe(2);
    expect(first.items).toHaveLength(2);
    expect(first.latestCreatedAt).toBe('2026-04-01T22:00:00.000Z');

    const second = await fetchNewsIncrementalOnline(
      'br26_news_test',
      mockCaller
    );
    expect(rpcCursors).toEqual([null, '2026-04-01T22:00:00.000Z']);
    expect(second.fetchedCount).toBe(0);
    expect(second.items).toHaveLength(2);
    const cached = await getCachedNews('br26_news_test');
    expect(cached?.items.map((i) => i.id)).toEqual(['n2', 'n1']);
  });

  it('chat bloqueia > 280 chars antes da rede, respeita rate limit e desliga presença em economyMode', async () => {
    const oversized = 'a'.repeat(MAX_CHAT_LENGTH + 1);
    let rpcCalled = false;
    const rateLimitedCaller: OnlineRpcCaller = {
      async rpc<T>() {
        rpcCalled = true;
        return {
          data: null as T | null,
          error: { message: 'Aguarde 1 segundo antes de enviar outra mensagem' },
        };
      },
    };

    await expect(
      sendChatOnline('br26_chat', oversized, rateLimitedCaller)
    ).rejects.toThrow(/280/);
    expect(rpcCalled).toBe(false);

    await expect(
      sendChatOnline('br26_chat', 'Boa rodada!', rateLimitedCaller)
    ).rejects.toThrow(/Aguarde 1 segundo/);
    expect(rpcCalled).toBe(true);

    expect(getUsageSnapshot().economyFlags.shouldDisablePresence).toBe(false);
    setEconomyModeOverride(true);
    expect(getUsageSnapshot().economyFlags.shouldDisablePresence).toBe(true);
  });
});
