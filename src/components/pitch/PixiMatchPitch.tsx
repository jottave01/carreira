import React, { useEffect, useRef } from 'react';
import {
  Club,
  FormationName,
  GameModel,
  KitPattern,
  LivePosture,
  MatchEvent,
  Player,
} from '../../types/domain';
import {
  PitchActorState,
  PitchBallState,
  PitchSimulationState,
  clamp,
  createInitialPitchState,
  getBroadcastPhaseLabel,
  hashSeed,
  stepPitchSimulation,
} from '../../engine/matchPitchEngine';

export interface PixiMatchPitchProps {
  homeClub: Club;
  awayClub: Club;
  homeFormation: FormationName;
  awayFormation: FormationName;
  homePosture: LivePosture;
  awayPosture: LivePosture;
  homeModel?: GameModel;
  awayModel?: GameModel;
  homePlayers: Player[];
  awayPlayers: Player[];
  activeEvent: MatchEvent | null;
  nextEvent?: MatchEvent | null;
  eventProgress: number; // 0..1
  visibleEvents?: MatchEvent[];
  isReplay?: boolean;
  isFinished?: boolean;
  animationMode?: 'full' | 'reduced' | 'off';
  highlightedPlayerId?: string | null;
  cameraMode?: 'fm_full' | 'broadcast';
}

// Unified Top-Down Pitch-to-Canvas Geometry (FM Classic full-pitch framing)
interface PitchViewport {
  width: number;
  height: number;
  padX: number;
  padY: number;
  fieldW: number;
  fieldH: number;
}

function getViewport(width: number, height: number): PitchViewport {
  const padX = width * 0.044;
  const padY = height * 0.062;
  return {
    width,
    height,
    padX,
    padY,
    fieldW: width - padX * 2,
    fieldH: height - padY * 2,
  };
}

function toPx(x: number, y: number, vp: PitchViewport): { px: number; py: number } {
  return {
    px: vp.padX + (x / 100) * vp.fieldW,
    py: vp.padY + (y / 100) * vp.fieldH,
  };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function colorLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function colorDistance(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function pickAwayKitColors(home: Club, away: Club): {
  primary: string;
  secondary: string;
  tertiary?: string;
  pattern: KitPattern;
} {
  if (colorDistance(home.corPrimaria, away.corPrimaria) >= 92) {
    return {
      primary: away.corPrimaria,
      secondary: away.corSecundaria,
      tertiary: away.corTerciaria,
      pattern: away.padraoUniforme,
    };
  }
  if (colorDistance(home.corPrimaria, away.corSecundaria) >= 92) {
    return {
      primary: away.corSecundaria,
      secondary: away.corPrimaria,
      tertiary: away.corTerciaria,
      pattern: 'solid',
    };
  }
  const homeIsLight = colorLuminance(home.corPrimaria) > 0.62;
  return {
    primary: homeIsLight ? '#182438' : '#F4F7FA',
    secondary: away.corPrimaria,
    pattern: 'solid',
  };
}

function pickGkKitColor(homePrimary: string, awayPrimary: string, isHomeGk: boolean): string {
  const candidates = isHomeGk
    ? ['#FACC15', '#38BDF8', '#FB923C', '#A3E635']
    : ['#38BDF8', '#F472B6', '#A3E635', '#FACC15'];
  for (const c of candidates) {
    if (colorDistance(c, homePrimary) > 105 && colorDistance(c, awayPrimary) > 105) {
      return c;
    }
  }
  return isHomeGk ? '#FACC15' : '#38BDF8';
}

// ============================================================================
// Offscreen Classic Football Manager Top-Down Turf Layer (Cached @ 60fps)
// ============================================================================

function buildStaticPitchLayer(
  width: number,
  height: number,
  dpr: number,
  homeClub: Club,
  awayClub: Club
): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(width * dpr));
  off.height = Math.max(1, Math.round(height * dpr));
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  ctx.save();
  ctx.scale(dpr, dpr);

  const vp = getViewport(width, height);

  // 1. Clean Classic FM Dark-Green Perimeter Apron
  ctx.fillStyle = '#144724';
  ctx.fillRect(0, 0, width, height);

  // Subtle dark outer trim around apron edge
  const edgeGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    vp.fieldW * 0.25,
    width * 0.5,
    height * 0.5,
    width * 0.72
  );
  edgeGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  edgeGrad.addColorStop(1, 'rgba(4, 18, 9, 0.45)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Classic Alternating Mown Turf Stripes (16 crisp vertical bands)
  ctx.save();
  ctx.beginPath();
  ctx.rect(vp.padX - 4, vp.padY - 4, vp.fieldW + 8, vp.fieldH + 8);
  ctx.clip();

  const stripeCount = 16;
  const stripeW = (vp.fieldW + 8) / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    const isLight = i % 2 === 0;
    ctx.fillStyle = isLight ? '#2b8a44' : '#237839';
    ctx.fillRect(vp.padX - 4 + i * stripeW, vp.padY - 4, stripeW + 0.6, vp.fieldH + 8);
  }

  // Subtle natural turf grain texture (clean, non-noisy)
  const grainCount = Math.min(2000, Math.round((vp.fieldW * vp.fieldH) / 180));
  let seed = hashSeed(`${homeClub.id}_fm_turf`);
  for (let g = 0; g < grainCount; g++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const gx = vp.padX + ((seed & 0xffff) / 65535) * vp.fieldW;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const gy = vp.padY + ((seed & 0xffff) / 65535) * vp.fieldH;
    const bright = (seed & 1) === 0;
    ctx.fillStyle = bright ? 'rgba(205, 250, 212, 0.038)' : 'rgba(8, 36, 16, 0.048)';
    ctx.fillRect(gx, gy, 1.3, 1.3);
  }

  // Very subtle grass wear in 6-yard goal mouths
  for (const cx of [vp.padX + vp.fieldW * 0.032, vp.padX + vp.fieldW * 0.968]) {
    const wear = ctx.createRadialGradient(
      cx,
      vp.padY + vp.fieldH * 0.5,
      2,
      cx,
      vp.padY + vp.fieldH * 0.5,
      vp.fieldW * 0.065
    );
    wear.addColorStop(0, 'rgba(155, 144, 86, 0.11)');
    wear.addColorStop(1, 'rgba(155, 144, 86, 0)');
    ctx.fillStyle = wear;
    ctx.fillRect(cx - vp.fieldW * 0.07, vp.padY + vp.fieldH * 0.35, vp.fieldW * 0.14, vp.fieldH * 0.3);
  }
  ctx.restore();

  // 3. Minimal Technical Area Markings & Subtle Bench Bars (Bottom Touchline)
  const techY = vp.padY + vp.fieldH + 3;
  const techH = Math.max(5, vp.padY * 0.42);
  const techW = vp.fieldW * 0.11;
  const homeTechX = vp.padX + vp.fieldW * 0.33;
  const awayTechX = vp.padX + vp.fieldW * 0.56;

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.lineWidth = 1;
  ctx.strokeRect(homeTechX, techY, techW, techH);
  ctx.strokeRect(awayTechX, techY, techW, techH);

  ctx.fillStyle = homeClub.corPrimaria;
  ctx.fillRect(homeTechX + 2, techY + techH + 2, techW - 4, 2.5);
  ctx.fillStyle = awayClub.corPrimaria;
  ctx.fillRect(awayTechX + 2, techY + techH + 2, techW - 4, 2.5);

  // 4. Crisp Official FIFA White Pitch Markings
  ctx.save();
  ctx.strokeStyle = 'rgba(248, 253, 249, 0.92)';
  ctx.fillStyle = 'rgba(248, 253, 249, 0.94)';
  ctx.lineWidth = Math.max(1.4, width * 0.0018);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Outer pitch boundary
  ctx.strokeRect(vp.padX, vp.padY, vp.fieldW, vp.fieldH);

  // Halfway line
  const midX = vp.padX + vp.fieldW * 0.5;
  const midY = vp.padY + vp.fieldH * 0.5;
  ctx.beginPath();
  ctx.moveTo(midX, vp.padY);
  ctx.lineTo(midX, vp.padY + vp.fieldH);
  ctx.stroke();

  // Center circle (9.15m / 105m = 8.7%)
  const centerR = vp.fieldW * 0.087;
  ctx.beginPath();
  ctx.arc(midX, midY, centerR, 0, Math.PI * 2);
  ctx.stroke();

  // Center spot
  ctx.beginPath();
  ctx.arc(midX, midY, Math.max(2.3, width * 0.0028), 0, Math.PI * 2);
  ctx.fill();

  // 18-yard penalty areas
  const penW = vp.fieldW * 0.157;
  const penH = vp.fieldH * 0.593;
  const penY = vp.padY + (vp.fieldH - penH) * 0.5;
  ctx.strokeRect(vp.padX, penY, penW, penH);
  ctx.strokeRect(vp.padX + vp.fieldW - penW, penY, penW, penH);

  // 6-yard goal areas
  const sixW = vp.fieldW * 0.0524;
  const sixH = vp.fieldH * 0.269;
  const sixY = vp.padY + (vp.fieldH - sixH) * 0.5;
  ctx.strokeRect(vp.padX, sixY, sixW, sixH);
  ctx.strokeRect(vp.padX + vp.fieldW - sixW, sixY, sixW, sixH);

  // Penalty spots
  const penSpotOff = vp.fieldW * 0.105;
  ctx.beginPath();
  ctx.arc(vp.padX + penSpotOff, midY, Math.max(2.1, width * 0.0024), 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(vp.padX + vp.fieldW - penSpotOff, midY, Math.max(2.1, width * 0.0024), 0, Math.PI * 2);
  ctx.fill();

  // Penalty arcs
  const arcAngle = Math.acos((penW - penSpotOff) / centerR);
  ctx.beginPath();
  ctx.arc(vp.padX + penSpotOff, midY, centerR, -arcAngle, arcAngle);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(vp.padX + vp.fieldW - penSpotOff, midY, centerR, Math.PI - arcAngle, Math.PI + arcAngle);
  ctx.stroke();

  // Corner quadrants
  const cornerR = Math.max(5.5, vp.fieldW * 0.012);
  ctx.beginPath();
  ctx.arc(vp.padX, vp.padY, cornerR, 0, Math.PI * 0.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(vp.padX + vp.fieldW, vp.padY, cornerR, Math.PI * 0.5, Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(vp.padX + vp.fieldW, vp.padY + vp.fieldH, cornerR, Math.PI, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(vp.padX, vp.padY + vp.fieldH, cornerR, Math.PI * 1.5, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
  return off;
}

// ============================================================================
// Dynamic Pitch Elements (Goals, Corner Flags, Tactical Cues)
// ============================================================================

function drawGoalWithNet(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  side: 'left' | 'right',
  rippleIntensity: number,
  impactYNorm: number,
  elapsed: number
) {
  const goalH = vp.fieldH * 0.156;
  const goalY = vp.padY + (vp.fieldH - goalH) * 0.5;
  const depth = Math.max(12, vp.padX * 0.56);
  const lineX = side === 'left' ? vp.padX : vp.padX + vp.fieldW;
  const backX = side === 'left' ? lineX - depth : lineX + depth;
  const impactPx = vp.padY + (impactYNorm / 100) * vp.fieldH;

  ctx.save();

  ctx.fillStyle = 'rgba(5, 18, 10, 0.52)';
  ctx.fillRect(Math.min(lineX, backX), goalY, depth, goalH);

  ctx.strokeStyle = 'rgba(242, 248, 244, 0.45)';
  ctx.lineWidth = 0.75;
  const cols = 4;
  const rows = 9;

  for (let c = 1; c <= cols; c++) {
    const frac = c / cols;
    const baseX = lineX + (backX - lineX) * frac;
    ctx.beginPath();
    for (let s = 0; s <= 12; s++) {
      const py = goalY + (s / 12) * goalH;
      const distImpact = Math.abs(py - impactPx);
      const wave =
        rippleIntensity > 0.01
          ? Math.sin(elapsed * 28 - distImpact * 0.09) *
            Math.exp(-distImpact * 0.028) *
            rippleIntensity *
            frac *
            6.2 *
            (side === 'left' ? -1 : 1)
          : 0;
      const px = baseX + wave;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  for (let r = 0; r <= rows; r++) {
    const py = goalY + (r / rows) * goalH;
    const distImpact = Math.abs(py - impactPx);
    const wave =
      rippleIntensity > 0.01
        ? Math.sin(elapsed * 28 - distImpact * 0.09) *
          Math.exp(-distImpact * 0.028) *
          rippleIntensity *
          5.2 *
          (side === 'left' ? -1 : 1)
        : 0;
    ctx.beginPath();
    ctx.moveTo(lineX, py);
    ctx.quadraticCurveTo((lineX + backX) * 0.5 + wave * 0.6, py, backX + wave, py);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(235, 243, 239, 0.85)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(lineX, goalY);
  ctx.lineTo(backX, goalY + 1);
  ctx.lineTo(backX, goalY + goalH - 1);
  ctx.lineTo(lineX, goalY + goalH);
  ctx.stroke();

  const postR = Math.max(2.4, vp.width * 0.0028);
  for (const py of [goalY, goalY + goalH]) {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(lineX, py, postR, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawCornerFlags(ctx: CanvasRenderingContext2D, vp: PitchViewport, elapsed: number, accent: string) {
  const corners = [
    { x: vp.padX, y: vp.padY, dirX: -1, dirY: -1 },
    { x: vp.padX + vp.fieldW, y: vp.padY, dirX: 1, dirY: -1 },
    { x: vp.padX + vp.fieldW, y: vp.padY + vp.fieldH, dirX: 1, dirY: 1 },
    { x: vp.padX, y: vp.padY + vp.fieldH, dirX: -1, dirY: 1 },
  ];

  ctx.save();
  for (let i = 0; i < corners.length; i++) {
    const c = corners[i];
    const flutter = Math.sin(elapsed * 4.2 + i * 1.4) * 1.8;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(c.x + c.dirX * 7, c.y + c.dirY * 2 + flutter);
    ctx.lineTo(c.x + c.dirX * 2, c.y + c.dirY * 6);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(c.x, c.y, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPassCue(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  passCue: NonNullable<PitchSimulationState['passCue']>,
  accentColor: string
) {
  const from = toPx(passCue.fromX, passCue.fromY, vp);
  const to = toPx(passCue.toX, passCue.toY, vp);

  ctx.save();
  ctx.globalAlpha = clamp(passCue.alpha, 0, 0.48);

  const grad = ctx.createLinearGradient(from.px, from.py, to.px, to.py);
  grad.addColorStop(0, 'rgba(255,255,255,0.04)');
  grad.addColorStop(0.5, passCue.isShot ? 'rgba(250, 204, 21, 0.45)' : 'rgba(255,255,255,0.34)');
  grad.addColorStop(1, passCue.isShot ? 'rgba(248, 113, 113, 0.72)' : accentColor);

  ctx.strokeStyle = grad;
  ctx.lineWidth = passCue.isShot ? 2.1 : 1.5;
  if (passCue.isAerial) ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(from.px, from.py);
  ctx.lineTo(to.px, to.py);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = passCue.isShot ? 'rgba(250, 204, 21, 0.7)' : 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(to.px, to.py, passCue.isShot ? 5.5 : 7, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

// ============================================================================
// Classic Football Manager Circular Top-Down Player Disc + Identification
// ============================================================================

function drawCircularKitFill(
  ctx: CanvasRenderingContext2D,
  r: number,
  primary: string,
  secondary: string,
  tertiary: string | undefined,
  pattern: KitPattern
) {
  ctx.fillStyle = primary;
  ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);

  if (pattern === 'vertical') {
    ctx.fillStyle = secondary;
    ctx.fillRect(-r * 0.82, -r * 1.2, r * 0.38, r * 2.4);
    ctx.fillRect(r * 0.44, -r * 1.2, r * 0.38, r * 2.4);
  } else if (pattern === 'horizontal') {
    ctx.fillStyle = secondary;
    ctx.fillRect(-r * 1.2, -r * 0.78, r * 2.4, r * 0.36);
    ctx.fillRect(-r * 1.2, r * 0.42, r * 2.4, r * 0.36);
  } else if (pattern === 'sash') {
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.moveTo(-r * 1.2, -r * 0.55);
    ctx.lineTo(r * 1.2, r * 0.95);
    ctx.lineTo(r * 1.2, r * 0.42);
    ctx.lineTo(-r * 1.2, -r * 1.08);
    ctx.closePath();
    ctx.fill();
  } else if (pattern === 'tricolor') {
    ctx.fillStyle = secondary;
    ctx.fillRect(-r * 1.2, -r * 0.36, r * 2.4, r * 0.72);
    if (tertiary) {
      ctx.fillStyle = tertiary;
      ctx.fillRect(-r * 1.2, r * 0.42, r * 2.4, r * 0.52);
    }
  }
}

function drawFMPlayerToken(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  actor: PitchActorState,
  kit: { primary: string; secondary: string; tertiary?: string; pattern: KitPattern },
  gkColor: string,
  isHighlighted: boolean,
  isCompactMobile: boolean
) {
  if (actor.isSentOff && actor.y > 101.2) return;

  const { px, py } = toPx(actor.x, actor.y, vp);
  const scale = clamp(vp.width / 880, 0.62, 1.18);
  const r = (isCompactMobile ? 10.6 : 11.4) * scale;

  ctx.save();
  if (actor.isSentOff) {
    ctx.globalAlpha = 0.42;
  }

  // 1. Highlighted Player Halo (selected from FM bottom squad strip)
  if (isHighlighted) {
    ctx.save();
    ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
    ctx.beginPath();
    ctx.arc(px, py, r * 1.75, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2.2 * scale;
    ctx.beginPath();
    ctx.arc(px, py, r * 1.58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Active Carrier / Pass Receiver Tactical Ring
  if (actor.isActivePrimary) {
    const ringR = r * 1.46;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.arc(px, py, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // Stamina arc on active player
    const stamFrac = clamp(actor.stamina / 100, 0.08, 1);
    const stamColor =
      actor.stamina >= 65 ? '#34D399' : actor.stamina >= 42 ? '#FBBF24' : '#F87171';
    ctx.strokeStyle = stamColor;
    ctx.lineWidth = 2.1 * scale;
    ctx.beginPath();
    ctx.arc(px, py, ringR, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * stamFrac);
    ctx.stroke();
    ctx.restore();
  } else if (actor.isActiveSecondary) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.3 * scale;
    ctx.setLineDash([3 * scale, 2.5 * scale]);
    ctx.beginPath();
    ctx.arc(px, py, r * 1.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 3. Soft Ground Shadow
  ctx.fillStyle = 'rgba(3, 14, 7, 0.42)';
  ctx.beginPath();
  ctx.ellipse(px + 1.4 * scale, py + 2.4 * scale, r * 1.04, r * 0.9, 0, 0, Math.PI * 2);
  ctx.fill();

  // 4. Subtle Directional Facing Rim Indicator (tells orientation without breaking clean FM circle!)
  const faceX = px + Math.cos(actor.facing) * (r + 2.1 * scale);
  const faceY = py + Math.sin(actor.facing) * (r + 2.1 * scale);
  ctx.fillStyle = actor.isActivePrimary ? '#FFFFFF' : 'rgba(255, 255, 255, 0.72)';
  ctx.beginPath();
  ctx.arc(faceX, faceY, 2.0 * scale, 0, Math.PI * 2);
  ctx.fill();

  // 5. Classic Football Manager Circular Player Disc
  ctx.save();
  ctx.translate(px, py);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();

  if (actor.isGk) {
    ctx.fillStyle = gkColor;
    ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
  } else {
    drawCircularKitFill(ctx, r, kit.primary, kit.secondary, kit.tertiary, kit.pattern);
  }

  // Subtle top-down matte spherical shading
  const discGrad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  discGrad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
  discGrad.addColorStop(0.7, 'rgba(255, 255, 255, 0)');
  discGrad.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
  ctx.fillStyle = discGrad;
  ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
  ctx.restore();

  // Crisp Circular Border (secondary club trim or crisp white/dark outline; double-rim for GK)
  const borderCol = actor.isGk
    ? '#0F172A'
    : actor.isActivePrimary || isHighlighted
      ? '#FFFFFF'
      : colorLuminance(kit.primary) > 0.7
        ? '#1E293B'
        : '#FFFFFF';

  ctx.strokeStyle = borderCol;
  ctx.lineWidth = (actor.isActivePrimary || isHighlighted ? 2.2 : 1.7) * scale;
  ctx.beginPath();
  ctx.arc(px, py, r, 0, Math.PI * 2);
  ctx.stroke();

  if (actor.isGk) {
    // Inner GK glove-distinction ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.1 * scale;
    ctx.beginPath();
    ctx.arc(px, py, r - 2.3 * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 6. Bold Centered Shirt Number (FM Signature)
  const kitBg = actor.isGk ? gkColor : kit.primary;
  const isLightKit = colorLuminance(kitBg) > 0.6;
  const numColor = isLightKit ? '#0B1220' : '#FFFFFF';
  const numStroke = isLightKit ? 'rgba(255,255,255,0.85)' : 'rgba(6,12,20,0.88)';
  const numFontPx = Math.max(8, Math.round(10.2 * scale));

  ctx.font = `800 ${numFontPx}px "Inter", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 2.4 * scale;
  ctx.strokeStyle = numStroke;
  ctx.strokeText(String(actor.number), px, py + 0.4 * scale);
  ctx.fillStyle = numColor;
  ctx.fillText(String(actor.number), px, py + 0.4 * scale);

  // 7. Booked Yellow Card Dot
  if (actor.hasYellow && !actor.isSentOff) {
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 0.9;
    ctx.fillRect(px + r * 0.66, py - r * 1.04, 4.0 * scale, 5.4 * scale);
    ctx.strokeRect(px + r * 0.66, py - r * 1.04, 4.0 * scale, 5.4 * scale);
  }

  ctx.restore();
}

/** Draw clean FM Classic surname labels in a second pass above all discs so text is never clipped by discs */
function drawFMPlayerLabels(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  actors: PitchActorState[],
  homePrimary: string,
  awayPrimary: string,
  highlightedPlayerId: string | null | undefined,
  isCompactMobile: boolean
) {
  const scale = clamp(vp.width / 880, 0.62, 1.18);
  const r = (isCompactMobile ? 10.6 : 11.4) * scale;

  // On very small mobile canvases, show all players' short labels cleanly at compact font size
  const baseFontPx = isCompactMobile
    ? Math.max(7.5, Math.round(9.2 * scale))
    : Math.max(8.5, Math.round(9.8 * scale));

  // Track placed label boxes to prevent messy overlap during crowded set pieces
  const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  // Prioritize active carrier, highlighted player, and receiver first
  const ordered = [...actors].sort((a, b) => {
    const prio = (x: PitchActorState) =>
      x.playerId === highlightedPlayerId
        ? 3
        : x.isActivePrimary
          ? 2
          : x.isActiveSecondary
            ? 1
            : 0;
    return prio(b) - prio(a);
  });

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < ordered.length; i++) {
    const actor = ordered[i];
    if (actor.isSentOff && actor.y > 101.2) continue;

    const { px, py } = toPx(actor.x, actor.y, vp);
    const isImportant =
      actor.isActivePrimary || actor.isActiveSecondary || actor.playerId === highlightedPlayerId;

    const label = actor.shortName;
    const fontPx = isImportant ? baseFontPx + 1 : baseFontPx;
    ctx.font = `${isImportant ? 700 : 600} ${fontPx}px "Inter", system-ui, sans-serif`;

    const textW = ctx.measureText(label).width;
    const padH = isImportant ? 5.5 * scale : 2.5 * scale;
    const boxW = textW + padH * 2;
    const boxH = fontPx + 4 * scale;

    // Candidate anchor positions around the disc: below, above, below-offset, above-offset
    const yBelow = py + r + boxH * 0.5 + 3 * scale;
    const yAbove = py - r - boxH * 0.5 - 3 * scale;
    const preferAbove = py > vp.padY + vp.fieldH - 22 * scale;
    const candidates = preferAbove
      ? [
          { x: px, y: yAbove },
          { x: px, y: yBelow },
          { x: px - 14 * scale, y: yAbove - 4 * scale },
          { x: px + 14 * scale, y: yAbove - 4 * scale },
        ]
      : [
          { x: px, y: yBelow },
          { x: px, y: yAbove },
          { x: px - 14 * scale, y: yBelow + 4 * scale },
          { x: px + 14 * scale, y: yBelow + 4 * scale },
        ];

    let chosenX = clamp(candidates[0].x, vp.padX + boxW * 0.5, vp.padX + vp.fieldW - boxW * 0.5);
    let chosenY = clamp(candidates[0].y, vp.padY + boxH * 0.5, vp.padY + vp.fieldH - boxH * 0.5);
    let chosenBox = {
      x1: chosenX - boxW * 0.5,
      y1: chosenY - boxH * 0.5,
      x2: chosenX + boxW * 0.5,
      y2: chosenY + boxH * 0.5,
    };

    for (let c = 0; c < candidates.length; c++) {
      const cx = clamp(candidates[c].x, vp.padX + boxW * 0.5, vp.padX + vp.fieldW - boxW * 0.5);
      const cy = clamp(candidates[c].y, vp.padY + boxH * 0.5, vp.padY + vp.fieldH - boxH * 0.5);
      const candBox = {
        x1: cx - boxW * 0.5,
        y1: cy - boxH * 0.5,
        x2: cx + boxW * 0.5,
        y2: cy + boxH * 0.5,
      };
      let overlaps = false;
      for (let b = 0; b < placedBoxes.length; b++) {
        const pb = placedBoxes[b];
        if (candBox.x1 < pb.x2 && candBox.x2 > pb.x1 && candBox.y1 < pb.y2 && candBox.y2 > pb.y1) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        chosenX = cx;
        chosenY = cy;
        chosenBox = candBox;
        break;
      }
    }

    const labelX = chosenX;
    const labelY = chosenY;
    const box = chosenBox;
    placedBoxes.push(box);

    if (isImportant) {
      // Crisp FM Highlight Pill for active ball-carrier / highlighted player
      const accent =
        actor.playerId === highlightedPlayerId
          ? '#FACC15'
          : actor.side === 'home'
            ? homePrimary
            : awayPrimary;
      ctx.fillStyle = 'rgba(7, 13, 20, 0.88)';
      ctx.fillRect(box.x1, box.y1, boxW, boxH);
      ctx.fillStyle = accent;
      ctx.fillRect(box.x1, box.y1, 2.5 * scale, boxH);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, labelX + 1.1 * scale, labelY + 0.3);
    } else {
      // Clean Classic FM Text with crisp dark halo directly over grass (zero visual clutter!)
      ctx.lineWidth = 2.6 * scale;
      ctx.strokeStyle = 'rgba(5, 16, 9, 0.88)';
      ctx.strokeText(label, labelX, labelY);
      ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
      ctx.fillText(label, labelX, labelY);
    }
  }

  ctx.restore();
}

// ============================================================================
// Patterned 2D Football with Altitude Lift, Shadow & Trajectory Polish
// ============================================================================

function drawBroadcastBall(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  ball: PitchBallState
) {
  const { px, py } = toPx(ball.x, ball.y, vp);
  const scale = clamp(vp.width / 880, 0.66, 1.18);

  ctx.save();

  if (ball.bounceRipple && ball.bounceRipple.life > 0) {
    const bp = toPx(ball.bounceRipple.x, ball.bounceRipple.y, vp);
    const prog = 1 - ball.bounceRipple.life;
    ctx.strokeStyle = `rgba(255, 255, 255, ${(ball.bounceRipple.life * 0.5).toFixed(2)})`;
    ctx.lineWidth = 1.3 * scale;
    ctx.beginPath();
    ctx.arc(bp.px, bp.py, (3.5 + prog * 12) * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (ball.trail.length >= 2) {
    for (let i = 1; i < ball.trail.length; i++) {
      const a = ball.trail[i - 1];
      const b = ball.trail[i];
      const pa = toPx(a.x, a.y, vp);
      const pb = toPx(b.x, b.y, vp);
      const liftA = a.z * 1.4 * scale;
      const liftB = b.z * 1.4 * scale;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(b.alpha * 0.3).toFixed(2)})`;
      ctx.lineWidth = (2.0 + (i / ball.trail.length) * 3.0) * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pa.px, pa.py - liftA);
      ctx.lineTo(pb.px, pb.py - liftB);
      ctx.stroke();
    }
  }

  const heightLift = ball.z * 1.5 * scale;
  const shadowScale = clamp(1 - ball.z * 0.025, 0.55, 1.0);
  const shadowAlpha = clamp(0.45 - ball.z * 0.02, 0.14, 0.45);
  const shadowOffsetX = (1.8 + ball.z * 0.62) * scale;
  const shadowOffsetY = (2.2 + ball.z * 0.4) * scale;

  ctx.fillStyle = `rgba(2, 10, 5, ${shadowAlpha.toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(
    px + shadowOffsetX,
    py + shadowOffsetY,
    5.2 * scale * shadowScale,
    4.0 * scale * shadowScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  const ballR = 4.9 * scale * (1 + ball.z * 0.036);
  const drawY = py - heightLift;

  const sphereGrad = ctx.createRadialGradient(
    px - ballR * 0.32,
    drawY - ballR * 0.32,
    ballR * 0.12,
    px,
    drawY,
    ballR
  );
  sphereGrad.addColorStop(0, '#FFFFFF');
  sphereGrad.addColorStop(0.7, '#E8EEF5');
  sphereGrad.addColorStop(1, '#94A3B8');

  ctx.fillStyle = sphereGrad;
  ctx.beginPath();
  ctx.arc(px, drawY, ballR, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(px, drawY, ballR, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(px, drawY);
  ctx.rotate(ball.spin);
  ctx.fillStyle = '#111827';
  const pR = ballR * 0.34;
  ctx.beginPath();
  ctx.arc(0, 0, pR, 0, Math.PI * 2);
  ctx.fill();
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * ballR * 0.86, Math.sin(a) * ballR * 0.86, pR * 0.82, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.lineWidth = 0.9 * scale;
  ctx.beginPath();
  ctx.arc(px, drawY, ballR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function drawOnPitchEffectCue(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  sim: PitchSimulationState
) {
  const cue = sim.effectCue;
  if (!cue) return;
  const { px, py } = toPx(cue.x, cue.y, vp);
  const scale = clamp(vp.width / 880, 0.66, 1.18);

  ctx.save();
  if (cue.kind === 'offside') {
    // Classic FM dashed vertical offside line across the pitch!
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.88)';
    ctx.lineWidth = 2 * scale;
    ctx.setLineDash([6 * scale, 5 * scale]);
    ctx.beginPath();
    ctx.moveTo(px, vp.padY);
    ctx.lineTo(px, vp.padY + vp.fieldH);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (cue.kind === 'yellow' || cue.kind === 'red') {
    const lift = Math.sin(clamp(cue.progress, 0, 1) * Math.PI) * 6 * scale;
    const cardW = 9.5 * scale;
    const cardH = 13.5 * scale;
    ctx.fillStyle = cue.kind === 'yellow' ? '#FACC15' : '#EF4444';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.3;
    ctx.fillRect(px - cardW * 0.5, py - 26 * scale - lift, cardW, cardH);
    ctx.strokeRect(px - cardW * 0.5, py - 26 * scale - lift, cardW, cardH);
  } else if (cue.kind === 'foul' || cue.kind === 'post') {
    const radius = (7 + cue.progress * 20) * scale;
    const alpha = clamp(1 - cue.progress, 0, 0.85);
    ctx.strokeStyle =
      cue.kind === 'post'
        ? `rgba(251, 191, 36, ${alpha.toFixed(2)})`
        : `rgba(248, 113, 113, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 2.0 * scale;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

// ============================================================================
// Main Classic Football Manager 2D Tactical Pitch Component
// ============================================================================

export const PixiMatchPitch: React.FC<PixiMatchPitchProps> = ({
  homeClub,
  awayClub,
  homeFormation,
  awayFormation,
  homePosture,
  awayPosture,
  homeModel = 'Equilibrado',
  awayModel = 'Equilibrado',
  homePlayers,
  awayPlayers,
  activeEvent,
  eventProgress,
  visibleEvents,
  isReplay = false,
  isFinished = false,
  animationMode = 'full',
  highlightedPlayerId = null,
  cameraMode = 'fm_full',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticPitchRef = useRef<{
    key: string;
    canvas: HTMLCanvasElement;
  } | null>(null);

  const simRef = useRef<PitchSimulationState | null>(null);
  const propsRef = useRef({
    homeClub,
    awayClub,
    homeFormation,
    awayFormation,
    homePosture,
    awayPosture,
    homeModel,
    awayModel,
    homePlayers,
    awayPlayers,
    activeEvent,
    eventProgress,
    visibleEvents,
    isReplay,
    isFinished,
    animationMode,
    highlightedPlayerId,
    cameraMode,
  });

  propsRef.current = {
    homeClub,
    awayClub,
    homeFormation,
    awayFormation,
    homePosture,
    awayPosture,
    homeModel,
    awayModel,
    homePlayers,
    awayPlayers,
    activeEvent,
    eventProgress,
    visibleEvents,
    isReplay,
    isFinished,
    animationMode,
    highlightedPlayerId,
    cameraMode,
  };

  const matchKey = `${homeClub.id}_${awayClub.id}`;
  useEffect(() => {
    simRef.current = createInitialPitchState(
      propsRef.current.homeFormation,
      propsRef.current.awayFormation,
      propsRef.current.homePlayers,
      propsRef.current.awayPlayers
    );
  }, [matchKey]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    if (!simRef.current) {
      simRef.current = createInitialPitchState(
        propsRef.current.homeFormation,
        propsRef.current.awayFormation,
        propsRef.current.homePlayers,
        propsRef.current.awayPlayers
      );
    }

    let rafId = 0;
    let lastTs = performance.now();
    let cssW = Math.max(320, container.clientWidth || 880);
    let cssH = Math.max(200, Math.round(cssW * 0.625));

    const resize = () => {
      if (!container || !canvas) return;
      const w = Math.max(300, Math.round(container.clientWidth));
      const h = Math.max(190, Math.round(container.clientHeight || w * 0.625));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cssW = w;
      cssH = h;
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    const renderFrame = (now: number) => {
      const dt = clamp((now - lastTs) / 1000, 0.004, 0.045);
      lastTs = now;

      const p = propsRef.current;
      const sim = simRef.current!;

      stepPitchSimulation(sim, {
        homeFormation: p.homeFormation,
        awayFormation: p.awayFormation,
        homePosture: p.homePosture,
        awayPosture: p.awayPosture,
        homeModel: p.homeModel,
        awayModel: p.awayModel,
        homePlayers: p.homePlayers,
        awayPlayers: p.awayPlayers,
        activeEvent: p.activeEvent,
        eventProgress: p.eventProgress,
        visibleEvents: p.visibleEvents,
        isReplay: p.isReplay,
        cameraMode: p.cameraMode,
        dt: p.isFinished ? dt * 0.25 : dt,
      });

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const staticKey = `${cssW}x${cssH}@${dpr}:${p.homeClub.id}:${p.awayClub.id}`;
      if (!staticPitchRef.current || staticPitchRef.current.key !== staticKey) {
        staticPitchRef.current = {
          key: staticKey,
          canvas: buildStaticPitchLayer(cssW, cssH, dpr, p.homeClub, p.awayClub),
        };
      }

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        ctx.fillStyle = '#144724';
        ctx.fillRect(0, 0, cssW, cssH);

        const vp = getViewport(cssW, cssH);
        const isCompactMobile = cssW < 540;

        // Top-Down Camera Transform (full pitch visible in fm_full; gentle zoom only on replay)
        const cam = sim.camera;
        const zoom = p.animationMode === 'full' ? cam.zoom : 1.0;
        const focusPx = p.animationMode === 'full' ? toPx(cam.x, cam.y, vp) : toPx(50, 50, vp);
        const halfViewW = cssW / (2 * zoom);
        const halfViewH = cssH / (2 * zoom);
        const clampedCamPxX = clamp(focusPx.px, halfViewW, cssW - halfViewW);
        const clampedCamPxY = clamp(focusPx.py, halfViewH, cssH - halfViewH);

        ctx.save();
        ctx.translate(cssW * 0.5, cssH * 0.5);
        ctx.scale(zoom, zoom);
        ctx.translate(-clampedCamPxX, -clampedCamPxY);

        // 1. Classic FM Striped Turf & Regulation FIFA Markings
        ctx.drawImage(staticPitchRef.current.canvas, 0, 0, cssW, cssH);

        // 2. Subtle Animated Corner Flags
        drawCornerFlags(ctx, vp, sim.elapsed, p.homeClub.corPrimaria);

        // 3. Top-Down Goals with Dynamic Net Ripple
        drawGoalWithNet(
          ctx,
          vp,
          'left',
          sim.netRippleLeft.intensity,
          sim.netRippleLeft.impactY,
          sim.elapsed
        );
        drawGoalWithNet(
          ctx,
          vp,
          'right',
          sim.netRippleRight.intensity,
          sim.netRippleRight.impactY,
          sim.elapsed
        );

        // 4. Subtle Pass/Shot Trajectory Preview Cue
        if (sim.passCue) {
          const cueAccent =
            sim.lastPossession === 'home' ? p.homeClub.corPrimaria : p.awayClub.corPrimaria;
          drawPassCue(ctx, vp, sim.passCue, cueAccent);
        }

        // 5. On-Pitch Tactical Cues (Offside line underneath players)
        if (sim.effectCue?.kind === 'offside') {
          drawOnPitchEffectCue(ctx, vp, sim);
        }

        // 6. Classic FM Circular Player Discs (22 players)
        const homeKit = {
          primary: p.homeClub.corPrimaria,
          secondary: p.homeClub.corSecundaria,
          tertiary: p.homeClub.corTerciaria,
          pattern: p.homeClub.padraoUniforme,
        };
        const awayKit = pickAwayKitColors(p.homeClub, p.awayClub);
        const homeGkColor = pickGkKitColor(homeKit.primary, awayKit.primary, true);
        const awayGkColor = pickGkKitColor(homeKit.primary, awayKit.primary, false);

        const allActors = [...sim.homeActors, ...sim.awayActors].sort((a, b) => a.y - b.y);
        for (let i = 0; i < allActors.length; i++) {
          const actor = allActors[i];
          const isHome = actor.side === 'home';
          drawFMPlayerToken(
            ctx,
            vp,
            actor,
            isHome ? homeKit : awayKit,
            isHome ? homeGkColor : awayGkColor,
            actor.playerId === p.highlightedPlayerId,
            isCompactMobile
          );
        }

        // 7. Clean FM Player Identification Labels (Second pass above discs, de-overlapped)
        drawFMPlayerLabels(
          ctx,
          vp,
          allActors,
          homeKit.primary,
          awayKit.primary,
          p.highlightedPlayerId,
          isCompactMobile
        );

        // 8. Patterned 2D Football
        drawBroadcastBall(ctx, vp, sim.ball);

        // 9. On-Pitch Card / Foul / Woodwork Cues
        if (sim.effectCue && sim.effectCue.kind !== 'offside') {
          drawOnPitchEffectCue(ctx, vp, sim);
        }

        ctx.restore(); // undo camera transform

        // 10. Clean Top-Right FM Phase Indicator (Screen-space)
        const phaseLabel = getBroadcastPhaseLabel(
          sim.activePlay,
          sim.homePhase,
          sim.awayPhase,
          sim.lastPossession
        );
        const possColor =
          sim.lastPossession === 'home' ? p.homeClub.corPrimaria : p.awayClub.corPrimaria;
        const possSigla =
          sim.lastPossession === 'home' ? p.homeClub.sigla : p.awayClub.sigla;
        const hudText = p.isReplay ? `REPLAY · ${phaseLabel}` : `${possSigla} · ${phaseLabel}`;
        ctx.font = '700 10px "Inter", system-ui, sans-serif';
        const tw = ctx.measureText(hudText).width;
        const boxW = tw + 20;
        const boxH = 21;
        const bx = cssW - boxW - 10;
        const by = 8;

        ctx.fillStyle = 'rgba(7, 13, 20, 0.84)';
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.fillStyle = p.isReplay ? '#EF4444' : possColor;
        ctx.fillRect(bx, by, 3, boxH);
        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(hudText, bx + 9, by + boxH * 0.52);

        // Clean Goal Lower-Third Bar during goal recovery
        if (sim.effectCue?.kind === 'goal' && sim.effectCue.label) {
          const alpha = clamp(Math.sin(clamp(sim.effectCue.progress, 0, 1) * Math.PI) * 1.6, 0, 0.96);
          if (alpha > 0.05) {
            ctx.save();
            ctx.globalAlpha = alpha;
            const gColor =
              sim.effectCue.side === 'away' ? p.awayClub.corPrimaria : p.homeClub.corPrimaria;
            const gClub =
              sim.effectCue.side === 'away' ? p.awayClub.nomeCurto : p.homeClub.nomeCurto;
            const barW = Math.min(cssW * 0.62, 340);
            const barH = 38;
            const barX = (cssW - barW) * 0.5;
            const barY = cssH - barH - 12;

            ctx.fillStyle = 'rgba(7, 11, 19, 0.92)';
            ctx.fillRect(barX, barY, barW, barH);
            ctx.fillStyle = gColor;
            ctx.fillRect(barX, barY, 4, barH);
            ctx.fillRect(barX, barY + barH - 2, barW, 2);

            ctx.fillStyle = '#FACC15';
            ctx.font = '800 10.5px "Inter", system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(`GOOOOL · ${gClub.toUpperCase()}`, barX + 12, barY + 5);

            ctx.fillStyle = '#FFFFFF';
            ctx.font = '700 12.5px "Inter", system-ui, sans-serif';
            ctx.fillText(
              sim.effectCue.label.replace(/^GOL · /, ''),
              barX + 12,
              barY + 19
            );
            ctx.restore();
          }
        }

        ctx.restore();

        // Read-only verification attributes
        canvas.dataset.phase = phaseLabel;
        canvas.dataset.ball = `${Math.round(sim.ball.x)},${Math.round(sim.ball.y)}`;
        canvas.dataset.homeFormation = p.homeFormation;
        canvas.dataset.awayFormation = p.awayFormation;
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full aspect-[16/9.2] bg-[#144724] overflow-hidden rounded-lg border border-white/15 shadow-[0_14px_34px_rgba(0,0,0,0.42)] select-none"
    >
      <canvas
        ref={canvasRef}
        data-testid="match-pitch-canvas"
        className="block w-full h-full"
      />
    </div>
  );
};
