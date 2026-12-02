import React from 'react';
import { motion } from 'motion/react';
import { Award, Calendar, CheckCircle2, ShieldCheck, Sparkles, Trophy } from 'lucide-react';
import { Club, CompetitionId, Player, StandingRow } from '../../types/domain';
import {
  computeNextSeasonQualifications,
  computeSquadRealisticProjection,
  formatClubFormalShortName,
} from '../../engine/boardExpectations';
import { LottieCelebration } from '../../motion/components';

interface ClubTrophiesSectionProps {
  club: Club;
  temporadaAtual: number;
  rodadaAtual: number;
  standings: StandingRow[];
  allClubs?: Club[];
  allPlayers?: Player[];
  hideProjectionSection?: boolean;
}

interface CompetitionShowcaseItem {
  id: CompetitionId;
  nome: string;
  subtitulo: string;
  logoUrl?: string;
  criterioVaga: string;
  disponivelDesde: string;
  accentClass: string;
}

const COMPETITIONS_CATALOG: CompetitionShowcaseItem[] = [
  {
    id: 'brasileirao',
    nome: 'Brasileirão Série A',
    subtitulo: 'Campeonato Brasileiro · 38 rodadas',
    logoUrl: '/assets/brasileirao-2026-logo.png',
    criterioVaga: 'Disputado em todas as temporadas',
    disponivelDesde: 'Temporada 1 (2026+)',
    accentClass: 'border-emerald-600/30',
  },
  {
    id: 'libertadores',
    nome: 'CONMEBOL Libertadores',
    subtitulo: 'Glória Eterna · Sul-Americano',
    logoUrl: '/assets/libertadores-logo.png',
    criterioVaga: 'G4 (Grupos) e 5º–6º (Pré-Libertadores) na temporada anterior',
    disponivelDesde: 'A partir da 2ª temporada',
    accentClass: 'border-amber-500/35',
  },
  {
    id: 'copa_do_brasil',
    nome: 'Copa do Brasil',
    subtitulo: 'Mata-mata Nacional · CBF',
    logoUrl: '/assets/copa-do-brasil-logo.png',
    criterioVaga: 'Vaga direta na 3ª Fase (Pré-Oitavas) para todos os clubes da Série A',
    disponivelDesde: 'A partir da 2ª temporada',
    accentClass: 'border-sky-600/35',
  },
  {
    id: 'sul_americana',
    nome: 'Copa Sul-Americana',
    subtitulo: 'Torneio Continental · CONMEBOL',
    logoUrl: '/assets/sul-americana-logo.png',
    criterioVaga: '7º ao 12º colocado do Brasileirão na temporada anterior',
    disponivelDesde: 'A partir da 2ª temporada',
    accentClass: 'border-indigo-500/30',
  },
];

export const ClubTrophiesSection: React.FC<ClubTrophiesSectionProps> = ({
  club,
  temporadaAtual,
  rodadaAtual,
  standings,
  allClubs,
  allPlayers,
  hideProjectionSection = false,
}) => {
  const trophies = club.trofeus ?? [];
  const isFirstSeason = temporadaAtual === 2026;
  const seasonFinished = rodadaAtual >= 38;
  const rankIdx = standings.findIndex((s) => s.clubId === club.id);
  const currentRank = rankIdx >= 0 ? rankIdx + 1 : 10;

  const realisticProj = computeSquadRealisticProjection(
    club,
    allClubs && allClubs.length > 0 ? allClubs : [club],
    allPlayers ?? [],
    standings,
    rodadaAtual
  );

  // When a season finishes (rodadaAtual >= 38), final table position defines next season's spots.
  const endOfSeasonEarnedSpots = seasonFinished
    ? computeNextSeasonQualifications(
        currentRank,
        temporadaAtual + 1,
        currentRank <= 16 || club.ownerId !== null
      )
    : [];

  const activeSeasonQualifications = club.classificacoesProximaTemporada ?? [];
  const formalShortName = formatClubFormalShortName(club);
  const gradPrefix = `cup3d_${club.id}`;

  return (
    <div data-testid="club-trophies-section" className="space-y-4">
      {/* 1. Galeria de Troféus do Clube (somente conquistas durante a carreira criada) */}
      <section className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[var(--border-hairline)]">
          <h2 className="font-display text-2xl font-extrabold leading-none flex items-center gap-2.5">
            <svg
              viewBox="0 0 64 64"
              aria-hidden="true"
              className="w-[1.05em] h-[1.05em] shrink-0 overflow-visible drop-shadow-[0_2px_4px_rgba(0,0,0,0.28)]"
            >
              <defs>
                <linearGradient id={`${gradPrefix}_gold`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#FFF6B7" />
                  <stop offset="28%" stopColor="#FACC15" />
                  <stop offset="62%" stopColor="#D97706" />
                  <stop offset="100%" stopColor="#78350F" />
                </linearGradient>
                <linearGradient id={`${gradPrefix}_silver`} x1="0%" y1="0%" x2="100%" y2="85%">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="38%" stopColor="#E2E8F0" />
                  <stop offset="72%" stopColor="#94A3B8" />
                  <stop offset="100%" stopColor="#475569" />
                </linearGradient>
                <linearGradient id={`${gradPrefix}_base`} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#1E293B" />
                  <stop offset="45%" stopColor="#334155" />
                  <stop offset="100%" stopColor="#0F172A" />
                </linearGradient>
              </defs>
              <path
                d="M17 12 C7 13, 6 28, 17 33 C20 34, 21 31, 18 29 C11 26, 12 17, 18 16 Z"
                fill={`url(#${gradPrefix}_silver)`}
              />
              <path
                d="M47 12 C57 13, 58 28, 47 33 C44 34, 43 31, 46 29 C53 26, 52 17, 46 16 Z"
                fill={`url(#${gradPrefix}_silver)`}
              />
              <path
                d="M13 7 L23 11 L27 38 L22 39 C18 28, 15 17, 13 7 Z"
                fill={`url(#${gradPrefix}_silver)`}
              />
              <path
                d="M51 7 L41 11 L37 38 L42 39 C46 28, 49 17, 51 7 Z"
                fill={`url(#${gradPrefix}_silver)`}
              />
              <path
                d="M18 9 C27 13, 37 13, 46 9 L40 37 C37 42, 27 42, 24 37 Z"
                fill={`url(#${gradPrefix}_gold)`}
              />
              <ellipse
                cx="32"
                cy="9.5"
                rx="14"
                ry="3.2"
                fill="#FEF08A"
                stroke="#B45309"
                strokeWidth="1"
              />
              <path
                d="M23 12 L27 12.5 L29 35 L25.5 34.5 Z"
                fill="#FFFFFF"
                fillOpacity="0.45"
              />
              <circle
                cx="32"
                cy="23.5"
                r="6.2"
                fill={`url(#${gradPrefix}_gold)`}
                stroke="#FEF9C3"
                strokeWidth="1.2"
              />
              <circle cx="30.2" cy="21.6" r="1.8" fill="#FFFFFF" fillOpacity="0.65" />
              <path
                d="M27.5 38 L36.5 38 L38.5 46.5 L25.5 46.5 Z"
                fill={`url(#${gradPrefix}_gold)`}
              />
              <rect x="24" y="46" width="16" height="3" rx="1.5" fill={`url(#${gradPrefix}_silver)`} />
              <path
                d="M20 49 L44 49 L47 55.5 L17 55.5 Z"
                fill={`url(#${gradPrefix}_base)`}
              />
              <rect x="15" y="55" width="34" height="4.5" rx="2" fill={`url(#${gradPrefix}_base)`} />
              <rect x="25" y="51" width="14" height="2.8" rx="0.8" fill={`url(#${gradPrefix}_gold)`} />
            </svg>
            <span>Galeria de Troféus · {formalShortName}</span>
          </h2>
          <span className="font-tabular text-xs font-extrabold px-3 py-1.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-amber-600 dark:text-amber-400">
            Total na Carreira: {trophies.length} {trophies.length === 1 ? 'Título' : 'Títulos'}
          </span>
        </div>

        {/* Perfectly Aligned 4-Column Competition Trophy Grid (official logo only + animated on trophy win) */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
          {COMPETITIONS_CATALOG.map((comp) => {
            const compTrophies = trophies.filter((t) => t.competicao === comp.id);
            const hasTrophy = compTrophies.length > 0;
            return (
              <div
                key={comp.id}
                data-testid={`trophy-slot-${comp.id}`}
                data-trophy-won={hasTrophy ? 'true' : 'false'}
                className={`relative overflow-hidden h-full rounded-2xl bg-[var(--surface-canvas)] border p-3.5 flex flex-col justify-between gap-3 transition-all ${
                  hasTrophy
                    ? 'border-amber-400 ring-1 ring-amber-400/50 shadow-[0_0_18px_rgba(245,158,11,0.18)]'
                    : comp.accentClass
                }`}
              >
                {hasTrophy && (
                  <div className="pointer-events-none absolute -top-3 -right-3 w-20 h-20 opacity-75">
                    <LottieCelebration kind="trophy" className="w-full h-full" />
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <motion.div
                    animate={
                      hasTrophy
                        ? {
                            scale: [1, 1.09, 1],
                            y: [0, -3, 0],
                            rotate: [0, -3, 3, 0],
                          }
                        : undefined
                    }
                    transition={
                      hasTrophy
                        ? {
                            duration: 2.4,
                            repeat: Infinity,
                            ease: 'easeInOut',
                          }
                        : undefined
                    }
                    className={`relative w-12 h-12 rounded-xl bg-white border p-1.5 flex items-center justify-center shrink-0 ${
                      hasTrophy
                        ? 'border-amber-400 ring-2 ring-amber-400/45 shadow-[0_0_14px_rgba(245,158,11,0.45)]'
                        : 'border-black/10 shadow-xs'
                    }`}
                  >
                    {comp.logoUrl ? (
                      <img
                        src={comp.logoUrl}
                        alt={`Logo oficial ${comp.nome}`}
                        className="w-full h-full object-contain block"
                      />
                    ) : (
                      <Trophy className="w-6 h-6 text-indigo-600" />
                    )}
                    {hasTrophy && (
                      <span
                        title="Taça Conquistada!"
                        className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-amber-400 text-[#111814] flex items-center justify-center shadow"
                      >
                        <Sparkles className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </motion.div>

                  <div className="text-right">
                    <span className="font-display text-2xl font-extrabold font-tabular leading-none block text-[var(--ink-primary)]">
                      {compTrophies.length}
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-muted)] block mt-0.5">
                      {compTrophies.length === 1 ? 'Taça' : 'Taças'}
                    </span>
                  </div>
                </div>

                <div className="min-w-0">
                  <h3 className="font-display text-base font-extrabold leading-tight text-[var(--ink-primary)] truncate">
                    {comp.nome}
                  </h3>
                  <p className="text-[11px] text-[var(--ink-muted)] mt-0.5 truncate">
                    {comp.disponivelDesde}
                  </p>
                </div>

                <div className="pt-2 border-t border-[var(--border-hairline)] min-h-[26px] flex items-center">
                  {hasTrophy ? (
                    <div className="flex flex-wrap gap-1">
                      {compTrophies.map((tr) => (
                        <span
                          key={tr.id}
                          className="text-[10px] font-tabular font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        >
                          {tr.temporada}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--ink-muted)] truncate">
                      Aguardando conquista
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Chronological List of Won Trophies in Career with Animated Logo */}
        {trophies.length > 0 && (
          <div className="space-y-2 pt-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Conquistas Registradas na Carreira
            </h3>
            <div className="grid sm:grid-cols-2 gap-3">
              {trophies.map((tr) => (
                <motion.div
                  key={tr.id}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="relative overflow-hidden rounded-xl bg-[var(--surface-canvas)] border border-amber-400/60 p-3.5 flex items-center gap-3.5 shadow-[0_0_14px_rgba(245,158,11,0.14)]"
                >
                  <motion.div
                    animate={{
                      scale: [1, 1.08, 1],
                      y: [0, -2, 0],
                    }}
                    transition={{
                      duration: 2.2,
                      repeat: Infinity,
                      ease: 'easeInOut',
                    }}
                    className="w-12 h-12 rounded-xl bg-white border border-amber-400 ring-2 ring-amber-400/35 p-1.5 flex items-center justify-center shrink-0 shadow"
                  >
                    {tr.tacaUrl || tr.logoUrl ? (
                      <img
                        src={tr.tacaUrl ?? tr.logoUrl}
                        alt={tr.titulo}
                        className="w-full h-full object-contain block"
                      />
                    ) : (
                      <Award className="w-6 h-6 text-amber-500" />
                    )}
                  </motion.div>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-lg font-extrabold leading-tight text-[var(--ink-primary)] truncate">
                      {tr.titulo}
                    </p>
                    <p className="text-xs text-[var(--ink-secondary)] mt-0.5 truncate">
                      {tr.competicaoNome}
                      {tr.detalhe ? ` · ${tr.detalhe}` : ''}
                    </p>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 2. Projeção da Temporada Atual (exibido em Meu Clube -> Troféus; no modal da tabela já aparece na seção superior) */}
      {!hideProjectionSection && (
        <section className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-[var(--border-hairline)]">
            <h3 className="font-display text-2xl font-extrabold leading-none flex items-center gap-2">
              <Calendar className="w-5 h-5 text-[var(--club-accent)]" />
              <span>
                {isFirstSeason && !seasonFinished
                  ? `Projeção do Elenco · Brasileirão ${temporadaAtual}`
                  : seasonFinished
                    ? `Vagas Definidas para a Temporada ${temporadaAtual + 1}`
                    : `Projeção & Competições da Temporada ${temporadaAtual}`}
              </span>
            </h3>
            <span className="font-tabular text-xs font-bold px-3 py-1.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
              {rodadaAtual > 0
                ? `Tabela Atual: #${currentRank}º · Projeção Elenco: #${realisticProj.projectedRank}º`
                : `Projeção pela Força do Elenco: #${realisticProj.projectedRank}º`}
            </span>
          </div>

          {isFirstSeason && !seasonFinished ? (
            <div
              data-testid="s1-brasileirao-only-projection"
              className="rounded-xl bg-[var(--surface-canvas)] border border-emerald-500/35 p-4 flex items-center gap-4"
            >
              <div className="w-12 h-12 rounded-xl bg-white border border-black/10 p-1.5 flex items-center justify-center shrink-0">
                <img
                  src="/assets/brasileirao-2026-logo.png"
                  alt="Brasileirão Série A"
                  className="w-full h-full object-contain block"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Única Competição da 1ª Temporada · Projeção Realista do Elenco</span>
                </div>
                <p className="font-display text-lg font-extrabold leading-tight text-[var(--ink-primary)]">
                  Brasileirão Série A {temporadaAtual} — {realisticProj.faixaTitulo}
                </p>
                <p className="text-xs text-[var(--ink-secondary)]">
                  {realisticProj.faixaSubtitulo} · Projeção para {temporadaAtual + 1}: {realisticProj.vagaProjetadaProximaTemporada}.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="rounded-xl bg-[var(--surface-canvas)] border border-emerald-500/35 p-4 flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-white border border-black/10 p-1.5 flex items-center justify-center shrink-0">
                  <img
                    src="/assets/brasileirao-2026-logo.png"
                    alt="Brasileirão Série A"
                    className="w-full h-full object-contain block"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {seasonFinished ? `Classificação Final · ${temporadaAtual}` : `Em disputa · Temporada ${temporadaAtual}`}
                    </span>
                  </div>
                  <p className="font-display text-lg font-extrabold leading-tight text-[var(--ink-primary)] mt-0.5">
                    Brasileirão Série A
                  </p>
                  <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                    <strong>{realisticProj.faixaTitulo}</strong>
                  </p>
                </div>
              </div>

              {(seasonFinished ? endOfSeasonEarnedSpots : activeSeasonQualifications).map((spot) => (
                <div
                  key={`${spot.competicao}_${spot.temporada}`}
                  className="rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] p-4 flex items-center gap-3.5"
                >
                  <div className="w-12 h-12 rounded-xl bg-white border border-black/10 p-1.5 flex items-center justify-center shrink-0">
                    {spot.logoUrl ? (
                      <img
                        src={spot.logoUrl}
                        alt={spot.nome}
                        className="w-full h-full object-contain block"
                      />
                    ) : (
                      <ShieldCheck className="w-6 h-6 text-indigo-600" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {seasonFinished
                          ? `Classificado para ${spot.temporada}`
                          : `Classificado via temporada ${temporadaAtual - 1}`}
                      </span>
                    </div>
                    <p className="font-display text-lg font-extrabold leading-tight text-[var(--ink-primary)] mt-0.5">
                      {spot.nome}
                    </p>
                    <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                      <strong>{spot.fase}</strong> · {spot.criterio}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
