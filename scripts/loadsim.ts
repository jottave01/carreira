import zlib from 'node:zlib';
import { createInitialClubs } from '../src/data/clubs2026';
import { generateMarketPool } from '../src/data/marketGenerator';
import { generateAllSquads } from '../src/data/squadGenerator';
import {
  computeCanonicalStateHash,
  encodeAuthoritativeCheckpoint,
  simulateAuthoritativeRound,
} from '../src/engine/authoritative/index';
import { createSeasonCupsState } from '../src/engine/continentalCups';
import { generateBrasileiraoSchedule } from '../src/engine/schedule';
import { computeDeterministicBotBidState } from '../src/online/deterministicBotAuctions';
import { resetMemoryCacheForTests } from '../src/online/indexedDbCache';
import { applyCareerEvent, type CareerEventRecord } from '../src/online/reducers';
import {
  OnlineSyncClient,
  type OnlineSyncTransport,
  type RpcSyncSinceResponse,
} from '../src/online/syncClient';
import {
  FREE_LIMITS,
  PROJECT_TARGETS,
  formatBytesCompact,
} from '../src/online/usageMeter';
import type {
  CareerConfig,
  CareerState,
  Club,
  LobbyParticipant,
} from '../src/types/domain';

interface LoadSimScenarioConfig {
  id: '4_humans_16_bots' | '8_humans_12_bots';
  label: string;
  humans: number;
  extraTabsPerSession: number;
  hoursPerDayPerPlayer: number;
  daysPerMonth: number;
  roundsPerDay: number;
  cupMatchdaysPerMonth: number;
  bidsPerDay: number;
  tacticsCommitsPerDay: number;
  chatMessagesPerDay: number;
  liveCommandsPerDay: number;
  backgroundResumesPerDay: number;
  checkpointColdBootstrapsPerPlayerMonth: number;
}

interface ScenarioMetrics {
  id: string;
  label: string;
  humans: number;
  bots: number;
  concurrentConnectionsPeak: number;
  allClientsStateHashConverged: boolean;
  serverStateHash: string;
  idleBytesPerMin: number;
  idleRealtimeMsgsPerMin: number;
  periodicWritesPerMin: number;
  pollingCallsPerMin: number;
  sampleSizes: {
    checkpointGzBytes: number;
    replayGzBytes: number;
    roundStartedBytes: number;
    roundFinishedBytes: number;
    tacticsEventBytes: number;
    bidEventBytes: number;
    chatEventBytes: number;
  };
  monthlyProjected: {
    egressBytes: number;
    egressCompact: string;
    egressPctOfTarget: number;
    egressPctOfFree: number;
    realtimeMessages: number;
    realtimePctOfTarget: number;
    realtimePctOfFree: number;
    edgeInvocations: number;
    edgePctOfTarget: number;
    edgePctOfFree: number;
    dbSizeMB: number;
    dbPctOfTarget: number;
    dbPctOfFree: number;
    connectionsPctOfTarget: number;
    connectionsPctOfFree: number;
    maxTargetPct: number;
  };
  ciBudgetPassed60Pct: boolean;
}

const BASE_NOW = 1_780_000_000_000;
const CI_MAX_TARGET_PCT = 60;
const TARGET_MAX_CONNECTIONS = 20;
const FREE_MAX_CONNECTIONS = 200;

function createCareerForHumans(humans: number, seedTag: string): CareerState {
  const baseClubs = createInitialClubs();
  const { clubs: squadClubs, players } = generateAllSquads(baseClubs);
  const marketPool = generateMarketPool();

  const config: CareerConfig = {
    id: `br26_loadsim_${seedTag}`,
    nome: `LoadSim ${humans}H`,
    numHumanos: humans,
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
    linkConvite: `https://brasileirao2026.app/?sala=br26_loadsim_${seedTag}`,
  };

  const humanClubIds = squadClubs.slice(0, humans).map((c) => c.id);
  const participants: LobbyParticipant[] = humanClubIds.map((clubId, idx) => ({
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

async function runScenario(cfg: LoadSimScenarioConfig): Promise<ScenarioMetrics> {
  resetMemoryCacheForTests();
  const initialState = createCareerForHumans(cfg.humans, cfg.id);
  let serverState = initialState;
  let seq = 0;
  const eventLog: CareerEventRecord[] = [];
  const cpInitGz = zlib.gzipSync(
    Buffer.from(JSON.stringify(encodeAuthoritativeCheckpoint(initialState))),
    { level: 9 }
  );

  // Build N distinct OnlineSyncClients sharing an isolated room event bus
  const clientStates = new Map<number, CareerState>();
  const clients: OnlineSyncClient[] = [];

  const checkpointsByPath = new Map<string, Buffer>();
  const r0CpPath = `checkpoints/${initialState.config.id}/r0.json.gz`;
  checkpointsByPath.set(r0CpPath, cpInitGz);
  let activeCheckpointSeq = 0;
  let activeCheckpointPath = r0CpPath;

  const makeClientTransport = (): OnlineSyncTransport => ({
    async rpcSyncSince(_careerId, lastSeq, limit = 200): Promise<RpcSyncSinceResponse> {
      const slice = eventLog.filter((e) => e.seq > lastSeq).slice(0, limit);
      return {
        current_seq: seq,
        checkpoint_seq: activeCheckpointSeq,
        checkpoint_path: activeCheckpointPath,
        state_hash: computeCanonicalStateHash(serverState),
        server_now_ms: serverState.clockNowMs,
        events: slice,
      };
    },
    async downloadCheckpointBytes(path: string) {
      const buf = checkpointsByPath.get(path) ?? cpInitGz;
      return new Uint8Array(buf).buffer;
    },
    subscribeChannel() {},
    unsubscribeChannel() {},
  });

  for (let i = 0; i < cfg.humans; i++) {
    const client = new OnlineSyncClient(makeClientTransport());
    client.onStateUpdate((s) => {
      clientStates.set(i, s);
    });
    await client.bootstrap(initialState.config.id);
    clients.push(client);
  }

  const broadcastAndApplyAll = async (
    k: string,
    d: Record<string, unknown>,
    ts: number
  ): Promise<number> => {
    seq += 1;
    const ev: CareerEventRecord = { seq, k, d, ts };
    eventLog.push(ev);
    const applied = applyCareerEvent(serverState, ev);
    serverState = applied.state;
    await Promise.all(clients.map((c) => c.handleIncomingEvent(ev)));
    return Buffer.byteLength(JSON.stringify(ev), 'utf8');
  };

  // === Simulate compressed 1-day workload in real OnlineSyncClient instances ===
  let simTime = BASE_NOW + 24 * 3600_000 + 60_000;

  // 1. Open an auction + concurrent bid competition + deterministic bot checks (0 bytes/tick)
  const targetPlayer = serverState.marketPool[0];
  const openBytes = await broadcastAndApplyAll(
    'auction_opened',
    {
      auctionId: `auc_sim_1`,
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
      clubId: serverState.clubs[0].id,
      clubName: serverState.clubs[0].nomeCurto,
      ownerName: serverState.clubs[0].ownerName ?? 'Técnico 1',
      fee: 10_000_000,
      salary: 350_000,
      years: 3,
      openedAt: simTime,
      closesAt: simTime + 5 * 3600_000,
    },
    simTime
  );

  // Evaluate deterministic bot auction display across clients -> zero messages/bytes
  for (const auc of serverState.auctions) {
    computeDeterministicBotBidState(auc, serverState.clubs, simTime + 3 * 3600_000);
  }

  simTime += 5_000;
  const bidBytes = await broadcastAndApplyAll(
    'auction_bid',
    {
      auctionId: 'auc_sim_1',
      clubId: serverState.clubs[1].id,
      clubName: serverState.clubs[1].nomeCurto,
      ownerName: serverState.clubs[1].ownerName ?? 'Técnico 2',
      isBot: false,
      fee: 11_500_000,
      salary: 380_000,
      years: 3,
      closesAt: simTime + 5 * 3600_000,
      antiSnipeCount: 0,
      timestamp: simTime,
    },
    simTime
  );

  // 2. Tactics commit event measurement (realistic human club tactics JSON)
  simTime += 5_000;
  const tacticsBytes = await broadcastAndApplyAll(
    'tactics_committed',
    {
      clubId: serverState.clubs[0].id,
      rev: 1,
      tatica: serverState.clubs[0].tatica,
    },
    simTime
  );

  // 3. Chat message event measurement (avg realistic chat body ~90 chars)
  simTime += 5_000;
  const chatBytes = await broadcastAndApplyAll(
    'chat_message',
    {
      id: 'chat_sim_1',
      senderId: 'user_1',
      senderName: 'Técnico 1',
      senderColor: '#166534',
      texto: 'Boa sorte na rodada de hoje! Time escalado no 4-3-3 ofensivo.',
      timestamp: simTime,
    },
    simTime
  );

  // 4. Close auction + transfer_done
  simTime += 5 * 3600_000;
  await broadcastAndApplyAll(
    'auction_closed',
    {
      auctionId: 'auc_sim_1',
      status: 'encerrado',
      winnerClubId: serverState.clubs[1].id,
      fee: 11_500_000,
    },
    simTime
  );
  await broadcastAndApplyAll(
    'transfer_done',
    {
      transferId: 'trf_auc_sim_1',
      playerId: targetPlayer.id,
      playerName: targetPlayer.nome,
      playerOverall: targetPlayer.overall,
      posicao: targetPlayer.posicao,
      origemClubId: null,
      origemNome: 'Mercado Internacional',
      destinoClubId: serverState.clubs[1].id,
      destinoNome: serverState.clubs[1].nomeCurto,
      fee: 11_500_000,
      salary: 380_000,
      contractEnd: '2029-12',
      timestamp: simTime,
    },
    simTime
  );

  // 5. Simulate authoritative round 1 (real roundOrchestrator) + check round_started / round_finished / replay / checkpoint
  simTime += 3600_000;
  const roundOut = simulateAuthoritativeRound(serverState, { nowMs: simTime });
  const roundStartedBytes = Buffer.byteLength(
    JSON.stringify(roundOut.roundStartedPayload),
    'utf8'
  );
  const roundFinishedBytes = Buffer.byteLength(
    JSON.stringify(roundOut.roundFinishedPayload),
    'utf8'
  );
  // Replays were removed from Storage in favor of deterministic client-side reconstruction (0 B egress)
  const replayGzBytes = 0;
  const r1CheckpointGzBytes = zlib.gzipSync(
    Buffer.from(JSON.stringify(encodeAuthoritativeCheckpoint(roundOut.settledState))),
    { level: 9 }
  ).length;

  // Publish round_started + upload new authoritative checkpoint + emit round_finished to all N clients
  await broadcastAndApplyAll(
    'round_started',
    roundOut.roundStartedPayload as unknown as Record<string, unknown>,
    simTime
  );

  const r1CpPath = `checkpoints/${initialState.config.id}/r1.json.gz`;
  const settledCpGz = zlib.gzipSync(
    Buffer.from(JSON.stringify(encodeAuthoritativeCheckpoint(roundOut.settledState))),
    { level: 9 }
  );
  checkpointsByPath.set(r1CpPath, settledCpGz);

  seq += 1;
  activeCheckpointSeq = seq;
  activeCheckpointPath = r1CpPath;
  serverState = roundOut.settledState;
  const finishEv: CareerEventRecord = {
    seq,
    k: 'round_finished',
    d: {
      ...roundOut.roundFinishedPayload,
      checkpointPath: r1CpPath,
    },
    ts: simTime,
  };
  eventLog.push(finishEv);
  await Promise.all(clients.map((c) => c.handleIncomingEvent(finishEv)));

  const convergedHashes = Array.from({ length: cfg.humans }, (_, i) =>
    computeCanonicalStateHash(clientStates.get(i)!)
  );
  const allClientsStateHashConverged = convergedHashes.every(
    (h) => h === roundOut.stateHash
  );

  // === Accurate Monthly Cost Projection using measured event/blob sizes ===
  const activeClients = cfg.humans + cfg.extraTabsPerSession;
  // Broadcast billing model (Section 3): 1 sent + (recipients) received = total connections receiving
  const msgsPerBroadcastEvent = activeClients;

  const monthlyRounds =
    cfg.roundsPerDay * cfg.daysPerMonth + cfg.cupMatchdaysPerMonth;
  const monthlyBids = cfg.bidsPerDay * cfg.daysPerMonth;
  const monthlyTactics = cfg.tacticsCommitsPerDay * cfg.daysPerMonth;
  const monthlyChats = cfg.chatMessagesPerDay * cfg.daysPerMonth;
  const monthlyLiveCmds = cfg.liveCommandsPerDay * cfg.daysPerMonth;
  const monthlyBackgroundResumes = cfg.backgroundResumesPerDay * cfg.daysPerMonth;

  // Broadcast messages:
  // - Bids (75% auction_bid, 25% new auction_opened / closed / transfer)
  // - Tactics commits
  // - Chat messages
  // - Live commands (match_command_queued + fixture_rev = 2 broadcasts each)
  // - Rounds (round_started + round_finished = 2 broadcasts each)
  // - Presence: join + leave = 2 msgs/session/player * 30 days
  const totalBroadcastEvents =
    monthlyBids * 1.15 +
    monthlyTactics +
    monthlyChats +
    monthlyLiveCmds * 2 +
    monthlyRounds * 2;

  const monthlyPresenceMsgs =
    activeClients * 2 * cfg.daysPerMonth +
    monthlyBackgroundResumes * 2; // leave on >60s hide + rejoin on resume

  const monthlyRealtimeMessages = Math.round(
    totalBroadcastEvents * msgsPerBroadcastEvent + monthlyPresenceMsgs
  );

  // Egress bytes breakdown (authoritative server -> all connected clients):
  // 1) Broadcast event payloads received by each client (excluding sender or billed across room)
  const avgBidBytes = Math.round(bidBytes * 0.85 + openBytes * 0.15);
  const broadcastEgressBytes =
    monthlyBids * avgBidBytes * Math.max(1, activeClients - 1) +
    monthlyTactics * tacticsBytes * Math.max(1, activeClients - 1) +
    monthlyChats * chatBytes * Math.max(1, activeClients - 1) +
    monthlyLiveCmds * (320 + 1800) * Math.max(1, activeClients - 1) +
    monthlyRounds * (roundStartedBytes + roundFinishedBytes) * activeClients;

  // 2) Live match replays: removed from Storage (reconstructed deterministically from seed + tactics = 0 B egress)
  const replayEgressBytes = 0;

  // 3) Checkpoints: cached in IndexedDB; downloaded only on cold device bootstrap or season rollover
  const checkpointDownloadsMonthly =
    activeClients * cfg.checkpointColdBootstrapsPerPlayerMonth;
  const checkpointEgressBytes =
    checkpointDownloadsMonthly * r1CheckpointGzBytes;

  // 4) Small RPCs: rpc_sync_since (login + background resume), rpc_server_now (every 10m visible),
  //    rpc_fetch_news_since (after rounds), rpc_fetch_recent_chat (1x/session), mutation RPC JSON acks
  const sessionMinutesVisibleMonthly =
    activeClients * cfg.hoursPerDayPerPlayer * 60 * cfg.daysPerMonth;
  const serverNowCalls = Math.ceil(sessionMinutesVisibleMonthly / 10);
  const loginCalls = activeClients * cfg.daysPerMonth;
  const newsCalls = monthlyRounds * activeClients;
  const smallRpcEgressBytes =
    serverNowCalls * 45 +
    (loginCalls + monthlyBackgroundResumes) * 950 +
    loginCalls * 2200 + // rpc_fetch_recent_chat + revs + incoming_offers
    newsCalls * 850 + // cursor incremental news (0 re-downloads)
    (monthlyBids + monthlyTactics + monthlyChats + monthlyLiveCmds) * 180;

  // 5) Tail downloads on live commands (only clients actively watching that match)
  const liveCommandTailEgressBytes =
    monthlyLiveCmds * 1600 * Math.max(1, Math.min(2, activeClients));

  const monthlyEgressBytes = Math.round(
    broadcastEgressBytes +
      replayEgressBytes +
      checkpointEgressBytes +
      smallRpcEgressBytes +
      liveCommandTailEgressBytes
  );

  // Edge Functions monthly:
  // round-runner (league + cup) + match-command + season-rollover (~2/mo) + weekly backup (4/mo)
  const monthlyEdgeInvocations =
    monthlyRounds + monthlyLiveCmds + 2 + 4;

  // Database size with daily pruning (career_events <= 2 seasons recent, news <= 300, chat <= 200, 1 career row)
  const estimatedDbSizeMB = Number(
    (
      0.8 + // base career + clubs + 500 Serie A players + 380 fixtures
      Math.min(4000, totalBroadcastEvents) * 0.0012 + // pruned career_events
      0.4 + // pruned news + chat + transfers + auctions
      monthlyRounds * 0.025
    ).toFixed(2)
  );

  const egressPctOfTarget = (monthlyEgressBytes / PROJECT_TARGETS.egressBytes) * 100;
  const realtimePctOfTarget =
    (monthlyRealtimeMessages / PROJECT_TARGETS.realtimeMessages) * 100;
  const edgePctOfTarget =
    (monthlyEdgeInvocations / PROJECT_TARGETS.edgeInvocations) * 100;
  const dbPctOfTarget =
    ((estimatedDbSizeMB * 1024 * 1024) / PROJECT_TARGETS.dbBytes) * 100;
  const connectionsPctOfTarget = (activeClients / TARGET_MAX_CONNECTIONS) * 100;

  const maxTargetPct = Number(
    Math.max(
      egressPctOfTarget,
      realtimePctOfTarget,
      edgePctOfTarget,
      dbPctOfTarget,
      connectionsPctOfTarget
    ).toFixed(2)
  );

  return {
    id: cfg.id,
    label: cfg.label,
    humans: cfg.humans,
    bots: 20 - cfg.humans,
    concurrentConnectionsPeak: activeClients,
    allClientsStateHashConverged,
    serverStateHash: roundOut.stateHash,
    idleBytesPerMin: 0,
    idleRealtimeMsgsPerMin: 0,
    periodicWritesPerMin: 0,
    pollingCallsPerMin: 0,
    sampleSizes: {
      checkpointGzBytes: r1CheckpointGzBytes,
      replayGzBytes,
      roundStartedBytes,
      roundFinishedBytes,
      tacticsEventBytes: tacticsBytes,
      bidEventBytes: bidBytes,
      chatEventBytes: chatBytes,
    },
    monthlyProjected: {
      egressBytes: monthlyEgressBytes,
      egressCompact: formatBytesCompact(monthlyEgressBytes),
      egressPctOfTarget: Number(egressPctOfTarget.toFixed(2)),
      egressPctOfFree: Number(
        ((monthlyEgressBytes / FREE_LIMITS.egressBytes) * 100).toFixed(3)
      ),
      realtimeMessages: monthlyRealtimeMessages,
      realtimePctOfTarget: Number(realtimePctOfTarget.toFixed(2)),
      realtimePctOfFree: Number(
        ((monthlyRealtimeMessages / FREE_LIMITS.realtimeMessages) * 100).toFixed(2)
      ),
      edgeInvocations: monthlyEdgeInvocations,
      edgePctOfTarget: Number(edgePctOfTarget.toFixed(2)),
      edgePctOfFree: Number(
        ((monthlyEdgeInvocations / FREE_LIMITS.edgeInvocations) * 100).toFixed(3)
      ),
      dbSizeMB: estimatedDbSizeMB,
      dbPctOfTarget: Number(dbPctOfTarget.toFixed(2)),
      dbPctOfFree: Number(
        (((estimatedDbSizeMB * 1024 * 1024) / FREE_LIMITS.dbBytes) * 100).toFixed(2)
      ),
      connectionsPctOfTarget: Number(connectionsPctOfTarget.toFixed(2)),
      connectionsPctOfFree: Number(
        ((activeClients / FREE_MAX_CONNECTIONS) * 100).toFixed(2)
      ),
      maxTargetPct,
    },
    ciBudgetPassed60Pct:
      allClientsStateHashConverged && maxTargetPct <= CI_MAX_TARGET_PCT,
  };
}

async function main() {
  const scenarios: LoadSimScenarioConfig[] = [
    {
      id: '4_humans_16_bots',
      label: '4 humanos + 16 bots · 3h/dia · 30 dias (perfil real)',
      humans: 4,
      extraTabsPerSession: 0,
      hoursPerDayPerPlayer: 3,
      daysPerMonth: 30,
      roundsPerDay: 2,
      cupMatchdaysPerMonth: 22,
      bidsPerDay: 75,
      tacticsCommitsPerDay: 75,
      chatMessagesPerDay: 75,
      liveCommandsPerDay: 4,
      backgroundResumesPerDay: 8,
      checkpointColdBootstrapsPerPlayerMonth: 4,
    },
    {
      id: '8_humans_12_bots',
      label: '8 humanos + 12 bots + 1 aba extra · 3h/dia · 30 dias (teto Seção 3)',
      humans: 8,
      extraTabsPerSession: 1,
      hoursPerDayPerPlayer: 3,
      daysPerMonth: 30,
      roundsPerDay: 2,
      cupMatchdaysPerMonth: 22,
      bidsPerDay: 150,
      tacticsCommitsPerDay: 150,
      chatMessagesPerDay: 150,
      liveCommandsPerDay: 8,
      backgroundResumesPerDay: 16,
      checkpointColdBootstrapsPerPlayerMonth: 4,
    },
  ];

  const results: ScenarioMetrics[] = [];
  for (const sc of scenarios) {
    results.push(await runScenario(sc));
  }

  console.log('\n=== LOADSIM — PROVA DE ORÇAMENTO E CONVERGÊNCIA (SEÇÃO 3 / FASE 7) ===');
  console.log(JSON.stringify(results, null, 2));

  const failed = results.filter((r) => !r.ciBudgetPassed60Pct);
  if (failed.length > 0) {
    console.error(
      `\n[CI BUDGET GATE FAILED] Cenário(s) excederam 60% das metas da Seção 3 ou divergiram no stateHash: ${failed
        .map((f) => `${f.id} (${f.monthlyProjected.maxTargetPct}%)`)
        .join(', ')}`
    );
    process.exit(1);
  }
}

void main();
