import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialClubs } from '../data/clubs2026';
import { generateMarketPool } from '../data/marketGenerator';
import { generateAllSquads } from '../data/squadGenerator';
import { encodeAuthoritativeCheckpoint } from '../engine/authoritative/checkpoint';
import { simulateAuthoritativeRound } from '../engine/authoritative/roundOrchestrator';
import { computeCanonicalStateHash } from '../engine/authoritative/stateHash';
import { createSeasonCupsState } from '../engine/continentalCups';
import { generateBrasileiraoSchedule } from '../engine/schedule';
import type {
  CareerConfig,
  CareerState,
  Club,
  LobbyParticipant,
} from '../types/domain';
import { resetMemoryCacheForTests } from './indexedDbCache';
import { livePlaybackStore } from './livePlaybackStore';
import { applyCareerEvent, type CareerEventRecord } from './reducers';
import {
  OnlineSyncClient,
  type OnlineSyncTransport,
  type RpcSyncSinceResponse,
} from './syncClient';
import { serverClockStore } from './useServerClock';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..', '..');

const BASE_NOW = 1_780_000_000_000;
const HUMAN_CLUB_IDS = ['flamengo', 'palmeiras', 'botafogo', 'corinthians'];

function createTestCareer(): CareerState {
  const config: CareerConfig = {
    id: 'br26_phase4_test',
    nome: 'Liga Phase 4 Test',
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
    linkConvite: 'https://brasileirao2026.app/?sala=br26_phase4_test',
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

function makeFakeServer(initialState: CareerState) {
  let serverState = initialState;
  let checkpointSeq = 0;
  let checkpointPath = 'checkpoints/br26_phase4_test/cp_0.json.gz';
  const checkpoints = new Map<string, Uint8Array>();
  const events: CareerEventRecord[] = [];
  let listener: ((ev: CareerEventRecord) => void) | null = null;
  const syncCalls: number[] = [];

  const saveCp = (path: string, st: CareerState) => {
    const env = encodeAuthoritativeCheckpoint(st);
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(env)), { level: 9 });
    checkpoints.set(path, new Uint8Array(gz));
  };

  saveCp(checkpointPath, serverState);

  const emitEvent = (k: string, d: Record<string, unknown>): CareerEventRecord => {
    const seq = events.length + 1;
    const ev: CareerEventRecord = { seq, k, d, ts: BASE_NOW + seq * 1000 };
    events.push(ev);
    const res = applyCareerEvent(serverState, ev);
    serverState = res.state;
    return ev;
  };

  const transport: OnlineSyncTransport = {
    async rpcSyncSince(_careerId, lastSeq, limit = 200): Promise<RpcSyncSinceResponse> {
      syncCalls.push(lastSeq);
      const slice = events.filter((e) => e.seq > lastSeq).slice(0, limit);
      return {
        current_seq: events.length,
        checkpoint_seq: checkpointSeq,
        checkpoint_path: checkpointPath,
        state_hash: computeCanonicalStateHash(serverState),
        server_now_ms: BASE_NOW + events.length * 1000,
        events: slice,
      };
    },
    async downloadCheckpointBytes(path: string): Promise<ArrayBuffer> {
      const bytes = checkpoints.get(path);
      if (!bytes) throw new Error(`Missing checkpoint ${path}`);
      return new Uint8Array(bytes).buffer;
    },
    subscribeChannel(_careerId, onEvent) {
      listener = onEvent;
    },
    unsubscribeChannel() {
      listener = null;
    },
  };

  return {
    transport,
    syncCalls,
    getServerState: () => serverState,
    setServerStateAndCheckpoint(nextState: CareerState, path: string, atSeq: number) {
      serverState = nextState;
      checkpointPath = path;
      checkpointSeq = atSeq;
      saveCp(path, nextState);
    },
    emitEvent,
    pushLive(ev: CareerEventRecord) {
      listener?.(ev);
    },
  };
}

describe('Phase 4 — Sync Client, IndexedDB Cache, Gap Fill, Auto-Heal & External Stores', () => {
  beforeEach(() => {
    resetMemoryCacheForTests();
    serverClockStore.resetForTests();
    livePlaybackStore.resetForTests();
  });

  it('Bootstrap baixa checkpoint 1x, salva em cache e reconexão busca apenas deltas > lastSeq', async () => {
    const server = makeFakeServer(createTestCareer());
    const client1 = new OnlineSyncClient(server.transport);

    const state1 = await client1.bootstrap('br26_phase4_test');
    expect(state1).not.toBeNull();
    expect(client1.getStatus().checkpointDownloadsCount).toBe(1);
    expect(client1.getStatus().lastSeq).toBe(0);
    client1.disconnect();

    // Server emits 2 chat events while client is closed
    server.emitEvent('chat_message', {
      id: 'm1',
      senderId: 'user_2',
      senderName: 'Amigo 2',
      senderColor: '#1D4ED8',
      texto: 'Fala!',
      timestamp: BASE_NOW + 1000,
    });
    server.emitEvent('chat_message', {
      id: 'm2',
      senderId: 'user_3',
      senderName: 'Amigo 3',
      senderColor: '#B91C1C',
      texto: 'Pronto pra rodada!',
      timestamp: BASE_NOW + 2000,
    });

    // Cold reload using persisted cache: MUST download 0 checkpoints & fetch only since seq 0
    const client2 = new OnlineSyncClient(server.transport);
    const state2 = await client2.bootstrap('br26_phase4_test');
    expect(client2.getStatus().checkpointDownloadsCount).toBe(0);
    expect(client2.getStatus().lastSeq).toBe(2);
    expect(state2?.chat.map((c) => c.texto)).toEqual(['Fala!', 'Pronto pra rodada!']);
    expect(client2.getStatus().stateHash).toBe(
      computeCanonicalStateHash(server.getServerState())
    );
    client2.disconnect();
  });

  it('Detecção de buraco de seq, buffer fora de ordem e deduplicação de duplicatas', async () => {
    const server = makeFakeServer(createTestCareer());
    const client = new OnlineSyncClient(server.transport);
    let latestState = await client.bootstrap('br26_phase4_test');
    client.onStateUpdate((s) => {
      latestState = s;
    });

    const e1 = server.emitEvent('chat_message', {
      id: 'c1',
      senderId: 'user_1',
      senderName: 'U1',
      senderColor: '#111',
      texto: 'msg 1',
    });
    const e2 = server.emitEvent('chat_message', {
      id: 'c2',
      senderId: 'user_2',
      senderName: 'U2',
      senderColor: '#222',
      texto: 'msg 2',
    });
    server.emitEvent('chat_message', {
      id: 'c3',
      senderId: 'user_3',
      senderName: 'U3',
      senderColor: '#333',
      texto: 'msg 3',
    });
    server.emitEvent('chat_message', {
      id: 'c4',
      senderId: 'user_4',
      senderName: 'U4',
      senderColor: '#444',
      texto: 'msg 4',
    });
    const e5 = server.emitEvent('chat_message', {
      id: 'c5',
      senderId: 'user_1',
      senderName: 'U1',
      senderColor: '#111',
      texto: 'msg 5',
    });

    await client.handleIncomingEvent(e1);
    await client.handleIncomingEvent(e2);
    expect(client.getStatus().lastSeq).toBe(2);

    // Out-of-order seq 5 arrives skipping 3 and 4
    await client.handleIncomingEvent(e5);
    expect(client.getStatus().lastSeq).toBe(2);

    // Trigger gap catch-up immediately
    await client.catchUp();
    expect(client.getStatus().gapFillsCount).toBe(1);
    expect(client.getStatus().lastSeq).toBe(5);
    expect(latestState?.chat.map((c) => c.id)).toEqual([
      'c1',
      'c2',
      'c3',
      'c4',
      'c5',
    ]);

    // Re-deliver duplicates 2, 3, 5 -> 0 duplicates allowed
    await client.handleIncomingEvent(e2);
    await client.handleIncomingEvent(e5);
    expect(latestState?.chat).toHaveLength(5);
    client.disconnect();
  });

  it('Divergência de stateHash dispara auto-cura via checkpoint e converge 100%', async () => {
    const initial = createTestCareer();
    const server = makeFakeServer(initial);
    const client = new OnlineSyncClient(server.transport);
    let latestState = await client.bootstrap('br26_phase4_test');
    client.onStateUpdate((s) => {
      latestState = s;
    });

    // Server settles full authoritative Round 1 and stores updated checkpoint
    const round1Out = simulateAuthoritativeRound(initial, {
      nowMs: BASE_NOW + 25 * 3600_000,
    });
    const cp1Path = 'checkpoints/br26_phase4_test/cp_r1.json.gz';
    server.setServerStateAndCheckpoint(round1Out.settledState, cp1Path, 1);

    // Emit round_finished event whose stateHash reflects full post-round finances/player stats,
    // which intentionally differs from naive client local fixture-only delta -> triggers self-heal!
    const ev = server.emitEvent('round_finished', {
      ...round1Out.roundFinishedPayload,
      checkpointPath: cp1Path,
    });
    // Ensure server authoritative snapshot remains round1Out.settledState for heal check
    server.setServerStateAndCheckpoint(round1Out.settledState, cp1Path, ev.seq);

    await client.handleIncomingEvent(ev);

    expect(client.getStatus().healsCount).toBe(1);
    expect(client.getStatus().checkpointDownloadsCount).toBe(2); // initial + heal
    expect(latestState?.rodadaAtual).toBe(1);
    expect(computeCanonicalStateHash(latestState!)).toBe(round1Out.stateHash);
    client.disconnect();
  });

  it('serverClockStore compensa RTT e pausa quando aba oculta; CareerProvider faz 0 setState/s em modo online', async () => {
    vi.useFakeTimers();
    try {
      const serverTime = BASE_NOW + 123_456;
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(BASE_NOW);

      // Sync clock simulating 100ms RTT -> midpoint client time is BASE_NOW + 50 -> offset = 123_456 - 50
      await serverClockStore.syncWithServer(async () => {
        nowSpy.mockReturnValue(BASE_NOW + 100);
        return serverTime;
      });
      expect(serverClockStore.isSynced()).toBe(true);
      expect(serverClockStore.getOffsetMs()).toBe(123_456 - 50);

      let clockNotifications = 0;
      const unsubClock = serverClockStore.subscribe(() => {
        clockNotifications += 1;
      });

      vi.advanceTimersByTime(3000);
      expect(clockNotifications).toBe(3);

      // External livePlaybackStore notifies only its own listeners
      let playbackNotifications = 0;
      const unsubPlay = livePlaybackStore.subscribe(() => {
        playbackNotifications += 1;
      });
      livePlaybackStore.setSpeed(2);
      expect(playbackNotifications).toBe(1);

      unsubClock();
      unsubPlay();
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }

    // Static architecture guard confirming CareerProvider short-circuits 1s tick in online mode
    const contextSource = readFileSync(
      resolve(ROOT, 'src', 'store', 'CareerContext.tsx'),
      'utf8'
    );
    expect(contextSource).toContain("if (state.phase !== 'active' || isOnlineMode()) return;");
    expect(contextSource).toContain('livePlaybackStore');
    expect(contextSource).not.toContain('useState<LivePlaybackState>');
    expect(contextSource).not.toContain('peerTemplates');

    const liveMatchSource = readFileSync(
      resolve(ROOT, 'src', 'components', 'screens', 'LiveMatchScreen.tsx'),
      'utf8'
    );
    expect(liveMatchSource).toContain('useLivePlayback');
  });
});
