import type { RealtimeChannel } from '@supabase/supabase-js';
import type { AuthoritativeCheckpointEnvelope } from '../engine/authoritative/checkpoint';
import { decodeAuthoritativeCheckpoint } from '../engine/authoritative/checkpoint';
import { computeCanonicalStateHash } from '../engine/authoritative/stateHash';
import { HIDDEN_DISCONNECT_DELAY_MS } from '../services/realtimeService';
import { getSupabaseClient } from '../services/supabaseClient';
import type { CareerState } from '../types/domain';
import {
  getCachedCheckpoint,
  getSyncMeta,
  gunzipJsonBuffer,
  setCachedCheckpoint,
  setSyncMeta,
} from './indexedDbCache';
import { applyCareerEventsBatch, type CareerEventRecord } from './reducers';
import {
  estimateUtf8Bytes,
  getUsageSnapshot,
  recordRealtimeMessage,
} from './usageMeter';
import { liveRoundMetaStore } from './liveMatchSync';
import { tacticsRevTracker } from './onlineActions';
import { serverClockStore } from './useServerClock';

const BUCKET = 'career-data';
const SYNC_PAGE_LIMIT = 200;
const GAP_FILL_DEBOUNCE_MS = 180;

export interface RpcSyncSinceResponse {
  current_seq: number;
  checkpoint_seq: number;
  checkpoint_path: string | null;
  state_hash: string | null;
  server_now_ms: number;
  events: CareerEventRecord[];
}

export interface OnlinePresenceIdentity {
  userId: string;
  displayName: string;
}

export interface OnlineSyncTransport {
  rpcSyncSince(
    careerId: string,
    lastSeq: number,
    limit?: number
  ): Promise<RpcSyncSinceResponse>;
  downloadCheckpointBytes(path: string): Promise<ArrayBuffer>;
  subscribeChannel(
    careerId: string,
    onEvent: (ev: CareerEventRecord) => void,
    onReconnect?: () => void,
    options?: {
      presenceIdentity?: OnlinePresenceIdentity | null;
      onPresenceChange?: (onlineUserIds: Set<string>) => void;
    }
  ): void;
  unsubscribeChannel(): void;
}

export interface SyncClientStatus {
  connected: boolean;
  careerId: string | null;
  lastSeq: number;
  stateHash: string | null;
  healsCount: number;
  gapFillsCount: number;
  checkpointDownloadsCount: number;
}

export function createSupabaseSyncTransport(): OnlineSyncTransport {
  let activeChannel: RealtimeChannel | null = null;
  let activeCareerId: string | null = null;
  let activeOnEvent: ((ev: CareerEventRecord) => void) | null = null;
  let activeOnReconnect: (() => void) | null = null;
  let activePresenceIdentity: OnlinePresenceIdentity | null = null;
  let activeOnPresenceChange: ((onlineUserIds: Set<string>) => void) | null = null;
  let visibilityListener: (() => void) | null = null;
  let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
  let pausedByVisibility = false;

  const extractOnlinePresenceIds = (channel: RealtimeChannel): Set<string> => {
    const state = channel.presenceState<Record<string, unknown>>();
    const ids = new Set<string>();
    for (const key of Object.keys(state)) {
      if (key) ids.add(key);
    }
    return ids;
  };

  const openPrivateChannel = () => {
    const sb = getSupabaseClient();
    if (!sb || !activeCareerId || !activeOnEvent || activeChannel) return;

    const enablePresence =
      Boolean(activePresenceIdentity?.userId) &&
      !getUsageSnapshot().economyFlags.shouldDisablePresence;

    const topic = `career:${activeCareerId}`;
    const channel = sb.channel(topic, {
      config: {
        private: true,
        broadcast: { self: false },
        ...(enablePresence
          ? { presence: { key: activePresenceIdentity!.userId } }
          : {}),
      },
    });
    const handler = activeOnEvent;
    channel.on('broadcast', { event: 'ev' }, (msg) => {
      const ev = msg?.payload as CareerEventRecord | undefined;
      if (!ev || typeof ev.seq !== 'number' || typeof ev.k !== 'string') {
        return;
      }
      recordRealtimeMessage({
        direction: 'in',
        kind: 'broadcast',
        event: ev.k,
        bytes: estimateUtf8Bytes(JSON.stringify(ev)),
      });
      handler(ev);
    });

    if (enablePresence && activeOnPresenceChange) {
      const notifyPresence = () => {
        activeOnPresenceChange?.(extractOnlinePresenceIds(channel));
      };
      channel.on('presence', { event: 'sync' }, notifyPresence);
      channel.on('presence', { event: 'join' }, ({ key }) => {
        if (key) notifyPresence();
      });
      channel.on('presence', { event: 'leave' }, ({ key }) => {
        if (key) notifyPresence();
      });
    }

    sb.realtime.setAuth().catch(() => {});
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED' && enablePresence && activePresenceIdentity) {
        recordRealtimeMessage({
          direction: 'out',
          kind: 'presence',
          event: 'join',
          bytes: 64,
        });
        void channel.track({
          userId: activePresenceIdentity.userId,
          displayName: activePresenceIdentity.displayName,
        });
      }
    });
    activeChannel = channel;
  };

  const closePrivateChannel = () => {
    const sb = getSupabaseClient();
    if (sb && activeChannel) {
      try {
        void activeChannel.untrack();
      } catch {
        // Channel might not be tracking
      }
      sb.removeChannel(activeChannel);
    }
    activeChannel = null;
  };

  return {
    async rpcSyncSince(careerId, lastSeq, limit = SYNC_PAGE_LIMIT) {
      const sb = getSupabaseClient();
      if (!sb) {
        throw new Error('Cliente Supabase indisponível no modo online.');
      }
      const { data, error } = await sb.rpc('rpc_sync_since', {
        p_career_id: careerId,
        p_last_seq: lastSeq,
        p_limit: limit,
      });
      if (error || !data) {
        throw new Error(error?.message ?? 'Falha ao sincronizar eventos.');
      }
      return data as RpcSyncSinceResponse;
    },

    async downloadCheckpointBytes(path: string) {
      const sb = getSupabaseClient();
      if (!sb) {
        throw new Error('Cliente Supabase indisponível para baixar checkpoint.');
      }
      const { data, error } = await sb.storage.from(BUCKET).download(path);
      if (error || !data) {
        throw new Error(error?.message ?? `Falha ao baixar ${path}`);
      }
      return await data.arrayBuffer();
    },

    subscribeChannel(careerId, onEvent, onReconnect, options) {
      this.unsubscribeChannel();
      activeCareerId = careerId;
      activeOnEvent = onEvent;
      activeOnReconnect = onReconnect ?? null;
      activePresenceIdentity = options?.presenceIdentity ?? null;
      activeOnPresenceChange = options?.onPresenceChange ?? null;
      pausedByVisibility = false;

      if (typeof document !== 'undefined') {
        visibilityListener = () => {
          if (document.visibilityState === 'hidden') {
            if (!hiddenTimer) {
              hiddenTimer = setTimeout(() => {
                hiddenTimer = null;
                pausedByVisibility = true;
                closePrivateChannel();
              }, HIDDEN_DISCONNECT_DELAY_MS);
            }
          } else {
            if (hiddenTimer) {
              clearTimeout(hiddenTimer);
              hiddenTimer = null;
            }
            if (pausedByVisibility) {
              pausedByVisibility = false;
              openPrivateChannel();
              activeOnReconnect?.();
            }
          }
        };
        document.addEventListener('visibilitychange', visibilityListener);
      }

      openPrivateChannel();
    },

    unsubscribeChannel() {
      if (hiddenTimer) {
        clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
      if (typeof document !== 'undefined' && visibilityListener) {
        document.removeEventListener('visibilitychange', visibilityListener);
        visibilityListener = null;
      }
      closePrivateChannel();
      activeCareerId = null;
      activeOnEvent = null;
      activeOnReconnect = null;
      activePresenceIdentity = null;
      activeOnPresenceChange = null;
      pausedByVisibility = false;
    },
  };
}

export interface OnlineSyncClientOptions {
  presenceIdentity?: OnlinePresenceIdentity | null;
  onPresenceChange?: (onlineUserIds: Set<string>) => void;
  onNewsAvailable?: () => void;
}

/**
 * Authoritative Client Sync Engine:
 * - Bootstraps once from compressed Storage checkpoint + caches in IndexedDB
 * - Catches up strictly via monotonic `seq > lastSeq` deltas (200/page)
 * - Buffers out-of-order events, fills gaps, deduplicates replays
 * - Self-heals automatically if local `stateHash` diverges from server `state_hash`
 */
export class OnlineSyncClient {
  private readonly transport: OnlineSyncTransport;
  private readonly options: OnlineSyncClientOptions;
  private careerId: string | null = null;
  private currentState: CareerState | null = null;
  private lastSeq = 0;
  private connected = false;
  private pendingBuffer = new Map<number, CareerEventRecord>();
  private gapTimer: ReturnType<typeof setTimeout> | null = null;
  private catchUpInFlight: Promise<CareerState | null> | null = null;
  private healInFlight: Promise<CareerState | null> | null = null;
  private healsCount = 0;
  private gapFillsCount = 0;
  private checkpointDownloadsCount = 0;
  private stateListeners = new Set<(state: CareerState) => void>();

  constructor(
    transport?: OnlineSyncTransport,
    options?: OnlineSyncClientOptions
  ) {
    this.transport = transport ?? createSupabaseSyncTransport();
    this.options = options ?? {};
  }

  private trackAppliedDomainEvent(
    careerId: string,
    ev: CareerEventRecord
  ): void {
    liveRoundMetaStore.ingestServerEvent(ev);
    if (ev.k === 'tactics_committed') {
      const clubId = String(ev.d?.clubId ?? '');
      const rev = Number(ev.d?.rev ?? 0);
      if (clubId && rev > 0) {
        tacticsRevTracker.setRev(careerId, clubId, rev);
      }
    } else if (ev.k === 'news' || ev.k === 'round_finished') {
      this.options.onNewsAvailable?.();
    }
  }

  onStateUpdate(listener: (state: CareerState) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private emitState(state: CareerState): void {
    this.currentState = state;
    this.stateListeners.forEach((fn) => fn(state));
  }

  getStatus(): SyncClientStatus {
    return {
      connected: this.connected,
      careerId: this.careerId,
      lastSeq: this.lastSeq,
      stateHash: this.currentState
        ? computeCanonicalStateHash(this.currentState)
        : null,
      healsCount: this.healsCount,
      gapFillsCount: this.gapFillsCount,
      checkpointDownloadsCount: this.checkpointDownloadsCount,
    };
  }

  private async downloadAndDecodeCheckpoint(
    careerId: string,
    checkpointPath: string,
    checkpointSeq: number,
    serverStateHash: string | null
  ): Promise<CareerState> {
    this.checkpointDownloadsCount += 1;
    const gzBytes = await this.transport.downloadCheckpointBytes(checkpointPath);
    const env = await gunzipJsonBuffer<AuthoritativeCheckpointEnvelope>(gzBytes);
    const decoded = decodeAuthoritativeCheckpoint(env);
    await setCachedCheckpoint({
      careerId,
      checkpointSeq,
      checkpointPath,
      stateHash: serverStateHash,
      envelope: env,
      updatedAt: Date.now(),
    });
    return decoded;
  }

  private async applyCatchUpPages(
    careerId: string,
    startState: CareerState,
    startSeq: number,
    firstResp?: RpcSyncSinceResponse
  ): Promise<{
    state: CareerState;
    lastSeq: number;
    serverHeadSeq: number;
    serverStateHash: string | null;
    checkpointPath: string | null;
    needsHeal: boolean;
  }> {
    let state = startState;
    let seq = startSeq;
    let resp =
      firstResp ??
      (await this.transport.rpcSyncSince(careerId, seq, SYNC_PAGE_LIMIT));
    serverClockStore.applyServerTimestamp(resp.server_now_ms);
    let needsHeal = false;

    for (let guard = 0; guard < 25; guard++) {
      if (resp.events.length === 0) break;
      const prevSeq = seq;
      const batch = applyCareerEventsBatch(state, resp.events, prevSeq);
      for (const ev of resp.events) {
        if (ev.seq > prevSeq && ev.seq <= batch.lastSeq) {
          this.trackAppliedDomainEvent(careerId, ev);
        }
      }
      state = batch.state;
      seq = batch.lastSeq;
      if (batch.needsCheckpointReload) {
        needsHeal = true;
        break;
      }
      if (seq >= resp.current_seq || resp.events.length < SYNC_PAGE_LIMIT) {
        break;
      }
      resp = await this.transport.rpcSyncSince(careerId, seq, SYNC_PAGE_LIMIT);
      serverClockStore.applyServerTimestamp(resp.server_now_ms);
    }

    if (
      !needsHeal &&
      resp.state_hash &&
      seq === resp.current_seq &&
      computeCanonicalStateHash(state) !== resp.state_hash
    ) {
      needsHeal = true;
    }

    return {
      state,
      lastSeq: seq,
      serverHeadSeq: resp.current_seq,
      serverStateHash: resp.state_hash,
      checkpointPath: resp.checkpoint_path,
      needsHeal,
    };
  }

  async bootstrap(
    careerId: string,
    seedFallbackState?: CareerState | null
  ): Promise<CareerState | null> {
    this.careerId = careerId;
    this.pendingBuffer.clear();

    const [cachedCp, syncMeta] = await Promise.all([
      getCachedCheckpoint(careerId),
      getSyncMeta(careerId),
    ]);

    let baseState: CareerState | null = cachedCp
      ? decodeAuthoritativeCheckpoint(cachedCp.envelope)
      : seedFallbackState ?? null;
    let baseSeq = syncMeta?.lastSeq ?? cachedCp?.checkpointSeq ?? 0;

    // Fetch only events after local cursor (or checkpoint delta check)
    const firstResp = await this.transport.rpcSyncSince(
      careerId,
      baseSeq,
      SYNC_PAGE_LIMIT
    );
    serverClockStore.applyServerTimestamp(firstResp.server_now_ms);

    const missingLocalState = !baseState;
    const tooFarBehindCheckpoint =
      Boolean(firstResp.checkpoint_path) &&
      firstResp.checkpoint_seq > baseSeq &&
      (missingLocalState || firstResp.current_seq - baseSeq > SYNC_PAGE_LIMIT);

    if (firstResp.checkpoint_path && (missingLocalState || tooFarBehindCheckpoint)) {
      baseState = await this.downloadAndDecodeCheckpoint(
        careerId,
        firstResp.checkpoint_path,
        firstResp.checkpoint_seq,
        firstResp.state_hash
      );
      baseSeq = firstResp.checkpoint_seq;
    }

    if (!baseState) {
      return null;
    }

    const caught = await this.applyCatchUpPages(
      careerId,
      baseState,
      baseSeq,
      baseSeq === (syncMeta?.lastSeq ?? cachedCp?.checkpointSeq ?? 0)
        ? firstResp
        : undefined
    );

    if (caught.needsHeal && caught.checkpointPath) {
      return this.selfHealFromCheckpoint(caught.checkpointPath);
    }

    this.lastSeq = caught.lastSeq;
    await setSyncMeta({
      careerId,
      lastSeq: this.lastSeq,
      stateHash: computeCanonicalStateHash(caught.state),
      updatedAt: Date.now(),
    });
    this.emitState(caught.state);
    this.connectChannel(careerId);
    return caught.state;
  }

  connectChannel(careerId: string): void {
    this.careerId = careerId;
    this.connected = true;
    this.transport.subscribeChannel(
      careerId,
      (ev) => {
        void this.handleIncomingEvent(ev);
      },
      () => {
        void this.catchUp();
      },
      {
        presenceIdentity: this.options.presenceIdentity ?? null,
        onPresenceChange: this.options.onPresenceChange,
      }
    );
  }

  disconnect(): void {
    this.connected = false;
    if (this.gapTimer) {
      clearTimeout(this.gapTimer);
      this.gapTimer = null;
    }
    this.transport.unsubscribeChannel();
    this.pendingBuffer.clear();
  }

  async handleIncomingEvent(ev: CareerEventRecord): Promise<void> {
    if (!this.currentState || !this.careerId) return;
    if (ev.seq <= this.lastSeq) return; // Deduplicate already-applied seq

    if (ev.seq > this.lastSeq + 1) {
      this.pendingBuffer.set(ev.seq, ev);
      this.scheduleGapFill();
      return;
    }

    // Exact next sequential event: apply immediately & drain buffered tail
    this.pendingBuffer.set(ev.seq, ev);
    const ordered: CareerEventRecord[] = [];
    let probe = this.lastSeq + 1;
    while (this.pendingBuffer.has(probe)) {
      ordered.push(this.pendingBuffer.get(probe)!);
      this.pendingBuffer.delete(probe);
      probe += 1;
    }

    const batch = applyCareerEventsBatch(
      this.currentState,
      ordered,
      this.lastSeq
    );
    for (const appliedEv of ordered) {
      if (appliedEv.seq > this.lastSeq && appliedEv.seq <= batch.lastSeq) {
        this.trackAppliedDomainEvent(this.careerId, appliedEv);
      }
    }
    this.lastSeq = batch.lastSeq;
    this.emitState(batch.state);
    await setSyncMeta({
      careerId: this.careerId,
      lastSeq: this.lastSeq,
      stateHash: computeCanonicalStateHash(batch.state),
      updatedAt: Date.now(),
    });

    if (batch.needsCheckpointReload) {
      await this.selfHealFromCheckpoint(batch.checkpointPath ?? undefined);
    } else if (this.pendingBuffer.size > 0) {
      this.scheduleGapFill();
    }
  }

  private scheduleGapFill(): void {
    if (this.gapTimer) return;
    this.gapTimer = setTimeout(() => {
      this.gapTimer = null;
      void this.catchUp();
    }, GAP_FILL_DEBOUNCE_MS);
  }

  async catchUp(): Promise<CareerState | null> {
    if (!this.careerId || !this.currentState) return this.currentState;
    if (this.catchUpInFlight) return this.catchUpInFlight;

    const careerId = this.careerId;
    this.catchUpInFlight = (async () => {
      this.gapFillsCount += 1;
      const caught = await this.applyCatchUpPages(
        careerId,
        this.currentState!,
        this.lastSeq
      );
      let nextState = caught.state;
      let nextSeq = caught.lastSeq;

      // Drain any pending buffered events that are now contiguous
      if (this.pendingBuffer.size > 0) {
        const pendingSorted = Array.from(this.pendingBuffer.values()).sort(
          (a, b) => a.seq - b.seq
        );
        const batch = applyCareerEventsBatch(
          nextState,
          pendingSorted,
          nextSeq
        );
        for (const ev of pendingSorted) {
          if (ev.seq > nextSeq && ev.seq <= batch.lastSeq) {
            this.trackAppliedDomainEvent(careerId, ev);
          }
        }
        nextState = batch.state;
        nextSeq = batch.lastSeq;
        this.pendingBuffer.clear();
        for (const rem of batch.bufferedFutureEvents) {
          this.pendingBuffer.set(rem.seq, rem);
        }
        if (batch.needsCheckpointReload) {
          return this.selfHealFromCheckpoint(
            batch.checkpointPath ?? caught.checkpointPath ?? undefined
          );
        }
      }

      if (caught.needsHeal && caught.checkpointPath) {
        return this.selfHealFromCheckpoint(caught.checkpointPath);
      }

      this.lastSeq = nextSeq;
      await setSyncMeta({
        careerId,
        lastSeq: this.lastSeq,
        stateHash: computeCanonicalStateHash(nextState),
        updatedAt: Date.now(),
      });
      this.emitState(nextState);
      return nextState;
    })();

    try {
      return await this.catchUpInFlight;
    } finally {
      this.catchUpInFlight = null;
    }
  }

  async selfHealFromCheckpoint(
    explicitCheckpointPath?: string
  ): Promise<CareerState | null> {
    if (!this.careerId) return null;
    if (this.healInFlight) return this.healInFlight;

    const careerId = this.careerId;
    this.healInFlight = (async () => {
      this.healsCount += 1;
      const head = await this.transport.rpcSyncSince(careerId, 0, 1);
      serverClockStore.applyServerTimestamp(head.server_now_ms);
      const path = explicitCheckpointPath ?? head.checkpoint_path;
      if (!path) return this.currentState;

      const cpState = await this.downloadAndDecodeCheckpoint(
        careerId,
        path,
        head.checkpoint_seq,
        head.state_hash
      );
      const caught = await this.applyCatchUpPages(
        careerId,
        cpState,
        head.checkpoint_seq
      );
      this.pendingBuffer.clear();
      this.lastSeq = caught.lastSeq;
      await setSyncMeta({
        careerId,
        lastSeq: this.lastSeq,
        stateHash: computeCanonicalStateHash(caught.state),
        updatedAt: Date.now(),
      });
      this.emitState(caught.state);
      return caught.state;
    })();

    try {
      return await this.healInFlight;
    } finally {
      this.healInFlight = null;
    }
  }
}
