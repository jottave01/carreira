import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Search, X } from 'lucide-react';
import { Icon3D, Icon3DName } from '../ui/Icon3D';
import { CareerConfig, Club, ClubFinanceRecord } from '../../types/domain';
import {
  buildClubFinanceTimeline,
  ClubFinanceTimePoint,
  FinanceCategoryShare,
  FinancePeriodFilter,
} from '../../engine/clubFinances';
import { getCompetitionPrizeGuide } from '../../engine/prizeEconomy';
import { formatBRL } from '../../design/tokens';
import { AnimatedNumber } from '../../motion/components';

interface ClubFinancesSectionProps {
  club: Club;
  wageBill: number;
  squadCount: number;
  currentRound: number;
  seasonYear: number;
  config: CareerConfig;
}

const PERIOD_OPTIONS: Array<{ id: FinancePeriodFilter; label: string }> = [
  { id: 'season', label: 'Temporada' },
  { id: 'last6', label: 'Últ. 6R' },
  { id: 'last12', label: 'Últ. 12R' },
  { id: 'turno1', label: '1º Turno' },
  { id: 'turno2', label: '2º Turno' },
  { id: 'all', label: 'Tudo' },
];

function formatAxisCompactBRL(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    const m = abs / 1_000_000;
    return `${sign}R$${m >= 10 ? Math.round(m) : m.toFixed(1)}m`;
  }
  if (abs >= 1_000) {
    return `${sign}R$${Math.round(abs / 1_000)}k`;
  }
  return `${sign}R$${abs}`;
}

interface CashflowTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: ClubFinanceTimePoint }>;
  label?: string;
}

const CashflowTooltip: React.FC<CashflowTooltipProps> = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] shadow-xl p-3 text-xs min-w-[225px] space-y-2">
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--border-hairline)]">
        <span className="font-display text-base font-extrabold text-[var(--ink-primary)]">
          {label === 'Pré-Temp' ? 'Pré-Temporada' : label?.includes('·') ? label : `Rodada ${point.rodada}`}
        </span>
        <span
          className={`font-tabular text-[11px] font-bold ${
            point.saldoLiquido >= 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {point.saldoLiquido >= 0 ? '+' : ''}
          {formatBRL(point.saldoLiquido, true)}
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <span className="text-emerald-700 dark:text-emerald-400 font-bold">Receitas</span>
          <span className="font-tabular font-bold text-emerald-700 dark:text-emerald-400">
            +{formatBRL(point.receitasTotal, true)}
          </span>
        </div>
        {point.bilheteria > 0 && (
          <div className="flex items-center justify-between gap-3 pl-2 text-[11px] text-[var(--ink-secondary)]">
            <span>Bilheteria</span>
            <span className="font-tabular">{formatBRL(point.bilheteria, true)}</span>
          </div>
        )}
        {point.patrocinio > 0 && (
          <div className="flex items-center justify-between gap-3 pl-2 text-[11px] text-[var(--ink-secondary)]">
            <span>Patrocínio Master</span>
            <span className="font-tabular">{formatBRL(point.patrocinio, true)}</span>
          </div>
        )}
        {point.premiacoes > 0 && (
          <div className="flex items-center justify-between gap-3 pl-2 text-[11px] text-[var(--ink-secondary)]">
            <span>Premiações</span>
            <span className="font-tabular">{formatBRL(point.premiacoes, true)}</span>
          </div>
        )}
        {point.outrasReceitas > 0 && (
          <div className="flex items-center justify-between gap-3 pl-2 text-[11px] text-[var(--ink-secondary)]">
            <span>Outras receitas</span>
            <span className="font-tabular">{formatBRL(point.outrasReceitas, true)}</span>
          </div>
        )}
      </div>

      <div className="space-y-1 pt-1 border-t border-[var(--border-hairline)]">
        <div className="flex items-center justify-between gap-3">
          <span className="text-rose-600 dark:text-rose-400 font-bold">Despesas</span>
          <span className="font-tabular font-bold text-rose-600 dark:text-rose-400">
            -{formatBRL(point.despesasTotal, true)}
          </span>
        </div>
        {point.salarios > 0 && (
          <div className="flex items-center justify-between gap-3 pl-2 text-[11px] text-[var(--ink-secondary)]">
            <span>Salários</span>
            <span className="font-tabular">{formatBRL(point.salarios, true)}</span>
          </div>
        )}
        {point.transferencias > 0 && (
          <div className="flex items-center justify-between gap-3 pl-2 text-[11px] text-[var(--ink-secondary)]">
            <span>Contratações</span>
            <span className="font-tabular">{formatBRL(point.transferencias, true)}</span>
          </div>
        )}
        {point.outrasDespesas > 0 && (
          <div className="flex items-center justify-between gap-3 pl-2 text-[11px] text-[var(--ink-secondary)]">
            <span>Outras despesas</span>
            <span className="font-tabular">{formatBRL(point.outrasDespesas, true)}</span>
          </div>
        )}
      </div>
    </div>
  );
};

interface CategoryTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: FinanceCategoryShare }>;
}

const CategoryShareTooltip: React.FC<CategoryTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] shadow-xl p-3 text-xs min-w-[200px] space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-[var(--ink-primary)]">{item.label}</span>
        <span
          className={`text-[10px] font-extrabold uppercase tracking-wide ${
            item.group === 'receita'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {item.group === 'receita' ? 'Receita' : 'Despesa'}
        </span>
      </div>
      <p
        className={`font-display text-lg font-extrabold font-tabular ${
          item.group === 'receita'
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-rose-600 dark:text-rose-400'
        }`}
      >
        {item.group === 'receita' ? '+' : '-'}
        {formatBRL(item.valor, true)}
      </p>
      <p className="text-[11px] text-[var(--ink-muted)] font-tabular">
        {item.percentInGroup}% das {item.group === 'receita' ? 'receitas' : 'despesas'} ·{' '}
        {item.percentOfVolume}% do fluxo total
      </p>
    </div>
  );
};

function getCategoryBadgeLabel(rec: ClubFinanceRecord): string {
  if (rec.categoria === 'TV') return 'Outras receitas (TV)';
  if (rec.categoria === 'Transferências') {
    return rec.tipo === 'receita' ? 'Outras receitas (Venda)' : 'Contratações';
  }
  if (rec.categoria === 'Infraestrutura') {
    const desc = rec.descricao.toLowerCase();
    if (desc.includes('retirado da bilheteria') || desc.includes('manutenção e operação')) {
      return 'Outras despesas (Manut. Estádio)';
    }
    if (desc.includes('logística e viagem')) {
      return 'Outras despesas (Logística & Viagem)';
    }
    if (desc.includes('manutenção operacional mensal')) {
      return 'Outras despesas (CT, Base & DM)';
    }
    return 'Outras despesas (Estrutura)';
  }
  if (rec.categoria === 'Patrocínio') return 'Patrocínio Master';
  if (rec.categoria === 'Premiação') return 'Premiações';
  return rec.categoria;
}

export const ClubFinancesSection: React.FC<ClubFinancesSectionProps> = ({
  club,
  wageBill,
  squadCount,
  currentRound,
  seasonYear,
  config,
}) => {
  const [periodFilter, setPeriodFilter] = useState<FinancePeriodFilter>('season');
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showPrizesModal, setShowPrizesModal] = useState(false);
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'all' | 'receita' | 'despesa'>('all');
  const [historyCategoryFilter, setHistoryCategoryFilter] = useState<string>('all');
  const [historySearch, setHistorySearch] = useState('');

  const { points, summary, categoryShares, filteredRecords } = useMemo(
    () =>
      buildClubFinanceTimeline(club, wageBill, currentRound, config, {
        seasonYear,
        periodFilter,
      }),
    [club, wageBill, currentRound, config, seasonYear, periodFilter]
  );

  const hasData = points.length > 0 && (summary.totalIncome > 0 || summary.totalExpenses > 0);
  const activeCategoryData = useMemo(
    () => categoryShares.filter((c) => c.valor > 0),
    [categoryShares]
  );

  const recentLedger = useMemo(() => {
    const source = periodFilter === 'all' ? club.financasHistorico : filteredRecords;
    return [...source]
      .sort((a, b) => b.timestamp - a.timestamp || b.rodada - a.rodada)
      .slice(0, 6);
  }, [club.financasHistorico, filteredRecords, periodFilter]);

  const modalRecords = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return [...club.financasHistorico]
      .sort((a, b) => b.timestamp - a.timestamp || b.rodada - a.rodada)
      .filter((rec) => {
        if (historyTypeFilter !== 'all' && rec.tipo !== historyTypeFilter) return false;
        if (historyCategoryFilter !== 'all' && rec.categoria !== historyCategoryFilter) return false;
        if (q && !rec.descricao.toLowerCase().includes(q) && !rec.categoria.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      });
  }, [club.financasHistorico, historyTypeFilter, historyCategoryFilter, historySearch]);

  const prizeGuide = useMemo(() => getCompetitionPrizeGuide(), []);
  const availableBalance = club.caixa - club.caixaReservado;
  const isProfit = summary.netBalance >= 0;

  const revenueRows = [
    {
      key: 'bilheteria',
      label: 'Bilheteria',
      detail: `${club.estadio} (${club.capacidadeEstadio.toLocaleString('pt-BR')} lug.)`,
      valor: summary.totalTickets,
      icon: 'ticket' as Icon3DName,
      barColor: 'bg-emerald-500',
    },
    {
      key: 'patrocinio',
      label: 'Patrocínio Master',
      detail: `${club.patrocinadorMaster ? `${club.patrocinadorMaster} · ` : ''}${formatBRL(club.receitaPatrocinioMensal, true)}/mês`,
      valor: summary.totalSponsorships,
      icon: 'briefcase' as Icon3DName,
      barColor: 'bg-sky-500',
    },
    {
      key: 'premiacoes',
      label: 'Premiações por competições',
      detail: 'Brasileirão, Libertadores, Sul-Americana e Copa do Brasil',
      valor: summary.totalPrizes,
      icon: 'trophy' as Icon3DName,
      barColor: 'bg-amber-500',
    },
    {
      key: 'outrasReceitas',
      label: 'Outras receitas',
      detail: `Cota TV (${formatBRL(summary.totalTvQuotas, true)}) · Vendas (${formatBRL(summary.totalTransferIncome, true)})`,
      valor: summary.totalOtherIncome,
      icon: 'trend_up' as Icon3DName,
      barColor: 'bg-teal-500',
    },
  ];

  const expenseRows = [
    {
      key: 'salarios',
      label: 'Salários do elenco',
      detail: `Folha atual: ${formatBRL(wageBill, true)}/mês · ${squadCount} atletas`,
      valor: summary.totalWages,
      icon: 'banknote' as Icon3DName,
      barColor: 'bg-rose-500',
    },
    {
      key: 'transferencias',
      label: 'Contratações e transferências',
      detail: 'Compras definitivas e leilões de mercado',
      valor: summary.totalTransfers,
      icon: 'trend_down' as Icon3DName,
      barColor: 'bg-rose-400',
    },
    {
      key: 'outrasDespesas',
      label: 'Outras despesas',
      detail: `Manutenção de ${club.estadio} nos jogos em casa (retirado da bilheteria), logística de viagens, CT/Base/DM e reformas`,
      valor: summary.totalOtherExpenses,
      icon: 'stadium' as Icon3DName,
      barColor: 'bg-slate-500',
    },
  ];

  return (
    <div data-testid="club-finances-section" className="space-y-5">
      {/* ==================== 1. RESUMO FINANCEIRO (4 KPIs ESSENCIAIS) ==================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3 sm:p-4 min-w-0 flex flex-col justify-between gap-1.5 overflow-hidden">
          <div className="flex items-center justify-between gap-1.5 min-h-[20px] text-[11px] sm:text-xs font-semibold text-[var(--ink-muted)]">
            <span className="truncate">Saldo Atual</span>
            <Icon3D name="wallet" size={17} />
          </div>
          <p
            data-testid="finance-kpi-balance"
            className="font-display text-lg min-[400px]:text-xl sm:text-2xl xl:text-[28px] font-extrabold font-tabular tracking-tight leading-none truncate text-[var(--ink-primary)]"
          >
            <AnimatedNumber value={club.caixa} formatter={(n: number) => formatBRL(n, true)} />
          </p>
          <p className="text-[10.5px] sm:text-[11px] text-[var(--ink-muted)] font-tabular truncate leading-tight">
            {club.caixaReservado > 0
              ? `Livre: ${formatBRL(availableBalance, true)}`
              : `Caixa livre`}
          </p>
        </div>

        <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3 sm:p-4 min-w-0 flex flex-col justify-between gap-1.5 overflow-hidden">
          <div className="flex items-center justify-between gap-1.5 min-h-[20px] text-[11px] sm:text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <span className="truncate">Receitas Totais</span>
            <Icon3D name="trend_up" size={17} />
          </div>
          <p
            data-testid="finance-kpi-income"
            className="font-display text-lg min-[400px]:text-xl sm:text-2xl xl:text-[28px] font-extrabold font-tabular tracking-tight leading-none truncate text-emerald-700 dark:text-emerald-400"
          >
            +{formatBRL(summary.totalIncome, true)}
          </p>
          <p className="text-[10.5px] sm:text-[11px] text-[var(--ink-muted)] truncate leading-tight font-tabular">
            {periodFilter === 'all' ? 'Todo histórico' : `Temporada ${seasonYear}`}
          </p>
        </div>

        <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3 sm:p-4 min-w-0 flex flex-col justify-between gap-1.5 overflow-hidden">
          <div className="flex items-center justify-between gap-1.5 min-h-[20px] text-[11px] sm:text-xs font-semibold text-rose-600 dark:text-rose-400">
            <span className="truncate">Despesas Totais</span>
            <Icon3D name="trend_down" size={17} />
          </div>
          <p
            data-testid="finance-kpi-expenses"
            className="font-display text-lg min-[400px]:text-xl sm:text-2xl xl:text-[28px] font-extrabold font-tabular tracking-tight leading-none truncate text-rose-600 dark:text-rose-400"
          >
            -{formatBRL(summary.totalExpenses, true)}
          </p>
          <p className="text-[10.5px] sm:text-[11px] text-[var(--ink-muted)] truncate leading-tight font-tabular">
            Folha: {formatBRL(wageBill, true)}/mês
          </p>
        </div>

        <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3 sm:p-4 min-w-0 flex flex-col justify-between gap-1.5 overflow-hidden">
          <div className="flex items-center justify-between gap-1.5 min-h-[20px] text-[11px] sm:text-xs font-semibold text-[var(--ink-muted)]">
            <span className="truncate">
              Resultado<span className="hidden sm:inline"> Financeiro</span>
            </span>
            <Icon3D name={isProfit ? 'trend_up' : 'trend_down'} size={17} />
          </div>
          <p
            data-testid="finance-kpi-net"
            className={`font-display text-lg min-[400px]:text-xl sm:text-2xl xl:text-[28px] font-extrabold font-tabular tracking-tight leading-none truncate ${
              summary.netBalance === 0
                ? 'text-[var(--ink-primary)]'
                : isProfit
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {summary.netBalance > 0 ? '+' : ''}
            {formatBRL(summary.netBalance, true)}
          </p>
          <p className="text-[10.5px] sm:text-[11px] text-[var(--ink-muted)] truncate leading-tight flex items-center gap-1">
            <span
              className={`font-extrabold uppercase tracking-wider shrink-0 ${
                summary.netBalance === 0
                  ? 'text-[var(--ink-muted)]'
                  : isProfit
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {summary.netBalance === 0 ? 'Neutro' : isProfit ? 'Lucro' : 'Prejuízo'}
            </span>
            <span className="shrink-0">·</span>
            <span className="truncate">Saldo líquido</span>
          </p>
        </div>
      </div>

      {/* ==================== 2. PAINEL PRINCIPAL FC 25 (FILTROS + CATEGORIAS + 2 GRÁFICOS + HISTÓRICO) ==================== */}
      <section
        aria-labelledby="club-finances-heading"
        className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5"
      >
        {/* Header + Period Filter + Quick Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2
                id="club-finances-heading"
                className="font-display text-2xl sm:text-3xl font-extrabold leading-none"
              >
                Financeiro do Clube
              </h2>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] text-[var(--ink-secondary)] font-tabular">
                Temporada {seasonYear} · {currentRound === 0 ? 'Início' : `Rodada ${currentRound}`}
              </span>
            </div>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              Controle de receitas, despesas operacionais, premiações por desempenho e fluxo de caixa.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPrizesModal(true)}
              className="min-h-[36px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] hover:bg-[var(--surface-subtle)] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <Icon3D name="award" size={16} />
              <span>Premiações</span>
            </button>
            <button
              type="button"
              onClick={() => setShowHistoryModal(true)}
              className="min-h-[36px] px-3 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-95 transition-opacity"
            >
              <Icon3D name="history" size={16} />
              <span>Histórico ({club.financasHistorico.length})</span>
            </button>
          </div>
        </div>

        {/* Period Filter Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Filtro de período financeiro"
            className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--surface-subtle)]"
          >
            {PERIOD_OPTIONS.map((opt) => {
              const active = periodFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPeriodFilter(opt.id)}
                  className={`min-h-[32px] px-2.5 sm:px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-sm'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <span className="text-[11px] text-[var(--ink-muted)] font-tabular">
            {filteredRecords.length === 0
              ? '0 lançamentos contabilizados no período'
              : `${filteredRecords.length} ${filteredRecords.length === 1 ? 'movimentação' : 'movimentações'} no período`}
          </span>
        </div>

        {/* Receitas vs Despesas Categorized Ledger Breakdown */}
        <div className="grid lg:grid-cols-2 gap-4">
          {/* RECEITAS */}
          <div className="rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] p-4 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
                <h3 className="font-display text-lg font-extrabold tracking-tight text-[var(--ink-primary)]">
                  Receitas (Entradas)
                </h3>
              </div>
              <span className="font-tabular text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                +{formatBRL(summary.totalIncome, true)}
              </span>
            </div>

            <div className="space-y-3">
              {revenueRows.map((row) => {
                const pct =
                  summary.totalIncome > 0
                    ? Math.round((row.valor / summary.totalIncome) * 100)
                    : 0;
                return (
                  <div key={row.key} className="space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2 min-w-0">
                        <Icon3D name={row.icon} size={18} className="mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--ink-primary)] truncate">
                            {row.label}
                          </p>
                          <p className="text-[11px] text-[var(--ink-muted)] truncate">{row.detail}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-extrabold font-tabular text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          +{formatBRL(row.valor, true)}
                        </p>
                        <p className="text-[10px] font-tabular text-[var(--ink-muted)]">{pct}%</p>
                      </div>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${row.barColor} transition-all duration-300`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* DESPESAS */}
          <div className="rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] p-4 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-rose-500" aria-hidden="true" />
                <h3 className="font-display text-lg font-extrabold tracking-tight text-[var(--ink-primary)]">
                  Despesas (Saídas)
                </h3>
              </div>
              <span className="font-tabular text-sm font-extrabold text-rose-600 dark:text-rose-400">
                -{formatBRL(summary.totalExpenses, true)}
              </span>
            </div>

            <div className="space-y-3">
              {expenseRows.map((row) => {
                const pct =
                  summary.totalExpenses > 0
                    ? Math.round((row.valor / summary.totalExpenses) * 100)
                    : 0;
                return (
                  <div key={row.key} className="space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2 min-w-0">
                        <Icon3D name={row.icon} size={18} className="mt-0.5" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--ink-primary)] truncate">
                            {row.label}
                          </p>
                          <p className="text-[11px] text-[var(--ink-muted)] truncate">{row.detail}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-extrabold font-tabular text-rose-600 dark:text-rose-400 whitespace-nowrap">
                          -{formatBRL(row.valor, true)}
                        </p>
                        <p className="text-[10px] font-tabular text-[var(--ink-muted)]">{pct}%</p>
                      </div>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${row.barColor} transition-all duration-300`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* ==================== 3. EXATAMENTE 2 GRÁFICOS FINANCEIROS ==================== */}
        <div className="grid lg:grid-cols-2 gap-4">
          {/* GRÁFICO 1: RECEITAS VS DESPESAS */}
          <div
            data-testid="club-finances-chart"
            className="rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] p-4 space-y-3 min-w-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-extrabold leading-tight">
                  Receitas vs Despesas
                </h3>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  Comparativo de entradas e saídas por rodada
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" aria-hidden="true" />
                  Receitas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" aria-hidden="true" />
                  Despesas
                </span>
              </div>
            </div>

            {!hasData ? (
              <div
                data-testid="finance-chart-zero-state"
                className="h-[240px] flex flex-col items-center justify-center text-center px-4 rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--surface-card)]/40"
              >
                <p className="font-display text-2xl font-extrabold font-tabular text-[var(--ink-secondary)]">
                  R$ 0
                </p>
                <p className="text-xs font-semibold text-[var(--ink-primary)] mt-1">
                  Temporada zerada — aguardando partidas e movimentações
                </p>
                <p className="text-[11px] text-[var(--ink-muted)] mt-1 max-w-xs">
                  Assim que os jogos acontecerem ou houver negociações, as entradas e saídas aparecerão aqui.
                </p>
              </div>
            ) : (
              <div className="w-full h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 2 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" vertical={false} />
                    <XAxis
                      dataKey="periodo"
                      tick={{ fontSize: 11, fill: 'var(--ink-muted)' }}
                      tickLine={false}
                      axisLine={{ stroke: 'rgba(148, 163, 184, 0.28)' }}
                    />
                    <YAxis
                      tickFormatter={formatAxisCompactBRL}
                      tick={{ fontSize: 11, fill: 'var(--ink-muted)' }}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                    />
                    <Tooltip content={<CashflowTooltip />} />
                    <Bar
                      dataKey="receitasTotal"
                      name="Receitas"
                      fill="#10B981"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={26}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="despesasTotal"
                      name="Despesas"
                      fill="#F43F5E"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={26}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* GRÁFICO 2: MOVIMENTAÇÕES POR CATEGORIA */}
          <div
            data-testid="club-finances-category-chart"
            className="rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] p-4 space-y-3 min-w-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-extrabold leading-tight">
                  Movimentações por Categoria
                </h3>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  Participação de cada origem no volume financeiro
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" aria-hidden="true" />
                  Entradas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" aria-hidden="true" />
                  Saídas
                </span>
              </div>
            </div>

            {activeCategoryData.length === 0 ? (
              <div className="h-[240px] flex flex-col items-center justify-center text-center px-4 rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--surface-card)]/40">
                <p className="font-display text-2xl font-extrabold font-tabular text-[var(--ink-secondary)]">
                  0% · R$ 0
                </p>
                <p className="text-xs font-semibold text-[var(--ink-primary)] mt-1">
                  Sem categorias movimentadas ainda
                </p>
                <p className="text-[11px] text-[var(--ink-muted)] mt-1 max-w-xs">
                  Bilheteria, patrocínios, premiações, salários e transferências serão distribuídos aqui.
                </p>
              </div>
            ) : (
              <div className="w-full h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={activeCategoryData}
                    layout="vertical"
                    margin={{ top: 4, right: 64, left: 4, bottom: 2 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" horizontal={false} />
                    <XAxis
                      type="number"
                      tickFormatter={formatAxisCompactBRL}
                      tick={{ fontSize: 10, fill: 'var(--ink-muted)' }}
                      tickLine={false}
                      axisLine={{ stroke: 'rgba(148, 163, 184, 0.28)' }}
                    />
                    <YAxis
                      type="category"
                      dataKey="shortLabel"
                      width={86}
                      tick={{ fontSize: 11, fill: 'var(--ink-primary)', fontWeight: 600 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip content={<CategoryShareTooltip />} />
                    <Bar dataKey="valor" radius={[0, 5, 5, 0]} maxBarSize={20} isAnimationActive={false}>
                      {activeCategoryData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                      <LabelList
                        dataKey="percentOfVolume"
                        position="right"
                        formatter={(val: unknown) => `${Number(val ?? 0)}%`}
                        style={{ fontSize: 10, fontWeight: 700, fill: 'var(--ink-secondary)' }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>

        {/* ==================== 4. HISTÓRICO FINANCEIRO COMPACTO ==================== */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Histórico Financeiro Recente
            </h3>
            {club.financasHistorico.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHistoryModal(true)}
                className="text-xs font-bold text-[var(--club-accent)] hover:underline"
              >
                Consultar completo →
              </button>
            )}
          </div>

          {recentLedger.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-4 py-5 text-center text-xs text-[var(--ink-muted)]">
              Nenhuma movimentação financeira registrada neste período ainda.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] overflow-hidden">
              {recentLedger.map((rec) => {
                const isPrize = rec.categoria === 'Premiação';
                return (
                  <div
                    key={rec.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isPrize
                            ? 'bg-amber-500'
                            : rec.tipo === 'receita'
                              ? 'bg-emerald-500'
                              : 'bg-rose-500'
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--ink-primary)] truncate">
                          {rec.descricao}
                        </p>
                        <p className="text-[11px] text-[var(--ink-muted)] truncate font-tabular">
                          {getCategoryBadgeLabel(rec)} ·{' '}
                          {rec.temporada ? `${rec.temporada} · ` : ''}
                          {rec.rodada === 0 ? 'Pré-Temporada' : `Rodada ${rec.rodada}`}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`font-tabular font-extrabold whitespace-nowrap shrink-0 ${
                        rec.tipo === 'receita'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {rec.tipo === 'receita' ? '+' : '-'}
                      {formatBRL(rec.valor, true)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ==================== MODAL: HISTÓRICO FINANCEIRO COMPLETO ==================== */}
      {showHistoryModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/65 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="full-finance-history-title"
          onClick={() => setShowHistoryModal(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-[var(--border-hairline)]">
              <div>
                <h2 id="full-finance-history-title" className="font-display text-2xl font-extrabold">
                  Histórico Financeiro Completo
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  {club.nomeCurto} · {club.financasHistorico.length}{' '}
                  {club.financasHistorico.length === 1 ? 'registro armazenado' : 'registros armazenados'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                aria-label="Fechar histórico completo"
                className="w-9 h-9 rounded-xl bg-[var(--surface-subtle)] flex items-center justify-center hover:opacity-80"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-canvas)] flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface-subtle)]">
                {(
                  [
                    { id: 'all', label: 'Tudo' },
                    { id: 'receita', label: 'Receitas' },
                    { id: 'despesa', label: 'Despesas' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setHistoryTypeFilter(t.id)}
                    className={`min-h-[30px] px-2.5 rounded-lg text-xs font-bold ${
                      historyTypeFilter === t.id
                        ? 'bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-sm'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <select
                value={historyCategoryFilter}
                onChange={(e) => setHistoryCategoryFilter(e.target.value)}
                aria-label="Filtrar por categoria"
                className="min-h-[36px] px-2.5 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-semibold"
              >
                <option value="all">Todas as categorias</option>
                <option value="Bilheteria">Bilheteria</option>
                <option value="Patrocínio">Patrocínio Master</option>
                <option value="Premiação">Premiações</option>
                <option value="TV">Cota de TV</option>
                <option value="Salários">Salários</option>
                <option value="Transferências">Transferências</option>
                <option value="Infraestrutura">Infraestrutura</option>
              </select>

              <div className="relative flex-1 min-w-[160px]">
                <Search className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Buscar competição, atleta..."
                  className="w-full min-h-[36px] pl-8 pr-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
              {modalRecords.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--ink-muted)]">
                  Nenhuma movimentação encontrada para os filtros selecionados.
                </div>
              ) : (
                modalRecords.map((rec) => (
                  <div
                    key={rec.id}
                    className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-xs hover:bg-[var(--surface-subtle)]/40"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--ink-primary)]">{rec.descricao}</p>
                      <p className="text-[11px] text-[var(--ink-muted)] font-tabular mt-0.5">
                        {getCategoryBadgeLabel(rec)} ·{' '}
                        {rec.temporada ? `Temporada ${rec.temporada} · ` : ''}
                        {rec.rodada === 0 ? 'Pré-Temporada' : `Rodada ${rec.rodada}`}
                      </p>
                    </div>
                    <span
                      className={`font-tabular font-extrabold whitespace-nowrap shrink-0 text-sm ${
                        rec.tipo === 'receita'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {rec.tipo === 'receita' ? '+' : '-'}
                      {formatBRL(rec.valor, true)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: TABELA OFICIAL DE PREMIAÇÕES ==================== */}
      {showPrizesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/65 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="competition-prizes-title"
          onClick={() => setShowPrizesModal(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-[var(--border-hairline)]">
              <div>
                <h2 id="competition-prizes-title" className="font-display text-2xl font-extrabold">
                  Premiações Automáticas das Competições
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Valores pagos automaticamente conforme avanço de fases, vitórias e colocação final.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrizesModal(false)}
                aria-label="Fechar tabela de premiações"
                className="w-9 h-9 rounded-xl bg-[var(--surface-subtle)] flex items-center justify-center hover:opacity-80"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid sm:grid-cols-2 gap-4">
              {prizeGuide.map((comp) => (
                <div
                  key={comp.competitionId}
                  className="rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] p-4 space-y-3"
                >
                  <div className="flex items-center gap-2.5 pb-2 border-b border-[var(--border-hairline)]">
                    <img
                      src={comp.logoUrl}
                      alt={comp.nome}
                      className="w-7 h-7 object-contain shrink-0"
                    />
                    <h3 className="font-display text-lg font-extrabold leading-tight">{comp.nome}</h3>
                  </div>

                  <div className="divide-y divide-[var(--border-hairline)]">
                    {comp.items.map((item) => (
                      <div
                        key={item.fase}
                        className="py-1.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-[var(--ink-secondary)] font-medium">{item.fase}</span>
                        <span className="font-tabular font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {item.valorLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
