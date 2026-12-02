/**
 * Usage & Cost Meter for Supabase Free Tier budget enforcement.
 * Pure, pass-through instrumentation compatible with Browser and Node.
 */

export type HttpUsageCategory = 'rpc' | 'rest' | 'storage' | 'edge' | 'auth' | 'local_api';
export type RealtimeUsageCategory =
  | 'broadcast_out'
  | 'broadcast_in'
  | 'postgres_changes_in'
  | 'presence';
export type UsageSemaphore = 'green' | 'yellow' | 'red';

export const FREE_LIMITS = {
  egressBytes: 5 * 1024 ** 3, // 5 GB/month
  realtimeMessages: 2_000_000, // 2M messages/month
  edgeInvocations: 500_000, // 500k invocations/month
  dbBytes: 500 * 1024 ** 2, // 500 MB
  storageBytes: 1 * 1024 ** 3, // 1 GB
} as const;

export const PROJECT_TARGETS = {
  egressBytes: 1 * 1024 ** 3, // <= 1 GB/month
  realtimeMessages: 300_000, // <= 300k/month
  edgeInvocations: 50_000, // <= 50k/month
  dbBytes: 100 * 1024 ** 2, // <= 100 MB
} as const;

export const DEFAULT_PROJECTION_SCENARIO = {
  referencePlayers: 4,
  hoursPerPlayerPerDay: 3,
  daysPerMonth: 30,
} as const;

export interface HttpCallInput {
  category: HttpUsageCategory;
  endpoint: string;
  bytesUp: number;
  bytesDown: number;
  status: number;
  durationMs: number;
  nowMs?: number;
}

export interface RealtimeMessageInput {
  direction: 'out' | 'in';
  kind: 'broadcast' | 'postgres_changes' | 'presence';
  event: string;
  bytes: number;
  estimatedRecipients?: number;
  /** True when the message is already counted per-client or room-wide; defaults to per-client billing rules. */
  alreadyBilled?: boolean;
  nowMs?: number;
}

export interface EndpointUsageBreakdown {
  key: string;
  kind: 'http' | 'realtime';
  category: HttpUsageCategory | RealtimeUsageCategory;
  count: number;
  billedMessages: number;
  bytesUp: number;
  bytesDown: number;
  totalBytes: number;
  lastSeenAtMs: number;
}

export interface ProjectionScenarioOptions {
  referencePlayers?: number;
  hoursPerPlayerPerDay?: number;
  daysPerMonth?: number;
  nowMs?: number;
  /** Optional explicit elapsed window in ms (useful in deterministic tests/simulations). */
  elapsedMsOverride?: number;
}

export interface UsageSnapshot {
  startedAtMs: number;
  lastUpdatedAtMs: number;
  elapsedMs: number;
  elapsedMinutes: number;
  httpRequests: number;
  edgeInvocations: number;
  bytesUp: number;
  bytesDown: number;
  totalHttpBytes: number;
  realtimeBytesOut: number;
  realtimeBytesIn: number;
  realtimeRawEvents: number;
  realtimeBilledMessages: number;
  bytesUpPerMin: number;
  bytesDownPerMin: number;
  totalEgressPerMin: number;
  realtimeMsgsPerMin: number;
  edgeCallsPerMin: number;
  scenario: {
    referencePlayers: number;
    hoursPerPlayerPerDay: number;
    daysPerMonth: number;
    totalPlayerMinutesPerMonth: number;
  };
  projectedMonthly: {
    egressBytes: number;
    realtimeMessages: number;
    edgeInvocations: number;
  };
  targetPct: {
    egress: number;
    realtimeMessages: number;
    edgeInvocations: number;
    maxPct: number;
  };
  freePct: {
    egress: number;
    realtimeMessages: number;
    edgeInvocations: number;
  };
  semaphore: UsageSemaphore;
  economyMode: boolean;
  economyModeOverride: boolean | null;
  economyFlags: {
    shouldDisablePresence: boolean;
    tacticsDebounceMs: number;
    skipUnwatchedMatchEvents: boolean;
  };
  topConsumers: EndpointUsageBreakdown[];
}

interface InternalUsageState {
  startedAtMs: number;
  lastUpdatedAtMs: number;
  httpRequests: number;
  edgeInvocations: number;
  bytesUp: number;
  bytesDown: number;
  realtimeBytesOut: number;
  realtimeBytesIn: number;
  realtimeRawEvents: number;
  realtimeBilledMessages: number;
  economyModeOverride: boolean | null;
  breakdown: Map<string, EndpointUsageBreakdown>;
}

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function estimateUtf8Bytes(input: unknown): number {
  try {
    const str = typeof input === 'string' ? input : JSON.stringify(input) ?? '';
    if (textEncoder) {
      return textEncoder.encode(str).byteLength;
    }
    return str.length;
  } catch {
    return 0;
  }
}

function createEmptyState(nowMs = Date.now()): InternalUsageState {
  return {
    startedAtMs: nowMs,
    lastUpdatedAtMs: nowMs,
    httpRequests: 0,
    edgeInvocations: 0,
    bytesUp: 0,
    bytesDown: 0,
    realtimeBytesOut: 0,
    realtimeBytesIn: 0,
    realtimeRawEvents: 0,
    realtimeBilledMessages: 0,
    economyModeOverride: null,
    breakdown: new Map<string, EndpointUsageBreakdown>(),
  };
}

let state: InternalUsageState = createEmptyState();
const listeners = new Set<() => void>();
let cachedDefaultSnapshot: UsageSnapshot | null = null;

function notifyListeners(): void {
  cachedDefaultSnapshot = null;
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Never break caller because of subscriber error
    }
  }
}

export function subscribeUsageMeter(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetUsageMeter(nowMs = Date.now()): void {
  state = createEmptyState(nowMs);
  notifyListeners();
}

export function setEconomyModeOverride(override: boolean | null): void {
  state.economyModeOverride = override;
  notifyListeners();
}

export function refreshUsageSnapshot(): void {
  notifyListeners();
}

function upsertBreakdown(
  key: string,
  kind: 'http' | 'realtime',
  category: HttpUsageCategory | RealtimeUsageCategory,
  bytesUp: number,
  bytesDown: number,
  billedMessages: number,
  nowMs: number
): void {
  const existing = state.breakdown.get(key);
  if (existing) {
    existing.count += 1;
    existing.billedMessages += billedMessages;
    existing.bytesUp += bytesUp;
    existing.bytesDown += bytesDown;
    existing.totalBytes += bytesUp + bytesDown;
    existing.lastSeenAtMs = nowMs;
    return;
  }
  state.breakdown.set(key, {
    key,
    kind,
    category,
    count: 1,
    billedMessages,
    bytesUp,
    bytesDown,
    totalBytes: bytesUp + bytesDown,
    lastSeenAtMs: nowMs,
  });
}

export function recordHttpCall(input: HttpCallInput): void {
  try {
    const nowMs = input.nowMs ?? Date.now();
    const bytesUp = Math.max(0, Math.round(input.bytesUp || 0));
    const bytesDown = Math.max(0, Math.round(input.bytesDown || 0));

    state.lastUpdatedAtMs = Math.max(state.lastUpdatedAtMs, nowMs);
    state.httpRequests += 1;
    if (input.category === 'edge') {
      state.edgeInvocations += 1;
    }
    state.bytesUp += bytesUp;
    state.bytesDown += bytesDown;

    const key = `${input.category}:${input.endpoint}`;
    upsertBreakdown(key, 'http', input.category, bytesUp, bytesDown, 0, nowMs);
    notifyListeners();
  } catch {
    // Pass-through safety
  }
}

/**
 * Records a Realtime message applying Supabase billing semantics:
 * - Broadcast: 1 sent + 1 per subscribed recipient (`estimatedRecipients`, defaults to 3 in a 4-player room).
 *   When measuring from a single client perspective (`direction === 'out'`), we bill `1 + estimatedRecipients`.
 *   Incoming broadcasts (`direction === 'in'`) count 1 received unless `alreadyBilled` is true.
 * - Postgres Changes: 1 message per subscribed client receiving the event.
 * - Presence: 1 sent + 1 per recipient on publish, or 1 on receive.
 */
export function recordRealtimeMessage(input: RealtimeMessageInput): void {
  try {
    const nowMs = input.nowMs ?? Date.now();
    const bytes = Math.max(0, Math.round(input.bytes || 0));
    const defaultRecipients = Math.max(0, DEFAULT_PROJECTION_SCENARIO.referencePlayers - 1);
    const recipients = Math.max(0, input.estimatedRecipients ?? defaultRecipients);

    let category: RealtimeUsageCategory;
    let billed = 0;

    if (input.kind === 'postgres_changes') {
      category = 'postgres_changes_in';
      billed = input.alreadyBilled ? 0 : 1;
    } else if (input.kind === 'presence') {
      category = 'presence';
      billed = input.alreadyBilled ? 0 : input.direction === 'out' ? 1 + recipients : 1;
    } else if (input.direction === 'out') {
      category = 'broadcast_out';
      billed = input.alreadyBilled ? 0 : 1 + recipients;
    } else {
      category = 'broadcast_in';
      billed = input.alreadyBilled ? 0 : 1;
    }

    state.lastUpdatedAtMs = Math.max(state.lastUpdatedAtMs, nowMs);
    state.realtimeRawEvents += 1;
    state.realtimeBilledMessages += billed;
    if (input.direction === 'out') {
      state.realtimeBytesOut += bytes;
    } else {
      state.realtimeBytesIn += bytes;
    }

    const key = `rt:${category}:${input.event}`;
    upsertBreakdown(
      key,
      'realtime',
      category,
      input.direction === 'out' ? bytes : 0,
      input.direction === 'in' ? bytes : 0,
      billed,
      nowMs
    );
    notifyListeners();
  } catch {
    // Pass-through safety
  }
}

export function classifySupabaseRequest(urlStr: string, method = 'GET'): {
  category: HttpUsageCategory;
  endpoint: string;
} {
  try {
    const parsed = new URL(urlStr, 'http://localhost');
    const path = parsed.pathname;
    const upperMethod = method.toUpperCase();

    if (path.includes('/rest/v1/rpc/')) {
      const fnName = path.split('/rest/v1/rpc/')[1]?.split('/')[0] || 'unknown_rpc';
      return { category: 'rpc', endpoint: fnName };
    }
    if (path.includes('/rest/v1/')) {
      const table = path.split('/rest/v1/')[1]?.split('/')[0] || 'unknown_table';
      return { category: 'rest', endpoint: `${upperMethod} ${table}` };
    }
    if (path.includes('/storage/v1/')) {
      const parts = path.split('/storage/v1/')[1]?.split('/').filter(Boolean) ?? [];
      const bucket =
        parts[0] === 'object' &&
        (parts[1] === 'authenticated' ||
          parts[1] === 'public' ||
          parts[1] === 'sign' ||
          parts[1] === 'list')
          ? parts[2] || 'object'
          : parts[1] || parts[0] || 'object';
      return { category: 'storage', endpoint: `${upperMethod} ${bucket}` };
    }
    if (path.includes('/functions/v1/')) {
      const fnName = path.split('/functions/v1/')[1]?.split('/')[0] || 'unknown_fn';
      return { category: 'edge', endpoint: fnName };
    }
    if (path.includes('/auth/v1/')) {
      const action = path.split('/auth/v1/')[1]?.split('/')[0] || 'auth';
      return { category: 'auth', endpoint: `${upperMethod} ${action}` };
    }
    if (path.startsWith('/api/')) {
      return { category: 'local_api', endpoint: `${upperMethod} ${path}` };
    }
    return { category: 'rest', endpoint: `${upperMethod} ${path}` };
  } catch {
    return { category: 'rest', endpoint: `${method.toUpperCase()} unknown` };
  }
}

function measureRequestBodyBytes(init?: RequestInit, input?: RequestInfo | URL): number {
  try {
    const body = init?.body;
    if (typeof body === 'string') {
      return estimateUtf8Bytes(body);
    }
    if (body instanceof Uint8Array) {
      return body.byteLength;
    }
    if (body instanceof ArrayBuffer) {
      return body.byteLength;
    }
    if (typeof Blob !== 'undefined' && body instanceof Blob) {
      return body.size;
    }
    if (typeof Request !== 'undefined' && input instanceof Request) {
      const cl = Number(input.headers.get('content-length') ?? 0);
      if (Number.isFinite(cl) && cl > 0) return cl;
    }
    return 0;
  } catch {
    return 0;
  }
}

async function measureResponseBytes(response: Response): Promise<number> {
  try {
    const contentLength = response.headers?.get?.('content-length');
    if (contentLength) {
      const parsed = Number(contentLength);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    if (typeof response.clone === 'function') {
      const cloned = response.clone();
      const buf = await cloned.arrayBuffer();
      return buf.byteLength;
    }
    return 0;
  } catch {
    return 0;
  }
}

export function createMeteredFetch(baseFetch?: typeof fetch): typeof fetch {
  const resolvedFetch: typeof fetch =
    baseFetch ??
    ((...args: Parameters<typeof fetch>) => {
      if (typeof globalThis.fetch !== 'function') {
        throw new Error('Global fetch is not available');
      }
      return globalThis.fetch(...args);
    });

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const method =
      init?.method ??
      (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET');
    const bytesUp = measureRequestBodyBytes(init, input);
    const { category, endpoint } = classifySupabaseRequest(urlStr, method);
    const started = Date.now();

    const response = await resolvedFetch(input, init);
    const durationMs = Math.max(0, Date.now() - started);

    void measureResponseBytes(response).then((bytesDown) => {
      recordHttpCall({
        category,
        endpoint,
        bytesUp,
        bytesDown,
        status: response.status,
        durationMs,
      });
    });

    return response;
  };
}

export function computeUsageSnapshot(options?: ProjectionScenarioOptions): UsageSnapshot {
  const referencePlayers = Math.max(
    1,
    options?.referencePlayers ?? DEFAULT_PROJECTION_SCENARIO.referencePlayers
  );
  const hoursPerPlayerPerDay = Math.max(
    0.1,
    options?.hoursPerPlayerPerDay ?? DEFAULT_PROJECTION_SCENARIO.hoursPerPlayerPerDay
  );
  const daysPerMonth = Math.max(1, options?.daysPerMonth ?? DEFAULT_PROJECTION_SCENARIO.daysPerMonth);

  const nowMs = options?.nowMs ?? Math.max(state.lastUpdatedAtMs, state.startedAtMs);
  const rawElapsedMs =
    options?.elapsedMsOverride !== undefined
      ? options.elapsedMsOverride
      : Math.max(1000, nowMs - state.startedAtMs);
  const elapsedMs = Math.max(1000, rawElapsedMs);
  const elapsedMinutes = elapsedMs / 60_000;

  // Egress = server -> client (HTTP response downloads + incoming Realtime payload)
  // Note: Supabase counts DB/Storage/Functions egress (server -> client). We also track upload separately.
  const totalEgressBytes = state.bytesDown + state.realtimeBytesIn;
  const bytesUpPerMin = state.bytesUp / elapsedMinutes;
  const bytesDownPerMin = state.bytesDown / elapsedMinutes;
  const totalEgressPerMin = totalEgressBytes / elapsedMinutes;
  const realtimeMsgsPerMin = state.realtimeBilledMessages / elapsedMinutes;
  const edgeCallsPerMin = state.edgeInvocations / elapsedMinutes;

  const totalPlayerMinutesPerMonth = referencePlayers * hoursPerPlayerPerDay * 60 * daysPerMonth;

  const projectedEgressBytes = totalEgressPerMin * totalPlayerMinutesPerMonth;
  const projectedRealtimeMessages = realtimeMsgsPerMin * totalPlayerMinutesPerMonth;
  const projectedEdgeInvocations = edgeCallsPerMin * totalPlayerMinutesPerMonth;

  const egressTargetPct = (projectedEgressBytes / PROJECT_TARGETS.egressBytes) * 100;
  const realtimeTargetPct = (projectedRealtimeMessages / PROJECT_TARGETS.realtimeMessages) * 100;
  const edgeTargetPct = (projectedEdgeInvocations / PROJECT_TARGETS.edgeInvocations) * 100;
  const maxPct = Math.max(egressTargetPct, realtimeTargetPct, edgeTargetPct);

  const semaphore: UsageSemaphore =
    maxPct > 60 ? 'red' : maxPct >= 30 ? 'yellow' : 'green';

  const economyMode =
    state.economyModeOverride !== null ? state.economyModeOverride : semaphore === 'red';

  const topConsumers = Array.from(state.breakdown.values())
    .sort((a, b) => b.totalBytes - a.totalBytes || b.billedMessages - a.billedMessages)
    .slice(0, 12);

  return {
    startedAtMs: state.startedAtMs,
    lastUpdatedAtMs: state.lastUpdatedAtMs,
    elapsedMs,
    elapsedMinutes,
    httpRequests: state.httpRequests,
    edgeInvocations: state.edgeInvocations,
    bytesUp: state.bytesUp,
    bytesDown: state.bytesDown,
    totalHttpBytes: state.bytesUp + state.bytesDown,
    realtimeBytesOut: state.realtimeBytesOut,
    realtimeBytesIn: state.realtimeBytesIn,
    realtimeRawEvents: state.realtimeRawEvents,
    realtimeBilledMessages: state.realtimeBilledMessages,
    bytesUpPerMin,
    bytesDownPerMin,
    totalEgressPerMin,
    realtimeMsgsPerMin,
    edgeCallsPerMin,
    scenario: {
      referencePlayers,
      hoursPerPlayerPerDay,
      daysPerMonth,
      totalPlayerMinutesPerMonth,
    },
    projectedMonthly: {
      egressBytes: projectedEgressBytes,
      realtimeMessages: projectedRealtimeMessages,
      edgeInvocations: projectedEdgeInvocations,
    },
    targetPct: {
      egress: egressTargetPct,
      realtimeMessages: realtimeTargetPct,
      edgeInvocations: edgeTargetPct,
      maxPct,
    },
    freePct: {
      egress: (projectedEgressBytes / FREE_LIMITS.egressBytes) * 100,
      realtimeMessages: (projectedRealtimeMessages / FREE_LIMITS.realtimeMessages) * 100,
      edgeInvocations: (projectedEdgeInvocations / FREE_LIMITS.edgeInvocations) * 100,
    },
    semaphore,
    economyMode,
    economyModeOverride: state.economyModeOverride,
    economyFlags: {
      shouldDisablePresence: economyMode,
      tacticsDebounceMs: economyMode ? 4000 : 1500,
      skipUnwatchedMatchEvents: economyMode,
    },
    topConsumers,
  };
}

export function getUsageSnapshot(options?: ProjectionScenarioOptions): UsageSnapshot {
  if (!options) {
    if (!cachedDefaultSnapshot) {
      cachedDefaultSnapshot = computeUsageSnapshot();
    }
    return cachedDefaultSnapshot;
  }
  return computeUsageSnapshot(options);
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(2)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
