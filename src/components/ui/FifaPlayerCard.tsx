import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Player } from '../../types/domain';
import { RARITY_STYLES, formatBRL, getPlayerRarity } from '../../design/tokens';
import { AnimatedAttributeBar, TiltContainer } from '../../motion/components';
import { ClubCrest } from './ClubCrest';
import { NationFlag } from './NationFlag';
import { useMotionSettings } from '../../motion/MotionContext';

interface FifaPlayerCardProps {
  player: Player;
  clubColors?: { cor1: string; cor2: string; sigla?: string; slug?: string };
  compact?: boolean;
  onSelect?: (player: Player) => void;
  actionLabel?: string;
  onAction?: (player: Player) => void;
}

function AvatarSilhouette({ seed, accent }: { seed: number; accent: string }) {
  const skinTones = ['#F1C27D', '#E0AC69', '#C68642', '#8D5524', '#FFDBAC'];
  const hairColors = ['#1A1A1A', '#3B2314', '#5C3A21', '#111827', '#7A5430'];
  const skin = skinTones[seed % skinTones.length];
  const hair = hairColors[(seed >> 3) % hairColors.length];
  return (
    <svg viewBox="0 0 80 80" className="w-16 h-16 drop-shadow-md" aria-hidden="true">
      <circle cx="40" cy="40" r="36" fill="rgba(255,255,255,0.08)" />
      {/* Shoulders */}
      <path d="M16 74 C18 56 27 50 40 50 C53 50 62 56 64 74 Z" fill={accent} />
      <path d="M33 50 L40 58 L47 50 Z" fill="rgba(255,255,255,0.35)" />
      {/* Neck & Head */}
      <rect x="35" y="42" width="10" height="10" rx="4" fill={skin} />
      <ellipse cx="40" cy="31" rx="13" ry="15" fill={skin} />
      {/* Hair */}
      <path d="M27 29 C27 17 34 13 40 13 C48 13 53 18 53 29 C50 22 45 20 40 20 C34 20 30 23 27 29 Z" fill={hair} />
    </svg>
  );
}

/**
 * FIFA-style Player Card with Rarity tier (Bronze/Prata/Ouro/Elite/Ícone 90+), 3D tilt,
 * animated metallic shine sweep, mini club crest, flag, 6 key attributes, and click-to-flip details.
 */
export const FifaPlayerCard: React.FC<FifaPlayerCardProps> = React.memo(
  ({ player, clubColors, compact = false, onSelect, actionLabel, onAction }) => {
    const [flipped, setFlipped] = useState(false);
    const { effectiveMode } = useMotionSettings();
    const rarity = getPlayerRarity(player.overall);
    const isIcon90 = rarity === 'lendario';
    const style = RARITY_STYLES[rarity];
    const isGk = player.posicao === 'GOL';

    const sixStats = isGk
      ? [
          { k: 'GOL', v: player.atributos.goleiro },
          { k: 'FIS', v: player.atributos.fisico },
          { k: 'PAS', v: player.atributos.passe },
          { k: 'DEF', v: player.atributos.defesa },
          { k: 'RIT', v: player.atributos.ritmo },
          { k: 'DRI', v: player.atributos.drible },
        ]
      : [
          { k: 'RIT', v: player.atributos.ritmo },
          { k: 'FIN', v: player.atributos.finalizacao },
          { k: 'PAS', v: player.atributos.passe },
          { k: 'DRI', v: player.atributos.drible },
          { k: 'DEF', v: player.atributos.defesa },
          { k: 'FIS', v: player.atributos.fisico },
        ];

    const ovrDelta =
      player.overallAnterior !== undefined ? player.overall - player.overallAnterior : 0;

    return (
      <TiltContainer className={compact ? 'w-[186px]' : 'w-full max-w-[238px]'}>
        <div className="relative" style={{ perspective: 1000 }}>
          <motion.div
            animate={{ rotateY: flipped ? 180 : 0 }}
            transition={{ duration: effectiveMode === 'off' ? 0 : 0.42, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformStyle: 'preserve-3d' }}
            className="relative"
          >
            {/* FRONT FACE */}
            <div
              data-rarity={rarity}
              style={{
                background: style.bg,
                borderColor: style.border,
                color: style.text,
                backfaceVisibility: 'hidden',
                boxShadow: isIcon90
                  ? '0 14px 32px rgba(9, 13, 28, 0.48), 0 0 0 1px rgba(246, 223, 159, 0.38) inset'
                  : undefined,
              }}
              className="relative rounded-2xl border-2 p-3.5 shadow-lg overflow-hidden select-none"
            >
              {/* Exclusive 90+ architectural inner bezel & subtle prism radiance */}
              {isIcon90 && (
                <>
                  <div
                    className="pointer-events-none absolute inset-1.5 rounded-[12px] border border-[#F6DF9F]/30"
                    aria-hidden="true"
                  />
                  <div
                    className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full opacity-35"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(248,227,163,0.65) 0%, rgba(99,132,255,0.22) 45%, transparent 72%)',
                    }}
                    aria-hidden="true"
                  />
                </>
              )}

              {/* Metallic rarity shine sweep */}
              {effectiveMode === 'full' && (
                <div
                  className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 card-shine-sweep"
                  style={{
                    background: `linear-gradient(90deg, transparent, ${style.shine}, transparent)`,
                  }}
                />
              )}

              {/* Top Row: OVR + Pos + Flag + Mini-Crest + Avatar */}
              <div className="relative z-10 flex items-start justify-between gap-2">
                <div className="flex flex-col items-center leading-none">
                  <div className="flex items-center gap-0.5">
                    <span
                      className="font-display text-4xl font-extrabold tracking-tight font-tabular"
                      style={isIcon90 ? { color: '#FFF4CC', textShadow: '0 2px 12px rgba(246,223,159,0.45)' } : undefined}
                    >
                      {player.overall}
                    </span>
                    {ovrDelta !== 0 && (
                      <span
                        className={`text-xs font-bold ${
                          ovrDelta > 0 ? 'text-emerald-300' : 'text-red-300'
                        }`}
                      >
                        {ovrDelta > 0 ? `▲${ovrDelta}` : `▼${Math.abs(ovrDelta)}`}
                      </span>
                    )}
                  </div>
                  <span
                    className="font-display text-sm font-bold tracking-wider mt-0.5"
                    style={{ color: style.accent }}
                  >
                    {player.posicao}
                  </span>
                  {isIcon90 && (
                    <span className="mt-0.5 text-[9px] font-bold tracking-[0.14em] uppercase text-[#F8E3A3]/90">
                      ÍCONE
                    </span>
                  )}
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <NationFlag nationality={player.nacionalidade} fallbackFlag={player.bandeira} size="sm" />
                    <ClubCrest
                      club={
                        clubColors?.slug
                          ? {
                              slug: clubColors.slug,
                              sigla: clubColors.sigla || 'CLB',
                              nomeCurto: player.clubeAtualNome || '',
                              corPrimaria: clubColors.cor1,
                              corSecundaria: clubColors.cor2,
                              padraoUniforme: 'solid',
                            }
                          : undefined
                      }
                      slug={clubColors?.slug ?? player.clubeOrigemSlug ?? player.clubeId ?? undefined}
                      clubId={player.clubeId ?? undefined}
                      name={player.clubeAtualNome || 'CLB'}
                      league={player.ligaOrigem}
                      cor1={clubColors?.cor1 ?? player.clubeOrigemCor ?? '#14532d'}
                      cor2={clubColors?.cor2 ?? player.clubeOrigemCorSecundaria ?? '#ffffff'}
                      size={24}
                    />
                  </div>
                </div>

                <div className="flex flex-col items-end">
                  <AvatarSilhouette
                    seed={player.avatarSeed}
                    accent={clubColors?.cor1 ?? player.clubeOrigemCor ?? '#166534'}
                  />
                  <span className="text-[10px] font-medium opacity-80 mt-0.5 truncate max-w-[105px]">
                    {player.clubeAtualNome || 'Livre'}
                  </span>
                </div>
              </div>

              {/* Player Name & Meta */}
              <div
                className={`relative z-10 mt-2 pt-2 text-center border-t ${
                  isIcon90 ? 'border-[#F6DF9F]/30' : 'border-white/20'
                }`}
              >
                <h3 className="font-display text-lg font-bold tracking-wide truncate leading-tight">
                  {player.nome}
                </h3>
                <p className="text-[11px] opacity-85 mt-0.5 font-tabular whitespace-nowrap truncate">
                  {player.idade}a · Pot {player.potencial} · {formatBRL(player.valorMercado, true)}
                </p>
              </div>

              {/* 6 Key Attributes Grid */}
              <div
                className={`relative z-10 mt-2.5 grid grid-cols-3 gap-x-2 gap-y-1 text-xs rounded-xl px-2.5 py-2 ${
                  isIcon90 ? 'bg-[#060914]/55 border border-[#F6DF9F]/20' : 'bg-black/22'
                }`}
              >
                {sixStats.map((s) => (
                  <div key={s.k} className="flex items-center justify-between">
                    <span className="opacity-75 text-[10px] font-semibold">{s.k}</span>
                    <span
                      className="font-tabular font-bold text-xs"
                      style={isIcon90 && s.v >= 88 ? { color: '#F8E3A3' } : undefined}
                    >
                      {s.v}
                    </span>
                  </div>
                ))}
              </div>

              {/* Card footer actions */}
              <div className="relative z-10 mt-2.5 flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFlipped(true);
                  }}
                  className="flex-1 min-h-[36px] rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-semibold transition-colors whitespace-nowrap"
                >
                  Atributos
                </button>
                {actionLabel && onAction ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAction(player);
                    }}
                    className="flex-1 min-h-[36px] rounded-lg bg-white text-[#111814] hover:bg-white/90 text-[11px] font-bold transition-colors whitespace-nowrap px-2"
                  >
                    {actionLabel}
                  </button>
                ) : onSelect ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(player);
                    }}
                    className="flex-1 min-h-[36px] rounded-lg bg-white/90 text-[#111814] text-[11px] font-bold transition-colors whitespace-nowrap"
                  >
                    Detalhes
                  </button>
                ) : null}
              </div>
            </div>

            {/* BACK FACE (Full Attributes & Status) */}
            <div
              style={{
                backfaceVisibility: 'hidden',
                transform: 'rotateY(180deg)',
              }}
              className="absolute inset-0 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] text-[var(--ink-primary)] p-3.5 shadow-lg flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="min-w-0">
                    <p className="font-display text-base font-bold truncate">{player.nome}</p>
                    <p className="text-[11px] text-[var(--ink-muted)] truncate">
                      Pé {player.pe} · {player.faseAtual ? `Fase ${player.faseAtual} · ` : ''}Contrato {player.fimContrato}
                    </p>
                  </div>
                  <span className="font-tabular text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    {style.label}
                  </span>
                </div>

                <div className="mt-2.5 space-y-1.5">
                  <AnimatedAttributeBar label="Ritmo" value={player.atributos.ritmo} />
                  <AnimatedAttributeBar label="Finalização" value={player.atributos.finalizacao} />
                  <AnimatedAttributeBar label="Passe" value={player.atributos.passe} />
                  <AnimatedAttributeBar label="Drible" value={player.atributos.drible} />
                  <AnimatedAttributeBar label="Defesa" value={player.atributos.defesa} />
                  <AnimatedAttributeBar label="Físico" value={player.atributos.fisico} />
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--ink-muted)] font-tabular">
                  Salário {formatBRL(player.salarioMensal, true)}/mês
                </span>
                <button
                  type="button"
                  onClick={() => setFlipped(false)}
                  className="px-3 min-h-[34px] rounded-lg bg-[var(--surface-subtle)] hover:bg-black/10 dark:hover:bg-white/10 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Virar
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      </TiltContainer>
    );
  }
);
