import type { RealtimeChannel } from '@supabase/supabase-js';
import type { ClubTactics, NewsItem, TransferAuction } from '../types/domain';
import { getSupabaseClient, isOnlineMode } from './supabaseClient';
import { estimateUtf8Bytes, recordRealtimeMessage } from '../online/usageMeter';

export const HIDDEN_DISCONNECT_DELAY_MS = 60_000;

export type RealtimeEventType =
  | 'chat_message'
  | 'club_claimed'
  | 'auction_bid'
  | 'clock_sync'
  | 'match_command'
  | 'presence_ping'
  | 'tactics_updated';

export interface TacticsUpdatedPayload {
  clubId: string;
  tatica: ClubTactics;
  updatedAt: number;
}

export interface AuctionSyncPayload {
  auctions: TransferAuction[];
  news?: NewsItem[];
  updatedAt: number;
}

export interface RealtimeEnvelope<T = unknown> {
  channel: string;
  type: RealtimeEventType;
  senderId: string;
  serverTimestamp: number;
  payload: T;
}

export type RealtimeListener = (envelope: RealtimeEnvelope) => void;

/**
 * Abstract Realtime & Authoritative Clock Layer.
 * - Uses Supabase Realtime (Postgres Changes on `clubs` + Broadcast) when Supabase env vars are configured.
 * - Uses WebSocket (/ws on Express server) + BroadcastChannel mirror otherwise so 100% live multiplayer
 *   sync works immediately across tabs, windows, and separate browser sessions.
 */
export interface IRealtimeService {
  readonly transportName: string;
  connect(channel: string, userId: string): void;
  disconnect(): void;
  publish<T>(type: RealtimeEventType, payload: T): void;
  subscribe(listener: RealtimeListener): () => void;
  onResumeFromBackground?(listener: () => void): () => void;
  getServerClockOffsetMs(): number;
  getAuthoritativeNowMs(): number;
}

export class WebSocketBroadcastRealtimeService implements IRealtimeService {
  readonly transportName = 'WebSocket (/ws) + BroadcastChannel (pronto para Supabase Realtime)';
  private bc: BroadcastChannel | null = null;
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private channelName = 'br26_default';
  private userId = 'local';
  private connected = false;
  private listeners = new Set<RealtimeListener>();
  private serverOffsetMs = 0;

  connect(channel: string, userId: string): void {
    this.disconnect();
    this.channelName = channel;
    this.userId = userId;
    this.connected = true;

    // 1. Cross-tab BroadcastChannel for instant local mirror
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.bc = new BroadcastChannel(`br26_rt_${channel}`);
        this.bc.onmessage = (ev) => {
          const data = ev.data as RealtimeEnvelope;
          if (!data || data.senderId === this.userId) return;
          this.dispatch(data);
        };
      } catch {
        this.bc = null;
      }
    }

    // 2. Authoritative WebSocket (/ws) for cross-browser / cross-device multiplayer
    this.openWebSocket();
  }

  private openWebSocket(): void {
    if (typeof window === 'undefined' || !this.connected) return;
    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws?careerId=${encodeURIComponent(this.channelName)}&userId=${encodeURIComponent(this.userId)}`;
      const sock = new WebSocket(wsUrl);
      this.ws = sock;

      sock.onmessage = (ev) => {
        try {
          const raw = String(ev.data);
          const data = JSON.parse(raw) as RealtimeEnvelope;
          if (!data) return;
          recordRealtimeMessage({
            direction: 'in',
            kind: 'broadcast',
            event: data.type,
            bytes: estimateUtf8Bytes(raw),
          });
          if (data.type === 'clock_sync' && typeof data.serverTimestamp === 'number') {
            this.serverOffsetMs = data.serverTimestamp - Date.now();
          }
          if (data.senderId === this.userId) return;
          this.dispatch(data);
        } catch {
          // ignore malformed messages
        }
      };

      sock.onclose = () => {
        if (this.ws === sock) this.ws = null;
        if (this.connected && typeof window !== 'undefined') {
          this.reconnectTimer = window.setTimeout(() => {
            if (this.connected) this.openWebSocket();
          }, 3000);
        }
      };

      sock.onerror = () => {
        // Silent reconnect handled on close; BroadcastChannel stays active
      };
    } catch {
      this.ws = null;
    }
  }

  private dispatch(envelope: RealtimeEnvelope): void {
    this.listeners.forEach((fn) => fn(envelope));
  }

  disconnect(): void {
    this.connected = false;
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
  }

  publish<T>(type: RealtimeEventType, payload: T): void {
    const envelope: RealtimeEnvelope<T> = {
      channel: this.channelName,
      type,
      senderId: this.userId,
      serverTimestamp: this.getAuthoritativeNowMs(),
      payload,
    };
    try {
      this.bc?.postMessage(envelope);
    } catch {
      // ignore
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        const serialized = JSON.stringify(envelope);
        recordRealtimeMessage({
          direction: 'out',
          kind: 'broadcast',
          event: type,
          bytes: estimateUtf8Bytes(serialized),
        });
        this.ws.send(serialized);
      } catch {
        // ignore
      }
    }
  }

  subscribe(listener: RealtimeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onResumeFromBackground(_listener: () => void): () => void {
    return () => {};
  }

  getServerClockOffsetMs(): number {
    return this.serverOffsetMs;
  }

  getAuthoritativeNowMs(): number {
    return Date.now() + this.serverOffsetMs;
  }
}

/**
 * Production Supabase Realtime Service (Postgres Changes on `clubs` + Broadcast).
 * Automatically used when VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY are set.
 */
export class SupabaseRealtimeService implements IRealtimeService {
  readonly transportName = 'Supabase Realtime (Postgres Changes + Broadcast)';
  private sbChannel: RealtimeChannel | null = null;
  private localFallback = new WebSocketBroadcastRealtimeService();
  private channelName = 'br26_default';
  private userId = 'local';
  private listeners = new Set<RealtimeListener>();
  private resumeListeners = new Set<() => void>();
  private activeConnection = false;
  private pausedByVisibility = false;
  private hiddenTimer: ReturnType<typeof setTimeout> | null = null;
  private visibilityListener: (() => void) | null = null;

  connect(channel: string, userId: string): void {
    this.disconnect();
    this.channelName = channel;
    this.userId = userId;
    this.activeConnection = true;
    this.pausedByVisibility = false;

    const sb = getSupabaseClient();
    if (!sb) {
      if (!isOnlineMode()) {
        this.localFallback.connect(channel, userId);
      }
      return;
    }

    if (typeof document !== 'undefined') {
      this.visibilityListener = () => {
        const nextState = document.visibilityState === 'hidden' ? 'hidden' : 'visible';
        this.handleVisibilityState(nextState);
      };
      document.addEventListener('visibilitychange', this.visibilityListener);
      if (document.visibilityState === 'hidden') {
        this.handleVisibilityState('hidden');
      }
    }

    this.openChannel();
  }

  private openChannel(): void {
    if (!this.activeConnection || this.sbChannel) return;
    const sb = getSupabaseClient();
    if (!sb) return;

    const channel = this.channelName;
    const rtChannel = sb
      .channel(`career:${channel}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'career_event' }, ({ payload }) => {
        const env = payload as RealtimeEnvelope;
        recordRealtimeMessage({
          direction: 'in',
          kind: 'broadcast',
          event: env?.type ?? 'career_event',
          bytes: estimateUtf8Bytes(payload),
        });
        if (!env || env.senderId === this.userId) return;
        this.listeners.forEach((fn) => fn(env));
      })
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'clubs',
          filter: `career_id=eq.${channel}`,
        },
        (change) => {
          const row = change.new as Record<string, unknown> | undefined;
          recordRealtimeMessage({
            direction: 'in',
            kind: 'postgres_changes',
            event: 'clubs:UPDATE',
            bytes: estimateUtf8Bytes(change),
          });
          if (!row?.id || !row?.tactics_json) return;
          if (row.owner_user_id && String(row.owner_user_id) === this.userId) return;
          const updatedAt = row.tactics_updated_at ? Date.parse(String(row.tactics_updated_at)) : Date.now();
          const envelope: RealtimeEnvelope<TacticsUpdatedPayload> = {
            channel,
            type: 'tactics_updated',
            senderId: String(row.owner_user_id ?? 'supabase'),
            serverTimestamp: updatedAt,
            payload: {
              clubId: String(row.id),
              tatica: row.tactics_json as ClubTactics,
              updatedAt,
            },
          };
          this.listeners.forEach((fn) => fn(envelope));
        }
      )
      .subscribe();

    this.sbChannel = rtChannel;
  }

  private clearHiddenTimer(): void {
    if (this.hiddenTimer !== null) {
      clearTimeout(this.hiddenTimer);
      this.hiddenTimer = null;
    }
  }

  handleVisibilityState(
    visibility: 'visible' | 'hidden',
    delayMs = HIDDEN_DISCONNECT_DELAY_MS
  ): void {
    if (!this.activeConnection) return;
    if (visibility === 'hidden') {
      if (this.pausedByVisibility || this.hiddenTimer !== null) return;
      this.hiddenTimer = setTimeout(() => {
        this.hiddenTimer = null;
        if (!this.activeConnection) return;
        this.pausedByVisibility = true;
        if (this.sbChannel) {
          const sb = getSupabaseClient();
          sb?.removeChannel(this.sbChannel).catch(() => {});
          this.sbChannel = null;
        }
      }, delayMs);
      return;
    }

    this.clearHiddenTimer();
    if (this.pausedByVisibility) {
      this.pausedByVisibility = false;
      this.openChannel();
      this.resumeListeners.forEach((fn) => {
        try {
          fn();
        } catch {
          // ignore subscriber errors
        }
      });
    }
  }

  isPausedByVisibility(): boolean {
    return this.pausedByVisibility;
  }

  hasActiveChannel(): boolean {
    return this.sbChannel !== null;
  }

  disconnect(): void {
    this.activeConnection = false;
    this.pausedByVisibility = false;
    this.clearHiddenTimer();
    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
    if (this.sbChannel) {
      const sb = getSupabaseClient();
      sb?.removeChannel(this.sbChannel).catch(() => {});
      this.sbChannel = null;
    }
    this.localFallback.disconnect();
  }

  publish<T>(type: RealtimeEventType, payload: T): void {
    if (this.pausedByVisibility) return;
    const envelope: RealtimeEnvelope<T> = {
      channel: this.channelName,
      type,
      senderId: this.userId,
      serverTimestamp: this.getAuthoritativeNowMs(),
      payload,
    };
    if (this.sbChannel) {
      recordRealtimeMessage({
        direction: 'out',
        kind: 'broadcast',
        event: type,
        bytes: estimateUtf8Bytes(envelope),
      });
      this.sbChannel.send({
        type: 'broadcast',
        event: 'career_event',
        payload: envelope,
      }).catch(() => {});
    } else if (!isOnlineMode()) {
      this.localFallback.publish(type, payload);
    }
  }

  subscribe(listener: RealtimeListener): () => void {
    this.listeners.add(listener);
    const unsubFallback = this.localFallback.subscribe(listener);
    return () => {
      this.listeners.delete(listener);
      unsubFallback();
    };
  }

  onResumeFromBackground(listener: () => void): () => void {
    this.resumeListeners.add(listener);
    return () => {
      this.resumeListeners.delete(listener);
    };
  }

  getServerClockOffsetMs(): number {
    return this.localFallback.getServerClockOffsetMs();
  }

  getAuthoritativeNowMs(): number {
    return Date.now() + this.getServerClockOffsetMs();
  }
}

export function createRealtimeService(): IRealtimeService {
  return isOnlineMode()
    ? new SupabaseRealtimeService()
    : new WebSocketBroadcastRealtimeService();
}

export const realtimeService: IRealtimeService = createRealtimeService();
