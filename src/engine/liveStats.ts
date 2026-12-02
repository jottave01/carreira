import {
  MatchEvent,
  MatchResult,
  MatchTeamStats,
  PlayerMatchStatLine,
} from '../types/domain';

export type LivePlaybackSpeed = 1 | 2 | 8;

/**
 * Calibrated duration per match event so 1x playback is deliberate, fluid,
 * and clearly readable for both teams on the 2D pitch + live narration.
 */
export function getLiveEventDurationMs(ev: MatchEvent, speed: LivePlaybackSpeed): number {
  let base = 2150;
  if (ev.tipo === 'goal' || ev.tipo === 'penalty_goal') {
    base = 3600;
  } else if (
    ev.tipo === 'shot_saved' ||
    ev.tipo === 'shot_post' ||
    ev.tipo === 'shot_off' ||
    ev.tipo === 'block' ||
    ev.tipo === 'penalty_awarded' ||
    ev.tipo === 'penalty_missed' ||
    ev.tipo === 'red_card'
  ) {
    base = 2950;
  } else if (
    ev.tipo === 'cross' ||
    ev.tipo === 'dribble' ||
    ev.tipo === 'corner' ||
    ev.tipo === 'gk_action'
  ) {
    base = 2500;
  } else if (
    ev.tipo === 'tackle' ||
    ev.tipo === 'interception' ||
    ev.tipo === 'clearance' ||
    ev.tipo === 'offside' ||
    ev.tipo === 'throw_in'
  ) {
    base = 2300;
  } else if (
    ev.tipo === 'foul' ||
    ev.tipo === 'yellow_card' ||
    ev.tipo === 'substitution' ||
    ev.tipo === 'tactic_change' ||
    ev.tipo === 'swap_positions' ||
    ev.tipo === 'injury'
  ) {
    base = 2300;
  } else if (
    ev.tipo === 'kickoff' ||
    ev.tipo === 'halftime' ||
    ev.tipo === 'second_half' ||
    ev.tipo === 'fulltime' ||
    ev.tipo === 'added_time'
  ) {
    base = 2200;
  }

  if (speed === 8) return Math.max(165, Math.round(base * 0.11));
  if (speed === 2) return Math.max(540, Math.round(base * 0.45));
  return base;
}

export interface LiveMatchDerivedStats {
  started: boolean;
  homeGoals: number;
  awayGoals: number;
  homePosse: number;
  awayPosse: number;
  homeXg: number;
  awayXg: number;
  homeFinalizacoes: number;
  awayFinalizacoes: number;
  homeNoGol: number;
  awayNoGol: number;
  homeEscanteios: number;
  awayEscanteios: number;
  homeFaltas: number;
  awayFaltas: number;
  homeAmarelos: number;
  awayAmarelos: number;
  homeVermelhos: number;
  awayVermelhos: number;
  homePassesTentados: number;
  awayPassesTentados: number;
  homePassesCertos: number;
  awayPassesCertos: number;
  homePrecisaoPasses: number;
  awayPrecisaoPasses: number;
  homeDribles: number;
  awayDribles: number;
  homeCruzamentos: number;
  awayCruzamentos: number;
  homeDesarmes: number;
  awayDesarmes: number;
  homeInterceptacoes: number;
  awayInterceptacoes: number;
  homeDefesas: number;
  awayDefesas: number;
  homeImpedimentos: number;
  awayImpedimentos: number;
  visibleShots: MatchResult['shots'];
  visibleHeatmap: MatchResult['heatmapPoints'];
  liveRatings: Record<string, number>;
  playerMatchStats: Record<string, PlayerMatchStatLine>;
}

export interface AggregatedMatchOutcome {
  homeGoals: number;
  awayGoals: number;
  homeStats: MatchTeamStats;
  awayStats: MatchTeamStats;
  shots: MatchResult['shots'];
  heatmapPoints: MatchResult['heatmapPoints'];
  liveRatings: Record<string, number>;
  playerMatchStats: Record<string, PlayerMatchStatLine>;
  derived: LiveMatchDerivedStats;
}

const SHOT_TYPES = new Set<MatchEvent['tipo']>([
  'goal',
  'penalty_goal',
  'shot_saved',
  'shot_post',
  'shot_off',
  'penalty_missed',
  'block',
]);

const ON_TARGET_TYPES = new Set<MatchEvent['tipo']>([
  'goal',
  'penalty_goal',
  'shot_saved',
]);

function createEmptyTeamStats(): MatchTeamStats {
  return {
    posse: 50,
    xg: 0,
    finalizacoes: 0,
    finalizacoesNoGol: 0,
    escanteios: 0,
    faltas: 0,
    amarelos: 0,
    vermelhos: 0,
    passesCertos: 0,
    defesas: 0,
    passesTentados: 0,
    precisaoPasses: 0,
    dribles: 0,
    cruzamentos: 0,
    desarmes: 0,
    interceptacoes: 0,
    impedimentos: 0,
  };
}

/**
 * Single Authoritative Event Aggregator.
 * Used BOTH during live match playback (over `visibleEvents`) and by `matchEngine.ts`
 * at match completion to build final `homeStats`, `awayStats`, `shots`, `heatmapPoints`,
 * and `playerMatchStats`. Zero independent shadow math!
 */
export function aggregateMatchEvents(
  events: MatchEvent[],
  options?: {
    homeClubId?: string;
    awayClubId?: string;
    initialRatings?: Record<string, number>;
    legacyFallbackResult?: MatchResult;
    isFinished?: boolean;
  }
): AggregatedMatchOutcome {
  const homeStats = createEmptyTeamStats();
  const awayStats = createEmptyTeamStats();
  const shots: MatchResult['shots'] = [];
  const heatmapPoints: MatchResult['heatmapPoints'] = [];
  const playerMatchStats: Record<string, PlayerMatchStatLine> = {};
  const liveRatings: Record<string, number> = {};

  const nonKickoffEvents = events.filter(
    (ev) =>
      ev.tipo !== 'kickoff' &&
      ev.tipo !== 'tactic_change' &&
      ev.tipo !== 'swap_positions'
  );
  const started = Boolean(options?.isFinished) || nonKickoffEvents.length > 0;

  const ensurePlayerStat = (
    playerId: string | undefined,
    playerName: string | undefined,
    clubId: string
  ): PlayerMatchStatLine | null => {
    if (!playerId) return null;
    if (!playerMatchStats[playerId]) {
      playerMatchStats[playerId] = {
        playerId,
        playerName: playerName ?? 'Jogador',
        clubId,
        passesTentados: 0,
        passesCertos: 0,
        dribles: 0,
        cruzamentos: 0,
        desarmes: 0,
        interceptacoes: 0,
        finalizacoes: 0,
        finalizacoesNoGol: 0,
        gols: 0,
        assistencias: 0,
        defesas: 0,
        faltas: 0,
        amarelos: 0,
        vermelhos: 0,
        xg: 0,
      };
    }
    return playerMatchStats[playerId];
  };

  const touchRating = (pid: string | undefined, delta: number) => {
    if (!pid) return;
    const base = liveRatings[pid] ?? options?.initialRatings?.[pid] ?? 6.3;
    liveRatings[pid] = Number(Math.max(3.5, Math.min(9.9, base + delta)).toFixed(1));
  };

  let homeGoals = 0;
  let awayGoals = 0;
  let homePossSec = 0;
  let awayPossSec = 0;
  let hasStructuredDeltas = false;
  let hasPossessionSec = false;

  for (const ev of events) {
    const isHome = ev.lado === 'home';
    const isAway = ev.lado === 'away';
    const sideStats = isHome ? homeStats : isAway ? awayStats : null;
    const oppStats = isHome ? awayStats : isAway ? homeStats : null;
    const clubId =
      ev.clubId ??
      (isHome ? options?.homeClubId ?? 'home' : options?.awayClubId ?? 'away');
    const oppClubId = isHome
      ? options?.awayClubId ?? 'away'
      : options?.homeClubId ?? 'home';

    // Possession tracking strictly from event possessionSide & possessionDurationSec
    if (
      (ev.possessionSide === 'home' || ev.possessionSide === 'away') &&
      typeof ev.possessionDurationSec === 'number' &&
      ev.possessionDurationSec > 0
    ) {
      hasPossessionSec = true;
      if (ev.possessionSide === 'home') homePossSec += ev.possessionDurationSec;
      else awayPossSec += ev.possessionDurationSec;
    } else if (
      ev.tipo === 'pass' ||
      ev.tipo === 'dribble' ||
      ev.tipo === 'cross' ||
      ev.tipo === 'gk_action' ||
      SHOT_TYPES.has(ev.tipo)
    ) {
      if (isHome) homePossSec += 6;
      else if (isAway) awayPossSec += 6;
    }

    // Heatmap point derived directly from real event location
    if (
      (isHome || isAway) &&
      ev.tipo !== 'kickoff' &&
      ev.tipo !== 'halftime' &&
      ev.tipo !== 'second_half' &&
      ev.tipo !== 'added_time' &&
      ev.tipo !== 'fulltime' &&
      ev.tipo !== 'tactic_change' &&
      ev.tipo !== 'swap_positions' &&
      ev.tipo !== 'substitution'
    ) {
      const pt = ev.destino && (ev.tipo === 'dribble' || ev.tipo === 'pass' || ev.tipo === 'cross')
        ? {
            x: Math.round(((ev.origem.x + ev.destino.x) * 0.5) * 10) / 10,
            y: Math.round(((ev.origem.y + ev.destino.y) * 0.5) * 10) / 10,
          }
        : ev.origem;
      heatmapPoints.push({
        eventId: ev.id,
        playerId: ev.playerId,
        minuto: ev.minuto,
        lado: ev.lado as 'home' | 'away',
        x: pt.x,
        y: pt.y,
        weight: ev.isHighlight ? 1.4 : 1,
      });
    }

    // Structured stat delta aggregation (Authoritative Engine v2026.4.0+)
    if (ev.statDelta) {
      hasStructuredDeltas = true;
      const d = ev.statDelta;
      const target = d.side === 'home' ? homeStats : awayStats;
      const targetClubId =
        d.side === 'home'
          ? options?.homeClubId ?? clubId
          : options?.awayClubId ?? clubId;

      if (d.passAttempted) target.passesTentados = (target.passesTentados ?? 0) + d.passAttempted;
      if (d.passCompleted) target.passesCertos += d.passCompleted;
      if (d.dribble) target.dribles = (target.dribles ?? 0) + d.dribble;
      if (d.cross) target.cruzamentos = (target.cruzamentos ?? 0) + d.cross;
      if (d.tackle) target.desarmes = (target.desarmes ?? 0) + d.tackle;
      if (d.interception) target.interceptacoes = (target.interceptacoes ?? 0) + d.interception;
      if (d.shot) target.finalizacoes += d.shot;
      if (d.shotOnTarget) target.finalizacoesNoGol += d.shotOnTarget;
      if (d.corner) target.escanteios += d.corner;
      if (d.foul) target.faltas += d.foul;
      if (d.yellowCard) target.amarelos += d.yellowCard;
      if (d.redCard) target.vermelhos += d.redCard;
      if (d.offside) target.impedimentos = (target.impedimentos ?? 0) + d.offside;
      if (d.xg) target.xg = Number((target.xg + d.xg).toFixed(2));
      if (d.goal) {
        if (d.side === 'home') homeGoals += d.goal;
        else awayGoals += d.goal;
      }
      if (d.save) {
        const svTarget =
          d.saveSide === 'home'
            ? homeStats
            : d.saveSide === 'away'
              ? awayStats
              : d.side === 'home'
                ? awayStats
                : homeStats;
        svTarget.defesas += d.save;
        const gkId = d.saveGkId ?? ev.secondaryPlayerId ?? ev.playerId;
        const gkClub =
          d.saveSide === 'home'
            ? options?.homeClubId ?? oppClubId
            : options?.awayClubId ?? oppClubId;
        const gkStat = ensurePlayerStat(gkId, ev.secondaryPlayerName ?? ev.playerName, gkClub);
        if (gkStat) gkStat.defesas += d.save;
      }

      const actorStat = ensurePlayerStat(ev.playerId, ev.playerName, targetClubId);
      if (actorStat) {
        if (d.passAttempted) actorStat.passesTentados += d.passAttempted;
        if (d.passCompleted) actorStat.passesCertos += d.passCompleted;
        if (d.dribble) actorStat.dribles += d.dribble;
        if (d.cross) actorStat.cruzamentos += d.cross;
        if (d.tackle) actorStat.desarmes += d.tackle;
        if (d.interception) actorStat.interceptacoes += d.interception;
        if (d.shot) actorStat.finalizacoes += d.shot;
        if (d.shotOnTarget) actorStat.finalizacoesNoGol += d.shotOnTarget;
        if (d.goal) actorStat.gols += d.goal;
        if (d.xg) actorStat.xg = Number((actorStat.xg + d.xg).toFixed(2));
        if (d.foul) actorStat.faltas += d.foul;
        if (d.yellowCard) actorStat.amarelos += d.yellowCard;
        if (d.redCard) actorStat.vermelhos += d.redCard;
      }
      if (d.goal && ev.secondaryPlayerId && ev.secondaryPlayerId !== ev.playerId) {
        const assistStat = ensurePlayerStat(
          ev.secondaryPlayerId,
          ev.secondaryPlayerName,
          targetClubId
        );
        if (assistStat) assistStat.assistencias += d.goal;
      }

      // Shot map entry directly linked to eventId
      if (d.shot && (d.side === 'home' || d.side === 'away')) {
        const outcome: MatchResult['shots'][number]['outcome'] =
          ev.shotOutcome ??
          (ev.tipo === 'goal' || ev.tipo === 'penalty_goal'
            ? 'goal'
            : ev.tipo === 'shot_saved' || ev.playSubType === 'penalty_saved'
              ? 'saved'
              : ev.tipo === 'shot_post'
                ? 'post'
                : ev.tipo === 'block'
                  ? 'blocked'
                  : 'off');
        shots.push({
          eventId: ev.id,
          playId: ev.playId,
          lado: d.side,
          x: ev.origem.x,
          y: ev.origem.y,
          xg: Number((d.xg ?? ev.xg ?? 0).toFixed(2)),
          outcome,
          playerName: ev.playerName ?? 'Atacante',
          minuto: ev.minuto,
        });
      }

      // Ratings derived from real event involvement
      if (ev.tipo === 'goal' || ev.tipo === 'penalty_goal') {
        touchRating(ev.playerId, 1.15);
        if (ev.secondaryPlayerId && ev.secondaryPlayerId !== ev.playerId) {
          touchRating(ev.secondaryPlayerId, 0.55);
        }
      } else if (ev.tipo === 'shot_saved' || ev.playSubType === 'penalty_saved') {
        touchRating(ev.playerId, 0.14);
        touchRating(ev.secondaryPlayerId, 0.48);
      } else if (ev.tipo === 'shot_post') {
        touchRating(ev.playerId, 0.16);
      } else if (ev.tipo === 'tackle' || ev.tipo === 'interception' || ev.tipo === 'block' || ev.tipo === 'clearance') {
        touchRating(ev.playerId, 0.12);
      } else if (ev.tipo === 'yellow_card') {
        touchRating(ev.playerId, -0.35);
      } else if (ev.tipo === 'red_card') {
        touchRating(ev.playerId, -1.65);
      } else if (ev.tipo === 'penalty_awarded') {
        touchRating(ev.playerId, -0.35);
      } else if (ev.tipo === 'pass' && d.passCompleted) {
        touchRating(ev.playerId, 0.04);
      } else if (ev.tipo === 'dribble' || ev.tipo === 'cross') {
        touchRating(ev.playerId, 0.06);
      }
      continue;
    }

    // Legacy fallback (only for pre-2026.4.0 events missing statDelta)
    if (!sideStats || !oppStats) continue;

    if (SHOT_TYPES.has(ev.tipo) && ev.tipo !== 'block') {
      const xg = ev.xg ?? 0;
      sideStats.finalizacoes += 1;
      sideStats.xg = Number((sideStats.xg + xg).toFixed(2));
      const isSavedPenalty =
        ev.tipo === 'penalty_missed' &&
        (ev.playSubType === 'penalty_saved' || !ev.texto?.toLowerCase().includes('fora'));
      if (ON_TARGET_TYPES.has(ev.tipo) || isSavedPenalty) {
        sideStats.finalizacoesNoGol += 1;
      }
      if (ev.tipo === 'shot_saved' || isSavedPenalty) {
        oppStats.defesas += 1;
      }
      if (ev.tipo === 'goal' || ev.tipo === 'penalty_goal') {
        if (isHome) homeGoals += 1;
        else awayGoals += 1;
        touchRating(ev.playerId, 1.1);
        touchRating(ev.secondaryPlayerId, 0.55);
      } else if (ev.tipo === 'shot_saved') {
        touchRating(ev.playerId, 0.2);
        touchRating(ev.secondaryPlayerId, 0.45);
      } else if (ev.tipo === 'shot_post') {
        touchRating(ev.playerId, 0.2);
      }
      shots.push({
        eventId: ev.id,
        playId: ev.playId,
        lado: ev.lado as 'home' | 'away',
        x: ev.origem.x,
        y: ev.origem.y,
        xg: Number(xg.toFixed(2)),
        outcome:
          ev.tipo === 'goal' || ev.tipo === 'penalty_goal'
            ? 'goal'
            : ev.tipo === 'shot_saved' || isSavedPenalty
              ? 'saved'
              : ev.tipo === 'shot_post'
                ? 'post'
                : 'off',
        playerName: ev.playerName ?? 'Atacante',
        minuto: ev.minuto,
      });
    } else if (ev.tipo === 'corner') {
      sideStats.escanteios += 1;
    } else if (ev.tipo === 'foul' || ev.tipo === 'penalty_awarded') {
      sideStats.faltas += 1;
      if (ev.tipo === 'penalty_awarded') touchRating(ev.playerId, -0.4);
    } else if (ev.tipo === 'yellow_card') {
      sideStats.amarelos += 1;
      sideStats.faltas += 1;
      touchRating(ev.playerId, -0.35);
    } else if (ev.tipo === 'red_card') {
      sideStats.vermelhos += 1;
      sideStats.faltas += 1;
      touchRating(ev.playerId, -1.5);
    } else if (ev.tipo === 'pass') {
      sideStats.passesTentados = (sideStats.passesTentados ?? 0) + 1;
      sideStats.passesCertos += 1;
      touchRating(ev.playerId, 0.05);
    } else if (ev.tipo === 'cross') {
      sideStats.cruzamentos = (sideStats.cruzamentos ?? 0) + 1;
      sideStats.passesTentados = (sideStats.passesTentados ?? 0) + 1;
      sideStats.passesCertos += 1;
      touchRating(ev.playerId, 0.05);
    } else if (ev.tipo === 'dribble') {
      sideStats.dribles = (sideStats.dribles ?? 0) + 1;
      touchRating(ev.playerId, 0.05);
    }
  }

  // Finalize pass accuracy %
  const homeAttempted = homeStats.passesTentados ?? 0;
  const awayAttempted = awayStats.passesTentados ?? 0;
  homeStats.precisaoPasses =
    homeAttempted > 0 ? Math.min(100, Math.round((homeStats.passesCertos / homeAttempted) * 100)) : 0;
  awayStats.precisaoPasses =
    awayAttempted > 0 ? Math.min(100, Math.round((awayStats.passesCertos / awayAttempted) * 100)) : 0;

  // Finalize possession purely from elapsed control seconds accumulated so far
  const totalPossSec = homePossSec + awayPossSec;
  if (started && totalPossSec > 0) {
    homeStats.posse = Math.max(20, Math.min(80, Math.round((homePossSec / totalPossSec) * 100)));
    awayStats.posse = 100 - homeStats.posse;
  } else {
    homeStats.posse = 50;
    awayStats.posse = 50;
  }

  // Legacy finished fallback ONLY for pre-2026.4.0 results without structured deltas
  if (
    options?.isFinished &&
    options.legacyFallbackResult &&
    !hasStructuredDeltas &&
    !hasPossessionSec
  ) {
    const leg = options.legacyFallbackResult;
    const derived: LiveMatchDerivedStats = {
      started: true,
      homeGoals: leg.homeGoals,
      awayGoals: leg.awayGoals,
      homePosse: leg.homeStats.posse,
      awayPosse: leg.awayStats.posse,
      homeXg: Number(leg.homeStats.xg.toFixed(2)),
      awayXg: Number(leg.awayStats.xg.toFixed(2)),
      homeFinalizacoes: leg.homeStats.finalizacoes,
      awayFinalizacoes: leg.awayStats.finalizacoes,
      homeNoGol: leg.homeStats.finalizacoesNoGol,
      awayNoGol: leg.awayStats.finalizacoesNoGol,
      homeEscanteios: leg.homeStats.escanteios,
      awayEscanteios: leg.awayStats.escanteios,
      homeFaltas: leg.homeStats.faltas,
      awayFaltas: leg.awayStats.faltas,
      homeAmarelos: leg.homeStats.amarelos,
      awayAmarelos: leg.awayStats.amarelos,
      homeVermelhos: leg.homeStats.vermelhos,
      awayVermelhos: leg.awayStats.vermelhos,
      homePassesTentados: leg.homeStats.passesTentados ?? leg.homeStats.passesCertos,
      awayPassesTentados: leg.awayStats.passesTentados ?? leg.awayStats.passesCertos,
      homePassesCertos: leg.homeStats.passesCertos,
      awayPassesCertos: leg.awayStats.passesCertos,
      homePrecisaoPasses: leg.homeStats.precisaoPasses ?? 0,
      awayPrecisaoPasses: leg.awayStats.precisaoPasses ?? 0,
      homeDribles: leg.homeStats.dribles ?? 0,
      awayDribles: leg.awayStats.dribles ?? 0,
      homeCruzamentos: leg.homeStats.cruzamentos ?? 0,
      awayCruzamentos: leg.awayStats.cruzamentos ?? 0,
      homeDesarmes: leg.homeStats.desarmes ?? 0,
      awayDesarmes: leg.awayStats.desarmes ?? 0,
      homeInterceptacoes: leg.homeStats.interceptacoes ?? 0,
      awayInterceptacoes: leg.awayStats.interceptacoes ?? 0,
      homeDefesas: leg.homeStats.defesas,
      awayDefesas: leg.awayStats.defesas,
      homeImpedimentos: leg.homeStats.impedimentos ?? 0,
      awayImpedimentos: leg.awayStats.impedimentos ?? 0,
      visibleShots: leg.shots,
      visibleHeatmap: leg.heatmapPoints,
      liveRatings: leg.playerRatings,
      playerMatchStats: leg.playerMatchStats ?? playerMatchStats,
    };
    return {
      homeGoals: leg.homeGoals,
      awayGoals: leg.awayGoals,
      homeStats: leg.homeStats,
      awayStats: leg.awayStats,
      shots: leg.shots,
      heatmapPoints: leg.heatmapPoints,
      liveRatings: leg.playerRatings,
      playerMatchStats: leg.playerMatchStats ?? playerMatchStats,
      derived,
    };
  }

  const derived: LiveMatchDerivedStats = started
    ? {
        started: true,
        homeGoals,
        awayGoals,
        homePosse: homeStats.posse,
        awayPosse: awayStats.posse,
        homeXg: Number(homeStats.xg.toFixed(2)),
        awayXg: Number(awayStats.xg.toFixed(2)),
        homeFinalizacoes: homeStats.finalizacoes,
        awayFinalizacoes: awayStats.finalizacoes,
        homeNoGol: homeStats.finalizacoesNoGol,
        awayNoGol: awayStats.finalizacoesNoGol,
        homeEscanteios: homeStats.escanteios,
        awayEscanteios: awayStats.escanteios,
        homeFaltas: homeStats.faltas,
        awayFaltas: awayStats.faltas,
        homeAmarelos: homeStats.amarelos,
        awayAmarelos: awayStats.amarelos,
        homeVermelhos: homeStats.vermelhos,
        awayVermelhos: awayStats.vermelhos,
        homePassesTentados: homeStats.passesTentados ?? 0,
        awayPassesTentados: awayStats.passesTentados ?? 0,
        homePassesCertos: homeStats.passesCertos,
        awayPassesCertos: awayStats.passesCertos,
        homePrecisaoPasses: homeStats.precisaoPasses ?? 0,
        awayPrecisaoPasses: awayStats.precisaoPasses ?? 0,
        homeDribles: homeStats.dribles ?? 0,
        awayDribles: awayStats.dribles ?? 0,
        homeCruzamentos: homeStats.cruzamentos ?? 0,
        awayCruzamentos: awayStats.cruzamentos ?? 0,
        homeDesarmes: homeStats.desarmes ?? 0,
        awayDesarmes: awayStats.desarmes ?? 0,
        homeInterceptacoes: homeStats.interceptacoes ?? 0,
        awayInterceptacoes: awayStats.interceptacoes ?? 0,
        homeDefesas: homeStats.defesas,
        awayDefesas: awayStats.defesas,
        homeImpedimentos: homeStats.impedimentos ?? 0,
        awayImpedimentos: awayStats.impedimentos ?? 0,
        visibleShots: shots,
        visibleHeatmap: heatmapPoints,
        liveRatings,
        playerMatchStats,
      }
    : {
        started: false,
        homeGoals: 0,
        awayGoals: 0,
        homePosse: 50,
        awayPosse: 50,
        homeXg: 0,
        awayXg: 0,
        homeFinalizacoes: 0,
        awayFinalizacoes: 0,
        homeNoGol: 0,
        awayNoGol: 0,
        homeEscanteios: 0,
        awayEscanteios: 0,
        homeFaltas: 0,
        awayFaltas: 0,
        homeAmarelos: 0,
        awayAmarelos: 0,
        homeVermelhos: 0,
        awayVermelhos: 0,
        homePassesTentados: 0,
        awayPassesTentados: 0,
        homePassesCertos: 0,
        awayPassesCertos: 0,
        homePrecisaoPasses: 0,
        awayPrecisaoPasses: 0,
        homeDribles: 0,
        awayDribles: 0,
        homeCruzamentos: 0,
        awayCruzamentos: 0,
        homeDesarmes: 0,
        awayDesarmes: 0,
        homeInterceptacoes: 0,
        awayInterceptacoes: 0,
        homeDefesas: 0,
        awayDefesas: 0,
        homeImpedimentos: 0,
        awayImpedimentos: 0,
        visibleShots: [],
        visibleHeatmap: [],
        liveRatings: {},
        playerMatchStats: {},
      };

  return {
    homeGoals,
    awayGoals,
    homeStats,
    awayStats,
    shots,
    heatmapPoints,
    liveRatings,
    playerMatchStats,
    derived,
  };
}

/**
 * Pure helper that derives live match statistics strictly from events that have
 * ALREADY happened on screen (`visibleEvents`).
 */
export function computeLiveMatchStats(
  visibleEvents: MatchEvent[],
  result: MatchResult,
  isFinished: boolean
): LiveMatchDerivedStats {
  return aggregateMatchEvents(visibleEvents, {
    homeClubId: result.homeClubId,
    awayClubId: result.awayClubId,
    legacyFallbackResult: result,
    isFinished,
  }).derived;
}
