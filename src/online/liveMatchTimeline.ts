import { getLiveEventDurationMs } from '../engine/liveStats';
import type { MatchEvent } from '../types/domain';

export const ONLINE_HALFTIME_BREAK_MS = 60_000;

export interface MatchTimelineEntry {
  index: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  minuto: number;
  segundo: number;
}

export interface MatchTimeline {
  entries: MatchTimelineEntry[];
  halftimeStartMs: number | null;
  halftimeEndMs: number | null;
  halftimeIndex: number | null;
  totalDurationMs: number;
  maxMinute: number;
}

export interface ClockDerivedPlayhead {
  index: number;
  progress: number;
  halftimeSecondsLeft: number | null;
  halftimeTriggered: boolean;
  isFinished: boolean;
  currentMinute: number;
}

/**
 * Builds cumulative timeline offsets for all events at fixed 1x speed,
 * embedding a deterministic 60-second halftime break inside the timeline.
 */
export function buildMatchTimeline(
  events: MatchEvent[],
  halftimeBreakMs = ONLINE_HALFTIME_BREAK_MS
): MatchTimeline {
  const entries: MatchTimelineEntry[] = [];
  let cursorMs = 0;
  let halftimeStartMs: number | null = null;
  let halftimeEndMs: number | null = null;
  let halftimeIndex: number | null = null;
  let maxMinute = 92;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.minuto > maxMinute) maxMinute = ev.minuto;

    if (ev.tipo === 'halftime' && halftimeStartMs === null) {
      halftimeStartMs = cursorMs;
      halftimeEndMs = cursorMs + halftimeBreakMs;
      halftimeIndex = i;
      entries.push({
        index: i,
        startMs: halftimeStartMs,
        endMs: halftimeEndMs,
        durationMs: halftimeBreakMs,
        minuto: ev.minuto,
        segundo: ev.segundo ?? 0,
      });
      cursorMs = halftimeEndMs;
      continue;
    }

    const durationMs = getLiveEventDurationMs(ev, 1);
    entries.push({
      index: i,
      startMs: cursorMs,
      endMs: cursorMs + durationMs,
      durationMs,
      minuto: ev.minuto,
      segundo: ev.segundo ?? 0,
    });
    cursorMs += durationMs;
  }

  return {
    entries,
    halftimeStartMs,
    halftimeEndMs,
    halftimeIndex,
    totalDurationMs: cursorMs,
    maxMinute,
  };
}

/**
 * Computes exact live match playhead strictly as `f(serverNowMs - kickoffAtMs)`.
 * Guarantees tabs throttled in background, late spectators, and reloads fall on the exact same second & score.
 */
export function computeClockDerivedPlayhead(
  timeline: MatchTimeline,
  elapsedMs: number
): ClockDerivedPlayhead {
  const { entries, halftimeStartMs, halftimeEndMs, halftimeIndex, totalDurationMs, maxMinute } =
    timeline;

  if (entries.length === 0) {
    return {
      index: 0,
      progress: 0,
      halftimeSecondsLeft: null,
      halftimeTriggered: false,
      isFinished: false,
      currentMinute: 1,
    };
  }

  if (elapsedMs <= 0) {
    const first = entries[0];
    return {
      index: 0,
      progress: 0,
      halftimeSecondsLeft: null,
      halftimeTriggered: false,
      isFinished: false,
      currentMinute: first.minuto + first.segundo / 60,
    };
  }

  if (
    halftimeStartMs !== null &&
    halftimeEndMs !== null &&
    halftimeIndex !== null &&
    elapsedMs >= halftimeStartMs &&
    elapsedMs < halftimeEndMs
  ) {
    return {
      index: halftimeIndex,
      progress: 0.5,
      halftimeSecondsLeft: Math.max(1, Math.ceil((halftimeEndMs - elapsedMs) / 1000)),
      halftimeTriggered: true,
      isFinished: false,
      currentMinute: 45,
    };
  }

  if (elapsedMs >= totalDurationMs) {
    return {
      index: entries.length - 1,
      progress: 1,
      halftimeSecondsLeft: null,
      halftimeTriggered: true,
      isFinished: true,
      currentMinute: maxMinute + 0.95,
    };
  }

  // Binary search entry containing elapsedMs
  let lo = 0;
  let hi = entries.length - 1;
  let found = entries[entries.length - 1];
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const entry = entries[mid];
    if (elapsedMs < entry.startMs) {
      hi = mid - 1;
    } else if (elapsedMs >= entry.endMs) {
      lo = mid + 1;
    } else {
      found = entry;
      break;
    }
  }

  const progress = Math.max(
    0,
    Math.min(1, (elapsedMs - found.startMs) / Math.max(1, found.durationMs))
  );

  const baseMin = found.minuto + found.segundo / 60;
  const maxSameMin = found.minuto + 59 / 60;
  const nextEntry = entries[found.index + 1];
  const capMin =
    nextEntry && nextEntry.minuto === found.minuto
      ? Math.min(maxSameMin, nextEntry.minuto + nextEntry.segundo / 60)
      : maxSameMin;
  const interpolatedMin =
    baseMin + progress * Math.max(0, Math.min(0.15, capMin - baseMin));

  return {
    index: found.index,
    progress,
    halftimeSecondsLeft: null,
    halftimeTriggered: halftimeEndMs !== null ? elapsedMs >= halftimeEndMs : false,
    isFinished: false,
    currentMinute: Math.min(maxSameMin, interpolatedMin),
  };
}

/**
 * Computes minute-accurate score from a compact `[[minute, homeGoals, awayGoals], ...]` array
 * without downloading full match events for unwatched simultaneous games.
 */
export function getScoreAtMinuteFromScoreline(
  scoreline: Array<[number, number, number]>,
  currentMinute: number,
  isFinished: boolean
): { home: number; away: number } {
  if (!scoreline || scoreline.length === 0) {
    return { home: 0, away: 0 };
  }
  if (isFinished) {
    const last = scoreline[scoreline.length - 1];
    return { home: last[1], away: last[2] };
  }
  let home = 0;
  let away = 0;
  for (const [min, hg, ag] of scoreline) {
    if (min <= currentMinute) {
      home = hg;
      away = ag;
    } else {
      break;
    }
  }
  return { home, away };
}
