import { Club, KitPattern } from '../../types/domain';
import {
  PitchActorState,
  PitchBallState,
  PitchSimulationState,
  clamp,
  hashSeed,
} from '../../engine/matchPitchEngine';

export interface PitchViewport {
  width: number;
  height: number;
  padX: number;
  padY: number;
  fieldW: number;
  fieldH: number;
}

export interface KitVisualSpec {
  primary: string;
  secondary: string;
  tertiary?: string;
  pattern: KitPattern;
  shorts: string;
  socks: string;
  trim: string;
}

export interface PlayerVisualProfile {
  skin: string;
  hair: string;
  hairStyle: 'short' | 'buzz' | 'swept' | 'fade';
  bootColor: string;
}

export function getViewport(width: number, height: number): PitchViewport {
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

export function toPx(x: number, y: number, vp: PitchViewport): { px: number; py: number } {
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
  if (!Number.isFinite(num)) return { r: 34, g: 197, b: 94 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function colorLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function colorDistance(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function darkenHex(hex: string, amount: number): string {
  const { r, g, b } = hexToRgb(hex);
  const f = clamp(1 - amount, 0, 1);
  return `rgb(${Math.round(r * f)}, ${Math.round(g * f)}, ${Math.round(b * f)})`;
}

export function pickHomeKitSpec(home: Club): KitVisualSpec {
  const primaryLum = colorLuminance(home.corPrimaria);
  const secLum = colorLuminance(home.corSecundaria);
  const shorts =
    colorDistance(home.corPrimaria, home.corSecundaria) > 70
      ? secLum > 0.72
        ? '#F1F5F9'
        : home.corSecundaria
      : primaryLum > 0.55
        ? '#0F172A'
        : '#F8FAFC';
  return {
    primary: home.corPrimaria,
    secondary: home.corSecundaria,
    tertiary: home.corTerciaria,
    pattern: home.padraoUniforme,
    shorts,
    socks: primaryLum > 0.68 ? darkenHex(home.corPrimaria, 0.25) : home.corPrimaria,
    trim: primaryLum > 0.65 ? '#0F172A' : '#FFFFFF',
  };
}

export function pickAwayKitColors(home: Club, away: Club): KitVisualSpec {
  let primary = away.corPrimaria;
  let secondary = away.corSecundaria;
  let tertiary = away.corTerciaria;
  let pattern: KitPattern = away.padraoUniforme;

  if (colorDistance(home.corPrimaria, away.corPrimaria) < 96) {
    if (colorDistance(home.corPrimaria, away.corSecundaria) >= 96) {
      primary = away.corSecundaria;
      secondary = away.corPrimaria;
      pattern = 'solid';
    } else {
      const homeIsLight = colorLuminance(home.corPrimaria) > 0.6;
      primary = homeIsLight ? '#182438' : '#F4F7FA';
      secondary = away.corPrimaria;
      tertiary = away.corSecundaria;
      pattern = 'solid';
    }
  }

  const primaryLum = colorLuminance(primary);
  const shorts =
    colorDistance(primary, secondary) > 65
      ? colorLuminance(secondary) > 0.74
        ? '#F1F5F9'
        : secondary
      : primaryLum > 0.55
        ? '#0F172A'
        : '#F8FAFC';

  return {
    primary,
    secondary,
    tertiary,
    pattern,
    shorts,
    socks: primaryLum > 0.68 ? darkenHex(primary, 0.25) : primary,
    trim: primaryLum > 0.65 ? '#0F172A' : '#FFFFFF',
  };
}

export function pickGkKitSpec(
  homePrimary: string,
  awayPrimary: string,
  isHomeGk: boolean
): KitVisualSpec {
  const candidates = isHomeGk
    ? ['#FACC15', '#38BDF8', '#FB923C', '#C084FC']
    : ['#38BDF8', '#F472B6', '#FACC15', '#FB923C'];

  let chosen = isHomeGk ? '#FACC15' : '#38BDF8';
  for (const c of candidates) {
    if (colorDistance(c, homePrimary) > 105 && colorDistance(c, awayPrimary) > 105) {
      chosen = c;
      break;
    }
  }

  const secondary = darkenHex(chosen, 0.28);
  return {
    primary: chosen,
    secondary,
    pattern: 'solid',
    shorts: '#0F172A',
    socks: chosen,
    trim: '#0F172A',
  };
}

const SKIN_TONES = ['#F4D2B5', '#E8B892', '#D19363', '#A96B42', '#7C4828', '#56311B'];
const HAIR_TONES = ['#151210', '#2C1D14', '#4B3121', '#744D2B', '#B5894B', '#1F242D'];
const BOOT_COLORS = ['#0F172A', '#FFFFFF', '#EF4444', '#38BDF8', '#FACC15', '#A3E635'];
const HAIR_STYLES: PlayerVisualProfile['hairStyle'][] = ['short', 'buzz', 'swept', 'fade'];

const profileCache = new Map<string, PlayerVisualProfile>();

export function getPlayerVisualProfile(playerId: string): PlayerVisualProfile {
  const cached = profileCache.get(playerId);
  if (cached) return cached;
  const h = hashSeed(playerId || 'player');
  const profile: PlayerVisualProfile = {
    skin: SKIN_TONES[h % SKIN_TONES.length],
    hair: HAIR_TONES[(h >>> 4) % HAIR_TONES.length],
    hairStyle: HAIR_STYLES[(h >>> 8) % HAIR_STYLES.length],
    bootColor: BOOT_COLORS[(h >>> 12) % BOOT_COLORS.length],
  };
  if (profileCache.size > 2000) {
    profileCache.clear();
  }
  profileCache.set(playerId, profile);
  return profile;
}

// ============================================================================
// Offscreen Professional Stadium & Turf Layer (Cached @ DPR)
// ============================================================================

export function buildStaticPitchLayer(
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

  // 1. Stadium apron & subtle perimeter depth
  const apronGrad = ctx.createLinearGradient(0, 0, 0, height);
  apronGrad.addColorStop(0, '#0d2f1a');
  apronGrad.addColorStop(0.5, '#124022');
  apronGrad.addColorStop(1, '#0b2916');
  ctx.fillStyle = apronGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle perimeter track & advertising boards outside touchlines
  const boardPad = Math.max(4, vp.padY * 0.24);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.strokeRect(
    vp.padX - boardPad * 1.4,
    vp.padY - boardPad * 1.15,
    vp.fieldW + boardPad * 2.8,
    vp.fieldH + boardPad * 2.3
  );

  // Subtle LED perimeter boards along top touchline (clean segmented bars, zero visual clutter)
  const topBoardY = Math.max(3, vp.padY * 0.26);
  const topBoardH = Math.max(3.5, vp.padY * 0.26);
  const segCount = 12;
  const segW = vp.fieldW / segCount;
  for (let i = 0; i < segCount; i++) {
    ctx.fillStyle = i % 3 === 0 ? homeClub.corPrimaria : i % 3 === 1 ? '#0F172A' : '#1E3A2F';
    ctx.globalAlpha = i % 3 === 0 ? 0.55 : 0.72;
    ctx.fillRect(vp.padX + i * segW + 1.5, topBoardY, segW - 3, topBoardH);
  }
  ctx.globalAlpha = 1;

  // 2. Professional Mown Grass Stripes + Subtle Cross-Cut + Grain + Box Wear
  ctx.save();
  ctx.beginPath();
  ctx.rect(vp.padX - 4, vp.padY - 4, vp.fieldW + 8, vp.fieldH + 8);
  ctx.clip();

  const stripeCount = 18;
  const stripeW = (vp.fieldW + 8) / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    const isLight = i % 2 === 0;
    ctx.fillStyle = isLight ? '#2c8d46' : '#24793b';
    ctx.fillRect(vp.padX - 4 + i * stripeW, vp.padY - 4, stripeW + 0.6, vp.fieldH + 8);
  }

  // Subtle horizontal cross-cut mow sheen (gives real pitch depth without lowering player contrast)
  const hStripes = 10;
  const hStripeH = (vp.fieldH + 8) / hStripes;
  for (let r = 0; r < hStripes; r++) {
    if (r % 2 === 0) {
      ctx.fillStyle = 'rgba(210, 255, 220, 0.028)';
      ctx.fillRect(vp.padX - 4, vp.padY - 4 + r * hStripeH, vp.fieldW + 8, hStripeH);
    }
  }

  // Deterministic micro turf texture
  const grainCount = Math.min(2600, Math.round((vp.fieldW * vp.fieldH) / 150));
  let seed = hashSeed(`${homeClub.id}_pro_turf_v2`);
  for (let g = 0; g < grainCount; g++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const gx = vp.padX + ((seed & 0xffff) / 65535) * vp.fieldW;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const gy = vp.padY + ((seed & 0xffff) / 65535) * vp.fieldH;
    const bright = (seed & 1) === 0;
    ctx.fillStyle = bright ? 'rgba(220, 255, 226, 0.045)' : 'rgba(6, 30, 14, 0.055)';
    ctx.fillRect(gx, gy, 1.35, 1.35);
  }

  // Subtle worn turf around 6-yard goal mouths & penalty spots
  for (const cx of [vp.padX + vp.fieldW * 0.028, vp.padX + vp.fieldW * 0.972]) {
    const wear = ctx.createRadialGradient(
      cx,
      vp.padY + vp.fieldH * 0.5,
      2,
      cx,
      vp.padY + vp.fieldH * 0.5,
      vp.fieldW * 0.058
    );
    wear.addColorStop(0, 'rgba(148, 138, 74, 0.14)');
    wear.addColorStop(1, 'rgba(148, 138, 74, 0)');
    ctx.fillStyle = wear;
    ctx.fillRect(cx - vp.fieldW * 0.06, vp.padY + vp.fieldH * 0.36, vp.fieldW * 0.12, vp.fieldH * 0.28);
  }

  // Subtle central floodlight crown glow + gentle edge vignette for depth
  const floodlight = ctx.createRadialGradient(
    vp.padX + vp.fieldW * 0.5,
    vp.padY + vp.fieldH * 0.5,
    vp.fieldW * 0.12,
    vp.padX + vp.fieldW * 0.5,
    vp.padY + vp.fieldH * 0.5,
    vp.fieldW * 0.65
  );
  floodlight.addColorStop(0, 'rgba(255, 255, 240, 0.05)');
  floodlight.addColorStop(0.65, 'rgba(255, 255, 255, 0)');
  floodlight.addColorStop(1, 'rgba(4, 18, 9, 0.18)');
  ctx.fillStyle = floodlight;
  ctx.fillRect(vp.padX - 4, vp.padY - 4, vp.fieldW + 8, vp.fieldH + 8);
  ctx.restore();

  // 3. Technical Areas & Dugouts (Bottom Touchline)
  const techY = vp.padY + vp.fieldH + 3;
  const techH = Math.max(5.5, vp.padY * 0.44);
  const techW = vp.fieldW * 0.115;
  const homeTechX = vp.padX + vp.fieldW * 0.32;
  const awayTechX = vp.padX + vp.fieldW * 0.565;

  for (const [bx, clubCol] of [
    [homeTechX, homeClub.corPrimaria],
    [awayTechX, awayClub.corPrimaria],
  ] as const) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(bx + 1.5, techY + 1.5, techW, techH + 4);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, techY, techW, techH);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(bx + 2, techY + techH + 2, techW - 4, 4);
    ctx.fillStyle = clubCol;
    ctx.fillRect(bx + 3, techY + techH + 2.5, techW - 6, 2.5);
  }

  // 4. Official FIFA Pitch Lines (Subtle drop-shadow under chalk line for crisp contrast)
  const drawMarkings = (strokeCol: string, fillCol: string, extraWidth: number, offsetY: number) => {
    ctx.save();
    ctx.strokeStyle = strokeCol;
    ctx.fillStyle = fillCol;
    ctx.lineWidth = Math.max(1.5, width * 0.0019) + extraWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.translate(0, offsetY);

    ctx.strokeRect(vp.padX, vp.padY, vp.fieldW, vp.fieldH);

    const midX = vp.padX + vp.fieldW * 0.5;
    const midY = vp.padY + vp.fieldH * 0.5;
    ctx.beginPath();
    ctx.moveTo(midX, vp.padY);
    ctx.lineTo(midX, vp.padY + vp.fieldH);
    ctx.stroke();

    const centerR = vp.fieldW * 0.087;
    ctx.beginPath();
    ctx.arc(midX, midY, centerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(midX, midY, Math.max(2.4, width * 0.0029), 0, Math.PI * 2);
    ctx.fill();

    const penW = vp.fieldW * 0.157;
    const penH = vp.fieldH * 0.593;
    const penY = vp.padY + (vp.fieldH - penH) * 0.5;
    ctx.strokeRect(vp.padX, penY, penW, penH);
    ctx.strokeRect(vp.padX + vp.fieldW - penW, penY, penW, penH);

    const sixW = vp.fieldW * 0.0524;
    const sixH = vp.fieldH * 0.269;
    const sixY = vp.padY + (vp.fieldH - sixH) * 0.5;
    ctx.strokeRect(vp.padX, sixY, sixW, sixH);
    ctx.strokeRect(vp.padX + vp.fieldW - sixW, sixY, sixW, sixH);

    const penSpotOff = vp.fieldW * 0.105;
    ctx.beginPath();
    ctx.arc(vp.padX + penSpotOff, midY, Math.max(2.2, width * 0.0025), 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(vp.padX + vp.fieldW - penSpotOff, midY, Math.max(2.2, width * 0.0025), 0, Math.PI * 2);
    ctx.fill();

    const arcAngle = Math.acos((penW - penSpotOff) / centerR);
    ctx.beginPath();
    ctx.arc(vp.padX + penSpotOff, midY, centerR, -arcAngle, arcAngle);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(vp.padX + vp.fieldW - penSpotOff, midY, centerR, Math.PI - arcAngle, Math.PI + arcAngle);
    ctx.stroke();

    const cornerR = Math.max(6, vp.fieldW * 0.0125);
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
  };

  drawMarkings('rgba(4, 20, 10, 0.28)', 'rgba(4, 20, 10, 0.28)', 0.9, 0.85);
  drawMarkings('rgba(248, 253, 249, 0.92)', 'rgba(248, 253, 249, 0.94)', 0, 0);

  ctx.restore();
  return off;
}

// ============================================================================
// Goals (With Frame Shadow & Dynamic Rippling Net), Flags & Pass Cues
// ============================================================================

export function drawGoalWithNet(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  side: 'left' | 'right',
  rippleIntensity: number,
  impactYNorm: number,
  elapsed: number
) {
  const goalH = vp.fieldH * 0.156;
  const goalY = vp.padY + (vp.fieldH - goalH) * 0.5;
  const depth = Math.max(13, vp.padX * 0.58);
  const lineX = side === 'left' ? vp.padX : vp.padX + vp.fieldW;
  const backX = side === 'left' ? lineX - depth : lineX + depth;
  const impactPx = vp.padY + (impactYNorm / 100) * vp.fieldH;

  ctx.save();

  // Outer shadow cast onto turf
  ctx.fillStyle = 'rgba(3, 14, 7, 0.42)';
  ctx.fillRect(Math.min(lineX, backX) + 1.5, goalY + 2.5, depth, goalH);

  // Shaded goal mouth interior
  ctx.fillStyle = 'rgba(7, 22, 13, 0.56)';
  ctx.fillRect(Math.min(lineX, backX), goalY, depth, goalH);

  // Top-down net mesh
  ctx.strokeStyle = 'rgba(241, 248, 244, 0.48)';
  ctx.lineWidth = 0.78;
  const cols = 4;
  const rows = 10;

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
            6.4 *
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

  // Rear stanchions & top-bar support frame
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.75)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(lineX, goalY);
  ctx.lineTo(backX, goalY + 1.5);
  ctx.lineTo(backX, goalY + goalH - 1.5);
  ctx.lineTo(lineX, goalY + goalH);
  ctx.stroke();

  // Crossbar shadow & bright white crossbar
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = Math.max(2.0, vp.width * 0.0026);
  ctx.beginPath();
  ctx.moveTo(lineX, goalY);
  ctx.lineTo(lineX, goalY + goalH);
  ctx.stroke();

  // Goalposts
  const postR = Math.max(2.7, vp.width * 0.0031);
  for (const py of [goalY, goalY + goalH]) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(lineX + 1, py + 1.2, postR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(lineX, py, postR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

export function drawCornerFlags(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  elapsed: number,
  accent: string
) {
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
    ctx.lineTo(c.x + c.dirX * 7.5, c.y + c.dirY * 2 + flutter);
    ctx.lineTo(c.x + c.dirX * 2, c.y + c.dirY * 6.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(c.x, c.y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawPassCue(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  passCue: NonNullable<PitchSimulationState['passCue']>,
  accentColor: string
) {
  const from = toPx(passCue.fromX, passCue.fromY, vp);
  const to = toPx(passCue.toX, passCue.toY, vp);

  ctx.save();
  ctx.globalAlpha = clamp(passCue.alpha, 0, 0.56);

  const grad = ctx.createLinearGradient(from.px, from.py, to.px, to.py);
  grad.addColorStop(0, 'rgba(255,255,255,0.06)');
  grad.addColorStop(0.5, passCue.isShot ? 'rgba(250, 204, 21, 0.52)' : 'rgba(255,255,255,0.4)');
  grad.addColorStop(1, passCue.isShot ? 'rgba(248, 113, 113, 0.8)' : accentColor);

  ctx.strokeStyle = grad;
  ctx.lineWidth = passCue.isShot ? 2.2 : 1.65;
  if (passCue.isAerial) ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(from.px, from.py);
  ctx.lineTo(to.px, to.py);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = passCue.isShot ? 'rgba(250, 204, 21, 0.78)' : 'rgba(255,255,255,0.58)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(to.px, to.py, passCue.isShot ? 5.8 : 7.2, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

// ============================================================================
// Detailed 2D Top-Down Vector Athlete Sprite
// ============================================================================

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function traceTorsoSilhouette(ctx: CanvasRenderingContext2D, s: number) {
  // Athletic broad-shouldered top-down torso oriented along +X (front = +4.4*s, back = -5.6*s)
  ctx.beginPath();
  ctx.moveTo(4.2 * s, -4.5 * s);
  ctx.quadraticCurveTo(5.0 * s, 0, 4.2 * s, 4.5 * s);
  ctx.quadraticCurveTo(2.4 * s, 9.6 * s, -0.8 * s, 9.2 * s);
  ctx.quadraticCurveTo(-4.8 * s, 8.2 * s, -5.8 * s, 4.6 * s);
  ctx.quadraticCurveTo(-6.5 * s, 0, -5.8 * s, -4.6 * s);
  ctx.quadraticCurveTo(-4.8 * s, -8.2 * s, -0.8 * s, -9.2 * s);
  ctx.quadraticCurveTo(2.4 * s, -9.6 * s, 4.2 * s, -4.5 * s);
  ctx.closePath();
}

function fillJerseyPattern(
  ctx: CanvasRenderingContext2D,
  s: number,
  kit: KitVisualSpec
) {
  const span = 11 * s;
  ctx.fillStyle = kit.primary;
  ctx.fillRect(-span, -span, span * 2, span * 2);

  if (kit.pattern === 'vertical') {
    ctx.fillStyle = kit.secondary;
    ctx.fillRect(-span, -8.2 * s, span * 2, 3.0 * s);
    ctx.fillRect(-span, -1.5 * s, span * 2, 3.0 * s);
    ctx.fillRect(-span, 5.2 * s, span * 2, 3.0 * s);
  } else if (kit.pattern === 'horizontal') {
    ctx.fillStyle = kit.secondary;
    ctx.fillRect(-5.6 * s, -span, 3.2 * s, span * 2);
    ctx.fillRect(0.6 * s, -span, 3.2 * s, span * 2);
  } else if (kit.pattern === 'sash') {
    ctx.fillStyle = kit.secondary;
    ctx.beginPath();
    ctx.moveTo(-7 * s, -9 * s);
    ctx.lineTo(7 * s, 5 * s);
    ctx.lineTo(7 * s, 9.5 * s);
    ctx.lineTo(-7 * s, -4.5 * s);
    ctx.closePath();
    ctx.fill();
  } else if (kit.pattern === 'tricolor') {
    ctx.fillStyle = kit.secondary;
    ctx.fillRect(-span, -3.0 * s, span * 2, 6.0 * s);
    if (kit.tertiary) {
      ctx.fillStyle = kit.tertiary;
      ctx.fillRect(-span, 3.2 * s, span * 2, 6.5 * s);
    }
  }
}

export function drawVectorAthlete(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  actor: PitchActorState,
  kit: KitVisualSpec,
  gkKit: KitVisualSpec,
  isHighlighted: boolean,
  isCompactMobile: boolean
) {
  if (actor.isSentOff && actor.y > 101.2) return;

  const { px, py } = toPx(actor.x, actor.y, vp);
  const scale = clamp(vp.width / 880, 0.64, 1.18) * (isCompactMobile ? 0.94 : 1.0);
  const s = scale;
  const activeKit = actor.isGk ? gkKit : kit;
  const profile = getPlayerVisualProfile(actor.playerId);

  ctx.save();
  if (actor.isSentOff) {
    ctx.globalAlpha = 0.42;
  }

  // 1. Tactical Ground Indicators (Unrotated pitch-space cues)
  if (isHighlighted) {
    ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
    ctx.beginPath();
    ctx.arc(px, py, 16.5 * s, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2.1 * s;
    ctx.beginPath();
    ctx.arc(px, py, 15.0 * s, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (actor.isActivePrimary) {
    const ringR = 14.5 * s;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath();
    ctx.arc(px, py, ringR, 0, Math.PI * 2);
    ctx.stroke();

    const stamFrac = clamp(actor.stamina / 100, 0.08, 1);
    ctx.strokeStyle =
      actor.stamina >= 65 ? '#34D399' : actor.stamina >= 42 ? '#FBBF24' : '#F87171';
    ctx.lineWidth = 2.0 * s;
    ctx.beginPath();
    ctx.arc(px, py, ringR, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * stamFrac);
    ctx.stroke();

    // Subtle directional chevron in front of ball carrier
    const chevDist = 16.8 * s;
    const cx = px + Math.cos(actor.facing) * chevDist;
    const cy = py + Math.sin(actor.facing) * chevDist;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(actor.facing) * 3.0 * s, cy + Math.sin(actor.facing) * 3.0 * s);
    ctx.lineTo(cx + Math.cos(actor.facing + 2.2) * 3.0 * s, cy + Math.sin(actor.facing + 2.2) * 3.0 * s);
    ctx.lineTo(cx + Math.cos(actor.facing - 2.2) * 3.0 * s, cy + Math.sin(actor.facing - 2.2) * 3.0 * s);
    ctx.closePath();
    ctx.fill();
  } else if (actor.isActiveSecondary) {
    ctx.save();
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.72)';
    ctx.lineWidth = 1.4 * s;
    ctx.setLineDash([3.2 * s, 2.5 * s]);
    ctx.beginPath();
    ctx.arc(px, py, 13.6 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Ground Drop Shadow (consistent light direction from top-left)
  const isDiving = actor.isGk && actor.diveAmount > 0.08;
  const isJumping = actor.state === 'aerial_duel';
  const bodyTilt = isDiving ? actor.diveDirY * actor.diveAmount * 0.52 : 0;
  const renderFacing = actor.facing + bodyTilt;

  ctx.save();
  ctx.translate(px + (isJumping ? 3.5 : 1.7) * s, py + (isJumping ? 4.4 : 2.5) * s);
  ctx.rotate(renderFacing);
  ctx.fillStyle = isJumping ? 'rgba(2, 10, 5, 0.34)' : 'rgba(2, 10, 5, 0.44)';
  ctx.beginPath();
  ctx.ellipse(0, 0, (isDiving ? 12.2 : 8.2) * s, 10.6 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 3. Top-Down Vector Athlete Body (Rotated in facing direction)
  const strideSin = Math.sin(actor.stridePhase) * (0.25 + actor.speedNorm * 0.75);
  const isTackling = actor.state === 'tackling';
  const kickExt = actor.kickPulse > 0.04 ? Math.sin(actor.kickPulse * Math.PI) * 5.8 * s : 0;
  const tackleExt = isTackling ? 5.2 * s : 0;
  const leftLegOff = -strideSin * 4.4 * s + (isTackling ? 2.2 * s : 0);
  const rightLegOff = strideSin * 4.4 * s + kickExt + tackleExt;

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(renderFacing);
  if (isJumping) {
    ctx.scale(1.09, 1.09);
  }

  // 3a. Legs, Socks & Football Boots
  const drawLeg = (hipY: number, strideX: number) => {
    const legLen = 5.4 * s + Math.max(0, strideX * 0.8);
    const startX = -3.8 * s + strideX * 0.35;

    // Sock
    ctx.fillStyle = activeKit.socks;
    ctx.strokeStyle = 'rgba(10, 15, 25, 0.78)';
    ctx.lineWidth = 0.85 * s;
    traceRoundedRect(ctx, startX, hipY - 1.55 * s, legLen, 3.1 * s, 1.2 * s);
    ctx.fill();
    ctx.stroke();

    // Football boot tip
    ctx.fillStyle = profile.bootColor;
    traceRoundedRect(ctx, startX + legLen - 2.1 * s, hipY - 1.45 * s, 3.1 * s, 2.9 * s, 1.1 * s);
    ctx.fill();
    ctx.stroke();
  };

  drawLeg(-3.4 * s, leftLegOff);
  drawLeg(3.4 * s, rightLegOff);

  // 3b. Shorts
  ctx.fillStyle = activeKit.shorts;
  ctx.strokeStyle = 'rgba(10, 15, 25, 0.82)';
  ctx.lineWidth = 0.9 * s;
  traceRoundedRect(ctx, -6.9 * s, -5.8 * s, 4.4 * s, 11.6 * s, 1.8 * s);
  ctx.fill();
  ctx.stroke();

  // 3c. Sleeves, Arms & Hands / GK Gloves (Natural counter-swing to legs)
  const armSwing = strideSin * 3.1 * s;
  const drawArm = (sideSign: -1 | 1, swingX: number) => {
    const reachForward = isDiving ? 5.6 * s : actor.isGk ? 2.4 * s : 0;
    const armX = -0.8 * s + swingX + reachForward;
    const armY = sideSign * 8.9 * s;

    // Forearm / Hand
    ctx.fillStyle = actor.isGk ? '#FFFFFF' : profile.skin;
    ctx.strokeStyle = actor.isGk ? '#0F172A' : 'rgba(15, 23, 42, 0.78)';
    ctx.lineWidth = 0.85 * s;
    ctx.beginPath();
    ctx.ellipse(
      armX + 3.2 * s,
      armY + sideSign * (actor.isGk ? 0.2 : -0.3) * s,
      (actor.isGk ? 2.5 : 2.1) * s,
      (actor.isGk ? 1.9 : 1.5) * s,
      sideSign * (isDiving ? 0.1 : -0.25),
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.stroke();

    // Jersey Sleeve
    ctx.fillStyle = activeKit.pattern === 'horizontal' ? activeKit.secondary : activeKit.primary;
    ctx.strokeStyle = 'rgba(10, 15, 25, 0.85)';
    ctx.lineWidth = 0.9 * s;
    ctx.beginPath();
    ctx.ellipse(
      armX + 0.3 * s,
      armY - sideSign * 0.4 * s,
      3.1 * s,
      2.1 * s,
      sideSign * 0.2,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.stroke();
  };

  drawArm(-1, armSwing);
  drawArm(1, -armSwing);

  // 3d. Athletic Torso & Patterned Jersey
  ctx.save();
  traceTorsoSilhouette(ctx, s);
  ctx.clip();
  fillJerseyPattern(ctx, s, activeKit);

  // Subtle top-down shoulder highlight + back shading (no per-frame gradient allocation!)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(-0.5 * s, -10 * s, 7 * s, 20 * s);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.fillRect(-7.5 * s, -10 * s, 3.2 * s, 20 * s);

  // Collar detail
  ctx.strokeStyle = activeKit.secondary;
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.arc(3.0 * s, 0, 3.2 * s, Math.PI * 0.55, Math.PI * 1.45);
  ctx.stroke();
  ctx.restore();

  // Crisp Kit Outline (white/dark trim for high contrast against turf & rivals)
  const kitBorderCol =
    actor.isActivePrimary || isHighlighted
      ? '#FFFFFF'
      : actor.isGk
        ? '#0F172A'
        : colorLuminance(activeKit.primary) > 0.72
          ? '#0F172A'
          : '#F8FAFC';
  traceTorsoSilhouette(ctx, s);
  ctx.strokeStyle = kitBorderCol;
  ctx.lineWidth = (actor.isActivePrimary || isHighlighted ? 1.85 : 1.35) * s;
  ctx.stroke();

  if (actor.isGk) {
    // Distinct GK shoulder/collar chevron
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 1.15 * s;
    ctx.beginPath();
    ctx.moveTo(-0.5 * s, -6.2 * s);
    ctx.lineTo(1.8 * s, 0);
    ctx.lineTo(-0.5 * s, 6.2 * s);
    ctx.stroke();
  }

  // 3e. Head & Directional Hair (Shifted forward toward +X so facing is crystal clear!)
  const headX = 2.6 * s;
  const headR = 4.1 * s;

  // Skin / Face oriented toward +X
  ctx.fillStyle = profile.skin;
  ctx.strokeStyle = 'rgba(10, 15, 25, 0.85)';
  ctx.lineWidth = 0.95 * s;
  ctx.beginPath();
  ctx.arc(headX, 0, headR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Hair covering crown & back (-X side), leaving forehead/face clean on +X
  ctx.fillStyle = profile.hair;
  ctx.beginPath();
  if (profile.hairStyle === 'buzz') {
    ctx.arc(headX - 0.5 * s, 0, headR * 0.9, Math.PI * 0.38, Math.PI * 1.62);
  } else if (profile.hairStyle === 'swept') {
    ctx.arc(headX - 0.3 * s, 0, headR * 0.97, Math.PI * 0.25, Math.PI * 1.75);
  } else if (profile.hairStyle === 'fade') {
    ctx.arc(headX - 0.7 * s, 0, headR * 0.86, Math.PI * 0.42, Math.PI * 1.58);
  } else {
    ctx.arc(headX - 0.45 * s, 0, headR * 0.94, Math.PI * 0.32, Math.PI * 1.68);
  }
  ctx.closePath();
  ctx.fill();

  ctx.restore(); // undo athlete rotation

  // 4. Crisp Upright Shirt Number on Back/Torso (-renderFacing * 2.5*s avoids covering head!)
  const numOff = -2.6 * s;
  const numX = px + Math.cos(renderFacing) * numOff;
  const numY = py + Math.sin(renderFacing) * numOff;
  const bgLum = colorLuminance(activeKit.primary);
  const numColor = bgLum > 0.62 ? '#0B1220' : '#FFFFFF';
  const numStroke = bgLum > 0.62 ? 'rgba(255,255,255,0.92)' : 'rgba(6,12,20,0.94)';
  const numFontPx = Math.max(7.5, Math.round(9.2 * s));

  ctx.font = `800 ${numFontPx}px "Inter", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 2.4 * s;
  ctx.strokeStyle = numStroke;
  ctx.strokeText(String(actor.number), numX, numY + 0.3 * s);
  ctx.fillStyle = numColor;
  ctx.fillText(String(actor.number), numX, numY + 0.3 * s);

  // 5. Booked Yellow Card Indicator
  if (actor.hasYellow && !actor.isSentOff) {
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 0.9;
    ctx.fillRect(px + 8.0 * s, py - 11.5 * s, 4.0 * s, 5.4 * s);
    ctx.strokeRect(px + 8.0 * s, py - 11.5 * s, 4.0 * s, 5.4 * s);
  }

  ctx.restore();
}

// ============================================================================
// De-Overlapped Surname Labels (Second Pass)
// ============================================================================

export function drawAthleteLabels(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  actors: PitchActorState[],
  homePrimary: string,
  awayPrimary: string,
  highlightedPlayerId: string | null | undefined,
  isCompactMobile: boolean
) {
  const scale = clamp(vp.width / 880, 0.64, 1.18);
  const r = (isCompactMobile ? 10.6 : 11.4) * scale;
  const baseFontPx = isCompactMobile
    ? Math.max(7.5, Math.round(9.0 * scale))
    : Math.max(8.5, Math.round(9.6 * scale));

  const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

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

    const yBelow = py + r + boxH * 0.5 + 3.4 * scale;
    const yAbove = py - r - boxH * 0.5 - 3.4 * scale;
    const preferAbove = py > vp.padY + vp.fieldH - 22 * scale;
    const candidates = preferAbove
      ? [
          { x: px, y: yAbove },
          { x: px, y: yBelow },
          { x: px - 15 * scale, y: yAbove - 4 * scale },
          { x: px + 15 * scale, y: yAbove - 4 * scale },
        ]
      : [
          { x: px, y: yBelow },
          { x: px, y: yAbove },
          { x: px - 15 * scale, y: yBelow + 4 * scale },
          { x: px + 15 * scale, y: yBelow + 4 * scale },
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

    placedBoxes.push(chosenBox);

    if (isImportant) {
      const accent =
        actor.playerId === highlightedPlayerId
          ? '#FACC15'
          : actor.side === 'home'
            ? homePrimary
            : awayPrimary;
      ctx.fillStyle = 'rgba(7, 13, 20, 0.9)';
      ctx.fillRect(chosenBox.x1, chosenBox.y1, boxW, boxH);
      ctx.fillStyle = accent;
      ctx.fillRect(chosenBox.x1, chosenBox.y1, 2.5 * scale, boxH);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, chosenX + 1.1 * scale, chosenY + 0.3);
    } else {
      ctx.lineWidth = 2.6 * scale;
      ctx.strokeStyle = 'rgba(5, 16, 9, 0.9)';
      ctx.strokeText(label, chosenX, chosenY);
      ctx.fillStyle = 'rgba(248, 250, 252, 0.95)';
      ctx.fillText(label, chosenX, chosenY);
    }
  }

  ctx.restore();
}

// ============================================================================
// Patterned 2D Football with Altitude Lift, Ground Projection, Trail & Rebound
// ============================================================================

export function drawBroadcastBall(
  ctx: CanvasRenderingContext2D,
  vp: PitchViewport,
  ball: PitchBallState
) {
  const { px, py } = toPx(ball.x, ball.y, vp);
  const scale = clamp(vp.width / 880, 0.66, 1.18);

  ctx.save();

  // Bounce ripple on turf
  if (ball.bounceRipple && ball.bounceRipple.life > 0) {
    const bp = toPx(ball.bounceRipple.x, ball.bounceRipple.y, vp);
    const prog = 1 - ball.bounceRipple.life;
    ctx.strokeStyle = `rgba(255, 255, 255, ${(ball.bounceRipple.life * 0.56).toFixed(2)})`;
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.arc(bp.px, bp.py, (3.8 + prog * 13) * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Smooth aerodynamic trajectory ribbon
  if (ball.trail.length >= 2) {
    const isHighFlight = ball.state === 'in_flight_aerial' || ball.state === 'curving';
    for (let i = 1; i < ball.trail.length; i++) {
      const a = ball.trail[i - 1];
      const b = ball.trail[i];
      const pa = toPx(a.x, a.y, vp);
      const pb = toPx(b.x, b.y, vp);
      const liftA = a.z * 1.55 * scale;
      const liftB = b.z * 1.55 * scale;
      ctx.strokeStyle = isHighFlight
        ? `rgba(224, 242, 254, ${(b.alpha * 0.38).toFixed(2)})`
        : `rgba(255, 255, 255, ${(b.alpha * 0.34).toFixed(2)})`;
      ctx.lineWidth = (2.1 + (i / ball.trail.length) * 3.1) * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pa.px, pa.py - liftA);
      ctx.lineTo(pb.px, pb.py - liftB);
      ctx.stroke();
    }
  }

  const heightLift = ball.z * 1.6 * scale;
  const shadowScale = clamp(1 - ball.z * 0.025, 0.52, 1.0);
  const shadowAlpha = clamp(0.46 - ball.z * 0.02, 0.14, 0.46);
  const shadowOffsetX = (1.8 + ball.z * 0.65) * scale;
  const shadowOffsetY = (2.2 + ball.z * 0.44) * scale;

  // Ground shadow directly below projected arc
  ctx.fillStyle = `rgba(2, 10, 5, ${shadowAlpha.toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(
    px + shadowOffsetX,
    py + shadowOffsetY,
    5.4 * scale * shadowScale,
    4.2 * scale * shadowScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Subtle turf landing halo when ball is airborne in crosses/long balls
  if (ball.z > 2.2) {
    ctx.strokeStyle = `rgba(255, 255, 255, ${clamp(0.18 + ball.z * 0.012, 0.18, 0.36).toFixed(2)})`;
    ctx.lineWidth = 1.0 * scale;
    ctx.beginPath();
    ctx.arc(px, py, 4.4 * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  const ballR = 5.3 * scale * clamp(1 + ball.z * 0.038, 1, 1.42);
  const drawY = py - heightLift;

  const sphereGrad = ctx.createRadialGradient(
    px - ballR * 0.34,
    drawY - ballR * 0.34,
    ballR * 0.12,
    px,
    drawY,
    ballR
  );
  sphereGrad.addColorStop(0, '#FFFFFF');
  sphereGrad.addColorStop(0.68, '#EAEFF5');
  sphereGrad.addColorStop(1, '#94A3B8');

  ctx.fillStyle = sphereGrad;
  ctx.beginPath();
  ctx.arc(px, drawY, ballR, 0, Math.PI * 2);
  ctx.fill();

  // Rotating Pentagon Panels + Seam Lines
  ctx.save();
  ctx.beginPath();
  ctx.arc(px, drawY, ballR, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(px, drawY);
  ctx.rotate(ball.spin);

  ctx.strokeStyle = 'rgba(30, 41, 59, 0.45)';
  ctx.lineWidth = 0.7 * scale;
  ctx.fillStyle = '#0F172A';

  const pR = ballR * 0.34;
  ctx.beginPath();
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 - Math.PI * 0.5;
    const vx = Math.cos(a) * pR;
    const vy = Math.sin(a) * pR;
    if (k === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
  ctx.fill();

  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 - Math.PI * 0.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * pR, Math.sin(a) * pR);
    ctx.lineTo(Math.cos(a) * ballR * 0.85, Math.sin(a) * ballR * 0.85);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(Math.cos(a) * ballR * 0.88, Math.sin(a) * ballR * 0.88, pR * 0.78, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Crisp outer ball contrast rim
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = 1.0 * scale;
  ctx.beginPath();
  ctx.arc(px, drawY, ballR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

export function drawOnPitchEffectCue(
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
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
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
  } else if (cue.kind === 'tackle' || cue.kind === 'interception' || cue.kind === 'block') {
    const radius = (6 + cue.progress * 14) * scale;
    const alpha = clamp(1 - cue.progress, 0, 0.78);
    ctx.strokeStyle =
      cue.kind === 'block'
        ? `rgba(56, 189, 248, ${alpha.toFixed(2)})`
        : `rgba(52, 211, 153, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 1.9 * scale;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.stroke();
  } else if (cue.kind === 'save') {
    const radius = (6 + cue.progress * 15) * scale;
    const alpha = clamp(1 - cue.progress, 0, 0.85);
    ctx.strokeStyle = `rgba(250, 204, 21, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 2.0 * scale;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.stroke();
  } else if (cue.kind === 'substitution') {
    const radius = (8 + cue.progress * 14) * scale;
    const alpha = clamp(1 - cue.progress, 0, 0.85);
    ctx.strokeStyle = `rgba(52, 211, 153, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 2.1 * scale;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.stroke();
  } else if (cue.kind === 'tactic') {
    const radius = (10 + cue.progress * 18) * scale;
    const alpha = clamp(1 - cue.progress, 0, 0.7);
    ctx.strokeStyle = `rgba(250, 204, 21, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 1.8 * scale;
    ctx.setLineDash([4 * scale, 4 * scale]);
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
