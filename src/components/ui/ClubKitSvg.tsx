import React from 'react';
import { Club } from '../../types/domain';

interface ClubKitSvgProps {
  club: Pick<Club, 'sigla' | 'corPrimaria' | 'corSecundaria' | 'corTerciaria' | 'padraoUniforme'>;
  variant?: 'home' | 'away';
  size?: number;
  number?: string | number;
}

/**
 * Generates Home and Away football jerseys in crisp SVG directly from official club colors & patterns.
 */
export const ClubKitSvg: React.FC<ClubKitSvgProps> = React.memo(
  ({ club, variant = 'home', size = 84, number }) => {
    const isAway = variant === 'away';
    const base = isAway
      ? club.corSecundaria === '#111111' || club.corSecundaria === '#141414'
        ? '#F8FAFC'
        : club.corSecundaria
      : club.corPrimaria;
    const accent = isAway ? club.corPrimaria : club.corSecundaria;
    const third = club.corTerciaria || accent;
    const clipId = `kit_${club.sigla}_${variant}_${size}`;

    return (
      <svg viewBox="0 0 100 104" width={size} height={size} aria-label={`Uniforme ${variant === 'home' ? 'Titular' : 'Reserva'} ${club.sigla}`}>
        <defs>
          <clipPath id={clipId}>
            <path d="M30 12 L12 24 L4 44 L19 52 L25 38 V94 H75 V38 L81 52 L96 44 L88 24 L70 12 Q50 22 30 12 Z" />
          </clipPath>
        </defs>

        <g clipPath={`url(#${clipId})`}>
          <rect x="0" y="0" width="100" height="104" fill={base} />

          {!isAway && club.padraoUniforme === 'vertical' && (
            <>
              <rect x="28" y="0" width="10" height="104" fill={accent} />
              <rect x="46" y="0" width="10" height="104" fill={accent} />
              <rect x="64" y="0" width="10" height="104" fill={accent} />
            </>
          )}

          {!isAway && club.padraoUniforme === 'horizontal' && (
            <>
              <rect x="0" y="28" width="100" height="12" fill={accent} />
              <rect x="0" y="52" width="100" height="12" fill={accent} />
              <rect x="0" y="76" width="100" height="12" fill={accent} />
            </>
          )}

          {!isAway && club.padraoUniforme === 'sash' && (
            <path d="M18 96 L80 12 L94 22 L32 106 Z" fill={accent} />
          )}

          {!isAway && club.padraoUniforme === 'tricolor' && (
            <>
              <rect x="0" y="34" width="100" height="12" fill={accent} />
              <rect x="0" y="46" width="100" height="10" fill={third} />
            </>
          )}

          {isAway && (
            <>
              <rect x="0" y="42" width="100" height="8" fill={accent} fillOpacity={0.85} />
              <rect x="0" y="52" width="100" height="3" fill={third} fillOpacity={0.7} />
            </>
          )}

          {/* Collar & sleeve cuffs */}
          <path d="M30 12 Q50 26 70 12" fill="none" stroke={accent} strokeWidth="5" />
          <rect x="25" y="12" width="50" height="4" fill={accent} fillOpacity={0.2} />
        </g>

        <path
          d="M30 12 L12 24 L4 44 L19 52 L25 38 V94 H75 V38 L81 52 L96 44 L88 24 L70 12 Q50 22 30 12 Z"
          fill="none"
          stroke="rgba(17,24,20,0.22)"
          strokeWidth="2"
        />

        {number !== undefined && (
          <text
            x="50"
            y="64"
            textAnchor="middle"
            fill={base === '#FFFFFF' || base === '#F8FAFC' || base === '#D4A017' ? '#111814' : '#FFFFFF'}
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontSize="26"
            stroke="rgba(0,0,0,0.28)"
            strokeWidth="1"
          >
            {number}
          </text>
        )}
      </svg>
    );
  }
);
