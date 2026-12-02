import { Club, Player } from '../types/domain';
import { simulateMatch } from './matchEngine';
import { createRng } from './rng';

export interface CalibrationReport {
  totalMatches: number;
  durationMs: number;
  simulated: {
    goalsPerMatch: number;
    homeWinPct: number;
    drawPct: number;
    awayWinPct: number;
    foulsPerMatch: number;
    yellowsPerMatch: number;
    redsPerMatch: number;
    cornersPerMatch: number;
    shotsPerMatch: number;
  };
  brasileiraoRealBenchmarks: {
    goalsPerMatch: number;
    homeWinPct: number;
    drawPct: number;
    awayWinPct: number;
    foulsPerMatch: number;
    yellowsPerMatch: number;
    redsPerMatch: number;
    cornersPerMatch: number;
    shotsPerMatch: number;
  };
}

export const REAL_BRASILEIRAO_BENCHMARKS = {
  goalsPerMatch: 2.44,
  homeWinPct: 47.8,
  drawPct: 27.1,
  awayWinPct: 25.1,
  foulsPerMatch: 26.5,
  yellowsPerMatch: 4.85,
  redsPerMatch: 0.25,
  cornersPerMatch: 9.8,
  shotsPerMatch: 24.5,
};

export function runCalibrationSimulation(
  clubs: Club[],
  players: Player[],
  totalMatches = 10_000
): CalibrationReport {
  const start = Date.now();
  const rng = createRng(202610000);
  const squadByClub = new Map<string, Player[]>();
  for (const c of clubs) {
    squadByClub.set(
      c.id,
      players.filter((p) => p.clubeId === c.id)
    );
  }

  let goals = 0;
  let homeWins = 0;
  let draws = 0;
  let awayWins = 0;
  let fouls = 0;
  let yellows = 0;
  let reds = 0;
  let corners = 0;
  let shots = 0;

  const cfg = {
    frequenciaLesoes: 35,
    intensidadeFadiga: 55,
    rigorCartoes: 55,
    aleatoriedade: 50,
    nivelBots: 75,
    multiplicadorBilheteria: 1,
  };

  for (let i = 0; i < totalMatches; i++) {
    const hIdx = rng.int(0, clubs.length - 1);
    let aIdx = rng.int(0, clubs.length - 1);
    if (aIdx === hIdx) aIdx = (hIdx + 1) % clubs.length;

    const homeClub = clubs[hIdx];
    const awayClub = clubs[aIdx];

    const res = simulateMatch({
      fixtureId: `cal_${i}`,
      seed: 100000 + i * 7919,
      homeClub,
      awayClub,
      homeSquad: squadByClub.get(homeClub.id) ?? [],
      awaySquad: squadByClub.get(awayClub.id) ?? [],
      config: cfg,
      enableBotLiveAI: false, // faster throughput for 10k Monte Carlo check
    });

    goals += res.homeGoals + res.awayGoals;
    if (res.homeGoals > res.awayGoals) homeWins += 1;
    else if (res.homeGoals < res.awayGoals) awayWins += 1;
    else draws += 1;

    fouls += res.homeStats.faltas + res.awayStats.faltas;
    yellows += res.homeStats.amarelos + res.awayStats.amarelos;
    reds += res.homeStats.vermelhos + res.awayStats.vermelhos;
    corners += res.homeStats.escanteios + res.awayStats.escanteios;
    shots += res.homeStats.finalizacoes + res.awayStats.finalizacoes;
  }

  const durationMs = Date.now() - start;
  return {
    totalMatches,
    durationMs,
    simulated: {
      goalsPerMatch: Number((goals / totalMatches).toFixed(2)),
      homeWinPct: Number(((homeWins / totalMatches) * 100).toFixed(1)),
      drawPct: Number(((draws / totalMatches) * 100).toFixed(1)),
      awayWinPct: Number(((awayWins / totalMatches) * 100).toFixed(1)),
      foulsPerMatch: Number((fouls / totalMatches).toFixed(1)),
      yellowsPerMatch: Number((yellows / totalMatches).toFixed(2)),
      redsPerMatch: Number((reds / totalMatches).toFixed(2)),
      cornersPerMatch: Number((corners / totalMatches).toFixed(1)),
      shotsPerMatch: Number((shots / totalMatches).toFixed(1)),
    },
    brasileiraoRealBenchmarks: REAL_BRASILEIRAO_BENCHMARKS,
  };
}
