import { CareerConfig, Club, Fixture, StandingRow } from '../types/domain';
import { hashString } from './rng';

function parseClockTime(hhmm: string): { h: number; m: number } {
  const [hStr, mStr] = hhmm.split(':');
  return {
    h: Math.max(0, Math.min(23, parseInt(hStr || '19', 10) || 19)),
    m: Math.max(0, Math.min(59, parseInt(mStr || '0', 10) || 0)),
  };
}

export const BRT_TIMEZONE = 'America/Sao_Paulo' as const;
const BRT_OFFSET_MS = -3 * 3600_000; // America/Sao_Paulo (UTC-3, no DST since 2019)

/**
 * Formats a UTC timestamp in fixed Brasília time (America/Sao_Paulo, UTC-3),
 * independent of the user's browser or server OS timezone.
 */
export function formatScheduledTimeBRT(ms: number): { dateLabel: string; timeLabel: string; fullLabel: string } {
  const brt = new Date(ms + BRT_OFFSET_MS);
  const dd = String(brt.getUTCDate()).padStart(2, '0');
  const mm = String(brt.getUTCMonth() + 1).padStart(2, '0');
  const hh = String(brt.getUTCHours()).padStart(2, '0');
  const min = String(brt.getUTCMinutes()).padStart(2, '0');
  return {
    dateLabel: `${dd}/${mm}`,
    timeLabel: `${hh}:${min}`,
    fullLabel: `${dd}/${mm} às ${hh}:${min} (BRT)`,
  };
}

/**
 * Compact Brasília clock display: "DD/MM, HH:mm" (or without comma when compact).
 */
export function formatClockShortBRT(ms: number, compact = false): string {
  const { dateLabel, timeLabel } = formatScheduledTimeBRT(ms);
  return compact ? `${dateLabel} ${timeLabel} BRT` : `${dateLabel}, ${timeLabel} BRT`;
}

/**
 * Full Brasília date and time display: "DD/MM/YYYY, HH:mm:ss (BRT)".
 */
export function formatDateTimeBRT(ms: number): string {
  const brt = new Date(ms + BRT_OFFSET_MS);
  const dd = String(brt.getUTCDate()).padStart(2, '0');
  const mm = String(brt.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = brt.getUTCFullYear();
  const hh = String(brt.getUTCHours()).padStart(2, '0');
  const min = String(brt.getUTCMinutes()).padStart(2, '0');
  const sec = String(brt.getUTCSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy}, ${hh}:${min}:${sec} (BRT)`;
}

/**
 * Time-only Brasília display: "HH:mm" or "HH:mm:ss" (always UTC-3).
 */
export function formatTimeBRT(ms: number, includeSeconds = false): string {
  const brt = new Date(ms + BRT_OFFSET_MS);
  const hh = String(brt.getUTCHours()).padStart(2, '0');
  const min = String(brt.getUTCMinutes()).padStart(2, '0');
  if (!includeSeconds) return `${hh}:${min}`;
  const sec = String(brt.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${min}:${sec}`;
}

/**
 * Computes exact UTC timestamp for a given BRT calendar day + fixed HH:mm slot.
 */
function buildBrtSlotTimestamp(baseDayUtcMidnightMs: number, dayOffset: number, h: number, m: number): number {
  const brtWallMs = baseDayUtcMidnightMs + dayOffset * 24 * 3600_000 + (h * 60 + m) * 60_000;
  return brtWallMs - BRT_OFFSET_MS;
}

/**
 * Generates a faithful 38-round double round-robin schedule (Berger tables)
 * for 20 clubs (380 matches total, 10 matches per round, home/away alternating).
 * Every odd round is scheduled strictly at `config.horarioRodada1` and every even
 * round at `config.horarioRodada2` (America/Sao_Paulo), monotonically after `windowEndsAtMs`.
 */
export function generateBrasileiraoSchedule(
  clubs: Club[],
  config: CareerConfig,
  seasonYear: number,
  windowEndsAtMs: number
): Fixture[] {
  const n = clubs.length;
  if (n !== 20) {
    throw new Error(`Brasileirão Série A requer exatamente 20 clubes, recebido ${n}.`);
  }

  // Deterministic permutation per season so every season has a fresh calendar
  const ids = [...clubs.map((c) => c.id)].sort(
    (a, b) => hashString(`${seasonYear}_${a}`) - hashString(`${seasonYear}_${b}`)
  );

  const half = n / 2;
  const fixed = ids[0];
  const rotating = ids.slice(1);
  const firstHalfRounds: Array<Array<[string, string]>> = [];

  for (let r = 0; r < n - 1; r++) {
    const pairings: Array<[string, string]> = [];
    const opp = rotating[0];
    // Alternate home/away for the fixed team
    if (r % 2 === 0) {
      pairings.push([fixed, opp]);
    } else {
      pairings.push([opp, fixed]);
    }

    for (let i = 1; i < half; i++) {
      const a = rotating[i];
      const b = rotating[n - 1 - i];
      if (i % 2 === 1) {
        pairings.push([a, b]);
      } else {
        pairings.push([b, a]);
      }
    }

    firstHalfRounds.push(pairings);
    // Rotate clockwise
    const last = rotating.pop()!;
    rotating.unshift(last);
  }

  // Second half mirrors home/away exactly
  const allRounds: Array<Array<[string, string]>> = [
    ...firstHalfRounds,
    ...firstHalfRounds.map((round) => round.map(([h, a]): [string, string] => [a, h])),
  ];

  const t1 = parseClockTime(config.horarioRodada1);
  const t2 = parseClockTime(config.horarioRodada2);
  const t1Mins = t1.h * 60 + t1.m;
  const t2Mins = t2.h * 60 + t2.m;
  // If user configured slot 2 earlier than or equal to slot 1, slot 2 rolls to next day
  const slot2ExtraDay = t2Mins <= t1Mins ? 1 : 0;

  // Determine the BRT calendar day of windowEndsAtMs
  const brtWindowEnd = new Date(windowEndsAtMs + BRT_OFFSET_MS);
  const baseDayUtcMidnightMs = Date.UTC(
    brtWindowEnd.getUTCFullYear(),
    brtWindowEnd.getUTCMonth(),
    brtWindowEnd.getUTCDate()
  );

  // Find the first BRT day where Round 1 (at horarioRodada1) is strictly >= windowEndsAtMs
  let firstMatchDayOffset = 0;
  if (buildBrtSlotTimestamp(baseDayUtcMidnightMs, 0, t1.h, t1.m) < windowEndsAtMs) {
    firstMatchDayOffset = 1;
  }

  const fixtures: Fixture[] = [];
  let prevRoundScheduledMs = windowEndsAtMs - 1;

  allRounds.forEach((pairs, roundIdx) => {
    const rodada = roundIdx + 1;
    const turno: 1 | 2 = rodada <= 19 ? 1 : 2;
    const pairDayIdx = Math.floor(roundIdx / 2);
    const isSecondSlotOfDay = roundIdx % 2 === 1;
    const slotTime = isSecondSlotOfDay ? t2 : t1;
    const daySpan = slot2ExtraDay ? 2 : 1;
    const dayOffset =
      firstMatchDayOffset + pairDayIdx * daySpan + (isSecondSlotOfDay ? slot2ExtraDay : 0);

    let scheduledMs = buildBrtSlotTimestamp(baseDayUtcMidnightMs, dayOffset, slotTime.h, slotTime.m);
    while (scheduledMs <= prevRoundScheduledMs) {
      scheduledMs += 24 * 3600_000;
    }
    prevRoundScheduledMs = scheduledMs;

    pairs.forEach(([homeClubId, awayClubId], matchIdx) => {
      const id = `s${seasonYear}_r${rodada}_m${matchIdx + 1}`;
      fixtures.push({
        id,
        rodada,
        turno,
        homeClubId,
        awayClubId,
        scheduledAt: scheduledMs,
        status: 'agendado',
        seed: hashString(`${config.id}_${id}_${homeClubId}_${awayClubId}`),
      });
    });
  });

  return fixtures;
}

function flipFixtureHomeAway(f: Fixture): Fixture {
  const flipped: Fixture = {
    ...f,
    homeClubId: f.awayClubId,
    awayClubId: f.homeClubId,
  };
  if (f.result) {
    const res = f.result;
    flipped.result = {
      ...res,
      homeClubId: res.awayClubId,
      awayClubId: res.homeClubId,
      homeGoals: res.awayGoals,
      awayGoals: res.homeGoals,
      homeStats: { ...res.awayStats },
      awayStats: { ...res.homeStats },
      events: (res.events ?? []).map((e) => ({
        ...e,
        lado: e.lado === 'home' ? 'away' : e.lado === 'away' ? 'home' : 'neutral',
      })),
      commands: (res.commands ?? []).map((c) => ({
        ...c,
        lado: c.lado === 'home' ? 'away' : 'home',
      })),
      shots: (res.shots ?? []).map((s) => ({
        ...s,
        lado: s.lado === 'home' ? 'away' : 'home',
      })),
      heatmapPoints: (res.heatmapPoints ?? []).map((h) => ({
        ...h,
        lado: h.lado === 'home' ? 'away' : 'home',
      })),
    };
  }
  return flipped;
}

/**
 * Ensures an existing career's 38-round Brasileirão schedule has balanced Home/Away games
 * in Turno 1 (9 or 10 Home, 10 or 9 Away) and Turno 2 (10 or 9 Home, 9 or 10 Away),
 * repairing any schedule generated by the legacy parity formula while preserving 100%
 * of completed match results, points, goals, and statistics.
 */
export function ensureBalancedBrasileiraoFixtures(fixtures: Fixture[]): Fixture[] {
  if (!fixtures || fixtures.length < 380) return fixtures;

  const turno1HomeCounts = new Map<string, number>();
  for (const f of fixtures) {
    if (f.rodada >= 1 && f.rodada <= 19) {
      turno1HomeCounts.set(f.homeClubId, (turno1HomeCounts.get(f.homeClubId) ?? 0) + 1);
      if (!turno1HomeCounts.has(f.awayClubId)) {
        turno1HomeCounts.set(f.awayClubId, 0);
      }
    }
  }

  let isUnbalanced = false;
  for (const count of turno1HomeCounts.values()) {
    if (count < 8 || count > 11) {
      isUnbalanced = true;
      break;
    }
  }

  if (!isUnbalanced) return fixtures;

  // Repair legacy parity bug: in odd Turno 1 rounds (r = 0, 2, ..., 18 -> rodada = 1, 3, ..., 19)
  // and their Turno 2 mirrors (rodada = 20, 22, ..., 38), matches m2..m10 had inverted parity.
  const byRound = new Map<number, Fixture[]>();
  for (const f of fixtures) {
    const list = byRound.get(f.rodada) ?? [];
    list.push(f);
    byRound.set(f.rodada, list);
  }

  const rebalanced: Fixture[] = [];
  for (let rodada = 1; rodada <= 38; rodada++) {
    const roundFixtures = byRound.get(rodada) ?? [];
    const baseRound = rodada <= 19 ? rodada : rodada - 19;
    const shouldFlipRotatingMatches = (baseRound - 1) % 2 === 0;

    roundFixtures.forEach((f, idx) => {
      const matchNumMatch = f.id.match(/_m(\d+)$/);
      const matchIdx = matchNumMatch ? parseInt(matchNumMatch[1], 10) - 1 : idx;
      if (shouldFlipRotatingMatches && matchIdx >= 1) {
        rebalanced.push(flipFixtureHomeAway(f));
      } else {
        rebalanced.push(f);
      }
    });
  }

  return rebalanced;
}

/**
 * Computes official CBF Série A Standings with exact tiebreakers:
 * 1. Pontos (3/1/0)
 * 2. Vitórias
 * 3. Saldo de Gols
 * 4. Gols Pró
 * 5. Confronto Direto (when 2 teams tied)
 * 6. Menor nº de Cartões Vermelhos
 * 7. Menor nº de Cartões Amarelos
 */
export function computeStandings(
  clubs: Club[],
  fixtures: Fixture[],
  previousOrder: Record<string, number> = {}
): StandingRow[] {
  const map = new Map<string, StandingRow>();
  for (const club of clubs) {
    map.set(club.id, {
      clubId: club.id,
      clubName: club.nomeCurto,
      sigla: club.sigla,
      slug: club.slug,
      pontos: 0,
      jogos: 0,
      vitorias: 0,
      empates: 0,
      derrotas: 0,
      golsPro: 0,
      golsContra: 0,
      saldoGols: 0,
      amarelos: 0,
      vermelhos: 0,
      aproveitamento: 0,
      posicaoAnterior: previousOrder[club.id],
      forma: [],
    });
  }

  const finished = fixtures
    .filter((f) => f.status === 'encerrado' && f.result)
    .sort((a, b) => a.rodada - b.rodada);

  for (const f of finished) {
    const res = f.result!;
    const home = map.get(f.homeClubId);
    const away = map.get(f.awayClubId);
    if (!home || !away) continue;

    home.jogos += 1;
    away.jogos += 1;
    home.golsPro += res.homeGoals;
    home.golsContra += res.awayGoals;
    away.golsPro += res.awayGoals;
    away.golsContra += res.homeGoals;
    home.amarelos += res.homeStats.amarelos;
    home.vermelhos += res.homeStats.vermelhos;
    away.amarelos += res.awayStats.amarelos;
    away.vermelhos += res.awayStats.vermelhos;

    if (res.homeGoals > res.awayGoals) {
      home.vitorias += 1;
      home.pontos += 3;
      away.derrotas += 1;
      home.forma.push('V');
      away.forma.push('D');
    } else if (res.homeGoals < res.awayGoals) {
      away.vitorias += 1;
      away.pontos += 3;
      home.derrotas += 1;
      home.forma.push('D');
      away.forma.push('V');
    } else {
      home.empates += 1;
      away.empates += 1;
      home.pontos += 1;
      away.pontos += 1;
      home.forma.push('E');
      away.forma.push('E');
    }
  }

  const rows = Array.from(map.values()).map((r) => ({
    ...r,
    saldoGols: r.golsPro - r.golsContra,
    aproveitamento: r.jogos > 0 ? Math.round((r.pontos / (r.jogos * 3)) * 100) : 0,
    forma: r.forma.slice(-5),
  }));

  function headToHeadCompare(aId: string, bId: string): number {
    let aPts = 0;
    let bPts = 0;
    let aGD = 0;
    let bGD = 0;
    for (const f of finished) {
      const res = f.result!;
      if (f.homeClubId === aId && f.awayClubId === bId) {
        aGD += res.homeGoals - res.awayGoals;
        bGD += res.awayGoals - res.homeGoals;
        if (res.homeGoals > res.awayGoals) aPts += 3;
        else if (res.homeGoals < res.awayGoals) bPts += 3;
        else {
          aPts += 1;
          bPts += 1;
        }
      } else if (f.homeClubId === bId && f.awayClubId === aId) {
        bGD += res.homeGoals - res.awayGoals;
        aGD += res.awayGoals - res.homeGoals;
        if (res.homeGoals > res.awayGoals) bPts += 3;
        else if (res.homeGoals < res.awayGoals) aPts += 3;
        else {
          aPts += 1;
          bPts += 1;
        }
      }
    }
    if (bPts !== aPts) return bPts - aPts;
    return bGD - aGD;
  }

  rows.sort((a, b) => {
    if (b.pontos !== a.pontos) return b.pontos - a.pontos;
    if (b.vitorias !== a.vitorias) return b.vitorias - a.vitorias;
    if (b.saldoGols !== a.saldoGols) return b.saldoGols - a.saldoGols;
    if (b.golsPro !== a.golsPro) return b.golsPro - a.golsPro;
    const h2h = headToHeadCompare(a.clubId, b.clubId);
    if (h2h !== 0) return h2h;
    if (a.vermelhos !== b.vermelhos) return a.vermelhos - b.vermelhos;
    if (a.amarelos !== b.amarelos) return a.amarelos - b.amarelos;
    return a.clubName.localeCompare(b.clubName);
  });

  return rows;
}
