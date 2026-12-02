import {
  Club,
  CompetitionId,
  ContinentalTournamentState,
  Fixture,
  KnockoutStageId,
  KnockoutTie,
  Player,
  Position,
  SeasonCupsState,
  StandingRow,
  TournamentGroup,
  TournamentGroupRow,
  TournamentMatch,
  TournamentParticipant,
} from '../types/domain';
import { CLUBS_2026_SEEDS } from '../data/clubs2026';
import { SERIE_B_CLUBS } from '../data/serieBClubs';
import { computeLineupEffectiveOverall } from './formations';
import { createRng, hashString } from './rng';

/**
 * Real South American clubs from the 2026 CONMEBOL Libertadores edition.
 * 22 enter the Group Stage directly (+ 4 Brazilian G4 clubs = 26 direct),
 * and 6 enter the Pré-Libertadores (+ 2 Brazilian 5th/6th clubs = 8 in Prelim competing for 4 Group Stage spots).
 */
export const LIBERTADORES_2026_FOREIGN_CLUBS: ReadonlyArray<Omit<TournamentParticipant, 'isSerieAClub'>> = [
  // Argentina
  { id: 'sa_river_plate', nome: 'CA River Plate', nomeCurto: 'River Plate', sigla: 'RIV', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#D61F2C', corSecundaria: '#FFFFFF', slug: 'arg-river-plate', overall: 82 },
  { id: 'sa_boca_juniors', nome: 'CA Boca Juniors', nomeCurto: 'Boca Juniors', sigla: 'BOC', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#003B7A', corSecundaria: '#F6C101', slug: 'arg-boca-juniors', overall: 81 },
  { id: 'sa_racing_club', nome: 'Racing Club', nomeCurto: 'Racing Club', sigla: 'RAC', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#6EC1E4', corSecundaria: '#FFFFFF', slug: 'arg-racing-club', overall: 80 },
  { id: 'sa_velez', nome: 'Vélez Sarsfield', nomeCurto: 'Vélez Sarsfield', sigla: 'VEL', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#004B8D', corSecundaria: '#FFFFFF', slug: 'arg-velez-sarsfield', overall: 79 },
  { id: 'sa_estudiantes', nome: 'Estudiantes de La Plata', nomeCurto: 'Estudiantes', sigla: 'EST', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#C8102E', corSecundaria: '#FFFFFF', slug: 'arg-estudiantes-de-la-plata', overall: 79 },
  { id: 'sa_talleres', nome: 'CA Talleres', nomeCurto: 'Talleres', sigla: 'TAL', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#0A2240', corSecundaria: '#FFFFFF', slug: 'arg-talleres-cordoba', overall: 78 },
  { id: 'sa_huracan', nome: 'CA Huracán', nomeCurto: 'Huracán', sigla: 'HUR', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#DA291C', corSecundaria: '#FFFFFF', slug: 'arg-huracan', overall: 77 },
  // Uruguai
  { id: 'sa_penarol', nome: 'CA Peñarol', nomeCurto: 'Peñarol', sigla: 'PEN', pais: 'Uruguai', bandeira: '🇺🇾', corPrimaria: '#F5B800', corSecundaria: '#111111', slug: 'uru-penarol', overall: 79 },
  { id: 'sa_nacional_uru', nome: 'Club Nacional de Football', nomeCurto: 'Nacional-URU', sigla: 'NAC', pais: 'Uruguai', bandeira: '🇺🇾', corPrimaria: '#0033A0', corSecundaria: '#FFFFFF', slug: 'uru-nacional', overall: 78 },
  { id: 'sa_defensor', nome: 'Defensor Sporting', nomeCurto: 'Defensor', sigla: 'DEF', pais: 'Uruguai', bandeira: '🇺🇾', corPrimaria: '#5B2C6F', corSecundaria: '#FFFFFF', slug: 'uru-defensor-sporting', overall: 75 },
  // Colômbia
  { id: 'sa_atletico_nacional', nome: 'Atlético Nacional', nomeCurto: 'Atlético Nacional', sigla: 'ATN', pais: 'Colômbia', bandeira: '🇨🇴', corPrimaria: '#008751', corSecundaria: '#FFFFFF', slug: 'col-atletico-nacional', overall: 78 },
  { id: 'sa_millonarios', nome: 'Millonarios FC', nomeCurto: 'Millonarios', sigla: 'MIL', pais: 'Colômbia', bandeira: '🇨🇴', corPrimaria: '#003893', corSecundaria: '#FFFFFF', slug: 'col-millonarios', overall: 77 },
  { id: 'sa_junior_baq', nome: 'Junior Barranquilla', nomeCurto: 'Junior', sigla: 'JUN', pais: 'Colômbia', bandeira: '🇨🇴', corPrimaria: '#CE1126', corSecundaria: '#002D72', slug: 'col-junior-barranquilla', overall: 77 },
  // Equador
  { id: 'sa_ldu_quito', nome: 'LDU Quito', nomeCurto: 'LDU Quito', sigla: 'LDU', pais: 'Equador', bandeira: '🇪🇨', corPrimaria: '#1D2951', corSecundaria: '#FFFFFF', slug: 'ecu-ldu-quito', overall: 79 },
  { id: 'sa_ind_del_valle', nome: 'Independiente del Valle', nomeCurto: 'Ind. del Valle', sigla: 'IDV', pais: 'Equador', bandeira: '🇪🇨', corPrimaria: '#1E293B', corSecundaria: '#EC4899', slug: 'ecu-independiente-del-valle', overall: 79 },
  { id: 'sa_barcelona_sc', nome: 'Barcelona SC', nomeCurto: 'Barcelona-EQU', sigla: 'BSC', pais: 'Equador', bandeira: '🇪🇨', corPrimaria: '#FACC15', corSecundaria: '#B91C1C', slug: 'ecu-barcelona-sc', overall: 77 },
  // Chile
  { id: 'sa_colo_colo', nome: 'CSD Colo-Colo', nomeCurto: 'Colo-Colo', sigla: 'COL', pais: 'Chile', bandeira: '🇨🇱', corPrimaria: '#111111', corSecundaria: '#FFFFFF', slug: 'chi-colo-colo', overall: 78 },
  { id: 'sa_univ_chile', nome: 'Universidad de Chile', nomeCurto: 'Univ. de Chile', sigla: 'UCH', pais: 'Chile', bandeira: '🇨🇱', corPrimaria: '#003399', corSecundaria: '#CC0000', slug: 'chi-universidad-de-chile', overall: 77 },
  { id: 'sa_univ_catolica', nome: 'Universidad Católica', nomeCurto: 'Univ. Católica', sigla: 'UCA', pais: 'Chile', bandeira: '🇨🇱', corPrimaria: '#1D4ED8', corSecundaria: '#FFFFFF', slug: 'chi-universidad-catolica', overall: 76 },
  // Paraguai
  { id: 'sa_olimpia', nome: 'Club Olimpia', nomeCurto: 'Olimpia', sigla: 'OLI', pais: 'Paraguai', bandeira: '🇵🇾', corPrimaria: '#111111', corSecundaria: '#FFFFFF', slug: 'par-club-olimpia', overall: 78 },
  { id: 'sa_cerro_porteno', nome: 'Club Cerro Porteño', nomeCurto: 'Cerro Porteño', sigla: 'CER', pais: 'Paraguai', bandeira: '🇵🇾', corPrimaria: '#B91C1C', corSecundaria: '#1E3A8A', slug: 'par-cerro-porteno', overall: 77 },
  { id: 'sa_libertad', nome: 'Club Libertad', nomeCurto: 'Libertad', sigla: 'LIB', pais: 'Paraguai', bandeira: '🇵🇾', corPrimaria: '#1F2937', corSecundaria: '#FFFFFF', slug: 'par-libertad', overall: 77 },
  // Peru
  { id: 'sa_universitario', nome: 'Universitario de Deportes', nomeCurto: 'Universitario', sigla: 'UNI', pais: 'Peru', bandeira: '🇵🇪', corPrimaria: '#7F1D1D', corSecundaria: '#FEF3C7', slug: 'per-universitario', overall: 75 },
  { id: 'sa_alianza_lima', nome: 'Club Alianza Lima', nomeCurto: 'Alianza Lima', sigla: 'ALI', pais: 'Peru', bandeira: '🇵🇪', corPrimaria: '#1E3A8A', corSecundaria: '#FFFFFF', slug: 'per-alianza-lima', overall: 75 },
  { id: 'sa_sporting_cristal', nome: 'Sporting Cristal', nomeCurto: 'Sporting Cristal', sigla: 'SCR', pais: 'Peru', bandeira: '🇵🇪', corPrimaria: '#0284C7', corSecundaria: '#FFFFFF', slug: 'per-sporting-cristal', overall: 75 },
  // Bolívia & Venezuela
  { id: 'sa_bolivar', nome: 'Club Bolívar', nomeCurto: 'Bolívar', sigla: 'BOL', pais: 'Bolívia', bandeira: '🇧🇴', corPrimaria: '#38BDF8', corSecundaria: '#FFFFFF', slug: 'bol-bolivar', overall: 76 },
  { id: 'sa_the_strongest', nome: 'The Strongest', nomeCurto: 'The Strongest', sigla: 'STR', pais: 'Bolívia', bandeira: '🇧🇴', corPrimaria: '#EAB308', corSecundaria: '#111111', slug: 'bol-the-strongest', overall: 75 },
  { id: 'sa_dep_tachira', nome: 'Deportivo Táchira', nomeCurto: 'Dep. Táchira', sigla: 'TAC', pais: 'Venezuela', bandeira: '🇻🇪', corPrimaria: '#FACC15', corSecundaria: '#111111', slug: 'ven-deportivo-tachira', overall: 74 },
  { id: 'sa_caracas', nome: 'Caracas FC', nomeCurto: 'Caracas FC', sigla: 'CAR', pais: 'Venezuela', bandeira: '🇻🇪', corPrimaria: '#DC2626', corSecundaria: '#111111', slug: 'ven-caracas-fc', overall: 74 },
  { id: 'sa_nacional_potosi', nome: 'CA Nacional Potosí', nomeCurto: 'Nacional Potosí', sigla: 'NPO', pais: 'Bolívia', bandeira: '🇧🇴', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', slug: 'bol-nacional-potosi', overall: 73 },
];

/**
 * Real South American clubs from the 2026 CONMEBOL Sul-Americana edition.
 * 26 foreign clubs join the 6 Brazilian qualifiers (7th–12th in previous Brasileirão) = 32 Group Stage clubs.
 */
export const SUL_AMERICANA_2026_FOREIGN_CLUBS: ReadonlyArray<Omit<TournamentParticipant, 'isSerieAClub'>> = [
  // Argentina
  { id: 'sula_independiente', nome: 'CA Independiente', nomeCurto: 'Independiente', sigla: 'IND', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', slug: 'arg-independiente', overall: 79 },
  { id: 'sula_san_lorenzo', nome: 'CA San Lorenzo', nomeCurto: 'San Lorenzo', sigla: 'SLO', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#1E3A8A', corSecundaria: '#DC2626', slug: 'arg-san-lorenzo', overall: 78 },
  { id: 'sula_lanus', nome: 'CA Lanús', nomeCurto: 'Lanús', sigla: 'LAN', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#7F1D1D', corSecundaria: '#FFFFFF', slug: 'arg-lanus', overall: 78 },
  { id: 'sula_defensa', nome: 'Defensa y Justicia', nomeCurto: 'Defensa y Justicia', sigla: 'DYJ', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#15803D', corSecundaria: '#FACC15', slug: 'arg-defensa-y-justicia', overall: 77 },
  { id: 'sula_argentinos', nome: 'Argentinos Juniors', nomeCurto: 'Argentinos Jrs', sigla: 'ARG', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', slug: 'arg-argentinos-juniors', overall: 77 },
  { id: 'sula_belgrano', nome: 'CA Belgrano', nomeCurto: 'Belgrano', sigla: 'BEL', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#0284C7', corSecundaria: '#FFFFFF', slug: 'arg-belgrano', overall: 76 },
  { id: 'sula_godoy_cruz', nome: 'Godoy Cruz', nomeCurto: 'Godoy Cruz', sigla: 'GOD', pais: 'Argentina', bandeira: '🇦🇷', corPrimaria: '#1D4ED8', corSecundaria: '#FFFFFF', slug: 'arg-godoy-cruz', overall: 76 },
  // Uruguai
  { id: 'sula_danubio', nome: 'Danubio FC', nomeCurto: 'Danubio', sigla: 'DAN', pais: 'Uruguai', bandeira: '🇺🇾', corPrimaria: '#111111', corSecundaria: '#FFFFFF', slug: 'uru-danubio', overall: 75 },
  { id: 'sula_wanderers', nome: 'Montevideo Wanderers', nomeCurto: 'Wanderers-URU', sigla: 'WAN', pais: 'Uruguai', bandeira: '🇺🇾', corPrimaria: '#1F2937', corSecundaria: '#FFFFFF', slug: 'uru-montevideo-wanderers', overall: 74 },
  { id: 'sula_racing_uru', nome: 'Racing de Montevideo', nomeCurto: 'Racing-URU', sigla: 'RCU', pais: 'Uruguai', bandeira: '🇺🇾', corPrimaria: '#16A34A', corSecundaria: '#FFFFFF', slug: 'uru-racing-montevideo', overall: 74 },
  // Colômbia
  { id: 'sula_america_cali', nome: 'América de Cali', nomeCurto: 'América de Cali', sigla: 'AMC', pais: 'Colômbia', bandeira: '🇨🇴', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', slug: 'col-america-de-cali', overall: 77 },
  { id: 'sula_ind_medellin', nome: 'Independiente Medellín', nomeCurto: 'Ind. Medellín', sigla: 'DIM', pais: 'Colômbia', bandeira: '🇨🇴', corPrimaria: '#B91C1C', corSecundaria: '#1D4ED8', slug: 'col-independiente-medellin', overall: 77 },
  { id: 'sula_deportivo_cali', nome: 'Deportivo Cali', nomeCurto: 'Deportivo Cali', sigla: 'CAL', pais: 'Colômbia', bandeira: '🇨🇴', corPrimaria: '#047857', corSecundaria: '#FFFFFF', slug: 'col-deportivo-cali', overall: 76 },
  { id: 'sula_once_caldas', nome: 'Once Caldas', nomeCurto: 'Once Caldas', sigla: 'ONC', pais: 'Colômbia', bandeira: '🇨🇴', corPrimaria: '#1E293B', corSecundaria: '#FFFFFF', slug: 'col-once-caldas', overall: 75 },
  // Chile
  { id: 'sula_palestino', nome: 'CD Palestino', nomeCurto: 'Palestino', sigla: 'PAL', pais: 'Chile', bandeira: '🇨🇱', corPrimaria: '#15803D', corSecundaria: '#DC2626', slug: 'chi-palestino', overall: 76 },
  { id: 'sula_union_espanola', nome: 'Unión Española', nomeCurto: 'Unión Española', sigla: 'UES', pais: 'Chile', bandeira: '🇨🇱', corPrimaria: '#B91C1C', corSecundaria: '#FACC15', slug: 'chi-union-espanola', overall: 75 },
  { id: 'sula_coquimbo', nome: 'Coquimbo Unido', nomeCurto: 'Coquimbo Unido', sigla: 'COQ', pais: 'Chile', bandeira: '🇨🇱', corPrimaria: '#EAB308', corSecundaria: '#111111', slug: 'chi-coquimbo-unido', overall: 74 },
  // Equador
  { id: 'sula_emelec', nome: 'CS Emelec', nomeCurto: 'Emelec', sigla: 'EME', pais: 'Equador', bandeira: '🇪🇨', corPrimaria: '#1D4ED8', corSecundaria: '#94A3B8', slug: 'ecu-emelec', overall: 76 },
  { id: 'sula_aucas', nome: 'SD Aucas', nomeCurto: 'Aucas', sigla: 'AUC', pais: 'Equador', bandeira: '🇪🇨', corPrimaria: '#FACC15', corSecundaria: '#DC2626', slug: 'ecu-aucas', overall: 75 },
  { id: 'sula_catolica_equ', nome: 'Univ. Católica de Quito', nomeCurto: 'U. Católica-EQU', sigla: 'UCE', pais: 'Equador', bandeira: '🇪🇨', corPrimaria: '#0284C7', corSecundaria: '#FFFFFF', slug: 'ecu-universidad-catolica-quito', overall: 75 },
  // Paraguai
  { id: 'sula_guarani_par', nome: 'Club Guaraní', nomeCurto: 'Guaraní-PAR', sigla: 'GUA', pais: 'Paraguai', bandeira: '🇵🇾', corPrimaria: '#EAB308', corSecundaria: '#111111', slug: 'par-guarani', overall: 76 },
  { id: 'sula_nacional_par', nome: 'Club Nacional-PAR', nomeCurto: 'Nacional-PAR', sigla: 'NCP', pais: 'Paraguai', bandeira: '🇵🇾', corPrimaria: '#1E3A8A', corSecundaria: '#DC2626', slug: 'par-nacional-asuncion', overall: 75 },
  { id: 'sula_ameliano', nome: 'Sportivo Ameliano', nomeCurto: 'Sp. Ameliano', sigla: 'AME', pais: 'Paraguai', bandeira: '🇵🇾', corPrimaria: '#1D4ED8', corSecundaria: '#FFFFFF', slug: 'par-sportivo-ameliano', overall: 74 },
  // Peru & Bolívia
  { id: 'sula_melgar', nome: 'FBC Melgar', nomeCurto: 'Melgar', sigla: 'MEL', pais: 'Peru', bandeira: '🇵🇪', corPrimaria: '#B91C1C', corSecundaria: '#111111', slug: 'per-melgar', overall: 75 },
  { id: 'sula_cienciano', nome: 'Club Cienciano', nomeCurto: 'Cienciano', sigla: 'CIE', pais: 'Peru', bandeira: '🇵🇪', corPrimaria: '#DC2626', corSecundaria: '#FFFFFF', slug: 'per-cienciano', overall: 74 },
  { id: 'sula_wilstermann', nome: 'Jorge Wilstermann', nomeCurto: 'Wilstermann', sigla: 'WIL', pais: 'Bolívia', bandeira: '🇧🇴', corPrimaria: '#991B1B', corSecundaria: '#1E3A8A', slug: 'bol-jorge-wilstermann', overall: 74 },
];

/**
 * Additional real Brazilian clubs from Copa do Brasil 2026, Série B & relegated Série A clubs
 * to complement the 20 current Série A clubs in the 32-club 3ª Fase (Pré-Oitavas) across all seasons.
 */
export const COPA_DO_BRASIL_2026_NATIONAL_POOL: ReadonlyArray<Omit<TournamentParticipant, 'isSerieAClub'>> = [
  ...SERIE_B_CLUBS,
  ...CLUBS_2026_SEEDS.filter((seed) => !SERIE_B_CLUBS.some((b) => b.id === seed.id)),
].map((b) => ({
  id: b.id,
  nome: b.nome,
  nomeCurto: b.nomeCurto,
  sigla: b.sigla,
  pais: 'Brasil',
  bandeira: '🇧🇷',
  corPrimaria: b.corPrimaria,
  corSecundaria: b.corSecundaria,
  slug: b.slug,
  overall: b.tierOverall,
}));

export const GROUP_STAGE_TRIGGER_ROUNDS = [4, 7, 10, 13, 16, 19] as const;

export function computeClubEffectiveOverall(club: Club, allPlayers: Player[]): number {
  const clubPlayers = allPlayers.filter((p) => p.clubeId === club.id);
  if (clubPlayers.length === 0) return Math.max(70, Math.min(84, Math.round(club.reputacao * 0.9)));
  const byId = new Map(clubPlayers.map((p) => [p.id, p]));
  let starters = club.tatica.titulares
    .map((id) => byId.get(id))
    .filter((p): p is Player => Boolean(p));
  if (starters.length < 11) {
    starters = [...clubPlayers].sort((a, b) => b.overall - a.overall).slice(0, 11);
    return Math.round(starters.reduce((s, p) => s + p.overall, 0) / starters.length);
  }
  return computeLineupEffectiveOverall(starters.slice(0, 11), club.tatica.formacao);
}

function clubToParticipant(club: Club, allPlayers: Player[]): TournamentParticipant {
  return {
    id: club.id,
    nome: club.nome,
    nomeCurto: club.nomeCurto,
    sigla: club.sigla,
    pais: 'Brasil',
    bandeira: '🇧🇷',
    corPrimaria: club.corPrimaria,
    corSecundaria: club.corSecundaria,
    slug: club.slug,
    overall: computeClubEffectiveOverall(club, allPlayers),
    isSerieAClub: true,
  };
}

function buildEmptyGroupRow(p: TournamentParticipant): TournamentGroupRow {
  return {
    clubId: p.id,
    clubName: p.nomeCurto,
    sigla: p.sigla,
    pais: p.pais,
    bandeira: p.bandeira,
    slug: p.slug,
    pontos: 0,
    jogos: 0,
    vitorias: 0,
    empates: 0,
    derrotas: 0,
    golsPro: 0,
    golsContra: 0,
    saldoGols: 0,
  };
}

/**
 * Generates a 6-matchday double round-robin schedule for a 4-club group (A, B, C, D).
 */
function buildFourTeamGroupSchedule(
  groupId: string,
  clubIds: string[],
  triggerRounds: readonly number[] = GROUP_STAGE_TRIGGER_ROUNDS
): TournamentMatch[] {
  const [c0, c1, c2, c3] = clubIds;
  const pairings: Array<[number, string, string]> = [
    [1, c0, c1],
    [1, c2, c3],
    [2, c0, c2],
    [2, c1, c3],
    [3, c0, c3],
    [3, c1, c2],
    [4, c1, c0],
    [4, c3, c2],
    [5, c2, c0],
    [5, c3, c1],
    [6, c3, c0],
    [6, c2, c1],
  ];

  return pairings.map(([md, home, away], idx) => ({
    id: `${groupId}_md${md}_${idx}`,
    groupOrStage: groupId,
    matchday: md,
    triggerRound: triggerRounds[md - 1] ?? 19,
    homeClubId: home,
    awayClubId: away,
    status: 'agendado',
  }));
}

export function recomputeGroupStandings(
  group: TournamentGroup,
  participantMap: Map<string, TournamentParticipant>
): TournamentGroupRow[] {
  const map = new Map<string, TournamentGroupRow>();
  for (const cid of group.clubIds) {
    const p = participantMap.get(cid);
    if (p) map.set(cid, buildEmptyGroupRow(p));
  }

  for (const m of group.matches) {
    if (m.status !== 'encerrado' || m.homeGoals === undefined || m.awayGoals === undefined) continue;
    const h = map.get(m.homeClubId);
    const a = map.get(m.awayClubId);
    if (!h || !a) continue;

    h.jogos += 1;
    a.jogos += 1;
    h.golsPro += m.homeGoals;
    h.golsContra += m.awayGoals;
    h.saldoGols = h.golsPro - h.golsContra;
    a.golsPro += m.awayGoals;
    a.golsContra += m.homeGoals;
    a.saldoGols = a.golsPro - a.golsContra;

    if (m.homeGoals > m.awayGoals) {
      h.vitorias += 1;
      h.pontos += 3;
      a.derrotas += 1;
    } else if (m.homeGoals < m.awayGoals) {
      a.vitorias += 1;
      a.pontos += 3;
      h.derrotas += 1;
    } else {
      h.empates += 1;
      a.empates += 1;
      h.pontos += 1;
      a.pontos += 1;
    }
  }

  return [...map.values()].sort(
    (a, b) =>
      b.pontos - a.pontos ||
      b.saldoGols - a.saldoGols ||
      b.golsPro - a.golsPro ||
      b.vitorias - a.vitorias ||
      a.clubName.localeCompare(b.clubName)
  );
}

function simulateCupScore(
  homeOvr: number,
  awayOvr: number,
  isNeutralFinal: boolean,
  seedStr: string
): { homeGoals: number; awayGoals: number } {
  const rng = createRng(hashString(seedStr));
  const diff = (homeOvr - awayOvr) * 0.085;
  const homeBonus = isNeutralFinal ? 0 : 0.24;
  const lambdaHome = Math.max(0.45, Math.min(2.85, 1.28 + homeBonus + diff));
  const lambdaAway = Math.max(0.38, Math.min(2.55, 1.04 - diff * 0.85));

  const sampleGoals = (lambda: number): number => {
    let g = 0;
    const chances = 5;
    const p = Math.min(0.55, lambda / chances);
    for (let i = 0; i < chances; i++) {
      if (rng.chance(p)) g += 1;
    }
    return g;
  };

  return {
    homeGoals: sampleGoals(lambdaHome),
    awayGoals: sampleGoals(lambdaAway),
  };
}

function simulatePenalties(seedStr: string): { penHome: number; penAway: number; homeWins: boolean } {
  const rng = createRng(hashString(`pen_${seedStr}`));
  const pairs: Array<[number, number]> = [
    [5, 4],
    [4, 3],
    [5, 3],
    [4, 2],
    [6, 5],
  ];
  const [w, l] = rng.pick(pairs);
  const homeWins = rng.chance(0.52);
  return {
    penHome: homeWins ? w : l,
    penAway: homeWins ? l : w,
    homeWins,
  };
}

function createEightGroups(
  prefix: string,
  ordered32Participants: TournamentParticipant[]
): TournamentGroup[] {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const pMap = new Map(ordered32Participants.map((p) => [p.id, p]));

  return letters.map((letter, gIdx) => {
    // Pot distribution across 4 pots of 8 teams
    const clubIds = [
      ordered32Participants[gIdx].id,
      ordered32Participants[8 + gIdx].id,
      ordered32Participants[16 + gIdx].id,
      ordered32Participants[24 + gIdx].id,
    ];
    const groupId = `${prefix}_grp_${letter}`;
    const matches = buildFourTeamGroupSchedule(groupId, clubIds);
    const group: TournamentGroup = {
      id: groupId,
      nome: `Grupo ${letter}`,
      clubIds,
      standings: [],
      matches,
    };
    group.standings = recomputeGroupStandings(group, pMap);
    return group;
  });
}

function buildKnockoutStageTies(
  compId: string,
  seasonYear: number,
  stage: KnockoutStageId,
  labelPrefix: string,
  pairs: Array<[string, string]>,
  triggerLeg1: number,
  triggerLeg2?: number
): KnockoutTie[] {
  const isSingleLeg = triggerLeg2 === undefined;
  return pairs.map(([homeId, awayId], idx) => ({
    id: `${compId}_${seasonYear}_${stage}_${idx + 1}`,
    stage,
    label: pairs.length === 1 ? labelPrefix : `${labelPrefix} ${idx + 1}`,
    isSingleLeg,
    triggerRoundLeg1: triggerLeg1,
    triggerRoundLeg2: triggerLeg2,
    homeClubId: homeId,
    awayClubId: awayId,
    status: 'agendado',
  }));
}

/**
 * Initializes the 3 official Season 2+ competitions (CONMEBOL Libertadores, Copa Sul-Americana, Copa do Brasil)
 * using the previous season's final Brasileirão Série A standings + the real 2026 South American & national clubs.
 */
export function createSeasonCupsState(
  seasonYear: number,
  serieAClubs: Club[],
  allPlayers: Player[],
  prevSeasonStandings: StandingRow[]
): SeasonCupsState {
  const clubById = new Map(serieAClubs.map((c) => [c.id, c]));

  // Order Brazilian clubs by previous season's final Brasileirão table (fallback to current reputation order if needed)
  const orderedBrClubs: Club[] = [];
  const seen = new Set<string>();
  for (const row of prevSeasonStandings) {
    const c = clubById.get(row.clubId);
    if (c && !seen.has(c.id)) {
      orderedBrClubs.push(c);
      seen.add(c.id);
    }
  }
  for (const c of [...serieAClubs].sort((a, b) => b.reputacao - a.reputacao)) {
    if (!seen.has(c.id)) {
      orderedBrClubs.push(c);
      seen.add(c.id);
    }
  }

  // ==================== 1. CONMEBOL LIBERTADORES ====================
  // 1st–4th (G4): Direct to Group Stage
  // 5th–6th (G6): Pré-Libertadores (Fase Preliminar against 6 South American clubs -> 4 ties -> 4 winners to Group Stage)
  const brLibDirect = orderedBrClubs.slice(0, 4).map((c) => clubToParticipant(c, allPlayers));
  const brLibPre = orderedBrClubs.slice(4, 6).map((c) => clubToParticipant(c, allPlayers));
  const saLibAll: TournamentParticipant[] = LIBERTADORES_2026_FOREIGN_CLUBS.map((f) => ({
    ...f,
    isSerieAClub: false,
  }));
  const saLibDirect = saLibAll.slice(0, 24);
  const saLibPre = saLibAll.slice(24, 30); // 6 foreign prelim clubs + 2 Brazilian prelim clubs = 8 clubs (4 ties)

  const preLibParticipants = [...brLibPre, ...saLibPre];
  const preLibPairCount = Math.min(4, Math.floor(preLibParticipants.length / 2));
  const preLibPairs: Array<[string, string]> = [];
  for (let i = 0; i < preLibPairCount; i++) {
    const homeP = preLibParticipants[i];
    const awayP = preLibParticipants[preLibParticipants.length - 1 - i];
    if (homeP && awayP) {
      preLibPairs.push([homeP.id, awayP.id]);
    }
  }
  const preStageTies = buildKnockoutStageTies(
    'libertadores',
    seasonYear,
    'pre_libertadores',
    'Pré-Libertadores · Chave',
    preLibPairs,
    1,
    2
  );

  // Initially seed the 4 top prelim seeds into the 4 remaining Group Stage slots (updated at Round 2 if upset in Pré-Libertadores)
  const initialPreWinners = preLibParticipants.slice(0, 4);
  const libGroupParticipants32 = [...brLibDirect, ...saLibDirect, ...initialPreWinners].slice(0, 32);
  const libAllParticipants = [...brLibDirect, ...saLibDirect, ...preLibParticipants];
  const libGroups = createEightGroups(`lib_${seasonYear}`, libGroupParticipants32);

  const libertadores: ContinentalTournamentState = {
    competitionId: 'libertadores',
    temporada: seasonYear,
    nome: `CONMEBOL Libertadores ${seasonYear}`,
    logoUrl: '/assets/libertadores-logo.png',
    faseAtualLabel: 'Pré-Libertadores & Fase de Grupos',
    participants: libAllParticipants,
    preStageTies,
    groups: libGroups,
    knockoutTies: [],
  };

  // ==================== 2. COPA SUL-AMERICANA ====================
  // 7th–12th (6 Brazilian clubs) + 26 South American clubs = 32 clubs in 8 Groups (A..H)
  const brSula = orderedBrClubs.slice(6, 12).map((c) => clubToParticipant(c, allPlayers));
  const saSula: TournamentParticipant[] = SUL_AMERICANA_2026_FOREIGN_CLUBS.slice(0, 26).map((f) => ({
    ...f,
    isSerieAClub: false,
  }));
  const sulaParticipants32 = [...brSula, ...saSula].slice(0, 32);
  const sulaGroups = createEightGroups(`sula_${seasonYear}`, sulaParticipants32);

  const sulAmericana: ContinentalTournamentState = {
    competitionId: 'sul_americana',
    temporada: seasonYear,
    nome: `Copa Sul-Americana ${seasonYear}`,
    logoUrl: '/assets/sul-americana-logo.png',
    faseAtualLabel: 'Fase de Grupos (Grupos A–H)',
    participants: sulaParticipants32,
    groups: sulaGroups,
    knockoutTies: [],
  };

  // ==================== 3. COPA DO BRASIL ====================
  // Direct entry into 3ª Fase (Pré-Oitavas) for ALL 20 Série A clubs + 12 national cup clubs = 32 clubs (16 ties)
  const serieAParticipants = orderedBrClubs.map((c) => clubToParticipant(c, allPlayers));
  const serieAIds = new Set(serieAParticipants.map((p) => p.id));
  const nationalExtras: TournamentParticipant[] = COPA_DO_BRASIL_2026_NATIONAL_POOL.filter(
    (c) => !serieAIds.has(c.id)
  )
    .slice(0, Math.max(0, 32 - serieAParticipants.length))
    .map((c) => ({ ...c, isSerieAClub: false }));

  const cdbParticipants32 = [...serieAParticipants, ...nationalExtras].slice(0, 32);
  const cdbPairCount = Math.min(16, Math.floor(cdbParticipants32.length / 2));
  const cdbPairs: Array<[string, string]> = [];
  for (let i = 0; i < cdbPairCount; i++) {
    const homeP = cdbParticipants32[i];
    const awayP = cdbParticipants32[cdbParticipants32.length - 1 - i];
    if (homeP && awayP) {
      cdbPairs.push([homeP.id, awayP.id]);
    }
  }
  const cdbTerceiraFase = buildKnockoutStageTies(
    'copa_do_brasil',
    seasonYear,
    'terceira_fase',
    '3ª Fase (Pré-Oitavas) · Jogo',
    cdbPairs,
    5,
    8
  );

  const copaDoBrasil: ContinentalTournamentState = {
    competitionId: 'copa_do_brasil',
    temporada: seasonYear,
    nome: `Copa do Brasil ${seasonYear}`,
    logoUrl: '/assets/copa-do-brasil-logo.png',
    faseAtualLabel: '3ª Fase (Pré-Oitavas · 32 clubes)',
    participants: cdbParticipants32,
    knockoutTies: cdbTerceiraFase,
  };

  return {
    temporada: seasonYear,
    libertadores,
    sulAmericana,
    copaDoBrasil,
  };
}

function advanceKnockoutTiesForRound(
  ties: KnockoutTie[],
  roundNumber: number,
  ovrMap: Map<string, number>,
  seedPrefix: string
): KnockoutTie[] {
  return ties.map((tie) => {
    if (tie.status === 'encerrado') return tie;

    let next = { ...tie };

    if (next.isSingleLeg) {
      if (roundNumber >= next.triggerRoundLeg1 && next.leg1HomeGoals === undefined) {
        const hOvr = ovrMap.get(next.homeClubId) ?? 76;
        const aOvr = ovrMap.get(next.awayClubId) ?? 76;
        const score = simulateCupScore(hOvr, aOvr, true, `${seedPrefix}_${next.id}_final`);
        next.leg1HomeGoals = score.homeGoals;
        next.leg1AwayGoals = score.awayGoals;
        if (score.homeGoals > score.awayGoals) {
          next.winnerClubId = next.homeClubId;
        } else if (score.awayGoals > score.homeGoals) {
          next.winnerClubId = next.awayClubId;
        } else {
          const pen = simulatePenalties(`${seedPrefix}_${next.id}`);
          next.penaltisHome = pen.penHome;
          next.penaltisAway = pen.penAway;
          next.winnerClubId = pen.homeWins ? next.homeClubId : next.awayClubId;
        }
        next.status = 'encerrado';
      }
      return next;
    }

    // Leg 1
    if (roundNumber >= next.triggerRoundLeg1 && next.leg1HomeGoals === undefined) {
      const hOvr = ovrMap.get(next.homeClubId) ?? 76;
      const aOvr = ovrMap.get(next.awayClubId) ?? 76;
      const score1 = simulateCupScore(hOvr, aOvr, false, `${seedPrefix}_${next.id}_leg1`);
      next.leg1HomeGoals = score1.homeGoals;
      next.leg1AwayGoals = score1.awayGoals;
      next.status = 'em_andamento';
    }

    // Leg 2 (played at awayClub's stadium, stored as leg2HomeGoals for tie.homeClubId & leg2AwayGoals for tie.awayClubId)
    if (
      next.triggerRoundLeg2 !== undefined &&
      roundNumber >= next.triggerRoundLeg2 &&
      next.leg2HomeGoals === undefined
    ) {
      const hOvr = ovrMap.get(next.homeClubId) ?? 76;
      const aOvr = ovrMap.get(next.awayClubId) ?? 76;
      // In Leg 2, awayClub is at home
      const score2AtAway = simulateCupScore(aOvr, hOvr, false, `${seedPrefix}_${next.id}_leg2`);
      next.leg2HomeGoals = score2AtAway.awayGoals;
      next.leg2AwayGoals = score2AtAway.homeGoals;

      const totalHome = (next.leg1HomeGoals ?? 0) + next.leg2HomeGoals;
      const totalAway = (next.leg1AwayGoals ?? 0) + next.leg2AwayGoals;

      if (totalHome > totalAway) {
        next.winnerClubId = next.homeClubId;
      } else if (totalAway > totalHome) {
        next.winnerClubId = next.awayClubId;
      } else {
        const pen = simulatePenalties(`${seedPrefix}_${next.id}_leg2`);
        next.penaltisHome = pen.penHome;
        next.penaltisAway = pen.penAway;
        next.winnerClubId = pen.homeWins ? next.homeClubId : next.awayClubId;
      }
      next.status = 'encerrado';
    }

    return next;
  });
}

function compareGroupRowsConmebol(a: TournamentGroupRow, b: TournamentGroupRow): number {
  return (
    b.pontos - a.pontos ||
    b.saldoGols - a.saldoGols ||
    b.golsPro - a.golsPro ||
    b.vitorias - a.vitorias ||
    a.clubName.localeCompare(b.clubName)
  );
}

function advanceGroupStageTournament(
  tourney: ContinentalTournamentState,
  roundNumber: number,
  ovrMap: Map<string, number>,
  libertadoresFinishedSource?: ContinentalTournamentState
): ContinentalTournamentState {
  let participants = [...tourney.participants];
  const pMap = new Map(participants.map((p) => [p.id, p]));
  let preStageTies = tourney.preStageTies
    ? advanceKnockoutTiesForRound(tourney.preStageTies, roundNumber, ovrMap, `${tourney.competitionId}_pre`)
    : undefined;

  let groups = (tourney.groups ?? []).map((g) => ({
    ...g,
    matches: [...g.matches],
    clubIds: [...g.clubIds],
  }));

  // If Pré-Libertadores just finished at Round 2 (before Group Matchday 1 at Round 4), swap any prelim upset winner into the group
  if (preStageTies && roundNumber >= 2 && roundNumber < 4) {
    for (const tie of preStageTies) {
      if (tie.status === 'encerrado' && tie.winnerClubId) {
        const loserId = tie.winnerClubId === tie.homeClubId ? tie.awayClubId : tie.homeClubId;
        groups = groups.map((g) => {
          if (!g.clubIds.includes(loserId)) return g;
          const nextIds = g.clubIds.map((cid) => (cid === loserId ? tie.winnerClubId! : cid));
          const nextMatches = g.matches.map((m) => ({
            ...m,
            homeClubId: m.homeClubId === loserId ? tie.winnerClubId! : m.homeClubId,
            awayClubId: m.awayClubId === loserId ? tie.winnerClubId! : m.awayClubId,
          }));
          const updatedGroup: TournamentGroup = { ...g, clubIds: nextIds, matches: nextMatches, standings: [] };
          updatedGroup.standings = recomputeGroupStandings(updatedGroup, pMap);
          return updatedGroup;
        });
      }
    }
  }

  // Simulate Group Stage matches scheduled up to roundNumber
  groups = groups.map((g) => {
    const nextMatches = g.matches.map((m) => {
      if (m.status === 'encerrado' || roundNumber < m.triggerRound) return m;
      const hOvr = ovrMap.get(m.homeClubId) ?? 76;
      const aOvr = ovrMap.get(m.awayClubId) ?? 76;
      const score = simulateCupScore(hOvr, aOvr, false, `${tourney.competitionId}_${tourney.temporada}_${m.id}`);
      return {
        ...m,
        status: 'encerrado' as const,
        homeGoals: score.homeGoals,
        awayGoals: score.awayGoals,
      };
    });
    const updatedGroup: TournamentGroup = { ...g, matches: nextMatches, standings: [] };
    updatedGroup.standings = recomputeGroupStandings(updatedGroup, pMap);
    return updatedGroup;
  });

  const allGroupsDone =
    groups.length === 8 && groups.every((g) => g.matches.every((m) => m.status === 'encerrado'));

  let knockoutTies = [...tourney.knockoutTies];

  if (tourney.competitionId === 'libertadores') {
    // CONMEBOL Libertadores: 1st and 2nd of each group (16 clubs) advance directly to Oitavas de Final (Rounds 22 & 24).
    // 3rd place of each group (8 clubs) transfers to Copa Sul-Americana Playoffs de Oitavas!
    if (allGroupsDone && !knockoutTies.some((t) => t.stage === 'oitavas')) {
      const oitavasPairs: Array<[string, string]> = [];
      for (let i = 0; i < 8; i += 2) {
        const g1 = groups[i].standings;
        const g2 = groups[i + 1].standings;
        if (g1[0] && g2[1]) oitavasPairs.push([g1[0].clubId, g2[1].clubId]);
        if (g2[0] && g1[1]) oitavasPairs.push([g2[0].clubId, g1[1].clubId]);
      }
      knockoutTies.push(
        ...buildKnockoutStageTies(
          tourney.competitionId,
          tourney.temporada,
          'oitavas',
          'Oitavas de Final · Chave',
          oitavasPairs,
          22,
          24
        )
      );
    }
  } else if (tourney.competitionId === 'sul_americana') {
    // Official CONMEBOL Sudamericana Regulation:
    // - Only the 1st-placed team of each Sul-Americana group (8 clubs) advances directly to Oitavas de Final.
    // - The 2nd-placed teams of Sul-Americana groups (Seeds 9..16 by campaign) face the 3rd-placed teams
    //   transferred from the CONMEBOL Libertadores Group Stage (Seeds 17..24 by campaign: 9×24, 10×23, ..., 16×17)
    //   in the Playoffs de Acesso às Oitavas (Rounds 20 & 21).
    // - Only the 3rd-placed Libertadores clubs (and 2nd-placed Sul-Americana clubs) that WIN their Playoff tie
    //   advance into the Oitavas de Final da Sul-Americana (Rounds 22 & 24) against the 8 group winners!
    if (
      allGroupsDone &&
      !knockoutTies.some((t) => t.stage === 'playoffs_oitavas') &&
      !knockoutTies.some((t) => t.stage === 'oitavas')
    ) {
      const sulaSeconds = groups
        .map((g) => g.standings[1])
        .filter((r): r is TournamentGroupRow => Boolean(r))
        .sort(compareGroupRowsConmebol);

      const libGroups = libertadoresFinishedSource?.groups ?? [];
      const libPartMap = new Map(
        (libertadoresFinishedSource?.participants ?? []).map((p) => [p.id, p])
      );
      const libThirds = libGroups
        .map((g) => g.standings[2])
        .filter((r): r is TournamentGroupRow => Boolean(r))
        .sort(compareGroupRowsConmebol);

      // Transfer the 8 3rd-placed Libertadores clubs into Sul-Americana participants
      for (const thirdRow of libThirds) {
        if (!pMap.has(thirdRow.clubId)) {
          const fromLib = libPartMap.get(thirdRow.clubId);
          if (fromLib) {
            const transferred: TournamentParticipant = {
              ...fromLib,
              veioDaLibertadores: true,
            };
            participants.push(transferred);
            pMap.set(transferred.id, transferred);
          }
        }
      }

      if (sulaSeconds.length === 8 && libThirds.length === 8) {
        // Seed 9 (best 2nd Sula) vs Seed 24 (8th 3rd Lib), Seed 10 vs Seed 23, ..., Seed 16 vs Seed 17
        const playoffPairs: Array<[string, string]> = [];
        for (let i = 0; i < 8; i++) {
          playoffPairs.push([sulaSeconds[i].clubId, libThirds[7 - i].clubId]);
        }
        knockoutTies.push(
          ...buildKnockoutStageTies(
            tourney.competitionId,
            tourney.temporada,
            'playoffs_oitavas',
            'Playoffs das Oitavas (2º Sula × 3º Libertadores) · Jogo',
            playoffPairs,
            20,
            21
          )
        );
      } else {
        // Fallback if Libertadores source wasn't provided
        const oitavasPairs: Array<[string, string]> = [];
        for (let i = 0; i < 8; i += 2) {
          const g1 = groups[i].standings;
          const g2 = groups[i + 1].standings;
          if (g1[0] && g2[1]) oitavasPairs.push([g1[0].clubId, g2[1].clubId]);
          if (g2[0] && g1[1]) oitavasPairs.push([g2[0].clubId, g1[1].clubId]);
        }
        knockoutTies.push(
          ...buildKnockoutStageTies(
            tourney.competitionId,
            tourney.temporada,
            'oitavas',
            'Oitavas de Final · Chave',
            oitavasPairs,
            22,
            24
          )
        );
      }
    }
  }

  knockoutTies = advanceKnockoutTiesForRound(
    knockoutTies,
    roundNumber,
    ovrMap,
    `${tourney.competitionId}_${tourney.temporada}`
  );

  // For Sul-Americana: once Playoffs das Oitavas finish (at Round 21), seed Oitavas de Final (Rounds 22 & 24)
  // pairing the 8 1º colocados dos Grupos da Sul-Americana against the 8 winners of the Playoffs!
  if (tourney.competitionId === 'sul_americana') {
    const playoffs = knockoutTies.filter((t) => t.stage === 'playoffs_oitavas');
    if (
      playoffs.length === 8 &&
      playoffs.every((t) => t.status === 'encerrado' && t.winnerClubId) &&
      !knockoutTies.some((t) => t.stage === 'oitavas')
    ) {
      const sulaFirsts = groups
        .map((g) => g.standings[0])
        .filter((r): r is TournamentGroupRow => Boolean(r))
        .sort(compareGroupRowsConmebol);

      const oitavasPairs: Array<[string, string]> = [];
      for (let i = 0; i < 8; i++) {
        const firstId = sulaFirsts[i]?.clubId ?? groups[i].standings[0].clubId;
        const playoffWinnerId = playoffs[7 - i].winnerClubId!;
        oitavasPairs.push([firstId, playoffWinnerId]);
      }
      knockoutTies.push(
        ...buildKnockoutStageTies(
          tourney.competitionId,
          tourney.temporada,
          'oitavas',
          'Oitavas de Final · Chave',
          oitavasPairs,
          22,
          24
        )
      );
      knockoutTies = advanceKnockoutTiesForRound(
        knockoutTies,
        roundNumber,
        ovrMap,
        `${tourney.competitionId}_${tourney.temporada}`
      );
    }
  }

  // Seed Quartas de Final once Oitavas finish (Round 24 -> Quartas at 27 & 29)
  const oitavas = knockoutTies.filter((t) => t.stage === 'oitavas');
  if (
    oitavas.length === 8 &&
    oitavas.every((t) => t.status === 'encerrado' && t.winnerClubId) &&
    !knockoutTies.some((t) => t.stage === 'quartas')
  ) {
    const quartasPairs: Array<[string, string]> = [];
    for (let i = 0; i < 8; i += 2) {
      quartasPairs.push([oitavas[i].winnerClubId!, oitavas[i + 1].winnerClubId!]);
    }
    knockoutTies.push(
      ...buildKnockoutStageTies(
        tourney.competitionId,
        tourney.temporada,
        'quartas',
        'Quartas de Final · Chave',
        quartasPairs,
        27,
        29
      )
    );
    knockoutTies = advanceKnockoutTiesForRound(
      knockoutTies,
      roundNumber,
      ovrMap,
      `${tourney.competitionId}_${tourney.temporada}`
    );
  }

  // Seed Semifinal once Quartas finish (Round 29 -> Semifinal at 32 & 34)
  const quartas = knockoutTies.filter((t) => t.stage === 'quartas');
  if (
    quartas.length === 4 &&
    quartas.every((t) => t.status === 'encerrado' && t.winnerClubId) &&
    !knockoutTies.some((t) => t.stage === 'semifinal')
  ) {
    const semiPairs: Array<[string, string]> = [
      [quartas[0].winnerClubId!, quartas[1].winnerClubId!],
      [quartas[2].winnerClubId!, quartas[3].winnerClubId!],
    ];
    knockoutTies.push(
      ...buildKnockoutStageTies(
        tourney.competitionId,
        tourney.temporada,
        'semifinal',
        'Semifinal · Chave',
        semiPairs,
        32,
        34
      )
    );
    knockoutTies = advanceKnockoutTiesForRound(
      knockoutTies,
      roundNumber,
      ovrMap,
      `${tourney.competitionId}_${tourney.temporada}`
    );
  }

  // Seed Final Única once Semifinal finishes (Round 34 -> Final at 37 for Libertadores, 36 for Sul-Americana)
  const semis = knockoutTies.filter((t) => t.stage === 'semifinal');
  const finalRound = tourney.competitionId === 'libertadores' ? 37 : 36;
  if (
    semis.length === 2 &&
    semis.every((t) => t.status === 'encerrado' && t.winnerClubId) &&
    !knockoutTies.some((t) => t.stage === 'final')
  ) {
    const finalPairs: Array<[string, string]> = [[semis[0].winnerClubId!, semis[1].winnerClubId!]];
    knockoutTies.push(
      ...buildKnockoutStageTies(
        tourney.competitionId,
        tourney.temporada,
        'final',
        'Final Única Continental',
        finalPairs,
        finalRound
      )
    );
    knockoutTies = advanceKnockoutTiesForRound(
      knockoutTies,
      roundNumber,
      ovrMap,
      `${tourney.competitionId}_${tourney.temporada}`
    );
  }

  const finalTie = knockoutTies.find((t) => t.stage === 'final');
  let campeaoClubId = tourney.campeaoClubId;
  let campeaoNome = tourney.campeaoNome;
  let viceClubId = tourney.viceClubId;
  let viceNome = tourney.viceNome;

  if (finalTie && finalTie.status === 'encerrado' && finalTie.winnerClubId) {
    campeaoClubId = finalTie.winnerClubId;
    viceClubId = finalTie.winnerClubId === finalTie.homeClubId ? finalTie.awayClubId : finalTie.homeClubId;
    campeaoNome = pMap.get(campeaoClubId)?.nomeCurto ?? campeaoClubId;
    viceNome = pMap.get(viceClubId)?.nomeCurto ?? viceClubId;
  }

  const playoffs = knockoutTies.filter((t) => t.stage === 'playoffs_oitavas');
  const faseAtualLabel = campeaoNome
    ? `Campeão: ${campeaoNome}`
    : finalTie
      ? 'Final Única'
      : semis.length > 0
        ? 'Semifinal'
        : quartas.length > 0
          ? 'Quartas de Final'
          : oitavas.length > 0
            ? 'Oitavas de Final'
            : playoffs.length > 0
              ? 'Playoffs das Oitavas (2º Sula × 3º Lib)'
              : preStageTies && preStageTies.some((t) => t.status !== 'encerrado')
                ? 'Pré-Libertadores'
                : 'Fase de Grupos (Grupos A–H)';

  return {
    ...tourney,
    participants,
    preStageTies,
    groups,
    knockoutTies,
    campeaoClubId,
    campeaoNome,
    viceClubId,
    viceNome,
    faseAtualLabel,
  };
}

function advanceCopaDoBrasilTournament(
  tourney: ContinentalTournamentState,
  roundNumber: number,
  ovrMap: Map<string, number>
): ContinentalTournamentState {
  const pMap = new Map(tourney.participants.map((p) => [p.id, p]));
  let knockoutTies = advanceKnockoutTiesForRound(
    tourney.knockoutTies,
    roundNumber,
    ovrMap,
    `cdb_${tourney.temporada}`
  );

  const stageSequence: Array<{
    from: KnockoutStageId;
    fromCount: number;
    to: KnockoutStageId;
    label: string;
    leg1: number;
    leg2?: number;
  }> = [
    { from: 'terceira_fase', fromCount: 16, to: 'oitavas', label: 'Oitavas de Final · Chave', leg1: 14, leg2: 17 },
    { from: 'oitavas', fromCount: 8, to: 'quartas', label: 'Quartas de Final · Chave', leg1: 23, leg2: 26 },
    { from: 'quartas', fromCount: 4, to: 'semifinal', label: 'Semifinal · Chave', leg1: 30, leg2: 33 },
    { from: 'semifinal', fromCount: 2, to: 'final', label: 'Grande Final Única · Copa do Brasil', leg1: 35 },
  ];

  for (const step of stageSequence) {
    const prevTies = knockoutTies.filter((t) => t.stage === step.from);
    if (
      prevTies.length === step.fromCount &&
      prevTies.every((t) => t.status === 'encerrado' && t.winnerClubId) &&
      !knockoutTies.some((t) => t.stage === step.to)
    ) {
      const pairs: Array<[string, string]> = [];
      for (let i = 0; i < prevTies.length; i += 2) {
        pairs.push([prevTies[i].winnerClubId!, prevTies[i + 1].winnerClubId!]);
      }
      knockoutTies.push(
        ...buildKnockoutStageTies('copa_do_brasil', tourney.temporada, step.to, step.label, pairs, step.leg1, step.leg2)
      );
      knockoutTies = advanceKnockoutTiesForRound(
        knockoutTies,
        roundNumber,
        ovrMap,
        `cdb_${tourney.temporada}`
      );
    }
  }

  const finalTie = knockoutTies.find((t) => t.stage === 'final');
  let campeaoClubId = tourney.campeaoClubId;
  let campeaoNome = tourney.campeaoNome;
  let viceClubId = tourney.viceClubId;
  let viceNome = tourney.viceNome;

  if (finalTie && finalTie.status === 'encerrado' && finalTie.winnerClubId) {
    campeaoClubId = finalTie.winnerClubId;
    viceClubId = finalTie.winnerClubId === finalTie.homeClubId ? finalTie.awayClubId : finalTie.homeClubId;
    campeaoNome = pMap.get(campeaoClubId)?.nomeCurto ?? campeaoClubId;
    viceNome = pMap.get(viceClubId)?.nomeCurto ?? viceClubId;
  }

  const hasFinal = knockoutTies.some((t) => t.stage === 'final');
  const hasSemi = knockoutTies.some((t) => t.stage === 'semifinal');
  const hasQuartas = knockoutTies.some((t) => t.stage === 'quartas');
  const hasOitavas = knockoutTies.some((t) => t.stage === 'oitavas');

  const faseAtualLabel = campeaoNome
    ? `Campeão: ${campeaoNome}`
    : hasFinal
      ? 'Final Única'
      : hasSemi
        ? 'Semifinal'
        : hasQuartas
          ? 'Quartas de Final'
          : hasOitavas
            ? 'Oitavas de Final'
            : '3ª Fase (Pré-Oitavas)';

  return {
    ...tourney,
    knockoutTies,
    campeaoClubId,
    campeaoNome,
    viceClubId,
    viceNome,
    faseAtualLabel,
  };
}

/**
 * Advances all 3 Season 2+ competitions (Libertadores, Sul-Americana, Copa do Brasil) up to the given Brasileirão round.
 */
export function advanceSeasonCupsForRound(
  cups: SeasonCupsState,
  roundNumber: number,
  serieAClubs: Club[],
  allPlayers: Player[]
): SeasonCupsState {
  // Build live overall map combining Série A clubs' live roster strength and foreign/cup clubs' ratings
  const ovrMap = new Map<string, number>();
  for (const t of [cups.libertadores, cups.sulAmericana, cups.copaDoBrasil]) {
    for (const p of t.participants) {
      ovrMap.set(p.id, p.overall);
    }
  }
  for (const c of serieAClubs) {
    ovrMap.set(c.id, computeClubEffectiveOverall(c, allPlayers));
  }

  const normalizedInput = normalizeSeasonCupsState(cups, serieAClubs, allPlayers);
  const nextLibertadores = advanceGroupStageTournament(normalizedInput.libertadores, roundNumber, ovrMap);
  const nextSulAmericana = advanceGroupStageTournament(
    normalizedInput.sulAmericana,
    roundNumber,
    ovrMap,
    nextLibertadores
  );

  return normalizeSeasonCupsState(
    {
      ...normalizedInput,
      libertadores: nextLibertadores,
      sulAmericana: nextSulAmericana,
      copaDoBrasil: advanceCopaDoBrasilTournament(normalizedInput.copaDoBrasil, roundNumber, ovrMap),
    },
    serieAClubs,
    allPlayers
  );
}

/**
 * Returns a human-readable summary of a club's live campaign in one of the active Season 2+ tournaments.
 */
export function getClubLiveTournamentSummary(
  tourney: ContinentalTournamentState,
  clubId: string
): { isParticipating: boolean; faseOuColocacao: string; detalhe: string } {
  const isPart = tourney.participants.some((p) => p.id === clubId);
  if (!isPart) {
    return {
      isParticipating: false,
      faseOuColocacao: 'Não classificado nesta temporada',
      detalhe: 'Classificação via tabela da temporada anterior',
    };
  }

  if (tourney.campeaoClubId === clubId) {
    return {
      isParticipating: true,
      faseOuColocacao: `Campeão (${tourney.temporada})!`,
      detalhe: `Venceu ${tourney.viceNome ?? 'a Final'} na decisão do torneio`,
    };
  }
  if (tourney.viceClubId === clubId) {
    return {
      isParticipating: true,
      faseOuColocacao: `Vice-Campeão (${tourney.temporada})`,
      detalhe: `Finalista contra ${tourney.campeaoNome ?? 'o campeão'}`,
    };
  }

  // Check latest knockout tie involving this club
  const allTies = [...(tourney.preStageTies ?? []), ...tourney.knockoutTies];
  const clubTies = allTies.filter((t) => t.homeClubId === clubId || t.awayClubId === clubId);
  if (clubTies.length > 0) {
    const latest = clubTies[clubTies.length - 1];
    const pMap = new Map(tourney.participants.map((p) => [p.id, p]));
    const oppId = latest.homeClubId === clubId ? latest.awayClubId : latest.homeClubId;
    const oppName = pMap.get(oppId)?.nomeCurto ?? oppId;
    const stageLabel =
      latest.stage === 'final'
        ? 'Final'
        : latest.stage === 'semifinal'
          ? 'Semifinal'
          : latest.stage === 'quartas'
            ? 'Quartas de Final'
            : latest.stage === 'oitavas'
              ? 'Oitavas de Final'
              : latest.stage === 'playoffs_oitavas'
                ? 'Playoffs das Oitavas (Sul-Americana)'
                : latest.stage === 'terceira_fase'
                  ? '3ª Fase (Pré-Oitavas)'
                  : 'Pré-Libertadores';

    if (latest.status === 'encerrado') {
      if (latest.winnerClubId === clubId) {
        return {
          isParticipating: true,
          faseOuColocacao: `Classificado na ${stageLabel}`,
          detalhe: `Eliminou ${oppName} e avançou de fase`,
        };
      }
      return {
        isParticipating: true,
        faseOuColocacao: `Eliminado na ${stageLabel}`,
        detalhe: `Superado por ${oppName} no mata-mata`,
      };
    }

    return {
      isParticipating: true,
      faseOuColocacao: `${stageLabel} · Em disputa vs ${oppName}`,
      detalhe:
        latest.leg1HomeGoals !== undefined
          ? `Jogo de Ida disputado · Aguardando Volta`
          : `Confronto agendado contra ${oppName}`,
    };
  }

  // Check group stage standing
  if (tourney.groups) {
    const allGroupsDone =
      tourney.groups.length === 8 &&
      tourney.groups.every((g) => g.matches.every((m) => m.status === 'encerrado'));

    for (const g of tourney.groups) {
      const idx = g.standings.findIndex((r) => r.clubId === clubId);
      if (idx !== -1) {
        const row = g.standings[idx];
        if (tourney.competitionId === 'libertadores' && allGroupsDone && idx === 2) {
          return {
            isParticipating: true,
            faseOuColocacao: `${g.nome} · 3º lugar (${row.pontos} pts) · Transferido à Sul-Americana`,
            detalhe: `Regra CONMEBOL: 3º colocado do grupo disputa os Playoffs de acesso às Oitavas da Sul-Americana`,
          };
        }
        const ruleHint =
          tourney.competitionId === 'libertadores'
            ? '1º e 2º avançam às Oitavas · 3º vai aos Playoffs da Sul-Americana'
            : '1º avança direto às Oitavas · 2º disputa Playoffs vs 3º da Libertadores';
        return {
          isParticipating: true,
          faseOuColocacao: `${g.nome} · ${idx + 1}º lugar (${row.pontos} pts · ${row.jogos}J)`,
          detalhe: `${row.vitorias}V ${row.empates}E ${row.derrotas}D · SG ${row.saldoGols >= 0 ? `+${row.saldoGols}` : row.saldoGols} (${ruleHint})`,
        };
      }
    }
  }

  return {
    isParticipating: true,
    faseOuColocacao: tourney.faseAtualLabel,
    detalhe: `Participante oficial da edição ${tourney.temporada}`,
  };
}

export interface TournamentStatLeader {
  playerId: string;
  nome: string;
  posicao: string;
  overall: number;
  clubId: string;
  clubName: string;
  clubSlug?: string;
  corPrimaria: string;
  corSecundaria: string;
  bandeira: string;
  jogos: number;
  gols: number;
  assistencias: number;
}

const FOREIGN_AND_CUP_STAR_ROSTERS: Readonly<
  Record<string, ReadonlyArray<{ nome: string; posicao: string; deltaOvr: number }>>
> = {
  sa_river_plate: [
    { nome: 'Miguel Borja', posicao: 'ATA', deltaOvr: 2 },
    { nome: 'Facundo Colidio', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Franco Mastantuono', posicao: 'MEI', deltaOvr: 1 },
    { nome: 'Ignacio Fernández', posicao: 'MC', deltaOvr: 0 },
    { nome: 'Maximiliano Meza', posicao: 'PD', deltaOvr: 0 },
  ],
  sa_boca_juniors: [
    { nome: 'Edinson Cavani', posicao: 'ATA', deltaOvr: 2 },
    { nome: 'Miguel Merentiel', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Kevin Zenón', posicao: 'MEI', deltaOvr: 1 },
    { nome: 'Exequiel Zeballos', posicao: 'PE', deltaOvr: 0 },
    { nome: 'Cristian Medina', posicao: 'MC', deltaOvr: 0 },
  ],
  sa_racing_club: [
    { nome: 'Adrián Martínez', posicao: 'ATA', deltaOvr: 2 },
    { nome: 'Juanfer Quintero', posicao: 'MEI', deltaOvr: 2 },
    { nome: 'Roger Martínez', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Agustín Almendra', posicao: 'MC', deltaOvr: 0 },
  ],
  sa_velez: [
    { nome: 'Braian Romero', posicao: 'ATA', deltaOvr: 2 },
    { nome: 'Claudio Aquino', posicao: 'MEI', deltaOvr: 2 },
    { nome: 'Thiago Fernández', posicao: 'PE', deltaOvr: 1 },
    { nome: 'Francisco Pizzini', posicao: 'PD', deltaOvr: 0 },
  ],
  sa_estudiantes: [
    { nome: 'Guido Carrillo', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Tiago Palacios', posicao: 'PD', deltaOvr: 1 },
    { nome: 'Edwuin Cetré', posicao: 'PE', deltaOvr: 1 },
    { nome: 'José Sosa', posicao: 'MEI', deltaOvr: 0 },
  ],
  sa_talleres: [
    { nome: 'Federico Girotti', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Rubén Botta', posicao: 'MEI', deltaOvr: 1 },
    { nome: 'Bruno Barticciotto', posicao: 'PE', deltaOvr: 0 },
  ],
  sa_penarol: [
    { nome: 'Leonardo Fernández', posicao: 'MEI', deltaOvr: 3 },
    { nome: 'Maximiliano Silvera', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Jaime Báez', posicao: 'PE', deltaOvr: 0 },
    { nome: 'Eduardo Darias', posicao: 'MC', deltaOvr: 0 },
  ],
  sa_nacional_uru: [
    { nome: 'Rubén Bentancourt', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Nicolás López', posicao: 'ATA', deltaOvr: 2 },
    { nome: 'Mauricio Pereyra', posicao: 'MEI', deltaOvr: 1 },
  ],
  sa_colo_colo: [
    { nome: 'Javier Correa', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Carlos Palacios', posicao: 'MEI', deltaOvr: 1 },
    { nome: 'Arturo Vidal', posicao: 'MC', deltaOvr: 2 },
    { nome: 'Lucas Cepeda', posicao: 'PE', deltaOvr: 0 },
  ],
  sa_ldu_quito: [
    { nome: 'Álex Arce', posicao: 'ATA', deltaOvr: 2 },
    { nome: 'Lisandro Alzugaray', posicao: 'PD', deltaOvr: 1 },
    { nome: 'Jhojan Julio', posicao: 'MEI', deltaOvr: 0 },
  ],
  sa_ind_del_valle: [
    { nome: 'Jeison Medina', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Kendry Páez', posicao: 'MEI', deltaOvr: 2 },
    { nome: 'Renato Ibarra', posicao: 'PD', deltaOvr: 0 },
  ],
  sa_atletico_nacional: [
    { nome: 'Alfredo Morelos', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Edwin Cardona', posicao: 'MEI', deltaOvr: 2 },
    { nome: 'Marino Hinestroza', posicao: 'PD', deltaOvr: 1 },
  ],
  sa_olimpia: [
    { nome: 'Lucas Pratto', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Derlis González', posicao: 'PD', deltaOvr: 2 },
    { nome: 'Richard Ortiz', posicao: 'MC', deltaOvr: 0 },
  ],
  sula_independiente: [
    { nome: 'Gabriel Ávalos', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Santiago Montiel', posicao: 'PD', deltaOvr: 1 },
    { nome: 'Federico Mancuello', posicao: 'MEI', deltaOvr: 0 },
  ],
  sula_lanus: [
    { nome: 'Walter Bou', posicao: 'ATA', deltaOvr: 2 },
    { nome: 'Marcelino Moreno', posicao: 'MEI', deltaOvr: 2 },
    { nome: 'Eduardo Salvio', posicao: 'PD', deltaOvr: 1 },
  ],
  sula_san_lorenzo: [
    { nome: 'Alexis Cuello', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Iker Muniain', posicao: 'MEI', deltaOvr: 2 },
    { nome: 'Nahuel Barrios', posicao: 'PE', deltaOvr: 0 },
  ],
  sula_america_cali: [
    { nome: 'Duván Vergara', posicao: 'PE', deltaOvr: 2 },
    { nome: 'Adrián Ramos', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Cristian Barrios', posicao: 'PD', deltaOvr: 1 },
  ],
  fortaleza: [
    { nome: 'Juan Martín Lucero', posicao: 'ATA', deltaOvr: 2 },
    { nome: 'Yago Pikachu', posicao: 'PD', deltaOvr: 1 },
    { nome: 'Tomás Pochettino', posicao: 'MEI', deltaOvr: 1 },
    { nome: 'Moisés', posicao: 'PE', deltaOvr: 1 },
  ],
  ceara: [
    { nome: 'Erick Pulga', posicao: 'PE', deltaOvr: 2 },
    { nome: 'Saulo Mineiro', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Lucas Mugni', posicao: 'MEI', deltaOvr: 1 },
  ],
  'sport-recife': [
    { nome: 'Gustavo Coutinho', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Lucas Lima', posicao: 'MEI', deltaOvr: 2 },
    { nome: 'Chrystian Barletta', posicao: 'PD', deltaOvr: 1 },
  ],
  goias: [
    { nome: 'Thiago Galhardo', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Paulo Baya', posicao: 'PE', deltaOvr: 1 },
    { nome: 'Régis', posicao: 'MEI', deltaOvr: 0 },
  ],
  'america-mg': [
    { nome: 'Renato Marques', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Martín Benítez', posicao: 'MEI', deltaOvr: 2 },
    { nome: 'Juninho', posicao: 'MC', deltaOvr: 1 },
  ],
  juventude: [
    { nome: 'Gilberto', posicao: 'ATA', deltaOvr: 1 },
    { nome: 'Nenê', posicao: 'MEI', deltaOvr: 2 },
    { nome: 'Lucas Barbosa', posicao: 'PD', deltaOvr: 1 },
  ],
};

/**
 * Computes the Artilharia (Goals) and Líderes em Assistências rankings for any active
 * tournament (CONMEBOL Libertadores, Copa do Brasil, Copa Sul-Americana) deterministically
 * from all completed matches in Pre-Stage, Group Stage, and Knockout ties.
 */
export function computeTournamentStatsLeaders(
  tourney: ContinentalTournamentState,
  allPlayers: Player[]
): {
  topScorers: TournamentStatLeader[];
  topAssists: TournamentStatLeader[];
  totalMatchesPlayed: number;
  totalGoals: number;
} {
  const pMap = new Map(tourney.participants.map((p) => [p.id, p]));

  interface CandidateUnit {
    playerId: string;
    nome: string;
    posicao: string;
    overall: number;
    goalWeight: number;
    assistWeight: number;
  }

  const rosterByClub = new Map<string, CandidateUnit[]>();

  for (const part of tourney.participants) {
    const clubPlayers = allPlayers.filter((pl) => pl.clubeId === part.id);
    if (clubPlayers.length > 0) {
      // Pick top offensive & midfield players from the club's real squad
      const sorted = [...clubPlayers].sort((a, b) => b.overall - a.overall).slice(0, 14);
      const units: CandidateUnit[] = sorted
        .filter((pl) => pl.posicao !== 'GOL')
        .map((pl) => {
          const isSt = pl.posicao === 'ATA';
          const isWing = pl.posicao === 'PE' || pl.posicao === 'PD';
          const isCam = pl.posicao === 'MEI';
          const isCm = pl.posicao === 'MC';
          const isFb = pl.posicao === 'LD' || pl.posicao === 'LE';
          const ovrFactor = Math.max(1, pl.overall - 62);
          return {
            playerId: pl.id,
            nome: pl.nome,
            posicao: pl.posicao,
            overall: pl.overall,
            goalWeight:
              ovrFactor * (isSt ? 6.2 : isWing ? 4.2 : isCam ? 3.4 : isCm ? 1.8 : isFb ? 0.9 : 0.7),
            assistWeight:
              ovrFactor * (isCam ? 5.8 : isWing ? 4.8 : isCm ? 3.5 : isFb ? 2.8 : isSt ? 2.4 : 0.8),
          };
        });
      if (units.length > 0) {
        rosterByClub.set(part.id, units);
        continue;
      }
    }

    const customStars = FOREIGN_AND_CUP_STAR_ROSTERS[part.id];
    const baseStars = customStars ?? [
      { nome: `Camisa 9 (${part.nomeCurto})`, posicao: 'ATA', deltaOvr: 1 },
      { nome: `Camisa 10 (${part.nomeCurto})`, posicao: 'MEI', deltaOvr: 1 },
      { nome: `Camisa 7 (${part.nomeCurto})`, posicao: 'PD', deltaOvr: 0 },
      { nome: `Camisa 11 (${part.nomeCurto})`, posicao: 'PE', deltaOvr: 0 },
      { nome: `Camisa 8 (${part.nomeCurto})`, posicao: 'MC', deltaOvr: 0 },
    ];

    rosterByClub.set(
      part.id,
      baseStars.map((st, idx) => {
        const ovr = Math.min(88, Math.max(70, part.overall + st.deltaOvr));
        const isSt = st.posicao === 'ATA';
        const isWing = st.posicao === 'PE' || st.posicao === 'PD';
        const isCam = st.posicao === 'MEI';
        return {
          playerId: `${part.id}_star_${idx}`,
          nome: st.nome,
          posicao: st.posicao,
          overall: ovr,
          goalWeight: (ovr - 62) * (isSt ? 6.2 : isWing ? 4.2 : isCam ? 3.5 : 1.8),
          assistWeight: (ovr - 62) * (isCam ? 5.8 : isWing ? 4.8 : isSt ? 2.4 : 3.5),
        };
      })
    );
  }

  // Collect all completed matches in chronological order
  interface FinishedCupGame {
    gameId: string;
    homeClubId: string;
    awayClubId: string;
    homeGoals: number;
    awayGoals: number;
  }

  const finishedGames: FinishedCupGame[] = [];

  for (const tie of tourney.preStageTies ?? []) {
    if (tie.leg1HomeGoals !== undefined && tie.leg1AwayGoals !== undefined) {
      finishedGames.push({
        gameId: `${tie.id}_l1`,
        homeClubId: tie.homeClubId,
        awayClubId: tie.awayClubId,
        homeGoals: tie.leg1HomeGoals,
        awayGoals: tie.leg1AwayGoals,
      });
    }
    if (!tie.isSingleLeg && tie.leg2HomeGoals !== undefined && tie.leg2AwayGoals !== undefined) {
      finishedGames.push({
        gameId: `${tie.id}_l2`,
        homeClubId: tie.awayClubId,
        awayClubId: tie.homeClubId,
        homeGoals: tie.leg2AwayGoals,
        awayGoals: tie.leg2HomeGoals,
      });
    }
  }

  for (const grp of tourney.groups ?? []) {
    for (const m of grp.matches) {
      if (m.status === 'encerrado' && m.homeGoals !== undefined && m.awayGoals !== undefined) {
        finishedGames.push({
          gameId: m.id,
          homeClubId: m.homeClubId,
          awayClubId: m.awayClubId,
          homeGoals: m.homeGoals,
          awayGoals: m.awayGoals,
        });
      }
    }
  }

  for (const tie of tourney.knockoutTies) {
    if (tie.leg1HomeGoals !== undefined && tie.leg1AwayGoals !== undefined) {
      finishedGames.push({
        gameId: `${tie.id}_l1`,
        homeClubId: tie.homeClubId,
        awayClubId: tie.awayClubId,
        homeGoals: tie.leg1HomeGoals,
        awayGoals: tie.leg1AwayGoals,
      });
    }
    if (!tie.isSingleLeg && tie.leg2HomeGoals !== undefined && tie.leg2AwayGoals !== undefined) {
      finishedGames.push({
        gameId: `${tie.id}_l2`,
        homeClubId: tie.awayClubId,
        awayClubId: tie.homeClubId,
        homeGoals: tie.leg2AwayGoals,
        awayGoals: tie.leg2HomeGoals,
      });
    }
  }

  const gamesByClub = new Map<string, number>();
  const statsByPlayer = new Map<string, TournamentStatLeader>();

  const ensureLeader = (u: CandidateUnit, clubId: string): TournamentStatLeader => {
    const existing = statsByPlayer.get(u.playerId);
    if (existing) return existing;
    const part = pMap.get(clubId);
    const created: TournamentStatLeader = {
      playerId: u.playerId,
      nome: u.nome,
      posicao: u.posicao,
      overall: u.overall,
      clubId,
      clubName: part?.nomeCurto ?? clubId,
      clubSlug: part?.slug,
      corPrimaria: part?.corPrimaria ?? '#10B981',
      corSecundaria: part?.corSecundaria ?? '#FFFFFF',
      bandeira: part?.bandeira ?? '🇧🇷',
      jogos: 0,
      gols: 0,
      assistencias: 0,
    };
    statsByPlayer.set(u.playerId, created);
    return created;
  };

  const pickWeighted = (
    units: CandidateUnit[],
    weightKey: 'goalWeight' | 'assistWeight',
    rng: ReturnType<typeof createRng>,
    excludeId?: string
  ): CandidateUnit | null => {
    const pool = excludeId ? units.filter((u) => u.playerId !== excludeId) : units;
    if (pool.length === 0) return units[0] ?? null;
    const total = pool.reduce((s, u) => s + u[weightKey], 0);
    if (total <= 0) return pool[0];
    let ticket = rng.next() * total;
    for (const u of pool) {
      ticket -= u[weightKey];
      if (ticket <= 0) return u;
    }
    return pool[pool.length - 1];
  };

  let totalGoals = 0;

  for (const g of finishedGames) {
    gamesByClub.set(g.homeClubId, (gamesByClub.get(g.homeClubId) ?? 0) + 1);
    gamesByClub.set(g.awayClubId, (gamesByClub.get(g.awayClubId) ?? 0) + 1);
    totalGoals += g.homeGoals + g.awayGoals;

    const assignGoalsForSide = (clubId: string, goals: number, sideTag: string) => {
      const units = rosterByClub.get(clubId);
      if (!units || units.length === 0 || goals <= 0) return;
      for (let i = 0; i < goals; i++) {
        const rng = createRng(
          hashString(`${tourney.competitionId}_${tourney.temporada}_${g.gameId}_${sideTag}_g${i}`)
        );
        const scorer = pickWeighted(units, 'goalWeight', rng);
        if (scorer) {
          const leader = ensureLeader(scorer, clubId);
          leader.gols += 1;
        }
        // ~80% of goals have an assist
        if (rng.chance(0.8) && units.length > 1) {
          const assister = pickWeighted(units, 'assistWeight', rng, scorer?.playerId);
          if (assister) {
            const aLeader = ensureLeader(assister, clubId);
            aLeader.assistencias += 1;
          }
        }
      }
    };

    assignGoalsForSide(g.homeClubId, g.homeGoals, 'H');
    assignGoalsForSide(g.awayClubId, g.awayGoals, 'A');
  }

  for (const leader of statsByPlayer.values()) {
    leader.jogos = Math.max(1, gamesByClub.get(leader.clubId) ?? 1);
  }

  const allLeaders = [...statsByPlayer.values()];
  const topScorers = allLeaders
    .filter((l) => l.gols > 0)
    .sort(
      (a, b) =>
        b.gols - a.gols ||
        b.assistencias - a.assistencias ||
        a.jogos - b.jogos ||
        b.overall - a.overall ||
        a.nome.localeCompare(b.nome)
    )
    .slice(0, 15);

  const topAssists = allLeaders
    .filter((l) => l.assistencias > 0)
    .sort(
      (a, b) =>
        b.assistencias - a.assistencias ||
        b.gols - a.gols ||
        a.jogos - b.jogos ||
        b.overall - a.overall ||
        a.nome.localeCompare(b.nome)
    )
    .slice(0, 15);

  return {
    topScorers,
    topAssists,
    totalMatchesPlayed: finishedGames.length,
    totalGoals,
  };
}

export interface BracketTieItem extends KnockoutTie {
  isProjected: boolean;
  homePlaceholder?: string;
  awayPlaceholder?: string;
}

export interface TournamentCompleteBracket {
  preStageLabel: string;
  preStageRoundLabel: string;
  preStage: BracketTieItem[];
  oitavas: BracketTieItem[];
  quartas: BracketTieItem[];
  semifinal: BracketTieItem[];
  final: BracketTieItem | null;
  participantsMap: Map<string, TournamentParticipant>;
}

export interface TournamentFavoriteEntry {
  participant: TournamentParticipant;
  squadOverall: number;
  momentumScore: number;
  totalScore: number;
  reasonLabel: string;
}

/**
 * Computes the Top N (default 2) title favorites STRICTLY among clubs currently participating
 * and still alive in `tourney`, verifying club presence in the competition table/draw and
 * Brasileirão standings, ONLY after initial round data has been loaded (`rodadaAtual >= 1`
 * or played matches exist).
 */
export function getTournamentTopFavorites(params: {
  tourney: ContinentalTournamentState;
  clubs: Club[];
  players: Player[];
  standings: StandingRow[];
  rodadaAtual?: number;
  libertadoresSource?: ContinentalTournamentState | null;
  limit?: number;
}): TournamentFavoriteEntry[] {
  const { tourney, players, standings, rodadaAtual, libertadoresSource, limit = 2 } = params;

  // 0. Guard: only compute and render dynamic favorites AFTER initial round data is loaded
  const hasLeagueRoundData = standings.some((row) => row.jogos > 0);
  const hasTourneyMatchData =
    (tourney.preStageTies ?? []).some((t) => t.leg1HomeGoals !== undefined) ||
    (tourney.groups ?? []).some((g) => g.matches.some((m) => m.status === 'encerrado')) ||
    tourney.knockoutTies.some((t) => t.leg1HomeGoals !== undefined);

  const initialRoundLoaded =
    rodadaAtual !== undefined
      ? rodadaAtual >= 1 && (hasLeagueRoundData || hasTourneyMatchData || standings.length > 0)
      : hasLeagueRoundData || hasTourneyMatchData;

  if (!initialRoundLoaded) {
    return [];
  }

  // 1. Verify clubs actually present in this competition's active table (Group Standings) or drawn ties
  const tableVerifiedIds = new Set<string>();
  for (const grp of tourney.groups ?? []) {
    for (const row of grp.standings) {
      if (row.clubId) tableVerifiedIds.add(row.clubId);
    }
  }
  for (const tie of tourney.preStageTies ?? []) {
    if (tie.homeClubId) tableVerifiedIds.add(tie.homeClubId);
    if (tie.awayClubId) tableVerifiedIds.add(tie.awayClubId);
  }
  for (const tie of tourney.knockoutTies) {
    if (tie.homeClubId) tableVerifiedIds.add(tie.homeClubId);
    if (tie.awayClubId) tableVerifiedIds.add(tie.awayClubId);
  }

  // Collect participant metadata (own participants + any 3rd-place Libertadores teams ALREADY drawn into Sula knockoutTies)
  const activePoolMap = new Map<string, TournamentParticipant>();
  for (const p of tourney.participants) {
    if (tableVerifiedIds.has(p.id)) {
      activePoolMap.set(p.id, p);
    }
  }
  if (libertadoresSource && tourney.knockoutTies.length > 0) {
    const libMap = new Map(libertadoresSource.participants.map((p) => [p.id, p]));
    for (const tie of tourney.knockoutTies) {
      for (const cid of [tie.homeClubId, tie.awayClubId]) {
        if (cid && !activePoolMap.has(cid) && tableVerifiedIds.has(cid)) {
          const lp = libMap.get(cid);
          if (lp) activePoolMap.set(cid, { ...lp, veioDaLibertadores: true });
        }
      }
    }
  }

  // 2. Identify eliminated clubs from completed ties and completed groups
  const eliminatedIds = new Set<string>();

  for (const tie of tourney.preStageTies ?? []) {
    if (tie.status === 'encerrado' && tie.winnerClubId) {
      const loser = tie.winnerClubId === tie.homeClubId ? tie.awayClubId : tie.homeClubId;
      const inGroups = (tourney.groups ?? []).some((g) =>
        g.standings.some((r) => r.clubId === loser)
      );
      if (!inGroups) eliminatedIds.add(loser);
    }
  }

  const allGroupsCompleted = Boolean(
    tourney.groups &&
      tourney.groups.length === 8 &&
      tourney.groups.every((g) => g.matches.every((m) => m.status === 'encerrado'))
  );
  if (allGroupsCompleted && tourney.groups) {
    for (const grp of tourney.groups) {
      grp.standings.forEach((row, idx) => {
        if (idx >= 2) {
          eliminatedIds.add(row.clubId);
        }
      });
    }
  }

  const knockoutWinsByClub = new Map<string, number>();
  for (const tie of tourney.knockoutTies) {
    if (tie.status === 'encerrado' && tie.winnerClubId) {
      knockoutWinsByClub.set(
        tie.winnerClubId,
        (knockoutWinsByClub.get(tie.winnerClubId) ?? 0) + 1
      );
      const loser = tie.winnerClubId === tie.homeClubId ? tie.awayClubId : tie.homeClubId;
      eliminatedIds.add(loser);
    }
  }

  const standingIndexByClub = new Map<string, { row: StandingRow; pos: number }>();
  standings.forEach((row, idx) => {
    standingIndexByClub.set(row.clubId, { row, pos: idx + 1 });
  });

  const groupRowByClub = new Map<string, { row: TournamentGroupRow; pos: number }>();
  for (const grp of tourney.groups ?? []) {
    grp.standings.forEach((row, idx) => {
      groupRowByClub.set(row.clubId, { row, pos: idx + 1 });
    });
  }

  // Strictly keep ONLY clubs verified in the competition table/draw, still alive,
  // and (for Série A clubs) confirmed present in the Brasileirão standings table
  const candidates = [...activePoolMap.values()].filter((p) => {
    if (eliminatedIds.has(p.id)) return false;
    if (p.isSerieAClub && standings.length > 0 && !standingIndexByClub.has(p.id)) {
      return false;
    }
    return true;
  });

  if (candidates.length === 0) return [];

  const clubById = new Map(params.clubs.map((c) => [c.id, c]));

  const entries: TournamentFavoriteEntry[] = candidates.map((p) => {
    // Live Squad Strength: ALWAYS synchronized with computeClubEffectiveOverall (starting XI live OVR)
    const serieAClub = clubById.get(p.id);
    const squadOverall = serieAClub
      ? computeClubEffectiveOverall(serieAClub, players)
      : p.overall;

    let momentumScore = 0;
    let momentLabel = '';

    // Brasileirão live moment (table standing + recent form V/E/D + goal diff)
    const stEntry = standingIndexByClub.get(p.id);
    if (stEntry && stEntry.row.jogos > 0) {
      const { row, pos } = stEntry;
      const formPts = row.forma.reduce(
        (acc, res) => acc + (res === 'V' ? 1.3 : res === 'E' ? 0.25 : -0.9),
        0
      );
      const rankBonus = (21 - pos) * 0.22;
      const gdBonus = Math.max(-2, Math.min(2.5, row.saldoGols * 0.08));
      momentumScore += formPts + rankBonus + gdBonus;
      if (pos <= 4) {
        momentLabel = `${pos}º Série A`;
      } else if (row.forma.filter((r) => r === 'V').length >= 3) {
        momentLabel = 'Em alta';
      }
    }

    // Live performance inside THIS tournament (Group points + GD + Knockout wins)
    const grpEntry = groupRowByClub.get(p.id);
    if (grpEntry && grpEntry.row.jogos > 0) {
      const ppg = grpEntry.row.pontos / grpEntry.row.jogos;
      const grpGd = Math.max(-1.5, Math.min(2.5, grpEntry.row.saldoGols * 0.15));
      momentumScore += ppg * 2.1 + grpGd + (grpEntry.pos === 1 ? 1.4 : 0);
      if (!momentLabel && grpEntry.pos === 1) {
        momentLabel = '1º do grupo';
      }
    }

    const koWins = knockoutWinsByClub.get(p.id) ?? 0;
    if (koWins > 0) {
      momentumScore += koWins * 1.8;
      if (!momentLabel) {
        momentLabel = `${koWins} mata-mata${koWins > 1 ? 's' : ''}`;
      }
    }

    const totalScore = Number((squadOverall + momentumScore).toFixed(2));
    const reasonLabel = momentLabel ? `OVR ${squadOverall} · ${momentLabel}` : `OVR ${squadOverall}`;

    return {
      participant: p,
      squadOverall,
      momentumScore: Number(momentumScore.toFixed(2)),
      totalScore,
      reasonLabel,
    };
  });

  entries.sort(
    (a, b) =>
      b.totalScore - a.totalScore ||
      b.squadOverall - a.squadOverall ||
      a.participant.nomeCurto.localeCompare(b.participant.nomeCurto)
  );

  return entries.slice(0, Math.max(1, limit));
}

/**
 * Computes the Top N (default 2) Brasileirão Série A title favorites using the exact same
 * live starting-XI OVR (`computeClubEffectiveOverall`) + current table momentum formula,
 * gated strictly after initial round data has been loaded and respecting mathematical title chances.
 */
export function getBrasileiraoTopFavorites(params: {
  clubs: Club[];
  players: Player[];
  standings: StandingRow[];
  rodadaAtual?: number;
  limit?: number;
}): TournamentFavoriteEntry[] {
  const { clubs, players, standings, rodadaAtual, limit = 2 } = params;

  const hasLeagueRoundData = standings.some((row) => row.jogos > 0);
  const initialRoundLoaded =
    rodadaAtual !== undefined
      ? rodadaAtual >= 1 && (hasLeagueRoundData || standings.length > 0)
      : hasLeagueRoundData;

  if (!initialRoundLoaded || clubs.length === 0) {
    return [];
  }

  const standingIndexByClub = new Map<string, { row: StandingRow; pos: number }>();
  standings.forEach((row, idx) => {
    standingIndexByClub.set(row.clubId, { row, pos: idx + 1 });
  });

  const activeClubs =
    standings.length > 0 ? clubs.filter((c) => standingIndexByClub.has(c.id)) : clubs;

  const leaderRow = standings.length > 0 ? standings[0] : undefined;
  const leaderPts = leaderRow?.pontos ?? 0;

  // Exclude clubs mathematically eliminated from winning the Série A title when enough contenders remain alive
  const mathematicallyAliveClubs =
    leaderRow && leaderRow.jogos > 0
      ? activeClubs.filter((c) => {
          const st = standingIndexByClub.get(c.id);
          if (!st) return false;
          const remainingMatches = Math.max(0, 38 - st.row.jogos);
          return st.row.pontos + remainingMatches * 3 >= leaderPts;
        })
      : activeClubs;

  const poolClubs =
    mathematicallyAliveClubs.length >= Math.max(1, limit)
      ? mathematicallyAliveClubs
      : activeClubs;

  const entries: TournamentFavoriteEntry[] = poolClubs.map((c) => {
    const squadOverall = computeClubEffectiveOverall(c, players);
    let momentumScore = 0;
    let momentLabel = '';

    const stEntry = standingIndexByClub.get(c.id);
    if (stEntry && stEntry.row.jogos > 0) {
      const { row, pos } = stEntry;
      const progress = Math.min(1, row.jogos / 38);
      const formPts = row.forma.reduce(
        (acc, res) => acc + (res === 'V' ? 1.3 : res === 'E' ? 0.25 : -0.9),
        0
      );
      const rankBonus = (21 - pos) * (0.22 + progress * 0.35);
      const gdBonus = Math.max(-2, Math.min(2.5, row.saldoGols * 0.08));
      const ptsGap = Math.max(0, leaderPts - row.pontos);
      const gapPenalty = ptsGap * (0.15 + progress * 0.75);
      momentumScore += formPts + rankBonus + gdBonus - gapPenalty;
      if (pos <= 4) {
        momentLabel = `${pos}º lugar`;
      } else if (row.forma.filter((r) => r === 'V').length >= 3) {
        momentLabel = 'Em alta';
      }
    }

    const totalScore = Number((squadOverall + momentumScore).toFixed(2));
    const reasonLabel = momentLabel ? `OVR ${squadOverall} · ${momentLabel}` : `OVR ${squadOverall}`;

    return {
      participant: {
        id: c.id,
        nome: c.nome,
        nomeCurto: c.nomeCurto,
        sigla: c.sigla,
        pais: 'Brasil',
        bandeira: '🇧🇷',
        corPrimaria: c.corPrimaria,
        corSecundaria: c.corSecundaria,
        slug: c.slug,
        overall: squadOverall,
        isSerieAClub: true,
      },
      squadOverall,
      momentumScore: Number(momentumScore.toFixed(2)),
      totalScore,
      reasonLabel,
    };
  });

  entries.sort(
    (a, b) =>
      b.totalScore - a.totalScore ||
      b.squadOverall - a.squadOverall ||
      a.participant.nomeCurto.localeCompare(b.participant.nomeCurto)
  );

  return entries.slice(0, Math.max(1, limit));
}

export interface KnockoutTieLegDisplay {
  homeClubId: string;
  awayClubId: string;
  homeGoals?: number;
  awayGoals?: number;
  penaltisHome?: number;
  penaltisAway?: number;
  roundNumber: number;
  isFinished: boolean;
}

/**
 * Resolves the exact club order, match score, and penalty shootout score for Leg 1 (or single-leg)
 * vs Leg 2 of a KnockoutTie. On Leg 2, home/away clubs flip (awayClub hosts), so goals AND penalties
 * are both flipped to stay strictly aligned with `homeClubId` (left/top) and `awayClubId` (right/bottom).
 */
export function getKnockoutTieLegMatchDisplay(
  tie: KnockoutTie,
  leg: 1 | 2
): KnockoutTieLegDisplay {
  const isLeg2 = !tie.isSingleLeg && leg === 2;
  if (!isLeg2) {
    return {
      homeClubId: tie.homeClubId,
      awayClubId: tie.awayClubId,
      homeGoals: tie.leg1HomeGoals,
      awayGoals: tie.leg1AwayGoals,
      penaltisHome: tie.isSingleLeg ? tie.penaltisHome : undefined,
      penaltisAway: tie.isSingleLeg ? tie.penaltisAway : undefined,
      roundNumber: tie.triggerRoundLeg1,
      isFinished: tie.leg1HomeGoals !== undefined,
    };
  }
  return {
    homeClubId: tie.awayClubId,
    awayClubId: tie.homeClubId,
    homeGoals: tie.leg2AwayGoals,
    awayGoals: tie.leg2HomeGoals,
    penaltisHome: tie.penaltisAway,
    penaltisAway: tie.penaltisHome,
    roundNumber: tie.triggerRoundLeg2 ?? tie.triggerRoundLeg1,
    isFinished: tie.leg2HomeGoals !== undefined,
  };
}

function normalizeTournamentSingleLegFinal(
  tourney: ContinentalTournamentState
): ContinentalTournamentState {
  const pMap = new Map(tourney.participants.map((p) => [p.id, p]));
  let changed = false;

  const knockoutTies = tourney.knockoutTies.map((tie) => {
    if (tie.stage !== 'final') return tie;
    if (tie.isSingleLeg && tie.triggerRoundLeg2 === undefined && tie.leg2HomeGoals === undefined) {
      return tie;
    }

    changed = true;
    const normalizedLabel =
      tourney.competitionId === 'copa_do_brasil'
        ? 'Grande Final Única · Copa do Brasil'
        : 'Final Única Continental';

    const next: KnockoutTie = {
      ...tie,
      label: normalizedLabel,
      isSingleLeg: true,
      triggerRoundLeg2: undefined,
      leg2HomeGoals: undefined,
      leg2AwayGoals: undefined,
    };

    // If Leg 1 was already played in a legacy saved career, resolve the single-leg Final cleanly from Leg 1
    if (next.leg1HomeGoals !== undefined && next.leg1AwayGoals !== undefined) {
      next.status = 'encerrado';
      if (next.leg1HomeGoals > next.leg1AwayGoals) {
        next.winnerClubId = next.homeClubId;
        next.penaltisHome = undefined;
        next.penaltisAway = undefined;
      } else if (next.leg1AwayGoals > next.leg1HomeGoals) {
        next.winnerClubId = next.awayClubId;
        next.penaltisHome = undefined;
        next.penaltisAway = undefined;
      } else if (next.penaltisHome !== undefined && next.penaltisAway !== undefined) {
        next.winnerClubId =
          next.penaltisHome > next.penaltisAway ? next.homeClubId : next.awayClubId;
      } else {
        const pen = simulatePenalties(`${tourney.competitionId}_${tourney.temporada}_${next.id}`);
        next.penaltisHome = pen.penHome;
        next.penaltisAway = pen.penAway;
        next.winnerClubId = pen.homeWins ? next.homeClubId : next.awayClubId;
      }
    } else {
      next.status = 'agendado';
      next.winnerClubId = undefined;
      next.penaltisHome = undefined;
      next.penaltisAway = undefined;
    }

    return next;
  });

  const normalizedFaseLabel =
    tourney.faseAtualLabel === 'Final (Ida e Volta)' ? 'Final Única' : tourney.faseAtualLabel;
  if (normalizedFaseLabel !== tourney.faseAtualLabel) {
    changed = true;
  }

  if (!changed) return tourney;

  const finalTie = knockoutTies.find((t) => t.stage === 'final');
  let campeaoClubId = tourney.campeaoClubId;
  let campeaoNome = tourney.campeaoNome;
  let viceClubId = tourney.viceClubId;
  let viceNome = tourney.viceNome;
  let faseAtualLabel = normalizedFaseLabel;

  if (finalTie && finalTie.status === 'encerrado' && finalTie.winnerClubId) {
    campeaoClubId = finalTie.winnerClubId;
    viceClubId =
      finalTie.winnerClubId === finalTie.homeClubId ? finalTie.awayClubId : finalTie.homeClubId;
    campeaoNome = pMap.get(campeaoClubId)?.nomeCurto ?? campeaoClubId;
    viceNome = pMap.get(viceClubId)?.nomeCurto ?? viceClubId;
    faseAtualLabel = `Campeão: ${campeaoNome}`;
  }

  return {
    ...tourney,
    knockoutTies,
    campeaoClubId,
    campeaoNome,
    viceClubId,
    viceNome,
    faseAtualLabel,
  };
}

function syncTournamentParticipantsOverall(
  tourney: ContinentalTournamentState,
  clubs?: Club[],
  players?: Player[]
): ContinentalTournamentState {
  if (!clubs || clubs.length === 0 || !players || players.length === 0) return tourney;
  const clubById = new Map(clubs.map((c) => [c.id, c]));
  let changed = false;
  const participants = tourney.participants.map((p) => {
    const serieAClub = clubById.get(p.id);
    if (!serieAClub) return p;
    const liveOvr = computeClubEffectiveOverall(serieAClub, players);
    if (liveOvr === p.overall) return p;
    changed = true;
    return { ...p, overall: liveOvr };
  });
  return changed ? { ...tourney, participants } : tourney;
}

export function normalizeSeasonCupsState(
  cups: SeasonCupsState,
  clubs?: Club[],
  players?: Player[]
): SeasonCupsState {
  const libertadores = syncTournamentParticipantsOverall(
    normalizeTournamentSingleLegFinal(cups.libertadores),
    clubs,
    players
  );
  const sulAmericana = syncTournamentParticipantsOverall(
    normalizeTournamentSingleLegFinal(cups.sulAmericana),
    clubs,
    players
  );
  const copaDoBrasil = syncTournamentParticipantsOverall(
    normalizeTournamentSingleLegFinal(cups.copaDoBrasil),
    clubs,
    players
  );
  if (
    libertadores === cups.libertadores &&
    sulAmericana === cups.sulAmericana &&
    copaDoBrasil === cups.copaDoBrasil
  ) {
    return cups;
  }
  return {
    ...cups,
    libertadores,
    sulAmericana,
    copaDoBrasil,
  };
}

/**
 * Ensures an active SeasonCupsState is always available for any season (including Season 1 / 2026)
 * and advanced up to the current round, so that both the Campeonato screen and the Calendário Unificado
 * always have official groups and drawn stages available for all players.
 */
export function getOrBuildSeasonCups(params: {
  temporadaAtual: number;
  rodadaAtual: number;
  clubs: Club[];
  players: Player[];
  prevSeasonStandings?: StandingRow[];
  activeCups?: SeasonCupsState | null;
}): SeasonCupsState {
  const {
    temporadaAtual,
    rodadaAtual,
    clubs,
    players,
    prevSeasonStandings = [],
    activeCups,
  } = params;
  if (activeCups && activeCups.temporada === temporadaAtual) {
    return normalizeSeasonCupsState(activeCups, clubs, players);
  }
  const hasPlayedStandings = prevSeasonStandings.some((r) => r.jogos > 0);
  let cups = createSeasonCupsState(
    temporadaAtual,
    clubs,
    players,
    hasPlayedStandings ? prevSeasonStandings : []
  );
  for (let r = 1; r <= rodadaAtual; r++) {
    cups = advanceSeasonCupsForRound(cups, r, clubs, players);
  }
  return normalizeSeasonCupsState(cups, clubs, players);
}

function buildTbdStageSlots(
  competitionId: CompetitionId,
  temporada: number,
  stage: KnockoutStageId,
  labelPrefix: string,
  slots: Array<[string, string]>,
  triggerRoundLeg1: number,
  triggerRoundLeg2?: number
): BracketTieItem[] {
  return slots.map(([homePlaceholder, awayPlaceholder], idx) => ({
    id: `${competitionId}_${temporada}_${stage}_tbd_${idx + 1}`,
    stage,
    label: slots.length === 1 ? labelPrefix : `${labelPrefix} ${idx + 1}`,
    homeClubId: '',
    awayClubId: '',
    homePlaceholder,
    awayPlaceholder,
    isSingleLeg: triggerRoundLeg2 === undefined,
    triggerRoundLeg1,
    triggerRoundLeg2,
    status: 'agendado',
    isProjected: true,
  }));
}

/**
 * Builds the complete stage-by-stage bracket structure (Pré-Qualificação, Oitavas, Quartas, Semifinais, Final)
 * for CONMEBOL Libertadores, Copa Sul-Americana, or Copa do Brasil.
 * Uses official drawn ties for all reached stages, and leaves future stages as clean TBD slots ("A definir")
 * until the preceding phase actually concludes — NEVER pre-defining matchups before games are played.
 */
export function getTournamentCompleteBracket(
  tourney: ContinentalTournamentState,
  libertadoresSource?: ContinentalTournamentState | null
): TournamentCompleteBracket {
  const participantsMap = new Map<string, TournamentParticipant>();
  for (const p of tourney.participants) {
    participantsMap.set(p.id, p);
  }
  if (libertadoresSource) {
    for (const p of libertadoresSource.participants) {
      if (!participantsMap.has(p.id)) {
        participantsMap.set(p.id, { ...p, veioDaLibertadores: true });
      }
    }
  }

  let preStageLabel = 'Pré-Libertadores';
  let preStageRoundLabel = 'Rodadas 1 e 2 · Ida e Volta';
  let preStage: BracketTieItem[] = [];
  let oitavas: BracketTieItem[] = [];

  if (tourney.competitionId === 'libertadores') {
    preStageLabel = 'Pré-Qualificação (Pré-Libertadores)';
    preStageRoundLabel = 'Fase Preliminar · Semanas 1 e 2 (Ida e Volta)';
    preStage = (tourney.preStageTies ?? []).map((t) => ({ ...t, isProjected: false }));

    const actualOitavas = tourney.knockoutTies.filter((t) => t.stage === 'oitavas');
    if (actualOitavas.length > 0) {
      oitavas = actualOitavas.map((t) => ({ ...t, isProjected: false }));
    } else {
      oitavas = buildTbdStageSlots(
        'libertadores',
        tourney.temporada,
        'oitavas',
        'Oitavas de Final · Chave',
        [
          ['1º Grupo A', '2º Grupo B'],
          ['1º Grupo B', '2º Grupo A'],
          ['1º Grupo C', '2º Grupo D'],
          ['1º Grupo D', '2º Grupo C'],
          ['1º Grupo E', '2º Grupo F'],
          ['1º Grupo F', '2º Grupo E'],
          ['1º Grupo G', '2º Grupo H'],
          ['1º Grupo H', '2º Grupo G'],
        ],
        22,
        24
      );
    }
  } else if (tourney.competitionId === 'sul_americana') {
    preStageLabel = 'Pré-Qualificação (Playoffs · 2º Sula × 3º Lib)';
    preStageRoundLabel = 'Playoffs de Acesso às Oitavas · Semanas 20 e 21 (Ida e Volta)';
    const actualPlayoffs = tourney.knockoutTies.filter((t) => t.stage === 'playoffs_oitavas');
    if (actualPlayoffs.length > 0) {
      preStage = actualPlayoffs.map((t) => ({ ...t, isProjected: false }));
    } else {
      preStage = buildTbdStageSlots(
        'sul_americana',
        tourney.temporada,
        'playoffs_oitavas',
        'Playoffs das Oitavas · Jogo',
        Array.from({ length: 8 }, (_, i) => [
          `${i + 1}º Melhor 2º (Sula)`,
          `${8 - i}º Melhor 3º (Lib)`,
        ]),
        20,
        21
      );
    }

    const actualOitavas = tourney.knockoutTies.filter((t) => t.stage === 'oitavas');
    if (actualOitavas.length > 0) {
      oitavas = actualOitavas.map((t) => ({ ...t, isProjected: false }));
    } else {
      oitavas = buildTbdStageSlots(
        'sul_americana',
        tourney.temporada,
        'oitavas',
        'Oitavas de Final · Chave',
        Array.from({ length: 8 }, (_, i) => [
          `1º Grupo ${String.fromCharCode(65 + i)}`,
          `Venc. Playoff ${8 - i}`,
        ]),
        22,
        24
      );
    }
  } else {
    // Copa do Brasil
    preStageLabel = 'Pré-Qualificação (3ª Fase · Pré-Oitavas)';
    preStageRoundLabel = '3ª Fase (32 Clubes) · Semanas 5 e 8 (Ida e Volta)';
    preStage = tourney.knockoutTies
      .filter((t) => t.stage === 'terceira_fase')
      .map((t) => ({ ...t, isProjected: false }));

    const actualOitavas = tourney.knockoutTies.filter((t) => t.stage === 'oitavas');
    if (actualOitavas.length > 0) {
      oitavas = actualOitavas.map((t) => ({ ...t, isProjected: false }));
    } else {
      oitavas = buildTbdStageSlots(
        'copa_do_brasil',
        tourney.temporada,
        'oitavas',
        'Oitavas de Final · Chave',
        Array.from({ length: 8 }, (_, i) => [
          `Venc. 3ª Fase ${i * 2 + 1}`,
          `Venc. 3ª Fase ${i * 2 + 2}`,
        ]),
        14,
        17
      );
    }
  }

  // Quartas de Final
  const actualQuartas = tourney.knockoutTies.filter((t) => t.stage === 'quartas');
  const qLeg1 = tourney.competitionId === 'copa_do_brasil' ? 23 : 27;
  const qLeg2 = tourney.competitionId === 'copa_do_brasil' ? 26 : 29;
  const quartas: BracketTieItem[] =
    actualQuartas.length > 0
      ? actualQuartas.map((t) => ({ ...t, isProjected: false }))
      : buildTbdStageSlots(
          tourney.competitionId,
          tourney.temporada,
          'quartas',
          'Quartas de Final · Chave',
          [
            ['Venc. Oitavas 1', 'Venc. Oitavas 2'],
            ['Venc. Oitavas 3', 'Venc. Oitavas 4'],
            ['Venc. Oitavas 5', 'Venc. Oitavas 6'],
            ['Venc. Oitavas 7', 'Venc. Oitavas 8'],
          ],
          qLeg1,
          qLeg2
        );

  // Semifinais
  const actualSemis = tourney.knockoutTies.filter((t) => t.stage === 'semifinal');
  const sLeg1 = tourney.competitionId === 'copa_do_brasil' ? 30 : 32;
  const sLeg2 = tourney.competitionId === 'copa_do_brasil' ? 33 : 34;
  const semifinal: BracketTieItem[] =
    actualSemis.length > 0
      ? actualSemis.map((t) => ({ ...t, isProjected: false }))
      : buildTbdStageSlots(
          tourney.competitionId,
          tourney.temporada,
          'semifinal',
          'Semifinal · Chave',
          [
            ['Venc. Quartas 1', 'Venc. Quartas 2'],
            ['Venc. Quartas 3', 'Venc. Quartas 4'],
          ],
          sLeg1,
          sLeg2
        );

  // Final (Jogo Único para todas as competições: Copa do Brasil R35, Sul-Americana R36, Libertadores R37)
  const normalizedTourney = normalizeTournamentSingleLegFinal(tourney);
  const actualFinal = normalizedTourney.knockoutTies.find((t) => t.stage === 'final');
  let finalTie: BracketTieItem | null = null;
  if (actualFinal) {
    finalTie = { ...actualFinal, isProjected: false };
  } else if (tourney.competitionId === 'copa_do_brasil') {
    finalTie = buildTbdStageSlots(
      'copa_do_brasil',
      tourney.temporada,
      'final',
      'Grande Final Única · Copa do Brasil',
      [['Venc. Semi 1', 'Venc. Semi 2']],
      35
    )[0];
  } else {
    const fRound = tourney.competitionId === 'libertadores' ? 37 : 36;
    finalTie = buildTbdStageSlots(
      tourney.competitionId,
      tourney.temporada,
      'final',
      'Final Única Continental',
      [['Venc. Semi 1', 'Venc. Semi 2']],
      fRound
    )[0];
  }

  return {
    preStageLabel,
    preStageRoundLabel,
    preStage,
    oitavas,
    quartas,
    semifinal,
    final: finalTie,
    participantsMap,
  };
}

const CUP_CLUB_STADIUMS: Readonly<Record<string, string>> = {
  sa_river_plate: 'Mâs Monumental',
  sa_boca_juniors: 'La Bombonera',
  sa_racing_club: 'El Cilindro',
  sa_velez: 'José Amalfitani',
  sa_estudiantes: 'UNO Jorge Luis Hirschi',
  sa_talleres: 'Mario Alberto Kempes',
  sa_huracan: 'Tomás Adolfo Ducó',
  sa_penarol: 'Campeón del Siglo',
  sa_nacional_uru: 'Gran Parque Central',
  sa_defensor: 'Luis Franzini',
  sa_atletico_nacional: 'Atanasio Girardot',
  sa_millonarios: 'El Campín',
  sa_junior_baq: 'Metropolitano Roberto Meléndez',
  sa_ldu_quito: 'Rodrigo Paz Delgado',
  sa_ind_del_valle: 'Banco Guayaquil',
  sa_barcelona_sc: 'Monumental Banco Pichincha',
  sa_colo_colo: 'Monumental David Arellano',
  sa_univ_chile: 'Estadio Nacional Julio Martínez',
  sa_univ_catolica: 'Santa Laura',
  sa_olimpia: 'Defensores del Chaco',
  sa_cerro_porteno: 'La Nueva Olla',
  sa_libertad: 'La Huerta',
  sa_universitario: 'Monumental U',
  sa_alianza_lima: 'Alejandro Villanueva',
  sa_sporting_cristal: 'Alberto Gallardo',
  sa_bolivar: 'Hernando Siles',
  sa_the_strongest: 'Hernando Siles',
  sa_dep_tachira: 'Pueblo Nuevo',
  sa_caracas: 'Olímpico de la UCV',
  sa_nacional_potosi: 'Víctor Agustín Ugarte',
  sula_independiente: 'Libertadores de América',
  sula_san_lorenzo: 'Nuevo Gasómetro',
  sula_lanus: 'Ciudad de Lanús',
  sula_defensa: 'Norberto Tomaghello',
  sula_argentinos: 'Diego Armando Maradona',
  sula_belgrano: 'Julio César Villagra',
  sula_godoy_cruz: 'Malvinas Argentinas',
  sula_danubio: 'Jardines del Hipódromo',
  sula_wanderers: 'Parque Alfredo Víctor Viera',
  sula_racing_uru: 'Parque Osvaldo Roberto',
  sula_america_cali: 'Pascual Guerrero',
  sula_ind_medellin: 'Atanasio Girardot',
  sula_deportivo_cali: 'Deportivo Cali',
  sula_once_caldas: 'Palogrande',
  sula_palestino: 'Municipal de La Cisterna',
  sula_union_espanola: 'Santa Laura',
  sula_coquimbo: 'Francisco Sánchez Rumoroso',
  sula_emelec: 'George Capwell',
  sula_aucas: 'Gonzalo Pozo Ripalda',
  sula_catolica_equ: 'Olímpico Atahualpa',
  sula_guarani_par: 'Rogelio Livieres',
  sula_nacional_par: 'Arsenio Erico',
  sula_ameliano: 'Martín Torres',
  sula_melgar: 'Monumental de la UNSA',
  sula_cienciano: 'Inca Garcilaso de la Vega',
  sula_wilstermann: 'Félix Capriles',
  fortaleza: 'Arena Castelão',
  ceara: 'Arena Castelão',
  'sport-recife': 'Ilha do Retiro',
  goias: 'Serrinha',
  'america-mg': 'Independência',
  juventude: 'Alfredo Jaconi',
  cuiaba: 'Arena Pantanal',
  criciuma: 'Heriberto Hülse',
  'atletico-go': 'Antônio Accioly',
};

const SOUTH_AMERICAN_FIRST_NAMES = [
  'Mateo', 'Santiago', 'Agustín', 'Lucas', 'Nicolás', 'Facundo', 'Valentín', 'Gonzalo',
  'Matías', 'Sebastián', 'Diego', 'Martín', 'Rodrigo', 'Joaquín', 'Tomás', 'Ignacio',
  'Emiliano', 'Maximiliano', 'Leonardo', 'Cristian', 'Esteban', 'Mauricio',
];

const SOUTH_AMERICAN_LAST_NAMES = [
  'González', 'Rodríguez', 'Gómez', 'Fernández', 'López', 'Díaz', 'Martínez', 'Pérez',
  'Sánchez', 'Romero', 'Sosa', 'Torres', 'Álvarez', 'Ruiz', 'Ramírez', 'Flores',
  'Acosta', 'Benítez', 'Medina', 'Herrera', 'Aguirre', 'Cabrera', 'Molina', 'Castro',
];

const BRAZILIAN_CUP_FIRST_NAMES = [
  'Gabriel', 'Lucas', 'Matheus', 'Rafael', 'Gustavo', 'Felipe', 'Bruno', 'Vinícius',
  'Guilherme', 'Igor', 'Caio', 'Thiago', 'Leonardo', 'Pedro', 'Rodrigo', 'Eduardo',
];

const BRAZILIAN_CUP_LAST_NAMES = [
  'Silva', 'Santos', 'Oliveira', 'Souza', 'Lima', 'Pereira', 'Ferreira', 'Costa',
  'Rodrigues', 'Almeida', 'Nascimento', 'Carvalho', 'Araújo', 'Ribeiro', 'Gomes', 'Martins',
];

/**
 * Resolves ANY club ID (whether a Série A club, a South American CONMEBOL Libertadores/Sul-Americana club,
 * or a Brazilian Copa do Brasil club) into a playable `Club` + 18-player `Player[]` squad for the 2D live match engine.
 */
export function resolveAnyClubAndSquadForLiveMatch(
  clubId: string,
  clubs: Club[],
  players: Player[],
  activeCups?: SeasonCupsState | null,
  temporadaAtual = 2026
): { club: Club; squad: Player[]; pais: string; bandeira: string } | null {
  if (!clubId) return null;

  const serieAClub = clubs.find((c) => c.id === clubId);
  if (serieAClub) {
    const serieASquad = players.filter((p) => p.clubeId === serieAClub.id);
    return {
      club: serieAClub,
      squad: serieASquad,
      pais: 'Brasil',
      bandeira: '🇧🇷',
    };
  }

  let participant: TournamentParticipant | undefined;
  if (activeCups) {
    participant =
      activeCups.libertadores.participants.find((p) => p.id === clubId) ??
      activeCups.sulAmericana.participants.find((p) => p.id === clubId) ??
      activeCups.copaDoBrasil.participants.find((p) => p.id === clubId);
  }
  if (!participant) {
    const fallbackRaw =
      LIBERTADORES_2026_FOREIGN_CLUBS.find((p) => p.id === clubId) ??
      SUL_AMERICANA_2026_FOREIGN_CLUBS.find((p) => p.id === clubId) ??
      COPA_DO_BRASIL_2026_NATIONAL_POOL.find((p) => p.id === clubId);
    if (fallbackRaw) {
      participant = { ...fallbackRaw, isSerieAClub: false };
    }
  }
  if (!participant) return null;

  const baseOvr = Math.max(68, Math.min(86, participant.overall || 75));
  const isBrazilian = participant.pais === 'Brasil';
  const firstPool = isBrazilian ? BRAZILIAN_CUP_FIRST_NAMES : SOUTH_AMERICAN_FIRST_NAMES;
  const lastPool = isBrazilian ? BRAZILIAN_CUP_LAST_NAMES : SOUTH_AMERICAN_LAST_NAMES;

  const slotPositions: Position[] = [
    // 11 starters (4-3-3)
    'GOL', 'LD', 'ZAG', 'ZAG', 'LE', 'VOL', 'MC', 'MEI', 'PD', 'PE', 'ATA',
    // 7 bench
    'GOL', 'ZAG', 'LD', 'VOL', 'MC', 'PE', 'ATA',
  ];

  const customStars = [...(FOREIGN_AND_CUP_STAR_ROSTERS[clubId] ?? [])];
  const usedStarIndices = new Set<number>();

  const squad: Player[] = slotPositions.map((pos, idx) => {
    const isStarter = idx < 11;
    let playerName: string | undefined;
    let deltaOvr = isStarter ? ((idx % 3) - 1) : -2;

    if (isStarter) {
      const starIdx = customStars.findIndex(
        (st, sIdx) => !usedStarIndices.has(sIdx) && st.posicao === pos
      );
      if (starIdx !== -1) {
        usedStarIndices.add(starIdx);
        playerName = customStars[starIdx].nome;
        deltaOvr = customStars[starIdx].deltaOvr;
      }
    }

    if (!playerName) {
      const h1 = hashString(`${clubId}_fn_${idx}`);
      const h2 = hashString(`${clubId}_ln_${idx}`);
      playerName = `${firstPool[h1 % firstPool.length]} ${lastPool[h2 % lastPool.length]}`;
    }

    const ovr = Math.max(65, Math.min(89, baseOvr + deltaOvr));
    const isGk = pos === 'GOL';
    const isDef = pos === 'ZAG' || pos === 'LD' || pos === 'LE';
    const isMid = pos === 'VOL' || pos === 'MC' || pos === 'MEI';

    return {
      id: `cup_${clubId}_p${idx + 1}`,
      nome: playerName,
      idade: 22 + (hashString(`${clubId}_age_${idx}`) % 10),
      nacionalidade: participant!.pais,
      bandeira: participant!.bandeira,
      clubeId: clubId,
      clubeAtualNome: participant!.nomeCurto,
      clubeOrigemSlug: participant!.slug ?? clubId,
      clubeOrigemCor: participant!.corPrimaria,
      clubeOrigemCorSecundaria: participant!.corSecundaria,
      ligaOrigem: isBrazilian ? 'Copa do Brasil' : 'CONMEBOL',
      posicao: pos,
      posicoesSecundarias: [],
      overall: ovr,
      potencial: Math.min(90, ovr + 2),
      pe: pos === 'LE' || pos === 'PE' ? 'Esquerdo' : 'Direito',
      valorMercado: ovr * 350_000,
      salarioMensal: ovr * 12_000,
      fimContrato: `${temporadaAtual + 2}-12`,
      atributos: {
        ritmo: isDef ? ovr - 2 : ovr + 1,
        finalizacao: isGk ? 35 : isDef ? ovr - 12 : isMid ? ovr - 3 : ovr + 2,
        passe: isGk ? ovr - 8 : isMid ? ovr + 2 : ovr,
        drible: isGk ? 35 : isDef ? ovr - 8 : ovr + 1,
        defesa: isGk ? 45 : isDef ? ovr + 3 : isMid ? ovr - 2 : ovr - 15,
        fisico: ovr,
        goleiro: isGk ? ovr + 3 : 20,
      },
      condicaoFisica: 96,
      moral: 82,
      cartoesAmarelosAcumulados: 0,
      suspensoRodadas: 0,
      lesaoRodadas: 0,
      avatarSeed: hashString(`${clubId}_av_${idx}`),
      stats: {
        jogos: 0,
        gols: 0,
        assistencias: 0,
        amarelos: 0,
        vermelhos: 0,
        notaMedia: 6.9,
        minutos: 0,
      },
    };
  });

  const starterIds = squad.slice(0, 11).map((p) => p.id);
  const benchIds = squad.slice(11).map((p) => p.id);

  const club: Club = {
    id: participant.id,
    nome: participant.nome,
    nomeCurto: participant.nomeCurto,
    sigla: participant.sigla,
    slug: participant.slug ?? participant.id,
    cidade: participant.pais,
    estado: participant.sigla,
    estadio: CUP_CLUB_STADIUMS[participant.id] ?? `Estádio ${participant.nomeCurto}`,
    capacidadeEstadio: 45_000,
    torcida: 2_200_000,
    corPrimaria: participant.corPrimaria,
    corSecundaria: participant.corSecundaria,
    padraoUniforme: 'vertical',
    reputacao: Math.max(70, Math.min(95, baseOvr + 6)),
    caixa: 40_000_000,
    caixaReservado: 0,
    receitaTvMensal: 3_000_000,
    receitaPatrocinioMensal: 2_000_000,
    infra: {
      estadioNivel: 3,
      baseNivel: 3,
      staffNivel: 3,
      departamentoMedicoNivel: 3,
    },
    confiancaDiretoria: 78,
    objetivos: [],
    financasHistorico: [],
    formaRecente: ['V', 'E', 'V', 'V', 'E'],
    tatica: {
      formacao: '4-3-3',
      modeloJogo: 'Posse de bola',
      postura: 'Equilibrado',
      titulares: starterIds,
      banco: benchIds,
    },
    ownerId: null,
    ownerName: null,
    trofeus: [],
  };

  return {
    club,
    squad,
    pais: participant.pais,
    bandeira: participant.bandeira,
  };
}

function formatKnockoutStageLabelForLiveMatch(stage: KnockoutStageId, leg: 1 | 2, isSingleLeg: boolean): string {
  const base =
    stage === 'pre_libertadores'
      ? 'Pré-Libertadores'
      : stage === 'terceira_fase'
        ? '3ª Fase (Pré-Oitavas)'
        : stage === 'playoffs_oitavas'
          ? 'Playoffs das Oitavas'
          : stage === 'oitavas'
            ? 'Oitavas de Final'
            : stage === 'quartas'
              ? 'Quartas de Final'
              : stage === 'semifinal'
                ? 'Semifinal'
                : 'Grande Final Única';
  if (isSingleLeg) return base;
  return `${base} · Jogo de ${leg === 1 ? 'Ida' : 'Volta'}`;
}

/**
 * Builds all unplayed Cup / Continental (CONMEBOL Libertadores, Copa Sul-Americana, Copa do Brasil)
 * fixtures scheduled for `roundNumber` so they can be played live in `LiveMatchScreen` before the
 * weekend Brasileirão match of `roundNumber`.
 */
export function buildPendingCupLiveFixturesForRound(params: {
  temporadaAtual: number;
  rodadaAtual: number;
  roundNumber: number;
  clubs: Club[];
  players: Player[];
  fixtures: Fixture[];
  activeCups?: SeasonCupsState | null;
  careerId: string;
  fallbackNowMs?: number;
}): { effectiveCups: SeasonCupsState; cupFixtures: Fixture[] } {
  const { temporadaAtual, rodadaAtual, roundNumber, clubs, players, fixtures, activeCups, careerId, fallbackNowMs } = params;

  const effectiveCups = getOrBuildSeasonCups({
    temporadaAtual,
    rodadaAtual,
    clubs,
    players,
    activeCups,
  });

  const roundBrFixture = fixtures.find((f) => f.rodada === roundNumber);
  const scheduledAt = roundBrFixture?.scheduledAt ?? fallbackNowMs ?? 0;
  const turno: 1 | 2 = roundNumber <= 19 ? 1 : 2;
  const cupFixtures: Fixture[] = [];

  const collectFromTournament = (tourney: ContinentalTournamentState) => {
    const compId = tourney.competitionId;
    const compName = tourney.nome;

    // 1. Pre-stage ties (e.g. Pré-Libertadores at R1 & R2)
    for (const tie of tourney.preStageTies ?? []) {
      if (tie.status === 'encerrado') continue;
      if (tie.triggerRoundLeg1 === roundNumber && tie.leg1HomeGoals === undefined) {
        const fid = `cup_${temporadaAtual}_r${roundNumber}_${compId}_${tie.id}_leg1`;
        cupFixtures.push({
          id: fid,
          rodada: roundNumber,
          turno,
          homeClubId: tie.homeClubId,
          awayClubId: tie.awayClubId,
          scheduledAt,
          status: 'agendado',
          seed: hashString(`${careerId}_${fid}`),
          competitionId: compId,
          competitionName: compName,
          stageLabel: formatKnockoutStageLabelForLiveMatch(tie.stage, 1, tie.isSingleLeg),
          cupMatchRef: {
            competitionId: compId,
            tieId: tie.id,
            leg: 1,
            isPreStage: true,
          },
        });
      } else if (
        !tie.isSingleLeg &&
        tie.triggerRoundLeg2 === roundNumber &&
        tie.leg2HomeGoals === undefined
      ) {
        const fid = `cup_${temporadaAtual}_r${roundNumber}_${compId}_${tie.id}_leg2`;
        cupFixtures.push({
          id: fid,
          rodada: roundNumber,
          turno,
          homeClubId: tie.awayClubId,
          awayClubId: tie.homeClubId,
          scheduledAt,
          status: 'agendado',
          seed: hashString(`${careerId}_${fid}`),
          competitionId: compId,
          competitionName: compName,
          stageLabel: formatKnockoutStageLabelForLiveMatch(tie.stage, 2, false),
          cupMatchRef: {
            competitionId: compId,
            tieId: tie.id,
            leg: 2,
            isPreStage: true,
          },
        });
      }
    }

    // 2. Group Stage matches (Rounds 4, 7, 10, 13, 16, 19)
    for (const grp of tourney.groups ?? []) {
      for (const gm of grp.matches) {
        if (gm.triggerRound === roundNumber && gm.status !== 'encerrado') {
          const fid = `cup_${temporadaAtual}_r${roundNumber}_${compId}_${gm.id}`;
          cupFixtures.push({
            id: fid,
            rodada: roundNumber,
            turno,
            homeClubId: gm.homeClubId,
            awayClubId: gm.awayClubId,
            scheduledAt,
            status: 'agendado',
            seed: hashString(`${careerId}_${fid}`),
            competitionId: compId,
            competitionName: compName,
            stageLabel: `${grp.nome} · Rodada ${gm.matchday} de 6`,
            cupMatchRef: {
              competitionId: compId,
              groupId: grp.id,
              groupMatchId: gm.id,
            },
          });
        }
      }
    }

    // 3. Knockout ties (3ª Fase, Playoffs, Oitavas, Quartas, Semifinal, Final)
    for (const tie of tourney.knockoutTies) {
      if (tie.status === 'encerrado') continue;
      if (tie.triggerRoundLeg1 === roundNumber && tie.leg1HomeGoals === undefined) {
        const fid = `cup_${temporadaAtual}_r${roundNumber}_${compId}_${tie.id}_leg1`;
        cupFixtures.push({
          id: fid,
          rodada: roundNumber,
          turno,
          homeClubId: tie.homeClubId,
          awayClubId: tie.awayClubId,
          scheduledAt,
          status: 'agendado',
          seed: hashString(`${careerId}_${fid}`),
          competitionId: compId,
          competitionName: compName,
          stageLabel: formatKnockoutStageLabelForLiveMatch(tie.stage, 1, tie.isSingleLeg),
          cupMatchRef: {
            competitionId: compId,
            tieId: tie.id,
            leg: 1,
            isPreStage: false,
          },
        });
      } else if (
        !tie.isSingleLeg &&
        tie.triggerRoundLeg2 === roundNumber &&
        tie.leg2HomeGoals === undefined
      ) {
        const fid = `cup_${temporadaAtual}_r${roundNumber}_${compId}_${tie.id}_leg2`;
        cupFixtures.push({
          id: fid,
          rodada: roundNumber,
          turno,
          homeClubId: tie.awayClubId,
          awayClubId: tie.homeClubId,
          scheduledAt,
          status: 'agendado',
          seed: hashString(`${careerId}_${fid}`),
          competitionId: compId,
          competitionName: compName,
          stageLabel: formatKnockoutStageLabelForLiveMatch(tie.stage, 2, false),
          cupMatchRef: {
            competitionId: compId,
            tieId: tie.id,
            leg: 2,
            isPreStage: false,
          },
        });
      }
    }
  };

  collectFromTournament(effectiveCups.libertadores);
  collectFromTournament(effectiveCups.sulAmericana);
  collectFromTournament(effectiveCups.copaDoBrasil);

  return { effectiveCups, cupFixtures };
}

/**
 * Applies the completed live match results of a cup/continental round window directly into
 * `SeasonCupsState`, updating group standings, knockout aggregates, penalty shootouts, and seeding
 * the next phase when a stage completes.
 */
export function applyLiveCupFixturesToSeasonCups(
  cups: SeasonCupsState,
  roundNumber: number,
  completedCupFixtures: Fixture[],
  serieAClubs: Club[],
  allPlayers: Player[]
): SeasonCupsState {
  const applyToTourney = (tourney: ContinentalTournamentState): ContinentalTournamentState => {
    const relevant = completedCupFixtures.filter(
      (f) => f.cupMatchRef?.competitionId === tourney.competitionId && f.result
    );
    if (relevant.length === 0) return tourney;

    const pMap = new Map(tourney.participants.map((p) => [p.id, p]));
    let preStageTies = tourney.preStageTies ? tourney.preStageTies.map((t) => ({ ...t })) : undefined;
    let groups = tourney.groups
      ? tourney.groups.map((g) => ({
          ...g,
          matches: g.matches.map((m) => ({ ...m })),
        }))
      : undefined;
    let knockoutTies = tourney.knockoutTies.map((t) => ({ ...t }));

    const updateTieWithFixture = (tie: KnockoutTie, f: Fixture): KnockoutTie => {
      const res = f.result!;
      const next = { ...tie };
      const leg = f.cupMatchRef?.leg ?? 1;

      if (next.isSingleLeg) {
        next.leg1HomeGoals = res.homeGoals;
        next.leg1AwayGoals = res.awayGoals;
        if (res.homeGoals > res.awayGoals) {
          next.winnerClubId = next.homeClubId;
        } else if (res.awayGoals > res.homeGoals) {
          next.winnerClubId = next.awayClubId;
        } else {
          const pen = simulatePenalties(`${tourney.competitionId}_${next.id}_final`);
          next.penaltisHome = pen.penHome;
          next.penaltisAway = pen.penAway;
          next.winnerClubId = pen.homeWins ? next.homeClubId : next.awayClubId;
        }
        next.status = 'encerrado';
        return next;
      }

      if (leg === 1) {
        next.leg1HomeGoals = res.homeGoals;
        next.leg1AwayGoals = res.awayGoals;
        next.status = 'em_andamento';
        return next;
      }

      // Leg 2: played at awayClub's stadium (f.homeClubId === next.awayClubId)
      if (f.homeClubId === next.awayClubId) {
        next.leg2HomeGoals = res.awayGoals;
        next.leg2AwayGoals = res.homeGoals;
      } else {
        next.leg2HomeGoals = res.homeGoals;
        next.leg2AwayGoals = res.awayGoals;
      }

      const totalHome = (next.leg1HomeGoals ?? 0) + next.leg2HomeGoals;
      const totalAway = (next.leg1AwayGoals ?? 0) + next.leg2AwayGoals;

      if (totalHome > totalAway) {
        next.winnerClubId = next.homeClubId;
      } else if (totalAway > totalHome) {
        next.winnerClubId = next.awayClubId;
      } else {
        const pen = simulatePenalties(`${tourney.competitionId}_${next.id}_leg2`);
        next.penaltisHome = pen.penHome;
        next.penaltisAway = pen.penAway;
        next.winnerClubId = pen.homeWins ? next.homeClubId : next.awayClubId;
      }
      next.status = 'encerrado';
      return next;
    };

    for (const f of relevant) {
      const ref = f.cupMatchRef!;
      const res = f.result!;

      if (ref.groupId && ref.groupMatchId && groups) {
        groups = groups.map((g) => {
          if (g.id !== ref.groupId) return g;
          const nextMatches = g.matches.map((m) =>
            m.id === ref.groupMatchId
              ? {
                  ...m,
                  status: 'encerrado' as const,
                  homeGoals: res.homeGoals,
                  awayGoals: res.awayGoals,
                }
              : m
          );
          const updatedGroup: TournamentGroup = { ...g, matches: nextMatches, standings: [] };
          updatedGroup.standings = recomputeGroupStandings(updatedGroup, pMap);
          return updatedGroup;
        });
      } else if (ref.tieId) {
        if (ref.isPreStage && preStageTies) {
          preStageTies = preStageTies.map((t) => (t.id === ref.tieId ? updateTieWithFixture(t, f) : t));
        } else {
          knockoutTies = knockoutTies.map((t) => (t.id === ref.tieId ? updateTieWithFixture(t, f) : t));
        }
      }
    }

    return {
      ...tourney,
      preStageTies,
      groups,
      knockoutTies,
    };
  };

  const withLiveScores: SeasonCupsState = {
    ...cups,
    libertadores: applyToTourney(cups.libertadores),
    sulAmericana: applyToTourney(cups.sulAmericana),
    copaDoBrasil: applyToTourney(cups.copaDoBrasil),
  };

  return advanceSeasonCupsForRound(withLiveScores, roundNumber, serieAClubs, allPlayers);
}




