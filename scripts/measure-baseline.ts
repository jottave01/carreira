import zlib from 'node:zlib';
import { createInitialClubs } from '../src/data/clubs2026';
import { generateAllSquads } from '../src/data/squadGenerator';
import { generateMarketPool } from '../src/data/marketGenerator';
import { generateBrasileiraoSchedule, computeStandings } from '../src/engine/schedule';
import { simulateMatch } from '../src/engine/matchEngine';
import { applyRoundResultsToCareer } from '../src/engine/careerSimulation';
import { runIntelligentBotTransferStep } from '../src/engine/transferNegotiation';
import { createSeasonCupsState } from '../src/engine/continentalCups';
import { dehydrateCareerForStorage } from '../src/services/careerPersistence';
import {
  CareerConfig,
  CareerState,
  Club,
  LobbyParticipant,
  MatchResult,
} from '../src/types/domain';
import {
  FREE_LIMITS,
  PROJECT_TARGETS,
  createMeteredFetch,
  formatBytesCompact,
  getUsageSnapshot,
  recordRealtimeMessage,
  resetUsageMeter,
} from '../src/online/usageMeter';

const BASE_NOW = 1_780_000_000_000;

function buildConfig(): CareerConfig {
  return {
    id: 'br26_baseline',
    nome: 'Liga Amigos 2026',
    numHumanos: 8,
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
    linkConvite: 'https://brasileirao2026.app/?sala=br26_baseline',
  };
}

function createInitialBaselineState(): CareerState {
  const config = buildConfig();
  const baseClubs = createInitialClubs();
  const { clubs: squadClubs, players } = generateAllSquads(baseClubs);
  const marketPool = generateMarketPool();

  const humanClubIds = [
    'flamengo',
    'palmeiras',
    'botafogo',
    'corinthians',
    'atletico-mg',
    'sao-paulo',
    'bahia',
    'internacional',
  ];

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
  const fixtures = generateBrasileiraoSchedule(clubs, config, 2026, windowEnds);
  const activeCups = createSeasonCupsState(2026, clubs, players, []);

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
    fixtures,
    liveCupFixtures: [],
    activeCups,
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

function simulateSingleRound(state: CareerState, roundNum: number): CareerState {
  const roundFixtures = state.fixtures.filter((f) => f.rodada === roundNum);
  const standings = computeStandings(state.clubs, state.fixtures);
  const rankByClub = new Map<string, number>();
  standings.forEach((r, idx) => rankByClub.set(r.clubId, idx + 1));

  const results = new Map<string, MatchResult>();
  for (const f of roundFixtures) {
    const homeClub = state.clubs.find((c) => c.id === f.homeClubId)!;
    const awayClub = state.clubs.find((c) => c.id === f.awayClubId)!;
    const homeSquad = state.players.filter((p) => p.clubeId === homeClub.id);
    const awaySquad = state.players.filter((p) => p.clubeId === awayClub.id);
    const res = simulateMatch({
      fixtureId: f.id,
      seed: f.seed,
      homeClub,
      awayClub,
      homeSquad,
      awaySquad,
      config: state.config,
      commands: [],
      homeRank: rankByClub.get(homeClub.id) ?? 10,
      awayRank: rankByClub.get(awayClub.id) ?? 10,
      roundNumber: roundNum,
    });
    results.set(f.id, res);
  }

  let next = applyRoundResultsToCareer(state, roundNum, results);
  next = {
    ...next,
    clockNowMs: roundFixtures[0]?.scheduledAt ?? state.clockNowMs + 43_200_000,
    stateRevision: (next.stateRevision ?? 1) + 1,
  };
  if (roundNum <= 4 || (roundNum >= 18 && roundNum <= 22)) {
    next = runIntelligentBotTransferStep(next, {
      maxOpenAuctions: 2,
      maxBids: 2,
      maxConcurrentBotAuctions: 12,
      seedOffset: roundNum * 17,
    });
  }
  return next;
}

interface SizeCheckpoint {
  round: number;
  rawJsonBytes: number;
  compactSnapshotBytes: number;
  gzipSnapshotBytes: number;
  fixturesCount: number;
  transfersCount: number;
  auctionsCount: number;
}

function measureCheckpoint(state: CareerState): SizeCheckpoint {
  const rawJson = JSON.stringify(state);
  const compact = dehydrateCareerForStorage(state);
  const compactJson = JSON.stringify(compact);
  const gz = zlib.gzipSync(compactJson);
  return {
    round: state.rodadaAtual,
    rawJsonBytes: Buffer.byteLength(rawJson),
    compactSnapshotBytes: Buffer.byteLength(compactJson),
    gzipSnapshotBytes: gz.byteLength,
    fixturesCount: state.fixtures.length,
    transfersCount: state.transfers.length,
    auctionsCount: state.auctions.length,
  };
}

async function main() {
  const checkpoints: SizeCheckpoint[] = [];
  let state = createInitialBaselineState();
  checkpoints.push(measureCheckpoint(state));

  let stateR1: CareerState | null = null;
  let stateR19: CareerState | null = null;

  for (let r = 1; r <= 38; r++) {
    state = simulateSingleRound(state, r);
    if (r === 1) {
      stateR1 = state;
      checkpoints.push(measureCheckpoint(state));
    } else if (r === 19) {
      stateR19 = state;
      checkpoints.push(measureCheckpoint(state));
    } else if (r === 38) {
      checkpoints.push(measureCheckpoint(state));
    }
  }

  const r1SampleMatch = stateR1!.fixtures.find((f) => f.rodada === 1 && f.result)?.result!;
  const singleMatchFullJson = JSON.stringify(r1SampleMatch);
  const singleMatchFullBytes = Buffer.byteLength(singleMatchFullJson);
  const singleMatchGzipBytes = zlib.gzipSync(singleMatchFullJson).byteLength;

  // Compact scoreline [(min, gH, gA)]
  let gh = 0;
  let ga = 0;
  const scoreline: Array<[number, number, number]> = [];
  for (const ev of r1SampleMatch.events) {
    if (ev.tipo === 'goal' || ev.tipo === 'penalty_goal') {
      if (ev.lado === 'home') gh += 1;
      else if (ev.lado === 'away') ga += 1;
      scoreline.push([ev.minuto, gh, ga]);
    }
  }
  const singleMatchScorelineBytes = Buffer.byteLength(JSON.stringify(scoreline));

  // Measure clubs + players + club_transfers payloads as fetched/sent by SupabaseDataRepository
  const r19 = stateR19!;
  const clubsSelectPayload = r19.clubs.map((c) => ({
    id: c.id,
    tactics_json: c.tatica,
    owner_user_id: c.ownerId,
    owner_name: c.ownerName,
  }));
  const clubsSelectBytes = Buffer.byteLength(JSON.stringify(clubsSelectPayload));

  const playersSelectPayload = r19.players.map((p) => ({
    id: p.id,
    club_id: p.clubeId,
    salary_brl: p.salarioMensal,
    contract_end: p.fimContrato,
  }));
  const playersSelectBytes = Buffer.byteLength(JSON.stringify(playersSelectPayload));

  const transferSource =
    r19.transfers.length >= 50
      ? r19.transfers.slice(0, 50)
      : Array.from({ length: 50 }, (_, idx) => {
          const p = r19.players[idx % r19.players.length];
          const dest = r19.clubs[idx % r19.clubs.length];
          return {
            id: `trf_sample_${idx + 1}`,
            playerId: p.id,
            playerName: p.nome,
            playerOverall: p.overall,
            posicao: p.posicao,
            origemClubId: null,
            origemNome: 'Mercado Internacional',
            destinoClubId: dest.id,
            destinoNome: dest.nomeCurto,
            valor: p.valorMercado,
            salarioMensal: p.salarioMensal,
            temporada: r19.temporadaAtual,
            rodada: Math.min(19, idx % 20),
            timestamp: BASE_NOW - idx * 60_000,
          };
        });

  const transferRowsPayload = transferSource.map((t) => ({
    career_id: r19.config.id,
    id: t.id,
    player_id: t.playerId,
    player_name: t.playerName,
    player_overall: t.playerOverall,
    position: t.posicao,
    origin_club_id: t.origemClubId ?? null,
    origin_club_name: t.origemNome,
    destination_club_id: t.destinoClubId,
    destination_club_name: t.destinoNome,
    fee_brl: t.valor,
    salary_brl: t.salarioMensal,
    season: t.temporada,
    round: t.rodada,
    transferred_at: new Date(t.timestamp || BASE_NOW).toISOString(),
  }));
  const transfersUpsert50RowsBytes = Buffer.byteLength(JSON.stringify(transferRowsPayload));

  // Simulate 1 minute of current runtime traffic per client (at Round 19) using createMeteredFetch + usageMeter
  resetUsageMeter(BASE_NOW);
  const compactR19 = dehydrateCareerForStorage(r19);
  const rpcSaveBodyStr = JSON.stringify({
    p_career_id: r19.config.id,
    p_name: r19.config.nome,
    p_phase: r19.phase,
    p_current_season: r19.temporadaAtual,
    p_current_round: r19.rodadaAtual,
    p_state_revision: r19.stateRevision,
    p_config_json: r19.config,
    p_state_snapshot_json: compactR19,
    p_clock_now_ms: r19.clockNowMs,
    p_clock_paused: r19.clockPaused,
    p_clock_speed: r19.clockSpeedMultiplier,
    p_last_reset_at: null,
  });
  const rpcSaveReturnStr = JSON.stringify({
    id: r19.config.id,
    name: r19.config.nome,
    state_snapshot_json: compactR19,
    state_revision: r19.stateRevision,
  });
  const transfersBodyStr = JSON.stringify(transferRowsPayload);

  const mockTransportFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/rpc/save_career_state_monotonic')) {
      return new Response(rpcSaveReturnStr, { status: 200 });
    }
    if (url.includes('/rest/v1/club_transfers')) {
      return new Response('', { status: 201 });
    }
    if (url.includes('/rest/v1/careers')) {
      return new Response(JSON.stringify([{ state_snapshot_json: compactR19, state_revision: r19.stateRevision }]), { status: 200 });
    }
    if (url.includes('/rest/v1/clubs')) {
      return new Response(JSON.stringify(clubsSelectPayload), { status: 200 });
    }
    if (url.includes('/rest/v1/players')) {
      return new Response(JSON.stringify(playersSelectPayload), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };

  const meteredFetch = createMeteredFetch(mockTransportFetch);

  // Measure 1x loadCareer (bootstrap on open/refresh)
  await meteredFetch('https://proj.supabase.co/rest/v1/careers?select=state_snapshot_json,state_revision&id=eq.br26_baseline');
  await meteredFetch('https://proj.supabase.co/rest/v1/clubs?select=id,tactics_json,owner_user_id,owner_name&career_id=eq.br26_baseline');
  await meteredFetch('https://proj.supabase.co/rest/v1/players?select=id,club_id,salary_brl,contract_end&career_id=eq.br26_baseline');
  await new Promise((r) => setTimeout(r, 15));
  const loadSnap = getUsageSnapshot({ elapsedMsOverride: 60_000 });
  const loadCareerDownloadBytes = loadSnap.bytesDown;

  // Now measure steady-state 1 minute (15 autosaves/min because CareerContext saves every 4s on 1s clock tick)
  resetUsageMeter(BASE_NOW);
  for (let i = 0; i < 15; i++) {
    await meteredFetch('https://proj.supabase.co/rest/v1/rpc/save_career_state_monotonic', {
      method: 'POST',
      body: rpcSaveBodyStr,
    });
    if (transferRowsPayload.length > 0) {
      await meteredFetch('https://proj.supabase.co/rest/v1/club_transfers', {
        method: 'POST',
        body: transfersBodyStr,
      });
    }
  }

  // Plus ~2.4 bot auction broadcasts/min (every 25s in 1s tick) from each client when window open
  const sampleAuctionBroadcastBytes = r19.auctions.length > 0
    ? Buffer.byteLength(JSON.stringify({ auctions: r19.auctions.slice(0, 1), updatedAt: BASE_NOW }))
    : 1200;
  for (let b = 0; b < 2; b++) {
    recordRealtimeMessage({
      direction: 'out',
      kind: 'broadcast',
      event: 'auction_bid',
      bytes: sampleAuctionBroadcastBytes,
      estimatedRecipients: 7,
      nowMs: BASE_NOW + 30_000,
    });
  }

  await new Promise((r) => setTimeout(r, 20));
  const steadySnap = getUsageSnapshot({ elapsedMsOverride: 60_000 });

  console.log('\n=== BASELINE SIZE MEASUREMENTS ===');
  console.table(
    checkpoints.map((cp) => ({
      Rodada: `R${cp.round}`,
      Raw_KB: (cp.rawJsonBytes / 1024).toFixed(1),
      CompactSnapshot_KB: (cp.compactSnapshotBytes / 1024).toFixed(1),
      GzipSnapshot_KB: (cp.gzipSnapshotBytes / 1024).toFixed(1),
      Transfers: cp.transfersCount,
      Auctions: cp.auctionsCount,
    }))
  );

  console.log('\n=== PAYLOAD BREAKDOWN (R1 / R19) ===');
  console.log(
    JSON.stringify(
      {
        singleMatchFullBytes,
        singleMatchGzipBytes,
        singleMatchScorelineBytes,
        clubsSelectBytes,
        playersSelectBytes,
        transfersUpsert50RowsBytes,
        loadCareerDownloadBytes,
        steadyPerMinute: {
          bytesUpPerMin: steadySnap.bytesUpPerMin,
          bytesDownPerMin: steadySnap.bytesDownPerMin,
          totalEgressPerMin: steadySnap.totalEgressPerMin,
          realtimeMsgsPerMin: steadySnap.realtimeMsgsPerMin,
        },
        projectedMonthly8p3h30d: {
          egressBytes: steadySnap.projectedMonthly.egressBytes,
          egressFormatted: formatBytesCompact(steadySnap.projectedMonthly.egressBytes),
          egressVsFreePct: Number(steadySnap.freePct.egress.toFixed(1)),
          egressVsTargetPct: Number(steadySnap.targetPct.egress.toFixed(1)),
          realtimeMessages: Math.round(steadySnap.projectedMonthly.realtimeMessages),
          realtimeVsFreePct: Number(steadySnap.freePct.realtimeMessages.toFixed(1)),
          realtimeVsTargetPct: Number(steadySnap.targetPct.realtimeMessages.toFixed(1)),
          freeEgressLimit: formatBytesCompact(FREE_LIMITS.egressBytes),
          targetEgressLimit: formatBytesCompact(PROJECT_TARGETS.egressBytes),
        },
      },
      null,
      2
    )
  );
}

void main();
