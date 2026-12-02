import { describe, expect, it } from 'vitest';
import { createInitialClubs } from '../data/clubs2026';
import { generateAllSquads } from '../data/squadGenerator';
import { createSeasonCupsState } from './continentalCups';
import { FORMATIONS } from './formations';
import { MATCH_ENGINE_VERSION, simulateMatch } from './matchEngine';
import {
  compareMatchCommands,
  computeCurrentCommandInstant,
  isEventChronologicallyOrdered,
  toMatchTotalSeconds,
} from './matchEvents';
import { InitialTeamLineupSpec, resolveTeamsStateFromEvents } from './matchPitchEngine';
import {
  recalculateMatchTail,
  resolveAuthoritativeCommandInstant,
  simulateAuthoritativeRound,
} from './authoritative/roundOrchestrator';
import { generateBrasileiraoSchedule } from './schedule';
import {
  liveRoundMetaStore,
  mergeFixtureTailResult,
  reconstructDeterministicLiveMatch,
} from '../online/liveMatchSync';
import { buildMatchTimeline, computeClockDerivedPlayhead } from '../online/liveMatchTimeline';
import { applyCareerEventsBatch, type CareerEventRecord } from '../online/reducers';
import type { CareerConfig, CareerState, MatchCommand, MatchResult } from '../types/domain';

const TEST_CONFIG: CareerConfig = {
  id: 'instant_cmd_test_career',
  nome: 'Liga Comandos Instantâneos',
  numHumanos: 2,
  temporadas: 2,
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
  nivelBots: 80,
  frequenciaLesoes: 25,
  intensidadeFadiga: 60,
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
  criadoEm: 1780000000000,
  linkConvite: 'https://carreira.app/?sala=instant',
};

const BASE_NOW = 1780050000000;

function createLiveCareerState(): {
  initialState: CareerState;
  fixtureId: string;
  baseResult: MatchResult;
  initialHome: InitialTeamLineupSpec;
  initialAway: InitialTeamLineupSpec;
} {
  const baseClubs = createInitialClubs();
  const { clubs: allClubs, players } = generateAllSquads(baseClubs);
  const clubs = allClubs.map((c, idx) => {
    const owned = idx === 0 || idx === 1;
    return {
      ...c,
      ownerId: idx === 0 ? 'user_home' : idx === 1 ? 'user_away' : null,
      ownerName: owned ? `Técnico ${idx + 1}` : null,
      tatica:
        idx === 0
          ? {
              ...c.tatica,
              formacao: '4-3-3' as const,
              modeloJogo: 'Posse de bola' as const,
              postura: 'Equilibrado' as const,
            }
          : c.tatica,
    };
  });

  const homeClub = clubs[0];
  const awayClub = clubs[1];
  const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2026, BASE_NOW);

  // Ensure clubs[0] vs clubs[1] exists in round 1 for clear dual-human tests
  const r1First = fixtures.find((f) => f.rodada === 1)!;
  const normalizedFixtures = fixtures.map((f) =>
    f.id === r1First.id
      ? { ...f, homeClubId: homeClub.id, awayClubId: awayClub.id }
      : f
  );

  const activeCups = createSeasonCupsState(2026, clubs, players, []);
  const state: CareerState = {
    version: '2026.4.0',
    phase: 'active',
    config: TEST_CONFIG,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    janelaAbertaAte: BASE_NOW + 24 * 3600_000,
    clockNowMs: BASE_NOW,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_home',
    currentUserName: 'Técnico Home',
    participants: [
      {
        id: 'user_home',
        nome: 'Técnico Home',
        avatarCor: '#166534',
        iniciais: 'TH',
        isAdmin: true,
        isOnline: true,
        clubeId: homeClub.id,
        joinedAt: BASE_NOW,
      },
      {
        id: 'user_away',
        nome: 'Técnico Away',
        avatarCor: '#1D4ED8',
        iniciais: 'TA',
        isAdmin: false,
        isOnline: true,
        clubeId: awayClub.id,
        joinedAt: BASE_NOW,
      },
    ],
    chat: [],
    clubs,
    players,
    marketPool: [],
    watchlistIds: [],
    auctions: [],
    incomingOffers: [],
    transfers: [],
    fixtures: normalizedFixtures,
    liveCupFixtures: [],
    activeCups,
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: r1First.id,
    liveMatchStartedAtMs: BASE_NOW + 60_000,
    liveCommands: {},
    lastSavedAt: BASE_NOW,
    stateRevision: 1,
  };

  const baseResult = reconstructDeterministicLiveMatch(state, r1First.id)!;
  const homeSquad = players.filter((p) => p.clubeId === homeClub.id);
  const awaySquad = players.filter((p) => p.clubeId === awayClub.id);

  return {
    initialState: state,
    fixtureId: r1First.id,
    baseResult,
    initialHome: {
      titularesIds: homeClub.tatica.titulares,
      bancoIds: homeClub.tatica.banco,
      squad: homeSquad,
      formation: homeClub.tatica.formacao,
      model: homeClub.tatica.modeloJogo,
      posture: homeClub.tatica.postura ?? 'Equilibrado',
    },
    initialAway: {
      titularesIds: awayClub.tatica.titulares,
      bancoIds: awayClub.tatica.banco,
      squad: awaySquad,
      formation: awayClub.tatica.formacao,
      model: awayClub.tatica.modeloJogo,
      posture: awayClub.tatica.postura ?? 'Equilibrado',
    },
  };
}

describe('Etapa 1 — Aplicação Instantânea de Comandos, Substituições e Sync Multiplayer', () => {
  it('1. Alteração de postura no minuto 37 é aplicada em 37s sem esperar o minuto 38 e preserva o passado', () => {
    const { initialState, fixtureId, baseResult, initialHome, initialAway } = createLiveCareerState();

    // Verify helper never schedules into minute 38 and never rounds
    const instantCheck = computeCurrentCommandInstant(
      { minuto: 37, segundo: 10 },
      { minuto: 37, segundo: 25 },
      0.55,
      false
    );
    expect(instantCheck.minuto).toBe(37);
    expect(instantCheck.segundo).toBeGreaterThanOrEqual(11);
    expect(instantCheck.segundo).toBeLessThanOrEqual(24);

    const cmd: MatchCommand = {
      id: 'cmd_posture_37',
      minuto: 37,
      segundo: 18,
      commandSeq: 1,
      lado: 'home',
      tipo: 'tactic',
      novaPostura: 'Atacar',
      source: 'human',
    };

    const tail = recalculateMatchTail(initialState, {
      fixtureId,
      command: cmd,
      existingCommands: [],
      currentResult: baseResult,
      rev: 1,
    });

    const updated = tail.updatedResult;
    expect(updated.engineVersion).toBe(MATCH_ENGINE_VERSION);
    expect(isEventChronologicallyOrdered(updated.events)).toBe(true);

    // 1. Strict preservation before 37'18"
    const cutTotal = toMatchTotalSeconds(37, 18);
    const origPrefix = baseResult.events.filter(
      (e) => toMatchTotalSeconds(e.minuto, e.segundo) < cutTotal
    );
    const updatedPrefix = updated.events.filter(
      (e) => toMatchTotalSeconds(e.minuto, e.segundo) < cutTotal
    );
    expect(updatedPrefix.map((e) => `${e.minuto}:${e.segundo}:${e.tipo}:${e.texto}`)).toEqual(
      origPrefix.map((e) => `${e.minuto}:${e.segundo}:${e.tipo}:${e.texto}`)
    );

    // 2. Command materialized at EXACT 37'18", never pushed to 38'
    const tacticEvIdx = updated.events.findIndex(
      (e) =>
        e.tipo === 'tactic_change' &&
        e.lado === 'home' &&
        e.minuto === 37 &&
        e.segundo === 18
    );
    expect(tacticEvIdx).toBeGreaterThan(-1);
    expect(updated.events[tacticEvIdx].tacticalChange?.posture).toBe('Atacar');
    expect(
      updated.events.some(
        (e) => e.tipo === 'tactic_change' && e.lado === 'home' && e.minuto === 38
      )
    ).toBe(false);

    // 3. Resolved active team posture at 37'18" is immediately 'Atacar'
    const teamsAtCmd = resolveTeamsStateFromEvents(
      updated.events.slice(0, tacticEvIdx + 1),
      initialHome,
      initialAway
    );
    expect(teamsAtCmd.home.posture).toBe('Atacar');
  });

  it('2. Alteração de formação no minuto 37 entra em vigor imediatamente em 37s', () => {
    const { initialState, fixtureId, baseResult, initialHome, initialAway } = createLiveCareerState();

    const cmd: MatchCommand = {
      id: 'cmd_form_37',
      minuto: 37,
      segundo: 22,
      commandSeq: 1,
      lado: 'home',
      tipo: 'tactic',
      novaFormacao: '3-5-2',
      source: 'human',
    };

    const tail = recalculateMatchTail(initialState, {
      fixtureId,
      command: cmd,
      existingCommands: [],
      currentResult: baseResult,
      rev: 1,
    });
    const updated = tail.updatedResult;
    expect(isEventChronologicallyOrdered(updated.events)).toBe(true);

    const formEvIdx = updated.events.findIndex(
      (e) =>
        e.tipo === 'tactic_change' &&
        e.lado === 'home' &&
        e.minuto === 37 &&
        e.segundo === 22
    );
    expect(formEvIdx).toBeGreaterThan(-1);
    expect(updated.events[formEvIdx].tacticalChange?.formation).toBe('3-5-2');

    const beforeTeams = resolveTeamsStateFromEvents(
      updated.events.slice(0, formEvIdx),
      initialHome,
      initialAway
    );
    const afterTeams = resolveTeamsStateFromEvents(
      updated.events.slice(0, formEvIdx + 1),
      initialHome,
      initialAway
    );
    expect(beforeTeams.home.formation).toBe('4-3-3');
    expect(afterTeams.home.formation).toBe('3-5-2');
  });

  it('3. Alteração de estilo durante ataque em andamento aplica no próximo ponto seguro sem repetir gols, cartões ou chutes', () => {
    const { initialState, fixtureId, baseResult, initialHome, initialAway } = createLiveCareerState();

    // Locate an active multi-step play in minute 37 (or closest minute around 37)
    const min37Events = baseResult.events.filter((e) => e.minuto === 37 && e.playId);
    expect(min37Events.length).toBeGreaterThanOrEqual(2);
    const firstStep = min37Events[0];
    const safeMidSec = Math.min(58, (firstStep.segundo ?? 10) + 1);

    const cmd: MatchCommand = {
      id: 'cmd_style_mid_attack',
      minuto: 37,
      segundo: safeMidSec,
      commandSeq: 1,
      lado: 'home',
      tipo: 'tactic',
      novoModelo: 'Contra-ataque',
      source: 'human',
    };

    const tail = recalculateMatchTail(initialState, {
      fixtureId,
      command: cmd,
      existingCommands: [],
      currentResult: baseResult,
      rev: 1,
    });
    const updated = tail.updatedResult;
    expect(isEventChronologicallyOrdered(updated.events)).toBe(true);

    // Every step before `safeMidSec` (including `firstStep`) stays intact and unique
    const cutTotal = toMatchTotalSeconds(37, safeMidSec);
    const origPrior = baseResult.events.filter(
      (e) => toMatchTotalSeconds(e.minuto, e.segundo) < cutTotal
    );
    const updPrior = updated.events.filter(
      (e) => toMatchTotalSeconds(e.minuto, e.segundo) < cutTotal
    );
    expect(updPrior.length).toBe(origPrior.length);
    expect(updPrior.some((e) => e.id === firstStep.id)).toBe(true);

    // Prior goals, cards & shots are strictly preserved without duplication
    const isCritical = (t: string) =>
      t === 'goal' || t === 'penalty_goal' || t === 'yellow_card' || t === 'red_card';
    expect(updPrior.filter((e) => isCritical(e.tipo)).length).toBe(
      origPrior.filter((e) => isCritical(e.tipo)).length
    );

    const styleEvIdx = updated.events.findIndex(
      (e) =>
        e.tipo === 'tactic_change' &&
        e.lado === 'home' &&
        e.minuto === 37 &&
        e.segundo === safeMidSec
    );
    expect(styleEvIdx).toBeGreaterThan(-1);
    expect(updated.events[styleEvIdx].tacticalChange?.model).toBe('Contra-ataque');

    const teamsAtStyle = resolveTeamsStateFromEvents(
      updated.events.slice(0, styleEvIdx + 1),
      initialHome,
      initialAway
    );
    expect(teamsAtStyle.home.model).toBe('Contra-ataque');

    // Penalty safe point: if a penalty was just awarded, command snaps right after kick outcome
    const syntheticPenEvents = [
      ...baseResult.events.filter((e) => e.minuto < 37),
      {
        ...baseResult.events[0],
        id: 'pen_aw_1',
        playId: 'pen_play_37',
        playStep: 1,
        minuto: 37,
        segundo: 20,
        tipo: 'penalty_awarded' as const,
      },
      {
        ...baseResult.events[0],
        id: 'pen_goal_1',
        playId: 'pen_play_37',
        playStep: 2,
        minuto: 37,
        segundo: 28,
        tipo: 'penalty_goal' as const,
      },
    ];
    const safeCheck = resolveAuthoritativeCommandInstant(syntheticPenEvents, 37, 22, 1);
    expect(safeCheck.minuto).toBe(37);
    expect(safeCheck.segundo).toBeGreaterThanOrEqual(22);
  });

  it('4. Substituição no minuto 37 retira o substituído na hora, insere o reserva com posição e mantém stats/narração fiéis', () => {
    const { initialState, fixtureId, baseResult, initialHome, initialAway } = createLiveCareerState();

    const homeClub = initialState.clubs[0];
    const subOutId = homeClub.tatica.titulares[10]; // Atacante/ponta titular
    const subInId = homeClub.tatica.banco.find((id) => id !== subOutId)!;
    const expectedSlotPos = FORMATIONS[homeClub.tatica.formacao].slots[10].position;

    const cmd: MatchCommand = {
      id: 'cmd_sub_37',
      minuto: 37,
      segundo: 20,
      commandSeq: 1,
      lado: 'home',
      tipo: 'substitution',
      playerOutId: subOutId,
      playerInId: subInId,
      source: 'human',
    };

    const tail = recalculateMatchTail(initialState, {
      fixtureId,
      command: cmd,
      existingCommands: [],
      currentResult: baseResult,
      rev: 1,
    });
    const updated = tail.updatedResult;
    expect(isEventChronologicallyOrdered(updated.events)).toBe(true);

    const subEvIdx = updated.events.findIndex(
      (e) => e.tipo === 'substitution' && e.minuto === 37 && e.segundo === 20
    );
    expect(subEvIdx).toBeGreaterThan(-1);
    const subEv = updated.events[subEvIdx];

    // Narration & metadata announce exact substitution + assigned slot position
    expect(subEv.tacticalChange?.playerOutId).toBe(subOutId);
    expect(subEv.tacticalChange?.playerInId).toBe(subInId);
    expect(subEv.tacticalChange?.positionAssigned).toBe(expectedSlotPos);
    expect(subEv.texto).toContain(subEv.tacticalChange!.playerInName!);
    expect(subEv.texto).toContain(subEv.tacticalChange!.playerOutName!);

    // Active lineup before vs at 37'20"
    const beforeTeams = resolveTeamsStateFromEvents(
      updated.events.slice(0, subEvIdx),
      initialHome,
      initialAway
    );
    const afterTeams = resolveTeamsStateFromEvents(
      updated.events.slice(0, subEvIdx + 1),
      initialHome,
      initialAway
    );
    expect(beforeTeams.home.onPitch.some((p) => p.id === subOutId)).toBe(true);
    expect(beforeTeams.home.onPitch.some((p) => p.id === subInId)).toBe(false);
    expect(afterTeams.home.onPitch[10].id).toBe(subInId);
    expect(afterTeams.home.onPitch.some((p) => p.id === subOutId)).toBe(false);
    expect(afterTeams.home.subsUsed).toBe(1);

    // Outgoing player NEVER participates in any event after 37'20"
    const afterEvents = updated.events.slice(subEvIdx + 1);
    const outAppearedAfter = afterEvents.some(
      (e) => e.playerId === subOutId || e.secondaryPlayerId === subOutId
    );
    expect(outAppearedAfter).toBe(false);

    // Incoming substitute NEVER participates in any event before 37'20"
    const beforeEvents = updated.events.slice(0, subEvIdx);
    const inAppearedBefore = beforeEvents.some(
      (e) => e.playerId === subInId || e.secondaryPlayerId === subInId
    );
    expect(inAppearedBefore).toBe(false);

    // Stats & ratings registered against substitute when participating afterwards
    expect(updated.playerRatings[subInId]).toBeDefined();
  });

  it('5. Troca de posições no minuto 37 inverte slots imediatamente na timeline e no campo', () => {
    const { initialState, fixtureId, baseResult, initialHome, initialAway } = createLiveCareerState();
    const homeClub = initialState.clubs[0];
    const origA = homeClub.tatica.titulares[7];
    const origB = homeClub.tatica.titulares[10];

    const cmd: MatchCommand = {
      id: 'cmd_swap_37',
      minuto: 37,
      segundo: 25,
      commandSeq: 1,
      lado: 'home',
      tipo: 'swap_positions',
      swapSlotA: 7,
      swapSlotB: 10,
      source: 'human',
    };

    const tail = recalculateMatchTail(initialState, {
      fixtureId,
      command: cmd,
      existingCommands: [],
      currentResult: baseResult,
      rev: 1,
    });
    const updated = tail.updatedResult;
    const swapIdx = updated.events.findIndex(
      (e) => e.tipo === 'swap_positions' && e.minuto === 37 && e.segundo === 25
    );
    expect(swapIdx).toBeGreaterThan(-1);

    const afterTeams = resolveTeamsStateFromEvents(
      updated.events.slice(0, swapIdx + 1),
      initialHome,
      initialAway
    );
    expect(afterTeams.home.onPitch[7].id).toBe(origB);
    expect(afterTeams.home.onPitch[10].id).toBe(origA);
  });

  it('6. Aplicação do comando em dois clientes multiplayer (com atraso de rede) sincroniza exatamente no mesmo instante autoritativo', () => {
    const { initialState, fixtureId, baseResult, initialHome, initialAway } = createLiveCareerState();
    liveRoundMetaStore.resetForTests();

    const baseEvents: CareerEventRecord[] = [
      {
        seq: 1,
        k: 'round_started',
        d: {
          mode: 'league',
          round: 1,
          kickoffAt: BASE_NOW + 60_000,
          fixtures: [
            {
              id: fixtureId,
              h: initialState.clubs[0].id,
              a: initialState.clubs[1].id,
            },
          ],
        },
        ts: BASE_NOW + 60_000,
      },
    ];

    let clientA = applyCareerEventsBatch(initialState, baseEvents, 0).state;
    let clientB = applyCareerEventsBatch(initialState, baseEvents, 0).state;

    // Seed initial simulated result onto both clients
    const initA = reconstructDeterministicLiveMatch(clientA, fixtureId)!;
    const initB = reconstructDeterministicLiveMatch(clientB, fixtureId)!;
    clientA = {
      ...clientA,
      fixtures: clientA.fixtures.map((f) => (f.id === fixtureId ? { ...f, result: initA } : f)),
    };
    clientB = {
      ...clientB,
      fixtures: clientB.fixtures.map((f) => (f.id === fixtureId ? { ...f, result: initB } : f)),
    };

    // Simulate network delay: Client A requested 37'12", server timeline clock is already at an event slightly later
    const timeline = buildMatchTimeline(baseResult.events);
    const min37Entry = timeline.entries.find((e) => e.minuto === 37 && e.segundo >= 18);
    expect(min37Entry).toBeDefined();
    const serverElapsedMs = min37Entry!.startMs + Math.floor(min37Entry!.durationMs * 0.5);

    const resolvedInstant = resolveAuthoritativeCommandInstant(
      baseResult.events,
      37,
      12,
      serverElapsedMs
    );
    expect(resolvedInstant.clamped).toBe(true);
    expect(resolvedInstant.minuto).toBe(37);
    expect(resolvedInstant.segundo).toBeGreaterThanOrEqual(min37Entry!.segundo);

    const queuedPayload = {
      novoModelo: 'Jogada pelas pontas',
      novaPostura: 'Pressão',
    };
    const queuedEv: CareerEventRecord = {
      seq: 2,
      k: 'match_command_queued',
      d: {
        commandId: 'srv_cmd_1',
        fixtureId,
        minute: 37,
        second: 12,
        commandSeq: 1,
        side: 'home',
        type: 'tactic',
        payload: queuedPayload,
      },
    };

    const authoritativeCmd: MatchCommand = {
      id: 'srv_cmd_1',
      minuto: resolvedInstant.minuto,
      segundo: resolvedInstant.segundo,
      commandSeq: 1,
      lado: 'home',
      tipo: 'tactic',
      novoModelo: 'Jogada pelas pontas',
      novaPostura: 'Pressão',
      source: 'human',
    };

    const tail = recalculateMatchTail(initialState, {
      fixtureId,
      command: authoritativeCmd,
      existingCommands: [],
      currentResult: initA,
      rev: 1,
    });

    const revEv: CareerEventRecord = {
      seq: 3,
      k: 'fixture_rev',
      d: {
        ...tail.fixtureRevPayload,
        tailEvents: tail.tailEvents,
      } as unknown as Record<string, unknown>,
    };

    // Apply events in both clients
    clientA = applyCareerEventsBatch(clientA, [queuedEv, revEv], 1).state;
    clientB = applyCareerEventsBatch(clientB, [queuedEv, revEv], 1).state;

    // Client B also proves reconstructDeterministicLiveMatch matches merged tail 1:1
    const resA = clientA.fixtures.find((f) => f.id === fixtureId)!.result!;
    const resBReconstructed = reconstructDeterministicLiveMatch(clientB, fixtureId)!;

    expect(clientA.liveCommands[fixtureId]).toEqual(clientB.liveCommands[fixtureId]);
    expect(clientA.liveCommands[fixtureId][0].minuto).toBe(resolvedInstant.minuto);
    expect(clientA.liveCommands[fixtureId][0].segundo).toBe(resolvedInstant.segundo);
    expect(resBReconstructed.homeGoals).toBe(resA.homeGoals);
    expect(resBReconstructed.awayGoals).toBe(resA.awayGoals);
    expect(resBReconstructed.homeStats).toEqual(resA.homeStats);
    expect(resBReconstructed.events.map((e) => `${e.minuto}:${e.segundo}:${e.tipo}:${e.texto}`)).toEqual(
      resA.events.map((e) => `${e.minuto}:${e.segundo}:${e.tipo}:${e.texto}`)
    );

    const teamsA = resolveTeamsStateFromEvents(resA.events, initialHome, initialAway);
    const teamsB = resolveTeamsStateFromEvents(resBReconstructed.events, initialHome, initialAway);
    expect(teamsA.home.posture).toBe('Pressão');
    expect(teamsA.home.model).toBe('Jogada pelas pontas');
    expect(teamsB.home.posture).toBe(teamsA.home.posture);
    expect(teamsB.home.model).toBe(teamsA.home.model);
  });

  it('7. Atualização da página (reload) durante a partida preserva comandos, passado, minuto exato, placar e táticas', () => {
    const { initialState, fixtureId, baseResult, initialHome, initialAway } = createLiveCareerState();
    const homeClub = initialState.clubs[0];
    const subOutId = homeClub.tatica.titulares[9];
    const subInId = homeClub.tatica.banco[0];

    const cmd1: MatchCommand = {
      id: 'reload_cmd_1',
      minuto: 37,
      segundo: 10,
      commandSeq: 1,
      lado: 'home',
      tipo: 'tactic',
      novaPostura: 'Atacar',
      source: 'human',
    };
    const cmd2: MatchCommand = {
      id: 'reload_cmd_2',
      minuto: 37,
      segundo: 20,
      commandSeq: 2,
      lado: 'home',
      tipo: 'tactic',
      novaFormacao: '3-4-3',
      source: 'human',
    };
    const cmd3: MatchCommand = {
      id: 'reload_cmd_3',
      minuto: 37,
      segundo: 30,
      commandSeq: 3,
      lado: 'home',
      tipo: 'substitution',
      playerOutId: subOutId,
      playerInId: subInId,
      source: 'human',
    };

    // Simulate incremental live session before reload
    const step1 = recalculateMatchTail(initialState, {
      fixtureId,
      command: cmd1,
      existingCommands: [],
      currentResult: baseResult,
      rev: 1,
    });
    const step2 = recalculateMatchTail(initialState, {
      fixtureId,
      command: cmd2,
      existingCommands: [cmd1],
      currentResult: step1.updatedResult,
      rev: 2,
    });
    const step3 = recalculateMatchTail(initialState, {
      fixtureId,
      command: cmd3,
      existingCommands: [cmd1, cmd2],
      currentResult: step2.updatedResult,
      rev: 3,
    });
    const liveBeforeReload = step3.updatedResult;

    // Simulate fresh browser reload from clean base state + replayed career_events log
    const replayEvents: CareerEventRecord[] = [
      {
        seq: 1,
        k: 'match_command_queued',
        d: {
          commandId: cmd1.id,
          fixtureId,
          minute: cmd1.minuto,
          second: cmd1.segundo,
          commandSeq: cmd1.commandSeq,
          side: cmd1.lado,
          type: cmd1.tipo,
          payload: { novaPostura: cmd1.novaPostura },
        },
      },
      {
        seq: 2,
        k: 'match_command_queued',
        d: {
          commandId: cmd2.id,
          fixtureId,
          minute: cmd2.minuto,
          second: cmd2.segundo,
          commandSeq: cmd2.commandSeq,
          side: cmd2.lado,
          type: cmd2.tipo,
          payload: { novaFormacao: cmd2.novaFormacao },
        },
      },
      {
        seq: 3,
        k: 'match_command_queued',
        d: {
          commandId: cmd3.id,
          fixtureId,
          minute: cmd3.minuto,
          second: cmd3.segundo,
          commandSeq: cmd3.commandSeq,
          side: cmd3.lado,
          type: cmd3.tipo,
          payload: { playerOutId: subOutId, playerInId: subInId },
        },
      },
    ];

    const reloadedState = applyCareerEventsBatch(initialState, replayEvents, 0).state;
    const reconstructedAfterReload = reconstructDeterministicLiveMatch(reloadedState, fixtureId)!;

    expect(
      [...reloadedState.liveCommands[fixtureId]].sort(compareMatchCommands)
    ).toHaveLength(3);
    expect(reconstructedAfterReload.homeGoals).toBe(liveBeforeReload.homeGoals);
    expect(reconstructedAfterReload.awayGoals).toBe(liveBeforeReload.awayGoals);
    expect(reconstructedAfterReload.homeStats).toEqual(liveBeforeReload.homeStats);
    expect(reconstructedAfterReload.events).toEqual(liveBeforeReload.events);

    // Check playhead consistency right after cmd3 at 37'30"
    const tlBefore = buildMatchTimeline(liveBeforeReload.events);
    const tlReloaded = buildMatchTimeline(reconstructedAfterReload.events);
    expect(tlReloaded.totalDurationMs).toBe(tlBefore.totalDurationMs);

    const subEntry = tlReloaded.entries.find((e) => e.minuto === 37 && e.segundo === 30)!;
    const playheadBefore = computeClockDerivedPlayhead(tlBefore, subEntry.startMs + 200);
    const playheadAfter = computeClockDerivedPlayhead(tlReloaded, subEntry.startMs + 200);
    expect(playheadAfter).toEqual(playheadBefore);

    const teamsAtReloadPoint = resolveTeamsStateFromEvents(
      reconstructedAfterReload.events.slice(0, playheadAfter.index + 1),
      initialHome,
      initialAway
    );
    expect(teamsAtReloadPoint.home.posture).toBe('Atacar');
    expect(teamsAtReloadPoint.home.formation).toBe('3-4-3');
    expect(teamsAtReloadPoint.home.onPitch[9].id).toBe(subInId);
    expect(teamsAtReloadPoint.home.onPitch.some((p) => p.id === subOutId)).toBe(false);

    // Also test mergeFixtureTailResult directly with fromSecond precision
    const mergedViaTail = mergeFixtureTailResult(step2.updatedResult, {
      fromMinute: 37,
      fromSecond: 30,
      homeGoals: step3.updatedResult.homeGoals,
      awayGoals: step3.updatedResult.awayGoals,
      tailEvents: step3.tailEvents,
    });
    expect(mergedViaTail.events.length).toBe(liveBeforeReload.events.length);
    expect(mergedViaTail.homeGoals).toBe(liveBeforeReload.homeGoals);
  });
});
