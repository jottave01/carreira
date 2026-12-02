import React, { useState } from 'react';
import { Club } from '../../types/domain';
import { getContrastInk } from '../../design/tokens';
import { resolveClubLogoSlug } from '../../data/clubLogos';

interface ClubCrestProps {
  club?: Pick<Club, 'slug' | 'sigla' | 'nomeCurto' | 'corPrimaria' | 'corSecundaria' | 'corTerciaria' | 'padraoUniforme'> & {
    id?: string;
  };
  slug?: string;
  clubId?: string;
  name?: string;
  league?: string;
  cor1?: string;
  cor2?: string;
  size?: number;
  showPendingBadge?: boolean;
  className?: string;
}

/**
 * Loads /logos/{slug}.png when present in /public/logos/.
 * Automatically resolves legacy unprefixed slugs, external buyer IDs, and club names
 * to their official PNG file and falls back to an official-color SVG shield only if unavailable.
 */
export const ClubCrest: React.FC<ClubCrestProps> = React.memo(
  ({ club, slug: propSlug, clubId, name, league, cor1, cor2, size = 40, showPendingBadge = false, className = '' }) => {
    const slug = resolveClubLogoSlug({
      slug: club?.slug ?? propSlug,
      clubId: club?.id ?? clubId,
      name: club?.nomeCurto ?? name,
      league,
    });
    const [failedSlug, setFailedSlug] = useState<string | null>(null);
    const imgFailed = slug ? failedSlug === slug : true;

    const primary = club?.corPrimaria ?? cor1 ?? '#14532d';
    const secondary = club?.corSecundaria ?? cor2 ?? '#ffffff';
    const tertiary = club?.corTerciaria;
    const label = club?.sigla ?? (name ? name.slice(0, 3).toUpperCase() : 'CLB');
    const patternId = `crest_${slug || label}_${size}`.replace(/[^a-zA-Z0-9_]/g, '');

    if (slug && !imgFailed) {
      return (
        <div
          className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
          style={{ width: size, height: size }}
        >
          <img
            src={`/logos/${slug}.png`}
            alt={`Escudo ${club?.nomeCurto ?? name ?? label}`}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain drop-shadow-[0_1px_2px_rgba(0,0,0,0.22)]"
            onError={() => setFailedSlug(slug)}
          />
        </div>
      );
    }

    const ink = getContrastInk(primary);

    return (
      <div
        className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
        style={{ width: size, height: size }}
        title={club ? `${club.nomeCurto} (escudo provisório — logo pendente)` : name}
      >
        <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
          <defs>
            <clipPath id={patternId}>
              <path d="M32 4 L56 12 V32 C56 46 45 55 32 60 C19 55 8 46 8 32 V12 Z" />
            </clipPath>
          </defs>

          <g clipPath={`url(#${patternId})`}>
            <rect x="0" y="0" width="64" height="64" fill={primary} />
            {club?.padraoUniforme === 'vertical' && (
              <>
                <rect x="16" y="0" width="10" height="64" fill={secondary} />
                <rect x="38" y="0" width="10" height="64" fill={secondary} />
              </>
            )}
            {club?.padraoUniforme === 'horizontal' && (
              <>
                <rect x="0" y="16" width="64" height="10" fill={secondary} />
                <rect x="0" y="36" width="64" height="10" fill={secondary} />
              </>
            )}
            {club?.padraoUniforme === 'sash' && (
              <path d="M4 52 L52 4 L64 16 L16 64 Z" fill={secondary} />
            )}
            {club?.padraoUniforme === 'tricolor' && (
              <>
                <rect x="0" y="20" width="64" height="12" fill={secondary} />
                <rect x="0" y="32" width="64" height="10" fill={tertiary || '#111111'} />
              </>
            )}
            {(!club || club.padraoUniforme === 'solid') && (
              <path d="M8 12 L56 12 L32 34 Z" fill={secondary} fillOpacity={0.22} />
            )}
            {/* Center plaque for crisp monogram contrast */}
            <rect x="14" y="21" width="36" height="20" rx="5" fill={primary} fillOpacity={0.92} />
          </g>

          <path
            d="M32 4 L56 12 V32 C56 46 45 55 32 60 C19 55 8 46 8 32 V12 Z"
            fill="none"
            stroke={secondary === '#FFFFFF' ? '#D4A017' : secondary}
            strokeWidth="3"
          />
          <text
            x="32"
            y="35"
            textAnchor="middle"
            fill={ink}
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontSize="15"
            letterSpacing="0.5"
          >
            {label}
          </text>
        </svg>

        {showPendingBadge && (
          <span
            className="sr-only"
          >
            logo pendente
          </span>
        )}
      </div>
    );
  }
);
