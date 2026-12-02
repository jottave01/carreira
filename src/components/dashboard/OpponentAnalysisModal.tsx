import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, RefreshCw, Users, Shield, UserCheck, Bot } from 'lucide-react';
import { Club, Player } from '../../types/domain';
import { FORMATIONS, autoPickLineup, computeLineupEffectiveOverall } from '../../engine/formations';
import { choosePreMatchBotTactics, getBotDifficultyProfile } from '../../services/aiTacticsService';
import { ClubCrest } from '../ui/ClubCrest';
import { formatTimeBRT } from '../../engine/schedule';

interface OpponentAnalysisModalProps {
  open: boolean;
  onClose: () => void;
  opponentClub: Club;
  opponentSquad: Player[];
  userClub: Club | null;
  userSquad: Player[];
  isOpponentHome: boolean;
  roundNumber: number;
  nivelBots: number;
  onSyncClubTactics: (clubId: string) => Promise<unknown>;
}

function getShortDisplayName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  const last = parts[parts.length - 1];
  if (last.length <= 3 && parts.length >= 2) {
    return `${parts[parts.length - 2]} ${last}`;
  }
  return last;
}

export const OpponentAnalysisModal: React.FC<OpponentAnalysisModalProps> = ({
  open,
  onClose,
  opponentClub,
  opponentSquad,
  userClub,
  userSquad,
  isOpponentHome,
  roundNumber,
  nivelBots,
  onSyncClubTactics,
}) => {
  const [syncing, setSyncing] = useState(false);

  // Every time the modal opens, pull the latest authoritative lineup/style from server/Supabase
  useEffect(() => {
    if (!open || !opponentClub?.id) return;
    let active = true;
    setSyncing(true);
    onSyncClubTactics(opponentClub.id)
      .catch(() => {})
      .finally(() => {
        if (active) setSyncing(false);
      });
    return () => {
      active = false;
    };
  }, [open, opponentClub?.id, onSyncClubTactics]);

  const handleManualRefresh = async () => {
    setSyncing(true);
    try {
      await onSyncClubTactics(opponentClub.id);
    } finally {
      setSyncing(false);
    }
  };

  const isHumanOpponent = opponentClub.ownerId !== null;
  const botProfile = useMemo(() => getBotDifficultyProfile(nivelBots), [nivelBots]);

  // For human rivals: 100% live synced `opponentClub.tatica` (reflects their exact latest edit!).
  // For bot rivals: deterministic pre-match lineup & style corresponding to admin's `nivelBots` difficulty.
  const activeTactics = useMemo(() => {
    if (isHumanOpponent || !userClub) {
      return {
        formacao: opponentClub.tatica.formacao,
        modeloJogo: opponentClub.tatica.modeloJogo,
        postura: opponentClub.tatica.postura ?? 'Equilibrado',
        titulares: opponentClub.tatica.titulares,
        updatedAt: opponentClub.tatica.updatedAt,
      };
    }
    const botPlan = choosePreMatchBotTactics(
      opponentClub,
      opponentSquad,
      userClub,
      userSquad,
      isOpponentHome,
      nivelBots
    );
    return {
      formacao: botPlan.formacao,
      modeloJogo: botPlan.modeloJogo,
      postura: botPlan.postura,
      titulares: botPlan.titulares,
      updatedAt: opponentClub.tatica.updatedAt,
    };
  }, [isHumanOpponent, opponentClub, opponentSquad, userClub, userSquad, isOpponentHome, nivelBots]);

  const formationDef = FORMATIONS[activeTactics.formacao] ?? FORMATIONS['4-3-3'];

  const starters = useMemo(() => {
    const byId = new Map(opponentSquad.map((p) => [p.id, p]));
    let list = activeTactics.titulares
      .map((id) => byId.get(id))
      .filter((p): p is Player => Boolean(p));

    if (list.length < 11) {
      const fallback = autoPickLineup(opponentSquad, activeTactics.formacao);
      list = fallback.titulares.map((id) => byId.get(id)).filter((p): p is Player => Boolean(p));
    }
    return list.slice(0, 11);
  }, [opponentSquad, activeTactics.titulares, activeTactics.formacao]);

  const startersAvgOvr = useMemo(() => {
    if (starters.length === 0) return 0;
    return computeLineupEffectiveOverall(starters, activeTactics.formacao);
  }, [starters, activeTactics.formacao]);

  const lastSyncLabel = useMemo(() => {
    if (!activeTactics.updatedAt) return 'Sincronizado em tempo real';
    return `Atualizado às ${formatTimeBRT(activeTactics.updatedAt, true)} BRT`;
  }, [activeTactics.updatedAt]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="opponent-analysis-title"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            data-testid="opponent-analysis-modal"
            className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[var(--surface-card)] border border-[var(--border-hairline)] shadow-2xl"
          >
            {/* Header */}
            <div
              className="p-5 text-white relative overflow-hidden"
              style={{
                background: `linear-gradient(128deg, #09130E 0%, ${opponentClub.corPrimaria} 78%, #0D2318 100%)`,
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-1.5 rounded-2xl bg-white/12 border border-white/18 shrink-0">
                    <ClubCrest club={opponentClub} size={46} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-white/75 uppercase tracking-wide">
                      Análise do Adversário · Rodada {roundNumber}
                    </p>
                    <h2
                      id="opponent-analysis-title"
                      className="font-display text-2xl sm:text-3xl font-extrabold leading-none mt-0.5 truncate"
                    >
                      {opponentClub.nomeCurto}
                    </h2>
                    <p className="text-xs text-white/80 mt-1 inline-flex items-center gap-1.5">
                      {isHumanOpponent ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                          <span className="truncate">
                            Técnico: {opponentClub.ownerName || 'Jogador Humano'}
                          </span>
                        </>
                      ) : (
                        <>
                          <Bot className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                          <span className="truncate">
                            Bot · {botProfile.tier} ({botProfile.nivelBots}%)
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleManualRefresh}
                    aria-label="Sincronizar escalação do adversário"
                    title="Sincronizar última escalação"
                    className="w-9 h-9 rounded-xl bg-white/12 hover:bg-white/20 border border-white/15 inline-flex items-center justify-center text-white transition-colors"
                  >
                    <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Fechar análise do adversário"
                    className="w-9 h-9 rounded-xl bg-white/12 hover:bg-white/20 border border-white/15 inline-flex items-center justify-center text-white transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Current Active Tactical Setup Strip */}
              <div
                data-testid="opponent-tactics-summary"
                className="mt-4 pt-3.5 border-t border-white/15 grid grid-cols-3 gap-2.5"
              >
                <div className="min-w-0">
                  <span className="text-[11px] text-white/65 block truncate">Formação</span>
                  <span
                    data-testid="opponent-formation"
                    className="font-display text-lg sm:text-xl font-extrabold font-tabular whitespace-nowrap block mt-0.5"
                  >
                    {activeTactics.formacao}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] text-white/65 block truncate">Estilo de Jogo</span>
                  <span
                    data-testid="opponent-style"
                    className="font-semibold text-xs sm:text-sm text-amber-200 truncate block mt-1"
                  >
                    {activeTactics.modeloJogo}
                  </span>
                </div>
                <div className="min-w-0 text-right">
                  <span className="text-[11px] text-white/65 block truncate">Postura · OVR</span>
                  <span className="font-semibold text-xs sm:text-sm font-tabular whitespace-nowrap block mt-1">
                    {activeTactics.postura} · {startersAvgOvr}
                  </span>
                </div>
              </div>
            </div>

            {/* Body: Exact Current Starting XI on 2D Pitch + Roster List */}
            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink-secondary)]">
                  <Users className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  Escalação Atual em Uso (11 Titulares)
                </span>
                <span className="font-tabular text-[11px] whitespace-nowrap">
                  {syncing ? 'Sincronizando...' : lastSyncLabel}
                </span>
              </div>

              {/* 2D Formation Pitch Visualization */}
              <div
                data-testid="opponent-pitch-board"
                className="relative w-full aspect-[4/4.6] sm:aspect-[16/13] rounded-2xl overflow-hidden border border-emerald-900/30 shadow-inner select-none"
                style={{
                  background:
                    'repeating-linear-gradient(180deg, #14532D 0%, #14532D 10%, #166534 10%, #166534 20%)',
                }}
              >
                {/* Pitch markings */}
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none opacity-35"
                  aria-hidden="true"
                >
                  <rect x="4" y="4" width="92" height="92" fill="none" stroke="white" strokeWidth="0.6" />
                  <line x1="4" y1="50" x2="96" y2="50" stroke="white" strokeWidth="0.6" />
                  <circle cx="50" cy="50" r="10" fill="none" stroke="white" strokeWidth="0.6" />
                  <rect x="25" y="4" width="50" height="14" fill="none" stroke="white" strokeWidth="0.6" />
                  <rect x="25" y="82" width="50" height="14" fill="none" stroke="white" strokeWidth="0.6" />
                </svg>

                {/* Plotted 11 Starters */}
                {starters.map((player, idx) => {
                  const slot = formationDef.slots[idx] ?? formationDef.slots[formationDef.slots.length - 1];
                  return (
                    <div
                      key={`${player.id}_${idx}`}
                      className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none"
                      style={{
                        left: `${slot.boardX}%`,
                        top: `${slot.boardY}%`,
                        width: '74px',
                      }}
                    >
                      <div
                        className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center font-tabular text-xs font-extrabold shadow-md border-2 border-white/90"
                        style={{
                          backgroundColor: opponentClub.corPrimaria,
                          color: '#FFFFFF',
                        }}
                      >
                        {player.overall}
                      </div>
                      <span className="mt-0.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-semibold leading-tight max-w-[78px] truncate text-center">
                        {getShortDisplayName(player.nome)}
                      </span>
                      <span className="text-[9px] font-bold text-emerald-100/90 leading-none mt-0.5">
                        {slot.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Crisp Starting XI Lineup List */}
              <div className="rounded-2xl border border-[var(--border-hairline)] overflow-hidden">
                <div className="px-3.5 py-2 bg-[var(--surface-subtle)] flex items-center justify-between text-[11px] font-semibold text-[var(--ink-muted)]">
                  <span>Titulares Escalados</span>
                  <span className="inline-flex items-center gap-1">
                    <Shield className="w-3 h-3" />
                    OVR
                  </span>
                </div>
                <div
                  data-testid="opponent-starters-list"
                  className="divide-y divide-[var(--border-hairline)]"
                >
                  {starters.map((player, idx) => {
                    const slot = formationDef.slots[idx] ?? formationDef.slots[formationDef.slots.length - 1];
                    return (
                      <div
                        key={`row_${player.id}_${idx}`}
                        className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs bg-[var(--surface-card)]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-9 text-center font-tabular font-bold text-[11px] text-[var(--ink-secondary)] bg-[var(--surface-subtle)] py-0.5 rounded shrink-0">
                            {slot.label}
                          </span>
                          <span className="font-semibold text-[var(--ink-primary)] truncate">
                            {player.nome}
                          </span>
                        </div>
                        <span className="font-tabular font-extrabold text-[var(--ink-primary)] shrink-0">
                          {player.overall}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
