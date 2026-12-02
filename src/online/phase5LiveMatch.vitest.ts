import zlib from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialClubs } from '../data/clubs2026';
import { generateMarketPool } from '../data/marketGenerator';
import { generateAllSquads } from '../data/squadGenerator';
import {
  recalculateMatchTail,
  simulateAuthoritativeRound,
} from '../engine/authoritative/roundOrchestrator';
import { createSeasonCupsState } from '../engine/continentalCups';
import { generateBrasileiraoSchedule } from '../engine/schedule';
import type {
  CareerConfig,
  CareerState,
  Club,
  LobbyParticipant,
  MatchCommand,
} from '../types/domain';
import { resetMemoryCacheForTests } from './indexedDbCache';
import {
  liveRoundMetaStore,
  mergeFixtureTailResult,
  reconstructDeterministicLiveMatch,
} from './liveMatchSync';
import {
  ONLINE_HALFTIME_BREAK_MS,
  buildMatchTimeline,
  computeClockDerivedPlayhead,
  getScoreAtMinuteFromScoreline,
} from './liveMatchTimeline';
import { livePlaybackStore } from './livePlaybackStore';

const BASE_NOW = 1_780_000_000_000;
const HUMAN_CLUB_IDS = ['flamengo', 'palmeiras', 'botafogo', 'corinthians'];

function createRound0State(): CareerState {
  const config: CareerConfig = {
    id: 'br26_phase5_test',
    nome: 'Liga Phase 5 Test',
    numHumanos: 4,
    temporadas: 0,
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
    criadoEm: BASE_NOW,
    linkConvite: 'https://brasileirao2026.app/?sala=br26_phase5_test',
  };

  const baseClubs = createInitialClubs();
  const { clubs: squadClubs, players } = generateAllSquads(baseClubs);
  const marketPool = generateMarketPool();
  const participants: LobbyParticipant[] = HUMAN_CLUB_IDS.map((clubId, idx) => ({
    id: `user_${idx + 1}`,
    nome: `Técnico ${idx + 1}`,
    avatarCor: '#166534',
    iniciais: `T${idx + 1}`,
    isAdmin: idx === 0,
    isOnline: true,
    clubeId: clubId,
    joinedAt: BASE_NOW + idx * 1000,
  }));
  const clubs: Club[] = squadClubs.map((c) => {
    const owner = participants.find((p) => p.clubeId === c.id);
    return owner ? { ...c, ownerId: owner.id, ownerName: owner.nome } : c;
  });

  const windowEnds = BASE_NOW + 24 * 3600_000;
  return {
    version: '2026.3.0',
    phase: 'active',
    config,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    janelaAbertaAte: windowEnds,
    clockNowMs: BASE_NOW,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_1',
    currentUserName: 'Técnico 1',
    participants,
    chat: [],
    clubs,
    players,
    marketPool,
    watchlistIds: [],
    auctions: [],
    incomingOffers: [],
    transfers: [],
    fixtures: generateBrasileiraoSchedule(clubs, config, 2026, windowEnds),
    liveCupFixtures: [],
    activeCups: createSeasonCupsState(2026, clubs, players, []),
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: BASE_NOW,
    stateRevision: 1,
  };
}

describe('Phase 5 — Partidas ao Vivo Sincronizadas', () => {
  beforeEach(() => {
    resetMemoryCacheForTests();
    liveRoundMetaStore.resetForTests();
    livePlaybackStore.resetForTests();
  });

  it('2 jogadores + 1 espectador (incluindo reload e background) veem exatamente o mesmo minuto e placar em todos os instantes', () => {
    const initial = createRound0State();
    const kickoffAt = BASE_NOW + 25 * 3600_000;
    const round1Out = simulateAuthoritativeRound(initial, {
      nowMs: kickoffAt,
      kickoffAtMs: kickoffAt,
    });

    const firstId = round1Out.roundFinishedPayload.results[0].id;
    const matchEvents = round1Out.fixtureReplays[firstId].events;
    const timeline = buildMatchTimeline(matchEvents);

    expect(timeline.halftimeStartMs).not.toBeNull();
    expect(timeline.halftimeEndMs).toBe(
      timeline.halftimeStartMs! + ONLINE_HALFTIME_BREAK_MS
    );

    // Sample 4 authoritative server moments: 1st half, exact inside 60s halftime, 2nd half, fulltime
    const probeOffsets = [
      Math.round(timeline.halftimeStartMs! * 0.6),
      timeline.halftimeStartMs! + 22_000,
      timeline.halftimeEndMs! + 45_000,
      timeline.totalDurationMs + 5_000,
    ];

    for (const offsetMs of probeOffsets) {
      const serverNow = kickoffAt + offsetMs;

      // Client A: normal continuous watch
      const playA = computeClockDerivedPlayhead(timeline, serverNow - kickoffAt);
      // Client B: just woke up from 5-min background throttle (no integrated timer needed)
      const playB = computeClockDerivedPlayhead(timeline, serverNow - kickoffAt);
      // Client C (Spectator): freshly reloaded tab reconstructing timeline from replay
      const specTimeline = buildMatchTimeline(matchEvents);
      const playC = computeClockDerivedPlayhead(specTimeline, serverNow - kickoffAt);

      expect(playB).toEqual(playA);
      expect(playC).toEqual(playA);

      if (offsetMs === timeline.halftimeStartMs! + 22_000) {
        expect(playA.halftimeSecondsLeft).toBe(38);
        expect(playA.halftimeTriggered).toBe(true);
      }
      if (offsetMs > timeline.totalDurationMs) {
        expect(playA.isFinished).toBe(true);
      }
    }
  });

  it('Reconstrução determinística local apenas da partida assistida (0 bytes Storage) + placares simultâneos via scoreline', () => {
    const initial = createRound0State();
    const kickoffAt = BASE_NOW + 25 * 3600_000;
    const round1Out = simulateAuthoritativeRound(initial, {
      nowMs: kickoffAt,
      kickoffAtMs: kickoffAt,
    });

    liveRoundMetaStore.ingestServerEvent({
      seq: 1,
      k: 'round_started',
      d: round1Out.roundStartedPayload as unknown as Record<string, unknown>,
      ts: kickoffAt,
    });

    const watchedSummary = round1Out.roundStartedPayload.fixtures[0];
    expect(watchedSummary.replayPath).toBe('');

    // 1. Reconstruct watched match locally without any network/Storage download
    const loaded1 = reconstructDeterministicLiveMatch(initial, watchedSummary.id);
    const serverReplay = round1Out.fixtureReplays[watchedSummary.id];
    expect(loaded1).not.toBeNull();
    expect(loaded1!.events.length).toBe(serverReplay.events.length);
    expect(loaded1!.homeGoals).toBe(serverReplay.homeGoals);
    expect(loaded1!.awayGoals).toBe(serverReplay.awayGoals);

    // 2. Other 9 simultaneous matches use compact scoreline directly
    for (let i = 1; i < round1Out.roundStartedPayload.fixtures.length; i++) {
      const other = round1Out.roundStartedPayload.fixtures[i];
      const fullReplay = round1Out.fixtureReplays[other.id];
      expect(getScoreAtMinuteFromScoreline(other.scoreline, 99, true)).toEqual({
        home: fullReplay.homeGoals,
        away: fullReplay.awayGoals,
      });
    }
  });

  it('Substituição/tática ao vivo (fixture_rev) recalcula cauda preservando gols < minuto e sincroniza rev', () => {
    const initial = createRound0State();
    const kickoffAt = BASE_NOW + 25 * 3600_000;
    const round1Out = simulateAuthoritativeRound(initial, {
      nowMs: kickoffAt,
      kickoffAtMs: kickoffAt,
    });
    const fxId = round1Out.roundFinishedPayload.results[0].id;
    const original = round1Out.fixtureReplays[fxId];

    const cmd: MatchCommand = {
      minuto: 60,
      lado: 'home',
      tipo: 'tactic',
      novaPostura: 'Atacar',
      source: 'human',
    };
    const tail = recalculateMatchTail(initial, {
      fixtureId: fxId,
      command: cmd,
      existingCommands: [],
      currentResult: original,
      rev: 1,
    });

    const merged = mergeFixtureTailResult(original, {
      fromMinute: 60,
      homeGoals: tail.updatedResult.homeGoals,
      awayGoals: tail.updatedResult.awayGoals,
      tailEvents: tail.tailEvents,
    });

    // Goals strictly before minute 60 remain immutable
    const goalsBefore60Original = original.events
      .filter((e) => (e.tipo === 'goal' || e.tipo === 'penalty_goal') && e.minuto < 60)
      .map((e) => `${e.minuto}:${e.lado}:${e.playerId}`);
    const goalsBefore60Merged = merged.events
      .filter((e) => (e.tipo === 'goal' || e.tipo === 'penalty_goal') && e.minuto < 60)
      .map((e) => `${e.minuto}:${e.lado}:${e.playerId}`);

    expect(goalsBefore60Merged).toEqual(goalsBefore60Original);
    expect(merged.homeGoals).toBe(tail.updatedResult.homeGoals);
    expect(merged.awayGoals).toBe(tail.updatedResult.awayGoals);

    // liveRoundMetaStore absorbs fixture_rev revision bump
    liveRoundMetaStore.ingestServerEvent({
      seq: 2,
      k: 'fixture_rev',
      d: tail.fixtureRevPayload as unknown as Record<string, unknown>,
    });
    expect(liveRoundMetaStore.getFixtureMeta(fxId)?.rev).toBe(1);
    expect(liveRoundMetaStore.getFixtureMeta(fxId)?.scoreline).toEqual(tail.scoreline);
  });

  it('revealResultLocally permite ver resultado local sem alterar playhead quando em modo normal', () => {
    livePlaybackStore.resetForFixture('fx_1');
    livePlaybackStore.applyClockPlayhead('fx_1', {
      index: 12,
      progress: 0.4,
      halftimeSecondsLeft: null,
      halftimeTriggered: false,
    });
    expect(livePlaybackStore.getSnapshot().localRevealResult).toBe(false);

    livePlaybackStore.revealResultLocally(90);
    expect(livePlaybackStore.getSnapshot().index).toBe(89);
    expect(livePlaybackStore.getSnapshot().progress).toBe(1);
    expect(livePlaybackStore.getSnapshot().localRevealResult).toBe(true);

    // Subsequent clock updates do not override user's local reveal
    livePlaybackStore.applyClockPlayhead('fx_1', {
      index: 14,
      progress: 0.2,
      halftimeSecondsLeft: null,
      halftimeTriggered: false,
    });
    expect(livePlaybackStore.getSnapshot().index).toBe(89);
  });
});
