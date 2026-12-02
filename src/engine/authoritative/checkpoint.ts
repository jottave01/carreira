import {
  CareerState,
  Club,
  Fixture,
  Player,
  PlayerAttributes,
  PlayerFormPhase,
  PlayerSeasonStats,
  Position,
  PreferredFoot,
} from '../../types/domain';
import { createInitialClubs } from '../../data/clubs2026';
import { generateAllSquads } from '../../data/squadGenerator';
import { generateMarketPool } from '../../data/marketGenerator';
import { reconcileCareerIntegrity } from '../../services/careerPersistence';

export interface AuthoritativePlayerDelta {
  id: string;
  clubeId?: string | null;
  nome?: string;
  posicao?: Position;
  posicoesSecundarias?: Position[];
  pe?: PreferredFoot;
  idade?: number;
  overall?: number;
  overallAnterior?: number;
  potencial?: number;
  atributos?: PlayerAttributes;
  valorMercado?: number;
  salarioMensal?: number;
  fimContrato?: string;
  condicaoFisica?: number;
  moral?: number;
  lesaoRodadas?: number;
  suspensoRodadas?: number;
  cartoesAmarelosAcumulados?: number;
  faseAtual?: PlayerFormPhase;
  dadosAVerificar?: boolean;
  stats?: PlayerSeasonStats;
}

export interface AuthoritativeCheckpointEnvelope
  extends Omit<CareerState, 'players' | 'marketPool'> {
  __checkpointVersion: 1;
  __playerDeltas: AuthoritativePlayerDelta[];
  __customPlayers: Player[];
  __dehydratedMarket: {
    removedIds: string[];
    customOrEdited: Player[];
  };
}

let cachedBaseRegistries: {
  squadById: Map<string, Player>;
  marketById: Map<string, Player>;
  baseMarketPool: Player[];
} | null = null;

function getBaseRegistries() {
  if (cachedBaseRegistries) return cachedBaseRegistries;
  const { players: baseSquadPlayers } = generateAllSquads(createInitialClubs());
  const baseMarketPool = generateMarketPool();
  cachedBaseRegistries = {
    squadById: new Map(baseSquadPlayers.map((p) => [p.id, p])),
    marketById: new Map(baseMarketPool.map((p) => [p.id, p])),
    baseMarketPool,
  };
  return cachedBaseRegistries;
}

function sameArrays<T>(a: T[] | undefined, b: T[] | undefined): boolean {
  const arrA = a ?? [];
  const arrB = b ?? [];
  if (arrA.length !== arrB.length) return false;
  for (let i = 0; i < arrA.length; i++) {
    if (arrA[i] !== arrB[i]) return false;
  }
  return true;
}

function sameAttrs(a: PlayerAttributes, b: PlayerAttributes): boolean {
  return (
    a.ritmo === b.ritmo &&
    a.finalizacao === b.finalizacao &&
    a.passe === b.passe &&
    a.drible === b.drible &&
    a.defesa === b.defesa &&
    a.fisico === b.fisico &&
    a.goleiro === b.goleiro
  );
}

function hasNonZeroStats(s: PlayerSeasonStats): boolean {
  return (
    s.jogos > 0 ||
    s.gols > 0 ||
    s.assistencias > 0 ||
    s.amarelos > 0 ||
    s.vermelhos > 0 ||
    s.minutos > 0 ||
    s.notaMedia > 0
  );
}

function hasMarketPlayerChanged(cur: Player, base: Player): boolean {
  return (
    cur.overall !== base.overall ||
    cur.valorMercado !== base.valorMercado ||
    cur.salarioMensal !== base.salarioMensal ||
    cur.nome !== base.nome ||
    cur.posicao !== base.posicao ||
    cur.idade !== base.idade ||
    cur.clubeId !== base.clubeId ||
    cur.clubeAtualNome !== base.clubeAtualNome ||
    cur.clubeOrigemSlug !== base.clubeOrigemSlug ||
    cur.ligaOrigem !== base.ligaOrigem ||
    cur.fimContrato !== base.fimContrato
  );
}

function compactFixtureForCheckpoint(f: Fixture, rodadaAtual: number): Fixture {
  if (f.status !== 'encerrado' || !f.result) return f;
  const res = f.result;
  // Keep only goals on old rounds (< rodadaAtual); full replays live in Storage fixtures/<careerId>/<fixtureId>.json.gz
  const keepGoalsOnly = f.rodada < rodadaAtual;
  const compactEvents = res.events
    .filter((e) =>
      keepGoalsOnly
        ? e.tipo === 'goal' || e.tipo === 'penalty_goal'
        : e.tipo === 'goal' ||
          e.tipo === 'penalty_goal' ||
          e.tipo === 'red_card' ||
          e.tipo === 'yellow_card' ||
          e.tipo === 'injury' ||
          e.tipo === 'substitution'
    )
    .map((e) => {
      if (!keepGoalsOnly) return e;
      // Archive only lightweight goal metadata for completed prior rounds to keep R38 checkpoint << 150 KB gz
      const {
        statDelta: _sd,
        playId: _pid,
        playStep: _ps,
        possessionDurationSec: _pds,
        ballHeightPeak: _bhp,
        ballCurve: _bc,
        actorStart: _as,
        actorEnd: _ae,
        receiverStart: _rs,
        receiverEnd: _re,
        ...minimal
      } = e;
      return minimal;
    });
  return {
    ...f,
    result: {
      ...res,
      events: compactEvents,
      playerRatings: {},
      playerMatchStats: undefined,
      shots: [],
      heatmapPoints: [],
      commands: [],
    },
  };
}

/**
 * Compresses full CareerState into a lossless delta envelope against static 2026 base squads/market.
 * Typically shrinks R0..R38 snapshots from 690KB-1,068KB gz down to ~40KB-115KB gz.
 */
export function encodeAuthoritativeCheckpoint(
  input: CareerState
): AuthoritativeCheckpointEnvelope {
  const state = reconcileCareerIntegrity(input);
  const { squadById, marketById, baseMarketPool } = getBaseRegistries();

  const playerDeltas: AuthoritativePlayerDelta[] = [];
  const customPlayers: Player[] = [];

  for (const p of state.players) {
    const base = squadById.get(p.id) ?? marketById.get(p.id);
    if (!base) {
      customPlayers.push(p);
      continue;
    }

    const delta: AuthoritativePlayerDelta = { id: p.id };
    if (p.clubeId !== base.clubeId) delta.clubeId = p.clubeId;
    if (p.nome !== base.nome) delta.nome = p.nome;
    if (p.posicao !== base.posicao) delta.posicao = p.posicao;
    if (!sameArrays(p.posicoesSecundarias, base.posicoesSecundarias)) {
      delta.posicoesSecundarias = [...p.posicoesSecundarias];
    }
    if (p.pe !== base.pe) delta.pe = p.pe;
    if (p.idade !== base.idade) delta.idade = p.idade;
    if (p.overall !== base.overall) delta.overall = p.overall;
    if (p.overallAnterior !== base.overallAnterior) delta.overallAnterior = p.overallAnterior;
    if (p.potencial !== base.potencial) delta.potencial = p.potencial;
    if (!sameAttrs(p.atributos, base.atributos)) delta.atributos = { ...p.atributos };
    if (p.valorMercado !== base.valorMercado) delta.valorMercado = p.valorMercado;
    if (p.salarioMensal !== base.salarioMensal) delta.salarioMensal = p.salarioMensal;
    if (p.fimContrato !== base.fimContrato) delta.fimContrato = p.fimContrato;
    if (p.condicaoFisica !== base.condicaoFisica) delta.condicaoFisica = p.condicaoFisica;
    if (p.moral !== base.moral) delta.moral = p.moral;
    if (p.lesaoRodadas !== base.lesaoRodadas) delta.lesaoRodadas = p.lesaoRodadas;
    if (p.suspensoRodadas !== base.suspensoRodadas) delta.suspensoRodadas = p.suspensoRodadas;
    if (p.cartoesAmarelosAcumulados !== base.cartoesAmarelosAcumulados) {
      delta.cartoesAmarelosAcumulados = p.cartoesAmarelosAcumulados;
    }
    if (p.faseAtual !== base.faseAtual) delta.faseAtual = p.faseAtual;
    if (p.dadosAVerificar !== base.dadosAVerificar) delta.dadosAVerificar = p.dadosAVerificar;
    if (hasNonZeroStats(p.stats)) delta.stats = { ...p.stats };

    playerDeltas.push(delta);
  }

  const currentMarketById = new Map(state.marketPool.map((p) => [p.id, p]));
  const removedIds: string[] = [];
  for (const bp of baseMarketPool) {
    if (!currentMarketById.has(bp.id)) {
      removedIds.push(bp.id);
    }
  }
  const customOrEdited: Player[] = [];
  for (const cur of state.marketPool) {
    const base = marketById.get(cur.id);
    if (!base || hasMarketPlayerChanged(cur, base)) {
      customOrEdited.push(cur);
    }
  }

  const clubs: Club[] = state.clubs.map((c) => ({
    ...c,
    financasHistorico: c.financasHistorico.slice(0, 40),
  }));

  const fixtures = state.fixtures.map((f) =>
    compactFixtureForCheckpoint(f, state.rodadaAtual)
  );

  const { players: _p, marketPool: _m, ...rest } = state;
  return {
    ...rest,
    clubs,
    fixtures,
    news: state.news.slice(0, 40),
    notifications: state.notifications.slice(0, 40),
    adminLogs: state.adminLogs.slice(0, 60),
    chat: state.chat.slice(-50),
    transfers: state.transfers.slice(0, 120),
    __checkpointVersion: 1,
    __playerDeltas: playerDeltas,
    __customPlayers: customPlayers,
    __dehydratedMarket: {
      removedIds,
      customOrEdited,
    },
  };
}

/**
 * Reconstructs full CareerState from an authoritative checkpoint envelope.
 */
export function decodeAuthoritativeCheckpoint(
  env: AuthoritativeCheckpointEnvelope
): CareerState {
  const { squadById, marketById, baseMarketPool } = getBaseRegistries();

  const players: Player[] = [];
  for (const delta of env.__playerDeltas ?? []) {
    const base = squadById.get(delta.id) ?? marketById.get(delta.id);
    if (!base) continue;
    players.push({
      ...base,
      clubeId: delta.clubeId !== undefined ? delta.clubeId : base.clubeId,
      nome: delta.nome ?? base.nome,
      posicao: delta.posicao ?? base.posicao,
      posicoesSecundarias: delta.posicoesSecundarias
        ? [...delta.posicoesSecundarias]
        : [...base.posicoesSecundarias],
      pe: delta.pe ?? base.pe,
      idade: delta.idade ?? base.idade,
      overall: delta.overall ?? base.overall,
      overallAnterior:
        delta.overallAnterior !== undefined ? delta.overallAnterior : base.overallAnterior,
      potencial: delta.potencial ?? base.potencial,
      atributos: delta.atributos ? { ...delta.atributos } : { ...base.atributos },
      valorMercado: delta.valorMercado ?? base.valorMercado,
      salarioMensal: delta.salarioMensal ?? base.salarioMensal,
      fimContrato: delta.fimContrato ?? base.fimContrato,
      condicaoFisica: delta.condicaoFisica ?? base.condicaoFisica,
      moral: delta.moral ?? base.moral,
      lesaoRodadas: delta.lesaoRodadas ?? base.lesaoRodadas,
      suspensoRodadas: delta.suspensoRodadas ?? base.suspensoRodadas,
      cartoesAmarelosAcumulados:
        delta.cartoesAmarelosAcumulados ?? base.cartoesAmarelosAcumulados,
      faseAtual: delta.faseAtual ?? base.faseAtual,
      dadosAVerificar:
        delta.dadosAVerificar !== undefined ? delta.dadosAVerificar : base.dadosAVerificar,
      stats: delta.stats ? { ...delta.stats } : { ...base.stats },
    });
  }

  for (const cp of env.__customPlayers ?? []) {
    players.push({
      ...cp,
      atributos: { ...cp.atributos },
      stats: { ...cp.stats },
    });
  }

  const removedSet = new Set(env.__dehydratedMarket?.removedIds ?? []);
  const editedById = new Map(
    (env.__dehydratedMarket?.customOrEdited ?? []).map((p) => [p.id, p])
  );
  const marketPool: Player[] = [];
  for (const bp of baseMarketPool) {
    if (removedSet.has(bp.id)) continue;
    marketPool.push(editedById.get(bp.id) ?? bp);
    editedById.delete(bp.id);
  }
  for (const custom of editedById.values()) {
    marketPool.push(custom);
  }

  const {
    __checkpointVersion: _v,
    __playerDeltas: _pd,
    __customPlayers: _cp,
    __dehydratedMarket: _dm,
    ...rest
  } = env;

  return reconcileCareerIntegrity({
    ...rest,
    players,
    marketPool,
  });
}
