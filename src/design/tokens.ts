import { CardRarity, Club } from '../types/domain';

export const DESIGN_TOKENS = {
  colors: {
    light: {
      canvas: '#F6F5F0',
      card: '#FFFFFF',
      subtle: '#EDEBE3',
      inkPrimary: '#111814',
      inkSecondary: '#4B554F',
      inkMuted: '#727C76',
      border: 'rgba(17, 24, 20, 0.09)',
      pitchGreen: '#166534',
      pitchDark: '#14532D',
      gold: '#C5951A',
    },
    dark: {
      canvas: '#0B100E',
      card: '#131B17',
      subtle: '#1B2621',
      inkPrimary: '#F3F5F4',
      inkSecondary: '#B4C0B9',
      inkMuted: '#808E86',
      border: 'rgba(243, 245, 244, 0.10)',
      pitchGreen: '#22C55E',
      pitchDark: '#15803D',
      gold: '#EAB308',
    },
    zones: {
      libertadores: '#16A34A',
      preLibertadores: '#0D9488',
      sulAmericana: '#2563EB',
      rebaixamento: '#DC2626',
    },
  },
  typography: {
    display: "'Barlow Condensed', system-ui, sans-serif",
    body: "'Plus Jakarta Sans', system-ui, sans-serif",
    tabular: "'JetBrains Mono', ui-monospace, monospace",
  },
  radius: {
    sm: '8px',
    md: '12px',
    lg: '16px',
    xl: '22px',
  },
  spacing: {
    touchMin: '44px',
    cardPadding: '16px',
    sectionGap: '24px',
  },
  shadows: {
    cardLight: '0 1px 2px rgba(17,24,20,0.05), 0 6px 20px rgba(17,24,20,0.04)',
    cardDark: '0 2px 8px rgba(0,0,0,0.35)',
    elevated: '0 12px 32px rgba(17,24,20,0.14)',
  },
} as const;

export function getPlayerRarity(overall: number): CardRarity {
  if (overall >= 90) return 'lendario';
  if (overall >= 82) return 'elite';
  if (overall >= 75) return 'ouro';
  if (overall >= 68) return 'prata';
  return 'bronze';
}

export const RARITY_STYLES: Record<
  CardRarity,
  {
    label: string;
    bg: string;
    border: string;
    text: string;
    accent: string;
    shine: string;
  }
> = {
  bronze: {
    label: 'Bronze',
    bg: 'linear-gradient(155deg, #6E4730 0%, #3E2416 55%, #5C3A24 100%)',
    border: '#B87A52',
    text: '#FFF4EB',
    accent: '#E2A67C',
    shine: 'rgba(255, 212, 180, 0.25)',
  },
  prata: {
    label: 'Prata',
    bg: 'linear-gradient(155deg, #6C7882 0%, #2D353C 55%, #515C66 100%)',
    border: '#CBD5E1',
    text: '#F8FAFC',
    accent: '#E2E8F0',
    shine: 'rgba(255, 255, 255, 0.30)',
  },
  ouro: {
    label: 'Ouro',
    bg: 'linear-gradient(155deg, #B58517 0%, #593E07 52%, #9B7112 100%)',
    border: '#F5D061',
    text: '#FFFBEB',
    accent: '#FDE68A',
    shine: 'rgba(254, 240, 138, 0.36)',
  },
  elite: {
    label: 'Elite',
    bg: 'linear-gradient(155deg, #0D3D2A 0%, #071F15 48%, #1C5A3E 82%, #9C7214 100%)',
    border: '#FACC15',
    text: '#FEFCE8',
    accent: '#FDE047',
    shine: 'rgba(250, 204, 21, 0.42)',
  },
  lendario: {
    label: 'Ícone 90+',
    bg: 'linear-gradient(148deg, #0B1024 0%, #1C2B5A 32%, #090D1C 62%, #2B1F48 84%, #7A5B1F 100%)',
    border: '#F6DF9F',
    text: '#FCF8EE',
    accent: '#F8E3A3',
    shine: 'rgba(248, 227, 163, 0.56)',
  },
};

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return [r, g, b];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex(r1 + (r2 - r1) * w, g1 + (g2 - g1) * w, b1 + (b2 - b1) * w);
}

function isAchromaticHex(hex: string): boolean {
  const [r, g, b] = parseHexRgb(hex);
  return Math.max(r, g, b) - Math.min(r, g, b) <= 20;
}

function ensureMinLuminance(hex: string, minLum: number): string {
  if (hexToLuminance(hex) >= minLum) return hex;
  if (isAchromaticHex(hex)) return '#F3F5F4';
  for (let step = 1; step <= 20; step++) {
    const candidate = mixHex(hex, '#FFFFFF', step * 0.045);
    if (hexToLuminance(candidate) >= minLum) return candidate;
  }
  return mixHex(hex, '#FFFFFF', 0.9);
}

function ensureMaxLuminance(hex: string, maxLum: number): string {
  if (hexToLuminance(hex) <= maxLum) return hex;
  for (let step = 1; step <= 20; step++) {
    const candidate = mixHex(hex, '#111814', step * 0.045);
    if (hexToLuminance(candidate) <= maxLum) return candidate;
  }
  return mixHex(hex, '#111814', 0.85);
}

export function hexToLuminance(hex: string): number {
  const [r8, g8, b8] = parseHexRgb(hex);
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const toLin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

export function getContrastInk(hex: string): string {
  return hexToLuminance(hex) > 0.42 ? '#111814' : '#FFFFFF';
}

export interface ResolvedClubThemePalette {
  banner: string;
  primary: string;
  secondary: string;
  contrast: string;
  accent: string;
}

export function resolveClubThemePalette(
  club: Club | null | undefined,
  theme: 'light' | 'dark' = 'light'
): ResolvedClubThemePalette {
  const rawPrimary = !club
    ? '#14532d'
    : club.corPrimaria === '#FFFFFF' || club.corPrimaria === '#ffffff'
      ? club.corSecundaria
      : club.corPrimaria;
  const secondary = !club
    ? '#C5951A'
    : club.corSecundaria === rawPrimary
      ? '#C5951A'
      : club.corSecundaria;

  const banner = hexToLuminance(rawPrimary) > 0.45
    ? ensureMaxLuminance(rawPrimary, 0.28)
    : rawPrimary;

  if (theme === 'dark') {
    const primary = hexToLuminance(rawPrimary) < 0.09
      ? ensureMinLuminance(rawPrimary, 0.12)
      : rawPrimary;
    const accent = ensureMinLuminance(rawPrimary, 0.36);
    return {
      banner,
      primary,
      secondary,
      contrast: getContrastInk(primary),
      accent,
    };
  }

  const accent = hexToLuminance(rawPrimary) > 0.22
    ? ensureMaxLuminance(rawPrimary, 0.18)
    : rawPrimary;

  return {
    banner,
    primary: rawPrimary,
    secondary,
    contrast: getContrastInk(rawPrimary),
    accent,
  };
}

export function applyDynamicClubTheme(
  club: Club | null | undefined,
  theme: 'light' | 'dark' = 'light'
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const palette = resolveClubThemePalette(club, theme);
  root.style.setProperty('--club-banner', palette.banner);
  root.style.setProperty('--club-primary', palette.primary);
  root.style.setProperty('--club-secondary', palette.secondary);
  root.style.setProperty('--club-contrast', palette.contrast);
  root.style.setProperty('--club-accent', palette.accent);
}

export function formatBRL(value: number, compact = false): string {
  if (compact) {
    const abs = Math.abs(value);
    const sign = value < 0 ? '-' : '';
    if (abs >= 1_000_000_000) return `${sign}R$ ${(abs / 1_000_000_000).toFixed(2).replace('.', ',')} bi`;
    if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toFixed(1).replace('.', ',')} mi`;
    if (abs >= 1_000) return `${sign}R$ ${(abs / 1_000).toFixed(0)} mil`;
    return `${sign}R$ ${Math.round(abs)}`;
  }
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}
