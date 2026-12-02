import { CareerConfig, Club, CompetitionId, MatchResult } from '../types/domain';

export interface MatchGateRevenueInput {
  homeClub: Club;
  awayClub: Club;
  /** 1..20 standings position of the home club (defaults to 10 if early/unspecified) */
  homeRank?: number;
  /** 1..20 standings position of the away club (defaults to 10 if early/unspecified) */
  awayRank?: number;
  /** Current round 1..38 (defaults to 1) */
  roundNumber?: number;
  /** Optional competition id (brasileirao, libertadores, copa_do_brasil, sul_americana) */
  competitionId?: CompetitionId;
  /** Optional stage label (e.g. 'Final', 'Semifinais', 'Quartas de Final', 'Fase de Grupos') */
  stageLabel?: string;
  /** Career economy ticket multiplier (default 1) */
  multiplicadorBilheteria?: number;
  /** Deterministic variance in [-1, 1] from match RNG (defaults to 0 for projections) */
  randomVariance?: number;
}

export interface MatchGateRevenueResult {
  publicoPresente: number;
  bilheteriaEstimada: number;
  custoManutencaoEstadio: number;
  bilheteriaLiquida: number;
  ticketMedio: number;
  taxaOcupacao: number;
  importanciaMultiplicador: number;
  importanciaLabel: string;
}

export interface AwayTvQuotaInput {
  homeClub: Club;
  awayClub: Club;
  homeRank?: number;
  awayRank?: number;
  roundNumber?: number;
  competitionId?: CompetitionId;
  stageLabel?: string;
  multiplicadorTv?: number;
}

/**
 * Computes a momentum modifier in [-0.10, +0.10] from the club's recent form (últimos 5 jogos).
 * Hot streaks bring fans to the stadium; poor runs reduce walk-up attendance.
 */
function computeRecentFormAttendanceDelta(formaRecente?: ('V' | 'E' | 'D')[]): number {
  if (!formaRecente || formaRecente.length === 0) return 0;
  let pts = 0;
  for (const r of formaRecente.slice(-5)) {
    if (r === 'V') pts += 3;
    else if (r === 'E') pts += 1;
  }
  const maxPts = formaRecente.slice(-5).length * 3;
  const pct = pts / Math.max(1, maxPts); // 0..1
  // Center at 0.45 (~normal form); winning streak lifts fill rate up to +10%, slump drops up to -9%
  return Math.max(-0.09, Math.min(0.10, (pct - 0.45) * 0.19));
}

function getCompetitionMatchdayBoost(
  competitionId?: CompetitionId,
  stageLabel?: string
): { fillDelta: number; priceDelta: number; tvDelta: number; label?: string } {
  if (!competitionId || competitionId === 'brasileirao') {
    return { fillDelta: 0, priceDelta: 0, tvDelta: 0 };
  }
  const stage = (stageLabel ?? '').toLowerCase();
  const isFinal = stage.includes('final') && !stage.includes('semi') && !stage.includes('oitavas') && !stage.includes('quartas');
  const isKnockout =
    stage.includes('semi') || stage.includes('quarta') || stage.includes('oitava') || stage.includes('playoff');

  if (competitionId === 'libertadores') {
    if (isFinal) return { fillDelta: 0.18, priceDelta: 0.34, tvDelta: 0.42, label: 'Final da Libertadores' };
    if (isKnockout) return { fillDelta: 0.14, priceDelta: 0.22, tvDelta: 0.24, label: 'Mata-Mata da Libertadores' };
    return { fillDelta: 0.08, priceDelta: 0.10, tvDelta: 0.12, label: 'CONMEBOL Libertadores' };
  }
  if (competitionId === 'copa_do_brasil') {
    if (isFinal) return { fillDelta: 0.16, priceDelta: 0.28, tvDelta: 0.34, label: 'Final da Copa do Brasil' };
    if (isKnockout) return { fillDelta: 0.10, priceDelta: 0.14, tvDelta: 0.15, label: 'Mata-Mata da Copa do Brasil' };
    return { fillDelta: 0.06, priceDelta: 0.06, tvDelta: 0.08, label: 'Copa do Brasil' };
  }
  // sul_americana
  if (isFinal) return { fillDelta: 0.12, priceDelta: 0.20, tvDelta: 0.22, label: 'Final da Sul-Americana' };
  if (isKnockout) return { fillDelta: 0.08, priceDelta: 0.10, tvDelta: 0.12, label: 'Mata-Mata da Sul-Americana' };
  return { fillDelta: 0.04, priceDelta: 0.05, tvDelta: 0.06, label: 'Copa Sul-Americana' };
}

/**
 * Pure, deterministic stadium attendance & home net gate revenue calculator.
 * Calibrated to EA Sports FC 26 Career Mode / Brazilian Série A net matchday economics
 * (after stadium operating costs, taxes, and matchday logistics).
 */
export function computeMatchGateRevenue(input: MatchGateRevenueInput): MatchGateRevenueResult {
  const {
    homeClub,
    awayClub,
    homeRank = 10,
    awayRank = 10,
    roundNumber = 1,
    competitionId,
    stageLabel,
    multiplicadorBilheteria = 1,
    randomVariance = 0,
  } = input;

  const isDerby = homeClub.estado === awayClub.estado && homeClub.id !== awayClub.id;
  const isTitleOrG4Clash = homeRank <= 4 && awayRank <= 6;
  const isTopBattle = homeRank <= 6 || awayRank <= 4;
  const isRelegationSixPointer = roundNumber >= 12 && homeRank >= 15 && awayRank >= 14;
  const isLateSeasonDecisive =
    roundNumber >= 28 && (homeRank <= 6 || homeRank >= 15 || awayRank <= 4);

  // 1. Base club attendance appeal from fanbase relative to stadium capacity & reputation
  const fanbaseRatio = Math.min(1, Math.log10(Math.max(200_000, homeClub.torcida) / 200_000) / 2.35);
  const awayDraw = Math.min(1, Math.log10(Math.max(200_000, awayClub.torcida) / 200_000) / 2.35);
  let fillRate = 0.28 + fanbaseRatio * 0.32 + awayDraw * 0.08 + ((homeClub.reputacao - 68) / 24) * 0.08;

  // Club's current sporting moment (form streak + standings momentum)
  fillRate += computeRecentFormAttendanceDelta(homeClub.formaRecente);
  if (homeRank <= 3 && roundNumber >= 4) fillRate += 0.05;
  else if (homeRank >= 17 && roundNumber >= 8 && !isRelegationSixPointer) fillRate -= 0.06;

  // 2. Match importance modifiers from live standings + state rivalry + cup stage
  let priceImportanceMult = 1.0;
  let importanciaLabel = 'Jogo de Tabela';

  if (isTitleOrG4Clash) {
    fillRate += 0.20;
    priceImportanceMult += 0.30;
    importanciaLabel = 'Confronto Direto pelo G4';
  } else if (isTopBattle) {
    fillRate += 0.11;
    priceImportanceMult += 0.15;
    importanciaLabel = 'Disputa pela Parte de Cima';
  } else if (isRelegationSixPointer) {
    fillRate += 0.14;
    priceImportanceMult += 0.04;
    importanciaLabel = 'Decisão contra o Z4';
  } else if (homeRank >= 8 && homeRank <= 14 && awayRank >= 8 && awayRank <= 14) {
    fillRate -= 0.03;
    priceImportanceMult -= 0.04;
    importanciaLabel = 'Meio de Tabela';
  }

  if (isDerby) {
    fillRate += 0.14;
    priceImportanceMult += 0.18;
    importanciaLabel = isTitleOrG4Clash ? 'Clássico Decisivo (G4)' : 'Clássico Estadual';
  }

  if (isLateSeasonDecisive) {
    fillRate += 0.08;
    priceImportanceMult += 0.12;
  }

  const cupBoost = getCompetitionMatchdayBoost(competitionId, stageLabel);
  if (cupBoost.label) {
    fillRate += cupBoost.fillDelta;
    priceImportanceMult += cupBoost.priceDelta;
    importanciaLabel = cupBoost.label;
  }

  // Stadium upgrades improve comfort, VIP sectors, and attendance retention
  const estadioNivel = Math.max(1, homeClub.infra?.estadioNivel ?? 1);
  fillRate += (estadioNivel - 1) * 0.02;

  // Apply gentle deterministic variance (±4.5%)
  const clampedVariance = Math.max(-1, Math.min(1, randomVariance));
  fillRate = Math.max(0.22, Math.min(0.98, fillRate + clampedVariance * 0.045));

  const publicoPresente = Math.max(
    1_500,
    Math.min(homeClub.capacidadeEstadio, Math.round(homeClub.capacidadeEstadio * fillRate))
  );

  // 3. Realistic net matchday yield per attendee in BRL (after stadium operating/security/tax costs)
  // Large >44k public/mega arenas carry higher fixed matchday rent & lower average popular-sector yield
  const reputationNorm = Math.max(0, Math.min(1, (homeClub.reputacao - 68) / 24));
  const stadiumNetEfficiency =
    homeClub.capacidadeEstadio > 44_000
      ? Math.pow(44_000 / homeClub.capacidadeEstadio, 0.28)
      : 1.0;
  const baseTicket = (18 + reputationNorm * 14 + (estadioNivel - 1) * 2.5) * stadiumNetEfficiency;
  const clampedImportanceMult = Math.max(0.9, Math.min(1.65, priceImportanceMult));
  const ticketMedio = Math.round(baseTicket * clampedImportanceMult);

  const bilheteriaEstimada = Math.round(
    publicoPresente * ticketMedio * (multiplicadorBilheteria || 1)
  );

  const custoManutencaoEstadio = computeHomeStadiumMaintenanceCost({
    homeClub,
    bilheteriaBruta: bilheteriaEstimada,
    publicoPresente,
    competitionId,
  });

  return {
    publicoPresente,
    bilheteriaEstimada,
    custoManutencaoEstadio,
    bilheteriaLiquida: Math.max(0, bilheteriaEstimada - custoManutencaoEstadio),
    ticketMedio,
    taxaOcupacao: Number((publicoPresente / Math.max(1, homeClub.capacidadeEstadio)).toFixed(3)),
    importanciaMultiplicador: Number(clampedImportanceMult.toFixed(2)),
    importanciaLabel,
  };
}

/**
 * Computes stadium maintenance & matchday operational cost deducted from home match gate revenue.
 * Scales deterministically with the club's stadium capacity (capacidadeEstadio), stadium infrastructure
 * level (infra.estadioNivel), attendance, and gross gate revenue.
 */
export function computeHomeStadiumMaintenanceCost(params: {
  homeClub: Club;
  bilheteriaBruta: number;
  publicoPresente?: number;
  competitionId?: CompetitionId;
}): number {
  const { homeClub, bilheteriaBruta, publicoPresente, competitionId } = params;
  const cap = Math.max(10_000, homeClub.capacidadeEstadio || 25_000);
  const estadioNivel = Math.max(1, homeClub.infra?.estadioNivel ?? 1);

  // Structural cost scaled by stadium size (e.g., 15k Campos Maia vs 45k Arena vs 78.8k Maracanã)
  const capacityBaseCost = 11_000 + Math.round((cap / 1_000) * 1_550);
  const levelMultiplier = 1 + (estadioNivel - 1) * 0.085;
  const crowdWearCost = typeof publicoPresente === 'number' ? Math.round((publicoPresente / 1_000) * 420) : 0;
  const gateOperationShare = Math.round(Math.max(0, bilheteriaBruta) * 0.045);
  const continentalProtocolCost =
    competitionId === 'libertadores' ? 12_000 : competitionId === 'sul_americana' ? 8_000 : competitionId === 'copa_do_brasil' ? 6_000 : 0;

  const rawCost =
    Math.round(((capacityBaseCost * levelMultiplier + crowdWearCost + gateOperationShare + continentalProtocolCost) / 1_000)) * 1_000;

  // Cap maintenance at 15% of gross gate (or minimum R$ 18k when gate allows) so net gate is always positive
  const maxAllowed = Math.max(18_000, Math.round(Math.max(0, bilheteriaBruta) * 0.15));
  return Math.max(15_000, Math.min(maxAllowed, rawCost));
}

/**
 * Computes away match delegation travel, lodging, and logistics cost (Outras despesas).
 */
export function computeAwayMatchLogisticsCost(params: {
  awayClub: Club;
  homeClub?: Club;
  competitionId?: CompetitionId;
}): number {
  const { awayClub, homeClub, competitionId } = params;
  const repExtra = Math.round(Math.max(0, (awayClub.reputacao || 72) - 68) * 850);
  const isInterstate = !homeClub || homeClub.estado !== awayClub.estado;
  const travelDistanceCost = isInterstate ? 14_000 : 4_000;
  const competitionExtra =
    competitionId === 'libertadores'
      ? 22_000
      : competitionId === 'sul_americana'
        ? 15_000
        : competitionId === 'copa_do_brasil'
          ? 9_000
          : 0;
  const raw = 17_000 + repExtra + travelDistanceCost + competitionExtra;
  return Math.round(raw / 1_000) * 1_000;
}

/**
 * Computes monthly operational maintenance of CT, Base, and Medical Department (Outras despesas).
 */
export function computeMonthlyFacilitiesUpkeepCost(club: Club): number {
  const staffNivel = Math.max(1, club.infra?.staffNivel ?? 1);
  const baseNivel = Math.max(1, club.infra?.baseNivel ?? 1);
  const dmNivel = Math.max(1, club.infra?.departamentoMedicoNivel ?? 1);
  const estadioNivel = Math.max(1, club.infra?.estadioNivel ?? 1);
  const raw = 24_000 + staffNivel * 10_500 + baseNivel * 9_000 + dmNivel * 8_000 + estadioNivel * 4_500;
  return Math.round(raw / 1_000) * 1_000;
}

/**
 * Grounded per-away-match TV broadcast quota paid to the visiting club
 * (roughly R$ 450 mil – R$ 1.75 mi per away match in Série A, boosted slightly in cup knockout stages).
 */
export function computeAwayTvQuota(input: AwayTvQuotaInput): number {
  const {
    homeClub,
    awayClub,
    homeRank = 10,
    awayRank = 10,
    roundNumber = 1,
    competitionId,
    stageLabel,
    multiplicadorTv = 1,
  } = input;

  // Base away TV share: R$ 450 mil to R$ 1.10 mi depending on visiting club commercial reach
  const repNorm = Math.max(0, Math.min(1, (awayClub.reputacao - 68) / 24));
  const baseShare = 450_000 + repNorm * 650_000;

  // Slight broadcast prime-time bonus for big matches (G4, derbies, late-season, cups)
  const isDerby = homeClub.estado === awayClub.estado && homeClub.id !== awayClub.id;
  const isBigClash = homeRank <= 4 && awayRank <= 6;
  const isDecisive = roundNumber >= 28 && (awayRank <= 6 || awayRank >= 15);
  const cupBoost = getCompetitionMatchdayBoost(competitionId, stageLabel);

  let mult = 1.0;
  if (isBigClash) mult += 0.22;
  if (isDerby) mult += 0.14;
  if (isDecisive) mult += 0.10;
  mult += cupBoost.tvDelta;

  const total = Math.round((baseShare * mult * (multiplicadorTv || 1)) / 10_000) * 10_000;
  return Math.max(380_000, Math.min(2_100_000, total));
}

export function getMatchAwayTvQuota(res: MatchResult, homeClub?: Club, awayClub?: Club, multTv = 1): number {
  if (typeof res.cotaTvVisitante === 'number' && res.cotaTvVisitante > 0) {
    return res.cotaTvVisitante;
  }
  if (homeClub && awayClub) {
    return computeAwayTvQuota({ homeClub, awayClub, multiplicadorTv: multTv });
  }
  return 700_000;
}

const NEUTRAL_BENCHMARK_OPPONENT: Club = {
  id: '__neutral_benchmark__',
  slug: 'benchmark',
  nome: 'Benchmark Série A',
  nomeCurto: 'Benchmark',
  sigla: 'BMK',
  cidade: 'Neutro',
  estado: 'XX',
  estadio: 'Arena Neutra',
  capacidadeEstadio: 35_000,
  torcida: 5_000_000,
  corPrimaria: '#111111',
  corSecundaria: '#FFFFFF',
  padraoUniforme: 'solid',
  caixa: 50_000_000,
  caixaReservado: 0,
  reputacao: 76,
  ownerId: null,
  ownerName: null,
  tatica: {
    formacao: '4-3-3',
    modeloJogo: 'Equilibrado',
    titulares: [],
    banco: [],
  },
  infra: { estadioNivel: 3, baseNivel: 3, staffNivel: 3, departamentoMedicoNivel: 2 },
  confiancaDiretoria: 70,
  objetivos: [],
  financasHistorico: [],
  receitaTvMensal: 2_500_000,
  receitaPatrocinioMensal: 5_000_000,
  formaRecente: [],
};

/**
 * Computes a club's realistic monthly wage cap from its real operating revenue streams
 * (monthly Patrocínio Master + ~3 home gate matches + ~3 away TV quotas), scaled by financial rigor.
 */
export function computeClubMonthlyWageCap(
  club: Club,
  config: Pick<CareerConfig, 'rigorFinanceiro' | 'multiplicadorBilheteria' | 'multiplicadorTv' | 'multiplicadorPatrocinio'>,
  clubRank = 10
): number {
  const perHomeGate = computeMatchGateRevenue({
    homeClub: club,
    awayClub: NEUTRAL_BENCHMARK_OPPONENT,
    homeRank: clubRank,
    awayRank: 10,
    roundNumber: 10,
    multiplicadorBilheteria: config.multiplicadorBilheteria || 1,
  }).bilheteriaEstimada;

  const perAwayTv = computeAwayTvQuota({
    homeClub: NEUTRAL_BENCHMARK_OPPONENT,
    awayClub: club,
    homeRank: 10,
    awayRank: clubRank,
    roundNumber: 10,
    multiplicadorTv: config.multiplicadorTv || 1,
  });

  const monthlyRevenue =
    club.receitaPatrocinioMensal * (config.multiplicadorPatrocinio || 1) +
    perHomeGate * 3 +
    perAwayTv * 3;

  const rigor = Math.max(0, Math.min(100, config.rigorFinanceiro ?? 65));
  const capFactor = 1.52 - (rigor / 100) * 0.30; // 1.52 (0 rigor) -> 1.325 (65 rigor) -> 1.22 (100 rigor)
  return Math.round(monthlyRevenue * capFactor);
}

