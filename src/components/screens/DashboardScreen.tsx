import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Play } from 'lucide-react';
import { Icon3D } from '../ui/Icon3D';
import { useCareer } from '../../store/CareerContext';
import { useEffectiveClockNow } from '../../online/useServerClock';
import { formatScheduledTimeBRT, formatTimeBRT } from '../../engine/schedule';
import { computeAwayTvQuota, computeMatchGateRevenue } from '../../engine/matchEconomy';
import { getBoardTrustTier, resolveLiveClubObjectives } from '../../engine/boardExpectations';
import { computeClubEffectiveOverall, getOrBuildSeasonCups } from '../../engine/continentalCups';
import {
  buildFullSeasonCalendar,
  CalendarMatchSide,
  getClubUpcomingMatchesByCompetition,
} from '../../engine/seasonCalendar';
import { ClubCrest } from '../ui/ClubCrest';
import { NationFlag } from '../ui/NationFlag';
import { getNotificationCategoryLabel, NotificationItemIcon } from '../ui/ToastCenter';
import {
  buildComprehensiveClubNewsFeed,
  buildLeagueNewsFeed,
  getLiveClubNotifications,
  MAX_VISIBLE_NOTIFICATIONS,
} from '../../engine/notifications';
import { OpponentAnalysisModal } from '../dashboard/OpponentAnalysisModal';
import {
  CompetitionHeroBackdrop,
  HERO_COMPETITION_STYLES,
} from '../dashboard/CompetitionHeroBackdrop';
import { AnimatedNumber } from '../../motion/components';
import { formatBRL } from '../../design/tokens';
import { VARIANTS } from '../../motion/tokens';
import { CompetitionId, ContinentalTournamentState, TournamentParticipant } from '../../types/domain';

function formatCountdown(ms: number): string {
  if (ms <= 0) return 'Pronto agora';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

export const DashboardScreen: React.FC = () => {
  const {
    state,
    userClub,
    standings,
    setActiveTab,
    setShowNotificationsDrawer,
    syncClubTactics,
  } = useCareer();

  const [feedTab, setFeedTab] = useState<'noticias' | 'alertas'>('noticias');
  const [newsFilter, setNewsFilter] = useState<'todas' | 'contratacoes'>('todas');
  const [showOpponentModal, setShowOpponentModal] = useState(false);

  const effectiveClockNowMs = useEffectiveClockNow(state.clockNowMs);
  const nextRoundNumber = Math.min(38, state.rodadaAtual + 1);
  const focusClubId = userClub?.id ?? state.clubs[0]?.id ?? null;

  const effectiveCups = useMemo(
    () =>
      getOrBuildSeasonCups({
        temporadaAtual: state.temporadaAtual,
        rodadaAtual: state.rodadaAtual,
        clubs: state.clubs,
        players: state.players,
        activeCups: state.activeCups,
        prevSeasonStandings: standings,
      }),
    [state.temporadaAtual, state.rodadaAtual, state.clubs, state.players, state.activeCups, standings]
  );

  const seasonCalendar = useMemo(
    () =>
      buildFullSeasonCalendar({
        temporadaAtual: state.temporadaAtual,
        rodadaAtual: state.rodadaAtual,
        clockNowMs: effectiveClockNowMs,
        config: state.config,
        clubs: state.clubs,
        fixtures: state.fixtures,
        userClubId: focusClubId,
        activeCups: effectiveCups,
      }),
    [
      state.temporadaAtual,
      state.rodadaAtual,
      effectiveClockNowMs,
      state.config,
      state.clubs,
      state.fixtures,
      focusClubId,
      effectiveCups,
    ]
  );

  const upcomingMatches = useMemo(
    () => getClubUpcomingMatchesByCompetition(seasonCalendar, state.rodadaAtual),
    [seasonCalendar, state.rodadaAtual]
  );

  const activeHeroEvent = upcomingMatches[0] ?? null;
  const sameRoundSecondaryEvent = useMemo(() => {
    if (!activeHeroEvent) return null;
    return (
      upcomingMatches.find(
        (m) =>
          m.competitionId !== activeHeroEvent.competitionId &&
          m.roundNumber === activeHeroEvent.roundNumber
      ) ?? null
    );
  }, [upcomingMatches, activeHeroEvent]);

  const activeCompId: CompetitionId = activeHeroEvent?.competitionId ?? 'brasileirao';
  const heroStyle = HERO_COMPETITION_STYLES[activeCompId];

  const nextBrasileiraoFixture = useMemo(() => {
    const roundList = state.fixtures.filter((f) => f.rodada === nextRoundNumber);
    if (!userClub) return roundList[0];
    return (
      roundList.find((f) => f.homeClubId === userClub.id || f.awayClubId === userClub.id) ??
      roundList[0]
    );
  }, [state.fixtures, nextRoundNumber, userClub]);

  const activeTourney: ContinentalTournamentState | null = useMemo(() => {
    if (activeCompId === 'libertadores') return effectiveCups.libertadores;
    if (activeCompId === 'sul_americana') return effectiveCups.sulAmericana;
    if (activeCompId === 'copa_do_brasil') return effectiveCups.copaDoBrasil;
    return null;
  }, [activeCompId, effectiveCups]);

  const participantById = useMemo(() => {
    const map = new Map<string, TournamentParticipant>();
    for (const p of effectiveCups.libertadores.participants) map.set(p.id, p);
    for (const p of effectiveCups.sulAmericana.participants) map.set(p.id, p);
    for (const p of effectiveCups.copaDoBrasil.participants) map.set(p.id, p);
    return map;
  }, [effectiveCups]);

  const getClubAvgOvr = (clubId?: string) => {
    if (!clubId) return 75;
    const serieAClub = state.clubs.find((c) => c.id === clubId);
    if (serieAClub) {
      return computeClubEffectiveOverall(serieAClub, state.players);
    }
    const sq = state.players
      .filter((p) => p.clubeId === clubId)
      .sort((a, b) => b.overall - a.overall)
      .slice(0, 11);
    if (sq.length > 0) {
      return Math.round(sq.reduce((s, p) => s + p.overall, 0) / sq.length);
    }
    return participantById.get(clubId)?.overall ?? 74;
  };

  const getSideSubtitle = (side?: CalendarMatchSide): string => {
    if (!side) return '';
    const ovr = getClubAvgOvr(side.clubId);
    if (activeCompId === 'brasileirao') {
      const idx = standings.findIndex((s) => s.clubId === side.clubId);
      return idx >= 0 ? `OVR ${ovr} · #${idx + 1}º` : `OVR ${ovr}`;
    }
    // Check group standing in Libertadores / Sul-Americana
    if (activeTourney?.groups) {
      for (const g of activeTourney.groups) {
        const gIdx = g.standings.findIndex((r) => r.clubId === side.clubId);
        if (gIdx >= 0) {
          return `OVR ${ovr} · #${gIdx + 1}º ${g.nome.replace('Grupo ', 'G')}`;
        }
      }
    }
    const serieAIdx = standings.findIndex((s) => s.clubId === side.clubId);
    if (serieAIdx >= 0) {
      return `OVR ${ovr} · #${serieAIdx + 1}º BRA`;
    }
    return side.pais ? `OVR ${ovr} · ${side.pais}` : `OVR ${ovr}`;
  };

  const visibleNotifications = useMemo(
    () =>
      getLiveClubNotifications({
        notifications: state.notifications,
        club: userClub,
        players: state.players,
        clubs: state.clubs,
        fixtures: state.fixtures,
        config: state.config,
        temporadaAtual: state.temporadaAtual,
        rodadaAtual: state.rodadaAtual,
        clockNowMs: effectiveClockNowMs,
        activeCups: state.activeCups,
        limit: MAX_VISIBLE_NOTIFICATIONS,
      }),
    [
      state.notifications,
      userClub,
      state.players,
      state.clubs,
      state.fixtures,
      state.config,
      state.temporadaAtual,
      state.rodadaAtual,
      effectiveClockNowMs,
      state.activeCups,
    ]
  );

  const clubNewsFeed = useMemo(
    () =>
      buildComprehensiveClubNewsFeed({
        news: state.news,
        clubs: state.clubs,
        players: state.players,
        fixtures: state.fixtures,
        standings,
        rodadaAtual: state.rodadaAtual,
        temporadaAtual: state.temporadaAtual,
        clockNowMs: effectiveClockNowMs,
        activeCups: effectiveCups,
        userClub,
        limit: 22,
      }),
    [
      state.news,
      state.clubs,
      state.players,
      state.fixtures,
      standings,
      state.rodadaAtual,
      state.temporadaAtual,
      effectiveClockNowMs,
      effectiveCups,
      userClub,
    ]
  );

  const transferNewsFeed = useMemo(
    () =>
      buildLeagueNewsFeed(state.news, state.transfers, userClub, 24, state.clubs).filter(
        (n) => n.categoria === 'Mercado'
      ),
    [state.news, state.transfers, userClub, state.clubs]
  );

  const homeSide = activeHeroEvent?.home;
  const awaySide = activeHeroEvent?.away;
  const homeSerieAClub = state.clubs.find((c) => c.id === homeSide?.clubId);
  const awaySerieAClub = state.clubs.find((c) => c.id === awaySide?.clubId);

  const heroVenueTitle = useMemo(() => {
    if (!activeHeroEvent) return `Brasileirão ${state.temporadaAtual}`;
    if (activeHeroEvent.stageLabel.includes('Final Única')) {
      return 'Final Única Continental';
    }
    if (homeSerieAClub?.estadio) return homeSerieAClub.estadio;
    if (homeSide?.pais && homeSide.pais !== 'Brasil') {
      return `${homeSide.nomeCurto} · ${homeSide.pais}`;
    }
    return homeSide?.nomeCurto ? `Casa: ${homeSide.nomeCurto}` : activeHeroEvent.competitionName;
  }, [activeHeroEvent, homeSerieAClub, homeSide, state.temporadaAtual]);

  const userSquad = useMemo(
    () => (userClub ? state.players.filter((p) => p.clubeId === userClub.id) : []),
    [state.players, userClub]
  );

  const wageBill = useMemo(
    () => userSquad.reduce((sum, p) => sum + p.salarioMensal, 0),
    [userSquad]
  );

  const monthlyNetProjection = useMemo(() => {
    if (!userClub) return 0;
    const myRank = Math.max(1, standings.findIndex((s) => s.clubId === userClub.id) + 1);
    const sampleOpponent = state.clubs.find((c) => c.id !== userClub.id) ?? userClub;
    const perHomeMatchGate = computeMatchGateRevenue({
      homeClub: userClub,
      awayClub: sampleOpponent,
      homeRank: myRank,
      awayRank: 10,
      roundNumber: Math.max(1, state.rodadaAtual + 1),
      multiplicadorBilheteria: state.config.multiplicadorBilheteria,
    }).bilheteriaEstimada;
    const perAwayMatchTv = computeAwayTvQuota({
      homeClub: sampleOpponent,
      awayClub: userClub,
      homeRank: 10,
      awayRank: myRank,
      roundNumber: Math.max(1, state.rodadaAtual + 1),
      multiplicadorTv: state.config.multiplicadorTv,
    });
    const rev =
      userClub.receitaPatrocinioMensal * state.config.multiplicadorPatrocinio +
      perHomeMatchGate * 3 +
      perAwayMatchTv * 3;
    return Math.round(rev - wageBill);
  }, [userClub, state.clubs, state.rodadaAtual, state.config, standings, wageBill]);

  const activeAuctions = state.auctions.filter((a) => a.status === 'ativo');
  const myAuctions = userClub
    ? activeAuctions.filter((a) => a.participantesClubIds.includes(userClub.id))
    : [];
  const pendingOffers = userClub
    ? (state.incomingOffers ?? []).filter(
        (o) => o.status === 'pendente' && o.playerSnapshot.clubeId === userClub.id
      )
    : [];

  const windowRemainingMs = Math.max(0, state.janelaAbertaAte - effectiveClockNowMs);
  const activeKickoffAt =
    activeHeroEvent?.scheduledAtMs ?? nextBrasileiraoFixture?.scheduledAt ?? effectiveClockNowMs;
  const kickoffRemainingMs = Math.max(0, activeKickoffAt - effectiveClockNowMs);

  const myStandingIdx = userClub ? standings.findIndex((s) => s.clubId === userClub.id) : -1;

  // Opponent for the currently selected hero match (if it is a Série A club, OpponentAnalysisModal is available)
  const activeOpponentClubId =
    userClub && homeSide && awaySide
      ? homeSide.clubId === userClub.id
        ? awaySide.clubId
        : homeSide.clubId
      : awaySide?.clubId;
  const oppClub = state.clubs.find((c) => c.id === activeOpponentClubId);
  const oppRank = oppClub ? standings.findIndex((s) => s.clubId === oppClub.id) + 1 : 0;
  const oppSquad = useMemo(
    () => (oppClub ? state.players.filter((p) => p.clubeId === oppClub.id) : []),
    [state.players, oppClub]
  );
  const isOpponentHome = Boolean(homeSide && oppClub && homeSide.clubId === oppClub.id);

  const roundsUntilActiveMatch = activeHeroEvent
    ? Math.max(0, activeHeroEvent.roundNumber - nextRoundNumber)
    : 0;

  const prevSeasonRank = useMemo(() => {
    if (!userClub || state.seasonHistory.length === 0) return undefined;
    const idx = state.seasonHistory[0].tabelaFinal.findIndex((r) => r.clubId === userClub.id);
    return idx >= 0 ? idx + 1 : undefined;
  }, [state.seasonHistory, userClub]);

  const liveBoardObjectives = useMemo(() => {
    if (!userClub) return [];
    return resolveLiveClubObjectives({
      club: userClub,
      standings,
      roundNumber: state.rodadaAtual,
      temporadaAtual: state.temporadaAtual,
      allClubs: state.clubs,
      allPlayers: state.players,
      activeCups: effectiveCups,
      prevFinalRank: prevSeasonRank,
    });
  }, [
    userClub,
    standings,
    state.rodadaAtual,
    state.temporadaAtual,
    state.clubs,
    state.players,
    effectiveCups,
    prevSeasonRank,
  ]);

  return (
    <motion.div
      variants={VARIANTS.staggerContainer}
      initial="hidden"
      animate="visible"
      className="space-y-5 sm:space-y-6 w-full min-w-0 max-w-full"
    >
      {/* FOCAL ANCHOR: Multi-Competition Matchday Hero with Official Competition Theme & Custom Animation */}
      <motion.section
        variants={VARIANTS.staggerItem}
        data-testid="dashboard-hero-card"
        data-competition={activeCompId}
        className={`relative rounded-3xl overflow-hidden text-white shadow-xl border w-full min-w-0 max-w-full ${heroStyle.borderColor}`}
      >
        <CompetitionHeroBackdrop competitionId={activeCompId} />

        <div className="relative z-10 p-4 sm:p-6 space-y-4 sm:space-y-5 min-w-0">
          {/* Top Competition Context & Live Countdown */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 sm:pb-4 border-b border-white/15 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-1.5 rounded-xl bg-white shadow-md shrink-0 ring-1 ring-black/15">
                <img
                  src={activeHeroEvent?.logoUrl ?? '/assets/brasileirao-2026-logo.png'}
                  alt={`Logo oficial ${activeHeroEvent?.competitionName ?? 'Brasileirão'}`}
                  className="w-10 h-11 sm:w-11 sm:h-12 object-contain block"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className={`text-[11px] sm:text-xs font-semibold leading-snug ${heroStyle.kickerColorClass}`}>
                  {activeCompId === 'brasileirao' && state.rodadaAtual === 0 && windowRemainingMs > 0
                    ? `Janela Inicial · Faltam ${formatCountdown(windowRemainingMs)}`
                    : activeHeroEvent
                      ? `${activeHeroEvent.stageLabel} · ${activeHeroEvent.competitionShortName} ${state.temporadaAtual}`
                      : `Rodada ${nextRoundNumber} de 38 · Brasileirão ${state.temporadaAtual}`}
                </p>
                <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight mt-0.5 truncate">
                  {heroVenueTitle}
                </h1>
                {sameRoundSecondaryEvent?.home && sameRoundSecondaryEvent?.away && (
                  <p className="text-[11px] text-white/75 mt-1 truncate">
                    Também na R{sameRoundSecondaryEvent.roundNumber}:{' '}
                    <span className="font-semibold text-white/95">
                      {sameRoundSecondaryEvent.competitionShortName}
                    </span>{' '}
                    ({sameRoundSecondaryEvent.home.nomeCurto} × {sameRoundSecondaryEvent.away.nomeCurto})
                  </p>
                )}
              </div>
            </div>
            <div className="text-left sm:text-right shrink-0">
              <span className="text-[11px] text-white/75 inline-flex items-center gap-1.5">
                <Icon3D name="clock" size={16} />
                {activeHeroEvent
                  ? `Horário Fixo · ${activeHeroEvent.shortDateBRT} às ${activeHeroEvent.fixedTimeBRT} (BRT)`
                  : nextBrasileiraoFixture
                    ? `Horário Fixo · ${formatScheduledTimeBRT(nextBrasileiraoFixture.scheduledAt).fullLabel}`
                    : 'Pontapé Inicial'}
              </span>
              <span
                className={`block font-tabular text-base sm:text-xl font-bold tracking-tight mt-0.5 ${heroStyle.countdownColorClass}`}
              >
                {roundsUntilActiveMatch > 0
                  ? `Em ${roundsUntilActiveMatch} ${roundsUntilActiveMatch === 1 ? 'rodada' : 'rodadas'} · R${activeHeroEvent?.roundNumber}`
                  : state.activeMatchFixtureId
                    ? 'Partida ao Vivo!'
                    : formatCountdown(kickoffRemainingMs)}
              </span>
            </div>
          </div>

          {/* Center Matchup Lockup + Primary CTA */}
          {homeSide && awaySide && (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-5 min-w-0">
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-6 flex-1 min-w-0">
                {/* Home */}
                <div className="flex flex-col items-center text-center min-w-0">
                  <div className={`p-1.5 sm:p-2 rounded-2xl border backdrop-blur-sm ${heroStyle.crestPlateClass}`}>
                    <ClubCrest
                      club={homeSerieAClub}
                      slug={homeSide.slug}
                      name={homeSide.nomeCurto}
                      cor1={homeSide.corPrimaria}
                      cor2={homeSide.corSecundaria}
                      size={48}
                      className="sm:w-[56px] sm:h-[56px]"
                    />
                  </div>
                  <div className="flex items-center justify-center gap-1.5 mt-2 w-full min-w-0">
                    <NationFlag
                      nationality={homeSide.pais ?? 'Brasil'}
                      fallbackFlag={homeSide.bandeira}
                      size="xs"
                    />
                    <p className="font-display text-base sm:text-2xl font-extrabold leading-tight truncate">
                      {homeSide.nomeCurto}
                    </p>
                  </div>
                  <p className="text-[11px] sm:text-xs text-white/75 font-tabular truncate max-w-full mt-0.5">
                    {getSideSubtitle(homeSide)}
                  </p>
                </div>

                {/* VS Divider */}
                <div className="flex flex-col items-center text-center px-1 shrink-0">
                  <span
                    className={`font-display text-2xl sm:text-4xl font-extrabold tracking-wider leading-none ${heroStyle.vsColorClass}`}
                  >
                    VS
                  </span>
                  <span className="text-[10px] sm:text-[11px] text-white/70 font-tabular whitespace-nowrap mt-1">
                    {activeCompId === 'brasileirao'
                      ? oppClub && oppClub.formaRecente.length > 0
                        ? `Rival: ${oppClub.formaRecente.join(' ')}`
                        : `Rival #${oppRank}º`
                      : `Rodada ${activeHeroEvent?.roundNumber}`}
                  </span>
                </div>

                {/* Away */}
                <div className="flex flex-col items-center text-center min-w-0">
                  <div className={`p-1.5 sm:p-2 rounded-2xl border backdrop-blur-sm ${heroStyle.crestPlateClass}`}>
                    <ClubCrest
                      club={awaySerieAClub}
                      slug={awaySide.slug}
                      name={awaySide.nomeCurto}
                      cor1={awaySide.corPrimaria}
                      cor2={awaySide.corSecundaria}
                      size={48}
                      className="sm:w-[56px] sm:h-[56px]"
                    />
                  </div>
                  <div className="flex items-center justify-center gap-1.5 mt-2 w-full min-w-0">
                    <NationFlag
                      nationality={awaySide.pais ?? 'Brasil'}
                      fallbackFlag={awaySide.bandeira}
                      size="xs"
                    />
                    <p className="font-display text-base sm:text-2xl font-extrabold leading-tight truncate">
                      {awaySide.nomeCurto}
                    </p>
                  </div>
                  <p className="text-[11px] sm:text-xs text-white/75 font-tabular truncate max-w-full mt-0.5">
                    {getSideSubtitle(awaySide)}
                  </p>
                </div>
              </div>

              {/* Action Stack (Strictly no manual time advance or match simulation when game is active) */}
              <div className="flex flex-col gap-2 w-full lg:w-64 shrink-0 pt-2 lg:pt-0 lg:pl-6 lg:border-l lg:border-white/15">
                {state.activeMatchFixtureId ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('match')}
                    className={`w-full min-h-[48px] px-4 sm:px-5 rounded-xl font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-md transition-transform active:scale-[0.98] ${heroStyle.primaryCtaClass}`}
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span className="truncate">Acompanhar Rodada Ao Vivo</span>
                  </button>
                ) : (
                  <div
                    data-testid="live-schedule-lock-badge"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/35 border border-white/20 text-left space-y-0.5"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-white">
                      <Icon3D name="clock" size={16} />
                      <span className="truncate">Horário Oficial Automático</span>
                    </div>
                    <p className="text-[11px] text-white/75 leading-snug">
                      Jogo ativo: sem avanço de tempo ou simulação manual.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {oppClub ? (
                    <button
                      type="button"
                      onClick={() => setShowOpponentModal(true)}
                      data-testid="open-opponent-analysis"
                      className="min-h-[42px] px-2.5 rounded-xl bg-black/30 hover:bg-black/45 border border-white/18 text-white/95 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Icon3D name="eye" size={16} />
                      <span className="truncate">Adversário</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveTab('championship')}
                      className="min-h-[42px] px-2.5 rounded-xl bg-black/30 hover:bg-black/45 border border-white/18 text-white/95 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Icon3D name="trophy" size={16} />
                      <span className="truncate">Ver {heroStyle.shortLabel}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('calendar')}
                    className="min-h-[42px] px-2.5 rounded-xl bg-white/10 hover:bg-white/18 border border-white/15 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Icon3D name="calendar" size={16} />
                    <span className="truncate">Calendário</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </motion.section>

      {/* EXECUTIVE PULSE STRIP: 3 Clean Architectural Tiles (100% Responsive & Zero Mobile Clipping) */}
      <motion.section
        variants={VARIANTS.staggerItem}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 w-full min-w-0"
      >
        {/* Financeiro */}
        <div
          data-testid="dashboard-finance-card"
          className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 flex flex-col justify-between min-w-0 max-w-full overflow-hidden transition-colors hover:border-[var(--club-accent)]/40"
        >
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2 text-xs min-w-0">
              <span className="font-semibold text-[var(--ink-secondary)] inline-flex items-center gap-1.5 min-w-0 truncate">
                <Icon3D name="trend_up" size={18} />
                <span className="truncate">Financeiro</span>
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('club')}
                className="text-[var(--club-accent)] font-semibold hover:underline inline-flex items-center gap-0.5 whitespace-nowrap shrink-0"
              >
                Meu Clube <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight mt-2.5 leading-none truncate">
              <AnimatedNumber
                value={userClub ? userClub.caixa - userClub.caixaReservado : 0}
                formatter={(n) => formatBRL(n, true)}
              />
            </p>
            <p className="text-xs text-[var(--ink-muted)] mt-1 font-tabular">
              {userClub && userClub.caixaReservado > 0
                ? `${formatBRL(userClub.caixaReservado, true)} reservados em leilões`
                : 'Caixa livre para transferências'}
            </p>
          </div>

          <div className="mt-4 pt-3.5 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-3 text-xs min-w-0">
            <div className="min-w-0">
              <span className="text-[var(--ink-muted)] block truncate">Folha Mensal</span>
              <span className="font-tabular font-bold text-[var(--ink-primary)] mt-0.5 block truncate">
                {formatBRL(wageBill, true)}
              </span>
            </div>
            <div className="text-right min-w-0">
              <span className="text-[var(--ink-muted)] block truncate">Saldo / Mês</span>
              <span
                className={`font-tabular font-bold mt-0.5 block truncate ${
                  monthlyNetProjection >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {monthlyNetProjection >= 0 ? '+' : ''}
                {formatBRL(monthlyNetProjection, true)}
              </span>
            </div>
          </div>
        </div>

        {/* Mercado & Ofertas */}
        <div
          data-testid="dashboard-market-card"
          className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 flex flex-col justify-between min-w-0 max-w-full overflow-hidden transition-colors hover:border-[var(--club-accent)]/40"
        >
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2 text-xs min-w-0">
              <span className="font-semibold text-[var(--ink-secondary)] inline-flex items-center gap-1.5 min-w-0 truncate">
                <Icon3D name="gavel" size={18} />
                <span className="truncate">Mercado &amp; Ofertas</span>
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('market')}
                className="text-[var(--club-accent)] font-semibold hover:underline inline-flex items-center gap-0.5 whitespace-nowrap shrink-0"
              >
                Abrir mercado <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight mt-2.5 leading-none font-tabular truncate">
              {pendingOffers.length > 0
                ? `${pendingOffers.length} ${pendingOffers.length === 1 ? 'Oferta' : 'Ofertas'}`
                : `${activeAuctions.length} ${activeAuctions.length === 1 ? 'Leilão' : 'Leilões'}`}
            </p>
            <p className="text-xs text-[var(--ink-secondary)] mt-1.5 leading-relaxed">
              {pendingOffers.length > 0
                ? `Clubes enviaram propostas pelo seu elenco · ${activeAuctions.length} leilão(ões) ativo(s).`
                : myAuctions.length > 0
                  ? `Você participa de ${myAuctions.length} disputa(s) em andamento.`
                  : 'Explore craques das 5 grandes ligas europeias e da América do Sul.'}
            </p>
          </div>

          <div className="mt-4 pt-3.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2 text-xs min-w-0">
            <span className="text-[var(--ink-muted)] font-tabular truncate">
              {activeAuctions.length === 1
                ? '1 leilão ativo'
                : `${activeAuctions.length} leilões ativos`}
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('market')}
              className="font-bold text-[var(--club-accent)] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Negociar <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Diretoria & Metas (100% sincronizado com a temporada e sem corte no mobile) */}
        {(() => {
          const trust = userClub?.confiancaDiretoria ?? 75;
          const delta = userClub?.ultimaVariacaoConfianca ?? 0;
          const tier = getBoardTrustTier(trust);
          const currentPos = myStandingIdx >= 0 ? myStandingIdx + 1 : null;
          const tierColorClass =
            tier.tone === 'emerald'
              ? 'text-emerald-700 dark:text-emerald-400'
              : tier.tone === 'sky'
                ? 'text-sky-700 dark:text-sky-400'
                : tier.tone === 'amber'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400';

          return (
            <div
              data-testid="board-goals-card"
              className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 flex flex-col justify-between sm:col-span-2 lg:col-span-1 min-w-0 max-w-full overflow-hidden transition-colors hover:border-[var(--club-accent)]/40"
            >
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                  <span className="font-semibold text-[var(--ink-secondary)] inline-flex items-center gap-1.5 min-w-0 truncate">
                    <Icon3D name="target" size={18} />
                    <span className="truncate">Diretoria &amp; Metas</span>
                  </span>
                  <span className="font-tabular text-[11px] text-[var(--ink-muted)] whitespace-nowrap shrink-0">
                    Temp. {state.temporadaAtual} ·{' '}
                    {state.rodadaAtual === 0 ? 'Pré-Temp.' : `R${state.rodadaAtual}/38`}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 min-w-0">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="font-display text-3xl font-extrabold font-tabular leading-none text-[var(--ink-primary)] shrink-0">
                      {trust}%
                    </span>
                    <span className={`text-xs font-bold truncate ${tierColorClass}`}>
                      {tier.label}
                    </span>
                  </div>
                  {state.rodadaAtual > 0 && delta !== 0 && (
                    <span
                      className={`font-tabular text-xs font-bold whitespace-nowrap shrink-0 ${
                        delta > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {delta > 0 ? `+${delta}%` : `${delta}%`} na rodada
                    </span>
                  )}
                </div>

                <div className="mt-2.5 h-2 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${trust}%`,
                      background: tier.barColor,
                    }}
                  />
                </div>

                <div className="mt-4 space-y-3 min-w-0">
                  {liveBoardObjectives.slice(0, 3).map((obj) => {
                    const chancePct = Math.max(0, Math.min(100, Math.round(obj.progresso)));
                    const isLeague = obj.metaPosicao !== undefined;
                    const isCup = obj.metaCompeticao !== undefined;
                    const isOnTarget = isLeague
                      ? state.rodadaAtual > 0 && currentPos !== null && currentPos <= obj.metaPosicao!
                      : obj.metaSaldo !== undefined
                        ? (userClub?.caixa ?? 0) >= obj.metaSaldo
                        : obj.concluido || chancePct >= 50;

                    const statusText = obj.concluido
                      ? 'Meta batida'
                      : chancePct === 0
                        ? isCup
                          ? 'Eliminado'
                          : 'Sem chance'
                        : state.rodadaAtual === 0
                          ? 'Projeção'
                          : isLeague && currentPos !== null
                            ? isOnTarget
                              ? `No alvo (#${currentPos}º)`
                              : `Abaixo (#${currentPos}º)`
                            : isCup
                              ? 'Em disputa'
                              : isOnTarget
                                ? 'No alvo'
                                : 'Atenção';

                    const chanceToneClass =
                      obj.concluido || chancePct >= 65
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : chancePct >= 40
                          ? 'text-sky-700 dark:text-sky-400'
                          : chancePct >= 20
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400';

                    const barColor =
                      obj.concluido || chancePct >= 65
                        ? '#10B981'
                        : chancePct >= 40
                          ? '#0284C7'
                          : chancePct >= 20
                            ? '#D97706'
                            : '#DC2626';

                    return (
                      <div key={obj.id} className="space-y-1 text-xs min-w-0">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                          <span className="font-semibold text-[var(--ink-primary)] min-w-0 break-words leading-snug">
                            {obj.titulo}
                          </span>
                          <span
                            className={`font-tabular text-[11px] font-bold shrink-0 whitespace-nowrap ${chanceToneClass}`}
                          >
                            {statusText} · Chance {chancePct}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${chancePct}%`,
                              background: barColor,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="mt-3 pt-2.5 border-t border-[var(--border-hairline)] text-[11px] text-[var(--ink-muted)] leading-snug">
                Chances reais calculadas pela tabela, força do elenco e competições da temporada.
              </p>
            </div>
          );
        })()}
      </motion.section>

      {/* LOWER 12-COL EDITORIAL SPLIT: Classificação + Central de Imprensa & Alertas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start w-full min-w-0">
        {/* Mini Standings Table (5 cols) */}
        <motion.section
          variants={VARIANTS.staggerItem}
          className="lg:col-span-5 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 min-w-0 max-w-full overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5 min-w-0">
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-extrabold leading-none">Classificação</h2>
              <p className="text-[11px] text-[var(--ink-muted)] mt-1">
                Série A {state.temporadaAtual} ·{' '}
                {myStandingIdx >= 0 ? `Você em #${myStandingIdx + 1}º` : 'Top 6'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('championship')}
              className="text-xs font-semibold text-[var(--club-accent)] hover:underline inline-flex items-center gap-0.5 whitespace-nowrap shrink-0"
            >
              Tabela completa <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto max-w-full">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[var(--ink-muted)] border-b border-[var(--border-hairline)]">
                  <th className="py-2 text-left font-semibold w-6">#</th>
                  <th className="py-2 text-left font-semibold">Clube</th>
                  <th className="py-2 text-right font-semibold w-7">J</th>
                  <th className="py-2 text-right font-semibold w-9">SG</th>
                  <th className="py-2 text-right font-semibold w-9">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {standings.slice(0, 6).map((row, idx) => {
                  const club = state.clubs.find((c) => c.id === row.clubId);
                  const isMine = userClub?.id === row.clubId;
                  return (
                    <tr
                      key={row.clubId}
                      className={isMine ? 'bg-[var(--surface-subtle)] font-bold' : ''}
                    >
                      <td className="py-2.5 font-tabular font-bold text-emerald-700 dark:text-emerald-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          {club && <ClubCrest club={club} size={22} />}
                          <span className="truncate max-w-[115px] sm:max-w-[155px]">
                            {row.clubName}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 text-right font-tabular text-[var(--ink-secondary)]">
                        {row.jogos}
                      </td>
                      <td className="py-2.5 text-right font-tabular text-[var(--ink-secondary)]">
                        {row.saldoGols > 0 ? `+${row.saldoGols}` : row.saldoGols}
                      </td>
                      <td className="py-2.5 text-right font-tabular font-extrabold">
                        {row.pontos}
                      </td>
                    </tr>
                  );
                })}
                {myStandingIdx >= 6 && (
                  <tr className="bg-[var(--surface-subtle)] font-bold">
                    <td className="py-2.5 font-tabular">{myStandingIdx + 1}</td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        {userClub && <ClubCrest club={userClub} size={22} />}
                        <span className="truncate max-w-[115px] sm:max-w-[155px]">
                          {standings[myStandingIdx].clubName}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 text-right font-tabular">
                      {standings[myStandingIdx].jogos}
                    </td>
                    <td className="py-2.5 text-right font-tabular">
                      {standings[myStandingIdx].saldoGols}
                    </td>
                    <td className="py-2.5 text-right font-tabular font-extrabold">
                      {standings[myStandingIdx].pontos}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </motion.section>

        {/* Unified Press & Alerts Hub (7 cols) */}
        <motion.section
          variants={VARIANTS.staggerItem}
          className="lg:col-span-7 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 min-w-0 max-w-full overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4 min-w-0">
            <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto p-1 rounded-xl bg-[var(--surface-subtle)]">
              <button
                type="button"
                onClick={() => setFeedTab('noticias')}
                className={`min-h-[38px] px-2.5 sm:px-3.5 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  feedTab === 'noticias'
                    ? 'bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-sm'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Icon3D name="news" size={16} active={feedTab === 'noticias'} />
                <span className="truncate">Notícias da Liga</span>
              </button>
              <button
                type="button"
                onClick={() => setFeedTab('alertas')}
                className={`min-h-[38px] px-2.5 sm:px-3.5 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  feedTab === 'alertas'
                    ? 'bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-sm'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Icon3D name="bell" size={16} active={feedTab === 'alertas'} />
                <span className="truncate">
                  Notificações ({visibleNotifications.length})
                </span>
              </button>
            </div>

            {feedTab === 'alertas' ? (
              <button
                type="button"
                onClick={() => setShowNotificationsDrawer(true)}
                className="text-xs font-semibold text-[var(--club-accent)] hover:underline whitespace-nowrap"
              >
                Abrir central
              </button>
            ) : (
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => setNewsFilter('todas')}
                  data-testid="league-news-clubs-filter"
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    newsFilter === 'todas'
                      ? 'bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-2xs'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  Notícias dos Clubes
                </button>
                <button
                  type="button"
                  onClick={() => setNewsFilter('contratacoes')}
                  data-testid="league-news-transfers-filter"
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    newsFilter === 'contratacoes'
                      ? 'bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-2xs'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  Contratações da Liga ({state.transfers.length})
                </button>
              </div>
            )}
          </div>

          {feedTab === 'noticias' ? (
            <div className="space-y-3" data-testid="league-news-list">
              {newsFilter === 'contratacoes' ? (
                <>
                  {/* Organized League Signings Board (ONLY shown when Contratações da Liga filter is active) */}
                  {state.transfers.length > 0 ? (
                    <div
                      data-testid="organized-league-transfers-board"
                      className="rounded-xl bg-[var(--surface-subtle)]/55 border border-[var(--border-hairline)] p-3 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-extrabold text-[var(--ink-primary)]">
                          Contratações da Liga · Bots &amp; Players ({state.transfers.length})
                        </span>
                        <span className="text-[11px] text-[var(--ink-muted)] font-tabular">
                          {state.rodadaAtual === 0 ? 'Janela de Pré-Temporada (24h)' : `Temporada ${state.temporadaAtual}`}
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--border-hairline)] max-h-[320px] overflow-y-auto pr-0.5">
                        {state.transfers.map((tr) => {
                          const destClub = state.clubs.find(
                            (c) =>
                              c.id === tr.destinoClubId ||
                              c.nomeCurto.toLowerCase() === tr.destinoNome.toLowerCase()
                          );
                          const isBotBuyer = !destClub || destClub.ownerId === null;
                          const signedPlayerObj = state.players.find((p) => p.id === tr.playerId);

                          return (
                            <div
                              key={tr.id}
                              data-testid="league-transfer-organized-row"
                              className="py-2 first:pt-0.5 last:pb-0.5 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                {destClub ? (
                                  <ClubCrest club={destClub} size={22} />
                                ) : (
                                  <ClubCrest
                                    slug={tr.destinoSlug}
                                    clubId={tr.destinoClubId}
                                    name={tr.destinoNome}
                                    size={22}
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <span
                                      className={`px-1.5 py-0.2 rounded text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${
                                        isBotBuyer
                                          ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      }`}
                                    >
                                      {isBotBuyer ? 'BOT' : 'PLAYER'}
                                    </span>
                                    <span className="font-bold text-[var(--ink-primary)] truncate">
                                      {tr.destinoNome}
                                    </span>
                                    <span className="text-[var(--ink-muted)]">contratou</span>
                                    {signedPlayerObj && (
                                      <NationFlag nationality={signedPlayerObj.nacionalidade} size="xs" />
                                    )}
                                    <span className="font-extrabold text-[var(--ink-primary)] truncate">
                                      {tr.playerName}
                                    </span>
                                    <span className="font-tabular text-[11px] text-[var(--ink-secondary)] shrink-0">
                                      ({tr.posicao} · OVR {tr.playerOverall})
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[var(--ink-muted)] truncate mt-0.5">
                                    Origem: {tr.origemNome} → <strong>{tr.destinoNome}</strong> ·{' '}
                                    {tr.rodada === 0 ? 'Pré-Temporada' : `R${tr.rodada}`}
                                  </p>
                                </div>
                              </div>
                              <div className="text-right font-tabular shrink-0">
                                <span className="font-extrabold text-emerald-700 dark:text-emerald-400 block">
                                  {formatBRL(tr.valor, true)}
                                </span>
                                <span className="text-[10px] text-[var(--ink-muted)] block">
                                  {formatBRL(tr.salarioMensal, true)}/mês
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {transferNewsFeed.length > 0 ? (
                    <div className="divide-y divide-[var(--border-hairline)] max-h-[260px] overflow-y-auto pr-1">
                      {transferNewsFeed.map((item) => {
                        const itemClub = item.clubId
                          ? state.clubs.find((c) => c.id === item.clubId)
                          : undefined;
                        return (
                          <article key={item.id} className="py-2.5 first:pt-0 last:pb-0 min-w-0">
                            <div className="flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                              {itemClub ? (
                                <ClubCrest club={itemClub} size={16} />
                              ) : item.clubId ? (
                                <ClubCrest clubId={item.clubId} size={16} />
                              ) : null}
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                Contratação · Mercado
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-tabular">
                                {item.rodada === 0 ? 'Pré-Temporada' : `Rodada ${item.rodada}`}
                              </span>
                            </div>
                            <h3 className="font-display text-base font-bold text-[var(--ink-primary)] mt-0.5 leading-snug break-words">
                              {item.titulo}
                            </h3>
                            <p className="text-xs text-[var(--ink-secondary)] mt-0.5 leading-relaxed break-words">
                              {item.resumo}
                            </p>
                          </article>
                        );
                      })}
                    </div>
                  ) : state.transfers.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                      Nenhuma contratação confirmada na liga até o momento.
                    </p>
                  ) : null}
                </>
              ) : (
                <div
                  data-testid="club-news-feed-items"
                  className="divide-y divide-[var(--border-hairline)] max-h-[460px] overflow-y-auto pr-1"
                >
                  {clubNewsFeed.map((item) => {
                    const itemClub = item.clubId
                      ? state.clubs.find((c) => c.id === item.clubId)
                      : undefined;
                    const badgeText = item.subcategoria ?? item.categoria;
                    const subLow = badgeText.toLowerCase();
                    const badgeClass =
                      subLow.includes('insatisfeita') ||
                      subLow.includes('z4') ||
                      subLow.includes('cobrança') ||
                      subLow.includes('alerta') ||
                      subLow.includes('ajustes')
                        ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25'
                        : subLow.includes('animada') ||
                            subLow.includes('título') ||
                            subLow.includes('momento') ||
                            subLow.includes('protagonistas')
                          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                          : subLow.includes('libertadores') ||
                              subLow.includes('g4') ||
                              subLow.includes('força em casa')
                            ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
                            : subLow.includes('sul-americana') ||
                                subLow.includes('copa do brasil') ||
                                subLow.includes('desempenho') ||
                                subLow.includes('elenco') ||
                                subLow.includes('giro')
                              ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25'
                              : 'bg-[var(--surface-subtle)] text-[var(--club-accent)] border-[var(--border-hairline)]';

                    return (
                      <article
                        key={item.id}
                        data-testid="club-news-article"
                        className="py-3 first:pt-0 last:pb-0 min-w-0"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                          {itemClub ? (
                            <ClubCrest club={itemClub} size={18} />
                          ) : item.clubId ? (
                            <ClubCrest clubId={item.clubId} size={18} />
                          ) : null}
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border ${badgeClass}`}
                          >
                            {badgeText}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-tabular">
                            {item.rodada === 0 ? 'Pré-Temporada' : `Rodada ${item.rodada}`}
                          </span>
                        </div>
                        <h3 className="font-display text-base sm:text-lg font-bold text-[var(--ink-primary)] mt-1 leading-snug break-words">
                          {item.titulo}
                        </h3>
                        <p className="text-xs text-[var(--ink-secondary)] mt-1 leading-relaxed break-words">
                          {item.resumo}
                        </p>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]" data-testid="dashboard-notifications-list">
              {visibleNotifications.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                  Nenhuma notificação recente para o seu clube.
                </p>
              ) : (
                visibleNotifications.map((n) => (
                  <div
                    key={n.id}
                    data-testid="dashboard-notification-item"
                    className="py-3 first:pt-0 last:pb-0 flex items-start gap-2.5 text-xs min-w-0"
                  >
                    <NotificationItemIcon notification={n} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                          {getNotificationCategoryLabel(n)}
                        </span>
                        <span className="font-tabular text-[11px] text-[var(--ink-muted)] shrink-0">
                          {formatTimeBRT(n.timestamp)} BRT
                        </span>
                      </div>
                      <p className="font-semibold text-[var(--ink-primary)] mt-0.5 break-words leading-snug">
                        {n.titulo}
                      </p>
                      <p className="text-[var(--ink-secondary)] mt-0.5 leading-relaxed break-words">
                        {n.mensagem}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </motion.section>
      </div>

      {oppClub && (
        <OpponentAnalysisModal
          open={showOpponentModal}
          onClose={() => setShowOpponentModal(false)}
          opponentClub={oppClub}
          opponentSquad={oppSquad}
          userClub={userClub}
          userSquad={userSquad}
          isOpponentHome={isOpponentHome}
          roundNumber={activeHeroEvent?.roundNumber ?? nextRoundNumber}
          nivelBots={state.config.nivelBots}
          onSyncClubTactics={syncClubTactics}
        />
      )}
    </motion.div>
  );
};
