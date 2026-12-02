import fs from 'node:fs';
import path from 'node:path';
import type { CareerState, ClubTactics, FormationName, GameModel, LivePosture } from '../src/types/domain';
import {
  PersistedCareerEnvelope,
  chooseFresherCareerState,
  dehydrateCareerForStorage,
  rehydrateCareerFromStorage,
} from '../src/services/careerPersistence';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

const VALID_FORMATIONS = new Set<FormationName>([
  '4-3-3',
  '4-4-2',
  '4-2-3-1',
  '3-5-2',
  '5-3-2',
  '4-1-4-1',
  '3-4-3',
]);

const VALID_GAME_MODELS = new Set<GameModel>([
  'Contra-ataque',
  'Bola longa',
  'Jogada pelas pontas',
  'Chute de fora',
  'Equilibrado',
  'Posse de bola',
]);

const VALID_POSTURES = new Set<LivePosture>([
  'Atacar',
  'Equilibrado',
  'Defender',
  'Pressão',
]);

export interface StoredRoomSummary {
  id: string;
  nome: string;
  temporada: number;
  rodada: number;
  clubName?: string;
  clubSlug?: string;
  preset: string;
  numHumanos: number;
  horarioRodada1: string;
  horarioRodada2: string;
  updatedAt: number;
}

export interface SyncedClubTacticsRecord {
  careerId: string;
  clubId: string;
  tatica: ClubTactics;
  ownerId: string | null;
  ownerName: string | null;
  updatedAt: number;
}

export interface TacticsPatchInput {
  formacao?: FormationName;
  modeloJogo?: GameModel;
  postura?: LivePosture;
  titulares?: string[];
  banco?: string[];
  updatedBy?: string;
}

export function isValidEntityId(value: unknown): value is string {
  return typeof value === 'string' && VALID_ID_RE.test(value);
}

export function sanitizeTacticsPatch(raw: unknown): { ok: true; patch: TacticsPatchInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Payload tático inválido.' };
  }
  const obj = raw as Record<string, unknown>;
  const patch: TacticsPatchInput = {};

  if (obj.formacao !== undefined) {
    if (typeof obj.formacao !== 'string' || !VALID_FORMATIONS.has(obj.formacao as FormationName)) {
      return { ok: false, error: 'Formação tática inválida.' };
    }
    patch.formacao = obj.formacao as FormationName;
  }

  if (obj.modeloJogo !== undefined) {
    if (typeof obj.modeloJogo !== 'string' || !VALID_GAME_MODELS.has(obj.modeloJogo as GameModel)) {
      return { ok: false, error: 'Estilo de jogo inválido.' };
    }
    patch.modeloJogo = obj.modeloJogo as GameModel;
  }

  if (obj.postura !== undefined) {
    if (typeof obj.postura !== 'string' || !VALID_POSTURES.has(obj.postura as LivePosture)) {
      return { ok: false, error: 'Postura tática inválida.' };
    }
    patch.postura = obj.postura as LivePosture;
  }

  if (obj.titulares !== undefined) {
    if (
      !Array.isArray(obj.titulares) ||
      obj.titulares.length === 0 ||
      obj.titulares.length > 11 ||
      !obj.titulares.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 120)
    ) {
      return { ok: false, error: 'Lista de titulares inválida.' };
    }
    patch.titulares = obj.titulares as string[];
  }

  if (obj.banco !== undefined) {
    if (
      !Array.isArray(obj.banco) ||
      obj.banco.length > 20 ||
      !obj.banco.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 120)
    ) {
      return { ok: false, error: 'Lista do banco inválida.' };
    }
    patch.banco = obj.banco as string[];
  }

  if (obj.updatedBy !== undefined) {
    if (typeof obj.updatedBy !== 'string' || obj.updatedBy.length > 80) {
      return { ok: false, error: 'Identificador de autor inválido.' };
    }
    patch.updatedBy = obj.updatedBy.trim();
  }

  return { ok: true, patch };
}

interface DiskRoomStorePayload {
  version: number;
  rooms: Record<string, PersistedCareerEnvelope>;
}

/**
 * Authoritative multiplayer room store (mirrors the Supabase Postgres `careers`, `clubs`,
 * `players`, and `club_transfers` tables).
 *
 * Guarantees:
 * - Disk-backed atomic persistence (survives server restarts without losing rounds or signings).
 * - Strict career_id partitioning (zero cross-career mixing of clubs, players, or transfers).
 * - Monotonic anti-rollback guard (stale client snapshots NEVER roll back rounds or transfers).
 * - Immediate authoritative tactics index for live Análise do Adversário scouting.
 */
export class MultiplayerRoomStore {
  private rooms = new Map<string, CareerState>();
  // Fast club-level tactics index strictly partitioned by `${careerId}::${clubId}`
  private tacticsIndex = new Map<string, SyncedClubTacticsRecord>();
  private persistPath: string | null;

  constructor(persistPath?: string | null) {
    if (persistPath === undefined) {
      this.persistPath = path.resolve(process.cwd(), '.data', 'multiplayer-rooms.json');
    } else {
      this.persistPath = persistPath;
    }
    this.loadFromDisk();
  }

  private key(careerId: string, clubId: string): string {
    return `${careerId}::${clubId}`;
  }

  private indexRoomTactics(state: CareerState): void {
    const careerId = state.config.id;
    const now = state.lastSavedAt || Date.now();
    for (const club of state.clubs) {
      this.tacticsIndex.set(this.key(careerId, club.id), {
        careerId,
        clubId: club.id,
        tatica: club.tatica,
        ownerId: club.ownerId,
        ownerName: club.ownerName,
        updatedAt: club.tatica.updatedAt ?? now,
      });
    }
  }

  private loadFromDisk(): void {
    if (!this.persistPath) return;
    try {
      if (!fs.existsSync(this.persistPath)) return;
      const raw = fs.readFileSync(this.persistPath, 'utf-8');
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw) as DiskRoomStorePayload;
      if (!parsed || typeof parsed !== 'object' || !parsed.rooms) return;
      for (const [careerId, envelope] of Object.entries(parsed.rooms)) {
        if (!isValidEntityId(careerId) || !envelope?.config || envelope.config.id !== careerId) continue;
        const hydrated = rehydrateCareerFromStorage(envelope);
        this.rooms.set(careerId, hydrated);
        this.indexRoomTactics(hydrated);
      }
    } catch {
      // Corrupt or unreadable disk file should not crash server startup
    }
  }

  private persistToDisk(): void {
    if (!this.persistPath) return;
    try {
      const dir = path.dirname(this.persistPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const roomsObj: Record<string, PersistedCareerEnvelope> = {};
      for (const [careerId, state] of this.rooms.entries()) {
        roomsObj[careerId] = dehydrateCareerForStorage(state);
      }
      const payload: DiskRoomStorePayload = {
        version: 1,
        rooms: roomsObj,
      };
      const tmpPath = `${this.persistPath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf-8');
      fs.renameSync(tmpPath, this.persistPath);
    } catch {
      // Never throw on disk persistence failure
    }
  }

  listRooms(): StoredRoomSummary[] {
    return Array.from(this.rooms.values())
      .map((s) => {
        const userClub = s.clubs.find((c) => c.ownerId === s.currentUserId);
        return {
          id: s.config.id,
          nome: s.config.nome,
          temporada: s.temporadaAtual,
          rodada: s.rodadaAtual,
          clubName: userClub?.nomeCurto,
          clubSlug: userClub?.slug,
          preset: s.config.preset,
          numHumanos: s.config.numHumanos,
          horarioRodada1: s.config.horarioRodada1,
          horarioRodada2: s.config.horarioRodada2,
          updatedAt: s.lastSavedAt || Date.now(),
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getRoom(careerId: string): CareerState | null {
    return this.rooms.get(careerId) ?? null;
  }

  getRoomEnvelope(careerId: string): PersistedCareerEnvelope | null {
    const room = this.rooms.get(careerId);
    if (!room) return null;
    return dehydrateCareerForStorage(room);
  }

  upsertRoom(incomingRaw: CareerState | PersistedCareerEnvelope): CareerState {
    const incoming = rehydrateCareerFromStorage(incomingRaw as PersistedCareerEnvelope);
    const careerId = incoming.config.id;
    const now = Date.now();
    const existing = this.rooms.get(careerId) ?? null;

    // Monotonic anti-rollback guard: never let a stale tab overwrite a newer round or transfer!
    const winner = chooseFresherCareerState(existing, incoming) ?? incoming;

    // Also preserve any strictly newer club tactics from tacticsIndex for this exact careerId
    const mergedClubs = winner.clubs.map((club) => {
      const indexed = this.tacticsIndex.get(this.key(careerId, club.id));
      const winnerTs = club.tatica.updatedAt ?? 0;
      if (indexed && indexed.updatedAt > winnerTs) {
        return { ...club, tatica: indexed.tatica };
      }
      const nextTs = winnerTs || now;
      const stampedTactics: ClubTactics = {
        ...club.tatica,
        updatedAt: nextTs,
      };
      return { ...club, tatica: stampedTactics };
    });

    const stamped: CareerState = {
      ...winner,
      clubs: mergedClubs,
      stateRevision: Math.max(
        1,
        existing?.stateRevision ?? 1,
        incoming.stateRevision ?? 1,
        winner.stateRevision ?? 1
      ),
      lastSavedAt: Math.max(winner.lastSavedAt || 0, now),
    };

    this.rooms.set(careerId, stamped);
    this.indexRoomTactics(stamped);
    this.persistToDisk();
    return stamped;
  }

  deleteRoom(careerId: string): boolean {
    for (const k of this.tacticsIndex.keys()) {
      if (k.startsWith(`${careerId}::`)) {
        this.tacticsIndex.delete(k);
      }
    }
    const deleted = this.rooms.delete(careerId);
    if (deleted) {
      this.persistToDisk();
    }
    return deleted;
  }

  getClubTactics(careerId: string, clubId: string): SyncedClubTacticsRecord | null {
    const indexed = this.tacticsIndex.get(this.key(careerId, clubId));
    if (indexed) return indexed;
    const room = this.rooms.get(careerId);
    const club = room?.clubs.find((c) => c.id === clubId);
    if (!club) return null;
    return {
      careerId,
      clubId,
      tatica: club.tatica,
      ownerId: club.ownerId,
      ownerName: club.ownerName,
      updatedAt: club.tatica.updatedAt ?? room!.lastSavedAt ?? Date.now(),
    };
  }

  updateClubTactics(
    careerId: string,
    clubId: string,
    patch: TacticsPatchInput,
    actorUserId?: string
  ): { ok: true; record: SyncedClubTacticsRecord } | { ok: false; status: number; error: string } {
    const room = this.rooms.get(careerId);
    const existing = this.tacticsIndex.get(this.key(careerId, clubId));
    const club = room?.clubs.find((c) => c.id === clubId);

    // Ownership guard when club has an assigned human owner and actorUserId is provided
    const ownerId = club?.ownerId ?? existing?.ownerId ?? null;
    const isAdmin = Boolean(
      actorUserId && room?.participants.some((p) => p.id === actorUserId && p.isAdmin)
    );
    if (ownerId && actorUserId && actorUserId !== ownerId && !isAdmin) {
      return {
        ok: false,
        status: 403,
        error: 'Apenas o técnico dono do clube ou o administrador pode alterar esta escalação.',
      };
    }

    const now = Date.now();
    const baseTactics: ClubTactics = club?.tatica ??
      existing?.tatica ?? {
        formacao: '4-3-3',
        modeloJogo: 'Equilibrado',
        postura: 'Equilibrado',
        titulares: [],
        banco: [],
      };

    const nextTactics: ClubTactics = {
      ...baseTactics,
      ...patch,
      updatedAt: now,
      updatedBy: patch.updatedBy ?? club?.ownerName ?? existing?.ownerName ?? baseTactics.updatedBy ?? 'Técnico',
    };

    const record: SyncedClubTacticsRecord = {
      careerId,
      clubId,
      tatica: nextTactics,
      ownerId,
      ownerName: club?.ownerName ?? existing?.ownerName ?? null,
      updatedAt: now,
    };

    this.tacticsIndex.set(this.key(careerId, clubId), record);

    if (room && club) {
      this.rooms.set(careerId, {
        ...room,
        stateRevision: (room.stateRevision ?? 1) + 1,
        lastSavedAt: now,
        clubs: room.clubs.map((c) => (c.id === clubId ? { ...c, tatica: nextTactics } : c)),
      });
      this.persistToDisk();
    }

    return { ok: true, record };
  }
}
