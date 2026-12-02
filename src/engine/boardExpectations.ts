import {
  BoardObjective,
  Club,
  CompetitionId,
  CupGoalStage,
  SeasonCompetitionQualification,
  SeasonCupsState,
  StandingRow,
  Position,
} from '../types/domain';
import { getClubLiveTournamentSummary } from './continentalCups';
import {
  FORMATIONS,
  computeLineupEffectiveOverall,
  computeLineupEffectiveOverallFloat,
  getEffectiveOverallInSlot,
} from './formations';

/**
 * End-of-season cash bonus table by final Brasileirão Série A position.
 * Awarded ONLY when a club finishes the season with its board objectives achieved.
 * NOTE: Intentionally kept secret in the UI until the end-of-season notification pipeline triggers.
 */
export const SEASON_GOAL_BONUS_BY_RANK: Readonly<Record<number, number>> = {
  1: 70_000_000,
  2: 58_000_000,
  3: 50_000_000,
  4: 44_000_000,
  5: 38_000_000,
  6: 34_000_000,
  7: 30_000_000,
  8: 27_000_000,
  9: 24_000_000,
  10: 21_000_000,
  11: 19_000_000,
  12: 17_000_000,
  13: 15_000_000,
  14: 13_000_000,
  15: 11_000_000,
  16: 9_500_000,
  17: 8_000_000,
  18: 6_500_000,
  19: 5_000_000,
  20: 4_000_000,
};

export function getSeasonGoalBonusAmount(finalRank: number): number {
  const clamped = Math.max(1, Math.min(20, Math.round(finalRank)));
  return SEASON_GOAL_BONUS_BY_RANK[clamped] ?? 4_000_000;
}

export interface BoardTrustTier {
  label: 'Intocável' | 'Apoiado' | 'Estável' | 'Pressionado' | 'Risco Alto';
  tone: 'emerald' | 'sky' | 'amber' | 'rose';
  barColor: string;
}

export function getBoardTrustTier(confidence: number): BoardTrustTier {
  if (confidence >= 88) {
    return { label: 'Intocável', tone: 'emerald', barColor: '#10B981' };
  }
  if (confidence >= 74) {
    return { label: 'Apoiado', tone: 'emerald', barColor: 'var(--club-primary)' };
  }
  if (confidence >= 56) {
    return { label: 'Estável', tone: 'sky', barColor: '#0284C7' };
  }
  if (confidence >= 38) {
    return { label: 'Pressionado', tone: 'amber', barColor: '#D97706' };
  }
  return { label: 'Risco Alto', tone: 'rose', barColor: '#DC2626' };
}

export interface BoardEvaluationContext {
  allClubs?: Club[];
  allPlayers?: Array<{ id: string; clubeId: string | null; overall: number; posicao: string }>;
  activeCups?: SeasonCupsState | null;
}

export interface BoardEvaluationResult {
  objetivos: BoardObjective[];
  confiancaDiretoria: number;
  deltaConfianca: number;
  rank: number;
  allGoalsOnTrack: boolean;
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

function computeClubSquadPowerMap(
  allClubs: Club[],
  allPlayers: Array<{ id: string; clubeId: string | null; overall: number; posicao: string; posicoesSecundarias?: Position[] }>
): Map<string, { rank: number; score: number; xiAvg: number }> {
  const entries = allClubs.map((c) => {
    const cPlayers = allPlayers.filter((p) => p.clubeId === c.id);
    const byId = new Map(cPlayers.map((p) => [p.id, p]));
    const matchedXi = c.tatica.titulares
      .map((id) => byId.get(id))
      .filter((p): p is { id: string; clubeId: string | null; overall: number; posicao: string; posicoesSecundarias?: Position[] } => Boolean(p));
    let xiAvg: number;
    if (matchedXi.length >= 11) {
      xiAvg = computeLineupEffectiveOverallFloat(matchedXi.slice(0, 11), c.tatica.formacao);
    } else {
      const fallback = [...cPlayers].sort((a, b) => b.overall - a.overall).slice(0, 11);
      xiAvg = fallback.length > 0 ? fallback.reduce((s, p) => s + p.overall, 0) / fallback.length : c.reputacao || 74;
    }
    const sqAvg = cPlayers.length > 0 ? cPlayers.reduce((s, p) => s + p.overall, 0) / cPlayers.length : xiAvg;
    const score = xiAvg * 0.72 + sqAvg * 0.16 + (c.reputacao || 74) * 0.12;
    return { clubId: c.id, score, xiAvg };
  });

  entries.sort((a, b) => b.score - a.score || a.clubId.localeCompare(b.clubId));
  const map = new Map<string, { rank: number; score: number; xiAvg: number }>();
  entries.forEach((e, idx) => {
    map.set(e.clubId, { rank: idx + 1, score: e.score, xiAvg: e.xiAvg });
  });
  return map;
}

function expectedPpgFromPowerRank(powerRank: number): number {
  const clamped = Math.max(1, Math.min(20, powerRank));
  return 2.02 - (clamped - 1) * 0.056;
}

/**
 * Computes the REAL statistical probability (0–100%) of a club finishing at or above
 * `targetPos` in the 38-round Brasileirão Série A, accounting for:
 * - Current points & goal difference vs the live cutoff line (hard 0% / 100% mathematical bounds)
 * - Remaining rounds (uncertainty shrinks as Round 38 approaches)
 * - Actual squad strength (starting XI + depth OVR)
 * - Live recent form momentum (wins push probability UP, losses push probability DOWN)
 */
export function computeLeagueGoalRealChancePct(params: {
  club: Club;
  targetPos: number;
  standings: StandingRow[];
  roundNumber: number;
  matchOutcome?: 'V' | 'E' | 'D';
  powerMap?: Map<string, { rank: number; score: number; xiAvg: number }>;
}): { chancePct: number; mathematicallyClinched: boolean; mathematicallyEliminated: boolean } {
  const { club, targetPos, standings, roundNumber, matchOutcome, powerMap } = params;
  const idx = standings.findIndex((r) => r.clubId === club.id);
  const rank = idx >= 0 ? idx + 1 : 10;
  const row = idx >= 0 ? standings[idx] : undefined;
  const clubPts = row?.pontos ?? 0;
  const clubSg = row?.saldoGols ?? 0;
  const played = Math.max(row?.jogos ?? 0, roundNumber);
  const remainingRounds = Math.max(0, 38 - played);

  if (remainingRounds <= 0 || roundNumber >= 38) {
    const met = rank <= targetPos;
    return {
      chancePct: met ? 100 : 0,
      mathematicallyClinched: met,
      mathematicallyEliminated: !met,
    };
  }

  const fallbackPowerRank = Math.max(1, Math.min(20, Math.round(21 - ((club.reputacao || 75) - 60) * 0.6)));
  const clubPowerRank = powerMap?.get(club.id)?.rank ?? fallbackPowerRank;
  const clubBasePpg = expectedPpgFromPowerRank(clubPowerRank);

  // Recent form momentum (-1.0 to +1.0)
  const formArr = matchOutcome
    ? [...club.formaRecente, matchOutcome].slice(-5)
    : club.formaRecente.slice(-5);
  const formIndex =
    formArr.length > 0
      ? formArr.reduce((acc, r) => acc + (r === 'V' ? 1 : r === 'D' ? -1 : 0), 0) / formArr.length
      : 0;

  // Pre-season (Round 0): pure squad-strength & reputation projection vs target line
  if (played === 0) {
    const rivalPowerRank = Math.min(20, clubPowerRank <= targetPos ? targetPos + 1 : targetPos);
    const rivalBasePpg = expectedPpgFromPowerRank(rivalPowerRank);
    const projectedMargin = 38 * (clubBasePpg - rivalBasePpg);
    const z = (projectedMargin / 13.5) * 1.55;
    const pct = Math.max(8, Math.min(92, Math.round(sigmoid(z) * 100)));
    return { chancePct: pct, mathematicallyClinched: false, mathematicallyEliminated: false };
  }

  // Hard mathematical checks once matches have been played
  const cutoffRow = standings[Math.min(standings.length - 1, Math.max(0, targetPos - 1))];
  const pursuerRow = standings[Math.min(standings.length - 1, targetPos)];

  if (rank > targetPos && cutoffRow) {
    const maxPossiblePts = clubPts + remainingRounds * 3;
    if (maxPossiblePts < cutoffRow.pontos) {
      return { chancePct: 0, mathematicallyClinched: false, mathematicallyEliminated: true };
    }
  }

  if (rank <= targetPos && pursuerRow && targetPos < standings.length) {
    const pursuerMaxPts = pursuerRow.pontos + remainingRounds * 3;
    if (clubPts > pursuerMaxPts) {
      return { chancePct: 100, mathematicallyClinched: true, mathematicallyEliminated: false };
    }
  }

  // Blend squad quality with live season PPG + recent form momentum
  const actualPpg = clubPts / Math.max(1, played);
  const seasonWeight = Math.min(0.62, played / 22);
  const clubProjectedPpg = Math.max(
    0.55,
    Math.min(2.45, clubBasePpg * (1 - seasonWeight) + actualPpg * seasonWeight + formIndex * 0.16)
  );

  // Determine the live rival benchmark (5th place when inside G4, 4th place when outside G4)
  const benchmarkRow = rank <= targetPos ? (pursuerRow ?? cutoffRow) : cutoffRow;
  const benchmarkPts = benchmarkRow?.pontos ?? Math.round(expectedPpgFromPowerRank(targetPos) * played);
  const benchmarkSg = benchmarkRow?.saldoGols ?? 0;
  const benchmarkPowerRank = benchmarkRow
    ? (powerMap?.get(benchmarkRow.clubId)?.rank ?? targetPos)
    : targetPos;
  const benchmarkBasePpg = expectedPpgFromPowerRank(benchmarkPowerRank);
  const benchmarkActualPpg = benchmarkPts / Math.max(1, played);
  const benchmarkProjectedPpg = Math.max(
    0.65,
    Math.min(2.35, benchmarkBasePpg * (1 - seasonWeight) + benchmarkActualPpg * seasonWeight)
  );

  const clubProjectedFinal = clubPts + remainingRounds * clubProjectedPpg;
  const benchmarkProjectedFinal = benchmarkPts + remainingRounds * benchmarkProjectedPpg;

  // Tie-break edge from goal difference + immediate pulse from latest result
  const sgBonus = Math.max(-2.2, Math.min(2.2, (clubSg - benchmarkSg) * 0.09));
  const outcomePulse = matchOutcome === 'V' ? 1.15 : matchOutcome === 'D' ? -1.15 : 0;
  const projectedMargin = clubProjectedFinal - benchmarkProjectedFinal + sgBonus + outcomePulse;

  // Uncertainty scales naturally with sqrt(remainingRounds)
  const sigma = Math.max(2.4, Math.sqrt(remainingRounds) * 2.35);
  const z = (projectedMargin / sigma) * 1.65;
  const rawPct = Math.round(sigmoid(z) * 100);

  return {
    chancePct: Math.max(1, Math.min(99, rawPct)),
    mathematicallyClinched: false,
    mathematicallyEliminated: false,
  };
}

const CUP_STAGE_RANK: Record<CupGoalStage, number> = {
  grupos: 1,
  oitavas: 2,
  quartas: 3,
  semifinal: 4,
  final: 5,
  campeao: 6,
};

/**
 * Computes the real live probability (0–100%) of a club reaching its target stage
 * in Libertadores, Sul-Americana, or Copa do Brasil based on live group standings,
 * knockout bracket survival, aggregate score, and squad OVR.
 */
export function computeCupGoalRealChancePct(params: {
  club: Club;
  competitionId: CompetitionId;
  targetStage: CupGoalStage;
  activeCups?: SeasonCupsState | null;
  clubXiAvg?: number;
}): { chancePct: number; completed: boolean; eliminated: boolean } {
  const { club, competitionId, targetStage, activeCups, clubXiAvg } = params;
  const targetNum = CUP_STAGE_RANK[targetStage];
  const clubOvr = clubXiAvg ?? club.reputacao ?? 76;

  if (!activeCups) {
    // Before cup draw loads, estimate from squad OVR vs target depth
    const perRound = Math.max(0.42, Math.min(0.74, 0.52 + (clubOvr - 76) * 0.024));
    const steps = Math.max(1, targetNum);
    return {
      chancePct: Math.max(12, Math.min(88, Math.round(Math.pow(perRound, steps * 0.72) * 100))),
      completed: false,
      eliminated: false,
    };
  }

  const tourney =
    competitionId === 'libertadores'
      ? activeCups.libertadores
      : competitionId === 'sul_americana'
        ? activeCups.sulAmericana
        : activeCups.copaDoBrasil;

  if (!tourney.participants.some((p) => p.id === club.id)) {
    return { chancePct: 0, completed: false, eliminated: true };
  }

  if (tourney.campeaoClubId === club.id) {
    return { chancePct: 100, completed: true, eliminated: false };
  }

  const stageFromKnockout = (stage: string): number => {
    if (stage === 'final') return 5;
    if (stage === 'semifinal') return 4;
    if (stage === 'quartas') return 3;
    if (stage === 'oitavas') return 2;
    return 1;
  };

  let highestStage = 0;
  let eliminated = false;
  let activeTie: (typeof tourney.knockoutTies)[number] | undefined;

  // Check knockout ties
  const allClubTies = [
    ...(tourney.preStageTies ?? []),
    ...tourney.knockoutTies,
  ].filter((t) => t.homeClubId === club.id || t.awayClubId === club.id);

  for (const tie of allClubTies) {
    const stNum = tie.stage === 'pre_libertadores' || tie.stage === 'terceira_fase' ? 0 : stageFromKnockout(tie.stage);
    if (stNum > highestStage) highestStage = stNum;
    if (tie.winnerClubId) {
      if (tie.winnerClubId !== club.id) {
        eliminated = true;
      } else {
        // Won this tie -> already guaranteed the next stage!
        const nextStage = stNum === 0 ? (competitionId === 'copa_do_brasil' ? 2 : 1) : stNum + 1;
        if (nextStage > highestStage) highestStage = nextStage;
      }
    } else {
      activeTie = tie;
    }
  }

  // Check group stage participation & survival
  let inGroup = false;
  let groupAdvChance = 0.55;
  if (tourney.groups && tourney.groups.length > 0) {
    for (const g of tourney.groups) {
      const gIdx = g.standings.findIndex((r) => r.clubId === club.id);
      if (gIdx !== -1) {
        inGroup = true;
        if (highestStage < 1) highestStage = 1;
        const myRow = g.standings[gIdx];
        const remainingGroupGames = Math.max(0, 6 - myRow.jogos);

        if (remainingGroupGames === 0) {
          if (competitionId === 'libertadores') {
            if (gIdx <= 1) {
              highestStage = Math.max(highestStage, 2);
            } else {
              eliminated = true;
            }
          } else {
            // Sul-Americana: 1st goes directly to Oitavas, 2nd goes to Playoffs
            if (gIdx === 0) {
              highestStage = Math.max(highestStage, 2);
            } else if (gIdx > 1) {
              eliminated = true;
            } else {
              groupAdvChance = 0.58;
            }
          }
        } else {
          // Live group chance based on points vs 2nd/3rd cutoff & remaining matches
          const cutoffIdx = competitionId === 'libertadores' ? (gIdx <= 1 ? 2 : 1) : (gIdx === 0 ? 1 : 0);
          const rivalRow = g.standings[cutoffIdx];
          const ptsGap = myRow.pontos - (rivalRow?.pontos ?? 0);
          const maxPossible = myRow.pontos + remainingGroupGames * 3;
          if (gIdx > cutoffIdx && rivalRow && maxPossible < rivalRow.pontos) {
            eliminated = true;
          } else {
            const ovrBonus = (clubOvr - 75) * 0.14;
            const sigma = Math.max(1.8, Math.sqrt(remainingGroupGames) * 2.1);
            groupAdvChance = Math.max(
              0.08,
              Math.min(0.95, sigmoid(((ptsGap + ovrBonus) / sigma) * 1.5))
            );
          }
        }
        break;
      }
    }
  }

  if (highestStage >= targetNum) {
    return { chancePct: 100, completed: true, eliminated: false };
  }

  if (eliminated) {
    return { chancePct: 0, completed: false, eliminated: true };
  }

  // Compute remaining step-by-step survival odds from current stage to target stage
  const avgFieldOvr =
    tourney.participants.length > 0
      ? tourney.participants.reduce((s, p) => s + p.overall, 0) / tourney.participants.length
      : 75;
  const baseTieWinProb = Math.max(0.36, Math.min(0.76, 0.52 + (clubOvr - avgFieldOvr) * 0.025));

  let prob = 1;
  let currentStage = highestStage;

  // If currently in an unfinished knockout tie, compute immediate tie odds including leg 1 score
  if (activeTie) {
    const oppId = activeTie.homeClubId === club.id ? activeTie.awayClubId : activeTie.homeClubId;
    const oppOvr = tourney.participants.find((p) => p.id === oppId)?.overall ?? avgFieldOvr;
    let tieProb = Math.max(0.3, Math.min(0.78, 0.5 + (clubOvr - oppOvr) * 0.026));
    if (activeTie.leg1HomeGoals !== undefined && activeTie.leg1AwayGoals !== undefined && !activeTie.isSingleLeg) {
      const clubIsLeg1Home = activeTie.homeClubId === club.id;
      const myLeg1 = clubIsLeg1Home ? activeTie.leg1HomeGoals : activeTie.leg1AwayGoals;
      const oppLeg1 = clubIsLeg1Home ? activeTie.leg1AwayGoals : activeTie.leg1HomeGoals;
      const legDiff = myLeg1 - oppLeg1;
      tieProb = Math.max(0.06, Math.min(0.94, sigmoid((legDiff * 1.15) + (clubOvr - oppOvr) * 0.08)));
    }
    prob *= tieProb;
    currentStage =
      activeTie.stage === 'pre_libertadores'
        ? 1
        : activeTie.stage === 'terceira_fase'
          ? 2
          : stageFromKnockout(activeTie.stage) + 1;
  } else if (inGroup && currentStage < 2) {
    prob *= groupAdvChance;
    currentStage = 2;
  }

  // Multiply by remaining knockout rounds needed to reach targetNum
  const extraRoundsNeeded = Math.max(0, targetNum - currentStage);
  if (extraRoundsNeeded > 0) {
    prob *= Math.pow(baseTieWinProb, extraRoundsNeeded);
  }

  return {
    chancePct: Math.max(2, Math.min(97, Math.round(prob * 100))),
    completed: false,
    eliminated: false,
  };
}

/**
 * Synchronizes a club's board confidence and season objectives with the live Brasileirão table,
 * real statistical probabilities, active cups, match outcome, points pace, recent form, and finances.
 */
export function evaluateClubBoardState(
  club: Club,
  standings: StandingRow[],
  roundNumber: number,
  matchOutcome?: 'V' | 'E' | 'D',
  context?: BoardEvaluationContext
): BoardEvaluationResult {
  const idx = standings.findIndex((r) => r.clubId === club.id);
  const rank = idx >= 0 ? idx + 1 : 10;
  const row = idx >= 0 ? standings[idx] : undefined;
  const seasonCompleted = roundNumber >= 38;

  const powerMap =
    context?.allClubs && context?.allPlayers && context.allClubs.length > 0
      ? computeClubSquadPowerMap(context.allClubs, context.allPlayers)
      : undefined;
  const clubXiAvg = powerMap?.get(club.id)?.xiAvg;

  const objetivos: BoardObjective[] = club.objetivos.map((obj) => {
    if (obj.metaPosicao !== undefined) {
      const evalChance = computeLeagueGoalRealChancePct({
        club,
        targetPos: obj.metaPosicao,
        standings,
        roundNumber,
        matchOutcome,
        powerMap,
      });
      return {
        ...obj,
        progresso: evalChance.chancePct,
        concluido: seasonCompleted ? rank <= obj.metaPosicao : evalChance.mathematicallyClinched,
      };
    }

    if (obj.metaCompeticao && obj.metaFaseAlvo) {
      const cupEval = computeCupGoalRealChancePct({
        club,
        competitionId: obj.metaCompeticao,
        targetStage: obj.metaFaseAlvo,
        activeCups: context?.activeCups,
        clubXiAvg,
      });
      return {
        ...obj,
        progresso: cupEval.chancePct,
        concluido: cupEval.completed,
      };
    }

    if (obj.metaPontos !== undefined) {
      const pts = row?.pontos ?? 0;
      const remaining = Math.max(0, 38 - roundNumber);
      if (pts >= obj.metaPontos) {
        return { ...obj, progresso: 100, concluido: true };
      }
      if (pts + remaining * 3 < obj.metaPontos) {
        return { ...obj, progresso: 0, concluido: false };
      }
      const neededPpg = (obj.metaPontos - pts) / Math.max(1, remaining);
      const estPpg = expectedPpgFromPowerRank(powerMap?.get(club.id)?.rank ?? 10);
      const prog = Math.max(1, Math.min(99, Math.round(sigmoid((estPpg - neededPpg) * 2.8) * 100)));
      return {
        ...obj,
        progresso: prog,
        concluido: false,
      };
    }

    if (obj.metaSaldo !== undefined) {
      const margin = club.caixa - obj.metaSaldo;
      let prog: number;
      if (margin >= 40_000_000) prog = 99;
      else if (margin >= 15_000_000) prog = 94;
      else if (margin >= 0) prog = Math.round(74 + (margin / 15_000_000) * 18);
      else prog = Math.max(5, Math.round(58 + (margin / 45_000_000) * 50));
      if (seasonCompleted) prog = margin >= 0 ? 100 : 0;
      return {
        ...obj,
        progresso: prog,
        concluido: seasonCompleted ? margin >= 0 : false,
      };
    }

    return obj;
  });

  if (roundNumber === 0) {
    return {
      objetivos,
      confiancaDiretoria: club.confiancaDiretoria,
      deltaConfianca: 0,
      rank,
      allGoalsOnTrack: true,
    };
  }

  const primaryTarget = objetivos.find((o) => o.metaPosicao !== undefined)?.metaPosicao ?? 10;
  const posDiff = primaryTarget - rank;

  // 1. Standing relative to target expectation
  let delta = 0;
  if (posDiff >= 3) delta += 3;
  else if (posDiff >= 0) delta += 1;
  else if (posDiff >= -2) delta -= 1;
  else if (posDiff >= -5) delta -= 3;
  else delta -= 5;

  // 2. Latest match outcome pulse
  if (matchOutcome === 'V') delta += 2;
  else if (matchOutcome === 'D') delta -= 2;

  // 3. Streak momentum (3+ wins or 3+ losses in recent form)
  const form = matchOutcome
    ? [...club.formaRecente, matchOutcome].slice(-5)
    : club.formaRecente.slice(-5);
  const recentWins = form.slice(-3).filter((r) => r === 'V').length;
  const recentLosses = form.slice(-3).filter((r) => r === 'D').length;
  if (recentWins === 3) delta += 2;
  if (recentLosses === 3) delta -= 2;

  // 4. Financial discipline impact
  if (club.caixa < 0) delta -= 2;

  const clampedDelta = Math.max(-7, Math.min(6, delta));
  const nextConf = Math.max(12, Math.min(100, club.confiancaDiretoria + clampedDelta));

  const allGoalsOnTrack = objetivos.every((o) => {
    if (o.metaPosicao !== undefined) return rank <= o.metaPosicao;
    if (o.metaCompeticao) return o.concluido || o.progresso >= 45;
    if (o.metaSaldo !== undefined) return club.caixa >= o.metaSaldo;
    if (o.metaPontos !== undefined) return (row?.pontos ?? 0) >= o.metaPontos;
    return o.progresso >= 55;
  });

  return {
    objetivos,
    confiancaDiretoria: nextConf,
    deltaConfianca: nextConf - club.confiancaDiretoria,
    rank,
    allGoalsOnTrack,
  };
}

export interface EndOfSeasonBonusEvaluation {
  goalsMet: boolean;
  bonusAmount: number;
  finalRank: number;
  metObjectivesCount: number;
  totalObjectivesCount: number;
}

/**
 * Checks whether the club completed its board goals at the end of Round 38,
 * and returns the table-position cash bonus (R$ 70M for 1st, degrading smoothly to 20th).
 */
export function computeEndOfSeasonGoalBonus(
  club: Club,
  finalRank: number
): EndOfSeasonBonusEvaluation {
  const total = club.objetivos.length;
  let met = 0;

  for (const obj of club.objetivos) {
    if (obj.metaPosicao !== undefined) {
      if (finalRank <= obj.metaPosicao) met += 1;
    } else if (obj.metaSaldo !== undefined) {
      if (club.caixa >= obj.metaSaldo) met += 1;
    } else if (obj.concluido || obj.progresso >= 100) {
      met += 1;
    }
  }

  const goalsMet = total === 0 ? finalRank <= 12 : met === total;
  return {
    goalsMet,
    bonusAmount: goalsMet ? getSeasonGoalBonusAmount(finalRank) : 0,
    finalRank,
    metObjectivesCount: met,
    totalObjectivesCount: total,
  };
}

/**
 * Computes next-season (Season 2+) competition spots earned from the previous season's Brasileirão Série A table:
 * - CONMEBOL Libertadores: 1º–4º (Fase de Grupos), 5º–6º (Pré-Libertadores)
 * - Copa Sul-Americana: 7º–12º (Fase de Grupos)
 * - Copa do Brasil: Direct entry into the round right before Round of 16 (3ª Fase · Pré-Oitavas) for ALL Série A clubs.
 */
export function computeNextSeasonQualifications(
  finalRank: number,
  nextSeasonYear: number,
  isSerieAClub = true
): SeasonCompetitionQualification[] {
  const list: SeasonCompetitionQualification[] = [];

  if (finalRank >= 1 && finalRank <= 4) {
    list.push({
      competicao: 'libertadores',
      nome: 'CONMEBOL Libertadores',
      fase: 'Fase de Grupos',
      temporada: nextSeasonYear,
      logoUrl: '/assets/libertadores-logo.png',
      criterio: `G4 do Brasileirão (${finalRank}º lugar)`,
    });
  } else if (finalRank >= 5 && finalRank <= 6) {
    list.push({
      competicao: 'libertadores',
      nome: 'CONMEBOL Libertadores',
      fase: 'Pré-Libertadores',
      temporada: nextSeasonYear,
      logoUrl: '/assets/libertadores-logo.png',
      criterio: `G6 do Brasileirão (${finalRank}º lugar)`,
    });
  } else if (finalRank >= 7 && finalRank <= 12) {
    list.push({
      competicao: 'sul_americana',
      nome: 'Copa Sul-Americana',
      fase: 'Fase de Grupos',
      temporada: nextSeasonYear,
      logoUrl: '/assets/sul-americana-logo.png',
      criterio: `Zona Sul-Americana (${finalRank}º lugar)`,
    });
  }

  if (isSerieAClub) {
    list.push({
      competicao: 'copa_do_brasil',
      nome: 'Copa do Brasil',
      fase: '3ª Fase (Pré-Oitavas)',
      temporada: nextSeasonYear,
      logoUrl: '/assets/copa-do-brasil-logo.png',
      criterio: 'Vaga direta para todos os clubes da Série A',
    });
  }

  return list;
}

const CLUB_FORMAL_SHORT_NAMES: Readonly<Record<string, string>> = {
  flamengo: 'CF FLAMENGO',
  palmeiras: 'SE PALMEIRAS',
  botafogo: 'BFR BOTAFOGO',
  'atletico-mg': 'CA MINEIRO',
  'sao-paulo': 'SPFC SÃO PAULO',
  internacional: 'SC INTERNACIONAL',
  corinthians: 'SC CORINTHIANS',
  cruzeiro: 'CRUZEIRO EC',
  bahia: 'EC BAHIA',
  chapecoense: 'ACF CHAPECOENSE',
  fluminense: 'FFC FLUMINENSE',
  gremio: 'FBPA GRÊMIO',
  vasco: 'CR VASCO DA GAMA',
  santos: 'SANTOS FC',
  'rb-bragantino': 'RB BRAGANTINO',
  'athletico-pr': 'CA PARANAENSE',
  vitoria: 'EC VITÓRIA',
  remo: 'CLUBE DO REMO',
  coritiba: 'CORITIBA FBC',
  mirassol: 'MIRASSOL FC',
  fortaleza: 'FORTALEZA EC',
  ceara: 'CEARÁ SC',
  'sport-recife': 'SC RECIFE',
  goias: 'GOIÁS EC',
  'america-mg': 'AMÉRICA FC',
  juventude: 'EC JUVENTUDE',
  criciuma: 'CRICIÚMA EC',
  avai: 'AVAÍ FC',
};

/**
 * Formats a club name in the concise, prominent prefix + club name style requested by the user:
 * e.g. Flamengo -> "CF FLAMENGO", Palmeiras -> "SE PALMEIRAS", Vasco -> "CR VASCO DA GAMA", etc.
 */
export function formatClubFormalShortName(club: Pick<Club, 'id' | 'slug' | 'nome' | 'nomeCurto'>): string {
  const byId = CLUB_FORMAL_SHORT_NAMES[club.id] ?? CLUB_FORMAL_SHORT_NAMES[club.slug];
  if (byId) return byId;

  const full = club.nome.trim();
  const shortUpper = club.nomeCurto.trim().toUpperCase();
  if (/clube de regatas/i.test(full)) return `CR ${shortUpper}`;
  if (/sociedade esportiva/i.test(full)) return `SE ${shortUpper}`;
  if (/esporte clube/i.test(full)) return `EC ${shortUpper}`;
  if (/sport club/i.test(full)) return `SC ${shortUpper}`;
  if (/futebol clube|foot[- ]?ball club/i.test(full)) return `${shortUpper} FC`;
  if (/clube atl[eé]tico|club athletico/i.test(full)) return `CA ${shortUpper}`;
  return shortUpper;
}

export interface SquadRealisticProjection {
  projectedRank: number;
  faixaTitulo: string;
  faixaSubtitulo: string;
  vagaProjetadaProximaTemporada: string;
  destaqueTone: 'emerald' | 'amber' | 'sky' | 'indigo' | 'rose' | 'neutral';
}

/**
 * Computes a club's realistic Brasileirão Série A projection grounded in its actual squad strength
 * (11 starters OVER + squad depth + club reputation), or blends with live table standing once matches are played.
 */
export function computeSquadRealisticProjection(
  club: Club,
  allClubs: Club[],
  allPlayers: Array<{ id: string; clubeId: string | null; overall: number; posicao: string; posicoesSecundarias?: Position[] }>,
  standings: StandingRow[],
  rodadaAtual: number
): SquadRealisticProjection {
  // Rank all 20 clubs by actual squad strength (starters OVER weighted 75% + squad average 15% + reputation 10%)
  const powerScores = allClubs.map((c) => {
    const cPlayers = allPlayers.filter((p) => p.clubeId === c.id);
    const byId = new Map(cPlayers.map((p) => [p.id, p]));
    const matchedXi = c.tatica.titulares
      .map((id) => byId.get(id))
      .filter((p): p is { id: string; clubeId: string | null; overall: number; posicao: string; posicoesSecundarias?: Position[] } => Boolean(p));
    let xiAvg: number;
    if (matchedXi.length >= 11) {
      xiAvg = computeLineupEffectiveOverallFloat(matchedXi.slice(0, 11), c.tatica.formacao);
    } else {
      const fallback = [...cPlayers].sort((a, b) => b.overall - a.overall).slice(0, 11);
      xiAvg = fallback.length > 0 ? fallback.reduce((s, p) => s + p.overall, 0) / fallback.length : 70;
    }
    const sqAvg = cPlayers.length > 0 ? cPlayers.reduce((s, p) => s + p.overall, 0) / cPlayers.length : 70;
    const score = xiAvg * 0.75 + sqAvg * 0.15 + (c.reputacao || 75) * 0.1;
    return { clubId: c.id, score };
  });

  powerScores.sort((a, b) => b.score - a.score || a.clubId.localeCompare(b.clubId));
  const powerIdx = powerScores.findIndex((p) => p.clubId === club.id);
  const squadRank = powerIdx >= 0 ? powerIdx + 1 : 10;

  const tableIdx = standings.findIndex((s) => s.clubId === club.id);
  const tableRank = tableIdx >= 0 ? tableIdx + 1 : squadRank;

  // Before matches start (rodadaAtual === 0), projection is 100% determined by squad reality.
  // As the season progresses (1..37), blend squad reality with live table standing; at Round 38, final table rank rules 100%.
  let projectedRank = squadRank;
  if (rodadaAtual >= 38) {
    projectedRank = tableRank;
  } else if (rodadaAtual > 0) {
    const tableWeight = Math.min(1, rodadaAtual / 19);
    projectedRank = Math.max(1, Math.min(20, Math.round(squadRank * (1 - tableWeight) + tableRank * tableWeight)));
  }

  if (projectedRank <= 4) {
    return {
      projectedRank,
      faixaTitulo: `Briga pelo Título / G4 (${projectedRank}º projetado pelo elenco)`,
      faixaSubtitulo: 'Elenco de elite projetado nas cabeças da Série A',
      vagaProjetadaProximaTemporada: 'CONMEBOL Libertadores (Fase de Grupos) + Copa do Brasil (3ª Fase · Pré-Oitavas)',
      destaqueTone: 'emerald',
    };
  }
  if (projectedRank <= 6) {
    return {
      projectedRank,
      faixaTitulo: `Disputa por G6 (${projectedRank}º projetado pelo elenco)`,
      faixaSubtitulo: 'Força de elenco para brigar na parte alta da tabela',
      vagaProjetadaProximaTemporada: 'CONMEBOL Libertadores (Pré-Libertadores) + Copa do Brasil (3ª Fase · Pré-Oitavas)',
      destaqueTone: 'amber',
    };
  }
  if (projectedRank <= 12) {
    return {
      projectedRank,
      faixaTitulo: `Faixa Sul-Americana (${projectedRank}º projetado pelo elenco)`,
      faixaSubtitulo: 'Elenco competitivo para meio de tabela e vaga continental',
      vagaProjetadaProximaTemporada: 'Copa Sul-Americana (Fase de Grupos) + Copa do Brasil (3ª Fase · Pré-Oitavas)',
      destaqueTone: 'sky',
    };
  }
  if (projectedRank <= 16) {
    return {
      projectedRank,
      faixaTitulo: `Permanência na Série A (${projectedRank}º projetado pelo elenco)`,
      faixaSubtitulo: 'Elenco focado em manutenção na elite nacional',
      vagaProjetadaProximaTemporada: 'Copa do Brasil (3ª Fase · Pré-Oitavas)',
      destaqueTone: 'neutral',
    };
  }
  return {
    projectedRank,
    faixaTitulo: `Alerta contra o Z4 (${projectedRank}º projetado pelo elenco)`,
    faixaSubtitulo: 'Elenco exige reforços e regularidade para evitar rebaixamento',
    vagaProjetadaProximaTemporada: 'Luta por permanência na Série A e vaga na Copa do Brasil',
    destaqueTone: 'rose',
  };
}

export interface CompetitionPlacementItem {
  id: 'brasileirao' | 'libertadores' | 'sul_americana' | 'copa_do_brasil';
  nome: string;
  logoUrl: string;
  statusAtual: string;
  colocacaoOuFase: string;
  projecaoRealista: string;
  detalhe: string;
  destaqueTone: 'emerald' | 'amber' | 'sky' | 'indigo' | 'rose' | 'neutral';
}

export interface ClubInspectionSnapshot {
  clubId: string;
  clubName: string;
  clubFormalShortName: string;
  overallTitulares: number;
  overallElenco: number;
  ataqueOvr: number;
  meioOvr: number;
  defesaOvr: number;
  posicaoBrasileirao: number;
  posicaoProjetadaElenco: number;
  projecaoBrasileiraoLabel: string;
  vagaProjetadaProximaTemporada: string;
  pontosBrasileirao: number;
  jogosBrasileirao: number;
  aproveitamentoBrasileirao: number;
  colocacoesCompeticoes: CompetitionPlacementItem[];
}

/**
 * Computes a complete, deterministic inspection snapshot for any club clicked in the Brasileirão table:
 * - Prominent formal short name (e.g., "CF FLAMENGO", "SE PALMEIRAS")
 * - Current Team Overall (Starting XI + Full Squad + Attack/Midfield/Defense ratings)
 * - Realistic squad projection grounded in actual roster strength
 * - Current placements across active competitions:
 *   * In Season 1 (2026), ONLY Brasileirão Série A is disputed and projected.
 *   * Once a season ends (or in Season 2+), placements and projections follow the previous season's final table position.
 */
export function getClubInspectionSnapshot(
  club: Club,
  clubPlayers: Array<{ id: string; overall: number; posicao: string; posicoesSecundarias?: Position[] }>,
  standings: StandingRow[],
  temporadaAtual: number,
  rodadaAtual: number,
  allClubs?: Club[],
  allPlayers?: Array<{ id: string; clubeId: string | null; overall: number; posicao: string; posicoesSecundarias?: Position[] }>,
  activeCups?: SeasonCupsState | null
): ClubInspectionSnapshot {
  const byId = new Map(clubPlayers.map((p) => [p.id, p]));
  const matchedStarters = club.tatica.titulares
    .map((id) => byId.get(id))
    .filter((p): p is { id: string; overall: number; posicao: string; posicoesSecundarias?: Position[] } => Boolean(p));

  const hasCompleteLineup = matchedStarters.length >= 11;
  const starters = hasCompleteLineup
    ? matchedStarters.slice(0, 11)
    : [...clubPlayers].sort((a, b) => b.overall - a.overall).slice(0, 11);

  const avg = (arr: Array<{ overall: number }>) =>
    arr.length > 0 ? Math.round(arr.reduce((s, p) => s + p.overall, 0) / arr.length) : 70;

  const overallTitulares = hasCompleteLineup
    ? computeLineupEffectiveOverall(starters, club.tatica.formacao)
    : avg(starters);
  const overallElenco = avg(clubPlayers);

  const slots = (FORMATIONS[club.tatica.formacao] ?? FORMATIONS['4-3-3']).slots;
  const effectiveEntries = starters.map((p, idx) => {
    const slot = slots[idx] ?? slots[slots.length - 1];
    const eff = hasCompleteLineup
      ? getEffectiveOverallInSlot(p, slot.position).effective
      : p.overall;
    return { overall: eff, group: hasCompleteLineup ? slot.group : p.posicao };
  });

  const atkList = effectiveEntries.filter((e) =>
    hasCompleteLineup ? e.group === 'ATA' : ['ATA', 'PE', 'PD'].includes(e.group)
  );
  const midList = effectiveEntries.filter((e) =>
    hasCompleteLineup ? e.group === 'MEI' : ['MEI', 'MC', 'VOL'].includes(e.group)
  );
  const defList = effectiveEntries.filter((e) =>
    hasCompleteLineup ? e.group === 'DEF' || e.group === 'GOL' : ['GOL', 'ZAG', 'LD', 'LE'].includes(e.group)
  );

  const ataqueOvr = atkList.length > 0 ? avg(atkList) : overallTitulares;
  const meioOvr = midList.length > 0 ? avg(midList) : overallTitulares;
  const defesaOvr = defList.length > 0 ? avg(defList) : overallTitulares;

  const rankIdx = standings.findIndex((s) => s.clubId === club.id);
  const rank = rankIdx >= 0 ? rankIdx + 1 : 10;
  const row = rankIdx >= 0 ? standings[rankIdx] : undefined;
  const pontos = row?.pontos ?? 0;
  const jogos = row?.jogos ?? 0;
  const aproveitamento = row?.aproveitamento ?? 0;

  const clubsPool = allClubs && allClubs.length > 0 ? allClubs : [club];
  const playersPool =
    allPlayers && allPlayers.length > 0
      ? allPlayers
      : clubPlayers.map((p) => ({ ...p, clubeId: club.id }));

  const realisticProj = computeSquadRealisticProjection(
    club,
    clubsPool,
    playersPool,
    standings,
    rodadaAtual
  );

  const effectiveRankForDisplay = rodadaAtual === 0 ? realisticProj.projectedRank : rank;

  const isFirstSeason = temporadaAtual === 2026;
  const activeQuals = club.classificacoesProximaTemporada ?? [];

  const colocacoesCompeticoes: CompetitionPlacementItem[] = [
    {
      id: 'brasileirao',
      nome: `Brasileirão Série A ${temporadaAtual}`,
      logoUrl: '/assets/brasileirao-2026-logo.png',
      statusAtual:
        rodadaAtual >= 38
          ? `Temporada ${temporadaAtual} Encerrada`
          : rodadaAtual === 0
            ? `Temporada ${temporadaAtual} · Pré-Temporada`
            : `Em disputa · Rodada ${rodadaAtual}/38`,
      colocacaoOuFase:
        rodadaAtual === 0
          ? `Projeção do Elenco: ${realisticProj.projectedRank}º lugar (OVR ${overallTitulares})`
          : `${rank}º Colocado (${pontos} pts · ${jogos}J · ${aproveitamento}% aprov.)`,
      projecaoRealista: realisticProj.faixaTitulo,
      detalhe:
        rodadaAtual >= 38
          ? `Posição final definiu as vagas para a Temporada ${temporadaAtual + 1}: ${realisticProj.vagaProjetadaProximaTemporada}`
          : `Projeção para ${temporadaAtual + 1} pela força/posição na Série A: ${realisticProj.vagaProjetadaProximaTemporada}`,
      destaqueTone: realisticProj.destaqueTone,
    },
  ];

  // In Season 1 (2026), ONLY Brasileirão Série A exists, so we only show Brasileirão projection.
  // From Season 2+ (or once qualifications from the previous season's final table exist), show the qualified competitions!
  if (!isFirstSeason && activeQuals.length > 0) {
    for (const q of activeQuals) {
      const logo =
        q.competicao === 'libertadores'
          ? '/assets/libertadores-logo.png'
          : q.competicao === 'copa_do_brasil'
            ? '/assets/copa-do-brasil-logo.png'
            : '/assets/sul-americana-logo.png';
      const tone: CompetitionPlacementItem['destaqueTone'] =
        q.competicao === 'libertadores'
          ? 'amber'
          : q.competicao === 'copa_do_brasil'
            ? 'sky'
            : 'indigo';

      const liveTourney =
        activeCups && activeCups.temporada === temporadaAtual
          ? q.competicao === 'libertadores'
            ? activeCups.libertadores
            : q.competicao === 'copa_do_brasil'
              ? activeCups.copaDoBrasil
              : activeCups.sulAmericana
          : null;

      const liveSummary = liveTourney ? getClubLiveTournamentSummary(liveTourney, club.id) : null;

      colocacoesCompeticoes.push({
        id: q.competicao,
        nome: `${q.nome} ${temporadaAtual}`,
        logoUrl: logo,
        statusAtual: `Classificado via Brasileirão ${temporadaAtual - 1}`,
        colocacaoOuFase: liveSummary?.isParticipating
          ? liveSummary.faseOuColocacao
          : `${q.fase} · Em disputa na Temporada ${temporadaAtual}`,
        projecaoRealista:
          overallTitulares >= 80
            ? 'Elenco cotado entre os favoritos ao título'
            : overallTitulares >= 76
              ? 'Elenco competitivo para avançar no mata-mata'
              : 'Busca surpreender e avançar de fase',
        detalhe: liveSummary?.isParticipating ? `${liveSummary.detalhe} · ${q.criterio}` : q.criterio,
        destaqueTone: tone,
      });
    }

    // If the club started in Libertadores and finished 3rd in its group, also show its active Sul-Americana Playoff / Oitavas placement
    const transferredToSula =
      activeCups &&
      activeCups.temporada === temporadaAtual &&
      activeCups.sulAmericana.participants.some((p) => p.id === club.id && p.veioDaLibertadores);

    if (transferredToSula && activeCups && !colocacoesCompeticoes.some((c) => c.id === 'sul_americana')) {
      const sulaLive = getClubLiveTournamentSummary(activeCups.sulAmericana, club.id);
      if (sulaLive.isParticipating) {
        colocacoesCompeticoes.push({
          id: 'sul_americana',
          nome: `Copa Sul-Americana ${temporadaAtual}`,
          logoUrl: '/assets/sul-americana-logo.png',
          statusAtual: 'Transferido via 3º Lugar na Fase de Grupos da Libertadores (Regra CONMEBOL)',
          colocacaoOuFase: sulaLive.faseOuColocacao,
          projecaoRealista: 'Disputa os Playoffs contra 2º colocado da Sula por vaga nas Oitavas de Final',
          detalhe: sulaLive.detalhe,
          destaqueTone: 'indigo',
        });
      }
    }
  }

  return {
    clubId: club.id,
    clubName: club.nomeCurto,
    clubFormalShortName: formatClubFormalShortName(club),
    overallTitulares,
    overallElenco,
    ataqueOvr,
    meioOvr,
    defesaOvr,
    posicaoBrasileirao: effectiveRankForDisplay,
    posicaoProjetadaElenco: realisticProj.projectedRank,
    projecaoBrasileiraoLabel: realisticProj.faixaTitulo,
    vagaProjetadaProximaTemporada: realisticProj.vagaProjetadaProximaTemporada,
    pontosBrasileirao: pontos,
    jogosBrasileirao: jogos,
    aproveitamentoBrasileirao: aproveitamento,
    colocacoesCompeticoes,
  };
}

export interface FreshObjectivesContext {
  allClubs?: Club[];
  allPlayers?: Array<{ id: string; clubeId: string | null; overall: number; posicao: string }>;
  qualifications?: SeasonCompetitionQualification[];
  activeCups?: SeasonCupsState | null;
  temporada?: number;
}

function buildCompetitionObjectiveForClub(params: {
  club: Club;
  xiAvg: number;
  prevFinalRank?: number;
  qualifications?: SeasonCompetitionQualification[];
  activeCups?: SeasonCupsState | null;
}): BoardObjective | null {
  const { club, xiAvg, prevFinalRank, qualifications, activeCups } = params;

  const hasLib =
    Boolean(activeCups?.libertadores.participants.some((p) => p.id === club.id)) ||
    Boolean(qualifications?.some((q) => q.competicao === 'libertadores'));
  const hasSula =
    !hasLib &&
    (Boolean(activeCups?.sulAmericana.participants.some((p) => p.id === club.id)) ||
      Boolean(qualifications?.some((q) => q.competicao === 'sul_americana')));
  const hasCdb =
    Boolean(activeCups?.copaDoBrasil.participants.some((p) => p.id === club.id)) ||
    Boolean(qualifications?.some((q) => q.competicao === 'copa_do_brasil'));

  const strongMomentum = prevFinalRank !== undefined && prevFinalRank <= 3;

  if (hasLib) {
    const targetStage: CupGoalStage =
      xiAvg >= 81 || (xiAvg >= 79 && strongMomentum)
        ? 'quartas'
        : 'oitavas';
    return {
      id: `${club.id}_obj_lib`,
      titulo:
        targetStage === 'quartas'
          ? 'Chegar às Quartas da Libertadores'
          : 'Avançar às Oitavas da Libertadores',
      descricao:
        targetStage === 'quartas'
          ? 'Confirmar a força do elenco avançando até as Quartas de Final da CONMEBOL Libertadores.'
          : 'Passar da Fase de Grupos e disputar o mata-mata das Oitavas da Libertadores.',
      metaCompeticao: 'libertadores',
      metaFaseAlvo: targetStage,
      progresso: 50,
      concluido: false,
    };
  }

  if (hasSula) {
    const targetStage: CupGoalStage = xiAvg >= 77 || strongMomentum ? 'quartas' : 'oitavas';
    return {
      id: `${club.id}_obj_sula`,
      titulo:
        targetStage === 'quartas'
          ? 'Chegar às Quartas da Sul-Americana'
          : 'Avançar às Oitavas da Sul-Americana',
      descricao:
        targetStage === 'quartas'
          ? 'Impor a força do elenco e alcançar as Quartas de Final da Copa Sul-Americana.'
          : 'Superar a fase inicial e chegar às Oitavas da Copa Sul-Americana.',
      metaCompeticao: 'sul_americana',
      metaFaseAlvo: targetStage,
      progresso: 50,
      concluido: false,
    };
  }

  if (hasCdb) {
    const targetStage: CupGoalStage = xiAvg >= 78 ? 'quartas' : 'oitavas';
    return {
      id: `${club.id}_obj_cdb`,
      titulo:
        targetStage === 'quartas'
          ? 'Chegar às Quartas da Copa do Brasil'
          : 'Avançar às Oitavas da Copa do Brasil',
      descricao:
        targetStage === 'quartas'
          ? 'Avançar no mata-mata nacional até as Quartas de Final da Copa do Brasil.'
          : 'Superar a 3ª Fase e garantir presença nas Oitavas da Copa do Brasil.',
      metaCompeticao: 'copa_do_brasil',
      metaFaseAlvo: targetStage,
      progresso: 50,
      concluido: false,
    };
  }

  return null;
}

/**
 * Builds fresh objectives for a new season, adapting expectations to:
 * 1. Actual squad strength (starting XI + depth OVR vs the 20 Série A clubs)
 * 2. Previous season finish & momentum (`prevFinalRank`)
 * 3. Competitions the club will actually dispute this season (Libertadores, Sul-Americana, Copa do Brasil)
 */
export function buildFreshSeasonObjectives(
  club: Club,
  prevFinalRank?: number,
  context?: FreshObjectivesContext
): BoardObjective[] {
  const powerMap =
    context?.allClubs && context?.allPlayers && context.allClubs.length > 0
      ? computeClubSquadPowerMap(context.allClubs, context.allPlayers)
      : undefined;
  const clubPower = powerMap?.get(club.id);
  const squadRank =
    clubPower?.rank ??
    Math.max(1, Math.min(20, Math.round(21 - ((club.reputacao || 75) - 60) * 0.6)));
  const xiAvg = clubPower?.xiAvg ?? club.reputacao ?? 75;

  // Blend squad strength (60%) with previous season finish/momentum (40%)
  const blendedRank =
    prevFinalRank !== undefined
      ? squadRank * 0.6 + prevFinalRank * 0.4
      : squadRank;

  let targetPos: number;
  if (blendedRank <= 4.5) targetPos = 4;
  else if (blendedRank <= 7.2) targetPos = 6;
  else if (blendedRank <= 10.2) targetPos = 10;
  else if (blendedRank <= 12.8) targetPos = 12;
  else targetPos = 16;

  // Keep strong elite clubs ambitious if they just finished top 2
  if (prevFinalRank !== undefined && prevFinalRank <= 2) {
    targetPos = Math.min(targetPos, 4);
  }

  const title =
    targetPos <= 4
      ? blendedRank <= 2.3
        ? 'Brigar pelo Título / G4 (Libertadores)'
        : 'Garantir vaga no G4 (Libertadores)'
      : targetPos <= 6
        ? 'Classificar no G6 (Libertadores)'
        : targetPos <= 10
          ? `Terminar no Top ${targetPos} da Série A`
          : targetPos <= 12
            ? 'Garantir vaga na Sul-Americana (Top 12)'
            : 'Permanecer na Série A';

  const desc =
    targetPos <= 4
      ? 'Confirmar a força do elenco na ponta da tabela e assegurar vaga direta na Libertadores.'
      : targetPos <= 6
        ? 'Encerrar entre os 6 primeiros colocados do Brasileirão.'
        : targetPos <= 12
          ? `Fechar o campeonato até a ${targetPos}ª posição.`
          : 'Terminar fora do Z4 e consolidar o clube na elite nacional.';

  const initialLeagueChance = computeLeagueGoalRealChancePct({
    club,
    targetPos,
    standings: [],
    roundNumber: 0,
    powerMap,
  }).chancePct;

  const objectives: BoardObjective[] = [
    {
      id: `${club.id}_obj_pos`,
      titulo: title,
      descricao: desc,
      metaPosicao: targetPos,
      progresso: initialLeagueChance,
      concluido: false,
    },
  ];

  // Competition-specific objective tailored to what the club actually disputes this season
  const cupObj = buildCompetitionObjectiveForClub({
    club,
    xiAvg,
    prevFinalRank,
    qualifications: context?.qualifications ?? club.classificacoesProximaTemporada,
    activeCups: context?.activeCups,
  });

  if (cupObj && (context?.temporada === undefined || context.temporada >= 2027 || context?.activeCups)) {
    const cupChance = computeCupGoalRealChancePct({
      club,
      competitionId: cupObj.metaCompeticao!,
      targetStage: cupObj.metaFaseAlvo!,
      activeCups: context?.activeCups,
      clubXiAvg: xiAvg,
    });
    objectives.push({
      ...cupObj,
      progresso: cupChance.chancePct,
      concluido: cupChance.completed,
    });
  }

  objectives.push({
    id: `${club.id}_obj_fin`,
    titulo: 'Equilíbrio Financeiro',
    descricao: 'Encerrar a temporada com caixa positivo e folha controlada.',
    metaSaldo: 0,
    progresso: club.caixa >= 40_000_000 ? 96 : club.caixa >= 0 ? 84 : 35,
    concluido: false,
  });

  return objectives;
}

/**
 * Resolves and evaluates a club's live objectives in real time (used by Dashboard & Club screens),
 * ensuring even existing saved careers immediately display real probability % and active cup goals.
 */
export function resolveLiveClubObjectives(params: {
  club: Club;
  standings: StandingRow[];
  roundNumber: number;
  temporadaAtual: number;
  allClubs: Club[];
  allPlayers: Array<{ id: string; clubeId: string | null; overall: number; posicao: string }>;
  activeCups?: SeasonCupsState | null;
  prevFinalRank?: number;
}): BoardObjective[] {
  const { club, standings, roundNumber, temporadaAtual, allClubs, allPlayers, activeCups, prevFinalRank } = params;
  const powerMap = computeClubSquadPowerMap(allClubs, allPlayers);
  const xiAvg = powerMap.get(club.id)?.xiAvg ?? club.reputacao ?? 75;

  let baseObjectives = [...(club.objetivos ?? [])];

  // If Season 2+ (or active cups exist) and club doesn't have a cup objective yet, inject the relevant competition goal cleanly
  const hasCupGoal = baseObjectives.some((o) => o.metaCompeticao !== undefined);
  if (!hasCupGoal && (temporadaAtual >= 2027 || activeCups)) {
    const cupObj = buildCompetitionObjectiveForClub({
      club,
      xiAvg,
      prevFinalRank,
      qualifications: club.classificacoesProximaTemporada,
      activeCups,
    });
    if (cupObj) {
      // Insert cup objective right after the Brasileirão position objective and before Financial
      const finIdx = baseObjectives.findIndex((o) => o.metaSaldo !== undefined);
      if (finIdx >= 0) {
        baseObjectives.splice(finIdx, 0, cupObj);
      } else {
        baseObjectives.push(cupObj);
      }
    }
  }

  const evaluated = evaluateClubBoardState(
    { ...club, objetivos: baseObjectives },
    standings,
    roundNumber,
    undefined,
    { allClubs, allPlayers, activeCups }
  );

  return evaluated.objetivos;
}

