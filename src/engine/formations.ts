import { FormationName, GameModel, Player, Position, PositionGroup } from '../types/domain';

export interface FormationSlot {
  index: number;
  label: string;
  position: Position;
  group: PositionGroup;
  // Coordinates for Home team attacking left -> right (x: 0..100, y: 0..100)
  // Also used in vertical 2D tactical board (x = horizontal 0..100, y = vertical 0..100 where GK is bottom)
  boardX: number; // 0..100 left-to-right on tactical board
  boardY: number; // 0..100 top (attack) to bottom (GK)
  pitchX: number; // 0..100 left (home GK) to right (away goal)
  pitchY: number; // 0..100 top to bottom
}

export interface FormationDefinition {
  name: FormationName;
  descricao: string;
  defBias: number;
  midBias: number;
  attBias: number;
  slots: FormationSlot[];
}

function makeSlot(
  index: number,
  label: string,
  position: Position,
  group: PositionGroup,
  boardX: number,
  boardY: number
): FormationSlot {
  // Map vertical board (GK at boardY ~ 90, ST at boardY ~ 15) to horizontal match pitch (home GK at pitchX ~ 6, ST at pitchX ~ 76)
  const pitchX = Math.round(6 + ((92 - boardY) / 80) * 68);
  const pitchY = Math.round(boardX);
  return { index, label, position, group, boardX, boardY, pitchX, pitchY };
}

export const FORMATIONS: Record<FormationName, FormationDefinition> = {
  '4-3-3': {
    name: '4-3-3',
    descricao: 'Equilíbrio com pontas abertos e amplitude ofensiva',
    defBias: 1.0,
    midBias: 1.0,
    attBias: 1.06,
    slots: [
      makeSlot(0, 'GOL', 'GOL', 'GOL', 50, 86),
      makeSlot(1, 'LE', 'LE', 'DEF', 14, 72),
      makeSlot(2, 'ZAG', 'ZAG', 'DEF', 37, 75),
      makeSlot(3, 'ZAG', 'ZAG', 'DEF', 63, 75),
      makeSlot(4, 'LD', 'LD', 'DEF', 86, 72),
      makeSlot(5, 'VOL', 'VOL', 'MEI', 50, 56),
      makeSlot(6, 'MC', 'MC', 'MEI', 28, 46),
      makeSlot(7, 'MC', 'MC', 'MEI', 72, 46),
      makeSlot(8, 'PE', 'PE', 'ATA', 18, 22),
      makeSlot(9, 'ATA', 'ATA', 'ATA', 50, 15),
      makeSlot(10, 'PD', 'PD', 'ATA', 82, 22),
    ],
  },
  '4-4-2': {
    name: '4-4-2',
    descricao: 'Duas linhas de quatro compactas com dupla de ataque',
    defBias: 1.03,
    midBias: 1.02,
    attBias: 1.02,
    slots: [
      makeSlot(0, 'GOL', 'GOL', 'GOL', 50, 86),
      makeSlot(1, 'LE', 'LE', 'DEF', 14, 73),
      makeSlot(2, 'ZAG', 'ZAG', 'DEF', 37, 75),
      makeSlot(3, 'ZAG', 'ZAG', 'DEF', 63, 75),
      makeSlot(4, 'LD', 'LD', 'DEF', 86, 73),
      makeSlot(5, 'PE', 'PE', 'MEI', 15, 48),
      makeSlot(6, 'VOL', 'VOL', 'MEI', 38, 52),
      makeSlot(7, 'MC', 'MC', 'MEI', 62, 52),
      makeSlot(8, 'PD', 'PD', 'MEI', 85, 48),
      makeSlot(9, 'ATA', 'ATA', 'ATA', 36, 18),
      makeSlot(10, 'ATA', 'ATA', 'ATA', 64, 18),
    ],
  },
  '4-2-3-1': {
    name: '4-2-3-1',
    descricao: 'Meio-campo dominante com meia armador atrás do centroavante',
    defBias: 1.02,
    midBias: 1.08,
    attBias: 0.99,
    slots: [
      makeSlot(0, 'GOL', 'GOL', 'GOL', 50, 86),
      makeSlot(1, 'LE', 'LE', 'DEF', 14, 73),
      makeSlot(2, 'ZAG', 'ZAG', 'DEF', 37, 75),
      makeSlot(3, 'ZAG', 'ZAG', 'DEF', 63, 75),
      makeSlot(4, 'LD', 'LD', 'DEF', 86, 73),
      makeSlot(5, 'VOL', 'VOL', 'MEI', 36, 56),
      makeSlot(6, 'VOL', 'VOL', 'MEI', 64, 56),
      makeSlot(7, 'PE', 'PE', 'MEI', 18, 35),
      makeSlot(8, 'MEI', 'MEI', 'MEI', 50, 35),
      makeSlot(9, 'PD', 'PD', 'MEI', 82, 35),
      makeSlot(10, 'ATA', 'ATA', 'ATA', 50, 15),
    ],
  },
  '3-5-2': {
    name: '3-5-2',
    descricao: 'Três zagueiros sólidos e superioridade numérica no meio',
    defBias: 1.04,
    midBias: 1.07,
    attBias: 1.0,
    slots: [
      makeSlot(0, 'GOL', 'GOL', 'GOL', 50, 86),
      makeSlot(1, 'ZAG', 'ZAG', 'DEF', 24, 75),
      makeSlot(2, 'ZAG', 'ZAG', 'DEF', 50, 77),
      makeSlot(3, 'ZAG', 'ZAG', 'DEF', 76, 75),
      makeSlot(4, 'LE', 'LE', 'MEI', 12, 50),
      makeSlot(5, 'VOL', 'VOL', 'MEI', 36, 55),
      makeSlot(6, 'MC', 'MC', 'MEI', 64, 55),
      makeSlot(7, 'MEI', 'MEI', 'MEI', 50, 38),
      makeSlot(8, 'LD', 'LD', 'MEI', 88, 50),
      makeSlot(9, 'ATA', 'ATA', 'ATA', 36, 17),
      makeSlot(10, 'ATA', 'ATA', 'ATA', 64, 17),
    ],
  },
  '5-3-2': {
    name: '5-3-2',
    descricao: 'Linha de cinco defensores ideal para proteção e contra-golpes',
    defBias: 1.12,
    midBias: 0.97,
    attBias: 0.95,
    slots: [
      makeSlot(0, 'GOL', 'GOL', 'GOL', 50, 86),
      makeSlot(1, 'LE', 'LE', 'DEF', 11, 68),
      makeSlot(2, 'ZAG', 'ZAG', 'DEF', 30, 76),
      makeSlot(3, 'ZAG', 'ZAG', 'DEF', 50, 78),
      makeSlot(4, 'ZAG', 'ZAG', 'DEF', 70, 76),
      makeSlot(5, 'LD', 'LD', 'DEF', 89, 68),
      makeSlot(6, 'VOL', 'VOL', 'MEI', 50, 54),
      makeSlot(7, 'MC', 'MC', 'MEI', 28, 46),
      makeSlot(8, 'MC', 'MC', 'MEI', 72, 46),
      makeSlot(9, 'ATA', 'ATA', 'ATA', 36, 18),
      makeSlot(10, 'ATA', 'ATA', 'ATA', 64, 18),
    ],
  },
  '4-1-4-1': {
    name: '4-1-4-1',
    descricao: 'Volante fixo protegendo a zaga e bloco médio compacto',
    defBias: 1.07,
    midBias: 1.05,
    attBias: 0.93,
    slots: [
      makeSlot(0, 'GOL', 'GOL', 'GOL', 50, 86),
      makeSlot(1, 'LE', 'LE', 'DEF', 14, 73),
      makeSlot(2, 'ZAG', 'ZAG', 'DEF', 37, 75),
      makeSlot(3, 'ZAG', 'ZAG', 'DEF', 63, 75),
      makeSlot(4, 'LD', 'LD', 'DEF', 86, 73),
      makeSlot(5, 'VOL', 'VOL', 'MEI', 50, 60),
      makeSlot(6, 'PE', 'PE', 'MEI', 15, 42),
      makeSlot(7, 'MC', 'MC', 'MEI', 38, 44),
      makeSlot(8, 'MC', 'MC', 'MEI', 62, 44),
      makeSlot(9, 'PD', 'PD', 'MEI', 85, 42),
      makeSlot(10, 'ATA', 'ATA', 'ATA', 50, 16),
    ],
  },
  '3-4-3': {
    name: '3-4-3',
    descricao: 'Pressão alta e ataque agressivo com três homens de frente',
    defBias: 0.93,
    midBias: 1.03,
    attBias: 1.11,
    slots: [
      makeSlot(0, 'GOL', 'GOL', 'GOL', 50, 86),
      makeSlot(1, 'ZAG', 'ZAG', 'DEF', 24, 75),
      makeSlot(2, 'ZAG', 'ZAG', 'DEF', 50, 77),
      makeSlot(3, 'ZAG', 'ZAG', 'DEF', 76, 75),
      makeSlot(4, 'LE', 'LE', 'MEI', 14, 48),
      makeSlot(5, 'VOL', 'VOL', 'MEI', 38, 52),
      makeSlot(6, 'MC', 'MC', 'MEI', 62, 52),
      makeSlot(7, 'LD', 'LD', 'MEI', 86, 48),
      makeSlot(8, 'PE', 'PE', 'ATA', 18, 22),
      makeSlot(9, 'ATA', 'ATA', 'ATA', 50, 15),
      makeSlot(10, 'PD', 'PD', 'ATA', 82, 22),
    ],
  },
};

export const FORMATION_LIST: FormationName[] = [
  '4-3-3',
  '4-4-2',
  '4-2-3-1',
  '3-5-2',
  '5-3-2',
  '4-1-4-1',
  '3-4-3',
];

export const GAME_MODEL_LIST: GameModel[] = [
  'Contra-ataque',
  'Bola longa',
  'Jogada pelas pontas',
  'Chute de fora',
  'Equilibrado',
  'Posse de bola',
];

export const LIVE_POSTURE_LIST: import('../types/domain').LivePosture[] = [
  'Atacar',
  'Equilibrado',
  'Defender',
  'Pressão',
];

export const GAME_MODEL_INFO: Record<
  GameModel,
  {
    titulo: string;
    resumo: string;
    attMod: number;
    midMod: number;
    defMod: number;
    tempoMod: number;
    fatigueCost: number;
    crossBias: number;
    longShotBias: number;
    directBias: number;
  }
> = {
  'Contra-ataque': {
    titulo: 'Contra-ataque',
    resumo: 'Velocidade na frente e defesa firme. Rende mais contra quem se lança ao ataque.',
    attMod: 1.05,
    midMod: 0.96,
    defMod: 1.06,
    tempoMod: 0.98,
    fatigueCost: 1.04,
    crossBias: 0.28,
    longShotBias: 0.14,
    directBias: 0.52,
  },
  'Bola longa': {
    titulo: 'Bola longa',
    resumo: 'Ligações diretas para atacantes físicos e disputa intensa pela segunda bola.',
    attMod: 1.04,
    midMod: 0.94,
    defMod: 1.05,
    tempoMod: 1.02,
    fatigueCost: 1.02,
    crossBias: 0.34,
    longShotBias: 0.16,
    directBias: 0.72,
  },
  'Jogada pelas pontas': {
    titulo: 'Jogada pelas pontas',
    resumo: 'Amplitude máxima com pontas velozes e laterais buscando cruzamentos na área.',
    attMod: 1.08,
    midMod: 1.0,
    defMod: 0.96,
    tempoMod: 1.07,
    fatigueCost: 1.11,
    crossBias: 0.66,
    longShotBias: 0.12,
    directBias: 0.34,
  },
  'Chute de fora': {
    titulo: 'Chute de fora',
    resumo: 'Circulação na entrada da área abrindo espaço para finalizações de média distância.',
    attMod: 1.05,
    midMod: 1.04,
    defMod: 0.99,
    tempoMod: 1.06,
    fatigueCost: 1.03,
    crossBias: 0.22,
    longShotBias: 0.56,
    directBias: 0.28,
  },
  Equilibrado: {
    titulo: 'Equilibrado',
    resumo: 'Transições controladas mantendo compactação sólida entre todos os setores.',
    attMod: 1.01,
    midMod: 1.03,
    defMod: 1.01,
    tempoMod: 1.0,
    fatigueCost: 1.0,
    crossBias: 0.32,
    longShotBias: 0.2,
    directBias: 0.32,
  },
  'Posse de bola': {
    titulo: 'Posse de bola',
    resumo: 'Controle paciente com passes curtos, triangulações e domínio territorial.',
    attMod: 1.03,
    midMod: 1.1,
    defMod: 0.97,
    tempoMod: 1.03,
    fatigueCost: 1.06,
    crossBias: 0.26,
    longShotBias: 0.22,
    directBias: 0.15,
  },
};

export const LIVE_POSTURE_INFO: Record<
  import('../types/domain').LivePosture,
  {
    titulo: string;
    resumo: string;
    attMod: number;
    midMod: number;
    defMod: number;
    tempoMod: number;
    fatigueCost: number;
    lineShiftX: number;
  }
> = {
  Atacar: {
    titulo: 'Atacar',
    resumo: 'Sobe as linhas e busca o gol com mais homens na área.',
    attMod: 1.1,
    midMod: 1.02,
    defMod: 0.91,
    tempoMod: 1.13,
    fatigueCost: 1.14,
    lineShiftX: 8,
  },
  Equilibrado: {
    titulo: 'Equilibrado',
    resumo: 'Mantém a altura do bloco conforme a leitura da partida.',
    attMod: 1.0,
    midMod: 1.0,
    defMod: 1.0,
    tempoMod: 1.0,
    fatigueCost: 1.0,
    lineShiftX: 0,
  },
  Defender: {
    titulo: 'Defender',
    resumo: 'Fecha a entrada da área e protege o resultado com bloco baixo.',
    attMod: 0.87,
    midMod: 0.95,
    defMod: 1.14,
    tempoMod: 0.86,
    fatigueCost: 0.92,
    lineShiftX: -9,
  },
  Pressão: {
    titulo: 'Pressão',
    resumo: 'Marcação pressão total na saída adversária com alto desgaste físico.',
    attMod: 1.08,
    midMod: 1.08,
    defMod: 0.94,
    tempoMod: 1.16,
    fatigueCost: 1.28,
    lineShiftX: 10,
  },
};

export function getSafeGameModelInfo(model: string | undefined) {
  if (model && model in GAME_MODEL_INFO) {
    return GAME_MODEL_INFO[model as GameModel];
  }
  if (model === 'Ofensivo') return GAME_MODEL_INFO['Posse de bola'];
  if (model === 'Retranca') return GAME_MODEL_INFO['Contra-ataque'];
  return GAME_MODEL_INFO.Equilibrado;
}

export function getSafePostureInfo(posture: string | undefined) {
  if (posture && posture in LIVE_POSTURE_INFO) {
    return LIVE_POSTURE_INFO[posture as import('../types/domain').LivePosture];
  }
  return LIVE_POSTURE_INFO.Equilibrado;
}

/**
 * Computes how well the starting XI fits the selected game style (0-99),
 * anchored directly to the team's overall rating (so an 82 OVR squad sits around ~78-85,
 * a 72 OVR squad around ~68-75, etc.) adjusted by positional fit, style-attribute profile,
 * and formation synergy.
 */
export function computeTacticalFit(
  starters: Player[],
  formation: FormationName,
  model: GameModel
): { score: number; label: string } {
  if (starters.length === 0) return { score: 65, label: 'Regular' };
  const slots = FORMATIONS[formation].slots;

  let effOvrSum = 0;
  let baseOvrSum = 0;
  let styleAttrSum = 0;

  starters.forEach((p, idx) => {
    const slot = slots[idx] ?? slots[slots.length - 1];
    const eff = getEffectiveOverallInSlot(p, slot.position);
    effOvrSum += eff.effective;
    baseOvrSum += p.overall;

    // For goalkeepers, anchor style attribute cleanly to their overall so GK doesn't distort outfield style fit
    if (p.posicao === 'GOL') {
      styleAttrSum += p.overall;
      return;
    }

    if (model === 'Contra-ataque') {
      styleAttrSum += p.atributos.ritmo * 0.44 + p.atributos.defesa * 0.30 + p.atributos.finalizacao * 0.26;
    } else if (model === 'Bola longa') {
      styleAttrSum += p.atributos.fisico * 0.44 + p.atributos.passe * 0.30 + p.atributos.finalizacao * 0.26;
    } else if (model === 'Jogada pelas pontas') {
      styleAttrSum += p.atributos.ritmo * 0.42 + p.atributos.drible * 0.35 + p.atributos.passe * 0.23;
    } else if (model === 'Chute de fora') {
      styleAttrSum += p.atributos.finalizacao * 0.45 + p.atributos.passe * 0.30 + p.atributos.drible * 0.25;
    } else if (model === 'Posse de bola') {
      styleAttrSum += p.atributos.passe * 0.48 + p.atributos.drible * 0.34 + p.atributos.fisico * 0.18;
    } else {
      styleAttrSum += (p.atributos.passe + p.atributos.ritmo + p.atributos.defesa + p.atributos.fisico) * 0.25;
    }
  });

  const avgEffOvr = effOvrSum / starters.length;
  const avgBaseOvr = baseOvrSum / starters.length;
  const avgStyleAttr = styleAttrSum / starters.length;

  // Relative style affinity (-5 to +4) around the team's own overall tier
  const styleDelta = Math.max(-5, Math.min(4, (avgStyleAttr - (avgBaseOvr - 4)) * 0.35));

  // Formation-style synergy (-2 to +3)
  let formSynergy = 0;
  if (model === 'Jogada pelas pontas') {
    formSynergy = formation === '4-3-3' || formation === '3-4-3' ? 3 : formation === '4-2-3-1' ? 2 : -2;
  } else if (model === 'Posse de bola') {
    formSynergy = formation === '4-2-3-1' || formation === '4-3-3' ? 3 : formation === '3-5-2' ? 2 : -1;
  } else if (model === 'Contra-ataque') {
    formSynergy = formation === '4-4-2' || formation === '5-3-2' || formation === '4-1-4-1' ? 3 : -1;
  } else if (model === 'Bola longa') {
    formSynergy = formation === '4-4-2' || formation === '5-3-2' || formation === '3-5-2' ? 3 : -2;
  } else if (model === 'Chute de fora') {
    formSynergy = formation === '4-2-3-1' || formation === '4-1-4-1' || formation === '4-3-3' ? 2 : 0;
  } else {
    formSynergy = 1;
  }

  // Anchored to team's overall tier: e.g., 82 OVR squad -> ~77-85, 73 OVR squad -> ~68-76
  const score = Math.max(40, Math.min(99, Math.round(avgEffOvr + styleDelta + formSynergy)));
  const label = score >= 82 ? 'Excelente' : score >= 74 ? 'Bom' : score >= 66 ? 'Regular' : 'Baixo';
  return { score, label };
}

// Rock-paper-scissors style tactical matchup bonus (-3 to +3 effective strength)
export function getTacticalMatchupBonus(own: GameModel, rival: GameModel): number {
  if (own === 'Contra-ataque' && (rival === 'Posse de bola' || rival === 'Jogada pelas pontas')) return 2.8;
  if (own === 'Posse de bola' && (rival === 'Bola longa' || rival === 'Equilibrado')) return 2.2;
  if (own === 'Jogada pelas pontas' && (rival === 'Chute de fora' || rival === 'Equilibrado')) return 2.2;
  if (own === 'Bola longa' && rival === 'Contra-ataque') return 2.4;
  if (own === 'Chute de fora' && (rival === 'Contra-ataque' || rival === 'Bola longa')) return 2.1;
  if (own === 'Equilibrado' && rival === 'Chute de fora') return 1.5;
  if (own === 'Posse de bola' && rival === 'Contra-ataque') return -2.2;
  if (own === 'Bola longa' && rival === 'Posse de bola') return -1.8;
  return 0;
}

export function getPositionGroup(pos: Position): PositionGroup {
  if (pos === 'GOL') return 'GOL';
  if (pos === 'ZAG' || pos === 'LD' || pos === 'LE') return 'DEF';
  if (pos === 'VOL' || pos === 'MC' || pos === 'MEI') return 'MEI';
  return 'ATA';
}

export type SlotEvaluatablePlayer = {
  overall: number;
  posicao: Position | string;
  posicoesSecundarias?: Position[];
};

export function getEffectiveOverallInSlot(player: SlotEvaluatablePlayer, targetPos: Position): {
  effective: number;
  fit: 'ideal' | 'adaptado' | 'fora';
  penalty: number;
} {
  const playerPos = player.posicao as Position;
  if (playerPos === targetPos) {
    return { effective: player.overall, fit: 'ideal', penalty: 0 };
  }
  if ((player.posicoesSecundarias ?? []).includes(targetPos)) {
    const pen = 3;
    return { effective: Math.max(40, player.overall - pen), fit: 'adaptado', penalty: pen };
  }
  // Goalkeeper out of position or outfield in goal is severe
  if (playerPos === 'GOL' || targetPos === 'GOL') {
    const pen = 34;
    return { effective: Math.max(30, player.overall - pen), fit: 'fora', penalty: pen };
  }
  const sameGroup = getPositionGroup(playerPos) === getPositionGroup(targetPos);
  if (sameGroup) {
    const pen = 6;
    return { effective: Math.max(40, player.overall - pen), fit: 'adaptado', penalty: pen };
  }
  // Wingers playing wide mid or vice versa
  const wingerCompat =
    (playerPos === 'PE' && (targetPos === 'LE' || targetPos === 'MEI' || targetPos === 'PD')) ||
    (playerPos === 'PD' && (targetPos === 'LD' || targetPos === 'MEI' || targetPos === 'PE')) ||
    (playerPos === 'MEI' && (targetPos === 'ATA' || targetPos === 'PE' || targetPos === 'PD')) ||
    (playerPos === 'VOL' && targetPos === 'ZAG');
  if (wingerCompat) {
    const pen = 8;
    return { effective: Math.max(40, player.overall - pen), fit: 'adaptado', penalty: pen };
  }
  const pen = 15;
  return { effective: Math.max(35, player.overall - pen), fit: 'fora', penalty: pen };
}

/**
 * Computes the exact float average effective overall of a starting XI mapped slot-by-slot
 * against the chosen tactical formation (accounting for out-of-position penalties).
 */
export function computeLineupEffectiveOverallFloat(
  starters: SlotEvaluatablePlayer[],
  formation: FormationName
): number {
  if (starters.length === 0) return 70;
  const slots = (FORMATIONS[formation] ?? FORMATIONS['4-3-3']).slots;
  let total = 0;
  for (let i = 0; i < starters.length; i++) {
    const slot = slots[i] ?? slots[slots.length - 1];
    total += getEffectiveOverallInSlot(starters[i], slot.position).effective;
  }
  return total / starters.length;
}

/**
 * Computes the rounded effective overall of a starting XI mapped slot-by-slot
 * against the chosen tactical formation. Matches the exact average of individual
 * effective OVRs shown on the 2D tactical lineup.
 */
export function computeLineupEffectiveOverall(
  starters: SlotEvaluatablePlayer[],
  formation: FormationName
): number {
  return Math.round(computeLineupEffectiveOverallFloat(starters, formation));
}

export function autoPickLineup(
  squad: Player[],
  formation: FormationName
): { titulares: string[]; banco: string[] } {
  const slots = FORMATIONS[formation].slots;
  const available = squad.filter((p) => p.lesaoRodadas === 0 && p.suspensoRodadas === 0);
  const pool = available.length >= 11 ? [...available] : [...squad];

  const assigned: Array<string | null> = Array(slots.length).fill(null);
  const used = new Set<string>();

  const scorePlayerForSlot = (p: Player, targetPos: Position) => {
    const { effective } = getEffectiveOverallInSlot(p, targetPos);
    const conditionFactor = (p.condicaoFisica - 60) * 0.14;
    const availPenalty = p.lesaoRodadas > 0 || p.suspensoRodadas > 0 ? -40 : 0;
    return effective + conditionFactor + availPenalty;
  };

  // Pass 1: Assign natural-position specialists first so strikers stay at ATA and CAMs at MEI
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    let bestPlayer: Player | null = null;
    let bestScore = -999;

    for (const p of pool) {
      if (used.has(p.id) || p.posicao !== slot.position) continue;
      const score = scorePlayerForSlot(p, slot.position);
      if (score > bestScore) {
        bestScore = score;
        bestPlayer = p;
      }
    }

    if (bestPlayer) {
      assigned[i] = bestPlayer.id;
      used.add(bestPlayer.id);
    }
  }

  // Pass 2: Fill any remaining slots with best adapted / highest effective OVR
  for (let i = 0; i < slots.length; i++) {
    if (assigned[i]) continue;
    const slot = slots[i];
    let bestPlayer: Player | null = null;
    let bestScore = -999;

    for (const p of pool) {
      if (used.has(p.id)) continue;
      const score = scorePlayerForSlot(p, slot.position);
      if (score > bestScore) {
        bestScore = score;
        bestPlayer = p;
      }
    }

    if (bestPlayer) {
      assigned[i] = bestPlayer.id;
      used.add(bestPlayer.id);
    }
  }

  const chosenIds = assigned.filter((id): id is string => id !== null);

  const bench = squad
    .filter((p) => !used.has(p.id))
    .sort((a, b) => {
      const aAvail = a.lesaoRodadas === 0 && a.suspensoRodadas === 0 ? 1 : 0;
      const bAvail = b.lesaoRodadas === 0 && b.suspensoRodadas === 0 ? 1 : 0;
      if (aAvail !== bAvail) return bAvail - aAvail;
      return b.overall - a.overall;
    })
    .slice(0, 12)
    .map((p) => p.id);

  return { titulares: chosenIds, banco: bench };
}
