import { Player, Position, PreferredFoot } from '../types/domain';
import { createRng, hashString } from '../engine/rng';
import {
  generateAttributesForPosition,
  recalculatePlayerValue,
} from './squadGenerator';
import { getRealSecondaryPositions } from './playerPositions';
import marketDbRaw from './generated/marketDatabase2026.json';

// Compact static database:
// clubs:   [slug, name, leagueLabel, cor1, cor2]
// players: [name, clubIdx, pos, natPt, flag, age, ovr, pot, foot('D'|'E'|'A')]
type MarketClubTuple = [string, string, string, string, string];
type MarketPlayerTuple = [string, number, Position, string, string, number, number, number, 'D' | 'E' | 'A'];

interface MarketDatabaseFile {
  clubs: MarketClubTuple[];
  players: MarketPlayerTuple[];
}

const MARKET_DB = marketDbRaw as unknown as MarketDatabaseFile;

function decodeFoot(code: 'D' | 'E' | 'A'): PreferredFoot {
  if (code === 'E') return 'Esquerdo';
  if (code === 'A') return 'Ambidestro';
  return 'Direito';
}

let cachedBaseMarketPool: Player[] | null = null;

function buildBaseMarketPool(): Player[] {
  if (cachedBaseMarketPool) return cachedBaseMarketPool;
  const rng = createRng(hashString('market-pool-2026-top5-v2'));

  cachedBaseMarketPool = MARKET_DB.players.map((tuple, idx) => {
    const [nome, clubIdx, posicao, nacionalidade, bandeira, idade, overall, potencial, peCode] = tuple;
    const club = MARKET_DB.clubs[clubIdx];
    const [clubeOrigemSlug, clubeAtualNome, ligaOrigem, cor1, cor2] = club;
    const atributos = generateAttributesForPosition(posicao, overall, rng);
    const { valorMercado, salarioMensal, faseAtual } = recalculatePlayerValue(
      overall,
      idade,
      potencial,
      posicao,
      nome,
      ligaOrigem
    );
    const endYear = 2027 + rng.int(0, 3);

    return {
      id: `mkt_${idx + 1}`,
      nome,
      clubeId: null,
      clubeAtualNome,
      clubeOrigemSlug,
      ligaOrigem,
      clubeOrigemCor: cor1,
      clubeOrigemCorSecundaria: cor2,
      posicao,
      posicoesSecundarias: getRealSecondaryPositions(nome, posicao, clubeOrigemSlug),
      nacionalidade,
      bandeira,
      idade,
      overall,
      potencial,
      atributos,
      pe: decodeFoot(peCode),
      valorMercado,
      salarioMensal,
      faseAtual,
      fimContrato: `${endYear}-06`,
      condicaoFisica: rng.int(90, 100),
      moral: rng.int(72, 90),
      lesaoRodadas: 0,
      suspensoRodadas: 0,
      cartoesAmarelosAcumulados: 0,
      dadosAVerificar: false,
      stats: { jogos: 0, gols: 0, assistencias: 0, amarelos: 0, vermelhos: 0, notaMedia: 0, minutos: 0 },
      avatarSeed: hashString(`mkt_${nome}_${clubeAtualNome}`),
    };
  });

  return cachedBaseMarketPool;
}

export function generateMarketPool(): Player[] {
  // Shallow-clone players array & entries so career mutations never pollute the cached base catalog
  return buildBaseMarketPool().map((p) => ({
    ...p,
    atributos: { ...p.atributos },
    stats: { ...p.stats },
  }));
}
