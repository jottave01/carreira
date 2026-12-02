import { useSyncExternalStore } from 'react';
import { simulateDeterministicLiveFixture } from '../engine/authoritative/roundOrchestrator';
import { aggregateMatchEvents } from '../engine/liveStats';
import { sortMatchEventsChronologically, toMatchTotalSeconds } from '../engine/matchEvents';
import { getSupabaseClient } from '../services/supabaseClient';
import type { CareerState, MatchCommand, MatchEvent, MatchResult } from '../types/domain';
import { getCachedReplay, gunzipJsonBuffer, setCachedReplay } from './indexedDbCache';
import type { CareerEventRecord } from './reducers';

const BUCKET = 'career-data';

export interface LiveFixtureMeta {
  id: string;
  h: string;
  a: string;
  scoreline: Array<[number, number, number]>;
  replayPath: string;
  rev: number;
}

export interface LiveRoundMetaSnapshot {
  mode: 'league' | 'cup' | null;
  round: number | null;
  kickoffAtMs: number | null;
  fixtures: Record<string, LiveFixtureMeta>;
}

const EMPTY_LIVE_ROUND_META: LiveRoundMetaSnapshot = {
  mode: null,
  round: null,
  kickoffAtMs: null,
  fixtures: {},
};

type Listener = () => void;

class LiveRoundMetaStore {
  private snapshot: LiveRoundMetaSnapshot = EMPTY_LIVE_ROUND_META;
  private listeners = new Set<Listener>();

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): LiveRoundMetaSnapshot => this.snapshot;

  getFixtureMeta(fixtureId: string | null | undefined): LiveFixtureMeta | null {
    if (!fixtureId) return null;
    return this.snapshot.fixtures[fixtureId] ?? null;
  }

  private emit(next: LiveRoundMetaSnapshot): void {
    this.snapshot = next;
    this.listeners.forEach((fn) => fn());
  }

  ingestServerEvent(ev: CareerEventRecord): void {
    const d = ev.d ?? {};
    if (ev.k === 'round_started') {
      const mode = d.mode === 'cup' ? 'cup' : 'league';
      const round = Number(d.round ?? 0) || null;
      const kickoffAtMs = Number(d.kickoffAt ?? ev.ts ?? 0) || null;
      const fxList = Array.isArray(d.fixtures)
        ? (d.fixtures as Array<{
            id: string;
            h: string;
            a: string;
            scoreline?: Array<[number, number, number]>;
            replayPath?: string;
          }>)
        : [];
      const fixtures: Record<string, LiveFixtureMeta> = {};
      for (const fx of fxList) {
        if (!fx?.id) continue;
        fixtures[fx.id] = {
          id: fx.id,
          h: fx.h,
          a: fx.a,
          scoreline: Array.isArray(fx.scoreline) ? fx.scoreline : [],
          replayPath: fx.replayPath ?? '',
          rev: 0,
        };
      }
      this.emit({ mode, round, kickoffAtMs, fixtures });
      return;
    }

    if (ev.k === 'fixture_rev') {
      const fixtureId = String(d.fixtureId ?? '');
      if (!fixtureId) return;
      const existing = this.snapshot.fixtures[fixtureId];
      const nextScoreline = Array.isArray(d.scoreline)
        ? (d.scoreline as Array<[number, number, number]>)
        : existing?.scoreline ?? [];
      const nextRev = Number(d.rev ?? (existing?.rev ?? 0) + 1);
      const nextPath =
        typeof d.replayPath === 'string'
          ? d.replayPath
          : existing?.replayPath ?? '';

      this.emit({
        ...this.snapshot,
        fixtures: {
          ...this.snapshot.fixtures,
          [fixtureId]: {
            id: fixtureId,
            h: existing?.h ?? '',
            a: existing?.a ?? '',
            scoreline: nextScoreline,
            replayPath: nextPath,
            rev: nextRev,
          },
        },
      });
      return;
    }

    if (ev.k === 'round_finished') {
      this.emit(EMPTY_LIVE_ROUND_META);
    }
  }

  resetForTests(): void {
    this.snapshot = EMPTY_LIVE_ROUND_META;
    this.listeners.forEach((fn) => fn());
  }
}

export const liveRoundMetaStore = new LiveRoundMetaStore();

export function useLiveRoundMeta(): LiveRoundMetaSnapshot {
  return useSyncExternalStore(
    liveRoundMetaStore.subscribe,
    liveRoundMetaStore.getSnapshot,
    liveRoundMetaStore.getSnapshot
  );
}

const inFlightReplays = new Map<string, Promise<MatchResult>>();

/**
 * Reconstructs the watched live match result deterministically on the client
 * from seed + tactics + liveCommands (0 bytes downloaded from Storage).
 */
export function reconstructDeterministicLiveMatch(
  state: CareerState,
  fixtureId: string
): MatchResult | null {
  const cmds = state.liveCommands?.[fixtureId] ?? [];
  return simulateDeterministicLiveFixture(state, fixtureId, cmds);
}

/**
 * Lazy-loads full match replay `.json.gz` ONLY for the watched fixture,
 * hitting IndexedDB first (0 network bytes) and deduplicating concurrent requests.
 */
export async function fetchFixtureReplayLazy(params: {
  careerId: string;
  fixtureId: string;
  replayPath: string;
  rev?: number;
  downloadBytes?: (path: string) => Promise<ArrayBuffer>;
}): Promise<MatchResult> {
  const rev = params.rev ?? 0;
  const cached = await getCachedReplay<MatchResult>(
    params.careerId,
    params.fixtureId,
    rev
  );
  if (cached) {
    return cached;
  }

  const inflightKey = `${params.careerId}:${params.fixtureId}:${rev}`;
  const existing = inFlightReplays.get(inflightKey);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    let rawBytes: ArrayBuffer;
    if (params.downloadBytes) {
      rawBytes = await params.downloadBytes(params.replayPath);
    } else {
      const sb = getSupabaseClient();
      if (!sb) {
        throw new Error('Cliente Supabase indisponível para baixar replay da partida.');
      }
      const { data, error } = await sb.storage
        .from(BUCKET)
        .download(params.replayPath);
      if (error || !data) {
        throw new Error(error?.message ?? `Falha ao baixar replay ${params.replayPath}`);
      }
      rawBytes = await data.arrayBuffer();
    }

    const result = await gunzipJsonBuffer<MatchResult>(rawBytes);
    await setCachedReplay(params.careerId, params.fixtureId, rev, result);
    return result;
  })();

  inFlightReplays.set(inflightKey, promise);
  try {
    return await promise;
  } finally {
    inFlightReplays.delete(inflightKey);
  }
}

/**
 * Merges a recalculated tail (`(minuto, segundo) >= (fromMinute, fromSecond)`) onto a live MatchResult,
 * strictly preserving all events strictly before that instant.
 */
export function mergeFixtureTailResult(
  currentResult: MatchResult,
  payload: {
    fromMinute: number;
    fromSecond?: number;
    homeGoals: number;
    awayGoals: number;
    tailEvents?: MatchEvent[];
  }
): MatchResult {
  const cutMin = Math.max(1, Math.floor(payload.fromMinute));
  const cutSec = Math.max(0, Math.min(59, Math.floor(payload.fromSecond ?? 0)));
  const cutTotalSec = toMatchTotalSeconds(cutMin, cutSec);
  const prefix = currentResult.events.filter((e) => {
    const evSec = toMatchTotalSeconds(e.minuto, e.segundo);
    if (cutSec < 59) return evSec < cutTotalSec;
    return (
      evSec <= cutTotalSec &&
      !(
        e.minuto === cutMin &&
        (e.segundo ?? 0) === 59 &&
        e.tacticalChange?.source === 'human'
      )
    );
  });
  const tail = payload.tailEvents ?? [];
  const mergedEvents = sortMatchEventsChronologically([...prefix, ...tail]);
  const aggregated = aggregateMatchEvents(mergedEvents, {
    homeClubId: currentResult.homeClubId,
    awayClubId: currentResult.awayClubId,
    isFinished: true,
  });
  return {
    ...currentResult,
    homeGoals: payload.homeGoals,
    awayGoals: payload.awayGoals,
    homeStats: aggregated.homeStats,
    awayStats: aggregated.awayStats,
    shots: aggregated.shots,
    heatmapPoints: aggregated.heatmapPoints,
    playerMatchStats: aggregated.playerMatchStats,
    events: mergedEvents,
  };
}

/**
 * Submits a live match command to Postgres RPC + triggers server `match-command` Edge Function.
 */
export async function dispatchOnlineMatchCommand(params: {
  careerId: string;
  fixtureId: string;
  command: MatchCommand;
}): Promise<{
  ok: boolean;
  error?: string;
  rev?: number;
  commandId?: string;
  fromMinute?: number;
  fromSecond?: number;
}> {
  const sb = getSupabaseClient();
  if (!sb) {
    return { ok: false, error: 'Cliente Supabase indisponível.' };
  }

  const { careerId, fixtureId, command } = params;
  const reqMinute = Math.max(1, Math.min(120, Math.floor(command.minuto)));
  const reqSecond = Math.max(0, Math.min(59, Math.floor(command.segundo ?? 0)));
  const payload = {
    playerOutId: command.playerOutId,
    playerInId: command.playerInId,
    swapSlotA: command.swapSlotA,
    swapSlotB: command.swapSlotB,
    novoModelo: command.novoModelo,
    novaPostura: command.novaPostura,
    novaFormacao: command.novaFormacao,
  };

  const { data: rpcData, error: rpcErr } = await sb.rpc('rpc_submit_match_command', {
    p_career_id: careerId,
    p_fixture_id: fixtureId,
    p_minute: reqMinute,
    p_side: command.lado,
    p_command_type: command.tipo,
    p_payload: payload,
    p_second: reqSecond,
  });

  if (rpcErr) {
    return { ok: false, error: rpcErr.message };
  }

  const commandId = typeof rpcData?.id === 'string' ? rpcData.id : command.id;

  const { data: fnData, error: fnErr } = await sb.functions.invoke(
    'match-command',
    {
      body: {
        careerId,
        fixtureId,
        commandId,
        fromMinute: reqMinute,
        fromSecond: reqSecond,
      },
    }
  );

  if (fnErr) {
    return { ok: false, error: fnErr.message };
  }

  return {
    ok: true,
    rev: typeof fnData?.rev === 'number' ? fnData.rev : undefined,
    commandId: typeof fnData?.commandId === 'string' ? fnData.commandId : commandId,
    fromMinute: typeof fnData?.fromMinute === 'number' ? fnData.fromMinute : reqMinute,
    fromSecond: typeof fnData?.fromSecond === 'number' ? fnData.fromSecond : reqSecond,
  };
}
