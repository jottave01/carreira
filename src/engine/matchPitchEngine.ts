import {
  FormationName,
  GameModel,
  LivePosture,
  MatchEvent,
  MatchPlaySubType,
  PitchCoord,
  Player,
  Position,
  PositionGroup,
} from '../types/domain';
import { FORMATIONS, getEffectiveOverallInSlot } from './formations';
import { getLiveEventDurationMs } from './liveStats';
import { isAdministrativeEvent } from './matchEvents';
import {
  computeDefensiveRoleMovement,
  computeOffensiveRoleMovement,
  computeTacticalCompetencies,
  enforceFormationStructureAndSpacing,
  getStrategyMovementProfile,
  selectPressingAndCoverSlots,
} from './pitchTacticalAI';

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
  | 'shot_blocked'
  | 'defensive_action'
  | 'gk_action'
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
  | 'swap_positions'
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
  // Individual football attributes driving speed, acceleration, agility, GK & awareness
  ritmo: number;
  passe: number;
  drible: number;
  finalizacao: number;
  defesa: number;
  fisico: number;
  goleiro: number;
  overall: number;
  slotCompatibility: number; // effective overall in current tactical slot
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
  stamina: number; // 0..100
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
  z: number; // height in pitch-scale units
  vx: number;
  vy: number;
  vz: number;
  spin: number;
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
  rawSubType?: MatchPlaySubType;
  bridgeOrigin: PitchCoord;
  releaseOrigin: PitchCoord | null;
  bridgeNeeded: boolean;
  bridgeEnd: number;
  prepEnd: number;
  execEnd: number;
  curveSign: number;
  curveMagnitude: number;
  peakHeight: number;
  reboundTarget: PitchCoord | null;
  primarySide: 'home' | 'away' | 'neutral';
  primarySlot: number;
  secondarySide: 'home' | 'away' | 'neutral';
  secondarySlot: number;
  defenderSlot: number;
  isCounterAttack: boolean;
  isSetPiece: boolean;
  isDangerousFreeKick: boolean;
  wallSize: number;
  cornerSpot: PitchCoord | null;
  cornerVariant: 'short' | 'inswinger' | 'outswinger';
  goalNetSide: 'home' | 'away' | null;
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
    | 'throw_in'
    | 'tackle'
    | 'interception'
    | 'block'
    | 'tactic';
  x: number;
  y: number;
  label?: string;
  side: 'home' | 'away' | 'neutral';
  progress: number;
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
  eventProgress: number;
  visibleEvents?: MatchEvent[];
  isReplay?: boolean;
  cameraMode?: 'fm_full' | 'broadcast';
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
  smoothedBallX: number;
  smoothedBallY: number;
  possessionMomentum: number;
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

export const FIXED_PITCH_DT = 0.05; // Canonical 20 Hz simulation cadence (FPS-independent!)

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

function lerpAngle(a: number, b: number, t: number): number {
  return normalizeAngle(a + normalizeAngle(b - a) * t);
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
// Single Authoritative Team / Lineup Timeline Resolver
// ============================================================================

export interface ResolvedTeamPitchState {
  onPitch: Player[];
  bench: Player[];
  formation: FormationName;
  model: GameModel;
  posture: LivePosture;
  subsUsed: number;
}

export interface InitialTeamLineupSpec {
  titularesIds: string[];
  bancoIds: string[];
  squad: Player[];
  formation: FormationName;
  model: GameModel;
  posture: LivePosture;
}

function buildInitialResolvedTeam(spec: InitialTeamLineupSpec): ResolvedTeamPitchState {
  const byId = new Map(spec.squad.map((p) => [p.id, p]));
  const onPitch = spec.titularesIds
    .map((id) => byId.get(id))
    .filter((p): p is Player => !!p);
  const onPitchIds = new Set(onPitch.map((p) => p.id));
  const bench = [
    ...spec.bancoIds
      .map((id) => byId.get(id))
      .filter((p): p is Player => !!p && !onPitchIds.has(p.id)),
    ...spec.squad.filter(
      (p) => !onPitchIds.has(p.id) && !spec.bancoIds.includes(p.id)
    ),
  ].filter((p) => p.lesaoRodadas === 0 && p.suspensoRodadas === 0);

  return {
    onPitch: onPitch.slice(0, 11),
    bench: bench.slice(0, 12),
    formation: spec.formation,
    model: spec.model,
    posture: spec.posture,
    subsUsed: 0,
  };
}

/**
 * Single Source of Truth for active lineups, formations, models, and postures at any visible event slice.
 * Replaces premature `+2 min` guesses and client-only visual bot overrides!
 */
export function resolveTeamsStateFromEvents(
  visibleEvents: MatchEvent[],
  initialHome: InitialTeamLineupSpec,
  initialAway: InitialTeamLineupSpec
): { home: ResolvedTeamPitchState; away: ResolvedTeamPitchState } {
  const home = buildInitialResolvedTeam(initialHome);
  const away = buildInitialResolvedTeam(initialAway);
  const homeById = new Map(initialHome.squad.map((p) => [p.id, p]));
  const awayById = new Map(initialAway.squad.map((p) => [p.id, p]));

  for (const ev of visibleEvents) {
    if (ev.lado !== 'home' && ev.lado !== 'away') continue;
    const team = ev.lado === 'home' ? home : away;
    const squadById = ev.lado === 'home' ? homeById : awayById;
    const tc = ev.tacticalChange;

    if (ev.tipo === 'tactic_change') {
      if (tc?.formation) team.formation = tc.formation;
      if (tc?.model) team.model = tc.model;
      if (tc?.posture) team.posture = tc.posture;
      if (
        tc?.swapSlotA !== undefined &&
        tc?.swapSlotB !== undefined &&
        tc.swapSlotA >= 0 &&
        tc.swapSlotB >= 0 &&
        tc.swapSlotA < team.onPitch.length &&
        tc.swapSlotB < team.onPitch.length &&
        tc.swapSlotA !== tc.swapSlotB
      ) {
        const tmp = team.onPitch[tc.swapSlotA];
        team.onPitch[tc.swapSlotA] = team.onPitch[tc.swapSlotB];
        team.onPitch[tc.swapSlotB] = tmp;
      }
      if (!tc && ev.texto) {
        // Legacy fallback ONLY if tacticalChange payload missing
        for (const f of Object.keys(FORMATIONS) as FormationName[]) {
          if (ev.texto.includes(`(${f})`)) team.formation = f;
        }
      }
      continue;
    }

    if (ev.tipo === 'swap_positions') {
      const sA = tc?.swapSlotA;
      const sB = tc?.swapSlotB;
      if (
        sA !== undefined &&
        sB !== undefined &&
        sA >= 0 &&
        sB >= 0 &&
        sA < team.onPitch.length &&
        sB < team.onPitch.length &&
        sA !== sB
      ) {
        const tmp = team.onPitch[sA];
        team.onPitch[sA] = team.onPitch[sB];
        team.onPitch[sB] = tmp;
      } else if (ev.playerId && ev.secondaryPlayerId) {
        const idxA = team.onPitch.findIndex((p) => p.id === ev.playerId);
        const idxB = team.onPitch.findIndex((p) => p.id === ev.secondaryPlayerId);
        if (idxA !== -1 && idxB !== -1) {
          const tmp = team.onPitch[idxA];
          team.onPitch[idxA] = team.onPitch[idxB];
          team.onPitch[idxB] = tmp;
        }
      }
      continue;
    }

    if (ev.tipo === 'substitution' && team.subsUsed < 5) {
      const inId = tc?.playerInId ?? ev.playerId;
      const outId = tc?.playerOutId ?? ev.secondaryPlayerId;
      if (!inId || !outId) continue;
      const outIdx = team.onPitch.findIndex((p) => p.id === outId);
      if (outIdx === -1) continue;
      const inIdx = team.bench.findIndex((p) => p.id === inId);
      const inPlayer = inIdx !== -1 ? team.bench[inIdx] : squadById.get(inId);
      if (!inPlayer) continue;
      team.onPitch[outIdx] = inPlayer;
      if (inIdx !== -1) team.bench.splice(inIdx, 1);
      team.subsUsed += 1;
    }
  }

  return { home, away };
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
  let kx = isHome
    ? clamp(10 + ((base.x - 6) / 72) * 37, 12, 47.5)
    : clamp(90 - ((94 - base.x) / 72) * 37, 52.5, 88);
  let ky = base.y;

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
// Structured Play Classification (Event Metadata First — Zero Narration Guess!)
// ============================================================================

const STRUCTURED_SUBTYPE_MAP: Record<MatchPlaySubType, PlaySubType> = {
  kickoff: 'kickoff',
  second_half: 'second_half',
  halftime: 'halftime',
  added_time: 'added_time',
  fulltime: 'fulltime',
  tactic_change: 'tactic_change',
  swap_positions: 'swap_positions',
  substitution: 'substitution',
  injury: 'injury',
  foul_tactical: 'free_kick_foul',
  yellow_card: 'yellow_card',
  red_card: 'red_card',
  offside: 'offside',
  throw_in: 'throw_in',
  corner_short: 'corner_kick',
  corner_inswinger: 'corner_kick',
  corner_outswinger: 'corner_kick',
  free_kick_direct: 'shot_goal_long',
  free_kick_indirect: 'short_pass',
  free_kick_crossed: 'lofted_cross',
  penalty_setup: 'penalty_setup',
  penalty_goal: 'penalty_goal',
  penalty_saved: 'penalty_saved',
  penalty_missed_wide: 'shot_off_target',
  set_piece_second_ball: 'short_pass',
  short_pass: 'short_pass',
  build_up_back: 'short_pass',
  cb_recycle: 'back_pass',
  dm_pivot_pass: 'short_pass',
  one_two_wall_pass: 'one_two',
  first_time_pass: 'one_two',
  through_ball: 'through_ball',
  line_breaking_pass: 'through_ball',
  long_switch: 'long_switch',
  long_ball_aerial: 'long_ball_aerial',
  diagonal_pass: 'long_switch',
  third_man_run: 'one_two',
  press_escape_pass: 'short_pass',
  possession_retention: 'back_pass',
  corridor_progression: 'short_pass',
  individual_dribble: 'skill_dribble',
  direction_change_dribble: 'skill_dribble',
  feint_dribble: 'skill_dribble',
  explosive_burst: 'counter_carry',
  fullback_overlap: 'through_ball',
  byline_run: 'carry_dribble',
  low_cross: 'low_cross',
  lofted_cross: 'lofted_cross',
  early_cross: 'lofted_cross',
  combination_play: 'one_two',
  cut_inside: 'skill_dribble',
  cutback_pass: 'low_cross',
  midfield_infiltration: 'through_ball',
  counter_carry: 'counter_carry',
  numerical_superiority_attack: 'counter_carry',
  positional_attack: 'short_pass',
  shot_long_range: 'shot_goal_long',
  shot_inside_box: 'shot_goal_box',
  shot_header: 'shot_goal_header',
  shot_first_time: 'shot_goal_box',
  rebound_shot: 'shot_goal_box',
  second_ball_duel: 'short_pass',
  high_press_win: 'press_steal',
  ball_carrier_press: 'carry_dribble',
  defensive_cover: 'defensive_action',
  interception: 'defensive_action',
  anticipation: 'defensive_action',
  tackle_win: 'defensive_action',
  shot_blocked: 'shot_blocked',
  cross_cleared: 'defensive_action',
  defensive_retreat: 'defensive_action',
  defensive_recomposition: 'defensive_action',
  counter_press: 'press_steal',
  low_block_clearance: 'defensive_action',
  midfield_recovery: 'defensive_action',
  gk_simple_save: 'shot_saved_catch',
  gk_diving_save: 'shot_saved_catch',
  gk_parry_rebound: 'shot_saved_rebound',
  gk_two_stage_save: 'shot_saved_catch',
  gk_sweep_rush: 'gk_action',
  gk_cross_claim: 'gk_action',
  gk_short_distribution: 'short_pass',
  gk_long_distribution: 'long_ball_aerial',
  gk_counter_launch: 'long_ball_aerial',
  gk_rebound_reaction: 'shot_saved_catch',
};

export function classifyPlaySubType(
  ev: MatchEvent,
  prevEvent: MatchEvent | null,
  attModel: GameModel
): PlaySubType {
  // 1. Authoritative structured path (v2026.4.0+): zero narration parsing!
  if (ev.playSubType) {
    if (ev.tipo === 'shot_off') return 'shot_off_target';
    if (ev.tipo === 'shot_post') return 'shot_post_ricochet';
    if (ev.tipo === 'block') return 'shot_blocked';
    if (ev.tipo === 'shot_saved') {
      return ev.playSubType === 'gk_parry_rebound'
        ? 'shot_saved_rebound'
        : 'shot_saved_catch';
    }
    const mapped = STRUCTURED_SUBTYPE_MAP[ev.playSubType];
    if (mapped) return mapped;
  }

  // 2. Fallback for legacy pre-2026.4.0 events lacking playSubType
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
    case 'swap_positions':
      return 'swap_positions';
    case 'substitution':
      return 'substitution';
    case 'injury':
      return 'injury';
    case 'corner':
      return 'corner_kick';
    case 'throw_in':
      return 'throw_in';
    case 'offside':
      return 'offside';
    case 'tackle':
    case 'interception':
    case 'clearance':
      return 'defensive_action';
    case 'block':
      return 'shot_blocked';
    case 'gk_action':
      return 'gk_action';
    case 'foul':
      if (ev.texto.toLowerCase().includes('impedimento') || ev.texto.toLowerCase().includes('impedido')) {
        return 'offside';
      }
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
    case 'cross':
      return dist < 17 ? 'low_cross' : 'lofted_cross';
    case 'dribble':
      return dist >= 16 ? 'counter_carry' : 'skill_dribble';
    case 'pass': {
      if (ev.origem.y <= 3.5 || ev.origem.y >= 96.5) return 'throw_in';
      if (dy >= 36) return 'long_switch';
      if (dist >= 34 && attModel === 'Bola longa') return 'long_ball_aerial';
      if (dxForward >= 24 && dist >= 25) return 'through_ball';
      if (dxForward < -4) return 'back_pass';
      return 'short_pass';
    }
    case 'goal':
      if (prevEvent?.tipo === 'cross') return 'shot_goal_header';
      if (dist >= 22) return 'shot_goal_long';
      return 'shot_goal_box';
    case 'shot_saved':
      return 'shot_saved_rebound';
    case 'shot_post':
      return 'shot_post_ricochet';
    case 'shot_off':
    default:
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
  const rawSub = ev.playSubType;
  const isHome = ev.lado === 'home';
  const isAway = ev.lado === 'away';
  const primarySide: 'home' | 'away' | 'neutral' = isHome ? 'home' : isAway ? 'away' : 'neutral';

  const attActors = primarySide === 'away' ? state.awayActors : state.homeActors;
  const defActors = primarySide === 'away' ? state.homeActors : state.awayActors;

  const isGkActorEvent =
    ev.tipo === 'gk_action' &&
    rawSub !== 'gk_simple_save' &&
    rawSub !== 'gk_diving_save' &&
    rawSub !== 'gk_parry_rebound' &&
    rawSub !== 'gk_two_stage_save';

  const primarySlot =
    primarySide === 'neutral'
      ? -1
      : resolveSlotIndex(attActors, ev.playerId, ev.origem, isGkActorEvent);

  let secondarySide: 'home' | 'away' | 'neutral' = primarySide;
  let secondarySlot = -1;
  if (
    ev.tipo === 'shot_saved' ||
    ev.tipo === 'block' ||
    (ev.tipo === 'penalty_missed' && rawSub !== 'penalty_missed_wide')
  ) {
    secondarySide = primarySide === 'home' ? 'away' : 'home';
    secondarySlot =
      ev.tipo === 'block'
        ? resolveSlotIndex(defActors, ev.secondaryPlayerId, ev.destino, false)
        : 0;
  } else if (ev.secondaryPlayerId && primarySide !== 'neutral') {
    const inAtt = attActors.findIndex(
      (a) => a.playerId === ev.secondaryPlayerId && !a.isSentOff
    );
    if (inAtt !== -1) {
      secondarySide = primarySide;
      secondarySlot = inAtt;
    } else {
      const inDef = defActors.findIndex(
        (a) => a.playerId === ev.secondaryPlayerId && !a.isSentOff
      );
      if (inDef !== -1) {
        secondarySide = primarySide === 'home' ? 'away' : 'home';
        secondarySlot = inDef;
      }
    }
  } else if (
    primarySide !== 'neutral' &&
    (ev.tipo === 'pass' || ev.tipo === 'cross' || ev.tipo === 'corner' || ev.tipo === 'throw_in')
  ) {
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

  let wallSize = 0;
  let isDangerousFreeKick = false;
  if (isFreeKickEvent && (ev.lado === 'home' || ev.lado === 'away')) {
    const targetGoalX = ev.lado === 'home' ? 0 : 100;
    const distToGoal = Math.hypot(targetGoalX - ev.origem.x, 50 - ev.origem.y);
    const angleRad = Math.abs(
      Math.atan2(50 - ev.origem.y, Math.abs(targetGoalX - ev.origem.x))
    );
    if (distToGoal <= 44) {
      isDangerousFreeKick = true;
      if (distToGoal <= 26 && angleRad < 0.52) wallSize = 4;
      else if (distToGoal <= 34 && angleRad < 0.72) wallSize = 3;
      else if (distToGoal <= 42) wallSize = 2;
      else wallSize = 1;
    } else {
      wallSize = 1;
    }
  }

  const cornerSpot: PitchCoord | null =
    subType === 'corner_kick'
      ? {
          x: ev.lado === 'home' ? 99.4 : 0.6,
          y: ev.origem.y < 50 ? 1.1 : 98.9,
        }
      : null;

  const cornerVariant: 'short' | 'inswinger' | 'outswinger' =
    rawSub === 'corner_short'
      ? 'short'
      : rawSub === 'corner_inswinger'
        ? 'inswinger'
        : 'outswinger';

  const isCounterAttack =
    subType === 'counter_carry' ||
    rawSub === 'counter_carry' ||
    rawSub === 'gk_counter_launch' ||
    rawSub === 'numerical_superiority_attack' ||
    (prevEv !== null &&
      prevEv.possessionSide !== undefined &&
      ev.possessionSide !== undefined &&
      prevEv.possessionSide !== 'neutral' &&
      ev.possessionSide !== 'neutral' &&
      prevEv.possessionSide !== ev.possessionSide &&
      (ev.tipo === 'pass' || ev.tipo === 'dribble' || ev.tipo === 'tackle'));

  const bridgeOrigin: PitchCoord = { x: state.ball.x, y: state.ball.y };
  const effectiveStart = cornerSpot ?? ev.origem;
  const gapDist = Math.hypot(effectiveStart.x - bridgeOrigin.x, effectiveStart.y - bridgeOrigin.y);

  const isAdmin = isAdministrativeEvent(ev);
  const isInstantRestart =
    subType === 'kickoff' ||
    subType === 'second_half' ||
    subType === 'halftime' ||
    subType === 'fulltime' ||
    isAdmin;

  const bridgeNeeded = !isInstantRestart && gapDist > 3.5;
  let bridgeEnd = bridgeNeeded ? clamp(0.08 + gapDist * 0.0028, 0.1, 0.24) : 0;
  let prepEnd = bridgeEnd + 0.12;
  let execEnd = 0.86;

  if (subType === 'corner_kick') {
    bridgeEnd = bridgeNeeded ? 0.12 : 0.04;
    prepEnd = 0.48;
    execEnd = 0.88;
  } else if (subType === 'throw_in') {
    bridgeEnd = bridgeNeeded ? 0.12 : 0.04;
    prepEnd = 0.38;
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
    prepEnd = 0.34;
    execEnd = 0.62;
  } else if (
    subType === 'shot_goal_header' ||
    subType === 'shot_goal_long' ||
    subType === 'shot_goal_box'
  ) {
    prepEnd = bridgeEnd + 0.14;
    execEnd = 0.56;
  } else if (
    subType === 'shot_saved_rebound' ||
    subType === 'shot_post_ricochet' ||
    subType === 'shot_blocked'
  ) {
    prepEnd = bridgeEnd + 0.12;
    execEnd = 0.56;
  } else if (subType === 'shot_saved_catch' || subType === 'shot_off_target') {
    prepEnd = bridgeEnd + 0.12;
    execEnd = 0.68;
  } else if (subType === 'free_kick_foul' || subType === 'yellow_card' || subType === 'red_card') {
    bridgeEnd = bridgeNeeded ? 0.12 : 0;
    prepEnd = isDangerousFreeKick ? 0.52 : bridgeEnd + 0.24;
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
  } else if (
    subType === 'carry_dribble' ||
    subType === 'counter_carry' ||
    subType === 'skill_dribble' ||
    subType === 'press_steal' ||
    subType === 'defensive_action'
  ) {
    prepEnd = bridgeEnd + 0.08;
    execEnd = 0.88;
  }

  // Ballistic arc & swerve from structured event metadata first
  const dist = Math.hypot(ev.destino.x - ev.origem.x, ev.destino.y - ev.origem.y);
  let peakHeight = typeof ev.ballHeightPeak === 'number' ? ev.ballHeightPeak * 1.9 : 0;
  let curveMagnitude = typeof ev.ballCurve === 'number' ? Math.abs(ev.ballCurve) : 0;
  let curveSign =
    typeof ev.ballCurve === 'number' && ev.ballCurve !== 0
      ? Math.sign(ev.ballCurve)
      : seededUnit(ev.id, 11) > 0.5
        ? 1
        : -1;

  if (subType === 'corner_kick') {
    if (cornerVariant === 'short') {
      peakHeight = 0.5;
      curveMagnitude = 0.5;
    } else {
      peakHeight = 12.2;
      curveSign =
        (ev.origem.y < 50 ? 1 : -1) * (cornerVariant === 'inswinger' ? 1 : -1);
      curveMagnitude = cornerVariant === 'inswinger' ? 5.6 : 4.2;
    }
  } else if (peakHeight <= 0) {
    if (subType === 'throw_in') peakHeight = 4.6;
    else if (subType === 'lofted_cross') peakHeight = clamp(7.5 + dist * 0.14, 7.5, 13.5);
    else if (subType === 'low_cross') peakHeight = 1.6;
    else if (subType === 'long_switch' || subType === 'long_ball_aerial') {
      peakHeight = clamp(7 + dist * 0.18, 8.5, 15.5);
    } else if (subType === 'through_ball') peakHeight = dist > 26 ? 3.2 : 0.6;
    else if (subType === 'shot_goal_long') peakHeight = 6.2;
    else if (subType === 'shot_goal_header') peakHeight = 4.8;
    else if (subType === 'shot_goal_box' || subType === 'penalty_goal') peakHeight = 3.4;
    else if (
      subType === 'shot_saved_rebound' ||
      subType === 'shot_saved_catch' ||
      subType === 'penalty_saved'
    ) {
      peakHeight = 3.6;
    } else if (subType === 'shot_post_ricochet') peakHeight = 4.4;
    else if (subType === 'shot_off_target') peakHeight = 6.5;
    else if (subType === 'shot_blocked') peakHeight = 2.4;
    else peakHeight = 0.4;
  }

  if (curveMagnitude <= 0 && subType !== 'corner_kick') {
    if (subType === 'lofted_cross') {
      curveSign = ev.origem.y < 50 ? 1 : -1;
      curveMagnitude = 4.0;
    } else if (subType === 'low_cross') {
      curveSign = ev.origem.y < 50 ? 1 : -1;
      curveMagnitude = 2.0;
    } else if (subType === 'long_switch' || subType === 'long_ball_aerial') {
      curveMagnitude = 3.0;
    } else if (subType === 'through_ball') {
      curveMagnitude = 2.2;
    } else if (subType === 'shot_goal_long') {
      curveMagnitude = 3.2;
    } else {
      curveMagnitude = dist > 16 ? 1.1 : 0.4;
    }
  }

  let reboundTarget: PitchCoord | null = null;
  if (
    subType === 'shot_saved_rebound' ||
    subType === 'penalty_saved' ||
    subType === 'shot_blocked'
  ) {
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
        ? 'away'
        : 'home'
      : null;

  return {
    eventId: ev.id,
    event: ev,
    subType,
    rawSubType: rawSub,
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
    cornerVariant,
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

function readAttr(pl: Player | undefined, slot: Position, key: keyof Player['atributos']): number {
  if (pl) return pl.atributos[key];
  return slot === 'GOL' && key === 'goleiro' ? 75 : 70;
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
    const compat = pl ? getEffectiveOverallInSlot(pl, slot.position).effective : 72;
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
      ritmo: readAttr(pl, slot.position, 'ritmo'),
      passe: readAttr(pl, slot.position, 'passe'),
      drible: readAttr(pl, slot.position, 'drible'),
      finalizacao: readAttr(pl, slot.position, 'finalizacao'),
      defesa: readAttr(pl, slot.position, 'defesa'),
      fisico: readAttr(pl, slot.position, 'fisico'),
      goleiro: readAttr(pl, slot.position, 'goleiro'),
      overall: pl?.overall ?? 72,
      slotCompatibility: compat,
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
// Roster & Attribute Synchronization (Preserves Identity Across Subs & Swaps)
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
      a.ritmo = pl.atributos.ritmo;
      a.passe = pl.atributos.passe;
      a.drible = pl.atributos.drible;
      a.finalizacao = pl.atributos.finalizacao;
      a.defesa = pl.atributos.defesa;
      a.fisico = pl.atributos.fisico;
      a.goleiro = pl.atributos.goleiro;
      a.overall = pl.overall;
      a.slotCompatibility = getEffectiveOverallInSlot(pl, slot.position).effective;

      if (prevSelf) {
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
        a.stamina = clamp(
          prevSelf.subbedIn ? Math.max(70, baseStam - drain * 0.35) : baseStam - drain,
          26,
          100
        );
      } else {
        const prevWasPlaceholder = a.playerId.startsWith(`${side}_slot_`);
        a.playerId = pl.id;
        a.name = pl.nome;
        a.shortName = shortPlayerName(pl.nome);
        a.stamina = Math.max(85, pl.condicaoFisica ?? 92);
        a.number = numbers[i];
        if (elapsed > 0.35 || !prevWasPlaceholder) {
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

// ============================================================================
// Team Tactical Phase & Set-Piece Target Solvers
// ============================================================================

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
  if (
    (st === 'shot_goal_box' ||
      st === 'shot_goal_header' ||
      st === 'shot_goal_long' ||
      st === 'penalty_goal') &&
    phase === 'recover'
  ) {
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

    if (play.isCounterAttack) awayPhase = 'transition_defense';
    else if (awayPosture === 'Pressão' || (awayPosture === 'Atacar' && ballX < 58)) {
      awayPhase = 'high_press';
    } else if (awayPosture === 'Defender' || ballX > 72) awayPhase = 'low_block';
    else awayPhase = 'organized_defense';
  } else {
    awayPhase = play.isCounterAttack
      ? 'counter_attack'
      : phase === 'bridge'
        ? 'transition_attack'
        : 'organized_attack';

    if (play.isCounterAttack) homePhase = 'transition_defense';
    else if (homePosture === 'Pressão' || (homePosture === 'Atacar' && ballX > 42)) {
      homePhase = 'high_press';
    } else if (homePosture === 'Defender' || ballX < 28) homePhase = 'low_block';
    else homePhase = 'organized_defense';
  }

  return { homePhase, awayPhase };
}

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
    if (isAttacking) return { x: attackDir === 1 ? 18 : 82, y: 50, state: 'gk_ready' };
    return {
      x: goalX - attackDir * 3.8,
      y: topCorner ? 47.5 : 52.5,
      state: phase === 'execute' ? 'gk_sweeping' : 'gk_ready',
    };
  }

  if (isTaker) {
    const runUp = phase === 'prepare' ? 1.5 : 0.35;
    return {
      x: clamp(goalX - attackDir * (0.6 + runUp * 0.35), 0.9, 99.1),
      y: topCorner ? 1.8 : 98.2,
      state: phase === 'execute' ? 'passing' : 'set_piece_taker',
    };
  }

  const rush = phase === 'execute' || phase === 'recover' ? easeOutCubic(execT) : 0;

  if (isAttacking) {
    if (actor.slotIdx === 1 || actor.slotIdx === 4) {
      return { x: 50 - attackDir * 4, y: actor.slotIdx === 1 ? 34 : 66, state: 'marking' };
    }
    if (actor.slotIdx === 6) {
      return { x: goalX - attackDir * 11, y: topCorner ? 16 : 84, state: 'jogging' };
    }
    if (actor.slotIdx === 5 || actor.slotIdx === 7) {
      return {
        x: goalX - attackDir * 21,
        y: actor.slotIdx === 5 ? 41 : 59,
        state: 'jogging',
      };
    }
    const boxSlots: Record<number, { startX: number; endX: number; startY: number; endY: number }> = {
      2: { startX: 14, endX: 7.5, startY: topCorner ? 37 : 63, endY: topCorner ? 42 : 58 },
      3: { startX: 15, endX: 8.5, startY: topCorner ? 61 : 39, endY: topCorner ? 57 : 43 },
      8: { startX: 16, endX: 9.5, startY: 46, endY: 48 },
      9: { startX: 13, endX: 6.5, startY: 50, endY: 50 },
      10: { startX: 15, endX: 8.8, startY: topCorner ? 67 : 33, endY: topCorner ? 60 : 40 },
    };
    const b = boxSlots[actor.slotIdx] ?? { startX: 15, endX: 10, startY: 50, endY: 50 };
    return {
      x: goalX - attackDir * lerp(b.startX, b.endX, rush),
      y: lerp(b.startY, b.endY, rush),
      state: rush > 0.25 ? 'aerial_duel' : 'jogging',
    };
  } else {
    if (actor.slotIdx === 9) {
      return { x: 50 - attackDir * 5, y: 50, state: 'idle' };
    }
    const defCoords: Record<number, { dx: number; y: number }> = {
      1: { dx: 5.5, y: topCorner ? 38 : 62 },
      2: { dx: 7.2, y: 46 },
      3: { dx: 7.2, y: 54 },
      4: { dx: 5.8, y: topCorner ? 62 : 38 },
      5: { dx: 11.5, y: 44 },
      6: { dx: 11.5, y: 56 },
      7: { dx: 16.5, y: topCorner ? 32 : 68 },
      8: { dx: 12.0, y: topCorner ? 22 : 78 },
      10: { dx: 18.5, y: 50 },
    };
    const d = defCoords[actor.slotIdx] ?? { dx: 11, y: 50 };
    return {
      x: goalX - attackDir * (d.dx - rush * 1.4),
      y: d.y,
      state: rush > 0.35 ? 'aerial_duel' : 'marking',
    };
  }
}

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
    return {
      x: isAttacking ? (attackDir === 1 ? 10 : 90) : attackDir === 1 ? 94 : 6,
      y: 50,
      state: 'gk_ready',
    };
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
  return {
    x: clamp(spot.x - attackDir * (4 + (actor.slotIdx % 4) * 5), 8, 92),
    y: clamp(lineY + inward * (10 + (actor.slotIdx % 5) * 11), 10, 90),
    state: 'marking',
  };
}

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
// Ball Physics & Synchronized Trajectory Evaluator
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

  // Administrative & clock events NEVER invent ball passes or reset ball prematurely mid-half!
  if (st === 'halftime' || st === 'fulltime') {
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
  if (
    st === 'tactic_change' ||
    st === 'swap_positions' ||
    st === 'substitution' ||
    st === 'added_time'
  ) {
    return {
      x: play.bridgeOrigin.x,
      y: play.bridgeOrigin.y,
      z: 0,
      state: 'dead_ball',
      justBounced: false,
      hitGoalNet: false,
      effectiveOrigin: play.bridgeOrigin,
      effectiveDest: play.bridgeOrigin,
    };
  }

  const footPos: PitchCoord | null =
    primaryActor && !play.isSetPiece
      ? {
          x: clamp(primaryActor.x + Math.cos(primaryActor.facing) * 1.15, 1.5, 98.5),
          y: clamp(primaryActor.y + Math.sin(primaryActor.facing) * 1.15, 2.0, 98.0),
        }
      : null;

  // Synchronize pass destination toward the receiver so ball NEVER reaches empty turf before receiver!
  const recTargetCoord = ev.receiverEnd ?? ev.destino;
  const dest =
    secondaryActor &&
    !play.isSetPiece &&
    (ev.tipo === 'pass' || ev.tipo === 'cross') &&
    Math.hypot(secondaryActor.x - recTargetCoord.x, secondaryActor.y - recTargetCoord.y) < 18
      ? {
          x: lerp(recTargetCoord.x, secondaryActor.x, 0.72),
          y: lerp(recTargetCoord.y, secondaryActor.y, 0.72),
        }
      : recTargetCoord;

  const setPieceOrigin: PitchCoord =
    play.cornerSpot ??
    (st === 'throw_in'
      ? { x: clamp(ev.origem.x, 4, 96), y: ev.origem.y < 50 ? 1.3 : 98.7 }
      : ev.origem);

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

  if (!play.releaseOrigin) {
    play.releaseOrigin = play.isSetPiece
      ? { ...setPieceOrigin }
      : footPos
        ? { ...footPos }
        : { ...ev.origem };
  }
  const lockedOrigin = play.releaseOrigin;

  if (phase === 'execute') {
    if (
      st === 'free_kick_foul' ||
      st === 'yellow_card' ||
      st === 'red_card' ||
      st === 'offside' ||
      st === 'penalty_setup' ||
      st === 'injury'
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

    if (
      st === 'carry_dribble' ||
      st === 'counter_carry' ||
      st === 'skill_dribble' ||
      st === 'press_steal'
    ) {
      const touchCadence = primaryActor
        ? Math.abs(Math.sin(primaryActor.stridePhase))
        : Math.abs(Math.sin(elapsed * 8.5));
      if (primaryActor) {
        const reach = 1.25 + touchCadence * 0.72;
        return {
          x: clamp(primaryActor.x + Math.cos(primaryActor.facing) * reach, 1.5, 98.5),
          y: clamp(primaryActor.y + Math.sin(primaryActor.facing) * reach, 2.0, 98.0),
          z: touchCadence < 0.24 ? 0.38 : 0,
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

    const isShot =
      st === 'shot_goal_box' ||
      st === 'shot_goal_header' ||
      st === 'shot_goal_long' ||
      st === 'penalty_goal' ||
      st === 'shot_saved_catch' ||
      st === 'shot_saved_rebound' ||
      st === 'penalty_saved' ||
      st === 'shot_post_ricochet' ||
      st === 'shot_off_target' ||
      st === 'shot_blocked';

    const isAerial = play.peakHeight >= 2.2;
    const travelT = isShot ? easeOutQuad(localT) : isAerial ? localT : easeOutCubic(localT);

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
      z = play.peakHeight * Math.sin(travelT * Math.PI * 0.78);
    } else if (isAerial) {
      z = play.peakHeight * 4 * travelT * (1 - travelT);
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

  // Phase 4: Recover
  if (play.goalNetSide !== null) {
    const netX = play.goalNetSide === 'away' ? 101.8 : -1.8;
    const netY = clamp(dest.y, 43.4, 56.6);
    const settleZ = Math.max(
      0,
      1.8 * Math.exp(-localT * 4) * Math.abs(Math.cos(localT * Math.PI * 2.5))
    );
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

  const recPt =
    secondaryActor &&
    !play.isSetPiece &&
    Math.hypot(secondaryActor.x - dest.x, secondaryActor.y - dest.y) < 12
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
// Intelligent Off-Ball & Organized Formation Solver (22 Players)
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
  possession: 'home' | 'away',
  ballVx = 0,
  ballVy = 0
) {
  const isHome = side === 'home';
  const attackDir: 1 | -1 = isHome ? 1 : -1;
  const ownGoalX = isHome ? 2.5 : 97.5;
  const hasPossession = possession === side;

  const activeOutfieldCount = actors.filter((a) => !a.isGk && !a.isSentOff).length;
  const manDownDeficit = Math.max(0, 10 - activeOutfieldCount);

  const strategy = getStrategyMovementProfile(
    posture,
    model,
    hasPossession,
    teamPhase === 'counter_attack',
    manDownDeficit
  );

  const lateralSlide = (smoothedBallY - 50) * (hasPossession ? 0.24 : 0.36);

  // Identify ONE primary presser & ONE covering defender (never swarm the ball!)
  let presserSlot = -1;
  let coverSlot = -1;
  if (!hasPossession && teamPhase !== 'set_piece_defense' && teamPhase !== 'stoppage') {
    const selected = selectPressingAndCoverSlots(
      actors,
      formation,
      strategy,
      ballX,
      ballY,
      isHome
    );
    presserSlot = selected.presserSlot;
    coverSlot = selected.coverSlot;
  }

  const ev = play?.event ?? null;
  const subType = play?.subType ?? null;
  const rawSub = play?.rawSubType;

  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    a.isActivePrimary = false;
    a.isActiveSecondary = false;
    a.kickPulse = 0;
    a.diveDirY = 0;
    a.diveAmount = 0;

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

    if (play && subType === 'kickoff') {
      const k = getKickoffSlotCoord(
        formation,
        side,
        i,
        play.primarySide === 'away' ? 'away' : 'home'
      );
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
    if (
      play &&
      (subType === 'penalty_setup' || subType === 'penalty_goal' || subType === 'penalty_saved') &&
      ev
    ) {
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
        a.targetX = isOffAtt
          ? offAttackSide === 'home'
            ? 10
            : 90
          : defGoalX + (offAttackSide === 'home' ? -6 : 6);
        a.targetY = 50;
        a.state = 'gk_ready';
      } else if (!isOffAtt && a.group === 'DEF') {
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

    // Goalkeeper attribute-aware positioning & dive reaction
    if (a.isGk) {
      const ballDistToOwnGoal = Math.abs(ballX - ownGoalX);
      const isShotAtOwnGoal =
        play !== null &&
        play.primarySide !== side &&
        (ev?.tipo === 'goal' ||
          ev?.tipo === 'shot_saved' ||
          ev?.tipo === 'shot_post' ||
          ev?.tipo === 'shot_off');

      if (rawSub === 'gk_sweep_rush' && play && play.primarySide === side && ev) {
        const rushT = playPhase === 'execute' ? easeOutCubic(localT) : 1;
        a.targetX = lerp(ownGoalX + attackDir * 6, ev.origem.x, rushT);
        a.targetY = lerp(50, ev.origem.y, rushT);
        a.state = 'gk_sweeping';
      } else if (isShotAtOwnGoal && ev && (playPhase === 'execute' || playPhase === 'recover')) {
        const diveSpeed = clamp(1.05 + (a.goleiro - 70) * 0.015, 0.85, 1.35);
        const diveProgress =
          playPhase === 'execute' ? clamp(localT * diveSpeed, 0, 1) : 1;
        const diveTargetY = clamp(ev.destino.y, 41.5, 58.5);
        const reachX = isHome ? 4.4 : 95.6;
        a.targetX = reachX;
        a.targetY = lerp(50, diveTargetY, easeOutCubic(diveProgress));
        a.state = 'gk_diving';
        a.diveDirY = diveTargetY < 49.5 ? -1 : diveTargetY > 50.5 ? 1 : 0;
        a.diveAmount = easeOutCubic(diveProgress);
      } else {
        const sweepBonus = clamp((a.goleiro - 70) * 0.08, -1.2, 2.2);
        const sweepOut =
          ballDistToOwnGoal > 55
            ? 8.0 + sweepBonus
            : ballDistToOwnGoal > 30
              ? 4.8 + sweepBonus * 0.5
              : 2.6;
        const angleY = 50 + clamp((ballY - 50) * 0.22, -7.5, 7.5);
        a.targetX = isHome ? ownGoalX + sweepOut : ownGoalX - sweepOut;
        a.targetY = angleY;
        a.state = sweepOut > 6.5 ? 'gk_sweeping' : 'gk_ready';
      }
      continue;
    }

    // Primary active actor choreography (NOT invoked for tactic_change / swap_positions / added_time)
    if (isPrimary && play && ev && subType !== 'tactic_change' && subType !== 'swap_positions' && subType !== 'added_time') {
      if (
        subType === 'carry_dribble' ||
        subType === 'counter_carry' ||
        subType === 'skill_dribble' ||
        subType === 'press_steal'
      ) {
        const start = ev.actorStart ?? ev.origem;
        const end = ev.actorEnd ?? ev.destino;
        if (playPhase === 'bridge' || playPhase === 'prepare') {
          a.targetX = start.x;
          a.targetY = start.y;
          a.state = 'sprinting';
        } else {
          const carryT = playPhase === 'execute' ? easeInOutSine(localT) : 1;
          a.targetX = lerp(start.x, end.x, carryT);
          a.targetY = lerp(start.y, end.y, carryT);
          a.state = 'carrying';
        }
        continue;
      }

      if (subType === 'defensive_action' || subType === 'shot_blocked') {
        const duelPt = ev.actorEnd ?? ev.origem;
        a.targetX = clamp(duelPt.x, 4, 96);
        a.targetY = clamp(duelPt.y, 5, 95);
        a.state = playPhase === 'execute' ? 'tackling' : 'pressing';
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
        a.targetX = lerp(isHome ? 47.5 : 52.5, ev.destino.x, easeOutCubic(localT));
        a.targetY = lerp(97.6, ev.destino.y, easeOutCubic(localT));
        a.state = 'jogging';
        continue;
      }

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

    // Secondary actor: pass/cross receiver runs onto destino cleanly!
    if (isSecondary && play && ev && (ev.tipo === 'pass' || ev.tipo === 'cross')) {
      const recDest = ev.receiverEnd ?? ev.destino;
      const leadBack =
        subType === 'through_ball' ? 6.8 : subType === 'lofted_cross' ? 5.2 : 2.8;
      const runStart = ev.receiverStart ?? {
        x: clamp(recDest.x - attackDir * leadBack, 5, 95),
        y: clamp(recDest.y + (recDest.y < 50 ? 2.2 : -2.2), 6, 94),
      };
      if (playPhase === 'bridge' || playPhase === 'prepare') {
        a.targetX = runStart.x;
        a.targetY = runStart.y;
        a.state = 'sprinting';
      } else {
        // Complete run slightly BEFORE or AT execEnd so receiver is ALWAYS there when ball arrives!
        const arriveT = playPhase === 'execute' ? easeOutCubic(clamp(localT * 1.18, 0, 1)) : 1;
        a.targetX = lerp(runStart.x, recDest.x, arriveT);
        a.targetY = lerp(runStart.y, recDest.y, arriveT);
        a.state = subType === 'lofted_cross' ? 'aerial_duel' : 'receiving';
      }
      continue;
    }

    // Dynamic Formation Morphing + Role Discipline + Red-Card Line Reorganization
    const base = getBaseSlotCoord(formation, side, i);

    let effectiveGroup = a.group;
    let reorgShiftX = 0;
    let reorgTargetY: number | null = null;
    if (manDownDeficit > 0) {
      const sentOffDef = actors.some((p) => !p.isGk && p.isSentOff && p.group === 'DEF');
      if (sentOffDef) {
        const dropBackCandidate = actors.find(
          (p) => !p.isGk && !p.isSentOff && (p.position === 'VOL' || p.group === 'MEI')
        );
        if (dropBackCandidate && dropBackCandidate.slotIdx === i) {
          effectiveGroup = 'DEF';
          reorgShiftX -= attackDir * 11;
        }
      }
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

    let extraDefensiveProfiles = 0;
    let extraAttackingProfiles = 0;
    for (let k = 1; k < actors.length; k++) {
      const p = actors[k];
      if (p.isSentOff) continue;
      if (
        (p.naturalPosition === 'VOL' || p.naturalGroup === 'DEF') &&
        (p.group === 'ATA' || p.position === 'MEI')
      ) {
        extraDefensiveProfiles++;
      } else if (p.naturalGroup === 'ATA' && (p.group === 'MEI' || p.group === 'DEF')) {
        extraAttackingProfiles++;
      }
    }
    const compositionShiftX = (extraAttackingProfiles - extraDefensiveProfiles) * 3.4;

    let morphX = 0;
    const morphY = reorgTargetY !== null ? reorgTargetY : base.y;
    const isFullback = a.position === 'LD' || a.position === 'LE';
    const isWinger = a.position === 'PE' || a.position === 'PD';
    const isStriker = a.position === 'ATA';
    const isHoldingMid = a.position === 'VOL';
    const isMid = effectiveGroup === 'MEI';

    if (hasPossession) {
      if (effectiveGroup === 'DEF') {
        morphX += attackDir * (isFullback ? 7.0 : 4.5);
      } else if (isHoldingMid) {
        morphX += attackDir * 2.0;
      } else if (isMid) {
        morphX += attackDir * 6.5;
      } else if (isWinger) {
        morphX += attackDir * 9.0;
      } else if (isStriker) {
        morphX += attackDir * 8.5;
      }
    } else {
      if (effectiveGroup === 'DEF') {
        morphX -= attackDir * (isFullback ? 5.2 : 4.4);
      } else if (isMid) {
        morphX -= attackDir * 6.2;
      } else if (isWinger) {
        morphX -= attackDir * 10.5;
      } else if (isStriker) {
        morphX -= attackDir * 7.5;
      }
    }

    const relFromMid = base.x + morphX + reorgShiftX - 50;
    const baseTx0 = 50 + relFromMid * strategy.compactX;
    const baseTy0 = 50 + (morphY - 50) * strategy.widthFactor;

    const ballShiftX = (smoothedBallX - 50) * 0.44;
    const phasePush =
      teamPhase === 'counter_attack'
        ? attackDir * 10.5
        : teamPhase === 'organized_attack'
          ? attackDir * 5.0
          : teamPhase === 'transition_attack'
            ? attackDir * 4.5
            : teamPhase === 'high_press'
              ? attackDir * 5.2
              : teamPhase === 'low_block'
                ? -attackDir * 8.6
                : teamPhase === 'transition_defense'
                  ? -attackDir * 6.5
                  : -attackDir * 2.8;

    const baseTx =
      baseTx0 +
      ballShiftX +
      phasePush +
      attackDir * (strategy.lineShiftX * 0.82 + compositionShiftX);
    const baseTy = baseTy0 + lateralSlide;

    const roleMove = hasPossession
      ? computeOffensiveRoleMovement({
          actor: a,
          teammates: actors,
          oppActors,
          formation,
          posture,
          model,
          strategy,
          isCounterAttack: teamPhase === 'counter_attack',
          isHome,
          ballX,
          ballY,
          baseTx,
          baseTy,
        })
      : computeDefensiveRoleMovement({
          actor: a,
          oppActors,
          formation,
          posture,
          model,
          strategy,
          teamPhase,
          isHome,
          ballX,
          ballY,
          ballVx,
          ballVy,
          presserSlot,
          coverSlot,
          isPressStealExec:
            Boolean(play && subType === 'press_steal' && playPhase === 'execute'),
          baseTx,
          baseTy,
        });

    a.targetX = clamp(roleMove.tx, 5.5, 94.5);
    a.targetY = clamp(roleMove.ty, 4.5, 95.5);
    a.state = roleMove.state;
  }

  // Structural Formation Integrity Pass: CB line alignment, sector order & off-ball spatial separation
  if (
    teamPhase !== 'stoppage' &&
    teamPhase !== 'set_piece_attack' &&
    teamPhase !== 'set_piece_defense' &&
    teamPhase !== 'celebration'
  ) {
    enforceFormationStructureAndSpacing(actors, strategy, isHome, hasPossession);
  }
}

// ============================================================================
// Attribute- & Stamina-Driven Kinematics Integrator
// ============================================================================

export function getActorMaxSpeed(actor: PitchActorState): number {
  if (actor.isSentOff) return 11;
  if (actor.isGk) {
    const gkMod = clamp(0.86 + ((actor.goleiro - 50) / 50) * 0.24, 0.82, 1.15);
    if (actor.state === 'gk_diving') return 25.5 * gkMod;
    if (actor.state === 'gk_sweeping') return 16.8 * gkMod;
    return 13.5 * gkMod;
  }

  // Real physical differentiation from pace (ritmo), stamina, and slot compatibility!
  const paceMod = clamp(0.8 + ((actor.ritmo - 55) / 45) * 0.34, 0.78, 1.18);
  const staminaMod = clamp(0.72 + (actor.stamina / 100) * 0.32, 0.72, 1.04);
  const posPenalty = actor.slotCompatibility < actor.overall - 10 ? 0.94 : 1.0;

  // Dribble agility boosts carrying speed; defense boosts pressing speed
  const stateSkillMod =
    actor.state === 'carrying'
      ? clamp(0.9 + ((actor.drible - 60) / 40) * 0.16, 0.88, 1.1)
      : actor.state === 'pressing' || actor.state === 'tackling' || actor.state === 'marking'
        ? clamp(0.9 + ((actor.defesa - 60) / 40) * 0.14, 0.88, 1.08)
        : 1.0;

  let baseSpeed = 11.5;
  switch (actor.state) {
    case 'sprinting':
    case 'tracking_back':
    case 'aerial_duel':
      baseSpeed = 23.8;
      break;
    case 'carrying':
    case 'pressing':
    case 'receiving':
    case 'tackling':
    case 'celebrating':
      baseSpeed = 21.5;
      break;
    case 'set_piece_taker':
      baseSpeed = 25.0;
      break;
    case 'passing':
    case 'shooting':
      baseSpeed = 18.5;
      break;
    case 'marking':
    case 'set_piece_wall':
      baseSpeed = 16.5;
      break;
    case 'jogging':
      baseSpeed = 14.5;
      break;
    case 'injured':
      return 4.0;
    default:
      baseSpeed = 11.5;
  }

  return baseSpeed * paceMod * staminaMod * posPenalty * stateSkillMod;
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
    const slowingRadius = 4.6;
    const desiredSpeed =
      dist < 0.12
        ? 0
        : dist < slowingRadius
          ? maxSpeed * (dist / slowingRadius)
          : maxSpeed;

    const desiredVx = dist > 0.001 ? (dx / dist) * desiredSpeed : 0;
    const desiredVy = dist > 0.001 ? (dy / dist) * desiredSpeed : 0;

    const dvx = desiredVx - a.vx;
    const dvy = desiredVy - a.vy;
    const dvMag = Math.hypot(dvx, dvy);
    const isBraking = desiredSpeed < Math.hypot(a.vx, a.vy);
    const comp = computeTacticalCompetencies(a);
    const agilMod = clamp(0.76 + comp.accelScore * 0.44 + comp.dribbleTechScore * 0.08, 0.78, 1.24);
    const accelLimit = (isBraking ? 54 : 36 * agilMod) * (0.82 + (a.stamina / 100) * 0.22) * dt;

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

    const speed = Math.hypot(a.vx, a.vy);
    if (speed > maxSpeed && speed > 0.0001) {
      a.vx = (a.vx / speed) * maxSpeed;
      a.vy = (a.vy / speed) * maxSpeed;
    }

    a.x += a.vx * dt;
    a.y += a.vy * dt;

    if (!a.isSentOff) {
      a.x = clamp(a.x, 1.2, 98.8);
      a.y = clamp(a.y, 1.8, 98.2);
    } else {
      a.x = clamp(a.x, 10, 90);
      a.y = clamp(a.y, 2, 104);
    }

    const finalSpeed = Math.hypot(a.vx, a.vy);
    a.speedNorm = clamp(finalSpeed / 22, 0, 1);

    if (finalSpeed > 0.7) {
      a.stridePhase = (a.stridePhase + finalSpeed * dt * 1.15) % (Math.PI * 2);
    }

    const ballAngle = Math.atan2(ballY - a.y, ballX - a.x);
    const moveAngle = finalSpeed > 1.05 ? Math.atan2(a.vy, a.vx) : ballAngle;
    const isKickingAction =
      a.state === 'passing' || a.state === 'shooting' || a.kickPulse > 0.05;
    const targetFacing =
      a.isGk ||
      a.state === 'marking' ||
      a.state === 'set_piece_wall' ||
      a.state === 'idle' ||
      a.state === 'receiving' ||
      isKickingAction
        ? ballAngle
        : a.state === 'carrying' || a.state === 'sprinting' || a.state === 'tracking_back'
          ? moveAngle
          : turnAngleTowards(moveAngle, ballAngle, finalSpeed > 4.5 ? 0.22 : 0.42);

    const turnRate =
      a.isGk || a.state === 'receiving' || isKickingAction ? 11.5 : 7.8;
    a.facing = turnAngleTowards(a.facing, targetFacing, turnRate * dt);
  }
}

function resolvePlayerCollisions(
  homeActors: PitchActorState[],
  awayActors: PitchActorState[],
  isPackedSetPiece: boolean
) {
  const all = [...homeActors, ...awayActors];
  const teammateMin = isPackedSetPiece ? 2.65 : 3.75;
  const opponentMin = isPackedSetPiece ? 2.45 : 3.25;

  for (let iter = 0; iter < 4; iter++) {
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (a.isSentOff) continue;
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        if (b.isSentOff) continue;
        const involvesGk = a.isGk || b.isGk;
        const required = involvesGk
          ? 4.0
          : a.side === b.side
            ? teammateMin
            : opponentMin;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist < required) {
          const nx = dist > 0.001 ? dx / dist : i % 2 === 0 ? 1 : -1;
          const ny = dist > 0.001 ? dy / dist : j % 2 === 0 ? 1 : -1;
          const overlap = (required - dist) * 0.5;
          const weightA = a.isGk
            ? 0.08
            : a.isActivePrimary || a.state === 'set_piece_wall'
              ? 0.25
              : 0.5;
          const weightB = b.isGk
            ? 0.08
            : b.isActivePrimary || b.state === 'set_piece_wall'
              ? 0.25
              : 0.5;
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
    else if (
      play?.subType === 'penalty_setup' ||
      play?.subType === 'penalty_goal' ||
      play?.subType === 'penalty_saved'
    ) {
      targetZoom = 1.26;
    } else if (play?.subType === 'corner_kick') targetZoom = 1.2;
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
  const az =
    omega * 0.85 * (omega * 0.85) * (targetZoom - cam.zoom) - damping * 0.85 * cam.vZoom;

  cam.vx += ax * dt;
  cam.vy += ay * dt;
  cam.vZoom += az * dt;

  cam.x = clamp(cam.x + cam.vx * dt, 18, 82);
  cam.y = clamp(cam.y + cam.vy * dt, 20, 80);
  cam.zoom = clamp(cam.zoom + cam.vZoom * dt, 1.0, 1.36);
}

// ============================================================================
// Master Simulation Step Function
// ============================================================================

export function stepPitchSimulation(
  state: PitchSimulationState,
  input: PitchSimulationInput
): PitchSimulationState {
  const dt = clamp(input.dt, 0.001, 0.06);
  state.elapsed += dt;

  if (input.visibleEvents) {
    state.sentOffIds.clear();
    state.yellowedIds.clear();
    for (const ev of input.visibleEvents) {
      if (ev.tipo === 'red_card' && ev.playerId) state.sentOffIds.add(ev.playerId);
      else if (ev.tipo === 'yellow_card' && ev.playerId) state.yellowedIds.add(ev.playerId);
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

  if (input.activeEvent && input.activeEvent.id !== state.lastEventId) {
    state.lastEventId = input.activeEvent.id;
    const attModel =
      input.activeEvent.lado === 'away' ? input.awayModel : input.homeModel;
    const nextPlay = buildChoreographedPlay(input.activeEvent, state, attModel);
    state.activePlay = nextPlay;

    if (
      input.activeEvent.possessionSide === 'home' ||
      input.activeEvent.possessionSide === 'away'
    ) {
      state.lastPossession = input.activeEvent.possessionSide;
    } else if (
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

    const evalBall = evaluateBallTrajectory(
      play,
      phase,
      localT,
      primaryActor,
      secondaryActor,
      state.elapsed
    );

    const prevX = state.ball.x;
    const prevY = state.ball.y;
    const prevZ = state.ball.z;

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

    if (evalBall.justBounced) {
      state.ball.bounceRipple = { x: state.ball.x, y: state.ball.y, life: 1.0 };
    } else if (state.ball.bounceRipple) {
      state.ball.bounceRipple.life -= dt * 2.4;
      if (state.ball.bounceRipple.life <= 0) state.ball.bounceRipple = null;
    }

    if (ballSpeed > 18 && phase === 'execute') {
      state.ball.trail.push({ x: state.ball.x, y: state.ball.y, z: state.ball.z, alpha: 0.72 });
      if (state.ball.trail.length > 12) state.ball.trail.shift();
    }
    for (let i = state.ball.trail.length - 1; i >= 0; i--) {
      state.ball.trail[i].alpha -= dt * 3.8;
      if (state.ball.trail[i].alpha <= 0) state.ball.trail.splice(i, 1);
    }

    if (evalBall.hitGoalNet && play.goalNetSide === 'away') {
      state.netRippleRight.intensity = Math.max(state.netRippleRight.intensity, 1.0);
      state.netRippleRight.impactY = clamp(state.ball.y, 43, 57);
    } else if (evalBall.hitGoalNet && play.goalNetSide === 'home') {
      state.netRippleLeft.intensity = Math.max(state.netRippleLeft.intensity, 1.0);
      state.netRippleLeft.impactY = clamp(state.ball.y, 43, 57);
    }

    if (
      !isAdministrativeEvent(play.event) &&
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

    state.effectCue = buildEffectCue(play, phase, localT);
  }

  state.netRippleLeft.intensity = Math.max(0, state.netRippleLeft.intensity - dt * 1.45);
  state.netRippleRight.intensity = Math.max(0, state.netRippleRight.intensity - dt * 1.45);

  const smoothRate = clamp(dt * 2.8, 0, 1);
  state.smoothedBallX = lerp(state.smoothedBallX, clamp(state.ball.x, 4, 96), smoothRate);
  state.smoothedBallY = lerp(state.smoothedBallY, clamp(state.ball.y, 4, 96), smoothRate);
  const targetMom = state.lastPossession === 'home' ? 1 : -1;
  state.possessionMomentum = lerp(state.possessionMomentum, targetMom, clamp(dt * 2.2, 0, 1));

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
    state.lastPossession,
    state.ball.vx,
    state.ball.vy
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
    state.lastPossession,
    state.ball.vx,
    state.ball.vy
  );

  stepActorKinematics(state.homeActors, state.ball.x, state.ball.y, dt);
  stepActorKinematics(state.awayActors, state.ball.x, state.ball.y, dt);

  const isPackedSetPiece =
    play !== null &&
    (play.subType === 'corner_kick' ||
      play.subType === 'penalty_setup' ||
      play.isDangerousFreeKick);
  resolvePlayerCollisions(state.homeActors, state.awayActors, isPackedSetPiece);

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

// ============================================================================
// Frame-Rate-Independent Deterministic Timeline Evaluator (Multiplayer Sync)
// ============================================================================

export function clonePitchSimulationState(s: PitchSimulationState): PitchSimulationState {
  return {
    ...s,
    homeActors: s.homeActors.map((a) => ({ ...a })),
    awayActors: s.awayActors.map((a) => ({ ...a })),
    ball: {
      ...s.ball,
      trail: s.ball.trail.map((t) => ({ ...t })),
      bounceRipple: s.ball.bounceRipple ? { ...s.ball.bounceRipple } : null,
    },
    camera: { ...s.camera },
    activePlay: s.activePlay
      ? {
          ...s.activePlay,
          bridgeOrigin: { ...s.activePlay.bridgeOrigin },
          releaseOrigin: s.activePlay.releaseOrigin ? { ...s.activePlay.releaseOrigin } : null,
          reboundTarget: s.activePlay.reboundTarget ? { ...s.activePlay.reboundTarget } : null,
          cornerSpot: s.activePlay.cornerSpot ? { ...s.activePlay.cornerSpot } : null,
        }
      : null,
    netRippleLeft: { ...s.netRippleLeft },
    netRippleRight: { ...s.netRippleRight },
    effectCue: s.effectCue ? { ...s.effectCue } : null,
    sentOffIds: new Set(s.sentOffIds),
    yellowedIds: new Set(s.yellowedIds),
    passCue: s.passCue ? { ...s.passCue } : null,
  };
}

export function interpolatePitchStates(
  a: PitchSimulationState,
  b: PitchSimulationState,
  rawAlpha: number
): PitchSimulationState {
  const t = clamp(rawAlpha, 0, 1);
  if (t <= 0.001) return a;
  if (t >= 0.999) return b;

  const interpActors = (listA: PitchActorState[], listB: PitchActorState[]) =>
    listB.map((actB, idx) => {
      const actA = listA[idx];
      if (!actA || actA.playerId !== actB.playerId) return { ...actB };
      return {
        ...actB,
        x: lerp(actA.x, actB.x, t),
        y: lerp(actA.y, actB.y, t),
        vx: lerp(actA.vx, actB.vx, t),
        vy: lerp(actA.vy, actB.vy, t),
        facing: lerpAngle(actA.facing, actB.facing, t),
        speedNorm: lerp(actA.speedNorm, actB.speedNorm, t),
        kickPulse: lerp(actA.kickPulse, actB.kickPulse, t),
        diveAmount: lerp(actA.diveAmount, actB.diveAmount, t),
      };
    });

  return {
    ...b,
    elapsed: lerp(a.elapsed, b.elapsed, t),
    homeActors: interpActors(a.homeActors, b.homeActors),
    awayActors: interpActors(a.awayActors, b.awayActors),
    ball: {
      ...b.ball,
      x: lerp(a.ball.x, b.ball.x, t),
      y: lerp(a.ball.y, b.ball.y, t),
      z: lerp(a.ball.z, b.ball.z, t),
    },
    camera: {
      ...b.camera,
      x: lerp(a.camera.x, b.camera.x, t),
      y: lerp(a.camera.y, b.camera.y, t),
      zoom: lerp(a.camera.zoom, b.camera.zoom, t),
    },
  };
}

export interface TimelinePitchContext {
  matchKey: string;
  events: MatchEvent[];
  initialHome: InitialTeamLineupSpec;
  initialAway: InitialTeamLineupSpec;
  isReplay?: boolean;
  cameraMode?: 'fm_full' | 'broadcast';
}

interface TimelineSlice {
  index: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  homeTeam: ResolvedTeamPitchState;
  awayTeam: ResolvedTeamPitchState;
}

/**
 * Pure, FPS-independent deterministic pitch timeline evaluator.
 * Stepping at canonical FIXED_PITCH_DT (20 Hz) ensures that:
 * - Devices running at 30fps, 60fps, or 144fps see the EXACT same coordinates at the same match instant.
 * - Late joiners, tab reloaders, and backgrounded tabs reconstruct bit-identical pitch state.
 */
export class DeterministicPitchEvaluator {
  private readonly key: string;
  private readonly events: MatchEvent[];
  private readonly slices: TimelineSlice[] = [];
  private readonly isReplay: boolean;
  private readonly cameraMode: 'fm_full' | 'broadcast';
  private readonly initialHome: InitialTeamLineupSpec;
  private readonly initialAway: InitialTeamLineupSpec;

  private simState: PitchSimulationState;
  private currentTick = 0;
  private cachedPrevTick = -1;
  private cachedPrevState: PitchSimulationState | null = null;
  private cachedNextTick = -1;
  private cachedNextState: PitchSimulationState | null = null;

  constructor(ctx: TimelinePitchContext) {
    this.key = ctx.matchKey;
    this.events = ctx.events;
    this.isReplay = Boolean(ctx.isReplay);
    this.cameraMode = ctx.cameraMode ?? 'fm_full';
    this.initialHome = ctx.initialHome;
    this.initialAway = ctx.initialAway;

    const homeInit = buildInitialResolvedTeam(ctx.initialHome);
    const awayInit = buildInitialResolvedTeam(ctx.initialAway);
    this.simState = createInitialPitchState(
      homeInit.formation,
      awayInit.formation,
      homeInit.onPitch,
      awayInit.onPitch
    );

    // Precompute authoritative lineup + timing per event index in O(N)
    let cursorSec = 0;
    const rollingHome = buildInitialResolvedTeam(ctx.initialHome);
    const rollingAway = buildInitialResolvedTeam(ctx.initialAway);
    const homeById = new Map(ctx.initialHome.squad.map((p) => [p.id, p]));
    const awayById = new Map(ctx.initialAway.squad.map((p) => [p.id, p]));

    for (let i = 0; i < ctx.events.length; i++) {
      const ev = ctx.events[i];
      if (ev.lado === 'home' || ev.lado === 'away') {
        const team = ev.lado === 'home' ? rollingHome : rollingAway;
        const squadById = ev.lado === 'home' ? homeById : awayById;
        const tc = ev.tacticalChange;
        if (ev.tipo === 'tactic_change') {
          if (tc?.formation) team.formation = tc.formation;
          if (tc?.model) team.model = tc.model;
          if (tc?.posture) team.posture = tc.posture;
        } else if (ev.tipo === 'swap_positions') {
          const sA = tc?.swapSlotA;
          const sB = tc?.swapSlotB;
          if (
            sA !== undefined &&
            sB !== undefined &&
            sA >= 0 &&
            sB >= 0 &&
            sA < team.onPitch.length &&
            sB < team.onPitch.length &&
            sA !== sB
          ) {
            const tmp = team.onPitch[sA];
            team.onPitch[sA] = team.onPitch[sB];
            team.onPitch[sB] = tmp;
          }
        } else if (ev.tipo === 'substitution' && team.subsUsed < 5) {
          const inId = tc?.playerInId ?? ev.playerId;
          const outId = tc?.playerOutId ?? ev.secondaryPlayerId;
          if (inId && outId) {
            const outIdx = team.onPitch.findIndex((p) => p.id === outId);
            const inIdx = team.bench.findIndex((p) => p.id === inId);
            const inPlayer = inIdx !== -1 ? team.bench[inIdx] : squadById.get(inId);
            if (outIdx !== -1 && inPlayer) {
              team.onPitch[outIdx] = inPlayer;
              if (inIdx !== -1) team.bench.splice(inIdx, 1);
              team.subsUsed += 1;
            }
          }
        }
      }

      const durSec = getLiveEventDurationMs(ev, 1) / 1000;
      this.slices.push({
        index: i,
        startSec: cursorSec,
        endSec: cursorSec + durSec,
        durationSec: durSec,
        homeTeam: {
          ...rollingHome,
          onPitch: [...rollingHome.onPitch],
          bench: [...rollingHome.bench],
        },
        awayTeam: {
          ...rollingAway,
          onPitch: [...rollingAway.onPitch],
          bench: [...rollingAway.bench],
        },
      });
      cursorSec += durSec;
    }
  }

  get matchKey(): string {
    return this.key;
  }

  private findSliceAtSec(sec: number): { slice: TimelineSlice | null; progress: number } {
    if (this.slices.length === 0) return { slice: null, progress: 0 };
    if (sec <= 0) return { slice: this.slices[0], progress: 0 };
    const last = this.slices[this.slices.length - 1];
    if (sec >= last.endSec) return { slice: last, progress: 1 };

    let lo = 0;
    let hi = this.slices.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const s = this.slices[mid];
      if (sec < s.startSec) hi = mid - 1;
      else if (sec >= s.endSec) lo = mid + 1;
      else {
        return {
          slice: s,
          progress: clamp((sec - s.startSec) / Math.max(0.01, s.durationSec), 0, 1),
        };
      }
    }
    return { slice: last, progress: 1 };
  }

  private stepOneTick(): void {
    const tSec = (this.currentTick + 1) * FIXED_PITCH_DT;
    const { slice, progress } = this.findSliceAtSec(tSec);
    if (!slice) return;
    const ev = this.events[slice.index];
    stepPitchSimulation(this.simState, {
      homeFormation: slice.homeTeam.formation,
      awayFormation: slice.awayTeam.formation,
      homePosture: slice.homeTeam.posture,
      awayPosture: slice.awayTeam.posture,
      homeModel: slice.homeTeam.model,
      awayModel: slice.awayTeam.model,
      homePlayers: slice.homeTeam.onPitch,
      awayPlayers: slice.awayTeam.onPitch,
      activeEvent: ev,
      eventProgress: progress,
      visibleEvents: this.events.slice(0, slice.index + 1),
      isReplay: this.isReplay,
      cameraMode: this.cameraMode,
      dt: FIXED_PITCH_DT,
    });
    this.currentTick += 1;
  }

  private resetSim(): void {
    const homeInit = buildInitialResolvedTeam(this.initialHome);
    const awayInit = buildInitialResolvedTeam(this.initialAway);
    this.simState = createInitialPitchState(
      homeInit.formation,
      awayInit.formation,
      homeInit.onPitch,
      awayInit.onPitch
    );
    this.currentTick = 0;
  }

  evaluateAt(activeIndex: number, eventProgress: number): PitchSimulationState {
    if (this.slices.length === 0) return this.simState;
    const safeIdx = clamp(activeIndex, 0, this.slices.length - 1);
    const sl = this.slices[safeIdx];
    const targetSec = sl.startSec + clamp(eventProgress, 0, 1) * sl.durationSec;
    const tickFloat = Math.max(0, targetSec / FIXED_PITCH_DT);
    const tick0 = Math.floor(tickFloat);
    const alpha = tickFloat - tick0;

    if (
      this.cachedPrevTick === tick0 &&
      this.cachedPrevState &&
      this.cachedNextTick === tick0 + 1 &&
      this.cachedNextState
    ) {
      return interpolatePitchStates(this.cachedPrevState, this.cachedNextState, alpha);
    }

    if (tick0 < this.currentTick) {
      this.resetSim();
    }

    while (this.currentTick < tick0) {
      this.stepOneTick();
    }
    const state0 = clonePitchSimulationState(this.simState);
    this.stepOneTick();
    const state1 = clonePitchSimulationState(this.simState);

    this.cachedPrevTick = tick0;
    this.cachedPrevState = state0;
    this.cachedNextTick = tick0 + 1;
    this.cachedNextState = state1;

    return interpolatePitchStates(state0, state1, alpha);
  }
}

export function evaluatePitchAtTimeline(
  ctx: TimelinePitchContext,
  activeIndex: number,
  eventProgress: number
): PitchSimulationState {
  const evaluator = new DeterministicPitchEvaluator(ctx);
  return evaluator.evaluateAt(activeIndex, eventProgress);
}

// ============================================================================
// Broadcast Cues & Concise Portuguese HUD Phase Labels
// ============================================================================

function buildEffectCue(
  play: ChoreographedPlay,
  phase: PlayPhase,
  localT: number
): PitchEffectCue | null {
  const ev = play.event;
  const raw = play.rawSubType;

  if (play.subType === 'offside') {
    return {
      kind: 'offside',
      x: ev.destino.x,
      y: ev.destino.y,
      label: 'IMPEDIMENTO',
      side: ev.lado,
      progress: localT,
    };
  }
  if (play.subType === 'throw_in' && phase === 'prepare') {
    return {
      kind: 'throw_in',
      x: ev.origem.x,
      y: ev.origem.y < 50 ? 2 : 98,
      label: 'LATERAL',
      side: ev.lado,
      progress: localT,
    };
  }
  if (ev.tipo === 'yellow_card') {
    return {
      kind: 'yellow',
      x: ev.origem.x,
      y: ev.origem.y,
      label: ev.playerName,
      side: ev.lado,
      progress: localT,
    };
  }
  if (ev.tipo === 'red_card') {
    return {
      kind: 'red',
      x: ev.origem.x,
      y: ev.origem.y,
      label: ev.playerName,
      side: ev.lado,
      progress: localT,
    };
  }
  if (ev.tipo === 'foul' && (phase === 'prepare' || phase === 'execute')) {
    return {
      kind: 'foul',
      x: ev.origem.x,
      y: ev.origem.y,
      label: 'FALTA',
      side: ev.lado,
      progress: localT,
    };
  }
  if (ev.tipo === 'tackle' && phase === 'execute') {
    return {
      kind: 'tackle',
      x: ev.origem.x,
      y: ev.origem.y,
      label: raw === 'high_press_win' ? 'PRESSÃO ALTA' : 'DESARME',
      side: ev.lado,
      progress: localT,
    };
  }
  if (ev.tipo === 'interception' && phase === 'execute') {
    return {
      kind: 'interception',
      x: ev.origem.x,
      y: ev.origem.y,
      label: 'INTERCEPTAÇÃO',
      side: ev.lado,
      progress: localT,
    };
  }
  if (ev.tipo === 'block' && phase === 'recover') {
    return {
      kind: 'block',
      x: ev.destino.x,
      y: ev.destino.y,
      label: 'BLOQUEIO',
      side: ev.lado === 'home' ? 'away' : 'home',
      progress: localT,
    };
  }
  if (ev.tipo === 'shot_post' && phase === 'recover') {
    return {
      kind: 'post',
      x: ev.destino.x,
      y: ev.destino.y,
      label: 'NA TRAVE!',
      side: ev.lado,
      progress: localT,
    };
  }
  if ((ev.tipo === 'shot_saved' || raw === 'penalty_saved') && phase === 'recover') {
    return {
      kind: 'save',
      x: ev.destino.x,
      y: ev.destino.y,
      label: ev.secondaryPlayerName
        ? `DEFESA · ${shortPlayerName(ev.secondaryPlayerName)}`
        : 'DEFESA!',
      side: ev.lado === 'home' ? 'away' : 'home',
      progress: localT,
    };
  }
  if ((ev.tipo === 'goal' || ev.tipo === 'penalty_goal') && phase === 'recover') {
    return {
      kind: 'goal',
      x: ev.destino.x,
      y: ev.destino.y,
      label: ev.playerName ? `GOL · ${ev.playerName.toUpperCase()}` : 'GOOOOL!',
      side: ev.lado,
      progress: localT,
    };
  }
  if (ev.tipo === 'corner' && phase === 'prepare') {
    return {
      kind: 'corner',
      x: play.cornerSpot?.x ?? ev.origem.x,
      y: play.cornerSpot?.y ?? ev.origem.y,
      label: 'ESCANTEIO',
      side: ev.lado,
      progress: localT,
    };
  }
  if (ev.tipo === 'penalty_awarded') {
    return {
      kind: 'penalty',
      x: ev.origem.x,
      y: ev.origem.y,
      label: 'PÊNALTI',
      side: ev.lado,
      progress: localT,
    };
  }
  if (ev.tipo === 'substitution') {
    return {
      kind: 'substitution',
      x: 50,
      y: 95,
      label: ev.playerName ? `ENTRA ${shortPlayerName(ev.playerName)}` : 'SUBSTITUIÇÃO',
      side: ev.lado,
      progress: localT,
    };
  }
  if (ev.tipo === 'tactic_change' || ev.tipo === 'swap_positions') {
    return {
      kind: 'tactic',
      x: 50,
      y: 95,
      label: ev.tipo === 'swap_positions' ? 'TROCA TÁTICA' : 'AJUSTE TÁTICO',
      side: ev.lado,
      progress: localT,
    };
  }
  return null;
}

export function getBroadcastPhaseLabel(
  play: ChoreographedPlay | null,
  homePhase: TeamTacticalPhase,
  awayPhase: TeamTacticalPhase,
  possession: 'home' | 'away'
): string {
  if (!play) return 'BOLA ROLANDO';
  const raw = play.rawSubType;
  if (raw === 'tactic_change') return 'AJUSTE TÁTICO';
  if (raw === 'swap_positions') return 'INVERSÃO TÁTICA';
  if (raw === 'gk_short_distribution' || raw === 'gk_long_distribution') return 'REPOSIÇÃO';
  if (raw === 'gk_counter_launch') return 'CONTRA-ATAQUE';
  if (raw === 'gk_sweep_rush' || raw === 'gk_cross_claim') return 'SAÍDA DO GOLEIRO';
  if (raw === 'interception' || raw === 'anticipation') return 'INTERCEPTAÇÃO';
  if (raw === 'tackle_win' || raw === 'midfield_recovery') return 'DESARME';
  if (raw === 'shot_blocked') return 'BLOQUEIO';
  if (raw === 'cross_cleared' || raw === 'low_block_clearance') return 'CORTE NA ÁREA';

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
    case 'tactic_change':
      return 'AJUSTE TÁTICO';
    case 'swap_positions':
      return 'INVERSÃO TÁTICA';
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
    case 'shot_blocked':
      return 'BLOQUEIO';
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

export function getFormationJerseyNumbers(formation: FormationName): number[] {
  const form = FORMATIONS[formation] ?? FORMATIONS['4-3-3'];
  return assignUniqueJerseyNumbers(form.slots.map((s) => s.position));
}

// ============================================================================
// Legacy Deprecated Stub (Kept only for backward test compatibility)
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
 * @deprecated All bot tactical adaptations now execute authoritatively inside `matchEngine.ts`
 * via `decideBotInMatchAdjustment` + `MatchCommand` + `tactic_change` events.
 * Retained solely for backwards compatibility with legacy callers.
 */
export function computeLiveBotVisualTactics(
  input: LiveBotTacticsInput
): LiveBotTacticsDecision {
  return {
    formation: input.baseFormation,
    posture: input.basePosture,
    model: input.baseModel,
    tacticalNote: null,
  };
}
