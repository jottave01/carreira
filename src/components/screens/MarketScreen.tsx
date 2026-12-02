import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Filter,
  Handshake,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { useCareer } from '../../store/CareerContext';
import { getEffectiveAuctionForDisplay } from '../../online/deterministicBotAuctions';
import { useEffectiveClockNow } from '../../online/useServerClock';
import { isOnlineMode } from '../../services/supabaseClient';
import { Player, Position } from '../../types/domain';
import { FifaPlayerCard } from '../ui/FifaPlayerCard';
import { ClubCrest } from '../ui/ClubCrest';
import { Icon3D } from '../ui/Icon3D';
import {
  AuctionCountdownRing,
  LottieCelebration,
  MotionSheetModal,
} from '../../motion/components';
import { formatBRL } from '../../design/tokens';
import { MOTION_SPRINGS } from '../../motion/tokens';
import { getTransferDifficultyProfile } from '../../engine/transferNegotiation';
import { filterClubTransferHistory } from '../../engine/notifications';

const PROPOSAL_STEP_BRL = 500_000;

function parseCurrencyDigits(raw: string): number {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return 0;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatInputDigits(val: number): string {
  return Math.max(0, Math.round(val)).toLocaleString('pt-BR');
}

type MarketTab = 'explorar' | 'leiloes' | 'ofertas' | 'historico';

export const MarketScreen: React.FC = () => {
  const {
    state,
    userClub,
    placeTransferBid,
    simulateBotBidOnAuction,
    closeDueAuctionIfNeeded,
    acceptIncomingOffer,
    rejectIncomingOffer,
    counterIncomingOffer,
    newlySignedPlayer,
    clearNewlySignedPlayer,
    pushToast,
  } = useCareer();

  const [tab, setTab] = useState<MarketTab>('explorar');
  const effectiveClockNowMs = useEffectiveClockNow(state.clockNowMs);
  const [search, setSearch] = useState('');
  const [posFilter, setPosFilter] = useState<'ALL' | Position>('ALL');
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const [clubFilter, setClubFilter] = useState<string>('ALL');
  const [minOvr, setMinOvr] = useState(58);
  const [maxAge, setMaxAge] = useState(42);
  const [maxPriceM, setMaxPriceM] = useState(1000);
  const [showFilters, setShowFilters] = useState(false);
  const [visibleCount, setVisibleCount] = useState(24);

  // Bid Modal State
  const [bidTarget, setBidTarget] = useState<Player | null>(null);
  const [bidFee, setBidFee] = useState(0);
  const [bidSalary, setBidSalary] = useState(0);
  const [bidYears, setBidYears] = useState(3);

  // Inline Counter-Offer State
  const [counterOfferId, setCounterOfferId] = useState<string | null>(null);
  const [counterOfferAmount, setCounterOfferAmount] = useState(0);

  const allMarketCandidates = useMemo(() => {
    const humanClubIds = new Set(
      state.clubs.filter((c) => c.ownerId !== null).map((c) => c.id)
    );
    const rivalSerieA = state.players.filter(
      (p) => p.clubeId !== userClub?.id && (!p.clubeId || !humanClubIds.has(p.clubeId))
    );
    return [...state.marketPool, ...rivalSerieA];
  }, [state.marketPool, state.players, state.clubs, userClub?.id]);

  const leagues = useMemo(() => {
    const order = [
      'Inglaterra · Premier League',
      'Espanha · LaLiga',
      'Itália · Serie A',
      'Alemanha · Bundesliga',
      'França · Ligue 1',
      'Brasileirão Série A',
      'Argentina · Liga Profesional',
      'Uruguai · Primera División',
      'Paraguai · Primera División',
    ];
    const set = new Set<string>();
    allMarketCandidates.forEach((p) => {
      if (p.ligaOrigem) set.add(p.ligaOrigem);
    });
    return Array.from(set).sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [allMarketCandidates]);

  const clubsInSelectedLeague = useMemo(() => {
    const set = new Set<string>();
    allMarketCandidates.forEach((p) => {
      if (leagueFilter === 'ALL' || p.ligaOrigem === leagueFilter) {
        if (p.clubeAtualNome) set.add(p.clubeAtualNome);
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allMarketCandidates, leagueFilter]);

  const filteredAllPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allMarketCandidates
      .filter((p) => {
        if (
          q &&
          !p.nome.toLowerCase().includes(q) &&
          !(p.clubeAtualNome ?? '').toLowerCase().includes(q) &&
          !p.nacionalidade.toLowerCase().includes(q) &&
          !(p.ligaOrigem ?? '').toLowerCase().includes(q)
        ) {
          return false;
        }
        if (posFilter !== 'ALL' && p.posicao !== posFilter) return false;
        if (leagueFilter !== 'ALL' && p.ligaOrigem !== leagueFilter) return false;
        if (clubFilter !== 'ALL' && p.clubeAtualNome !== clubFilter) return false;
        if (p.overall < minOvr) return false;
        if (p.idade > maxAge) return false;
        if (maxPriceM < 1000 && p.valorMercado > maxPriceM * 1_000_000) return false;
        return true;
      })
      .sort((a, b) => b.overall - a.overall || b.potencial - a.potencial);
  }, [allMarketCandidates, search, posFilter, leagueFilter, clubFilter, minOvr, maxAge, maxPriceM]);

  const filteredPlayers = useMemo(
    () => filteredAllPlayers.slice(0, visibleCount),
    [filteredAllPlayers, visibleCount]
  );

  const onlineMode = isOnlineMode();
  const activeAuctions = useMemo(() => {
    const active = state.auctions.filter((a) => a.status === 'ativo');
    if (!onlineMode) return active;
    return active.map((a) =>
      getEffectiveAuctionForDisplay(a, state.clubs, effectiveClockNowMs)
    );
  }, [state.auctions, state.clubs, effectiveClockNowMs, onlineMode]);

  useEffect(() => {
    if (!onlineMode) return;
    for (const auc of state.auctions) {
      if (auc.status === 'ativo' && effectiveClockNowMs >= auc.encerraEm) {
        closeDueAuctionIfNeeded(auc.id);
      }
    }
  }, [onlineMode, state.auctions, effectiveClockNowMs, closeDueAuctionIfNeeded]);

  const pendingOffers = useMemo(
    () =>
      userClub
        ? (state.incomingOffers ?? []).filter(
            (o) =>
              o.status === 'pendente' &&
              (o.playerSnapshot.clubeId === userClub.id ||
                state.players.some((p) => p.id === o.playerId && p.clubeId === userClub.id))
          )
        : [],
    [state.incomingOffers, state.players, userClub]
  );

  const myClubTransfers = useMemo(
    () => filterClubTransferHistory(state.transfers, userClub),
    [state.transfers, userClub]
  );

  const openBidModal = (player: Player) => {
    const existing = activeAuctions.find((a) => a.playerId === player.id);
    const suggestedFee = existing
      ? Math.round((existing.lanceAtual.valorTransferencia + PROPOSAL_STEP_BRL) / 100_000) * 100_000
      : player.valorMercado;
    setBidTarget(player);
    setBidFee(suggestedFee);
    setBidSalary(Math.round((player.salarioMensal * 1.05) / 5_000) * 5_000);
    setBidYears(3);
  };

  const transferDiffProfile = getTransferDifficultyProfile(state.config.dificuldadeContratacao);

  const handleSubmitBid = () => {
    if (!bidTarget) return;
    const res = placeTransferBid(bidTarget.id, bidFee, bidSalary, bidYears);
    pushToast({
      titulo: res.ok ? 'Proposta enviada!' : 'Proposta recusada',
      mensagem: res.message,
      tipo: res.ok ? 'sucesso' : 'alerta',
    });
    if (res.ok) {
      setBidTarget(null);
      setTab('leiloes');
    }
  };

  const freeCash = userClub ? userClub.caixa - userClub.caixaReservado : 0;

  return (
    <div className="space-y-5 min-w-0 max-w-full overflow-x-hidden">
      {/* Market Header */}
      <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0 max-w-full overflow-hidden">
        <div className="min-w-0">
          <h1 className="font-display text-3xl font-extrabold leading-none">Mercado &amp; Leilões</h1>
          <p className="text-xs text-[var(--ink-muted)] mt-1">
            5 Grandes Ligas Europeias (todos os elencos) · Argentina · Uruguai · Paraguai · Série A 2026
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="text-[var(--ink-muted)] block">Caixa Livre</span>
            <span className="font-tabular text-base font-extrabold text-emerald-700 dark:text-emerald-400">
              {formatBRL(freeCash, true)}
            </span>
          </div>
          {userClub && userClub.caixaReservado > 0 && (
            <div>
              <span className="text-[var(--ink-muted)] block">Reservado em Leilão</span>
              <span className="font-tabular text-base font-bold text-amber-600">
                {formatBRL(userClub.caixaReservado, true)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Organized, Clearly Visible Filter Tabs (No horizontal scroll) */}
      <div
        role="tablist"
        aria-label="Filtros do mercado"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 min-w-0 max-w-full"
      >
        {(
          [
            { id: 'explorar', label: 'Explorar', count: allMarketCandidates.length, icon: 'market' as const },
            { id: 'leiloes', label: 'Leilões', count: activeAuctions.length, icon: 'gavel' as const },
            { id: 'ofertas', label: 'Ofertas', count: pendingOffers.length, icon: 'banknote' as const },
            { id: 'historico', label: 'Histórico', count: myClubTransfers.length, icon: 'history' as const },
          ] as const
        ).map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={active}
              onClick={() => setTab(t.id)}
              className={`min-h-[48px] px-3.5 py-2 rounded-2xl border text-xs sm:text-[13px] font-bold inline-flex items-center justify-between gap-2 transition-all cursor-pointer ${
                active
                  ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] border-transparent shadow-sm'
                  : 'bg-[var(--surface-card)] border-[var(--border-hairline)] text-[var(--ink-primary)] hover:border-[var(--club-accent)]/50 hover:bg-[var(--surface-subtle)] shadow-2xs'
              }`}
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <Icon3D name={t.icon} size={19} active={active} />
                <span className="truncate">{t.label}</span>
              </span>
              <span
                className={`font-tabular text-[11px] font-extrabold px-2 py-0.5 rounded-lg leading-none shrink-0 ${
                  active
                    ? 'bg-white/20 text-[var(--club-contrast)]'
                    : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] border border-[var(--border-hairline)]'
                }`}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* ==================== EXPLORAR ==================== */}
      {tab === 'explorar' && (
        <div className="space-y-4 overflow-x-hidden min-w-0 max-w-full">
          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 min-w-0 max-w-full">
            <div className="relative flex-1 min-w-0 w-full">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setVisibleCount(24);
                }}
                placeholder="Buscar jogador, clube, liga ou país..."
                aria-label="Buscar jogador no mercado"
                className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-sm"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch gap-2.5 w-full lg:w-auto min-w-0">
              <select
                value={posFilter}
                onChange={(e) => {
                  setPosFilter(e.target.value as 'ALL' | Position);
                  setVisibleCount(24);
                }}
                aria-label="Filtrar posição"
                className="w-full sm:w-auto min-w-0 min-h-[44px] px-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-semibold"
              >
                <option value="ALL">Posição: Todas</option>
                {(['GOL', 'ZAG', 'LD', 'LE', 'VOL', 'MC', 'MEI', 'PE', 'PD', 'ATA'] as Position[]).map((pos) => (
                  <option key={pos} value={pos}>{pos}</option>
                ))}
              </select>

              <select
                value={leagueFilter}
                onChange={(e) => {
                  setLeagueFilter(e.target.value);
                  setClubFilter('ALL');
                  setVisibleCount(24);
                }}
                aria-label="Filtrar liga"
                className="w-full sm:w-auto min-w-0 max-w-full min-h-[44px] px-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-semibold truncate"
              >
                <option value="ALL">Liga: Todas</option>
                {leagues.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>

              <select
                value={clubFilter}
                onChange={(e) => {
                  setClubFilter(e.target.value);
                  setVisibleCount(24);
                }}
                aria-label="Filtrar clube"
                className="w-full sm:w-auto min-w-0 sm:max-w-[210px] min-h-[44px] px-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-semibold truncate"
              >
                <option value="ALL">Clube: Todos ({clubsInSelectedLeague.length})</option>
                {clubsInSelectedLeague.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setShowFilters((s) => !s)}
                className={`w-full sm:w-auto min-w-0 min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-between gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                  showFilters
                    ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] border-[var(--club-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <span className="truncate">Filtros</span>
                <Filter className="w-3.5 h-3.5 shrink-0 opacity-80" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end text-xs">
            <p className="text-[var(--ink-muted)] font-tabular">
              Exibindo <strong>{filteredPlayers.length}</strong> de <strong>{filteredAllPlayers.length}</strong> jogadores
            </p>
          </div>

          {showFilters && (
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 grid sm:grid-cols-3 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-semibold">OVR Mínimo: <strong className="font-tabular">{minOvr}</strong></span>
                <input type="range" min={58} max={90} value={minOvr} onChange={(e) => setMinOvr(Number(e.target.value))} className="w-full accent-emerald-700" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Idade Máxima: <strong className="font-tabular">{maxAge} anos</strong></span>
                <input type="range" min={18} max={42} value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))} className="w-full accent-emerald-700" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">
                  Preço Máx.: <strong className="font-tabular">{maxPriceM >= 1000 ? 'Sem limite' : `R$ ${maxPriceM} mi`}</strong>
                </span>
                <input type="range" min={5} max={1000} step={5} value={maxPriceM} onChange={(e) => setMaxPriceM(Number(e.target.value))} className="w-full accent-emerald-700" />
              </label>
            </div>
          )}

          {filteredPlayers.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] py-12 text-center text-sm text-[var(--ink-muted)]">
              Nenhum jogador encontrado com esses filtros.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap justify-center sm:grid sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4 sm:justify-items-center min-w-0 max-w-full">
                {filteredPlayers.map((p) => {
                  const inAuction = activeAuctions.some((a) => a.playerId === p.id);
                  return (
                    <div key={p.id} className="relative w-full max-w-[238px] min-w-0">
                      <FifaPlayerCard
                        player={p}
                        actionLabel={inAuction ? 'Dar Lance' : 'Proposta'}
                        onAction={openBidModal}
                      />
                    </div>
                  );
                })}
              </div>

              {filteredAllPlayers.length > visibleCount && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + 24)}
                    className="min-h-[44px] px-6 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] text-xs font-bold transition-colors"
                  >
                    Carregar mais jogadores ({filteredAllPlayers.length - visibleCount} restantes)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== LEILÕES ATIVOS ==================== */}
      {tab === 'leiloes' && (
        <div className="space-y-4 overflow-x-hidden min-w-0 max-w-full">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--ink-secondary)]">
              Leilões duram {state.config.duracaoLeilaoHoras}h em tempo real com extensão anti-snipe de +{state.config.antiSnipeMinutos} min nos últimos minutos. Todas as ofertas feitas por bots e jogadores na janela aberta aparecem aqui sincronizadas para disputa.
            </p>
          </div>

          {activeAuctions.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] py-12 text-center space-y-2.5">
              <div className="flex justify-center">
                <Icon3D name="gavel" size={38} />
              </div>
              <p className="text-sm font-semibold">Nenhum leilão ativo no momento</p>
              <p className="text-xs text-[var(--ink-muted)]">
                Envie uma proposta na aba Explorar para abrir um leilão público.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap lg:grid lg:grid-cols-2 gap-4 min-w-0 max-w-full">
              {activeAuctions.map((auc) => {
                const remainingMs = Math.max(0, auc.encerraEm - effectiveClockNowMs);
                const totalMs = state.config.duracaoLeilaoHoras * 3600_000;
                const isUrgent = remainingMs <= state.config.antiSnipeMinutos * 60_000;
                const amLeading = userClub && auc.lanceAtual.clubId === userClub.id;

                return (
                  <motion.div
                    key={auc.id}
                    layout
                    className={`w-full min-w-0 max-w-full overflow-hidden rounded-2xl bg-[var(--surface-card)] border p-4 sm:p-5 space-y-4 ${
                      isUrgent ? 'border-red-500/60 shadow-md' : 'border-[var(--border-hairline)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                      <div>
                        <p className="text-xs text-[var(--ink-muted)]">
                          {auc.playerSnapshot.ligaOrigem ?? 'Mercado'} · {auc.playerSnapshot.clubeAtualNome}
                        </p>
                        <h3 className="font-display text-2xl font-extrabold leading-tight mt-0.5">
                          {auc.playerSnapshot.nome}{' '}
                          <span className="font-tabular text-base text-[var(--ink-secondary)]">
                            ({auc.playerSnapshot.posicao} · {auc.playerSnapshot.overall})
                          </span>
                        </h3>
                        {auc.extensoesAntiSnipe > 0 && (
                          <p className="text-[11px] font-bold text-amber-600 mt-0.5">
                            Anti-snipe ativado {auc.extensoesAntiSnipe}x
                          </p>
                        )}
                      </div>

                      <AuctionCountdownRing
                        remainingMs={remainingMs}
                        totalMs={totalMs}
                        isUrgent={isUrgent}
                        size={62}
                      />
                    </div>

                    {/* Current Leader Box */}
                    <motion.div
                      key={auc.lanceAtual.id}
                      initial={{ scale: 0.97, opacity: 0.6 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 min-w-0 ${
                        amLeading
                          ? 'bg-emerald-500/10 border-emerald-600/30'
                          : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="text-[11px] text-[var(--ink-muted)] block">
                          Lance Líder · {auc.lanceAtual.clubName} ({auc.lanceAtual.ownerName})
                        </span>
                        <span className="font-display text-2xl font-extrabold font-tabular">
                          {formatBRL(auc.lanceAtual.valorTransferencia, true)}
                        </span>
                        <span className="text-xs text-[var(--ink-secondary)] ml-2 font-tabular">
                          Salário {formatBRL(auc.lanceAtual.salarioMensal, true)}/mês · {auc.lanceAtual.duracaoAnos}a
                        </span>
                      </div>
                      <span
                        className={`text-xs font-bold ${
                          amLeading ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'
                        }`}
                      >
                        {amLeading ? 'Você lidera' : 'Superado'}
                      </span>
                    </motion.div>

                    {/* Recent Bid History */}
                    <div className="space-y-1 max-h-24 overflow-y-auto text-xs">
                      {auc.lances.slice(0, 4).map((b) => (
                        <div key={b.id} className="flex justify-between text-[var(--ink-secondary)]">
                          <span>
                            {b.clubName} ({b.ownerName})
                          </span>
                          <span className="font-tabular font-semibold">{formatBRL(b.valorTransferencia, true)}</span>
                        </div>
                      ))}
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openBidModal(auc.playerSnapshot)}
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold"
                      >
                        {amLeading ? 'Aumentar Meu Lance' : 'Cobrir Lance'}
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== OFERTAS RECEBIDAS (CHEGAM NATURALMENTE EM SEGUNDO PLANO) ==================== */}
      {tab === 'ofertas' && (
        <div className="space-y-4 min-w-0 max-w-full overflow-x-hidden">
          {pendingOffers.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] py-12 px-4 text-center space-y-2.5">
              <div className="flex justify-center">
                <Icon3D name="inbox" size={40} />
              </div>
              <p className="text-sm font-semibold">Nenhuma proposta pendente agora</p>
              <p className="text-xs text-[var(--ink-muted)] max-w-md mx-auto leading-relaxed">
                Quando algum clube enviar uma proposta por atletas do seu elenco, ela aparecerá aqui.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap lg:grid lg:grid-cols-2 gap-3.5 min-w-0 max-w-full">
              {pendingOffers.map((offer) => {
                const isCounterOpen = counterOfferId === offer.id;
                const defaultCounter =
                  Math.round((offer.valorOferta * 1.08) / 100_000) * 100_000;
                const activeCounterValue = isCounterOpen ? counterOfferAmount : defaultCounter;
                const pctAbove = Math.round(
                  ((activeCounterValue - offer.valorOferta) / Math.max(1, offer.valorOferta)) * 100
                );
                const wasBumped =
                  offer.valorInicial !== undefined && offer.valorOferta > offer.valorInicial;
                const usedCounter = (offer.contraPropostasUsadas ?? 0) > 0;

                const chanceBadge =
                  pctAbove <= 0
                    ? { label: 'Aceitação imediata', cls: 'text-emerald-700 dark:text-emerald-400' }
                    : pctAbove <= (usedCounter ? 6 : 12)
                      ? { label: `+${pctAbove}% · Alta chance de aceite`, cls: 'text-emerald-700 dark:text-emerald-400' }
                      : pctAbove <= 25 && !usedCounter
                        ? { label: `+${pctAbove}% · Pode gerar contraproposta`, cls: 'text-amber-600 dark:text-amber-400' }
                        : { label: `+${pctAbove}% · Alto risco de desistência`, cls: 'text-rose-600 dark:text-rose-400' };

                return (
                  <div
                    key={offer.id}
                    data-testid={`incoming-offer-${offer.id}`}
                    className="min-w-0 w-full max-w-full overflow-hidden rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3.5 sm:p-5 space-y-3.5 shadow-sm"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="shrink-0 pt-0.5">
                        <ClubCrest
                          slug={offer.buyerClubSlug}
                          clubId={offer.buyerClubId}
                          name={offer.buyerClubName}
                          league={offer.buyerLeague}
                          cor1={offer.buyerCor1}
                          cor2={offer.buyerCor2}
                          size={40}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] text-[var(--ink-muted)] truncate">{offer.buyerLeague}</p>
                        <h3 className="font-display text-lg sm:text-xl font-extrabold leading-snug break-words">
                          {offer.buyerClubName} quer {offer.playerSnapshot.nome}
                        </h3>
                        <p className="text-[11px] sm:text-xs text-[var(--ink-secondary)] font-tabular mt-0.5 leading-snug">
                          {offer.playerSnapshot.posicao} · OVR {offer.playerSnapshot.overall} · {offer.playerSnapshot.idade} anos · Valor {formatBRL(offer.playerSnapshot.valorMercado, true)}
                        </p>
                      </div>
                    </div>

                    {offer.respostaNota && (
                      <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 font-medium leading-snug">
                        {offer.respostaNota}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 min-w-0">
                      <div className="p-2.5 sm:p-3 rounded-xl bg-emerald-500/10 border border-emerald-600/25 min-w-0 overflow-hidden">
                        <span className="text-[11px] text-[var(--ink-muted)] block truncate">
                          {wasBumped ? 'Oferta Atualizada' : 'Entrada no Caixa'}
                        </span>
                        <span className="font-display text-base sm:text-2xl font-extrabold font-tabular text-emerald-700 dark:text-emerald-400 block mt-0.5 truncate">
                          +{formatBRL(offer.valorOferta, true)}
                        </span>
                        {wasBumped && offer.valorInicial && (
                          <span className="text-[10px] font-tabular text-[var(--ink-muted)] line-through block">
                            Inicial: {formatBRL(offer.valorInicial, true)}
                          </span>
                        )}
                      </div>
                      <div className="p-2.5 sm:p-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] min-w-0 overflow-hidden">
                        <span className="text-[11px] text-[var(--ink-muted)] block truncate">Alívio na Folha</span>
                        <span className="font-display text-base sm:text-2xl font-extrabold font-tabular text-[var(--ink-primary)] block mt-0.5 truncate">
                          -{formatBRL(offer.alivioFolhaMensal, true)}
                        </span>
                        <span className="text-[10px] text-[var(--ink-muted)] block">/mês</span>
                      </div>
                    </div>

                    {isCounterOpen && (
                      <div
                        data-testid={`counter-offer-panel-${offer.id}`}
                        className="rounded-xl bg-[var(--surface-subtle)]/80 border border-[var(--border-hairline)] p-3 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[var(--ink-primary)]">
                            Sua Contra-Proposta
                          </span>
                          <span className={`font-bold font-tabular text-[11px] ${chanceBadge.cls}`}>
                            {chanceBadge.label}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCounterOfferAmount((v) =>
                                Math.max(offer.valorOferta + 100_000, v - PROPOSAL_STEP_BRL)
                              )
                            }
                            aria-label="Diminuir contra-proposta"
                            className="min-h-[38px] px-2.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-bold font-tabular hover:bg-[var(--surface-subtle)]"
                          >
                            -500m
                          </button>
                          <div className="relative flex-1 min-w-0">
                            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--ink-muted)]">
                              R$
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              aria-label="Valor da contra-proposta em reais"
                              value={formatInputDigits(counterOfferAmount)}
                              onChange={(e) => setCounterOfferAmount(parseCurrencyDigits(e.target.value))}
                              className="w-full min-h-[38px] pl-8 pr-2.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] font-tabular text-xs sm:text-sm font-extrabold text-right text-[var(--ink-primary)]"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => setCounterOfferAmount((v) => v + PROPOSAL_STEP_BRL)}
                            aria-label="Aumentar contra-proposta"
                            className="min-h-[38px] px-2.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-bold font-tabular hover:bg-[var(--surface-subtle)]"
                          >
                            +500m
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          {[5, 10, 15].map((pct) => {
                            const suggested =
                              Math.round((offer.valorOferta * (1 + pct / 100)) / 100_000) * 100_000;
                            return (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => setCounterOfferAmount(suggested)}
                                className="min-h-[32px] rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[11px] font-bold font-tabular hover:border-[var(--club-accent)]"
                              >
                                +{pct}% ({formatBRL(suggested, true)})
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            data-testid={`send-counter-offer-${offer.id}`}
                            onClick={() => {
                              const res = counterIncomingOffer(offer.id, counterOfferAmount);
                              pushToast({
                                titulo:
                                  res.outcome === 'accepted'
                                    ? 'Contra-proposta aceita!'
                                    : res.outcome === 'countered'
                                      ? 'Clube respondeu!'
                                      : 'Negociação encerrada',
                                mensagem: res.message,
                                tipo:
                                  res.outcome === 'accepted'
                                    ? 'sucesso'
                                    : res.outcome === 'countered'
                                      ? 'info'
                                      : 'alerta',
                              });
                              setCounterOfferId(null);
                            }}
                            className="flex-1 min-h-[40px] px-3 rounded-lg bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-extrabold cursor-pointer"
                          >
                            Enviar ({formatBRL(counterOfferAmount, true)})
                          </button>
                          <button
                            type="button"
                            onClick={() => setCounterOfferId(null)}
                            className="min-h-[40px] px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] text-xs font-semibold"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          const res = acceptIncomingOffer(offer.id);
                          pushToast({
                            titulo: res.ok ? 'Venda concluída!' : 'Não foi possível vender',
                            mensagem: res.message,
                            tipo: res.ok ? 'sucesso' : 'alerta',
                          });
                        }}
                        className="min-w-0 min-h-[44px] px-2 sm:px-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Aceitar</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`open-counter-offer-${offer.id}`}
                        onClick={() => {
                          if (isCounterOpen) {
                            setCounterOfferId(null);
                          } else {
                            setCounterOfferId(offer.id);
                            setCounterOfferAmount(defaultCounter);
                          }
                        }}
                        className="min-w-0 min-h-[44px] px-2 sm:px-3 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <Handshake className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Contra-Proposta</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          rejectIncomingOffer(offer.id);
                          pushToast({
                            titulo: 'Oferta recusada',
                            mensagem: `Você manteve ${offer.playerSnapshot.nome} no elenco.`,
                            tipo: 'info',
                          });
                        }}
                        className="min-w-0 min-h-[44px] px-2 sm:px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] hover:bg-[var(--surface-subtle)] text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Recusar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== HISTÓRICO DE TRANSFERÊNCIAS ==================== */}
      {tab === 'historico' && (
        <div
          data-testid="club-transfer-history-panel"
          className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 overflow-x-hidden min-w-0 max-w-full"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-w-0">
            <div className="min-w-0">
              <h2 className="font-display text-xl sm:text-2xl font-bold inline-flex items-center gap-2 leading-tight">
                <Icon3D name="history" size={22} />
                <span className="break-words">
                  {userClub ? `Histórico de Transferências · ${userClub.nomeCurto}` : 'Histórico de Transferências'}
                </span>
              </h2>
              <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                Contratações e vendas de outros clubes aparecem em Notícias da Liga no Início.
              </p>
            </div>
          </div>

          {myClubTransfers.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)] py-6 text-center">
              Nenhuma transferência concluída pelo {userClub ? userClub.nomeCurto : 'seu clube'} ainda.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] min-w-0 max-w-full">
              {myClubTransfers.map((tr) => {
                const isArrival =
                  !!userClub &&
                  (tr.destinoClubId === userClub.id ||
                    tr.destinoNome.toLowerCase() === userClub.nomeCurto.toLowerCase());
                return (
                  <div
                    key={tr.id}
                    data-testid="club-transfer-history-item"
                    className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0 max-w-full"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                            isArrival
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {isArrival ? 'Contratação' : 'Venda'}
                        </span>
                        <p className="font-bold text-sm text-[var(--ink-primary)] break-words">
                          {tr.playerName}{' '}
                          <span className="font-tabular text-xs text-[var(--ink-muted)]">
                            ({tr.posicao} · OVR {tr.playerOverall})
                          </span>
                        </p>
                      </div>
                      <p className="text-[var(--ink-secondary)] mt-0.5 break-words">
                        {tr.origemNome} → <strong>{tr.destinoNome}</strong> · T{tr.temporada} R{tr.rodada}
                      </p>
                    </div>
                    <div className="text-right font-tabular shrink-0">
                      <p className="font-bold text-emerald-700 dark:text-emerald-400">{formatBRL(tr.valor, true)}</p>
                      <p className="text-[11px] text-[var(--ink-muted)]">{formatBRL(tr.salarioMensal, true)}/mês</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Bid / Proposal Sheet Modal */}
      <MotionSheetModal
        open={!!bidTarget}
        onClose={() => setBidTarget(null)}
        title={bidTarget ? `Proposta por ${bidTarget.nome}` : 'Proposta'}
        subtitle={
          bidTarget
            ? `${bidTarget.posicao} · OVR ${bidTarget.overall}${bidTarget.faseAtual ? ` · Fase: ${bidTarget.faseAtual}` : ''} · Valor ${formatBRL(bidTarget.valorMercado, true)}`
            : ''
        }
      >
        {bidTarget && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="text-[var(--ink-muted)] block">Seu Caixa Livre</span>
                <span className="font-tabular font-extrabold text-emerald-700 dark:text-emerald-400">
                  {formatBRL(freeCash, true)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[var(--ink-muted)] block">Dificuldade de Contratação</span>
                <span className="font-semibold text-[var(--ink-primary)]">
                  {transferDiffProfile.label}
                </span>
              </div>
            </div>

            {/* Valor da Transferência: campo amplo de digitação livre + setas dedicadas de -500 mil / +500 mil */}
            <div className="rounded-2xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="bid-fee-input" className="font-bold text-[var(--ink-primary)]">
                  Valor da Proposta
                </label>
                <span className="font-tabular font-extrabold text-emerald-700 dark:text-emerald-400">
                  {formatBRL(bidFee, true)}
                </span>
              </div>
              <div className="relative w-full">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[var(--ink-muted)]">
                  R$
                </span>
                <input
                  id="bid-fee-input"
                  data-testid="bid-fee-input"
                  type="text"
                  inputMode="numeric"
                  value={formatInputDigits(bidFee)}
                  onChange={(e) => setBidFee(parseCurrencyDigits(e.target.value))}
                  aria-label="Valor da Proposta em reais"
                  className="w-full min-h-[50px] pl-11 pr-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] font-tabular text-base sm:text-lg font-extrabold text-right tracking-tight text-[var(--ink-primary)] focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBidFee((v) => Math.max(0, v - PROPOSAL_STEP_BRL))}
                  aria-label="Diminuir valor da proposta em 500 mil"
                  data-testid="bid-fee-dec"
                  className="min-h-[40px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-subtle)] inline-flex items-center justify-center gap-1.5 text-xs font-bold transition-colors"
                >
                  <ChevronDown className="w-4 h-4 text-rose-500" />
                  <span className="font-tabular">-500 mil</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBidFee((v) => v + PROPOSAL_STEP_BRL)}
                  aria-label="Aumentar valor da proposta em 500 mil"
                  data-testid="bid-fee-inc"
                  className="min-h-[40px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-subtle)] inline-flex items-center justify-center gap-1.5 text-xs font-bold transition-colors"
                >
                  <ChevronUp className="w-4 h-4 text-emerald-600" />
                  <span className="font-tabular">+500 mil</span>
                </button>
              </div>
            </div>

            {/* Salário Mensal: campo amplo de digitação livre + setas dedicadas de -500 mil / +500 mil */}
            <div className="rounded-2xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="bid-salary-input" className="font-bold text-[var(--ink-primary)]">
                  Salário Mensal Oferecido
                </label>
                <span className="font-tabular font-extrabold text-[var(--ink-primary)]">
                  {formatBRL(bidSalary, true)}/mês
                </span>
              </div>
              <div className="relative w-full">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[var(--ink-muted)]">
                  R$
                </span>
                <input
                  id="bid-salary-input"
                  data-testid="bid-salary-input"
                  type="text"
                  inputMode="numeric"
                  value={formatInputDigits(bidSalary)}
                  onChange={(e) => setBidSalary(parseCurrencyDigits(e.target.value))}
                  aria-label="Salário Mensal Oferecido em reais"
                  className="w-full min-h-[50px] pl-11 pr-4 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] font-tabular text-base sm:text-lg font-extrabold text-right tracking-tight text-[var(--ink-primary)] focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBidSalary((v) => Math.max(50_000, v - PROPOSAL_STEP_BRL))}
                  aria-label="Diminuir salário mensal em 500 mil"
                  data-testid="bid-salary-dec"
                  className="min-h-[40px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-subtle)] inline-flex items-center justify-center gap-1.5 text-xs font-bold transition-colors"
                >
                  <ChevronDown className="w-4 h-4 text-rose-500" />
                  <span className="font-tabular">-500 mil</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBidSalary((v) => v + PROPOSAL_STEP_BRL)}
                  aria-label="Aumentar salário mensal em 500 mil"
                  data-testid="bid-salary-inc"
                  className="min-h-[40px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-subtle)] inline-flex items-center justify-center gap-1.5 text-xs font-bold transition-colors"
                >
                  <ChevronUp className="w-4 h-4 text-emerald-600" />
                  <span className="font-tabular">+500 mil</span>
                </button>
              </div>
              <p className="text-[11px] text-[var(--ink-muted)] leading-snug">
                Salário atual de referência: <strong className="font-tabular text-[var(--ink-secondary)]">{formatBRL(bidTarget.salarioMensal, true)}/mês</strong>. Um salário mais forte pode convencer o atleta mesmo com taxa um pouco menor.
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold block">Duração do Contrato</span>
              <div className="grid grid-cols-4 gap-2">
                {[2, 3, 4, 5].map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => setBidYears(y)}
                    className={`min-h-[42px] rounded-xl text-xs font-bold border transition-colors ${
                      bidYears === y
                        ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] border-[var(--club-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--surface-canvas)]'
                    }`}
                  >
                    {y} anos
                  </button>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-[var(--ink-muted)] leading-relaxed">
              {state.rodadaAtual === 0
                ? 'Na janela inicial antes da 1ª rodada, o jogador e seu empresário avaliam exclusivamente o valor da proposta, o salário mensal e o contrato.'
                : 'Com o campeonato em andamento, em disputas com valores próximos, o atleta e seu empresário também pesam o melhor momento esportivo na temporada.'}
            </p>

            <button
              type="button"
              onClick={handleSubmitBid}
              className="w-full min-h-[48px] rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm hover:opacity-95 transition-opacity"
            >
              <TrendingUp className="w-4 h-4" />
              <span>Enviar Proposta ({formatBRL(bidFee, true)})</span>
            </button>
          </div>
        )}
      </MotionSheetModal>

      {/* Pack-Opening Signing Reveal Modal */}
      <AnimatePresence>
        {newlySignedPlayer && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4">
            <motion.div
              initial={{ scale: 0.72, opacity: 0, rotateY: -35 }}
              animate={{ scale: 1, opacity: 1, rotateY: 0 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={MOTION_SPRINGS.bounce}
              className="relative max-w-sm w-full rounded-3xl bg-[#0D2418] border-2 border-amber-400 p-6 text-center text-white shadow-2xl overflow-hidden"
            >
              <div className="absolute inset-0 flex items-center justify-center opacity-80 pointer-events-none">
                <LottieCelebration kind="goal" className="w-72 h-72" />
              </div>

              <div className="relative z-10 flex flex-col items-center space-y-4">
                <div className="inline-flex items-center gap-1.5 text-amber-300 text-xs font-bold uppercase tracking-widest">
                  <Sparkles className="w-4 h-4" />
                  <span>Novo Reforço Contratado</span>
                </div>

                <FifaPlayerCard
                  player={newlySignedPlayer.player}
                  clubColors={{
                    cor1: newlySignedPlayer.club.corPrimaria,
                    cor2: newlySignedPlayer.club.corSecundaria,
                    sigla: newlySignedPlayer.club.sigla,
                    slug: newlySignedPlayer.club.slug,
                  }}
                />

                <p className="text-xs text-white/80 font-tabular">
                  Apresentado no {newlySignedPlayer.club.nomeCurto} por {formatBRL(newlySignedPlayer.fee, true)}
                </p>

                <button
                  type="button"
                  onClick={clearNewlySignedPlayer}
                  className="w-full min-h-[46px] rounded-xl bg-amber-400 text-[#111814] font-extrabold text-sm"
                >
                  Integrar ao Elenco
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
