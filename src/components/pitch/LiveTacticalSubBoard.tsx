import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeftRight, Users } from 'lucide-react';
import { Club, FormationName, Player } from '../../types/domain';
import { FORMATIONS, FORMATION_LIST, getEffectiveOverallInSlot } from '../../engine/formations';
import { PitchJerseyToken, TacticalPitchBackground } from './TacticalPitchVisual';

interface LiveTacticalSubBoardProps {
  club: Club;
  formation: FormationName;
  onPitch: Player[];
  bench: Player[];
  subsUsed: number;
  maxSubs?: number;
  minute: number;
  disabled?: boolean;
  onChangeFormation: (formation: FormationName) => void;
  onSubstitute: (playerOutId: string, playerInId: string) => void;
  onSwapPositions: (slotA: number, slotB: number) => void;
}

function getShortLastName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : parts[0];
}

/**
 * Compact 2D Drag-and-Drop + Tap-to-Swap Formation Board for Live Matches.
 * - Drag a bench player onto a starter on the 2D pitch to substitute immediately.
 * - Drag a starter onto another starter to swap tactical positions in real time.
 * - Tap-to-select works identically on mobile touchscreens.
 */
export const LiveTacticalSubBoard: React.FC<LiveTacticalSubBoardProps> = ({
  club,
  formation,
  onPitch,
  bench,
  subsUsed,
  maxSubs = 5,
  minute,
  disabled = false,
  onChangeFormation,
  onSubstitute,
  onSwapPositions,
}) => {
  const [dragPayload, setDragPayload] = useState<{ kind: 'starter' | 'bench'; slotIdx?: number; playerId: string } | null>(null);
  const [selected, setSelected] = useState<{ kind: 'starter' | 'bench'; slotIdx?: number; playerId: string } | null>(null);

  const formDef = FORMATIONS[formation];
  const subsRemaining = Math.max(0, maxSubs - subsUsed);

  // Estimate live stamina progressively over match minute
  const estimateStamina = (p: Player, isStarter: boolean) => {
    if (!isStarter) return p.condicaoFisica;
    const drain = p.posicao === 'GOL' ? minute * 0.1 : minute * 0.34;
    return Math.max(32, Math.round(p.condicaoFisica - drain));
  };

  const handleDropOnStarter = (targetSlotIdx: number, targetPlayer: Player) => {
    if (disabled || !dragPayload) return;
    if (dragPayload.kind === 'bench') {
      if (subsRemaining > 0) {
        onSubstitute(targetPlayer.id, dragPayload.playerId);
      }
    } else if (dragPayload.kind === 'starter' && dragPayload.slotIdx !== undefined && dragPayload.slotIdx !== targetSlotIdx) {
      onSwapPositions(dragPayload.slotIdx, targetSlotIdx);
    }
    setDragPayload(null);
    setSelected(null);
  };

  const handleTapStarter = (slotIdx: number, player: Player) => {
    if (disabled) return;
    if (!selected) {
      setSelected({ kind: 'starter', slotIdx, playerId: player.id });
      return;
    }
    if (selected.playerId === player.id) {
      setSelected(null);
      return;
    }
    if (selected.kind === 'bench') {
      if (subsRemaining > 0) {
        onSubstitute(player.id, selected.playerId);
      }
      setSelected(null);
    } else if (selected.kind === 'starter' && selected.slotIdx !== undefined && selected.slotIdx !== slotIdx) {
      onSwapPositions(selected.slotIdx, slotIdx);
      setSelected(null);
    }
  };

  const handleTapBench = (player: Player) => {
    if (disabled || subsRemaining <= 0) return;
    if (selected?.playerId === player.id) {
      setSelected(null);
      return;
    }
    if (selected?.kind === 'starter') {
      onSubstitute(selected.playerId, player.id);
      setSelected(null);
      return;
    }
    setSelected({ kind: 'bench', playerId: player.id });
  };

  return (
    <div className="space-y-3">
      {/* Header: Formation selector + Substitutions counter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[var(--club-accent)] shrink-0" />
          <span className="font-display text-base font-bold leading-none">Formação 2D &amp; Substituições</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-tabular font-bold px-2 py-1 rounded-lg bg-[var(--surface-subtle)] text-[var(--ink-secondary)]">
            Subs: {subsUsed}/{maxSubs}
          </span>
          <select
            value={formation}
            disabled={disabled}
            onChange={(e) => onChangeFormation(e.target.value as FormationName)}
            aria-label="Formação ao vivo"
            className="min-h-[34px] px-2.5 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-xs font-bold"
          >
            {FORMATION_LIST.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
      </div>

      <p className="text-[11px] text-[var(--ink-muted)] leading-snug">
        {selected
          ? selected.kind === 'bench'
            ? 'Toque em um titular no campo 2D para concluir a substituição.'
            : 'Toque em outro titular para inverter posição, ou em um reserva abaixo para substituir.'
          : 'Arraste (ou toque) um reserva até o campo para substituir, ou arraste entre titulares para trocar posições.'}
      </p>

      {/* Compact 2D Formation Pitch */}
      <div className="relative w-full aspect-[16/13] sm:aspect-[16/11] max-h-[370px] rounded-2xl overflow-hidden border border-emerald-950/60 bg-[#0D3A1F] select-none shadow-[0_10px_26px_rgba(4,24,12,0.3)]">
        <TacticalPitchBackground variant="compact" />

        {formDef.slots.map((slot, idx) => {
          const player = onPitch[idx];
          if (!player) return null;
          const { effective, fit } = getEffectiveOverallInSlot(player, slot.position);
          const stam = estimateStamina(player, true);
          const isSel = selected?.playerId === player.id;
          const isDropHint =
            (dragPayload !== null && dragPayload.playerId !== player.id) ||
            (selected !== null && selected.playerId !== player.id);

          return (
            <motion.button
              key={`${slot.index}_${player.id}`}
              layout
              type="button"
              draggable={!disabled}
              onDragStart={() => setDragPayload({ kind: 'starter', slotIdx: idx, playerId: player.id })}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleDropOnStarter(idx, player);
              }}
              onDragEnd={() => setDragPayload(null)}
              onClick={() => handleTapStarter(idx, player)}
              aria-label={`${player.nome} — ${slot.label} — OVR ${effective}`}
              aria-pressed={isSel}
              style={{
                left: `${slot.boardX}%`,
                top: `${slot.boardY}%`,
              }}
              data-testid={`live-starter-slot-${idx}`}
              className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center transition-transform duration-150 focus:outline-none ${
                isSel ? 'scale-110 z-30' : 'z-10 hover:scale-105'
              }`}
            >
              <PitchJerseyToken
                club={club}
                overall={effective}
                positionLabel={slot.label}
                playerShortName={getShortLastName(player.nome)}
                isGoalkeeper={slot.position === 'GOL'}
                fit={fit}
                fitTooltip={fit === 'fora' ? 'Fora de posição' : undefined}
                isSelected={isSel}
                isDropHint={isDropHint}
                compact
                stamina={stam}
              />
            </motion.button>
          );
        })}
      </div>

      {/* Draggable / Tappable Bench Strip */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
          <span className="font-semibold">Banco de Reservas (arraste ou toque para entrar)</span>
          {selected && (
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="text-amber-600 font-bold inline-flex items-center gap-1"
            >
              <ArrowLeftRight className="w-3 h-3" /> Cancelar
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {bench.slice(0, 10).map((b) => {
            const isSel = selected?.playerId === b.id;
            const cantSub = disabled || subsRemaining <= 0;
            return (
              <button
                key={b.id}
                type="button"
                draggable={!cantSub}
                disabled={cantSub}
                onDragStart={() => setDragPayload({ kind: 'bench', playerId: b.id })}
                onDragEnd={() => setDragPayload(null)}
                onClick={() => handleTapBench(b)}
                data-testid={`live-bench-${b.id}`}
                className={`shrink-0 px-2.5 py-1.5 rounded-xl border text-left transition-all flex items-center gap-2 ${
                  isSel
                    ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] border-[var(--club-primary)] shadow-sm'
                    : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)] hover:border-emerald-700/40'
                } ${cantSub ? 'opacity-45 cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'}`}
              >
                <span className="font-display text-xs font-extrabold">{b.posicao}</span>
                <div className="leading-tight">
                  <p className="text-[11px] font-bold max-w-[82px] truncate">{getShortLastName(b.nome)}</p>
                  <p className={`text-[10px] font-tabular ${isSel ? 'text-white/80' : 'text-[var(--ink-muted)]'}`}>
                    OVR {b.overall} · {b.condicaoFisica}%
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
