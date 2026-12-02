import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, FolderOpen, LogOut, Play, PlusCircle, Sparkles, RotateCcw, Trash2 } from 'lucide-react';
import { useCareer } from '../../store/CareerContext';
import { PWAInstallButton } from '../ui/PWAInstallButton';
import { MOTION_DURATIONS, MOTION_EASINGS } from '../../motion/tokens';
import { BRASILEIRAO_TROPHY_ICON, MARACANA_CRISTO_HERO_IMG } from './LoginScreen';

const HERO_IMG = MARACANA_CRISTO_HERO_IMG;

export const EntryScreen: React.FC<{
  onOpenMotionLab: () => void;
  authEmail?: string;
  onSignOut?: () => void;
}> = ({ onOpenMotionLab, authEmail, onSignOut }) => {
  const {
    goToWizard,
    quickStartDemo,
    resumeSavedCareer,
    hasSavedCareer,
    savedCareers,
    loadSavedCareerById,
    deleteSavedCareer,
  } = useCareer();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const activeTag = document.activeElement?.tagName.toLowerCase();
        if (activeTag === 'button' || activeTag === 'input' || activeTag === 'a') return;
        e.preventDefault();
        if (hasSavedCareer) {
          resumeSavedCareer();
        } else {
          quickStartDemo('flamengo');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hasSavedCareer, resumeSavedCareer, quickStartDemo]);

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-gradient-to-br from-[#07160f] via-[#0c2317] to-[#06101b] text-white flex flex-col justify-between">
      {/* Full-bleed Aerial Maracanã Flamengo Matchday + Cristo Redentor Backdrop */}
      {!heroImgFailed && (
        <img
          src={HERO_IMG}
          alt="Vista aérea do Maracanã lotado em dia de jogo do Flamengo com o Cristo Redentor ao fundo no Rio de Janeiro"
          referrerPolicy="no-referrer"
          onError={() => setHeroImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover object-center scale-[1.01]"
        />
      )}
      {/* Measured contrast scrim preserving clear readability over calm left/bottom negative space */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(106deg, rgba(6,16,12,0.86) 0%, rgba(6,16,12,0.56) 44%, rgba(6,16,12,0.22) 100%)',
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(6,14,18,0.28) 0%, rgba(6,14,18,0.04) 36%, rgba(6,14,12,0.62) 100%)',
        }}
      />

      {/* Minimal Top Bar inside Game Shell */}
      <div className="relative z-10 max-w-7xl w-full mx-auto px-5 sm:px-8 pt-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-white/95 p-1.5 shadow-lg ring-1 ring-amber-400/50 flex items-center justify-center shrink-0">
            <img
              src={BRASILEIRAO_TROPHY_ICON}
              alt="Taça do Brasileirão"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain block"
            />
          </div>
          <span className="font-display text-2xl font-extrabold tracking-wide whitespace-nowrap">
            SÉRIE A 2026
          </span>
        </div>

        <div className="flex items-center gap-2">
          {authEmail && (
            <span className="hidden md:inline text-xs text-white/75 truncate max-w-[200px]">
              {authEmail}
            </span>
          )}
          <button
            type="button"
            onClick={onOpenMotionLab}
            className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span>Motion Lab</span>
          </button>
          <PWAInstallButton compact />
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sair da conta"
              className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-4 h-4 text-white/80" />
              <span>Sair</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Asymmetric Hero Content + Saved Careers Manager */}
      <div className="relative z-10 max-w-7xl w-full mx-auto px-5 sm:px-8 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION_DURATIONS.slow, ease: MOTION_EASINGS.enter }}
          className="lg:col-span-7 max-w-xl space-y-6"
        >
          {/* Bespoke SVG Title Lockup */}
          <div className="space-y-2">
            <p className="text-xs font-semibold tracking-[0.18em] uppercase text-amber-300">
              Temporada Oficial · 20 Clubes · 38 Rodadas
            </p>
            <h1 className="font-display text-6xl sm:text-7xl font-extrabold leading-[0.94] tracking-tight text-white">
              BRASILEIRÃO 2026
              <span className="block text-amber-400">MODO CARREIRA</span>
            </h1>
          </div>

          <p className="text-base sm:text-lg text-white/85 leading-relaxed max-w-lg">
            Assuma um dos 20 clubes da Série A, negocie em leilões multiplayer com anti-snipe,
            defina táticas no campo 2D e acompanhe cada rodada simultânea nos horários oficiais.
          </p>

          {/* Primary Actions (<= 3 concise CTAs — prioritizes resuming existing career to prevent accidental restarts) */}
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-2">
            {hasSavedCareer ? (
              <button
                type="button"
                data-start="true"
                onClick={resumeSavedCareer}
                className="min-h-[52px] px-6 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#111814] font-bold text-base inline-flex items-center justify-center gap-2 shadow-xl transition-transform active:scale-[0.98] whitespace-nowrap"
              >
                <RotateCcw className="w-5 h-5" />
                <span>Continuar Carreira</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                data-start="true"
                onClick={() => quickStartDemo('flamengo')}
                className="min-h-[52px] px-6 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#111814] font-bold text-base inline-flex items-center justify-center gap-2 shadow-xl transition-transform active:scale-[0.98] whitespace-nowrap"
              >
                <Play className="w-5 h-5 fill-current" />
                <span>Jogar Agora</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={goToWizard}
              className="min-h-[52px] px-6 rounded-xl bg-emerald-700/90 hover:bg-emerald-600 text-white border border-white/20 font-semibold text-base inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98] whitespace-nowrap"
            >
              <PlusCircle className="w-5 h-5" />
              <span>Criar Carreira Multiplayer</span>
            </button>

            {hasSavedCareer && (
              <button
                type="button"
                onClick={() => quickStartDemo('flamengo')}
                className="min-h-[52px] px-5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 font-semibold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Nova Carreira Rápida</span>
              </button>
            )}
          </div>
        </motion.div>

        {/* Created Careers Panel (visible when careers exist so Admin can inspect, open, or delete) */}
        {savedCareers.length > 0 && (
          <motion.section
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: MOTION_DURATIONS.base, ease: MOTION_EASINGS.enter }}
            data-testid="entry-saved-careers"
            className="lg:col-span-5 rounded-2xl bg-[#091810]/85 backdrop-blur-md border border-white/15 p-4 sm:p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
              <h2 className="font-display text-2xl font-extrabold tracking-tight">
                Carreiras Criadas ({savedCareers.length})
              </h2>
              <span className="text-[11px] text-amber-300 font-semibold">Admin</span>
            </div>

            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-0.5">
              {savedCareers.map((c) => {
                const isConfirming = confirmDeleteId === c.id;
                return (
                  <div
                    key={c.id}
                    data-testid={`entry-career-card-${c.id}`}
                    className="p-3 rounded-xl bg-white/6 border border-white/10 flex flex-wrap items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-sm text-white truncate">{c.nome}</p>
                      <p className="text-[11px] text-white/75 font-tabular mt-0.5">
                        {c.clubName ? `${c.clubName} · ` : ''}Temp. {c.temporada} · Rod. {c.rodada}/38
                        {c.horarioRodada1 && c.horarioRodada2
                          ? ` · ${c.horarioRodada1} / ${c.horarioRodada2}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => loadSavedCareerById(c.id)}
                        className="min-h-[34px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#111814] text-xs font-bold inline-flex items-center gap-1"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Entrar</span>
                      </button>

                      {!isConfirming ? (
                        <button
                          type="button"
                          aria-label={`Excluir carreira ${c.nome}`}
                          onClick={() => setConfirmDeleteId(c.id)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-red-500/20 hover:bg-red-500/35 text-red-200 border border-red-400/30 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Excluir</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteSavedCareer(c.id);
                              setConfirmDeleteId(null);
                            }}
                            className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-bold"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[34px] px-2 rounded-lg bg-white/15 text-white text-xs font-semibold"
                          >
                            Não
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.section>
        )}
      </div>

      {/* Quiet Single-Line Bottom Safe Margin Footer */}
      <div className="relative z-10 max-w-7xl w-full mx-auto px-5 sm:px-8 pb-6 flex flex-wrap items-center justify-between gap-3 text-xs text-white/65">
        <span>Motor 2D PixiJS Determinístico · Regras CBF · Mercado Europa &amp; Sul-América</span>
        <span>Enter para início rápido · Persistência local pronta para Supabase</span>
      </div>
    </div>
  );
};
