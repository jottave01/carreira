import { MatchEvent, MatchResult } from '../types/domain';

export type LivePlaybackSpeed = 1 | 2 | 8;

/**
 * Calibrated duration per match event so 1x playback is deliberate, fluid,
 * and clearly readable for both teams on the 2D pitch + live narration.
 */
export function getLiveEventDurationMs(ev: MatchEvent, speed: LivePlaybackSpeed): number {
  let base = 2150; // passes & buildup — calm, legible broadcast pace at 1x
  if (ev.tipo === 'goal' || ev.tipo === 'penalty_goal') {
    base = 3600;
  } else if (
    ev.tipo === 'shot_saved' ||
    ev.tipo === 'shot_post' ||
    ev.tipo === 'shot_off' ||
    ev.tipo === 'penalty_awarded' ||
    ev.tipo === 'penalty_missed' ||
    ev.tipo === 'red_card'
  ) {
    base = 2950;
  } else if (ev.tipo === 'cross' || ev.tipo === 'dribble' || ev.tipo === 'corner') {
    base = 2550;
  } else if (
    ev.tipo === 'foul' ||
    ev.tipo === 'yellow_card' ||
    ev.tipo === 'substitution' ||
    ev.tipo === 'tactic_change' ||
    ev.tipo === 'injury'
  ) {
    base = 2350;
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
  visibleShots: MatchResult['shots'];
  visibleHeatmap: MatchResult['heatmapPoints'];
  liveRatings: Record<string, number>;
}

const SHOT_TYPES = new Set<MatchEvent['tipo']>([
  'goal',
  'penalty_goal',
  'shot_saved',
  'shot_post',
  'shot_off',
]);

const ON_TARGET_TYPES = new Set<MatchEvent['tipo']>([
  'goal',
  'penalty_goal',
  'shot_saved',
]);

/**
 * Pure helper that derives live match statistics strictly from events that have
 * ALREADY happened on screen (`visibleEvents`).
 *
 * Guarantees:
 * - At kickoff (before any play has occurred), all match counters are 0,
 *   xG is 0.00, possession is 50% / 50%, shot map & heatmap are empty.
 * - As events unfold, every number matches the live play-by-play 1:1.
 * - At full-time (`isFinished === true`), final values align with `result`.
 */
export function computeLiveMatchStats(
  visibleEvents: MatchEvent[],
  result: MatchResult,
  isFinished: boolean
): LiveMatchDerivedStats {
  const nonKickoffEvents = visibleEvents.filter(
    (ev) => ev.tipo !== 'kickoff' && ev.tipo !== 'tactic_change'
  );
  const started = isFinished || nonKickoffEvents.length > 0;

  if (!started) {
    return {
      started: false,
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
      visibleShots: [],
      visibleHeatmap: [],
      liveRatings: {},
    };
  }

  if (isFinished) {
    return {
      started: true,
      homePosse: result.homeStats.posse,
      awayPosse: result.awayStats.posse,
      homeXg: Number(result.homeStats.xg.toFixed(2)),
      awayXg: Number(result.awayStats.xg.toFixed(2)),
      homeFinalizacoes: result.homeStats.finalizacoes,
      awayFinalizacoes: result.awayStats.finalizacoes,
      homeNoGol: result.homeStats.finalizacoesNoGol,
      awayNoGol: result.awayStats.finalizacoesNoGol,
      homeEscanteios: result.homeStats.escanteios,
      awayEscanteios: result.awayStats.escanteios,
      homeFaltas: result.homeStats.faltas,
      awayFaltas: result.awayStats.faltas,
      homeAmarelos: result.homeStats.amarelos,
      awayAmarelos: result.awayStats.amarelos,
      homeVermelhos: result.homeStats.vermelhos,
      awayVermelhos: result.awayStats.vermelhos,
      visibleShots: result.shots,
      visibleHeatmap: result.heatmapPoints,
      liveRatings: result.playerRatings,
    };
  }

  let homeXg = 0;
  let awayXg = 0;
  let homeFinalizacoes = 0;
  let awayFinalizacoes = 0;
  let homeNoGol = 0;
  let awayNoGol = 0;
  let homeEscanteios = 0;
  let awayEscanteios = 0;
  let homeFaltas = 0;
  let awayFaltas = 0;
  let homeAmarelos = 0;
  let awayAmarelos = 0;
  let homeVermelhos = 0;
  let awayVermelhos = 0;
  let homeBallActions = 0;
  let awayBallActions = 0;

  const liveRatings: Record<string, number> = {};
  const touchRating = (pid: string | undefined, delta: number) => {
    if (!pid) return;
    const base = liveRatings[pid] ?? 6.2;
    liveRatings[pid] = Number(Math.max(4.0, Math.min(9.9, base + delta)).toFixed(1));
  };

  let shotCountVisible = 0;

  for (const ev of visibleEvents) {
    const isHome = ev.lado === 'home';
    const isAway = ev.lado === 'away';

    if (
      ev.tipo === 'pass' ||
      ev.tipo === 'dribble' ||
      ev.tipo === 'cross' ||
      SHOT_TYPES.has(ev.tipo)
    ) {
      if (isHome) homeBallActions += 1;
      else if (isAway) awayBallActions += 1;
    }

    if (SHOT_TYPES.has(ev.tipo)) {
      shotCountVisible += 1;
      const xg = ev.xg ?? 0;
      if (isHome) {
        homeFinalizacoes += 1;
        homeXg += xg;
        if (ON_TARGET_TYPES.has(ev.tipo)) homeNoGol += 1;
      } else if (isAway) {
        awayFinalizacoes += 1;
        awayXg += xg;
        if (ON_TARGET_TYPES.has(ev.tipo)) awayNoGol += 1;
      }

      if (ev.tipo === 'goal' || ev.tipo === 'penalty_goal') {
        touchRating(ev.playerId, 1.1);
        touchRating(ev.secondaryPlayerId, 0.55);
      } else if (ev.tipo === 'shot_saved') {
        touchRating(ev.playerId, 0.2);
        touchRating(ev.secondaryPlayerId, 0.45);
      } else if (ev.tipo === 'shot_post') {
        touchRating(ev.playerId, 0.2);
      }
    } else if (ev.tipo === 'corner') {
      if (isHome) homeEscanteios += 1;
      else if (isAway) awayEscanteios += 1;
    } else if (ev.tipo === 'foul' || ev.tipo === 'penalty_awarded') {
      if (isHome) homeFaltas += 1;
      else if (isAway) awayFaltas += 1;
      if (ev.tipo === 'penalty_awarded') {
        touchRating(ev.playerId, -0.4);
      }
    } else if (ev.tipo === 'yellow_card') {
      if (isHome) {
        homeAmarelos += 1;
        homeFaltas += 1;
      } else if (isAway) {
        awayAmarelos += 1;
        awayFaltas += 1;
      }
      touchRating(ev.playerId, -0.35);
    } else if (ev.tipo === 'red_card') {
      if (isHome) {
        homeVermelhos += 1;
        homeFaltas += 1;
      } else if (isAway) {
        awayVermelhos += 1;
        awayFaltas += 1;
      }
      touchRating(ev.playerId, -1.5);
    } else if (ev.tipo === 'pass' || ev.tipo === 'dribble' || ev.tipo === 'cross') {
      touchRating(ev.playerId, 0.05);
    }
  }

  // Smooth possession: blends 50/50 -> live ball action ratio + final target smoothly as match progresses
  const totalBallActions = homeBallActions + awayBallActions;
  const eventProgress =
    result.events.length > 1
      ? Math.min(1, Math.max(0, (visibleEvents.length - 1) / (result.events.length - 1)))
      : 0;
  let homePosse = 50;
  if (totalBallActions > 0) {
    const rawPct = (homeBallActions / totalBallActions) * 100;
    const blended = 50 * (1 - eventProgress * 0.45) + rawPct * (eventProgress * 0.45);
    const nudged = blended * 0.55 + (50 + (result.homeStats.posse - 50) * eventProgress) * 0.45;
    homePosse = Math.max(25, Math.min(75, Math.round(nudged)));
  }
  const awayPosse = 100 - homePosse;

  // Reveal shots strictly up to how many shot events have actually occurred in visibleEvents
  const visibleShots = result.shots.slice(0, shotCountVisible);
  // Reveal heatmap strictly proportionally to elapsed plays (0 at kickoff)
  const heatmapCount = Math.floor(result.heatmapPoints.length * eventProgress);
  const visibleHeatmap = result.heatmapPoints.slice(0, heatmapCount);

  return {
    started: true,
    homePosse,
    awayPosse,
    homeXg: Number(homeXg.toFixed(2)),
    awayXg: Number(awayXg.toFixed(2)),
    homeFinalizacoes,
    awayFinalizacoes,
    homeNoGol,
    awayNoGol,
    homeEscanteios,
    awayEscanteios,
    homeFaltas,
    awayFaltas,
    homeAmarelos,
    awayAmarelos,
    homeVermelhos,
    awayVermelhos,
    visibleShots,
    visibleHeatmap,
    liveRatings,
  };
}
