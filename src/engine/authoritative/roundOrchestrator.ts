import {
  CareerConfig,
  CareerState,
  Club,
  Fixture,
  MatchCommand,
  MatchEvent,
  MatchResult,
  NewsItem,
  Player,
} from '../../types/domain';
import { formatBRL } from '../../design/tokens';
import { choosePreMatchBotTactics } from '../../services/aiTacticsService';
import { advanceToNextSeason, applyRoundResultsToCareer } from '../careerSimulation';
import {
  applyLiveCupFixturesToSeasonCups,
  buildPendingCupLiveFixturesForRound,
  getOrBuildSeasonCups,
  resolveAnyClubAndSquadForLiveMatch,
} from '../continentalCups';
import { autoPickLineup } from '../formations';
import {
  computeAwayMatchLogisticsCost,
  computeHomeStadiumMaintenanceCost,
} from '../matchEconomy';
import { simulateMatch } from '../matchEngine';
import {
  compareMatchCommands,
  computeCurrentCommandInstant,
  toMatchTotalSeconds,
} from '../matchEvents';
import { buildMatchTimeline, computeClockDerivedPlayhead } from '../../online/liveMatchTimeline';
import { mergeAndPruneNotifications } from '../notifications';
import { FINANCE_LEDGER_MAX_RECORDS, settleCupPrizesAndTrophies } from '../prizeEconomy';
import { computeStandings } from '../schedule';
import {
  isTransferWindowOpenForBots,
  runIntelligentBotTransferStep,
} from '../transferNegotiation';
import { computeCanonicalStateHash, extractMatchScoreline } from './stateHash';

const BRT_OFFSET_MS = -3 * 3600_000;

function parseClockTime(hhmm: string): { h: number; m: number } {
  const [hStr, mStr] = (hhmm || '19:00').split(':');
  return {
    h: Math.max(0, Math.min(23, parseInt(hStr || '19', 10) || 19)),
    m: Math.max(0, Math.min(59, parseInt(mStr || '0', 10) || 0)),
  };
}

/**
 * Computes the next authoritative scheduled round timestamp strictly after `afterMs`.
 */
export function computeNextRoundAtMs(
  state: CareerState,
  afterMs: number
): number | null {
  if (state.rodadaAtual >= 38) return null;
  const targetRound = state.rodadaAtual + 1;
  const upcoming = state.fixtures.find(
    (f) => f.rodada === targetRound && f.status === 'agendado'
  );
  if (upcoming && upcoming.scheduledAt > afterMs) {
    return upcoming.scheduledAt;
  }

  const slot1 = parseClockTime(state.config.horarioRodada1);
  const slot2 = parseClockTime(state.config.horarioRodada2);
  const brtNow = new Date(afterMs + BRT_OFFSET_MS);
  const baseMidnightUtc = Date.UTC(
    brtNow.getUTCFullYear(),
    brtNow.getUTCMonth(),
    brtNow.getUTCDate()
  );

  for (let dayOffset = 0; dayOffset <= 3; dayOffset++) {
    const candidates = [
      baseMidnightUtc +
        dayOffset * 24 * 3600_000 +
        (slot1.h * 60 + slot1.m) * 60_000 -
        BRT_OFFSET_MS,
      baseMidnightUtc +
        dayOffset * 24 * 3600_000 +
        (slot2.h * 60 + slot2.m) * 60_000 -
        BRT_OFFSET_MS,
    ].sort((a, b) => a - b);

    for (const ts of candidates) {
      if (ts > afterMs + 30_000) {
        return ts;
      }
    }
  }
  return afterMs + 12 * 3600_000;
}

/**
 * Locks a human club's lineup at kickoff, deterministically replacing any injured,
 * suspended, or transferred starters without altering formation or game model.
 */
export function lockLineupForKickoff(club: Club, squad: Player[]): Club {
  const byId = new Map(squad.map((p) => [p.id, p]));
  const isAvailable = (p: Player | undefined) =>
    Boolean(p && p.lesaoRodadas === 0 && p.suspensoRodadas === 0);

  const validStarters = club.tatica.titulares.filter((id) =>
    isAvailable(byId.get(id))
  );
  const validBench = club.tatica.banco.filter(
    (id) => isAvailable(byId.get(id)) && !validStarters.includes(id)
  );

  const targetCount = Math.min(11, squad.filter((p) => isAvailable(p)).length);
  if (validStarters.length >= targetCount) {
    return {
      ...club,
      tatica: {
        ...club.tatica,
        titulares: validStarters.slice(0, 11),
        banco: validBench.slice(0, 12),
      },
    };
  }

  const used = new Set(validStarters);
  const filledStarters = [...validStarters];
  // First promote eligible bench players, then remaining eligible squad players ordered by overall/id
  for (const bid of validBench) {
    if (filledStarters.length >= targetCount) break;
    filledStarters.push(bid);
    used.add(bid);
  }
  if (filledStarters.length < targetCount) {
    const auto = autoPickLineup(
      squad.filter((p) => isAvailable(p)),
      club.tatica.formacao
    );
    for (const aid of [...auto.titulares, ...auto.banco]) {
      if (filledStarters.length >= targetCount) break;
      if (!used.has(aid)) {
        filledStarters.push(aid);
        used.add(aid);
      }
    }
  }

  return {
    ...club,
    tatica: {
      ...club.tatica,
      titulares: filledStarters,
      banco: squad
        .filter((p) => isAvailable(p) && !used.has(p.id))
        .sort((a, b) => b.overall - a.overall || a.id.localeCompare(b.id))
        .slice(0, 12)
        .map((p) => p.id),
    },
  };
}

function buildEffectiveClubForMatch(
  club: Club,
  squad: Player[],
  opponent: Club,
  opponentSquad: Player[],
  isHome: boolean,
  config: CareerConfig
): Club {
  if (club.ownerId === null) {
    return {
      ...club,
      tatica: choosePreMatchBotTactics(
        club,
        squad,
        opponent,
        opponentSquad,
        isHome,
        config.nivelBots
      ),
    };
  }
  return lockLineupForKickoff(club, squad);
}

export interface CompactRoundFixtureSummary {
  id: string;
  h: string;
  a: string;
  scoreline: Array<[number, number, number]>;
  replayPath: string;
  comp?: string;
  stage?: string;
}

export interface RoundStartedEventPayload {
  mode: 'cup' | 'league';
  round: number;
  kickoffAt: number;
  fixtures: CompactRoundFixtureSummary[];
}

export interface RoundFinishedEventPayload {
  mode: 'cup' | 'league';
  round: number;
  results: Array<{
    id: string;
    h: string;
    a: string;
    hg: number;
    ag: number;
  }>;
  stateHash: string;
  nextRoundAt: number | null;
  newsCount: number;
}

export interface AuthoritativeRoundSimulationOutput {
  mode: 'cup' | 'league';
  round: number;
  kickoffAt: number;
  settledState: CareerState;
  stateHash: string;
  nextRoundAt: number | null;
  fixtureReplays: Record<string, MatchResult>;
  roundStartedPayload: RoundStartedEventPayload;
  roundFinishedPayload: RoundFinishedEventPayload;
  generatedNews: NewsItem[];
}

/**
 * Runs one authoritative matchday purely and deterministically:
 * - Resolves Cup/Continental matchday first when pending for `roundNumber` (same priority as CareerContext)
 * - Simulates all matchday fixtures using fixture seeds
 * - Settles standings/economy/cups/news/bot transfers
 * - Produces compact <=4KB event payloads + full MatchResult replays for Storage
 */
export function simulateAuthoritativeRound(
  state: CareerState,
  params: {
    nowMs: number;
    kickoffAtMs?: number;
    roundNumber?: number;
  }
): AuthoritativeRoundSimulationOutput {
  const { nowMs } = params;
  const nextRound = params.roundNumber ?? state.rodadaAtual + 1;
  const kickoffAt = params.kickoffAtMs ?? nowMs;
  const careerId = state.config.id;
  const prevNewsIds = new Set(state.news.map((n) => n.id));

  const currentStandings = computeStandings(state.clubs, state.fixtures);
  const rankByClub = new Map<string, number>();
  currentStandings.forEach((row, idx) => rankByClub.set(row.clubId, idx + 1));
  const humanClubIds = new Set(
    state.clubs.filter((c) => c.ownerId !== null).map((c) => c.id)
  );

  const { effectiveCups, cupFixtures } = buildPendingCupLiveFixturesForRound({
    temporadaAtual: state.temporadaAtual,
    rodadaAtual: state.rodadaAtual,
    roundNumber: nextRound,
    clubs: state.clubs,
    players: state.players,
    fixtures: state.fixtures,
    activeCups: state.activeCups,
    careerId,
    fallbackNowMs: nowMs,
  });

  const shouldRunCupFirst =
    cupFixtures.length > 0 &&
    (humanClubIds.size === 0 ||
      cupFixtures.some(
        (f) => humanClubIds.has(f.homeClubId) || humanClubIds.has(f.awayClubId)
      ));

  const fixtureReplays: Record<string, MatchResult> = {};

  if (shouldRunCupFirst) {
    const simulatedCupFixtures: Fixture[] = cupFixtures.map((f) => {
      const homeResolved = resolveAnyClubAndSquadForLiveMatch(
        f.homeClubId,
        state.clubs,
        state.players,
        effectiveCups,
        state.temporadaAtual
      );
      const awayResolved = resolveAnyClubAndSquadForLiveMatch(
        f.awayClubId,
        state.clubs,
        state.players,
        effectiveCups,
        state.temporadaAtual
      );
      if (!homeResolved || !awayResolved) {
        return { ...f, status: 'ao_vivo' as const };
      }

      const effHome = buildEffectiveClubForMatch(
        homeResolved.club,
        homeResolved.squad,
        awayResolved.club,
        awayResolved.squad,
        true,
        state.config
      );
      const effAway = buildEffectiveClubForMatch(
        awayResolved.club,
        awayResolved.squad,
        homeResolved.club,
        homeResolved.squad,
        false,
        state.config
      );

      const result = simulateMatch({
        fixtureId: f.id,
        seed: f.seed,
        homeClub: effHome,
        awayClub: effAway,
        homeSquad: homeResolved.squad,
        awaySquad: awayResolved.squad,
        config: state.config,
        commands: state.liveCommands[f.id] ?? [],
        homeRank: rankByClub.get(effHome.id) ?? 6,
        awayRank: rankByClub.get(effAway.id) ?? 6,
        roundNumber: nextRound,
        competitionId: f.competitionId,
        stageLabel: f.stageLabel,
      });
      fixtureReplays[f.id] = result;
      return { ...f, status: 'encerrado' as const, result };
    });

    const baseCups = getOrBuildSeasonCups({
      temporadaAtual: state.temporadaAtual,
      rodadaAtual: state.rodadaAtual,
      clubs: state.clubs,
      players: state.players,
      activeCups: effectiveCups,
    });
    const updatedCups = applyLiveCupFixturesToSeasonCups(
      baseCups,
      nextRound,
      simulatedCupFixtures,
      state.clubs,
      state.players
    );

    const clubsWithGate = state.clubs.map((club) => {
      const playedCupMatch = simulatedCupFixtures.find(
        (f) => f.homeClubId === club.id || f.awayClubId === club.id
      );
      if (!playedCupMatch?.result) return club;
      const isHome = playedCupMatch.homeClubId === club.id;
      const revenue = isHome
        ? playedCupMatch.result.bilheteriaEstimada
        : playedCupMatch.result.cotaTvVisitante ?? 350_000;
      const compLabel = `${playedCupMatch.competitionName ?? 'Copa'} · ${
        playedCupMatch.stageLabel ?? `Rodada ${nextRound}`
      }`;
      const maintOrLogistics = isHome
        ? playedCupMatch.result.custoManutencaoEstadio ??
          computeHomeStadiumMaintenanceCost({
            homeClub: club,
            bilheteriaBruta: revenue,
            publicoPresente: playedCupMatch.result.publicoPresente,
            competitionId: playedCupMatch.competitionId,
          })
        : computeAwayMatchLogisticsCost({
            awayClub: club,
            competitionId: playedCupMatch.competitionId,
          });
      return {
        ...club,
        caixa: club.caixa + revenue - maintOrLogistics,
        financasHistorico: [
          {
            id: `fin_cup_${playedCupMatch.id}_${club.id}`,
            temporada: state.temporadaAtual,
            rodada: nextRound,
            categoria: (isHome ? 'Bilheteria' : 'TV') as 'Bilheteria' | 'TV',
            tipo: 'receita' as const,
            valor: revenue,
            descricao: isHome
              ? `${compLabel} (${club.estadio} · líquido ${formatBRL(revenue - maintOrLogistics, true)} após manutenção)`
              : compLabel,
            timestamp: nowMs,
          },
          {
            id: `fin_cup_maint_${playedCupMatch.id}_${club.id}`,
            temporada: state.temporadaAtual,
            rodada: nextRound,
            categoria: 'Infraestrutura' as const,
            tipo: 'despesa' as const,
            valor: maintOrLogistics,
            descricao: isHome
              ? `Manutenção e operação · ${club.estadio} (retirado da bilheteria · ${compLabel})`
              : `Logística e viagem de delegação (Visitante · ${compLabel})`,
            timestamp: nowMs,
          },
          ...club.financasHistorico,
        ].slice(0, FINANCE_LEDGER_MAX_RECORDS),
      };
    });

    const cupSettlement = settleCupPrizesAndTrophies({
      clubs: clubsWithGate,
      activeCups: updatedCups,
      temporadaAtual: state.temporadaAtual,
      roundNumber: nextRound,
      clockNowMs: nowMs,
    });

    const nextNotifications =
      cupSettlement.notifications.length > 0
        ? mergeAndPruneNotifications(
            state.notifications,
            cupSettlement.notifications,
            Array.from(humanClubIds)
          )
        : state.notifications;

    const settledState: CareerState = {
      ...state,
      clockNowMs: Math.max(state.clockNowMs, nowMs),
      clubs: cupSettlement.clubs,
      activeCups: cupSettlement.activeCups,
      liveCupFixtures: [],
      activeMatchFixtureId: null,
      liveMatchStartedAtMs: null,
      notifications: nextNotifications,
      news:
        cupSettlement.news.length > 0
          ? [...cupSettlement.news, ...state.news].slice(0, 40)
          : state.news,
      stateRevision: (state.stateRevision ?? 1) + 1,
    };

    const nextRoundAt = computeNextRoundAtMs(settledState, kickoffAt);
    const stateHash = computeCanonicalStateHash(settledState);
    const generatedNews = settledState.news.filter((n) => !prevNewsIds.has(n.id));

    return {
      mode: 'cup',
      round: nextRound,
      kickoffAt,
      settledState,
      stateHash,
      nextRoundAt,
      fixtureReplays,
      roundStartedPayload: {
        mode: 'cup',
        round: nextRound,
        kickoffAt,
        fixtures: simulatedCupFixtures
          .filter((f) => f.result)
          .map((f) => ({
            id: f.id,
            h: f.homeClubId,
            a: f.awayClubId,
            scoreline: extractMatchScoreline(f.result!),
            replayPath: `fixtures/${careerId}/${f.id}.json.gz`,
            comp: f.competitionId,
            stage: f.stageLabel,
          })),
      },
      roundFinishedPayload: {
        mode: 'cup',
        round: nextRound,
        results: simulatedCupFixtures
          .filter((f) => f.result)
          .map((f) => ({
            id: f.id,
            h: f.homeClubId,
            a: f.awayClubId,
            hg: f.result!.homeGoals,
            ag: f.result!.awayGoals,
          })),
        stateHash,
        nextRoundAt,
        newsCount: generatedNews.length,
      },
      generatedNews,
    };
  }

  // Standard Brasileirão League Round
  const roundFixtures = state.fixtures.filter((f) => f.rodada === nextRound);
  if (roundFixtures.length === 0) {
    throw new Error(`Nenhuma partida agendada para a Rodada ${nextRound}.`);
  }

  const results = new Map<string, MatchResult>();
  for (const f of roundFixtures) {
    const homeClub = state.clubs.find((c) => c.id === f.homeClubId);
    const awayClub = state.clubs.find((c) => c.id === f.awayClubId);
    if (!homeClub || !awayClub) continue;
    const homeSquad = state.players.filter((p) => p.clubeId === homeClub.id);
    const awaySquad = state.players.filter((p) => p.clubeId === awayClub.id);
    const effHome = buildEffectiveClubForMatch(
      homeClub,
      homeSquad,
      awayClub,
      awaySquad,
      true,
      state.config
    );
    const effAway = buildEffectiveClubForMatch(
      awayClub,
      awaySquad,
      homeClub,
      homeSquad,
      false,
      state.config
    );

    const res = simulateMatch({
      fixtureId: f.id,
      seed: f.seed,
      homeClub: effHome,
      awayClub: effAway,
      homeSquad,
      awaySquad,
      config: state.config,
      commands: state.liveCommands[f.id] ?? [],
      homeRank: rankByClub.get(homeClub.id) ?? 10,
      awayRank: rankByClub.get(awayClub.id) ?? 10,
      roundNumber: nextRound,
    });
    results.set(f.id, res);
    fixtureReplays[f.id] = res;
  }

  let progressed = applyRoundResultsToCareer(
    {
      ...state,
      clockNowMs: Math.max(state.clockNowMs, nowMs),
      liveCupFixtures: [],
      activeMatchFixtureId: null,
      liveMatchStartedAtMs: null,
    },
    nextRound,
    results
  );

  if (isTransferWindowOpenForBots(progressed)) {
    progressed = runIntelligentBotTransferStep(progressed, {
      maxOpenAuctions: 2,
      maxBids: 1,
      maxConcurrentBotAuctions: 12,
      seedOffset: nextRound,
    });
  }

  const settledState: CareerState = {
    ...progressed,
    stateRevision: (state.stateRevision ?? 1) + 1,
  };

  const nextRoundAt = computeNextRoundAtMs(settledState, kickoffAt);
  const stateHash = computeCanonicalStateHash(settledState);
  const generatedNews = settledState.news.filter((n) => !prevNewsIds.has(n.id));

  return {
    mode: 'league',
    round: nextRound,
    kickoffAt,
    settledState,
    stateHash,
    nextRoundAt,
    fixtureReplays,
    roundStartedPayload: {
      mode: 'league',
      round: nextRound,
      kickoffAt,
      fixtures: roundFixtures
        .filter((f) => results.has(f.id))
        .map((f) => {
          const r = results.get(f.id)!;
          return {
            id: f.id,
            h: f.homeClubId,
            a: f.awayClubId,
            scoreline: extractMatchScoreline(r),
            replayPath: '',
          };
        }),
    },
    roundFinishedPayload: {
      mode: 'league',
      round: nextRound,
      results: roundFixtures
        .filter((f) => results.has(f.id))
        .map((f) => {
          const r = results.get(f.id)!;
          return {
            id: f.id,
            h: f.homeClubId,
            a: f.awayClubId,
            hg: r.homeGoals,
            ag: r.awayGoals,
          };
        }),
      stateHash,
      nextRoundAt,
      newsCount: generatedNews.length,
    },
    generatedNews,
  };
}

/**
 * Reconstructs a live match result deterministically on-demand from `CareerState` + `commands`
 * using the exact same pure seed and tactics logic as the authoritative server (0 Storage replays needed).
 */
export function simulateDeterministicLiveFixture(
  state: CareerState,
  fixtureId: string,
  commands: MatchCommand[] = []
): MatchResult | null {
  const fixture =
    state.liveCupFixtures?.find((f) => f.id === fixtureId) ??
    state.fixtures.find((f) => f.id === fixtureId);

  if (!fixture) return null;

  const homeResolved = resolveAnyClubAndSquadForLiveMatch(
    fixture.homeClubId,
    state.clubs,
    state.players,
    state.activeCups,
    state.temporadaAtual
  );
  const awayResolved = resolveAnyClubAndSquadForLiveMatch(
    fixture.awayClubId,
    state.clubs,
    state.players,
    state.activeCups,
    state.temporadaAtual
  );
  if (!homeResolved || !awayResolved) return null;

  const effHome = buildEffectiveClubForMatch(
    homeResolved.club,
    homeResolved.squad,
    awayResolved.club,
    awayResolved.squad,
    true,
    state.config
  );
  const effAway = buildEffectiveClubForMatch(
    awayResolved.club,
    awayResolved.squad,
    homeResolved.club,
    homeResolved.squad,
    false,
    state.config
  );

  const standings = computeStandings(state.clubs, state.fixtures);
  const rankByClub = new Map<string, number>();
  standings.forEach((row, idx) => rankByClub.set(row.clubId, idx + 1));

  const sorted = [...commands].sort(compareMatchCommands);
  return simulateMatch({
    fixtureId: fixture.id,
    seed: fixture.seed,
    homeClub: effHome,
    awayClub: effAway,
    homeSquad: homeResolved.squad,
    awaySquad: awayResolved.squad,
    config: state.config,
    commands: sorted,
    homeRank: rankByClub.get(effHome.id) ?? 10,
    awayRank: rankByClub.get(effAway.id) ?? 10,
    roundNumber: fixture.rodada,
    competitionId: fixture.competitionId,
    stageLabel: fixture.stageLabel,
  });
}

/**
 * Validates and snaps a requested `(minuto, segundo)` command instant against the authoritative
 * server timeline clock so network latency never applies a command in the past.
 */
export function resolveAuthoritativeCommandInstant(
  events: MatchEvent[],
  requestedMinute: number,
  requestedSecond = 0,
  elapsedMs?: number | null
): {
  minuto: number;
  segundo: number;
  clamped: boolean;
} {
  const reqMin = Math.max(1, Math.min(120, Math.floor(requestedMinute)));
  const reqSec = Math.max(0, Math.min(59, Math.floor(requestedSecond)));

  if (
    typeof elapsedMs !== 'number' ||
    !Number.isFinite(elapsedMs) ||
    elapsedMs <= 0 ||
    events.length === 0
  ) {
    return { minuto: reqMin, segundo: reqSec, clamped: false };
  }

  const timeline = buildMatchTimeline(events);
  const playhead = computeClockDerivedPlayhead(timeline, elapsedMs);
  let safeInstant: { minuto: number; segundo: number };

  if (playhead.halftimeSecondsLeft !== null && playhead.halftimeSecondsLeft > 0) {
    safeInstant = { minuto: 45, segundo: 59 };
  } else {
    const curEv = events[Math.min(playhead.index, events.length - 1)];
    const nextEv =
      playhead.index + 1 < events.length ? events[playhead.index + 1] : null;
    if (curEv?.tipo === 'penalty_awarded') {
      const paired = events
        .slice(playhead.index + 1)
        .find(
          (e) =>
            (curEv.playId && e.playId === curEv.playId) ||
            e.tipo === 'penalty_goal' ||
            e.tipo === 'penalty_missed'
        );
      if (paired) {
        safeInstant = {
          minuto: Math.max(1, Math.floor(paired.minuto)),
          segundo: Math.min(59, Math.max(0, Math.floor(paired.segundo ?? 0) + 1)),
        };
      } else {
        safeInstant = computeCurrentCommandInstant(
          curEv,
          nextEv,
          playhead.progress,
          false
        );
      }
    } else {
      safeInstant = computeCurrentCommandInstant(
        curEv,
        nextEv,
        playhead.progress,
        false
      );
    }
  }

  const reqTotal = toMatchTotalSeconds(reqMin, reqSec);
  const safeTotal = toMatchTotalSeconds(safeInstant.minuto, safeInstant.segundo);
  if (reqTotal < safeTotal) {
    return {
      minuto: safeInstant.minuto,
      segundo: safeInstant.segundo,
      clamped: true,
    };
  }
  return { minuto: reqMin, segundo: reqSec, clamped: false };
}

/**
 * Recalculates only the tail (`(minuto, segundo) >= command`) of a live fixture,
 * keeping all goals and events strictly before that instant immutable.
 */
export function recalculateMatchTail(
  state: CareerState,
  params: {
    fixtureId: string;
    command: MatchCommand;
    existingCommands: MatchCommand[];
    currentResult?: MatchResult;
    rev: number;
  }
): {
  updatedResult: MatchResult;
  tailEvents: MatchEvent[];
  scoreline: Array<[number, number, number]>;
  fixtureRevPayload: {
    fixtureId: string;
    fromMinute: number;
    fromSecond: number;
    commandId?: string;
    commandSeq?: number;
    command: MatchCommand;
    rev: number;
    scoreline: Array<[number, number, number]>;
    homeGoals: number;
    awayGoals: number;
    replayPath: string;
  };
} {
  const { fixtureId, command, existingCommands, currentResult, rev } = params;
  const fixture =
    state.liveCupFixtures?.find((f) => f.id === fixtureId) ??
    state.fixtures.find((f) => f.id === fixtureId);

  if (!fixture) {
    throw new Error(`Partida ${fixtureId} não encontrada.`);
  }

  const filteredExisting = command.id
    ? existingCommands.filter((c) => c.id !== command.id)
    : existingCommands;
  const basePreviousResult =
    currentResult ??
    (fixture.result && fixture.result.events.length > 0 ? fixture.result : undefined) ??
    simulateDeterministicLiveFixture(state, fixtureId, filteredExisting) ??
    undefined;

  const homeResolved = resolveAnyClubAndSquadForLiveMatch(
    fixture.homeClubId,
    state.clubs,
    state.players,
    state.activeCups,
    state.temporadaAtual
  );
  const awayResolved = resolveAnyClubAndSquadForLiveMatch(
    fixture.awayClubId,
    state.clubs,
    state.players,
    state.activeCups,
    state.temporadaAtual
  );
  if (!homeResolved || !awayResolved) {
    throw new Error(`Elencos da partida ${fixtureId} não resolvidos.`);
  }

  const nextCmds = [...filteredExisting, command].sort(compareMatchCommands);
  const effHome = buildEffectiveClubForMatch(
    homeResolved.club,
    homeResolved.squad,
    awayResolved.club,
    awayResolved.squad,
    true,
    state.config
  );
  const effAway = buildEffectiveClubForMatch(
    awayResolved.club,
    awayResolved.squad,
    homeResolved.club,
    homeResolved.squad,
    false,
    state.config
  );

  const standings = computeStandings(state.clubs, state.fixtures);
  const rankByClub = new Map<string, number>();
  standings.forEach((row, idx) => rankByClub.set(row.clubId, idx + 1));

  const cutMinute = command.minuto;
  const cutSecond = command.segundo ?? 0;

  const updatedResult = simulateMatch({
    fixtureId: fixture.id,
    seed: fixture.seed,
    homeClub: effHome,
    awayClub: effAway,
    homeSquad: homeResolved.squad,
    awaySquad: awayResolved.squad,
    config: state.config,
    commands: nextCmds,
    previousResult: basePreviousResult,
    resimulateFromMinute: cutMinute,
    resimulateFromSecond: cutSecond,
    homeRank: rankByClub.get(effHome.id) ?? 10,
    awayRank: rankByClub.get(effAway.id) ?? 10,
    roundNumber: fixture.rodada,
    competitionId: fixture.competitionId,
    stageLabel: fixture.stageLabel,
  });

  const cutTotalSec = toMatchTotalSeconds(cutMinute, cutSecond);
  const tailEvents = updatedResult.events.filter((e) => {
    const evSec = toMatchTotalSeconds(e.minuto, e.segundo);
    if (cutSecond < 59) return evSec >= cutTotalSec;
    return (
      evSec > cutTotalSec ||
      (e.minuto === cutMinute &&
        (e.segundo ?? 0) === 59 &&
        e.tacticalChange?.source === 'human')
    );
  });
  const scoreline = extractMatchScoreline(updatedResult);

  return {
    updatedResult,
    tailEvents,
    scoreline,
    fixtureRevPayload: {
      fixtureId,
      fromMinute: cutMinute,
      fromSecond: cutSecond,
      commandId: command.id,
      commandSeq: command.commandSeq,
      command,
      rev,
      scoreline,
      homeGoals: updatedResult.homeGoals,
      awayGoals: updatedResult.awayGoals,
      replayPath: '',
    },
  };
}

/**
 * Authoritative end-of-season progression, promotion/relegation, youth intake,
 * new calendar generation, and deterministic opening bot market step.
 */
export function runAuthoritativeSeasonRollover(
  state: CareerState,
  params: { nowMs: number }
): {
  nextState: CareerState;
  stateHash: string;
  nextRoundAt: number | null;
  seasonStartedPayload: {
    temporada: number;
    stateHash: string;
    nextRoundAt: number | null;
  };
} {
  if (state.rodadaAtual < 38) {
    throw new Error(
      `Temporada só pode virar após a Rodada 38 (atual: ${state.rodadaAtual}).`
    );
  }

  const syncedInput: CareerState = {
    ...state,
    clockNowMs: Math.max(state.clockNowMs, params.nowMs),
  };
  const next = advanceToNextSeason(syncedInput);
  const withBots = runIntelligentBotTransferStep(next, {
    maxOpenAuctions: 3,
    maxBids: 1,
    maxConcurrentBotAuctions: 12,
    seedOffset: next.temporadaAtual,
  });

  const nextState: CareerState = {
    ...withBots,
    stateRevision: (state.stateRevision ?? 1) + 1,
  };
  const nextRoundAt = computeNextRoundAtMs(nextState, nextState.clockNowMs);
  const stateHash = computeCanonicalStateHash(nextState);

  return {
    nextState,
    stateHash,
    nextRoundAt,
    seasonStartedPayload: {
      temporada: nextState.temporadaAtual,
      stateHash,
      nextRoundAt,
    },
  };
}
