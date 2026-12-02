import {
  AppNotification,
  Club,
  ClubFinanceRecord,
  ClubTrophy,
  ContinentalTournamentState,
  NewsItem,
  SeasonCupsState,
  StandingRow,
} from '../types/domain';
import { formatBRL } from '../design/tokens';

export const FINANCE_LEDGER_MAX_RECORDS = 240;

/**
 * Official Brasileirão Série A end-of-season placement prizes (1º to 20º).
 * Calibrated alongside gate revenue, monthly master sponsorship, and board goal bonuses
 * so multi-season club economies remain healthy and competitive without runaway inflation.
 */
export const BRASILEIRAO_PLACEMENT_PRIZES: Readonly<Record<number, number>> = {
  1: 32_000_000,
  2: 26_000_000,
  3: 22_000_000,
  4: 19_000_000,
  5: 16_500_000,
  6: 14_500_000,
  7: 12_800_000,
  8: 11_400_000,
  9: 10_200_000,
  10: 9_200_000,
  11: 8_300_000,
  12: 7_500_000,
  13: 6_800_000,
  14: 6_100_000,
  15: 5_500_000,
  16: 5_000_000,
  17: 3_800_000,
  18: 3_200_000,
  19: 2_600_000,
  20: 2_000_000,
};

export function getBrasileiraoPlacementPrize(rank: number): number {
  const clamped = Math.max(1, Math.min(20, Math.round(rank)));
  return BRASILEIRAO_PLACEMENT_PRIZES[clamped] ?? 2_000_000;
}

export const LIBERTADORES_PRIZES = {
  preLibertadores: 1_800_000,
  grupos: 5_500_000,
  vitoriaGrupo: 1_200_000,
  oitavas: 4_500_000,
  quartas: 6_500_000,
  semifinal: 9_500_000,
  vice: 14_000_000,
  campeao: 30_000_000,
} as const;

export const COPA_DO_BRASIL_PRIZES = {
  terceiraFase: 2_200_000,
  oitavas: 3_600_000,
  quartas: 5_400_000,
  semifinal: 8_500_000,
  vice: 13_000_000,
  campeao: 26_000_000,
} as const;

export const SUL_AMERICANA_PRIZES = {
  grupos: 3_000_000,
  vitoriaGrupo: 700_000,
  playoffsOitavas: 1_500_000,
  oitavas: 2_400_000,
  quartas: 3_400_000,
  semifinal: 5_000_000,
  vice: 7_500_000,
  campeao: 16_500_000,
} as const;

export interface CompetitionPrizeGuideEntry {
  competitionId: 'brasileirao' | 'libertadores' | 'copa_do_brasil' | 'sul_americana';
  nome: string;
  logoUrl: string;
  items: Array<{ fase: string; valorLabel: string; valor: number }>;
}

export function getCompetitionPrizeGuide(): CompetitionPrizeGuideEntry[] {
  return [
    {
      competitionId: 'libertadores',
      nome: 'CONMEBOL Libertadores',
      logoUrl: '/assets/libertadores-logo.png',
      items: [
        { fase: 'Pré-Libertadores', valorLabel: formatBRL(LIBERTADORES_PRIZES.preLibertadores, true), valor: LIBERTADORES_PRIZES.preLibertadores },
        { fase: 'Fase de Grupos', valorLabel: formatBRL(LIBERTADORES_PRIZES.grupos, true), valor: LIBERTADORES_PRIZES.grupos },
        { fase: 'Vitória nos Grupos', valorLabel: `${formatBRL(LIBERTADORES_PRIZES.vitoriaGrupo, true)}/vitória`, valor: LIBERTADORES_PRIZES.vitoriaGrupo },
        { fase: 'Oitavas de Final', valorLabel: formatBRL(LIBERTADORES_PRIZES.oitavas, true), valor: LIBERTADORES_PRIZES.oitavas },
        { fase: 'Quartas de Final', valorLabel: formatBRL(LIBERTADORES_PRIZES.quartas, true), valor: LIBERTADORES_PRIZES.quartas },
        { fase: 'Semifinal', valorLabel: formatBRL(LIBERTADORES_PRIZES.semifinal, true), valor: LIBERTADORES_PRIZES.semifinal },
        { fase: 'Vice-Campeão', valorLabel: formatBRL(LIBERTADORES_PRIZES.vice, true), valor: LIBERTADORES_PRIZES.vice },
        { fase: 'Campeão', valorLabel: formatBRL(LIBERTADORES_PRIZES.campeao, true), valor: LIBERTADORES_PRIZES.campeao },
      ],
    },
    {
      competitionId: 'copa_do_brasil',
      nome: 'Copa do Brasil',
      logoUrl: '/assets/copa-do-brasil-logo.png',
      items: [
        { fase: '3ª Fase (Pré-Oitavas)', valorLabel: formatBRL(COPA_DO_BRASIL_PRIZES.terceiraFase, true), valor: COPA_DO_BRASIL_PRIZES.terceiraFase },
        { fase: 'Oitavas de Final', valorLabel: formatBRL(COPA_DO_BRASIL_PRIZES.oitavas, true), valor: COPA_DO_BRASIL_PRIZES.oitavas },
        { fase: 'Quartas de Final', valorLabel: formatBRL(COPA_DO_BRASIL_PRIZES.quartas, true), valor: COPA_DO_BRASIL_PRIZES.quartas },
        { fase: 'Semifinal', valorLabel: formatBRL(COPA_DO_BRASIL_PRIZES.semifinal, true), valor: COPA_DO_BRASIL_PRIZES.semifinal },
        { fase: 'Vice-Campeão', valorLabel: formatBRL(COPA_DO_BRASIL_PRIZES.vice, true), valor: COPA_DO_BRASIL_PRIZES.vice },
        { fase: 'Campeão', valorLabel: formatBRL(COPA_DO_BRASIL_PRIZES.campeao, true), valor: COPA_DO_BRASIL_PRIZES.campeao },
      ],
    },
    {
      competitionId: 'sul_americana',
      nome: 'Copa Sul-Americana',
      logoUrl: '/assets/sul-americana-logo.png',
      items: [
        { fase: 'Fase de Grupos', valorLabel: formatBRL(SUL_AMERICANA_PRIZES.grupos, true), valor: SUL_AMERICANA_PRIZES.grupos },
        { fase: 'Vitória nos Grupos', valorLabel: `${formatBRL(SUL_AMERICANA_PRIZES.vitoriaGrupo, true)}/vitória`, valor: SUL_AMERICANA_PRIZES.vitoriaGrupo },
        { fase: 'Playoffs das Oitavas', valorLabel: formatBRL(SUL_AMERICANA_PRIZES.playoffsOitavas, true), valor: SUL_AMERICANA_PRIZES.playoffsOitavas },
        { fase: 'Oitavas de Final', valorLabel: formatBRL(SUL_AMERICANA_PRIZES.oitavas, true), valor: SUL_AMERICANA_PRIZES.oitavas },
        { fase: 'Quartas de Final', valorLabel: formatBRL(SUL_AMERICANA_PRIZES.quartas, true), valor: SUL_AMERICANA_PRIZES.quartas },
        { fase: 'Semifinal', valorLabel: formatBRL(SUL_AMERICANA_PRIZES.semifinal, true), valor: SUL_AMERICANA_PRIZES.semifinal },
        { fase: 'Vice-Campeão', valorLabel: formatBRL(SUL_AMERICANA_PRIZES.vice, true), valor: SUL_AMERICANA_PRIZES.vice },
        { fase: 'Campeão', valorLabel: formatBRL(SUL_AMERICANA_PRIZES.campeao, true), valor: SUL_AMERICANA_PRIZES.campeao },
      ],
    },
    {
      competitionId: 'brasileirao',
      nome: 'Brasileirão Série A',
      logoUrl: '/assets/brasileirao-2026-logo.png',
      items: [
        { fase: '1º Lugar (Campeão)', valorLabel: formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[1], true), valor: BRASILEIRAO_PLACEMENT_PRIZES[1] },
        { fase: '2º Lugar (Vice)', valorLabel: formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[2], true), valor: BRASILEIRAO_PLACEMENT_PRIZES[2] },
        { fase: '3º – 4º (G4)', valorLabel: `${formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[4], true)} – ${formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[3], true)}`, valor: BRASILEIRAO_PLACEMENT_PRIZES[3] },
        { fase: '5º – 6º (Pré-Lib)', valorLabel: `${formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[6], true)} – ${formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[5], true)}`, valor: BRASILEIRAO_PLACEMENT_PRIZES[5] },
        { fase: '7º – 12º (Sul-Americana)', valorLabel: `${formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[12], true)} – ${formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[7], true)}`, valor: BRASILEIRAO_PLACEMENT_PRIZES[7] },
        { fase: '13º – 16º (Permanência)', valorLabel: `${formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[16], true)} – ${formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[13], true)}`, valor: BRASILEIRAO_PLACEMENT_PRIZES[13] },
        { fase: '17º – 20º (Z4)', valorLabel: `${formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[20], true)} – ${formatBRL(BRASILEIRAO_PLACEMENT_PRIZES[17], true)}`, valor: BRASILEIRAO_PLACEMENT_PRIZES[17] },
      ],
    },
  ];
}

function hasPaidMilestone(club: Club, milestoneKey: string, txId: string): boolean {
  if (club.premiosPagosIds?.includes(milestoneKey)) return true;
  return club.financasHistorico.some((tx) => tx.id === txId);
}

function appendPrizeToClub(
  club: Club,
  milestoneKey: string,
  txId: string,
  amount: number,
  descricao: string,
  temporada: number,
  rodada: number,
  timestamp: number
): Club {
  if (amount <= 0 || hasPaidMilestone(club, milestoneKey, txId)) {
    return club;
  }
  const entry: ClubFinanceRecord = {
    id: txId,
    temporada,
    rodada,
    categoria: 'Premiação',
    tipo: 'receita',
    valor: amount,
    descricao,
    timestamp,
  };
  return {
    ...club,
    caixa: club.caixa + amount,
    premiosPagosIds: [...(club.premiosPagosIds ?? []), milestoneKey],
    financasHistorico: [entry, ...club.financasHistorico].slice(0, FINANCE_LEDGER_MAX_RECORDS),
  };
}

export interface CupSettlementResult {
  clubs: Club[];
  activeCups: SeasonCupsState;
  notifications: AppNotification[];
  news: NewsItem[];
}

function collectCupMilestonesForTournament(
  tourney: ContinentalTournamentState,
  temporada: number
): Map<string, Array<{ milestoneKey: string; amount: number; descricao: string; notifLabel?: string }>> {
  const map = new Map<
    string,
    Array<{ milestoneKey: string; amount: number; descricao: string; notifLabel?: string }>
  >();

  const pushMilestone = (
    clubId: string | undefined,
    milestoneKey: string,
    amount: number,
    descricao: string,
    notifLabel?: string
  ) => {
    if (!clubId || amount <= 0) return;
    const arr = map.get(clubId) ?? [];
    if (!arr.some((m) => m.milestoneKey === milestoneKey)) {
      arr.push({ milestoneKey, amount, descricao, notifLabel });
      map.set(clubId, arr);
    }
  };

  const compId = tourney.competitionId;

  if (compId === 'libertadores') {
    for (const tie of tourney.preStageTies ?? []) {
      for (const cid of [tie.homeClubId, tie.awayClubId]) {
        pushMilestone(
          cid,
          `lib_${temporada}_pre`,
          LIBERTADORES_PRIZES.preLibertadores,
          `Premiação · ${tourney.nome} · Pré-Libertadores`
        );
      }
    }

    for (const grp of tourney.groups ?? []) {
      for (const cid of grp.clubIds) {
        pushMilestone(
          cid,
          `lib_${temporada}_grupos`,
          LIBERTADORES_PRIZES.grupos,
          `Premiação · ${tourney.nome} · Fase de Grupos`
        );
      }
      for (const gm of grp.matches) {
        if (gm.status !== 'encerrado' || gm.homeGoals === undefined || gm.awayGoals === undefined) continue;
        if (gm.homeGoals > gm.awayGoals) {
          pushMilestone(
            gm.homeClubId,
            `lib_${temporada}_win_${gm.id}`,
            LIBERTADORES_PRIZES.vitoriaGrupo,
            `Premiação · ${tourney.nome} · Vitória na Fase de Grupos`
          );
        } else if (gm.awayGoals > gm.homeGoals) {
          pushMilestone(
            gm.awayClubId,
            `lib_${temporada}_win_${gm.id}`,
            LIBERTADORES_PRIZES.vitoriaGrupo,
            `Premiação · ${tourney.nome} · Vitória na Fase de Grupos`
          );
        }
      }
    }

    const stageCfg: Array<{ stage: 'oitavas' | 'quartas' | 'semifinal'; amount: number; label: string }> = [
      { stage: 'oitavas', amount: LIBERTADORES_PRIZES.oitavas, label: 'Oitavas de Final' },
      { stage: 'quartas', amount: LIBERTADORES_PRIZES.quartas, label: 'Quartas de Final' },
      { stage: 'semifinal', amount: LIBERTADORES_PRIZES.semifinal, label: 'Semifinal' },
    ];
    for (const s of stageCfg) {
      for (const tie of tourney.knockoutTies.filter((t) => t.stage === s.stage)) {
        for (const cid of [tie.homeClubId, tie.awayClubId]) {
          pushMilestone(
            cid,
            `lib_${temporada}_${s.stage}`,
            s.amount,
            `Premiação · ${tourney.nome} · ${s.label}`,
            `Classificação às ${s.label} da Libertadores`
          );
        }
      }
    }

    if (tourney.viceClubId) {
      pushMilestone(
        tourney.viceClubId,
        `lib_${temporada}_vice`,
        LIBERTADORES_PRIZES.vice,
        `Premiação · ${tourney.nome} · Vice-Campeão`,
        `Vice-campeonato da Libertadores ${temporada}`
      );
    }
    if (tourney.campeaoClubId) {
      pushMilestone(
        tourney.campeaoClubId,
        `lib_${temporada}_campeao`,
        LIBERTADORES_PRIZES.campeao,
        `Premiação de Título · ${tourney.nome} · Campeão`
      );
    }
  } else if (compId === 'sul_americana') {
    for (const grp of tourney.groups ?? []) {
      for (const cid of grp.clubIds) {
        pushMilestone(
          cid,
          `sula_${temporada}_grupos`,
          SUL_AMERICANA_PRIZES.grupos,
          `Premiação · ${tourney.nome} · Fase de Grupos`
        );
      }
      for (const gm of grp.matches) {
        if (gm.status !== 'encerrado' || gm.homeGoals === undefined || gm.awayGoals === undefined) continue;
        if (gm.homeGoals > gm.awayGoals) {
          pushMilestone(
            gm.homeClubId,
            `sula_${temporada}_win_${gm.id}`,
            SUL_AMERICANA_PRIZES.vitoriaGrupo,
            `Premiação · ${tourney.nome} · Vitória na Fase de Grupos`
          );
        } else if (gm.awayGoals > gm.homeGoals) {
          pushMilestone(
            gm.awayClubId,
            `sula_${temporada}_win_${gm.id}`,
            SUL_AMERICANA_PRIZES.vitoriaGrupo,
            `Premiação · ${tourney.nome} · Vitória na Fase de Grupos`
          );
        }
      }
    }

    const stageCfg: Array<{
      stage: 'playoffs_oitavas' | 'oitavas' | 'quartas' | 'semifinal';
      amount: number;
      label: string;
    }> = [
      { stage: 'playoffs_oitavas', amount: SUL_AMERICANA_PRIZES.playoffsOitavas, label: 'Playoffs das Oitavas' },
      { stage: 'oitavas', amount: SUL_AMERICANA_PRIZES.oitavas, label: 'Oitavas de Final' },
      { stage: 'quartas', amount: SUL_AMERICANA_PRIZES.quartas, label: 'Quartas de Final' },
      { stage: 'semifinal', amount: SUL_AMERICANA_PRIZES.semifinal, label: 'Semifinal' },
    ];
    for (const s of stageCfg) {
      for (const tie of tourney.knockoutTies.filter((t) => t.stage === s.stage)) {
        for (const cid of [tie.homeClubId, tie.awayClubId]) {
          pushMilestone(
            cid,
            `sula_${temporada}_${s.stage}`,
            s.amount,
            `Premiação · ${tourney.nome} · ${s.label}`,
            `Avanço para ${s.label} da Sul-Americana`
          );
        }
      }
    }

    if (tourney.viceClubId) {
      pushMilestone(
        tourney.viceClubId,
        `sula_${temporada}_vice`,
        SUL_AMERICANA_PRIZES.vice,
        `Premiação · ${tourney.nome} · Vice-Campeão`,
        `Vice-campeonato da Sul-Americana ${temporada}`
      );
    }
    if (tourney.campeaoClubId) {
      pushMilestone(
        tourney.campeaoClubId,
        `sula_${temporada}_campeao`,
        SUL_AMERICANA_PRIZES.campeao,
        `Premiação de Título · ${tourney.nome} · Campeão`
      );
    }
  } else if (compId === 'copa_do_brasil') {
    const stageCfg: Array<{
      stage: 'terceira_fase' | 'oitavas' | 'quartas' | 'semifinal';
      amount: number;
      label: string;
    }> = [
      { stage: 'terceira_fase', amount: COPA_DO_BRASIL_PRIZES.terceiraFase, label: '3ª Fase (Pré-Oitavas)' },
      { stage: 'oitavas', amount: COPA_DO_BRASIL_PRIZES.oitavas, label: 'Oitavas de Final' },
      { stage: 'quartas', amount: COPA_DO_BRASIL_PRIZES.quartas, label: 'Quartas de Final' },
      { stage: 'semifinal', amount: COPA_DO_BRASIL_PRIZES.semifinal, label: 'Semifinal' },
    ];
    for (const s of stageCfg) {
      for (const tie of tourney.knockoutTies.filter((t) => t.stage === s.stage)) {
        for (const cid of [tie.homeClubId, tie.awayClubId]) {
          pushMilestone(
            cid,
            `cdb_${temporada}_${s.stage}`,
            s.amount,
            `Premiação · ${tourney.nome} · ${s.label}`,
            s.stage === 'terceira_fase' ? undefined : `Classificação às ${s.label} da Copa do Brasil`
          );
        }
      }
    }

    if (tourney.viceClubId) {
      pushMilestone(
        tourney.viceClubId,
        `cdb_${temporada}_vice`,
        COPA_DO_BRASIL_PRIZES.vice,
        `Premiação · ${tourney.nome} · Vice-Campeão`,
        `Vice-campeonato da Copa do Brasil ${temporada}`
      );
    }
    if (tourney.campeaoClubId) {
      pushMilestone(
        tourney.campeaoClubId,
        `cdb_${temporada}_campeao`,
        COPA_DO_BRASIL_PRIZES.campeao,
        `Premiação de Título · ${tourney.nome} · Campeão`
      );
    }
  }

  return map;
}

/**
 * Settles all automatic stage, match-win, runner-up, and champion prizes + trophies
 * for Libertadores, Copa do Brasil, and Sul-Americana idempotently.
 * Safe to call after both simulated rounds and live cup matches.
 */
export function settleCupPrizesAndTrophies(params: {
  clubs: Club[];
  activeCups: SeasonCupsState;
  temporadaAtual: number;
  roundNumber: number;
  clockNowMs: number;
}): CupSettlementResult {
  const { temporadaAtual, roundNumber, clockNowMs } = params;
  const updatedClubs = params.clubs.map((c) => ({ ...c }));
  const notifications: AppNotification[] = [];
  const news: NewsItem[] = [];

  const cupSpecs: Array<{
    key: 'libertadores' | 'copaDoBrasil' | 'sulAmericana';
    tituloPrefix: string;
    champPrize: number;
  }> = [
    {
      key: 'libertadores',
      tituloPrefix: 'Campeão da CONMEBOL Libertadores',
      champPrize: LIBERTADORES_PRIZES.campeao,
    },
    {
      key: 'copaDoBrasil',
      tituloPrefix: 'Campeão da Copa do Brasil',
      champPrize: COPA_DO_BRASIL_PRIZES.campeao,
    },
    {
      key: 'sulAmericana',
      tituloPrefix: 'Campeão da Copa Sul-Americana',
      champPrize: SUL_AMERICANA_PRIZES.campeao,
    },
  ];

  const nextCups: SeasonCupsState = {
    ...params.activeCups,
    libertadores: { ...params.activeCups.libertadores },
    copaDoBrasil: { ...params.activeCups.copaDoBrasil },
    sulAmericana: { ...params.activeCups.sulAmericana },
  };

  for (const spec of cupSpecs) {
    const tourney = nextCups[spec.key];
    const milestonesByClub = collectCupMilestonesForTournament(tourney, temporadaAtual);

    for (let i = 0; i < updatedClubs.length; i++) {
      let club = updatedClubs[i];
      const items = milestonesByClub.get(club.id);
      if (!items || items.length === 0) continue;

      for (const item of items) {
        const txId = `${club.id}_prize_${item.milestoneKey}`;
        const alreadyPaid = hasPaidMilestone(club, item.milestoneKey, txId);
        if (alreadyPaid) continue;

        club = appendPrizeToClub(
          club,
          item.milestoneKey,
          txId,
          item.amount,
          item.descricao,
          temporadaAtual,
          roundNumber,
          clockNowMs
        );

        if (club.ownerId !== null && item.notifLabel) {
          notifications.unshift({
            id: `notif_prize_${item.milestoneKey}_${club.id}`,
            titulo: `Premiação recebida: +${formatBRL(item.amount, true)}`,
            mensagem: `${item.notifLabel}: ${formatBRL(item.amount)} creditados no caixa do ${club.nomeCurto}.`,
            tipo: 'sucesso',
            categoria: 'financas',
            clubId: club.id,
            lida: false,
            timestamp: clockNowMs + 35,
          });
        }
      }
      updatedClubs[i] = club;
    }

    // Award official trophy, champion notification & news once
    if (tourney.campeaoClubId && !tourney.premioPago) {
      tourney.premioPago = true;
      const champIdx = updatedClubs.findIndex((c) => c.id === tourney.campeaoClubId);
      if (champIdx !== -1) {
        const winnerClub = updatedClubs[champIdx];
        const trophyId = `trophy_${tourney.competitionId}_${temporadaAtual}_${winnerClub.id}`;
        const existingTrofeus = winnerClub.trofeus ?? [];
        const nextTrofeus: ClubTrophy[] = existingTrofeus.some((tr) => tr.id === trophyId)
          ? existingTrofeus
          : [
              {
                id: trophyId,
                competicao: tourney.competitionId,
                competicaoNome: tourney.nome,
                temporada: temporadaAtual,
                titulo: `${spec.tituloPrefix} ${temporadaAtual}`,
                logoUrl: tourney.logoUrl,
                dataConquista: clockNowMs,
                detalhe: tourney.viceNome ? `Final contra ${tourney.viceNome}` : 'Campeão Oficial',
              },
              ...existingTrofeus,
            ];

        updatedClubs[champIdx] = {
          ...winnerClub,
          trofeus: nextTrofeus,
        };

        if (winnerClub.ownerId !== null) {
          notifications.unshift({
            id: `notif_cup_win_${tourney.competitionId}_${temporadaAtual}_${winnerClub.id}`,
            titulo: `${winnerClub.nomeCurto} é ${spec.tituloPrefix} ${temporadaAtual}!`,
            mensagem: `Taça na galeria e premiação de ${formatBRL(spec.champPrize, true)} creditada no caixa do clube!`,
            tipo: 'sucesso',
            categoria: 'titulo',
            clubId: winnerClub.id,
            lida: false,
            timestamp: clockNowMs + 55,
          });
        }
      }

      news.unshift({
        id: `news_cup_champ_${tourney.competitionId}_${temporadaAtual}`,
        rodada: roundNumber,
        categoria: 'Recorde',
        titulo: `${tourney.campeaoNome} conquista a ${tourney.nome}!`,
        resumo: tourney.viceNome
          ? `Na grande decisão, ${tourney.campeaoNome} superou ${tourney.viceNome} e levantou a taça oficial da temporada ${temporadaAtual}.`
          : `${tourney.campeaoNome} confirmou o título oficial da temporada ${temporadaAtual}.`,
        timestamp: clockNowMs,
        clubId: tourney.campeaoClubId,
      });
    }
  }

  return {
    clubs: updatedClubs,
    activeCups: nextCups,
    notifications,
    news,
  };
}

/**
 * Credits Brasileirão Série A end-of-season classification prize (1º..20º) idempotently.
 */
export function settleBrasileiraoPlacementPrizeForClub(params: {
  club: Club;
  rank: number;
  temporadaAtual: number;
  roundNumber: number;
  clockNowMs: number;
}): { club: Club; amountAwarded: number } {
  const { club, rank, temporadaAtual, roundNumber, clockNowMs } = params;
  const milestoneKey = `bra_${temporadaAtual}_final_rank`;
  const txId = `${club.id}_bra_prize_${temporadaAtual}`;
  if (hasPaidMilestone(club, milestoneKey, txId)) {
    return { club, amountAwarded: 0 };
  }
  const amount = getBrasileiraoPlacementPrize(rank);
  const rankTag = rank === 1 ? ' (Campeão)' : rank === 2 ? ' (Vice-Campeão)' : '';
  const updated = appendPrizeToClub(
    club,
    milestoneKey,
    txId,
    amount,
    `Premiação Brasileirão Série A ${temporadaAtual} · ${rank}º lugar${rankTag}`,
    temporadaAtual,
    roundNumber,
    clockNowMs
  );
  return { club: updated, amountAwarded: amount };
}

export function getStandingsRankMap(standings: StandingRow[]): Map<string, number> {
  const map = new Map<string, number>();
  standings.forEach((row, idx) => map.set(row.clubId, idx + 1));
  return map;
}
