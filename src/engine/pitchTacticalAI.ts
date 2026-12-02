import {
  FormationName,
  GameModel,
  LivePosture,
  Position,
  PositionGroup,
} from '../types/domain';

export type TacticalRole =
  | 'gk'
  | 'cb'
  | 'fullback'
  | 'wingback'
  | 'dm'
  | 'cm'
  | 'am'
  | 'winger'
  | 'striker';

export type TacticalMoveState =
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
  | 'tackling';

export interface TacticalActorView {
  slotIdx: number;
  side: 'home' | 'away';
  position: Position;
  group: PositionGroup;
  naturalPosition: Position;
  naturalGroup: PositionGroup;
  isGk: boolean;
  isSentOff: boolean;
  isActivePrimary: boolean;
  isActiveSecondary: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  ritmo: number;
  passe: number;
  drible: number;
  finalizacao: number;
  defesa: number;
  fisico: number;
  goleiro: number;
  overall: number;
  stamina: number;
  slotCompatibility: number;
}

export interface TacticalCompetencies {
  paceScore: number; // 0..1 (sprint speed / depth runs)
  accelScore: number; // 0..1 (burst & change of direction)
  passVisionScore: number; // 0..1 (open passing angle & triangle positioning)
  dribbleTechScore: number; // 0..1 (carrying efficiency & close control)
  finishingPosScore: number; // 0..1 (box timing & Zone 14 threat)
  defReadingScore: number; // 0..1 (interception, anticipation, marking discipline)
  physicalEnduranceScore: number; // 0..1 (duel hold-up & stamina resilience)
  gkCommandScore: number; // 0..1 (sweeping & shot-stopping reach)
  overallComposure: number; // 0..1 (moderate global tactical poise)
}

export interface StrategyMovementProfile {
  lineShiftX: number;
  widthFactor: number;
  compactX: number;
  defLineCapX: number; // max offensive progression for own defensive line (0..100 own-to-opp)
  defLineFloorX: number; // min defensive depth relative to own goal
  pressIntensity: number; // 0..1
  fullbackAttackDrive: number; // 0..1.5
  counterOutletHold: number; // 0..1 (tendency for forwards to stay up on outlet)
  supportRadius: number;
}

export interface FormationLineMetrics {
  defLineX: number;
  midLineX: number;
  attLineX: number;
  teamLength: number;
  teamWidth: number;
  avgTeammateGap: number;
  minTeammateGap: number;
  supportOptionsNearBall: number;
}

function clampRange(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * clampRange(t, 0, 1);
}

function ownSideX(isHome: boolean, fromOwnGoal: number): number {
  return isHome ? fromOwnGoal : 100 - fromOwnGoal;
}

function normAttr(v: number): number {
  return clampRange((v - 40) / 59, 0, 1);
}

/**
 * Resolves the concrete tactical role of an actor from slot position & formation structure.
 */
export function resolveActorTacticalRole(
  position: Position,
  formation: FormationName,
  group: PositionGroup
): TacticalRole {
  if (position === 'GOL' || group === 'GOL') return 'gk';
  if (position === 'ZAG') return 'cb';
  if (position === 'LD' || position === 'LE') {
    if (formation === '3-5-2' || formation === '3-4-3' || formation === '5-3-2') {
      return 'wingback';
    }
    return 'fullback';
  }
  if (position === 'VOL') return 'dm';
  if (position === 'MEI') return 'am';
  if (position === 'PE' || position === 'PD') return 'winger';
  if (position === 'ATA') return 'striker';
  return group === 'DEF' ? 'cb' : group === 'ATA' ? 'striker' : 'cm';
}

/**
 * Derives specialized tactical competencies strictly anchored on specific player attributes (~80-86%),
 * with `overall` acting only as a modest global poise modifier (~14-18%) so high-OVR players do not
 * excel artificially in weak attributes.
 */
export function computeTacticalCompetencies(
  actor: Pick<
    TacticalActorView,
    | 'ritmo'
    | 'passe'
    | 'drible'
    | 'finalizacao'
    | 'defesa'
    | 'fisico'
    | 'goleiro'
    | 'overall'
    | 'stamina'
    | 'slotCompatibility'
  >
): TacticalCompetencies {
  const staminaFactor = clampRange(0.74 + (actor.stamina / 100) * 0.28, 0.72, 1.02);
  const fitFactor = clampRange(
    0.86 + ((actor.slotCompatibility - actor.overall) / 30) * 0.14,
    0.82,
    1.05
  );
  const ovrMod = normAttr(actor.overall) * 0.16;

  return {
    paceScore:
      clampRange(normAttr(actor.ritmo) * 0.86 + ovrMod * 0.85, 0.05, 1.0) *
      (0.84 + 0.16 * staminaFactor),
    accelScore:
      clampRange(
        normAttr(actor.ritmo) * 0.56 + normAttr(actor.fisico) * 0.28 + ovrMod * 0.9,
        0.05,
        1.0
      ) * staminaFactor,
    passVisionScore:
      clampRange(
        normAttr(actor.passe) * 0.72 + normAttr(actor.drible) * 0.12 + ovrMod,
        0.05,
        1.0
      ) * fitFactor,
    dribbleTechScore: clampRange(
      normAttr(actor.drible) * 0.70 + normAttr(actor.ritmo) * 0.16 + ovrMod * 0.88,
      0.05,
      1.0
    ),
    finishingPosScore: clampRange(
      normAttr(actor.finalizacao) * 0.72 + normAttr(actor.ritmo) * 0.14 + ovrMod * 0.88,
      0.05,
      1.0
    ),
    defReadingScore:
      clampRange(
        normAttr(actor.defesa) * 0.72 + normAttr(actor.fisico) * 0.14 + ovrMod * 0.88,
        0.05,
        1.0
      ) * fitFactor,
    physicalEnduranceScore:
      clampRange(normAttr(actor.fisico) * 0.78 + ovrMod * 0.8, 0.05, 1.0) *
      staminaFactor,
    gkCommandScore: clampRange(
      normAttr(actor.goleiro) * 0.82 + normAttr(actor.defesa) * 0.06 + ovrMod * 0.75,
      0.05,
      1.0
    ),
    overallComposure: clampRange(
      normAttr(actor.overall) * 0.75 +
        normAttr(actor.passe) * 0.15 +
        normAttr(actor.defesa) * 0.1,
      0.05,
      1.0
    ),
  };
}

/**
 * Computes collective line height, width, compactness, pressing intensity, and fullback/outlet
 * behavior for any live combination of `posture` + `model`.
 */
export function getStrategyMovementProfile(
  posture: LivePosture,
  model: GameModel,
  hasPossession: boolean,
  isCounterAttack: boolean,
  manDownDeficit = 0
): StrategyMovementProfile {
  let lineShiftX = 0;
  let widthFactor = 1.0;
  let compactX = 1.0;
  let defLineCapX = 52;
  let defLineFloorX = 14;
  let pressIntensity = 0.55;
  let fullbackAttackDrive = 0.9;
  let counterOutletHold = 0.35;
  let supportRadius = 15.5;

  switch (posture) {
    case 'Atacar':
      lineShiftX += 7.8;
      widthFactor *= 1.08;
      compactX *= 0.96;
      defLineCapX = 58;
      defLineFloorX = 22;
      pressIntensity = 0.72;
      fullbackAttackDrive = 1.28;
      counterOutletHold = 0.6;
      break;
    case 'Pressão':
      lineShiftX += 10.2;
      widthFactor *= 0.98;
      compactX *= 0.84;
      defLineCapX = hasPossession ? 63 : 59;
      defLineFloorX = 28;
      pressIntensity = 1.0;
      fullbackAttackDrive = 1.15;
      counterOutletHold = 0.45;
      break;
    case 'Defender':
      lineShiftX -= 8.4;
      widthFactor *= 0.84;
      compactX *= 0.76;
      defLineCapX = 40;
      defLineFloorX = 11;
      pressIntensity = 0.32;
      fullbackAttackDrive = 0.4;
      counterOutletHold = 0.86;
      break;
    default:
      lineShiftX += 0;
      defLineCapX = 51;
      defLineFloorX = 17;
      pressIntensity = 0.55;
      break;
  }

  switch (model) {
    case 'Posse de bola':
      lineShiftX += hasPossession ? 4.8 : 2.0;
      widthFactor *= hasPossession ? 1.14 : 0.9;
      compactX *= 0.86;
      defLineCapX += hasPossession ? 5 : 2;
      fullbackAttackDrive *= 1.08;
      supportRadius = 12.6;
      break;
    case 'Contra-ataque':
      lineShiftX += hasPossession ? (isCounterAttack ? 11.4 : 3.0) : -6.8;
      widthFactor *= hasPossession ? 1.05 : 0.82;
      compactX *= hasPossession ? 1.1 : 0.78;
      defLineCapX -= hasPossession ? 2 : 7;
      fullbackAttackDrive *= hasPossession ? 0.92 : 0.65;
      counterOutletHold = 1.0;
      break;
    case 'Jogada pelas pontas':
      lineShiftX += hasPossession ? 5.2 : -1.2;
      widthFactor *= hasPossession ? 1.24 : 0.92;
      compactX *= 0.96;
      fullbackAttackDrive *= 1.3;
      break;
    case 'Bola longa':
      lineShiftX += hasPossession ? 6.6 : -4.2;
      widthFactor *= 0.95;
      compactX *= 1.16;
      fullbackAttackDrive *= 0.78;
      counterOutletHold = 0.9;
      break;
    case 'Chute de fora':
      lineShiftX += hasPossession ? 4.0 : -0.8;
      widthFactor *= 0.94;
      compactX *= 0.9;
      supportRadius = 13.8;
      break;
    default:
      break;
  }

  if (manDownDeficit > 0) {
    lineShiftX -= manDownDeficit * 3.8;
    widthFactor *= 0.88;
    compactX *= 0.86;
    defLineCapX -= manDownDeficit * 4;
    fullbackAttackDrive *= 0.65;
  }

  return {
    lineShiftX,
    widthFactor: clampRange(widthFactor, 0.72, 1.34),
    compactX: clampRange(compactX, 0.68, 1.24),
    defLineCapX: clampRange(defLineCapX, 34, 68),
    defLineFloorX: clampRange(defLineFloorX, 9, 34),
    pressIntensity: clampRange(pressIntensity, 0.2, 1.0),
    fullbackAttackDrive: clampRange(fullbackAttackDrive, 0.3, 1.5),
    counterOutletHold: clampRange(counterOutletHold, 0.2, 1.0),
    supportRadius,
  };
}

/**
 * Computes opponent defensive back-line X coordinate in pitch space (excluding GK).
 */
export function estimateOpponentDefenseLineX(
  oppActors: readonly TacticalActorView[],
  attIsHome: boolean
): number {
  const defs = oppActors.filter(
    (a) => !a.isGk && !a.isSentOff && (a.group === 'DEF' || a.position === 'VOL')
  );
  const pool = defs.length > 0 ? defs : oppActors.filter((a) => !a.isGk && !a.isSentOff);
  if (pool.length === 0) return attIsHome ? 76 : 24;

  // Deepest non-GK line (last defender for offside/depth run reference)
  const sorted = [...pool].sort((a, b) => (attIsHome ? b.x - a.x : a.x - b.x));
  const slice = sorted.slice(0, Math.min(3, sorted.length));
  return slice.reduce((s, p) => s + p.x, 0) / slice.length;
}

/**
 * Selects at most ONE primary presser and ONE covering player so teammates maintain shape
 * instead of swarming the ball carrier.
 */
export function selectPressingAndCoverSlots(
  actors: readonly TacticalActorView[],
  formation: FormationName,
  strategy: StrategyMovementProfile,
  ballX: number,
  ballY: number,
  isHome: boolean
): { presserSlot: number; coverSlot: number } {
  const attackDir: 1 | -1 = isHome ? 1 : -1;
  const ballInOwnHalf = isHome ? ballX < 48 : ballX > 52;
  const ballNearOwnBox = isHome ? ballX < 28 : ballX > 72;

  let bestPressScore = Infinity;
  let presserSlot = -1;

  for (let i = 1; i < actors.length; i++) {
    const a = actors[i];
    if (a.isSentOff) continue;
    const comp = computeTacticalCompetencies(a);
    const role = resolveActorTacticalRole(a.position, formation, a.group);
    const dist = Math.hypot(a.x - ballX, a.y - ballY);

    let rolePenalty = 0;
    if (role === 'cb') {
      rolePenalty = ballNearOwnBox ? 1.5 : ballInOwnHalf ? 8.5 : 22.0;
    } else if (role === 'fullback' || role === 'wingback') {
      const ballOnSameFlank =
        (a.position === 'LE' && ballY < 45) || (a.position === 'LD' && ballY > 55);
      rolePenalty = ballOnSameFlank && ballInOwnHalf ? -2.0 : 5.5;
    } else if (role === 'dm' || role === 'cm') {
      rolePenalty = -2.2 - (1 - strategy.pressIntensity) * 2.0;
    } else if (role === 'striker' || role === 'winger' || role === 'am') {
      rolePenalty = strategy.pressIntensity > 0.7 ? -3.4 : ballInOwnHalf ? 8.0 : 0.5;
    }

    const staminaPenalty = a.stamina < 55 ? (55 - a.stamina) * 0.14 : 0;
    const score = dist + rolePenalty - comp.defReadingScore * 5.2 + staminaPenalty;
    if (score < bestPressScore) {
      bestPressScore = score;
      presserSlot = a.slotIdx;
    }
  }

  let bestCoverScore = Infinity;
  let coverSlot = -1;
  const coverTargetX = ballX - attackDir * 7.5;
  const coverTargetY = lerpNum(ballY, 50, 0.25);

  for (let i = 1; i < actors.length; i++) {
    const a = actors[i];
    if (a.isSentOff || a.slotIdx === presserSlot) continue;
    const comp = computeTacticalCompetencies(a);
    const role = resolveActorTacticalRole(a.position, formation, a.group);
    const distToCover = Math.hypot(a.x - coverTargetX, a.y - coverTargetY);
    const behindBall = isHome ? a.x <= ballX + 3 : a.x >= ballX - 3;

    let coverRoleBias = 0;
    if (role === 'dm' || role === 'cm') coverRoleBias = -3.8;
    else if (role === 'cb') coverRoleBias = ballNearOwnBox ? -2.2 : 3.5;
    else if (role === 'striker' || role === 'winger') coverRoleBias = 11.0;

    const score =
      distToCover +
      coverRoleBias +
      (behindBall ? -2.5 : 5.5) -
      comp.defReadingScore * 4.5;
    if (score < bestCoverScore) {
      bestCoverScore = score;
      coverSlot = a.slotIdx;
    }
  }

  return { presserSlot, coverSlot };
}

/**
 * Finds an open passing triangle point around the ball carrier that avoids opponent marking shadows
 * and nearby teammates. High `passVisionScore` tightens the search for clean angles.
 */
function computeOpenSupportPosition(
  baseTx: number,
  baseTy: number,
  ballX: number,
  ballY: number,
  attackDir: 1 | -1,
  radius: number,
  comp: TacticalCompetencies,
  oppActors: readonly TacticalActorView[],
  teammates: readonly TacticalActorView[],
  selfSlotIdx: number
): { x: number; y: number } {
  const dx = baseTx - ballX;
  const dy = baseTy - ballY;
  const baseAngle =
    Math.hypot(dx, dy) > 1.2 ? Math.atan2(dy, dx) : Math.atan2(50 - ballY, attackDir);
  const angleSpread = lerpNum(0.32, 0.72, comp.passVisionScore);
  const candidateAngles = [
    baseAngle,
    baseAngle + angleSpread,
    baseAngle - angleSpread,
    baseAngle + angleSpread * 1.6,
    baseAngle - angleSpread * 1.6,
  ];

  let bestScore = -Infinity;
  let bestPt = { x: baseTx, y: baseTy };

  for (const ang of candidateAngles) {
    const cx = clampRange(ballX + Math.cos(ang) * radius, 8, 92);
    const cy = clampRange(ballY + Math.sin(ang) * radius, 7, 93);

    let nearestOpp = 30;
    for (let o = 0; o < oppActors.length; o++) {
      const opp = oppActors[o];
      if (opp.isSentOff) continue;
      const d = Math.hypot(cx - opp.x, cy - opp.y);
      if (d < nearestOpp) nearestOpp = d;
    }

    let nearestMate = 30;
    for (let m = 1; m < teammates.length; m++) {
      const mate = teammates[m];
      if (mate.isSentOff || mate.slotIdx === selfSlotIdx) continue;
      const d = Math.hypot(cx - mate.targetX, cy - mate.targetY);
      if (d < nearestMate) nearestMate = d;
    }

    const progBonus = (cx - ballX) * attackDir * 0.25;
    const stayNearZone = -Math.hypot(cx - baseTx, cy - baseTy) * 0.22;
    const laneScore =
      Math.min(nearestOpp, 15) * (1.0 + comp.passVisionScore * 0.5) +
      Math.min(nearestMate, 14) * 0.65 +
      progBonus +
      stayNearZone;

    if (laneScore > bestScore) {
      bestScore = laneScore;
      bestPt = { x: cx, y: cy };
    }
  }

  return bestPt;
}

/**
 * Computes intelligent offensive role movement during possession (overlaps, underlaps, corridor spacing,
 * open pass triangles, midfield infiltrations, and attribute-scaled depth runs).
 */
export function computeOffensiveRoleMovement(params: {
  actor: TacticalActorView;
  teammates: readonly TacticalActorView[];
  oppActors: readonly TacticalActorView[];
  formation: FormationName;
  posture: LivePosture;
  model: GameModel;
  strategy: StrategyMovementProfile;
  isCounterAttack: boolean;
  isHome: boolean;
  ballX: number;
  ballY: number;
  baseTx: number;
  baseTy: number;
}): { tx: number; ty: number; state: TacticalMoveState } {
  const {
    actor,
    teammates,
    oppActors,
    formation,
    posture,
    model,
    strategy,
    isCounterAttack,
    isHome,
    ballX,
    ballY,
  } = params;
  const attackDir: 1 | -1 = isHome ? 1 : -1;
  const role = resolveActorTacticalRole(actor.position, formation, actor.group);
  const comp = computeTacticalCompetencies(actor);
  const oppDefLineX = estimateOpponentDefenseLineX(oppActors, isHome);

  let tx = params.baseTx;
  let ty = params.baseTy;
  let state: TacticalMoveState = 'jogging';

  const ballInOwnThird = isHome ? ballX < 38 : ballX > 62;
  const ballInFinalThird = isHome ? ballX > 64 : ballX < 36;

  if (role === 'cb') {
    if (ballInOwnThird && model === 'Posse de bola') {
      ty += actor.y < 48 ? -5.5 : actor.y > 52 ? 5.5 : 0;
      tx -= attackDir * 2.5;
    }
    // Rest-defense discipline: CBs never abandon defense beyond halfway/defLineCapX
    const maxCbX = isHome
      ? Math.min(54, strategy.defLineCapX)
      : Math.max(46, 100 - strategy.defLineCapX);
    tx = isHome ? Math.min(tx, maxCbX) : Math.max(tx, maxCbX);
    state = 'jogging';
    return { tx, ty, state };
  }

  if (role === 'fullback' || role === 'wingback') {
    const isLeft = actor.position === 'LE';
    const sameFlankBall = (isLeft && ballY < 46) || (!isLeft && ballY > 54);
    const sameFlankWinger = teammates.find(
      (m) =>
        !m.isSentOff &&
        m.slotIdx !== actor.slotIdx &&
        ((isLeft && (m.position === 'PE' || m.y < 34)) ||
          (!isLeft && (m.position === 'PD' || m.y > 66)))
    );

    if (posture === 'Defender') {
      tx -= attackDir * 3.5;
      ty = lerpNum(ty, 50, 0.22);
      state = 'jogging';
    } else if (sameFlankBall) {
      const wingerIsWide =
        sameFlankWinger &&
        (isLeft ? sameFlankWinger.y < 22 : sameFlankWinger.y > 78);
      const overlapGain =
        (6.5 + comp.paceScore * 6.5) * strategy.fullbackAttackDrive;

      if (wingerIsWide) {
        // Underlap into half-space when winger hugs the touchline
        tx += attackDir * (overlapGain * 0.78);
        ty = isLeft ? clampRange(ty + 11, 20, 34) : clampRange(ty - 11, 66, 80);
      } else {
        // Classic external overlap into wide corridor
        tx += attackDir * overlapGain;
        ty = isLeft ? Math.min(ty, 10.5) : Math.max(ty, 89.5);
      }
      state = overlapGain > 8.5 ? 'sprinting' : 'jogging';
    } else {
      // Weak-side fullback holds balanced rest defense
      tx -= attackDir * (role === 'wingback' ? 1.0 : 4.2);
      ty = lerpNum(ty, isLeft ? 28 : 72, 0.45);
      state = 'jogging';
    }
    return { tx, ty, state };
  }

  if (role === 'dm') {
    // Pivot sits between defense and ball horizontally, shifting into ball-side half-space for support
    const pivotDist = lerpNum(9.5, 13.0, 1 - comp.passVisionScore);
    const desiredX = ballX - attackDir * pivotDist;
    tx = lerpNum(tx, desiredX, 0.72);
    tx = isHome
      ? clampRange(tx, 22, Math.min(72, strategy.defLineCapX + 12))
      : clampRange(tx, Math.max(28, 100 - (strategy.defLineCapX + 12)), 78);
    ty = lerpNum(ty, clampRange(ballY, 24, 76), 0.68);
    const open = computeOpenSupportPosition(
      tx,
      ty,
      ballX,
      ballY,
      attackDir,
      pivotDist,
      comp,
      oppActors,
      teammates,
      actor.slotIdx
    );
    tx = lerpNum(tx, open.x, 0.6);
    ty = lerpNum(ty, open.y, 0.6);
    const gapToTarget = Math.hypot(tx - actor.x, ty - actor.y);
    state = gapToTarget > 14 ? 'sprinting' : 'jogging';
    return { tx, ty, state };
  }

  if (role === 'cm' || role === 'am') {
    const canInfiltrate =
      (role === 'am' || comp.finishingPosScore >= 0.55) &&
      ballInFinalThird &&
      (posture === 'Atacar' || posture === 'Pressão' || model === 'Chute de fora');

    if (canInfiltrate) {
      if (model === 'Chute de fora') {
        const zone14X = ownSideX(isHome, 73);
        tx = lerpNum(tx, zone14X, 0.6);
        ty = lerpNum(ty, 50 + (actor.slotIdx % 2 === 0 ? -9 : 9), 0.48);
        state = 'jogging';
      } else {
        // Late midfield box arrival / half-space infiltration
        const boxRunX = ownSideX(isHome, lerpNum(77, 86, comp.finishingPosScore));
        tx = lerpNum(tx, boxRunX, 0.55);
        ty = lerpNum(ty, ballY < 50 ? 58 : 42, 0.45);
        state = comp.paceScore > 0.58 ? 'sprinting' : 'jogging';
      }
    } else {
      // Offer open passing triangles around carrier
      const supportRad = strategy.supportRadius + (1 - comp.passVisionScore) * 3.5;
      const open = computeOpenSupportPosition(
        tx,
        ty,
        ballX,
        ballY,
        attackDir,
        supportRad,
        comp,
        oppActors,
        teammates,
        actor.slotIdx
      );
      const visionBlend = lerpNum(0.32, 0.72, comp.passVisionScore);
      tx = lerpNum(tx, open.x, visionBlend);
      ty = lerpNum(ty, open.y, visionBlend);
      state = 'jogging';
    }
    return { tx, ty, state };
  }

  if (role === 'winger') {
    const isLeft = actor.position === 'PE';
    const ballOnOppositeSide = (isLeft && ballY > 56) || (!isLeft && ballY < 44);
    const sameFlankFbAdvanced = teammates.some(
      (m) =>
        !m.isSentOff &&
        ((isLeft && m.position === 'LE') || (!isLeft && m.position === 'LD')) &&
        (isHome ? m.targetX > ballX - 4 : m.targetX < ballX + 4) &&
        (isLeft ? m.targetY < 16 : m.targetY > 84)
    );

    if (ballInFinalThird && ballOnOppositeSide) {
      // Weak-side diagonal run toward back post / inside channel
      const depthBoost = comp.paceScore * 5.5 + comp.finishingPosScore * 2.5;
      tx = isHome
        ? clampRange(oppDefLineX + depthBoost * 0.45, 74, 92)
        : clampRange(oppDefLineX - depthBoost * 0.45, 8, 26);
      ty = isLeft ? 34 : 66;
      state = 'sprinting';
    } else if (sameFlankFbAdvanced) {
      // Tuck inside into an open half-space pocket away from carrier to combine with overlapping fullback
      const pocketX = clampRange(ballX + attackDir * (8 + comp.dribbleTechScore * 4), 10, 90);
      tx = lerpNum(tx, pocketX, 0.62);
      ty = isLeft
        ? clampRange(Math.max(ty + 14, ballY + 11), 25, 39)
        : clampRange(Math.min(ty - 14, ballY - 11), 61, 75);
      state = 'jogging';
    } else if (model === 'Jogada pelas pontas' || posture === 'Atacar') {
      // Stretch corridor wide and push depth
      ty = isLeft ? 9.5 : 90.5;
      tx += attackDir * (4.5 + comp.paceScore * 4.5);
      state = comp.paceScore > 0.65 && !ballInOwnThird ? 'sprinting' : 'jogging';
    } else {
      ty = isLeft ? clampRange(ty, 9, 24) : clampRange(ty, 76, 91);
      state = 'jogging';
    }
    return { tx, ty, state };
  }

  if (role === 'striker') {
    if (actor.naturalPosition === 'VOL' || actor.naturalGroup === 'DEF') {
      tx -= attackDir * 7.5;
      return { tx, ty, state: 'jogging' };
    }

    const wantsDepthRun =
      comp.paceScore >= 0.56 ||
      isCounterAttack ||
      model === 'Contra-ataque' ||
      model === 'Bola longa' ||
      posture === 'Atacar';

    if (wantsDepthRun) {
      const offsideShoulder = oppDefLineX + attackDir * (1.2 + comp.paceScore * 4.2);
      const candidateX = Math.max(
        isHome ? offsideShoulder : 100 - offsideShoulder,
        isHome ? tx : 100 - tx
      );
      tx = isHome
        ? clampRange(candidateX, 55, 93.5)
        : clampRange(100 - candidateX, 6.5, 45);
      // Split CB channels laterally rather than standing dead-center behind a marker
      const channelOffset = actor.slotIdx % 2 === 0 ? -9 : 9;
      if (ballInFinalThird) {
        ty = lerpNum(ty, 50 + (ballY > 50 ? -9 : 9), 0.45);
      } else {
        ty = lerpNum(ty, clampRange(50 + channelOffset, 28, 72), 0.35);
      }
      state = comp.paceScore > 0.5 ? 'sprinting' : 'jogging';
    } else {
      // Physical pivot shows into passing lane 6-8 units ahead of ball
      const pivotX = clampRange(ballX + attackDir * (9 + comp.physicalEnduranceScore * 3), 12, 88);
      tx = lerpNum(tx, pivotX, 0.5);
      ty = lerpNum(ty, clampRange(ballY + (actor.slotIdx % 2 === 0 ? -6 : 6), 30, 70), 0.35);
      state = 'jogging';
    }
  }

  return { tx, ty, state };
}

/**
 * Computes disciplined defensive role movement (1 presser + 1 cover + box protection,
 * anticipation from `defReadingScore`, fullback recovery, and forward outlet discipline).
 */
export function computeDefensiveRoleMovement(params: {
  actor: TacticalActorView;
  oppActors: readonly TacticalActorView[];
  formation: FormationName;
  posture: LivePosture;
  model: GameModel;
  strategy: StrategyMovementProfile;
  teamPhase: string;
  isHome: boolean;
  ballX: number;
  ballY: number;
  ballVx: number;
  ballVy: number;
  presserSlot: number;
  coverSlot: number;
  isPressStealExec: boolean;
  baseTx: number;
  baseTy: number;
}): { tx: number; ty: number; state: TacticalMoveState } {
  const {
    actor,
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
    isPressStealExec,
  } = params;
  const attackDir: 1 | -1 = isHome ? 1 : -1;
  const ownGoalX = isHome ? 2.5 : 97.5;
  const role = resolveActorTacticalRole(actor.position, formation, actor.group);
  const comp = computeTacticalCompetencies(actor);

  let tx = params.baseTx;
  let ty = params.baseTy;
  let state: TacticalMoveState = 'marking';

  // Anticipated ball coordinates scaled strictly by defensive reading & anticipation
  const antX = clampRange(ballX + ballVx * 0.22 * comp.defReadingScore, 4, 96);
  const antY = clampRange(ballY + ballVy * 0.22 * comp.defReadingScore, 5, 95);

  // 1. Designated Presser & Cover Player (Never swarm!)
  if (actor.slotIdx === presserSlot) {
    const stepDistance = lerpNum(3.8, 2.2, strategy.pressIntensity);
    tx = clampRange(antX - attackDir * stepDistance, 6, 94);
    ty = clampRange(lerpNum(antY, 50, 0.08), 6, 94);
    state = isPressStealExec ? 'tackling' : 'pressing';
    return { tx, ty, state };
  }

  if (actor.slotIdx === coverSlot) {
    const coverDepth = lerpNum(0.24, 0.34, 1 - strategy.pressIntensity);
    tx = lerpNum(antX, ownGoalX, coverDepth);
    ty = lerpNum(antY, 50, 0.28);
    state = comp.defReadingScore > 0.65 ? 'marking' : 'tracking_back';
    return { tx, ty, state };
  }

  // 2. Central Defenders protect the box & track dangerous strikers on goal-side
  if (role === 'cb') {
    const maxLineX = isHome
      ? Math.min(strategy.defLineCapX, Math.max(20, antX - 8))
      : Math.max(100 - strategy.defLineCapX, Math.min(80, antX + 8));
    tx = isHome ? Math.min(tx, maxLineX) : Math.max(tx, maxLineX);

    // Track nearest dangerous opposing attacker in defensive half weighted by reading attribute
    let nearestThreat: TacticalActorView | null = null;
    let bestThreatDist = 26;
    for (let o = 1; o < oppActors.length; o++) {
      const opp = oppActors[o];
      if (opp.isSentOff) continue;
      const inDangerSide = isHome ? opp.x < 52 : opp.x > 48;
      if (!inDangerSide) continue;
      const d = Math.hypot(opp.x - tx, opp.y - ty);
      if (d < bestThreatDist) {
        bestThreatDist = d;
        nearestThreat = opp;
      }
    }

    if (nearestThreat && comp.defReadingScore > 0.4) {
      const goalSideX = nearestThreat.x - attackDir * 2.8;
      tx = lerpNum(tx, goalSideX, 0.35 * comp.defReadingScore);
      ty = lerpNum(ty, nearestThreat.y, 0.38 * comp.defReadingScore);
    }
    ty = clampRange(lerpNum(ty, 50 + (antY - 50) * 0.42, 0.34), 24, 76);
    state = teamPhase === 'transition_defense' ? 'tracking_back' : 'marking';
    return { tx, ty, state };
  }

  // 3. Fullbacks / Wingbacks recover, guard flank or tuck in to protect far post
  if (role === 'fullback' || role === 'wingback') {
    const isLeft = actor.position === 'LE';
    const ballOnOwnFlank = (isLeft && antY < 45) || (!isLeft && antY > 55);
    const recoverLine = isHome
      ? Math.min(strategy.defLineCapX + 2, Math.max(16, antX - 6))
      : Math.max(100 - (strategy.defLineCapX + 2), Math.min(84, antX + 6));
    tx = isHome ? Math.min(tx, recoverLine) : Math.max(tx, recoverLine);

    if (ballOnOwnFlank) {
      ty = isLeft ? clampRange(antY - 2, 10, 32) : clampRange(antY + 2, 68, 90);
      state = teamPhase === 'transition_defense' ? 'tracking_back' : 'marking';
    } else {
      // Weak-side fullback tucks inside to form compact back-4 / guard far post
      ty = isLeft ? clampRange(lerpNum(ty, 30, 0.55), 22, 38) : clampRange(lerpNum(ty, 70, 0.55), 62, 78);
      state = 'tracking_back';
    }
    return { tx, ty, state };
  }

  // 4. Holding Midfielder (VOL) screens Zone 14 & cuts central passing lanes
  if (role === 'dm') {
    const screenX = lerpNum(ownGoalX + attackDir * strategy.defLineFloorX, antX, 0.52);
    tx = lerpNum(tx, screenX, 0.48);
    ty = lerpNum(ty, clampRange(50 + (antY - 50) * 0.48, 32, 68), 0.45);
    state = comp.defReadingScore > 0.62 ? 'marking' : 'tracking_back';
    return { tx, ty, state };
  }

  // 5. Central & Attacking Midfielders maintain compact midfield block
  if (role === 'cm' || role === 'am') {
    if (teamPhase === 'high_press' || posture === 'Pressão') {
      const oppRef =
        oppActors[Math.min(oppActors.length - 1, Math.max(1, 10 - actor.slotIdx))];
      if (oppRef && !oppRef.isSentOff) {
        tx = lerpNum(tx, oppRef.x - attackDir * 2.8, 0.45);
        ty = lerpNum(ty, oppRef.y, 0.42);
      }
      state = 'pressing';
    } else {
      tx = lerpNum(tx, antX - attackDir * 8, 0.25);
      ty = lerpNum(ty, 50 + (antY - 50) * 0.42, 0.36);
      state = teamPhase === 'transition_defense' ? 'tracking_back' : 'marking';
    }
    return { tx, ty, state };
  }

  // 6. Wingers shut down wide progression without collapsing into CB slots
  if (role === 'winger') {
    const isLeft = actor.position === 'PE';
    const minDropX = ownSideX(isHome, posture === 'Defender' ? 28 : 35);
    tx = isHome ? Math.max(tx, minDropX) : Math.min(tx, minDropX);
    const flankRefY = isLeft ? clampRange(18 + (antY - 50) * 0.25, 11, 34) : clampRange(82 + (antY - 50) * 0.25, 66, 89);
    ty = lerpNum(ty, flankRefY, 0.45);
    state = posture === 'Pressão' ? 'pressing' : 'marking';
    return { tx, ty, state };
  }

  // 7. Strikers preserve transition outlet & never track needlessly to own box
  if (role === 'striker') {
    if (posture === 'Pressão' || teamPhase === 'high_press') {
      const oppCb =
        oppActors.find((o) => !o.isSentOff && o.position === 'ZAG') ??
        oppActors[Math.min(oppActors.length - 1, 2)];
      if (oppCb && !oppCb.isSentOff) {
        tx = lerpNum(tx, oppCb.x - attackDir * 3.0, 0.5);
        ty = lerpNum(ty, oppCb.y, 0.44);
      }
      state = 'pressing';
    } else {
      // Hold counter-attack outlet line around halfway / upper mid-third
      const floorFromOwnGoal =
        model === 'Contra-ataque' || model === 'Bola longa'
          ? 44
          : posture === 'Defender'
            ? 36
            : 40;
      const minOutletX = ownSideX(isHome, floorFromOwnGoal);
      tx = isHome ? Math.max(tx, minOutletX) : Math.min(tx, minOutletX);
      ty = lerpNum(ty, 50 + (antY - 50) * 0.24, 0.25);
      state = 'idle';
    }
  }

  return { tx, ty, state };
}

/**
 * Enforces structural coherence across the active formation:
 * - Synchronizes CB line & fullback rest alignment
 * - Preserves sector ordering (DEF behind MEI, MEI behind ATA)
 * - Prevents anti-role abandonment & resolves off-ball teammate clustering
 */
export function enforceFormationStructureAndSpacing(
  actors: TacticalActorView[],
  strategy: StrategyMovementProfile,
  isHome: boolean,
  hasPossession: boolean
): void {
  const cbs = actors.filter(
    (a) => !a.isGk && !a.isSentOff && a.position === 'ZAG' && !a.isActivePrimary
  );
  if (cbs.length >= 2) {
    const avgCbX = cbs.reduce((s, c) => s + c.targetX, 0) / cbs.length;
    for (const cb of cbs) {
      const synced = lerpNum(cb.targetX, avgCbX, 0.76);
      cb.targetX = isHome
        ? clampRange(synced, 6.5, hasPossession ? 62 : strategy.defLineCapX)
        : clampRange(synced, hasPossession ? 38 : 100 - strategy.defLineCapX, 93.5);
    }
  }

  // Enforce sector progression order (DEF -> MEI -> ATA) when players are not locked on an active ball event
  const defPeers = actors.filter(
    (a) => !a.isGk && !a.isSentOff && a.group === 'DEF' && !a.isActivePrimary && !a.isActiveSecondary
  );
  const midPeers = actors.filter(
    (a) => !a.isGk && !a.isSentOff && a.group === 'MEI' && !a.isActivePrimary && !a.isActiveSecondary
  );
  const attPeers = actors.filter(
    (a) => !a.isGk && !a.isSentOff && a.group === 'ATA' && !a.isActivePrimary && !a.isActiveSecondary
  );

  if (defPeers.length > 0 && midPeers.length > 0) {
    const defRefX = defPeers.reduce((s, p) => s + p.targetX, 0) / defPeers.length;
    for (const m of midPeers) {
      if (isHome && m.targetX < defRefX + 4.5) {
        m.targetX = clampRange(defRefX + 4.5, 6, 94);
      } else if (!isHome && m.targetX > defRefX - 4.5) {
        m.targetX = clampRange(defRefX - 4.5, 6, 94);
      }
    }
  }

  if (midPeers.length > 0 && attPeers.length > 0) {
    const midRefX = midPeers.reduce((s, p) => s + p.targetX, 0) / midPeers.length;
    for (const f of attPeers) {
      if (isHome && f.targetX < midRefX + 4.5) {
        f.targetX = clampRange(midRefX + 4.5, 6, 94);
      } else if (!isHome && f.targetX > midRefX - 4.5) {
        f.targetX = clampRange(midRefX - 4.5, 6, 94);
      }
    }
  }

  // Two passes of spatial separation so teammates keep passing lanes & avoid crowding
  const minFormationGap = 6.2;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < actors.length; i++) {
      const a = actors[i];
      if (a.isSentOff || a.isActivePrimary || a.isActiveSecondary) continue;
      for (let j = 1; j < actors.length; j++) {
        if (i === j) continue;
        const b = actors[j];
        if (b.isSentOff) continue;
        const dx = a.targetX - b.targetX;
        const dy = a.targetY - b.targetY;
        const d = Math.hypot(dx, dy);
        if (d < minFormationGap) {
          const nx = d > 0.001 ? dx / d : i % 2 === 0 ? 0.6 : -0.6;
          const ny = d > 0.001 ? dy / d : i < j ? -0.8 : 0.8;
          const push = (minFormationGap - d) * 0.48;
          a.targetX = clampRange(a.targetX + nx * push, 5.5, 94.5);
          a.targetY = clampRange(a.targetY + ny * push, 4.5, 95.5);
        }
      }
    }
  }
}

/**
 * Diagnostic summary of formation lines, width, length, spacing, and open support options near the ball.
 */
export function computeFormationLineMetrics(
  actors: readonly TacticalActorView[],
  isHome: boolean,
  ballX: number,
  ballY: number
): FormationLineMetrics {
  const active = actors.filter((a) => !a.isGk && !a.isSentOff);
  const toOwnProgress = (x: number) => (isHome ? x : 100 - x);

  const defs = active.filter((a) => a.group === 'DEF');
  const mids = active.filter((a) => a.group === 'MEI');
  const atts = active.filter((a) => a.group === 'ATA');

  const avgX = (arr: readonly TacticalActorView[], fallback: number) =>
    arr.length > 0
      ? arr.reduce((s, p) => s + toOwnProgress(p.x), 0) / arr.length
      : fallback;

  const defLineX = avgX(defs, 24);
  const midLineX = avgX(mids, 48);
  const attLineX = avgX(atts, 72);

  let minX = 100;
  let maxX = 0;
  let minY = 100;
  let maxY = 0;
  for (const a of active) {
    const px = toOwnProgress(a.x);
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (a.y < minY) minY = a.y;
    if (a.y > maxY) maxY = a.y;
  }

  let pairCount = 0;
  let gapSum = 0;
  let minGap = Infinity;
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const d = Math.hypot(active[i].x - active[j].x, active[i].y - active[j].y);
      gapSum += d;
      pairCount += 1;
      if (d < minGap) minGap = d;
    }
  }

  const supportOptionsNearBall = active.filter((a) => {
    const d = Math.hypot(a.x - ballX, a.y - ballY);
    return d >= 6 && d <= 24;
  }).length;

  return {
    defLineX,
    midLineX,
    attLineX,
    teamLength: active.length > 0 ? maxX - minX : 0,
    teamWidth: active.length > 0 ? maxY - minY : 0,
    avgTeammateGap: pairCount > 0 ? gapSum / pairCount : 0,
    minTeammateGap: minGap === Infinity ? 0 : minGap,
    supportOptionsNearBall,
  };
}
