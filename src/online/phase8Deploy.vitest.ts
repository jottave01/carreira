import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createInitialClubs } from '../data/clubs2026';
import { generateMarketPool } from '../data/marketGenerator';
import { generateAllSquads } from '../data/squadGenerator';
import { simulateAuthoritativeRound } from '../engine/authoritative/roundOrchestrator';
import { createSeasonCupsState } from '../engine/continentalCups';
import { generateBrasileiraoSchedule } from '../engine/schedule';
import type { CareerConfig, CareerState, Club, LobbyParticipant } from '../types/domain';
import { reconstructDeterministicLiveMatch } from './liveMatchSync';

const ROOT = resolve(__dirname, '..', '..');
const BASE_NOW = 1_780_000_000_000;

function createSmallTestState(): CareerState {
  const config: CareerConfig = {
    id: 'br26_phase8_test',
    nome: 'Liga Phase 8',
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
    linkConvite: 'https://brasileirao2026.app/?sala=br26_phase8_test',
  };

  const { clubs: squadClubs, players } = generateAllSquads(createInitialClubs());
  const marketPool = generateMarketPool();
  const humanIds = ['flamengo', 'palmeiras', 'botafogo', 'corinthians'];
  const participants: LobbyParticipant[] = humanIds.map((clubId, idx) => ({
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

describe('Phase 8 — Deploy Estático, PWA NetworkOnly, Operação & Sem Replays no Storage', () => {
  it('vite.config.ts configura Workbox NetworkOnly para *.supabase.co e /api/*', () => {
    const viteCfg = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('NetworkOnly');
    expect(viteCfg).toContain('supabase');
    expect(viteCfg).toContain('navigateFallbackDenylist');
  });

  it('round-runner e match-command não fazem upload nem download de replays em fixtures/*.json.gz', () => {
    const roundRunner = readFileSync(
      join(ROOT, 'supabase', 'functions', 'round-runner', 'index.ts'),
      'utf8'
    );
    const matchCommand = readFileSync(
      join(ROOT, 'supabase', 'functions', 'match-command', 'index.ts'),
      'utf8'
    );
    expect(roundRunner).not.toContain('fixtures/${careerId}');
    expect(matchCommand).not.toContain('fixtures/${careerId}');
    expect(roundRunner).toContain('replayPath: null');
    expect(matchCommand).toContain('p_replay_path: null');
  });

  it('reconstructDeterministicLiveMatch reproduz partida ao vivo exatamente igual ao servidor sem Storage', () => {
    const initial = createSmallTestState();
    const out = simulateAuthoritativeRound(initial, {
      nowMs: BASE_NOW + 25 * 3600_000,
    });
    const fxId = out.roundFinishedPayload.results[0].id;
    const serverRes = out.fixtureReplays[fxId];
    const clientRes = reconstructDeterministicLiveMatch(initial, fxId);

    expect(clientRes).not.toBeNull();
    expect(clientRes!.homeGoals).toBe(serverRes.homeGoals);
    expect(clientRes!.awayGoals).toBe(serverRes.awayGoals);
    expect(clientRes!.events).toEqual(serverRes.events);
  });

  it('.env.production e configs de hospedagem estática estão válidos e sem segredos privados', () => {
    const envProdPath = join(ROOT, '.env.production');
    const envExamplePath = join(ROOT, '.env.production.example');
    expect(existsSync(envProdPath)).toBe(true);
    expect(existsSync(envExamplePath)).toBe(true);

    const envProd = readFileSync(envProdPath, 'utf8');
    expect(envProd).toContain('VITE_ONLINE_MODE=true');
    expect(envProd).toContain('VITE_SUPABASE_URL=https://qlitgonwzlaroqvhxjku.supabase.co');
    expect(envProd.toLowerCase()).not.toContain('service_role');

    expect(existsSync(join(ROOT, 'public', '_redirects'))).toBe(true);
    expect(existsSync(join(ROOT, 'public', '_headers'))).toBe(true);
    expect(existsSync(join(ROOT, 'netlify.toml'))).toBe(true);
    expect(existsSync(join(ROOT, 'vercel.json'))).toBe(true);
    expect(existsSync(join(ROOT, 'docs', 'OPERACAO_PRODUCAO.md'))).toBe(true);
  });
});
