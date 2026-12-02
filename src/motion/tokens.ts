import type { Variants, Transition } from 'motion/react';

export const MOTION_DURATIONS = {
  fast: 0.15, // 150ms
  base: 0.25, // 250ms
  slow: 0.45, // 450ms
} as const;

export const MOTION_EASINGS = {
  standard: [0.22, 1, 0.36, 1] as const,
  enter: [0.16, 1, 0.3, 1] as const,
  exit: [0.4, 0, 1, 1] as const,
} as const;

export const MOTION_SPRINGS = {
  soft: { type: 'spring' as const, stiffness: 320, damping: 28, mass: 0.9 },
  snappy: { type: 'spring' as const, stiffness: 440, damping: 30, mass: 0.8 },
  bounce: { type: 'spring' as const, stiffness: 420, damping: 20, mass: 0.85 },
  sheet: { type: 'spring' as const, stiffness: 360, damping: 34, mass: 0.95 },
} as const;

export const TRANSITIONS: Record<'fast' | 'base' | 'slow', Transition> = {
  fast: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASINGS.standard },
  base: { duration: MOTION_DURATIONS.base, ease: MOTION_EASINGS.enter },
  slow: { duration: MOTION_DURATIONS.slow, ease: MOTION_EASINGS.enter },
};

export const VARIANTS: Record<string, Variants> = {
  fadeUp: {
    hidden: { opacity: 0, y: 12 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: MOTION_DURATIONS.base, ease: MOTION_EASINGS.enter },
    },
    exit: {
      opacity: 0,
      y: -8,
      transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASINGS.exit },
    },
  },
  scaleIn: {
    hidden: { opacity: 0, scale: 0.94 },
    visible: {
      opacity: 1,
      scale: 1,
      transition: MOTION_SPRINGS.soft,
    },
    exit: {
      opacity: 0,
      scale: 0.96,
      transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASINGS.exit },
    },
  },
  staggerContainer: {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.04,
        delayChildren: 0.02,
      },
    },
  },
  staggerItem: {
    hidden: { opacity: 0, y: 10 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: MOTION_DURATIONS.base, ease: MOTION_EASINGS.enter },
    },
  },
  shakeError: {
    idle: { x: 0 },
    shake: {
      x: [0, -7, 7, -5, 5, -2, 0],
      transition: { duration: 0.36, ease: 'easeInOut' },
    },
  },
};

export function createPageSlideVariants(direction: number): Variants {
  const offset = direction >= 0 ? 18 : -18;
  return {
    initial: { opacity: 0, x: offset },
    animate: {
      opacity: 1,
      x: 0,
      transition: { duration: MOTION_DURATIONS.base, ease: MOTION_EASINGS.enter },
    },
    exit: {
      opacity: 0,
      x: -offset * 0.6,
      transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASINGS.exit },
    },
  };
}
