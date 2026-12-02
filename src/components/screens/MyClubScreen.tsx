import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeftRight,
  Flame,
  LayoutGrid,
  List,
  Shield,
  Target,
  Wand2,
  Zap,
} from 'lucide-react';
import { Icon3D, Icon3DName } from '../ui/Icon3D';
import { useCareer } from '../../store/CareerContext';
import { isOnlineMode } from '../../services/supabaseClient';
import { computeClubEffectiveOverall } from '../../engine/continentalCups';
import { ClubInfrastructure, FormationName, GameModel, LivePosture, Player, Position } from '../../types/domain';
import {
  FORMATIONS,
  FORMATION_LIST,
  GAME_MODEL_INFO,
  GAME_MODEL_LIST,
  LIVE_POSTURE_INFO,
  LIVE_POSTURE_LIST,
  computeTacticalFit,
  getEffectiveOverallInSlot,
  getSafeGameModelInfo,
} from '../../engine/formations';
import { FifaPlayerCard } from '../ui/FifaPlayerCard';
import { ClubCrest } from '../ui/ClubCrest';
import { NationFlag } from '../ui/NationFlag';
import { ClubKitSvg } from '../ui/ClubKitSvg';
import { ClubFinancesSection } from '../club/ClubFinancesSection';
import { ClubTrophiesSection } from '../club/ClubTrophiesSection';
import { PitchJerseyToken, TacticalPitchBackground } from '../pitch/TacticalPitchVisual';
import { MotionSheetModal } from '../../motion/components';
import { formatBRL } from '../../design/tokens';

type ClubSubTab = 'elenco' | 'escalacao' | 'estrategia' | 'financeiro' | 'estrutura' | 'trofeus';

export const MyClubScreen: React.FC = () => {
  const {
    state,
    userClub,
    standings,
    updateClubTactics,
    autoLineupClub,
    confirmClubTactics,
    upgradeInfrastructure,
    renewPlayerContract,
    pushToast,
  } = useCareer();
  const onlineMode = isOnlineMode();

  const [subTab, setSubTab] = useState<ClubSubTab>('elenco');
  const [viewMode, setViewMode] = useState<'list' | 'cards'>('list');
  const [posFilter, setPosFilter] = useState<'ALL' | Position>('ALL');
  const [sortBy, setSortBy] = useState<'overall' | 'idade' | 'condicaoFisica' | 'valorMercado'>('overall');

  // Comparison state
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompareModal, setShowCompareModal] = useState(false);

  // Drag / Tap-to-swap tactical board state
  const [selectedSwapId, setSelectedSwapId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  // Contract renewal modal
  const [renewPlayer, setRenewPlayer] = useState<Player | null>(null);
  const [offerSalary, setOfferSalary] = useState(0);
  const [offerYears, setOfferYears] = useState(2);

  const club = userClub ?? state.clubs[0];

  const squad = useMemo(
    () => state.players.filter((p) => p.clubeId === club.id),
    [state.players, club.id]
  );

  const squadById = useMemo(() => new Map(squad.map((p) => [p.id, p])), [squad]);

  const filteredSquad = useMemo(() => {
    return squad
      .filter((p) => (posFilter === 'ALL' ? true : p.posicao === posFilter))
      .sort((a, b) => {
        if (sortBy === 'idade') return a.idade - b.idade;
        return b[sortBy] - a[sortBy];
      });
  }, [squad, posFilter, sortBy]);

  const starters = useMemo(
    () => club.tatica.titulares.map((id) => squadById.get(id)).filter((p): p is Player => !!p),
    [club.tatica.titulares, squadById]
  );

  const bench = useMemo(
    () =>
      squad.filter((p) => !club.tatica.titulares.includes(p.id)).sort((a, b) => b.overall - a.overall),
    [squad, club.tatica.titulares]
  );

  const formationDef = FORMATIONS[club.tatica.formacao];
  const tacticalFit = useMemo(
    () => computeTacticalFit(starters, club.tatica.formacao, club.tatica.modeloJogo),
    [starters, club.tatica.formacao, club.tatica.modeloJogo]
  );
  const activePosture: LivePosture = club.tatica.postura ?? 'Equilibrado';

  // Swap two player IDs across starters/bench cleanly
  const swapPlayers = (idA: string, idB: string) => {
    if (idA === idB) return;
    const nextTitulares = [...club.tatica.titulares];
    const nextBanco = [...club.tatica.banco];

    const idxATit = nextTitulares.indexOf(idA);
    const idxBTit = nextTitulares.indexOf(idB);

    if (idxATit !== -1 && idxBTit !== -1) {
      nextTitulares[idxATit] = idB;
      nextTitulares[idxBTit] = idA;
    } else if (idxATit !== -1 && idxBTit === -1) {
      nextTitulares[idxATit] = idB;
      const bIdx = nextBanco.indexOf(idB);
      if (bIdx !== -1) nextBanco[bIdx] = idA;
      else nextBanco.unshift(idA);
    } else if (idxATit === -1 && idxBTit !== -1) {
      nextTitulares[idxBTit] = idA;
      const aIdx = nextBanco.indexOf(idA);
      if (aIdx !== -1) nextBanco[aIdx] = idB;
      else nextBanco.unshift(idB);
    }

    updateClubTactics(club.id, { titulares: nextTitulares, banco: nextBanco });
    setSelectedSwapId(null);
  };

  const handleTapPlayerOnBoard = (playerId: string) => {
    if (!selectedSwapId) {
      setSelectedSwapId(playerId);
    } else if (selectedSwapId === playerId) {
      setSelectedSwapId(null);
    } else {
      swapPlayers(selectedSwapId, playerId);
    }
  };

  const toggleCompare = (playerId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(playerId)) return prev.filter((id) => id !== playerId);
      if (prev.length >= 2) return [prev[1], playerId];
      return [...prev, playerId];
    });
  };

  // Financial aggregates
  const wageBill = useMemo(() => squad.reduce((s, p) => s + p.salarioMensal, 0), [squad]);

  const expiringContracts = useMemo(
    () =>
      squad
        .filter((p) => (parseInt(p.fimContrato.slice(0, 4), 10) || 2027) <= state.temporadaAtual + 1)
        .sort((a, b) => b.overall - a.overall),
    [squad, state.temporadaAtual]
  );

  const openRenewModal = (p: Player) => {
    setRenewPlayer(p);
    setOfferSalary(Math.round(p.salarioMensal * 1.1));
    setOfferYears(2);
  };

  const handleConfirmRenew = () => {
    if (!renewPlayer) return;
    const res = renewPlayerContract(renewPlayer.id, offerSalary, offerYears);
    pushToast({ titulo: res.ok ? 'Contrato renovado!' : 'Proposta recusada', mensagem: res.message, tipo: res.ok ? 'sucesso' : 'alerta' });
    if (res.ok) setRenewPlayer(null);
  };

  const SUB_TABS: Array<{ id: ClubSubTab; label: string; icon: Icon3DName }> = [
    { id: 'elenco', label: 'Elenco', icon: 'users' },
    { id: 'escalacao', label: 'Escalação 2D', icon: 'staff' },
    { id: 'estrategia', label: 'Estratégia', icon: 'target' },
    { id: 'financeiro', label: 'Financeiro', icon: 'wallet' },
    { id: 'estrutura', label: 'Estrutura', icon: 'stadium' },
    { id: 'trofeus', label: 'Troféus', icon: 'trophy' },
  ];

  const comparePlayers = compareIds.map((id) => squadById.get(id)).filter((p): p is Player => !!p);

  const startersAvgOvr = useMemo(
    () => computeClubEffectiveOverall(club, state.players),
    [club, state.players]
  );

  const squadAvgAge = useMemo(() => {
    if (!squad.length) return 0;
    return Number((squad.reduce((s, p) => s + p.idade, 0) / squad.length).toFixed(1));
  }, [squad]);

  const freeCash = club.caixa - club.caixaReservado;

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      {/* Bold Club Identity Hero (Unified Motif with Início) */}
      <section
        className="relative rounded-3xl overflow-hidden text-white shadow-xl"
        style={{
          background:
            'linear-gradient(128deg, #09130E 0%, color-mix(in srgb, var(--club-primary) 72%, #07120C) 55%, #0D2318 100%)',
        }}
      >
        <div
          className="pointer-events-none absolute -top-24 right-0 w-72 h-72 rounded-full opacity-20"
          style={{
            background: 'radial-gradient(circle, rgba(255,255,255,0.45) 0%, transparent 68%)',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="p-2 rounded-2xl bg-white/10 border border-white/15 shrink-0">
                <ClubCrest club={club} size={52} />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-white/75 truncate">
                  {club.estadio} · {club.capacidadeEstadio.toLocaleString('pt-BR')} lugares
                </p>
                <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-none mt-1 truncate">
                  {club.nomeCurto}
                </h1>
                <p className="text-xs text-white/80 font-tabular mt-1">
                  {club.tatica.formacao} · {club.tatica.modeloJogo} · Encaixe {tacticalFit.score}/99
                </p>
              </div>
            </div>

            {/* Dual Kit Showcase Bay */}
            <div
              className="inline-flex items-center gap-2 self-start sm:self-center px-3 py-2 rounded-2xl bg-white/8 border border-white/12 shrink-0"
              title="Uniformes Titular e Reserva"
            >
              <ClubKitSvg club={club} variant="home" size={44} number={10} />
              <ClubKitSvg club={club} variant="away" size={44} number={9} />
            </div>
          </div>

          {/* Integrated 4-Metric Club Vitals Strip */}
          <div
            data-testid="club-vitals-strip"
            className="pt-4 border-t border-white/12 grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4"
          >
            <div className="min-w-0">
              <span className="text-[11px] text-white/65 block truncate">OVR Titulares</span>
              <span className="font-display text-xl sm:text-2xl lg:text-3xl font-extrabold font-tabular tracking-tight leading-tight whitespace-nowrap block mt-0.5">
                {startersAvgOvr}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-[11px] text-white/65 block truncate">Elenco / Idade</span>
              <span className="font-display text-xl sm:text-2xl lg:text-3xl font-extrabold font-tabular tracking-tight leading-tight whitespace-nowrap block mt-0.5">
                {squad.length} <span className="text-xs sm:text-sm font-normal text-white/70">· {squadAvgAge}a</span>
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-[11px] text-white/65 block truncate">Caixa Livre</span>
              <span className="font-display text-xl sm:text-2xl lg:text-3xl font-extrabold font-tabular tracking-tight leading-tight text-emerald-300 whitespace-nowrap block mt-0.5">
                {formatBRL(freeCash, true)}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-[11px] text-white/65 block truncate">Folha Mensal</span>
              <span className="font-display text-xl sm:text-2xl lg:text-3xl font-extrabold font-tabular tracking-tight leading-tight whitespace-nowrap block mt-0.5">
                {formatBRL(wageBill, true)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Recessed Segmented Sub-Navigation Rail */}
      <div className="p-1.5 rounded-2xl bg-[var(--surface-subtle)] flex flex-wrap items-center gap-1">
        {SUB_TABS.map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`flex-1 sm:flex-none min-h-[40px] px-3.5 sm:px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                active
                  ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] shadow-sm'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-card)]/60'
              }`}
            >
              <Icon3D name={t.icon} size={17} active={active} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ==================== 1. ELENCO ==================== */}
      {subTab === 'elenco' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              <select
                value={posFilter}
                onChange={(e) => setPosFilter(e.target.value as 'ALL' | Position)}
                aria-label="Filtrar posição"
                className="w-full sm:w-auto min-h-[42px] px-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-semibold"
              >
                <option value="ALL">Posições ({squad.length})</option>
                {(['GOL', 'ZAG', 'LD', 'LE', 'VOL', 'MC', 'MEI', 'PE', 'PD', 'ATA'] as Position[]).map((pos) => (
                  <option key={pos} value={pos}>{pos}</option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                aria-label="Ordenar elenco"
                className="w-full sm:w-auto min-h-[42px] px-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-semibold"
              >
                <option value="overall">Ordenar: Overall</option>
                <option value="condicaoFisica">Ordenar: Físico</option>
                <option value="valorMercado">Ordenar: Valor (R$)</option>
                <option value="idade">Ordenar: Mais Jovens</option>
              </select>

              {compareIds.length === 2 && (
                <button
                  type="button"
                  onClick={() => setShowCompareModal(true)}
                  className="col-span-2 sm:col-span-1 min-h-[40px] px-3.5 rounded-xl bg-amber-500 text-[#111814] text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>Comparar (2)</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:flex p-1 rounded-xl bg-[var(--surface-subtle)]">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                  viewMode === 'list' ? 'bg-[var(--surface-card)] shadow-sm' : 'text-[var(--ink-secondary)]'
                }`}
              >
                <List className="w-3.5 h-3.5" /> Lista
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                  viewMode === 'cards' ? 'bg-[var(--surface-card)] shadow-sm' : 'text-[var(--ink-secondary)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" /> Cartas FIFA
              </button>
            </div>
          </div>

          {viewMode === 'cards' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4 justify-items-center">
              {filteredSquad.map((p) => (
                <FifaPlayerCard
                  key={p.id}
                  player={p}
                  clubColors={{ cor1: club.corPrimaria, cor2: club.corSecundaria, sigla: club.sigla, slug: club.slug }}
                  actionLabel={compareIds.includes(p.id) ? 'Comparando ✓' : 'Comparar'}
                  onAction={() => toggleCompare(p.id)}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[var(--ink-muted)] border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)]/50">
                      <th className="py-3 px-2.5 sm:px-3 text-left font-semibold">Jogador</th>
                      <th className="py-3 px-1.5 sm:px-2 text-center font-semibold">Pos</th>
                      <th className="py-3 px-1.5 sm:px-2 text-center font-semibold">OVR</th>
                      <th className="py-3 px-2 text-center font-semibold hidden md:table-cell">Idade</th>
                      <th className="py-3 px-1.5 sm:px-2 text-center font-semibold">Fís.</th>
                      <th className="py-3 px-2 text-center font-semibold hidden md:table-cell">Moral</th>
                      <th className="py-3 px-2 text-right font-semibold hidden sm:table-cell">Salário</th>
                      <th className="py-3 px-2.5 sm:px-3 text-right font-semibold">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {filteredSquad.map((p) => {
                      const isStarter = club.tatica.titulares.includes(p.id);
                      const isComparing = compareIds.includes(p.id);
                      return (
                        <tr key={p.id} className="hover:bg-[var(--surface-subtle)]/40">
                          <td className="py-2.5 px-2.5 sm:px-3 max-w-[155px] sm:max-w-none">
                            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                              <NationFlag nationality={p.nacionalidade} fallbackFlag={p.bandeira} size="xs" />
                              <div className="min-w-0">
                                <p className="font-semibold text-[var(--ink-primary)] truncate">
                                  {p.nome}
                                  {isStarter && (
                                    <span className="ml-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                                      TIT
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-[var(--ink-muted)] truncate">
                                  {p.lesaoRodadas > 0
                                    ? `Lesionado (${p.lesaoRodadas}r)`
                                    : p.suspensoRodadas > 0
                                      ? `Suspenso (${p.suspensoRodadas}r)`
                                      : p.dadosAVerificar
                                        ? 'Dados a verificar'
                                        : `${p.idade}a · Pot ${p.potencial}`}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2 text-center">
                            <div className="font-display font-bold text-sm leading-tight">{p.posicao}</div>
                            {p.posicoesSecundarias.length > 0 && (
                              <div className="text-[10px] font-medium text-[var(--ink-muted)] leading-tight mt-0.5">
                                {p.posicoesSecundarias.join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-1.5 sm:px-2 text-center font-tabular font-extrabold text-sm">{p.overall}</td>
                          <td className="py-2.5 px-2 text-center font-tabular text-[var(--ink-secondary)] hidden md:table-cell">{p.idade}</td>
                          <td className="py-2.5 px-1.5 sm:px-2 text-center font-tabular">
                            <span
                              className={
                                p.condicaoFisica < 70
                                  ? 'text-red-600 font-bold'
                                  : p.condicaoFisica < 85
                                    ? 'text-amber-600 font-semibold'
                                    : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              }
                            >
                              {p.condicaoFisica}%
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-center font-tabular text-[var(--ink-secondary)] hidden md:table-cell">{p.moral}</td>
                          <td className="py-2.5 px-2 text-right font-tabular hidden sm:table-cell">{formatBRL(p.salarioMensal, true)}</td>
                          <td className="py-2.5 px-2.5 sm:px-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <span className="font-tabular text-[var(--ink-muted)] hidden sm:inline">{p.fimContrato}</span>
                              <button
                                type="button"
                                onClick={() => toggleCompare(p.id)}
                                className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                                  isComparing
                                    ? 'bg-amber-400 text-[#111814] border-amber-500'
                                    : 'border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)]'
                                }`}
                              >
                                {isComparing ? '✓' : 'Comp.'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== 2. ESCALAÇÃO 2D ==================== */}
      {subTab === 'escalacao' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Tactical Pitch (7 cols) */}
          <div className="lg:col-span-7 min-w-0 space-y-3">
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <select
                  value={club.tatica.formacao}
                  onChange={(e) => {
                    const f = e.target.value as FormationName;
                    updateClubTactics(club.id, { formacao: f });
                  }}
                  aria-label="Selecionar formação"
                  className="w-full sm:w-auto min-h-[42px] px-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs sm:text-sm font-bold"
                >
                  {FORMATION_LIST.map((f) => (
                    <option key={f} value={f}>
                      Formação {f}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-[var(--ink-muted)] hidden sm:inline">
                  Arraste ou toque em 2 atletas para inverter posições
                </span>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => autoLineupClub(club.id)}
                  className="flex-1 sm:flex-none min-h-[42px] px-3 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Wand2 className="w-4 h-4 shrink-0" />
                  <span>Auto-Escalar</span>
                </button>
                {onlineMode && (
                  <button
                    type="button"
                    onClick={() => {
                      void confirmClubTactics(club.id);
                    }}
                    className="flex-1 sm:flex-none min-h-[42px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <span>Confirmar escalação</span>
                  </button>
                )}
              </div>
            </div>

            {/* 2D Vertical Broadcast Tactical Pitch */}
            <div
              data-testid="tactical-pitch-2d"
              className="relative w-full aspect-[4/5] max-h-[630px] rounded-2xl overflow-hidden border border-emerald-950/60 shadow-[0_14px_34px_rgba(4,24,12,0.34)] select-none bg-[#0D3A1F]"
            >
              <TacticalPitchBackground variant="full" />

              {/* 11 Interactive Positioned Player Uniform Tokens */}
              {formationDef.slots.map((slot, idx) => {
                const player = starters[idx];
                if (!player) return null;
                const { effective, fit } = getEffectiveOverallInSlot(player, slot.position);
                const isSelected = selectedSwapId === player.id;
                const isDragging = draggingId === player.id;
                const isDropHint =
                  (selectedSwapId !== null && selectedSwapId !== player.id) ||
                  (draggingId !== null && draggingId !== player.id);
                const shortName = player.nome.trim().split(/\s+/).slice(-1)[0];

                return (
                  <motion.button
                    key={slot.index}
                    layout
                    type="button"
                    draggable
                    onDragStart={() => setDraggingId(player.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggingId) swapPlayers(draggingId, player.id);
                      setDraggingId(null);
                    }}
                    onDragEnd={() => setDraggingId(null)}
                    onClick={() => handleTapPlayerOnBoard(player.id)}
                    aria-label={`${player.nome} — ${slot.label} — OVR ${effective}`}
                    aria-pressed={isSelected}
                    style={{
                      left: `${slot.boardX}%`,
                      top: `${slot.boardY}%`,
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group cursor-grab active:cursor-grabbing transition-transform duration-150 focus:outline-none ${
                      isSelected ? 'scale-110 z-20' : isDragging ? 'scale-110 opacity-75 z-20' : 'z-10 hover:scale-105'
                    }`}
                  >
                    <PitchJerseyToken
                      club={club}
                      overall={effective}
                      positionLabel={slot.label}
                      playerShortName={shortName}
                      isGoalkeeper={slot.position === 'GOL'}
                      fit={fit}
                      fitTooltip={
                        fit === 'fora'
                          ? `Fora de posição (${player.posicao} jogando de ${slot.position})`
                          : undefined
                      }
                      isSelected={isSelected}
                      isDropHint={isDropHint}
                    />
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Bench & Swap List (5 cols) */}
          <div className="lg:col-span-5 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">Banco de Reservas ({bench.length})</h2>
              {selectedSwapId && (
                <button
                  type="button"
                  onClick={() => setSelectedSwapId(null)}
                  className="text-xs font-semibold text-amber-600"
                >
                  Cancelar troca
                </button>
              )}
            </div>
            <p className="text-xs text-[var(--ink-muted)]">
              Arraste um reserva para o campo ou toque em dois jogadores para trocar instantaneamente.
            </p>

            <div className="divide-y divide-[var(--border-hairline)] max-h-[500px] overflow-y-auto pr-1">
              {bench.map((p) => {
                const isSelected = selectedSwapId === p.id;
                const unavailable = p.lesaoRodadas > 0 || p.suspensoRodadas > 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    draggable={!unavailable}
                    onDragStart={() => setDraggingId(p.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggingId && !unavailable) swapPlayers(draggingId, p.id);
                      setDraggingId(null);
                    }}
                    onClick={() => !unavailable && handleTapPlayerOnBoard(p.id)}
                    disabled={unavailable}
                    className={`w-full py-2.5 px-2.5 flex items-center justify-between gap-2 text-left rounded-xl transition-colors ${
                      isSelected
                        ? 'bg-[var(--club-primary)]/15 ring-1 ring-[var(--club-primary)]'
                        : 'hover:bg-[var(--surface-subtle)]'
                    } ${unavailable ? 'opacity-45 cursor-not-allowed' : ''}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-display text-sm font-bold w-8 text-[var(--ink-secondary)]">
                        {p.posicao}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{p.nome}</p>
                        <p className="text-[11px] text-[var(--ink-muted)] font-tabular">
                          {unavailable
                            ? p.lesaoRodadas > 0
                              ? `Lesão (${p.lesaoRodadas}r)`
                              : `Suspenso (${p.suspensoRodadas}r)`
                            : `Físico ${p.condicaoFisica}% · Moral ${p.moral}`}
                        </p>
                      </div>
                    </div>
                    <span className="font-tabular text-sm font-extrabold">{p.overall}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 3. ESTRATÉGIA (ESTILO DE JOGO + POSTURA + FORMAÇÃO) ==================== */}
      {subTab === 'estrategia' && (
        <div className="grid lg:grid-cols-2 gap-5">
          {/* Coluna 1: Estilo de jogo (6 estilos + Encaixe XX/99) + Postura Inicial (4 comandos) */}
          <div className="space-y-4">
            {/* Estilo de jogo — inspirado na referência */}
            <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-500/40 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-2xl font-bold">1. Estilo de jogo</h2>
                <span className="font-tabular text-xs font-extrabold px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-900 dark:text-amber-300">
                  Encaixe: {tacticalFit.score}/99
                </span>
              </div>

              <select
                value={club.tatica.modeloJogo}
                onChange={(e) => updateClubTactics(club.id, { modeloJogo: e.target.value as GameModel })}
                aria-label="Estilo de jogo"
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-[var(--surface-card)] border-2 border-amber-500/60 text-sm font-bold text-[var(--ink-primary)]"
              >
                {GAME_MODEL_LIST.map((m) => (
                  <option key={m} value={m}>
                    {GAME_MODEL_INFO[m].titulo}
                  </option>
                ))}
              </select>

              <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                {getSafeGameModelInfo(club.tatica.modeloJogo).resumo}
              </p>

              <p className="text-xs text-[var(--ink-muted)] font-tabular">
                Encaixe: <strong>{tacticalFit.score}/99</strong> ({tacticalFit.label}) · encaixe ruim reduz suas chances.
              </p>

              {/* Quick tap chips for all 6 game styles */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                {GAME_MODEL_LIST.map((m) => {
                  const active = club.tatica.modeloJogo === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => updateClubTactics(club.id, { modeloJogo: m })}
                      className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all text-center ${
                        active
                          ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] border-[var(--club-primary)] shadow-sm'
                          : 'bg-[var(--surface-card)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:border-amber-500/50'
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Postura / Comandos ao Vivo (4 opções em grade 2x2) */}
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-3">
              <h2 className="font-display text-2xl font-bold">2. Postura em Campo</h2>
              <p className="text-xs text-[var(--ink-muted)]">
                Define a altura da linha e a intensidade inicial; você também pode alternar rapidamente durante a partida ao vivo.
              </p>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                {LIVE_POSTURE_LIST.map((p) => {
                  const active = activePosture === p;
                  const Icon =
                    p === 'Atacar' ? Flame : p === 'Equilibrado' ? Target : p === 'Defender' ? Shield : Zap;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => updateClubTactics(club.id, { postura: p })}
                      className={`p-3.5 rounded-xl border text-left transition-all space-y-1 ${
                        active
                          ? 'bg-amber-50 dark:bg-amber-500/20 border-amber-500 text-amber-900 dark:text-amber-200 shadow-sm ring-1 ring-amber-400/50'
                          : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-display text-lg font-extrabold leading-none">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{p}</span>
                      </div>
                      <p className="text-[11px] opacity-80 leading-snug">{LIVE_POSTURE_INFO[p].resumo}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Coluna 2: Formação Tática */}
          <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 space-y-3">
            <h2 className="font-display text-2xl font-bold">3. Formação Tática</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              O posicionamento e o encaixe por setor definem automaticamente o equilíbrio do time.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
              {FORMATION_LIST.map((f) => {
                const active = club.tatica.formacao === f;
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => updateClubTactics(club.id, { formacao: f })}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] border-[var(--club-primary)] shadow-sm'
                        : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)] hover:border-emerald-700/40'
                    }`}
                  >
                    <p className="font-display text-2xl font-extrabold leading-none">{f}</p>
                    <p className={`text-[11px] mt-1.5 leading-snug ${active ? 'text-white/85' : 'text-[var(--ink-muted)]'}`}>
                      {FORMATIONS[f].descricao}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 4. FINANCEIRO & RENOVAÇÕES ==================== */}
      {subTab === 'financeiro' && (
        <div className="space-y-5">
          {/* EA FC 25 Style Financial Summary, Categorized Breakdown, 2 Charts & Ledger */}
          <ClubFinancesSection
            club={club}
            wageBill={wageBill}
            squadCount={squad.length}
            currentRound={state.rodadaAtual}
            seasonYear={state.temporadaAtual}
            config={state.config}
          />

          {/* Expiring Contracts & Renewal */}
          <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5">
            <h2 className="font-display text-2xl font-bold mb-3">
              Contratos a Vencer e Renovação ({expiringContracts.length})
            </h2>
            {expiringContracts.length === 0 ? (
              <p className="text-sm text-[var(--ink-muted)]">
                Todos os atletas estão com contratos longos seguros.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {expiringContracts.slice(0, 10).map((p) => (
                  <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold">
                        {p.nome}{' '}
                        <span className="font-tabular text-xs text-[var(--ink-muted)]">
                          ({p.posicao} · OVR {p.overall})
                        </span>
                      </p>
                      <p className="text-xs text-[var(--ink-secondary)] font-tabular">
                        Vence em {p.fimContrato} · Salário atual {formatBRL(p.salarioMensal, true)}/mês
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openRenewModal(p)}
                      className="min-h-[40px] px-4 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold"
                    >
                      Negociar Renovação
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 5. ESTRUTURA (STAFF, ESTÁDIO, BASE) ==================== */}
      {subTab === 'estrutura' && (
        <div className="grid sm:grid-cols-2 gap-4">
          {(
            [
              {
                key: 'estadioNivel' as keyof ClubInfrastructure,
                titulo: 'Estádio & Arena',
                desc: `Capacidade atual: ${club.capacidadeEstadio.toLocaleString('pt-BR')} lugares. Eleva receita de bilheteria.`,
                icon: 'stadium' as Icon3DName,
              },
              {
                key: 'baseNivel' as keyof ClubInfrastructure,
                titulo: 'Categorias de Base',
                desc: 'Revela jovens talentos Sub-20 com alto potencial a cada virada de temporada.',
                icon: 'base' as Icon3DName,
              },
              {
                key: 'staffNivel' as keyof ClubInfrastructure,
                titulo: 'Comissão Técnica & Staff',
                desc: 'Acelera evolução dos atributos e melhora rendimento tático.',
                icon: 'staff' as Icon3DName,
              },
              {
                key: 'departamentoMedicoNivel' as keyof ClubInfrastructure,
                titulo: 'Departamento Médico & Fisiologia',
                desc: 'Reduz desgaste entre as 2 rodadas diárias e acelera recuperação de lesões.',
                icon: 'medical' as Icon3DName,
              },
            ]
          ).map((item) => {
            const level = club.infra[item.key];
            const cost = level * 10_000_000;
            const maxed = level >= 5;
            return (
              <div
                key={item.key}
                className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-2xl font-bold inline-flex items-center gap-2.5">
                      <Icon3D name={item.icon} size={26} />
                      <span>{item.titulo}</span>
                    </h3>
                    <span className="font-tabular text-sm font-extrabold shrink-0">Nível {level}/5</span>
                  </div>
                  <div className="flex gap-1.5 mt-2.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <div
                        key={n}
                        className={`h-2 flex-1 rounded-full ${
                          n <= level ? 'bg-[var(--club-primary)]' : 'bg-[var(--surface-subtle)]'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-xs text-[var(--ink-secondary)] mt-3 leading-relaxed">{item.desc}</p>
                </div>

                <button
                  type="button"
                  disabled={maxed}
                  onClick={() => {
                    const res = upgradeInfrastructure(club.id, item.key);
                    pushToast({
                      titulo: res.ok ? 'Infraestrutura evoluída!' : 'Não foi possível evoluir',
                      mensagem: res.message,
                      tipo: res.ok ? 'sucesso' : 'alerta',
                    });
                  }}
                  className="w-full min-h-[44px] rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold disabled:opacity-45"
                >
                  {maxed ? 'Nível Máximo Atingido' : `Evoluir para Nível ${level + 1} (${formatBRL(cost, true)})`}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================== 6. TROFÉUS & COMPETIÇÕES (T2+) ==================== */}
      {subTab === 'trofeus' && (
        <ClubTrophiesSection
          club={club}
          temporadaAtual={state.temporadaAtual}
          rodadaAtual={state.rodadaAtual}
          standings={standings}
          allClubs={state.clubs}
          allPlayers={state.players}
        />
      )}

      {/* Side-by-side Player Comparison Modal */}
      <MotionSheetModal
        open={showCompareModal && comparePlayers.length === 2}
        onClose={() => setShowCompareModal(false)}
        title="Comparação Lado a Lado"
        maxWidthClass="max-w-2xl"
      >
        {comparePlayers.length === 2 && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 text-center">
              {comparePlayers.map((p) => (
                <div key={p.id} className="p-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                  <p className="font-display text-2xl font-extrabold">{p.nome}</p>
                  <p className="text-xs text-[var(--ink-muted)] font-tabular">
                    {p.posicao} · OVR {p.overall} · Pot {p.potencial} · {p.idade} anos
                  </p>
                </div>
              ))}
            </div>
            {(
              [
                ['Ritmo', 'ritmo'],
                ['Finalização', 'finalizacao'],
                ['Passe', 'passe'],
                ['Drible', 'drible'],
                ['Defesa', 'defesa'],
                ['Físico', 'fisico'],
                ['Goleiro', 'goleiro'],
              ] as const
            ).map(([label, key]) => {
              const a = comparePlayers[0].atributos[key];
              const b = comparePlayers[1].atributos[key];
              return (
                <div key={key} className="grid grid-cols-3 items-center text-xs gap-2">
                  <span className={`text-right font-tabular font-bold ${a > b ? 'text-emerald-600' : ''}`}>{a}</span>
                  <span className="text-center text-[var(--ink-muted)] font-semibold">{label}</span>
                  <span className={`text-left font-tabular font-bold ${b > a ? 'text-emerald-600' : ''}`}>{b}</span>
                </div>
              );
            })}
          </div>
        )}
      </MotionSheetModal>

      {/* Contract Renewal Negotiation Modal */}
      <MotionSheetModal
        open={!!renewPlayer}
        onClose={() => setRenewPlayer(null)}
        title={renewPlayer ? `Renovar com ${renewPlayer.nome}` : 'Renovação'}
        subtitle={renewPlayer ? `Salário atual: ${formatBRL(renewPlayer.salarioMensal, true)}/mês · Vence ${renewPlayer.fimContrato}` : ''}
      >
        {renewPlayer && (
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-semibold">Novo Salário Mensal</span>
                <span className="font-tabular font-bold text-emerald-700 dark:text-emerald-400">
                  {formatBRL(offerSalary)}
                </span>
              </div>
              <input
                type="range"
                min={Math.round(renewPlayer.salarioMensal * 0.8)}
                max={Math.round(renewPlayer.salarioMensal * 1.8)}
                step={10_000}
                value={offerSalary}
                onChange={(e) => setOfferSalary(Number(e.target.value))}
                className="w-full accent-emerald-700"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold">Extensão do Contrato: +{offerYears} anos</span>
              <div className="grid grid-cols-4 gap-2">
                {[1, 2, 3, 4].map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => setOfferYears(y)}
                    className={`min-h-[40px] rounded-xl text-xs font-bold border ${
                      offerYears === y
                        ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] border-[var(--club-primary)]'
                        : 'border-[var(--border-hairline)]'
                    }`}
                  >
                    +{y} {y === 1 ? 'ano' : 'anos'}
                  </button>
                ))}
              </div>
            </label>

            <button
              type="button"
              onClick={handleConfirmRenew}
              className="w-full min-h-[46px] rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-sm font-bold"
            >
              Enviar Proposta de Renovação
            </button>
          </div>
        )}
      </MotionSheetModal>
    </div>
  );
};
