import {
  CareerConfig,
  Club,
  CompetitionId,
  ContinentalTournamentState,
  Fixture,
  KnockoutStageId,
  SeasonCupsState,
  TournamentGroup,
  TournamentMatch,
} from '../types/domain';
import {
  BracketTieItem,
  getKnockoutTieLegMatchDisplay,
  getOrBuildSeasonCups,
  getTournamentCompleteBracket,
} from './continentalCups';
import { formatScheduledTimeBRT } from './schedule';

const BRT_OFFSET_MS = -3 * 3600_000;

export interface CalendarMatchSide {
  clubId: string;
  nomeCurto: string;
  sigla: string;
  slug?: string;
  corPrimaria: string;
  corSecundaria: string;
  pais?: string;
  bandeira?: string;
}

export interface SeasonCalendarEvent {
  id: string;
  roundNumber: number;
  competitionId: CompetitionId;
  competitionName: string;
  competitionShortName: string;
  logoUrl: string;
  stageLabel: string;
  scheduledAtMs: number;
  dateKeyBRT: string; // YYYY-MM-DD in America/Sao_Paulo
  dateLabelBRT: string; // DD/MM/YYYY
  shortDateBRT: string; // DD/MM
  weekdayLabelBRT: string; // Seg, Ter, Qua, Qui, Sex, Sáb, Dom
  fixedTimeBRT: string; // HH:mm
  status: 'encerrado' | 'hoje' | 'agendado' | 'calendario_cbf';
  isUserMatch: boolean;
  isUserHome?: boolean;
  home?: CalendarMatchSide;
  away?: CalendarMatchSide;
  homeGoals?: number;
  awayGoals?: number;
  penaltisHome?: number;
  penaltisAway?: number;
  estadio?: string;
  note?: string;
}

export type CbfWeekDedicationCategory =
  | 'brasileirao_exclusivo'
  | 'pre_libertadores'
  | 'conmebol_grupos'
  | 'copa_do_brasil'
  | 'sula_playoffs'
  | 'conmebol_mata_mata'
  | 'finais';

export interface SeasonCalendarWeek {
  weekNumber: number; // 1..38 (aligned with CBF round cycles)
  roundNumber: number;
  turno: 1 | 2;
  scheduledAtMs: number;
  dateKeyBRT: string;
  dateLabelBRT: string;
  shortDateBRT: string;
  weekdayLabelBRT: string;
  fixedTimeBRT: string;
  weekTypeLabel: string;
  weekTheme: 'brasileirao' | 'libertadores_sula' | 'copa_do_brasil' | 'finais';
  cbfDedicationCategory: CbfWeekDedicationCategory;
  cbfDedicationShortLabel: string;
  cbfDedicatedCompetitions: CompetitionId[];
  hasLibertadores: boolean;
  hasCopaDoBrasil: boolean;
  hasSulAmericana: boolean;
  isCurrentWeek: boolean;
  isCompletedWeek: boolean;
  brasileiraoEvent: SeasonCalendarEvent;
  cupEvents: SeasonCalendarEvent[];
  allCbfCupEvents: SeasonCalendarEvent[];
}

export interface CalendarDayCell {
  dateKeyBRT: string; // YYYY-MM-DD
  dayOfMonth: number;
  monthIndex: number; // 0..11
  year: number;
  weekdayIndexMondayFirst: number; // 0=Seg .. 6=Dom
  weekdayShort: string;
  isCurrentMonth: boolean;
  isCurrentCareerDay: boolean;
  events: SeasonCalendarEvent[];
  weekThemes: Array<'brasileirao' | 'libertadores_sula' | 'copa_do_brasil' | 'finais'>;
}

export interface CalendarMonthPage {
  monthKey: string; // YYYY-MM
  year: number;
  monthIndex: number; // 0..11
  title: string; // e.g. 'Novembro 2026'
  cells: CalendarDayCell[]; // 35 or 42 cells (Monday-first grid)
  eventCount: number;
  libertadoresCount: number;
  copaDoBrasilCount: number;
  sulAmericanaCount: number;
}

export interface BuiltSeasonCalendar {
  temporada: number;
  rodadaAtual: number;
  currentDateKeyBRT: string;
  fixedSlot1BRT: string;
  fixedSlot2BRT: string;
  clubContinentalTrack: 'libertadores' | 'sul_americana' | 'libertadores_to_sula' | 'none';
  clubContinentalStatusLabel: string;
  weeks: SeasonCalendarWeek[];
  months: CalendarMonthPage[];
}

interface CbfCupWindowSpec {
  competitionId: 'libertadores' | 'sul_americana' | 'copa_do_brasil';
  competitionName: string;
  competitionShortName: string;
  logoUrl: string;
  stageLabel: string;
  groupMatchday?: number;
  knockoutStage?: KnockoutStageId;
  leg?: 1 | 2;
}

const WEEKDAY_NAMES_SUN_FIRST = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;
const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

export function toBrtDateParts(ms: number): {
  year: number;
  monthIndex: number;
  day: number;
  dateKeyBRT: string;
  dateLabelBRT: string;
  shortDateBRT: string;
  weekdayLabelBRT: string;
  weekdayIndexMondayFirst: number;
} {
  const brt = new Date(ms + BRT_OFFSET_MS);
  const year = brt.getUTCFullYear();
  const monthIndex = brt.getUTCMonth();
  const day = brt.getUTCDate();
  const sunFirst = brt.getUTCDay();
  const dd = String(day).padStart(2, '0');
  const mm = String(monthIndex + 1).padStart(2, '0');
  return {
    year,
    monthIndex,
    day,
    dateKeyBRT: `${year}-${mm}-${dd}`,
    dateLabelBRT: `${dd}/${mm}/${year}`,
    shortDateBRT: `${dd}/${mm}`,
    weekdayLabelBRT: WEEKDAY_NAMES_SUN_FIRST[sunFirst],
    weekdayIndexMondayFirst: (sunFirst + 6) % 7,
  };
}

/**
 * Determines which single continental tournament (Libertadores OR Sul-Americana, never both)
 * applies to the user's club in a given round.
 *
 * Official CONMEBOL Rule:
 * - A club qualifies for EITHER CONMEBOL Libertadores OR Copa Sul-Americana at the start of the season.
 * - If a club plays the Libertadores Group Stage (Rounds 4..19) and finishes 3rd in its group,
 *   it transfers at Round 20 to the Copa Sul-Americana Playoffs de Acesso às Oitavas (Rounds 20 & 21)
 *   against a 2nd-placed Sul-Americana group team. Only the 3rd-placed Libertadores teams that win
 *   their Playoff tie advance to the Sul-Americana Oitavas de Final (Rounds 22 & 24).
 */
export function resolveClubContinentalTrack(params: {
  userClubId: string | null;
  clubs: Club[];
  activeCups?: SeasonCupsState | null;
}): {
  track: 'libertadores' | 'sul_americana' | 'libertadores_to_sula' | 'none';
  label: string;
  forRound: (roundNumber: number) => 'libertadores' | 'sul_americana' | null;
} {
  const { userClubId, clubs, activeCups } = params;

  if (activeCups && userClubId) {
    const inLib = activeCups.libertadores.participants.some((p) => p.id === userClubId);
    const inSula = activeCups.sulAmericana.participants.some((p) => p.id === userClubId);
    const transferredFromLib = activeCups.sulAmericana.participants.some(
      (p) => p.id === userClubId && p.veioDaLibertadores
    );

    if (inLib && transferredFromLib) {
      return {
        track: 'libertadores_to_sula',
        label: 'Libertadores (Fase de Grupos) → Sul-Americana (Repescagem 3º Lugar · Playoffs)',
        forRound: (r: number) => (r < 20 ? 'libertadores' : 'sul_americana'),
      };
    }

    if (inLib) {
      return {
        track: 'libertadores',
        label: 'Classificado na CONMEBOL Libertadores (Não disputa Sul-Americana)',
        forRound: () => 'libertadores',
      };
    }

    if (inSula) {
      return {
        track: 'sul_americana',
        label: 'Classificado na Copa Sul-Americana (Não disputa Libertadores)',
        forRound: () => 'sul_americana',
      };
    }

    return {
      track: 'none',
      label: 'Sem vaga continental nesta temporada (Disputa Brasileirão e Copa do Brasil)',
      forRound: () => null,
    };
  }

  // Season 1 (2026) or no user club: determine single continental track by squad strength / projection
  if (userClubId && clubs.length > 0) {
    const sortedByForce = [...clubs].sort(
      (a, b) => b.reputacao - a.reputacao || a.nomeCurto.localeCompare(b.nomeCurto)
    );
    const rank = sortedByForce.findIndex((c) => c.id === userClubId) + 1;
    if (rank >= 7 && rank <= 12) {
      return {
        track: 'sul_americana',
        label: 'Projeção Continental: Copa Sul-Americana (7º ao 12º lugar · Exclusiva)',
        forRound: () => 'sul_americana',
      };
    }
  }

  return {
    track: 'libertadores',
    label: 'Projeção Continental: CONMEBOL Libertadores (G-6 · Exclusiva)',
    forRound: () => 'libertadores',
  };
}

/**
 * Official CBF & CONMEBOL calendar mapping across the 38-round Brazilian season.
 * Never returns both Libertadores and Sul-Americana in the same round, because a club
 * only ever participates in one continental competition at a time.
 */
export function getCbfCupWindowsForRound(
  roundNumber: number,
  continentalCompetition: 'libertadores' | 'sul_americana' | null = 'libertadores'
): CbfCupWindowSpec[] {
  const specs: CbfCupWindowSpec[] = [];

  // 1. Pré-Libertadores (Rounds 1 & 2) — only for clubs on the Libertadores track
  if ((roundNumber === 1 || roundNumber === 2) && continentalCompetition === 'libertadores') {
    specs.push({
      competitionId: 'libertadores',
      competitionName: 'CONMEBOL Libertadores',
      competitionShortName: 'Libertadores',
      logoUrl: '/assets/libertadores-logo.png',
      stageLabel: `Pré-Libertadores · Jogo de ${roundNumber === 1 ? 'Ida' : 'Volta'}`,
      knockoutStage: 'pre_libertadores',
      leg: roundNumber === 1 ? 1 : 2,
    });
  }

  // 2. Fase de Grupos CONMEBOL (Rounds 4, 7, 10, 13, 16, 19) — EITHER Libertadores OR Sul-Americana
  const groupRounds = [4, 7, 10, 13, 16, 19];
  const mdIdx = groupRounds.indexOf(roundNumber);
  if (mdIdx !== -1 && continentalCompetition) {
    const md = mdIdx + 1;
    if (continentalCompetition === 'libertadores') {
      specs.push({
        competitionId: 'libertadores',
        competitionName: 'CONMEBOL Libertadores',
        competitionShortName: 'Libertadores',
        logoUrl: '/assets/libertadores-logo.png',
        stageLabel: `Fase de Grupos · Rodada ${md} de 6`,
        groupMatchday: md,
      });
    } else {
      specs.push({
        competitionId: 'sul_americana',
        competitionName: 'Copa Sul-Americana',
        competitionShortName: 'Sul-Americana',
        logoUrl: '/assets/sul-americana-logo.png',
        stageLabel: `Fase de Grupos · Rodada ${md} de 6`,
        groupMatchday: md,
      });
    }
  }

  // 3. Copa do Brasil 3ª Fase / Pré-Oitavas (Rounds 5 & 8)
  if (roundNumber === 5 || roundNumber === 8) {
    specs.push({
      competitionId: 'copa_do_brasil',
      competitionName: 'Copa do Brasil',
      competitionShortName: 'Copa do Brasil',
      logoUrl: '/assets/copa-do-brasil-logo.png',
      stageLabel: `3ª Fase (Pré-Oitavas) · Jogo de ${roundNumber === 5 ? 'Ida' : 'Volta'}`,
      knockoutStage: 'terceira_fase',
      leg: roundNumber === 5 ? 1 : 2,
    });
  }

  // 4. Copa do Brasil Oitavas de Final (Rounds 14 & 17)
  if (roundNumber === 14 || roundNumber === 17) {
    specs.push({
      competitionId: 'copa_do_brasil',
      competitionName: 'Copa do Brasil',
      competitionShortName: 'Copa do Brasil',
      logoUrl: '/assets/copa-do-brasil-logo.png',
      stageLabel: `Oitavas de Final · Jogo de ${roundNumber === 14 ? 'Ida' : 'Volta'}`,
      knockoutStage: 'oitavas',
      leg: roundNumber === 14 ? 1 : 2,
    });
  }

  // 5. Playoffs de Acesso às Oitavas da Sul-Americana: 2º da Sula × 3º da Libertadores (Rounds 20 & 21)
  if ((roundNumber === 20 || roundNumber === 21) && continentalCompetition === 'sul_americana') {
    const leg = roundNumber === 20 ? 1 : 2;
    specs.push({
      competitionId: 'sul_americana',
      competitionName: 'Copa Sul-Americana',
      competitionShortName: 'Sul-Americana',
      logoUrl: '/assets/sul-americana-logo.png',
      stageLabel: `Playoffs das Oitavas (2º Sula × 3º Lib) · ${leg === 1 ? 'Ida' : 'Volta'}`,
      knockoutStage: 'playoffs_oitavas',
      leg,
    });
  }

  // 6. CONMEBOL Oitavas de Final (Rounds 22 & 24) — EITHER Libertadores OR Sul-Americana
  if ((roundNumber === 22 || roundNumber === 24) && continentalCompetition) {
    const leg = roundNumber === 22 ? 1 : 2;
    if (continentalCompetition === 'libertadores') {
      specs.push({
        competitionId: 'libertadores',
        competitionName: 'CONMEBOL Libertadores',
        competitionShortName: 'Libertadores',
        logoUrl: '/assets/libertadores-logo.png',
        stageLabel: `Oitavas de Final · Jogo de ${leg === 1 ? 'Ida' : 'Volta'}`,
        knockoutStage: 'oitavas',
        leg,
      });
    } else {
      specs.push({
        competitionId: 'sul_americana',
        competitionName: 'Copa Sul-Americana',
        competitionShortName: 'Sul-Americana',
        logoUrl: '/assets/sul-americana-logo.png',
        stageLabel: `Oitavas de Final · Jogo de ${leg === 1 ? 'Ida' : 'Volta'}`,
        knockoutStage: 'oitavas',
        leg,
      });
    }
  }

  // 7. Copa do Brasil Quartas de Final (Rounds 23 & 26)
  if (roundNumber === 23 || roundNumber === 26) {
    specs.push({
      competitionId: 'copa_do_brasil',
      competitionName: 'Copa do Brasil',
      competitionShortName: 'Copa do Brasil',
      logoUrl: '/assets/copa-do-brasil-logo.png',
      stageLabel: `Quartas de Final · Jogo de ${roundNumber === 23 ? 'Ida' : 'Volta'}`,
      knockoutStage: 'quartas',
      leg: roundNumber === 23 ? 1 : 2,
    });
  }

  // 8. CONMEBOL Quartas de Final (Rounds 27 & 29) — EITHER Libertadores OR Sul-Americana
  if ((roundNumber === 27 || roundNumber === 29) && continentalCompetition) {
    const leg = roundNumber === 27 ? 1 : 2;
    if (continentalCompetition === 'libertadores') {
      specs.push({
        competitionId: 'libertadores',
        competitionName: 'CONMEBOL Libertadores',
        competitionShortName: 'Libertadores',
        logoUrl: '/assets/libertadores-logo.png',
        stageLabel: `Quartas de Final · Jogo de ${leg === 1 ? 'Ida' : 'Volta'}`,
        knockoutStage: 'quartas',
        leg,
      });
    } else {
      specs.push({
        competitionId: 'sul_americana',
        competitionName: 'Copa Sul-Americana',
        competitionShortName: 'Sul-Americana',
        logoUrl: '/assets/sul-americana-logo.png',
        stageLabel: `Quartas de Final · Jogo de ${leg === 1 ? 'Ida' : 'Volta'}`,
        knockoutStage: 'quartas',
        leg,
      });
    }
  }

  // 9. Copa do Brasil Semifinal (Rounds 30 & 33)
  if (roundNumber === 30 || roundNumber === 33) {
    specs.push({
      competitionId: 'copa_do_brasil',
      competitionName: 'Copa do Brasil',
      competitionShortName: 'Copa do Brasil',
      logoUrl: '/assets/copa-do-brasil-logo.png',
      stageLabel: `Semifinal · Jogo de ${roundNumber === 30 ? 'Ida' : 'Volta'}`,
      knockoutStage: 'semifinal',
      leg: roundNumber === 30 ? 1 : 2,
    });
  }

  // 10. CONMEBOL Semifinal (Rounds 32 & 34) — EITHER Libertadores OR Sul-Americana
  if ((roundNumber === 32 || roundNumber === 34) && continentalCompetition) {
    const leg = roundNumber === 32 ? 1 : 2;
    if (continentalCompetition === 'libertadores') {
      specs.push({
        competitionId: 'libertadores',
        competitionName: 'CONMEBOL Libertadores',
        competitionShortName: 'Libertadores',
        logoUrl: '/assets/libertadores-logo.png',
        stageLabel: `Semifinal · Jogo de ${leg === 1 ? 'Ida' : 'Volta'}`,
        knockoutStage: 'semifinal',
        leg,
      });
    } else {
      specs.push({
        competitionId: 'sul_americana',
        competitionName: 'Copa Sul-Americana',
        competitionShortName: 'Sul-Americana',
        logoUrl: '/assets/sul-americana-logo.png',
        stageLabel: `Semifinal · Jogo de ${leg === 1 ? 'Ida' : 'Volta'}`,
        knockoutStage: 'semifinal',
        leg,
      });
    }
  }

  // 11. Copa do Brasil Final Única (Round 35 — Jogo Único)
  if (roundNumber === 35) {
    specs.push({
      competitionId: 'copa_do_brasil',
      competitionName: 'Copa do Brasil',
      competitionShortName: 'Copa do Brasil',
      logoUrl: '/assets/copa-do-brasil-logo.png',
      stageLabel: 'Grande Final Única · Copa do Brasil',
      knockoutStage: 'final',
      leg: 1,
    });
  }

  // 12. Copa Sul-Americana Final Única (Round 36)
  if (roundNumber === 36 && continentalCompetition === 'sul_americana') {
    specs.push({
      competitionId: 'sul_americana',
      competitionName: 'Copa Sul-Americana',
      competitionShortName: 'Sul-Americana',
      logoUrl: '/assets/sul-americana-logo.png',
      stageLabel: 'Grande Final Única Continental',
      knockoutStage: 'final',
      leg: 1,
    });
  }

  // 13. CONMEBOL Libertadores Final Única (Round 37)
  if (roundNumber === 37 && continentalCompetition === 'libertadores') {
    specs.push({
      competitionId: 'libertadores',
      competitionName: 'CONMEBOL Libertadores',
      competitionShortName: 'Libertadores',
      logoUrl: '/assets/libertadores-logo.png',
      stageLabel: 'Grande Final Única Continental',
      knockoutStage: 'final',
      leg: 1,
    });
  }

  return specs;
}

function buildCupEventForSpec(
  spec: CbfCupWindowSpec,
  roundNumber: number,
  scheduledAtMs: number,
  fixedTimeBRT: string,
  rodadaAtual: number,
  temporadaAtual: number,
  userClubId: string | null,
  effectiveCups: SeasonCupsState,
  clubs: Club[],
  strictClubOnly: boolean
): SeasonCalendarEvent | null {
  const dateParts = toBrtDateParts(scheduledAtMs);
  const tourney: ContinentalTournamentState =
    spec.competitionId === 'libertadores'
      ? effectiveCups.libertadores
      : spec.competitionId === 'sul_americana'
        ? effectiveCups.sulAmericana
        : effectiveCups.copaDoBrasil;

  const baseStatus: SeasonCalendarEvent['status'] =
    roundNumber <= rodadaAtual
      ? 'encerrado'
      : roundNumber === rodadaAtual + 1
        ? 'hoje'
        : 'agendado';

  const bracket = getTournamentCompleteBracket(tourney, effectiveCups.libertadores);
  const pMap = bracket.participantsMap;
  const serieAById = new Map(clubs.map((c) => [c.id, c]));

  const toSide = (cid: string): CalendarMatchSide | undefined => {
    if (!cid) return undefined;
    const p = pMap.get(cid);
    if (p) {
      return {
        clubId: p.id,
        nomeCurto: p.nomeCurto,
        sigla: p.sigla,
        slug: p.slug,
        corPrimaria: p.corPrimaria,
        corSecundaria: p.corSecundaria,
        pais: p.pais,
        bandeira: p.bandeira,
      };
    }
    const br = serieAById.get(cid);
    if (br) {
      return {
        clubId: br.id,
        nomeCurto: br.nomeCurto,
        sigla: br.sigla,
        slug: br.slug,
        corPrimaria: br.corPrimaria,
        corSecundaria: br.corSecundaria,
        pais: 'Brasil',
        bandeira: '🇧🇷',
      };
    }
    return undefined;
  };

  // 1. Group stage match lookup (Rounds 4, 7, 10, 13, 16, 19 -> Rodadas 1 a 6 da Fase de Grupos)
  if (spec.groupMatchday !== undefined && tourney.groups && tourney.groups.length > 0) {
    let matchedGroup: TournamentGroup | undefined;
    let picked: TournamentMatch | undefined;

    if (userClubId) {
      for (const g of tourney.groups) {
        const m = g.matches.find(
          (gm) =>
            gm.matchday === spec.groupMatchday &&
            (gm.homeClubId === userClubId || gm.awayClubId === userClubId)
        );
        if (m) {
          matchedGroup = g;
          picked = m;
          break;
        }
      }
    }

    if (!picked && strictClubOnly) {
      return null;
    }

    if (!picked) {
      for (const g of tourney.groups) {
        const m = g.matches.find(
          (gm) =>
            gm.matchday === spec.groupMatchday &&
            (serieAById.has(gm.homeClubId) || serieAById.has(gm.awayClubId))
        );
        if (m) {
          matchedGroup = g;
          picked = m;
          break;
        }
      }
      if (!picked) {
        matchedGroup = tourney.groups[0];
        picked = matchedGroup?.matches.find((gm) => gm.matchday === spec.groupMatchday);
      }
    }

    if (picked) {
      const home = toSide(picked.homeClubId);
      const away = toSide(picked.awayClubId);
      const isUserMatch = Boolean(
        userClubId && (picked.homeClubId === userClubId || picked.awayClubId === userClubId)
      );
      const groupPrefix = matchedGroup ? `${matchedGroup.nome} · ` : '';

      return {
        id: `cal_${temporadaAtual}_r${roundNumber}_${spec.competitionId}_${picked.id}`,
        roundNumber,
        competitionId: spec.competitionId,
        competitionName: spec.competitionName,
        competitionShortName: spec.competitionShortName,
        logoUrl: spec.logoUrl,
        stageLabel: `${groupPrefix}${spec.stageLabel}`,
        scheduledAtMs,
        dateKeyBRT: dateParts.dateKeyBRT,
        dateLabelBRT: dateParts.dateLabelBRT,
        shortDateBRT: dateParts.shortDateBRT,
        weekdayLabelBRT: dateParts.weekdayLabelBRT,
        fixedTimeBRT,
        status: picked.status === 'encerrado' ? 'encerrado' : baseStatus,
        isUserMatch,
        isUserHome: isUserMatch ? picked.homeClubId === userClubId : undefined,
        home,
        away,
        homeGoals: picked.homeGoals,
        awayGoals: picked.awayGoals,
      };
    }
  }

  // 2. Knockout stage tie lookup — STRICTLY real drawn ties (NEVER fabricated before previous phase concludes)
  if (spec.knockoutStage) {
    const actualPool: BracketTieItem[] = (
      spec.knockoutStage === 'pre_libertadores'
        ? tourney.preStageTies ?? []
        : tourney.knockoutTies.filter((t) => t.stage === spec.knockoutStage)
    ).map((t) => ({ ...t, isProjected: false }));

    // If this knockout stage hasn't been drawn yet, do NOT invent fake pairings
    if (actualPool.length === 0) {
      if (strictClubOnly) {
        return null;
      }
      return {
        id: `cal_${temporadaAtual}_r${roundNumber}_${spec.competitionId}_tbd`,
        roundNumber,
        competitionId: spec.competitionId,
        competitionName: spec.competitionName,
        competitionShortName: spec.competitionShortName,
        logoUrl: spec.logoUrl,
        stageLabel: spec.stageLabel,
        scheduledAtMs,
        dateKeyBRT: dateParts.dateKeyBRT,
        dateLabelBRT: dateParts.dateLabelBRT,
        shortDateBRT: dateParts.shortDateBRT,
        weekdayLabelBRT: dateParts.weekdayLabelBRT,
        fixedTimeBRT,
        status: baseStatus,
        isUserMatch: false,
        note: 'Confrontos definidos após conclusão da fase anterior',
      };
    }

    let picked: BracketTieItem | undefined = userClubId
      ? actualPool.find((t) => t.homeClubId === userClubId || t.awayClubId === userClubId)
      : undefined;

    // In strict club permanence mode, if the club is NOT in this drawn stage (entered later or was eliminated), return null!
    if (!picked && strictClubOnly) {
      return null;
    }

    if (!picked) {
      picked =
        actualPool.find((t) => serieAById.has(t.homeClubId) || serieAById.has(t.awayClubId)) ??
        actualPool[0];
    }

    if (picked) {
      const isLeg2 = !picked.isSingleLeg && spec.leg === 2;
      const legView = getKnockoutTieLegMatchDisplay(picked, isLeg2 ? 2 : 1);
      const home = toSide(legView.homeClubId);
      const away = toSide(legView.awayClubId);
      const isUserMatch = Boolean(
        userClubId && (legView.homeClubId === userClubId || legView.awayClubId === userClubId)
      );

      return {
        id: `cal_${temporadaAtual}_r${roundNumber}_${spec.competitionId}_${picked.id}_l${spec.leg ?? 1}`,
        roundNumber,
        competitionId: spec.competitionId,
        competitionName: spec.competitionName,
        competitionShortName: spec.competitionShortName,
        logoUrl: spec.logoUrl,
        stageLabel: spec.stageLabel,
        scheduledAtMs,
        dateKeyBRT: dateParts.dateKeyBRT,
        dateLabelBRT: dateParts.dateLabelBRT,
        shortDateBRT: dateParts.shortDateBRT,
        weekdayLabelBRT: dateParts.weekdayLabelBRT,
        fixedTimeBRT,
        status: legView.isFinished ? 'encerrado' : baseStatus,
        isUserMatch,
        isUserHome: isUserMatch ? legView.homeClubId === userClubId : undefined,
        home,
        away,
        homeGoals: legView.homeGoals,
        awayGoals: legView.awayGoals,
        penaltisHome: legView.penaltisHome,
        penaltisAway: legView.penaltisAway,
      };
    }
  }

  if (strictClubOnly) return null;

  return {
    id: `cal_${temporadaAtual}_r${roundNumber}_${spec.competitionId}_tbd`,
    roundNumber,
    competitionId: spec.competitionId,
    competitionName: spec.competitionName,
    competitionShortName: spec.competitionShortName,
    logoUrl: spec.logoUrl,
    stageLabel: spec.stageLabel,
    scheduledAtMs,
    dateKeyBRT: dateParts.dateKeyBRT,
    dateLabelBRT: dateParts.dateLabelBRT,
    shortDateBRT: dateParts.shortDateBRT,
    weekdayLabelBRT: dateParts.weekdayLabelBRT,
    fixedTimeBRT,
    status: baseStatus,
    isUserMatch: false,
    note: 'Confrontos definidos após conclusão da fase anterior',
  };
}

/**
 * Builds the complete EA FC 26 style season calendar (38 weekly CBF/CONMEBOL cycles + monthly 7-column grids),
 * strictly synchronized with the real-life dates and the fixed kickoff hours configured at career creation.
 */
export function buildFullSeasonCalendar(params: {
  temporadaAtual: number;
  rodadaAtual: number;
  clockNowMs: number;
  config: CareerConfig;
  clubs: Club[];
  fixtures: Fixture[];
  userClubId: string | null;
  activeCups?: SeasonCupsState | null;
}): BuiltSeasonCalendar {
  const {
    temporadaAtual,
    rodadaAtual,
    clockNowMs,
    config,
    clubs,
    fixtures,
    userClubId,
    activeCups,
  } = params;

  const effectiveCups = getOrBuildSeasonCups({
    temporadaAtual,
    rodadaAtual,
    clubs,
    players: [],
    activeCups,
  });

  const clubById = new Map(clubs.map((c) => [c.id, c]));
  const currentRoundTarget = Math.max(1, Math.min(38, rodadaAtual + 1));
  const continentalTrack = resolveClubContinentalTrack({
    userClubId,
    clubs,
    activeCups: activeCups ?? effectiveCups,
  });

  const weeks: SeasonCalendarWeek[] = [];
  const allEvents: SeasonCalendarEvent[] = [];

  for (let r = 1; r <= 38; r++) {
    const roundFixtures = fixtures.filter((f) => f.rodada === r);
    const userFixture =
      (userClubId
        ? roundFixtures.find((f) => f.homeClubId === userClubId || f.awayClubId === userClubId)
        : undefined) ?? roundFixtures[0];

    const scheduledAtMs =
      userFixture?.scheduledAt ?? clockNowMs + (r - rodadaAtual) * 12 * 3600_000;
    const brtTime = formatScheduledTimeBRT(scheduledAtMs);
    const dateParts = toBrtDateParts(scheduledAtMs);

    const homeClub = userFixture ? clubById.get(userFixture.homeClubId) : undefined;
    const awayClub = userFixture ? clubById.get(userFixture.awayClubId) : undefined;
    const isFinished = userFixture?.status === 'encerrado' || r <= rodadaAtual;
    const isCurrentWeek = r === currentRoundTarget && rodadaAtual < 38;

    const brasileiraoEvent: SeasonCalendarEvent = {
      id: `cal_${temporadaAtual}_r${r}_brasileirao`,
      roundNumber: r,
      competitionId: 'brasileirao',
      competitionName: `Brasileirão Série A ${temporadaAtual}`,
      competitionShortName: 'Brasileirão',
      logoUrl: '/assets/brasileirao-2026-logo.png',
      stageLabel: `Rodada ${r} de 38`,
      scheduledAtMs,
      dateKeyBRT: dateParts.dateKeyBRT,
      dateLabelBRT: dateParts.dateLabelBRT,
      shortDateBRT: dateParts.shortDateBRT,
      weekdayLabelBRT: dateParts.weekdayLabelBRT,
      fixedTimeBRT: brtTime.timeLabel,
      status: isFinished ? 'encerrado' : isCurrentWeek ? 'hoje' : 'agendado',
      isUserMatch: Boolean(
        userClubId &&
          userFixture &&
          (userFixture.homeClubId === userClubId || userFixture.awayClubId === userClubId)
      ),
      isUserHome:
        userClubId && userFixture ? userFixture.homeClubId === userClubId : undefined,
      home: homeClub
        ? {
            clubId: homeClub.id,
            nomeCurto: homeClub.nomeCurto,
            sigla: homeClub.sigla,
            slug: homeClub.slug,
            corPrimaria: homeClub.corPrimaria,
            corSecundaria: homeClub.corSecundaria,
            pais: 'Brasil',
            bandeira: '🇧🇷',
          }
        : undefined,
      away: awayClub
        ? {
            clubId: awayClub.id,
            nomeCurto: awayClub.nomeCurto,
            sigla: awayClub.sigla,
            slug: awayClub.slug,
            corPrimaria: awayClub.corPrimaria,
            corSecundaria: awayClub.corSecundaria,
            pais: 'Brasil',
            bandeira: '🇧🇷',
          }
        : undefined,
      homeGoals: userFixture?.result?.homeGoals,
      awayGoals: userFixture?.result?.awayGoals,
      estadio: homeClub?.estadio,
    };

    const roundContinental = continentalTrack.forRound(r);
    const cupSpecs = getCbfCupWindowsForRound(r, roundContinental);
    // Strict club permanence: only include cup matches that actually involve the selected club and are already defined/drawn
    const cupEvents = cupSpecs
      .map((spec) =>
        buildCupEventForSpec(
          spec,
          r,
          scheduledAtMs,
          brtTime.timeLabel,
          rodadaAtual,
          temporadaAtual,
          userClubId,
          effectiveCups,
          clubs,
          true
        )
      )
      .filter((ev): ev is SeasonCalendarEvent => ev !== null);

    // Unified CBF 2026 chronological calendar metadata across all 4 competitions
    const libSpecs = getCbfCupWindowsForRound(r, 'libertadores');
    const sulaSpecs = getCbfCupWindowsForRound(r, 'sul_americana');
    const allUniqueCbfSpecsMap = new Map<string, CbfCupWindowSpec>();
    for (const s of [...libSpecs, ...sulaSpecs]) {
      allUniqueCbfSpecsMap.set(s.competitionId, s);
    }
    const allCbfSpecs = [...allUniqueCbfSpecsMap.values()];
    const allCbfCupEvents = allCbfSpecs
      .map((spec) => {
        const existing = cupEvents.find((e) => e.competitionId === spec.competitionId);
        if (existing) return existing;
        return buildCupEventForSpec(
          spec,
          r,
          scheduledAtMs,
          brtTime.timeLabel,
          rodadaAtual,
          temporadaAtual,
          userClubId,
          effectiveCups,
          clubs,
          false
        );
      })
      .filter((ev): ev is SeasonCalendarEvent => ev !== null);

    const cbfDedicatedCompetitions: CompetitionId[] = [
      'brasileirao',
      ...allCbfSpecs.map((s) => s.competitionId),
    ];

    allEvents.push(brasileiraoEvent, ...cupEvents);

    const hasLibertadores = cupSpecs.some((s) => s.competitionId === 'libertadores');
    const hasCopaDoBrasil = cupSpecs.some((s) => s.competitionId === 'copa_do_brasil');
    const hasSulAmericana = cupSpecs.some((s) => s.competitionId === 'sul_americana');
    const isFinalWeek = allCbfSpecs.some((s) => s.knockoutStage === 'final');

    let cbfDedicationCategory: CbfWeekDedicationCategory = 'brasileirao_exclusivo';
    let cbfDedicationShortLabel = 'Exclusiva Brasileirão';
    if (r === 1 || r === 2) {
      cbfDedicationCategory = 'pre_libertadores';
      cbfDedicationShortLabel = `Pré-Libertadores (${r === 1 ? 'Ida' : 'Volta'})`;
    } else if ([4, 7, 10, 13, 16, 19].includes(r)) {
      const md = [4, 7, 10, 13, 16, 19].indexOf(r) + 1;
      cbfDedicationCategory = 'conmebol_grupos';
      cbfDedicationShortLabel = `Grupos CONMEBOL · R${md}`;
    } else if ([5, 8, 14, 17, 23, 26, 30, 33].includes(r)) {
      cbfDedicationCategory = 'copa_do_brasil';
      const stageShort =
        r <= 8
          ? '3ª Fase'
          : r <= 17
            ? 'Oitavas'
            : r <= 26
              ? 'Quartas'
              : 'Semifinal';
      const legShort = [5, 14, 23, 30].includes(r) ? 'Ida' : 'Volta';
      cbfDedicationShortLabel = `Copa do Brasil · ${stageShort} (${legShort})`;
    } else if (r === 20 || r === 21) {
      cbfDedicationCategory = 'sula_playoffs';
      cbfDedicationShortLabel = `Playoffs Sul-Americana (${r === 20 ? 'Ida' : 'Volta'})`;
    } else if ([22, 24, 27, 29, 32, 34].includes(r)) {
      cbfDedicationCategory = 'conmebol_mata_mata';
      const stageShort = r <= 24 ? 'Oitavas' : r <= 29 ? 'Quartas' : 'Semifinal';
      const legShort = [22, 27, 32].includes(r) ? 'Ida' : 'Volta';
      cbfDedicationShortLabel = `CONMEBOL ${stageShort} (${legShort})`;
    } else if (r >= 35 && r <= 37) {
      cbfDedicationCategory = 'finais';
      cbfDedicationShortLabel =
        r === 35
          ? 'Final Única Copa do Brasil'
          : r === 36
            ? 'Final Única Sul-Americana'
            : 'Final Única Libertadores';
    } else if (r === 38) {
      cbfDedicationCategory = 'brasileirao_exclusivo';
      cbfDedicationShortLabel = 'Rodada Final Brasileirão';
    }

    const weekTheme: SeasonCalendarWeek['weekTheme'] = isFinalWeek
      ? 'finais'
      : hasLibertadores || hasSulAmericana
        ? 'libertadores_sula'
        : hasCopaDoBrasil
          ? 'copa_do_brasil'
          : 'brasileirao';

    const weekTypeLabel = isFinalWeek
      ? r === 35
        ? 'Semana da Grande Final Única da Copa do Brasil + Brasileirão'
        : r === 36
          ? 'Semana da Grande Final Única da Sul-Americana + Brasileirão'
          : 'Semana da Grande Final Única da Libertadores + Brasileirão'
      : hasLibertadores
        ? r <= 2
          ? 'Semana de Pré-Libertadores + Brasileirão Série A'
          : 'Semana de CONMEBOL Libertadores + Brasileirão Série A'
        : hasSulAmericana
          ? r === 20 || r === 21
            ? 'Semana de Playoffs da Sul-Americana (2º Sula × 3º Lib) + Brasileirão'
            : 'Semana de Copa Sul-Americana + Brasileirão Série A'
          : hasCopaDoBrasil
            ? 'Semana de Copa do Brasil + Brasileirão Série A'
            : r === 20 || r === 21
              ? 'Semana de Brasileirão (Janela CBF: Playoffs da Sul-Americana)'
              : 'Semana Exclusiva · Brasileirão Série A';

    weeks.push({
      weekNumber: r,
      roundNumber: r,
      turno: r <= 19 ? 1 : 2,
      scheduledAtMs,
      dateKeyBRT: dateParts.dateKeyBRT,
      dateLabelBRT: dateParts.dateLabelBRT,
      shortDateBRT: dateParts.shortDateBRT,
      weekdayLabelBRT: dateParts.weekdayLabelBRT,
      fixedTimeBRT: brtTime.timeLabel,
      weekTypeLabel,
      weekTheme,
      cbfDedicationCategory,
      cbfDedicationShortLabel,
      cbfDedicatedCompetitions,
      hasLibertadores,
      hasCopaDoBrasil,
      hasSulAmericana,
      isCurrentWeek,
      isCompletedWeek: isFinished,
      brasileiraoEvent,
      cupEvents,
      allCbfCupEvents,
    });
  }

  const currentFocusWeek = weeks.find((w) => w.isCurrentWeek) ?? weeks[weeks.length - 1];
  const currentDateKeyBRT =
    currentFocusWeek?.dateKeyBRT ?? toBrtDateParts(clockNowMs).dateKeyBRT;

  // Group events by dateKeyBRT and build Monthly EA FC 26 Calendar Grids
  const eventsByDateKey = new Map<string, SeasonCalendarEvent[]>();
  const themesByDateKey = new Map<
    string,
    Set<'brasileirao' | 'libertadores_sula' | 'copa_do_brasil' | 'finais'>
  >();

  for (const w of weeks) {
    const list = eventsByDateKey.get(w.dateKeyBRT) ?? [];
    list.push(w.brasileiraoEvent, ...w.cupEvents);
    eventsByDateKey.set(w.dateKeyBRT, list);

    const tSet = themesByDateKey.get(w.dateKeyBRT) ?? new Set();
    tSet.add(w.weekTheme);
    themesByDateKey.set(w.dateKeyBRT, tSet);
  }

  // Determine unique months spanned by the season
  const monthKeysSet = new Set<string>();
  for (const w of weeks) {
    monthKeysSet.add(w.dateKeyBRT.slice(0, 7));
  }
  const sortedMonthKeys = [...monthKeysSet].sort();

  const months: CalendarMonthPage[] = sortedMonthKeys.map((mKey) => {
    const [yStr, mStr] = mKey.split('-');
    const year = Number(yStr);
    const monthIndex = Number(mStr) - 1;
    const firstDayUtc = new Date(Date.UTC(year, monthIndex, 1));
    const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    const firstWeekdayMondayFirst = (firstDayUtc.getUTCDay() + 6) % 7;

    const totalCells = firstWeekdayMondayFirst + daysInMonth > 35 ? 42 : 35;
    const cells: CalendarDayCell[] = [];

    let eventCount = 0;
    let libertadoresCount = 0;
    let copaDoBrasilCount = 0;
    let sulAmericanaCount = 0;

    for (let cellIdx = 0; cellIdx < totalCells; cellIdx++) {
      const dayOffset = cellIdx - firstWeekdayMondayFirst;
      const cellDate = new Date(Date.UTC(year, monthIndex, 1 + dayOffset));
      const cYear = cellDate.getUTCFullYear();
      const cMonth = cellDate.getUTCMonth();
      const cDay = cellDate.getUTCDate();
      const sunFirst = cellDate.getUTCDay();
      const dd = String(cDay).padStart(2, '0');
      const mm = String(cMonth + 1).padStart(2, '0');
      const dateKeyBRT = `${cYear}-${mm}-${dd}`;
      const isCurrentMonth = cYear === year && cMonth === monthIndex;
      const dayEvents = eventsByDateKey.get(dateKeyBRT) ?? [];

      if (isCurrentMonth) {
        eventCount += dayEvents.length;
        libertadoresCount += dayEvents.filter((e) => e.competitionId === 'libertadores').length;
        copaDoBrasilCount += dayEvents.filter((e) => e.competitionId === 'copa_do_brasil').length;
        sulAmericanaCount += dayEvents.filter((e) => e.competitionId === 'sul_americana').length;
      }

      cells.push({
        dateKeyBRT,
        dayOfMonth: cDay,
        monthIndex: cMonth,
        year: cYear,
        weekdayIndexMondayFirst: (sunFirst + 6) % 7,
        weekdayShort: WEEKDAY_NAMES_SUN_FIRST[sunFirst],
        isCurrentMonth,
        isCurrentCareerDay: dateKeyBRT === currentDateKeyBRT,
        events: dayEvents,
        weekThemes: [...(themesByDateKey.get(dateKeyBRT) ?? [])],
      });
    }

    return {
      monthKey: mKey,
      year,
      monthIndex,
      title: `${MONTH_NAMES_PT[monthIndex]} ${year}`,
      cells,
      eventCount,
      libertadoresCount,
      copaDoBrasilCount,
      sulAmericanaCount,
    };
  });

  return {
    temporada: temporadaAtual,
    rodadaAtual,
    currentDateKeyBRT,
    fixedSlot1BRT: config.horarioRodada1,
    fixedSlot2BRT: config.horarioRodada2,
    clubContinentalTrack: continentalTrack.track,
    clubContinentalStatusLabel: continentalTrack.label,
    weeks,
    months,
  };
}

const HERO_COMPETITION_TIE_PRIORITY: Record<CompetitionId, number> = {
  libertadores: 0,
  sul_americana: 1,
  copa_do_brasil: 2,
  brasileirao: 3,
};

/**
 * Aggregates the next unplayed match for each active competition the club is currently
 * participating in (Brasileirão, Libertadores, Sul-Americana, Copa do Brasil), ordered
 * chronologically by round number (and midweek cup/continental before weekend Brasileirão
 * when two matches occur in the same round cycle).
 */
export function getClubUpcomingMatchesByCompetition(
  calendar: BuiltSeasonCalendar,
  rodadaAtual: number
): SeasonCalendarEvent[] {
  const nextRound = Math.max(1, Math.min(38, rodadaAtual + 1));
  const seen = new Set<CompetitionId>();
  const upcoming: SeasonCalendarEvent[] = [];

  for (const week of calendar.weeks) {
    if (week.weekNumber < nextRound) continue;

    for (const cupEv of week.cupEvents) {
      if (
        cupEv.status !== 'encerrado' &&
        !seen.has(cupEv.competitionId) &&
        cupEv.home &&
        cupEv.away
      ) {
        seen.add(cupEv.competitionId);
        upcoming.push(cupEv);
      }
    }

    if (
      week.brasileiraoEvent.status !== 'encerrado' &&
      !seen.has('brasileirao') &&
      week.brasileiraoEvent.home &&
      week.brasileiraoEvent.away
    ) {
      seen.add('brasileirao');
      upcoming.push(week.brasileiraoEvent);
    }
  }

  upcoming.sort(
    (a, b) =>
      a.roundNumber - b.roundNumber ||
      HERO_COMPETITION_TIE_PRIORITY[a.competitionId] -
        HERO_COMPETITION_TIE_PRIORITY[b.competitionId]
  );

  // If the season has finished (round 38 completed), gracefully fall back to the final Brasileirão match
  if (upcoming.length === 0 && calendar.weeks.length > 0) {
    const lastWeek = calendar.weeks[calendar.weeks.length - 1];
    if (lastWeek.brasileiraoEvent.home && lastWeek.brasileiraoEvent.away) {
      upcoming.push(lastWeek.brasileiraoEvent);
    }
  }

  return upcoming;
}

export type MarketAuctionWindowId = 'inicio_temporada' | 'meio_temporada' | 'proximo_inicio';

export type MarketAuctionWindowStatus =
  | 'open'
  | 'opening_soon'
  | 'upcoming'
  | 'closed_until_next_season';

export interface MarketCrucialMatchRef {
  id: string;
  roundNumber: number;
  competitionId: CompetitionId;
  competitionShortName: string;
  logoUrl: string;
  stageLabel: string;
  shortDateBRT: string;
  fixedTimeBRT: string;
  opponentName: string;
  isProjectedMilestone?: boolean;
}

export interface MarketCycleStep {
  id: MarketAuctionWindowId;
  label: string;
  rangeLabel: string;
  state: 'completed' | 'open' | 'next' | 'future';
}

export interface MarketRoundAlert {
  kind: 'open' | 'closing' | 'upcoming_next_season';
  label: string;
  detail: string;
}

export interface MarketAuctionCalendarSchedule {
  activeOrNextWindowId: MarketAuctionWindowId;
  status: MarketAuctionWindowStatus;
  isWindowOpen: boolean;
  badgeLabel: string;
  headline: string;
  description: string;
  roundsUntilOpen: number;
  roundsRemainingOpen: number;
  nextWindowLabel: string;
  activeAuctionsCount: number;
  cycleSteps: MarketCycleStep[];
  crucialMatches: MarketCrucialMatchRef[];
  roundAlerts: Record<number, MarketRoundAlert>;
}

/**
 * Returns true when the seasonal transfer/auction window is currently open:
 * - Início de Temporada: Rounds 0..3
 * - Meio de Temporada: Rounds 18..21
 * After Round 21, auctions stay closed until the Start of the Next Season (alternating Início -> Meio -> Início...).
 */
export function isMarketAuctionWindowOpen(rodadaAtual: number): boolean {
  return rodadaAtual <= 3 || (rodadaAtual >= 18 && rodadaAtual <= 21);
}

/**
 * Builds the recurring seasonal Market & Auction Window notification schedule for the Calendar panel,
 * connecting each alternating window (Início de Temporada -> Meio de Temporada -> Início da Próxima Temporada)
 * to the club's upcoming crucial matches (Libertadores, Sul-Americana, Copa do Brasil, and Brasileirão milestones).
 */
export function buildMarketAuctionWindowSchedule(params: {
  calendar: BuiltSeasonCalendar;
  rodadaAtual: number;
  temporadaAtual: number;
  activeClubId: string | null;
  activeAuctionsCount?: number;
}): MarketAuctionCalendarSchedule {
  const {
    calendar,
    rodadaAtual,
    temporadaAtual,
    activeClubId,
    activeAuctionsCount = 0,
  } = params;

  const nextSeasonYear = temporadaAtual + 1;
  const isStartOpen = rodadaAtual <= 3;
  const isMidOpen = rodadaAtual >= 18 && rodadaAtual <= 21;
  const isWindowOpen = isStartOpen || isMidOpen;

  let activeOrNextWindowId: MarketAuctionWindowId;
  let status: MarketAuctionWindowStatus;
  let badgeLabel: string;
  let headline: string;
  let description: string;
  let roundsUntilOpen = 0;
  let roundsRemainingOpen = 0;
  let nextWindowLabel: string;

  if (isStartOpen) {
    activeOrNextWindowId = 'inicio_temporada';
    status = 'open';
    roundsRemainingOpen = Math.max(0, 3 - rodadaAtual);
    badgeLabel = 'Janela Aberta · Início';
    headline = `Leilões de Início de Temporada ${temporadaAtual} abertos`;
    description =
      roundsRemainingOpen === 0
        ? `Última rodada da janela de início! Após a Rodada 3, o mercado de leilões só reabre na Janela de Meio de Temporada (Rodadas 18–21).`
        : `Reforce o elenco para as estreias da temporada. Restam ${roundsRemainingOpen} ${roundsRemainingOpen === 1 ? 'rodada' : 'rodadas'} antes do fechamento; depois, só na Janela de Meio (R18–R21).`;
    nextWindowLabel = `Meio de Temporada ${temporadaAtual} (R18–R21)`;
  } else if (rodadaAtual < 18) {
    activeOrNextWindowId = 'meio_temporada';
    roundsUntilOpen = 18 - rodadaAtual;
    status = roundsUntilOpen <= 4 ? 'opening_soon' : 'upcoming';
    badgeLabel =
      roundsUntilOpen <= 4
        ? `Abre em ${roundsUntilOpen} ${roundsUntilOpen === 1 ? 'rodada' : 'rodadas'}`
        : `Próxima: Meio`;
    headline =
      roundsUntilOpen <= 4
        ? `Alerta de Leilão: Janela de Meio de Temporada abre em ${roundsUntilOpen} ${roundsUntilOpen === 1 ? 'rodada' : 'rodadas'}!`
        : `Próximo período de leilões: Janela de Meio de Temporada`;
    description = `A janela de meio de temporada abre na Rodada 18 às vésperas da decisão dos Grupos CONMEBOL e do início do mata-mata. Após a Rodada 21, o mercado só volta no Início de ${nextSeasonYear}.`;
    nextWindowLabel = `Início de ${nextSeasonYear} (R0–R3)`;
  } else if (isMidOpen) {
    activeOrNextWindowId = 'meio_temporada';
    status = 'open';
    roundsRemainingOpen = Math.max(0, 21 - rodadaAtual);
    badgeLabel = 'Janela Aberta · Meio';
    headline = `Leilões de Meio de Temporada ${temporadaAtual} abertos`;
    description =
      roundsRemainingOpen === 0
        ? `Última rodada de leilões desta temporada! Aproveite antes dos jogos decisivos de mata-mata — depois a janela só reabre no Início de ${nextSeasonYear}.`
        : `Janela aberta próximo aos confrontos decisivos de Copa e virada do Brasileirão. Restam ${roundsRemainingOpen} ${roundsRemainingOpen === 1 ? 'rodada' : 'rodadas'}; depois, só no Início de ${nextSeasonYear}.`;
    nextWindowLabel = `Início de ${nextSeasonYear} (R0–R3)`;
  } else {
    activeOrNextWindowId = 'proximo_inicio';
    roundsUntilOpen = Math.max(1, 38 - rodadaAtual + 1);
    status = rodadaAtual >= 35 ? 'opening_soon' : 'closed_until_next_season';
    badgeLabel =
      rodadaAtual >= 35
        ? `Reabre em ${roundsUntilOpen} ${roundsUntilOpen === 1 ? 'rodada' : 'rodadas'}`
        : `Fechada · Só em ${nextSeasonYear}`;
    headline = `Janela de Meio encerrada · Próximos leilões no Início de ${nextSeasonYear}`;
    description = `O período de meio de temporada encerrou na Rodada 21. O elenco está fechado para a reta final de ${temporadaAtual}; os leilões reabrem no Início da Temporada ${nextSeasonYear} (R0–R3) e depois no Meio de ${nextSeasonYear}.`;
    nextWindowLabel = `Meio de ${nextSeasonYear} (R18–R21)`;
  }

  const cycleSteps: MarketCycleStep[] = [
    {
      id: 'inicio_temporada',
      label: `Início ${temporadaAtual}`,
      rangeLabel: 'R0–R3',
      state: isStartOpen ? 'open' : 'completed',
    },
    {
      id: 'meio_temporada',
      label: `Meio ${temporadaAtual}`,
      rangeLabel: 'R18–R21',
      state: isMidOpen ? 'open' : rodadaAtual < 18 ? 'next' : 'completed',
    },
    {
      id: 'proximo_inicio',
      label: `Início ${nextSeasonYear}`,
      rangeLabel: 'R0–R3',
      state: rodadaAtual > 21 ? 'next' : 'future',
    },
  ];

  // Collect the club's crucial upcoming matches around the active or next market window
  const crucialMatches: MarketCrucialMatchRef[] = [];
  const rangeStart =
    activeOrNextWindowId === 'inicio_temporada'
      ? Math.max(1, rodadaAtual + 1)
      : activeOrNextWindowId === 'meio_temporada'
        ? Math.max(rodadaAtual + 1, 16)
        : Math.max(rodadaAtual + 1, 27);
  const rangeEnd =
    activeOrNextWindowId === 'inicio_temporada'
      ? 6
      : activeOrNextWindowId === 'meio_temporada'
        ? 26
        : 38;

  const extractOpponent = (ev: SeasonCalendarEvent): string => {
    if (!ev.home || !ev.away) return ev.stageLabel;
    if (activeClubId && ev.home.clubId === activeClubId) return `× ${ev.away.nomeCurto} (Casa)`;
    if (activeClubId && ev.away.clubId === activeClubId) return `× ${ev.home.nomeCurto} (Fora)`;
    return `${ev.home.nomeCurto} × ${ev.away.nomeCurto}`;
  };

  // Prioritize decisive cup & continental matches first
  for (const w of calendar.weeks) {
    if (w.roundNumber < rangeStart || w.roundNumber > rangeEnd) continue;
    for (const ev of w.cupEvents) {
      if (ev.status === 'encerrado') continue;
      crucialMatches.push({
        id: ev.id,
        roundNumber: w.roundNumber,
        competitionId: ev.competitionId,
        competitionShortName: ev.competitionShortName,
        logoUrl: ev.logoUrl,
        stageLabel: ev.stageLabel,
        shortDateBRT: ev.shortDateBRT,
        fixedTimeBRT: ev.fixedTimeBRT,
        opponentName: extractOpponent(ev),
      });
    }
  }

  // Add CBF knockout milestones near the Mid-Season window if knockout draws haven't happened yet
  if (activeOrNextWindowId === 'meio_temporada' && crucialMatches.length < 3) {
    const milestoneRounds: Array<{
      r: number;
      comp: CompetitionId;
      name: string;
      logo: string;
      stage: string;
    }> = [];
    if (calendar.clubContinentalTrack === 'libertadores' || calendar.clubContinentalTrack === 'libertadores_to_sula') {
      milestoneRounds.push({
        r: 22,
        comp: 'libertadores',
        name: 'Libertadores',
        logo: '/assets/libertadores-logo.png',
        stage: 'Oitavas de Final (Ida · Pós-Janela)',
      });
    } else if (calendar.clubContinentalTrack === 'sul_americana') {
      milestoneRounds.push({
        r: 20,
        comp: 'sul_americana',
        name: 'Sul-Americana',
        logo: '/assets/sul-americana-logo.png',
        stage: 'Playoffs / Oitavas (Durante Janela)',
      });
    }
    milestoneRounds.push({
      r: 23,
      comp: 'copa_do_brasil',
      name: 'Copa do Brasil',
      logo: '/assets/copa-do-brasil-logo.png',
      stage: 'Quartas de Final (Ida · Pós-Janela)',
    });

    for (const ms of milestoneRounds) {
      if (crucialMatches.length >= 4) break;
      if (ms.r <= rodadaAtual) continue;
      if (crucialMatches.some((m) => m.roundNumber === ms.r && m.competitionId === ms.comp)) continue;
      const wk = calendar.weeks.find((w) => w.roundNumber === ms.r);
      if (!wk) continue;
      crucialMatches.push({
        id: `milestone_${ms.comp}_r${ms.r}`,
        roundNumber: ms.r,
        competitionId: ms.comp,
        competitionShortName: ms.name,
        logoUrl: ms.logo,
        stageLabel: ms.stage,
        shortDateBRT: wk.shortDateBRT,
        fixedTimeBRT: wk.fixedTimeBRT,
        opponentName: 'Chaveamento definido após fase anterior',
        isProjectedMilestone: true,
      });
    }
  }

  // Ensure at least key Brasileirão matches (Opening, Mid-season turn, or Final stretch) are listed
  if (crucialMatches.length < 3) {
    const keyBrRounds =
      activeOrNextWindowId === 'inicio_temporada'
        ? [1, 2, 4]
        : activeOrNextWindowId === 'meio_temporada'
          ? [18, 19, 20, 21]
          : [36, 37, 38];
    for (const r of keyBrRounds) {
      if (crucialMatches.length >= 4) break;
      if (r <= rodadaAtual) continue;
      const wk = calendar.weeks.find((w) => w.roundNumber === r);
      if (!wk || wk.brasileiraoEvent.status === 'encerrado') continue;
      crucialMatches.push({
        id: wk.brasileiraoEvent.id,
        roundNumber: r,
        competitionId: 'brasileirao',
        competitionShortName: 'Brasileirão',
        logoUrl: '/assets/brasileirao-2026-logo.png',
        stageLabel:
          r === 19
            ? 'Fechamento do 1º Turno · Rodada 19'
            : r === 20
              ? 'Abertura do 2º Turno · Rodada 20'
              : r === 38
                ? 'Rodada Final · Decisão da Série A'
                : wk.brasileiraoEvent.stageLabel,
        shortDateBRT: wk.shortDateBRT,
        fixedTimeBRT: wk.fixedTimeBRT,
        opponentName: extractOpponent(wk.brasileiraoEvent),
      });
    }
  }

  crucialMatches.sort((a, b) => a.roundNumber - b.roundNumber);

  const roundAlerts: Record<number, MarketRoundAlert> = {
    1: {
      kind: 'open',
      label: `Janela de Início de Temporada Aberta (R0–R3)`,
      detail: 'Leilões de jogadores liberados antes das estreias em Copas e Brasileirão',
    },
    3: {
      kind: 'closing',
      label: 'Fechamento da Janela de Início',
      detail: 'Última rodada de leilões até a Janela de Meio de Temporada (Rodada 18)',
    },
    18: {
      kind: 'open',
      label: `Abertura da Janela de Meio de Temporada (R18–R21)`,
      detail: 'Leilões abertos próximo à decisão dos Grupos CONMEBOL e início do mata-mata',
    },
    21: {
      kind: 'closing',
      label: 'Encerramento da Janela de Meio de Temporada',
      detail: `Última rodada de leilões em ${temporadaAtual} — próxima abertura no Início de ${nextSeasonYear}`,
    },
    38: {
      kind: 'upcoming_next_season',
      label: `Próxima Janela: Início da Temporada ${nextSeasonYear} (R0–R3)`,
      detail: `Mercado de leilões reabre logo após a Rodada 38 (ciclo Início → Meio → Início)`,
    },
  };

  return {
    activeOrNextWindowId,
    status,
    isWindowOpen,
    badgeLabel,
    headline,
    description,
    roundsUntilOpen,
    roundsRemainingOpen,
    nextWindowLabel,
    activeAuctionsCount,
    cycleSteps,
    crucialMatches: crucialMatches.slice(0, 4),
    roundAlerts,
  };
}


