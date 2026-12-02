import {
  CareerConfig,
  Club,
  CompetitionId,
  FormationName,
  GameModel,
  LivePosture,
  MatchCommand,
  MatchEvent,
  MatchResult,
  MatchTeamStats,
  Player,
} from '../types/domain';
import {
  FORMATIONS,
  GAME_MODEL_LIST,
  autoPickLineup,
  getEffectiveOverallInSlot,
  getSafeGameModelInfo,
  getSafePostureInfo,
  getTacticalMatchupBonus,
} from './formations';
import { createRng } from './rng';
import { computeAwayTvQuota, computeMatchGateRevenue } from './matchEconomy';
import { getBotDifficultyProfile } from '../services/aiTacticsService';

export const MATCH_ENGINE_VERSION = '2026.3.0';

export interface MatchSimulationInput {
  fixtureId: string;
  seed: number;
  homeClub: Club;
  awayClub: Club;
  homeSquad: Player[];
  awaySquad: Player[];
  config: Pick<
    CareerConfig,
    'frequenciaLesoes' | 'intensidadeFadiga' | 'rigorCartoes' | 'aleatoriedade' | 'nivelBots' | 'multiplicadorBilheteria'
  > & { multiplicadorTv?: number };
  commands?: MatchCommand[];
  enableBotLiveAI?: boolean;
  /** Optional prior match result to lock all events/goals/stats before `resimulateFromMinute` */
  previousResult?: MatchResult;
  /** Minute (inclusive) from which to re-simulate after a live tactical command or substitution */
  resimulateFromMinute?: number;
  /** Current Brasileirão standings positions (1..20) & round (1..38) for realistic matchday attendance & gate revenue */
  homeRank?: number;
  awayRank?: number;
  roundNumber?: number;
  competitionId?: CompetitionId;
  stageLabel?: string;
}

interface ActiveLineup {
  club: Club;
  formation: FormationName;
  model: GameModel;
  posture: LivePosture;
  onPitch: Player[]; // up to 11
  bench: Player[];
  subsUsed: number;
  yellowed: Set<string>;
  sentOff: Set<string>;
  injured: Set<string>;
  stamina: Record<string, number>;
  ratings: Record<string, number>;
  isBot: boolean;
}

interface SectorRatings {
  gk: number;
  def: number;
  mid: number;
  att: number;
  overall: number;
}

function buildActiveLineup(club: Club, squad: Player[]): ActiveLineup {
  const byId = new Map(squad.map((p) => [p.id, p]));
  let starters = club.tatica.titulares
    .map((id) => byId.get(id))
    .filter((p): p is Player => !!p && p.lesaoRodadas === 0 && p.suspensoRodadas === 0);

  let bench = club.tatica.banco
    .map((id) => byId.get(id))
    .filter((p): p is Player => !!p && p.lesaoRodadas === 0 && p.suspensoRodadas === 0);

  if (starters.length < 11) {
    const auto = autoPickLineup(squad, club.tatica.formacao);
    starters = auto.titulares.map((id) => byId.get(id)).filter((p): p is Player => !!p);
    bench = auto.banco.map((id) => byId.get(id)).filter((p): p is Player => !!p);
  }

  const stamina: Record<string, number> = {};
  const ratings: Record<string, number> = {};
  for (const p of [...starters, ...bench]) {
    stamina[p.id] = Math.max(45, p.condicaoFisica);
    ratings[p.id] = 6.3;
  }

  return {
    club,
    formation: club.tatica.formacao,
    model: club.tatica.modeloJogo,
    posture: club.tatica.postura ?? 'Equilibrado',
    onPitch: starters.slice(0, 11),
    bench: bench.slice(0, 12),
    subsUsed: 0,
    yellowed: new Set(),
    sentOff: new Set(),
    injured: new Set(),
    stamina,
    ratings,
    isBot: club.ownerId === null,
  };
}

function computeSectors(lineup: ActiveLineup, rivalModel: GameModel, nivelBots = 76): SectorRatings {
  const formDef = FORMATIONS[lineup.formation];
  const modelInfo = getSafeGameModelInfo(lineup.model);
  const postureInfo = getSafePostureInfo(lineup.posture);
  const tacticalEdge = getTacticalMatchupBonus(lineup.model, rivalModel);
  const botExecDelta = lineup.isBot ? getBotDifficultyProfile(nivelBots).executionBonusOvr : 0;

  let gkSum = 0;
  let gkCnt = 0;
  let defSum = 0;
  let defCnt = 0;
  let midSum = 0;
  let midCnt = 0;
  let attSum = 0;
  let attCnt = 0;

  const activeCount = lineup.onPitch.filter((p) => !lineup.sentOff.has(p.id)).length;
  const manDownPenalty = Math.max(0, 11 - activeCount) * 3.4;

  lineup.onPitch.forEach((p, idx) => {
    if (lineup.sentOff.has(p.id)) return;
    const slot = formDef.slots[idx] ?? formDef.slots[formDef.slots.length - 1];
    const { effective } = getEffectiveOverallInSlot(p, slot.position);
    const stam = lineup.stamina[p.id] ?? 80;
    const fatiguePenalty = stam < 72 ? (72 - stam) * 0.24 : 0;
    const moraleBoost = (p.moral - 70) * 0.08;
    const val = Math.max(38, effective - fatiguePenalty + moraleBoost);

    if (slot.group === 'GOL') {
      gkSum += val;
      gkCnt += 1;
    } else if (slot.group === 'DEF') {
      defSum += val;
      defCnt += 1;
    } else if (slot.group === 'MEI') {
      midSum += val;
      midCnt += 1;
    } else {
      attSum += val;
      attCnt += 1;
    }
  });

  const gk = (gkCnt > 0 ? gkSum / gkCnt : 52) + botExecDelta * 0.45;
  const def =
    (defCnt > 0 ? defSum / defCnt : 60) * formDef.defBias * modelInfo.defMod * postureInfo.defMod +
    botExecDelta * 0.85 -
    manDownPenalty * 0.55;
  const mid =
    (midCnt > 0 ? midSum / midCnt : 60) * formDef.midBias * modelInfo.midMod * postureInfo.midMod +
    tacticalEdge * 0.5 +
    botExecDelta * 0.9 -
    manDownPenalty * 0.65;
  const att =
    (attCnt > 0 ? attSum / attCnt : 60) * formDef.attBias * modelInfo.attMod * postureInfo.attMod +
    tacticalEdge * 0.5 +
    botExecDelta * 0.9 -
    manDownPenalty * 0.5;
  const overall = gk * 0.14 + def * 0.29 + mid * 0.30 + att * 0.27;

  return { gk, def, mid, att, overall };
}

type PlayerTraitKey = 'ritmo' | 'finalizacao' | 'passe' | 'drible' | 'defesa' | 'fisico';

function pickWeightedPlayer(
  lineup: ActiveLineup,
  groups: Array<'GOL' | 'DEF' | 'MEI' | 'ATA'>,
  rng: ReturnType<typeof createRng>,
  options?: { trait?: PlayerTraitKey; cautiousYellowed?: boolean; excludeId?: string }
): Player {
  const formDef = FORMATIONS[lineup.formation];
  const candidates: Array<{ p: Player; w: number }> = [];
  lineup.onPitch.forEach((p, idx) => {
    if (lineup.sentOff.has(p.id)) return;
    if (options?.excludeId && p.id === options.excludeId) return;
    const slot = formDef.slots[idx];
    const inGroup = slot && groups.includes(slot.group);
    const stam = lineup.stamina[p.id] ?? 80;
    const stamFactor = 0.65 + (stam / 100) * 0.55;
    const traitVal = options?.trait ? p.atributos[options.trait] : p.overall;
    let w = inGroup ? (3.2 + Math.max(0, traitVal - 56) * 0.15) * stamFactor : 0.35;
    // Players already booked defend more cautiously to avoid a second yellow
    if (options?.cautiousYellowed && lineup.yellowed.has(p.id)) {
      w *= 0.28;
    }
    candidates.push({ p, w: Math.max(0.12, w) });
  });
  if (candidates.length === 0) return lineup.onPitch[0];
  const total = candidates.reduce((s, c) => s + c.w, 0);
  let r = rng.next() * total;
  for (const c of candidates) {
    r -= c.w;
    if (r <= 0) return c.p;
  }
  return candidates[0]?.p ?? lineup.onPitch[0];
}

function getGoalkeeper(lineup: ActiveLineup): Player {
  return lineup.onPitch.find((p) => !lineup.sentOff.has(p.id) && p.posicao === 'GOL') ?? lineup.onPitch[0];
}

function adjustRating(lineup: ActiveLineup, playerId: string, delta: number) {
  const cur = lineup.ratings[playerId] ?? 6.3;
  lineup.ratings[playerId] = Math.max(3.5, Math.min(9.9, Number((cur + delta).toFixed(2))));
}

function decideBotInMatchAdjustment(
  minute: number,
  lado: 'home' | 'away',
  own: ActiveLineup,
  opp: ActiveLineup,
  ownGoals: number,
  oppGoals: number,
  nivelBots: number,
  rng: ReturnType<typeof createRng>
): MatchCommand[] {
  const cmds: MatchCommand[] = [];
  const diff = ownGoals - oppGoals;
  const profile = getBotDifficultyProfile(nivelBots);

  // 1. Difficulty-scaled tactical adaptation at football-manager checkpoints
  if (profile.inMatchCheckpoints.includes(minute)) {
    let desiredModel: GameModel = own.model;
    let desiredPosture: LivePosture = own.posture;

    if (own.sentOff.size > 0 && diff >= 0) {
      desiredModel = 'Bola longa';
      desiredPosture = 'Defender';
    } else if (diff < 0 && minute >= (profile.nivelBots >= 80 ? 58 : 65)) {
      desiredModel = rng.chance(0.5) ? 'Jogada pelas pontas' : 'Chute de fora';
      desiredPosture = minute >= (profile.nivelBots >= 85 ? 68 : 75) ? 'Pressão' : 'Atacar';
    } else if (diff > 0 && minute >= (profile.nivelBots >= 80 ? 72 : 76)) {
      desiredModel = diff >= 2 ? 'Posse de bola' : 'Contra-ataque';
      desiredPosture = diff >= 2 ? 'Equilibrado' : 'Defender';
    } else if (diff === 0 && minute >= 68 && lado === 'home' && profile.nivelBots >= 60) {
      desiredPosture = rng.chance(0.55) ? 'Atacar' : 'Equilibrado';
    }

    // High-tier football game AI actively counters rival's live GameModel using the existing 6 styles
    if (profile.liveCounterTactics && own.sentOff.size === 0) {
      const curEdge = getTacticalMatchupBonus(desiredModel, opp.model);
      if (curEdge < 0 || (diff <= 0 && curEdge === 0 && rng.chance(profile.counterScoutingRate * 0.75))) {
        let bestCounter = desiredModel;
        let bestEdge = curEdge;
        for (const candidate of GAME_MODEL_LIST) {
          const edge = getTacticalMatchupBonus(candidate, opp.model);
          if (edge > bestEdge) {
            bestEdge = edge;
            bestCounter = candidate;
          }
        }
        if (bestEdge > curEdge) {
          desiredModel = bestCounter;
        }
      }
    }

    if (desiredModel !== own.model || desiredPosture !== own.posture) {
      cmds.push({
        minuto: minute,
        lado,
        tipo: 'tactic',
        novoModelo: desiredModel !== own.model ? desiredModel : undefined,
        novaPostura: desiredPosture !== own.posture ? desiredPosture : undefined,
        source: 'bot_ai',
      });
    }
  }

  // 2. Difficulty-scaled substitutions (Amador: max 2 late; Lendário: up to 5 proactive + booked-defender protection)
  const subStartMin = profile.nivelBots >= 80 ? 54 : profile.nivelBots >= 60 ? 58 : 66;
  const subInterval = profile.nivelBots >= 85 ? 5 : 6;
  if (minute >= subStartMin && minute <= 86 && own.subsUsed < profile.maxSubs && minute % subInterval === 0) {
    let subOut: Player | null = null;

    // Smart managers sub off yellow-carded defenders/DMs after 60' to avoid second yellow
    if (profile.protectsYellowedDefenders && minute >= 60) {
      const bookedDefender = own.onPitch.find(
        (p) =>
          p.posicao !== 'GOL' &&
          !own.sentOff.has(p.id) &&
          own.yellowed.has(p.id) &&
          (p.posicao === 'ZAG' || p.posicao === 'LD' || p.posicao === 'LE' || p.posicao === 'VOL')
      );
      if (bookedDefender) {
        subOut = bookedDefender;
      }
    }

    if (!subOut) {
      let lowestStam = profile.subStaminaThreshold;
      for (const p of own.onPitch) {
        if (p.posicao === 'GOL' || own.sentOff.has(p.id)) continue;
        const st = own.stamina[p.id] ?? 75;
        if (st < lowestStam) {
          lowestStam = st;
          subOut = p;
        }
      }
    }

    if (subOut && own.bench.length > 0) {
      const eligibleBench = own.bench
        .filter((b) => b.posicao !== 'GOL' && b.lesaoRodadas === 0 && b.suspensoRodadas === 0)
        .sort((a, b) => b.overall - a.overall);
      const replacement =
        eligibleBench.find((b) => b.posicao === subOut!.posicao) ??
        eligibleBench.find((b) => b.posicoesSecundarias.includes(subOut!.posicao)) ??
        eligibleBench[0];

      if (replacement) {
        cmds.push({
          minuto: minute,
          lado,
          tipo: 'substitution',
          playerOutId: subOut.id,
          playerInId: replacement.id,
          source: 'bot_ai',
        });
      }
    }
  }

  return cmds;
}

/**
 * Pure deterministic event-sourced Brasileirão Match Engine.
 * Calibrated to real Brasileirão Série A benchmarks:
 * ~2.45 goals/match, ~47% Home win, ~27% Draw, ~26% Away win,
 * ~26 fouls/match, ~4.7 yellows/match, ~0.24 reds/match, ~9.8 corners/match.
 */
export function simulateMatch(input: MatchSimulationInput): MatchResult {
  const hasLockedHistory =
    Boolean(input.previousResult) &&
    typeof input.resimulateFromMinute === 'number' &&
    input.resimulateFromMinute > 1;
  const startMinute = hasLockedHistory
    ? Math.max(2, Math.min(92, Math.floor(input.resimulateFromMinute!)))
    : 1;

  // Deterministic RNG: when re-simulating from a future minute, derive a fresh branch seed
  // so only minutes >= startMinute change while past history stays 100% immutable.
  const simSeed = hasLockedHistory
    ? ((input.seed ^ Math.imul(startMinute, 2654435761) ^ Math.imul((input.commands?.length ?? 0) + 1, 1597334677)) >>> 0) || 1
    : input.seed;
  const rng = createRng(simSeed);
  const home = buildActiveLineup(input.homeClub, input.homeSquad);
  const away = buildActiveLineup(input.awayClub, input.awaySquad);

  const homeStats: MatchTeamStats = {
    posse: 50,
    xg: 0,
    finalizacoes: 0,
    finalizacoesNoGol: 0,
    escanteios: 0,
    faltas: 0,
    amarelos: 0,
    vermelhos: 0,
    passesCertos: 0,
    defesas: 0,
  };
  const awayStats: MatchTeamStats = {
    posse: 50,
    xg: 0,
    finalizacoes: 0,
    finalizacoesNoGol: 0,
    escanteios: 0,
    faltas: 0,
    amarelos: 0,
    vermelhos: 0,
    passesCertos: 0,
    defesas: 0,
  };

  let homeGoals = 0;
  let awayGoals = 0;
  let homePossTicks = 0;
  let awayPossTicks = 0;

  const events: MatchEvent[] = [];
  const recordedCommands: MatchCommand[] = [];
  const shots: MatchResult['shots'] = [];
  const heatmapPoints: MatchResult['heatmapPoints'] = [];

  const humanCommandsByMinute = new Map<number, MatchCommand[]>();
  for (const cmd of input.commands ?? []) {
    if (hasLockedHistory && cmd.minuto < startMinute) continue;
    const arr = humanCommandsByMinute.get(cmd.minuto) ?? [];
    arr.push(cmd);
    humanCommandsByMinute.set(cmd.minuto, arr);
  }

  let eventCounter = 0;
  const pushEvent = (e: Omit<MatchEvent, 'id'>) => {
    eventCounter += 1;
    events.push({ ...e, id: `${input.fixtureId}_ev_${eventCounter}` });
  };

  const applyCommand = (cmd: MatchCommand, silent = false) => {
    const target = cmd.lado === 'home' ? home : away;
    if (cmd.tipo === 'tactic') {
      if (cmd.novoModelo) target.model = cmd.novoModelo;
      if (cmd.novaFormacao) target.formation = cmd.novaFormacao;
      if (cmd.novaPostura) target.posture = cmd.novaPostura;
      recordedCommands.push(cmd);
      if (!silent) {
        pushEvent({
          minuto: cmd.minuto,
          segundo: 10,
          tipo: 'tactic_change',
          lado: cmd.lado,
          clubId: target.club.id,
          origem: { x: 50, y: 98 },
          destino: { x: 50, y: 50 },
          texto: `${target.club.nomeCurto} ajusta tática: ${target.posture} · ${target.model} (${target.formation}).`,
        });
      }
    } else if (
      cmd.tipo === 'swap_positions' &&
      cmd.swapSlotA !== undefined &&
      cmd.swapSlotB !== undefined &&
      cmd.swapSlotA !== cmd.swapSlotB &&
      cmd.swapSlotA >= 0 &&
      cmd.swapSlotB >= 0 &&
      cmd.swapSlotA < target.onPitch.length &&
      cmd.swapSlotB < target.onPitch.length
    ) {
      const pA = target.onPitch[cmd.swapSlotA];
      const pB = target.onPitch[cmd.swapSlotB];
      target.onPitch[cmd.swapSlotA] = pB;
      target.onPitch[cmd.swapSlotB] = pA;
      recordedCommands.push(cmd);
      if (!silent) {
        pushEvent({
          minuto: cmd.minuto,
          segundo: 12,
          tipo: 'tactic_change',
          lado: cmd.lado,
          clubId: target.club.id,
          playerId: pA.id,
          playerName: pA.nome,
          secondaryPlayerId: pB.id,
          secondaryPlayerName: pB.nome,
          origem: { x: 50, y: 50 },
          destino: { x: 50, y: 50 },
          texto: `Inversão tática no ${target.club.nomeCurto}: ${pA.nome} e ${pB.nome} trocam de posicionamento em campo.`,
        });
      }
    } else if (cmd.tipo === 'substitution' && cmd.playerOutId && cmd.playerInId && target.subsUsed < 5) {
      const outIdx = target.onPitch.findIndex((p) => p.id === cmd.playerOutId);
      const inIdx = target.bench.findIndex((p) => p.id === cmd.playerInId);
      if (outIdx !== -1 && inIdx !== -1) {
        const outPlayer = target.onPitch[outIdx];
        const inPlayer = target.bench[inIdx];
        target.onPitch[outIdx] = inPlayer;
        target.bench.splice(inIdx, 1);
        target.subsUsed += 1;
        target.stamina[inPlayer.id] = Math.max(85, inPlayer.condicaoFisica);
        target.ratings[inPlayer.id] = 6.4;
        recordedCommands.push(cmd);
        if (!silent) {
          pushEvent({
            minuto: cmd.minuto,
            segundo: 15,
            tipo: 'substitution',
            lado: cmd.lado,
            clubId: target.club.id,
            playerId: inPlayer.id,
            playerName: inPlayer.nome,
            secondaryPlayerId: outPlayer.id,
            secondaryPlayerName: outPlayer.nome,
            origem: { x: 50, y: 99 },
            destino: { x: cmd.lado === 'home' ? 42 : 58, y: 55 },
            texto: `Substituição no ${target.club.nomeCurto}: entra ${inPlayer.nome}, sai ${outPlayer.nome}.`,
          });
        }
      }
    }
  };

  let alreadyHadHalftime = false;
  let alreadyHadAddedFirst = false;
  let alreadyHadAddedSecond = false;

  if (hasLockedHistory && input.previousResult) {
    const prev = input.previousResult;
    // Preserve every past event strictly before startMinute verbatim (goals can NEVER disappear!)
    const keptEvents = prev.events.filter(
      (ev) => ev.minuto < startMinute && ev.tipo !== 'fulltime'
    );
    events.push(...keptEvents);
    eventCounter = keptEvents.length;

    // Replay prior commands silently so lineup/tactics state matches exact moment `startMinute`
    for (const prevCmd of prev.commands) {
      if (prevCmd.minuto < startMinute) {
        applyCommand(prevCmd, true);
      }
    }

    // Reconstruct exact goals, stats, cards, injuries & ratings from locked events
    for (const ev of keptEvents) {
      if (ev.tipo === 'halftime') alreadyHadHalftime = true;
      if (ev.tipo === 'added_time' && ev.minuto <= 45) alreadyHadAddedFirst = true;
      if (ev.tipo === 'added_time' && ev.minuto >= 90) alreadyHadAddedSecond = true;

      const isHome = ev.lado === 'home';
      const isAway = ev.lado === 'away';
      const team = isHome ? home : away;
      const stats = isHome ? homeStats : awayStats;
      const oppTeam = isHome ? away : home;
      const oppStats = isHome ? awayStats : homeStats;

      if (ev.tipo === 'goal' || ev.tipo === 'penalty_goal') {
        if (isHome) homeGoals += 1;
        else if (isAway) awayGoals += 1;
        if (isHome || isAway) {
          stats.finalizacoes += 1;
          stats.finalizacoesNoGol += 1;
          stats.xg = Number((stats.xg + (ev.xg ?? 0.25)).toFixed(2));
          if (ev.playerId) adjustRating(team, ev.playerId, 1.15);
          if (ev.secondaryPlayerId) adjustRating(team, ev.secondaryPlayerId, 0.55);
        }
      } else if (ev.tipo === 'shot_saved') {
        if (isHome || isAway) {
          stats.finalizacoes += 1;
          stats.finalizacoesNoGol += 1;
          stats.xg = Number((stats.xg + (ev.xg ?? 0.14)).toFixed(2));
          oppStats.defesas += 1;
          if (ev.secondaryPlayerId) adjustRating(oppTeam, ev.secondaryPlayerId, 0.4);
        }
      } else if (ev.tipo === 'shot_post' || ev.tipo === 'shot_off') {
        if (isHome || isAway) {
          stats.finalizacoes += 1;
          stats.xg = Number((stats.xg + (ev.xg ?? 0.08)).toFixed(2));
        }
      } else if (ev.tipo === 'corner') {
        if (isHome || isAway) stats.escanteios += 1;
      } else if (ev.tipo === 'foul' || ev.tipo === 'penalty_awarded') {
        if (isHome || isAway) stats.faltas += 1;
      } else if (ev.tipo === 'yellow_card') {
        if (isHome || isAway) {
          stats.faltas += 1;
          stats.amarelos += 1;
          if (ev.playerId) {
            team.yellowed.add(ev.playerId);
            adjustRating(team, ev.playerId, -0.35);
          }
        }
      } else if (ev.tipo === 'red_card') {
        if (isHome || isAway) {
          stats.faltas += 1;
          stats.vermelhos += 1;
          if (ev.playerId) {
            team.sentOff.add(ev.playerId);
            adjustRating(team, ev.playerId, -1.6);
          }
        }
      } else if (ev.tipo === 'injury' && ev.playerId) {
        team.injured.add(ev.playerId);
      }
    }

    // Preserve shots strictly before startMinute
    for (const s of prev.shots) {
      if (s.minuto < startMinute) shots.push(s);
    }

    // Preserve proportional heatmap points and possession ticks before startMinute
    const elapsedMins = Math.max(1, startMinute - 1);
    const keepHmCount = Math.min(prev.heatmapPoints.length, Math.floor(elapsedMins / 2));
    for (let i = 0; i < keepHmCount; i++) {
      heatmapPoints.push(prev.heatmapPoints[i]);
    }
    homePossTicks = Math.round((elapsedMins * prev.homeStats.posse) / 100);
    awayPossTicks = Math.max(1, elapsedMins - homePossTicks);
    homeStats.passesCertos = Math.round(homePossTicks * 4.5);
    awayStats.passesCertos = Math.round(awayPossTicks * 4.5);

    // Apply proportional stamina drain for elapsed minutes before startMinute
    const fatigueScaleInit = 0.65 + (input.config.intensidadeFadiga / 100) * 0.75;
    for (const side of [home, away]) {
      const mInfo = getSafeGameModelInfo(side.model);
      const pInfo = getSafePostureInfo(side.posture);
      const drainPerMin = 0.23 * mInfo.fatigueCost * pInfo.fatigueCost * fatigueScaleInit;
      for (const p of side.onPitch) {
        if (side.sentOff.has(p.id)) continue;
        const posMult = p.posicao === 'GOL' ? 0.25 : 1.0;
        const physResist = 1 - (p.atributos.fisico - 70) * 0.004;
        side.stamina[p.id] = Math.max(25, (side.stamina[p.id] ?? 80) - drainPerMin * elapsedMins * posMult * physResist);
      }
    }
  } else {
    // Kickoff event (fresh simulation from minute 1)
    pushEvent({
      minuto: 1,
      segundo: 0,
      tipo: 'kickoff',
      lado: 'home',
      clubId: home.club.id,
      origem: { x: 50, y: 50 },
      destino: { x: 46, y: 50 },
      texto: `Apita o árbitro! Bola rolando no ${home.club.estadio} para ${home.club.nomeCurto} x ${away.club.nomeCurto}!`,
      isHighlight: true,
    });
  }

  const addedFirstHalf = rng.int(1, 3);
  const addedSecondHalf = rng.int(3, 6);
  const fatigueScale = 0.65 + (input.config.intensidadeFadiga / 100) * 0.75;
  const cardScale = 0.65 + (input.config.rigorCartoes / 100) * 0.7;
  const injuryScale = (input.config.frequenciaLesoes / 100) * 0.0022;

  // Main 90-minute possession chain loop (45 + added1, then 46..90 + added2)
  const totalMinutes = 90 + addedSecondHalf;

  for (let minute = startMinute; minute <= totalMinutes; minute++) {
    // Halftime & added time announcements
    if (minute === 45 && !alreadyHadAddedFirst) {
      pushEvent({
        minuto: 45,
        segundo: 0,
        tempoExtra: addedFirstHalf,
        tipo: 'added_time',
        lado: 'neutral',
        origem: { x: 50, y: 50 },
        destino: { x: 50, y: 50 },
        texto: `Placa levantada: +${addedFirstHalf} minutos de acréscimo no 1º tempo.`,
      });
    }
    if (minute === 46) {
      if (!alreadyHadHalftime) {
        pushEvent({
          minuto: 45,
          segundo: 55,
          tipo: 'halftime',
          lado: 'neutral',
          origem: { x: 50, y: 50 },
          destino: { x: 50, y: 50 },
          texto: `Fim do 1º tempo! ${home.club.sigla} ${homeGoals} x ${awayGoals} ${away.club.sigla}.`,
          isHighlight: true,
        });
      }
      // Mild halftime recovery
      for (const side of [home, away]) {
        for (const p of side.onPitch) {
          side.stamina[p.id] = Math.min(100, (side.stamina[p.id] ?? 75) + 4);
        }
      }
      pushEvent({
        minuto: 46,
        segundo: 0,
        tipo: 'second_half',
        lado: 'away',
        clubId: away.club.id,
        origem: { x: 50, y: 50 },
        destino: { x: 54, y: 50 },
        texto: `Começa o 2º tempo no ${home.club.estadio}!`,
        isHighlight: true,
      });
    }
    if (minute === 90 && !alreadyHadAddedSecond) {
      pushEvent({
        minuto: 90,
        segundo: 0,
        tempoExtra: addedSecondHalf,
        tipo: 'added_time',
        lado: 'neutral',
        origem: { x: 50, y: 50 },
        destino: { x: 50, y: 50 },
        texto: `Acréscimos do 2º tempo: vamos até os ${90 + addedSecondHalf} minutos!`,
      });
    }

    // Apply human commands registered at this minute
    const queuedHuman = humanCommandsByMinute.get(minute) ?? [];
    for (const cmd of queuedHuman) {
      applyCommand(cmd);
    }

    // Apply Bot live tactical AI scaled by admin-selected nivelBots
    if (input.enableBotLiveAI !== false) {
      if (home.isBot) {
        const botCmds = decideBotInMatchAdjustment(minute, 'home', home, away, homeGoals, awayGoals, input.config.nivelBots, rng);
        botCmds.forEach((cmd) => applyCommand(cmd));
      }
      if (away.isBot) {
        const botCmds = decideBotInMatchAdjustment(minute, 'away', away, home, awayGoals, homeGoals, input.config.nivelBots, rng);
        botCmds.forEach((cmd) => applyCommand(cmd));
      }
    }

    // Drain stamina per minute (scaled for 2 rounds/day calendar realism)
    for (const side of [home, away]) {
      const mInfo = getSafeGameModelInfo(side.model);
      const pInfo = getSafePostureInfo(side.posture);
      const drainBase = 0.23 * mInfo.fatigueCost * pInfo.fatigueCost * fatigueScale;
      for (const p of side.onPitch) {
        if (side.sentOff.has(p.id)) continue;
        const posMult = p.posicao === 'GOL' ? 0.25 : 1.0;
        const physResist = 1 - (p.atributos.fisico - 70) * 0.004;
        side.stamina[p.id] = Math.max(22, (side.stamina[p.id] ?? 80) - drainBase * posMult * physResist);
      }
    }

    // Compute live sector strengths
    const hSec = computeSectors(home, away.model, input.config.nivelBots);
    const aSec = computeSectors(away, home.model, input.config.nivelBots);

    // Home field advantage calibrated to real Brasileirão (~3.1 OVR equivalent edge)
    const homeAdv = 3.1;
    const midDiff = hSec.mid + homeAdv * 0.55 - aSec.mid;
    const homePossProb = Math.max(0.28, Math.min(0.72, 0.505 + midDiff * 0.0115));

    const homeHasBall = rng.chance(homePossProb);
    const attSide: 'home' | 'away' = homeHasBall ? 'home' : 'away';
    const attTeam = homeHasBall ? home : away;
    const defTeam = homeHasBall ? away : home;
    const attStats = homeHasBall ? homeStats : awayStats;
    const defStats = homeHasBall ? awayStats : homeStats;
    const attSec = homeHasBall ? hSec : aSec;
    const defSec = homeHasBall ? aSec : hSec;

    if (homeHasBall) homePossTicks += 1;
    else awayPossTicks += 1;

    attStats.passesCertos += rng.int(3, 6);

    // Record heatmap activity
    const actX = homeHasBall ? rng.range(38, 86) : rng.range(14, 62);
    const actY = rng.range(14, 86);
    if (minute % 2 === 0) {
      heatmapPoints.push({ lado: attSide, x: actX, y: actY, weight: 1 });
    }

    // Injury check
    if (rng.chance(injuryScale)) {
      const victim = pickWeightedPlayer(attTeam, ['DEF', 'MEI', 'ATA'], rng);
      if (victim && !attTeam.injured.has(victim.id) && !attTeam.sentOff.has(victim.id)) {
        attTeam.injured.add(victim.id);
        pushEvent({
          minuto: minute,
          segundo: rng.int(12, 45),
          tipo: 'injury',
          lado: attSide,
          clubId: attTeam.club.id,
          playerId: victim.id,
          playerName: victim.nome,
          origem: { x: actX, y: actY },
          destino: { x: actX, y: actY },
          texto: `Atendimento médico: ${victim.nome} (${attTeam.club.sigla}) sente lesão no gramado.`,
        });
        // Auto-sub injured player if bench available
        if (attTeam.subsUsed < 5 && attTeam.bench.length > 0) {
          const rep = attTeam.bench.find((b) => b.posicao === victim.posicao) ?? attTeam.bench[0];
          if (rep) {
            applyCommand({
              minuto: minute,
              lado: attSide,
              tipo: 'substitution',
              playerOutId: victim.id,
              playerInId: rep.id,
              source: 'bot_ai',
            });
          }
        }
      }
    }

    // Foul & Card chain (~25 fouls/match, ~4.2 yellows, ~0.16 reds per match — realistic Brasileirão)
    const defAvgStam =
      defTeam.onPitch.reduce((s, p) => s + (defTeam.stamina[p.id] ?? 80), 0) / Math.max(1, defTeam.onPitch.length);
    const tiredFoulBoost = defAvgStam < 60 ? 1.12 : 1.0;
    const foulProb = 0.265 * cardScale * tiredFoulBoost;
    if (rng.chance(foulProb)) {
      const fouler = pickWeightedPlayer(defTeam, ['DEF', 'MEI'], rng, { cautiousYellowed: true });
      const fouled = pickWeightedPlayer(attTeam, ['MEI', 'ATA'], rng, { trait: 'drible' });
      defStats.faltas += 1;

      const fx = homeHasBall ? rng.range(48, 88) : rng.range(12, 52);
      const fy = rng.range(18, 82);

      // Penalty check if foul inside the box
      const inBox = (homeHasBall && fx >= 83 && fy >= 24 && fy <= 76) || (!homeHasBall && fx <= 17 && fy >= 24 && fy <= 76);

      // Calibrated yellow / red card checks (realistic ~0.15-0.20 reds/match; 82%+ matches have 0 reds)
      const yellowRoll = rng.next();
      const alreadyYellowed = defTeam.yellowed.has(fouler.id);
      const effectiveYellowThreshold = alreadyYellowed ? 0.068 * cardScale : 0.165 * cardScale;

      if (yellowRoll < effectiveYellowThreshold) {
        if (alreadyYellowed) {
          defTeam.sentOff.add(fouler.id);
          defStats.vermelhos += 1;
          adjustRating(defTeam, fouler.id, -1.6);
          pushEvent({
            minuto: minute,
            segundo: 18,
            tipo: 'red_card',
            lado: homeHasBall ? 'away' : 'home',
            clubId: defTeam.club.id,
            playerId: fouler.id,
            playerName: fouler.nome,
            origem: { x: fx, y: fy },
            destino: { x: fx, y: fy },
            texto: `EXPULSO! Segundo amarelo e cartão vermelho para ${fouler.nome} (${defTeam.club.nomeCurto})!`,
            isHighlight: true,
          });
        } else {
          defTeam.yellowed.add(fouler.id);
          defStats.amarelos += 1;
          adjustRating(defTeam, fouler.id, -0.35);
          const foulerTired = (defTeam.stamina[fouler.id] ?? 80) < 62;
          pushEvent({
            minuto: minute,
            segundo: 18,
            tipo: 'yellow_card',
            lado: homeHasBall ? 'away' : 'home',
            clubId: defTeam.club.id,
            playerId: fouler.id,
            playerName: fouler.nome,
            origem: { x: fx, y: fy },
            destino: { x: fx, y: fy },
            texto: foulerTired
              ? `Cartão amarelo para ${fouler.nome} (${defTeam.club.sigla}), que chegou atrasado pelo desgaste em ${fouled.nome}.`
              : `Cartão amarelo para ${fouler.nome} (${defTeam.club.sigla}) após falta dura em ${fouled.nome}.`,
          });
        }
      } else if (yellowRoll > 0.9978 && defStats.vermelhos === 0) {
        defTeam.sentOff.add(fouler.id);
        defStats.vermelhos += 1;
        adjustRating(defTeam, fouler.id, -1.9);
        pushEvent({
          minuto: minute,
          segundo: 18,
          tipo: 'red_card',
          lado: homeHasBall ? 'away' : 'home',
          clubId: defTeam.club.id,
          playerId: fouler.id,
          playerName: fouler.nome,
          origem: { x: fx, y: fy },
          destino: { x: fx, y: fy },
          texto: `VERMELHO DIRETO! Entrada temerária de ${fouler.nome} (${defTeam.club.nomeCurto}), que deixa o time com dez!`,
          isHighlight: true,
        });
      } else if (minute % 5 === 0) {
        pushEvent({
          minuto: minute,
          segundo: 18,
          tipo: 'foul',
          lado: homeHasBall ? 'away' : 'home',
          clubId: defTeam.club.id,
          playerId: fouler.id,
          playerName: fouler.nome,
          origem: { x: fx, y: fy },
          destino: { x: fx, y: fy },
          texto: `Falta tática de ${fouler.nome} interrompendo o avanço de ${fouled.nome}.`,
        });
      }

      if (inBox && rng.chance(0.095)) {
        const taker = pickWeightedPlayer(attTeam, ['ATA', 'MEI'], rng);
        const gk = getGoalkeeper(defTeam);
        const penX = homeHasBall ? 89 : 11;
        const goalX = homeHasBall ? 99 : 1;
        attStats.finalizacoes += 1;
        attStats.xg = Number((attStats.xg + 0.76).toFixed(2));

        pushEvent({
          minuto: minute,
          segundo: 32,
          tipo: 'penalty_awarded',
          lado: attSide,
          clubId: attTeam.club.id,
          playerId: taker.id,
          playerName: taker.nome,
          origem: { x: penX, y: 50 },
          destino: { x: penX, y: 50 },
          texto: `PÊNALTI para o ${attTeam.club.nomeCurto}! ${taker.nome} na marca da cal!`,
          isHighlight: true,
        });

        const penConv = 0.74 + (taker.atributos.finalizacao - gk.atributos.goleiro) * 0.004;
        if (rng.chance(Math.max(0.55, Math.min(0.9, penConv)))) {
          attStats.finalizacoesNoGol += 1;
          if (homeHasBall) homeGoals += 1;
          else awayGoals += 1;
          adjustRating(attTeam, taker.id, 1.15);
          adjustRating(defTeam, gk.id, -0.2);
          shots.push({
            lado: attSide,
            x: penX,
            y: 50,
            xg: 0.76,
            outcome: 'goal',
            playerName: taker.nome,
            minuto: minute,
          });
          pushEvent({
            minuto: minute,
            segundo: 52,
            tipo: 'penalty_goal',
            lado: attSide,
            clubId: attTeam.club.id,
            playerId: taker.id,
            playerName: taker.nome,
            origem: { x: penX, y: 50 },
            destino: { x: goalX, y: rng.chance(0.5) ? 45 : 55 },
            xg: 0.76,
            texto: `GOOOOL DE PÊNALTI! ${taker.nome} bate com categoria e balança as redes para o ${attTeam.club.nomeCurto}!`,
            isHighlight: true,
          });
        } else {
          defStats.defesas += 1;
          attStats.finalizacoesNoGol += 1;
          adjustRating(defTeam, gk.id, 0.95);
          adjustRating(attTeam, taker.id, -0.7);
          shots.push({
            lado: attSide,
            x: penX,
            y: 50,
            xg: 0.76,
            outcome: 'saved',
            playerName: taker.nome,
            minuto: minute,
          });
          pushEvent({
            minuto: minute,
            segundo: 52,
            tipo: 'penalty_missed',
            lado: attSide,
            clubId: attTeam.club.id,
            playerId: taker.id,
            playerName: taker.nome,
            secondaryPlayerId: gk.id,
            secondaryPlayerName: gk.nome,
            origem: { x: penX, y: 50 },
            destino: { x: goalX, y: 47 },
            xg: 0.76,
            texto: `DEFENDEU ${gk.nome.toUpperCase()}! Cobrança de ${taker.nome} parada pelo goleiro!`,
            isHighlight: true,
          });
        }
        continue;
      }
    }

    // Chance Creation -> Choreographed Multi-Step Play -> Shot -> Goal Chain
    // Calibrated for realistic Brasileirão: ~2.35-2.50 goals/match & rare blowouts (<= 11% with 3+ margin)
    const homeModelInfo = getSafeGameModelInfo(home.model);
    const awayModelInfo = getSafeGameModelInfo(away.model);
    const homePostureInfo = getSafePostureInfo(home.posture);
    const awayPostureInfo = getSafePostureInfo(away.posture);
    const attModelInfo = homeHasBall ? homeModelInfo : awayModelInfo;
    const attPostureInfo = homeHasBall ? homePostureInfo : awayPostureInfo;
    const paceFactor =
      (homeModelInfo.tempoMod * homePostureInfo.tempoMod + awayModelInfo.tempoMod * awayPostureInfo.tempoMod) * 0.5;

    // Game-state compression prevents unrealistic 4x0/5x0 blowouts while keeping games competitive
    const attLead = homeHasBall ? homeGoals - awayGoals : awayGoals - homeGoals;
    const gameStateChanceMod =
      attLead >= 3 ? 0.62 : attLead === 2 ? 0.78 : attLead <= -2 ? 1.12 : attLead === -1 ? 1.05 : 1.0;

    // Average physical freshness of attacking vs defending side influences play intensity
    const attAvgStam =
      attTeam.onPitch.reduce((s, p) => s + (attTeam.stamina[p.id] ?? 80), 0) / Math.max(1, attTeam.onPitch.length);
    const staminaTempoMod = 0.88 + (attAvgStam / 100) * 0.22;

    const attackVsDef = attSec.att + (homeHasBall ? homeAdv * 0.58 : 0) - defSec.def;
    const chanceProb = Math.max(
      0.10,
      Math.min(0.295, (0.212 + attackVsDef * 0.0038) * paceFactor * gameStateChanceMod * staminaTempoMod)
    );

    if (rng.chance(chanceProb)) {
      // Pick play archetype dynamically from team tactics, player OVR/traits, and physical freshness
      const gk = getGoalkeeper(defTeam);
      const topWinger = pickWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, { trait: 'ritmo' });
      const topDribbler = pickWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, { trait: 'drible' });
      const topPlaymaker = pickWeightedPlayer(attTeam, ['MEI', 'DEF'], rng, { trait: 'passe' });
      const topPhysical = pickWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, { trait: 'fisico' });
      const topFinisher = pickWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, { trait: 'finalizacao' });

      const freshDribbler = (attTeam.stamina[topDribbler.id] ?? 80) >= 64;
      const freshWinger = (attTeam.stamina[topWinger.id] ?? 80) >= 62;
      const highOvrEdge = attSec.overall - defSec.overall >= 3.5;

      type PlayArchetype =
        | 'wing_cross'
        | 'long_shot'
        | 'long_ball_pivot'
        | 'counter_sprint'
        | 'tiki_taka'
        | 'solo_dribble'
        | 'high_press_steal'
        | 'diagonal_switch';

      const archWeights: Array<{ id: PlayArchetype; w: number }> = [
        { id: 'wing_cross', w: 18 + attModelInfo.crossBias * 38 + (freshWinger ? 6 : -5) },
        { id: 'long_shot', w: 12 + attModelInfo.longShotBias * 38 + (topFinisher.atributos.finalizacao >= 80 ? 8 : 0) },
        { id: 'long_ball_pivot', w: 10 + attModelInfo.directBias * 34 + (topPhysical.atributos.fisico >= 78 ? 8 : 0) },
        {
          id: 'counter_sprint',
          w: (attTeam.model === 'Contra-ataque' ? 32 : 12) + (freshWinger ? 8 : -6),
        },
        {
          id: 'tiki_taka',
          w: (attTeam.model === 'Posse de bola' ? 34 : 14) + (highOvrEdge ? 8 : 0) + (topPlaymaker.atributos.passe >= 78 ? 7 : 0),
        },
        {
          id: 'solo_dribble',
          w: 11 + (topDribbler.atributos.drible >= 80 ? 14 : 3) + (freshDribbler ? 6 : -8),
        },
        {
          id: 'high_press_steal',
          w: (attPostureInfo.lineShiftX >= 8 ? 22 : 7) + (attAvgStam >= 68 ? 8 : -6),
        },
        { id: 'diagonal_switch', w: 12 + (topPlaymaker.atributos.passe >= 75 ? 6 : 0) },
      ];

      const totalW = archWeights.reduce((s, a) => s + Math.max(1, a.w), 0);
      let aRoll = rng.next() * totalW;
      let archetype: PlayArchetype = 'tiki_taka';
      for (const item of archWeights) {
        aRoll -= Math.max(1, item.w);
        if (aRoll <= 0) {
          archetype = item.id;
          break;
        }
      }

      const builder = pickWeightedPlayer(attTeam, ['DEF', 'MEI'], rng, { trait: 'passe' });
      let creator = topPlaymaker;
      let shooter = topFinisher;
      const flankTop = rng.chance(0.5);
      const flankY = flankTop ? rng.range(7, 16) : rng.range(84, 93);
      const oppFlankY = flankTop ? rng.range(80, 91) : rng.range(9, 20);
      const goalX = homeHasBall ? 99 : 1;

      let p1Origin = { x: homeHasBall ? rng.range(26, 46) : rng.range(54, 74), y: rng.range(22, 78) };
      let p2Origin = { x: homeHasBall ? rng.range(58, 78) : rng.range(22, 42), y: rng.range(22, 78) };
      let shotOrigin = { x: homeHasBall ? rng.range(81, 93) : rng.range(7, 19), y: rng.range(28, 72) };

      let step1Type: 'pass' | 'dribble' = 'pass';
      let step1Text = '';
      let step2Type: 'pass' | 'cross' | 'dribble' = 'pass';
      let step2Text = '';
      let shotStyleBonus = 0;

      if (archetype === 'wing_cross') {
        creator = topWinger;
        shooter = topPhysical.id !== creator.id ? topPhysical : topFinisher;
        p1Origin = { x: homeHasBall ? rng.range(36, 54) : rng.range(46, 64), y: rng.range(32, 68) };
        p2Origin = { x: homeHasBall ? rng.range(78, 92) : rng.range(8, 22), y: flankY };
        shotOrigin = { x: homeHasBall ? rng.range(86, 94) : rng.range(6, 14), y: rng.range(36, 64) };
        step1Type = 'pass';
        step1Text = `${builder.nome} abre na ponta para a passagem em velocidade de ${creator.nome}.`;
        step2Type = 'cross';
        step2Text = `${creator.nome} encara a marcação na linha de fundo e cruza na medida para ${shooter.nome}!`;
      } else if (archetype === 'long_shot') {
        creator = topPlaymaker;
        shooter = topFinisher.id !== creator.id ? topFinisher : topDribbler;
        p1Origin = { x: homeHasBall ? rng.range(38, 56) : rng.range(44, 62), y: rng.range(25, 75) };
        p2Origin = { x: homeHasBall ? rng.range(62, 74) : rng.range(26, 38), y: rng.range(28, 72) };
        shotOrigin = { x: homeHasBall ? rng.range(71, 79) : rng.range(21, 29), y: rng.range(30, 70) };
        step1Type = 'pass';
        step1Text = `${builder.nome} encontra ${creator.nome} livre na intermediária ofensiva.`;
        step2Type = 'pass';
        step2Text = `${creator.nome} rola na meia-lua para ${shooter.nome} preparar o chute de longa distância!`;
      } else if (archetype === 'long_ball_pivot') {
        creator = topPhysical;
        shooter = pickWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, { trait: 'finalizacao', excludeId: creator.id });
        p1Origin = { x: homeHasBall ? rng.range(22, 38) : rng.range(62, 78), y: rng.range(26, 74) };
        p2Origin = { x: homeHasBall ? rng.range(72, 84) : rng.range(16, 28), y: rng.range(34, 66) };
        shotOrigin = { x: homeHasBall ? rng.range(82, 91) : rng.range(9, 18), y: rng.range(32, 68) };
        step1Type = 'pass';
        step1Text = `${builder.nome} faz ligação direta buscando o pivô aéreo de ${creator.nome}!`;
        step2Type = 'pass';
        step2Text = `${creator.nome} ganha pelo alto e ajeita de escorada para a chegada de ${shooter.nome}!`;
      } else if (archetype === 'counter_sprint') {
        creator = topWinger;
        shooter = topFinisher.id !== creator.id ? topFinisher : topWinger;
        p1Origin = { x: homeHasBall ? rng.range(24, 40) : rng.range(60, 76), y: rng.range(24, 76) };
        p2Origin = { x: homeHasBall ? rng.range(60, 76) : rng.range(24, 40), y: rng.range(20, 80) };
        shotOrigin = { x: homeHasBall ? rng.range(83, 93) : rng.range(7, 17), y: rng.range(30, 70) };
        step1Type = 'pass';
        step1Text = `Contra-ataque rápido do ${attTeam.club.nomeCurto}! ${builder.nome} aciona ${creator.nome} nas costas da zaga!`;
        step2Type = 'dribble';
        step2Text = `${creator.nome} dispara em velocidade e serve ${shooter.nome} cara a cara com a área!`;
        shotStyleBonus = 0.02;
      } else if (archetype === 'solo_dribble') {
        creator = topDribbler;
        shooter = topDribbler;
        p1Origin = { x: homeHasBall ? rng.range(42, 58) : rng.range(42, 58), y: flankY };
        p2Origin = { x: homeHasBall ? rng.range(64, 76) : rng.range(24, 36), y: flankTop ? 24 : 76 };
        shotOrigin = { x: homeHasBall ? rng.range(80, 90) : rng.range(10, 20), y: rng.range(34, 66) };
        step1Type = 'pass';
        step1Text = `${builder.nome} entrega no pé de ${creator.nome} para o duelo individual.`;
        step2Type = 'dribble';
        step2Text = `QUE JOGADA! ${creator.nome} limpa o marcador no drible curto e invade a área com perigo!`;
        shotStyleBonus = 0.015;
      } else if (archetype === 'high_press_steal') {
        creator = pickWeightedPlayer(attTeam, ['MEI', 'ATA'], rng, { trait: 'ritmo' });
        shooter = pickWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, { trait: 'finalizacao', excludeId: creator.id });
        p1Origin = { x: homeHasBall ? rng.range(62, 74) : rng.range(26, 38), y: rng.range(22, 78) };
        p2Origin = { x: homeHasBall ? rng.range(72, 82) : rng.range(18, 28), y: rng.range(28, 72) };
        shotOrigin = { x: homeHasBall ? rng.range(83, 92) : rng.range(8, 17), y: rng.range(32, 68) };
        step1Type = 'dribble';
        step1Text = `Pressão alta funciona! ${creator.nome} rouba a bola ainda na saída adversária!`;
        step2Type = 'pass';
        step2Text = `${creator.nome} aproveita a defesa desarrumada e aciona ${shooter.nome} em velocidade!`;
        shotStyleBonus = 0.015;
      } else if (archetype === 'diagonal_switch') {
        creator = topWinger;
        shooter = pickWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, { trait: 'finalizacao', excludeId: creator.id });
        p1Origin = { x: homeHasBall ? rng.range(44, 60) : rng.range(40, 56), y: oppFlankY };
        p2Origin = { x: homeHasBall ? rng.range(72, 84) : rng.range(16, 28), y: flankY };
        shotOrigin = { x: homeHasBall ? rng.range(82, 92) : rng.range(8, 18), y: rng.range(32, 68) };
        step1Type = 'pass';
        step1Text = `Bela inversão de jogo! ${builder.nome} vira a bola de lado a lado encontrando ${creator.nome} livre!`;
        step2Type = 'cross';
        step2Text = `${creator.nome} domina no corredor aberto e busca ${shooter.nome} infiltrando na área!`;
      } else {
        // tiki_taka
        creator = topPlaymaker;
        shooter = pickWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, { trait: 'finalizacao', excludeId: creator.id });
        p1Origin = { x: homeHasBall ? rng.range(44, 60) : rng.range(40, 56), y: rng.range(28, 72) };
        p2Origin = { x: homeHasBall ? rng.range(68, 80) : rng.range(20, 32), y: rng.range(30, 70) };
        shotOrigin = { x: homeHasBall ? rng.range(82, 92) : rng.range(8, 18), y: rng.range(33, 67) };
        step1Type = 'pass';
        step1Text = `${attTeam.club.nomeCurto} envolve no toque curto: ${builder.nome} tabela com ${creator.nome}.`;
        step2Type = 'pass';
        step2Text = `${creator.nome} enfia passe milimétrico entre os zagueiros deixando ${shooter.nome} na boa!`;
      }

      // Strictly spaced non-overlapping timestamps: Step 1 (6s) -> Step 2 (22s) -> Shot (38s) -> Corner (52s)
      if (builder.id !== creator.id || archetype === 'high_press_steal') {
        pushEvent({
          minuto: minute,
          segundo: 6,
          tipo: step1Type,
          lado: attSide,
          clubId: attTeam.club.id,
          playerId: archetype === 'high_press_steal' ? creator.id : builder.id,
          playerName: archetype === 'high_press_steal' ? creator.nome : builder.nome,
          secondaryPlayerId: creator.id,
          secondaryPlayerName: creator.nome,
          origem: p1Origin,
          destino: p2Origin,
          texto: step1Text,
        });
      }

      pushEvent({
        minuto: minute,
        segundo: 22,
        tipo: step2Type,
        lado: attSide,
        clubId: attTeam.club.id,
        playerId: creator.id,
        playerName: creator.nome,
        secondaryPlayerId: shooter.id,
        secondaryPlayerName: shooter.nome,
        origem: p2Origin,
        destino: shotOrigin,
        texto: step2Text,
      });

      // Calculate shot quality (xG) factoring stamina, tactical matchup & fatigue-driven upset potential
      const shooterStam = attTeam.stamina[shooter.id] ?? 80;
      const shooterStamMod = shooterStam < 58 ? 0.88 : shooterStam >= 82 ? 1.04 : 1.0;
      const distToGoal = Math.hypot(goalX - shotOrigin.x, 50 - shotOrigin.y);
      const baseXg = Math.max(0.022, Math.min(0.28, 0.168 - distToGoal * 0.0044 + shotStyleBonus));
      const skillMod =
        1 + (shooter.atributos.finalizacao - defSec.gk) * 0.0068 + (homeHasBall ? 0.055 : -0.035);
      const tacticalCounterEdge = getTacticalMatchupBonus(attTeam.model, defTeam.model);
      const fatigueAdvantage = Math.max(-20, Math.min(20, attAvgStam - defAvgStam));
      const directOrCounterBoost =
        attTeam.model === 'Contra-ataque' || attTeam.model === 'Bola longa' ? 0.08 : 0;
      const randomnessScale = Math.max(
        0.55,
        Math.min(
          1.45,
          1.0 +
            tacticalCounterEdge * 0.035 +
            (fatigueAdvantage / 100) * 0.75 +
            directOrCounterBoost
        )
      );
      const randomNoise = 1 + rng.range(-0.18, 0.18) * randomnessScale;
      const xg = Number(
        Math.max(0.02, Math.min(0.38, baseXg * skillMod * shooterStamMod * randomNoise)).toFixed(2)
      );

      attStats.finalizacoes += 1;
      attStats.xg = Number((attStats.xg + xg).toFixed(2));

      // Outcome resolution with scoreline-compression so goleadas stay rare and exciting
      const goalLeadDamp = attLead >= 3 ? 0.48 : attLead === 2 ? 0.68 : 1.0;
      const goalProb = Math.max(0.015, Math.min(0.34, xg * 0.84 * goalLeadDamp));
      const roll = rng.next();

      if (roll < goalProb) {
        attStats.finalizacoesNoGol += 1;
        if (homeHasBall) homeGoals += 1;
        else awayGoals += 1;
        adjustRating(attTeam, shooter.id, 1.3);
        if (creator.id !== shooter.id) adjustRating(attTeam, creator.id, 0.65);
        adjustRating(defTeam, gk.id, -0.35);

        shots.push({
          lado: attSide,
          x: shotOrigin.x,
          y: shotOrigin.y,
          xg,
          outcome: 'goal',
          playerName: shooter.nome,
          minuto: minute,
        });

        const goalLines =
          archetype === 'wing_cross'
            ? `GOOOOL DO ${attTeam.club.nomeCurto.toUpperCase()}! ${shooter.nome} sobe mais alto após cruzamento de ${creator.nome} e testa firme pro gol!`
            : archetype === 'long_shot'
              ? `GOLAÇO DE FORA DA ÁREA! ${shooter.nome} solta um foguete no ângulo sem chance para ${gk.nome}!`
              : archetype === 'solo_dribble'
                ? `GOOOOL DE PLACA! ${shooter.nome} finaliza com categoria após jogada individual genial!`
                : archetype === 'counter_sprint'
                  ? `GOOOOL EM CONTRA-ATAQUE! ${shooter.nome} conclui a disparada mortal do ${attTeam.club.nomeCurto}!`
                  : creator.id !== shooter.id
                    ? `GOOOOL DO ${attTeam.club.nomeCurto.toUpperCase()}! ${shooter.nome} recebe de ${creator.nome} e manda no cantinho de ${gk.nome}!`
                    : `GOOOOL DO ${attTeam.club.nomeCurto.toUpperCase()}! ${shooter.nome} acerta chute preciso para explodir a torcida!`;

        pushEvent({
          minuto: minute,
          segundo: 38,
          tipo: 'goal',
          lado: attSide,
          clubId: attTeam.club.id,
          playerId: shooter.id,
          playerName: shooter.nome,
          secondaryPlayerId: creator.id !== shooter.id ? creator.id : undefined,
          secondaryPlayerName: creator.id !== shooter.id ? creator.nome : undefined,
          origem: shotOrigin,
          destino: { x: goalX, y: rng.range(43, 57) },
          xg,
          texto: goalLines,
          isHighlight: true,
        });
      } else if (roll < goalProb + 0.052) {
        shots.push({
          lado: attSide,
          x: shotOrigin.x,
          y: shotOrigin.y,
          xg,
          outcome: 'post',
          playerName: shooter.nome,
          minuto: minute,
        });
        adjustRating(attTeam, shooter.id, 0.15);
        pushEvent({
          minuto: minute,
          segundo: 38,
          tipo: 'shot_post',
          lado: attSide,
          clubId: attTeam.club.id,
          playerId: shooter.id,
          playerName: shooter.nome,
          origem: shotOrigin,
          destino: { x: goalX, y: rng.chance(0.5) ? 42 : 58 },
          xg,
          texto: `NA TRAVE! ${shooter.nome} solta o pé e a bola explode no poste de ${gk.nome}!`,
          isHighlight: true,
        });
      } else if (roll < goalProb + 0.38) {
        attStats.finalizacoesNoGol += 1;
        defStats.defesas += 1;
        adjustRating(defTeam, gk.id, 0.44);
        adjustRating(attTeam, shooter.id, 0.12);
        shots.push({
          lado: attSide,
          x: shotOrigin.x,
          y: shotOrigin.y,
          xg,
          outcome: 'saved',
          playerName: shooter.nome,
          minuto: minute,
        });
        const saveTexts = [
          `MILAGRE DE ${gk.nome.toUpperCase()}! ${shooter.nome} finaliza à queima-roupa e o goleiro salva no reflexo!`,
          `DEFENDEU ${gk.nome}! Chute colocado de ${shooter.nome} buscado no canto!`,
          `Firme ${gk.nome}! ${shooter.nome} bate forte, mas o goleiro espalma para longe do perigo!`,
        ];
        pushEvent({
          minuto: minute,
          segundo: 38,
          tipo: 'shot_saved',
          lado: attSide,
          clubId: attTeam.club.id,
          playerId: shooter.id,
          playerName: shooter.nome,
          secondaryPlayerId: gk.id,
          secondaryPlayerName: gk.nome,
          origem: shotOrigin,
          destino: { x: homeHasBall ? 97 : 3, y: rng.range(44, 56) },
          xg,
          texto: saveTexts[Math.floor(rng.next() * saveTexts.length)],
          isHighlight: xg >= 0.18,
        });

        if (rng.chance(0.52)) {
          attStats.escanteios += 1;
          pushEvent({
            minuto: minute,
            segundo: 52,
            tipo: 'corner',
            lado: attSide,
            clubId: attTeam.club.id,
            playerId: creator.id,
            playerName: creator.nome,
            origem: { x: homeHasBall ? 98 : 2, y: rng.chance(0.5) ? 4 : 96 },
            destino: { x: homeHasBall ? 90 : 10, y: 50 },
            texto: `Escanteio para o ${attTeam.club.nomeCurto}: ${creator.nome} prepara o levantamento na área.`,
          });
        }
      } else {
        shots.push({
          lado: attSide,
          x: shotOrigin.x,
          y: shotOrigin.y,
          xg,
          outcome: 'off',
          playerName: shooter.nome,
          minuto: minute,
        });
        const missText =
          shooterStam < 58
            ? `${shooter.nome} já demonstra cansaço na perna de apoio e finaliza por cima do gol.`
            : archetype === 'long_shot'
              ? `${shooter.nome} solta a bomba de longe, mas a bola sobe demais e passa sobre o travessão.`
              : `${shooter.nome} busca o canto, mas a finalização tira tinta da trave e sai pela linha de fundo.`;
        pushEvent({
          minuto: minute,
          segundo: 38,
          tipo: 'shot_off',
          lado: attSide,
          clubId: attTeam.club.id,
          playerId: shooter.id,
          playerName: shooter.nome,
          origem: shotOrigin,
          destino: { x: goalX, y: rng.chance(0.5) ? rng.range(28, 39) : rng.range(61, 72) },
          xg,
          texto: missText,
        });
        if (rng.chance(0.32)) {
          attStats.escanteios += 1;
        }
      }
    } else {
      // Rich, varied fluid ball circulation & movement for BOTH teams driven by OVR, attributes, and stamina
      const p1 = pickWeightedPlayer(attTeam, ['DEF', 'MEI'], rng, { trait: 'passe' });
      const p2 = pickWeightedPlayer(attTeam, ['MEI', 'ATA'], rng, { trait: 'drible', excludeId: p1.id });
      const p3 = pickWeightedPlayer(attTeam, ['MEI', 'ATA', 'DEF'], rng, { trait: 'ritmo', excludeId: p2.id });
      const p1Stam = attTeam.stamina[p1.id] ?? 80;
      const p2Stam = attTeam.stamina[p2.id] ?? 80;

      const ox = homeHasBall ? rng.range(24, 56) : rng.range(44, 76);
      const oy = rng.range(16, 84);
      const wingY = attModelInfo.crossBias > 0.45
        ? (rng.chance(0.5) ? rng.range(8, 18) : rng.range(82, 92))
        : rng.range(16, 84);
      const mx = homeHasBall ? Math.min(78, ox + rng.range(10, 24)) : Math.max(22, ox - rng.range(10, 24));
      const variant = rng.int(0, 5);

      let firstType: 'pass' | 'dribble' = 'pass';
      let firstText = '';
      if (p1Stam < 56 && variant <= 1) {
        firstType = 'pass';
        firstText = `${p1.nome} cadencia o ritmo pelo cansaço e recua a posse com segurança para ${p2.nome}.`;
      } else if (variant === 0 || (p1.atributos.drible >= 78 && variant === 1)) {
        firstType = 'dribble';
        firstText = `${p1.nome} rompe a primeira linha em condução pelo ${attTeam.club.nomeCurto} e aciona ${p2.nome}.`;
      } else if (variant === 2 && attTeam.model === 'Bola longa') {
        firstType = 'pass';
        firstText = `${p1.nome} lança bola esticada pelo alto buscando o domínio de ${p2.nome}.`;
      } else if (variant === 3) {
        firstType = 'pass';
        firstText = `${p1.nome} inverte o corredor de jogo encontrando ${p2.nome} aberto na lateral.`;
      } else if (variant === 4) {
        firstType = 'pass';
        firstText = `Boa construção do ${attTeam.club.nomeCurto}: ${p1.nome} acha ${p2.nome} entre linhas.`;
      } else {
        firstType = 'pass';
        firstText = `${attTeam.club.nomeCurto} roda a posse com paciência: ${p1.nome} entrega para ${p2.nome}.`;
      }

      pushEvent({
        minuto: minute,
        segundo: 12,
        tipo: firstType,
        lado: attSide,
        clubId: attTeam.club.id,
        playerId: p1.id,
        playerName: p1.nome,
        secondaryPlayerId: p2.id,
        secondaryPlayerName: p2.nome,
        origem: { x: ox, y: oy },
        destino: { x: mx, y: wingY },
        texto: firstText,
      });

      // Chained Step 2 starting EXACTLY at { x: mx, y: wingY } so ball never teleports!
      if (minute % 2 === 1 && p2.id !== p3.id) {
        const dx = homeHasBall ? Math.min(84, mx + rng.range(6, 18)) : Math.max(16, mx - rng.range(6, 18));
        const dy = rng.range(18, 82);
        const secondType: 'pass' | 'dribble' = p2.atributos.drible >= 77 && p2Stam >= 65 && rng.chance(0.38) ? 'dribble' : 'pass';
        const secondText =
          secondType === 'dribble'
            ? `${p2.nome} ginga para cima do marcador e abre espaço para tabelar com ${p3.nome}.`
            : p2Stam < 58
              ? `${p2.nome} sente o ritmo intenso e toca rápido para ${p3.nome} manter a posse.`
              : `${p2.nome} faz tabela rápida com ${p3.nome} tentando infiltrar na defesa do ${defTeam.club.nomeCurto}.`;

        pushEvent({
          minuto: minute,
          segundo: 38,
          tipo: secondType,
          lado: attSide,
          clubId: attTeam.club.id,
          playerId: p2.id,
          playerName: p2.nome,
          secondaryPlayerId: p3.id,
          secondaryPlayerName: p3.nome,
          origem: { x: mx, y: wingY },
          destino: { x: dx, y: dy },
          texto: secondText,
        });
      }
    }
  }

  // Fulltime event
  pushEvent({
    minuto: totalMinutes,
    segundo: 55,
    tipo: 'fulltime',
    lado: 'neutral',
    origem: { x: 50, y: 50 },
    destino: { x: 50, y: 50 },
    texto: `FIM DE JOGO no ${home.club.estadio}! ${home.club.nomeCurto} ${homeGoals} x ${awayGoals} ${away.club.nomeCurto}.`,
    isHighlight: true,
  });

  // Finalize possession percentages
  const totalTicks = Math.max(1, homePossTicks + awayPossTicks);
  homeStats.posse = Math.round((homePossTicks / totalTicks) * 100);
  awayStats.posse = 100 - homeStats.posse;

  // Merge ratings & adjust slightly for win/clean sheet
  const allRatings: Record<string, number> = {};
  const applyEndBonus = (side: ActiveLineup, goalsFor: number, goalsAgainst: number) => {
    const winBonus = goalsFor > goalsAgainst ? 0.35 : goalsFor < goalsAgainst ? -0.25 : 0.05;
    const csBonus = goalsAgainst === 0 ? 0.3 : 0;
    for (const [id, r] of Object.entries(side.ratings)) {
      const p = [...input.homeSquad, ...input.awaySquad].find((pl) => pl.id === id);
      const isDefOrGk = p && (p.posicao === 'GOL' || p.posicao === 'ZAG' || p.posicao === 'LD' || p.posicao === 'LE');
      allRatings[id] = Number(
        Math.max(4.0, Math.min(9.9, r + winBonus + (isDefOrGk ? csBonus : 0))).toFixed(1)
      );
    }
  };
  applyEndBonus(home, homeGoals, awayGoals);
  applyEndBonus(away, awayGoals, homeGoals);

  // Pick Man of the Match
  let motmPlayerId = home.onPitch[0].id;
  let motmRating = 0;
  for (const [id, rating] of Object.entries(allRatings)) {
    if (rating > motmRating) {
      motmRating = rating;
      motmPlayerId = id;
    }
  }
  const motmPlayer = [...input.homeSquad, ...input.awaySquad].find((p) => p.id === motmPlayerId);

  // Stadium attendance & gate revenue based on stadium capacity, club commercial reality & standings importance
  const gate = computeMatchGateRevenue({
    homeClub: home.club,
    awayClub: away.club,
    homeRank: input.homeRank,
    awayRank: input.awayRank,
    roundNumber: input.roundNumber,
    competitionId: input.competitionId,
    stageLabel: input.stageLabel,
    multiplicadorBilheteria: input.config.multiplicadorBilheteria || 1,
    randomVariance: rng.range(-1, 1),
  });
  const publicoPresente = gate.publicoPresente;
  const bilheteriaEstimada = gate.bilheteriaEstimada;
  const custoManutencaoEstadio = gate.custoManutencaoEstadio;
  const cotaTvVisitante = computeAwayTvQuota({
    homeClub: home.club,
    awayClub: away.club,
    homeRank: input.homeRank,
    awayRank: input.awayRank,
    roundNumber: input.roundNumber,
    competitionId: input.competitionId,
    stageLabel: input.stageLabel,
    multiplicadorTv: input.config.multiplicadorTv || 1,
  });

  return {
    fixtureId: input.fixtureId,
    seed: input.seed,
    engineVersion: MATCH_ENGINE_VERSION,
    homeClubId: home.club.id,
    awayClubId: away.club.id,
    homeGoals,
    awayGoals,
    homeStats,
    awayStats,
    events,
    commands: recordedCommands,
    playerRatings: allRatings,
    motmPlayerId,
    motmPlayerName: motmPlayer?.nome ?? 'Destaque',
    motmRating,
    bilheteriaEstimada,
    custoManutencaoEstadio,
    publicoPresente,
    cotaTvVisitante,
    shots,
    heatmapPoints,
  };
}
