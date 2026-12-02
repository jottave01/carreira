import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInitialClubs } from '../data/clubs2026';
import { SERIE_B_CLUBS } from '../data/serieBClubs';
import { generateAllSquads, recalculatePlayerValue } from '../data/squadGenerator';
import { generateMarketPool } from '../data/marketGenerator';
import { resolveClubLogoSlug } from '../data/clubLogos';
import { getPlayerRarity, hexToLuminance, resolveClubThemePalette } from '../design/tokens';
import {
  generateBrasileiraoSchedule,
  ensureBalancedBrasileiraoFixtures,
  computeStandings,
  formatScheduledTimeBRT,
  formatClockShortBRT,
  formatDateTimeBRT,
  formatTimeBRT,
} from './schedule';
import { simulateMatch, MATCH_ENGINE_VERSION } from './matchEngine';
import { runCalibrationSimulation } from './calibration';
import { FORMATIONS, GAME_MODEL_LIST, LIVE_POSTURE_LIST, computeTacticalFit, getEffectiveOverallInSlot } from './formations';
import { computeLiveMatchStats, getLiveEventDurationMs } from './liveStats';
import {
  classifyPlaySubType,
  computeLiveBotVisualTactics,
  createInitialPitchState,
  getBroadcastPhaseLabel,
  stepPitchSimulation,
} from './matchPitchEngine';
import { buildClubFinanceTimeline } from './clubFinances';
import {
  BRASILEIRAO_PLACEMENT_PRIZES,
  COPA_DO_BRASIL_PRIZES,
  LIBERTADORES_PRIZES,
  SUL_AMERICANA_PRIZES,
  settleBrasileiraoPlacementPrizeForClub,
  settleCupPrizesAndTrophies,
} from './prizeEconomy';
import {
  computeAwayMatchLogisticsCost,
  computeAwayTvQuota,
  computeClubMonthlyWageCap,
  computeHomeStadiumMaintenanceCost,
  computeMatchGateRevenue,
  computeMonthlyFacilitiesUpkeepCost,
} from './matchEconomy';
import {
  advanceToNextSeason,
  applyRoundResultsToCareer,
  computeSeasonPlayerProgression,
  evolveMarketPoolForNextSeason,
  shouldPlayerRetire,
} from './careerSimulation';
import {
  MAX_VISIBLE_NOTIFICATIONS,
  buildComprehensiveClubNewsFeed,
  buildLeagueNewsFeed,
  buildMarketWindowSummaryNotification,
  buildPostRoundClubNotifications,
  filterClubTransferHistory,
  getClubNotifications,
  mergeAndPruneNotifications,
} from './notifications';
import { createRng } from './rng';
import {
  FOREIGN_BUYER_CLUBS,
  MAX_PENDING_INCOMING_OFFERS_PER_CLUB,
  NATURAL_OFFER_MAX_INTERVAL_MS,
  NATURAL_OFFER_MIN_INTERVAL_MS,
  advanceNaturalIncomingOffers,
  analyzeBotClubSquadNeeds,
  computeNextIncomingOfferAtMs,
  evaluateClubSportingMoment,
  evaluateIncomingOfferCounterOffer,
  evaluateTransferProposal,
  generateSingleNaturalIncomingOffer,
  getEligibleForeignBuyersForPlayer,
  mergeSynchronizedAuctions,
  recomputeReservedCashFromAuctions,
  resolveAuctionWinnerSmart,
  runIntelligentBotTransferStep,
} from './transferNegotiation';
import {
  SEASON_GOAL_BONUS_BY_RANK,
  buildFreshSeasonObjectives,
  computeCupGoalRealChancePct,
  computeEndOfSeasonGoalBonus,
  computeLeagueGoalRealChancePct,
  computeNextSeasonQualifications,
  evaluateClubBoardState,
  formatClubFormalShortName,
  getClubInspectionSnapshot,
  resolveLiveClubObjectives,
} from './boardExpectations';
import {
  COPA_DO_BRASIL_2026_NATIONAL_POOL,
  LIBERTADORES_2026_FOREIGN_CLUBS,
  SUL_AMERICANA_2026_FOREIGN_CLUBS,
  advanceSeasonCupsForRound,
  applyLiveCupFixturesToSeasonCups,
  buildPendingCupLiveFixturesForRound,
  computeClubEffectiveOverall,
  computeTournamentStatsLeaders,
  createSeasonCupsState,
  getBrasileiraoTopFavorites,
  getClubLiveTournamentSummary,
  getKnockoutTieLegMatchDisplay,
  getOrBuildSeasonCups,
  getTournamentCompleteBracket,
  getTournamentTopFavorites,
  normalizeSeasonCupsState,
  resolveAnyClubAndSquadForLiveMatch,
} from './continentalCups';
import {
  buildFullSeasonCalendar,
  buildMarketAuctionWindowSchedule,
  getClubUpcomingMatchesByCompetition,
  isMarketAuctionWindowOpen,
} from './seasonCalendar';
import { choosePreMatchBotTactics, getBotDifficultyProfile } from '../services/aiTacticsService';
import {
  chooseFresherCareerState,
  dehydrateCareerForStorage,
  reconcileCareerIntegrity,
  rehydrateCareerFromStorage,
} from '../services/careerPersistence';
import { MultiplayerRoomStore, sanitizeTacticsPatch } from '../../server/roomStore';
import { resolveNationFlagCode } from '../components/ui/NationFlag';
import {
  CareerConfig,
  CareerState,
  KnockoutTie,
  MatchCommand,
  StandingRow,
  TransferAuction,
} from '../types/domain';

const TEST_CONFIG: CareerConfig = {
  id: 'test-career-2026',
  nome: 'Liga Teste 2026',
  numHumanos: 4,
  temporadas: 3,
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
  nivelBots: 75,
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
  criadoEm: 1780000000000,
  linkConvite: 'https://brasileirao2026.app/sala/test',
};

test('20 clubes com 25 a 30 jogadores cada são gerados corretamente', () => {
  const initialClubs = createInitialClubs();
  assert.equal(initialClubs.length, 20);
  const { clubs, players } = generateAllSquads(initialClubs);
  assert.equal(clubs.length, 20);
  for (const c of clubs) {
    const squadCount = players.filter((p) => p.clubeId === c.id).length;
    assert.ok(squadCount >= 25 && squadCount <= 30, `${c.nomeCurto} tem ${squadCount} atletas`);
    assert.equal(c.tatica.titulares.length, 11, `${c.nomeCurto} deve ter 11 titulares`);
  }
});

test('Calendário de 38 rodadas (ida e volta) possui 380 jogos fiéis após a janela de 24h', () => {
  const { clubs } = generateAllSquads(createInitialClubs());
  const windowEnd = TEST_CONFIG.criadoEm + 24 * 3600_000;
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2026, windowEnd);

  assert.equal(fixtures.length, 380);
  // Every round has exactly 10 matches and every club plays once per round
  for (let r = 1; r <= 38; r++) {
    const roundFixtures = fixtures.filter((f) => f.rodada === r);
    assert.equal(roundFixtures.length, 10);
    const seen = new Set<string>();
    for (const f of roundFixtures) {
      assert.ok(f.scheduledAt >= windowEnd, 'Rodada só pode começar após a janela de 24h');
      seen.add(f.homeClubId);
      seen.add(f.awayClubId);
    }
    assert.equal(seen.size, 20);
  }

  // Every ordered pair (home, away) appears exactly once
  const pairSet = new Set(fixtures.map((f) => `${f.homeClubId}__${f.awayClubId}`));
  assert.equal(pairSet.size, 380);
});

test('Motor de partida é 100% determinístico por seed e comandos (replay idêntico)', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const home = { ...clubs[0], ownerId: 'human_test_1', ownerName: 'Treinador Teste' };
  const away = clubs[1];
  const homeSquad = players.filter((p) => p.clubeId === home.id);
  const awaySquad = players.filter((p) => p.clubeId === away.id);

  const commands: MatchCommand[] = [
    { minuto: 60, lado: 'home', tipo: 'tactic', novoModelo: 'Posse de bola', novaPostura: 'Atacar', source: 'human' },
    { minuto: 64, lado: 'home', tipo: 'swap_positions', swapSlotA: 7, swapSlotB: 8, source: 'human' },
    {
      minuto: 68,
      lado: 'home',
      tipo: 'substitution',
      playerOutId: home.tatica.titulares[9],
      playerInId: home.tatica.banco[2],
      source: 'human',
    },
  ];

  const detConfig = { ...TEST_CONFIG, frequenciaLesoes: 0 };

  const run1 = simulateMatch({
    fixtureId: 'replay_check_1',
    seed: 2026999,
    homeClub: home,
    awayClub: away,
    homeSquad,
    awaySquad,
    config: detConfig,
    commands,
  });

  const run2 = simulateMatch({
    fixtureId: 'replay_check_1',
    seed: 2026999,
    homeClub: home,
    awayClub: away,
    homeSquad,
    awaySquad,
    config: detConfig,
    commands,
  });

  assert.equal(run1.engineVersion, MATCH_ENGINE_VERSION);
  assert.equal(run1.homeGoals, run2.homeGoals);
  assert.equal(run1.awayGoals, run2.awayGoals);
  assert.deepEqual(run1.events, run2.events);
  assert.deepEqual(run1.playerRatings, run2.playerRatings);
  assert.ok(run1.events.some((e) => e.tipo === 'substitution' && e.minuto === 68));
});

test('Regras CBF de desempate (Pontos -> Vitórias -> Saldo de Gols -> Gols Pró)', () => {
  const { clubs } = generateAllSquads(createInitialClubs());
  const cA = clubs[0];
  const cB = clubs[1];
  const cC = clubs[2];

  const mockStats = {
    posse: 50,
    xg: 1.2,
    finalizacoes: 10,
    finalizacoesNoGol: 4,
    escanteios: 5,
    faltas: 12,
    amarelos: 2,
    vermelhos: 0,
    passesCertos: 350,
    defesas: 3,
  };

  // cA: 1V 0E 1D = 3 pts, 1 win, GD 0
  // cB: 0V 3E 0D = 3 pts, 0 wins, GD 0 -> cA must rank above cB due to Vitórias!
  const fixtures = [
    {
      id: 'm1',
      rodada: 1,
      turno: 1 as const,
      homeClubId: cA.id,
      awayClubId: cC.id,
      scheduledAt: 1,
      status: 'encerrado' as const,
      seed: 1,
      result: {
        fixtureId: 'm1',
        seed: 1,
        engineVersion: MATCH_ENGINE_VERSION,
        homeClubId: cA.id,
        awayClubId: cC.id,
        homeGoals: 2,
        awayGoals: 0,
        homeStats: mockStats,
        awayStats: mockStats,
        events: [],
        commands: [],
        playerRatings: {},
        motmPlayerId: '',
        motmPlayerName: '',
        motmRating: 7,
        bilheteriaEstimada: 0,
        publicoPresente: 0,
        shots: [],
        heatmapPoints: [],
      },
    },
    {
      id: 'm2',
      rodada: 2,
      turno: 1 as const,
      homeClubId: cB.id,
      awayClubId: cC.id,
      scheduledAt: 2,
      status: 'encerrado' as const,
      seed: 2,
      result: {
        fixtureId: 'm2',
        seed: 2,
        engineVersion: MATCH_ENGINE_VERSION,
        homeClubId: cB.id,
        awayClubId: cC.id,
        homeGoals: 1,
        awayGoals: 1,
        homeStats: mockStats,
        awayStats: mockStats,
        events: [],
        commands: [],
        playerRatings: {},
        motmPlayerId: '',
        motmPlayerName: '',
        motmRating: 7,
        bilheteriaEstimada: 0,
        publicoPresente: 0,
        shots: [],
        heatmapPoints: [],
      },
    },
    {
      id: 'm3',
      rodada: 3,
      turno: 1 as const,
      homeClubId: cC.id,
      awayClubId: cB.id,
      scheduledAt: 3,
      status: 'encerrado' as const,
      seed: 3,
      result: {
        fixtureId: 'm3',
        seed: 3,
        engineVersion: MATCH_ENGINE_VERSION,
        homeClubId: cC.id,
        awayClubId: cB.id,
        homeGoals: 0,
        awayGoals: 0,
        homeStats: mockStats,
        awayStats: mockStats,
        events: [],
        commands: [],
        playerRatings: {},
        motmPlayerId: '',
        motmPlayerName: '',
        motmRating: 7,
        bilheteriaEstimada: 0,
        publicoPresente: 0,
        shots: [],
        heatmapPoints: [],
      },
    },
    {
      id: 'm4',
      rodada: 4,
      turno: 1 as const,
      homeClubId: cB.id,
      awayClubId: clubs[3].id,
      scheduledAt: 4,
      status: 'encerrado' as const,
      seed: 4,
      result: {
        fixtureId: 'm4',
        seed: 4,
        engineVersion: MATCH_ENGINE_VERSION,
        homeClubId: cB.id,
        awayClubId: clubs[3].id,
        homeGoals: 0,
        awayGoals: 0,
        homeStats: mockStats,
        awayStats: mockStats,
        events: [],
        commands: [],
        playerRatings: {},
        motmPlayerId: '',
        motmPlayerName: '',
        motmRating: 7,
        bilheteriaEstimada: 0,
        publicoPresente: 0,
        shots: [],
        heatmapPoints: [],
      },
    },
  ];

  const standings = computeStandings(clubs, fixtures);
  const idxA = standings.findIndex((s) => s.clubId === cA.id);
  const idxB = standings.findIndex((s) => s.clubId === cB.id);
  assert.equal(standings[idxA].pontos, 3);
  assert.equal(standings[idxB].pontos, 3);
  assert.ok(idxA < idxB, 'Clube com mais vitórias deve ficar na frente segundo critério CBF');
});

test('Calibração do motor (2.000 jogos) produz médias realistas do Brasileirão (sem excesso de vermelhos nem goleadas)', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const report = runCalibrationSimulation(clubs, players, 2000);
  assert.ok(
    report.simulated.goalsPerMatch >= 1.9 && report.simulated.goalsPerMatch <= 2.85,
    `Média de gols fora do intervalo realista: ${report.simulated.goalsPerMatch}`
  );
  assert.ok(
    report.simulated.homeWinPct >= 38 && report.simulated.homeWinPct <= 58,
    `Vitória mandante fora do intervalo realista: ${report.simulated.homeWinPct}%`
  );
  assert.ok(
    report.simulated.drawPct >= 20 && report.simulated.drawPct <= 36,
    `Empates fora do intervalo realista: ${report.simulated.drawPct}%`
  );
  assert.ok(
    report.simulated.redsPerMatch <= 0.28,
    `Média de cartões vermelhos muito alta: ${report.simulated.redsPerMatch}`
  );

  // Check blowout rate across 250 matches (margin >= 3 goals should be rare, <= 14%)
  let blowouts = 0;
  let totalReds = 0;
  const sampleCount = 250;
  for (let i = 0; i < sampleCount; i++) {
    const h = clubs[i % clubs.length];
    const a = clubs[(i * 7 + 3) % clubs.length];
    if (h.id === a.id) continue;
    const res = simulateMatch({
      fixtureId: `cal_b_${i}`,
      seed: 91000 + i,
      homeClub: h,
      awayClub: a,
      homeSquad: players.filter((p) => p.clubeId === h.id),
      awaySquad: players.filter((p) => p.clubeId === a.id),
      config: TEST_CONFIG,
    });
    if (Math.abs(res.homeGoals - res.awayGoals) >= 3) blowouts += 1;
    totalReds += res.homeStats.vermelhos + res.awayStats.vermelhos;
  }
  const blowoutPct = (blowouts / sampleCount) * 100;
  const redsAvg = totalReds / sampleCount;
  assert.ok(blowoutPct <= 15, `Taxa de goleadas (saldo >= 3) muito alta: ${blowoutPct.toFixed(1)}%`);
  assert.ok(redsAvg <= 0.28, `Média de vermelhos por jogo muito alta: ${redsAvg.toFixed(2)}`);
});

test('Clubes exatos da Série A 2026, elencos reais do 2º semestre e logos PNG oficiais existem', () => {
  const expectedIds = [
    'athletico-pr', 'atletico-mg', 'bahia', 'botafogo', 'chapecoense',
    'corinthians', 'coritiba', 'cruzeiro', 'flamengo', 'fluminense',
    'gremio', 'internacional', 'mirassol', 'palmeiras', 'rb-bragantino',
    'remo', 'santos', 'sao-paulo', 'vasco', 'vitoria',
  ].sort();

  const initialClubs = createInitialClubs();
  const actualIds = initialClubs.map((c) => c.id).sort();
  assert.deepEqual(actualIds, expectedIds);

  // Fortaleza and Ceará must be in Série B, not Série A
  assert.ok(SERIE_B_CLUBS.some((c) => c.id === 'fortaleza'));
  assert.ok(SERIE_B_CLUBS.some((c) => c.id === 'ceara'));

  // Every Série A & Série B club must have an official PNG logo file on disk
  for (const club of [...initialClubs, ...SERIE_B_CLUBS]) {
    const logoPath = path.resolve('public/logos', `${club.slug}.png`);
    assert.ok(fs.existsSync(logoPath), `Logo oficial ausente para ${club.slug}`);
    assert.ok(fs.statSync(logoPath).size > 200, `Logo PNG corrompido para ${club.slug}`);
  }

  // Extra foreign buyer clubs including West Ham, River Plate & Boca Juniors must also have official PNG logos
  for (const extraSlug of ['eng-west-ham-united', 'arg-river-plate', 'arg-boca-juniors']) {
    const logoPath = path.resolve('public/logos', `${extraSlug}.png`);
    assert.ok(fs.existsSync(logoPath), `Logo oficial ausente para ${extraSlug}`);
    assert.ok(fs.statSync(logoPath).size > 1000, `Logo PNG inválido para ${extraSlug}`);
  }

  // Every Série A club must have real 2nd-half 2026 squad players (not fallback generated)
  const { players } = generateAllSquads(initialClubs);
  assert.equal(players.filter((p) => p.dadosAVerificar).length, 0);
});

test('Mercado possui todos os clubes e jogadores das 5 grandes ligas europeias + Sul-América com logos oficiais', () => {
  const pool = generateMarketPool();
  assert.ok(pool.length >= 3000, `Esperado >= 3000 jogadores no mercado, encontrado ${pool.length}`);

  const requiredLeagues = [
    'Inglaterra · Premier League',
    'Espanha · LaLiga',
    'Itália · Serie A',
    'Alemanha · Bundesliga',
    'França · Ligue 1',
    'Argentina · Liga Profesional',
    'Uruguai · Primera División',
    'Paraguai · Primera División',
  ];

  for (const lg of requiredLeagues) {
    const count = pool.filter((p) => p.ligaOrigem === lg).length;
    assert.ok(count >= 60, `Liga ${lg} deveria ter >= 60 atletas, encontrado ${count}`);
  }

  // Verify every unique market club slug has an official PNG logo
  const uniqueSlugs = new Set(pool.map((p) => p.clubeOrigemSlug).filter(Boolean));
  assert.ok(uniqueSlugs.size >= 110, `Esperado >= 110 clubes no mercado, encontrado ${uniqueSlugs.size}`);
  for (const slug of uniqueSlugs) {
    const logoPath = path.resolve('public/logos', `${slug}.png`);
    assert.ok(fs.existsSync(logoPath), `Logo oficial ausente para clube de mercado ${slug}`);
  }
});

test('Valores EA FC 26 são individualizados por fase atual mesmo com mesmo OVR e todos os 20 clubes têm folga financeira para contratar', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());

  // 1. Same OVR players must have distinct values reflecting position, age, potential & real-life form
  const a = recalculatePlayerValue(80, 23, 86, 'ATA', 'Vitor Roque', 'Brasileirão Série A');
  const b = recalculatePlayerValue(80, 34, 80, 'ATA', 'Neymar Jr.', 'Brasileirão Série A');
  const c = recalculatePlayerValue(80, 23, 86, 'ZAG', 'Murilo Cerqueira', 'Brasileirão Série A');
  assert.notEqual(a.valorMercado, b.valorMercado, 'Jogadores com mesmo OVR mas fases distintas devem ter valores diferentes');
  assert.notEqual(a.valorMercado, c.valorMercado, 'Atacante e zagueiro de mesmo OVR devem ter valores distintos');
  assert.ok(a.valorMercado > b.valorMercado, 'Atacante jovem em alta deve valer mais que veterano em declínio');

  // Check across actual OVR-78 market players: high uniqueness
  const pool = generateMarketPool();
  const ovr78 = pool.filter((p) => p.overall === 78).slice(0, 20);
  const unique78Values = new Set(ovr78.map((p) => p.valorMercado));
  assert.ok(unique78Values.size >= 14, `Esperado alta variedade de preços para OVR 78, obtido ${unique78Values.size}/20`);

  // 2. Every single Série A club must start well below its monthly wage cap and with healthy transfer cash
  for (const club of clubs) {
    const squad = players.filter((p) => p.clubeId === club.id);
    const wageBill = squad.reduce((s, p) => s + p.salarioMensal, 0);
    const wageCap = computeClubMonthlyWageCap(club, TEST_CONFIG);
    assert.ok(
      wageBill + 800_000 < wageCap,
      `${club.nomeCurto} tem folha ${wageBill} muito próxima ou acima do teto ${wageCap}`
    );
    assert.ok(club.caixa >= 24_000_000, `${club.nomeCurto} precisa de caixa inicial saudável para contratar`);
    assert.ok(club.patrocinadorMaster && club.patrocinadorMaster.length >= 2, `${club.nomeCurto} deve possuir Patrocínio Master definido`);
    assert.equal(club.financasHistorico.length, 0, `${club.nomeCurto} deve iniciar a carreira com R$ 0 de patrocínio recebido`);
  }
});

test('6 estilos de jogo, 4 posturas ao vivo, Encaixe proporcional ao OVR e grande variedade de jogadas sincronizadas', () => {
  assert.equal(GAME_MODEL_LIST.length, 6);
  assert.deepEqual(LIVE_POSTURE_LIST, ['Atacar', 'Equilibrado', 'Defender', 'Pressão']);

  const { clubs, players } = generateAllSquads(createInitialClubs());
  const topClub = clubs.find((c) => c.id === 'flamengo') ?? clubs[0];
  const lowerClub = clubs.find((c) => c.id === 'remo') ?? clubs[clubs.length - 1];
  const topSquad = players.filter((p) => p.clubeId === topClub.id);
  const lowerSquad = players.filter((p) => p.clubeId === lowerClub.id);

  const topStarters = topClub.tatica.titulares
    .map((id) => topSquad.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => !!p);
  const lowerStarters = lowerClub.tatica.titulares
    .map((id) => lowerSquad.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => !!p);

  const topAvgOvr = topStarters.reduce((s, p) => s + p.overall, 0) / topStarters.length;
  const lowerAvgOvr = lowerStarters.reduce((s, p) => s + p.overall, 0) / lowerStarters.length;

  const topFit = computeTacticalFit(topStarters, topClub.tatica.formacao, 'Posse de bola');
  const lowerFit = computeTacticalFit(lowerStarters, lowerClub.tatica.formacao, 'Posse de bola');
  assert.ok(
    Math.abs(topFit.score - topAvgOvr) <= 7,
    `Encaixe do ${topClub.nomeCurto} (${topFit.score}) deve acompanhar o OVR médio (${topAvgOvr.toFixed(1)})`
  );
  assert.ok(
    Math.abs(lowerFit.score - lowerAvgOvr) <= 7,
    `Encaixe do ${lowerClub.nomeCurto} (${lowerFit.score}) deve acompanhar o OVR médio (${lowerAvgOvr.toFixed(1)})`
  );
  assert.ok(topFit.score > lowerFit.score, `Time de maior OVR (${topFit.score}) deve ter Encaixe maior que menor OVR (${lowerFit.score})`);

  const res = simulateMatch({
    fixtureId: 'sync_motion_test',
    seed: 2026777,
    homeClub: topClub,
    awayClub: lowerClub,
    homeSquad: topSquad,
    awaySquad: lowerSquad,
    config: TEST_CONFIG,
  });

  const homeBallPlays = res.events.filter((e) => e.lado === 'home' && (e.tipo === 'pass' || e.tipo === 'dribble' || e.tipo === 'cross'));
  const awayBallPlays = res.events.filter((e) => e.lado === 'away' && (e.tipo === 'pass' || e.tipo === 'dribble' || e.tipo === 'cross'));
  assert.ok(homeBallPlays.length >= 25, `Time mandante deve ter movimentação contínua (${homeBallPlays.length})`);
  assert.ok(awayBallPlays.length >= 20, `Time visitante deve ter movimentação contínua (${awayBallPlays.length})`);

  // Verify high play variety in commentary & plays
  const uniqueTexts = new Set(res.events.map((e) => e.texto));
  assert.ok(uniqueTexts.size >= 40, `Esperado grande variedade de jogadas por partida, encontrado ${uniqueTexts.size}`);
});

test('Cartas 90+ possuem raridade exclusiva e valores de jogadores comparáveis são equilibrados sem repetição', () => {
  assert.equal(getPlayerRarity(91), 'lendario');
  assert.equal(getPlayerRarity(90), 'lendario');
  assert.equal(getPlayerRarity(89), 'elite');
  assert.equal(getPlayerRarity(85), 'elite');

  const eze = recalculatePlayerValue(85, 28, 86, 'MEI', 'Eberechi Eze', 'Premier League');
  const havertz = recalculatePlayerValue(85, 27, 85, 'ATA', 'Kai Havertz', 'Premier League');
  assert.notEqual(eze.valorMercado, havertz.valorMercado, 'Jogadores diferentes não devem ter valores idênticos');
  const ratio = Math.max(eze.valorMercado, havertz.valorMercado) / Math.min(eze.valorMercado, havertz.valorMercado);
  assert.ok(
    ratio <= 1.22,
    `Diferença de valor muito alta entre perfis equilibrados (Eze ${eze.valorMercado} vs Havertz ${havertz.valorMercado}, razão ${ratio.toFixed(2)})`
  );
});

test('Estatísticas ao vivo começam zeradas antes do primeiro lance e acompanham os eventos visíveis', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const homeClub = clubs[0];
  const awayClub = clubs[1];
  const res = simulateMatch({
    fixtureId: 'live_stats_zero_test',
    seed: 2026991,
    homeClub,
    awayClub,
    homeSquad: players.filter((p) => p.clubeId === homeClub.id),
    awaySquad: players.filter((p) => p.clubeId === awayClub.id),
    config: TEST_CONFIG,
  });

  // At kickoff (index 0 — only kickoff event visible), all match counters MUST be 0
  const kickoffStats = computeLiveMatchStats(res.events.slice(0, 1), res, false);
  assert.equal(kickoffStats.started, false);
  assert.equal(kickoffStats.homePosse, 50);
  assert.equal(kickoffStats.awayPosse, 50);
  assert.equal(kickoffStats.homeXg, 0);
  assert.equal(kickoffStats.awayXg, 0);
  assert.equal(kickoffStats.homeFinalizacoes, 0);
  assert.equal(kickoffStats.awayFinalizacoes, 0);
  assert.equal(kickoffStats.homeNoGol, 0);
  assert.equal(kickoffStats.awayNoGol, 0);
  assert.equal(kickoffStats.homeEscanteios, 0);
  assert.equal(kickoffStats.awayEscanteios, 0);
  assert.equal(kickoffStats.homeFaltas, 0);
  assert.equal(kickoffStats.awayFaltas, 0);
  assert.equal(kickoffStats.homeAmarelos, 0);
  assert.equal(kickoffStats.awayAmarelos, 0);
  assert.equal(kickoffStats.visibleShots.length, 0);
  assert.equal(kickoffStats.visibleHeatmap.length, 0);
  assert.equal(Object.keys(kickoffStats.liveRatings).length, 0);

  // At full-time, stats match final result
  const finalStats = computeLiveMatchStats(res.events, res, true);
  assert.equal(finalStats.started, true);
  assert.equal(finalStats.homeFinalizacoes, res.homeStats.finalizacoes);
  assert.equal(finalStats.awayFinalizacoes, res.awayStats.finalizacoes);
  assert.equal(finalStats.visibleShots.length, res.shots.length);
});

test('Gols já marcados NUNCA desaparecem nem voltam para 0 após comando tático ou substituição ao vivo', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const homeClub = clubs.find((c) => c.id === 'flamengo') ?? clubs[0];
  const awayClub = clubs.find((c) => c.id === 'palmeiras') ?? clubs[1];
  const homeSquad = players.filter((p) => p.clubeId === homeClub.id);
  const awaySquad = players.filter((p) => p.clubeId === awayClub.id);

  // Find a deterministic seed with at least one first-half goal
  let baseResult = null as ReturnType<typeof simulateMatch> | null;
  let firstGoalMinute = 0;
  let usedSeed = 1000;
  for (let s = 202601; s < 202700; s++) {
    const r = simulateMatch({
      fixtureId: `goal_lock_${s}`,
      seed: s,
      homeClub,
      awayClub,
      homeSquad,
      awaySquad,
      config: TEST_CONFIG,
    });
    const earlyGoal = r.events.find((e) => (e.tipo === 'goal' || e.tipo === 'penalty_goal') && e.minuto <= 44);
    if (earlyGoal) {
      baseResult = r;
      firstGoalMinute = earlyGoal.minuto;
      usedSeed = s;
      break;
    }
  }

  assert.ok(baseResult && firstGoalMinute > 0, 'Deve encontrar uma partida com gol no 1º tempo');

  const lockMinute = Math.min(46, firstGoalMinute + 3);
  const goalsBeforeCmd = baseResult.events.filter(
    (e) => (e.tipo === 'goal' || e.tipo === 'penalty_goal') && e.minuto < lockMinute
  );
  const homeBefore = goalsBeforeCmd.filter((e) => e.lado === 'home').length;
  const awayBefore = goalsBeforeCmd.filter((e) => e.lado === 'away').length;

  const cmd: MatchCommand = {
    minuto: lockMinute,
    lado: 'home',
    tipo: 'tactic',
    novaPostura: 'Atacar',
    novoModelo: 'Contra-ataque',
    source: 'human',
  };

  const updated = simulateMatch({
    fixtureId: baseResult.fixtureId,
    seed: usedSeed,
    homeClub,
    awayClub,
    homeSquad,
    awaySquad,
    config: TEST_CONFIG,
    commands: [cmd],
    previousResult: baseResult,
    resimulateFromMinute: lockMinute,
  });

  const goalsAfterCmdBeforeLock = updated.events.filter(
    (e) => (e.tipo === 'goal' || e.tipo === 'penalty_goal') && e.minuto < lockMinute
  );
  assert.equal(goalsAfterCmdBeforeLock.length, goalsBeforeCmd.length, 'Todos os gols anteriores devem permanecer intactos');
  assert.ok(updated.homeGoals >= homeBefore, `Placar mandante (${updated.homeGoals}) nunca pode cair abaixo de ${homeBefore}`);
  assert.ok(updated.awayGoals >= awayBefore, `Placar visitante (${updated.awayGoals}) nunca pode cair abaixo de ${awayBefore}`);
});

test('100% dos jogadores (Série A + Mercado) possuem bandeira oficial SVG válida em flag-icons', () => {
  const { players } = generateAllSquads(createInitialClubs());
  const market = generateMarketPool();
  const allPlayers = [...players, ...market];
  const flagsDir = path.resolve(process.cwd(), 'node_modules', 'flag-icons', 'flags', '4x3');

  const missing: string[] = [];
  for (const p of allPlayers) {
    const iso = resolveNationFlagCode(p.nacionalidade, p.bandeira);
    if (!iso || !fs.existsSync(path.join(flagsDir, `${iso}.svg`))) {
      missing.push(`${p.nome} (${p.nacionalidade} / ${p.bandeira} => ${iso})`);
    }
  }
  assert.equal(
    missing.length,
    0,
    `Jogadores sem bandeira oficial SVG (${missing.length}): ${missing.slice(0, 10).join(', ')}`
  );
});

test('Rodadas seguem estritamente os horários fixos BRT configurados na criação da carreira', () => {
  const { clubs } = generateAllSquads(createInitialClubs());
  const customConfig: CareerConfig = {
    ...TEST_CONFIG,
    horarioRodada1: '18:30',
    horarioRodada2: '21:15',
  };

  // Test two windowEnd anchors: one before 18:30 BRT (14:00 BRT = 17:00 UTC), one between 18:30 and 21:15 BRT (20:00 BRT = 23:00 UTC)
  const anchors = [
    Date.UTC(2026, 4, 10, 17, 0, 0),
    Date.UTC(2026, 4, 10, 23, 0, 0),
  ];

  for (const windowEnd of anchors) {
    const fixtures = generateBrasileiraoSchedule(clubs, customConfig, 2026, windowEnd);
    let prevTime = windowEnd - 1;
    for (let r = 1; r <= 38; r++) {
      const roundMatches = fixtures.filter((f) => f.rodada === r);
      const t = roundMatches[0].scheduledAt;
      assert.ok(t >= windowEnd, `Rodada ${r} deve iniciar após a janela inicial`);
      assert.ok(t > prevTime, `Rodada ${r} deve ocorrer estritamente depois da rodada ${r - 1}`);
      for (const m of roundMatches) {
        assert.equal(m.scheduledAt, t, `Todos os jogos da rodada ${r} devem ter o mesmo horário fixo`);
      }
      const expectedLabel = r % 2 === 1 ? customConfig.horarioRodada1 : customConfig.horarioRodada2;
      assert.equal(
        formatScheduledTimeBRT(t).timeLabel,
        expectedLabel,
        `Rodada ${r} deveria estar agendada para ${expectedLabel} BRT`
      );
      prevTime = t;
    }
  }
});

test('Velocidade 1x ao vivo é cadenciada e mais lenta que 2x e 8x para boa visualização das jogadas', () => {
  const passEv = { id: 'e1', minuto: 10, segundo: 0, tipo: 'pass' as const, lado: 'home' as const, texto: 'Passe', origem: { x: 40, y: 50 }, destino: { x: 55, y: 48 } };
  const shotEv = { id: 'e2', minuto: 15, segundo: 0, tipo: 'shot_saved' as const, lado: 'away' as const, texto: 'Chute defendido', origem: { x: 20, y: 50 }, destino: { x: 4, y: 50 } };
  const goalEv = { id: 'e3', minuto: 20, segundo: 0, tipo: 'goal' as const, lado: 'home' as const, texto: 'Gol!', origem: { x: 84, y: 50 }, destino: { x: 98, y: 50 } };

  const pass1x = getLiveEventDurationMs(passEv, 1);
  const shot1x = getLiveEventDurationMs(shotEv, 1);
  const goal1x = getLiveEventDurationMs(goalEv, 1);

  assert.ok(pass1x >= 2100, `Passe em 1x deve durar >= 2100ms para leitura detalhada (obtido ${pass1x}ms)`);
  assert.ok(shot1x >= 2900, `Finalização em 1x deve durar >= 2900ms para leitura detalhada (obtido ${shot1x}ms)`);
  assert.ok(goal1x >= 3500, `Gol em 1x deve durar >= 3500ms para leitura detalhada (obtido ${goal1x}ms)`);

  assert.ok(pass1x > getLiveEventDurationMs(passEv, 2));
  assert.ok(getLiveEventDurationMs(passEv, 2) > getLiveEventDurationMs(passEv, 8));
});

test('Finanças do Clube inicia zerada na temporada e agrega corretamente bilheteria, patrocínio, premiações, salários, transferências e infraestrutura', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const club = { ...clubs[0] };
  const wageBill = players
    .filter((p) => p.clubeId === club.id)
    .reduce((sum, p) => sum + p.salarioMensal, 0);

  // 1. Pre-season (Round 0) MUST start strictly ZEROED with no fake projected points
  const preSeason = buildClubFinanceTimeline(club, wageBill, 0, TEST_CONFIG, { seasonYear: 2026 });
  assert.equal(preSeason.points.length, 0, 'Ao começar a temporada sem partidas ou movimentações, os gráficos devem iniciar zerados');
  assert.equal(preSeason.summary.totalIncome, 0);
  assert.equal(preSeason.summary.totalExpenses, 0);
  assert.equal(preSeason.summary.totalSponsorships, 0);
  assert.equal(preSeason.summary.totalTickets, 0);
  assert.equal(preSeason.summary.totalPrizes, 0);
  assert.equal(preSeason.summary.netBalance, 0);
  assert.equal(preSeason.categoryShares.length, 0);

  // 2. Played rounds accurately reflect real tickets, sponsorships, prizes, wages, transfers and other income/expenses
  const withLedger = {
    ...club,
    financasHistorico: [
      ...club.financasHistorico,
      {
        id: 't_gate_1',
        temporada: 2026,
        rodada: 1,
        categoria: 'Bilheteria' as const,
        tipo: 'receita' as const,
        valor: 5_200_000,
        descricao: 'Bilheteria Rodada 1',
        timestamp: 1000,
      },
      {
        id: 't_tv_2',
        temporada: 2026,
        rodada: 2,
        categoria: 'TV' as const,
        tipo: 'receita' as const,
        valor: 1_500_000,
        descricao: 'Cota de TV Rodada 2',
        timestamp: 2000,
      },
      {
        id: 't_trf_2',
        temporada: 2026,
        rodada: 2,
        categoria: 'Transferências' as const,
        tipo: 'despesa' as const,
        valor: 18_500_000,
        descricao: 'Contratação reforço',
        timestamp: 2000,
      },
      {
        id: 't_infra_3',
        temporada: 2026,
        rodada: 3,
        categoria: 'Infraestrutura' as const,
        tipo: 'despesa' as const,
        valor: 12_000_000,
        descricao: 'Evolução Estádio',
        timestamp: 3000,
      },
      {
        id: 't_sal_6',
        temporada: 2026,
        rodada: 6,
        categoria: 'Salários' as const,
        tipo: 'despesa' as const,
        valor: wageBill,
        descricao: 'Folha salarial mensal',
        timestamp: 6000,
      },
      {
        id: 't_pat_6',
        temporada: 2026,
        rodada: 6,
        categoria: 'Patrocínio' as const,
        tipo: 'receita' as const,
        valor: club.receitaPatrocinioMensal,
        descricao: 'Patrocínio mensal',
        timestamp: 6000,
      },
      {
        id: 't_prize_6',
        temporada: 2026,
        rodada: 6,
        categoria: 'Premiação' as const,
        tipo: 'receita' as const,
        valor: 5_500_000,
        descricao: 'Premiação · Libertadores · Fase de Grupos',
        timestamp: 6500,
      },
    ],
  };

  const midSeason = buildClubFinanceTimeline(withLedger, wageBill, 6, TEST_CONFIG, { seasonYear: 2026 });
  assert.equal(midSeason.points.every((p) => !p.isProjection), true);
  assert.equal(midSeason.points.length, 6);
  const r1 = midSeason.points.find((p) => p.rodada === 1)!;
  const r2 = midSeason.points.find((p) => p.rodada === 2)!;
  const r3 = midSeason.points.find((p) => p.rodada === 3)!;
  const r6 = midSeason.points.find((p) => p.rodada === 6)!;
  assert.equal(r1.bilheteria, 5_200_000);
  assert.equal(r2.transferencias, 18_500_000);
  assert.equal(r2.outrasReceitas, 1_500_000);
  assert.equal(r3.outrasDespesas, 12_000_000);
  assert.equal(r6.salarios, wageBill);
  assert.equal(r6.patrocinio, club.receitaPatrocinioMensal);
  assert.equal(r6.premiacoes, 5_500_000);
  assert.equal(midSeason.summary.totalTickets, 5_200_000);
  assert.equal(midSeason.summary.totalSponsorships, club.receitaPatrocinioMensal);
  assert.equal(midSeason.summary.totalPrizes, 5_500_000);
  assert.equal(midSeason.summary.totalOtherIncome, 1_500_000);
  assert.equal(midSeason.summary.totalTransfers, 18_500_000);
  assert.equal(midSeason.summary.totalOtherExpenses, 12_000_000);
  assert.equal(midSeason.summary.netBalance, midSeason.summary.totalIncome - midSeason.summary.totalExpenses);

  // 3. Starting Season 2027 (Rodada 0) resets the 2027 timeline to ZERO while 'all' still shows 2026 history
  const nextSeasonStart = buildClubFinanceTimeline(withLedger, wageBill, 0, TEST_CONFIG, { seasonYear: 2027 });
  assert.equal(nextSeasonStart.points.length, 0, 'Nova temporada começa zerada nos gráficos');
  assert.equal(nextSeasonStart.summary.totalIncome, 0);
  const fullHistory = buildClubFinanceTimeline(withLedger, wageBill, 0, TEST_CONFIG, { seasonYear: 2027, periodFilter: 'all' });
  assert.ok(fullHistory.summary.totalIncome > 0, 'Filtro Tudo preserva o histórico acumulado de temporadas anteriores');
});

test('Bilheteria por jogo respeita capacidade do estádio e importância na classificação, e patrocínios refletem a realidade de cada clube', () => {
  const clubs = createInitialClubs();
  const flamengo = clubs.find((c) => c.id === 'flamengo')!;
  const palmeiras = clubs.find((c) => c.id === 'palmeiras')!;
  const fluminense = clubs.find((c) => c.id === 'fluminense')!;
  const saoPaulo = clubs.find((c) => c.id === 'sao-paulo')!;
  const bahia = clubs.find((c) => c.id === 'bahia')!;
  const mirassol = clubs.find((c) => c.id === 'mirassol')!;

  // 1. Realistic sponsorship tier progression across Brasileirão 2026 clubs
  assert.ok(flamengo.receitaPatrocinioMensal > saoPaulo.receitaPatrocinioMensal, 'Flamengo deve ter patrocínio mensal maior que São Paulo');
  assert.ok(saoPaulo.receitaPatrocinioMensal > bahia.receitaPatrocinioMensal, 'São Paulo deve ter patrocínio mensal maior que Bahia');
  assert.ok(bahia.receitaPatrocinioMensal > mirassol.receitaPatrocinioMensal, 'Bahia deve ter patrocínio mensal maior que Mirassol');

  // 2. Stadium capacity drives attendance & gate revenue under identical standings
  const flaHome = computeMatchGateRevenue({
    homeClub: flamengo,
    awayClub: bahia,
    homeRank: 5,
    awayRank: 8,
    roundNumber: 10,
  });
  const mirHome = computeMatchGateRevenue({
    homeClub: mirassol,
    awayClub: bahia,
    homeRank: 5,
    awayRank: 8,
    roundNumber: 10,
  });
  assert.ok(flaHome.publicoPresente <= flamengo.capacidadeEstadio);
  assert.ok(mirHome.publicoPresente <= mirassol.capacidadeEstadio);
  assert.ok(flaHome.publicoPresente > mirHome.publicoPresente * 3, 'Maracanã deve ter público muito superior ao estádio do Mirassol');
  assert.ok(flaHome.bilheteriaEstimada > mirHome.bilheteriaEstimada * 4, 'Bilheteria do Maracanã deve superar amplamente a de um estádio de 15 mil lugares');

  // 3. Match importance (G4 clash & state derby) boosts attendance and gate revenue over mid-table clash
  const g4Clash = computeMatchGateRevenue({
    homeClub: flamengo,
    awayClub: palmeiras,
    homeRank: 1,
    awayRank: 2,
    roundNumber: 24,
  });
  const midTableClash = computeMatchGateRevenue({
    homeClub: flamengo,
    awayClub: palmeiras,
    homeRank: 11,
    awayRank: 12,
    roundNumber: 10,
  });
  const stateDerby = computeMatchGateRevenue({
    homeClub: flamengo,
    awayClub: fluminense,
    homeRank: 10,
    awayRank: 11,
    roundNumber: 10,
  });

  assert.ok(g4Clash.publicoPresente > midTableClash.publicoPresente, 'Confronto direto pelo G4 deve levar mais público que jogo de meio de tabela');
  assert.ok(g4Clash.bilheteriaEstimada > midTableClash.bilheteriaEstimada * 1.3, 'Bilheteria de confronto direto pelo G4 deve ser significativamente maior');
  assert.ok(stateDerby.publicoPresente > midTableClash.publicoPresente, 'Clássico estadual deve atrair mais público que jogo comum');
  assert.ok(stateDerby.bilheteriaEstimada > midTableClash.bilheteriaEstimada, 'Clássico estadual deve gerar maior bilheteria');
  assert.ok(g4Clash.publicoPresente <= flamengo.capacidadeEstadio, 'Público nunca pode ultrapassar a capacidade do estádio');
});

test('IA dos bots espelha dificuldade de jogos de futebol (Amador -> Lendário) sem alterar o motor tático de 6 estilos', () => {
  const amador = getBotDifficultyProfile(25);
  const casual = getBotDifficultyProfile(58);
  const realista = getBotDifficultyProfile(76);
  const hardcore = getBotDifficultyProfile(92);
  const lendario = getBotDifficultyProfile(98);

  assert.equal(amador.tier, 'Amador');
  assert.equal(casual.tier, 'Semi-Pro');
  assert.equal(realista.tier, 'Profissional');
  assert.equal(hardcore.tier, 'Lendário');
  assert.equal(lendario.tier, 'Lendário');

  // Monotonic difficulty progression
  assert.ok(amador.counterScoutingRate < realista.counterScoutingRate);
  assert.ok(realista.counterScoutingRate < lendario.counterScoutingRate);
  assert.ok(amador.maxSubs < realista.maxSubs);
  assert.ok(realista.maxSubs <= lendario.maxSubs);
  assert.ok(amador.inMatchCheckpoints.length < realista.inMatchCheckpoints.length);
  assert.ok(realista.inMatchCheckpoints.length < lendario.inMatchCheckpoints.length);
  assert.ok(amador.executionBonusOvr < 0 && lendario.executionBonusOvr > 0);
  assert.ok(Math.abs(realista.executionBonusOvr) < 0.25, 'Realista deve permanecer calibrado perto de 0.0');

  // Pre-match bot scouting at Lendário picks a valid style from the existing 6 styles & valid 11-player lineup
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const botClub = clubs.find((c) => c.id === 'palmeiras')!;
  const rivalHuman = {
    ...clubs.find((c) => c.id === 'flamengo')!,
    ownerId: 'human_1',
    tatica: { ...clubs.find((c) => c.id === 'flamengo')!.tatica, modeloJogo: 'Posse de bola' as const },
  };
  const botPlan = choosePreMatchBotTactics(
    botClub,
    players.filter((p) => p.clubeId === botClub.id),
    rivalHuman,
    players.filter((p) => p.clubeId === rivalHuman.id),
    true,
    95
  );
  assert.equal(botPlan.titulares.length, 11);
  assert.ok(
    ['Contra-ataque', 'Bola longa', 'Jogada pelas pontas', 'Chute de fora', 'Equilibrado', 'Posse de bola'].includes(
      botPlan.modeloJogo
    )
  );
});

test('Sincronização multiplayer de escalação e estilo de jogo reflete sempre a última alteração do adversário com validação e autoria', () => {
  const store = new MultiplayerRoomStore(null);
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const fluminense = { ...clubs.find((c) => c.id === 'fluminense')!, ownerId: 'user_rival_2', ownerName: 'Carlos' };
  const flamengo = { ...clubs.find((c) => c.id === 'flamengo')!, ownerId: 'user_admin_1', ownerName: 'Admin' };

  // Seed authoritative room
  store.upsertRoom({
    version: '1',
    phase: 'active',
    config: TEST_CONFIG,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    janelaAbertaAte: Date.now() + 3600_000,
    clockNowMs: Date.now(),
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_admin_1',
    currentUserName: 'Admin',
    participants: [
      { id: 'user_admin_1', nome: 'Admin', avatarCor: '#111', iniciais: 'AD', isAdmin: true, isOnline: true, clubeId: flamengo.id, joinedAt: 1 },
      { id: 'user_rival_2', nome: 'Carlos', avatarCor: '#222', iniciais: 'CA', isAdmin: false, isOnline: true, clubeId: fluminense.id, joinedAt: 2 },
    ],
    chat: [],
    clubs: clubs.map((c) => (c.id === fluminense.id ? fluminense : c.id === flamengo.id ? flamengo : c)),
    players,
    marketPool: [],
    watchlistIds: [],
    auctions: [],
    transfers: [],
    fixtures: [],
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: Date.now(),
  });

  // 1. First look matches initial setup
  const firstLook = store.getClubTactics(TEST_CONFIG.id, fluminense.id);
  assert.ok(firstLook);
  assert.equal(firstLook.tatica.formacao, fluminense.tatica.formacao);

  // 2. Unauthorized third user cannot tamper with rival's lineup
  const badActor = store.updateClubTactics(
    TEST_CONFIG.id,
    fluminense.id,
    { formacao: '5-3-2', modeloJogo: 'Bola longa' },
    'intruder_99'
  );
  assert.equal(badActor.ok, false);
  if (!badActor.ok) assert.equal(badActor.status, 403);

  // 3. Invalid formation/style rejected by sanitizer
  const invalidPatch = sanitizeTacticsPatch({ formacao: '9-0-1', modeloJogo: 'Invalido' });
  assert.equal(invalidPatch.ok, false);

  // 4. Rival player updates formation, style, posture & swaps a starter -> second look MUST match latest edit
  const swappedStarters = [...fluminense.tatica.titulares];
  const benchPlayer = fluminense.tatica.banco[0];
  swappedStarters[10] = benchPlayer;

  const validPatch = sanitizeTacticsPatch({
    formacao: '3-5-2',
    modeloJogo: 'Contra-ataque',
    postura: 'Pressão',
    titulares: swappedStarters,
    updatedBy: 'Carlos',
  });
  assert.equal(validPatch.ok, true);
  if (!validPatch.ok) throw new Error('Expected valid patch');

  const updated = store.updateClubTactics(TEST_CONFIG.id, fluminense.id, validPatch.patch, 'user_rival_2');
  assert.equal(updated.ok, true);

  const secondLook = store.getClubTactics(TEST_CONFIG.id, fluminense.id);
  assert.ok(secondLook);
  assert.equal(secondLook.tatica.formacao, '3-5-2');
  assert.equal(secondLook.tatica.modeloJogo, 'Contra-ataque');
  assert.equal(secondLook.tatica.postura, 'Pressão');
  assert.equal(secondLook.tatica.titulares[10], benchPlayer);
  assert.equal(secondLook.tatica.updatedBy, 'Carlos');
});

function buildSampleCareerState(careerId: string, overrides?: Partial<CareerState>): CareerState {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const marketPool = generateMarketPool();
  const now = Date.now();
  return {
    version: '2026.3.0',
    phase: 'active',
    config: { ...TEST_CONFIG, id: careerId, nome: `Liga ${careerId}` },
    temporadaAtual: 2026,
    rodadaAtual: 0,
    janelaAbertaAte: now + 3600_000,
    clockNowMs: now,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_admin_1',
    currentUserName: 'Admin',
    participants: [
      { id: 'user_admin_1', nome: 'Admin', avatarCor: '#111', iniciais: 'AD', isAdmin: true, isOnline: true, clubeId: 'flamengo', joinedAt: now },
    ],
    chat: [],
    clubs: clubs.map((c) => (c.id === 'flamengo' ? { ...c, ownerId: 'user_admin_1', ownerName: 'Admin' } : c)),
    players,
    marketPool,
    watchlistIds: [],
    auctions: [],
    transfers: [],
    fixtures: [],
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: now,
    stateRevision: 1,
    ...overrides,
  };
}

test('Proteção anti-rollback impede voltar rodadas com snapshot antigo e preserva tática mais recente do adversário', () => {
  const base = buildSampleCareerState('career_anti_rollback');
  const round6: CareerState = {
    ...base,
    rodadaAtual: 6,
    stateRevision: 12,
    lastSavedAt: 1000,
  };
  const staleRound2WithRivalTactic: CareerState = {
    ...base,
    rodadaAtual: 2,
    stateRevision: 4,
    lastSavedAt: 999_999,
    clubs: base.clubs.map((c) =>
      c.id === 'palmeiras'
        ? { ...c, tatica: { ...c.tatica, formacao: '3-5-2', modeloJogo: 'Contra-ataque', updatedAt: 500_000 } }
        : c
    ),
  };

  const chosenA = chooseFresherCareerState(round6, staleRound2WithRivalTactic)!;
  const chosenB = chooseFresherCareerState(staleRound2WithRivalTactic, round6)!;
  assert.equal(chosenA.rodadaAtual, 6);
  assert.equal(chosenB.rodadaAtual, 6);
  assert.equal(chosenA.clubs.find((c) => c.id === 'palmeiras')?.tatica.formacao, '3-5-2');

  const store = new MultiplayerRoomStore(null);
  store.upsertRoom(round6);
  const afterStalePut = store.upsertRoom(staleRound2WithRivalTactic);
  assert.equal(afterStalePut.rodadaAtual, 6, 'Servidor nunca deve voltar da Rodada 6 para a Rodada 2');

  const adminReset: CareerState = {
    ...round6,
    rodadaAtual: 5,
    lastResetAt: 2_000_000,
    stateRevision: 13,
  };
  const afterAdminReset = store.upsertRoom(adminReset);
  assert.equal(afterAdminReset.rodadaAtual, 5);
});

test('Contratações permanecem salvas sem voltar ao clube antigo e duas carreiras ficam 100% isoladas inclusive após reiniciar o servidor', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'br26-store-'));
  const diskFile = path.join(tmpDir, 'rooms.json');

  try {
    const careerA = buildSampleCareerState('career_alpha_01', { rodadaAtual: 4, stateRevision: 8 });
    const careerB = buildSampleCareerState('career_beta_02', { rodadaAtual: 1, stateRevision: 2 });

    const marketTarget = careerA.marketPool[0];
    const palmeirasPlayer = careerA.players.find((p) => p.clubeId === 'palmeiras')!;
    const flamengo = careerA.clubs.find((c) => c.id === 'flamengo')!;

    const signedFromMarket = {
      ...marketTarget,
      clubeId: flamengo.id,
      clubeAtualNome: flamengo.nomeCurto,
      clubeOrigemSlug: flamengo.slug,
      salarioMensal: marketTarget.salarioMensal + 200_000,
      fimContrato: '2030-12',
    };
    const signedFromPalmeiras = {
      ...palmeirasPlayer,
      clubeId: flamengo.id,
      clubeAtualNome: flamengo.nomeCurto,
      clubeOrigemSlug: flamengo.slug,
      fimContrato: '2029-12',
    };

    const careerAAfterTransfers: CareerState = {
      ...careerA,
      marketPool: careerA.marketPool.filter((p) => p.id !== marketTarget.id),
      players: [
        ...careerA.players.map((p) => (p.id === palmeirasPlayer.id ? signedFromPalmeiras : p)),
        signedFromMarket,
      ],
      transfers: [
        {
          id: `trf_career_alpha_01_1`,
          playerId: marketTarget.id,
          playerName: marketTarget.nome,
          playerOverall: marketTarget.overall,
          posicao: marketTarget.posicao,
          origemClubId: null,
          origemNome: marketTarget.clubeAtualNome ?? 'Mercado',
          destinoClubId: flamengo.id,
          destinoNome: flamengo.nomeCurto,
          valor: 45_000_000,
          salarioMensal: signedFromMarket.salarioMensal,
          temporada: 2026,
          rodada: 4,
          timestamp: Date.now(),
        },
        {
          id: `trf_career_alpha_01_2`,
          playerId: palmeirasPlayer.id,
          playerName: palmeirasPlayer.nome,
          playerOverall: palmeirasPlayer.overall,
          posicao: palmeirasPlayer.posicao,
          origemClubId: 'palmeiras',
          origemNome: 'Palmeiras',
          destinoClubId: flamengo.id,
          destinoNome: flamengo.nomeCurto,
          valor: 38_000_000,
          salarioMensal: palmeirasPlayer.salarioMensal,
          temporada: 2026,
          rodada: 4,
          timestamp: Date.now(),
        },
      ],
      stateRevision: 10,
    };

    const dehydrated = dehydrateCareerForStorage(careerAAfterTransfers);
    const rehydrated = rehydrateCareerFromStorage(dehydrated);
    assert.equal(rehydrated.players.find((p) => p.id === marketTarget.id)?.clubeId, 'flamengo');
    assert.equal(rehydrated.marketPool.some((p) => p.id === marketTarget.id), false, 'Jogador contratado nunca pode reaparecer no mercado');
    assert.equal(rehydrated.players.find((p) => p.id === palmeirasPlayer.id)?.clubeId, 'flamengo');
    assert.equal(
      rehydrated.clubs.find((c) => c.id === 'palmeiras')?.tatica.titulares.includes(palmeirasPlayer.id),
      false,
      'Jogador vendido deve ser removido da escalação do clube antigo'
    );

    const store1 = new MultiplayerRoomStore(diskFile);
    store1.upsertRoom(careerAAfterTransfers);
    store1.upsertRoom(careerB);

    const restartedStore = new MultiplayerRoomStore(diskFile);
    const loadedA = restartedStore.getRoom('career_alpha_01');
    const loadedB = restartedStore.getRoom('career_beta_02');
    assert.ok(loadedA && loadedB);

    assert.equal(loadedA.rodadaAtual, 4);
    assert.equal(loadedA.players.find((p) => p.id === marketTarget.id)?.clubeId, 'flamengo');
    assert.equal(loadedA.players.find((p) => p.id === palmeirasPlayer.id)?.clubeId, 'flamengo');
    assert.equal(loadedA.marketPool.some((p) => p.id === marketTarget.id), false);
    assert.equal(loadedA.transfers.length, 2);

    assert.equal(loadedB.rodadaAtual, 1);
    assert.equal(loadedB.transfers.length, 0);
    assert.equal(loadedB.players.find((p) => p.id === palmeirasPlayer.id)?.clubeId, 'palmeiras');
    assert.equal(loadedB.marketPool.some((p) => p.id === marketTarget.id), true);
    assert.equal(loadedB.players.some((p) => p.id === marketTarget.id), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Cotas de TV moderadas para visitantes, bilheteria sensível ao momento e Patrocínio Master pago mês a mês (início R$ 0)', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const flamengo = clubs.find((c) => c.id === 'flamengo')!;
  const mirassol = clubs.find((c) => c.id === 'mirassol')!;

  // 1. Moderate away TV quotas (never inflated, scaled sensibly by club & importance)
  const flaAway = computeAwayTvQuota({
    awayClub: flamengo,
    homeClub: mirassol,
    homeRank: 12,
    awayRank: 2,
    roundNumber: 10,
  });
  const mirAway = computeAwayTvQuota({
    awayClub: mirassol,
    homeClub: flamengo,
    homeRank: 2,
    awayRank: 15,
    roundNumber: 10,
  });
  assert.ok(flaAway >= 600_000 && flaAway <= 3_000_000, `Cota de TV visitante do Flamengo deve ser moderada (obtido ${flaAway})`);
  assert.ok(mirAway >= 400_000 && mirAway <= 2_500_000, `Cota de TV visitante do Mirassol deve ser moderada (obtido ${mirAway})`);
  assert.ok(flaAway > mirAway, 'Clube de maior apelo deve receber cota de TV visitante ligeiramente superior');

  // 2. Sporting moment / recent form drives attendance & gate revenue at the same stadium
  const hotClub = { ...flamengo, formaRecente: ['V', 'V', 'V', 'V', 'V'] as ('V' | 'E' | 'D')[] };
  const coldClub = { ...flamengo, formaRecente: ['D', 'D', 'D', 'D', 'D'] as ('V' | 'E' | 'D')[] };
  const hotGate = computeMatchGateRevenue({
    homeClub: hotClub,
    awayClub: mirassol,
    homeRank: 2,
    awayRank: 10,
    roundNumber: 12,
  });
  const coldGate = computeMatchGateRevenue({
    homeClub: coldClub,
    awayClub: mirassol,
    homeRank: 16,
    awayRank: 10,
    roundNumber: 12,
  });
  assert.ok(hotGate.publicoPresente > coldGate.publicoPresente, 'Time em grande momento deve atrair público superior');
  assert.ok(hotGate.bilheteriaEstimada > coldGate.bilheteriaEstimada, 'Bilheteria deve acompanhar o momento do time');

  // 3. Starting career has R$ 0 sponsorship; Round 1 credits home Bilheteria + away TV (no sponsor yet); Round 6 pays Patrocínio Master mensal
  const baseState = buildSampleCareerState('career_fin_cycle_01');
  const schedule = generateBrasileiraoSchedule(baseState.clubs, baseState.config, 2026, Date.now());
  const stateWithFixtures: CareerState = { ...baseState, fixtures: schedule };

  const r1Fixtures = schedule.filter((f) => f.rodada === 1);
  const r1Results = r1Fixtures.map((f) => {
    const h = stateWithFixtures.clubs.find((c) => c.id === f.homeClubId)!;
    const a = stateWithFixtures.clubs.find((c) => c.id === f.awayClubId)!;
    return simulateMatch({
      fixtureId: f.id,
      seed: f.seed,
      homeClub: h,
      awayClub: a,
      homeSquad: players.filter((p) => p.clubeId === h.id),
      awaySquad: players.filter((p) => p.clubeId === a.id),
      config: stateWithFixtures.config,
    });
  });

  const afterR1 = applyRoundResultsToCareer(
    stateWithFixtures,
    1,
    new Map(r1Results.map((r) => [r.fixtureId, r]))
  );
  const firstR1Match = r1Fixtures[0];
  const homeAfterR1 = afterR1.clubs.find((c) => c.id === firstR1Match.homeClubId)!;
  const awayAfterR1 = afterR1.clubs.find((c) => c.id === firstR1Match.awayClubId)!;

  assert.ok(
    homeAfterR1.financasHistorico.some((t) => t.rodada === 1 && t.categoria === 'Bilheteria' && t.valor > 0),
    'Mandante deve receber Bilheteria na Rodada 1'
  );
  assert.ok(
    awayAfterR1.financasHistorico.some((t) => t.rodada === 1 && t.categoria === 'TV' && t.valor > 0 && t.valor <= 3_000_000),
    'Visitante deve receber Cota de TV moderada na Rodada 1'
  );
  assert.equal(
    homeAfterR1.financasHistorico.some((t) => t.categoria === 'Patrocínio'),
    false,
    'Patrocínio Master não deve ser creditado antes do fechamento do mês (Rodada 6)'
  );

  // Simulate Round 6 monthly payday -> ONLY Patrocínio Master is credited as monthly sponsorship
  const r6Fixtures = schedule.filter((f) => f.rodada === 6);
  const r6Results = r6Fixtures.map((f) => {
    const h = afterR1.clubs.find((c) => c.id === f.homeClubId)!;
    const a = afterR1.clubs.find((c) => c.id === f.awayClubId)!;
    return simulateMatch({
      fixtureId: f.id,
      seed: f.seed,
      homeClub: h,
      awayClub: a,
      homeSquad: players.filter((p) => p.clubeId === h.id),
      awaySquad: players.filter((p) => p.clubeId === a.id),
      config: afterR1.config,
    });
  });

  const afterR6 = applyRoundResultsToCareer(
    afterR1,
    6,
    new Map(r6Results.map((r) => [r.fixtureId, r]))
  );
  const homeAfterR6 = afterR6.clubs.find((c) => c.id === firstR1Match.homeClubId)!;
  const r6SponsorTx = homeAfterR6.financasHistorico.find((t) => t.rodada === 6 && t.categoria === 'Patrocínio');
  assert.ok(r6SponsorTx, 'Patrocínio Master mensal deve ser pago na Rodada 6');
  assert.equal(r6SponsorTx.valor, homeAfterR6.receitaPatrocinioMensal);
  assert.ok(r6SponsorTx.descricao.includes('Patrocínio Master'));
});

test('Negociação estilo EA FC 26 escala pela dificuldade do admin e desempata disputas próximas pelo melhor momento do clube', () => {
  const { clubs } = generateAllSquads(createInitialClubs());
  const market = generateMarketPool();
  const targetPlayer = market.find((p) => p.overall >= 80 && p.overall <= 84) ?? market[0];

  const clubHot = {
    ...clubs.find((c) => c.id === 'palmeiras')!,
    ownerId: 'human_a',
    ownerName: 'Lucas',
    formaRecente: ['V', 'V', 'V', 'V', 'V'] as ('V' | 'E' | 'D')[],
  };
  const clubCold = {
    ...clubs.find((c) => c.id === 'vasco')!,
    ownerId: 'human_b',
    ownerName: 'Rafael',
    formaRecente: ['D', 'D', 'D', 'E', 'D'] as ('V' | 'E' | 'D')[],
  };

  // Standings with clubHot #1 and clubCold #18
  const standings: StandingRow[] = clubs.map((c, idx) => {
    const isHot = c.id === clubHot.id;
    const isCold = c.id === clubCold.id;
    const pontos = isHot ? 32 : isCold ? 9 : 18 - (idx % 4);
    return {
      clubId: c.id,
      clubName: c.nomeCurto,
      sigla: c.sigla,
      slug: c.slug,
      jogos: 12,
      vitorias: isHot ? 10 : isCold ? 2 : 5,
      empates: isHot ? 2 : isCold ? 3 : 3,
      derrotas: isHot ? 0 : isCold ? 7 : 4,
      golsPro: isHot ? 28 : isCold ? 8 : 14,
      golsContra: isHot ? 6 : isCold ? 22 : 14,
      saldoGols: isHot ? 22 : isCold ? -14 : 0,
      pontos,
      aproveitamento: Math.round((pontos / 36) * 100),
      amarelos: 12,
      vermelhos: 0,
      forma: isHot ? ['V', 'V', 'V', 'V', 'V'] : isCold ? ['D', 'D', 'D', 'E', 'D'] : ['V', 'E', 'D', 'V', 'E'],
      ownerName: isHot ? 'Lucas' : isCold ? 'Rafael' : null,
      isBot: !isHot && !isCold,
    };
  });
  standings.sort((a, b) => b.pontos - a.pontos || b.vitorias - a.vitorias || b.saldoGols - a.saldoGols);

  // 1. Admin difficulty scaling: an offer at ~85% of market value passes on Fácil, fails on Rigoroso
  const borderlineFee = Math.round((targetPlayer.valorMercado * 0.86) / 500_000) * 500_000;
  const borderlineSalary = Math.round((targetPlayer.salarioMensal * 0.96) / 10_000) * 10_000;

  const easyEval = evaluateTransferProposal({
    player: targetPlayer,
    buyerClub: clubHot,
    valorTransferencia: borderlineFee,
    salarioMensal: borderlineSalary,
    duracaoAnos: 4,
    standings,
    roundNumber: 12,
    dificuldadeContratacao: 'Fácil',
  });
  const strictEval = evaluateTransferProposal({
    player: targetPlayer,
    buyerClub: clubCold,
    valorTransferencia: borderlineFee,
    salarioMensal: borderlineSalary,
    duracaoAnos: 4,
    standings,
    roundNumber: 12,
    dificuldadeContratacao: 'Rigoroso',
  });
  assert.equal(easyEval.accepted, true, 'Proposta moderada deve ser aceita na dificuldade Fácil');
  assert.equal(strictEval.accepted, false, 'Proposta moderada deve ser recusada na dificuldade Rigoroso');
  assert.ok(strictEval.minExpectedFee > easyEval.minExpectedFee);

  // 2. Multiplayer close-bid dispute: clubCold bids slightly MORE (+3%), clubHot is #1 flying high -> player chooses clubHot!
  const baseFee = Math.max(20_000_000, Math.round((targetPlayer.valorMercado * 1.05) / 500_000) * 500_000);
  const slightlyHigherFee = baseFee + 500_000; // ~2.5% higher
  const baseSalary = Math.max(500_000, Math.round((targetPlayer.salarioMensal * 1.1) / 500_000) * 500_000);

  const bidHot = {
    id: 'bid_hot_1',
    clubId: clubHot.id,
    clubName: clubHot.nomeCurto,
    ownerName: 'Lucas',
    isBot: false,
    valorTransferencia: baseFee,
    salarioMensal: baseSalary,
    duracaoAnos: 4,
    timestamp: 1000,
  };
  const bidCold = {
    id: 'bid_cold_1',
    clubId: clubCold.id,
    clubName: clubCold.nomeCurto,
    ownerName: 'Rafael',
    isBot: false,
    valorTransferencia: slightlyHigherFee,
    salarioMensal: baseSalary,
    duracaoAnos: 4,
    timestamp: 2000,
  };

  const auction: TransferAuction = {
    id: 'auc_smart_tiebreak',
    playerId: targetPlayer.id,
    playerSnapshot: targetPlayer,
    status: 'ativo',
    abertoEm: 1000,
    encerraEm: 5000,
    extensoesAntiSnipe: 0,
    lanceAtual: bidCold,
    lances: [bidHot, bidCold],
    participantesClubIds: [clubHot.id, clubCold.id],
  };

  const resolution = resolveAuctionWinnerSmart(
    auction,
    clubs.map((c) => (c.id === clubHot.id ? clubHot : c.id === clubCold.id ? clubCold : c)),
    standings,
    { dificuldadeContratacao: 'Normal' },
    12
  );

  assert.equal(
    resolution.winningBid.clubId,
    clubHot.id,
    `Em disputa com valores próximos, o atleta/empresário deve escolher ${clubHot.nomeCurto} (líder em alta) mesmo com proposta levemente menor`
  );
  assert.equal(resolution.decidedBySportingMoment, true);
});

test('Negociação EA FC 26: salário mais alto compensa taxa menor e pré-temporada (Rodada 0) não considera momento do clube', () => {
  const { clubs } = generateAllSquads(createInitialClubs());
  const market = generateMarketPool();
  const targetPlayer = market.find((p) => p.overall >= 80 && p.overall <= 83) ?? market[0];

  const clubA = { ...clubs.find((c) => c.id === 'palmeiras')!, ownerId: 'h1', ownerName: 'Ana', formaRecente: ['V', 'V', 'V'] as ('V' | 'E' | 'D')[] };
  const clubB = { ...clubs.find((c) => c.id === 'vasco')!, ownerId: 'h2', ownerName: 'Beto', formaRecente: ['D', 'D', 'D'] as ('V' | 'E' | 'D')[] };

  const standings: StandingRow[] = clubs.map((c, idx) => ({
    clubId: c.id,
    clubName: c.nomeCurto,
    sigla: c.sigla,
    slug: c.slug,
    jogos: 0,
    vitorias: 0,
    empates: 0,
    derrotas: 0,
    golsPro: 0,
    golsContra: 0,
    saldoGols: 0,
    pontos: 0,
    aproveitamento: 0,
    amarelos: 0,
    vermelhos: 0,
    forma: [],
  }));

  // 1. At Round 0 (pre-season before any matches played), sporting moment MUST be inactive!
  const preMomentA = evaluateClubSportingMoment(clubA, standings, 0);
  const preMomentB = evaluateClubSportingMoment(clubB, standings, 0);
  assert.equal(preMomentA.active, false);
  assert.equal(preMomentB.active, false);
  assert.equal(preMomentA.score, preMomentB.score);

  // 2. Salary-for-fee trade-off: slightly below minExpectedFee fails with base salary, but PASSES with generous salary!
  const probe = evaluateTransferProposal({
    player: targetPlayer,
    buyerClub: clubA,
    valorTransferencia: targetPlayer.valorMercado,
    salarioMensal: targetPlayer.salarioMensal,
    duracaoAnos: 3,
    standings,
    roundNumber: 0,
    dificuldadeContratacao: 'Normal',
  });
  const slightlyLowerFee = Math.round((probe.minExpectedFee * 0.91) / 100_000) * 100_000;
  const baseSalaryEval = evaluateTransferProposal({
    player: targetPlayer,
    buyerClub: clubA,
    valorTransferencia: slightlyLowerFee,
    salarioMensal: probe.minExpectedSalary,
    duracaoAnos: 3,
    standings,
    roundNumber: 0,
    dificuldadeContratacao: 'Normal',
  });
  const generousSalaryEval = evaluateTransferProposal({
    player: targetPlayer,
    buyerClub: clubA,
    valorTransferencia: slightlyLowerFee,
    salarioMensal: Math.round((probe.minExpectedSalary * 1.45) / 10_000) * 10_000,
    duracaoAnos: 3,
    standings,
    roundNumber: 0,
    dificuldadeContratacao: 'Normal',
  });
  assert.equal(baseSalaryEval.accepted, false, 'Taxa 9% abaixo do pedido deve falhar com salário básico');
  assert.equal(generousSalaryEval.accepted, true, 'Salário bem acima do pedido deve convencer o atleta a aceitar taxa um pouco menor');
  assert.equal(generousSalaryEval.salaryCompensatedFee, true);

  // Unrealistic lowball fee MUST STILL fail even with huge salary
  const lowballEval = evaluateTransferProposal({
    player: targetPlayer,
    buyerClub: clubA,
    valorTransferencia: Math.round((probe.minExpectedFee * 0.65) / 100_000) * 100_000,
    salarioMensal: Math.round((probe.minExpectedSalary * 2.5) / 10_000) * 10_000,
    duracaoAnos: 3,
    standings,
    roundNumber: 0,
    dificuldadeContratacao: 'Normal',
  });
  assert.equal(lowballEval.accepted, false, 'Proposta muito baixa deve continuar sendo recusada mesmo com salário alto');

  // 3. At Round 0, close auction between clubA and clubB MUST NOT use sporting moment — higher financial package wins!
  const baseFee = Math.max(20_000_000, probe.minExpectedFee);
  const bidA = {
    id: 'pre_a',
    clubId: clubA.id,
    clubName: clubA.nomeCurto,
    ownerName: 'Ana',
    isBot: false,
    valorTransferencia: baseFee,
    salarioMensal: probe.minExpectedSalary,
    duracaoAnos: 3,
    timestamp: 1000,
  };
  const bidB = {
    id: 'pre_b',
    clubId: clubB.id,
    clubName: clubB.nomeCurto,
    ownerName: 'Beto',
    isBot: false,
    valorTransferencia: baseFee + 500_000,
    salarioMensal: probe.minExpectedSalary,
    duracaoAnos: 3,
    timestamp: 2000,
  };
  const preAuction: TransferAuction = {
    id: 'auc_preseason',
    playerId: targetPlayer.id,
    playerSnapshot: targetPlayer,
    status: 'ativo',
    abertoEm: 1000,
    encerraEm: 5000,
    extensoesAntiSnipe: 0,
    lanceAtual: bidB,
    lances: [bidA, bidB],
    participantesClubIds: [clubA.id, clubB.id],
  };
  const preRes = resolveAuctionWinnerSmart(
    preAuction,
    clubs.map((c) => (c.id === clubA.id ? clubA : c.id === clubB.id ? clubB : c)),
    standings,
    { dificuldadeContratacao: 'Normal' },
    0
  );
  assert.equal(preRes.decidedBySportingMoment, false, 'Pré-temporada (Rodada 0) nunca pode usar momento esportivo');
  assert.equal(preRes.winningBid.clubId, clubB.id, 'Sem momento esportivo na Rodada 0, vence o melhor pacote financeiro');
});

test('Diretoria sincronizada, bônus secreto de R$ 70 mi no fim da temporada, troféus e vagas T2+ (Libertadores, Sula, Copa do Brasil)', () => {
  // 1. Secret end-of-season cash bonus table starts at R$ 70M for 1st and decreases strictly down to 20th
  assert.equal(SEASON_GOAL_BONUS_BY_RANK[1], 70_000_000);
  for (let rank = 1; rank < 20; rank++) {
    assert.ok(
      SEASON_GOAL_BONUS_BY_RANK[rank] > SEASON_GOAL_BONUS_BY_RANK[rank + 1],
      `Bônus do ${rank}º (${SEASON_GOAL_BONUS_BY_RANK[rank]}) deve ser maior que do ${rank + 1}º (${SEASON_GOAL_BONUS_BY_RANK[rank + 1]})`
    );
  }

  // 2. Official competition PNG logos exist on disk and are non-empty (Brasileirão, Libertadores, Copa do Brasil, Sul-Americana)
  for (const asset of [
    'brasileirao-2026-logo.png',
    'libertadores-logo.png',
    'copa-do-brasil-logo.png',
    'sul-americana-logo.png',
  ]) {
    const p = path.resolve('public/assets', asset);
    assert.ok(fs.existsSync(p), `Logo oficial da competição ausente: ${asset}`);
    assert.ok(fs.statSync(p).size > 4000, `Logo oficial muito pequeno/corrompido: ${asset}`);
  }

  // 3. Dynamic board evolution (goes UP when leading & winning, goes DOWN when below target & losing)
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const flamengo = { ...clubs.find((c) => c.id === 'flamengo')!, ownerId: 'user_1', ownerName: 'Admin', confiancaDiretoria: 75 };
  const standingsHigh: StandingRow[] = clubs.map((c) => ({
    clubId: c.id,
    clubName: c.nomeCurto,
    sigla: c.sigla,
    slug: c.slug,
    jogos: 10,
    vitorias: c.id === flamengo.id ? 9 : 3,
    empates: 1,
    derrotas: c.id === flamengo.id ? 0 : 6,
    golsPro: c.id === flamengo.id ? 26 : 10,
    golsContra: c.id === flamengo.id ? 6 : 16,
    saldoGols: c.id === flamengo.id ? 20 : -6,
    pontos: c.id === flamengo.id ? 28 : 10,
    aproveitamento: c.id === flamengo.id ? 93 : 33,
    amarelos: 10,
    vermelhos: 0,
    forma: c.id === flamengo.id ? ['V', 'V', 'V'] : ['D', 'D', 'E'],
  }));
  standingsHigh.sort((a, b) => b.pontos - a.pontos);

  const upEval = evaluateClubBoardState(flamengo, standingsHigh, 10, 'V');
  assert.ok(upEval.confiancaDiretoria > flamengo.confiancaDiretoria, 'Confiança deve subir liderando e vencendo');
  assert.ok(upEval.deltaConfianca > 0);

  const standingsLow = [...standingsHigh].reverse();
  const downEval = evaluateClubBoardState(
    { ...flamengo, formaRecente: ['D', 'D', 'D'] },
    standingsLow,
    10,
    'D'
  );
  assert.ok(downEval.confiancaDiretoria < flamengo.confiancaDiretoria, 'Confiança deve cair abaixo da meta e perdendo');
  assert.ok(downEval.deltaConfianca < 0);

  // 4. Bonus pays R$ 70M ONLY if goals met; R$ 0 if goals NOT met
  const champBonusMet = computeEndOfSeasonGoalBonus(
    { ...flamengo, caixa: 50_000_000, objetivos: [{ id: 'o1', titulo: 'G4', descricao: '', metaPosicao: 4, progresso: 100, concluido: true }] },
    1
  );
  assert.equal(champBonusMet.goalsMet, true);
  assert.equal(champBonusMet.bonusAmount, 70_000_000);

  const missedBonus = computeEndOfSeasonGoalBonus(
    { ...flamengo, caixa: 50_000_000, objetivos: [{ id: 'o1', titulo: 'G4', descricao: '', metaPosicao: 4, progresso: 20, concluido: false }] },
    14
  );
  assert.equal(missedBonus.goalsMet, false);
  assert.equal(missedBonus.bonusAmount, 0);

  // 5. Season 2+ competition qualifications: Libertadores (1-4 Groups, 5-6 Pre), Sula (7-12), Copa do Brasil (Pré-Oitavas for ALL Série A)
  const q1 = computeNextSeasonQualifications(1, 2027, true);
  assert.ok(q1.some((q) => q.competicao === 'libertadores' && q.fase === 'Fase de Grupos'));
  assert.ok(q1.some((q) => q.competicao === 'copa_do_brasil' && q.fase.includes('Pré-Oitavas')));

  const q5 = computeNextSeasonQualifications(5, 2027, true);
  assert.ok(q5.some((q) => q.competicao === 'libertadores' && q5.some((x) => x.fase === 'Pré-Libertadores')));
  assert.ok(q5.some((q) => q.competicao === 'copa_do_brasil'));

  const q9 = computeNextSeasonQualifications(9, 2027, true);
  assert.ok(q9.some((q) => q.competicao === 'sul_americana'));
  assert.ok(q9.some((q) => q.competicao === 'copa_do_brasil'));

  const q15 = computeNextSeasonQualifications(15, 2027, true);
  assert.equal(q15.some((q) => q.competicao === 'libertadores' || q.competicao === 'sul_americana'), false);
  assert.ok(q15.some((q) => q.competicao === 'copa_do_brasil' && q.fase.includes('Pré-Oitavas')));

  // 6. Full Round 38 completion fires bonus notification pipeline + trophy + does NOT double-pay on advanceToNextSeason
  const startMs = Date.UTC(2026, 3, 10, 15, 0, 0);
  const testClubs = clubs.map((c) =>
    c.id === flamengo.id ? { ...c, ownerId: 'user_1', ownerName: 'Admin', caixa: 100_000_000 } : c
  );
  const fixtures = generateBrasileiraoSchedule(testClubs, TEST_CONFIG, 2026, startMs);
  // Mark rounds 1..37 with Flamengo winning everything so Flamengo finishes #1 and meets goals!
  const seededFixtures = fixtures.map((f) => {
    if (f.rodada >= 38) return f;
    const isFlaHome = f.homeClubId === flamengo.id;
    const isFlaAway = f.awayClubId === flamengo.id;
    const homeGoals = isFlaHome ? 3 : isFlaAway ? 0 : 1;
    const awayGoals = isFlaAway ? 3 : isFlaHome ? 0 : 1;
    return {
      ...f,
      status: 'encerrado' as const,
      result: {
        fixtureId: f.id,
        seed: f.seed,
        engineVersion: MATCH_ENGINE_VERSION,
        homeClubId: f.homeClubId,
        awayClubId: f.awayClubId,
        homeGoals,
        awayGoals,
        homeStats: { posse: 50, xg: 1, finalizacoes: 8, finalizacoesNoGol: 4, escanteios: 3, faltas: 10, amarelos: 1, vermelhos: 0, passesCertos: 300, defesas: 2 },
        awayStats: { posse: 50, xg: 1, finalizacoes: 8, finalizacoesNoGol: 4, escanteios: 3, faltas: 10, amarelos: 1, vermelhos: 0, passesCertos: 300, defesas: 2 },
        events: [],
        commands: [],
        playerRatings: {},
        motmPlayerId: '',
        motmPlayerName: '',
        motmRating: 7.5,
        bilheteriaEstimada: 1_000_000,
        publicoPresente: 25_000,
        shots: [],
        heatmapPoints: [],
      },
    };
  });

  const r38State: CareerState = {
    version: '2026.3.0',
    phase: 'active',
    config: TEST_CONFIG,
    temporadaAtual: 2026,
    rodadaAtual: 37,
    janelaAbertaAte: startMs,
    clockNowMs: startMs + 37 * 86400_000,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_1',
    currentUserName: 'Admin',
    participants: [],
    chat: [],
    clubs: testClubs,
    players,
    marketPool: [],
    watchlistIds: [],
    auctions: [],
    transfers: [],
    fixtures: seededFixtures,
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: startMs,
  };

  const r38Fixtures = seededFixtures.filter((f) => f.rodada === 38);
  const r38Results = new Map(
    r38Fixtures.map((f) => {
      const h = testClubs.find((c) => c.id === f.homeClubId)!;
      const a = testClubs.find((c) => c.id === f.awayClubId)!;
      return [
        f.id,
        simulateMatch({
          fixtureId: f.id,
          seed: f.seed,
          homeClub: h,
          awayClub: a,
          homeSquad: players.filter((p) => p.clubeId === h.id),
          awaySquad: players.filter((p) => p.clubeId === a.id),
          config: TEST_CONFIG,
          roundNumber: 38,
        }),
      ];
    })
  );

  const afterR38 = applyRoundResultsToCareer(r38State, 38, r38Results);
  const flaR38 = afterR38.clubs.find((c) => c.id === flamengo.id)!;

  // Champion trophy recorded
  assert.equal((flaR38.trofeus ?? []).length, 1, 'Campeão da Rodada 38 deve receber o troféu do Brasileirão');
  assert.equal(flaR38.trofeus![0].competicao, 'brasileirao');

  // R$ 70M goal bonus credited + notification pipeline fired!
  const bonusTx = flaR38.financasHistorico.find((tx) => tx.id === `${flamengo.id}_goal_bonus_2026`);
  assert.ok(bonusTx, 'Bônus de metas batidas deve aparecer no histórico financeiro ao encerrar a temporada');
  assert.equal(bonusTx.valor, 70_000_000, 'Campeão com metas batidas deve receber exatamente R$ 70 milhões');
  assert.ok(
    afterR38.notifications.some((n) => n.id.startsWith('notif_season_bonus_2026_') && n.mensagem.includes('70.000.000')),
    'Pipeline de notificação deve disparar ao encerrar a temporada informando o bônus de R$ 70 milhões'
  );

  // Advance to Season 2027 -> trophy preserved, bonus NOT double-paid, rodadaAtual reset to 0 (no sporting moment in window)
  const season2027 = advanceToNextSeason(afterR38);
  const fla2027 = season2027.clubs.find((c) => c.id === flamengo.id)!;
  assert.equal(season2027.temporadaAtual, 2027);
  assert.equal(season2027.rodadaAtual, 0);
  assert.equal((fla2027.trofeus ?? []).length, 1, 'Troféu não deve duplicar nem sumir na virada de temporada');
  assert.equal(fla2027.caixa, flaR38.caixa, 'Bônus de metas não deve ser pago em duplicidade na virada de temporada');
  assert.ok(
    (fla2027.classificacoesProximaTemporada ?? []).some((q) => q.competicao === 'libertadores'),
    'Campeão deve iniciar Temporada 2 classificado para a Libertadores'
  );
  assert.ok(
    (fla2027.classificacoesProximaTemporada ?? []).some((q) => q.competicao === 'copa_do_brasil' && q.fase.includes('Pré-Oitavas')),
    'Clube da Série A deve iniciar Temporada 2 com vaga direta na Copa do Brasil (Pré-Oitavas)'
  );

  // 7. Raio-X / Inspeção de qualquer clube na tabela:
  //    - Nome abreviado formal evidente (ex.: CF FLAMENGO, SE PALMEIRAS)
  //    - Projeções coerentes com a realidade do elenco (Flamengo/Palmeiras no topo, Mirassol na parte inferior)
  //    - Na Temporada 1 (2026), exibe apenas projeção do Brasileirão; na Temporada 2+, exibe as competições classificadas pela posição final anterior
  assert.equal(formatClubFormalShortName(flamengo), 'CF FLAMENGO');
  const palmeiras = testClubs.find((c) => c.id === 'palmeiras')!;
  const mirassol = testClubs.find((c) => c.id === 'mirassol')!;
  assert.equal(formatClubFormalShortName(palmeiras), 'SE PALMEIRAS');

  const sulaQuals = computeNextSeasonQualifications(8, 2027, true);
  assert.equal(
    sulaQuals.find((q) => q.competicao === 'sul_americana')?.logoUrl,
    '/assets/sul-americana-logo.png',
    'Vaga da Sul-Americana deve incluir a logo oficial /assets/sul-americana-logo.png'
  );

  // Season 1 (2026, Round 0): ONLY Brasileirão projection, and top squad (Palmeiras/Flamengo) projects strictly better than lower squad (Mirassol)
  const standingsS1 = computeStandings(testClubs, []);
  const snapPalS1 = getClubInspectionSnapshot(
    palmeiras,
    players.filter((p) => p.clubeId === palmeiras.id),
    standingsS1,
    2026,
    0,
    testClubs,
    players
  );
  const snapMirS1 = getClubInspectionSnapshot(
    mirassol,
    players.filter((p) => p.clubeId === mirassol.id),
    standingsS1,
    2026,
    0,
    testClubs,
    players
  );
  assert.equal(snapPalS1.colocacoesCompeticoes.length, 1, 'Na 1ª temporada (2026) só deve haver projeção para o Brasileirão');
  assert.equal(snapPalS1.colocacoesCompeticoes[0].id, 'brasileirao');
  assert.ok(
    snapPalS1.posicaoProjetadaElenco <= 4,
    `Elenco do Palmeiras deve ser projetado no G4 pela realidade do elenco (recebido: ${snapPalS1.posicaoProjetadaElenco}º)`
  );
  assert.ok(
    snapMirS1.posicaoProjetadaElenco >= 15,
    `Elenco do Mirassol deve ser projetado na parte inferior pela realidade do elenco (recebido: ${snapMirS1.posicaoProjetadaElenco}º)`
  );

  // Season 2 (2027): Champion Flamengo qualified for Libertadores + Copa do Brasil from Season 1 final table
  const flaPlayers = season2027.players.filter((p) => p.clubeId === fla2027.id);
  const standings2027 = computeStandings(season2027.clubs, season2027.fixtures);
  const snapshot = getClubInspectionSnapshot(
    fla2027,
    flaPlayers,
    standings2027,
    2027,
    4,
    season2027.clubs,
    season2027.players
  );
  assert.equal(snapshot.clubFormalShortName, 'CF FLAMENGO');
  assert.ok(snapshot.overallTitulares >= 65 && snapshot.overallTitulares <= 99, 'Deve calcular OVER atual dos 11 titulares');
  assert.ok(snapshot.overallElenco >= 65 && snapshot.overallElenco <= 99, 'Deve calcular OVER médio do elenco');
  assert.equal(
    snapshot.colocacoesCompeticoes.length,
    3,
    'Na Temporada 2, o campeão da temporada anterior disputa Brasileirão, Libertadores e Copa do Brasil'
  );
  assert.ok(
    snapshot.colocacoesCompeticoes.every((c) => c.logoUrl && c.logoUrl.startsWith('/assets/')),
    'Todas as competições exibidas devem ter logo oficial'
  );
});

test('Competições oficiais T2+ (Libertadores, Sul-Americana e Copa do Brasil) com clubes reais de 2026, grupos A-H, mata-mata e campeões na carreira', () => {
  assert.equal(LIBERTADORES_2026_FOREIGN_CLUBS.length, 30, 'Libertadores deve ter 30 clubes sul-americanos (24 diretos + 6 na Pré-Libertadores)');
  assert.equal(SUL_AMERICANA_2026_FOREIGN_CLUBS.length, 26, 'Sul-Americana deve ter 26 clubes sul-americanos (+ 6 brasileiros = 32 nos grupos)');
  assert.ok(COPA_DO_BRASIL_2026_NATIONAL_POOL.length >= 12, 'Copa do Brasil deve ter clubes nacionais suficientes para completar 32 clubes na 3ª Fase');

  const { clubs, players } = generateAllSquads(createInitialClubs());
  const prevStandings = computeStandings(clubs, []);

  // Initialize Season 2 (2027) cups from Season 1 standings
  let cups = createSeasonCupsState(2027, clubs, players, prevStandings);

  // 1. Verify Libertadores format: 4 G4 direct + 2 G5/G6 in Pré-Libertadores (4 ties) + 8 groups of 4 (32 clubs)
  assert.equal(cups.libertadores.preStageTies?.length, 4, 'Pré-Libertadores deve ter 4 confrontos de Ida e Volta');
  assert.equal(cups.libertadores.groups?.length, 8, 'Libertadores deve ter 8 grupos (Grupos A a H)');
  assert.ok(cups.libertadores.groups!.every((g) => g.clubIds.length === 4 && g.matches.length === 12));

  // 2. Verify Sul-Americana format: 6 Brazilian (7º–12º) + 26 South American = 32 clubs in 8 groups (A–H)
  assert.equal(cups.sulAmericana.participants.length, 32);
  assert.equal(cups.sulAmericana.groups?.length, 8, 'Sul-Americana deve ter 8 grupos (Grupos A a H)');
  const brInSula = cups.sulAmericana.participants.filter((p) => p.isSerieAClub);
  assert.equal(brInSula.length, 6, 'Sul-Americana deve contar com os 6 clubes brasileiros do 7º ao 12º lugar');

  // 3. Verify Copa do Brasil format: all 20 Série A clubs enter directly in 3ª Fase (Pré-Oitavas) + 12 national clubs = 32 clubs (16 ties)
  assert.equal(cups.copaDoBrasil.participants.length, 32);
  const serieAInCdb = cups.copaDoBrasil.participants.filter((p) => p.isSerieAClub);
  assert.equal(serieAInCdb.length, 20, 'Todos os 20 clubes da Série A devem entrar diretamente na 3ª Fase (Pré-Oitavas) da Copa do Brasil');
  assert.equal(cups.copaDoBrasil.knockoutTies.filter((t) => t.stage === 'terceira_fase').length, 16);

  // 4. Advance round-by-round through Season 2 (Rounds 1..38) and verify official CONMEBOL progression:
  //    - Round 19: Libertadores generates 8 Oitavas ties (1º vs 2º); Sul-Americana transfers the 8 3rd-placed Libertadores clubs
  //      into 8 Playoffs ties (2º Sula vs 3º Libertadores, stage = 'playoffs_oitavas', Rounds 20 & 21).
  //    - Round 21: Only the 8 Playoff winners (only the 3rd-placed Libertadores teams that won their Playoff!) enter the
  //      Sul-Americana Oitavas de Final against the 8 1st-placed Sul-Americana group winners.
  for (let r = 1; r <= 38; r++) {
    cups = advanceSeasonCupsForRound(cups, r, clubs, players);
    if (r === 2) {
      assert.ok(
        cups.libertadores.preStageTies!.every((t) => t.status === 'encerrado' && Boolean(t.winnerClubId)),
        'Pré-Libertadores deve encerrar na Rodada 2'
      );
    }
    if (r === 19) {
      assert.equal(
        cups.libertadores.knockoutTies.filter((t) => t.stage === 'oitavas').length,
        8,
        'Oitavas da Libertadores devem ser geradas ao fim da Fase de Grupos (Rodada 19)'
      );
      const playoffTies = cups.sulAmericana.knockoutTies.filter((t) => t.stage === 'playoffs_oitavas');
      assert.equal(
        playoffTies.length,
        8,
        'Playoffs de Acesso às Oitavas da Sul-Americana (2º Sula × 3º Libertadores) devem ser gerados na Rodada 19'
      );
      const transferredFromLib = cups.sulAmericana.participants.filter((p) => p.veioDaLibertadores);
      assert.equal(
        transferredFromLib.length,
        8,
        'Os 8 terceiros colocados dos grupos da Libertadores devem ser transferidos para os Playoffs da Sul-Americana'
      );
    }
    if (r === 21) {
      const playoffTies = cups.sulAmericana.knockoutTies.filter((t) => t.stage === 'playoffs_oitavas');
      assert.ok(
        playoffTies.every((t) => t.status === 'encerrado' && Boolean(t.winnerClubId)),
        'Playoffs das Oitavas da Sul-Americana devem encerrar na Rodada 21'
      );
      const oitavasSula = cups.sulAmericana.knockoutTies.filter((t) => t.stage === 'oitavas');
      assert.equal(
        oitavasSula.length,
        8,
        'Oitavas de Final da Sul-Americana devem ser geradas na Rodada 21 após definição dos Playoffs'
      );
      const playoffWinners = new Set(playoffTies.map((t) => t.winnerClubId!));
      const playoffLosers = new Set(
        playoffTies.map((t) => (t.winnerClubId === t.homeClubId ? t.awayClubId : t.homeClubId))
      );
      for (const tie of oitavasSula) {
        assert.equal(
          playoffWinners.has(tie.awayClubId),
          true,
          'Apenas vencedores dos Playoffs (2º Sula ou 3º Lib que venceu o Playoff) entram nas Oitavas da Sul-Americana'
        );
        assert.equal(
          playoffLosers.has(tie.homeClubId) || playoffLosers.has(tie.awayClubId),
          false,
          'Nenhum 3º colocado da Libertadores eliminado nos Playoffs pode entrar nas Oitavas da Sul-Americana'
        );
      }
    }
  }

  assert.ok(cups.libertadores.campeaoClubId && cups.libertadores.campeaoNome, 'Libertadores deve coroar um campeão na Rodada 37');
  assert.ok(cups.sulAmericana.campeaoClubId && cups.sulAmericana.campeaoNome, 'Sul-Americana deve coroar um campeão na Rodada 36');
  assert.ok(cups.copaDoBrasil.campeaoClubId && cups.copaDoBrasil.campeaoNome, 'Copa do Brasil deve coroar um campeão na Rodada 37');

  const g1ClubId = prevStandings[0].clubId;
  const liveSummary = getClubLiveTournamentSummary(cups.libertadores, g1ClubId);
  assert.equal(liveSummary.isParticipating, true);
  assert.ok(liveSummary.faseOuColocacao.length > 3);
});

test('100% dos clubes sul-americanos (Libertadores + Sul-Americana), todos os clubes da Série B e a taça oficial do Brasileirão possuem arquivo PNG real', () => {
  const logosDir = path.resolve(process.cwd(), 'public', 'logos');
  const tacaPath = path.resolve(process.cwd(), 'public', 'assets', 'brasileirao-taca-oficial.png');
  assert.ok(fs.existsSync(tacaPath) && fs.statSync(tacaPath).size > 1000, 'A imagem oficial da taça do Brasileirão deve existir em public/assets/brasileirao-taca-oficial.png');

  const allClubLists = [
    ...LIBERTADORES_2026_FOREIGN_CLUBS.map((c) => ({ list: 'Libertadores', nome: c.nomeCurto, slug: c.slug })),
    ...SUL_AMERICANA_2026_FOREIGN_CLUBS.map((c) => ({ list: 'Sul-Americana', nome: c.nomeCurto, slug: c.slug })),
    ...SERIE_B_CLUBS.map((c) => ({ list: 'Série B', nome: c.nomeCurto, slug: c.slug })),
    ...COPA_DO_BRASIL_2026_NATIONAL_POOL.map((c) => ({ list: 'Copa do Brasil Pool', nome: c.nomeCurto, slug: c.slug })),
  ];

  const missingLogos: string[] = [];
  for (const item of allClubLists) {
    if (!item.slug) {
      missingLogos.push(`${item.list}: ${item.nome} (sem slug)`);
      continue;
    }
    const filePath = path.join(logosDir, `${item.slug}.png`);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).size < 500) {
      missingLogos.push(`${item.list}: ${item.nome} (${item.slug}.png ausente ou inválido)`);
    }
  }

  assert.equal(
    missingLogos.length,
    0,
    `Clubes sem escudo PNG oficial (${missingLogos.length}): ${missingLogos.join(', ')}`
  );
});

test('Calendário Completo da Temporada (estilo EA FC 26 / CBF) garante que o clube só disputa Libertadores OU Sul-Americana e sincroniza horários fixos BRT', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const customConfig: CareerConfig = {
    ...TEST_CONFIG,
    horarioRodada1: '19:00',
    horarioRodada2: '21:30',
  };
  const windowEnd = Date.UTC(2026, 4, 15, 18, 0, 0);
  const fixtures = generateBrasileiraoSchedule(clubs, customConfig, 2026, windowEnd);
  const prevStandings = computeStandings(clubs, []);
  const activeCups = createSeasonCupsState(2027, clubs, players, prevStandings);

  const libClubId = prevStandings[0].clubId; // 1º -> Libertadores
  const sulaClubId = prevStandings[7].clubId; // 8º -> Sul-Americana

  // 1. Club in Libertadores NEVER has Sul-Americana on its calendar
  const calLib = buildFullSeasonCalendar({
    temporadaAtual: 2027,
    rodadaAtual: 3,
    clockNowMs: fixtures[2].scheduledAt,
    config: customConfig,
    clubs,
    fixtures,
    userClubId: libClubId,
    activeCups,
  });

  assert.equal(calLib.weeks.length, 38, 'O calendário da temporada deve ter 38 semanas sincronizadas com as 38 rodadas');
  assert.equal(calLib.fixedSlot1BRT, '19:00');
  assert.equal(calLib.fixedSlot2BRT, '21:30');
  assert.equal(calLib.clubContinentalTrack, 'libertadores');
  assert.equal(
    calLib.weeks.every((w) => !(w.hasLibertadores && w.hasSulAmericana)),
    true,
    'Nenhuma semana pode ter Libertadores e Sul-Americana ao mesmo tempo para o mesmo clube'
  );
  assert.equal(calLib.weeks.filter((w) => w.hasLibertadores).length, 15, 'Clube na Libertadores tem 15 semanas continentais');
  assert.equal(calLib.weeks.filter((w) => w.hasSulAmericana).length, 0, 'Clube na Libertadores tem 0 semanas de Sul-Americana');
  assert.equal(calLib.weeks.filter((w) => w.hasCopaDoBrasil).length, 9, 'Clube da Série A tem 9 semanas de Copa do Brasil (Final Única)');

  // 2. Club in Sul-Americana NEVER has Libertadores on its calendar, and includes Playoffs (Rounds 20 & 21)
  const calSula = buildFullSeasonCalendar({
    temporadaAtual: 2027,
    rodadaAtual: 3,
    clockNowMs: fixtures[2].scheduledAt,
    config: customConfig,
    clubs,
    fixtures,
    userClubId: sulaClubId,
    activeCups,
  });
  assert.equal(calSula.clubContinentalTrack, 'sul_americana');
  assert.equal(
    calSula.weeks.every((w) => !(w.hasLibertadores && w.hasSulAmericana)),
    true,
    'Nenhuma semana pode ter Libertadores e Sul-Americana ao mesmo tempo'
  );
  assert.equal(calSula.weeks.filter((w) => w.hasLibertadores).length, 0, 'Clube na Sul-Americana tem 0 semanas de Libertadores');
  assert.equal(
    calSula.weeks.filter((w) => w.hasSulAmericana).length,
    15,
    'Clube na Sul-Americana tem 15 semanas continentais (6 Grupos + 2 Playoffs + 7 Mata-Mata)'
  );

  // Verify fixed kickoff hours match config.horarioRodada1 and config.horarioRodada2
  for (const w of calLib.weeks) {
    const expectedTime = w.weekNumber % 2 === 1 ? '19:00' : '21:30';
    assert.equal(w.fixedTimeBRT, expectedTime, `Semana ${w.weekNumber} deve respeitar o horário fixo ${expectedTime} BRT`);
    assert.equal(w.brasileiraoEvent.isUserMatch, true, `Semana ${w.weekNumber} deve identificar o confronto do clube do usuário`);
  }

  // Verify EA FC 26 Monthly Calendar Grid (Monday-first 7-column weeks)
  assert.ok(calLib.months.length >= 1, 'Deve gerar grade mensal estilo EA FC 26');
  for (const m of calLib.months) {
    assert.equal(m.cells.length % 7, 0, `Grade mensal de ${m.title} deve ter múltiplo exato de 7 células (Seg–Dom)`);
  }
});

test('Avançar múltiplas temporadas consecutivas (2026 até 2032) mantém sempre 20 clubes na Série A e 32 participantes na Copa do Brasil sem erro', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const windowEnd = Date.UTC(2026, 4, 15, 18, 0, 0);
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2026, windowEnd);

  let state: CareerState = {
    version: '2026.3.0',
    phase: 'active',
    config: TEST_CONFIG,
    temporadaAtual: 2026,
    rodadaAtual: 38,
    janelaAbertaAte: windowEnd,
    clockNowMs: fixtures[fixtures.length - 1].scheduledAt,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_1',
    currentUserName: 'Admin',
    participants: [],
    chat: [],
    clubs,
    players,
    marketPool: [],
    watchlistIds: [],
    auctions: [],
    transfers: [],
    fixtures,
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: windowEnd,
  };

  for (let s = 0; s < 6; s++) {
    state = advanceToNextSeason(state);
    assert.equal(state.clubs.length, 20, `Temporada ${state.temporadaAtual} deve ter 20 clubes na Série A`);
    assert.ok(state.activeCups, `Temporada ${state.temporadaAtual} deve inicializar as copas ativas`);
    assert.equal(
      state.activeCups!.copaDoBrasil.participants.length,
      32,
      `Copa do Brasil ${state.temporadaAtual} deve ter sempre 32 clubes participantes`
    );
    assert.equal(
      state.activeCups!.copaDoBrasil.knockoutTies.length,
      16,
      `Copa do Brasil ${state.temporadaAtual} deve ter 16 confrontos na 3ª Fase (Pré-Oitavas)`
    );
    assert.equal(state.activeCups!.libertadores.groups?.length, 8);
    assert.equal(state.activeCups!.sulAmericana.groups?.length, 8);
  }
});

test('Artilharia e Assistências de todas as novas competições (Libertadores, Copa do Brasil e Sul-Americana) e Calendário Unificado Cronológico CBF 2026', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const prevStandings = computeStandings(clubs, []);
  let cups = createSeasonCupsState(2027, clubs, players, prevStandings);

  // Advance through 10 rounds so Pré-Libertadores, CONMEBOL Group Stage R1..R3, and Copa do Brasil 3ª Fase (Ida & Volta) are played
  for (let r = 1; r <= 10; r++) {
    cups = advanceSeasonCupsForRound(cups, r, clubs, players);
  }

  for (const tourney of [cups.libertadores, cups.copaDoBrasil, cups.sulAmericana]) {
    const stats = computeTournamentStatsLeaders(tourney, players);
    assert.ok(
      stats.totalMatchesPlayed > 0,
      `${tourney.nome} deve ter partidas encerradas contabilizadas (obtido ${stats.totalMatchesPlayed})`
    );
    assert.ok(
      stats.totalGoals > 0,
      `${tourney.nome} deve contabilizar total de gols > 0 (obtido ${stats.totalGoals})`
    );
    assert.ok(
      stats.topScorers.length >= 5,
      `${tourney.nome} deve listar os artilheiros da competição`
    );
    assert.ok(
      stats.topAssists.length >= 5,
      `${tourney.nome} deve listar os líderes de assistências da competição`
    );
    assert.ok(
      stats.topScorers[0].gols >= stats.topScorers[stats.topScorers.length - 1].gols,
      `Artilharia de ${tourney.nome} deve estar ordenada de forma decrescente por gols`
    );
    assert.ok(
      stats.topAssists[0].assistencias >= stats.topAssists[stats.topAssists.length - 1].assistencias,
      `Assistências de ${tourney.nome} deve estar ordenada de forma decrescente`
    );
  }

  // Unified Chronological CBF 2026 Calendar verification
  const windowEnd = Date.UTC(2026, 4, 15, 18, 0, 0);
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2026, windowEnd);
  const cal = buildFullSeasonCalendar({
    temporadaAtual: 2027,
    rodadaAtual: 10,
    clockNowMs: fixtures[9].scheduledAt,
    config: TEST_CONFIG,
    clubs,
    fixtures,
    userClubId: prevStandings[0].clubId,
    activeCups: cups,
  });

  // Strict chronological ordering of all 38 weeks
  for (let i = 1; i < cal.weeks.length; i++) {
    assert.ok(
      cal.weeks[i].scheduledAtMs > cal.weeks[i - 1].scheduledAtMs,
      `Semana ${cal.weeks[i].weekNumber} deve ser estritamente posterior à Semana ${cal.weeks[i - 1].weekNumber}`
    );
  }

  // Official CBF 2026 competition dedication counts across the 38 unified weeks:
  // - 11 Exclusive Brasileirão weeks (S3, S6, S9, S11, S12, S15, S18, S25, S28, S31, S38)
  // - 15 Libertadores weeks in the official CBF calendar (S1, S2, S4, S7, S10, S13, S16, S19, S22, S24, S27, S29, S32, S34, S37)
  // - 9 Copa do Brasil weeks in the official CBF calendar (S5, S8, S14, S17, S23, S26, S30, S33, S35 - Final Única)
  // - 15 Sul-Americana weeks in the official CBF calendar (S4, S7, S10, S13, S16, S19, S20, S21, S22, S24, S27, S29, S32, S34, S36)
  assert.equal(
    cal.weeks.filter((w) => w.cbfDedicationCategory === 'brasileirao_exclusivo').length,
    11
  );
  assert.equal(
    cal.weeks.filter((w) => w.cbfDedicatedCompetitions.includes('libertadores')).length,
    15
  );
  assert.equal(
    cal.weeks.filter((w) => w.cbfDedicatedCompetitions.includes('copa_do_brasil')).length,
    9
  );
  assert.equal(
    cal.weeks.filter((w) => w.cbfDedicatedCompetitions.includes('sul_americana')).length,
    15
  );
});

test('Mata-mata não vem pré-definido antes das fases anteriores, Calendário segue permanência cronológica do clube sem Turno/Returno e Favoritos exibe 2 clubes ativos por elenco e momento', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const windowEnd = Date.UTC(2026, 4, 15, 18, 0, 0);
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2026, windowEnd);
  const standings = computeStandings(clubs, []);

  // 1. At Round 0 (before Group Stage & 3ª Fase occur), knockout brackets MUST be TBD ("A definir"), NEVER pre-defined fake teams!
  const cupsR0 = getOrBuildSeasonCups({
    temporadaAtual: 2026,
    rodadaAtual: 0,
    clubs,
    players,
    activeCups: null,
  });

  const libBracketR0 = getTournamentCompleteBracket(cupsR0.libertadores);
  assert.equal(libBracketR0.preStage.length, 4, 'Pré-Libertadores já sorteada deve ter 4 confrontos reais');
  assert.equal(libBracketR0.preStage.every((t) => !t.isProjected && t.homeClubId && t.awayClubId), true);
  assert.equal(cupsR0.libertadores.groups?.length, 8, 'Libertadores deve ter 8 grupos na Fase de Grupos');
  assert.equal(libBracketR0.oitavas.length, 8);
  assert.equal(libBracketR0.quartas.length, 4);
  assert.equal(libBracketR0.semifinal.length, 2);
  assert.ok(libBracketR0.final);
  for (const tie of [...libBracketR0.oitavas, ...libBracketR0.quartas, ...libBracketR0.semifinal, libBracketR0.final!]) {
    assert.equal(tie.isProjected, true, `Libertadores ${tie.label} não pode estar pré-definido na Rodada 0`);
    assert.equal(tie.homeClubId, '', `Libertadores ${tie.label} deve ter mandante vazio (TBD) antes da fase anterior`);
    assert.equal(tie.awayClubId, '', `Libertadores ${tie.label} deve ter visitante vazio (TBD) antes da fase anterior`);
    assert.ok(tie.homePlaceholder && tie.awayPlaceholder, `Libertadores ${tie.label} deve exibir placeholder descritivo`);
  }

  const sulaBracketR0 = getTournamentCompleteBracket(cupsR0.sulAmericana, cupsR0.libertadores);
  assert.equal(cupsR0.sulAmericana.groups?.length, 8);
  assert.equal(sulaBracketR0.preStage.length, 8);
  for (const tie of [...sulaBracketR0.preStage, ...sulaBracketR0.oitavas, ...sulaBracketR0.quartas, ...sulaBracketR0.semifinal, sulaBracketR0.final!]) {
    assert.equal(tie.isProjected, true, `Sul-Americana ${tie.label} não pode estar pré-definido na Rodada 0`);
    assert.equal(tie.homeClubId, '');
    assert.equal(tie.awayClubId, '');
  }

  const cdbBracketR0 = getTournamentCompleteBracket(cupsR0.copaDoBrasil);
  assert.equal(cdbBracketR0.preStage.length, 16, '3ª Fase da Copa do Brasil já sorteada deve ter 16 confrontos reais');
  assert.equal(cdbBracketR0.preStage.every((t) => !t.isProjected && t.homeClubId && t.awayClubId), true);
  for (const tie of [...cdbBracketR0.oitavas, ...cdbBracketR0.quartas, ...cdbBracketR0.semifinal, cdbBracketR0.final!]) {
    assert.equal(tie.isProjected, true, `Copa do Brasil ${tie.label} não pode estar pré-definido antes da 3ª Fase`);
    assert.equal(tie.homeClubId, '');
    assert.equal(tie.awayClubId, '');
  }

  // 2. For ALL 20 clubs at Round 0:
  //    - Every week has Brasileirão opponent without "Turno" in stageLabel
  //    - w.cupEvents ONLY includes real drawn matches where THAT club actually participates (no unplayed knockouts, no other clubs' games!)
  for (const club of clubs) {
    const cal = buildFullSeasonCalendar({
      temporadaAtual: 2026,
      rodadaAtual: 0,
      clockNowMs: fixtures[0].scheduledAt,
      config: TEST_CONFIG,
      clubs,
      fixtures,
      userClubId: club.id,
      activeCups: cupsR0,
    });

    for (const w of cal.weeks) {
      assert.ok(w.brasileiraoEvent.home && w.brasileiraoEvent.away);
      assert.equal(
        /turno/i.test(w.brasileiraoEvent.stageLabel),
        false,
        `Calendário não deve rotular 1º/2º Turno em stageLabel (${w.brasileiraoEvent.stageLabel})`
      );
      for (const ev of w.cupEvents) {
        assert.equal(ev.isUserMatch, true, `cupEvents de ${club.nomeCurto} só pode conter partidas do próprio clube`);
        assert.ok(ev.home && ev.away && (ev.home.clubId === club.id || ev.away.clubId === club.id));
        // At Round 0, knockout rounds (week >= 14 for CdB, >= 20 for CONMEBOL) have NOT been drawn yet
        if (ev.competitionId === 'copa_do_brasil') {
          assert.ok(w.weekNumber <= 8, 'Na Rodada 0, Copa do Brasil só tem jogos definidos na 3ª Fase (Semanas 5 e 8)');
        } else {
          assert.ok(w.weekNumber <= 19, 'Na Rodada 0, CONMEBOL só tem jogos definidos na Pré e Fase de Grupos');
        }
      }
    }
  }

  // 3. Favorites:
  //    a) Before initial round data loads (rodadaAtual = 0, 0 jogos), must return [] (no premature favorites)
  for (const tourney of [cupsR0.libertadores, cupsR0.sulAmericana, cupsR0.copaDoBrasil]) {
    const preRoundFavs = getTournamentTopFavorites({
      tourney,
      clubs,
      players,
      standings,
      rodadaAtual: 0,
      libertadoresSource: tourney.competitionId === 'sul_americana' ? cupsR0.libertadores : null,
      limit: 2,
    });
    assert.equal(preRoundFavs.length, 0, `${tourney.nome} não deve renderizar favoritos antes da carga da 1ª rodada`);
  }

  //    b) After Round 1+ data loads, strictly 2 favorites per competition, verified in competition table AND standings
  const cupsR1 = advanceSeasonCupsForRound(cupsR0, 1, clubs, players);
  const standingsR1: StandingRow[] = standings.map((row, idx) => ({
    ...row,
    jogos: 1,
    vitorias: idx < 10 ? 1 : 0,
    derrotas: idx < 10 ? 0 : 1,
    pontos: idx < 10 ? 3 : 0,
    forma: idx < 10 ? ['V'] : ['D'],
  }));

  for (const tourney of [cupsR1.libertadores, cupsR1.sulAmericana, cupsR1.copaDoBrasil]) {
    const favs = getTournamentTopFavorites({
      tourney,
      clubs,
      players,
      standings: standingsR1,
      rodadaAtual: 1,
      libertadoresSource: tourney.competitionId === 'sul_americana' ? cupsR1.libertadores : null,
      limit: 2,
    });
    assert.equal(favs.length, 2, `${tourney.nome} deve exibir exatamente 2 favoritos após a 1ª rodada`);
    assert.notEqual(favs[0].participant.id, favs[1].participant.id, 'Os 2 favoritos devem ser clubes distintos');
    assert.ok(favs[0].totalScore >= favs[1].totalScore, 'Favoritos devem estar ordenados por força do elenco + momento');

    const tableIds = new Set<string>([
      ...(tourney.groups ?? []).flatMap((g) => g.standings.map((r) => r.clubId)),
      ...(tourney.preStageTies ?? []).flatMap((t) => [t.homeClubId, t.awayClubId]),
      ...tourney.knockoutTies.flatMap((t) => [t.homeClubId, t.awayClubId]),
    ]);
    for (const f of favs) {
      assert.equal(
        tableIds.has(f.participant.id),
        true,
        `Favorito ${f.participant.nomeCurto} deve existir na tabela/chave ativa da ${tourney.nome}`
      );
    }
  }

  // 4. Advance all 38 rounds -> now Oitavas, Quartas, Semifinais, and Final MUST be populated with real clubs!
  let cupsR38 = cupsR0;
  for (let r = 1; r <= 38; r++) {
    cupsR38 = advanceSeasonCupsForRound(cupsR38, r, clubs, players);
  }
  for (const [name, br] of [
    ['Libertadores', getTournamentCompleteBracket(cupsR38.libertadores)],
    ['Sul-Americana', getTournamentCompleteBracket(cupsR38.sulAmericana, cupsR38.libertadores)],
    ['Copa do Brasil', getTournamentCompleteBracket(cupsR38.copaDoBrasil)],
  ] as const) {
    assert.equal(br.oitavas.every((t) => !t.isProjected && t.homeClubId && t.awayClubId), true, `${name} Oitavas preenchidas após avançar`);
    assert.equal(br.quartas.every((t) => !t.isProjected && t.homeClubId && t.awayClubId), true, `${name} Quartas preenchidas após avançar`);
    assert.equal(br.semifinal.every((t) => !t.isProjected && t.homeClubId && t.awayClubId), true, `${name} Semifinais preenchidas após avançar`);
    assert.ok(br.final && !br.final.isProjected && br.final.homeClubId && br.final.awayClubId, `${name} Final preenchida após avançar`);
  }
});

test('getClubUpcomingMatchesByCompetition retorna a próxima partida de cada competição ativa do clube em ordem cronológica', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const windowEnd = TEST_CONFIG.criadoEm + 24 * 3600_000;
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2026, windowEnd);
  const cupsR0 = createSeasonCupsState(
    2026,
    clubs,
    players,
    computeStandings(clubs, fixtures)
  );

  // 1. Club in Libertadores (group stage) + Copa do Brasil + Brasileirão at Round 3 (next round = 4, which has Libertadores R1 + Brasileirão R4)
  const libGroupClubId = cupsR0.libertadores.groups?.[0]?.clubIds.find((id) =>
    clubs.some((c) => c.id === id)
  );
  assert.ok(libGroupClubId, 'Deve existir clube brasileiro na fase de grupos da Libertadores');

  const cupsR3 = advanceSeasonCupsForRound(
    advanceSeasonCupsForRound(advanceSeasonCupsForRound(cupsR0, 1, clubs, players), 2, clubs, players),
    3,
    clubs,
    players
  );
  const calLibR3 = buildFullSeasonCalendar({
    temporadaAtual: 2026,
    rodadaAtual: 3,
    clockNowMs: fixtures[0].scheduledAt,
    config: TEST_CONFIG,
    clubs,
    fixtures,
    userClubId: libGroupClubId,
    activeCups: cupsR3,
  });

  const upcomingLib = getClubUpcomingMatchesByCompetition(calLibR3, 3);
  const compIdsLib = upcomingLib.map((e) => e.competitionId);
  assert.equal(compIdsLib.includes('libertadores'), true, 'Clube na Libertadores deve ver próxima partida da Libertadores');
  assert.equal(compIdsLib.includes('brasileirao'), true, 'Clube deve ver próxima partida do Brasileirão');
  assert.equal(compIdsLib.includes('sul_americana'), false, 'Clube na Libertadores não deve exibir Sul-Americana');
  // Round 4 has BOTH Libertadores (Matchday 1) and Brasileirão -> Libertadores comes first in tie-break, both before round 5 Copa do Brasil
  assert.equal(upcomingLib[0].competitionId, 'libertadores');
  assert.equal(upcomingLib[0].roundNumber, 4);
  assert.equal(upcomingLib[1].competitionId, 'brasileirao');
  assert.equal(upcomingLib[1].roundNumber, 4);
  for (let i = 1; i < upcomingLib.length; i++) {
    assert.ok(upcomingLib[i].roundNumber >= upcomingLib[i - 1].roundNumber, 'Competições devem vir em ordem cronológica');
  }

  // 2. Club in Sul-Americana (group stage) must see Sul-Americana + Brasileirão, never Libertadores
  const sulaGroupClubId = cupsR0.sulAmericana.groups?.[0]?.clubIds.find((id) =>
    clubs.some((c) => c.id === id)
  );
  assert.ok(sulaGroupClubId, 'Deve existir clube brasileiro na fase de grupos da Sul-Americana');

  const calSulaR3 = buildFullSeasonCalendar({
    temporadaAtual: 2026,
    rodadaAtual: 3,
    clockNowMs: fixtures[0].scheduledAt,
    config: TEST_CONFIG,
    clubs,
    fixtures,
    userClubId: sulaGroupClubId,
    activeCups: cupsR3,
  });

  const upcomingSula = getClubUpcomingMatchesByCompetition(calSulaR3, 3);
  const compIdsSula = upcomingSula.map((e) => e.competitionId);
  assert.equal(compIdsSula.includes('sul_americana'), true, 'Clube na Sul-Americana deve ver próxima partida da Sul-Americana');
  assert.equal(compIdsSula.includes('brasileirao'), true);
  assert.equal(compIdsSula.includes('libertadores'), false, 'Clube na Sul-Americana nunca deve exibir Libertadores');
  assert.equal(upcomingSula[0].competitionId, 'sul_americana');
  assert.equal(upcomingSula[0].roundNumber, 4);
});

test('Chances reais das metas da diretoria acompanham vitórias/derrotas, limites matemáticos e competições/elenco da temporada', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const flamengo = clubs.find((c) => c.id === 'flamengo')!;
  const mirassol = clubs.find((c) => c.id === 'mirassol')!;

  // 1. Pre-season (Round 0): stronger squad (Flamengo) has higher G4 chance than weaker squad (Mirassol)
  const flaPre = computeLeagueGoalRealChancePct({
    club: flamengo,
    targetPos: 4,
    standings: [],
    roundNumber: 0,
  });
  const mirPre = computeLeagueGoalRealChancePct({
    club: mirassol,
    targetPos: 4,
    standings: [],
    roundNumber: 0,
  });
  assert.ok(flaPre.chancePct > mirPre.chancePct, 'Elenco mais forte deve ter maior chance inicial de G4');

  // Helper to construct deterministic standings for a given round
  const makeRow = (clubId: string, clubName: string, pts: number, played: number, sg = 0): StandingRow => ({
    clubId,
    clubName,
    sigla: clubId.slice(0, 3).toUpperCase(),
    slug: clubId,
    jogos: played,
    vitorias: Math.floor(pts / 3),
    empates: pts % 3,
    derrotas: Math.max(0, played - Math.floor(pts / 3) - (pts % 3)),
    golsPro: Math.max(0, 15 + sg),
    golsContra: 15,
    saldoGols: sg,
    pontos: pts,
    aproveitamento: Math.round((pts / Math.max(1, played * 3)) * 100),
    forma: [],
    amarelos: 0,
    vermelhos: 0,
  });

  // 2. Winning increases G4 chance; losing decreases G4 chance
  const standingsMid: StandingRow[] = clubs.map((c, idx) => {
    const pts = c.id === 'flamengo' ? 28 : Math.max(10, 34 - idx);
    return makeRow(c.id, c.nomeCurto, pts, 18, c.id === 'flamengo' ? 6 : 10 - idx);
  }).sort((a, b) => b.pontos - a.pontos || b.saldoGols - a.saldoGols);

  const standingsAfterWin: StandingRow[] = standingsMid
    .map((r) => (r.clubId === 'flamengo' ? { ...r, pontos: r.pontos + 3, jogos: 19, saldoGols: r.saldoGols + 2 } : { ...r, jogos: 19 }))
    .sort((a, b) => b.pontos - a.pontos || b.saldoGols - a.saldoGols);

  const standingsAfterLoss: StandingRow[] = standingsMid
    .map((r) => (r.clubId === 'flamengo' ? { ...r, jogos: 19, saldoGols: r.saldoGols - 2 } : { ...r, pontos: r.pontos + 3, jogos: 19 }))
    .sort((a, b) => b.pontos - a.pontos || b.saldoGols - a.saldoGols);

  const chanceWin = computeLeagueGoalRealChancePct({
    club: flamengo,
    targetPos: 4,
    standings: standingsAfterWin,
    roundNumber: 19,
    matchOutcome: 'V',
  });
  const chanceLoss = computeLeagueGoalRealChancePct({
    club: flamengo,
    targetPos: 4,
    standings: standingsAfterLoss,
    roundNumber: 19,
    matchOutcome: 'D',
  });
  assert.ok(chanceWin.chancePct > chanceLoss.chancePct, 'Vitória deve aumentar e derrota deve reduzir a chance real de G4');

  // 3. Mathematical elimination (0%) and mathematical clinch (100%)
  const otherClubs = clubs.filter((c) => c.id !== 'flamengo');
  const standingsEliminated: StandingRow[] = [
    ...otherClubs.map((c, idx) => makeRow(c.id, c.nomeCurto, idx < 4 ? 65 : 42, 35)),
    makeRow(flamengo.id, flamengo.nomeCurto, 40, 35),
  ].sort((a, b) => b.pontos - a.pontos);
  const elim = computeLeagueGoalRealChancePct({
    club: flamengo,
    targetPos: 4,
    standings: standingsEliminated,
    roundNumber: 35,
  });
  assert.equal(elim.chancePct, 0);
  assert.equal(elim.mathematicallyEliminated, true);

  const standingsClinched: StandingRow[] = [
    makeRow(flamengo.id, flamengo.nomeCurto, 76, 35),
    ...otherClubs.map((c, idx) => makeRow(c.id, c.nomeCurto, idx < 3 ? 66 : 55, 35)),
  ].sort((a, b) => b.pontos - a.pontos);
  const clinched = computeLeagueGoalRealChancePct({
    club: flamengo,
    targetPos: 4,
    standings: standingsClinched,
    roundNumber: 35,
  });
  assert.equal(clinched.chancePct, 100);
  assert.equal(clinched.mathematicallyClinched, true);

  // 4. Tailored objectives adapt to active competitions (Libertadores vs Sul-Americana vs Copa do Brasil), squad strength, and last season finish
  const windowEnd = TEST_CONFIG.criadoEm + 24 * 3600_000;
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2027, windowEnd);
  const prevStandings = computeStandings(clubs, fixtures);
  const cups2027 = createSeasonCupsState(2027, clubs, players, prevStandings);

  const libClubId = cups2027.libertadores.groups?.[0]?.clubIds.find((id) => clubs.some((c) => c.id === id))!;
  const sulaClubId = cups2027.sulAmericana.groups?.[0]?.clubIds.find((id) => clubs.some((c) => c.id === id))!;
  const libClub = clubs.find((c) => c.id === libClubId)!;
  const sulaClub = clubs.find((c) => c.id === sulaClubId)!;

  const libObjectives = buildFreshSeasonObjectives(libClub, 2, {
    allClubs: clubs,
    allPlayers: players,
    activeCups: cups2027,
    temporada: 2027,
  });
  const sulaObjectives = buildFreshSeasonObjectives(sulaClub, 9, {
    allClubs: clubs,
    allPlayers: players,
    activeCups: cups2027,
    temporada: 2027,
  });

  assert.ok(libObjectives.some((o) => o.metaCompeticao === 'libertadores'), 'Clube na Libertadores deve receber meta de Libertadores');
  assert.ok(sulaObjectives.some((o) => o.metaCompeticao === 'sul_americana'), 'Clube na Sul-Americana deve receber meta de Sul-Americana');

  const cupChance = computeCupGoalRealChancePct({
    club: libClub,
    competitionId: 'libertadores',
    targetStage: 'quartas',
    activeCups: cups2027,
    clubXiAvg: 82,
  });
  assert.ok(cupChance.chancePct > 0 && cupChance.chancePct < 100, 'Chance inicial de avançar às Quartas da Libertadores deve ser realista');

  // 5. resolveLiveClubObjectives dynamically enriches saved careers with active cup goal & real %
  const legacySavedClub = {
    ...libClub,
    objetivos: [
      {
        id: `${libClub.id}_obj_pos`,
        titulo: 'Garantir vaga no G4 (Libertadores)',
        descricao: 'Top 4',
        metaPosicao: 4,
        progresso: 50,
        concluido: false,
      },
      {
        id: `${libClub.id}_obj_fin`,
        titulo: 'Equilíbrio Financeiro',
        descricao: 'Caixa positivo',
        metaSaldo: 0,
        progresso: 50,
        concluido: false,
      },
    ],
  };
  const resolved = resolveLiveClubObjectives({
    club: legacySavedClub,
    standings: standingsMid,
    roundNumber: 18,
    temporadaAtual: 2027,
    allClubs: clubs,
    allPlayers: players,
    activeCups: cups2027,
    prevFinalRank: 2,
  });
  assert.equal(resolved.length, 3, 'Deve incluir Brasileirão, Copa/Continental ativa e Equilíbrio Financeiro');
  assert.equal(resolved[1].metaCompeticao, 'libertadores');
});

test('Notificações de janela de leilão no calendário alternam entre Início (R0–R3), Meio (R18–R21) e Próximo Início com jogos cruciais', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const windowEnd = TEST_CONFIG.criadoEm + 24 * 3600_000;
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2027, windowEnd);
  const cups2027 = createSeasonCupsState(2027, clubs, players, computeStandings(clubs, fixtures));
  const libClubId = cups2027.libertadores.groups?.[0]?.clubIds.find((id) => clubs.some((c) => c.id === id)) ?? 'flamengo';

  assert.equal(isMarketAuctionWindowOpen(0), true);
  assert.equal(isMarketAuctionWindowOpen(3), true);
  assert.equal(isMarketAuctionWindowOpen(4), false);
  assert.equal(isMarketAuctionWindowOpen(17), false);
  assert.equal(isMarketAuctionWindowOpen(18), true);
  assert.equal(isMarketAuctionWindowOpen(21), true);
  assert.equal(isMarketAuctionWindowOpen(22), false);
  assert.equal(isMarketAuctionWindowOpen(38), false);

  const makeScheduleForRound = (round: number) => {
    const cal = buildFullSeasonCalendar({
      temporadaAtual: 2027,
      rodadaAtual: round,
      clockNowMs: fixtures[0].scheduledAt,
      config: TEST_CONFIG,
      clubs,
      fixtures,
      userClubId: libClubId,
      activeCups: cups2027,
    });
    return buildMarketAuctionWindowSchedule({
      calendar: cal,
      rodadaAtual: round,
      temporadaAtual: 2027,
      activeClubId: libClubId,
      activeAuctionsCount: 2,
    });
  };

  // Round 1 -> Início Aberta
  const sR1 = makeScheduleForRound(1);
  assert.equal(sR1.activeOrNextWindowId, 'inicio_temporada');
  assert.equal(sR1.status, 'open');
  assert.equal(sR1.isWindowOpen, true);
  assert.equal(sR1.cycleSteps[0].state, 'open');
  assert.equal(sR1.cycleSteps[1].state, 'next');

  // Round 15 -> Mid-season opening soon (3 rounds away) with crucial matches listed
  const sR15 = makeScheduleForRound(15);
  assert.equal(sR15.activeOrNextWindowId, 'meio_temporada');
  assert.equal(sR15.status, 'opening_soon');
  assert.equal(sR15.roundsUntilOpen, 3);
  assert.ok(sR15.crucialMatches.length > 0, 'Deve listar jogos cruciais próximos à janela de meio de temporada');

  // Round 19 -> Mid-season window open
  const sR19 = makeScheduleForRound(19);
  assert.equal(sR19.activeOrNextWindowId, 'meio_temporada');
  assert.equal(sR19.status, 'open');
  assert.equal(sR19.isWindowOpen, true);
  assert.equal(sR19.cycleSteps[0].state, 'completed');
  assert.equal(sR19.cycleSteps[1].state, 'open');

  // Round 25 -> Mid-season closed; next window ONLY at start of 2028
  const sR25 = makeScheduleForRound(25);
  assert.equal(sR25.activeOrNextWindowId, 'proximo_inicio');
  assert.equal(sR25.status, 'closed_until_next_season');
  assert.equal(sR25.isWindowOpen, false);
  assert.equal(sR25.cycleSteps[1].state, 'completed');
  assert.equal(sR25.cycleSteps[2].state, 'next');
  assert.ok(sR25.headline.includes('2028'), 'Deve avisar que a próxima janela só abre no Início de 2028');

  // Inline round markers exist on key auction transition rounds
  assert.ok(sR15.roundAlerts[1] && sR15.roundAlerts[18] && sR15.roundAlerts[21] && sR15.roundAlerts[38]);
});

test('Jogo de volta no mata-mata alinha pênaltis com os clubes invertidos (quem passa tem placar maior nos pênaltis) e todas as finais são jogo único', () => {
  // 1. Regression test for inverted penalties on Leg 2 (e.g. Flamengo home Leg 1, Palmeiras away Leg 1 -> Palmeiras hosts Leg 2 and wins 5-3 on penalties)
  const semiTie: KnockoutTie = {
    id: 'lib_2026_semifinal_1',
    stage: 'semifinal',
    label: 'Semifinal · Chave 1',
    isSingleLeg: false,
    triggerRoundLeg1: 32,
    triggerRoundLeg2: 34,
    homeClubId: 'flamengo',
    awayClubId: 'palmeiras',
    leg1HomeGoals: 2,
    leg1AwayGoals: 1,
    leg2HomeGoals: 0,
    leg2AwayGoals: 1,
    penaltisHome: 3, // Flamengo
    penaltisAway: 5, // Palmeiras (vencedor)
    winnerClubId: 'palmeiras',
    status: 'encerrado',
  };

  const leg1 = getKnockoutTieLegMatchDisplay(semiTie, 1);
  assert.equal(leg1.homeClubId, 'flamengo');
  assert.equal(leg1.awayClubId, 'palmeiras');
  assert.equal(leg1.homeGoals, 2);
  assert.equal(leg1.awayGoals, 1);
  assert.equal(leg1.penaltisHome, undefined, 'Jogo de ida não exibe disputa de pênaltis');
  assert.equal(leg1.penaltisAway, undefined);

  const leg2 = getKnockoutTieLegMatchDisplay(semiTie, 2);
  assert.equal(leg2.homeClubId, 'palmeiras', 'Na volta, o mandante é o Palmeiras');
  assert.equal(leg2.awayClubId, 'flamengo', 'Na volta, o visitante é o Flamengo');
  assert.equal(leg2.homeGoals, 1, 'Gols da volta do Palmeiras');
  assert.equal(leg2.awayGoals, 0, 'Gols da volta do Flamengo');
  assert.equal(leg2.penaltisHome, 5, 'Pênaltis do mandante da volta (Palmeiras) devem ser 5, não invertidos!');
  assert.equal(leg2.penaltisAway, 3, 'Pênaltis do visitante da volta (Flamengo) devem ser 3, não invertidos!');
  assert.ok(
    leg2.penaltisHome! > leg2.penaltisAway!,
    'Clube vencedor nos pênaltis (Palmeiras) deve aparecer com placar maior do seu lado na partida de volta'
  );

  // 2. Verify ALL 3 competitions (Libertadores, Sul-Americana, Copa do Brasil) have single-leg Finals (1 jogo, não 2)
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const windowEnd = TEST_CONFIG.criadoEm + 24 * 3600_000;
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2027, windowEnd);
  const prevStandings = computeStandings(clubs, []);

  let cups = createSeasonCupsState(2027, clubs, players, prevStandings);
  // Before reaching finals, projected Final slots must all be single-leg
  for (const [name, br] of [
    ['Libertadores', getTournamentCompleteBracket(cups.libertadores)],
    ['Sul-Americana', getTournamentCompleteBracket(cups.sulAmericana, cups.libertadores)],
    ['Copa do Brasil', getTournamentCompleteBracket(cups.copaDoBrasil)],
  ] as const) {
    assert.ok(br.final, `${name} deve ter slot de Final`);
    assert.equal(br.final!.isSingleLeg, true, `${name} Final projetada deve ser Jogo Único`);
    assert.equal(br.final!.triggerRoundLeg2, undefined, `${name} Final projetada não pode ter jogo de volta`);
  }

  // Advance full season (1..38) and verify drawn/finished Finals are ALL single-leg
  for (let r = 1; r <= 38; r++) {
    cups = advanceSeasonCupsForRound(cups, r, clubs, players);
  }
  for (const [name, tourney] of [
    ['Libertadores', cups.libertadores],
    ['Sul-Americana', cups.sulAmericana],
    ['Copa do Brasil', cups.copaDoBrasil],
  ] as const) {
    const finals = tourney.knockoutTies.filter((t) => t.stage === 'final');
    assert.equal(finals.length, 1, `${name} deve ter exatamente 1 confronto de Final`);
    assert.equal(finals[0].isSingleLeg, true, `${name} Final oficial deve ser Jogo Único`);
    assert.equal(finals[0].triggerRoundLeg2, undefined, `${name} Final não pode ter triggerRoundLeg2`);
    assert.equal(finals[0].leg2HomeGoals, undefined, `${name} Final não pode ter placar de jogo de volta`);
    assert.ok(tourney.campeaoClubId, `${name} deve definir campeão oficial em jogo único`);
  }

  // 3. Verify calendar schedules Copa do Brasil Final strictly ONCE (1 game, not 2!)
  const cdbFinalistId = cups.copaDoBrasil.knockoutTies.find((t) => t.stage === 'final')!.homeClubId;
  const cal = buildFullSeasonCalendar({
    temporadaAtual: 2027,
    rodadaAtual: 38,
    clockNowMs: fixtures[0].scheduledAt,
    config: TEST_CONFIG,
    clubs,
    fixtures,
    userClubId: cdbFinalistId,
    activeCups: cups,
  });
  const cdbFinalCalEvents = cal.weeks
    .flatMap((w) => w.cupEvents)
    .filter(
      (e) =>
        e.competitionId === 'copa_do_brasil' &&
        e.stageLabel.toLowerCase().includes('grande final')
    );
  assert.equal(cdbFinalCalEvents.length, 1, 'Calendário deve agendar apenas 1 jogo de Final da Copa do Brasil (Jogo Único)');

  // 4. Verify legacy saved 2-leg Copa do Brasil Final normalizes cleanly to single-leg
  const legacyCups = structuredClone(cups);
  const legacyFinal = legacyCups.copaDoBrasil.knockoutTies.find((t) => t.stage === 'final')!;
  legacyFinal.isSingleLeg = false;
  legacyFinal.triggerRoundLeg2 = 37;
  legacyFinal.leg2HomeGoals = 1;
  legacyFinal.leg2AwayGoals = 0;
  const normalized = normalizeSeasonCupsState(legacyCups);
  const normalizedFinal = normalized.copaDoBrasil.knockoutTies.find((t) => t.stage === 'final')!;
  assert.equal(normalizedFinal.isSingleLeg, true, 'Save antigo com Final de 2 jogos deve normalizar para Jogo Único');
  assert.equal(normalizedFinal.triggerRoundLeg2, undefined);
  assert.equal(normalizedFinal.leg2HomeGoals, undefined);

  // 5. Verify calendar Leg 2 penalty display aligns with host/visitor when injected into a tie
  const cupsWithPen = structuredClone(cups);
  const libSemiIdx = cupsWithPen.libertadores.knockoutTies.findIndex((t) => t.stage === 'semifinal');
  if (libSemiIdx >= 0) {
    const targetSemi = cupsWithPen.libertadores.knockoutTies[libSemiIdx];
    cupsWithPen.libertadores.knockoutTies[libSemiIdx] = {
      ...targetSemi,
      isSingleLeg: false,
      triggerRoundLeg1: 32,
      triggerRoundLeg2: 34,
      leg1HomeGoals: 1,
      leg1AwayGoals: 0,
      leg2HomeGoals: 0,
      leg2AwayGoals: 1,
      penaltisHome: 2,
      penaltisAway: 4,
      winnerClubId: targetSemi.awayClubId,
      status: 'encerrado',
    };
    const calPen = buildFullSeasonCalendar({
      temporadaAtual: 2027,
      rodadaAtual: 34,
      clockNowMs: fixtures[0].scheduledAt,
      config: TEST_CONFIG,
      clubs,
      fixtures,
      userClubId: targetSemi.awayClubId,
      activeCups: cupsWithPen,
    });
    const leg2Ev = calPen.weeks
      .flatMap((w) => w.cupEvents)
      .find((e) => e.competitionId === 'libertadores' && e.roundNumber === 34);
    assert.ok(leg2Ev, 'Deve encontrar evento da Volta da Semifinal na Rodada 34');
    assert.equal(leg2Ev!.home?.clubId, targetSemi.awayClubId);
    assert.equal(leg2Ev!.penaltisHome, 4, 'Calendário deve exibir 4 pênaltis para o mandante da volta (vencedor)');
    assert.equal(leg2Ev!.penaltisAway, 2, 'Calendário deve exibir 2 pênaltis para o visitante da volta');
  }
});

test('OVR do clube permanece 100% sincronizado entre Elenco, Modal do Clube, Favoritos (todas competições) e Participantes após evolução, queda, venda ou contratação', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const standings: StandingRow[] = computeStandings(clubs, []).map((row, idx) => ({
    ...row,
    jogos: 5,
    vitorias: idx < 5 ? 4 : 1,
    empates: 1,
    derrotas: idx < 5 ? 0 : 3,
    pontos: idx < 5 ? 13 : 4,
    forma: idx < 5 ? ['V', 'V', 'V', 'E', 'V'] : ['D', 'E', 'D', 'V', 'D'],
  }));

  const targetClub = clubs.find((c) => c.id === 'flamengo') ?? clubs[0];
  const initialCups = getOrBuildSeasonCups({
    temporadaAtual: 2027,
    rodadaAtual: 5,
    clubs,
    players,
    prevSeasonStandings: standings,
  });

  // 1. Baseline: OVR across computeClubEffectiveOverall, getClubInspectionSnapshot, Brasileirão Favorites, and Cup Favorites must match 1-to-1
  const baseOvr = computeClubEffectiveOverall(targetClub, players);
  const baseSnap = getClubInspectionSnapshot(
    targetClub,
    players.filter((p) => p.clubeId === targetClub.id),
    standings,
    2027,
    5,
    clubs,
    players,
    initialCups
  );
  assert.equal(baseSnap.overallTitulares, baseOvr, 'Modal do Clube e computeClubEffectiveOverall devem ter OVR idêntico');

  const braFavsBase = getBrasileiraoTopFavorites({
    clubs,
    players,
    standings,
    rodadaAtual: 5,
    limit: 20,
  });
  const targetBraFavBase = braFavsBase.find((f) => f.participant.id === targetClub.id);
  assert.ok(targetBraFavBase);
  assert.equal(targetBraFavBase!.squadOverall, baseOvr, 'Favoritos do Brasileirão deve exibir exatamente o OVR atual');
  assert.ok(targetBraFavBase!.reasonLabel.includes(`OVR ${baseOvr}`));

  const cdbFavsBase = getTournamentTopFavorites({
    tourney: initialCups.copaDoBrasil,
    clubs,
    players,
    standings,
    rodadaAtual: 5,
    limit: 32,
  });
  const targetCdbFavBase = cdbFavsBase.find((f) => f.participant.id === targetClub.id);
  assert.ok(targetCdbFavBase);
  assert.equal(targetCdbFavBase!.squadOverall, baseOvr, 'Favoritos da Copa do Brasil deve exibir exatamente o OVR atual');

  // 2. Drop individual OVR of all starters by -5 -> club OVR MUST drop everywhere (including synced cups participants!)
  const starterSet = new Set(targetClub.tatica.titulares);
  const playersAfterDrop = players.map((p) =>
    p.clubeId === targetClub.id && starterSet.has(p.id)
      ? { ...p, overall: Math.max(55, p.overall - 5) }
      : p
  );
  const droppedOvr = computeClubEffectiveOverall(targetClub, playersAfterDrop);
  assert.ok(droppedOvr < baseOvr, `Queda individual dos titulares deve reduzir OVR do clube (${baseOvr} -> ${droppedOvr})`);

  const syncedCupsAfterDrop = getOrBuildSeasonCups({
    temporadaAtual: 2027,
    rodadaAtual: 5,
    clubs,
    players: playersAfterDrop,
    activeCups: initialCups,
  });
  const syncedCdbParticipant = syncedCupsAfterDrop.copaDoBrasil.participants.find((p) => p.id === targetClub.id);
  assert.equal(syncedCdbParticipant?.overall, droppedOvr, 'Participante salvo da copa deve sincronizar OVR após queda do elenco');

  const cdbFavAfterDrop = getTournamentTopFavorites({
    tourney: syncedCupsAfterDrop.copaDoBrasil,
    clubs,
    players: playersAfterDrop,
    standings,
    rodadaAtual: 5,
    limit: 32,
  }).find((f) => f.participant.id === targetClub.id);
  assert.equal(cdbFavAfterDrop?.squadOverall, droppedOvr, 'Favoritos ao Título deve refletir imediatamente a queda de OVR');

  // 3. Upgrade starters (simulating star signings / evolution +6) -> club OVR MUST rise everywhere identically!
  const playersAfterBoost = players.map((p) =>
    p.clubeId === targetClub.id && starterSet.has(p.id)
      ? { ...p, overall: Math.min(95, p.overall + 6) }
      : p
  );
  const boostedOvr = computeClubEffectiveOverall(targetClub, playersAfterBoost);
  assert.ok(boostedOvr > baseOvr, `Contratações/evolução devem elevar OVR do clube (${baseOvr} -> ${boostedOvr})`);

  const braFavAfterBoost = getBrasileiraoTopFavorites({
    clubs,
    players: playersAfterBoost,
    standings,
    rodadaAtual: 5,
    limit: 20,
  }).find((f) => f.participant.id === targetClub.id);
  const cdbFavAfterBoost = getTournamentTopFavorites({
    tourney: initialCups.copaDoBrasil,
    clubs,
    players: playersAfterBoost,
    standings,
    rodadaAtual: 5,
    limit: 32,
  }).find((f) => f.participant.id === targetClub.id);
  assert.equal(braFavAfterBoost?.squadOverall, boostedOvr);
  assert.equal(cdbFavAfterBoost?.squadOverall, boostedOvr);
});

test('Aposentadoria realista (goleiro vs linha), aviso explícito na virada de temporada e nenhum jogador some sem venda ou aposentadoria', () => {
  const rng = createRng(12345);

  // 36-year-old elite goalkeeper (e.g. Courtois) must NEVER retire at 36 or 38!
  assert.equal(shouldPlayerRetire({ posicao: 'GOL', overall: 88 }, 36, rng), false);
  assert.equal(shouldPlayerRetire({ posicao: 'GOL', overall: 88 }, 38, rng), false);
  assert.equal(shouldPlayerRetire({ posicao: 'GOL', overall: 80 }, 42, rng), true);

  // Outfield player below 37 must NEVER retire; 40+ retires deterministically
  assert.equal(shouldPlayerRetire({ posicao: 'PE', overall: 79 }, 36, rng), false);
  assert.equal(shouldPlayerRetire({ posicao: 'PE', overall: 74 }, 40, rng), true);

  // End-to-end season transition test:
  const clubs = createInitialClubs();
  const fla = clubs.find((c) => c.id === 'flamengo')!;
  fla.ownerId = 'human_1';
  fla.ownerName = 'Técnico Teste';

  const { players, clubs: clubsWithLineups } = generateAllSquads(clubs);
  const marketPool = generateMarketPool();
  const config = {
    id: 'test_retire_sync',
    nome: 'Liga Teste',
    numHumanos: 1,
    temporadas: 5,
    idioma: 'pt-BR' as const,
    rodadasPorDia: 2 as const,
    horarioRodada1: '19:00',
    horarioRodada2: '21:30',
    fusoHorario: 'America/Sao_Paulo' as const,
    duracaoPartidaMinutos: 12,
    intervaloMinutos: 2,
    janelaInicialHoras: 24,
    duracaoLeilaoHoras: 5,
    antiSnipeMinutos: 5,
    preset: 'Realista' as const,
    nivelBots: 65,
    frequenciaLesoes: 35,
    intensidadeFadiga: 50,
    rigorCartoes: 50,
    aleatoriedade: 40,
    rigorFinanceiro: 55,
    ritmoEvolucao: 50,
    tetoFolhaMultiplicador: 1.3,
    limiteElenco: 32,
    multaRescisoriaMultiplicador: 2.5,
    multiplicadorBilheteria: 1,
    multiplicadorTv: 1,
    multiplicadorPatrocinio: 1,
    criadoEm: Date.now(),
    linkConvite: 'https://test',
  };

  // Place a 39yo veteran (will turn 40 -> guaranteed retirement) and a 35yo elite GK (turns 36 -> must stay!)
  const flaPlayers = players.filter((p) => p.clubeId === fla.id);
  const protectedGkId = flaPlayers.find((p) => p.posicao === 'GOL')!.id;
  const forcedRetireeId = flaPlayers.find((p) => p.id !== protectedGkId && p.posicao !== 'GOL')!.id;

  const preparedPlayers = players.map((p) => {
    if (p.id === forcedRetireeId) {
      return { ...p, nome: 'Veterano Teste', posicao: 'PE' as const, idade: 39, fimContrato: '2026-12' };
    }
    if (p.id === protectedGkId) {
      return { ...p, nome: 'Goleiro Elite Teste', posicao: 'GOL' as const, idade: 35, overall: 88, fimContrato: '2026-12' };
    }
    // Keep everyone else under 36 so ONLY forcedRetireeId retires
    return p.clubeId === fla.id ? { ...p, idade: Math.min(p.idade, 30), fimContrato: '2026-12' } : p;
  });

  const fixtures = generateBrasileiraoSchedule(clubsWithLineups, config, 2026, Date.now());
  const nextState = advanceToNextSeason({
    version: '1.0.0',
    phase: 'active',
    config,
    temporadaAtual: 2026,
    rodadaAtual: 38,
    clockNowMs: Date.now(),
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    janelaAbertaAte: Date.now(),
    currentUserId: 'human_1',
    currentUserName: 'Técnico Teste',
    participants: [],
    chat: [],
    clubs: clubsWithLineups,
    players: preparedPlayers,
    marketPool,
    watchlistIds: [],
    auctions: [],
    incomingOffers: [],
    transfers: [],
    fixtures,
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: Date.now(),
    stateRevision: 1,
  });

  const nextFlaSquad = nextState.players.filter((p) => p.clubeId === fla.id);
  assert.equal(nextFlaSquad.some((p) => p.id === forcedRetireeId), false, 'Atleta de 40 anos deve aposentar');
  const gkAfter = nextFlaSquad.find((p) => p.id === protectedGkId);
  assert.ok(gkAfter, 'Goleiro de 36 anos NÃO pode sumir na virada de temporada');
  assert.equal(gkAfter!.idade, 36);
  const expectedRemainingIds = preparedPlayers
    .filter((p) => p.clubeId === fla.id && p.id !== forcedRetireeId)
    .map((p) => p.id);
  for (const pid of expectedRemainingIds) {
    assert.ok(nextFlaSquad.some((p) => p.id === pid), `Jogador ${pid} não pode sumir sem venda ou aposentadoria`);
  }
  const flaNotifs = getClubNotifications(nextState.notifications, fla.id);
  assert.ok(flaNotifs.length <= MAX_VISIBLE_NOTIFICATIONS, 'Deve respeitar limite de 7 notificações');
  assert.ok(
    flaNotifs.some((n) => n.categoria === 'aposentadoria' && n.mensagem.includes('Veterano Teste') && n.mensagem.includes('40 anos')),
    'Notificação explícita de aposentadoria deve aparecer no início da nova temporada'
  );
});

test('Lista de transferências (marketPool) atualiza idade (+1) e OVR de todos os atletas na virada de temporada', () => {
  const pool = generateMarketPool().slice(0, 80);
  const rng = createRng(998877);
  const evolved = evolveMarketPoolForNextSeason(pool, 2027, 50, rng);

  assert.ok(evolved.length > 0);
  const prevMap = new Map(pool.map((p) => [p.id, p]));
  let ovrChangedCount = 0;

  for (const p of evolved) {
    const before = prevMap.get(p.id)!;
    assert.equal(p.idade, before.idade + 1, `${p.nome} deve envelhecer +1 ano na lista de transferências`);
    assert.equal(p.overallAnterior, before.overall, 'overallAnterior deve guardar o OVR da temporada anterior');
    assert.ok(p.overall - before.overall <= 2, 'Evolução no mercado deve ser equilibrada (máx +2)');
    if (p.overall !== before.overall) ovrChangedCount += 1;
  }

  assert.ok(ovrChangedCount > 0, 'OVRs dos jogadores da lista de transferências devem atualizar ao virar temporada');
});

test('Evolução equilibrada do elenco exige estrutura evoluída e participação em jogos (humanos e bots)', () => {
  const clubs = createInitialClubs();
  const { players } = generateAllSquads(clubs);
  const basePlayer = players[0];

  const makeYoungPlayer = (jogos: number, notaMedia: number, gols: number) => ({
    ...basePlayer,
    posicao: 'ATA' as const,
    idade: 19,
    overall: 72,
    potencial: 86,
    atributos: { ritmo: 76, finalizacao: 74, passe: 70, drible: 75, defesa: 45, fisico: 70, goleiro: 20 },
    stats: { jogos, gols, assistencias: Math.floor(gols / 2), amarelos: 1, vermelhos: 0, notaMedia, minutos: jogos * 85 },
  });

  const evolvedClubHuman = {
    ...clubs[0],
    ownerId: 'human_1',
    infra: { estadioNivel: 4, baseNivel: 5, staffNivel: 5, departamentoMedicoNivel: 4 },
    infraEvolucoes: 2,
  };
  const evolvedClubBot = { ...evolvedClubHuman, ownerId: null };
  const weakInfraClub = {
    ...clubs[0],
    ownerId: 'human_1',
    infra: { estadioNivel: 2, baseNivel: 2, staffNivel: 2, departamentoMedicoNivel: 2 },
    infraEvolucoes: 0,
  };

  const bench0 = computeSeasonPlayerProgression(makeYoungPlayer(0, 0, 0), evolvedClubHuman, 50, createRng(1));
  const bench5 = computeSeasonPlayerProgression(makeYoungPlayer(5, 7.6, 4), evolvedClubHuman, 50, createRng(2));
  assert.equal(bench0.ovrDelta, 0, 'Jovem sem jogos não deve evoluir OVR só pela idade');
  assert.equal(bench5.ovrDelta, 0, 'Jovem com poucos jogos (< 8) não deve evoluir OVR');

  const lowInfraRes = computeSeasonPlayerProgression(makeYoungPlayer(28, 7.4, 14), weakInfraClub, 50, createRng(3));
  assert.equal(lowInfraRes.ovrDelta, 0, 'Sem estrutura evoluída do clube, jovem não deve ganhar OVR');

  const humanStar = computeSeasonPlayerProgression(makeYoungPlayer(30, 7.5, 16), evolvedClubHuman, 50, createRng(4));
  const botStar = computeSeasonPlayerProgression(makeYoungPlayer(30, 7.5, 16), evolvedClubBot, 50, createRng(4));
  assert.ok(humanStar.ovrDelta >= 1 && humanStar.ovrDelta <= 2, `Ganho equilibrado esperado (+1 ou +2), obtido +${humanStar.ovrDelta}`);
  assert.equal(botStar.ovrDelta, humanStar.ovrDelta, 'Regra equilibrada deve valer igualmente para humanos e bots');
});

test('Notificações mantêm estritamente os últimos 7 acontecimentos por clube com variações ricas (lesão, suspensão, diretoria, receitas, janela, próximo jogo)', () => {
  const clubs = createInitialClubs();
  const fla = { ...clubs[0], ownerId: 'user_a', confiancaDiretoria: 42, formaRecente: ['D', 'D', 'D'] as ('V' | 'E' | 'D')[] };
  const pal = { ...clubs[1], ownerId: 'user_b', confiancaDiretoria: 88, formaRecente: ['V', 'V', 'V'] as ('V' | 'E' | 'D')[] };
  const prevFla = { ...fla, confiancaDiretoria: 55 };
  const { players } = generateAllSquads(clubs);
  const p1 = players.find((p) => p.clubeId === fla.id)!;
  const p2 = players.filter((p) => p.clubeId === fla.id)[1];
  const p3 = players.filter((p) => p.clubeId === fla.id)[2];

  const roundNotifs = buildPostRoundClubNotifications({
    club: fla,
    prevClub: prevFla,
    roundNumber: 12,
    temporadaAtual: 2027,
    clockNowMs: 1_700_000_000_000,
    standings: [],
    prevRank: 15,
    newRank: 18,
    roundOutcome: 'D',
    gateRevenue: 0,
    awayTvRevenue: 500_000,
    isMonthlyPayday: true,
    monthlyPayroll: 25_000_000,
    monthlySponsor: 14_000_000,
    incidents: [
      { player: p1, clubId: fla.id, injuredRounds: 3, goals: 0, assists: 0, rating: 6.4 },
      { player: p2, clubId: fla.id, suspendedByYellows: true, suspendedRounds: 1, goals: 0, assists: 0, rating: 6.5 },
      { player: p3, clubId: fla.id, suspendedByRed: true, suspendedRounds: 1, goals: 0, assists: 0, rating: 5.4 },
    ],
    cupAdvances: [{ competitionName: 'CONMEBOL Libertadores', stageName: 'Quartas de Final', competitionId: 'libertadores' }],
    nextMatchNotif: {
      id: `notif_next_match_${fla.id}_2027_r12`,
      titulo: `Próximo jogo: ${fla.nomeCurto} × ${pal.nomeCurto}`,
      mensagem: 'Brasileirão Série A (Rodada 13) · em casa · 19:00 BRT.',
      tipo: 'jogo',
      categoria: 'proximo_jogo',
      clubId: fla.id,
      lida: false,
      timestamp: 1_700_000_000_000,
    },
  });

  const categories = new Set(roundNotifs.map((n) => n.categoria));
  assert.ok(categories.has('lesao'), 'Deve gerar notificação de lesão com jogos fora');
  assert.ok(categories.has('suspensao'), 'Deve gerar notificação de 3º amarelo / expulsão');
  assert.ok(categories.has('diretoria'), 'Deve gerar reação da diretoria por desempenho');
  assert.ok(categories.has('financas'), 'Deve gerar reação da diretoria sobre receitas/finanças');
  assert.ok(categories.has('classificacao'), 'Deve gerar notificação de classificação no mata-mata');
  assert.ok(categories.has('proximo_jogo'), 'Deve gerar notificação do próximo jogo');
  assert.ok(roundNotifs.some((n) => n.categoria === 'lesao' && n.mensagem.includes('3 partida')), 'Notificação de lesão deve informar qtd de jogos fora');

  const staleOld = [
    {
      id: 'notif_old_courtois_2026',
      titulo: 'Reforço confirmado: Thibaut Courtois',
      mensagem: 'Temporada passada',
      tipo: 'sucesso' as const,
      categoria: 'contratacao' as const,
      clubId: fla.id,
      lida: true,
      timestamp: 1_600_000_000_000,
    },
  ];
  const windowNotif = buildMarketWindowSummaryNotification({
    rodadaAtual: 18,
    temporadaAtual: 2027,
    timestamp: 1_700_000_000_500,
  });
  const palNotif = {
    id: 'notif_pal_title',
    titulo: 'Palmeiras Campeão!',
    mensagem: 'Título exclusivo do clube B',
    tipo: 'sucesso' as const,
    categoria: 'titulo' as const,
    clubId: pal.id,
    lida: false,
    timestamp: 1_700_000_000_600,
  };

  const merged = mergeAndPruneNotifications(staleOld, [windowNotif, palNotif, ...roundNotifs], [fla.id, pal.id]);
  const visibleFla = getClubNotifications(merged, fla.id);
  const visiblePal = getClubNotifications(merged, pal.id);

  assert.equal(visibleFla.length, MAX_VISIBLE_NOTIFICATIONS, 'Clube A deve ver exatamente os últimos 7 acontecimentos');
  assert.ok(!visibleFla.some((n) => n.id === 'notif_old_courtois_2026'), 'Notificação antiga da temporada passada deve sair após 7 eventos mais novos');
  assert.ok(!visibleFla.some((n) => n.id === 'notif_pal_title'), 'Clube A não deve ver notificações privadas do Clube B');
  assert.ok(visiblePal.some((n) => n.id === 'notif_pal_title'), 'Clube B deve ver sua própria notificação');
  assert.ok(visiblePal.some((n) => n.categoria === 'janela'), 'Ambos clubes devem ver o resumo global da janela');
});

test('Histórico de transferências exibe somente o clube gerido e transferências de outros clubes (players e bots) aparecem nas Notícias da Liga', () => {
  const fla = { id: 'flamengo', nomeCurto: 'Flamengo' };
  const pal = { id: 'palmeiras', nomeCurto: 'Palmeiras' };

  const transfers = [
    {
      id: 't1',
      playerId: 'p1',
      playerName: 'Péter Gulácsi',
      playerOverall: 82,
      posicao: 'GOL' as const,
      origemClubId: null,
      origemNome: 'Villarreal',
      destinoClubId: 'botafogo',
      destinoNome: 'Botafogo',
      valor: 50_000_000,
      salarioMensal: 900_000,
      temporada: 2028,
      rodada: 2,
      timestamp: 1000,
    },
    {
      id: 't2',
      playerId: 'p2',
      playerName: 'Thibaut Courtois',
      playerOverall: 89,
      posicao: 'GOL' as const,
      origemClubId: null,
      origemNome: 'Real Madrid',
      destinoClubId: 'flamengo',
      destinoNome: 'Flamengo',
      valor: 150_300_000,
      salarioMensal: 2_500_000,
      temporada: 2028,
      rodada: 1,
      timestamp: 2000,
    },
    {
      id: 't3',
      playerId: 'p3',
      playerName: 'Joaquin Freitas',
      playerOverall: 76,
      posicao: 'ATA' as const,
      origemClubId: 'flamengo',
      origemNome: 'Flamengo',
      destinoClubId: 'ext_juventus',
      destinoNome: 'Juventus',
      valor: 45_000_000,
      salarioMensal: 400_000,
      temporada: 2028,
      rodada: 3,
      timestamp: 3000,
    },
    {
      id: 't4',
      playerId: 'p4',
      playerName: 'Julián Álvarez',
      playerOverall: 87,
      posicao: 'ATA' as const,
      origemClubId: null,
      origemNome: 'Atlético de Madrid',
      destinoClubId: 'palmeiras',
      destinoNome: 'Palmeiras',
      valor: 210_000_000,
      salarioMensal: 3_000_000,
      temporada: 2028,
      rodada: 4,
      timestamp: 4000,
    },
  ];

  const flaHistory = filterClubTransferHistory(transfers, fla);
  assert.deepEqual(
    flaHistory.map((t) => t.id),
    ['t2', 't3'],
    'Flamengo deve ver somente suas próprias contratações e vendas no Histórico'
  );

  const palHistory = filterClubTransferHistory(transfers, pal);
  assert.deepEqual(
    palHistory.map((t) => t.id),
    ['t4'],
    'Outro player (Palmeiras) deve ver somente suas próprias movimentações'
  );

  const leagueNews = buildLeagueNewsFeed(
    [
      {
        id: 'news_r4',
        rodada: 4,
        categoria: 'Rodada',
        titulo: 'Rodada 4 concluída',
        resumo: 'Resumo da rodada.',
        timestamp: 3500,
      },
    ],
    transfers,
    fla,
    8
  );

  assert.ok(
    leagueNews.some((n) => n.categoria === 'Mercado' && n.titulo.includes('Botafogo') && n.titulo.includes('Péter Gulácsi')),
    'Contratação de clube bot (Botafogo) deve aparecer em Notícias da Liga'
  );
  assert.ok(
    leagueNews.some((n) => n.categoria === 'Mercado' && n.titulo.includes('Palmeiras') && n.titulo.includes('Julián Álvarez')),
    'Contratação de outro player (Palmeiras) deve aparecer em Notícias da Liga'
  );
  assert.ok(
    !leagueNews.some((n) => n.id === 'news_other_trf_t2' || n.id === 'news_other_trf_t3'),
    'Transferências do próprio clube não são duplicadas como transferência de outro clube'
  );
});

test('Bots contratam inteligentemente de acordo com caixa e precisão no elenco durante a janela aberta e publicam em Notícias da Liga', () => {
  const clubs = createInitialClubs().map((c) =>
    c.id === 'flamengo' ? { ...c, ownerId: 'user_1', ownerName: 'Renato' } : { ...c, ownerId: null, ownerName: null }
  );
  const { clubs: hydratedClubs, players } = generateAllSquads(clubs);
  const marketPool = generateMarketPool();
  const nowMs = Date.now();
  const fixtures = generateBrasileiraoSchedule(hydratedClubs, TEST_CONFIG, 2026, nowMs + 24 * 3600_000);
  const standings = computeStandings(hydratedClubs, fixtures);

  // Remove Palmeiras's starting forwards (ATA) to create an explicit positional need
  const palmeirasPlayers = players.filter((p) => p.clubeId === 'palmeiras');
  const removedAtaIds = new Set(
    palmeirasPlayers
      .filter((p) => p.posicao === 'ATA')
      .map((p) => p.id)
  );
  const trimmedPlayers = players.filter((p) => !removedAtaIds.has(p.id));
  const needs = analyzeBotClubSquadNeeds(
    hydratedClubs.find((c) => c.id === 'palmeiras')!,
    trimmedPlayers.filter((p) => p.clubeId === 'palmeiras')
  );
  assert.equal(needs[0]?.posicao, 'ATA', 'Palmeiras sem centroavantes deve ter ATA como prioridade máxima');
  assert.ok((needs[0]?.needScore ?? 0) >= 30, 'Urgência de contratação para posição sem titular deve ser alta');

  const baseState: CareerState = {
    version: '3.0.0',
    phase: 'active' as const,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    clockNowMs: nowMs,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    janelaAbertaAte: nowMs + 24 * 3600_000,
    currentUserId: 'user_1',
    currentUserName: 'Renato',
    observerMode: false,
    clubs: hydratedClubs,
    players: trimmedPlayers,
    marketPool,
    auctions: [],
    incomingOffers: [],
    fixtures,
    standingsPreviousOrder: {},
    transfers: [],
    seasonHistory: [],
    news: [],
    notifications: [],
    participants: [],
    chat: [],
    adminLogs: [],
    watchlistIds: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: nowMs,
    config: TEST_CONFIG,
  };

  const afterBotWindow = runIntelligentBotTransferStep(baseState, {
    maxOpenAuctions: 3,
    maxBids: 1,
    seedOffset: 11,
  });

  assert.equal(
    afterBotWindow.transfers.length,
    0,
    'Nenhuma oferta de bot pode pular o leilão com contratação direta instantânea'
  );
  assert.equal(
    afterBotWindow.auctions.length,
    3,
    'Todas as ofertas dos bots durante a janela aberta devem abrir leilões públicos sem exceção'
  );
  for (const auc of afterBotWindow.auctions) {
    assert.equal(auc.status, 'ativo', 'Leilão aberto pelo bot deve começar ativo para disputa');
    assert.equal(auc.lanceAtual.isBot, true, 'Lance inicial deve ser marcado como Bot IA');
    const bidderClub = afterBotWindow.clubs.find((c) => c.id === auc.lanceAtual.clubId);
    assert.ok(bidderClub, 'Clube bot ofertante deve existir');
    assert.equal(bidderClub.ownerId, null, 'Somente clubes bots devem ser controlados pelo motor automático');
    assert.ok(bidderClub.caixa >= bidderClub.caixaReservado, 'Caixa reservado nunca pode superar o caixa do bot');
    assert.ok(bidderClub.caixaReservado >= auc.lanceAtual.valorTransferencia, 'Lance inicial do bot deve reservar o caixa');
    assert.ok(
      afterBotWindow.marketPool.some((p) => p.id === auc.playerId),
      'Jogador em leilão deve continuar visível no mercado para todos os players cobrirem o lance'
    );
  }

  const botNewsItems = afterBotWindow.news.filter(
    (n) => n.categoria === 'Mercado' && n.titulo.startsWith('[BOT]')
  );
  assert.equal(
    botNewsItems.length,
    3,
    'Todos os leilões abertos por bots devem ser publicados nas notícias da liga com tag [BOT]'
  );
});

test('100% dos clubes sul-americanos da Libertadores e Sul-Americana possuem bandeira nacional oficial SVG (ISO 4:3)', () => {
  const allForeignClubs = [...LIBERTADORES_2026_FOREIGN_CLUBS, ...SUL_AMERICANA_2026_FOREIGN_CLUBS];
  assert.ok(allForeignClubs.length >= 40, 'Pool sul-americano deve conter clubes da Libertadores e Sul-Americana');

  for (const club of allForeignClubs) {
    const isoByPais = resolveNationFlagCode(club.pais, club.bandeira);
    assert.ok(
      isoByPais && isoByPais.length === 2,
      `Clube sul-americano ${club.nome} (${club.pais} / ${club.bandeira}) deve resolver código ISO oficial de 2 letras, obteve: ${isoByPais}`
    );
  }
});

test('Brasileirão possui mando de campo 100% equilibrado no 1º e 2º turno (9 ou 10 jogos em casa por turno) e migra saves antigos', () => {
  const clubs = createInitialClubs();
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2026, Date.now());
  assert.equal(fixtures.length, 380, 'Devem existir 380 partidas no Brasileirão');

  for (const club of clubs) {
    const t1Home = fixtures.filter((f) => f.rodada <= 19 && f.homeClubId === club.id).length;
    const t1Away = fixtures.filter((f) => f.rodada <= 19 && f.awayClubId === club.id).length;
    const t2Home = fixtures.filter((f) => f.rodada >= 20 && f.homeClubId === club.id).length;
    const t2Away = fixtures.filter((f) => f.rodada >= 20 && f.awayClubId === club.id).length;

    assert.ok(
      t1Home === 9 || t1Home === 10,
      `${club.nomeCurto} deve ter 9 ou 10 jogos em casa no 1º turno, mas teve ${t1Home}`
    );
    assert.equal(t1Home + t1Away, 19, `${club.nomeCurto} deve jogar 19 rodadas no 1º turno`);
    assert.ok(
      t2Home === 9 || t2Home === 10,
      `${club.nomeCurto} deve ter 9 ou 10 jogos em casa no 2º turno, mas teve ${t2Home}`
    );
    assert.equal(t1Home + t2Home, 19, `${club.nomeCurto} deve ter exatamente 19 jogos em casa na temporada`);
    assert.equal(t1Away + t2Away, 19, `${club.nomeCurto} deve ter exatamente 19 jogos fora na temporada`);
  }

  // Test migration of a legacy unbalanced schedule where a club had 19 home games in Turno 1
  const targetClubId = 'flamengo';
  const legacyFixtures = fixtures.map((f) => {
    const isT1 = f.rodada <= 19;
    if (isT1 && f.awayClubId === targetClubId) {
      return { ...f, homeClubId: f.awayClubId, awayClubId: f.homeClubId };
    }
    if (!isT1 && f.homeClubId === targetClubId) {
      return { ...f, homeClubId: f.awayClubId, awayClubId: f.homeClubId };
    }
    return f;
  });
  const migrated = ensureBalancedBrasileiraoFixtures(legacyFixtures);
  const migratedT1Home = migrated.filter((f) => f.rodada <= 19 && f.homeClubId === targetClubId).length;
  const migratedT2Home = migrated.filter((f) => f.rodada >= 20 && f.homeClubId === targetClubId).length;
  assert.ok(
    migratedT1Home === 9 || migratedT1Home === 10,
    `Save antigo migrado deve equilibrar 1º turno do Flamengo (9 ou 10 em casa, obteve ${migratedT1Home})`
  );
  assert.ok(
    migratedT2Home === 9 || migratedT2Home === 10,
    `Save antigo migrado deve equilibrar 2º turno do Flamengo (9 ou 10 em casa, obteve ${migratedT2Home})`
  );
});

test('Jogo Ao Vivo é 100% sincronizado com a próxima partida de todos os campeonatos (Libertadores, Sul-Americana, Copa do Brasil e Brasileirão) para todos os players', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const nowMs = Date.now();
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2026, nowMs);
  let cups = getOrBuildSeasonCups({
    temporadaAtual: 2026,
    rodadaAtual: 0,
    clubs,
    players,
  });

  // 1. Round 1 & 2 trigger Pré-Libertadores (e.g. Botafogo, Bahia)
  const { cupFixtures: pendingPreLib } = buildPendingCupLiveFixturesForRound({
    temporadaAtual: 2026,
    rodadaAtual: 0,
    roundNumber: 1,
    clubs,
    players,
    fixtures,
    activeCups: cups,
    careerId: 'test_career',
  });
  assert.equal(pendingPreLib.length, 4, 'Rodada 1 deve gerar os 4 jogos de ida da Pré-Libertadores');

  // Advance cups to Round 3 so Pré-Libertadores finishes and Group Stage is ready at Round 4
  cups = advanceSeasonCupsForRound(cups, 3, clubs, players);

  // 2. Round 4 triggers Group Stage Round 1 of Libertadores (e.g. Flamengo, Palmeiras) AND Sul-Americana (e.g. Cruzeiro, Vasco)
  const { cupFixtures: pendingR4 } = buildPendingCupLiveFixturesForRound({
    temporadaAtual: 2026,
    rodadaAtual: 3,
    roundNumber: 4,
    clubs,
    players,
    fixtures,
    activeCups: cups,
    careerId: 'test_career',
  });
  assert.equal(
    pendingR4.length,
    32,
    `Rodada 4 deve gerar 32 partidas ao vivo da Libertadores (16) e Sul-Americana (16), gerou ${pendingR4.length}`
  );

  // Check that Flamengo (Libertadores) and Cruzeiro (Sul-Americana) both have their live continental match ready
  const flaMatch = pendingR4.find(
    (f) => f.homeClubId === 'flamengo' || f.awayClubId === 'flamengo'
  );
  const cruMatch = pendingR4.find(
    (f) => f.homeClubId === 'cruzeiro' || f.awayClubId === 'cruzeiro'
  );
  assert.ok(flaMatch, 'Flamengo deve ter partida ao vivo da CONMEBOL Libertadores na janela da Rodada 4');
  assert.equal(flaMatch.competitionId, 'libertadores');
  assert.equal(flaMatch.competitionName, 'CONMEBOL Libertadores 2026');

  assert.ok(cruMatch, 'Cruzeiro deve ter partida ao vivo da Copa Sul-Americana na janela da Rodada 4');
  assert.equal(cruMatch.competitionId, 'sul_americana');
  assert.equal(cruMatch.competitionName, 'Copa Sul-Americana 2026');

  // Verify foreign opponent can be resolved with a full 18-player squad and 11 starters and simulated in 2D engine
  const homeRes = resolveAnyClubAndSquadForLiveMatch(
    flaMatch.homeClubId,
    clubs,
    players,
    cups,
    2026
  );
  const awayRes = resolveAnyClubAndSquadForLiveMatch(
    flaMatch.awayClubId,
    clubs,
    players,
    cups,
    2026
  );
  assert.ok(homeRes && awayRes, 'Ambos os clubes devem ser resolvidos');
  assert.equal(homeRes.club.tatica.titulares.length, 11, 'Mandante continental deve ter 11 titulares');
  assert.equal(awayRes.club.tatica.titulares.length, 11, 'Visitante continental deve ter 11 titulares');
  assert.ok(homeRes.squad.length >= 18 && awayRes.squad.length >= 18, 'Ambos os clubes devem ter elenco completo para campo 2D');

  const simResult = simulateMatch({
    fixtureId: flaMatch.id,
    seed: flaMatch.seed,
    homeClub: homeRes.club,
    awayClub: awayRes.club,
    homeSquad: homeRes.squad,
    awaySquad: awayRes.squad,
    config: TEST_CONFIG,
    roundNumber: 4,
  });
  assert.ok(simResult.events.length > 10, 'Partida da Libertadores deve gerar eventos 2D completos');

  // Apply live cup fixtures to SeasonCupsState and verify they transition to encerrado
  const simulatedR4 = pendingR4.map((f) =>
    f.id === flaMatch.id ? { ...f, status: 'encerrado' as const, result: simResult } : f
  );
  const updatedCups = applyLiveCupFixturesToSeasonCups(cups, 4, simulatedR4, clubs, players);
  const { cupFixtures: remainingPendingR4 } = buildPendingCupLiveFixturesForRound({
    temporadaAtual: 2026,
    rodadaAtual: 3,
    roundNumber: 4,
    clubs,
    players,
    fixtures,
    activeCups: updatedCups,
    careerId: 'test_career',
  });
  assert.equal(
    remainingPendingR4.length,
    0,
    'Após concluir a partida ao vivo da copa, a próxima partida da rodada passa a ser o Brasileirão'
  );

  // 3. Also verify Copa do Brasil Round 5 live match synchronization (3ª Fase — Ida)
  const { cupFixtures: pendingR5 } = buildPendingCupLiveFixturesForRound({
    temporadaAtual: 2026,
    rodadaAtual: 4,
    roundNumber: 5,
    clubs,
    players,
    fixtures,
    activeCups: updatedCups,
    careerId: 'test_career',
  });
  assert.equal(pendingR5.length, 16, 'Rodada 5 deve gerar os 16 confrontos ao vivo da Copa do Brasil');
  assert.equal(pendingR5[0].competitionId, 'copa_do_brasil');
});

test('Sistema automático de premiações nas 4 competições (Brasileirão, Libertadores, Copa do Brasil, Sul-Americana) é proporcional, sem duplicidade e equilibrado', () => {
  // 1. Hierarchical & strictly proportional prize scales
  assert.ok(
    LIBERTADORES_PRIZES.campeao > COPA_DO_BRASIL_PRIZES.campeao &&
      COPA_DO_BRASIL_PRIZES.campeao > SUL_AMERICANA_PRIZES.campeao,
    'Premiação de título deve respeitar hierarquia Libertadores > Copa do Brasil > Sul-Americana'
  );
  assert.ok(
    LIBERTADORES_PRIZES.campeao > LIBERTADORES_PRIZES.vice &&
      LIBERTADORES_PRIZES.vice > LIBERTADORES_PRIZES.semifinal &&
      LIBERTADORES_PRIZES.semifinal > LIBERTADORES_PRIZES.quartas &&
      LIBERTADORES_PRIZES.quartas > LIBERTADORES_PRIZES.oitavas,
    'Premiações da Libertadores devem crescer progressivamente por fase até o campeão'
  );
  assert.ok(
    COPA_DO_BRASIL_PRIZES.campeao > COPA_DO_BRASIL_PRIZES.vice &&
      COPA_DO_BRASIL_PRIZES.vice > COPA_DO_BRASIL_PRIZES.semifinal &&
      COPA_DO_BRASIL_PRIZES.semifinal > COPA_DO_BRASIL_PRIZES.quartas &&
      COPA_DO_BRASIL_PRIZES.quartas > COPA_DO_BRASIL_PRIZES.oitavas &&
      COPA_DO_BRASIL_PRIZES.oitavas > COPA_DO_BRASIL_PRIZES.terceiraFase,
    'Premiações da Copa do Brasil devem crescer progressivamente da 3ª fase ao campeão'
  );
  assert.ok(
    SUL_AMERICANA_PRIZES.campeao > SUL_AMERICANA_PRIZES.vice &&
      SUL_AMERICANA_PRIZES.vice > SUL_AMERICANA_PRIZES.semifinal &&
      SUL_AMERICANA_PRIZES.semifinal > SUL_AMERICANA_PRIZES.quartas &&
      SUL_AMERICANA_PRIZES.quartas > SUL_AMERICANA_PRIZES.oitavas,
    'Premiações da Sul-Americana devem crescer progressivamente até o campeão'
  );
  for (let rank = 1; rank < 20; rank++) {
    assert.ok(
      BRASILEIRAO_PLACEMENT_PRIZES[rank] > BRASILEIRAO_PLACEMENT_PRIZES[rank + 1],
      `Premiação do Brasileirão ${rank}º lugar deve ser maior que ${rank + 1}º`
    );
  }

  // 2. Full 38-round progression across all 3 cups credits group participation, wins, knockout stages, vice, and champion idempotently
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const initialStandings = computeStandings(clubs, []);
  let cups = createSeasonCupsState(2027, clubs, players, initialStandings);
  let settledClubs: typeof clubs = clubs.map((c) => ({ ...c, caixa: 50_000_000, financasHistorico: [] }));

  for (let r = 1; r <= 37; r++) {
    cups = advanceSeasonCupsForRound(cups, r, settledClubs, players);
    const step = settleCupPrizesAndTrophies({
      clubs: settledClubs,
      activeCups: cups,
      temporadaAtual: 2027,
      roundNumber: r,
      clockNowMs: 1_000_000 + r * 10_000,
    });
    settledClubs = step.clubs;
    cups = step.activeCups;
  }

  // Calling settleCupPrizesAndTrophies a second time for Round 37 MUST be a strict no-op (zero duplicates)
  const repeatStep = settleCupPrizesAndTrophies({
    clubs: settledClubs,
    activeCups: cups,
    temporadaAtual: 2027,
    roundNumber: 37,
    clockNowMs: 1_999_000,
  });
  for (let i = 0; i < settledClubs.length; i++) {
    assert.equal(repeatStep.clubs[i].caixa, settledClubs[i].caixa, 'Premiação de copas não pode ser paga em duplicidade');
    assert.equal(
      repeatStep.clubs[i].financasHistorico.length,
      settledClubs[i].financasHistorico.length,
      'Histórico financeiro não pode receber lançamentos duplicados'
    );
  }

  // Verify Brasileirão placement prize idempotency as well
  const firstPlaceClub = settledClubs[0];
  const bra1 = settleBrasileiraoPlacementPrizeForClub({
    club: firstPlaceClub,
    rank: 1,
    temporadaAtual: 2027,
    roundNumber: 38,
    clockNowMs: 2_000_000,
  });
  assert.equal(bra1.amountAwarded, BRASILEIRAO_PLACEMENT_PRIZES[1]);
  const braRepeat = settleBrasileiraoPlacementPrizeForClub({
    club: bra1.club,
    rank: 1,
    temporadaAtual: 2027,
    roundNumber: 38,
    clockNowMs: 2_000_500,
  });
  assert.equal(braRepeat.amountAwarded, 0, 'Premiação final do Brasileirão não pode duplicar');
  assert.equal(braRepeat.club.caixa, bra1.club.caixa);

  // Verify Série A Copa do Brasil participants received progressive stage prizes
  const cdbChamp = settledClubs.find((c) => c.id === cups.copaDoBrasil.campeaoClubId);
  if (cdbChamp) {
    const cdbPrizeRecords = cdbChamp.financasHistorico.filter(
      (rec) => rec.categoria === 'Premiação' && rec.descricao.includes('Copa do Brasil')
    );
    assert.ok(cdbPrizeRecords.length >= 5, 'Campeão da Copa do Brasil deve registrar premiações progressivas das fases até o título');
  }
});

test('Rebalanceamento EA FC 26: valores de mercado e salários escalam por OVR/idade/posição preservando premiações oficiais', () => {
  // 1. Competition prizes and board bonuses remain strictly unchanged
  assert.equal(BRASILEIRAO_PLACEMENT_PRIZES[1], 32_000_000);
  assert.equal(BRASILEIRAO_PLACEMENT_PRIZES[20], 2_000_000);
  assert.equal(LIBERTADORES_PRIZES.campeao, 30_000_000);
  assert.equal(COPA_DO_BRASIL_PRIZES.campeao, 26_000_000);
  assert.equal(SUL_AMERICANA_PRIZES.campeao, 16_500_000);
  assert.equal(SEASON_GOAL_BONUS_BY_RANK[1], 70_000_000);

  // 2. Market valuations stay realistic relative to competition prizes & club budgets
  const pool = generateMarketPool();
  const avgVal = (minOvr: number, maxOvr: number) => {
    const sub = pool.filter((p) => p.overall >= minOvr && p.overall <= maxOvr);
    assert.ok(sub.length > 0, `Pool deve conter atletas ${minOvr}-${maxOvr}`);
    return sub.reduce((s, p) => s + p.valorMercado, 0) / sub.length;
  };
  const avg68_71 = avgVal(68, 71);
  const avg72_75 = avgVal(72, 75);
  const avg76_79 = avgVal(76, 79);
  const avg80_83 = avgVal(80, 83);
  const avg84_87 = avgVal(84, 87);
  const avg88_92 = avgVal(88, 92);

  assert.ok(avg68_71 >= 6_000_000 && avg68_71 <= 18_000_000, `OVR 68-71 médio deve estar entre 6M e 18M (obtido ${avg68_71})`);
  assert.ok(avg72_75 >= 16_000_000 && avg72_75 <= 38_000_000, `OVR 72-75 médio deve estar entre 16M e 38M (obtido ${avg72_75})`);
  assert.ok(avg76_79 >= 35_000_000 && avg76_79 <= 75_000_000, `OVR 76-79 médio deve estar entre 35M e 75M (obtido ${avg76_79})`);
  assert.ok(avg80_83 > avg76_79 * 1.4 && avg84_87 > avg80_83 * 1.4 && avg88_92 > avg84_87 * 1.25);

  // 3. Elite OVR 87+ stars carry heavy monthly wage commitments (EA FC 26 star premium)
  const star88 = recalculatePlayerValue(88, 25, 91, 'ATA', 'Estrela Teste', 'Premier League');
  const mid75 = recalculatePlayerValue(75, 25, 78, 'MC', 'Titular Série A', 'Brasileirão Série A');
  assert.ok(star88.salarioMensal >= 2_500_000, `Craque OVR 88 deve exigir salário alto (obtido ${star88.salarioMensal})`);
  assert.ok(star88.salarioMensal > mid75.salarioMensal * 6, 'Salário de craque 88 deve pesar muito mais que titular 75 na folha');
});

test('Auditoria Financeira EA FC 26: 5 cenários sazonais completos (campeão gastador, campeão sustentável, sem títulos, clube pequeno e venda para equilíbrio)', () => {
  const { clubs: baseClubs, players: basePlayers } = generateAllSquads(createInitialClubs());
  const now = Date.now();

  const runFullSeasonScenario = (opts: {
    targetClubId: string;
    extraTransferSpend?: number;
    extraSalaryPerMonth?: number;
    transferSalesRevenue?: number;
    salaryReductionPerMonth?: number;
    forceChampion?: boolean;
    forceLowFinish?: boolean;
  }) => {
    const scenarioClubs = baseClubs.map((c) =>
      c.id === opts.targetClubId ? { ...c, ownerId: 'user_audit', ownerName: 'Auditor' } : { ...c, ownerId: null, ownerName: null }
    );
    let scenarioPlayers = basePlayers.map((p) => ({ ...p }));

    // Apply upfront roster/transfer adjustments before Round 1
    if (opts.extraSalaryPerMonth && opts.extraSalaryPerMonth > 0) {
      const targetFirst = scenarioPlayers.find((p) => p.clubeId === opts.targetClubId);
      if (targetFirst) {
        targetFirst.salarioMensal += opts.extraSalaryPerMonth;
      }
    }
    if (opts.salaryReductionPerMonth && opts.salaryReductionPerMonth > 0) {
      let remainingCut = opts.salaryReductionPerMonth;
      for (const p of scenarioPlayers) {
        if (p.clubeId === opts.targetClubId && remainingCut > 0) {
          const cut = Math.min(Math.max(0, p.salarioMensal - 60_000), remainingCut);
          p.salarioMensal -= cut;
          remainingCut -= cut;
        }
      }
    }

    const startClubs = scenarioClubs.map((c) => {
      if (c.id !== opts.targetClubId) return c;
      const hist = [...c.financasHistorico];
      let caixa = c.caixa;
      if (opts.extraTransferSpend && opts.extraTransferSpend > 0) {
        caixa -= opts.extraTransferSpend;
        hist.unshift({
          id: `audit_spend_${c.id}`,
          temporada: 2026,
          rodada: 0,
          categoria: 'Transferências',
          tipo: 'despesa',
          valor: opts.extraTransferSpend,
          descricao: 'Contratações pesadas na janela',
          timestamp: now,
        });
      }
      if (opts.transferSalesRevenue && opts.transferSalesRevenue > 0) {
        caixa += opts.transferSalesRevenue;
        hist.unshift({
          id: `audit_sale_${c.id}`,
          temporada: 2026,
          rodada: 0,
          categoria: 'Transferências',
          tipo: 'receita',
          valor: opts.transferSalesRevenue,
          descricao: 'Venda estratégica de atletas para equilibrar contas',
          timestamp: now,
        });
      }
      return { ...c, caixa, financasHistorico: hist };
    });

    const fixtures = generateBrasileiraoSchedule(startClubs, TEST_CONFIG, 2026, now);
    let state: CareerState = {
      version: '3.0.0',
      phase: 'active',
      temporadaAtual: 2026,
      rodadaAtual: 0,
      clockNowMs: now,
      clockPaused: false,
      clockSpeedMultiplier: 1,
      janelaAbertaAte: now,
      currentUserId: 'user_audit',
      currentUserName: 'Auditor',
      observerMode: false,
      clubs: startClubs,
      players: scenarioPlayers,
      marketPool: [],
      auctions: [],
      incomingOffers: [],
      fixtures,
      standingsPreviousOrder: {},
      transfers: [],
      seasonHistory: [],
      news: [],
      notifications: [],
      participants: [],
      chat: [],
      adminLogs: [],
      watchlistIds: [],
      activeMatchFixtureId: null,
      liveMatchStartedAtMs: null,
      liveCommands: {},
      lastSavedAt: now,
      config: TEST_CONFIG,
    };

    for (let r = 1; r <= 38; r++) {
      const st = computeStandings(state.clubs, state.fixtures);
      const rankMap = new Map(st.map((row, idx) => [row.clubId, idx + 1]));
      const roundFix = state.fixtures.filter((f) => f.rodada === r);
      const results = new Map();
      for (const f of roundFix) {
        const h = state.clubs.find((c) => c.id === f.homeClubId)!;
        const a = state.clubs.find((c) => c.id === f.awayClubId)!;
        const sim = simulateMatch({
          fixtureId: f.id,
          seed: f.seed,
          homeClub: h,
          awayClub: a,
          homeSquad: state.players.filter((p) => p.clubeId === h.id),
          awaySquad: state.players.filter((p) => p.clubeId === a.id),
          config: TEST_CONFIG,
          homeRank: rankMap.get(h.id) ?? 10,
          awayRank: rankMap.get(a.id) ?? 10,
          roundNumber: r,
        });

        // Deterministic sporting outcome overrides to isolate the financial scenarios cleanly
        if (opts.forceChampion && (f.homeClubId === opts.targetClubId || f.awayClubId === opts.targetClubId)) {
          const isHome = f.homeClubId === opts.targetClubId;
          results.set(f.id, {
            ...sim,
            homeGoals: isHome ? 3 : 0,
            awayGoals: isHome ? 0 : 3,
          });
        } else if (opts.forceLowFinish && (f.homeClubId === opts.targetClubId || f.awayClubId === opts.targetClubId)) {
          const isHome = f.homeClubId === opts.targetClubId;
          results.set(f.id, {
            ...sim,
            homeGoals: isHome ? 0 : 3,
            awayGoals: isHome ? 3 : 0,
          });
        } else {
          results.set(f.id, sim);
        }
      }
      state = applyRoundResultsToCareer(state, r, results);
    }

    const club = state.clubs.find((c) => c.id === opts.targetClubId)!;
    const wageBill = state.players
      .filter((p) => p.clubeId === club.id)
      .reduce((s, p) => s + p.salarioMensal, 0);
    const finalStandings = computeStandings(state.clubs, state.fixtures);
    const rank = finalStandings.findIndex((s) => s.clubId === opts.targetClubId) + 1;
    const timeline = buildClubFinanceTimeline(club, wageBill, 38, TEST_CONFIG, { seasonYear: 2026 });
    return { club, rank, summary: timeline.summary, state };
  };

  // Scenario 1: Champion with bloated payroll & heavy overspending ends season in financial deficit
  const s1 = runFullSeasonScenario({
    targetClubId: 'palmeiras',
    extraTransferSpend: 115_000_000,
    extraSalaryPerMonth: 6_500_000,
    forceChampion: true,
  });
  assert.equal(s1.rank, 1, 'Cenário 1 deve conquistar o título');
  assert.ok(
    s1.summary.netBalance < 0,
    `Campeão com folha inflada e gastos excessivos pode terminar no prejuízo (obtido ${s1.summary.netBalance})`
  );

  // Scenario 2: Champion with good financial management ends in strong profit
  const s2 = runFullSeasonScenario({
    targetClubId: 'palmeiras',
    extraTransferSpend: 22_000_000,
    forceChampion: true,
  });
  assert.equal(s2.rank, 1, 'Cenário 2 deve conquistar o título');
  assert.ok(
    s2.summary.netBalance > 40_000_000,
    `Campeão com gestão responsável deve fechar a temporada com lucro sólido (obtido ${s2.summary.netBalance})`
  );

  // Scenario 3: Trophyless club with high expenses ends in deficit
  const s3 = runFullSeasonScenario({
    targetClubId: 'corinthians',
    extraTransferSpend: 65_000_000,
    extraSalaryPerMonth: 3_500_000,
    forceLowFinish: true,
  });
  assert.ok(s3.rank >= 17, 'Cenário 3 deve terminar sem títulos e fora das metas');
  assert.ok(
    s3.summary.netBalance < 0,
    `Clube sem títulos e com despesas elevadas deve fechar no prejuízo (obtido ${s3.summary.netBalance})`
  );

  // Scenario 4: Small-budget club investing sustainably in young talents grows cleanly
  const s4 = runFullSeasonScenario({
    targetClubId: 'mirassol',
    extraTransferSpend: 10_000_000,
    extraSalaryPerMonth: 280_000,
  });
  assert.ok(s4.club.caixa > 0, 'Clube de menor orçamento com investimento jovem sustentável mantém caixa positivo');
  assert.ok(
    s4.summary.netBalance >= -15_000_000,
    `Clube pequeno investindo em jovens não deve sofrer colapso financeiro (obtido ${s4.summary.netBalance})`
  );

  // Scenario 5: Club selling players and reducing payroll balances books into profit even without top finish
  const s5 = runFullSeasonScenario({
    targetClubId: 'vasco',
    transferSalesRevenue: 34_000_000,
    salaryReductionPerMonth: 2_800_000,
    forceLowFinish: true,
  });
  assert.ok(
    s5.summary.netBalance > 25_000_000,
    `Clube que vende atletas e reduz folha equilibra as contas com superávit (obtido ${s5.summary.netBalance})`
  );

  // 6. Verify cup matchday modifier increases gate/TV for Libertadores Final vs regular Brasileirão match
  const fla = baseClubs.find((c) => c.id === 'flamengo')!;
  const pal = baseClubs.find((c) => c.id === 'palmeiras')!;
  const braGate = computeMatchGateRevenue({
    homeClub: fla,
    awayClub: pal,
    homeRank: 5,
    awayRank: 6,
    roundNumber: 12,
    competitionId: 'brasileirao',
  });
  const libFinalGate = computeMatchGateRevenue({
    homeClub: fla,
    awayClub: pal,
    homeRank: 5,
    awayRank: 6,
    roundNumber: 37,
    competitionId: 'libertadores',
    stageLabel: 'Grande Final',
  });
  assert.ok(libFinalGate.bilheteriaEstimada > braGate.bilheteriaEstimada, 'Final de Libertadores deve gerar bilheteria maior que jogo comum');

  // 7. Verify advanceToNextSeason dynamically adjusts sponsorship & reputation according to season finish
  const nextSeasonState = advanceToNextSeason(s2.state);
  const palNextSeason = nextSeasonState.clubs.find((c) => c.id === 'palmeiras')!;
  const palSeed = baseClubs.find((c) => c.id === 'palmeiras')!;
  assert.ok(
    palNextSeason.receitaPatrocinioMensal > palSeed.receitaPatrocinioMensal,
    'Campeão deve receber valorização realista no Patrocínio Master na temporada seguinte'
  );
  assert.ok(
    palNextSeason.reputacao >= palSeed.reputacao,
    'Campeão deve manter ou elevar reputação comercial'
  );
});

test('49. Dynamic club theme keeps active/pressed buttons and accents readable in dark and light modes', () => {
  const clubs = createInitialClubs();
  for (const club of [null, ...clubs]) {
    const darkPalette = resolveClubThemePalette(club, 'dark');
    assert.ok(
      hexToLuminance(darkPalette.accent) >= 0.36,
      `Dark accent for ${club?.id ?? 'default'} (${darkPalette.accent}) must be bright enough for dark backgrounds`
    );
    assert.ok(
      hexToLuminance(darkPalette.primary) >= 0.09,
      `Dark primary button for ${club?.id ?? 'default'} (${darkPalette.primary}) must not blend into dark surfaces`
    );
    const lightPalette = resolveClubThemePalette(club, 'light');
    assert.ok(
      hexToLuminance(lightPalette.accent) <= 0.22,
      `Light accent for ${club?.id ?? 'default'} (${lightPalette.accent}) must remain readable on white cards`
    );
  }
});

test('50. Ofertas naturais por jogadores chegam a cada 1h-2h reais sem duplicar atletas e respeitando limite e expiração', () => {
  const base = buildSampleCareerState('career_natural_offers', {
    rodadaAtual: 0,
    incomingOffers: [],
    nextIncomingOfferAtMs: undefined,
  });
  const t0 = base.clockNowMs;

  // Before nextIncomingOfferAtMs is initialized, advancing initializes schedule in 60..120m
  const init = advanceNaturalIncomingOffers(base, t0);
  assert.ok(init.nextIncomingOfferAtMs !== undefined);
  const deltaInit = init.nextIncomingOfferAtMs! - t0;
  assert.ok(
    deltaInit >= NATURAL_OFFER_MIN_INTERVAL_MS && deltaInit <= NATURAL_OFFER_MAX_INTERVAL_MS,
    `Intervalo inicial (${deltaInit}ms) deve estar entre 1h e 2h reais`
  );
  assert.equal((init.incomingOffers ?? []).length, 0, 'Antes de completar 1h-2h nenhuma oferta nova chega');

  // Verify computeNextIncomingOfferAtMs always stays strictly within 1h..2h
  for (let s = 0; s < 120; s += 7) {
    const nextMs = computeNextIncomingOfferAtMs(t0, s);
    const diff = nextMs - t0;
    assert.ok(diff >= NATURAL_OFFER_MIN_INTERVAL_MS && diff <= NATURAL_OFFER_MAX_INTERVAL_MS);
  }

  // Advancing 30 min does NOT trigger a new offer yet
  const at30m = advanceNaturalIncomingOffers(init, t0 + 30 * 60_000);
  assert.equal((at30m.incomingOffers ?? []).length, 0);

  // Advancing past nextIncomingOfferAtMs delivers 1 natural offer & schedules the next 1h-2h later
  const tArrive1 = init.nextIncomingOfferAtMs!;
  const after1 = advanceNaturalIncomingOffers(init, tArrive1);
  assert.equal((after1.incomingOffers ?? []).length, 1);
  const firstOffer = after1.incomingOffers![0];
  assert.equal(firstOffer.status, 'pendente');
  assert.equal(firstOffer.valorInicial, firstOffer.valorOferta);
  assert.ok(
    after1.notifications.some((n) => n.id.includes(firstOffer.id)),
    'Deve gerar notificação para o clube ao chegar proposta natural'
  );
  const nextDelta = after1.nextIncomingOfferAtMs! - tArrive1;
  assert.ok(nextDelta >= NATURAL_OFFER_MIN_INTERVAL_MS && nextDelta <= NATURAL_OFFER_MAX_INTERVAL_MS);

  // Every foreign club referenced by FOREIGN_BUYER_CLUBS has a real logo asset on disk
  for (const ext of FOREIGN_BUYER_CLUBS) {
    assert.ok(
      fs.existsSync(path.join(process.cwd(), 'public', 'logos', `${ext.slug}.png`)),
      `Escudo ausente para clube comprador ${ext.name}: public/logos/${ext.slug}.png`
    );
  }

  // Advance repeatedly up to 8 arrivals -> no duplicate pending playerIds, capped at MAX_PENDING_INCOMING_OFFERS_PER_CLUB
  let cur = after1;
  for (let step = 0; step < 8; step++) {
    cur = advanceNaturalIncomingOffers(cur, cur.nextIncomingOfferAtMs!);
  }
  const pending = (cur.incomingOffers ?? []).filter((o) => o.status === 'pendente');
  assert.ok(
    pending.length <= MAX_PENDING_INCOMING_OFFERS_PER_CLUB,
    `Pendentes (${pending.length}) não podem exceder ${MAX_PENDING_INCOMING_OFFERS_PER_CLUB}`
  );
  const uniquePlayerIds = new Set(pending.map((o) => o.playerId));
  assert.equal(uniquePlayerIds.size, pending.length, 'Nunca deve haver duas ofertas pendentes para o mesmo atleta');

  // Expired offers transition to expirada when clock advances past expiraEm
  const expiredCheck = advanceNaturalIncomingOffers(
    { ...after1, nextIncomingOfferAtMs: firstOffer.expiraEm + 5 * 3600_000 },
    firstOffer.expiraEm + 1000
  );
  assert.equal(
    expiredCheck.incomingOffers!.find((o) => o.id === firstOffer.id)?.status,
    'expirada'
  );
});

test('51. Contra-proposta aceita pedidos pouco acima, negocia meio-termo moderado e recusa pedida abusiva ou fora do caixa do bot', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const flamengo = clubs.find((c) => c.id === 'flamengo')!;
  const palmeiras = { ...clubs.find((c) => c.id === 'palmeiras')!, caixa: 200_000_000, caixaReservado: 0 };
  const player = players.find((p) => p.clubeId === flamengo.id && p.posicao !== 'GOL')!;
  const baseOffer = Math.round(player.valorMercado / 100_000) * 100_000;

  const makeOffer = (overrides?: Partial<import('../types/domain').IncomingTransferOffer>) => ({
    id: 'offer_test_1',
    playerId: player.id,
    playerSnapshot: player,
    buyerClubId: 'ext_real_madrid',
    buyerClubName: 'Real Madrid',
    buyerClubSlug: 'esp-real-madrid',
    buyerLeague: 'Espanha · LaLiga',
    buyerCor1: '#FFFFFF',
    buyerCor2: '#00529F',
    valorOferta: baseOffer,
    valorInicial: baseOffer,
    contraPropostasUsadas: 0,
    alivioFolhaMensal: player.salarioMensal,
    criadoEm: 1_000_000,
    expiraEm: 90_000_000,
    status: 'pendente' as const,
    ...overrides,
  });

  // 1. Modest raise (+8%) -> accepted immediately
  const modestAsk = Math.round((baseOffer * 1.08) / 100_000) * 100_000;
  const modestRes = evaluateIncomingOfferCounterOffer({
    offer: makeOffer(),
    counterValue: modestAsk,
    player,
  });
  assert.equal(modestRes.outcome, 'accepted');
  assert.equal(modestRes.finalValue, modestAsk);

  // 2. Moderate raise (+18% on first counter) -> buyer meets ~55% halfway
  const moderateAsk = Math.round((baseOffer * 1.18) / 100_000) * 100_000;
  const moderateRes = evaluateIncomingOfferCounterOffer({
    offer: makeOffer(),
    counterValue: moderateAsk,
    player,
  });
  assert.equal(moderateRes.outcome, 'countered');
  assert.ok(moderateRes.finalValue > baseOffer && moderateRes.finalValue < moderateAsk);

  // 3. Greedy ask (+55%) -> rejected outright
  const greedyAsk = Math.round((baseOffer * 1.55) / 100_000) * 100_000;
  const greedyRes = evaluateIncomingOfferCounterOffer({
    offer: makeOffer(),
    counterValue: greedyAsk,
    player,
  });
  assert.equal(greedyRes.outcome, 'rejected');

  // 4. Second stubborn push (+12% after 1st counter already used) -> rejected
  const secondPush = evaluateIncomingOfferCounterOffer({
    offer: makeOffer({ contraPropostasUsadas: 1 }),
    counterValue: Math.round((baseOffer * 1.12) / 100_000) * 100_000,
    player,
  });
  assert.equal(secondPush.outcome, 'rejected');

  // 5. Domestic bot budget ceiling respected when bot cannot afford ask
  const poorBot = { ...palmeiras, caixa: baseOffer, caixaReservado: 0 };
  const overBudgetAsk = Math.round((baseOffer * 1.2) / 100_000) * 100_000;
  const botRes = evaluateIncomingOfferCounterOffer({
    offer: makeOffer({ buyerClubId: poorBot.id, buyerClubName: poorBot.nomeCurto, buyerClubSlug: poorBot.slug }),
    counterValue: overBudgetAsk,
    player,
    buyerClub: poorBot,
  });
  assert.equal(botRes.outcome, 'rejected');
});

test('52. Relógio oficial e horários do jogo sempre usam a hora local de Brasília (UTC-3 / BRT)', () => {
  // 28/11/2026 02:30:45 UTC === 27/11/2026 23:30:45 BRT (crosses midnight boundary)
  const utcCrossDay = Date.UTC(2026, 10, 28, 2, 30, 45);
  assert.equal(formatClockShortBRT(utcCrossDay), '27/11, 23:30 BRT');
  assert.equal(formatClockShortBRT(utcCrossDay, true), '27/11 23:30 BRT');
  assert.equal(formatDateTimeBRT(utcCrossDay), '27/11/2026, 23:30:45 (BRT)');
  assert.equal(formatTimeBRT(utcCrossDay), '23:30');
  assert.equal(formatTimeBRT(utcCrossDay, true), '23:30:45');

  // 28/11/2026 22:00:00 UTC === 28/11/2026 19:00:00 BRT
  const utcEvening = Date.UTC(2026, 10, 28, 22, 0, 0);
  assert.equal(formatScheduledTimeBRT(utcEvening).fullLabel, '28/11 às 19:00 (BRT)');
  assert.equal(formatClockShortBRT(utcEvening), '28/11, 19:00 BRT');
  assert.equal(formatDateTimeBRT(utcEvening), '28/11/2026, 19:00:00 (BRT)');
});

test('53. Escudos oficiais do Chelsea e de todos os clubes europeus do mercado resolvem por slug, id e nome', () => {
  const marketPool = generateMarketPool();
  const euroLeagueRegex = /^(Inglaterra|Espanha|Itália|Alemanha|França)\s*·/;
  const euroClubsSeen = new Map<string, string>();

  for (const player of marketPool) {
    if (!euroLeagueRegex.test(player.ligaOrigem ?? '')) continue;
    assert.ok(player.clubeOrigemSlug, `Jogador ${player.nome} (${player.clubeAtualNome}) sem clubeOrigemSlug`);
    const slugByAll = resolveClubLogoSlug({
      slug: player.clubeOrigemSlug,
      name: player.clubeAtualNome,
      league: player.ligaOrigem,
    });
    assert.equal(slugByAll, player.clubeOrigemSlug);
    const slugByNameOnly = resolveClubLogoSlug({
      name: player.clubeAtualNome,
      league: player.ligaOrigem,
    });
    assert.equal(
      slugByNameOnly,
      player.clubeOrigemSlug,
      `Nome "${player.clubeAtualNome}" (${player.ligaOrigem}) deve resolver para ${player.clubeOrigemSlug}`
    );
    euroClubsSeen.set(player.clubeOrigemSlug!, player.clubeAtualNome ?? '');
  }

  assert.equal(euroClubsSeen.size, 96, 'Todas as 5 grandes ligas europeias (96 clubes) devem estar no mercado');
  for (const [slug, name] of euroClubsSeen.entries()) {
    const logoPath = path.join(process.cwd(), 'public', 'logos', `${slug}.png`);
    assert.ok(fs.existsSync(logoPath), `PNG oficial ausente para ${name}: ${logoPath}`);
  }

  // Chelsea & Liverpool disambiguation & external buyer IDs
  assert.equal(resolveClubLogoSlug({ name: 'Chelsea' }), 'eng-chelsea');
  assert.equal(resolveClubLogoSlug({ clubId: 'ext_chelsea', name: 'Chelsea' }), 'eng-chelsea');
  assert.equal(resolveClubLogoSlug({ slug: 'chelsea' }), 'eng-chelsea');
  assert.equal(resolveClubLogoSlug({ name: 'Liverpool', league: 'Inglaterra · Premier League' }), 'eng-liverpool');
  assert.equal(resolveClubLogoSlug({ name: 'Liverpool', league: 'Uruguai · Primera División' }), 'uru-liverpool');
  assert.equal(resolveClubLogoSlug({ clubId: 'ext_bayern', name: 'Bayern de Munique' }), 'ger-bayern-munich');
  assert.equal(resolveClubLogoSlug({ clubId: 'ext_internazionale', name: 'Inter de Milão' }), 'ita-internazionale');

  // Legacy career backfill in reconcileCareerIntegrity
  const clubs = createInitialClubs();
  const { players } = generateAllSquads(clubs);
  const chelseaSample = marketPool.find((p) => p.clubeOrigemSlug === 'eng-chelsea')!;
  const legacyCareer: CareerState = {
    version: '1.0.0',
    phase: 'active',
    config: TEST_CONFIG,
    temporadaAtual: 1,
    rodadaAtual: 0,
    janelaAbertaAte: Date.now() + 3600_000,
    clockNowMs: Date.now(),
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_test',
    currentUserName: 'Técnico',
    participants: [],
    chat: [],
    clubs,
    players,
    marketPool: [
      {
        ...chelseaSample,
        clubeOrigemSlug: undefined,
        clubeOrigemCor: undefined,
        clubeOrigemCorSecundaria: undefined,
      },
    ],
    watchlistIds: [],
    auctions: [],
    incomingOffers: [],
    transfers: [
      {
        id: 'trf_legacy_chelsea',
        playerId: players[0].id,
        playerName: players[0].nome,
        playerOverall: players[0].overall,
        posicao: players[0].posicao,
        origemClubId: clubs[0].id,
        origemNome: clubs[0].nomeCurto,
        destinoClubId: 'ext_chelsea',
        destinoNome: 'Chelsea',
        valor: 25_000_000,
        salarioMensal: players[0].salarioMensal,
        temporada: 1,
        rodada: 0,
        timestamp: 1_700_000_000_000,
      },
    ],
    fixtures: [],
    activeCups: null,
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: Date.now(),
    stateRevision: 1,
  };

  const repaired = reconcileCareerIntegrity(legacyCareer);
  assert.equal(repaired.marketPool[0].clubeOrigemSlug, 'eng-chelsea');
  assert.equal(repaired.transfers[0].destinoSlug, 'eng-chelsea');
});

test('54. Propostas naturais respeitam nível/idade do jogador (sem Barcelona/Real em veterano OVR baixo) e atendem todos os clubes humanos', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const flamengo = clubs.find((c) => c.id === 'flamengo')!;
  const palmeiras = clubs.find((c) => c.id === 'palmeiras')!;

  // 1. Aging low-OVR player must NEVER attract Tier 1 European giants (Barcelona, Real Madrid, etc.)
  const oldLowPlayer = {
    ...players.find((p) => p.clubeId === flamengo.id && p.posicao !== 'GOL')!,
    id: 'p_old_low_test',
    nome: 'Veterano Reserva',
    idade: 34,
    overall: 70,
    potencial: 70,
    valorMercado: 3_500_000,
    salarioMensal: 140_000,
  };
  const oldLowSuitors = getEligibleForeignBuyersForPlayer(oldLowPlayer);
  assert.ok(oldLowSuitors.length > 0, 'Deve existir pool realista (Tier 3 Europa / América do Sul)');
  assert.equal(
    oldLowSuitors.some((c) => c.region === 'europe' && c.tier === 1),
    false,
    'Jogador velho e OVR baixo nunca deve receber proposta de gigante europeu (Tier 1)'
  );
  assert.equal(
    oldLowSuitors.some((c) => c.id === 'ext_barcelona' || c.id === 'ext_real_madrid'),
    false,
    'Barcelona e Real Madrid não podem ofertar por jogador velho OVR baixo'
  );
  assert.ok(
    oldLowSuitors.some((c) => c.region === 'europe' && c.tier === 3),
    'Clubes de menor expressão da Europa (Tier 3) devem aparecer entre os interessados'
  );

  // 2. Mid-level 26y OVR 75 player -> Tier 2/3 Europe or South America, never Barcelona/Real Madrid
  const midPlayer = {
    ...oldLowPlayer,
    id: 'p_mid_test',
    nome: 'Titular Médio',
    idade: 26,
    overall: 75,
    potencial: 77,
    valorMercado: 18_000_000,
  };
  const midSuitors = getEligibleForeignBuyersForPlayer(midPlayer);
  assert.equal(
    midSuitors.some((c) => c.region === 'europe' && c.tier === 1),
    false,
    'Jogador OVR 75 comum não deve receber oferta de Tier 1 europeu'
  );
  assert.ok(
    midSuitors.some((c) => c.region === 'europe' && c.tier === 2),
    'Clubes da segunda prateleira europeia devem buscar jogadores OVR 75'
  );

  // 3. Prime superstar 23y OVR 83 -> Tier 1 European giants included
  const starPlayer = {
    ...oldLowPlayer,
    id: 'p_star_test',
    nome: 'Craque Seleção',
    idade: 23,
    overall: 83,
    potencial: 88,
    valorMercado: 115_000_000,
  };
  const starSuitors = getEligibleForeignBuyersForPlayer(starPlayer);
  assert.ok(
    starSuitors.some((c) => c.region === 'europe' && c.tier === 1),
    'Craque jovem OVR 83 deve atrair gigantes da Europa (Tier 1)'
  );

  // 4. Stress-test generateSingleNaturalIncomingOffer across 40 timestamps for aging/low-OVR squad
  const moddedPlayers = players.map((p) =>
    p.clubeId === flamengo.id ? { ...p, idade: 33, overall: 70, potencial: 70, valorMercado: 4_000_000 } : p
  );
  const tBase = Date.UTC(2026, 10, 28, 12, 0, 0);
  const tier1Ids = new Set(FOREIGN_BUYER_CLUBS.filter((c) => c.region === 'europe' && c.tier === 1).map((c) => c.id));
  for (let i = 0; i < 40; i++) {
    const offer = generateSingleNaturalIncomingOffer({
      targetClub: flamengo,
      allClubs: clubs,
      allPlayers: moddedPlayers,
      nowMs: tBase + i * 3600_000,
      seedOffset: i * 11,
    });
    assert.ok(offer !== null);
    assert.equal(
      tier1Ids.has(offer!.buyerClubId),
      false,
      `Oferta #${i} veio de gigante europeu (${offer!.buyerClubName}) para elenco OVR 70 veterano`
    );
  }

  // 5. Multiplayer: ALL human-controlled clubs receive natural offers when advancing
  const multiClubs = clubs.map((c) =>
    c.id === flamengo.id
      ? { ...c, ownerId: 'user_1', ownerName: 'Player 1' }
      : c.id === palmeiras.id
        ? { ...c, ownerId: 'user_2', ownerName: 'Player 2' }
        : c
  );
  const multiState = {
    version: '2026.3.0',
    phase: 'active' as const,
    config: TEST_CONFIG,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    janelaAbertaAte: tBase + 24 * 3600_000,
    clockNowMs: tBase,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_1',
    currentUserName: 'Player 1',
    participants: [],
    chat: [],
    clubs: multiClubs,
    players,
    marketPool: [],
    watchlistIds: [],
    auctions: [],
    incomingOffers: [],
    nextIncomingOfferAtMs: tBase,
    transfers: [],
    fixtures: [],
    activeCups: null,
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: tBase,
    stateRevision: 1,
  };
  const afterMulti = advanceNaturalIncomingOffers(multiState, tBase + 60_000);
  const offersByClub = new Set(
    (afterMulti.incomingOffers ?? []).map((o) => o.playerSnapshot.clubeId)
  );
  assert.ok(offersByClub.has(flamengo.id), 'Flamengo (humano 1) deve receber oferta');
  assert.ok(offersByClub.has(palmeiras.id), 'Palmeiras (humano 2) também deve receber oferta');
});

test('55. Leilões de bots e humanos sincronizam de forma idempotente entre múltiplos players com reserva exata de caixa', () => {
  const baseClubs = createInitialClubs();
  const { clubs, players } = generateAllSquads(baseClubs);
  const marketPool = generateMarketPool();
  const now = Date.UTC(2026, 10, 28, 18, 0, 0);

  const clientClubs = clubs.map((c) =>
    c.id === 'flamengo'
      ? { ...c, ownerId: 'user_1', ownerName: 'Player 1' }
      : c.id === 'palmeiras'
        ? { ...c, ownerId: 'user_2', ownerName: 'Player 2' }
        : c
  );

  const makeClientState = (userId: string): CareerState => ({
    version: '2026.3.0',
    phase: 'active',
    config: TEST_CONFIG,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    janelaAbertaAte: now + 24 * 3600_000,
    clockNowMs: now,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: userId,
    currentUserName: userId === 'user_1' ? 'Player 1' : 'Player 2',
    participants: [],
    chat: [],
    clubs: clientClubs,
    players,
    marketPool,
    watchlistIds: [],
    auctions: [],
    incomingOffers: [],
    transfers: [],
    fixtures: [],
    activeCups: null,
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: now,
    stateRevision: 1,
  });

  // Peer 1 runs a bot market step -> opens 2 public auctions
  const peer1Base = makeClientState('user_1');
  const peer1AfterBots = runIntelligentBotTransferStep(peer1Base, {
    maxOpenAuctions: 2,
    maxBids: 0,
    seedOffset: 7,
  });
  assert.equal(peer1AfterBots.auctions.length, 2);

  // Sync payload arrives on Peer 2
  const peer2Base = makeClientState('user_2');
  const peer2Synced = mergeSynchronizedAuctions(peer2Base, {
    auctions: peer1AfterBots.auctions,
    news: peer1AfterBots.news,
    updatedAt: now,
  });
  assert.equal(peer2Synced.auctions.length, 2, 'Peer 2 deve receber ambos os leilões abertos pelos bots');
  assert.equal(peer2Synced.news.length, peer1AfterBots.news.length, 'Peer 2 deve receber as notícias dos leilões');

  // Re-applying identical payload is idempotent (no duplicate auctions, news, or double cash reserve)
  const peer2Idempotent = mergeSynchronizedAuctions(peer2Synced, {
    auctions: peer1AfterBots.auctions,
    news: peer1AfterBots.news,
    updatedAt: now,
  });
  assert.equal(peer2Idempotent.auctions.length, 2);
  assert.equal(peer2Idempotent.news.length, peer1AfterBots.news.length);

  // Verify reserved cash matches active auction leaders exactly
  const firstAuc = peer2Synced.auctions[0];
  const leaderClub = peer2Synced.clubs.find((c) => c.id === firstAuc.lanceAtual.clubId)!;
  const expectedReserve = peer2Synced.auctions
    .filter((a) => a.status === 'ativo' && a.lanceAtual.clubId === leaderClub.id)
    .reduce((s, a) => s + a.lanceAtual.valorTransferencia, 0);
  assert.equal(leaderClub.caixaReservado, expectedReserve);

  // Peer 2 places a human outbid with anti-snipe extension on firstAuc (even if different auction id race for same player)
  const humanBidFee = Math.round((firstAuc.lanceAtual.valorTransferencia * 1.12) / 100_000) * 100_000;
  const peer2OutbidAuction = {
    ...firstAuc,
    id: `auc_race_peer2_${firstAuc.playerId}`,
    abertoEm: firstAuc.abertoEm + 1000,
    encerraEm: firstAuc.encerraEm + 5 * 60_000,
    extensoesAntiSnipe: 1,
    lanceAtual: {
      id: 'bid_human_p2_1',
      clubId: 'palmeiras',
      clubName: 'Palmeiras',
      ownerName: 'Player 2',
      isBot: false,
      valorTransferencia: humanBidFee,
      salarioMensal: firstAuc.lanceAtual.salarioMensal + 40_000,
      duracaoAnos: 4,
      timestamp: now + 60_000,
    },
    lances: [
      {
        id: 'bid_human_p2_1',
        clubId: 'palmeiras',
        clubName: 'Palmeiras',
        ownerName: 'Player 2',
        isBot: false,
        valorTransferencia: humanBidFee,
        salarioMensal: firstAuc.lanceAtual.salarioMensal + 40_000,
        duracaoAnos: 4,
        timestamp: now + 60_000,
      },
      ...firstAuc.lances,
    ],
    participantesClubIds: Array.from(new Set([...firstAuc.participantesClubIds, 'palmeiras'])),
  };

  // Merge back onto Peer 1 -> must NOT create duplicate active auction for same player; must update leader & release old bot reserve!
  const peer1AfterSync = mergeSynchronizedAuctions(peer1AfterBots, {
    auctions: [peer2OutbidAuction],
    updatedAt: now + 60_000,
  });
  assert.equal(peer1AfterSync.auctions.length, 2, 'Mesmo jogador não pode gerar leilão ativo duplicado');
  const mergedFirst = peer1AfterSync.auctions.find((a) => a.playerId === firstAuc.playerId)!;
  assert.equal(mergedFirst.lanceAtual.clubId, 'palmeiras', 'Lance maior do Player 2 deve assumir liderança');
  assert.equal(mergedFirst.extensoesAntiSnipe, 1, 'Extensão anti-snipe deve sincronizar');
  assert.equal(mergedFirst.lances.length, 2, 'Histórico de lances deve preservar ambos os lances');

  const palmeirasAfter = peer1AfterSync.clubs.find((c) => c.id === 'palmeiras')!;
  assert.equal(palmeirasAfter.caixaReservado, humanBidFee, 'Palmeiras deve reservar exatamente o valor do lance');
  const recomputed = recomputeReservedCashFromAuctions(peer1AfterSync.clubs, peer1AfterSync.auctions);
  assert.equal(
    recomputed.find((c) => c.id === leaderClub.id)!.caixaReservado,
    peer1AfterSync.clubs.find((c) => c.id === leaderClub.id)!.caixaReservado,
    'Reserva do bot superado deve ser liberada com precisão'
  );
});

test('56. OVR do time cai proporcionalmente quando titulares são escalados fora de posição (exatamente igual à média dos efetivos no campo)', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const corinthians = clubs.find((c) => c.id === 'corinthians')!;
  const corPlayers = players.filter((p) => p.clubeId === corinthians.id);
  const byId = new Map(corPlayers.map((p) => [p.id, p]));
  const formDef = FORMATIONS[corinthians.tatica.formacao];

  const baseOvr = computeClubEffectiveOverall(corinthians, players);
  const expectedBase = Math.round(
    corinthians.tatica.titulares.reduce((sum, id, idx) => {
      const p = byId.get(id)!;
      return sum + getEffectiveOverallInSlot(p, formDef.slots[idx].position).effective;
    }, 0) / 11
  );
  assert.equal(baseOvr, expectedBase, 'OVR base do clube deve bater exatamente com a média efetiva dos 11 slots');

  // Swap GK (slot 0) with Striker (slot 10) -> both suffer -34 OVR penalty (~ -6.2 team OVR drop)
  const gkSwapTitulares = [...corinthians.tatica.titulares];
  [gkSwapTitulares[0], gkSwapTitulares[10]] = [gkSwapTitulares[10], gkSwapTitulares[0]];
  const gkSwappedClub = { ...corinthians, tatica: { ...corinthians.tatica, titulares: gkSwapTitulares } };
  const gkSwappedOvr = computeClubEffectiveOverall(gkSwappedClub, players);
  assert.ok(
    baseOvr - gkSwappedOvr >= 5,
    `Inverter goleiro com atacante deve reduzir drasticamente o OVR do time (${baseOvr} -> ${gkSwappedOvr})`
  );

  // Scramble all 11 starters completely out of position (reverse lineup: attackers in goal/defense, GK/defenders in attack)
  const scrambledTitulares = [...corinthians.tatica.titulares].reverse();
  const scrambledClub = { ...corinthians, tatica: { ...corinthians.tatica, titulares: scrambledTitulares } };
  const scrambledOvr = computeClubEffectiveOverall(scrambledClub, players);
  const expectedScrambled = Math.round(
    scrambledTitulares.reduce((sum, id, idx) => {
      const p = byId.get(id)!;
      return sum + getEffectiveOverallInSlot(p, formDef.slots[idx].position).effective;
    }, 0) / 11
  );

  assert.equal(
    scrambledOvr,
    expectedScrambled,
    'OVR do time com jogadores fora de posição deve corresponder exatamente à média dos OVRs efetivos exibidos no campo'
  );
  assert.ok(
    baseOvr - scrambledOvr >= 12,
    `Time inteiro fora de posição deve despencar o OVR do clube (${baseOvr} -> ${scrambledOvr}), nunca cair só 1 ponto`
  );

  // Verify Club Inspection Modal snapshot matches computeClubEffectiveOverall 1-to-1
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2026, Date.now());
  const standings = computeStandings(clubs, fixtures);
  const scrambledSnap = getClubInspectionSnapshot(
    scrambledClub,
    corPlayers,
    standings,
    2026,
    0,
    clubs.map((c) => (c.id === corinthians.id ? scrambledClub : c)),
    players
  );
  assert.equal(
    scrambledSnap.overallTitulares,
    scrambledOvr,
    'Modal de inspeção do clube deve exibir exatamente o mesmo OVR penalizado'
  );
  assert.ok(
    scrambledSnap.ataqueOvr < baseOvr - 8 && scrambledSnap.defesaOvr < baseOvr - 8,
    `Setores de ataque (${scrambledSnap.ataqueOvr}) e defesa (${scrambledSnap.defesaOvr}) devem refletir a queda posicional`
  );
});

test('57. Posições principais e secundárias reais (Série A + Mercado) e migração automática de saves antigos', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const market = generateMarketPool();

  // 1. Every Série A club must have real balanced coverage (at least 2 GOL, 1 LD, 1 LE, 2 ZAG)
  for (const club of clubs) {
    const sq = players.filter((p) => p.clubeId === club.id);
    assert.ok(sq.filter((p) => p.posicao === 'GOL').length >= 2, `${club.nomeCurto} deve ter goleiros reais`);
    assert.ok(sq.filter((p) => p.posicao === 'LD').length >= 1, `${club.nomeCurto} deve ter lateral-direito (LD) real`);
    assert.ok(sq.filter((p) => p.posicao === 'LE').length >= 1, `${club.nomeCurto} deve ter lateral-esquerdo (LE) real`);
    assert.ok(sq.filter((p) => p.posicao === 'ZAG').length >= 2, `${club.nomeCurto} deve ter zagueiros (ZAG) reais`);
  }

  // 2. Verify key audited Série A players (primary + real-life secondary positions, no self-duplication)
  const findClubPlayer = (clubId: string, name: string) =>
    players.find((p) => p.clubeId === clubId && p.nome.toLowerCase() === name.toLowerCase());

  const serieAChecks: Array<[string, string, string, string[]]> = [
    ['corinthians', 'Mateuzinho', 'LD', ['PD', 'LE']],
    ['corinthians', 'André Ramalho', 'ZAG', ['VOL']],
    ['corinthians', 'Breno Bidon', 'MC', ['VOL', 'MEI']],
    ['corinthians', 'Raniele', 'VOL', ['ZAG', 'MC']],
    ['corinthians', 'Fabrizio Angileri', 'LE', ['ZAG', 'PE']],
    ['corinthians', 'Pedro Milans', 'LD', ['PD']],
    ['corinthians', 'João Pedro', 'ZAG', []],
    ['palmeiras', 'Emiliano Martínez', 'VOL', ['MC', 'ZAG']],
    ['palmeiras', 'Agustín Giay', 'LD', ['PD', 'MC']],
    ['palmeiras', 'Khellven', 'LD', ['PD']],
    ['palmeiras', 'Jefté', 'LE', ['PE']],
    ['fluminense', 'Alisson', 'MC', ['VOL', 'MEI', 'PD']],
    ['fluminense', 'Samuel Xavier', 'LD', ['LE']],
    ['fluminense', 'Guga', 'LD', ['LE', 'PD']],
    ['fluminense', 'René', 'LE', ['ZAG']],
    ['cruzeiro', 'Fagner', 'LD', ['PD']],
    ['cruzeiro', 'William', 'LD', ['PD']],
    ['atletico-mg', 'Renan Lodi', 'LE', ['PE']],
    ['atletico-mg', 'Natanael', 'LD', ['PD']],
    ['vasco', 'Paulo Henrique', 'LD', ['PD']],
    ['vasco', 'José Luis Rodríguez', 'LD', ['PD', 'LE']],
    ['sao-paulo', 'Lucas Ramon', 'LD', ['PD']],
    ['sao-paulo', 'Sabino', 'ZAG', ['LE']],
    ['sao-paulo', 'Enzo Díaz', 'LE', ['ZAG']],
    ['internacional', 'Bruno Henrique', 'MC', ['VOL']],
    ['internacional', 'Alexander Bernabei', 'LE', ['PE']],
    ['internacional', 'Brian Aguirre', 'LD', ['PD', 'LE']],
    ['botafogo', 'Vitinho', 'LD', ['PD', 'LE']],
    ['botafogo', 'Mateo Ponte', 'LD', ['ZAG']],
    ['gremio', 'Marcos Rocha', 'LD', ['ZAG']],
    ['santos', 'Rodinei', 'LD', ['PD']],
  ];

  for (const [clubId, name, expectedPos, expectedSec] of serieAChecks) {
    const pl = findClubPlayer(clubId, name);
    assert.ok(pl, `Jogador ${name} (${clubId}) deve existir`);
    assert.equal(pl.posicao, expectedPos, `${name} (${clubId}) deve ter posição principal ${expectedPos}, obteve ${pl.posicao}`);
    assert.deepEqual(
      pl.posicoesSecundarias,
      expectedSec,
      `${name} (${clubId}) deve ter secundárias [${expectedSec.join(', ')}]`
    );
    assert.ok(!pl.posicoesSecundarias.includes(pl.posicao), `${name} não pode repetir a posição principal nas secundárias`);
  }

  // 3. Verify key international market players (LD, LE, PE, PD, VOL, MC, MEI)
  const marketChecks: Array<[string, string]> = [
    ['Reece James', 'LD'],
    ['Malo Gusto', 'LD'],
    ['Jeremie Frimpong', 'LD'],
    ['Ben White', 'LD'],
    ['Jurriën Timber', 'LD'],
    ['Milos Kerkez', 'LE'],
    ['Riccardo Calafiori', 'LE'],
    ['Denzel Dumfries', 'LD'],
    ['Alejandro Grimaldo', 'LE'],
    ['Giovanni Di Lorenzo', 'LD'],
    ['Diogo Dalot', 'LD'],
    ['Ferland Mendy', 'LE'],
    ['Pedro Porro', 'LD'],
    ['Andy Robertson', 'LE'],
    ['Destiny Udogie', 'LE'],
    ['Pervis Estupiñán', 'LE'],
    ['Alejandro Garnacho', 'PE'],
    ['Marcus Rashford', 'PE'],
  ];
  for (const [name, expectedPos] of marketChecks) {
    const pl = market.find((p) => p.nome.toLowerCase() === name.toLowerCase());
    assert.ok(pl, `Jogador de mercado ${name} deve existir`);
    assert.equal(pl.posicao, expectedPos, `${name} no mercado deve ter posição principal ${expectedPos}, obteve ${pl.posicao}`);
    assert.ok(!pl.posicoesSecundarias.includes(pl.posicao), `${name} não pode repetir posição principal nas secundárias`);
  }

  // 4. Verify existing saved career migration fixes legacy wrong positions automatically (e.g. Mateuzinho ZAG -> LD)
  const corinthians = clubs.find((c) => c.id === 'corinthians')!;
  const mateuzinho = findClubPlayer('corinthians', 'Mateuzinho')!;
  const emiliano = findClubPlayer('palmeiras', 'Emiliano Martínez')!;
  const legacyPlayers = players.map((p) => {
    if (p.id === mateuzinho.id) {
      return { ...p, posicao: 'ZAG' as const, posicoesSecundarias: ['VOL' as const], pe: 'Esquerdo' as const };
    }
    if (p.id === emiliano.id) {
      return { ...p, posicao: 'GOL' as const, posicoesSecundarias: [], overall: 87, potencial: 87 };
    }
    return p;
  });

  const legacyState = buildSampleCareerState('career_pos_migration_test', {
    rodadaAtual: 0,
    clubs: clubs.map((c) => (c.id === corinthians.id ? { ...c, ownerId: 'human_test', ownerName: 'Admin' } : c)),
    players: legacyPlayers,
    marketPool: market.slice(0, 40),
  });

  const migrated = reconcileCareerIntegrity(legacyState);
  const migratedMat = migrated.players.find((p) => p.id === mateuzinho.id)!;
  const migratedEmi = migrated.players.find((p) => p.id === emiliano.id)!;

  assert.equal(migratedMat.posicao, 'LD', 'Migração deve corrigir Mateuzinho de ZAG para LD em saves antigos');
  assert.deepEqual(migratedMat.posicoesSecundarias, ['PD', 'LE'], 'Migração deve aplicar secundárias reais de Mateuzinho');
  assert.equal(migratedMat.pe, 'Direito', 'Migração deve corrigir pé preferido de Mateuzinho');
  assert.equal(migratedEmi.posicao, 'VOL', 'Migração deve corrigir Emiliano Martínez (Palmeiras) de GOL para VOL');
  assert.equal(migratedEmi.overall, 78, 'Migração deve corrigir OVR 87 bugado do Emiliano Martínez (Palmeiras) para 78');
});

test('Motor 2D de campo ao vivo: física contínua sem teletransportes, anti-sobreposição, trajetórias aéreas e sincronismo com o motor de partidas', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const home = clubs.find((c) => c.id === 'flamengo')!;
  const away = clubs.find((c) => c.id === 'palmeiras')!;
  const homeSquad = players.filter((p) => p.clubeId === home.id);
  const awaySquad = players.filter((p) => p.clubeId === away.id);

  // Run an actual real match from the untouched match engine
  const match = simulateMatch({
    fixtureId: 'pitch_physics_test_match',
    seed: 20260919,
    homeClub: home,
    awayClub: away,
    homeSquad,
    awaySquad,
    config: {
      frequenciaLesoes: 35,
      intensidadeFadiga: 55,
      rigorCartoes: 55,
      aleatoriedade: 45,
      nivelBots: 78,
      multiplicadorBilheteria: 1,
    },
  });

  const homeById = new Map(homeSquad.map((p) => [p.id, p]));
  const awayById = new Map(awaySquad.map((p) => [p.id, p]));
  const homeXI = home.tatica.titulares.map((id) => homeById.get(id)!).filter(Boolean).slice(0, 11);
  const awayXI = away.tatica.titulares.map((id) => awayById.get(id)!).filter(Boolean).slice(0, 11);

  const sim = createInitialPitchState(home.tatica.formacao, away.tatica.formacao, homeXI, awayXI);

  let maxActorStepDisplacement = 0;
  let maxBallStepDisplacement = 0;
  let observedAerialHeight = 0;
  let observedCounterPhase = false;
  let observedTransition = false;
  const visibleSoFar = [];

  // Play through ALL events of the real match at 30fps (dt = 1/30)
  const dt = 1 / 30;
  for (const ev of match.events) {
    visibleSoFar.push(ev);
    const prevPoss = sim.lastPossession;

    for (let step = 0; step < 12; step++) {
      const progress = step / 11;
      const prevPositions = [...sim.homeActors, ...sim.awayActors].map((a) => ({ x: a.x, y: a.y }));
      const prevBall = { x: sim.ball.x, y: sim.ball.y };

      stepPitchSimulation(sim, {
        homeFormation: home.tatica.formacao,
        awayFormation: away.tatica.formacao,
        homePosture: 'Atacar',
        awayPosture: 'Equilibrado',
        homeModel: 'Posse de bola',
        awayModel: 'Contra-ataque',
        homePlayers: homeXI,
        awayPlayers: awayXI,
        activeEvent: ev,
        eventProgress: progress,
        visibleEvents: visibleSoFar,
        dt,
      });

      const allAfter = [...sim.homeActors, ...sim.awayActors];
      for (let i = 0; i < allAfter.length; i++) {
        const d = Math.hypot(allAfter[i].x - prevPositions[i].x, allAfter[i].y - prevPositions[i].y);
        if (d > maxActorStepDisplacement) maxActorStepDisplacement = d;
        assert.ok(Number.isFinite(allAfter[i].x) && Number.isFinite(allAfter[i].y), 'Coordenadas devem ser finitas');
      }

      const bd = Math.hypot(sim.ball.x - prevBall.x, sim.ball.y - prevBall.y);
      if (bd > maxBallStepDisplacement) maxBallStepDisplacement = bd;
      if (sim.ball.z > observedAerialHeight) observedAerialHeight = sim.ball.z;
      if (sim.homePhase === 'counter_attack' || sim.awayPhase === 'counter_attack') {
        observedCounterPhase = true;
      }
      if (sim.lastPossession !== prevPoss) {
        observedTransition = true;
      }
    }
  }

  // 1. Zero teleportation invariant: max single-frame actor displacement strictly bounded (<= ~1.8u per 33ms including soft collision nudge)
  assert.ok(
    maxActorStepDisplacement < 2.2,
    `Nenhum jogador pode teletransportar entre frames (deslocamento máx observado: ${maxActorStepDisplacement.toFixed(2)}u)`
  );
  // 2. Ball smoothly bridges & travels without sudden cross-field single-frame teleports
  assert.ok(
    maxBallStepDisplacement <= 5.2,
    `A bola deve percorrer trajetórias contínuas sem saltos bruscos (deslocamento máx: ${maxBallStepDisplacement.toFixed(2)}u)`
  );
  // 3. Aerial trajectories lift off the turf (crosses / long balls / shots)
  assert.ok(observedAerialHeight >= 3.0, `Jogadas aéreas devem ter altitude z realista (máx z: ${observedAerialHeight.toFixed(2)})`);
  // 4. Possession transitions and counter-attacks were triggered naturally
  assert.ok(observedTransition, 'Deve haver transições reais de posse durante a partida');
  assert.ok(observedCounterPhase || match.events.length > 30, 'Deve registrar fases táticas distintas');

  // 5. Anti-overlap separation invariant on active open-play state
  const activeOutfield = [...sim.homeActors, ...sim.awayActors].filter((a) => !a.isSentOff);
  let minPairDist = Infinity;
  for (let i = 0; i < activeOutfield.length; i++) {
    for (let j = i + 1; j < activeOutfield.length; j++) {
      const d = Math.hypot(activeOutfield[i].x - activeOutfield[j].x, activeOutfield[i].y - activeOutfield[j].y);
      if (d < minPairDist) minPairDist = d;
    }
  }
  assert.ok(minPairDist >= 1.5, `Jogadores não devem ficar empilhados sobre o mesmo ponto (distância mínima: ${minPairDist.toFixed(2)}u)`);
});

test('Motor 2D de campo ao vivo: bolas paradas (escanteio, falta com barreira, pênalti), defesas com rebote, expulsão e diferenciação tática', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const home = clubs.find((c) => c.id === 'botafogo')!;
  const away = clubs.find((c) => c.id === 'corinthians')!;
  const homeXI = home.tatica.titulares
    .map((id) => players.find((p) => p.id === id)!)
    .filter(Boolean)
    .slice(0, 11);
  const awayXI = away.tatica.titulares
    .map((id) => players.find((p) => p.id === id)!)
    .filter(Boolean)
    .slice(0, 11);

  const runEvent = (
    sim: ReturnType<typeof createInitialPitchState>,
    ev: import('../types/domain').MatchEvent,
    visible: import('../types/domain').MatchEvent[],
    opts?: { homeModel?: import('../types/domain').GameModel; awayModel?: import('../types/domain').GameModel; homePosture?: import('../types/domain').LivePosture; awayPosture?: import('../types/domain').LivePosture; steps?: number }
  ) => {
    const steps = opts?.steps ?? 45;
    for (let s = 0; s <= steps; s++) {
      stepPitchSimulation(sim, {
        homeFormation: '4-3-3',
        awayFormation: '4-4-2',
        homePosture: opts?.homePosture ?? 'Equilibrado',
        awayPosture: opts?.awayPosture ?? 'Equilibrado',
        homeModel: opts?.homeModel ?? 'Jogada pelas pontas',
        awayModel: opts?.awayModel ?? 'Contra-ataque',
        homePlayers: homeXI,
        awayPlayers: awayXI,
        activeEvent: ev,
        eventProgress: s / steps,
        visibleEvents: visible,
        dt: 1 / 30,
      });
    }
  };

  // A. Corner kick choreography: taker reaches corner flag, attackers & defenders pack the box, lofted curved cross
  const simCorner = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const cornerEv: import('../types/domain').MatchEvent = {
    id: 'test_corner_1',
    minuto: 24,
    segundo: 52,
    tipo: 'corner',
    lado: 'home',
    clubId: home.id,
    playerId: homeXI[8].id,
    playerName: homeXI[8].nome,
    origem: { x: 98, y: 4 },
    destino: { x: 90, y: 50 },
    texto: `Escanteio para o ${home.nomeCurto}: ${homeXI[8].nome} prepara o levantamento na área.`,
  };
  assert.equal(classifyPlaySubType(cornerEv, null, 'Jogada pelas pontas'), 'corner_kick');
  // Step through preparation (players move into box)
  let peakCornerZ = 0;
  for (let s = 0; s <= 90; s++) {
    stepPitchSimulation(simCorner, {
      homeFormation: '4-3-3',
      awayFormation: '4-4-2',
      homePosture: 'Atacar',
      awayPosture: 'Defender',
      homeModel: 'Jogada pelas pontas',
      awayModel: 'Contra-ataque',
      homePlayers: homeXI,
      awayPlayers: awayXI,
      activeEvent: cornerEv,
      eventProgress: Math.min(1, s / 90),
      visibleEvents: [cornerEv],
      dt: 1 / 20,
    });
    if (simCorner.ball.z > peakCornerZ) peakCornerZ = simCorner.ball.z;
  }
  const boxAttackers = simCorner.homeActors.filter((a) => !a.isGk && a.x >= 76);
  const boxDefenders = simCorner.awayActors.filter((a) => !a.isGk && a.x >= 74);
  assert.ok(boxAttackers.length >= 4, `Escanteio deve deslocar vários atacantes para a área (encontrados: ${boxAttackers.length})`);
  assert.ok(boxDefenders.length >= 5, `Escanteio deve organizar marcação defensiva na área (encontrados: ${boxDefenders.length})`);
  assert.ok(peakCornerZ >= 8, `Levantamento de escanteio deve ter trajetória aérea alta (pico z: ${peakCornerZ.toFixed(2)})`);
  assert.equal(getBroadcastPhaseLabel(simCorner.activePlay, simCorner.homePhase, simCorner.awayPhase, simCorner.lastPossession), 'ESCANTEIO');

  // B. Dangerous Free Kick: defensive wall forms in front of goal!
  const simFk = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const fkEv: import('../types/domain').MatchEvent = {
    id: 'test_fk_1',
    minuto: 38,
    segundo: 18,
    tipo: 'foul',
    lado: 'away', // away committed foul near their own box -> dangerous FK for home!
    clubId: away.id,
    playerId: awayXI[2].id,
    playerName: awayXI[2].nome,
    origem: { x: 76, y: 42 },
    destino: { x: 76, y: 42 },
    texto: `Falta tática de ${awayXI[2].nome} na entrada da área.`,
  };
  runEvent(simFk, fkEv, [fkEv], { steps: 60 });
  const wallDefenders = simFk.awayActors.filter((a) => a.state === 'set_piece_wall');
  assert.ok(wallDefenders.length >= 3, `Falta perigosa deve posicionar barreira defensiva (encontrados: ${wallDefenders.length})`);

  // C. Goalkeeper Save + Rebound bounce & GK dive
  const simSave = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const saveEv: import('../types/domain').MatchEvent = {
    id: 'test_save_1',
    minuto: 61,
    segundo: 38,
    tipo: 'shot_saved',
    lado: 'home',
    clubId: home.id,
    playerId: homeXI[9].id,
    playerName: homeXI[9].nome,
    secondaryPlayerId: awayXI[0].id,
    secondaryPlayerName: awayXI[0].nome,
    origem: { x: 84, y: 46 },
    destino: { x: 97, y: 55 },
    xg: 0.24,
    texto: `MILAGRE DE ${awayXI[0].nome.toUpperCase()}! ${homeXI[9].nome} finaliza e o goleiro espalma!`,
  };
  let sawReboundState = false;
  let sawGkDive = false;
  for (let s = 0; s <= 40; s++) {
    stepPitchSimulation(simSave, {
      homeFormation: '4-3-3',
      awayFormation: '4-4-2',
      homePosture: 'Atacar',
      awayPosture: 'Equilibrado',
      homeModel: 'Posse de bola',
      awayModel: 'Contra-ataque',
      homePlayers: homeXI,
      awayPlayers: awayXI,
      activeEvent: saveEv,
      eventProgress: s / 40,
      visibleEvents: [saveEv],
      dt: 1 / 30,
    });
    if (simSave.ball.state === 'rebound') sawReboundState = true;
    if (simSave.awayActors[0].state === 'gk_diving') sawGkDive = true;
  }
  assert.ok(sawGkDive, 'Goleiro adversário deve executar salto de defesa (gk_diving) na finalização defendida');
  assert.ok(sawReboundState, 'Defesa espalmada deve produzir rebote contínuo da bola');
  assert.ok(simSave.ball.x < 94, 'Após o rebote espalmado, a bola deve afastar da linha do gol');

  // D. Red Card Numerical Inferiority: expelled player is marked sent_off & leaves active pitch
  const simRed = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const redEv: import('../types/domain').MatchEvent = {
    id: 'test_red_1',
    minuto: 70,
    segundo: 18,
    tipo: 'red_card',
    lado: 'away',
    clubId: away.id,
    playerId: awayXI[5].id,
    playerName: awayXI[5].nome,
    origem: { x: 56, y: 52 },
    destino: { x: 56, y: 52 },
    texto: `VERMELHO DIRETO! Entrada temerária de ${awayXI[5].nome}!`,
  };
  runEvent(simRed, redEv, [redEv], { steps: 70 });
  const expelledActor = simRed.awayActors.find((a) => a.playerId === awayXI[5].id)!;
  assert.equal(expelledActor.isSentOff, true, 'Jogador expulso deve ser marcado como isSentOff');
  assert.equal(expelledActor.state, 'sent_off', 'Jogador expulso deve entrar no estado sent_off');
  assert.ok(expelledActor.y > 70, 'Jogador expulso deve se deslocar em direção à linha lateral para sair de campo');

  // E. Tactical differentiation: Jogada pelas pontas + Atacar pushes noticeably wider & higher than Contra-ataque + Defender
  const simWideAttack = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const simLowBlock = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const buildEv: import('../types/domain').MatchEvent = {
    id: 'test_tactical_diff',
    minuto: 30,
    segundo: 12,
    tipo: 'pass',
    lado: 'home',
    clubId: home.id,
    playerId: homeXI[5].id,
    playerName: homeXI[5].nome,
    secondaryPlayerId: homeXI[6].id,
    secondaryPlayerName: homeXI[6].nome,
    origem: { x: 52, y: 50 },
    destino: { x: 64, y: 45 },
    texto: `${homeXI[5].nome} constrói pelo meio.`,
  };
  runEvent(simWideAttack, buildEv, [buildEv], { homeModel: 'Jogada pelas pontas', homePosture: 'Atacar', steps: 75 });
  runEvent(simLowBlock, buildEv, [buildEv], { homeModel: 'Contra-ataque', homePosture: 'Defender', steps: 75 });

  const avgXWide = simWideAttack.homeActors.filter((a) => !a.isGk).reduce((s, a) => s + a.x, 0) / 10;
  const avgXLow = simLowBlock.homeActors.filter((a) => !a.isGk).reduce((s, a) => s + a.x, 0) / 10;
  assert.ok(
    avgXWide > avgXLow + 3.5,
    `Time em Jogada pelas pontas + Atacar (${avgXWide.toFixed(1)}) deve atuar visivelmente mais adiantado que Contra-ataque + Defender (${avgXLow.toFixed(1)})`
  );
});

test('FM 2D: mudança de formação, troca de função (LE->PE) e substituição (VOL no lugar de ATA) movem continuamente sem teleporte', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const home = clubs[0];
  const away = clubs[1];
  const homeSquad = players.filter((p) => p.clubeId === home.id);
  const awaySquad = players.filter((p) => p.clubeId === away.id);
  const homeXI = home.tatica.titulares.map((id) => homeSquad.find((p) => p.id === id)!).filter(Boolean);
  const awayXI = away.tatica.titulares.map((id) => awaySquad.find((p) => p.id === id)!).filter(Boolean);
  const benchVol =
    homeSquad.find((p) => !home.tatica.titulares.includes(p.id) && (p.posicao === 'VOL' || p.posicao === 'ZAG')) ??
    homeSquad.find((p) => !home.tatica.titulares.includes(p.id))!;

  const sim = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const neutralPass: import('../types/domain').MatchEvent = {
    id: 'fm_test_form_pass',
    minuto: 25,
    segundo: 10,
    tipo: 'pass',
    lado: 'home',
    clubId: home.id,
    playerId: homeXI[5].id,
    playerName: homeXI[5].nome,
    secondaryPlayerId: homeXI[6].id,
    secondaryPlayerName: homeXI[6].nome,
    origem: { x: 48, y: 50 },
    destino: { x: 56, y: 48 },
    texto: `${homeXI[5].nome} gira o jogo no meio-campo.`,
  };

  // 1. Settle in 4-3-3 and verify FM full-pitch camera keeps zoom === 1.0
  for (let i = 0; i < 60; i++) {
    stepPitchSimulation(sim, {
      homeFormation: '4-3-3',
      awayFormation: '4-4-2',
      homePosture: 'Equilibrado',
      awayPosture: 'Equilibrado',
      homeModel: 'Equilibrado',
      awayModel: 'Equilibrado',
      homePlayers: homeXI,
      awayPlayers: awayXI,
      activeEvent: neutralPass,
      eventProgress: Math.min(1, i / 60),
      visibleEvents: [neutralPass],
      cameraMode: 'fm_full',
      dt: 1 / 30,
    });
  }
  assert.equal(sim.camera.zoom, 1.0, 'Câmera FM 2D deve exibir 100% do campo (zoom = 1.0) durante o jogo');

  // 2. Mid-match formation change: 4-3-3 -> 5-3-2 (verify ZERO teleport on switch frame & deeper defensive line after settling)
  const beforeSwitchPos = new Map(sim.homeActors.map((a) => [a.playerId, { x: a.x, y: a.y }]));
  stepPitchSimulation(sim, {
    homeFormation: '5-3-2',
    awayFormation: '4-4-2',
    homePosture: 'Defender',
    awayPosture: 'Equilibrado',
    homeModel: 'Equilibrado',
    awayModel: 'Equilibrado',
    homePlayers: homeXI,
    awayPlayers: awayXI,
    activeEvent: neutralPass,
    eventProgress: 0.5,
    visibleEvents: [neutralPass],
    cameraMode: 'fm_full',
    dt: 1 / 30,
  });
  for (const a of sim.homeActors) {
    const prev = beforeSwitchPos.get(a.playerId)!;
    const stepDist = Math.hypot(a.x - prev.x, a.y - prev.y);
    assert.ok(stepDist < 2.0, `Mudança de formação não pode teleportar jogador (salto ${stepDist.toFixed(2)}u)`);
  }

  // 3. Position swap: swap LE (slot 1) with PE (slot 8) -> kinematic continuity preserved (ZERO teleport!) and LE adopts PE role!
  const swappedXI = [...homeXI];
  const lePlayer = swappedXI[1];
  const pePlayer = swappedXI[8];
  swappedXI[1] = pePlayer;
  swappedXI[8] = lePlayer;

  const leBefore = sim.homeActors.find((a) => a.playerId === lePlayer.id)!;
  const leBeforeCoord = { x: leBefore.x, y: leBefore.y };

  stepPitchSimulation(sim, {
    homeFormation: '4-3-3',
    awayFormation: '4-4-2',
    homePosture: 'Atacar',
    awayPosture: 'Equilibrado',
    homeModel: 'Jogada pelas pontas',
    awayModel: 'Equilibrado',
    homePlayers: swappedXI,
    awayPlayers: awayXI,
    activeEvent: neutralPass,
    eventProgress: 0.4,
    visibleEvents: [neutralPass],
    cameraMode: 'fm_full',
    dt: 1 / 30,
  });
  const leAfterFirstFrame = sim.homeActors.find((a) => a.playerId === lePlayer.id)!;
  const swapStep = Math.hypot(leAfterFirstFrame.x - leBeforeCoord.x, leAfterFirstFrame.y - leBeforeCoord.y);
  assert.ok(swapStep < 2.0, `Troca de função (LE->PE) deve preservar continuidade cinemática sem teleporte (salto ${swapStep.toFixed(2)}u)`);
  assert.equal(leAfterFirstFrame.position, 'PE', 'Lateral movido para ponta deve assumir a função tática PE imediatamente');

  // Step forward so former LE physically runs up into attacking winger zone
  for (let i = 0; i < 95; i++) {
    stepPitchSimulation(sim, {
      homeFormation: '4-3-3',
      awayFormation: '4-4-2',
      homePosture: 'Atacar',
      awayPosture: 'Equilibrado',
      homeModel: 'Jogada pelas pontas',
      awayModel: 'Equilibrado',
      homePlayers: swappedXI,
      awayPlayers: awayXI,
      activeEvent: neutralPass,
      eventProgress: 0.45,
      visibleEvents: [neutralPass],
      cameraMode: 'fm_full',
      dt: 1 / 25,
    });
  }
  const leAsWinger = sim.homeActors.find((a) => a.playerId === lePlayer.id)!;
  assert.ok(leAsWinger.x > 64, `Lateral deslocado para PE deve avançar para zona de ponta ofensiva (x=${leAsWinger.x.toFixed(1)})`);

  // 4. Live substitution: bring a VOL/DEF bench player into striker slot (slot 9) -> enters from touchline & deepens collective line!
  const subbedXI = [...homeXI];
  subbedXI[9] = { ...benchVol, posicao: 'VOL' };
  const simSub = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  stepPitchSimulation(simSub, {
    homeFormation: '4-3-3',
    awayFormation: '4-4-2',
    homePosture: 'Equilibrado',
    awayPosture: 'Equilibrado',
    homeModel: 'Equilibrado',
    awayModel: 'Equilibrado',
    homePlayers: subbedXI,
    awayPlayers: awayXI,
    activeEvent: neutralPass,
    eventProgress: 0.3,
    visibleEvents: [neutralPass],
    cameraMode: 'fm_full',
    dt: 1 / 30,
  });
  const incomingActor = simSub.homeActors.find((a) => a.playerId === benchVol.id)!;
  assert.ok(incomingActor, 'Substituto deve entrar imediatamente na simulação');
  assert.equal(incomingActor.subbedIn, true, 'Substituto recém-entrado deve ter flag subbedIn');
  assert.ok(incomingActor.y >= 94, `Substituto deve iniciar junto à linha lateral técnica (y=${incomingActor.y.toFixed(1)})`);
  assert.equal(incomingActor.position, 'ATA', 'Substituto deve assumir o slot definido pela substituição');
});

test('FM 2D: organização defensiva vs ofensiva (morphing), expulsão com 10 jogadores reorganiza linhas e bolas paradas cumprem preparação', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const home = clubs[0];
  const away = clubs[1];
  const homeSquad = players.filter((p) => p.clubeId === home.id);
  const awaySquad = players.filter((p) => p.clubeId === away.id);
  const homeXI = home.tatica.titulares.map((id) => homeSquad.find((p) => p.id === id)!).filter(Boolean);
  const awayXI = away.tatica.titulares.map((id) => awaySquad.find((p) => p.id === id)!).filter(Boolean);

  // 1. In-possession width & attacking depth vs Out-of-possession compact defensive block
  const simAtt = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const simDef = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const homePossEv: import('../types/domain').MatchEvent = {
    id: 'fm_morph_att',
    minuto: 20,
    segundo: 15,
    tipo: 'pass',
    lado: 'home',
    clubId: home.id,
    playerId: homeXI[5].id,
    playerName: homeXI[5].nome,
    secondaryPlayerId: homeXI[6].id,
    secondaryPlayerName: homeXI[6].nome,
    origem: { x: 50, y: 50 },
    destino: { x: 56, y: 48 },
    texto: `${homeXI[5].nome} organiza a posse no círculo central.`,
  };
  const awayPossEv: import('../types/domain').MatchEvent = {
    ...homePossEv,
    id: 'fm_morph_def',
    lado: 'away',
    clubId: away.id,
    playerId: awayXI[5].id,
    playerName: awayXI[5].nome,
    secondaryPlayerId: awayXI[6].id,
    secondaryPlayerName: awayXI[6].nome,
    origem: { x: 50, y: 50 },
    destino: { x: 44, y: 52 },
  };
  for (let i = 0; i < 85; i++) {
    stepPitchSimulation(simAtt, {
      homeFormation: '4-3-3',
      awayFormation: '4-4-2',
      homePosture: 'Equilibrado',
      awayPosture: 'Equilibrado',
      homeModel: 'Equilibrado',
      awayModel: 'Equilibrado',
      homePlayers: homeXI,
      awayPlayers: awayXI,
      activeEvent: homePossEv,
      eventProgress: 0.45,
      visibleEvents: [homePossEv],
      dt: 1 / 25,
    });
    stepPitchSimulation(simDef, {
      homeFormation: '4-3-3',
      awayFormation: '4-4-2',
      homePosture: 'Equilibrado',
      awayPosture: 'Equilibrado',
      homeModel: 'Equilibrado',
      awayModel: 'Equilibrado',
      homePlayers: homeXI,
      awayPlayers: awayXI,
      activeEvent: awayPossEv,
      eventProgress: 0.45,
      visibleEvents: [awayPossEv],
      dt: 1 / 25,
    });
  }
  const attWingerSpread = Math.abs(simAtt.homeActors[8].y - simAtt.homeActors[10].y);
  const defWingerSpread = Math.abs(simDef.homeActors[8].y - simDef.homeActors[10].y);
  const attAvgX = simAtt.homeActors.slice(1).reduce((s, a) => s + a.x, 0) / 10;
  const defAvgX = simDef.homeActors.slice(1).reduce((s, a) => s + a.x, 0) / 10;
  assert.ok(attAvgX > defAvgX + 8, `Organização ofensiva (${attAvgX.toFixed(1)}) deve ser mais avançada que defensiva (${defAvgX.toFixed(1)})`);
  assert.ok(attWingerSpread > defWingerSpread + 6, `Amplitude ofensiva (${attWingerSpread.toFixed(1)}) deve abrir mais que o bloco defensivo compacto (${defWingerSpread.toFixed(1)})`);

  // 2. Red card to a center-back (slot 2) triggers real 10-man defensive reorganization (midfielder drops in & backline rebalances!)
  const simRed = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const redCbEv: import('../types/domain').MatchEvent = {
    id: 'fm_red_cb',
    minuto: 54,
    segundo: 20,
    tipo: 'red_card',
    lado: 'home',
    clubId: home.id,
    playerId: homeXI[2].id,
    playerName: homeXI[2].nome,
    origem: { x: 40, y: 45 },
    destino: { x: 40, y: 45 },
    texto: `Cartão vermelho direto para o zagueiro ${homeXI[2].nome}!`,
  };
  for (let i = 0; i < 80; i++) {
    stepPitchSimulation(simRed, {
      homeFormation: '4-3-3',
      awayFormation: '4-4-2',
      homePosture: 'Equilibrado',
      awayPosture: 'Equilibrado',
      homeModel: 'Equilibrado',
      awayModel: 'Equilibrado',
      homePlayers: homeXI,
      awayPlayers: awayXI,
      activeEvent: awayPossEv,
      eventProgress: 0.45,
      visibleEvents: [redCbEv, awayPossEv],
      dt: 1 / 25,
    });
  }
  const activeOutfield = simRed.homeActors.filter((a) => !a.isGk && !a.isSentOff);
  assert.equal(activeOutfield.length, 9, 'Com 1 expulso, devem restar exatamente 9 jogadores de linha ativos');
  const volDropBack = simRed.homeActors[5]; // VOL slot drops into defense to close the CB hole!
  assert.ok(volDropBack.x < 42, `Volante deve recuar para cobrir a linha defensiva após expulsão do zagueiro (x=${volDropBack.x.toFixed(1)})`);

  // 3. Corner Kick mandatory preparation: ball sits on exact corner quadrant arc BEFORE delivery!
  const simCorner = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const cornerEv: import('../types/domain').MatchEvent = {
    id: 'fm_corner_prep',
    minuto: 33,
    segundo: 12,
    tipo: 'corner',
    lado: 'home',
    clubId: home.id,
    playerId: homeXI[8].id,
    playerName: homeXI[8].nome,
    origem: { x: 96, y: 8 },
    destino: { x: 90, y: 50 },
    texto: `Escanteio na direita para ${home.nomeCurto}.`,
  };
  for (let i = 0; i < 90; i++) {
    stepPitchSimulation(simCorner, {
      homeFormation: '4-3-3',
      awayFormation: '4-4-2',
      homePosture: 'Atacar',
      awayPosture: 'Defender',
      homeModel: 'Jogada pelas pontas',
      awayModel: 'Contra-ataque',
      homePlayers: homeXI,
      awayPlayers: awayXI,
      activeEvent: cornerEv,
      eventProgress: 0.35, // inside mandatory prepare phase!
      visibleEvents: [cornerEv],
      dt: 1 / 25,
    });
  }
  assert.equal(simCorner.currentPhase, 'prepare', 'Escanteio deve permanecer em preparação antes da cobrança');
  assert.ok(simCorner.ball.x >= 98.5 && simCorner.ball.y <= 2.2, `Bola deve estar posicionada no arco do escanteio (x=${simCorner.ball.x.toFixed(1)}, y=${simCorner.ball.y.toFixed(1)})`);
  const cornerTaker = simCorner.homeActors[simCorner.activePlay!.primarySlot];
  assert.ok(Math.hypot(cornerTaker.x - simCorner.ball.x, cornerTaker.y - simCorner.ball.y) < 5.5, 'Cobrador do escanteio deve chegar à bandeirinha antes do levantamento');

  // 4. Free Kick wall size scales with distance/angle + Throw-in & Offside classification
  const simFkClose = createInitialPitchState('4-3-3', '4-4-2', homeXI, awayXI);
  const fkCloseEv: import('../types/domain').MatchEvent = {
    id: 'fm_fk_close',
    minuto: 62,
    segundo: 4,
    tipo: 'foul',
    lado: 'away',
    clubId: away.id,
    playerId: awayXI[2].id,
    playerName: awayXI[2].nome,
    origem: { x: 80, y: 48 }, // central ~20m out -> 4-man wall!
    destino: { x: 80, y: 48 },
    texto: `Falta frontal perigosíssima na entrada da área!`,
  };
  for (let i = 0; i < 45; i++) {
    stepPitchSimulation(simFkClose, {
      homeFormation: '4-3-3',
      awayFormation: '4-4-2',
      homePosture: 'Atacar',
      awayPosture: 'Defender',
      homeModel: 'Equilibrado',
      awayModel: 'Equilibrado',
      homePlayers: homeXI,
      awayPlayers: awayXI,
      activeEvent: fkCloseEv,
      eventProgress: 0.4,
      visibleEvents: [fkCloseEv],
      dt: 1 / 25,
    });
  }
  assert.equal(simFkClose.activePlay?.wallSize, 4, 'Falta frontal próxima à área deve montar barreira com 4 jogadores');
  const wallCount = simFkClose.awayActors.filter((a) => a.state === 'set_piece_wall').length;
  assert.equal(wallCount, 4, 'Exatamente 4 defensores devem compor a barreira na falta frontal');

  const offsideEv: import('../types/domain').MatchEvent = {
    id: 'fm_offside_ev',
    minuto: 71,
    segundo: 8,
    tipo: 'foul',
    lado: 'home',
    clubId: home.id,
    playerId: homeXI[9].id,
    playerName: homeXI[9].nome,
    origem: { x: 64, y: 50 },
    destino: { x: 82, y: 46 },
    texto: `Impedimento marcado! ${homeXI[9].nome} partiu adiantado.`,
  };
  const throwInEv: import('../types/domain').MatchEvent = {
    id: 'fm_throw_ev',
    minuto: 41,
    segundo: 22,
    tipo: 'pass',
    lado: 'home',
    clubId: home.id,
    playerId: homeXI[1].id,
    playerName: homeXI[1].nome,
    secondaryPlayerId: homeXI[8].id,
    secondaryPlayerName: homeXI[8].nome,
    origem: { x: 60, y: 2 },
    destino: { x: 68, y: 14 },
    texto: `Arremesso lateral cobrado rápido por ${homeXI[1].nome}.`,
  };
  assert.equal(classifyPlaySubType(offsideEv, null, 'Equilibrado'), 'offside');
  assert.equal(classifyPlaySubType(throwInEv, null, 'Equilibrado'), 'throw_in');
});

test('FM 2D: inteligência tática dos bots adapta formação e postura ao placar, expulsão, substituições e pressão', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const botClub = clubs[2];
  const botSquad = players.filter((p) => p.clubeId === botClub.id);
  const botXI = botClub.tatica.titulares.map((id) => botSquad.find((p) => p.id === id)!).filter(Boolean);

  // 1. Losing late -> switches to aggressive attacking formation + Atacar
  const losingDecision = computeLiveBotVisualTactics({
    baseFormation: '4-4-2',
    basePosture: 'Equilibrado',
    baseModel: 'Equilibrado',
    minute: 66,
    goalsFor: 0,
    goalsAgainst: 1,
    redCardsFor: 0,
    redCardsAgainst: 0,
    activePlayers: botXI,
    possessionPct: 48,
    shotsFor: 6,
    shotsAgainst: 7,
    clubSeed: botClub.id,
  });
  assert.equal(losingDecision.posture, 'Atacar');
  assert.ok(losingDecision.formation === '3-4-3' || losingDecision.formation === '3-5-2');
  assert.ok(losingDecision.tacticalNote);

  // 2. Winning late -> drops into protective 5-3-2 / 4-1-4-1 + Defender + Contra-ataque
  const winningDecision = computeLiveBotVisualTactics({
    baseFormation: '4-3-3',
    basePosture: 'Equilibrado',
    baseModel: 'Posse de bola',
    minute: 76,
    goalsFor: 2,
    goalsAgainst: 1,
    redCardsFor: 0,
    redCardsAgainst: 0,
    activePlayers: botXI,
    possessionPct: 52,
    shotsFor: 10,
    shotsAgainst: 8,
    clubSeed: botClub.id,
  });
  assert.equal(winningDecision.formation, '5-3-2');
  assert.equal(winningDecision.posture, 'Defender');
  assert.equal(winningDecision.model, 'Contra-ataque');

  // 3. Red card -> immediate compact reorganization
  const redDecision = computeLiveBotVisualTactics({
    baseFormation: '4-3-3',
    basePosture: 'Atacar',
    baseModel: 'Posse de bola',
    minute: 42,
    goalsFor: 1,
    goalsAgainst: 1,
    redCardsFor: 1,
    redCardsAgainst: 0,
    activePlayers: botXI,
    possessionPct: 45,
    shotsFor: 5,
    shotsAgainst: 6,
    clubSeed: botClub.id,
  });
  assert.equal(redDecision.formation, '4-1-4-1');
  assert.equal(redDecision.posture, 'Defender');

  // 4. Opponent heavy territorial pressure -> adapts to absorb & counter
  const underPressureDecision = computeLiveBotVisualTactics({
    baseFormation: '4-3-3',
    basePosture: 'Equilibrado',
    baseModel: 'Posse de bola',
    minute: 38,
    goalsFor: 0,
    goalsAgainst: 0,
    redCardsFor: 0,
    redCardsAgainst: 0,
    activePlayers: botXI,
    possessionPct: 35,
    shotsFor: 2,
    shotsAgainst: 9,
    clubSeed: botClub.id,
  });
  assert.equal(underPressureDecision.formation, '4-1-4-1');
  assert.equal(underPressureDecision.model, 'Contra-ataque');
});

test('63. Outras Despesas: manutenção de estádio nos jogos em casa (retirado da bilheteria conforme o estádio), logística visitante e manutenção mensal de CT/Base/DM', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const flamengo = clubs.find((c) => c.id === 'flamengo')!; // Maracanã ~78k
  const mirassol = clubs.find((c) => c.id === 'mirassol')!; // Campos Maia ~15k
  const palmeiras = clubs.find((c) => c.id === 'palmeiras')!;

  // 1. Stadium maintenance scales with the club's stadium capacity & infrastructure level
  const flaGate = computeMatchGateRevenue({
    homeClub: flamengo,
    awayClub: palmeiras,
    homeRank: 2,
    awayRank: 3,
    roundNumber: 5,
  });
  const mirGate = computeMatchGateRevenue({
    homeClub: mirassol,
    awayClub: palmeiras,
    homeRank: 12,
    awayRank: 3,
    roundNumber: 5,
  });

  assert.ok(
    flaGate.custoManutencaoEstadio > mirGate.custoManutencaoEstadio,
    `Estádio maior (${flamengo.estadio}: ${flaGate.custoManutencaoEstadio}) deve ter custo de manutenção superior ao estádio menor (${mirassol.estadio}: ${mirGate.custoManutencaoEstadio})`
  );
  assert.equal(
    flaGate.bilheteriaLiquida,
    flaGate.bilheteriaEstimada - flaGate.custoManutencaoEstadio,
    'Bilheteria líquida deve descontar exatamente o custo de manutenção do estádio'
  );

  // Higher stadium infrastructure level increases stadium maintenance cost
  const maintLvl2 = computeHomeStadiumMaintenanceCost({
    homeClub: { ...mirassol, infra: { ...mirassol.infra, estadioNivel: 2 } },
    bilheteriaBruta: 600_000,
    publicoPresente: 12_000,
  });
  const maintLvl5 = computeHomeStadiumMaintenanceCost({
    homeClub: { ...mirassol, infra: { ...mirassol.infra, estadioNivel: 5 } },
    bilheteriaBruta: 600_000,
    publicoPresente: 12_000,
  });
  assert.ok(maintLvl5 > maintLvl2, 'Nível maior de estádio deve elevar proporcionalmente a manutenção');

  // 2. Verify applyRoundResultsToCareer deducts stadium maintenance from bilheteria in caixa and logs Outras despesas
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, Date.now(), 2026);
  const r1Fixtures = fixtures.filter((f) => f.rodada === 1);
  const sampleFixture = r1Fixtures[0];
  const homeBefore = clubs.find((c) => c.id === sampleFixture.homeClubId)!;
  const awayBefore = clubs.find((c) => c.id === sampleFixture.awayClubId)!;

  const roundResults = new Map();
  for (const fx of r1Fixtures) {
    const hc = clubs.find((c) => c.id === fx.homeClubId)!;
    const ac = clubs.find((c) => c.id === fx.awayClubId)!;
    const res = simulateMatch({
      fixtureId: fx.id,
      seed: fx.seed,
      homeClub: hc,
      awayClub: ac,
      homeSquad: players.filter((p) => p.clubeId === hc.id),
      awaySquad: players.filter((p) => p.clubeId === ac.id),
      config: TEST_CONFIG,
      roundNumber: 1,
    });
    roundResults.set(fx.id, res);
  }

  const initialState: CareerState = {
    version: '3',
    config: TEST_CONFIG,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    phase: 'active' as const,
    janelaAbertaAte: Date.now() + 3600_000,
    clockNowMs: Date.now(),
    clockPaused: false,
    clockSpeedMultiplier: 1 as const,
    observerMode: false,
    currentUserId: 'u1',
    currentUserName: 'Tester',
    participants: [],
    chat: [],
    clubs,
    players,
    marketPool: [],
    watchlistIds: [],
    auctions: [],
    incomingOffers: [],
    transfers: [],
    fixtures,
    activeCups: null,
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: Date.now(),
    stateRevision: 1,
  };

  const afterR1 = applyRoundResultsToCareer(initialState, 1, roundResults);
  const sampleRes = roundResults.get(sampleFixture.id)!;
  const homeAfter = afterR1.clubs.find((c) => c.id === homeBefore.id)!;
  const awayAfter = afterR1.clubs.find((c) => c.id === awayBefore.id)!;

  // Home club: caixa increased by (bilheteriaEstimada - custoManutencaoEstadio)
  assert.ok(sampleRes.custoManutencaoEstadio > 0);
  assert.equal(
    homeAfter.caixa,
    homeBefore.caixa + sampleRes.bilheteriaEstimada - sampleRes.custoManutencaoEstadio,
    'Caixa do mandante deve receber a bilheteria já descontada da manutenção do estádio'
  );
  const homeMaintRecord = homeAfter.financasHistorico.find(
    (r) => r.id === `${homeBefore.id}_stad_maint_r1`
  );
  assert.ok(homeMaintRecord, 'Mandante deve registrar despesa de manutenção do estádio no histórico');
  assert.equal(homeMaintRecord!.categoria, 'Infraestrutura');
  assert.equal(homeMaintRecord!.tipo, 'despesa');
  assert.equal(homeMaintRecord!.valor, sampleRes.custoManutencaoEstadio);

  // Away club: records away delegation travel & logistics expense in Outras despesas
  const awayLogRecord = awayAfter.financasHistorico.find(
    (r) => r.id === `${awayBefore.id}_away_log_r1`
  );
  assert.ok(awayLogRecord, 'Visitante deve registrar despesa de logística e viagem em Outras despesas');
  assert.equal(awayLogRecord!.categoria, 'Infraestrutura');
  assert.equal(awayLogRecord!.tipo, 'despesa');

  // Verify buildClubFinanceTimeline aggregates these into totalOtherExpenses (Outras despesas)
  const homeSquadWages = afterR1.players
    .filter((p) => p.clubeId === homeAfter.id)
    .reduce((s, p) => s + p.salarioMensal, 0);
  const homeTimeline = buildClubFinanceTimeline(homeAfter, homeSquadWages, 1, TEST_CONFIG, {
    seasonYear: 2026,
    periodFilter: 'season',
  });
  assert.equal(
    homeTimeline.summary.totalOtherExpenses,
    sampleRes.custoManutencaoEstadio,
    'Outras despesas deve contabilizar a manutenção do estádio descontada da bilheteria'
  );

  // Verify monthly facilities upkeep helper
  const upkeep = computeMonthlyFacilitiesUpkeepCost(flamengo);
  assert.ok(upkeep >= 40_000 && upkeep <= 200_000);
  const awayLogistics = computeAwayMatchLogisticsCost({
    awayClub: flamengo,
    homeClub: palmeiras,
    competitionId: 'libertadores',
  });
  assert.ok(awayLogistics >= 35_000);
});

test('64. Notícias dos Clubes vs Contratações da Liga: separação estrita e cobertura completa de diretoria, brigas da Série A e copas', () => {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, Date.now(), 2026);
  const r1Fixtures = fixtures.filter((f) => f.rodada === 1);
  const roundResults = new Map();
  for (const fx of r1Fixtures) {
    const hc = clubs.find((c) => c.id === fx.homeClubId)!;
    const ac = clubs.find((c) => c.id === fx.awayClubId)!;
    roundResults.set(
      fx.id,
      simulateMatch({
        fixtureId: fx.id,
        seed: fx.seed,
        homeClub: hc,
        awayClub: ac,
        homeSquad: players.filter((p) => p.clubeId === hc.id),
        awaySquad: players.filter((p) => p.clubeId === ac.id),
        config: TEST_CONFIG,
        roundNumber: 1,
      })
    );
  }

  const activeCups = createSeasonCupsState(2026, clubs, players, computeStandings(clubs, fixtures));
  const baseState: CareerState = {
    version: '3',
    config: TEST_CONFIG,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    phase: 'active' as const,
    janelaAbertaAte: Date.now() + 3600_000,
    clockNowMs: Date.now(),
    clockPaused: false,
    clockSpeedMultiplier: 1 as const,
    observerMode: false,
    currentUserId: 'u1',
    currentUserName: 'Tester',
    participants: [],
    chat: [],
    clubs,
    players,
    marketPool: [],
    watchlistIds: [],
    auctions: [],
    incomingOffers: [],
    transfers: [],
    fixtures,
    activeCups,
    standingsPreviousOrder: {},
    news: [
      {
        id: 'mkt_sample_1',
        rodada: 1,
        categoria: 'Mercado' as const,
        titulo: 'CONTRATAÇÃO: Palmeiras fecha com reforço',
        resumo: 'Negócio fechado por R$ 40 mi.',
        timestamp: Date.now(),
      },
    ],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: Date.now(),
    stateRevision: 1,
  };

  const afterR1 = applyRoundResultsToCareer(baseState, 1, roundResults);
  const standings = computeStandings(afterR1.clubs, afterR1.fixtures);

  const clubNews = buildComprehensiveClubNewsFeed({
    news: afterR1.news,
    clubs: afterR1.clubs,
    players: afterR1.players,
    fixtures: afterR1.fixtures,
    standings,
    rodadaAtual: afterR1.rodadaAtual,
    temporadaAtual: afterR1.temporadaAtual,
    clockNowMs: afterR1.clockNowMs,
    activeCups: afterR1.activeCups ?? activeCups,
    userClub: afterR1.clubs[0],
    limit: 24,
  });

  // 1. Strictly NO market/transfer news in "Notícias dos Clubes"
  assert.ok(
    clubNews.every((n) => n.categoria !== 'Mercado'),
    'Notícias dos Clubes não deve exibir notícias de contratações/mercado'
  );

  // 2. Includes Brasileirão table battles: Título, G4, Pré-Libertadores, Sul-Americana, Z4 — cleanly formatted WITHOUT wins (XV) or goal difference (SG)
  const subcats = new Set(clubNews.map((n) => n.subcategoria));
  const battleSubcats = [
    'Briga pelo Título',
    'Briga pelo G4',
    'Pré-Libertadores',
    'Vaga Sul-Americana',
    'Briga no Z4',
  ];
  for (const sc of battleSubcats) {
    assert.ok(subcats.has(sc), `Deve conter notícia limpa de ${sc}`);
  }
  const battleItems = clubNews.filter((n) => battleSubcats.includes(n.subcategoria ?? ''));
  for (const item of battleItems) {
    assert.ok(
      !item.resumo.includes('SG ') && !/\d+V\b/.test(item.resumo),
      `Notícia de briga na tabela (${item.subcategoria}) não deve poluir com vitórias ou saldo de gols: ${item.resumo}`
    );
  }

  // 3. Includes wider season storylines (Momento na Temporada, Desempenho dos Clubes, Força em Casa, Elenco & Temporada, Giro da Rodada, Protagonistas da Temporada)
  const seasonSubcats = [
    'Momento na Temporada',
    'Ajustes na Temporada',
    'Desempenho dos Clubes',
    'Força em Casa',
    'Elenco & Temporada',
    'Protagonistas da Temporada',
    'Giro da Rodada',
  ];
  const matchedSeasonStories = seasonSubcats.filter((sc) => subcats.has(sc));
  assert.ok(
    matchedSeasonStories.length >= 4,
    `Deve conter um leque amplo de notícias sobre a temporada dos clubes (encontrados: ${matchedSeasonStories.join(', ')})`
  );

  // 4. Includes board satisfaction (Diretoria Animada) and dissatisfaction/pressure (Diretoria Insatisfeita / Cobrança)
  assert.ok(subcats.has('Diretoria Animada'), 'Deve conter notícias de animação da diretoria conforme metas');
  assert.ok(
    subcats.has('Diretoria Insatisfeita') || subcats.has('Cobrança da Diretoria'),
    'Deve conter notícias de insatisfação/cobrança da diretoria conforme metas'
  );

  // 5. Includes Libertadores, Sul-Americana, and Copa do Brasil coverage
  assert.ok(subcats.has('CONMEBOL Libertadores'), 'Deve conter cobertura da CONMEBOL Libertadores');
  assert.ok(subcats.has('Copa Sul-Americana'), 'Deve conter cobertura da Copa Sul-Americana');
  assert.ok(subcats.has('Copa do Brasil'), 'Deve conter cobertura da Copa do Brasil');

  // 6. Rotates lead stories across rounds so consecutive rounds do not display the exact same static headlines
  const clubNewsRound2 = buildComprehensiveClubNewsFeed({
    news: afterR1.news,
    clubs: afterR1.clubs,
    players: afterR1.players,
    fixtures: afterR1.fixtures,
    standings,
    rodadaAtual: 2,
    temporadaAtual: afterR1.temporadaAtual,
    clockNowMs: afterR1.clockNowMs + 86400_000,
    activeCups: afterR1.activeCups ?? activeCups,
    userClub: afterR1.clubs[0],
    limit: 24,
  });
  assert.notEqual(
    clubNews[0]?.titulo,
    clubNewsRound2[0]?.titulo,
    'A manchete de abertura deve variar entre rodadas para não repetir sempre a mesma ordem e texto'
  );
});






