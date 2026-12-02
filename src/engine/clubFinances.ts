import { CareerConfig, Club, ClubFinanceRecord } from '../types/domain';

export type FinancePeriodFilter = 'season' | 'last6' | 'last12' | 'turno1' | 'turno2' | 'all';

export interface ClubFinanceTimePoint {
  periodo: string;
  rodada: number;
  isProjection: boolean;
  bilheteria: number;
  patrocinio: number;
  premiacoes: number;
  cotaTv: number;
  transferenciasReceita: number;
  outrasReceitas: number;
  receitasTotal: number;
  salarios: number;
  transferencias: number;
  outrasDespesas: number;
  despesasTotal: number;
  saldoLiquido: number;
}

export interface ClubFinancesSummary {
  totalTickets: number;
  totalSponsorships: number;
  totalPrizes: number;
  totalTvQuotas: number;
  totalTransferIncome: number;
  totalOtherIncome: number;
  totalIncome: number;
  totalWages: number;
  totalTransfers: number;
  totalOtherExpenses: number;
  totalExpenses: number;
  netBalance: number;
}

export interface FinanceCategoryShare {
  key: string;
  label: string;
  shortLabel: string;
  group: 'receita' | 'despesa';
  valor: number;
  signedValor: number;
  percentInGroup: number;
  percentOfVolume: number;
  color: string;
}

export interface ClubFinanceTimelineResult {
  points: ClubFinanceTimePoint[];
  summary: ClubFinancesSummary;
  categoryShares: FinanceCategoryShare[];
  filteredRecords: ClubFinanceRecord[];
}

export interface BuildFinanceTimelineOptions {
  seasonYear?: number;
  periodFilter?: FinancePeriodFilter;
}

type FinanceConfigSlice = Pick<
  CareerConfig,
  'multiplicadorBilheteria' | 'multiplicadorTv' | 'multiplicadorPatrocinio'
>;

function recordBelongsToSeason(
  rec: ClubFinanceRecord,
  seasonYear: number | undefined,
  currentRound: number
): boolean {
  if (seasonYear === undefined) return true;
  if (rec.temporada !== undefined) {
    return rec.temporada === seasonYear;
  }
  // Legacy save compatibility: at Round 0 of a season, any untagged record with rodada > 0 came from a prior season
  if (currentRound === 0 && rec.rodada > 0) {
    return false;
  }
  return true;
}

export function filterFinanceRecords(
  records: ClubFinanceRecord[],
  params: {
    seasonYear?: number;
    periodFilter?: FinancePeriodFilter;
    currentRound: number;
  }
): ClubFinanceRecord[] {
  const { seasonYear, periodFilter = 'season', currentRound } = params;

  if (periodFilter === 'all') {
    return [...records].sort((a, b) => b.timestamp - a.timestamp || b.rodada - a.rodada);
  }

  const seasonRecords = records.filter((rec) =>
    recordBelongsToSeason(rec, seasonYear, currentRound)
  );

  if (periodFilter === 'season') {
    return seasonRecords;
  }

  const maxRecordedRound = seasonRecords.reduce((max, r) => Math.max(max, r.rodada), 0);
  const referenceRound = Math.max(currentRound, maxRecordedRound);

  if (periodFilter === 'last6') {
    const minR = Math.max(1, referenceRound - 5);
    return seasonRecords.filter((r) => r.rodada >= minR && r.rodada <= referenceRound);
  }

  if (periodFilter === 'last12') {
    const minR = Math.max(1, referenceRound - 11);
    return seasonRecords.filter((r) => r.rodada >= minR && r.rodada <= referenceRound);
  }

  if (periodFilter === 'turno1') {
    return seasonRecords.filter((r) => r.rodada >= 0 && r.rodada <= 19);
  }

  if (periodFilter === 'turno2') {
    return seasonRecords.filter((r) => r.rodada >= 20);
  }

  return seasonRecords;
}

function accumulateRecordIntoPoint(pt: ClubFinanceTimePoint, rec: ClubFinanceRecord): void {
  const val = Math.max(0, Math.round(rec.valor));
  if (rec.tipo === 'receita') {
    pt.receitasTotal += val;
    if (rec.categoria === 'Bilheteria') {
      pt.bilheteria += val;
    } else if (rec.categoria === 'Patrocínio') {
      pt.patrocinio += val;
    } else if (rec.categoria === 'Premiação') {
      pt.premiacoes += val;
    } else if (rec.categoria === 'TV') {
      pt.cotaTv += val;
      pt.outrasReceitas += val;
    } else if (rec.categoria === 'Transferências') {
      pt.transferenciasReceita += val;
      pt.outrasReceitas += val;
    } else {
      pt.outrasReceitas += val;
    }
  } else {
    pt.despesasTotal += val;
    if (rec.categoria === 'Salários') {
      pt.salarios += val;
    } else if (rec.categoria === 'Transferências') {
      pt.transferencias += val;
    } else {
      pt.outrasDespesas += val;
    }
  }
}

function createEmptyPoint(r: number, periodoLabel?: string): ClubFinanceTimePoint {
  return {
    periodo: periodoLabel ?? (r === 0 ? 'Pré-Temp' : `R${r}`),
    rodada: r,
    isProjection: false,
    bilheteria: 0,
    patrocinio: 0,
    premiacoes: 0,
    cotaTv: 0,
    transferenciasReceita: 0,
    outrasReceitas: 0,
    receitasTotal: 0,
    salarios: 0,
    transferencias: 0,
    outrasDespesas: 0,
    despesasTotal: 0,
    saldoLiquido: 0,
  };
}

/**
 * Pure aggregation engine for the Club Finances dashboard.
 *
 * Season Start Rules:
 *  - Every season begins strictly ZEROED (no pre-projected fake rounds before matches/transactions occur).
 *  - Revenues and expenses accumulate strictly from realized match gate revenue, TV quotas, monthly
 *    master sponsorships, competition prizes, squad wages, transfers, and infrastructure investments.
 */
export function buildClubFinanceTimeline(
  club: Club,
  _wageBill: number,
  currentRound: number,
  _config: FinanceConfigSlice,
  options?: BuildFinanceTimelineOptions
): ClubFinanceTimelineResult {
  const periodFilter = options?.periodFilter ?? 'season';
  const filteredRecords = filterFinanceRecords(club.financasHistorico, {
    seasonYear: options?.seasonYear,
    periodFilter,
    currentRound,
  });

  const emptySummary: ClubFinancesSummary = {
    totalTickets: 0,
    totalSponsorships: 0,
    totalPrizes: 0,
    totalTvQuotas: 0,
    totalTransferIncome: 0,
    totalOtherIncome: 0,
    totalIncome: 0,
    totalWages: 0,
    totalTransfers: 0,
    totalOtherExpenses: 0,
    totalExpenses: 0,
    netBalance: 0,
  };

  if (filteredRecords.length === 0) {
    return {
      points: [],
      summary: emptySummary,
      categoryShares: [],
      filteredRecords: [],
    };
  }

  let points: ClubFinanceTimePoint[] = [];

  if (periodFilter === 'all') {
    // Group chronologically by season + round bucket (or round if single season)
    const seasonsPresent = new Set(filteredRecords.map((r) => r.temporada ?? options?.seasonYear ?? 2026));
    const multiSeason = seasonsPresent.size > 1;
    const bucketMap = new Map<string, ClubFinanceTimePoint>();

    for (const rec of filteredRecords) {
      const season = rec.temporada ?? options?.seasonYear ?? 2026;
      const r = Math.max(0, rec.rodada);
      const key = multiSeason ? `${season}_${String(r).padStart(2, '0')}` : String(r).padStart(2, '0');
      const label = multiSeason
        ? `${String(season).slice(-2)}·${r === 0 ? 'Pré' : `R${r}`}`
        : r === 0
          ? 'Pré-Temp'
          : `R${r}`;
      const existing = bucketMap.get(key) ?? createEmptyPoint(season * 100 + r, label);
      accumulateRecordIntoPoint(existing, rec);
      bucketMap.set(key, existing);
    }

    points = Array.from(bucketMap.values())
      .sort((a, b) => a.rodada - b.rodada)
      .map((pt) => ({ ...pt, saldoLiquido: pt.receitasTotal - pt.despesasTotal }));
  } else {
    const roundMap = new Map<number, ClubFinanceTimePoint>();
    const ensureRound = (r: number): ClubFinanceTimePoint => {
      const existing = roundMap.get(r);
      if (existing) return existing;
      const created = createEmptyPoint(r);
      roundMap.set(r, created);
      return created;
    };

    const maxRecordedRound = filteredRecords.reduce((max, r) => Math.max(max, r.rodada), 0);
    const hasRoundZero = filteredRecords.some((r) => r.rodada === 0);

    if (hasRoundZero && (periodFilter === 'season' || periodFilter === 'turno1')) {
      ensureRound(0);
    }

    const effectiveMaxRound = Math.max(
      periodFilter === 'turno1' ? Math.min(19, Math.max(currentRound, maxRecordedRound)) : Math.max(currentRound, maxRecordedRound),
      maxRecordedRound
    );

    const minRoundToFill =
      periodFilter === 'turno2'
        ? 20
        : periodFilter === 'last6'
          ? Math.max(1, effectiveMaxRound - 5)
          : periodFilter === 'last12'
            ? Math.max(1, effectiveMaxRound - 11)
            : 1;

    if (effectiveMaxRound >= minRoundToFill) {
      for (let r = minRoundToFill; r <= effectiveMaxRound; r++) {
        ensureRound(r);
      }
    }

    for (const rec of filteredRecords) {
      const pt = ensureRound(Math.max(0, rec.rodada));
      accumulateRecordIntoPoint(pt, rec);
    }

    points = Array.from(roundMap.values())
      .sort((a, b) => a.rodada - b.rodada)
      .map((pt) => ({
        ...pt,
        saldoLiquido: pt.receitasTotal - pt.despesasTotal,
      }));
  }

  const summary: ClubFinancesSummary = points.reduce<ClubFinancesSummary>(
    (acc, pt) => {
      acc.totalTickets += pt.bilheteria;
      acc.totalSponsorships += pt.patrocinio;
      acc.totalPrizes += pt.premiacoes;
      acc.totalTvQuotas += pt.cotaTv;
      acc.totalTransferIncome += pt.transferenciasReceita;
      acc.totalOtherIncome += pt.outrasReceitas;
      acc.totalIncome += pt.receitasTotal;
      acc.totalWages += pt.salarios;
      acc.totalTransfers += pt.transferencias;
      acc.totalOtherExpenses += pt.outrasDespesas;
      acc.totalExpenses += pt.despesasTotal;
      acc.netBalance = acc.totalIncome - acc.totalExpenses;
      return acc;
    },
    { ...emptySummary }
  );

  const totalVolume = summary.totalIncome + summary.totalExpenses;

  const rawCategories: Array<{
    key: string;
    label: string;
    shortLabel: string;
    group: 'receita' | 'despesa';
    valor: number;
    color: string;
  }> = [
    {
      key: 'bilheteria',
      label: 'Bilheteria',
      shortLabel: 'Bilheteria',
      group: 'receita',
      valor: summary.totalTickets,
      color: '#10B981',
    },
    {
      key: 'patrocinio',
      label: 'Patrocínio Master',
      shortLabel: 'Patrocínio',
      group: 'receita',
      valor: summary.totalSponsorships,
      color: '#0EA5E9',
    },
    {
      key: 'premiacoes',
      label: 'Premiações',
      shortLabel: 'Premiações',
      group: 'receita',
      valor: summary.totalPrizes,
      color: '#F59E0B',
    },
    {
      key: 'outrasReceitas',
      label: 'Outras receitas',
      shortLabel: 'Outras Rec.',
      group: 'receita',
      valor: summary.totalOtherIncome,
      color: '#14B8A6',
    },
    {
      key: 'salarios',
      label: 'Salários do elenco',
      shortLabel: 'Salários',
      group: 'despesa',
      valor: summary.totalWages,
      color: '#F43F5E',
    },
    {
      key: 'transferencias',
      label: 'Contratações',
      shortLabel: 'Contratações',
      group: 'despesa',
      valor: summary.totalTransfers,
      color: '#FB7185',
    },
    {
      key: 'outrasDespesas',
      label: 'Outras despesas',
      shortLabel: 'Outras Desp.',
      group: 'despesa',
      valor: summary.totalOtherExpenses,
      color: '#64748B',
    },
  ];

  const categoryShares: FinanceCategoryShare[] = rawCategories.map((cat) => {
    const groupTotal = cat.group === 'receita' ? summary.totalIncome : summary.totalExpenses;
    return {
      ...cat,
      signedValor: cat.group === 'receita' ? cat.valor : -cat.valor,
      percentInGroup: groupTotal > 0 ? Number(((cat.valor / groupTotal) * 100).toFixed(1)) : 0,
      percentOfVolume: totalVolume > 0 ? Number(((cat.valor / totalVolume) * 100).toFixed(1)) : 0,
    };
  });

  return {
    points,
    summary,
    categoryShares,
    filteredRecords,
  };
}
