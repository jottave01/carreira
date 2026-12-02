import {
  Club,
  FormationName,
  GameModel,
  LivePosture,
  MatchEvent,
  MatchEventActionOutcome,
  MatchEventStatDelta,
  MatchEventType,
  MatchPlaySubType,
  PitchCoord,
  Player,
} from '../types/domain';
import { FORMATIONS, GAME_MODEL_INFO, LIVE_POSTURE_INFO, getTacticalMatchupBonus } from './formations';
import { generateStructuredEventNarration } from './matchEvents';
import { createRng } from './rng';

export interface PlayLineupSnapshot {
  club: Club;
  formation: FormationName;
  model: GameModel;
  posture: LivePosture;
  onPitch: Player[];
  bench: Player[];
  subsUsed: number;
  yellowed: Set<string>;
  sentOff: Set<string>;
  injured: Set<string>;
  stamina: Record<string, number>;
  ratings: Record<string, number>;
  isBot: boolean;
}

export interface PlaySectorRatings {
  gk: number;
  def: number;
  mid: number;
  att: number;
  overall: number;
}

export type PlayRng = ReturnType<typeof createRng>;

export type PlayTraitKey =
  | 'ritmo'
  | 'finalizacao'
  | 'passe'
  | 'drible'
  | 'defesa'
  | 'fisico'
  | 'goleiro';

export interface EmitPlayEventArgs {
  playId: string;
  playStep: number;
  minuto: number;
  segundo: number;
  tipo: MatchEventType;
  playSubType: MatchPlaySubType;
  actionOutcome: MatchEventActionOutcome;
  lado: 'home' | 'away' | 'neutral';
  possessionSide: 'home' | 'away' | 'neutral';
  possessionDurationSec: number;
  clubId?: string;
  clubName?: string;
  opponentName?: string;
  player?: Player;
  secondaryPlayer?: Player;
  origem: PitchCoord;
  destino: PitchCoord;
  actorStart?: PitchCoord;
  actorEnd?: PitchCoord;
  receiverStart?: PitchCoord;
  receiverEnd?: PitchCoord;
  ballHeightPeak?: number;
  ballCurve?: number;
  shotOutcome?: 'goal' | 'saved' | 'post' | 'off' | 'blocked';
  statDelta?: MatchEventStatDelta;
  xg?: number;
  isHighlight?: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function pt(x: number, y: number): PitchCoord {
  return { x: round1(clamp(x, 2, 98)), y: round1(clamp(y, 3, 97)) };
}

export function pickPlayWeightedPlayer(
  lineup: PlayLineupSnapshot,
  groups: Array<'GOL' | 'DEF' | 'MEI' | 'ATA'>,
  rng: PlayRng,
  options?: {
    trait?: PlayTraitKey;
    preferredPositions?: Player['posicao'][];
    cautiousYellowed?: boolean;
    excludeIds?: string[];
  }
): Player {
  const formDef = FORMATIONS[lineup.formation];
  const candidates: Array<{ p: Player; w: number }> = [];
  const excluded = new Set(options?.excludeIds ?? []);

  lineup.onPitch.forEach((p, idx) => {
    if (lineup.sentOff.has(p.id)) return;
    if (excluded.has(p.id)) return;
    const slot = formDef.slots[idx];
    const inGroup = slot && groups.includes(slot.group);
    const inPrefPos =
      options?.preferredPositions &&
      slot &&
      options.preferredPositions.includes(slot.position);
    const stam = lineup.stamina[p.id] ?? 80;
    const stamFactor = 0.62 + (stam / 100) * 0.56;
    const traitVal = options?.trait ? p.atributos[options.trait] : p.overall;
    let w = inGroup ? (3.0 + Math.max(0, traitVal - 54) * 0.16) * stamFactor : 0.3;
    if (inPrefPos) w *= 1.55;
    if (options?.cautiousYellowed && lineup.yellowed.has(p.id)) {
      w *= 0.28;
    }
    candidates.push({ p, w: Math.max(0.1, w) });
  });

  if (candidates.length === 0) {
    return (
      lineup.onPitch.find((p) => !lineup.sentOff.has(p.id)) ?? lineup.onPitch[0]
    );
  }
  const total = candidates.reduce((s, c) => s + c.w, 0);
  let r = rng.next() * total;
  for (const c of candidates) {
    r -= c.w;
    if (r <= 0) return c.p;
  }
  return candidates[0].p;
}

export function getLineupGoalkeeper(lineup: PlayLineupSnapshot): Player {
  return (
    lineup.onPitch.find((p) => !lineup.sentOff.has(p.id) && p.posicao === 'GOL') ??
    lineup.onPitch[0]
  );
}

/**
 * Generates an authoritative multi-step football play chain (chance + resolution, or
 * tactical build-up / defensive duel / goalkeeper distribution / set-piece) with
 * deterministic selection based on formation, game model, posture, attributes, stamina, and scoreline.
 */
export function runStructuredPossessionPlay(params: {
  fixtureId: string;
  minute: number;
  secStart: number;
  playIndex: number;
  attSide: 'home' | 'away';
  attTeam: PlayLineupSnapshot;
  defTeam: PlayLineupSnapshot;
  attSec: PlaySectorRatings;
  defSec: PlaySectorRatings;
  attLead: number;
  homeAdv: number;
  isChancePlay: boolean;
  rng: PlayRng;
  emit: (args: EmitPlayEventArgs) => MatchEvent;
  onGoal: (side: 'home' | 'away', scorer: Player, assister?: Player) => void;
  onAdjustRating: (team: PlayLineupSnapshot, playerId: string, delta: number) => void;
}): { endSec: number } {
  const {
    fixtureId,
    minute,
    secStart,
    playIndex,
    attSide,
    attTeam,
    defTeam,
    attSec,
    defSec,
    attLead,
    homeAdv,
    isChancePlay,
    rng,
    emit,
    onGoal,
    onAdjustRating,
  } = params;

  const defSide: 'home' | 'away' = attSide === 'home' ? 'away' : 'home';
  const dir = attSide === 'home' ? 1 : -1;
  const xFor = (homeX: number) => (attSide === 'home' ? homeX : 100 - homeX);
  const goalX = attSide === 'home' ? 99 : 1;
  const playId = `${fixtureId}_p_${minute}_${playIndex}`;
  let sec = secStart;
  let step = 0;

  const attModelInfo = GAME_MODEL_INFO[attTeam.model] ?? GAME_MODEL_INFO.Equilibrado;
  const attPostureInfo =
    LIVE_POSTURE_INFO[attTeam.posture] ?? LIVE_POSTURE_INFO.Equilibrado;
  const defModelInfo = GAME_MODEL_INFO[defTeam.model] ?? GAME_MODEL_INFO.Equilibrado;
  const defPostureInfo =
    LIVE_POSTURE_INFO[defTeam.posture] ?? LIVE_POSTURE_INFO.Equilibrado;

  const gkAtt = getLineupGoalkeeper(attTeam);
  const gkDef = getLineupGoalkeeper(defTeam);
  const defender = pickPlayWeightedPlayer(attTeam, ['DEF'], rng, {
    trait: 'passe',
    preferredPositions: ['ZAG'],
  });
  const fullback = pickPlayWeightedPlayer(attTeam, ['DEF', 'MEI'], rng, {
    trait: 'ritmo',
    preferredPositions: ['LD', 'LE'],
    excludeIds: [defender.id],
  });
  const pivot = pickPlayWeightedPlayer(attTeam, ['MEI', 'DEF'], rng, {
    trait: 'passe',
    preferredPositions: ['VOL', 'MC'],
    excludeIds: [defender.id],
  });
  const playmaker = pickPlayWeightedPlayer(attTeam, ['MEI'], rng, {
    trait: 'passe',
    preferredPositions: ['MEI', 'MC'],
    excludeIds: [defender.id],
  });
  const winger = pickPlayWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, {
    trait: 'ritmo',
    preferredPositions: ['PE', 'PD'],
  });
  const dribbler = pickPlayWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, {
    trait: 'drible',
  });
  const targetMan = pickPlayWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, {
    trait: 'fisico',
    preferredPositions: ['ATA'],
  });
  const finisher = pickPlayWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, {
    trait: 'finalizacao',
    preferredPositions: ['ATA', 'PE', 'PD', 'MEI'],
  });

  const defStopper = pickPlayWeightedPlayer(defTeam, ['DEF', 'MEI'], rng, {
    trait: 'defesa',
    preferredPositions: ['ZAG', 'VOL'],
  });
  const defFullback = pickPlayWeightedPlayer(defTeam, ['DEF', 'MEI'], rng, {
    trait: 'defesa',
    preferredPositions: ['LD', 'LE'],
    excludeIds: [defStopper.id],
  });
  const defPresser = pickPlayWeightedPlayer(defTeam, ['MEI', 'ATA'], rng, {
    trait: 'ritmo',
    preferredPositions: ['VOL', 'MC', 'PE', 'PD', 'ATA'],
    excludeIds: [defStopper.id],
  });

  const attAvgStam =
    attTeam.onPitch.reduce((s, p) => s + (attTeam.stamina[p.id] ?? 80), 0) /
    Math.max(1, attTeam.onPitch.length);
  const defAvgStam =
    defTeam.onPitch.reduce((s, p) => s + (defTeam.stamina[p.id] ?? 80), 0) /
    Math.max(1, defTeam.onPitch.length);

  const flankTop = rng.chance(0.5);
  const flankY = flankTop ? rng.range(8, 16) : rng.range(84, 92);
  const oppFlankY = flankTop ? rng.range(82, 91) : rng.range(9, 18);

  // Helper to advance clock strictly within the minute
  const nextStepSec = (advance: number): number => {
    sec = Math.min(57, sec + advance);
    step += 1;
    return sec;
  };

  // =========================================================================
  // BRANCH A: NON-CHANCE POSSESSION / BUILD-UP / DEFENSIVE INTERVENTION PLAY
  // =========================================================================
  if (!isChancePlay) {
    const highPressDef = defTeam.posture === 'Pressão' || defTeam.posture === 'Atacar';
    const lowBlockDef = defTeam.posture === 'Defender' || defTeam.model === 'Contra-ataque';
    const attWingerFresh = (attTeam.stamina[winger.id] ?? 80) >= 62;
    const attDribblerFresh = (attTeam.stamina[dribbler.id] ?? 80) >= 62;

    type NonChancePattern =
      | 'back_buildup_pivot'
      | 'gk_short_out'
      | 'gk_long_out'
      | 'gk_counter_out'
      | 'gk_sweep_defense'
      | 'corridor_overlap'
      | 'switch_flanks'
      | 'long_ball_second_ball'
      | 'dribble_progression'
      | 'high_press_turnover'
      | 'defensive_press_retreat'
      | 'midfield_interception'
      | 'low_block_recomposition'
      | 'throw_in_restart'
      | 'offside_trap';

    const patterns: Array<{ id: NonChancePattern; w: number }> = [
      {
        id: 'back_buildup_pivot',
        w: (attTeam.model === 'Posse de bola' ? 24 : 14) + (pivot.atributos.passe >= 75 ? 5 : 0),
      },
      {
        id: 'gk_short_out',
        w: attTeam.model === 'Posse de bola' ? 12 : 6,
      },
      {
        id: 'gk_long_out',
        w: attTeam.model === 'Bola longa' ? 13 : 6,
      },
      {
        id: 'gk_counter_out',
        w: attTeam.model === 'Contra-ataque' ? 13 : 5,
      },
      {
        id: 'gk_sweep_defense',
        w: defPostureInfo.lineShiftX >= 6 ? 8 : 4,
      },
      {
        id: 'corridor_overlap',
        w: (attTeam.model === 'Jogada pelas pontas' ? 23 : 11) + (attWingerFresh ? 5 : -3),
      },
      {
        id: 'switch_flanks',
        w: 10 + (playmaker.atributos.passe >= 76 ? 5 : 0),
      },
      {
        id: 'long_ball_second_ball',
        w: attTeam.model === 'Bola longa' ? 22 : 8,
      },
      {
        id: 'dribble_progression',
        w: 10 + (dribbler.atributos.drible >= 78 && attDribblerFresh ? 10 : 0),
      },
      {
        id: 'high_press_turnover',
        w: (highPressDef ? 15 : 6) + (attAvgStam < 60 ? 5 : 0),
      },
      {
        id: 'defensive_press_retreat',
        w: lowBlockDef ? 12 : 8,
      },
      {
        id: 'midfield_interception',
        w: 11 + (defStopper.atributos.defesa >= 78 ? 5 : 0),
      },
      {
        id: 'low_block_recomposition',
        w: lowBlockDef ? 14 : 6,
      },
      {
        id: 'throw_in_restart',
        w: 7,
      },
      {
        id: 'offside_trap',
        w: defTeam.model === 'Contra-ataque' || attTeam.model === 'Bola longa' ? 8 : 5,
      },
    ];

    const tot = patterns.reduce((s, x) => s + Math.max(1, x.w), 0);
    let r = rng.next() * tot;
    let chosen: NonChancePattern = 'back_buildup_pivot';
    for (const pat of patterns) {
      r -= Math.max(1, pat.w);
      if (r <= 0) {
        chosen = pat.id;
        break;
      }
    }

    if (chosen === 'gk_short_out') {
      const p0 = pt(xFor(7), 50);
      const p1 = pt(xFor(22), rng.chance(0.5) ? 34 : 66);
      const p2 = pt(xFor(39), rng.range(36, 64));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'gk_action',
        playSubType: 'gk_short_distribution',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 8,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: gkAtt,
        secondaryPlayer: defender,
        origem: p0,
        destino: p1,
        actorStart: p0,
        actorEnd: p0,
        receiverStart: pt(xFor(18), p1.y),
        receiverEnd: p1,
        ballHeightPeak: 0.2,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(10),
        tipo: 'pass',
        playSubType: 'dm_pivot_pass',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 9,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: defender,
        secondaryPlayer: pivot,
        origem: p1,
        destino: p2,
        actorStart: p1,
        actorEnd: pt(xFor(25), p1.y),
        receiverStart: pt(xFor(36), 50),
        receiverEnd: p2,
        ballHeightPeak: 0.3,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'gk_long_out') {
      const p0 = pt(xFor(8), 50);
      const p1 = pt(xFor(56), rng.range(30, 70));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'gk_action',
        playSubType: 'gk_long_distribution',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 8,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: gkAtt,
        secondaryPlayer: targetMan,
        origem: p0,
        destino: p1,
        ballHeightPeak: 6.0,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(10),
        tipo: 'pass',
        playSubType: 'second_ball_duel',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 7,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: targetMan,
        secondaryPlayer: pivot,
        origem: p1,
        destino: pt(xFor(52), 50),
        ballHeightPeak: 0.7,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'gk_sweep_defense') {
      const throughPt = pt(xFor(70), rng.range(36, 64));
      const boxEdge = pt(xFor(86), rng.range(42, 58));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'pass',
        playSubType: 'through_ball',
        actionOutcome: 'intercepted',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 4,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: playmaker,
        secondaryPlayer: finisher,
        origem: throughPt,
        destino: boxEdge,
        ballHeightPeak: 0.3,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 0 },
      });
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(9),
        tipo: 'gk_action',
        playSubType: 'gk_sweep_rush',
        actionOutcome: 'cleared',
        lado: defSide,
        possessionSide: defSide,
        possessionDurationSec: 7,
        clubId: defTeam.club.id,
        clubName: defTeam.club.nomeCurto,
        opponentName: attTeam.club.nomeCurto,
        player: gkDef,
        secondaryPlayer: finisher,
        origem: boxEdge,
        destino: pt(xFor(76), 50),
        actorStart: pt(xFor(95), 50),
        actorEnd: boxEdge,
        ballHeightPeak: 3.4,
        statDelta: { side: defSide, clearance: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'defensive_press_retreat') {
      const p1 = pt(xFor(54), rng.range(26, 74));
      const p2 = pt(xFor(62), clamp(p1.y + rng.range(-8, 8), 20, 80));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'dribble',
        playSubType: 'ball_carrier_press',
        actionOutcome: 'tackled',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 5,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: playmaker,
        secondaryPlayer: defPresser,
        origem: p1,
        destino: p2,
        statDelta: { side: attSide, dribble: 1 },
      });
      const recSub: MatchPlaySubType = rng.chance(0.5)
        ? 'defensive_retreat'
        : 'defensive_recomposition';
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(9),
        tipo: 'interception',
        playSubType: recSub,
        actionOutcome: 'intercepted',
        lado: defSide,
        possessionSide: defSide,
        possessionDurationSec: 7,
        clubId: defTeam.club.id,
        clubName: defTeam.club.nomeCurto,
        opponentName: attTeam.club.nomeCurto,
        player: defStopper,
        secondaryPlayer: playmaker,
        origem: p2,
        destino: pt(xFor(50), 50),
        ballHeightPeak: 0.25,
        statDelta: { side: defSide, interception: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'gk_counter_out') {
      const p0 = pt(xFor(9), 50);
      const p1 = pt(xFor(58), flankY);
      const p2 = pt(xFor(73), clamp(flankY + (flankTop ? 10 : -10), 18, 82));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'gk_action',
        playSubType: 'gk_counter_launch',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 7,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: gkAtt,
        secondaryPlayer: winger,
        origem: p0,
        destino: p1,
        actorStart: p0,
        actorEnd: pt(xFor(13), 50),
        receiverStart: pt(xFor(50), flankY),
        receiverEnd: p1,
        ballHeightPeak: 5.2,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(10),
        tipo: 'dribble',
        playSubType: 'explosive_burst',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 7,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: winger,
        secondaryPlayer: targetMan,
        origem: p1,
        destino: p2,
        actorStart: p1,
        actorEnd: p2,
        ballHeightPeak: 0.2,
        statDelta: { side: attSide, dribble: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'corridor_overlap') {
      const p1 = pt(xFor(42), flankTop ? 26 : 74);
      const p2 = pt(xFor(62), flankY);
      const p3 = pt(xFor(78), flankY);
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'pass',
        playSubType: 'corridor_progression',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 8,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: pivot,
        secondaryPlayer: winger,
        origem: p1,
        destino: p2,
        ballHeightPeak: 0.4,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(10),
        tipo: 'pass',
        playSubType: 'fullback_overlap',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 8,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: winger,
        secondaryPlayer: fullback,
        origem: p2,
        destino: p3,
        receiverStart: pt(xFor(55), flankY),
        receiverEnd: p3,
        ballHeightPeak: 0.3,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'switch_flanks') {
      const p1 = pt(xFor(46), oppFlankY);
      const p2 = pt(xFor(62), flankY);
      const p3 = pt(xFor(68), clamp(flankY + (flankTop ? 14 : -14), 24, 76));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'pass',
        playSubType: 'long_switch',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 9,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: playmaker,
        secondaryPlayer: winger,
        origem: p1,
        destino: p2,
        ballHeightPeak: 4.8,
        ballCurve: 2.2,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(11),
        tipo: 'pass',
        playSubType: 'diagonal_pass',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 8,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: winger,
        secondaryPlayer: playmaker,
        origem: p2,
        destino: p3,
        ballHeightPeak: 0.5,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'long_ball_second_ball') {
      const p1 = pt(xFor(26), rng.range(34, 66));
      const p2 = pt(xFor(68), rng.range(32, 68));
      const p3 = pt(xFor(62), clamp(p2.y + rng.range(-12, 12), 20, 80));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'pass',
        playSubType: 'long_ball_aerial',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 7,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: defender,
        secondaryPlayer: targetMan,
        origem: p1,
        destino: p2,
        ballHeightPeak: 6.2,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      const wonSecondBall = rng.chance(0.55 + (attSec.mid - defSec.mid) * 0.01);
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(10),
        tipo: wonSecondBall ? 'pass' : 'tackle',
        playSubType: wonSecondBall ? 'second_ball_duel' : 'anticipation',
        actionOutcome: wonSecondBall ? 'completed' : 'tackled',
        lado: wonSecondBall ? attSide : defSide,
        possessionSide: wonSecondBall ? attSide : defSide,
        possessionDurationSec: 7,
        clubId: wonSecondBall ? attTeam.club.id : defTeam.club.id,
        clubName: wonSecondBall ? attTeam.club.nomeCurto : defTeam.club.nomeCurto,
        opponentName: wonSecondBall ? defTeam.club.nomeCurto : attTeam.club.nomeCurto,
        player: wonSecondBall ? pivot : defStopper,
        secondaryPlayer: targetMan,
        origem: p2,
        destino: p3,
        ballHeightPeak: 0.8,
        statDelta: wonSecondBall
          ? { side: attSide, passAttempted: 1, passCompleted: 1 }
          : { side: defSide, tackle: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'dribble_progression') {
      const startPt = pt(xFor(46), rng.range(24, 76));
      const midPt = pt(xFor(62), clamp(startPt.y + rng.range(-10, 10), 16, 84));
      const endPt = pt(xFor(71), clamp(midPt.y + rng.range(-8, 8), 18, 82));
      const dribSub: MatchPlaySubType =
        dribbler.atributos.drible >= 82
          ? 'feint_dribble'
          : rng.chance(0.5)
            ? 'direction_change_dribble'
            : 'individual_dribble';
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'dribble',
        playSubType: dribSub,
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 8,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: dribbler,
        secondaryPlayer: playmaker,
        origem: startPt,
        destino: midPt,
        actorStart: startPt,
        actorEnd: midPt,
        ballHeightPeak: 0.2,
        statDelta: { side: attSide, dribble: 1 },
      });
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(10),
        tipo: 'pass',
        playSubType: 'first_time_pass',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 7,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: dribbler,
        secondaryPlayer: finisher,
        origem: midPt,
        destino: endPt,
        ballHeightPeak: 0.3,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'high_press_turnover') {
      const buildPt = pt(xFor(22), rng.range(30, 70));
      const stealPt = pt(xFor(28), clamp(buildPt.y + rng.range(-6, 6), 22, 78));
      const counterPt = pt(xFor(42), clamp(stealPt.y + rng.range(-8, 8), 22, 78));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'pass',
        playSubType: 'press_escape_pass',
        actionOutcome: 'intercepted',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 4,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: defender,
        secondaryPlayer: pivot,
        origem: buildPt,
        destino: stealPt,
        ballHeightPeak: 0.3,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 0 },
      });
      const defSub: MatchPlaySubType =
        defTeam.posture === 'Pressão' ? 'high_press_win' : 'counter_press';
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(8),
        tipo: 'tackle',
        playSubType: defSub,
        actionOutcome: 'tackled',
        lado: defSide,
        possessionSide: defSide,
        possessionDurationSec: 7,
        clubId: defTeam.club.id,
        clubName: defTeam.club.nomeCurto,
        opponentName: attTeam.club.nomeCurto,
        player: defPresser,
        secondaryPlayer: defender,
        origem: stealPt,
        destino: counterPt,
        actorStart: pt(xFor(34), stealPt.y),
        actorEnd: stealPt,
        ballHeightPeak: 0.2,
        statDelta: { side: defSide, tackle: 1 },
      });
      onAdjustRating(defTeam, defPresser.id, 0.08);
      return { endSec: sec };
    }

    if (chosen === 'midfield_interception') {
      const passOrigin = pt(xFor(44), rng.range(26, 74));
      const cutSpot = pt(xFor(58), clamp(passOrigin.y + rng.range(-8, 8), 22, 78));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'pass',
        playSubType: 'line_breaking_pass',
        actionOutcome: 'intercepted',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 4,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: playmaker,
        secondaryPlayer: finisher,
        origem: passOrigin,
        destino: cutSpot,
        ballHeightPeak: 0.3,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 0 },
      });
      const defType: MatchPlaySubType = rng.chance(0.5) ? 'interception' : 'midfield_recovery';
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(8),
        tipo: 'interception',
        playSubType: defType,
        actionOutcome: 'intercepted',
        lado: defSide,
        possessionSide: defSide,
        possessionDurationSec: 7,
        clubId: defTeam.club.id,
        clubName: defTeam.club.nomeCurto,
        opponentName: attTeam.club.nomeCurto,
        player: defStopper,
        secondaryPlayer: finisher,
        origem: cutSpot,
        destino: pt(xFor(52), cutSpot.y),
        actorStart: pt(xFor(62), cutSpot.y + 4),
        actorEnd: cutSpot,
        ballHeightPeak: 0.2,
        statDelta: { side: defSide, interception: 1 },
      });
      onAdjustRating(defTeam, defStopper.id, 0.08);
      return { endSec: sec };
    }

    if (chosen === 'low_block_recomposition') {
      const p1 = pt(xFor(62), flankY);
      const p2 = pt(xFor(82), clamp(flankY + (flankTop ? 14 : -14), 22, 78));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'pass',
        playSubType: 'positional_attack',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 8,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: playmaker,
        secondaryPlayer: winger,
        origem: p1,
        destino: p2,
        ballHeightPeak: 0.4,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      const defAction: MatchPlaySubType =
        defTeam.posture === 'Defender' ? 'low_block_clearance' : 'defensive_cover';
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(10),
        tipo: 'clearance',
        playSubType: defAction,
        actionOutcome: 'cleared',
        lado: defSide,
        possessionSide: defSide,
        possessionDurationSec: 6,
        clubId: defTeam.club.id,
        clubName: defTeam.club.nomeCurto,
        opponentName: attTeam.club.nomeCurto,
        player: defStopper,
        secondaryPlayer: winger,
        origem: p2,
        destino: pt(xFor(62), 50),
        ballHeightPeak: 4.0,
        statDelta: { side: defSide, clearance: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'throw_in_restart') {
      const touchY = flankTop ? 3 : 97;
      const throwX = xFor(rng.range(42, 74));
      const recCoord = pt(throwX + dir * 7, flankTop ? 18 : 82);
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'throw_in',
        playSubType: 'throw_in',
        actionOutcome: 'completed',
        lado: attSide,
        possessionSide: attSide,
        possessionDurationSec: 8,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: fullback,
        secondaryPlayer: winger,
        origem: { x: round1(throwX), y: touchY },
        destino: recCoord,
        actorStart: { x: round1(throwX), y: touchY },
        actorEnd: { x: round1(throwX), y: touchY === 3 ? 6 : 94 },
        receiverStart: pt(throwX + dir * 2, flankTop ? 14 : 86),
        receiverEnd: recCoord,
        ballHeightPeak: 2.2,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
      });
      return { endSec: sec };
    }

    if (chosen === 'offside_trap') {
      const p1 = pt(xFor(56), rng.range(30, 70));
      const p2 = pt(xFor(82), rng.range(28, 72));
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(0),
        tipo: 'offside',
        playSubType: 'offside',
        actionOutcome: 'offside',
        lado: attSide,
        possessionSide: defSide,
        possessionDurationSec: 6,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: finisher,
        secondaryPlayer: playmaker,
        origem: p1,
        destino: p2,
        receiverStart: pt(xFor(79), p2.y),
        receiverEnd: p2,
        ballHeightPeak: 1.6,
        statDelta: { side: attSide, passAttempted: 1, passCompleted: 0, offside: 1 },
      });
      return { endSec: sec };
    }

    // Default: back_buildup_pivot -> smooth build-up from the back through CB/DM
    const z1 = pt(xFor(26), rng.range(30, 70));
    const z2 = pt(xFor(34), z1.y < 50 ? 64 : 36);
    const z3 = pt(xFor(52), rng.range(34, 66));
    const s1Sub: MatchPlaySubType =
      rng.chance(0.45)
        ? 'cb_recycle'
        : rng.chance(0.5)
          ? 'build_up_back'
          : 'possession_retention';
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'pass',
      playSubType: s1Sub,
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 9,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: defender,
      secondaryPlayer: pivot,
      origem: z1,
      destino: z2,
      ballHeightPeak: 0.25,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
    const s2Sub: MatchPlaySubType =
      attTeam.model === 'Posse de bola' ? 'third_man_run' : 'short_pass';
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(10),
      tipo: 'pass',
      playSubType: s2Sub,
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 9,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: pivot,
      secondaryPlayer: playmaker,
      origem: z2,
      destino: z3,
      ballHeightPeak: 0.3,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
    return { endSec: sec };
  }

  // =========================================================================
  // BRANCH B: CHANCE CREATION PLAY -> SHOT -> GOAL / SAVE / BLOCK / CORNER
  // =========================================================================
  const freshWinger = (attTeam.stamina[winger.id] ?? 80) >= 62;
  const freshDribbler = (attTeam.stamina[dribbler.id] ?? 80) >= 62;
  const highOvrEdge = attSec.overall - defSec.overall >= 3.5;

  type ChanceArchetype =
    | 'wing_lofted_cross'
    | 'wing_low_cutback'
    | 'early_cross_header'
    | 'cut_inside_curler'
    | 'long_shot_zone14'
    | 'long_ball_pivot'
    | 'counter_superiority'
    | 'tiki_taka_through'
    | 'third_man_infiltration'
    | 'solo_dribble_box'
    | 'high_press_steal'
    | 'free_kick_direct_chance'
    | 'free_kick_crossed_chance';

  const archWeights: Array<{ id: ChanceArchetype; w: number }> = [
    {
      id: 'wing_lofted_cross',
      w: 12 + attModelInfo.crossBias * 28 + (freshWinger ? 5 : -3),
    },
    {
      id: 'wing_low_cutback',
      w: 10 + attModelInfo.crossBias * 22 + (fullback.atributos.ritmo >= 76 ? 5 : 0),
    },
    {
      id: 'early_cross_header',
      w: 7 + (targetMan.atributos.fisico >= 78 ? 7 : 0) + (attTeam.model === 'Bola longa' ? 6 : 0),
    },
    {
      id: 'cut_inside_curler',
      w: 9 + (winger.atributos.drible >= 78 ? 6 : 0),
    },
    {
      id: 'long_shot_zone14',
      w: 11 + attModelInfo.longShotBias * 36 + (finisher.atributos.finalizacao >= 80 ? 7 : 0),
    },
    {
      id: 'long_ball_pivot',
      w: 9 + attModelInfo.directBias * 32 + (targetMan.atributos.fisico >= 78 ? 7 : 0),
    },
    {
      id: 'counter_superiority',
      w:
        (attTeam.model === 'Contra-ataque' ? 30 : 11) +
        (freshWinger ? 7 : -4) +
        (defPostureInfo.lineShiftX >= 6 ? 6 : 0),
    },
    {
      id: 'tiki_taka_through',
      w:
        (attTeam.model === 'Posse de bola' ? 30 : 12) +
        (highOvrEdge ? 7 : 0) +
        (playmaker.atributos.passe >= 78 ? 7 : 0),
    },
    {
      id: 'third_man_infiltration',
      w: (attTeam.model === 'Posse de bola' ? 16 : 9) + (playmaker.atributos.passe >= 76 ? 5 : 0),
    },
    {
      id: 'solo_dribble_box',
      w: 10 + (dribbler.atributos.drible >= 80 ? 12 : 2) + (freshDribbler ? 5 : -6),
    },
    {
      id: 'high_press_steal',
      w:
        (attPostureInfo.lineShiftX >= 7 ? 20 : 6) +
        (attAvgStam >= 68 ? 7 : -5),
    },
    { id: 'free_kick_direct_chance', w: 4 },
    { id: 'free_kick_crossed_chance', w: 4 },
  ];

  const totalW = archWeights.reduce((s, a) => s + Math.max(1, a.w), 0);
  let aRoll = rng.next() * totalW;
  let archetype: ChanceArchetype = 'tiki_taka_through';
  for (const item of archWeights) {
    aRoll -= Math.max(1, item.w);
    if (aRoll <= 0) {
      archetype = item.id;
      break;
    }
  }

  let creator: Player = playmaker;
  let shooter: Player = finisher;
  let shotOrigin = pt(xFor(84), rng.range(32, 68));
  let shotSubType: MatchPlaySubType = 'shot_inside_box';
  let shotStyleBonus = 0;

  if (archetype === 'wing_lofted_cross') {
    creator = winger;
    shooter = targetMan.id !== creator.id ? targetMan : finisher;
    const p1 = pt(xFor(44), rng.range(32, 68));
    const p2 = pt(xFor(84), flankY);
    shotOrigin = pt(xFor(90), rng.range(40, 60));
    shotSubType = 'shot_header';
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'pass',
      playSubType: 'corridor_progression',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 7,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: pivot,
      secondaryPlayer: creator,
      origem: p1,
      destino: p2,
      ballHeightPeak: 0.4,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(9),
      tipo: 'cross',
      playSubType: 'lofted_cross',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p2,
      destino: shotOrigin,
      ballHeightPeak: 4.5,
      ballCurve: 2.6,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1, cross: 1 },
    });
  } else if (archetype === 'wing_low_cutback') {
    creator = fullback;
    shooter = finisher.id !== creator.id ? finisher : playmaker;
    const p1 = pt(xFor(52), flankY);
    const p2 = pt(xFor(92), flankY);
    shotOrigin = pt(xFor(87), rng.range(38, 62));
    shotSubType = 'shot_first_time';
    shotStyleBonus = 0.018;
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'dribble',
      playSubType: 'byline_run',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 7,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p1,
      destino: p2,
      actorStart: p1,
      actorEnd: p2,
      ballHeightPeak: 0.2,
      statDelta: { side: attSide, dribble: 1 },
    });
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(8),
      tipo: 'cross',
      playSubType: rng.chance(0.5) ? 'cutback_pass' : 'low_cross',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 5,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p2,
      destino: shotOrigin,
      ballHeightPeak: 0.4,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1, cross: 1 },
    });
  } else if (archetype === 'early_cross_header') {
    creator = fullback;
    shooter = targetMan.id !== creator.id ? targetMan : finisher;
    const p1 = pt(xFor(68), flankY);
    shotOrigin = pt(xFor(89), rng.range(38, 62));
    shotSubType = 'shot_header';
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'cross',
      playSubType: 'early_cross',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p1,
      destino: shotOrigin,
      ballHeightPeak: 4.8,
      ballCurve: 2.0,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1, cross: 1 },
    });
  } else if (archetype === 'cut_inside_curler') {
    creator = pivot;
    shooter = winger;
    const p1 = pt(xFor(52), flankY);
    const p2 = pt(xFor(76), flankTop ? 20 : 80);
    shotOrigin = pt(xFor(81), flankTop ? 36 : 64);
    shotSubType = 'shot_inside_box';
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'pass',
      playSubType: 'diagonal_pass',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 7,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p1,
      destino: p2,
      ballHeightPeak: 0.4,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(8),
      tipo: 'dribble',
      playSubType: 'cut_inside',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: shooter,
      secondaryPlayer: finisher,
      origem: p2,
      destino: shotOrigin,
      actorStart: p2,
      actorEnd: shotOrigin,
      ballHeightPeak: 0.2,
      statDelta: { side: attSide, dribble: 1 },
    });
  } else if (archetype === 'long_shot_zone14') {
    creator = playmaker;
    shooter = finisher.id !== creator.id ? finisher : dribbler;
    const p1 = pt(xFor(48), rng.range(30, 70));
    const p2 = pt(xFor(68), rng.range(30, 70));
    shotOrigin = pt(xFor(75), rng.range(32, 68));
    shotSubType = 'shot_long_range';
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'pass',
      playSubType: 'dm_pivot_pass',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 7,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: pivot,
      secondaryPlayer: creator,
      origem: p1,
      destino: p2,
      ballHeightPeak: 0.2,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(8),
      tipo: 'pass',
      playSubType: 'combination_play',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p2,
      destino: shotOrigin,
      ballHeightPeak: 0.2,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
  } else if (archetype === 'long_ball_pivot') {
    creator = targetMan;
    shooter = finisher.id !== creator.id ? finisher : playmaker;
    const p1 = pt(xFor(28), rng.range(28, 72));
    const p2 = pt(xFor(75), rng.range(34, 66));
    shotOrigin = pt(xFor(84), rng.range(34, 66));
    shotSubType = 'shot_first_time';
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'pass',
      playSubType: 'long_ball_aerial',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 7,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: defender,
      secondaryPlayer: creator,
      origem: p1,
      destino: p2,
      ballHeightPeak: 6.4,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(9),
      tipo: 'pass',
      playSubType: 'first_time_pass',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 5,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p2,
      destino: shotOrigin,
      ballHeightPeak: 0.9,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
  } else if (archetype === 'counter_superiority') {
    creator = winger;
    shooter = finisher.id !== creator.id ? finisher : winger;
    const p1 = pt(xFor(28), rng.range(24, 76));
    const p2 = pt(xFor(62), rng.range(22, 78));
    shotOrigin = pt(xFor(86), rng.range(32, 68));
    shotStyleBonus = 0.02;
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'pass',
      playSubType: 'counter_carry',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: pivot,
      secondaryPlayer: creator,
      origem: p1,
      destino: p2,
      ballHeightPeak: 1.1,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(8),
      tipo: 'dribble',
      playSubType: 'numerical_superiority_attack',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p2,
      destino: shotOrigin,
      actorStart: p2,
      actorEnd: pt(xFor(78), p2.y),
      ballHeightPeak: 0.2,
      statDelta: { side: attSide, dribble: 1 },
    });
  } else if (archetype === 'third_man_infiltration') {
    creator = playmaker;
    shooter = pickPlayWeightedPlayer(attTeam, ['MEI', 'ATA'], rng, {
      trait: 'finalizacao',
      preferredPositions: ['MC', 'MEI', 'ATA'],
      excludeIds: [creator.id],
    });
    const p1 = pt(xFor(48), rng.range(28, 72));
    const p2 = pt(xFor(69), rng.range(30, 70));
    shotOrigin = pt(xFor(85), rng.range(34, 66));
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'pass',
      playSubType: 'third_man_run',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 7,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: pivot,
      secondaryPlayer: creator,
      origem: p1,
      destino: p2,
      ballHeightPeak: 0.3,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(8),
      tipo: 'pass',
      playSubType: 'midfield_infiltration',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p2,
      destino: shotOrigin,
      receiverStart: pt(xFor(72), shotOrigin.y),
      receiverEnd: shotOrigin,
      ballHeightPeak: 0.3,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
  } else if (archetype === 'solo_dribble_box') {
    creator = dribbler;
    shooter = dribbler;
    const p1 = pt(xFor(48), flankY);
    const p2 = pt(xFor(70), flankTop ? 24 : 76);
    shotOrigin = pt(xFor(84), rng.range(34, 66));
    shotStyleBonus = 0.015;
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'pass',
      playSubType: 'short_pass',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: pivot,
      secondaryPlayer: dribbler,
      origem: p1,
      destino: p2,
      ballHeightPeak: 0.25,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(8),
      tipo: 'dribble',
      playSubType: 'individual_dribble',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: dribbler,
      secondaryPlayer: defStopper,
      origem: p2,
      destino: shotOrigin,
      actorStart: p2,
      actorEnd: shotOrigin,
      ballHeightPeak: 0.2,
      statDelta: { side: attSide, dribble: 1 },
    });
  } else if (archetype === 'high_press_steal') {
    creator = pickPlayWeightedPlayer(attTeam, ['MEI', 'ATA'], rng, { trait: 'ritmo' });
    shooter = finisher.id !== creator.id ? finisher : winger;
    const p1 = pt(xFor(68), rng.range(24, 76));
    const p2 = pt(xFor(76), rng.range(28, 72));
    shotOrigin = pt(xFor(86), rng.range(32, 68));
    shotStyleBonus = 0.015;
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'tackle',
      playSubType: 'high_press_win',
      actionOutcome: 'tackled',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 5,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: defStopper,
      origem: p1,
      destino: p2,
      actorStart: pt(xFor(64), p1.y),
      actorEnd: p2,
      ballHeightPeak: 0.2,
      statDelta: { side: attSide, tackle: 1 },
    });
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(7),
      tipo: 'pass',
      playSubType: 'through_ball',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 5,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p2,
      destino: shotOrigin,
      receiverStart: pt(xFor(78), shotOrigin.y),
      receiverEnd: shotOrigin,
      ballHeightPeak: 0.3,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
  } else if (archetype === 'free_kick_direct_chance') {
    creator = playmaker;
    shooter = playmaker;
    shotOrigin = pt(xFor(76), rng.range(36, 64));
    shotSubType = 'free_kick_direct';
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'foul',
      playSubType: 'foul_tactical',
      actionOutcome: 'foul',
      lado: defSide,
      possessionSide: attSide,
      possessionDurationSec: 4,
      clubId: defTeam.club.id,
      clubName: defTeam.club.nomeCurto,
      opponentName: attTeam.club.nomeCurto,
      player: defStopper,
      secondaryPlayer: shooter,
      origem: shotOrigin,
      destino: shotOrigin,
      statDelta: { side: defSide, foul: 1 },
    });
  } else if (archetype === 'free_kick_crossed_chance') {
    creator = playmaker;
    shooter = targetMan.id !== creator.id ? targetMan : finisher;
    const fkPos = pt(xFor(71), flankTop ? 20 : 80);
    shotOrigin = pt(xFor(89), rng.range(40, 60));
    shotSubType = 'shot_header';
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'pass',
      playSubType: rng.chance(0.35) ? 'free_kick_indirect' : 'free_kick_crossed',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: fkPos,
      destino: shotOrigin,
      ballHeightPeak: 4.4,
      ballCurve: 2.2,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
  } else {
    // tiki_taka_through
    creator = playmaker;
    shooter = finisher.id !== creator.id ? finisher : targetMan;
    const p1 = pt(xFor(48), rng.range(28, 72));
    const p2 = pt(xFor(70), rng.range(30, 70));
    shotOrigin = pt(xFor(85), rng.range(33, 67));
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(0),
      tipo: 'pass',
      playSubType: 'one_two_wall_pass',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 7,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: pivot,
      secondaryPlayer: creator,
      origem: p1,
      destino: p2,
      ballHeightPeak: 0.25,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
    emit({
      playId,
      playStep: step + 1,
      minuto: minute,
      segundo: nextStepSec(8),
      tipo: 'pass',
      playSubType: rng.chance(0.5) ? 'through_ball' : 'line_breaking_pass',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 6,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: creator,
      secondaryPlayer: shooter,
      origem: p2,
      destino: shotOrigin,
      receiverStart: pt(xFor(76), shotOrigin.y),
      receiverEnd: shotOrigin,
      ballHeightPeak: 0.3,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
  }

  // Shot Quality (xG) factoring shooter skill, GK skill, stamina & tactical matchup
  const shooterStam = attTeam.stamina[shooter.id] ?? 80;
  const shooterStamMod = shooterStam < 58 ? 0.88 : shooterStam >= 82 ? 1.04 : 1.0;
  const distToGoal = Math.hypot(goalX - shotOrigin.x, 50 - shotOrigin.y);
  const baseXg = Math.max(
    0.022,
    Math.min(0.28, 0.168 - distToGoal * 0.0044 + shotStyleBonus)
  );
  const skillMod =
    1 +
    (shooter.atributos.finalizacao - defSec.gk) * 0.0068 +
    (attSide === 'home' ? 0.08 : -0.045);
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
    Math.max(0.02, Math.min(0.4, baseXg * skillMod * shooterStamMod * randomNoise)).toFixed(2)
  );

  const goalLeadDamp = attLead >= 3 ? 0.40 : attLead === 2 ? 0.58 : 1.0;
  const goalProb = Math.max(0.015, Math.min(0.35, xg * 0.89 * goalLeadDamp));
  const roll = rng.next();
  const shotSec = nextStepSec(10);

  if (roll < goalProb) {
    // GOAL!
    const destGoal = pt(goalX, rng.range(43.5, 56.5));
    emit({
      playId,
      playStep: step,
      minuto: minute,
      segundo: shotSec,
      tipo: 'goal',
      playSubType: shotSubType,
      actionOutcome: 'goal',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 4,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: shooter,
      secondaryPlayer: creator.id !== shooter.id ? creator : undefined,
      origem: shotOrigin,
      destino: destGoal,
      ballHeightPeak: shotSubType === 'shot_header' ? 2.4 : 1.7,
      shotOutcome: 'goal',
      xg,
      isHighlight: true,
      statDelta: { side: attSide, shot: 1, shotOnTarget: 1, goal: 1, xg },
    });
    onGoal(attSide, shooter, creator.id !== shooter.id ? creator : undefined);
    onAdjustRating(attTeam, shooter.id, 1.3);
    if (creator.id !== shooter.id) onAdjustRating(attTeam, creator.id, 0.65);
    onAdjustRating(defTeam, gkDef.id, -0.35);
    return { endSec: sec };
  }

  if (roll < goalProb + 0.052) {
    // WOODWORK!
    emit({
      playId,
      playStep: step,
      minuto: minute,
      segundo: shotSec,
      tipo: 'shot_post',
      playSubType: shotSubType,
      actionOutcome: 'post',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 4,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: shooter,
      secondaryPlayer: gkDef,
      origem: shotOrigin,
      destino: pt(goalX, rng.chance(0.5) ? 42.2 : 57.8),
      ballHeightPeak: 2.1,
      shotOutcome: 'post',
      xg,
      isHighlight: true,
      statDelta: { side: attSide, shot: 1, shotOnTarget: 0, xg },
    });
    onAdjustRating(attTeam, shooter.id, 0.15);
    return { endSec: sec };
  }

  if (roll < goalProb + 0.38) {
    // SAVED BY GOALKEEPER! Choose specific GK save subtype by goalkeeper skill & shot danger
    const gkAbility = gkDef.atributos.goleiro;
    const isHardShot = xg >= 0.16;
    const saveSub: MatchPlaySubType = isHardShot
      ? rng.chance(0.52)
        ? 'gk_parry_rebound'
        : 'gk_diving_save'
      : gkAbility >= 80 && rng.chance(0.45)
        ? 'gk_two_stage_save'
        : 'gk_simple_save';

    const saveCoord = pt(attSide === 'home' ? 97 : 3, rng.range(44, 56));
    emit({
      playId,
      playStep: step,
      minuto: minute,
      segundo: shotSec,
      tipo: 'shot_saved',
      playSubType: saveSub,
      actionOutcome: saveSub === 'gk_parry_rebound' ? 'parried' : 'saved',
      lado: attSide,
      possessionSide: saveSub === 'gk_parry_rebound' ? attSide : defSide,
      possessionDurationSec: 4,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: shooter,
      secondaryPlayer: gkDef,
      origem: shotOrigin,
      destino: saveCoord,
      ballHeightPeak: 1.5,
      shotOutcome: 'saved',
      xg,
      isHighlight: xg >= 0.18,
      statDelta: {
        side: attSide,
        shot: 1,
        shotOnTarget: 1,
        xg,
        saveSide: defSide,
        save: 1,
        saveGkId: gkDef.id,
      },
    });
    onAdjustRating(defTeam, gkDef.id, 0.44);
    onAdjustRating(attTeam, shooter.id, 0.12);

    // Parry rebound chain OR corner kick chain
    if (saveSub === 'gk_parry_rebound' && rng.chance(0.24) && sec <= 44) {
      const rebShooter = pickPlayWeightedPlayer(attTeam, ['ATA', 'MEI'], rng, {
        trait: 'finalizacao',
        excludeIds: [shooter.id],
      });
      const rebStart = pt(attSide === 'home' ? 92 : 8, rng.range(38, 62));
      const rebXg = 0.08;
      const rebSaved = rng.chance(0.75);
      emit({
        playId,
        playStep: step + 1,
        minuto: minute,
        segundo: nextStepSec(7),
        tipo: rebSaved ? 'shot_saved' : 'shot_off',
        playSubType: rebSaved ? 'gk_rebound_reaction' : 'rebound_shot',
        actionOutcome: rebSaved ? 'saved' : 'off_target',
        lado: attSide,
        possessionSide: defSide,
        possessionDurationSec: 3,
        clubId: attTeam.club.id,
        clubName: attTeam.club.nomeCurto,
        opponentName: defTeam.club.nomeCurto,
        player: rebShooter,
        secondaryPlayer: gkDef,
        origem: rebStart,
        destino: pt(goalX, rebSaved ? 50 : 62),
        ballHeightPeak: 1.2,
        shotOutcome: rebSaved ? 'saved' : 'off',
        xg: rebXg,
        statDelta: rebSaved
          ? {
              side: attSide,
              shot: 1,
              shotOnTarget: 1,
              xg: rebXg,
              saveSide: defSide,
              save: 1,
              saveGkId: gkDef.id,
            }
          : { side: attSide, shot: 1, shotOnTarget: 0, xg: rebXg },
      });
    } else if (rng.chance(0.52) && sec <= 46) {
      emitCornerSequence({
        playId,
        minute,
        nextStepSec,
        attSide,
        defSide,
        attTeam,
        defTeam,
        taker: creator,
        headerTarget: targetMan,
        gkDef,
        defStopper,
        defFullback,
        rng,
        emit,
      });
    }
    return { endSec: sec };
  }

  // BLOCKED SHOT or SHOT OFF TARGET
  const isBlocked = roll < goalProb + 0.56;
  if (isBlocked) {
    const blockPt = pt(lerpCoord(shotOrigin.x, goalX, 0.42), rng.range(38, 62));
    emit({
      playId,
      playStep: step,
      minuto: minute,
      segundo: shotSec,
      tipo: 'block',
      playSubType: 'shot_blocked',
      actionOutcome: 'blocked',
      lado: attSide,
      possessionSide: defSide,
      possessionDurationSec: 4,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: shooter,
      secondaryPlayer: defStopper,
      origem: shotOrigin,
      destino: blockPt,
      ballHeightPeak: 0.9,
      shotOutcome: 'blocked',
      xg,
      statDelta: { side: attSide, shot: 1, shotOnTarget: 0, xg },
    });
    onAdjustRating(defTeam, defStopper.id, 0.14);
    if (rng.chance(0.45) && sec <= 46) {
      emitCornerSequence({
        playId,
        minute,
        nextStepSec,
        attSide,
        defSide,
        attTeam,
        defTeam,
        taker: creator,
        headerTarget: targetMan,
        gkDef,
        defStopper,
        defFullback,
        rng,
        emit,
      });
    }
  } else {
    const missCoord = pt(goalX, rng.chance(0.5) ? rng.range(28, 39) : rng.range(61, 72));
    emit({
      playId,
      playStep: step,
      minuto: minute,
      segundo: shotSec,
      tipo: 'shot_off',
      playSubType: shotSubType,
      actionOutcome: 'off_target',
      lado: attSide,
      possessionSide: defSide,
      possessionDurationSec: 4,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: shooter,
      origem: shotOrigin,
      destino: missCoord,
      ballHeightPeak: 2.3,
      shotOutcome: 'off',
      xg,
      statDelta: { side: attSide, shot: 1, shotOnTarget: 0, xg },
    });
    if (rng.chance(0.28) && sec <= 46) {
      emitCornerSequence({
        playId,
        minute,
        nextStepSec,
        attSide,
        defSide,
        attTeam,
        defTeam,
        taker: creator,
        headerTarget: targetMan,
        gkDef,
        defStopper,
        defFullback,
        rng,
        emit,
      });
    }
  }

  return { endSec: sec };
}

function lerpCoord(a: number, b: number, t: number): number {
  return round1(a + (b - a) * t);
}

function emitCornerSequence(params: {
  playId: string;
  minute: number;
  nextStepSec: (adv: number) => number;
  attSide: 'home' | 'away';
  defSide: 'home' | 'away';
  attTeam: PlayLineupSnapshot;
  defTeam: PlayLineupSnapshot;
  taker: Player;
  headerTarget: Player;
  gkDef: Player;
  defStopper: Player;
  defFullback: Player;
  rng: PlayRng;
  emit: (args: EmitPlayEventArgs) => MatchEvent;
}) {
  const {
    playId,
    minute,
    nextStepSec,
    attSide,
    defSide,
    attTeam,
    defTeam,
    taker,
    headerTarget,
    gkDef,
    defStopper,
    defFullback,
    rng,
    emit,
  } = params;

  const isTopCorner = rng.chance(0.5);
  const cornerSpot = { x: attSide === 'home' ? 98 : 2, y: isTopCorner ? 4 : 96 };
  const rollCorner = rng.next();
  const cornerSub: MatchPlaySubType =
    rollCorner < 0.22
      ? 'corner_short'
      : rollCorner < 0.62
        ? 'corner_inswinger'
        : 'corner_outswinger';

  const cornerTarget =
    cornerSub === 'corner_short'
      ? { x: attSide === 'home' ? 89 : 11, y: isTopCorner ? 16 : 84 }
      : { x: attSide === 'home' ? 91 : 9, y: 50 };

  emit({
    playId,
    playStep: 9,
    minuto: minute,
    segundo: nextStepSec(6),
    tipo: 'corner',
    playSubType: cornerSub,
    actionOutcome: 'completed',
    lado: attSide,
    possessionSide: attSide,
    possessionDurationSec: 5,
    clubId: attTeam.club.id,
    clubName: attTeam.club.nomeCurto,
    opponentName: defTeam.club.nomeCurto,
    player: taker,
    secondaryPlayer: cornerSub === 'corner_short' ? defFullback : headerTarget,
    origem: cornerSpot,
    destino: cornerTarget,
    ballHeightPeak: cornerSub === 'corner_short' ? 0.3 : 4.2,
    ballCurve: cornerSub === 'corner_short' ? 0 : isTopCorner ? 2.6 : -2.6,
    statDelta: { side: attSide, corner: 1 },
  });

  // Resolution of corner (cross claim by GK, defense clearance, or second-ball duel)
  const resRoll = rng.next();
  if (resRoll < 0.36) {
    emit({
      playId,
      playStep: 10,
      minuto: minute,
      segundo: nextStepSec(5),
      tipo: 'gk_action',
      playSubType: 'gk_cross_claim',
      actionOutcome: 'saved',
      lado: defSide,
      possessionSide: defSide,
      possessionDurationSec: 4,
      clubId: defTeam.club.id,
      clubName: defTeam.club.nomeCurto,
      opponentName: attTeam.club.nomeCurto,
      player: gkDef,
      secondaryPlayer: headerTarget,
      origem: cornerTarget,
      destino: { x: attSide === 'home' ? 95 : 5, y: 50 },
      ballHeightPeak: 2.2,
      statDelta: { side: defSide },
    });
  } else if (resRoll < 0.78) {
    emit({
      playId,
      playStep: 10,
      minuto: minute,
      segundo: nextStepSec(5),
      tipo: 'clearance',
      playSubType: 'cross_cleared',
      actionOutcome: 'cleared',
      lado: defSide,
      possessionSide: defSide,
      possessionDurationSec: 4,
      clubId: defTeam.club.id,
      clubName: defTeam.club.nomeCurto,
      opponentName: attTeam.club.nomeCurto,
      player: defStopper,
      secondaryPlayer: headerTarget,
      origem: cornerTarget,
      destino: { x: attSide === 'home' ? 72 : 28, y: 50 },
      ballHeightPeak: 4.5,
      statDelta: { side: defSide, clearance: 1 },
    });
  } else {
    emit({
      playId,
      playStep: 10,
      minuto: minute,
      segundo: nextStepSec(5),
      tipo: 'pass',
      playSubType: 'set_piece_second_ball',
      actionOutcome: 'completed',
      lado: attSide,
      possessionSide: attSide,
      possessionDurationSec: 4,
      clubId: attTeam.club.id,
      clubName: attTeam.club.nomeCurto,
      opponentName: defTeam.club.nomeCurto,
      player: headerTarget,
      secondaryPlayer: taker,
      origem: cornerTarget,
      destino: { x: attSide === 'home' ? 77 : 23, y: 48 },
      ballHeightPeak: 1.5,
      statDelta: { side: attSide, passAttempted: 1, passCompleted: 1 },
    });
  }
}
