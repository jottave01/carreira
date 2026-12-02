import React, { useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Bot, Shield, UserCheck, X } from 'lucide-react';
import { Club, Player, SeasonCupsState, StandingRow } from '../../types/domain';
import { getClubInspectionSnapshot } from '../../engine/boardExpectations';
import { ClubCrest } from '../ui/ClubCrest';
import { ClubTrophiesSection } from './ClubTrophiesSection';

interface ClubOverviewModalProps {
  open: boolean;
  onClose: () => void;
  club: Club | null;
  allClubs?: Club[];
  allPlayers: Player[];
  standings: StandingRow[];
  temporadaAtual: number;
  rodadaAtual: number;
  activeCups?: SeasonCupsState | null;
}

export const ClubOverviewModal: React.FC<ClubOverviewModalProps> = ({
  open,
  onClose,
  club,
  allClubs,
  allPlayers,
  standings,
  temporadaAtual,
  rodadaAtual,
  activeCups,
}) => {
  const clubPlayers = useMemo(
    () => (club ? allPlayers.filter((p) => p.clubeId === club.id) : []),
    [allPlayers, club]
  );

  const snapshot = useMemo(() => {
    if (!club) return null;
    return getClubInspectionSnapshot(
      club,
      clubPlayers,
      standings,
      temporadaAtual,
      rodadaAtual,
      allClubs,
      allPlayers,
      activeCups
    );
  }, [club, clubPlayers, standings, temporadaAtual, rodadaAtual, allClubs, allPlayers, activeCups]);

  if (!club || !snapshot) return null;

  const isHuman = club.ownerId !== null;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="club-overview-modal-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            data-testid="club-overview-modal"
            className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] shadow-2xl"
          >
            {/* Header Banner */}
            <div
              className="p-5 sm:p-6 text-white relative overflow-hidden"
              style={{
                background: `linear-gradient(128deg, #09130E 0%, ${club.corPrimaria} 78%, #0D2318 100%)`,
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="p-2 rounded-2xl bg-white/14 border border-white/20 shrink-0 shadow-md">
                    <ClubCrest club={club} size={56} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-white/75 uppercase tracking-wider">
                      Raio-X do Clube · Temporada {temporadaAtual}
                    </p>
                    <h2
                      id="club-overview-modal-title"
                      className="font-display text-3xl sm:text-4xl font-extrabold uppercase tracking-wide text-white drop-shadow-sm leading-none mt-1 truncate"
                    >
                      {snapshot.clubFormalShortName}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2.5 text-xs text-white/85 mt-1.5">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        {isHuman ? (
                          <>
                            <UserCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                            <span>Técnico: {club.ownerName || 'Player Humano'}</span>
                          </>
                        ) : (
                          <>
                            <Bot className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                            <span>Controlado por Bot</span>
                          </>
                        )}
                      </span>
                      <span className="text-white/40">·</span>
                      <span>
                        {club.estadio} ({club.capacidadeEstadio.toLocaleString('pt-BR')} lugares)
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar perfil do clube"
                  className="w-9 h-9 rounded-xl bg-white/12 hover:bg-white/22 border border-white/18 inline-flex items-center justify-center text-white transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Balanced & Aligned Overall Atual do Time Strip */}
              <div
                data-testid="club-overview-overall-strip"
                className="mt-5 pt-4 border-t border-white/18 grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-stretch"
              >
                <div className="col-span-2 sm:col-span-1 h-[76px] px-3.5 py-2.5 rounded-2xl bg-black/35 border border-amber-400/35 flex flex-col justify-between">
                  <span className="text-[11px] text-amber-200/90 font-bold uppercase tracking-wider whitespace-nowrap">
                    OVER Titulares
                  </span>
                  <div className="flex items-baseline justify-between gap-1.5">
                    <div className="flex items-baseline gap-1">
                      <span
                        data-testid="club-overview-starter-ovr"
                        className="font-display text-3xl font-extrabold font-tabular leading-none text-amber-300"
                      >
                        {snapshot.overallTitulares}
                      </span>
                      <span className="text-[10px] text-white/75 font-bold uppercase">OVR</span>
                    </div>
                    <span className="text-[10px] text-white/65 font-semibold whitespace-nowrap">11 titulares</span>
                  </div>
                </div>

                <div className="h-[76px] px-3.5 py-2.5 rounded-2xl bg-black/25 border border-white/14 flex flex-col justify-between">
                  <span className="text-[11px] text-white/75 font-semibold uppercase tracking-wider whitespace-nowrap">
                    Média Elenco
                  </span>
                  <div className="flex items-baseline justify-between gap-1">
                    <span
                      data-testid="club-overview-squad-ovr"
                      className="font-display text-3xl font-extrabold font-tabular leading-none text-white"
                    >
                      {snapshot.overallElenco}
                    </span>
                    <span className="text-[10px] text-white/65 font-semibold whitespace-nowrap">
                      {clubPlayers.length} atletas
                    </span>
                  </div>
                </div>

                <div className="h-[76px] px-3.5 py-2.5 rounded-2xl bg-black/25 border border-white/14 flex flex-col justify-between">
                  <span className="text-[11px] text-white/75 font-semibold uppercase tracking-wider whitespace-nowrap">
                    Ataque (ATA)
                  </span>
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="font-display text-3xl font-extrabold font-tabular leading-none text-white">
                      {snapshot.ataqueOvr}
                    </span>
                    <span className="text-[10px] text-white/65 font-semibold uppercase">Setor</span>
                  </div>
                </div>

                <div className="h-[76px] px-3.5 py-2.5 rounded-2xl bg-black/25 border border-white/14 flex flex-col justify-between">
                  <span className="text-[11px] text-white/75 font-semibold uppercase tracking-wider whitespace-nowrap">
                    Meio (MEI)
                  </span>
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="font-display text-3xl font-extrabold font-tabular leading-none text-white">
                      {snapshot.meioOvr}
                    </span>
                    <span className="text-[10px] text-white/65 font-semibold uppercase">Setor</span>
                  </div>
                </div>

                <div className="h-[76px] px-3.5 py-2.5 rounded-2xl bg-black/25 border border-white/14 flex flex-col justify-between">
                  <span className="text-[11px] text-white/75 font-semibold uppercase tracking-wider whitespace-nowrap">
                    Defesa &amp; GOL
                  </span>
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="font-display text-3xl font-extrabold font-tabular leading-none text-white">
                      {snapshot.defesaOvr}
                    </span>
                    <span className="text-[10px] text-white/65 font-semibold uppercase">Setor</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Body: 1. Colocações & Projeção Atual + 2. Galeria de Troféus */}
            <div className="p-4 sm:p-5 space-y-4">
              {/* Section 1: Colocações Atuais & Projeção Realista */}
              <section
                data-testid="club-overview-competitions"
                className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[var(--border-hairline)]">
                  <h3 className="font-display text-2xl font-extrabold leading-none flex items-center gap-2.5">
                    <Shield className="w-5 h-5 text-[var(--club-accent)] shrink-0" />
                    <span>
                      {snapshot.colocacoesCompeticoes.length === 1
                        ? `Colocação & Projeção · Temporada ${temporadaAtual}`
                        : `Colocações Atuais nas Competições · Temporada ${temporadaAtual}`}
                    </span>
                  </h3>
                  <span className="font-tabular text-xs font-extrabold px-3 py-1.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                    Formação Atual: {club.tatica.formacao} · {club.tatica.modeloJogo}
                  </span>
                </div>

                <div
                  className={
                    snapshot.colocacoesCompeticoes.length === 1
                      ? 'grid grid-cols-1 gap-3'
                      : 'grid sm:grid-cols-2 gap-3 items-stretch'
                  }
                >
                  {snapshot.colocacoesCompeticoes.map((comp) => {
                    const borderTone =
                      comp.destaqueTone === 'emerald'
                        ? 'border-emerald-500/45'
                        : comp.destaqueTone === 'amber'
                          ? 'border-amber-500/45'
                          : comp.destaqueTone === 'sky'
                            ? 'border-sky-500/45'
                            : comp.destaqueTone === 'indigo'
                              ? 'border-indigo-500/45'
                              : comp.destaqueTone === 'rose'
                                ? 'border-red-500/45'
                                : 'border-[var(--border-hairline)]';

                    return (
                      <div
                        key={comp.id}
                        data-testid={`club-placement-${comp.id}`}
                        className={`rounded-2xl bg-[var(--surface-canvas)] border ${borderTone} p-3.5 flex items-center gap-3.5`}
                      >
                        <div className="w-14 h-14 rounded-xl bg-white border border-black/10 p-1.5 flex items-center justify-center shrink-0 shadow-xs">
                          <img
                            src={comp.logoUrl}
                            alt={`Logo oficial ${comp.nome}`}
                            className="w-full h-full object-contain block"
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                              {comp.statusAtual}
                            </span>
                            <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                              {comp.projecaoRealista}
                            </span>
                          </div>
                          <h4 className="font-display text-lg font-extrabold leading-tight text-[var(--ink-primary)]">
                            {comp.nome}
                          </h4>
                          <p className="text-xs font-extrabold text-[var(--ink-primary)] leading-snug">
                            {comp.colocacaoOuFase}
                          </p>
                          <p className="text-[11px] text-[var(--ink-secondary)] leading-snug">
                            {comp.detalhe}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Section 2: Complete Club Trophy Gallery */}
              <ClubTrophiesSection
                club={club}
                temporadaAtual={temporadaAtual}
                rodadaAtual={rodadaAtual}
                standings={standings}
                allClubs={allClubs}
                allPlayers={allPlayers}
                hideProjectionSection={true}
              />
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
