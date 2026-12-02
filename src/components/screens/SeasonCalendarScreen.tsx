import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useCareer } from '../../store/CareerContext';
import {
  CalendarMatchSide,
  SeasonCalendarEvent,
  buildFullSeasonCalendar,
  buildMarketAuctionWindowSchedule,
} from '../../engine/seasonCalendar';
import { getOrBuildSeasonCups } from '../../engine/continentalCups';
import { ClubCrest } from '../ui/ClubCrest';
import { NationFlag } from '../ui/NationFlag';
import { Icon3D } from '../ui/Icon3D';
import { CompetitionId } from '../../types/domain';

type CompetitionFilter = 'all' | 'brasileirao_exclusivo' | CompetitionId;

const COMPETITION_BADGE_META: Record<
  CompetitionId,
  {
    short: string;
    logoUrl: string;
    pillClass: string;
    cardAccentClass: string;
  }
> = {
  brasileirao: {
    short: 'Brasileirão',
    logoUrl: '/assets/brasileirao-2026-logo.png',
    pillClass:
      'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30',
    cardAccentClass: 'border-l-4 border-l-emerald-500',
  },
  libertadores: {
    short: 'Libertadores',
    logoUrl: '/assets/libertadores-logo.png',
    pillClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35',
    cardAccentClass: 'border-l-4 border-l-amber-500',
  },
  copa_do_brasil: {
    short: 'Copa do Brasil',
    logoUrl: '/assets/copa-do-brasil-logo.png',
    pillClass: 'bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/35',
    cardAccentClass: 'border-l-4 border-l-sky-500',
  },
  sul_americana: {
    short: 'Sul-Americana',
    logoUrl: '/assets/sul-americana-logo.png',
    pillClass:
      'bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 border-indigo-500/35',
    cardAccentClass: 'border-l-4 border-l-indigo-500',
  },
};

const SideCrest: React.FC<{
  side?: CalendarMatchSide;
  clubs: ReturnType<typeof useCareer>['state']['clubs'];
  size?: number;
}> = ({ side, clubs, size = 26 }) => {
  if (!side) return null;
  const serieAClub = clubs.find((c) => c.id === side.clubId);
  if (serieAClub) {
    return (
      <div className="shrink-0 flex items-center justify-center">
        <ClubCrest club={serieAClub} size={size} />
      </div>
    );
  }
  return (
    <div className="shrink-0 flex items-center justify-center">
      <ClubCrest
        slug={side.slug}
        name={side.nomeCurto}
        cor1={side.corPrimaria}
        cor2={side.corSecundaria}
        size={size}
      />
    </div>
  );
};

export const SeasonCalendarScreen: React.FC = () => {
  const { state, userClub, setActiveTab } = useCareer();
  const [selectedClubId, setSelectedClubId] = useState<string>(
    userClub?.id ?? state.clubs[0]?.id ?? 'flamengo'
  );
  const [compFilter, setCompFilter] = useState<CompetitionFilter>('all');
  const [showCrucialMatches, setShowCrucialMatches] = useState(false);

  const activeClubId = useMemo(() => {
    if (state.clubs.some((c) => c.id === selectedClubId)) return selectedClubId;
    return userClub?.id ?? state.clubs[0]?.id ?? null;
  }, [selectedClubId, state.clubs, userClub?.id]);

  const activeClub = useMemo(
    () => state.clubs.find((c) => c.id === activeClubId) ?? userClub ?? state.clubs[0],
    [state.clubs, activeClubId, userClub]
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

  const calendar = useMemo(
    () =>
      buildFullSeasonCalendar({
        temporadaAtual: state.temporadaAtual,
        rodadaAtual: state.rodadaAtual,
        clockNowMs: state.clockNowMs,
        config: state.config,
        clubs: state.clubs,
        fixtures: state.fixtures,
        userClubId: activeClubId,
        activeCups: liveCups,
      }),
    [
      state.temporadaAtual,
      state.rodadaAtual,
      state.clockNowMs,
      state.config,
      state.clubs,
      state.fixtures,
      activeClubId,
      liveCups,
    ]
  );

  // Counts strictly reflect the selected club's active/confirmed matches across the season
  const clubStats = useMemo(() => {
    let exclusiveBr = 0;
    let libCount = 0;
    let cdbCount = 0;
    let sulaCount = 0;
    for (const w of calendar.weeks) {
      if (w.cupEvents.length === 0) exclusiveBr += 1;
      for (const ev of w.cupEvents) {
        if (ev.competitionId === 'libertadores') libCount += 1;
        else if (ev.competitionId === 'copa_do_brasil') cdbCount += 1;
        else if (ev.competitionId === 'sul_americana') sulaCount += 1;
      }
    }
    return {
      totalMatches: calendar.weeks.length + libCount + cdbCount + sulaCount,
      exclusiveBr,
      libCount,
      cdbCount,
      sulaCount,
    };
  }, [calendar.weeks]);

  // Chronological list of weeks filtered ONLY by competition (never split by Turno/Returno)
  const filteredWeeks = useMemo(() => {
    return calendar.weeks.filter((w) => {
      if (compFilter === 'all' || compFilter === 'brasileirao') return true;
      if (compFilter === 'brasileirao_exclusivo') {
        return w.cupEvents.length === 0;
      }
      return w.cupEvents.some((e) => e.competitionId === compFilter);
    });
  }, [calendar.weeks, compFilter]);

  const activeAuctionsCount = useMemo(
    () => state.auctions.filter((a) => a.status === 'ativo').length,
    [state.auctions]
  );

  const marketSchedule = useMemo(
    () =>
      buildMarketAuctionWindowSchedule({
        calendar,
        rodadaAtual: state.rodadaAtual,
        temporadaAtual: state.temporadaAtual,
        activeClubId,
        activeAuctionsCount,
      }),
    [calendar, state.rodadaAtual, state.temporadaAtual, activeClubId, activeAuctionsCount]
  );

  const alertTone =
    marketSchedule.status === 'open'
      ? {
          cardBorder: 'border-emerald-500/40',
          barBg: 'bg-emerald-500',
          iconBg: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
          badge: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/35',
        }
      : marketSchedule.status === 'opening_soon'
        ? {
            cardBorder: 'border-amber-500/45',
            barBg: 'bg-amber-500',
            iconBg: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
            badge: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35',
          }
        : marketSchedule.status === 'upcoming'
          ? {
              cardBorder: 'border-sky-500/35',
              barBg: 'bg-sky-500',
              iconBg: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
              badge: 'bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/30',
            }
          : {
              cardBorder: 'border-[var(--border-hairline)]',
              barBg: 'bg-[var(--ink-muted)]',
              iconBg: 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)]',
              badge: 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)] border-[var(--border-hairline)]',
            };

  return (
    <div className="space-y-3.5 w-full min-w-0 max-w-full">
      {/* Clean, Crisp Unified Calendar Header */}
      <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-1.5 rounded-xl bg-white border border-black/10 shadow-2xs shrink-0 flex items-center justify-center">
              <img
                src="/assets/brasileirao-2026-logo.png"
                alt="Calendário Unificado CBF"
                className="w-8 h-9 object-contain block"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl sm:text-2xl font-extrabold leading-tight">
                  Calendário {state.temporadaAtual}
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold font-tabular whitespace-nowrap">
                  Rodada {state.rodadaAtual}/38
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-[var(--ink-secondary)] mt-0.5 leading-snug sm:truncate">
                <strong className="font-tabular text-[var(--ink-primary)]">
                  {calendar.fixedSlot1BRT}
                </strong>{' '}
                &amp;{' '}
                <strong className="font-tabular text-[var(--ink-primary)]">
                  {calendar.fixedSlot2BRT} BRT
                </strong>{' '}
                ·{' '}
                <span className="font-bold text-[var(--club-accent)]">
                  {calendar.clubContinentalStatusLabel}
                </span>
              </p>
            </div>
          </div>

          {/* Sleek Club Selector */}
          <div className="flex items-center gap-2 bg-[var(--surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-2.5 py-1.5 w-full lg:w-auto lg:min-w-[220px]">
            <Icon3D name="users" size={18} />
            {activeClub && (
              <div className="shrink-0">
                <ClubCrest club={activeClub} size={20} />
              </div>
            )}
            <div className="flex flex-col min-w-0 flex-1">
              <label
                htmlFor="calendar-club-selector"
                className="text-[9.5px] font-extrabold uppercase tracking-wider text-[var(--ink-muted)] leading-none"
              >
                Clube em exibição
              </label>
              <select
                id="calendar-club-selector"
                value={activeClubId ?? ''}
                onChange={(e) => setSelectedClubId(e.target.value)}
                className="bg-transparent text-xs sm:text-sm font-extrabold text-[var(--ink-primary)] focus:outline-none cursor-pointer w-full truncate"
              >
                {state.clubs.map((c) => {
                  const isUser = c.id === userClub?.id;
                  const playerTag = isUser
                    ? ' (Você)'
                    : c.ownerName
                      ? ` (${c.ownerName})`
                      : '';
                  return (
                    <option
                      key={c.id}
                      value={c.id}
                      className="bg-[var(--surface-card)] text-[var(--ink-primary)]"
                    >
                      {c.nomeCurto}
                      {playerTag}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
        </div>

        {/* Clean Competition Filter Strip */}
        <div className="pt-2.5 border-t border-[var(--border-hairline)] flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap -mx-0.5 px-0.5">
          {(
            [
              {
                id: 'all',
                label: `Todos (${clubStats.totalMatches})`,
                logo: null,
              },
              {
                id: 'brasileirao_exclusivo',
                label: `Só Brasileirão (${clubStats.exclusiveBr})`,
                logo: '/assets/brasileirao-2026-logo.png',
              },
              {
                id: 'libertadores',
                label: `Libertadores (${clubStats.libCount})`,
                logo: '/assets/libertadores-logo.png',
              },
              {
                id: 'copa_do_brasil',
                label: `Copa do Brasil (${clubStats.cdbCount})`,
                logo: '/assets/copa-do-brasil-logo.png',
              },
              {
                id: 'sul_americana',
                label: `Sul-Americana (${clubStats.sulaCount})`,
                logo: '/assets/sul-americana-logo.png',
              },
            ] as const
          ).map((btn) => {
            const active = compFilter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setCompFilter(btn.id)}
                className={`min-h-[32px] px-2.5 sm:px-3 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] shadow-2xs'
                    : 'bg-[var(--surface-subtle)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {btn.logo && (
                  <img src={btn.logo} alt="" className="w-3.5 h-3.5 object-contain shrink-0" />
                )}
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact, Uncluttered Market & Auction Window Strip */}
      <section
        data-testid="calendar-market-alerts"
        aria-label="Notificações de Janelas de Leilão e Mercado"
        className={`rounded-2xl bg-[var(--surface-card)] border ${alertTone.cardBorder} overflow-hidden min-w-0 max-w-full`}
      >
        <div className={`h-1 w-full ${alertTone.barBg}`} />
        <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 space-y-2.5 min-w-0">
          {/* Clean Single-Toolbar Row */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 min-w-0">
            {/* Left: Status Badge + Headline */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div
                className={`w-9 h-9 rounded-xl border border-black/10 dark:border-white/10 flex items-center justify-center shrink-0 ${alertTone.iconBg}`}
              >
                <Icon3D
                  name={marketSchedule.isWindowOpen ? 'gavel' : 'bell'}
                  size={22}
                  active
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold font-tabular whitespace-nowrap ${alertTone.badge}`}
                  >
                    {marketSchedule.badgeLabel}
                  </span>
                  {marketSchedule.activeAuctionsCount > 0 && (
                    <span className="text-[11px] font-bold font-tabular text-amber-700 dark:text-amber-300 whitespace-nowrap">
                      · {marketSchedule.activeAuctionsCount}{' '}
                      {marketSchedule.activeAuctionsCount === 1 ? 'leilão ativo' : 'leilões ativos'}
                    </span>
                  )}
                </div>
                <h2 className="font-display text-sm sm:text-base font-extrabold text-[var(--ink-primary)] leading-snug mt-0.5 truncate">
                  {marketSchedule.headline}
                </h2>
              </div>
            </div>

            {/* Right: Inline Cycle Chips + Actions */}
            <div className="flex flex-wrap items-center justify-between lg:justify-end gap-1.5 sm:gap-2 shrink-0">
              <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                {marketSchedule.cycleSteps.map((step) => {
                  const isOpen = step.state === 'open';
                  const isNext = step.state === 'next';
                  const isDone = step.state === 'completed';
                  return (
                    <span
                      key={step.id}
                      title={`${step.label} (${step.rangeLabel})`}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold font-tabular whitespace-nowrap ${
                        isOpen
                          ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
                          : isNext
                            ? 'bg-amber-500/12 border-amber-500/35 text-amber-800 dark:text-amber-300'
                            : isDone
                              ? 'bg-[var(--surface-subtle)]/50 border-[var(--border-hairline)] text-[var(--ink-muted)] line-through'
                              : 'bg-[var(--surface-subtle)] border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isOpen ? 'bg-emerald-500' : isNext ? 'bg-amber-500' : 'bg-[var(--ink-muted)]/40'
                        }`}
                      />
                      <span>{step.rangeLabel}</span>
                    </span>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {marketSchedule.crucialMatches.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={showCrucialMatches}
                    onClick={() => setShowCrucialMatches((s) => !s)}
                    className="min-h-[32px] px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-subtle)]/80 text-[11px] font-bold text-[var(--ink-secondary)] inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <span>Jogos-chave ({marketSchedule.crucialMatches.length})</span>
                    {showCrucialMatches ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('market')}
                  className="min-h-[32px] px-3 rounded-lg bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 shadow-2xs hover:opacity-95 transition-opacity cursor-pointer"
                >
                  <Icon3D name="gavel" size={14} />
                  <span>{marketSchedule.isWindowOpen ? 'Leilões' : 'Mercado'}</span>
                  <ArrowRight className="w-3 h-3 shrink-0" />
                </button>
              </div>
            </div>
          </div>

          {/* Crucial Upcoming Matches (Expandable on demand so top remains uncluttered) */}
          {showCrucialMatches && marketSchedule.crucialMatches.length > 0 && (
            <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
              {marketSchedule.crucialMatches.map((cm) => (
                <div
                  key={cm.id}
                  className="rounded-xl bg-[var(--surface-subtle)]/80 border border-[var(--border-hairline)] px-2.5 py-2 flex items-center gap-2.5 min-w-0"
                >
                  <div className="w-6 h-6 rounded-md bg-white border border-black/10 p-0.5 flex items-center justify-center shrink-0">
                    <img
                      src={cm.logoUrl}
                      alt={cm.competitionShortName}
                      className="w-full h-full object-contain block"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="text-[11px] font-extrabold text-[var(--ink-primary)] truncate">
                        {cm.competitionShortName} · R{cm.roundNumber}
                      </span>
                      <span className="font-tabular text-[10px] font-bold text-[var(--ink-muted)] shrink-0 whitespace-nowrap">
                        {cm.shortDateBRT} · {cm.fixedTimeBRT}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--ink-secondary)] truncate mt-0.5">
                      {cm.opponentName} · {cm.stageLabel}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Unified Chronological Schedule */}
      {filteredWeeks.length === 0 ? (
        <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-8 text-center space-y-2.5">
          <div className="flex justify-center">
            <Icon3D name="club" size={38} />
          </div>
          <p className="text-sm font-extrabold text-[var(--ink-primary)]">
            Sem jogos agendados de {activeClub?.nomeCurto ?? 'seu clube'} neste filtro
          </p>
          <p className="text-xs text-[var(--ink-secondary)] max-w-md mx-auto">
            As partidas de mata-mata entram no calendário automaticamente assim que o clube avançar e o sorteio da fase ocorrer.
          </p>
          <button
            type="button"
            onClick={() => setCompFilter('all')}
            className="mt-2 min-h-[36px] px-4 rounded-lg bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-extrabold cursor-pointer"
          >
            Ver calendário completo ({clubStats.totalMatches} jogos)
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredWeeks.map((w) => {
            // Strictly display ONLY the selected club's actual scheduled/active matches
            const eventsToShow: SeasonCalendarEvent[] =
              compFilter === 'libertadores' ||
              compFilter === 'copa_do_brasil' ||
              compFilter === 'sul_americana'
                ? w.cupEvents.filter((e) => e.competitionId === compFilter)
                : [w.brasileiraoEvent, ...w.cupEvents];

            if (eventsToShow.length === 0) return null;
            const hasTwoCompetitions = eventsToShow.length > 1;

            return (
              <div
                key={w.weekNumber}
                className={`rounded-2xl bg-[var(--surface-card)] border p-3 sm:p-4 transition-all ${
                  w.isCurrentWeek
                    ? 'border-[var(--club-accent)] ring-2 ring-[var(--club-accent)]/20'
                    : 'border-[var(--border-hairline)]'
                }`}
              >
                {/* Clean Responsive Week Header Row */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-[var(--border-hairline)]">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-lg font-display text-xs font-extrabold whitespace-nowrap ${
                        w.isCurrentWeek
                          ? 'bg-[var(--club-primary)] text-[var(--club-contrast)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-primary)] border border-[var(--border-hairline)]'
                      }`}
                    >
                      Rodada {w.weekNumber}
                    </span>

                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--ink-primary)] font-tabular whitespace-nowrap">
                      <Icon3D name="calendar" size={16} />
                      {w.weekdayLabelBRT}, {w.shortDateBRT}
                    </span>

                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--border-hairline)] text-[11px] font-bold font-tabular text-[var(--ink-secondary)] whitespace-nowrap">
                      <Icon3D name="clock" size={14} />
                      {w.fixedTimeBRT} BRT
                    </span>

                    {w.isCurrentWeek && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500 text-white text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap">
                        Próxima
                      </span>
                    )}
                    {w.isCompletedWeek && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Concluída
                      </span>
                    )}
                  </div>

                  {/* Competition Badges for this Week */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {eventsToShow.map((ev) => {
                      const meta = COMPETITION_BADGE_META[ev.competitionId];
                      return (
                        <span
                          key={ev.id}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-extrabold whitespace-nowrap ${meta.pillClass}`}
                        >
                          <img
                            src={meta.logoUrl}
                            alt={meta.short}
                            className="w-3.5 h-3.5 object-contain shrink-0"
                          />
                          <span>{meta.short}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>

                {/* Inline Market Window Milestone Callout on Key Rounds */}
                {marketSchedule.roundAlerts[w.weekNumber] && (
                  <div
                    className={`mb-2.5 rounded-xl px-3 py-2 border flex flex-wrap items-center justify-between gap-2 text-xs min-w-0 ${
                      marketSchedule.roundAlerts[w.weekNumber].kind === 'open'
                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-900 dark:text-emerald-200'
                        : marketSchedule.roundAlerts[w.weekNumber].kind === 'closing'
                          ? 'bg-amber-500/10 border-amber-500/35 text-amber-900 dark:text-amber-200'
                          : 'bg-sky-500/10 border-sky-500/30 text-sky-900 dark:text-sky-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Icon3D name="gavel" size={16} />
                      <div className="min-w-0 flex-1">
                        <span className="font-extrabold">
                          {marketSchedule.roundAlerts[w.weekNumber].label}
                        </span>
                        <span className="hidden sm:inline text-[11px] opacity-85">
                          {' '}
                          — {marketSchedule.roundAlerts[w.weekNumber].detail}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('market')}
                      className="text-[11px] font-extrabold underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Mercado
                    </button>
                  </div>
                )}

                {/* Matches Grid */}
                <div
                  className={`grid gap-2.5 sm:gap-3 ${
                    hasTwoCompetitions ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  {eventsToShow.map((ev) => (
                    <UnifiedCalendarMatchCard
                      key={ev.id}
                      event={ev}
                      clubs={state.clubs}
                      activeClubId={activeClubId}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * UNIFIED CALENDAR MATCH CARD (Mobile-First, Centered Score/Time Pill)
 * ========================================================================== */
const UnifiedCalendarMatchCard: React.FC<{
  event: SeasonCalendarEvent;
  clubs: ReturnType<typeof useCareer>['state']['clubs'];
  activeClubId: string | null;
}> = ({ event, clubs, activeClubId }) => {
  const meta = COMPETITION_BADGE_META[event.competitionId];
  const hasScore =
    event.status === 'encerrado' &&
    event.homeGoals !== undefined &&
    event.awayGoals !== undefined;

  const isHomeSelected = Boolean(activeClubId && event.home?.clubId === activeClubId);
  const isAwaySelected = Boolean(activeClubId && event.away?.clubId === activeClubId);

  return (
    <div
      className={`rounded-xl bg-[var(--surface-subtle)]/75 border border-[var(--border-hairline)] ${meta.cardAccentClass} p-2.5 sm:p-3 flex flex-col justify-between gap-2`}
    >
      {/* Top Bar: Competition + Stage + Date/Time */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-md bg-white border border-black/10 p-0.5 flex items-center justify-center shrink-0">
            <img
              src={event.logoUrl}
              alt={event.competitionShortName}
              className="w-full h-full object-contain block"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] sm:text-xs font-extrabold text-[var(--ink-primary)] truncate leading-tight">
              {event.competitionName}
            </p>
            <p className="text-[10px] sm:text-[11px] font-semibold text-[var(--ink-secondary)] truncate leading-tight mt-0.5">
              {event.stageLabel}
            </p>
          </div>
        </div>

        <span className="px-2 py-0.5 rounded-md bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[10px] sm:text-[11px] font-tabular font-extrabold text-[var(--ink-secondary)] shrink-0 whitespace-nowrap">
          {event.shortDateBRT} · {event.fixedTimeBRT}
        </span>
      </div>

      {/* Matchup Row: Perfectly Centered Score/Time Pill on Mobile & Desktop */}
      {event.home && event.away ? (
        <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] px-2.5 sm:px-3 py-2.5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-3">
          {/* Home Team */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <SideCrest side={event.home} clubs={clubs} size={24} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <p
                  className={`text-xs sm:text-sm font-extrabold truncate leading-tight ${
                    isHomeSelected ? 'text-[var(--club-accent)]' : 'text-[var(--ink-primary)]'
                  }`}
                >
                  {event.home.nomeCurto}
                </p>
                <NationFlag
                  nationality={event.home.pais ?? 'Brasil'}
                  fallbackFlag={event.home.bandeira}
                  size="xs"
                />
              </div>
              <p className="hidden sm:block text-[10px] font-semibold text-[var(--ink-muted)] truncate mt-0.5">
                Mandante
              </p>
            </div>
          </div>

          {/* Center Score or Kickoff (Always single-line, dead-center, tabular-nums) */}
          <div className="flex flex-col items-center justify-center shrink-0">
            {hasScore ? (
              <>
                <div className="min-w-[64px] sm:min-w-[82px] px-2.5 py-1.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-hairline)] font-tabular text-sm sm:text-base font-extrabold leading-none text-center text-[var(--ink-primary)] whitespace-nowrap">
                  {event.homeGoals} - {event.awayGoals}
                </div>
                {event.penaltisHome !== undefined && event.penaltisAway !== undefined && (
                  <span className="text-[10px] font-tabular font-extrabold text-amber-600 dark:text-amber-400 mt-1 whitespace-nowrap">
                    ({event.penaltisHome}-{event.penaltisAway} pên.)
                  </span>
                )}
              </>
            ) : (
              <div className="min-w-[64px] sm:min-w-[82px] px-2.5 py-1.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-hairline)] font-tabular text-xs sm:text-sm font-extrabold leading-none text-center text-[var(--ink-secondary)] whitespace-nowrap">
                {event.fixedTimeBRT}
              </div>
            )}
          </div>

          {/* Away Team */}
          <div className="flex items-center justify-end gap-1.5 sm:gap-2 min-w-0 text-right">
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-end gap-1.5 min-w-0">
                <NationFlag
                  nationality={event.away.pais ?? 'Brasil'}
                  fallbackFlag={event.away.bandeira}
                  size="xs"
                />
                <p
                  className={`text-xs sm:text-sm font-extrabold truncate leading-tight ${
                    isAwaySelected ? 'text-[var(--club-accent)]' : 'text-[var(--ink-primary)]'
                  }`}
                >
                  {event.away.nomeCurto}
                </p>
              </div>
              <p className="hidden sm:block text-[10px] font-semibold text-[var(--ink-muted)] truncate mt-0.5">
                Visitante
              </p>
            </div>
            <SideCrest side={event.away} clubs={clubs} size={24} />
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs font-semibold text-[var(--ink-secondary)]">
          {event.note ?? 'Confronto oficial do calendário CBF/CONMEBOL'}
        </div>
      )}
    </div>
  );
};
