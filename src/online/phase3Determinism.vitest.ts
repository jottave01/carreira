import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import golden from './__fixtures__/phase3-golden.json';
import {
  computeCanonicalStateHash,
  createInitialClubs,
  createSeasonCupsState,
  decodeAuthoritativeCheckpoint,
  encodeAuthoritativeCheckpoint,
  generateAllSquads,
  generateBrasileiraoSchedule,
  generateMarketPool,
  recalculateMatchTail,
  runAuthoritativeSeasonRollover,
  simulateAuthoritativeRound,
} from '../engine/authoritative/index';
import type { CareerConfig, CareerState, Club, LobbyParticipant } from '../types/domain';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..', '..');

const BASE_NOW = 1_780_000_000_000;
const HUMAN_CLUB_IDS = ['flamengo', 'palmeiras', 'botafogo', 'corinthians'];

function buildGoldenSeedCareer(): CareerState {
  const config: CareerConfig = {
    id: 'br26_golden',
    nome: 'Liga Golden Phase 3',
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
    linkConvite: 'https://brasileirao2026.app/?sala=br26_golden',
  };

  const baseClubs = createInitialClubs();
  const { clubs: squadClubs, players } = generateAllSquads(baseClubs);
  const marketPool = generateMarketPool();

  const participants: LobbyParticipant[] = HUMAN_CLUB_IDS.map((clubId, idx) => ({
    id: `user_${idx + 1}`,
    nome: `Tecnico ${idx + 1}`,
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
  const fixtures = generateBrasileiraoSchedule(clubs, config, 2026, windowEnds);
  const activeCups = createSeasonCupsState(2026, clubs, players, []);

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
    currentUserName: 'Tecnico 1',
    participants,
    chat: [],
    clubs,
    players,
    marketPool,
    watchlistIds: [],
    auctions: [],
    incomingOffers: [],
    transfers: [],
    fixtures,
    liveCupFixtures: [],
    activeCups,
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

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (
      entry.endsWith('.ts') &&
      !entry.endsWith('.test.ts') &&
      !entry.endsWith('.vitest.ts') &&
      entry !== 'calibration.ts'
    ) {
      results.push(full);
    }
  }
  return results;
}

function resolveDenoBinary(): string {
  const candidates = [
    process.env.USERPROFILE
      ? join(process.env.USERPROFILE, '.deno', 'bin', 'deno.exe')
      : '',
    process.env.LOCALAPPDATA
      ? join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'deno.exe')
      : '',
    'deno',
  ].filter(Boolean);

  for (const c of candidates) {
    if (c !== 'deno' && existsSync(c)) {
      return c;
    }
  }
  return 'deno';
}

describe('Phase 3 — Determinismo, Pureza, Compressão e CAS Idempotência', () => {
  it('Static purity guard: nenhuma função em src/engine usa Math.random, Date.now() ou new Date()', () => {
    const engineFiles = walkTsFiles(join(ROOT, 'src', 'engine'));
    expect(engineFiles.length).toBeGreaterThan(5);

    const violations: string[] = [];
    for (const file of engineFiles) {
      const content = readFileSync(file, 'utf8');
      if (/\bMath\.random\s*\(/.test(content)) {
        violations.push(`${file}: Math.random()`);
      }
      if (/\bDate\.now\s*\(/.test(content)) {
        violations.push(`${file}: Date.now()`);
      }
      if (/\bnew\s+Date\s*\(\s*\)/.test(content)) {
        violations.push(`${file}: new Date()`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('Node TS Source ≡ esbuild engine.bundle.js ≡ Golden File', async () => {
    const initial = buildGoldenSeedCareer();
    const outTs = simulateAuthoritativeRound(initial, {
      nowMs: golden.round1NowMs,
    });
    const firstId = outTs.roundFinishedPayload.results[0].id;
    const tailTs = recalculateMatchTail(initial, {
      fixtureId: firstId,
      command: {
        minuto: 60,
        lado: 'home',
        tipo: 'tactic',
        novaPostura: 'Atacar',
        source: 'human',
      },
      existingCommands: [],
      currentResult: outTs.fixtureReplays[firstId],
      rev: 1,
    });

    const round1ScoresTs = outTs.roundFinishedPayload.results.map(
      (r) => `${r.id}:${r.hg}-${r.ag}`
    );
    expect(outTs.stateHash).toBe(golden.stateHash);
    expect(round1ScoresTs).toEqual(golden.round1Scores);
    expect(outTs.roundStartedPayload.fixtures[0].scoreline).toEqual(
      golden.firstScoreline
    );
    expect(`${tailTs.updatedResult.homeGoals}-${tailTs.updatedResult.awayGoals}`).toBe(
      golden.tailGoals
    );
    expect(tailTs.tailEvents.length).toBe(golden.tailEventsCount);
    expect(tailTs.scoreline).toEqual(golden.tailScoreline);

    // Payload size guard <= 4 KB
    expect(
      Buffer.byteLength(JSON.stringify(outTs.roundStartedPayload), 'utf8')
    ).toBeLessThanOrEqual(4096);
    expect(
      Buffer.byteLength(JSON.stringify(outTs.roundFinishedPayload), 'utf8')
    ).toBeLessThanOrEqual(4096);

    // Import generated esbuild bundle directly in Node
    const bundleUrl = pathToFileURL(
      join(ROOT, 'supabase', 'functions', '_shared', 'engine.bundle.js')
    ).href;
    const bundle = await import(bundleUrl);
    const outBundle = bundle.simulateAuthoritativeRound(initial, {
      nowMs: golden.round1NowMs,
    });
    expect(outBundle.stateHash).toBe(outTs.stateHash);
    expect(outBundle.roundStartedPayload).toEqual(outTs.roundStartedPayload);
    expect(outBundle.roundFinishedPayload).toEqual(outTs.roundFinishedPayload);
  });

  it('Deno real executando engine.bundle.js produz exatamente o mesmo hash e placares do Node', () => {
    const denoBin = resolveDenoBinary();
    const res = spawnSync(
      denoBin,
      ['run', '--allow-read', 'scripts/verify-deno-determinism.ts'],
      {
        cwd: ROOT,
        encoding: 'utf8',
      }
    );
    expect(res.status, res.stderr || res.error?.message).toBe(0);
    const parsed = JSON.parse(res.stdout.trim());

    expect(parsed.stateHash).toBe(golden.stateHash);
    expect(parsed.roundtripHash).toBe(golden.roundtripHash);
    expect(parsed.round1Scores).toEqual(golden.round1Scores);
    expect(parsed.firstScoreline).toEqual(golden.firstScoreline);
    expect(parsed.tailGoals).toBe(golden.tailGoals);
    expect(parsed.tailEventsCount).toBe(golden.tailEventsCount);
    expect(parsed.tailScoreline).toEqual(golden.tailScoreline);
  });

  it('Checkpoint lossless e < 150 KB gz em R0, R19 e R38 + season-rollover determinístico', () => {
    let state = buildGoldenSeedCareer();

    const checkCheckpoint = (label: string, s: CareerState) => {
      const env = encodeAuthoritativeCheckpoint(s);
      const gz = zlib.gzipSync(Buffer.from(JSON.stringify(env)), { level: 9 });
      const decoded = decodeAuthoritativeCheckpoint(
        JSON.parse(zlib.gunzipSync(gz).toString('utf8'))
      );
      expect(computeCanonicalStateHash(decoded), `${label} hash`).toBe(
        computeCanonicalStateHash(s)
      );
      expect(gz.length, `${label} gz bytes`).toBeLessThan(150 * 1024);
      return gz.length;
    };

    checkCheckpoint('R0', state);

    let stepNow = BASE_NOW + 24 * 3600_000;
    while (state.rodadaAtual < 38) {
      stepNow += 12 * 3600_000;
      const out = simulateAuthoritativeRound(state, { nowMs: stepNow });
      state = out.settledState;
      if (out.mode === 'league' && (state.rodadaAtual === 19 || state.rodadaAtual === 38)) {
        checkCheckpoint(`R${state.rodadaAtual}`, state);
      }
    }

    // Also prove deterministic season rollover after R38
    const rollA = runAuthoritativeSeasonRollover(state, {
      nowMs: stepNow + 12 * 3600_000,
    });
    const rollB = runAuthoritativeSeasonRollover(state, {
      nowMs: stepNow + 12 * 3600_000,
    });
    expect(rollA.nextState.temporadaAtual).toBe(2027);
    expect(rollA.stateHash).toBe(rollB.stateHash);
  });

  it('Idempotência CAS: 5 chamadas simultâneas a round-runner executam exatamente 1 vez', async () => {
    const initial = buildGoldenSeedCareer();
    let roundLock: number | null = null;
    let currentRound = initial.rodadaAtual;
    let savedHash = computeCanonicalStateHash(initial);
    let executions = 0;

    const runWithCas = async (callerId: number) => {
      // Synchronous CAS acquisition (mirrors PostgreSQL UPDATE ... WHERE round_lock IS NULL)
      if (roundLock !== null || currentRound >= 38) {
        return { callerId, ok: true, skipped: true };
      }
      roundLock = Date.now();
      try {
        // Yield microtask to verify concurrent contenders still get blocked while lock is held
        await Promise.resolve();
        const out = simulateAuthoritativeRound(initial, {
          nowMs: golden.round1NowMs,
        });
        executions += 1;
        currentRound = out.round;
        savedHash = out.stateHash;
        return { callerId, ok: true, skipped: false, stateHash: out.stateHash };
      } finally {
        roundLock = null;
      }
    };

    const results = await Promise.all([
      runWithCas(1),
      runWithCas(2),
      runWithCas(3),
      runWithCas(4),
      runWithCas(5),
    ]);

    const ran = results.filter((r) => !r.skipped);
    const skipped = results.filter((r) => r.skipped);
    expect(executions).toBe(1);
    expect(ran).toHaveLength(1);
    expect(skipped).toHaveLength(4);
    expect(currentRound).toBe(1);
    expect(savedHash).toBe(golden.stateHash);
  });
});
