import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AnimationPreference } from '../types/domain';

interface MotionContextValue {
  preference: AnimationPreference;
  setPreference: (pref: AnimationPreference) => void;
  effectiveMode: AnimationPreference;
  prefersReducedSystem: boolean;
}

const MotionSettingsContext = createContext<MotionContextValue>({
  preference: 'full',
  setPreference: () => {},
  effectiveMode: 'full',
  prefersReducedSystem: false,
});

const STORAGE_KEY = 'br26_motion_pref';

export const MotionSettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preference, setPreferenceState] = useState<AnimationPreference>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as AnimationPreference | null;
      if (saved === 'full' || saved === 'reduced' || saved === 'off') return saved;
    } catch {
      // ignore
    }
    return 'full';
  });

  const [prefersReducedSystem, setPrefersReducedSystem] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedSystem(mq.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReducedSystem(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const setPreference = (pref: AnimationPreference) => {
    setPreferenceState(pref);
    try {
      localStorage.setItem(STORAGE_KEY, pref);
    } catch {
      // ignore
    }
  };

  const effectiveMode: AnimationPreference = useMemo(() => {
    if (preference === 'off') return 'off';
    if (preference === 'reduced' || prefersReducedSystem) return 'reduced';
    return 'full';
  }, [preference, prefersReducedSystem]);

  const reducedMotionConfig = effectiveMode === 'full' ? 'never' : 'always';

  return (
    <MotionSettingsContext.Provider
      value={{ preference, setPreference, effectiveMode, prefersReducedSystem }}
    >
      <MotionConfig reducedMotion={reducedMotionConfig}>{children}</MotionConfig>
    </MotionSettingsContext.Provider>
  );
};

export function useMotionSettings() {
  return useContext(MotionSettingsContext);
}
