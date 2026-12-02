import { gzipJson, gunzipJson } from '../supabase/functions/_shared/gzip.ts';
import {
  computeCanonicalStateHash,
  createInitialClubs,
  createSeasonCupsState,
  decodeAuthoritativeCheckpoint,
  encodeAuthoritativeCheckpoint,
  generateAllSquads,
  generateBrasileiraoSchedule,
  generateMarketPool,
  recalculateMatchTail,
  simulateAuthoritativeRound,
} from '../supabase/functions/_shared/engine.bundle.js';

const BASE_NOW = 1_780_000_000_000;
const HUMAN_CLUB_IDS = ['flamengo', 'palmeiras', 'botafogo', 'corinthians'];

function buildGoldenSeedCareer() {
  const config = {
    id: 'br26_golden',
    nome: 'Liga Golden Phase 3',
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
    linkConvite: 'https://brasileirao2026.app/?sala=br26_golden',
  };

  const baseClubs = createInitialClubs();
  const { clubs: squadClubs, players } = generateAllSquads(baseClubs);
  const marketPool = generateMarketPool();

  const participants = HUMAN_CLUB_IDS.map((clubId, idx) => ({
    id: `user_${idx + 1}`,
    nome: `Tecnico ${idx + 1}`,
    avatarCor: '#166534',
    iniciais: `T${idx + 1}`,
    isAdmin: idx === 0,
    isOnline: true,
    clubeId: clubId,
    joinedAt: BASE_NOW + idx * 1000,
  }));

  const clubs = squadClubs.map((c: { id: string }) => {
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
    currentUserName: 'Tecnico 1',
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

const initialState = buildGoldenSeedCareer();
const round1Out = simulateAuthoritativeRound(initialState, {
  nowMs: BASE_NOW + 25 * 3600_000,
});

const firstFixtureId = round1Out.roundFinishedPayload.results[0].id as string;
const replays = round1Out.fixtureReplays as Record<string, unknown>;
const firstResult = replays[firstFixtureId];

const tailCommand = {
  minuto: 60,
  lado: 'home',
  tipo: 'tactic',
  novaPostura: 'Atacar',
  source: 'human',
};

const tailOut = recalculateMatchTail(initialState, {
  fixtureId: firstFixtureId,
  command: tailCommand,
  existingCommands: [],
  currentResult: firstResult,
  rev: 1,
});

const env = encodeAuthoritativeCheckpoint(round1Out.settledState);
const gz = await gzipJson(env);
const decodedEnv = await gunzipJson(gz);
const decodedState = decodeAuthoritativeCheckpoint(decodedEnv);
const roundtripHash = computeCanonicalStateHash(decodedState);

console.log(
  JSON.stringify({
    stateHash: round1Out.stateHash,
    roundtripHash,
    checkpointBytesGz: gz.byteLength,
    round1Scores: round1Out.roundFinishedPayload.results.map((r: {
      id: string;
      hg: number;
      ag: number;
    }) => `${r.id}:${r.hg}-${r.ag}`),
    firstScoreline: round1Out.roundStartedPayload.fixtures[0].scoreline,
    tailGoals: `${tailOut.updatedResult.homeGoals}-${tailOut.updatedResult.awayGoals}`,
    tailEventsCount: tailOut.tailEvents.length,
    tailScoreline: tailOut.scoreline,
  })
);
