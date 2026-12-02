import { Club, Player, PlayerAttributes, PlayerFormPhase, Position, PreferredFoot } from '../types/domain';
import { createRng, hashString } from '../engine/rng';
import { CLUBS_2026_SEEDS } from './clubs2026';
import { autoPickLineup } from '../engine/formations';
import { getDefaultSecondaryPositions, getRealSecondaryPositions } from './playerPositions';
import serieASquadsRaw from './generated/serieASquads2026.json';

// Tuple format from static 2026 dataset: [nome, pos, nacionalidade, bandeira, idade, overall, potencial, pe('D'|'E'|'A')]
type StaticPlayerTuple = [string, Position, string, string, number, number, number, 'D' | 'E' | 'A'];
const SERIE_A_SQUADS_2026 = serieASquadsRaw as unknown as Record<string, StaticPlayerTuple[]>;

const FIRST_NAMES = [
  'Lucas', 'Gabriel', 'Matheus', 'Pedro', 'Rafael', 'Bruno', 'Felipe', 'Gustavo',
  'Thiago', 'Leonardo', 'Vinícius', 'Caio', 'Diego', 'Danilo', 'Rodrigo', 'Eduardo',
  'Igor', 'Renan', 'Murilo', 'Kauã', 'Luan', 'Yago', 'Ruan', 'Breno', 'André',
  'João', 'Guilherme', 'Arthur', 'Heitor', 'Enzo', 'Vitor', 'Samuel', 'Davi', 'Nicolas',
];

const LAST_NAMES = [
  'Silva', 'Santos', 'Oliveira', 'Souza', 'Pereira', 'Costa', 'Rodrigues', 'Almeida',
  'Nascimento', 'Lima', 'Araújo', 'Fernandes', 'Carvalho', 'Gomes', 'Martins', 'Rocha',
  'Ribeiro', 'Alves', 'Monteiro', 'Mendes', 'Barros', 'Freitas', 'Barbosa', 'Pinto',
  'Moura', 'Cavalcanti', 'Dias', 'Castro', 'Campos', 'Cardoso', 'Teixeira', 'Nogueira',
];

const SQUAD_TEMPLATE: Position[] = [
  'GOL', 'GOL', 'GOL',
  'LD', 'LD',
  'ZAG', 'ZAG', 'ZAG', 'ZAG',
  'LE', 'LE',
  'VOL', 'VOL', 'VOL',
  'MC', 'MC', 'MC',
  'MEI', 'MEI',
  'PE', 'PE',
  'PD', 'PD',
  'ATA', 'ATA', 'ATA',
];

export function clampAttr(n: number): number {
  return Math.max(25, Math.min(99, Math.round(n)));
}

export function generateAttributesForPosition(
  pos: Position,
  overall: number,
  rng: ReturnType<typeof createRng>
): PlayerAttributes {
  const jitter = () => rng.int(-5, 5);
  if (pos === 'GOL') {
    return {
      ritmo: clampAttr(overall - 24 + jitter()),
      finalizacao: clampAttr(overall - 40 + jitter()),
      passe: clampAttr(overall - 14 + jitter()),
      drible: clampAttr(overall - 28 + jitter()),
      defesa: clampAttr(overall - 18 + jitter()),
      fisico: clampAttr(overall - 5 + jitter()),
      goleiro: clampAttr(overall + rng.int(-1, 2)),
    };
  }
  if (pos === 'ZAG') {
    return {
      ritmo: clampAttr(overall - 8 + jitter()),
      finalizacao: clampAttr(overall - 24 + jitter()),
      passe: clampAttr(overall - 8 + jitter()),
      drible: clampAttr(overall - 16 + jitter()),
      defesa: clampAttr(overall + rng.int(0, 4)),
      fisico: clampAttr(overall + rng.int(1, 5)),
      goleiro: clampAttr(15 + rng.int(0, 12)),
    };
  }
  if (pos === 'LD' || pos === 'LE') {
    return {
      ritmo: clampAttr(overall + rng.int(1, 6)),
      finalizacao: clampAttr(overall - 16 + jitter()),
      passe: clampAttr(overall - 2 + jitter()),
      drible: clampAttr(overall - 2 + jitter()),
      defesa: clampAttr(overall - 1 + jitter()),
      fisico: clampAttr(overall - 2 + jitter()),
      goleiro: clampAttr(14 + rng.int(0, 10)),
    };
  }
  if (pos === 'VOL') {
    return {
      ritmo: clampAttr(overall - 4 + jitter()),
      finalizacao: clampAttr(overall - 13 + jitter()),
      passe: clampAttr(overall + rng.int(-1, 3)),
      drible: clampAttr(overall - 5 + jitter()),
      defesa: clampAttr(overall + rng.int(0, 4)),
      fisico: clampAttr(overall + rng.int(1, 4)),
      goleiro: clampAttr(14 + rng.int(0, 10)),
    };
  }
  if (pos === 'MC') {
    return {
      ritmo: clampAttr(overall - 2 + jitter()),
      finalizacao: clampAttr(overall - 6 + jitter()),
      passe: clampAttr(overall + rng.int(1, 5)),
      drible: clampAttr(overall + rng.int(-1, 3)),
      defesa: clampAttr(overall - 4 + jitter()),
      fisico: clampAttr(overall - 2 + jitter()),
      goleiro: clampAttr(14 + rng.int(0, 10)),
    };
  }
  if (pos === 'MEI') {
    return {
      ritmo: clampAttr(overall - 1 + jitter()),
      finalizacao: clampAttr(overall - 1 + jitter()),
      passe: clampAttr(overall + rng.int(2, 5)),
      drible: clampAttr(overall + rng.int(2, 5)),
      defesa: clampAttr(overall - 22 + jitter()),
      fisico: clampAttr(overall - 9 + jitter()),
      goleiro: clampAttr(14 + rng.int(0, 10)),
    };
  }
  if (pos === 'PE' || pos === 'PD') {
    return {
      ritmo: clampAttr(overall + rng.int(3, 8)),
      finalizacao: clampAttr(overall - 2 + jitter()),
      passe: clampAttr(overall - 3 + jitter()),
      drible: clampAttr(overall + rng.int(2, 6)),
      defesa: clampAttr(overall - 26 + jitter()),
      fisico: clampAttr(overall - 8 + jitter()),
      goleiro: clampAttr(14 + rng.int(0, 10)),
    };
  }
  // ATA
  return {
    ritmo: clampAttr(overall + rng.int(-1, 5)),
    finalizacao: clampAttr(overall + rng.int(2, 6)),
    passe: clampAttr(overall - 7 + jitter()),
    drible: clampAttr(overall - 1 + jitter()),
    defesa: clampAttr(overall - 30 + jitter()),
    fisico: clampAttr(overall + rng.int(-2, 4)),
    goleiro: clampAttr(14 + rng.int(0, 10)),
  };
}

export function recalculatePlayerOverall(posicao: Position, a: PlayerAttributes): number {
  let score: number;
  if (posicao === 'GOL') {
    score = a.goleiro * 0.78 + a.fisico * 0.12 + a.passe * 0.10;
  } else if (posicao === 'ZAG') {
    score = a.defesa * 0.44 + a.fisico * 0.28 + a.passe * 0.14 + a.ritmo * 0.14;
  } else if (posicao === 'LD' || posicao === 'LE') {
    score = a.ritmo * 0.24 + a.defesa * 0.28 + a.passe * 0.22 + a.drible * 0.14 + a.fisico * 0.12;
  } else if (posicao === 'VOL') {
    score = a.defesa * 0.34 + a.fisico * 0.24 + a.passe * 0.24 + a.drible * 0.10 + a.ritmo * 0.08;
  } else if (posicao === 'MC') {
    score = a.passe * 0.34 + a.drible * 0.22 + a.fisico * 0.16 + a.defesa * 0.16 + a.finalizacao * 0.12;
  } else if (posicao === 'MEI') {
    score = a.passe * 0.32 + a.drible * 0.32 + a.finalizacao * 0.22 + a.ritmo * 0.14;
  } else if (posicao === 'PE' || posicao === 'PD') {
    score = a.ritmo * 0.30 + a.drible * 0.30 + a.finalizacao * 0.22 + a.passe * 0.18;
  } else {
    score = a.finalizacao * 0.42 + a.ritmo * 0.20 + a.drible * 0.18 + a.fisico * 0.14 + a.passe * 0.06;
  }
  return Math.max(45, Math.min(97, Math.round(score)));
}

const POSITION_VALUE_MULT: Record<Position, number> = {
  ATA: 1.15,
  PE: 1.13,
  PD: 1.13,
  MEI: 1.11,
  MC: 1.05,
  VOL: 1.00,
  LD: 0.96,
  LE: 0.96,
  ZAG: 0.94,
  GOL: 0.84,
};

// Real-life 2026 football form & hype multipliers inspired by EA FC 26 Career Mode market (balanced bounds)
const REAL_FORM_OVERRIDES: Record<string, { mult: number; fase: PlayerFormPhase }> = {
  'lamine yamal': { mult: 1.22, fase: 'Em Alta' },
  'estêvão': { mult: 1.20, fase: 'Promessa' },
  'estevao': { mult: 1.20, fase: 'Promessa' },
  'pedri': { mult: 1.16, fase: 'Em Alta' },
  'florian wirtz': { mult: 1.17, fase: 'Em Alta' },
  'jamal musiala': { mult: 1.16, fase: 'Em Alta' },
  'raphinha': { mult: 1.14, fase: 'Em Alta' },
  'ousmane dembélé': { mult: 1.14, fase: 'Em Alta' },
  'jude bellingham': { mult: 1.16, fase: 'Em Alta' },
  'kylian mbappé': { mult: 1.15, fase: 'Em Alta' },
  'erling haaland': { mult: 1.16, fase: 'Em Alta' },
  'vinícius júnior': { mult: 1.15, fase: 'Em Alta' },
  'cole palmer': { mult: 1.16, fase: 'Em Alta' },
  'bukayo saka': { mult: 1.14, fase: 'Em Alta' },
  'désiré doué': { mult: 1.18, fase: 'Promessa' },
  'pau cubarsí': { mult: 1.18, fase: 'Promessa' },
  'endrick': { mult: 1.16, fase: 'Promessa' },
  'vitor roque': { mult: 1.13, fase: 'Em Alta' },
  'kaio jorge': { mult: 1.12, fase: 'Em Alta' },
  'lucas paquetá': { mult: 1.10, fase: 'Em Alta' },
  'giorgian de arrascaeta': { mult: 1.10, fase: 'Em Alta' },
  'arrascaeta': { mult: 1.10, fase: 'Em Alta' },
  'pedro': { mult: 1.11, fase: 'Em Alta' },
  'samuel lino': { mult: 1.10, fase: 'Em Alta' },
  'yuri alberto': { mult: 1.11, fase: 'Em Alta' },
  'memphis depay': { mult: 1.03, fase: 'Experiente' },
  'neymar jr.': { mult: 0.88, fase: 'Experiente' },
  'neymar': { mult: 0.88, fase: 'Experiente' },
  'hulk': { mult: 0.84, fase: 'Experiente' },
  'gerson': { mult: 1.11, fase: 'Em Alta' },
  'luiz henrique': { mult: 1.12, fase: 'Em Alta' },
  'igor jesus': { mult: 1.11, fase: 'Em Alta' },
  'rodrigo garro': { mult: 1.11, fase: 'Em Alta' },
  'matheus pereira': { mult: 1.10, fase: 'Em Alta' },
  'alan patrick': { mult: 1.06, fase: 'Experiente' },
  'jhon arias': { mult: 1.10, fase: 'Em Alta' },
  'paulinho': { mult: 1.10, fase: 'Em Alta' },
  'flaco lópez': { mult: 1.09, fase: 'Em Alta' },
  'richard ríos': { mult: 1.11, fase: 'Em Alta' },
  'savinho': { mult: 1.14, fase: 'Promessa' },
  'joão pedro': { mult: 1.12, fase: 'Em Alta' },
  'matheus cunha': { mult: 1.12, fase: 'Em Alta' },
  'bruno guimarães': { mult: 1.11, fase: 'Em Alta' },
  'julián álvarez': { mult: 1.14, fase: 'Em Alta' },
  'lautaro martínez': { mult: 1.12, fase: 'Em Alta' },
  'alexis mac allister': { mult: 1.11, fase: 'Em Alta' },
  'federico valverde': { mult: 1.13, fase: 'Em Alta' },
  'franco mastantuono': { mult: 1.19, fase: 'Promessa' },
  'rayan': { mult: 1.16, fase: 'Promessa' },
  'gui negão': { mult: 1.14, fase: 'Promessa' },
  'breno bidon': { mult: 1.14, fase: 'Promessa' },
  'gabriel mec': { mult: 1.15, fase: 'Promessa' },
  'philippe coutinho': { mult: 0.88, fase: 'Experiente' },
  'lucas moura': { mult: 0.96, fase: 'Experiente' },
  'thiago silva': { mult: 0.80, fase: 'Experiente' },
  'danilo': { mult: 0.87, fase: 'Experiente' },
  'alex sandro': { mult: 0.88, fase: 'Experiente' },
  'everton ribeiro': { mult: 0.86, fase: 'Experiente' },
  'gabigol': { mult: 0.92, fase: 'Em Queda' },
};

function getLeaguePrestigeMult(ligaOrigem?: string): number {
  if (!ligaOrigem) return 1.0;
  if (ligaOrigem.includes('Premier League')) return 1.12;
  if (ligaOrigem.includes('LaLiga')) return 1.09;
  if (ligaOrigem.includes('Bundesliga') || ligaOrigem.includes('Serie A (ITA)')) return 1.06;
  if (ligaOrigem.includes('Ligue 1')) return 1.03;
  if (ligaOrigem.includes('Argentina') || ligaOrigem.includes('Uruguai') || ligaOrigem.includes('Paraguai')) return 0.95;
  return 1.0;
}

// Smooth year-by-year age curve (no harsh cliffs between adjacent ages like 27 vs 28)
function getSmoothAgeMod(idade: number): number {
  const table: Record<number, number> = {
    17: 1.35,
    18: 1.34,
    19: 1.32,
    20: 1.30,
    21: 1.27,
    22: 1.24,
    23: 1.21,
    24: 1.17,
    25: 1.13,
    26: 1.09,
    27: 1.04,
    28: 0.99,
    29: 0.92,
    30: 0.84,
    31: 0.75,
    32: 0.66,
    33: 0.57,
    34: 0.48,
    35: 0.40,
    36: 0.33,
  };
  if (idade <= 17) return 1.35;
  if (idade >= 37) return 0.27;
  return table[idade] ?? 1.0;
}

const POSITION_WAGE_MULT: Record<Position, number> = {
  ATA: 1.08,
  PE: 1.06,
  PD: 1.06,
  MEI: 1.05,
  MC: 1.00,
  VOL: 0.99,
  LD: 0.96,
  LE: 0.96,
  ZAG: 0.94,
  GOL: 0.89,
};

function getSmoothWageAgeMod(idade: number): number {
  if (idade <= 19) return 0.52;
  if (idade <= 21) return 0.66;
  if (idade <= 24) return 0.83;
  if (idade <= 27) return 0.97;
  if (idade <= 31) return 1.08;
  if (idade <= 33) return 1.00;
  return 0.86;
}

export function recalculatePlayerValue(
  overall: number,
  idade: number,
  potencial: number,
  posicao: Position = 'MC',
  nome = '',
  ligaOrigem?: string
): {
  valorMercado: number;
  salarioMensal: number;
  faseAtual: PlayerFormPhase;
} {
  // Balanced EA FC 26 Career Mode BRL valuation anchored to competition prizes & club budgets:
  // OVR 68-71 ~ R$ 6-15M | OVR 72-75 ~ R$ 13-30M | OVR 76-79 ~ R$ 28-58M
  // OVR 80-83 ~ R$ 58-120M | OVR 84-87 ~ R$ 125-245M | OVR 88-92 ~ R$ 250-500M
  const baseExp = Math.pow(Math.max(1, overall - 56), 3.82) * 385;
  const posMult = POSITION_VALUE_MULT[posicao] ?? 1.0;
  const leagueMult = getLeaguePrestigeMult(ligaOrigem);
  const ageMod = getSmoothAgeMod(idade);

  const potGap = Math.max(0, potencial - overall);
  const tierScale = 0.45 + Math.max(0, overall - 62) * 0.045;
  const potRate = idade <= 20 ? 520_000 : idade <= 23 ? 360_000 : idade <= 26 ? 160_000 : 0;
  const potBonus = potGap * potRate * tierScale;

  // Individual real-life 2026 form factor: distinct & non-repetitive, yet fair for comparable players
  const normalizedName = nome.trim().toLowerCase();
  const knownForm = REAL_FORM_OVERRIDES[normalizedName];
  const nameHash = hashString(`${normalizedName || 'player'}_${posicao}_${idade}_${potencial}`);
  // Controlled continuous spread between 0.94 and 1.07 (±6.5% max variance on comparable profiles)
  const hashUnit = (nameHash % 1000) / 999;
  let formMult = knownForm ? knownForm.mult : 0.94 + hashUnit * 0.13;
  let faseAtual: PlayerFormPhase = knownForm?.fase ?? 'Estável';

  if (!knownForm) {
    if (idade <= 21 && potGap >= 7) {
      faseAtual = 'Promessa';
      formMult = Math.max(formMult, 1.06);
    } else if (idade >= 33) {
      faseAtual = hashUnit < 0.35 ? 'Em Queda' : 'Experiente';
      formMult *= 0.96;
    } else if (formMult >= 1.035) {
      faseAtual = 'Em Alta';
    } else if (formMult <= 0.965) {
      faseAtual = 'Em Queda';
    } else {
      faseAtual = 'Estável';
    }
  }

  // Fine unique offset (R$ 50k steps) guarantees distinct values without repetitive duplicates
  const fineStep = ((nameHash % 19) - 9) * 50_000;
  const rawValue = (baseExp * posMult * leagueMult * ageMod + potBonus) * formMult + fineStep;
  const valorMercado = Math.round(rawValue / 50_000) * 50_000;
  const clampedValue = Math.max(400_000, Math.min(750_000_000, valorMercado));

  // Authentic Brazilian Série A & Top-5 Europe monthly salary in BRL:
  // Modest up to OVR 78 (~R$ 200k-650k), steeper for OVR 80-83 (R$ 750k-1.3M),
  // and heavy long-term commitment for OVR 84+ stars (R$ 1.8M-4.8M+/mês).
  const isEuro = !!ligaOrigem && (
    ligaOrigem.includes('Premier') ||
    ligaOrigem.includes('LaLiga') ||
    ligaOrigem.includes('Bundesliga') ||
    ligaOrigem.includes('ITA') ||
    ligaOrigem.includes('Ligue 1')
  );
  const salaryCurve = Math.pow(Math.max(1, overall - 57), 2.52) * (isEuro ? 265 : 215);
  const starPremium = overall >= 83 ? Math.pow(overall - 82, 1.85) * (isEuro ? 52_000 : 38_000) : 0;
  const wageAgeMod = getSmoothWageAgeMod(idade);
  const wagePosMod = POSITION_WAGE_MULT[posicao] ?? 1.0;
  const wageFormMod = 0.93 + (formMult - 0.90) * 0.25;
  const salarioMensal = Math.max(
    30_000,
    Math.round(((salaryCurve + starPremium) * wageAgeMod * wagePosMod * wageFormMod) / 5_000) * 5_000
  );

  return { valorMercado: clampedValue, salarioMensal, faseAtual };
}

export function getSecondaryPositions(pos: Position): Position[] {
  return getDefaultSecondaryPositions(pos);
}

function decodeFoot(code: 'D' | 'E' | 'A'): PreferredFoot {
  if (code === 'E') return 'Esquerdo';
  if (code === 'A') return 'Ambidestro';
  return 'Direito';
}

export function generateAllSquads(clubs: Club[]): { clubs: Club[]; players: Player[] } {
  const allPlayers: Player[] = [];
  const updatedClubs: Club[] = [];

  for (const club of clubs) {
    const seedInfo = CLUBS_2026_SEEDS.find((s) => s.id === club.id);
    const tierOvr = seedInfo?.tierOverall ?? 71;
    const rng = createRng(hashString(`squad-2026-h2-${club.id}`));
    const realSquad = SERIE_A_SQUADS_2026[club.id] ?? [];
    const clubPlayers: Player[] = [];

    if (realSquad.length > 0) {
      realSquad.forEach((tuple, idx) => {
        const [nome, posicao, nacionalidade, bandeira, idade, overall, potencial, peCode] = tuple;
        const atributos = generateAttributesForPosition(posicao, overall, rng);
        const { valorMercado, salarioMensal, faseAtual } = recalculatePlayerValue(
          overall,
          idade,
          potencial,
          posicao,
          nome,
          'Brasileirão Série A'
        );
        const endYear = 2026 + rng.int(1, 4);

        clubPlayers.push({
          id: `${club.id}_p_${idx + 1}`,
          nome,
          clubeId: club.id,
          clubeAtualNome: club.nomeCurto,
          clubeOrigemSlug: club.slug,
          ligaOrigem: 'Brasileirão Série A',
          clubeOrigemCor: club.corPrimaria,
          clubeOrigemCorSecundaria: club.corSecundaria,
          posicao,
          posicoesSecundarias: getRealSecondaryPositions(nome, posicao, club.id),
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
          fimContrato: `${endYear}-12`,
          condicaoFisica: rng.int(88, 100),
          moral: rng.int(70, 88),
          lesaoRodadas: 0,
          suspensoRodadas: 0,
          cartoesAmarelosAcumulados: 0,
          dadosAVerificar: false,
          stats: { jogos: 0, gols: 0, assistencias: 0, amarelos: 0, vermelhos: 0, notaMedia: 0, minutos: 0 },
          avatarSeed: hashString(`${club.id}_${nome}`),
        });
      });
    } else {
      // Fallback generator for newly promoted Série B clubs in Season 2+
      SQUAD_TEMPLATE.forEach((pos, idx) => {
        const isStarterDepth = idx < 15;
        const idade = rng.chance(0.32) ? rng.int(18, 22) : rng.int(23, 33);
        const ovrOffset = isStarterDepth ? rng.int(-3, 2) : rng.int(-8, -2);
        const overall = Math.max(60, Math.min(80, tierOvr + ovrOffset));
        const potencial = idade <= 22 ? Math.min(86, overall + rng.int(5, 11)) : Math.min(82, overall + rng.int(0, 2));
        const nome = `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
        const atributos = generateAttributesForPosition(pos, overall, rng);
        const { valorMercado, salarioMensal, faseAtual } = recalculatePlayerValue(
          overall,
          idade,
          potencial,
          pos,
          nome,
          'Brasileirão Série A'
        );
        const endYear = 2026 + rng.int(1, 3);

        clubPlayers.push({
          id: `${club.id}_gen_${idx + 1}`,
          nome,
          clubeId: club.id,
          clubeAtualNome: club.nomeCurto,
          clubeOrigemSlug: club.slug,
          ligaOrigem: 'Brasileirão Série A',
          clubeOrigemCor: club.corPrimaria,
          clubeOrigemCorSecundaria: club.corSecundaria,
          posicao: pos,
          posicoesSecundarias: getSecondaryPositions(pos),
          nacionalidade: 'Brasil',
          bandeira: '🇧🇷',
          idade,
          overall,
          potencial,
          atributos,
          pe: pos === 'LE' ? 'Esquerdo' : rng.chance(0.2) ? 'Esquerdo' : 'Direito',
          valorMercado,
          salarioMensal,
          faseAtual,
          fimContrato: `${endYear}-12`,
          condicaoFisica: rng.int(86, 100),
          moral: rng.int(65, 82),
          lesaoRodadas: 0,
          suspensoRodadas: 0,
          cartoesAmarelosAcumulados: 0,
          dadosAVerificar: true,
          stats: { jogos: 0, gols: 0, assistencias: 0, amarelos: 0, vermelhos: 0, notaMedia: 0, minutos: 0 },
          avatarSeed: hashString(`${club.id}_gen_${idx}_${nome}`),
        });
      });
    }

    const lineup = autoPickLineup(clubPlayers, club.tatica.formacao);
    updatedClubs.push({
      ...club,
      tatica: {
        ...club.tatica,
        titulares: lineup.titulares,
        banco: lineup.banco,
      },
    });
    allPlayers.push(...clubPlayers);
  }

  return { clubs: updatedClubs, players: allPlayers };
}
