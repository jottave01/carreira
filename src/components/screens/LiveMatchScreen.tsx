import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  Eye,
  FastForward,
  Flame,
  MessageSquareText,
  Play,
  Shield,
  Target,
  Zap,
} from 'lucide-react';
import { useCareer } from '../../store/CareerContext';
import { useLivePlayback } from '../../online/livePlaybackStore';
import { isOnlineMode } from '../../services/supabaseClient';
import { useLiveRoundMeta } from '../../online/liveMatchSync';
import { getScoreAtMinuteFromScoreline } from '../../online/liveMatchTimeline';
import { FormationName, GameModel, LivePosture, MatchEvent, Player } from '../../types/domain';
import {
  GAME_MODEL_INFO,
  GAME_MODEL_LIST,
  LIVE_POSTURE_INFO,
  LIVE_POSTURE_LIST,
  computeTacticalFit,
  getSafeGameModelInfo,
} from '../../engine/formations';
import { computeLiveMatchStats } from '../../engine/liveStats';
import { computeLiveBotVisualTactics } from '../../engine/matchPitchEngine';
import { PixiMatchPitch } from '../pitch/PixiMatchPitch';
import { LiveTacticalSubBoard } from '../pitch/LiveTacticalSubBoard';
import { ClubCrest } from '../ui/ClubCrest';
import { NationFlag } from '../ui/NationFlag';
import { resolveAnyClubAndSquadForLiveMatch } from '../../engine/continentalCups';
import { LottieCelebration } from '../../motion/components';
import { useMotionSettings } from '../../motion/MotionContext';
import { audioService } from '../../services/audioService';
import { formatBRL } from '../../design/tokens';
import { MOTION_SPRINGS } from '../../motion/tokens';

type AnalysisTab = 'estatisticas' | 'chutes' | 'heatmap' | 'notas';

const POSTURE_ICONS: Record<LivePosture, React.FC<{ className?: string }>> = {
  Atacar: Flame,
  Equilibrado: Target,
  Defender: Shield,
  Pressão: Zap,
};

function computeLiveTeamState(
  clubTitularesIds: string[],
  clubBancoIds: string[],
  squad: Player[],
  initialFormation: FormationName,
  initialModel: GameModel,
  initialPosture: LivePosture,
  commands: Array<{
    minuto: number;
    lado: 'home' | 'away';
    tipo: 'tactic' | 'substitution' | 'swap_positions';
    novoModelo?: GameModel;
    novaFormacao?: FormationName;
    novaPostura?: LivePosture;
    playerOutId?: string;
    playerInId?: string;
    swapSlotA?: number;
    swapSlotB?: number;
  }>,
  side: 'home' | 'away',
  currentMinute: number
) {
  const byId = new Map(squad.map((p) => [p.id, p]));
  const onPitch: Player[] = clubTitularesIds
    .map((id) => byId.get(id))
    .filter((p): p is Player => !!p);
  const onPitchIds = new Set(onPitch.map((p) => p.id));
  const bench: Player[] = [
    ...clubBancoIds.map((id) => byId.get(id)).filter((p): p is Player => !!p && !onPitchIds.has(p.id)),
    ...squad.filter((p) => !onPitchIds.has(p.id) && !clubBancoIds.includes(p.id)),
  ].filter((p) => p.lesaoRodadas === 0 && p.suspensoRodadas === 0);

  let formation: FormationName = initialFormation;
  let model: GameModel = initialModel;
  let posture: LivePosture = initialPosture;
  let subsUsed = 0;

  for (const cmd of commands) {
    if (cmd.lado !== side) continue;
    // Apply immediately once registered for the user's feedback or once clock reaches minute
    if (cmd.minuto > currentMinute + 2) continue;
    if (cmd.tipo === 'tactic') {
      if (cmd.novoModelo) model = cmd.novoModelo;
      if (cmd.novaFormacao) formation = cmd.novaFormacao;
      if (cmd.novaPostura) posture = cmd.novaPostura;
    } else if (cmd.tipo === 'swap_positions' && cmd.swapSlotA !== undefined && cmd.swapSlotB !== undefined) {
      if (
        cmd.swapSlotA >= 0 &&
        cmd.swapSlotB >= 0 &&
        cmd.swapSlotA < onPitch.length &&
        cmd.swapSlotB < onPitch.length
      ) {
        const tmp = onPitch[cmd.swapSlotA];
        onPitch[cmd.swapSlotA] = onPitch[cmd.swapSlotB];
        onPitch[cmd.swapSlotB] = tmp;
      }
    } else if (cmd.tipo === 'substitution' && cmd.playerOutId && cmd.playerInId && subsUsed < 5) {
      const outIdx = onPitch.findIndex((p) => p.id === cmd.playerOutId);
      const inIdx = bench.findIndex((p) => p.id === cmd.playerInId);
      if (outIdx !== -1 && inIdx !== -1) {
        onPitch[outIdx] = bench[inIdx];
        bench.splice(inIdx, 1);
        subsUsed += 1;
      }
    }
  }

  return { onPitch, bench, formation, model, posture, subsUsed };
}

export const LiveMatchScreen: React.FC = () => {
  const {
    state,
    userClub,
    setActiveTab,
    submitLiveMatchCommand,
    finishActiveLiveMatch,
    selectObservedFixture,
    setLivePlaybackSpeed,
    skipLiveMatchToEnd,
    resumeLiveSecondHalfNow,
    markLiveEventHandled,
  } = useCareer();
  const livePlayback = useLivePlayback();
  const liveRoundMeta = useLiveRoundMeta();
  const onlineMode = isOnlineMode();
  const { effectiveMode } = useMotionSettings();

  const [analysisTab, setAnalysisTab] = useState<AnalysisTab>('estatisticas');
  const [goalOverlay, setGoalOverlay] = useState<{ clubName: string; scorer: string; minute: number; clubId?: string } | null>(null);
  const [phaseBanner, setPhaseBanner] = useState<string | null>(null);

  // Dedicated refs for UI overlay timers so subsequent events NEVER cancel goal/phase auto-dismiss!
  const goalTimerRef = useRef<number | null>(null);
  const phaseTimerRef = useRef<number | null>(null);

  const playbackSpeed = livePlayback.speed;
  const playbackCursor =
    livePlayback.fixtureId === state.activeMatchFixtureId
      ? { index: livePlayback.index, progress: livePlayback.progress }
      : { index: 0, progress: 0 };
  const halftimeSecondsLeft =
    livePlayback.fixtureId === state.activeMatchFixtureId ? livePlayback.halftimeSecondsLeft : null;
  const isHalftimeBreak = halftimeSecondsLeft !== null && halftimeSecondsLeft > 0;

  const activeFixture = useMemo(
    () =>
      [...(state.liveCupFixtures ?? []), ...state.fixtures].find(
        (f) => f.id === state.activeMatchFixtureId
      ) ?? null,
    [state.liveCupFixtures, state.fixtures, state.activeMatchFixtureId]
  );

  const simultaneousFixtures = useMemo(() => {
    if (!activeFixture) return [];
    if (
      activeFixture.cupMatchRef &&
      state.liveCupFixtures &&
      state.liveCupFixtures.length > 0
    ) {
      return state.liveCupFixtures;
    }
    return state.fixtures.filter((f) => f.rodada === activeFixture.rodada);
  }, [state.liveCupFixtures, state.fixtures, activeFixture]);

  const homeResolved = useMemo(() => {
    if (!activeFixture) return null;
    return resolveAnyClubAndSquadForLiveMatch(
      activeFixture.homeClubId,
      state.clubs,
      state.players,
      state.activeCups,
      state.temporadaAtual
    );
  }, [activeFixture, state.clubs, state.players, state.activeCups, state.temporadaAtual]);

  const awayResolved = useMemo(() => {
    if (!activeFixture) return null;
    return resolveAnyClubAndSquadForLiveMatch(
      activeFixture.awayClubId,
      state.clubs,
      state.players,
      state.activeCups,
      state.temporadaAtual
    );
  }, [activeFixture, state.clubs, state.players, state.activeCups, state.temporadaAtual]);

  const homeClub = homeResolved?.club;
  const awayClub = awayResolved?.club;
  const result = activeFixture?.result;

  const homeSquad = useMemo(() => homeResolved?.squad ?? [], [homeResolved]);
  const awaySquad = useMemo(() => awayResolved?.squad ?? [], [awayResolved]);

  const maxMinute = useMemo(() => {
    if (!result || result.events.length === 0) return 94;
    return Math.max(92, result.events[result.events.length - 1].minuto);
  }, [result]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (goalTimerRef.current) window.clearTimeout(goalTimerRef.current);
      if (phaseTimerRef.current) window.clearTimeout(phaseTimerRef.current);
    };
  }, []);

  // Clear transient visual overlays ONLY when switching into a different fixture (never resets match playback!)
  useEffect(() => {
    setGoalOverlay(null);
    setPhaseBanner(null);
    if (goalTimerRef.current) {
      window.clearTimeout(goalTimerRef.current);
      goalTimerRef.current = null;
    }
    if (phaseTimerRef.current) {
      window.clearTimeout(phaseTimerRef.current);
      phaseTimerRef.current = null;
    }
  }, [activeFixture?.id]);

  const totalEvents = result?.events.length ?? 0;
  const clampedIndex = totalEvents > 0 ? Math.min(playbackCursor.index, totalEvents - 1) : 0;
  const visibleEvents = useMemo(() => {
    if (!result || result.events.length === 0) return [] as MatchEvent[];
    return result.events.slice(0, clampedIndex + 1);
  }, [result, clampedIndex]);

  const latestEvent = visibleEvents[visibleEvents.length - 1] ?? null;
  const nextEvent = result && clampedIndex + 1 < result.events.length ? result.events[clampedIndex + 1] : null;
  const isFinished = totalEvents > 0 && clampedIndex >= totalEvents - 1 && playbackCursor.progress >= 0.95;

  const currentMinuteFloat = useMemo(() => {
    if (!latestEvent) return 1;
    if (isFinished) return maxMinute + 0.95;
    const baseTime = latestEvent.minuto + (latestEvent.segundo ?? 0) / 60;
    return baseTime + playbackCursor.progress * 0.22;
  }, [latestEvent, playbackCursor.progress, isFinished, maxMinute]);

  // Ensure goal overlay NEVER lingers once match ends OR after ~2.6 match minutes
  useEffect(() => {
    if (!goalOverlay) return;
    if (isFinished || currentMinuteFloat >= goalOverlay.minute + 2.6) {
      setGoalOverlay(null);
      if (goalTimerRef.current) {
        window.clearTimeout(goalTimerRef.current);
        goalTimerRef.current = null;
      }
    }
  }, [isFinished, goalOverlay, currentMinuteFloat]);

  // Compute live score strictly from visibleEvents so scoreboard & narration stay 100% in sync
  const liveScore = useMemo(() => {
    let h = 0;
    let a = 0;
    for (const ev of visibleEvents) {
      if (ev.tipo === 'goal' || ev.tipo === 'penalty_goal') {
        if (ev.lado === 'home') h += 1;
        else if (ev.lado === 'away') a += 1;
      }
    }
    return { home: h, away: a };
  }, [visibleEvents]);

  const liveStats = useMemo(() => {
    if (!result) return null;
    return computeLiveMatchStats(visibleEvents, result, isFinished);
  }, [visibleEvents, result, isFinished]);

  // Trigger audio, goal celebration & phase banners once per event (persisted across tab switches!)
  useEffect(() => {
    if (!latestEvent || latestEvent.id === livePlayback.lastHandledEventId) return;
    markLiveEventHandled(latestEvent.id);

    if (latestEvent.tipo === 'goal' || latestEvent.tipo === 'penalty_goal') {
      if (isFinished) return;
      const scorerClub = latestEvent.lado === 'home' ? homeClub : awayClub;
      setGoalOverlay({
        clubName: scorerClub?.nomeCurto ?? 'GOL',
        scorer: latestEvent.playerName ?? 'Artilheiro',
        minute: latestEvent.minuto,
        clubId: scorerClub?.id,
      });
      audioService.playGoalCelebration();
      if (goalTimerRef.current) window.clearTimeout(goalTimerRef.current);
      const goalDismissMs = playbackSpeed === 8 ? 1250 : playbackSpeed === 2 ? 1950 : 2500;
      goalTimerRef.current = window.setTimeout(() => {
        setGoalOverlay(null);
        goalTimerRef.current = null;
      }, goalDismissMs);
    } else if (latestEvent.tipo === 'halftime') {
      setPhaseBanner('INTERVALO · PAUSA TÁTICA (1 MIN)');
      if (phaseTimerRef.current) window.clearTimeout(phaseTimerRef.current);
      phaseTimerRef.current = window.setTimeout(() => {
        setPhaseBanner(null);
        phaseTimerRef.current = null;
      }, 2400);
    } else if (latestEvent.tipo === 'kickoff' || latestEvent.tipo === 'fulltime') {
      const label = latestEvent.tipo === 'kickoff' ? 'INÍCIO DE JOGO' : 'FIM DE JOGO';
      setPhaseBanner(label);
      audioService.playWhistle(latestEvent.tipo === 'fulltime');
      if (phaseTimerRef.current) window.clearTimeout(phaseTimerRef.current);
      phaseTimerRef.current = window.setTimeout(() => {
        setPhaseBanner(null);
        phaseTimerRef.current = null;
      }, 2000);
    } else if (latestEvent.tipo === 'added_time') {
      setPhaseBanner(`ACRÉSCIMOS +${latestEvent.tempoExtra ?? 3} MIN`);
      if (phaseTimerRef.current) window.clearTimeout(phaseTimerRef.current);
      phaseTimerRef.current = window.setTimeout(() => {
        setPhaseBanner(null);
        phaseTimerRef.current = null;
      }, 1900);
    } else if (latestEvent.tipo === 'shot_saved' || latestEvent.tipo === 'shot_post') {
      audioService.playKick();
    }
  }, [latestEvent, livePlayback.lastHandledEventId, markLiveEventHandled, homeClub, awayClub, isFinished, playbackSpeed]);

  const userSide: 'home' | 'away' | null =
    userClub && activeFixture
      ? activeFixture.homeClubId === userClub.id
        ? 'home'
        : activeFixture.awayClubId === userClub.id
          ? 'away'
          : null
      : null;

  const displayMin = Math.min(90, Math.floor(currentMinuteFloat));
  const extraMin = Math.floor(currentMinuteFloat) > 90 ? Math.floor(currentMinuteFloat) - 90 : 0;

  const allCommands = useMemo(() => {
    const fromResult = result?.commands ?? [];
    const fromUser = activeFixture ? state.liveCommands[activeFixture.id] ?? [] : [];
    const merged = [...fromResult];
    for (const c of fromUser) {
      if (
        !merged.some(
          (m) =>
            m.minuto === c.minuto &&
            m.lado === c.lado &&
            m.tipo === c.tipo &&
            m.novoModelo === c.novoModelo &&
            m.novaPostura === c.novaPostura &&
            m.playerInId === c.playerInId &&
            m.swapSlotA === c.swapSlotA
        )
      ) {
        merged.push(c);
      }
    }
    return merged.sort((a, b) => a.minuto - b.minuto);
  }, [result?.commands, state.liveCommands, activeFixture]);

  const liveHome = useMemo(() => {
    if (!homeClub) return null;
    return computeLiveTeamState(
      homeClub.tatica.titulares,
      homeClub.tatica.banco,
      homeSquad,
      homeClub.tatica.formacao,
      homeClub.tatica.modeloJogo,
      homeClub.tatica.postura ?? 'Equilibrado',
      allCommands,
      'home',
      displayMin
    );
  }, [homeClub, homeSquad, allCommands, displayMin]);

  const liveAway = useMemo(() => {
    if (!awayClub) return null;
    return computeLiveTeamState(
      awayClub.tatica.titulares,
      awayClub.tatica.banco,
      awaySquad,
      awayClub.tatica.formacao,
      awayClub.tatica.modeloJogo,
      awayClub.tatica.postura ?? 'Equilibrado',
      allCommands,
      'away',
      displayMin
    );
  }, [awayClub, awaySquad, allCommands, displayMin]);

  const liveUserTeam = userSide === 'home' ? liveHome : userSide === 'away' ? liveAway : null;
  const userTacticalFit = useMemo(() => {
    if (!liveUserTeam) return { score: 85, label: 'Ótimo encaixe' };
    return computeTacticalFit(liveUserTeam.onPitch, liveUserTeam.formation, liveUserTeam.model);
  }, [liveUserTeam]);

  // Track live per-player goals & cards from occurred events (for FM bottom strip & bot intelligence)
  const liveDisciplinary = useMemo(() => {
    const goalsByPlayer = new Map<string, number>();
    const yellowIds = new Set<string>();
    const redIds = new Set<string>();
    let homeReds = 0;
    let awayReds = 0;
    for (const ev of visibleEvents) {
      if ((ev.tipo === 'goal' || ev.tipo === 'penalty_goal') && ev.playerId) {
        goalsByPlayer.set(ev.playerId, (goalsByPlayer.get(ev.playerId) ?? 0) + 1);
      } else if (ev.tipo === 'yellow_card' && ev.playerId) {
        yellowIds.add(ev.playerId);
      } else if (ev.tipo === 'red_card') {
        if (ev.playerId) redIds.add(ev.playerId);
        if (ev.lado === 'home') homeReds++;
        else if (ev.lado === 'away') awayReds++;
      }
    }
    return { goalsByPlayer, yellowIds, redIds, homeReds, awayReds };
  }, [visibleEvents]);

  // Live FM Bot Tactical Intelligence (strictly for bot-controlled sides; never overrides human tactics or match math)
  const effectiveHome = useMemo(() => {
    if (!liveHome || !homeClub) return null;
    if (userSide === 'home') {
      return { ...liveHome, tacticalNote: null as string | null };
    }
    const ai = computeLiveBotVisualTactics({
      baseFormation: liveHome.formation,
      basePosture: liveHome.posture,
      baseModel: liveHome.model,
      minute: displayMin,
      goalsFor: liveScore.home,
      goalsAgainst: liveScore.away,
      redCardsFor: liveDisciplinary.homeReds,
      redCardsAgainst: liveDisciplinary.awayReds,
      activePlayers: liveHome.onPitch,
      possessionPct: liveStats?.homePosse ?? 50,
      shotsFor: liveStats?.homeFinalizacoes ?? 0,
      shotsAgainst: liveStats?.awayFinalizacoes ?? 0,
      clubSeed: `${homeClub.id}_${activeFixture?.id ?? ''}`,
    });
    return { ...liveHome, ...ai };
  }, [liveHome, homeClub, userSide, displayMin, liveScore, liveDisciplinary, liveStats, activeFixture?.id]);

  const effectiveAway = useMemo(() => {
    if (!liveAway || !awayClub) return null;
    if (userSide === 'away') {
      return { ...liveAway, tacticalNote: null as string | null };
    }
    const ai = computeLiveBotVisualTactics({
      baseFormation: liveAway.formation,
      basePosture: liveAway.posture,
      baseModel: liveAway.model,
      minute: displayMin,
      goalsFor: liveScore.away,
      goalsAgainst: liveScore.home,
      redCardsFor: liveDisciplinary.awayReds,
      redCardsAgainst: liveDisciplinary.homeReds,
      activePlayers: liveAway.onPitch,
      possessionPct: liveStats?.awayPosse ?? 50,
      shotsFor: liveStats?.awayFinalizacoes ?? 0,
      shotsAgainst: liveStats?.homeFinalizacoes ?? 0,
      clubSeed: `${awayClub.id}_${activeFixture?.id ?? ''}`,
    });
    return { ...liveAway, ...ai };
  }, [liveAway, awayClub, userSide, displayMin, liveScore, liveDisciplinary, liveStats, activeFixture?.id]);

  // Empty state if no live match running yet
  if (!activeFixture || !homeClub || !awayClub || !result || !effectiveHome || !effectiveAway) {
    const nextRound = Math.min(38, state.rodadaAtual + 1);
    return (
      <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-8 text-center max-w-xl mx-auto my-8 space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-[var(--club-primary)]/15 text-[var(--club-primary)] flex items-center justify-center mx-auto">
          <Clock className="w-7 h-7" />
        </div>
        <h1 className="font-display text-3xl font-extrabold">Nenhuma Partida Ao Vivo Agora</h1>
        <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
          {state.rodadaAtual >= 38
            ? 'Todas as 38 rodadas da temporada foram concluídas. Confira a cerimônia do campeão em Campeonato.'
            : `A Rodada ${nextRound} da Série A ${state.temporadaAtual} iniciará automaticamente no horário oficial do calendário. Com o jogo ativo, não é permitido avançar o tempo nem simular partidas manualmente.`}
        </p>
        {state.rodadaAtual < 38 && (
          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className="min-h-[48px] px-6 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] font-bold text-sm inline-flex items-center gap-2 shadow-md cursor-pointer"
          >
            <Clock className="w-4 h-4" />
            <span>Ver Calendário Oficial</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5 min-w-0 max-w-full">
      {/* EA Sports FC / FM Style Broadcast Scoreboard HUD */}
      <section className="rounded-xl bg-[#070E14] text-white border border-white/10 shadow-[0_10px_28px_rgba(0,0,0,0.42)] overflow-hidden">
        {/* Top Broadcast Competition Strip */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 sm:px-4 py-1.5 bg-white/[0.03] border-b border-white/10 text-[11px] text-slate-300">
          <span className="truncate font-medium tracking-wide">
            <span className="text-white font-bold uppercase tracking-wider">
              {activeFixture.competitionName ?? 'Brasileirão Série A'}
            </span>
            <span className="mx-1.5 text-white/30">·</span>
            <span>{activeFixture.stageLabel ?? `Rodada ${activeFixture.rodada}`}</span>
            <span className="mx-1.5 text-white/30">·</span>
            <span>{homeClub.estadio}</span>
            <span className="hidden sm:inline text-slate-400">
              {' '}· Público {result.publicoPresente.toLocaleString('pt-BR')}
            </span>
          </span>
          <span className="font-tabular font-bold tracking-wider uppercase text-[10px] text-emerald-400 shrink-0">
            {isFinished
              ? 'ENCERRADO'
              : isHalftimeBreak
                ? `INTERVALO · ${String(Math.floor((halftimeSecondsLeft ?? 0) / 60)).padStart(2, '0')}:${String((halftimeSecondsLeft ?? 0) % 60).padStart(2, '0')}`
                : 'AO VIVO'}
          </span>
        </div>

        {/* Main Broadcast Score Bug Bar */}
        <div className="relative px-3.5 sm:px-5 py-2.5 sm:py-2">
          {/* Home Club Identity Edge */}
          <span
            aria-hidden="true"
            className="absolute left-0 top-0 bottom-0 w-1.5"
            style={{ backgroundColor: homeClub.corPrimaria }}
          />
          {/* Away Club Identity Edge */}
          <span
            aria-hidden="true"
            className="absolute right-0 top-0 bottom-0 w-1.5"
            style={{ backgroundColor: awayClub.corPrimaria }}
          />

          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4">
            {/* Home Team */}
            <div className="flex flex-col sm:flex-row items-center gap-1 sm:gap-3 min-w-0 text-center sm:text-left pl-1">
              <div className="shrink-0">
                <ClubCrest club={homeClub} size={36} />
              </div>
              <div className="min-w-0 w-full">
                <p className="font-display text-base sm:text-xl font-extrabold leading-tight tracking-tight truncate inline-flex items-center justify-center sm:justify-start gap-1.5 max-w-full">
                  <span className="truncate">{homeClub.nomeCurto}</span>
                  {homeResolved?.pais && (
                    <NationFlag
                      nationality={homeResolved.pais}
                      fallbackFlag={homeResolved.bandeira}
                      size="sm"
                      className="shrink-0"
                    />
                  )}
                </p>
                <p className="hidden md:block text-[11px] text-slate-300/90 font-tabular leading-snug mt-0.5 truncate">
                  <span className="font-semibold text-white/95" data-testid="home-live-formation">
                    {effectiveHome.formation}
                  </span>
                  <span className="mx-1 text-white/30">·</span>
                  <span>{effectiveHome.posture}</span>
                  {effectiveHome.model !== effectiveHome.posture && (
                    <>
                      <span className="text-white/30"> · </span>
                      <span className="text-slate-300">{effectiveHome.model}</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Broadcast Score & Clock Module */}
            <div className="flex flex-col items-center shrink-0 px-2.5 sm:px-4 py-1 rounded-lg bg-white/[0.04] border border-white/10">
              <div
                data-testid="live-scoreboard-score"
                className="flex items-center gap-2 sm:gap-3.5 font-display text-2xl sm:text-4xl font-extrabold font-tabular leading-none tracking-tight"
              >
                <motion.span key={`h_${liveScore.home}`} initial={{ scale: 1.32 }} animate={{ scale: 1 }}>
                  {liveScore.home}
                </motion.span>
                <span className="text-white/25 text-base sm:text-xl font-semibold">–</span>
                <motion.span key={`a_${liveScore.away}`} initial={{ scale: 1.32 }} animate={{ scale: 1 }}>
                  {liveScore.away}
                </motion.span>
              </div>
              <div className="mt-1 px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/25 font-tabular text-[10px] sm:text-[11px] font-extrabold tracking-wider text-emerald-300">
                {isFinished
                  ? 'FIM DE JOGO'
                  : isHalftimeBreak
                    ? `INT · ${String(Math.floor((halftimeSecondsLeft ?? 0) / 60)).padStart(2, '0')}:${String((halftimeSecondsLeft ?? 0) % 60).padStart(2, '0')}`
                    : extraMin > 0
                      ? `90+${extraMin}'`
                      : `${displayMin}'`}
              </div>
            </div>

            {/* Away Team */}
            <div className="flex flex-col-reverse sm:flex-row items-center sm:justify-end gap-1 sm:gap-3 min-w-0 text-center sm:text-right pr-1">
              <div className="min-w-0 w-full">
                <p className="font-display text-base sm:text-xl font-extrabold leading-tight tracking-tight truncate inline-flex items-center justify-center sm:justify-end gap-1.5 max-w-full">
                  {awayResolved?.pais && (
                    <NationFlag
                      nationality={awayResolved.pais}
                      fallbackFlag={awayResolved.bandeira}
                      size="sm"
                      className="shrink-0"
                    />
                  )}
                  <span className="truncate">{awayClub.nomeCurto}</span>
                </p>
                <p className="hidden md:block text-[11px] text-slate-300/90 font-tabular leading-snug mt-0.5 truncate">
                  {effectiveAway.model !== effectiveAway.posture && (
                    <>
                      <span className="text-slate-300">{effectiveAway.model}</span>
                      <span className="text-white/30"> · </span>
                    </>
                  )}
                  <span>{effectiveAway.posture}</span>
                  <span className="mx-1 text-white/30">·</span>
                  <span className="font-semibold text-white/95" data-testid="away-live-formation">
                    {effectiveAway.formation}
                  </span>
                </p>
              </div>
              <div className="shrink-0">
                <ClubCrest club={awayClub} size={36} />
              </div>
            </div>
          </div>

          {/* Mobile Aligned Strategy Strip (Formation, Posture & Game Model 100% visible without clipping) */}
          <div
            data-testid="mobile-live-strategies"
            className="md:hidden mt-2 pt-2 border-t border-white/10 grid grid-cols-2 gap-3 px-1 text-[11px] leading-tight"
          >
            <div className="min-w-0 text-left space-y-0.5">
              <p className="font-tabular text-white font-semibold">
                <span>{effectiveHome.formation}</span>
                <span className="mx-1 text-white/35">·</span>
                <span className="text-slate-200 font-medium">{effectiveHome.posture}</span>
              </p>
              <p className="text-[10.5px] text-slate-300">{effectiveHome.model}</p>
            </div>
            <div className="min-w-0 text-right space-y-0.5">
              <p className="font-tabular text-white font-semibold">
                <span className="text-slate-200 font-medium">{effectiveAway.posture}</span>
                <span className="mx-1 text-white/35">·</span>
                <span>{effectiveAway.formation}</span>
              </p>
              <p className="text-[10.5px] text-slate-300">{effectiveAway.model}</p>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* FULL-WIDTH CLASSIC FOOTBALL MANAGER 2D TACTICAL ARENA                 */}
      {/* ===================================================================== */}
      <section className="space-y-2 min-w-0">
        {/* 1. Full-Width Top-Down 2D Pitch Stage */}
        <div className="relative w-full max-w-[920px] mx-auto overflow-hidden rounded-xl">
          <PixiMatchPitch
            homeClub={homeClub}
            awayClub={awayClub}
            homePlayers={effectiveHome.onPitch}
            awayPlayers={effectiveAway.onPitch}
            homeFormation={effectiveHome.formation}
            awayFormation={effectiveAway.formation}
            homePosture={effectiveHome.posture}
            awayPosture={effectiveAway.posture}
            homeModel={effectiveHome.model}
            awayModel={effectiveAway.model}
            activeEvent={latestEvent}
            nextEvent={nextEvent}
            eventProgress={playbackCursor.progress}
            visibleEvents={visibleEvents}
            isReplay={false}
            isFinished={isFinished}
            animationMode={effectiveMode}
            cameraMode="fm_full"
          />

          {/* Phase / Added Time Broadcast Bug */}
          <AnimatePresence>
            {phaseBanner && !goalOverlay && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="absolute top-2.5 left-3 z-20 px-3 py-1 rounded bg-[#070E14]/90 text-amber-300 font-display text-xs sm:text-sm font-extrabold tracking-wider shadow-lg border-l-2 border-amber-400 whitespace-nowrap"
              >
                {phaseBanner}
              </motion.div>
            )}
          </AnimatePresence>

          {/* GOAL CELEBRATION OVERLAY */}
          <AnimatePresence>
            {goalOverlay && (
              <motion.div
                key={`goal_${goalOverlay.minute}_${goalOverlay.scorer}`}
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={MOTION_SPRINGS.bounce}
                onClick={() => setGoalOverlay(null)}
                data-testid="goal-celebration-overlay"
                className="absolute inset-0 z-30 flex items-center justify-center bg-black/62 rounded-xl p-3 overflow-hidden cursor-pointer"
              >
                <div className="relative text-center text-white flex flex-col items-center max-w-full px-2">
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden">
                    <LottieCelebration kind="goal" className="w-48 h-48 sm:w-64 sm:h-64" />
                  </div>
                  {goalOverlay.clubId && (
                    <ClubCrest
                      club={state.clubs.find((c) => c.id === goalOverlay.clubId)}
                      size={44}
                    />
                  )}
                  <p className="font-display text-3xl sm:text-5xl font-extrabold text-amber-400 tracking-wider mt-1 drop-shadow">
                    GOOOOL!
                  </p>
                  <p className="font-display text-lg sm:text-2xl font-bold leading-tight max-w-full truncate">
                    {goalOverlay.scorer} · {goalOverlay.minute}'
                  </p>
                  <p className="text-xs text-white/85 truncate">{goalOverlay.clubName}</p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 2. Docked Live Commentary & Compact Playback Bar */}
        <div className="max-w-[1040px] mx-auto space-y-2">
          <div className="rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            {/* Live 1-line commentary synced with pitch */}
            <div
              data-testid="live-narration-below-pitch"
              className="flex items-center gap-2 min-w-0 flex-1"
            >
              <MessageSquareText className="w-4 h-4 text-[var(--club-primary)] shrink-0" />
              {latestEvent && (
                <span className="font-tabular font-bold text-xs text-[var(--club-primary)] shrink-0">
                  {latestEvent.minuto}'{String(latestEvent.segundo ?? 0).padStart(2, '0')}
                </span>
              )}
              <p className="text-xs sm:text-sm font-semibold text-[var(--ink-primary)] truncate">
                {latestEvent?.texto ?? 'Equipes posicionadas em campo aguardando o apito inicial.'}
              </p>
            </div>

            {/* Playback Controls (locked at 1x live sync in online mode; local preview only) */}
            <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0">
              {onlineMode ? (
                <span className="min-h-[34px] px-2.5 rounded-lg bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold font-tabular inline-flex items-center">
                  1x · Ao Vivo
                </span>
              ) : (
                <div className="flex items-center gap-1">
                  {([1, 2, 8] as const).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setLivePlaybackSpeed(spd)}
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold font-tabular ${
                        playbackSpeed === spd
                          ? 'bg-[var(--club-primary)] text-[var(--club-contrast)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              )}

              {!isFinished ? (
                <button
                  type="button"
                  onClick={() => {
                    setGoalOverlay(null);
                    skipLiveMatchToEnd();
                  }}
                  className="min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-[var(--surface-subtle)] hover:bg-black/10 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <FastForward className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{onlineMode ? 'Placar' : 'Fim'}</span>
                  <span className="hidden sm:inline">{onlineMode ? 'Ver resultado agora' : 'Ir ao Fim'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={finishActiveLiveMatch}
                  className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Concluir R{activeFixture.rodada}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column Match Workspace Below Arena: Tactics/Subs + Analytics/Simultaneous */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column (7 cols): Halftime Banner, Post-Match Log, Live Tactics & 2D Subs */}
        <div className="lg:col-span-7 min-w-0 space-y-3">

          {/* 2B. Real-Time 1-Minute Halftime Tactical Break Banner */}
          <AnimatePresence>
            {isHalftimeBreak && (
              <motion.section
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                data-testid="halftime-break-banner"
                className="rounded-2xl bg-amber-50 dark:bg-amber-500/15 border-2 border-amber-500/70 p-3.5 sm:p-4 shadow-md space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-amber-500 text-[#111814] flex items-center justify-center shrink-0">
                      <Clock className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-display text-lg font-extrabold leading-tight text-amber-950 dark:text-amber-200">
                        Intervalo · Pausa Tática
                      </h3>
                      <p className="text-[11px] sm:text-xs text-amber-900/80 dark:text-amber-100/80 leading-snug">
                        Ajuste postura, estilo, formação e substituições antes do 2º tempo.
                      </p>
                    </div>
                  </div>
                  <div
                    data-testid="halftime-countdown"
                    className="px-3 py-1.5 rounded-xl bg-[#0B1F14] text-amber-300 font-display text-2xl font-extrabold font-tabular tracking-wider shrink-0"
                  >
                    {String(Math.floor((halftimeSecondsLeft ?? 0) / 60)).padStart(2, '0')}:
                    {String((halftimeSecondsLeft ?? 0) % 60).padStart(2, '0')}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex-1 h-2 rounded-full bg-amber-900/15 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all duration-1000"
                      style={{ width: `${Math.max(0, Math.min(100, ((halftimeSecondsLeft ?? 0) / 60) * 100))}%` }}
                    />
                  </div>
                  {onlineMode ? (
                    <span className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 whitespace-nowrap shrink-0">
                      2º tempo sincronizado em {halftimeSecondsLeft ?? 0}s
                    </span>
                  ) : (
                    <button
                      type="button"
                      data-testid="resume-second-half-btn"
                      onClick={resumeLiveSecondHalfNow}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold inline-flex items-center gap-1.5 shadow shrink-0 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Iniciar 2º Tempo</span>
                    </button>
                  )}
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          {/* 3. Full-Time Historical Event Log (only shown when match ends, since live commentary is docked right under the 2D pitch) */}
          {isFinished && (
            <section
              data-testid="fulltime-narration-log"
              className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden p-3 max-h-[240px] overflow-y-auto space-y-1.5"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)] px-1 pb-1">
                Lances da Partida ({visibleEvents.length})
              </p>
              {[...visibleEvents]
                .reverse()
                .slice(0, 40)
                .map((ev) => (
                  <div
                    key={ev.id}
                    className={`px-2.5 py-1.5 rounded-lg text-xs border flex items-baseline gap-2 ${
                      ev.tipo === 'goal' || ev.tipo === 'penalty_goal'
                        ? 'bg-amber-400/15 border-amber-500/40 font-semibold'
                        : ev.tipo === 'red_card'
                          ? 'bg-red-500/10 border-red-500/30 font-semibold'
                          : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)]'
                    }`}
                  >
                    <span className="font-tabular font-bold text-[11px] text-[var(--ink-muted)] shrink-0 w-7">
                      {ev.minuto}'
                    </span>
                    <p className="leading-snug text-[var(--ink-primary)] flex-1 min-w-0">{ev.texto}</p>
                    {ev.xg !== undefined && (
                      <span className="font-tabular text-[10px] text-[var(--ink-muted)] shrink-0">
                        xG {ev.xg.toFixed(2)}
                      </span>
                    )}
                  </div>
                ))}
            </section>
          )}

          {/* 4. COMANDOS AO VIVO, ESTILO DE JOGO & FORMAÇÃO 2D PARA SUBSTITUIÇÕES — LOGO ABAIXO */}
          {userSide && userClub && liveUserTeam && !isFinished && (
            <section
              data-testid="live-fast-tactics"
              className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3.5 sm:p-4 space-y-4"
            >
              {/* A. Comandos ao Vivo (Postura — 2x2 Grid matching reference UI) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold inline-flex items-center gap-1.5 leading-tight">
                    <Shield className="w-4 h-4 text-[var(--club-primary)] shrink-0" />
                    <span>Comandos ao Vivo</span>
                  </h2>
                  <span className="text-xs text-[var(--ink-muted)] font-tabular font-semibold">
                    Minuto {displayMin}'
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {LIVE_POSTURE_LIST.map((posture) => {
                    const Icon = POSTURE_ICONS[posture];
                    const isCurrent = liveUserTeam.posture === posture;
                    return (
                      <button
                        key={posture}
                        type="button"
                        onClick={() =>
                          submitLiveMatchCommand(activeFixture.id, {
                            minuto: isHalftimeBreak ? 46 : Math.max(2, displayMin + 1),
                            lado: userSide,
                            tipo: 'tactic',
                            novaPostura: posture,
                            source: 'human',
                          })
                        }
                        title={LIVE_POSTURE_INFO[posture].resumo}
                        className={`min-h-[44px] px-3 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-all ${
                          isCurrent
                            ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500 shadow-sm ring-1 ring-amber-400/50'
                            : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{posture}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* B. Estilo de Jogo (6 styles + Description + Encaixe XX/99) */}
              <div className="rounded-xl bg-amber-50/75 dark:bg-amber-500/10 border border-amber-500/35 p-3 sm:p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="live-game-style-select"
                    className="font-display text-base font-bold text-[var(--ink-primary)]"
                  >
                    Estilo de jogo
                  </label>
                  <span className="text-[11px] font-tabular font-bold text-amber-800 dark:text-amber-300">
                    Encaixe: {userTacticalFit.score}/99
                  </span>
                </div>

                <select
                  id="live-game-style-select"
                  value={liveUserTeam.model}
                  onChange={(e) =>
                    submitLiveMatchCommand(activeFixture.id, {
                      minuto: isHalftimeBreak ? 46 : Math.max(2, displayMin + 1),
                      lado: userSide,
                      tipo: 'tactic',
                      novoModelo: e.target.value as GameModel,
                      source: 'human',
                    })
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--surface-card)] border-2 border-amber-500/60 text-sm font-bold text-[var(--ink-primary)]"
                >
                  {GAME_MODEL_LIST.map((m) => (
                    <option key={m} value={m}>
                      {GAME_MODEL_INFO[m].titulo}
                    </option>
                  ))}
                </select>

                <p className="text-xs text-[var(--ink-secondary)] leading-snug">
                  {getSafeGameModelInfo(liveUserTeam.model).resumo}
                </p>
                <p className="text-[11px] text-[var(--ink-muted)] font-tabular">
                  <strong>{userTacticalFit.label}</strong> · encaixe ruim reduz suas chances em campo.
                </p>
              </div>

              {/* C. 2D Drag-and-Drop Formation Board for Live Substitutions & Position Swaps */}
              <div className="pt-1 border-t border-[var(--border-hairline)]">
                <LiveTacticalSubBoard
                  club={userClub}
                  formation={liveUserTeam.formation}
                  onPitch={liveUserTeam.onPitch}
                  bench={liveUserTeam.bench}
                  subsUsed={liveUserTeam.subsUsed}
                  minute={displayMin}
                  onChangeFormation={(novaFormacao) =>
                    submitLiveMatchCommand(activeFixture.id, {
                      minuto: isHalftimeBreak ? 46 : Math.max(2, displayMin + 1),
                      lado: userSide,
                      tipo: 'tactic',
                      novaFormacao,
                      source: 'human',
                    })
                  }
                  onSubstitute={(playerOutId, playerInId) =>
                    submitLiveMatchCommand(activeFixture.id, {
                      minuto: isHalftimeBreak ? 46 : Math.max(2, displayMin + 1),
                      lado: userSide,
                      tipo: 'substitution',
                      playerOutId,
                      playerInId,
                      source: 'human',
                    })
                  }
                  onSwapPositions={(swapSlotA, swapSlotB) =>
                    submitLiveMatchCommand(activeFixture.id, {
                      minuto: isHalftimeBreak ? 46 : Math.max(2, displayMin + 1),
                      lado: userSide,
                      tipo: 'swap_positions',
                      swapSlotA,
                      swapSlotB,
                      source: 'human',
                    })
                  }
                />
              </div>
            </section>
          )}

          {/* Post-Match Summary Card when finished */}
          {isFinished && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl bg-emerald-950/5 dark:bg-emerald-500/10 border border-emerald-700/25 p-5 space-y-3"
            >
              <h2 className="font-display text-2xl font-extrabold">Resumo Pós-Jogo</h2>
              <div className="grid sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)]">
                  <span className="text-[var(--ink-muted)] block">Melhor em Campo</span>
                  <span className="font-bold text-sm">{result.motmPlayerName}</span>
                  <span className="block font-tabular text-emerald-700 dark:text-emerald-400 font-bold">
                    Nota {result.motmRating}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)]">
                  <span className="text-[var(--ink-muted)] block">Bilheteria ({homeClub.sigla})</span>
                  <span className="font-tabular font-extrabold text-sm">{formatBRL(result.bilheteriaEstimada, true)}</span>
                  <span className="block text-[var(--ink-muted)] font-tabular">
                    {result.publicoPresente.toLocaleString('pt-BR')} torcedores
                    {typeof result.custoManutencaoEstadio === 'number' && result.custoManutencaoEstadio > 0
                      ? ` · Manut.: -${formatBRL(result.custoManutencaoEstadio, true)}`
                      : ''}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)]">
                  <span className="text-[var(--ink-muted)] block">xG Final</span>
                  <span className="font-tabular font-extrabold text-sm">
                    {result.homeStats.xg.toFixed(2)} × {result.awayStats.xg.toFixed(2)}
                  </span>
                  <span className="block text-[var(--ink-muted)]">Impacto aplicado na moral</span>
                </div>
              </div>
            </motion.div>
          )}
        </div>

        {/* Right Column (5 cols): Match Analytics (Stats, Shots, Heatmap, Ratings) & Simultaneous Matches */}
        <div className="lg:col-span-5 min-w-0 space-y-4">
          <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
            <div className="grid grid-cols-4 border-b border-[var(--border-hairline)]">
              {(
                [
                  { id: 'estatisticas', label: 'Stats', short: 'Stats' },
                  { id: 'chutes', label: 'Mapa Chutes', short: 'Chutes' },
                  { id: 'heatmap', label: 'Heatmap', short: 'Mapa' },
                  { id: 'notas', label: 'Notas', short: 'Notas' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAnalysisTab(t.id)}
                  className={`min-h-[42px] px-1 sm:px-2 text-[11px] sm:text-xs font-bold whitespace-nowrap border-b-2 transition-colors text-center ${
                    analysisTab === t.id
                      ? 'border-[var(--club-primary)] text-[var(--club-primary)]'
                      : 'border-transparent text-[var(--ink-muted)]'
                  }`}
                >
                  <span className="sm:hidden">{t.short}</span>
                  <span className="hidden sm:inline">{t.label}</span>
                </button>
              ))}
            </div>

            <div className="p-4 max-h-[390px] overflow-y-auto">
              {/* 1. Live Stats Bars — Strictly derived from occurred events (starts at 0 before first play!) */}
              {analysisTab === 'estatisticas' && liveStats && (
                <div data-testid="live-match-stats" className="space-y-3.5 text-xs">
                  {(
                    [
                      ['Posse de Bola (%)', liveStats.homePosse, liveStats.awayPosse, false],
                      ['Gols Esperados (xG)', liveStats.homeXg, liveStats.awayXg, true],
                      ['Finalizações', liveStats.homeFinalizacoes, liveStats.awayFinalizacoes, false],
                      ['No Gol', liveStats.homeNoGol, liveStats.awayNoGol, false],
                      ['Escanteios', liveStats.homeEscanteios, liveStats.awayEscanteios, false],
                      ['Faltas', liveStats.homeFaltas, liveStats.awayFaltas, false],
                      ['Cartões Amarelos', liveStats.homeAmarelos, liveStats.awayAmarelos, false],
                    ] as const
                  ).map(([label, hVal, aVal, isFloat]) => {
                    const hasData = hVal + aVal > 0;
                    const hPct = hasData ? Math.round((hVal / (hVal + aVal)) * 100) : 50;
                    return (
                      <div key={label} className="space-y-1">
                        <div className="flex justify-between font-tabular font-bold">
                          <span>{isFloat ? hVal.toFixed(2) : hVal}</span>
                          <span className="font-sans text-[var(--ink-muted)] font-medium">{label}</span>
                          <span>{isFloat ? aVal.toFixed(2) : aVal}</span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--surface-subtle)] overflow-hidden flex">
                          {hasData ? (
                            <>
                              <div
                                className="h-full transition-all duration-300"
                                style={{ width: `${hPct}%`, backgroundColor: homeClub.corPrimaria }}
                              />
                              <div
                                className="h-full transition-all duration-300 flex-1"
                                style={{
                                  backgroundColor:
                                    awayClub.corPrimaria === homeClub.corPrimaria ? '#475569' : awayClub.corPrimaria,
                                }}
                              />
                            </>
                          ) : (
                            <div className="h-full w-full bg-[var(--border-hairline)]/60" />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 2. Shot Map SVG — Strictly shows shots that have ALREADY occurred */}
              {analysisTab === 'chutes' && liveStats && (
                <div className="space-y-2">
                  <svg viewBox="0 0 300 180" className="w-full rounded-xl bg-[#166534] border border-emerald-900">
                    <rect x="8" y="8" width="284" height="164" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" />
                    <line x1="150" y1="8" x2="150" y2="172" stroke="rgba(255,255,255,0.45)" strokeWidth="1.2" />
                    <circle cx="150" cy="90" r="22" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="1.2" />
                    {liveStats.visibleShots.map((s, idx) => (
                      <circle
                        key={idx}
                        cx={8 + (s.x / 100) * 284}
                        cy={8 + (s.y / 100) * 164}
                        r={3.5 + s.xg * 11}
                        fill={s.outcome === 'goal' ? '#FACC15' : s.lado === 'home' ? homeClub.corPrimaria : '#38BDF8'}
                        stroke="#FFFFFF"
                        strokeWidth="1.2"
                        opacity={0.9}
                      >
                        <title>{`${s.minuto}' ${s.playerName} (xG ${s.xg} · ${s.outcome})`}</title>
                      </circle>
                    ))}
                  </svg>
                  <p className="text-[11px] text-[var(--ink-muted)] text-center">
                    {liveStats.visibleShots.length === 0
                      ? 'Nenhuma finalização registrada ainda.'
                      : 'Amarelo = Gol · Tamanho proporcional ao xG da finalização'}
                  </p>
                </div>
              )}

              {/* 3. Heatmap SVG — Strictly progressive from 0 at kickoff */}
              {analysisTab === 'heatmap' && liveStats && (
                <div className="space-y-2">
                  <svg viewBox="0 0 300 180" className="w-full rounded-xl bg-[#134E29] border border-emerald-900">
                    <rect x="8" y="8" width="284" height="164" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1" />
                    <line x1="150" y1="8" x2="150" y2="172" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
                    {liveStats.visibleHeatmap.map((pt, idx) => (
                      <circle
                        key={idx}
                        cx={8 + (pt.x / 100) * 284}
                        cy={8 + (pt.y / 100) * 164}
                        r={14}
                        fill={pt.lado === 'home' ? '#F59E0B' : '#38BDF8'}
                        opacity={0.22}
                      />
                    ))}
                  </svg>
                  <p className="text-[11px] text-[var(--ink-muted)] text-center">
                    {liveStats.visibleHeatmap.length === 0
                      ? 'Mapa de calor será gerado conforme os lances acontecerem.'
                      : `Áreas de maior posse: Âmbar (${homeClub.sigla}) · Azul (${awayClub.sigla})`}
                  </p>
                </div>
              )}

              {/* 4. Live Player Ratings — Strictly progressive from occurred plays */}
              {analysisTab === 'notas' && liveStats && (
                <div className="space-y-1.5 text-xs">
                  {Object.keys(liveStats.liveRatings).length === 0 ? (
                    <p className="py-6 text-center text-[var(--ink-muted)]">
                      As notas dos jogadores aparecem conforme os primeiros lances da partida acontecem.
                    </p>
                  ) : (
                    Object.entries(liveStats.liveRatings)
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 14)
                      .map(([pid, rating]) => {
                        const pl =
                          homeSquad.find((p) => p.id === pid) ??
                          awaySquad.find((p) => p.id === pid) ??
                          state.players.find((p) => p.id === pid);
                        if (!pl) return null;
                        return (
                          <div key={pid} className="flex items-center justify-between py-1 border-b border-[var(--border-hairline)] last:border-0">
                            <span className="truncate">
                              <strong>{pl.nome}</strong>{' '}
                              <span className="text-[var(--ink-muted)]">({pl.clubeAtualNome})</span>
                            </span>
                            <span
                              className={`font-tabular font-extrabold px-2 py-0.5 rounded ${
                                rating >= 7.5
                                  ? 'bg-emerald-600 text-white'
                                  : rating >= 6.5
                                    ? 'bg-[var(--surface-subtle)]'
                                    : 'bg-red-500/20 text-red-600'
                              }`}
                            >
                              {rating.toFixed(1)}
                            </span>
                          </div>
                        );
                      })
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Simultaneous Round Matches Switcher */}
          <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 space-y-2.5">
            <h2 className="font-display text-lg font-bold inline-flex items-center gap-1.5">
              <Eye className="w-4 h-4 text-[var(--club-primary)]" />
              <span>
                Outros Jogos Simultâneos (
                {activeFixture.competitionName
                  ? `${activeFixture.competitionName} · ${activeFixture.stageLabel ?? `R${activeFixture.rodada}`}`
                  : `Rodada ${activeFixture.rodada}`}
                )
              </span>
            </h2>
            <div className="grid grid-cols-2 gap-1.5">
              {simultaneousFixtures.map((fx) => {
                const hcResolved = resolveAnyClubAndSquadForLiveMatch(
                  fx.homeClubId,
                  state.clubs,
                  state.players,
                  state.activeCups,
                  state.temporadaAtual
                );
                const acResolved = resolveAnyClubAndSquadForLiveMatch(
                  fx.awayClubId,
                  state.clubs,
                  state.players,
                  state.activeCups,
                  state.temporadaAtual
                );
                const hc = hcResolved?.club;
                const ac = acResolved?.club;
                if (!hc || !ac) return null;
                const active = fx.id === activeFixture.id;
                const fxMeta = liveRoundMeta.fixtures[fx.id];
                let hg = 0;
                let ag = 0;
                if (fx.result && fx.result.events.length > 0) {
                  if (isFinished) {
                    hg = fx.result.homeGoals;
                    ag = fx.result.awayGoals;
                  } else {
                    for (const ev of fx.result.events) {
                      if ((ev.tipo === 'goal' || ev.tipo === 'penalty_goal') && ev.minuto <= displayMin) {
                        if (ev.lado === 'home') hg++;
                        else ag++;
                      }
                    }
                  }
                } else if (fxMeta?.scoreline) {
                  const derived = getScoreAtMinuteFromScoreline(
                    fxMeta.scoreline,
                    displayMin,
                    isFinished
                  );
                  hg = derived.home;
                  ag = derived.away;
                }
                return (
                  <button
                    key={fx.id}
                    type="button"
                    onClick={() => selectObservedFixture(fx.id)}
                    className={`px-2.5 py-2 rounded-lg text-xs flex items-center justify-between border transition-colors ${
                      active
                        ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] border-[var(--club-primary)] font-bold'
                        : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <span>{hc.sigla}</span>
                    <span className="font-tabular font-bold">
                      {hg} × {ag}
                    </span>
                    <span>{ac.sigla}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
