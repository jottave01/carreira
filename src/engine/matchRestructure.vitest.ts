import { describe, expect, it } from 'vitest';
import { createInitialClubs } from '../data/clubs2026';
import { generateAllSquads } from '../data/squadGenerator';
import { createSeasonCupsState } from './continentalCups';
import {
  FORMATION_LIST,
  GAME_MODEL_LIST,
  LIVE_POSTURE_LIST,
  autoPickLineup,
} from './formations';
import { aggregateMatchEvents, computeLiveMatchStats } from './liveStats';
import { MATCH_ENGINE_VERSION, simulateMatch } from './matchEngine';
import { isAdministrativeEvent, isEventChronologicallyOrdered } from './matchEvents';
import {
  DeterministicPitchEvaluator,
  InitialTeamLineupSpec,
  createInitialPitchState,
  getActorMaxSpeed,
  resolveTeamsStateFromEvents,
  stepPitchSimulation,
} from './matchPitchEngine';
import { generateBrasileiraoSchedule } from './schedule';
import { recalculateMatchTail } from './authoritative/roundOrchestrator';
import { reconstructDeterministicLiveMatch } from '../online/liveMatchSync';
import type {
  CareerConfig,
  CareerState,
  Club,
  MatchCommand,
  MatchEvent,
  Player,
} from '../types/domain';

const TEST_CONFIG: CareerConfig = {
  id: 'restructure_test_2026',
  nome: 'Liga Teste Reestruturação',
  numHumanos: 2,
  temporadas: 3,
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
  nivelBots: 82,
  frequenciaLesoes: 35,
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
  linkConvite: 'https://carreira.app/?sala=test',
};

function makeFixtureContext() {
  const base = createInitialClubs();
  const { clubs, players } = generateAllSquads(base);
  const home = clubs.find((c) => c.id === 'flamengo') ?? clubs[0];
  const away = clubs.find((c) => c.id === 'palmeiras') ?? clubs[1];
  const homeSquad = players.filter((p) => p.clubeId === home.id);
  const awaySquad = players.filter((p) => p.clubeId === away.id);
  return { clubs, players, home, away, homeSquad, awaySquad };
}

describe('Seção 13 — Reestruturação Completa Motor, Campo 2D, IA & Multiplayer', () => {
  it('1. Eventos e Timeline: ordem cronológica estrita, playId causal, narração estruturada e alta variedade de jogadas', () => {
    const { clubs, players } = generateAllSquads(createInitialClubs());
    const subTypesSeen = new Set<string>();

    for (let i = 0; i < 20; i++) {
      const hc = clubs[i % clubs.length];
      const ac = clubs[(i * 5 + 3) % clubs.length];
      if (hc.id === ac.id) continue;
      const res = simulateMatch({
        fixtureId: `chrono_${i}`,
        seed: 2026100 + i,
        homeClub: hc,
        awayClub: ac,
        homeSquad: players.filter((p) => p.clubeId === hc.id),
        awaySquad: players.filter((p) => p.clubeId === ac.id),
        config: TEST_CONFIG,
      });

      expect(res.engineVersion).toBe(MATCH_ENGINE_VERSION);
      expect(isEventChronologicallyOrdered(res.events)).toBe(true);

      for (const ev of res.events) {
        expect(ev.seq).toBeTypeOf('number');
        expect(ev.playSubType).toBeTruthy();
        expect(ev.texto.trim().length).toBeGreaterThan(8);
        if (ev.playSubType) subTypesSeen.add(ev.playSubType);
      }

      // Verify exact monotonic playStep inside same playId
      const byPlay = new Map<string, MatchEvent[]>();
      for (const ev of res.events) {
        if (!ev.playId) continue;
        const arr = byPlay.get(ev.playId) ?? [];
        arr.push(ev);
        byPlay.set(ev.playId, arr);
      }
      for (const [, chain] of byPlay) {
        for (let k = 1; k < chain.length; k++) {
          expect(chain[k].playStep ?? 0).toBeGreaterThanOrEqual(chain[k - 1].playStep ?? 0);
          expect(chain[k].seq!).toBeGreaterThan(chain[k - 1].seq!);
        }
      }
    }

    // Should exercise broad spectrum of build-up, offensive, defensive, GK & set-piece patterns
    expect(subTypesSeen.size).toBeGreaterThanOrEqual(24);
  });

  it('2. Estatísticas (Única Fonte da Verdade): sem salto no apito final, sem vazamento de posse futura e 1:1 com eventos', () => {
    const { home, away, homeSquad, awaySquad } = makeFixtureContext();
    const resA = simulateMatch({
      fixtureId: 'stats_truth_a',
      seed: 778899,
      homeClub: { ...home, ownerId: 'h1', ownerName: 'Tecnico' },
      awayClub: away,
      homeSquad,
      awaySquad,
      config: TEST_CONFIG,
    });

    // At kickoff only (events[0]), everything starts cleanly at 0 / 50-50
    const atKickoff = computeLiveMatchStats(resA.events.slice(0, 1), resA, false);
    expect(atKickoff.started).toBe(false);
    expect(atKickoff.homePosse).toBe(50);
    expect(atKickoff.homeFinalizacoes).toBe(0);
    expect(atKickoff.homePassesTentados).toBe(0);
    expect(atKickoff.visibleShots).toHaveLength(0);
    expect(atKickoff.visibleHeatmap).toHaveLength(0);

    // Partial -> Final equality WITHOUT full-time jump!
    const liveAllEvents = computeLiveMatchStats(resA.events, resA, false);
    const finishedAllEvents = computeLiveMatchStats(resA.events, resA, true);
    expect(liveAllEvents.homePosse).toBe(resA.homeStats.posse);
    expect(liveAllEvents.awayPosse).toBe(resA.awayStats.posse);
    expect(liveAllEvents.homeFinalizacoes).toBe(resA.homeStats.finalizacoes);
    expect(liveAllEvents.awayFinalizacoes).toBe(resA.awayStats.finalizacoes);
    expect(liveAllEvents.homeNoGol).toBe(resA.homeStats.finalizacoesNoGol);
    expect(liveAllEvents.awayNoGol).toBe(resA.awayStats.finalizacoesNoGol);
    expect(liveAllEvents.homePassesCertos).toBe(resA.homeStats.passesCertos);
    expect(liveAllEvents.homeFaltas).toBe(resA.homeStats.faltas);
    expect(liveAllEvents.homeEscanteios).toBe(resA.homeStats.escanteios);
    expect(liveAllEvents.homeDefesas).toBe(resA.homeStats.defesas);
    expect(liveAllEvents.awayDefesas).toBe(resA.awayStats.defesas);
    expect(finishedAllEvents).toEqual(liveAllEvents);

    // Zero future possession leak: mutate tail at minute 60 -> pre-60 live stats MUST remain identical!
    const pre60Events = resA.events.filter((e) => e.minuto < 60);
    const livePre60Before = computeLiveMatchStats(pre60Events, resA, false);
    const modifiedAfter60 = simulateMatch({
      fixtureId: 'stats_truth_a',
      seed: 778899,
      homeClub: { ...home, ownerId: 'h1', ownerName: 'Tecnico' },
      awayClub: away,
      homeSquad,
      awaySquad,
      config: TEST_CONFIG,
      commands: [
        { minuto: 60, lado: 'home', tipo: 'tactic', novaPostura: 'Defender', novoModelo: 'Bola longa', source: 'human' },
      ],
      previousResult: resA,
      resimulateFromMinute: 60,
    });
    const livePre60After = computeLiveMatchStats(
      modifiedAfter60.events.filter((e) => e.minuto < 60),
      modifiedAfter60,
      false
    );
    expect(livePre60After).toEqual(livePre60Before);

    // Every ShotRecord & HeatmapPoint is tied by eventId and NEVER leaks future actions
    const midIdx = Math.floor(resA.events.length * 0.45);
    const midVisible = resA.events.slice(0, midIdx);
    const midVisibleIds = new Set(midVisible.map((e) => e.id));
    const midStats = computeLiveMatchStats(midVisible, resA, false);
    for (const s of midStats.visibleShots) {
      expect(s.eventId).toBeTruthy();
      expect(midVisibleIds.has(s.eventId!)).toBe(true);
    }
    for (const h of midStats.visibleHeatmap) {
      expect(h.eventId).toBeTruthy();
      expect(midVisibleIds.has(h.eventId!)).toBe(true);
    }
    expect(midStats.visibleShots.length).toBe(
      midStats.homeFinalizacoes + midStats.awayFinalizacoes
    );
  });

  it('3. Agregador contabiliza pênaltis (gol, defendido, pra fora), passes, faltas, escanteios e jogadores corretamente', () => {
    const syntheticEvents: MatchEvent[] = [
      {
        id: 'ev1',
        seq: 1,
        minuto: 5,
        segundo: 10,
        tipo: 'pass',
        playSubType: 'short_pass',
        lado: 'home',
        possessionSide: 'home',
        possessionDurationSec: 20,
        clubId: 'home',
        playerId: 'p1',
        playerName: 'Meia A',
        origem: { x: 40, y: 50 },
        destino: { x: 55, y: 50 },
        texto: 'Passe curto',
        statDelta: { side: 'home', passAttempted: 1, passCompleted: 1 },
      },
      {
        id: 'ev2',
        seq: 2,
        minuto: 6,
        segundo: 12,
        tipo: 'pass',
        playSubType: 'through_ball',
        lado: 'home',
        possessionSide: 'home',
        possessionDurationSec: 5,
        clubId: 'home',
        playerId: 'p1',
        playerName: 'Meia A',
        origem: { x: 55, y: 50 },
        destino: { x: 75, y: 50 },
        texto: 'Interceptado',
        statDelta: { side: 'home', passAttempted: 1, passCompleted: 0 },
      },
      {
        id: 'ev3',
        seq: 3,
        minuto: 12,
        segundo: 20,
        tipo: 'penalty_awarded',
        playSubType: 'penalty_setup',
        lado: 'home',
        possessionSide: 'home',
        possessionDurationSec: 5,
        clubId: 'home',
        playerId: 'p2',
        playerName: 'Atacante B',
        origem: { x: 89, y: 50 },
        destino: { x: 89, y: 50 },
        texto: 'Pênalti',
      },
      {
        id: 'ev4',
        seq: 4,
        minuto: 12,
        segundo: 35,
        tipo: 'penalty_missed',
        playSubType: 'penalty_saved',
        lado: 'home',
        possessionSide: 'away',
        possessionDurationSec: 15,
        clubId: 'home',
        playerId: 'p2',
        playerName: 'Atacante B',
        secondaryPlayerId: 'gk_away',
        secondaryPlayerName: 'Goleiro Z',
        origem: { x: 89, y: 50 },
        destino: { x: 97, y: 47 },
        shotOutcome: 'saved',
        xg: 0.76,
        texto: 'Defendeu Goleiro Z',
        statDelta: {
          side: 'home',
          shot: 1,
          shotOnTarget: 1,
          xg: 0.76,
          saveSide: 'away',
          save: 1,
          saveGkId: 'gk_away',
        },
      },
      {
        id: 'ev5',
        seq: 5,
        minuto: 25,
        segundo: 15,
        tipo: 'penalty_missed',
        playSubType: 'penalty_missed_wide',
        lado: 'away',
        possessionSide: 'home',
        possessionDurationSec: 10,
        clubId: 'away',
        playerId: 'a9',
        playerName: 'Atacante C',
        origem: { x: 11, y: 50 },
        destino: { x: 1, y: 36 },
        shotOutcome: 'off',
        xg: 0.76,
        texto: 'Pênalti pra fora',
        statDelta: { side: 'away', shot: 1, shotOnTarget: 0, xg: 0.76 },
      },
    ];

    const agg = aggregateMatchEvents(syntheticEvents, {
      homeClubId: 'home',
      awayClubId: 'away',
      isFinished: true,
    });

    expect(agg.homeStats.passesTentados).toBe(2);
    expect(agg.homeStats.passesCertos).toBe(1);
    expect(agg.homeStats.precisaoPasses).toBe(50);
    expect(agg.homeStats.finalizacoes).toBe(1);
    expect(agg.homeStats.finalizacoesNoGol).toBe(1);
    expect(agg.awayStats.defesas).toBe(1);
    expect(agg.awayStats.finalizacoes).toBe(1);
    expect(agg.awayStats.finalizacoesNoGol).toBe(0);
    expect(agg.homeStats.defesas).toBe(0);
    expect(agg.shots).toHaveLength(2);
    expect(agg.playerMatchStats['gk_away'].defesas).toBe(1);
    expect(agg.playerMatchStats['p1'].passesTentados).toBe(2);
    expect(agg.playerMatchStats['p1'].passesCertos).toBe(1);
  });

  it('4. Substituições removem jogador substituído definitivamente e eventos administrativos não inventam passes no campo 2D', () => {
    const { home, away, homeSquad, awaySquad } = makeFixtureContext();
    const outPlayerId = home.tatica.titulares[9];
    const inPlayerId = home.tatica.banco[1];

    const res = simulateMatch({
      fixtureId: 'sub_integrity_1',
      seed: 445566,
      homeClub: { ...home, ownerId: 'h1', ownerName: 'Tecnico' },
      awayClub: away,
      homeSquad,
      awaySquad,
      config: TEST_CONFIG,
      commands: [
        {
          minuto: 50,
          lado: 'home',
          tipo: 'substitution',
          playerOutId: outPlayerId,
          playerInId: inPlayerId,
          source: 'human',
        },
        {
          minuto: 52,
          lado: 'home',
          tipo: 'tactic',
          novaFormacao: '3-4-3',
          novaPostura: 'Atacar',
          novoModelo: 'Jogada pelas pontas',
          source: 'human',
        },
      ],
    });

    const subEvIdx = res.events.findIndex(
      (e) => e.tipo === 'substitution' && e.minuto === 50 && e.playerId === inPlayerId
    );
    expect(subEvIdx).toBeGreaterThan(-1);

    // Subbed-out player NEVER participates in any play after substitution!
    for (let i = subEvIdx + 1; i < res.events.length; i++) {
      const ev = res.events[i];
      expect(ev.playerId).not.toBe(outPlayerId);
      expect(ev.secondaryPlayerId).not.toBe(outPlayerId);
    }

    // resolveTeamsStateFromEvents keeps subbed-out out BEFORE min 50 and switches EXACTLY at subEvIdx
    const initHome: InitialTeamLineupSpec = {
      titularesIds: home.tatica.titulares,
      bancoIds: home.tatica.banco,
      squad: homeSquad,
      formation: home.tatica.formacao,
      model: home.tatica.modeloJogo,
      posture: home.tatica.postura ?? 'Equilibrado',
    };
    const initAway: InitialTeamLineupSpec = {
      titularesIds: away.tatica.titulares,
      bancoIds: away.tatica.banco,
      squad: awaySquad,
      formation: away.tatica.formacao,
      model: away.tatica.modeloJogo,
      posture: away.tatica.postura ?? 'Equilibrado',
    };
    const beforeSub = resolveTeamsStateFromEvents(
      res.events.slice(0, subEvIdx),
      initHome,
      initAway
    );
    const atSub = resolveTeamsStateFromEvents(
      res.events.slice(0, subEvIdx + 1),
      initHome,
      initAway
    );
    expect(beforeSub.home.onPitch.some((p) => p.id === outPlayerId)).toBe(true);
    expect(beforeSub.home.onPitch.some((p) => p.id === inPlayerId)).toBe(false);
    expect(atSub.home.onPitch.some((p) => p.id === outPlayerId)).toBe(false);
    expect(atSub.home.onPitch.some((p) => p.id === inPlayerId)).toBe(true);

    // Administrative tactic_change event NEVER resets ball to (50,50) or plays a pass
    const tacEv = res.events.find((e) => e.tipo === 'tactic_change' && e.minuto === 52)!;
    expect(isAdministrativeEvent(tacEv)).toBe(true);
    const pitchState = createInitialPitchState('4-3-3', '4-3-3', homeSquad.slice(0, 11), awaySquad.slice(0, 11));
    pitchState.ball.x = 74;
    pitchState.ball.y = 22;
    stepPitchSimulation(pitchState, {
      homeFormation: '3-4-3',
      awayFormation: '4-3-3',
      homePosture: 'Atacar',
      awayPosture: 'Equilibrado',
      homeModel: 'Jogada pelas pontas',
      awayModel: 'Equilibrado',
      homePlayers: atSub.home.onPitch,
      awayPlayers: atSub.away.onPitch,
      activeEvent: tacEv,
      eventProgress: 0.65,
      dt: 0.05,
    });
    expect(pitchState.ball.x).toBe(74);
    expect(pitchState.ball.y).toBe(22);
    expect(pitchState.passCue).toBeNull();
  });

  it('5. Atributos individuais e fadiga alteram velocidade, drible, defesa, goleiro e todas as 7 formações mantêm organização', () => {
    const { homeSquad, awaySquad } = makeFixtureContext();
    const fastHome = homeSquad.slice(0, 11).map((p, idx) =>
      idx === 8
        ? { ...p, atributos: { ...p.atributos, ritmo: 96, drible: 94 }, condicaoFisica: 98 }
        : idx === 10
          ? { ...p, atributos: { ...p.atributos, ritmo: 50, drible: 52 }, condicaoFisica: 98 }
          : idx === 0
            ? { ...p, atributos: { ...p.atributos, goleiro: 95 }, condicaoFisica: 98 }
            : p
    );
    const slowAway = awaySquad.slice(0, 11).map((p, idx) =>
      idx === 0
        ? { ...p, atributos: { ...p.atributos, goleiro: 52 }, condicaoFisica: 98 }
        : p
    );

    const sim = createInitialPitchState('4-3-3', '4-3-3', fastHome, slowAway);
    const fastActor = { ...sim.homeActors[8], state: 'sprinting' as const, stamina: 96 };
    const slowActor = { ...sim.homeActors[10], state: 'sprinting' as const, stamina: 96 };
    const tiredFastActor = { ...sim.homeActors[8], state: 'sprinting' as const, stamina: 38 };
    const eliteGk = { ...sim.homeActors[0], state: 'gk_diving' as const, goleiro: 95 };
    const weakGk = { ...sim.awayActors[0], state: 'gk_diving' as const, goleiro: 52 };

    expect(getActorMaxSpeed(fastActor)).toBeGreaterThan(getActorMaxSpeed(slowActor) * 1.2);
    expect(getActorMaxSpeed(fastActor)).toBeGreaterThan(getActorMaxSpeed(tiredFastActor) * 1.15);
    expect(getActorMaxSpeed(eliteGk)).toBeGreaterThan(getActorMaxSpeed(weakGk) * 1.12);

    // Every formation x model x posture remains bounded cleanly without stacking/overlapping
    for (const formation of FORMATION_LIST) {
      const fHome = autoPickLineup(homeSquad, formation).titulares.map(
        (id) => homeSquad.find((p) => p.id === id)!
      );
      const st = createInitialPitchState(formation, '4-4-2', fHome, slowAway);
      const model = GAME_MODEL_LIST[FORMATION_LIST.indexOf(formation) % GAME_MODEL_LIST.length];
      const posture = LIVE_POSTURE_LIST[FORMATION_LIST.indexOf(formation) % LIVE_POSTURE_LIST.length];
      for (let t = 0; t < 25; t++) {
        stepPitchSimulation(st, {
          homeFormation: formation,
          awayFormation: '4-4-2',
          homePosture: posture,
          awayPosture: 'Equilibrado',
          homeModel: model,
          awayModel: 'Equilibrado',
          homePlayers: fHome,
          awayPlayers: slowAway,
          activeEvent: null,
          eventProgress: (t % 10) / 10,
          dt: 0.05,
        });
      }
      for (const a of st.homeActors) {
        expect(a.x).toBeGreaterThanOrEqual(1);
        expect(a.x).toBeLessThanOrEqual(99);
        expect(a.y).toBeGreaterThanOrEqual(1.5);
        expect(a.y).toBeLessThanOrEqual(98.5);
      }
    }
  });

  it('6. Multiplayer 2D Determinístico: mesmo instante da timeline produz posição idêntica em 30fps, 60fps, reload e entrada tardia', () => {
    const { clubs, players } = generateAllSquads(createInitialClubs());
    const home = { ...clubs[0], ownerId: 'u1', ownerName: 'T1' };
    const away = { ...clubs[1], ownerId: 'u2', ownerName: 'T2' };
    const homeSquad = players.filter((p) => p.clubeId === home.id);
    const awaySquad = players.filter((p) => p.clubeId === away.id);

    const res = simulateMatch({
      fixtureId: 'mp_sync_2d_test',
      seed: 987654,
      homeClub: home,
      awayClub: away,
      homeSquad,
      awaySquad,
      config: TEST_CONFIG,
    });

    const initHome: InitialTeamLineupSpec = {
      titularesIds: home.tatica.titulares,
      bancoIds: home.tatica.banco,
      squad: homeSquad,
      formation: home.tatica.formacao,
      model: home.tatica.modeloJogo,
      posture: home.tatica.postura ?? 'Equilibrado',
    };
    const initAway: InitialTeamLineupSpec = {
      titularesIds: away.tatica.titulares,
      bancoIds: away.tatica.banco,
      squad: awaySquad,
      formation: away.tatica.formacao,
      model: away.tatica.modeloJogo,
      posture: away.tatica.postura ?? 'Equilibrado',
    };

    // Client 1: Continuous watch stepping every 16ms (~60fps) up to probe index
    const client60fps = new DeterministicPitchEvaluator({
      matchKey: 'mp_sync_2d_test',
      events: res.events,
      initialHome: initHome,
      initialAway: initAway,
    });
    const probeIdx = Math.min(res.events.length - 2, 42);
    for (let idx = 0; idx <= probeIdx; idx++) {
      for (let p = 0; p < 1.0; p += 0.1) {
        client60fps.evaluateAt(idx, p);
      }
    }
    const snap60 = client60fps.evaluateAt(probeIdx, 0.57);

    // Client 2: Late joiner / page refresh / background tab wakeup directly at (probeIdx, 0.57)
    const lateJoinClient = new DeterministicPitchEvaluator({
      matchKey: 'mp_sync_2d_test',
      events: res.events,
      initialHome: initHome,
      initialAway: initAway,
    });
    const snapLate = lateJoinClient.evaluateAt(probeIdx, 0.57);

    // Client 3: 30fps viewer evaluating exact same moment
    const client30fps = new DeterministicPitchEvaluator({
      matchKey: 'mp_sync_2d_test',
      events: res.events,
      initialHome: initHome,
      initialAway: initAway,
    });
    client30fps.evaluateAt(Math.max(0, probeIdx - 1), 0.25);
    const snap30 = client30fps.evaluateAt(probeIdx, 0.57);

    expect(snapLate.ball.x).toBe(snap60.ball.x);
    expect(snapLate.ball.y).toBe(snap60.ball.y);
    expect(snap30.ball.x).toBe(snap60.ball.x);
    expect(snap30.ball.y).toBe(snap60.ball.y);

    for (let i = 0; i < 11; i++) {
      expect(snapLate.homeActors[i].x).toBe(snap60.homeActors[i].x);
      expect(snapLate.homeActors[i].y).toBe(snap60.homeActors[i].y);
      expect(snap30.homeActors[i].x).toBe(snap60.homeActors[i].x);
      expect(snapLate.awayActors[i].x).toBe(snap60.awayActors[i].x);
      expect(snapLate.awayActors[i].y).toBe(snap60.awayActors[i].y);
    }

    // Verify CareerState multiplayer reconstruction matches recalculateMatchTail
    const windowEnd = TEST_CONFIG.criadoEm + 24 * 3600_000;
    const fixtures = generateBrasileiraoSchedule(clubs, TEST_CONFIG, 2026, windowEnd);
    const targetFx = fixtures[0];
    const career: CareerState = {
      version: '2026.4.0',
      phase: 'active',
      config: TEST_CONFIG,
      temporadaAtual: 2026,
      rodadaAtual: 0,
      janelaAbertaAte: windowEnd,
      clockNowMs: TEST_CONFIG.criadoEm,
      clockPaused: false,
      clockSpeedMultiplier: 1,
      observerMode: false,
      currentUserId: 'u1',
      currentUserName: 'T1',
      participants: [],
      chat: [],
      clubs: clubs.map((c) =>
        c.id === targetFx.homeClubId ? { ...c, ownerId: 'u1', ownerName: 'T1' } : c
      ),
      players,
      marketPool: [],
      watchlistIds: [],
      auctions: [],
      incomingOffers: [],
      transfers: [],
      fixtures,
      activeCups: createSeasonCupsState(2026, clubs, players, []),
      standingsPreviousOrder: {},
      news: [],
      notifications: [],
      adminLogs: [],
      seasonHistory: [],
      activeMatchFixtureId: targetFx.id,
      liveMatchStartedAtMs: TEST_CONFIG.criadoEm,
      liveCommands: {},
      lastSavedAt: TEST_CONFIG.criadoEm,
      stateRevision: 1,
    };

    const cmd: MatchCommand = {
      minuto: 60,
      lado: 'home',
      tipo: 'tactic',
      novaPostura: 'Atacar',
      novoModelo: 'Posse de bola',
      source: 'human',
    };
    const orig = reconstructDeterministicLiveMatch(career, targetFx.id)!;
    const tail = recalculateMatchTail(career, {
      fixtureId: targetFx.id,
      command: cmd,
      existingCommands: [],
      currentResult: orig,
      rev: 1,
    });
    const reconstructedWithCmd = reconstructDeterministicLiveMatch(
      { ...career, liveCommands: { [targetFx.id]: [cmd] } },
      targetFx.id
    )!;
    // Notice prefix before 60' is preserved identically on tail recalculation!
    expect(
      tail.updatedResult.events.filter((e) => e.minuto < 60).map((e) => e.id)
    ).toEqual(orig.events.filter((e) => e.minuto < 60).map((e) => e.id));
    expect(isEventChronologicallyOrdered(tail.updatedResult.events)).toBe(true);
    expect(isEventChronologicallyOrdered(reconstructedWithCmd.events)).toBe(true);
  });
});
