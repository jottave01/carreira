import React, { useId } from 'react';

export type Icon3DName =
  | 'home'
  | 'club'
  | 'market'
  | 'calendar'
  | 'trophy'
  | 'match'
  | 'gavel'
  | 'bell'
  | 'banknote'
  | 'wallet'
  | 'inbox'
  | 'history'
  | 'users'
  | 'clock'
  | 'settings'
  | 'admin'
  | 'target'
  | 'news'
  | 'trend_up'
  | 'trend_down'
  | 'stadium'
  | 'base'
  | 'staff'
  | 'medical'
  | 'ticket'
  | 'briefcase'
  | 'award'
  | 'eye';

interface Icon3DProps {
  name: Icon3DName;
  size?: number;
  className?: string;
  active?: boolean;
}

/**
 * Skeuomorphic UI icon set with realistic multi-material textures (brushed steel,
 * burnished gold, stitched leather, walnut wood, archival vellum, turf & sapphire glass),
 * top-left 135° studio key lighting, recessed inner bevels, and grounded rim contrast.
 */
export const Icon3D: React.FC<Icon3DProps> = React.memo(
  ({ name, size = 22, className = '', active = false }) => {
    const uid = useId().replace(/:/g, '');
    const id = (k: string) => `sk_${uid}_${k}`;

    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 select-none overflow-visible transition-transform duration-200 ${
          active
            ? 'scale-[1.04] drop-shadow-[0_2px_5px_rgba(0,0,0,0.42)]'
            : 'drop-shadow-[0_1.5px_2.5px_rgba(0,0,0,0.28)]'
        } ${className}`}
      >
        <defs>
          {/* Brushed Titanium / Machined Steel */}
          <linearGradient id={id('steel')} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="28%" stopColor="#E2E8F0" />
            <stop offset="68%" stopColor="#94A3B8" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>
          <linearGradient id={id('steelVertical')} x1="24" y1="4" x2="24" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F8FAFC" />
            <stop offset="52%" stopColor="#CBD5E1" />
            <stop offset="100%" stopColor="#64748B" />
          </linearGradient>

          {/* Anodized Gunmetal / Dark Slate */}
          <linearGradient id={id('gunmetal')} x1="6" y1="6" x2="42" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7C8EA6" />
            <stop offset="32%" stopColor="#475569" />
            <stop offset="76%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>

          {/* Burnished 18k Gold / Machined Brass */}
          <linearGradient id={id('gold')} x1="8" y1="5" x2="40" y2="43" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FEF9C3" />
            <stop offset="28%" stopColor="#FACC15" />
            <stop offset="65%" stopColor="#CA8A04" />
            <stop offset="100%" stopColor="#713F12" />
          </linearGradient>
          <linearGradient id={id('goldHorizontal')} x1="10" y1="24" x2="38" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A16207" />
            <stop offset="28%" stopColor="#FEF08A" />
            <stop offset="52%" stopColor="#EAB308" />
            <stop offset="82%" stopColor="#854D0E" />
            <stop offset="100%" stopColor="#CA8A04" />
          </linearGradient>

          {/* Walnut / Mahogany Hardwood */}
          <linearGradient id={id('wood')} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#D97706" />
            <stop offset="32%" stopColor="#92400E" />
            <stop offset="75%" stopColor="#5C2808" />
            <stop offset="100%" stopColor="#2F1304" />
          </linearGradient>

          {/* Full-Grain Saddle Leather */}
          <linearGradient id={id('leather')} x1="6" y1="8" x2="42" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#B4692A" />
            <stop offset="38%" stopColor="#7C3F13" />
            <stop offset="82%" stopColor="#4A240B" />
            <stop offset="100%" stopColor="#2B1406" />
          </linearGradient>

          {/* Natural Stadium Turf / British Racing Green Enamel */}
          <linearGradient id={id('turf')} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#34D399" />
            <stop offset="30%" stopColor="#10B981" />
            <stop offset="70%" stopColor="#047857" />
            <stop offset="100%" stopColor="#064E3B" />
          </linearGradient>
          <linearGradient id={id('turfDeep')} x1="8" y1="8" x2="40" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#059669" />
            <stop offset="55%" stopColor="#065F46" />
            <stop offset="100%" stopColor="#022C22" />
          </linearGradient>

          {/* Deep Lacquered Crimson */}
          <linearGradient id={id('crimson')} x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F87171" />
            <stop offset="30%" stopColor="#DC2626" />
            <stop offset="72%" stopColor="#991B1B" />
            <stop offset="100%" stopColor="#450A0A" />
          </linearGradient>

          {/* Sapphire Glass / Cobalt Enamel */}
          <linearGradient id={id('cobalt')} x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#93C5FD" />
            <stop offset="30%" stopColor="#2563EB" />
            <stop offset="72%" stopColor="#1E40AF" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>

          {/* Archival Vellum / Cream Paper */}
          <linearGradient id={id('vellum')} x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="58%" stopColor="#F1F5F9" />
            <stop offset="100%" stopColor="#CBD5E1" />
          </linearGradient>

          {/* Warm Ivory Dial */}
          <radialGradient id={id('dial')} cx="38%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="68%" stopColor="#F1F5F9" />
            <stop offset="100%" stopColor="#CBD5E1" />
          </radialGradient>

          {/* Sphere Football Highlight */}
          <radialGradient id={id('ball')} cx="34%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="48%" stopColor="#E2E8F0" />
            <stop offset="82%" stopColor="#94A3B8" />
            <stop offset="100%" stopColor="#475569" />
          </radialGradient>

          {/* Glass Sheen Overlay */}
          <linearGradient id={id('glassSheen')} x1="6" y1="6" x2="34" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="rgba(255,255,255,0.52)" />
            <stop offset="45%" stopColor="rgba(255,255,255,0.12)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </linearGradient>

          {/* Subtle Brushed Grain Pattern */}
          <pattern id={id('brushed')} width="8" height="4" patternUnits="userSpaceOnUse">
            <line x1="0" y1="1" x2="8" y2="1" stroke="rgba(255,255,255,0.12)" strokeWidth="0.6" />
            <line x1="0" y1="3" x2="8" y2="3" stroke="rgba(0,0,0,0.08)" strokeWidth="0.6" />
          </pattern>
        </defs>

        {name === 'home' && (
          <g>
            {/* Stone foundation plinth */}
            <rect x="8.5" y="38.5" width="31" height="4" rx="1.6" fill={`url(#${id('gunmetal')})`} stroke="rgba(15,23,42,0.55)" strokeWidth="0.8" />
            {/* Limestone / cream pavilion walls with side shade */}
            <path d="M10.5 21L24 9.5L37.5 21V39H10.5V21Z" fill={`url(#${id('vellum')})`} stroke="#475569" strokeWidth="1" />
            <path d="M24 9.5L37.5 21V39H24V9.5Z" fill="rgba(15,23,42,0.09)" />
            {/* Subtle horizontal stone masonry courses */}
            <line x1="11.5" y1="26" x2="36.5" y2="26" stroke="rgba(100,116,139,0.22)" strokeWidth="0.7" />
            <line x1="11.5" y1="32.5" x2="36.5" y2="32.5" stroke="rgba(100,116,139,0.22)" strokeWidth="0.7" />
            {/* Pitched slate-shingle roof with brushed brass trim */}
            <path
              d="M5.5 22.8L24 6.5L42.5 22.8C43.1 23.3 43.1 24.3 42.5 24.9L41 26.2C40.4 26.7 39.5 26.7 38.9 26.2L24 12.8L9.1 26.2C8.5 26.7 7.6 26.7 7 26.2L5.5 24.9C4.9 24.3 4.9 23.3 5.5 22.8Z"
              fill={`url(#${id('gunmetal')})`}
              stroke="#0F172A"
              strokeWidth="0.9"
            />
            <path d="M7.5 23.5L24 8.6L40.5 23.5" stroke={`url(#${id('gold')})`} strokeWidth="1.3" strokeLinecap="round" />
            {/* Carved oak door frame & door */}
            <rect x="18.5" y="25.5" width="11" height="13.5" rx="1.6" fill={`url(#${id('wood')})`} stroke="#2F1304" strokeWidth="0.9" />
            <rect x="20.2" y="27.2" width="7.6" height="10.2" rx="0.8" fill="none" stroke="rgba(255,248,220,0.28)" strokeWidth="0.7" />
            <circle cx="26.4" cy="32.8" r="1.1" fill={`url(#${id('gold')})`} />
            {/* Warm illuminated attic porthole */}
            <circle cx="24" cy="18.5" r="2.7" fill={`url(#${id('gold')})`} stroke="#475569" strokeWidth="0.9" />
            <circle cx="23.4" cy="17.8" r="1" fill="#FFFBEB" opacity="0.8" />
          </g>
        )}

        {name === 'club' && (
          <g>
            {/* Outer machined steel shield frame */}
            <path
              d="M24 4.5L41 11.2V23.8C41 34 33.6 41.3 24 44.3C14.4 41.3 7 34 7 23.8V11.2L24 4.5Z"
              fill={`url(#${id('steel')})`}
              stroke="#1E293B"
              strokeWidth="1.1"
            />
            {/* Recessed inner enamel escutcheon */}
            <path
              d="M24 7.4L38 13V23.6C38 32 31.8 38.2 24 41C16.2 38.2 10 32 10 23.6V13L24 7.4Z"
              fill={`url(#${id('cobalt')})`}
              stroke="#0F172A"
              strokeWidth="0.9"
            />
            {/* Vertical right half shading for 3D curvature */}
            <path
              d="M24 7.4L38 13V23.6C38 32 31.8 38.2 24 41V7.4Z"
              fill="rgba(15,23,42,0.24)"
            />
            {/* Diagonal glass lacquer sheen */}
            <path
              d="M24 7.4L10 13V22L31 10.2L24 7.4Z"
              fill={`url(#${id('glassSheen')})`}
            />
            {/* Corner steel rivets */}
            <circle cx="13.5" cy="15" r="1" fill={`url(#${id('steel')})`} />
            <circle cx="34.5" cy="15" r="1" fill={`url(#${id('steel')})`} />
            {/* Embossed 18k gold star */}
            <path
              d="M24 14.5L26.9 20.5L33.5 21.4L28.7 26L29.9 32.5L24 29.4L18.1 32.5L19.3 26L14.5 21.4L21.1 20.5L24 14.5Z"
              fill={`url(#${id('gold')})`}
              stroke="#713F12"
              strokeWidth="0.8"
              strokeLinejoin="round"
            />
          </g>
        )}

        {name === 'market' && (
          <g>
            {/* Outer milled brass rim */}
            <circle cx="24" cy="24" r="18.8" fill={`url(#${id('gold')})`} stroke="#451A03" strokeWidth="1.1" />
            <circle
              cx="24"
              cy="24"
              r="17.1"
              fill="none"
              stroke="rgba(113,63,18,0.48)"
              strokeWidth="1.1"
              strokeDasharray="1.8 1.8"
            />
            {/* Recessed emerald enamel face */}
            <circle cx="24" cy="24" r="15.2" fill={`url(#${id('turfDeep')})`} stroke="#022C22" strokeWidth="1" />
            <circle cx="24" cy="24" r="15.2" fill={`url(#${id('brushed')})`} opacity="0.55" />
            {/* Specular arc */}
            <path d="M12.5 16.2C16.2 10.4 24.4 8.3 31 11.2" stroke="rgba(255,255,255,0.48)" strokeWidth="1.5" strokeLinecap="round" />
            {/* Top gold transfer arrow */}
            <path
              d="M12.8 18H27.8L24.5 14.7C23.9 14.1 23.9 13.1 24.5 12.5C25.1 11.9 26.1 11.9 26.7 12.5L33 18.8C33.6 19.4 33.6 20.4 33 21L26.7 27.3C26.1 27.9 25.1 27.9 24.5 27.3C23.9 26.7 23.9 25.7 24.5 25.1L27.8 21.8H12.8C11.9 21.8 11.2 21.1 11.2 20.2V19.6C11.2 18.7 11.9 18 12.8 18Z"
              fill={`url(#${id('gold')})`}
              stroke="#451A03"
              strokeWidth="0.7"
            />
            {/* Bottom brushed steel counter arrow */}
            <path
              d="M35.2 30H20.2L23.5 33.3C24.1 33.9 24.1 34.9 23.5 35.5C22.9 36.1 21.9 36.1 21.3 35.5L15 29.2C14.4 28.6 14.4 27.6 15 27L21.3 20.7C21.9 20.1 22.9 20.1 23.5 20.7C24.1 21.3 24.1 22.3 23.5 22.9L20.2 26.2H35.2C36.1 26.2 36.8 26.9 36.8 27.8V28.4C36.8 29.3 36.1 30 35.2 30Z"
              fill={`url(#${id('steel')})`}
              stroke="#0F172A"
              strokeWidth="0.7"
            />
          </g>
        )}

        {name === 'calendar' && (
          <g>
            {/* Dark gunmetal desk chassis */}
            <rect x="7" y="11.5" width="34" height="31" rx="5.5" fill={`url(#${id('gunmetal')})`} stroke="#0F172A" strokeWidth="1" />
            {/* Stacked paper pad with bottom page depth */}
            <rect x="8.8" y="13" width="30.4" height="27.2" rx="4" fill="#CBD5E1" />
            <rect x="8.8" y="12.5" width="30.4" height="25.8" rx="3.8" fill={`url(#${id('vellum')})`} stroke="#94A3B8" strokeWidth="0.7" />
            {/* Lacquered crimson leather header */}
            <path d="M8.8 16.5C8.8 14.3 10.6 12.5 12.8 12.5H35.2C37.4 12.5 39.2 14.3 39.2 16.5V20.5H8.8V16.5Z" fill={`url(#${id('crimson')})`} stroke="#450A0A" strokeWidth="0.7" />
            <line x1="9.8" y1="13.8" x2="38.2" y2="13.8" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
            {/* Twin machined chrome binding rings */}
            <rect x="14.5" y="6.5" width="4" height="9" rx="2" fill={`url(#${id('steel')})`} stroke="#334155" strokeWidth="0.8" />
            <rect x="29.5" y="6.5" width="4" height="9" rx="2" fill={`url(#${id('steel')})`} stroke="#334155" strokeWidth="0.8" />
            {/* Recessed engraved day tiles */}
            <rect x="12.5" y="23.5" width="6" height="5.2" rx="1.2" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="0.7" />
            <rect x="21" y="23.5" width="6" height="5.2" rx="1.2" fill={`url(#${id('turf')})`} stroke="#064E3B" strokeWidth="0.7" />
            <rect x="29.5" y="23.5" width="6" height="5.2" rx="1.2" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="0.7" />
            <rect x="12.5" y="30.8" width="6" height="5.2" rx="1.2" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="0.7" />
            <rect x="21" y="30.8" width="6" height="5.2" rx="1.2" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="0.7" />
            <rect x="29.5" y="30.8" width="6" height="5.2" rx="1.2" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.7" />
          </g>
        )}

        {name === 'trophy' && (
          <g>
            {/* Sculpted handles with metallic rim */}
            <path d="M13.5 10.5H8C7 10.5 6.2 11.3 6.2 12.3V16.8C6.2 21.5 9.8 25 14.5 25.2" stroke={`url(#${id('gold')})`} strokeWidth="3.4" strokeLinecap="round" />
            <path d="M13.5 10.5H8C7 10.5 6.2 11.3 6.2 12.3V16.8C6.2 21.5 9.8 25 14.5 25.2" stroke="#713F12" strokeWidth="0.8" strokeLinecap="round" opacity="0.55" />
            <path d="M34.5 10.5H40C41 10.5 41.8 11.3 41.8 12.3V16.8C41.8 21.5 38.2 25 33.5 25.2" stroke={`url(#${id('gold')})`} strokeWidth="3.4" strokeLinecap="round" />
            <path d="M34.5 10.5H40C41 10.5 41.8 11.3 41.8 12.3V16.8C41.8 21.5 38.2 25 33.5 25.2" stroke="#713F12" strokeWidth="0.8" strokeLinecap="round" opacity="0.55" />
            {/* Turned stem & collar */}
            <rect x="20.8" y="29" width="6.4" height="7" rx="1" fill={`url(#${id('goldHorizontal')})`} stroke="#713F12" strokeWidth="0.8" />
            <ellipse cx="24" cy="31.5" rx="5" ry="1.6" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.7" />
            {/* Mahogany pedestal with engraved brass plaque */}
            <path d="M14.5 36.2H33.5L35.5 42H12.5L14.5 36.2Z" fill={`url(#${id('wood')})`} stroke="#2F1304" strokeWidth="0.9" />
            <rect x="18" y="37.8" width="12" height="2.6" rx="0.7" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.5" />
            {/* Main gold chalice with vertical specular metallic shading */}
            <path d="M12.5 7.5H35.5V19C35.5 25.6 30.4 30.8 24 30.8C17.6 30.8 12.5 25.6 12.5 19V7.5Z" fill={`url(#${id('goldHorizontal')})`} stroke="#713F12" strokeWidth="1" />
            {/* Chalice lip rim */}
            <rect x="11.5" y="6.5" width="25" height="2.8" rx="1.4" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.8" />
            {/* Crisp metallic specular highlight line */}
            <path d="M16.5 11.5C16.5 11.5 17 21.2 19.2 25.5" stroke="#FEFCE8" strokeWidth="2" strokeLinecap="round" opacity="0.75" />
          </g>
        )}

        {name === 'match' && (
          <g>
            {/* Realistic spherical leather match ball */}
            <circle cx="22.5" cy="23" r="16.8" fill={`url(#${id('ball')})`} stroke="#334155" strokeWidth="1.1" />
            {/* Recessed pentagon panels & seam lines */}
            <path d="M22.5 11.5L28.5 15.8L26.2 22.8H18.8L16.5 15.8L22.5 11.5Z" fill={`url(#${id('gunmetal')})`} stroke="#0F172A" strokeWidth="0.9" />
            <path d="M22.5 11.5V6.5M28.5 15.8L35 13.5M16.5 15.8L10 13.5M18.8 22.8L14.5 29M26.2 22.8L30.5 29" stroke="#475569" strokeWidth="1.2" strokeLinecap="round" />
            <path d="M8.5 18.5L12.8 21.4L11.8 27.6L7 25.4" fill={`url(#${id('gunmetal')})`} />
            <path d="M36.5 18.5L32.2 21.4L33.2 27.6L38 25.4" fill={`url(#${id('gunmetal')})`} />
            <path d="M13 33.5L17.5 31.2L22.5 34.5L22.5 39" stroke="#475569" strokeWidth="1.1" strokeLinecap="round" />
            {/* Soft specular highlight on upper left */}
            <ellipse cx="16.5" cy="14" rx="4.2" ry="2.2" transform="rotate(-28 16.5 14)" fill="rgba(255,255,255,0.45)" />
            {/* Machined steel & emerald live broadcast play badge */}
            <circle cx="34.5" cy="34" r="8.2" fill={`url(#${id('steel')})`} stroke="#0F172A" strokeWidth="0.9" />
            <circle cx="34.5" cy="34" r="6.3" fill={`url(#${id('turf')})`} stroke="#064E3B" strokeWidth="0.7" />
            <path d="M32.6 30.6L38.2 34L32.6 37.4V30.6Z" fill="#FFFFFF" stroke="#064E3B" strokeWidth="0.5" strokeLinejoin="round" />
          </g>
        )}

        {name === 'gavel' && (
          <g>
            {/* Turned walnut sounding block with inlaid brass collar */}
            <rect x="11" y="35.5" width="26" height="6" rx="2.5" fill={`url(#${id('wood')})`} stroke="#2F1304" strokeWidth="0.9" />
            <rect x="13" y="33.5" width="22" height="3.2" rx="1.4" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.7" />
            {/* Angled walnut & brass gavel */}
            <g transform="rotate(-36 22 20)">
              <rect x="19.8" y="20" width="4.8" height="20" rx="2.2" fill={`url(#${id('wood')})`} stroke="#2F1304" strokeWidth="0.9" />
              <line x1="21.4" y1="22" x2="21.4" y2="38" stroke="rgba(255,248,220,0.28)" strokeWidth="0.9" strokeLinecap="round" />
              {/* Turned wooden barrel */}
              <rect x="10.5" y="9" width="23" height="12.5" rx="3.5" fill={`url(#${id('wood')})`} stroke="#2F1304" strokeWidth="0.9" />
              {/* Brass hammered ferrules */}
              <rect x="9.5" y="8.5" width="5.2" height="13.5" rx="2" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.8" />
              <rect x="29.3" y="8.5" width="5.2" height="13.5" rx="2" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.8" />
              <line x1="15.5" y1="11.8" x2="28.5" y2="11.8" stroke="rgba(255,248,220,0.52)" strokeWidth="1.3" strokeLinecap="round" />
            </g>
          </g>
        )}

        {name === 'bell' && (
          <g>
            {/* Inner bronze shadow cavity & clapper */}
            <ellipse cx="24" cy="35.2" rx="12" ry="2.8" fill="#451A03" />
            <circle cx="24" cy="38.2" r="3.8" fill={`url(#${id('steel')})`} stroke="#334155" strokeWidth="0.8" />
            {/* Crown suspension lug */}
            <circle cx="24" cy="8.2" r="3" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.9" />
            {/* Cast brass bell dome */}
            <path
              d="M12.5 23.5C12.5 15.2 17.5 10 24 10C30.5 10 35.5 15.2 35.5 23.5V30L39.6 34.4C40.2 35 39.8 36 38.9 36H9.1C8.2 36 7.8 35 8.4 34.4L12.5 30V23.5Z"
              fill={`url(#${id('goldHorizontal')})`}
              stroke="#713F12"
              strokeWidth="1"
            />
            {/* Flared bell rim lip */}
            <rect x="8.5" y="33.5" width="31" height="2.8" rx="1.4" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.7" />
            {/* Specular highlight band on left shoulder */}
            <path d="M16 21C16.4 16.2 18.4 13.5 21 12.6" stroke="#FEFCE8" strokeWidth="2.1" strokeLinecap="round" opacity="0.78" />
          </g>
        )}

        {name === 'banknote' && (
          <g>
            {/* Bottom stacked bill edge */}
            <rect x="6" y="16.5" width="36" height="21" rx="3.5" fill={`url(#${id('turfDeep')})`} stroke="#022C22" strokeWidth="0.9" />
            {/* Top engraved currency note */}
            <rect x="6" y="12" width="36" height="21" rx="3.5" fill={`url(#${id('turf')})`} stroke="#064E3B" strokeWidth="1" />
            <rect x="6" y="12" width="36" height="21" rx="3.5" fill={`url(#${id('brushed')})`} opacity="0.45" />
            {/* Guilloche border */}
            <rect x="9" y="15" width="30" height="15" rx="1.8" stroke="rgba(255,255,255,0.55)" strokeWidth="1.1" strokeDasharray="2 1" />
            {/* Paper currency strap band */}
            <rect x="19" y="11.5" width="10" height="26.5" rx="1.2" fill={`url(#${id('vellum')})`} stroke="#64748B" strokeWidth="0.8" />
            {/* Embossed gold seal */}
            <circle cx="24" cy="22.5" r="4.2" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.8" />
            <circle cx="24" cy="22.5" r="2.2" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="0.7" />
          </g>
        )}

        {name === 'wallet' && (
          <g>
            {/* Tucked treasury banknote peeking out top */}
            <rect x="10.5" y="8.5" width="24" height="9" rx="2.2" fill={`url(#${id('turf')})`} stroke="#064E3B" strokeWidth="0.9" />
            <line x1="13" y1="11" x2="32" y2="11" stroke="rgba(255,255,255,0.4)" strokeWidth="0.9" />
            {/* Stitched full-grain leather wallet body */}
            <rect x="6.5" y="13.5" width="34" height="26" rx="5" fill={`url(#${id('leather')})`} stroke="#2B1406" strokeWidth="1.1" />
            <rect
              x="9"
              y="16"
              width="29"
              height="21"
              rx="3.4"
              fill="none"
              stroke="rgba(254,243,199,0.42)"
              strokeWidth="0.9"
              strokeDasharray="2 1.8"
            />
            {/* Leather clasp tongue + machined brass snap button */}
            <rect x="26.5" y="21.5" width="16" height="9.5" rx="4.5" fill={`url(#${id('leather')})`} stroke="#2B1406" strokeWidth="1" />
            <circle cx="31.8" cy="26.2" r="3" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.8" />
            <circle cx="31.2" cy="25.6" r="0.9" fill="#FEFCE8" opacity="0.75" />
          </g>
        )}

        {name === 'inbox' && (
          <g>
            {/* Cream wax-sealed envelope resting in tray */}
            <rect x="14.5" y="6.5" width="19" height="14" rx="2" fill={`url(#${id('vellum')})`} stroke="#64748B" strokeWidth="0.9" />
            <path d="M15.5 8L24 14.5L32.5 8" stroke="#64748B" strokeWidth="1.2" strokeLinecap="round" />
            <circle cx="24" cy="14" r="2.2" fill={`url(#${id('crimson')})`} stroke="#450A0A" strokeWidth="0.6" />
            {/* Brushed steel tray cavity */}
            <path d="M9 21L13.5 11.5H15V22H33V11.5H34.5L39 21V37C39 39 37.4 40.5 35.4 40.5H12.6C10.6 40.5 9 39 9 37V21Z" fill={`url(#${id('gunmetal')})`} stroke="#0F172A" strokeWidth="1" />
            {/* Brushed metallic front lip */}
            <path
              d="M9 24.5H17.2C18.1 24.5 18.9 25 19.3 25.8C20.2 27.6 22 28.8 24 28.8C26 28.8 27.8 27.6 28.7 25.8C29.1 25 29.9 24.5 30.8 24.5H39V37C39 39 37.4 40.5 35.4 40.5H12.6C10.6 40.5 9 39 9 37V24.5Z"
              fill={`url(#${id('steel')})`}
              stroke="#1E293B"
              strokeWidth="0.9"
            />
            <rect x="14" y="34" width="20" height="2.4" rx="1.2" fill={`url(#${id('cobalt')})`} opacity="0.85" />
          </g>
        )}

        {name === 'history' && (
          <g>
            {/* Machined brushed steel bezel for crisp legibility on light and dark tabs */}
            <circle cx="24" cy="24" r="16.8" fill={`url(#${id('steel')})`} stroke="#1E293B" strokeWidth="1.1" />
            <circle cx="24" cy="24" r="14.2" fill={`url(#${id('gunmetal')})`} />
            {/* Ivory dial face */}
            <circle cx="24" cy="24" r="12.6" fill={`url(#${id('dial')})`} stroke="#475569" strokeWidth="0.8" />
            {/* Dial tick marks */}
            <line x1="24" y1="13" x2="24" y2="15.4" stroke="#1E293B" strokeWidth="1.6" strokeLinecap="round" />
            <line x1="24" y1="32.6" x2="24" y2="35" stroke="#1E293B" strokeWidth="1.6" strokeLinecap="round" />
            <line x1="13" y1="24" x2="15.4" y2="24" stroke="#1E293B" strokeWidth="1.6" strokeLinecap="round" />
            <line x1="32.6" y1="24" x2="35" y2="24" stroke="#1E293B" strokeWidth="1.6" strokeLinecap="round" />
            {/* Hands */}
            <path d="M24 16V24L29.6 27.4" stroke="#0F172A" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="24" cy="24" r="2.2" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.7" />
            {/* Burnished gold rewind indicator */}
            <path d="M12.2 10L7.2 14.8L12.5 19" stroke="#713F12" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" opacity="0.45" />
            <path d="M12.2 10L7.2 14.8L12.5 19" stroke={`url(#${id('gold')})`} strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}

        {name === 'users' && (
          <g>
            {/* Secondary figure in brushed steel/cobalt */}
            <circle cx="32.2" cy="17" r="5.3" fill={`url(#${id('steel')})`} stroke="#1E293B" strokeWidth="0.9" />
            <path d="M24.2 35.5C24.2 29.5 27.6 25.8 32.5 25.8C37.4 25.8 40.8 29.5 40.8 35.5V38.5H24.2V35.5Z" fill={`url(#${id('cobalt')})`} stroke="#0F172A" strokeWidth="0.9" />
            {/* Primary manager bust in brushed gold/turf suit */}
            <circle cx="18.8" cy="15.5" r="6.8" fill={`url(#${id('steel')})`} stroke="#1E293B" strokeWidth="1" />
            <path d="M7.5 36.8C7.5 29.4 12.4 25 18.8 25C25.2 25 30.1 29.4 30.1 36.8V40H7.5V36.8Z" fill={`url(#${id('turfDeep')})`} stroke="#022C22" strokeWidth="1" />
            {/* Crisp shirt collar & tie detail */}
            <path d="M15.8 25.3L18.8 30.5L21.8 25.3" fill={`url(#${id('vellum')})`} stroke="#475569" strokeWidth="0.7" />
            <path d="M18.8 27.2L17.6 33.5L18.8 35L20 33.5L18.8 27.2Z" fill={`url(#${id('gold')})`} />
          </g>
        )}

        {name === 'clock' && (
          <g>
            {/* Watch crown stem */}
            <rect x="21.2" y="4.2" width="5.6" height="3.5" rx="1.2" fill={`url(#${id('steel')})`} stroke="#1E293B" strokeWidth="0.8" />
            {/* Machined steel bezel */}
            <circle cx="24" cy="24.5" r="17.2" fill={`url(#${id('steel')})`} stroke="#1E293B" strokeWidth="1.1" />
            {/* Ivory chronometer dial */}
            <circle cx="24" cy="24.5" r="13.8" fill={`url(#${id('dial')})`} stroke="#334155" strokeWidth="1" />
            {/* Hour markers */}
            <line x1="24" y1="12.8" x2="24" y2="15.4" stroke="#0F172A" strokeWidth="1.8" strokeLinecap="round" />
            <line x1="24" y1="33.6" x2="24" y2="36.2" stroke="#0F172A" strokeWidth="1.8" strokeLinecap="round" />
            <line x1="12.3" y1="24.5" x2="14.9" y2="24.5" stroke="#0F172A" strokeWidth="1.8" strokeLinecap="round" />
            <line x1="33.1" y1="24.5" x2="35.7" y2="24.5" stroke="#0F172A" strokeWidth="1.8" strokeLinecap="round" />
            {/* Machined hands */}
            <path d="M24 15.8V24.5L30.8 28" stroke="#0F172A" strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round" />
            {/* Crimson center jewel */}
            <circle cx="24" cy="24.5" r="2.3" fill={`url(#${id('crimson')})`} stroke="#450A0A" strokeWidth="0.7" />
            {/* Crystal lens reflection */}
            <path d="M14 17C17.6 12.2 24.4 11 30.2 13.6" stroke="rgba(255,255,255,0.72)" strokeWidth="1.4" strokeLinecap="round" />
          </g>
        )}

        {name === 'settings' && (
          <g>
            {/* CNC-machined titanium gear */}
            <path
              d="M21.2 7H26.8L28 11.4C29.4 11.8 30.7 12.4 31.9 13.1L35.8 10.8L39.7 14.7L37.4 18.6C38.1 19.8 38.7 21.1 39.1 22.5L43.5 23.7V29.3L39.1 30.5C38.7 31.9 38.1 33.2 37.4 34.4L39.7 38.3L35.8 42.2L31.9 39.9C30.7 40.6 29.4 41.2 28 41.6L26.8 46H21.2L20 41.6C18.6 41.2 17.3 40.6 16.1 39.9L12.2 42.2L8.3 38.3L10.6 34.4C9.9 33.2 9.3 31.9 8.9 30.5L4.5 29.3V23.7L8.9 22.5C9.3 21.1 9.9 19.8 10.6 18.6L8.3 14.7L12.2 10.8L16.1 13.1C17.3 12.4 18.6 11.8 20 11.4L21.2 7Z"
              transform="scale(0.88) translate(3.3 1.2)"
              fill={`url(#${id('steel')})`}
              stroke="#1E293B"
              strokeWidth="1.15"
              strokeLinejoin="round"
            />
            {/* Dark recessed inner collar */}
            <circle cx="24" cy="24" r="9.4" fill={`url(#${id('gunmetal')})`} stroke="#0F172A" strokeWidth="0.9" />
            {/* Cobalt anodized bearing race */}
            <circle cx="24" cy="24" r="6.2" fill={`url(#${id('cobalt')})`} stroke="#0F172A" strokeWidth="0.8" />
            {/* Center axle cap */}
            <circle cx="24" cy="24" r="3.1" fill={`url(#${id('steel')})`} stroke="#334155" strokeWidth="0.7" />
          </g>
        )}

        {name === 'admin' && (
          <g>
            {/* Brushed dark gunmetal hardware console */}
            <rect x="6.5" y="8" width="35" height="32" rx="6" fill={`url(#${id('gunmetal')})`} stroke="#0F172A" strokeWidth="1.1" />
            <rect x="8.5" y="10" width="31" height="28" rx="4.2" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="0.8" />
            {/* Corner chassis screws */}
            <circle cx="10.2" cy="11.7" r="0.9" fill="#94A3B8" />
            <circle cx="37.8" cy="11.7" r="0.9" fill="#94A3B8" />
            <circle cx="10.2" cy="36.3" r="0.9" fill="#94A3B8" />
            <circle cx="37.8" cy="36.3" r="0.9" fill="#94A3B8" />
            {/* Recessed fader tracks */}
            <rect x="12.5" y="15.2" width="23" height="3" rx="1.5" fill="#020617" stroke="rgba(255,255,255,0.12)" strokeWidth="0.6" />
            <rect x="12.5" y="22.8" width="23" height="3" rx="1.5" fill="#020617" stroke="rgba(255,255,255,0.12)" strokeWidth="0.6" />
            <rect x="12.5" y="30.4" width="23" height="3" rx="1.5" fill="#020617" stroke="rgba(255,255,255,0.12)" strokeWidth="0.6" />
            {/* Machined metallic fader knobs */}
            <circle cx="19.5" cy="16.7" r="3.6" fill={`url(#${id('turf')})`} stroke="#022C22" strokeWidth="0.8" />
            <circle cx="18.7" cy="15.8" r="1.1" fill="rgba(255,255,255,0.55)" />
            <circle cx="29.5" cy="24.3" r="3.6" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.8" />
            <circle cx="28.7" cy="23.4" r="1.1" fill="rgba(255,255,255,0.55)" />
            <circle cx="21" cy="31.9" r="3.6" fill={`url(#${id('steel')})`} stroke="#1E293B" strokeWidth="0.8" />
            <circle cx="20.2" cy="31" r="1.1" fill="rgba(255,255,255,0.75)" />
          </g>
        )}

        {name === 'target' && (
          <g>
            {/* Outer steel target rim */}
            <circle cx="24" cy="24" r="17.5" fill={`url(#${id('steel')})`} stroke="#1E293B" strokeWidth="1" />
            {/* Concentric enameled crimson & ivory rings */}
            <circle cx="24" cy="24" r="15.2" fill={`url(#${id('crimson')})`} stroke="#450A0A" strokeWidth="0.7" />
            <circle cx="24" cy="24" r="10.4" fill={`url(#${id('dial')})`} stroke="#94A3B8" strokeWidth="0.7" />
            <circle cx="24" cy="24" r="6" fill={`url(#${id('crimson')})`} stroke="#450A0A" strokeWidth="0.6" />
            <circle cx="24" cy="24" r="2.4" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.5" />
            {/* Precision steel dart pinned into bullseye */}
            <path d="M25.2 22.8L39.5 8.5" stroke="#0F172A" strokeWidth="3.6" strokeLinecap="round" opacity="0.3" />
            <path d="M24.5 23.5L39 9" stroke={`url(#${id('steel')})`} strokeWidth="2.6" strokeLinecap="round" />
            <path d="M35 8.5L39.5 8.5L39.5 13L36 12Z" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.6" />
          </g>
        )}

        {name === 'news' && (
          <g>
            {/* Secondary folded newspaper sheet behind */}
            <rect x="10.5" y="12" width="31" height="28" rx="3.5" fill="#CBD5E1" stroke="#64748B" strokeWidth="0.8" />
            {/* Primary cream archival broadsheet */}
            <rect x="7" y="8.5" width="31" height="29.5" rx="3.5" fill={`url(#${id('vellum')})`} stroke="#475569" strokeWidth="1" />
            {/* Ink masthead bar */}
            <rect x="10.8" y="12.5" width="23.4" height="5.8" rx="1.2" fill={`url(#${id('gunmetal')})`} />
            <line x1="13" y1="15.4" x2="29" y2="15.4" stroke={`url(#${id('gold')})`} strokeWidth="1.4" strokeLinecap="round" />
            {/* Framed match photo block */}
            <rect x="10.8" y="21" width="11.5" height="11.5" rx="1.4" fill={`url(#${id('turf')})`} stroke="#064E3B" strokeWidth="0.8" />
            <circle cx="16.5" cy="26.8" r="2.8" fill="rgba(255,255,255,0.85)" />
            {/* Crisp printed ink column lines */}
            <rect x="24.5" y="21.5" width="9.7" height="2" rx="1" fill="#334155" />
            <rect x="24.5" y="25.8" width="9.7" height="2" rx="1" fill="#64748B" />
            <rect x="24.5" y="30.1" width="7.2" height="2" rx="1" fill="#94A3B8" />
          </g>
        )}

        {name === 'trend_up' && (
          <g>
            {/* Machined metallic baseline */}
            <rect x="6.5" y="39" width="35" height="3.2" rx="1.6" fill={`url(#${id('gunmetal')})`} stroke="#0F172A" strokeWidth="0.7" />
            {/* Chamfered beveled bars */}
            <rect x="8.5" y="29" width="7.5" height="10" rx="1.6" fill={`url(#${id('turfDeep')})`} stroke="#022C22" strokeWidth="0.8" />
            <rect x="20" y="23.5" width="7.5" height="15.5" rx="1.6" fill={`url(#${id('turf')})`} stroke="#064E3B" strokeWidth="0.8" />
            <rect x="31.5" y="17.5" width="7.5" height="21.5" rx="1.6" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.8" />
            {/* Brushed steel growth trend arrow cleanly above bars */}
            <path d="M9.5 21L20.5 12.5L26.8 16L37.5 6.8" stroke="#0F172A" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" opacity="0.35" />
            <path d="M9.5 20L20.5 11.5L26.8 15L37.5 5.8" stroke={`url(#${id('steel')})`} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M32 5.8H38V11.8" stroke={`url(#${id('steel')})`} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}

        {name === 'trend_down' && (
          <g>
            {/* Machined metallic baseline */}
            <rect x="6.5" y="39" width="35" height="3.2" rx="1.6" fill={`url(#${id('gunmetal')})`} stroke="#0F172A" strokeWidth="0.7" />
            {/* Descending crimson/bronze chamfered bars */}
            <rect x="8.5" y="17.5" width="7.5" height="21.5" rx="1.6" fill={`url(#${id('crimson')})`} stroke="#450A0A" strokeWidth="0.8" />
            <rect x="20" y="23.5" width="7.5" height="15.5" rx="1.6" fill={`url(#${id('crimson')})`} stroke="#450A0A" strokeWidth="0.8" opacity="0.9" />
            <rect x="31.5" y="29" width="7.5" height="10" rx="1.6" fill={`url(#${id('wood')})`} stroke="#2F1304" strokeWidth="0.8" />
            {/* Brushed steel downward arrow cleanly above bars */}
            <path d="M10 8L21.5 16L27 12.5L38 21.5" stroke="#0F172A" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" opacity="0.35" />
            <path d="M10 7L21.5 15L27 11.5L38 20.5" stroke={`url(#${id('steel')})`} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M32.5 20.5H38.5V14.5" stroke={`url(#${id('steel')})`} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}

        {name === 'stadium' && (
          <g>
            {/* Floodlight stanchions */}
            <rect x="11" y="6.5" width="2.8" height="9" rx="1" fill={`url(#${id('steel')})`} stroke="#334155" strokeWidth="0.7" />
            <rect x="34.2" y="6.5" width="2.8" height="9" rx="1" fill={`url(#${id('steel')})`} stroke="#334155" strokeWidth="0.7" />
            <rect x="9.5" y="5.8" width="5.8" height="2.6" rx="1" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.6" />
            <rect x="32.7" y="5.8" width="5.8" height="2.6" rx="1" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.6" />
            {/* Exterior concrete/gunmetal stadium bowl */}
            <ellipse cx="24" cy="29" rx="17.8" ry="11.2" fill={`url(#${id('gunmetal')})`} stroke="#0F172A" strokeWidth="1" />
            <path d="M7.5 29.5C11.5 34.8 36.5 34.8 40.5 29.5" stroke="rgba(255,255,255,0.22)" strokeWidth="0.9" fill="none" />
            {/* Cantilevered titanium canopy ring */}
            <ellipse cx="24" cy="21.5" rx="17.8" ry="9.8" fill={`url(#${id('steel')})`} stroke="#1E293B" strokeWidth="1" />
            {/* Recessed inner emerald grass pitch */}
            <ellipse cx="24" cy="22" rx="11.8" ry="6" fill={`url(#${id('turf')})`} stroke="#022C22" strokeWidth="1" />
            {/* Crisp white pitch center line & circle */}
            <line x1="24" y1="16.4" x2="24" y2="27.6" stroke="rgba(255,255,255,0.7)" strokeWidth="0.8" />
            <ellipse cx="24" cy="22" rx="2.6" ry="1.4" stroke="rgba(255,255,255,0.7)" strokeWidth="0.8" fill="none" />
          </g>
        )}

        {name === 'base' && (
          <g>
            {/* Cut sapphire gemstone inside gold bezel */}
            <path d="M24 5.5L40 17.5L24 42.5L8 17.5L24 5.5Z" fill={`url(#${id('cobalt')})`} stroke="#0F172A" strokeWidth="1.1" strokeLinejoin="round" />
            {/* Top bright crown facets */}
            <path d="M24 5.5L32.5 17.5H15.5L24 5.5Z" fill="#93C5FD" opacity="0.6" />
            <path d="M8 17.5L15.5 17.5L24 5.5L8 17.5Z" fill="#DBEAFE" opacity="0.78" />
            <path d="M40 17.5L32.5 17.5L24 5.5L40 17.5Z" fill="#1D4ED8" opacity="0.55" />
            {/* Lower pavilion facet shadows */}
            <path d="M15.5 17.5H32.5L24 42.5L15.5 17.5Z" fill="rgba(255,255,255,0.14)" />
            <path d="M32.5 17.5H40L24 42.5L32.5 17.5Z" fill="rgba(15,23,42,0.32)" />
            {/* Gold crest badge center glint */}
            <circle cx="24" cy="18.5" r="3" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.7" />
          </g>
        )}

        {name === 'staff' && (
          <g>
            {/* Full-grain leather tactical clipboard */}
            <rect x="9.5" y="9.5" width="29" height="32" rx="4.5" fill={`url(#${id('leather')})`} stroke="#2B1406" strokeWidth="1.1" />
            {/* Emerald tactical pitch sheet */}
            <rect x="13" y="13.5" width="22" height="24.5" rx="2" fill={`url(#${id('turfDeep')})`} stroke="#022C22" strokeWidth="0.9" />
            {/* Brushed steel clipboard spring clamp */}
            <rect x="17.5" y="6" width="13" height="6.2" rx="2.2" fill={`url(#${id('steel')})`} stroke="#334155" strokeWidth="0.9" />
            <circle cx="24" cy="8.5" r="1.2" fill="#475569" />
            {/* Chalk pitch center line */}
            <line x1="14" y1="25.8" x2="34" y2="25.8" stroke="rgba(255,255,255,0.3)" strokeWidth="0.8" />
            {/* Tactical markers & pass vector */}
            <circle cx="18.5" cy="20.5" r="2.2" fill={`url(#${id('vellum')})`} stroke="#0F172A" strokeWidth="0.6" />
            <circle cx="29.5" cy="30.5" r="2.2" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.6" />
            <path d="M20.5 22L27.5 28.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="2 1.8" />
          </g>
        )}

        {name === 'medical' && (
          <g>
            {/* Brushed steel handle */}
            <path d="M18.5 10V7.5C18.5 6.4 19.4 5.5 20.5 5.5H27.5C28.6 5.5 29.5 6.4 29.5 7.5V10" stroke={`url(#${id('gunmetal')})`} strokeWidth="2.6" fill="none" />
            {/* Matte aluminum medical case */}
            <rect x="8.5" y="9.5" width="31" height="30.5" rx="6.5" fill={`url(#${id('steel')})`} stroke="#334155" strokeWidth="1.1" />
            <rect x="11" y="12" width="26" height="25.5" rx="4.5" fill={`url(#${id('vellum')})`} stroke="#94A3B8" strokeWidth="0.8" />
            {/* Raised lacquered crimson cross */}
            <path
              d="M21 15.5H27V21.5H33V27.5H27V33.5H21V27.5H15V21.5H21V15.5Z"
              fill={`url(#${id('crimson')})`}
              stroke="#450A0A"
              strokeWidth="0.9"
              strokeLinejoin="round"
            />
            <line x1="22.5" y1="17" x2="22.5" y2="22.5" stroke="rgba(255,255,255,0.4)" strokeWidth="1.2" strokeLinecap="round" />
          </g>
        )}

        {name === 'ticket' && (
          <g>
            {/* Embossed golden admission ticket with notched perforation edges */}
            <path
              d="M8.5 12.5H39.5C40.6 12.5 41.5 13.4 41.5 14.5V20C39.6 20 38 21.8 38 24C38 26.2 39.6 28 41.5 28V33.5C41.5 34.6 40.6 35.5 39.5 35.5H8.5C7.4 35.5 6.5 34.6 6.5 33.5V28C8.4 28 10 26.2 10 24C10 21.8 8.4 20 6.5 20V14.5C6.5 13.4 7.4 12.5 8.5 12.5Z"
              fill={`url(#${id('gold')})`}
              stroke="#713F12"
              strokeWidth="1"
            />
            {/* Inner engraved border */}
            <rect x="12" y="16" width="24" height="16" rx="2" stroke="rgba(255,251,235,0.68)" strokeWidth="1.1" fill="rgba(113,63,18,0.16)" />
            {/* Stub perforation tear line */}
            <line x1="30.5" y1="13.5" x2="30.5" y2="34.5" stroke="#713F12" strokeWidth="1" strokeDasharray="2 1.6" />
            {/* Raised brass emblem */}
            <circle cx="21" cy="24" r="3.6" fill={`url(#${id('vellum')})`} stroke="#713F12" strokeWidth="0.8" />
          </g>
        )}

        {name === 'briefcase' && (
          <g>
            {/* Stitched leather handle */}
            <path d="M18 14V10.5C18 9.1 19.1 8 20.5 8H27.5C28.9 8 30 9.1 30 10.5V14" stroke={`url(#${id('gunmetal')})`} strokeWidth="3.2" strokeLinecap="round" fill="none" />
            {/* Executive leather & cobalt attache case */}
            <rect x="6.5" y="13.5" width="35" height="26" rx="4.5" fill={`url(#${id('leather')})`} stroke="#2B1406" strokeWidth="1.1" />
            {/* Top flap with stitched seam */}
            <path d="M6.5 18C6.5 15.5 8.5 13.5 11 13.5H37C39.5 13.5 41.5 15.5 41.5 18V23.5L24 26L6.5 23.5V18Z" fill={`url(#${id('leather')})`} stroke="#2B1406" strokeWidth="0.9" />
            <path d="M8.5 22.5L24 24.8L39.5 22.5" stroke="rgba(254,243,199,0.4)" strokeWidth="0.8" strokeDasharray="2 1.8" fill="none" />
            {/* Brushed brass combination lock */}
            <rect x="20.5" y="22.5" width="7" height="5.5" rx="1.4" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="0.8" />
            <circle cx="24" cy="25.2" r="0.9" fill="#451A03" />
          </g>
        )}

        {name === 'award' && (
          <g>
            {/* Pleated silk championship ribbon */}
            <path d="M16.5 26L13 42L21 37.5L24 41.5L27 37.5L35 42L31.5 26Z" fill={`url(#${id('cobalt')})`} stroke="#0F172A" strokeWidth="1" strokeLinejoin="round" />
            <path d="M24 26L21 37.5L24 41.5L27 37.5L24 26Z" fill={`url(#${id('crimson')})`} />
            {/* Sculpted gold medal & jump ring */}
            <circle cx="24" cy="18.5" r="12.5" fill={`url(#${id('gold')})`} stroke="#713F12" strokeWidth="1" />
            <circle cx="24" cy="18.5" r="9.4" fill="none" stroke="rgba(113,63,18,0.55)" strokeWidth="1.2" />
            <path d="M24 12.2L25.9 16.2L30.2 16.8L27.1 19.8L27.8 24.1L24 22.1L20.2 24.1L20.9 19.8L17.8 16.8L22.1 16.2L24 12.2Z" fill="#FEF9C3" stroke="#854D0E" strokeWidth="0.7" strokeLinejoin="round" />
          </g>
        )}

        {name === 'eye' && (
          <g>
            {/* Machined metallic optical lens bezel */}
            <path
              d="M5.5 24C9.8 15.4 16.5 11.2 24 11.2C31.5 11.2 38.2 15.4 42.5 24C38.2 32.6 31.5 36.8 24 36.8C16.5 36.8 9.8 32.6 5.5 24Z"
              fill={`url(#${id('gunmetal')})`}
              stroke="#0F172A"
              strokeWidth="1"
            />
            {/* Sclera / optical chamber */}
            <path
              d="M8.5 24C12.2 17 17.6 13.6 24 13.6C30.4 13.6 35.8 17 39.5 24C35.8 31 30.4 34.4 24 34.4C17.6 34.4 12.2 31 8.5 24Z"
              fill={`url(#${id('dial')})`}
            />
            {/* Emerald iris with outer limbal ring */}
            <circle cx="24" cy="24" r="7.4" fill={`url(#${id('turf')})`} stroke="#022C22" strokeWidth="1" />
            <circle cx="24" cy="24" r="5.5" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="0.8" strokeDasharray="1.4 1.4" />
            {/* Obsidian pupil & realistic catchlights */}
            <circle cx="24" cy="24" r="3.2" fill="#0F172A" />
            <circle cx="26.2" cy="21.8" r="1.4" fill="#FFFFFF" />
            <circle cx="22.4" cy="25.8" r="0.7" fill="rgba(255,255,255,0.7)" />
          </g>
        )}
      </svg>
    );
  }
);
