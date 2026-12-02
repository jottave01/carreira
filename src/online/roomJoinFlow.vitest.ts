import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createInitialClubs } from '../data/clubs2026';
import { generateAllSquads } from '../data/squadGenerator';
import type { CareerConfig, CareerState } from '../types/domain';
import { extractRoomCode } from './onlineActions';
import { applyCareerEvent } from './reducers';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

function makeLobbyState(): CareerState {
  const { clubs, players } = generateAllSquads(createInitialClubs());
  const now = 1_780_000_000_000;
  const config: CareerConfig = {
    id: 'br26_test_room',
    nome: 'Liga Teste',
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
    criadoEm: now,
    roomCode: 'K7M9P2',
    linkConvite: 'https://carreira.vercel.app/?sala=K7M9P2',
  };

  return {
    version: '2026.3.0',
    phase: 'lobby',
    config,
    temporadaAtual: 2026,
    rodadaAtual: 0,
    janelaAbertaAte: now + 86_400_000,
    clockNowMs: now,
    clockPaused: false,
    clockSpeedMultiplier: 1,
    observerMode: false,
    currentUserId: 'user_admin',
    currentUserName: 'Joao Vitor',
    participants: [
      {
        id: 'user_admin',
        nome: 'Joao Vitor',
        avatarCor: '#166534',
        iniciais: 'JO',
        isAdmin: true,
        isOnline: true,
        clubeId: null,
        joinedAt: now,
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
    fixtures: [],
    standingsPreviousOrder: {},
    news: [],
    notifications: [],
    adminLogs: [],
    seasonHistory: [],
    activeMatchFixtureId: null,
    liveMatchStartedAtMs: null,
    liveCommands: {},
    lastSavedAt: now,
    stateRevision: 1,
  };
}

describe('Room Codes, Invite Join & Per-User Isolation', () => {
  it('extracts room codes cleanly from raw text, lowercase codes, and full invite URLs', () => {
    expect(extractRoomCode('  k7m9p2  ')).toBe('K7M9P2');
    expect(extractRoomCode('K7M9-P2')).toBe('K7M9P2');
    expect(extractRoomCode('https://carreira.vercel.app/?sala=ab34cd#lobby')).toBe('AB34CD');
    expect(extractRoomCode('?sala=zx89qw')).toBe('ZX89QW');
    expect(extractRoomCode('br26_legacy_id')).toBe('br26_legacy_id');
    expect(extractRoomCode('   ')).toBe('');
  });

  it('reduces room_created, participant_joined, and club_assigned idempotently', () => {
    let state = makeLobbyState();

    const evCreated = applyCareerEvent(state, {
      seq: 1,
      k: 'room_created',
      d: { roomCode: 'K7M9P2', createdBy: 'user_admin' },
    });
    expect(evCreated.applied).toBe(true);
    state = evCreated.state;

    const joinEv = {
      seq: 2,
      k: 'participant_joined',
      d: {
        userId: 'user_friend',
        displayName: 'Gabi Coelho',
        avatarColor: '#1D4ED8',
        isAdmin: false,
        joinedAt: 1_780_000_005_000,
      },
    };
    state = applyCareerEvent(state, joinEv).state;
    // Re-applying same participant_joined must NOT duplicate the participant or chat line
    state = applyCareerEvent(state, joinEv).state;
    expect(state.participants).toHaveLength(2);
    expect(state.participants.map((p) => p.id)).toEqual(['user_admin', 'user_friend']);
    expect(state.chat.filter((m) => m.id === 'chat_join_user_friend')).toHaveLength(1);

    // Friend claims Flamengo
    state = applyCareerEvent(state, {
      seq: 3,
      k: 'club_assigned',
      d: { userId: 'user_friend', clubId: 'flamengo', ownerName: 'Gabi Coelho' },
    }).state;
    expect(state.clubs.find((c) => c.id === 'flamengo')?.ownerId).toBe('user_friend');
    expect(state.participants.find((p) => p.id === 'user_friend')?.clubeId).toBe('flamengo');

    // Friend switches to Palmeiras -> releases Flamengo cleanly
    state = applyCareerEvent(state, {
      seq: 4,
      k: 'club_assigned',
      d: { userId: 'user_friend', clubId: 'palmeiras', ownerName: 'Gabi Coelho' },
    }).state;
    expect(state.clubs.find((c) => c.id === 'flamengo')?.ownerId).toBeNull();
    expect(state.clubs.find((c) => c.id === 'palmeiras')?.ownerId).toBe('user_friend');
    expect(state.participants.find((p) => p.id === 'user_friend')?.clubeId).toBe('palmeiras');
  });

  it('removes fake peer injection from CareerContext, removes quickStart from EntryScreen, and secures migration 06 RPCs', () => {
    const contextSrc = fs.readFileSync(path.join(ROOT, 'src/store/CareerContext.tsx'), 'utf8');
    expect(contextSrc).not.toContain('peerTemplates');
    expect(contextSrc).not.toContain('Rafael Costa');
    expect(contextSrc).not.toContain('Camila Rocha');

    const entrySrc = fs.readFileSync(path.join(ROOT, 'src/components/screens/EntryScreen.tsx'), 'utf8');
    expect(entrySrc).not.toContain('quickStartDemo');
    expect(entrySrc).toContain('room-code-input');
    expect(entrySrc).toContain('join-room-submit-btn');

    const migrationSql = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20260106000000_room_codes_and_lobby_rpcs.sql'),
      'utf8'
    );
    const definerBlocks = migrationSql.split(/security definer/gi).slice(1);
    expect(definerBlocks).toHaveLength(4);
    for (const block of definerBlocks) {
      expect(block.slice(0, 120)).toMatch(/set search_path = public/i);
    }
    expect(migrationSql).toMatch(/grant execute on function public\.rpc_create_career.*to authenticated/i);
    expect(migrationSql).toMatch(/grant execute on function public\.rpc_join_career_by_code.*to authenticated/i);
    expect(migrationSql).toMatch(/grant execute on function public\.rpc_claim_club.*to authenticated/i);
    expect(migrationSql).toMatch(/grant execute on function public\.rpc_delete_career.*to authenticated/i);
  });
});
