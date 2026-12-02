import React from 'react';

/**
 * Complete mapping of all player nationalities (Portuguese & English names) to
 * official ISO 3166-1 alpha-2 / UK subdivision codes supported by `flag-icons`.
 */
const NATION_TO_ISO: Record<string, string> = {
  // South America
  brasil: 'br',
  brazil: 'br',
  argentina: 'ar',
  uruguai: 'uy',
  uruguay: 'uy',
  paraguai: 'py',
  paraguay: 'py',
  colombia: 'co',
  equador: 'ec',
  ecuador: 'ec',
  chile: 'cl',
  peru: 'pe',
  venezuela: 've',
  bolivia: 'bo',
  suriname: 'sr',
  guiana: 'gy',

  // Europe
  espanha: 'es',
  spain: 'es',
  inglaterra: 'gb-eng',
  england: 'gb-eng',
  escocia: 'gb-sct',
  scotland: 'gb-sct',
  'pais de gales': 'gb-wls',
  gales: 'gb-wls',
  wales: 'gb-wls',
  'irlanda do norte': 'gb-nir',
  'northern ireland': 'gb-nir',
  'reino unido': 'gb',
  franca: 'fr',
  france: 'fr',
  alemanha: 'de',
  germany: 'de',
  italia: 'it',
  italy: 'it',
  holanda: 'nl',
  'paises baixos': 'nl',
  netherlands: 'nl',
  portugal: 'pt',
  belgica: 'be',
  belgium: 'be',
  dinamarca: 'dk',
  denmark: 'dk',
  suica: 'ch',
  switzerland: 'ch',
  suecia: 'se',
  sweden: 'se',
  austria: 'at',
  croacia: 'hr',
  croatia: 'hr',
  polonia: 'pl',
  poland: 'pl',
  noruega: 'no',
  norway: 'no',
  servia: 'rs',
  serbia: 'rs',
  turquia: 'tr',
  turkiye: 'tr',
  turkey: 'tr',
  grecia: 'gr',
  greece: 'gr',
  georgia: 'ge',
  ucrania: 'ua',
  ukraine: 'ua',
  eslovenia: 'si',
  slovenia: 'si',
  kosovo: 'xk',
  'rep. tcheca': 'cz',
  'republica tcheca': 'cz',
  tchequia: 'cz',
  czechia: 'cz',
  albania: 'al',
  irlanda: 'ie',
  ireland: 'ie',
  islandia: 'is',
  iceland: 'is',
  bosnia: 'ba',
  'bosnia e herzegovina': 'ba',
  hungria: 'hu',
  hungary: 'hu',
  eslovaquia: 'sk',
  slovakia: 'sk',
  romenia: 'ro',
  romania: 'ro',
  bulgaria: 'bg',
  montenegro: 'me',
  finlandia: 'fi',
  finland: 'fi',
  russia: 'ru',
  'macedonia do norte': 'mk',
  'north macedonia': 'mk',
  armenia: 'am',
  lituania: 'lt',
  lithuania: 'lt',
  estonia: 'ee',
  letonia: 'lv',
  latvia: 'lv',
  luxemburgo: 'lu',
  luxembourg: 'lu',
  chipre: 'cy',
  malta: 'mt',
  moldavia: 'md',
  bielorrussia: 'by',
  azerbaijao: 'az',
  cazaquistao: 'kz',

  // North & Central America / Caribbean
  eua: 'us',
  'estados unidos': 'us',
  usa: 'us',
  canada: 'ca',
  mexico: 'mx',
  jamaica: 'jm',
  panama: 'pa',
  'rep. dominicana': 'do',
  'republica dominicana': 'do',
  haiti: 'ht',
  'costa rica': 'cr',
  guadalupe: 'gp',
  guadeloupe: 'gp',
  martinica: 'mq',
  martinique: 'mq',
  honduras: 'hn',
  'el salvador': 'sv',
  guatemala: 'gt',
  cuba: 'cu',
  curacao: 'cw',
  'trinidad e tobago': 'tt',

  // Africa
  marrocos: 'ma',
  morocco: 'ma',
  senegal: 'sn',
  nigeria: 'ng',
  gana: 'gh',
  ghana: 'gh',
  argelia: 'dz',
  algeria: 'dz',
  'costa do marfim': 'ci',
  'ivory coast': 'ci',
  camaroes: 'cm',
  cameroon: 'cm',
  mali: 'ml',
  guine: 'gn',
  guinea: 'gn',
  'rd congo': 'cd',
  'dr congo': 'cd',
  congo: 'cg',
  'burkina faso': 'bf',
  angola: 'ao',
  tunisia: 'tn',
  'guine-bissau': 'gw',
  'guinea-bissau': 'gw',
  egito: 'eg',
  egypt: 'eg',
  gambia: 'gm',
  togo: 'tg',
  gabao: 'ga',
  gabon: 'ga',
  mauritania: 'mr',
  'central african republic': 'cf',
  'republica centro-africana': 'cf',
  'cape verde islands': 'cv',
  'cabo verde': 'cv',
  zambia: 'zm',
  benim: 'bj',
  benin: 'bj',
  quenia: 'ke',
  kenya: 'ke',
  niger: 'ne',
  'guine equatorial': 'gq',
  'equatorial guinea': 'gq',
  burundi: 'bi',
  tanzania: 'tz',
  mocambique: 'mz',
  mozambique: 'mz',
  'sierra leone': 'sl',
  'serra leoa': 'sl',
  'africa do sul': 'za',
  'south africa': 'za',
  zimbabue: 'zw',
  uganda: 'ug',
  libia: 'ly',
  madagascar: 'mg',
  comores: 'km',
  ruanda: 'rw',
  etiopia: 'et',

  // Asia & Oceania
  japao: 'jp',
  japan: 'jp',
  'coreia do sul': 'kr',
  'south korea': 'kr',
  australia: 'au',
  'nova zelandia': 'nz',
  'new zealand': 'nz',
  indonesia: 'id',
  israel: 'il',
  siria: 'sy',
  syria: 'sy',
  uzbequistao: 'uz',
  uzbekistan: 'uz',
  filipinas: 'ph',
  philippines: 'ph',
  palestina: 'ps',
  palestine: 'ps',
  jordania: 'jo',
  jordan: 'jo',
  tailandia: 'th',
  thailand: 'th',
  'arabia saudita': 'sa',
  'saudi arabia': 'sa',
  malasia: 'my',
  malaysia: 'my',
  ira: 'ir',
  iran: 'ir',
  iraque: 'iq',
  iraq: 'iq',
  china: 'cn',
  catar: 'qa',
  qatar: 'qa',
  'emirados arabes': 'ae',
  india: 'in',
  vietna: 'vn',
};

function normalizeCountryKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Decodes Unicode regional indicator flag emojis (e.g. 🇧🇷 -> 'br', 🇩🇪 -> 'de')
 * as a universal safety fallback for any nation not listed above.
 */
function isoFromEmojiFlag(flag?: string): string | null {
  if (!flag) return null;
  if (flag === '🏴󠁧󠁢󠁥󠁮󠁧󠁿') return 'gb-eng';
  if (flag === '🏴󠁧󠁢󠁳󠁣󠁴󠁿') return 'gb-sct';
  if (flag === '🏴󠁧󠁢󠁷󠁬󠁳󠁿') return 'gb-wls';
  const cps = Array.from(flag).map((ch) => ch.codePointAt(0) ?? 0);
  if (cps.length === 2 && cps.every((cp) => cp >= 0x1f1e6 && cp <= 0x1f1ff)) {
    return String.fromCharCode(cps[0] - 0x1f1e6 + 97, cps[1] - 0x1f1e6 + 97);
  }
  return null;
}

/**
 * Resolves a player's nationality string & optional emoji flag to an official
 * `flag-icons` ISO-3166 / UK subdivision code (e.g. 'br', 'de', 'gb-eng', 'tr').
 */
export function resolveNationFlagCode(nationality: string, emojiFlag?: string): string | null {
  const key = normalizeCountryKey(nationality || '');
  if (key && NATION_TO_ISO[key]) {
    return NATION_TO_ISO[key];
  }
  return isoFromEmojiFlag(emojiFlag);
}

interface NationFlagProps {
  nationality: string;
  fallbackFlag?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<NationFlagProps['size']>, string> = {
  xs: 'w-4 h-3',
  sm: 'w-5 h-[15px]',
  md: 'w-6 h-[18px]',
};

/**
 * Renders the official vector national flag (via `flag-icons` 4:3 SVGs) so every
 * OS/browser — including Windows & Linux Chrome — displays crisp official flags
 * instead of 2-letter text codes ("DE") or white/black fallback emojis.
 */
export const NationFlag: React.FC<NationFlagProps> = React.memo(
  ({ nationality, fallbackFlag, size = 'sm', className = '' }) => {
    const iso = resolveNationFlagCode(nationality, fallbackFlag);

    if (iso) {
      return (
        <span
          role="img"
          aria-label={`Bandeira: ${nationality}`}
          title={nationality}
          data-flag-iso={iso}
          className={`fi fi-${iso} inline-block shrink-0 rounded-[2px] shadow-xs ring-1 ring-black/20 bg-cover bg-center ${SIZE_CLASSES[size]} ${className}`}
        />
      );
    }

    return (
      <span
        role="img"
        aria-label={nationality}
        title={nationality}
        className={`inline-flex items-center justify-center rounded-[2px] bg-black/25 text-[9px] font-bold uppercase px-1 shrink-0 ${className}`}
      >
        {(nationality || 'INT').slice(0, 3)}
      </span>
    );
  }
);
