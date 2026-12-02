import {
  AppNotification,
  BidEntry,
  CareerConfig,
  CareerState,
  Club,
  IncomingTransferOffer,
  NewsItem,
  Player,
  Position,
  StandingRow,
  TransferAuction,
  TransferDifficulty,
} from '../types/domain';
import { formatBRL } from '../design/tokens';
import { computeClubMonthlyWageCap } from './matchEconomy';
import { mergeAndPruneNotifications } from './notifications';

export interface TransferDifficultyProfile {
  level: TransferDifficulty;
  label: string;
  description: string;
  /** Minimum ratio of player.valorMercado required to open a negotiation */
  minFeeRatio: number;
  /** Minimum ratio of player.salarioMensal expected by the player's agent */
  minSalaryRatio: number;
  /** Minimum percentage bump needed to outbid a rival in an open auction */
  minOutbidBump: number;
  /** Weight of club prestige & sporting moment in the player/agent's decision */
  momentWeight: number;
  /** Financial closeness threshold (e.g. 0.09 = within 9%) where sporting moment decides tie-breakers */
  closeBidMargin: number;
  /** Whether elite players refuse clubs far below their prestige/standing */
  strictPrestigeGate: boolean;
}

export const TRANSFER_DIFFICULTY_PROFILES: Record<TransferDifficulty, TransferDifficultyProfile> = {
  Fácil: {
    level: 'Fácil',
    label: 'Fácil',
    description: 'Clubes e empresários aceitam propostas abaixo do valor de mercado e salários flexíveis.',
    minFeeRatio: 0.78,
    minSalaryRatio: 0.88,
    minOutbidBump: 0.03,
    momentWeight: 0.75,
    closeBidMargin: 0.07,
    strictPrestigeGate: false,
  },
  Normal: {
    level: 'Normal',
    label: 'Normal (EA FC 26)',
    description: 'Equilíbrio realista: clube exige valor justo e o empresário avalia salário, projeto e momento.',
    minFeeRatio: 0.90,
    minSalaryRatio: 1.0,
    minOutbidBump: 0.04,
    momentWeight: 1.0,
    closeBidMargin: 0.09,
    strictPrestigeGate: false,
  },
  Difícil: {
    level: 'Difícil',
    label: 'Difícil',
    description: 'Negociações duras: exigência acima do valor de mercado e alta valorização do momento do clube.',
    minFeeRatio: 1.02,
    minSalaryRatio: 1.08,
    minOutbidBump: 0.05,
    momentWeight: 1.25,
    closeBidMargin: 0.10,
    strictPrestigeGate: true,
  },
  Rigoroso: {
    level: 'Rigoroso',
    label: 'Rigoroso',
    description: 'Modo extremo estilo EA FC 26: craques recusam clubes em má fase e empresários pedem propostas irrecusáveis.',
    minFeeRatio: 1.12,
    minSalaryRatio: 1.16,
    minOutbidBump: 0.06,
    momentWeight: 1.5,
    closeBidMargin: 0.12,
    strictPrestigeGate: true,
  },
};

export const TRANSFER_DIFFICULTY_LIST: TransferDifficulty[] = [
  'Fácil',
  'Normal',
  'Difícil',
  'Rigoroso',
];

export function getTransferDifficultyProfile(level?: TransferDifficulty): TransferDifficultyProfile {
  return TRANSFER_DIFFICULTY_PROFILES[level ?? 'Normal'] ?? TRANSFER_DIFFICULTY_PROFILES.Normal;
}

export interface ClubSportingMoment {
  score: number; // 0..100
  rank: number; // 1..20
  recentFormScore: number; // 0..100
  label: string;
  active: boolean; // false when roundNumber === 0 (season has not started yet)
}

/**
 * Evaluates a club's current sporting moment in the career (table position, recent 5-match form,
 * points per game, and club reputation/prestige).
 * IMPORTANT: At roundNumber === 0 (pre-season window of Season 1 or start of any new season
 * before any matches are played), sporting moment is INACTIVE (neutral) because nobody has played yet.
 */
export function evaluateClubSportingMoment(
  club: Club,
  standings: StandingRow[],
  roundNumber: number
): ClubSportingMoment {
  if (roundNumber <= 0) {
    return {
      score: 50,
      rank: 0,
      recentFormScore: 50,
      label: 'Pré-Temporada (Sem jogos disputados)',
      active: false,
    };
  }

  const idx = standings.findIndex((r) => r.clubId === club.id);
  const row = idx >= 0 ? standings[idx] : undefined;
  const rank = idx >= 0 ? idx + 1 : 10;

  // Table rank score (1st = 100, 20th = 15)
  const rankScore = Math.max(15, 100 - (rank - 1) * 4.45);

  // Recent form score from last 5 matches
  const form = row && row.forma.length > 0 ? row.forma : club.formaRecente;
  let recentFormScore = 55;
  if (form.length > 0) {
    const pts = form.reduce((s, r) => s + (r === 'V' ? 3 : r === 'E' ? 1 : 0), 0);
    recentFormScore = Math.round((pts / (form.length * 3)) * 100);
  }

  // Points per game / win rate momentum
  const ppgScore = row && row.jogos > 0 ? Math.min(100, Math.round((row.pontos / (row.jogos * 3)) * 115)) : 55;

  // Club sporting prestige & board stability
  const prestigeScore = Math.max(30, Math.min(100, club.reputacao));

  // As rounds progress, live table & form carry dominant weight!
  const seasonProgress = Math.min(1, Math.max(0, roundNumber / 6));
  const liveMoment = rankScore * 0.48 + recentFormScore * 0.34 + ppgScore * 0.18;
  const score = Math.round(
    liveMoment * (0.55 + 0.32 * seasonProgress) + prestigeScore * (0.45 - 0.32 * seasonProgress)
  );

  const label =
    score >= 82
      ? 'Fase Espetacular (Briga pelo Título)'
      : score >= 68
        ? 'Em Alta (Zona de Libertadores)'
        : score >= 52
          ? 'Momento Estável'
          : score >= 38
            ? 'Fase Irregular'
            : 'Em Crise (Pressão na Tabela)';

  return {
    score: Math.max(10, Math.min(100, score)),
    rank,
    recentFormScore,
    label,
    active: true,
  };
}

export interface ProposalEvaluationInput {
  player: Player;
  buyerClub: Club;
  valorTransferencia: number;
  salarioMensal: number;
  duracaoAnos: number;
  standings: StandingRow[];
  roundNumber: number;
  dificuldadeContratacao?: TransferDifficulty;
  existingAuction?: TransferAuction | null;
}

export interface ProposalEvaluationResult {
  accepted: boolean;
  /** 0..100 attractiveness score from player + agent perspective */
  attractivenessScore: number;
  minExpectedFee: number;
  /** Effective minimum fee after applying realistic salary-for-fee compensation */
  effectiveMinFee: number;
  minExpectedSalary: number;
  salaryCompensatedFee: boolean;
  agentVerdict: string;
  clubMoment: ClubSportingMoment;
}

const MAX_SALARY_FEE_DISCOUNT_BY_DIFFICULTY: Record<TransferDifficulty, number> = {
  Fácil: 0.16,
  Normal: 0.14,
  Difícil: 0.11,
  Rigoroso: 0.08,
};

/**
 * EA FC 26–inspired smart proposal evaluation by the selling club + player's agent.
 * - Evaluates transfer fee, monthly salary, contract length, player age/phase, and admin difficulty.
 * - Salary-for-fee trade-off: offering a higher monthly salary than requested realistically pushes
 *   the player/agent to accept a moderately lower transfer fee (up to 8–16% depending on difficulty).
 * - Club sporting moment ONLY activates once the season has actually started (roundNumber > 0),
 *   resetting cleanly at the start of every new season (roundNumber === 0).
 */
export function evaluateTransferProposal(input: ProposalEvaluationInput): ProposalEvaluationResult {
  const {
    player,
    buyerClub,
    valorTransferencia,
    salarioMensal,
    duracaoAnos,
    standings,
    roundNumber,
    dificuldadeContratacao,
    existingAuction,
  } = input;

  const profile = getTransferDifficultyProfile(dificuldadeContratacao);
  const hasSeasonStarted = roundNumber > 0;
  const moment = evaluateClubSportingMoment(buyerClub, standings, roundNumber);

  // Sporting moment ONLY influences demands after Round 1 has been played
  const momentDemandAdj = !hasSeasonStarted
    ? 0
    : moment.score >= 76
      ? -0.04
      : moment.score <= 42
        ? 0.07
        : 0;

  // Star players / rising talents demand slightly better conditions
  const phaseFeeAdj =
    player.faseAtual === 'Em Alta' || player.faseAtual === 'Promessa'
      ? 0.05
      : player.faseAtual === 'Em Queda'
        ? -0.05
        : 0;
  const ovrSalaryAdj = player.overall >= 84 ? 0.06 : player.overall >= 79 ? 0.02 : 0;

  const baseMinFee = Math.max(
    500_000,
    Math.round((player.valorMercado * (profile.minFeeRatio + phaseFeeAdj + momentDemandAdj)) / 100_000) * 100_000
  );

  // If an auction is already active, a competing club can match a close bid (within closeBidMargin)
  // OR surpass it — allowing realistic multiplayer disputes
  const minAuctionFee = existingAuction
    ? existingAuction.lanceAtual.clubId === buyerClub.id
      ? Math.round((existingAuction.lanceAtual.valorTransferencia + 500_000) / 100_000) * 100_000
      : Math.max(
          baseMinFee,
          Math.round((existingAuction.lanceAtual.valorTransferencia * (1 - profile.closeBidMargin * 0.5)) / 100_000) *
            100_000
        )
    : baseMinFee;

  const minExpectedFee = existingAuction ? minAuctionFee : baseMinFee;

  const minExpectedSalary = Math.max(
    50_000,
    Math.round((player.salarioMensal * (profile.minSalaryRatio + ovrSalaryAdj + momentDemandAdj)) / 10_000) * 10_000
  );

  // Realistic EA FC 26 trade-off: a generous monthly salary persuades the player/agent to push for the move,
  // allowing a moderately lower transfer fee (capped realistically by difficulty so absurd lowballs still fail)
  const salarySurplusRatio = Math.max(
    0,
    (salarioMensal - minExpectedSalary) / Math.max(1, minExpectedSalary)
  );
  const maxFeeDiscount = MAX_SALARY_FEE_DISCOUNT_BY_DIFFICULTY[profile.level] ?? 0.14;
  // Every +10% above expected salary grants ~3.5% fee flexibility, up to maxFeeDiscount
  const salaryFeeDiscount = existingAuction
    ? Math.min(maxFeeDiscount * 0.45, salarySurplusRatio * 0.20)
    : Math.min(maxFeeDiscount, salarySurplusRatio * 0.35);

  const effectiveMinFee = Math.max(
    500_000,
    Math.round((minExpectedFee * (1 - salaryFeeDiscount)) / 100_000) * 100_000
  );
  const salaryCompensatedFee =
    valorTransferencia >= effectiveMinFee && valorTransferencia < minExpectedFee && salarySurplusRatio >= 0.1;

  // 1. Strict sporting-moment gate on Difícil / Rigoroso ONLY after season starts (roundNumber > 0)
  if (
    hasSeasonStarted &&
    profile.strictPrestigeGate &&
    player.overall >= 83 &&
    moment.score < 46 &&
    salarioMensal < minExpectedSalary * 1.25
  ) {
    return {
      accepted: false,
      attractivenessScore: 28,
      minExpectedFee,
      effectiveMinFee,
      minExpectedSalary: Math.round(minExpectedSalary * 1.25),
      salaryCompensatedFee: false,
      agentVerdict: `O empresário de ${player.nome} recusou: o atleta busca um projeto em melhor momento esportivo (${moment.label}) ou um salário irrecusável (${formatBRL(Math.round(minExpectedSalary * 1.25), true)}/mês).`,
      clubMoment: moment,
    };
  }

  // 2. Selling club transfer fee check (respecting realistic salary compensation!)
  if (valorTransferencia < effectiveMinFee) {
    const reason = existingAuction
      ? `Proposta abaixo da disputa atual. Para manter o ${buyerClub.nomeCurto} no páreo, ofereça pelo menos ${formatBRL(effectiveMinFee, true)} ou eleve o salário mensal.`
      : `O clube de origem recusou ${formatBRL(valorTransferencia, true)}. Na dificuldade ${profile.level}, espera cerca de ${formatBRL(minExpectedFee, true)} (aumentar o salário mensal ajuda o jogador a pressionar pela liberação).`;
    return {
      accepted: false,
      attractivenessScore: 34,
      minExpectedFee,
      effectiveMinFee,
      minExpectedSalary,
      salaryCompensatedFee: false,
      agentVerdict: reason,
      clubMoment: moment,
    };
  }

  // 3. Agent monthly salary check (generous fee above asking price gives modest 6% wiggle room)
  const feeSurplusAllowsSalaryFlex =
    valorTransferencia >= minExpectedFee * 1.08 && (!hasSeasonStarted || moment.score >= 62);
  const salaryTolerance = feeSurplusAllowsSalaryFlex ? 0.94 : 1.0;
  if (salarioMensal < Math.round(minExpectedSalary * salaryTolerance)) {
    return {
      accepted: false,
      attractivenessScore: 42,
      minExpectedFee,
      effectiveMinFee,
      minExpectedSalary,
      salaryCompensatedFee: false,
      agentVerdict: `O empresário de ${player.nome} recusou o salário de ${formatBRL(salarioMensal, true)}/mês. O atleta pede ao menos ${formatBRL(minExpectedSalary, true)}/mês.`,
      clubMoment: moment,
    };
  }

  // 4. Contract length realism check (veterans 33+ prefer 2–3y; younger players prefer 3–5y)
  const contractFitBonus =
    player.idade >= 33
      ? duracaoAnos <= 3
        ? 4
        : -4
      : duracaoAnos >= 3
        ? 4
        : -2;

  const feeRatioScore = Math.min(45, (valorTransferencia / Math.max(1, player.valorMercado)) * 34);
  const salRatioScore = Math.min(38, (salarioMensal / Math.max(1, player.salarioMensal)) * 27);
  const momentBonus = hasSeasonStarted ? ((moment.score - 50) / 50) * 14 * profile.momentWeight : 0;
  const attractivenessScore = Math.max(
    55,
    Math.min(99, Math.round(feeRatioScore + salRatioScore + 14 + momentBonus + contractFitBonus))
  );

  let agentVerdict: string;
  if (salaryCompensatedFee) {
    agentVerdict = `O salário forte (${formatBRL(salarioMensal, true)}/mês) convenceu ${player.nome} e seu empresário a pressionar o clube a aceitar ${formatBRL(valorTransferencia, true)}!`;
  } else if (!hasSeasonStarted) {
    agentVerdict =
      attractivenessScore >= 85
        ? `${player.nome} e seu empresário aprovaram com entusiasmo os termos financeiros do ${buyerClub.nomeCurto}!`
        : `Proposta competitiva aceita pelo empresário para a disputa no leilão.`;
  } else {
    agentVerdict =
      attractivenessScore >= 85
        ? `${player.nome} e seu empresário aprovaram com entusiasmo! O momento do ${buyerClub.nomeCurto} (${moment.label}) pesou a favor.`
        : `Proposta competitiva aceita para análise no leilão (${moment.label}).`;
  }

  return {
    accepted: true,
    attractivenessScore,
    minExpectedFee,
    effectiveMinFee,
    minExpectedSalary,
    salaryCompensatedFee,
    agentVerdict,
    clubMoment: moment,
  };
}

export interface SmartAuctionResolution {
  winningBid: BidEntry;
  decidedBySportingMoment: boolean;
  reason: string;
  runnerUpBid?: BidEntry;
}

/**
 * Computes the total financial package value of a bid (transfer fee + weighted annual salary commitment).
 * Generous monthly salaries meaningfully strengthen a club's package in EA FC 26 negotiations.
 */
export function computeBidPackageValue(bid: BidEntry): number {
  return bid.valorTransferencia + bid.salarioMensal * 12 * (0.6 + bid.duracaoAnos * 0.12);
}

/**
 * Smart EA FC 26–style auction resolution:
 * - Takes the best (highest package) bid submitted by each participating club.
 * - Compares the top bids financially (including salary commitment!).
 * - When the season has NOT started yet (roundNumber === 0, Season 1 or start of any new season),
 *   sporting moment is NOT used — the best overall financial package (transfer fee + salary) wins.
 * - Once matches have been played (roundNumber > 0), if 2+ clubs have financially close proposals
 *   (within `closeBidMargin`), the player & agent intelligently choose the club in the BETTER
 *   CURRENT SPORTING MOMENT (league standing & recent form)!
 */
export function resolveAuctionWinnerSmart(
  auction: TransferAuction,
  clubs: Club[],
  standings: StandingRow[],
  config: Pick<CareerConfig, 'dificuldadeContratacao'>,
  roundNumber: number
): SmartAuctionResolution {
  const profile = getTransferDifficultyProfile(config.dificuldadeContratacao);
  const hasSeasonStarted = roundNumber > 0;

  // Keep the highest financial package bid per distinct club
  const bestByClub = new Map<string, BidEntry>();
  for (const bid of auction.lances) {
    const prev = bestByClub.get(bid.clubId);
    if (!prev || computeBidPackageValue(bid) > computeBidPackageValue(prev)) {
      bestByClub.set(bid.clubId, bid);
    }
  }

  const contenders = Array.from(bestByClub.values());
  if (contenders.length === 0) {
    return {
      winningBid: auction.lanceAtual,
      decidedBySportingMoment: false,
      reason: 'Lance único confirmado.',
    };
  }
  if (contenders.length === 1) {
    return {
      winningBid: contenders[0],
      decidedBySportingMoment: false,
      reason: `Proposta única aceita pelo ${contenders[0].clubName}.`,
    };
  }

  // Sort contenders by total financial package descending (fee + monthly salary commitment)
  const sortedByMoney = [...contenders].sort(
    (a, b) => computeBidPackageValue(b) - computeBidPackageValue(a)
  );
  const highestMoneyBid = sortedByMoney[0];
  const topMoneyVal = computeBidPackageValue(highestMoneyBid);

  // Before Round 1 of any season (pre-season window), nobody has played yet -> NEVER use sporting moment!
  if (!hasSeasonStarted) {
    const wonViaSalary =
      sortedByMoney[1] &&
      highestMoneyBid.valorTransferencia < sortedByMoney[1].valorTransferencia &&
      highestMoneyBid.salarioMensal > sortedByMoney[1].salarioMensal;
    return {
      winningBid: highestMoneyBid,
      runnerUpBid: sortedByMoney[1],
      decidedBySportingMoment: false,
      reason: wonViaSalary
        ? `${highestMoneyBid.clubName} venceu a disputa graças ao pacote salarial mais atrativo oferecido ao atleta.`
        : `${highestMoneyBid.clubName} superou a concorrência com a proposta financeira mais forte nesta janela inicial.`,
    };
  }

  // All clubs within the financial closeness threshold enter the smart player/agent sporting-moment tie-breaker
  const closeContenders = sortedByMoney.filter((bid) => {
    const val = computeBidPackageValue(bid);
    const feeGapRatio =
      Math.abs(highestMoneyBid.valorTransferencia - bid.valorTransferencia) /
      Math.max(1, highestMoneyBid.valorTransferencia);
    const pkgGapRatio = (topMoneyVal - val) / Math.max(1, topMoneyVal);
    return pkgGapRatio <= profile.closeBidMargin && feeGapRatio <= profile.closeBidMargin + 0.04;
  });

  if (closeContenders.length <= 1) {
    return {
      winningBid: highestMoneyBid,
      runnerUpBid: sortedByMoney[1],
      decidedBySportingMoment: false,
      reason: `${highestMoneyBid.clubName} superou a concorrência com proposta financeiramente superior.`,
    };
  }

  // Score each close contender combining sporting moment (dominant factor!) + subtle financial edge
  const scored = closeContenders.map((bid) => {
    const club = clubs.find((c) => c.id === bid.clubId);
    const moment = club
      ? evaluateClubSportingMoment(club, standings, roundNumber)
      : { score: 50, rank: 10, recentFormScore: 50, label: 'Momento Estável', active: true };

    const pkgRatio = computeBidPackageValue(bid) / Math.max(1, topMoneyVal); // ~0.90..1.00
    const totalAgentScore = moment.score * 0.78 * profile.momentWeight + pkgRatio * 22;

    return { bid, moment, totalAgentScore };
  });

  scored.sort((a, b) => b.totalAgentScore - a.totalAgentScore);
  const winner = scored[0];
  const runnerUp = scored[1];

  const upsetMoneyLeader = winner.bid.clubId !== highestMoneyBid.clubId;
  const reason = upsetMoneyLeader
    ? `Com propostas muito próximas, ${auction.playerSnapshot.nome} e seu empresário escolheram o ${winner.bid.clubName} (#${winner.moment.rank}º · ${winner.moment.label}) pelo melhor momento esportivo na temporada em relação ao ${highestMoneyBid.clubName}.`
    : `Em disputa acirrada com valores próximos contra o ${runnerUp.bid.clubName}, o melhor momento do ${winner.bid.clubName} (#${winner.moment.rank}º) pesou na decisão do atleta e seu empresário.`;

  return {
    winningBid: winner.bid,
    runnerUpBid: runnerUp?.bid,
    decidedBySportingMoment: true,
    reason,
  };
}

export interface BotSquadPositionNeed {
  posicao: Position;
  currentBestOvr: number;
  clubAvgOvr: number;
  count: number;
  idealStarters: number;
  idealDepth: number;
  needScore: number;
  reasonLabel: string;
}

const POSITION_REQUIREMENTS: Array<{
  posicao: Position;
  idealStarters: number;
  idealDepth: number;
}> = [
  { posicao: 'GOL', idealStarters: 1, idealDepth: 2 },
  { posicao: 'ZAG', idealStarters: 2, idealDepth: 4 },
  { posicao: 'LD', idealStarters: 1, idealDepth: 2 },
  { posicao: 'LE', idealStarters: 1, idealDepth: 2 },
  { posicao: 'VOL', idealStarters: 2, idealDepth: 3 },
  { posicao: 'MC', idealStarters: 1, idealDepth: 3 },
  { posicao: 'MEI', idealStarters: 1, idealDepth: 2 },
  { posicao: 'PE', idealStarters: 1, idealDepth: 2 },
  { posicao: 'PD', idealStarters: 1, idealDepth: 2 },
  { posicao: 'ATA', idealStarters: 1, idealDepth: 3 },
];

/**
 * Evaluates a club's positional needs ("precisão no elenco") by comparing starter OVR,
 * positional depth, and veteran age against the club's top-11 average OVR.
 */
export function analyzeBotClubSquadNeeds(
  _club: Club,
  clubPlayers: Player[]
): BotSquadPositionNeed[] {
  const top11 = [...clubPlayers].sort((a, b) => b.overall - a.overall).slice(0, 11);
  const clubAvgOvr =
    top11.length > 0
      ? Math.round(top11.reduce((s, p) => s + p.overall, 0) / top11.length)
      : 74;

  const needs: BotSquadPositionNeed[] = POSITION_REQUIREMENTS.map(
    ({ posicao, idealStarters, idealDepth }) => {
      const atPos = clubPlayers
        .filter((p) => p.posicao === posicao)
        .sort((a, b) => b.overall - a.overall);
      const count = atPos.length;
      const starterRef = atPos[Math.min(atPos.length - 1, idealStarters - 1)] ?? atPos[0];
      const currentBestOvr = starterRef ? starterRef.overall : Math.max(62, clubAvgOvr - 8);

      const starterDeficit = Math.max(0, idealStarters - count);
      const depthDeficit = Math.max(0, idealDepth - count);
      const ovrGap = Math.max(0, clubAvgOvr - currentBestOvr);
      const agingStarterBonus = atPos[0] && atPos[0].idade >= 33 ? 4.5 : 0;

      const needScore =
        starterDeficit * 30 + ovrGap * 4.8 + depthDeficit * 9.5 + agingStarterBonus;

      const reasonLabel =
        starterDeficit > 0
          ? `Carência imediata de titular (${posicao})`
          : ovrGap >= 2
            ? `Reforçar qualidade titular no setor (${posicao})`
            : depthDeficit > 0
              ? `Reposição e profundidade de elenco (${posicao})`
              : `Elevar competitividade no setor (${posicao})`;

      return {
        posicao,
        currentBestOvr,
        clubAvgOvr,
        count,
        idealStarters,
        idealDepth,
        needScore: Math.round(needScore * 10) / 10,
        reasonLabel,
      };
    }
  );

  return needs.sort((a, b) => b.needScore - a.needScore);
}

/**
 * Checks whether the transfer window is currently open for bot clubs to sign and bid:
 * - Pre-season 24h countdown (`clockNowMs < janelaAbertaAte`) or Early Window (`rodadaAtual <= 3`)
 * - Mid-season Window (`rodadaAtual >= 18 && rodadaAtual <= 21`)
 */
export function isTransferWindowOpenForBots(
  state: Pick<CareerState, 'rodadaAtual' | 'clockNowMs' | 'janelaAbertaAte'>
): boolean {
  if (state.clockNowMs < state.janelaAbertaAte) return true;
  if (state.rodadaAtual <= 3) return true;
  if (state.rodadaAtual >= 18 && state.rodadaAtual <= 21) return true;
  return false;
}

export interface IntelligentBotTransferStepOptions {
  /** Maximum number of new public auctions bots can open in this step */
  maxSignings?: number;
  /** Alias for maxSignings (maximum new bot auctions opened in this step) */
  maxOpenAuctions?: number;
  /** Maximum competing bids bots can place on active auctions in this step */
  maxBids?: number;
  /** Maximum total active auctions in the league before bots stop opening new ones */
  maxConcurrentBotAuctions?: number;
  seedOffset?: number;
}

/**
 * Authoritatively recomputes every club's `caixaReservado` from currently active auctions.
 * Prevents double-reservation or drift when merging synchronized auctions across clients.
 */
export function recomputeReservedCashFromAuctions(
  clubs: Club[],
  auctions: TransferAuction[]
): Club[] {
  const reservedByClub = new Map<string, number>();
  for (const auc of auctions) {
    if (auc.status !== 'ativo') continue;
    const leaderId = auc.lanceAtual.clubId;
    const prev = reservedByClub.get(leaderId) ?? 0;
    reservedByClub.set(leaderId, prev + Math.max(0, auc.lanceAtual.valorTransferencia));
  }

  let changed = false;
  const nextClubs = clubs.map((club) => {
    const expected = reservedByClub.get(club.id) ?? 0;
    if (club.caixaReservado === expected) return club;
    changed = true;
    return {
      ...club,
      caixaReservado: expected,
    };
  });

  return changed ? nextClubs : clubs;
}

function mergeTwoAuctions(a: TransferAuction, b: TransferAuction): TransferAuction {
  // Prefer deterministic canonical ID (earlier opened auction wins on same-player race)
  const primary = a.abertoEm <= b.abertoEm ? a : b;
  const secondary = primary === a ? b : a;

  // Finality hierarchy: encerrado > cancelado > ativo
  const statusRank = (s: TransferAuction['status']) =>
    s === 'encerrado' ? 3 : s === 'cancelado' ? 2 : 1;
  const status = statusRank(a.status) >= statusRank(b.status) ? a.status : b.status;

  // Deduplicate and rank all bids by fee descending, then timestamp descending
  const bidMap = new Map<string, BidEntry>();
  for (const bid of [...a.lances, ...b.lances, a.lanceAtual, b.lanceAtual]) {
    if (!bidMap.has(bid.id)) {
      bidMap.set(bid.id, bid);
    }
  }
  const mergedLances = Array.from(bidMap.values()).sort((x, y) => {
    if (y.valorTransferencia !== x.valorTransferencia) {
      return y.valorTransferencia - x.valorTransferencia;
    }
    if (y.salarioMensal !== x.salarioMensal) {
      return y.salarioMensal - x.salarioMensal;
    }
    return y.timestamp - x.timestamp;
  });

  const participants = Array.from(
    new Set([
      ...primary.participantesClubIds,
      ...secondary.participantesClubIds,
      ...mergedLances.map((l) => l.clubId),
    ])
  );

  return {
    ...primary,
    status,
    abertoEm: Math.min(a.abertoEm, b.abertoEm),
    encerraEm: Math.max(a.encerraEm, b.encerraEm),
    extensoesAntiSnipe: Math.max(a.extensoesAntiSnipe, b.extensoesAntiSnipe),
    lances: mergedLances,
    lanceAtual: mergedLances[0] ?? primary.lanceAtual,
    participantesClubIds: participants,
  };
}

/**
 * Merges incoming synchronized auction updates (human or bot) into local CareerState idempotently.
 * - Prevents duplicate active auctions for the same player across peers.
 * - Preserves higher bids, anti-snipe extensions, and finalized statuses.
 * - Deduplicates market news and recomputes `caixaReservado` authoritatively.
 */
export function mergeSynchronizedAuctions(
  state: CareerState,
  payload: { auctions?: TransferAuction[]; news?: NewsItem[]; updatedAt?: number }
): CareerState {
  const incomingAuctions = payload?.auctions ?? [];
  const incomingNews = payload?.news ?? [];
  if (incomingAuctions.length === 0 && incomingNews.length === 0) return state;

  let auctions = [...state.auctions];
  let auctionsChanged = false;

  const humanClubIds = new Set(state.clubs.filter((c) => c.ownerId !== null).map((c) => c.id));

  for (const inc of incomingAuctions) {
    if (!inc || !inc.id || !inc.playerId || !inc.lanceAtual) continue;

    // Protect human-owned players from unauthorized incoming active auctions
    const ownedPlayer = state.players.find((p) => p.id === inc.playerId);
    if (
      inc.status === 'ativo' &&
      ownedPlayer?.clubeId &&
      humanClubIds.has(ownedPlayer.clubeId) &&
      ownedPlayer.clubeId !== inc.lanceAtual.clubId
    ) {
      continue;
    }

    let matchIdx = auctions.findIndex((a) => a.id === inc.id);
    if (matchIdx === -1 && inc.status === 'ativo') {
      matchIdx = auctions.findIndex(
        (a) => a.playerId === inc.playerId && a.status === 'ativo'
      );
    }

    if (matchIdx === -1) {
      auctions.unshift(inc);
      auctionsChanged = true;
    } else {
      const current = auctions[matchIdx];
      const merged = mergeTwoAuctions(current, inc);
      const changed =
        merged.status !== current.status ||
        merged.encerraEm !== current.encerraEm ||
        merged.extensoesAntiSnipe !== current.extensoesAntiSnipe ||
        merged.lanceAtual.id !== current.lanceAtual.id ||
        merged.lances.length !== current.lances.length ||
        merged.participantesClubIds.length !== current.participantesClubIds.length;
      if (changed) {
        auctions[matchIdx] = merged;
        auctionsChanged = true;
      }
    }
  }

  // Deduplicate news
  let news = state.news;
  let newsChanged = false;
  if (incomingNews.length > 0) {
    const existingNewsIds = new Set(state.news.map((n) => n.id));
    const unseen = incomingNews.filter((n) => n && n.id && !existingNewsIds.has(n.id));
    if (unseen.length > 0) {
      news = [...unseen, ...state.news]
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 48);
      newsChanged = true;
    }
  }

  if (!auctionsChanged && !newsChanged) return state;

  // Keep active auctions first (newest opened first), followed by closed history
  auctions = auctions.sort((a, b) => {
    if (a.status === 'ativo' && b.status !== 'ativo') return -1;
    if (a.status !== 'ativo' && b.status === 'ativo') return 1;
    return b.abertoEm - a.abertoEm;
  });

  const clubs = recomputeReservedCashFromAuctions(state.clubs, auctions);

  return {
    ...state,
    clubs,
    auctions,
    news,
    stateRevision: (state.stateRevision ?? 1) + 1,
  };
}

/**
 * Runs an intelligent bot market step while the transfer window is open:
 * - EVERY bot transfer offer opens a public `TransferAuction` without exception so all human
 *   and bot clubs see the auction synchronously and can outbid during the real-time timer.
 * - Bots never bypass the auction system with instant direct signings.
 * - Bots also place competitive outbids on active auctions (triggering anti-snipe when needed).
 */
export function runIntelligentBotTransferStep(
  state: CareerState,
  options?: IntelligentBotTransferStepOptions
): CareerState {
  if (!isTransferWindowOpenForBots(state)) return state;
  const marketPool = state.marketPool ?? [];
  if (marketPool.length === 0 && state.auctions.every((a) => a.status !== 'ativo')) {
    return state;
  }

  const maxOpenAuctions = options?.maxOpenAuctions ?? options?.maxSignings ?? 1;
  const maxBids = options?.maxBids ?? 1;
  const maxConcurrentBotAuctions = options?.maxConcurrentBotAuctions ?? 12;
  const seedOffset = options?.seedOffset ?? 0;

  let clubs = recomputeReservedCashFromAuctions(state.clubs, state.auctions);
  const players = state.players;
  let auctions = [...state.auctions];
  const news: NewsItem[] = [...state.news];
  let notifications = state.notifications;
  const nowMs = state.clockNowMs;

  const isMidWindow = state.rodadaAtual >= 18 && state.rodadaAtual <= 21;
  const maxActivityPerBotInWindow = 3;

  const countBotActivityThisWindow = (clubId: string) => {
    const completed = state.transfers.filter(
      (t) =>
        t.destinoClubId === clubId &&
        t.temporada === state.temporadaAtual &&
        (isMidWindow ? t.rodada >= 18 && t.rodada <= 21 : t.rodada <= 3)
    ).length;
    const leadingActive = auctions.filter(
      (a) => a.status === 'ativo' && a.lanceAtual.clubId === clubId
    ).length;
    return completed + leadingActive;
  };

  // Build candidate bot profiles with financial headroom and squad positional needs
  const botProfiles = clubs
    .filter((c) => c.ownerId === null)
    .map((club, idx) => {
      const squad = players.filter((p) => p.clubeId === club.id);
      const payroll = squad.reduce((s, p) => s + p.salarioMensal, 0);
      const freeCash = Math.max(0, club.caixa - club.caixaReservado);
      const safetyReserve = Math.max(6_000_000, Math.round(payroll * 1.05));
      const spendableCash = Math.max(0, freeCash - safetyReserve);
      const maxSingleFee = Math.round(spendableCash * 0.62);
      const wageCap = computeClubMonthlyWageCap(club, state.config);
      // Clubs with healthy free cash reserves can finance a new starter's salary even near base wage cap
      const cashBackedWageAllowance = Math.round(spendableCash * 0.015);
      const wageRoom = Math.max(0, wageCap - payroll, cashBackedWageAllowance);
      const needs = analyzeBotClubSquadNeeds(club, squad);
      const activityDone = countBotActivityThisWindow(club.id);
      const rotationBias = ((idx + auctions.length + state.transfers.length + seedOffset) % 7) * 2.2;
      const priorityScore =
        (needs[0]?.needScore ?? 0) +
        Math.min(25, maxSingleFee / 3_500_000) -
        activityDone * 14 +
        rotationBias;

      return {
        club,
        squad,
        payroll,
        wageRoom,
        freeCash,
        spendableCash,
        maxSingleFee,
        needs,
        activityDone,
        priorityScore,
      };
    })
    .filter(
      (bp) =>
        bp.activityDone < maxActivityPerBotInWindow &&
        bp.squad.length < state.config.limiteElenco &&
        bp.maxSingleFee >= 3_000_000 &&
        bp.wageRoom >= 120_000
    )
    .sort((a, b) => b.priorityScore - a.priorityScore);

  let auctionsOpened = 0;
  const activeAuctionPlayerIds = new Set(
    auctions.filter((a) => a.status === 'ativo').map((a) => a.playerId)
  );
  const auctionDurationMs = Math.max(1, state.config.duracaoLeilaoHoras) * 3600_000;

  for (const bp of botProfiles) {
    if (auctionsOpened >= maxOpenAuctions) break;
    const totalActiveAuctions = auctions.filter((a) => a.status === 'ativo').length;
    if (totalActiveAuctions >= maxConcurrentBotAuctions) break;

    const topNeeds = bp.needs.slice(0, 4);
    let bestCandidate: Player | null = null;
    let matchedNeed: BotSquadPositionNeed | null = null;
    let bestScore = -Infinity;

    for (const need of topNeeds) {
      const minTargetOvr =
        need.count < need.idealStarters
          ? Math.max(66, need.clubAvgOvr - 4)
          : need.count < need.idealDepth
            ? Math.max(67, need.currentBestOvr - 1)
            : need.currentBestOvr + 1;
      const maxTargetOvr = Math.max(minTargetOvr + 2, need.clubAvgOvr + 6);

      const candidates = marketPool.filter(
        (p) =>
          p.posicao === need.posicao &&
          !activeAuctionPlayerIds.has(p.id) &&
          p.valorMercado <= bp.maxSingleFee &&
          Math.round((p.salarioMensal * 1.02) / 10_000) * 10_000 <= bp.wageRoom &&
          p.overall >= minTargetOvr &&
          p.overall <= maxTargetOvr
      );

      for (const cand of candidates) {
        const ovrGain = cand.overall - need.currentBestOvr;
        const ageBonus = cand.idade <= 25 ? 4 : cand.idade <= 29 ? 2 : -1;
        const costEfficiency = (1 - cand.valorMercado / Math.max(1, bp.maxSingleFee)) * 6;
        const score = need.needScore * 0.65 + ovrGain * 6.5 + ageBonus + costEfficiency;
        if (score > bestScore) {
          bestScore = score;
          bestCandidate = cand;
          matchedNeed = need;
        }
      }
    }

    if (!bestCandidate || !matchedNeed) continue;

    const feeRatio = 0.94 + ((Math.abs(bestCandidate.avatarSeed + auctionsOpened * 19) % 11) / 100);
    const fee = Math.min(
      bp.maxSingleFee,
      Math.max(
        500_000,
        Math.round((bestCandidate.valorMercado * feeRatio) / 100_000) * 100_000
      )
    );
    const salary = Math.max(
      60_000,
      Math.round((bestCandidate.salarioMensal * 1.02) / 10_000) * 10_000
    );
    const origemNome = bestCandidate.clubeAtualNome ?? 'Mercado Internacional';
    const ts = nowMs - auctionsOpened * 1000;

    const openingBid: BidEntry = {
      id: `bid_bot_open_${bp.club.id}_${bestCandidate.id}_${ts}`,
      clubId: bp.club.id,
      clubName: bp.club.nomeCurto,
      ownerName: 'Bot IA',
      isBot: true,
      valorTransferencia: fee,
      salarioMensal: salary,
      duracaoAnos: bestCandidate.idade <= 25 ? 4 : 3,
      timestamp: ts,
    };

    const newAuction: TransferAuction = {
      id: `auc_bot_${state.config.id}_${bestCandidate.id}_${ts}`,
      playerId: bestCandidate.id,
      playerSnapshot: bestCandidate,
      status: 'ativo',
      abertoEm: ts,
      encerraEm: ts + auctionDurationMs,
      extensoesAntiSnipe: 0,
      lances: [openingBid],
      lanceAtual: openingBid,
      participantesClubIds: [bp.club.id],
    };

    activeAuctionPlayerIds.add(bestCandidate.id);
    auctions.unshift(newAuction);

    news.unshift({
      id: `news_bot_auc_${bp.club.id}_${bestCandidate.id}_${ts}`,
      rodada: state.rodadaAtual,
      categoria: 'Mercado',
      titulo: `[BOT] ${bp.club.nomeCurto} abre leilão por ${bestCandidate.nome} (${bestCandidate.posicao} · OVR ${bestCandidate.overall})`,
      resumo: `Proposta de ${formatBRL(fee, true)} (${formatBRL(salary, true)}/mês) por atleta de ${origemNome} abre leilão público de ${state.config.duracaoLeilaoHoras}h · ${matchedNeed.reasonLabel}.`,
      timestamp: ts,
      clubId: bp.club.id,
    });

    auctionsOpened += 1;
  }

  // Recompute reserved cash after newly opened bot auctions before evaluating competing bids
  clubs = recomputeReservedCashFromAuctions(clubs, auctions);

  // Also let intelligent bots compete on active auctions (opened by humans or other bots)
  let bidsExecuted = 0;
  const antiSnipeMs = state.config.antiSnipeMinutos * 60_000;
  const humanClubIds = clubs.filter((c) => c.ownerId !== null).map((c) => c.id);
  const incomingOutbidNotifs: AppNotification[] = [];

  if (maxBids > 0) {
    for (const auc of auctions) {
      if (bidsExecuted >= maxBids) break;
      if (auc.status !== 'ativo') continue;
      // Avoid bidding immediately on an auction opened in the exact same tick
      if (nowMs - auc.abertoEm < 2_000 && auc.lances.length === 1 && auc.lanceAtual.isBot) continue;

      const nextFee =
        Math.round((auc.lanceAtual.valorTransferencia * 1.06) / 100_000) * 100_000;

      const challenger = botProfiles.find((bp) => {
        if (bp.club.id === auc.lanceAtual.clubId) return false;
        const freshClub = clubs.find((c) => c.id === bp.club.id);
        if (!freshClub) return false;
        const freshFree = freshClub.caixa - freshClub.caixaReservado;
        if (freshFree < nextFee * 1.35) return false;
        if (nextFee > auc.playerSnapshot.valorMercado * 1.28) return false;
        return bp.needs
          .slice(0, 3)
          .some(
            (n) =>
              n.posicao === auc.playerSnapshot.posicao &&
              auc.playerSnapshot.overall >= n.currentBestOvr
          );
      });

      if (!challenger) continue;

      const botBid: BidEntry = {
        id: `bid_bot_auto_${challenger.club.id}_${auc.playerId}_${nowMs}_${bidsExecuted}`,
        clubId: challenger.club.id,
        clubName: challenger.club.nomeCurto,
        ownerName: 'Bot IA',
        isBot: true,
        valorTransferencia: nextFee,
        salarioMensal: Math.round((auc.lanceAtual.salarioMensal * 1.04) / 10_000) * 10_000,
        duracaoAnos: 3,
        timestamp: nowMs,
      };

      const oldLeaderId = auc.lanceAtual.clubId;
      const shouldExtend = auc.encerraEm - nowMs <= antiSnipeMs;

      auctions = auctions.map((a) =>
        a.id === auc.id
          ? {
              ...a,
              encerraEm: shouldExtend ? nowMs + antiSnipeMs : a.encerraEm,
              extensoesAntiSnipe: shouldExtend ? a.extensoesAntiSnipe + 1 : a.extensoesAntiSnipe,
              lances: [botBid, ...a.lances],
              lanceAtual: botBid,
              participantesClubIds: Array.from(
                new Set([...a.participantesClubIds, challenger.club.id])
              ),
            }
          : a
      );

      if (humanClubIds.includes(oldLeaderId)) {
        incomingOutbidNotifs.push({
          id: `notif_bot_outbid_${auc.id}_${nowMs}`,
          titulo: `Lance superado por ${challenger.club.nomeCurto}!`,
          mensagem: `${challenger.club.nomeCurto} ofertou ${formatBRL(nextFee, true)} por ${auc.playerSnapshot.nome}. Seu caixa foi liberado.`,
          tipo: 'alerta',
          categoria: 'janela',
          clubId: oldLeaderId,
          lida: false,
          timestamp: nowMs,
        });
      }

      clubs = recomputeReservedCashFromAuctions(clubs, auctions);
      bidsExecuted += 1;
    }
  }

  if (auctionsOpened === 0 && bidsExecuted === 0) {
    return state;
  }

  if (incomingOutbidNotifs.length > 0) {
    notifications = mergeAndPruneNotifications(
      state.notifications,
      incomingOutbidNotifs,
      humanClubIds
    );
  }

  return {
    ...state,
    clubs,
    auctions,
    news: news.slice(0, 48),
    notifications,
    stateRevision: (state.stateRevision ?? 1) + 1,
  };
}

export interface ExternalBuyerClubMeta {
  id: string;
  name: string;
  slug: string;
  league: string;
  region: 'europe' | 'south_america';
  /** 1 = Elite/Gigante, 2 = Segunda Prateleira, 3 = Terceira Prateleira / Médio-Menor */
  tier: 1 | 2 | 3;
  cor1: string;
  cor2: string;
}

export const FOREIGN_BUYER_CLUBS: ExternalBuyerClubMeta[] = [
  // ==================== EUROPE — TIER 1 (Elite / Champions League Giants) ====================
  { id: 'ext_man_city', name: 'Manchester City', slug: 'eng-manchester-city', league: 'Inglaterra · Premier League', region: 'europe', tier: 1, cor1: '#6CABDD', cor2: '#1C2C5B' },
  { id: 'ext_liverpool', name: 'Liverpool', slug: 'eng-liverpool', league: 'Inglaterra · Premier League', region: 'europe', tier: 1, cor1: '#C8102E', cor2: '#FFFFFF' },
  { id: 'ext_arsenal', name: 'Arsenal', slug: 'eng-arsenal', league: 'Inglaterra · Premier League', region: 'europe', tier: 1, cor1: '#EF0107', cor2: '#FFFFFF' },
  { id: 'ext_chelsea', name: 'Chelsea', slug: 'eng-chelsea', league: 'Inglaterra · Premier League', region: 'europe', tier: 1, cor1: '#034694', cor2: '#FFFFFF' },
  { id: 'ext_man_united', name: 'Manchester United', slug: 'eng-manchester-united', league: 'Inglaterra · Premier League', region: 'europe', tier: 1, cor1: '#DA291C', cor2: '#111111' },
  { id: 'ext_tottenham', name: 'Tottenham', slug: 'eng-tottenham-hotspur', league: 'Inglaterra · Premier League', region: 'europe', tier: 1, cor1: '#132257', cor2: '#FFFFFF' },
  { id: 'ext_real_madrid', name: 'Real Madrid', slug: 'esp-real-madrid', league: 'Espanha · LaLiga', region: 'europe', tier: 1, cor1: '#FFFFFF', cor2: '#00529F' },
  { id: 'ext_barcelona', name: 'Barcelona', slug: 'esp-barcelona', league: 'Espanha · LaLiga', region: 'europe', tier: 1, cor1: '#004D98', cor2: '#A50044' },
  { id: 'ext_atletico_madrid', name: 'Atlético de Madrid', slug: 'esp-atletico-madrid', league: 'Espanha · LaLiga', region: 'europe', tier: 1, cor1: '#CB3524', cor2: '#FFFFFF' },
  { id: 'ext_internazionale', name: 'Inter de Milão', slug: 'ita-internazionale', league: 'Itália · Serie A', region: 'europe', tier: 1, cor1: '#010E80', cor2: '#111111' },
  { id: 'ext_juventus', name: 'Juventus', slug: 'ita-juventus', league: 'Itália · Serie A', region: 'europe', tier: 1, cor1: '#111111', cor2: '#FFFFFF' },
  { id: 'ext_ac_milan', name: 'AC Milan', slug: 'ita-ac-milan', league: 'Itália · Serie A', region: 'europe', tier: 1, cor1: '#FB090B', cor2: '#111111' },
  { id: 'ext_napoli', name: 'Napoli', slug: 'ita-napoli', league: 'Itália · Serie A', region: 'europe', tier: 1, cor1: '#12A0D7', cor2: '#FFFFFF' },
  { id: 'ext_bayern', name: 'Bayern de Munique', slug: 'ger-bayern-munich', league: 'Alemanha · Bundesliga', region: 'europe', tier: 1, cor1: '#DC052D', cor2: '#FFFFFF' },
  { id: 'ext_dortmund', name: 'Borussia Dortmund', slug: 'ger-borussia-dortmund', league: 'Alemanha · Bundesliga', region: 'europe', tier: 1, cor1: '#FDE100', cor2: '#111111' },
  { id: 'ext_bayer_leverkusen', name: 'Bayer Leverkusen', slug: 'ger-bayer-leverkusen', league: 'Alemanha · Bundesliga', region: 'europe', tier: 1, cor1: '#E32221', cor2: '#111111' },
  { id: 'ext_psg', name: 'Paris Saint-Germain', slug: 'fra-paris-saint-germain', league: 'França · Ligue 1', region: 'europe', tier: 1, cor1: '#004170', cor2: '#DA291C' },

  // ==================== EUROPE — TIER 2 (Segunda Prateleira Europeia) ====================
  { id: 'ext_aston_villa', name: 'Aston Villa', slug: 'eng-aston-villa', league: 'Inglaterra · Premier League', region: 'europe', tier: 2, cor1: '#670E36', cor2: '#95BFE5' },
  { id: 'ext_newcastle', name: 'Newcastle United', slug: 'eng-newcastle-united', league: 'Inglaterra · Premier League', region: 'europe', tier: 2, cor1: '#111111', cor2: '#FFFFFF' },
  { id: 'ext_west_ham', name: 'West Ham United', slug: 'eng-west-ham-united', league: 'Inglaterra · Premier League', region: 'europe', tier: 2, cor1: '#7A263A', cor2: '#1BB1E7' },
  { id: 'ext_brighton', name: 'Brighton', slug: 'eng-brighton-hove-albion', league: 'Inglaterra · Premier League', region: 'europe', tier: 2, cor1: '#0057B8', cor2: '#FFFFFF' },
  { id: 'ext_fulham', name: 'Fulham', slug: 'eng-fulham', league: 'Inglaterra · Premier League', region: 'europe', tier: 2, cor1: '#FFFFFF', cor2: '#111111' },
  { id: 'ext_brentford', name: 'Brentford', slug: 'eng-brentford', league: 'Inglaterra · Premier League', region: 'europe', tier: 2, cor1: '#E30613', cor2: '#FFFFFF' },
  { id: 'ext_crystal_palace', name: 'Crystal Palace', slug: 'eng-crystal-palace', league: 'Inglaterra · Premier League', region: 'europe', tier: 2, cor1: '#1B458F', cor2: '#C4122E' },
  { id: 'ext_nottingham_forest', name: 'Nottingham Forest', slug: 'eng-nottingham-forest', league: 'Inglaterra · Premier League', region: 'europe', tier: 2, cor1: '#DD0000', cor2: '#FFFFFF' },
  { id: 'ext_real_sociedad', name: 'Real Sociedad', slug: 'esp-real-sociedad', league: 'Espanha · LaLiga', region: 'europe', tier: 2, cor1: '#0067B1', cor2: '#FFFFFF' },
  { id: 'ext_athletic_club', name: 'Athletic Club', slug: 'esp-athletic-club', league: 'Espanha · LaLiga', region: 'europe', tier: 2, cor1: '#EE2523', cor2: '#FFFFFF' },
  { id: 'ext_villarreal', name: 'Villarreal', slug: 'esp-villarreal', league: 'Espanha · LaLiga', region: 'europe', tier: 2, cor1: '#F5E100', cor2: '#005187' },
  { id: 'ext_real_betis', name: 'Real Betis', slug: 'esp-real-betis', league: 'Espanha · LaLiga', region: 'europe', tier: 2, cor1: '#0BB363', cor2: '#FFFFFF' },
  { id: 'ext_sevilla', name: 'Sevilla', slug: 'esp-sevilla', league: 'Espanha · LaLiga', region: 'europe', tier: 2, cor1: '#D40028', cor2: '#FFFFFF' },
  { id: 'ext_valencia', name: 'Valencia', slug: 'esp-valencia', league: 'Espanha · LaLiga', region: 'europe', tier: 2, cor1: '#FFFFFF', cor2: '#111111' },
  { id: 'ext_roma', name: 'AS Roma', slug: 'ita-as-roma', league: 'Itália · Serie A', region: 'europe', tier: 2, cor1: '#8E1F2F', cor2: '#F0BC42' },
  { id: 'ext_atalanta', name: 'Atalanta', slug: 'ita-atalanta', league: 'Itália · Serie A', region: 'europe', tier: 2, cor1: '#1E71B8', cor2: '#111111' },
  { id: 'ext_lazio', name: 'Lazio', slug: 'ita-lazio', league: 'Itália · Serie A', region: 'europe', tier: 2, cor1: '#87D8F7', cor2: '#FFFFFF' },
  { id: 'ext_fiorentina', name: 'Fiorentina', slug: 'ita-fiorentina', league: 'Itália · Serie A', region: 'europe', tier: 2, cor1: '#592C82', cor2: '#FFFFFF' },
  { id: 'ext_bologna', name: 'Bologna', slug: 'ita-bologna', league: 'Itália · Serie A', region: 'europe', tier: 2, cor1: '#A21C26', cor2: '#1A2F48' },
  { id: 'ext_torino', name: 'Torino', slug: 'ita-torino', league: 'Itália · Serie A', region: 'europe', tier: 2, cor1: '#8A1E03', cor2: '#FFFFFF' },
  { id: 'ext_rb_leipzig', name: 'RB Leipzig', slug: 'ger-rb-leipzig', league: 'Alemanha · Bundesliga', region: 'europe', tier: 2, cor1: '#DD0741', cor2: '#FFFFFF' },
  { id: 'ext_eintracht_frankfurt', name: 'Eintracht Frankfurt', slug: 'ger-eintracht-frankfurt', league: 'Alemanha · Bundesliga', region: 'europe', tier: 2, cor1: '#E1000F', cor2: '#111111' },
  { id: 'ext_stuttgart', name: 'VfB Stuttgart', slug: 'ger-vfb-stuttgart', league: 'Alemanha · Bundesliga', region: 'europe', tier: 2, cor1: '#E32219', cor2: '#FFFFFF' },
  { id: 'ext_freiburg', name: 'SC Freiburg', slug: 'ger-sc-freiburg', league: 'Alemanha · Bundesliga', region: 'europe', tier: 2, cor1: '#E30613', cor2: '#111111' },
  { id: 'ext_monaco', name: 'AS Monaco', slug: 'fra-as-monaco', league: 'França · Ligue 1', region: 'europe', tier: 2, cor1: '#E2001A', cor2: '#FFFFFF' },
  { id: 'ext_lyon', name: 'Lyon', slug: 'fra-lyon', league: 'França · Ligue 1', region: 'europe', tier: 2, cor1: '#1B367B', cor2: '#DA291C' },
  { id: 'ext_olympique_marseille', name: 'Olympique de Marseille', slug: 'fra-marseille', league: 'França · Ligue 1', region: 'europe', tier: 2, cor1: '#2FAEE0', cor2: '#FFFFFF' },
  { id: 'ext_lille', name: 'Lille', slug: 'fra-lille', league: 'França · Ligue 1', region: 'europe', tier: 2, cor1: '#E01E26', cor2: '#1E2538' },
  { id: 'ext_nice', name: 'OGC Nice', slug: 'fra-nice', league: 'França · Ligue 1', region: 'europe', tier: 2, cor1: '#CC0000', cor2: '#111111' },
  { id: 'ext_lens', name: 'RC Lens', slug: 'fra-lens', league: 'França · Ligue 1', region: 'europe', tier: 2, cor1: '#EC1C24', cor2: '#FFF200' },

  // ==================== EUROPE — TIER 3 (Terceira Prateleira / Clubes Modestos) ====================
  { id: 'ext_everton', name: 'Everton', slug: 'eng-everton', league: 'Inglaterra · Premier League', region: 'europe', tier: 3, cor1: '#003399', cor2: '#FFFFFF' },
  { id: 'ext_bournemouth', name: 'Bournemouth', slug: 'eng-afc-bournemouth', league: 'Inglaterra · Premier League', region: 'europe', tier: 3, cor1: '#B50E12', cor2: '#111111' },
  { id: 'ext_leeds', name: 'Leeds United', slug: 'eng-leeds-united', league: 'Inglaterra · Premier League', region: 'europe', tier: 3, cor1: '#FFFFFF', cor2: '#1D428A' },
  { id: 'ext_ipswich', name: 'Ipswich Town', slug: 'eng-ipswich-town', league: 'Inglaterra · Championship', region: 'europe', tier: 3, cor1: '#0033A0', cor2: '#FFFFFF' },
  { id: 'ext_celta_vigo', name: 'Celta de Vigo', slug: 'esp-celta-vigo', league: 'Espanha · LaLiga', region: 'europe', tier: 3, cor1: '#8AC3EE', cor2: '#FFFFFF' },
  { id: 'ext_getafe', name: 'Getafe', slug: 'esp-getafe', league: 'Espanha · LaLiga', region: 'europe', tier: 3, cor1: '#005999', cor2: '#FFFFFF' },
  { id: 'ext_rayo_vallecano', name: 'Rayo Vallecano', slug: 'esp-rayo-vallecano', league: 'Espanha · LaLiga', region: 'europe', tier: 3, cor1: '#FFFFFF', cor2: '#E30613' },
  { id: 'ext_espanyol', name: 'Espanyol', slug: 'esp-espanyol', league: 'Espanha · LaLiga', region: 'europe', tier: 3, cor1: '#007FC8', cor2: '#FFFFFF' },
  { id: 'ext_osasuna', name: 'Osasuna', slug: 'esp-osasuna', league: 'Espanha · LaLiga', region: 'europe', tier: 3, cor1: '#D91A21', cor2: '#0A346F' },
  { id: 'ext_genoa', name: 'Genoa', slug: 'ita-genoa', league: 'Itália · Serie A', region: 'europe', tier: 3, cor1: '#A50021', cor2: '#002F6C' },
  { id: 'ext_udinese', name: 'Udinese', slug: 'ita-udinese', league: 'Itália · Serie A', region: 'europe', tier: 3, cor1: '#111111', cor2: '#FFFFFF' },
  { id: 'ext_parma', name: 'Parma', slug: 'ita-parma', league: 'Itália · Serie A', region: 'europe', tier: 3, cor1: '#FFFFFF', cor2: '#FFD100' },
  { id: 'ext_cagliari', name: 'Cagliari', slug: 'ita-cagliari', league: 'Itália · Serie A', region: 'europe', tier: 3, cor1: '#002350', cor2: '#A41E35' },
  { id: 'ext_como', name: 'Como', slug: 'ita-como', league: 'Itália · Serie A', region: 'europe', tier: 3, cor1: '#005CA9', cor2: '#FFFFFF' },
  { id: 'ext_sassuolo', name: 'Sassuolo', slug: 'ita-sassuolo', league: 'Itália · Serie A', region: 'europe', tier: 3, cor1: '#00A752', cor2: '#111111' },
  { id: 'ext_gladbach', name: 'Borussia Mönchengladbach', slug: 'ger-borussia-monchengladbach', league: 'Alemanha · Bundesliga', region: 'europe', tier: 3, cor1: '#111111', cor2: '#00A651' },
  { id: 'ext_werder_bremen', name: 'Werder Bremen', slug: 'ger-werder-bremen', league: 'Alemanha · Bundesliga', region: 'europe', tier: 3, cor1: '#1D9053', cor2: '#FFFFFF' },
  { id: 'ext_union_berlin', name: 'Union Berlin', slug: 'ger-1-fc-union-berlin', league: 'Alemanha · Bundesliga', region: 'europe', tier: 3, cor1: '#D4011D', cor2: '#FFFFFF' },
  { id: 'ext_mainz', name: 'Mainz 05', slug: 'ger-mainz', league: 'Alemanha · Bundesliga', region: 'europe', tier: 3, cor1: '#C3141E', cor2: '#FFFFFF' },
  { id: 'ext_augsburg', name: 'FC Augsburg', slug: 'ger-fc-augsburg', league: 'Alemanha · Bundesliga', region: 'europe', tier: 3, cor1: '#BA3733', cor2: '#FFFFFF' },
  { id: 'ext_rennes', name: 'Stade Rennais', slug: 'fra-stade-rennais', league: 'França · Ligue 1', region: 'europe', tier: 3, cor1: '#E41B17', cor2: '#111111' },
  { id: 'ext_toulouse', name: 'Toulouse', slug: 'fra-toulouse', league: 'França · Ligue 1', region: 'europe', tier: 3, cor1: '#5F259F', cor2: '#FFFFFF' },
  { id: 'ext_strasbourg', name: 'Strasbourg', slug: 'fra-strasbourg', league: 'França · Ligue 1', region: 'europe', tier: 3, cor1: '#0072BB', cor2: '#FFFFFF' },
  { id: 'ext_brest', name: 'Stade Brestois', slug: 'fra-brest', league: 'França · Ligue 1', region: 'europe', tier: 3, cor1: '#E30613', cor2: '#FFFFFF' },

  // ==================== SOUTH AMERICA — TIER 1 (Gigantes Continentais) ====================
  { id: 'ext_river_plate', name: 'River Plate', slug: 'arg-river-plate', league: 'Argentina · Liga Profesional', region: 'south_america', tier: 1, cor1: '#D61F2C', cor2: '#FFFFFF' },
  { id: 'ext_boca_juniors', name: 'Boca Juniors', slug: 'arg-boca-juniors', league: 'Argentina · Liga Profesional', region: 'south_america', tier: 1, cor1: '#003B7A', cor2: '#F6C101' },
  { id: 'ext_racing_club', name: 'Racing Club', slug: 'arg-racing-club', league: 'Argentina · Liga Profesional', region: 'south_america', tier: 1, cor1: '#53A8E2', cor2: '#FFFFFF' },
  { id: 'ext_estudiantes', name: 'Estudiantes LP', slug: 'arg-estudiantes-de-la-plata', league: 'Argentina · Liga Profesional', region: 'south_america', tier: 1, cor1: '#D01118', cor2: '#FFFFFF' },
  { id: 'ext_penarol', name: 'Peñarol', slug: 'uru-penarol', league: 'Uruguai · Primera División', region: 'south_america', tier: 1, cor1: '#F7C600', cor2: '#111111' },
  { id: 'ext_nacional_uru', name: 'Nacional', slug: 'uru-nacional', league: 'Uruguai · Primera División', region: 'south_america', tier: 1, cor1: '#003A8F', cor2: '#D71920' },
  { id: 'ext_atletico_nacional', name: 'Atlético Nacional', slug: 'col-atletico-nacional', league: 'Colômbia · Categoría Primera A', region: 'south_america', tier: 1, cor1: '#007A33', cor2: '#FFFFFF' },
  { id: 'ext_colo_colo', name: 'Colo-Colo', slug: 'chi-colo-colo', league: 'Chile · Primera División', region: 'south_america', tier: 1, cor1: '#111111', cor2: '#FFFFFF' },
  { id: 'ext_ldu_quito', name: 'LDU Quito', slug: 'ecu-ldu-quito', league: 'Equador · LigaPro', region: 'south_america', tier: 1, cor1: '#FFFFFF', cor2: '#142B6F' },
  { id: 'ext_del_valle', name: 'Independiente del Valle', slug: 'ecu-independiente-del-valle', league: 'Equador · LigaPro', region: 'south_america', tier: 1, cor1: '#111111', cor2: '#E11D84' },

  // ==================== SOUTH AMERICA — TIER 2 (Clubes Médios / Tradicionais) ====================
  { id: 'ext_independiente', name: 'Independiente', slug: 'arg-independiente', league: 'Argentina · Liga Profesional', region: 'south_america', tier: 2, cor1: '#E30613', cor2: '#FFFFFF' },
  { id: 'ext_san_lorenzo', name: 'San Lorenzo', slug: 'arg-san-lorenzo', league: 'Argentina · Liga Profesional', region: 'south_america', tier: 2, cor1: '#0033A0', cor2: '#E30613' },
  { id: 'ext_velez', name: 'Vélez Sarsfield', slug: 'arg-velez-sarsfield', league: 'Argentina · Liga Profesional', region: 'south_america', tier: 2, cor1: '#0055A5', cor2: '#FFFFFF' },
  { id: 'ext_talleres', name: 'Talleres', slug: 'arg-talleres-cordoba', league: 'Argentina · Liga Profesional', region: 'south_america', tier: 2, cor1: '#002F6C', cor2: '#FFFFFF' },
  { id: 'ext_lanus', name: 'Lanús', slug: 'arg-lanus', league: 'Argentina · Liga Profesional', region: 'south_america', tier: 2, cor1: '#7B112B', cor2: '#FFFFFF' },
  { id: 'ext_olimpia', name: 'Olimpia', slug: 'par-club-olimpia', league: 'Paraguai · Primera División', region: 'south_america', tier: 2, cor1: '#111111', cor2: '#FFFFFF' },
  { id: 'ext_cerro_porteno', name: 'Cerro Porteño', slug: 'par-cerro-porteno', league: 'Paraguai · Primera División', region: 'south_america', tier: 2, cor1: '#002D72', cor2: '#C8102E' },
  { id: 'ext_libertad', name: 'Libertad', slug: 'par-libertad', league: 'Paraguai · Primera División', region: 'south_america', tier: 2, cor1: '#111111', cor2: '#FFFFFF' },
  { id: 'ext_u_de_chile', name: 'Universidad de Chile', slug: 'chi-universidad-de-chile', league: 'Chile · Primera División', region: 'south_america', tier: 2, cor1: '#0038A8', cor2: '#D52B1E' },
  { id: 'ext_millonarios', name: 'Millonarios', slug: 'col-millonarios', league: 'Colômbia · Categoría Primera A', region: 'south_america', tier: 2, cor1: '#003399', cor2: '#FFFFFF' },
  { id: 'ext_barcelona_sc', name: 'Barcelona SC', slug: 'ecu-barcelona-sc', league: 'Equador · LigaPro', region: 'south_america', tier: 2, cor1: '#F7D117', cor2: '#111111' },
  { id: 'ext_alianza_lima', name: 'Alianza Lima', slug: 'per-alianza-lima', league: 'Peru · Liga 1', region: 'south_america', tier: 2, cor1: '#00205B', cor2: '#FFFFFF' },
];

export const NATURAL_OFFER_MIN_INTERVAL_MS = 60 * 60_000; // 1h real
export const NATURAL_OFFER_MAX_INTERVAL_MS = 120 * 60_000; // 2h real
export const MAX_PENDING_INCOMING_OFFERS_PER_CLUB = 5;

/**
 * Schedules the next natural incoming transfer offer between 1 hour and 2 hours (60..120 min) in real time.
 */
export function computeNextIncomingOfferAtMs(nowMs: number, seed = 0): number {
  const minuteSpan = 61; // 60..120 inclusive
  const offsetMinutes = 60 + (Math.abs(Math.floor(seed)) % minuteSpan);
  return nowMs + offsetMinutes * 60_000;
}

/**
 * Classifies which foreign buyer clubs are realistic suitors for a given player based on
 * OVR, age, potential, and market value — preventing European giants (Barcelona, Real Madrid, etc.)
 * from bidding on low-OVR or aging veteran players.
 */
export function getEligibleForeignBuyersForPlayer(player: Player): ExternalBuyerClubMeta[] {
  const ovr = player.overall;
  const age = player.idade;
  const pot = player.potencial;
  const value = player.valorMercado;

  const isEliteStar = (ovr >= 81 && age <= 30) || value >= 95_000_000;
  const isWonderkid = age <= 22 && pot >= 83 && ovr >= 74;
  const isHighStarter = ovr >= 78 && age <= 29;
  const isAgingVeteran = age >= 31;

  return FOREIGN_BUYER_CLUBS.filter((club) => {
    if (club.region === 'europe') {
      if (club.tier === 1) {
        // European giants ONLY target proven high-OVR players in prime/peak or elite wonderkids
        if (isAgingVeteran && ovr < 82) return false;
        if (age >= 32) return false;
        return (ovr >= 79 && age <= 29) || (age <= 22 && pot >= 84 && ovr >= 75);
      }

      if (club.tier === 2) {
        // Second-tier European clubs target solid starters, rising stars, or quality rotation (not low-OVR or very old)
        if (ovr < 73) return false;
        if (age >= 33) return false;
        if (isAgingVeteran && ovr < 76) return false;
        if (isEliteStar && value > 130_000_000) return false;
        return ovr >= 74 || (age <= 24 && pot >= 79 && ovr >= 71);
      }

      // Tier 3 European clubs target affordable backups, young projects, or experienced veterans (never mega-stars)
      if (ovr >= 80 || value > 55_000_000) return false;
      return ovr >= 64;
    }

    // South America Tier 1
    if (club.tier === 1) {
      if (value > 72_000_000 || ovr >= 82) return false;
      if (isEliteStar || isWonderkid) return false;
      return ovr >= 69 && ovr <= 81;
    }

    // South America Tier 2 (mid-tier continental clubs target lower/mid OVR & veterans)
    if (value > 38_000_000 || ovr >= 77) return false;
    if (isHighStarter) return false;
    return ovr >= 62;
  });
}

/**
 * Generates a single varied, realistic incoming offer for a user-controlled club from either:
 * - A Brazilian Série A bot club (with budget, wage room, and prestige fit),
 * - A tier-matched European club (Tier 1 giants for stars, Tier 2/3 for mid/aging players), or
 * - A tier-matched South American club.
 */
export function generateSingleNaturalIncomingOffer(params: {
  targetClub: Club;
  allClubs: Club[];
  allPlayers: Player[];
  nowMs: number;
  existingOffers?: IncomingTransferOffer[];
  seedOffset?: number;
}): IncomingTransferOffer | null {
  const {
    targetClub,
    allClubs,
    allPlayers,
    nowMs,
    existingOffers = [],
    seedOffset = 0,
  } = params;

  const clubSquad = allPlayers.filter((p) => p.clubeId === targetClub.id);
  if (clubSquad.length <= 18) return null;

  const pendingIds = new Set(
    existingOffers.filter((o) => o.status === 'pendente').map((o) => o.playerId)
  );
  const recentOfferedIds = new Set(
    existingOffers
      .filter((o) => nowMs - o.criadoEm < 6 * 3600_000)
      .map((o) => o.playerId)
  );
  const gkCount = clubSquad.filter((p) => p.posicao === 'GOL').length;

  let eligible = clubSquad
    .filter(
      (p) =>
        !pendingIds.has(p.id) &&
        !recentOfferedIds.has(p.id) &&
        (p.posicao !== 'GOL' || gkCount >= 3)
    )
    .sort((a, b) => b.valorMercado - a.valorMercado);

  if (eligible.length === 0) {
    eligible = clubSquad
      .filter((p) => !pendingIds.has(p.id) && (p.posicao !== 'GOL' || gkCount >= 3))
      .sort((a, b) => b.valorMercado - a.valorMercado);
  }
  if (eligible.length === 0) return null;

  const baseSeed = Math.abs(
    Math.floor(nowMs / 60_000) +
      existingOffers.length * 131 +
      seedOffset * 73 +
      targetClub.nomeCurto.length * 29 +
      targetClub.id.charCodeAt(0) * 17
  );
  const player = eligible[baseSeed % eligible.length];

  // Domestic Serie A bot buyers with realistic cash, wage headroom, and OVR/prestige fit
  const domesticBots = allClubs.filter((c) => {
    if (c.id === targetClub.id || c.ownerId !== null) return false;
    const freeCash = c.caixa - c.caixaReservado;
    const requiredCash = Math.max(4_500_000, player.valorMercado * 1.15 + 1_500_000);
    if (freeCash < requiredCash) return false;
    const clubReputationOvr = Math.round(c.reputacao);
    if (player.overall > clubReputationOvr + 6) return false;
    if (player.overall < clubReputationOvr - 11) return false;
    return true;
  });

  const foreignSuitors = getEligibleForeignBuyersForPlayer(player);
  const euroTier1 = foreignSuitors.filter((c) => c.region === 'europe' && c.tier === 1);
  const euroTier2 = foreignSuitors.filter((c) => c.region === 'europe' && c.tier === 2);
  const euroTier3 = foreignSuitors.filter((c) => c.region === 'europe' && c.tier === 3);
  const saClubs = foreignSuitors.filter((c) => c.region === 'south_america');

  // Avoid repeating the exact same buyer club as recent offers when possible
  const lastBuyerIds = new Set(existingOffers.slice(0, 4).map((o) => o.buyerClubId));

  let buyerClubId = '';
  let buyerClubName = '';
  let buyerClubSlug = '';
  let buyerLeague = '';
  let buyerCor1 = '';
  let buyerCor2 = '';

  const pickForeign = (poolSrc: ExternalBuyerClubMeta[]) => {
    const fresh = poolSrc.filter((c) => !lastBuyerIds.has(c.id));
    const pool = fresh.length > 0 ? fresh : poolSrc;
    const f = pool[(baseSeed + player.avatarSeed) % pool.length];
    buyerClubId = f.id;
    buyerClubName = f.name;
    buyerClubSlug = f.slug;
    buyerLeague = f.league;
    buyerCor1 = f.cor1;
    buyerCor2 = f.cor2;
  };

  // Weighted roll across eligible realistic pools
  const weightedExternalPools: ExternalBuyerClubMeta[][] = [];
  for (let i = 0; i < (player.overall >= 81 || player.valorMercado >= 95_000_000 ? 5 : 2); i++) {
    if (euroTier1.length > 0) weightedExternalPools.push(euroTier1);
  }
  for (let i = 0; i < 5; i++) {
    if (euroTier2.length > 0) weightedExternalPools.push(euroTier2);
  }
  for (let i = 0; i < 4; i++) {
    if (euroTier3.length > 0) weightedExternalPools.push(euroTier3);
  }
  for (let i = 0; i < (player.overall <= 75 || player.idade >= 30 ? 4 : 2); i++) {
    if (saClubs.length > 0) weightedExternalPools.push(saClubs);
  }

  const domShare = domesticBots.length > 0 ? (player.overall <= 76 ? 3 : 2) : 0;
  const totalRollSpan = domShare + weightedExternalPools.length;
  const roll = totalRollSpan > 0 ? (baseSeed + player.avatarSeed * 3) % totalRollSpan : 0;

  if (domesticBots.length > 0 && (roll < domShare || weightedExternalPools.length === 0)) {
    const freshDom = domesticBots.filter((c) => !lastBuyerIds.has(c.id));
    const pool = freshDom.length > 0 ? freshDom : domesticBots;
    const d = pool[(baseSeed + player.avatarSeed) % pool.length];
    buyerClubId = d.id;
    buyerClubName = d.nomeCurto;
    buyerClubSlug = d.slug;
    buyerLeague = 'Brasileirão Série A';
    buyerCor1 = d.corPrimaria;
    buyerCor2 = d.corSecundaria;
  } else if (weightedExternalPools.length > 0) {
    const selectedForeignPool = weightedExternalPools[(roll - domShare) % weightedExternalPools.length];
    pickForeign(selectedForeignPool);
  } else {
    // Fallback to Tier 3 Europe or SA Tier 2 if no matched pool existed
    const fallbackPool = FOREIGN_BUYER_CLUBS.filter((c) => c.tier === 3 || (c.region === 'south_america' && c.tier === 2));
    pickForeign(fallbackPool.length > 0 ? fallbackPool : FOREIGN_BUYER_CLUBS);
  }

  // Realistic valuation multiplier by player profile (young gems fetch slight premium, aging veterans slight discount)
  let minMult = 0.94;
  let span = 18; // 0.94..1.11
  if (player.idade <= 23 && player.potencial >= 82) {
    minMult = 0.98;
    span = 21; // 0.98..1.18
  } else if (player.idade >= 31 || player.faseAtual === 'Em Queda') {
    minMult = 0.86;
    span = 19; // 0.86..1.04
  }
  const mult = minMult + (((baseSeed + player.avatarSeed) % span) / 100);
  const valorOferta = Math.max(
    500_000,
    Math.round((player.valorMercado * mult) / 100_000) * 100_000
  );

  return {
    id: `offer_${player.id}_${nowMs}_${baseSeed % 1000}`,
    playerId: player.id,
    playerSnapshot: player,
    buyerClubId,
    buyerClubName,
    buyerClubSlug,
    buyerLeague,
    buyerCor1,
    buyerCor2,
    valorOferta,
    valorInicial: valorOferta,
    contraPropostasUsadas: 0,
    alivioFolhaMensal: player.salarioMensal,
    criadoEm: nowMs,
    expiraEm: nowMs + 24 * 3600_000,
    status: 'pendente',
  };
}

/**
 * Advances natural incoming offers as real clock time progresses:
 * - Expires past-due pending offers cleanly.
 * - Whenever the transfer window or any auction is active and `clockNowMs >= nextIncomingOfferAtMs`,
 *   delivers a new varied, tier-matched proposal for every human-controlled club
 *   and schedules the next arrival in 1–2 real hours (60–120 min).
 */
export function advanceNaturalIncomingOffers(
  state: CareerState,
  nowMs: number
): CareerState {
  const existingOffers = state.incomingOffers ?? [];
  let offersChanged = false;

  const updatedOffers: IncomingTransferOffer[] = existingOffers.map((o) => {
    if (o.status === 'pendente' && o.expiraEm <= nowMs) {
      offersChanged = true;
      return { ...o, status: 'expirada' as const };
    }
    return o;
  });

  const hasActiveAuction = state.auctions.some((a) => a.status === 'ativo');
  const marketActive = isTransferWindowOpenForBots(state) || hasActiveAuction;

  if (!marketActive) {
    return offersChanged ? { ...state, incomingOffers: updatedOffers } : state;
  }

  const nextScheduled = state.nextIncomingOfferAtMs;
  if (nextScheduled === undefined) {
    const initializedNext = computeNextIncomingOfferAtMs(
      nowMs,
      Math.floor(nowMs / 1000) + state.players.length + updatedOffers.length
    );
    return {
      ...state,
      incomingOffers: offersChanged ? updatedOffers : existingOffers,
      nextIncomingOfferAtMs: initializedNext,
    };
  }

  if (nowMs < nextScheduled) {
    return offersChanged ? { ...state, incomingOffers: updatedOffers } : state;
  }

  const humanClubs = state.clubs.filter((c) => c.ownerId !== null);
  const newOffers: IncomingTransferOffer[] = [];
  const newNotifs: AppNotification[] = [];

  for (let i = 0; i < humanClubs.length; i++) {
    const targetClub = humanClubs[i];
    const clubPendingCount = updatedOffers.filter(
      (o) =>
        o.status === 'pendente' &&
        state.players.some((p) => p.id === o.playerId && p.clubeId === targetClub.id)
    ).length;

    if (clubPendingCount >= MAX_PENDING_INCOMING_OFFERS_PER_CLUB) continue;

    const generated = generateSingleNaturalIncomingOffer({
      targetClub,
      allClubs: state.clubs,
      allPlayers: state.players,
      nowMs,
      existingOffers: [...newOffers, ...updatedOffers],
      seedOffset: i + Math.floor(nowMs / 1000),
    });

    if (generated) {
      newOffers.push(generated);
      newNotifs.push({
        id: `notif_nat_offer_${generated.id}`,
        titulo: `Nova proposta por ${generated.playerSnapshot.nome}!`,
        mensagem: `${generated.buyerClubName} (${generated.buyerLeague}) enviou ${formatBRL(generated.valorOferta, true)} à vista.`,
        tipo: 'leilao',
        categoria: 'venda',
        clubId: targetClub.id,
        lida: false,
        timestamp: nowMs,
      });
    }
  }

  const nextScheduleMs = computeNextIncomingOfferAtMs(
    nowMs,
    Math.floor(nowMs / 1000) + updatedOffers.length * 19 + newOffers.length * 37
  );

  if (newOffers.length === 0 && !offersChanged) {
    return {
      ...state,
      nextIncomingOfferAtMs: nextScheduleMs,
    };
  }

  const maxOffersStored = Math.max(
    24,
    humanClubs.length * MAX_PENDING_INCOMING_OFFERS_PER_CLUB + 10
  );
  const mergedOffers = [...newOffers, ...updatedOffers].slice(0, maxOffersStored);
  const humanClubIds = humanClubs.map((c) => c.id);

  return {
    ...state,
    incomingOffers: mergedOffers,
    nextIncomingOfferAtMs: nextScheduleMs,
    notifications:
      newNotifs.length > 0
        ? mergeAndPruneNotifications(state.notifications, newNotifs, humanClubIds)
        : state.notifications,
    stateRevision: (state.stateRevision ?? 1) + (newOffers.length > 0 ? 1 : 0),
  };
}

export interface CounterOfferDecision {
  outcome: 'accepted' | 'countered' | 'rejected' | 'error';
  finalValue: number;
  message: string;
  nota?: string;
}

/**
 * Evaluates a user's counter-offer on an incoming transfer offer:
 * - Slightly above current offer (up to +12% and realistic vs market value): accepted outright!
 * - Moderately above (+13%..+25% on 1st counter): buying club meets ~55% halfway with an improved offer.
 * - Excessive ask (> +25%), unaffordable for a domestic bot, or stubborn 2nd push: club walks away.
 */
export function evaluateIncomingOfferCounterOffer(params: {
  offer: IncomingTransferOffer;
  counterValue: number;
  player?: Player;
  buyerClub?: Club;
}): CounterOfferDecision {
  const { offer, counterValue, player, buyerClub } = params;
  const cleanAsk = Math.round(counterValue / 100_000) * 100_000;

  if (!Number.isFinite(cleanAsk) || cleanAsk <= 0) {
    return {
      outcome: 'error',
      finalValue: offer.valorOferta,
      message: 'Informe um valor válido para a contra-proposta.',
    };
  }

  if (cleanAsk <= offer.valorOferta) {
    const agreed = Math.max(500_000, cleanAsk);
    return {
      outcome: 'accepted',
      finalValue: agreed,
      message: `${offer.buyerClubName} aceitou imediatamente os ${formatBRL(agreed, true)} por ${offer.playerSnapshot.nome}!`,
    };
  }

  const currentVal = Math.max(1, offer.valorOferta);
  const askRatio = cleanAsk / currentVal;
  const marketVal = Math.max(1, player?.valorMercado ?? offer.playerSnapshot.valorMercado);
  const marketRatio = cleanAsk / marketVal;
  const used = offer.contraPropostasUsadas ?? 0;

  // Domestic Serie A bot cash check
  if (buyerClub) {
    const buyerFreeCash = Math.max(0, buyerClub.caixa - buyerClub.caixaReservado);
    const maxAffordable = Math.floor((buyerFreeCash * 0.85) / 100_000) * 100_000;
    if (cleanAsk > maxAffordable) {
      if (used === 0 && maxAffordable > offer.valorOferta + 200_000 && askRatio <= 1.25) {
        const nota = `${buyerClub.nomeCurto} tem limite orçamentário e subiu até ${formatBRL(maxAffordable, true)}.`;
        return {
          outcome: 'countered',
          finalValue: maxAffordable,
          message: nota,
          nota,
        };
      }
      const nota = `${buyerClub.nomeCurto} não possui orçamento para ${formatBRL(cleanAsk, true)} e retirou a proposta.`;
      return {
        outcome: 'rejected',
        finalValue: offer.valorOferta,
        message: nota,
        nota,
      };
    }
  }

  // Slightly above -> Buyer accepts!
  const slightlyAboveCeiling = used === 0 ? 1.12 : 1.06;
  if (askRatio <= slightlyAboveCeiling && marketRatio <= 1.34) {
    return {
      outcome: 'accepted',
      finalValue: cleanAsk,
      message: `${offer.buyerClubName} aceitou sua contra-proposta de ${formatBRL(cleanAsk, true)} e fechou a compra de ${offer.playerSnapshot.nome}!`,
    };
  }

  // Moderately above on first counter -> Buyer compromises halfway
  if (used === 0 && askRatio <= 1.25 && marketRatio <= 1.48) {
    const improved = Math.max(
      offer.valorOferta + 100_000,
      Math.round((offer.valorOferta + (cleanAsk - offer.valorOferta) * 0.55) / 100_000) * 100_000
    );
    const nota = `${offer.buyerClubName} achou ${formatBRL(cleanAsk, true)} alto, mas melhorou a oferta para ${formatBRL(improved, true)}.`;
    return {
      outcome: 'countered',
      finalValue: improved,
      message: nota,
      nota,
    };
  }

  const nota =
    used >= 1
      ? `${offer.buyerClubName} já havia esticado a oferta e encerrou as negociações por ${offer.playerSnapshot.nome}.`
      : `${offer.buyerClubName} considerou ${formatBRL(cleanAsk, true)} muito acima do valor planejado e desistiu do negócio.`;

  return {
    outcome: 'rejected',
    finalValue: offer.valorOferta,
    message: nota,
    nota,
  };
}


