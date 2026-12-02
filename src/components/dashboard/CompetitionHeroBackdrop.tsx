import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CompetitionId } from '../../types/domain';

export interface HeroCompetitionStyle {
  borderColor: string;
  topAccentGradient: string;
  vsColorClass: string;
  countdownColorClass: string;
  kickerColorClass: string;
  primaryCtaClass: string;
  tabActiveClass: string;
  crestPlateClass: string;
  shortLabel: string;
}

export const HERO_COMPETITION_STYLES: Record<CompetitionId, HeroCompetitionStyle> = {
  brasileirao: {
    borderColor: 'border-[#FACC15]/30',
    topAccentGradient: 'linear-gradient(90deg, #16A34A 0%, #FACC15 52%, #3B82F6 100%)',
    vsColorClass: 'text-[#FDE047]',
    countdownColorClass: 'text-[#FDE047]',
    kickerColorClass: 'text-[#BFDBFE]',
    primaryCtaClass: 'bg-[#FACC15] text-[#061229] hover:bg-[#FDE047]',
    tabActiveClass: 'bg-[#FACC15] text-[#061229] border-[#FDE047] shadow-md',
    crestPlateClass: 'bg-white/[0.09] border-[#FACC15]/25',
    shortLabel: 'Brasileirão',
  },
  libertadores: {
    borderColor: 'border-[#D4AF37]/45',
    topAccentGradient: 'linear-gradient(90deg, #9E7816 0%, #F5DC84 50%, #D4AF37 100%)',
    vsColorClass: 'text-[#F5DC84]',
    countdownColorClass: 'text-[#F5DC84]',
    kickerColorClass: 'text-[#E5C158]',
    primaryCtaClass: 'bg-[#E5C158] text-[#090806] hover:bg-[#F5DC84]',
    tabActiveClass: 'bg-[#D4AF37] text-[#090806] border-[#F5DC84] shadow-md',
    crestPlateClass: 'bg-[#D4AF37]/[0.11] border-[#D4AF37]/35',
    shortLabel: 'Libertadores',
  },
  sul_americana: {
    borderColor: 'border-[#60A5FA]/40',
    topAccentGradient: 'linear-gradient(90deg, #2563EB 0%, #93C5FD 50%, #E2E8F0 100%)',
    vsColorClass: 'text-[#93C5FD]',
    countdownColorClass: 'text-[#DBEAFE]',
    kickerColorClass: 'text-[#93C5FD]',
    primaryCtaClass: 'bg-[#E2E8F0] text-[#061026] hover:bg-white',
    tabActiveClass: 'bg-[#3B82F6] text-white border-[#93C5FD] shadow-md',
    crestPlateClass: 'bg-[#60A5FA]/[0.12] border-[#93C5FD]/30',
    shortLabel: 'Sul-Americana',
  },
  copa_do_brasil: {
    borderColor: 'border-[#22C55E]/40',
    topAccentGradient: 'linear-gradient(90deg, #16A34A 0%, #4ADE80 45%, #FACC15 100%)',
    vsColorClass: 'text-[#FACC15]',
    countdownColorClass: 'text-[#86EFAC]',
    kickerColorClass: 'text-[#86EFAC]',
    primaryCtaClass: 'bg-[#FACC15] text-[#04180D] hover:bg-[#FDE047]',
    tabActiveClass: 'bg-[#22C55E] text-[#04180D] border-[#86EFAC] shadow-md',
    crestPlateClass: 'bg-[#22C55E]/[0.12] border-[#4ADE80]/30',
    shortLabel: 'Copa do Brasil',
  },
};

const LIBERTADORES_EMBERS = [
  { left: '8%', size: 4, duration: 5.4, delay: 0.0, drift: 14 },
  { left: '16%', size: 3, duration: 6.2, delay: 1.1, drift: -10 },
  { left: '25%', size: 5, duration: 4.8, delay: 0.5, drift: 18 },
  { left: '34%', size: 3, duration: 5.8, delay: 2.1, drift: -14 },
  { left: '44%', size: 4, duration: 5.1, delay: 0.8, drift: 12 },
  { left: '53%', size: 5, duration: 6.5, delay: 1.7, drift: -12 },
  { left: '62%', size: 3, duration: 4.9, delay: 0.3, drift: 15 },
  { left: '71%', size: 4, duration: 5.7, delay: 2.4, drift: -16 },
  { left: '80%', size: 5, duration: 5.2, delay: 1.3, drift: 10 },
  { left: '89%', size: 3, duration: 6.0, delay: 0.6, drift: -12 },
  { left: '94%', size: 4, duration: 5.3, delay: 1.9, drift: -8 },
];

const SULA_STARS = [
  { left: '10%', top: '22%', size: 3, duration: 4.6, delay: 0.2 },
  { left: '22%', top: '64%', size: 4, duration: 5.4, delay: 1.2 },
  { left: '36%', top: '30%', size: 3, duration: 4.2, delay: 0.6 },
  { left: '49%', top: '72%', size: 4, duration: 5.8, delay: 1.8 },
  { left: '61%', top: '24%', size: 3, duration: 4.9, delay: 0.9 },
  { left: '74%', top: '58%', size: 4, duration: 5.2, delay: 2.1 },
  { left: '86%', top: '32%', size: 3, duration: 4.5, delay: 0.4 },
  { left: '92%', top: '70%', size: 3, duration: 5.6, delay: 1.5 },
];

const CDB_SPARKS = [
  { left: '14%', size: 4, duration: 4.9, delay: 0.3, gold: true },
  { left: '29%', size: 3, duration: 5.5, delay: 1.4, gold: false },
  { left: '45%', size: 4, duration: 4.6, delay: 0.8, gold: true },
  { left: '60%', size: 3, duration: 5.2, delay: 1.9, gold: false },
  { left: '76%', size: 4, duration: 4.8, delay: 0.5, gold: true },
  { left: '88%', size: 3, duration: 5.7, delay: 1.1, gold: false },
];

export const CompetitionHeroBackdrop: React.FC<{ competitionId: CompetitionId }> = ({
  competitionId,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const style = HERO_COMPETITION_STYLES[competitionId];

  const baseBackground =
    competitionId === 'libertadores'
      ? 'linear-gradient(132deg, #050506 0%, #141008 48%, #251B07 100%)'
      : competitionId === 'sul_americana'
        ? 'linear-gradient(132deg, #050D22 0%, #0B1D44 50%, #143678 100%)'
        : competitionId === 'copa_do_brasil'
          ? 'linear-gradient(132deg, #03130B 0%, #072B18 48%, #0E4B2B 100%)'
          : 'linear-gradient(132deg, #050E23 0%, #091E42 50%, #0D3064 100%)';

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ background: baseBackground }}
      aria-hidden="true"
    >
      {/* Top Official Competition Chromatic Ribbon */}
      <div
        className="absolute inset-x-0 top-0 h-[3px] z-20"
        style={{ background: style.topAccentGradient }}
      />

      {/* BRASILEIRÃO SÉRIE A: Royal Navy + Verde-Amarelo Sweeping Stadium Floodlights */}
      {competitionId === 'brasileirao' && (
        <>
          <motion.div
            className="absolute -top-24 -left-16 w-[340px] h-[340px] rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(22, 163, 74, 0.34) 0%, rgba(22, 163, 74, 0.08) 48%, transparent 72%)',
            }}
            animate={
              prefersReducedMotion
                ? undefined
                : { x: [0, 32, -8, 0], y: [0, 14, -6, 0], scale: [1, 1.12, 0.96, 1], opacity: [0.55, 0.85, 0.6, 0.55] }
            }
            transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
          />
          <motion.div
            className="absolute -top-28 -right-12 w-[380px] h-[380px] rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(250, 204, 21, 0.30) 0%, rgba(59, 130, 246, 0.14) 48%, transparent 72%)',
            }}
            animate={
              prefersReducedMotion
                ? undefined
                : { x: [0, -34, 12, 0], y: [0, 18, -8, 0], scale: [1, 1.1, 0.95, 1], opacity: [0.6, 0.9, 0.65, 0.6] }
            }
            transition={{ duration: 10.5, repeat: Infinity, ease: 'easeInOut' }}
          />
          {/* Stadium floodlight diagonal sweep */}
          <motion.div
            className="absolute -inset-y-12 -left-1/3 w-1/2 rotate-[18deg]"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(250, 204, 21, 0.11) 42%, rgba(22, 163, 74, 0.10) 58%, transparent 100%)',
            }}
            animate={prefersReducedMotion ? undefined : { x: ['-20%', '220%'] }}
            transition={{ duration: 8.5, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.5 }}
          />
          <motion.div
            className="absolute -bottom-24 left-1/3 w-[320px] h-[220px] rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(59, 130, 246, 0.25) 0%, transparent 70%)',
            }}
            animate={
              prefersReducedMotion
                ? undefined
                : { scale: [0.95, 1.12, 0.95], opacity: [0.4, 0.7, 0.4] }
            }
            transition={{ duration: 7.5, repeat: Infinity, ease: 'easeInOut' }}
          />
        </>
      )}

      {/* CONMEBOL LIBERTADORES: Obsidian Black + Imperial Gold Rising Embers & Golden Sheen */}
      {competitionId === 'libertadores' && (
        <>
          <motion.div
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[420px] h-[300px] rounded-full"
            style={{
              background:
                'radial-gradient(ellipse, rgba(212, 175, 55, 0.30) 0%, rgba(158, 120, 22, 0.10) 48%, transparent 74%)',
            }}
            animate={
              prefersReducedMotion
                ? undefined
                : { scale: [0.92, 1.1, 0.92], opacity: [0.45, 0.85, 0.45] }
            }
            transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut' }}
          />
          {/* Imperial golden trophy spotlight sweep */}
          <motion.div
            className="absolute -inset-y-16 -left-1/3 w-2/5 rotate-[22deg]"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(245, 220, 132, 0.18) 50%, transparent 100%)',
            }}
            animate={prefersReducedMotion ? undefined : { x: ['-25%', '260%'] }}
            transition={{ duration: 7.2, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.2 }}
          />
          {/* Rising golden ember particles */}
          {!prefersReducedMotion &&
            LIBERTADORES_EMBERS.map((ember, idx) => (
              <motion.span
                key={idx}
                className="absolute bottom-0 rounded-full"
                style={{
                  left: ember.left,
                  width: ember.size,
                  height: ember.size,
                  background:
                    idx % 2 === 0
                      ? 'radial-gradient(circle, #FFF3B0 0%, #D4AF37 70%, transparent 100%)'
                      : 'radial-gradient(circle, #F5DC84 0%, #B8860B 70%, transparent 100%)',
                }}
                initial={{ y: 12, x: 0, opacity: 0, scale: 0.7 }}
                animate={{
                  y: [-8, -240],
                  x: [0, ember.drift, ember.drift * 0.4],
                  opacity: [0, 0.9, 0.65, 0],
                  scale: [0.7, 1.15, 0.8],
                }}
                transition={{
                  duration: ember.duration,
                  delay: ember.delay,
                  repeat: Infinity,
                  ease: 'easeOut',
                }}
              />
            ))}
        </>
      )}

      {/* COPA SUL-AMERICANA: Midnight Cobalt + Electric Azure & Silver Aurora Waves */}
      {competitionId === 'sul_americana' && (
        <>
          <motion.div
            className="absolute -top-20 -left-12 w-[420px] h-[260px] rounded-full"
            style={{
              background:
                'radial-gradient(ellipse, rgba(59, 130, 246, 0.36) 0%, rgba(96, 165, 250, 0.14) 52%, transparent 74%)',
            }}
            animate={
              prefersReducedMotion
                ? undefined
                : { x: [-16, 42, -16], y: [0, 14, 0], scale: [1, 1.12, 1], opacity: [0.55, 0.88, 0.55] }
            }
            transition={{ duration: 8.5, repeat: Infinity, ease: 'easeInOut' }}
          />
          <motion.div
            className="absolute -bottom-24 -right-12 w-[400px] h-[260px] rounded-full"
            style={{
              background:
                'radial-gradient(ellipse, rgba(226, 232, 240, 0.24) 0%, rgba(96, 165, 250, 0.16) 50%, transparent 74%)',
            }}
            animate={
              prefersReducedMotion
                ? undefined
                : { x: [18, -36, 18], y: [0, -14, 0], scale: [1.05, 0.94, 1.05], opacity: [0.45, 0.8, 0.45] }
            }
            transition={{ duration: 9.5, repeat: Infinity, ease: 'easeInOut' }}
          />
          {/* Silver-azure aurora glide */}
          <motion.div
            className="absolute -inset-y-10 -left-1/3 w-1/2 -rotate-[16deg]"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(147, 197, 253, 0.14) 45%, rgba(226, 232, 240, 0.14) 55%, transparent 100%)',
            }}
            animate={prefersReducedMotion ? undefined : { x: ['-20%', '230%'] }}
            transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.4 }}
          />
          {!prefersReducedMotion &&
            SULA_STARS.map((star, idx) => (
              <motion.span
                key={idx}
                className="absolute rounded-full bg-[#E2E8F0]"
                style={{ left: star.left, top: star.top, width: star.size, height: star.size }}
                animate={{
                  opacity: [0.15, 0.85, 0.15],
                  scale: [0.8, 1.35, 0.8],
                  y: [0, -10, 0],
                }}
                transition={{
                  duration: star.duration,
                  delay: star.delay,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }}
              />
            ))}
        </>
      )}

      {/* COPA DO BRASIL: Deep Forest Emerald + Vibrant Green & Trophy Gold Energy Beams */}
      {competitionId === 'copa_do_brasil' && (
        <>
          <motion.div
            className="absolute -top-24 -left-12 w-[360px] h-[300px] rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(34, 197, 94, 0.34) 0%, rgba(22, 163, 74, 0.12) 50%, transparent 72%)',
            }}
            animate={
              prefersReducedMotion
                ? undefined
                : { x: [0, 30, 0], scale: [0.96, 1.12, 0.96], opacity: [0.55, 0.88, 0.55] }
            }
            transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
          />
          <motion.div
            className="absolute -bottom-24 right-4 w-[340px] h-[280px] rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(250, 204, 21, 0.28) 0%, rgba(34, 197, 94, 0.12) 52%, transparent 74%)',
            }}
            animate={
              prefersReducedMotion
                ? undefined
                : { x: [0, -28, 0], scale: [1.06, 0.94, 1.06], opacity: [0.5, 0.85, 0.5] }
            }
            transition={{ duration: 7.4, repeat: Infinity, ease: 'easeInOut' }}
          />
          {/* Diagonal knockout green-gold beam */}
          <motion.div
            className="absolute -inset-y-14 -left-1/3 w-2/5 rotate-[24deg]"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(74, 222, 128, 0.14) 45%, rgba(250, 204, 21, 0.14) 58%, transparent 100%)',
            }}
            animate={prefersReducedMotion ? undefined : { x: ['-25%', '250%'] }}
            transition={{ duration: 6.8, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.2 }}
          />
          {!prefersReducedMotion &&
            CDB_SPARKS.map((sp, idx) => (
              <motion.span
                key={idx}
                className="absolute bottom-0 rounded-full"
                style={{
                  left: sp.left,
                  width: sp.size,
                  height: sp.size,
                  background: sp.gold ? '#FDE047' : '#4ADE80',
                }}
                animate={{
                  y: [10, -220],
                  opacity: [0, 0.85, 0],
                  scale: [0.8, 1.2, 0.7],
                }}
                transition={{
                  duration: sp.duration,
                  delay: sp.delay,
                  repeat: Infinity,
                  ease: 'easeOut',
                }}
              />
            ))}
        </>
      )}

      {/* Subtle architectural vignette scrim to guarantee >= 4.5:1 text legibility across all themes */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(0,0,0,0.16) 0%, rgba(0,0,0,0.28) 55%, rgba(0,0,0,0.44) 100%)',
        }}
      />
    </div>
  );
};
