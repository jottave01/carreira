import http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialClubs } from '../data/clubs2026';
import { generateAllSquads } from '../data/squadGenerator';
import { generateMarketPool } from '../data/marketGenerator';
import { generateBrasileiraoSchedule } from '../engine/schedule';
import { CareerConfig, CareerState } from '../types/domain';
import {
  getSupabaseClient,
  isOnlineMode,
  resetSupabaseClientForTests,
} from '../services/supabaseClient';
import { SupabaseDataRepository } from '../services/dataRepository';
import {
  HIDDEN_DISCONNECT_DELAY_MS,
  SupabaseRealtimeService,
} from '../services/realtimeService';
import { getUsageSnapshot, resetUsageMeter } from './usageMeter';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

function buildTinyTestCareer(): CareerState {
  const now = 1_780_000_000_000;
  const config: CareerConfig = {
    id: 'br26_phase1_test',
    nome: 'Liga 4 Amigos',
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
    criadoEm: now,
    linkConvite: 'https://brasileirao2026.app/?sala=br26_phase1_test',
  };
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const marketPool = generateMarketPool();
  const fixtures = generateBrasileiraoSchedule(clubs, config, 2026, now + 86_400_000);
  return {
    version: '2026.3.0',
    phase: 'active',
    config,
    temporadaAtual: 2026,
    rodadaAtual: 5,
    janelaAbertaAte: now + 86_400_000,
    clockNowMs: now,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_1',
    currentUserName: 'Técnico 1',
    participants: [
      {
        id: 'user_1',
        nome: 'Técnico 1',
        avatarCor: '#166534',
        iniciais: 'T1',
        isAdmin: true,
        isOnline: true,
        clubeId: 'flamengo',
        joinedAt: now,
      },
    ],
    chat: [],
    clubs: clubs.map((c, idx) =>
      idx === 0 ? { ...c, ownerId: 'user_1', ownerName: 'Técnico 1' } : c
    ),
    players,
    marketPool,
    watchlistIds: [],
    auctions: [],
    transfers: [
      {
        id: 'trf_1',
        playerId: players[0].id,
        playerName: players[0].nome,
        playerOverall: players[0].overall,
        posicao: players[0].posicao,
        origemClubId: null,
        origemNome: 'Mercado',
        destinoClubId: 'flamengo',
        destinoNome: 'Flamengo',
        valor: 10_000_000,
        salarioMensal: 300_000,
        temporada: 2026,
        rodada: 1,
        timestamp: now,
      },
    ],
    fixtures,
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: now,
    stateRevision: 10,
  };
}

describe('Phase 1 — Estancar o Sangramento', () => {
  const originalEnv = { ...process.env };
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;

  beforeEach(() => {
    resetUsageMeter(1_000_000);
    resetSupabaseClientForTests();
    const memStorage = createMemoryStorage();
    (globalThis as { localStorage?: unknown }).localStorage = memStorage;
    (globalThis as { window?: unknown }).window = {
      localStorage: memStorage,
    };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetSupabaseClientForTests();
    vi.useRealTimers();
    (globalThis as { window?: unknown }).window = originalWindow;
    (globalThis as { localStorage?: unknown }).localStorage = originalLocalStorage;
  });

  it('keeps solo mode by default and enables isOnlineMode() only with VITE_ONLINE_MODE=true + Supabase keys', () => {
    delete process.env.VITE_ONLINE_MODE;
    process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'anon_key';
    expect(isOnlineMode()).toBe(false);

    process.env.VITE_ONLINE_MODE = 'true';
    expect(isOnlineMode()).toBe(true);
  });

  it('saveCareer calls save_career_state_minimal (~90 B response) and NEVER hits club_transfers or /api/careers', async () => {
    const requestedPaths: string[] = [];
    const server = http.createServer((req, res) => {
      requestedPaths.push(`${req.method} ${req.url}`);
      req.resume();
      req.on('end', () => {
        if (req.url?.includes('/rest/v1/rpc/save_career_state_minimal')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              written: true,
              current_season: 2026,
              current_round: 5,
              state_revision: 10,
            })
          );
          return;
        }
        res.writeHead(404);
        res.end('{}');
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    try {
      process.env.VITE_ONLINE_MODE = 'true';
      process.env.VITE_SUPABASE_URL = `http://127.0.0.1:${addr.port}`;
      process.env.VITE_SUPABASE_ANON_KEY = 'test-anon-key';
      resetSupabaseClientForTests();

      const repo = new SupabaseDataRepository();
      const career = buildTinyTestCareer();
      await repo.saveCareer(career);
      await new Promise((r) => setTimeout(r, 25));

      expect(requestedPaths).toEqual(['POST /rest/v1/rpc/save_career_state_minimal']);
      expect(requestedPaths.some((p) => p.includes('club_transfers'))).toBe(false);
      expect(requestedPaths.some((p) => p.includes('/api/careers'))).toBe(false);

      const snap = getUsageSnapshot();
      expect(snap.bytesDown).toBeLessThan(200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('loadCareer skips clubs/players queries and skips downloading snapshot when local cache matches metadata revision', async () => {
    const requestedPaths: string[] = [];
    const career = buildTinyTestCareer();
    const server = http.createServer((req, res) => {
      requestedPaths.push(`${req.method} ${req.url}`);
      req.resume();
      req.on('end', () => {
        if (req.url?.includes('select=current_season')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              current_season: career.temporadaAtual,
              current_round: career.rodadaAtual,
              state_revision: career.stateRevision,
              last_reset_at: null,
            })
          );
          return;
        }
        res.writeHead(500);
        res.end('{}');
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    try {
      process.env.VITE_ONLINE_MODE = 'true';
      process.env.VITE_SUPABASE_URL = `http://127.0.0.1:${addr.port}`;
      process.env.VITE_SUPABASE_ANON_KEY = 'test-anon-key';
      resetSupabaseClientForTests();

      const repo = new SupabaseDataRepository();
      // Seed localStorage synchronously first
      repo.saveCareerSync(career);

      const loaded = await repo.loadCareer(career.config.id);
      await new Promise((r) => setTimeout(r, 25));

      expect(loaded?.config.id).toBe(career.config.id);
      expect(requestedPaths.length).toBe(1);
      expect(requestedPaths[0]).toContain('select=current_season');
      expect(requestedPaths.some((p) => p.includes('/rest/v1/clubs'))).toBe(false);
      expect(requestedPaths.some((p) => p.includes('/rest/v1/players'))).toBe(false);
      expect(requestedPaths.some((p) => p.includes('state_snapshot_json'))).toBe(false);

      const snap = getUsageSnapshot();
      expect(snap.bytesDown).toBeLessThan(200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('pauses Realtime channel after >60s hidden, drops traffic to 0 while paused, and reconnects on visible', () => {
    vi.useFakeTimers();
    process.env.VITE_ONLINE_MODE = 'true';
    process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'test-anon-key';
    resetSupabaseClientForTests();

    const sb = getSupabaseClient();
    expect(sb).not.toBeNull();
    const removeSpy = vi.spyOn(sb!, 'removeChannel').mockResolvedValue('ok');

    const rt = new SupabaseRealtimeService();
    let resumeCount = 0;
    rt.onResumeFromBackground(() => {
      resumeCount += 1;
    });

    rt.connect('br26_phase1_test', 'user_1');
    expect(rt.hasActiveChannel()).toBe(true);
    expect(rt.isPausedByVisibility()).toBe(false);

    // Hidden for 30s and returning does NOT disconnect
    rt.handleVisibilityState('hidden');
    vi.advanceTimersByTime(30_000);
    rt.handleVisibilityState('visible');
    expect(rt.isPausedByVisibility()).toBe(false);
    expect(removeSpy).not.toHaveBeenCalled();
    expect(resumeCount).toBe(0);

    // Hidden for >= 60s disconnects channel and blocks publishes
    rt.handleVisibilityState('hidden');
    vi.advanceTimersByTime(HIDDEN_DISCONNECT_DELAY_MS);
    expect(rt.isPausedByVisibility()).toBe(true);
    expect(rt.hasActiveChannel()).toBe(false);
    expect(removeSpy).toHaveBeenCalledTimes(1);

    const beforeMsgs = getUsageSnapshot().realtimeRawEvents;
    rt.publish('chat_message', { texto: 'ignored while hidden' });
    expect(getUsageSnapshot().realtimeRawEvents).toBe(beforeMsgs);

    // Returning to visible reconnects and notifies resume listeners
    rt.handleVisibilityState('visible');
    expect(rt.isPausedByVisibility()).toBe(false);
    expect(rt.hasActiveChannel()).toBe(true);
    expect(resumeCount).toBe(1);

    rt.disconnect();
  });
});
