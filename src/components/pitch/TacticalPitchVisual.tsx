import React, { useId } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Club } from '../../types/domain';

interface TacticalPitchBackgroundProps {
  /** 'full' = 4:5 vertical tactical pitch (Escalação 2D); 'compact' = 16:11 live match board */
  variant?: 'full' | 'compact';
}

/**
 * Broadcast-grade 2D stadium pitch SVG with mowed turf bands, subtle overhead floodlight
 * illumination, outer technical apron, crisp white markings, D-arcs, corner arcs, and goal nets.
 */
export const TacticalPitchBackground: React.FC<TacticalPitchBackgroundProps> = React.memo(
  ({ variant = 'full' }) => {
    const uid = useId().replace(/:/g, '');
    const isFull = variant === 'full';
    const W = 400;
    const H = isFull ? 500 : 300;
    const padX = isFull ? 18 : 16;
    const padY = isFull ? 20 : 14;
    const pitchW = W - padX * 2;
    const pitchH = H - padY * 2;
    const midY = H / 2;
    const stripes = isFull ? 12 : 8;
    const stripeH = pitchH / stripes;

    // Box geometry scaled proportionally to pitch dimensions
    const penW = isFull ? 210 : 186;
    const penH = isFull ? 76 : 48;
    const goalBoxW = isFull ? 106 : 92;
    const goalBoxH = isFull ? 28 : 18;
    const goalW = isFull ? 60 : 52;
    const goalDepth = isFull ? 11 : 8;
    const penSpotOffset = isFull ? 54 : 35;
    const centerR = isFull ? 46 : 34;
    const arcR = isFull ? 38 : 26;
    const cornerR = isFull ? 10 : 8;

    // D-arc chord geometry where circle centered at penalty spot intersects penalty box edge
    const arcDy = penH - penSpotOffset;
    const arcDx = Math.sqrt(Math.max(1, arcR * arcR - arcDy * arcDy));

    const penLeft = (W - penW) / 2;
    const goalBoxLeft = (W - goalBoxW) / 2;
    const goalLeft = (W - goalW) / 2;
    const topY = padY;
    const botY = H - padY;

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="absolute inset-0 w-full h-full pointer-events-none select-none"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          {/* Stadium overhead floodlight radial illumination */}
          <radialGradient id={`flood_${uid}`} cx="50%" cy="48%" r="65%">
            <stop offset="0%" stopColor="#4ADE80" stopOpacity="0.16" />
            <stop offset="55%" stopColor="#16A34A" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#04150B" stopOpacity="0.46" />
          </radialGradient>

          {/* Subtle cross-cut grass sheen */}
          <linearGradient id={`sheen_${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#052010" stopOpacity="0.22" />
            <stop offset="18%" stopColor="#FFFFFF" stopOpacity="0.03" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.06" />
            <stop offset="82%" stopColor="#FFFFFF" stopOpacity="0.03" />
            <stop offset="100%" stopColor="#052010" stopOpacity="0.22" />
          </linearGradient>

          {/* Goal net mesh pattern */}
          <pattern
            id={`net_${uid}`}
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 6 0 L 0 0 0 6"
              fill="none"
              stroke="rgba(255,255,255,0.38)"
              strokeWidth="0.65"
            />
          </pattern>

          {/* Clip for playable grass interior */}
          <clipPath id={`turf_${uid}`}>
            <rect x={padX} y={padY} width={pitchW} height={pitchH} rx="2" />
          </clipPath>
        </defs>

        {/* Outer stadium technical apron */}
        <rect x="0" y="0" width={W} height={H} fill="#0D3A1F" />
        <rect
          x="3"
          y="3"
          width={W - 6}
          height={H - 6}
          rx="10"
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="1"
        />

        {/* Mowed grass bands inside playable pitch */}
        <g clipPath={`url(#turf_${uid})`}>
          {Array.from({ length: stripes }).map((_, i) => (
            <rect
              key={i}
              x={padX}
              y={padY + i * stripeH}
              width={pitchW}
              height={stripeH + 0.5}
              fill={i % 2 === 0 ? '#156A36' : '#1B7D41'}
            />
          ))}
          {/* Subtle vertical mower lanes for realistic stadium turf depth */}
          {[0, 1, 2, 3, 4].map((col) => (
            <rect
              key={`v_${col}`}
              x={padX + col * (pitchW / 5)}
              y={padY}
              width={pitchW / 5}
              height={pitchH}
              fill={col % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.03)'}
            />
          ))}
          {/* Faint tactical thirds guide lines */}
          <line
            x1={padX}
            y1={padY + pitchH / 3}
            x2={W - padX}
            y2={padY + pitchH / 3}
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="1"
            strokeDasharray="4 6"
          />
          <line
            x1={padX}
            y1={padY + (pitchH * 2) / 3}
            x2={W - padX}
            y2={padY + (pitchH * 2) / 3}
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="1"
            strokeDasharray="4 6"
          />
        </g>

        {/* Lighting overlays */}
        <rect x="0" y="0" width={W} height={H} fill={`url(#sheen_${uid})`} />
        <rect x="0" y="0" width={W} height={H} fill={`url(#flood_${uid})`} />

        {/* Top & Bottom Goals with net texture */}
        <g>
          {/* Top Goal */}
          <rect
            x={goalLeft}
            y={topY - goalDepth}
            width={goalW}
            height={goalDepth}
            fill={`url(#net_${uid})`}
            stroke="rgba(255,255,255,0.85)"
            strokeWidth="1.6"
            rx="1.5"
          />
          {/* Bottom Goal */}
          <rect
            x={goalLeft}
            y={botY}
            width={goalW}
            height={goalDepth}
            fill={`url(#net_${uid})`}
            stroke="rgba(255,255,255,0.85)"
            strokeWidth="1.6"
            rx="1.5"
          />
        </g>

        {/* Crisp white pitch markings */}
        <g
          stroke="rgba(255,255,255,0.82)"
          strokeWidth={isFull ? '1.85' : '1.5'}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          {/* Outer boundary */}
          <rect x={padX} y={padY} width={pitchW} height={pitchH} />

          {/* Halfway line & center circle */}
          <line x1={padX} y1={midY} x2={W - padX} y2={midY} />
          <circle cx={W / 2} cy={midY} r={centerR} />
          <circle cx={W / 2} cy={midY} r={isFull ? 3.2 : 2.5} fill="rgba(255,255,255,0.9)" stroke="none" />

          {/* Top penalty & 6-yard boxes */}
          <rect x={penLeft} y={topY} width={penW} height={penH} />
          <rect x={goalBoxLeft} y={topY} width={goalBoxW} height={goalBoxH} />
          <circle cx={W / 2} cy={topY + penSpotOffset} r={isFull ? 2.6 : 2} fill="rgba(255,255,255,0.88)" stroke="none" />
          <path
            d={`M ${W / 2 - arcDx} ${topY + penH} A ${arcR} ${arcR} 0 0 0 ${W / 2 + arcDx} ${topY + penH}`}
          />

          {/* Bottom penalty & 6-yard boxes */}
          <rect x={penLeft} y={botY - penH} width={penW} height={penH} />
          <rect x={goalBoxLeft} y={botY - goalBoxH} width={goalBoxW} height={goalBoxH} />
          <circle cx={W / 2} cy={botY - penSpotOffset} r={isFull ? 2.6 : 2} fill="rgba(255,255,255,0.88)" stroke="none" />
          <path
            d={`M ${W / 2 - arcDx} ${botY - penH} A ${arcR} ${arcR} 0 0 1 ${W / 2 + arcDx} ${botY - penH}`}
          />

          {/* Four corner arcs */}
          <path d={`M ${padX + cornerR} ${topY} A ${cornerR} ${cornerR} 0 0 1 ${padX} ${topY + cornerR}`} />
          <path d={`M ${W - padX - cornerR} ${topY} A ${cornerR} ${cornerR} 0 0 0 ${W - padX} ${topY + cornerR}`} />
          <path d={`M ${padX} ${botY - cornerR} A ${cornerR} ${cornerR} 0 0 1 ${padX + cornerR} ${botY}`} />
          <path d={`M ${W - padX} ${botY - cornerR} A ${cornerR} ${cornerR} 0 0 0 ${W - padX - cornerR} ${botY}`} />
        </g>
      </svg>
    );
  }
);

function getRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0.25;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

interface PitchJerseyTokenProps {
  club: Pick<Club, 'sigla' | 'corPrimaria' | 'corSecundaria' | 'corTerciaria' | 'padraoUniforme'>;
  overall: number;
  positionLabel: string;
  playerShortName: string;
  isGoalkeeper?: boolean;
  fit?: 'ideal' | 'adaptado' | 'fora';
  fitTooltip?: string;
  isSelected?: boolean;
  isDropHint?: boolean;
  /** Compact variant for live match tactical board */
  compact?: boolean;
  /** Optional stamina percentage (0-100) rendered as slim bar beneath jersey */
  stamina?: number;
}

/**
 * Professional football uniform (jersey) player token for the 2D tactical pitch.
 * Renders the club's official kit pattern (or distinctive goalkeeper uniform) with
 * high-contrast OVR on the chest and a crisp broadcast nameplate showing position + name.
 */
export const PitchJerseyToken: React.FC<PitchJerseyTokenProps> = React.memo(
  ({
    club,
    overall,
    positionLabel,
    playerShortName,
    isGoalkeeper = false,
    fit = 'ideal',
    fitTooltip,
    isSelected = false,
    isDropHint = false,
    compact = false,
    stamina,
  }) => {
    const uid = useId().replace(/:/g, '');

    // Determine authentic jersey palette (goalkeeper gets distinct gold/amber kit unless club primary is already yellow)
    const clubIsYellow =
      club.corPrimaria.toUpperCase() === '#EAB308' ||
      club.corPrimaria.toUpperCase() === '#FACC15' ||
      club.corPrimaria.toUpperCase() === '#F59E0B';
    const primary = isGoalkeeper ? (clubIsYellow ? '#0EA5E9' : '#F59E0B') : club.corPrimaria;
    const secondary = isGoalkeeper ? '#14191D' : club.corSecundaria;
    const tertiary = isGoalkeeper ? '#FEF3C7' : club.corTerciaria || secondary;
    const pattern = isGoalkeeper ? 'solid' : club.padraoUniforme;

    // Pick crisp WCAG-compliant chest text & subtle outline stroke
    const baseLum = getRelativeLuminance(primary);
    const isLightShirt = baseLum > 0.56;
    const numberFill = isLightShirt ? '#0F1713' : '#FFFFFF';
    const numberStroke = isLightShirt ? 'rgba(255,255,255,0.85)' : 'rgba(5,12,8,0.82)';

    const jerseyPath =
      'M 21 7 L 9 14 L 2 28 L 13 33 L 17 24 L 17 55 Q 32 58 47 55 L 47 24 L 51 33 L 62 28 L 55 14 L 43 7 Q 32 14 21 7 Z';

    const widthClass = compact ? 'w-10 h-9 sm:w-11 sm:h-10' : 'w-11 h-10 sm:w-[54px] sm:h-[50px]';

    return (
      <div className="relative flex flex-col items-center select-none">
        {/* Sculpted Jersey Icon */}
        <div
          className={`relative flex items-center justify-center transition-transform duration-150 ${
            isSelected
              ? 'drop-shadow-[0_0_8px_rgba(255,255,255,0.95)]'
              : isDropHint
                ? 'drop-shadow-[0_0_6px_rgba(253,224,71,0.75)]'
                : 'drop-shadow-[0_4px_5px_rgba(0,0,0,0.52)]'
          }`}
        >
          <svg
            viewBox="0 0 64 60"
            className={`${widthClass} overflow-visible`}
            aria-hidden="true"
          >
            <defs>
              <clipPath id={`jclip_${uid}`}>
                <path d={jerseyPath} />
              </clipPath>
              {/* Soft 3D studio fabric shading */}
              <linearGradient id={`jshade_${uid}`} x1="15%" y1="0%" x2="88%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.26" />
                <stop offset="42%" stopColor="#FFFFFF" stopOpacity="0.03" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0.28" />
              </linearGradient>
              {/* Subtle torso fold highlight */}
              <linearGradient id={`jfold_${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#000000" stopOpacity="0.16" />
                <stop offset="28%" stopColor="#FFFFFF" stopOpacity="0.08" />
                <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0.0" />
                <stop offset="76%" stopColor="#000000" stopOpacity="0.05" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0.2" />
              </linearGradient>
            </defs>

            {/* Grounded turf shadow under uniform */}
            <ellipse cx="32" cy="57.5" rx="16" ry="2.6" fill="rgba(0,0,0,0.42)" />

            {/* Selection / out-of-position highlight halo behind jersey */}
            {isSelected && (
              <path
                d={jerseyPath}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="4.2"
                strokeLinejoin="round"
                opacity="0.95"
              />
            )}
            {!isSelected && fit === 'fora' && (
              <path
                d={jerseyPath}
                fill="none"
                stroke="#FBBF24"
                strokeWidth="3.2"
                strokeLinejoin="round"
                opacity="0.92"
              />
            )}

            {/* Jersey base & official club pattern */}
            <g clipPath={`url(#jclip_${uid})`}>
              <rect x="0" y="0" width="64" height="60" fill={primary} />

              {pattern === 'vertical' && (
                <>
                  <rect x="17" y="0" width="6.5" height="60" fill={secondary} />
                  <rect x="28.75" y="0" width="6.5" height="60" fill={secondary} />
                  <rect x="40.5" y="0" width="6.5" height="60" fill={secondary} />
                </>
              )}

              {pattern === 'horizontal' && (
                <>
                  <rect x="0" y="16" width="64" height="7.5" fill={secondary} />
                  <rect x="0" y="31" width="64" height="7.5" fill={secondary} />
                  <rect x="0" y="46" width="64" height="7.5" fill={secondary} />
                </>
              )}

              {pattern === 'sash' && (
                <path d="M 10 58 L 48 5 L 58 11 L 20 62 Z" fill={secondary} />
              )}

              {pattern === 'tricolor' && (
                <>
                  <rect x="0" y="21" width="64" height="8" fill={secondary} />
                  <rect x="0" y="29" width="64" height="6.5" fill={tertiary} />
                </>
              )}

              {isGoalkeeper && (
                <>
                  {/* Distinctive goalkeeper shoulder panels */}
                  <path d="M 0 12 L 21 7 L 19 18 L 0 24 Z" fill={secondary} opacity="0.22" />
                  <path d="M 64 12 L 43 7 L 45 18 L 64 24 Z" fill={secondary} opacity="0.22" />
                </>
              )}

              {/* Sleeve cuff trims */}
              <path d="M 2 27.5 L 13.5 32.8" stroke={secondary} strokeWidth="3.2" />
              <path d="M 62 27.5 L 50.5 32.8" stroke={secondary} strokeWidth="3.2" />

              {/* Athletic V/crew collar trim + inner neckline shadow */}
              <path
                d="M 20 6.5 Q 32 16 44 6.5"
                fill="none"
                stroke={secondary}
                strokeWidth="3.8"
                strokeLinecap="round"
              />
              <path
                d="M 23 7 Q 32 13 41 7"
                fill="#0A100D"
                opacity="0.38"
              />

              {/* Subtle 3D fabric lighting & fold contour */}
              <rect x="0" y="0" width="64" height="60" fill={`url(#jfold_${uid})`} />
              <rect x="0" y="0" width="64" height="60" fill={`url(#jshade_${uid})`} />

              {/* Subtle stitched chest contrast scrim for striped kits so OVR pops effortlessly */}
              {(pattern === 'vertical' || pattern === 'horizontal' || pattern === 'sash' || pattern === 'tricolor') && (
                <rect
                  x="19"
                  y="21"
                  width="26"
                  height="21"
                  rx="6"
                  fill={isLightShirt ? 'rgba(255,255,255,0.72)' : 'rgba(8,14,11,0.58)'}
                />
              )}
            </g>

            {/* Crisp outer silhouette seam */}
            <path
              d={jerseyPath}
              fill="none"
              stroke={isLightShirt ? 'rgba(15,23,19,0.55)' : 'rgba(255,255,255,0.34)'}
              strokeWidth="1.35"
              strokeLinejoin="round"
            />

            {/* Overall (OVR) printed cleanly on the jersey chest */}
            <text
              x="32"
              y="38.5"
              textAnchor="middle"
              fill={numberFill}
              stroke={numberStroke}
              strokeWidth="2.6"
              paintOrder="stroke"
              fontFamily="Barlow Condensed, ui-sans-serif, system-ui, sans-serif"
              fontWeight="800"
              fontSize={compact ? '19' : '21'}
              letterSpacing="-0.4"
            >
              {overall}
            </text>
          </svg>

          {/* Out-of-position warning badge pinned to shoulder */}
          {fit === 'fora' && (
            <span
              className="absolute -top-1 -right-1 w-4 h-4 sm:w-[18px] sm:h-[18px] rounded-full bg-amber-400 text-[#111814] flex items-center justify-center shadow border border-black/25"
              title={fitTooltip ?? 'Fora de posição'}
            >
              <AlertTriangle className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            </span>
          )}
        </div>

        {/* Optional stamina bar (used in live match tactical board) */}
        {typeof stamina === 'number' && (
          <div className="w-10 h-1 rounded-full bg-black/65 overflow-hidden mt-0.5 border border-white/10">
            <div
              className={`h-full ${
                stamina < 58 ? 'bg-red-500' : stamina < 74 ? 'bg-amber-400' : 'bg-emerald-400'
              }`}
              style={{ width: `${stamina}%` }}
            />
          </div>
        )}

        {/* Crisp Broadcast Nameplate: Position + Short Surname */}
        <div
          className={`mt-0.5 inline-flex items-center rounded-md overflow-hidden border shadow-[0_2px_6px_rgba(0,0,0,0.48)] ${
            isSelected
              ? 'bg-[#0C1912]/95 border-white/75'
              : 'bg-[#09130D]/88 border-white/18'
          }`}
        >
          <span
            className={`px-1 py-[1px] font-display font-extrabold uppercase tracking-tight leading-tight ${
              compact ? 'text-[7.5px]' : 'text-[8px] sm:text-[9px]'
            } ${
              isGoalkeeper
                ? 'bg-amber-400 text-[#111814]'
                : fit === 'fora'
                  ? 'bg-amber-400/90 text-[#111814]'
                  : 'bg-white/16 text-emerald-200'
            }`}
          >
            {positionLabel}
          </span>
          <span
            className={`px-1.5 py-[1px] text-white font-semibold truncate leading-tight ${
              compact
                ? 'text-[8.5px] max-w-[54px]'
                : 'text-[9px] sm:text-[10.5px] max-w-[60px] sm:max-w-[78px]'
            }`}
          >
            {playerShortName}
          </span>
        </div>
      </div>
    );
  }
);
