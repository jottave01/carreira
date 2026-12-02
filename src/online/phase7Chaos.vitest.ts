import zlib from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialClubs } from '../data/clubs2026';
import { generateMarketPool } from '../data/marketGenerator';
import { generateAllSquads } from '../data/squadGenerator';
import { encodeAuthoritativeCheckpoint } from '../engine/authoritative/checkpoint';
import {
  recalculateMatchTail,
  simulateAuthoritativeRound,
} from '../engine/authoritative/roundOrchestrator';
import {
  computeCanonicalStateHash,
  extractMatchScoreline,
} from '../engine/authoritative/stateHash';
import { createSeasonCupsState } from '../engine/continentalCups';
import { generateBrasileiraoSchedule } from '../engine/schedule';
import type {
  CareerConfig,
  CareerState,
  Club,
  LobbyParticipant,
} from '../types/domain';
import { resetMemoryCacheForTests } from './indexedDbCache';
import {
  buildMatchTimeline,
  computeClockDerivedPlayhead,
  getScoreAtMinuteFromScoreline,
} from './liveMatchTimeline';
import {
  liveRoundMetaStore,
  reconstructDeterministicLiveMatch,
} from './liveMatchSync';
import { commitTacticsOnline, tacticsRevTracker, type OnlineRpcCaller } from './onlineActions';
import { applyCareerEvent, type CareerEventRecord } from './reducers';
import {
  OnlineSyncClient,
  type OnlineSyncTransport,
  type RpcSyncSinceResponse,
} from './syncClient';
import { serverClockStore } from './useServerClock';

const BASE_NOW = 1_780_000_000_000;
const HUMAN_CLUB_IDS = ['flamengo', 'palmeiras', 'botafogo', 'corinthians'];

function createChaosCareer(): CareerState {
  const config: CareerConfig = {
    id: 'br26_phase7_chaos',
    nome: 'Copa Caos Fase 7',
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
    linkConvite: 'https://brasileirao2026.app/?sala=br26_phase7_chaos',
  };

  const { clubs: squadClubs, players } = generateAllSquads(createInitialClubs());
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

function createChaosWorld(initial: CareerState) {
  let serverState = initial;
  let seq = 0;
  let checkpointSeq = 0;
  let checkpointPath = `checkpoints/${initial.config.id}/r0.json.gz`;
  const events: CareerEventRecord[] = [];
  const checkpoints = new Map<string, Buffer>();
  checkpoints.set(
    checkpointPath,
    zlib.gzipSync(Buffer.from(JSON.stringify(encodeAuthoritativeCheckpoint(initial))), {
      level: 9,
    })
  );

  const emit = (k: string, d: Record<string, unknown>, ts = BASE_NOW + seq * 1000) => {
    seq += 1;
    const ev: CareerEventRecord = { seq, k, d, ts };
    events.push(ev);
    serverState = applyCareerEvent(serverState, ev).state;
    return ev;
  };

  const commitAuthoritativeSnapshot = (
    nextState: CareerState,
    kind: string,
    payload: Record<string, unknown>,
    ts: number
  ) => {
    seq += 1;
    checkpointSeq = seq;
    checkpointPath = `checkpoints/${initial.config.id}/cp_${seq}.json.gz`;
    checkpoints.set(
      checkpointPath,
      zlib.gzipSync(
        Buffer.from(JSON.stringify(encodeAuthoritativeCheckpoint(nextState))),
        { level: 9 }
      )
    );
    serverState = nextState;
    const ev: CareerEventRecord = {
      seq,
      k: kind,
      d: { ...payload, checkpointPath },
      ts,
    };
    events.push(ev);
    return ev;
  };

  const createProfileTransport = () => {
    let reconnectHandler: (() => void) | null = null;
    let connected = false;
    let checkpointDownloads = 0;

    const transport: OnlineSyncTransport = {
      async rpcSyncSince(_careerId, lastSeq, limit = 200): Promise<RpcSyncSinceResponse> {
        const slice = events.filter((e) => e.seq > lastSeq).slice(0, limit);
        return {
          current_seq: seq,
          checkpoint_seq: checkpointSeq,
          checkpoint_path: checkpointPath,
          state_hash: computeCanonicalStateHash(serverState),
          server_now_ms: serverState.clockNowMs,
          events: slice,
        };
      },
      async downloadCheckpointBytes(path: string) {
        checkpointDownloads += 1;
        const buf = checkpoints.get(path) ?? checkpoints.get(checkpointPath)!;
        return new Uint8Array(buf).buffer;
      },
      subscribeChannel(_careerId, _onEvent, onReconnect) {
        connected = true;
        reconnectHandler = onReconnect ?? null;
      },
      unsubscribeChannel() {
        connected = false;
      },
    };

    return {
      transport,
      triggerVisibilityResume: () => {
        connected = true;
        reconnectHandler?.();
      },
      isConnected: () => connected,
      getCheckpointDownloads: () => checkpointDownloads,
    };
  };

  return {
    emit,
    commitAuthoritativeSnapshot,
    createProfileTransport,
    getState: () => serverState,
    getSeq: () => seq,
  };
}

describe('Phase 7 — Caos Multi-Perfil e Invariantes de Sync', () => {
  beforeEach(() => {
    resetMemoryCacheForTests();
    liveRoundMetaStore.resetForTests();
    tacticsRevTracker.reset();
    vi.restoreAllMocks();
  });

  it('1 & 2. 3 perfis (2 técnicos + 1 espectador) executam login, lances concorrentes fora de ordem e rodada completa convergindo ao mesmo stateHash', async () => {
    const initial = createChaosCareer();
    const world = createChaosWorld(initial);

    const t1 = world.createProfileTransport();
    const t2 = world.createProfileTransport();
    const t3 = world.createProfileTransport();

    const perfil1 = new OnlineSyncClient(t1.transport);
    const perfil2 = new OnlineSyncClient(t2.transport);
    const perfil3 = new OnlineSyncClient(t3.transport);

    const latest = new Map<number, CareerState>();
    perfil1.onStateUpdate((s) => latest.set(1, s));
    perfil2.onStateUpdate((s) => latest.set(2, s));
    perfil3.onStateUpdate((s) => latest.set(3, s));

    await Promise.all([
      perfil1.bootstrap(initial.config.id),
      perfil2.bootstrap(initial.config.id),
      perfil3.bootstrap(initial.config.id),
    ]);

    const player = initial.marketPool[0];
    const aucId = `auc_chaos_${player.id}`;
    const evOpen = world.emit('auction_opened', {
      auctionId: aucId,
      playerId: player.id,
      playerSnapshot: {
        id: player.id,
        nome: player.nome,
        posicao: player.posicao,
        overall: player.overall,
        potencial: player.potencial,
        idade: player.idade,
        valorMercado: player.valorMercado,
        salarioMensal: player.salarioMensal,
        clubeId: player.clubeId,
        clubeAtualNome: player.clubeAtualNome ?? 'Mercado',
      },
      clubId: 'flamengo',
      clubName: 'Flamengo',
      ownerName: 'Técnico 1',
      fee: 10_000_000,
      salary: 400_000,
      years: 3,
      openedAt: BASE_NOW + 1000,
      closesAt: BASE_NOW + 5 * 3600_000,
    });
    const evBid = world.emit('auction_bid', {
      auctionId: aucId,
      clubId: 'palmeiras',
      clubName: 'Palmeiras',
      ownerName: 'Técnico 2',
      isBot: false,
      fee: 14_000_000,
      salary: 450_000,
      years: 3,
      closesAt: BASE_NOW + 5 * 3600_000,
      antiSnipeCount: 0,
      timestamp: BASE_NOW + 2000,
    });
    const evClosed = world.emit('auction_closed', {
      auctionId: aucId,
      status: 'encerrado',
      winnerClubId: 'palmeiras',
      fee: 14_000_000,
    });
    const evTrf = world.emit('transfer_done', {
      transferId: `trf_${aucId}`,
      playerId: player.id,
      playerName: player.nome,
      playerOverall: player.overall,
      posicao: player.posicao,
      origemClubId: null,
      origemNome: 'Mercado',
      destinoClubId: 'palmeiras',
      destinoNome: 'Palmeiras',
      fee: 14_000_000,
      salary: 450_000,
      contractEnd: '2029-12',
      timestamp: BASE_NOW + 3000,
    });

    // Perfil 1 normal; Perfil 2 fora de ordem; Perfil 3 salta direto e faz catchUp
    for (const ev of [evOpen, evBid, evClosed, evTrf]) {
      await perfil1.handleIncomingEvent(ev);
    }
    await perfil2.handleIncomingEvent(evTrf);
    await perfil2.handleIncomingEvent(evClosed);
    await perfil2.handleIncomingEvent(evOpen);
    await perfil2.handleIncomingEvent(evBid);
    await perfil3.catchUp();

    // Rodada 1 completa com comando ao vivo
    const roundOut = simulateAuthoritativeRound(world.getState(), {
      nowMs: BASE_NOW + 25 * 3600_000,
    });
    const evStart = world.emit(
      'round_started',
      roundOut.roundStartedPayload as unknown as Record<string, unknown>,
      BASE_NOW + 25 * 3600_000
    );
    const evFinish = world.commitAuthoritativeSnapshot(
      roundOut.settledState,
      'round_finished',
      roundOut.roundFinishedPayload as unknown as Record<string, unknown>,
      roundOut.settledState.clockNowMs
    );

    await Promise.all([
      perfil1.handleIncomingEvent(evStart),
      perfil2.handleIncomingEvent(evStart),
      perfil3.handleIncomingEvent(evStart),
    ]);
    await Promise.all([
      perfil1.handleIncomingEvent(evFinish),
      perfil2.handleIncomingEvent(evFinish),
      perfil3.handleIncomingEvent(evFinish),
    ]);

    const expectedHash = computeCanonicalStateHash(roundOut.settledState);
    expect(computeCanonicalStateHash(latest.get(1)!)).toBe(expectedHash);
    expect(computeCanonicalStateHash(latest.get(2)!)).toBe(expectedHash);
    expect(computeCanonicalStateHash(latest.get(3)!)).toBe(expectedHash);
  });

  it('3 & 4. Queda de rede (buraco de seq) + aba em background 5 min reconecta via delta sem rebaixar checkpoint', async () => {
    const initial = createChaosCareer();
    const world = createChaosWorld(initial);

    const t1 = world.createProfileTransport();
    const t2 = world.createProfileTransport();
    const p1 = new OnlineSyncClient(t1.transport);
    const p2 = new OnlineSyncClient(t2.transport);

    let s1: CareerState | null = null;
    let s2: CareerState | null = null;
    p1.onStateUpdate((s) => {
      s1 = s;
    });
    p2.onStateUpdate((s) => {
      s2 = s;
    });

    await p1.bootstrap(initial.config.id);
    await p2.bootstrap(initial.config.id);
    const cpDownloadsBefore = t2.getCheckpointDownloads();

    // Perfil 2 entra em background / sofre queda de rede e perde 5 eventos consecutivos
    const missedEvents: CareerEventRecord[] = [
      world.emit('chat_message', {
        id: 'm1',
        senderId: 'user_1',
        senderName: 'Técnico 1',
        senderColor: '#166534',
        texto: 'Msg 1 durante queda',
        timestamp: BASE_NOW + 5_000,
      }),
      world.emit('chat_message', {
        id: 'm2',
        senderId: 'user_3',
        senderName: 'Técnico 3',
        senderColor: '#b91c1c',
        texto: 'Msg 2 durante queda',
        timestamp: BASE_NOW + 6_000,
      }),
      world.emit('tactics_committed', {
        clubId: 'flamengo',
        rev: 1,
        tatica: { ...initial.clubs[0].tatica, postura: 'Atacar' },
      }),
      world.emit('schedule_updated', {
        nextRoundAt: BASE_NOW + 30 * 3600_000,
      }),
      world.emit('chat_message', {
        id: 'm3',
        senderId: 'user_1',
        senderName: 'Técnico 1',
        senderColor: '#166534',
        texto: 'Msg 3 após 5 min',
        timestamp: BASE_NOW + 305_000,
      }),
    ];

    // Perfil 1 recebeu tudo ao vivo
    for (const ev of missedEvents) {
      await p1.handleIncomingEvent(ev);
    }

    // Perfil 2 recebe só o último (buraco seq 1..4 -> 5) e retorna do background após 5 min
    await p2.handleIncomingEvent(missedEvents[4]);
    t2.triggerVisibilityResume();
    await p2.catchUp();

    expect(t2.getCheckpointDownloads()).toBe(cpDownloadsBefore);
    expect(computeCanonicalStateHash(s1!)).toBe(computeCanonicalStateHash(s2!));
    expect(computeCanonicalStateHash(s2!)).toBe(
      computeCanonicalStateHash(world.getState())
    );
    expect(s2!.chat.map((c) => c.id)).toEqual(['m1', 'm2', 'm3']);
  });

  it('5. Reload no meio da partida coloca espectador no mesmo minuto/placar (±0 s) e aplica comando ao vivo recalculado', async () => {
    const initial = createChaosCareer();
    const roundOut = simulateAuthoritativeRound(initial, {
      nowMs: BASE_NOW + 25 * 3600_000,
    });
    const firstFxId = Object.keys(roundOut.fixtureReplays)[0];
    const baseResult = roundOut.fixtureReplays[firstFxId];
    const fx = initial.fixtures.find((f) => f.id === firstFxId)!;
    const stateWithBaseReplay: CareerState = {
      ...initial,
      fixtures: initial.fixtures.map((f) =>
        f.id === firstFxId ? { ...f, result: baseResult } : f
      ),
    };

    // Aplica comando tático ao vivo aos 62 min (no 2º tempo) e recomputa cauda
    const tailOut = recalculateMatchTail(stateWithBaseReplay, {
      fixtureId: firstFxId,
      command: {
        minuto: 62,
        lado: 'home',
        tipo: 'tactic',
        novaPostura: 'Atacar',
        source: 'human',
      },
      existingCommands: [],
      currentResult: baseResult,
      rev: 1,
    });
    const patchedResult = tailOut.updatedResult;

    const timeline = buildMatchTimeline(patchedResult.events);
    const kickoffAt = BASE_NOW + 10_000;
    liveRoundMetaStore.ingestServerEvent({
      seq: 10,
      k: 'round_started',
      d: {
        round: 1,
        kickoffAt,
        fixtures: [
          {
            id: firstFxId,
            h: fx.homeClubId,
            a: fx.awayClubId,
            scoreline: extractMatchScoreline(patchedResult),
          },
        ],
      },
    });

    // Instante no 2º tempo (após intervalo de 60s)
    const halftimeEndMs =
      timeline.halftimeEndMs ?? Math.round(timeline.totalDurationMs * 0.5);
    const remainingSecondHalf = Math.max(10_000, timeline.totalDurationMs - halftimeEndMs);
    const inspectServerNow =
      kickoffAt + halftimeEndMs + Math.round(remainingSecondHalf * 0.65);

    serverClockStore.applyServerTimestamp(inspectServerNow);
    const beforeReload = computeClockDerivedPlayhead(
      timeline,
      serverClockStore.getNowMs() - kickoffAt
    );

    // Simula reload do navegador: cliente reconstrói partida localmente em memória (0 bytes de rede/Storage) com liveCommands + relógio servidor
    const stateAfterReload: CareerState = {
      ...initial,
      liveCommands: {
        [firstFxId]: [
          {
            minuto: 62,
            lado: 'home',
            tipo: 'tactic',
            novaPostura: 'Atacar',
            source: 'human',
          },
        ],
      },
    };
    const rehydrated = reconstructDeterministicLiveMatch(stateAfterReload, firstFxId)!;
    expect(rehydrated).not.toBeNull();
    expect(rehydrated.homeGoals).toBe(patchedResult.homeGoals);
    expect(rehydrated.awayGoals).toBe(patchedResult.awayGoals);

    const afterReload = computeClockDerivedPlayhead(
      buildMatchTimeline(rehydrated.events),
      inspectServerNow - kickoffAt
    );

    expect(afterReload.index).toBe(beforeReload.index);
    expect(afterReload.halftimeSecondsLeft).toBeNull();
    const curMinute = rehydrated.events[afterReload.index]?.minuto ?? 0;
    const score = getScoreAtMinuteFromScoreline(
      extractMatchScoreline(rehydrated),
      curMinute,
      afterReload.isFinished
    );
    expect(score.home).toBeGreaterThanOrEqual(0);
    expect(score.away).toBeGreaterThanOrEqual(0);
  });

  it('6. Duas abas do mesmo usuário rejeitam tática com base_rev obsoleto e convergem ao mesmo stateHash', async () => {
    const initial = createChaosCareer();
    const world = createChaosWorld(initial);
    const club = initial.clubs[0];

    const tTabA = world.createProfileTransport();
    const tTabB = world.createProfileTransport();
    const tabA = new OnlineSyncClient(tTabA.transport);
    const tabB = new OnlineSyncClient(tTabB.transport);

    let stateA: CareerState | null = null;
    let stateB: CareerState | null = null;
    tabA.onStateUpdate((s) => {
      stateA = s;
    });
    tabB.onStateUpdate((s) => {
      stateB = s;
    });

    await Promise.all([
      tabA.bootstrap(initial.config.id),
      tabB.bootstrap(initial.config.id),
    ]);

    let serverRev = 0;
    const rpcServer: OnlineRpcCaller = {
      async rpc<T>(fnName: string, args: Record<string, unknown>) {
        if (fnName !== 'rpc_commit_tactics') {
          return { data: null, error: { message: 'Unknown RPC' } };
        }
        const baseRev = Number(args.p_base_rev ?? 0);
        if (baseRev < serverRev) {
          return {
            data: { ok: false, stale: true, current_rev: serverRev } as T,
            error: null,
          };
        }
        serverRev += 1;
        const ev = world.emit('tactics_committed', {
          clubId: String(args.p_club_id),
          rev: serverRev,
          tatica: args.p_tactics,
        });
        return {
          data: {
            ok: true,
            rev: serverRev,
            seq: ev.seq,
            updated_at_ms: BASE_NOW + 1000,
          } as T,
          error: null,
        };
      },
    };

    // Aba A salva tática ofensiva (rev 0 -> 1)
    tacticsRevTracker.setRev(initial.config.id, club.id, 0);
    const resA = await commitTacticsOnline(
      initial.config.id,
      club.id,
      { ...club.tatica, postura: 'Atacar' },
      rpcServer
    );
    expect(resA.ok).toBe(true);
    expect(resA.rev).toBe(1);

    // Aba B desatualizada (contexto de memória isolado da outra aba com rev 0) tenta sobrescrever -> servidor rejeita como stale
    tacticsRevTracker.reset();
    const resB = await commitTacticsOnline(
      initial.config.id,
      club.id,
      { ...club.tatica, postura: 'Defender' },
      rpcServer
    );
    expect(resB.ok).toBe(false);
    expect(resB.stale).toBe(true);
    expect(resB.rev).toBe(1);

    // Ambas fazem catchUp e convergem para o estado vencedor da Aba A ('Atacar')
    await Promise.all([tabA.catchUp(), tabB.catchUp()]);
    expect(computeCanonicalStateHash(stateA!)).toBe(
      computeCanonicalStateHash(stateB!)
    );
    expect(
      stateB!.clubs.find((c) => c.id === club.id)?.tatica.postura
    ).toBe('Atacar');
  });
});
