import { useSyncExternalStore } from 'react';
import { getSupabaseClient, isOnlineMode } from '../services/supabaseClient';

const CLOCK_RESYNC_INTERVAL_MS = 10 * 60_000; // Re-sync offset every 10 minutes while visible

export interface ServerClockSnapshot {
  nowMs: number;
  offsetMs: number;
  synced: boolean;
  lastSyncedAt: number;
}

type Listener = () => void;

class ServerClockStore {
  private offsetMs = 0;
  private synced = false;
  private lastSyncedAt = 0;
  private snapshot: ServerClockSnapshot = {
    nowMs: Date.now(),
    offsetMs: 0,
    synced: false,
    lastSyncedAt: 0,
  };
  private listeners = new Set<Listener>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private resyncTimer: ReturnType<typeof setInterval> | null = null;
  private visibilityHandler: (() => void) | null = null;
  private periodicRunning = false;

  private isHidden(): boolean {
    return (
      typeof document !== 'undefined' && document.visibilityState === 'hidden'
    );
  }

  private emit(): void {
    this.snapshot = {
      nowMs: Date.now() + this.offsetMs,
      offsetMs: this.offsetMs,
      synced: this.synced,
      lastSyncedAt: this.lastSyncedAt,
    };
    this.listeners.forEach((fn) => fn());
  }

  private ensureTickState(): void {
    const shouldRun = this.listeners.size > 0 && !this.isHidden();
    if (shouldRun && !this.tickTimer) {
      this.tickTimer = setInterval(() => {
        if (!this.isHidden() && this.listeners.size > 0) {
          this.emit();
        }
      }, 1000);
    } else if (!shouldRun && this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    this.ensureTickState();
    return () => {
      this.listeners.delete(listener);
      this.ensureTickState();
    };
  };

  getSnapshot = (): ServerClockSnapshot => this.snapshot;

  /**
   * Stable snapshot timestamp accessor for React `useSyncExternalStore`
   * (changes ONLY when `emit()` runs, preventing render/commit tearing).
   */
  getSnapshotNowMs = (): number => this.snapshot.nowMs;

  getNowMs = (): number => Date.now() + this.offsetMs;

  getOffsetMs = (): number => this.offsetMs;

  isSynced = (): boolean => this.synced;

  /**
   * Calibrates client-server offset compensating half the round-trip time.
   */
  applyServerTimestamp(serverNowMs: number, rttMs = 0): void {
    if (!Number.isFinite(serverNowMs) || serverNowMs <= 0) return;
    const localMid = Date.now() - Math.max(0, Math.round(rttMs / 2));
    this.offsetMs = Math.round(serverNowMs - localMid);
    this.synced = true;
    this.lastSyncedAt = Date.now();
    this.emit();
  }

  async syncWithServer(fetcher?: () => Promise<number>): Promise<number> {
    const t0 = Date.now();
    let serverNowMs: number | null = null;

    if (fetcher) {
      serverNowMs = await fetcher();
    } else {
      const sb = getSupabaseClient();
      if (!sb) return this.getNowMs();
      const { data, error } = await sb.rpc('rpc_server_now');
      if (!error && typeof data === 'number') {
        serverNowMs = data;
      }
    }

    if (serverNowMs !== null && Number.isFinite(serverNowMs)) {
      const rtt = Math.max(0, Date.now() - t0);
      this.applyServerTimestamp(serverNowMs, rtt);
    }
    return this.getNowMs();
  }

  startPeriodicSync(fetcher?: () => Promise<number>): void {
    if (this.periodicRunning) return;
    this.periodicRunning = true;

    if (!this.isHidden()) {
      void this.syncWithServer(fetcher);
    }

    if (!this.resyncTimer) {
      this.resyncTimer = setInterval(() => {
        if (!this.isHidden()) {
          void this.syncWithServer(fetcher);
        }
      }, CLOCK_RESYNC_INTERVAL_MS);
    }

    if (typeof document !== 'undefined' && !this.visibilityHandler) {
      this.visibilityHandler = () => {
        this.ensureTickState();
        if (!this.isHidden() && Date.now() - this.lastSyncedAt > CLOCK_RESYNC_INTERVAL_MS) {
          void this.syncWithServer(fetcher);
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }
  }

  stopPeriodicSync(): void {
    this.periodicRunning = false;
    if (this.resyncTimer) {
      clearInterval(this.resyncTimer);
      this.resyncTimer = null;
    }
    if (typeof document !== 'undefined' && this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    this.ensureTickState();
  }

  resetForTests(): void {
    this.stopPeriodicSync();
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this.listeners.clear();
    this.offsetMs = 0;
    this.synced = false;
    this.lastSyncedAt = 0;
    this.emit();
  }
}

export const serverClockStore = new ServerClockStore();

const noopSubscribe = () => () => {};

/**
 * Leaf clock hook backed by `useSyncExternalStore`.
 * Only components calling this hook re-render once per second when visible.
 */
export function useServerClock(): number {
  return useSyncExternalStore(
    serverClockStore.subscribe,
    serverClockStore.getSnapshotNowMs,
    serverClockStore.getSnapshotNowMs
  );
}

/**
 * Returns authoritative server time in online mode without triggering global CareerProvider re-renders,
 * or falls back cleanly to `soloClockNowMs` in solo mode (obeying React Rules of Hooks).
 */
export function useEffectiveClockNow(soloClockNowMs: number): number {
  const online = isOnlineMode();
  const serverNow = useSyncExternalStore(
    online ? serverClockStore.subscribe : noopSubscribe,
    serverClockStore.getSnapshotNowMs,
    serverClockStore.getSnapshotNowMs
  );
  return online ? serverNow : soloClockNowMs;
}
