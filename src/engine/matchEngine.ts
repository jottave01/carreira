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
import {
  compareMatchCommands,
  generateStructuredEventNarration,
  sortMatchEventsChronologically,
  toMatchTotalSeconds,
} from './matchEvents';
import { aggregateMatchEvents } from './liveStats';
import {
  PlayLineupSnapshot,
  PlaySectorRatings,
  getLineupGoalkeeper,
  pickPlayWeightedPlayer,
  runStructuredPossessionPlay,
} from './matchPlayGenerator';

export const MATCH_ENGINE_VERSION = '2026.4.0';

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
  /** Second (0..59, inclusive) within `resimulateFromMinute` from which to re-simulate */
  resimulateFromSecond?: number;
  /** Current Brasileirão standings positions (1..20) & round (1..38) for realistic matchday attendance & gate revenue */
  homeRank?: number;
  awayRank?: number;
  roundNumber?: number;
  competitionId?: CompetitionId;
  stageLabel?: string;
}

interface ActiveLineup extends PlayLineupSnapshot {
  lastTacticChangeMin: number;
  lastSubMin: number;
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
    lastTacticChangeMin: -20,
    lastSubMin: -20,
  };
}

function computeSectors(lineup: ActiveLineup, rivalModel: GameModel, nivelBots = 76): PlaySectorRatings {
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

function adjustRating(lineup: PlayLineupSnapshot, playerId: string, delta: number) {
  const cur = lineup.ratings[playerId] ?? 6.3;
  lineup.ratings[playerId] = Math.max(3.5, Math.min(9.9, Number((cur + delta).toFixed(2))));
}

/**
 * Unified Authoritative Bot Coach AI (replaces old visual-only client overrides!).
 * Evaluates scoreline, time left, overall strength gap, red cards, fatigue, territorial pressure,
 * and squad composition, emitting real MatchCommands that mutate official match state & timeline.
 */
function decideBotInMatchAdjustment(params: {
  minute: number;
  lado: 'home' | 'away';
  own: ActiveLineup;
  opp: ActiveLineup;
  ownSec: PlaySectorRatings;
  oppSec: PlaySectorRatings;
  ownGoals: number;
  oppGoals: number;
  ownShots: number;
  oppShots: number;
  ownPossessionPct: number;
  nivelBots: number;
  rng: ReturnType<typeof createRng>;
}): MatchCommand[] {
  const {
    minute,
    lado,
    own,
    opp,
    ownSec,
    oppSec,
    ownGoals,
    oppGoals,
    ownShots,
    oppShots,
    ownPossessionPct,
    nivelBots,
    rng,
  } = params;

  const cmds: MatchCommand[] = [];
  const diff = ownGoals - oppGoals;
  const profile = getBotDifficultyProfile(nivelBots);
  const ovrGap = ownSec.overall - oppSec.overall;

  // Immediate tactical reaction triggers (e.g. own red card, trailing late, or checkpoint evaluation)
  const hasNewRedDisadvantage = own.sentOff.size > 0 && own.formation !== '5-3-2' && own.formation !== '4-1-4-1';
  const isCheckpoint = profile.inMatchCheckpoints.includes(minute);
  const tacticCooldownOk = minute - own.lastTacticChangeMin >= 9;

  if ((isCheckpoint || hasNewRedDisadvantage) && tacticCooldownOk) {
    let desiredFormation: FormationName = own.formation;
    let desiredModel: GameModel = own.model;
    let desiredPosture: LivePosture = own.posture;

    const activeAttackers = own.onPitch.filter(
      (p) => !own.sentOff.has(p.id) && (p.posicao === 'ATA' || p.posicao === 'PE' || p.posicao === 'PD')
    ).length;

    // 1. Suffered red card -> compact protective structure
    if (own.sentOff.size > 0) {
      if (diff > 0) {
        desiredFormation = '5-3-2';
        desiredModel = 'Contra-ataque';
        desiredPosture = 'Defender';
      } else if (diff < 0 && minute >= 65) {
        desiredFormation = '4-4-2';
        desiredModel = 'Contra-ataque';
        desiredPosture = 'Equilibrado';
      } else {
        desiredFormation = '4-1-4-1';
        desiredModel = 'Bola longa';
        desiredPosture = 'Defender';
      }
    }
    // 2. Trailing by 2+ -> throw numbers forward
    else if (diff <= -2 && minute >= 40) {
      desiredFormation = ovrGap >= -2 ? '3-4-3' : '4-3-3';
      desiredModel = activeAttackers >= 3 ? 'Jogada pelas pontas' : 'Chute de fora';
      desiredPosture = minute >= 62 ? 'Pressão' : 'Atacar';
    }
    // 3. Trailing by 1 late -> push up & chase equalizer
    else if (diff === -1 && minute >= (profile.nivelBots >= 80 ? 55 : 64)) {
      desiredFormation = rng.chance(0.55) ? '4-3-3' : '3-5-2';
      desiredModel = minute >= 74 ? 'Bola longa' : 'Jogada pelas pontas';
      desiredPosture = minute >= (profile.nivelBots >= 85 ? 70 : 76) ? 'Pressão' : 'Atacar';
    }
    // 4. Protecting a lead late -> drop block & manage tempo
    else if (diff >= 1 && minute >= (profile.nivelBots >= 80 ? 70 : 76)) {
      if (diff === 1) {
        desiredFormation = own.formation === '3-4-3' || own.formation === '4-3-3' ? '5-3-2' : '4-1-4-1';
        desiredModel = 'Contra-ataque';
        desiredPosture = 'Defender';
      } else {
        desiredFormation = '4-2-3-1';
        desiredModel = 'Posse de bola';
        desiredPosture = 'Equilibrado';
      }
    }
    // 5. Opponent suffered red card -> exploit numerical superiority
    else if (opp.sentOff.size > 0 && diff <= 0 && minute >= 30) {
      desiredFormation = '4-3-3';
      desiredModel = 'Posse de bola';
      desiredPosture = 'Atacar';
    }
    // 6. Heavy territorial pressure against us while tied
    else if (
      minute >= 35 &&
      diff === 0 &&
      profile.nivelBots >= 62 &&
      (ownPossessionPct <= 40 || oppShots >= ownShots + 4)
    ) {
      desiredFormation =
        own.formation === '3-4-3'
          ? '4-2-3-1'
          : own.formation === '4-3-3'
            ? '4-1-4-1'
            : own.formation;
      desiredModel = 'Contra-ataque';
      desiredPosture = 'Defender';
    }
    // 7. Strong home favorite deadlocked around 68'
    else if (diff === 0 && minute >= 66 && lado === 'home' && ovrGap >= 1.5 && profile.nivelBots >= 60) {
      desiredPosture = 'Atacar';
    }

    // Active tactical matchup scouting vs opponent's current GameModel
    if (profile.liveCounterTactics && own.sentOff.size === 0 && desiredPosture !== 'Defender') {
      const curEdge = getTacticalMatchupBonus(desiredModel, opp.model);
      if (curEdge < 0 || (diff <= 0 && curEdge === 0 && rng.chance(profile.counterScoutingRate * 0.65))) {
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

    if (
      desiredFormation !== own.formation ||
      desiredModel !== own.model ||
      desiredPosture !== own.posture
    ) {
      cmds.push({
        minuto: minute,
        lado,
        tipo: 'tactic',
        novaFormacao: desiredFormation !== own.formation ? desiredFormation : undefined,
        novoModelo: desiredModel !== own.model ? desiredModel : undefined,
        novaPostura: desiredPosture !== own.posture ? desiredPosture : undefined,
        source: 'bot_ai',
      });
    }
  }

  // Substitutions scaled by bot intelligence, fatigue, yellow-card protection & game state
  const subStartMin = profile.nivelBots >= 80 ? 52 : profile.nivelBots >= 60 ? 58 : 66;
  const subInterval = profile.nivelBots >= 85 ? 5 : 6;
  const canSubCooldown = minute - own.lastSubMin >= 4;
  if (
    minute >= subStartMin &&
    minute <= 88 &&
    own.subsUsed < profile.maxSubs &&
    canSubCooldown &&
    minute % subInterval === 0
  ) {
    let subOut: Player | null = null;

    if (profile.protectsYellowedDefenders && minute >= 58) {
      const bookedDefender = own.onPitch.find(
        (p) =>
          p.posicao !== 'GOL' &&
          !own.sentOff.has(p.id) &&
          own.yellowed.has(p.id) &&
          (p.posicao === 'ZAG' || p.posicao === 'LD' || p.posicao === 'LE' || p.posicao === 'VOL')
      );
      if (bookedDefender) subOut = bookedDefender;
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

    // Tactical chase/lock sub even if stamina isn't critical
    if (!subOut && minute >= 72 && (diff < 0 || diff >= 1)) {
      if (diff < 0) {
        subOut =
          own.onPitch.find(
            (p) => !own.sentOff.has(p.id) && (p.posicao === 'VOL' || p.posicao === 'MC')
          ) ?? null;
      } else {
        subOut =
          own.onPitch.find(
            (p) => !own.sentOff.has(p.id) && (p.posicao === 'PE' || p.posicao === 'PD' || p.posicao === 'ATA')
          ) ?? null;
      }
    }

    if (subOut && own.bench.length > 0) {
      const eligibleBench = own.bench
        .filter((b) => b.posicao !== 'GOL' && b.lesaoRodadas === 0 && b.suspensoRodadas === 0)
        .sort((a, b) => b.overall - a.overall);
      let replacement: Player | undefined;
      if (diff < 0 && minute >= 72) {
        replacement =
          eligibleBench.find((b) => b.posicao === 'ATA' || b.posicao === 'PE' || b.posicao === 'PD' || b.posicao === 'MEI') ??
          eligibleBench[0];
      } else if (diff > 0 && minute >= 74) {
        replacement =
          eligibleBench.find((b) => b.posicao === 'VOL' || b.posicao === 'ZAG' || b.posicao === 'LD' || b.posicao === 'LE') ??
          eligibleBench[0];
      } else {
        replacement =
          eligibleBench.find((b) => b.posicao === subOut!.posicao) ??
          eligibleBench.find((b) => b.posicoesSecundarias.includes(subOut!.posicao)) ??
          eligibleBench[0];
      }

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
 * Pure deterministic event-sourced Brasileirão Match Engine v2026.4.0.
 * Single Source of Truth: every goal, shot, pass, tackle, interception, foul, card, corner,
 * tactical change, substitution, shot map point, heatmap point, and match statistic
 * originates from the chronological sequence of authoritative MatchEvents.
 */
export function simulateMatch(input: MatchSimulationInput): MatchResult {
  const hasLockedHistory =
    Boolean(input.previousResult) &&
    typeof input.resimulateFromMinute === 'number' &&
    input.resimulateFromMinute >= 1;

  // When reconstructing from scratch with sub-minute commands (online sync / reload),
  // split cleanly at each unique sub-minute instant so past events match live incremental cuts 1:1.
  if (!hasLockedHistory && (input.commands ?? []).some((c) => (c.segundo ?? 0) > 0)) {
    const orderedCmds = [...(input.commands ?? [])].sort(compareMatchCommands);
    const firstSubMinIdx = orderedCmds.findIndex((c) => (c.segundo ?? 0) > 0);
    const baseCmds = orderedCmds.slice(0, firstSubMinIdx);
    let res = simulateMatch({ ...input, commands: baseCmds });
    const rest = orderedCmds.slice(firstSubMinIdx);
    const accCmds = [...baseCmds];
    let idx = 0;
    while (idx < rest.length) {
      const grpMin = rest[idx].minuto;
      const grpSec = rest[idx].segundo ?? 0;
      while (
        idx < rest.length &&
        rest[idx].minuto === grpMin &&
        (rest[idx].segundo ?? 0) === grpSec
      ) {
        accCmds.push(rest[idx]);
        idx += 1;
      }
      res = simulateMatch({
        ...input,
        commands: [...accCmds],
        previousResult: res,
        resimulateFromMinute: grpMin,
        resimulateFromSecond: grpSec,
      });
    }
    return res;
  }

  const cutMinute = hasLockedHistory
    ? Math.max(1, Math.min(120, Math.floor(input.resimulateFromMinute!)))
    : 1;
  const cutSecond = hasLockedHistory
    ? Math.max(0, Math.min(59, Math.floor(input.resimulateFromSecond ?? 0)))
    : 0;
  const cutTotalSec = toMatchTotalSeconds(cutMinute, cutSecond);

  let effectiveCutMinute = cutMinute;
  let effectiveCutSecond = cutSecond;
  let effectiveCutTotalSec = cutTotalSec;
  let keptEventsFromPrev: MatchEvent[] = [];

  if (hasLockedHistory && input.previousResult) {
    const prevOrdered = sortMatchEventsChronologically(input.previousResult.events);
    keptEventsFromPrev = prevOrdered.filter((ev) => {
      if (ev.tipo === 'fulltime') return false;
      const evSec = toMatchTotalSeconds(ev.minuto, ev.segundo);
      if (cutSecond < 59) {
        return evSec < cutTotalSec;
      }
      if (evSec > cutTotalSec) return false;
      if (
        ev.minuto === cutMinute &&
        (ev.segundo ?? 0) === 59 &&
        ev.tacticalChange?.source === 'human'
      ) {
        return false;
      }
      return true;
    });

    // Safe point: never sever an already-awarded penalty from its kick outcome
    if (
      keptEventsFromPrev.length > 0 &&
      keptEventsFromPrev[keptEventsFromPrev.length - 1].tipo === 'penalty_awarded'
    ) {
      const lastPen = keptEventsFromPrev[keptEventsFromPrev.length - 1];
      const penIdx = prevOrdered.findIndex((e) => e.id === lastPen.id);
      const paired = prevOrdered
        .slice(penIdx + 1)
        .find(
          (e) =>
            (lastPen.playId && e.playId === lastPen.playId) ||
            e.tipo === 'penalty_goal' ||
            e.tipo === 'penalty_missed'
        );
      if (paired) {
        keptEventsFromPrev.push(paired);
        effectiveCutMinute = Math.max(effectiveCutMinute, paired.minuto);
        effectiveCutSecond = Math.min(59, Math.max(0, (paired.segundo ?? 0) + 1));
        effectiveCutTotalSec = toMatchTotalSeconds(effectiveCutMinute, effectiveCutSecond);
      }
    }
  }

  const startMinute = hasLockedHistory ? effectiveCutMinute : 1;

  // Match-level deterministic header RNG (added time & attendance stay identical before/after live commands!)
  const headerRng = createRng(input.seed);
  const home = buildActiveLineup(input.homeClub, input.homeSquad);
  const away = buildActiveLineup(input.awayClub, input.awaySquad);

  let homeGoals = 0;
  let awayGoals = 0;
  let homeShotsCount = 0;
  let awayShotsCount = 0;
  let homePossSecRunning = 0;
  let awayPossSecRunning = 0;

  const events: MatchEvent[] = [];
  const recordedCommands: MatchCommand[] = [];

  const humanCommandsByMinute = new Map<number, MatchCommand[]>();
  const rawFutureCommands = (input.commands ?? [])
    .filter((cmd) => {
      if (!hasLockedHistory) return true;
      return toMatchTotalSeconds(cmd.minuto, cmd.segundo ?? 0) >= cutTotalSec;
    })
    .map((cmd) => {
      if (!hasLockedHistory) return cmd;
      const cmdTotalSec = toMatchTotalSeconds(cmd.minuto, cmd.segundo ?? 0);
      if (cmdTotalSec < effectiveCutTotalSec) {
        return {
          ...cmd,
          minuto: effectiveCutMinute,
          segundo: effectiveCutSecond,
        };
      }
      return cmd;
    })
    .sort(compareMatchCommands);

  for (const cmd of rawFutureCommands) {
    const arr = humanCommandsByMinute.get(cmd.minuto) ?? [];
    arr.push(cmd);
    humanCommandsByMinute.set(cmd.minuto, arr);
  }

  let seqCounter = 0;
  const pushEvent = (e: Omit<MatchEvent, 'id' | 'seq'>): MatchEvent => {
    seqCounter += 1;
    const ev: MatchEvent = {
      ...e,
      seq: seqCounter,
      id: `${input.fixtureId}_ev_${seqCounter}`,
    };
    events.push(ev);

    if (ev.possessionSide === 'home' && ev.possessionDurationSec) {
      homePossSecRunning += ev.possessionDurationSec;
    } else if (ev.possessionSide === 'away' && ev.possessionDurationSec) {
      awayPossSecRunning += ev.possessionDurationSec;
    }
    if (ev.statDelta?.shot) {
      if (ev.statDelta.side === 'home') homeShotsCount += ev.statDelta.shot;
      else awayShotsCount += ev.statDelta.shot;
    }
    return ev;
  };

  const applyCommand = (
    cmd: MatchCommand,
    secCursorRef: { sec: number },
    silent = false
  ) => {
    const resolveCmdSec = () => {
      if (typeof cmd.segundo === 'number' && Number.isFinite(cmd.segundo)) {
        const clamped = Math.max(secCursorRef.sec, Math.min(59, Math.floor(cmd.segundo)));
        secCursorRef.sec = clamped;
        return clamped;
      }
      const next = Math.min(58, (secCursorRef.sec += 2));
      return next;
    };

    const target = cmd.lado === 'home' ? home : away;
    if (cmd.tipo === 'tactic') {
      const changed =
        (cmd.novoModelo && cmd.novoModelo !== target.model) ||
        (cmd.novaFormacao && cmd.novaFormacao !== target.formation) ||
        (cmd.novaPostura && cmd.novaPostura !== target.posture);
      if (cmd.novoModelo) target.model = cmd.novoModelo;
      if (cmd.novaFormacao) target.formation = cmd.novaFormacao;
      if (cmd.novaPostura) target.posture = cmd.novaPostura;
      target.lastTacticChangeMin = cmd.minuto;
      recordedCommands.push(cmd);
      if (!silent && changed) {
        const sec = resolveCmdSec();
        const tacticalChange = {
          formation: cmd.novaFormacao ?? target.formation,
          model: cmd.novoModelo ?? target.model,
          posture: cmd.novaPostura ?? target.posture,
          source: cmd.source,
        };
        pushEvent({
          minuto: cmd.minuto,
          segundo: sec,
          tipo: 'tactic_change',
          playSubType: 'tactic_change',
          actionOutcome: 'applied',
          lado: cmd.lado,
          possessionSide: 'neutral',
          possessionDurationSec: 0,
          clubId: target.club.id,
          origem: { x: 50, y: 98 },
          destino: { x: 50, y: 98 },
          tacticalChange,
          texto: generateStructuredEventNarration('tactic_change', {
            clubName: target.club.nomeCurto,
            tacticalChange,
            seq: seqCounter + 1,
          }),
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
        const sec = resolveCmdSec();
        const tacticalChange = {
          swapSlotA: cmd.swapSlotA,
          swapSlotB: cmd.swapSlotB,
          playerOutId: pA.id,
          playerOutName: pA.nome,
          playerInId: pB.id,
          playerInName: pB.nome,
          source: cmd.source,
        };
        pushEvent({
          minuto: cmd.minuto,
          segundo: sec,
          tipo: 'swap_positions',
          playSubType: 'swap_positions',
          actionOutcome: 'applied',
          lado: cmd.lado,
          possessionSide: 'neutral',
          possessionDurationSec: 0,
          clubId: target.club.id,
          playerId: pA.id,
          playerName: pA.nome,
          secondaryPlayerId: pB.id,
          secondaryPlayerName: pB.nome,
          origem: { x: 50, y: 50 },
          destino: { x: 50, y: 50 },
          tacticalChange,
          texto: generateStructuredEventNarration('swap_positions', {
            clubName: target.club.nomeCurto,
            playerName: pA.nome,
            secondaryPlayerName: pB.nome,
            tacticalChange,
            seq: seqCounter + 1,
          }),
        });
      }
    } else if (
      cmd.tipo === 'substitution' &&
      cmd.playerOutId &&
      cmd.playerInId &&
      target.subsUsed < 5 &&
      !target.sentOff.has(cmd.playerOutId)
    ) {
      const outIdx = target.onPitch.findIndex((p) => p.id === cmd.playerOutId);
      const inIdx = target.bench.findIndex((p) => p.id === cmd.playerInId);
      if (outIdx !== -1 && inIdx !== -1) {
        const outPlayer = target.onPitch[outIdx];
        const inPlayer = target.bench[inIdx];
        const slot = FORMATIONS[target.formation].slots[outIdx];
        target.onPitch[outIdx] = inPlayer;
        target.bench.splice(inIdx, 1);
        target.subsUsed += 1;
        target.lastSubMin = cmd.minuto;
        target.stamina[inPlayer.id] = Math.max(85, inPlayer.condicaoFisica);
        target.ratings[inPlayer.id] = 6.4;
        recordedCommands.push(cmd);
        if (!silent) {
          const sec = resolveCmdSec();
          const slotCoord = slot
            ? {
                x: cmd.lado === 'home' ? slot.pitchX : 100 - slot.pitchX,
                y: cmd.lado === 'home' ? slot.pitchY : 100 - slot.pitchY,
              }
            : { x: cmd.lado === 'home' ? 42 : 58, y: 55 };
          const tacticalChange = {
            playerOutId: outPlayer.id,
            playerOutName: outPlayer.nome,
            playerInId: inPlayer.id,
            playerInName: inPlayer.nome,
            slotIndex: outIdx,
            positionAssigned: slot?.position,
            source: cmd.source,
          };
          pushEvent({
            minuto: cmd.minuto,
            segundo: sec,
            tipo: 'substitution',
            playSubType: 'substitution',
            actionOutcome: 'applied',
            lado: cmd.lado,
            possessionSide: 'neutral',
            possessionDurationSec: 0,
            clubId: target.club.id,
            playerId: inPlayer.id,
            playerName: inPlayer.nome,
            secondaryPlayerId: outPlayer.id,
            secondaryPlayerName: outPlayer.nome,
            origem: { x: cmd.lado === 'home' ? 46 : 54, y: 98 },
            destino: slotCoord,
            tacticalChange,
            texto: generateStructuredEventNarration('substitution', {
              clubName: target.club.nomeCurto,
              playerName: inPlayer.nome,
              secondaryPlayerName: outPlayer.nome,
              tacticalChange,
              seq: seqCounter + 1,
            }),
          });
        }
      }
    }
  };

  let alreadyHadKickoff = false;
  let alreadyHadHalftime = false;
  let alreadyHadSecondHalf = false;
  let alreadyHadAddedFirst = false;
  let alreadyHadAddedSecond = false;
  let playCounter = 0;

  if (hasLockedHistory && input.previousResult) {
    const prev = input.previousResult;
    const keptEvents = keptEventsFromPrev;
    events.push(...keptEvents);
    seqCounter = keptEvents.reduce((maxSeq, ev, i) => Math.max(maxSeq, ev.seq ?? i + 1), keptEvents.length);

    const seenPlayIds = new Set<string>();
    for (const ev of keptEvents) {
      if (ev.playId) seenPlayIds.add(ev.playId);
    }
    playCounter = seenPlayIds.size;

    const silentCursor = { sec: 0 };
    const priorPrevCmds = [...prev.commands]
      .filter((prevCmd) => {
        const cmdSec = toMatchTotalSeconds(prevCmd.minuto, prevCmd.segundo ?? 0);
        if (cutSecond < 59) {
          return cmdSec < cutTotalSec;
        }
        if (cmdSec > cutTotalSec) return false;
        if (
          prevCmd.source === 'human' &&
          prevCmd.minuto === cutMinute &&
          (prevCmd.segundo ?? 0) === 59
        ) {
          return false;
        }
        return true;
      })
      .sort(compareMatchCommands);
    for (const prevCmd of priorPrevCmds) {
      applyCommand(prevCmd, silentCursor, true);
    }

    for (const ev of keptEvents) {
      if (ev.tipo === 'kickoff') alreadyHadKickoff = true;
      if (ev.tipo === 'halftime') alreadyHadHalftime = true;
      if (ev.tipo === 'second_half') alreadyHadSecondHalf = true;
      if (ev.tipo === 'added_time' && ev.minuto <= 45) alreadyHadAddedFirst = true;
      if (ev.tipo === 'added_time' && ev.minuto >= 90) alreadyHadAddedSecond = true;

      if (ev.possessionSide === 'home' && ev.possessionDurationSec) {
        homePossSecRunning += ev.possessionDurationSec;
      } else if (ev.possessionSide === 'away' && ev.possessionDurationSec) {
        awayPossSecRunning += ev.possessionDurationSec;
      }
      if (ev.statDelta?.shot) {
        if (ev.statDelta.side === 'home') homeShotsCount += ev.statDelta.shot;
        else awayShotsCount += ev.statDelta.shot;
      }

      const team = ev.lado === 'home' ? home : away;
      const oppTeam = ev.lado === 'home' ? away : home;

      if (ev.tipo === 'goal' || ev.tipo === 'penalty_goal') {
        if (ev.lado === 'home') homeGoals += 1;
        else if (ev.lado === 'away') awayGoals += 1;
        if (ev.playerId) adjustRating(team, ev.playerId, 1.15);
        if (ev.secondaryPlayerId && ev.secondaryPlayerId !== ev.playerId) {
          adjustRating(team, ev.secondaryPlayerId, 0.55);
        }
      } else if (ev.tipo === 'shot_saved' || ev.playSubType === 'penalty_saved') {
        if (ev.secondaryPlayerId) adjustRating(oppTeam, ev.secondaryPlayerId, 0.4);
      } else if (ev.tipo === 'yellow_card' && ev.playerId) {
        team.yellowed.add(ev.playerId);
        adjustRating(team, ev.playerId, -0.35);
      } else if (ev.tipo === 'red_card' && ev.playerId) {
        team.sentOff.add(ev.playerId);
        adjustRating(team, ev.playerId, -1.6);
      } else if (ev.tipo === 'injury' && ev.playerId) {
        team.injured.add(ev.playerId);
      }
    }

    if (!alreadyHadKickoff && startMinute === 1) {
      alreadyHadKickoff = true;
      pushEvent({
        minuto: 1,
        segundo: 0,
        tipo: 'kickoff',
        playSubType: 'kickoff',
        actionOutcome: 'neutral',
        lado: 'home',
        possessionSide: 'home',
        possessionDurationSec: 2,
        clubId: home.club.id,
        origem: { x: 50, y: 50 },
        destino: { x: 46, y: 50 },
        texto: generateStructuredEventNarration('kickoff', {
          stadium: home.club.estadio,
          homeSigla: home.club.sigla,
          awaySigla: away.club.sigla,
        }),
        isHighlight: true,
      });
    }

    const elapsedMins = Math.max(0, startMinute - 1);
    const fatigueScaleInit = 0.65 + (input.config.intensidadeFadiga / 100) * 0.75;
    for (const side of [home, away]) {
      const mInfo = getSafeGameModelInfo(side.model);
      const pInfo = getSafePostureInfo(side.posture);
      const drainPerMin = 0.23 * mInfo.fatigueCost * pInfo.fatigueCost * fatigueScaleInit;
      for (const p of side.onPitch) {
        if (side.sentOff.has(p.id)) continue;
        const posMult = p.posicao === 'GOL' ? 0.25 : 1.0;
        const physResist = 1 - (p.atributos.fisico - 70) * 0.004;
        side.stamina[p.id] = Math.max(
          25,
          (side.stamina[p.id] ?? 80) - drainPerMin * elapsedMins * posMult * physResist
        );
      }
    }
  } else {
    alreadyHadKickoff = true;
    pushEvent({
      minuto: 1,
      segundo: 0,
      tipo: 'kickoff',
      playSubType: 'kickoff',
      actionOutcome: 'neutral',
      lado: 'home',
      possessionSide: 'home',
      possessionDurationSec: 2,
      clubId: home.club.id,
      origem: { x: 50, y: 50 },
      destino: { x: 46, y: 50 },
      texto: generateStructuredEventNarration('kickoff', {
        stadium: home.club.estadio,
        homeSigla: home.club.sigla,
        awaySigla: away.club.sigla,
      }),
      isHighlight: true,
    });
  }

  const addedFirstHalf = headerRng.int(1, 3);
  const addedSecondHalf = headerRng.int(3, 6);
  const gateVariance = headerRng.range(-1, 1);
  const fatigueScale = 0.65 + (input.config.intensidadeFadiga / 100) * 0.75;
  const cardScale = 0.65 + (input.config.rigorCartoes / 100) * 0.7;
  const injuryScale = (input.config.frequenciaLesoes / 100) * 0.0022;
  const totalMinutes = 90 + addedSecondHalf;

  for (let minute = startMinute; minute <= totalMinutes; minute++) {
    const isMidMinuteResume =
      hasLockedHistory &&
      minute === effectiveCutMinute &&
      (effectiveCutSecond > 0 || keptEventsFromPrev.some((e) => e.minuto === effectiveCutMinute));
    // Per-minute deterministic RNG ensures full reconstruction & tail recalculation stay 100% identical!
    const rng = createRng(((input.seed ^ Math.imul(minute, 2654435761)) >>> 0) || 1);
    // Strictly monotonic second cursor within every single minute
    const secRef = { sec: isMidMinuteResume ? effectiveCutSecond : minute === 1 ? 2 : 0 };

    if (minute === 45 && !alreadyHadAddedFirst && !isMidMinuteResume) {
      pushEvent({
        minuto: 45,
        segundo: 0,
        tempoExtra: addedFirstHalf,
        tipo: 'added_time',
        playSubType: 'added_time',
        actionOutcome: 'neutral',
        lado: 'neutral',
        possessionSide: 'neutral',
        possessionDurationSec: 0,
        origem: { x: 50, y: 50 },
        destino: { x: 50, y: 50 },
        texto: generateStructuredEventNarration('added_time', {
          tempoExtra: addedFirstHalf,
        }),
      });
      secRef.sec = 2;
    }

    if (minute === 46) {
      if (!alreadyHadHalftime) {
        pushEvent({
          minuto: 45,
          segundo: 58,
          tipo: 'halftime',
          playSubType: 'halftime',
          actionOutcome: 'neutral',
          lado: 'neutral',
          possessionSide: 'neutral',
          possessionDurationSec: 0,
          origem: { x: 50, y: 50 },
          destino: { x: 50, y: 50 },
          texto: generateStructuredEventNarration('halftime', {
            homeSigla: home.club.sigla,
            awaySigla: away.club.sigla,
            homeScore: homeGoals,
            awayScore: awayGoals,
          }),
          isHighlight: true,
        });
      }
      if (!alreadyHadSecondHalf) {
        for (const side of [home, away]) {
          for (const p of side.onPitch) {
            side.stamina[p.id] = Math.min(100, (side.stamina[p.id] ?? 75) + 4);
          }
        }
        pushEvent({
          minuto: 46,
          segundo: 0,
          tipo: 'second_half',
          playSubType: 'second_half',
          actionOutcome: 'neutral',
          lado: 'away',
          possessionSide: 'away',
          possessionDurationSec: 2,
          clubId: away.club.id,
          origem: { x: 50, y: 50 },
          destino: { x: 54, y: 50 },
          texto: generateStructuredEventNarration('second_half', {
            stadium: home.club.estadio,
            clubName: away.club.nomeCurto,
          }),
          isHighlight: true,
        });
        secRef.sec = Math.max(secRef.sec, 2);
      }
    }

    if (minute === 90 && !alreadyHadAddedSecond && !isMidMinuteResume) {
      pushEvent({
        minuto: 90,
        segundo: 0,
        tempoExtra: addedSecondHalf,
        tipo: 'added_time',
        playSubType: 'added_time',
        actionOutcome: 'neutral',
        lado: 'neutral',
        possessionSide: 'neutral',
        possessionDurationSec: 0,
        origem: { x: 50, y: 50 },
        destino: { x: 50, y: 50 },
        texto: generateStructuredEventNarration('added_time', {
          tempoExtra: addedSecondHalf,
        }),
      });
      secRef.sec = 2;
    }

    // 1. Human tactical/sub commands at exact minute/second instant
    const queuedHuman = humanCommandsByMinute.get(minute) ?? [];
    for (const cmd of queuedHuman) {
      applyCommand(cmd, secRef);
    }

    // Mid-minute continuation: preserve prior seconds of this minute, update stamina/sectors immediately,
    // and continue remaining seconds of the current minute under the new tactics & lineup.
    if (isMidMinuteResume) {
      const halftimeAlreadyBlew = minute === 45 && alreadyHadHalftime;
      if (halftimeAlreadyBlew) {
        continue;
      }

      const fracRemaining = Math.max(0, (60 - effectiveCutSecond) / 60);
      for (const side of [home, away]) {
        const mInfo = getSafeGameModelInfo(side.model);
        const pInfo = getSafePostureInfo(side.posture);
        const drainBase = 0.23 * mInfo.fatigueCost * pInfo.fatigueCost * fatigueScale * fracRemaining;
        for (const p of side.onPitch) {
          if (side.sentOff.has(p.id)) continue;
          const posMult = p.posicao === 'GOL' ? 0.25 : 1.0;
          const physResist = 1 - (p.atributos.fisico - 70) * 0.004;
          side.stamina[p.id] = Math.max(
            22,
            (side.stamina[p.id] ?? 80) - drainBase * posMult * physResist
          );
        }
      }

      const hSecMid = computeSectors(home, away.model, input.config.nivelBots);
      const aSecMid = computeSectors(away, home.model, input.config.nivelBots);

      if (secRef.sec <= 50) {
        const contSeed =
          (input.seed ^
            Math.imul(minute, 2654435761) ^
            Math.imul(effectiveCutSecond + 1, 2246822519) ^
            Math.imul(recordedCommands.length + 1, 3266489917)) >>>
          0;
        const contRng = createRng(contSeed || 1);

        const homeAdv = 3.1;
        const midDiff = hSecMid.mid + homeAdv * 0.55 - aSecMid.mid;
        const homePossProb = Math.max(0.28, Math.min(0.72, 0.505 + midDiff * 0.0115));
        const homeHasBall = contRng.chance(homePossProb);
        const attSide: 'home' | 'away' = homeHasBall ? 'home' : 'away';
        const attTeam = homeHasBall ? home : away;
        const defTeam = homeHasBall ? away : home;
        const attSec = homeHasBall ? hSecMid : aSecMid;
        const defSec = homeHasBall ? aSecMid : hSecMid;

        const homeModelInfo = getSafeGameModelInfo(home.model);
        const awayModelInfo = getSafeGameModelInfo(away.model);
        const homePostureInfo = getSafePostureInfo(home.posture);
        const awayPostureInfo = getSafePostureInfo(away.posture);
        const paceFactor =
          (homeModelInfo.tempoMod * homePostureInfo.tempoMod +
            awayModelInfo.tempoMod * awayPostureInfo.tempoMod) *
          0.5;
        const attLead = homeHasBall ? homeGoals - awayGoals : awayGoals - homeGoals;
        const gameStateChanceMod =
          attLead >= 3 ? 0.62 : attLead === 2 ? 0.78 : attLead <= -2 ? 1.12 : attLead === -1 ? 1.05 : 1.0;
        const attAvgStam =
          attTeam.onPitch.reduce((s, p) => s + (attTeam.stamina[p.id] ?? 80), 0) /
          Math.max(1, attTeam.onPitch.length);
        const staminaTempoMod = 0.88 + (attAvgStam / 100) * 0.22;
        const attackVsDef = attSec.att + (homeHasBall ? homeAdv * 0.58 : 0) - defSec.def;
        const chanceProb = Math.max(
          0.1,
          Math.min(
            0.295,
            (0.212 + attackVsDef * 0.0038) * paceFactor * gameStateChanceMod * staminaTempoMod
          )
        );
        const isChancePlay = contRng.chance(chanceProb);
        playCounter += 1;
        const playStartSec = Math.min(52, Math.max(secRef.sec + 2, 10));
        let lastEmitSec = secRef.sec;

        const playResult = runStructuredPossessionPlay({
          fixtureId: input.fixtureId,
          minute,
          secStart: playStartSec,
          playIndex: playCounter,
          attSide,
          attTeam,
          defTeam,
          attSec,
          defSec,
          attLead,
          homeAdv,
          isChancePlay,
          rng: contRng,
          emit: (args) => {
            const emitSec = Math.min(59, Math.max(lastEmitSec, Math.floor(args.segundo)));
            lastEmitSec = emitSec;
            const texto = generateStructuredEventNarration(args.tipo, {
              clubName: args.clubName,
              opponentName: args.opponentName,
              playSubType: args.playSubType,
              actionOutcome: args.actionOutcome,
              playerName: args.player?.nome,
              secondaryPlayerName: args.secondaryPlayer?.nome,
              seq: seqCounter + 1,
            });
            return pushEvent({
              playId: args.playId,
              playStep: args.playStep,
              minuto: args.minuto,
              segundo: emitSec,
              tipo: args.tipo,
              playSubType: args.playSubType,
              actionOutcome: args.actionOutcome,
              lado: args.lado,
              possessionSide: args.possessionSide,
              possessionDurationSec: args.possessionDurationSec,
              clubId: args.clubId,
              playerId: args.player?.id,
              playerName: args.player?.nome,
              secondaryPlayerId: args.secondaryPlayer?.id,
              secondaryPlayerName: args.secondaryPlayer?.nome,
              origem: args.origem,
              destino: args.destino,
              actorStart: args.actorStart,
              actorEnd: args.actorEnd,
              receiverStart: args.receiverStart,
              receiverEnd: args.receiverEnd,
              ballHeightPeak: args.ballHeightPeak,
              ballCurve: args.ballCurve,
              shotOutcome: args.shotOutcome,
              statDelta: args.statDelta,
              xg: args.xg,
              isHighlight: args.isHighlight,
              texto,
            });
          },
          onGoal: (side) => {
            if (side === 'home') homeGoals += 1;
            else awayGoals += 1;
          },
          onAdjustRating: (team, pid, delta) => adjustRating(team, pid, delta),
        });
        secRef.sec = Math.min(59, Math.max(lastEmitSec, playResult.endSec));
      }
      continue;
    }

    // 2. Live sector ratings & stamina drain
    for (const side of [home, away]) {
      const mInfo = getSafeGameModelInfo(side.model);
      const pInfo = getSafePostureInfo(side.posture);
      const drainBase = 0.23 * mInfo.fatigueCost * pInfo.fatigueCost * fatigueScale;
      for (const p of side.onPitch) {
        if (side.sentOff.has(p.id)) continue;
        const posMult = p.posicao === 'GOL' ? 0.25 : 1.0;
        const physResist = 1 - (p.atributos.fisico - 70) * 0.004;
        side.stamina[p.id] = Math.max(
          22,
          (side.stamina[p.id] ?? 80) - drainBase * posMult * physResist
        );
      }
    }

    const hSecPre = computeSectors(home, away.model, input.config.nivelBots);
    const aSecPre = computeSectors(away, home.model, input.config.nivelBots);
    const totalPossRunning = Math.max(1, homePossSecRunning + awayPossSecRunning);
    const homePossPctNow = Math.round((homePossSecRunning / totalPossRunning) * 100);

    // 3. Authoritative Bot Live AI (emits real MatchCommands & timeline events)
    if (input.enableBotLiveAI !== false) {
      if (home.isBot) {
        const botCmds = decideBotInMatchAdjustment({
          minute,
          lado: 'home',
          own: home,
          opp: away,
          ownSec: hSecPre,
          oppSec: aSecPre,
          ownGoals: homeGoals,
          oppGoals: awayGoals,
          ownShots: homeShotsCount,
          oppShots: awayShotsCount,
          ownPossessionPct: homePossPctNow,
          nivelBots: input.config.nivelBots,
          rng,
        });
        botCmds.forEach((cmd) => applyCommand(cmd, secRef));
      }
      if (away.isBot) {
        const botCmds = decideBotInMatchAdjustment({
          minute,
          lado: 'away',
          own: away,
          opp: home,
          ownSec: aSecPre,
          oppSec: hSecPre,
          ownGoals: awayGoals,
          oppGoals: homeGoals,
          ownShots: awayShotsCount,
          oppShots: homeShotsCount,
          ownPossessionPct: 100 - homePossPctNow,
          nivelBots: input.config.nivelBots,
          rng,
        });
        botCmds.forEach((cmd) => applyCommand(cmd, secRef));
      }
    }

    const hSec = computeSectors(home, away.model, input.config.nivelBots);
    const aSec = computeSectors(away, home.model, input.config.nivelBots);

    // 4. Possession ownership roll for this minute
    const homeAdv = 3.1;
    const midDiff = hSec.mid + homeAdv * 0.55 - aSec.mid;
    const homePossProb = Math.max(0.28, Math.min(0.72, 0.505 + midDiff * 0.0115));

    const homeHasBall = rng.chance(homePossProb);
    const attSide: 'home' | 'away' = homeHasBall ? 'home' : 'away';
    const defSide: 'home' | 'away' = homeHasBall ? 'away' : 'home';
    const attTeam = homeHasBall ? home : away;
    const defTeam = homeHasBall ? away : home;
    const attSec = homeHasBall ? hSec : aSec;
    const defSec = homeHasBall ? aSec : hSec;

    const actX = homeHasBall ? rng.range(38, 86) : rng.range(14, 62);
    const actY = rng.range(14, 86);

    // 5. Injury check (Strictly advances secRef so injury + emergency auto-sub are strictly ordered)
    if (rng.chance(injuryScale)) {
      const victim = pickPlayWeightedPlayer(attTeam, ['DEF', 'MEI', 'ATA'], rng);
      if (victim && !attTeam.injured.has(victim.id) && !attTeam.sentOff.has(victim.id)) {
        attTeam.injured.add(victim.id);
        secRef.sec = Math.min(54, Math.max(secRef.sec + 4, rng.int(10, 26)));
        pushEvent({
          minuto: minute,
          segundo: secRef.sec,
          tipo: 'injury',
          playSubType: 'injury',
          actionOutcome: 'neutral',
          lado: attSide,
          possessionSide: 'neutral',
          possessionDurationSec: 0,
          clubId: attTeam.club.id,
          playerId: victim.id,
          playerName: victim.nome,
          origem: { x: actX, y: actY },
          destino: { x: actX, y: actY },
          texto: generateStructuredEventNarration('injury', {
            clubSigla: attTeam.club.sigla,
            playerName: victim.nome,
          }),
        });
        if (attTeam.subsUsed < 5 && attTeam.bench.length > 0) {
          const rep =
            attTeam.bench.find((b) => b.posicao === victim.posicao) ?? attTeam.bench[0];
          if (rep) {
            applyCommand(
              {
                minuto: minute,
                lado: attSide,
                tipo: 'substitution',
                playerOutId: victim.id,
                playerInId: rep.id,
                source: 'bot_ai',
              },
              secRef
            );
          }
        }
      }
    }

    // 6. Foul / Card / Penalty chain (every counted foul emits an event at monotonic secCursor!)
    const defAvgStam =
      defTeam.onPitch.reduce((s, p) => s + (defTeam.stamina[p.id] ?? 80), 0) /
      Math.max(1, defTeam.onPitch.length);
    const tiredFoulBoost = defAvgStam < 60 ? 1.12 : 1.0;
    const foulProb = 0.265 * cardScale * tiredFoulBoost;

    if (rng.chance(foulProb)) {
      const fouler = pickPlayWeightedPlayer(defTeam, ['DEF', 'MEI'], rng, {
        cautiousYellowed: true,
      });
      const fouled = pickPlayWeightedPlayer(attTeam, ['MEI', 'ATA'], rng, {
        trait: 'drible',
      });

      const fx = homeHasBall ? rng.range(48, 88) : rng.range(12, 52);
      const fy = rng.range(18, 82);
      const inBox =
        (homeHasBall && fx >= 83 && fy >= 24 && fy <= 76) ||
        (!homeHasBall && fx <= 17 && fy >= 24 && fy <= 76);

      secRef.sec = Math.min(54, secRef.sec + rng.int(4, 8));
      const yellowRoll = rng.next();
      const alreadyYellowed = defTeam.yellowed.has(fouler.id);
      const effectiveYellowThreshold = alreadyYellowed
        ? 0.068 * cardScale
        : 0.165 * cardScale;
      const defRedsNow = defTeam.sentOff.size;

      if (yellowRoll < effectiveYellowThreshold) {
        if (alreadyYellowed) {
          defTeam.sentOff.add(fouler.id);
          adjustRating(defTeam, fouler.id, -1.6);
          pushEvent({
            minuto: minute,
            segundo: secRef.sec,
            tipo: 'red_card',
            playSubType: 'red_card',
            actionOutcome: 'foul',
            lado: defSide,
            possessionSide: attSide,
            possessionDurationSec: 3,
            clubId: defTeam.club.id,
            playerId: fouler.id,
            playerName: fouler.nome,
            secondaryPlayerId: fouled.id,
            secondaryPlayerName: fouled.nome,
            origem: { x: fx, y: fy },
            destino: { x: fx, y: fy },
            statDelta: { side: defSide, foul: 1, redCard: 1 },
            texto: generateStructuredEventNarration('red_card', {
              clubName: defTeam.club.nomeCurto,
              playerName: fouler.nome,
              secondaryPlayerName: fouled.nome,
              playSubType: 'red_card',
            }),
            isHighlight: true,
          });
        } else {
          defTeam.yellowed.add(fouler.id);
          adjustRating(defTeam, fouler.id, -0.35);
          pushEvent({
            minuto: minute,
            segundo: secRef.sec,
            tipo: 'yellow_card',
            playSubType: 'yellow_card',
            actionOutcome: 'foul',
            lado: defSide,
            possessionSide: attSide,
            possessionDurationSec: 3,
            clubId: defTeam.club.id,
            playerId: fouler.id,
            playerName: fouler.nome,
            secondaryPlayerId: fouled.id,
            secondaryPlayerName: fouled.nome,
            origem: { x: fx, y: fy },
            destino: { x: fx, y: fy },
            statDelta: { side: defSide, foul: 1, yellowCard: 1 },
            texto: generateStructuredEventNarration('yellow_card', {
              clubName: defTeam.club.sigla,
              playerName: fouler.nome,
              secondaryPlayerName: fouled.nome,
              playSubType: 'yellow_card',
            }),
          });
        }
      } else if (yellowRoll > 0.9978 && defRedsNow === 0) {
        defTeam.sentOff.add(fouler.id);
        adjustRating(defTeam, fouler.id, -1.9);
        pushEvent({
          minuto: minute,
          segundo: secRef.sec,
          tipo: 'red_card',
          playSubType: 'red_card',
          actionOutcome: 'foul',
          lado: defSide,
          possessionSide: attSide,
          possessionDurationSec: 3,
          clubId: defTeam.club.id,
          playerId: fouler.id,
          playerName: fouler.nome,
          secondaryPlayerId: fouled.id,
          secondaryPlayerName: fouled.nome,
          origem: { x: fx, y: fy },
          destino: { x: fx, y: fy },
          statDelta: { side: defSide, foul: 1, redCard: 1 },
          texto: generateStructuredEventNarration('red_card', {
            clubName: defTeam.club.nomeCurto,
            playerName: fouler.nome,
            secondaryPlayerName: fouled.nome,
            playSubType: 'red_card',
          }),
          isHighlight: true,
        });
      } else {
        // Every non-card foul emits an authoritative foul event so live/final foul counts are 100% 1:1
        pushEvent({
          minuto: minute,
          segundo: secRef.sec,
          tipo: 'foul',
          playSubType: 'foul_tactical',
          actionOutcome: 'foul',
          lado: defSide,
          possessionSide: attSide,
          possessionDurationSec: 3,
          clubId: defTeam.club.id,
          playerId: fouler.id,
          playerName: fouler.nome,
          secondaryPlayerId: fouled.id,
          secondaryPlayerName: fouled.nome,
          origem: { x: fx, y: fy },
          destino: { x: fx, y: fy },
          statDelta: { side: defSide, foul: 1 },
          texto: generateStructuredEventNarration('foul', {
            clubName: defTeam.club.sigla,
            playerName: fouler.nome,
            secondaryPlayerName: fouled.nome,
            playSubType: 'foul_tactical',
          }),
        });
      }

      if (inBox && rng.chance(0.095)) {
        playCounter += 1;
        const penPlayId = `${input.fixtureId}_p_${minute}_${playCounter}`;
        const taker = pickPlayWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, {
          trait: 'finalizacao',
        });
        const gk = getLineupGoalkeeper(defTeam);
        const penX = homeHasBall ? 89 : 11;
        const goalX = homeHasBall ? 99 : 1;

        secRef.sec = Math.min(52, secRef.sec + 6);
        pushEvent({
          playId: penPlayId,
          playStep: 1,
          minuto: minute,
          segundo: secRef.sec,
          tipo: 'penalty_awarded',
          playSubType: 'penalty_setup',
          actionOutcome: 'foul',
          lado: attSide,
          possessionSide: attSide,
          possessionDurationSec: 4,
          clubId: attTeam.club.id,
          playerId: taker.id,
          playerName: taker.nome,
          secondaryPlayerId: gk.id,
          secondaryPlayerName: gk.nome,
          origem: { x: penX, y: 50 },
          destino: { x: penX, y: 50 },
          texto: generateStructuredEventNarration('penalty_awarded', {
            clubName: attTeam.club.nomeCurto,
            playerName: taker.nome,
            playSubType: 'penalty_setup',
          }),
          isHighlight: true,
        });

        secRef.sec = Math.min(58, secRef.sec + 8);
        const penConv = 0.74 + (taker.atributos.finalizacao - gk.atributos.goleiro) * 0.004;
        if (rng.chance(Math.max(0.55, Math.min(0.9, penConv)))) {
          homeHasBall ? (homeGoals += 1) : (awayGoals += 1);
          adjustRating(attTeam, taker.id, 1.15);
          adjustRating(defTeam, gk.id, -0.2);
          const destY = rng.chance(0.5) ? 45 : 55;
          pushEvent({
            playId: penPlayId,
            playStep: 2,
            minuto: minute,
            segundo: secRef.sec,
            tipo: 'penalty_goal',
            playSubType: 'penalty_goal',
            actionOutcome: 'goal',
            lado: attSide,
            possessionSide: attSide,
            possessionDurationSec: 4,
            clubId: attTeam.club.id,
            playerId: taker.id,
            playerName: taker.nome,
            secondaryPlayerId: gk.id,
            secondaryPlayerName: gk.nome,
            origem: { x: penX, y: 50 },
            destino: { x: goalX, y: destY },
            shotOutcome: 'goal',
            ballHeightPeak: 1.5,
            xg: 0.76,
            statDelta: { side: attSide, shot: 1, shotOnTarget: 1, goal: 1, xg: 0.76 },
            texto: generateStructuredEventNarration('penalty_goal', {
              clubName: attTeam.club.nomeCurto,
              playerName: taker.nome,
              secondaryPlayerName: gk.nome,
              playSubType: 'penalty_goal',
            }),
            isHighlight: true,
          });
        } else {
          const isSavedPenalty = rng.chance(0.76);
          if (isSavedPenalty) {
            adjustRating(defTeam, gk.id, 0.95);
            adjustRating(attTeam, taker.id, -0.7);
            pushEvent({
              playId: penPlayId,
              playStep: 2,
              minuto: minute,
              segundo: secRef.sec,
              tipo: 'penalty_missed',
              playSubType: 'penalty_saved',
              actionOutcome: 'saved',
              lado: attSide,
              possessionSide: defSide,
              possessionDurationSec: 4,
              clubId: attTeam.club.id,
              playerId: taker.id,
              playerName: taker.nome,
              secondaryPlayerId: gk.id,
              secondaryPlayerName: gk.nome,
              origem: { x: penX, y: 50 },
              destino: { x: homeHasBall ? 97 : 3, y: 47 },
              shotOutcome: 'saved',
              ballHeightPeak: 1.4,
              xg: 0.76,
              statDelta: {
                side: attSide,
                shot: 1,
                shotOnTarget: 1,
                xg: 0.76,
                saveSide: defSide,
                save: 1,
                saveGkId: gk.id,
              },
              texto: generateStructuredEventNarration('penalty_missed', {
                clubName: attTeam.club.nomeCurto,
                playerName: taker.nome,
                secondaryPlayerName: gk.nome,
                playSubType: 'penalty_saved',
              }),
              isHighlight: true,
            });
          } else {
            adjustRating(attTeam, taker.id, -0.75);
            pushEvent({
              playId: penPlayId,
              playStep: 2,
              minuto: minute,
              segundo: secRef.sec,
              tipo: 'penalty_missed',
              playSubType: 'penalty_missed_wide',
              actionOutcome: 'off_target',
              lado: attSide,
              possessionSide: defSide,
              possessionDurationSec: 4,
              clubId: attTeam.club.id,
              playerId: taker.id,
              playerName: taker.nome,
              secondaryPlayerId: gk.id,
              secondaryPlayerName: gk.nome,
              origem: { x: penX, y: 50 },
              destino: { x: goalX, y: 37 },
              shotOutcome: 'off',
              ballHeightPeak: 2.3,
              xg: 0.76,
              statDelta: { side: attSide, shot: 1, shotOnTarget: 0, xg: 0.76 },
              texto: generateStructuredEventNarration('penalty_missed', {
                clubName: attTeam.club.nomeCurto,
                playerName: taker.nome,
                secondaryPlayerName: gk.nome,
                playSubType: 'penalty_missed_wide',
              }),
              isHighlight: true,
            });
          }
        }
        continue;
      }
    }

    // 7. Chance Creation vs Organized Build-Up / Defensive Intervention Chain
    const homeModelInfo = getSafeGameModelInfo(home.model);
    const awayModelInfo = getSafeGameModelInfo(away.model);
    const homePostureInfo = getSafePostureInfo(home.posture);
    const awayPostureInfo = getSafePostureInfo(away.posture);
    const paceFactor =
      (homeModelInfo.tempoMod * homePostureInfo.tempoMod +
        awayModelInfo.tempoMod * awayPostureInfo.tempoMod) *
      0.5;

    const attLead = homeHasBall ? homeGoals - awayGoals : awayGoals - homeGoals;
    const gameStateChanceMod =
      attLead >= 3 ? 0.62 : attLead === 2 ? 0.78 : attLead <= -2 ? 1.12 : attLead === -1 ? 1.05 : 1.0;

    const attAvgStam =
      attTeam.onPitch.reduce((s, p) => s + (attTeam.stamina[p.id] ?? 80), 0) /
      Math.max(1, attTeam.onPitch.length);
    const staminaTempoMod = 0.88 + (attAvgStam / 100) * 0.22;

    const attackVsDef = attSec.att + (homeHasBall ? homeAdv * 0.58 : 0) - defSec.def;
    const chanceProb = Math.max(
      0.1,
      Math.min(
        0.295,
        (0.212 + attackVsDef * 0.0038) * paceFactor * gameStateChanceMod * staminaTempoMod
      )
    );

    const isChancePlay = rng.chance(chanceProb);
    playCounter += 1;
    const playStartSec = Math.min(48, Math.max(secRef.sec + 2, 10));

    const playResult = runStructuredPossessionPlay({
      fixtureId: input.fixtureId,
      minute,
      secStart: playStartSec,
      playIndex: playCounter,
      attSide,
      attTeam,
      defTeam,
      attSec,
      defSec,
      attLead,
      homeAdv,
      isChancePlay,
      rng,
      emit: (args) => {
        const texto = generateStructuredEventNarration(args.tipo, {
          clubName: args.clubName,
          opponentName: args.opponentName,
          playSubType: args.playSubType,
          actionOutcome: args.actionOutcome,
          playerName: args.player?.nome,
          secondaryPlayerName: args.secondaryPlayer?.nome,
          seq: seqCounter + 1,
        });
        return pushEvent({
          playId: args.playId,
          playStep: args.playStep,
          minuto: args.minuto,
          segundo: args.segundo,
          tipo: args.tipo,
          playSubType: args.playSubType,
          actionOutcome: args.actionOutcome,
          lado: args.lado,
          possessionSide: args.possessionSide,
          possessionDurationSec: args.possessionDurationSec,
          clubId: args.clubId,
          playerId: args.player?.id,
          playerName: args.player?.nome,
          secondaryPlayerId: args.secondaryPlayer?.id,
          secondaryPlayerName: args.secondaryPlayer?.nome,
          origem: args.origem,
          destino: args.destino,
          actorStart: args.actorStart,
          actorEnd: args.actorEnd,
          receiverStart: args.receiverStart,
          receiverEnd: args.receiverEnd,
          ballHeightPeak: args.ballHeightPeak,
          ballCurve: args.ballCurve,
          shotOutcome: args.shotOutcome,
          statDelta: args.statDelta,
          xg: args.xg,
          isHighlight: args.isHighlight,
          texto,
        });
      },
      onGoal: (side) => {
        if (side === 'home') homeGoals += 1;
        else awayGoals += 1;
      },
      onAdjustRating: (team, pid, delta) => adjustRating(team, pid, delta),
    });

    secRef.sec = playResult.endSec;
  }

  // Fulltime event
  pushEvent({
    minuto: totalMinutes,
    segundo: 58,
    tipo: 'fulltime',
    playSubType: 'fulltime',
    actionOutcome: 'neutral',
    lado: 'neutral',
    possessionSide: 'neutral',
    possessionDurationSec: 0,
    origem: { x: 50, y: 50 },
    destino: { x: 50, y: 50 },
    texto: generateStructuredEventNarration('fulltime', {
      stadium: home.club.estadio,
      homeSigla: home.club.sigla,
      awaySigla: away.club.sigla,
      homeScore: homeGoals,
      awayScore: awayGoals,
    }),
    isHighlight: true,
  });

  // Ensure canonical chronological ordering invariant across all events
  const orderedEvents = sortMatchEventsChronologically(events);

  // SINGLE SOURCE OF TRUTH: derive ALL team stats, player stats, shots & heatmap strictly from orderedEvents!
  const aggregated = aggregateMatchEvents(orderedEvents, {
    homeClubId: home.club.id,
    awayClubId: away.club.id,
    isFinished: true,
  });

  // Merge ratings with end-of-match clean-sheet / result bonus
  const allRatings: Record<string, number> = {};
  const applyEndBonus = (side: ActiveLineup, goalsFor: number, goalsAgainst: number) => {
    const winBonus = goalsFor > goalsAgainst ? 0.35 : goalsFor < goalsAgainst ? -0.25 : 0.05;
    const csBonus = goalsAgainst === 0 ? 0.3 : 0;
    for (const [id, r] of Object.entries(side.ratings)) {
      const p = [...input.homeSquad, ...input.awaySquad].find((pl) => pl.id === id);
      const isDefOrGk =
        p &&
        (p.posicao === 'GOL' ||
          p.posicao === 'ZAG' ||
          p.posicao === 'LD' ||
          p.posicao === 'LE');
      allRatings[id] = Number(
        Math.max(4.0, Math.min(9.9, r + winBonus + (isDefOrGk ? csBonus : 0))).toFixed(1)
      );
    }
  };
  applyEndBonus(home, aggregated.homeGoals, aggregated.awayGoals);
  applyEndBonus(away, aggregated.awayGoals, aggregated.homeGoals);

  let motmPlayerId = home.onPitch[0].id;
  let motmRating = 0;
  for (const [id, rating] of Object.entries(allRatings)) {
    if (rating > motmRating) {
      motmRating = rating;
      motmPlayerId = id;
    }
  }
  const motmPlayer = [...input.homeSquad, ...input.awaySquad].find(
    (p) => p.id === motmPlayerId
  );

  const gate = computeMatchGateRevenue({
    homeClub: home.club,
    awayClub: away.club,
    homeRank: input.homeRank,
    awayRank: input.awayRank,
    roundNumber: input.roundNumber,
    competitionId: input.competitionId,
    stageLabel: input.stageLabel,
    multiplicadorBilheteria: input.config.multiplicadorBilheteria || 1,
    randomVariance: gateVariance,
  });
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
    homeGoals: aggregated.homeGoals,
    awayGoals: aggregated.awayGoals,
    homeStats: aggregated.homeStats,
    awayStats: aggregated.awayStats,
    events: orderedEvents,
    commands: recordedCommands,
    playerRatings: allRatings,
    playerMatchStats: aggregated.playerMatchStats,
    motmPlayerId,
    motmPlayerName: motmPlayer?.nome ?? 'Destaque',
    motmRating,
    bilheteriaEstimada: gate.bilheteriaEstimada,
    custoManutencaoEstadio: gate.custoManutencaoEstadio,
    publicoPresente: gate.publicoPresente,
    cotaTvVisitante,
    shots: aggregated.shots,
    heatmapPoints: aggregated.heatmapPoints,
  };
}
