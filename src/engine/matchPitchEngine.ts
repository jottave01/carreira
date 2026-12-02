import {
  FormationName,
  GameModel,
  LivePosture,
  MatchEvent,
  PitchCoord,
  Player,
  Position,
  PositionGroup,
} from '../types/domain';
import { FORMATIONS } from './formations';

export type ActorState =
  | 'idle'
  | 'jogging'
  | 'sprinting'
  | 'carrying'
  | 'passing'
  | 'shooting'
  | 'receiving'
  | 'pressing'
  | 'tracking_back'
  | 'marking'
  | 'tackling'
  | 'aerial_duel'
  | 'gk_ready'
  | 'gk_diving'
  | 'gk_sweeping'
  | 'set_piece_taker'
  | 'set_piece_wall'
  | 'celebrating'
  | 'injured'
  | 'sent_off';

export type BallState =
  | 'held'
  | 'in_flight_ground'
  | 'in_flight_aerial'
  | 'curving'
  | 'bouncing'
  | 'rebound'
  | 'in_net'
  | 'dead_ball';

export type TeamTacticalPhase =
  | 'organized_attack'
  | 'organized_defense'
  | 'counter_attack'
  | 'high_press'
  | 'low_block'
  | 'transition_attack'
  | 'transition_defense'
  | 'set_piece_attack'
  | 'set_piece_defense'
  | 'celebration'
  | 'stoppage';

export type PlaySubType =
  | 'kickoff'
  | 'second_half'
  | 'halftime'
  | 'fulltime'
  | 'short_pass'
  | 'one_two'
  | 'through_ball'
  | 'long_switch'
  | 'long_ball_aerial'
  | 'back_pass'
  | 'low_cross'
  | 'lofted_cross'
  | 'press_steal'
  | 'counter_carry'
  | 'skill_dribble'
  | 'carry_dribble'
  | 'shot_goal_header'
  | 'shot_goal_long'
  | 'shot_goal_box'
  | 'shot_saved_catch'
  | 'shot_saved_rebound'
  | 'shot_post_ricochet'
  | 'shot_off_target'
  | 'corner_kick'
  | 'free_kick_foul'
  | 'throw_in'
  | 'offside'
  | 'yellow_card'
  | 'red_card'
  | 'penalty_setup'
  | 'penalty_goal'
  | 'penalty_saved'
  | 'substitution'
  | 'injury'
  | 'tactic_change'
  | 'added_time';

export type PlayPhase = 'bridge' | 'prepare' | 'execute' | 'recover';

export interface PitchActorState {
  slotIdx: number;
  side: 'home' | 'away';
  playerId: string;
  name: string;
  shortName: string;
  number: number;
  position: Position;
  group: PositionGroup;
  naturalPosition: Position;
  naturalGroup: PositionGroup;
  slotLabel: string;
  subbedIn: boolean;
  isGk: boolean;
  // Kinematics in unified 0..100 pitch space
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  facing: number; // radians
  stridePhase: number;
  speedNorm: number; // 0..1
  state: ActorState;
  stamina: number; // 0..100 visual stamina estimate
  isSentOff: boolean;
  hasYellow: boolean;
  isActivePrimary: boolean;
  isActiveSecondary: boolean;
  kickPulse: number; // 0..1 windup/follow-through
  diveDirY: number; // -1, 0, 1 for GK dive
  diveAmount: number; // 0..1
  targetX: number;
  targetY: number;
}

export interface PitchBallState {
  x: number;
  y: number;
  z: number; // height in pitch-scale units (0 = ground, ~14 = high loft)
  vx: number;
  vy: number;
  vz: number;
  spin: number; // accumulated visual roll/spin radians
  state: BallState;
  trail: Array<{ x: number; y: number; z: number; alpha: number }>;
  bounceRipple: { x: number; y: number; life: number } | null;
}

export interface PitchCameraState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  zoom: number;
  vZoom: number;
}

export interface ChoreographedPlay {
  eventId: string;
  event: MatchEvent;
  subType: PlaySubType;
  bridgeOrigin: PitchCoord;
  releaseOrigin: PitchCoord | null; // locked at exact moment of kick contact
  bridgeNeeded: boolean;
  bridgeEnd: number;
  prepEnd: number;
  execEnd: number;
  // Derived ballistic curve parameters
  curveSign: number; // -1, 0, +1
  curveMagnitude: number; // lateral bend in pitch units
  peakHeight: number; // peak z in pitch units
  reboundTarget: PitchCoord | null;
  // Pre-resolved actors (slot indices 0..10)
  primarySide: 'home' | 'away' | 'neutral';
  primarySlot: number;
  secondarySide: 'home' | 'away' | 'neutral';
  secondarySlot: number;
  defenderSlot: number; // closest opposing marker/tackler
  isCounterAttack: boolean;
  isSetPiece: boolean;
  isDangerousFreeKick: boolean;
  wallSize: number; // 0..4 dynamically computed from distance & angle to goal
  cornerSpot: PitchCoord | null; // exact corner quadrant arc coordinate
  goalNetSide: 'home' | 'away' | null; // which goal net ripples
}

export interface PitchEffectCue {
  kind:
    | 'goal'
    | 'post'
    | 'save'
    | 'foul'
    | 'yellow'
    | 'red'
    | 'corner'
    | 'penalty'
    | 'substitution'
    | 'whistle'
    | 'offside'
    | 'throw_in';
  x: number;
  y: number;
  label?: string;
  side: 'home' | 'away' | 'neutral';
  progress: number; // 0..1
}

export interface PitchSimulationInput {
  homeFormation: FormationName;
  awayFormation: FormationName;
  homePosture: LivePosture;
  awayPosture: LivePosture;
  homeModel: GameModel;
  awayModel: GameModel;
  homePlayers: Player[];
  awayPlayers: Player[];
  activeEvent: MatchEvent | null;
  eventProgress: number; // 0..1 from playback controller
  visibleEvents?: MatchEvent[];
  isReplay?: boolean;
  cameraMode?: 'fm_full' | 'broadcast';
  /** Real elapsed seconds since last step (clamped internally for stability) */
  dt: number;
}

export interface PitchSimulationState {
  initialized: boolean;
  elapsed: number;
  homeActors: PitchActorState[];
  awayActors: PitchActorState[];
  ball: PitchBallState;
  camera: PitchCameraState;
  activePlay: ChoreographedPlay | null;
  eventQueue: MatchEvent[];
  lastPossession: 'home' | 'away';
  homePhase: TeamTacticalPhase;
  awayPhase: TeamTacticalPhase;
  currentPhase: PlayPhase;
  netRippleLeft: { intensity: number; impactY: number };
  netRippleRight: { intensity: number; impactY: number };
  effectCue: PitchEffectCue | null;
  lastEventId: string | null;
  lastEventMinute: number;
  sentOffIds: Set<string>;
  yellowedIds: Set<string>;
  // Smooth tactical shift memory to prevent abrupt phase flipping
  smoothedBallX: number;
  smoothedBallY: number;
  possessionMomentum: number; // -1 (away) to +1 (home), smoothly interpolated
  // Visual pass indicator (subtle EA FC ground cue)
  passCue: {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    alpha: number;
    isShot: boolean;
    isAerial: boolean;
  } | null;
}

// ============================================================================
// Pure Math & Deterministic Helpers
// ============================================================================

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutSine(t: number): number {
  const c = clamp(t, 0, 1);
  return -(Math.cos(Math.PI * c) - 1) / 2;
}

export function easeOutQuad(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - (1 - c) * (1 - c);
}

export function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

export function seededUnit(str: string, salt = 0): number {
  const h = hashSeed(`${str}:${salt}`);
  return (h % 10000) / 10000;
}

function normalizeAngle(a: number): number {
  let res = a;
  while (res > Math.PI) res -= Math.PI * 2;
  while (res < -Math.PI) res += Math.PI * 2;
  return res;
}

function turnAngleTowards(current: number, target: number, maxDelta: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxDelta) return target;
  return normalizeAngle(current + Math.sign(diff) * maxDelta);
}

export function shortPlayerName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return name.slice(0, 14);
  const last = parts[parts.length - 1];
  if (['Jr.', 'Jr', 'Neto', 'Filho', 'Silva', 'Santos'].includes(last) && parts.length >= 2) {
    return `${parts[0][0]}. ${parts[parts.length - 2]}`.slice(0, 14);
  }
  return last.length >= 3 ? last.slice(0, 14) : `${parts[0][0]}. ${last}`.slice(0, 14);
}

export function assignUniqueJerseyNumbers(positions: Position[]): number[] {
  const preferred: Record<Position, number[]> = {
    GOL: [1, 12, 23],
    LD: [2, 22, 13, 32],
    ZAG: [3, 4, 14, 15, 25],
    LE: [6, 16, 26, 36],
    VOL: [5, 17, 21, 28],
    MC: [8, 18, 20, 15],
    MEI: [10, 14, 20, 27],
    PD: [7, 19, 27, 30],
    ATA: [9, 19, 29, 99],
    PE: [11, 17, 23, 27],
  };
  const used = new Set<number>();
  return positions.map((pos, idx) => {
    if (idx === 0) {
      used.add(1);
      return 1;
    }
    const list = preferred[pos] ?? [];
    for (const num of list) {
      if (!used.has(num)) {
        used.add(num);
        return num;
      }
    }
    for (let fallback = 2; fallback <= 99; fallback++) {
      if (!used.has(fallback)) {
        used.add(fallback);
        return fallback;
      }
    }
    return idx + 1;
  });
}

// ============================================================================
// Formation Base Coordinates (Unified 0..100 Space)
// ============================================================================

export function getBaseSlotCoord(
  formation: FormationName,
  side: 'home' | 'away',
  slotIdx: number
): { x: number; y: number; position: Position; group: PositionGroup } {
  const form = FORMATIONS[formation] ?? FORMATIONS['4-3-3'];
  const slot = form.slots[slotIdx] ?? form.slots[0];
  // Home attacks left -> right (GK at x~6, ST at x~72). Away mirrors horizontally & vertically.
  const x = side === 'home' ? slot.pitchX : 100 - slot.pitchX;
  const y = side === 'home' ? slot.pitchY : 100 - slot.pitchY;
  return { x, y, position: slot.position, group: slot.group };
}

function getKickoffSlotCoord(
  formation: FormationName,
  side: 'home' | 'away',
  slotIdx: number,
  kickingSide: 'home' | 'away'
): PitchCoord {
  const base = getBaseSlotCoord(formation, side, slotIdx);
  if (slotIdx === 0) {
    return { x: side === 'home' ? 5.5 : 94.5, y: 50 };
  }
  const isHome = side === 'home';
  // Compress everyone strictly inside own half
  let kx = isHome
    ? clamp(10 + ((base.x - 6) / 72) * 37, 12, 47.5)
    : clamp(90 - ((94 - base.x) / 72) * 37, 52.5, 88);
  let ky = base.y;

  // Put the striker on the spot if kicking off; otherwise keep outside center circle (r >= 10.5)
  const isPrimaryStriker = slotIdx === 9 || (slotIdx === 10 && base.group === 'ATA');
  if (side === kickingSide && slotIdx === 9) {
    kx = isHome ? 49.4 : 50.6;
    ky = 50;
  } else if (side === kickingSide && isPrimaryStriker) {
    kx = isHome ? 47.2 : 52.8;
    ky = 54.5;
  } else {
    const distFromCenter = Math.hypot(kx - 50, ky - 50);
    if (distFromCenter < 11.2) {
      kx = isHome ? Math.min(kx, 38.8) : Math.max(kx, 61.2);
    }
  }
  return { x: kx, y: ky };
}

// ============================================================================
// Play Classification & Choreography Script Builder (Read-Only on Engine Events)
// ============================================================================

export function classifyPlaySubType(
  ev: MatchEvent,
  prevEvent: MatchEvent | null,
  attModel: GameModel
): PlaySubType {
  const txt = ev.texto.toLowerCase();
  const dist = Math.hypot(ev.destino.x - ev.origem.x, ev.destino.y - ev.origem.y);
  const dy = Math.abs(ev.destino.y - ev.origem.y);
  const dxForward = ev.lado === 'home' ? ev.destino.x - ev.origem.x : ev.origem.x - ev.destino.x;

  switch (ev.tipo) {
    case 'kickoff':
      return 'kickoff';
    case 'second_half':
      return 'second_half';
    case 'halftime':
      return 'halftime';
    case 'fulltime':
      return 'fulltime';
    case 'added_time':
      return 'added_time';
    case 'tactic_change':
      return 'tactic_change';
    case 'substitution':
      return 'substitution';
    case 'injury':
      return 'injury';
    case 'corner':
      return 'corner_kick';
    case 'foul':
      if (txt.includes('impedimento') || txt.includes('impedido')) return 'offside';
      return 'free_kick_foul';
    case 'yellow_card':
      return 'yellow_card';
    case 'red_card':
      return 'red_card';
    case 'penalty_awarded':
      return 'penalty_setup';
    case 'penalty_goal':
      return 'penalty_goal';
    case 'penalty_missed':
      return 'penalty_saved';
    case 'cross': {
      const isLow = txt.includes('rasteir') || dist < 17;
      return isLow ? 'low_cross' : 'lofted_cross';
    }
    case 'dribble': {
      if (txt.includes('pressão alta') || txt.includes('rouba a bola')) return 'press_steal';
      if (txt.includes('dispara') || txt.includes('velocidade') || txt.includes('contra-ataque')) return 'counter_carry';
      if (txt.includes('limpa') || txt.includes('ginga') || txt.includes('drible curto')) return 'skill_dribble';
      return 'carry_dribble';
    }
    case 'pass': {
      if (txt.includes('impedimento') || txt.includes('impedido')) return 'offside';
      if (
        txt.includes('arremesso lateral') ||
        txt.includes('cobra o lateral') ||
        ev.origem.y <= 3.5 ||
        ev.origem.y >= 96.5
      ) {
        return 'throw_in';
      }
      if (txt.includes('inversão') || txt.includes('inverte') || txt.includes('lado a lado') || dy >= 36) {
        return 'long_switch';
      }
      if (
        txt.includes('ligação direta') ||
        txt.includes('pelo alto') ||
        txt.includes('esticada') ||
        (dist >= 34 && attModel === 'Bola longa')
      ) {
        return 'long_ball_aerial';
      }
      if (txt.includes('tabela') || txt.includes('toque curto')) return 'one_two';
      if (
        txt.includes('enfia') ||
        txt.includes('entre os zagueiros') ||
        txt.includes('costas da zaga') ||
        txt.includes('contra-ataque') ||
        (dxForward >= 24 && dist >= 25)
      ) {
        return 'through_ball';
      }
      if (txt.includes('recua') || dxForward < -4) return 'back_pass';
      return 'short_pass';
    }
    case 'goal': {
      if (txt.includes('sobe mais alto') || txt.includes('testa') || txt.includes('cabeça') || prevEvent?.tipo === 'cross') {
        return 'shot_goal_header';
      }
      if (txt.includes('fora da área') || txt.includes('foguete') || dist >= 22) {
        return 'shot_goal_long';
      }
      return 'shot_goal_box';
    }
    case 'shot_saved': {
      const isCleanCatch = txt.includes('firme') && !txt.includes('espalma');
      return isCleanCatch ? 'shot_saved_catch' : 'shot_saved_rebound';
    }
    case 'shot_post':
      return 'shot_post_ricochet';
    case 'shot_off':
      return 'shot_off_target';
  }
}

function resolveSlotIndex(
  actors: PitchActorState[],
  playerId: string | undefined,
  nearCoord: PitchCoord,
  preferGk = false
): number {
  if (playerId) {
    const exact = actors.findIndex((a) => a.playerId === playerId && !a.isSentOff);
    if (exact !== -1) return exact;
  }
  if (preferGk) return 0;
  let bestIdx = 1;
  let bestDist = Infinity;
  for (let i = 1; i < actors.length; i++) {
    if (actors[i].isSentOff) continue;
    const d = Math.hypot(actors[i].x - nearCoord.x, actors[i].y - nearCoord.y);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function buildChoreographedPlay(
  ev: MatchEvent,
  state: PitchSimulationState,
  attModel: GameModel
): ChoreographedPlay {
  const prevEv = state.activePlay?.event ?? null;
  const subType = classifyPlaySubType(ev, prevEv, attModel);
  const isHome = ev.lado === 'home';
  const isAway = ev.lado === 'away';
  const primarySide: 'home' | 'away' | 'neutral' = isHome ? 'home' : isAway ? 'away' : 'neutral';

  const attActors = primarySide === 'away' ? state.awayActors : state.homeActors;
  const defActors = primarySide === 'away' ? state.homeActors : state.awayActors;

  // Resolve primary actor
  const primarySlot =
    primarySide === 'neutral'
      ? -1
      : resolveSlotIndex(attActors, ev.playerId, ev.origem, false);

  // Resolve secondary actor (receiver on passes/crosses, GK on shot_saved/penalty_missed, subbed-out player on substitution)
  let secondarySide: 'home' | 'away' | 'neutral' = primarySide;
  let secondarySlot = -1;
  if (ev.tipo === 'shot_saved' || ev.tipo === 'penalty_missed') {
    secondarySide = primarySide === 'home' ? 'away' : 'home';
    secondarySlot = 0; // opposing GK
  } else if (ev.secondaryPlayerId && primarySide !== 'neutral') {
    const inAtt = attActors.findIndex((a) => a.playerId === ev.secondaryPlayerId && !a.isSentOff);
    if (inAtt !== -1) {
      secondarySide = primarySide;
      secondarySlot = inAtt;
    } else {
      const inDef = defActors.findIndex((a) => a.playerId === ev.secondaryPlayerId && !a.isSentOff);
      if (inDef !== -1) {
        secondarySide = primarySide === 'home' ? 'away' : 'home';
        secondarySlot = inDef;
      }
    }
  } else if (
    primarySide !== 'neutral' &&
    (ev.tipo === 'pass' || ev.tipo === 'cross' || ev.tipo === 'corner')
  ) {
    // Pick nearest non-primary teammate to destino
    let best = -1;
    let bestD = Infinity;
    for (let i = 1; i < attActors.length; i++) {
      if (i === primarySlot || attActors[i].isSentOff) continue;
      const d = Math.hypot(attActors[i].x - ev.destino.x, attActors[i].y - ev.destino.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    secondarySlot = best;
  }

  // Pick nearest defender to origem (for pressing/duels/fouls)
  let defenderSlot = -1;
  if (primarySide !== 'neutral') {
    let bestD = Infinity;
    for (let i = 1; i < defActors.length; i++) {
      if (defActors[i].isSentOff) continue;
      const d = Math.hypot(defActors[i].x - ev.origem.x, defActors[i].y - ev.origem.y);
      if (d < bestD) {
        bestD = d;
        defenderSlot = i;
      }
    }
  }

  const isSetPiece =
    subType === 'corner_kick' ||
    subType === 'throw_in' ||
    subType === 'offside' ||
    subType === 'penalty_setup' ||
    subType === 'penalty_goal' ||
    subType === 'penalty_saved' ||
    subType === 'kickoff' ||
    subType === 'second_half' ||
    subType === 'free_kick_foul' ||
    subType === 'yellow_card' ||
    subType === 'red_card';

  const isFreeKickEvent =
    subType === 'free_kick_foul' || subType === 'yellow_card' || subType === 'red_card';

  // Compute exact distance & angle to defending goal for free-kick wall sizing (1..4 players)
  let wallSize = 0;
  let isDangerousFreeKick = false;
  if (isFreeKickEvent && (ev.lado === 'home' || ev.lado === 'away')) {
    // On foul/card events, ev.lado is the FOULING (defending) side; attacking side shoots at ev.lado's goal!
    const targetGoalX = ev.lado === 'home' ? 0 : 100;
    const distToGoal = Math.hypot(targetGoalX - ev.origem.x, 50 - ev.origem.y);
    const angleRad = Math.abs(Math.atan2(50 - ev.origem.y, Math.abs(targetGoalX - ev.origem.x)));
    if (distToGoal <= 44) {
      isDangerousFreeKick = true;
      if (distToGoal <= 26 && angleRad < 0.52) {
        wallSize = 4;
      } else if (distToGoal <= 34 && angleRad < 0.72) {
        wallSize = 3;
      } else if (distToGoal <= 42) {
        wallSize = 2;
      } else {
        wallSize = 1;
      }
    } else {
      wallSize = 1;
    }
  }

  // Anchor corner ball strictly on the official corner quadrant arc
  const cornerSpot: PitchCoord | null =
    subType === 'corner_kick'
      ? {
          x: ev.lado === 'home' ? 99.4 : 0.6,
          y: ev.origem.y < 50 ? 1.1 : 98.9,
        }
      : null;

  const txt = ev.texto.toLowerCase();
  const isCounterAttack =
    subType === 'counter_carry' ||
    txt.includes('contra-ataque') ||
    txt.includes('costas da zaga') ||
    txt.includes('desarrumada') ||
    (prevEv !== null && prevEv.lado !== 'neutral' && ev.lado !== 'neutral' && prevEv.lado !== ev.lado && (ev.tipo === 'pass' || ev.tipo === 'dribble'));

  // Bridge calculation: prevent ball teleports when new event origin differs from current ball position
  const bridgeOrigin: PitchCoord = { x: state.ball.x, y: state.ball.y };
  const effectiveStart = cornerSpot ?? ev.origem;
  const gapDist = Math.hypot(effectiveStart.x - bridgeOrigin.x, effectiveStart.y - bridgeOrigin.y);
  const isInstantRestart =
    subType === 'kickoff' ||
    subType === 'second_half' ||
    subType === 'halftime' ||
    subType === 'fulltime' ||
    subType === 'added_time' ||
    subType === 'tactic_change';
  const bridgeNeeded = !isInstantRestart && gapDist > 3.5;

  // Phase breakpoints (0..1) tailored per play type so every play has clear prep -> exec -> recover
  let bridgeEnd = bridgeNeeded ? clamp(0.08 + gapDist * 0.0028, 0.1, 0.24) : 0;
  let prepEnd = bridgeEnd + 0.12;
  let execEnd = 0.86;

  if (subType === 'corner_kick') {
    bridgeEnd = bridgeNeeded ? 0.12 : 0.04;
    prepEnd = 0.48; // mandatory preparation: taker reaches flag, ball on arc, attackers & defenders pack box!
    execEnd = 0.88;
  } else if (subType === 'throw_in') {
    bridgeEnd = bridgeNeeded ? 0.12 : 0.04;
    prepEnd = 0.38; // taker reaches touchline & teammates create angles
    execEnd = 0.84;
  } else if (subType === 'offside') {
    bridgeEnd = bridgeNeeded ? 0.1 : 0;
    prepEnd = 0.45;
    execEnd = 0.88;
  } else if (subType === 'penalty_setup') {
    bridgeEnd = bridgeNeeded ? 0.16 : 0.05;
    prepEnd = 0.8;
    execEnd = 0.95;
  } else if (subType === 'penalty_goal' || subType === 'penalty_saved') {
    bridgeEnd = 0;
    prepEnd = 0.34; // dramatic run-up
    execEnd = 0.62; // fast strike
  } else if (subType === 'shot_goal_header' || subType === 'shot_goal_long' || subType === 'shot_goal_box') {
    prepEnd = bridgeEnd + 0.14;
    execEnd = 0.56; // crisp shot followed by net ripple & celebration
  } else if (subType === 'shot_saved_rebound' || subType === 'shot_post_ricochet') {
    prepEnd = bridgeEnd + 0.12;
    execEnd = 0.56; // strike lands at 0.56, then 0.56..1.0 shows live rebound / ricochet!
  } else if (subType === 'shot_saved_catch' || subType === 'shot_off_target') {
    prepEnd = bridgeEnd + 0.12;
    execEnd = 0.68;
  } else if (subType === 'free_kick_foul' || subType === 'yellow_card' || subType === 'red_card') {
    bridgeEnd = bridgeNeeded ? 0.12 : 0;
    prepEnd = isDangerousFreeKick ? 0.52 : bridgeEnd + 0.24; // mandatory wall + GK alignment before kick!
    execEnd = 0.88;
  } else if (subType === 'kickoff' || subType === 'second_half') {
    bridgeEnd = 0;
    prepEnd = 0.36;
    execEnd = 0.84;
  } else if (subType === 'short_pass' || subType === 'one_two' || subType === 'back_pass') {
    prepEnd = bridgeEnd + 0.1;
    execEnd = 0.82;
  } else if (subType === 'long_switch' || subType === 'long_ball_aerial' || subType === 'lofted_cross') {
    prepEnd = bridgeEnd + 0.14;
    execEnd = 0.86;
  } else if (subType === 'carry_dribble' || subType === 'counter_carry' || subType === 'skill_dribble' || subType === 'press_steal') {
    prepEnd = bridgeEnd + 0.08;
    execEnd = 0.9;
  }

  // Ballistic arc & swerve parameters
  const dist = Math.hypot(ev.destino.x - ev.origem.x, ev.destino.y - ev.origem.y);
  let peakHeight = 0;
  let curveMagnitude = 0;
  let curveSign = seededUnit(ev.id, 11) > 0.5 ? 1 : -1;

  if (subType === 'corner_kick') {
    peakHeight = 12.5;
    // Inswinger or outswinger bend toward/away from goal
    curveSign = ev.origem.y < 50 ? 1 : -1;
    curveMagnitude = 5.4;
  } else if (subType === 'throw_in') {
    peakHeight = 4.6;
    curveMagnitude = 0.6;
  } else if (subType === 'lofted_cross') {
    peakHeight = clamp(7.5 + dist * 0.14, 7.5, 13.5);
    curveSign = ev.origem.y < 50 ? 1 : -1;
    curveMagnitude = 4.2;
  } else if (subType === 'low_cross') {
    peakHeight = 1.6;
    curveSign = ev.origem.y < 50 ? 1 : -1;
    curveMagnitude = 2.0;
  } else if (subType === 'long_switch' || subType === 'long_ball_aerial') {
    peakHeight = clamp(7 + dist * 0.18, 8.5, 15.5);
    curveMagnitude = 3.2;
  } else if (subType === 'through_ball') {
    peakHeight = dist > 26 ? 3.2 : 0.6;
    curveMagnitude = 2.4;
  } else if (subType === 'shot_goal_long') {
    peakHeight = 6.2;
    curveMagnitude = 3.4;
  } else if (subType === 'shot_goal_header') {
    peakHeight = 4.8;
    curveMagnitude = 0.8;
  } else if (subType === 'shot_goal_box' || subType === 'penalty_goal') {
    peakHeight = 3.4;
    curveMagnitude = 1.8;
  } else if (subType === 'shot_saved_rebound' || subType === 'shot_saved_catch' || subType === 'penalty_saved') {
    peakHeight = 3.6;
    curveMagnitude = 1.6;
  } else if (subType === 'shot_post_ricochet') {
    peakHeight = 4.4;
    curveMagnitude = 2.0;
  } else if (subType === 'shot_off_target') {
    peakHeight = 6.5;
    curveMagnitude = 2.2;
  } else {
    peakHeight = 0.4;
    curveMagnitude = dist > 16 ? 1.1 : 0.4;
  }

  // Rebound / ricochet target for saved parries and woodwork hits
  let reboundTarget: PitchCoord | null = null;
  if (subType === 'shot_saved_rebound' || subType === 'penalty_saved') {
    const dirBack = isHome ? -1 : 1;
    const lateral = (ev.destino.y < 50 ? -1 : 1) * (8 + seededUnit(ev.id, 3) * 10);
    reboundTarget = {
      x: clamp(ev.destino.x + dirBack * (7 + seededUnit(ev.id, 2) * 8), 6, 94),
      y: clamp(ev.destino.y + lateral, 14, 86),
    };
  } else if (subType === 'shot_post_ricochet') {
    const dirBack = isHome ? -1 : 1;
    const lateral = (ev.destino.y < 50 ? 1 : -1) * (6 + seededUnit(ev.id, 4) * 9);
    reboundTarget = {
      x: clamp(ev.destino.x + dirBack * (9 + seededUnit(ev.id, 5) * 7), 8, 92),
      y: clamp(ev.destino.y + lateral, 18, 82),
    };
  }

  const goalNetSide: 'home' | 'away' | null =
    ev.tipo === 'goal' || ev.tipo === 'penalty_goal'
      ? isHome
        ? 'away' // home scores into right (away) goal
        : 'home' // away scores into left (home) goal
      : null;

  return {
    eventId: ev.id,
    event: ev,
    subType,
    bridgeOrigin,
    releaseOrigin: null,
    bridgeNeeded,
    bridgeEnd,
    prepEnd,
    execEnd,
    curveSign,
    curveMagnitude,
    peakHeight,
    reboundTarget,
    primarySide,
    primarySlot,
    secondarySide,
    secondarySlot,
    defenderSlot,
    isCounterAttack,
    isSetPiece,
    isDangerousFreeKick,
    wallSize,
    cornerSpot,
    goalNetSide,
  };
}

// ============================================================================
// Initial State Construction
// ============================================================================

function getNaturalGroup(pos: Position): PositionGroup {
  if (pos === 'GOL') return 'GOL';
  if (pos === 'ZAG' || pos === 'LD' || pos === 'LE') return 'DEF';
  if (pos === 'VOL' || pos === 'MC' || pos === 'MEI') return 'MEI';
  return 'ATA';
}

function createActorsForSide(
  formation: FormationName,
  side: 'home' | 'away',
  players: Player[]
): PitchActorState[] {
  const form = FORMATIONS[formation] ?? FORMATIONS['4-3-3'];
  const initialFacing = side === 'home' ? 0 : Math.PI;
  const numbers = assignUniqueJerseyNumbers(form.slots.map((s) => s.position));
  return form.slots.map((slot, idx) => {
    const coord = getKickoffSlotCoord(formation, side, idx, 'home');
    const pl = players[idx];
    const natPos = (pl?.posicao ?? slot.position) as Position;
    return {
      slotIdx: idx,
      side,
      playerId: pl?.id ?? `${side}_${idx}`,
      name: pl?.nome ?? slot.label,
      shortName: pl ? shortPlayerName(pl.nome) : slot.label,
      number: numbers[idx],
      position: slot.position,
      group: slot.group,
      naturalPosition: natPos,
      naturalGroup: getNaturalGroup(natPos),
      slotLabel: slot.label,
      subbedIn: false,
      isGk: idx === 0 || slot.group === 'GOL',
      x: coord.x,
      y: coord.y,
      vx: 0,
      vy: 0,
      ax: 0,
      ay: 0,
      facing: initialFacing,
      stridePhase: (idx * 0.9) % (Math.PI * 2),
      speedNorm: 0,
      state: idx === 0 ? 'gk_ready' : 'idle',
      stamina: pl?.condicaoFisica ?? 92,
      isSentOff: false,
      hasYellow: false,
      isActivePrimary: false,
      isActiveSecondary: false,
      kickPulse: 0,
      diveDirY: 0,
      diveAmount: 0,
      targetX: coord.x,
      targetY: coord.y,
    };
  });
}

export function createInitialPitchState(
  homeFormation: FormationName,
  awayFormation: FormationName,
  homePlayers: Player[],
  awayPlayers: Player[]
): PitchSimulationState {
  return {
    initialized: true,
    elapsed: 0,
    homeActors: createActorsForSide(homeFormation, 'home', homePlayers),
    awayActors: createActorsForSide(awayFormation, 'away', awayPlayers),
    ball: {
      x: 50,
      y: 50,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spin: 0,
      state: 'dead_ball',
      trail: [],
      bounceRipple: null,
    },
    camera: {
      x: 50,
      y: 50,
      vx: 0,
      vy: 0,
      zoom: 1.0,
      vZoom: 0,
    },
    activePlay: null,
    eventQueue: [],
    lastPossession: 'home',
    homePhase: 'organized_attack',
    awayPhase: 'organized_defense',
    currentPhase: 'prepare',
    netRippleLeft: { intensity: 0, impactY: 50 },
    netRippleRight: { intensity: 0, impactY: 50 },
    effectCue: null,
    lastEventId: null,
    lastEventMinute: 0,
    sentOffIds: new Set(),
    yellowedIds: new Set(),
    smoothedBallX: 50,
    smoothedBallY: 50,
    possessionMomentum: 0,
    passCue: null,
  };
}

// ============================================================================
// Tactical Phase Determination & Player Identity-Preserving Roster Sync
// ============================================================================

function syncRosterMetadata(
  actors: PitchActorState[],
  formation: FormationName,
  side: 'home' | 'away',
  players: Player[],
  sentOffIds: Set<string>,
  yellowedIds: Set<string>,
  minute: number,
  elapsed: number
) {
  const form = FORMATIONS[formation] ?? FORMATIONS['4-3-3'];
  const numbers = assignUniqueJerseyNumbers(form.slots.map((s) => s.position));

  // Snapshot previous kinematic states keyed by playerId so position swaps & formation shifts
  // NEVER teleport player identities—each player physically runs to their new tactical role!
  const prevById = new Map<string, PitchActorState>();
  for (let i = 0; i < actors.length; i++) {
    prevById.set(actors[i].playerId, { ...actors[i] });
  }

  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    const slot = form.slots[i] ?? form.slots[0];
    const pl = players[i];

    a.slotIdx = i;
    a.position = slot.position;
    a.group = slot.group;
    a.slotLabel = slot.label;
    a.isGk = i === 0 || slot.group === 'GOL';

    if (pl) {
      const prevSelf = prevById.get(pl.id);
      const natPos = pl.posicao as Position;
      a.naturalPosition = natPos;
      a.naturalGroup = getNaturalGroup(natPos);

      if (prevSelf) {
        // Player was already on the pitch (same slot, swapped slot, or shifted formation):
        // Preserve their exact physical coordinates, velocity, jersey number & facing!
        a.playerId = pl.id;
        a.name = pl.nome;
        a.shortName = shortPlayerName(pl.nome);
        a.x = prevSelf.x;
        a.y = prevSelf.y;
        a.vx = prevSelf.vx;
        a.vy = prevSelf.vy;
        a.ax = prevSelf.ax;
        a.ay = prevSelf.ay;
        a.facing = prevSelf.facing;
        a.stridePhase = prevSelf.stridePhase;
        a.number = prevSelf.number;
        a.subbedIn = prevSelf.subbedIn;
        const baseStam = pl.condicaoFisica ?? 90;
        const drain = a.isGk ? minute * 0.08 : minute * 0.34;
        a.stamina = clamp(prevSelf.subbedIn ? Math.max(70, baseStam - drain * 0.35) : baseStam - drain, 28, 100);
      } else {
        // Brand-new substitute entering the pitch!
        const prevWasPlaceholder = a.playerId.startsWith(`${side}_slot_`);
        a.playerId = pl.id;
        a.name = pl.nome;
        a.shortName = shortPlayerName(pl.nome);
        a.stamina = Math.max(85, pl.condicaoFisica ?? 92);
        a.number = numbers[i];
        if (elapsed > 0.35 || !prevWasPlaceholder) {
          // Spawn at technical touchline so substitute physically runs onto the pitch into their new role
          a.x = side === 'home' ? 47.5 : 52.5;
          a.y = 97.6;
          a.vx = 0;
          a.vy = -8;
          a.facing = -Math.PI * 0.5;
          a.subbedIn = true;
        }
      }
      a.isSentOff = sentOffIds.has(pl.id);
      a.hasYellow = yellowedIds.has(pl.id);
    } else {
      a.number = numbers[i];
      a.naturalPosition = slot.position;
      a.naturalGroup = slot.group;
      a.isSentOff = false;
      a.hasYellow = false;
    }
  }
}

function determineTeamPhases(
  play: ChoreographedPlay | null,
  phase: PlayPhase,
  possession: 'home' | 'away',
  homePosture: LivePosture,
  awayPosture: LivePosture,
  ballX: number
): { homePhase: TeamTacticalPhase; awayPhase: TeamTacticalPhase } {
  if (!play) {
    return { homePhase: 'organized_attack', awayPhase: 'organized_defense' };
  }
  const st = play.subType;
  if (st === 'halftime' || st === 'fulltime' || st === 'injury' || st === 'substitution') {
    return { homePhase: 'stoppage', awayPhase: 'stoppage' };
  }
  if ((st === 'shot_goal_box' || st === 'shot_goal_header' || st === 'shot_goal_long' || st === 'penalty_goal') && phase === 'recover') {
    return play.primarySide === 'home'
      ? { homePhase: 'celebration', awayPhase: 'stoppage' }
      : { homePhase: 'stoppage', awayPhase: 'celebration' };
  }
  if (play.isSetPiece) {
    return possession === 'home'
      ? { homePhase: 'set_piece_attack', awayPhase: 'set_piece_defense' }
      : { homePhase: 'set_piece_defense', awayPhase: 'set_piece_attack' };
  }

  const homeHasBall = possession === 'home';
  let homePhase: TeamTacticalPhase;
  let awayPhase: TeamTacticalPhase;

  if (homeHasBall) {
    homePhase = play.isCounterAttack
      ? 'counter_attack'
      : phase === 'bridge'
        ? 'transition_attack'
        : 'organized_attack';

    if (play.isCounterAttack) {
      awayPhase = 'transition_defense';
    } else if (awayPosture === 'Pressão' || (awayPosture === 'Atacar' && ballX < 58)) {
      awayPhase = 'high_press';
    } else if (awayPosture === 'Defender' || ballX > 72) {
      awayPhase = 'low_block';
    } else {
      awayPhase = 'organized_defense';
    }
  } else {
    awayPhase = play.isCounterAttack
      ? 'counter_attack'
      : phase === 'bridge'
        ? 'transition_attack'
        : 'organized_attack';

    if (play.isCounterAttack) {
      homePhase = 'transition_defense';
    } else if (homePosture === 'Pressão' || (homePosture === 'Atacar' && ballX > 42)) {
      homePhase = 'high_press';
    } else if (homePosture === 'Defender' || ballX < 28) {
      homePhase = 'low_block';
    } else {
      homePhase = 'organized_defense';
    }
  }

  return { homePhase, awayPhase };
}

function getPostureOffset(posture: LivePosture): number {
  switch (posture) {
    case 'Atacar':
      return 6.8;
    case 'Pressão':
      return 9.2;
    case 'Defender':
      return -7.5;
    default:
      return 0;
  }
}

/** Compute corner kick attacking and defending assignments cleanly in 0..100 space */
function getCornerTarget(
  actor: PitchActorState,
  isAttacking: boolean,
  attackDir: 1 | -1,
  cornerY: number,
  isTaker: boolean,
  phase: PlayPhase,
  execT: number
): { x: number; y: number; state: ActorState } {
  const goalX = attackDir === 1 ? 100 : 0;
  const topCorner = cornerY < 50;

  if (actor.isGk) {
    if (isAttacking) {
      return { x: attackDir === 1 ? 18 : 82, y: 50, state: 'gk_ready' };
    }
    // Defending GK commands the 6-yard box, slightly skewed toward corner side
    return {
      x: goalX - attackDir * 3.8,
      y: topCorner ? 47.5 : 52.5,
      state: phase === 'execute' ? 'gk_sweeping' : 'gk_ready',
    };
  }

  if (isTaker) {
    // Taker physically arrives right beside the corner flag arc during preparation, then strikes on execute
    const runUp = phase === 'prepare' ? 1.5 : 0.35;
    return {
      x: clamp(goalX - attackDir * (0.6 + runUp * 0.35), 0.9, 99.1),
      y: topCorner ? 1.8 : 98.2,
      state: phase === 'execute' ? 'passing' : 'set_piece_taker',
    };
  }

  // Run timing inside box once corner is struck
  const rush = phase === 'execute' || phase === 'recover' ? easeOutCubic(execT) : 0;

  if (isAttacking) {
    // 2 defenders stay back near halfway line against counters
    if (actor.slotIdx === 1 || actor.slotIdx === 4) {
      return {
        x: 50 - attackDir * 4,
        y: actor.slotIdx === 1 ? 34 : 66,
        state: 'marking',
      };
    }
    // Short option near corner
    if (actor.slotIdx === 6) {
      return {
        x: goalX - attackDir * 11,
        y: topCorner ? 16 : 84,
        state: 'jogging',
      };
    }
    // Edge-of-box rebound hunters
    if (actor.slotIdx === 5 || actor.slotIdx === 7) {
      return {
        x: goalX - attackDir * 21,
        y: actor.slotIdx === 5 ? 41 : 59,
        state: 'jogging',
      };
    }
    // Box attackers making dynamic near-post, penalty-spot, and far-post runs!
    const boxSlots: Record<number, { startX: number; endX: number; startY: number; endY: number }> = {
      2: { startX: 14, endX: 7.5, startY: topCorner ? 37 : 63, endY: topCorner ? 42 : 58 }, // CB near post
      3: { startX: 15, endX: 8.5, startY: topCorner ? 61 : 39, endY: topCorner ? 57 : 43 }, // CB far post
      8: { startX: 16, endX: 9.5, startY: 46, endY: 48 }, // Winger
      9: { startX: 13, endX: 6.5, startY: 50, endY: 50 }, // Striker central
      10: { startX: 15, endX: 8.8, startY: topCorner ? 67 : 33, endY: topCorner ? 60 : 40 }, // Far post runner
    };
    const b = boxSlots[actor.slotIdx] ?? { startX: 15, endX: 10, startY: 50, endY: 50 };
    return {
      x: goalX - attackDir * lerp(b.startX, b.endX, rush),
      y: lerp(b.startY, b.endY, rush),
      state: rush > 0.25 ? 'aerial_duel' : 'jogging',
    };
  } else {
    // Defending corner: 1 striker stays high for counter, rest pack 6-yard & penalty box
    if (actor.slotIdx === 9) {
      return {
        x: 50 - attackDir * 5,
        y: 50,
        state: 'idle',
      };
    }
    const defCoords: Record<number, { dx: number; y: number }> = {
      1: { dx: 5.5, y: topCorner ? 38 : 62 }, // Near-post guard
      2: { dx: 7.2, y: 46 }, // Zonal CB
      3: { dx: 7.2, y: 54 }, // Zonal CB
      4: { dx: 5.8, y: topCorner ? 62 : 38 }, // Far-post guard
      5: { dx: 11.5, y: 44 }, // Marker
      6: { dx: 11.5, y: 56 }, // Marker
      7: { dx: 16.5, y: topCorner ? 32 : 68 }, // Edge of box
      8: { dx: 12.0, y: topCorner ? 22 : 78 }, // Short-corner blocker
      10: { dx: 18.5, y: 50 }, // Second ball
    };
    const d = defCoords[actor.slotIdx] ?? { dx: 11, y: 50 };
    return {
      x: goalX - attackDir * (d.dx - rush * 1.4),
      y: d.y,
      state: rush > 0.35 ? 'aerial_duel' : 'marking',
    };
  }
}

/** Compute distance & angle-aware defensive wall (1..4 players) + GK alignment for free kicks */
function getFreeKickTarget(
  actor: PitchActorState,
  ballSpot: PitchCoord,
  isAttacking: boolean,
  attackDir: 1 | -1,
  isTaker: boolean,
  phase: PlayPhase,
  wallSize: number
): { x: number; y: number; state: ActorState } {
  const goalX = attackDir === 1 ? 100 : 0;
  if (actor.isGk) {
    if (isAttacking) return { x: attackDir === 1 ? 14 : 86, y: 50, state: 'gk_ready' };
    // Defending GK protects the far-post side uncovered by the wall, scaled by angle
    const angleBias = clamp((50 - ballSpot.y) / 36, -1, 1);
    const gkOffset = wallSize >= 3 ? (ballSpot.y < 50 ? 2.8 : -2.8) : angleBias * -2.2;
    return { x: goalX - attackDir * 2.6, y: clamp(50 + gkOffset, 44.5, 55.5), state: 'gk_ready' };
  }

  const vx = goalX - ballSpot.x;
  const vy = 50 - ballSpot.y;
  const dist = Math.max(1, Math.hypot(vx, vy));
  const ux = vx / dist;
  const uy = vy / dist;
  const px = -uy;
  const py = ux;

  if (isTaker) {
    const backDist = phase === 'prepare' ? 2.6 : 0.5;
    return {
      x: clamp(ballSpot.x - ux * backDist, 2, 98),
      y: clamp(ballSpot.y - uy * backDist, 3, 97),
      state: phase === 'execute' ? 'passing' : 'set_piece_taker',
    };
  }

  // Assign wall members strictly by wallSize (1..4) perpendicular to shot vector at 9.15m (~8.7u)
  const wallCandidateSlots = [5, 6, 7, 8].slice(0, clamp(wallSize, 1, 4));
  const wallPosIdx = wallCandidateSlots.indexOf(actor.slotIdx);
  if (!isAttacking && wallPosIdx !== -1) {
    const centeredIdx = wallPosIdx - (wallCandidateSlots.length - 1) * 0.5;
    const wallDist = Math.min(8.7, dist * 0.52);
    return {
      x: clamp(ballSpot.x + ux * wallDist + px * centeredIdx * 1.95, 4, 96),
      y: clamp(ballSpot.y + uy * wallDist + py * centeredIdx * 1.95, 6, 94),
      state: 'set_piece_wall',
    };
  }

  if (isAttacking) {
    const boxEdgeX = goalX - attackDir * 17.5;
    if (actor.group === 'ATA' || actor.slotIdx === 2 || actor.slotIdx === 3) {
      const spreadY = 28 + ((actor.slotIdx * 17) % 44);
      return { x: boxEdgeX, y: spreadY, state: 'jogging' };
    }
    return {
      x: clamp(ballSpot.x - attackDir * 14, 15, 85),
      y: clamp(24 + actor.slotIdx * 6, 16, 84),
      state: 'idle',
    };
  } else {
    // Defenders hold coherent offside line near 18-yard edge
    const lineX = goalX - attackDir * 15.8;
    if (actor.group === 'DEF') {
      const spreadY = 28 + (actor.slotIdx - 1) * 13;
      return { x: lineX, y: clamp(spreadY, 22, 78), state: 'marking' };
    }
    return {
      x: clamp(ballSpot.x - attackDir * 10, 14, 86),
      y: clamp(28 + actor.slotIdx * 5.5, 18, 82),
      state: 'marking',
    };
  }
}

/** Throw-in choreography along touchline with short & down-the-line options */
function getThrowInTarget(
  actor: PitchActorState,
  spot: PitchCoord,
  dest: PitchCoord,
  isAttacking: boolean,
  attackDir: 1 | -1,
  isTaker: boolean,
  isReceiver: boolean,
  phase: PlayPhase
): { x: number; y: number; state: ActorState } {
  const topLine = spot.y < 50;
  const lineY = topLine ? 1.6 : 98.4;
  const inward = topLine ? 1 : -1;

  if (actor.isGk) {
    return { x: isAttacking ? (attackDir === 1 ? 10 : 90) : (attackDir === 1 ? 94 : 6), y: 50, state: 'gk_ready' };
  }
  if (isTaker) {
    return {
      x: clamp(spot.x, 4, 96),
      y: lineY,
      state: phase === 'execute' ? 'passing' : 'set_piece_taker',
    };
  }
  if (isReceiver) {
    return {
      x: clamp(dest.x, 6, 94),
      y: clamp(dest.y, 6, 94),
      state: phase === 'execute' ? 'receiving' : 'jogging',
    };
  }
  if (isAttacking) {
    // Nearby teammates offer short triangle & down-the-line runs
    if (actor.slotIdx === 6 || actor.slotIdx === 7) {
      return {
        x: clamp(spot.x + attackDir * (actor.slotIdx === 6 ? 7 : -6), 8, 92),
        y: clamp(lineY + inward * 12, 10, 90),
        state: 'jogging',
      };
    }
    return {
      x: clamp(spot.x + (actor.slotIdx - 5) * 5.5, 10, 90),
      y: clamp(lineY + inward * (20 + (actor.slotIdx % 4) * 10), 12, 88),
      state: 'idle',
    };
  }
  // Defending team compresses tightly toward the throw-in flank
  return {
    x: clamp(spot.x - attackDir * (4 + (actor.slotIdx % 4) * 5), 8, 92),
    y: clamp(lineY + inward * (10 + (actor.slotIdx % 5) * 11), 10, 90),
    state: 'marking',
  };
}

/** Penalty kick choreography (everyone outside box except taker and GK) */
function getPenaltyTarget(
  actor: PitchActorState,
  isAttacking: boolean,
  attackDir: 1 | -1,
  isTaker: boolean,
  phase: PlayPhase,
  execT: number,
  ballDestY: number,
  isSaved: boolean
): { x: number; y: number; state: ActorState } {
  const goalX = attackDir === 1 ? 100 : 0;
  const penX = attackDir === 1 ? 89 : 11;

  if (actor.isGk) {
    if (isAttacking) return { x: attackDir === 1 ? 10 : 90, y: 50, state: 'gk_ready' };
    if (phase === 'execute' || phase === 'recover') {
      const diveY = isSaved ? ballDestY : ballDestY < 50 ? 55 : 45;
      return {
        x: goalX - attackDir * 1.4,
        y: lerp(50, clamp(diveY, 42, 58), easeOutCubic(execT)),
        state: 'gk_diving',
      };
    }
    return { x: goalX - attackDir * 1.3, y: 50, state: 'gk_ready' };
  }

  if (isTaker) {
    const runUp = phase === 'prepare' ? lerp(5.2, 0.9, execT) : phase === 'execute' ? 0.2 : -1.2;
    return {
      x: penX - attackDir * runUp,
      y: 50,
      state: phase === 'execute' ? 'shooting' : 'set_piece_taker',
    };
  }

  // All other players lined up outside penalty box arc (18-yard line is 16.5u from goal)
  const arcX = goalX - attackDir * 20.5;
  const sideBias = actor.slotIdx % 2 === 0 ? -1 : 1;
  const yOff = 12 + (actor.slotIdx % 5) * 6.5;
  const rush = phase === 'recover' ? 3.5 : 0;
  return {
    x: arcX + attackDir * rush,
    y: clamp(50 + sideBias * yOff, 14, 86),
    state: isAttacking ? 'jogging' : 'marking',
  };
}

// ============================================================================
// Ball Physics & Trajectory Evaluator
// ============================================================================

function computePlayPhase(
  play: ChoreographedPlay,
  progress: number
): { phase: PlayPhase; localT: number } {
  const p = clamp(progress, 0, 1);
  if (play.bridgeNeeded && p < play.bridgeEnd) {
    return { phase: 'bridge', localT: play.bridgeEnd > 0 ? p / play.bridgeEnd : 1 };
  }
  if (p < play.prepEnd) {
    const span = Math.max(0.001, play.prepEnd - play.bridgeEnd);
    return { phase: 'prepare', localT: (p - play.bridgeEnd) / span };
  }
  if (p < play.execEnd) {
    const span = Math.max(0.001, play.execEnd - play.prepEnd);
    return { phase: 'execute', localT: (p - play.prepEnd) / span };
  }
  const span = Math.max(0.001, 1 - play.execEnd);
  return { phase: 'recover', localT: (p - play.execEnd) / span };
}

function evaluateQuadraticBezier(
  p0: PitchCoord,
  p1: PitchCoord,
  p2: PitchCoord,
  t: number
): PitchCoord {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

function evaluateBallTrajectory(
  play: ChoreographedPlay,
  phase: PlayPhase,
  localT: number,
  primaryActor: PitchActorState | null,
  secondaryActor: PitchActorState | null,
  elapsed: number
): {
  x: number;
  y: number;
  z: number;
  state: BallState;
  justBounced: boolean;
  hitGoalNet: boolean;
  effectiveOrigin: PitchCoord;
  effectiveDest: PitchCoord;
} {
  const ev = play.event;
  const st = play.subType;

  // Bind open-play origin to the actual kicker's boot so the ball NEVER floats away from the player!
  const footPos: PitchCoord | null =
    primaryActor && !play.isSetPiece
      ? {
          x: clamp(primaryActor.x + Math.cos(primaryActor.facing) * 1.15, 1.5, 98.5),
          y: clamp(primaryActor.y + Math.sin(primaryActor.facing) * 1.15, 2.0, 98.0),
        }
      : null;

  const dest =
    secondaryActor &&
    !play.isSetPiece &&
    (ev.tipo === 'pass' || ev.tipo === 'cross') &&
    Math.hypot(secondaryActor.x - ev.destino.x, secondaryActor.y - ev.destino.y) < 16
      ? {
          x: lerp(ev.destino.x, secondaryActor.x, 0.55),
          y: lerp(ev.destino.y, secondaryActor.y, 0.55),
        }
      : ev.destino;

  // Special non-play stoppages
  if (st === 'halftime' || st === 'fulltime' || st === 'added_time' || st === 'tactic_change') {
    return {
      x: lerp(play.bridgeOrigin.x, 50, easeInOutSine(localT)),
      y: lerp(play.bridgeOrigin.y, 50, easeInOutSine(localT)),
      z: 0,
      state: 'dead_ball',
      justBounced: false,
      hitGoalNet: false,
      effectiveOrigin: play.bridgeOrigin,
      effectiveDest: { x: 50, y: 50 },
    };
  }

  const setPieceOrigin: PitchCoord =
    play.cornerSpot ??
    (st === 'throw_in'
      ? { x: clamp(ev.origem.x, 4, 96), y: ev.origem.y < 50 ? 1.3 : 98.7 }
      : ev.origem);

  // Phase 1: Smooth bridge from previous ball spot directly to kicker's boot (or set-piece spot)
  if (phase === 'bridge') {
    const bridgeTarget = play.isSetPiece ? setPieceOrigin : footPos ?? ev.origem;
    const t = easeInOutSine(localT);
    const dist = Math.hypot(bridgeTarget.x - play.bridgeOrigin.x, bridgeTarget.y - play.bridgeOrigin.y);
    const bridgeZ = dist > 22 ? Math.sin(t * Math.PI) * 4.5 : 0;
    return {
      x: lerp(play.bridgeOrigin.x, bridgeTarget.x, t),
      y: lerp(play.bridgeOrigin.y, bridgeTarget.y, t),
      z: bridgeZ,
      state: play.isSetPiece ? 'dead_ball' : bridgeZ > 0.5 ? 'in_flight_aerial' : 'in_flight_ground',
      justBounced: false,
      hitGoalNet: false,
      effectiveOrigin: play.bridgeOrigin,
      effectiveDest: bridgeTarget,
    };
  }

  // Phase 2: Preparation (ball held strictly at primary carrier's feet or exact set-piece spot)
  if (phase === 'prepare') {
    if (play.isSetPiece) {
      return {
        x: setPieceOrigin.x,
        y: setPieceOrigin.y,
        z: st === 'throw_in' ? 1.8 : 0,
        state: 'dead_ball',
        justBounced: false,
        hitGoalNet: false,
        effectiveOrigin: setPieceOrigin,
        effectiveDest: dest,
      };
    }
    const holdPt = footPos ?? ev.origem;
    return {
      x: holdPt.x,
      y: holdPt.y,
      z: 0,
      state: 'held',
      justBounced: false,
      hitGoalNet: false,
      effectiveOrigin: holdPt,
      effectiveDest: dest,
    };
  }

  // Lock exact release origin at the first frame of execute so kick contact is 100% seamless!
  if (!play.releaseOrigin) {
    play.releaseOrigin = play.isSetPiece
      ? { ...setPieceOrigin }
      : footPos
        ? { ...footPos }
        : { ...ev.origem };
  }
  const lockedOrigin = play.releaseOrigin;

  // Phase 3: Execution (ball moves along calculated trajectory from lockedOrigin -> dest)
  if (phase === 'execute') {
    // Stoppage/foul/card/sub/injury/offside keeps ball stationary near spot
    if (
      st === 'free_kick_foul' ||
      st === 'yellow_card' ||
      st === 'red_card' ||
      st === 'offside' ||
      st === 'penalty_setup' ||
      st === 'injury' ||
      st === 'substitution'
    ) {
      return {
        x: setPieceOrigin.x,
        y: setPieceOrigin.y,
        z: 0,
        state: 'dead_ball',
        justBounced: false,
        hitGoalNet: false,
        effectiveOrigin: setPieceOrigin,
        effectiveDest: setPieceOrigin,
      };
    }

    // Dribble / carry: ball stays physically glued ahead of carrier's feet with rhythmic touch cadence!
    if (
      st === 'carry_dribble' ||
      st === 'counter_carry' ||
      st === 'skill_dribble' ||
      st === 'press_steal'
    ) {
      const touchCadence = Math.abs(Math.sin(elapsed * 8.5));
      if (primaryActor) {
        const reach = 1.2 + touchCadence * 0.65;
        return {
          x: clamp(primaryActor.x + Math.cos(primaryActor.facing) * reach, 1.5, 98.5),
          y: clamp(primaryActor.y + Math.sin(primaryActor.facing) * reach, 2.0, 98.0),
          z: touchCadence < 0.22 ? 0.35 : 0,
          state: 'held',
          justBounced: false,
          hitGoalNet: false,
          effectiveOrigin: lockedOrigin,
          effectiveDest: dest,
        };
      }
      const t = easeInOutSine(localT);
      return {
        x: lerp(lockedOrigin.x, dest.x, t),
        y: lerp(lockedOrigin.y, dest.y, t),
        z: touchCadence < 0.25 ? 0.35 : 0,
        state: 'held',
        justBounced: false,
        hitGoalNet: false,
        effectiveOrigin: lockedOrigin,
        effectiveDest: dest,
      };
    }

    // Passes, crosses, corners, shots -> Bezier curve + realistic speed profile + altitude z
    const isShot =
      st === 'shot_goal_box' ||
      st === 'shot_goal_header' ||
      st === 'shot_goal_long' ||
      st === 'penalty_goal' ||
      st === 'shot_saved_catch' ||
      st === 'shot_saved_rebound' ||
      st === 'penalty_saved' ||
      st === 'shot_post_ricochet' ||
      st === 'shot_off_target';

    const isAerial = play.peakHeight >= 2.2;

    // Ground passes decelerate with grass friction; shots rocket fast with slight air drag
    const travelT = isShot ? easeOutQuad(localT) : isAerial ? localT : easeOutCubic(localT);

    // Goal target extends slightly inside the net so ball visibly hits the back mesh!
    const targetPt: PitchCoord =
      play.goalNetSide === 'away'
        ? { x: 101.6, y: clamp(dest.y, 43.2, 56.8) }
        : play.goalNetSide === 'home'
          ? { x: -1.6, y: clamp(dest.y, 43.2, 56.8) }
          : dest;

    const dx = targetPt.x - lockedOrigin.x;
    const dy = targetPt.y - lockedOrigin.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const perpX = (-dy / len) * play.curveSign * play.curveMagnitude;
    const perpY = (dx / len) * play.curveSign * play.curveMagnitude;

    const ctrl: PitchCoord = {
      x: (lockedOrigin.x + targetPt.x) * 0.5 + perpX,
      y: (lockedOrigin.y + targetPt.y) * 0.5 + perpY,
    };

    const pos = evaluateQuadraticBezier(lockedOrigin, ctrl, targetPt, travelT);

    // Height profile: parabolic arc with realistic late bounce for long aerial balls
    let z = 0;
    let justBounced = false;
    if (st === 'long_ball_aerial' || st === 'long_switch') {
      if (travelT < 0.82) {
        const arcT = travelT / 0.82;
        z = play.peakHeight * 4 * arcT * (1 - arcT);
      } else {
        const bounceT = (travelT - 0.82) / 0.18;
        z = play.peakHeight * 0.22 * 4 * bounceT * (1 - bounceT);
        if (bounceT < 0.14) justBounced = true;
      }
    } else if (isShot) {
      // Shots rise quickly and stay airborne into the goal/gloves
      z = play.peakHeight * Math.sin(travelT * Math.PI * 0.78);
    } else if (isAerial) {
      z = play.peakHeight * 4 * travelT * (1 - travelT);
    } else {
      z = 0;
    }

    const hitGoalNet = play.goalNetSide !== null && localT >= 0.88;
    const ballState: BallState =
      play.curveMagnitude >= 2.8 && isAerial
        ? 'curving'
        : isAerial
          ? 'in_flight_aerial'
          : 'in_flight_ground';

    return {
      x: pos.x,
      y: pos.y,
      z: Math.max(0, z),
      state: hitGoalNet ? 'in_net' : ballState,
      justBounced,
      hitGoalNet,
      effectiveOrigin: lockedOrigin,
      effectiveDest: targetPt,
    };
  }

  // Phase 4: Recovery / Resolution (rebounds, post ricochets, net settling, receiver control)
  if (play.goalNetSide !== null) {
    const netX = play.goalNetSide === 'away' ? 101.8 : -1.8;
    const netY = clamp(dest.y, 43.4, 56.6);
    const settleZ = Math.max(0, 1.8 * Math.exp(-localT * 4) * Math.abs(Math.cos(localT * Math.PI * 2.5)));
    return {
      x: netX,
      y: netY,
      z: settleZ,
      state: 'in_net',
      justBounced: false,
      hitGoalNet: localT < 0.2,
      effectiveOrigin: lockedOrigin,
      effectiveDest: { x: netX, y: netY },
    };
  }

  if (play.reboundTarget) {
    // Rebound after GK parry or woodwork ricochet with realistic decaying bounce!
    const t = easeOutCubic(localT);
    const rx = lerp(dest.x, play.reboundTarget.x, t);
    const ry = lerp(dest.y, play.reboundTarget.y, t);
    const bounceWave = Math.abs(Math.sin(localT * Math.PI * 2.2));
    const rz = 4.6 * (1 - localT * 0.85) * bounceWave;
    const justBounced = Math.abs(localT - 0.45) < 0.05 || Math.abs(localT - 0.9) < 0.05;
    return {
      x: rx,
      y: ry,
      z: Math.max(0, rz),
      state: 'rebound',
      justBounced,
      hitGoalNet: false,
      effectiveOrigin: dest,
      effectiveDest: play.reboundTarget,
    };
  }

  if (st === 'shot_off_target') {
    const outX = ev.lado === 'home' ? 102.5 : -2.5;
    const t = easeOutQuad(localT);
    return {
      x: lerp(dest.x, outX, t),
      y: dest.y,
      z: Math.max(0, 2.5 * (1 - t)),
      state: 'bouncing',
      justBounced: false,
      hitGoalNet: false,
      effectiveOrigin: lockedOrigin,
      effectiveDest: { x: outX, y: dest.y },
    };
  }

  // Ball controlled at destination (or receiver's feet)
  const recPt =
    secondaryActor && !play.isSetPiece && Math.hypot(secondaryActor.x - dest.x, secondaryActor.y - dest.y) < 12
      ? {
          x: clamp(secondaryActor.x + Math.cos(secondaryActor.facing) * 1.1, 1.5, 98.5),
          y: clamp(secondaryActor.y + Math.sin(secondaryActor.facing) * 1.1, 2.0, 98.0),
        }
      : dest;

  return {
    x: recPt.x,
    y: recPt.y,
    z: 0,
    state: play.isSetPiece ? 'dead_ball' : 'held',
    justBounced: false,
    hitGoalNet: false,
    effectiveOrigin: lockedOrigin,
    effectiveDest: recPt,
  };
}

// ============================================================================
// Intelligent Off-Ball & Tactical Target Solver (22 Players)
// ============================================================================

function computeSideTargets(
  actors: PitchActorState[],
  oppActors: PitchActorState[],
  side: 'home' | 'away',
  formation: FormationName,
  posture: LivePosture,
  model: GameModel,
  teamPhase: TeamTacticalPhase,
  play: ChoreographedPlay | null,
  playPhase: PlayPhase,
  localT: number,
  ballX: number,
  ballY: number,
  smoothedBallX: number,
  smoothedBallY: number,
  possession: 'home' | 'away'
) {
  const isHome = side === 'home';
  const attackDir: 1 | -1 = isHome ? 1 : -1;
  const ownGoalX = isHome ? 2.5 : 97.5;
  const hasPossession = possession === side;

  const activeOutfieldCount = actors.filter((a) => !a.isGk && !a.isSentOff).length;
  const manDownDeficit = Math.max(0, 10 - activeOutfieldCount);

  // Posture + GameModel shift profiles
  const postureShift = getPostureOffset(posture);
  let modelLineShift = 0;
  let widthFactor = 1.0;
  let compactX = 1.0;

  if (model === 'Posse de bola') {
    modelLineShift = hasPossession ? 4.5 : 2.0;
    widthFactor = hasPossession ? 1.12 : 0.9;
    compactX = 0.86;
  } else if (model === 'Contra-ataque') {
    modelLineShift = hasPossession ? (teamPhase === 'counter_attack' ? 10.5 : 2.5) : -6.5;
    widthFactor = hasPossession ? 1.04 : 0.84;
    compactX = hasPossession ? 1.08 : 0.78;
  } else if (model === 'Jogada pelas pontas') {
    modelLineShift = hasPossession ? 5.0 : -1.5;
    widthFactor = hasPossession ? 1.2 : 0.92;
    compactX = 0.96;
  } else if (model === 'Bola longa') {
    modelLineShift = hasPossession ? 6.5 : -4.0;
    widthFactor = 0.95;
    compactX = 1.12;
  } else if (model === 'Chute de fora') {
    modelLineShift = hasPossession ? 3.5 : -1.0;
    widthFactor = 0.96;
    compactX = 0.9;
  }

  // Numerical inferiority pulls the team slightly deeper & tighter horizontally
  if (manDownDeficit > 0) {
    modelLineShift -= manDownDeficit * 3.8;
    widthFactor *= 0.9;
    compactX *= 0.88;
  }

  // Ball-oriented lateral shift (realistic zonal sliding!)
  const lateralSlide = (smoothedBallY - 50) * (hasPossession ? 0.24 : 0.38);

  // Identify closest defender for pressing / second defender for cover when out of possession
  let presserSlot = -1;
  let coverSlot = -1;
  if (!hasPossession && teamPhase !== 'set_piece_defense' && teamPhase !== 'stoppage') {
    let best1 = Infinity;
    let best2 = Infinity;
    for (let i = 1; i < actors.length; i++) {
      if (actors[i].isSentOff) continue;
      const d = Math.hypot(actors[i].x - ballX, actors[i].y - ballY);
      if (d < best1) {
        best2 = best1;
        coverSlot = presserSlot;
        best1 = d;
        presserSlot = i;
      } else if (d < best2) {
        best2 = d;
        coverSlot = i;
      }
    }
  }

  const ev = play?.event ?? null;
  const subType = play?.subType ?? null;

  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    a.isActivePrimary = false;
    a.isActiveSecondary = false;
    a.kickPulse = 0;
    a.diveDirY = 0;
    a.diveAmount = 0;

    // 1. Sent-off players walk off to touchline and stay out of active play
    if (a.isSentOff) {
      a.targetX = isHome ? 46 : 54;
      a.targetY = 102;
      a.state = 'sent_off';
      continue;
    }

    const isPrimary = play !== null && play.primarySide === side && play.primarySlot === i;
    const isSecondary = play !== null && play.secondarySide === side && play.secondarySlot === i;
    a.isActivePrimary = isPrimary;
    a.isActiveSecondary = isSecondary;

    // 2. Special Set-Piece Formations
    if (play && subType === 'kickoff') {
      const k = getKickoffSlotCoord(formation, side, i, play.primarySide === 'away' ? 'away' : 'home');
      a.targetX = k.x;
      a.targetY = k.y;
      a.state = isPrimary ? 'set_piece_taker' : a.isGk ? 'gk_ready' : 'idle';
      continue;
    }
    if (play && subType === 'second_half') {
      const k = getKickoffSlotCoord(formation, side, i, 'away');
      a.targetX = k.x;
      a.targetY = k.y;
      a.state = isPrimary ? 'set_piece_taker' : a.isGk ? 'gk_ready' : 'idle';
      continue;
    }
    if (play && (subType === 'halftime' || subType === 'fulltime')) {
      a.targetX = 50 + (isHome ? -3 : 3) + (i - 5) * 1.4;
      a.targetY = 96;
      a.state = 'jogging';
      continue;
    }
    if (play && subType === 'corner_kick' && ev) {
      const cAttackDir: 1 | -1 = ev.lado === 'home' ? 1 : -1;
      const cTarget = getCornerTarget(
        a,
        hasPossession,
        cAttackDir,
        ev.origem.y,
        isPrimary,
        playPhase,
        localT
      );
      a.targetX = cTarget.x;
      a.targetY = cTarget.y;
      a.state = cTarget.state;
      if (isPrimary && playPhase === 'execute' && localT < 0.25) a.kickPulse = 1 - localT * 4;
      continue;
    }
    if (play && (subType === 'penalty_setup' || subType === 'penalty_goal' || subType === 'penalty_saved') && ev) {
      const pAttackDir: 1 | -1 = ev.lado === 'home' ? 1 : -1;
      const pTarget = getPenaltyTarget(
        a,
        hasPossession,
        pAttackDir,
        isPrimary,
        playPhase,
        localT,
        ev.destino.y,
        subType === 'penalty_saved'
      );
      a.targetX = pTarget.x;
      a.targetY = pTarget.y;
      a.state = pTarget.state;
      if (a.isGk && !hasPossession && (playPhase === 'execute' || playPhase === 'recover')) {
        a.diveDirY = pTarget.y < 50 ? -1 : 1;
        a.diveAmount = easeOutCubic(localT);
      }
      if (isPrimary && playPhase === 'execute' && localT < 0.35) a.kickPulse = 1 - localT / 0.35;
      continue;
    }
    if (play && subType === 'throw_in' && ev) {
      const tiAttackDir: 1 | -1 = ev.lado === 'home' ? 1 : -1;
      const tiTarget = getThrowInTarget(
        a,
        ev.origem,
        ev.destino,
        hasPossession,
        tiAttackDir,
        isPrimary,
        isSecondary,
        playPhase
      );
      a.targetX = tiTarget.x;
      a.targetY = tiTarget.y;
      a.state = tiTarget.state;
      if (isPrimary && playPhase === 'execute' && localT < 0.25) a.kickPulse = 1 - localT * 4;
      continue;
    }
    if (play && subType === 'offside' && ev) {
      const offAttackSide = ev.lado === 'home' ? 'home' : 'away';
      const isOffAtt = side === offAttackSide;
      const defGoalX = offAttackSide === 'home' ? 100 : 0;
      const lineX = clamp(ev.destino.x - (offAttackSide === 'home' ? 2.5 : -2.5), 16, 84);
      if (a.isGk) {
        a.targetX = isOffAtt ? (offAttackSide === 'home' ? 10 : 90) : defGoalX + (offAttackSide === 'home' ? -6 : 6);
        a.targetY = 50;
        a.state = 'gk_ready';
      } else if (!isOffAtt && a.group === 'DEF') {
        // Defenders hold crisp flat offside trap line
        const spreadY = 24 + ((a.slotIdx - 1) % 4) * 17;
        a.targetX = lineX;
        a.targetY = clamp(spreadY, 16, 84);
        a.state = 'marking';
      } else if (isOffAtt && isPrimary) {
        a.targetX = clamp(ev.destino.x, 8, 92);
        a.targetY = clamp(ev.destino.y, 12, 88);
        a.state = 'idle';
      } else {
        const baseOff = getBaseSlotCoord(formation, side, i);
        a.targetX = clamp(lerp(baseOff.x, lineX, 0.22), 8, 92);
        a.targetY = baseOff.y;
        a.state = 'jogging';
      }
      continue;
    }
    if (play && play.isDangerousFreeKick && ev) {
      // Note: on foul/card events, ev.lado is the FOULING (defending) club! So attacking side is the opposite.
      const attackingSide = ev.lado === 'home' ? 'away' : 'home';
      const isAtt = side === attackingSide;
      const fkDir: 1 | -1 = attackingSide === 'home' ? 1 : -1;
      const fkTaker = isAtt && i === 7;
      const fkTarget = getFreeKickTarget(
        a,
        ev.origem,
        isAtt,
        fkDir,
        fkTaker,
        playPhase,
        play.wallSize
      );
      a.targetX = fkTarget.x;
      a.targetY = fkTarget.y;
      a.state = fkTarget.state;
      continue;
    }

    // 3. Goal Celebration Choreography
    if (teamPhase === 'celebration' && ev) {
      const celebX = clamp(ev.origem.x + attackDir * 7, 14, 86);
      const celebY = ev.origem.y < 50 ? 12 : 88;
      if (isPrimary) {
        a.targetX = celebX;
        a.targetY = celebY;
        a.state = 'celebrating';
        continue;
      }
      if (isSecondary || a.group === 'ATA' || a.slotIdx === 7 || a.slotIdx === 8) {
        const angle = (i * 1.15) % (Math.PI * 2);
        a.targetX = clamp(celebX + Math.cos(angle) * 4.2, 10, 90);
        a.targetY = clamp(celebY + Math.sin(angle) * 4.2, 10, 90);
        a.state = 'celebrating';
        continue;
      }
    }

    // 4. Goalkeeper Intelligent Positioning & Diving
    if (a.isGk) {
      const ballDistToOwnGoal = Math.abs(ballX - ownGoalX);
      const isShotAtOwnGoal =
        play !== null &&
        play.primarySide !== side &&
        (ev?.tipo === 'goal' ||
          ev?.tipo === 'shot_saved' ||
          ev?.tipo === 'shot_post' ||
          ev?.tipo === 'shot_off');

      if (isShotAtOwnGoal && ev && (playPhase === 'execute' || playPhase === 'recover')) {
        const diveProgress = playPhase === 'execute' ? clamp(localT * 1.2, 0, 1) : 1;
        const diveTargetY = clamp(ev.destino.y, 41.5, 58.5);
        const reachX = isHome ? 4.4 : 95.6;
        a.targetX = reachX;
        a.targetY = lerp(50, diveTargetY, easeOutCubic(diveProgress));
        a.state = 'gk_diving';
        a.diveDirY = diveTargetY < 49.5 ? -1 : diveTargetY > 50.5 ? 1 : 0;
        a.diveAmount = easeOutCubic(diveProgress);
      } else {
        // Sweeper-keeper depth: steps forward when team attacks high, narrows angle when ball is close
        const sweepOut =
          ballDistToOwnGoal > 55
            ? 8.5
            : ballDistToOwnGoal > 30
              ? 5.0
              : 2.6;
        const angleY = 50 + clamp((ballY - 50) * 0.22, -7.5, 7.5);
        a.targetX = isHome ? ownGoalX + sweepOut : ownGoalX - sweepOut;
        a.targetY = angleY;
        a.state = sweepOut > 6.5 ? 'gk_sweeping' : 'gk_ready';
      }
      continue;
    }

    // 5. Primary Active Event Actor (Carrier / Passer / Shooter / Fouler)
    if (isPrimary && play && ev) {
      if (
        subType === 'carry_dribble' ||
        subType === 'counter_carry' ||
        subType === 'skill_dribble' ||
        subType === 'press_steal'
      ) {
        if (playPhase === 'bridge' || playPhase === 'prepare') {
          a.targetX = ev.origem.x;
          a.targetY = ev.origem.y;
          a.state = 'sprinting';
        } else {
          const carryT = playPhase === 'execute' ? easeInOutSine(localT) : 1;
          a.targetX = lerp(ev.origem.x, ev.destino.x, carryT);
          a.targetY = lerp(ev.origem.y, ev.destino.y, carryT);
          a.state = 'carrying';
        }
        continue;
      }

      if (subType === 'free_kick_foul' || subType === 'yellow_card' || subType === 'red_card') {
        a.targetX = clamp(ev.origem.x - attackDir * 2.2, 4, 96);
        a.targetY = clamp(ev.origem.y + 1.8, 6, 94);
        a.state = 'tackling';
        continue;
      }

      if (subType === 'injury') {
        a.targetX = ev.origem.x;
        a.targetY = ev.origem.y;
        a.state = 'injured';
        continue;
      }

      if (subType === 'substitution') {
        a.targetX = lerp(50, ev.destino.x, easeOutCubic(localT));
        a.targetY = lerp(98, ev.destino.y, easeOutCubic(localT));
        a.state = 'jogging';
        continue;
      }

      // Pass / Cross / Shot: stand at origem, plant & kick, then follow through
      const isShot =
        ev.tipo === 'goal' ||
        ev.tipo === 'shot_saved' ||
        ev.tipo === 'shot_post' ||
        ev.tipo === 'shot_off';
      if (playPhase === 'bridge' || playPhase === 'prepare') {
        a.targetX = ev.origem.x;
        a.targetY = ev.origem.y;
        a.state = 'carrying';
        if (playPhase === 'prepare') a.kickPulse = localT * 0.6;
      } else {
        // Natural follow-through step in direction of pass/shot
        const dx = ev.destino.x - ev.origem.x;
        const dy = ev.destino.y - ev.origem.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const follow = (isShot ? 3.0 : 4.2) * easeOutCubic(playPhase === 'execute' ? localT : 1);
        a.targetX = clamp(ev.origem.x + (dx / len) * follow, 4, 96);
        a.targetY = clamp(ev.origem.y + (dy / len) * follow, 5, 95);
        a.state = isShot ? 'shooting' : 'passing';
        if (playPhase === 'execute' && localT < 0.32) {
          a.kickPulse = 1 - localT / 0.32;
        }
      }
      continue;
    }

    // 6. Secondary Active Event Actor (Pass/Cross Receiver or Press Target)
    if (isSecondary && play && ev && (ev.tipo === 'pass' || ev.tipo === 'cross')) {
      if (playPhase === 'bridge' || playPhase === 'prepare') {
        // Start slightly behind destination so receiver visibly runs onto the ball!
        const leadBack = subType === 'through_ball' ? 7.5 : subType === 'lofted_cross' ? 5.5 : 3.2;
        a.targetX = clamp(ev.destino.x - attackDir * leadBack, 5, 95);
        a.targetY = clamp(ev.destino.y + (ev.destino.y < 50 ? 2.5 : -2.5), 6, 94);
        a.state = 'sprinting';
      } else {
        const arriveT = playPhase === 'execute' ? easeOutCubic(clamp(localT * 1.08, 0, 1)) : 1;
        const leadBack = subType === 'through_ball' ? 7.5 : subType === 'lofted_cross' ? 5.5 : 3.2;
        a.targetX = lerp(clamp(ev.destino.x - attackDir * leadBack, 5, 95), ev.destino.x, arriveT);
        a.targetY = lerp(clamp(ev.destino.y + (ev.destino.y < 50 ? 2.5 : -2.5), 6, 94), ev.destino.y, arriveT);
        a.state = subType === 'lofted_cross' ? 'aerial_duel' : 'receiving';
      }
      continue;
    }

    // 7. Dynamic Formation Morphing + Composition & 10-Man Red Card Reorganization
    const base = getBaseSlotCoord(formation, side, i);

    // Check if team has a red card: reorganize surviving players into cohesive lines without leaving a hole
    let effectiveGroup = a.group;
    let reorgShiftX = 0;
    let reorgTargetY: number | null = null;
    if (manDownDeficit > 0) {
      const sentOffDef = actors.some((p) => !p.isGk && p.isSentOff && p.group === 'DEF');
      // If a defender was sent off, the deepest surviving midfielder drops into the backline
      if (sentOffDef) {
        const dropBackCandidate = actors.find(
          (p) => !p.isGk && !p.isSentOff && (p.position === 'VOL' || p.group === 'MEI')
        );
        if (dropBackCandidate && dropBackCandidate.slotIdx === i) {
          effectiveGroup = 'DEF';
          reorgShiftX -= attackDir * 11;
        }
      }
      // Re-space surviving players evenly across each tactical line so no corridor is abandoned
      const linePeers = actors.filter((p) => {
        if (p.isGk || p.isSentOff) return false;
        const pGroup =
          sentOffDef &&
          p.slotIdx ===
            actors.find((c) => !c.isGk && !c.isSentOff && (c.position === 'VOL' || c.group === 'MEI'))
              ?.slotIdx
            ? 'DEF'
            : p.group;
        return pGroup === effectiveGroup;
      });
      if (linePeers.length > 0) {
        const sortedPeers = [...linePeers].sort((p1, p2) => {
          const y1 = getBaseSlotCoord(formation, side, p1.slotIdx).y;
          const y2 = getBaseSlotCoord(formation, side, p2.slotIdx).y;
          return y1 - y2;
        });
        const rank = sortedPeers.findIndex((p) => p.slotIdx === i);
        if (rank >= 0) {
          if (sortedPeers.length === 1) {
            reorgTargetY = 50;
          } else {
            const spanMin = effectiveGroup === 'DEF' ? 18 : effectiveGroup === 'MEI' ? 20 : 28;
            const spanMax = 100 - spanMin;
            reorgTargetY = spanMin + (rank / (sortedPeers.length - 1)) * (spanMax - spanMin);
          }
        }
      }
    }

    // Collective composition adjustment: e.g., subbing a VOL/ZAG into an ATA slot tightens block depth
    let extraDefensiveProfiles = 0;
    let extraAttackingProfiles = 0;
    for (let k = 1; k < actors.length; k++) {
      const p = actors[k];
      if (p.isSentOff) continue;
      if ((p.naturalPosition === 'VOL' || p.naturalGroup === 'DEF') && (p.group === 'ATA' || p.position === 'MEI')) {
        extraDefensiveProfiles++;
      } else if (p.naturalGroup === 'ATA' && (p.group === 'MEI' || p.group === 'DEF')) {
        extraAttackingProfiles++;
      }
    }
    const compositionShiftX = (extraAttackingProfiles - extraDefensiveProfiles) * 3.4;

    // Distinct In-Possession vs Out-of-Possession Formation Morphing
    let morphX = 0;
    let morphY = reorgTargetY !== null ? reorgTargetY : base.y;
    const isFullback = a.position === 'LD' || a.position === 'LE';
    const isWinger = a.position === 'PE' || a.position === 'PD';
    const isStriker = a.position === 'ATA';
    const isHoldingMid = a.position === 'VOL';
    const isMid = effectiveGroup === 'MEI';

    if (hasPossession) {
      // ATTACKING MORPH: expand width, push fullbacks/wingers high, anchor pivot for rest-defense
      if (a.position === 'ZAG' || effectiveGroup === 'DEF') {
        if (isFullback) {
          morphX += attackDir * (formation === '5-3-2' || formation === '3-5-2' ? 11.5 : 7.5);
          morphY = a.position === 'LE' ? Math.min(morphY, 13) : Math.max(morphY, 87);
        } else {
          morphX += attackDir * 5.0;
          morphY = morphY < 48 ? morphY - 3.5 : morphY > 52 ? morphY + 3.5 : morphY;
        }
      } else if (isHoldingMid) {
        morphX += attackDir * 1.5;
        morphY = lerp(morphY, 50, 0.25);
      } else if (isMid) {
        morphX += attackDir * 6.5;
      } else if (isWinger) {
        morphX += attackDir * 9.5;
        morphY = a.position === 'PE' ? Math.min(morphY, 15) : Math.max(morphY, 85);
      } else if (isStriker) {
        morphX += attackDir * 8.5;
      }
    } else {
      // DEFENSIVE MORPH: compact horizontal block, wingers track back into midfield line, narrow channels
      if (effectiveGroup === 'DEF') {
        morphX -= attackDir * (isFullback ? 5.5 : 4.5);
        morphY = lerp(morphY, 50, 0.22);
      } else if (isMid) {
        morphX -= attackDir * 6.5;
        morphY = lerp(morphY, 50, 0.24);
      } else if (isWinger) {
        // Wingers drop into a defensive 4-4-2 / 4-5-1 shape out of possession!
        morphX -= attackDir * 12.5;
        morphY = lerp(morphY, 50, 0.18);
      } else if (isStriker) {
        morphX -= attackDir * 9.0;
        morphY = lerp(morphY, 50, 0.28);
      }
    }

    // Shift base formation dynamically around ball x & y with compacting + GameModel identity
    const relFromMid = base.x + morphX + reorgShiftX - 50;
    let tx = 50 + relFromMid * compactX;
    let ty = 50 + (morphY - 50) * widthFactor;

    // Ball-following vertical shift (bounded so lines move cohesively, never teleporting)
    const ballShiftX = (smoothedBallX - 50) * 0.44;
    const phasePush =
      teamPhase === 'counter_attack'
        ? attackDir * 10.5
        : teamPhase === 'organized_attack'
          ? attackDir * 5.2
          : teamPhase === 'transition_attack'
            ? attackDir * 4.5
            : teamPhase === 'high_press'
              ? attackDir * 5.0
              : teamPhase === 'low_block'
                ? -attackDir * 9.0
                : teamPhase === 'transition_defense'
                  ? -attackDir * 6.8
                  : -attackDir * 3.0;

    tx +=
      ballShiftX +
      phasePush +
      attackDir * (postureShift * 0.72 + modelLineShift * 0.76 + compositionShiftX);
    ty += lateralSlide;

    let actorState: ActorState = 'jogging';

    // Role-specific intelligent off-ball runs
    if (hasPossession) {
      // Overlapping fullback on ball side (especially for Jogada pelas pontas / Atacar)
      if (isFullback) {
        const sameFlank = (a.position === 'LE' && ballY < 45) || (a.position === 'LD' && ballY > 55);
        if (sameFlank && (model === 'Jogada pelas pontas' || posture === 'Atacar' || teamPhase === 'organized_attack')) {
          tx += attackDir * (model === 'Jogada pelas pontas' ? 12 : 7.5);
          ty = a.position === 'LE' ? Math.min(ty, 12) : Math.max(ty, 88);
          actorState = 'sprinting';
        } else {
          // Weak-side fullback tucks in as rest-defense cover
          ty = lerp(ty, 50, 0.22);
          tx -= attackDir * 3.5;
        }
      }

      // Winger width & back-post infiltration (applies to ANY player assigned to PE/PD slot, e.g. LE moved to PE!)
      if (isWinger) {
        const ballInFinalThird = isHome ? ballX > 64 : ballX < 36;
        const ballOnOtherSide = (a.position === 'PE' && ballY > 58) || (a.position === 'PD' && ballY < 42);
        if (ballInFinalThird && ballOnOtherSide) {
          tx = isHome ? clamp(tx + 10, 74, 92) : clamp(tx - 10, 8, 26);
          ty = a.position === 'PE' ? 35 : 65;
          actorState = 'sprinting';
        } else if (model === 'Jogada pelas pontas') {
          ty = a.position === 'PE' ? 10 : 90;
          tx += attackDir * 5;
        }
      }

      // Striker pinning center-backs or darting in behind on counters/long balls
      if (isStriker) {
        if (a.naturalPosition === 'VOL' || a.naturalGroup === 'DEF') {
          // Defensive player filling in up front drops slightly deeper to link play & shield midfield
          tx -= attackDir * 7.5;
          actorState = 'jogging';
        } else if (teamPhase === 'counter_attack' || model === 'Bola longa' || model === 'Contra-ataque') {
          tx += attackDir * 11;
          actorState = 'sprinting';
        } else if (isHome ? ballX > 64 : ballX < 36) {
          tx = isHome ? clamp(ballX + 9, 76, 93) : clamp(ballX - 9, 7, 24);
          ty = lerp(ty, 50 + (ballY > 50 ? -9 : 9), 0.45);
          actorState = 'sprinting';
        }
      }

      // Midfielders create passing triangles / Zone 14 support
      if (isMid) {
        if (model === 'Posse de bola') {
          const dxB = tx - ballX;
          const dyB = ty - ballY;
          const dB = Math.hypot(dxB, dyB);
          if (dB > 22) {
            tx = lerp(tx, ballX + (dxB / dB) * 15, 0.35);
            ty = lerp(ty, ballY + (dyB / dB) * 15, 0.35);
          }
        } else if (model === 'Chute de fora' && (a.position === 'MEI' || a.position === 'MC')) {
          const zone14X = isHome ? 74 : 26;
          if (isHome ? ballX > 55 : ballX < 45) {
            tx = lerp(tx, zone14X, 0.45);
            ty = lerp(ty, 50 + (a.slotIdx % 2 === 0 ? -10 : 10), 0.35);
          }
        }
      }

      // Center-backs split slightly in build-up, hold high line in sustained attack
      if (a.position === 'ZAG') {
        const ownThird = isHome ? ballX < 40 : ballX > 60;
        if (ownThird && model === 'Posse de bola') {
          ty += a.slotIdx === 2 ? -5 : 5;
        }
      }
    } else {
      // OUT OF POSSESSION: Pressing, Cover, Compactness & Tracking Back
      if (i === presserSlot) {
        const goalSideX = ballX - attackDir * 2.8;
        const goalSideY = ballY + (50 - ballY) * 0.08;
        tx = clamp(goalSideX, 6, 94);
        ty = clamp(goalSideY, 6, 94);
        actorState =
          play && subType === 'press_steal' && playPhase === 'execute'
            ? 'tackling'
            : 'pressing';
      } else if (i === coverSlot) {
        tx = lerp(ballX, ownGoalX, 0.28);
        ty = lerp(ballY, 50, 0.25);
        actorState = 'marking';
      } else if (teamPhase === 'transition_defense') {
        tx = lerp(tx, ownGoalX, 0.26);
        ty = lerp(ty, 50, 0.22);
        actorState = 'tracking_back';
      } else if (teamPhase === 'high_press' && (effectiveGroup === 'ATA' || effectiveGroup === 'MEI')) {
        const oppRef = oppActors[Math.min(oppActors.length - 1, Math.max(1, 10 - i))];
        if (oppRef && !oppRef.isSentOff) {
          tx = lerp(tx, oppRef.x - attackDir * 2.5, 0.45);
          ty = lerp(ty, oppRef.y, 0.42);
        }
        actorState = 'pressing';
      } else {
        if (effectiveGroup === 'DEF') {
          const maxLineX = isHome ? Math.min(46, ballX - 8) : Math.max(54, ballX + 8);
          tx = isHome ? Math.min(tx, maxLineX) : Math.max(tx, maxLineX);
          ty = lerp(ty, 50 + (ballY - 50) * 0.42, 0.24);
          actorState = 'marking';
        } else if (effectiveGroup === 'MEI') {
          ty = lerp(ty, 50 + (ballY - 50) * 0.35, 0.2);
          actorState = 'marking';
        }
      }
    }

    // Clamp cleanly inside pitch playing boundaries
    a.targetX = clamp(tx, 5.5, 94.5);
    a.targetY = clamp(ty, 4.5, 95.5);
    a.state = actorState;
  }
}

// ============================================================================
// Physics Integrator: Acceleration, Deceleration, Max Speed & Separation
// ============================================================================

function getActorMaxSpeed(actor: PitchActorState): number {
  if (actor.isSentOff) return 11;
  if (actor.isGk) {
    if (actor.state === 'gk_diving') return 26;
    if (actor.state === 'gk_sweeping') return 17;
    return 13.5;
  }
  // Fatigue softly reduces top sprint speed late in the match
  const staminaMod = 0.88 + (actor.stamina / 100) * 0.14;
  switch (actor.state) {
    case 'sprinting':
    case 'tracking_back':
    case 'aerial_duel':
      return 23.5 * staminaMod;
    case 'carrying':
    case 'pressing':
    case 'receiving':
    case 'tackling':
    case 'celebrating':
      return 21.5 * staminaMod;
    case 'set_piece_taker':
      return 25.5 * staminaMod;
    case 'passing':
    case 'shooting':
      return 18.5 * staminaMod;
    case 'marking':
    case 'set_piece_wall':
      return 16.5 * staminaMod;
    case 'jogging':
      return 14.5 * staminaMod;
    case 'injured':
      return 4.0;
    default:
      return 11.5 * staminaMod;
  }
}

function stepActorKinematics(
  actors: PitchActorState[],
  ballX: number,
  ballY: number,
  dt: number
) {
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    const dx = a.targetX - a.x;
    const dy = a.targetY - a.y;
    const dist = Math.hypot(dx, dy);

    const maxSpeed = getActorMaxSpeed(a);
    // Arrival braking zone: smoothly decelerate as actor approaches target (arrive steering!)
    const slowingRadius = 4.6;
    const desiredSpeed =
      dist < 0.12
        ? 0
        : dist < slowingRadius
          ? maxSpeed * (dist / slowingRadius)
          : maxSpeed;

    const desiredVx = dist > 0.001 ? (dx / dist) * desiredSpeed : 0;
    const desiredVy = dist > 0.001 ? (dy / dist) * desiredSpeed : 0;

    // Bounded acceleration & stronger braking deceleration (physical inertia — zero instant snaps!)
    const dvx = desiredVx - a.vx;
    const dvy = desiredVy - a.vy;
    const dvMag = Math.hypot(dvx, dvy);
    const isBraking = desiredSpeed < Math.hypot(a.vx, a.vy);
    const accelLimit = (isBraking ? 52 : 36) * dt;

    if (dvMag > accelLimit && dvMag > 0.0001) {
      const scale = accelLimit / dvMag;
      a.ax = (dvx * scale) / Math.max(dt, 0.001);
      a.ay = (dvy * scale) / Math.max(dt, 0.001);
      a.vx += dvx * scale;
      a.vy += dvy * scale;
    } else {
      a.ax = dvx / Math.max(dt, 0.001);
      a.ay = dvy / Math.max(dt, 0.001);
      a.vx = desiredVx;
      a.vy = desiredVy;
    }

    // Hard speed cap invariant (guarantees zero teleportation under any dt/input)
    const speed = Math.hypot(a.vx, a.vy);
    if (speed > maxSpeed && speed > 0.0001) {
      a.vx = (a.vx / speed) * maxSpeed;
      a.vy = (a.vy / speed) * maxSpeed;
    }

    a.x += a.vx * dt;
    a.y += a.vy * dt;

    // Keep active players within pitch apron; allow sent-off players to step off bottom touchline
    if (!a.isSentOff) {
      a.x = clamp(a.x, 1.2, 98.8);
      a.y = clamp(a.y, 1.8, 98.2);
    } else {
      a.x = clamp(a.x, 10, 90);
      a.y = clamp(a.y, 2, 104);
    }

    const finalSpeed = Math.hypot(a.vx, a.vy);
    a.speedNorm = clamp(finalSpeed / 22, 0, 1);

    // Natural stride cycle proportional to actual ground speed
    if (finalSpeed > 0.7) {
      a.stridePhase = (a.stridePhase + finalSpeed * dt * 1.15) % (Math.PI * 2);
    }

    // Smooth body orientation (face sprint direction when running fast, otherwise orient toward ball!)
    const ballAngle = Math.atan2(ballY - a.y, ballX - a.x);
    const moveAngle = finalSpeed > 2.8 ? Math.atan2(a.vy, a.vx) : ballAngle;
    const targetFacing =
      a.isGk || a.state === 'marking' || a.state === 'set_piece_wall' || a.state === 'idle'
        ? ballAngle
        : a.state === 'carrying' || a.state === 'sprinting' || a.state === 'tracking_back'
          ? moveAngle
          : turnAngleTowards(moveAngle, ballAngle, 0.65);

    a.facing = turnAngleTowards(a.facing, targetFacing, 9.5 * dt);
  }
}

/** Multi-pass soft separation so players never stack/overlap awkwardly */
function resolvePlayerCollisions(
  homeActors: PitchActorState[],
  awayActors: PitchActorState[],
  isPackedSetPiece: boolean
) {
  const all = [...homeActors, ...awayActors];
  const minSpacing = isPackedSetPiece ? 2.45 : 3.05;

  for (let iter = 0; iter < 3; iter++) {
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (a.isSentOff) continue;
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        if (b.isSentOff) continue;
        const involvesGk = a.isGk || b.isGk;
        // Enforce extra clearance around goalkeepers so strikers never stand on top of the GK disc
        const required = involvesGk
          ? 3.65
          : a.side === b.side
            ? minSpacing
            : minSpacing * 0.92;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist < required) {
          const nx = dist > 0.001 ? dx / dist : (i % 2 === 0 ? 1 : -1);
          const ny = dist > 0.001 ? dy / dist : (j % 2 === 0 ? 1 : -1);
          const overlap = (required - dist) * 0.5;
          // Goalkeepers, active ball carrier, and set-piece wall yield much less than bystanders
          const weightA = a.isGk ? 0.08 : a.isActivePrimary || a.state === 'set_piece_wall' ? 0.25 : 0.5;
          const weightB = b.isGk ? 0.08 : b.isActivePrimary || b.state === 'set_piece_wall' ? 0.25 : 0.5;
          const sumW = weightA + weightB;
          a.x = clamp(a.x - nx * overlap * (weightA / sumW) * 2, 1.2, 98.8);
          a.y = clamp(a.y - ny * overlap * (weightA / sumW) * 2, 1.8, 98.2);
          b.x = clamp(b.x + nx * overlap * (weightB / sumW) * 2, 1.2, 98.8);
          b.y = clamp(b.y + ny * overlap * (weightB / sumW) * 2, 1.8, 98.2);
        }
      }
    }
  }
}

// ============================================================================
// Broadcast Aerial Camera Controller (Critically Damped Spring + Look-Ahead)
// ============================================================================

function stepBroadcastCamera(
  cam: PitchCameraState,
  ball: PitchBallState,
  play: ChoreographedPlay | null,
  phase: PlayPhase,
  isReplay: boolean,
  dt: number,
  cameraMode: 'fm_full' | 'broadcast' = 'fm_full'
) {
  let targetZoom = 1.0;
  let targetX = 50;
  let targetY = 50;

  if (cameraMode === 'fm_full') {
    // Classic Football Manager 2D full-pitch tactical overview: all 22 players visible simultaneously!
    if (isReplay) {
      targetZoom = 1.18;
      targetX = clamp(50 + (ball.x - 50) * 0.42, 28, 72);
      targetY = clamp(50 + (ball.y - 50) * 0.32, 30, 70);
    } else {
      targetZoom = 1.0;
      targetX = 50;
      targetY = 50;
    }
  } else {
    // Broadcast zoom mode (optional)
    const leadX = clamp(ball.vx * 0.16, -6, 6);
    const leadY = clamp(ball.vy * 0.14, -5, 5);
    const inFinalThird = ball.x > 74 || ball.x < 26;
    const isBoxAction = ball.x > 82 || ball.x < 18;
    const isGoalDrama =
      play !== null &&
      (play.event.tipo === 'goal' ||
        play.event.tipo === 'penalty_goal' ||
        play.event.tipo === 'shot_saved' ||
        play.event.tipo === 'shot_post');

    targetZoom = 1.04;
    if (isReplay) targetZoom = 1.28;
    else if (play?.subType === 'penalty_setup' || play?.subType === 'penalty_goal' || play?.subType === 'penalty_saved') targetZoom = 1.26;
    else if (play?.subType === 'corner_kick') targetZoom = 1.2;
    else if (isGoalDrama && (phase === 'execute' || phase === 'recover')) targetZoom = 1.24;
    else if (isBoxAction) targetZoom = 1.18;
    else if (inFinalThird) targetZoom = 1.12;

    const panStrengthX = targetZoom > 1.05 ? 0.56 : 0.25;
    const panStrengthY = targetZoom > 1.05 ? 0.42 : 0.18;
    targetX = clamp(50 + (ball.x + leadX - 50) * panStrengthX, 22, 78);
    targetY = clamp(50 + (ball.y + leadY - 50) * panStrengthY, 24, 76);
  }

  const omega = 4.5;
  const damping = 2 * omega;

  const ax = omega * omega * (targetX - cam.x) - damping * cam.vx;
  const ay = omega * omega * (targetY - cam.y) - damping * cam.vy;
  const az = (omega * 0.85) * (omega * 0.85) * (targetZoom - cam.zoom) - (damping * 0.85) * cam.vZoom;

  cam.vx += ax * dt;
  cam.vy += ay * dt;
  cam.vZoom += az * dt;

  cam.x = clamp(cam.x + cam.vx * dt, 18, 82);
  cam.y = clamp(cam.y + cam.vy * dt, 20, 80);
  cam.zoom = clamp(cam.zoom + cam.vZoom * dt, 1.0, 1.36);
}

// ============================================================================
// Master Simulation Step Function (Pure & Deterministically Testable)
// ============================================================================

export function stepPitchSimulation(
  state: PitchSimulationState,
  input: PitchSimulationInput
): PitchSimulationState {
  const dt = clamp(input.dt, 0.001, 0.05);
  state.elapsed += dt;

  // 1. Update disciplinary tracking from visibleEvents (red cards / yellow cards)
  if (input.visibleEvents) {
    state.sentOffIds.clear();
    state.yellowedIds.clear();
    for (const ev of input.visibleEvents) {
      if (ev.tipo === 'red_card' && ev.playerId) {
        state.sentOffIds.add(ev.playerId);
      } else if (ev.tipo === 'yellow_card' && ev.playerId) {
        state.yellowedIds.add(ev.playerId);
      }
    }
  } else if (input.activeEvent) {
    if (input.activeEvent.tipo === 'red_card' && input.activeEvent.playerId) {
      state.sentOffIds.add(input.activeEvent.playerId);
    } else if (input.activeEvent.tipo === 'yellow_card' && input.activeEvent.playerId) {
      state.yellowedIds.add(input.activeEvent.playerId);
    }
  }

  const curMinute = input.activeEvent?.minuto ?? state.lastEventMinute;
  state.lastEventMinute = curMinute;

  // 2. Sync lineup names, roles, stamina, cards & red-card status (preserving kinematic identity!)
  syncRosterMetadata(
    state.homeActors,
    input.homeFormation,
    'home',
    input.homePlayers,
    state.sentOffIds,
    state.yellowedIds,
    curMinute,
    state.elapsed
  );
  syncRosterMetadata(
    state.awayActors,
    input.awayFormation,
    'away',
    input.awayPlayers,
    state.sentOffIds,
    state.yellowedIds,
    curMinute,
    state.elapsed
  );

  // 3. Event Queue & Seamless Play Script Switching
  if (input.activeEvent && input.activeEvent.id !== state.lastEventId) {
    state.lastEventId = input.activeEvent.id;
    const attModel =
      input.activeEvent.lado === 'away' ? input.awayModel : input.homeModel;
    const nextPlay = buildChoreographedPlay(input.activeEvent, state, attModel);
    state.activePlay = nextPlay;

    // Update possession ownership (note: on fouls/cards, ev.lado is the defending fouler!)
    if (
      input.activeEvent.tipo === 'foul' ||
      input.activeEvent.tipo === 'yellow_card' ||
      input.activeEvent.tipo === 'red_card'
    ) {
      if (input.activeEvent.lado === 'home') state.lastPossession = 'away';
      else if (input.activeEvent.lado === 'away') state.lastPossession = 'home';
    } else if (input.activeEvent.lado === 'home' || input.activeEvent.lado === 'away') {
      state.lastPossession = input.activeEvent.lado;
    }
  }

  // 4. Evaluate Active Play Phase & Ball Trajectory
  const play = state.activePlay;
  const progress = clamp(input.eventProgress, 0, 1);
  let phase: PlayPhase = 'prepare';
  let localT = 0;

  if (play) {
    const ph = computePlayPhase(play, progress);
    phase = ph.phase;
    localT = ph.localT;
    state.currentPhase = phase;

    const primaryActor =
      play.primarySide === 'home' && play.primarySlot >= 0
        ? state.homeActors[play.primarySlot]
        : play.primarySide === 'away' && play.primarySlot >= 0
          ? state.awayActors[play.primarySlot]
          : null;

    const secondaryActor =
      play.secondarySide === 'home' && play.secondarySlot >= 0
        ? state.homeActors[play.secondarySlot]
        : play.secondarySide === 'away' && play.secondarySlot >= 0
          ? state.awayActors[play.secondarySlot]
          : null;

    const evalBall = evaluateBallTrajectory(play, phase, localT, primaryActor, secondaryActor, state.elapsed);

    // Smooth ball velocity tracking (for spin, camera look-ahead & motion streak)
    const prevX = state.ball.x;
    const prevY = state.ball.y;
    const prevZ = state.ball.z;

    // Rate-limit ball frame step slightly during sudden progress seeks so visual never teleports
    const maxBallStep = 145 * dt;
    const rawDx = evalBall.x - prevX;
    const rawDy = evalBall.y - prevY;
    const rawDist = Math.hypot(rawDx, rawDy);
    if (rawDist > maxBallStep && rawDist > 0.01) {
      state.ball.x = prevX + (rawDx / rawDist) * maxBallStep;
      state.ball.y = prevY + (rawDy / rawDist) * maxBallStep;
    } else {
      state.ball.x = evalBall.x;
      state.ball.y = evalBall.y;
    }
    state.ball.z = lerp(prevZ, evalBall.z, clamp(dt * 24, 0, 1));
    state.ball.vx = (state.ball.x - prevX) / dt;
    state.ball.vy = (state.ball.y - prevY) / dt;
    state.ball.vz = (state.ball.z - prevZ) / dt;
    state.ball.state = evalBall.state;

    const ballSpeed = Math.hypot(state.ball.vx, state.ball.vy);
    state.ball.spin = (state.ball.spin + ballSpeed * dt * 0.45) % (Math.PI * 2);

    // Bounce turf ripple
    if (evalBall.justBounced) {
      state.ball.bounceRipple = { x: state.ball.x, y: state.ball.y, life: 1.0 };
    } else if (state.ball.bounceRipple) {
      state.ball.bounceRipple.life -= dt * 2.4;
      if (state.ball.bounceRipple.life <= 0) state.ball.bounceRipple = null;
    }

    // Ball motion trail on fast passes/shots
    if (ballSpeed > 18 && phase === 'execute') {
      state.ball.trail.push({ x: state.ball.x, y: state.ball.y, z: state.ball.z, alpha: 0.72 });
      if (state.ball.trail.length > 12) state.ball.trail.shift();
    }
    for (let i = state.ball.trail.length - 1; i >= 0; i--) {
      state.ball.trail[i].alpha -= dt * 3.8;
      if (state.ball.trail[i].alpha <= 0) state.ball.trail.splice(i, 1);
    }

    // Goal net ripple physics
    if (evalBall.hitGoalNet && play.goalNetSide === 'away') {
      state.netRippleRight.intensity = Math.max(state.netRippleRight.intensity, 1.0);
      state.netRippleRight.impactY = clamp(state.ball.y, 43, 57);
    } else if (evalBall.hitGoalNet && play.goalNetSide === 'home') {
      state.netRippleLeft.intensity = Math.max(state.netRippleLeft.intensity, 1.0);
      state.netRippleLeft.impactY = clamp(state.ball.y, 43, 57);
    }

    // Pass/shot subtle ground preview cue (EA FC style, non-cluttered)
    if (
      (play.event.tipo === 'pass' ||
        play.event.tipo === 'cross' ||
        play.event.tipo === 'corner' ||
        play.event.tipo === 'goal' ||
        play.event.tipo === 'shot_saved' ||
        play.event.tipo === 'shot_post') &&
      (phase === 'prepare' || phase === 'execute')
    ) {
      const isShot =
        play.event.tipo === 'goal' ||
        play.event.tipo === 'shot_saved' ||
        play.event.tipo === 'shot_post';
      state.passCue = {
        fromX: evalBall.effectiveOrigin.x,
        fromY: evalBall.effectiveOrigin.y,
        toX: evalBall.effectiveDest.x,
        toY: evalBall.effectiveDest.y,
        alpha: phase === 'prepare' ? localT * 0.45 : (1 - localT) * 0.55,
        isShot,
        isAerial: play.peakHeight >= 2.2,
      };
    } else {
      state.passCue = null;
    }

    // On-pitch broadcast micro-cue (card above player, woodwork ping, whistle ring)
    state.effectCue = buildEffectCue(play, phase, localT);
  }

  // Decay net ripples smoothly
  state.netRippleLeft.intensity = Math.max(0, state.netRippleLeft.intensity - dt * 1.45);
  state.netRippleRight.intensity = Math.max(0, state.netRippleRight.intensity - dt * 1.45);

  // Smooth ball reference for team formation shifts so teams transition gradually without sudden jolts
  const smoothRate = clamp(dt * 2.8, 0, 1);
  state.smoothedBallX = lerp(state.smoothedBallX, clamp(state.ball.x, 4, 96), smoothRate);
  state.smoothedBallY = lerp(state.smoothedBallY, clamp(state.ball.y, 4, 96), smoothRate);
  const targetMom = state.lastPossession === 'home' ? 1 : -1;
  state.possessionMomentum = lerp(state.possessionMomentum, targetMom, clamp(dt * 2.2, 0, 1));

  // 5. Determine Live Team Tactical Phases
  const phases = determineTeamPhases(
    play,
    phase,
    state.lastPossession,
    input.homePosture,
    input.awayPosture,
    state.smoothedBallX
  );
  state.homePhase = phases.homePhase;
  state.awayPhase = phases.awayPhase;

  // 6. Compute Coordinated Off-Ball & Tactical Targets for Both Sides
  computeSideTargets(
    state.homeActors,
    state.awayActors,
    'home',
    input.homeFormation,
    input.homePosture,
    input.homeModel,
    state.homePhase,
    play,
    phase,
    localT,
    state.ball.x,
    state.ball.y,
    state.smoothedBallX,
    state.smoothedBallY,
    state.lastPossession
  );

  computeSideTargets(
    state.awayActors,
    state.homeActors,
    'away',
    input.awayFormation,
    input.awayPosture,
    input.awayModel,
    state.awayPhase,
    play,
    phase,
    localT,
    state.ball.x,
    state.ball.y,
    state.smoothedBallX,
    state.smoothedBallY,
    state.lastPossession
  );

  // 7. Integrate Physically Bounded Kinematics & Anti-Overlap Separation
  stepActorKinematics(state.homeActors, state.ball.x, state.ball.y, dt);
  stepActorKinematics(state.awayActors, state.ball.x, state.ball.y, dt);

  const isPackedSetPiece =
    play !== null &&
    (play.subType === 'corner_kick' ||
      play.subType === 'penalty_setup' ||
      play.isDangerousFreeKick);
  resolvePlayerCollisions(state.homeActors, state.awayActors, isPackedSetPiece);

  // 8. Step Smooth Aerial Camera (defaults to FM Classic full-pitch top-down)
  stepBroadcastCamera(
    state.camera,
    state.ball,
    play,
    phase,
    Boolean(input.isReplay),
    dt,
    input.cameraMode ?? 'fm_full'
  );

  return state;
}

function buildEffectCue(
  play: ChoreographedPlay,
  phase: PlayPhase,
  localT: number
): PitchEffectCue | null {
  const ev = play.event;
  if (play.subType === 'offside') {
    return { kind: 'offside', x: ev.destino.x, y: ev.destino.y, label: 'IMPEDIMENTO', side: ev.lado, progress: localT };
  }
  if (play.subType === 'throw_in' && phase === 'prepare') {
    return { kind: 'throw_in', x: ev.origem.x, y: ev.origem.y < 50 ? 2 : 98, label: 'LATERAL', side: ev.lado, progress: localT };
  }
  if (ev.tipo === 'yellow_card') {
    return { kind: 'yellow', x: ev.origem.x, y: ev.origem.y, label: ev.playerName, side: ev.lado, progress: localT };
  }
  if (ev.tipo === 'red_card') {
    return { kind: 'red', x: ev.origem.x, y: ev.origem.y, label: ev.playerName, side: ev.lado, progress: localT };
  }
  if (ev.tipo === 'foul' && (phase === 'prepare' || phase === 'execute')) {
    return { kind: 'foul', x: ev.origem.x, y: ev.origem.y, label: 'FALTA', side: ev.lado, progress: localT };
  }
  if (ev.tipo === 'shot_post' && phase === 'recover') {
    return { kind: 'post', x: ev.destino.x, y: ev.destino.y, label: 'NA TRAVE!', side: ev.lado, progress: localT };
  }
  if (ev.tipo === 'shot_saved' && phase === 'recover') {
    return { kind: 'save', x: ev.destino.x, y: ev.destino.y, label: ev.secondaryPlayerName ? `DEFESA · ${shortPlayerName(ev.secondaryPlayerName)}` : 'DEFESA!', side: ev.lado === 'home' ? 'away' : 'home', progress: localT };
  }
  if ((ev.tipo === 'goal' || ev.tipo === 'penalty_goal') && phase === 'recover') {
    return { kind: 'goal', x: ev.destino.x, y: ev.destino.y, label: ev.playerName ? `GOL · ${ev.playerName.toUpperCase()}` : 'GOOOOL!', side: ev.lado, progress: localT };
  }
  if (ev.tipo === 'corner' && phase === 'prepare') {
    return { kind: 'corner', x: play.cornerSpot?.x ?? ev.origem.x, y: play.cornerSpot?.y ?? ev.origem.y, label: 'ESCANTEIO', side: ev.lado, progress: localT };
  }
  if (ev.tipo === 'penalty_awarded') {
    return { kind: 'penalty', x: ev.origem.x, y: ev.origem.y, label: 'PÊNALTI', side: ev.lado, progress: localT };
  }
  if (ev.tipo === 'substitution') {
    return { kind: 'substitution', x: 50, y: 95, label: ev.playerName ? `ENTRA ${shortPlayerName(ev.playerName)}` : 'SUBSTITUIÇÃO', side: ev.lado, progress: localT };
  }
  return null;
}

/** Concise Portuguese broadcast phase label for the TV HUD */
export function getBroadcastPhaseLabel(
  play: ChoreographedPlay | null,
  homePhase: TeamTacticalPhase,
  awayPhase: TeamTacticalPhase,
  possession: 'home' | 'away'
): string {
  if (!play) return 'BOLA ROLANDO';
  switch (play.subType) {
    case 'kickoff':
      return 'SAÍDA DE BOLA';
    case 'second_half':
      return '2º TEMPO';
    case 'halftime':
      return 'INTERVALO';
    case 'fulltime':
      return 'FIM DE JOGO';
    case 'corner_kick':
      return 'ESCANTEIO';
    case 'throw_in':
      return 'LATERAL';
    case 'offside':
      return 'IMPEDIMENTO';
    case 'penalty_setup':
    case 'penalty_goal':
    case 'penalty_saved':
      return 'PÊNALTI';
    case 'free_kick_foul':
      return play.isDangerousFreeKick ? 'FALTA PERIGOSA' : 'FALTA';
    case 'yellow_card':
      return 'CARTÃO AMARELO';
    case 'red_card':
      return 'EXPULSÃO';
    case 'substitution':
      return 'SUBSTITUIÇÃO';
    case 'injury':
      return 'ATENDIMENTO';
    case 'shot_goal_box':
    case 'shot_goal_header':
    case 'shot_goal_long':
      return 'GOOOOL!';
    case 'shot_post_ricochet':
      return 'NA TRAVE!';
    case 'shot_saved_catch':
    case 'shot_saved_rebound':
      return 'GRANDE DEFESA';
    case 'lofted_cross':
    case 'low_cross':
      return 'CRUZAMENTO';
    case 'press_steal':
      return 'PRESSÃO ALTA';
    case 'long_switch':
      return 'INVERSÃO';
    case 'counter_carry':
      return 'CONTRA-ATAQUE';
    default: {
      const attPhase = possession === 'home' ? homePhase : awayPhase;
      if (attPhase === 'counter_attack') return 'CONTRA-ATAQUE';
      if (attPhase === 'transition_attack') return 'TRANSIÇÃO';
      return 'ATAQUE ORGANIZADO';
    }
  }
}

// ============================================================================
// Pure Football Manager Bot Tactical Director (Visual Live Adaptations)
// ============================================================================

export interface LiveBotTacticsInput {
  baseFormation: FormationName;
  basePosture: LivePosture;
  baseModel: GameModel;
  minute: number;
  goalsFor: number;
  goalsAgainst: number;
  redCardsFor: number;
  redCardsAgainst: number;
  activePlayers: Player[];
  possessionPct: number;
  shotsFor: number;
  shotsAgainst: number;
  clubSeed: string;
}

export interface LiveBotTacticsDecision {
  formation: FormationName;
  posture: LivePosture;
  model: GameModel;
  tacticalNote: string | null;
}

/**
 * Pure deterministic FM-style AI coach tactical advisor for live visual formations & strategy.
 * Adapts bot shape & posture in real time to scoreline, red cards, squad composition after subs,
 * and opponent territorial pressure — WITHOUT modifying core matchEngine probabilities/results.
 */
export function computeLiveBotVisualTactics(input: LiveBotTacticsInput): LiveBotTacticsDecision {
  const {
    baseFormation,
    basePosture,
    baseModel,
    minute,
    goalsFor,
    goalsAgainst,
    redCardsFor,
    redCardsAgainst,
    activePlayers,
    possessionPct,
    shotsFor,
    shotsAgainst,
    clubSeed,
  } = input;

  let formation: FormationName = baseFormation;
  let posture: LivePosture = basePosture;
  let model: GameModel = baseModel;
  let tacticalNote: string | null = null;

  const diff = goalsFor - goalsAgainst;
  const seedMod = hashSeed(clubSeed) % 2;

  // Count natural player roles on pitch (excluding GK) to detect post-substitution tactical shifts
  const outfield = activePlayers.slice(1);
  const attackerCount = outfield.filter(
    (p) => p.posicao === 'ATA' || p.posicao === 'PE' || p.posicao === 'PD'
  ).length;
  const defenderAndVolCount = outfield.filter(
    (p) => p.posicao === 'ZAG' || p.posicao === 'LD' || p.posicao === 'LE' || p.posicao === 'VOL'
  ).length;

  // Priority 1: Bot suffered a Red Card -> immediate compact tactical reorganization
  if (redCardsFor > 0) {
    if (diff > 0) {
      formation = '5-3-2';
      posture = 'Defender';
      model = 'Contra-ataque';
      tacticalNote = 'Reorganizou em 5-3-2 defensivo após expulsão';
    } else if (diff < 0 && minute >= 65) {
      formation = '4-4-2';
      posture = 'Equilibrado';
      model = 'Contra-ataque';
      tacticalNote = 'Ajustou para 4-4-2 compacto com um a menos';
    } else {
      formation = '4-1-4-1';
      posture = 'Defender';
      model = 'Contra-ataque';
      tacticalNote = 'Fechou linhas em 4-1-4-1 após expulsão';
    }
    return { formation, posture, model, tacticalNote };
  }

  // Priority 2: Bot is trailing -> increase pressure & switch to aggressive attacking shape
  if (diff <= -2 && minute >= 35) {
    formation = seedMod === 0 ? '3-4-3' : '4-3-3';
    posture = 'Atacar';
    model = seedMod === 0 ? 'Jogada pelas pontas' : 'Posse de bola';
    tacticalNote = `Subiu linhas em ${formation} buscando reação`;
    return { formation, posture, model, tacticalNote };
  }
  if (diff === -1 && minute >= 55) {
    formation = seedMod === 0 ? '3-4-3' : '3-5-2';
    posture = 'Atacar';
    model = minute >= 72 ? 'Bola longa' : 'Jogada pelas pontas';
    tacticalNote = `Pressão alta em ${formation} atrás do empate`;
    return { formation, posture, model, tacticalNote };
  }

  // Priority 3: Bot is winning late -> drop block, protect spaces, exploit counter-attacks
  if (diff >= 1 && minute >= 68) {
    formation = diff === 1 ? '5-3-2' : '4-1-4-1';
    posture = 'Defender';
    model = 'Contra-ataque';
    tacticalNote = `Recuou para ${formation} protegendo a vantagem`;
    return { formation, posture, model, tacticalNote };
  }

  // Priority 4: Opponent has a red card -> capitalize on numerical superiority
  if (redCardsAgainst > 0 && diff <= 0 && minute >= 25) {
    formation = '4-3-3';
    posture = 'Atacar';
    model = 'Posse de bola';
    tacticalNote = 'Aproveita superioridade numérica em 4-3-3';
    return { formation, posture, model, tacticalNote };
  }

  // Priority 5: Post-substitution squad composition shift
  if (attackerCount >= 4 && minute >= 45) {
    formation = '3-4-3';
    posture = 'Atacar';
    model = 'Jogada pelas pontas';
    tacticalNote = 'Formação ofensiva 3-4-3 após substituições';
    return { formation, posture, model, tacticalNote };
  }
  if (defenderAndVolCount >= 6 && minute >= 50) {
    formation = '5-3-2';
    posture = 'Defender';
    model = 'Contra-ataque';
    tacticalNote = 'Reforçou a proteção defensiva em 5-3-2';
    return { formation, posture, model, tacticalNote };
  }

  // Priority 6: React to sustained opponent territorial pressure
  if (minute >= 30 && diff === 0 && (possessionPct <= 40 || shotsAgainst >= shotsFor + 4)) {
    formation = baseFormation === '4-3-3' ? '4-1-4-1' : baseFormation === '3-4-3' ? '4-2-3-1' : baseFormation;
    posture = 'Defender';
    model = 'Contra-ataque';
    tacticalNote =
      formation !== baseFormation
        ? `Mudou para ${formation} para conter pressão`
        : 'Baixou o bloco buscando contra-ataques';
    return { formation, posture, model, tacticalNote };
  }

  return { formation, posture, model, tacticalNote };
}

/** Deterministic shirt numbers matching the 2D pitch circular discs 1-for-1 */
export function getFormationJerseyNumbers(formation: FormationName): number[] {
  const form = FORMATIONS[formation] ?? FORMATIONS['4-3-3'];
  return assignUniqueJerseyNumbers(form.slots.map((s) => s.position));
}
