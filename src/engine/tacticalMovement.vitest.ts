import { describe, expect, it } from 'vitest';
import { createInitialClubs } from '../data/clubs2026';
import { generateAllSquads } from '../data/squadGenerator';
import { autoPickLineup } from './formations';
import { simulateMatch } from './matchEngine';
import {
  DeterministicPitchEvaluator,
  InitialTeamLineupSpec,
  createInitialPitchState,
  getActorMaxSpeed,
  stepPitchSimulation,
} from './matchPitchEngine';
import {
  computeFormationLineMetrics,
  computeTacticalCompetencies,
  getStrategyMovementProfile,
  resolveActorTacticalRole,
  selectPressingAndCoverSlots,
} from './pitchTacticalAI';
import type { CareerConfig, FormationName, GameModel, LivePosture, MatchEvent, Player } from '../types/domain';

const TEST_CONFIG: CareerConfig = {
  id: 'tactical_ai_test_2026',
  nome: 'Liga IA Tática',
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
  criadoEm: 1780000000000,
  linkConvite: 'https://carreira.app/?sala=tactical',
};

function makeMatchPlayers() {
  const base = createInitialClubs();
  const { clubs, players } = generateAllSquads(base);
  const home = clubs[0];
  const away = clubs[1];
  const homeSquad = players.filter((p) => p.clubeId === home.id);
  const awaySquad = players.filter((p) => p.clubeId === away.id);
  return { home, away, homeSquad, awaySquad };
}

function makeOpenPlayEvent(params: {
  id: string;
  lado: 'home' | 'away';
  possessionSide: 'home' | 'away';
  origem: { x: number; y: number };
  destino: { x: number; y: number };
  playerId?: string;
  secondaryPlayerId?: string;
  tipo?: MatchEvent['tipo'];
  playSubType?: MatchEvent['playSubType'];
}): MatchEvent {
  return {
    id: params.id,
    seq: 10,
    minuto: 30,
    segundo: 15,
    tipo: params.tipo ?? 'pass',
    playSubType: params.playSubType ?? 'short_pass',
    actionOutcome: 'completed',
    lado: params.lado,
    possessionSide: params.possessionSide,
    possessionDurationSec: 4,
    playerId: params.playerId,
    secondaryPlayerId: params.secondaryPlayerId,
    origem: params.origem,
    destino: params.destino,
    texto: 'Lance tático em andamento.',
  };
}

function stepFrames(
  state: ReturnType<typeof createInitialPitchState>,
  params: Parameters<typeof stepPitchSimulation>[1],
  steps = 45
) {
  for (let i = 0; i < steps; i++) {
    stepPitchSimulation(state, {
      ...params,
      eventProgress: Math.min(0.95, i / Math.max(1, steps)),
    });
  }
  return state;
}

describe('Etapa 3 — Movimentação Tática Inteligente no Campo 2D', () => {
  it('1. Formações diferentes mantêm estrutura contínua, ordenação de setores e espaçamento', () => {
    const { homeSquad, awaySquad } = makeMatchPlayers();
    const awayLineup = autoPickLineup(awaySquad, '4-4-2').titulares.map(
      (id) => awaySquad.find((p) => p.id === id)!
    );

    const formations: FormationName[] = ['5-3-2', '4-3-3', '3-4-3', '4-2-3-1'];
    const metricsByFormation: Record<string, ReturnType<typeof computeFormationLineMetrics>> = {};

    for (const f of formations) {
      const homeLineup = autoPickLineup(homeSquad, f).titulares.map(
        (id) => homeSquad.find((p) => p.id === id)!
      );
      const sim = createInitialPitchState(f, '4-4-2', homeLineup, awayLineup);
      const ev = makeOpenPlayEvent({
        id: `form_${f}`,
        lado: 'home',
        possessionSide: 'home',
        origem: { x: 52, y: 45 },
        destino: { x: 64, y: 38 },
        playerId: homeLineup[6].id,
        secondaryPlayerId: homeLineup[8].id,
      });

      stepFrames(
        sim,
        {
          homeFormation: f,
          awayFormation: '4-4-2',
          homePosture: 'Equilibrado',
          awayPosture: 'Equilibrado',
          homeModel: 'Equilibrado',
          awayModel: 'Equilibrado',
          homePlayers: homeLineup,
          awayPlayers: awayLineup,
          activeEvent: ev,
          eventProgress: 0.5,
          dt: 0.05,
        },
        45
      );

      const m = computeFormationLineMetrics(sim.homeActors, true, sim.ball.x, sim.ball.y);
      metricsByFormation[f] = m;

      // Sector ordering must hold continuously: DEF < MEI < ATA
      expect(m.defLineX).toBeLessThan(m.midLineX);
      expect(m.midLineX).toBeLessThan(m.attLineX);
      expect(m.minTeammateGap).toBeGreaterThanOrEqual(3.2);
      expect(m.teamWidth).toBeGreaterThan(35);
    }

    // 3-4-3 advances higher than 5-3-2
    expect(metricsByFormation['3-4-3'].attLineX).toBeGreaterThan(
      metricsByFormation['5-3-2'].defLineX + 35
    );
    expect(resolveActorTacticalRole('LE', '3-5-2', 'MEI')).toBe('wingback');
    expect(resolveActorTacticalRole('LE', '4-3-3', 'DEF')).toBe('fullback');
  });

  it('2. Fase ofensiva: lateral avança no corredor da bola com cobertura no lado oposto e apoio de passe', () => {
    const { homeSquad, awaySquad } = makeMatchPlayers();
    const homeLineup = autoPickLineup(homeSquad, '4-3-3').titulares.map(
      (id) => homeSquad.find((p) => p.id === id)!
    );
    const awayLineup = autoPickLineup(awaySquad, '4-4-2').titulares.map(
      (id) => awaySquad.find((p) => p.id === id)!
    );

    const sim = createInitialPitchState('4-3-3', '4-4-2', homeLineup, awayLineup);
    // Left flank attack: ball carried on top wing (y=16)
    const ev = makeOpenPlayEvent({
      id: 'off_flank',
      lado: 'home',
      possessionSide: 'home',
      origem: { x: 64, y: 16 },
      destino: { x: 74, y: 18 },
      playerId: homeLineup[6].id,
      secondaryPlayerId: homeLineup[8].id,
      playSubType: 'individual_dribble',
      tipo: 'dribble',
    });

    stepFrames(
      sim,
      {
        homeFormation: '4-3-3',
        awayFormation: '4-4-2',
        homePosture: 'Atacar',
        awayPosture: 'Defender',
        homeModel: 'Jogada pelas pontas',
        awayModel: 'Contra-ataque',
        homePlayers: homeLineup,
        awayPlayers: awayLineup,
        activeEvent: ev,
        eventProgress: 0.5,
        dt: 0.05,
      },
      50
    );

    const leftFb = sim.homeActors[1]; // LE (ball flank)
    const rightFb = sim.homeActors[4]; // LD (weak flank rest defense)
    const cbLeft = sim.homeActors[2]; // ZAG
    const m = computeFormationLineMetrics(sim.homeActors, true, sim.ball.x, sim.ball.y);

    expect(leftFb.x).toBeGreaterThan(cbLeft.x + 4);
    expect(leftFb.x).toBeGreaterThan(rightFb.x + 3);
    expect(m.supportOptionsNearBall).toBeGreaterThanOrEqual(2);
    expect(m.minTeammateGap).toBeGreaterThanOrEqual(3.2);
  });

  it('3. Fase defensiva: apenas 1 pressionador + 1 cobertura (sem enxame), zagueiros na área e atacante sem recuo excessivo', () => {
    const { homeSquad, awaySquad } = makeMatchPlayers();
    const homeLineup = autoPickLineup(homeSquad, '4-3-3').titulares.map(
      (id) => homeSquad.find((p) => p.id === id)!
    );
    const awayLineup = autoPickLineup(awaySquad, '4-4-2').titulares.map(
      (id) => awaySquad.find((p) => p.id === id)!
    );

    const sim = createInitialPitchState('4-3-3', '4-4-2', homeLineup, awayLineup);
    const strat = getStrategyMovementProfile('Equilibrado', 'Contra-ataque', false, false);
    const { presserSlot, coverSlot } = selectPressingAndCoverSlots(
      sim.homeActors,
      '4-3-3',
      strat,
      36,
      50,
      true
    );
    expect(presserSlot).toBeGreaterThan(0);
    expect(coverSlot).toBeGreaterThan(0);
    expect(presserSlot).not.toBe(coverSlot);

    // Away team holds possession inside home's half (x=36)
    const ev = makeOpenPlayEvent({
      id: 'def_phase',
      lado: 'away',
      possessionSide: 'away',
      origem: { x: 40, y: 50 },
      destino: { x: 34, y: 48 },
      playerId: awayLineup[7].id,
      secondaryPlayerId: awayLineup[9].id,
    });

    stepFrames(
      sim,
      {
        homeFormation: '4-3-3',
        awayFormation: '4-4-2',
        homePosture: 'Equilibrado',
        awayPosture: 'Atacar',
        homeModel: 'Contra-ataque',
        awayModel: 'Posse de bola',
        homePlayers: homeLineup,
        awayPlayers: awayLineup,
        activeEvent: ev,
        eventProgress: 0.5,
        dt: 0.05,
      },
      55
    );

    // Players do not swarm blindly onto the ball
    const swarmingCount = sim.homeActors.filter(
      (a) => !a.isGk && Math.hypot(a.x - sim.ball.x, a.y - sim.ball.y) < 7.5
    ).length;
    expect(swarmingCount).toBeLessThanOrEqual(3);

    // Both CBs stay protecting goal-side in central defensive zone
    const cb1 = sim.homeActors[2];
    const cb2 = sim.homeActors[3];
    expect(cb1.x).toBeLessThan(sim.ball.x);
    expect(cb2.x).toBeLessThan(sim.ball.x);
    expect(cb1.y).toBeGreaterThanOrEqual(24);
    expect(cb2.y).toBeLessThanOrEqual(76);

    // Central striker holds counter outlet instead of dropping inside own penalty box
    const striker = sim.homeActors[9];
    expect(striker.x).toBeGreaterThanOrEqual(36);
  });

  it('4. Estratégias (Atacar, Defender, Pressão, Contra-ataque, Posse de bola) alteram o posicionamento coletivo e respondem a comandos', () => {
    const { home, away, homeSquad, awaySquad } = makeMatchPlayers();
    const homeLineup = autoPickLineup(homeSquad, '4-3-3').titulares.map(
      (id) => homeSquad.find((p) => p.id === id)!
    );
    const awayLineup = autoPickLineup(awaySquad, '4-4-2').titulares.map(
      (id) => awaySquad.find((p) => p.id === id)!
    );

    const runWithStrategy = (
      posture: LivePosture,
      model: GameModel,
      possession: 'home' | 'away',
      ballPt = { x: 50, y: 50 }
    ) => {
      const sim = createInitialPitchState('4-3-3', '4-4-2', homeLineup, awayLineup);
      const ev = makeOpenPlayEvent({
        id: `strat_${posture}_${model}`,
        lado: possession,
        possessionSide: possession,
        origem: ballPt,
        destino: { x: ballPt.x + (possession === 'home' ? 8 : -8), y: ballPt.y },
        playerId: possession === 'home' ? homeLineup[6].id : awayLineup[6].id,
        secondaryPlayerId: possession === 'home' ? homeLineup[9].id : awayLineup[9].id,
      });
      stepFrames(
        sim,
        {
          homeFormation: '4-3-3',
          awayFormation: '4-4-2',
          homePosture: posture,
          awayPosture: 'Equilibrado',
          homeModel: model,
          awayModel: 'Equilibrado',
          homePlayers: homeLineup,
          awayPlayers: awayLineup,
          activeEvent: ev,
          eventProgress: 0.5,
          dt: 0.05,
        },
        55
      );
      return computeFormationLineMetrics(sim.homeActors, true, sim.ball.x, sim.ball.y);
    };

    const mAttack = runWithStrategy('Atacar', 'Equilibrado', 'home');
    const mDefend = runWithStrategy('Defender', 'Equilibrado', 'home');
    expect(mAttack.defLineX).toBeGreaterThan(mDefend.defLineX + 5);
    expect(mAttack.attLineX).toBeGreaterThan(mDefend.attLineX + 5);

    const mHighPressNoBall = runWithStrategy('Pressão', 'Equilibrado', 'away', { x: 46, y: 50 });
    const mLowBlockNoBall = runWithStrategy('Defender', 'Contra-ataque', 'away', { x: 46, y: 50 });
    expect(mHighPressNoBall.defLineX).toBeGreaterThan(mLowBlockNoBall.defLineX + 9);
    expect(mHighPressNoBall.midLineX).toBeGreaterThan(mLowBlockNoBall.midLineX + 8);

    const mWings = runWithStrategy('Equilibrado', 'Jogada pelas pontas', 'home');
    const mPoss = runWithStrategy('Equilibrado', 'Posse de bola', 'home');
    const mLong = runWithStrategy('Equilibrado', 'Bola longa', 'home');
    expect(mWings.teamWidth).toBeGreaterThan(mLowBlockNoBall.teamWidth + 6);
    expect(mLong.teamLength).toBeGreaterThan(mPoss.teamLength);

    // Live instant tactic_change command (`Defender` -> `Pressão` at 37'15") changes live evaluator height!
    const homeDefClub = {
      ...home,
      tatica: { ...home.tatica, formacao: '4-3-3' as const, titulares: homeLineup.map((p) => p.id), postura: 'Defender' as const },
    };
    const awayEqClub = {
      ...away,
      tatica: { ...away.tatica, formacao: '4-4-2' as const, titulares: awayLineup.map((p) => p.id) },
    };
    const res = simulateMatch({
      fixtureId: 'tac_live_move_test',
      seed: 2026303,
      homeClub: homeDefClub,
      awayClub: awayEqClub,
      homeSquad,
      awaySquad,
      config: TEST_CONFIG,
      commands: [
        {
          id: 'c_press_37',
          minuto: 37,
          segundo: 15,
          commandSeq: 1,
          lado: 'home',
          tipo: 'tactic',
          novaPostura: 'Pressão',
          source: 'human',
        },
      ],
    });

    const tacIdx = res.events.findIndex(
      (e) => e.tipo === 'tactic_change' && e.minuto === 37 && e.segundo === 15
    );
    expect(tacIdx).toBeGreaterThan(-1);

    const initHome: InitialTeamLineupSpec = {
      titularesIds: homeDefClub.tatica.titulares,
      bancoIds: homeDefClub.tatica.banco,
      squad: homeSquad,
      formation: '4-3-3',
      model: homeDefClub.tatica.modeloJogo,
      posture: 'Defender',
    };
    const initAway: InitialTeamLineupSpec = {
      titularesIds: awayEqClub.tatica.titulares,
      bancoIds: awayEqClub.tatica.banco,
      squad: awaySquad,
      formation: '4-4-2',
      model: awayEqClub.tatica.modeloJogo,
      posture: 'Equilibrado',
    };
    const evaluator = new DeterministicPitchEvaluator({
      matchKey: 'tac_live_move_test',
      events: res.events,
      initialHome: initHome,
      initialAway: initAway,
    });
    const beforeState = evaluator.evaluateAt(Math.max(0, tacIdx - 1), 0.7);
    const afterIdx = Math.min(res.events.length - 2, tacIdx + 4);
    const afterState = evaluator.evaluateAt(afterIdx, 0.8);
    expect(beforeState.homePhase === 'high_press').toBe(false);
    expect(afterState.homeActors[9].x).not.toBe(beforeState.homeActors[9].x);
  });

  it('5. Equipe rápida vs equipe lenta: velocidade, aceleração, profundidade e distância percorrida diferem claramente', () => {
    const { homeSquad, awaySquad } = makeMatchPlayers();
    const baseHome = autoPickLineup(homeSquad, '4-3-3').titulares.map(
      (id) => homeSquad.find((p) => p.id === id)!
    );
    const baseAway = autoPickLineup(awaySquad, '4-4-2').titulares.map(
      (id) => awaySquad.find((p) => p.id === id)!
    );

    const buildSpeedSquad = (list: Player[], pace: number, phys: number): Player[] =>
      list.map((p) => ({
        ...p,
        condicaoFisica: 96,
        atributos: {
          ...p.atributos,
          ritmo: p.posicao === 'GOL' ? 60 : pace,
          fisico: p.posicao === 'GOL' ? 65 : phys,
        },
      }));

    const fastTeam = buildSpeedSquad(baseHome, 95, 88);
    const slowTeam = buildSpeedSquad(baseHome, 48, 52);

    const ev = makeOpenPlayEvent({
      id: 'pace_diff',
      lado: 'home',
      possessionSide: 'home',
      origem: { x: 46, y: 50 },
      destino: { x: 78, y: 50 },
      playerId: fastTeam[6].id,
      secondaryPlayerId: fastTeam[9].id,
      playSubType: 'counter_carry',
      tipo: 'dribble',
    });

    const simFast = createInitialPitchState('4-3-3', '4-4-2', fastTeam, baseAway);
    const simSlow = createInitialPitchState('4-3-3', '4-4-2', slowTeam, baseAway);

    // Striker starts at same X before counter-attack run
    const startX = simFast.homeActors[9].x;
    stepFrames(
      simFast,
      {
        homeFormation: '4-3-3',
        awayFormation: '4-4-2',
        homePosture: 'Atacar',
        awayPosture: 'Equilibrado',
        homeModel: 'Contra-ataque',
        awayModel: 'Equilibrado',
        homePlayers: fastTeam,
        awayPlayers: baseAway,
        activeEvent: ev,
        eventProgress: 0.5,
        dt: 0.05,
      },
      24
    );
    stepFrames(
      simSlow,
      {
        homeFormation: '4-3-3',
        awayFormation: '4-4-2',
        homePosture: 'Atacar',
        awayPosture: 'Equilibrado',
        homeModel: 'Contra-ataque',
        awayModel: 'Equilibrado',
        homePlayers: slowTeam,
        awayPlayers: baseAway,
        activeEvent: ev,
        eventProgress: 0.5,
        dt: 0.05,
      },
      24
    );

    const fastStriker = { ...simFast.homeActors[9], state: 'sprinting' as const };
    const slowStriker = { ...simSlow.homeActors[9], state: 'sprinting' as const };

    expect(getActorMaxSpeed(fastStriker)).toBeGreaterThan(getActorMaxSpeed(slowStriker) * 1.25);
    expect(simFast.homeActors[9].x - startX).toBeGreaterThan(simSlow.homeActors[9].x - startX);
    expect(simFast.homeActors[8].targetX).toBeGreaterThanOrEqual(simSlow.homeActors[8].targetX);
  });

  it('6. Alto overall vs baixo overall e especialização por atributo real (overall não substitui atributos específicos)', () => {
    // High OVR with weak pace/defense vs lower OVR specialist
    const highOvrSlowWeakDef = computeTacticalCompetencies({
      ritmo: 50,
      passe: 91,
      drible: 89,
      finalizacao: 88,
      defesa: 38,
      fisico: 62,
      goleiro: 20,
      overall: 89,
      stamina: 95,
      slotCompatibility: 89,
    });
    const speedSpecialist = computeTacticalCompetencies({
      ritmo: 93,
      passe: 66,
      drible: 72,
      finalizacao: 68,
      defesa: 48,
      fisico: 76,
      goleiro: 20,
      overall: 74,
      stamina: 95,
      slotCompatibility: 74,
    });
    const defSpecialist = computeTacticalCompetencies({
      ritmo: 72,
      passe: 68,
      drible: 60,
      finalizacao: 44,
      defesa: 90,
      fisico: 85,
      goleiro: 20,
      overall: 76,
      stamina: 95,
      slotCompatibility: 76,
    });

    expect(speedSpecialist.paceScore).toBeGreaterThan(highOvrSlowWeakDef.paceScore * 2.0);
    expect(defSpecialist.defReadingScore).toBeGreaterThan(highOvrSlowWeakDef.defReadingScore * 2.2);
    expect(highOvrSlowWeakDef.passVisionScore).toBeGreaterThan(speedSpecialist.passVisionScore);

    // Collective match comparison: Elite 86+ squad vs Low 58 squad
    const { homeSquad, awaySquad } = makeMatchPlayers();
    const baseHome = autoPickLineup(homeSquad, '4-3-3').titulares.map(
      (id) => homeSquad.find((p) => p.id === id)!
    );
    const baseAway = autoPickLineup(awaySquad, '4-4-2').titulares.map(
      (id) => awaySquad.find((p) => p.id === id)!
    );

    const scaleSquad = (list: Player[], attrVal: number, ovr: number): Player[] =>
      list.map((p) => ({
        ...p,
        overall: ovr,
        condicaoFisica: 92,
        atributos: {
          ritmo: p.posicao === 'GOL' ? 60 : attrVal,
          finalizacao: attrVal,
          passe: attrVal,
          drible: attrVal,
          defesa: attrVal,
          fisico: attrVal,
          goleiro: p.posicao === 'GOL' ? attrVal : 20,
        },
      }));

    const eliteHome = scaleSquad(baseHome, 88, 88);
    const lowHome = scaleSquad(baseHome, 55, 58);

    const ev = makeOpenPlayEvent({
      id: 'ovr_compare',
      lado: 'home',
      possessionSide: 'home',
      origem: { x: 54, y: 50 },
      destino: { x: 68, y: 42 },
      playerId: eliteHome[6].id,
      secondaryPlayerId: eliteHome[9].id,
    });

    const simElite = createInitialPitchState('4-3-3', '4-4-2', eliteHome, baseAway);
    const simLow = createInitialPitchState('4-3-3', '4-4-2', lowHome, baseAway);

    stepFrames(
      simElite,
      {
        homeFormation: '4-3-3',
        awayFormation: '4-4-2',
        homePosture: 'Atacar',
        awayPosture: 'Equilibrado',
        homeModel: 'Posse de bola',
        awayModel: 'Equilibrado',
        homePlayers: eliteHome,
        awayPlayers: baseAway,
        activeEvent: ev,
        eventProgress: 0.5,
        dt: 0.05,
      },
      30
    );
    stepFrames(
      simLow,
      {
        homeFormation: '4-3-3',
        awayFormation: '4-4-2',
        homePosture: 'Atacar',
        awayPosture: 'Equilibrado',
        homeModel: 'Posse de bola',
        awayModel: 'Equilibrado',
        homePlayers: lowHome,
        awayPlayers: baseAway,
        activeEvent: ev,
        eventProgress: 0.5,
        dt: 0.05,
      },
      30
    );

    const mElite = computeFormationLineMetrics(simElite.homeActors, true, simElite.ball.x, simElite.ball.y);
    const mLow = computeFormationLineMetrics(simLow.homeActors, true, simLow.ball.x, simLow.ball.y);
    expect(mElite.supportOptionsNearBall).toBeGreaterThanOrEqual(2);
    expect(mElite.attLineX).toBeGreaterThan(mLow.attLineX);
    expect(mElite.minTeammateGap).toBeGreaterThanOrEqual(3.2);
    expect(simElite.homeActors[9].x).toBeGreaterThan(simLow.homeActors[9].x);
  });
});
