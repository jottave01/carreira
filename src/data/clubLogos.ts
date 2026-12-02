import { CLUBS_2026_SEEDS } from './clubs2026';
import { SERIE_B_CLUBS } from './serieBClubs';
import marketDbRaw from './generated/marketDatabase2026.json';

type MarketClubTuple = [string, string, string, string, string];

interface MarketDbMinimal {
  clubs: MarketClubTuple[];
}

const MARKET_DB = marketDbRaw as unknown as MarketDbMinimal;

export function normalizeClubLookupKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const KNOWN_SLUGS = new Set<string>();
const LEGACY_SLUG_TO_CANONICAL: Record<string, string> = {};
const CLUB_ID_TO_SLUG: Record<string, string> = {};
const CLUB_NAME_TO_SLUG: Record<string, string> = {};
const CLUB_COLORS_BY_SLUG: Record<string, { cor1: string; cor2: string }> = {};

function registerClubMapping(slug: string, name: string, cor1?: string, cor2?: string, clubId?: string) {
  KNOWN_SLUGS.add(slug);
  LEGACY_SLUG_TO_CANONICAL[slug] = slug;
  if (cor1 && cor2 && !CLUB_COLORS_BY_SLUG[slug]) {
    CLUB_COLORS_BY_SLUG[slug] = { cor1, cor2 };
  }
  if (clubId) {
    CLUB_ID_TO_SLUG[clubId.toLowerCase()] = slug;
  }

  // Register unprefixed market slug fallback (e.g. "chelsea" -> "eng-chelsea")
  const unprefixed = slug.replace(/^(eng|esp|ita|ger|fra|arg|uru|par|col|chi|ecu|bol|per|ven)-/, '');
  if (unprefixed !== slug && unprefixed !== 'liverpool' && !LEGACY_SLUG_TO_CANONICAL[unprefixed]) {
    LEGACY_SLUG_TO_CANONICAL[unprefixed] = slug;
  }

  const nameKey = normalizeClubLookupKey(name);
  // Keep "liverpool" defaulting to Premier League; Uruguay Liverpool is disambiguated via league
  if (nameKey && !(nameKey === 'liverpool' && slug === 'uru-liverpool')) {
    if (!CLUB_NAME_TO_SLUG[nameKey]) {
      CLUB_NAME_TO_SLUG[nameKey] = slug;
    }
  }
}

for (const seed of CLUBS_2026_SEEDS) {
  registerClubMapping(seed.slug, seed.nomeCurto, seed.corPrimaria, seed.corSecundaria, seed.id);
  const fullKey = normalizeClubLookupKey(seed.nome);
  if (fullKey && !CLUB_NAME_TO_SLUG[fullKey]) CLUB_NAME_TO_SLUG[fullKey] = seed.slug;
}

for (const seed of SERIE_B_CLUBS) {
  registerClubMapping(seed.slug, seed.nomeCurto, seed.corPrimaria, seed.corSecundaria, seed.id);
  const fullKey = normalizeClubLookupKey(seed.nome);
  if (fullKey && !CLUB_NAME_TO_SLUG[fullKey]) CLUB_NAME_TO_SLUG[fullKey] = seed.slug;
}

for (const [slug, name, _league, cor1, cor2] of MARKET_DB.clubs) {
  registerClubMapping(slug, name, cor1, cor2);
}

// Explicit legacy unprefixed slug aliases
Object.assign(LEGACY_SLUG_TO_CANONICAL, {
  'west-ham': 'eng-west-ham-united',
  'west-ham-united': 'eng-west-ham-united',
  chelsea: 'eng-chelsea',
  arsenal: 'eng-arsenal',
  'aston-villa': 'eng-aston-villa',
  tottenham: 'eng-tottenham-hotspur',
  'tottenham-hotspur': 'eng-tottenham-hotspur',
  newcastle: 'eng-newcastle-united',
  'newcastle-united': 'eng-newcastle-united',
  liverpool: 'eng-liverpool',
  'manchester-city': 'eng-manchester-city',
  'manchester-united': 'eng-manchester-united',
  'atletico-madrid': 'esp-atletico-madrid',
  sevilla: 'esp-sevilla',
  barcelona: 'esp-barcelona',
  'real-madrid': 'esp-real-madrid',
  napoli: 'ita-napoli',
  'ac-milan': 'ita-ac-milan',
  milan: 'ita-ac-milan',
  juventus: 'ita-juventus',
  inter: 'ita-internazionale',
  internazionale: 'ita-internazionale',
  'bayer-leverkusen': 'ger-bayer-leverkusen',
  'bayern-munich': 'ger-bayern-munich',
  'borussia-dortmund': 'ger-borussia-dortmund',
  'olympique-marseille': 'fra-marseille',
  marseille: 'fra-marseille',
  psg: 'fra-paris-saint-germain',
  'paris-saint-germain': 'fra-paris-saint-germain',
  'river-plate': 'arg-river-plate',
  'boca-juniors': 'arg-boca-juniors',
  'racing-club': 'arg-racing-club',
  estudiantes: 'arg-estudiantes-de-la-plata',
  'estudiantes-de-la-plata': 'arg-estudiantes-de-la-plata',
  penarol: 'uru-penarol',
  nacional: 'uru-nacional',
  olimpia: 'par-club-olimpia',
  'club-olimpia': 'par-club-olimpia',
  'cerro-porteno': 'par-cerro-porteno',
  'atletico-nacional': 'col-atletico-nacional',
  'colo-colo': 'chi-colo-colo',
  'ldu-quito': 'ecu-ldu-quito',
  'independiente-del-valle': 'ecu-independiente-del-valle',
});

// Explicit external buyer & continental club IDs -> official logo slugs
Object.assign(CLUB_ID_TO_SLUG, {
  ext_chelsea: 'eng-chelsea',
  ext_arsenal: 'eng-arsenal',
  ext_liverpool: 'eng-liverpool',
  ext_liverpool_uru: 'uru-liverpool',
  ext_man_city: 'eng-manchester-city',
  ext_man_united: 'eng-manchester-united',
  ext_aston_villa: 'eng-aston-villa',
  ext_west_ham: 'eng-west-ham-united',
  ext_tottenham: 'eng-tottenham-hotspur',
  ext_newcastle: 'eng-newcastle-united',
  ext_real_madrid: 'esp-real-madrid',
  ext_barcelona: 'esp-barcelona',
  ext_atletico_madrid: 'esp-atletico-madrid',
  ext_sevilla: 'esp-sevilla',
  ext_napoli: 'ita-napoli',
  ext_ac_milan: 'ita-ac-milan',
  ext_internazionale: 'ita-internazionale',
  ext_juventus: 'ita-juventus',
  ext_bayern: 'ger-bayern-munich',
  ext_dortmund: 'ger-borussia-dortmund',
  ext_bayer_leverkusen: 'ger-bayer-leverkusen',
  ext_psg: 'fra-paris-saint-germain',
  ext_olympique_marseille: 'fra-marseille',
  ext_river_plate: 'arg-river-plate',
  ext_boca_juniors: 'arg-boca-juniors',
  ext_racing_club: 'arg-racing-club',
  ext_estudiantes: 'arg-estudiantes-de-la-plata',
  ext_penarol: 'uru-penarol',
  ext_nacional_uru: 'uru-nacional',
  ext_olimpia: 'par-club-olimpia',
  ext_cerro_porteno: 'par-cerro-porteno',
  ext_atletico_nacional: 'col-atletico-nacional',
  ext_colo_colo: 'chi-colo-colo',
  ext_ldu_quito: 'ecu-ldu-quito',
  ext_del_valle: 'ecu-independiente-del-valle',
  sa_river_plate: 'arg-river-plate',
  sa_boca_juniors: 'arg-boca-juniors',
  sa_racing_club: 'arg-racing-club',
  sa_velez: 'arg-velez-sarsfield',
  sa_estudiantes: 'arg-estudiantes-de-la-plata',
  sa_talleres: 'arg-talleres-cordoba',
  sa_huracan: 'arg-huracan',
  sa_penarol: 'uru-penarol',
  sa_nacional_uru: 'uru-nacional',
  sa_defensor: 'uru-defensor-sporting',
  sa_atletico_nacional: 'col-atletico-nacional',
  sa_millonarios: 'col-millonarios',
  sa_junior_baq: 'col-junior-barranquilla',
  sa_ldu_quito: 'ecu-ldu-quito',
  sa_ind_del_valle: 'ecu-independiente-del-valle',
  sa_barcelona_sc: 'ecu-barcelona-sc',
  sa_colo_colo: 'chi-colo-colo',
  sa_univ_chile: 'chi-universidad-de-chile',
  sa_univ_catolica: 'chi-universidad-catolica',
  sa_olimpia: 'par-club-olimpia',
  sa_cerro_porteno: 'par-cerro-porteno',
  sa_libertad: 'par-libertad',
  sa_universitario: 'per-universitario',
  sa_alianza_lima: 'per-alianza-lima',
  sa_sporting_cristal: 'per-sporting-cristal',
});

// Explicit PT-BR / alternate club name aliases -> official logo slugs
Object.assign(CLUB_NAME_TO_SLUG, {
  'chelsea fc': 'eng-chelsea',
  'atletico de madrid': 'esp-atletico-madrid',
  'inter de milao': 'ita-internazionale',
  'inter milan': 'ita-internazionale',
  inter: 'ita-internazionale',
  'bayern de munique': 'ger-bayern-munich',
  'bayern munchen': 'ger-bayern-munich',
  'fc bayern': 'ger-bayern-munich',
  tottenham: 'eng-tottenham-hotspur',
  spurs: 'eng-tottenham-hotspur',
  'west ham': 'eng-west-ham-united',
  newcastle: 'eng-newcastle-united',
  'man city': 'eng-manchester-city',
  'man united': 'eng-manchester-united',
  'nottingham': 'eng-nottingham-forest',
  brighton: 'eng-brighton-hove-albion',
  bournemouth: 'eng-afc-bournemouth',
  psg: 'fra-paris-saint-germain',
  'paris sg': 'fra-paris-saint-germain',
  'olympique de marseille': 'fra-marseille',
  'olympique marseille': 'fra-marseille',
  'olympique lyonnais': 'fra-lyon',
  monaco: 'fra-as-monaco',
  rennes: 'fra-stade-rennais',
  auxerre: 'fra-aj-auxerre',
  'le havre': 'fra-le-havre-ac',
  milan: 'ita-ac-milan',
  roma: 'ita-as-roma',
  koln: 'ger-fc-cologne',
  '1 fc koln': 'ger-fc-cologne',
  colonia: 'ger-fc-cologne',
  'union berlin': 'ger-1-fc-union-berlin',
  monchengladbach: 'ger-borussia-monchengladbach',
  gladbach: 'ger-borussia-monchengladbach',
  stuttgart: 'ger-vfb-stuttgart',
  hoffenheim: 'ger-tsg-hoffenheim',
  freiburg: 'ger-sc-freiburg',
  augsburg: 'ger-fc-augsburg',
  paderborn: 'ger-sc-paderborn-07',
  elversberg: 'ger-sv-elversberg',
  hamburgo: 'ger-hamburg-sv',
  'hamburger sv': 'ger-hamburg-sv',
  celta: 'esp-celta-vigo',
  'celta de vigo': 'esp-celta-vigo',
  betis: 'esp-real-betis',
  'athletic bilbao': 'esp-athletic-club',
  'estudiantes lp': 'arg-estudiantes-de-la-plata',
  estudiantes: 'arg-estudiantes-de-la-plata',
  'nacional uru': 'uru-nacional',
  'ind del valle': 'ecu-independiente-del-valle',
  'barcelona equ': 'ecu-barcelona-sc',
  'athletico paranaense': 'athletico-pr',
  'atletico paranaense': 'athletico-pr',
  'red bull bragantino': 'rb-bragantino',
  bragantino: 'rb-bragantino',
  'atletico mineiro': 'atletico-mg',
  'atletico goianiense': 'atletico-go',
  'america mineiro': 'america-mg',
  'vasco da gama': 'vasco',
});

export function resolveClubLogoSlug(params: {
  slug?: string | null;
  clubId?: string | null;
  name?: string | null;
  league?: string | null;
}): string | undefined {
  const rawSlug = params.slug?.trim().toLowerCase();
  if (rawSlug) {
    const mapped = LEGACY_SLUG_TO_CANONICAL[rawSlug];
    if (mapped) return mapped;
    if (KNOWN_SLUGS.has(rawSlug)) return rawSlug;
  }

  const rawId = params.clubId?.trim().toLowerCase();
  if (rawId) {
    const idMatch = CLUB_ID_TO_SLUG[rawId] ?? LEGACY_SLUG_TO_CANONICAL[rawId];
    if (idMatch) return idMatch;
  }

  const rawName = params.name?.trim();
  if (rawName) {
    const nameKey = normalizeClubLookupKey(rawName);
    if (nameKey === 'liverpool' && params.league && /uruguai/i.test(params.league)) {
      return 'uru-liverpool';
    }
    const nameMatch = CLUB_NAME_TO_SLUG[nameKey];
    if (nameMatch) return nameMatch;
  }

  return rawSlug || undefined;
}

export function getMarketClubColorsBySlug(slug: string): { cor1: string; cor2: string } | undefined {
  return CLUB_COLORS_BY_SLUG[slug];
}
