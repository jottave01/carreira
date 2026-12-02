import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useMotionValue, useSpring, useTransform } from 'motion/react';
import { Lottie } from 'lottie-react';
import { GOAL_CONFETTI_LOTTIE, TROPHY_PULSE_LOTTIE } from './lottieData';
import { MOTION_DURATIONS, MOTION_EASINGS, MOTION_SPRINGS } from './tokens';
import { useMotionSettings } from './MotionContext';

/**
 * Animated count-up number for financial values, overalls, and scores.
 * Flashes green on increase and red on decrease.
 */
export const AnimatedNumber: React.FC<{
  value: number;
  formatter?: (n: number) => string;
  className?: string;
  showDeltaColor?: boolean;
}> = React.memo(({ value, formatter = (n: number) => Math.round(n).toString(), className = '', showDeltaColor = true }) => {
  const { effectiveMode } = useMotionSettings();
  const prevRef = useRef(value);
  const [display, setDisplay] = useState(value);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);

  useEffect(() => {
    const startVal = prevRef.current;
    if (startVal === value) return;

    if (showDeltaColor) {
      setFlash(value > startVal ? 'up' : 'down');
    }

    if (effectiveMode === 'off') {
      setDisplay(value);
      prevRef.current = value;
      const t = setTimeout(() => setFlash(null), 500);
      return () => clearTimeout(t);
    }

    const duration = effectiveMode === 'reduced' ? 160 : 420;
    const startTime = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const p = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(startVal + (value - startVal) * eased);
      if (p < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setDisplay(value);
        prevRef.current = value;
      }
    };

    rafId = requestAnimationFrame(step);
    const clearT = setTimeout(() => setFlash(null), 900);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(clearT);
    };
  }, [value, effectiveMode, showDeltaColor]);

  const colorClass =
    flash === 'up'
      ? 'text-emerald-600 dark:text-emerald-400'
      : flash === 'down'
        ? 'text-red-600 dark:text-red-400'
        : '';

  return (
    <span className={`font-tabular transition-colors duration-200 ${colorClass} ${className}`}>
      {formatter(display)}
    </span>
  );
});

/**
 * Interactive 3D tilt container used on FIFA Player Cards.
 */
export const TiltContainer: React.FC<{
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
}> = ({ children, className = '', maxTilt = 10 }) => {
  const { effectiveMode } = useMotionSettings();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotateX = useSpring(useTransform(y, [-0.5, 0.5], [maxTilt, -maxTilt]), { stiffness: 260, damping: 24 });
  const rotateY = useSpring(useTransform(x, [-0.5, 0.5], [-maxTilt, maxTilt]), { stiffness: 260, damping: 24 });

  if (effectiveMode !== 'full') {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      style={{ perspective: 900, rotateX, rotateY, transformStyle: 'preserve-3d' }}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - rect.left) / rect.width - 0.5);
        y.set((e.clientY - rect.top) / rect.height - 0.5);
      }}
      onPointerLeave={() => {
        x.set(0);
        y.set(0);
      }}
    >
      {children}
    </motion.div>
  );
};

/**
 * Circular animated countdown ring for transfer auctions with anti-snipe alert pulse.
 */
export const AuctionCountdownRing: React.FC<{
  remainingMs: number;
  totalMs: number;
  isUrgent?: boolean;
  size?: number;
}> = ({ remainingMs, totalMs, isUrgent = false, size = 56 }) => {
  const pct = Math.max(0, Math.min(1, remainingMs / Math.max(1, totalMs)));
  const strokeWidth = 4;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - pct);

  const totalSecs = Math.max(0, Math.floor(remainingMs / 1000));
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  const label = hrs > 0 ? `${hrs}h${String(mins).padStart(2, '0')}` : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.14}
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={isUrgent ? '#DC2626' : 'var(--club-accent)'}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          animate={{ strokeDashoffset: dashOffset }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
        />
      </svg>
      <span
        className={`absolute font-tabular text-[11px] font-bold ${
          isUrgent ? 'text-red-600 dark:text-red-400' : 'text-[var(--ink-primary)]'
        }`}
      >
        {label}
      </span>
    </div>
  );
};

/**
 * Animated attribute bar filling smoothly with ease-out.
 */
export const AnimatedAttributeBar: React.FC<{
  label: string;
  value: number;
  max?: number;
}> = ({ label, value, max = 99 }) => {
  const { effectiveMode } = useMotionSettings();
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const color =
    value >= 82
      ? 'bg-emerald-500'
      : value >= 72
        ? 'bg-amber-500'
        : value >= 62
          ? 'bg-sky-500'
          : 'bg-zinc-400';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--ink-secondary)] font-medium">{label}</span>
        <span className="font-tabular font-bold text-[var(--ink-primary)]">{value}</span>
      </div>
      <div className="h-2 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
        <motion.div
          className={`h-full rounded-full ${color}`}
          initial={effectiveMode === 'off' ? { scaleX: pct / 100 } : { scaleX: 0 }}
          animate={{ scaleX: pct / 100 }}
          style={{ transformOrigin: 'left center' }}
          transition={{ duration: MOTION_DURATIONS.slow, ease: MOTION_EASINGS.enter }}
        />
      </div>
    </div>
  );
};

/**
 * Goal / Trophy Lottie Celebration Overlay (respects reduced motion).
 */
export const LottieCelebration: React.FC<{
  kind: 'goal' | 'trophy';
  className?: string;
}> = ({ kind, className = 'w-48 h-48' }) => {
  const { effectiveMode } = useMotionSettings();
  if (effectiveMode === 'off') return null;

  return (
    <div className={`pointer-events-none select-none ${className}`} aria-hidden="true">
      <Lottie
        src={kind === 'goal' ? GOAL_CONFETTI_LOTTIE : TROPHY_PULSE_LOTTIE}
        loop={kind === 'trophy'}
        autoplay
        className="w-full h-full"
      />
    </div>
  );
};

/**
 * Spring Bottom Sheet / Modal with drag-to-close on mobile.
 */
export const MotionSheetModal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidthClass = 'max-w-xl', children }) => {
  const { effectiveMode } = useMotionSettings();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: MOTION_DURATIONS.fast }}
            onClick={onClose}
          />
          <motion.div
            className={`relative z-10 w-full ${maxWidthClass} max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[var(--surface-card)] text-[var(--ink-primary)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden`}
            initial={effectiveMode === 'off' ? { opacity: 1 } : { opacity: 0, y: 36, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={effectiveMode === 'off' ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            transition={MOTION_SPRINGS.sheet}
            drag={effectiveMode === 'full' ? 'y' : false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.35 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 600) {
                onClose();
              }
            }}
          >
            <div className="sm:hidden flex justify-center pt-2.5 pb-1">
              <div className="w-10 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            </div>
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--border-hairline)]">
              <div className="min-w-0">
                <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--ink-primary)] truncate">
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-xs text-[var(--ink-muted)] mt-0.5 truncate">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] transition-colors"
              >
                ✕
              </button>
            </div>
            <div className="overflow-y-auto px-5 py-4 flex-1">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = 'h-16 w-full' }) => (
  <div className={`rounded-xl bg-[var(--surface-subtle)] skeleton-shimmer ${className}`} />
);
