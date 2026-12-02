import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { useMotionSettings } from './MotionContext';
import {
  AnimatedAttributeBar,
  AnimatedNumber,
  AuctionCountdownRing,
  LottieCelebration,
  SkeletonBlock,
} from './components';
import { FifaPlayerCard } from '../components/ui/FifaPlayerCard';
import { ClubKitSvg } from '../components/ui/ClubKitSvg';
import { createInitialClubs } from '../data/clubs2026';
import { generateAllSquads } from '../data/squadGenerator';
import { formatBRL } from '../design/tokens';
import { AnimationPreference } from '../types/domain';
import { VARIANTS } from './tokens';

/**
 * Dedicated /dev/motion Storybook Page allowing independent inspection
 * and testing of every isolated animation component across Full / Reduced / Off modes.
 */
export const MotionStorybook: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { preference, setPreference } = useMotionSettings();
  const [counterVal, setCounterVal] = useState(145_000_000);
  const [ringMs, setRingMs] = useState(4 * 60_000);
  const [showLottie, setShowLottie] = useState(true);
  const [shakeTrigger, setShakeTrigger] = useState(0);

  const sampleData = useMemo(() => {
    const clubs = createInitialClubs();
    const { clubs: readyClubs, players } = generateAllSquads(clubs.slice(0, 2));
    const findByPos = (pos: string, fallbackIdx: number) =>
      players.find((p) => p.posicao === pos) ?? players[fallbackIdx];
    return {
      club: readyClubs[0],
      elite: { ...findByPos('MEI', 10), overall: 86, overallAnterior: 84, nome: 'Giorgian de Arrascaeta', posicao: 'MEI' as const },
      gold: { ...findByPos('ATA', 14), overall: 78, overallAnterior: 79, nome: 'Pedro Henrique', posicao: 'ATA' as const },
      silver: { ...findByPos('MC', 8), overall: 70, nome: 'Matheus Cunha', posicao: 'MC' as const },
      bronze: { ...findByPos('ZAG', 4), overall: 63, nome: 'Kauã Silva', posicao: 'ZAG' as const },
    };
  }, []);

  return (
    <div className="min-h-screen bg-[var(--surface-canvas)] text-[var(--ink-primary)] py-6 px-4 sm:px-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] px-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] text-xs font-bold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" /> Voltar ao Jogo
            </button>
            <div>
              <h1 className="font-display text-3xl font-extrabold leading-none flex items-center gap-2">
                <Sparkles className="w-6 h-6 text-amber-500" />
                <span>/dev/motion — Storybook de Animações</span>
              </h1>
              <p className="text-xs text-[var(--ink-muted)] mt-1">
                Tokens em /src/motion/tokens.ts · 60fps compositor-only (transform + opacity)
              </p>
            </div>
          </div>

          <div className="flex p-1 rounded-xl bg-[var(--surface-subtle)]">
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
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-bold ${
                  preference === val ? 'bg-emerald-800 text-white shadow' : 'text-[var(--ink-secondary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* 1. FIFA Cards: 4 Rarities + Tilt 3D + Shine + Flip */}
        <section className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-4">
          <h2 className="font-display text-2xl font-bold">1. Cartas FIFA (Elite, Ouro, Prata, Bronze) · Tilt 3D &amp; Flip</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 justify-items-center">
            {[sampleData.elite, sampleData.gold, sampleData.silver, sampleData.bronze].map((pl) => (
              <FifaPlayerCard
                key={pl.id}
                player={pl}
                clubColors={{
                  cor1: sampleData.club.corPrimaria,
                  cor2: sampleData.club.corSecundaria,
                  sigla: sampleData.club.sigla,
                  slug: sampleData.club.slug,
                }}
              />
            ))}
          </div>
        </section>

        {/* 2. Numbers Count-up, Auction Ring, Shake, Attribute Bars */}
        <div className="grid md:grid-cols-2 gap-5">
          <section className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-4">
            <h2 className="font-display text-2xl font-bold">2. Números Count-up &amp; Shake</h2>
            <div className="flex items-center justify-between gap-4">
              <p className="font-display text-4xl font-extrabold">
                <AnimatedNumber value={counterVal} formatter={(n) => formatBRL(n, true)} />
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setCounterVal((v) => v + 22_500_000)}
                  className="min-h-[40px] px-3 rounded-xl bg-emerald-700 text-white text-xs font-bold"
                >
                  +22,5M
                </button>
                <button
                  type="button"
                  onClick={() => setCounterVal((v) => Math.max(0, v - 18_000_000))}
                  className="min-h-[40px] px-3 rounded-xl bg-red-600 text-white text-xs font-bold"
                >
                  -18M
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
              <motion.div
                key={shakeTrigger}
                variants={VARIANTS.shakeError}
                animate={shakeTrigger > 0 ? 'shake' : 'idle'}
                className="px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs font-semibold text-red-700 dark:text-red-400"
              >
                Feedback de clube ocupado / erro
              </motion.div>
              <button
                type="button"
                onClick={() => setShakeTrigger((n) => n + 1)}
                className="min-h-[40px] px-3.5 rounded-xl border border-[var(--border-hairline)] text-xs font-bold"
              >
                Testar Shake
              </button>
            </div>
          </section>

          <section className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-4">
            <h2 className="font-display text-2xl font-bold">3. Anel de Leilão (Anti-Snipe) &amp; Lottie Confete</h2>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <AuctionCountdownRing remainingMs={ringMs} totalMs={5 * 3600_000} isUrgent={ringMs <= 5 * 60_000} size={68} />
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setRingMs((m) => (m <= 5 * 60_000 ? 3.5 * 3600_000 : 3 * 60_000))}
                    className="min-h-[38px] px-3 rounded-xl border border-[var(--border-hairline)] text-xs font-bold block"
                  >
                    Alternar Urgência Anti-Snipe
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {showLottie && <LottieCelebration kind="goal" className="w-24 h-24" />}
                <button
                  type="button"
                  onClick={() => {
                    setShowLottie(false);
                    setTimeout(() => setShowLottie(true), 40);
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-amber-400 text-[#111814] text-xs font-bold"
                >
                  Disparar Gol
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* 3. Attribute Bars, Skeleton Shimmer & SVG Kits */}
        <div className="grid md:grid-cols-2 gap-5">
          <section className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-3">
            <h2 className="font-display text-2xl font-bold">4. Barras de Atributos &amp; Skeleton Shimmer</h2>
            <AnimatedAttributeBar label="Finalização" value={88} />
            <AnimatedAttributeBar label="Passe" value={84} />
            <AnimatedAttributeBar label="Ritmo" value={76} />
            <div className="pt-2 space-y-2">
              <SkeletonBlock className="h-10 w-full" />
              <SkeletonBlock className="h-10 w-3/4" />
            </div>
          </section>

          <section className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-3">
            <h2 className="font-display text-2xl font-bold">5. Uniformes SVG Gerados por Cores do Clube</h2>
            <div className="flex items-center gap-6 pt-2">
              <div className="text-center">
                <ClubKitSvg club={sampleData.club} variant="home" size={92} number={10} />
                <p className="text-xs font-semibold mt-1">Titular</p>
              </div>
              <div className="text-center">
                <ClubKitSvg club={sampleData.club} variant="away" size={92} number={9} />
                <p className="text-xs font-semibold mt-1">Reserva</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
