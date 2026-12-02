import React, { useState } from 'react';
import { HelpCircle, Sparkles, Sun, Moon, Volume2, VolumeX, Vibrate } from 'lucide-react';
import { useCareer } from '../../store/CareerContext';
import { useMotionSettings } from '../../motion/MotionContext';
import { MotionSheetModal } from '../../motion/components';
import { audioService } from '../../services/audioService';
import { PWAInstallButton } from '../ui/PWAInstallButton';
import { AnimationPreference } from '../../types/domain';

export const SettingsModal: React.FC<{ onOpenMotionLab: () => void }> = ({ onOpenMotionLab }) => {
  const {
    showSettingsModal,
    setShowSettingsModal,
    theme,
    toggleTheme,
    setShowTutorialModal,
    goToEntry,
  } = useCareer();
  const { preference, setPreference, prefersReducedSystem } = useMotionSettings();

  const [soundOn, setSoundOn] = useState(audioService.isSoundEnabled());
  const [vibeOn, setVibeOn] = useState(audioService.isVibrationEnabled());

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    audioService.setSoundEnabled(next);
    if (next) audioService.playClick();
  };

  const handleToggleVibe = () => {
    const next = !vibeOn;
    setVibeOn(next);
    audioService.setVibrationEnabled(next);
    if (next) audioService.vibrate(30);
  };

  return (
    <MotionSheetModal
      open={showSettingsModal}
      onClose={() => setShowSettingsModal(false)}
      title="Configurações"
      subtitle="Aparência, animações, áudio, vibração e aplicativo PWA"
    >
      <div className="space-y-5">
        {/* Theme */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold">Tema Visual</p>
            <p className="text-xs text-[var(--ink-muted)]">Claro premium padrão ou escuro noturno</p>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="min-h-[42px] px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] text-xs font-bold inline-flex items-center gap-2"
          >
            {theme === 'light' ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4 text-sky-400" />}
            <span>{theme === 'light' ? 'Tema Claro' : 'Tema Escuro'}</span>
          </button>
        </div>

        {/* Animation Level Switch */}
        <div className="space-y-2 pt-3 border-t border-[var(--border-hairline)]">
          <p className="text-sm font-bold">Animações</p>
          <p className="text-xs text-[var(--ink-muted)]">
            {prefersReducedSystem
              ? 'Seu sistema está com prefers-reduced-motion ativo.'
              : 'Controle o nível de transições, tilt 3D, confete e câmera 2D.'}
          </p>
          <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[var(--surface-subtle)]">
            {(
              [
                ['full', 'Completas'],
                ['reduced', 'Reduzidas'],
                ['off', 'Desligadas'],
              ] as Array<[AnimationPreference, string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPreference(val)}
                className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                  preference === val
                    ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] shadow-sm'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Sound & Vibration */}
        <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={handleToggleSound}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 ${
              soundOn
                ? 'bg-emerald-600/10 border-emerald-600/40 text-emerald-800 dark:text-emerald-300'
                : 'border-[var(--border-hairline)] text-[var(--ink-muted)]'
            }`}
          >
            {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>Som: {soundOn ? 'Ligado' : 'Mudo'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleVibe}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 ${
              vibeOn
                ? 'bg-emerald-600/10 border-emerald-600/40 text-emerald-800 dark:text-emerald-300'
                : 'border-[var(--border-hairline)] text-[var(--ink-muted)]'
            }`}
          >
            <Vibrate className="w-4 h-4" />
            <span>Vibração: {vibeOn ? 'Ligada' : 'Off'}</span>
          </button>
        </div>

        {/* Utility Links: PWA, Tutorial, /dev/motion Storybook, Title */}
        <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => {
              setShowSettingsModal(false);
              setShowTutorialModal(true);
            }}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-hairline)] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <HelpCircle className="w-4 h-4" />
            <span>Ver Tutorial</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSettingsModal(false);
              onOpenMotionLab();
            }}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-hairline)] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-4 h-4 text-amber-500" />
            <span>Abrir /dev/motion</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSettingsModal(false);
              goToEntry();
            }}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-hairline)] text-xs font-semibold text-[var(--ink-secondary)]"
          >
            Tela Inicial
          </button>
        </div>
      </div>
    </MotionSheetModal>
  );
};
