import {
  AppNotification,
  CareerConfig,
  Club,
  Fixture,
  NewsItem,
  NotificationCategory,
  Player,
  SeasonCupsState,
  StandingRow,
  TournamentGroupRow,
  TransferHistoryEntry,
} from '../types/domain';
import { formatBRL } from '../design/tokens';
import {
  buildFullSeasonCalendar,
  getClubUpcomingMatchesByCompetition,
  isMarketAuctionWindowOpen,
} from './seasonCalendar';

export const MAX_VISIBLE_NOTIFICATIONS = 7;

/**
 * Infers a notification category for legacy persisted notifications that predate `categoria`.
 */
export function inferNotificationCategory(n: AppNotification): NotificationCategory {
  if (n.categoria) return n.categoria;
  const hay = `${n.id} ${n.titulo} ${n.mensagem}`.toLowerCase();
  if (hay.includes('aposentad')) return 'aposentadoria';
  if (hay.includes('campeão') || hay.includes('título') || hay.includes('taça')) return 'titulo';
  if (hay.includes('lesion') || hay.includes('dm:')) return 'lesao';
  if (hay.includes('suspens') || hay.includes('amarelo') || hay.includes('expuls')) return 'suspensao';
  if (hay.includes('próximo jogo') || hay.includes('next_match')) return 'proximo_jogo';
  if (hay.includes('janela') || hay.includes('leilão') || hay.includes('lance')) return 'janela';
  if (hay.includes('venda') || hay.includes('vendido')) return 'venda';
  if (hay.includes('reforço') || hay.includes('contrat')) return 'contratacao';
  if (hay.includes('receita') || hay.includes('caixa') || hay.includes('bilheteria') || hay.includes('finanç') || hay.includes('folha') || hay.includes('bônus')) {
    return 'financas';
  }
  if (hay.includes('diretoria') || hay.includes('cobrança') || hay.includes('confiança')) return 'diretoria';
  if (hay.includes('classific') || hay.includes('avança')) return 'classificacao';
  if (hay.includes('evoluç') || hay.includes('promove')) return 'evolucao';
  return 'geral';
}

/**
 * Returns strictly the latest `limit` (default 7) notifications visible to a given club
 * (club-specific notifications matching `clubId` + global notifications without `clubId`),
 * deduplicated by id and ordered newest-first.
 */
export function getClubNotifications(
  notifications: AppNotification[],
  clubId?: string | null,
  limit = MAX_VISIBLE_NOTIFICATIONS
): AppNotification[] {
  const seen = new Set<string>();
  const filtered: AppNotification[] = [];

  for (const n of notifications) {
    if (!n || !n.id || seen.has(n.id)) continue;
    if (n.clubId && clubId && n.clubId !== clubId) continue;
    if (n.clubId && !clubId) continue;
    seen.add(n.id);
    filtered.push({
      ...n,
      categoria: inferNotificationCategory(n),
    });
    if (filtered.length >= limit) break;
  }

  return filtered;
}

/**
 * Merges incoming notifications at the front of `existing`, replacing ephemeral status cards
 * (`proximo_jogo` per club and `janela` status summary) so stale reminders never stack,
 * and prunes storage so every club keeps strictly its last 7 events (multiplayer-safe).
 */
export function mergeAndPruneNotifications(
  existing: AppNotification[],
  incoming: AppNotification[],
  clubIds: string[],
  maxPerClub = MAX_VISIBLE_NOTIFICATIONS
): AppNotification[] {
  // Ephemeral categories that replace older items of the same category & scope
  const incomingNextMatchClubs = new Set<string>();
  let incomingHasWindowStatus = false;

  for (const item of incoming) {
    const cat = inferNotificationCategory(item);
    if (cat === 'proximo_jogo' && item.clubId) {
      incomingNextMatchClubs.add(item.clubId);
    }
    if (cat === 'janela' && !item.clubId && item.id.startsWith('notif_window_status_')) {
      incomingHasWindowStatus = true;
    }
  }

  const cleanedExisting = existing.filter((old) => {
    const cat = inferNotificationCategory(old);
    if (cat === 'proximo_jogo' && old.clubId && incomingNextMatchClubs.has(old.clubId)) {
      return false;
    }
    if (
      incomingHasWindowStatus &&
      cat === 'janela' &&
      !old.clubId &&
      (old.id.startsWith('notif_window_status_') || old.id === 'notif_init_1')
    ) {
      return false;
    }
    return true;
  });

  const combined: AppNotification[] = [];
  const seenIds = new Set<string>();
  for (const item of [...incoming, ...cleanedExisting]) {
    if (!item || !item.id || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    combined.push({
      ...item,
      categoria: inferNotificationCategory(item),
    });
  }

  // Keep only notifications that still appear within the last `maxPerClub` visible slots
  // of at least one club (or the global feed when no clubIds are provided).
  const keepIds = new Set<string>();
  const targetScopes: Array<string | null> =
    clubIds.length > 0 ? clubIds : [null];

  for (const cid of targetScopes) {
    const visible = getClubNotifications(combined, cid, maxPerClub);
    for (const item of visible) {
      keepIds.add(item.id);
    }
  }

  // Also keep up to `maxPerClub` global items if no human club has claimed them yet
  let globalKept = 0;
  for (const item of combined) {
    if (!item.clubId && globalKept < maxPerClub) {
      keepIds.add(item.id);
      globalKept += 1;
    }
  }

  return combined.filter((item) => keepIds.has(item.id));
}

/**
 * Concise summary notification telling players whether the transfer window is currently OPEN
 * or when the next window opens.
 */
export function buildMarketWindowSummaryNotification(params: {
  rodadaAtual: number;
  temporadaAtual: number;
  timestamp: number;
}): AppNotification {
  const { rodadaAtual, temporadaAtual, timestamp } = params;
  const isOpen = isMarketAuctionWindowOpen(rodadaAtual);

  if (rodadaAtual <= 3) {
    const remaining = Math.max(0, 3 - rodadaAtual);
    return {
      id: `notif_window_status_${temporadaAtual}_r${rodadaAtual}`,
      titulo:
        rodadaAtual === 0
          ? `Janela de Início ${temporadaAtual} ABERTA (R0–R3)`
          : remaining === 0
            ? `Última rodada da Janela de Início (R3)`
            : `Janela aberta · restam ${remaining} rodada(s) (até R3)`,
      mensagem: `Leilões liberados para reforçar o elenco. Depois da Rodada 3, a próxima janela abre no Meio da Temporada (R18–R21).`,
      tipo: isOpen ? 'sucesso' : 'info',
      categoria: 'janela',
      lida: false,
      timestamp,
    };
  }

  if (rodadaAtual < 18) {
    const roundsUntilMid = 18 - rodadaAtual;
    return {
      id: `notif_window_status_${temporadaAtual}_r${rodadaAtual}`,
      titulo:
        roundsUntilMid <= 2
          ? `Janela de Meio abre em ${roundsUntilMid} rodada(s) (R18–R21)`
          : `Janela fechada · próxima no Meio (R18–R21)`,
      mensagem:
        roundsUntilMid <= 2
          ? `Prepare o caixa! Os leilões de meio de temporada abrem na Rodada 18 antes do mata-mata das Copas.`
          : `Mercado de leilões fechado no momento. Reabertura confirmada na Rodada 18 (faltam ${roundsUntilMid} rodadas).`,
      tipo: roundsUntilMid <= 2 ? 'alerta' : 'info',
      categoria: 'janela',
      lida: false,
      timestamp,
    };
  }

  if (rodadaAtual <= 21) {
    const remaining = Math.max(0, 21 - rodadaAtual);
    return {
      id: `notif_window_status_${temporadaAtual}_r${rodadaAtual}`,
      titulo:
        rodadaAtual === 18
          ? `Janela de Meio ABERTA (R18–R21)!`
          : remaining === 0
            ? `Última rodada da Janela de Meio (R21)`
            : `Janela de Meio aberta · restam ${remaining} rodada(s)`,
      mensagem: `Leilões abertos para ajustes antes do mata-mata e do 2º turno. Após a R21, só reabre no Início de ${temporadaAtual + 1} (R0–R3).`,
      tipo: 'sucesso',
      categoria: 'janela',
      lida: false,
      timestamp,
    };
  }

  return {
    id: `notif_window_status_${temporadaAtual}_r${rodadaAtual}`,
    titulo: `Janela fechada · próxima em Início de ${temporadaAtual + 1} (R0–R3)`,
    mensagem: `Elencos fechados até o encerramento de ${temporadaAtual}. Os leilões reabrem automaticamente na pré-temporada de ${temporadaAtual + 1}.`,
    tipo: 'info',
    categoria: 'janela',
    lida: false,
    timestamp,
  };
}

/**
 * Builds the club's up-to-date "Próximo Jogo" notification across ALL active competitions
 * (Brasileirão, Libertadores, Copa do Brasil, Sul-Americana).
 */
export function buildNextMatchNotification(params: {
  club: Club;
  temporadaAtual: number;
  rodadaAtual: number;
  clockNowMs: number;
  config: CareerConfig;
  clubs: Club[];
  fixtures: Fixture[];
  activeCups?: SeasonCupsState | null;
}): AppNotification | null {
  const { club, temporadaAtual, rodadaAtual, clockNowMs, config, clubs, fixtures, activeCups } = params;
  if (rodadaAtual >= 38) return null;

  const calendar = buildFullSeasonCalendar({
    temporadaAtual,
    rodadaAtual,
    clockNowMs,
    config,
    clubs,
    fixtures,
    userClubId: club.id,
    activeCups,
  });

  const upcoming = getClubUpcomingMatchesByCompetition(calendar, rodadaAtual);
  const nextEvent = upcoming[0];
  if (!nextEvent || !nextEvent.home || !nextEvent.away) return null;

  const isHome = nextEvent.home.clubId === club.id;
  const opponent = isHome ? nextEvent.away : nextEvent.home;
  const venueTag = isHome ? `em casa (${club.estadio})` : `fora de casa`;
  const timeText = `${nextEvent.shortDateBRT} às ${nextEvent.fixedTimeBRT} BRT`;

  return {
    id: `notif_next_match_${club.id}_${temporadaAtual}_r${rodadaAtual}_${nextEvent.competitionId}`,
    titulo: `Próximo jogo: ${club.nomeCurto} × ${opponent.nomeCurto}`,
    mensagem: `${nextEvent.competitionName} (${nextEvent.stageLabel}) · ${venueTag} · ${timeText}.`,
    tipo: 'jogo',
    categoria: 'proximo_jogo',
    clubId: club.id,
    lida: false,
    timestamp: clockNowMs,
  };
}

export interface RoundPlayerIncident {
  player: Player;
  clubId: string;
  injuredRounds?: number;
  suspendedByYellows?: boolean;
  suspendedByRed?: boolean;
  suspendedRounds?: number;
  goals: number;
  assists: number;
  rating: number;
}

/**
 * Builds rich, varied club-specific notifications after a round completes for a single human-owned club.
 * Covers: injuries (with games out), 3-yellow & red-card suspensions, cup knockout advancement,
 * sporting & revenue/finance board reactions, standout performances, and next match.
 */
export function buildPostRoundClubNotifications(params: {
  club: Club;
  prevClub: Club;
  roundNumber: number;
  temporadaAtual: number;
  clockNowMs: number;
  standings: StandingRow[];
  prevRank?: number;
  newRank: number;
  roundOutcome?: 'V' | 'E' | 'D';
  gateRevenue: number;
  awayTvRevenue: number;
  isMonthlyPayday: boolean;
  monthlyPayroll: number;
  monthlySponsor: number;
  incidents: RoundPlayerIncident[];
  cupAdvances: Array<{ competitionName: string; stageName: string; competitionId: string }>;
  nextMatchNotif: AppNotification | null;
}): AppNotification[] {
  const {
    club,
    prevClub,
    roundNumber,
    temporadaAtual,
    clockNowMs,
    newRank,
    prevRank,
    roundOutcome,
    gateRevenue,
    isMonthlyPayday,
    monthlyPayroll,
    monthlySponsor,
    incidents,
    cupAdvances,
    nextMatchNotif,
  } = params;

  const list: AppNotification[] = [];
  let seq = 0;
  const nextTs = () => clockNowMs + (++seq);

  // 1. Next match reminder (placed first chronologically, so higher-priority alerts sit above it)
  if (nextMatchNotif) {
    list.unshift({ ...nextMatchNotif, timestamp: nextTs() });
  }

  // 2. Standout individual performance (hat-trick, brace + high rating, or 4+ unbeaten run)
  const starIncident = [...incidents]
    .filter((i) => i.goals >= 3 || (i.goals >= 2 && i.rating >= 8.2) || (i.goals + i.assists >= 3 && i.rating >= 8.0))
    .sort((a, b) => b.goals - a.goals || b.rating - a.rating)[0];
  if (starIncident) {
    const p = starIncident.player;
    const feat =
      starIncident.goals >= 3
        ? `hat-trick (${starIncident.goals} gols)`
        : `${starIncident.goals} gol(s) e ${starIncident.assists} assist.`;
    list.unshift({
      id: `notif_star_${club.id}_${temporadaAtual}_r${roundNumber}_${p.id}`,
      titulo: `Destaque da Rodada ${roundNumber}: ${p.nome}`,
      mensagem: `${p.nome} brilhou com ${feat} e nota ${starIncident.rating.toFixed(1)}, elevando o moral do elenco.`,
      tipo: 'sucesso',
      categoria: 'geral',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  } else if (
    roundNumber >= 4 &&
    club.formaRecente.length >= 4 &&
    club.formaRecente.slice(-4).every((f) => f !== 'D') &&
    club.formaRecente.slice(-4).filter((f) => f === 'V').length >= 3 &&
    roundNumber % 2 === 0
  ) {
    const wins = club.formaRecente.slice(-5).filter((f) => f === 'V').length;
    list.unshift({
      id: `notif_streak_${club.id}_${temporadaAtual}_r${roundNumber}`,
      titulo: `Embala o ${club.nomeCurto}: invicto há ${club.formaRecente.slice(-4).length} jogos!`,
      mensagem: `Com ${wins} vitórias recentes e ${newRank}º lugar na Série A, a torcida lota as arquibancadas.`,
      tipo: 'sucesso',
      categoria: 'geral',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  }

  // 3. Board financial / revenue reaction (monthly payday, strong home gate, or low cash warning)
  if (isMonthlyPayday) {
    const netMonth = monthlySponsor - monthlyPayroll;
    if (club.caixa < monthlyPayroll * 1.4 || netMonth < -8_000_000) {
      list.unshift({
        id: `notif_fin_alert_${club.id}_${temporadaAtual}_r${roundNumber}`,
        titulo: `Diretoria alerta sobre finanças e folha salarial`,
        mensagem: `Fechamento mensal (R${roundNumber}): folha de ${formatBRL(monthlyPayroll, true)} supera o patrocínio (${formatBRL(monthlySponsor, true)}). Caixa atual: ${formatBRL(club.caixa, true)}.`,
        tipo: 'alerta',
        categoria: 'financas',
        clubId: club.id,
        lida: false,
        timestamp: nextTs(),
      });
    } else {
      list.unshift({
        id: `notif_fin_ok_${club.id}_${temporadaAtual}_r${roundNumber}`,
        titulo: `Diretoria aprova balanço mensal de receitas`,
        mensagem: `Fechamento da R${roundNumber}: patrocínio (${formatBRL(monthlySponsor, true)}) cobre a folha (${formatBRL(monthlyPayroll, true)}). Caixa livre em ${formatBRL(club.caixa, true)}.`,
        tipo: 'sucesso',
        categoria: 'financas',
        clubId: club.id,
        lida: false,
        timestamp: nextTs(),
      });
    }
  } else if (gateRevenue >= 3_800_000) {
    list.unshift({
      id: `notif_gate_${club.id}_${temporadaAtual}_r${roundNumber}`,
      titulo: `Bilheteria forte no ${club.estadio}: ${formatBRL(gateRevenue, true)}`,
      mensagem: `A diretoria comemorou a arrecadação da Rodada ${roundNumber}, impulsionando o fluxo de caixa do ${club.nomeCurto}.`,
      tipo: 'sucesso',
      categoria: 'financas',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  }

  // 4. Board sporting performance reaction
  const trustDelta = club.confiancaDiretoria - prevClub.confiancaDiretoria;
  const last3 = club.formaRecente.slice(-3);
  const threeWins = last3.length === 3 && last3.every((f) => f === 'V');
  const threeLosses = last3.length === 3 && last3.every((f) => f === 'D');
  const enteredG4 = prevRank !== undefined && prevRank > 4 && newRank <= 4 && roundNumber >= 3;
  const enteredZ4 = prevRank !== undefined && prevRank <= 16 && newRank >= 17 && roundNumber >= 3;

  if (enteredZ4 || threeLosses || (club.confiancaDiretoria <= 45 && trustDelta < 0)) {
    list.unshift({
      id: `notif_board_press_${club.id}_${temporadaAtual}_r${roundNumber}`,
      titulo: `Diretoria cobra reação imediata do elenco`,
      mensagem: `Na ${newRank}ª colocação com confiança em ${club.confiancaDiretoria}%, a cúpula exige recuperação já na próxima rodada.`,
      tipo: 'alerta',
      categoria: 'diretoria',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  } else if (enteredG4 || threeWins || (club.confiancaDiretoria >= 84 && trustDelta > 0 && roundNumber % 3 === 0)) {
    list.unshift({
      id: `notif_board_praise_${club.id}_${temporadaAtual}_r${roundNumber}`,
      titulo: `Diretoria elogia campanha do ${club.nomeCurto}`,
      mensagem: `Ocupando o ${newRank}º lugar com confiança em ${club.confiancaDiretoria}%, o trabalho está alinhado às metas da temporada.`,
      tipo: 'sucesso',
      categoria: 'diretoria',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  } else if (roundNumber % 4 === 0 && roundOutcome) {
    const tone =
      club.confiancaDiretoria >= 70
        ? `satisfeita (${club.confiancaDiretoria}% de confiança)`
        : club.confiancaDiretoria >= 52
          ? `atenta à oscilação (${club.confiancaDiretoria}% de confiança)`
          : `pressionando por resultados (${club.confiancaDiretoria}% de confiança)`;
    list.unshift({
      id: `notif_board_check_${club.id}_${temporadaAtual}_r${roundNumber}`,
      titulo: `Avaliação da Diretoria · Rodada ${roundNumber}`,
      mensagem: `Em ${newRank}º lugar no Brasileirão, a diretoria está ${tone}. Caixa atual: ${formatBRL(club.caixa, true)}.`,
      tipo: club.confiancaDiretoria < 52 ? 'alerta' : 'info',
      categoria: 'diretoria',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  }

  // 5. Cup knockout advancement notifications
  for (const adv of cupAdvances) {
    list.unshift({
      id: `notif_cup_adv_${club.id}_${temporadaAtual}_${adv.competitionId}_${adv.stageName}`,
      titulo: `Classificado! ${club.nomeCurto} avança às ${adv.stageName}`,
      mensagem: `Diretoria e torcida celebram a vaga nas ${adv.stageName} da ${adv.competitionName} ${temporadaAtual}!`,
      tipo: 'sucesso',
      categoria: 'classificacao',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  }

  // 6. Player suspensions (3rd yellow in Brasileirão & Red cards / expulsions)
  const yellowSusp = incidents.filter((i) => i.suspendedByYellows);
  const redSusp = incidents.filter((i) => i.suspendedByRed);

  if (yellowSusp.length === 1) {
    const s = yellowSusp[0];
    const jogos = s.suspendedRounds ?? 1;
    list.unshift({
      id: `notif_susp_y_${club.id}_${temporadaAtual}_r${roundNumber}_${s.player.id}`,
      titulo: `Suspenso (3º amarelo): ${s.player.nome}`,
      mensagem: `${s.player.nome} (${s.player.posicao}) atingiu o 3º cartão amarelo no Brasileirão e fica fora de ${jogos} jogo(s).`,
      tipo: 'alerta',
      categoria: 'suspensao',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  } else if (yellowSusp.length > 1) {
    const names = yellowSusp.map((s) => `${s.player.nome} (${s.player.posicao})`).join(', ');
    list.unshift({
      id: `notif_susp_y_multi_${club.id}_${temporadaAtual}_r${roundNumber}`,
      titulo: `Suspensões por 3º amarelo (${yellowSusp.length} atletas)`,
      mensagem: `Cumprem 1 jogo de suspensão automática no Brasileirão: ${names}.`,
      tipo: 'alerta',
      categoria: 'suspensao',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  }

  if (redSusp.length === 1) {
    const s = redSusp[0];
    const jogos = s.suspendedRounds ?? 1;
    list.unshift({
      id: `notif_susp_r_${club.id}_${temporadaAtual}_r${roundNumber}_${s.player.id}`,
      titulo: `Expulsão: ${s.player.nome} suspenso (${jogos} jogo${jogos > 1 ? 's' : ''})`,
      mensagem: `${s.player.nome} (${s.player.posicao}) recebeu cartão vermelho na Rodada ${roundNumber} e desfalca o ${club.nomeCurto}.`,
      tipo: 'alerta',
      categoria: 'suspensao',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  } else if (redSusp.length > 1) {
    const names = redSusp.map((s) => `${s.player.nome} (${s.suspendedRounds ?? 1}j)`).join(', ');
    list.unshift({
      id: `notif_susp_r_multi_${club.id}_${temporadaAtual}_r${roundNumber}`,
      titulo: `Expulsões na Rodada ${roundNumber} (${redSusp.length} atletas)`,
      mensagem: `Suspensos por cartão vermelho na próxima partida: ${names}.`,
      tipo: 'alerta',
      categoria: 'suspensao',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  }

  // 7. Player injuries (with exact number of matches out!)
  const injuredList = incidents.filter((i) => (i.injuredRounds ?? 0) > 0);
  if (injuredList.length === 1) {
    const inj = injuredList[0];
    const jogos = inj.injuredRounds!;
    list.unshift({
      id: `notif_inj_${club.id}_${temporadaAtual}_r${roundNumber}_${inj.player.id}`,
      titulo: `DM: ${inj.player.nome} lesionado (${jogos} jogo${jogos > 1 ? 's' : ''} fora)`,
      mensagem: `${inj.player.nome} (${inj.player.posicao}) sofreu lesão na Rodada ${roundNumber} e ficará afastado por ${jogos} partida(s).`,
      tipo: 'alerta',
      categoria: 'lesao',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  } else if (injuredList.length > 1) {
    const summary = injuredList
      .map((inj) => `${inj.player.nome} (${inj.injuredRounds}j)`)
      .join(', ');
    list.unshift({
      id: `notif_inj_multi_${club.id}_${temporadaAtual}_r${roundNumber}`,
      titulo: `Departamento Médico: ${injuredList.length} lesões na R${roundNumber}`,
      mensagem: `Baixas confirmadas no ${club.nomeCurto}: ${summary}.`,
      tipo: 'alerta',
      categoria: 'lesao',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  }

  return list;
}

/**
 * Builds explicit new-season notifications for a human club:
 * retirements (explicitly naming every retired veteran + age),
 * balanced squad evolution highlights, youth promotion, and season opener next match.
 */
export function buildSeasonStartClubNotifications(params: {
  club: Club;
  endedSeasonYear: number;
  nextSeasonYear: number;
  clockNowMs: number;
  retiredPlayers: Array<{ nome: string; posicao: string; idade: number; overall: number }>;
  evolvedHighlights: Array<{ nome: string; posicao: string; delta: number; nextOverall: number }>;
  promotedYouth: Array<{ nome: string; posicao: string; overall: number }>;
  nextMatchNotif: AppNotification | null;
}): AppNotification[] {
  const {
    club,
    endedSeasonYear,
    nextSeasonYear,
    clockNowMs,
    retiredPlayers,
    evolvedHighlights,
    promotedYouth,
    nextMatchNotif,
  } = params;

  const list: AppNotification[] = [];
  let seq = 0;
  const nextTs = () => clockNowMs + (++seq);

  if (nextMatchNotif) {
    list.unshift({ ...nextMatchNotif, timestamp: nextTs() });
  }

  if (promotedYouth.length > 0) {
    const names = promotedYouth
      .map((y) => `${y.nome} (${y.posicao}, OVR ${y.overall})`)
      .join(' e ');
    list.unshift({
      id: `notif_youth_${club.id}_${nextSeasonYear}`,
      titulo: `Base promove ${promotedYouth.length === 1 ? 'novo talento' : `${promotedYouth.length} talentos`} para ${nextSeasonYear}`,
      mensagem: `Subiram ao elenco profissional do ${club.nomeCurto}: ${names}.`,
      tipo: 'info',
      categoria: 'evolucao',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  }

  if (evolvedHighlights.length > 0) {
    const top = evolvedHighlights
      .slice(0, 2)
      .map((e) => `${e.nome} (+${e.delta} → OVR ${e.nextOverall})`)
      .join(', ');
    list.unshift({
      id: `notif_evo_${club.id}_${nextSeasonYear}`,
      titulo: `Evolução no CT & Base (${nextSeasonYear})`,
      mensagem: `Com estrutura evoluída e minutos em campo, se destacaram: ${top}.`,
      tipo: 'sucesso',
      categoria: 'evolucao',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  }

  // Explicit retirement notice — highest visibility at season start!
  if (retiredPlayers.length === 1) {
    const r = retiredPlayers[0];
    list.unshift({
      id: `notif_retire_${club.id}_${nextSeasonYear}_${r.nome.replace(/\s+/g, '_')}`,
      titulo: `Aposentadoria no elenco: ${r.nome} (${r.idade} anos)`,
      mensagem: `Por conta da idade (${r.idade} anos), ${r.nome} (${r.posicao} · OVR ${r.overall}) encerrou oficialmente a carreira ao fim de ${endedSeasonYear}.`,
      tipo: 'alerta',
      categoria: 'aposentadoria',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  } else if (retiredPlayers.length > 1) {
    const detail = retiredPlayers
      .map((r) => `${r.nome} (${r.posicao}, ${r.idade} anos)`)
      .join(', ');
    list.unshift({
      id: `notif_retire_multi_${club.id}_${nextSeasonYear}`,
      titulo: `Aposentadorias no elenco (${retiredPlayers.length} atletas)`,
      mensagem: `Encerraram a carreira por idade ao fim de ${endedSeasonYear}: ${detail}.`,
      tipo: 'alerta',
      categoria: 'aposentadoria',
      clubId: club.id,
      lida: false,
      timestamp: nextTs(),
    });
  }

  return list;
}

/**
 * Returns strictly the latest 7 notifications for a club, seamlessly enriching legacy saves
 * (created before rich round notifications) with live next-match, transfer window summary,
 * and active injury/suspension alerts if not already present for the current round.
 */
export function getLiveClubNotifications(params: {
  notifications: AppNotification[];
  club?: Club | null;
  players: Player[];
  clubs: Club[];
  fixtures: Fixture[];
  config: CareerConfig;
  temporadaAtual: number;
  rodadaAtual: number;
  clockNowMs: number;
  activeCups?: SeasonCupsState | null;
  limit?: number;
}): AppNotification[] {
  const {
    notifications,
    club,
    players,
    clubs,
    fixtures,
    config,
    temporadaAtual,
    rodadaAtual,
    clockNowMs,
    activeCups,
    limit = MAX_VISIBLE_NOTIFICATIONS,
  } = params;

  const base = getClubNotifications(notifications, club?.id, limit);
  if (!club) return base;

  const extra: AppNotification[] = [];
  const hasCurrentNextMatch = base.some(
    (n) =>
      inferNotificationCategory(n) === 'proximo_jogo' &&
      n.id.includes(`_${temporadaAtual}_r${rodadaAtual}_`)
  );
  if (!hasCurrentNextMatch && rodadaAtual < 38) {
    const liveNext = buildNextMatchNotification({
      club,
      temporadaAtual,
      rodadaAtual,
      clockNowMs,
      config,
      clubs,
      fixtures,
      activeCups,
    });
    if (liveNext) extra.push({ ...liveNext, lida: true });
  }

  const hasCurrentWindow = base.some(
    (n) => n.id === `notif_window_status_${temporadaAtual}_r${rodadaAtual}`
  );
  if (!hasCurrentWindow) {
    extra.push({
      ...buildMarketWindowSummaryNotification({
        temporadaAtual,
        rodadaAtual,
        timestamp: clockNowMs,
      }),
      lida: true,
    });
  }

  // If the club currently has injured or suspended players and no recent DM/suspension notice is shown, surface them
  const squad = players.filter((p) => p.clubeId === club.id);
  const injured = squad.filter((p) => p.lesaoRodadas > 0);
  if (injured.length > 0 && !base.some((n) => inferNotificationCategory(n) === 'lesao')) {
    const desc = injured
      .slice(0, 2)
      .map((p) => `${p.nome} (${p.lesaoRodadas} ${p.lesaoRodadas === 1 ? 'jogo' : 'jogos'})`)
      .join(', ');
    extra.push({
      id: `notif_live_injury_${club.id}_${temporadaAtual}_r${rodadaAtual}`,
      titulo: injured.length === 1 ? `DM: ${injured[0].nome} fora por lesão` : `DM: ${injured.length} desfalques médicos`,
      mensagem: `Departamento médico acompanha: ${desc}.`,
      tipo: 'alerta',
      categoria: 'lesao',
      clubId: club.id,
      lida: true,
      timestamp: clockNowMs - 1000,
    });
  }

  const suspended = squad.filter((p) => p.suspensoRodadas > 0);
  if (suspended.length > 0 && !base.some((n) => inferNotificationCategory(n) === 'suspensao')) {
    const desc = suspended
      .slice(0, 2)
      .map((p) => `${p.nome} (${p.suspensoRodadas} ${p.suspensoRodadas === 1 ? 'jogo' : 'jogos'})`)
      .join(', ');
    extra.push({
      id: `notif_live_susp_${club.id}_${temporadaAtual}_r${rodadaAtual}`,
      titulo: suspended.length === 1 ? `Suspenso: ${suspended[0].nome}` : `Suspensos no elenco (${suspended.length})`,
      mensagem: `Cumprem suspensão na próxima rodada: ${desc}.`,
      tipo: 'alerta',
      categoria: 'suspensao',
      clubId: club.id,
      lida: true,
      timestamp: clockNowMs - 2000,
    });
  }

  if (extra.length === 0) return base;

  const merged = mergeAndPruneNotifications(base, extra, [club.id], limit);
  return getClubNotifications(merged, club.id, limit);
}

/**
 * Filters transfer history so each manager sees ONLY transfers involving the club they manage
 * (arrivals and departures). Transfers of other clubs (rival human players and bots) belong
 * in the League News feed instead.
 */
export function filterClubTransferHistory(
  transfers: TransferHistoryEntry[],
  club?: Pick<Club, 'id' | 'nomeCurto'> | null
): TransferHistoryEntry[] {
  if (!club) return transfers;
  const clubNameNorm = club.nomeCurto.trim().toLowerCase();
  return transfers.filter(
    (tr) =>
      tr.destinoClubId === club.id ||
      tr.origemClubId === club.id ||
      tr.destinoNome.trim().toLowerCase() === clubNameNorm ||
      tr.origemNome.trim().toLowerCase() === clubNameNorm
  );
}

/**
 * Builds the League News feed combining `state.news` with concluded transfers of OTHER clubs
 * (rival human players and bots) that are not already represented in `state.news`, ensuring
 * every rival signing/sale is visible in the League News/Notifications tab.
 */
export function buildLeagueNewsFeed(
  news: NewsItem[],
  transfers: TransferHistoryEntry[],
  userClub?: Pick<Club, 'id' | 'nomeCurto'> | null,
  limit = 12,
  clubs?: Club[]
): NewsItem[] {
  const clubNameNorm = userClub?.nomeCurto.trim().toLowerCase() ?? '';
  const isOtherClubTransfer = (tr: TransferHistoryEntry) => {
    if (!userClub) return true;
    const involvesUser =
      tr.destinoClubId === userClub.id ||
      tr.origemClubId === userClub.id ||
      tr.destinoNome.trim().toLowerCase() === clubNameNorm ||
      tr.origemNome.trim().toLowerCase() === clubNameNorm;
    return !involvesUser;
  };

  const marketNewsHaystack = news
    .filter((n) => n.categoria === 'Mercado')
    .map((n) => `${n.titulo} ${n.resumo}`.toLowerCase());

  const synthesizedOtherTransfers: NewsItem[] = [];
  for (const tr of transfers) {
    if (!isOtherClubTransfer(tr)) continue;
    const pName = tr.playerName.toLowerCase();
    const destName = tr.destinoNome.toLowerCase();
    const alreadyCovered = marketNewsHaystack.some(
      (txt) => txt.includes(pName) && txt.includes(destName)
    );
    if (alreadyCovered) continue;

    const destClub = clubs?.find(
      (c) =>
        c.id === tr.destinoClubId ||
        c.nomeCurto.trim().toLowerCase() === destName
    );
    const managerTag = destClub
      ? destClub.ownerId === null
        ? '[BOT]'
        : '[PLAYER]'
      : 'Mercado da Liga:';

    synthesizedOtherTransfers.push({
      id: `news_other_trf_${tr.id}`,
      rodada: tr.rodada,
      categoria: 'Mercado',
      titulo: `${managerTag} ${tr.destinoNome} contrata ${tr.playerName} (${tr.posicao} · OVR ${tr.playerOverall})`,
      resumo: `${tr.origemNome} → ${tr.destinoNome} por ${formatBRL(tr.valor, true)} (salário ${formatBRL(tr.salarioMensal, true)}/mês · Temp. ${tr.temporada}).`,
      timestamp: tr.timestamp,
      clubId: tr.destinoClubId ?? undefined,
    });
  }

  const combined = [...news, ...synthesizedOtherTransfers].sort((a, b) => b.timestamp - a.timestamp);
  const seen = new Set<string>();
  const deduped: NewsItem[] = [];
  for (const item of combined) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    deduped.push(item);
    if (deduped.length >= limit) break;
  }
  return deduped;
}

export interface ComprehensiveClubNewsInput {
  news: NewsItem[];
  clubs: Club[];
  standings: StandingRow[];
  rodadaAtual: number;
  temporadaAtual: number;
  clockNowMs: number;
  activeCups?: SeasonCupsState | null;
  userClub?: Club | null;
  players?: Player[];
  fixtures?: Fixture[];
  limit?: number;
}

/**
 * Builds the progressive, chronological "Notícias dos Clubes" feed (strictly excluding market transfers/signings,
 * which appear only under the "Contratações da Liga" filter).
 * - Progressive volume & chronological pacing: starts lean at league creation (Round 0 pre-season) and grows
 *   organically as rounds are played, accumulating a living editorial timeline across the season.
 * - Realistic stage-by-stage triggers:
 *   - Round 0 (Pré-Temporada): Only season kickoff expectation, opening matches preview, and user club objective.
 *   - Rounds 1–3 (Início): Actual round results ("Giro da Rodada"), debut victories/early reactions, home stadium factor.
 *     No premature "Briga pelo Título/G4/Z4" or board pressure before teams have played enough games.
 *   - Rounds 4–7 (Primeiras Rodadas): Unbeaten/winning streaks ("Momento na Temporada"), tactical resets,
 *     individual protagonists, initial board reactions, and early Cup/Continental debuts.
 *   - Round 8+ (Tabela Consolidada): Clean table battle reports (Título, G4, Pré-Libertadores, Sul-Americana, Z4)
 *     without wins/goal-difference clutter, plus board satisfaction/dissatisfaction and decisive cup phases.
 */
export function buildComprehensiveClubNewsFeed(input: ComprehensiveClubNewsInput): NewsItem[] {
  const {
    news,
    clubs,
    standings,
    rodadaAtual,
    temporadaAtual,
    clockNowMs,
    activeCups,
    userClub,
    players = [],
    fixtures = [],
    limit = 22,
  } = input;

  const clubById = new Map(clubs.map((c) => [c.id, c]));
  const rankByClubId = new Map<string, { rank: number; row: StandingRow }>();
  standings.forEach((row, idx) => {
    rankByClubId.set(row.clubId, { rank: idx + 1, row });
  });

  const nonMarketNews = news.filter((n) => n.categoria !== 'Mercado');

  // ==================== PRÉ-TEMPORADA (RODADA 0): APENAS ABERTURA REALISTA DA LIGA ====================
  if (rodadaAtual === 0) {
    const preSeasonItems: NewsItem[] = [];
    const r1Fixtures = fixtures.filter((f) => f.rodada === 1);

    if (r1Fixtures.length >= 2) {
      const userR1 = userClub
        ? r1Fixtures.find((f) => f.homeClubId === userClub.id || f.awayClubId === userClub.id)
        : undefined;
      const f1 = userR1 ?? r1Fixtures[0];
      const f2 = r1Fixtures.find((f) => f.id !== f1.id) ?? r1Fixtures[1];
      const h1 = clubById.get(f1.homeClubId)?.nomeCurto ?? f1.homeClubId;
      const a1 = clubById.get(f1.awayClubId)?.nomeCurto ?? f1.awayClubId;
      const h2 = clubById.get(f2.homeClubId)?.nomeCurto ?? f2.homeClubId;
      const a2 = clubById.get(f2.awayClubId)?.nomeCurto ?? f2.awayClubId;

      preSeasonItems.push({
        id: `club_news_preseason_r1_preview_${temporadaAtual}`,
        rodada: 0,
        categoria: 'Rodada',
        subcategoria: 'Pré-Temporada',
        titulo: `Contagem regressiva para a 1ª rodada: ${h1} x ${a1} abre a Série A ${temporadaAtual}`,
        resumo: `Os 20 clubes finalizam a preparação nos CTs antes da estreia oficial. A rodada inaugural também terá ${h2} x ${a2}.`,
        timestamp: clockNowMs,
        clubId: f1.homeClubId,
      });
    }

    if (userClub) {
      const primaryGoal = userClub.objetivos?.[0];
      preSeasonItems.push({
        id: `club_news_preseason_user_board_${userClub.id}_${temporadaAtual}`,
        rodada: 0,
        categoria: 'Bastidores',
        subcategoria: 'Planejamento',
        titulo: `Planejamento no ${userClub.nomeCurto}: diretoria define meta oficial para ${temporadaAtual}`,
        resumo: primaryGoal
          ? `No ${userClub.estadio}, a diretoria alinhou com a comissão técnica o foco na meta "${primaryGoal.titulo}" (${primaryGoal.descricao}).`
          : `A diretoria do ${userClub.nomeCurto} finaliza os preparativos de pré-temporada no ${userClub.estadio}.`,
        timestamp: clockNowMs - 1000,
        clubId: userClub.id,
      });
    }

    const combinedPre = [...preSeasonItems, ...nonMarketNews];
    const seenPre = new Set<string>();
    const dedupedPre: NewsItem[] = [];
    for (const item of combinedPre) {
      if (seenPre.has(item.id)) continue;
      seenPre.add(item.id);
      dedupedPre.push(item);
      if (dedupedPre.length >= Math.min(limit, 3)) break;
    }
    return dedupedPre;
  }

  // ==================== TEMPORADA EM ANDAMENTO (RODADA 1..38): CRONOLOGIA PROGRESSIVA ====================
  // Build round-by-round news packets from the current round back through recent completed rounds
  // so the feed grows organically as rounds pass instead of dumping everything on day one.
  const lookbackRounds = Math.min(rodadaAtual, 4);

  const evaluatedBoards = clubs.map((club) => {
    const st = rankByClubId.get(club.id);
    const rank = st?.rank ?? 10;
    const primaryGoal = club.objetivos?.[0];
    const riskyGoal = club.objetivos?.find(
      (o) => !o.concluido && (o.progresso < 42 || (typeof o.metaPosicao === 'number' && rank > o.metaPosicao + 2))
    );
    const metGoal = club.objetivos?.find(
      (o) => o.concluido || o.progresso >= 70 || (typeof o.metaPosicao === 'number' && rank <= o.metaPosicao)
    );
    const expectedRank = club.reputacao >= 86 ? 4 : club.reputacao >= 81 ? 6 : club.reputacao >= 76 ? 10 : 15;
    const overperformingScore =
      (club.confiancaDiretoria - 65) +
      (expectedRank - rank) * 2.5 +
      (metGoal ? 12 : 0);
    const underperformingScore =
      (65 - club.confiancaDiretoria) +
      (rank - expectedRank) * 2.8 +
      (riskyGoal ? 15 : 0);

    return {
      club,
      rank,
      primaryGoal,
      riskyGoal,
      metGoal,
      expectedRank,
      overperformingScore,
      underperformingScore,
    };
  });

  const happyPool = [...evaluatedBoards].sort((a, b) => b.overperformingScore - a.overperformingScore).slice(0, 6);
  const pressPool = [...evaluatedBoards]
    .sort((a, b) => b.underperformingScore - a.underperformingScore)
    .slice(0, 6);

  const buildCupHighlightForRound = (r: number): NewsItem[] => {
    if (!activeCups || r < 2) return [];
    const items: NewsItem[] = [];

    const pickCupNews = (
      cup: SeasonCupsState['libertadores'],
      subcat: string,
      compKey: string
    ): NewsItem | null => {
      const partById = new Map(cup.participants.map((p) => [p.id, p]));
      const brParticipants = cup.participants.filter((p) => p.pais === 'BRA' || p.isSerieAClub);

      if (cup.campeaoNome && r >= 32) {
        return {
          id: `club_news_${compKey}_champ_${temporadaAtual}_r${r}`,
          rodada: r,
          categoria: 'Título',
          subcategoria: subcat,
          titulo: `${subcat}: ${cup.campeaoNome} conquista o título oficial da temporada ${temporadaAtual}!`,
          resumo: `Campanha histórica coroada na Grande Final da ${cup.nome} ${temporadaAtual}.`,
          timestamp: clockNowMs,
          clubId: cup.campeaoClubId,
        };
      }

      const activeOrFinishedTies = [...cup.knockoutTies, ...(cup.preStageTies ?? [])];
      const finishedTies = activeOrFinishedTies.filter((t) => t.status === 'encerrado');
      const liveOrScheduledTies = activeOrFinishedTies.filter((t) => t.status !== 'encerrado');

      if (finishedTies.length > 0 && r % 2 === 1) {
        const recentTies = finishedTies.slice(-3);
        const tieSummaries = recentTies
          .map((t) => {
            const h = partById.get(t.homeClubId)?.nomeCurto ?? t.homeClubId;
            const a = partById.get(t.awayClubId)?.nomeCurto ?? t.awayClubId;
            const w = t.winnerClubId ? partById.get(t.winnerClubId)?.nomeCurto : undefined;
            const aggH = (t.leg1HomeGoals ?? 0) + (t.leg2AwayGoals ?? 0);
            const aggA = (t.leg1AwayGoals ?? 0) + (t.leg2HomeGoals ?? 0);
            return w ? `${h} ${aggH}x${aggA} ${a} (${w} avança)` : `${h} ${aggH}x${aggA} ${a}`;
          })
          .join(' · ');
        const firstClubId = recentTies[0]?.winnerClubId ?? recentTies[0]?.homeClubId;
        return {
          id: `club_news_${compKey}_ko_res_${temporadaAtual}_r${r}`,
          rodada: r,
          categoria: 'Copa',
          subcategoria: subcat,
          titulo: `${subcat} (${cup.faseAtualLabel}): classificados definidos nos confrontos eliminatórios`,
          resumo: `Destaques da ${cup.nome}: ${tieSummaries}.`,
          timestamp: clockNowMs,
          clubId: firstClubId && clubById.has(firstClubId) ? firstClubId : undefined,
        };
      }

      if (cup.groups && cup.groups.length > 0) {
        const allGroupRows: Array<{ groupName: string; row: TournamentGroupRow; rankInGroup: number }> = [];
        for (const g of cup.groups) {
          g.standings.forEach((row, idx) => {
            allGroupRows.push({ groupName: g.nome, row, rankInGroup: idx + 1 });
          });
        }
        const brGroupRows = allGroupRows
          .filter((x) => x.row.pais === 'BRA' || clubById.has(x.row.clubId))
          .sort((a, b) => b.row.pontos - a.row.pontos || b.row.saldoGols - a.row.saldoGols || a.rankInGroup - b.rankInGroup);

        const anyGroupGamesPlayed = allGroupRows.some((x) => x.row.jogos > 0);
        if (anyGroupGamesPlayed && brGroupRows.length > 0) {
          const topBr = brGroupRows.slice(0, 4);
          const cleanClubsList = topBr
            .map((x) => `${x.row.clubName} (${x.rankInGroup}º no ${x.groupName})`)
            .join(', ');
          return {
            id: `club_news_${compKey}_groups_${temporadaAtual}_r${r}`,
            rodada: r,
            categoria: 'Copa',
            subcategoria: subcat,
            titulo: `${subcat}: ${topBr[0].row.clubName} e representantes brasileiros brigam pela classificação nos grupos`,
            resumo: `Panorama dos clubes brasileiros na Fase de Grupos da ${cup.nome}: ${cleanClubsList}.`,
            timestamp: clockNowMs,
            clubId: clubById.has(topBr[0].row.clubId) ? topBr[0].row.clubId : undefined,
          };
        }
      }

      if (liveOrScheduledTies.length > 0) {
        const startIdx = (r * 2) % Math.max(1, liveOrScheduledTies.length);
        const sampleTies = [
          ...liveOrScheduledTies.slice(startIdx, startIdx + 3),
          ...liveOrScheduledTies.slice(0, Math.max(0, 3 - (liveOrScheduledTies.length - startIdx))),
        ].slice(0, 3);
        const tiePreview = sampleTies
          .map((t) => {
            const h = partById.get(t.homeClubId)?.nomeCurto ?? t.homeClubId;
            const a = partById.get(t.awayClubId)?.nomeCurto ?? t.awayClubId;
            if (t.status === 'em_andamento' && typeof t.leg1HomeGoals === 'number') {
              return `${h} ${t.leg1HomeGoals}x${t.leg1AwayGoals ?? 0} ${a} (Ida)`;
            }
            return `${h} x ${a}`;
          })
          .join(' · ');
        const brFocus = sampleTies.find(
          (t) => clubById.has(t.homeClubId) || clubById.has(t.awayClubId)
        );
        const focusClubId = brFocus
          ? clubById.has(brFocus.homeClubId)
            ? brFocus.homeClubId
            : brFocus.awayClubId
          : undefined;
        return {
          id: `club_news_${compKey}_ko_prev_${temporadaAtual}_r${r}`,
          rodada: r,
          categoria: 'Copa',
          subcategoria: subcat,
          titulo: `${subcat} (${cup.faseAtualLabel}): clubes se preparam para confrontos decisivos`,
          resumo: `Duelos em destaque na ${cup.nome}: ${tiePreview}. Avançar de fase garante premiação importante para o caixa da temporada.`,
          timestamp: clockNowMs,
          clubId: focusClubId,
        };
      }

      if (brParticipants.length > 0) {
        const names = brParticipants.slice(0, 6).map((p) => p.nomeCurto).join(', ');
        return {
          id: `club_news_${compKey}_br_clubs_${temporadaAtual}_r${r}`,
          rodada: r,
          categoria: 'Copa',
          subcategoria: subcat,
          titulo: `${subcat}: ${names} representam o Brasil na disputa continental`,
          resumo: `Os clubes brasileiros dividem atenções entre a Série A e a ${cup.nome} (${cup.faseAtualLabel}) em busca da glória continental.`,
          timestamp: clockNowMs,
          clubId: clubById.has(brParticipants[0].id) ? brParticipants[0].id : undefined,
        };
      }
      return null;
    };

    // Rotate which competition is spotlighted on each round so cups appear organically as the calendar progresses
    const cupOrder: Array<[SeasonCupsState['libertadores'], string, string]> = [
      [activeCups.libertadores, 'CONMEBOL Libertadores', 'lib'],
      [activeCups.copaDoBrasil, 'Copa do Brasil', 'cdb'],
      [activeCups.sulAmericana, 'Copa Sul-Americana', 'sula'],
    ];
    const primaryCup = cupOrder[r % 3];
    const primaryItem = pickCupNews(primaryCup[0], primaryCup[1], primaryCup[2]);
    if (primaryItem) items.push(primaryItem);

    // On multi-competition cup weeks (or when r === rodadaAtual and r >= 4), add a second cup update
    if (r === rodadaAtual && r >= 4) {
      const secondaryCup = cupOrder[(r + 1) % 3];
      const secItem = pickCupNews(secondaryCup[0], secondaryCup[1], secondaryCup[2]);
      if (secItem) items.push(secItem);
    }

    return items;
  };

  const buildTableBattleItemForRound = (r: number, kind: 'title' | 'g4' | 'prelib' | 'sula' | 'z4'): NewsItem | null => {
    if (standings.length < 20 || r < 4) return null;
    const isEarly = r <= 9;
    const isMid = r >= 10 && r <= 27;
    const r1 = standings[0];
    const r2 = standings[1];
    const r3 = standings[2];
    const r4 = standings[3];
    const r5 = standings[4];
    const r6 = standings[5];
    const r7 = standings[6];
    const r8 = standings[7];
    const r9 = standings[8];
    const r10 = standings[9];
    const r11 = standings[10];
    const r12 = standings[11];
    const r13 = standings[12];
    const r14 = standings[13];
    const r15 = standings[14];
    const r16 = standings[15];
    const r17 = standings[16];
    const r18 = standings[17];
    const r19 = standings[18];
    const r20 = standings[19];

    if (kind === 'title') {
      const titleTitle = isEarly
        ? `Primeiros passos no topo: ${r1.clubName} puxa a fila seguido por ${r2.clubName} e ${r3.clubName}`
        : isMid
          ? `Briga pelo Título: ${r1.clubName}, ${r2.clubName} e ${r3.clubName} disputam a ponta da Série A`
          : `Reta final pelo Título: ${r1.clubName}, ${r2.clubName} e ${r3.clubName} brigam diretamente pela taça`;
      const titleSummary = isEarly
        ? `Com as primeiras rodadas concluídas, ${r1.clubName}, ${r2.clubName} e ${r3.clubName} abrem vantagem no topo da tabela, enquanto ${r4.clubName} e ${r5.clubName} acompanham de perto.`
        : `${r1.clubName}, ${r2.clubName} e ${r3.clubName} sustentam a disputa direta pela liderança da Série A ${temporadaAtual}, mantendo ${r4.clubName} na perseguição imediata.`;
      return {
        id: `club_news_title_r${r}_${temporadaAtual}`,
        rodada: r,
        categoria: 'Rodada',
        subcategoria: 'Briga pelo Título',
        titulo: titleTitle,
        resumo: titleSummary,
        timestamp: clockNowMs,
        clubId: r1.clubId,
      };
    }

    if (kind === 'g4') {
      return {
        id: `club_news_g4_r${r}_${temporadaAtual}`,
        rodada: r,
        categoria: 'Rodada',
        subcategoria: 'Briga pelo G4',
        titulo: isEarly
          ? `Pelotão de frente: ${r1.clubName}, ${r2.clubName}, ${r3.clubName} e ${r4.clubName} defendem espaço no G4`
          : `Briga pelo G4: ${r1.clubName}, ${r2.clubName}, ${r3.clubName} e ${r4.clubName} ocupam a zona direta da Libertadores`,
        resumo: `${r1.clubName}, ${r2.clubName}, ${r3.clubName} e ${r4.clubName} formam o bloco dos quatro primeiros, com ${r5.clubName} e ${r6.clubName} pressionando logo atrás.`,
        timestamp: clockNowMs,
        clubId: r4.clubId,
      };
    }

    if (kind === 'prelib') {
      return {
        id: `club_news_prelib_r${r}_${temporadaAtual}`,
        rodada: r,
        categoria: 'Rodada',
        subcategoria: 'Pré-Libertadores',
        titulo: isEarly
          ? `Faixa do G6: ${r5.clubName} e ${r6.clubName} se posicionam na zona da Pré-Libertadores`
          : `Briga pela Pré-Libertadores: ${r5.clubName} e ${r6.clubName} disputam espaço com ${r7.clubName} e ${r8.clubName}`,
        resumo: `${r5.clubName} e ${r6.clubName} defendem lugar no G6 diante da aproximação direta de ${r7.clubName} e ${r8.clubName}.`,
        timestamp: clockNowMs,
        clubId: r5.clubId,
      };
    }

    if (kind === 'sula') {
      return {
        id: `club_news_sula_zone_r${r}_${temporadaAtual}`,
        rodada: r,
        categoria: 'Rodada',
        subcategoria: 'Vaga Sul-Americana',
        titulo: isEarly
          ? `Equilíbrio no bloco intermediário: ${r7.clubName}, ${r9.clubName} e ${r12.clubName} buscam embalar`
          : `Briga pela Sul-Americana: de ${r7.clubName} a ${r12.clubName}, clubes disputam vaga continental`,
        resumo: `${r7.clubName}, ${r8.clubName}, ${r9.clubName}, ${r10.clubName}, ${r11.clubName} e ${r12.clubName} compõem a faixa de classificação à Copa Sul-Americana, com ${r13.clubName} e ${r14.clubName} tentando encostar no pelotão.`,
        timestamp: clockNowMs,
        clubId: r7.clubId,
      };
    }

    return {
      id: `club_news_z4_r${r}_${temporadaAtual}`,
      rodada: r,
      categoria: 'Bastidores',
      subcategoria: 'Briga no Z4',
      titulo: isEarly
        ? `Alerta nas últimas posições: ${r17.clubName}, ${r18.clubName}, ${r19.clubName} e ${r20.clubName} buscam reação`
        : `Briga no Z4: ${r17.clubName}, ${r18.clubName}, ${r19.clubName} e ${r20.clubName} tentam sair da zona de rebaixamento`,
      resumo: `${r17.clubName}, ${r18.clubName}, ${r19.clubName} e ${r20.clubName} buscam somar pontos para ultrapassar ${r15.clubName} e ${r16.clubName} e deixar as quatro últimas colocações.`,
      timestamp: clockNowMs,
      clubId: r17.clubId,
    };
  };

  // Build 3–4 realistic stories for each completed round `r` (newest round first)
  const chronologicalGenerated: NewsItem[] = [];

  for (let offset = 0; offset < lookbackRounds; offset++) {
    const r = rodadaAtual - offset;
    if (r <= 0) continue;
    const isEarly = r <= 7;
    const roundPacket: NewsItem[] = [];

    // 1. GIRO DA RODADA: Real match results from round `r`
    const roundPlayed = fixtures.filter((f) => f.rodada === r && f.result);
    if (roundPlayed.length >= 2) {
      const userFx = userClub
        ? roundPlayed.find((f) => f.homeClubId === userClub.id || f.awayClubId === userClub.id)
        : undefined;
      const pickFx1 = userFx ?? roundPlayed[r % roundPlayed.length];
      const otherPlayed = roundPlayed.filter((f) => f.id !== pickFx1.id);
      const pickFx2 = otherPlayed[r % otherPlayed.length] ?? roundPlayed[(r + 1) % roundPlayed.length];
      const h1 = clubById.get(pickFx1.homeClubId)?.nomeCurto ?? pickFx1.homeClubId;
      const a1 = clubById.get(pickFx1.awayClubId)?.nomeCurto ?? pickFx1.awayClubId;
      const h2 = clubById.get(pickFx2.homeClubId)?.nomeCurto ?? pickFx2.homeClubId;
      const a2 = clubById.get(pickFx2.awayClubId)?.nomeCurto ?? pickFx2.awayClubId;
      roundPacket.push({
        id: `club_news_round_clashes_r${r}_${temporadaAtual}`,
        rodada: r,
        categoria: 'Rodada',
        subcategoria: 'Giro da Rodada',
        titulo:
          r === 1
            ? `Estreia na Série A: ${h1} ${pickFx1.result!.homeGoals}x${pickFx1.result!.awayGoals} ${a1} movimenta a 1ª rodada`
            : `Giro dos Clubes na Rodada ${r}: resultados mexem com o ambiente das equipes`,
        resumo: `Entre os confrontos realizados na Rodada ${r}, ${h1} ${pickFx1.result!.homeGoals}x${pickFx1.result!.awayGoals} ${a1} e ${h2} ${pickFx2.result!.homeGoals}x${pickFx2.result!.awayGoals} ${a2} repercutiram diretamente no planejamento das comissões técnicas.`,
        timestamp: clockNowMs,
        clubId: pickFx1.homeClubId,
      });
    }

    // 2. MOMENTO / AJUSTES / DESEMPENHO / FORÇA EM CASA / ELENCO (1–2 rotating stories per round based on real stats)
    if (r === 1) {
      // On Round 1, only highlight clubs that actually won their debut match + home stadium factor
      const r1Winners = roundPlayed
        .map((f) => {
          if (!f.result) return null;
          if (f.result.homeGoals > f.result.awayGoals) return clubById.get(f.homeClubId);
          if (f.result.awayGoals > f.result.homeGoals) return clubById.get(f.awayClubId);
          return null;
        })
        .filter((c): c is Club => Boolean(c));

      if (r1Winners.length > 0) {
        const w1 = r1Winners[0];
        const w2 = r1Winners[1];
        roundPacket.push({
          id: `club_news_debut_win_${w1.id}_r1_${temporadaAtual}`,
          rodada: 1,
          categoria: 'Rodada',
          subcategoria: 'Momento na Temporada',
          titulo: w2
            ? `Estreia com pé direito: ${w1.nomeCurto} e ${w2.nomeCurto} largam vencendo na Série A`
            : `Estreia com vitória: ${w1.nomeCurto} soma os primeiros 3 pontos na Série A`,
          resumo: `O triunfo na rodada de abertura dá tranquilidade para a comissão técnica do ${w1.nomeCurto} (${w1.tatica.formacao} · ${w1.tatica.modeloJogo}) dar sequência ao trabalho no início da temporada.`,
          timestamp: clockNowMs,
          clubId: w1.id,
        });
      }
    } else {
      // Round 2+: Rotate realistic season storylines (hot streaks, tactical adjustments, attack/defense, stadium factor, squad rotation, protagonists)
      const storySlot = r % 3;

      if (storySlot === 0) {
        const hotClubs = standings.filter((row) => {
          const f = row.forma.slice(-3);
          return f.length >= 2 && f.filter((x) => x === 'V').length >= 2;
        });
        if (hotClubs.length > 0) {
          const pickHot = hotClubs[r % hotClubs.length];
          const hotClubObj = clubById.get(pickHot.clubId);
          const secondHot = hotClubs.length > 1 ? hotClubs[(r + 1) % hotClubs.length] : null;
          roundPacket.push({
            id: `club_news_hot_streak_${pickHot.clubId}_r${r}_${temporadaAtual}`,
            rodada: r,
            categoria: 'Rodada',
            subcategoria: 'Momento na Temporada',
            titulo: isEarly
              ? `Bom começo de temporada: ${pickHot.clubName} ganha moral com sequência positiva`
              : `Embalo na temporada: ${pickHot.clubName} vive grande fase e ganha força na Série A`,
            resumo:
              secondHot && secondHot.clubId !== pickHot.clubId
                ? `O elenco do ${pickHot.clubName} (${hotClubObj?.tatica.formacao ?? '4-3-3'} · ${hotClubObj?.tatica.modeloJogo ?? 'Equilibrado'}) mostra entrosamento e divide os holofotes do momento positivo com o ${secondHot.clubName}.`
                : `Com encaixe tático no esquema ${hotClubObj?.tatica.formacao ?? '4-3-3'} (${hotClubObj?.tatica.modeloJogo ?? 'Equilibrado'}), o ${pickHot.clubName} eleva a confiança do vestiário no ${hotClubObj?.estadio ?? 'clube'}.`,
            timestamp: clockNowMs,
            clubId: pickHot.clubId,
          });
        }
      } else if (storySlot === 1) {
        const strugglingClubs = [...standings]
          .reverse()
          .filter((row) => row.jogos >= 2 && (row.forma[row.forma.length - 1] === 'D' || row.vitorias === 0));
        if (strugglingClubs.length > 0) {
          const pickStruggle = strugglingClubs[r % strugglingClubs.length];
          const stClubObj = clubById.get(pickStruggle.clubId);
          roundPacket.push({
            id: `club_news_tactical_reset_${pickStruggle.clubId}_r${r}_${temporadaAtual}`,
            rodada: r,
            categoria: 'Bastidores',
            subcategoria: 'Ajustes na Temporada',
            titulo: isEarly
              ? `Ajustes na equipe: ${pickStruggle.clubName} prepara mudanças para reagir nas próximas rodadas`
              : `Sinal de alerta: ${pickStruggle.clubName} busca corrigir rota após tropeços na Série A`,
            resumo: `A comissão técnica do ${pickStruggle.clubName} trabalha no CT para ajustar o modelo "${stClubObj?.tatica.modeloJogo ?? 'Equilibrado'}" e recuperar a confiança do elenco já no próximo compromisso.`,
            timestamp: clockNowMs,
            clubId: pickStruggle.clubId,
          });
        }
      } else {
        const bestAttack = [...standings].sort((a, b) => b.golsPro - a.golsPro)[0];
        const bestDefense = [...standings].sort((a, b) => a.golsContra - b.golsContra)[0];
        if (bestAttack && bestDefense && bestAttack.golsPro > 0) {
          roundPacket.push({
            id: `club_news_att_def_r${r}_${temporadaAtual}`,
            rodada: r,
            categoria: 'Rodada',
            subcategoria: 'Desempenho dos Clubes',
            titulo: `Eficiência em campo: ${bestAttack.clubName} se destaca no volume ofensivo e ${bestDefense.clubName} na organização defensiva`,
            resumo: `Com os jogos disputados até a Rodada ${r}, o ataque do ${bestAttack.clubName} e o sistema defensivo do ${bestDefense.clubName} vêm sendo pontos fortes na construção de suas campanhas.`,
            timestamp: clockNowMs,
            clubId: bestAttack.clubId,
          });
        }
      }

      // Alternate secondary club-season story: Protagonists (even rounds >= 2) vs Squad/Stadium (odd rounds >= 3)
      if (r % 2 === 0 && players.length > 0) {
        const activeScorers = [...players]
          .filter((p) => p.clubeId && (p.stats?.gols ?? 0) > 0)
          .sort((a, b) => (b.stats?.gols ?? 0) - (a.stats?.gols ?? 0) || (b.stats?.notaMedia ?? 0) - (a.stats?.notaMedia ?? 0));
        if (activeScorers.length >= 2) {
          const p1 = activeScorers[r % Math.min(4, activeScorers.length)];
          const p2 = activeScorers[(r + 1) % Math.min(4, activeScorers.length)];
          const c1 = clubById.get(p1.clubeId ?? '');
          const c2 = clubById.get(p2.clubeId ?? '');
          roundPacket.push({
            id: `club_news_protagonists_r${r}_${temporadaAtual}`,
            rodada: r,
            categoria: 'Rodada',
            subcategoria: 'Protagonistas da Temporada',
            titulo: `Decisivos para seus clubes: ${p1.nome} (${c1?.nomeCurto ?? ''}) e ${p2.nome} (${c2?.nomeCurto ?? ''}) se destacam`,
            resumo: `Com boas atuações até a Rodada ${r}, ${p1.nome} e ${p2.nome} vêm comandando as ações ofensivas de ${c1?.nomeCurto ?? 'seu clube'} e ${c2?.nomeCurto ?? 'sua equipe'}.`,
            timestamp: clockNowMs,
            clubId: c1?.id,
          });
        }
      } else if (r >= 3) {
        const infraClub = clubs[(r * 5 + 1) % clubs.length];
        if (infraClub) {
          const clubPlayers = players.filter((p) => p.clubeId === infraClub.id);
          const injuredCount = clubPlayers.filter((p) => p.lesaoRodadas > 0).length;
          const youngTalent = clubPlayers
            .filter((p) => p.idade <= 22)
            .sort((a, b) => b.potencial - a.potencial)[0];
          roundPacket.push({
            id: `club_news_squad_mgmt_${infraClub.id}_r${r}_${temporadaAtual}`,
            rodada: r,
            categoria: 'Bastidores',
            subcategoria: 'Elenco & Temporada',
            titulo: youngTalent
              ? `Planejamento no ${infraClub.nomeCurto}: rotação de elenco e espaço para ${youngTalent.nome} (${youngTalent.posicao})`
              : `Planejamento no ${infraClub.nomeCurto}: comissão técnica equilibra preparo físico para a sequência de jogos`,
            resumo:
              injuredCount > 0
                ? `Com ${injuredCount} atleta(s) sob cuidados do Departamento Médico, o ${infraClub.nomeCurto} utiliza a estrutura do CT (Nível ${infraClub.infra.staffNivel}) para manter a intensidade entre Série A e Copas.`
                : `Apoiado na estrutura do seu CT (Nível ${infraClub.infra.staffNivel}) e Departamento Médico (Nível ${infraClub.infra.departamentoMedicoNivel}), o ${infraClub.nomeCurto} prepara o grupo para a sequência de jogos.`,
            timestamp: clockNowMs,
            clubId: infraClub.id,
          });
        }
      }
    }

    // 3. DIRETORIA (Somente a partir da Rodada 3, quando já há sequência mínima de jogos para avaliar)
    if (r >= 3) {
      if (r % 2 === 1 && happyPool.length > 0) {
        const item = happyPool[r % happyPool.length];
        const goal = item.metGoal ?? item.primaryGoal;
        const goalText = goal ? `${goal.titulo} (${goal.descricao})` : 'meta esportiva da temporada';
        roundPacket.push({
          id: `club_news_board_happy_${item.club.id}_r${r}_${temporadaAtual}`,
          rodada: r,
          categoria: 'Bastidores',
          subcategoria: 'Diretoria Animada',
          titulo: isEarly
            ? `Clima positivo no ${item.club.nomeCurto}: diretoria aprova campanha inicial (${item.club.confiancaDiretoria}% de confiança)`
            : `Animação no ${item.club.nomeCurto}: diretoria elogia evolução na meta "${goal?.titulo ?? 'Temporada'}"`,
          resumo: `A diretoria do ${item.club.nomeCurto} comemora o desempenho da equipe rumo ao objetivo "${goalText}" (${item.club.confiancaDiretoria}% de aprovação no ${item.club.estadio}).`,
          timestamp: clockNowMs,
          clubId: item.club.id,
        });
      } else if (pressPool.length > 0) {
        const item = pressPool[r % pressPool.length];
        const goal = item.riskyGoal ?? item.primaryGoal;
        const goalText = goal ? `${goal.titulo} (${goal.descricao})` : 'meta estipulada para a temporada';
        const isPressed =
          item.club.confiancaDiretoria < 64 || Boolean(item.riskyGoal) || item.rank > item.expectedRank;
        roundPacket.push({
          id: `club_news_board_press_${item.club.id}_r${r}_${temporadaAtual}`,
          rodada: r,
          categoria: 'Bastidores',
          subcategoria: isPressed ? 'Diretoria Insatisfeita' : 'Cobrança da Diretoria',
          titulo: isEarly
            ? `Bastidores do ${item.club.nomeCurto}: diretoria cobra evolução rápida para não perder terreno`
            : isPressed
              ? `Insatisfação na diretoria do ${item.club.nomeCurto}: pressão aumenta pela meta "${goal?.titulo ?? 'Série A'}"`
              : `Diretoria do ${item.club.nomeCurto} cobra regularidade para atingir a meta "${goal?.titulo ?? 'Temporada'}"`,
          resumo: `Com o índice de aprovação da diretoria em ${item.club.confiancaDiretoria}%, a cúpula do ${item.club.nomeCurto} quer reação em campo para manter o objetivo "${goalText}" no rumo certo.`,
          timestamp: clockNowMs,
          clubId: item.club.id,
        });
      }
    }

    // 4. BRIGAS NA TABELA DA SÉRIE A (A partir da Rodada 4, surgindo gradualmente conforme a tabela ganha forma)
    if (r >= 4) {
      const battleKindsOrder: Array<'title' | 'g4' | 'prelib' | 'sula' | 'z4'> = [
        'title',
        'z4',
        'g4',
        'prelib',
        'sula',
      ];
      // Rounds 4..7: 1 focused table battle per round; Round 8+: 2 focused table battles on the current round
      const primaryBattleKind = battleKindsOrder[r % battleKindsOrder.length];
      const b1 = buildTableBattleItemForRound(r, primaryBattleKind);
      if (b1) roundPacket.push(b1);

      if (r >= 8 && r === rodadaAtual) {
        const secondaryBattleKind = battleKindsOrder[(r + 1) % battleKindsOrder.length];
        const b2 = buildTableBattleItemForRound(r, secondaryBattleKind);
        if (b2) roundPacket.push(b2);
      }
    }

    // 5. COPAS (Libertadores, Sul-Americana, Copa do Brasil — progressivo conforme as fases ocorrem)
    const cupRoundItems = buildCupHighlightForRound(r);
    roundPacket.push(...cupRoundItems);

    chronologicalGenerated.push(...roundPacket);
  }

  // Assign monotonically decreasing timestamps so the newest round stories appear first, followed by prior rounds
  const timestampedGenerated = chronologicalGenerated.map((item, idx) => ({
    ...item,
    timestamp: clockNowMs - idx * 1000,
  }));

  // Scale total visible cap organically with season progress so Round 1 has ~3-4 realistic items,
  // growing round by round up to `limit` as the season unfolds
  const progressiveCap = Math.min(limit, Math.max(3, rodadaAtual * 4));

  const combined = [...timestampedGenerated, ...nonMarketNews.filter((n) => n.rodada <= rodadaAtual)];
  const seen = new Set<string>();
  const deduped: NewsItem[] = [];
  for (const item of combined) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    deduped.push(item);
    if (deduped.length >= progressiveCap) break;
  }
  return deduped;
}





