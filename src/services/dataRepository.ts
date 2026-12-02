import { CareerState, ClubTactics, LobbyParticipant } from '../types/domain';
import { createInitialClubs } from '../data/clubs2026';
import { getStoredAuthSession } from './authService';
import { getSupabaseClient, isOnlineMode } from './supabaseClient';
import { createMeteredFetch } from '../online/usageMeter';
import { deleteCareerOnline } from '../online/onlineActions';

const meteredFetch = createMeteredFetch();
import {
  PersistedCareerEnvelope,
  chooseFresherCareerState,
  dehydrateCareerForStorage,
  reconcileCareerIntegrity,
  rehydrateCareerFromStorage,
} from './careerPersistence';

/**
 * Abstract Data Layer — automatically uses Supabase (Postgres + RLS + RPCs)
 * when VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY are configured (via Antigravity MCP),
 * and otherwise uses the disk-backed Express multiplayer backend (/api/careers)
 * with compacted LocalStorage persistence so rounds and club transfers NEVER roll back or mix across careers.
 */
export interface SavedCareerSummary {
  id: string;
  roomCode?: string;
  phase?: CareerState['phase'];
  isAdmin?: boolean;
  nome: string;
  temporada: number;
  rodada: number;
  clubName?: string;
  clubSlug?: string;
  preset?: string;
  numHumanos?: number;
  horarioRodada1?: string;
  horarioRodada2?: string;
  updatedAt: number;
}

export interface SyncedClubTacticsPayload {
  clubId: string;
  tatica: ClubTactics;
  ownerId: string | null;
  ownerName: string | null;
  updatedAt: number;
}

export interface IDataRepository {
  readonly adapterName: string;
  loadCareerSync(careerId?: string): CareerState | null;
  loadCareer(careerId?: string): Promise<CareerState | null>;
  saveCareerSync(state: CareerState): void;
  saveCareer(state: CareerState): Promise<void>;
  listSavedCareers(): Promise<SavedCareerSummary[]>;
  deleteCareer(careerId: string): Promise<void>;
  saveClubTactics(
    careerId: string,
    clubId: string,
    tatica: ClubTactics,
    actorUserId?: string
  ): Promise<SyncedClubTacticsPayload | null>;
  fetchClubTactics(careerId: string, clubId: string): Promise<SyncedClubTacticsPayload | null>;
  exportJSON(state: CareerState): string;
  importJSON(rawJson: string): CareerState;
}

const INDEX_KEY = 'br26_careers_index_v3';
const STATE_PREFIX = 'br26_career_state_v3_';
const ACTIVE_KEY = 'br26_active_career_id_v3';

function canUseLocalExpressApi(): boolean {
  if (typeof window === 'undefined') return false;
  if (isOnlineMode()) return false;
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    if (env?.PROD === true || env?.PROD === 'true') {
      return false;
    }
  } catch {
    // ignore
  }
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

function readLocalIndex(): SavedCareerSummary[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    const parsed = raw ? (JSON.parse(raw) as SavedCareerSummary[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readLocalCareerById(careerId: string): CareerState | null {
  if (typeof window === 'undefined' || !careerId) return null;
  try {
    const raw = localStorage.getItem(`${STATE_PREFIX}${careerId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedCareerEnvelope;
    if (!parsed?.config || parsed.config.id !== careerId) return null;
    return rehydrateCareerFromStorage(parsed);
  } catch {
    return null;
  }
}

function writeLocalCareerEnvelope(state: CareerState, compact: PersistedCareerEnvelope): void {
  if (typeof window === 'undefined') return;
  const id = state.config.id;
  const serialized = JSON.stringify(compact);
  const userClub = state.clubs.find((c) => c.ownerId === state.currentUserId);
  const currentParticipant = state.participants.find((p) => p.id === state.currentUserId);
  const summary: SavedCareerSummary = {
    id,
    roomCode: state.config.roomCode,
    phase: state.phase,
    isAdmin: currentParticipant ? currentParticipant.isAdmin : true,
    nome: state.config.nome,
    temporada: state.temporadaAtual,
    rodada: state.rodadaAtual,
    clubName: userClub?.nomeCurto ?? 'Sem clube',
    clubSlug: userClub?.slug ?? '',
    preset: state.config.preset,
    numHumanos: state.config.numHumanos,
    horarioRodada1: state.config.horarioRodada1,
    horarioRodada2: state.config.horarioRodada2,
    updatedAt: compact.lastSavedAt || Date.now(),
  };

  const updateIndex = () => {
    const filtered = readLocalIndex().filter((c) => c.id !== id);
    filtered.unshift(summary);
    localStorage.setItem(INDEX_KEY, JSON.stringify(filtered.slice(0, 15)));
    localStorage.setItem(ACTIVE_KEY, id);
  };

  try {
    localStorage.setItem(`${STATE_PREFIX}${id}`, serialized);
    updateIndex();
    return;
  } catch {
    // Quota fallback: prune old fixtures from this state and, if needed, evict oldest inactive cached career from localStorage (server still keeps it!)
    try {
      const extraCompact = dehydrateCareerForStorage({
        ...state,
        news: state.news.slice(0, 12),
        adminLogs: state.adminLogs.slice(0, 15),
        chat: state.chat.slice(-40),
        fixtures: state.fixtures.map((f) =>
          f.status === 'encerrado' && f.result && f.rodada < state.rodadaAtual
            ? {
                ...f,
                result: {
                  ...f.result,
                  events: f.result.events.filter((e) => e.tipo === 'goal' || e.tipo === 'penalty_goal'),
                  heatmapPoints: [],
                  shots: [],
                },
              }
            : f
        ),
      });
      localStorage.setItem(`${STATE_PREFIX}${id}`, JSON.stringify(extraCompact));
      updateIndex();
      return;
    } catch {
      // Evict oldest inactive career blobs from localStorage to free quota for the active career
      const index = readLocalIndex();
      for (let i = index.length - 1; i >= 0; i--) {
        if (index[i].id === id) continue;
        localStorage.removeItem(`${STATE_PREFIX}${index[i].id}`);
        try {
          localStorage.setItem(`${STATE_PREFIX}${id}`, serialized);
          updateIndex();
          return;
        } catch {
          // continue freeing space
        }
      }
    }
  }
}

function saveLocalCacheOnly(state: CareerState): PersistedCareerEnvelope | null {
  if (typeof window === 'undefined') return null;
  if (state.phase === 'entry' || state.phase === 'wizard') return null;
  const stamped: CareerState = {
    ...state,
    lastSavedAt: Date.now(),
    stateRevision: Math.max(1, state.stateRevision ?? 1),
  };
  const compact = dehydrateCareerForStorage(stamped);
  writeLocalCareerEnvelope(stamped, compact);
  return compact;
}

function isMissingRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === '42883') return true;
  return /could not find the function|does not exist/i.test(error.message ?? '');
}

function isLocalCacheAtLeastAsFresh(
  localState: CareerState,
  meta: {
    current_season?: unknown;
    current_round?: unknown;
    state_revision?: unknown;
    last_reset_at?: unknown;
  }
): boolean {
  const remoteResetMs = meta.last_reset_at ? Date.parse(String(meta.last_reset_at)) : 0;
  const localResetMs = localState.lastResetAt ?? 0;
  if (Number.isFinite(remoteResetMs) && remoteResetMs > localResetMs) {
    return false;
  }

  const remoteSeason = Number(meta.current_season ?? 0);
  const remoteRound = Number(meta.current_round ?? 0);
  const remoteRev = Number(meta.state_revision ?? 1);
  const localRev = localState.stateRevision ?? 1;

  if (localState.temporadaAtual !== remoteSeason) {
    return localState.temporadaAtual > remoteSeason;
  }
  if (localState.rodadaAtual !== remoteRound) {
    return localState.rodadaAtual > remoteRound;
  }
  return localRev >= remoteRev;
}

function mergeCareerSummaries(a: SavedCareerSummary[], b: SavedCareerSummary[]): SavedCareerSummary[] {
  const byId = new Map<string, SavedCareerSummary>();
  for (const item of [...a, ...b]) {
    if (!item?.id) continue;
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      continue;
    }
    const itemIsFresher =
      item.temporada > prev.temporada ||
      (item.temporada === prev.temporada && item.rodada > prev.rodada) ||
      (item.temporada === prev.temporada && item.rodada === prev.rodada && item.updatedAt > prev.updatedAt);

    byId.set(item.id, {
      ...(itemIsFresher ? prev : item),
      ...(itemIsFresher ? item : prev),
      clubName: (itemIsFresher ? item.clubName : prev.clubName) || prev.clubName || item.clubName,
      clubSlug: (itemIsFresher ? item.clubSlug : prev.clubSlug) || prev.clubSlug || item.clubSlug,
    });
  }
  return Array.from(byId.values()).sort((x, y) => y.updatedAt - x.updatedAt);
}

export class LocalStorageDataRepository implements IDataRepository {
  readonly adapterName = 'ExpressMultiplayer + LocalStorage (pronto para Supabase)';

  loadCareerSync(careerId?: string): CareerState | null {
    if (typeof window === 'undefined') return null;
    const targetId = careerId || localStorage.getItem(ACTIVE_KEY) || readLocalIndex()[0]?.id;
    if (!targetId) return null;
    const localState = readLocalCareerById(targetId);
    if (localState) {
      try {
        localStorage.setItem(ACTIVE_KEY, targetId);
      } catch {
        // ignore
      }
    }
    return localState;
  }

  async loadCareer(careerId?: string): Promise<CareerState | null> {
    if (typeof window === 'undefined') return null;
    const targetId = careerId || localStorage.getItem(ACTIVE_KEY) || readLocalIndex()[0]?.id;
    let resolvedTargetId = targetId;

    if (!resolvedTargetId) {
      // Check if the disk-backed server already knows about saved careers
      const serverList = await this.listSavedCareers();
      resolvedTargetId = serverList[0]?.id;
    }
    if (!resolvedTargetId) return null;

    const localState = readLocalCareerById(resolvedTargetId);
    let remoteState: CareerState | null = null;

    if (canUseLocalExpressApi()) {
      try {
        const resp = await meteredFetch(`/api/careers/${encodeURIComponent(resolvedTargetId)}`, {
          cache: 'no-store',
        });
        if (resp.ok) {
          const data = (await resp.json()) as { state?: PersistedCareerEnvelope };
          if (data?.state?.config?.id === resolvedTargetId) {
            remoteState = rehydrateCareerFromStorage(data.state);
          }
        }
      } catch {
        // Offline fallback — localState still protects progress
      }
    }

    // Monotonic anti-rollback selection: ALWAYS pick the fresher/more progressed copy!
    const winner = chooseFresherCareerState(localState, remoteState);
    if (!winner) return null;

    // Heal whichever side lagged behind so both stay 100% synced
    const compact = dehydrateCareerForStorage(winner);
    writeLocalCareerEnvelope(winner, compact);
    if (canUseLocalExpressApi() && localState && (!remoteState || winner.rodadaAtual > remoteState.rodadaAtual || (winner.transfers?.length ?? 0) > (remoteState.transfers?.length ?? 0))) {
      meteredFetch(`/api/careers/${encodeURIComponent(winner.config.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: compact }),
      }).catch(() => {});
    }

    return winner;
  }

  saveCareerSync(state: CareerState): void {
    if (typeof window === 'undefined') return;
    if (state.phase === 'entry' || state.phase === 'wizard') return;
    const id = state.config.id;
    const stamped: CareerState = {
      ...state,
      lastSavedAt: Date.now(),
      stateRevision: Math.max(1, state.stateRevision ?? 1),
    };
    const compact = dehydrateCareerForStorage(stamped);
    writeLocalCareerEnvelope(stamped, compact);

    // Best-effort non-blocking unload beacon to Express disk store (dev only)
    if (canUseLocalExpressApi()) {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const payload = JSON.stringify({ state: compact });
          const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
          navigator.sendBeacon(`/api/careers/${encodeURIComponent(id)}/beacon`, blob);
        }
      } catch {
        // ignore beacon errors
      }
    }
  }

  async saveCareer(state: CareerState): Promise<void> {
    if (typeof window === 'undefined') return;
    if (state.phase === 'entry' || state.phase === 'wizard') return;
    const id = state.config.id;
    const stamped: CareerState = {
      ...state,
      lastSavedAt: Date.now(),
      stateRevision: Math.max(1, state.stateRevision ?? 1),
    };
    const compact = dehydrateCareerForStorage(stamped);

    // 1. Persist locally synchronously first
    writeLocalCareerEnvelope(stamped, compact);

    // 2. Sync authoritative state to Express disk-backed backend room (dev only)
    if (canUseLocalExpressApi()) {
      try {
        await meteredFetch(`/api/careers/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({ state: compact }),
        });
      } catch {
        // Offline / static mode fallback
      }
    }
  }

  async listSavedCareers(): Promise<SavedCareerSummary[]> {
    if (typeof window === 'undefined') return [];
    const localList = readLocalIndex();
    if (!canUseLocalExpressApi()) return localList;
    try {
      const resp = await meteredFetch('/api/careers', { cache: 'no-store' });
      if (resp.ok) {
        const data = (await resp.json()) as { careers?: SavedCareerSummary[] };
        if (Array.isArray(data?.careers) && data.careers.length > 0) {
          const merged = mergeCareerSummaries(localList, data.careers);
          try {
            localStorage.setItem(INDEX_KEY, JSON.stringify(merged.slice(0, 15)));
          } catch {
            // ignore
          }
          return merged;
        }
      }
    } catch {
      // Offline fallback
    }
    return localList;
  }

  async deleteCareer(careerId: string): Promise<void> {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(`${STATE_PREFIX}${careerId}`);
    const list = readLocalIndex().filter((c) => c.id !== careerId);
    localStorage.setItem(INDEX_KEY, JSON.stringify(list));
    if (localStorage.getItem(ACTIVE_KEY) === careerId) {
      if (list[0]?.id) {
        localStorage.setItem(ACTIVE_KEY, list[0].id);
      } else {
        localStorage.removeItem(ACTIVE_KEY);
      }
    }
    try {
      await meteredFetch(`/api/careers/${encodeURIComponent(careerId)}`, { method: 'DELETE' });
    } catch {
      // ignore offline
    }
  }

  async saveClubTactics(
    careerId: string,
    clubId: string,
    tatica: ClubTactics,
    actorUserId?: string
  ): Promise<SyncedClubTacticsPayload | null> {
    if (typeof window === 'undefined') return null;
    try {
      const resp = await meteredFetch(
        `/api/careers/${encodeURIComponent(careerId)}/clubs/${encodeURIComponent(clubId)}/tactics`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(actorUserId ? { 'X-User-Id': actorUserId } : {}),
          },
          body: JSON.stringify({ tatica, actorUserId }),
        }
      );
      if (resp.ok) {
        const data = (await resp.json()) as { record?: SyncedClubTacticsPayload };
        if (data?.record) return data.record;
      }
    } catch {
      // ignore offline
    }
    return null;
  }

  async fetchClubTactics(careerId: string, clubId: string): Promise<SyncedClubTacticsPayload | null> {
    if (typeof window === 'undefined') return null;
    try {
      const resp = await meteredFetch(
        `/api/careers/${encodeURIComponent(careerId)}/clubs/${encodeURIComponent(clubId)}/tactics`,
        { cache: 'no-store' }
      );
      if (resp.ok) {
        const data = (await resp.json()) as { record?: SyncedClubTacticsPayload };
        if (data?.record) return data.record;
      }
    } catch {
      // fallback to local cache if server unreachable
    }
    return null;
  }

  exportJSON(state: CareerState): string {
    return JSON.stringify(reconcileCareerIntegrity(state), null, 2);
  }

  importJSON(rawJson: string): CareerState {
    const parsed = JSON.parse(rawJson) as CareerState;
    if (!parsed || !parsed.config || !Array.isArray(parsed.clubs) || !Array.isArray(parsed.players)) {
      throw new Error('Arquivo JSON inválido para uma carreira do Brasileirão 2026.');
    }
    return reconcileCareerIntegrity(parsed);
  }
}

/**
 * Production Supabase Postgres + RLS + RPC Repository.
 * Activated automatically once VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY are configured via Antigravity MCP.
 * Enforces monotonic anti-rollback saves and strict per-career isolation for clubs, players, and transfers.
 */
export function clearUnscopedLocalCareerCache(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(ACTIVE_KEY);
    localStorage.removeItem(INDEX_KEY);
  } catch {
    // ignore
  }
}

export class SupabaseDataRepository implements IDataRepository {
  readonly adapterName = 'SupabaseDataRepository (Postgres + RLS + RPC)';
  private fallback = new LocalStorageDataRepository();

  loadCareerSync(careerId?: string): CareerState | null {
    if (isOnlineMode() && !careerId) return null;
    return this.fallback.loadCareerSync(careerId);
  }

  async loadCareer(careerId?: string): Promise<CareerState | null> {
    const sb = getSupabaseClient();
    const online = isOnlineMode();
    const targetId = online
      ? careerId || undefined
      : careerId || (typeof window !== 'undefined' ? localStorage.getItem(ACTIVE_KEY) : null) || undefined;

    if (!targetId) {
      return null;
    }

    const localState = this.fallback.loadCareerSync(targetId);

    if (!sb) {
      return online ? null : this.fallback.loadCareer(targetId);
    }

    let remoteState: CareerState | null = null;
    interface LiveMetaRow {
      phase?: string;
      room_code?: string | null;
      current_season?: number;
      current_round?: number;
      state_revision?: number;
      last_reset_at?: string | null;
      config_json?: Record<string, unknown>;
    }
    interface LiveParticipantRow {
      user_id: string;
      display_name: string;
      avatar_color: string;
      is_admin: boolean;
      club_id: string | null;
      joined_at: string;
    }
    interface LiveClubRow {
      id: string;
      owner_user_id: string | null;
      owner_name: string | null;
      budget_brl: number;
      reserved_brl: number;
      tactics_json: ClubTactics | null;
    }
    let liveMeta: LiveMetaRow | null = null;
    let participantRows: LiveParticipantRow[] | null = null;
    let clubRows: LiveClubRow[] | null = null;
    let authUserInfo: { userId: string; displayName: string } | null = null;

    try {
      // Fast-path: when active career is cached for the SAME authenticated user, 1 tiny metadata query avoids extra traffic
      if (localState && localState.phase === 'active') {
        const storedSession = getStoredAuthSession();
        if (!storedSession || localState.currentUserId === storedSession.userId) {
          const { data: fastMeta, error: fastErr } = await sb
            .from('careers')
            .select('current_season, current_round, state_revision, last_reset_at')
            .eq('id', targetId)
            .maybeSingle();

          if (!fastErr && fastMeta && isLocalCacheAtLeastAsFresh(localState, fastMeta)) {
            return localState;
          }
        }
      }

      const { data: userData } = await sb.auth.getUser();
      const authUser = userData.user;
      if (authUser) {
        const metaNick =
          typeof authUser.user_metadata?.nickname === 'string' && authUser.user_metadata.nickname.trim()
            ? authUser.user_metadata.nickname.trim()
            : authUser.email?.split('@')[0] || 'Técnico';
        authUserInfo = { userId: authUser.id, displayName: metaNick };
      }

      const [metaRes, partsRes, clubsRes] = await Promise.all([
        sb
          .from('careers')
          .select('phase, room_code, current_season, current_round, state_revision, last_reset_at, config_json')
          .eq('id', targetId)
          .maybeSingle(),
        sb
          .from('career_participants')
          .select('user_id, display_name, avatar_color, is_admin, club_id, joined_at')
          .eq('career_id', targetId)
          .order('joined_at', { ascending: true }),
        sb
          .from('clubs')
          .select('id, owner_user_id, owner_name, budget_brl, reserved_brl, tactics_json')
          .eq('career_id', targetId),
      ]);

      if (!metaRes.error && metaRes.data) {
        liveMeta = metaRes.data as LiveMetaRow;
      }
      if (!partsRes.error && Array.isArray(partsRes.data)) {
        participantRows = partsRes.data as LiveParticipantRow[];
      }
      if (!clubsRes.error && Array.isArray(clubsRes.data)) {
        clubRows = clubsRes.data as LiveClubRow[];
      }

      const needRemoteSnapshot = !localState || !liveMeta || !isLocalCacheAtLeastAsFresh(localState, liveMeta);
      if (needRemoteSnapshot) {
        const { data, error } = await sb
          .from('careers')
          .select('state_snapshot_json, state_revision')
          .eq('id', targetId)
          .maybeSingle();

        if (!error && data?.state_snapshot_json) {
          const hydrated = rehydrateCareerFromStorage(data.state_snapshot_json as PersistedCareerEnvelope);
          hydrated.stateRevision = Math.max(
            hydrated.stateRevision ?? 1,
            Number(data.state_revision ?? 1)
          );
          remoteState = reconcileCareerIntegrity(hydrated);
        }
      }
    } catch {
      // Fallback safely to local cache
    }

    const baseWinner = chooseFresherCareerState(localState, remoteState);
    if (!baseWinner) {
      return online ? null : this.fallback.loadCareer(targetId);
    }

    let finalState = baseWinner;

    if (liveMeta) {
      const nextPhase =
        liveMeta.phase === 'lobby' || liveMeta.phase === 'active'
          ? liveMeta.phase
          : finalState.phase;
      const roomCode = liveMeta.room_code || finalState.config.roomCode || undefined;
      const linkConvite = roomCode
        ? `${typeof window !== 'undefined' ? window.location.origin : 'https://brasileirao2026.app'}/?sala=${roomCode}`
        : finalState.config.linkConvite;
      finalState = {
        ...finalState,
        phase: nextPhase,
        config: {
          ...finalState.config,
          ...(roomCode ? { roomCode, linkConvite } : {}),
        },
      };
    }

    if (participantRows && participantRows.length > 0) {
      const myUserId = authUserInfo?.userId ?? finalState.currentUserId;
      const participants: LobbyParticipant[] = participantRows.map((row) => ({
        id: row.user_id,
        nome: row.display_name || 'Técnico',
        avatarCor: row.avatar_color || '#166534',
        iniciais: (row.display_name || 'TE').slice(0, 2).toUpperCase(),
        isAdmin: Boolean(row.is_admin),
        isOnline: row.user_id === myUserId,
        clubeId: row.club_id ?? null,
        joinedAt: row.joined_at ? Date.parse(row.joined_at) : Date.now(),
      }));
      finalState = { ...finalState, participants };
    }

    if (clubRows && clubRows.length > 0) {
      const byClubId = new Map(clubRows.map((r) => [r.id, r]));
      finalState = {
        ...finalState,
        clubs: finalState.clubs.map((c) => {
          const row = byClubId.get(c.id);
          if (!row) return c;
          return {
            ...c,
            ownerId: row.owner_user_id ?? null,
            ownerName: row.owner_name ?? null,
            caixa: typeof row.budget_brl === 'number' ? row.budget_brl : c.caixa,
            caixaReservado: typeof row.reserved_brl === 'number' ? row.reserved_brl : c.caixaReservado,
            tatica: row.tactics_json ?? c.tatica,
          };
        }),
      };
    }

    if (authUserInfo) {
      const me = finalState.participants.find((p) => p.id === authUserInfo!.userId);
      finalState = {
        ...finalState,
        currentUserId: authUserInfo.userId,
        currentUserName: me?.nome || authUserInfo.displayName,
      };
    }

    finalState = reconcileCareerIntegrity(finalState);

    if (typeof window !== 'undefined') {
      writeLocalCareerEnvelope(finalState, dehydrateCareerForStorage(finalState));
    }
    return finalState;
  }

  saveCareerSync(state: CareerState): void {
    // Phase 1: Local cache only — zero network / zero beacon traffic
    saveLocalCacheOnly(state);
  }

  async saveCareer(state: CareerState): Promise<void> {
    if (state.phase === 'entry' || state.phase === 'wizard') return;

    const stamped: CareerState = {
      ...state,
      lastSavedAt: Date.now(),
      stateRevision: Math.max(1, state.stateRevision ?? 1),
    };
    const compact = saveLocalCacheOnly(stamped) ?? dehydrateCareerForStorage(stamped);

    const sb = getSupabaseClient();
    if (!sb) {
      if (!isOnlineMode()) {
        await this.fallback.saveCareer(stamped);
      }
      return;
    }

    try {
      // Phase 1: Minimal ~90 B return RPC (never returns state_snapshot_json; no club_transfers upsert on every save)
      const { error: rpcError } = await sb.rpc('save_career_state_minimal', {
        p_career_id: stamped.config.id,
        p_name: stamped.config.nome,
        p_phase: stamped.phase,
        p_current_season: stamped.temporadaAtual,
        p_current_round: stamped.rodadaAtual,
        p_state_revision: stamped.stateRevision,
        p_config_json: stamped.config,
        p_state_snapshot_json: compact,
        p_clock_now_ms: stamped.clockNowMs,
        p_clock_paused: stamped.clockPaused,
        p_clock_speed: stamped.clockSpeedMultiplier,
        p_last_reset_at: stamped.lastResetAt ? new Date(stamped.lastResetAt).toISOString() : null,
      });

      if (rpcError && isMissingRpcError(rpcError)) {
        // Fallback direct upsert without .select() (Prefer: return=minimal => 0 B response)
        await sb.from('careers').upsert(
          {
            id: stamped.config.id,
            name: stamped.config.nome,
            phase: stamped.phase,
            current_season: stamped.temporadaAtual,
            current_round: stamped.rodadaAtual,
            state_revision: stamped.stateRevision,
            config_json: stamped.config,
            state_snapshot_json: compact,
            clock_now_ms: stamped.clockNowMs,
            clock_paused: stamped.clockPaused,
            clock_speed: stamped.clockSpeedMultiplier,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );
      }
    } catch {
      // Local cache already persisted
    }
  }

  async listSavedCareers(): Promise<SavedCareerSummary[]> {
    const sb = getSupabaseClient();
    if (isOnlineMode()) {
      if (!sb) return [];
      try {
        const { data: userData } = await sb.auth.getUser();
        const uid = userData.user?.id;
        if (!uid) return [];

        const [{ data, error }, { data: myParts }] = await Promise.all([
          sb
            .from('careers')
            .select('id, room_code, name, phase, current_season, current_round, config_json, updated_at, created_by')
            .order('updated_at', { ascending: false })
            .limit(20),
          sb
            .from('career_participants')
            .select('career_id, club_id, is_admin')
            .eq('user_id', uid),
        ]);

        if (error || !Array.isArray(data)) return [];

        const clubLookup = new Map(createInitialClubs().map((c) => [c.id, c]));
        const partByCareer = new Map(
          (Array.isArray(myParts) ? myParts : []).map((p) => [
            String(p.career_id),
            {
              clubId: typeof p.club_id === 'string' ? p.club_id : null,
              isAdmin: Boolean(p.is_admin),
            },
          ])
        );

        return data.map((row) => {
          const cfg = (row.config_json ?? {}) as Record<string, unknown>;
          const part = partByCareer.get(String(row.id));
          const club = part?.clubId ? clubLookup.get(part.clubId) : undefined;
          return {
            id: String(row.id),
            roomCode:
              typeof row.room_code === 'string' && row.room_code
                ? row.room_code
                : typeof cfg.roomCode === 'string'
                  ? cfg.roomCode
                  : undefined,
            phase:
              row.phase === 'lobby' || row.phase === 'active'
                ? (row.phase as CareerState['phase'])
                : 'lobby',
            isAdmin: part ? part.isAdmin : row.created_by === uid,
            nome: String(row.name),
            temporada: Number(row.current_season ?? 2026),
            rodada: Number(row.current_round ?? 0),
            clubName: club?.nomeCurto ?? 'Sem clube',
            clubSlug: club?.slug ?? '',
            preset: typeof cfg.preset === 'string' ? cfg.preset : undefined,
            numHumanos: typeof cfg.numHumanos === 'number' ? cfg.numHumanos : undefined,
            horarioRodada1: typeof cfg.horarioRodada1 === 'string' ? cfg.horarioRodada1 : undefined,
            horarioRodada2: typeof cfg.horarioRodada2 === 'string' ? cfg.horarioRodada2 : undefined,
            updatedAt: row.updated_at ? Date.parse(String(row.updated_at)) : Date.now(),
          };
        });
      } catch {
        return [];
      }
    }

    const localList = await this.fallback.listSavedCareers();
    if (!sb) return localList;
    try {
      const { data, error } = await sb
        .from('careers')
        .select('id, name, current_season, current_round, config_json, updated_at')
        .order('updated_at', { ascending: false })
        .limit(20);
      if (!error && Array.isArray(data) && data.length > 0) {
        const remoteSummaries: SavedCareerSummary[] = data.map((row) => {
          const cfg = (row.config_json ?? {}) as Record<string, unknown>;
          return {
            id: String(row.id),
            nome: String(row.name),
            temporada: Number(row.current_season ?? 2026),
            rodada: Number(row.current_round ?? 0),
            preset: typeof cfg.preset === 'string' ? cfg.preset : undefined,
            numHumanos: typeof cfg.numHumanos === 'number' ? cfg.numHumanos : undefined,
            horarioRodada1: typeof cfg.horarioRodada1 === 'string' ? cfg.horarioRodada1 : undefined,
            horarioRodada2: typeof cfg.horarioRodada2 === 'string' ? cfg.horarioRodada2 : undefined,
            updatedAt: row.updated_at ? Date.parse(String(row.updated_at)) : Date.now(),
          };
        });
        return mergeCareerSummaries(localList, remoteSummaries);
      }
    } catch {
      // Fallback safely
    }
    return localList;
  }

  async deleteCareer(careerId: string): Promise<void> {
    if (isOnlineMode()) {
      await deleteCareerOnline(careerId);
      if (typeof window !== 'undefined') {
        localStorage.removeItem(`${STATE_PREFIX}${careerId}`);
        const list = readLocalIndex().filter((c) => c.id !== careerId);
        localStorage.setItem(INDEX_KEY, JSON.stringify(list));
        if (localStorage.getItem(ACTIVE_KEY) === careerId) {
          localStorage.removeItem(ACTIVE_KEY);
        }
      }
      return;
    }
    await this.fallback.deleteCareer(careerId);
    const sb = getSupabaseClient();
    if (!sb) return;
    try {
      await sb.from('careers').delete().eq('id', careerId);
    } catch {
      // ignore
    }
  }

  async saveClubTactics(
    careerId: string,
    clubId: string,
    tatica: ClubTactics,
    actorUserId?: string
  ): Promise<SyncedClubTacticsPayload | null> {
    const sb = getSupabaseClient();
    if (sb) {
      try {
        const { data, error } = await sb.rpc('update_club_tactics_minimal', {
          p_career_id: careerId,
          p_club_id: clubId,
          p_tactics_json: tatica,
          p_actor_name: tatica.updatedBy ?? null,
        });
        if (!error && data) {
          const row = data as Record<string, unknown>;
          const updatedAtMs = Number(row.updated_at_ms ?? tatica.updatedAt ?? Date.now());
          return {
            clubId,
            tatica: { ...tatica, updatedAt: updatedAtMs },
            ownerId: (row.owner_user_id as string | null) ?? actorUserId ?? null,
            ownerName: (row.owner_name as string | null) ?? tatica.updatedBy ?? null,
            updatedAt: updatedAtMs,
          };
        }
        if (error && isMissingRpcError(error)) {
          const { data: legacyData, error: legacyErr } = await sb.rpc('update_club_tactics_atomic', {
            p_career_id: careerId,
            p_club_id: clubId,
            p_tactics_json: tatica,
            p_actor_name: tatica.updatedBy ?? null,
          });
          if (!legacyErr && legacyData) {
            const row = legacyData as Record<string, unknown>;
            return {
              clubId,
              tatica: (row.tactics_json as ClubTactics) ?? tatica,
              ownerId: (row.owner_user_id as string | null) ?? null,
              ownerName: (row.owner_name as string | null) ?? null,
              updatedAt: row.tactics_updated_at
                ? Date.parse(String(row.tactics_updated_at))
                : Date.now(),
            };
          }
        }
      } catch {
        // Fallback safely
      }
    }
    return isOnlineMode() ? null : this.fallback.saveClubTactics(careerId, clubId, tatica, actorUserId);
  }

  async fetchClubTactics(careerId: string, clubId: string): Promise<SyncedClubTacticsPayload | null> {
    const sb = getSupabaseClient();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('clubs')
          .select('id, tactics_json, owner_user_id, owner_name, tactics_updated_at')
          .eq('career_id', careerId)
          .eq('id', clubId)
          .maybeSingle();
        if (!error && data?.tactics_json) {
          return {
            clubId,
            tatica: data.tactics_json as ClubTactics,
            ownerId: (data.owner_user_id as string | null) ?? null,
            ownerName: (data.owner_name as string | null) ?? null,
            updatedAt: data.tactics_updated_at ? Date.parse(String(data.tactics_updated_at)) : Date.now(),
          };
        }
      } catch {
        // Fallback safely
      }
    }
    return isOnlineMode() ? null : this.fallback.fetchClubTactics(careerId, clubId);
  }

  exportJSON(state: CareerState): string {
    return this.fallback.exportJSON(state);
  }

  importJSON(rawJson: string): CareerState {
    return this.fallback.importJSON(rawJson);
  }
}

export function createDataRepository(): IDataRepository {
  return isOnlineMode() ? new SupabaseDataRepository() : new LocalStorageDataRepository();
}

export const dataRepository: IDataRepository = createDataRepository();

/**
 * Blueprint documenting exact Supabase tables, RLS, RPCs & Realtime channels
 * implemented in /supabase/migrations/.
 */
export const SUPABASE_MIGRATION_BLUEPRINT = {
  migrationFile: 'supabase/migrations/20260101000000_brasileirao_multiplayer_schema.sql',
  isolationMigrationFile: 'supabase/migrations/20260102000000_career_isolation_and_transfers.sql',
  tables: [
    { name: 'careers', columns: 'id, name, config_json, state_snapshot_json, state_revision, last_reset_at, phase, current_season, current_round, clock_now_ms, clock_paused, clock_speed, created_by' },
    { name: 'career_participants', columns: 'career_id, user_id, display_name, avatar_color, is_admin, club_id, last_seen_at' },
    { name: 'clubs', columns: 'career_id, id, slug, name, owner_user_id, owner_name, budget_brl, reserved_brl, tactics_json, tactics_updated_at, tactics_updated_by, infra_json, board_confidence' },
    { name: 'players', columns: 'career_id, id, club_id (FK -> clubs[career_id, id]), name, position, age, overall, potential, attributes_json, market_value_brl, salary_brl, contract_end, fitness, morale, injury_rounds, suspended_rounds, stats_json' },
    { name: 'club_transfers', columns: 'career_id, id, player_id, origin_club_id, origin_club_name, destination_club_id, destination_club_name, fee_brl, salary_brl, season, round, transferred_at' },
    { name: 'transfer_auctions', columns: 'career_id, id, player_id, status, opened_at, closes_at, anti_snipe_count, current_bid_json' },
    { name: 'auction_bids', columns: 'id, career_id, auction_id, club_id, user_id, fee_brl, salary_brl, years, created_at' },
    { name: 'fixtures', columns: 'career_id, id, season, round, home_club_id, away_club_id, scheduled_at, status, seed, engine_version, result_json' },
    { name: 'match_commands', columns: 'id, career_id, fixture_id, minute, side, command_type, payload_json, created_by' },
    { name: 'lobby_messages', columns: 'id, career_id, sender_id, message, created_at' },
    { name: 'career_logs_news', columns: 'id, career_id, kind, round, title, body, created_at' },
  ],
  realtimeChannels: [
    'career:{id}:clubs -> Postgres Changes UPDATE on clubs (sincronização instantânea de escalação/tática para Análise do Adversário)',
    'career:{id}:transfers -> Postgres Changes INSERT on club_transfers (contratações salvas e isoladas por carreira)',
    'career:{id}:presence -> Supabase Realtime Presence (avatares online e escolha de clube)',
    'career:{id}:chat -> Postgres Changes INSERT on lobby_messages',
    'career:{id}:auctions -> Postgres Changes on transfer_auctions & auction_bids (anti-snipe atomic RPC)',
    'match:{fixtureId}:commands -> Postgres Changes INSERT on match_commands para replay determinístico sincronizado',
  ],
  authAndSecurity: [
    'Supabase Auth (Google / Email Magic Link) integrado com RLS em todas as tabelas',
    'Isolamento físico por career_id (PKs e FKs compostas): jogadores e contratações de uma carreira nunca se misturam com outra',
    'Proteção anti-rollback monotônica via RPC save_career_state_monotonic(): abas antigas nunca voltam rodadas',
    'Postgres RPCs (SECURITY DEFINER): save_career_state_monotonic(), complete_transfer_atomic(), update_club_tactics_atomic(), claim_club_atomic(), place_auction_bid_atomic()',
  ],
};
