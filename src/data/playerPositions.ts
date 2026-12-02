import { Player, Position, PreferredFoot } from '../types/domain';
import serieASquadsRaw from './generated/serieASquads2026.json';
import marketDbRaw from './generated/marketDatabase2026.json';

type StaticPlayerTuple = [string, Position, string, string, number, number, number, 'D' | 'E' | 'A'];
type MarketClubTuple = [string, string, string, string, string];
type MarketPlayerTuple = [string, number, Position, string, string, number, number, number, 'D' | 'E' | 'A'];

interface MarketDatabaseFile {
  clubs: MarketClubTuple[];
  players: MarketPlayerTuple[];
}

const SERIE_A_SQUADS = serieASquadsRaw as unknown as Record<string, StaticPlayerTuple[]>;
const MARKET_DB = marketDbRaw as unknown as MarketDatabaseFile;

function normalizeKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function decodeFoot(code: 'D' | 'E' | 'A'): PreferredFoot {
  if (code === 'E') return 'Esquerdo';
  if (code === 'A') return 'Ambidestro';
  return 'Direito';
}

/**
 * Default secondary positions when a player has no bespoke real-life override.
 * Pure center-backs (ZAG) and goalkeepers (GOL) default to [] so out-of-position
 * penalties are realistic unless the specific player truly covers another role.
 */
export function getDefaultSecondaryPositions(pos: Position): Position[] {
  switch (pos) {
    case 'GOL': return [];
    case 'ZAG': return [];
    case 'LD': return ['LE'];
    case 'LE': return ['LD'];
    case 'VOL': return ['MC'];
    case 'MC': return ['VOL', 'MEI'];
    case 'MEI': return ['MC', 'PD', 'PE'];
    case 'PE': return ['PD', 'ATA'];
    case 'PD': return ['PE', 'ATA'];
    case 'ATA': return ['PE', 'PD'];
  }
}

/**
 * Verified real-life secondary positions for versatile Brasileirão Série A and
 * international market players. Supports both `clubId::name` (for shared names)
 * and `name` keys (accent-insensitive lowercase).
 */
const REAL_SECONDARY_OVERRIDES: Record<string, Position[]> = {
  // === CORINTHIANS ===
  'corinthians::mateuzinho': ['PD', 'LE'],
  'corinthians::pedro milans': ['PD'],
  'corinthians::matheus bidu': ['PE'],
  'corinthians::fabrizio angileri': ['ZAG', 'PE'],
  'corinthians::andre ramalho': ['VOL'],
  'corinthians::raniele': ['ZAG', 'MC'],
  'corinthians::breno bidon': ['VOL', 'MEI'],
  'corinthians::andre carrillo': ['PD', 'MEI'],
  'corinthians::rodrigo garro': ['MC', 'PD'],
  'corinthians::memphis depay': ['PE', 'MEI'],
  'corinthians::yuri alberto': ['PD', 'PE'],
  'corinthians::jesse lingard': ['PE', 'PD', 'MC'],
  'corinthians::zakaria labyad': ['PE', 'PD'],
  'corinthians::dieguinho': ['MEI', 'PE'],
  'corinthians::kaio': ['PE', 'MEI'],
  'corinthians::vitinho': ['PD', 'ATA'],
  'corinthians::charles': ['MC', 'LD'],
  'corinthians::allan': ['MC'],
  'corinthians::andre': ['MC'],
  'corinthians::alex santana': ['VOL', 'MEI'],

  // === FLAMENGO ===
  'flamengo::danilo': ['LD', 'VOL'],
  'flamengo::leo ortiz': ['VOL'],
  'flamengo::leo pereira': ['LE'],
  'flamengo::alex sandro': ['ZAG'],
  'flamengo::ayrton lucas': ['PE'],
  'flamengo::guillermo varela': ['LE'],
  'flamengo::emerson royal': ['ZAG'],
  'flamengo::jorginho': ['MC'],
  'flamengo::erick pulgar': ['ZAG', 'MC'],
  'flamengo::nicolas de la cruz': ['MEI', 'VOL', 'PE'],
  'flamengo::saul niguez': ['VOL', 'LE'],
  'flamengo::lucas paqueta': ['MC', 'PD', 'PE'],
  'flamengo::giorgian de arrascaeta': ['PE', 'PD', 'MC'],
  'flamengo::jorge carrascal': ['PE', 'PD'],
  'flamengo::bruno henrique': ['ATA', 'PD'],
  'flamengo::samuel lino': ['LE', 'PD'],
  'flamengo::gonzalo plata': ['PE', 'MEI', 'ATA'],
  'flamengo::luiz araujo': ['PE', 'MEI'],

  // === PALMEIRAS ===
  'palmeiras::gustavo gomez': ['LD'],
  'palmeiras::murilo': ['LE'],
  'palmeiras::bruno fuchs': ['LD', 'VOL'],
  'palmeiras::agustin giay': ['PD', 'MC'],
  'palmeiras::khellven': ['PD'],
  'palmeiras::joaquin piquerez': ['ZAG'],
  'palmeiras::jefte': ['PE'],
  'palmeiras::emiliano martinez': ['MC', 'ZAG'],
  'palmeiras::marlon freitas': ['MC'],
  'palmeiras::andreas pereira': ['MEI', 'VOL'],
  'palmeiras::lucas evangelista': ['VOL', 'MEI'],
  'palmeiras::mauricio': ['PD', 'MC'],
  'palmeiras::jhon arias': ['PE', 'MEI'],
  'palmeiras::felipe android': ['PE', 'MEI'],
  'palmeiras::felipe anderson': ['PE', 'MEI', 'LD'],
  'palmeiras::paulinho': ['ATA', 'PD', 'MEI'],
  'palmeiras::ramon sosa': ['PD', 'ATA'],
  'palmeiras::vitor roque': ['PD', 'PE'],

  // === SÃO PAULO ===
  'sao-paulo::sabino': ['LE'],
  'sao-paulo::rafael toloi': ['LD'],
  'sao-paulo::lucas ramon': ['PD'],
  'sao-paulo::pedro lima': ['PD'],
  'sao-paulo::cedric': ['LE'],
  'sao-paulo::enzo diaz': ['ZAG'],
  'sao-paulo::wendell': ['PE'],
  'sao-paulo::pablo maia': ['ZAG', 'MC'],
  'sao-paulo::marcos antonio': ['VOL', 'MEI'],
  'sao-paulo::damian bobadilla': ['VOL', 'MEI'],
  'sao-paulo::cauly': ['MC', 'PD', 'PE'],
  'sao-paulo::lucas moura': ['PD', 'PE', 'ATA'],
  'sao-paulo::luciano': ['ATA', 'PD'],
  'sao-paulo::ferreira': ['PD'],
  'sao-paulo::artur': ['PE', 'MEI'],

  // === FLUMINENSE ===
  'fluminense::samuel xavier': ['LE'],
  'fluminense::guga': ['LE', 'PD'],
  'fluminense::guilherme arana': ['PE', 'MEI'],
  'fluminense::rene': ['ZAG'],
  'fluminense::martinelli': ['MC', 'ZAG'],
  'fluminense::hercules': ['MC'],
  'fluminense::alisson': ['VOL', 'MEI', 'PD'],
  'fluminense::nonato': ['VOL', 'MEI'],
  'fluminense::ganso': ['MC'],
  'fluminense::luciano acosta': ['PE', 'PD'],
  'fluminense::jefferson savarino': ['PD', 'PE'],
  'fluminense::yeferson soteldo': ['MEI', 'PD'],
  'fluminense::agustin canobbio': ['PD', 'LE'],
  'fluminense::kevin serna': ['PE', 'ATA'],
  'fluminense::hulk': ['PD'],
  'fluminense::john kennedy': ['PD', 'PE'],

  // === BOTAFOGO ===
  'botafogo::vitinho': ['PD', 'LE'],
  'botafogo::mateo ponte': ['ZAG'],
  'botafogo::alex telles': ['PE'],
  'botafogo::fernando marcal': ['ZAG'],
  'botafogo::danilo': ['MC'],
  'botafogo::danilo santos': ['MC'],
  'botafogo::allan': ['MC'],
  'botafogo::cristian medina': ['VOL', 'MEI'],
  'botafogo::edenilson': ['VOL', 'PD', 'LD'],
  'botafogo::alvaro montoro': ['PE', 'PD'],
  'botafogo::hakim ziyech': ['MEI', 'PE'],
  'botafogo::matheus martins': ['PD', 'ATA'],
  'botafogo::junior santos': ['ATA', 'PE'],
  'botafogo::lucas villalba': ['PE'],
  'botafogo::nahuel ferraresi': ['LD'],

  // === VASCO ===
  'vasco::paulo henrique': ['PD'],
  'vasco::jose luis rodriguez': ['PD', 'LE'],
  'vasco::lucas piton': ['PE'],
  'vasco::cuiabano': ['PE'],
  'vasco::thiago mendes': ['ZAG', 'MC'],
  'vasco::tche tche': ['VOL', 'LD', 'MEI'],
  'vasco::santiago sosa': ['ZAG', 'MC'],
  'vasco::cauan barros': ['MC'],
  'vasco::nuno moreira': ['MEI', 'PD'],
  'vasco::david': ['ATA', 'PD'],
  'vasco::facundo colidio': ['PE', 'PD'],
  'vasco::adson': ['MEI', 'PE'],
  'vasco::andres gomez': ['PE'],
  'vasco::marino hinestroza': ['PE'],
  'vasco::johan rojas': ['PE', 'PD'],

  // === SANTOS ===
  'santos::rodinei': ['PD'],
  'santos::igor': ['PD'],
  'santos::luan peres': ['LE'],
  'santos::willian arao': ['ZAG', 'MC'],
  'santos::gabriel menino': ['VOL', 'LD', 'MEI'],
  'santos::thaciano': ['MC', 'ATA', 'PD', 'LD'],
  'santos::neymar': ['PE', 'ATA'],
  'santos::philippe coutinho': ['PE', 'MC'],
  'santos::gabriel bontempo': ['MC', 'PD'],
  'santos::alvaro barreal': ['MEI', 'LE'],
  'santos::miguel terceros': ['PD', 'PE'],
  'santos::benjamin rollheiser': ['MEI', 'PE'],
  'santos::rony': ['PE', 'PD'],
  'santos::gabriel barbosa': ['PD', 'MEI'],
  'santos::moises': ['PD', 'ATA'],
  'santos::everton': ['PD'],

  // === CRUZEIRO ===
  'cruzeiro::william': ['PD'],
  'cruzeiro::fagner': ['PD'],
  'cruzeiro::kaua moraes silva': ['LE'],
  'cruzeiro::matias vina': ['ZAG'],
  'cruzeiro::lucas romero': ['MC', 'LD'],
  'cruzeiro::gerson': ['VOL', 'MEI', 'PD'],
  'cruzeiro::matheus henrique': ['VOL', 'MEI'],
  'cruzeiro::matheus pereira': ['PD', 'PE'],
  'cruzeiro::marquinhos': ['PE', 'LD'],
  'cruzeiro::wanderson': ['PD'],
  'cruzeiro::luis sinisterra': ['PD', 'ATA'],
  'cruzeiro::bruno rodrigues': ['ATA', 'PD'],
  'cruzeiro::luciano rodriguez': ['PD', 'PE'],
  'cruzeiro::keny arroyo': ['PE', 'MEI'],
  'cruzeiro::kaio jorge': ['PE', 'PD'],

  // === ATLÉTICO-MG ===
  'atletico-mg::natanael': ['PD'],
  'atletico-mg::angelo preciado': ['PD'],
  'atletico-mg::renan lodi': ['PE'],
  'atletico-mg::lyanco': ['LD'],
  'atletico-mg::maycon': ['MC'],
  'atletico-mg::fred': ['VOL', 'MEI'],
  'atletico-mg::alan franco': ['VOL', 'LD'],
  'atletico-mg::alexsander': ['LE', 'MC'],
  'atletico-mg::gustavo scarpa': ['PD', 'PE', 'LE'],
  'atletico-mg::igor gomes': ['MEI', 'PD'],
  'atletico-mg::bernard': ['MEI', 'PD'],
  'atletico-mg::dudu': ['PD', 'MEI'],
  'atletico-mg::tomas cuello': ['PD'],
  'atletico-mg::alan minda': ['PE', 'ATA'],

  // === INTERNACIONAL ===
  'internacional::gabriel mercado': ['LD'],
  'internacional::victor gabriel': ['LE'],
  'internacional::brian aguirre': ['PD', 'LE'],
  'internacional::alexander bernabei': ['PE'],
  'internacional::bruno gomes': ['LD', 'MC'],
  'internacional::bruno henrique': ['VOL'],
  'internacional::paulinho': ['VOL', 'MEI'],
  'internacional::thiago maia': ['MC'],
  'internacional::alan patrick': ['MC', 'ATA'],
  'internacional::calebe': ['MC', 'PD'],
  'internacional::johan carbonero': ['PD', 'ATA'],
  'internacional::vitinho': ['PD'],
  'internacional::niclas eliasson': ['PE', 'MEI'],

  // === GRÊMIO ===
  'gremio::marcos rocha': ['ZAG'],
  'gremio::gustavo martins': ['LD'],
  'gremio::caio paulista': ['PE'],
  'gremio::danilo barbosa': ['ZAG', 'MC'],
  'gremio::mathias villasanti': ['MC'],
  'gremio::cristian pavon': ['PE'],
  'gremio::mateus tete': ['MEI', 'PE'],
  'gremio::francis amuzu': ['PD'],
  'gremio::martin braithwaite': ['PE', 'PD'],

  // === BAHIA ===
  'bahia::luciano juba': ['PE', 'MEI'],
  'bahia::jean lucas': ['VOL', 'MEI'],
  'bahia::erick': ['MC', 'LD'],
  'bahia::rodrigo nestor': ['MEI', 'PE'],
  'bahia::everton ribeiro': ['PD', 'MC'],
  'bahia::michel araujo': ['PE', 'MC', 'LE'],
  'bahia::erick pulga': ['PD', 'ATA'],
  'bahia::cristian olivera': ['PE', 'ATA'],
  'bahia::ademir': ['PE'],

  // === ATHLETICO-PR / BRAGANTINO / VITÓRIA / CORITIBA / MIRASSOL / CHAPECOENSE / REMO ===
  'athletico-pr::luiz gustavo': ['ZAG', 'MC'],
  'athletico-pr::stiven mendoza': ['ATA', 'PD'],
  'athletico-pr::bruno zapelli': ['PE', 'MC'],
  'rb-bragantino::juninho capixaba': ['PE'],
  'rb-bragantino::lucas barbosa': ['MEI', 'PE'],
  'rb-bragantino::eduardo sasha': ['MEI', 'PD'],
  'vitoria::luan candido': ['ZAG'],
  'vitoria::emanuel britez': ['LD', 'LE'],
  'vitoria::edenilson': ['VOL'],
  'vitoria::matheusinho': ['PD', 'PE'],
  'vitoria::ze vitor': ['ZAG', 'MC'],
  'coritiba::bruno melo': ['ZAG'],
  'coritiba::tinga': ['ZAG'],
  'coritiba::pedro rocha': ['ATA', 'PD'],
  'coritiba::keno': ['PD'],
  'remo::yago pikachu': ['LD', 'MEI'],
  'remo::vitor bueno': ['PD', 'ATA'],
  'chapecoense::yannick bolasie': ['PD', 'ATA'],

  // === INTERNATIONAL MARKET VERSATILE STARS ===
  'joshua kimmich': ['LD', 'MC'],
  'federico valverde': ['VOL', 'PD', 'LD'],
  'eduardo camavinga': ['VOL', 'LE'],
  'jude bellingham': ['MC', 'ATA'],
  'phil foden': ['PD', 'PE', 'MC'],
  'cole palmer': ['PD', 'ATA'],
  'jamal musiala': ['PE', 'MC', 'PD'],
  'florian wirtz': ['PE', 'PD'],
  'bukayo saka': ['PE'],
  'raphinha': ['PD', 'MEI'],
  'rodrygo': ['PE', 'ATA'],
  'kylian mbappe': ['PE', 'PD'],
  'julian alvarez': ['MEI', 'PE', 'PD'],
  'kai havertz': ['MEI', 'MC'],
  'cody gakpo': ['ATA', 'PD'],
  'marcus rashford': ['ATA', 'PD'],
  'matheus cunha': ['MEI', 'PE'],
  'jules kounde': ['ZAG'],
  'josko gvardiol': ['ZAG'],
  'ben white': ['ZAG'],
  'jurrien timber': ['LE', 'ZAG'],
  'riccardo calafiori': ['ZAG'],
  'myles lewis-skelly': ['VOL', 'MC'],
  'eric garcia': ['LD', 'VOL'],
  'piero hincapie': ['LE'],
  'david alaba': ['LE', 'VOL'],
  'john stones': ['VOL', 'LD'],
  'lisandro martinez': ['LE', 'VOL'],
  'marquinhos': ['VOL', 'LD'],
  'ronald araujo': ['LD'],
  'manuel akanji': ['LD', 'LE'],
  'benjamin pavard': ['LD'],
  'pierre kalulu': ['LD'],
  'lucas hernandez': ['ZAG'],
  'joe gomez': ['LD', 'LE'],
  'achraf hakimi': ['PD', 'LE'],
  'trent alexander-arnold': ['MC', 'VOL'],
  'reece james': ['ZAG', 'VOL'],
  'joao cancelo': ['LE', 'PD'],
  'diogo dalot': ['LE'],
  'noussair mazraoui': ['LE', 'ZAG'],
  'andrea cambiaso': ['LD', 'PE'],
  'ferdi kadioglu': ['LD', 'PE'],
  'tino livramento': ['LE'],
  'rico lewis': ['VOL', 'MC', 'LE'],
  'marcos llorente': ['MC', 'PD', 'VOL'],
  'lucas vazquez': ['PD'],
  'konrad laimer': ['LD', 'MC'],
  'jeremie frimpong': ['PD'],
  'denzel dumfries': ['PD'],
  'alejandro grimaldo': ['PE'],
  'federico dimarco': ['PE', 'ZAG'],
  'carlos augusto': ['ZAG', 'PE'],
  'patrick dorgu': ['PE', 'PD'],
  'matteo darmian': ['LE', 'ZAG'],
  'takehiro tomiyasu': ['ZAG', 'LE'],
  'stefan posch': ['ZAG'],
  'clinton mata': ['ZAG'],
  'luke shaw': ['ZAG'],
  'ben davies': ['ZAG'],
  'dan burn': ['LE'],
  'ramy bensebaini': ['ZAG'],
  'davide zappacosta': ['LE', 'PD'],
  'julian ryerson': ['LE'],
  'benjamin henrichs': ['LE', 'VOL'],
  'neco williams': ['LE'],
  'ola aina': ['LE'],
  'djed spence': ['LE'],
  'valentin barco': ['MC', 'PE'],
  'nicola zalewski': ['PE', 'PD'],
  'nico o\'reilly': ['MC', 'VOL'],
  'declan rice': ['MC', 'ZAG'],
  'aurelien tchouameni': ['ZAG', 'MC'],
  'emre can': ['ZAG', 'MC'],
  'bernardo silva': ['PD', 'MEI'],
  'bruno fernandes': ['MC', 'PD'],
  'dominik szoboszlai': ['MC', 'PD'],
  'eberechi eze': ['PE', 'MC'],
  'mohammed kudus': ['MEI', 'ATA', 'PE'],
  'brahim diaz': ['PD', 'PE'],
  'arda guler': ['PD', 'MC'],
  'dani olmo': ['PE', 'PD'],
  'fermin lopez': ['MC', 'PE'],
  'xavi simons': ['PE', 'PD'],
  'paulo dybala': ['ATA', 'PD'],
  'desire doue': ['PE', 'MEI'],
  'ousmane dembele': ['PE', 'ATA'],
  'lamine yamal': ['PE', 'MEI'],
  'dejan kulusevski': ['MEI', 'MC'],
  'savio': ['PE'],
  'estevao': ['MEI', 'PE'],
  'pedro neto': ['PE'],
  'christian pulisic': ['PE', 'MEI'],
  'ademola lookman': ['ATA', 'PD'],
  'timothy weah': ['LD', 'ATA'],
  'charles de ketelaere': ['MEI', 'PD'],
  'omar marmoush': ['PE', 'PD'],
  'antoine semenyo': ['PE', 'ATA'],
  'karim adeyemi': ['PE', 'ATA'],
  'ferran torres': ['PD', 'PE'],
  'serge gnabry': ['PE', 'MEI', 'ATA'],
  'mikel oyarzabal': ['PE', 'MEI'],
  'joelinton': ['VOL', 'PE'],
  'mason mount': ['MC', 'PE'],
  'ethan nwaneri': ['PD', 'MC'],
  'weston mckennie': ['VOL', 'LD', 'PD'],
  'archie gray': ['LD', 'VOL', 'ZAG'],
};

/**
 * Returns realistic secondary positions for any player (exact real-life override
 * when available, otherwise clean role-based fallback). Never duplicates primaryPos.
 */
export function getRealSecondaryPositions(
  nome: string,
  primaryPos: Position,
  clubId?: string | null
): Position[] {
  const normName = normalizeKey(nome);
  const clubKey = clubId ? `${normalizeKey(clubId)}::${normName}` : '';
  const override = (clubKey && REAL_SECONDARY_OVERRIDES[clubKey]) || REAL_SECONDARY_OVERRIDES[normName];
  const base = override ?? getDefaultSecondaryPositions(primaryPos);
  const unique: Position[] = [];
  for (const pos of base) {
    if (pos !== primaryPos && !unique.includes(pos)) {
      unique.push(pos);
    }
  }
  return unique;
}

export interface CanonicalPlayerPositionInfo {
  posicao: Position;
  posicoesSecundarias: Position[];
  pe: PreferredFoot;
  /** Only set for known legacy data bugs (e.g. Palmeiras Emiliano Martínez imported as GOL 87) */
  legacyBugOvrFix?: { fromPos: Position; overall: number; potencial: number };
}

let cachedCatalogById: Map<string, CanonicalPlayerPositionInfo> | null = null;
let cachedCatalogByOriginName: Map<string, CanonicalPlayerPositionInfo> | null = null;

function ensureCatalogIndex(): {
  byId: Map<string, CanonicalPlayerPositionInfo>;
  byOriginName: Map<string, CanonicalPlayerPositionInfo>;
} {
  if (cachedCatalogById && cachedCatalogByOriginName) {
    return { byId: cachedCatalogById, byOriginName: cachedCatalogByOriginName };
  }

  const byId = new Map<string, CanonicalPlayerPositionInfo>();
  const byOriginName = new Map<string, CanonicalPlayerPositionInfo>();

  for (const [clubId, squad] of Object.entries(SERIE_A_SQUADS)) {
    squad.forEach((tuple, idx) => {
      const [nome, posicao, , , , overall, potencial, peCode] = tuple;
      const info: CanonicalPlayerPositionInfo = {
        posicao,
        posicoesSecundarias: getRealSecondaryPositions(nome, posicao, clubId),
        pe: decodeFoot(peCode),
        ...(clubId === 'palmeiras' && normalizeKey(nome) === 'emiliano martinez'
          ? { legacyBugOvrFix: { fromPos: 'GOL', overall, potencial } }
          : {}),
      };
      byId.set(`${clubId}_p_${idx + 1}`, info);
      byOriginName.set(`${normalizeKey(clubId)}::${normalizeKey(nome)}`, info);
    });
  }

  MARKET_DB.players.forEach((tuple, idx) => {
    const [nome, clubIdx, posicao, , , , , , peCode] = tuple;
    const club = MARKET_DB.clubs[clubIdx];
    const slug = club?.[0] ?? '';
    const info: CanonicalPlayerPositionInfo = {
      posicao,
      posicoesSecundarias: getRealSecondaryPositions(nome, posicao, slug),
      pe: decodeFoot(peCode),
    };
    byId.set(`mkt_${idx + 1}`, info);
    if (slug) {
      byOriginName.set(`${normalizeKey(slug)}::${normalizeKey(nome)}`, info);
    }
  });

  cachedCatalogById = byId;
  cachedCatalogByOriginName = byOriginName;
  return { byId, byOriginName };
}

/**
 * Resolves the authoritative real-life primary position, secondary positions,
 * and preferred foot for an existing saved player (used for seamless save migration).
 */
export function resolveCanonicalPlayerPosition(
  player: Pick<Player, 'id' | 'nome' | 'clubeId' | 'clubeOrigemSlug' | 'posicao'>
): CanonicalPlayerPositionInfo | null {
  const { byId, byOriginName } = ensureCatalogIndex();
  const byExactId = byId.get(player.id);
  if (byExactId) return byExactId;

  const normName = normalizeKey(player.nome);
  if (player.clubeOrigemSlug) {
    const hit = byOriginName.get(`${normalizeKey(player.clubeOrigemSlug)}::${normName}`);
    if (hit) return hit;
  }
  if (player.clubeId) {
    const hit = byOriginName.get(`${normalizeKey(player.clubeId)}::${normName}`);
    if (hit) return hit;
  }
  return null;
}
