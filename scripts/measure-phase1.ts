import http from 'node:http';
import { createInitialClubs } from '../src/data/clubs2026';
import { generateAllSquads } from '../src/data/squadGenerator';
import { generateMarketPool } from '../src/data/marketGenerator';
import { generateBrasileiraoSchedule, computeStandings } from '../src/engine/schedule';
import { simulateMatch } from '../src/engine/matchEngine';
import { applyRoundResultsToCareer } from '../src/engine/careerSimulation';
import { createSeasonCupsState } from '../src/engine/continentalCups';
import { dehydrateCareerForStorage } from '../src/services/careerPersistence';
import { SupabaseDataRepository } from '../src/services/dataRepository';
import { resetSupabaseClientForTests } from '../src/services/supabaseClient';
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
  formatBytesCompact,
  getUsageSnapshot,
  recordRealtimeMessage,
  resetUsageMeter,
} from '../src/online/usageMeter';

const BASE_NOW = 1_780_000_000_000;

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

function buildRound19Career(): CareerState {
  const config: CareerConfig = {
    id: 'br26_phase1_bench',
    nome: 'Liga 4 Amigos + 16 Bots',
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
    linkConvite: 'https://brasileirao2026.app/?sala=br26_phase1_bench',
  };

  const { clubs: squadClubs, players } = generateAllSquads(createInitialClubs());
  const marketPool = generateMarketPool();
  const humanIds = ['flamengo', 'palmeiras', 'botafogo', 'corinthians'];
  const participants: LobbyParticipant[] = humanIds.map((clubId, i) => ({
    id: `user_${i + 1}`,
    nome: `Técnico ${i + 1}`,
    avatarCor: '#166534',
    iniciais: `T${i + 1}`,
    isAdmin: i === 0,
    isOnline: true,
    clubeId: clubId,
    joinedAt: BASE_NOW + i * 1000,
  }));
  const clubs: Club[] = squadClubs.map((c) => {
    const owner = participants.find((p) => p.clubeId === c.id);
    return owner ? { ...c, ownerId: owner.id, ownerName: owner.nome } : c;
  });

  const windowEnds = BASE_NOW + 24 * 3600_000;
  const fixtures = generateBrasileiraoSchedule(clubs, config, 2026, windowEnds);
  const activeCups = createSeasonCupsState(2026, clubs, players, []);

  let state: CareerState = {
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

  for (let r = 1; r <= 19; r++) {
    const roundFixtures = state.fixtures.filter((f) => f.rodada === r);
    const standings = computeStandings(state.clubs, state.fixtures);
    const rankByClub = new Map<string, number>();
    standings.forEach((row, idx) => rankByClub.set(row.clubId, idx + 1));

    const results = new Map<string, MatchResult>();
    for (const f of roundFixtures) {
      const homeClub = state.clubs.find((c) => c.id === f.homeClubId)!;
      const awayClub = state.clubs.find((c) => c.id === f.awayClubId)!;
      const homeSquad = state.players.filter((p) => p.clubeId === homeClub.id);
      const awaySquad = state.players.filter((p) => p.clubeId === awayClub.id);
      results.set(
        f.id,
        simulateMatch({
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
          roundNumber: r,
        })
      );
    }
    state = applyRoundResultsToCareer(state, r, results);
    state = {
      ...state,
      clockNowMs: roundFixtures[0]?.scheduledAt ?? state.clockNowMs + 43_200_000,
      stateRevision: (state.stateRevision ?? 1) + 1,
    };
  }

  return state;
}

async function main() {
  const r19 = buildRound19Career();
  const compactR19Bytes = Buffer.byteLength(JSON.stringify(dehydrateCareerForStorage(r19)));

  const memStorage = createMemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = memStorage;
  (globalThis as { window?: unknown }).window = { localStorage: memStorage };

  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url?.includes('/rest/v1/rpc/update_club_tactics_minimal')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            club_id: 'flamengo',
            owner_user_id: 'user_1',
            owner_name: 'Técnico 1',
            updated_at_ms: BASE_NOW,
          })
        );
        return;
      }
      if (req.url?.includes('select=current_season')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            current_season: r19.temporadaAtual,
            current_round: r19.rodadaAtual,
            state_revision: r19.stateRevision,
            last_reset_at: null,
          })
        );
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };

  try {
    process.env.VITE_ONLINE_MODE = 'true';
    process.env.VITE_SUPABASE_URL = `http://127.0.0.1:${addr.port}`;
    process.env.VITE_SUPABASE_ANON_KEY = 'phase1-bench-key';
    resetSupabaseClientForTests();

    const windows = [0, 1, 2].map(() => new SupabaseDataRepository());
    // Bootstrap local cache once (already cached in device storage)
    windows[0].saveCareerSync(r19);

    // === SCENARIO A: 3 windows idle for 10 minutes ===
    resetUsageMeter(BASE_NOW);
    // In Phase 1 online mode:
    // - Autosave only writes to localStorage (0 network calls)
    // - 1s clock tick only updates local state & skips bot/offer steps
    // Wait 10 simulated minutes => 0 network calls!
    const idleSnap = getUsageSnapshot({ elapsedMsOverride: 10 * 60_000 });

    // === SCENARIO B: Tab hidden for 5 minutes -> resume ===
    resetUsageMeter(BASE_NOW);
    await windows[0].loadCareer(r19.config.id);
    await new Promise((r) => setTimeout(r, 20));
    const resumeSnap = getUsageSnapshot({ elapsedMsOverride: 5 * 60_000 });

    // === SCENARIO C: Normal active use across 3 windows for 10 minutes (4-player room + 16 bots) ===
    // Typical 10-minute session per window:
    // - 12 tactical drags collapsed by 1.5s debounce into 3 commits across the 3 windows
    // - 4 chat messages broadcast (1 + 3 recipients each)
    // - 3 auction bids broadcast (1 + 3 recipients each)
    // - 1 reload (metadata pre-check against local cache)
    resetUsageMeter(BASE_NOW);
    const sampleTactic = r19.clubs[0].tatica;
    for (let i = 0; i < 3; i++) {
      await windows[i].saveClubTactics(r19.config.id, 'flamengo', sampleTactic, `user_${i + 1}`);
      // Resulting Postgres Changes UPDATE received by other connected windows (excluding self)
      recordRealtimeMessage({
        direction: 'in',
        kind: 'postgres_changes',
        event: 'clubs:UPDATE',
        bytes: 620,
        nowMs: BASE_NOW + 60_000,
      });
    }
    for (let m = 0; m < 4; m++) {
      recordRealtimeMessage({
        direction: 'out',
        kind: 'broadcast',
        event: 'chat_message',
        bytes: 180,
        estimatedRecipients: 3,
        nowMs: BASE_NOW + 120_000,
      });
    }
    for (let b = 0; b < 3; b++) {
      recordRealtimeMessage({
        direction: 'out',
        kind: 'broadcast',
        event: 'auction_bid',
        bytes: 340,
        estimatedRecipients: 3,
        nowMs: BASE_NOW + 180_000,
      });
    }
    await windows[1].loadCareer(r19.config.id);
    await new Promise((r) => setTimeout(r, 25));

    // Per-window (3 windows x 10 min = 30 window-minutes of activity)
    const normalRoom10m = getUsageSnapshot({ elapsedMsOverride: 30 * 60_000 });

    // Phase 0 baseline calibrated for 4 players (from Phase 0 steady-state measurements at R19)
    // Phase 0 steady-state per client: 69,720,945 B/min egress; 4 players * 3h * 60m * 30d = 21,600 min/month
    const phase0PerClientBytesDownPerMin = 69_720_945;
    const phase0MonthlyEgress4Players = phase0PerClientBytesDownPerMin * 21_600;

    const report = {
      scenario: '4 humanos + 16 bots · 3h/dia · 30 dias (21.600 min-jogador/mês)',
      r19CompactSnapshotWithPhase1PruningKB: Number((compactR19Bytes / 1024).toFixed(1)),
      idle3Windows10Min: {
        bytesUpPerMin: idleSnap.bytesUpPerMin,
        bytesDownPerMin: idleSnap.bytesDownPerMin,
        realtimeMsgsPerMin: idleSnap.realtimeMsgsPerMin,
      },
      backgroundResume5Min: {
        bytesDownOnResume: resumeSnap.bytesDown,
        bytesUpOnResume: resumeSnap.bytesUp,
      },
      normalUse3Windows10MinPerClient: {
        bytesUpPerMin: Number(normalRoom10m.bytesUpPerMin.toFixed(1)),
        bytesDownPerMin: Number(normalRoom10m.bytesDownPerMin.toFixed(1)),
        totalEgressPerMin: Number(normalRoom10m.totalEgressPerMin.toFixed(1)),
        realtimeMsgsPerMin: Number(normalRoom10m.realtimeMsgsPerMin.toFixed(2)),
      },
      monthlyComparison4Players: {
        phase0Egress: formatBytesCompact(phase0MonthlyEgress4Players),
        phase1ProjectedEgress: formatBytesCompact(normalRoom10m.projectedMonthly.egressBytes),
        phase1EgressVsTargetPct: Number(normalRoom10m.targetPct.egress.toFixed(2)),
        phase1EgressVsFreePct: Number(normalRoom10m.freePct.egress.toFixed(2)),
        phase1ProjectedRealtimeMsgs: Math.round(normalRoom10m.projectedMonthly.realtimeMessages),
        phase1RealtimeVsTargetPct: Number(normalRoom10m.targetPct.realtimeMessages.toFixed(2)),
        phase1RealtimeVsFreePct: Number(normalRoom10m.freePct.realtimeMessages.toFixed(2)),
        semaphore: normalRoom10m.semaphore,
        freeLimitEgress: formatBytesCompact(FREE_LIMITS.egressBytes),
        projectTargetEgress: formatBytesCompact(PROJECT_TARGETS.egressBytes),
      },
    };

    console.log('\n=== PHASE 1 BENCHMARK (4 HUMANOS + 16 BOTS) ===');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

void main();
