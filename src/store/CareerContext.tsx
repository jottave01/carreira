import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AdminLogEntry,
  AppNotification,
  BidEntry,
  CareerConfig,
  CareerPhase,
  CareerState,
  ChatMessage,
  Club,
  ClubInfrastructure,
  ClubTactics,
  Fixture,
  FormationName,
  GameModel,
  IncomingTransferOffer,
  LivePosture,
  LobbyParticipant,
  MainTab,
  MatchCommand,
  MatchResult,
  Player,
  ThemeMode,
  TransferAuction,
} from '../types/domain';
import { createInitialClubs } from '../data/clubs2026';
import { generateAllSquads, recalculatePlayerOverall, recalculatePlayerValue } from '../data/squadGenerator';
import { generateMarketPool } from '../data/marketGenerator';
import { computeStandings, formatDateTimeBRT, formatScheduledTimeBRT, generateBrasileiraoSchedule } from '../engine/schedule';
import {
  applyLiveCupFixturesToSeasonCups,
  buildPendingCupLiveFixturesForRound,
  getOrBuildSeasonCups,
  resolveAnyClubAndSquadForLiveMatch,
} from '../engine/continentalCups';
import { simulateMatch } from '../engine/matchEngine';
import { compareMatchCommands } from '../engine/matchEvents';
import {
  computeAwayMatchLogisticsCost,
  computeClubMonthlyWageCap,
  computeHomeStadiumMaintenanceCost,
} from '../engine/matchEconomy';
import { LivePlaybackSpeed, getLiveEventDurationMs } from '../engine/liveStats';
import { advanceToNextSeason, applyRoundResultsToCareer } from '../engine/careerSimulation';
import { FINANCE_LEDGER_MAX_RECORDS, settleCupPrizesAndTrophies } from '../engine/prizeEconomy';
import {
  buildMarketWindowSummaryNotification,
  mergeAndPruneNotifications,
} from '../engine/notifications';
import { autoPickLineup } from '../engine/formations';
import {
  advanceNaturalIncomingOffers,
  computeNextIncomingOfferAtMs,
  evaluateIncomingOfferCounterOffer,
  evaluateTransferProposal,
  generateSingleNaturalIncomingOffer,
  isTransferWindowOpenForBots,
  mergeSynchronizedAuctions,
  recomputeReservedCashFromAuctions,
  resolveAuctionWinnerSmart,
  runIntelligentBotTransferStep,
} from '../engine/transferNegotiation';
import { choosePreMatchBotTactics } from '../services/aiTacticsService';
import { SavedCareerSummary, dataRepository } from '../services/dataRepository';
import { chooseFresherCareerState } from '../services/careerPersistence';
import {
  AuctionSyncPayload,
  TacticsUpdatedPayload,
  realtimeService,
} from '../services/realtimeService';
import { getSupabaseClient, isOnlineMode, isSupabaseConfigured } from '../services/supabaseClient';
import type { AuthSession } from '../services/authService';
import { OnlineSyncClient } from '../online/syncClient';
import {
  livePlaybackStore,
  type LivePlaybackState,
} from '../online/livePlaybackStore';
import {
  buildMatchTimeline,
  computeClockDerivedPlayhead,
  type MatchTimeline,
} from '../online/liveMatchTimeline';
import {
  dispatchOnlineMatchCommand,
  liveRoundMetaStore,
  reconstructDeterministicLiveMatch,
} from '../online/liveMatchSync';
import {
  MAX_CHAT_LENGTH,
  claimClubOnline,
  closeDueAuctionOnline,
  commitTacticsOnline,
  createCareerOnline,
  extractRoomCode,
  fetchClubTacticsRevsOnline,
  fetchIncomingOffersOnline,
  fetchNewsIncrementalOnline,
  fetchRecentChatOnline,
  joinCareerByCodeOnline,
  openAuctionOnline,
  placeBidOnline,
  respondIncomingOfferOnline,
  sendChatOnline,
  startCareerPhaseOnline,
  triggerSeasonRolloverOnline,
} from '../online/onlineActions';
import { serverClockStore } from '../online/useServerClock';
import { getUsageSnapshot } from '../online/usageMeter';
import { audioService } from '../services/audioService';
import { applyDynamicClubTheme, formatBRL } from '../design/tokens';

export type { LivePlaybackState };

function broadcastAuctionDiff(
  before: CareerState,
  after: CareerState,
  updatedAt: number
): void {
  if (before.auctions === after.auctions) return;
  const beforeById = new Map(before.auctions.map((a) => [a.id, a]));
  const changedAuctions = after.auctions.filter((a) => {
    const prev = beforeById.get(a.id);
    if (!prev) return true;
    return (
      prev.status !== a.status ||
      prev.encerraEm !== a.encerraEm ||
      prev.extensoesAntiSnipe !== a.extensoesAntiSnipe ||
      prev.lanceAtual.id !== a.lanceAtual.id ||
      prev.lances.length !== a.lances.length
    );
  });
  if (changedAuctions.length === 0) return;

  const beforeNewsIds = new Set(before.news.map((n) => n.id));
  const freshNews = after.news.filter((n) => !beforeNewsIds.has(n.id)).slice(0, 8);
  const payload: AuctionSyncPayload = {
    auctions: changedAuctions,
    news: freshNews.length > 0 ? freshNews : undefined,
    updatedAt,
  };
  queueMicrotask(() => {
    realtimeService.publish('auction_bid', payload);
  });
}

function getPositionSectorKey(pos: Player['posicao']): 'GOL' | 'DEF' | 'MEI' | 'ATA' {
  if (pos === 'GOL') return 'GOL';
  if (pos === 'ZAG' || pos === 'LD' || pos === 'LE') return 'DEF';
  if (pos === 'VOL' || pos === 'MC' || pos === 'MEI') return 'MEI';
  return 'ATA';
}

function integrateSigningIntoLineup(club: Club, squad: Player[], signedPlayer: Player): ClubTactics {
  if (club.ownerId === null || club.tatica.titulares.length < Math.min(11, squad.length)) {
    return { ...club.tatica, ...autoPickLineup(squad, club.tatica.formacao) };
  }
  const byId = new Map(squad.map((p) => [p.id, p]));
  const nextTit = club.tatica.titulares.filter((id) => byId.has(id) && id !== signedPlayer.id);
  const nextBan = club.tatica.banco.filter((id) => byId.has(id) && id !== signedPlayer.id);

  if (nextTit.length < Math.min(11, squad.length)) {
    return { ...club.tatica, ...autoPickLineup(squad, club.tatica.formacao) };
  }

  const sector = getPositionSectorKey(signedPlayer.posicao);
  let replaceIdx = -1;
  let weakestOvr = Infinity;
  nextTit.forEach((id, idx) => {
    const starter = byId.get(id);
    if (!starter) return;
    if (getPositionSectorKey(starter.posicao) === sector && starter.overall < weakestOvr) {
      weakestOvr = starter.overall;
      replaceIdx = idx;
    }
  });

  if (replaceIdx >= 0 && signedPlayer.overall > weakestOvr) {
    const displacedId = nextTit[replaceIdx];
    nextTit[replaceIdx] = signedPlayer.id;
    return {
      ...club.tatica,
      titulares: nextTit,
      banco: [displacedId, ...nextBan].slice(0, 12),
    };
  }

  return {
    ...club.tatica,
    titulares: nextTit,
    banco: [signedPlayer.id, ...nextBan].slice(0, 12),
  };
}

export interface ToastItem {
  id: string;
  titulo: string;
  mensagem?: string;
  tipo: 'info' | 'sucesso' | 'alerta' | 'erro';
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function createDefaultConfig(overrides?: Partial<CareerConfig>): CareerConfig {
  const id = `br26_${Math.random().toString(36).slice(2, 8)}`;
  const roomCode = overrides?.roomCode ?? generateRoomCode(6);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://brasileirao2026.app';
  return {
    id,
    nome: 'Brasileirão 2026',
    numHumanos: 4,
    temporadas: 0, // 0 = ilimitado
    idioma: 'pt-BR',
    rodadasPorDia: 2,
    horarioRodada1: '19:00',
    horarioRodada2: '21:30',
    fusoHorario: 'America/Sao_Paulo',
    duracaoPartidaMinutos: 12,
    intervaloMinutos: 2,
    janelaInicialHoras: 24,
    duracaoLeilaoHoras: 5,
    antiSnipeMinutos: 5,
    preset: 'Realista',
    dificuldadeContratacao: 'Normal',
    nivelBots: 76,
    frequenciaLesoes: 35,
    intensidadeFadiga: 55,
    rigorCartoes: 55,
    aleatoriedade: 50,
    rigorFinanceiro: 65,
    ritmoEvolucao: 60,
    tetoFolhaMultiplicador: 0.72,
    limiteElenco: 32,
    multaRescisoriaMultiplicador: 2.5,
    multiplicadorBilheteria: 1,
    multiplicadorTv: 1,
    multiplicadorPatrocinio: 1,
    criadoEm: Date.now(),
    roomCode,
    linkConvite: `${origin}/?sala=${roomCode}`,
    ...overrides,
  };
}

function seedInitialIncomingOffers(
  targetClub: Club,
  allClubs: Club[],
  allPlayers: Player[],
  nowMs: number
): IncomingTransferOffer[] {
  const first = generateSingleNaturalIncomingOffer({
    targetClub,
    allClubs,
    allPlayers,
    nowMs,
    existingOffers: [],
    seedOffset: 1,
  });
  return first ? [first] : [];
}

function buildFreshCareerState(
  config: CareerConfig,
  userName: string,
  initialPhase: CareerPhase,
  autoClaimClubId?: string,
  authUser?: { userId: string; displayName: string } | null
): CareerState {
  const now = Date.now();
  const baseClubs = createInitialClubs();
  const { clubs: initialClubs, players } = generateAllSquads(baseClubs);
  const marketPool = generateMarketPool();
  const userId = authUser?.userId ?? 'user_admin_1';
  const resolvedUserName = authUser?.displayName || userName || 'Técnico Admin';
  const windowEnds = now + config.janelaInicialHoras * 3600_000;

  // Strictly ONLY real creator in room participants — invited friends join via room code (zero random peers/bots)
  const initialParticipants: LobbyParticipant[] = [
    {
      id: userId,
      nome: resolvedUserName,
      avatarCor: '#166534',
      iniciais: resolvedUserName.slice(0, 2).toUpperCase(),
      isAdmin: true,
      isOnline: true,
      clubeId: autoClaimClubId ?? null,
      joinedAt: now,
    },
  ];

  const clubs = initialClubs.map((c) => {
    if (autoClaimClubId && c.id === autoClaimClubId) {
      return { ...c, ownerId: userId, ownerName: resolvedUserName };
    }
    return c;
  });

  const fixtures = generateBrasileiraoSchedule(clubs, config, 2026, windowEnds);

  // Seed 1 active public auction only once career is active (keep lobby clean while friends join)
  const featuredMarketPlayer =
    marketPool.find((p) => p.overall >= 77 && p.overall <= 81 && p.valorMercado <= 65_000_000) ??
    marketPool[0];
  const botClub = clubs.find((c) => c.id === 'botafogo' && c.id !== autoClaimClubId) ?? clubs[2];
  const seedBid: BidEntry = {
    id: `bid_seed_${config.id}_1`,
    clubId: botClub.id,
    clubName: botClub.nomeCurto,
    ownerName: botClub.ownerName ?? 'Bot IA',
    isBot: botClub.ownerId === null,
    valorTransferencia: Math.round(featuredMarketPlayer.valorMercado * 0.95),
    salarioMensal: featuredMarketPlayer.salarioMensal,
    duracaoAnos: 4,
    timestamp: now - 15 * 60_000,
  };

  const initialAuctions: TransferAuction[] =
    initialPhase === 'lobby'
      ? []
      : [
          {
            id: `auc_${config.id}_${featuredMarketPlayer.id}`,
            playerId: featuredMarketPlayer.id,
            playerSnapshot: featuredMarketPlayer,
            status: 'ativo',
            abertoEm: now - 15 * 60_000,
            encerraEm: now + config.duracaoLeilaoHoras * 3600_000 - 15 * 60_000,
            extensoesAntiSnipe: 0,
            lances: [seedBid],
            lanceAtual: seedBid,
            participantesClubIds: [botClub.id],
          },
        ];

  const claimedUserClub = autoClaimClubId ? clubs.find((c) => c.id === autoClaimClubId) : undefined;
  const initialIncomingOffers = claimedUserClub
    ? seedInitialIncomingOffers(claimedUserClub, clubs, players, now)
    : [];

  const baseState: CareerState = {
    version: '2026.3.0',
    phase: initialPhase,
    config,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    janelaAbertaAte: windowEnds,
    clockNowMs: now,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: userId,
    currentUserName: resolvedUserName,
    participants: initialParticipants,
    chat: [
      {
        id: 'chat_sys_1',
        senderId: 'system',
        senderName: 'CBF 2026',
        senderColor: '#166534',
        texto: `Sala "${config.nome}" criada! Compartilhe o código ${config.roomCode ?? config.id} e escolha seu clube.`,
        timestamp: now,
        tipo: 'system',
      },
    ],
    clubs: recomputeReservedCashFromAuctions(clubs, initialAuctions),
    players,
    marketPool,
    watchlistIds: marketPool
      .filter((p) => p.id !== featuredMarketPlayer.id && p.overall >= 80 && p.overall <= 85)
      .slice(0, 2)
      .map((p) => p.id),
    auctions: initialAuctions,
    incomingOffers: initialIncomingOffers,
    nextIncomingOfferAtMs: computeNextIncomingOfferAtMs(now, players.length),
    transfers: [],
    fixtures,
    standingsPreviousOrder: {},
    news: [
      {
        id: 'news_init_1',
        rodada: 0,
        categoria: 'Mercado',
        titulo: 'Janela de transferências aberta por 24h antes da Rodada 1',
        resumo: `${botClub.nomeCurto} abriu leilão público por ${featuredMarketPlayer.nome} (${featuredMarketPlayer.clubeAtualNome}).`,
        timestamp: now,
        clubId: botClub.id,
      },
      {
        id: 'news_init_2',
        rodada: 0,
        categoria: 'Bastidores',
        titulo: 'Tabela oficial do Brasileirão Série A 2026 definida',
        resumo: `Serão 38 rodadas em pontos corridos, 2 rodadas por dia (${config.horarioRodada1} e ${config.horarioRodada2}, horário de Brasília).`,
        timestamp: now - 60_000,
      },
    ],
    notifications: [
      buildMarketWindowSummaryNotification({
        rodadaAtual: 0,
        temporadaAtual: 2026,
        timestamp: now,
      }),
      {
        id: 'notif_init_2',
        titulo: 'Leilão em andamento',
        mensagem: `${featuredMarketPlayer.nome} está em disputa no mercado por ${formatBRL(seedBid.valorTransferencia, true)}.`,
        tipo: 'leilao',
        categoria: 'janela',
        lida: false,
        timestamp: now - 1000,
      },
    ],
    adminLogs: [
      {
        id: 'log_init_1',
        timestamp: now,
        ator: userName || 'Admin',
        acao: 'Carreira criada',
        detalhe: `${config.nome} (${config.preset}, ${config.numHumanos} humanos)`,
      },
    ],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: now,
    stateRevision: 1,
  };

  if (initialPhase === 'active') {
    return runIntelligentBotTransferStep(baseState, {
      maxOpenAuctions: 3,
      maxBids: 1,
      maxConcurrentBotAuctions: 12,
      seedOffset: 1,
    });
  }
  return baseState;
}

interface CareerContextValue {
  state: CareerState;
  userClub: Club | null;
  standings: ReturnType<typeof computeStandings>;
  activeTab: MainTab;
  tabDirection: number;
  setActiveTab: (tab: MainTab) => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
  newlySignedPlayer: { player: Player; club: Club; fee: number } | null;
  clearNewlySignedPlayer: () => void;
  showAdminModal: boolean;
  setShowAdminModal: (open: boolean) => void;
  showSettingsModal: boolean;
  setShowSettingsModal: (open: boolean) => void;
  showNotificationsDrawer: boolean;
  setShowNotificationsDrawer: (open: boolean) => void;
  showTutorialModal: boolean;
  setShowTutorialModal: (open: boolean) => void;
  hasSavedCareer: boolean;
  savedCareers: SavedCareerSummary[];

  // Persistent Live Match Playback (survives tab switches!)
  livePlayback: LivePlaybackState;
  setLivePlaybackSpeed: (speed: LivePlaybackSpeed) => void;
  skipLiveMatchToEnd: () => void;
  resumeLiveSecondHalfNow: () => void;
  markLiveEventHandled: (eventId: string) => void;

  // Navigation & Setup Actions
  goToWizard: () => void;
  goToEntry: () => void;
  exitCareerToMenu: () => Promise<void>;
  createCareerFromWizard: (config: CareerConfig, userName: string) => Promise<{ ok: boolean; error?: string }>;
  joinCareerByCode: (codeInput: string, displayName?: string) => Promise<{ ok: boolean; error?: string }>;
  quickStartDemo: (clubId?: string) => void;
  resumeSavedCareer: () => Promise<void>;
  loadSavedCareerById: (careerId: string) => Promise<void>;
  deleteSavedCareer: (careerId: string) => Promise<{ ok: boolean; message: string }>;
  refreshSavedCareers: () => Promise<void>;

  // Lobby Actions
  claimClub: (clubId: string) => { ok: boolean; error?: string };
  sendChatMessage: (text: string) => void;
  startCareerFromLobby: () => void;
  enterActiveCareerFromLobby: () => void;

  // Club & Tactics Actions
  updateClubTactics: (
    clubId: string,
    patch: { formacao?: FormationName; modeloJogo?: GameModel; postura?: LivePosture; titulares?: string[]; banco?: string[] }
  ) => void;
  autoLineupClub: (clubId: string) => void;
  syncClubTactics: (clubId: string) => Promise<ClubTactics | null>;
  confirmClubTactics: (clubId: string) => Promise<{ ok: boolean; stale?: boolean; message?: string }>;
  upgradeInfrastructure: (clubId: string, area: keyof ClubInfrastructure) => { ok: boolean; message: string };
  renewPlayerContract: (playerId: string, novoSalario: number, anosExtras: number) => { ok: boolean; message: string };

  // Market, Auctions & Incoming Bot Offers Actions
  toggleWatchlist: (playerId: string) => void;
  placeTransferBid: (playerId: string, valorTransferencia: number, salarioMensal: number, duracaoAnos: number) => { ok: boolean; message: string; isAuction?: boolean };
  simulateBotBidOnAuction: (auctionId: string) => void;
  closeDueAuctionIfNeeded: (auctionId: string) => void;
  acceptIncomingOffer: (offerId: string) => { ok: boolean; message: string };
  rejectIncomingOffer: (offerId: string) => void;
  counterIncomingOffer: (
    offerId: string,
    askingValue: number
  ) => {
    ok: boolean;
    outcome: 'accepted' | 'countered' | 'rejected' | 'error';
    message: string;
    newOfferValue?: number;
  };

  // Match & Clock Actions
  startNextRoundLive: () => void;
  simulateRoundInstantly: () => void;
  submitLiveMatchCommand: (fixtureId: string, command: MatchCommand) => void;
  finishActiveLiveMatch: () => void;
  selectObservedFixture: (fixtureId: string) => void;
  startNextSeason: () => void;

  // Admin & Data Actions
  toggleClockPause: () => void;
  setClockSpeed: (multiplier: number) => void;
  advanceClockByMs: (deltaMs: number) => void;
  toggleObserverMode: () => void;
  resetCurrentRound: () => void;
  adminUpdatePlayer: (playerId: string, updates: Partial<Player>, recalc?: boolean) => void;
  adminUpdateClub: (clubId: string, updates: Partial<Club>) => void;
  adminRecalculateAll: () => void;
  adminImportJson: (jsonText: string) => { ok: boolean; message: string };
  adminExportJson: () => string;
  markAllNotificationsRead: () => void;
}

const TAB_ORDER: MainTab[] = ['home', 'club', 'market', 'calendar', 'championship', 'match'];

interface CareerSelectorStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => CareerState;
}

const CareerContext = createContext<CareerContextValue | null>(null);
const CareerSelectorContext = createContext<CareerSelectorStore | null>(null);

const resolveSessionDisplayName = (session: AuthSession): string =>
  session.nickname?.trim() || session.email.split('@')[0] || 'Técnico';

export const CareerProvider: React.FC<{
  children: React.ReactNode;
  authSession?: AuthSession | null;
}> = ({ children, authSession = null }) => {
  const [state, setState] = useState<CareerState>(() => {
    const authUser =
      authSession && isOnlineMode()
        ? { userId: authSession.userId, displayName: resolveSessionDisplayName(authSession) }
        : null;
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    if (!isOnlineMode() && params?.get('autostart') === '1') {
      return buildFreshCareerState(createDefaultConfig(), 'Técnico Admin', 'active', 'flamengo', authUser);
    }
    // Always land on EntryScreen after login so users explicitly pick a room or enter via room code
    return buildFreshCareerState(createDefaultConfig(), 'Técnico Admin', 'entry', undefined, authUser);
  });

  const [hasSavedCareer, setHasSavedCareer] = useState(false);
  const [savedCareers, setSavedCareers] = useState<SavedCareerSummary[]>([]);
  const [activeTab, setActiveTabState] = useState<MainTab>('home');
  const [tabDirection, setTabDirection] = useState(1);
  const [isHalftimeCounting, setIsHalftimeCounting] = useState(
    () => livePlaybackStore.getSnapshot().halftimeSecondsLeft !== null
  );
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('br26_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore
    }
    return 'light';
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [newlySignedPlayer, setNewlySignedPlayer] = useState<{ player: Player; club: Club; fee: number } | null>(null);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showNotificationsDrawer, setShowNotificationsDrawer] = useState(false);
  const [showTutorialModal, setShowTutorialModal] = useState(false);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshSavedCareers = useCallback(async () => {
    const list = await dataRepository.listSavedCareers();
    setSavedCareers(list);
    setHasSavedCareer(list.length > 0);
  }, []);

  const setActiveTab = useCallback((next: MainTab) => {
    setActiveTabState((prev) => {
      const prevIdx = TAB_ORDER.indexOf(prev);
      const nextIdx = TAB_ORDER.indexOf(next);
      setTabDirection(nextIdx >= prevIdx ? 1 : -1);
      return next;
    });
    audioService.playClick();
  }, []);

  // Load only the authenticated user's career summaries on mount/account change (NEVER auto-jump out of entry screen!)
  useEffect(() => {
    void refreshSavedCareers();
  }, [refreshSavedCareers, authSession?.userId]);

  // Sync light/dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('br26_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const userClub = useMemo(
    () => state.clubs.find((c) => c.ownerId === state.currentUserId) ?? null,
    [state.clubs, state.currentUserId]
  );

  // Apply dynamic club color theme whenever user's club or light/dark theme changes
  useEffect(() => {
    applyDynamicClubTheme(userClub, theme);
  }, [userClub, theme]);

  // Update body data-state for testability & game shell state machine
  useEffect(() => {
    document.body.dataset.state =
      state.phase === 'entry'
        ? 'title'
        : state.phase === 'active'
          ? 'playing'
          : state.phase;
  }, [state.phase]);

  // Bulletproof auto-save:
  // 1. Immediate save whenever critical state changes (round, season, transfer, phase, tactics, auction)
  // 2. Throttled background save for periodic clock ticks (never starved by 1s clock updates!)
  // 3. Synchronous localStorage + beacon flush on tab close, refresh, or background switch
  const latestStateRef = useRef<CareerState>(state);
  latestStateRef.current = state;
  const stateSubscribersRef = useRef<Set<() => void>>(new Set());

  const selectorStore = useMemo<CareerSelectorStore>(
    () => ({
      subscribe: (listener) => {
        stateSubscribersRef.current.add(listener);
        return () => {
          stateSubscribersRef.current.delete(listener);
        };
      },
      getSnapshot: () => latestStateRef.current,
    }),
    []
  );

  useEffect(() => {
    stateSubscribersRef.current.forEach((fn) => fn());
  }, [state]);

  // Synchronize real Supabase authenticated user identity in online mode (never keep hardcoded user_admin_1)
  const resolvedAuthDisplayName = authSession ? resolveSessionDisplayName(authSession) : null;
  useEffect(() => {
    if (!isOnlineMode() || !authSession || !resolvedAuthDisplayName) return;
    setState((prev) => {
      if (
        prev.currentUserId === authSession.userId &&
        prev.currentUserName === resolvedAuthDisplayName
      ) {
        return prev;
      }
      const participants = prev.participants.map((p) =>
        p.id === 'user_admin_1' || p.id === authSession.userId
          ? { ...p, id: authSession.userId, nome: resolvedAuthDisplayName }
          : p
      );
      const clubs = prev.clubs.map((c) =>
        c.ownerId === 'user_admin_1' || c.ownerId === authSession.userId
          ? { ...c, ownerId: authSession.userId, ownerName: resolvedAuthDisplayName }
          : c
      );
      return {
        ...prev,
        currentUserId: authSession.userId,
        currentUserName: resolvedAuthDisplayName,
        participants,
        clubs,
      };
    });
  }, [authSession?.userId, resolvedAuthDisplayName]);

  const saveTimerRef = useRef<number | null>(null);
  const lastCriticalSigRef = useRef<string>('');
  const lastSavedAtWallRef = useRef<number>(0);

  const clearPendingSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (state.phase === 'entry' || state.phase === 'wizard') return;

    // Phase 1: In online mode, NEVER auto-save the full snapshot to Supabase on periodic ticks.
    // Persist only locally (0 network bytes) with a 5s debounce.
    if (isOnlineMode()) {
      const elapsed = Date.now() - lastSavedAtWallRef.current;
      if (elapsed >= 5000) {
        clearPendingSaveTimer();
        lastSavedAtWallRef.current = Date.now();
        dataRepository.saveCareerSync(state);
      } else if (saveTimerRef.current === null) {
        saveTimerRef.current = window.setTimeout(() => {
          saveTimerRef.current = null;
          const current = latestStateRef.current;
          if (current.phase === 'entry' || current.phase === 'wizard') return;
          lastSavedAtWallRef.current = Date.now();
          dataRepository.saveCareerSync(current);
        }, Math.max(500, 5000 - elapsed));
      }
      return;
    }

    const criticalSig = [
      state.config.id,
      state.phase,
      state.temporadaAtual,
      state.rodadaAtual,
      state.transfers.length,
      state.auctions.length,
      state.players.length,
      state.activeMatchFixtureId ?? '',
      state.stateRevision ?? 1,
      state.lastResetAt ?? 0,
    ].join('|');

    const isCriticalChange = criticalSig !== lastCriticalSigRef.current;
    if (isCriticalChange) {
      lastCriticalSigRef.current = criticalSig;
      clearPendingSaveTimer();
      lastSavedAtWallRef.current = Date.now();
      dataRepository.saveCareer(state).then(() => {
        refreshSavedCareers();
      });
      return;
    }

    // For non-critical clock ticks, save at most every 4 seconds (without resetting timer every 1s)
    const elapsed = Date.now() - lastSavedAtWallRef.current;
    if (elapsed >= 4000) {
      clearPendingSaveTimer();
      lastSavedAtWallRef.current = Date.now();
      dataRepository.saveCareer(state).catch(() => {});
    } else if (saveTimerRef.current === null) {
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        const current = latestStateRef.current;
        if (current.phase === 'entry' || current.phase === 'wizard') return;
        lastSavedAtWallRef.current = Date.now();
        dataRepository.saveCareer(current).catch(() => {});
      }, Math.max(400, 4000 - elapsed));
    }
  }, [state, clearPendingSaveTimer, refreshSavedCareers]);

  useEffect(() => {
    const flushNow = () => {
      const current = latestStateRef.current;
      if (current.phase === 'active' || current.phase === 'lobby') {
        dataRepository.saveCareerSync(current);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushNow();
      }
    };
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // ==================== PERSISTENT LIVE MATCH PLAYBACK ENGINE ====================
  // Lives in CareerContext so switching tabs NEVER restarts or interrupts a match!
  const allLiveAndScheduledFixtures = useMemo(
    () => [...(state.liveCupFixtures ?? []), ...state.fixtures],
    [state.liveCupFixtures, state.fixtures]
  );

  // Ensure each human player defaults to their own club's live match in the active batch unless observing another game
  useEffect(() => {
    if (!state.activeMatchFixtureId || !userClub) return;
    const isCupBatchActive = Boolean(
      state.liveCupFixtures &&
        state.liveCupFixtures.length > 0 &&
        state.liveCupFixtures.some((f) => f.id === state.activeMatchFixtureId)
    );
    const activeBatch = isCupBatchActive
      ? state.liveCupFixtures!
      : state.fixtures.filter((f) => f.status === 'ao_vivo');
    const currentWatched = activeBatch.find((f) => f.id === state.activeMatchFixtureId);
    if (!currentWatched) return;
    const isAlreadyMyMatch =
      currentWatched.homeClubId === userClub.id || currentWatched.awayClubId === userClub.id;
    if (isAlreadyMyMatch) return;

    // Only auto-align to this player's club on initial kickoff (within first 2s of liveMatchStartedAtMs)
    if (state.liveMatchStartedAtMs && Date.now() - state.liveMatchStartedAtMs < 2500) {
      const myLiveMatch = activeBatch.find(
        (f) => f.homeClubId === userClub.id || f.awayClubId === userClub.id
      );
      if (myLiveMatch && myLiveMatch.id !== state.activeMatchFixtureId) {
        setState((prev) => ({ ...prev, activeMatchFixtureId: myLiveMatch.id }));
      }
    }
  }, [state.activeMatchFixtureId, state.liveMatchStartedAtMs, state.liveCupFixtures, state.fixtures, userClub]);

  const activeLiveFixture = useMemo(
    () => allLiveAndScheduledFixtures.find((f) => f.id === state.activeMatchFixtureId) ?? null,
    [allLiveAndScheduledFixtures, state.activeMatchFixtureId]
  );
  const activeLiveEventsRef = useRef(activeLiveFixture?.result?.events ?? []);
  activeLiveEventsRef.current = activeLiveFixture?.result?.events ?? [];
  const cachedTimelineRef = useRef<{ key: string; timeline: MatchTimeline } | null>(null);
  const loadedReplayKeyRef = useRef<string | null>(null);

  const activeLiveMeta = useSyncExternalStore(
    liveRoundMetaStore.subscribe,
    useCallback(
      () => liveRoundMetaStore.getFixtureMeta(state.activeMatchFixtureId),
      [state.activeMatchFixtureId]
    ),
    useCallback(
      () => liveRoundMetaStore.getFixtureMeta(state.activeMatchFixtureId),
      [state.activeMatchFixtureId]
    )
  );

  // Online live watch: reconstruct the watched match deterministically in memory (0 Storage replay egress)
  useEffect(() => {
    if (!isOnlineMode() || !state.activeMatchFixtureId) return;
    const fixtureId = state.activeMatchFixtureId;
    const rev = activeLiveMeta?.rev ?? 0;
    const cmds = state.liveCommands[fixtureId] ?? [];
    const cmdsKey = cmds
      .map(
        (c) =>
          `${c.id ?? ''}:${c.minuto}:${c.segundo ?? 0}:${c.commandSeq ?? 0}:${c.tipo}:${c.novaPostura ?? ''}:${c.novoModelo ?? ''}:${c.novaFormacao ?? ''}:${c.playerInId ?? ''}:${c.swapSlotA ?? ''}`
      )
      .join(',');
    const key = `${state.config.id}:${fixtureId}:${rev}:${cmdsKey}`;
    const hasLoadedEvents = (activeLiveFixture?.result?.events?.length ?? 0) > 0;
    if (loadedReplayKeyRef.current === key || (rev === 0 && cmds.length === 0 && hasLoadedEvents)) {
      return;
    }

    const reconstructed = reconstructDeterministicLiveMatch(
      latestStateRef.current,
      fixtureId
    );
    if (!reconstructed) return;

    loadedReplayKeyRef.current = key;
    setState((prev) => ({
      ...prev,
      fixtures: prev.fixtures.map((f) =>
        f.id === fixtureId ? { ...f, result: reconstructed } : f
      ),
      liveCupFixtures: prev.liveCupFixtures?.map((f) =>
        f.id === fixtureId ? { ...f, result: reconstructed } : f
      ),
    }));
  }, [
    state.activeMatchFixtureId,
    state.config.id,
    state.liveCommands,
    activeLiveMeta?.rev,
    activeLiveFixture?.result?.events?.length,
  ]);

  // Reset livePlayback ONLY when activeMatchFixtureId genuinely changes to a different match
  useEffect(() => {
    livePlaybackStore.resetForFixture(state.activeMatchFixtureId);
    setIsHalftimeCounting(livePlaybackStore.getSnapshot().halftimeSecondsLeft !== null);
  }, [state.activeMatchFixtureId]);

  // Sync halftime boolean flag strictly on halftime entry/exit (zero per-frame re-renders!)
  useEffect(() => {
    return livePlaybackStore.subscribe(() => {
      const counting = livePlaybackStore.getSnapshot().halftimeSecondsLeft !== null;
      setIsHalftimeCounting((prev) => (prev === counting ? prev : counting));
    });
  }, []);

  // Background sequential play-by-play ticker (clock-derived in online mode, integrated in solo mode; ZERO CareerProvider re-renders!)
  useEffect(() => {
    if (!state.activeMatchFixtureId) return;
    const fixtureId = state.activeMatchFixtureId;
    let lastTick = performance.now();

    const timer = window.setInterval(() => {
      const evs = activeLiveEventsRef.current;
      if (evs.length === 0) return;

      if (isOnlineMode()) {
        const kickoffAt =
          liveRoundMetaStore.getSnapshot().kickoffAtMs ??
          latestStateRef.current.liveMatchStartedAtMs;
        if (!kickoffAt) return;
        const liveRev = liveRoundMetaStore.getFixtureMeta(fixtureId)?.rev ?? 0;
        const cmdsSig = (latestStateRef.current.liveCommands[fixtureId] ?? []).length;
        const cacheKey = `${fixtureId}:${liveRev}:${cmdsSig}:${evs.length}:${evs[0]?.id ?? ''}:${evs[evs.length - 1]?.id ?? ''}`;
        if (!cachedTimelineRef.current || cachedTimelineRef.current.key !== cacheKey) {
          cachedTimelineRef.current = {
            key: cacheKey,
            timeline: buildMatchTimeline(evs),
          };
        }
        const elapsedMs = serverClockStore.getNowMs() - kickoffAt;
        const playhead = computeClockDerivedPlayhead(
          cachedTimelineRef.current.timeline,
          elapsedMs
        );
        livePlaybackStore.applyClockPlayhead(fixtureId, playhead);
        return;
      }

      const now = performance.now();
      const dtMs = Math.min(120, now - lastTick);
      lastTick = now;

      livePlaybackStore.setState((prev) => {
        if (prev.fixtureId !== fixtureId) return prev;
        // Pause match clock cleanly while in the 1-minute real-time halftime break
        if (prev.halftimeSecondsLeft !== null && prev.halftimeSecondsLeft > 0) {
          return prev;
        }
        const safeIdx = Math.min(prev.index, evs.length - 1);
        const curEv = evs[safeIdx];
        if (!curEv) return prev;
        if (safeIdx >= evs.length - 1 && prev.progress >= 1) return prev;

        // Trigger 60-second real-time halftime tactical break the first time we hit halftime
        if (curEv.tipo === 'halftime' && !prev.halftimeTriggered) {
          audioService.playWhistle(false);
          return {
            ...prev,
            index: safeIdx,
            progress: 0.5,
            halftimeTriggered: true,
            halftimeSecondsLeft: 60,
          };
        }

        const dur = getLiveEventDurationMs(curEv, prev.speed);
        const nextProg = prev.progress + dtMs / dur;
        if (nextProg >= 1) {
          if (safeIdx >= evs.length - 1) {
            return { ...prev, index: safeIdx, progress: 1 };
          }
          const nextIdx = safeIdx + 1;
          const nextEv = evs[nextIdx];
          if (nextEv && nextEv.tipo === 'halftime' && !prev.halftimeTriggered) {
            audioService.playWhistle(false);
            return {
              ...prev,
              index: nextIdx,
              progress: 0.5,
              halftimeTriggered: true,
              halftimeSecondsLeft: 60,
            };
          }
          return { ...prev, index: nextIdx, progress: 0 };
        }
        return { ...prev, index: safeIdx, progress: nextProg };
      });
    }, 45);

    return () => window.clearInterval(timer);
  }, [state.activeMatchFixtureId]);

  // Real-time 1-second halftime countdown (solo mode only; online mode derives countdown from server clock)
  useEffect(() => {
    if (!isHalftimeCounting || isOnlineMode()) return;
    const id = window.setInterval(() => {
      livePlaybackStore.setState((prev) => {
        if (prev.halftimeSecondsLeft === null) return prev;
        if (prev.halftimeSecondsLeft <= 1) {
          audioService.playWhistle(false);
          const evs = activeLiveEventsRef.current;
          const nextIdx = prev.index + 1 < evs.length ? prev.index + 1 : prev.index;
          return {
            ...prev,
            halftimeSecondsLeft: null,
            index: nextIdx,
            progress: 0,
          };
        }
        return {
          ...prev,
          halftimeSecondsLeft: prev.halftimeSecondsLeft - 1,
        };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isHalftimeCounting]);

  const setLivePlaybackSpeed = useCallback((speed: LivePlaybackSpeed) => {
    if (isOnlineMode()) {
      livePlaybackStore.setSpeed(1);
      return;
    }
    livePlaybackStore.setSpeed(speed);
  }, []);

  const skipLiveMatchToEnd = useCallback(() => {
    if (isOnlineMode()) {
      livePlaybackStore.revealResultLocally(activeLiveEventsRef.current.length);
      return;
    }
    livePlaybackStore.skipToEnd(activeLiveEventsRef.current.length);
  }, []);

  const resumeLiveSecondHalfNow = useCallback(() => {
    if (isOnlineMode()) {
      pushToast({
        titulo: 'Intervalo sincronizado',
        mensagem: 'No modo online, o 2º tempo inicia automaticamente em 60s para todos os técnicos.',
        tipo: 'info',
      });
      return;
    }
    audioService.playWhistle(false);
    livePlaybackStore.resumeSecondHalf(activeLiveEventsRef.current.length);
  }, [pushToast]);

  const markLiveEventHandled = useCallback((eventId: string) => {
    livePlaybackStore.markEventHandled(eventId);
  }, []);

  // Authoritative Online Sync Client (event-sourced deltas + IndexedDB checkpoint cache) vs Local/WS Transport
  const syncClientRef = useRef<OnlineSyncClient | null>(null);
  const closingAuctionsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (state.phase !== 'lobby' && state.phase !== 'active') return;

    if (isOnlineMode()) {
      let cancelled = false;
      serverClockStore.startPeriodicSync();
      const careerId = state.config.id;
      const syncClient = new OnlineSyncClient(undefined, {
        presenceIdentity: state.currentUserId
          ? {
              userId: state.currentUserId,
              displayName: state.currentUserName || 'Técnico',
            }
          : null,
        onPresenceChange: (onlineIds) => {
          if (cancelled) return;
          setState((prev) => {
            let changed = false;
            const participants = prev.participants.map((p) => {
              const nextOnline = onlineIds.has(p.id) || p.id === prev.currentUserId;
              if (p.isOnline === nextOnline) return p;
              changed = true;
              return { ...p, isOnline: nextOnline };
            });
            return changed ? { ...prev, participants } : prev;
          });
        },
        onNewsAvailable: () => {
          if (cancelled) return;
          void fetchNewsIncrementalOnline(careerId)
            .then(({ items, fetchedCount }) => {
              if (cancelled || fetchedCount === 0) return;
              setState((prev) => ({
                ...prev,
                news: items.slice(0, 120),
              }));
            })
            .catch(() => {});
        },
      });
      syncClientRef.current = syncClient;

      const unsubSync = syncClient.onStateUpdate((nextSynced) => {
        if (!cancelled) {
          setState(nextSynced);
        }
      });

      void syncClient
        .bootstrap(careerId, latestStateRef.current)
        .then(async () => {
          if (cancelled) return;
          const [revsRes, chatRes, newsRes, offersRes] = await Promise.allSettled([
            fetchClubTacticsRevsOnline(careerId),
            fetchRecentChatOnline(careerId, 50),
            fetchNewsIncrementalOnline(careerId),
            fetchIncomingOffersOnline(careerId),
          ]);
          if (cancelled) return;
          if (revsRes.status === 'fulfilled') {
            // Seeded into tacticsRevTracker inside fetchClubTacticsRevsOnline
          }
          setState((prev) => {
            if (prev.config.id !== careerId) return prev;
            let next = prev;
            if (chatRes.status === 'fulfilled' && chatRes.value.length > 0) {
              const seen = new Set(next.chat.map((m) => m.id));
              const fresh = chatRes.value.filter((m) => !seen.has(m.id));
              if (fresh.length > 0) {
                next = {
                  ...next,
                  chat: [...next.chat, ...fresh]
                    .sort((a, b) => a.timestamp - b.timestamp)
                    .slice(-120),
                };
              }
            }
            if (newsRes.status === 'fulfilled' && newsRes.value.items.length > 0) {
              next = {
                ...next,
                news: newsRes.value.items.slice(0, 120),
              };
            }
            if (offersRes.status === 'fulfilled' && offersRes.value.length > 0) {
              next = {
                ...next,
                incomingOffers: offersRes.value,
              };
            }
            return next;
          });
        })
        .catch(() => {});

      return () => {
        cancelled = true;
        unsubSync();
        syncClient.disconnect();
        if (syncClientRef.current === syncClient) {
          syncClientRef.current = null;
        }
        serverClockStore.stopPeriodicSync();
      };
    }

    realtimeService.connect(state.config.id, state.currentUserId);
    const unsub = realtimeService.subscribe((env) => {
      if (env.type === 'chat_message') {
        const msg = env.payload as ChatMessage;
        setState((prev) =>
          prev.chat.some((c) => c.id === msg.id) ? prev : { ...prev, chat: [...prev.chat, msg] }
        );
      } else if (env.type === 'tactics_updated') {
        const payload = env.payload as TacticsUpdatedPayload;
        if (!payload?.clubId || !payload?.tatica) return;
        setState((prev) => ({
          ...prev,
          clubs: prev.clubs.map((c) => {
            if (c.id !== payload.clubId) return c;
            const curTs = c.tatica.updatedAt ?? 0;
            const nextTs = payload.updatedAt ?? payload.tatica.updatedAt ?? Date.now();
            if (nextTs < curTs) return c;
            return {
              ...c,
              tatica: {
                ...payload.tatica,
                updatedAt: nextTs,
              },
            };
          }),
        }));
      } else if (env.type === 'auction_bid') {
        const payload = env.payload as AuctionSyncPayload;
        if (!payload?.auctions || payload.auctions.length === 0) return;
        setState((prev) => mergeSynchronizedAuctions(prev, payload));
      }
    });
    let resumeCancelled = false;
    const unsubResume = realtimeService.onResumeFromBackground?.(() => {
      dataRepository.loadCareer(state.config.id).then((fresher) => {
        if (resumeCancelled || !fresher) return;
        setState((prev) => {
          if (prev.config.id !== fresher.config.id) return prev;
          return chooseFresherCareerState(prev, fresher) ?? prev;
        });
      }).catch(() => {});
    });
    return () => {
      resumeCancelled = true;
      unsub();
      unsubResume?.();
      realtimeService.disconnect();
    };
  }, [state.phase, state.config.id, state.currentUserId]);

  // Resolve expired auctions helper
  const resolveExpiredAuctions = useCallback((prev: CareerState, nowMs: number): CareerState => {
    const expired = prev.auctions.filter((a) => a.status === 'ativo' && nowMs >= a.encerraEm);
    if (expired.length === 0) return prev;

      let clubs = [...prev.clubs];
    let players = [...prev.players];
    let marketPool = [...prev.marketPool];
    const transfers = [...prev.transfers];
    const incomingAuctionNotifs: AppNotification[] = [];
    const news = [...prev.news];

    const currentStandings = computeStandings(prev.clubs, prev.fixtures, prev.standingsPreviousOrder);

    const updatedAuctions = prev.auctions.map((auc) => {
      if (auc.status !== 'ativo' || nowMs < auc.encerraEm) return auc;

      // Smart EA FC 26 auction resolution: close competing bids are decided by club sporting moment!
      const resolution = resolveAuctionWinnerSmart(
        auc,
        clubs,
        currentStandings,
        prev.config,
        prev.rodadaAtual
      );
      const winBid = resolution.winningBid;
      const leaderBid = auc.lanceAtual;
      const winnerClubIdx = clubs.findIndex((c) => c.id === winBid.clubId);
      if (winnerClubIdx === -1) return { ...auc, status: 'cancelado' as const };

      // Safeguard: players belonging to a human-managed club can ONLY leave if sold by that club or retired
      const existingOwnerPlayer = players.find((p) => p.id === auc.playerId);
      if (existingOwnerPlayer?.clubeId && existingOwnerPlayer.clubeId !== winBid.clubId) {
        const ownerClub = clubs.find((c) => c.id === existingOwnerPlayer.clubeId);
        if (ownerClub && ownerClub.ownerId !== null) {
          const oldLeaderIdx = clubs.findIndex((c) => c.id === leaderBid.clubId);
          if (oldLeaderIdx !== -1) {
            clubs[oldLeaderIdx] = {
              ...clubs[oldLeaderIdx],
              caixaReservado: Math.max(0, clubs[oldLeaderIdx].caixaReservado - leaderBid.valorTransferencia),
            };
          }
          return { ...auc, status: 'cancelado' as const };
        }
      }

      // Release reserved cash from whichever club was holding the current lead reserve
      if (leaderBid.clubId !== winBid.clubId) {
        const oldLeaderIdx = clubs.findIndex((c) => c.id === leaderBid.clubId);
        if (oldLeaderIdx !== -1) {
          clubs[oldLeaderIdx] = {
            ...clubs[oldLeaderIdx],
            caixaReservado: Math.max(0, clubs[oldLeaderIdx].caixaReservado - leaderBid.valorTransferencia),
          };
        }
      }

      const winnerClub = clubs[winnerClubIdx];
      const reserveToRelease =
        leaderBid.clubId === winnerClub.id ? leaderBid.valorTransferencia : 0;

      // Deduct transfer fee and release reserved funds
      clubs[winnerClubIdx] = {
        ...winnerClub,
        caixa: winnerClub.caixa - winBid.valorTransferencia,
        caixaReservado: Math.max(0, winnerClub.caixaReservado - reserveToRelease),
        financasHistorico: [
          {
            id: `trf_${auc.id}`,
            temporada: prev.temporadaAtual,
            rodada: prev.rodadaAtual,
            categoria: 'Transferências' as const,
            tipo: 'despesa' as const,
            valor: winBid.valorTransferencia,
            descricao: `Contratação de ${auc.playerSnapshot.nome} (${auc.playerSnapshot.clubeAtualNome ?? 'Mercado'})`,
            timestamp: nowMs,
          },
          ...winnerClub.financasHistorico,
        ].slice(0, FINANCE_LEDGER_MAX_RECORDS),
      };

      const signedPlayer: Player = {
        ...auc.playerSnapshot,
        clubeId: winnerClub.id,
        clubeAtualNome: winnerClub.nomeCurto,
        clubeOrigemSlug: winnerClub.slug,
        clubeOrigemCor: winnerClub.corPrimaria,
        clubeOrigemCorSecundaria: winnerClub.corSecundaria,
        salarioMensal: winBid.salarioMensal,
        fimContrato: `${prev.temporadaAtual + winBid.duracaoAnos}-12`,
        moral: 90,
      };

      // Move from marketPool or previous club to winner club
      marketPool = marketPool.filter((p) => p.id !== signedPlayer.id);
      const existingIdx = players.findIndex((p) => p.id === signedPlayer.id);
      let origemClubId: string | null = null;
      if (existingIdx !== -1) {
        const oldClubId = players[existingIdx].clubeId;
        origemClubId = oldClubId;
        players[existingIdx] = signedPlayer;
        if (oldClubId && oldClubId !== winnerClub.id) {
          const remainingOldSquad = players.filter((p) => p.clubeId === oldClubId);
          clubs = clubs.map((c) => {
            if (c.id !== oldClubId) return c;
            let nextTit = c.tatica.titulares.filter((id) => id !== signedPlayer.id);
            let nextBan = c.tatica.banco.filter((id) => id !== signedPlayer.id);
            if (nextTit.length < Math.min(11, remainingOldSquad.length)) {
              const auto = autoPickLineup(remainingOldSquad, c.tatica.formacao);
              nextTit = auto.titulares;
              nextBan = auto.banco;
            }
            return {
              ...c,
              caixa: c.caixa + winBid.valorTransferencia,
              financasHistorico: [
                {
                  id: `trf_sale_${auc.id}_${c.id}`,
                  temporada: prev.temporadaAtual,
                  rodada: prev.rodadaAtual,
                  categoria: 'Transferências' as const,
                  tipo: 'receita' as const,
                  valor: winBid.valorTransferencia,
                  descricao: `Venda de ${auc.playerSnapshot.nome} para ${winnerClub.nomeCurto}`,
                  timestamp: nowMs,
                },
                ...c.financasHistorico,
              ].slice(0, FINANCE_LEDGER_MAX_RECORDS),
              tatica: {
                ...c.tatica,
                titulares: nextTit,
                banco: nextBan,
              },
            };
          });
        }
      } else {
        players.push(signedPlayer);
      }

      // Update buyer club's lineup immediately so stronger signings synchronize club OVR everywhere
      const updatedWinnerSquad = players.filter((p) => p.clubeId === winnerClub.id);
      const refreshedWinnerIdx = clubs.findIndex((c) => c.id === winnerClub.id);
      if (refreshedWinnerIdx !== -1) {
        clubs[refreshedWinnerIdx] = {
          ...clubs[refreshedWinnerIdx],
          tatica: integrateSigningIntoLineup(
            clubs[refreshedWinnerIdx],
            updatedWinnerSquad,
            signedPlayer
          ),
        };
      }

      transfers.unshift({
        id: `trfh_${prev.config.id}_${auc.id}_${nowMs}`,
        playerId: signedPlayer.id,
        playerName: signedPlayer.nome,
        playerOverall: signedPlayer.overall,
        posicao: signedPlayer.posicao,
        origemClubId,
        origemNome: auc.playerSnapshot.clubeAtualNome ?? 'Mercado Internacional',
        destinoClubId: winnerClub.id,
        destinoNome: winnerClub.nomeCurto,
        destinoSlug: winnerClub.slug,
        valor: winBid.valorTransferencia,
        salarioMensal: winBid.salarioMensal,
        temporada: prev.temporadaAtual,
        rodada: prev.rodadaAtual,
        timestamp: nowMs,
      });

      const origemLabel = auc.playerSnapshot.clubeAtualNome ?? 'Mercado Internacional';
      const winnerRoleTag = winnerClub.ownerId === null ? '[BOT]' : '[PLAYER]';
      news.unshift({
        id: `news_trf_${prev.config.id}_${auc.id}`,
        rodada: prev.rodadaAtual,
        categoria: 'Mercado',
        titulo: `${winnerRoleTag} ${winnerClub.nomeCurto} contrata ${signedPlayer.nome} (${signedPlayer.posicao} · OVR ${signedPlayer.overall})`,
        resumo: resolution.decidedBySportingMoment
          ? `${origemLabel} → ${winnerClub.nomeCurto} · ${resolution.reason} Acordo de ${formatBRL(winBid.valorTransferencia, true)} (${formatBRL(winBid.salarioMensal, true)}/mês · ${winBid.duracaoAnos} anos).`
          : `${origemLabel} → ${winnerClub.nomeCurto} por ${formatBRL(winBid.valorTransferencia, true)} (salário ${formatBRL(winBid.salarioMensal, true)}/mês · ${winBid.duracaoAnos} anos).`,
        timestamp: nowMs,
        clubId: winnerClub.id,
      });

      if (winnerClub.ownerId !== null) {
        incomingAuctionNotifs.unshift({
          id: `notif_win_${auc.id}`,
          titulo: `Reforço confirmado: ${signedPlayer.nome}`,
          mensagem: resolution.decidedBySportingMoment
            ? resolution.reason
            : `Você venceu o leilão por ${formatBRL(winBid.valorTransferencia, true)}!`,
          tipo: 'sucesso',
          categoria: 'contratacao',
          clubId: winnerClub.id,
          lida: false,
          timestamp: nowMs,
        });
      }
      if (winnerClub.ownerId === prev.currentUserId) {
        setTimeout(() => {
          setNewlySignedPlayer({ player: signedPlayer, club: winnerClub, fee: winBid.valorTransferencia });
          audioService.playGoalCelebration();
        }, 60);
      }

      return { ...auc, lanceAtual: winBid, status: 'encerrado' as const };
    });

    const humanClubIds = clubs.filter((c) => c.ownerId !== null).map((c) => c.id);

    return {
      ...prev,
      clubs,
      players,
      marketPool,
      auctions: updatedAuctions,
      transfers: transfers.slice(0, 120),
      notifications: mergeAndPruneNotifications(prev.notifications, incomingAuctionNotifs, humanClubIds),
      news: news.slice(0, 40),
      stateRevision: (prev.stateRevision ?? 1) + 1,
    };
  }, []);

  // Helper to build and simulate the next chronological matchday (Cup/Continental first if scheduled for any player, then Brasileirão)
  const launchSynchronizedRoundMatchday = useCallback(
    (prev: CareerState, nowMs: number, preferredClubId?: string | null): CareerState => {
      const nextRound = prev.rodadaAtual + 1;
      const roundFixtures = prev.fixtures.filter((f) => f.rodada === nextRound);
      if (roundFixtures.length === 0) return prev;

      const currentStandings = computeStandings(prev.clubs, prev.fixtures);
      const rankByClub = new Map<string, number>();
      currentStandings.forEach((row, idx) => rankByClub.set(row.clubId, idx + 1));

      const activeUserClub = prev.clubs.find((c) => c.ownerId === prev.currentUserId);
      const targetClubId = preferredClubId ?? activeUserClub?.id ?? null;
      const humanClubIds = new Set(prev.clubs.filter((c) => c.ownerId !== null).map((c) => c.id));

      // Check if there are unplayed Cup / Continental fixtures for `nextRound`
      const { effectiveCups, cupFixtures } = buildPendingCupLiveFixturesForRound({
        temporadaAtual: prev.temporadaAtual,
        rodadaAtual: prev.rodadaAtual,
        roundNumber: nextRound,
        clubs: prev.clubs,
        players: prev.players,
        fixtures: prev.fixtures,
        activeCups: prev.activeCups,
        careerId: prev.config.id,
        fallbackNowMs: nowMs,
      });

      const shouldLaunchCupFirst =
        cupFixtures.length > 0 &&
        (humanClubIds.size === 0 ||
          cupFixtures.some((f) => humanClubIds.has(f.homeClubId) || humanClubIds.has(f.awayClubId)));

      if (shouldLaunchCupFirst) {
        const simulatedCupFixtures: Fixture[] = cupFixtures.map((f) => {
          const homeResolved = resolveAnyClubAndSquadForLiveMatch(
            f.homeClubId,
            prev.clubs,
            prev.players,
            effectiveCups,
            prev.temporadaAtual
          );
          const awayResolved = resolveAnyClubAndSquadForLiveMatch(
            f.awayClubId,
            prev.clubs,
            prev.players,
            effectiveCups,
            prev.temporadaAtual
          );
          if (!homeResolved || !awayResolved) {
            return { ...f, status: 'ao_vivo' as const };
          }
          const homeClub = homeResolved.club;
          const awayClub = awayResolved.club;
          const homeSquad = homeResolved.squad;
          const awaySquad = awayResolved.squad;
          const effHome: Club =
            homeClub.ownerId === null
              ? {
                  ...homeClub,
                  tatica: choosePreMatchBotTactics(
                    homeClub,
                    homeSquad,
                    awayClub,
                    awaySquad,
                    true,
                    prev.config.nivelBots
                  ),
                }
              : homeClub;
          const effAway: Club =
            awayClub.ownerId === null
              ? {
                  ...awayClub,
                  tatica: choosePreMatchBotTactics(
                    awayClub,
                    awaySquad,
                    homeClub,
                    homeSquad,
                    false,
                    prev.config.nivelBots
                  ),
                }
              : awayClub;

          const result = simulateMatch({
            fixtureId: f.id,
            seed: f.seed,
            homeClub: effHome,
            awayClub: effAway,
            homeSquad,
            awaySquad,
            config: prev.config,
            commands: prev.liveCommands[f.id] ?? [],
            homeRank: rankByClub.get(homeClub.id) ?? 6,
            awayRank: rankByClub.get(awayClub.id) ?? 6,
            roundNumber: nextRound,
            competitionId: f.competitionId,
            stageLabel: f.stageLabel,
          });

          return {
            ...f,
            status: 'ao_vivo' as const,
            result,
          };
        });

        const chosenCupFixture =
          (targetClubId
            ? simulatedCupFixtures.find(
                (f) => f.homeClubId === targetClubId || f.awayClubId === targetClubId
              )
            : undefined) ??
          simulatedCupFixtures.find(
            (f) => humanClubIds.has(f.homeClubId) || humanClubIds.has(f.awayClubId)
          ) ??
          simulatedCupFixtures[0];

        const compTitle = chosenCupFixture?.competitionName ?? 'Competição Continental / Copa';
        const stageTitle = chosenCupFixture?.stageLabel ?? `Rodada ${nextRound}`;
        const timeFmt = formatScheduledTimeBRT(roundFixtures[0].scheduledAt);

        return {
          ...prev,
          clockNowMs: Math.max(prev.clockNowMs, nowMs),
          activeCups: effectiveCups,
          liveCupFixtures: simulatedCupFixtures,
          activeMatchFixtureId: chosenCupFixture?.id ?? null,
          liveMatchStartedAtMs: Date.now(),
          notifications: mergeAndPruneNotifications(
            prev.notifications,
            [
              {
                id: `notif_auto_cup_r${nextRound}_${nowMs}`,
                titulo: `${compTitle} ao vivo (${timeFmt.timeLabel} BRT)`,
                mensagem: `${stageTitle} em andamento! Acesse a aba Jogo para comandar sua equipe.`,
                tipo: 'jogo' as const,
                categoria: 'proximo_jogo' as const,
                lida: false,
                timestamp: nowMs,
              },
            ],
            Array.from(humanClubIds)
          ),
          adminLogs: [
            {
              id: `log_auto_cup_r${nextRound}_${nowMs}`,
              timestamp: Date.now(),
              ator: 'Relógio Oficial',
              acao: `${compTitle} · ${stageTitle} ao vivo`,
              detalhe: `Partidas sincronizadas com o calendário oficial (${timeFmt.fullLabel}).`,
            },
            ...prev.adminLogs,
          ].slice(0, 60),
        };
      }

      // Otherwise launch the Brasileirão round `nextRound`
      const results = new Map<string, MatchResult>();
      for (const f of roundFixtures) {
        const homeClub = prev.clubs.find((c) => c.id === f.homeClubId);
        const awayClub = prev.clubs.find((c) => c.id === f.awayClubId);
        if (!homeClub || !awayClub) continue;
        const homeSquad = prev.players.filter((p) => p.clubeId === homeClub.id);
        const awaySquad = prev.players.filter((p) => p.clubeId === awayClub.id);
        const effHome: Club =
          homeClub.ownerId === null
            ? {
                ...homeClub,
                tatica: choosePreMatchBotTactics(
                  homeClub,
                  homeSquad,
                  awayClub,
                  awaySquad,
                  true,
                  prev.config.nivelBots
                ),
              }
            : homeClub;
        const effAway: Club =
          awayClub.ownerId === null
            ? {
                ...awayClub,
                tatica: choosePreMatchBotTactics(
                  awayClub,
                  awaySquad,
                  homeClub,
                  homeSquad,
                  false,
                  prev.config.nivelBots
                ),
              }
            : awayClub;

        results.set(
          f.id,
          simulateMatch({
            fixtureId: f.id,
            seed: f.seed,
            homeClub: effHome,
            awayClub: effAway,
            homeSquad,
            awaySquad,
            config: prev.config,
            commands: prev.liveCommands[f.id] ?? [],
            homeRank: rankByClub.get(homeClub.id) ?? 10,
            awayRank: rankByClub.get(awayClub.id) ?? 10,
            roundNumber: nextRound,
          })
        );
      }

      const userFixture =
        (targetClubId
          ? roundFixtures.find(
              (f) => f.homeClubId === targetClubId || f.awayClubId === targetClubId
            )
          : undefined) ??
        roundFixtures.find(
          (f) => humanClubIds.has(f.homeClubId) || humanClubIds.has(f.awayClubId)
        ) ??
        roundFixtures[0];

      const scheduledAt = roundFixtures[0].scheduledAt;
      const timeFmt = formatScheduledTimeBRT(scheduledAt);
      return {
        ...prev,
        clockNowMs: Math.max(prev.clockNowMs, nowMs),
        liveCupFixtures: [],
        fixtures: prev.fixtures.map((f) =>
          f.rodada === nextRound
            ? { ...f, status: 'ao_vivo' as const, result: results.get(f.id) }
            : f
        ),
        activeMatchFixtureId: userFixture?.id ?? null,
        liveMatchStartedAtMs: Date.now(),
        notifications: mergeAndPruneNotifications(
          prev.notifications,
          [
            {
              id: `notif_auto_r${nextRound}_${nowMs}`,
              titulo: `Rodada ${nextRound} iniciada (${timeFmt.timeLabel} BRT)`,
              mensagem: 'Bola rolando simultaneamente no horário fixo oficial da liga! Acesse a aba Jogo.',
              tipo: 'jogo' as const,
              categoria: 'proximo_jogo' as const,
              lida: false,
              timestamp: nowMs,
            },
          ],
          Array.from(humanClubIds)
        ),
        adminLogs: [
          {
            id: `log_auto_r${nextRound}_${nowMs}`,
            timestamp: Date.now(),
            ator: 'Relógio Oficial',
            acao: `Rodada ${nextRound} iniciada automaticamente`,
            detalhe: `Disparada no horário fixo ${timeFmt.fullLabel}.`,
          },
          ...prev.adminLogs,
        ].slice(0, 60),
      };
    },
    []
  );

  // Helper to automatically launch the next scheduled round once the official clock reaches its fixed BRT time
  const maybeAutoTriggerScheduledRound = useCallback(
    (prev: CareerState, nowMs: number): CareerState => {
      if (prev.phase !== 'active' || prev.activeMatchFixtureId || prev.rodadaAtual >= 38) {
        return prev;
      }
      const nextRound = prev.rodadaAtual + 1;
      const roundFixtures = prev.fixtures.filter((f) => f.rodada === nextRound);
      if (roundFixtures.length === 0) return prev;
      const scheduledAt = roundFixtures[0].scheduledAt;
      if (nowMs < scheduledAt) return prev;

      return launchSynchronizedRoundMatchday(prev, nowMs);
    },
    [launchSynchronizedRoundMatchday]
  );

  // Authoritative real-time clock tick in solo/local mode ONLY.
  // Phase 4: In online mode, ZERO global setState ticks per second (server clock lives in serverClockStore; world events come from OnlineSyncClient).
  useEffect(() => {
    if (state.phase !== 'active' || isOnlineMode()) return;
    const id = window.setInterval(() => {
      setState((prev) => {
        if (prev.phase !== 'active') return prev;
        const realNow = Date.now();
        const nextClock =
          prev.clockNowMs > realNow + 5_000 ? prev.clockNowMs + 1000 : realNow;
        const baseClockState: CareerState = {
          ...prev,
          clockNowMs: nextClock,
          clockPaused: false,
          clockSpeedMultiplier: 1,
        };

        let nextState = resolveExpiredAuctions(baseClockState, nextClock);

        if (isTransferWindowOpenForBots(nextState)) {
          const hasActiveBotAuction = nextState.auctions.some(
            (a) => a.status === 'ativo' && a.lances.some((l) => l.isBot)
          );
          const tickSec = Math.floor(nextClock / 1000);
          if (!hasActiveBotAuction) {
            nextState = runIntelligentBotTransferStep(nextState, {
              maxOpenAuctions: 3,
              maxBids: 1,
              maxConcurrentBotAuctions: 12,
              seedOffset: tickSec,
            });
          } else if (tickSec % 25 === 0) {
            nextState = runIntelligentBotTransferStep(nextState, {
              maxOpenAuctions: 1,
              maxBids: 1,
              maxConcurrentBotAuctions: 12,
              seedOffset: tickSec,
            });
          }
        }

        broadcastAuctionDiff(baseClockState, nextState, nextClock);

        nextState = advanceNaturalIncomingOffers(nextState, nextClock);

        return maybeAutoTriggerScheduledRound(nextState, nextClock);
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [state.phase, resolveExpiredAuctions, maybeAutoTriggerScheduledRound]);

  const standings = useMemo(
    () => computeStandings(state.clubs, state.fixtures, state.standingsPreviousOrder),
    [state.clubs, state.fixtures, state.standingsPreviousOrder]
  );

  // Actions
  const goToWizard = useCallback(() => {
    setState((prev) => ({ ...prev, phase: 'wizard' }));
  }, []);

  const goToEntry = useCallback(() => {
    setState((prev) => ({ ...prev, phase: 'entry' }));
    refreshSavedCareers();
  }, [refreshSavedCareers]);

  const exitCareerToMenu = useCallback(async () => {
    clearPendingSaveTimer();
    const snapshot = latestStateRef.current;
    if (!isOnlineMode() && (snapshot.phase === 'active' || snapshot.phase === 'lobby')) {
      await dataRepository.saveCareer(snapshot);
    }
    setShowAdminModal(false);
    await refreshSavedCareers();
    setState((prev) => ({ ...prev, phase: 'entry' }));
    pushToast({
      titulo: 'Você saiu da carreira',
      mensagem: 'Escolha outra sala ou entre com um código de sala na tela inicial.',
      tipo: 'info',
    });
  }, [clearPendingSaveTimer, refreshSavedCareers, pushToast]);

  const createCareerFromWizard = useCallback(
    async (config: CareerConfig, userName: string): Promise<{ ok: boolean; error?: string }> => {
      clearPendingSaveTimer();
      const onlineUseSupabase =
        isOnlineMode() || (isSupabaseConfigured() && authSession?.provider === 'supabase');

      let resolvedAuth = authSession;
      if (!resolvedAuth && onlineUseSupabase) {
        const sb = getSupabaseClient();
        const { data } = (await sb?.auth.getUser()) ?? { data: { user: null } };
        if (data.user) {
          const metaNick =
            typeof data.user.user_metadata?.nickname === 'string' &&
            data.user.user_metadata.nickname.trim()
              ? data.user.user_metadata.nickname.trim()
              : data.user.email?.split('@')[0] || 'Técnico';
          resolvedAuth = {
            userId: data.user.id,
            email: data.user.email ?? '',
            nickname: metaNick,
            provider: 'supabase',
            signedInAt: Date.now(),
          };
        }
      }

      const authUser = resolvedAuth
        ? { userId: resolvedAuth.userId, displayName: userName.trim() || resolveSessionDisplayName(resolvedAuth) }
        : null;
      const roomCode = config.roomCode || generateRoomCode(6);
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://brasileirao2026.app';
      const normalizedConfig: CareerConfig = {
        ...config,
        roomCode,
        linkConvite: `${origin}/?sala=${roomCode}`,
      };
      const fresh = buildFreshCareerState(normalizedConfig, userName, 'lobby', undefined, authUser);

      if (onlineUseSupabase) {
        try {
          const created = await createCareerOnline(fresh, userName.trim() || fresh.currentUserName);
          const confirmedCode = created.roomCode || roomCode;
          const syncedFresh: CareerState = {
            ...fresh,
            config: {
              ...fresh.config,
              roomCode: confirmedCode,
              linkConvite: `${origin}/?sala=${confirmedCode}`,
            },
          };
          dataRepository.saveCareerSync(syncedFresh);
          setState(syncedFresh);
          await refreshSavedCareers();
          pushToast({
            titulo: `Sala criada! Código: ${confirmedCode}`,
            mensagem: 'Envie o código para seus amigos e escolha seu clube.',
            tipo: 'sucesso',
          });
          audioService.playBidSuccess();
          return { ok: true };
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Não foi possível criar a sala no servidor.';
          pushToast({ titulo: 'Erro ao criar sala', mensagem: message, tipo: 'erro' });
          return { ok: false, error: message };
        }
      }

      setState(fresh);
      await dataRepository.saveCareer(fresh);
      await refreshSavedCareers();
      pushToast({
        titulo: `Sala criada! Código: ${roomCode}`,
        mensagem: 'Compartilhe o código da sala e escolha seu clube.',
        tipo: 'sucesso',
      });
      audioService.playBidSuccess();
      return { ok: true };
    },
    [clearPendingSaveTimer, pushToast, refreshSavedCareers, authSession]
  );

  const joinCareerByCode = useCallback(
    async (codeInput: string, displayName?: string): Promise<{ ok: boolean; error?: string }> => {
      const code = extractRoomCode(codeInput);
      if (!code) {
        return { ok: false, error: 'Informe o código da sala.' };
      }
      clearPendingSaveTimer();
      const onlineUseSupabase =
        isOnlineMode() || (isSupabaseConfigured() && authSession?.provider === 'supabase');

      const fallbackName =
        displayName?.trim() ||
        (authSession ? resolveSessionDisplayName(authSession) : state.currentUserName || 'Técnico');

      if (onlineUseSupabase) {
        try {
          const joined = await joinCareerByCodeOnline(code, fallbackName);
          const loaded = await dataRepository.loadCareer(joined.careerId);
          if (!loaded) {
            const msg = 'Não foi possível carregar os dados da sala. Tente novamente.';
            pushToast({ titulo: 'Erro ao entrar na sala', mensagem: msg, tipo: 'erro' });
            return { ok: false, error: msg };
          }
          const myClub = loaded.clubs.find((c) => c.ownerId === loaded.currentUserId);
          const targetPhase: CareerPhase =
            loaded.phase === 'active' && !myClub ? 'lobby' : loaded.phase;
          const now = Date.now();
          const hydrated: CareerState = {
            ...loaded,
            phase: targetPhase,
            clockNowMs: targetPhase === 'active' && loaded.clockNowMs < now ? now : loaded.clockNowMs,
          };
          setState(hydrated);
          setActiveTabState('home');
          await refreshSavedCareers();
          pushToast({
            titulo: `Sala ${hydrated.config.nome}`,
            mensagem: myClub
              ? `Você voltou ao comando do ${myClub.nomeCurto}.`
              : 'Você entrou na sala! Escolha seu clube na grade.',
            tipo: 'sucesso',
          });
          audioService.playBidSuccess();
          return { ok: true };
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Sala não encontrada ou indisponível.';
          pushToast({ titulo: 'Não foi possível entrar', mensagem: message, tipo: 'alerta' });
          return { ok: false, error: message };
        }
      }

      const savedList = await dataRepository.listSavedCareers();
      const match = savedList.find(
        (c) =>
          c.id.toLowerCase() === code.toLowerCase() ||
          (c.roomCode && c.roomCode.toUpperCase() === code.toUpperCase())
      );
      if (match) {
        await loadSavedCareerById(match.id);
        return { ok: true };
      }
      const offlineMsg = 'Conecte o modo online (Supabase) para entrar na sala de amigos.';
      pushToast({ titulo: 'Modo offline', mensagem: offlineMsg, tipo: 'alerta' });
      return { ok: false, error: offlineMsg };
    },
    [clearPendingSaveTimer, authSession, state.currentUserName, refreshSavedCareers, pushToast]
  );

  const quickStartDemo = useCallback(
    (clubId = 'flamengo') => {
      clearPendingSaveTimer();
      const authUser =
        authSession && isOnlineMode()
          ? { userId: authSession.userId, displayName: resolveSessionDisplayName(authSession) }
          : null;
      const cfg = createDefaultConfig({ nome: 'Brasileirão Série A 2026 — Liga Oficial' });
      const fresh = buildFreshCareerState(cfg, 'Técnico Admin', 'active', clubId, authUser);
      setState(fresh);
      setActiveTabState('home');
      dataRepository.saveCareer(fresh).then(refreshSavedCareers);
      pushToast({ titulo: 'Bem-vindo à Série A 2026!', mensagem: 'Carreira iniciada com dados completos e janela aberta.', tipo: 'sucesso' });
      try {
        if (!localStorage.getItem('br26_tutorial_seen')) {
          localStorage.setItem('br26_tutorial_seen', '1');
        }
      } catch {
        // ignore
      }
    },
    [clearPendingSaveTimer, authSession, pushToast, refreshSavedCareers]
  );

  const resumeSavedCareer = useCallback(async () => {
    clearPendingSaveTimer();
    const saved = await dataRepository.loadCareer();
    if (saved) {
      const now = Date.now();
      const myClub = saved.clubs.find((c) => c.ownerId === saved.currentUserId);
      const targetPhase: CareerPhase = saved.phase === 'active' && !myClub ? 'lobby' : saved.phase;
      const synced =
        targetPhase === 'active' && saved.clockNowMs < now
          ? { ...saved, phase: targetPhase, clockNowMs: now }
          : { ...saved, phase: targetPhase };
      setState(synced);
      setActiveTabState('home');
      pushToast({ titulo: 'Carreira restaurada', mensagem: saved.config.nome, tipo: 'info' });
    }
  }, [clearPendingSaveTimer, pushToast]);

  const loadSavedCareerById = useCallback(
    async (careerId: string) => {
      clearPendingSaveTimer();
      const current = latestStateRef.current;
      if (!isOnlineMode() && (current.phase === 'active' || current.phase === 'lobby') && current.config.id !== careerId) {
        await dataRepository.saveCareer(current);
      }
      const saved = await dataRepository.loadCareer(careerId);
      if (saved) {
        const now = Date.now();
        const myClub = saved.clubs.find((c) => c.ownerId === saved.currentUserId);
        const targetPhase: CareerPhase = saved.phase === 'active' && !myClub ? 'lobby' : saved.phase;
        const synced =
          targetPhase === 'active' && saved.clockNowMs < now
            ? { ...saved, phase: targetPhase, clockNowMs: now }
            : { ...saved, phase: targetPhase };
        setState(synced);
        setShowAdminModal(false);
        setActiveTabState('home');
        pushToast({ titulo: 'Carreira carregada', mensagem: saved.config.nome, tipo: 'sucesso' });
      } else {
        pushToast({
          titulo: 'Carreira indisponível',
          mensagem: 'Você não tem acesso a esta carreira ou ela foi removida.',
          tipo: 'alerta',
        });
      }
    },
    [clearPendingSaveTimer, pushToast]
  );

  const deleteSavedCareer = useCallback(
    async (careerId: string): Promise<{ ok: boolean; message: string }> => {
      if ((state.phase === 'active' || state.phase === 'lobby') && state.config.id === careerId) {
        return {
          ok: false,
          message: 'Saia da carreira atual antes de excluí-la.',
        };
      }
      try {
        await dataRepository.deleteCareer(careerId);
        await refreshSavedCareers();
        pushToast({ titulo: 'Carreira excluída', mensagem: 'A carreira selecionada foi removida.', tipo: 'info' });
        return { ok: true, message: 'Carreira excluída com sucesso.' };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Não foi possível excluir a carreira.';
        pushToast({ titulo: 'Erro ao excluir', mensagem: message, tipo: 'erro' });
        return { ok: false, message };
      }
    },
    [state.phase, state.config.id, refreshSavedCareers, pushToast]
  );

  const claimClub = useCallback(
    (clubId: string): { ok: boolean; error?: string } => {
      const target = state.clubs.find((c) => c.id === clubId);
      if (!target) return { ok: false, error: 'Clube não encontrado.' };
      if (target.ownerId && target.ownerId !== state.currentUserId) {
        return { ok: false, error: `Clube já escolhido por ${target.ownerName}.` };
      }

      const careerId = state.config.id;
      const actorName = state.currentUserName;

      setState((prev) => {
        const clubs = prev.clubs.map((c) => {
          if (c.ownerId === prev.currentUserId && c.id !== clubId) {
            return { ...c, ownerId: null, ownerName: null };
          }
          if (c.id === clubId) {
            return { ...c, ownerId: prev.currentUserId, ownerName: prev.currentUserName };
          }
          return c;
        });

        const hasParticipant = prev.participants.some((p) => p.id === prev.currentUserId);
        const participants = hasParticipant
          ? prev.participants.map((p) =>
              p.id === prev.currentUserId ? { ...p, clubeId: clubId } : p
            )
          : [
              ...prev.participants,
              {
                id: prev.currentUserId,
                nome: prev.currentUserName,
                avatarCor: '#166534',
                iniciais: prev.currentUserName.slice(0, 2).toUpperCase(),
                isAdmin: false,
                isOnline: true,
                clubeId: clubId,
                joinedAt: Date.now(),
              },
            ];

        const chat: ChatMessage[] = [
          ...prev.chat,
          {
            id: `chat_claim_local_${Date.now()}`,
            senderId: 'system',
            senderName: 'Sala',
            senderColor: target.corPrimaria,
            texto: `${prev.currentUserName} assumiu o comando do ${target.nomeCurto}!`,
            timestamp: Date.now(),
            tipo: 'system',
          },
        ];

        return { ...prev, clubs, participants, chat };
      });

      if (isOnlineMode()) {
        void claimClubOnline(careerId, clubId, actorName)
          .then(() => {
            void syncClientRef.current?.catchUp();
          })
          .catch(async (err) => {
            pushToast({
              titulo: 'Falha ao escolher clube',
              mensagem: err instanceof Error ? err.message : 'Este clube não está mais disponível.',
              tipo: 'erro',
            });
            const reloaded = await dataRepository.loadCareer(careerId);
            if (reloaded) {
              setState(reloaded);
            }
          });
      } else {
        realtimeService.publish('club_claimed', { clubId, ownerName: actorName });
      }
      audioService.playBidSuccess();
      return { ok: true };
    },
    [state.clubs, state.currentUserId, state.currentUserName, state.config.id, pushToast]
  );

  const sendChatMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      if (isOnlineMode()) {
        if (trimmed.length > MAX_CHAT_LENGTH) {
          pushToast({
            titulo: 'Mensagem longa demais',
            mensagem: `Limite de ${MAX_CHAT_LENGTH} caracteres por mensagem.`,
            tipo: 'alerta',
          });
          return;
        }
        void sendChatOnline(latestStateRef.current.config.id, trimmed)
          .then(() => {
            void syncClientRef.current?.catchUp();
          })
          .catch((err) => {
            pushToast({
              titulo: 'Chat bloqueado',
              mensagem: err instanceof Error ? err.message : 'Não foi possível enviar a mensagem.',
              tipo: 'alerta',
            });
          });
        return;
      }
      const msg: ChatMessage = {
        id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        senderId: state.currentUserId,
        senderName: state.currentUserName,
        senderColor: userClub?.corPrimaria ?? '#166534',
        texto: trimmed,
        timestamp: Date.now(),
        tipo: 'chat',
      };
      setState((prev) => ({ ...prev, chat: [...prev.chat, msg] }));
      realtimeService.publish('chat_message', msg);
    },
    [state.currentUserId, state.currentUserName, userClub, pushToast]
  );

  const startCareerFromLobby = useCallback(() => {
    const me = state.participants.find((p) => p.id === state.currentUserId);
    if (me && !me.isAdmin) {
      pushToast({
        titulo: 'Apenas o Administrador',
        mensagem: 'Aguarde o administrador iniciar a carreira para todos da sala.',
        tipo: 'alerta',
      });
      return;
    }
    if (!userClub) {
      pushToast({ titulo: 'Escolha um clube', mensagem: 'Selecione seu clube antes de iniciar a carreira.', tipo: 'alerta' });
      return;
    }
    if (isOnlineMode()) {
      const careerId = latestStateRef.current.config.id;
      void startCareerPhaseOnline(careerId)
        .then(() => {
          setState((prev) => ({ ...prev, phase: 'active' }));
          setActiveTabState('home');
          audioService.playWhistle(true);
          pushToast({
            titulo: 'Carreira iniciada!',
            mensagem: `Boa sorte no comando do ${userClub.nomeCurto}!`,
            tipo: 'sucesso',
          });
          void syncClientRef.current?.catchUp();
        })
        .catch((err) => {
          pushToast({
            titulo: 'Falha ao iniciar carreira',
            mensagem: err instanceof Error ? err.message : 'Apenas o administrador pode iniciar a sala.',
            tipo: 'erro',
          });
        });
      return;
    }
    setState((prev) => {
      const updatedClubs = prev.clubs;
      const updatedParticipants = prev.participants;

      const humanClubs = updatedClubs.filter((c) => c.ownerId !== null);
      const existingOffers = prev.incomingOffers ?? [];
      const seededForAllHumans: IncomingTransferOffer[] = [...existingOffers];
      humanClubs.forEach((hc, idx) => {
        const hasPendingForClub = seededForAllHumans.some(
          (o) =>
            o.status === 'pendente' &&
            prev.players.some((p) => p.id === o.playerId && p.clubeId === hc.id)
        );
        if (!hasPendingForClub) {
          const generated = generateSingleNaturalIncomingOffer({
            targetClub: hc,
            allClubs: updatedClubs,
            allPlayers: prev.players,
            nowMs: prev.clockNowMs,
            existingOffers: seededForAllHumans,
            seedOffset: idx + 1,
          });
          if (generated) {
            seededForAllHumans.unshift(generated);
          }
        }
      });
      const incomingOffers = seededForAllHumans;

      const nextState: CareerState = {
        ...prev,
        phase: 'active',
        clubs: updatedClubs,
        participants: updatedParticipants,
        incomingOffers,
        nextIncomingOfferAtMs:
          prev.nextIncomingOfferAtMs ??
          computeNextIncomingOfferAtMs(prev.clockNowMs, prev.players.length),
        adminLogs: [
          {
            id: `log_start_${Date.now()}`,
            timestamp: Date.now(),
            ator: prev.currentUserName,
            acao: 'Carreira iniciada',
            detalhe: `Janela inicial aberta por ${prev.config.janelaInicialHoras}h. Demais clubes assumidos por Bots.`,
          },
          ...prev.adminLogs,
        ],
      };

      const withBots = runIntelligentBotTransferStep(nextState, {
        maxOpenAuctions: 3,
        maxBids: 1,
        maxConcurrentBotAuctions: 12,
        seedOffset: 2,
      });
      broadcastAuctionDiff(nextState, withBots, nextState.clockNowMs);
      return withBots;
    });
    setActiveTabState('home');
    audioService.playWhistle(true);
    pushToast({ titulo: 'Carreira iniciada!', mensagem: `Boa sorte no comando do ${userClub.nomeCurto}!`, tipo: 'sucesso' });
  }, [userClub, state.participants, state.currentUserId, pushToast]);

  const enterActiveCareerFromLobby = useCallback(() => {
    if (!userClub) {
      pushToast({
        titulo: 'Escolha um clube',
        mensagem: 'Selecione um clube disponível antes de entrar no campeonato.',
        tipo: 'alerta',
      });
      return;
    }
    setState((prev) => ({ ...prev, phase: 'active' }));
    setActiveTabState('home');
    audioService.playWhistle(true);
    pushToast({
      titulo: 'Bem-vindo ao campeonato!',
      mensagem: `Assumiu o comando do ${userClub.nomeCurto}.`,
      tipo: 'sucesso',
    });
  }, [userClub, pushToast]);

  const tacticsSyncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (tacticsSyncTimerRef.current !== null) {
        window.clearTimeout(tacticsSyncTimerRef.current);
        tacticsSyncTimerRef.current = null;
      }
    };
  }, []);

  const executeOnlineTacticsCommit = useCallback(
    async (
      careerId: string,
      clubId: string,
      finalTactics: ClubTactics
    ): Promise<{ ok: boolean; stale?: boolean; message?: string }> => {
      try {
        const res = await commitTacticsOnline(careerId, clubId, finalTactics);
        if (!res.ok && res.stale) {
          pushToast({
            titulo: 'Escalação desatualizada',
            mensagem: 'Outro dispositivo atualizou sua tática antes. Sincronizando versão mais recente...',
            tipo: 'alerta',
          });
          await syncClientRef.current?.catchUp();
          return {
            ok: false,
            stale: true,
            message: 'Versão tática obsoleta rejeitada pelo servidor.',
          };
        }
        return { ok: true, message: 'Escalação confirmada no servidor!' };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao salvar tática.';
        pushToast({
          titulo: 'Erro ao salvar escalação',
          mensagem: msg,
          tipo: 'erro',
        });
        return { ok: false, message: msg };
      }
    },
    [pushToast]
  );

  const scheduleClubTacticsSync = useCallback(
    (
      careerId: string,
      clubId: string,
      finalTactics: ClubTactics,
      updatedAt: number,
      actorId: string
    ) => {
      if (!isOnlineMode()) {
        realtimeService.publish<TacticsUpdatedPayload>('tactics_updated', {
          clubId,
          tatica: finalTactics,
          updatedAt,
        });
        dataRepository.saveClubTactics(careerId, clubId, finalTactics, actorId).catch(() => {});
        return;
      }

      if (tacticsSyncTimerRef.current !== null) {
        window.clearTimeout(tacticsSyncTimerRef.current);
      }
      const debounceMs = Math.max(1500, getUsageSnapshot().economyFlags.tacticsDebounceMs);
      tacticsSyncTimerRef.current = window.setTimeout(() => {
        tacticsSyncTimerRef.current = null;
        void executeOnlineTacticsCommit(careerId, clubId, finalTactics);
      }, debounceMs);
    },
    [executeOnlineTacticsCommit]
  );

  const confirmClubTactics = useCallback(
    async (
      clubId: string
    ): Promise<{ ok: boolean; stale?: boolean; message?: string }> => {
      if (tacticsSyncTimerRef.current !== null) {
        window.clearTimeout(tacticsSyncTimerRef.current);
        tacticsSyncTimerRef.current = null;
      }
      const current = latestStateRef.current;
      const target = current.clubs.find((c) => c.id === clubId);
      if (!target) {
        return { ok: false, message: 'Clube não encontrado.' };
      }
      if (!isOnlineMode()) {
        realtimeService.publish<TacticsUpdatedPayload>('tactics_updated', {
          clubId,
          tatica: target.tatica,
          updatedAt: Date.now(),
        });
        return { ok: true, message: 'Escalação confirmada!' };
      }
      const res = await executeOnlineTacticsCommit(
        current.config.id,
        clubId,
        target.tatica
      );
      if (res.ok) {
        pushToast({
          titulo: 'Escalação confirmada',
          mensagem: 'Sua formação e tática foram registradas no servidor.',
          tipo: 'sucesso',
        });
      }
      return res;
    },
    [executeOnlineTacticsCommit, pushToast]
  );

  const updateClubTactics = useCallback(
    (
      clubId: string,
      patch: { formacao?: FormationName; modeloJogo?: GameModel; postura?: LivePosture; titulares?: string[]; banco?: string[] }
    ) => {
      const updatedAt = Date.now();
      let mergedTactics: ClubTactics | null = null;
      let careerId = '';
      let actorId = '';

      setState((prev) => {
        careerId = prev.config.id;
        actorId = prev.currentUserId;
        const target = prev.clubs.find((c) => c.id === clubId);
        if (!target) return prev;
        mergedTactics = {
          ...target.tatica,
          ...patch,
          updatedAt,
          updatedBy: prev.currentUserName,
        };
        return {
          ...prev,
          clubs: prev.clubs.map((c) => (c.id === clubId ? { ...c, tatica: mergedTactics! } : c)),
          stateRevision: (prev.stateRevision ?? 1) + 1,
        };
      });

      // Immediately persist & broadcast in solo mode, or debounce >= 1.5s in online mode
      if (mergedTactics && careerId) {
        scheduleClubTacticsSync(careerId, clubId, mergedTactics, updatedAt, actorId);
      }
    },
    [scheduleClubTacticsSync]
  );

  const autoLineupClub = useCallback(
    (clubId: string) => {
      const updatedAt = Date.now();
      let mergedTactics: ClubTactics | null = null;
      let careerId = '';
      let actorId = '';

      setState((prev) => {
        careerId = prev.config.id;
        actorId = prev.currentUserId;
        const club = prev.clubs.find((c) => c.id === clubId);
        if (!club) return prev;
        const squad = prev.players.filter((p) => p.clubeId === clubId);
        const { titulares, banco } = autoPickLineup(squad, club.tatica.formacao);
        mergedTactics = {
          ...club.tatica,
          titulares,
          banco,
          updatedAt,
          updatedBy: prev.currentUserName,
        };
        return {
          ...prev,
          clubs: prev.clubs.map((c) =>
            c.id === clubId ? { ...c, tatica: mergedTactics! } : c
          ),
        };
      });

      if (mergedTactics && careerId) {
        scheduleClubTacticsSync(careerId, clubId, mergedTactics, updatedAt, actorId);
      }
      pushToast({ titulo: 'Escalação automática aplicada', mensagem: 'Melhores atletas por posição e condição física escalados.', tipo: 'sucesso' });
    },
    [pushToast, scheduleClubTacticsSync]
  );

  const syncClubTactics = useCallback(
    async (clubId: string): Promise<ClubTactics | null> => {
      const synced = await dataRepository.fetchClubTactics(state.config.id, clubId);
      if (!synced?.tatica) return null;
      setState((prev) => ({
        ...prev,
        clubs: prev.clubs.map((c) => {
          if (c.id !== clubId) return c;
          const nextTs = synced.updatedAt || synced.tatica.updatedAt || Date.now();
          return {
            ...c,
            tatica: {
              ...synced.tatica,
              updatedAt: nextTs,
            },
          };
        }),
      }));
      return synced.tatica;
    },
    [state.config.id]
  );

  const upgradeInfrastructure = useCallback(
    (clubId: string, area: keyof ClubInfrastructure): { ok: boolean; message: string } => {
      const club = state.clubs.find((c) => c.id === clubId);
      if (!club) return { ok: false, message: 'Clube não encontrado.' };
      const curLevel = club.infra[area];
      if (curLevel >= 5) return { ok: false, message: 'Nível máximo atingido.' };

      const cost = curLevel * 10_000_000;
      const availableCash = club.caixa - club.caixaReservado;
      if (availableCash < cost) {
        return { ok: false, message: `Caixa livre insuficiente (${formatBRL(cost, true)} necessários).` };
      }

      setState((prev) => {
        const areaNames: Record<keyof ClubInfrastructure, string> = {
          estadioNivel: 'Estádio',
          baseNivel: 'Categorias de Base',
          staffNivel: 'CT & Comissão Técnica',
          departamentoMedicoNivel: 'Departamento Médico',
        };
        const humanClubIds = prev.clubs.filter((c) => c.ownerId !== null).map((c) => c.id);
        return {
          ...prev,
          clubs: prev.clubs.map((c) =>
            c.id === clubId
              ? {
                  ...c,
                  caixa: c.caixa - cost,
                  capacidadeEstadio:
                    area === 'estadioNivel' ? Math.round(c.capacidadeEstadio * 1.1) : c.capacidadeEstadio,
                  infra: { ...c.infra, [area]: curLevel + 1 },
                  infraEvolucoes: (c.infraEvolucoes ?? 0) + 1,
                  financasHistorico: [
                    {
                      id: `infra_${area}_${Date.now()}`,
                      temporada: prev.temporadaAtual,
                      rodada: prev.rodadaAtual,
                      categoria: 'Infraestrutura' as const,
                      tipo: 'despesa' as const,
                      valor: cost,
                      descricao: `Evolução ${areaNames[area]} para Nível ${curLevel + 1}`,
                      timestamp: prev.clockNowMs,
                    },
                    ...c.financasHistorico,
                  ].slice(0, FINANCE_LEDGER_MAX_RECORDS),
                }
              : c
          ),
          notifications: mergeAndPruneNotifications(
            prev.notifications,
            [
              {
                id: `notif_infra_${clubId}_${area}_${curLevel + 1}_${Date.now()}`,
                titulo: `Estrutura evoluída: ${areaNames[area]} Nível ${curLevel + 1}`,
                mensagem: `Investimento de ${formatBRL(cost, true)} concluído. A melhoria fortalece o clube e impulsiona a evolução do elenco em campo.`,
                tipo: 'sucesso',
                categoria: 'evolucao',
                clubId,
                lida: false,
                timestamp: prev.clockNowMs,
              },
            ],
            humanClubIds
          ),
        };
      });
      audioService.playBidSuccess();
      return { ok: true, message: `Evoluído para Nível ${curLevel + 1}!` };
    },
    [state.clubs]
  );

  const renewPlayerContract = useCallback(
    (playerId: string, novoSalario: number, anosExtras: number): { ok: boolean; message: string } => {
      const player = state.players.find((p) => p.id === playerId);
      if (!player) return { ok: false, message: 'Atleta não encontrado.' };
      const minAcceptable = Math.round(player.salarioMensal * (player.idade <= 26 ? 1.05 : 0.92));
      if (novoSalario < minAcceptable) {
        return {
          ok: false,
          message: `${player.nome} recusou a oferta. O representante pede pelo menos ${formatBRL(minAcceptable, true)}/mês.`,
        };
      }

      const endYear = Math.max(state.temporadaAtual, parseInt(player.fimContrato.slice(0, 4), 10) || 2026) + anosExtras;
      setState((prev) => ({
        ...prev,
        players: prev.players.map((p) =>
          p.id === playerId
            ? { ...p, salarioMensal: novoSalario, fimContrato: `${endYear}-12`, moral: Math.min(99, p.moral + 6) }
            : p
        ),
      }));
      audioService.playBidSuccess();
      return { ok: true, message: `Contrato de ${player.nome} renovado até ${endYear}-12!` };
    },
    [state.players, state.temporadaAtual]
  );

  const toggleWatchlist = useCallback((playerId: string) => {
    setState((prev) => {
      const exists = prev.watchlistIds.includes(playerId);
      return {
        ...prev,
        watchlistIds: exists
          ? prev.watchlistIds.filter((id) => id !== playerId)
          : [playerId, ...prev.watchlistIds],
      };
    });
  }, []);

  const placeTransferBid = useCallback(
    (
      playerId: string,
      valorTransferencia: number,
      salarioMensal: number,
      duracaoAnos: number
    ): { ok: boolean; message: string; isAuction?: boolean } => {
      if (!userClub) return { ok: false, message: 'Você precisa comandar um clube para negociar.' };
      const player =
        state.marketPool.find((p) => p.id === playerId) ??
        state.players.find((p) => p.id === playerId);

      if (!player) return { ok: false, message: 'Jogador não encontrado.' };
      if (player.clubeId === userClub.id) return { ok: false, message: 'Este jogador já pertence ao seu elenco.' };
      if (player.clubeId) {
        const ownerClub = state.clubs.find((c) => c.id === player.clubeId);
        if (ownerClub && ownerClub.ownerId !== null) {
          return {
            ok: false,
            message: `${player.nome} pertence ao ${ownerClub.nomeCurto} (técnico humano). Jogadores só saem se o clube aceitar vender.`,
          };
        }
      }

      const clubSquad = state.players.filter((p) => p.clubeId === userClub.id);
      if (clubSquad.length >= state.config.limiteElenco) {
        return { ok: false, message: `Limite de elenco atingido (${state.config.limiteElenco} jogadores).` };
      }

      // Check existing active auction on this player
      const existingAuction = state.auctions.find((a) => a.playerId === playerId && a.status === 'ativo');
      const existingUserReserve =
        existingAuction && existingAuction.lanceAtual.clubId === userClub.id
          ? existingAuction.lanceAtual.valorTransferencia
          : 0;
      const availableCash = userClub.caixa - userClub.caixaReservado + existingUserReserve;

      if (valorTransferencia > availableCash) {
        return {
          ok: false,
          message: `Caixa disponível insuficiente (${formatBRL(availableCash, true)} livres).`,
        };
      }

      // Realistic wage cap check grounded in real operating revenue (Master Sponsor + Home Gate + Away TV)
      const currentWageBill = clubSquad.reduce((s, p) => s + p.salarioMensal, 0);
      const userRankIdx = standings.findIndex((s) => s.clubId === userClub.id);
      const userRank = userRankIdx >= 0 ? userRankIdx + 1 : 10;
      const wageCap = computeClubMonthlyWageCap(userClub, state.config, userRank);
      if (currentWageBill + salarioMensal > wageCap) {
        return {
          ok: false,
          message: `Proposta excede o teto de folha mensal (${formatBRL(wageCap, true)}). Aceite ofertas de bots para aliviar a folha!`,
        };
      }

      // EA FC 26–style smart evaluation by selling club & player's agent
      const evalResult = evaluateTransferProposal({
        player,
        buyerClub: userClub,
        valorTransferencia,
        salarioMensal,
        duracaoAnos,
        standings,
        roundNumber: state.rodadaAtual,
        dificuldadeContratacao: state.config.dificuldadeContratacao,
        existingAuction,
      });

      if (!evalResult.accepted) {
        return {
          ok: false,
          message: evalResult.agentVerdict,
        };
      }

      if (isOnlineMode()) {
        const careerId = state.config.id;
        const clubId = userClub.id;
        if (existingAuction) {
          void placeBidOnline({
            careerId,
            auctionId: existingAuction.id,
            clubId,
            feeBrl: valorTransferencia,
            salaryBrl: salarioMensal,
            years: duracaoAnos,
          })
            .then(() => {
              void syncClientRef.current?.catchUp();
            })
            .catch((err) => {
              pushToast({
                titulo: 'Lance recusado pelo servidor',
                mensagem: err instanceof Error ? err.message : 'Outro clube deu um lance maior.',
                tipo: 'alerta',
              });
              void syncClientRef.current?.catchUp();
            });
        } else {
          void openAuctionOnline({
            careerId,
            clubId,
            player,
            feeBrl: valorTransferencia,
            salaryBrl: salarioMensal,
            years: duracaoAnos,
          })
            .then(() => {
              void syncClientRef.current?.catchUp();
            })
            .catch((err) => {
              pushToast({
                titulo: 'Não foi possível abrir o leilão',
                mensagem: err instanceof Error ? err.message : 'Tente novamente em instantes.',
                tipo: 'alerta',
              });
              void syncClientRef.current?.catchUp();
            });
        }

        audioService.playBidSuccess();
        return {
          ok: true,
          isAuction: true,
          message: existingAuction
            ? `Lance de ${formatBRL(valorTransferencia, true)} enviado ao servidor.`
            : `Leilão de ${state.config.duracaoLeilaoHoras}h aberto no servidor!`,
        };
      }

      const now = state.clockNowMs;
      const newBid: BidEntry = {
        id: `bid_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        clubId: userClub.id,
        clubName: userClub.nomeCurto,
        ownerName: state.currentUserName,
        isBot: false,
        valorTransferencia,
        salarioMensal,
        duracaoAnos,
        timestamp: now,
      };

      setState((prev) => {
        let clubs = [...prev.clubs];
        const prevAuction = prev.auctions.find((a) => a.playerId === playerId && a.status === 'ativo');

        if (prevAuction) {
          // Release previous leader's reserved cash
          const oldLeaderId = prevAuction.lanceAtual.clubId;
          const oldAmount = prevAuction.lanceAtual.valorTransferencia;
          clubs = clubs.map((c) => {
            if (c.id === oldLeaderId && c.id === userClub.id) {
              return { ...c, caixaReservado: Math.max(0, c.caixaReservado - oldAmount) + valorTransferencia };
            }
            if (c.id === oldLeaderId) {
              return { ...c, caixaReservado: Math.max(0, c.caixaReservado - oldAmount) };
            }
            if (c.id === userClub.id) {
              return { ...c, caixaReservado: c.caixaReservado + valorTransferencia };
            }
            return c;
          });

          // Anti-snipe auto extension if within last N minutes
          const antiSnipeMs = prev.config.antiSnipeMinutos * 60_000;
          const remaining = prevAuction.encerraEm - now;
          const shouldExtend = remaining <= antiSnipeMs;
          const newEnd = shouldExtend ? now + antiSnipeMs : prevAuction.encerraEm;

          const auctions = prev.auctions.map((a) =>
            a.id === prevAuction.id
              ? {
                  ...a,
                  encerraEm: newEnd,
                  extensoesAntiSnipe: shouldExtend ? a.extensoesAntiSnipe + 1 : a.extensoesAntiSnipe,
                  lances: [newBid, ...a.lances],
                  lanceAtual: newBid,
                  participantesClubIds: Array.from(new Set([...a.participantesClubIds, userClub.id])),
                }
              : a
          );

          const nextState: CareerState = {
            ...prev,
            clubs: recomputeReservedCashFromAuctions(clubs, auctions),
            auctions,
            notifications: mergeAndPruneNotifications(
              prev.notifications,
              [
                {
                  id: `notif_bid_${Date.now()}`,
                  titulo: shouldExtend ? 'Lance registrado + Anti-Snipe!' : 'Novo lance líder!',
                  mensagem: `Você lidera o leilão por ${player.nome} (${formatBRL(valorTransferencia, true)}).`,
                  tipo: 'leilao' as const,
                  categoria: 'janela' as const,
                  clubId: userClub.id,
                  lida: false,
                  timestamp: now,
                },
              ],
              clubs.filter((c) => c.ownerId !== null).map((c) => c.id)
            ),
          };
          broadcastAuctionDiff(prev, nextState, now);
          return nextState;
        }

        // Open new public 5h auction (supports multiplayer rivalry & bot competition)
        clubs = clubs.map((c) =>
          c.id === userClub.id
            ? { ...c, caixaReservado: c.caixaReservado + valorTransferencia }
            : c
        );

        const newAuction: TransferAuction = {
          id: `auc_${prev.config.id}_${player.id}_${Date.now()}`,
          playerId: player.id,
          playerSnapshot: player,
          status: 'ativo',
          abertoEm: now,
          encerraEm: now + prev.config.duracaoLeilaoHoras * 3600_000,
          extensoesAntiSnipe: 0,
          lances: [newBid],
          lanceAtual: newBid,
          participantesClubIds: [userClub.id],
        };

        const nextAuctions = [newAuction, ...prev.auctions];
        const nextState: CareerState = {
          ...prev,
          clubs: recomputeReservedCashFromAuctions(clubs, nextAuctions),
          auctions: nextAuctions,
          stateRevision: (prev.stateRevision ?? 1) + 1,
          news: [
            {
              id: `news_auc_${prev.config.id}_${Date.now()}`,
              rodada: prev.rodadaAtual,
              categoria: 'Mercado' as const,
              titulo: `Leilão aberto: ${userClub.nomeCurto} envia oferta por ${player.nome}`,
              resumo: `Proposta de ${formatBRL(valorTransferencia, true)} abre disputa pública de ${prev.config.duracaoLeilaoHoras}h no mercado.`,
              timestamp: now,
              clubId: userClub.id,
            },
            ...prev.news,
          ].slice(0, 40),
        };
        broadcastAuctionDiff(prev, nextState, now);
        return nextState;
      });

      audioService.playBidSuccess();
      return {
        ok: true,
        isAuction: true,
        message: existingAuction
          ? `${evalResult.agentVerdict} Lance de ${formatBRL(valorTransferencia, true)} registrado.`
          : `${evalResult.agentVerdict} Leilão público de ${state.config.duracaoLeilaoHoras}h aberto!`,
      };
    },
    [userClub, state.marketPool, state.players, state.auctions, state.clubs, state.config, state.clockNowMs, state.currentUserName, state.rodadaAtual, standings, pushToast]
  );

  const simulateBotBidOnAuction = useCallback(
    (auctionId: string) => {
      if (isOnlineMode()) {
        pushToast({
          titulo: 'Mercado autoritativo',
          mensagem: 'No modo online, lances de bots são determinados pelo relógio do servidor.',
          tipo: 'info',
        });
        return;
      }
      setState((prev) => {
        const auc = prev.auctions.find((a) => a.id === auctionId && a.status === 'ativo');
        if (!auc) return prev;
        const candidateBots = prev.clubs.filter(
          (c) =>
            c.id !== auc.lanceAtual.clubId &&
            c.ownerId === null &&
            c.caixa - c.caixaReservado > auc.lanceAtual.valorTransferencia * 1.1
        );
        if (candidateBots.length === 0) return prev;

        const bot = candidateBots[Math.floor(Math.random() * candidateBots.length)];
        const nextFee = Math.round((auc.lanceAtual.valorTransferencia * 1.07) / 100_000) * 100_000;
        const now = prev.clockNowMs;
        const botBid: BidEntry = {
          id: `bid_bot_${Date.now()}`,
          clubId: bot.id,
          clubName: bot.nomeCurto,
          ownerName: 'Bot IA',
          isBot: true,
          valorTransferencia: nextFee,
          salarioMensal: Math.round(auc.lanceAtual.salarioMensal * 1.05),
          duracaoAnos: 3,
          timestamp: now,
        };

        const oldLeaderId = auc.lanceAtual.clubId;
        const oldFee = auc.lanceAtual.valorTransferencia;

        const clubs = prev.clubs.map((c) => {
          if (c.id === oldLeaderId) {
            return { ...c, caixaReservado: Math.max(0, c.caixaReservado - oldFee) };
          }
          if (c.id === bot.id) {
            return { ...c, caixaReservado: c.caixaReservado + nextFee };
          }
          return c;
        });

        const antiSnipeMs = prev.config.antiSnipeMinutos * 60_000;
        const shouldExtend = auc.encerraEm - now <= antiSnipeMs;

        const auctions = prev.auctions.map((a) =>
          a.id === auctionId
            ? {
                ...a,
                encerraEm: shouldExtend ? now + antiSnipeMs : a.encerraEm,
                extensoesAntiSnipe: shouldExtend ? a.extensoesAntiSnipe + 1 : a.extensoesAntiSnipe,
                lances: [botBid, ...a.lances],
                lanceAtual: botBid,
                participantesClubIds: Array.from(new Set([...a.participantesClubIds, bot.id])),
              }
            : a
        );

        const humanClubIds = clubs.filter((c) => c.ownerId !== null).map((c) => c.id);
        const notifications: AppNotification[] =
          oldLeaderId && clubs.some((c) => c.id === oldLeaderId && c.ownerId !== null)
            ? mergeAndPruneNotifications(
                prev.notifications,
                [
                  {
                    id: `notif_outbid_${Date.now()}`,
                    titulo: `Lance superado por ${bot.nomeCurto}!`,
                    mensagem: `${bot.nomeCurto} ofereceu ${formatBRL(nextFee, true)} por ${auc.playerSnapshot.nome}. Seu caixa foi liberado.`,
                    tipo: 'alerta',
                    categoria: 'janela',
                    clubId: oldLeaderId,
                    lida: false,
                    timestamp: now,
                  },
                ],
                humanClubIds
              )
            : prev.notifications;

        const nextState: CareerState = {
          ...prev,
          clubs: recomputeReservedCashFromAuctions(clubs, auctions),
          auctions,
          notifications,
        };
        broadcastAuctionDiff(prev, nextState, now);
        return nextState;
      });
    },
    [pushToast]
  );

  const closeDueAuctionIfNeeded = useCallback((auctionId: string) => {
    if (!isOnlineMode() || !auctionId) return;
    if (closingAuctionsRef.current.has(auctionId)) return;
    closingAuctionsRef.current.add(auctionId);
    const careerId = latestStateRef.current.config.id;
    void closeDueAuctionOnline(careerId, auctionId)
      .then((res) => {
        if (res.closed) {
          void syncClientRef.current?.catchUp();
        }
      })
      .catch(() => {
        closingAuctionsRef.current.delete(auctionId);
      });
  }, []);

  const finalizeIncomingOfferSale = useCallback(
    (
      prev: CareerState,
      offer: IncomingTransferOffer,
      sellerClub: Club,
      player: Player,
      finalFee: number,
      now: number
    ): CareerState => {
      const isDomesticBuyer = prev.clubs.some((c) => c.id === offer.buyerClubId);
      let players = prev.players;
      let marketPool = prev.marketPool;

      if (isDomesticBuyer) {
        const buyer = prev.clubs.find((c) => c.id === offer.buyerClubId)!;
        players = prev.players.map((p) =>
          p.id === player.id
            ? {
                ...p,
                clubeId: buyer.id,
                clubeAtualNome: buyer.nomeCurto,
                clubeOrigemSlug: buyer.slug,
                clubeOrigemCor: buyer.corPrimaria,
                clubeOrigemCorSecundaria: buyer.corSecundaria,
              }
            : p
        );
      } else {
        players = prev.players.filter((p) => p.id !== player.id);
        marketPool = [
          {
            ...player,
            clubeId: null,
            clubeAtualNome: offer.buyerClubName,
            clubeOrigemSlug: offer.buyerClubSlug,
            ligaOrigem: offer.buyerLeague,
            clubeOrigemCor: offer.buyerCor1,
            clubeOrigemCorSecundaria: offer.buyerCor2,
          },
          ...prev.marketPool,
        ];
      }

      const remainingUserSquad = players.filter((p) => p.clubeId === sellerClub.id);
      const clubs = prev.clubs.map((c) => {
        if (c.id === sellerClub.id) {
          let nextTit = c.tatica.titulares.filter((id) => id !== player.id);
          let nextBan = c.tatica.banco.filter((id) => id !== player.id);
          if (nextTit.length < 11) {
            const auto = autoPickLineup(remainingUserSquad, c.tatica.formacao);
            nextTit = auto.titulares;
            nextBan = auto.banco;
          }
          return {
            ...c,
            caixa: c.caixa + finalFee,
            tatica: { ...c.tatica, titulares: nextTit, banco: nextBan },
            financasHistorico: [
              {
                id: `sale_${offer.id}`,
                temporada: prev.temporadaAtual,
                rodada: prev.rodadaAtual,
                categoria: 'Transferências' as const,
                tipo: 'receita' as const,
                valor: finalFee,
                descricao: `Venda de ${player.nome} para ${offer.buyerClubName}`,
                timestamp: now,
              },
              ...c.financasHistorico,
            ].slice(0, FINANCE_LEDGER_MAX_RECORDS),
          };
        }
        if (isDomesticBuyer && c.id === offer.buyerClubId) {
          const buyerSquad = players.filter((p) => p.clubeId === c.id);
          const buyerTatica = integrateSigningIntoLineup(c, buyerSquad, {
            ...player,
            clubeId: c.id,
          });
          return {
            ...c,
            caixa: Math.max(0, c.caixa - finalFee),
            tatica: buyerTatica,
            financasHistorico: [
              {
                id: `buy_${prev.config.id}_${offer.id}`,
                temporada: prev.temporadaAtual,
                rodada: prev.rodadaAtual,
                categoria: 'Transferências' as const,
                tipo: 'despesa' as const,
                valor: finalFee,
                descricao: `Contratação de ${player.nome} (${sellerClub.nomeCurto})`,
                timestamp: now,
              },
              ...c.financasHistorico,
            ].slice(0, FINANCE_LEDGER_MAX_RECORDS),
          };
        }
        return c;
      });

      const incomingOffers = (prev.incomingOffers ?? []).map((o) =>
        o.id === offer.id ? { ...o, valorOferta: finalFee, status: 'aceita' as const } : o
      );

      const humanClubIds = clubs.filter((c) => c.ownerId !== null).map((c) => c.id);

      return {
        ...prev,
        clubs,
        players,
        marketPool,
        incomingOffers,
        stateRevision: (prev.stateRevision ?? 1) + 1,
        notifications: mergeAndPruneNotifications(
          prev.notifications,
          [
            {
              id: `notif_sale_${offer.id}`,
              titulo: `Venda concluída: ${player.nome} (${formatBRL(finalFee, true)})`,
              mensagem: `${player.nome} foi negociado com ${offer.buyerClubName}. Receita creditada no caixa e folha reduzida em ${formatBRL(player.salarioMensal, true)}/mês.`,
              tipo: 'sucesso',
              categoria: 'venda',
              clubId: sellerClub.id,
              lida: false,
              timestamp: now,
            },
          ],
          humanClubIds
        ),
        transfers: [
          {
            id: `trf_sale_${prev.config.id}_${offer.id}`,
            playerId: player.id,
            playerName: player.nome,
            playerOverall: player.overall,
            posicao: player.posicao,
            origemClubId: sellerClub.id,
            origemNome: sellerClub.nomeCurto,
            destinoClubId: offer.buyerClubId,
            destinoNome: offer.buyerClubName,
            destinoSlug: offer.buyerClubSlug,
            valor: finalFee,
            salarioMensal: player.salarioMensal,
            temporada: prev.temporadaAtual,
            rodada: prev.rodadaAtual,
            timestamp: now,
          },
          ...prev.transfers,
        ].slice(0, 120),
        news: [
          {
            id: `news_sale_${prev.config.id}_${offer.id}`,
            rodada: prev.rodadaAtual,
            categoria: 'Mercado' as const,
            titulo: `VENDA FECHADA: ${sellerClub.nomeCurto} negocia ${player.nome} com ${offer.buyerClubName}`,
            resumo: `Clube recebe ${formatBRL(finalFee, true)} no caixa e alivia ${formatBRL(player.salarioMensal, true)}/mês na folha.`,
            timestamp: now,
            clubId: sellerClub.id,
          },
          ...prev.news,
        ].slice(0, 40),
      };
    },
    []
  );

  const acceptIncomingOffer = useCallback(
    (offerId: string): { ok: boolean; message: string } => {
      if (!userClub) return { ok: false, message: 'Você precisa comandar um clube.' };
      const offer = (state.incomingOffers ?? []).find((o) => o.id === offerId && o.status === 'pendente');
      if (!offer) return { ok: false, message: 'Oferta não encontrada ou já respondida.' };

      const player = state.players.find((p) => p.id === offer.playerId && p.clubeId === userClub.id);
      if (!player) return { ok: false, message: 'Este jogador não está mais no seu elenco.' };

      const clubSquad = state.players.filter((p) => p.clubeId === userClub.id);
      if (clubSquad.length <= 16) {
        return { ok: false, message: 'Elenco mínimo de 16 atletas atingido. Contrate antes de vender.' };
      }

      if (isOnlineMode()) {
        const careerId = state.config.id;
        void respondIncomingOfferOnline(careerId, offerId, 'accept')
          .then((res) => {
            if (res.expired) {
              pushToast({ titulo: 'Proposta expirada', tipo: 'alerta' });
            } else {
              void syncClientRef.current?.catchUp();
            }
          })
          .catch((err) => {
            pushToast({
              titulo: 'Falha ao aceitar proposta',
              mensagem: err instanceof Error ? err.message : 'Tente novamente.',
              tipo: 'erro',
            });
          });
        audioService.playBidSuccess();
        return {
          ok: true,
          message: `Venda de ${player.nome} enviada para confirmação do servidor.`,
        };
      }

      const now = state.clockNowMs;
      setState((prev) => finalizeIncomingOfferSale(prev, offer, userClub, player, offer.valorOferta, now));

      audioService.playBidSuccess();
      return {
        ok: true,
        message: `${player.nome} vendido ao ${offer.buyerClubName} por ${formatBRL(offer.valorOferta, true)}!`,
      };
    },
    [userClub, state.config.id, state.incomingOffers, state.players, state.clockNowMs, finalizeIncomingOfferSale, pushToast]
  );

  const rejectIncomingOffer = useCallback((offerId: string) => {
    if (isOnlineMode()) {
      const careerId = latestStateRef.current.config.id;
      void respondIncomingOfferOnline(careerId, offerId, 'reject').catch(() => {});
    }
    setState((prev) => ({
      ...prev,
      incomingOffers: (prev.incomingOffers ?? []).map((o) =>
        o.id === offerId ? { ...o, status: 'recusada' as const } : o
      ),
    }));
  }, []);

  const counterIncomingOffer = useCallback(
    (
      offerId: string,
      askingValue: number
    ): {
      ok: boolean;
      outcome: 'accepted' | 'countered' | 'rejected' | 'error';
      message: string;
      newOfferValue?: number;
    } => {
      if (!userClub) {
        return { ok: false, outcome: 'error', message: 'Você precisa comandar um clube.' };
      }
      const offer = (state.incomingOffers ?? []).find(
        (o) => o.id === offerId && o.status === 'pendente'
      );
      if (!offer) {
        return { ok: false, outcome: 'error', message: 'Proposta não encontrada ou já encerrada.' };
      }
      const player = state.players.find((p) => p.id === offer.playerId && p.clubeId === userClub.id);
      if (!player) {
        return { ok: false, outcome: 'error', message: 'Este atleta não está mais no seu elenco.' };
      }
      const clubSquad = state.players.filter((p) => p.clubeId === userClub.id);
      if (clubSquad.length <= 16) {
        return {
          ok: false,
          outcome: 'error',
          message: 'Elenco mínimo de 16 atletas atingido. Contrate antes de vender.',
        };
      }

      if (isOnlineMode()) {
        const careerId = state.config.id;
        void respondIncomingOfferOnline(careerId, offerId, 'counter', askingValue)
          .then(() => {
            void syncClientRef.current?.catchUp();
          })
          .catch((err) => {
            pushToast({
              titulo: 'Falha ao enviar contraproposta',
              mensagem: err instanceof Error ? err.message : 'Tente novamente.',
              tipo: 'erro',
            });
          });
        audioService.playBidSuccess();
        return {
          ok: true,
          outcome: 'countered',
          message: `Contraproposta de ${formatBRL(askingValue, true)} registrada no servidor.`,
          newOfferValue: askingValue,
        };
      }

      const buyerClub = state.clubs.find((c) => c.id === offer.buyerClubId);
      const decision = evaluateIncomingOfferCounterOffer({
        offer,
        counterValue: askingValue,
        player,
        buyerClub,
      });

      if (decision.outcome === 'error') {
        return { ok: false, outcome: 'error', message: decision.message };
      }

      const now = state.clockNowMs;

      if (decision.outcome === 'accepted') {
        setState((prev) =>
          finalizeIncomingOfferSale(prev, offer, userClub, player, decision.finalValue, now)
        );
        audioService.playBidSuccess();
        return {
          ok: true,
          outcome: 'accepted',
          message: decision.message,
          newOfferValue: decision.finalValue,
        };
      }

      if (decision.outcome === 'countered') {
        setState((prev) => ({
          ...prev,
          incomingOffers: (prev.incomingOffers ?? []).map((o) =>
            o.id === offerId
              ? {
                  ...o,
                  valorInicial: o.valorInicial ?? o.valorOferta,
                  valorOferta: decision.finalValue,
                  contraPropostaValor: askingValue,
                  contraPropostasUsadas: (o.contraPropostasUsadas ?? 0) + 1,
                  respostaNota: decision.nota ?? decision.message,
                }
              : o
          ),
          stateRevision: (prev.stateRevision ?? 1) + 1,
        }));
        audioService.playBidSuccess();
        return {
          ok: true,
          outcome: 'countered',
          message: decision.message,
          newOfferValue: decision.finalValue,
        };
      }

      setState((prev) => ({
        ...prev,
        incomingOffers: (prev.incomingOffers ?? []).map((o) =>
          o.id === offerId
            ? {
                ...o,
                status: 'recusada' as const,
                contraPropostaValor: askingValue,
                respostaNota: decision.nota ?? decision.message,
              }
            : o
        ),
        stateRevision: (prev.stateRevision ?? 1) + 1,
      }));
      return {
        ok: false,
        outcome: 'rejected',
        message: decision.message,
      };
    },
    [userClub, state.incomingOffers, state.players, state.clubs, state.clockNowMs, finalizeIncomingOfferSale]
  );

  const simulateSingleRoundFixtures = useCallback((currentState: CareerState, roundNum: number) => {
    const roundFixtures = currentState.fixtures.filter((f) => f.rodada === roundNum);
    const results = new Map<string, MatchResult>();

    const currentStandings = computeStandings(currentState.clubs, currentState.fixtures);
    const rankByClub = new Map<string, number>();
    currentStandings.forEach((row, idx) => rankByClub.set(row.clubId, idx + 1));

    for (const f of roundFixtures) {
      const homeClub = currentState.clubs.find((c) => c.id === f.homeClubId);
      const awayClub = currentState.clubs.find((c) => c.id === f.awayClubId);
      if (!homeClub || !awayClub) continue;

      const homeSquad = currentState.players.filter((p) => p.clubeId === homeClub.id);
      const awaySquad = currentState.players.filter((p) => p.clubeId === awayClub.id);

      // Bots dynamically pick optimal tactics vs opponent before kickoff scaled by admin nivelBots
      const effHome: Club =
        homeClub.ownerId === null
          ? { ...homeClub, tatica: choosePreMatchBotTactics(homeClub, homeSquad, awayClub, awaySquad, true, currentState.config.nivelBots) }
          : homeClub;
      const effAway: Club =
        awayClub.ownerId === null
          ? { ...awayClub, tatica: choosePreMatchBotTactics(awayClub, awaySquad, homeClub, homeSquad, false, currentState.config.nivelBots) }
          : awayClub;

      const result = simulateMatch({
        fixtureId: f.id,
        seed: f.seed,
        homeClub: effHome,
        awayClub: effAway,
        homeSquad,
        awaySquad,
        config: currentState.config,
        commands: currentState.liveCommands[f.id] ?? [],
        homeRank: rankByClub.get(homeClub.id) ?? 10,
        awayRank: rankByClub.get(awayClub.id) ?? 10,
        roundNumber: roundNum,
      });
      results.set(f.id, result);
    }

    return results;
  }, []);

  const startNextRoundLive = useCallback(() => {
    if (state.activeMatchFixtureId) {
      setActiveTab('match');
      return;
    }
    const nextRound = state.rodadaAtual + 1;
    if (nextRound > 38) {
      pushToast({ titulo: 'Temporada concluída', mensagem: 'Avance para a próxima temporada na aba Campeonato.', tipo: 'info' });
      return;
    }
    if (state.phase === 'active') {
      const roundFixtures = state.fixtures.filter((f) => f.rodada === nextRound);
      const scheduledAt = roundFixtures[0]?.scheduledAt ?? Infinity;
      if (state.clockNowMs < scheduledAt) {
        pushToast({
          titulo: 'Início automático no horário oficial',
          mensagem: 'Com o jogo ativo, ninguém pode adiantar ou simular partidas antes do horário agendado.',
          tipo: 'alerta',
        });
        return;
      }
    }

    setState((prev) => launchSynchronizedRoundMatchday(prev, prev.clockNowMs, userClub?.id ?? null));

    setActiveTab('match');
    audioService.playWhistle(true);
  }, [state.activeMatchFixtureId, state.phase, state.rodadaAtual, state.fixtures, state.clockNowMs, userClub, launchSynchronizedRoundMatchday, setActiveTab, pushToast]);

  const simulateRoundInstantly = useCallback(() => {
    if (state.phase === 'active') {
      pushToast({
        titulo: 'Simulação manual bloqueada',
        mensagem: 'Quando o jogo está ativo, ninguém pode avançar o tempo ou simular partidas manualmente.',
        tipo: 'alerta',
      });
      return;
    }
  }, [state.phase, pushToast]);

  const submitLiveMatchCommand = useCallback(
    (fixtureId: string, command: MatchCommand) => {
      const normalizedCmd: MatchCommand = {
        ...command,
        minuto: Math.max(1, Math.min(120, Math.floor(command.minuto))),
        segundo: Math.max(0, Math.min(59, Math.floor(command.segundo ?? 0))),
      };

      if (isOnlineMode()) {
        const careerId = latestStateRef.current.config.id;
        void dispatchOnlineMatchCommand({
          careerId,
          fixtureId,
          command: normalizedCmd,
        }).then((res) => {
          if (!res.ok) {
            pushToast({
              titulo: 'Comando rejeitado pelo servidor',
              mensagem: res.error ?? 'Verifique se a partida está ao vivo e pertence ao seu clube.',
              tipo: 'alerta',
            });
            return;
          }
          const appliedMin = res.fromMinute ?? normalizedCmd.minuto;
          const appliedSec = res.fromSecond ?? normalizedCmd.segundo ?? 0;
          pushToast({
            titulo: 'Comando aplicado ao vivo',
            mensagem: `Confirmado em ${appliedMin}'${String(appliedSec).padStart(2, '0')} para todos os técnicos.`,
            tipo: 'sucesso',
          });
        });
        return;
      }

      let advanceTargetIdx: number | null = null;
      const snapshotBefore = livePlaybackStore.getSnapshot();
      const curPlayIdx =
        snapshotBefore.fixtureId === fixtureId ? snapshotBefore.index : 0;
      const isHalftimeNow =
        snapshotBefore.fixtureId === fixtureId &&
        snapshotBefore.halftimeSecondsLeft !== null &&
        snapshotBefore.halftimeSecondsLeft > 0;

      setState((prev) => {
        const isCupFixture = Boolean(prev.liveCupFixtures?.some((f) => f.id === fixtureId));
        const fixture = isCupFixture
          ? prev.liveCupFixtures?.find((f) => f.id === fixtureId)
          : prev.fixtures.find((f) => f.id === fixtureId);
        if (!fixture) return prev;

        const homeResolved = resolveAnyClubAndSquadForLiveMatch(
          fixture.homeClubId,
          prev.clubs,
          prev.players,
          prev.activeCups,
          prev.temporadaAtual
        );
        const awayResolved = resolveAnyClubAndSquadForLiveMatch(
          fixture.awayClubId,
          prev.clubs,
          prev.players,
          prev.activeCups,
          prev.temporadaAtual
        );
        if (!homeResolved || !awayResolved) return prev;
        const homeClub = homeResolved.club;
        const awayClub = awayResolved.club;
        const homeSquad = homeResolved.squad;
        const awaySquad = awayResolved.squad;

        const existingCmds = prev.liveCommands[fixtureId] ?? [];
        const nextSeq =
          existingCmds.reduce((m, c) => Math.max(m, c.commandSeq ?? 0), 0) + 1;
        const enrichedCommand: MatchCommand = {
          ...normalizedCmd,
          id: normalizedCmd.id ?? `local_cmd_${fixtureId}_${nextSeq}`,
          commandSeq: normalizedCmd.commandSeq ?? nextSeq,
        };
        const nextCmds = [...existingCmds, enrichedCommand].sort(compareMatchCommands);

        const effHome: Club =
          homeClub.ownerId === null
            ? { ...homeClub, tatica: choosePreMatchBotTactics(homeClub, homeSquad, awayClub, awaySquad, true, prev.config.nivelBots) }
            : homeClub;
        const effAway: Club =
          awayClub.ownerId === null
            ? { ...awayClub, tatica: choosePreMatchBotTactics(awayClub, awaySquad, homeClub, homeSquad, false, prev.config.nivelBots) }
            : awayClub;

        const currentStandings = computeStandings(prev.clubs, prev.fixtures);
        const rankByClub = new Map<string, number>();
        currentStandings.forEach((row, idx) => rankByClub.set(row.clubId, idx + 1));

        // Lock all events, goals & stats strictly before `(minuto, segundo)` so nothing in the past changes
        const updatedResult = simulateMatch({
          fixtureId: fixture.id,
          seed: fixture.seed,
          homeClub: effHome,
          awayClub: effAway,
          homeSquad,
          awaySquad,
          config: prev.config,
          commands: nextCmds,
          previousResult: fixture.result,
          resimulateFromMinute: enrichedCommand.minuto,
          resimulateFromSecond: enrichedCommand.segundo ?? 0,
          homeRank: rankByClub.get(homeClub.id) ?? 10,
          awayRank: rankByClub.get(awayClub.id) ?? 10,
          roundNumber: fixture.rodada,
          competitionId: fixture.competitionId,
          stageLabel: fixture.stageLabel,
        });

        if (!isHalftimeNow) {
          const targetSec = enrichedCommand.segundo ?? 0;
          const idx = updatedResult.events.findIndex(
            (ev, i) =>
              i > curPlayIdx &&
              ev.minuto === enrichedCommand.minuto &&
              (ev.segundo ?? 0) === targetSec &&
              (ev.tipo === 'tactic_change' ||
                ev.tipo === 'substitution' ||
                ev.tipo === 'swap_positions')
          );
          if (idx !== -1) {
            advanceTargetIdx = idx;
          }
        }

        if (isCupFixture && prev.liveCupFixtures) {
          return {
            ...prev,
            liveCommands: { ...prev.liveCommands, [fixtureId]: nextCmds },
            liveCupFixtures: prev.liveCupFixtures.map((f) =>
              f.id === fixtureId ? { ...f, result: updatedResult } : f
            ),
          };
        }

        return {
          ...prev,
          liveCommands: { ...prev.liveCommands, [fixtureId]: nextCmds },
          fixtures: prev.fixtures.map((f) =>
            f.id === fixtureId ? { ...f, result: updatedResult } : f
          ),
        };
      });

      if (advanceTargetIdx !== null) {
        livePlaybackStore.advanceToIndex(fixtureId, advanceTargetIdx);
      }

      const toastTitle =
        normalizedCmd.tipo === 'substitution'
          ? 'Substituição aplicada'
          : normalizedCmd.tipo === 'swap_positions'
            ? 'Posições invertidas em campo'
            : normalizedCmd.novaPostura
              ? `Postura: ${normalizedCmd.novaPostura}`
              : normalizedCmd.novoModelo
                ? `Estilo: ${normalizedCmd.novoModelo}`
                : normalizedCmd.novaFormacao
                  ? `Formação: ${normalizedCmd.novaFormacao}`
                  : 'Ajuste tático aplicado';
      pushToast({
        titulo: toastTitle,
        mensagem: `Aplicado imediatamente em ${normalizedCmd.minuto}'${String(normalizedCmd.segundo ?? 0).padStart(2, '0')} no campo 2D.`,
        tipo: 'info',
      });
    },
    [pushToast]
  );

  const finishActiveLiveMatch = useCallback(() => {
    if (isOnlineMode()) {
      setState((prev) => ({
        ...prev,
        activeMatchFixtureId: null,
        liveMatchStartedAtMs: null,
      }));
      setActiveTab('home');
      return;
    }
    let bonusNotif: { titulo: string; mensagem: string } | null = null;
    let finishedToastTitle = 'Rodada concluída!';
    let finishedToastMessage = 'Tabela CBF, moral e bilheteria atualizados.';

    setState((prev) => {
      const isCupBatch = Boolean(
        prev.liveCupFixtures &&
          prev.liveCupFixtures.length > 0 &&
          prev.liveCupFixtures.some((f) => f.id === prev.activeMatchFixtureId)
      );

      if (isCupBatch && prev.liveCupFixtures) {
        const activeCupFixture =
          prev.liveCupFixtures.find((f) => f.id === prev.activeMatchFixtureId) ??
          prev.liveCupFixtures[0];
        const roundNum = activeCupFixture.rodada;
        const baseCups = getOrBuildSeasonCups({
          temporadaAtual: prev.temporadaAtual,
          rodadaAtual: prev.rodadaAtual,
          clubs: prev.clubs,
          players: prev.players,
          activeCups: prev.activeCups,
        });
        const updatedCups = applyLiveCupFixturesToSeasonCups(
          baseCups,
          roundNum,
          prev.liveCupFixtures,
          prev.clubs,
          prev.players
        );

        // Credit gate revenue (minus stadium maintenance) & away TV quota (minus travel logistics) to any Série A club that played in this cup matchday
        const clubsWithGate = prev.clubs.map((club) => {
          const playedCupMatch = prev.liveCupFixtures?.find(
            (f) => f.homeClubId === club.id || f.awayClubId === club.id
          );
          if (!playedCupMatch?.result) return club;
          const isHome = playedCupMatch.homeClubId === club.id;
          const revenue = isHome
            ? playedCupMatch.result.bilheteriaEstimada
            : playedCupMatch.result.cotaTvVisitante ?? 350_000;
          const compLabel = `${playedCupMatch.competitionName ?? 'Copa'} · ${playedCupMatch.stageLabel ?? `Rodada ${roundNum}`}`;
          const maintOrLogistics = isHome
            ? playedCupMatch.result.custoManutencaoEstadio ??
              computeHomeStadiumMaintenanceCost({
                homeClub: club,
                bilheteriaBruta: revenue,
                publicoPresente: playedCupMatch.result.publicoPresente,
                competitionId: playedCupMatch.competitionId,
              })
            : computeAwayMatchLogisticsCost({
                awayClub: club,
                competitionId: playedCupMatch.competitionId,
              });
          return {
            ...club,
            caixa: club.caixa + revenue - maintOrLogistics,
            financasHistorico: [
              {
                id: `fin_cup_${playedCupMatch.id}_${club.id}`,
                temporada: prev.temporadaAtual,
                rodada: roundNum,
                categoria: (isHome ? 'Bilheteria' : 'TV') as 'Bilheteria' | 'TV',
                tipo: 'receita' as const,
                valor: revenue,
                descricao: isHome
                  ? `${compLabel} (${club.estadio} · líquido ${formatBRL(revenue - maintOrLogistics, true)} após manutenção)`
                  : compLabel,
                timestamp: prev.clockNowMs,
              },
              {
                id: `fin_cup_maint_${playedCupMatch.id}_${club.id}`,
                temporada: prev.temporadaAtual,
                rodada: roundNum,
                categoria: 'Infraestrutura' as const,
                tipo: 'despesa' as const,
                valor: maintOrLogistics,
                descricao: isHome
                  ? `Manutenção e operação · ${club.estadio} (retirado da bilheteria · ${compLabel})`
                  : `Logística e viagem de delegação (Visitante · ${compLabel})`,
                timestamp: prev.clockNowMs,
              },
              ...club.financasHistorico,
            ].slice(0, FINANCE_LEDGER_MAX_RECORDS),
          };
        });

        // Settle progressive stage prizes, runner-up/champion prizes, and trophies for completed cup phases
        const cupSettlement = settleCupPrizesAndTrophies({
          clubs: clubsWithGate,
          activeCups: updatedCups,
          temporadaAtual: prev.temporadaAtual,
          roundNumber: roundNum,
          clockNowMs: prev.clockNowMs,
        });
        const humanClubIds = cupSettlement.clubs.filter((c) => c.ownerId !== null).map((c) => c.id);
        const nextNotifications =
          cupSettlement.notifications.length > 0
            ? mergeAndPruneNotifications(prev.notifications, cupSettlement.notifications, humanClubIds)
            : prev.notifications;
        const nextNews =
          cupSettlement.news.length > 0
            ? [...cupSettlement.news, ...prev.news].slice(0, 40)
            : prev.news;

        finishedToastTitle = `${activeCupFixture.competitionName ?? 'Competição'} concluída!`;
        finishedToastMessage = `${activeCupFixture.stageLabel ?? 'Fase'} registrada. Próxima partida do calendário pronta!`;

        return {
          ...prev,
          clubs: cupSettlement.clubs,
          activeCups: cupSettlement.activeCups,
          liveCupFixtures: [],
          activeMatchFixtureId: null,
          liveMatchStartedAtMs: null,
          notifications: nextNotifications,
          news: nextNews,
          fixtures: prev.fixtures.map((f) =>
            f.rodada === roundNum && f.status !== 'encerrado'
              ? { ...f, scheduledAt: Math.max(f.scheduledAt, prev.clockNowMs + 30_000) }
              : f
          ),
          stateRevision: (prev.stateRevision ?? 1) + 1,
        };
      }

      const activeFixture = prev.fixtures.find((f) => f.id === prev.activeMatchFixtureId);
      if (!activeFixture) return prev;
      const roundNum = activeFixture.rodada;
      const results = new Map<string, MatchResult>();
      for (const f of prev.fixtures.filter((fx) => fx.rodada === roundNum)) {
        if (f.result) results.set(f.id, f.result);
      }
      let progressed = applyRoundResultsToCareer(
        { ...prev, liveCupFixtures: [], activeMatchFixtureId: null, liveMatchStartedAtMs: null },
        roundNum,
        results
      );
      if (isTransferWindowOpenForBots(progressed)) {
        const beforeBots = progressed;
        progressed = runIntelligentBotTransferStep(progressed, {
          maxOpenAuctions: 2,
          maxBids: 1,
          maxConcurrentBotAuctions: 12,
          seedOffset: roundNum,
        });
        broadcastAuctionDiff(beforeBots, progressed, progressed.clockNowMs);
      }
      const freshBonus = progressed.notifications.find(
        (n) =>
          n.id.startsWith(`notif_season_bonus_${prev.temporadaAtual}_`) &&
          !prev.notifications.some((old) => old.id === n.id)
      );
      if (freshBonus) {
        bonusNotif = { titulo: freshBonus.titulo, mensagem: freshBonus.mensagem };
      }
      return {
        ...progressed,
        stateRevision: (prev.stateRevision ?? 1) + 1,
      };
    });
    audioService.playWhistle(true);
    pushToast({ titulo: finishedToastTitle, mensagem: finishedToastMessage, tipo: 'sucesso' });
    setTimeout(() => {
      if (bonusNotif) {
        pushToast({ titulo: bonusNotif.titulo, mensagem: bonusNotif.mensagem, tipo: 'sucesso' });
        audioService.playGoalCelebration();
      }
    }, 350);
  }, [pushToast]);

  const selectObservedFixture = useCallback((fixtureId: string) => {
    setState((prev) => ({ ...prev, activeMatchFixtureId: fixtureId }));
  }, []);

  const startNextSeason = useCallback(() => {
    if (isOnlineMode()) {
      const current = latestStateRef.current;
      void triggerSeasonRolloverOnline(current.config.id, current.temporadaAtual)
        .then(() => {
          audioService.playGoalCelebration();
          pushToast({
            titulo: 'Nova temporada iniciada!',
            mensagem: 'Checkpoint da nova temporada gerado no servidor.',
            tipo: 'sucesso',
          });
          void syncClientRef.current?.catchUp();
        })
        .catch((err) => {
          pushToast({
            titulo: 'Virada de temporada pendente',
            mensagem: err instanceof Error ? err.message : 'Somente após a 38ª rodada pelo administrador.',
            tipo: 'alerta',
          });
        });
      return;
    }
    setState((prev) => {
      const next = advanceToNextSeason(prev);
      const withBots = runIntelligentBotTransferStep(next, {
        maxOpenAuctions: 3,
        maxBids: 1,
        maxConcurrentBotAuctions: 12,
        seedOffset: next.temporadaAtual,
      });
      broadcastAuctionDiff(next, withBots, next.clockNowMs);
      return {
        ...withBots,
        stateRevision: (prev.stateRevision ?? 1) + 1,
      };
    });
    pushToast({ titulo: 'Nova temporada iniciada!', mensagem: 'Evolução de elenco, base promovida e acesso/rebaixamento aplicados.', tipo: 'sucesso' });
    audioService.playGoalCelebration();
  }, [pushToast]);

  // Admin Controls (Clock manipulation & manual simulation locked while game is active)
  const toggleClockPause = useCallback(() => {
    if (state.phase === 'active') {
      pushToast({
        titulo: 'Relógio oficial em tempo real',
        mensagem: 'Quando o jogo está ativo, o relógio não pode ser pausado manualmente.',
        tipo: 'alerta',
      });
      return;
    }
    setState((prev) => ({ ...prev, clockPaused: !prev.clockPaused }));
  }, [state.phase, pushToast]);

  const setClockSpeed = useCallback(
    (_multiplier: number) => {
      if (state.phase === 'active') {
        pushToast({
          titulo: 'Velocidade bloqueada',
          mensagem: 'Quando o jogo está ativo, ninguém pode acelerar o tempo manualmente.',
          tipo: 'alerta',
        });
        return;
      }
    },
    [state.phase, pushToast]
  );

  const advanceClockByMs = useCallback(
    (deltaMs: number) => {
      if (!Number.isFinite(deltaMs) || deltaMs <= 0) return;
      const current = latestStateRef.current;
      const hoursLabel =
        deltaMs >= 3600_000
          ? `+${Number((deltaMs / 3600_000).toFixed(1))}h`
          : `+${Math.round(deltaMs / 60_000)} min`;
      const expectedNextClock = current.clockNowMs + deltaMs;
      const nextRoundFixture =
        current.phase === 'active' && !current.activeMatchFixtureId && current.rodadaAtual < 38
          ? current.fixtures.find((f) => f.rodada === current.rodadaAtual + 1)
          : undefined;
      const willTriggerLive = Boolean(nextRoundFixture && expectedNextClock >= nextRoundFixture.scheduledAt);

      setState((prev) => {
        const nextClock = prev.clockNowMs + deltaMs;
        const baseClockState: CareerState = {
          ...prev,
          clockNowMs: nextClock,
          stateRevision: (prev.stateRevision ?? 1) + 1,
          adminLogs: [
            {
              id: `log_adv_${Date.now()}`,
              timestamp: nextClock,
              ator: prev.currentUserName,
              acao: 'Avanço de horas (teste)',
              detalhe: `Relógio avançado em ${hoursLabel} para testes.`,
            },
            ...prev.adminLogs,
          ].slice(0, 60),
        };
        let nextState = resolveExpiredAuctions(baseClockState, nextClock);
        broadcastAuctionDiff(baseClockState, nextState, nextClock);
        nextState = advanceNaturalIncomingOffers(nextState, nextClock);
        return maybeAutoTriggerScheduledRound(nextState, nextClock);
      });

      if (willTriggerLive) {
        setActiveTab('match');
        setShowAdminModal(false);
        pushToast({
          titulo: `Relógio avançado (${hoursLabel})`,
          mensagem: 'Horário de jogo atingido! Partida ao vivo iniciada no campo 2D.',
          tipo: 'sucesso',
        });
      } else {
        pushToast({
          titulo: `Relógio avançado (${hoursLabel})`,
          mensagem: `Novo horário oficial: ${formatDateTimeBRT(expectedNextClock)}`,
          tipo: 'info',
        });
      }
    },
    [resolveExpiredAuctions, maybeAutoTriggerScheduledRound, setActiveTab, pushToast]
  );

  const toggleObserverMode = useCallback(() => {
    setState((prev) => ({ ...prev, observerMode: !prev.observerMode }));
  }, []);

  const resetCurrentRound = useCallback(() => {
    setState((prev) => {
      const targetRound = Math.max(1, prev.rodadaAtual);
      const resetNow = Date.now();
      return {
        ...prev,
        rodadaAtual: Math.max(0, targetRound - 1),
        activeMatchFixtureId: null,
        liveMatchStartedAtMs: null,
        lastResetAt: resetNow,
        stateRevision: (prev.stateRevision ?? 1) + 1,
        fixtures: prev.fixtures.map((f) =>
          f.rodada >= targetRound ? { ...f, status: 'agendado', result: undefined } : f
        ),
        adminLogs: [
          {
            id: `log_rst_${resetNow}`,
            timestamp: resetNow,
            ator: prev.currentUserName,
            acao: 'Rodada reiniciada',
            detalhe: `Rodada ${targetRound} reaberta pelo administrador.`,
          },
          ...prev.adminLogs,
        ].slice(0, 60),
      };
    });
    pushToast({ titulo: 'Rodada reiniciada', mensagem: 'Resultados revertidos para reagendamento.', tipo: 'alerta' });
  }, [pushToast]);

  const adminUpdatePlayer = useCallback((playerId: string, updates: Partial<Player>, recalc = true) => {
    setState((prev) => {
      const patchPlayer = (p: Player): Player => {
        if (p.id !== playerId) return p;
        const merged = { ...p, ...updates };
        if (recalc) {
          const ovr = updates.overall ?? recalculatePlayerOverall(merged.posicao, merged.atributos);
          const { valorMercado, salarioMensal, faseAtual } = recalculatePlayerValue(
            ovr,
            merged.idade,
            merged.potencial,
            merged.posicao,
            merged.nome,
            merged.ligaOrigem
          );
          return {
            ...merged,
            overall: ovr,
            valorMercado: updates.valorMercado ?? valorMercado,
            salarioMensal: updates.salarioMensal ?? salarioMensal,
            faseAtual,
          };
        }
        return merged;
      };
      return {
        ...prev,
        players: prev.players.map(patchPlayer),
        marketPool: prev.marketPool.map(patchPlayer),
      };
    });
  }, []);

  const adminUpdateClub = useCallback((clubId: string, updates: Partial<Club>) => {
    setState((prev) => ({
      ...prev,
      clubs: prev.clubs.map((c) => (c.id === clubId ? { ...c, ...updates } : c)),
    }));
  }, []);

  const adminRecalculateAll = useCallback(() => {
    setState((prev) => {
      const recalc = (p: Player): Player => {
        const ovr = recalculatePlayerOverall(p.posicao, p.atributos);
        const { valorMercado, salarioMensal, faseAtual } = recalculatePlayerValue(
          ovr,
          p.idade,
          p.potencial,
          p.posicao,
          p.nome,
          p.ligaOrigem
        );
        return { ...p, overall: ovr, valorMercado, salarioMensal, faseAtual };
      };
      return {
        ...prev,
        players: prev.players.map(recalc),
        marketPool: prev.marketPool.map(recalc),
        adminLogs: [
          {
            id: `log_recalc_${Date.now()}`,
            timestamp: Date.now(),
            ator: prev.currentUserName,
            acao: 'Recálculo global',
            detalhe: 'Overall e valor de mercado recalculados para toda a base.',
          },
          ...prev.adminLogs,
        ].slice(0, 60),
      };
    });
    pushToast({ titulo: 'Base recalculada', mensagem: 'Overall e valores de mercado atualizados.', tipo: 'sucesso' });
  }, [pushToast]);

  const adminImportJson = useCallback((jsonText: string): { ok: boolean; message: string } => {
    try {
      const imported = dataRepository.importJSON(jsonText);
      setState(imported);
      return { ok: true, message: `Carreira "${imported.config.nome}" importada com sucesso!` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Erro ao importar JSON.' };
    }
  }, []);

  const adminExportJson = useCallback(() => dataRepository.exportJSON(state), [state]);

  const markAllNotificationsRead = useCallback(() => {
    setState((prev) => {
      const myClubId = prev.clubs.find((c) => c.ownerId === prev.currentUserId)?.id;
      return {
        ...prev,
        notifications: prev.notifications.map((n) =>
          !n.clubId || n.clubId === myClubId ? { ...n, lida: true } : n
        ),
      };
    });
  }, []);

  const clearNewlySignedPlayer = useCallback(() => {
    setNewlySignedPlayer(null);
  }, []);

  const contextValue = useMemo<CareerContextValue>(
    () => ({
      state,
      userClub,
      standings,
      activeTab,
      tabDirection,
      setActiveTab,
      theme,
      toggleTheme,
      toasts,
      pushToast,
      dismissToast,
      newlySignedPlayer,
      clearNewlySignedPlayer,
      showAdminModal,
      setShowAdminModal,
      showSettingsModal,
      setShowSettingsModal,
      showNotificationsDrawer,
      setShowNotificationsDrawer,
      showTutorialModal,
      setShowTutorialModal,
      hasSavedCareer,
      savedCareers,
      livePlayback: livePlaybackStore.getSnapshot(),
      setLivePlaybackSpeed,
      skipLiveMatchToEnd,
      resumeLiveSecondHalfNow,
      markLiveEventHandled,
      goToWizard,
      goToEntry,
      exitCareerToMenu,
      createCareerFromWizard,
      joinCareerByCode,
      quickStartDemo,
      resumeSavedCareer,
      loadSavedCareerById,
      deleteSavedCareer,
      refreshSavedCareers,
      claimClub,
      sendChatMessage,
      startCareerFromLobby,
      enterActiveCareerFromLobby,
      updateClubTactics,
      autoLineupClub,
      syncClubTactics,
      confirmClubTactics,
      upgradeInfrastructure,
      renewPlayerContract,
      toggleWatchlist,
      placeTransferBid,
      simulateBotBidOnAuction,
      closeDueAuctionIfNeeded,
      acceptIncomingOffer,
      rejectIncomingOffer,
      counterIncomingOffer,
      startNextRoundLive,
      simulateRoundInstantly,
      submitLiveMatchCommand,
      finishActiveLiveMatch,
      selectObservedFixture,
      startNextSeason,
      toggleClockPause,
      setClockSpeed,
      advanceClockByMs,
      toggleObserverMode,
      resetCurrentRound,
      adminUpdatePlayer,
      adminUpdateClub,
      adminRecalculateAll,
      adminImportJson,
      adminExportJson,
      markAllNotificationsRead,
    }),
    [
      state,
      userClub,
      standings,
      activeTab,
      tabDirection,
      setActiveTab,
      theme,
      toggleTheme,
      toasts,
      pushToast,
      dismissToast,
      newlySignedPlayer,
      clearNewlySignedPlayer,
      showAdminModal,
      showSettingsModal,
      showNotificationsDrawer,
      showTutorialModal,
      hasSavedCareer,
      savedCareers,
      setLivePlaybackSpeed,
      skipLiveMatchToEnd,
      resumeLiveSecondHalfNow,
      markLiveEventHandled,
      goToWizard,
      goToEntry,
      exitCareerToMenu,
      createCareerFromWizard,
      joinCareerByCode,
      quickStartDemo,
      resumeSavedCareer,
      loadSavedCareerById,
      deleteSavedCareer,
      refreshSavedCareers,
      claimClub,
      sendChatMessage,
      startCareerFromLobby,
      enterActiveCareerFromLobby,
      updateClubTactics,
      autoLineupClub,
      syncClubTactics,
      confirmClubTactics,
      upgradeInfrastructure,
      renewPlayerContract,
      toggleWatchlist,
      placeTransferBid,
      simulateBotBidOnAuction,
      closeDueAuctionIfNeeded,
      acceptIncomingOffer,
      rejectIncomingOffer,
      counterIncomingOffer,
      startNextRoundLive,
      simulateRoundInstantly,
      submitLiveMatchCommand,
      finishActiveLiveMatch,
      selectObservedFixture,
      startNextSeason,
      toggleClockPause,
      setClockSpeed,
      advanceClockByMs,
      toggleObserverMode,
      resetCurrentRound,
      adminUpdatePlayer,
      adminUpdateClub,
      adminRecalculateAll,
      adminImportJson,
      adminExportJson,
      markAllNotificationsRead,
    ]
  );

  return (
    <CareerSelectorContext.Provider value={selectorStore}>
      <CareerContext.Provider value={contextValue}>
        {children}
      </CareerContext.Provider>
    </CareerSelectorContext.Provider>
  );
};

export function useCareer() {
  const ctx = useContext(CareerContext);
  if (!ctx) throw new Error('useCareer must be used inside CareerProvider');
  return ctx;
}

export function useCareerSelector<T>(selector: (state: CareerState) => T): T {
  const store = useContext(CareerSelectorContext);
  if (!store) throw new Error('useCareerSelector must be used inside CareerProvider');
  const getSlice = useCallback(() => selector(store.getSnapshot()), [store, selector]);
  return useSyncExternalStore(store.subscribe, getSlice, getSlice);
}
