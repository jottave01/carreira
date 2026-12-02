import {
  AppNotification,
  CareerState,
  Club,
  ClubTrophy,
  Fixture,
  MatchResult,
  NewsItem,
  Player,
  PlayerAttributes,
  SeasonCupsState,
  SeasonHistoryRecord,
} from '../types/domain';
import { computeStandings, generateBrasileiraoSchedule } from './schedule';
import { createRng, hashString } from './rng';
import {
  generateAttributesForPosition,
  getSecondaryPositions,
  recalculatePlayerValue,
} from '../data/squadGenerator';
import { CLUBS_2026_SEEDS } from '../data/clubs2026';
import { SERIE_B_CLUBS } from '../data/serieBClubs';
import { autoPickLineup } from './formations';
import {
  computeAwayMatchLogisticsCost,
  computeHomeStadiumMaintenanceCost,
  computeMonthlyFacilitiesUpkeepCost,
  getMatchAwayTvQuota,
} from './matchEconomy';
import {
  buildFreshSeasonObjectives,
  computeEndOfSeasonGoalBonus,
  computeNextSeasonQualifications,
  evaluateClubBoardState,
} from './boardExpectations';
import {
  advanceSeasonCupsForRound,
  createSeasonCupsState,
} from './continentalCups';
import {
  buildMarketWindowSummaryNotification,
  buildNextMatchNotification,
  buildPostRoundClubNotifications,
  buildSeasonStartClubNotifications,
  mergeAndPruneNotifications,
  RoundPlayerIncident,
} from './notifications';
import {
  FINANCE_LEDGER_MAX_RECORDS,
  settleBrasileiraoPlacementPrizeForClub,
  settleCupPrizesAndTrophies,
} from './prizeEconomy';
import { formatBRL } from '../design/tokens';
import { computeNextIncomingOfferAtMs } from './transferNegotiation';

export function applyRoundResultsToCareer(
  state: CareerState,
  roundNumber: number,
  roundResults: Map<string, MatchResult>
): CareerState {
  const prevStandings = computeStandings(state.clubs, state.fixtures);
  const prevOrder: Record<string, number> = {};
  prevStandings.forEach((row, idx) => {
    prevOrder[row.clubId] = idx + 1;
  });

  const updatedFixtures: Fixture[] = state.fixtures.map((f) => {
    if (f.rodada !== roundNumber) return f;
    const res = roundResults.get(f.id);
    if (!res) return f;
    return { ...f, status: 'encerrado', result: res };
  });

  // Track player match events for stats, stamina, cards, injuries
  const playerDeltaMap = new Map<
    string,
    {
      played: boolean;
      goals: number;
      assists: number;
      yellows: number;
      reds: number;
      injured: boolean;
      rating?: number;
      staminaLoss: number;
    }
  >();

  const clubCashDelta = new Map<
    string,
    {
      gate: number;
      stadiumMaintenance: number;
      awayTv: number;
      awayLogistics: number;
      awayStadium?: string;
      awayOpponentName?: string;
      resultMorale: number;
      form: 'V' | 'E' | 'D';
    }
  >();

  for (const [, res] of roundResults) {
    const hOutcome: 'V' | 'E' | 'D' =
      res.homeGoals > res.awayGoals ? 'V' : res.homeGoals < res.awayGoals ? 'D' : 'E';
    const aOutcome: 'V' | 'E' | 'D' =
      res.awayGoals > res.homeGoals ? 'V' : res.awayGoals < res.homeGoals ? 'D' : 'E';
    const homeClubObj = state.clubs.find((c) => c.id === res.homeClubId);
    const awayClubObj = state.clubs.find((c) => c.id === res.awayClubId);
    const awayTvQuota = getMatchAwayTvQuota(res, homeClubObj, awayClubObj, state.config.multiplicadorTv);
    const stadiumMaintenance =
      res.custoManutencaoEstadio ??
      (homeClubObj
        ? computeHomeStadiumMaintenanceCost({
            homeClub: homeClubObj,
            bilheteriaBruta: res.bilheteriaEstimada,
            publicoPresente: res.publicoPresente,
            competitionId: 'brasileirao',
          })
        : 0);
    const awayLogistics = awayClubObj
      ? computeAwayMatchLogisticsCost({
          awayClub: awayClubObj,
          homeClub: homeClubObj,
          competitionId: 'brasileirao',
        })
      : 0;

    clubCashDelta.set(res.homeClubId, {
      gate: res.bilheteriaEstimada,
      stadiumMaintenance,
      awayTv: 0,
      awayLogistics: 0,
      resultMorale: hOutcome === 'V' ? 4 : hOutcome === 'D' ? -4 : 1,
      form: hOutcome,
    });
    clubCashDelta.set(res.awayClubId, {
      gate: 0,
      stadiumMaintenance: 0,
      awayTv: awayTvQuota,
      awayLogistics,
      awayStadium: homeClubObj?.estadio,
      awayOpponentName: homeClubObj?.nomeCurto,
      resultMorale: aOutcome === 'V' ? 5 : aOutcome === 'D' ? -3 : 2,
      form: aOutcome,
    });

    for (const [pid, rating] of Object.entries(res.playerRatings)) {
      playerDeltaMap.set(pid, {
        played: true,
        goals: 0,
        assists: 0,
        yellows: 0,
        reds: 0,
        injured: false,
        rating,
        staminaLoss: 9 + Math.round((state.config.intensidadeFadiga / 100) * 8),
      });
    }

    for (const ev of res.events) {
      if ((ev.tipo === 'goal' || ev.tipo === 'penalty_goal') && ev.playerId) {
        const entry = playerDeltaMap.get(ev.playerId);
        if (entry) entry.goals += 1;
        if (ev.secondaryPlayerId) {
          const assist = playerDeltaMap.get(ev.secondaryPlayerId);
          if (assist) assist.assists += 1;
        }
      } else if (ev.tipo === 'yellow_card' && ev.playerId) {
        const entry = playerDeltaMap.get(ev.playerId);
        if (entry) entry.yellows += 1;
      } else if (ev.tipo === 'red_card' && ev.playerId) {
        const entry = playerDeltaMap.get(ev.playerId);
        if (entry) entry.reds += 1;
      } else if (ev.tipo === 'injury' && ev.playerId) {
        const entry = playerDeltaMap.get(ev.playerId);
        if (entry) entry.injured = true;
      }
    }
  }

  // Update players (stats, recovery for 2 rounds/day, CBF 3-yellow suspensions)
  const rng = createRng(hashString(`round_post_${state.temporadaAtual}_${roundNumber}`));
  const clubMedicalLevel = new Map(state.clubs.map((c) => [c.id, c.infra.departamentoMedicoNivel]));

  const incidentsByClub = new Map<string, RoundPlayerIncident[]>();

  const updatedPlayers: Player[] = state.players.map((p) => {
    const delta = playerDeltaMap.get(p.id);
    const medBonus = (clubMedicalLevel.get(p.clubeId ?? '') ?? 2) * 1.4;
    const clubMood = clubCashDelta.get(p.clubeId ?? '')?.resultMorale ?? 0;

    let cond = p.condicaoFisica;
    let lesao = Math.max(0, p.lesaoRodadas - 1);
    let susp = Math.max(0, p.suspensoRodadas - 1);
    let yellowAccum = p.cartoesAmarelosAcumulados;
    let stats = { ...p.stats };
    let newInjuryRounds = 0;
    let suspendedByYellows = false;
    let suspendedByRed = false;

    if (delta?.played) {
      cond = Math.max(40, Math.min(100, cond - delta.staminaLoss + Math.round(medBonus)));
      stats.jogos += 1;
      stats.gols += delta.goals;
      stats.assistencias += delta.assists;
      stats.amarelos += delta.yellows;
      stats.vermelhos += delta.reds;
      stats.minutos += 86;
      if (delta.rating) {
        stats.notaMedia =
          stats.jogos === 1
            ? delta.rating
            : Number(((stats.notaMedia * (stats.jogos - 1) + delta.rating) / stats.jogos).toFixed(2));
      }
      if (delta.yellows > 0) {
        yellowAccum += delta.yellows;
        if (yellowAccum >= 3) {
          susp += 1;
          yellowAccum = 0;
          suspendedByYellows = true;
        }
      }
      if (delta.reds > 0) {
        susp += 1;
        suspendedByRed = true;
      }
      if (delta.injured) {
        newInjuryRounds = rng.int(1, 4);
        lesao = Math.max(lesao, newInjuryRounds);
      }
    } else {
      // Rested players recover strongly between 2 rounds/day
      cond = Math.min(100, cond + Math.round(14 + medBonus));
    }

    const updatedPlayer: Player = {
      ...p,
      condicaoFisica: cond,
      moral: Math.max(25, Math.min(99, p.moral + clubMood + (delta?.goals ? 4 : 0))),
      lesaoRodadas: lesao,
      suspensoRodadas: susp,
      cartoesAmarelosAcumulados: yellowAccum,
      stats,
    };

    if (delta?.played && p.clubeId) {
      const hasNotableEvent =
        newInjuryRounds > 0 ||
        suspendedByYellows ||
        suspendedByRed ||
        delta.goals >= 2 ||
        (delta.rating ?? 0) >= 8.0;
      if (hasNotableEvent) {
        const arr = incidentsByClub.get(p.clubeId) ?? [];
        arr.push({
          player: updatedPlayer,
          clubId: p.clubeId,
          injuredRounds: newInjuryRounds > 0 ? newInjuryRounds : undefined,
          suspendedByYellows,
          suspendedByRed,
          suspendedRounds: suspendedByYellows || suspendedByRed ? Math.max(1, susp) : undefined,
          goals: delta.goals,
          assists: delta.assists,
          rating: delta.rating ?? 6.5,
        });
        incidentsByClub.set(p.clubeId, arr);
      }
    }

    return updatedPlayer;
  });

  const newStandings = computeStandings(state.clubs, updatedFixtures, prevOrder);
  const posByClub = new Map<string, number>();
  newStandings.forEach((row, i) => posByClub.set(row.clubId, i + 1));

  // Monthly finance settlement every 6 rounds (approx 1 month of Série A calendar)
  const isMonthlyPayday = roundNumber % 6 === 0;

  const isSeasonFinalRound = roundNumber >= 38;
  const incomingNotifications: AppNotification[] = [];
  const newNews: NewsItem[] = [...state.news];
  const championClubId = isSeasonFinalRound ? newStandings[0]?.clubId : undefined;
  const prevClubMap = new Map(state.clubs.map((c) => [c.id, c]));
  const clubFinanceRoundSummary = new Map<string, { payroll: number; sponsor: number }>();

  const updatedClubs: Club[] = state.clubs.map((club) => {
    const info = clubCashDelta.get(club.id);
    const clubPlayers = updatedPlayers.filter((p) => p.clubeId === club.id);
    const folhaMensal = clubPlayers.reduce((sum, p) => sum + p.salarioMensal, 0);
    const stadiumMaintenance = info?.stadiumMaintenance ?? 0;
    const awayLogistics = info?.awayLogistics ?? 0;
    let caixa =
      club.caixa +
      (info?.gate ?? 0) -
      stadiumMaintenance +
      (info?.awayTv ?? 0) -
      awayLogistics;
    const hist = [...club.financasHistorico];

    if (info && info.gate > 0) {
      if (stadiumMaintenance > 0) {
        hist.unshift({
          id: `${club.id}_stad_maint_r${roundNumber}`,
          temporada: state.temporadaAtual,
          rodada: roundNumber,
          categoria: 'Infraestrutura',
          tipo: 'despesa',
          valor: stadiumMaintenance,
          descricao: `Manutenção e operação · ${club.estadio} (${club.capacidadeEstadio.toLocaleString('pt-BR')} lug. · retirado da bilheteria · Rodada ${roundNumber})`,
          timestamp: state.clockNowMs,
        });
      }
      hist.unshift({
        id: `${club.id}_gate_r${roundNumber}`,
        temporada: state.temporadaAtual,
        rodada: roundNumber,
        categoria: 'Bilheteria',
        tipo: 'receita',
        valor: info.gate,
        descricao:
          stadiumMaintenance > 0
            ? `Bilheteria da Rodada ${roundNumber} (${club.estadio} · líquido ${formatBRL(info.gate - stadiumMaintenance, true)} após manutenção)`
            : `Bilheteria da Rodada ${roundNumber} (${club.estadio})`,
        timestamp: state.clockNowMs,
      });
    }

    if (info && info.awayTv > 0) {
      if (awayLogistics > 0) {
        hist.unshift({
          id: `${club.id}_away_log_r${roundNumber}`,
          temporada: state.temporadaAtual,
          rodada: roundNumber,
          categoria: 'Infraestrutura',
          tipo: 'despesa',
          valor: awayLogistics,
          descricao: `Logística e viagem de delegação (Visitante${info.awayOpponentName ? ` vs ${info.awayOpponentName}` : ''} · Rodada ${roundNumber})`,
          timestamp: state.clockNowMs,
        });
      }
      hist.unshift({
        id: `${club.id}_tv_away_r${roundNumber}`,
        temporada: state.temporadaAtual,
        rodada: roundNumber,
        categoria: 'TV',
        tipo: 'receita',
        valor: info.awayTv,
        descricao: `Cota de TV (Visitante · Rodada ${roundNumber})`,
        timestamp: state.clockNowMs,
      });
    }

    const patMonthly = Math.round(club.receitaPatrocinioMensal * state.config.multiplicadorPatrocinio);
    clubFinanceRoundSummary.set(club.id, { payroll: folhaMensal, sponsor: patMonthly });

    if (isMonthlyPayday) {
      const monthlyUpkeep = computeMonthlyFacilitiesUpkeepCost(club);
      caixa += patMonthly - folhaMensal - monthlyUpkeep;
      hist.unshift(
        {
          id: `${club.id}_fac_upkeep_r${roundNumber}`,
          temporada: state.temporadaAtual,
          rodada: roundNumber,
          categoria: 'Infraestrutura',
          tipo: 'despesa',
          valor: monthlyUpkeep,
          descricao: `Manutenção operacional mensal (CT Nv.${club.infra.staffNivel}, Base Nv.${club.infra.baseNivel} e Depto. Médico Nv.${club.infra.departamentoMedicoNivel})`,
          timestamp: state.clockNowMs,
        },
        {
          id: `${club.id}_sal_r${roundNumber}`,
          temporada: state.temporadaAtual,
          rodada: roundNumber,
          categoria: 'Salários',
          tipo: 'despesa',
          valor: folhaMensal,
          descricao: `Folha salarial mensal (${clubPlayers.length} atletas)`,
          timestamp: state.clockNowMs,
        },
        {
          id: `${club.id}_pat_r${roundNumber}`,
          temporada: state.temporadaAtual,
          rodada: roundNumber,
          categoria: 'Patrocínio',
          tipo: 'receita',
          valor: patMonthly,
          descricao: club.patrocinadorMaster
            ? `Patrocínio Master mensal (${club.patrocinadorMaster})`
            : 'Patrocínio Master mensal',
          timestamp: state.clockNowMs,
        }
      );
    }

    // Live board synchronization: objectives and trust evolve dynamically every round
    const clubForBoardEval: Club = { ...club, caixa };
    const boardEval = evaluateClubBoardState(
      clubForBoardEval,
      newStandings,
      roundNumber,
      info?.form,
      {
        allClubs: state.clubs,
        allPlayers: updatedPlayers,
        activeCups: state.activeCups,
      }
    );

    let trofeus: ClubTrophy[] = [...(club.trofeus ?? [])];
    let classificacoesProximaTemporada = club.classificacoesProximaTemporada;
    let bonusMetaTemporadaPago = club.bonusMetaTemporadaPago;

    if (isSeasonFinalRound) {
      const finalRank = posByClub.get(club.id) ?? 10;

      // 1. Award Brasileirão Champion Trophy to the 1st-place club
      if (club.id === championClubId) {
        const trophyId = `trophy_brasileirao_${state.temporadaAtual}_${club.id}`;
        if (!trofeus.some((t) => t.id === trophyId)) {
          const row = newStandings[0];
          trofeus = [
            {
              id: trophyId,
              competicao: 'brasileirao',
              competicaoNome: `Brasileirão ${state.temporadaAtual}`,
              temporada: state.temporadaAtual,
              titulo: `Campeão Brasileiro ${state.temporadaAtual}`,
              logoUrl: '/assets/brasileirao-2026-logo.png',
              dataConquista: state.clockNowMs,
              detalhe: row ? `${row.pontos} pts · ${row.vitorias} vitórias` : undefined,
            },
            ...trofeus,
          ];
          if (club.ownerId !== null) {
            incomingNotifications.unshift({
              id: `notif_bra_champ_${state.temporadaAtual}_${club.id}`,
              titulo: `${club.nomeCurto} é Campeão Brasileiro ${state.temporadaAtual}!`,
              mensagem: row
                ? `Título oficial confirmado com ${row.pontos} pontos e ${row.vitorias} vitórias na Série A!`
                : `Taça oficial do Brasileirão ${state.temporadaAtual} adicionada à galeria do clube!`,
              tipo: 'sucesso',
              categoria: 'titulo',
              clubId: club.id,
              lida: false,
              timestamp: state.clockNowMs + 50,
            });
          }
        }
      }

      // 2. Compute Season 2+ continental & national competition qualifications
      const staysInSerieA = finalRank <= 16 || club.ownerId !== null;
      classificacoesProximaTemporada = computeNextSeasonQualifications(
        finalRank,
        state.temporadaAtual + 1,
        staysInSerieA
      );

      // 3. End-of-season Brasileirão Série A placement prize (1º..20º)
      let clubWithPlacementPrize = {
        ...club,
        caixa,
        financasHistorico: hist,
      };
      const placementRes = settleBrasileiraoPlacementPrizeForClub({
        club: clubWithPlacementPrize,
        rank: finalRank,
        temporadaAtual: state.temporadaAtual,
        roundNumber: 38,
        clockNowMs: state.clockNowMs,
      });
      clubWithPlacementPrize = placementRes.club;
      caixa = clubWithPlacementPrize.caixa;
      const premiosPagosIds = clubWithPlacementPrize.premiosPagosIds;
      const settledHist = [...clubWithPlacementPrize.financasHistorico];

      if (placementRes.amountAwarded > 0 && club.ownerId !== null) {
        incomingNotifications.unshift({
          id: `notif_bra_prize_${state.temporadaAtual}_${club.id}`,
          titulo: `Premiação Brasileirão: +${formatBRL(placementRes.amountAwarded, true)}`,
          mensagem: `Pelo ${finalRank}º lugar na Série A ${state.temporadaAtual}, o ${club.nomeCurto} recebeu ${formatBRL(placementRes.amountAwarded)} de premiação oficial.`,
          tipo: 'sucesso',
          categoria: 'financas',
          clubId: club.id,
          lida: false,
          timestamp: state.clockNowMs + 40,
        });
      }

      // 4. Secret End-of-Season Board Goal Cash Bonus (ONLY revealed via notification pipeline at season end!)
      if (bonusMetaTemporadaPago !== state.temporadaAtual) {
        const bonusEval = computeEndOfSeasonGoalBonus(
          { ...club, caixa, objetivos: boardEval.objetivos },
          finalRank
        );
        bonusMetaTemporadaPago = state.temporadaAtual;
        if (bonusEval.goalsMet && bonusEval.bonusAmount > 0) {
          caixa += bonusEval.bonusAmount;
          settledHist.unshift({
            id: `${club.id}_goal_bonus_${state.temporadaAtual}`,
            temporada: state.temporadaAtual,
            rodada: 38,
            categoria: 'Premiação',
            tipo: 'receita',
            valor: bonusEval.bonusAmount,
            descricao: `Bônus de metas batidas · ${finalRank}º lugar no Brasileirão ${state.temporadaAtual}`,
            timestamp: state.clockNowMs,
          });

          if (club.ownerId !== null) {
            incomingNotifications.unshift({
              id: `notif_season_bonus_${state.temporadaAtual}_${club.id}`,
              titulo: `Bônus da Diretoria: ${formatBRL(bonusEval.bonusAmount, true)} no caixa!`,
              mensagem: `Metas da Temporada ${state.temporadaAtual} batidas! Pelo ${finalRank}º lugar no Brasileirão, o ${club.nomeCurto} recebeu ${formatBRL(bonusEval.bonusAmount)} de bônus de caixa para a próxima temporada.`,
              tipo: 'sucesso',
              categoria: 'financas',
              clubId: club.id,
              lida: false,
              timestamp: state.clockNowMs + 60,
            });
          }
          if (club.ownerId !== null) {
            newNews.unshift({
              id: `news_season_bonus_${state.temporadaAtual}_${club.id}`,
              rodada: 38,
              categoria: 'Bastidores',
              titulo: `Diretoria do ${club.nomeCurto} libera bônus de ${formatBRL(bonusEval.bonusAmount, true)} para ${state.temporadaAtual + 1}`,
              resumo: `Com as metas cumpridas e o ${finalRank}º lugar no Brasileirão ${state.temporadaAtual}, o clube reforça o caixa para a próxima temporada.`,
              timestamp: state.clockNowMs,
              clubId: club.id,
            });
          }
        }
      }

      // Auto-refresh bot lineups to avoid injured/suspended starters
      let tatica = club.tatica;
      if (club.ownerId === null) {
        const auto = autoPickLineup(clubPlayers, club.tatica.formacao);
        tatica = { ...club.tatica, titulares: auto.titulares, banco: auto.banco };
      }

      return {
        ...club,
        caixa,
        tatica,
        confiancaDiretoria: boardEval.confiancaDiretoria,
        ultimaVariacaoConfianca: boardEval.deltaConfianca,
        objetivos: boardEval.objetivos,
        financasHistorico: settledHist.slice(0, FINANCE_LEDGER_MAX_RECORDS),
        premiosPagosIds,
        formaRecente: info ? [...club.formaRecente, info.form].slice(-5) : club.formaRecente,
        trofeus,
        classificacoesProximaTemporada,
        bonusMetaTemporadaPago,
      };
    }

    // Auto-refresh bot lineups to avoid injured/suspended starters
    let tatica = club.tatica;
    if (club.ownerId === null) {
      const auto = autoPickLineup(clubPlayers, club.tatica.formacao);
      tatica = { ...club.tatica, titulares: auto.titulares, banco: auto.banco };
    }

    return {
      ...club,
      caixa,
      tatica,
      confiancaDiretoria: boardEval.confiancaDiretoria,
      ultimaVariacaoConfianca: boardEval.deltaConfianca,
      objetivos: boardEval.objetivos,
      financasHistorico: hist.slice(0, FINANCE_LEDGER_MAX_RECORDS),
      formaRecente: info ? [...club.formaRecente, info.form].slice(-5) : club.formaRecente,
      trofeus,
      classificacoesProximaTemporada,
      bonusMetaTemporadaPago,
    };
  });

  // Generate headline news for this round
  const leader = newStandings[0];
  let biggestWin: { label: string; diff: number; clubId: string } | null = null;
  for (const [, res] of roundResults) {
    const diff = Math.abs(res.homeGoals - res.awayGoals);
    if (!biggestWin || diff > biggestWin.diff) {
      const h = state.clubs.find((c) => c.id === res.homeClubId)?.nomeCurto ?? '';
      const a = state.clubs.find((c) => c.id === res.awayClubId)?.nomeCurto ?? '';
      biggestWin = {
        label: `${h} ${res.homeGoals} x ${res.awayGoals} ${a}`,
        diff,
        clubId: res.homeGoals >= res.awayGoals ? res.homeClubId : res.awayClubId,
      };
    }
  }

  if (leader) {
    newNews.unshift({
      id: `news_r${roundNumber}_leader_${state.temporadaAtual}_${state.clockNowMs}`,
      rodada: roundNumber,
      categoria: 'Rodada',
      titulo: `Rodada ${roundNumber}: ${leader.clubName} lidera com ${leader.pontos} pontos`,
      resumo: biggestWin
        ? `Destaque da rodada para ${biggestWin.label}. A disputa pelo G4 e contra o Z4 esquenta na Série A ${state.temporadaAtual}.`
        : `Tabela atualizada após os 10 jogos simultâneos da Rodada ${roundNumber}.`,
      timestamp: state.clockNowMs,
      clubId: leader.clubId,
    });
  }

  // Advance official cup/continental tournaments & settle automatic progressive prizes
  let clubsAfterCups: Club[] = updatedClubs;
  let nextActiveCups = state.activeCups ?? null;
  const shouldAdvanceCups =
    state.temporadaAtual >= 2027 ||
    (nextActiveCups !== null && nextActiveCups.temporada === state.temporadaAtual);

  if (shouldAdvanceCups) {
    const baseCups =
      nextActiveCups && nextActiveCups.temporada === state.temporadaAtual
        ? nextActiveCups
        : createSeasonCupsState(
            state.temporadaAtual,
            clubsAfterCups,
            updatedPlayers,
            state.seasonHistory[0]?.tabelaFinal ?? newStandings
          );
    const advancedCups = advanceSeasonCupsForRound(baseCups, roundNumber, clubsAfterCups, updatedPlayers);
    const cupSettlement = settleCupPrizesAndTrophies({
      clubs: clubsAfterCups,
      activeCups: advancedCups,
      temporadaAtual: state.temporadaAtual,
      roundNumber,
      clockNowMs: state.clockNowMs,
    });
    clubsAfterCups = cupSettlement.clubs;
    nextActiveCups = cupSettlement.activeCups;
    incomingNotifications.unshift(...cupSettlement.notifications);
    newNews.unshift(...cupSettlement.news);
  }

  // Detect cup knockout stage qualifications that just happened on this round (for human clubs)
  const cupAdvancesByClub = new Map<
    string,
    Array<{ competitionName: string; stageName: string; competitionId: string }>
  >();
  if (nextActiveCups) {
    const stageLabels: Record<string, string> = {
      oitavas: 'Oitavas de Final',
      quartas: 'Quartas de Final',
      semifinal: 'Semifinais',
      final: 'Grande Final',
    };
    const pairs: Array<{
      prev: SeasonCupsState['libertadores'] | undefined;
      next: SeasonCupsState['libertadores'];
    }> = [
      { prev: state.activeCups?.libertadores, next: nextActiveCups.libertadores },
      { prev: state.activeCups?.copaDoBrasil, next: nextActiveCups.copaDoBrasil },
      { prev: state.activeCups?.sulAmericana, next: nextActiveCups.sulAmericana },
    ];
    for (const { prev, next } of pairs) {
      const prevTieIds = new Set((prev?.knockoutTies ?? []).map((t) => t.id));
      for (const tie of next.knockoutTies) {
        if (prevTieIds.has(tie.id)) continue;
        const stageName = stageLabels[tie.stage];
        if (!stageName) continue;
        for (const cid of [tie.homeClubId, tie.awayClubId]) {
          if (!cid) continue;
          const arr = cupAdvancesByClub.get(cid) ?? [];
          if (!arr.some((x) => x.competitionId === next.competitionId && x.stageName === stageName)) {
            arr.push({ competitionName: next.nome, stageName, competitionId: next.competitionId });
            cupAdvancesByClub.set(cid, arr);
          }
        }
      }
    }
  }

  // Re-sync club objectives against the just-advanced cup results (preserving the round's trust delta)
  const finalClubs: Club[] = clubsAfterCups.map((club) => {
    const refreshed = evaluateClubBoardState(club, newStandings, roundNumber, undefined, {
      allClubs: clubsAfterCups,
      allPlayers: updatedPlayers,
      activeCups: nextActiveCups,
    });
    return {
      ...club,
      objetivos: refreshed.objetivos,
    };
  });

  // Concise Market & Auction Window status notifications on key milestones
  if (roundNumber === 3 || roundNumber === 4 || roundNumber === 16 || roundNumber === 18 || roundNumber === 21 || roundNumber === 22) {
    incomingNotifications.unshift(
      buildMarketWindowSummaryNotification({
        rodadaAtual: roundNumber,
        temporadaAtual: state.temporadaAtual,
        timestamp: state.clockNowMs + 25,
      })
    );
  }

  // Rich per-club round notifications for EVERY human-controlled club (multiplayer-safe)
  const humanClubs = finalClubs.filter((c) => c.ownerId !== null);
  for (const club of humanClubs) {
    const prevClub = prevClubMap.get(club.id) ?? club;
    const cashInfo = clubCashDelta.get(club.id);
    const finInfo = clubFinanceRoundSummary.get(club.id);
    const nextMatchNotif = buildNextMatchNotification({
      club,
      temporadaAtual: state.temporadaAtual,
      rodadaAtual: roundNumber,
      clockNowMs: state.clockNowMs,
      config: state.config,
      clubs: finalClubs,
      fixtures: updatedFixtures,
      activeCups: nextActiveCups,
    });
    const clubRoundNotifs = buildPostRoundClubNotifications({
      club,
      prevClub,
      roundNumber,
      temporadaAtual: state.temporadaAtual,
      clockNowMs: state.clockNowMs,
      standings: newStandings,
      prevRank: prevOrder[club.id],
      newRank: posByClub.get(club.id) ?? 10,
      roundOutcome: cashInfo?.form,
      gateRevenue: cashInfo?.gate ?? 0,
      awayTvRevenue: cashInfo?.awayTv ?? 0,
      isMonthlyPayday,
      monthlyPayroll: finInfo?.payroll ?? 0,
      monthlySponsor: finInfo?.sponsor ?? 0,
      incidents: incidentsByClub.get(club.id) ?? [],
      cupAdvances: cupAdvancesByClub.get(club.id) ?? [],
      nextMatchNotif,
    });
    // Place round alerts beneath title/bonus notifications (which have higher timestamps/priority)
    incomingNotifications.push(...clubRoundNotifs);
  }

  const prunedNotifications = mergeAndPruneNotifications(
    state.notifications,
    incomingNotifications,
    humanClubs.map((c) => c.id)
  );

  return {
    ...state,
    rodadaAtual: roundNumber,
    clubs: finalClubs,
    players: updatedPlayers,
    fixtures: updatedFixtures,
    activeCups: nextActiveCups,
    standingsPreviousOrder: prevOrder,
    news: newNews.slice(0, 40),
    notifications: prunedNotifications,
  };
}

/**
 * Determines realistically whether a veteran player retires at the end of a season.
 * Goalkeepers play longer (retirement begins at 39, mandatory at 42) than outfield players (37, mandatory at 40).
 */
export function shouldPlayerRetire(
  player: Pick<Player, 'posicao' | 'overall'>,
  nextAge: number,
  rng: { chance: (p: number) => boolean }
): boolean {
  const isGk = player.posicao === 'GOL';
  if (isGk) {
    if (nextAge < 39) return false;
    if (nextAge >= 42) return true;
    const baseProb = nextAge === 39 ? 0.18 : nextAge === 40 ? 0.42 : 0.72;
    const eliteBonus = player.overall >= 80 ? -0.10 : 0;
    return rng.chance(Math.max(0.05, baseProb + eliteBonus));
  }
  if (nextAge < 37) return false;
  if (nextAge >= 40) return true;
  const baseProb = nextAge === 37 ? 0.22 : nextAge === 38 ? 0.48 : 0.76;
  const eliteBonus = player.overall >= 78 ? -0.08 : 0;
  return rng.chance(Math.max(0.06, baseProb + eliteBonus));
}

function adjustPlayerAttributesForDelta(
  atributos: PlayerAttributes,
  ovrDelta: number,
  nextAge: number,
  posicao: Player['posicao'],
  rng: { int: (a: number, b: number) => number }
): PlayerAttributes {
  const clamp = (v: number) => Math.max(35, Math.min(99, Math.round(v)));
  const isVeteran = posicao === 'GOL' ? nextAge >= 35 : nextAge >= 33;

  if (ovrDelta === 0 && !isVeteran) {
    return { ...atributos };
  }

  const physDelta = isVeteran ? Math.min(ovrDelta, -1) : ovrDelta;
  const techDelta = ovrDelta > 0 ? ovrDelta : isVeteran ? Math.max(ovrDelta, -1) : ovrDelta;

  return {
    ritmo: clamp(atributos.ritmo + physDelta + (ovrDelta > 0 ? rng.int(0, 1) : 0)),
    finalizacao: clamp(atributos.finalizacao + techDelta),
    passe: clamp(atributos.passe + techDelta),
    drible: clamp(atributos.drible + (isVeteran ? Math.min(0, ovrDelta) : ovrDelta)),
    defesa: clamp(atributos.defesa + techDelta),
    fisico: clamp(atributos.fisico + physDelta),
    goleiro: clamp(atributos.goleiro + (posicao === 'GOL' ? ovrDelta : 0)),
  };
}

/**
 * Balanced end-of-season player progression for ALL clubs (humans and bots):
 * - Young/prime players NEVER gain OVR purely from aging.
 * - Positive OVR growth REQUIRES meaningful match usage (>= 8 matches) AND evolved club infrastructure
 *   (upgraded facilities or top-tier CT & Base), scaled carefully by minutes, season stats, and current attributes.
 * - Maximum single-season OVR growth is strictly capped (+2 max for standout youth with high potential, +1 typical).
 */
export function computeSeasonPlayerProgression(
  player: Player,
  club: Club,
  ritmoEvolucao: number,
  rng: {
    range: (min: number, max: number) => number;
    chance: (prob: number) => boolean;
    int: (min: number, max: number) => number;
  }
): { nextOverall: number; ovrDelta: number; nextAtributos: PlayerAttributes } {
  const nextAge = player.idade + 1;
  const isGk = player.posicao === 'GOL';
  const jogos = player.stats?.jogos ?? 0;
  const gols = player.stats?.gols ?? 0;
  const assistencias = player.stats?.assistencias ?? 0;
  const notaMedia = player.stats?.notaMedia ?? 0;
  const vermelhos = player.stats?.vermelhos ?? 0;

  const staffLvl = club.infra?.staffNivel ?? 2;
  const baseLvl = club.infra?.baseNivel ?? 2;
  const infraUpgrades = club.infraEvolucoes ?? 0;
  const devInfraAvg = (staffLvl * 0.6 + baseLvl * 0.4);
  const hasEvolvedInfra = infraUpgrades > 0 || (staffLvl >= 4 && baseLvl >= 4);

  const headroom = Math.max(0, player.potencial - player.overall);
  const evoFactor = 0.75 + (Math.max(0, Math.min(100, ritmoEvolucao)) / 100) * 0.5;

  // Position-relevant attribute readiness relative to current OVR
  const attr = player.atributos;
  const keyAttrAvg =
    player.posicao === 'ATA' || player.posicao === 'PE' || player.posicao === 'PD'
      ? (attr.ritmo + attr.finalizacao + attr.drible) / 3
      : player.posicao === 'MEI' || player.posicao === 'MC'
        ? (attr.passe + attr.drible + attr.finalizacao) / 3
        : player.posicao === 'VOL' || player.posicao === 'ZAG' || player.posicao === 'LD' || player.posicao === 'LE'
          ? (attr.defesa + attr.fisico + attr.passe) / 3
          : (attr.goleiro * 2 + attr.fisico + attr.passe) / 4;
  const attrReadiness = Math.max(-0.15, Math.min(0.25, (keyAttrAvg - player.overall) * 0.03));

  let ovrDelta = 0;

  const veteranThreshold = isGk ? 35 : 33;
  if (nextAge >= veteranThreshold) {
    // Gradual, realistic veteran decline
    const yearsOver = nextAge - veteranThreshold;
    const playedWell = jogos >= 18 && notaMedia >= 7.0;
    if (yearsOver === 0) {
      ovrDelta = playedWell ? 0 : -1;
    } else if (yearsOver <= 2) {
      ovrDelta = playedWell ? -1 : -rng.int(1, 2);
    } else {
      ovrDelta = -rng.int(2, 3);
    }
  } else if (nextAge <= 28 && headroom > 0) {
    // STRICT GATES: must actually play (>= 8 matches) AND club infrastructure must be evolved/strong
    if (jogos >= 8 && (notaMedia === 0 || notaMedia >= 6.3)) {
      // Usage factor (0.35 for light rotation -> 1.0 for key starter)
      const usageScore =
        jogos >= 26 ? 1.0 : jogos >= 18 ? 0.78 : jogos >= 12 ? 0.55 : 0.32;

      // Season performance factor (rating + goal contributions)
      const effectiveRating = notaMedia > 0 ? notaMedia : 6.6;
      const ratingScore = Math.max(0, Math.min(1.2, (effectiveRating - 6.3) * 0.95));
      const gaPerGame = (gols + assistencias * 0.75) / Math.max(1, jogos);
      const statsBonus =
        player.posicao === 'ATA' || player.posicao === 'PE' || player.posicao === 'PD'
          ? Math.min(0.45, gaPerGame * 0.7)
          : player.posicao === 'MEI' || player.posicao === 'MC'
            ? Math.min(0.35, gaPerGame * 0.85)
            : vermelhos === 0 && effectiveRating >= 6.8
              ? 0.15
              : 0;

      // Infrastructure multiplier
      let infraMultiplier = 0;
      if (hasEvolvedInfra) {
        // Upgraded CT/Base unlocks steady balanced growth (extra boost for Level 5 / active upgrades)
        const levelScale = Math.max(0.55, (devInfraAvg - 2) / 3);
        const upgradeBonus = Math.min(0.35, infraUpgrades * 0.14);
        infraMultiplier = levelScale + upgradeBonus;
      } else if (devInfraAvg >= 3.0 && jogos >= 22 && effectiveRating >= 7.1 && headroom >= 4) {
        // Basic mid-tier club without upgrades: only rare +1 breakout if truly standout starter
        infraMultiplier = 0.45;
      }

      if (infraMultiplier > 0) {
        const ageFactor = nextAge <= 22 ? 1.0 : nextAge <= 25 ? 0.72 : 0.42;
        const composite =
          (usageScore * 0.45 + ratingScore * 0.35 + statsBonus + attrReadiness) *
          infraMultiplier *
          ageFactor *
          evoFactor;

        // Strictly balanced caps: max +2 (rare standout youth with large headroom), +1 typical, 0 if underwhelming
        if (
          nextAge <= 23 &&
          hasEvolvedInfra &&
          headroom >= 4 &&
          jogos >= 22 &&
          effectiveRating >= 7.05 &&
          composite >= 1.15
        ) {
          ovrDelta = 2;
        } else if (composite >= 0.52) {
          ovrDelta = 1;
        } else if (composite >= 0.35 && rng.chance(composite)) {
          ovrDelta = 1;
        }
      }
    }
  }

  // Clamp so growth never exceeds potential (or 95) and decline stays realistic
  const maxAllowed = Math.min(95, Math.max(player.overall, player.potencial));
  const nextOverall = Math.max(55, Math.min(maxAllowed, player.overall + ovrDelta));
  const actualDelta = nextOverall - player.overall;
  const nextAtributos = adjustPlayerAttributesForDelta(
    player.atributos,
    actualDelta,
    nextAge,
    player.posicao,
    rng
  );

  return {
    nextOverall,
    ovrDelta: actualDelta,
    nextAtributos,
  };
}

/**
 * Ages every player in the transfer market pool by +1 year, retires veterans, and updates
 * their OVR, attributes, market value, wage, and contract cleanly on every season transition.
 */
export function evolveMarketPoolForNextSeason(
  marketPool: Player[],
  nextSeasonYear: number,
  ritmoEvolucao: number,
  rng: {
    range: (min: number, max: number) => number;
    chance: (prob: number) => boolean;
    int: (min: number, max: number) => number;
  }
): Player[] {
  const evoFactor = 0.75 + (Math.max(0, Math.min(100, ritmoEvolucao)) / 100) * 0.5;
  const evolved: Player[] = [];

  for (const p of marketPool) {
    const nextAge = p.idade + 1;
    if (shouldPlayerRetire(p, nextAge, rng)) {
      continue;
    }

    const isGk = p.posicao === 'GOL';
    const headroom = Math.max(0, p.potencial - p.overall);
    let ovrDelta = 0;

    if (nextAge <= 23 && headroom > 0) {
      // Modest, balanced international progression (0 to +2 max)
      const roll = rng.range(0, 1) * evoFactor;
      if (headroom >= 5 && roll >= 0.88) {
        ovrDelta = 2;
      } else if (roll >= 0.38) {
        ovrDelta = 1;
      }
    } else if (nextAge <= 28 && headroom > 0) {
      ovrDelta = rng.chance(0.28 * evoFactor) ? 1 : 0;
    } else if ((isGk && nextAge >= 35) || (!isGk && nextAge >= 33)) {
      const yearsOver = nextAge - (isGk ? 35 : 33);
      ovrDelta = yearsOver === 0 ? (rng.chance(0.55) ? -1 : 0) : yearsOver <= 2 ? -rng.int(1, 2) : -rng.int(2, 3);
    }

    const maxAllowed = Math.min(95, Math.max(p.overall, p.potencial));
    const nextOverall = Math.max(55, Math.min(maxAllowed, p.overall + ovrDelta));
    const actualDelta = nextOverall - p.overall;
    const nextAtributos = adjustPlayerAttributesForDelta(p.atributos, actualDelta, nextAge, p.posicao, rng);

    const { valorMercado, salarioMensal, faseAtual } = recalculatePlayerValue(
      nextOverall,
      nextAge,
      p.potencial,
      p.posicao,
      p.nome,
      p.ligaOrigem
    );

    const parsedContractYear = parseInt((p.fimContrato ?? '').slice(0, 4), 10) || nextSeasonYear;
    const nextFimContrato =
      parsedContractYear <= nextSeasonYear ? `${nextSeasonYear + 2}-12` : p.fimContrato;

    evolved.push({
      ...p,
      idade: nextAge,
      overallAnterior: p.overall,
      overall: nextOverall,
      atributos: nextAtributos,
      valorMercado,
      salarioMensal: Math.round((p.salarioMensal * 0.65 + salarioMensal * 0.35) / 5_000) * 5_000,
      faseAtual,
      fimContrato: nextFimContrato,
      condicaoFisica: 96,
      lesaoRodadas: 0,
      suspensoRodadas: 0,
      cartoesAmarelosAcumulados: 0,
    });
  }

  return evolved;
}

/**
 * Ends the current 38-round season: records champion/top scorer in Hall of Fame,
 * evolves players by age & potential, handles retirements, promotes youth academy gems,
 * relegates bottom 4, promotes 4 simulated Série B clubs, and starts next season.
 */
export function advanceToNextSeason(state: CareerState): CareerState {
  const standings = computeStandings(state.clubs, state.fixtures);
  const champion = standings[0];
  const runnerUp = standings[1];
  const relegatedRows = standings.slice(-4);
  const relegatedIds = new Set(relegatedRows.map((r) => r.clubId));

  const topScorer = [...state.players].sort((a, b) => b.stats.gols - a.stats.gols)[0];
  const topScorerClub = state.clubs.find((c) => c.id === topScorer?.clubeId)?.nomeCurto ?? 'Série A';

  const rng = createRng(hashString(`next_season_${state.temporadaAtual + 1}`));
  const nextSeasonYear = state.temporadaAtual + 1;

  // Pick 4 promoted clubs from Série B (including any previously relegated Série A clubs) not already in Série A
  const currentIds = new Set(state.clubs.map((c) => c.id));
  const promotionPool = [
    ...SERIE_B_CLUBS,
    ...CLUBS_2026_SEEDS.filter((seed) => !SERIE_B_CLUBS.some((b) => b.id === seed.id)),
  ];
  const availableSerieB = promotionPool.filter((b) => !currentIds.has(b.id));
  const promotedSeeds = availableSerieB.slice(0, 4);

  const historyEntry: SeasonHistoryRecord = {
    temporada: state.temporadaAtual,
    campeaoId: champion?.clubId ?? '',
    campeaoNome: champion?.clubName ?? '',
    viceId: runnerUp?.clubId ?? '',
    viceNome: runnerUp?.clubName ?? '',
    artilheiroNome: topScorer?.nome ?? 'N/D',
    artilheiroClube: topScorerClub,
    artilheiroGols: topScorer?.stats.gols ?? 0,
    rebaixados: relegatedRows.map((r) => r.clubName),
    promovidos: promotedSeeds.map((p) => p.nomeCurto),
    tabelaFinal: standings,
    campeaoLibertadoresNome: state.activeCups?.libertadores.campeaoNome,
    campeaoCopaDoBrasilNome: state.activeCups?.copaDoBrasil.campeaoNome,
    campeaoSulAmericanaNome: state.activeCups?.sulAmericana.campeaoNome,
  };

  const seasonIncomingNotifications: AppNotification[] = [];
  const seasonNewsAdditions: NewsItem[] = [];
  const retiredByClub = new Map<string, Array<{ nome: string; posicao: string; idade: number; overall: number }>>();
  const evolvedByClub = new Map<string, Array<{ nome: string; posicao: string; delta: number; nextOverall: number }>>();
  const youthByClub = new Map<string, Array<{ nome: string; posicao: string; overall: number }>>();

  // Keep human clubs safe from disappearing if user wants to continue OR keep top 16 + promoted
  const survivingClubs: Club[] = [];
  const nextPlayers: Player[] = [];

  for (const club of state.clubs) {
    // If relegated and bot, replace with promoted Série B club; if human-owned, board gives survival/redemption chance or swaps
    if (relegatedIds.has(club.id) && club.ownerId === null && promotedSeeds.length > 0) {
      continue;
    }

    const rank = Math.max(1, standings.findIndex((r) => r.clubId === club.id) + 1);

    // Ensure champion trophy exists (avoid duplicate if already recorded at Round 38)
    let trofeus: ClubTrophy[] = [...(club.trofeus ?? [])];
    if (champion && club.id === champion.clubId) {
      const trophyId = `trophy_brasileirao_${state.temporadaAtual}_${club.id}`;
      if (!trofeus.some((t) => t.id === trophyId)) {
        trofeus = [
          {
            id: trophyId,
            competicao: 'brasileirao',
            competicaoNome: `Brasileirão ${state.temporadaAtual}`,
            temporada: state.temporadaAtual,
            titulo: `Campeão Brasileiro ${state.temporadaAtual}`,
            logoUrl: '/assets/brasileirao-2026-logo.png',
            dataConquista: state.clockNowMs,
            detalhe: `${champion.pontos} pts · ${champion.vitorias} vitórias`,
          },
          ...trofeus,
        ];
      }
    }

    // Tag any untagged historical finance entries with the ending season so the new season starts cleanly at zero
    let nextCaixa = club.caixa;
    let nextHist = club.financasHistorico.map((rec) =>
      rec.temporada !== undefined ? rec : { ...rec, temporada: state.temporadaAtual }
    );
    let nextPremiosPagosIds = club.premiosPagosIds ? [...club.premiosPagosIds] : undefined;

    // Settle Brasileirão Série A placement prize if not already settled at Round 38
    const placementSettlement = settleBrasileiraoPlacementPrizeForClub({
      club: { ...club, caixa: nextCaixa, financasHistorico: nextHist, premiosPagosIds: nextPremiosPagosIds },
      rank,
      temporadaAtual: state.temporadaAtual,
      roundNumber: 38,
      clockNowMs: state.clockNowMs,
    });
    nextCaixa = placementSettlement.club.caixa;
    nextHist = placementSettlement.club.financasHistorico;
    nextPremiosPagosIds = placementSettlement.club.premiosPagosIds;

    // Settle end-of-season board goal bonus if not already settled at Round 38
    const bonusEval = computeEndOfSeasonGoalBonus(club, rank);
    if (club.bonusMetaTemporadaPago !== state.temporadaAtual && bonusEval.goalsMet && bonusEval.bonusAmount > 0) {
      nextCaixa += bonusEval.bonusAmount;
      nextHist = [
        {
          id: `${club.id}_goal_bonus_${state.temporadaAtual}`,
          temporada: state.temporadaAtual,
          rodada: 38,
          categoria: 'Premiação' as const,
          tipo: 'receita' as const,
          valor: bonusEval.bonusAmount,
          descricao: `Bônus de metas batidas · ${rank}º lugar no Brasileirão ${state.temporadaAtual}`,
          timestamp: state.clockNowMs,
        },
        ...nextHist,
      ].slice(0, FINANCE_LEDGER_MAX_RECORDS);

      if (club.ownerId !== null) {
        seasonIncomingNotifications.unshift({
          id: `notif_season_bonus_${state.temporadaAtual}_${club.id}`,
          titulo: `Bônus da Diretoria: ${formatBRL(bonusEval.bonusAmount, true)} no caixa!`,
          mensagem: `Metas da Temporada ${state.temporadaAtual} batidas! Pelo ${rank}º lugar no Brasileirão, o ${club.nomeCurto} recebeu ${formatBRL(bonusEval.bonusAmount)} de bônus de caixa para ${nextSeasonYear}.`,
          tipo: 'sucesso',
          categoria: 'financas',
          clubId: club.id,
          lida: false,
          timestamp: state.clockNowMs + 80,
        });
      }
    }

    // Realistic bot infrastructure investment when bot club has strong surplus cash
    // so bots also follow the exact same infrastructure-gated progression rules as human players.
    let nextInfra = { ...club.infra };
    let nextInfraEvolucoes = club.infraEvolucoes ?? 0;
    if (club.ownerId === null && nextCaixa >= 45_000_000) {
      const targetArea: 'staffNivel' | 'baseNivel' | null =
        nextInfra.staffNivel < 5 && nextInfra.staffNivel <= nextInfra.baseNivel
          ? 'staffNivel'
          : nextInfra.baseNivel < 5
            ? 'baseNivel'
            : null;
      if (targetArea) {
        const upgradeCost = nextInfra[targetArea] * 10_000_000;
        if (nextCaixa - upgradeCost >= 20_000_000 && rng.chance(0.55)) {
          nextCaixa -= upgradeCost;
          nextInfra = { ...nextInfra, [targetArea]: nextInfra[targetArea] + 1 };
          nextInfraEvolucoes += 1;
          nextHist = [
            {
              id: `${club.id}_infra_${targetArea}_${nextSeasonYear}`,
              temporada: state.temporadaAtual,
              rodada: 38,
              categoria: 'Infraestrutura' as const,
              tipo: 'despesa' as const,
              valor: upgradeCost,
              descricao: `Evolução ${targetArea.replace('Nivel', '')} para Nível ${nextInfra[targetArea]}`,
              timestamp: state.clockNowMs,
            },
            ...nextHist,
          ].slice(0, FINANCE_LEDGER_MAX_RECORDS);
        }
      }
    }

    // Dynamic, bounded end-of-season Master Sponsorship & reputation adjustment based on sporting results
    const baseSeed =
      CLUBS_2026_SEEDS.find((s) => s.id === club.id) ??
      SERIE_B_CLUBS.find((s) => s.id === club.id);
    const anchorSponsor = baseSeed?.receitaPatrocinioMensal ?? club.receitaPatrocinioMensal;
    const anchorRep = baseSeed?.reputacao ?? club.reputacao;

    let sponsorMult =
      rank === 1
        ? 1.07
        : rank <= 4
          ? 1.04
          : rank <= 8
            ? 1.02
            : rank <= 13
              ? 1.0
              : rank <= 16
                ? 0.97
                : 0.94;
    let repDelta = rank === 1 ? 2 : rank <= 4 ? 1 : rank >= 15 ? -1 : 0;

    if (state.activeCups?.libertadores.campeaoClubId === club.id) {
      sponsorMult += 0.04;
      repDelta += 1;
    } else if (state.activeCups?.copaDoBrasil.campeaoClubId === club.id) {
      sponsorMult += 0.03;
      repDelta += 1;
    } else if (state.activeCups?.sulAmericana.campeaoClubId === club.id) {
      sponsorMult += 0.02;
    }

    const nextReceitaPatrocinioMensal = Math.max(
      Math.round((anchorSponsor * 0.82) / 50_000) * 50_000,
      Math.min(
        Math.round((anchorSponsor * 1.28) / 50_000) * 50_000,
        Math.round((club.receitaPatrocinioMensal * sponsorMult) / 50_000) * 50_000
      )
    );
    const nextReputacao = Math.max(
      Math.max(62, anchorRep - 5),
      Math.min(Math.min(96, anchorRep + 5), club.reputacao + repDelta)
    );

    const clubForProgression: Club = {
      ...club,
      caixa: nextCaixa,
      reputacao: nextReputacao,
      receitaPatrocinioMensal: nextReceitaPatrocinioMensal,
      infra: nextInfra,
      infraEvolucoes: nextInfraEvolucoes,
      premiosPagosIds: nextPremiosPagosIds,
    };

    const clubSquad = state.players.filter((p) => p.clubeId === club.id);
    const evolvedSquad: Player[] = [];
    const clubRetired: Array<{ nome: string; posicao: string; idade: number; overall: number }> = [];
    const clubEvolved: Array<{ nome: string; posicao: string; delta: number; nextOverall: number }> = [];

    for (const p of clubSquad) {
      const nextAge = p.idade + 1;
      // Players ONLY leave a club on season transition by explicit age retirement (NEVER by silent contract drop)
      if (shouldPlayerRetire(p, nextAge, rng)) {
        clubRetired.push({
          nome: p.nome,
          posicao: p.posicao,
          idade: nextAge,
          overall: p.overall,
        });
        continue;
      }

      const { nextOverall, ovrDelta, nextAtributos } = computeSeasonPlayerProgression(
        p,
        clubForProgression,
        state.config.ritmoEvolucao,
        rng
      );

      if (ovrDelta > 0) {
        clubEvolved.push({
          nome: p.nome,
          posicao: p.posicao,
          delta: ovrDelta,
          nextOverall,
        });
      }

      const { valorMercado, salarioMensal, faseAtual } = recalculatePlayerValue(
        nextOverall,
        nextAge,
        p.potencial,
        p.posicao,
        p.nome,
        p.ligaOrigem
      );

      // Keep contract valid so no player ever disappears due to contract expiration
      const parsedEndYear = parseInt((p.fimContrato ?? '').slice(0, 4), 10) || nextSeasonYear;
      const nextFimContrato =
        parsedEndYear <= nextSeasonYear ? `${nextSeasonYear + 2}-12` : p.fimContrato;

      evolvedSquad.push({
        ...p,
        idade: nextAge,
        overallAnterior: p.overall,
        overall: nextOverall,
        atributos: nextAtributos,
        valorMercado,
        salarioMensal: Math.round((p.salarioMensal * 0.7 + salarioMensal * 0.3) / 5_000) * 5_000,
        faseAtual,
        fimContrato: nextFimContrato,
        condicaoFisica: 96,
        lesaoRodadas: 0,
        suspensoRodadas: 0,
        cartoesAmarelosAcumulados: 0,
        stats: { jogos: 0, gols: 0, assistencias: 0, amarelos: 0, vermelhos: 0, notaMedia: 0, minutos: 0 },
      });
    }

    if (clubRetired.length > 0) {
      retiredByClub.set(club.id, clubRetired);
      const namesList = clubRetired.map((r) => `${r.nome} (${r.idade} anos)`).join(', ');
      seasonNewsAdditions.unshift({
        id: `news_retire_${club.id}_${nextSeasonYear}`,
        rodada: 0,
        categoria: 'Bastidores',
        titulo: `Despedida no ${club.nomeCurto}: ${clubRetired[0].nome} encerra a carreira`,
        resumo: `Ao fim da temporada ${state.temporadaAtual}, aposentou-se por idade no ${club.nomeCurto}: ${namesList}.`,
        timestamp: state.clockNowMs,
        clubId: club.id,
      });
    }
    if (clubEvolved.length > 0) {
      clubEvolved.sort((a, b) => b.delta - a.delta || b.nextOverall - a.nextOverall);
      evolvedByClub.set(club.id, clubEvolved);
    }

    // Youth academy promotion (1-2 young talents depending on baseNivel)
    const youthCount = nextInfra.baseNivel >= 4 ? 2 : 1;
    const youthPositions: Player['posicao'][] = ['ATA', 'MEI', 'MC', 'ZAG', 'PE', 'LD'];
    const clubPromotedYouth: Array<{ nome: string; posicao: string; overall: number }> = [];
    for (let y = 0; y < youthCount; y++) {
      const pos = rng.pick(youthPositions);
      const ovr = 63 + nextInfra.baseNivel * 2 + rng.int(0, 4);
      const pot = Math.min(91, ovr + rng.int(8, 16));
      const youthName = `${rng.pick(['Kauã', 'Enzo', 'João', 'Breno', 'Vitor', 'Luan'])} ${rng.pick(['Mendes', 'Teixeira', 'Rocha', 'Lima', 'Ferreira', 'Costa'])}`;
      const { valorMercado, salarioMensal, faseAtual } = recalculatePlayerValue(ovr, 18, pot, pos, youthName, 'Brasileirão Série A');
      clubPromotedYouth.push({ nome: youthName, posicao: pos, overall: ovr });
      evolvedSquad.push({
        id: `${club.id}_youth_${nextSeasonYear}_${y}`,
        nome: youthName,
        clubeId: club.id,
        clubeAtualNome: club.nomeCurto,
        ligaOrigem: 'Base · Sub-20',
        clubeOrigemCor: club.corPrimaria,
        clubeOrigemCorSecundaria: club.corSecundaria,
        posicao: pos,
        posicoesSecundarias: getSecondaryPositions(pos),
        nacionalidade: 'Brasil',
        bandeira: '🇧🇷',
        idade: 18,
        overall: ovr,
        overallAnterior: ovr,
        potencial: pot,
        atributos: generateAttributesForPosition(pos, ovr, rng),
        pe: rng.chance(0.25) ? 'Esquerdo' : 'Direito',
        valorMercado,
        salarioMensal,
        faseAtual,
        fimContrato: `${nextSeasonYear + 3}-12`,
        condicaoFisica: 98,
        moral: 84,
        lesaoRodadas: 0,
        suspensoRodadas: 0,
        cartoesAmarelosAcumulados: 0,
        dadosAVerificar: true,
        stats: { jogos: 0, gols: 0, assistencias: 0, amarelos: 0, vermelhos: 0, notaMedia: 0, minutos: 0 },
        avatarSeed: hashString(`youth_${club.id}_${nextSeasonYear}_${y}`),
      });
    }
    if (clubPromotedYouth.length > 0) {
      youthByClub.set(club.id, clubPromotedYouth);
    }

    const lineup = autoPickLineup(evolvedSquad, club.tatica.formacao);
    const nextQualifications = computeNextSeasonQualifications(rank, nextSeasonYear, true);
    const freshObjectives = buildFreshSeasonObjectives({ ...clubForProgression }, rank);

    survivingClubs.push({
      ...clubForProgression,
      formaRecente: [],
      confiancaDiretoria: bonusEval.goalsMet ? 80 : 70,
      ultimaVariacaoConfianca: 0,
      objetivos: freshObjectives,
      trofeus,
      classificacoesProximaTemporada: nextQualifications,
      bonusMetaTemporadaPago: state.temporadaAtual,
      tatica: { ...club.tatica, titulares: lineup.titulares, banco: lineup.banco },
      financasHistorico: nextHist.slice(0, FINANCE_LEDGER_MAX_RECORDS),
    });
    nextPlayers.push(...evolvedSquad);
  }

  // Add promoted Série B clubs until 20 clubs total
  const needed = 20 - survivingClubs.length;
  for (let i = 0; i < needed && i < promotedSeeds.length; i++) {
    const seed = promotedSeeds[i];
    const promoSquad: Player[] = [];
    const positions: Player['posicao'][] = [
      'GOL', 'GOL', 'LD', 'ZAG', 'ZAG', 'ZAG', 'LE', 'VOL', 'VOL', 'MC', 'MC', 'MEI', 'PE', 'PD', 'ATA', 'ATA',
      'GOL', 'ZAG', 'LD', 'LE', 'MC', 'MEI', 'PE', 'PD', 'ATA',
    ];
    positions.forEach((pos, idx) => {
      const idade = rng.int(19, 32);
      const ovr = Math.max(62, Math.min(76, seed.tierOverall + rng.int(-4, 3)));
      const pot = idade <= 22 ? Math.min(85, ovr + rng.int(5, 11)) : ovr + 1;
      const pName = `${rng.pick(['Gabriel', 'Lucas', 'Matheus', 'Rafael', 'Pedro', 'Diego'])} ${rng.pick(['Silva', 'Santos', 'Oliveira', 'Costa', 'Alves', 'Moura'])}`;
      const { valorMercado, salarioMensal, faseAtual } = recalculatePlayerValue(ovr, idade, pot, pos, pName, 'Brasileirão Série A');
      promoSquad.push({
        id: `${seed.id}_p_${nextSeasonYear}_${idx}`,
        nome: pName,
        clubeId: seed.id,
        clubeAtualNome: seed.nomeCurto,
        ligaOrigem: 'Brasileirão Série A',
        clubeOrigemCor: seed.corPrimaria,
        clubeOrigemCorSecundaria: seed.corSecundaria,
        posicao: pos,
        posicoesSecundarias: getSecondaryPositions(pos),
        nacionalidade: 'Brasil',
        bandeira: '🇧🇷',
        idade,
        overall: ovr,
        potencial: pot,
        atributos: generateAttributesForPosition(pos, ovr, rng),
        pe: pos === 'LE' ? 'Esquerdo' : 'Direito',
        valorMercado,
        salarioMensal,
        faseAtual,
        fimContrato: `${nextSeasonYear + 2}-12`,
        condicaoFisica: 95,
        moral: 80,
        lesaoRodadas: 0,
        suspensoRodadas: 0,
        cartoesAmarelosAcumulados: 0,
        dadosAVerificar: true,
        stats: { jogos: 0, gols: 0, assistencias: 0, amarelos: 0, vermelhos: 0, notaMedia: 0, minutos: 0 },
        avatarSeed: hashString(`${seed.id}_${nextSeasonYear}_${idx}`),
      });
    });
    const lineup = autoPickLineup(promoSquad, seed.defaultFormation);
    survivingClubs.push({
      id: seed.id,
      slug: seed.slug,
      nome: seed.nome,
      nomeCurto: seed.nomeCurto,
      sigla: seed.sigla,
      cidade: seed.cidade,
      estado: seed.estado,
      estadio: seed.estadio,
      capacidadeEstadio: seed.capacidadeEstadio,
      torcida: seed.torcida,
      corPrimaria: seed.corPrimaria,
      corSecundaria: seed.corSecundaria,
      corTerciaria: seed.corTerciaria,
      padraoUniforme: seed.padraoUniforme,
      caixa: seed.caixa,
      caixaReservado: 0,
      reputacao: seed.reputacao,
      ownerId: null,
      ownerName: null,
      tatica: {
        formacao: seed.defaultFormation,
        modeloJogo: seed.defaultModel,
        postura: 'Equilibrado',
        titulares: lineup.titulares,
        banco: lineup.banco,
      },
      infra: { estadioNivel: 2, baseNivel: 2, staffNivel: 2, departamentoMedicoNivel: 2 },
      confiancaDiretoria: 75,
      ultimaVariacaoConfianca: 0,
      objetivos: [
        {
          id: `${seed.id}_obj_pos`,
          titulo: 'Permanecer na Série A',
          descricao: 'Terminar fora do Z4 na temporada de retorno.',
          metaPosicao: 16,
          progresso: 50,
          concluido: false,
        },
      ],
      financasHistorico: [],
      receitaTvMensal: seed.receitaTvMensal,
      receitaPatrocinioMensal: seed.receitaPatrocinioMensal,
      formaRecente: [],
      trofeus: [],
      classificacoesProximaTemporada: computeNextSeasonQualifications(17, nextSeasonYear, true),
    });
    nextPlayers.push(...promoSquad);
  }

  const newWindowEnds = state.clockNowMs + state.config.janelaInicialHoras * 3600_000;
  const newFixtures = generateBrasileiraoSchedule(survivingClubs, state.config, nextSeasonYear, newWindowEnds);
  const nextActiveCups = createSeasonCupsState(nextSeasonYear, survivingClubs, nextPlayers, standings);

  // Build tailored season objectives for all 20 clubs grounded in squad OVR, previous season finish, and active competitions
  const clubsWithTailoredObjectives: Club[] = survivingClubs.map((club) => {
    const prevIdx = standings.findIndex((r) => r.clubId === club.id);
    const prevRank = prevIdx >= 0 ? prevIdx + 1 : 17;
    return {
      ...club,
      objetivos: buildFreshSeasonObjectives(club, prevRank, {
        allClubs: survivingClubs,
        allPlayers: nextPlayers,
        qualifications: club.classificacoesProximaTemporada,
        activeCups: nextActiveCups,
        temporada: nextSeasonYear,
      }),
    };
  });

  // Age and evolve EVERY player in the transfer market list (+1 year, updated OVR, attributes, value, retirements)
  const nextMarketPool = evolveMarketPoolForNextSeason(
    state.marketPool ?? [],
    nextSeasonYear,
    state.config.ritmoEvolucao,
    rng
  );

  // Global transfer window open summary for the new season
  seasonIncomingNotifications.unshift(
    buildMarketWindowSummaryNotification({
      rodadaAtual: 0,
      temporadaAtual: nextSeasonYear,
      timestamp: state.clockNowMs + 20,
    })
  );

  // Explicit per-club season-start notifications for ALL human clubs (retirements at top, evolution, youth, next match)
  const humanClubs = clubsWithTailoredObjectives.filter((c) => c.ownerId !== null);
  for (const club of humanClubs) {
    const nextMatchNotif = buildNextMatchNotification({
      club,
      temporadaAtual: nextSeasonYear,
      rodadaAtual: 0,
      clockNowMs: state.clockNowMs,
      config: state.config,
      clubs: clubsWithTailoredObjectives,
      fixtures: newFixtures,
      activeCups: nextActiveCups,
    });
    const clubStartNotifs = buildSeasonStartClubNotifications({
      club,
      endedSeasonYear: state.temporadaAtual,
      nextSeasonYear,
      clockNowMs: state.clockNowMs + 30,
      retiredPlayers: retiredByClub.get(club.id) ?? [],
      evolvedHighlights: evolvedByClub.get(club.id) ?? [],
      promotedYouth: youthByClub.get(club.id) ?? [],
      nextMatchNotif,
    });
    // Put explicit retirements & club start notices right at the top
    seasonIncomingNotifications.unshift(...clubStartNotifs);
  }

  const prunedNotifications = mergeAndPruneNotifications(
    state.notifications,
    seasonIncomingNotifications,
    humanClubs.map((c) => c.id)
  );

  return {
    ...state,
    temporadaAtual: nextSeasonYear,
    rodadaAtual: 0,
    janelaAbertaAte: newWindowEnds,
    incomingOffers: (state.incomingOffers ?? []).filter((o) => o.status !== 'pendente'),
    nextIncomingOfferAtMs: computeNextIncomingOfferAtMs(state.clockNowMs, nextSeasonYear + 7),
    clubs: clubsWithTailoredObjectives,
    players: nextPlayers,
    marketPool: nextMarketPool,
    fixtures: newFixtures,
    activeCups: nextActiveCups,
    standingsPreviousOrder: {},
    seasonHistory: [historyEntry, ...state.seasonHistory],
    notifications: prunedNotifications,
    news: [
      {
        id: `news_season_${nextSeasonYear}`,
        rodada: 0,
        categoria: 'Recorde' as const,
        titulo: `Temporada ${nextSeasonYear} iniciada! Brasileirão, Libertadores, Sul-Americana e Copa do Brasil definidos`,
        resumo: `Janela aberta por ${state.config.janelaInicialHoras}h. Elencos e mercado internacional atualizados com novas idades e OVRs.`,
        timestamp: state.clockNowMs,
      },
      ...seasonNewsAdditions,
      ...state.news,
    ].slice(0, 40),
  };
}
