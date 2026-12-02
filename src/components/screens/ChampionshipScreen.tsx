import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Globe,
  Minus,
  Shield,
} from 'lucide-react';
import { Icon3D, Icon3DName } from '../ui/Icon3D';
import { useCareer } from '../../store/CareerContext';
import { formatScheduledTimeBRT } from '../../engine/schedule';
import {
  BracketTieItem,
  computeTournamentStatsLeaders,
  getBrasileiraoTopFavorites,
  getKnockoutTieLegMatchDisplay,
  getOrBuildSeasonCups,
  getTournamentCompleteBracket,
  getTournamentTopFavorites,
} from '../../engine/continentalCups';
import { toBrtDateParts } from '../../engine/seasonCalendar';
import { ClubCrest } from '../ui/ClubCrest';
import { NationFlag } from '../ui/NationFlag';
import { LottieCelebration } from '../../motion/components';
import { ClubOverviewModal } from '../club/ClubOverviewModal';
import {
  CompetitionId,
  ContinentalTournamentState,
  TournamentParticipant,
} from '../../types/domain';

type ChampTab = 'tabela' | 'calendario' | 'estatisticas' | 'historico';

const TROPHY_IMG = '/assets/brasileirao-taca-oficial.png';

interface CompetitionVisualTheme {
  id: CompetitionId;
  switcherActiveClass: string;
  switcherSubtextActive: string;
  bannerBg: string;
  cardBg: string;
  innerCardBg: string;
  deepBg: string;
  borderSubtle: string;
  accentText: string;
  accentBgText: string;
  accentBadge: string;
  accentTabActive: string;
  progressBarBg: string;
  userRowBg: string;
  userTieBorder: string;
  qualifyBg: string;
  qualifyText: string;
  playoffBg: string;
  playoffText: string;
  pillContainerBg: string;
  pillActiveClass: string;
  controlBg: string;
  finalBadgeClass: string;
}

const COMPETITION_THEMES: Record<CompetitionId, CompetitionVisualTheme> = {
  brasileirao: {
    id: 'brasileirao',
    switcherActiveClass:
      'bg-[#0A1F44] text-white border-[#FACC15] ring-2 ring-[#FACC15]/30 shadow-md',
    switcherSubtextActive: 'text-[#FDE047]',
    bannerBg:
      'bg-gradient-to-br from-[#0D2B5B] via-[#091D3F] to-[#061229] text-white border-[#FACC15]/40',
    cardBg: 'bg-[#091A36] text-white border-[#FACC15]/25',
    innerCardBg: 'bg-[#10264C] text-white border-[#FACC15]/20',
    deepBg: 'bg-[#061226] border-[#FACC15]/15',
    borderSubtle: 'border-white/10',
    accentText: 'text-[#FACC15]',
    accentBgText: 'bg-[#FACC15] text-[#081730]',
    accentBadge: 'bg-[#FACC15]/20 text-[#FDE047] border border-[#FACC15]/40',
    accentTabActive: 'border-[#FACC15] text-[#FDE047]',
    progressBarBg: 'bg-gradient-to-r from-[#16A34A] via-[#FACC15] to-[#3B82F6]',
    userRowBg: 'bg-[#FACC15]/15',
    userTieBorder: 'border-[#FACC15] ring-1 ring-[#FACC15]/40',
    qualifyBg: 'bg-[#22C55E]/[0.10]',
    qualifyText: 'text-[#86EFAC]',
    playoffBg: 'bg-[#38BDF8]/[0.10]',
    playoffText: 'text-[#7DD3FC]',
    pillContainerBg: 'bg-[#061226] border-[#FACC15]/20',
    pillActiveClass: 'bg-[#FACC15] text-[#081730]',
    controlBg: 'bg-[#10264C] border-[#FACC15]/25 text-white',
    finalBadgeClass: 'bg-[#FACC15] text-[#081730]',
  },
  libertadores: {
    id: 'libertadores',
    switcherActiveClass:
      'bg-[#110F0A] text-white border-[#D4AF37] ring-2 ring-[#D4AF37]/35 shadow-md',
    switcherSubtextActive: 'text-[#F2D675]',
    bannerBg:
      'bg-gradient-to-br from-[#201A0B] via-[#0F0D09] to-[#070708] text-white border-[#D4AF37]/45',
    cardBg: 'bg-[#100E0A] text-white border-[#D4AF37]/35',
    innerCardBg: 'bg-[#1A160E] text-white border-[#D4AF37]/25',
    deepBg: 'bg-[#090806] border-[#D4AF37]/20',
    borderSubtle: 'border-[#D4AF37]/15',
    accentText: 'text-[#E5C158]',
    accentBgText: 'bg-[#D4AF37] text-[#0B0A07]',
    accentBadge: 'bg-[#D4AF37]/20 text-[#F3D778] border border-[#D4AF37]/45',
    accentTabActive: 'border-[#D4AF37] text-[#F3D778]',
    progressBarBg: 'bg-gradient-to-r from-[#9E7816] via-[#D4AF37] to-[#F5DC84]',
    userRowBg: 'bg-[#D4AF37]/18',
    userTieBorder: 'border-[#E5C158] ring-1 ring-[#D4AF37]/45',
    qualifyBg: 'bg-[#D4AF37]/[0.09]',
    qualifyText: 'text-[#F3D778]',
    playoffBg: 'bg-sky-500/[0.10]',
    playoffText: 'text-sky-300',
    pillContainerBg: 'bg-[#080705] border-[#D4AF37]/25',
    pillActiveClass: 'bg-[#D4AF37] text-[#0B0A07]',
    controlBg: 'bg-[#1B170F] border-[#D4AF37]/30 text-white',
    finalBadgeClass: 'bg-[#D4AF37] text-[#0B0A07]',
  },
  sul_americana: {
    id: 'sul_americana',
    switcherActiveClass:
      'bg-[#0A1836] text-white border-[#3B82F6] ring-2 ring-[#3B82F6]/35 shadow-md',
    switcherSubtextActive: 'text-[#93C5FD]',
    bannerBg:
      'bg-gradient-to-br from-[#123069] via-[#0B1C40] to-[#061026] text-white border-[#60A5FA]/45',
    cardBg: 'bg-[#0A1732] text-white border-[#3B82F6]/35',
    innerCardBg: 'bg-[#11244B] text-white border-[#60A5FA]/25',
    deepBg: 'bg-[#060F24] border-[#3B82F6]/20',
    borderSubtle: 'border-[#60A5FA]/15',
    accentText: 'text-[#93C5FD]',
    accentBgText: 'bg-[#3B82F6] text-white',
    accentBadge: 'bg-[#3B82F6]/25 text-[#DBEAFE] border border-[#60A5FA]/45',
    accentTabActive: 'border-[#60A5FA] text-[#DBEAFE]',
    progressBarBg: 'bg-gradient-to-r from-[#2563EB] via-[#60A5FA] to-[#E2E8F0]',
    userRowBg: 'bg-[#3B82F6]/22',
    userTieBorder: 'border-[#93C5FD] ring-1 ring-[#3B82F6]/50',
    qualifyBg: 'bg-[#3B82F6]/[0.12]',
    qualifyText: 'text-[#93C5FD]',
    playoffBg: 'bg-slate-200/[0.08]',
    playoffText: 'text-slate-200',
    pillContainerBg: 'bg-[#060F24] border-[#3B82F6]/25',
    pillActiveClass: 'bg-[#3B82F6] text-white',
    controlBg: 'bg-[#122650] border-[#60A5FA]/30 text-white',
    finalBadgeClass: 'bg-[#CBD5E1] text-[#061026]',
  },
  copa_do_brasil: {
    id: 'copa_do_brasil',
    switcherActiveClass:
      'bg-[#072416] text-white border-[#22C55E] ring-2 ring-[#22C55E]/35 shadow-md',
    switcherSubtextActive: 'text-[#FDE047]',
    bannerBg:
      'bg-gradient-to-br from-[#0D4226] via-[#082918] to-[#05180E] text-white border-[#22C55E]/45',
    cardBg: 'bg-[#071E13] text-white border-[#22C55E]/35',
    innerCardBg: 'bg-[#0E3120] text-white border-[#22C55E]/25',
    deepBg: 'bg-[#04140C] border-[#22C55E]/20',
    borderSubtle: 'border-[#22C55E]/15',
    accentText: 'text-[#FACC15]',
    accentBgText: 'bg-[#FACC15] text-[#051A0F]',
    accentBadge: 'bg-[#16A34A]/25 text-[#86EFAC] border border-[#22C55E]/45',
    accentTabActive: 'border-[#FACC15] text-[#FDE047]',
    progressBarBg: 'bg-gradient-to-r from-[#16A34A] via-[#22C55E] to-[#FACC15]',
    userRowBg: 'bg-[#22C55E]/20',
    userTieBorder: 'border-[#FACC15] ring-1 ring-[#FACC15]/45',
    qualifyBg: 'bg-[#22C55E]/[0.12]',
    qualifyText: 'text-[#86EFAC]',
    playoffBg: 'bg-[#FACC15]/[0.10]',
    playoffText: 'text-[#FDE047]',
    pillContainerBg: 'bg-[#04140C] border-[#22C55E]/25',
    pillActiveClass: 'bg-[#FACC15] text-[#051A0F]',
    controlBg: 'bg-[#0F3623] border-[#22C55E]/30 text-white',
    finalBadgeClass: 'bg-[#FACC15] text-[#051A0F]',
  },
};

const COMPETITION_SWITCHER: ReadonlyArray<{
  id: CompetitionId;
  nome: string;
  sublabel: string;
  logoUrl: string;
}> = [
  {
    id: 'brasileirao',
    nome: 'Brasileirão Série A',
    sublabel: '20 Clubes · 38 Rodadas',
    logoUrl: '/assets/brasileirao-2026-logo.png',
  },
  {
    id: 'libertadores',
    nome: 'CONMEBOL Libertadores',
    sublabel: 'Pré + 8 Grupos + Mata-Mata',
    logoUrl: '/assets/libertadores-logo.png',
  },
  {
    id: 'copa_do_brasil',
    nome: 'Copa do Brasil',
    sublabel: '3ª Fase (Pré-Oitavas) até Final',
    logoUrl: '/assets/copa-do-brasil-logo.png',
  },
  {
    id: 'sul_americana',
    nome: 'Copa Sul-Americana',
    sublabel: '8 Grupos + Playoffs + Mata-Mata',
    logoUrl: '/assets/sul-americana-logo.png',
  },
];

const ParticipantBadge: React.FC<{
  participant?: TournamentParticipant;
  clubs: ReturnType<typeof useCareer>['state']['clubs'];
  size?: number;
}> = ({ participant, clubs, size = 22 }) => {
  if (!participant) return null;
  const serieAClub = clubs.find((c) => c.id === participant.id);
  if (serieAClub) {
    return <ClubCrest club={serieAClub} size={size} />;
  }
  return (
    <ClubCrest
      slug={participant.slug}
      name={participant.nomeCurto}
      cor1={participant.corPrimaria}
      cor2={participant.corSecundaria}
      size={size}
    />
  );
};

export const ChampionshipScreen: React.FC = () => {
  const { state, userClub, standings, setActiveTab, startNextSeason, simulateRoundInstantly } = useCareer();
  const [activeComp, setActiveComp] = useState<CompetitionId>('brasileirao');
  const [tab, setTab] = useState<ChampTab>('tabela');
  const [selectedRound, setSelectedRound] = useState<number>(Math.max(1, Math.min(38, state.rodadaAtual || 1)));
  const [inspectedClubId, setInspectedClubId] = useState<string | null>(null);

  const inspectedClub = useMemo(
    () => (inspectedClubId ? state.clubs.find((c) => c.id === inspectedClubId) ?? null : null),
    [inspectedClubId, state.clubs]
  );

  const roundFixtures = useMemo(
    () => state.fixtures.filter((f) => f.rodada === selectedRound),
    [state.fixtures, selectedRound]
  );

  const topScorers = useMemo(
    () =>
      [...state.players]
        .filter((p) => p.stats.gols > 0)
        .sort((a, b) => b.stats.gols - a.stats.gols || b.overall - a.overall)
        .slice(0, 15),
    [state.players]
  );

  const topAssists = useMemo(
    () =>
      [...state.players]
        .filter((p) => p.stats.assistencias > 0)
        .sort((a, b) => b.stats.assistencias - a.stats.assistencias)
        .slice(0, 15),
    [state.players]
  );

  const topCards = useMemo(
    () =>
      [...state.players]
        .filter((p) => p.stats.amarelos > 0 || p.stats.vermelhos > 0)
        .sort((a, b) => b.stats.vermelhos * 3 + b.stats.amarelos - (a.stats.vermelhos * 3 + a.stats.amarelos))
        .slice(0, 15),
    [state.players]
  );

  const seasonFinished = state.rodadaAtual >= 38;
  const championRow = standings[0];
  const championClub = state.clubs.find((c) => c.id === championRow?.clubId);

  const brasileiraoFavorites = useMemo(
    () =>
      getBrasileiraoTopFavorites({
        clubs: state.clubs,
        players: state.players,
        standings,
        rodadaAtual: state.rodadaAtual,
        limit: 2,
      }),
    [state.clubs, state.players, standings, state.rodadaAtual]
  );

  const liveCups = useMemo(
    () =>
      getOrBuildSeasonCups({
        temporadaAtual: state.temporadaAtual,
        rodadaAtual: state.rodadaAtual,
        clubs: state.clubs,
        players: state.players,
        prevSeasonStandings: state.seasonHistory[0]?.tabelaFinal ?? [],
        activeCups: state.activeCups,
      }),
    [
      state.temporadaAtual,
      state.rodadaAtual,
      state.clubs,
      state.players,
      state.seasonHistory,
      state.activeCups,
    ]
  );

  const selectedTourney: ContinentalTournamentState | null = useMemo(() => {
    if (activeComp === 'libertadores') return liveCups.libertadores;
    if (activeComp === 'sul_americana') return liveCups.sulAmericana;
    if (activeComp === 'copa_do_brasil') return liveCups.copaDoBrasil;
    return null;
  }, [activeComp, liveCups]);

  const activeCompMeta = COMPETITION_SWITCHER.find((c) => c.id === activeComp) ?? COMPETITION_SWITCHER[0];

  const handleSelectComp = (compId: CompetitionId) => {
    setActiveComp(compId);
  };

  return (
    <div className="space-y-5">
      {/* Competition Switcher Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {COMPETITION_SWITCHER.map((comp) => {
          const isSelected = activeComp === comp.id;
          const compTheme = COMPETITION_THEMES[comp.id];
          const liveCup =
            comp.id === 'libertadores'
              ? liveCups.libertadores
              : comp.id === 'sul_americana'
                ? liveCups.sulAmericana
                : comp.id === 'copa_do_brasil'
                  ? liveCups.copaDoBrasil
                  : null;

          const statusTag =
            comp.id === 'brasileirao'
              ? `Rodada ${state.rodadaAtual}/38`
              : liveCup
                ? liveCup.faseAtualLabel
                : comp.sublabel;

          return (
            <button
              key={comp.id}
              type="button"
              onClick={() => handleSelectComp(comp.id)}
              className={`rounded-2xl p-3 border text-left flex items-center gap-3 transition-all cursor-pointer ${
                isSelected
                  ? compTheme.switcherActiveClass
                  : 'bg-[var(--surface-card)]/75 border-[var(--border-hairline)] hover:bg-[var(--surface-card)]'
              }`}
            >
              <div className="w-11 h-12 rounded-xl bg-white border border-black/10 p-1.5 flex items-center justify-center shrink-0 shadow-2xs">
                <img src={comp.logoUrl} alt={comp.nome} className="w-full h-full object-contain block" />
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className={`font-display text-sm font-extrabold leading-tight truncate ${
                    isSelected ? 'text-white' : 'text-[var(--ink-primary)]'
                  }`}
                >
                  {comp.nome}
                </p>
                <p
                  className={`text-[11px] font-semibold truncate mt-0.5 ${
                    isSelected ? compTheme.switcherSubtextActive : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {statusTag}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Competition Header (shown for Brasileirão; continental/cup tournaments render their own themed banner) */}
      {activeComp === 'brasileirao' && (
        <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="p-1.5 rounded-xl bg-white border border-black/10 shadow-xs shrink-0">
              <img
                src={activeCompMeta.logoUrl}
                alt={`Logo oficial ${activeCompMeta.nome}`}
                className="w-12 h-14 object-contain block"
              />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-3xl font-extrabold leading-none">
                Brasileirão {state.temporadaAtual}
              </h1>
              <p className="text-xs font-semibold text-[var(--ink-muted)] mt-1">
                Série A · Rodada {state.rodadaAtual} de 38
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {seasonFinished && championClub ? (
              <div className="flex flex-col items-start lg:items-end">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                  Campeão Oficial
                </span>
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3 h-[52px] flex items-center gap-2.5">
                  <ClubCrest club={championClub} size={24} />
                  <span className="text-xs sm:text-sm font-extrabold text-[var(--ink-primary)]">
                    {championClub.nomeCurto}
                  </span>
                  <Icon3D name="trophy" size={18} />
                </div>
              </div>
            ) : brasileiraoFavorites.length > 0 ? (
              <div className="flex flex-col items-start lg:items-end w-full sm:w-auto">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                  Favoritos ao Título (Elenco &amp; Momento)
                </span>
                <div className="grid grid-cols-2 gap-2 w-full sm:w-[448px]">
                  {brasileiraoFavorites.map((fav, favIdx) => (
                    <div
                      key={fav.participant.id}
                      data-testid="competition-favorite-card"
                      className="w-full h-[52px] rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-2.5 flex items-center gap-2 min-w-0"
                    >
                      <span className="text-[10px] font-tabular font-extrabold px-1.5 py-0.5 rounded bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                        {favIdx + 1}º
                      </span>
                      <ParticipantBadge participant={fav.participant} clubs={state.clubs} size={22} />
                      <div className="min-w-0 flex-1 leading-tight">
                        <p className="text-xs font-extrabold text-[var(--ink-primary)] truncate">
                          {fav.participant.nomeCurto}
                        </p>
                        <p className="text-[10px] font-tabular font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                          {fav.reasonLabel}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-start lg:items-end">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                  Favoritos ao Título
                </span>
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ink-muted)]">
                  Calculados após a 1ª rodada
                </div>
              </div>
            )}

            {seasonFinished && (
              <button
                type="button"
                onClick={startNextSeason}
                className="min-h-[44px] px-5 rounded-xl bg-amber-400 text-[#111814] text-xs font-extrabold whitespace-nowrap shadow-md cursor-pointer"
              >
                Iniciar Temporada {state.temporadaAtual + 1}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ==================== BRASILEIRÃO VIEW ==================== */}
      {activeComp === 'brasileirao' && (
        <>
          {/* End-of-Season Trophy Ceremony Banner when Round 38 finishes */}
          {seasonFinished && championClub && (
            <motion.section
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="relative rounded-2xl overflow-hidden border-2 border-amber-400 bg-[#0D2317] text-white p-6 grid md:grid-cols-12 gap-6 items-center"
            >
              <div className="md:col-span-4 relative flex items-center justify-center">
                <img
                  src={TROPHY_IMG}
                  alt="Taça Oficial de Campeão do Brasileirão"
                  referrerPolicy="no-referrer"
                  className="w-44 h-44 rounded-2xl object-contain bg-white/95 p-3 border border-amber-300/40 shadow-2xl"
                />
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <LottieCelebration kind="trophy" className="w-56 h-56" />
                </div>
              </div>
              <div className="md:col-span-8 space-y-3">
                <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
                  Cerimônia de Encerramento · Temporada {state.temporadaAtual}
                </p>
                <div className="flex items-center gap-3">
                  <ClubCrest club={championClub} size={56} />
                  <div>
                    <h2 className="font-display text-4xl font-extrabold leading-none">
                      {championClub.nomeCurto} Campeão!
                    </h2>
                    <p className="text-sm text-white/80 mt-1 font-tabular">
                      {championRow.pontos} pontos · {championRow.vitorias} vitórias · Saldo{' '}
                      {championRow.saldoGols > 0 ? `+${championRow.saldoGols}` : championRow.saldoGols}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-white/75">
                  Artilheiro: <strong>{topScorers[0]?.nome ?? '—'}</strong> ({topScorers[0]?.stats.gols ?? 0} gols) ·
                  Rebaixados (Z4): {standings.slice(-4).map((r) => r.clubName).join(', ')}.
                </p>
                <button
                  type="button"
                  onClick={startNextSeason}
                  className="min-h-[46px] px-6 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#111814] font-extrabold text-sm"
                >
                  Avançar para Temporada {state.temporadaAtual + 1} (Libertadores + Copa do Brasil + Sul-Americana)
                </button>
              </div>
            </motion.section>
          )}

          {/* Sub Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: 'tabela', label: 'Classificação CBF', icon: 'trophy' as Icon3DName },
                { id: 'calendario', label: 'Calendário & Resultados', icon: 'calendar' as Icon3DName },
                { id: 'estatisticas', label: 'Artilharia & Cartões', icon: 'trend_up' as Icon3DName },
                { id: 'historico', label: 'Hall da Fama & Recordes', icon: 'award' as Icon3DName },
              ] as const
            ).map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[var(--club-primary)] text-[var(--club-contrast)]'
                      : 'bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                  }`}
                >
                  <Icon3D name={t.icon} size={17} active={active} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* ==================== 1. TABELA CBF ==================== */}
          {tab === 'tabela' && (
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[var(--surface-subtle)]/60 text-[var(--ink-muted)] border-b border-[var(--border-hairline)]">
                      <th className="py-2.5 sm:py-3 px-2 sm:px-3 text-left font-semibold">#</th>
                      <th className="py-2.5 sm:py-3 px-1.5 sm:px-2 text-left font-semibold">Clube</th>
                      <th className="py-2.5 sm:py-3 px-1.5 sm:px-2 text-right font-semibold">P</th>
                      <th className="py-2.5 sm:py-3 px-1.5 sm:px-2 text-right font-semibold">J</th>
                      <th className="py-2.5 sm:py-3 px-1.5 sm:px-2 text-right font-semibold">V</th>
                      <th className="py-2.5 sm:py-3 px-1.5 sm:px-2 text-right font-semibold">E</th>
                      <th className="py-2.5 sm:py-3 px-1.5 sm:px-2 text-right font-semibold">D</th>
                      <th className="py-2.5 sm:py-3 px-2 text-right font-semibold hidden sm:table-cell">GP</th>
                      <th className="py-2.5 sm:py-3 px-2 text-right font-semibold hidden sm:table-cell">GC</th>
                      <th className="py-2.5 sm:py-3 px-2 text-right font-semibold">SG</th>
                      <th className="py-2.5 sm:py-3 px-2 text-right font-semibold hidden md:table-cell">%</th>
                      <th className="py-2.5 sm:py-3 px-3 text-right font-semibold hidden sm:table-cell">Últimos 5</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {standings.map((row, idx) => {
                      const pos = idx + 1;
                      const club = state.clubs.find((c) => c.id === row.clubId);
                      const isMine = userClub?.id === row.clubId;
                      const prevPos = row.posicaoAnterior ?? pos;
                      const move = prevPos - pos;

                      const zoneColor =
                        pos <= 4
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : pos <= 6
                            ? 'text-teal-600 dark:text-teal-400'
                            : pos <= 12
                              ? 'text-sky-600 dark:text-sky-400'
                              : pos >= 17
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-[var(--ink-secondary)]';

                      return (
                        <motion.tr
                          key={row.clubId}
                          layout
                          className={`${
                            isMine ? 'bg-[var(--surface-subtle)] font-bold' : 'hover:bg-[var(--surface-subtle)]/40'
                          }`}
                        >
                          <td className={`py-2.5 px-2 sm:px-3 font-tabular font-extrabold ${zoneColor}`}>
                            <div className="flex items-center gap-0.5 sm:gap-1">
                              <span>{pos}</span>
                              {move > 0 ? (
                                <ChevronUp className="w-3 h-3 text-emerald-600" />
                              ) : move < 0 ? (
                                <ChevronDown className="w-3 h-3 text-red-500" />
                              ) : (
                                <Minus className="w-2.5 h-2.5 opacity-30 hidden sm:inline" />
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2">
                            <button
                              type="button"
                              onClick={() => setInspectedClubId(row.clubId)}
                              aria-label={`Ver galeria de troféus, overall e colocações de ${row.clubName}`}
                              className="group flex items-center gap-1.5 sm:gap-2 min-w-0 text-left hover:text-[var(--club-accent)] transition-colors cursor-pointer"
                            >
                              {club && <ClubCrest club={club} size={20} />}
                              <span className="truncate max-w-[105px] sm:max-w-none group-hover:underline">
                                {row.clubName}
                              </span>
                              {club?.ownerName && (
                                <span className="text-[10px] text-[var(--ink-muted)] hidden md:inline">
                                  · {club.ownerName}
                                </span>
                              )}
                            </button>
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2 text-right font-tabular font-extrabold text-sm">
                            {row.pontos}
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2 text-right font-tabular text-[var(--ink-secondary)]">
                            {row.jogos}
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2 text-right font-tabular text-[var(--ink-secondary)]">
                            {row.vitorias}
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2 text-right font-tabular text-[var(--ink-secondary)]">
                            {row.empates}
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2 text-right font-tabular text-[var(--ink-secondary)]">
                            {row.derrotas}
                          </td>
                          <td className="py-2.5 px-2 text-right font-tabular text-[var(--ink-secondary)] hidden sm:table-cell">
                            {row.golsPro}
                          </td>
                          <td className="py-2.5 px-2 text-right font-tabular text-[var(--ink-secondary)] hidden sm:table-cell">
                            {row.golsContra}
                          </td>
                          <td className="py-2.5 px-2 text-right font-tabular font-semibold">
                            {row.saldoGols > 0 ? `+${row.saldoGols}` : row.saldoGols}
                          </td>
                          <td className="py-2.5 px-2 text-right font-tabular text-[var(--ink-muted)] hidden md:table-cell">
                            {row.aproveitamento}%
                          </td>
                          <td className="py-2.5 px-3 text-right hidden sm:table-cell">
                            <span className="font-tabular text-[11px] tracking-widest">
                              {row.forma.length > 0 ? row.forma.join(' ') : '—'}
                            </span>
                          </td>
                        </motion.tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-4 py-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[var(--ink-muted)]">
                <div className="flex flex-wrap gap-4">
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">1º–4º: G4 Libertadores</span>
                  <span className="text-teal-600 dark:text-teal-400 font-semibold">5º–6º: Pré-Libertadores</span>
                  <span className="text-sky-600 dark:text-sky-400 font-semibold">7º–12º: Sul-Americana</span>
                  <span className="text-red-600 dark:text-red-400 font-semibold">17º–20º: Z4 Rebaixamento</span>
                </div>
                <span className="font-semibold text-[var(--ink-secondary)]">
                  Clique em qualquer clube para ver Galeria de Troféus, OVER Atual e Colocações
                </span>
              </div>
            </div>
          )}

          {/* ==================== 2. CALENDÁRIO 38 RODADAS ==================== */}
          {tab === 'calendario' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Icon3D name="calendar" size={18} />
                  <label className="text-xs font-bold">
                    Rodada:
                    <select
                      value={selectedRound}
                      onChange={(e) => setSelectedRound(Number(e.target.value))}
                      className="ml-2 min-h-[40px] px-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] font-tabular"
                    >
                      {Array.from({ length: 38 }).map((_, idx) => (
                        <option key={idx + 1} value={idx + 1}>
                          Rodada {idx + 1} de 38
                        </option>
                      ))}
                    </select>
                  </label>
                  {roundFixtures[0] && (
                    <span className="text-[11px] font-semibold text-[var(--ink-secondary)] font-tabular">
                      Horário fixo: {formatScheduledTimeBRT(roundFixtures[0].scheduledAt).fullLabel} (BRT)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveTab('calendar')}
                    className="min-h-[38px] px-3 rounded-lg bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Icon3D name="calendar" size={16} />
                    <span>Calendário Completo CBF</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedRound <= 1}
                    onClick={() => setSelectedRound((r) => Math.max(1, r - 1))}
                    className="min-h-[38px] px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] text-xs font-semibold disabled:opacity-40"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    disabled={selectedRound >= 38}
                    onClick={() => setSelectedRound((r) => Math.min(38, r + 1))}
                    className="min-h-[38px] px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] text-xs font-semibold disabled:opacity-40"
                  >
                    →
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                {roundFixtures.map((f) => {
                  const home = state.clubs.find((c) => c.id === f.homeClubId);
                  const away = state.clubs.find((c) => c.id === f.awayClubId);
                  if (!home || !away) return null;
                  const isUserGame = home.id === userClub?.id || away.id === userClub?.id;
                  return (
                    <div
                      key={f.id}
                      className={`rounded-2xl bg-[var(--surface-card)] border p-4 flex items-center justify-between gap-2 ${
                        isUserGame
                          ? 'border-[var(--club-accent)] ring-1 ring-[var(--club-accent)]/30'
                          : 'border-[var(--border-hairline)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <ClubCrest club={home} size={28} />
                        <span className="text-xs font-bold truncate">{home.nomeCurto}</span>
                      </div>

                      <div className="px-3 py-1.5 rounded-xl bg-[var(--surface-subtle)] font-tabular text-sm font-extrabold shrink-0">
                        {f.result ? `${f.result.homeGoals} × ${f.result.awayGoals}` : 'vs'}
                      </div>

                      <div className="flex items-center justify-end gap-2 flex-1 min-w-0">
                        <span className="text-xs font-bold truncate text-right">{away.nomeCurto}</span>
                        <ClubCrest club={away} size={28} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ==================== 3. ARTILHARIA, ASSISTÊNCIAS & CARTÕES ==================== */}
          {tab === 'estatisticas' && (
            <div className="grid lg:grid-cols-3 gap-4">
              {[
                { titulo: 'Artilharia (Gols)', list: topScorers, metric: (p: typeof state.players[0]) => p.stats.gols },
                {
                  titulo: 'Líderes em Assistências',
                  list: topAssists,
                  metric: (p: typeof state.players[0]) => p.stats.assistencias,
                },
                {
                  titulo: 'Cartões (Amarelos / Vermelhos)',
                  list: topCards,
                  metric: (p: typeof state.players[0]) => `${p.stats.amarelos}A / ${p.stats.vermelhos}V`,
                },
              ].map((col) => (
                <div
                  key={col.titulo}
                  className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4"
                >
                  <h2 className="font-display text-xl font-bold pb-2.5 border-b border-[var(--border-hairline)]">
                    {col.titulo}
                  </h2>
                  {col.list.length === 0 ? (
                    <p className="text-xs text-[var(--ink-muted)] py-8 text-center">
                      Dispute rodadas para gerar estatísticas individuais.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--border-hairline)]">
                      {col.list.slice(0, 10).map((p, idx) => (
                        <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-tabular font-bold text-[var(--ink-muted)] w-5">{idx + 1}.</span>
                            <div className="min-w-0">
                              <p className="font-semibold truncate">{p.nome}</p>
                              <p className="text-[11px] text-[var(--ink-muted)] truncate">{p.clubeAtualNome}</p>
                            </div>
                          </div>
                          <span className="font-tabular font-extrabold text-sm">{col.metric(p)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* ==================== 4. HISTÓRICO & HALL DA FAMA ==================== */}
          {tab === 'historico' && (
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <Icon3D name="award" size={24} />
                <h2 className="font-display text-2xl font-bold">Hall da Fama &amp; Temporadas Encerradas</h2>
              </div>

              {state.seasonHistory.length === 0 ? (
                <div className="py-10 text-center space-y-2 text-sm text-[var(--ink-muted)]">
                  <div className="flex justify-center opacity-75">
                    <Icon3D name="trophy" size={38} />
                  </div>
                  <p>
                    Complete as 38 rodadas da temporada {state.temporadaAtual} para eternizar o campeão e artilheiro no
                    Hall da Fama.
                  </p>
                </div>
              ) : (
                <div className="grid md:grid-cols-2 gap-4">
                  {state.seasonHistory.map((h) => (
                    <div
                      key={h.temporada}
                      className="p-4 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] space-y-1.5 text-xs"
                    >
                      <p className="font-display text-2xl font-extrabold text-amber-600 dark:text-amber-400">
                        Temporada {h.temporada} · {h.campeaoNome}
                      </p>
                      <p className="text-[var(--ink-secondary)]">
                        Vice-campeão: <strong>{h.viceNome}</strong>
                      </p>
                      {h.campeaoLibertadoresNome && (
                        <p className="text-[var(--ink-secondary)]">
                          CONMEBOL Libertadores: <strong>{h.campeaoLibertadoresNome}</strong>
                        </p>
                      )}
                      {h.campeaoCopaDoBrasilNome && (
                        <p className="text-[var(--ink-secondary)]">
                          Copa do Brasil: <strong>{h.campeaoCopaDoBrasilNome}</strong>
                        </p>
                      )}
                      {h.campeaoSulAmericanaNome && (
                        <p className="text-[var(--ink-secondary)]">
                          Copa Sul-Americana: <strong>{h.campeaoSulAmericanaNome}</strong>
                        </p>
                      )}
                      <p className="text-[var(--ink-secondary)]">
                        Artilheiro: <strong>{h.artilheiroNome}</strong> ({h.artilheiroClube}, {h.artilheiroGols} gols)
                      </p>
                      <p className="text-[var(--ink-muted)]">Rebaixados: {h.rebaixados.join(', ')}</p>
                      <p className="text-[var(--ink-muted)]">Promovidos Série B: {h.promovidos.join(', ')}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ==================== CONTINENTAL & COPA DO BRASIL VIEWS (SOFASCORE LAYOUT) ==================== */}
      {activeComp !== 'brasileirao' && selectedTourney && (
        <SofaScoreTournamentView
          key={selectedTourney.competitionId}
          tourney={selectedTourney}
          libertadoresSource={liveCups.libertadores}
          clubs={state.clubs}
          players={state.players}
          standings={standings}
          fixtures={state.fixtures}
          rodadaAtual={state.rodadaAtual}
          seasonFinished={seasonFinished}
          clockNowMs={state.clockNowMs}
          horarioSlot1={state.config.horarioRodada1}
          horarioSlot2={state.config.horarioRodada2}
          userClubId={userClub?.id ?? null}
          userClubName={userClub?.nomeCurto ?? null}
          onSimulateNextRound={simulateRoundInstantly}
          onStartNextSeason={startNextSeason}
          onInspectClub={(cid) => {
            if (state.clubs.some((c) => c.id === cid)) {
              setInspectedClubId(cid);
            }
          }}
        />
      )}

      <ClubOverviewModal
        open={inspectedClub !== null}
        onClose={() => setInspectedClubId(null)}
        club={inspectedClub}
        allClubs={state.clubs}
        allPlayers={state.players}
        standings={standings}
        temporadaAtual={state.temporadaAtual}
        rodadaAtual={state.rodadaAtual}
        activeCups={liveCups}
      />
    </div>
  );
};

/* ============================================================================
 * SOFASCORE-STYLE TOURNAMENT DASHBOARD
 * Visually separates: Pré-Qualificação · Fase de Grupos · Oitavas · Quartas · Semifinais · Final
 * ========================================================================== */
type TournamentPhaseFilter =
  | 'all_phases'
  | 'pre_qualificacao'
  | 'fase_grupos'
  | 'oitavas'
  | 'quartas'
  | 'semifinal'
  | 'final'
  | 'estatisticas';

type MatchesSubFilter = 'by_date' | 'by_round';

interface NormalizedCupMatchRow {
  id: string;
  phaseKey: Exclude<TournamentPhaseFilter, 'all_phases' | 'estatisticas'>;
  phaseLabel: string;
  subLabel: string;
  groupName?: string;
  roundNumber: number;
  scheduledAtMs: number;
  dateShortBRT: string;
  dateFullBRT: string;
  timeBRT: string;
  homeClubId: string;
  awayClubId: string;
  homeGoals?: number;
  awayGoals?: number;
  penaltisHome?: number;
  penaltisAway?: number;
  isFinished: boolean;
  isProjected: boolean;
}

const SofaScoreTournamentView: React.FC<{
  tourney: ContinentalTournamentState;
  libertadoresSource: ContinentalTournamentState;
  clubs: ReturnType<typeof useCareer>['state']['clubs'];
  players: ReturnType<typeof useCareer>['state']['players'];
  standings: ReturnType<typeof useCareer>['standings'];
  fixtures: ReturnType<typeof useCareer>['state']['fixtures'];
  rodadaAtual: number;
  seasonFinished: boolean;
  clockNowMs: number;
  horarioSlot1: string;
  horarioSlot2: string;
  userClubId: string | null;
  userClubName: string | null;
  onSimulateNextRound: () => void;
  onStartNextSeason: () => void;
  onInspectClub: (clubId: string) => void;
}> = ({
  tourney,
  libertadoresSource,
  clubs,
  players,
  standings,
  fixtures,
  rodadaAtual,
  seasonFinished,
  clockNowMs,
  horarioSlot1,
  horarioSlot2,
  userClubId,
  userClubName,
  onSimulateNextRound,
  onStartNextSeason,
  onInspectClub,
}) => {
  const theme = COMPETITION_THEMES[tourney.competitionId];
  const hasGroups = Boolean(tourney.groups && tourney.groups.length > 0);
  const [activePhase, setActivePhase] = useState<TournamentPhaseFilter>('all_phases');
  const [rightPanelTab, setRightPanelTab] = useState<'knockout' | 'standings' | 'stats'>('knockout');
  const [matchesFilter, setMatchesFilter] = useState<MatchesSubFilter>('by_date');

  const bracket = useMemo(
    () => getTournamentCompleteBracket(tourney, libertadoresSource),
    [tourney, libertadoresSource]
  );

  const participantMap = bracket.participantsMap;

  const statsLeaders = useMemo(
    () => computeTournamentStatsLeaders(tourney, players),
    [tourney, players]
  );

  // Ordered phases for this specific tournament
  const orderedPhases: ReadonlyArray<{
    id: Exclude<TournamentPhaseFilter, 'all_phases' | 'estatisticas'>;
    shortTitle: string;
    fullTitle: string;
    subtitle: string;
    countLabel: string;
  }> = useMemo(() => {
    if (tourney.competitionId === 'libertadores') {
      return [
        {
          id: 'pre_qualificacao',
          shortTitle: 'Pré-Qualificação',
          fullTitle: 'Pré-Qualificação · Pré-Libertadores',
          subtitle: 'Fase Preliminar (Semanas 1 e 2 · Ida e Volta)',
          countLabel: '4 confrontos',
        },
        {
          id: 'fase_grupos',
          shortTitle: 'Fase de Grupos',
          fullTitle: 'Fase de Grupos · Grupos A a H',
          subtitle: '32 Clubes · 6 Rodadas (Semanas 4, 7, 10, 13, 16 e 19)',
          countLabel: '8 grupos',
        },
        {
          id: 'oitavas',
          shortTitle: 'Oitavas de Final',
          fullTitle: 'Oitavas de Final',
          subtitle: '1º × 2º dos Grupos (Semanas 22 e 24 · Ida e Volta)',
          countLabel: '8 confrontos',
        },
        {
          id: 'quartas',
          shortTitle: 'Quartas de Final',
          fullTitle: 'Quartas de Final',
          subtitle: '8 Classificados (Semanas 27 e 29 · Ida e Volta)',
          countLabel: '4 confrontos',
        },
        {
          id: 'semifinal',
          shortTitle: 'Semifinais',
          fullTitle: 'Semifinais',
          subtitle: '4 Semifinalistas (Semanas 32 e 34 · Ida e Volta)',
          countLabel: '2 confrontos',
        },
        {
          id: 'final',
          shortTitle: 'Final',
          fullTitle: 'Grande Final Única',
          subtitle: 'Decisão Continental (Semana 37 · Jogo Único)',
          countLabel: 'Final Única',
        },
      ];
    }

    if (tourney.competitionId === 'sul_americana') {
      return [
        {
          id: 'fase_grupos',
          shortTitle: 'Fase de Grupos',
          fullTitle: 'Fase de Grupos · Grupos A a H',
          subtitle: '32 Clubes · 6 Rodadas (1º avança às Oitavas · 2º vai aos Playoffs)',
          countLabel: '8 grupos',
        },
        {
          id: 'pre_qualificacao',
          shortTitle: 'Playoffs (Pré)',
          fullTitle: 'Pré-Qualificação · Playoffs das Oitavas (2º Sula × 3º Lib)',
          subtitle: 'Repescagem Continental (Semanas 20 e 21 · Ida e Volta)',
          countLabel: '8 confrontos',
        },
        {
          id: 'oitavas',
          shortTitle: 'Oitavas de Final',
          fullTitle: 'Oitavas de Final',
          subtitle: '1º dos Grupos × Vencedores dos Playoffs (Semanas 22 e 24)',
          countLabel: '8 confrontos',
        },
        {
          id: 'quartas',
          shortTitle: 'Quartas de Final',
          fullTitle: 'Quartas de Final',
          subtitle: '8 Classificados (Semanas 27 e 29 · Ida e Volta)',
          countLabel: '4 confrontos',
        },
        {
          id: 'semifinal',
          shortTitle: 'Semifinais',
          fullTitle: 'Semifinais',
          subtitle: '4 Semifinalistas (Semanas 32 e 34 · Ida e Volta)',
          countLabel: '2 confrontos',
        },
        {
          id: 'final',
          shortTitle: 'Final',
          fullTitle: 'Grande Final Única',
          subtitle: 'Decisão Continental (Semana 36 · Jogo Único)',
          countLabel: 'Final Única',
        },
      ];
    }

    // Copa do Brasil
    return [
      {
        id: 'pre_qualificacao',
        shortTitle: 'Pré-Qualificação (3ª Fase)',
        fullTitle: 'Pré-Qualificação · 3ª Fase (Pré-Oitavas)',
        subtitle: '32 Clubes · Todos os 20 da Série A + 12 Nacionais (Semanas 5 e 8)',
        countLabel: '16 confrontos',
      },
      {
        id: 'oitavas',
        shortTitle: 'Oitavas de Final',
        fullTitle: 'Oitavas de Final',
        subtitle: '16 Classificados (Semanas 14 e 17 · Ida e Volta)',
        countLabel: '8 confrontos',
      },
      {
        id: 'quartas',
        shortTitle: 'Quartas de Final',
        fullTitle: 'Quartas de Final',
        subtitle: '8 Classificados (Semanas 23 e 26 · Ida e Volta)',
        countLabel: '4 confrontos',
      },
      {
        id: 'semifinal',
        shortTitle: 'Semifinais',
        fullTitle: 'Semifinais',
        subtitle: '4 Semifinalistas (Semanas 30 e 33 · Ida e Volta)',
        countLabel: '2 confrontos',
      },
      {
        id: 'final',
        shortTitle: 'Final',
        fullTitle: 'Grande Final Única · Copa do Brasil',
        subtitle: 'Decisão Nacional (Semana 35 · Jogo Único)',
        countLabel: 'Final Única',
      },
    ];
  }, [tourney.competitionId]);

  // Helper to resolve synchronized BRT date & fixed time for a Brasileirão round number
  const resolveRoundScheduleBRT = (roundNum: number) => {
    const sampleFix = fixtures.find((f) => f.rodada === roundNum);
    const ms =
      sampleFix?.scheduledAt ?? clockNowMs + (roundNum - rodadaAtual) * 12 * 3600_000;
    const parts = toBrtDateParts(ms);
    const time = sampleFix
      ? formatScheduledTimeBRT(sampleFix.scheduledAt).timeLabel
      : roundNum % 2 === 1
        ? horarioSlot1
        : horarioSlot2;
    return {
      scheduledAtMs: ms,
      dateShortBRT: parts.shortDateBRT,
      dateFullBRT: parts.dateLabelBRT,
      timeBRT: time,
    };
  };

  // Build normalized match list across all phases
  const allMatchRows: NormalizedCupMatchRow[] = useMemo(() => {
    const rows: NormalizedCupMatchRow[] = [];

    const pushTieMatches = (
      ties: BracketTieItem[],
      phaseKey: Exclude<TournamentPhaseFilter, 'all_phases' | 'estatisticas'>,
      phaseLabel: string
    ) => {
      for (const tie of ties) {
        // Never add unreached / TBD knockout slots to the real match list
        if (tie.isProjected || !tie.homeClubId || !tie.awayClubId) continue;
        const leg1 = getKnockoutTieLegMatchDisplay(tie, 1);
        const s1 = resolveRoundScheduleBRT(leg1.roundNumber);
        rows.push({
          id: `${tie.id}_leg1`,
          phaseKey,
          phaseLabel,
          subLabel: tie.isSingleLeg ? 'Final Única' : 'Jogo de Ida',
          roundNumber: leg1.roundNumber,
          scheduledAtMs: s1.scheduledAtMs,
          dateShortBRT: s1.dateShortBRT,
          dateFullBRT: s1.dateFullBRT,
          timeBRT: s1.timeBRT,
          homeClubId: leg1.homeClubId,
          awayClubId: leg1.awayClubId,
          homeGoals: leg1.homeGoals,
          awayGoals: leg1.awayGoals,
          penaltisHome: leg1.penaltisHome,
          penaltisAway: leg1.penaltisAway,
          isFinished: leg1.isFinished,
          isProjected: false,
        });

        if (!tie.isSingleLeg && tie.triggerRoundLeg2 !== undefined) {
          const leg2 = getKnockoutTieLegMatchDisplay(tie, 2);
          const s2 = resolveRoundScheduleBRT(leg2.roundNumber);
          rows.push({
            id: `${tie.id}_leg2`,
            phaseKey,
            phaseLabel,
            subLabel: 'Jogo de Volta',
            roundNumber: leg2.roundNumber,
            scheduledAtMs: s2.scheduledAtMs,
            dateShortBRT: s2.dateShortBRT,
            dateFullBRT: s2.dateFullBRT,
            timeBRT: s2.timeBRT,
            homeClubId: leg2.homeClubId,
            awayClubId: leg2.awayClubId,
            homeGoals: leg2.homeGoals,
            awayGoals: leg2.awayGoals,
            penaltisHome: leg2.penaltisHome,
            penaltisAway: leg2.penaltisAway,
            isFinished: leg2.isFinished,
            isProjected: false,
          });
        }
      }
    };

    if (tourney.competitionId === 'libertadores') {
      pushTieMatches(bracket.preStage, 'pre_qualificacao', 'Pré-Qualificação');
    } else if (tourney.competitionId === 'copa_do_brasil') {
      pushTieMatches(bracket.preStage, 'pre_qualificacao', '3ª Fase · Pré-Oitavas');
    }

    if (tourney.groups) {
      for (const grp of tourney.groups) {
        for (const m of grp.matches) {
          const s = resolveRoundScheduleBRT(m.triggerRound);
          rows.push({
            id: m.id,
            phaseKey: 'fase_grupos',
            phaseLabel: `Fase de Grupos · ${grp.nome}`,
            subLabel: `Rodada ${m.matchday}/6`,
            groupName: grp.nome,
            roundNumber: m.triggerRound,
            scheduledAtMs: s.scheduledAtMs,
            dateShortBRT: s.dateShortBRT,
            dateFullBRT: s.dateFullBRT,
            timeBRT: s.timeBRT,
            homeClubId: m.homeClubId,
            awayClubId: m.awayClubId,
            homeGoals: m.homeGoals,
            awayGoals: m.awayGoals,
            isFinished: m.status === 'encerrado',
            isProjected: false,
          });
        }
      }
    }

    if (tourney.competitionId === 'sul_americana') {
      pushTieMatches(bracket.preStage, 'pre_qualificacao', 'Playoffs das Oitavas');
    }

    pushTieMatches(bracket.oitavas, 'oitavas', 'Oitavas de Final');
    pushTieMatches(bracket.quartas, 'quartas', 'Quartas de Final');
    pushTieMatches(bracket.semifinal, 'semifinal', 'Semifinais');
    if (bracket.final) {
      pushTieMatches([bracket.final], 'final', 'Final');
    }

    return rows;
  }, [tourney, bracket, fixtures, clockNowMs, rodadaAtual, horarioSlot1, horarioSlot2]);

  // All matches belonging EXCLUSIVELY to the user's own club, strictly sorted chronologically by date
  const userClubMatches: NormalizedCupMatchRow[] = useMemo(() => {
    if (!userClubId) return [];
    return allMatchRows
      .filter((m) => m.homeClubId === userClubId || m.awayClubId === userClubId)
      .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs || a.roundNumber - b.roundNumber);
  }, [allMatchRows, userClubId]);

  const userIsInTournament = Boolean(
    userClubId &&
      (tourney.participants.some((p) => p.id === userClubId) || userClubMatches.length > 0)
  );

  // Determine the focused phase for the Left Column "Por fase" navigator
  const activeSidebarPhase: Exclude<TournamentPhaseFilter, 'all_phases' | 'estatisticas'> =
    useMemo(() => {
      if (activePhase !== 'all_phases' && activePhase !== 'estatisticas') {
        return activePhase;
      }
      if (userClubMatches.length > 0) {
        const nextUserMatch = userClubMatches.find((m) => !m.isFinished);
        if (nextUserMatch) return nextUserMatch.phaseKey;
        return userClubMatches[userClubMatches.length - 1].phaseKey;
      }
      if (tourney.competitionId === 'libertadores' && rodadaAtual < 2) return 'pre_qualificacao';
      if (hasGroups && rodadaAtual < 19) return 'fase_grupos';
      if (tourney.competitionId === 'sul_americana' && rodadaAtual >= 19 && rodadaAtual < 21) {
        return 'pre_qualificacao';
      }
      if (tourney.competitionId === 'copa_do_brasil' && rodadaAtual < 8) return 'pre_qualificacao';
      if (rodadaAtual < 24) return 'oitavas';
      if (rodadaAtual < 29) return 'quartas';
      if (rodadaAtual < 34) return 'semifinal';
      return 'final';
    }, [activePhase, userClubMatches, tourney.competitionId, hasGroups, rodadaAtual]);

  const currentPhaseIdx = orderedPhases.findIndex((p) => p.id === activeSidebarPhase);

  const handleSelectPhase = (phaseId: TournamentPhaseFilter) => {
    setActivePhase(phaseId);
    if (phaseId === 'fase_grupos') {
      setRightPanelTab('standings');
    } else if (phaseId === 'estatisticas') {
      setRightPanelTab('stats');
    } else {
      setRightPanelTab('knockout');
    }
  };

  const handleStepPhase = (dir: -1 | 1) => {
    const baseIdx = currentPhaseIdx >= 0 ? currentPhaseIdx : 0;
    const nextIdx = Math.max(0, Math.min(orderedPhases.length - 1, baseIdx + dir));
    const nextPhase = orderedPhases[nextIdx];
    if (nextPhase) {
      handleSelectPhase(nextPhase.id);
    }
  };

  // Matches displayed in the Left "Partidas" Panel: ONLY the user's club matches, sorted strictly by date
  const sidebarMatches: NormalizedCupMatchRow[] = useMemo(() => {
    if (matchesFilter === 'by_date') {
      return userClubMatches;
    }
    return userClubMatches
      .filter((m) => m.phaseKey === activeSidebarPhase)
      .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs || a.roundNumber - b.roundNumber);
  }, [userClubMatches, matchesFilter, activeSidebarPhase]);

  // Featured Match: prioritizes the user's club's next upcoming (or last played) match
  const featuredMatch: NormalizedCupMatchRow | undefined = useMemo(() => {
    if (userClubMatches.length > 0) {
      const nextUpcoming = userClubMatches.find((m) => !m.isFinished);
      return nextUpcoming ?? userClubMatches[userClubMatches.length - 1];
    }
    // Fallback if user's club is not in this competition: show the tournament's Final or latest match
    const finalMatch = allMatchRows.find((m) => m.phaseKey === 'final');
    return finalMatch ?? allMatchRows[0];
  }, [userClubMatches, allMatchRows]);

  const isFeaturedUserMatch = Boolean(
    featuredMatch &&
      userClubId &&
      (featuredMatch.homeClubId === userClubId || featuredMatch.awayClubId === userClubId)
  );

  // Official Champion (if finished) or Top 2 Favorites STRICTLY among active clubs in this competition
  // Ranked by Squad Strength (top-11 OVR) + Club Momentum (recent form, league & tournament performance)
  const championParticipant: TournamentParticipant | undefined = useMemo(() => {
    if (tourney.campeaoClubId) return participantMap.get(tourney.campeaoClubId);
    if (bracket.final && !bracket.final.isProjected && bracket.final.winnerClubId) {
      return participantMap.get(bracket.final.winnerClubId);
    }
    return undefined;
  }, [tourney.campeaoClubId, bracket.final, participantMap]);

  const topFavorites = useMemo(
    () =>
      getTournamentTopFavorites({
        tourney,
        clubs,
        players,
        standings,
        rodadaAtual,
        libertadoresSource:
          tourney.competitionId === 'sul_americana' ? libertadoresSource : null,
        limit: 2,
      }),
    [tourney, clubs, players, standings, rodadaAtual, libertadoresSource]
  );

  const timelineMeta =
    tourney.competitionId === 'libertadores'
      ? { start: '3 Fev', end: '28 Nov', region: 'América do Sul', flag: '🌎', isBrazil: false }
      : tourney.competitionId === 'sul_americana'
        ? { start: '2 Mar', end: '20 Nov', region: 'América do Sul', flag: '🌎', isBrazil: false }
        : { start: '18 Fev', end: '6 Dez', region: 'Brasil', flag: '🇧🇷', isBrazil: true };

  const progressPct =
    rodadaAtual <= 0 ? 0 : Math.max(4, Math.min(100, Math.round((rodadaAtual / 38) * 100)));

  return (
    <div className="space-y-4">
      {/* ==================== 1. COMPETITION-THEMED HEADER BANNER ==================== */}
      <div className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-md ${theme.bannerBg}`}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Left Identity Block: Square Crest + Title + Aligned Metadata */}
          <div className="lg:col-span-7 flex items-center gap-3.5 sm:gap-4 min-w-0">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-white p-2 border border-white/25 flex items-center justify-center shrink-0 shadow-md">
              <img
                src={tourney.logoUrl}
                alt={tourney.nome}
                className="w-full h-full object-contain block"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h2 className="font-display text-xl sm:text-2xl lg:text-[26px] font-extrabold tracking-tight text-white leading-none truncate">
                  {tourney.competitionId === 'libertadores'
                    ? 'CONMEBOL Libertadores'
                    : tourney.competitionId === 'sul_americana'
                      ? 'CONMEBOL Sul-Americana'
                      : 'Copa do Brasil'}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold leading-tight shrink-0 ${theme.accentBadge}`}
                >
                  Edição {tourney.temporada}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white/10 border border-white/15 text-[11px] font-bold text-white/90 shrink-0">
                  {timelineMeta.isBrazil ? (
                    <NationFlag nationality="Brasil" size="xs" />
                  ) : (
                    <Globe className="w-3.5 h-3.5 text-white/85 shrink-0" />
                  )}
                  <span>{timelineMeta.region}</span>
                </span>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-md bg-black/25 border border-white/10 text-[11px] font-extrabold truncate max-w-full ${theme.accentText}`}
                >
                  {tourney.faseAtualLabel}
                </span>
              </div>
            </div>
          </div>

          {/* Right Block: Official Champion OR Top 2 Active Favorites OR Pre-Round 1 Status */}
          <div className="lg:col-span-5 flex flex-col lg:items-end justify-center gap-2 min-w-0">
            {championParticipant ? (
              <div className="w-full lg:max-w-[448px] space-y-1">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-white/65">
                  <span>Campeão Oficial</span>
                  <span className="font-tabular">Edição {tourney.temporada}</span>
                </div>
                <div
                  className={`w-full h-[50px] rounded-xl border px-3.5 flex items-center justify-between gap-2.5 ${theme.innerCardBg}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ParticipantBadge participant={championParticipant} clubs={clubs} size={24} />
                    <span className="text-xs sm:text-sm font-extrabold text-white truncate">
                      {championParticipant.nomeCurto}
                    </span>
                  </div>
                  <Icon3D name="trophy" size={18} />
                </div>
              </div>
            ) : topFavorites.length > 0 ? (
              <div className="w-full lg:max-w-[448px] space-y-1">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-white/65">
                  <span>Favoritos ao Título (Elenco &amp; Momento)</span>
                </div>
                <div className="grid grid-cols-2 gap-2 w-full">
                  {topFavorites.map((fav, favIdx) => (
                    <div
                      key={fav.participant.id}
                      data-testid="competition-favorite-card"
                      className={`w-full h-[50px] rounded-xl border px-2.5 flex items-center gap-2 min-w-0 ${theme.innerCardBg}`}
                    >
                      <span
                        className={`text-[10px] font-tabular font-extrabold px-1.5 py-0.5 rounded shrink-0 ${theme.accentBadge}`}
                      >
                        {favIdx + 1}º
                      </span>
                      <ParticipantBadge participant={fav.participant} clubs={clubs} size={22} />
                      <div className="min-w-0 flex-1 leading-tight">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="flex-1 min-w-0 text-xs font-extrabold text-white truncate">
                            {fav.participant.nomeCurto}
                          </p>
                          <NationFlag
                            nationality={fav.participant.pais}
                            fallbackFlag={fav.participant.bandeira}
                            size="xs"
                            className="shrink-0 ml-auto"
                          />
                        </div>
                        <p className={`text-[10px] font-tabular font-semibold truncate ${theme.accentText}`}>
                          {fav.reasonLabel}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="w-full lg:max-w-[448px] space-y-1">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-white/65">
                  <span>Favoritos ao Título</span>
                  <span className="font-tabular">Rodada {rodadaAtual}/38</span>
                </div>
                <div
                  className={`w-full h-[50px] rounded-xl border px-3.5 flex items-center justify-between gap-2.5 ${theme.innerCardBg}`}
                >
                  <span className="text-xs font-semibold text-white/80 truncate">
                    Calculados após a 1ª rodada
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wide shrink-0 ${theme.accentBadge}`}
                  >
                    Pré-Jogo
                  </span>
                </div>
              </div>
            )}

            {seasonFinished && (
              <button
                type="button"
                onClick={onStartNextSeason}
                className={`w-full lg:max-w-[448px] min-h-[42px] px-4 rounded-xl text-xs font-extrabold whitespace-nowrap shadow-sm cursor-pointer transition-opacity hover:opacity-90 ${theme.accentBgText}`}
              >
                Iniciar Temporada {tourney.temporada + 1}
              </button>
            )}
          </div>
        </div>

        {/* Season Progress Bar */}
        <div className={`pt-3 border-t space-y-1.5 ${theme.borderSubtle}`}>
          <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${theme.progressBarBg}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2 text-[11px] font-bold text-white/75 font-tabular whitespace-nowrap">
            <span className="text-left">{timelineMeta.start}</span>
            <span className="text-center text-white/65 truncate">
              Rodada {rodadaAtual}/38 · {progressPct}%
            </span>
            <span className="text-right">{timelineMeta.end}</span>
          </div>
        </div>
      </div>

      {/* ==================== 2. VISUAL PHASE NAVIGATION BAR (Aligned Uniform Grid) ==================== */}
      <div className={`rounded-2xl border p-2.5 sm:p-3 shadow-xs ${theme.cardBg}`}>
        <div
          className={`grid grid-cols-2 sm:grid-cols-4 gap-2 ${
            orderedPhases.length === 6 ? 'xl:grid-cols-8' : 'xl:grid-cols-7'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelectPhase('all_phases')}
            className={`w-full min-h-[40px] px-2.5 py-2 rounded-xl border text-[11px] sm:text-xs font-extrabold flex items-center justify-center text-center transition-all cursor-pointer ${
              activePhase === 'all_phases' && rightPanelTab === 'knockout'
                ? `${theme.accentBgText} border-transparent shadow-xs`
                : `${theme.innerCardBg} text-white/80 hover:text-white`
            }`}
          >
            <span className="truncate">Todas as Fases</span>
          </button>

          {orderedPhases.map((phase, idx) => {
            const isSelected =
              (phase.id === 'fase_grupos' && rightPanelTab === 'standings') ||
              (activePhase === phase.id && rightPanelTab !== 'stats');
            const compactLabel =
              phase.id === 'pre_qualificacao'
                ? tourney.competitionId === 'sul_americana'
                  ? 'Playoffs'
                  : tourney.competitionId === 'copa_do_brasil'
                    ? '3ª Fase'
                    : 'Pré-Lib'
                : phase.id === 'fase_grupos'
                  ? 'Grupos'
                  : phase.id === 'oitavas'
                    ? 'Oitavas'
                    : phase.id === 'quartas'
                      ? 'Quartas'
                      : phase.shortTitle;

            return (
              <button
                key={phase.id}
                type="button"
                onClick={() => handleSelectPhase(phase.id)}
                title={phase.fullTitle}
                className={`w-full min-h-[40px] px-2.5 py-2 rounded-xl border text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 text-center transition-all cursor-pointer ${
                  isSelected
                    ? `${theme.accentBgText} border-transparent shadow-xs`
                    : `${theme.innerCardBg} text-white/80 hover:text-white`
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-black/25 text-[10px] font-tabular inline-flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <span className="truncate">{compactLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => handleSelectPhase('estatisticas')}
            className={`w-full min-h-[40px] px-2.5 py-2 rounded-xl border text-[11px] sm:text-xs font-extrabold flex items-center justify-center text-center transition-all cursor-pointer ${
              activePhase === 'estatisticas' || rightPanelTab === 'stats'
                ? `${theme.accentBgText} border-transparent shadow-xs`
                : `${theme.innerCardBg} text-white/80 hover:text-white`
            }`}
          >
            <span className="truncate">Artilharia</span>
          </button>
        </div>
      </div>

      {/* ==================== 3. 2-COLUMN SPLIT DASHBOARD ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN (4 cols): Partida em Destaque + Partidas do Clube (Por data e Por fase) */}
        <div className="lg:col-span-4 space-y-4">
          {/* Featured Match Box */}
          {featuredMatch && (
            <div className={`rounded-2xl border p-4 space-y-3 shadow-sm ${theme.cardBg}`}>
              <div className="text-center">
                <h3 className="font-display text-base font-extrabold text-white">
                  {isFeaturedUserMatch
                    ? featuredMatch.isFinished
                      ? 'Último Jogo do Seu Clube'
                      : 'Próximo Jogo do Seu Clube'
                    : 'Partida em Destaque'}
                </h3>
                <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] font-tabular font-semibold text-white/85">
                  {featuredMatch.dateFullBRT} • {featuredMatch.timeBRT}
                </span>
              </div>

              <div className="grid grid-cols-3 items-center gap-2 pt-1">
                {/* Home Team */}
                <div className="flex flex-col items-center text-center gap-2 min-w-0">
                  <ParticipantBadge
                    participant={participantMap.get(featuredMatch.homeClubId)}
                    clubs={clubs}
                    size={46}
                  />
                  <div className="flex items-center justify-center gap-1.5 w-full min-w-0">
                    <span
                      className={`text-xs font-extrabold truncate ${
                        featuredMatch.homeClubId === userClubId ? theme.accentText : 'text-white'
                      }`}
                    >
                      {participantMap.get(featuredMatch.homeClubId)?.nomeCurto ??
                        featuredMatch.homeClubId}
                    </span>
                    <NationFlag
                      nationality={participantMap.get(featuredMatch.homeClubId)?.pais ?? 'Brasil'}
                      fallbackFlag={participantMap.get(featuredMatch.homeClubId)?.bandeira}
                      size="xs"
                    />
                  </div>
                </div>

                {/* Center Score or Kickoff */}
                <div className="flex flex-col items-center justify-center text-center">
                  {featuredMatch.isFinished &&
                  featuredMatch.homeGoals !== undefined &&
                  featuredMatch.awayGoals !== undefined ? (
                    <>
                      <span className="font-display text-2xl sm:text-3xl font-extrabold font-tabular text-white">
                        {featuredMatch.homeGoals} - {featuredMatch.awayGoals}
                      </span>
                      {featuredMatch.penaltisHome !== undefined &&
                        featuredMatch.penaltisAway !== undefined && (
                          <span className={`text-[11px] font-tabular font-bold ${theme.accentText}`}>
                            ({featuredMatch.penaltisHome} - {featuredMatch.penaltisAway} pên.)
                          </span>
                        )}
                      <span className="text-[11px] font-bold text-white/60 mt-0.5">
                        Encerrado
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-display text-lg font-extrabold font-tabular text-white">
                        {featuredMatch.timeBRT}
                      </span>
                      <span className="text-[11px] font-semibold text-white/70 mt-0.5">
                        {featuredMatch.dateShortBRT}
                      </span>
                    </>
                  )}
                </div>

                {/* Away Team */}
                <div className="flex flex-col items-center text-center gap-2 min-w-0">
                  <ParticipantBadge
                    participant={participantMap.get(featuredMatch.awayClubId)}
                    clubs={clubs}
                    size={46}
                  />
                  <div className="flex items-center justify-center gap-1.5 w-full min-w-0">
                    <span
                      className={`text-xs font-extrabold truncate ${
                        featuredMatch.awayClubId === userClubId ? theme.accentText : 'text-white'
                      }`}
                    >
                      {participantMap.get(featuredMatch.awayClubId)?.nomeCurto ??
                        featuredMatch.awayClubId}
                    </span>
                    <NationFlag
                      nationality={participantMap.get(featuredMatch.awayClubId)?.pais ?? 'Brasil'}
                      fallbackFlag={participantMap.get(featuredMatch.awayClubId)?.bandeira}
                      size="xs"
                    />
                  </div>
                </div>
              </div>

              <div className={`pt-2 border-t text-center ${theme.borderSubtle}`}>
                <span className={`text-[11px] font-extrabold ${theme.accentText}`}>
                  {featuredMatch.phaseLabel} · {featuredMatch.subLabel}
                </span>
              </div>
            </div>
          )}

          {/* Matches Panel: ONLY the User's Own Club Matches, Ordered by Date (Por data | Por fase) */}
          <div className={`rounded-2xl border p-4 space-y-3.5 shadow-sm ${theme.cardBg}`}>
            <div className="text-center space-y-0.5">
              <h3 className="font-display text-base font-extrabold text-white">
                Partidas {userClubName ? `· ${userClubName}` : 'do Clube'}
              </h3>
              <p className="text-[11px] font-semibold text-white/65">
                Ordenadas cronologicamente pela data de cada jogo
              </p>
            </div>

            {/* Filter Pills: Por data | Por fase */}
            <div className={`flex items-center justify-center gap-1 p-1 rounded-full border ${theme.pillContainerBg}`}>
              <button
                type="button"
                onClick={() => setMatchesFilter('by_date')}
                className={`flex-1 py-1.5 px-3 rounded-full text-[11px] font-extrabold transition-colors cursor-pointer ${
                  matchesFilter === 'by_date'
                    ? theme.pillActiveClass
                    : 'text-white/70 hover:text-white'
                }`}
              >
                Por data
              </button>
              <button
                type="button"
                onClick={() => setMatchesFilter('by_round')}
                className={`flex-1 py-1.5 px-3 rounded-full text-[11px] font-extrabold transition-colors cursor-pointer ${
                  matchesFilter === 'by_round'
                    ? theme.pillActiveClass
                    : 'text-white/70 hover:text-white'
                }`}
              >
                Por fase
              </button>
            </div>

            {/* Phase Stepper shown when filtering "Por fase" */}
            {matchesFilter === 'by_round' && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="Fase anterior"
                  onClick={() => handleStepPhase(-1)}
                  disabled={currentPhaseIdx <= 0}
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center disabled:opacity-35 cursor-pointer ${theme.controlBg}`}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  aria-label="Selecionar fase das partidas do clube"
                  value={activeSidebarPhase}
                  onChange={(e) => {
                    const val = e.target.value as Exclude<
                      TournamentPhaseFilter,
                      'all_phases' | 'estatisticas'
                    >;
                    handleSelectPhase(val);
                  }}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-extrabold focus:outline-none cursor-pointer ${theme.controlBg}`}
                >
                  {orderedPhases.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#0E1117] text-white">
                      {p.shortTitle}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label="Próxima fase"
                  onClick={() => handleStepPhase(1)}
                  disabled={currentPhaseIdx >= orderedPhases.length - 1}
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center disabled:opacity-35 cursor-pointer ${theme.controlBg}`}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Competition Subheader */}
            <div className={`flex items-center justify-between gap-2 pt-2 border-t ${theme.borderSubtle}`}>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-6 h-7 rounded-md bg-white p-0.5 flex items-center justify-center shrink-0">
                  <img
                    src={tourney.logoUrl}
                    alt={tourney.nome}
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white truncate">
                    {matchesFilter === 'by_date'
                      ? `Todos os jogos (${sidebarMatches.length})`
                      : orderedPhases.find((p) => p.id === activeSidebarPhase)?.shortTitle}
                  </p>
                  <p className="text-[11px] font-semibold text-white/60">
                    {timelineMeta.flag} {timelineMeta.region}
                  </p>
                </div>
              </div>
            </div>

            {/* User Club Chronological Matches List */}
            {sidebarMatches.length === 0 ? (
              <div className={`rounded-xl border p-4 text-center space-y-1.5 ${theme.deepBg}`}>
                <Shield className={`w-6 h-6 mx-auto opacity-65 ${theme.accentText}`} />
                <p className="text-xs font-extrabold text-white">
                  {!userIsInTournament
                    ? `${userClubName ?? 'Seu clube'} não disputa a ${tourney.nome} nesta temporada.`
                    : activeSidebarPhase === 'pre_qualificacao' &&
                        tourney.competitionId === 'libertadores'
                      ? `${userClubName ?? 'Seu clube'} entrou direto na Fase de Grupos.`
                      : `Sem partidas de ${userClubName ?? 'seu clube'} nesta fase.`}
                </p>
                {userIsInTournament && matchesFilter === 'by_round' && (
                  <button
                    type="button"
                    onClick={() => setMatchesFilter('by_date')}
                    className={`mt-1 px-3 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${theme.accentBadge}`}
                  >
                    Ver todos os jogos por data
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {sidebarMatches.map((m) => {
                  const homeP = participantMap.get(m.homeClubId);
                  const awayP = participantMap.get(m.awayClubId);

                  return (
                    <div
                      key={m.id}
                      className={`rounded-xl border p-2.5 space-y-2 ${theme.innerCardBg}`}
                    >
                      {/* Chronological Date + Phase + Full Round Label (Aligned, never truncated) */}
                      <div className={`flex items-start justify-between gap-2 pb-1.5 border-b text-[10px] font-bold leading-snug ${theme.borderSubtle}`}>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <span className={`block leading-tight ${theme.accentText}`}>
                            {m.phaseLabel}
                          </span>
                          <span className="block text-[10px] font-extrabold text-white/90 font-tabular leading-tight">
                            {m.subLabel}
                          </span>
                        </div>
                        <span className="font-tabular text-white/75 shrink-0 text-right whitespace-nowrap pt-0.5">
                          {m.dateShortBRT} · {m.isFinished ? 'Enc.' : m.timeBRT}
                        </span>
                      </div>

                      {/* Teams + Score */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex-1 flex items-center gap-2 min-w-0">
                            <ParticipantBadge participant={homeP} clubs={clubs} size={18} />
                            <span
                              className={`flex-1 min-w-0 text-xs truncate ${
                                m.homeClubId === userClubId
                                  ? `font-extrabold ${theme.accentText}`
                                  : 'font-bold text-white'
                              }`}
                            >
                              {homeP?.nomeCurto ?? m.homeClubId}
                            </span>
                            <NationFlag
                              nationality={homeP?.pais ?? 'Brasil'}
                              fallbackFlag={homeP?.bandeira}
                              size="xs"
                              className="shrink-0 ml-auto"
                            />
                          </div>
                          <span className="font-tabular text-xs font-extrabold text-white shrink-0 min-w-[20px] text-right">
                            {m.homeGoals !== undefined ? m.homeGoals : '—'}
                            {m.penaltisHome !== undefined ? ` (${m.penaltisHome})` : ''}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex-1 flex items-center gap-2 min-w-0">
                            <ParticipantBadge participant={awayP} clubs={clubs} size={18} />
                            <span
                              className={`flex-1 min-w-0 text-xs truncate ${
                                m.awayClubId === userClubId
                                  ? `font-extrabold ${theme.accentText}`
                                  : 'font-bold text-white'
                              }`}
                            >
                              {awayP?.nomeCurto ?? m.awayClubId}
                            </span>
                            <NationFlag
                              nationality={awayP?.pais ?? 'Brasil'}
                              fallbackFlag={awayP?.bandeira}
                              size="xs"
                              className="shrink-0 ml-auto"
                            />
                          </div>
                          <span className="font-tabular text-xs font-extrabold text-white shrink-0 min-w-[20px] text-right">
                            {m.awayGoals !== undefined ? m.awayGoals : '—'}
                            {m.penaltisAway !== undefined ? ` (${m.penaltisAway})` : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (8 cols): Standings | Knockout Bracket Tree & Separated Phases | Stats */}
        <div className="lg:col-span-8 space-y-4">
          {/* Right Top Navigation Bar & Primary Card */}
          <div className={`rounded-2xl border overflow-hidden shadow-sm ${theme.cardBg}`}>
            <div className={`flex items-center border-b px-3 overflow-x-auto ${theme.borderSubtle}`}>
              {hasGroups && (
                <button
                  type="button"
                  onClick={() => {
                    setRightPanelTab('standings');
                    setActivePhase('fase_grupos');
                  }}
                  className={`py-3.5 px-4 text-xs sm:text-sm font-extrabold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    rightPanelTab === 'standings'
                      ? theme.accentTabActive
                      : 'border-transparent text-white/65 hover:text-white'
                  }`}
                >
                  Fase de Grupos (Classificação)
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setRightPanelTab('knockout');
                  if (activePhase === 'estatisticas' || activePhase === 'fase_grupos') {
                    setActivePhase('all_phases');
                  }
                }}
                className={`py-3.5 px-4 text-xs sm:text-sm font-extrabold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  rightPanelTab === 'knockout'
                    ? theme.accentTabActive
                    : 'border-transparent text-white/65 hover:text-white'
                }`}
              >
                Chaveamento &amp; Mata-Mata
              </button>
              <button
                type="button"
                onClick={() => {
                  setRightPanelTab('stats');
                  setActivePhase('estatisticas');
                }}
                className={`py-3.5 px-4 text-xs sm:text-sm font-extrabold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  rightPanelTab === 'stats'
                    ? theme.accentTabActive
                    : 'border-transparent text-white/65 hover:text-white'
                }`}
              >
                Artilharia &amp; Assistências
              </button>
            </div>

            {/* ==================== RIGHT TAB 1: KNOCKOUT BRACKET TREE ==================== */}
            {rightPanelTab === 'knockout' && (
              <div className="p-4 sm:p-5 space-y-5">
                {/* Bracket Header with Stage Filter Dropdown & Arrows */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-extrabold text-white">
                      {tourney.nome}, Chaveamento e Fases
                    </h3>
                    <p className="text-xs text-white/65">
                      Pré-Qualificação •{hasGroups ? ' Fase de Grupos •' : ''} Oitavas • Quartas de
                      Final • Semifinais • Final
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Filtrar fase no painel principal"
                      value={activePhase}
                      onChange={(e) =>
                        handleSelectPhase(e.target.value as TournamentPhaseFilter)
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-extrabold focus:outline-none cursor-pointer ${theme.controlBg}`}
                    >
                      <option value="all_phases" className="bg-[#0E1117] text-white">
                        Todas as Fases
                      </option>
                      {orderedPhases.map((p) => (
                        <option key={p.id} value={p.id} className="bg-[#0E1117] text-white">
                          {p.shortTitle}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label="Voltar fase"
                      onClick={() => handleStepPhase(-1)}
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer ${theme.controlBg}`}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Avançar fase"
                      onClick={() => handleStepPhase(1)}
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer ${theme.controlBg}`}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* VISUAL BRACKET TREE: Overview (All Phases) OR Zoomed Spotlight Focus on Selected Phase */}
                {activePhase === 'all_phases' ? (
                  bracket.quartas.length === 4 &&
                  bracket.semifinal.length === 2 &&
                  bracket.final && (
                    <div className={`rounded-2xl border p-4 overflow-x-auto ${theme.deepBg}`}>
                      <div className="min-w-[680px]">
                        {/* Column Headers */}
                        <div className="grid grid-cols-12 gap-3 text-center text-xs font-extrabold pb-3">
                          <div className={`col-span-4 ${theme.accentText}`}>Quartas de Final</div>
                          <div className={`col-span-4 ${theme.accentText}`}>Semifinais</div>
                          <div className={`col-span-4 ${theme.accentText}`}>Final</div>
                        </div>

                        {/* 3-Column Bracket Tree with Connector Lines */}
                        <div className="grid grid-cols-12 gap-0 items-stretch">
                          {/* Column 1: 4 Quarterfinals (2 pairs) */}
                          <div className="col-span-4 flex flex-col justify-between gap-6 pr-2">
                            <div className="space-y-3 relative">
                              <SofaBracketTieBox
                                tie={bracket.quartas[0]}
                                participantMap={participantMap}
                                clubs={clubs}
                                userClubId={userClubId}
                                theme={theme}
                                schedule={resolveRoundScheduleBRT(
                                  bracket.quartas[0].triggerRoundLeg1
                                )}
                              />
                              <SofaBracketTieBox
                                tie={bracket.quartas[1]}
                                participantMap={participantMap}
                                clubs={clubs}
                                userClubId={userClubId}
                                theme={theme}
                                schedule={resolveRoundScheduleBRT(
                                  bracket.quartas[1].triggerRoundLeg1
                                )}
                              />
                            </div>

                            <div className="space-y-3 relative">
                              <SofaBracketTieBox
                                tie={bracket.quartas[2]}
                                participantMap={participantMap}
                                clubs={clubs}
                                userClubId={userClubId}
                                theme={theme}
                                schedule={resolveRoundScheduleBRT(
                                  bracket.quartas[2].triggerRoundLeg1
                                )}
                              />
                              <SofaBracketTieBox
                                tie={bracket.quartas[3]}
                                participantMap={participantMap}
                                clubs={clubs}
                                userClubId={userClubId}
                                theme={theme}
                                schedule={resolveRoundScheduleBRT(
                                  bracket.quartas[3].triggerRoundLeg1
                                )}
                              />
                            </div>
                          </div>

                          {/* Column 2: 2 Semifinals with Connector Lines */}
                          <div className="col-span-4 flex flex-col justify-around px-3 relative">
                            {bracket.semifinal.map((semiTie) => (
                              <div key={semiTie.id} className="relative flex items-center">
                                <div className="w-3 h-px bg-white/25 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <SofaBracketTieBox
                                    tie={semiTie}
                                    participantMap={participantMap}
                                    clubs={clubs}
                                    userClubId={userClubId}
                                    theme={theme}
                                    schedule={resolveRoundScheduleBRT(
                                      semiTie.triggerRoundLeg1
                                    )}
                                  />
                                </div>
                                <div className="w-3 h-px bg-white/25 shrink-0" />
                              </div>
                            ))}
                          </div>

                          {/* Column 3: Final Box with Themed "Final" Badge */}
                          <div className="col-span-4 pl-2 flex flex-col">
                            <div className={`flex-1 rounded-2xl border p-3.5 flex flex-col items-center justify-center relative ${theme.cardBg}`}>
                              <div className="w-full">
                                <SofaBracketTieBox
                                  tie={bracket.final}
                                  participantMap={participantMap}
                                  clubs={clubs}
                                  userClubId={userClubId}
                                  theme={theme}
                                  schedule={resolveRoundScheduleBRT(
                                    bracket.final.triggerRoundLeg1
                                  )}
                                  isFinalBox
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                ) : (
                  (() => {
                    const focusedPhaseMeta = orderedPhases.find((p) => p.id === activePhase);
                    const focusedTies: BracketTieItem[] =
                      activePhase === 'pre_qualificacao'
                        ? bracket.preStage
                        : activePhase === 'oitavas'
                          ? bracket.oitavas
                          : activePhase === 'quartas'
                            ? bracket.quartas
                            : activePhase === 'semifinal'
                              ? bracket.semifinal
                              : activePhase === 'final' && bracket.final
                                ? [bracket.final]
                                : [];

                    if (!focusedPhaseMeta || focusedTies.length === 0) return null;
                    const allTbd = focusedTies.every((t) => t.isProjected || !t.homeClubId);

                    return (
                      <motion.div
                        key={`zoom-${tourney.competitionId}-${activePhase}`}
                        initial={{ opacity: 0, scale: 0.93 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                        className={`rounded-2xl border-2 p-4 sm:p-5 space-y-4 shadow-lg ${theme.deepBg} ${theme.userTieBorder}`}
                      >
                        <div className={`flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b ${theme.borderSubtle}`}>
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${theme.accentBgText}`}>
                                Zoom no Chaveamento
                              </span>
                              <h4 className="font-display text-lg sm:text-xl font-extrabold text-white">
                                {focusedPhaseMeta.fullTitle}
                              </h4>
                              {allTbd && (
                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${theme.accentBadge}`}>
                                  A definir
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-white/70">{focusedPhaseMeta.subtitle}</p>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleSelectPhase('all_phases')}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-extrabold cursor-pointer transition-colors hover:opacity-90 ${theme.controlBg}`}
                          >
                            Ver chaveamento completo
                          </button>
                        </div>

                        {activePhase === 'final' ? (
                          <div className="max-w-lg mx-auto py-2">
                            <ZoomedBracketTieCard
                              tie={focusedTies[0]}
                              participantMap={participantMap}
                              clubs={clubs}
                              userClubId={userClubId}
                              theme={theme}
                              schedule={resolveRoundScheduleBRT(focusedTies[0].triggerRoundLeg1)}
                              isFinalHero
                            />
                          </div>
                        ) : (
                          <div
                            className={`grid gap-3.5 ${
                              activePhase === 'semifinal'
                                ? 'grid-cols-1 md:grid-cols-2'
                                : activePhase === 'quartas'
                                  ? 'grid-cols-1 md:grid-cols-2'
                                  : 'grid-cols-1 sm:grid-cols-2'
                            }`}
                          >
                            {focusedTies.map((tie) => (
                              <ZoomedBracketTieCard
                                key={tie.id}
                                tie={tie}
                                participantMap={participantMap}
                                clubs={clubs}
                                userClubId={userClubId}
                                theme={theme}
                                schedule={resolveRoundScheduleBRT(tie.triggerRoundLeg1)}
                              />
                            ))}
                          </div>
                        )}
                      </motion.div>
                    );
                  })()
                )}
              </div>
            )}

            {/* ==================== RIGHT TAB 2: FASE DE GRUPOS (A–H, SHOWN ONLY ONCE) ==================== */}
            {rightPanelTab === 'standings' && hasGroups && tourney.groups && (
              <div className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-extrabold text-white">
                      Fase de Grupos · Grupos A a H ({tourney.nome})
                    </h3>
                    <p className="text-xs text-white/70">
                      {tourney.competitionId === 'libertadores'
                        ? '1º e 2º avançam às Oitavas da Libertadores · 3º vai aos Playoffs da Sul-Americana'
                        : '1º avança direto às Oitavas da Sul-Americana · 2º disputa os Playoffs vs 3º da Libertadores'}
                    </p>
                  </div>
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${theme.accentBadge}`}>
                    8 Grupos · 32 Clubes
                  </span>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  {tourney.groups.map((grp) => (
                    <GroupStandingsCard
                      key={grp.id}
                      grp={grp}
                      competitionId={tourney.competitionId}
                      participantMap={participantMap}
                      clubs={clubs}
                      userClubId={userClubId}
                      theme={theme}
                      onInspectClub={onInspectClub}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* ==================== RIGHT TAB 3: ARTILHARIA & ASSISTÊNCIAS ==================== */}
            {rightPanelTab === 'stats' && (
              <div className="p-4 sm:p-5">
                <TournamentStatsLeadersPanel
                  tourney={tourney}
                  statsLeaders={statsLeaders}
                  participantMap={participantMap}
                  clubs={clubs}
                  theme={theme}
                  onInspectClub={onInspectClub}
                />
              </div>
            )}
          </div>

          {/* ==================== VISUALLY SEPARATED PHASE SECTIONS (ONLY IN ALL-PHASES OVERVIEW — NEVER DUPLICATES ZOOMED PHASE OR GROUPS) ==================== */}
          {rightPanelTab === 'knockout' && activePhase === 'all_phases' && (
            <div className="space-y-4">
              {orderedPhases.map((phase, idx) => {

                // In "Todas as Fases" view inside the Knockout tab, render Fase de Grupos ONCE here.
                // When user opens the "Fase de Grupos" tab (rightPanelTab === 'standings'), this entire block does not render.
                if (phase.id === 'fase_grupos' && tourney.groups) {
                  return (
                    <section
                      key={phase.id}
                      className={`rounded-2xl border p-4 sm:p-5 space-y-4 shadow-sm ${theme.cardBg}`}
                    >
                      <div className={`flex flex-wrap items-center justify-between gap-2 pb-3 border-b ${theme.borderSubtle}`}>
                        <div className="flex items-center gap-2.5">
                          <span className={`w-6 h-6 rounded-lg text-xs font-tabular font-extrabold inline-flex items-center justify-center ${theme.accentBgText}`}>
                            {idx + 1}
                          </span>
                          <div>
                            <h3 className="font-display text-lg font-extrabold text-white">
                              {phase.fullTitle}
                            </h3>
                            <p className="text-xs text-white/70">
                              {phase.subtitle}
                            </p>
                          </div>
                        </div>
                        <span className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${theme.accentBadge}`}>
                          {phase.countLabel}
                        </span>
                      </div>

                      <div className="grid md:grid-cols-2 gap-4">
                        {tourney.groups.map((grp) => (
                          <GroupStandingsCard
                            key={grp.id}
                            grp={grp}
                            competitionId={tourney.competitionId}
                            participantMap={participantMap}
                            clubs={clubs}
                            userClubId={userClubId}
                            theme={theme}
                            onInspectClub={onInspectClub}
                          />
                        ))}
                      </div>
                    </section>
                  );
                }

                // Oitavas, Quartas, Semifinais and Final are already shown in the bracket tree above
                // and zoomed in exclusively via the top phase filter — do not duplicate them below
                if (
                  phase.id === 'oitavas' ||
                  phase.id === 'quartas' ||
                  phase.id === 'semifinal' ||
                  phase.id === 'final'
                ) {
                  return null;
                }

                const phaseTies: BracketTieItem[] =
                  phase.id === 'pre_qualificacao' ? bracket.preStage : [];

                if (phaseTies.length === 0) return null;
                const isProjectedStage = phaseTies.every((t) => t.isProjected);

                return (
                  <section
                    key={phase.id}
                    className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-sm ${theme.cardBg}`}
                  >
                    <div className={`flex flex-wrap items-center justify-between gap-2 pb-3 border-b ${theme.borderSubtle}`}>
                      <div className="flex items-center gap-2.5">
                        <span className={`w-6 h-6 rounded-lg text-xs font-tabular font-extrabold inline-flex items-center justify-center ${theme.accentBgText}`}>
                          {idx + 1}
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-lg font-extrabold text-white">
                              {phase.fullTitle}
                            </h3>
                            {isProjectedStage && (
                              <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${theme.accentBadge}`}>
                                A definir
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-white/70">
                            {phase.subtitle}
                          </p>
                        </div>
                      </div>
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${theme.accentBadge}`}>
                        {phase.countLabel}
                      </span>
                    </div>

                    <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
                      {phaseTies.map((tie) => (
                        <KnockoutTieCard
                          key={tie.id}
                          tie={tie}
                          participantMap={participantMap}
                          clubs={clubs}
                          userClubId={userClubId}
                          theme={theme}
                          schedule={resolveRoundScheduleBRT(tie.triggerRoundLeg1)}
                        />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * BRACKET TIE BOX (Used in Quarterfinals -> Semifinals -> Final tree)
 * ========================================================================== */
const SofaBracketTieBox: React.FC<{
  tie: BracketTieItem;
  participantMap: Map<string, TournamentParticipant>;
  clubs: ReturnType<typeof useCareer>['state']['clubs'];
  userClubId: string | null;
  theme: CompetitionVisualTheme;
  schedule: { dateShortBRT: string; dateFullBRT: string; timeBRT: string };
  isFinalBox?: boolean;
}> = ({ tie, participantMap, clubs, userClubId, theme, schedule, isFinalBox = false }) => {
  const isTbd = tie.isProjected || !tie.homeClubId || !tie.awayClubId;
  const home = !isTbd ? participantMap.get(tie.homeClubId) : undefined;
  const away = !isTbd ? participantMap.get(tie.awayClubId) : undefined;
  const isUserTie =
    !isTbd &&
    Boolean(userClubId) &&
    (tie.homeClubId === userClubId || tie.awayClubId === userClubId);

  const hasScore = !isTbd && tie.leg1HomeGoals !== undefined;
  const aggHome = hasScore ? (tie.leg1HomeGoals ?? 0) + (tie.leg2HomeGoals ?? 0) : undefined;
  const aggAway = hasScore ? (tie.leg1AwayGoals ?? 0) + (tie.leg2AwayGoals ?? 0) : undefined;

  const homeWon = !isTbd && tie.winnerClubId === tie.homeClubId;
  const awayWon = !isTbd && tie.winnerClubId === tie.awayClubId;

  return (
    <div className="relative">
      <div
        className={`rounded-xl border px-3 py-2.5 space-y-2 transition-colors ${theme.innerCardBg} ${
          isUserTie ? theme.userTieBorder : isTbd ? 'border-dashed opacity-85' : 'hover:border-white/35'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1 min-w-0 space-y-1.5">
            {/* Home Row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex-1 flex items-center gap-2 min-w-0">
                {isTbd ? (
                  <div className="w-[18px] h-[18px] rounded-full bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                    <Shield className="w-2.5 h-2.5 text-white/45" />
                  </div>
                ) : (
                  <ParticipantBadge participant={home} clubs={clubs} size={18} />
                )}
                <span
                  className={`flex-1 min-w-0 text-xs truncate ${
                    isTbd
                      ? 'font-semibold italic text-white/60'
                      : tie.homeClubId === userClubId
                        ? `font-extrabold ${theme.accentText}`
                        : homeWon
                          ? 'font-extrabold text-white'
                          : awayWon
                            ? 'font-semibold text-white/55'
                            : 'font-bold text-white/95'
                  }`}
                >
                  {isTbd ? (tie.homePlaceholder ?? 'A definir') : (home?.nomeCurto ?? tie.homeClubId)}
                </span>
                {!isTbd && home && (
                  <NationFlag
                    nationality={home.pais}
                    fallbackFlag={home.bandeira}
                    size="xs"
                    className="shrink-0 ml-auto"
                  />
                )}
              </div>
              {hasScore && (
                <div className="flex items-center justify-end gap-1 font-tabular text-xs shrink-0 min-w-[20px]">
                  <span
                    className={
                      homeWon ? 'font-extrabold text-white' : 'font-semibold text-white/60'
                    }
                  >
                    {aggHome}
                  </span>
                  {tie.penaltisHome !== undefined && (
                    <span className={`text-[11px] font-bold ${theme.accentText}`}>
                      ({tie.penaltisHome})
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Away Row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex-1 flex items-center gap-2 min-w-0">
                {isTbd ? (
                  <div className="w-[18px] h-[18px] rounded-full bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                    <Shield className="w-2.5 h-2.5 text-white/45" />
                  </div>
                ) : (
                  <ParticipantBadge participant={away} clubs={clubs} size={18} />
                )}
                <span
                  className={`flex-1 min-w-0 text-xs truncate ${
                    isTbd
                      ? 'font-semibold italic text-white/60'
                      : tie.awayClubId === userClubId
                        ? `font-extrabold ${theme.accentText}`
                        : awayWon
                          ? 'font-extrabold text-white'
                          : homeWon
                            ? 'font-semibold text-white/55'
                            : 'font-bold text-white/95'
                  }`}
                >
                  {isTbd ? (tie.awayPlaceholder ?? 'A definir') : (away?.nomeCurto ?? tie.awayClubId)}
                </span>
                {!isTbd && away && (
                  <NationFlag
                    nationality={away.pais}
                    fallbackFlag={away.bandeira}
                    size="xs"
                    className="shrink-0 ml-auto"
                  />
                )}
              </div>
              {hasScore && (
                <div className="flex items-center gap-1 font-tabular text-xs shrink-0">
                  <span
                    className={
                      awayWon ? 'font-extrabold text-white' : 'font-semibold text-white/60'
                    }
                  >
                    {aggAway}
                  </span>
                  {tie.penaltisAway !== undefined && (
                    <span className={`text-[11px] font-bold ${theme.accentText}`}>
                      ({tie.penaltisAway})
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Date/Time column when match has not been played yet */}
          {!hasScore && (
            <div className={`pl-2 border-l text-right text-[10px] font-tabular text-white/65 shrink-0 ${theme.borderSubtle}`}>
              <div className="font-semibold">{isTbd ? 'A definir' : schedule.dateShortBRT}</div>
              <div className="font-extrabold text-white/85">
                {isTbd ? schedule.dateShortBRT : schedule.timeBRT}
              </div>
            </div>
          )}
        </div>
      </div>

      {isFinalBox && (
        <div className="flex justify-center -mt-2.5 relative z-10">
          <span className={`px-3 py-0.5 rounded-full text-[11px] font-extrabold shadow-sm ${theme.finalBadgeClass}`}>
            Final
          </span>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * GROUP STANDINGS CARD (Grupos A a H — Competition-Themed)
 * ========================================================================== */
const GroupStandingsCard: React.FC<{
  grp: NonNullable<ContinentalTournamentState['groups']>[number];
  competitionId: CompetitionId;
  participantMap: Map<string, TournamentParticipant>;
  clubs: ReturnType<typeof useCareer>['state']['clubs'];
  userClubId: string | null;
  theme: CompetitionVisualTheme;
  onInspectClub: (clubId: string) => void;
}> = ({ grp, competitionId, participantMap, clubs, userClubId, theme, onInspectClub }) => {
  return (
    <div className={`rounded-2xl border overflow-hidden ${theme.innerCardBg}`}>
      <div className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${theme.deepBg} ${theme.borderSubtle}`}>
        <h4 className={`font-display text-base font-extrabold ${theme.accentText}`}>{grp.nome}</h4>
        <span className="text-[11px] font-semibold text-white/65">
          {competitionId === 'libertadores'
            ? '1º e 2º: Oitavas · 3º: Playoff Sula'
            : '1º: Oitavas · 2º: Playoff vs 3º Lib'}
        </span>
      </div>
      <table className="w-full table-fixed text-xs">
        <thead>
          <tr className={`text-white/60 border-b ${theme.borderSubtle}`}>
            <th className="w-6 py-2 pl-2.5 pr-0.5 text-left font-semibold">#</th>
            <th className="w-auto py-2 px-1 text-left font-semibold">Clube</th>
            <th className="w-6 py-2 px-0.5 text-right font-semibold">P</th>
            <th className="w-5 py-2 px-0.5 text-right font-semibold">J</th>
            <th className="w-5 py-2 px-0.5 text-right font-semibold">V</th>
            <th className="w-5 py-2 px-0.5 text-right font-semibold">E</th>
            <th className="w-5 py-2 px-0.5 text-right font-semibold">D</th>
            <th className="w-8 py-2 pl-0.5 pr-2.5 text-right font-semibold whitespace-nowrap">SG</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/10">
          {grp.standings.map((row, idx) => {
            const pos = idx + 1;
            const p = participantMap.get(row.clubId);
            const isUser = row.clubId === userClubId;
            const isSeriesA = p?.isSerieAClub;
            const isDirectOitavas = competitionId === 'libertadores' ? pos <= 2 : pos === 1;
            const isPlayoffSula = competitionId === 'libertadores' ? pos === 3 : pos === 2;

            return (
              <tr
                key={row.clubId}
                className={
                  isUser
                    ? `${theme.userRowBg} font-bold`
                    : isDirectOitavas
                      ? theme.qualifyBg
                      : isPlayoffSula
                        ? theme.playoffBg
                        : ''
                }
              >
                <td
                  className={`py-2 pl-2.5 pr-0.5 font-tabular font-extrabold ${
                    isDirectOitavas
                      ? theme.qualifyText
                      : isPlayoffSula
                        ? theme.playoffText
                        : 'text-white/55'
                  }`}
                >
                  {pos}
                </td>
                <td className="py-2 px-1 overflow-hidden">
                  <button
                    type="button"
                    disabled={!isSeriesA}
                    onClick={() => isSeriesA && onInspectClub(row.clubId)}
                    className={`w-full flex items-center gap-1.5 min-w-0 text-left ${
                      isSeriesA ? 'hover:underline cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <ParticipantBadge participant={p} clubs={clubs} size={20} />
                    <span
                      className={`flex-1 min-w-0 truncate ${
                        isUser ? `font-extrabold ${theme.accentText}` : 'font-semibold text-white'
                      }`}
                    >
                      {row.clubName}
                    </span>
                    <NationFlag
                      nationality={p?.pais ?? 'Brasil'}
                      fallbackFlag={row.bandeira}
                      size="xs"
                      className="shrink-0 ml-auto"
                    />
                  </button>
                </td>
                <td className="py-2 px-0.5 text-right font-tabular font-extrabold text-white">
                  {row.pontos}
                </td>
                <td className="py-2 px-0.5 text-right font-tabular text-white/75">
                  {row.jogos}
                </td>
                <td className="py-2 px-0.5 text-right font-tabular text-white/75">
                  {row.vitorias}
                </td>
                <td className="py-2 px-0.5 text-right font-tabular text-white/75">
                  {row.empates}
                </td>
                <td className="py-2 px-0.5 text-right font-tabular text-white/75">
                  {row.derrotas}
                </td>
                <td className="py-2 pl-0.5 pr-2.5 text-right font-tabular font-semibold text-white/90 whitespace-nowrap">
                  {row.saldoGols > 0 ? `+${row.saldoGols}` : row.saldoGols}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

/* ============================================================================
 * TOURNAMENT STATS LEADERS PANEL (Artilharia & Assistências — Competition-Themed)
 * ========================================================================== */
const TournamentStatsLeadersPanel: React.FC<{
  tourney: ContinentalTournamentState;
  statsLeaders: ReturnType<typeof computeTournamentStatsLeaders>;
  participantMap: Map<string, TournamentParticipant>;
  clubs: ReturnType<typeof useCareer>['state']['clubs'];
  theme: CompetitionVisualTheme;
  onInspectClub: (clubId: string) => void;
}> = ({ tourney, statsLeaders, participantMap, clubs, theme, onInspectClub }) => {
  return (
    <div className="space-y-4 text-white">
      <div className={`flex flex-wrap items-center justify-between gap-3 pb-3 border-b ${theme.borderSubtle}`}>
        <div>
          <h3 className="font-display text-lg font-extrabold text-white">
            Artilharia &amp; Assistências · {tourney.nome}
          </h3>
          <p className="text-xs text-white/70">
            Goleadores e líderes em passes para gol da competição
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-tabular">
          <span className="px-3 py-1 rounded-lg bg-white/10 text-white font-bold">
            {statsLeaders.totalMatchesPlayed} jogos encerrados
          </span>
          <span className={`px-3 py-1 rounded-lg font-extrabold ${theme.accentBadge}`}>
            {statsLeaders.totalGoals} gols marcados
          </span>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {/* Artilharia */}
        <div className={`rounded-2xl border p-4 space-y-3 ${theme.innerCardBg}`}>
          <div className={`flex items-center justify-between gap-2 pb-2 border-b ${theme.borderSubtle}`}>
            <h4 className="font-display text-base font-extrabold text-white">Artilharia (Gols)</h4>
            <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded ${theme.accentBadge}`}>
              Gols
            </span>
          </div>
          {statsLeaders.topScorers.length === 0 ? (
            <div className="py-8 text-center text-xs text-white/65 space-y-1.5">
              <div className="flex justify-center opacity-75">
                <Icon3D name="trophy" size={30} />
              </div>
              <p className="font-bold text-white">
                Aguardando início dos jogos desta competição
              </p>
              <p>Simule as próximas rodadas para contabilizar os artilheiros.</p>
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {statsLeaders.topScorers.map((item, idx) => {
                const part = participantMap.get(item.clubId);
                const isSeriesA = Boolean(part?.isSerieAClub);
                return (
                  <div
                    key={item.playerId}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`font-tabular font-extrabold w-5 ${theme.accentText}`}>
                        {idx + 1}.
                      </span>
                      <ParticipantBadge participant={part} clubs={clubs} size={20} />
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{item.nome}</p>
                        <button
                          type="button"
                          disabled={!isSeriesA}
                          onClick={() => isSeriesA && onInspectClub(item.clubId)}
                          className="text-[11px] text-white/65 truncate flex items-center gap-1.5 text-left"
                        >
                          <NationFlag
                            nationality={part?.pais ?? 'Brasil'}
                            fallbackFlag={item.bandeira}
                            size="xs"
                            className="shrink-0"
                          />
                          <span className="truncate">{item.clubName}</span>
                          <span>· {item.jogos}J</span>
                        </button>
                      </div>
                    </div>
                    <span className={`font-tabular font-extrabold text-sm shrink-0 ${theme.accentText}`}>
                      {item.gols} {item.gols === 1 ? 'gol' : 'gols'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Assistências */}
        <div className={`rounded-2xl border p-4 space-y-3 ${theme.innerCardBg}`}>
          <div className={`flex items-center justify-between gap-2 pb-2 border-b ${theme.borderSubtle}`}>
            <h4 className="font-display text-base font-extrabold text-white">Assistências</h4>
            <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded ${theme.accentBadge}`}>
              Passes p/ Gol
            </span>
          </div>
          {statsLeaders.topAssists.length === 0 ? (
            <div className="py-8 text-center text-xs text-white/65 space-y-1.5">
              <div className="flex justify-center opacity-75">
                <Icon3D name="award" size={30} />
              </div>
              <p className="font-bold text-white">
                Aguardando início dos jogos desta competição
              </p>
              <p>Simule as próximas rodadas para contabilizar os líderes em assistências.</p>
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {statsLeaders.topAssists.map((item, idx) => {
                const part = participantMap.get(item.clubId);
                const isSeriesA = Boolean(part?.isSerieAClub);
                return (
                  <div
                    key={item.playerId}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`font-tabular font-extrabold w-5 ${theme.accentText}`}>
                        {idx + 1}.
                      </span>
                      <ParticipantBadge participant={part} clubs={clubs} size={20} />
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{item.nome}</p>
                        <button
                          type="button"
                          disabled={!isSeriesA}
                          onClick={() => isSeriesA && onInspectClub(item.clubId)}
                          className="text-[11px] text-white/65 truncate flex items-center gap-1.5 text-left"
                        >
                          <NationFlag
                            nationality={part?.pais ?? 'Brasil'}
                            fallbackFlag={item.bandeira}
                            size="xs"
                            className="shrink-0"
                          />
                          <span className="truncate">{item.clubName}</span>
                          <span>· {item.jogos}J</span>
                        </button>
                      </div>
                    </div>
                    <span className={`font-tabular font-extrabold text-sm shrink-0 ${theme.accentText}`}>
                      {item.assistencias} assist.
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * INDIVIDUAL KNOCKOUT TIE CARD (Used in Separated Phase Sections — Competition-Themed)
 * ========================================================================== */
const KnockoutTieCard: React.FC<{
  tie: BracketTieItem;
  participantMap: Map<string, TournamentParticipant>;
  clubs: ReturnType<typeof useCareer>['state']['clubs'];
  userClubId: string | null;
  theme: CompetitionVisualTheme;
  schedule: { dateShortBRT: string; dateFullBRT: string; timeBRT: string };
}> = ({ tie, participantMap, clubs, userClubId, theme, schedule }) => {
  const isTbd = tie.isProjected || !tie.homeClubId || !tie.awayClubId;
  const home = !isTbd ? participantMap.get(tie.homeClubId) : undefined;
  const away = !isTbd ? participantMap.get(tie.awayClubId) : undefined;
  const isUserTie =
    !isTbd &&
    Boolean(userClubId) &&
    (tie.homeClubId === userClubId || tie.awayClubId === userClubId);

  const hasScore = !isTbd && tie.leg1HomeGoals !== undefined;
  const aggHome = hasScore ? (tie.leg1HomeGoals ?? 0) + (tie.leg2HomeGoals ?? 0) : undefined;
  const aggAway = hasScore ? (tie.leg1AwayGoals ?? 0) + (tie.leg2AwayGoals ?? 0) : undefined;

  return (
    <div
      className={`rounded-xl p-3 border space-y-2 text-xs ${theme.innerCardBg} ${
        isUserTie ? theme.userTieBorder : isTbd ? 'border-dashed opacity-85' : ''
      }`}
    >
      <div className="flex items-center justify-between text-[10px] font-bold text-white/65">
        <span className="truncate">{tie.label}</span>
        <span className="font-tabular shrink-0">
          {isTbd
            ? `A definir · ${schedule.dateShortBRT}`
            : tie.status === 'encerrado'
              ? 'Encerrado'
              : tie.status === 'em_andamento'
                ? 'Ida Disputada'
                : `${schedule.dateShortBRT} · ${schedule.timeBRT}`}
        </span>
      </div>

      {/* Home row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex-1 flex items-center gap-1.5 min-w-0">
          {isTbd ? (
            <div className="w-5 h-5 rounded-full bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <Shield className="w-3 h-3 text-white/45" />
            </div>
          ) : (
            <ParticipantBadge participant={home} clubs={clubs} size={20} />
          )}
          <span
            className={`flex-1 min-w-0 truncate ${
              isTbd
                ? 'font-semibold italic text-white/60'
                : tie.homeClubId === userClubId
                  ? `font-extrabold ${theme.accentText}`
                  : tie.winnerClubId === tie.homeClubId
                    ? `font-extrabold ${theme.qualifyText}`
                    : 'font-semibold text-white'
            }`}
          >
            {isTbd ? (tie.homePlaceholder ?? 'A definir') : (home?.nomeCurto ?? tie.homeClubId)}
          </span>
          {!isTbd && home?.veioDaLibertadores && (
            <span className={`text-[9px] font-extrabold px-1 rounded shrink-0 ${theme.accentBadge}`}>
              3º Lib
            </span>
          )}
          {!isTbd && home && (
            <NationFlag
              nationality={home.pais}
              fallbackFlag={home.bandeira}
              size="xs"
              className="shrink-0 ml-auto"
            />
          )}
        </div>
        <div className="flex items-center gap-1 font-tabular shrink-0 min-w-[22px] justify-end">
          {!tie.isSingleLeg && hasScore && (
            <span className="text-[10px] text-white/55">
              ({tie.leg1HomeGoals}
              {tie.leg2HomeGoals !== undefined ? `+${tie.leg2HomeGoals}` : ''})
            </span>
          )}
          <span className="font-extrabold text-sm text-white">
            {aggHome !== undefined ? aggHome : '—'}
          </span>
          {!isTbd && tie.penaltisHome !== undefined && (
            <span className={`text-[10px] font-extrabold ${theme.accentText}`}>
              ({tie.penaltisHome})
            </span>
          )}
        </div>
      </div>

      {/* Away row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex-1 flex items-center gap-1.5 min-w-0">
          {isTbd ? (
            <div className="w-5 h-5 rounded-full bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <Shield className="w-3 h-3 text-white/45" />
            </div>
          ) : (
            <ParticipantBadge participant={away} clubs={clubs} size={20} />
          )}
          <span
            className={`flex-1 min-w-0 truncate ${
              isTbd
                ? 'font-semibold italic text-white/60'
                : tie.awayClubId === userClubId
                  ? `font-extrabold ${theme.accentText}`
                  : tie.winnerClubId === tie.awayClubId
                    ? `font-extrabold ${theme.qualifyText}`
                    : 'font-semibold text-white'
            }`}
          >
            {isTbd ? (tie.awayPlaceholder ?? 'A definir') : (away?.nomeCurto ?? tie.awayClubId)}
          </span>
          {!isTbd && away?.veioDaLibertadores && (
            <span className={`text-[9px] font-extrabold px-1 rounded shrink-0 ${theme.accentBadge}`}>
              3º Lib
            </span>
          )}
          {!isTbd && away && (
            <NationFlag
              nationality={away.pais}
              fallbackFlag={away.bandeira}
              size="xs"
              className="shrink-0 ml-auto"
            />
          )}
        </div>
        <div className="flex items-center gap-1 font-tabular shrink-0">
          {!tie.isSingleLeg && hasScore && (
            <span className="text-[10px] text-white/55">
              ({tie.leg1AwayGoals}
              {tie.leg2AwayGoals !== undefined ? `+${tie.leg2AwayGoals}` : ''})
            </span>
          )}
          <span className="font-extrabold text-sm text-white">
            {aggAway !== undefined ? aggAway : '—'}
          </span>
          {!isTbd && tie.penaltisAway !== undefined && (
            <span className={`text-[10px] font-extrabold ${theme.accentText}`}>
              ({tie.penaltisAway})
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * ZOOMED SPOTLIGHT BRACKET CARD (Shown when a specific phase is filtered/zoomed)
 * ========================================================================== */
const ZoomedBracketTieCard: React.FC<{
  tie: BracketTieItem;
  participantMap: Map<string, TournamentParticipant>;
  clubs: ReturnType<typeof useCareer>['state']['clubs'];
  userClubId: string | null;
  theme: CompetitionVisualTheme;
  schedule: { dateShortBRT: string; dateFullBRT: string; timeBRT: string };
  isFinalHero?: boolean;
}> = ({ tie, participantMap, clubs, userClubId, theme, schedule, isFinalHero = false }) => {
  const isTbd = tie.isProjected || !tie.homeClubId || !tie.awayClubId;
  const home = !isTbd ? participantMap.get(tie.homeClubId) : undefined;
  const away = !isTbd ? participantMap.get(tie.awayClubId) : undefined;
  const isUserTie =
    !isTbd &&
    Boolean(userClubId) &&
    (tie.homeClubId === userClubId || tie.awayClubId === userClubId);

  const hasScore = !isTbd && tie.leg1HomeGoals !== undefined;
  const aggHome = hasScore ? (tie.leg1HomeGoals ?? 0) + (tie.leg2HomeGoals ?? 0) : undefined;
  const aggAway = hasScore ? (tie.leg1AwayGoals ?? 0) + (tie.leg2AwayGoals ?? 0) : undefined;
  const homeWon = !isTbd && tie.winnerClubId === tie.homeClubId;
  const awayWon = !isTbd && tie.winnerClubId === tie.awayClubId;

  if (isFinalHero) {
    return (
      <div
        className={`rounded-2xl border-2 p-5 sm:p-6 space-y-4 shadow-xl ${theme.cardBg} ${
          isUserTie ? theme.userTieBorder : isTbd ? 'border-dashed' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className={`px-2.5 py-0.5 rounded-full font-extrabold ${theme.finalBadgeClass}`}>
            {tie.label}
          </span>
          <span className="font-tabular font-bold text-white/75">
            {isTbd
              ? `A definir · ${schedule.dateFullBRT}`
              : tie.status === 'encerrado'
                ? 'Final Encerrada'
                : `${schedule.dateFullBRT} · ${schedule.timeBRT} BRT`}
          </span>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 py-2">
          <div className="flex flex-col items-center text-center gap-2 min-w-0">
            {isTbd ? (
              <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center">
                <Shield className="w-6 h-6 text-white/40" />
              </div>
            ) : (
              <ParticipantBadge participant={home} clubs={clubs} size={48} />
            )}
            <div className="flex items-center justify-center gap-1.5 w-full min-w-0">
              <span
                className={`text-sm font-extrabold truncate ${
                  isTbd
                    ? 'italic text-white/65'
                    : homeWon
                      ? theme.accentText
                      : 'text-white'
                }`}
              >
                {isTbd ? (tie.homePlaceholder ?? 'A definir') : (home?.nomeCurto ?? tie.homeClubId)}
              </span>
              {!isTbd && home && (
                <NationFlag
                  nationality={home.pais}
                  fallbackFlag={home.bandeira}
                  size="xs"
                />
              )}
            </div>
          </div>

          <div className="flex flex-col items-center justify-center shrink-0 px-3">
            {hasScore ? (
              <>
                <div className={`px-4 py-2 rounded-xl border font-display text-2xl sm:text-3xl font-extrabold font-tabular text-white whitespace-nowrap ${theme.innerCardBg}`}>
                  {aggHome} - {aggAway}
                </div>
                {tie.penaltisHome !== undefined && tie.penaltisAway !== undefined && (
                  <span className={`text-xs font-tabular font-extrabold mt-1 ${theme.accentText}`}>
                    ({tie.penaltisHome} - {tie.penaltisAway} pên.)
                  </span>
                )}
              </>
            ) : (
              <div className={`px-3.5 py-2 rounded-xl border text-center ${theme.innerCardBg}`}>
                <div className="flex justify-center mb-0.5">
                  <Icon3D name="trophy" size={22} />
                </div>
                <span className="text-xs font-tabular font-extrabold text-white/90 whitespace-nowrap">
                  {isTbd ? 'A definir' : schedule.timeBRT}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col items-center text-center gap-2 min-w-0">
            {isTbd ? (
              <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center">
                <Shield className="w-6 h-6 text-white/40" />
              </div>
            ) : (
              <ParticipantBadge participant={away} clubs={clubs} size={48} />
            )}
            <div className="flex items-center justify-center gap-1.5 w-full min-w-0">
              <span
                className={`text-sm font-extrabold truncate ${
                  isTbd
                    ? 'italic text-white/65'
                    : awayWon
                      ? theme.accentText
                      : 'text-white'
                }`}
              >
                {isTbd ? (tie.awayPlaceholder ?? 'A definir') : (away?.nomeCurto ?? tie.awayClubId)}
              </span>
              {!isTbd && away && (
                <NationFlag
                  nationality={away.pais}
                  fallbackFlag={away.bandeira}
                  size="xs"
                />
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl p-4 border space-y-3 shadow-sm ${theme.innerCardBg} ${
        isUserTie ? theme.userTieBorder : isTbd ? 'border-dashed opacity-90' : ''
      }`}
    >
      <div className={`flex items-center justify-between gap-2 pb-2 border-b text-[11px] font-bold text-white/70 ${theme.borderSubtle}`}>
        <span className={`truncate ${theme.accentText}`}>{tie.label}</span>
        <span className="font-tabular shrink-0">
          {isTbd
            ? `A definir · ${schedule.dateShortBRT}`
            : tie.status === 'encerrado'
              ? 'Encerrado'
              : tie.status === 'em_andamento'
                ? 'Ida Disputada'
                : `${schedule.dateShortBRT} · ${schedule.timeBRT} BRT`}
        </span>
      </div>

      {/* Home Team Row */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex-1 flex items-center gap-2.5 min-w-0">
          {isTbd ? (
            <div className="w-7 h-7 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <Shield className="w-3.5 h-3.5 text-white/45" />
            </div>
          ) : (
            <ParticipantBadge participant={home} clubs={clubs} size={28} />
          )}
          <span
            className={`flex-1 min-w-0 text-sm truncate ${
              isTbd
                ? 'font-semibold italic text-white/65'
                : tie.homeClubId === userClubId
                  ? `font-extrabold ${theme.accentText}`
                  : homeWon
                    ? `font-extrabold ${theme.qualifyText}`
                    : 'font-bold text-white'
            }`}
          >
            {isTbd ? (tie.homePlaceholder ?? 'A definir') : (home?.nomeCurto ?? tie.homeClubId)}
          </span>
          {!isTbd && home?.veioDaLibertadores && (
            <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded shrink-0 ${theme.accentBadge}`}>
              3º Lib
            </span>
          )}
          {!isTbd && home && (
            <NationFlag
              nationality={home.pais}
              fallbackFlag={home.bandeira}
              size="xs"
              className="shrink-0 ml-auto"
            />
          )}
        </div>

        <div className="flex items-center gap-1.5 font-tabular shrink-0 min-w-[26px] justify-end">
          {!tie.isSingleLeg && hasScore && (
            <span className="text-[11px] text-white/55">
              ({tie.leg1HomeGoals}
              {tie.leg2HomeGoals !== undefined ? ` + ${tie.leg2HomeGoals}` : ''})
            </span>
          )}
          <span className="font-display font-extrabold text-base text-white min-w-[18px] text-right">
            {aggHome !== undefined ? aggHome : '—'}
          </span>
          {!isTbd && tie.penaltisHome !== undefined && (
            <span className={`text-xs font-extrabold ${theme.accentText}`}>
              ({tie.penaltisHome})
            </span>
          )}
        </div>
      </div>

      {/* Away Team Row */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex-1 flex items-center gap-2.5 min-w-0">
          {isTbd ? (
            <div className="w-7 h-7 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <Shield className="w-3.5 h-3.5 text-white/45" />
            </div>
          ) : (
            <ParticipantBadge participant={away} clubs={clubs} size={28} />
          )}
          <span
            className={`flex-1 min-w-0 text-sm truncate ${
              isTbd
                ? 'font-semibold italic text-white/65'
                : tie.awayClubId === userClubId
                  ? `font-extrabold ${theme.accentText}`
                  : awayWon
                    ? `font-extrabold ${theme.qualifyText}`
                    : 'font-bold text-white'
            }`}
          >
            {isTbd ? (tie.awayPlaceholder ?? 'A definir') : (away?.nomeCurto ?? tie.awayClubId)}
          </span>
          {!isTbd && away?.veioDaLibertadores && (
            <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded shrink-0 ${theme.accentBadge}`}>
              3º Lib
            </span>
          )}
          {!isTbd && away && (
            <NationFlag
              nationality={away.pais}
              fallbackFlag={away.bandeira}
              size="xs"
              className="shrink-0 ml-auto"
            />
          )}
        </div>

        <div className="flex items-center gap-1.5 font-tabular shrink-0">
          {!tie.isSingleLeg && hasScore && (
            <span className="text-[11px] text-white/55">
              ({tie.leg1AwayGoals}
              {tie.leg2AwayGoals !== undefined ? ` + ${tie.leg2AwayGoals}` : ''})
            </span>
          )}
          <span className="font-display font-extrabold text-base text-white min-w-[18px] text-right">
            {aggAway !== undefined ? aggAway : '—'}
          </span>
          {!isTbd && tie.penaltisAway !== undefined && (
            <span className={`text-xs font-extrabold ${theme.accentText}`}>
              ({tie.penaltisAway})
            </span>
          )}
        </div>
      </div>
    </div>
  );
};



