import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import zlib from 'node:zlib';
import { createInitialClubs } from '../src/data/clubs2026';
import { generateMarketPool } from '../src/data/marketGenerator';
import { generateAllSquads } from '../src/data/squadGenerator';
import {
  computeCanonicalStateHash,
  decodeAuthoritativeCheckpoint,
  encodeAuthoritativeCheckpoint,
  simulateAuthoritativeRound,
} from '../src/engine/authoritative/index';
import { createSeasonCupsState } from '../src/engine/continentalCups';
import { generateBrasileiraoSchedule } from '../src/engine/schedule';
import { CareerConfig, CareerState, Club, LobbyParticipant } from '../src/types/domain';
import { FREE_LIMITS, PROJECT_TARGETS, formatBytesCompact } from '../src/online/usageMeter';

const BASE_NOW = 1_780_000_000_000;
const HUMAN_CLUB_IDS = ['flamengo', 'palmeiras', 'botafogo', 'corinthians'];

function createState4Humans(): CareerState {
  const config: CareerConfig = {
    id: 'br26_phase3_measure',
    nome: 'Liga Amigos 2026 (4 Humanos)',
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
    linkConvite: 'https://brasileirao2026.app/?sala=br26_phase3_measure',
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

function measureCheckpoint(state: CareerState) {
  const env = encodeAuthoritativeCheckpoint(state);
  const json = JSON.stringify(env);
  const gz = zlib.gzipSync(Buffer.from(json), { level: 9 });
  const decoded = decodeAuthoritativeCheckpoint(
    JSON.parse(zlib.gunzipSync(gz).toString('utf8'))
  );
  const sameHash =
    computeCanonicalStateHash(decoded) === computeCanonicalStateHash(state);
  return { rawBytes: Buffer.byteLength(json, 'utf8'), gzBytes: gz.length, sameHash };
}

const bundlePath = resolve(process.cwd(), 'supabase/functions/_shared/engine.bundle.js');
const bundleRaw = readFileSync(bundlePath);
const bundleGz = zlib.gzipSync(bundleRaw, { level: 9 });

let state = createState4Humans();
const r0 = measureCheckpoint(state);

let stepNow = BASE_NOW + 24 * 3600_000;
let r1Stats = { startPayloadB: 0, finishPayloadB: 0, sampleReplayGzB: 0 };
let r19 = r0;
while (state.rodadaAtual < 38) {
  stepNow += 12 * 3600_000;
  const out = simulateAuthoritativeRound(state, { nowMs: stepNow });
  if (out.mode === 'league' && out.round === 1) {
    const firstReplay = Object.values(out.fixtureReplays)[0];
    r1Stats = {
      startPayloadB: Buffer.byteLength(JSON.stringify(out.roundStartedPayload), 'utf8'),
      finishPayloadB: Buffer.byteLength(JSON.stringify(out.roundFinishedPayload), 'utf8'),
      sampleReplayGzB: zlib.gzipSync(Buffer.from(JSON.stringify(firstReplay)), { level: 9 }).length,
    };
  }
  state = out.settledState;
  if (out.mode === 'league' && state.rodadaAtual === 19) {
    r19 = measureCheckpoint(state);
  }
}
const r38 = measureCheckpoint(state);

// Monthly Edge Function invocations for 4 humans + 16 bots (30 days, 2 rounds/day)
const monthlyRoundRunner = 60 + 22; // ~60 Brasileirão rounds + ~22 cup matchdays
const monthlyMatchCmd = 120; // ~4 live tactic/sub commands per day
const monthlySeasonRollover = 2;
const monthlyWeeklyBackup = 4;
const totalEdgeMonthly =
  monthlyRoundRunner + monthlyMatchCmd + monthlySeasonRollover + monthlyWeeklyBackup;

console.log('\n============================================================');
console.log('FASE 3 — MÉTRICAS DO SERVIDOR AUTORITATIVO (4 HUMANOS + 16 BOTS)');
console.log('============================================================');
console.log(
  `engine.bundle.js        : raw=${formatBytesCompact(bundleRaw.length)}, gz=${formatBytesCompact(bundleGz.length)}`
);
console.log(
  `Checkpoint R0           : raw=${formatBytesCompact(r0.rawBytes)}, gz=${formatBytesCompact(r0.gzBytes)}, hashMatch=${r0.sameHash} (baseline era 58.2 KB)`
);
console.log(
  `Checkpoint R19          : raw=${formatBytesCompact(r19.rawBytes)}, gz=${formatBytesCompact(r19.gzBytes)}, hashMatch=${r19.sameHash} (baseline era 691.3 KB)`
);
console.log(
  `Checkpoint R38          : raw=${formatBytesCompact(r38.rawBytes)}, gz=${formatBytesCompact(r38.gzBytes)}, hashMatch=${r38.sameHash} (baseline era 1,068.0 KB)`
);
console.log(
  `round_started payload   : ${r1Stats.startPayloadB} B (limite <= 4,096 B)`
);
console.log(
  `round_finished payload  : ${r1Stats.finishPayloadB} B (limite <= 4,096 B)`
);
console.log(
  `Replay partida (.json.gz): ${formatBytesCompact(r1Stats.sampleReplayGzB)}`
);
console.log(
  `Edge Functions/mês est. : ${totalEdgeMonthly} invocações (${((totalEdgeMonthly / PROJECT_TARGETS.edgeInvocations) * 100).toFixed(2)}% da meta ${PROJECT_TARGETS.edgeInvocations.toLocaleString('en-US')}; ${((totalEdgeMonthly / FREE_LIMITS.edgeInvocations) * 100).toFixed(3)}% do Free 500k)`
);
console.log('============================================================\n');
