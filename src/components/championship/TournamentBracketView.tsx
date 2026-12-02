import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Award, ChevronLeft, ChevronRight, Trophy } from 'lucide-react';
import {
  Club,
  CompetitionId,
  ContinentalTournamentState,
  KnockoutStageId,
  KnockoutTie,
  Player,
  StandingRow,
  TournamentGroup,
  TournamentParticipant,
} from '../../types/domain';
import { computeTournamentStatsLeaders } from '../../engine/continentalCups';
import { ClubCrest } from '../ui/ClubCrest';
import { NationFlag } from '../ui/NationFlag';
import { LottieCelebration } from '../../motion/components';

export type TournamentMainTab =
  | 'pre_stage'
  | 'grupos'
  | 'playoffs'
  | 'mata_mata'
  | 'estatisticas';

type BracketWindow = 'oitavas_to_final' | 'quartas_to_final' | 'semi_to_final';

interface BracketNodeData {
  id: string;
  label: string;
  homeName: string;
  awayName: string;
  homeParticipant?: TournamentParticipant;
  awayParticipant?: TournamentParticipant;
  homeScore?: string;
  awayScore?: string;
  homeWon: boolean;
  awayWon: boolean;
  isUserTie: boolean;
  isSingleLeg: boolean;
  statusText: string;
  legSummary?: string;
  isPlaceholder?: boolean;
}

const ParticipantCrest: React.FC<{
  participant?: TournamentParticipant;
  clubs: Club[];
  size?: number;
}> = ({ participant, clubs, size = 20 }) => {
  if (!participant) {
    return (
      <span
        style={{ width: size, height: size }}
        className="inline-flex items-center justify-center rounded-full bg-[var(--surface-subtle)] border border-[var(--border-hairline)] text-[9px] font-bold text-[var(--ink-muted)] shrink-0"
      >
        ?
      </span>
    );
  }
  const serieAClub = clubs.find((c) => c.id === participant.id);
  if (serieAClub) {
    return <ClubCrest club={serieAClub} size={size} />;
  }
  return (
    <ClubCrest
      slug={participant.slug}
      name={participant.nomeCurto}
      cor1={participant.corPrimaria}
      cor2={participant.corSecundaria}
      size={size}
    />
  );
};

function tieToBracketNode(
  tie: KnockoutTie,
  participantMap: Map<string, TournamentParticipant>,
  userClubId: string | null
): BracketNodeData {
  const home = participantMap.get(tie.homeClubId);
  const away = participantMap.get(tie.awayClubId);
  const hasLeg1 = tie.leg1HomeGoals !== undefined && tie.leg1AwayGoals !== undefined;
  const hasLeg2 = tie.leg2HomeGoals !== undefined && tie.leg2AwayGoals !== undefined;

  let homeScore: string | undefined;
  let awayScore: string | undefined;

  if (hasLeg1) {
    const aggH = tie.leg1HomeGoals! + (tie.leg2HomeGoals ?? 0);
    const aggA = tie.leg1AwayGoals! + (tie.leg2AwayGoals ?? 0);
    if (tie.penaltisHome !== undefined && tie.penaltisAway !== undefined) {
      homeScore = `${aggH} (${tie.penaltisHome})`;
      awayScore = `${aggA} (${tie.penaltisAway})`;
    } else {
      homeScore = String(aggH);
      awayScore = String(aggA);
    }
  }

  let legSummary: string | undefined;
  if (!tie.isSingleLeg && hasLeg1) {
    legSummary = hasLeg2
      ? `Ida ${tie.leg1HomeGoals}×${tie.leg1AwayGoals} · Volta ${tie.leg2AwayGoals}×${tie.leg2HomeGoals}`
      : `Ida ${tie.leg1HomeGoals}×${tie.leg1AwayGoals}`;
  }

  const statusText =
    tie.status === 'encerrado'
      ? 'Encerrado'
      : tie.status === 'em_andamento'
        ? 'Ida disputada'
        : tie.isSingleLeg
          ? `Rodada ${tie.triggerRoundLeg1}`
          : `R${tie.triggerRoundLeg1} / R${tie.triggerRoundLeg2}`;

  return {
    id: tie.id,
    label: tie.label,
    homeName: home?.nomeCurto ?? tie.homeClubId,
    awayName: away?.nomeCurto ?? tie.awayClubId,
    homeParticipant: home,
    awayParticipant: away,
    homeScore,
    awayScore,
    homeWon: Boolean(tie.winnerClubId && tie.winnerClubId === tie.homeClubId),
    awayWon: Boolean(tie.winnerClubId && tie.winnerClubId === tie.awayClubId),
    isUserTie: Boolean(userClubId && (tie.homeClubId === userClubId || tie.awayClubId === userClubId)),
    isSingleLeg: tie.isSingleLeg,
    statusText,
    legSummary,
  };
}

function buildPlaceholderStageNodes(
  competitionId: CompetitionId,
  stage: 'oitavas' | 'quartas' | 'semifinal' | 'final',
  count: number
): BracketNodeData[] {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const isSingleFinal = true;

  return Array.from({ length: count }).map((_, idx) => {
    let homeName = 'A definir';
    let awayName = 'A definir';
    let statusText = 'A definir';

    if (stage === 'oitavas') {
      if (competitionId === 'libertadores') {
        homeName = `1º Grupo ${letters[idx]}`;
        awayName = `2º Grupo ${letters[(idx + 1) % 8]}`;
        statusText = 'R22 / R24';
      } else if (competitionId === 'sul_americana') {
        homeName = `1º Grupo ${letters[idx]}`;
        awayName = `Venc. Playoff ${idx + 1}`;
        statusText = 'R22 / R24';
      } else {
        homeName = `Venc. 3ª Fase ${idx * 2 + 1}`;
        awayName = `Venc. 3ª Fase ${idx * 2 + 2}`;
        statusText = 'R14 / R17';
      }
    } else if (stage === 'quartas') {
      homeName = `Venc. Oitavas ${idx * 2 + 1}`;
      awayName = `Venc. Oitavas ${idx * 2 + 2}`;
      statusText = competitionId === 'copa_do_brasil' ? 'R23 / R26' : 'R27 / R29';
    } else if (stage === 'semifinal') {
      homeName = `Venc. Quartas ${idx * 2 + 1}`;
      awayName = `Venc. Quartas ${idx * 2 + 2}`;
      statusText = competitionId === 'copa_do_brasil' ? 'R30 / R33' : 'R32 / R34';
    } else {
      homeName = 'Vencedor Semifinal 1';
      awayName = 'Vencedor Semifinal 2';
      statusText =
        competitionId === 'copa_do_brasil'
          ? 'Rodada 35'
          : competitionId === 'sul_americana'
            ? 'Rodada 36'
            : 'Rodada 37';
    }

    return {
      id: `placeholder_${competitionId}_${stage}_${idx}`,
      label: `${stage}_${idx + 1}`,
      homeName,
      awayName,
      homeWon: false,
      awayWon: false,
      isUserTie: false,
      isSingleLeg: stage === 'final' && isSingleFinal,
      statusText,
      isPlaceholder: true,
    };
  });
}

function getClubGroupForm(group: TournamentGroup, clubId: string): Array<'V' | 'E' | 'D'> {
  const played = group.matches
    .filter((m) => m.status === 'encerrado' && (m.homeClubId === clubId || m.awayClubId === clubId))
    .sort((a, b) => a.matchday - b.matchday);

  return played.slice(-5).map((m) => {
    const isHome = m.homeClubId === clubId;
    const gf = isHome ? (m.homeGoals ?? 0) : (m.awayGoals ?? 0);
    const ga = isHome ? (m.awayGoals ?? 0) : (m.homeGoals ?? 0);
    if (gf > ga) return 'V';
    if (gf < ga) return 'D';
    return 'E';
  });
}

const BracketMatchCard: React.FC<{
  node: BracketNodeData;
  clubs: Club[];
  isFinal?: boolean;
}> = ({ node, clubs, isFinal = false }) => {
  return (
    <div
      className={`rounded-xl border transition-colors ${
        node.isUserTie
          ? 'border-[var(--club-accent)] ring-1 ring-[var(--club-accent)]/30 bg-[var(--surface-card)]'
          : isFinal
            ? 'border-amber-500/45 bg-[var(--surface-card)] shadow-sm'
            : 'border-[var(--border-hairline)] bg-[var(--surface-card)]'
      } ${isFinal ? 'p-3' : 'px-2.5 py-2'}`}
    >
      {/* Home Row */}
      <div className="flex items-center justify-between gap-2 min-h-[24px]">
        <div className="flex-1 flex items-center gap-2 min-w-0">
          <ParticipantCrest participant={node.homeParticipant} clubs={clubs} size={18} />
          <span
            className={`flex-1 min-w-0 text-xs truncate ${
              node.isPlaceholder
                ? 'text-[var(--ink-muted)] font-medium'
                : node.homeWon
                  ? 'font-extrabold text-[var(--ink-primary)]'
                  : node.awayWon
                    ? 'font-medium text-[var(--ink-muted)]'
                    : 'font-semibold text-[var(--ink-primary)]'
            }`}
          >
            {node.homeName}
          </span>
          {!node.isPlaceholder && node.homeParticipant && (
            <NationFlag
              nationality={node.homeParticipant.pais}
              fallbackFlag={node.homeParticipant.bandeira}
              size="xs"
              className="shrink-0 ml-auto"
            />
          )}
        </div>
        <span
          className={`font-tabular text-xs shrink-0 min-w-[18px] text-right ${
            node.homeWon
              ? 'font-extrabold text-emerald-600 dark:text-emerald-400'
              : 'font-bold text-[var(--ink-secondary)]'
          }`}
        >
          {node.homeScore ?? ''}
        </span>
      </div>

      {/* Away Row */}
      <div className="flex items-center justify-between gap-2 min-h-[24px] mt-1 pt-1 border-t border-[var(--border-hairline)]/60">
        <div className="flex-1 flex items-center gap-2 min-w-0">
          <ParticipantCrest participant={node.awayParticipant} clubs={clubs} size={18} />
          <span
            className={`flex-1 min-w-0 text-xs truncate ${
              node.isPlaceholder
                ? 'text-[var(--ink-muted)] font-medium'
                : node.awayWon
                  ? 'font-extrabold text-[var(--ink-primary)]'
                  : node.homeWon
                    ? 'font-medium text-[var(--ink-muted)]'
                    : 'font-semibold text-[var(--ink-primary)]'
            }`}
          >
            {node.awayName}
          </span>
          {!node.isPlaceholder && node.awayParticipant && (
            <NationFlag
              nationality={node.awayParticipant.pais}
              fallbackFlag={node.awayParticipant.bandeira}
              size="xs"
              className="shrink-0 ml-auto"
            />
          )}
        </div>
        <span
          className={`font-tabular text-xs shrink-0 min-w-[18px] text-right ${
            node.awayWon
              ? 'font-extrabold text-emerald-600 dark:text-emerald-400'
              : 'font-bold text-[var(--ink-secondary)]'
          }`}
        >
          {node.awayScore ?? ''}
        </span>
      </div>

      {/* Consistent Footer Info (Leg breakdown, round, or Final gold marker) */}
      <div className="mt-1.5 pt-1 border-t border-[var(--border-hairline)]/50 flex items-center justify-between gap-1.5 text-[10px] font-tabular text-[var(--ink-muted)]">
        <span className="truncate">{node.legSummary ?? node.statusText}</span>
        {isFinal && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 font-extrabold uppercase tracking-wider shrink-0">
            Final
          </span>
        )}
      </div>
    </div>
  );
};

interface BracketColumnSpec {
  id: 'oitavas' | 'quartas' | 'semifinal' | 'final';
  title: string;
  nodes: BracketNodeData[];
}

const ConnectedBracketTree: React.FC<{
  columns: BracketColumnSpec[];
  clubs: Club[];
}> = ({ columns, clubs }) => {
  // Each pair in column i feeds into 1 node in column i+1.
  // Using flexbox space-around across equal-height columns aligns parent nodes dead-center between their two feeder nodes!
  const firstColCount = columns[0]?.nodes.length ?? 4;
  const minHeightPx = firstColCount >= 8 ? 780 : firstColCount >= 4 ? 420 : 220;
  const isFourCols = columns.length >= 4;

  return (
    <div className="overflow-x-auto pb-2">
      <div
        className={`flex items-stretch gap-0 ${isFourCols ? 'min-w-[680px]' : 'min-w-[540px]'}`}
        style={{ minHeight: `${minHeightPx}px` }}
      >
        {columns.map((col, colIdx) => {
          const isFinalCol = col.id === 'final';
          const isLastCol = colIdx === columns.length - 1;
          const nextCol = columns[colIdx + 1];
          const hasPairConnectors = !isLastCol && nextCol && col.nodes.length === nextCol.nodes.length * 2;

          return (
            <React.Fragment key={col.id}>
              {/* Stage Column */}
              <div className={`flex-1 ${isFourCols ? 'min-w-[152px]' : 'min-w-[175px]'} flex flex-col`}>
                <div className="text-center pb-2.5 mb-2 border-b border-[var(--border-hairline)]">
                  <span className="text-[11px] font-extrabold text-[var(--ink-secondary)]">
                    {col.title}
                  </span>
                </div>

                <div
                  className={`flex-1 flex flex-col justify-around gap-2.5 px-1 ${
                    isFinalCol
                      ? 'rounded-2xl bg-[var(--surface-subtle)]/55 border border-[var(--border-hairline)] p-2.5'
                      : ''
                  }`}
                >
                  {col.nodes.map((node) => (
                    <div key={node.id} className="my-auto">
                      <BracketMatchCard node={node} clubs={clubs} isFinal={isFinalCol} />
                    </div>
                  ))}
                </div>
              </div>

              {/* Orthogonal Connector Column linking pairs from colIdx -> colIdx + 1 */}
              {hasPairConnectors && (
                <div className={`${isFourCols ? 'w-5' : 'w-7'} shrink-0 flex flex-col pt-[33px]`}>
                  <div className="flex-1 flex flex-col justify-around">
                    {Array.from({ length: nextCol.nodes.length }).map((_, pairIdx) => (
                      <div key={pairIdx} className="flex-1 flex items-center">
                        <div className="w-1/2 h-1/2 border-y border-r border-[var(--border-hairline)] rounded-r-sm" />
                        <div className="w-1/2 border-t border-[var(--border-hairline)]" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

export interface TournamentBracketViewProps {
  competitionId: Exclude<CompetitionId, 'brasileirao'>;
  temporadaAtual: number;
  rodadaAtual: number;
  tourney: ContinentalTournamentState | null;
  clubs: Club[];
  players: Player[];
  standings: StandingRow[];
  userClubId: string | null;
  previousChampionName?: string;
  onInspectClub: (clubId: string) => void;
}

export const TournamentBracketView: React.FC<TournamentBracketViewProps> = ({
  competitionId,
  temporadaAtual,
  rodadaAtual,
  tourney,
  clubs,
  players,
  standings,
  userClubId,
  previousChampionName,
  onInspectClub,
}) => {
  const hasGroups = competitionId === 'libertadores' || competitionId === 'sul_americana';
  const hasPreStage = competitionId === 'libertadores' || competitionId === 'copa_do_brasil';
  const hasPlayoffs = competitionId === 'sul_americana';

  const defaultTab: TournamentMainTab =
    competitionId === 'copa_do_brasil' ? 'mata_mata' : 'grupos';

  const [activeTab, setActiveTab] = useState<TournamentMainTab>(defaultTab);
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>('ALL');
  const [bracketWindow, setBracketWindow] = useState<BracketWindow>('oitavas_to_final');
  const [leftMatchMode, setLeftMatchMode] = useState<'fase' | 'grupo'>('fase');
  const [selectedMatchStage, setSelectedMatchStage] = useState<string>(
    competitionId === 'copa_do_brasil' ? 'terceira_fase' : 'group_1'
  );

  // Keep valid tab when user switches between Libertadores, Copa do Brasil, and Sul-Americana
  const effectiveTab: TournamentMainTab = useMemo(() => {
    if (activeTab === 'grupos' && !hasGroups) return 'mata_mata';
    if (activeTab === 'pre_stage' && !hasPreStage) return hasGroups ? 'grupos' : 'mata_mata';
    if (activeTab === 'playoffs' && !hasPlayoffs) return hasGroups ? 'grupos' : 'mata_mata';
    return activeTab;
  }, [activeTab, hasGroups, hasPreStage, hasPlayoffs]);

  const participantMap = useMemo(
    () => new Map((tourney?.participants ?? []).map((p) => [p.id, p])),
    [tourney?.participants]
  );

  const statsLeaders = useMemo(
    () => (tourney ? computeTournamentStatsLeaders(tourney, players) : null),
    [tourney, players]
  );

  const compMeta = useMemo(() => {
    if (competitionId === 'libertadores') {
      return {
        nome: 'CONMEBOL Libertadores',
        regiao: 'América do Sul',
        logoUrl: '/assets/libertadores-logo.png',
        preStageTabLabel: 'Pré-Libertadores',
        startLabel: 'Pré-Lib (R1)',
        endLabel: 'Final Única (R37)',
      };
    }
    if (competitionId === 'sul_americana') {
      return {
        nome: 'Copa Sul-Americana',
        regiao: 'América do Sul',
        logoUrl: '/assets/sul-americana-logo.png',
        preStageTabLabel: 'Playoffs (2º × 3º Lib)',
        startLabel: 'Grupos (R4)',
        endLabel: 'Final Única (R36)',
      };
    }
    return {
      nome: 'Copa do Brasil',
      regiao: 'Brasil',
      logoUrl: '/assets/copa-do-brasil-logo.png',
      preStageTabLabel: '3ª Fase (Pré-Oitavas)',
      startLabel: '3ª Fase (R5)',
      endLabel: 'Final Única (R35)',
    };
  }, [competitionId]);

  // Build Knockout Bracket columns (Oitavas -> Quartas -> Semifinais -> Final)
  const bracketColumns = useMemo<BracketColumnSpec[]>(() => {
    const getStageNodes = (stage: 'oitavas' | 'quartas' | 'semifinal' | 'final', count: number) => {
      const ties = (tourney?.knockoutTies ?? []).filter((t) => t.stage === stage);
      if (ties.length === count) {
        return ties.map((t) => tieToBracketNode(t, participantMap, userClubId));
      }
      return buildPlaceholderStageNodes(competitionId, stage, count);
    };

    const oitavasCol: BracketColumnSpec = {
      id: 'oitavas',
      title: 'Oitavas de Final',
      nodes: getStageNodes('oitavas', 8),
    };
    const quartasCol: BracketColumnSpec = {
      id: 'quartas',
      title: 'Quartas de Final',
      nodes: getStageNodes('quartas', 4),
    };
    const semiCol: BracketColumnSpec = {
      id: 'semifinal',
      title: 'Semifinais',
      nodes: getStageNodes('semifinal', 2),
    };
    const finalCol: BracketColumnSpec = {
      id: 'final',
      title: 'Final',
      nodes: getStageNodes('final', 1),
    };

    if (bracketWindow === 'quartas_to_final') {
      return [quartasCol, semiCol, finalCol];
    }
    if (bracketWindow === 'semi_to_final') {
      return [semiCol, finalCol];
    }
    return [oitavasCol, quartasCol, semiCol, finalCol];
  }, [tourney?.knockoutTies, participantMap, userClubId, competitionId, bracketWindow]);

  const preStageTies = useMemo(() => {
    if (!tourney) return [];
    if (competitionId === 'libertadores') return tourney.preStageTies ?? [];
    if (competitionId === 'copa_do_brasil') {
      return tourney.knockoutTies.filter((t) => t.stage === 'terceira_fase');
    }
    return [];
  }, [tourney, competitionId]);

  const sulaPlayoffTies = useMemo(() => {
    if (!tourney || competitionId !== 'sul_americana') return [];
    return tourney.knockoutTies.filter((t) => t.stage === 'playoffs_oitavas');
  }, [tourney, competitionId]);

  // Left Sidebar: Featured Match (User's next/latest match or Tournament Final/Headline)
  const featuredMatch = useMemo(() => {
    if (!tourney) return null;
    const allTies = [...(tourney.preStageTies ?? []), ...tourney.knockoutTies];
    // 1. User's latest knockout tie
    if (userClubId) {
      const userTies = allTies.filter(
        (t) => t.homeClubId === userClubId || t.awayClubId === userClubId
      );
      if (userTies.length > 0) {
        const latest = userTies[userTies.length - 1];
        return tieToBracketNode(latest, participantMap, userClubId);
      }
      // 2. User's next unplayed or latest played group match
      if (tourney.groups) {
        const userGroupMatches = tourney.groups
          .flatMap((g) =>
            g.matches
              .filter((m) => m.homeClubId === userClubId || m.awayClubId === userClubId)
              .map((m) => ({ g, m }))
          )
          .sort((a, b) => a.m.matchday - b.m.matchday);
        const target =
          userGroupMatches.find((item) => item.m.status !== 'encerrado') ??
          userGroupMatches[userGroupMatches.length - 1];
        if (target) {
          const h = participantMap.get(target.m.homeClubId);
          const a = participantMap.get(target.m.awayClubId);
          return {
            id: target.m.id,
            label: `${target.g.nome} · Rodada ${target.m.matchday}/6`,
            homeName: h?.nomeCurto ?? target.m.homeClubId,
            awayName: a?.nomeCurto ?? target.m.awayClubId,
            homeParticipant: h,
            awayParticipant: a,
            homeScore:
              target.m.homeGoals !== undefined ? String(target.m.homeGoals) : undefined,
            awayScore:
              target.m.awayGoals !== undefined ? String(target.m.awayGoals) : undefined,
            homeWon:
              target.m.homeGoals !== undefined &&
              target.m.awayGoals !== undefined &&
              target.m.homeGoals > target.m.awayGoals,
            awayWon:
              target.m.homeGoals !== undefined &&
              target.m.awayGoals !== undefined &&
              target.m.awayGoals > target.m.homeGoals,
            isUserTie: true,
            isSingleLeg: true,
            statusText:
              target.m.status === 'encerrado'
                ? 'Encerrado'
                : `Rodada ${target.m.triggerRound}`,
          } as BracketNodeData;
        }
      }
    }
    // 3. Fallback: Tournament Final or latest knockout tie
    const finalTie = tourney.knockoutTies.find((t) => t.stage === 'final');
    if (finalTie) return tieToBracketNode(finalTie, participantMap, userClubId);
    if (allTies.length > 0) {
      return tieToBracketNode(allTies[allTies.length - 1], participantMap, userClubId);
    }
    const firstGrp = tourney.groups?.[0];
    const firstMatch = firstGrp?.matches[0];
    if (firstGrp && firstMatch) {
      const h = participantMap.get(firstMatch.homeClubId);
      const a = participantMap.get(firstMatch.awayClubId);
      return {
        id: firstMatch.id,
        label: `${firstGrp.nome} · Rodada ${firstMatch.matchday}/6`,
        homeName: h?.nomeCurto ?? firstMatch.homeClubId,
        awayName: a?.nomeCurto ?? firstMatch.awayClubId,
        homeParticipant: h,
        awayParticipant: a,
        homeScore: firstMatch.homeGoals !== undefined ? String(firstMatch.homeGoals) : undefined,
        awayScore: firstMatch.awayGoals !== undefined ? String(firstMatch.awayGoals) : undefined,
        homeWon: false,
        awayWon: false,
        isUserTie: false,
        isSingleLeg: true,
        statusText:
          firstMatch.status === 'encerrado' ? 'Encerrado' : `Rodada ${firstMatch.triggerRound}`,
      } as BracketNodeData;
    }
    return null;
  }, [tourney, userClubId, participantMap]);

  // Left Sidebar: Stage options for "Partidas" list
  const leftStageOptions = useMemo<Array<{ id: string; label: string }>>(() => {
    const opts: Array<{ id: string; label: string }> = [];
    if (competitionId === 'libertadores') {
      opts.push({ id: 'pre_libertadores', label: 'Pré-Libertadores' });
      for (let md = 1; md <= 6; md++) opts.push({ id: `group_${md}`, label: `Grupos · Rodada ${md}` });
    } else if (competitionId === 'sul_americana') {
      for (let md = 1; md <= 6; md++) opts.push({ id: `group_${md}`, label: `Grupos · Rodada ${md}` });
      opts.push({ id: 'playoffs_oitavas', label: 'Playoffs (2º × 3º Lib)' });
    } else {
      opts.push({ id: 'terceira_fase', label: '3ª Fase (Pré-Oitavas)' });
    }
    opts.push(
      { id: 'oitavas', label: 'Oitavas de Final' },
      { id: 'quartas', label: 'Quartas de Final' },
      { id: 'semifinal', label: 'Semifinais' },
      { id: 'final', label: 'Final' }
    );
    return opts;
  }, [competitionId]);

  const effectiveLeftStage = leftStageOptions.some((o) => o.id === selectedMatchStage)
    ? selectedMatchStage
    : leftStageOptions[0].id;

  const leftStageMatches = useMemo<BracketNodeData[]>(() => {
    if (!tourney) return [];

    if (leftMatchMode === 'grupo' && tourney.groups && tourney.groups.length > 0) {
      const grp =
        tourney.groups.find((g) => g.id === selectedGroupFilter) ?? tourney.groups[0];
      return grp.matches.map((m) => {
        const h = participantMap.get(m.homeClubId);
        const a = participantMap.get(m.awayClubId);
        return {
          id: m.id,
          label: `${grp.nome} · R${m.matchday}`,
          homeName: h?.nomeCurto ?? m.homeClubId,
          awayName: a?.nomeCurto ?? m.awayClubId,
          homeParticipant: h,
          awayParticipant: a,
          homeScore: m.homeGoals !== undefined ? String(m.homeGoals) : undefined,
          awayScore: m.awayGoals !== undefined ? String(m.awayGoals) : undefined,
          homeWon: m.homeGoals !== undefined && m.awayGoals !== undefined && m.homeGoals > m.awayGoals,
          awayWon: m.homeGoals !== undefined && m.awayGoals !== undefined && m.awayGoals > m.homeGoals,
          isUserTie: Boolean(userClubId && (m.homeClubId === userClubId || m.awayClubId === userClubId)),
          isSingleLeg: true,
          statusText: m.status === 'encerrado' ? 'Encerrado' : `Rod. ${m.triggerRound}`,
        };
      });
    }

    if (effectiveLeftStage.startsWith('group_') && tourney.groups) {
      const md = Number(effectiveLeftStage.replace('group_', ''));
      return tourney.groups.flatMap((g) =>
        g.matches
          .filter((m) => m.matchday === md)
          .map((m) => {
            const h = participantMap.get(m.homeClubId);
            const a = participantMap.get(m.awayClubId);
            return {
              id: m.id,
              label: g.nome,
              homeName: h?.nomeCurto ?? m.homeClubId,
              awayName: a?.nomeCurto ?? m.awayClubId,
              homeParticipant: h,
              awayParticipant: a,
              homeScore: m.homeGoals !== undefined ? String(m.homeGoals) : undefined,
              awayScore: m.awayGoals !== undefined ? String(m.awayGoals) : undefined,
              homeWon:
                m.homeGoals !== undefined && m.awayGoals !== undefined && m.homeGoals > m.awayGoals,
              awayWon:
                m.homeGoals !== undefined && m.awayGoals !== undefined && m.awayGoals > m.homeGoals,
              isUserTie: Boolean(
                userClubId && (m.homeClubId === userClubId || m.awayClubId === userClubId)
              ),
              isSingleLeg: true,
              statusText: m.status === 'encerrado' ? 'Encerrado' : `Rod. ${m.triggerRound}`,
            };
          })
      );
    }

    if (effectiveLeftStage === 'pre_libertadores') {
      return (tourney.preStageTies ?? []).map((t) => tieToBracketNode(t, participantMap, userClubId));
    }

    const stageId = effectiveLeftStage as KnockoutStageId;
    return tourney.knockoutTies
      .filter((t) => t.stage === stageId)
      .map((t) => tieToBracketNode(t, participantMap, userClubId));
  }, [tourney, leftMatchMode, selectedGroupFilter, effectiveLeftStage, participantMap, userClubId]);

  const progressPct = Math.max(4, Math.min(100, Math.round((rodadaAtual / 37) * 100)));

  const qualifiedBrazilianRows = useMemo(() => {
    if (competitionId === 'libertadores') return standings.slice(0, 6);
    if (competitionId === 'sul_americana') return standings.slice(6, 12);
    return standings;
  }, [competitionId, standings]);

  const tabsList: Array<{ id: TournamentMainTab; label: string }> = useMemo(() => {
    const list: Array<{ id: TournamentMainTab; label: string }> = [];
    if (competitionId === 'libertadores') {
      list.push(
        { id: 'pre_stage', label: 'Pré-Libertadores' },
        { id: 'grupos', label: 'Fase de Grupos' },
        { id: 'mata_mata', label: 'Mata-Mata' },
        { id: 'estatisticas', label: 'Artilharia & Assistências' }
      );
    } else if (competitionId === 'sul_americana') {
      list.push(
        { id: 'grupos', label: 'Fase de Grupos' },
        { id: 'playoffs', label: 'Playoffs (2º × 3º Lib)' },
        { id: 'mata_mata', label: 'Mata-Mata' },
        { id: 'estatisticas', label: 'Artilharia & Assistências' }
      );
    } else {
      list.push(
        { id: 'pre_stage', label: '3ª Fase (Pré-Oitavas)' },
        { id: 'mata_mata', label: 'Mata-Mata' },
        { id: 'estatisticas', label: 'Artilharia & Assistências' }
      );
    }
    return list;
  }, [competitionId]);

  const stageIdx = leftStageOptions.findIndex((o) => o.id === effectiveLeftStage);
  const championParticipant = tourney?.campeaoClubId
    ? participantMap.get(tourney.campeaoClubId)
    : undefined;

  return (
    <div className="space-y-4">
      {/* ==================== TOP COMPETITION BANNER + TIMELINE PROGRESS ==================== */}
      <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-14 h-16 rounded-xl bg-white border border-black/10 p-1.5 flex items-center justify-center shrink-0">
              <img
                src={compMeta.logoUrl}
                alt={compMeta.nome}
                className="w-full h-full object-contain block"
              />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold leading-tight truncate">
                {compMeta.nome} {temporadaAtual}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)] mt-1">
                <span>{compMeta.regiao}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[var(--ink-primary)]">
                  {tourney ? tourney.faseAtualLabel : `Estreia na Temporada ${temporadaAtual + 1}`}
                </span>
              </div>
            </div>
          </div>

          {(tourney?.campeaoNome || previousChampionName) && (
            <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border-hairline)] self-start sm:self-center shrink-0">
              {championParticipant && (
                <ParticipantCrest participant={championParticipant} clubs={clubs} size={26} />
              )}
              <div>
                <p className="text-[10px] font-bold text-[var(--ink-muted)]">
                  {tourney?.campeaoNome ? `Campeão ${temporadaAtual}` : 'Atual Campeão'}
                </p>
                <p className="text-xs font-extrabold text-[var(--ink-primary)] flex items-center gap-1.5">
                  <span>{tourney?.campeaoNome ?? previousChampionName}</span>
                  <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Season Progress Track */}
        <div className="space-y-1.5">
          <div className="h-1.5 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--club-primary)] transition-all duration-300"
              style={{ width: `${tourney ? progressPct : 6}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-tabular text-[var(--ink-muted)] font-semibold">
            <span>{compMeta.startLabel}</span>
            <span>
              {tourney
                ? `Rodada ${rodadaAtual} de 38`
                : `Classificação em andamento no Brasileirão ${temporadaAtual}`}
            </span>
            <span>{compMeta.endLabel}</span>
          </div>
        </div>
      </div>

      {/* Champion Celebration Banner */}
      {tourney?.campeaoClubId && (
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          className="relative rounded-2xl overflow-hidden border border-amber-400/70 bg-gradient-to-r from-[#0F2419] via-[#152F21] to-[#0F2419] text-white p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4"
        >
          <div className="flex items-center gap-4">
            <div className="relative w-14 h-16 rounded-xl bg-white p-1.5 border border-amber-300 shrink-0 flex items-center justify-center">
              <img src={tourney.logoUrl} alt={tourney.nome} className="w-full h-full object-contain block" />
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <LottieCelebration kind="trophy" className="w-20 h-20" />
              </div>
            </div>
            <div>
              <p className="text-[11px] font-bold text-amber-300">
                Campeão Oficial · Temporada {tourney.temporada}
              </p>
              <div className="flex items-center gap-2 mt-0.5">
                <ParticipantCrest participant={championParticipant} clubs={clubs} size={28} />
                <h3 className="font-display text-2xl font-extrabold">{tourney.campeaoNome}</h3>
              </div>
              {tourney.viceNome && (
                <p className="text-xs text-white/75 mt-0.5">Vice-campeão: {tourney.viceNome}</p>
              )}
            </div>
          </div>
        </motion.div>
      )}

      {/* ==================== MAIN TWO-COLUMN SOFASCORE-STYLE LAYOUT ==================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (4 cols): Featured Match + Matches by Round/Group */}
        <div className="lg:col-span-4 space-y-4">
          {/* Featured Match Card */}
          <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 space-y-3">
            <h3 className="font-display text-sm font-extrabold text-center text-[var(--ink-secondary)]">
              Destaque
            </h3>

            {featuredMatch ? (
              <div className="space-y-3">
                <div className="grid grid-cols-3 items-center gap-2 text-center">
                  <div className="flex flex-col items-center gap-1.5 min-w-0">
                    <ParticipantCrest
                      participant={featuredMatch.homeParticipant}
                      clubs={clubs}
                      size={36}
                    />
                    <span className="text-xs font-bold truncate w-full">
                      {featuredMatch.homeName}
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    <p className="font-display text-xl font-extrabold font-tabular">
                      {featuredMatch.homeScore !== undefined && featuredMatch.awayScore !== undefined
                        ? `${featuredMatch.homeScore} - ${featuredMatch.awayScore}`
                        : 'VS'}
                    </p>
                    <p className="text-[11px] font-semibold text-[var(--ink-muted)] font-tabular">
                      {featuredMatch.statusText}
                    </p>
                  </div>

                  <div className="flex flex-col items-center gap-1.5 min-w-0">
                    <ParticipantCrest
                      participant={featuredMatch.awayParticipant}
                      clubs={clubs}
                      size={36}
                    />
                    <span className="text-xs font-bold truncate w-full">
                      {featuredMatch.awayName}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-center text-[var(--ink-muted)] pt-2 border-t border-[var(--border-hairline)]">
                  {featuredMatch.label}
                </p>
              </div>
            ) : (
              <div className="py-5 text-center space-y-1.5">
                <p className="text-xs font-bold text-[var(--ink-primary)]">
                  Vagas definidas no Brasileirão {temporadaAtual}
                </p>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  Ao finalizar a Rodada 38, os grupos e confrontos de {compMeta.nome} são sorteados
                  automaticamente para todos os participantes.
                </p>
              </div>
            )}
          </div>

          {/* Matches Browser Card */}
          <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-extrabold">Partidas</h3>
              {hasGroups && tourney && (
                <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-hairline)]">
                  <button
                    type="button"
                    onClick={() => setLeftMatchMode('fase')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                      leftMatchMode === 'fase'
                        ? 'bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-2xs'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    Por Fase
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLeftMatchMode('grupo');
                      if (selectedGroupFilter === 'ALL' && tourney.groups?.[0]) {
                        setSelectedGroupFilter(tourney.groups[0].id);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                      leftMatchMode === 'grupo'
                        ? 'bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-2xs'
                        : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    Por Grupo
                  </button>
                </div>
              )}
            </div>

            {tourney ? (
              <>
                {/* Stage / Group Selector with < > arrows */}
                {leftMatchMode === 'fase' ? (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={stageIdx <= 0}
                      onClick={() =>
                        stageIdx > 0 && setSelectedMatchStage(leftStageOptions[stageIdx - 1].id)
                      }
                      aria-label="Fase anterior"
                      className="min-h-[34px] w-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <select
                      aria-label="Selecionar fase das partidas"
                      value={effectiveLeftStage}
                      onChange={(e) => setSelectedMatchStage(e.target.value)}
                      className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-hairline)] text-xs font-bold text-center"
                    >
                      {leftStageOptions.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={stageIdx >= leftStageOptions.length - 1}
                      onClick={() =>
                        stageIdx < leftStageOptions.length - 1 &&
                        setSelectedMatchStage(leftStageOptions[stageIdx + 1].id)
                      }
                      aria-label="Próxima fase"
                      className="min-h-[34px] w-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  tourney.groups && (
                    <div className="flex flex-wrap gap-1">
                      {tourney.groups.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => setSelectedGroupFilter(g.id)}
                          className={`min-h-[30px] px-2.5 rounded-lg text-xs font-bold cursor-pointer ${
                            selectedGroupFilter === g.id
                              ? 'bg-[var(--club-primary)] text-[var(--club-contrast)]'
                              : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)]'
                          }`}
                        >
                          {g.nome.replace('Grupo ', '')}
                        </button>
                      ))}
                    </div>
                  )
                )}

                {/* Fixtures list */}
                {leftStageMatches.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                    Confrontos desta fase serão definidos após a conclusão da etapa anterior.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)] max-h-[460px] overflow-y-auto pr-1">
                    {leftStageMatches.map((m) => (
                      <div
                        key={m.id}
                        className={`py-2.5 flex items-center justify-between gap-2.5 text-xs ${
                          m.isUserTie ? 'bg-[var(--surface-subtle)]/70 -mx-2 px-2 rounded-lg' : ''
                        }`}
                      >
                        <div className="w-[68px] shrink-0 text-[10px] font-tabular text-[var(--ink-muted)] font-semibold">
                          <span className="block">{m.statusText}</span>
                          <span className="block truncate opacity-80">
                            {m.label.replace(' (Pré-Oitavas)', '').replace(' · Chave ', ' #')}
                          </span>
                        </div>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <ParticipantCrest participant={m.homeParticipant} clubs={clubs} size={16} />
                              <span
                                className={`truncate ${
                                  m.homeWon ? 'font-extrabold' : 'font-medium'
                                }`}
                              >
                                {m.homeName}
                              </span>
                            </div>
                            <span className="font-tabular font-bold shrink-0">
                              {m.homeScore ?? '-'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <ParticipantCrest participant={m.awayParticipant} clubs={clubs} size={16} />
                              <span
                                className={`truncate ${
                                  m.awayWon ? 'font-extrabold' : 'font-medium'
                                }`}
                              >
                                {m.awayName}
                              </span>
                            </div>
                            <span className="font-tabular font-bold shrink-0">
                              {m.awayScore ?? '-'}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              /* Season 1 Preview: Brazilian qualifiers list in left panel */
              <div className="space-y-2 max-h-[440px] overflow-y-auto pr-1">
                <p className="text-[11px] text-[var(--ink-muted)]">
                  Clubes da Série A atualmente na zona de classificação ({temporadaAtual}):
                </p>
                {qualifiedBrazilianRows.map((row) => {
                  const pos = standings.findIndex((r) => r.clubId === row.clubId) + 1;
                  const club = clubs.find((c) => c.id === row.clubId);
                  const phaseHint =
                    competitionId === 'libertadores'
                      ? pos <= 4
                        ? 'Grupos'
                        : 'Pré-Lib'
                      : competitionId === 'sul_americana'
                        ? 'Grupos'
                        : '3ª Fase';
                  return (
                    <button
                      key={row.clubId}
                      type="button"
                      onClick={() => onInspectClub(row.clubId)}
                      className="w-full py-2 px-2.5 rounded-xl bg-[var(--surface-subtle)]/55 border border-[var(--border-hairline)] flex items-center justify-between gap-2 text-left hover:border-[var(--club-accent)] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-tabular text-[11px] font-extrabold text-[var(--ink-muted)] w-5">
                          {pos}º
                        </span>
                        {club && <ClubCrest club={club} size={20} />}
                        <span className="text-xs font-bold truncate">{row.clubName}</span>
                      </div>
                      <span className="text-[11px] font-semibold text-[var(--ink-secondary)] shrink-0">
                        {phaseHint}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (8 cols): Underline Stage Tabs + Groups / Preliminary / Bracket Tree / Stats */}
        <div className="lg:col-span-8 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
          {/* Sofascore-style Underline Tab Navigation */}
          <div className="border-b border-[var(--border-hairline)] px-4 flex items-center gap-1 overflow-x-auto">
            {tabsList.map((t) => {
              const isActive = effectiveTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`relative min-h-[46px] px-4 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[var(--club-accent)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {t.label}
                  {isActive && (
                    <span className="absolute left-2 right-2 bottom-0 h-[3px] rounded-t-full bg-[var(--club-accent)]" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="p-4 sm:p-5 space-y-5">
            {/* ==================== TAB 1: PRÉ-QUALIFICAÇÃO (Pré-Lib ou 3ª Fase Copa do Brasil) ==================== */}
            {effectiveTab === 'pre_stage' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
                  <div>
                    <h3 className="font-display text-lg font-extrabold">
                      {competitionId === 'libertadores'
                        ? 'Pré-Libertadores · Fase Preliminar (Ida e Volta)'
                        : '3ª Fase · Pré-Oitavas da Copa do Brasil (32 Clubes)'}
                    </h3>
                    <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                      {competitionId === 'libertadores'
                        ? '5º e 6º do Brasileirão + 6 clubes sul-americanos disputam 4 vagas na Fase de Grupos (Rodadas 1 e 2).'
                        : 'Todos os 20 clubes da Série A + 12 clubes nacionais disputam 16 vagas nas Oitavas de Final (Rodadas 5 e 8).'}
                    </p>
                  </div>
                </div>

                {preStageTies.length > 0 ? (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {preStageTies.map((tie) => (
                      <BracketMatchCard
                        key={tie.id}
                        node={tieToBracketNode(tie, participantMap, userClubId)}
                        clubs={clubs}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {Array.from({ length: competitionId === 'libertadores' ? 4 : 8 }).map(
                      (_, idx) => (
                        <BracketMatchCard
                          key={idx}
                          node={{
                            id: `pre_ph_${idx}`,
                            label:
                              competitionId === 'libertadores'
                                ? `Pré-Libertadores · Chave ${idx + 1}`
                                : `3ª Fase · Chave ${idx + 1}`,
                            homeName:
                              competitionId === 'libertadores' && idx < 2
                                ? `${idx + 5}º do Brasileirão (${standings[idx + 4]?.clubName ?? 'A definir'})`
                                : competitionId === 'copa_do_brasil'
                                  ? standings[idx]?.clubName ?? `Série A #${idx + 1}`
                                  : `Clube Sul-Americano ${idx + 1}`,
                            awayName:
                              competitionId === 'libertadores'
                                ? `Classificado CONMEBOL ${idx + 1}`
                                : `Clube Nacional / Série A`,
                            homeWon: false,
                            awayWon: false,
                            isUserTie: false,
                            isSingleLeg: false,
                            statusText:
                              competitionId === 'libertadores'
                                ? 'Rodadas 1 e 2 (Temp. 2027)'
                                : 'Rodadas 5 e 8 (Temp. 2027)',
                            isPlaceholder: true,
                          }}
                          clubs={clubs}
                        />
                      )
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ==================== TAB 2: PLAYOFFS SUL-AMERICANA (2º SULA × 3º LIB) ==================== */}
            {effectiveTab === 'playoffs' && competitionId === 'sul_americana' && (
              <div className="space-y-4">
                <div className="pb-2.5 border-b border-[var(--border-hairline)]">
                  <h3 className="font-display text-lg font-extrabold">
                    Playoffs de Acesso às Oitavas (2º da Sul-Americana × 3º da Libertadores)
                  </h3>
                  <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                    Regra Oficial CONMEBOL: Os 8 segundos colocados dos grupos da Sul-Americana enfrentam
                    os 8 terceiros colocados da Fase de Grupos da Libertadores (Rodadas 20 e 21). Apenas os
                    8 vencedores avançam às Oitavas da Sul-Americana.
                  </p>
                </div>

                {sulaPlayoffTies.length > 0 ? (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {sulaPlayoffTies.map((tie) => (
                      <BracketMatchCard
                        key={tie.id}
                        node={tieToBracketNode(tie, participantMap, userClubId)}
                        clubs={clubs}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((letter, idx) => (
                      <BracketMatchCard
                        key={letter}
                        node={{
                          id: `sula_po_ph_${idx}`,
                          label: `Playoff ${idx + 1}`,
                          homeName: `2º Grupo ${letter} (Sul-Americana)`,
                          awayName: `3º Grupo ${['H', 'G', 'F', 'E', 'D', 'C', 'B', 'A'][idx]} (Libertadores)`,
                          homeWon: false,
                          awayWon: false,
                          isUserTie: false,
                          isSingleLeg: false,
                          statusText: 'Rodadas 20 e 21',
                          isPlaceholder: true,
                        }}
                        clubs={clubs}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ==================== TAB 3: FASE DE GRUPOS (A–H) ==================== */}
            {effectiveTab === 'grupos' && hasGroups && (
              <div className="space-y-4">
                {tourney?.groups && tourney.groups.length > 0 ? (
                  <>
                    {/* Group filter buttons */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSelectedGroupFilter('ALL')}
                          className={`min-h-[32px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                            selectedGroupFilter === 'ALL'
                              ? 'bg-[var(--club-primary)] text-[var(--club-contrast)]'
                              : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)]'
                          }`}
                        >
                          Todos (A–H)
                        </button>
                        {tourney.groups.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => setSelectedGroupFilter(g.id)}
                            className={`min-h-[32px] px-2.5 rounded-lg text-xs font-bold cursor-pointer ${
                              selectedGroupFilter === g.id
                                ? 'bg-[var(--club-primary)] text-[var(--club-contrast)]'
                                : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)]'
                            }`}
                          >
                            {g.nome.replace('Grupo ', '')}
                          </button>
                        ))}
                      </div>
                      <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
                        {competitionId === 'libertadores'
                          ? '1º–2º: Oitavas · 3º: Playoffs Sul-Americana'
                          : '1º: Oitavas · 2º: Playoffs vs 3º Libertadores'}
                      </span>
                    </div>

                    {/* Group Tables matching Screenshot 1 */}
                    <div className="space-y-4">
                      {tourney.groups
                        .filter((g) => selectedGroupFilter === 'ALL' || g.id === selectedGroupFilter)
                        .map((grp) => (
                          <div
                            key={grp.id}
                            className="rounded-xl border border-[var(--border-hairline)] overflow-hidden"
                          >
                            <div className="px-4 py-2.5 bg-[var(--surface-subtle)]/65 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <img
                                  src={compMeta.logoUrl}
                                  alt={compMeta.nome}
                                  className="w-4 h-4 object-contain"
                                />
                                <h4 className="font-display text-sm font-extrabold">
                                  {compMeta.nome} {temporadaAtual}, {grp.nome}
                                </h4>
                              </div>
                              <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
                                6 Rodadas
                              </span>
                            </div>

                            <div className="overflow-x-auto">
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="text-[var(--ink-muted)] border-b border-[var(--border-hairline)]">
                                    <th className="py-2 px-3 text-left font-semibold w-8">#</th>
                                    <th className="py-2 px-2 text-left font-semibold">Clube</th>
                                    <th className="py-2 px-1.5 text-right font-semibold">J</th>
                                    <th className="py-2 px-1.5 text-right font-semibold">V</th>
                                    <th className="py-2 px-1.5 text-right font-semibold">E</th>
                                    <th className="py-2 px-1.5 text-right font-semibold">D</th>
                                    <th className="py-2 px-1.5 text-right font-semibold">SG</th>
                                    <th className="py-2 px-1.5 text-right font-semibold hidden sm:table-cell">
                                      Gols
                                    </th>
                                    <th className="py-2 px-2 text-center font-semibold hidden md:table-cell">
                                      Últimos 5
                                    </th>
                                    <th className="py-2 px-3 text-right font-semibold">PTS</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--border-hairline)]">
                                  {grp.standings.map((row, idx) => {
                                    const pos = idx + 1;
                                    const p = participantMap.get(row.clubId);
                                    const isUser = row.clubId === userClubId;
                                    const isSeriesA = Boolean(p?.isSerieAClub);
                                    const isDirectOitavas =
                                      competitionId === 'libertadores' ? pos <= 2 : pos === 1;
                                    const isPlayoffSula =
                                      competitionId === 'libertadores' ? pos === 3 : pos === 2;
                                    const form = getClubGroupForm(grp, row.clubId);

                                    return (
                                      <tr
                                        key={row.clubId}
                                        className={
                                          isUser
                                            ? 'bg-[var(--surface-subtle)] font-bold'
                                            : 'hover:bg-[var(--surface-subtle)]/35'
                                        }
                                      >
                                        <td className="py-2.5 px-3 font-tabular font-extrabold">
                                          <span
                                            className={
                                              isDirectOitavas
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : isPlayoffSula
                                                  ? 'text-sky-600 dark:text-sky-400'
                                                  : 'text-[var(--ink-muted)]'
                                            }
                                          >
                                            {pos}
                                          </span>
                                        </td>
                                        <td className="py-2.5 px-2">
                                          <button
                                            type="button"
                                            disabled={!isSeriesA}
                                            onClick={() => isSeriesA && onInspectClub(row.clubId)}
                                            className={`w-full flex items-center gap-2 min-w-0 text-left ${
                                              isSeriesA
                                                ? 'hover:text-[var(--club-accent)] cursor-pointer'
                                                : 'cursor-default'
                                            }`}
                                          >
                                            <ParticipantCrest participant={p} clubs={clubs} size={20} />
                                            <span className="flex-1 min-w-0 truncate font-semibold">{row.clubName}</span>
                                            <NationFlag
                                              nationality={p?.pais ?? 'Brasil'}
                                              fallbackFlag={row.bandeira}
                                              size="xs"
                                              className="shrink-0 ml-auto"
                                            />
                                          </button>
                                        </td>
                                        <td className="py-2.5 px-1.5 text-right font-tabular text-[var(--ink-secondary)]">
                                          {row.jogos}
                                        </td>
                                        <td className="py-2.5 px-1.5 text-right font-tabular text-[var(--ink-secondary)]">
                                          {row.vitorias}
                                        </td>
                                        <td className="py-2.5 px-1.5 text-right font-tabular text-[var(--ink-secondary)]">
                                          {row.empates}
                                        </td>
                                        <td className="py-2.5 px-1.5 text-right font-tabular text-[var(--ink-secondary)]">
                                          {row.derrotas}
                                        </td>
                                        <td className="py-2.5 px-1.5 text-right font-tabular font-semibold">
                                          {row.saldoGols > 0 ? `+${row.saldoGols}` : row.saldoGols}
                                        </td>
                                        <td className="py-2.5 px-1.5 text-right font-tabular text-[var(--ink-muted)] hidden sm:table-cell">
                                          {row.golsPro}:{row.golsContra}
                                        </td>
                                        <td className="py-2.5 px-2 hidden md:table-cell">
                                          <div className="flex items-center justify-center gap-1">
                                            {form.length === 0 ? (
                                              <span className="text-[var(--ink-muted)]">—</span>
                                            ) : (
                                              form.map((res, fIdx) => (
                                                <span
                                                  key={fIdx}
                                                  className={`w-4 h-4 rounded-[4px] inline-flex items-center justify-center text-[10px] font-extrabold text-white ${
                                                    res === 'V'
                                                      ? 'bg-emerald-600'
                                                      : res === 'E'
                                                        ? 'bg-neutral-500'
                                                        : 'bg-rose-600'
                                                  }`}
                                                >
                                                  {res}
                                                </span>
                                              ))
                                            )}
                                          </div>
                                        </td>
                                        <td className="py-2.5 px-3 text-right font-tabular font-extrabold text-sm">
                                          {row.pontos}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        ))}
                    </div>
                  </>
                ) : (
                  /* Season 1 Preview: Structured 8-Group layout showing upcoming Season 2 groups */
                  <div className="space-y-4">
                    <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                      A Fase de Grupos conta com <strong>8 grupos (Grupos A a H)</strong> com 4 clubes
                      cada em turno e returno (6 rodadas). Os grupos serão sorteados automaticamente ao
                      término do Brasileirão {temporadaAtual}.
                    </p>
                    <div className="grid sm:grid-cols-2 gap-3">
                      {['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((letter, gIdx) => {
                        const brSeed =
                          competitionId === 'libertadores'
                            ? gIdx < 4
                              ? standings[gIdx]?.clubName
                              : gIdx < 6
                                ? `Venc. Pré-Lib (${standings[gIdx]?.clubName ?? 'G6'})`
                                : 'Cabeça de Chave CONMEBOL'
                            : gIdx < 6
                              ? standings[gIdx + 6]?.clubName
                              : 'Cabeça de Chave CONMEBOL';

                        return (
                          <div
                            key={letter}
                            className="rounded-xl border border-[var(--border-hairline)] overflow-hidden"
                          >
                            <div className="px-3.5 py-2 bg-[var(--surface-subtle)]/65 border-b border-[var(--border-hairline)] flex items-center justify-between text-xs font-extrabold">
                              <span>Grupo {letter}</span>
                              <span className="text-[10px] font-semibold text-[var(--ink-muted)]">
                                4 Clubes · 6 Rodadas
                              </span>
                            </div>
                            <div className="divide-y divide-[var(--border-hairline)] text-xs">
                              {[
                                { pos: 1, name: brSeed ?? 'Pote 1', zone: 'Oitavas' },
                                { pos: 2, name: 'Clube Sul-Americano · Pote 2', zone: competitionId === 'libertadores' ? 'Oitavas' : 'Playoffs' },
                                { pos: 3, name: 'Clube Sul-Americano · Pote 3', zone: competitionId === 'libertadores' ? 'Playoffs Sula' : '—' },
                                { pos: 4, name: 'Clube Sul-Americano · Pote 4', zone: '—' },
                              ].map((slot) => (
                                <div
                                  key={slot.pos}
                                  className="px-3.5 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`font-tabular font-extrabold w-4 ${
                                        slot.zone === 'Oitavas'
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : slot.zone.startsWith('Playoffs')
                                            ? 'text-sky-600 dark:text-sky-400'
                                            : 'text-[var(--ink-muted)]'
                                      }`}
                                    >
                                      {slot.pos}
                                    </span>
                                    <span className="truncate font-medium text-[var(--ink-secondary)]">
                                      {slot.name}
                                    </span>
                                  </div>
                                  <span className="text-[10px] font-semibold text-[var(--ink-muted)] shrink-0">
                                    {slot.zone}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ==================== TAB 4: MATA-MATA (CONNECTED BRACKET TREE: OITAVAS → QUARTAS → SEMIS → FINAL) ==================== */}
            {effectiveTab === 'mata_mata' && (
              <div className="space-y-4">
                {/* Bracket Header & Stage Zoom Controls (matching Screenshots 2, 3, 4) */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                  <div>
                    <h3 className="font-display text-base sm:text-lg font-extrabold">
                      {compMeta.nome} {temporadaAtual}, Chaveamento Mata-Mata
                    </h3>
                    <p className="text-xs text-[var(--ink-muted)]">
                      Oitavas de Final · Quartas de Final · Semifinais · Grande Final
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Visualização das fases do chaveamento"
                      value={bracketWindow}
                      onChange={(e) => setBracketWindow(e.target.value as BracketWindow)}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-hairline)] text-xs font-bold cursor-pointer"
                    >
                      <option value="oitavas_to_final">Oitavas → Final</option>
                      <option value="quartas_to_final">Quartas → Final</option>
                      <option value="semi_to_final">Semifinais → Final</option>
                    </select>
                    <button
                      type="button"
                      disabled={bracketWindow === 'oitavas_to_final'}
                      onClick={() =>
                        setBracketWindow((w) =>
                          w === 'semi_to_final' ? 'quartas_to_final' : 'oitavas_to_final'
                        )
                      }
                      aria-label="Recuar fases do chaveamento"
                      className="min-h-[34px] w-8 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-hairline)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={bracketWindow === 'semi_to_final'}
                      onClick={() =>
                        setBracketWindow((w) =>
                          w === 'oitavas_to_final' ? 'quartas_to_final' : 'semi_to_final'
                        )
                      }
                      aria-label="Avançar fases do chaveamento"
                      className="min-h-[34px] w-8 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-hairline)] flex items-center justify-center disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <ConnectedBracketTree columns={bracketColumns} clubs={clubs} />
              </div>
            )}

            {/* ==================== TAB 5: ARTILHARIA & ASSISTÊNCIAS ==================== */}
            {effectiveTab === 'estatisticas' && (
              <div className="space-y-4">
                {statsLeaders && tourney ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)] text-xs text-[var(--ink-secondary)]">
                      <span className="font-bold text-[var(--ink-primary)]">
                        Estatísticas Individuais · {tourney.nome}
                      </span>
                      <span className="font-tabular">
                        {statsLeaders.totalMatchesPlayed} jogos encerrados · {statsLeaders.totalGoals}{' '}
                        gols marcados
                      </span>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4">
                      {/* Artilharia */}
                      <div className="rounded-xl border border-[var(--border-hairline)] p-4 space-y-2.5">
                        <h4 className="font-display text-base font-extrabold pb-2 border-b border-[var(--border-hairline)]">
                          Artilharia (Gols)
                        </h4>
                        {statsLeaders.topScorers.length === 0 ? (
                          <p className="py-8 text-center text-xs text-[var(--ink-muted)]">
                            Avance até a próxima semana de jogos da competição para abrir a artilharia.
                          </p>
                        ) : (
                          <div className="divide-y divide-[var(--border-hairline)]">
                            {statsLeaders.topScorers.map((item, idx) => {
                              const part = participantMap.get(item.clubId);
                              const isSeriesA = Boolean(part?.isSerieAClub);
                              return (
                                <div
                                  key={item.playerId}
                                  className="py-2 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-tabular font-bold text-[var(--ink-muted)] w-5">
                                      {idx + 1}.
                                    </span>
                                    <ParticipantCrest participant={part} clubs={clubs} size={20} />
                                    <div className="min-w-0">
                                      <p className="font-bold truncate">{item.nome}</p>
                                      <button
                                        type="button"
                                        disabled={!isSeriesA}
                                        onClick={() => isSeriesA && onInspectClub(item.clubId)}
                                        className={`text-[11px] text-[var(--ink-muted)] truncate flex items-center gap-1.5 text-left ${
                                          isSeriesA ? 'hover:text-[var(--club-accent)] cursor-pointer' : ''
                                        }`}
                                      >
                                        <span className="truncate">{item.clubName}</span>
                                        <NationFlag
                                          nationality={part?.pais ?? 'Brasil'}
                                          fallbackFlag={item.bandeira}
                                          size="xs"
                                        />
                                        <span>· {item.posicao} · {item.jogos}J</span>
                                      </button>
                                    </div>
                                  </div>
                                  <span className="font-tabular font-extrabold text-sm shrink-0">
                                    {item.gols}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Assistências */}
                      <div className="rounded-xl border border-[var(--border-hairline)] p-4 space-y-2.5">
                        <h4 className="font-display text-base font-extrabold pb-2 border-b border-[var(--border-hairline)]">
                          Líderes em Assistências
                        </h4>
                        {statsLeaders.topAssists.length === 0 ? (
                          <p className="py-8 text-center text-xs text-[var(--ink-muted)]">
                            Nenhuma assistência registrada ainda nesta edição.
                          </p>
                        ) : (
                          <div className="divide-y divide-[var(--border-hairline)]">
                            {statsLeaders.topAssists.map((item, idx) => {
                              const part = participantMap.get(item.clubId);
                              const isSeriesA = Boolean(part?.isSerieAClub);
                              return (
                                <div
                                  key={item.playerId}
                                  className="py-2 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-tabular font-bold text-[var(--ink-muted)] w-5">
                                      {idx + 1}.
                                    </span>
                                    <ParticipantCrest participant={part} clubs={clubs} size={20} />
                                    <div className="min-w-0">
                                      <p className="font-bold truncate">{item.nome}</p>
                                      <button
                                        type="button"
                                        disabled={!isSeriesA}
                                        onClick={() => isSeriesA && onInspectClub(item.clubId)}
                                        className={`text-[11px] text-[var(--ink-muted)] truncate flex items-center gap-1.5 text-left ${
                                          isSeriesA ? 'hover:text-[var(--club-accent)] cursor-pointer' : ''
                                        }`}
                                      >
                                        <span className="truncate">{item.clubName}</span>
                                        <NationFlag
                                          nationality={part?.pais ?? 'Brasil'}
                                          fallbackFlag={item.bandeira}
                                          size="xs"
                                        />
                                        <span>· {item.posicao} · {item.jogos}J</span>
                                      </button>
                                    </div>
                                  </div>
                                  <span className="font-tabular font-extrabold text-sm shrink-0">
                                    {item.assistencias}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-10 text-center space-y-2 text-xs text-[var(--ink-muted)]">
                    <Award className="w-8 h-8 mx-auto text-amber-500 opacity-50" />
                    <p className="font-bold text-sm text-[var(--ink-primary)]">
                      Artilharia &amp; Assistências estreiam na Temporada {temporadaAtual + 1}
                    </p>
                    <p>
                      Assim que a 1ª temporada do Brasileirão encerrar e sortear {compMeta.nome}, os
                      gols e assistências de todos os clubes serão exibidos aqui.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
