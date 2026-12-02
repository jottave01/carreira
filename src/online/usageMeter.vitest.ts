import { beforeEach, describe, expect, it } from 'vitest';
import {
  FREE_LIMITS,
  PROJECT_TARGETS,
  classifySupabaseRequest,
  createMeteredFetch,
  getUsageSnapshot,
  recordHttpCall,
  recordRealtimeMessage,
  resetUsageMeter,
  setEconomyModeOverride,
} from './usageMeter';

describe('usageMeter', () => {
  beforeEach(() => {
    resetUsageMeter(1_000_000);
    setEconomyModeOverride(null);
  });

  it('classifies Supabase endpoints correctly across rpc, rest, storage, edge, and auth', () => {
    expect(classifySupabaseRequest('https://proj.supabase.co/rest/v1/rpc/save_career_state_monotonic', 'POST')).toEqual({
      category: 'rpc',
      endpoint: 'save_career_state_monotonic',
    });
    expect(classifySupabaseRequest('https://proj.supabase.co/rest/v1/players?select=id', 'GET')).toEqual({
      category: 'rest',
      endpoint: 'GET players',
    });
    expect(classifySupabaseRequest('https://proj.supabase.co/storage/v1/object/checkpoints/c1/10.json.gz', 'GET')).toEqual({
      category: 'storage',
      endpoint: 'GET checkpoints',
    });
    expect(classifySupabaseRequest('https://proj.supabase.co/functions/v1/round-runner', 'POST')).toEqual({
      category: 'edge',
      endpoint: 'round-runner',
    });
    expect(classifySupabaseRequest('https://proj.supabase.co/auth/v1/token?grant_type=password', 'POST')).toEqual({
      category: 'auth',
      endpoint: 'POST token',
    });
  });

  it('wraps fetch transparently and accumulates upload, download, and edge invocations', async () => {
    const responsePayload = JSON.stringify({ ok: true, data: 'x'.repeat(200) });
    const mockFetch: typeof fetch = async () =>
      new Response(responsePayload, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    const metered = createMeteredFetch(mockFetch);
    const reqBody = JSON.stringify({ careerId: 'br26_test' });
    const res = await metered('https://proj.supabase.co/functions/v1/round-runner', {
      method: 'POST',
      body: reqBody,
    });

    expect(await res.json()).toEqual({ ok: true, data: 'x'.repeat(200) });
    // Flush microtask that reads cloned response bytes
    await new Promise((r) => setTimeout(r, 10));

    const snap = getUsageSnapshot();
    expect(snap.httpRequests).toBe(1);
    expect(snap.edgeInvocations).toBe(1);
    expect(snap.bytesUp).toBe(Buffer.byteLength(reqBody));
    expect(snap.bytesDown).toBe(Buffer.byteLength(responsePayload));
  });

  it('applies Supabase Realtime Broadcast billing rule: 1 sent + 1 per recipient (default 3 in 4-player room)', () => {
    recordRealtimeMessage({
      direction: 'out',
      kind: 'broadcast',
      event: 'auction_bid',
      bytes: 512,
      nowMs: 1_060_000,
    });
    recordRealtimeMessage({
      direction: 'in',
      kind: 'postgres_changes',
      event: 'clubs:UPDATE',
      bytes: 1024,
      nowMs: 1_060_000,
    });

    const snap = getUsageSnapshot({ elapsedMsOverride: 60_000 });
    expect(snap.scenario.referencePlayers).toBe(4);
    expect(snap.realtimeRawEvents).toBe(2);
    expect(snap.realtimeBilledMessages).toBe(5); // (1 + 3) + 1
    expect(snap.realtimeBytesOut).toBe(512);
    expect(snap.realtimeBytesIn).toBe(1024);
  });

  it('transitions semaphore green -> yellow -> red and enables economyMode automatically above 60% of target', () => {
    // Default 4-player scenario: 4 * 3h * 60m * 30d = 21,600 player-minutes/month
    // Target egress = 1 GiB => 30% = ~14.9 KB/min, 60% = ~29.8 KB/min
    recordHttpCall({
      category: 'rpc',
      endpoint: 'tiny_rpc',
      bytesUp: 100,
      bytesDown: 1_000, // 1 KB/min => ~21.6 MB/month (~2% of 1 GB target)
      status: 200,
      durationMs: 15,
      nowMs: 1_060_000,
    });

    let snap = getUsageSnapshot({ elapsedMsOverride: 60_000 });
    expect(snap.semaphore).toBe('green');
    expect(snap.economyMode).toBe(false);
    expect(snap.targetPct.egress).toBeLessThan(30);

    // Push to ~40% of 1 GB target (~20,000 B/min => ~432 MB/month)
    recordHttpCall({
      category: 'rest',
      endpoint: 'GET clubs',
      bytesUp: 0,
      bytesDown: 19_000,
      status: 200,
      durationMs: 20,
      nowMs: 1_060_000,
    });

    snap = getUsageSnapshot({ elapsedMsOverride: 60_000 });
    expect(snap.semaphore).toBe('yellow');
    expect(snap.economyMode).toBe(false);
    expect(snap.targetPct.egress).toBeGreaterThanOrEqual(30);
    expect(snap.targetPct.egress).toBeLessThanOrEqual(60);

    // Push above 60% of target => red + auto economyMode
    recordHttpCall({
      category: 'rpc',
      endpoint: 'save_career_state_monotonic',
      bytesUp: 250_000,
      bytesDown: 250_000, // ~5.83 GB/month
      status: 200,
      durationMs: 50,
      nowMs: 1_060_000,
    });

    snap = getUsageSnapshot({ elapsedMsOverride: 60_000 });
    expect(snap.semaphore).toBe('red');
    expect(snap.economyMode).toBe(true);
    expect(snap.economyFlags.shouldDisablePresence).toBe(true);
    expect(snap.economyFlags.tacticsDebounceMs).toBe(4000);
    expect(snap.economyFlags.skipUnwatchedMatchEvents).toBe(true);
    expect(snap.projectedMonthly.egressBytes).toBeGreaterThan(PROJECT_TARGETS.egressBytes);
    expect(snap.freePct.egress).toBeGreaterThan(100);
    expect(FREE_LIMITS.egressBytes).toBe(5 * 1024 ** 3);
  });
});
